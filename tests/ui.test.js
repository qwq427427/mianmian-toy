'use strict';
/* 眠眠手记 Toy Demo（2.0 聊天 → 临时话题 → 核对预览 → 保存回原聊天）
 * 真实浏览器交互测试（Playwright core + 本机 Edge/Chrome 无头）
 * 运行：npm i playwright-core 后，node tests/ui.test.js（或 npm run test:ui）
 * 只读打开页面；截图写到系统临时目录（可用 TOY_SHOTS 指定）
 */
const { chromium } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(process.env.TOY_DIR || path.join(__dirname, '..'));
const OUT = path.resolve(process.env.TOY_SHOTS || path.join(require('os').tmpdir(), 'mianmian-toy-shots'));
const BROWSER = [
  process.env.TOY_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean).find((p) => fs.existsSync(p));
const SCRIPT = require(path.join(ROOT, 'chat-scripts.js'));
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml'
};
const INITIAL_SUMMARY = '最近情绪偏低，睡眠变浅、夜间醒来多次；不太想回消息。';
const APP_STARTERS = ['今天有点累', '陪我聊聊天', '给我讲讲你的一天', '我刚刚吃了好吃的'];
const TEMP_NOTE = '已新开临时话题；原来的聊天保留，不受影响。';
const SAVED_NOTE = '✓ 已记入状态记录（演示）· 临时话题已自动删除';

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function openPage(browser, baseUrl, opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width: opts.width || 390, height: opts.height || 844 },
    deviceScaleFactor: opts.dpr || 2,
    isMobile: opts.mobile !== false,
    hasTouch: opts.mobile !== false,
    locale: 'zh-CN',
    reducedMotion: opts.reducedMotion || 'no-preference'
  });
  const page = await ctx.newPage();
  const info = { logs: [], external: [], bad: [] };
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') info.logs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => info.logs.push('pageerror: ' + e.message));
  page.on('request', (r) => {
    const u = r.url();
    const localOk = baseUrl.startsWith('file:') ? u.startsWith('file:') : u.startsWith(baseUrl);
    if (!localOk) info.external.push(u);
  });
  page.on('response', (r) => { if (r.status() >= 400) info.bad.push(r.status() + ' ' + r.url()); });
  await page.goto(baseUrl, { waitUntil: 'load' });
  await page.waitForSelector('.quick-chip', { timeout: 15000 });
  await page.waitForTimeout(250);
  await page.evaluate(async () => { await document.fonts.ready; return true; });
  await page.waitForTimeout(250);
  return { ctx, page, info };
}

async function snapshot(page) {
  return page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const qa = (s) => [...document.querySelectorAll(s)];
    const txt = (el) => el ? el.textContent.replace(/\s+/g, ' ').trim() : null;
    const bubbles = qa('#chatLog .msg[data-who]').map((m) => {
      const b = m.querySelector('.bubble');
      const clone = b.cloneNode(true);
      const noteEl = clone.querySelector('.bubble-note');
      const note = noteEl ? noteEl.textContent : '';
      if (noteEl) noteEl.remove();
      const sr = clone.querySelector('.sr-only');
      if (sr) sr.remove();
      return { who: m.dataset.who, text: clone.textContent.trim(), note };
    });
    const tags = qa('.tag-pill').map((b) => {
      const r = b.getBoundingClientRect();
      return {
        label: b.dataset.label,
        num: b.querySelector('.tag-num').textContent,
        text: b.innerText.replace(/\s+/g, ' ').trim(),
        w: Math.round(r.width), h: Math.round(r.height),
        removing: b.classList.contains('is-removing')
      };
    });
    const lines = qa('.quote-line').map((li) => ({
      text: li.textContent,
      ev: [...li.querySelectorAll('.ev-text')].map((e) => e.textContent),
      nums: [...li.querySelectorAll('.ev-num')].map((e) => e.textContent),
      cancelled: li.classList.contains('just-cancelled')
    }));
    const active = document.activeElement;
    return {
      view: document.documentElement.dataset.view,
      mode: document.documentElement.dataset.chatMode,
      stage: Number(document.documentElement.dataset.stage),
      busy: document.documentElement.dataset.busy,
      tempSent: Number(document.documentElement.dataset.tempSent),
      startersLeft: Number(document.documentElement.dataset.startersLeft),
      title: txt(q('#pageTitle')), crumb: txt(q('#crumbText')), chip: txt(q('#sheetChip')), lede: txt(q('#lede')),
      steps: qa('#steps li').map((li) => ({
        n: Number(li.dataset.step), active: li.classList.contains('is-active'),
        done: li.classList.contains('is-done'), current: li.getAttribute('aria-current'),
        text: li.textContent.replace(/\s+/g, ' ').trim()
      })),
      chatWhoNote: txt(q('#chatWhoNote')),
      messages: bubbles,
      sysLines: qa('#chatLog .sys-line').map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
      typing: !!q('#chatLog .msg-typing'),
      chips: qa('.quick-chip').map((b) => ({ text: txt(b), disabled: b.disabled })),
      starterLabel: txt(q('#starterLabel')),
      starterChipsHidden: q('#starterChips').hidden,
      recordBtnDisabled: q('#recordBtn').disabled,
      normalActionsHidden: q('#normalActions').hidden, tempActionsHidden: q('#tempActions').hidden,
      chatViewHidden: q('#chatView').hidden, previewViewHidden: q('#previewView').hidden,
      restartHidden: q('#restartBtn').hidden, resetPreviewHidden: q('#resetPreviewBtn').hidden,
      nextLineHidden: q('#nextLineBtn').hidden, nextLineDisabled: q('#nextLineBtn').disabled,
      nextLineText: txt(q('#nextLineBtn')), nextLineAria: q('#nextLineBtn').getAttribute('aria-label'),
      nextLineLabelHidden: q('#nextLineLabel').hidden,
      tempDoneNoteHidden: q('#tempDoneNote').hidden, tempDoneNote: txt(q('#tempDoneNote')),
      tempProgress: txt(q('#tempProgress')), stateHint: txt(q('#stateHint')),
      summarizeDisabled: q('#summarizeBtn').disabled, summarizeText: txt(q('#summarizeBtn')),
      endDisabled: q('#endTempBtn').disabled,
      backHidden: q('#previewView').hidden || q('#backToTempBtn').hidden, backText: txt(q('#backToTempBtn')),
      tags, lines,
      summary: q('#summaryInput').value,
      summaryPlaceholder: q('#summaryInput').placeholder,
      summaryChip: txt(q('#summaryState')),
      autoBtnHidden: q('#summaryAutoBtn').hidden,
      autoBtnH: q('#summaryAutoBtn').hidden ? 0 : Math.round(q('#summaryAutoBtn').getBoundingClientRect().height),
      emptyHidden: q('#tagEmpty').hidden, emptyText: txt(q('#tagEmpty')),
      summaryAria: q('#summaryInput').getAttribute('aria-label'),
      summaryOverflowY: q('#summaryInput').style.overflowY,
      toast: txt(q('#toast')), toastShown: q('#toast').classList.contains('show'),
      modalHidden: q('#saveModal').hidden,
      modalText: q('#saveModal').innerText.replace(/\n+/g, ' | '),
      focus: active ? (active.id || active.dataset.label || active.tagName) : null,
      focusText: active ? (active.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40) : null,
      bodyOverflow: document.body.style.overflow,
      announcer: txt(q('#chatAnnouncer')),
      chatLogAriaLive: q('#chatLog').getAttribute('aria-live'),
      chatLogRole: q('#chatLog').getAttribute('role'),
      announcerLive: q('#chatAnnouncer').getAttribute('aria-live'),
      chatInputCount: qa('#chatView input, #chatView textarea').length,
      scrollY: Math.round(scrollY)
    };
  });
}

