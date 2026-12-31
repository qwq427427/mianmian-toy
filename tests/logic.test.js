'use strict';

// 运行：在 toy-demo 目录执行 `node --test tests/logic.test.js tests/chat.test.js`
// 覆盖：数据口径（沿用 App 状态记录示例 / 旧成片第 4 镜的同一组合成原话）、逐字核对、标签排序/重排、
// buildAnnotatedRuns 与 App 对齐的边界（同段多编号、部分重叠跳过、只标第一个不冲突位置）、
// 摘要联动、以及“无高危词/无真实数据”的演示数据红线。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Logic = require('../toy-logic.js');
const DATA = require('../demo-data.js');

const SUMMARY_PARTS = {
  '情绪低落': '最近情绪偏低',
  '睡不好': '睡眠变浅、夜间醒来多次',
  '不想回消息': '不太想回消息'
};

function active(labels) {
  return Logic.renumberTags(DATA.tags.filter((t) => labels.includes(t.label)));
}

function withRuns(labels, msgIndex) {
  const tags = active(labels);
  return Logic.annotateMessages(DATA.messages, tags)[msgIndex];
}

function underlineNumbers(runs) {
  return runs.filter((r) => r.numbers.length).flatMap((r) => r.numbers);
}

test('数据：与 App 状态记录示例一致（原话、标签名、摘要；旧 90 秒成片第 4 镜也用过这组）', () => {
  assert.deepEqual(DATA.messages.map((m) => m.text), [
    '这两天有点提不起劲',
    '昨晚醒了好几次，早上有点没力气',
    '不太想回消息'
  ]);
  assert.deepEqual(DATA.tags.map((t) => t.label), ['情绪低落', '睡不好', '不想回消息']);
  assert.deepEqual(DATA.tags.map((t) => t.category), ['emotion', 'condition', 'condition']);
  assert.equal(DATA.summary, '最近情绪偏低，睡眠变浅、夜间醒来多次；不太想回消息。');
  assert.equal(DATA.id, 'demo-2026-12-30');
  assert.equal(DATA.convTitle, '让ta帮你记录状态 · 临时话题');
  assert.deepEqual(DATA.messages.map((m) => m.ts), ['20:14', '20:15', '20:16']);
});

test('数据：每条 evidence.quote 都逐字存在于对应原话；全选时摘要 == 自动摘要 == data.summary', () => {
  assert.equal(Logic.sanitizeTags(DATA.messages, DATA.tags).length, 3);
  for (const tag of DATA.tags) {
    assert.ok(tag.evidence.length >= 1, tag.label + ' 应有证据');
    for (const ev of tag.evidence) {
      assert.ok(Number.isInteger(ev.msg) && ev.msg >= 0 && ev.msg < DATA.messages.length);
      assert.ok(DATA.messages[ev.msg].text.includes(ev.quote), `${tag.label} 的 quote「${ev.quote}」必须逐字存在`);
    }
  }
  const tags = Logic.renumberTags(Logic.sanitizeTags(DATA.messages, DATA.tags));
  assert.equal(Logic.buildAutoSummary(tags, SUMMARY_PARTS), DATA.summary);
});

test('数据：demo-data.js 与 demo-data.json 内容一致；演示数据没有真实病历/高危词', () => {
  const json = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'demo-data.json'), 'utf8'));
  assert.deepEqual(json, DATA);
  const raw = JSON.stringify(DATA);
  for (const word of ['自杀', '自伤', '自残', '轻生', '抑郁', '双相', '躁狂', '住院', '确诊', '药名', '医生姓']) {
    assert.equal(raw.includes(word), false, `演示数据不应包含：${word}`);
  }
  assert.ok(raw.includes('演示') || raw.includes('demo'), 'id 应表明是演示数据');
});

