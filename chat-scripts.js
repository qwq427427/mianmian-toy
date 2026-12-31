/*
 * 眠眠手记 · Toy 交互 Demo —— 聊天脚本（合成、脚本演示，不是真实模型回复）
 *
 * 用法：window.TOY_CHAT_SCRIPT；Node 测试：require('./chat-scripts.js')。
 * 说明：
 *   - starters：普通陪聊的 4 个开场建议（沿用 App 聊天欢迎页的四句）；
 *   - stateCheck：点「让ta帮你记录状态」后新开的临时话题；三句人的原话与 demo-data 里的
 *     三条 messages 逐字一致（顺序也一致），所以预览里的原话就是这场临时话题里说过的话；
 *   - 所有文案都是脚本，不联网、不接真实模型；聊天处会标注「脚本演示」。
 */
(function (root, data) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = data;
  } else {
    root.TOY_CHAT_SCRIPT = data;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, {
  "welcome": {
    "title": "眠眠猫 在。想聊点什么？",
    "note": "演示欢迎语，不是真实模型回复。点下面选一句试试。"
  },
  "starters": [
    {
      "id": "tired",
      "text": "今天有点累",
      "replies": ["唔…今天有点累啊。", "那就先不用打起精神。", "本猫陪你趴一会儿。"]
    },
    {
      "id": "chat",
      "text": "陪我聊聊天",
      "replies": ["好。本猫在。", "想说什么都可以，不想说也没关系。"]
    },
    {
      "id": "day",
      "text": "给我讲讲你的一天",
      "replies": ["今天睡了三次。", "窗台一次，键盘旁边一次，还有一次在晒暖的被子里。", "梦里有很大的鱼。"]
    },
    {
      "id": "food",
      "text": "我刚刚吃了好吃的",
      "replies": ["唔…好吃的。", "是什么？本猫听听，不许拿这个逗本猫。"]
    }
  ],
  "stateCheck": {
    "opener": "最近怎么样？不用答得完整，想从哪句说起都可以。",
    "lines": [
      {
        "id": "line-1",
        "text": "这两天有点提不起劲",
        "replies": ["唔…提不起劲。", "最近睡得还好吗？"]
      },
      {
        "id": "line-2",
        "text": "昨晚醒了好几次，早上有点没力气",
        "replies": ["嗯，记下了。", "白天呢？"]
      },
      {
        "id": "line-3",
        "text": "不太想回消息",
        "replies": ["不想回就先不回。", "本猫不催。"]
      }
    ]
  }
});