async function layout(page) {
  return page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const R = (sel) => {
      const e = q(sel);
      if (!e || e.hidden || !e.offsetParent) return null;
      const r = e.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) };
    };
    return {
      innerW: innerWidth, innerH: innerHeight,
      scrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth,
      scrollH: document.documentElement.scrollHeight, scrollY: Math.round(scrollY),
      footer: R('.disclaimer'), steps: R('.steps'), title: R('#pageTitle'), sheet: R('.sheet'), chat: R('.chat-card'),
      record: R('#recordBtn'), summarize: R('#summarizeBtn'), nextLine: R('#nextLineBtn'), end: R('#endTempBtn'),
      back: R('#backToTempBtn'), save: R('#saveBtn'), resetPreview: R('#resetPreviewBtn'),
      avatar: (() => { const img = q('.chat-avatar'); return { complete: img.complete, w: img.naturalWidth }; })(),
      fonts: { sans: document.fonts.check('15px "Noto Sans SC Subset"'), serif: document.fonts.check('20px "Noto Serif SC Subset"'), status: document.fonts.status },
      mascot: (() => { const e = q('.mascot'); const st = getComputedStyle(e); const r = e.getBoundingClientRect(); return { visible: st.display !== 'none', w: Math.round(r.width), h: Math.round(r.height) }; })(),
      summaryOverflow: (() => { const e = q('#summaryInput'); return { scrollH: e.scrollHeight, clientH: e.clientHeight }; })(),
      visibleImgsOk: [...document.images].filter((i) => i.offsetParent !== null).every((i) => i.complete && i.naturalWidth > 0),
      tagRects: [...document.querySelectorAll('.tag-pill')].map((e) => { const r = e.getBoundingClientRect(); return { label: e.dataset.label, w: Math.round(r.width), h: Math.round(r.height) }; }),
      chipRects: [...document.querySelectorAll('.quick-chip')].map((e) => { const r = e.getBoundingClientRect(); return { text: e.textContent, w: Math.round(r.width), h: Math.round(r.height) }; })
    };
  });
}

async function waitIdle(page, timeout = 12000) {
  await page.waitForFunction(() => document.documentElement.dataset.busy === '0', { timeout });
  await page.waitForTimeout(120);
}

async function sendStarter(page, text) {
  await page.locator('.quick-chip', { hasText: text }).click();
  await waitIdle(page);
}

async function sendLine(page) {
  await page.locator('#nextLineBtn').click();
  await waitIdle(page);
}

async function toPreview(page) {
  await page.locator('#summarizeBtn').click();
  await page.waitForFunction(() => document.documentElement.dataset.view === 'preview', { timeout: 5000 });
  await page.waitForTimeout(320);
}

async function fullRunToPreview(page) {
  await page.locator('#recordBtn').click();
  await page.waitForTimeout(320);
  for (let i = 0; i < 3; i++) await sendLine(page);
  await toPreview(page);
}

async function clickTag(page, label, waitMs = 600) {
  await page.locator(`.tag-pill[data-label="${label}"]`).click();
  await page.waitForTimeout(waitMs);
}

function assertTags(s, expected) {
  assert.deepEqual(s.tags.map((t) => [t.label, t.num]), expected);
}

function msgPairs(s) {
  return s.messages.map((m) => [m.who, m.text]);
}

