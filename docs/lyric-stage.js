/* ==========================================================================
   随听音乐 V1.1.8 · Folia 风格全屏歌词舞台 + 悬浮动态歌词
   - 流光 / 浮名 / 心象 / 云阶 四款主题
   - 手机 / iPhone 网页 / 电脑浏览器统一响应式
   - 电脑 Chrome/Edge 支持 Document PiP 桌面置顶歌词
   - 安卓 App 通过原生悬浮窗显示在其他应用上层（可上下拖动、可关闭）
   - 性能：仅在舞台打开或悬浮歌词开启时运行 ticker；逐字高亮只更新发生变化的字
   ========================================================================== */
(function () {
  'use strict';

  var THEME_KEY = 'suiting_lyric_theme_v1';
  var FLOAT_KEY = 'suiting_float_lyric_v1';
  var MINI_Y_KEY = 'suiting_float_mini_y_v1';
  var THEMES = [
    { id: 'lumi', name: '流光', desc: '单行居中 · 逐字点亮' },
    { id: 'fume', name: '浮名', desc: '大字浮层 · 金色高亮' },
    { id: 'cadenza', name: '心象', desc: '字散成云 · 光圈聚焦' },
    { id: 'partita', name: '云阶', desc: '阶梯错落 · 逐词推进' }
  ];

  var opts = {};
  var root = null;
  var els = {};
  var stageOpen = false;
  var theme = 'lumi';
  var rafId = 0;
  var floatTimer = 0;
  var lastFrameAt = 0;

  var view = {
    trackId: '',
    linesRef: null,
    linesLen: 0,
    lineIdx: -2,
    theme: '',
    units: [],
    unitEls: [],
    unitState: [],
    activeUnit: -2,
    activePartial: -1,
    lineStart: 0,
    lineDur: 4
  };

  var lastUI = { title: '', artist: '', cur: '', dur: '', trans: '', next: '', playing: null, floatLabel: '', theme: '', seekPct: '' };

  var floatState = {
    mode: 'off', // off | native | pip | mini
    pendingPerm: false
  };
  var pipWin = null;
  var pipEls = null;
  var miniEl = null;
  var miniEls = null;
  var miniDrag = null;
  var nativeLastPush = 0;
  var nativeLastKey = '';
  var queue = [];

  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function safeGet(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function safeSet(key, val) { try { localStorage.setItem(key, val); } catch (_) {} }
  function normalizeTheme(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return id;
    return 'lumi';
  }
  function themeName(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i].name;
    return '流光';
  }
  function hasAndroidBridge() { return !!(window.AndroidNative && typeof window.AndroidNative.floatingLyric === 'function'); }
  function callNative(action, payload) {
    try { return String(window.AndroidNative.floatingLyric(action || '', payload == null ? '' : String(payload)) || ''); }
    catch (_) { return 'err'; }
  }
  function callNativeBackup(action, data) {
    try {
      if (window.AndroidNative && typeof window.AndroidNative.userBackup === 'function') {
        return String(window.AndroidNative.userBackup(action || '', data == null ? '' : String(data)) || '');
      }
    } catch (_) {}
    return '';
  }
  function getTrack() { try { return opts.getTrack ? opts.getTrack() : null; } catch (_) { return null; } }
  function getLines(track) { return (track && Array.isArray(track.lyrics)) ? track.lyrics : []; }
  function getTime() { try { return Number(opts.getTime ? opts.getTime() : 0) || 0; } catch (_) { return 0; } }
  function getDuration() { try { return Number(opts.getDuration ? opts.getDuration() : 0) || 0; } catch (_) { return 0; } }
  function isPlaying() { try { return !!(opts.isPlaying && opts.isPlaying()); } catch (_) { return false; } }
  function getSpeed() { try { return Number(opts.getSpeed ? opts.getSpeed() : 1) || 1; } catch (_) { return 1; } }
  function showStageHint(msg) {
    if (!root) return;
    var t = root.querySelector('.ls-toast');
    if (!t) { t = document.createElement('div'); t.className = 'ls-toast'; root.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(showStageHint._t);
    showStageHint._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function toast(msg) {
    if (stageOpen) { showStageHint(msg); return; }
    try { if (opts.toast) opts.toast(msg); } catch (_) {}
  }

// ======================================================================
  // 歌词单元拆分（中文单字 / 英文整词；空格独立成占位）
  // ======================================================================
  function splitUnits(text) {
    var s = String(text || '');
    var chars = Array.from ? Array.from(s) : s.split('');
    var out = [];
    var buf = '';
    var isLatin = function (ch) { return /[A-Za-z0-9]/.test(ch); };
    var flush = function () {
      if (buf) { out.push({ text: buf, space: false, weight: Math.max(1, buf.length) }); buf = ''; }
    };
    for (var i = 0; i < chars.length; i++) {
      var ch = chars[i];
      if (/\s/.test(ch)) {
        flush();
        out.push({ text: ' ', space: true, weight: 0 });
        continue;
      }
      if (isLatin(ch) || (buf && /['’\-]/.test(ch))) {
        buf += ch;
        continue;
      }
      flush();
      out.push({ text: ch, space: false, weight: 1 });
    }
    flush();
    return out;
  }

  function visibleUnits(units) {
    var out = [];
    for (var i = 0; i < units.length; i++) if (!units[i].space) out.push(units[i]);
    return out;
  }

  function findLineIndex(lines, t) {
    if (!lines || !lines.length) return -1;
    var lo = 0, hi = lines.length - 1, res = -1;
    var target = t + 0.06;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if ((Number(lines[mid].t) || 0) <= target) { res = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    if (res < 0) return 0;
    return res;
  }

  function lineProgress(lines, idx, t, dur) {
    if (!lines || !lines.length || idx < 0) return 0;
    var line = lines[idx] || {};
    var start = Number(line.t) || 0;
    var end = (lines[idx + 1] && Number(lines[idx + 1].t)) || 0;
    if (!end || end <= start) end = (dur && dur > start + 1) ? dur : start + 4.2;
    var d = clamp(end - start, 1.1, 10);
    if (t < start) return 0;
    return clamp((t - start) / d, 0, 1);
  }

  // 只在「可见字」（不含空格）上分配进度，避免含空格歌词错位
  function progressToUnit(units, progress) {
    var total = 0, i;
    for (i = 0; i < units.length; i++) total += Math.max(0.01, units[i].weight || 1);
    if (!total) return { idx: -1, partial: 0 };
    var x = clamp(progress, 0, 1) * total;
    var cum = 0;
    for (i = 0; i < units.length; i++) {
      var w = Math.max(0.01, units[i].weight || 1);
      if (x < cum + w || i === units.length - 1) {
        return { idx: i, partial: clamp((x - cum) / w, 0, 1) };
      }
      cum += w;
    }
    return { idx: units.length - 1, partial: 1 };
  }

  // ======================================================================
  // 根节点（全屏歌词舞台）
  // ======================================================================
  function icon(name) {
    if (name === 'back') return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    if (name === 'play') return '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>';
    if (name === 'pause') return '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>';
    if (name === 'prev') return '<svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor"><path d="M18.5 5.5v13L9 12l9.5-6.5ZM7 5.5h2.2v13H7v-13Z"/></svg>';
    if (name === 'next') return '<svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor"><path d="M5.5 5.5v13L15 12 5.5 5.5ZM14.8 5.5H17v13h-2.2v-13Z"/></svg>';
    if (name === 'float') return '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="5.8" width="17.6" height="12.4" rx="3.2"/><path d="M6.8 10.6h6.8M6.8 14h5"/><path d="M17.4 10.2h1.2"/></svg>';
    if (name === 'heart') return '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.4 4.9 13.7A5 5 0 0 1 12 6.8a5 5 0 0 1 7.1 6.9L12 20.4Z"/></svg>';
    return '';
  }

  function buildRoot() {
    if (root) return;
    root = document.createElement('div');
    root.id = 'lyric-stage';
    root.className = 'lyric-stage hidden';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML =
      '<div class="ls-bg" aria-hidden="true">' +
        '<div class="ls-glow ls-glow-a"></div><div class="ls-glow ls-glow-b"></div>' +
        '<div class="ls-shapes" id="ls-shapes"></div>' +
        '<div class="ls-vignette"></div>' +
      '</div>' +
      '<header class="ls-top">' +
        '<button type="button" class="ls-round-btn" id="ls-back" aria-label="退出全屏歌词">' + icon('back') + '</button>' +
        '<div class="ls-track-meta"><b id="ls-title">随听音乐</b><span id="ls-artist"></span></div>' +
        '<button type="button" class="ls-float-btn" id="ls-float-btn" aria-label="悬浮歌词">' + icon('float') + '<span id="ls-float-txt">悬浮歌词</span></button>' +
      '</header>' +
      '<div class="ls-themes" id="ls-themes" role="tablist" aria-label="歌词动画样式"></div>' +
      '<main class="ls-stage" id="ls-stage" data-theme="lumi"></main>' +
      '<footer class="ls-bottom">' +
        '<div class="ls-trans" id="ls-trans"></div>' +
        '<div class="ls-dock">' +
          '<button type="button" class="ls-play" id="ls-play" aria-label="播放或暂停">' + icon('play') + '</button>' +
          '<div class="ls-dock-mid">' +
            '<div class="ls-progress">' +
              '<span class="ls-time" id="ls-cur">00:00</span>' +
              '<div class="ls-seek" id="ls-seek" role="slider" aria-label="播放进度"><div class="ls-seek-track"><div class="ls-seek-fill" id="ls-seek-fill"></div></div><div class="ls-seek-thumb" id="ls-seek-thumb"></div></div>' +
              '<span class="ls-time" id="ls-dur">00:00</span>' +
            '</div>' +
          '</div>' +
          '<div class="ls-dock-acts">' +
            '<button type="button" class="ls-ctl" id="ls-prev" aria-label="上一首">' + icon('prev') + '</button>' +
            '<button type="button" class="ls-ctl" id="ls-next" aria-label="下一首">' + icon('next') + '</button>' +
            '<button type="button" class="ls-ctl ls-like" id="ls-like" aria-label="喜欢" aria-pressed="false">' + icon('heart') + '</button>' +
          '</div>' +
        '</div>' +
      '</footer>';
    document.body.appendChild(root);

    els.title = $('ls-title');
    els.artist = $('ls-artist');
    els.stage = $('ls-stage');
    els.trans = $('ls-trans');
    els.cur = $('ls-cur');
    els.dur = $('ls-dur');
    els.seek = $('ls-seek');
    els.seekFill = $('ls-seek-fill');
    els.seekThumb = $('ls-seek-thumb');
    els.play = $('ls-play');
    els.uprev = $('ls-prev');
    els.unex = $('ls-next');
    els.like = $('ls-like');
    els.floatBtn = $('ls-float-btn');
    els.floatTxt = $('ls-float-txt');
    els.themes = $('ls-themes');
    els.shapes = $('ls-shapes');

    var html = '';
    for (var i = 0; i < THEMES.length; i++) {
      html += '<button type="button" class="ls-theme-pill" data-ls-theme="' + THEMES[i].id + '" role="tab">' + THEMES[i].name + '</button>';
    }
    els.themes.innerHTML = html;
    els.themes.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ls-theme]');
      if (!b) return;
      setTheme(b.getAttribute('data-ls-theme'));
    });
    $('ls-back').addEventListener('click', close);
    $('ls-play').addEventListener('click', function () { try { opts.playPause && opts.playPause(); } catch (_) {} setTimeout(function () { syncStage(false); }, 60); });
    $('ls-prev').addEventListener('click', function () { try { opts.prev && opts.prev(); } catch (_) {} });
    $('ls-next').addEventListener('click', function () { try { opts.next && opts.next(); } catch (_) {} });
    if (els.like) els.like.addEventListener('click', function () {
      try { opts.toggleLike && opts.toggleLike(); } catch (_) {}
      setTimeout(function () { try { syncStage(false); } catch (_) {} }, 40);
    });
    els.floatBtn.addEventListener('click', toggleFloating);
    bindSeek(els.seek);
    buildShapes();
    syncThemeButtons();
  }

  // 背景几何图形：固定构图，缓慢漂移（只做 transform，不闪烁）
  var SHAPE_DEFS = [
    { k: 'circle', x: 7, y: 17, s: 29, c: '#1f5a80', o: .46, rot: -6 },
    { k: 'ring', x: 85, y: 13, s: 25, c: '#4a93b8', o: .30, rot: 0 },
    { k: 'tri', x: 12, y: 66, s: 33, c: '#1d5374', o: .52, rot: 20 },
    { k: 'cross', x: 80, y: 67, s: 26, c: '#1d4d6c', o: .52, rot: 16 },
    { k: 'square', x: 91, y: 44, s: 15, c: '#4a93b8', o: .30, rot: 22 },
    { k: 'star', x: 77, y: 23, s: 20, c: '#4a93b8', o: .28, rot: 0 },
    { k: 'plus', x: 4, y: 43, s: 17, c: '#3d82a8', o: .34, rot: 8 },
    { k: 'sun', x: 20, y: 21, s: 6.5, c: '#4a93b8', o: .38, rot: 0 },
    { k: 'squiggle', x: 6, y: 83, s: 18, c: '#4a93b8', o: .32, rot: -6 },
    { k: 'circle', x: 68, y: 12, s: 14, c: '#4a93b8', o: .20, rot: 0, outline: true },
    { k: 'tri', x: 93, y: 82, s: 18, c: '#1f5473', o: .40, rot: 40 },
    { k: 'squiggle', x: 87, y: 88, s: 17, c: '#4a93b8', o: .26, rot: 10 },
    { k: 'dot', x: 33, y: 78, s: 1.2, c: '#ffd166', o: .35, rot: 0 },
    { k: 'dot', x: 66, y: 84, s: .9, c: '#ffd166', o: .28, rot: 0 }
  ];

  function shapeSvg(kind, outline) {
    if (kind === 'circle') {
      return outline
        ? '<circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="2.2"/>'
        : '<circle cx="50" cy="50" r="47" fill="currentColor"/>';
    }
    if (kind === 'ring') return '<circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="50" cy="50" r="34" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".65"/>';
    if (kind === 'tri') return '<path d="M50 7 94 91H6Z" fill="currentColor"/>';
    if (kind === 'plus') return '<path d="M46 6h8v40h40v8H54v40h-8V54H6v-8h40Z" fill="currentColor"/>';
    if (kind === 'cross') return '<path d="M36 8h28v28h28v28H64v28H36V64H8V36h28Z" fill="currentColor"/>';
    if (kind === 'square') return '<rect x="12" y="12" width="76" height="76" rx="3" fill="none" stroke="currentColor" stroke-width="2.4"/>';
    if (kind === 'star') return '<path d="M50 5 61 38 95 38 67 58 78 92 50 71 22 92 33 58 5 38 39 38Z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>';
    if (kind === 'sun') return '<circle cx="50" cy="50" r="13" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M50 8v17M50 75v17M8 50h17M75 50h17M20 20l12 12M68 68l12 12M80 20 68 32M32 68 20 80" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>';
    if (kind === 'squiggle') return '<path d="M6 58C21 16 37 88 54 48S80 34 95 58" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>';
    return '<circle cx="50" cy="50" r="40" fill="currentColor"/>';
  }

  function buildShapes() {
    if (!els.shapes) return;
    var out = [];
    for (var i = 0; i < SHAPE_DEFS.length; i++) {
      var d = SHAPE_DEFS[i];
      var dx = (i % 2 ? -1 : 1) * (6 + (i % 4) * 3);
      var dy = (i % 3 ? -1 : 1) * (6 + (i % 5) * 2);
      var dur = 16 + (i % 6) * 3;
      out.push('<svg class="ls-sh" viewBox="0 0 100 100" aria-hidden="true" style="left:' + d.x + '%;top:' + d.y + '%;color:' + d.c + ';opacity:' + d.o + ';--shs:' + d.s + ';--rot:' + d.rot + 'deg;--dx:' + dx + 'px;--dy:' + dy + 'px;--dur:' + dur + 's">' + shapeSvg(d.k, d.outline) + '</svg>');
    }
    els.shapes.innerHTML = out.join('');
  }

  function bindSeek(bar) {
    if (!bar) return;
    var active = false;
    var ratioAt = function (e) {
      var r = bar.getBoundingClientRect();
      return clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
    };
    var move = function (e) {
      if (!active) return;
      var r = ratioAt(e);
      var dur = getDuration() || 0;
      if (els.seekFill) els.seekFill.style.width = (r * 100).toFixed(1) + '%';
      if (els.seekThumb) els.seekThumb.style.left = (r * 100).toFixed(1) + '%';
      if (els.cur) els.cur.textContent = fmtTime(r * dur);
    };
    var end = function (e) {
      if (!active) return;
      active = false;
      try { bar.releasePointerCapture && bar.releasePointerCapture(e.pointerId); } catch (_) {}
      var r = ratioAt(e);
      var dur = getDuration() || 0;
      if (dur > 0) { try { opts.seek && opts.seek(r * dur); } catch (_) {} }
      lastUI.seekPct = '';
      view.lineIdx = -2;
      syncStage(false);
    };
    bar.addEventListener('pointerdown', function (e) {
      active = true;
      try { bar.setPointerCapture(e.pointerId); } catch (_) {}
      move(e);
      e.preventDefault();
    });
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
  }

  function syncThemeButtons() {
    if (!els.themes) return;
    var list = els.themes.querySelectorAll('[data-ls-theme]');
    for (var i = 0; i < list.length; i++) {
      var on = list[i].getAttribute('data-ls-theme') === theme;
      list[i].classList.toggle('active', on);
      list[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    if (root) root.setAttribute('data-theme', theme);
    var sub = $('settings-lyric-theme-sub');
    if (sub) sub.textContent = '当前：' + themeName(theme) + ' · 进入全屏歌词（手机 / 电脑）';
  }

  function setTheme(id) {
    id = normalizeTheme(id);
    if (id === theme) return;
    theme = id;
    safeSet(THEME_KEY, theme);
    syncThemeButtons();
    view.theme = '';
    view.lineIdx = -2;
    if (stageOpen) syncStage(true);
    updateFloatUI();
  }

  // ======================================================================
  // 舞台主题渲染（纯色状态 + 一次性入场动画，避免逐帧重绘闪烁）
  // ======================================================================
  function unitHtml(u) {
    if (u.space) return '<span class="ls-space"></span>';
    return '<span class="ls-u">' + escHtml(u.text) + '</span>';
  }

  function makeUnitEls(container, allUnits) {
    var vis = visibleUnits(allUnits || []);
    view.units = vis;
    view.unitEls = container ? Array.prototype.slice.call(container.querySelectorAll('.ls-u')) : [];
    view.unitState = [];
    view.activeUnit = -2;
    view.activePartial = -1;
    view.activeRow = -2;
    view.rowEls = null;
    for (var i = 0; i < view.unitEls.length; i++) {
      view.unitState.push({ cls: '' });
    }
  }

  function renderEmpty(text, spinner) {
    view.units = [];
    view.unitEls = [];
    view.unitState = [];
    view.activeUnit = -2;
    view.activeRow = -2;
    view.rowEls = null;
    if (els.stage) els.stage.innerHTML = '<div class="ls-empty">' + (spinner ? '<span class="ls-spin"></span>' : '') + '<span>' + escHtml(text) + '</span></div>';
  }

  function chunkRows(units, maxChars) {
    // 云阶：按语义空格分词，每段再均衡切成不超过 maxChars 的阶梯行（避免 7+3 这种失衡断行）
    var phrases = [], curPhrase = [];
    var flushPhrase = function () {
      if (curPhrase.length) phrases.push(curPhrase);
      curPhrase = [];
    };
    for (var i = 0; i < units.length; i++) {
      var u = units[i];
      if (u.space) { flushPhrase(); continue; }
      curPhrase.push(u);
    }
    flushPhrase();
    if (!phrases.length) return [];
    var rows = [];
    for (var pi = 0; pi < phrases.length; pi++) {
      var ph = phrases[pi];
      var n = ph.length;
      var k = Math.max(1, Math.ceil(n / Math.max(2, maxChars)));
      var base = Math.floor(n / k), rem = n % k, pos = 0;
      for (var r = 0; r < k; r++) {
        var take = base + (r < rem ? 1 : 0);
        if (take > 0) rows.push(ph.slice(pos, pos + take));
        pos += take;
      }
    }
    return rows;
  }
  function buildStageForLine(track, lines, idx, dur) {
    view.theme = theme;
    view.lineIdx = idx;
    view.trackId = (track && track.id) || '';
    var line = lines[idx] || {};
    var text = String(line.text || '');
    if (!text.trim()) { renderEmpty('♪', false); return; }

    var vw = Math.max(320, window.innerWidth || 390);
    var vh = Math.max(480, window.innerHeight || 800);
    var units = splitUnits(text);
    var vis = visibleUnits(units);
    var html = '';

    els.stage.setAttribute('data-theme', theme);

    if (theme === 'lumi') {
      // 流光：单行居中，已唱奶白 / 当前字金色光晕 / 未唱半透明
      var len = 0;
      for (var i = 0; i < vis.length; i++) len += Math.max(1, vis[i].weight || 1);
      len = Math.max(1, len);
      var maxWL = Math.min(vw * 0.88, 1220);
      var maxFL = vw >= 900 ? 78 : 58;
      var fitL = clamp(Math.min(maxFL, maxWL / (len * 1.02), vh * 0.092), 22, maxFL);
      html = '<div class="ls-lumi">' +
        '<div class="ls-line ls-lumi-line" style="font-size:' + fitL.toFixed(1) + 'px">' + units.map(unitHtml).join('') + '</div>' +
        '</div>';
      els.stage.innerHTML = html;
      makeUnitEls(els.stage.querySelector('.ls-lumi-line'), units);
    } else if (theme === 'fume') {
      // 浮名：当前行巨幅主字 + 前后行空间层次，像镜头在歌词文章里移动
      var lenF = 0;
      for (var fi = 0; fi < vis.length; fi++) lenF += Math.max(1, vis[fi].weight || 1);
      lenF = Math.max(1, lenF);
      var maxCharsF = vw >= 900 ? 18 : 8;
      var maxWF = Math.min(vw * 0.92, 1180);
      var maxFF = vw >= 900 ? 94 : 56;
      var fitF = clamp(Math.min(maxFF, maxWF / (Math.min(lenF, maxCharsF) * 1.02), vh * 0.086), 22, maxFF);
      var fp2 = lines[idx - 2] ? String(lines[idx - 2].text || '') : '';
      var fp1 = lines[idx - 1] ? String(lines[idx - 1].text || '') : '';
      var fn1 = lines[idx + 1] ? String(lines[idx + 1].text || '') : '';
      var fn2 = lines[idx + 2] ? String(lines[idx + 2].text || '') : '';
      html = '<div class="ls-fume" style="--fume-size:' + fitF.toFixed(1) + 'px">' +
        '<div class="ls-fume-ghost ls-fume-prev2">' + escHtml(fp2) + '</div>' +
        '<div class="ls-fume-ghost ls-fume-prev1">' + escHtml(fp1) + '</div>' +
        '<div class="ls-fume-hero"><div class="ls-line ls-fume-line">' + units.map(unitHtml).join('') + '</div></div>' +
        '<div class="ls-fume-ghost ls-fume-next1">' + escHtml(fn1) + '</div>' +
        '<div class="ls-fume-ghost ls-fume-next2">' + escHtml(fn2) + '</div>' +
        '</div>';
      els.stage.innerHTML = html;
      makeUnitEls(els.stage.querySelector('.ls-fume-line'), units);
    } else if (theme === 'cadenza') {
      // 心象：字散成云，当前字金圈聚焦；位置按行确定性生成，不抖动
      var base = clamp(Math.min(vw * 0.098, vh * 0.068), 22, 62);
      base *= clamp(12 / Math.max(1, vis.length), 0.66, 1.12);
      var rx = clamp(16 + vis.length * 1.6, 18, 34);
      var ry = clamp(rx * 0.78, 14, 27);
      var seed = ((idx + 5) * 131 + text.length * 17) >>> 0;
      var rnd = function () { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      var ang0 = ((idx * 47 + 13) % 360) * Math.PI / 180;
      html = '<div class="ls-cad">';
      for (var ci = 0; ci < vis.length; ci++) {
        var u = vis[ci];
        var tr = Math.sqrt((ci + 0.55) / Math.max(1, vis.length));
        var ang = ang0 + ci * 2.399963;
        var px = 50 + Math.cos(ang) * tr * rx * 1.12 + (rnd() - 0.5) * 6;
        var py = 50 + Math.sin(ang) * tr * ry * 1.12 + (rnd() - 0.5) * 6;
        px = clamp(px, 13, 87); py = clamp(py, 15, 85);
        var fsz = base * (0.72 + rnd() * 0.54);
        var rot = (rnd() * 36 - 18).toFixed(1);
        var delay = Math.round(ci * 46 + rnd() * 70);
        html += '<span class="ls-cad-item" style="left:' + px.toFixed(1) + '%;top:' + py.toFixed(1) + '%;font-size:' + fsz.toFixed(1) + 'px;--rot:' + rot + 'deg">' +
          '<span class="ls-cad-inner" style="animation-delay:' + delay + 'ms">' +
            '<span class="ls-cad-ring" aria-hidden="true"></span>' +
            '<span class="ls-u">' + escHtml(u.text) + '</span>' +
          '</span></span>';
      }
      html += '</div>';
      els.stage.innerHTML = html;
      makeUnitEls(els.stage.querySelector('.ls-cad'), units);
    } else {
      // 云阶：阶梯错落 + 刻度横线，当前行金色推进
      var maxCharsP = 4;
      var rows = chunkRows(units, maxCharsP);
      var maxLenP = 1;
      for (var ri = 0; ri < rows.length; ri++) {
        var rl = 0;
        for (var rj = 0; rj < rows[ri].length; rj++) if (!rows[ri][rj].space) rl += Math.max(1, rows[ri][rj].weight || 1);
        if (rl > maxLenP) maxLenP = rl;
      }
      var stepP = vw >= 900 ? 46 : Math.round(clamp(vw * 0.06, 16, 30));
      var maxWP = Math.min(vw * (vw >= 900 ? 0.78 : 0.86), 1080);
      var maxFP = vw >= 900 ? 92 : 52;
      var fitP = clamp(Math.min(
        maxFP,
        (maxWP - Math.max(0, rows.length - 1) * stepP) / (maxLenP * 1.04),
        vh * 0.072
      ), 19, maxFP);
      html = '<div class="ls-pat" style="--pat-size:' + fitP.toFixed(1) + 'px;--pat-step:' + stepP + 'px">';
      for (var pr = 0; pr < rows.length; pr++) {
        var rowHtml = '';
        for (var pc = 0; pc < rows[pr].length; pc++) rowHtml += unitHtml(rows[pr][pc]);
        html += '<div class="ls-pat-row" style="--i:' + pr + '">' +
          '<div class="ls-pat-inner" style="animation-delay:' + (pr * 55) + 'ms">' + rowHtml + '</div>' +
          '</div>';
      }
      html += '</div>';
      els.stage.innerHTML = html;
      var patEl = els.stage.querySelector('.ls-pat');
      makeUnitEls(patEl, units);
      view.rowEls = patEl ? Array.prototype.slice.call(patEl.querySelectorAll('.ls-pat-row')) : null;
    }
  }

  function updateUnitEls(progress) {
    if (!view.units.length || !view.unitEls.length) return;
    var res = progressToUnit(view.units, progress);
    var active = res.idx;
    var n = Math.min(view.units.length, view.unitEls.length);
    for (var i = 0; i < n; i++) {
      var node = view.unitEls[i];
      var st = view.unitState[i];
      if (!node || !st) continue;
      var cls = '';
      if (active >= 0) cls = i < active ? 'done' : (i === active ? 'active' : '');
      if (st.cls !== cls) {
        if (st.cls) node.classList.remove(st.cls);
        if (cls) node.classList.add(cls);
        st.cls = cls;
        var cad = node.closest ? node.closest('.ls-cad-item') : null;
        if (cad) cad.classList.toggle('active', cls === 'active');
      }
    }
    if (view.rowEls && view.rowEls.length && active !== view.activeRow) {
      var activeNode = view.unitEls[active] || null;
      var activeRow = -1;
      if (activeNode) {
        for (var r = 0; r < view.rowEls.length; r++) {
          if (view.rowEls[r].contains(activeNode)) { activeRow = r; break; }
        }
      }
      if (activeRow !== view.activeRow) {
        view.activeRow = activeRow;
        for (var q = 0; q < view.rowEls.length; q++) {
          view.rowEls[q].classList.toggle('active', q === activeRow);
          view.rowEls[q].classList.toggle('passed', q < activeRow);
        }
      }
    }
    view.activeUnit = active;
    view.activePartial = res.partial;
  }

  function updateLikeUI() {
    var liked = false;
    try { liked = !!(opts.isLiked && opts.isLiked()); } catch (_) {}
    if (lastUI.liked === liked) return;
    lastUI.liked = liked;
    if (els.like) {
      els.like.classList.toggle('liked', liked);
      els.like.setAttribute('aria-pressed', liked ? 'true' : 'false');
      els.like.setAttribute('aria-label', liked ? '取消喜欢' : '喜欢');
    }
  }

  // ======================================================================
  // 舞台更新循环
  // ======================================================================
  function syncStage(force) {
    if (!root) return;
    var track = getTrack();
    updateLikeUI();
    if (!track) {
      if (els.title) els.title.textContent = '随听音乐';
      if (els.artist) els.artist.textContent = '还没有播放歌曲';
      if (force || view.trackId !== '__none__') {
        view.trackId = '__none__'; view.linesRef = null; view.linesLen = 0; view.lineIdx = -2; view.theme = '';
        renderEmpty('还没有播放歌曲', false);
      }
      updateBottomBar(0, 0, '');
      return;
    }
    var lines = getLines(track);
    var t = getTime();
    var dur = getDuration();

    var title = track.title || '未知歌曲';
    var artist = track.artist || '';
    if (lastUI.title !== title) { lastUI.title = title; if (els.title) els.title.textContent = title; }
    if (lastUI.artist !== artist) { lastUI.artist = artist; if (els.artist) els.artist.textContent = artist; }

    if (!lines.length) {
      var loading = track.lyricsState === 'loading' || !track.lyricsState;
      var tip = loading ? '歌词匹配中…' : '暂无歌词 · 好好听歌';
      if (view.trackId !== track.id || view.linesRef !== lines || view.linesLen !== 0 || view.theme !== theme || force) {
        view.trackId = track.id; view.linesRef = lines; view.linesLen = 0; view.lineIdx = -2; view.theme = theme;
        renderEmpty(tip, loading);
      }
      updateBottomBar(t, dur, '');
      return;
    }

    var idx = findLineIndex(lines, t);
    if (force || view.trackId !== track.id || view.linesRef !== lines || view.linesLen !== lines.length || view.theme !== theme || view.lineIdx !== idx) {
      view.linesRef = lines;
      view.linesLen = lines.length;
      view.trackId = track.id;
      buildStageForLine(track, lines, idx, dur);
    }
    var prog = lineProgress(lines, idx, t, dur);
    updateUnitEls(prog);
    var line = lines[idx] || {};
    updateBottomBar(t, dur, line.tr || '', line.text || '');
  }

  function updateBottomBar(t, dur, tr) {
    var curTxt = fmtTime(t), durTxt = fmtTime(dur);
    if (lastUI.cur !== curTxt) { lastUI.cur = curTxt; if (els.cur) els.cur.textContent = curTxt; }
    if (lastUI.dur !== durTxt) { lastUI.dur = durTxt; if (els.dur) els.dur.textContent = durTxt; }
    var pct = dur > 0 ? (clamp(t / dur, 0, 1) * 100).toFixed(1) : '0.0';
    if (lastUI.seekPct !== pct) {
      lastUI.seekPct = pct;
      if (els.seekFill) els.seekFill.style.width = pct + '%';
      if (els.seekThumb) els.seekThumb.style.left = pct + '%';
    }
    var trText = String(tr || '').trim();
    if (lastUI.trans !== trText) {
      lastUI.trans = trText;
      if (els.trans) {
        els.trans.textContent = trText;
        els.trans.classList.toggle('show', !!trText);
      }
    }
    var playing = isPlaying();
    if (lastUI.playing !== playing) {
      lastUI.playing = playing;
      if (els.play) els.play.innerHTML = playing ? icon('pause') : icon('play');
      if (els.play) els.play.classList.toggle('playing', playing);
    }
  }

  function stageFrame(now) {
    rafId = 0;
    if (!stageOpen) return;
    if (now - lastFrameAt > 32) {
      lastFrameAt = now;
      try { syncStage(false); } catch (_) {}
      try { syncFloatingTick(now); } catch (_) {}
    }
    rafId = requestAnimationFrame(stageFrame);
  }
  function startStageLoop() {
    if (rafId) return;
    lastFrameAt = 0;
    rafId = requestAnimationFrame(stageFrame);
  }
  function stopStageLoop() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  }

  function open() {
    buildRoot();
    if (!opts || !opts.getTrack) return;
    try { opts.loadLyrics && opts.loadLyrics(); } catch (_) {}
    stageOpen = true;
    root.classList.remove('hidden');
    root.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(function () { if (root) root.classList.add('open'); });
    view.trackId = ''; view.linesRef = null; view.theme = '';
    lastUI.title = ''; lastUI.artist = ''; lastUI.trans = ''; lastUI.cur = ''; lastUI.dur = ''; lastUI.playing = null; lastUI.seekPct = ''; lastUI.liked = null;
    startStageLoop();
    syncStage(true);
    updateFloatUI();
  }
  function close() {
    if (!stageOpen) return;
    stageOpen = false;
    stopStageLoop();
    if (root) {
      root.classList.remove('open');
      root.classList.add('hidden');
      root.setAttribute('aria-hidden', 'true');
    }
    lastUI.title = ''; lastUI.artist = ''; lastUI.trans = ''; lastUI.playing = null; lastUI.seekPct = ''; lastUI.liked = null;
    ensureFloatTicker();
  }
  function toggle() { if (stageOpen) close(); else open(); }
  function isOpen() { return stageOpen; }
  function transportChanged() {
    if (stageOpen) { try { syncStage(false); } catch (_) {} }
    if (floatState.mode !== 'off') { try { syncFloatingTick(Date.now(), true); } catch (_) {} }
    ensureFloatTicker();
  }
  function refresh() {
    if (stageOpen) {
      view.linesRef = null; view.theme = '';
      syncStage(true);
    }
    syncFloatingTick(Date.now());
  }

  // ======================================================================
  // 悬浮歌词：Android 原生 / 桌面 Document PiP / 页内迷你条
  // ======================================================================
  function isFloatingOn() { return floatState.mode !== 'off'; }

  function currentPayload(includeLines) {
    var track = getTrack();
    var lines = getLines(track);
    var payload = {
      title: (track && track.title) || '随听音乐',
      artist: (track && track.artist) || '',
      t: Math.round(getTime() * 100) / 100,
      playing: isPlaying(),
      speed: getSpeed(),
      duration: Math.round((getDuration() || 0) * 100) / 100
    };
    if (includeLines) {
      var arr = [];
      for (var i = 0; i < lines.length; i++) {
        arr.push({ t: Math.round((Number(lines[i].t) || 0) * 100) / 100, text: String(lines[i].text || ''), tr: String(lines[i].tr || '') });
      }
      payload.lines = arr;
    }
    return payload;
  }

  function nativeTrackKey(track, lines) {
    if (!track) return '';
    return (track.id || '') + '|' + lines.length + '|' + (lines.length ? (lines[0].t + ':' + lines[0].text) : '') + '|' + (track.lyricsState || '');
  }
  function pushNative(includeLines, force) {
    if (!hasAndroidBridge()) return 'err';
    var key = '';
    var track = getTrack();
    var lines = getLines(track);
    if (track) key = nativeTrackKey(track, lines);
    var now = Date.now();
    var playing = isPlaying();
    if (!force && !includeLines && now - nativeLastPush < 900) return 'on';
    if (!force && !includeLines && key === nativeLastKey && now - nativeLastPush < 1800) return 'on';
    if (includeLines) nativeLastKey = key;
    nativeLastPush = now;
    var action = includeLines ? 'start' : 'update';
    var res = callNative(action, JSON.stringify(currentPayload(includeLines)));
    return res;
  }

  function startNativeFloating() {
    if (!hasAndroidBridge()) return false;
    var perm = callNative('hasPermission', '');
    if (perm !== '1') {
      showPermModal();
      return false;
    }
    var res = pushNative(true, true);
    if (res === 'ok' || res === 'on') {
      floatState.mode = 'native';
      floatState.pendingPerm = false;
      safeSet(FLOAT_KEY, '1');
      updateFloatUI();
      ensureFloatTicker();
      toast('悬浮歌词已开启 · 切到后台会在屏幕顶部显示');
      return true;
    }
    if (res === 'need_permission') { showPermModal(); return false; }
    toast('悬浮歌词开启失败，请检查悬浮窗权限');
    return false;
  }

  function stopNativeFloating() {
    if (hasAndroidBridge()) callNative('stop', '');
    if (floatState.mode === 'native') floatState.mode = 'off';
  }

  function stopFloating(silent) {
    var was = floatState.mode;
    if (was === 'native') stopNativeFloating();
    if (was === 'pip') closePiP();
    if (was === 'mini') closeMiniBar();
    floatState.mode = 'off';
    floatState.pendingPerm = false;
    safeSet(FLOAT_KEY, '0');
    updateFloatUI();
    ensureFloatTicker();
    if (!silent) toast(was === 'native' ? '已关闭悬浮歌词' : '已关闭悬浮歌词');
  }

  function toggleFloating() {
    if (isFloatingOn()) { stopFloating(); return; }
    if (hasAndroidBridge()) {
      startNativeFloating();
      return;
    }
    // 电脑 Chrome / Edge：优先系统级桌面置顶小窗
    if (canPiP()) {
      openPiP();
      return;
    }
    // iPhone / 其他浏览器：页内可拖动迷你歌词条
    openMiniBar();
  }

  function showPermModal() {
    var modal = $('ls-perm-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'ls-perm-modal';
      modal.className = 'ls-perm-modal hidden';
      modal.innerHTML =
        '<div class="ls-perm-card" role="dialog" aria-modal="true" aria-label="开启悬浮歌词权限">' +
          '<div class="ls-perm-ico">' + icon('float') + '</div>' +
          '<h3>开启「显示在其他应用上层」权限</h3>' +
          '<p>首次使用悬浮歌词需要系统授权。开启后，切到后台继续听歌时屏幕顶部会显示动态歌词，可上下拖动位置，也可以随时在设置里关闭。</p>' +
          '<div class="ls-perm-btns">' +
            '<button type="button" class="ls-perm-cancel" id="ls-perm-cancel">暂不开启</button>' +
            '<button type="button" class="ls-perm-go" id="ls-perm-go">去开启权限</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(modal);
      $('ls-perm-cancel').addEventListener('click', function () {
        modal.classList.add('hidden');
        floatState.pendingPerm = false;
        updateFloatUI();
      });
      $('ls-perm-go').addEventListener('click', function () {
        modal.classList.add('hidden');
        floatState.pendingPerm = true;
        callNative('requestPermission', '');
        toast('请在系统设置中允许「显示在其他应用上层」，返回后自动开启');
      });
      modal.addEventListener('click', function (e) { if (e.target === modal) { modal.classList.add('hidden'); floatState.pendingPerm = false; } });
    }
    modal.classList.remove('hidden');
  }

  function onResume() {
    // 从系统悬浮窗权限页返回：自动检查并继续开启
    if (floatState.pendingPerm && hasAndroidBridge()) {
      var has = callNative('hasPermission', '');
      if (has === '1') {
        floatState.pendingPerm = false;
        startNativeFloating();
      } else {
        floatState.pendingPerm = false;
        toast('还没有开启悬浮窗权限，可在设置中再次开启');
      }
    }
    syncFloatingTick(Date.now());
    updateFloatUI();
    if (stageOpen) syncStage(true);
  }

  // ---- 电脑 Document Picture-in-Picture ----
  function canPiP() {
    return !!(window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function');
  }
  async function openPiP() {
    try {
      var w = await window.documentPictureInPicture.requestWindow({ width: 460, height: 132 });
      pipWin = w;
      var doc = w.document;
      doc.head.innerHTML = '<title>随听音乐 · 悬浮歌词</title><style>' +
        'html,body{margin:0;height:100%;background:transparent;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;}' +
        'body{display:flex;align-items:center;justify-content:center;}' +
        '.pip{width:100%;height:100%;box-sizing:border-box;padding:14px 18px;border-radius:18px;background:linear-gradient(160deg,#0c1226,#070a15);color:#e9eefc;display:flex;flex-direction:column;justify-content:center;gap:5px;border:1px solid rgba(255,255,255,.09);box-shadow:inset 0 0 40px rgba(70,120,180,.12);}' +
        '.pip-line{font-family:"Songti SC","Noto Serif CJK SC","SimSun",serif;font-size:22px;font-weight:700;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:linear-gradient(90deg,#ffd166 0%,#ffd166 var(--p,0%),#e6ecf9 var(--p,0%),#e6ecf9 100%);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;}' +
        '.pip-trans{font-size:12px;color:#7fb7df;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:15px;}' +
        '.pip-meta{font-size:11px;color:rgba(255,255,255,.45);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
        '</style>';
      doc.body.innerHTML = '<div class="pip"><div class="pip-line"></div><div class="pip-trans"></div><div class="pip-meta"></div></div>';
      pipEls = { line: doc.querySelector('.pip-line'), trans: doc.querySelector('.pip-trans'), meta: doc.querySelector('.pip-meta') };
      w.addEventListener('pagehide', function () {
        if (pipWin === w) {
          pipWin = null; pipEls = null;
          if (floatState.mode === 'pip') { floatState.mode = 'off'; safeSet(FLOAT_KEY, '0'); updateFloatUI(); ensureFloatTicker(); }
        }
      });
      floatState.mode = 'pip';
      safeSet(FLOAT_KEY, '1');
      updateFloatUI();
      syncFloatingTick(Date.now(), true);
      ensureFloatTicker();
      toast('桌面悬浮歌词已开启 · 可拖动置顶窗口');
    } catch (_) {
      toast('当前浏览器不支持桌面置顶小窗，已切换为页内悬浮歌词');
      openMiniBar();
    }
  }
  function closePiP() {
    var w = pipWin;
    pipWin = null; pipEls = null;
    if (w) { try { w.close(); } catch (_) {} }
  }

  // ---- 页内迷你悬浮条（iPhone 网页 / 其他浏览器） ----
  function buildMiniBar() {
    if (miniEl) return;
    miniEl = document.createElement('div');
    miniEl.id = 'ls-mini-bar';
    miniEl.className = 'ls-mini-bar';
    miniEl.innerHTML = '<div class="ls-mini-grip" aria-hidden="true"></div><div class="ls-mini-main"><div class="ls-mini-line"></div><div class="ls-mini-trans"></div></div><button type="button" class="ls-mini-close" aria-label="关闭悬浮歌词">×</button>';
    document.body.appendChild(miniEl);
    miniEls = { line: miniEl.querySelector('.ls-mini-line'), trans: miniEl.querySelector('.ls-mini-trans') };
    var savedY = 0;
    try { savedY = Number(localStorage.getItem(MINI_Y_KEY) || 0) || 0; } catch (_) {}
    if (savedY > 0) applyMiniY(savedY);
    miniEl.querySelector('.ls-mini-close').addEventListener('click', function (e) { e.stopPropagation(); stopFloating(); });
    miniEl.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.ls-mini-close')) return;
      var rect = miniEl.getBoundingClientRect();
      miniDrag = { startY: e.clientY, top: rect.top, pointerId: e.pointerId };
      try { miniEl.setPointerCapture(e.pointerId); } catch (_) {}
      miniEl.classList.add('dragging');
      e.preventDefault();
    });
    miniEl.addEventListener('pointermove', function (e) {
      if (!miniDrag) return;
      applyMiniY(miniDrag.top + (e.clientY - miniDrag.startY));
    });
    var endDrag = function () {
      if (!miniDrag) return;
      miniDrag = null;
      miniEl.classList.remove('dragging');
      var rect = miniEl.getBoundingClientRect();
      safeSet(MINI_Y_KEY, String(Math.round(rect.top)));
    };
    miniEl.addEventListener('pointerup', endDrag);
    miniEl.addEventListener('pointercancel', endDrag);
  }
  function applyMiniY(top) {
    if (!miniEl) return;
    var maxY = Math.max(8, window.innerHeight - (miniEl.offsetHeight || 62) - 8);
    var y = clamp(Number(top) || 0, 6, maxY);
    miniEl.style.top = y + 'px';
  }
  function openMiniBar() {
    buildMiniBar();
    miniEl.classList.remove('hidden');
    floatState.mode = 'mini';
    safeSet(FLOAT_KEY, '1');
    updateFloatUI();
    syncFloatingTick(Date.now(), true);
    ensureFloatTicker();
    var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    toast(isIOS ? '已开启页内悬浮歌词 · 可上下拖动；iPhone 浏览器无法覆盖其他 App' : '已开启页内悬浮歌词 · 可上下拖动');
  }
  function closeMiniBar() {
    if (miniEl) { try { miniEl.parentNode && miniEl.parentNode.removeChild(miniEl); } catch (_) {} }
    miniEl = null; miniEls = null; miniDrag = null;
  }

  // ---- 悬浮展示刷新 ----
  function syncFloatingTick(now, force) {
    var mode = floatState.mode;
    if (mode === 'off') return;
    var wallNow = Date.now();
    if (mode === 'native') {
      if (!hasAndroidBridge()) { floatState.mode = 'off'; updateFloatUI(); return; }
      if (!force && wallNow - nativeLastPush < 800) return;
    } else {
      if (!force && wallNow - (syncFloatingTick._last || 0) < 85) return;
      syncFloatingTick._last = wallNow;
    }
    var track = getTrack();
    if (!track) return;
    var lines = getLines(track);
    var t = getTime();
    var dur = getDuration();
    var idx = findLineIndex(lines, t);
    var line = idx >= 0 ? (lines[idx] || {}) : {};
    var text = String(line.text || (track.title || '随听音乐'));
    var tr = String(line.tr || '');
    var prog = lines.length ? lineProgress(lines, idx, t, dur) : 0;

    if (mode === 'native') {
      if (!hasAndroidBridge()) { floatState.mode = 'off'; updateFloatUI(); return; }
      var key = nativeTrackKey(track, lines);
      var include = (key !== nativeLastKey);
      var res = pushNative(include, include || !!force);
      if (res === 'off' || res === 'need_permission' || res === 'err') {
        // 原生服务被关闭或权限被撤销
        floatState.mode = 'off';
        safeSet(FLOAT_KEY, '0');
        updateFloatUI();
        ensureFloatTicker();
      }
    } else if (mode === 'pip') {
      if (!pipWin || pipWin.closed) {
        pipWin = null; pipEls = null; floatState.mode = 'off'; safeSet(FLOAT_KEY, '0'); updateFloatUI(); ensureFloatTicker();
        return;
      }
      if (pipEls) {
        if (pipEls.line.textContent !== text) pipEls.line.textContent = text;
        pipEls.line.style.setProperty('--p', (prog * 100).toFixed(1) + '%');
        if (pipEls.trans.textContent !== tr) pipEls.trans.textContent = tr;
        var meta = (track.title || '') + (track.artist ? ' · ' + track.artist : '');
        if (pipEls.meta.textContent !== meta) pipEls.meta.textContent = meta;
      }
    } else if (mode === 'mini') {
      if (!miniEl || !miniEls) return;
      if (miniEls.line.textContent !== text) miniEls.line.textContent = text;
      miniEls.line.style.setProperty('--p', (prog * 100).toFixed(1) + '%');
      if (miniEls.trans.textContent !== tr) miniEls.trans.textContent = tr;
      miniEls.trans.style.display = tr ? '' : 'none';
    }
  }

  function ensureFloatTicker() {
    var need = !stageOpen && floatState.mode !== 'off';
    if (need && !floatTimer) {
      floatTimer = setInterval(function () { try { syncFloatingTick(Date.now()); } catch (_) {} }, 650);
    } else if (!need && floatTimer) {
      clearInterval(floatTimer); floatTimer = 0;
    }
  }

  function updateFloatUI() {
    var on = isFloatingOn();
    var sub = $('settings-float-lyric-sub');
    var stateEl = $('settings-float-lyric-state');
    var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var hint = '切到后台后在屏幕顶部显示动态歌词（安卓 App，可上下拖动）';
    if (!hasAndroidBridge()) {
      if (canPiP()) hint = '电脑 Chrome / Edge 可置顶显示，可拖动小窗';
      else if (isIOS) hint = '页内迷你悬浮歌词（iPhone 浏览器不支持覆盖其他 App）';
      else hint = '页内迷你悬浮歌词，可在页面上方上下拖动';
    }
    if (sub) {
      if (on) sub.textContent = floatState.mode === 'native' ? '已开启 · 切到后台屏幕顶部显示，可上下拖动' : (floatState.mode === 'pip' ? '已开启 · 桌面置顶小窗，可拖动位置' : '已开启 · 页内顶部悬浮条，可上下拖动');
      else sub.textContent = hint;
    }
    if (stateEl) {
      stateEl.textContent = on ? '已开启' : '关闭';
      stateEl.classList.toggle('on', on);
    }
    var floatSettingBtn = $('settings-float-lyric');
    if (floatSettingBtn) floatSettingBtn.classList.toggle('on', on);
    if (els.floatBtn) {
      els.floatBtn.classList.toggle('on', on);
      if (els.floatTxt) els.floatTxt.textContent = on ? '关闭悬浮' : '悬浮歌词';
    }
    var label = themeName(theme);
    if (lastUI.floatLabel !== label) lastUI.floatLabel = label;
  }

  function refreshSettingsUI() {
    syncThemeButtons();
    updateFloatUI();
  }

  // ======================================================================
  // 事件 & 初始化
  // ======================================================================
  function bindGlobalEvents() {
    document.addEventListener('keydown', function (e) {
      if (!stageOpen) return;
      if (e.key === 'Escape') { close(); }
      else if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); try { opts.playPause && opts.playPause(); } catch (_) {} }
      else if (e.key === 'ArrowLeft') { try { opts.prev && opts.prev(); } catch (_) {} }
      else if (e.key === 'ArrowRight') { try { opts.next && opts.next(); } catch (_) {} }
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) onResume();
    });
    window.addEventListener('focus', function () { onResume(); });
    var resizeTimer = 0;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (miniEl) applyMiniY(parseInt(miniEl.style.top || '0', 10));
        if (stageOpen) { view.theme = ''; view.lineIdx = -2; syncStage(true); }
      }, 140);
    });
  }

  function restoreFloating() {
    var desired = safeGet(FLOAT_KEY) === '1';
    if (!desired) return;
    if (hasAndroidBridge()) {
      if (callNative('hasPermission', '') !== '1') { safeSet(FLOAT_KEY, '0'); updateFloatUI(); return; }
      // 用户上次在悬浮窗上点了 ×：不再自动恢复
      if (callNative('status', '') === 'closed') { safeSet(FLOAT_KEY, '0'); updateFloatUI(); return; }
      // 只有已经恢复曲目时才启动；否则等用户点播放/切歌时再启动
      if (getTrack()) startNativeFloating();
      else { safeSet(FLOAT_KEY, '0'); updateFloatUI(); }
      return;
    }
    if (canPiP()) return; // 需要用户手势，不能自动打开 PiP
    openMiniBar();
  }

  function init(callbacks) {
    opts = callbacks || {};
    theme = normalizeTheme(safeGet(THEME_KEY) || 'lumi');
    buildRoot();
    syncThemeButtons();
    bindGlobalEvents();
    updateFloatUI();
    setTimeout(restoreFloating, 900);
  }

  window.SuiTingLyricStage = {
    init: init,
    open: open,
    close: close,
    toggle: toggle,
    refresh: refresh,
    transportChanged: transportChanged,
    isOpen: isOpen,
    onResume: onResume,
    toggleFloating: toggleFloating,
    setFloating: function (on) { if (on) { if (!isFloatingOn()) toggleFloating(); } else if (isFloatingOn()) stopFloating(); },
    isFloatingOn: isFloatingOn,
    getTheme: function () { return theme; },
    setTheme: setTheme,
    refreshSettingsUI: refreshSettingsUI,
    backupUserData: callNativeBackup
  };
})();