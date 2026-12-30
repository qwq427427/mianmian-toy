/*
 * 眠眠手记 · Toy 交互 Demo —— 纯逻辑
 *
 * 与 App 对齐（D:\基米基米基\app\lib\services\status_summary.dart）：
 *   - renumberTags()       ↔ StatusSummaryResult.renumber()
 *   - buildAnnotatedRuns() ↔ 顶层 buildAnnotatedRuns()
 *   - sanitizeTags()       ↔ 逐字核对证据、无有效证据的标签丢弃
 *
 * 浏览器：window.ToyLogic；Node 测试：require('./toy-logic.js')。
 * 无任何依赖、无网络请求。
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ToyLogic = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 情绪 → 状况 → 其它（与 App 的 order() 一致；未知类别归到「其它」）。
  var CATEGORY_ORDER = { emotion: 0, condition: 1, other: 2 };

  function categoryRank(category) {
    return Object.prototype.hasOwnProperty.call(CATEGORY_ORDER, category)
      ? CATEGORY_ORDER[category]
      : 2;
  }

  /**
   * 与 App renumber() 一致：
   * 先按 emotion → condition → other 排，同类保持原顺序（用原下标做稳定排序），
   * 然后编号 1..N。不修改传入的数组和对象。
   */
  function renumberTags(tags) {
    var list = Array.isArray(tags) ? tags : [];
    var indexed = list.map(function (tag, index) {
      return { tag: tag, index: index };
    });
    indexed.sort(function (a, b) {
      var byCategory = categoryRank(a.tag.category) - categoryRank(b.tag.category);
      return byCategory !== 0 ? byCategory : a.index - b.index;
    });
    return indexed.map(function (entry, i) {
      var copy = {};
      for (var k in entry.tag) {
        if (Object.prototype.hasOwnProperty.call(entry.tag, k)) copy[k] = entry.tag[k];
      }
      copy.number = i + 1;
      return copy;
    });
  }

  /**
   * 与 App buildAnnotatedRuns() 一致（不是交接文档 §5 的参考 JS）：
   *   - refs 按 number 升序处理；
   *   - 每个 ref 只标「第一个不冲突的出现位置」；
   *   - 与已有片段完全相同 → 把编号追加到同一片段（同段多编号）；
   *   - 部分重叠 → 跳过这个出现位置，继续找下一个；找不到就丢弃；
   *   - 返回按位置切分的 runs：{ text, numbers[] }。
   */
  function buildAnnotatedRuns(text, refs) {
    if (!text || typeof text !== 'string') return [];
    var spans = [];
    var sortedRefs = (Array.isArray(refs) ? refs : []).slice().sort(function (a, b) {
      return a.number - b.number;
    });

    for (var r = 0; r < sortedRefs.length; r++) {
      var ref = sortedRefs[r];
      var quote = ref.quote || '';
      if (!quote) continue;
      var from = 0;
      while (true) {
        var idx = text.indexOf(quote, from);
        if (idx < 0) break;
        var end = idx + quote.length;
        var clash = false;
        for (var s = 0; s < spans.length; s++) {
          var span = spans[s];
          var same = span.start === idx && span.end === end;
          var overlap = !(end <= span.start || idx >= span.end);
          if (same) {
            if (span.numbers.indexOf(ref.number) < 0) span.numbers.push(ref.number);
            clash = true;
            break;
          }
          if (overlap) {
            clash = true;
            break;
          }
        }
        if (!clash) {
          spans.push({ start: idx, end: end, numbers: [ref.number] });
          break; // App：取到第一个不冲突的位置就停
        }
        var hasSame = spans.some(function (sp) {
          return sp.start === idx && sp.end === end;
        });
        if (hasSame) break; // 已把编号并进同一片段
        from = idx + 1; // 部分重叠：换下一个出现位置
      }
    }

    spans.sort(function (a, b) {
      return a.start - b.start;
    });

    var out = [];
    var pos = 0;
    for (var i = 0; i < spans.length; i++) {
      var sp = spans[i];
      if (sp.start > pos) out.push({ text: text.slice(pos, sp.start), numbers: [] });
      out.push({
        text: text.slice(sp.start, sp.end),
        numbers: sp.numbers.slice().sort(function (a, b) {
          return a - b;
        })
      });
      pos = sp.end;
    }
    if (pos < text.length) out.push({ text: text.slice(pos), numbers: [] });
    return out;
  }

  /**
   * 逐字核对（与 App 解析时的规则一致）：
   *   - evidence.quote 必须逐字出现在对应 msg 的原话里，否则丢弃这条证据；
   *   - msg 必须是 messages 的有效下标；
   *   - 没有任何有效证据的标签直接丢弃（不出现在标签卡里）。
   * 返回新数组；不改原数据。
   */
  function sanitizeTags(messages, tags) {
    var msgs = Array.isArray(messages) ? messages : [];
    var out = [];
    (Array.isArray(tags) ? tags : []).forEach(function (tag) {
      if (!tag || typeof tag.label !== 'string' || !tag.label.trim()) return;
      var label = tag.label.trim();
      var category = ['emotion', 'condition', 'other'].indexOf(tag.category) >= 0
        ? tag.category
        : 'other';
      var evidence = [];
      (Array.isArray(tag.evidence) ? tag.evidence : []).forEach(function (ev) {
        if (!ev || typeof ev.quote !== 'string' || !ev.quote) return;
        var msg = Number(ev.msg);
        if (!Number.isInteger(msg) || msg < 0 || msg >= msgs.length) return;
        var text = (msgs[msg] && msgs[msg].text) || '';
        if (text.indexOf(ev.quote) < 0) return; // 逐字核对不过 → 丢证据
        evidence.push({ msg: msg, quote: ev.quote });
      });
      if (!evidence.length) return; // 无有效证据的标签不出现
      out.push({
        label: label,
        category: category,
        number: typeof tag.number === 'number' ? tag.number : 0,
        evidence: evidence
      });
    });
    return out;
  }

  /**
   * 由当前仍选中的标签生成摘要（Demo 专用：每枚标签对应一句短语）。
   * 三枚时用「，」和「；」，两枚用「，」，一枚用「。」；全取消时为空串。
   * 映射缺失时退回标签名本身。
   */
  function buildAutoSummary(activeTags, summaryParts) {
    var tags = Array.isArray(activeTags) ? activeTags : [];
    var parts = tags.map(function (tag) {
      var mapped = summaryParts && Object.prototype.hasOwnProperty.call(summaryParts, tag.label)
        ? summaryParts[tag.label]
        : '';
      return mapped || tag.label;
    });
    if (!parts.length) return '';
    if (parts.length === 1) return parts[0] + '。';
    if (parts.length === 2) return parts[0] + '，' + parts[1] + '。';
    return parts[0] + '，' + parts.slice(1, -1).join('，') + '；' + parts[parts.length - 1] + '。';
  }

  /**
   * 把每条原话按「当前仍选中且已 renumber 的标签」切成 runs。
   * 每条标签的 evidence 只作用于自己的 msg 下标。
   */
  function annotateMessages(messages, activeTags) {
    var msgs = Array.isArray(messages) ? messages : [];
    var tags = Array.isArray(activeTags) ? activeTags : [];
    return msgs.map(function (message, i) {
      var refs = [];
      tags.forEach(function (tag) {
        (tag.evidence || []).forEach(function (ev) {
          if (ev.msg === i) refs.push({ number: tag.number, quote: ev.quote });
        });
      });
      return buildAnnotatedRuns((message && message.text) || '', refs);
    });
  }

  return {
    CATEGORY_ORDER: CATEGORY_ORDER,
    categoryRank: categoryRank,
    renumberTags: renumberTags,
    buildAnnotatedRuns: buildAnnotatedRuns,
    sanitizeTags: sanitizeTags,
    buildAutoSummary: buildAutoSummary,
    annotateMessages: annotateMessages
  };
});
