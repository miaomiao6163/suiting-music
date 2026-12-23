/* ==========================================================================
   随听音乐 V1.4.0 · Folia 风格全屏歌词舞台
   - 流光 / 浮名 / 心象 / 云阶 四款主题
   - 对齐 Folia 排版规则：词级字号差异 + 错落高低；银白已唱 / 金色当前词 / 单字白热高亮
   - 手机 / iPhone 网页 / 电脑浏览器统一响应式
   - 网页版不提供悬浮歌词；安卓 App 通过播放页右上角评论下方的独立入口开启原生悬浮窗
   - 性能：仅动画单字，背景与已唱字零常驻动画；定时器 90ms 仅切换变化的状态类，无 60fps 重绘循环
   ========================================================================== */
(function () {
  'use strict';

  var THEME_KEY = 'suiting_lyric_theme_v1';
  var COLOR_KEY = 'suiting_lyric_stage_color_v1';
  var COLOR_PRESETS = [
    { name: '暖金', value: '#ffd166' },
    { name: '樱粉', value: '#ff9ecb' },
    { name: '雾紫', value: '#c4a8ff' },
    { name: '天蓝', value: '#8fd3ff' },
    { name: '薄荷', value: '#8ce8cf' },
    { name: '珊瑚', value: '#ff9a8a' }
  ];
  var FLOAT_KEY = 'suiting_float_lyric_v1';
  var BG_KEY = 'suiting_lyric_stage_bg_v1';
  var BG_MODES = [
    { id: 'geometric', name: '几何', desc: '圆形三角几何' },
    { id: 'sora', name: '星空', desc: '星点与星座' },
    { id: 'latent', name: '隐现', desc: '流体渐变与点阵' },
    { id: 'monet', name: '莫奈', desc: '封面斜切双色' },
    { id: 'nomand', name: '漫游', desc: '像素抖动封面' },
    { id: 'still', name: '极简', desc: '纯色沉浸' }
  ];
  var THEMES = [
    { id: 'lumi', name: '流光', desc: '单行居中 · 逐字点亮' },
    { id: 'fume', name: '浮名', desc: '大字浮层 · 金色高亮' },
    { id: 'cadenza', name: '心象', desc: '字散成云 · 自然错落' },
    { id: 'partita', name: '云阶', desc: '阶梯错落 · 逐词推进' }
  ];

  var opts = {};
  var root = null;
  var els = {};
  var stageOpen = false;
  var theme = 'lumi';
  var customColor = '';
  var bgMode = 'latent';
  var bgRenderedKey = '';
  var stageTimer = 0;
  var floatTimer = 0;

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
    activeWord: -2,
    lineStart: 0,
    lineDur: 4
  };

  var lastUI = { title: '', artist: '', cur: '', dur: '', trans: '', next: '', playing: null, floatLabel: '', theme: '', seekPct: '' };

  var floatState = {
    mode: 'off', // off | native（仅安卓 App 原生悬浮）
    pendingPerm: false
  };
  var nativeLastPush = 0;
  var nativeLastKey = '';
  var queue = [];

  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function normHex(v) {
    var s = String(v || '').trim();
    if (/^#?[0-9a-fA-F]{6}$/.test(s)) return '#' + s.replace('#', '').toLowerCase();
    return '';
  }
  function hexToRgb(hex) {
    var h = normHex(hex) || '#ffd166';
    return { r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) };
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    var h = 0, s = 0, l = (mx + mn) / 2;
    if (d) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: h, s: s * 100, l: l * 100 };
  }
  function hexToHsl(hex) { var c = hexToRgb(hex); return rgbToHsl(c.r, c.g, c.b); }
  function mixHex(a, b, t) {
    var ca = hexToRgb(a), cb = hexToRgb(b);
    t = clamp(Number(t) || 0, 0, 1);
    var r = Math.round(ca.r + (cb.r - ca.r) * t);
    var g = Math.round(ca.g + (cb.g - ca.g) * t);
    var bl = Math.round(ca.b + (cb.b - ca.b) * t);
    var to = function (n) { return ('0' + n.toString(16)).slice(-2); };
    return '#' + to(r) + to(g) + to(bl);
  }
  function rgbaStr(hex, a) { var c = hexToRgb(hex); return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')'; }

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
  function normalizeBg(id) {
    for (var i = 0; i < BG_MODES.length; i++) if (BG_MODES[i].id === id) return id;
    return 'latent';
  }
  function bgName(id) {
    for (var i = 0; i < BG_MODES.length; i++) if (BG_MODES[i].id === id) return BG_MODES[i].name;
    return '隐现';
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
    if (name === 'bg') return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.6"/><circle cx="8.4" cy="10" r="1.4"/><path d="m4.5 17 5-4.8 3.4 3.2 2.8-2.6 4 3.8"/></svg>';
    if (name === 'float') return '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="5.8" width="17.6" height="12.4" rx="3.2"/><path d="M6.8 10.6h6.8M6.8 14h5"/><path d="M17.4 10.2h1.2"/></svg>';
    if (name === 'heart') return '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.4 4.9 13.7A5 5 0 0 1 12 6.8a5 5 0 0 1 7.1 6.9L12 20.4Z"/></svg>';
    return '';
  }

  // ======================================================================
  // 全屏歌词背景（对照 Folia 背景类型：几何 / 星空 / 隐现 / 莫奈 / 漫游 / 极简）
  // 全部为静态图层：无持续动画、无动画模糊，切换时只重建一次 DOM
  // ======================================================================
  function seededRandom(seed) {
    var x = seed >>> 0;
    return function () {
      x ^= x << 13; x >>>= 0;
      x ^= x >>> 17;
      x ^= x << 5; x >>>= 0;
      return x / 4294967296;
    };
  }
  function buildStarfieldSvg() {
    var rnd = seededRandom(20261223);
    var out = '<svg class="ls-sora-svg" viewBox="0 0 1200 1200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">';
    out += '<defs>' +
      '<radialGradient id="lsNebA" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#3b79c9" stop-opacity=".34"/><stop offset="55%" stop-color="#254b88" stop-opacity=".14"/><stop offset="100%" stop-color="#0a1830" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="lsNebB" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#7a67c9" stop-opacity=".28"/><stop offset="58%" stop-color="#3d367a" stop-opacity=".10"/><stop offset="100%" stop-color="#0a1830" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="lsNebC" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#3e9ca8" stop-opacity=".20"/><stop offset="60%" stop-color="#1c4d60" stop-opacity=".07"/><stop offset="100%" stop-color="#0a1830" stop-opacity="0"/></radialGradient>' +
      '</defs>';
    out += '<ellipse cx="760" cy="310" rx="470" ry="330" fill="url(#lsNebA)"/>' +
      '<ellipse cx="250" cy="740" rx="430" ry="360" fill="url(#lsNebB)"/>' +
      '<ellipse cx="980" cy="920" rx="360" ry="270" fill="url(#lsNebC)"/>';
    // 稀疏星座连线
    var constA = [[230,250],[330,205],[430,260],[520,210],[610,285],[480,355],[350,340]];
    var path = constA.map(function (p, i) { return (i ? 'L' : 'M') + p[0] + ' ' + p[1]; }).join(' ');
    out += '<path d="' + path + '" fill="none" stroke="rgba(190,214,255,.26)" stroke-width="1.1"/>';
    out += '<path d="M740 640 L835 590 L920 655 L880 760 L780 735 Z" fill="none" stroke="rgba(190,214,255,.18)" stroke-width="1"/>';
    // 星点
    var colors = ['#ffffff', '#dfe9ff', '#cfe0ff', '#ffe9bd', '#b8d4ff'];
    for (var i = 0; i < 96; i++) {
      var x = rnd() * 1200, y = rnd() * 1200;
      var r = 0.7 + rnd() * rnd() * 2.2;
      var op = 0.22 + rnd() * 0.68;
      var col = colors[Math.floor(rnd() * colors.length)];
      if (r > 1.8) {
        out += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (r * 3.6).toFixed(1) + '" fill="' + col + '" opacity="' + (op * 0.14).toFixed(2) + '"/>';
      }
      out += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(2) + '" fill="' + col + '" opacity="' + op.toFixed(2) + '"/>';
    }
    // 星座节点
    for (var j = 0; j < constA.length; j++) {
      out += '<circle cx="' + constA[j][0] + '" cy="' + constA[j][1] + '" r="2.4" fill="#fff5da" opacity=".82"/>';
    }
    out += '<path d="M925 180 L1000 230" stroke="rgba(220,234,255,.34)" stroke-width="1.4" stroke-linecap="round"/>';
    out += '</svg>';
    return out;
  }

  function fallbackPixelBlocks(ctx, w, h) {
    ctx.fillStyle = '#081426';
    ctx.fillRect(0, 0, w, h);
    var rnd = seededRandom(77123);
    var cols = ['#10243f', '#173253', '#21456c', '#3a4a78', '#5d5078', '#24425a', '#7d5c70', '#0d1d35'];
    var cell = 4;
    for (var y = 0; y < h; y += cell) {
      for (var x = 0; x < w; x += cell) {
        if (rnd() > 0.42) continue;
        ctx.fillStyle = cols[Math.floor(rnd() * cols.length)];
        ctx.globalAlpha = 0.55 + rnd() * 0.4;
        ctx.fillRect(x, y, cell, cell);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawNomandCanvas(canvas, url) {
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    var w = canvas.width, h = canvas.height;
    fallbackPixelBlocks(ctx, w, h);
    if (!url) return;
    var img = new Image();
    img.decoding = 'async';
    img.onload = function () {
      try {
        ctx.fillStyle = '#081426';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        try {
          var data = ctx.getImageData(0, 0, w, h);
          var p = data.data;
          for (var i = 0; i < p.length; i += 4) {
            p[i] = Math.round(p[i] / 64) * 64;
            p[i + 1] = Math.round(p[i + 1] / 64) * 64;
            p[i + 2] = Math.round(p[i + 2] / 64) * 64;
          }
          ctx.putImageData(data, 0, 0);
        } catch (_) {}
      } catch (_) { fallbackPixelBlocks(ctx, w, h); }
    };
    img.onerror = function () { fallbackPixelBlocks(ctx, w, h); };
    img.src = url;
  }

  function syncBackground(track) {
    if (!root) return;
    root.setAttribute('data-bg', bgMode);
    var scene = els.bgScene;
    if (!scene) return;
    var cover = track && track.coverUrl ? String(track.coverUrl) : '';
    var fallback = 'bg/red.jpg';
    var key = bgMode + '|' + (track && track.id ? track.id : '') + '|' + cover;
    if (bgRenderedKey === key) return;
    bgRenderedKey = key;
    if (bgMode === 'geometric' || bgMode === 'still') {
      scene.innerHTML = '';
      return;
    }
    if (bgMode === 'sora') {
      scene.innerHTML = buildStarfieldSvg();
      return;
    }
    if (bgMode === 'latent') {
      scene.innerHTML = '<div class="ls-latent-mesh"></div><div class="ls-latent-dots"></div><div class="ls-latent-ribbon r1"></div><div class="ls-latent-ribbon r2"></div>';
      return;
    }
    if (bgMode === 'monet') {
      var murl = cover || fallback;
      scene.innerHTML = '<img class="ls-bg-photo" src="' + escHtml(murl) + '" alt="" decoding="async" onerror="this.onerror=null;this.src=\'' + fallback + '\'"><div class="ls-monet-wash"></div><div class="ls-monet-split"></div>';
      return;
    }
    if (bgMode === 'nomand') {
      scene.innerHTML = '<canvas class="ls-bg-pixel" width="64" height="38" aria-hidden="true"></canvas><div class="ls-nomand-dots"></div><div class="ls-nomand-shade"></div>';
      drawNomandCanvas(scene.querySelector('.ls-bg-pixel'), cover || fallback);
      return;
    }
  }

  function toggleBgPanel(show) {
    if (!els.bgPop) return;
    var hidden = els.bgPop.classList.contains('hidden');
    var open = typeof show === 'boolean' ? show : hidden;
    els.bgPop.classList.toggle('hidden', !open);
    if (els.bgBtn) {
      els.bgBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      els.bgBtn.classList.toggle('open', open);
    }
  }
  function updateBgUI() {
    if (els.bgBtn) {
      els.bgBtn.setAttribute('aria-label', '切换全屏歌词背景，当前：' + bgName(bgMode));
      els.bgBtn.setAttribute('title', '背景：' + bgName(bgMode));
    }
    if (!els.bgPop) return;
    var cards = els.bgPop.querySelectorAll('[data-ls-bg]');
    for (var i = 0; i < cards.length; i++) {
      cards[i].classList.toggle('active', cards[i].getAttribute('data-ls-bg') === bgMode);
    }
  }
  function setBackground(id) {
    var next = normalizeBg(id);
    bgMode = next;
    safeSet(BG_KEY, bgMode);
    bgRenderedKey = '';
    if (root) root.setAttribute('data-bg', bgMode);
    updateBgUI();
    syncBackground(getTrack());
    toggleBgPanel(false);
  }

  function buildRoot() {
    if (root) return;
    root = document.createElement('div');
    root.id = 'lyric-stage';
    root.className = 'lyric-stage hidden';
    root.setAttribute('data-bg', bgMode);
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML =
      '<div class="ls-bg" aria-hidden="true">' +
        '<div class="ls-glow ls-glow-a"></div><div class="ls-glow ls-glow-b"></div>' +
        '<div class="ls-bg-scene" id="ls-bg-scene"></div>' +
        '<div class="ls-shapes" id="ls-shapes"></div>' +
        '<div class="ls-vignette"></div>' +
      '</div>' +
      '<header class="ls-top">' +
        '<button type="button" class="ls-round-btn" id="ls-back" aria-label="退出全屏歌词">' + icon('back') + '</button>' +
        '<div class="ls-track-meta"><b id="ls-title">随听音乐</b><span id="ls-artist"></span></div>' +
        '<span class="ls-top-spacer" aria-hidden="true"></span>' +
      '</header>' +
      '<div class="ls-themes" id="ls-themes" role="tablist" aria-label="歌词动画样式"></div>' +
      '<div class="ls-color-pop hidden" id="ls-color-pop" role="dialog" aria-label="自定义字体颜色">' +
        '<div class="ls-color-title">字体颜色</div>' +
        '<div class="ls-color-presets" id="ls-color-presets">' +
          COLOR_PRESETS.map(function (p) { return '<button type="button" class="ls-color-swatch" data-ls-color="' + p.value + '" aria-label="' + p.name + '" title="' + p.name + '" style="--sw:' + p.value + '"></button>'; }).join('') +
        '</div>' +
        '<div class="ls-color-row">' +
          '<label class="ls-color-custom"><input type="color" id="ls-color-input" aria-label="自定义颜色" /><span class="ls-color-pick-dot">+</span><em>自定义颜色</em></label>' +
          '<button type="button" class="ls-color-reset" id="ls-color-reset">跟随主题</button>' +
        '</div>' +
      '</div>' +
      '<div class="ls-bg-pop hidden" id="ls-bg-pop" role="dialog" aria-label="全屏歌词背景">' +
        '<div class="ls-bg-title">全屏歌词背景</div>' +
        '<div class="ls-bg-grid">' +
          BG_MODES.map(function (b) {
            return '<button type="button" class="ls-bg-card" data-ls-bg="' + b.id + '" aria-label="' + b.name + '">' +
              '<span class="ls-bg-thumb t-' + b.id + '"><span class="ls-bg-check" aria-hidden="true">✓</span></span>' +
              '<span class="ls-bg-name">' + b.name + '</span>' +
            '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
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
    els.bgScene = $('ls-bg-scene');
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
    els.themes = $('ls-themes');
    els.shapes = $('ls-shapes');
    els.bgBtn = $('ls-bg-btn');
    els.bgPop = $('ls-bg-pop');
    els.colorBtn = $('ls-color-btn');
    els.colorPop = $('ls-color-pop');
    els.colorInput = $('ls-color-input');
    els.colorReset = $('ls-color-reset');

    var html = '';
    for (var i = 0; i < THEMES.length; i++) {
      html += '<button type="button" class="ls-theme-pill" data-ls-theme="' + THEMES[i].id + '" role="tab">' + THEMES[i].name + '</button>';
    }
    html += '<button type="button" class="ls-bg-btn" id="ls-bg-btn" aria-label="切换全屏歌词背景" aria-expanded="false" aria-controls="ls-bg-pop">' + icon('bg') + '<span>背景</span></button>';
    html += '<button type="button" class="ls-color-btn" id="ls-color-btn" aria-label="自定义字体颜色" aria-expanded="false" aria-controls="ls-color-pop"><span class="ls-color-dot" aria-hidden="true"></span></button>';
    els.themes.innerHTML = html;
    els.bgBtn = $('ls-bg-btn');
    els.bgPop = $('ls-bg-pop');
    els.colorBtn = $('ls-color-btn');
    els.colorPop = $('ls-color-pop');
    els.colorInput = $('ls-color-input');
    els.colorReset = $('ls-color-reset');
    els.themes.addEventListener('click', function (e) {
      var bgBtn = e.target.closest('#ls-bg-btn');
      if (bgBtn) {
        e.stopPropagation();
        toggleColorPanel(false);
        toggleBgPanel();
        return;
      }
      var cb = e.target.closest('#ls-color-btn');
      if (cb) {
        e.stopPropagation();
        toggleBgPanel(false);
        toggleColorPanel();
        return;
      }
      var b = e.target.closest('[data-ls-theme]');
      if (!b) return;
      toggleColorPanel(false);
      toggleBgPanel(false);
      setTheme(b.getAttribute('data-ls-theme'));
    });
    els.bgPop.addEventListener('click', function (e) {
      e.stopPropagation();
      var card = e.target.closest('[data-ls-bg]');
      if (!card) return;
      setBackground(card.getAttribute('data-ls-bg'));
    });
    els.colorPop.addEventListener('click', function (e) {
      e.stopPropagation();
      var sw = e.target.closest('[data-ls-color]');
      if (sw) {
        setCustomColor(sw.getAttribute('data-ls-color'));
        toggleColorPanel(false);
        return;
      }
      if (e.target.closest('#ls-color-reset')) {
        setCustomColor('');
        toggleColorPanel(false);
      }
    });
    els.colorPop.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'ls-color-input') {
        var v = normHex(e.target.value);
        if (v) { customColor = v; safeSet(COLOR_KEY, customColor); applyAccentVars(); }
      }
    });
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (els.colorPop && !els.colorPop.classList.contains('hidden') && !t.closest('#ls-color-pop') && !t.closest('#ls-color-btn')) toggleColorPanel(false);
      if (els.bgPop && !els.bgPop.classList.contains('hidden') && !t.closest('#ls-bg-pop') && !t.closest('#ls-bg-btn')) toggleBgPanel(false);
    });
    $('ls-back').addEventListener('click', close);
    $('ls-play').addEventListener('click', function () { try { opts.playPause && opts.playPause(); } catch (_) {} setTimeout(function () { syncStage(false); }, 60); });
    $('ls-prev').addEventListener('click', function () { try { opts.prev && opts.prev(); } catch (_) {} });
    $('ls-next').addEventListener('click', function () { try { opts.next && opts.next(); } catch (_) {} });
    if (els.like) els.like.addEventListener('click', function () {
      try { opts.toggleLike && opts.toggleLike(); } catch (_) {}
      setTimeout(function () { try { syncStage(false); } catch (_) {} }, 40);
    });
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
      out.push('<svg class="ls-sh" viewBox="0 0 100 100" aria-hidden="true" style="left:' + d.x + '%;top:' + d.y + '%;color:' + d.c + ';opacity:' + d.o + ';--shs:' + d.s + ';--rot:' + d.rot + 'deg">' + shapeSvg(d.k, d.outline) + '</svg>');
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

  function defaultAccentForTheme(id) {
    return id === 'cadenza' ? '#ff9ecb' : '#ffd166';
  }
  function currentAccentBase() {
    return customColor || defaultAccentForTheme(theme);
  }
  function cadenzaPalette() {
    var hsl = hexToHsl(currentAccentBase());
    var offsets = [-24, -8, 8, 24, -40, 40, -14, 16, 0, 32];
    var sat = clamp(hsl.s * 0.58 + 14, 46, 68);
    var out = [];
    for (var i = 0; i < offsets.length; i++) {
      var h = ((hsl.h + offsets[i]) % 360 + 360) % 360;
      out.push({
        c: 'hsl(' + h.toFixed(1) + ' ' + sat.toFixed(1) + '% 82%)',
        g: 'hsla(' + h.toFixed(1) + ', ' + Math.min(88, sat + 14).toFixed(1) + '%, 75%, .68)',
        g2: 'hsla(' + h.toFixed(1) + ', 86%, 70%, .24)'
      });
    }
    return out;
  }
  function repaintCadenzaTints() {
    if (!els.stage || theme !== 'cadenza' || !view.unitEls || !view.unitEls.length) return;
    var pal = cadenzaPalette();
    for (var i = 0; i < view.units.length && i < view.unitEls.length; i++) {
      var u = view.units[i], node = view.unitEls[i];
      if (!node) continue;
      var col = pal[Number(u.tintIdx) % pal.length] || pal[0];
      node.style.setProperty('--u-c', col.c);
      node.style.setProperty('--u-glow', col.g);
      node.style.setProperty('--u-glow2', col.g2);
      var item = node.closest ? node.closest('.ls-cad-item') : null;
      if (item) {
        item.style.setProperty('--u-c', col.c);
        item.style.setProperty('--u-glow', col.g);
        item.style.setProperty('--u-glow2', col.g2);
      }
    }
  }
  function updateColorUI() {
    if (!els.colorBtn) return;
    var base = currentAccentBase();
    var dot = els.colorBtn.querySelector('.ls-color-dot');
    if (dot) dot.style.background = customColor ? base : '';
    els.colorBtn.classList.toggle('custom', !!customColor);
    els.colorBtn.setAttribute('aria-label', customColor ? '自定义字体颜色 ' + customColor : '自定义字体颜色');
    if (els.colorPop) {
      var items = els.colorPop.querySelectorAll('[data-ls-color]');
      for (var i = 0; i < items.length; i++) {
        items[i].classList.toggle('active', !!customColor && items[i].getAttribute('data-ls-color').toLowerCase() === customColor);
      }
    }
    if (els.colorInput) els.colorInput.value = base;
    if (els.colorReset) els.colorReset.classList.toggle('is-default', !customColor);
  }
  function applyAccentVars() {
    if (!root) return;
    var base = currentAccentBase();
    var c = hexToRgb(base);
    root.style.setProperty('--ls-accent', base);
    root.style.setProperty('--ls-bg-accent', 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',.20)');
    root.style.setProperty('--ls-accent-bright', mixHex(base, '#ffffff', 0.58));
    root.style.setProperty('--ls-accent-2', mixHex(base, '#ffffff', 0.16));
    root.style.setProperty('--ls-accent-soft-text', 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',.72)');
    root.style.setProperty('--ls-accent-glow', 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',.72)');
    root.style.setProperty('--ls-accent-glow2', 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',.26)');
    root.style.setProperty('--ls-accent-block1', 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',.94)');
    root.style.setProperty('--ls-accent-block2', 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',.58)');
    if (customColor) {
      var td = hexToRgb(mixHex(base, '#f2f5fb', 0.86));
      var tb = hexToRgb(mixHex(base, '#eaf0fb', 0.91));
      root.style.setProperty('--ls-text-done', 'rgba(' + td.r + ',' + td.g + ',' + td.b + ',.94)');
      root.style.setProperty('--ls-text', 'rgba(' + tb.r + ',' + tb.g + ',' + tb.b + ',.72)');
    } else {
      root.style.setProperty('--ls-text-done', 'rgba(242,245,251,.94)');
      root.style.setProperty('--ls-text', 'rgba(234,239,248,.72)');
    }
    updateColorUI();
    repaintCadenzaTints();
  }
  function setCustomColor(v) {
    var n = normHex(v);
    customColor = n || '';
    safeSet(COLOR_KEY, customColor);
    applyAccentVars();
  }
  function toggleColorPanel(show) {
    if (!els.colorPop) return;
    var hidden = els.colorPop.classList.contains('hidden');
    var open = typeof show === 'boolean' ? show : hidden;
    els.colorPop.classList.toggle('hidden', !open);
    if (els.colorBtn) els.colorBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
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
    applyAccentVars();
    updateFloatUI();
  }

  // ======================================================================
  // 舞台主题渲染（纯色状态 + 一次性入场动画，避免逐帧重绘闪烁）
  // ======================================================================
  // ======================================================================
  // Folia 词级排版：词内字号差异 + 上下错落（官方 wordScales / wordJags 的轻量实现）
  // ======================================================================
  var FUNCTION_WORDS = '的了在把是我你他她它们和与也就都着过吗呢吧啊呀哦被让给从向到这那之而又很';
  var MINOR_LATIN = { a:1, an:1, the:1, of:1, to:1, in:1, on:1, at:1, me:1, my:1, with:1, and:1, or:1, is:1, i:1, you:1, it:1, by:1, for:1 };
  var PUNCT_RE = /^[\s，。！？、,.!?;:：；…—\-~'"“”‘’()（）【】\[\]{}]+$/;
  var CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

  function hash01(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
    return ((h >>> 0) % 10000) / 10000;
  }

  // 把可见字素分成词：拉丁词为一个词；连续 CJK 每 2 字成组（近似词典分词）；标点并入前词
  function groupWords(units) {
    var groups = [];
    var cur = null;
    var flush = function () { if (cur && cur.length) { groups.push(cur); cur = null; } };
    for (var i = 0; i < units.length; i++) {
      var u = units[i];
      if (u.space) { flush(); continue; }
      var txt = String(u.text || '');
      if (PUNCT_RE.test(txt)) {
        if (cur) cur.push(u); else { cur = [u]; }
        continue;
      }
      if (CJK_RE.test(txt)) {
        if (!cur) cur = [];
        // 避免把标点算进字数：只数非标点单元
        var cjkCount = 0;
        for (var c = 0; c < cur.length; c++) if (!PUNCT_RE.test(String(cur[c].text || ''))) cjkCount++;
        if (cjkCount >= 2) flush();
        if (!cur) cur = [];
        cur.push(u);
        if (cur.length >= 2) flush();
      } else {
        flush();
        cur = [u];
        flush();
      }
    }
    flush();
    return groups;
  }

  function decorateUnits(units, seedText) {
    var vis = visibleUnits(units);
    var groups = groupWords(vis);
    var totalChunks = 0, totalW = 0, isMinor = [], isPunct = [];
    function visualLen(g) {
      var n = 0;
      for (var i = 0; i < g.length; i++) n += Math.max(1, g[i].weight || 1);
      return n;
    }
    for (var gi = 0; gi < groups.length; gi++) {
      var g = groups[gi];
      var len = visualLen(g);
      totalChunks += len;
      var first = String(g[0].text || '').trim();
      var punct = PUNCT_RE.test(first);
      var minor = punct || (len === 1 && FUNCTION_WORDS.indexOf(first) >= 0) || (len > 1 && MINOR_LATIN[first.toLowerCase()] === 1);
      isMinor.push(minor); isPunct.push(punct);
      if (!minor) totalW++;
    }
    var keyIdx = -1, keyLen = -1;
    for (var k = 0; k < groups.length; k++) {
      if (isMinor[k]) continue;
      var kl = visualLen(groups[k]);
      if (keyIdx < 0 || kl >= keyLen) { keyIdx = k; keyLen = kl; }
    }
    for (var wi = 0; wi < groups.length; wi++) {
      var wg = groups[wi];
      var wtext = wg.map(function (x) { return x.text; }).join('');
      var r = hash01(seedText + ':' + wi + ':' + wtext);
      var scale;
      if (isPunct[wi]) scale = 0.86;
      else if (isMinor[wi]) scale = 0.72;
      else if (wi === keyIdx && groups.length > 1) scale = 1.24;
      else scale = 0.88 + r * 0.22;
      var jr = hash01(seedText + ':j:' + wi + ':' + wtext);
      var jag = 0;
      if (!(wi === keyIdx && groups.length > 1)) {
        jag = (jr - 0.5) * 2 * (isMinor[wi] ? 0.14 : 0.08);
      }
      for (var ui = 0; ui < wg.length; ui++) {
        wg[ui].widx = wi;
        wg[ui].wscale = scale;
        wg[ui].wjag = jag;
        wg[ui].wkey = wi === keyIdx;
        wg[ui].wminor = isMinor[wi];
      }
    }
    // 未入组的空格等给默认，并为每个字分配确定性的色彩槽位（心象粉彩字色）
    var prevTint = -1;
    for (var v = 0; v < vis.length; v++) {
      if (vis[v].widx == null) { vis[v].widx = 0; vis[v].wscale = 1; vis[v].wjag = 0; }
      var ti = Math.floor(hash01(seedText + ':tint:' + v) * 10);
      if (ti === prevTint) ti = (ti + 1) % 10;
      vis[v].tintIdx = ti;
      prevTint = ti;
    }
    return units;
  }

  function unitHtml(u, i) {
    if (u.space) return '<span class="ls-space"></span>';
    var sc = Number(u.wscale) || 1;
    var jag = Number(u.wjag) || 0;
    if (theme === 'partita') {
      if (u.wkey) sc = Math.max(sc, 1.46);
      else if (u.wminor) sc = Math.min(sc, 0.68);
      else sc = clamp(sc * 1.08, 0.84, 1.28);
      jag *= 1.55;
    }
    return '<span class="ls-w" style="--s:' + sc.toFixed(3) + ';--y:' + jag.toFixed(3) + 'em"><span class="ls-u">' + escHtml(u.text) + '</span></span>';
  }

  function makeUnitEls(container, allUnits) {
    var vis = visibleUnits(allUnits || []);
    view.units = vis;
    view.unitEls = container ? Array.prototype.slice.call(container.querySelectorAll('.ls-u')) : [];
    view.unitState = [];
    view.activeUnit = -2;
    view.activePartial = -1;
    view.activeWord = -2;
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
    view.activeWord = -2;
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
  function fitLineToWidth(el, minPx) {
    if (!el) return;
    var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
    var fs = parseFloat(el.style.fontSize || (cs && cs.fontSize) || 40) || 40;
    var guard = 0;
    while (el.scrollWidth > el.clientWidth + 1 && fs > minPx && guard++ < 48) {
      fs -= 1;
      el.style.fontSize = fs.toFixed(1) + 'px';
    }
    if (el.scrollWidth > el.clientWidth + 1) el.style.whiteSpace = 'normal';
  }

  function layoutCadenza(cad, base, phase) {
    if (!cad) return;
    var items = Array.prototype.slice.call(cad.querySelectorAll('.ls-cad-item'));
    if (!items.length) return;
    var W = cad.clientWidth || Math.max(280, window.innerWidth || 360);
    var H = cad.clientHeight || Math.max(280, (window.innerHeight || 800) * 0.56);
    var maxW = Math.min(W * 0.86, 1180);
    var gap = base * 0.52;
    var rows = [], cur = [], curW = 0;
    for (var i = 0; i < items.length; i++) {
      var w = items[i].offsetWidth || base;
      var add = cur.length ? gap + w : w;
      if (cur.length && curW + add > maxW) {
        rows.push({ items: cur, w: curW });
        cur = []; curW = 0; add = w;
      }
      cur.push({ el: items[i], w: w });
      curW += add;
    }
    if (cur.length) rows.push({ items: cur, w: curW });
    var R = rows.length;
    var rowStep = Math.min(H * 0.56 / Math.max(1, R), base * 1.38);
    rowStep = Math.max(rowStep, base * 0.96);
    var centerY = H * 0.50;
    for (var r = 0; r < R; r++) {
      var row = rows[r];
      var offX = (r % 2 ? 1 : -1) * Math.min(base * 0.32, Math.max(0, (W - row.w) * 0.08));
      var cursor = (W - row.w) / 2 + offX;
      var rowY = centerY + (r - (R - 1) / 2) * rowStep;
      for (var j = 0; j < row.items.length; j++) {
        var it = row.items[j];
        var el = it.el;
        var cx = cursor + it.w / 2;
        var xNorm = cx / W;
        var wave = Math.sin(xNorm * Math.PI * 1.35 + phase + r * 0.8) * base * 0.16;
        var drop = parseFloat(el.getAttribute('data-cj') || '0') * base * 0.09;
        var cy = rowY + wave + drop;
        var hw = it.w / 2, hh = (el.offsetHeight || base) / 2;
        cx = Math.max(Math.min(cx, W - hw - 6), hw + 6);
        cy = Math.max(Math.min(cy, H - hh - 6), hh + 6);
        el.style.left = cx.toFixed(1) + 'px';
        el.style.top = cy.toFixed(1) + 'px';
        cursor += it.w + gap;
      }
    }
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
    decorateUnits(units, String(text) + '|' + idx);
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
      var fitL = clamp(Math.min(maxFL, maxWL / (len * 1.20), vh * 0.092), 20, maxFL);
      html = '<div class="ls-lumi">' +
        '<div class="ls-line ls-lumi-line" style="font-size:' + fitL.toFixed(1) + 'px">' + units.map(unitHtml).join('') + '</div>' +
        '</div>';
      els.stage.innerHTML = html;
      fitLineToWidth(els.stage.querySelector('.ls-lumi-line'), 20);
      makeUnitEls(els.stage.querySelector('.ls-lumi-line'), units);
    } else if (theme === 'fume') {
      // 浮名：当前行巨幅主字 + 前后行空间层次，像镜头在歌词文章里移动
      var lenF = 0;
      for (var fi = 0; fi < vis.length; fi++) lenF += Math.max(1, vis[fi].weight || 1);
      lenF = Math.max(1, lenF);
      var maxCharsF = vw >= 900 ? 18 : 8;
      var maxWF = Math.min(vw * 0.92, 1180);
      var maxFF = vw >= 900 ? 94 : 56;
      var fitF = clamp(Math.min(maxFF, maxWF / (Math.min(lenF, maxCharsF) * 1.28), vh * 0.086), 20, maxFF);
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
      fitLineToWidth(els.stage.querySelector('.ls-fume-line'), 20);
      makeUnitEls(els.stage.querySelector('.ls-fume-line'), units);
    } else if (theme === 'cadenza') {
      // 心象：按阅读顺序铺成自然波浪字云；位置在渲染后按实际字宽测量排版，无圆环
      var base = clamp(Math.min(vw * 0.098, vh * 0.068), 22, 62);
      base *= clamp(10 / Math.max(1, vis.length), 0.70, 1.08);
      var seed = ((idx + 5) * 131 + text.length * 17) >>> 0;
      var rnd = function () { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      var phase = idx * 1.37 + 0.6;
      html = '<div class="ls-cad">';
      for (var ci = 0; ci < vis.length; ci++) {
        var u = vis[ci];
        var fsz = base * (0.86 + rnd() * 0.30);
        var rot = (rnd() * 10 - 5).toFixed(1);
        var drop = (rnd() * 2 - 1).toFixed(2);
        html += '<span class="ls-cad-item" data-cj="' + drop + '" style="font-size:' + fsz.toFixed(1) + 'px;--rot:' + rot + 'deg">' +
          '<span class="ls-cad-inner">' +
            '<span class="ls-u">' + escHtml(u.text) + '</span>' +
          '</span></span>';
      }
      html += '</div>';
      els.stage.innerHTML = html;
      var cadEl = els.stage.querySelector('.ls-cad');
      makeUnitEls(cadEl, units);
      layoutCadenza(cadEl, base, phase);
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
          '<div class="ls-pat-inner">' + rowHtml + '</div>' +
          '</div>';
      }
      html += '</div>';
      els.stage.innerHTML = html;
      var patEl = els.stage.querySelector('.ls-pat');
      makeUnitEls(patEl, units);
      view.rowEls = patEl ? Array.prototype.slice.call(patEl.querySelectorAll('.ls-pat-row')) : null;
    }
    repaintCadenzaTints();
  }

  function updateUnitEls(progress) {
    if (!view.units.length || !view.unitEls.length) return;
    var res = progressToUnit(view.units, progress);
    var active = res.idx;
    var activeWord = (active >= 0 && view.units[active]) ? view.units[active].widx : -1;
    var n = Math.min(view.units.length, view.unitEls.length);
    var activeChanged = active !== view.activeUnit;
    if (!activeChanged && activeWord === view.activeWord) return;

    for (var i = 0; i < n; i++) {
      var node = view.unitEls[i];
      var st = view.unitState[i];
      var u = view.units[i];
      if (!node || !st || !u) continue;
      var cls = '';
      if (active >= 0) {
        if (i < active) cls += ' done';
        else if (i === active) cls += ' active';
      }
      if (activeWord >= 0 && u.widx === activeWord) {
        cls += ' w-cur';
        if (i < active) cls += ' w-done';
      }
      cls = cls.trim();
      if (st.cls !== cls) {
        node.className = 'ls-u' + (cls ? ' ' + cls : '');
        st.cls = cls;
        if (activeChanged) {
          var cad = node.closest ? node.closest('.ls-cad-item') : null;
          if (cad) {
            var isAct = cls.indexOf('active') >= 0;
            if (cad._lsActive !== isAct) { cad.classList.toggle('active', isAct); cad._lsActive = isAct; }
          }
        }
      }
    }

    if (view.rowEls && view.rowEls.length && (activeChanged || activeWord !== view.activeWord)) {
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
    view.activeWord = activeWord;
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
    syncBackground(track);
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

  function stageTick() {
    if (!stageOpen) return;
    try { syncStage(false); } catch (_) {}
  }
  function startStageLoop() {
    if (stageTimer) return;
    stageTick();
    stageTimer = setInterval(stageTick, 90);
  }
  function stopStageLoop() {
    if (stageTimer) { clearInterval(stageTimer); stageTimer = 0; }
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
  // 悬浮歌词：仅 Android 原生（网页版已移除悬浮）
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
    if (floatState.mode === 'native') stopNativeFloating();
    floatState.mode = 'off';
    floatState.pendingPerm = false;
    safeSet(FLOAT_KEY, '0');
    updateFloatUI();
    ensureFloatTicker();
    if (!silent) toast('已关闭悬浮歌词');
  }

  function toggleFloating() {
    if (!hasAndroidBridge()) return; // 网页版不提供悬浮歌词，仅安卓 App 原生支持
    if (isFloatingOn()) { stopFloating(); return; }
    startNativeFloating();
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
          '<p>首次使用悬浮歌词需要系统授权。开启后，切到后台继续听歌时屏幕顶部会显示动态歌词，可上下拖动位置，也可以在播放页右上角「悬浮歌词」按钮或设置里随时关闭。</p>' +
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

  // ---- 悬浮展示刷新 ----
  function syncFloatingTick(now, force) {
    if (floatState.mode !== 'native') return;
    if (!hasAndroidBridge()) { floatState.mode = 'off'; updateFloatUI(); return; }
    var wallNow = Date.now();
    if (!force && wallNow - nativeLastPush < 800) return;
    var track = getTrack();
    if (!track) return;
    var lines = getLines(track);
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
    var native = hasAndroidBridge();
    var on = native && isFloatingOn();
    var sub = $('settings-float-lyric-sub');
    var stateEl = $('settings-float-lyric-state');
    if (sub) {
      if (on) sub.textContent = '已开启 · 切到后台屏幕顶部显示；点悬浮条 Aa 可调字号与透明度';
      else sub.textContent = '切到后台后在屏幕顶部显示动态歌词；可上下拖动，点 Aa 调字号/透明度';
    }
    if (stateEl) {
      stateEl.textContent = on ? '已开启' : '关闭';
      stateEl.classList.toggle('on', on);
    }
    var floatSettingBtn = $('settings-float-lyric');
    if (floatSettingBtn) floatSettingBtn.classList.toggle('on', on);
    var pf = $('player-float');
    if (pf) {
      pf.classList.toggle('on', on);
      pf.setAttribute('aria-pressed', on ? 'true' : 'false');
      pf.setAttribute('aria-label', on ? '关闭悬浮歌词' : '开启悬浮歌词');
      var pft = $('player-float-txt');
      if (pft) pft.textContent = on ? '悬浮中' : '悬浮歌词';
    }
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
      if (e.key === 'Escape') {
        if (els.bgPop && !els.bgPop.classList.contains('hidden')) { toggleBgPanel(false); return; }
        if (els.colorPop && !els.colorPop.classList.contains('hidden')) { toggleColorPanel(false); return; }
        close();
      }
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
        if (stageOpen) { view.theme = ''; view.lineIdx = -2; syncStage(true); }
      }, 140);
    });
  }

  function restoreFloating() {
    if (!hasAndroidBridge()) { try { localStorage.removeItem(FLOAT_KEY); } catch (_) {} return; }
    var desired = safeGet(FLOAT_KEY) === '1';
    if (!desired) return;
    if (callNative('hasPermission', '') !== '1') { safeSet(FLOAT_KEY, '0'); updateFloatUI(); return; }
    // 用户上次在悬浮窗上点了 ×：不再自动恢复
    if (callNative('status', '') === 'closed') { safeSet(FLOAT_KEY, '0'); updateFloatUI(); return; }
    // 只有已经恢复曲目时才启动；否则等用户点播放/切歌时再启动
    if (getTrack()) startNativeFloating();
    else { safeSet(FLOAT_KEY, '0'); updateFloatUI(); }
  }

  function init(callbacks) {
    opts = callbacks || {};
    theme = normalizeTheme(safeGet(THEME_KEY) || 'lumi');
    customColor = normHex(safeGet(COLOR_KEY) || '');
    bgMode = normalizeBg(safeGet(BG_KEY) || 'latent');
    buildRoot();
    applyAccentVars();
    updateBgUI();
    try { document.body.classList.toggle('has-android-bridge', hasAndroidBridge()); } catch (_) {}
    var pfab = $('player-float');
    if (pfab && !pfab._lsBound) {
      pfab._lsBound = true;
      pfab.addEventListener('click', function () {
        toggleFloating();
        refreshSettingsUI();
      });
    }
    syncThemeButtons();
    bindGlobalEvents();
    updateFloatUI();
    if (hasAndroidBridge()) setTimeout(restoreFloating, 900);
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