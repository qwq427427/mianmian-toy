/*
 * 眠眠手记 · Bilibili Toy 交互 Demo —— 页面交互
 *
 * 纯静态、无依赖、无网络请求。演示数据在 demo-data.js（合成演示数据）。
 * 规则与 App 对齐见 toy-logic.js；本文件只负责渲染与交互：
 *   点掉标签 → 下划线 + [编号] 一起消失 → 剩余编号重排 → 摘要同步
 *   「恢复演示初始状态」一键还原；保存只给本地反馈，不落盘、不上传。
 */
(function () {
  'use strict';

  var Logic = window.ToyLogic;
  var DATA = window.TOY_DEMO_DATA;

  if (!Logic || !DATA || !Array.isArray(DATA.messages) || !Array.isArray(DATA.tags)) {
    if (window.console && console.error) {
      console.error('眠眠手记 Demo：缺少 ToyLogic 或 TOY_DEMO_DATA');
    }
    return;
  }

  // 摘要自动生成用的短语（只用于 Demo 的摘要联动；标签本身来自演示数据）。
  var SUMMARY_PARTS = {
    '情绪低落': '最近情绪偏低',
    '睡不好': '睡眠变浅、夜间醒来多次',
    '不想回消息': '不太想回消息'
  };

  var REMOVE_ORANGE_MS = 160; // 变橙（待取消）
  var REMOVE_FADE_MS = 180;   // 淡出
  var CANCEL_MARK_MS = 1100;  // 原句删除线提示
  var TOAST_MS = 2200;

  var els = {
    tagList: document.getElementById('tagList'),
    tagEmpty: document.getElementById('tagEmpty'),
    messageList: document.getElementById('messageList'),
    summaryInput: document.getElementById('summaryInput'),
    summaryState: document.getElementById('summaryState'),
    summaryAutoBtn: document.getElementById('summaryAutoBtn'),
    summaryHint: document.getElementById('summaryHint'),
    resetBtn: document.getElementById('resetBtn'),
    saveBtn: document.getElementById('saveBtn'),
    saveModal: document.getElementById('saveModal'),
    saveClose: document.getElementById('saveClose'),
    toast: document.getElementById('toast')
  };

  var state = {
    allTags: [],
    active: new Set(),       // 当前仍选中的标签 label
    manualSummary: null,     // null = 自动摘要；字符串 = 用户手动写的内容（保留）
    removingLabel: null,     // 正在播放淡出动画的标签
    removeTimers: [],
    cancelTimers: new Map(),
    toastTimer: null,
    modalOpen: false,
    lastFocus: null
  };

  function activeTags() {
    var tags = state.allTags.filter(function (tag) {
      return state.active.has(tag.label);
    });
    return Logic.renumberTags(tags);
  }

  function autoSummary() {
    return Logic.buildAutoSummary(activeTags(), SUMMARY_PARTS);
  }

  /* ---------------- 渲染 ---------------- */

  function renderTags() {
    var tags = activeTags();
    els.tagList.textContent = '';
    tags.forEach(function (tag) {
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tag-pill';
      btn.dataset.label = tag.label;
      btn.setAttribute('aria-label', '取消标签 ' + tag.number + ' ' + tag.label);

      var num = document.createElement('span');
      num.className = 'tag-num';
      num.setAttribute('aria-hidden', 'true');
      num.textContent = String(tag.number);

      var label = document.createElement('span');
      label.className = 'tag-label';
      label.textContent = tag.label;

      var x = document.createElement('span');
      x.className = 'tag-x';
      x.setAttribute('aria-hidden', 'true');
      x.textContent = '×';

      btn.appendChild(num);
      btn.appendChild(label);
      btn.appendChild(x);
      li.appendChild(btn);
      els.tagList.appendChild(li);
    });
    els.tagEmpty.hidden = tags.length > 0;
  }

  function renderMessages() {
    var tags = activeTags();
    var annotated = Logic.annotateMessages(DATA.messages, tags);
    els.messageList.textContent = '';

    DATA.messages.forEach(function (message, i) {
      var li = document.createElement('li');
      li.className = 'quote-line';
      li.dataset.msg = String(i);

      var open = document.createElement('span');
      open.className = 'quote-mark';
      open.setAttribute('aria-hidden', 'true');
      open.textContent = '「';
      li.appendChild(open);

      annotated[i].forEach(function (run) {
        if (!run.numbers || !run.numbers.length) {
          li.appendChild(document.createTextNode(run.text));
          return;
        }
        // 下划线只画在证据文字上，[编号] 不跟着划线
        var wrap = document.createElement('span');
        wrap.className = 'ev';
        var text = document.createElement('span');
        text.className = 'ev-text';
        text.textContent = run.text;
        var sup = document.createElement('sup');
        sup.className = 'ev-num';
        sup.textContent = run.numbers.map(function (n) { return '[' + n + ']'; }).join('');
        wrap.appendChild(text);
        wrap.appendChild(sup);
        li.appendChild(wrap);
      });

      var close = document.createElement('span');
      close.className = 'quote-mark';
      close.setAttribute('aria-hidden', 'true');
      close.textContent = '」';
      li.appendChild(close);

      els.messageList.appendChild(li);
    });
  }

  function syncTextareaHeight() {
    var el = els.summaryInput;
    el.style.height = 'auto';
    var natural = el.scrollHeight + 2; // + 上下边框
    var next = Math.max(64, Math.min(natural, 190));
    el.style.height = next + 'px';
    el.style.overflowY = natural > 190 ? 'auto' : 'hidden';
  }

  function syncSummaryControls() {
    var manual = state.manualSummary !== null;
    els.summaryState.textContent = manual ? '已手动修改' : '可修改';
    els.summaryState.classList.toggle('chip-pink', !manual);
    els.summaryState.classList.toggle('chip-dirty', manual);
    els.summaryAutoBtn.hidden = !manual;
    els.summaryHint.textContent = manual
      ? '已手动修改；点掉标签不会覆盖你写的版本。'
      : '点掉标签会同步改这句；手动改过后保留你的版本。';
    els.summaryInput.placeholder = autoSummary()
      ? '写一句摘要…'
      : '标签都取消了，可以自己写一句…';
    els.summaryInput.setAttribute('aria-label', manual ? '状态摘要（已手动修改，可编辑草稿）' : '状态摘要（可编辑草稿）');
  }

  function renderSummary() {
    if (state.manualSummary === null) {
      els.summaryInput.value = autoSummary();
    }
    syncTextareaHeight();
    syncSummaryControls();
  }

  function renderAll() {
    renderTags();
    renderMessages();
    renderSummary();
  }

  /* ---------------- Toast ---------------- */

  function showToast(text) {
    if (!text) return;
    els.toast.textContent = text;
    els.toast.classList.add('show');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(function () {
      els.toast.classList.remove('show');
    }, TOAST_MS);
  }

  /* ---------------- 取消标签 ---------------- */

  function markCancelled(label) {
    var tag = null;
    for (var i = 0; i < state.allTags.length; i++) {
      if (state.allTags[i].label === label) { tag = state.allTags[i]; break; }
    }
    if (!tag) return;
    tag.evidence.forEach(function (ev) {
      var li = els.messageList.querySelector('.quote-line[data-msg="' + ev.msg + '"]');
      if (!li) return;
      li.classList.add('just-cancelled');
      var prev = state.cancelTimers.get(ev.msg);
      if (prev) window.clearTimeout(prev);
      var timer = window.setTimeout(function () {
        li.classList.remove('just-cancelled');
        state.cancelTimers.delete(ev.msg);
      }, CANCEL_MARK_MS);
      state.cancelTimers.set(ev.msg, timer);
    });
  }

  function removeTag(btn, label) {
    if (state.removingLabel) return;
    if (!state.active.has(label)) return;

    state.removingLabel = label;
    btn.classList.add('is-removing');
    btn.setAttribute('aria-disabled', 'true');

    // 记住移除前的位置，移除后把焦点交给相邻标签（都取消了就交给「恢复」按钮）。
    var before = Array.prototype.slice.call(els.tagList.querySelectorAll('.tag-pill'));
    var posBefore = before.map(function (b) { return b.dataset.label; }).indexOf(label);

    var orangeTimer = window.setTimeout(function () {
      btn.classList.add('is-leaving');
      var leaveTimer = window.setTimeout(function () {
        state.removingLabel = null;
        state.active.delete(label);

        renderTags();
        renderMessages();
        if (state.manualSummary === null) {
          els.summaryInput.value = autoSummary();
          syncTextareaHeight();
        }
        syncSummaryControls();
        markCancelled(label);
        showToast('已取消 1 个标签，编号已重排');

        var after = Array.prototype.slice.call(els.tagList.querySelectorAll('.tag-pill'));
        if (after.length) {
          var target = after[Math.min(Math.max(posBefore, 0), after.length - 1)];
          target.focus({ preventScroll: true });
        } else {
          els.resetBtn.focus({ preventScroll: true });
        }
      }, REMOVE_FADE_MS);
      state.removeTimers.push(leaveTimer);
    }, REMOVE_ORANGE_MS);
    state.removeTimers.push(orangeTimer);
  }

  function onTagClick(event) {
    var btn = event.target && event.target.closest ? event.target.closest('.tag-pill') : null;
    if (!btn || !els.tagList.contains(btn)) return;
    removeTag(btn, btn.dataset.label);
  }

  /* ---------------- 恢复初始状态 ---------------- */

  function resetDemo() {
    state.removeTimers.forEach(function (t) { window.clearTimeout(t); });
    state.removeTimers = [];
    state.cancelTimers.forEach(function (t) { window.clearTimeout(t); });
    state.cancelTimers.clear();
    state.removingLabel = null;
    state.manualSummary = null;
    state.active = new Set(state.allTags.map(function (tag) { return tag.label; }));

    renderAll();
    showToast('已恢复演示初始状态');

    // 如果当前焦点落在被清掉的元素上，交还给「恢复」按钮；
    // 否则保持原焦点（通常就是「恢复」按钮本身）。
    if (!document.activeElement || document.activeElement === document.body) {
      els.resetBtn.focus({ preventScroll: true });
    }
  }

  /* ---------------- 摘要手动编辑 ---------------- */

  function onSummaryInput() {
    var value = els.summaryInput.value;
    state.manualSummary = value === autoSummary() ? null : value;
    syncTextareaHeight();
    syncSummaryControls();
  }

  function restoreAutoSummary() {
    state.manualSummary = null;
    els.summaryInput.value = autoSummary();
    syncTextareaHeight();
    syncSummaryControls();
    showToast('已恢复自动摘要');
    els.summaryInput.focus({ preventScroll: true });
  }

  /* ---------------- 保存反馈（只在本地） ---------------- */

  function openSaveModal() {
    state.lastFocus = document.activeElement;
    state.modalOpen = true;
    // 打开弹层时收起还在飘的 toast，画面更干净
    window.clearTimeout(state.toastTimer);
    els.toast.classList.remove('show');
    els.saveModal.hidden = false;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onModalKeydown, true);
    els.saveClose.focus();
  }

  function closeSaveModal() {
    if (!state.modalOpen) return;
    state.modalOpen = false;
    els.saveModal.hidden = true;
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onModalKeydown, true);
    var target = state.lastFocus;
    state.lastFocus = null;
    if (target && typeof target.focus === 'function' && document.contains(target)) {
      target.focus();
    } else {
      els.saveBtn.focus();
    }
  }

  function onModalKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSaveModal();
      return;
    }
    if (event.key !== 'Tab') return;
    var focusables = els.saveModal.querySelectorAll('button, [href], input, textarea, [tabindex]:not([tabindex="-1"])');
    var visible = Array.prototype.filter.call(focusables, function (el) {
      return !el.disabled && el.offsetParent !== null;
    });
    if (!visible.length) {
      event.preventDefault();
      return;
    }
    var first = visible[0];
    var last = visible[visible.length - 1];
    var active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !els.saveModal.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !els.saveModal.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  /* ---------------- 初始化 ---------------- */

  /* 宿主徽标占位（例如 Netlify 免费站在右下角注入的 197×64「Powered by Netlify」）。
   * 只检测它是否存在，给 <html> 加 has-host-badge 让 CSS 预留空位，
   * 避免压住底部免责条；不隐藏也不修改第三方徽标。本地/GitHub Pages 无此元素则不生效。 */
  function watchHostBadge() {
    var root = document.documentElement;
    function mark() {
      if (document.getElementById('nl-badge-frame')) {
        root.classList.add('has-host-badge');
        return true;
      }
      return false;
    }
    if (mark()) return;
    if (typeof MutationObserver !== 'function') {
      window.setTimeout(mark, 1500);
      return;
    }
    var observer = new MutationObserver(function () {
      if (mark()) observer.disconnect();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.setTimeout(function () {
      mark();
      observer.disconnect();
    }, 6000);
  }

  function init() {
    // 逐字核对：假证据/无证据标签不出现（与 App 解析规则一致）
    state.allTags = Logic.sanitizeTags(DATA.messages, DATA.tags);
    state.active = new Set(state.allTags.map(function (tag) { return tag.label; }));
    state.manualSummary = null;

    // 数据自检：演示数据的 summary 应等于「全选时的自动摘要」。
    if (DATA.summary && DATA.summary !== autoSummary()) {
      if (window.console && console.warn) {
        console.warn('眠眠手记 Demo：demo-data.summary 与自动摘要不一致，页面以自动摘要为准。');
      }
    }

    renderAll();

    els.tagList.addEventListener('click', onTagClick);
    els.resetBtn.addEventListener('click', resetDemo);
    els.summaryAutoBtn.addEventListener('click', restoreAutoSummary);
    els.summaryInput.addEventListener('input', onSummaryInput);
    els.saveBtn.addEventListener('click', openSaveModal);
    els.saveClose.addEventListener('click', closeSaveModal);
    els.saveModal.addEventListener('click', function (event) {
      if (event.target && event.target.hasAttribute && event.target.hasAttribute('data-modal-close')) {
        closeSaveModal();
      }
    });

    watchHostBadge();
    document.documentElement.dataset.toyReady = '1';
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
