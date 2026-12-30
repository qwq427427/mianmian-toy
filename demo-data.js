/*
 * 眠眠手记 · Toy 交互 Demo 的演示数据（合成，非真实用户记录）。
 *
 * 口径：与已渲染的 90 秒参赛首条「第 4 镜」逐字一致（2026-12-30 与用户确认按成片版）。
 * 字段命名沿用《眠眠手记_Toy交互Demo_交接文档.md》第 3 节：
 *   messages[].ts / text；tags[].label / category / number / evidence{ msg, quote }
 * `number` 只是示例值：页面每次渲染都会用 renumber() 重新编号，不写死。
 * `demo-data.json` 是本文件的同内容 JSON 版本，供其它程序复用（tests 会校验两者一致）。
 */
(function (root, data) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = data;
  } else {
    root.TOY_DEMO_DATA = data;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, {
  "id": "demo-2026-12-30",
  "convTitle": "让ta帮你记录状态 · 临时话题",
  "summary": "最近情绪偏低，睡眠变浅、夜间醒来多次；不太想回消息。",
  "messages": [
    { "ts": "20:14", "text": "这两天有点提不起劲" },
    { "ts": "20:15", "text": "昨晚醒了好几次，早上有点没力气" },
    { "ts": "20:16", "text": "不太想回消息" }
  ],
  "tags": [
    {
      "label": "情绪低落",
      "category": "emotion",
      "number": 1,
      "evidence": [{ "msg": 0, "quote": "提不起劲" }]
    },
    {
      "label": "睡不好",
      "category": "condition",
      "number": 2,
      "evidence": [{ "msg": 1, "quote": "昨晚醒了好几次" }]
    },
    {
      "label": "不想回消息",
      "category": "condition",
      "number": 3,
      "evidence": [{ "msg": 2, "quote": "不太想回消息" }]
    }
  ]
});