function assertNoNet(info, label) {
  assert.deepEqual(info.external, [], label + ' 不应有外网请求');
  assert.deepEqual(info.bad, [], label + ' 不应有 4xx/5xx');
  assert.deepEqual(info.logs, [], label + ' 不应有 console 报错/警告');
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/`;
  if (!BROWSER) throw new Error('找不到本机 Edge/Chrome；请设置环境变量 TOY_BROWSER 指向浏览器可执行文件');
  const browser = await chromium.launch({ executablePath: BROWSER, headless: true });
  const results = [];
  const ok = (name) => { results.push('PASS ' + name); console.log('PASS ' + name); };

  try {
    /* ============ A. 初始：普通陪聊（390×844） ============ */
    let { ctx, page, info } = await openPage(browser, baseUrl);
    let s = await snapshot(page);
    assert.equal(await page.title(), '眠眠手记 · 聊两句，再把今天记下来');
    assert.equal(s.view, 'chat');
    assert.equal(s.mode, 'normal');
    assert.equal(s.stage, 1);
    assert.equal(s.busy, '0');
    assert.equal(s.title, '和眠眠猫聊两句');
    assert.equal(s.crumb, '陪聊演示 · 和眠眠猫说两句');
    assert.equal(s.chip, '脚本演示');
    assert.ok(s.lede.includes('脚本演示') && s.lede.includes('不是真实模型回复'));
    assert.deepEqual(s.steps.map((x) => [x.n, x.active, x.done, x.current]), [
      [1, true, false, 'step'], [2, false, false, null], [3, false, false, null], [4, false, false, null]
    ]);
    assert.deepEqual(s.steps.map((x) => x.text), ['1聊两句', '2让ta记录', '3核对标签', '4保存']);
    assert.equal(s.chatWhoNote, '演示对话 · 脚本回复');
    assert.equal(s.messages.length, 1);
    assert.deepEqual(s.messages[0], { who: 'cat', text: '眠眠猫 在。想聊点什么？', note: '演示欢迎语，不是真实模型回复。点下面选一句试试。' });
    assert.deepEqual(s.sysLines, []);
    assert.equal(s.typing, false);
    assert.deepEqual(s.chips.map((c) => c.text), APP_STARTERS);
    assert.ok(s.chips.every((c) => !c.disabled), '初始 4 句都应可点');
    assert.equal(s.starterLabel, '点一句，替你说（演示脚本，不是真实模型回复）');
    assert.equal(s.recordBtnDisabled, false);
    assert.equal(s.normalActionsHidden, false);
    assert.equal(s.tempActionsHidden, true);
    assert.equal(s.chatViewHidden, false);
    assert.equal(s.previewViewHidden, true);
    assert.equal(s.restartHidden, false);
    assert.equal(s.resetPreviewHidden, true);
    assert.equal(s.backHidden, true);
    assert.equal(s.summarizeText, '整理成记录');
    assert.equal(s.summarizeDisabled, true);
    assert.equal(s.modalHidden, true);
    assert.equal(s.chatInputCount, 0, '聊天只做点选脚本，不应有自由输入框');
    assert.equal(s.chatLogRole, 'log');
    assert.equal(s.chatLogAriaLive, 'off', '聊天记录本身不逐条打断读屏，改由播报区播报');
    assert.equal(s.announcerLive, 'polite');
    assert.equal(s.toastShown, false);

    let lay = await layout(page);
    assert.equal(lay.innerW, 390);
    assert.equal(lay.innerH, 844);
    assert.ok(lay.scrollW <= 390 && lay.bodyScrollW <= 390, '390 不应横向滚动');
    assert.ok(lay.scrollH <= 846, '390×844 首屏应完整容纳初始聊天: scrollH=' + lay.scrollH);
    assert.ok(lay.record && lay.record.bottom <= lay.footer.top + 1, '初始「让ta帮你记录状态」不应被底栏遮住');
    assert.ok(lay.record.bottom <= lay.innerH && lay.record.top >= 0, '初始主按钮应在首屏内');
    assert.ok(lay.record.h >= 44, '记录按钮热区 ≥44');
    assert.ok(lay.chipRects.length === 4 && lay.chipRects.every((c) => c.h >= 44 && c.w >= 44), '4 句建议热区 ≥44');
    assert.ok(lay.avatar.complete && lay.avatar.w > 0, '眠眠猫头像应加载');
    assert.equal(lay.visibleImgsOk, true, '可见图片都应加载');
    assert.equal(lay.fonts.sans, true, 'Noto Sans 子集应加载');
    assert.equal(lay.fonts.serif, true, 'Noto Serif 子集应加载');
    assert.equal(lay.fonts.status, 'loaded');
    assertNoNet(info, '初始');
    assert.ok((await page.locator('.disclaimer').innerText()).includes('聊天为脚本演示，非真实模型回复'));
    await page.screenshot({ path: path.join(OUT, '01-mobile-390-chat-initial.png') });
    await page.screenshot({ path: path.join(OUT, '01-mobile-390-chat-initial-full.png'), fullPage: true });
    ok('初始：普通陪聊标题/步骤条/欢迎语/四句建议/主按钮完整首屏；无自由输入、无外网、无报错');

    /* ============ B. 普通陪聊：点一句 → 正在输入 → 短气泡 → 下一句焦点 → 重新开始 ============ */
    await page.locator('.quick-chip', { hasText: '今天有点累' }).click();
    await page.waitForTimeout(80);
    s = await snapshot(page);
    assert.equal(s.busy, '1');
    assert.equal(s.typing, true, '等待回复时应出现「正在输入」气泡');
    assert.deepEqual(msgPairs(s), [['cat', '眠眠猫 在。想聊点什么？'], ['me', '今天有点累']]);
    assert.equal(s.chips.length, 3, '点过的开场建议应消失');
    assert.ok(s.chips.every((c) => c.disabled), '回复中其余建议应暂时禁用');
    assert.equal(s.recordBtnDisabled, true, '回复中记录按钮应禁用');
    assert.equal(s.focus, 'chatLog', '发送后焦点停在聊天记录，读屏能听到新消息');
    await waitIdle(page);
    s = await snapshot(page);
    assert.equal(s.busy, '0');
    assert.equal(s.typing, false);
    assert.deepEqual(msgPairs(s), [
      ['cat', '眠眠猫 在。想聊点什么？'],
      ['me', '今天有点累'],
      ['cat', '唔…今天有点累啊。'],
      ['cat', '那就先不用打起精神。'],
      ['cat', '本猫陪你趴一会儿。']
    ]);
    assert.equal(s.messages[0].note, '演示欢迎语，不是真实模型回复。点下面选一句试试。');
    assert.equal(s.chips.length, 3);
    assert.ok(s.chips.every((c) => !c.disabled), '回复完应恢复可点');
    assert.equal(s.recordBtnDisabled, false);
    assert.equal(s.focus, 'BUTTON');
    assert.equal(s.focusText, '陪我聊聊天', '回复完焦点交给下一句建议');
    lay = await layout(page);
    assert.ok(lay.record && lay.record.bottom <= lay.footer.top + 1, '聊完一轮后主按钮应被滚到免责条上方');
    assert.ok(lay.record.bottom <= lay.innerH, '主按钮应在视口内');
    assert.ok(lay.scrollW <= 390, '聊天后仍不应横向滚动');
    await page.screenshot({ path: path.join(OUT, '02-mobile-390-chat-reply.png') });

    await sendStarter(page, '陪我聊聊天');
    s = await snapshot(page);
    assert.deepEqual(msgPairs(s).slice(-3), [['me', '陪我聊聊天'], ['cat', '好。本猫在。'], ['cat', '想说什么都可以，不想说也没关系。']]);
    assert.equal(s.startersLeft, 2);

    await page.locator('#restartBtn').click();
    await page.waitForTimeout(320);
    s = await snapshot(page);
    assert.equal(s.stage, 1);
    assert.equal(s.messages.length, 1, '重新开始应回到只有欢迎语');
    assert.equal(s.chips.length, 4, '四句建议应全部回来');
    assert.deepEqual(s.sysLines, []);
    assert.equal(s.scrollY, 0);
    assert.equal(s.toast, '已重新开始演示');
    assert.equal(s.toastShown, true);
    assert.equal(s.focusText, '今天有点累');
    ok('普通陪聊：点选→正在输入→3 个短气泡→恢复可点→焦点到下一句→重新开始清空');

    /* ============ C. 临时话题：新开 / 原聊天保留 / 结束 / 再次进入干净 / 中途打断无残留 ============ */
    await sendStarter(page, '今天有点累');
    let normalBefore = await snapshot(page);
    const normalPairs = msgPairs(normalBefore);
    await page.locator('#recordBtn').click();
    await page.waitForTimeout(380);
    s = await snapshot(page);
    assert.equal(s.view, 'chat');
    assert.equal(s.mode, 'temp');
    assert.equal(s.stage, 2);
    assert.equal(s.title, '让ta帮你记录状态');
    assert.equal(s.crumb, '让ta帮你记录状态 · 临时话题');
    assert.equal(s.chip, '原聊天保留');
    assert.ok(s.lede.includes('临时话题') && s.lede.includes('原来的聊天完整保留'));
    assert.equal(s.chatWhoNote, '记录状态中 · 在听你说');
    assert.equal(s.normalActionsHidden, true);
    assert.equal(s.tempActionsHidden, false);
    assert.equal(s.restartHidden, true, '临时话题里不提供「重新开始」，只有结束');
    assert.equal(s.resetPreviewHidden, true);
    assert.deepEqual(s.sysLines, [TEMP_NOTE]);
    assert.deepEqual(msgPairs(s), [['cat', SCRIPT.stateCheck.opener]]);
    assert.equal(s.tempProgress, '0 / 3');
    assert.equal(s.summarizeDisabled, true, '还没聊完 3 句时「整理成记录」应禁用');
    assert.equal(s.summarizeText, '整理成记录');
    assert.equal(s.nextLineHidden, false);
    assert.equal(s.nextLineDisabled, false);
    assert.ok(s.nextLineText.includes(SCRIPT.stateCheck.lines[0].text));
    assert.equal(s.nextLineAria, '点这句发出去：' + SCRIPT.stateCheck.lines[0].text);
    assert.equal(s.tempDoneNoteHidden, true);
    assert.equal(s.endDisabled, false);
    assert.deepEqual(s.steps.map((x) => [x.n, x.active, x.done, x.current]), [
      [1, false, true, null], [2, true, false, 'step'], [3, false, false, null], [4, false, false, null]
    ]);
    assert.equal(s.focus, 'nextLineBtn', '进入临时话题后焦点落在下一句');
    assert.equal(s.scrollY, 0);
    await page.screenshot({ path: path.join(OUT, '03-mobile-390-temp-start.png') });

    await sendLine(page);
    s = await snapshot(page);
    assert.equal(s.tempSent, 1);
    assert.equal(s.tempProgress, '1 / 3');
    assert.deepEqual(msgPairs(s), [
      ['cat', SCRIPT.stateCheck.opener],
      ['me', SCRIPT.stateCheck.lines[0].text],
      ['cat', SCRIPT.stateCheck.lines[0].replies[0]],
      ['cat', SCRIPT.stateCheck.lines[0].replies[1]]
    ]);
    assert.ok(s.nextLineText.includes(SCRIPT.stateCheck.lines[1].text), '下一句应换成第 2 句');
    assert.equal(s.summarizeDisabled, true);
    assert.equal(s.focus, 'nextLineBtn');
    assert.equal(s.stage, 2);

    // 结束：放弃临时话题，回原聊天；原聊天内容逐条一致
    await page.locator('#endTempBtn').click();
    await page.waitForTimeout(380);
    s = await snapshot(page);
    assert.equal(s.view, 'chat');
    assert.equal(s.mode, 'normal');
    assert.equal(s.stage, 1);
    assert.equal(s.title, '和眠眠猫聊两句');
    assert.equal(s.crumb, '陪聊演示 · 和眠眠猫说两句');
    assert.equal(s.chip, '脚本演示');
    assert.deepEqual(msgPairs(s), normalPairs, '结束临时话题后原聊天应完好');
    assert.deepEqual(s.sysLines, []);
    assert.equal(s.normalActionsHidden, false);
    assert.equal(s.tempActionsHidden, true);
    assert.equal(s.restartHidden, false);
    assert.equal(s.toast, '已结束记录状态，临时话题已删除，回到原来的聊天');
    assert.equal(s.toastShown, true);
    assert.equal(s.focusText, '陪我聊聊天');
    await page.waitForTimeout(1200);
    s = await snapshot(page);
    assert.deepEqual(msgPairs(s), normalPairs, '结束后延迟定时器不应再追加消息');
    assert.equal(s.typing, false);

    // 再次进入：应是全新的临时话题（0/3、只有开场白）
    await page.locator('#recordBtn').click();
    await page.waitForTimeout(320);
    s = await snapshot(page);
    assert.equal(s.tempProgress, '0 / 3');
    assert.deepEqual(msgPairs(s), [['cat', SCRIPT.stateCheck.opener]]);
    assert.deepEqual(s.sysLines, [TEMP_NOTE]);
    assert.equal(s.tempSent, 0);

    // 中途打断：点下一句后立刻结束，不等回复播完
    await page.locator('#nextLineBtn').click();
    await page.waitForTimeout(90);
    assert.equal((await snapshot(page)).busy, '1');
    await page.locator('#endTempBtn').click();
    await page.waitForTimeout(1500);
    s = await snapshot(page);
    assert.equal(s.mode, 'normal');
    assert.equal(s.view, 'chat');
    assert.equal(s.busy, '0');
    assert.equal(s.typing, false);
    assert.equal(s.recordBtnDisabled, false);
    assert.deepEqual(msgPairs(s), normalPairs, '打断时未播完的临时回复不能漏进原聊天');
    assert.deepEqual(s.chips.map((c) => c.text), ['陪我聊聊天', '给我讲讲你的一天', '我刚刚吃了好吃的']);
    ok('临时话题：新开保留原聊天、逐句推进、结束清空临时话题、再次进入 0/3、中途打断无残留');

    /* ============ D. 临时话题：3 句原话 + 短回复 → 整理成记录 ============ */
    await page.locator('#restartBtn').click();
    await page.waitForTimeout(320);
    await sendStarter(page, '今天有点累');
    const keptNormal = await snapshot(page);
    await page.locator('#recordBtn').click();
    await page.waitForTimeout(320);
    await sendLine(page);
    s = await snapshot(page);
    assert.equal(s.tempSent, 1);

    // 第 2 句用键盘 Enter 发送（按钮本身已有焦点）
    await page.locator('#nextLineBtn').focus();
    await page.keyboard.press('Enter');
    await waitIdle(page);
    s = await snapshot(page);
    assert.equal(s.tempSent, 2);
    assert.ok(s.messages.some((m) => m.who === 'me' && m.text === SCRIPT.stateCheck.lines[1].text), 'Enter 应能发送下一句');
    await sendLine(page);
    s = await snapshot(page);
    assert.equal(s.tempSent, 3);
    assert.equal(s.tempProgress, '3 / 3');
    assert.deepEqual(s.messages.filter((m) => m.who === 'me').map((m) => m.text), SCRIPT.stateCheck.lines.map((l) => l.text), '临时话题里说的 3 句 = 预览的 3 条原话');
    assert.deepEqual(s.messages.filter((m) => m.who === 'cat').map((m) => m.text), [SCRIPT.stateCheck.opener, ...SCRIPT.stateCheck.lines.flatMap((l) => l.replies)]);
    assert.equal(s.nextLineHidden, true, '3 句聊完后不再显示下一句');
    assert.equal(s.nextLineLabelHidden, true);
    assert.equal(s.tempDoneNoteHidden, false);
    assert.ok(s.tempDoneNote.includes('整理成记录'));
    assert.equal(s.summarizeDisabled, false, '3 句聊完后「整理成记录」应点亮');
    assert.equal(s.focus, 'summarizeBtn', '聊完焦点交给「整理成记录」');
    assert.equal(s.endDisabled, false);
    assert.deepEqual(s.steps.map((x) => [x.n, x.active, x.done]), [[1, false, true], [2, true, false], [3, false, false], [4, false, false]]);
    lay = await layout(page);
    assert.ok(lay.summarize && lay.summarize.bottom <= lay.footer.top + 1, '3 句聊完后「整理成记录」应完整露在底栏上方');
    assert.ok(lay.summarize.bottom <= lay.innerH && lay.summarize.top >= 0, '「整理成记录」应在视口内');
    const logGap = await page.evaluate(() => { const el = document.querySelector('#chatLog'); return el.scrollHeight - el.clientHeight - el.scrollTop; });
    assert.ok(logGap <= 2, '聊天记录内部应滚到最新一条');
    await page.screenshot({ path: path.join(OUT, '04-mobile-390-temp-done.png') });

    await page.locator('#summarizeBtn').click();
    await page.waitForTimeout(70);
    s = await snapshot(page);
    assert.equal(s.view, 'chat');
    assert.equal(s.summarizeText, '正在整理…');
    assert.equal(s.summarizeDisabled, true, '整理中按钮应禁用，避免重复点');
    await page.waitForFunction(() => document.documentElement.dataset.view === 'preview', { timeout: 5000 });
    await page.waitForTimeout(320);
    s = await snapshot(page);
    ok('临时话题 3 句：原话逐字进入预览、短回复齐全、聊完点亮整理；整理中有过渡态');

    /* ============ E. 预览：初始 + 点掉标签重排 + 摘要联动（沿用旧版逻辑） ============ */
    assert.equal(s.view, 'preview');
    assert.equal(s.mode, 'temp');
    assert.equal(s.stage, 3);
    assert.equal(s.title, '整理成记录');
    assert.equal(s.crumb, '整理成记录 · 先预览');
    assert.equal(s.chip, '可编辑草稿');
    assert.ok(s.lede.includes('点掉不认同的标签'));
    assert.equal(s.chatViewHidden, true);
    assert.equal(s.previewViewHidden, false);
    assert.equal(s.restartHidden, true);
    assert.equal(s.resetPreviewHidden, false);
    assert.equal(s.backHidden, false);
    assert.equal(s.backText, '← 回到临时话题（继续聊）');
    assert.equal(s.tempActionsHidden, true);
    assert.deepEqual(s.steps.map((x) => [x.n, x.active, x.done, x.current]), [
      [1, false, true, null], [2, false, true, null], [3, true, false, 'step'], [4, false, false, null]
    ]);
    assert.equal(s.focus, 'pageTitle', '进入预览焦点落到标题，读屏先读页面主题');
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']]);
    assert.deepEqual(s.lines.map((l) => l.ev), [['提不起劲'], ['昨晚醒了好几次'], ['不太想回消息']]);
    assert.deepEqual(s.lines.map((l) => l.nums), [['[1]'], ['[2]'], ['[3]']]);
    assert.equal(s.lines[0].text, '「这两天有点提不起劲[1]」');
    assert.equal(s.lines[1].text, '「昨晚醒了好几次[2]，早上有点没力气」');
    assert.equal(s.lines[2].text, '「不太想回消息[3]」');
    assert.equal(s.summary, INITIAL_SUMMARY);
    assert.equal(s.summaryChip, '可修改');
    assert.equal(s.autoBtnHidden, true);
    assert.equal(s.emptyHidden, true);
    assert.equal(s.modalHidden, true);

    lay = await layout(page);
    assert.equal(lay.innerW, 390);
    assert.ok(lay.scrollW <= 390 && lay.bodyScrollW <= 390, '预览不应横向滚动');
    assert.ok(lay.save && lay.save.bottom <= lay.footer.top + 1, '进入预览后「保存」应完整露在底栏上方');
    assert.ok(lay.save.bottom <= lay.innerH && lay.save.top >= 0, '保存按钮应在视口内');
    assert.ok(lay.save.h >= 44, '保存按钮热区 ≥44');
    assert.ok(lay.back && lay.back.h >= 44, '回到临时话题按钮热区 ≥44');
    assert.ok(lay.tagRects.length === 3 && lay.tagRects.every((t) => t.h >= 44 && t.w >= 44), '标签热区 ≥44');
    assert.ok(lay.title.top >= 0, '预览标题应仍在首屏可见');
    assert.ok(lay.summaryOverflow.scrollH <= lay.summaryOverflow.clientH + 2, '初始摘要不应被裁切');
    assert.equal(lay.visibleImgsOk, true);
    await page.screenshot({ path: path.join(OUT, '05-mobile-390-preview.png') });
    await page.screenshot({ path: path.join(OUT, '05-mobile-390-preview-full.png'), fullPage: true });
    ok('预览初始：3 标签/下划线/[1][2][3]/摘要/返回临时话题/恢复预览；保存完整可见、热区与滚动正常');

    // 点掉 3（不想回消息）
    await page.locator('.tag-pill[data-label="不想回消息"]').click();
    await page.waitForTimeout(60);
    let mid = await snapshot(page);
    assert.equal(mid.tags.filter((t) => t.removing).length, 1, '点击后先进入橙色待取消态');
    await page.waitForTimeout(480);
    s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2']]);
    assert.deepEqual(s.lines.map((l) => l.ev), [['提不起劲'], ['昨晚醒了好几次'], []]);
    assert.deepEqual(s.lines.map((l) => l.nums), [['[1]'], ['[2]'], []]);
    assert.equal(s.lines[2].text, '「不太想回消息」');
    assert.equal(s.lines[2].cancelled, true, '刚取消的原句应短暂带删除线提示');
    assert.equal(s.summary, '最近情绪偏低，睡眠变浅、夜间醒来多次。');
    assert.equal(s.toast, '已取消 1 个标签，编号已重排');
    assert.equal(s.toastShown, true);
    assert.equal(s.summaryChip, '可修改');
    assert.equal(s.focus, '睡不好', '移除后焦点交给相邻标签');
    await page.screenshot({ path: path.join(OUT, '06-mobile-390-preview-remove3.png') });
    await page.waitForTimeout(1250);
    s = await snapshot(page);
    assert.equal(s.lines[2].cancelled, false, '约 1 秒后删除线应复原');
    ok('取消 3：标签淡出、原句下划线与 [3] 消失、摘要去掉末句、toast/删除线、焦点交还相邻标签');

    // 恢复这份预览
    await page.locator('#resetPreviewBtn').click();
    await page.waitForTimeout(280);
    s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']]);
    assert.equal(s.summary, INITIAL_SUMMARY);
    assert.equal(s.toast, '已恢复这份预览');
    assert.equal(s.focus, 'resetPreviewBtn');
    ok('「恢复这份预览」只重置预览：标签/原话/摘要全回来，提示“已恢复这份预览”');

    // 取消中间的 2：原 [3] 变 [2]
    await clickTag(page, '睡不好');
    s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['不想回消息', '2']]);
    assert.deepEqual(s.lines.map((l) => l.ev), [['提不起劲'], [], ['不太想回消息']]);
    assert.deepEqual(s.lines.map((l) => l.nums), [['[1]'], [], ['[2]']]);
    assert.equal(s.lines[1].text, '「昨晚醒了好几次，早上有点没力气」');
    assert.equal(s.lines[2].text, '「不太想回消息[2]」');
    assert.equal(s.summary, '最近情绪偏低，不太想回消息。');
    assert.equal(s.focus, '不想回消息', '移除后焦点应交给相邻标签');
    await page.screenshot({ path: path.join(OUT, '07-mobile-390-preview-remove-middle.png') });
    ok('取消中间的 2：原 [3] 重排为 [2]、第 2 句恢复纯文本、摘要保留首末句');

    // 依次取消 1 / 2 / 3 → 空态 → 恢复
    await page.locator('#resetPreviewBtn').click();
    await page.waitForTimeout(260);
    await clickTag(page, '情绪低落');
    s = await snapshot(page);
    assertTags(s, [['睡不好', '1'], ['不想回消息', '2']]);
    assert.deepEqual(s.lines.map((l) => l.ev), [[], ['昨晚醒了好几次'], ['不太想回消息']]);
    assert.deepEqual(s.lines.map((l) => l.nums), [[], ['[1]'], ['[2]']]);
    assert.equal(s.lines[0].text, '「这两天有点提不起劲」');
    assert.equal(s.summary, '睡眠变浅、夜间醒来多次，不太想回消息。');

    await clickTag(page, '睡不好');
    s = await snapshot(page);
    assertTags(s, [['不想回消息', '1']]);
    assert.equal(s.lines[2].text, '「不太想回消息[1]」');
    assert.equal(s.summary, '不太想回消息。');

    await clickTag(page, '不想回消息');
    s = await snapshot(page);
    assert.equal(s.tags.length, 0);
    assert.equal(s.emptyHidden, false);
    assert.ok(s.emptyText.includes('恢复这份预览'));
    assert.deepEqual(s.lines.map((l) => l.ev), [[], [], []]);
    assert.equal(s.lines[0].text, '「这两天有点提不起劲」');
    assert.equal(s.summary, '');
    assert.equal(s.summaryPlaceholder, '标签都取消了，可以自己写一句…');
    assert.equal(s.focus, 'resetPreviewBtn', '全部取消后焦点交给恢复按钮');
    assert.equal(s.toast, '已取消 1 个标签，编号已重排');
    await page.screenshot({ path: path.join(OUT, '08-mobile-390-preview-all-removed.png') });

    await page.locator('#resetPreviewBtn').click();
    await page.waitForTimeout(260);
    s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']]);
    assert.equal(s.summary, INITIAL_SUMMARY);
    assert.equal(s.emptyHidden, true);
    assert.deepEqual(s.lines.map((l) => l.ev), [['提不起劲'], ['昨晚醒了好几次'], ['不太想回消息']]);
    ok('取消 1：顺延为 [1][2]；全部取消：空态/空摘要/焦点回恢复；恢复：3 标签与摘要回来');

    // 手动摘要：保留、恢复自动、同值=未改、清空=手动
    const custom = '今天想早一点睡，明天再回消息。';
    await page.fill('#summaryInput', custom);
    s = await snapshot(page);
    assert.equal(s.summary, custom);
    assert.equal(s.summaryChip, '已手动修改');
    assert.equal(s.autoBtnHidden, false);
    assert.ok(s.autoBtnH >= 44, '恢复自动摘要按钮热区 ≥44');
    assert.ok(s.summaryAria.includes('已手动修改'), 'textarea aria-label 同步手动状态');
    await page.screenshot({ path: path.join(OUT, '09-mobile-390-preview-manual-summary.png') });

    await clickTag(page, '不想回消息');
    s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2']]);
    assert.equal(s.summary, custom, '手动改过后取消标签不应覆盖');
    await page.locator('#summaryAutoBtn').click();
    await page.waitForTimeout(220);
    s = await snapshot(page);
    assert.equal(s.summary, '最近情绪偏低，睡眠变浅、夜间醒来多次。');
    assert.equal(s.summaryChip, '可修改');
    assert.equal(s.autoBtnHidden, true);
    assert.equal(s.focus, 'summaryInput');
    assert.equal(s.toast, '已恢复自动摘要');

    await page.fill('#summaryInput', '最近情绪偏低，睡眠变浅、夜间醒来多次。');
    s = await snapshot(page);
    assert.equal(s.summaryChip, '可修改', '输入恰好等于自动摘要视为未改');
    assert.equal(s.autoBtnHidden, true);
    await page.fill('#summaryInput', '');
    s = await snapshot(page);
    assert.equal(s.summaryChip, '已手动修改');
    assert.equal(s.summary, '');
    await page.locator('#resetPreviewBtn').click();
    await page.waitForTimeout(280);
    s = await snapshot(page);
    assert.equal(s.summary, INITIAL_SUMMARY);
    assert.equal(s.summaryChip, '可修改');
    ok('手动摘要：取消标签不被覆盖、标记已手动修改、可恢复自动；同值=干净、清空=手动；恢复预览清掉手动状态');

    /* ============ F. 回到临时话题（继续聊），再次整理会重置预览 ============ */
    await page.locator('#backToTempBtn').click();
    await page.waitForTimeout(380);
    s = await snapshot(page);
    assert.equal(s.view, 'chat');
    assert.equal(s.mode, 'temp');
    assert.equal(s.stage, 2);
    assert.equal(s.title, '让ta帮你记录状态');
    assert.equal(s.chatViewHidden, false);
    assert.equal(s.previewViewHidden, true);
    assert.equal(s.backHidden, true);
    assert.equal(s.tempSent, 3, '回到临时话题应保留 3 句进度');
    assert.equal(s.tempProgress, '3 / 3');
    assert.equal(s.messages.length, 10, '临时话题消息应全部保留（开场 1 + 我 3 + 眠眠猫 6）');
    assert.equal(s.nextLineHidden, true);
    assert.equal(s.tempDoneNoteHidden, false);
    assert.equal(s.summarizeDisabled, false);
    assert.equal(s.focus, 'summarizeBtn');
    lay = await layout(page);
    assert.ok(lay.summarize && lay.summarize.bottom <= lay.footer.top + 1, '回到临时话题后「整理成记录」仍应完整可见');
    await page.screenshot({ path: path.join(OUT, '10-mobile-390-back-to-temp.png') });

    await toPreview(page);
    s = await snapshot(page);
    assert.equal(s.view, 'preview');
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']], '再次整理会重置预览');
    assert.equal(s.summary, INITIAL_SUMMARY);
    assert.equal(s.summaryChip, '可修改');
    assert.equal(s.autoBtnHidden, true);
    assert.equal(s.emptyHidden, true);
    ok('回到临时话题：3 句进度与消息保留、整理按钮仍可见；再次整理重置预览');

    /* ============ G. 保存：临时话题自动删除，回原聊天（原聊天完整保留） ============ */
    await page.locator('#saveBtn').click();
    await page.waitForTimeout(380);
    s = await snapshot(page);
    assert.equal(s.modalHidden, false);
    assert.ok(s.modalText.includes('已写入这条记录'));
    assert.ok(s.modalText.includes('（演示数据，不上传）'));
    assert.ok(s.modalText.includes('临时话题已自动删除，已回到原来的聊天。真实 App 里保存后也是这样，原聊天完整保留。'));
    assert.ok(s.modalText.includes('回到原来的聊天'));
    assert.equal(s.toastShown, false, '打开保存弹层时应收起 toast');
    assert.equal(s.focus, 'saveClose');
    assert.equal(s.bodyOverflow, 'hidden');
    // 背景已经是原聊天：临时话题自动删了，原聊天 + 一条保存提示
    assert.equal(s.view, 'chat');
    assert.equal(s.mode, 'normal');
    assert.equal(s.stage, 4);
    assert.equal(s.title, '和眠眠猫聊两句');
    assert.equal(s.crumb, '陪聊演示 · 和眠眠猫说两句');
    assert.equal(s.chip, '脚本演示');
    assert.equal(s.chatViewHidden, false);
    assert.equal(s.previewViewHidden, true);
    assert.deepEqual(s.chips.map((c) => c.text), ['陪我聊聊天', '给我讲讲你的一天', '我刚刚吃了好吃的']);
    assert.deepEqual(s.sysLines, [SAVED_NOTE]);
    assert.deepEqual(msgPairs(s).slice(0, keptNormal.messages.length), msgPairs(keptNormal), '保存后原聊天应逐条保留');
    assert.equal(msgPairs(s)[msgPairs(s).length - 1][0], 'cat'); // 最后一条是 sys 之前的猫回复
    assert.ok(!msgPairs(s).some((m) => m[1] === SCRIPT.stateCheck.opener), '临时话题的开场白不应留在原聊天');
    assert.ok(!msgPairs(s).some((m) => m[1] === SCRIPT.stateCheck.lines[0].text), '临时话题里的原话不应混进原聊天');
    assert.equal(s.tempActionsHidden, true);
    assert.equal(s.normalActionsHidden, false);
    assert.equal(s.recordBtnDisabled, false);
    assert.equal(s.restartHidden, false);
    assert.equal(s.tempSent, 0, '临时话题发送进度应清零');
    assert.deepEqual(s.steps.map((x) => [x.n, x.active, x.done, x.current]), [
      [1, false, true, null], [2, false, true, null], [3, false, true, null], [4, true, true, 'step']
    ], '保存后四步走完，停在第 4 步');
    await page.screenshot({ path: path.join(OUT, '11-mobile-390-save-modal.png') });

    // 弹层焦点圈定
    await page.keyboard.press('Tab');
    assert.equal((await snapshot(page)).focus, 'saveClose');
    await page.keyboard.press('Shift+Tab');
    assert.equal((await snapshot(page)).focus, 'saveClose');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    s = await snapshot(page);
    assert.equal(s.modalHidden, true);
    assert.equal(s.focus, 'recordBtn', 'Esc 关闭后焦点回到原聊天的主按钮');
    assert.equal(s.bodyOverflow, '');
    assert.equal(s.view, 'chat');
    assert.equal(s.mode, 'normal');
    assert.equal(s.stage, 4);
    assert.deepEqual(s.sysLines, [SAVED_NOTE]);
    assert.deepEqual(msgPairs(s).slice(0, keptNormal.messages.length), msgPairs(keptNormal));
    lay = await layout(page);
    assert.ok(lay.record && lay.record.bottom <= lay.footer.top + 1 && lay.record.bottom <= lay.innerH, '关闭弹层后主按钮应完整可见');
    await page.screenshot({ path: path.join(OUT, '12-mobile-390-back-to-chat.png') });
    ok('保存：弹层文案/焦点圈定；背景已回原聊天（原聊天保留、临时话题自动删除、保存提示）；Esc 后焦点回主按钮');

    // 保存后再次点「让ta帮你记录状态」：全新 0/3 临时话题；结束后原聊天（含保存提示）不变
    const afterSavePairs = msgPairs(s);
    await page.locator('#recordBtn').click();
    await page.waitForTimeout(320);
    s = await snapshot(page);
    assert.equal(s.mode, 'temp');
    assert.equal(s.stage, 2);
    assert.equal(s.tempProgress, '0 / 3');
    assert.deepEqual(msgPairs(s), [['cat', SCRIPT.stateCheck.opener]]);
    assert.deepEqual(s.sysLines, [TEMP_NOTE]);
    await page.locator('#endTempBtn').click();
    await page.waitForTimeout(350);
    s = await snapshot(page);
    assert.equal(s.mode, 'normal');
    assert.equal(s.stage, 1);
    assert.deepEqual(msgPairs(s), afterSavePairs, '结束新临时话题后原聊天（含保存提示）不应被改动');
    assert.deepEqual(s.sysLines, [SAVED_NOTE]);
    ok('保存后再次记录：新临时话题从 0/3 开始；结束后原聊天与保存提示完整保留');

    /* ============ H. 重新开始 + 弹层其它关闭方式（按钮/背景） ============ */
    await page.locator('#restartBtn').click();
    await page.waitForTimeout(320);
    s = await snapshot(page);
    assert.equal(s.stage, 1);
    assert.equal(s.messages.length, 1);
    assert.equal(s.chips.length, 4);
    assert.deepEqual(s.sysLines, [], '重新开始应清掉保存提示');
    assert.equal(s.toast, '已重新开始演示');
    assert.equal(s.focusText, '今天有点累');
    ok('重新开始：清空原聊天/临时话题/保存提示，四句建议回来，焦点回第一句');

    // 第二次：按钮关闭
    await fullRunToPreview(page);
    await page.locator('#saveBtn').click();
    await page.waitForTimeout(320);
    assert.equal((await snapshot(page)).modalHidden, false);
    await page.locator('#saveClose').click();
    await page.waitForTimeout(300);
    s = await snapshot(page);
    assert.equal(s.modalHidden, true);
    assert.equal(s.view, 'chat');
    assert.equal(s.mode, 'normal');
    assert.equal(s.stage, 4);
    assert.equal(s.focus, 'recordBtn');
    assert.deepEqual(s.sysLines, [SAVED_NOTE]);
    assert.equal(s.bodyOverflow, '');

    // 第三次：点背景关闭
    await page.locator('#restartBtn').click();
    await page.waitForTimeout(320);
    await fullRunToPreview(page);
    await page.locator('#saveBtn').click();
    await page.waitForTimeout(320);
    assert.equal((await snapshot(page)).modalHidden, false);
    await page.locator('.modal-backdrop').click({ position: { x: 10, y: 10 } });
    await page.waitForTimeout(300);
    s = await snapshot(page);
    assert.equal(s.modalHidden, true);
    assert.equal(s.focus, 'recordBtn');
    assert.equal(s.view, 'chat');
    assert.equal(s.mode, 'normal');
    assert.equal(s.stage, 4);
    assert.equal(s.bodyOverflow, '');
    ok('保存弹层：按钮「回到原来的聊天」与点击背景都能关闭，背景已是原聊天、焦点归还');

    /* ============ I. 键盘全程：Tab/Enter 聊 → 临时话题 → 整理 → 预览取消标签 ============ */
    await page.locator('#restartBtn').click();
    await page.waitForTimeout(320);
    await page.locator('#restartBtn').focus();
    await page.keyboard.press('Tab');
    s = await snapshot(page);
    assert.equal(s.focusText, '今天有点累', 'Tab 从「重新开始」应到第一句建议');
    await page.keyboard.press('Enter');
    await waitIdle(page);
    s = await snapshot(page);
    assert.equal(s.messages[1].text, '今天有点累');
    assert.equal(s.focusText, '陪我聊聊天', 'Enter 发送后焦点到下一句');
    await page.locator('#restartBtn').click();
    await page.waitForTimeout(300);
    await page.locator('#recordBtn').click();
    await page.waitForTimeout(320);
    assert.equal((await snapshot(page)).focus, 'nextLineBtn');
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Enter');
      await waitIdle(page);
      s = await snapshot(page);
      assert.equal(s.tempSent, i + 1, 'Enter 应能逐句发送临时话题（第 ' + (i + 1) + ' 句）');
    }
    assert.equal(s.focus, 'summarizeBtn');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.documentElement.dataset.view === 'preview', { timeout: 5000 });
    await page.waitForTimeout(320);
    s = await snapshot(page);
    assert.equal(s.focus, 'pageTitle');
    await page.locator('#resetPreviewBtn').focus();
    await page.keyboard.press('Tab');
    assert.equal((await snapshot(page)).focus, 'backToTempBtn', 'Tab 顺序：恢复预览 → 回到临时话题');
    await page.keyboard.press('Tab');
    assert.equal((await snapshot(page)).focus, '情绪低落', 'Tab 顺序：回到临时话题 → 第一枚标签');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(650);
    s = await snapshot(page);
    assertTags(s, [['睡不好', '1'], ['不想回消息', '2']]);
    assert.equal(s.lines[0].text, '「这两天有点提不起劲」');
    assert.equal(s.lines[1].text, '「昨晚醒了好几次[1]，早上有点没力气」');
    assert.equal(s.lines[2].text, '「不太想回消息[2]」');
    assert.equal(s.summary, '睡眠变浅、夜间醒来多次，不太想回消息。');
    assert.equal(s.focus, '睡不好', 'Enter 取消后焦点到相邻标签');
    ok('键盘全程：Tab/Enter 发送陪聊、逐句临时话题、整理、预览取消标签与重排均可完成');

    assertNoNet(info, '390 主流程');
    await ctx.close();

    /* ============ J. 360×800 ============ */
    let p360 = await openPage(browser, baseUrl, { width: 360, height: 800, mobile: true });
    let p = p360.page;
    s = await snapshot(p);
    lay = await layout(p);
    assert.equal(lay.innerW, 360);
    assert.ok(lay.scrollW <= 360 && lay.bodyScrollW <= 360, '360 不应横向滚动');
    assert.ok(lay.scrollH <= 802, '360×800 初始首屏应完整: ' + lay.scrollH);
    assert.ok(lay.record && lay.record.bottom <= lay.footer.top + 1, '360 初始记录按钮不被底栏遮住');
    assert.ok(lay.record.h >= 44 && lay.chipRects.every((c) => c.h >= 44 && c.w >= 44), '360 热区');
    assert.equal(s.messages.length, 1);
    await sendStarter(p, '今天有点累');
    lay = await layout(p);
    assert.ok(lay.record && lay.record.bottom <= lay.footer.top + 1, '360 聊天回复后主按钮可见');
    await fullRunToPreview(p);
    s = await snapshot(p);
    assert.equal(s.view, 'preview');
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']]);
    lay = await layout(p);
    assert.ok(lay.scrollW <= 360, '360 预览不应横向滚动');
    assert.ok(lay.save && lay.save.bottom <= lay.footer.top + 1, '360 预览「保存」应露在底栏上方');
    assert.ok(lay.save.bottom <= lay.innerH && lay.save.top >= 0, '360 保存应在视口内');
    assert.ok(lay.title.top >= 0 && lay.title.bottom <= lay.footer.top, '360 预览标题应可见');
    assert.ok(lay.tagRects.every((t) => t.h >= 44 && t.w >= 44), '360 标签热区');
    assert.ok(lay.back && lay.back.h >= 44, '360 返回按钮热区');
    await p.screenshot({ path: path.join(OUT, '13-mobile-360-preview.png') });
    assertNoNet(p360.info, '360');
    await p360.ctx.close();
    ok('360×800：初始/聊天/预览无横向滚动，主按钮与保存完整可见，热区与标题正常');

    /* ============ K. 320×700（最小宽度，允许纵向滚动） ============ */
    let p320 = await openPage(browser, baseUrl, { width: 320, height: 700, mobile: true });
    p = p320.page;
    s = await snapshot(p);
    lay = await layout(p);
    assert.equal(lay.innerW, 320);
    assert.ok(lay.scrollW <= 320 && lay.bodyScrollW <= 320, '320 不应横向滚动');
    assert.equal(s.chips.length, 4);
    assert.ok(lay.chipRects.every((c) => c.h >= 44 && c.w >= 44), '320 建议热区');
    assert.ok(lay.record && lay.record.h >= 44, '320 记录按钮热区');
    // 320 允许纵向滚动：用户滑到底后，主按钮应完整落在底栏上方
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await p.waitForTimeout(200);
    lay = await layout(p);
    assert.ok(lay.record.bottom <= lay.footer.top + 1, '320 滚动后主按钮不被底栏遮住');
    await p.locator('#recordBtn').click();
    await p.waitForTimeout(320);
    for (let i = 0; i < 3; i++) await sendLine(p);
    s = await snapshot(p);
    assert.equal(s.tempSent, 3);
    lay = await layout(p);
    assert.ok(lay.summarize && lay.summarize.bottom <= lay.footer.top + 1, '320 聊完 3 句后「整理成记录」应被滚到底栏上方');
    assert.ok(lay.summarize.bottom <= lay.innerH, '320 整理按钮应在视口内');
    await toPreview(p);
    s = await snapshot(p);
    assert.equal(s.view, 'preview');
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']]);
    lay = await layout(p);
    assert.ok(lay.scrollW <= 320, '320 预览不应横向滚动');
    assert.ok(lay.save && lay.save.bottom <= lay.footer.top + 1, '320 预览「保存」应露在底栏上方');
    assert.ok(lay.save.bottom <= lay.innerH && lay.save.top >= 0, '320 保存应在视口内');
    assert.ok(lay.save.h >= 44, '320 保存热区');
    await p.screenshot({ path: path.join(OUT, '14-mobile-320-preview.png') });
    assertNoNet(p320.info, '320');
    await p320.ctx.close();
    ok('320×700：无横向滚动、热区达标；允许纵向滚动，整理与保存都会被滚到底栏上方可见');

    /* ============ L. 桌面 1280×800 ============ */
    let pdesk = await openPage(browser, baseUrl, { width: 1280, height: 800, mobile: false, dpr: 1 });
    p = pdesk.page;
    s = await snapshot(p);
    lay = await layout(p);
    assert.ok(lay.scrollW <= 1280, '桌面不应横向滚动');
    assert.ok(lay.scrollH <= 802, '1280×800 初始应整页可见: ' + lay.scrollH);
    assert.ok(lay.record && lay.record.bottom <= lay.footer.top + 1, '桌面初始主按钮不被底栏遮住');
    assert.equal(lay.mascot.visible, true, '桌面大肥鱼装饰应显示');
    assert.ok(lay.mascot.w > 200, '大肥鱼宽度应 >200');
    await p.screenshot({ path: path.join(OUT, '15-desktop-1280-chat-initial.png') });
    await sendStarter(p, '今天有点累');
    lay = await layout(p);
    assert.ok(lay.record && lay.record.bottom <= lay.footer.top + 1, '桌面聊天后主按钮可见');
    await fullRunToPreview(p);
    s = await snapshot(p);
    assert.equal(s.view, 'preview');
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']]);
    lay = await layout(p);
    assert.ok(lay.scrollW <= 1280, '桌面预览不应横向滚动');
    assert.ok(lay.save && lay.save.bottom <= lay.footer.top + 1, '桌面预览保存不被底栏遮住');
    assert.ok(lay.title.top >= 0, '桌面预览标题可见');
    assert.equal(lay.mascot.visible, true);
    await p.screenshot({ path: path.join(OUT, '16-desktop-1280-preview.png') });
    assertNoNet(pdesk.info, '桌面');
    await pdesk.ctx.close();
    ok('桌面 1280×800：初始整页可见、主按钮/保存不被遮挡、大肥鱼显示、预览流正常');

    /* ============ M. file:// 双击打开，完整主流程可用 ============ */
    const fileUrl = pathToFileURL(path.join(ROOT, 'index.html')).href;
    let pfile = await openPage(browser, fileUrl, { width: 390, height: 844, mobile: true });
    p = pfile.page;
    const fileInfo = await p.evaluate(() => ({
      protocol: location.protocol,
      fonts: { sans: document.fonts.check('15px "Noto Sans SC Subset"'), serif: document.fonts.check('20px "Noto Serif SC Subset"'), status: document.fonts.status },
      imgsOk: [...document.images].filter((i) => i.offsetParent !== null).every((i) => i.complete && i.naturalWidth > 0)
    }));
    assert.equal(fileInfo.protocol, 'file:');
    assert.equal(fileInfo.imgsOk, true, 'file:// 下图片应加载');
    assert.equal(fileInfo.fonts.sans, true, 'file:// 下字体应加载');
    await sendStarter(p, '今天有点累');
    s = await snapshot(p);
    assert.deepEqual(msgPairs(s).slice(1), [['me', '今天有点累'], ['cat', '唔…今天有点累啊。'], ['cat', '那就先不用打起精神。'], ['cat', '本猫陪你趴一会儿。']]);
    await fullRunToPreview(p);
    await clickTag(p, '不想回消息');
    s = await snapshot(p);
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2']]);
    assert.equal(s.lines[2].text, '「不太想回消息」');
    assert.equal(s.summary, '最近情绪偏低，睡眠变浅、夜间醒来多次。');
    await p.locator('#saveBtn').click();
    await p.waitForTimeout(320);
    s = await snapshot(p);
    assert.equal(s.modalHidden, false);
    assert.equal(s.view, 'chat');
    assert.equal(s.mode, 'normal');
    assert.deepEqual(s.sysLines, [SAVED_NOTE]);
    await p.locator('#saveClose').click();
    await p.waitForTimeout(300);
    s = await snapshot(p);
    assert.equal(s.modalHidden, true);
    assert.equal(s.focus, 'recordBtn');
    assert.ok(!msgPairs(s).some((m) => m[1] === SCRIPT.stateCheck.lines[2].text), '临时话题原话不混进原聊天');
    assertNoNet(pfile.info, 'file://');
    await p.screenshot({ path: path.join(OUT, '17-mobile-file-url-after-save.png') });
    await pfile.ctx.close();
    ok('file:// 双击打开：无需服务器即可完成 陪聊→临时话题→预览取消→保存回原聊天，图片/字体正常');

    /* ============ N. prefers-reduced-motion 下流程仍完整 ============ */
    let prm = await openPage(browser, baseUrl, { width: 390, height: 844, mobile: true, reducedMotion: 'reduce' });
    p = prm.page;
    await sendStarter(p, '给我讲讲你的一天');
    s = await snapshot(p);
    assert.deepEqual(msgPairs(s).slice(1), [
      ['me', '给我讲讲你的一天'],
      ['cat', '今天睡了三次。'],
      ['cat', '窗台一次，键盘旁边一次，还有一次在晒暖的被子里。'],
      ['cat', '梦里有很大的鱼。']
    ]);
    await fullRunToPreview(p);
    await clickTag(p, '睡不好');
    s = await snapshot(p);
    assertTags(s, [['情绪低落', '1'], ['不想回消息', '2']]);
    assert.equal(s.summary, '最近情绪偏低，不太想回消息。');
    lay = await layout(p);
    assert.ok(lay.save && lay.save.bottom <= lay.footer.top + 1, '减少动效下保存仍完整可见');
    assertNoNet(prm.info, 'reduced-motion');
    await prm.ctx.close();
    ok('prefers-reduced-motion：陪聊/临时话题/整理/预览取消/保存流程与滚动露出均正常');

    /* ============ O. 合规与红线（源码/页面文案） ============ */
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const jsAll = ['toy-logic.js', 'demo.js', 'demo-data.js', 'demo-data.json', 'chat-scripts.js', 'chat-scripts.json']
      .map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    for (const bad of ['sk-', 'api_key', 'apiKey', 'Authorization', 'fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'localStorage', 'sessionStorage']) {
      assert.equal(html.includes(bad), false, 'index.html 不应包含：' + bad);
      assert.equal(jsAll.includes(bad), false, 'JS 不应包含：' + bad);
    }
    for (const text of [
      '参考，不是诊断', '演示数据，非真实用户记录', '聊天为脚本演示，非真实模型回复',
      '不提供诊断、治疗或心理咨询', 'DeepSeek API Key', '如有立即危险请拨 120 / 110',
      '脚本演示', '不是真实模型回复', '（演示数据，不上传）'
    ]) {
      assert.ok(html.includes(text), 'index.html 应包含合规文案：' + text);
    }
    assert.ok(html.includes('<title>眠眠手记 · 聊两句，再把今天记下来</title>'));
    assert.ok(html.includes('og:title') && html.includes('聊两句，再把今天记下来'));
    assert.equal(/<input\b/.test(html), false, '页面聊天不应有自由输入框（仅预览的摘要 textarea）');
    assert.equal((html.match(/<textarea\b/g) || []).length, 1, '只允许预览的摘要编辑框');
    assert.ok(!/主人|糖糖/.test(html), '页面文案不应出现主人/糖糖');
    ok('合规红线：无 Key/无网络/无存储调用；演示数据/脚本演示/参考不是诊断/API Key/紧急电话齐全；无自由输入');

    assert.equal(results.length, 22, '应通过 22 组测试');
    console.log('\nALL UI TESTS PASSED (' + results.length + ')');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error('\nTEST FAILED:', e && e.stack ? e.stack : e); process.exitCode = 1; });