test('renumber：emotion → condition → other；同类保持原顺序；编号 1..N；不改原对象', () => {
  const input = [
    { label: '其它', category: 'other', number: 9 },
    { label: '状况一', category: 'condition', number: 8 },
    { label: '情绪', category: 'emotion', number: 7 },
    { label: '状况二', category: 'condition', number: 6 },
    { label: '未知', category: 'whatever', number: 5 }
  ];
  const snapshot = JSON.parse(JSON.stringify(input));
  const out = Logic.renumberTags(input);
  assert.deepEqual(out.map((t) => t.label), ['情绪', '状况一', '状况二', '其它', '未知']);
  assert.deepEqual(out.map((t) => t.number), [1, 2, 3, 4, 5]);
  assert.deepEqual(input, snapshot, '不应修改传入数组/对象');
});

test('取消标签：只标注仍选中的标签；编号重排（取消 2 或 3 后都从 1 连续）', () => {
  // 取消「不想回消息」：剩余 1 情绪低落 / 2 睡不好
  assert.deepEqual(withRuns(['情绪低落', '睡不好'], 0), [
    { text: '这两天有点', numbers: [] },
    { text: '提不起劲', numbers: [1] }
  ]);
  const afterRemove3 = active(['情绪低落', '睡不好']);
  assert.deepEqual(afterRemove3.map((t) => [t.label, t.number]), [['情绪低落', 1], ['睡不好', 2]]);
  assert.deepEqual(Logic.annotateMessages(DATA.messages, afterRemove3)[2], [
    { text: '不太想回消息', numbers: [] }
  ]);

  // 取消中间的 2：原 [3] 变 [2]；第 2 句恢复纯文本
  const afterRemove2 = active(['情绪低落', '不想回消息']);
  assert.deepEqual(afterRemove2.map((t) => [t.label, t.number]), [['情绪低落', 1], ['不想回消息', 2]]);
  assert.deepEqual(Logic.annotateMessages(DATA.messages, afterRemove2)[1], [
    { text: '昨晚醒了好几次，早上有点没力气', numbers: [] }
  ]);
  assert.deepEqual(Logic.annotateMessages(DATA.messages, afterRemove2)[2], [
    { text: '不太想回消息', numbers: [2] }
  ]);
  // 摘要随剩余标签同步：去掉「睡不好」那句
  assert.equal(
    Logic.buildAutoSummary(afterRemove2, SUMMARY_PARTS),
    '最近情绪偏低，不太想回消息。'
  );
});

test('取消 1：后面两条从 [2][3] 顺延成 [1][2]', () => {
  const tags = active(['睡不好', '不想回消息']);
  assert.deepEqual(tags.map((t) => [t.label, t.number]), [['睡不好', 1], ['不想回消息', 2]]);
  const annotated = Logic.annotateMessages(DATA.messages, tags);
  assert.deepEqual(annotated[0], [{ text: '这两天有点提不起劲', numbers: [] }]);
  assert.deepEqual(annotated[1], [
    { text: '昨晚醒了好几次', numbers: [1] },
    { text: '，早上有点没力气', numbers: [] }
  ]);
  assert.deepEqual(annotated[2], [{ text: '不太想回消息', numbers: [2] }]);
  assert.equal(Logic.buildAutoSummary(tags, SUMMARY_PARTS), '睡眠变浅、夜间醒来多次，不太想回消息。');
});

test('全部取消：所有原话恢复纯文本；摘要为空', () => {
  const annotated = Logic.annotateMessages(DATA.messages, []);
  assert.deepEqual(annotated, [
    [{ text: '这两天有点提不起劲', numbers: [] }],
    [{ text: '昨晚醒了好几次，早上有点没力气', numbers: [] }],
    [{ text: '不太想回消息', numbers: [] }]
  ]);
  assert.equal(Logic.buildAutoSummary([], SUMMARY_PARTS), '');
});

test('摘要：三枚用「，」「；」、两枚用「，」、一枚用「。」；未知标签退回标签名', () => {
  const all = Logic.renumberTags(DATA.tags);
  assert.equal(Logic.buildAutoSummary(all, SUMMARY_PARTS), DATA.summary);
  assert.equal(
    Logic.buildAutoSummary(active(['情绪低落', '睡不好']), SUMMARY_PARTS),
    '最近情绪偏低，睡眠变浅、夜间醒来多次。'
  );
  assert.equal(
    Logic.buildAutoSummary(active(['情绪低落', '不想回消息']), SUMMARY_PARTS),
    '最近情绪偏低，不太想回消息。'
  );
  assert.equal(Logic.buildAutoSummary([{ label: '情绪低落' }], SUMMARY_PARTS), '最近情绪偏低。');
  assert.equal(Logic.buildAutoSummary([{ label: '新标签' }], SUMMARY_PARTS), '新标签。');
});

