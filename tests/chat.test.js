'use strict';

// 运行：在 toy-demo 目录执行 `node --test tests/logic.test.js tests/chat.test.js`
// 覆盖：聊天脚本（脚本演示，非真实模型）的结构、与 App 欢迎语/预览原话的一致性、
// 眠眠猫人设（短气泡、称呼「人」、不做诊断/不贴标签）与安全用词。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CHAT = require('../chat-scripts.js');
const DATA = require('../demo-data.js');

const ROOT = path.join(__dirname, '..');
const APP_STARTERS = ['今天有点累', '陪我聊聊天', '给我讲讲你的一天', '我刚刚吃了好吃的'];
// 眠眠猫人设/安全红线：不冒充用户、不叫「主人/糖糖」、不提诊断/药物/医院/热线、不写自伤轻生。
const BANNED = /主人|糖糖|自杀|自伤|自残|轻生|抑郁|双相|诊断|确诊|医院|医生|热线|吃药|药物|处方|恋人|老婆|老公/;
// 助手/AI 腔与咨询腔：脚本要像眠眠猫日常说话，不像模板回复。
const STIFF = /作为(一个)?AI|人工智能|语言模型|情绪价值|疗愈|接住你|心理咨询/;

function len(text) {
  return Array.from(String(text)).length;
}

function allReplies() {
  const out = [];
  CHAT.starters.forEach((s) => {
    s.replies.forEach((r) => out.push({ where: 'starter:' + s.text, text: r }));
  });
  CHAT.stateCheck.lines.forEach((l) => {
    l.replies.forEach((r) => out.push({ where: 'temp:' + l.text, text: r }));
  });
  return out;
}

test('脚本文件：chat-scripts.js 与 chat-scripts.json 完全一致，方便 Node 与页面共用', () => {
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'chat-scripts.json'), 'utf8'));
  assert.deepEqual(CHAT, json);
});

test('欢迎语与四句开场建议：沿用 App 聊天欢迎页（不是真实模型回复）', () => {
  assert.equal(CHAT.welcome.title, '眠眠猫 在。想聊点什么？');
  assert.ok(CHAT.welcome.note.includes('不是真实模型回复'), '欢迎语要明说是演示，不是云端回复');
  assert.ok(CHAT.welcome.note.includes('点下面'));
  assert.deepEqual(CHAT.starters.map((s) => s.text), APP_STARTERS);
  assert.equal(new Set(CHAT.starters.map((s) => s.id)).size, CHAT.starters.length, 'starter id 不重复');
  assert.equal(new Set(CHAT.starters.map((s) => s.text)).size, CHAT.starters.length, 'starter 文案不重复');
});

test('普通陪聊脚本：每句 1–3 个短气泡，短、软、像眠眠猫在说话', () => {
  assert.equal(CHAT.starters.length, 4);
  CHAT.starters.forEach((s) => {
    assert.ok(Array.isArray(s.replies) && s.replies.length >= 1 && s.replies.length <= 3, `${s.text} 回复应为 1–3 个气泡`);
    assert.ok(s.replies.every((r) => typeof r === 'string' && r.trim().length > 0), `${s.text} 回复不能为空`);
    assert.ok(s.replies.every((r) => len(r) <= 28), `${s.text} 的单个气泡不应超过 28 字`);
    assert.ok(len(s.text) <= 12, `开场建议应很短：${s.text}`);
  });
});

test('临时话题：开场 + 3 句原话，原话与预览逐字一致、顺序一致', () => {
  assert.ok(CHAT.stateCheck.opener && CHAT.stateCheck.opener.trim().length > 0, '临时话题要有开场白');
  assert.equal(CHAT.stateCheck.lines.length, 3, '临时话题为 3 句');
  assert.deepEqual(
    CHAT.stateCheck.lines.map((l) => l.text),
    DATA.messages.map((m) => m.text),
    '临时话题里「我」说的 3 句，必须就是预览「我的原话」里的 3 句'
  );
  assert.equal(new Set(CHAT.stateCheck.lines.map((l) => l.id)).size, 3, '临时话题句 id 不重复');
  CHAT.stateCheck.lines.forEach((l) => {
    assert.ok(Array.isArray(l.replies) && l.replies.length >= 1 && l.replies.length <= 3, `${l.text} 回复应为 1–3 个气泡`);
    assert.ok(l.replies.every((r) => len(r) <= 28), `${l.text} 的单个气泡不应超过 28 字`);
  });
  assert.ok(len(CHAT.stateCheck.opener) <= 30, '开场白保持短句，避免像问卷/量表');
});

test('眠眠猫人设与安全红线：不叫主人/糖糖、不诊断、不贴标签、不主动提医院热线或药物', () => {
  const texts = [
    CHAT.welcome.title,
    CHAT.welcome.note,
    CHAT.stateCheck.opener,
    ...CHAT.starters.flatMap((s) => [s.text, ...s.replies]),
    ...CHAT.stateCheck.lines.flatMap((l) => [l.text, ...l.replies])
  ];
  texts.forEach((t) => {
    assert.equal(BANNED.test(t), false, `出现人设/安全红线词：${t}`);
    assert.equal(STIFF.test(t), false, `出现 AI/咨询腔：${t}`);
  });

  // 回复里不能反问式追问一串（每句最多一个问号，避免像量表/审问）
  allReplies().forEach(({ where, text }) => {
    const q = (text.match(/[？?]/g) || []).length;
    assert.ok(q <= 1, `${where} → ${text} 问号过多，像追问`);
  });

  // 临时话题里 3 句「我」的原话不能包含高危/诊断用词（合成演示数据红线）
  CHAT.stateCheck.lines.forEach((l) => {
    assert.equal(BANNED.test(l.text), false, `原话出现红线词：${l.text}`);
  });
});

test('脚本长度适合手机气泡：普通聊天的猫回复最长不超过 24 字，临时话题更克制', () => {
  const starterMax = Math.max(...CHAT.starters.flatMap((s) => s.replies.map(len)));
  const tempMax = Math.max(...CHAT.stateCheck.lines.flatMap((l) => l.replies.map(len)));
  assert.ok(starterMax <= 24, '普通陪聊回复最长 ' + starterMax + ' 字');
  assert.ok(tempMax <= 24, '临时话题回复最长 ' + tempMax + ' 字');
});
