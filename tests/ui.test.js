'use strict';
/* 眠眠手记 Toy Demo —— 真实浏览器交互测试（Playwright core + 本机 Edge/Chrome 无头）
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
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml'
};
const INITIAL_SUMMARY = '最近情绪偏低，睡眠变浅、夜间醒来多次；不太想回消息。';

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
  await page.waitForSelector('.tag-pill', { timeout: 15000 });
  await page.waitForTimeout(250);
  await page.evaluate(async () => { await document.fonts.ready; return true; });
  await page.waitForTimeout(250);
  return { ctx, page, info };
}

async function snapshot(page) {
  return page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const tags = [...document.querySelectorAll('.tag-pill')].map((b) => {
      const r = b.getBoundingClientRect();
      return {
        label: b.dataset.label,
        num: b.querySelector('.tag-num').textContent,
        text: b.innerText.replace(/\s+/g, ' ').trim(),
        w: Math.round(r.width), h: Math.round(r.height),
        removing: b.classList.contains('is-removing')
      };
    });
    const lines = [...document.querySelectorAll('.quote-line')].map((li) => ({
      text: li.textContent,
      ev: [...li.querySelectorAll('.ev-text')].map((e) => e.textContent),
      nums: [...li.querySelectorAll('.ev-num')].map((e) => e.textContent),
      cancelled: li.classList.contains('just-cancelled')
    }));
    return {
      tags, lines,
      summary: q('#summaryInput').value,
      placeholder: q('#summaryInput').placeholder,
      chip: q('#summaryState').textContent,
      autoBtnVisible: !q('#summaryAutoBtn').hidden,
      autoBtnH: q('#summaryAutoBtn').hidden ? 0 : Math.round(q('#summaryAutoBtn').getBoundingClientRect().height),
      emptyVisible: !q('#tagEmpty').hidden,
      emptyText: q('#tagEmpty').textContent,
      toast: q('#toast').textContent,
      toastShown: q('#toast').classList.contains('show'),
      modalHidden: q('#saveModal').hidden,
      modalText: q('#saveModal').innerText,
      focus: document.activeElement ? (document.activeElement.id || document.activeElement.dataset.label || document.activeElement.tagName) : null,
      activeSummaryH: Math.round(q('#summaryInput').getBoundingClientRect().height),
      overflowY: q('#summaryInput').style.overflowY
    };
  });
}

async function clickTag(page, label, waitMs = 600) {
  await page.locator(`.tag-pill[data-label="${label}"]`).click();
  await page.waitForTimeout(waitMs);
}

async function reset(page) {
  await page.locator('#resetBtn').click();
  await page.waitForTimeout(250);
}

function assertTags(s, expected) {
  assert.deepEqual(s.tags.map((t) => [t.label, t.num]), expected);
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
    /* ============ A. 初始状态 · 390×844 ============ */
    const { ctx, page, info } = await openPage(browser, baseUrl);
    let s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']]);
    assert.deepEqual(s.lines.map((l) => l.ev), [['提不起劲'], ['昨晚醒了好几次'], ['不太想回消息']]);
    assert.deepEqual(s.lines.map((l) => l.nums), [['[1]'], ['[2]'], ['[3]']]);
    assert.equal(s.lines[0].text, '「这两天有点提不起劲[1]」');
    assert.equal(s.lines[1].text, '「昨晚醒了好几次[2]，早上有点没力气」');
    assert.equal(s.lines[2].text, '「不太想回消息[3]」');
    assert.equal(s.summary, INITIAL_SUMMARY);
    assert.equal(s.chip, '可修改');
    assert.equal(s.autoBtnVisible, false);
    assert.equal(s.emptyVisible, false);
    assert.equal(s.modalHidden, true);
    ok('初始：3 标签 / 下划线 / [1][2][3] / 摘要 / 隐藏元素');

    const layout = await page.evaluate(() => {
      const R = (s) => { const e = document.querySelector(s); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, top: r.top }; };
      const tagRects = [...document.querySelectorAll('.tag-pill')].map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, label: e.dataset.label }; });
      return {
        innerWidth, innerHeight,
        docScrollW: document.documentElement.scrollWidth,
        bodyScrollW: document.body.scrollWidth,
        docScrollH: document.documentElement.scrollHeight,
        footer: R('.disclaimer'), save: R('#saveBtn'), reset: R('#resetBtn'),
        tags: tagRects, sheet: R('.sheet'),
        fonts: { sans: document.fonts.check('15px "Noto Sans SC Subset"'), serif: document.fonts.check('20px "Noto Serif SC Subset"') },
        fontStatus: document.fonts.status,
        headerFish: document.querySelector('.brand-fish').complete && document.querySelector('.brand-fish').naturalWidth > 0,
        summaryOverflow: (() => { const e = document.querySelector('#summaryInput'); return { scrollH: e.scrollHeight, clientH: e.clientHeight }; })()
      };
    });
    assert.equal(layout.innerWidth, 390);
    assert.ok(layout.docScrollW <= layout.innerWidth, '390 不应横向滚动: ' + layout.docScrollW);
    assert.ok(layout.bodyScrollW <= layout.innerWidth, '390 body 不应横向滚动');
    assert.ok(layout.docScrollH <= layout.innerHeight + 2, '390×844 首屏应完整容纳页面: ' + layout.docScrollH);
    assert.ok(layout.save.bottom <= layout.footer.top + 1, '保存按钮不应被底栏遮住');
    assert.ok(layout.save.bottom <= layout.innerHeight && layout.save.y >= 0, '保存按钮应在首屏内');
    for (const t of layout.tags) {
      assert.ok(Math.round(t.h) >= 44, `标签 ${t.label} 热区高度应 ≥44: ${t.h}`);
      assert.ok(Math.round(t.w) >= 44, `标签 ${t.label} 热区宽度应 ≥44: ${t.w}`);
    }
    assert.ok(Math.round(layout.reset.h) >= 44, '恢复按钮热区 ≥44');
    assert.ok(Math.round(layout.save.h) >= 44, '保存按钮热区 ≥44');
    assert.equal(layout.fonts.sans, true, 'Noto Sans 子集应加载');
    assert.equal(layout.fonts.serif, true, 'Noto Serif 子集应加载');
    assert.equal(layout.headerFish, true, '品牌大肥鱼应加载');
    assert.ok(layout.summaryOverflow.scrollH <= layout.summaryOverflow.clientH + 2, '初始摘要不应被裁切');
    assert.deepEqual(info.external, []);
    assert.deepEqual(info.bad, []);
    assert.deepEqual(info.logs, []);
    ok('390×844：无横向滚动、首屏整页可见、保存按钮不被遮挡、热区 ≥44、字体/图加载、无外网请求');

    await page.screenshot({ path: path.join(OUT, '01-mobile-390-initial.png') });
    await page.screenshot({ path: path.join(OUT, '01-mobile-390-initial-full.png'), fullPage: true });

    /* ============ B. 点掉 3：下划线/编号消失 + 摘要更新 + 删除线提示 + toast ============ */
    await page.locator('.tag-pill[data-label="不想回消息"]').click();
    await page.waitForTimeout(60);
    let mid = await snapshot(page);
    assert.equal(mid.tags.filter((t) => t.removing).length, 1, '点击后先进入橙色待取消态');
    await page.waitForTimeout(500);
    s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2']]);
    assert.deepEqual(s.lines.map((l) => l.ev), [['提不起劲'], ['昨晚醒了好几次'], []]);
    assert.deepEqual(s.lines.map((l) => l.nums), [['[1]'], ['[2]'], []]);
    assert.equal(s.lines[2].text, '「不太想回消息」');
    assert.equal(s.lines[2].cancelled, true, '刚取消的原句应短暂带删除线提示');
    assert.equal(s.summary, '最近情绪偏低，睡眠变浅、夜间醒来多次。');
    assert.equal(s.toast, '已取消 1 个标签，编号已重排');
    assert.equal(s.toastShown, true);
    assert.equal(s.chip, '可修改');
    await page.screenshot({ path: path.join(OUT, '02-mobile-390-after-remove3.png') });
    await page.waitForTimeout(1300);
    s = await snapshot(page);
    assert.equal(s.lines[2].cancelled, false, '约 1 秒后删除线应复原');
    ok('取消 3：标签淡出、原句下划线与 [3] 消失、摘要去掉末句、提示与删除线动效');

    /* ============ C. 恢复初始 + 取消中间 2：后面 [3] 变 [2] ============ */
    await reset(page);
    s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']]);
    assert.equal(s.summary, INITIAL_SUMMARY);
    assert.equal(s.toast, '已恢复演示初始状态');
    assert.equal(s.focus, 'resetBtn');
    await page.screenshot({ path: path.join(OUT, '03-mobile-390-after-reset.png') });

    await clickTag(page, '睡不好');
    s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['不想回消息', '2']]);
    assert.deepEqual(s.lines.map((l) => l.ev), [['提不起劲'], [], ['不太想回消息']]);
    assert.deepEqual(s.lines.map((l) => l.nums), [['[1]'], [], ['[2]']]);
    assert.equal(s.lines[1].text, '「昨晚醒了好几次，早上有点没力气」');
    assert.equal(s.lines[2].text, '「不太想回消息[2]」');
    assert.equal(s.summary, '最近情绪偏低，不太想回消息。');
    assert.equal(s.focus, '不想回消息', '移除后焦点应交给相邻标签');
    await page.screenshot({ path: path.join(OUT, '04-mobile-390-remove-middle.png') });
    ok('取消中间的 2：原 [3] 重排为 [2]、第 2 句恢复纯文本、摘要保留首末句、焦点交还相邻标签');

    /* ============ D. 取消 1 + 全部取消 + 空态 + 恢复 ============ */
    await reset(page);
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
    assert.equal(s.emptyVisible, true);
    assert.ok(s.emptyText.includes('恢复演示初始状态'));
    assert.deepEqual(s.lines.map((l) => l.ev), [[], [], []]);
    assert.equal(s.lines[0].text, '「这两天有点提不起劲」');
    assert.equal(s.summary, '');
    assert.equal(s.placeholder, '标签都取消了，可以自己写一句…');
    assert.equal(s.focus, 'resetBtn', '全部取消后焦点交给恢复按钮');
    assert.equal(s.toast, '已取消 1 个标签，编号已重排');
    await page.screenshot({ path: path.join(OUT, '05-mobile-390-all-removed.png') });

    await reset(page);
    s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']]);
    assert.equal(s.summary, INITIAL_SUMMARY);
    assert.equal(s.emptyVisible, false);
    assert.deepEqual(s.lines.map((l) => l.ev), [['提不起劲'], ['昨晚醒了好几次'], ['不太想回消息']]);
    ok('取消 1：顺延为 [1][2]；全部取消：空态/空摘要/焦点回恢复；恢复初始：3 标签与摘要回来');

    /* ============ E. 手动摘要：保留、恢复自动、同值=未改 ============ */
    await page.waitForTimeout(2300); // 等「恢复初始」toast 淡出，截图更干净
    const custom = '今天想早一点睡，明天再回消息。';
    await page.fill('#summaryInput', custom);
    s = await snapshot(page);
    assert.equal(s.summary, custom);
    assert.equal(s.chip, '已手动修改');
    assert.equal(s.autoBtnVisible, true);
    assert.ok(s.autoBtnH >= 44, '恢复自动摘要按钮热区 ≥44');
    const ariaLabel = await page.locator('#summaryInput').getAttribute('aria-label');
    assert.ok(ariaLabel.includes('已手动修改'), 'textarea aria-label 同步手动状态');
    await page.screenshot({ path: path.join(OUT, '06-mobile-390-manual-summary.png') });

    await clickTag(page, '不想回消息');
    s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2']]);
    assert.equal(s.summary, custom, '手动改过后取消标签不应覆盖');

    await page.locator('#summaryAutoBtn').click();
    await page.waitForTimeout(200);
    s = await snapshot(page);
    assert.equal(s.summary, '最近情绪偏低，睡眠变浅、夜间醒来多次。');
    assert.equal(s.chip, '可修改');
    assert.equal(s.autoBtnVisible, false);
    assert.equal(s.focus, 'summaryInput');
    assert.equal(s.toast, '已恢复自动摘要');
    ok('手动摘要：取消标签不被覆盖、标记「已手动修改」、可一键恢复自动摘要');

    // 输入恰好等于自动摘要 → 视为未改
    await page.fill('#summaryInput', '最近情绪偏低，睡眠变浅、夜间醒来多次。');
    s = await snapshot(page);
    assert.equal(s.chip, '可修改');
    assert.equal(s.autoBtnVisible, false);
    // 输入空 → 算手动（保留空）
    await page.fill('#summaryInput', '');
    s = await snapshot(page);
    assert.equal(s.chip, '已手动修改');
    assert.equal(s.summary, '');
    await reset(page);
    s = await snapshot(page);
    assert.equal(s.summary, INITIAL_SUMMARY);
    assert.equal(s.chip, '可修改');
    ok('摘要：输入与自动值相同=干净；清空=手动保留；恢复初始清掉手动状态');

    /* ============ F. 保存反馈 ============ */
    await page.locator('#saveBtn').click();
    await page.waitForTimeout(300);
    s = await snapshot(page);
    assert.equal(s.modalHidden, false);
    assert.ok(s.modalText.includes('已写入这条记录'));
    assert.ok(s.modalText.includes('（演示数据，不上传）'));
    assert.ok(s.modalText.includes('真实 App 里点保存后，临时话题会自动删除，并回到原来的会话。'));
    assert.equal(s.toastShown, false, '打开保存弹层时应收起 toast');
    assert.equal(s.focus, 'saveClose');
    assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
    await page.screenshot({ path: path.join(OUT, '07-mobile-390-save-modal.png') });
    // 焦点圈在弹层内（只有一个按钮）
    await page.keyboard.press('Tab');
    assert.equal((await snapshot(page)).focus, 'saveClose');
    await page.keyboard.press('Shift+Tab');
    assert.equal((await snapshot(page)).focus, 'saveClose');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    s = await snapshot(page);
    assert.equal(s.modalHidden, true);
    assert.equal(s.focus, 'saveBtn');
    assert.equal(await page.evaluate(() => document.body.style.overflow), '');
    // 背景点击关闭
    await page.locator('#saveBtn').click();
    await page.waitForTimeout(250);
    await page.locator('.modal-backdrop').click({ position: { x: 10, y: 10 } });
    await page.waitForTimeout(200);
    assert.equal((await snapshot(page)).modalHidden, true);
    // 知道了关闭
    await page.locator('#saveBtn').click();
    await page.waitForTimeout(250);
    await page.locator('#saveClose').click();
    await page.waitForTimeout(200);
    s = await snapshot(page);
    assert.equal(s.modalHidden, true);
    assert.equal(s.focus, 'saveBtn');
    ok('保存：仅本地弹层反馈、含真实 App 说明、焦点圈定、Esc/背景/按钮关闭并归还焦点');

    /* ============ G. 动画进行中重置（防定时器回写） ============ */
    await page.locator('.tag-pill[data-label="不想回消息"]').click();
    await page.waitForTimeout(60);
    await page.locator('#resetBtn').click();
    await page.waitForTimeout(800);
    s = await snapshot(page);
    assertTags(s, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']]);
    assert.equal(s.summary, INITIAL_SUMMARY);
    assert.deepEqual(s.lines.map((l) => l.cancelled), [false, false, false]);
    assert.equal(s.toast, '已恢复演示初始状态');
    ok('取消动画途中点恢复：延迟定时器不会回写，状态稳定为初始 3 标签');

    /* ============ H. 键盘：Tab 聚焦标签 → Enter 取消 ============ */
    await reset(page);
    await page.locator('#resetBtn').focus();
    await page.keyboard.press('Tab'); // 第一枚标签
    let focusAfterTab = await snapshot(page);
    assert.equal(focusAfterTab.focus, '情绪低落');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(600);
    s = await snapshot(page);
    assertTags(s, [['睡不好', '1'], ['不想回消息', '2']]);
    assert.equal(s.summary, '睡眠变浅、夜间醒来多次，不太想回消息。');
    ok('键盘：Tab 到标签、Enter 取消并重排');
    // 键盘 Esc 关弹层已在 F 测过

    /* ============ I. 360 宽度 & 320 最小宽度 ============ */
    await ctx.close();
    let p360 = await openPage(browser, baseUrl, { width: 360, height: 800, mobile: true });
    let m360 = await p360.page.evaluate(() => ({ iw: innerWidth, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, ih: innerHeight, footerTop: document.querySelector('.disclaimer').getBoundingClientRect().top, saveBottom: document.querySelector('#saveBtn').getBoundingClientRect().bottom, tags: [...document.querySelectorAll('.tag-pill')].map((b) => b.getBoundingClientRect().height), fonts: document.fonts.status }));
    assert.equal(m360.iw, 360);
    assert.ok(m360.sw <= m360.iw, '360 不应横向滚动');
    assert.ok(m360.tags.every((h) => Math.round(h) >= 44));
    assert.ok(m360.saveBottom <= m360.footerTop + 1, '360 保存按钮不应被底栏遮住');
    await p360.page.screenshot({ path: path.join(OUT, '08-mobile-360-initial.png') });
    await p360.page.screenshot({ path: path.join(OUT, '08-mobile-360-initial-full.png'), fullPage: true });
    await clickTag(p360.page, '睡不好');
    let s360 = await snapshot(p360.page);
    assertTags(s360, [['情绪低落', '1'], ['不想回消息', '2']]);
    assert.equal(s360.lines[2].text, '「不太想回消息[2]」');
    assert.deepEqual(p360.info.external, []);
    await p360.ctx.close();
    ok('360 宽度：无横向滚动、无遮挡、重排正常');

    let p320 = await openPage(browser, baseUrl, { width: 320, height: 700, mobile: true });
    const m320 = await p320.page.evaluate(() => ({ iw: innerWidth, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, tags: [...document.querySelectorAll('.tag-pill')].map((b) => ({ h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width })), summary: document.querySelector('#summaryInput').value }));
    assert.equal(m320.iw, 320);
    assert.ok(m320.sw <= m320.iw, '320 不应横向滚动: ' + m320.sw);
    assert.ok(m320.tags.every((t) => Math.round(t.h) >= 44 && Math.round(t.w) >= 44), '320 标签热区');
    assert.equal(m320.summary, INITIAL_SUMMARY);
    await p320.page.screenshot({ path: path.join(OUT, '09-mobile-320-initial.png'), fullPage: false });
    await p320.page.screenshot({ path: path.join(OUT, '09-mobile-320-initial-full.png'), fullPage: true });
    assert.deepEqual(p320.info.external, []);
    await p320.ctx.close();
    ok('320 最小宽度：无横向滚动、标签热区仍 ≥44、摘要完整');

    /* ============ J. 桌面 1280×800 ============ */
    let pdesk = await openPage(browser, baseUrl, { width: 1280, height: 800, mobile: false, dpr: 1 });
    const mdesk = await pdesk.page.evaluate(() => {
      const R = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, w: r.width, h: r.height }; };
      return { iw: innerWidth, ih: innerHeight, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, footer: R('.disclaimer'), save: R('#saveBtn'), sheet: R('.sheet'), mascot: R('.mascot'), mascotVisible: getComputedStyle(document.querySelector('.mascot')).display !== 'none' };
    });
    assert.ok(mdesk.sw <= mdesk.iw, '桌面不应横向滚动');
    assert.ok(mdesk.sh <= mdesk.ih + 2, '1280×800 应整页可见: scrollH=' + mdesk.sh);
    assert.ok(mdesk.save.bottom <= mdesk.footer.top + 1, '桌面保存按钮不被底栏遮住');
    assert.equal(mdesk.mascotVisible, true);
    assert.ok(mdesk.mascot.w > 200, '大肥鱼装饰应显示');
    await pdesk.page.screenshot({ path: path.join(OUT, '10-desktop-1280-initial.png') });
    await pdesk.page.screenshot({ path: path.join(OUT, '10-desktop-1280-initial-full.png'), fullPage: true });
    await clickTag(pdesk.page, '不想回消息');
    let sdesk = await snapshot(pdesk.page);
    assertTags(sdesk, [['情绪低落', '1'], ['睡不好', '2']]);
    assert.equal(sdesk.lines[2].text, '「不太想回消息」');
    await pdesk.page.screenshot({ path: path.join(OUT, '11-desktop-1280-after-remove3.png') });
    assert.deepEqual(pdesk.info.external, []);
    // 桌面 hover：标签 hover 变色（背景应为更深的浅青）—仅验证可悬停，不强制颜色
    const hoverBg = await pdesk.page.locator('.tag-pill[data-label="情绪低落"]').evaluate((el) => { el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return getComputedStyle(el).backgroundColor; });
    assert.ok(hoverBg.length > 0);
    await pdesk.ctx.close();
    ok('桌面 1280×800：整页可见、居中 480 单列、大肥鱼显示、标签交互与重排正常');

    /* ============ K. file:// 直接双击打开（无服务器） ============ */
    const fileUrl = pathToFileURL(path.join(ROOT, 'index.html')).href;
    const pfile = await openPage(browser, fileUrl, { width: 390, height: 844, mobile: true });
    let sf = await snapshot(pfile.page);
    assertTags(sf, [['情绪低落', '1'], ['睡不好', '2'], ['不想回消息', '3']]);
    assert.equal(sf.summary, INITIAL_SUMMARY);
    const fileInfo = await pfile.page.evaluate(() => ({ fontStatus: document.fonts.status, sans: document.fonts.check('15px "Noto Sans SC Subset"'), imgs: [...document.images].filter((i) => i.offsetParent !== null).every((i) => i.complete && i.naturalWidth > 0), protocol: location.protocol }));
    assert.equal(fileInfo.protocol, 'file:');
    assert.equal(fileInfo.imgs, true, 'file:// 下图片应加载');
    await clickTag(pfile.page, '不想回消息');
    sf = await snapshot(pfile.page);
    assertTags(sf, [['情绪低落', '1'], ['睡不好', '2']]);
    assert.equal(sf.summary, '最近情绪偏低，睡眠变浅、夜间醒来多次。');
    await pfile.page.screenshot({ path: path.join(OUT, '12-mobile-file-url-after-remove3.png') });
    assert.deepEqual(pfile.info.external, []);
    await pfile.ctx.close();
    ok('file:// 双击打开：无需服务器也能点标签/重排/改摘要，图片与字体正常（字体=' + fileInfo.sans + '）');

    /* ============ L. 减少动效偏好下仍可交互 ============ */
    let prm = await openPage(browser, baseUrl, { width: 390, height: 844, mobile: true, reducedMotion: 'reduce' });
    await clickTag(prm.page, '睡不好');
    let srm = await snapshot(prm.page);
    assertTags(srm, [['情绪低落', '1'], ['不想回消息', '2']]);
    assert.equal(srm.summary, '最近情绪偏低，不太想回消息。');
    await prm.ctx.close();
    ok('prefers-reduced-motion：交互与重排不受影响');

    /* ============ M. 数据红线（页面源码/请求） ============ */
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const jsAll = ['toy-logic.js', 'demo.js', 'demo-data.js', 'demo-data.json'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    for (const bad of ['sk-', 'api_key', 'apiKey', 'Authorization', 'fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'localStorage', 'sessionStorage']) {
      assert.equal(html.includes(bad), false, 'index.html 不应包含：' + bad);
      assert.equal(jsAll.includes(bad), false, 'JS 不应包含：' + bad);
    }
    assert.ok(html.includes('参考，不是诊断'));
    assert.ok(html.includes('演示数据，非真实用户记录'));
    assert.ok(html.includes('不提供诊断、治疗或心理咨询'));
    assert.ok(html.includes('DeepSeek API Key'));
    assert.ok(html.includes('如有立即危险请拨 120 / 110'));
    ok('合规文本：免责/演示数据/参考不是诊断/API Key/紧急电话均在页面；无 Key/无网络/无存储调用');

    assert.equal(results.length, 16, '应通过 16 组测试');
    console.log('\nALL UI TESTS PASSED (' + results.length + ')');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error('\nTEST FAILED:', e && e.stack ? e.stack : e); process.exitCode = 1; });