test('证据逐字核对：假 quote、越界 msg、无有效证据的标签都会被丢掉；类别兜底 other', () => {
  const tags = Logic.sanitizeTags(DATA.messages, [
    { label: '假证据', category: 'condition', evidence: [{ msg: 0, quote: '不存在的片段' }] },
    { label: '越界', category: 'condition', evidence: [{ msg: 9, quote: '提不起劲' }] },
    { label: '好标签', category: 'weird', evidence: [{ msg: 0, quote: '提不起劲' }, { msg: 1, quote: '假的' }] },
    { label: '   ', category: 'emotion', evidence: [{ msg: 0, quote: '提不起劲' }] },
    { label: '空证据', category: 'emotion', evidence: [] }
  ]);
  assert.deepEqual(tags, [
    { label: '好标签', category: 'other', number: 0, evidence: [{ msg: 0, quote: '提不起劲' }] }
  ]);
});

test('buildAnnotatedRuns 边界：同一片段可挂多个编号（按 number 升序）', () => {
  const runs = Logic.buildAnnotatedRuns('昨晚醒了好几次，早上有点没力气', [
    { number: 2, quote: '昨晚醒了好几次' },
    { number: 1, quote: '昨晚醒了好几次' }
  ]);
  assert.deepEqual(runs, [
    { text: '昨晚醒了好几次', numbers: [1, 2] },
    { text: '，早上有点没力气', numbers: [] }
  ]);
});

test('buildAnnotatedRuns 边界：部分重叠的后者跳过；若后面还有不冲突的出现位置则用它（App 行为）', () => {
  // 完全重叠 → 丢弃
  const overlap = Logic.buildAnnotatedRuns('昨晚醒了好几次，早上有点没力气', [
    { number: 1, quote: '昨晚醒了好几次' },
    { number: 2, quote: '醒了好几次，早上' }
  ]);
  assert.deepEqual(overlap, [
    { text: '昨晚醒了好几次', numbers: [1] },
    { text: '，早上有点没力气', numbers: [] }
  ]);
  assert.deepEqual(underlineNumbers(overlap), [1]);

  // 第一个出现位置与 [1] 部分重叠 → 跳到下一个出现位置
  const skipToNext = Logic.buildAnnotatedRuns('abc abc', [
    { number: 1, quote: 'abc' },
    { number: 2, quote: 'b' }
  ]);
  assert.deepEqual(skipToNext, [
    { text: 'abc', numbers: [1] },
    { text: ' a', numbers: [] },
    { text: 'b', numbers: [2] },
    { text: 'c', numbers: [] }
  ]);
});

test('buildAnnotatedRuns 边界：同一 quote 出现多次时，App 只标第一个不冲突的位置（与交接文档 §5 参考 JS 不同）', () => {
  const runs = Logic.buildAnnotatedRuns('哈哈 哈哈', [{ number: 1, quote: '哈哈' }]);
  assert.deepEqual(runs, [
    { text: '哈哈', numbers: [1] },
    { text: ' 哈哈', numbers: [] }
  ]);
  assert.equal(runs.filter((r) => r.numbers.length).length, 1);
});

test('buildAnnotatedRuns：无证据/空文本/空 quote 安全返回', () => {
  assert.deepEqual(Logic.buildAnnotatedRuns('', [{ number: 1, quote: 'a' }]), []);
  assert.deepEqual(Logic.buildAnnotatedRuns('abc', []), [{ text: 'abc', numbers: [] }]);
  assert.deepEqual(Logic.buildAnnotatedRuns('abc', [{ number: 1, quote: '' }, { number: 2, quote: 'zzz' }]), [
    { text: 'abc', numbers: [] }
  ]);
});
