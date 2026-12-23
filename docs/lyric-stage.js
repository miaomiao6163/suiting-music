/* ==========================================================================
   随听音乐 V1.1.7 · Folia 风格全屏歌词舞台 + 悬浮动态歌词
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
  // 歌词单元拆分（中文单字 / 英文整词）
  // ======================================================================
  function splitUnits(text) {
    var s = String(text || '');
    var chars = Array.from ? Array.from(s) : s.split('');
    var out = [];
    var buf = '';
    var isLatin = function (ch) { return /[A-Za-z0-9]/.test(ch); };
    var flush = function () {
      if (buf) { out.push({ text: buf, space: false, weight: buf.length }); buf = ''; }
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

  function findLineIndex(lines, t) {
    if (!lines || !lines.length) return -1;
    var lo = 0, hi = lines.length - 1, res = -1;
    var target = t + 0.12;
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

  function progressToUnit(units, progress) {
    var total = 0, i;
    for (i = 0; i < units.length; i++) total += units[i].weight;
    if (!total) return { idx: -1, partial: 0 };
    var x = clamp(progress, 0, 1) * total;
    var cum = 0;
    for (i = 0; i < units.length; i++) {
      var w = units[i].weight;
      if (w <= 0) continue;
      if (x < cum + w || i === units.length - 1) {
        return { idx: i, partial: clamp((x - cum) / w, 0, 1) };
      }
      cum += w;
    }
    return { idx: -1, partial: 0 };
  }

  // ======================================================================
  // 根节点（全屏歌词舞台）
  // ======================================================================
  function icon(name) {
    if (name === 'back') return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    if (name === 'play') return '<svg viewBox="0 0 24 24" width="25" height="25" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>';
    if (name === 'pause') return '<svg viewBox="0 0 24 24" width="25" height="25" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>';
    if (name === 'prev') return '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M18.5 5.5v13L9 12l9.5-6.5ZM7 5.5h2.2v13H7v-13Z"/></svg>';
    if (name === 'next') return '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M5.5 5.5v13L15 12 5.5 5.5ZM14.8 5.5H17v13h-2.2v-13Z"/></svg>';
    if (name === 'float') return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="7" width="17" height="10" rx="2.6"/><path d="M7 11.5h6M7 14h4"/></svg>';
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
        '<div class="ls-progress">' +
          '<span class="ls-time" id="ls-cur">00:00</span>' +
          '<div class="ls-seek" id="ls-seek" role="slider" aria-label="播放进度"><div class="ls-seek-track"><div class="ls-seek-fill" id="ls-seek-fill"></div></div><div class="ls-seek-thumb" id="ls-seek-thumb"></div></div>' +
          '<span class="ls-time" id="ls-dur">00:00</span>' +
        '</div>' +
        '<div class="ls-controls">' +
          '<button type="button" class="ls-ctl" id="ls-prev" aria-label="上一首">' + icon('prev') + '</button>' +
          '<button type="button" class="ls-ctl ls-play" id="ls-play" aria-label="播放或暂停">' + icon('play') + '</button>' +
          '<button type="button" class="ls-ctl" id="ls-next" aria-label="下一首">' + icon('next') + '</button>' +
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
    els.floatBtn = $('ls-float-btn');
    els.floatTxt = $('ls-float-txt');
    els.themes = $('ls-themes');
    els.shapes = $('ls-shapes');

    // 主题切换按钮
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
    $('ls-play').addEventListener('click', function () { try { opts.playPause && opts.playPause(); } catch (_) {} setTimeout(syncStage, 60); });
    $('ls-prev').addEventListener('click', function () { try { opts.prev && opts.prev(); } catch (_) {} });
    $('ls-next').addEventListener('click', function () { try { opts.next && opts.next(); } catch (_) {} });
    els.floatBtn.addEventListener('click', toggleFloating);
    bindSeek(els.seek);
    buildShapes();
    syncThemeButtons();
  }

  function buildShapes() {
    if (!els.shapes) return;
    var spans = [];
    var shapeCls = ['ls-sh-circle', 'ls-sh-tri', 'ls-sh-plus', 'ls-sh-star', 'ls-sh-square', 'ls-sh-ring', 'ls-sh-tri', 'ls-sh-plus', 'ls-sh-circle', 'ls-sh-ring', 'ls-sh-star'];
    var seed = 7;
    var rnd = function () { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (var i = 0; i < shapeCls.length; i++) {
      var cls = shapeCls[(i + theme.length) % shapeCls.length];
      var x = Math.round(4 + rnd() * 92), y = Math.round(8 + rnd() * 80);
      var sz = Math.round(18 + rnd() * 80);
      var rot = Math.round(-35 + rnd() * 70);
      spans.push('<i class="ls-sh ' + cls + '" style="left:' + x + '%;top:' + y + '%;width:' + sz + 'px;height:' + sz + 'px;transform:rotate(' + rot + 'deg);opacity:' + (0.16 + rnd() * 0.26).toFixed(2) + '"></i>');
    }
    els.shapes.innerHTML = spans.join('');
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
      syncStage();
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
    buildShapes();
    view.theme = '';
    view.lineIdx = -2;
    if (stageOpen) syncStage(true);
    updateFloatUI();
  }

  // ======================================================================
  // 舞台主题渲染
  // ======================================================================
  function unitHtml(u) {
    if (u.space) return ' ';
    return '<span class="ls-u">' + escHtml(u.text) + '</span>';
  }
  function makeUnitEls(container, units) {
    view.units = units;
    view.unitEls = [];
    view.unitState = [];
    view.activeUnit = -2;
    view.activePartial = -1;
    if (!container) return;
    var nodes = container.querySelectorAll('.ls-u');
    for (var i = 0; i < nodes.length; i++) {
      view.unitEls.push(nodes[i]);
      view.unitState.push({ p: -1, cls: '' });
    }
  }

  function renderEmpty(text, spinner) {
    view.units = [];
    view.unitEls = [];
    view.unitState = [];
    els.stage.innerHTML = '<div class="ls-empty">' + (spinner ? '<span class="ls-spin"></span>' : '') + '<span>' + escHtml(text) + '</span></div>';
  }

  function buildStageForLine(track, lines, idx, dur) {
    view.theme = theme;
    view.lineIdx = idx;
    view.trackId = (track && track.id) || '';
    var line = lines[idx] || {};
    var prev = lines[idx - 1] || null;
    var next = lines[idx + 1] || null;
    var text = String(line.text || '');
    if (!text) { renderEmpty('♪', false); return; }
    var units = splitUnits(text);
    els.stage.setAttribute('data-theme', theme);
    var html = '';

    if (theme === 'lumi') {
      var prevText = prev ? String(prev.text || '') : '';
      var nextText = next ? String(next.text || '') : '';
      html += '<div class="ls-lumi-wrap">';
      html += '<div class="ls-lumi-ghost ls-lumi-prev">' + escHtml(prevText) + '</div>';
      html += '<div class="ls-line ls-lumi-line">' + units.map(unitHtml).join('') + '</div>';
      html += '<div class="ls-lumi-ghost ls-lumi-next">' + escHtml(nextText) + '</div>';
      html += '</div>';
      els.stage.innerHTML = html;
      makeUnitEls(els.stage.querySelector('.ls-lumi-line'), units);
    } else if (theme === 'fume') {
      var fprev = prev ? String(prev.text || '') : '';
      var fnext = next ? String(next.text || '') : '';
      var rawLen = text.replace(/\s+/g, '').length || 1;
      var vw = Math.max(320, window.innerWidth || 390);
      var fit = Math.min(vw * 0.088, (vw * 0.94) / (rawLen * 0.93));
      fit = clamp(fit, 24, 112);
      html += '<div class="ls-fume-wrap">';
      html += '<div class="ls-fume-ghost ls-fume-prev">' + escHtml(fprev) + '</div>';
      html += '<div class="ls-line ls-fume-line" style="--fume-size:' + fit.toFixed(1) + 'px">' + units.map(unitHtml).join('') + '</div>';
      html += '<div class="ls-fume-ghost ls-fume-next">' + escHtml(fnext) + '</div>';
      html += '</div>';
      els.stage.innerHTML = html;
      makeUnitEls(els.stage.querySelector('.ls-fume-line'), units);
    } else if (theme === 'cadenza') {
      var nonSpace = [];
      for (var i = 0; i < units.length; i++) if (!units[i].space) nonSpace.push(units[i]);
      var vmin = Math.min(window.innerWidth || 390, window.innerHeight || 800);
      var baseFont = clamp(vmin * 0.072, 20, 54);
      var seed = (idx + 3) * 131 + text.length * 17;
      var rnd = function () { seed = (seed * 16807) % 2147483647; return (seed & 2147483647) / 2147483647; };
      html += '<div class="ls-cad-wrap">';
      var m = 0;
      for (var j = 0; j < units.length; j++) {
        var u = units[j];
        if (u.space) { html += '<span class="ls-cad-space"> </span>'; continue; }
        var rx = 34 + (m / Math.max(1, nonSpace.length - 1)) * 0;
        var ang = -150 + (m / Math.max(1, nonSpace.length - 1)) * 300 + (rnd() - 0.5) * 42;
        var rad = 26 + rnd() * 16;
        var px = 50 + Math.cos(ang * Math.PI / 180) * (rad * 1.25);
        var py = 50 + Math.sin(ang * Math.PI / 180) * (rad * 0.75) + (rnd() - 0.5) * 12;
        px = clamp(px, 10, 90); py = clamp(py, 12, 86);
        var fsz = baseFont * (0.72 + rnd() * 0.5);
        var rot = (rnd() * 2 - 1) * 20;
        var delay = (m * 28) + 'ms';
        html += '<span class="ls-cad-item" style="left:' + px.toFixed(1) + '%;top:' + py.toFixed(1) + '%;font-size:' + fsz.toFixed(1) + 'px;transform:translate(-50%,-50%) rotate(' + rot.toFixed(1) + 'deg);animation-delay:' + delay + '">' +
          '<span class="ls-cad-ring"></span><span class="ls-u">' + escHtml(u.text) + '</span></span>';
        m++;
      }
      html += '</div>';
      els.stage.innerHTML = html;
      makeUnitEls(els.stage.querySelector('.ls-cad-wrap'), units);
    } else {
      // partita 云阶
      var vw2 = window.innerWidth || 390;
      var perRow = vw2 >= 900 ? 7 : (vw2 >= 600 ? 6 : 4);
      var rows = [];
      var curRow = [];
      var curLen = 0;
      for (var k = 0; k < units.length; k++) {
        var uk = units[k];
        if (uk.space) {
          if (curRow.length) { curRow.push(uk); curLen++; }
          continue;
        }
        var wLen = Math.max(1, uk.text.length);
        if (curRow.length && curLen + wLen > perRow) {
          rows.push(curRow); curRow = []; curLen = 0;
        }
        curRow.push(uk); curLen += wLen;
      }
      if (curRow.length) rows.push(curRow);
      var vmin2 = Math.min(window.innerWidth || 390, window.innerHeight || 800);
      var base2 = clamp(vmin2 * 0.082, 22, 68);
      var rowStep = vw2 >= 900 ? 5.5 : 4.2;
      html += '<div class="ls-pat-wrap" style="--pat-size:' + base2.toFixed(1) + 'px">';
      for (var r = 0; r < rows.length; r++) {
        html += '<div class="ls-pat-row" style="margin-left:' + (r * rowStep).toFixed(1) + 'vw;animation-delay:' + (r * 45) + 'ms">';
        var rowHtml = '';
        for (var c = 0; c < rows[r].length; c++) {
          var uc = rows[r][c];
          rowHtml += uc.space ? ' ' : ('<span class="ls-u">' + escHtml(uc.text) + '</span>');
        }
        html += rowHtml + '<span class="ls-pat-bar" aria-hidden="true"></span></div>';
      }
      html += '</div>';
      els.stage.innerHTML = html;
      makeUnitEls(els.stage.querySelector('.ls-pat-wrap'), units);
    }
  }

  function updateUnitEls(progress) {
    if (!view.units.length || !view.unitEls.length) return;
    var res = progressToUnit(view.units, progress);
    var active = res.idx, partial = res.partial;
    for (var i = 0; i < view.unitEls.length; i++) {
      var node = view.unitEls[i];
      var u = view.units[i];
      if (!node || !u || u.space) continue;
      var st = view.unitState[i];
      var p = 0, cls = '';
      if (i < active) { p = 1; cls = 'done'; }
      else if (i === active) { p = partial; cls = 'active'; }
      if (st.p !== p) {
        st.p = p;
        node.style.setProperty('--u-p', (p * 100).toFixed(1) + '%');
      }
      if (st.cls !== cls) {
        if (st.cls) node.classList.remove(st.cls);
        if (cls) node.classList.add(cls);
        st.cls = cls;
        var par = node.parentElement;
        if (par && par.classList && par.classList.contains('ls-cad-item')) par.classList.toggle('active', cls === 'active');
      }
    }
    view.activeUnit = active;
    view.activePartial = partial;
  }

  // ======================================================================
  // 舞台更新循环
  // ======================================================================
  function syncStage(force) {
    if (!root) return;
    var track = getTrack();
    if (!track) {
      if (els.title) els.title.textContent = '随听音乐';
      if (els.artist) els.artist.textContent = '还没有播放歌曲';
      if (force || view.trackId !== '__none__') {
        view.trackId = '__none__'; view.linesRef = null; view.linesLen = 0; view.lineIdx = -2; view.theme = '';
        renderEmpty('还没有播放歌曲', false);
      }
      return;
    }
    var lines = getLines(track);
    var t = getTime();
    var dur = getDuration();

    // 元信息（仅在变化时写 DOM）
    var title = track.title || '未知歌曲';
    var artist = track.artist || '';
    if (lastUI.title !== title) { lastUI.title = title; if (els.title) els.title.textContent = title; }
    if (lastUI.artist !== artist) { lastUI.artist = artist; if (els.artist) els.artist.textContent = artist; }

    // 歌词加载中 / 无歌词
    if (!lines.length) {
      var loading = track.lyricsState === 'loading' || !track.lyricsState;
      var tip = loading ? '歌词匹配中…' : '暂无歌词 · 好好听歌';
      if (view.trackId !== track.id || view.linesRef !== lines || view.linesLen !== 0 || force) {
        view.trackId = track.id; view.linesRef = lines; view.linesLen = 0; view.lineIdx = -2; view.theme = '';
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

  function updateBottomBar(t, dur, tr, curLine) {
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
    if (now - lastFrameAt > 24) {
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
    lastUI.title = ''; lastUI.artist = ''; lastUI.trans = ''; lastUI.cur = ''; lastUI.dur = ''; lastUI.playing = null; lastUI.seekPct = '';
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
    lastUI.title = ''; lastUI.artist = ''; lastUI.trans = ''; lastUI.playing = null; lastUI.seekPct = '';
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