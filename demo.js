/*
 * 眠眠手记 · Bilibili Toy 交互 Demo —— 页面交互
 *
 * 纯静态、无依赖、无网络请求。演示数据在 demo-data.js，脚本聊天在 chat-scripts.js。
 * 主流程（与 App 真实交互对齐）：
 *   普通陪聊（脚本演示）
 *     → 点「让ta帮你记录状态」→ 新开临时话题（原聊天保留）
 *     → 3 句原话 + 逐字预览标签/划线/摘要
 *     → 保存 → 临时话题自动删除、回到原聊天
 * 聊天是脚本，不是真实模型；保存只给本地反馈，不落盘、不上传。
 */
(function () {
  'use strict';

  var Logic = window.ToyLogic;
  var DATA = window.TOY_DEMO_DATA;
  var CHAT = window.TOY_CHAT_SCRIPT;

  if (!Logic || !DATA || !CHAT || !Array.isArray(DATA.messages) || !Array.isArray(DATA.tags) ||
      !CHAT.welcome || !Array.isArray(CHAT.starters) || !CHAT.stateCheck || !Array.isArray(CHAT.stateCheck.lines)) {
    if (window.console && console.error) {
      console.error('眠眠手记 Demo：缺少 ToyLogic / TOY_DEMO_DATA / TOY_CHAT_SCRIPT');
    }
    return;
  }

  // 摘要自动生成用的短语（只用于 Demo 的摘要联动；标签本身来自演示数据）。
  var SUMMARY_PARTS = {
    '情绪低落': '最近情绪偏低',
    '睡不好': '睡眠变浅、夜间醒来多次',
    '不想回消息': '不太想回消息'
  };

  var REMOVE_ORANGE_MS = 160; // 标签：变橙（待取消）
  var REMOVE_FADE_MS = 180;   // 标签：淡出
  var CANCEL_MARK_MS = 1100;  // 原句删除线提示
  var TOAST_MS = 2200;
  var TYPING_MS = 480;        // 「眠眠猫正在输入」停顿
  var SUMMARIZE_MS = 520;     // 「整理成记录」到预览的过渡

  var els = {
    // 页面骨架
    steps: document.getElementById('steps'),
    mascotBubble: document.getElementById('mascotBubble'),
    crumbText: document.getElementById('crumbText'),
    sheetChip: document.getElementById('sheetChip'),
    pageTitle: document.getElementById('pageTitle'),
    restartBtn: document.getElementById('restartBtn'),
    resetPreviewBtn: document.getElementById('resetPreviewBtn'),
    lede: document.getElementById('lede'),
    chatView: document.getElementById('chatView'),
    previewView: document.getElementById('previewView'),
    // 聊天
    chatLog: document.getElementById('chatLog'),
    chatWhoNote: document.getElementById('chatWhoNote'),
    normalActions: document.getElementById('normalActions'),
    tempActions: document.getElementById('tempActions'),
    starterLabel: document.getElementById('starterLabel'),
    starterChips: document.getElementById('starterChips'),
    recordBtn: document.getElementById('recordBtn'),
    nextLineLabel: document.getElementById('nextLineLabel'),
    nextLineBtn: document.getElementById('nextLineBtn'),
    tempDoneNote: document.getElementById('tempDoneNote'),
    tempProgress: document.getElementById('tempProgress'),
    stateHint: document.getElementById('stateHint'),
    summarizeBtn: document.getElementById('summarizeBtn'),
    endTempBtn: document.getElementById('endTempBtn'),
    chatAnnouncer: document.getElementById('chatAnnouncer'),
    // 预览
    tagList: document.getElementById('tagList'),
    tagEmpty: document.getElementById('tagEmpty'),
    messageList: document.getElementById('messageList'),
    summaryInput: document.getElementById('summaryInput'),
    summaryState: document.getElementById('summaryState'),
    summaryAutoBtn: document.getElementById('summaryAutoBtn'),
    summaryHint: document.getElementById('summaryHint'),
    backToTempBtn: document.getElementById('backToTempBtn'),
    saveBtn: document.getElementById('saveBtn'),
    saveModal: document.getElementById('saveModal'),
    saveClose: document.getElementById('saveClose'),
    toast: document.getElementById('toast')
  };

  var state = {
    // 预览
    allTags: [],
    active: new Set(),       // 当前仍选中的标签 label
    manualSummary: null,     // null = 自动摘要；字符串 = 用户手动写的内容（保留）
    removingLabel: null,     // 正在播放淡出动画的标签
    removeTimers: [],
    cancelTimers: new Map(),
    // 页面/流程
    view: 'chat',            // 'chat' | 'preview'
    chatMode: 'normal',      // 'normal' | 'temp'
    stage: 1,                // 1 聊两句 / 2 让ta记录 / 3 核对标签 / 4 保存完成
    normalMessages: [],
    usedStarters: new Set(),
    tempMessages: [],
    tempSent: 0,
    botBusy: false,
    typing: false,
    summarizing: false,
    chatTimers: [],
    summarizeTimer: null,
    // 通用
    toastTimer: null,
    modalOpen: false,
    lastFocus: null
  };

  /* ---------------- 预览逻辑（沿用原实现） ---------------- */

  function activeTags() {
    var tags = state.allTags.filter(function (tag) {
      return state.active.has(tag.label);
    });
    return Logic.renumberTags(tags);
  }

  function autoSummary() {
    return Logic.buildAutoSummary(activeTags(), SUMMARY_PARTS);
  }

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

  function renderPreviewAll() {
    renderTags();
    renderMessages();
    renderSummary();
  }

  function clearPreviewAnimationTimers() {
    state.removeTimers.forEach(function (t) { window.clearTimeout(t); });
    state.removeTimers = [];
    state.cancelTimers.forEach(function (t) { window.clearTimeout(t); });
    state.cancelTimers.clear();
    state.removingLabel = null;
  }

  function resetPreviewState() {
    clearPreviewAnimationTimers();
    state.manualSummary = null;
    state.active = new Set(state.allTags.map(function (tag) { return tag.label; }));
    renderPreviewAll();
  }

  /* ---------------- Toast / 朗读 ---------------- */

  function showToast(text) {
    if (!text) return;
    els.toast.textContent = text;
    els.toast.classList.add('show');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(function () {
      els.toast.classList.remove('show');
    }, TOAST_MS);
  }

  function announce(text) {
    if (els.chatAnnouncer) els.chatAnnouncer.textContent = text;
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

    // 记住移除前的位置，移除后把焦点交给相邻标签（都取消了就交给「恢复这份预览」）。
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
          els.resetPreviewBtn.focus({ preventScroll: true });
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

  /* ---------------- 预览：摘要 / 重置 / 保存 ---------------- */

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

  function onResetPreview() {
    resetPreviewState();
    showToast('已恢复这份预览');
    els.resetPreviewBtn.focus({ preventScroll: true });
  }

  function openSaveModal(focusTarget) {
    state.lastFocus = focusTarget || document.activeElement;
    state.modalOpen = true;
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
    if (target && document.contains(target) && target.offsetParent !== null) {
      focusReveal(target);
    } else if (state.view === 'preview') {
      focusReveal(els.saveBtn);
    } else {
      focusReveal(els.recordBtn);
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

  /* ---------------- 聊天：工具 ---------------- */

  function welcomeMessage() {
    return { who: 'cat', text: CHAT.welcome.title, note: CHAT.welcome.note, kind: 'welcome' };
  }

  function totalTempLines() {
    return CHAT.stateCheck.lines.length;
  }

  function clearChatTimers() {
    state.chatTimers.forEach(function (t) { window.clearTimeout(t); });
    state.chatTimers = [];
    if (state.summarizeTimer) {
      window.clearTimeout(state.summarizeTimer);
      state.summarizeTimer = null;
    }
    state.botBusy = false;
    state.typing = false;
    state.summarizing = false;
  }

  function later(fn, ms) {
    var timer = window.setTimeout(function () {
      state.chatTimers = state.chatTimers.filter(function (t) { return t !== timer; });
      fn();
    }, ms);
    state.chatTimers.push(timer);
    return timer;
  }

  function scrollTop() {
    window.scrollTo(0, 0);
  }

  /* 底部常驻免责条会占掉视口底部一段高度；滚动时把它当作安全区外。 */
  function footerHeight() {
    var foot = document.querySelector('.disclaimer');
    var footH = 0;
    if (foot) {
      var cs = window.getComputedStyle(foot);
      if (cs.position === 'sticky' || cs.position === 'fixed') footH = foot.getBoundingClientRect().height;
    }
    return footH;
  }

  /* 只滚“刚刚够”的距离，让 el 完整落在底栏上方；不把整页滚到中间。 */
  function ensureVisible(el) {
    if (!el) return;
    var rect = el.getBoundingClientRect();
    var safeBottom = window.innerHeight - footerHeight() - 10;
    if (rect.bottom > safeBottom) window.scrollBy(0, rect.bottom - safeBottom);
    else if (rect.top < 10) window.scrollBy(0, rect.top - 10);
  }

  /* 移动焦点后，若目标被底部免责条挡住或已在视口外，就最小幅度滚出来。
   * 只移动焦点、不改内容；键盘用户和手机点选都能看到下一个要点的地方。 */
  function focusReveal(el) {
    if (!el) return;
    el.focus({ preventScroll: true });
    ensureVisible(el);
  }

  /* 聊完一轮后，把操作区（快捷句 + 主按钮 / 下一步 + 整理成记录）滚进底栏上方，
   * 免得主按钮被常驻免责条压住、让人以为没有下一步。 */
  function revealActions() {
    if (state.view !== 'chat') return;
    var block = state.chatMode === 'temp' ? els.tempActions : els.normalActions;
    if (!block || block.hidden) return;
    var rect = block.getBoundingClientRect();
    var safeBottom = window.innerHeight - footerHeight() - 10;
    if (rect.bottom > safeBottom) window.scrollBy(0, rect.bottom - safeBottom);
  }

  /* ---------------- 聊天：渲染 ---------------- */

  function updateSteps() {
    if (!els.steps) return;
    var items = els.steps.querySelectorAll('li');
    Array.prototype.forEach.call(items, function (li) {
      var n = Number(li.dataset.step);
      var done = state.stage === 4 ? true : n < state.stage;
      li.classList.toggle('is-done', done);
      li.classList.toggle('is-active', n === state.stage);
      if (n === state.stage) {
        li.setAttribute('aria-current', 'step');
      } else {
        li.removeAttribute('aria-current');
      }
    });
  }

  function syncDebugAttrs() {
    var root = document.documentElement;
    root.dataset.view = state.view;
    root.dataset.chatMode = state.chatMode;
    root.dataset.stage = String(state.stage);
    root.dataset.busy = state.botBusy ? '1' : '0';
    root.dataset.tempSent = String(state.tempSent);
    root.dataset.startersLeft = String(CHAT.starters.length - state.usedStarters.size);
  }

  function renderChrome() {
    var view = state.view;
    var mode = state.chatMode;
    var isChat = view === 'chat';

    els.chatView.hidden = !isChat;
    els.previewView.hidden = view !== 'preview';
    els.restartBtn.hidden = !(isChat && mode === 'normal');
    els.resetPreviewBtn.hidden = view !== 'preview';
    els.pageTitle.classList.toggle('is-chat-title', isChat);

    if (view === 'preview') {
      els.crumbText.textContent = '整理成记录 · 先预览';
      els.sheetChip.textContent = '可编辑草稿';
      els.sheetChip.className = 'draft-chip';
      els.pageTitle.textContent = '整理成记录';
      els.lede.textContent = '点掉不认同的标签，下划线和编号一起消失、自动重排。';
      els.mascotBubble.textContent = '点掉不认同的标签试试～';
    } else if (mode === 'temp') {
      els.crumbText.textContent = '让ta帮你记录状态 · 临时话题';
      els.sheetChip.textContent = '原聊天保留';
      els.sheetChip.className = 'draft-chip chip-script';
      els.pageTitle.textContent = '让ta帮你记录状态';
      els.lede.textContent = '已新开临时话题；原来的聊天完整保留，不受影响。';
      els.mascotBubble.textContent = '聊完点「整理成记录」看看预览～';
    } else {
      els.crumbText.textContent = '陪聊演示 · 和眠眠猫说两句';
      els.sheetChip.textContent = '脚本演示';
      els.sheetChip.className = 'draft-chip chip-script';
      els.pageTitle.textContent = '和眠眠猫聊两句';
      els.lede.textContent = '这是脚本演示，不是真实模型回复。点下面一句试试，看看眠眠猫怎么回。';
      els.mascotBubble.textContent = '先和眠眠猫聊两句试试～';
    }

    els.normalActions.hidden = !(isChat && mode === 'normal');
    els.tempActions.hidden = !(isChat && mode === 'temp');
    els.chatWhoNote.textContent = mode === 'temp' ? '记录状态中 · 在听你说' : '演示对话 · 脚本回复';
    els.chatLog.setAttribute('aria-label', mode === 'temp' ? '临时话题聊天记录' : '聊天记录');

    updateSteps();
    syncDebugAttrs();
  }

  function appendMessageDom(msg) {
    if (msg.who === 'sys') {
      var sys = document.createElement('div');
      sys.className = 'sys-line';
      sys.textContent = msg.text;
      els.chatLog.appendChild(sys);
      return;
    }
    var row = document.createElement('div');
    row.className = 'msg ' + (msg.who === 'me' ? 'msg-me' : 'msg-cat');
    row.dataset.who = msg.who;
    var bubble = document.createElement('div');
    bubble.className = 'bubble' + (msg.kind === 'welcome' ? ' bubble-welcome' : '');
    var prefix = document.createElement('span');
    prefix.className = 'sr-only';
    prefix.textContent = msg.who === 'me' ? '我：' : '眠眠猫：';
    bubble.appendChild(prefix);
    if (msg.note) {
      var text = document.createElement('span');
      text.textContent = msg.text;
      bubble.appendChild(text);
      var note = document.createElement('span');
      note.className = 'bubble-note';
      note.textContent = msg.note;
      bubble.appendChild(note);
    } else {
      bubble.appendChild(document.createTextNode(msg.text));
    }
    row.appendChild(bubble);
    els.chatLog.appendChild(row);
  }

  function appendTypingDom() {
    var row = document.createElement('div');
    row.className = 'msg msg-cat msg-typing';
    var bubble = document.createElement('div');
    bubble.className = 'bubble typing-bubble';
    var sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = '眠眠猫正在输入';
    bubble.appendChild(sr);
    var dots = document.createElement('span');
    dots.className = 'typing-dots';
    dots.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 3; i++) {
      var d = document.createElement('i');
      dots.appendChild(d);
    }
    bubble.appendChild(dots);
    row.appendChild(bubble);
    els.chatLog.appendChild(row);
  }

  function renderStarterChips() {
    els.starterChips.textContent = '';
    CHAT.starters.forEach(function (starter, index) {
      if (state.usedStarters.has(index)) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-chip';
      btn.dataset.starterIndex = String(index);
      btn.textContent = starter.text;
      btn.disabled = state.botBusy;
      els.starterChips.appendChild(btn);
    });
    var left = CHAT.starters.length - state.usedStarters.size;
    els.starterChips.hidden = left === 0;
    els.starterLabel.textContent = left === 0
      ? '四句都试过啦；也可以直接让ta帮你记录状态。'
      : '点一句，替你说（演示脚本，不是真实模型回复）';
  }

  function renderTempQuick() {
    var total = totalTempLines();
    if (state.tempSent < total) {
      var line = CHAT.stateCheck.lines[state.tempSent];
      els.nextLineLabel.hidden = false;
      els.nextLineBtn.hidden = false;
      els.tempDoneNote.hidden = true;
      els.nextLineLabel.textContent = '点这句，替你说（演示脚本）';
      els.nextLineBtn.textContent = '';
      var tag = document.createElement('span');
      tag.className = 'next-me';
      tag.setAttribute('aria-hidden', 'true');
      tag.textContent = '我';
      var txt = document.createElement('span');
      txt.className = 'next-text';
      txt.textContent = line.text;
      var arrow = document.createElement('span');
      arrow.className = 'next-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '→';
      els.nextLineBtn.appendChild(tag);
      els.nextLineBtn.appendChild(txt);
      els.nextLineBtn.appendChild(arrow);
      els.nextLineBtn.setAttribute('aria-label', '点这句发出去：' + line.text);
      els.nextLineBtn.disabled = state.botBusy;
    } else {
      els.nextLineLabel.hidden = true;
      els.nextLineBtn.hidden = true;
      els.tempDoneNote.hidden = false;
    }
    els.tempProgress.textContent = state.tempSent + ' / ' + total;
    els.stateHint.textContent = '先看预览，确认后才会存进状态记录。';
    els.summarizeBtn.textContent = state.summarizing ? '正在整理…' : '整理成记录';
    els.summarizeBtn.disabled = !(state.tempSent === total && !state.botBusy) || state.summarizing;
    els.endTempBtn.disabled = false;
  }

  function renderChat() {
    var mode = state.chatMode;
    var messages = mode === 'normal' ? state.normalMessages : state.tempMessages;

    els.chatLog.textContent = '';
    if (mode === 'temp') {
      var note = document.createElement('div');
      note.className = 'sys-line';
      note.textContent = '已新开临时话题；原来的聊天保留，不受影响。';
      els.chatLog.appendChild(note);
    }
    messages.forEach(appendMessageDom);
    if (state.typing) appendTypingDom();

    if (mode === 'normal') {
      renderStarterChips();
      els.recordBtn.disabled = state.botBusy;
    } else {
      renderTempQuick();
    }

    els.chatLog.scrollTop = els.chatLog.scrollHeight;
    updateSteps();
    syncDebugAttrs();
  }

  /* ---------------- 聊天：流程 ---------------- */

  function focusNextStarterOrCta() {
    if (state.view !== 'chat' || state.chatMode !== 'normal') return;
    var nextChip = els.starterChips.querySelector('button:not([disabled])');
    if (nextChip) focusReveal(nextChip);
    else focusReveal(els.recordBtn);
  }

  function focusTempNext() {
    if (state.view !== 'chat' || state.chatMode !== 'temp') return;
    if (state.tempSent < totalTempLines()) {
      if (!els.nextLineBtn.hidden && !els.nextLineBtn.disabled) {
        focusReveal(els.nextLineBtn);
      }
    } else if (!els.summarizeBtn.disabled) {
      focusReveal(els.summarizeBtn);
    }
  }

  function botReply(mode, replies, onDone) {
    state.botBusy = true;
    state.typing = true;
    renderChat();
    var index = 0;

    function showNext() {
      if (state.view !== 'chat' || state.chatMode !== mode) return;
      state.typing = false;
      var text = replies[index];
      index += 1;
      var msg = { who: 'cat', text: text };
      if (mode === 'normal') state.normalMessages.push(msg);
      else state.tempMessages.push(msg);
      announce('眠眠猫说：' + text);

      var last = index >= replies.length;
      if (!last) state.typing = true;
      if (last) state.botBusy = false;
      renderChat();
      if (last) {
        if (typeof onDone === 'function') onDone();
        revealActions();
      } else {
        later(showNext, TYPING_MS);
      }
    }

    later(showNext, TYPING_MS);
  }

  function sendStarter(index) {
    if (state.view !== 'chat' || state.chatMode !== 'normal' || state.botBusy) return;
    if (state.usedStarters.has(index)) return;
    var starter = CHAT.starters[index];
    if (!starter) return;

    state.stage = 1;
    state.usedStarters.add(index);
    state.normalMessages.push({ who: 'me', text: starter.text });
    announce('我说：' + starter.text);
    botReply('normal', starter.replies, focusNextStarterOrCta);
    els.chatLog.focus({ preventScroll: true });
  }

  function sendTempLine() {
    if (state.view !== 'chat' || state.chatMode !== 'temp' || state.botBusy) return;
    var total = totalTempLines();
    if (state.tempSent >= total) return;
    var line = CHAT.stateCheck.lines[state.tempSent];
    state.tempSent += 1;
    state.tempMessages.push({ who: 'me', text: line.text });
    announce('我说：' + line.text);
    botReply('temp', line.replies, focusTempNext);
    els.chatLog.focus({ preventScroll: true });
  }

  function startTempTopic() {
    if (state.botBusy) return;
    clearChatTimers();
    clearPreviewAnimationTimers();
    state.view = 'chat';
    state.chatMode = 'temp';
    state.stage = 2;
    state.tempMessages = [{ who: 'cat', text: CHAT.stateCheck.opener, kind: 'opener' }];
    state.tempSent = 0;
    state.botBusy = false;
    state.typing = false;
    state.summarizing = false;
    renderChrome();
    renderChat();
    scrollTop();
    if (!els.nextLineBtn.hidden) focusReveal(els.nextLineBtn);
    announce('已新开临时话题。眠眠猫说：' + CHAT.stateCheck.opener);
  }

  function endTempTopic() {
    clearChatTimers();
    clearPreviewAnimationTimers();
    state.view = 'chat';
    state.chatMode = 'normal';
    state.stage = 1;
    state.tempMessages = [];
    state.tempSent = 0;
    state.typing = false;
    state.botBusy = false;
    state.summarizing = false;
    renderChrome();
    renderChat();
    scrollTop();
    showToast('已结束记录状态，临时话题已删除，回到原来的聊天');
    focusNextStarterOrCta();
  }

  function summarize() {
    var total = totalTempLines();
    if (state.view !== 'chat' || state.chatMode !== 'temp' || state.botBusy || state.summarizing) return;
    if (state.tempSent < total) return;
    clearChatTimers();
    state.summarizing = true;
    renderChat();
    state.summarizeTimer = window.setTimeout(function () {
      state.summarizeTimer = null;
      state.summarizing = false;
      enterPreview();
    }, SUMMARIZE_MS);
  }

  function enterPreview() {
    clearChatTimers();
    clearPreviewAnimationTimers();
    state.view = 'preview';
    state.stage = 3;
    resetPreviewState();
    renderChrome();
    // 预览初始是隐藏的，隐藏时 textarea 量不到真实高度；显示后再量一次，
    // 避免 390 宽下摘要被裁掉最后几像素。
    syncTextareaHeight();
    scrollTop();
    els.pageTitle.focus({ preventScroll: true });
    // 390×844 / 360×800 下预览只比一屏高一点点；把「保存」完整露到免责条上方。
    ensureVisible(els.saveBtn);
  }

  function backToTemp() {
    if (state.view !== 'preview') return;
    clearChatTimers();
    state.view = 'chat';
    state.chatMode = 'temp';
    state.stage = 2;
    state.summarizing = false;
    renderChrome();
    renderChat();
    scrollTop();
    focusTempNext();
  }

  function handleSave() {
    if (state.view !== 'preview') return;
    clearChatTimers();
    clearPreviewAnimationTimers();
    // Demo 里真的模拟 App 的收尾：保存后临时话题自动删除，回到原来的聊天。
    state.view = 'chat';
    state.chatMode = 'normal';
    state.stage = 4;
    state.tempMessages = [];
    state.tempSent = 0;
    state.botBusy = false;
    state.typing = false;
    state.summarizing = false;
    state.normalMessages.push({ who: 'sys', text: '✓ 已记入状态记录（演示）· 临时话题已自动删除' });
    renderChrome();
    renderChat();
    scrollTop();
    openSaveModal(els.recordBtn);
  }

  function restartAll() {
    clearChatTimers();
    clearPreviewAnimationTimers();
    state.view = 'chat';
    state.chatMode = 'normal';
    state.stage = 1;
    state.normalMessages = [welcomeMessage()];
    state.usedStarters = new Set();
    state.tempMessages = [];
    state.tempSent = 0;
    state.botBusy = false;
    state.typing = false;
    state.summarizing = false;
    resetPreviewState();
    renderChrome();
    renderChat();
    scrollTop();
    showToast('已重新开始演示');
    focusNextStarterOrCta();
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
    state.normalMessages = [welcomeMessage()];

    // 数据自检：演示数据的 summary 应等于「全选时的自动摘要」。
    if (DATA.summary && DATA.summary !== autoSummary()) {
      if (window.console && console.warn) {
        console.warn('眠眠手记 Demo：demo-data.summary 与自动摘要不一致，页面以自动摘要为准。');
      }
    }

    resetPreviewState();

    els.tagList.addEventListener('click', onTagClick);
    els.resetPreviewBtn.addEventListener('click', onResetPreview);
    els.summaryAutoBtn.addEventListener('click', restoreAutoSummary);
    els.summaryInput.addEventListener('input', onSummaryInput);
    els.saveBtn.addEventListener('click', handleSave);
    els.saveClose.addEventListener('click', closeSaveModal);
    els.saveModal.addEventListener('click', function (event) {
      if (event.target && event.target.hasAttribute && event.target.hasAttribute('data-modal-close')) {
        closeSaveModal();
      }
    });

    els.starterChips.addEventListener('click', function (event) {
      var btn = event.target && event.target.closest ? event.target.closest('button[data-starter-index]') : null;
      if (!btn) return;
      sendStarter(Number(btn.dataset.starterIndex));
    });
    els.recordBtn.addEventListener('click', startTempTopic);
    els.nextLineBtn.addEventListener('click', sendTempLine);
    els.summarizeBtn.addEventListener('click', summarize);
    els.endTempBtn.addEventListener('click', endTempTopic);
    els.restartBtn.addEventListener('click', restartAll);
    els.backToTempBtn.addEventListener('click', backToTemp);

    renderChrome();
    renderChat();
    watchHostBadge();
    document.documentElement.dataset.toyReady = '1';
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
