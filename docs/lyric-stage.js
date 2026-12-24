/* ==========================================================================
   随听音乐 V1.5.14 · Folia 风格随听模式
   - 流光 / 浮名 / 心象 / 云阶 / 莫奈 / 商籁 / 绘光 七款主题（商籁为刊版排版，绘光为舞台光束）
   - 七套背景（新增自定义图片）与轻量背景参数；跟随封面自动取色
   - 播放队列拼贴（Lattice）：Metro 风封面墙 + 当前歌曲展开卡片 + 实时歌词
   - 沉浸底栏 / 字幕设置 / 轻点空白隐藏控制栏
   - 手机 / iPhone 网页 / 电脑浏览器统一响应式
   - 性能：仅动画单字，背景静态；背景/主题/换歌仅一次 200ms 淡入过渡，无 60fps 重绘循环
   ========================================================================== */
(function () {
  'use strict';

  var STAGE_VER = '1.5.14';
  var THEME_KEY = 'suiting_lyric_theme_v1';
  var COLOR_KEY = 'suiting_lyric_stage_color_v1';
  var AUTO_COLOR_KEY = 'suiting_lyric_auto_color_v1';
  var COVER_COLOR_CACHE_KEY = 'suiting_lyric_cover_color_cache_v1';
  var BG_KEY = 'suiting_lyric_stage_bg_v1';
  var BG_DEFAULT_SEEN_KEY = 'suiting_lyric_bg_default_v152';
  var BG_CFG_KEY = 'suiting_lyric_stage_bgcfg_v1';
  var CUSTOM_BG_KEY = 'suiting_lyric_stage_custombg_v1';
  var STAGE_CFG_KEY = 'suiting_lyric_stage_cfg_v1';
  var MONET_KEY = 'suiting_lyric_monet_v1';
  var MONET_PORTRAIT_KEY = 'suiting_lyric_monet_portrait_v1';
  var LATTICE_KEY = 'suiting_lyric_lattice_v1';
  var FLOAT_STYLE_KEY = 'suiting_float_style_v1';
  var COLOR_PRESETS = [
    { name: '暖金', value: '#ffd166' },
    { name: '樱粉', value: '#ff9ecb' },
    { name: '雾紫', value: '#c4a8ff' },
    { name: '天蓝', value: '#8fd3ff' },
    { name: '薄荷', value: '#8ce8cf' },
    { name: '珊瑚', value: '#ff9a8a' }
  ];
  var FLOAT_KEY = 'suiting_float_lyric_v1';
  var BG_MODES = [
    { id: 'monet', name: '莫奈', desc: '封面斜切双色' },
    { id: 'geometric', name: '几何', desc: '圆形三角几何' },
    { id: 'sora', name: '星空', desc: '星点与星座' },
    { id: 'latent', name: '隐现', desc: '流体渐变与点阵' },
    { id: 'nomand', name: '漫游', desc: '封面柔光氛围' },
    { id: 'still', name: '极简', desc: '纯色沉浸' },
    { id: 'custom', name: '自定义', desc: '我的图片' }
  ];
  var THEMES = [
    { id: 'lumi', name: '流光', desc: '单行居中 · 逐字点亮' },
    { id: 'fume', name: '浮名', desc: '大字浮层 · 金色高亮' },
    { id: 'cadenza', name: '心象', desc: '字散成云 · 自然错落' },
    { id: 'partita', name: '云阶', desc: '阶梯错落 · 逐词推进' },
    { id: 'monet', name: '莫奈', desc: '海报版式 · 左词右封' },
    { id: 'sonnet', name: '商籁', desc: '刊版排版 · 纸感字块' },
    { id: 'lumiere', name: '绘光', desc: '舞台光束 · 衬线大字' }
  ];
  var DEFAULT_BG_CFG = { mask: 28, keepColor: true, pixel: 50, dots: 50, split: 57, intensity: 100 };
  var DEFAULT_STAGE_CFG = {
    barHeight: 62, showProgress: true, showLike: true, tapHide: true,
    showTrans: true, transSize: 13, transOpacity: 90,
    showNext: true, nextSize: 12, nextOpacity: 70
  };
  var DEFAULT_MONET = { shape: 'rect', mirror: false, scale: 1, desc: '', keyword: true, offsetX: 0, offsetY: 0 };
  var DEFAULT_LATTICE = { vignette: 55, overlay: 35 };

  var opts = {};
  var root = null;
  var els = {};
  var stageOpen = false;
  var theme = 'lumi';
  var customColor = '';
  var autoColor = false;
  var autoAccent = '';
  var autoAccentUrl = '';
  var coverColorCache = {};
  var bgMode = 'monet';
  var bgCfg = { mask: 28, keepColor: true, pixel: 50, dots: 50, split: 57, intensity: 100 };
  var customBg = '';
  var stageCfg = { barHeight: 62, showProgress: true, showLike: true, tapHide: true, showTrans: true, transSize: 13, transOpacity: 90, showNext: true, nextSize: 12, nextOpacity: 70 };
  var monetCfg = { shape: 'rect', mirror: false, scale: 1, desc: '', keyword: true, offsetX: 0, offsetY: 0 };
  var monetPortrait = '';
  var latticeCfg = { vignette: 55, overlay: 35 };
  var bgRenderedKey = '';
  var lastAnimKey = '';
  var stageTimer = 0;
  var floatTimer = 0;
  var latticeOpen = false;
  var latticeCurId = '__none__';
  var latticeLastLine = '';
  var latticeScrollAt = 0;
  var monetDragging = false;
  var monetMoved = false;
  var immersive = false;
  var latticeKey = '';
  var floatStyle = { font: 27, alpha: 100, color: '#ffd166', mode: 'card' };
  var floatStylePushTimer = 0;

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

  // 从封面提取主色：一次 28×28 采样，过滤黑白灰，按饱和度加权取主色桶
  function sampleCoverColor(img) {
    var cv = document.createElement('canvas');
    cv.width = 28; cv.height = 28;
    var ctx = cv.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(img, 0, 0, 28, 28);
    var data = ctx.getImageData(0, 0, 28, 28).data;
    var buckets = [];
    for (var b = 0; b < 12; b++) buckets.push({ w: 0, r: 0, g: 0, bl: 0 });
    for (var i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 120) continue;
      var r = data[i], g = data[i + 1], bl = data[i + 2];
      var hsl = rgbToHsl(r, g, bl);
      if (hsl.l < 16 || hsl.l > 88 || hsl.s < 14) continue;
      var w = (hsl.s / 100) * (1 - Math.abs(hsl.l - 55) / 64) + 0.05;
      var idx = Math.floor(hsl.h / 30) % 12;
      var bk = buckets[idx];
      bk.w += w; bk.r += r * w; bk.g += g * w; bk.bl += bl * w;
    }
    var best = null;
    for (var j = 0; j < buckets.length; j++) {
      if (buckets[j].w > 0.2 && (!best || buckets[j].w > best.w)) best = buckets[j];
    }
    if (!best) return '';
    var ah = rgbToHsl(Math.round(best.r / best.w), Math.round(best.g / best.w), Math.round(best.bl / best.w));
    // 提亮到适合深色背景上做字色的范围，保证可读
    var sat = clamp(ah.s, 52, 82);
    var lig = clamp(ah.l, 60, 72);
    return hslToHex(ah.h, sat, lig);
  }
  function requestCoverColor(url, cb) {
    if (!url) { cb(''); return; }
    if (coverColorCache[url]) { cb(coverColorCache[url]); return; }
    var done = false;
    var finish = function (hex) {
      if (done) return; done = true;
      if (hex) {
        coverColorCache[url] = hex;
        var keys = Object.keys(coverColorCache);
        if (keys.length > 60) { for (var k = 0; k < keys.length - 60; k++) delete coverColorCache[keys[k]]; }
        saveJson(COVER_COLOR_CACHE_KEY, coverColorCache);
        cb(hex);
      } else {
        cb('');
      }
    };
    var attempt = function (useCors, retry) {
      var img = new Image();
      if (useCors) img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = function () {
        try { finish(sampleCoverColor(img)); }
        catch (_) { if (retry) attempt(false, false); else finish(''); }
      };
      img.onerror = function () { if (retry) attempt(false, false); else finish(''); };
      try { img.src = url; } catch (_) { finish(''); }
    };
    attempt(true, true);
  }
  function ensureAutoAccent(track) {
    if (!autoColor) return;
    var cover = track && track.coverUrl ? String(track.coverUrl) : '';
    if (!cover) {
      if (autoAccentUrl !== '__none__') {
        autoAccentUrl = '__none__'; autoAccent = '';
        if (theme === 'cadenza' || theme === 'monet') { /* palette refresh below */ }
        applyAccentVars(); if (stageOpen) { view.theme = ''; syncStage(true); }
      }
      return;
    }
    if (autoAccentUrl === cover) return;
    autoAccentUrl = cover;
    requestCoverColor(cover, function (hex) {
      if (!autoColor || autoAccentUrl !== cover) return;
      autoAccent = hex || '';
      applyAccentVars();
      if (stageOpen) { view.theme = ''; syncStage(true); }
    });
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function safeGet(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function safeSet(key, val) { try { localStorage.setItem(key, val); return true; } catch (_) { return false; } }
  function safeJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var obj = JSON.parse(raw);
      return (obj && typeof obj === 'object') ? obj : fallback;
    } catch (_) { return fallback; }
  }
  function saveJson(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); return true; } catch (_) { return false; }
  }
  function num(v, fallback, min, max) {
    v = Number(v);
    if (!isFinite(v)) return fallback;
    return clamp(v, min, max);
  }
  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = l - c / 2;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    var to = function (n) { var v = Math.round((n + m) * 255); return ('0' + clamp(v, 0, 255).toString(16)).slice(-2); };
    return '#' + to(r) + to(g) + to(b);
  }
  function loadSettings() {
    var b = safeJson(BG_CFG_KEY, {});
    bgCfg = {
      mask: num(b.mask, DEFAULT_BG_CFG.mask, 0, 100),
      keepColor: b.keepColor !== false,
      pixel: num(b.pixel, DEFAULT_BG_CFG.pixel, 0, 100),
      dots: num(b.dots, DEFAULT_BG_CFG.dots, 0, 100),
      split: num(b.split, DEFAULT_BG_CFG.split, 25, 85),
      intensity: num(b.intensity, DEFAULT_BG_CFG.intensity, 10, 100)
    };
    var s = safeJson(STAGE_CFG_KEY, {});
    stageCfg = {
      barHeight: num(s.barHeight, DEFAULT_STAGE_CFG.barHeight, 48, 88),
      showProgress: s.showProgress !== false,
      showLike: s.showLike !== false,
      tapHide: s.tapHide !== false,
      showTrans: s.showTrans !== false,
      transSize: num(s.transSize, DEFAULT_STAGE_CFG.transSize, 11, 18),
      transOpacity: num(s.transOpacity, DEFAULT_STAGE_CFG.transOpacity, 40, 100),
      showNext: s.showNext !== false,
      nextSize: num(s.nextSize, DEFAULT_STAGE_CFG.nextSize, 10, 16),
      nextOpacity: num(s.nextOpacity, DEFAULT_STAGE_CFG.nextOpacity, 30, 100)
    };
    var m = safeJson(MONET_KEY, {});
    monetCfg = {
      shape: m.shape === 'square' ? 'square' : 'rect',
      mirror: !!m.mirror,
      scale: num(m.scale, DEFAULT_MONET.scale, 0.8, 1.3),
      desc: String(m.desc || '').slice(0, 36),
      keyword: m.keyword !== false,
      offsetX: num(m.offsetX, 0, -34, 34),
      offsetY: num(m.offsetY, 0, -26, 26)
    };
    monetPortrait = safeGet(MONET_PORTRAIT_KEY) || '';
    var l = safeJson(LATTICE_KEY, {});
    latticeCfg = {
      vignette: num(l.vignette, DEFAULT_LATTICE.vignette, 0, 100),
      overlay: num(l.overlay, DEFAULT_LATTICE.overlay, 0, 100)
    };
    autoColor = safeGet(AUTO_COLOR_KEY) === '1';
    customBg = safeGet(CUSTOM_BG_KEY) || '';
    var cc = safeJson(COVER_COLOR_CACHE_KEY, {});
    if (cc && typeof cc === 'object') coverColorCache = cc;
    var fs = safeJson(FLOAT_STYLE_KEY, {});
    floatStyle = {
      font: num(fs.font, 27, 0, 100),
      alpha: num(fs.alpha, 100, 25, 100),
      color: normHex(fs.color) || '#ffd166',
      mode: (fs.mode === 'pill' || fs.mode === 'big') ? fs.mode : 'card'
    };
  }
  function readImageFile(file, maxEdge, quality, cb) {
    if (!file) return;
    try {
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width || 1, h = img.naturalHeight || img.height || 1;
            var sc = Math.min(1, maxEdge / Math.max(w, h));
            var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
            var cv = document.createElement('canvas');
            cv.width = cw; cv.height = ch;
            var ctx = cv.getContext('2d');
            ctx.fillStyle = '#0a162b'; ctx.fillRect(0, 0, cw, ch);
            ctx.drawImage(img, 0, 0, cw, ch);
            cb(cv.toDataURL('image/jpeg', quality || 0.82));
          } catch (_) { cb(''); }
        };
        img.onerror = function () { cb(''); };
        img.src = String(fr.result || '');
      };
      fr.onerror = function () { cb(''); };
      fr.readAsDataURL(file);
    } catch (_) { cb(''); }
  }
  function normalizeTheme(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return id;
    return 'lumi';
  }
  function normalizeBg(id) {
    for (var i = 0; i < BG_MODES.length; i++) if (BG_MODES[i].id === id) return id;
    return 'monet';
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
  function getLyricShift() { try { return Number(opts.getLyricShift ? opts.getLyricShift() : 0) || 0; } catch (_) { return 0; } }
  function getLyricTime(track) {
    var t = getTime();
    // V1.5.7：自动音轨同步检测出的整首偏移量（displayTime = 播放时间 + shift）
    return Math.max(0, t + getLyricShift());
  }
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
    var target = t + 0.03;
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
  // 根节点（随听模式）
  // ======================================================================
  function icon(name) {
    if (name === 'back') return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    if (name === 'play') return '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>';
    if (name === 'pause') return '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>';
    if (name === 'prev') return '<svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor"><path d="M18.5 5.5v13L9 12l9.5-6.5ZM7 5.5h2.2v13H7v-13Z"/></svg>';
    if (name === 'next') return '<svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor"><path d="M5.5 5.5v13L15 12 5.5 5.5ZM14.8 5.5H17v13h-2.2v-13Z"/></svg>';
    if (name === 'bg') return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.6"/><circle cx="8.4" cy="10" r="1.4"/><path d="m4.5 17 5-4.8 3.4 3.2 2.8-2.6 4 3.8"/></svg>';
    if (name === 'queue') return '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="3.4" width="7.2" height="7.2" rx="1.6"/><rect x="13.4" y="3.4" width="7.2" height="7.2" rx="1.6"/><rect x="3.4" y="13.4" width="7.2" height="7.2" rx="1.6"/><rect x="13.4" y="13.4" width="7.2" height="7.2" rx="1.6"/></svg>';
    if (name === 'tune') return '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M5 7h7M16 7h3M5 12h2M11 12h8M5 17h9M18 17h1"/><circle cx="14" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="16" cy="17" r="2"/></svg>';
    if (name === 'gear') return '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.1"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2-1.2L14.2 3h-4.4l-.4 2.6a7 7 0 0 0-2 1.2l-2.3-.9-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-.9a7 7 0 0 0 2 1.2l.4 2.6h4.4l.4-2.6a7 7 0 0 0 2-1.2l2.3.9 2-3.4-2-1.5c.1-.4.1-.8.1-1.2Z"/></svg>';
    if (name === 'arrow') return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>';
    if (name === 'float') return '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="5.8" width="17.6" height="12.4" rx="3.2"/><path d="M6.8 10.6h6.8M6.8 14h5"/><path d="M17.4 10.2h1.2"/></svg>';
    if (name === 'heart') return '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.4 4.9 13.7A5 5 0 0 1 12 6.8a5 5 0 0 1 7.1 6.9L12 20.4Z"/></svg>';
    return '';
  }

  // ======================================================================
  // 随听模式背景（对照 Folia 背景类型：几何 / 星空 / 隐现 / 莫奈 / 漫游 / 极简）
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

  function drawNomandCanvas(canvas, url, step) {
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    var w = canvas.width, h = canvas.height;
    fallbackPixelBlocks(ctx, w, h);
    if (!url) return;
    var q = clamp(Number(step) || 64, 12, 128);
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
            p[i] = clamp(Math.round(p[i] / q) * q, 0, 255);
            p[i + 1] = clamp(Math.round(p[i + 1] / q) * q, 0, 255);
            p[i + 2] = clamp(Math.round(p[i + 2] / q) * q, 0, 255);
          }
          ctx.putImageData(data, 0, 0);
        } catch (_) {}
      } catch (_) { fallbackPixelBlocks(ctx, w, h); }
    };
    img.onerror = function () { fallbackPixelBlocks(ctx, w, h); };
    img.src = url;
  }

  function applyBgConfigVars() {
    if (!root) return;
    root.style.setProperty('--ls-mask-op', (bgCfg.mask / 100 * 0.86).toFixed(3));
    root.style.setProperty('--ls-scene-op', (bgCfg.intensity / 100).toFixed(3));
    root.style.setProperty('--ls-dots-op', (bgCfg.dots / 100 * 0.92).toFixed(3));
    root.style.setProperty('--ls-split-a', (bgCfg.split - 0.3).toFixed(2) + '%');
    root.style.setProperty('--ls-split-b', bgCfg.split.toFixed(2) + '%');
    root.setAttribute('data-keepcolor', bgCfg.keepColor ? '1' : '0');
    if (els.shapes) els.shapes.style.opacity = (bgCfg.intensity / 100).toFixed(3);
  }
  function pulseScene() {
    if (!els.bgScene) return;
    els.bgScene.classList.remove('ls-scene-fade');
    // 强制一次重排，让淡入从 0 开始（只发生在切背景/换歌时）
    try { void els.bgScene.offsetWidth; } catch (_) {}
    els.bgScene.classList.add('ls-scene-fade');
  }
  function syncBackground(track) {
    if (!root) return;
    root.setAttribute('data-bg', bgMode);
    applyBgConfigVars();
    var scene = els.bgScene;
    if (!scene) return;
    var cover = track && track.coverUrl ? String(track.coverUrl) : '';
    var fallback = 'bg/red.jpg';
    var cfgKey = bgMode === 'nomand' ? Math.round(bgCfg.intensity) : '';
    var key = bgMode + '|' + (track && track.id ? track.id : '') + '|' + cover + '|' + cfgKey + '|' + (bgMode === 'custom' ? customBg.length : 0);
    if (bgRenderedKey === key) return;
    var firstRender = !bgRenderedKey;
    bgRenderedKey = key;
    if (bgMode === 'geometric' || bgMode === 'still') {
      scene.innerHTML = '';
    } else if (bgMode === 'sora') {
      scene.innerHTML = buildStarfieldSvg();
    } else if (bgMode === 'latent') {
      scene.innerHTML = '<div class="ls-latent-mesh"></div><div class="ls-latent-dots"></div><div class="ls-latent-ribbon r1"></div><div class="ls-latent-ribbon r2"></div>';
    } else if (bgMode === 'monet') {
      var murl = cover || fallback;
      scene.innerHTML = '<img class="ls-bg-photo" src="' + escHtml(murl) + '" alt="" decoding="async" onerror="this.onerror=null;this.src=\'' + fallback + '\'"><div class="ls-monet-wash"></div><div class="ls-monet-split"></div>';
    } else if (bgMode === 'nomand') {
      var rurl = cover || fallback;
      scene.innerHTML = '<img class="ls-bg-photo ls-roam-photo" src="' + escHtml(rurl) + '" alt="" decoding="async" onerror="this.onerror=null;this.src=\'' + fallback + '\'">' +
        '<div class="ls-roam-wash"></div><div class="ls-roam-glow g1"></div><div class="ls-roam-glow g2"></div>' +
        '<div class="ls-roam-band b1"></div><div class="ls-roam-band b2"></div>';
    } else if (bgMode === 'custom') {
      if (customBg) scene.innerHTML = '<img class="ls-bg-photo ls-bg-custom" src="' + escHtml(customBg) + '" alt="" decoding="async">';
      else scene.innerHTML = '';
    }
    if (!firstRender) pulseScene();
  }

  function closeAllPops(except) {
    if (except !== 'tune') toggleTunePanel(false);
    if (except !== 'bg') toggleBgPanel(false);
    if (except !== 'color') toggleColorPanel(false);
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
    if (open) renderBgTune();
  }
  function updateBgUI() {
    if (els.bgBtn) {
      els.bgBtn.setAttribute('aria-label', '切换随听模式背景与参数，当前：' + bgName(bgMode));
      els.bgBtn.setAttribute('title', '背景：' + bgName(bgMode));
    }
    if (!els.bgPop) return;
    var cards = els.bgPop.querySelectorAll('[data-ls-bg]');
    for (var i = 0; i < cards.length; i++) {
      cards[i].classList.toggle('active', cards[i].getAttribute('data-ls-bg') === bgMode);
    }
    var upload = $('ls-bg-upload');
    if (upload) upload.textContent = customBg ? '更换自定义图' : '上传自定义图';
    var clear = $('ls-bg-clear');
    if (clear) clear.classList.toggle('hidden', !customBg);
  }
  function setBackground(id) {
    var next = normalizeBg(id);
    if (next === 'custom' && !customBg) {
      if (els.bgFile) { try { els.bgFile.value = ''; els.bgFile.click(); } catch (_) {} }
      return;
    }
    bgMode = next;
    safeSet(BG_KEY, bgMode);
    bgRenderedKey = '';
    if (root) root.setAttribute('data-bg', bgMode);
    updateBgUI();
    renderBgTune();
    syncBackground(getTrack());
    toggleBgPanel(false);
    lastAnimKey = ''; // 切背景后下一次同步应用柔和过渡
  }

  function bgTuneRow(label, key, val, min, max, unit) {
    return '<label class="ls-range-row"><span>' + label + '</span><input type="range" data-bg-cfg="' + key + '" min="' + min + '" max="' + max + '" value="' + val + '" /><em>' + val + (unit || '') + '</em></label>';
  }
  function renderBgTune() {
    var box = $('ls-bg-tune');
    if (!box) return;
    var rows = bgTuneRow('遮罩浓度', 'mask', Math.round(bgCfg.mask), 0, 100, '%');
    if (bgMode === 'geometric') rows += bgTuneRow('几何强度', 'intensity', Math.round(bgCfg.intensity), 10, 100, '%');
    if (bgMode === 'sora') rows += bgTuneRow('星点亮度', 'intensity', Math.round(bgCfg.intensity), 10, 100, '%');
    if (bgMode === 'latent') {
      rows += bgTuneRow('渐变强度', 'intensity', Math.round(bgCfg.intensity), 10, 100, '%');
      rows += bgTuneRow('点阵强度', 'dots', Math.round(bgCfg.dots), 0, 100, '%');
    }
    if (bgMode === 'monet') {
      rows += bgTuneRow('斜切位置', 'split', Math.round(bgCfg.split), 25, 85, '%');
      rows += '<button type="button" class="ls-toggle-row' + (bgCfg.keepColor ? ' on' : '') + '" data-bg-toggle="keepColor"><span>保留封面原色</span><i></i></button>';
    }
    if (bgMode === 'nomand') {
      rows += bgTuneRow('氛围强度', 'intensity', Math.round(bgCfg.intensity), 10, 100, '%');
    }
    box.innerHTML = '<div class="ls-bg-tune-title">当前背景参数</div>' + rows;
    var upload = $('ls-bg-upload');
    if (upload) upload.textContent = customBg ? '更换自定义图' : '上传自定义图';
    var clear = $('ls-bg-clear');
    if (clear) clear.classList.toggle('hidden', !customBg);
  }
  function setBgCfg(key, val) {
    if (key === 'keepColor') bgCfg.keepColor = !!val;
    else {
      var ranges = { mask: [0, 100], intensity: [10, 100], dots: [0, 100], split: [25, 85], pixel: [0, 100] };
      var r = ranges[key];
      if (!r) return;
      bgCfg[key] = num(val, bgCfg[key], r[0], r[1]);
    }
    saveJson(BG_CFG_KEY, bgCfg);
    bgRenderedKey = '';
    applyBgConfigVars();
    syncBackground(getTrack());
  }
  function commitCustomBg(dataUrl) {
    if (!dataUrl) { showStageHint('图片读取失败，请换一张试试'); return; }
    customBg = dataUrl;
    if (!safeSet(CUSTOM_BG_KEY, customBg)) {
      // 存储空间不足时再压一次
      customBg = '';
      showStageHint('图片太大，请选择小一些的图片');
      return;
    }
    bgMode = 'custom';
    safeSet(BG_KEY, bgMode);
    bgRenderedKey = '';
    if (root) root.setAttribute('data-bg', bgMode);
    updateBgUI();
    renderBgTune();
    syncBackground(getTrack());
    showStageHint('已应用自定义背景');
  }
  function clearCustomBg() {
    customBg = '';
    try { localStorage.removeItem(CUSTOM_BG_KEY); } catch (_) {}
    if (bgMode === 'custom') { bgMode = 'monet'; safeSet(BG_KEY, bgMode); }
    bgRenderedKey = '';
    if (root) root.setAttribute('data-bg', bgMode);
    updateBgUI();
    renderBgTune();
    syncBackground(getTrack());
    showStageHint('已清除自定义背景');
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
        '<div class="ls-mask" id="ls-mask"></div>' +
        '<div class="ls-vignette"></div>' +
      '</div>' +
      '<header class="ls-top">' +
        '<button type="button" class="ls-round-btn" id="ls-back" aria-label="退出随听模式">' + icon('back') + '</button>' +
        '<div class="ls-track-meta"><b id="ls-title">随听音乐</b><span id="ls-artist"></span></div>' +
        '<button type="button" class="ls-round-btn ls-top-btn" id="ls-queue-btn" aria-label="播放队列拼贴" title="播放队列拼贴">' + icon('queue') + '</button>' +
        '<button type="button" class="ls-round-btn ls-top-btn" id="ls-tune-btn" aria-label="歌词页设置" title="歌词页设置" aria-expanded="false" aria-controls="ls-tune-pop">' + icon('tune') + '</button>' +
      '</header>' +
      '<div class="ls-themes" id="ls-themes" role="tablist" aria-label="歌词动画样式"></div>' +
      '<div class="ls-color-pop hidden" id="ls-color-pop" role="dialog" aria-label="自定义字体颜色">' +
        '<div class="ls-panel-head"><div class="ls-color-title">字体颜色</div><button type="button" class="ls-panel-x" data-close-pop="color" aria-label="关闭">×</button></div>' +
        '<div class="ls-color-presets" id="ls-color-presets">' +
          COLOR_PRESETS.map(function (p) { return '<button type="button" class="ls-color-swatch" data-ls-color="' + p.value + '" aria-label="' + p.name + '" title="' + p.name + '" style="--sw:' + p.value + '"></button>'; }).join('') +
        '</div>' +
        '<button type="button" class="ls-toggle-row" id="ls-auto-color"><span>跟随封面取色</span><i></i></button>' +
        '<div class="ls-color-row">' +
          '<label class="ls-color-custom"><input type="color" id="ls-color-input" aria-label="自定义颜色" /><span class="ls-color-pick-dot">+</span><em>自定义颜色</em></label>' +
          '<button type="button" class="ls-color-reset" id="ls-color-reset">跟随主题</button>' +
        '</div>' +
      '</div>' +
      '<div class="ls-bg-pop hidden" id="ls-bg-pop" role="dialog" aria-label="随听模式背景与参数">' +
        '<div class="ls-panel-head"><div class="ls-bg-title">背景与样式</div><button type="button" class="ls-panel-x" data-close-pop="bg" aria-label="关闭">×</button></div>' +
        '<div class="ls-bg-grid">' +
          BG_MODES.map(function (b) {
            return '<button type="button" class="ls-bg-card" data-ls-bg="' + b.id + '" aria-label="' + b.name + '">' +
              '<span class="ls-bg-thumb t-' + b.id + '"><span class="ls-bg-check" aria-hidden="true">✓</span></span>' +
              '<span class="ls-bg-name">' + b.name + '</span>' +
            '</button>';
          }).join('') +
        '</div>' +
        '<div class="ls-bg-tune" id="ls-bg-tune"></div>' +
        '<div class="ls-custom-bg-row">' +
          '<button type="button" class="ls-mini-btn" id="ls-bg-upload">上传自定义图</button>' +
          '<button type="button" class="ls-mini-btn hidden" id="ls-bg-clear">清除</button>' +
        '</div>' +
      '</div>' +
      '<div class="ls-tune-pop hidden" id="ls-tune-pop" role="dialog" aria-label="歌词页设置">' +
        '<div class="ls-panel-head"><div class="ls-bg-title">歌词页设置</div><button type="button" class="ls-panel-x" data-close-pop="tune" aria-label="关闭">×</button></div>' +
        '<div id="ls-tune-body"></div>' +
      '</div>' +
      '<main class="ls-stage" id="ls-stage" data-theme="lumi"></main>' +
      '<footer class="ls-bottom">' +
        '<div class="ls-subs"><div class="ls-trans" id="ls-trans"></div><div class="ls-next" id="ls-next-line"></div></div>' +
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
      '</footer>' +
      '<section class="ls-lattice hidden" id="ls-lattice" aria-hidden="true">' +
        '<div class="lt-veil"></div><div class="lt-vignette"></div>' +
        '<header class="lt-head">' +
          '<button type="button" class="ls-round-btn" id="lt-back" aria-label="返回随听模式">' + icon('back') + '</button>' +
          '<div class="lt-title"><b>播放队列</b><span id="lt-count"></span></div>' +
          '<button type="button" class="ls-round-btn" id="lt-tune-btn" aria-label="拼贴设置" aria-expanded="false">' + icon('gear') + '</button>' +
        '</header>' +
        '<div class="lt-tune hidden" id="lt-tune">' +
          '<label class="ls-range-row"><span>边缘暗角</span><input type="range" id="lt-vig" min="0" max="100" value="' + latticeCfg.vignette + '" /><em>' + latticeCfg.vignette + '%</em></label>' +
          '<label class="ls-range-row"><span>海报叠色</span><input type="range" id="lt-ov" min="0" max="100" value="' + latticeCfg.overlay + '" /><em>' + latticeCfg.overlay + '%</em></label>' +
        '</div>' +
        '<div class="lt-grid" id="lt-grid"></div>' +
      '</section>' +
      '<input type="file" id="ls-bg-file" accept="image/*" style="display:none" />' +
      '<input type="file" id="ls-portrait-file" accept="image/*" style="display:none" />';
    document.body.appendChild(root);

    els.title = $('ls-title');
    els.artist = $('ls-artist');
    els.stage = $('ls-stage');
    els.bgScene = $('ls-bg-scene');
    els.trans = $('ls-trans');
    els.next = $('ls-next-line');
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
    els.tuneBtn = $('ls-tune-btn');
    els.tunePop = $('ls-tune-pop');
    els.bgFile = $('ls-bg-file');
    els.portraitFile = $('ls-portrait-file');
    els.lattice = $('ls-lattice');
    els.ltGrid = $('lt-grid');

    var html = '';
    for (var i = 0; i < THEMES.length; i++) {
      html += '<button type="button" class="ls-theme-pill" data-ls-theme="' + THEMES[i].id + '" role="tab">' + THEMES[i].name + '</button>';
    }
    var tools = '<button type="button" class="ls-bg-btn" id="ls-bg-btn" aria-label="切换随听模式背景" aria-expanded="false" aria-controls="ls-bg-pop">' + icon('bg') + '<span>背景</span></button>' +
      '<button type="button" class="ls-color-btn" id="ls-color-btn" aria-label="自定义字体颜色" aria-expanded="false" aria-controls="ls-color-pop"><span class="ls-color-dot" aria-hidden="true"></span></button>';
    els.themes.innerHTML = '<div class="ls-theme-scroll" id="ls-theme-scroll" role="presentation">' + html + '</div><div class="ls-theme-tools">' + tools + '</div>';
    els.bgBtn = $('ls-bg-btn');
    els.colorBtn = $('ls-color-btn');

    els.themes.addEventListener('click', function (e) {
      var bgBtn = e.target.closest('#ls-bg-btn');
      if (bgBtn) {
        e.stopPropagation();
        var willOpen = els.bgPop.classList.contains('hidden');
        closeAllPops('bg');
        toggleBgPanel(willOpen);
        updateBgUI();
        return;
      }
      var cb = e.target.closest('#ls-color-btn');
      if (cb) {
        e.stopPropagation();
        var willOpenC = els.colorPop.classList.contains('hidden');
        closeAllPops('color');
        toggleColorPanel(willOpenC);
        return;
      }
      var b = e.target.closest('[data-ls-theme]');
      if (!b) return;
      closeAllPops();
      setTheme(b.getAttribute('data-ls-theme'));
    });

    els.bgPop.addEventListener('click', function (e) {
      e.stopPropagation();
      var closeBtn = e.target.closest('[data-close-pop]');
      if (closeBtn) { toggleBgPanel(false); return; }
      var card = e.target.closest('[data-ls-bg]');
      if (card) { setBackground(card.getAttribute('data-ls-bg')); return; }
      if (e.target.closest('#ls-bg-upload')) { triggerFile(els.bgFile); return; }
      if (e.target.closest('#ls-bg-clear')) { clearCustomBg(); return; }
      var tg = e.target.closest('[data-bg-toggle]');
      if (tg) {
        var key = tg.getAttribute('data-bg-toggle');
        var cur = key === 'keepColor' ? bgCfg.keepColor : false;
        setBgCfg(key, !cur);
        tg.classList.toggle('on', !cur);
        return;
      }
    });
    els.bgPop.addEventListener('input', function (e) {
      var inp = e.target.closest ? e.target.closest('[data-bg-cfg]') : null;
      if (!inp) return;
      var key = inp.getAttribute('data-bg-cfg');
      var val = Number(inp.value);
      var em = inp.parentNode ? inp.parentNode.querySelector('em') : null;
      if (em) em.textContent = val + '%';
      setBgCfg(key, val);
    });

    els.colorPop.addEventListener('click', function (e) {
      e.stopPropagation();
      var closeBtn = e.target.closest('[data-close-pop]');
      if (closeBtn) { toggleColorPanel(false); return; }
      var sw = e.target.closest('[data-ls-color]');
      if (sw) {
        setCustomColor(sw.getAttribute('data-ls-color'));
        toggleColorPanel(false);
        return;
      }
      if (e.target.closest('#ls-auto-color')) {
        setAutoColor(!autoColor);
        return;
      }
      if (e.target.closest('#ls-color-reset')) {
        resetColor();
        toggleColorPanel(false);
      }
    });
    els.colorPop.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'ls-color-input') {
        var v = normHex(e.target.value);
        if (v) setCustomColor(v);
      }
    });

    els.tunePop.addEventListener('click', function (e) {
      e.stopPropagation();
      var closeBtn = e.target.closest('[data-close-pop]');
      if (closeBtn) { toggleTunePanel(false); return; }
      var choice = e.target.closest('[data-tune-choice]');
      if (choice) {
        var key = choice.getAttribute('data-tune-choice');
        var val = choice.getAttribute('data-tune-val');
        if (key === 'shape' && (val === 'square' || val === 'rect')) setMonetShape(val);
        else if (key === 'mirror') setMonetMirror(!monetCfg.mirror);
        else if (key === 'keyword') setMonetKeyword(!monetCfg.keyword);
        renderTunePanel();
        return;
      }
      if (e.target.closest('#ls-monet-reset-pos')) { resetMonetPos(); return; }
      if (e.target.closest('#ls-monet-upload')) { triggerFile(els.portraitFile); return; }
      if (e.target.closest('#ls-monet-clear')) { clearMonetPortrait(); return; }
      if (e.target.closest('#ls-tune-reset')) { resetStageCfg(); return; }
      var tg = e.target.closest('[data-tune-toggle]');
      if (tg) {
        var k = tg.getAttribute('data-tune-toggle');
        if (k in stageCfg) {
          stageCfg[k] = !stageCfg[k];
          saveJson(STAGE_CFG_KEY, stageCfg);
          applyStageCfgVars();
          tg.classList.toggle('on', !!stageCfg[k]);
        }
      }
    });
    els.tunePop.addEventListener('input', function (e) {
      var inp = e.target.closest ? e.target.closest('[data-tune-range]') : null;
      if (!inp) return;
      var key = inp.getAttribute('data-tune-range');
      var val = Number(inp.value);
      var em = inp.parentNode ? inp.parentNode.querySelector('em') : null;
      var unitTxt = (key === 'monetScale' || key === 'transOpacity' || key === 'nextOpacity') ? '%' : 'px';
      if (em) em.textContent = val + unitTxt;
      if (key === 'monetScale') {
        monetCfg.scale = num(val / 100, 1, 0.8, 1.3);
        saveJson(MONET_KEY, monetCfg);
        applyMonetVars();
      } else if (key in stageCfg) {
        stageCfg[key] = num(val, stageCfg[key], 0, 1000);
        saveJson(STAGE_CFG_KEY, stageCfg);
        applyStageCfgVars();
      }
    });
    els.tunePop.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'ls-monet-desc') {
        monetCfg.desc = String(e.target.value || '').trim().slice(0, 36);
        saveJson(MONET_KEY, monetCfg);
        if (theme === 'monet') { view.theme = ''; view.lineIdx = -2; if (stageOpen) syncStage(true); }
      }
    });

    if (els.bgFile) els.bgFile.addEventListener('change', function () {
      var f = els.bgFile.files && els.bgFile.files[0];
      if (!f) return;
      if (!/^image\//.test(f.type || '')) { showStageHint('请选择图片文件'); els.bgFile.value = ''; return; }
      readImageFile(f, 1280, 0.82, function (url) { commitCustomBg(url); });
      els.bgFile.value = '';
    });
    if (els.portraitFile) els.portraitFile.addEventListener('change', function () {
      var f = els.portraitFile.files && els.portraitFile.files[0];
      if (!f) return;
      if (!/^image\//.test(f.type || '')) { showStageHint('请选择图片文件'); els.portraitFile.value = ''; return; }
      readImageFile(f, 900, 0.82, function (url) {
        if (!url) { showStageHint('图片读取失败，请换一张试试'); return; }
        if (!safeSet(MONET_PORTRAIT_KEY, url)) { showStageHint('图片太大，请选择小一些的图片'); return; }
        monetPortrait = url;
        showStageHint('已更换莫奈封面图');
        if (theme === 'monet' && stageOpen) { view.theme = ''; view.lineIdx = -2; syncStage(true); }
        renderTunePanel();
      });
      els.portraitFile.value = '';
    });

    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (els.colorPop && !els.colorPop.classList.contains('hidden') && !t.closest('#ls-color-pop') && !t.closest('#ls-color-btn')) toggleColorPanel(false);
      if (els.bgPop && !els.bgPop.classList.contains('hidden') && !t.closest('#ls-bg-pop') && !t.closest('#ls-bg-btn')) toggleBgPanel(false);
      if (els.tunePop && !els.tunePop.classList.contains('hidden') && !t.closest('#ls-tune-pop') && !t.closest('#ls-tune-btn')) toggleTunePanel(false);
    });

    $('ls-back').addEventListener('click', close);
    $('ls-queue-btn').addEventListener('click', function (e) { e.stopPropagation(); closeAllPops(); openQueue(); });
    $('ls-tune-btn').addEventListener('click', function (e) {
      e.stopPropagation();
      var willOpen = els.tunePop.classList.contains('hidden');
      closeAllPops('tune');
      toggleTunePanel(willOpen);
    });
    $('ls-play').addEventListener('click', function () { try { opts.playPause && opts.playPause(); } catch (_) {} setTimeout(function () { syncStage(false); }, 60); });
    $('ls-prev').addEventListener('click', function () { try { opts.prev && opts.prev(); } catch (_) {} });
    $('ls-next').addEventListener('click', function () {
      if (latticeOpen) { try { opts.next && opts.next(); } catch (_) {} closeQueue(); return; }
      try { opts.next && opts.next(); } catch (_) {}
    });
    if (els.like) els.like.addEventListener('click', function () {
      try { opts.toggleLike && opts.toggleLike(); } catch (_) {}
      setTimeout(function () { try { syncStage(false); } catch (_) {} }, 40);
    });

    // 轻点歌词空白区域：隐藏 / 显示控制栏（沉浸模式）
    els.stage.addEventListener('click', function (e) {
      if (!stageOpen || !stageCfg.tapHide) return;
      if (e.target && e.target.closest && e.target.closest('button, input, label, a, .ls-monet-art')) return;
      if (monetMoved) { monetMoved = false; return; }
      toggleImmersive();
    });

    // 队列拼贴交互
    if (els.lattice) {
      $('lt-back').addEventListener('click', function (e) { e.stopPropagation(); closeQueue(); });
      $('lt-tune-btn').addEventListener('click', function (e) {
        e.stopPropagation();
        var box = $('lt-tune');
        if (!box) return;
        var open = box.classList.contains('hidden');
        box.classList.toggle('hidden', !open);
        $('lt-tune-btn').setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      var ltGrid = els.ltGrid;
      ltGrid.addEventListener('click', function (e) {
        var card = e.target.closest('[data-lt-id]');
        if (!card) return;
        var id = card.getAttribute('data-lt-id');
        var tr = getTrack();
        if (tr && id === tr.id) { closeQueue(); return; }
        try { opts.playQueueTrack && opts.playQueueTrack(id); } catch (_) {}
        setTimeout(function () { if (latticeOpen) syncLattice(true, true); }, 180);
      });
      var ltTouch = null;
      ltGrid.addEventListener('touchstart', function (e) {
        if (!e.touches || e.touches.length !== 1) return;
        ltTouch = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now() };
      }, { passive: true });
      ltGrid.addEventListener('touchend', function (e) {
        if (!ltTouch || !e.changedTouches || !e.changedTouches[0]) return;
        var dx = e.changedTouches[0].clientX - ltTouch.x;
        var dy = e.changedTouches[0].clientY - ltTouch.y;
        var dt = Date.now() - ltTouch.at;
        ltTouch = null;
        if (dt > 520 || Math.abs(dx) < 56 || Math.abs(dy) > Math.abs(dx) * 0.7) return;
        if (dx < 0) {
          try { opts.next && opts.next(); } catch (_) {}
          showStageHint('下一首');
        } else {
          try { opts.prev && opts.prev(); } catch (_) {}
          showStageHint('上一首');
        }
        setTimeout(function () { if (latticeOpen) syncLattice(true, true); }, 220);
      }, { passive: true });
      var ltRange = function (id, key, unit) {
        var inp = $(id);
        if (!inp) return;
        inp.addEventListener('input', function () {
          latticeCfg[key] = num(inp.value, latticeCfg[key], 0, 100);
          saveJson(LATTICE_KEY, latticeCfg);
          var em = inp.parentNode ? inp.parentNode.querySelector('em') : null;
          if (em) em.textContent = Math.round(latticeCfg[key]) + '%';
          applyLatticeVars();
        });
      };
      ltRange('lt-vig', 'vignette');
      ltRange('lt-ov', 'overlay');
    }

    bindSeek(els.seek);
    buildShapes();
    applyBgConfigVars();
    applyStageCfgVars();
    applyMonetVars();
    applyLatticeVars();
    syncThemeButtons();
    updateBgUI();
    updateColorUI();
  }
  function triggerFile(inp) {
    if (!inp) return;
    try { inp.value = ''; inp.click(); } catch (_) {}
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
    if (sub) sub.textContent = '当前：' + themeName(theme) + ' · 进入随听模式（手机 / 电脑）';
  }

  function defaultAccentForTheme(id) {
    return id === 'cadenza' ? '#ff9ecb' : '#ffd166';
  }
  function currentAccentBase() {
    if (autoColor) return autoAccent || customColor || defaultAccentForTheme(theme);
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
    var hasCustom = !!customColor;
    var autoOn = !!autoColor;
    var dot = els.colorBtn.querySelector('.ls-color-dot');
    if (dot) dot.style.background = (hasCustom || autoOn) ? base : '';
    els.colorBtn.classList.toggle('custom', hasCustom || (autoOn && !!autoAccent));
    els.colorBtn.setAttribute('aria-label', hasCustom ? '自定义字体颜色 ' + customColor : (autoOn ? '跟随封面取色' : '自定义字体颜色'));
    if (els.colorPop) {
      var items = els.colorPop.querySelectorAll('[data-ls-color]');
      for (var i = 0; i < items.length; i++) {
        items[i].classList.toggle('active', !autoOn && hasCustom && items[i].getAttribute('data-ls-color').toLowerCase() === customColor);
      }
      var autoBtn = els.colorPop.querySelector('#ls-auto-color');
      if (autoBtn) autoBtn.classList.toggle('on', autoOn);
    }
    if (els.colorInput) els.colorInput.value = base;
    if (els.colorReset) els.colorReset.classList.toggle('is-default', !hasCustom && !autoOn);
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
    if (customColor || autoColor) {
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
    if (customColor) {
      autoColor = false;
      safeSet(AUTO_COLOR_KEY, '0');
    }
    safeSet(COLOR_KEY, customColor);
    applyAccentVars();
    if (stageOpen) { view.theme = ''; syncStage(true); }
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
    if (els.tunePop && !els.tunePop.classList.contains('hidden')) renderTunePanel();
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
    if (theme === 'monet') {
      if (monetCfg.keyword) { if (u.wkey) sc = Math.max(sc, 1.16); }
      else sc = 1;
      jag *= 0.55;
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
    if (els.stage) {
      els.stage.setAttribute('data-theme', theme);
      els.stage.innerHTML = '<div class="ls-empty">' + (spinner ? '<span class="ls-spin"></span>' : '') + '<span>' + escHtml(text) + '</span></div>';
    }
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

  // ======================================================================
  // V1.5.0 新功能：舞台设置 / 莫奈版式 / 队列拼贴 / 自动取色 / 悬浮字幕样式
  // ======================================================================
  function applyStageCfgVars() {
    if (!root) return;
    root.style.setProperty('--ls-bar-h', Math.round(stageCfg.barHeight) + 'px');
    root.style.setProperty('--ls-trans-size', stageCfg.transSize + 'px');
    root.style.setProperty('--ls-trans-op', (stageCfg.transOpacity / 100).toFixed(3));
    root.style.setProperty('--ls-next-size', stageCfg.nextSize + 'px');
    root.style.setProperty('--ls-next-op', (stageCfg.nextOpacity / 100).toFixed(3));
    root.setAttribute('data-show-progress', stageCfg.showProgress ? '1' : '0');
    root.setAttribute('data-show-like', stageCfg.showLike ? '1' : '0');
    root.setAttribute('data-show-trans', stageCfg.showTrans ? '1' : '0');
    root.setAttribute('data-show-next', stageCfg.showNext ? '1' : '0');
    if (!stageCfg.tapHide) {
      immersive = false;
      root.classList.remove('immersive');
    }
  }
  function toggleImmersive(force) {
    if (!root) return;
    var on = typeof force === 'boolean' ? force : !root.classList.contains('immersive');
    if (on && !stageCfg.tapHide) return;
    immersive = on;
    root.classList.toggle('immersive', on);
  }

  // —— 莫奈海报版式 ——
  function applyMonetVars() {
    if (!root) return;
    root.style.setProperty('--ls-monet-scale', (monetCfg.scale || 1).toFixed(3));
    applyMonetLayout();
  }
  function applyMonetLayout() {
    if (!root) return;
    var stage = els.stage ? els.stage.querySelector('.ls-monet-stage') : null;
    if (!stage) return;
    stage.setAttribute('data-shape', monetCfg.shape === 'square' ? 'square' : 'rect');
    stage.setAttribute('data-mirror', monetCfg.mirror ? '1' : '0');
    stage.setAttribute('data-keyword', monetCfg.keyword ? '1' : '0');
    var art = stage.querySelector('.ls-monet-art');
    if (art) {
      var sc = num(monetCfg.scale, 1, 0.8, 1.3);
      art.style.transform = 'translate(' + Number(monetCfg.offsetX || 0).toFixed(1) + '%, ' + Number(monetCfg.offsetY || 0).toFixed(1) + '%) scale(' + sc.toFixed(3) + ')';
    }
    var img = stage.querySelector('.ls-monet-img');
    if (img) img.setAttribute('data-mirror', monetCfg.mirror ? '1' : '0');
    var desc = stage.querySelector('.ls-monet-desc');
    if (desc) desc.textContent = monetCfg.desc || 'NOW PLAYING';
  }
  function refreshMonet() {
    applyMonetVars();
    if (theme === 'monet' && stageOpen) {
      view.theme = ''; view.lineIdx = -2;
      syncStage(true);
    }
  }
  function setMonetShape(v) {
    monetCfg.shape = v === 'square' ? 'square' : 'rect';
    saveJson(MONET_KEY, monetCfg);
    refreshMonet();
  }
  function setMonetMirror(v) {
    monetCfg.mirror = !!v;
    saveJson(MONET_KEY, monetCfg);
    refreshMonet();
  }
  function setMonetKeyword(v) {
    monetCfg.keyword = !!v;
    saveJson(MONET_KEY, monetCfg);
    refreshMonet();
  }
  function resetMonetPos() {
    monetCfg.offsetX = 0; monetCfg.offsetY = 0; monetCfg.scale = 1;
    saveJson(MONET_KEY, monetCfg);
    applyMonetVars();
    renderTunePanel();
    showStageHint('已重置封面位置');
  }
  function clearMonetPortrait() {
    monetPortrait = '';
    try { localStorage.removeItem(MONET_PORTRAIT_KEY); } catch (_) {}
    refreshMonet();
    renderTunePanel();
    showStageHint('已清除莫奈封面图，改回歌曲封面');
  }
  function bindMonetDrag() {
    if (!els.stage) return;
    var art = els.stage.querySelector('.ls-monet-art');
    var stage = els.stage.querySelector('.ls-monet-stage');
    if (!art || !stage) return;
    var start = null;
    art.addEventListener('pointerdown', function (e) {
      start = { x: e.clientX, y: e.clientY, ox: monetCfg.offsetX, oy: monetCfg.offsetY };
      monetDragging = true;
      monetMoved = false;
      try { art.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
      e.stopPropagation();
    });
    art.addEventListener('pointermove', function (e) {
      if (!start) return;
      var r = stage.getBoundingClientRect();
      var dx = (e.clientX - start.x) / Math.max(1, r.width) * 100;
      var dy = (e.clientY - start.y) / Math.max(1, r.height) * 100;
      if (Math.abs(dx) + Math.abs(dy) > 0.35) monetMoved = true;
      monetCfg.offsetX = clamp(start.ox + dx, -34, 34);
      monetCfg.offsetY = clamp(start.oy + dy, -26, 26);
      applyMonetLayout();
    });
    var end = function () {
      if (!start) return;
      start = null;
      monetDragging = false;
      saveJson(MONET_KEY, monetCfg);
      setTimeout(function () { monetMoved = false; }, 60);
    };
    art.addEventListener('pointerup', end);
    art.addEventListener('pointercancel', end);
  }

  // —— 播放队列拼贴（Lattice）——
  function queueTracks() {
    var out = [];
    try { out = opts.getQueue ? opts.getQueue() : []; } catch (_) { out = []; }
    return Array.isArray(out) ? out.filter(Boolean) : [];
  }
  function layoutLattice() {
    if (!els.lattice) return;
    els.lattice.style.setProperty('--lt-vig', (latticeCfg.vignette / 100 * 0.88).toFixed(3));
    els.lattice.style.setProperty('--lt-ov', (latticeCfg.overlay / 100 * 0.72).toFixed(3));
  }
  function applyLatticeVars() {
    layoutLattice();
  }
  function syncLattice(force, scrollCur) {
    if (!els.lattice || !els.ltGrid) return;
    var list = queueTracks();
    var cur = getTrack();
    var curId = cur && cur.id ? String(cur.id) : '';
    var count = $('lt-count');
    if (count) count.textContent = list.length ? (list.length + ' 首' + (curId ? ' · 正在播放' : '')) : '';
    var idsKey = list.map(function (t) { return String(t.id || ''); }).join('|') + '|' + curId;
    if (force || idsKey !== latticeKey || !els.ltGrid.children.length) {
      latticeKey = idsKey;
      var html = '';
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        var isCur = curId && String(t.id) === curId;
        var cover = t.coverUrl || t.cover || '';
        if (isCur) {
          html += '<button type="button" class="lt-card lt-cur" data-lt-id="' + escHtml(t.id) + '">' +
            '<span class="lt-cover"><img src="' + escHtml(cover) + '" alt="" loading="eager" decoding="async" onerror="this.style.display=\'none\'"></span>' +
            '<span class="lt-cur-body">' +
              '<span class="lt-now-label">正在播放</span>' +
              '<span class="lt-now-title">' + escHtml(t.title || '未知歌曲') + '</span>' +
              '<span class="lt-now-artist">' + escHtml(t.artist || '') + '</span>' +
              '<span class="lt-now-line" id="lt-now-line"></span>' +
              '<span class="lt-now-tr" id="lt-now-tr"></span>' +
              '<span class="lt-now-bar"><i id="lt-now-fill"></i></span>' +
            '</span>' +
          '</button>';
        } else {
          html += '<button type="button" class="lt-card" data-lt-id="' + escHtml(t.id) + '">' +
            '<span class="lt-cover"><img src="' + escHtml(cover) + '" alt="" loading="lazy" decoding="async" onerror="this.style.display=\'none\'"></span>' +
            '<span class="lt-meta"><b>' + escHtml(t.title || '未知歌曲') + '</b><i>' + escHtml(t.artist || '') + '</i></span>' +
          '</button>';
        }
      }
      els.ltGrid.innerHTML = html || '<div class="lt-empty">播放队列是空的</div>';
      latticeLastLine = '';
      if (scrollCur) {
        var node = els.ltGrid.querySelector('.lt-cur');
        try { if (node && node.scrollIntoView) node.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
      }
    }
    applyLatticeVars();
    syncLatticeLive();
  }
  function syncLatticeLive() {
    if (!latticeOpen || !els.lattice) return;
    var cur = getTrack();
    if (!cur) return;
    var lines = getLines(cur);
    var t = getTime();
    var lyrT = getLyricTime(cur);
    var dur = getDuration();
    var idx = lines.length ? findLineIndex(lines, lyrT) : -1;
    var line = idx >= 0 ? lines[idx] : null;
    var loading = !cur.isVideo && (cur.lyricsState === 'loading' || !cur.lyricsState);
    var lineText = line ? String(line.text || '') : (cur.isVideo ? '视频音乐 · 暂无歌词' : (loading ? '歌词匹配中…' : '暂无歌词 · 好好听歌'));
    var trText = line ? String(line.tr || '') : '';
    var key = idx + '|' + lineText + '|' + trText;
    if (latticeLastLine !== key) {
      latticeLastLine = key;
      var elLine = $('lt-now-line');
      if (elLine) elLine.textContent = lineText;
      var elTr = $('lt-now-tr');
      if (elTr) { elTr.textContent = trText; elTr.classList.toggle('show', !!trText); }
    }
    var fill = $('lt-now-fill');
    if (fill) {
      var pct = dur > 0 ? clamp(t / dur, 0, 1) * 100 : 0;
      fill.style.width = pct.toFixed(1) + '%';
    }
  }
  function openQueue() {
    buildRoot();
    if (!stageOpen) open();
    if (!root) return;
    closeAllPops();
    latticeOpen = true;
    if (els.lattice) {
      els.lattice.classList.remove('hidden');
      els.lattice.setAttribute('aria-hidden', 'false');
      requestAnimationFrame(function () { if (els.lattice) els.lattice.classList.add('open'); });
    }
    latticeKey = '';
    syncLattice(true, true);
  }
  function closeQueue() {
    if (!latticeOpen) return;
    latticeOpen = false;
    if (els.lattice) {
      els.lattice.classList.remove('open');
      els.lattice.classList.add('hidden');
      els.lattice.setAttribute('aria-hidden', 'true');
    }
  }
  function isQueueOpen() { return latticeOpen; }

  // —— 歌词页设置面板 ——
  function toggleTunePanel(show) {
    if (!els.tunePop) return;
    var hidden = els.tunePop.classList.contains('hidden');
    var open = typeof show === 'boolean' ? show : hidden;
    els.tunePop.classList.toggle('hidden', !open);
    if (els.tuneBtn) {
      els.tuneBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      els.tuneBtn.classList.toggle('open', open);
    }
    if (open) renderTunePanel();
  }
  function tuneToggleRow(label, key) {
    return '<button type="button" class="ls-toggle-row' + (stageCfg[key] ? ' on' : '') + '" data-tune-toggle="' + key + '"><span>' + label + '</span><i></i></button>';
  }
  function tuneRangeRow(label, key, val, min, max, unit) {
    return '<label class="ls-range-row"><span>' + label + '</span><input type="range" data-tune-range="' + key + '" min="' + min + '" max="' + max + '" value="' + val + '" /><em>' + val + (unit || '') + '</em></label>';
  }
  function renderTunePanel() {
    var box = $('ls-tune-body');
    if (!box) return;
    var h = '<div class="ls-tune-sec"><div class="ls-tune-title">字幕</div>' +
      '<div class="ls-tune-toggles">' + tuneToggleRow('译文', 'showTrans') + tuneToggleRow('下一句预览', 'showNext') + tuneToggleRow('轻点空白隐藏控制栏', 'tapHide') + '</div>' +
      tuneRangeRow('译文字号', 'transSize', Math.round(stageCfg.transSize), 11, 18, 'px') +
      tuneRangeRow('译文浓度', 'transOpacity', Math.round(stageCfg.transOpacity), 40, 100, '%') +
      tuneRangeRow('下一句字号', 'nextSize', Math.round(stageCfg.nextSize), 10, 16, 'px') +
      tuneRangeRow('下一句浓度', 'nextOpacity', Math.round(stageCfg.nextOpacity), 30, 100, '%') +
      '</div>';
    h += '<div class="ls-tune-sec"><div class="ls-tune-title">底栏</div>' +
      '<div class="ls-tune-toggles">' + tuneToggleRow('显示进度条', 'showProgress') + tuneToggleRow('显示喜欢按钮', 'showLike') + '</div>' +
      tuneRangeRow('底栏高度', 'barHeight', Math.round(stageCfg.barHeight), 48, 88, 'px') +
      '</div>';
    if (theme === 'monet') {
      h += '<div class="ls-tune-sec"><div class="ls-tune-title">莫奈海报版式</div>' +
        '<div class="ls-choice-row">' +
          '<button type="button" class="ls-choice' + (monetCfg.shape === 'rect' ? ' active' : '') + '" data-tune-choice="shape" data-tune-val="rect">竖幅海报</button>' +
          '<button type="button" class="ls-choice' + (monetCfg.shape === 'square' ? ' active' : '') + '" data-tune-choice="shape" data-tune-val="square">方形封面</button>' +
        '</div>' +
        '<div class="ls-tune-toggles">' +
          '<button type="button" class="ls-toggle-row' + (monetCfg.mirror ? ' on' : '') + '" data-tune-choice="mirror"><span>镜像翻转</span><i></i></button>' +
          '<button type="button" class="ls-toggle-row' + (monetCfg.keyword ? ' on' : '') + '" data-tune-choice="keyword"><span>关键词放大</span><i></i></button>' +
        '</div>' +
        tuneRangeRow('封面大小', 'monetScale', Math.round(monetCfg.scale * 100), 80, 130, '%') +
        '<label class="ls-tune-field"><span>海报短句</span><input type="text" id="ls-monet-desc" maxlength="36" value="' + escHtml(monetCfg.desc) + '" placeholder="NOW PLAYING" /></label>' +
        '<div class="ls-tune-btns">' +
          '<button type="button" class="ls-mini-btn" id="ls-monet-upload">' + (monetPortrait ? '更换封面图' : '上传封面图') + '</button>' +
          '<button type="button" class="ls-mini-btn' + (monetPortrait ? '' : ' hidden') + '" id="ls-monet-clear">清除封面图</button>' +
          '<button type="button" class="ls-mini-btn" id="ls-monet-reset-pos">重置位置</button>' +
        '</div>' +
        '<div class="ls-tune-tip">在左侧舞台拖动右侧封面，可微调位置</div>' +
        '</div>';
    }
    h += '<button type="button" class="ls-tune-reset" id="ls-tune-reset">恢复默认字幕设置</button>';
    box.innerHTML = h;
  }
  function resetStageCfg() {
    stageCfg = {
      barHeight: 62, showProgress: true, showLike: true, tapHide: true,
      showTrans: true, transSize: 13, transOpacity: 90,
      showNext: true, nextSize: 12, nextOpacity: 70
    };
    saveJson(STAGE_CFG_KEY, stageCfg);
    applyStageCfgVars();
    renderTunePanel();
    if (stageOpen) syncStage(true);
    showStageHint('字幕设置已恢复默认');
  }

  // —— 跟随封面自动取色 / 恢复主题色 ——
  function setAutoColor(on) {
    autoColor = !!on;
    safeSet(AUTO_COLOR_KEY, autoColor ? '1' : '0');
    if (autoColor) ensureAutoAccent(getTrack());
    applyAccentVars();
    if (stageOpen) { view.theme = ''; syncStage(true); }
  }
  function resetColor() {
    customColor = '';
    autoColor = false;
    autoAccent = '';
    autoAccentUrl = '';
    try { localStorage.removeItem(COLOR_KEY); localStorage.removeItem(AUTO_COLOR_KEY); } catch (_) {}
    applyAccentVars();
    if (stageOpen) { view.theme = ''; syncStage(true); }
  }

  // —— 悬浮歌词字幕样式（安卓原生悬浮条）——
  function floatStyleSp() { return Math.round(15 + floatStyle.font / 100 * 15); }
  function saveFloatStyle() { saveJson(FLOAT_STYLE_KEY, floatStyle); }
  function pushFloatStyle(now) {
    if (!hasAndroidBridge()) return '';
    var payload = JSON.stringify({
      font: Math.round(floatStyle.font),
      alpha: Math.round(floatStyle.alpha),
      color: normHex(floatStyle.color) || '#ffd166',
      mode: (floatStyle.mode === 'pill' || floatStyle.mode === 'big') ? floatStyle.mode : 'card'
    });
    if (now) {
      clearTimeout(floatStylePushTimer);
      var res = callNative('style', payload);
      // 双通道：样式也随实时 update 一起下发，避免个别机型 startService 的样式指令被拦截
      try { pushNative(false, true); } catch (_) {}
      return res;
    }
    clearTimeout(floatStylePushTimer);
    floatStylePushTimer = setTimeout(function () {
      callNative('style', payload);
      try { pushNative(false, true); } catch (_) {}
    }, 70);
    return 'ok';
  }
  function renderFloatStyleUI() {
    var font = $('float-style-font'), alpha = $('float-style-alpha');
    var fontVal = $('float-style-font-val'), alphaVal = $('float-style-alpha-val');
    var colors = $('float-style-colors'), colorInp = $('float-style-color');
    var preview = $('float-style-preview'), previewSub = $('float-style-preview-sub');
    var modes = $('float-style-modes');
    var mode = (floatStyle.mode === 'pill' || floatStyle.mode === 'big') ? floatStyle.mode : 'card';
    if (modes) {
      var mbs = modes.querySelectorAll('[data-float-mode]');
      for (var mi = 0; mi < mbs.length; mi++) mbs[mi].classList.toggle('active', mbs[mi].getAttribute('data-float-mode') === mode);
    }
    if (colors && !colors.children.length) {
      colors.innerHTML = COLOR_PRESETS.map(function (p) {
        return '<button type="button" class="ls-color-swatch" data-float-color="' + p.value + '" aria-label="' + p.name + '" title="' + p.name + '" style="--sw:' + p.value + '"></button>';
      }).join('');
      colors.addEventListener('click', function (e) {
        var sw = e.target.closest ? e.target.closest('[data-float-color]') : null;
        if (!sw) return;
        floatStyle.color = normHex(sw.getAttribute('data-float-color')) || '#ffd166';
        saveFloatStyle(); renderFloatStyleUI(); pushFloatStyle(true);
      });
    }
    if (font) font.value = Math.round(floatStyle.font);
    if (alpha) alpha.value = Math.round(floatStyle.alpha);
    if (fontVal) fontVal.textContent = floatStyleSp() + 'sp';
    if (alphaVal) alphaVal.textContent = Math.round(floatStyle.alpha) + '%';
    if (colors) {
      var items = colors.querySelectorAll('[data-float-color]');
      for (var i = 0; i < items.length; i++) items[i].classList.toggle('active', items[i].getAttribute('data-float-color').toLowerCase() === floatStyle.color);
    }
    if (colorInp) colorInp.value = floatStyle.color;
    if (preview) {
      preview.setAttribute('data-mode', mode);
      preview.style.color = floatStyle.color;
      preview.style.opacity = (floatStyle.alpha / 100).toFixed(2);
      var sp = floatStyleSp();
      var pvSize = mode === 'pill' ? Math.min(21, Math.round(sp * 0.88)) : (mode === 'big' ? Math.min(32, Math.round(sp * 1.24)) : Math.min(30, sp));
      preview.style.fontSize = pvSize + 'px';
    }
    if (previewSub) previewSub.style.opacity = (0.5 * floatStyle.alpha / 100).toFixed(2);
  }
  function bindFloatStyleUI() {
    var btn = $('settings-float-style');
    var modal = $('modal-float-style');
    if (btn && !btn._lsBound) {
      btn._lsBound = true;
      btn.addEventListener('click', function () {
        if (!modal) return;
        modal.classList.remove('hidden');
        renderFloatStyleUI();
      });
    }
    var modes = $('float-style-modes');
    if (modes && !modes._lsBound) {
      modes._lsBound = true;
      modes.addEventListener('click', function (e) {
        var mb = e.target.closest ? e.target.closest('[data-float-mode]') : null;
        if (!mb) return;
        var m = mb.getAttribute('data-float-mode');
        floatStyle.mode = (m === 'pill' || m === 'big') ? m : 'card';
        saveFloatStyle(); renderFloatStyleUI(); pushFloatStyle(true);
      });
    }
    var font = $('float-style-font');
    if (font && !font._lsBound) {
      font._lsBound = true;
      font.addEventListener('input', function () {
        floatStyle.font = num(font.value, 27, 0, 100);
        saveFloatStyle(); renderFloatStyleUI(); pushFloatStyle(false);
      });
      font.addEventListener('change', function () { pushFloatStyle(true); });
    }
    var alpha = $('float-style-alpha');
    if (alpha && !alpha._lsBound) {
      alpha._lsBound = true;
      alpha.addEventListener('input', function () {
        floatStyle.alpha = num(alpha.value, 100, 25, 100);
        saveFloatStyle(); renderFloatStyleUI(); pushFloatStyle(false);
      });
      alpha.addEventListener('change', function () { pushFloatStyle(true); });
    }
    var colorInp = $('float-style-color');
    if (colorInp && !colorInp._lsBound) {
      colorInp._lsBound = true;
      colorInp.addEventListener('input', function () {
        var v = normHex(colorInp.value);
        if (!v) return;
        floatStyle.color = v;
        saveFloatStyle(); renderFloatStyleUI(); pushFloatStyle(false);
      });
      colorInp.addEventListener('change', function () { pushFloatStyle(true); });
    }
    var reset = $('float-style-reset');
    if (reset && !reset._lsBound) {
      reset._lsBound = true;
      reset.addEventListener('click', function () {
        floatStyle = { font: 27, alpha: 100, color: '#ffd166', mode: 'card' };
        saveFloatStyle(); renderFloatStyleUI(); pushFloatStyle(true);
        toast('悬浮字幕样式已恢复默认');
      });
    }
  }
  function openFloatStyleModal() {
    var modal = $('modal-float-style');
    if (!modal) return;
    modal.classList.remove('hidden');
    renderFloatStyleUI();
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
    } else if (theme === 'monet') {
      // 莫奈：海报版式，左词右封；肖像可拖动、可镜像 / 换图 / 方图
      var lenM = 0;
      for (var mi = 0; mi < vis.length; mi++) lenM += Math.max(1, vis[mi].weight || 1);
      lenM = Math.max(1, lenM);
      var maxWM = Math.min(vw * (vw >= 900 ? 0.54 : 0.50), 620);
      var maxFM = vw >= 900 ? 58 : 30;
      var baseFitM = Math.min(maxFM, maxWM / 6.0);
      var fitM = clamp(Math.min(baseFitM, maxWM / Math.max(6, Math.min(lenM, 18)) * 1.8, vh * 0.07), 17, maxFM);
      var artUrl = monetPortrait || (track && track.coverUrl ? String(track.coverUrl) : '') || 'bg/red.jpg';
      html = '<div class="ls-monet-stage" data-shape="' + (monetCfg.shape === 'square' ? 'square' : 'rect') + '" data-mirror="' + (monetCfg.mirror ? '1' : '0') + '">' +
        '<div class="ls-monet-copy">' +
          '<div class="ls-monet-desc">' + escHtml(monetCfg.desc || 'NOW PLAYING') + '</div>' +
          '<div class="ls-line ls-monet-line" style="font-size:' + fitM.toFixed(1) + 'px">' + units.map(unitHtml).join('') + '</div>' +
          '<div class="ls-monet-rule"></div>' +
          '<div class="ls-monet-meta">' + escHtml((track && track.title) || '') + '</div>' +
        '</div>' +
        '<div class="ls-monet-art"><div class="ls-monet-frame"><img class="ls-monet-img" src="' + escHtml(artUrl) + '" alt="" decoding="async" onerror="this.onerror=null;this.src=\'bg/red.jpg\'"></div></div>' +
        '</div>';
      els.stage.innerHTML = html;
      var monetLineEl = els.stage.querySelector('.ls-monet-line');
      if (monetLineEl) monetLineEl.style.whiteSpace = 'normal';
      makeUnitEls(monetLineEl, units);
      applyMonetVars();
      bindMonetDrag();
    } else if (theme === 'sonnet') {
      // 商籁：刊版 / MG PV 式排版——纸感底、角标、行错落、当前字做荧光标记
      var snMaxC = vw >= 900 ? 7 : 5;
      var snRows = chunkRows(units, snMaxC);
      if (!snRows.length) snRows = [vis];
      var snMaxLen = 1;
      for (var si = 0; si < snRows.length; si++) {
        var sw = 0;
        for (var sj = 0; sj < snRows[si].length; sj++) if (!snRows[si][sj].space) sw += Math.max(1, snRows[si][sj].weight || 1);
        if (sw > snMaxLen) snMaxLen = sw;
      }
      var snMaxW = Math.min(vw * (vw >= 900 ? 0.76 : 0.82), 1040);
      var snMaxF = vw >= 900 ? 88 : 50;
      var snMinF = vw >= 900 ? 26 : 18;
      var snFit = clamp(Math.min(snMaxF, snMaxW / (snMaxLen * 1.14), vh * 0.098), snMinF, snMaxF);
      var snPrev = lines[idx - 1] ? String(lines[idx - 1].text || '') : '';
      var snNext = lines[idx + 1] ? String(lines[idx + 1].text || '') : '';
      var snNo = ('0' + (idx + 1)).slice(-2);
      var snAccent = '';
      try { snAccent = String(window.getComputedStyle(root).getPropertyValue('--ls-accent') || '').trim(); } catch (_) {}
      var snMarkInk = '#17131b';
      var snHex = /^#([0-9a-fA-F]{6})$/.exec(snAccent);
      if (snHex) {
        var snRgb = parseInt(snHex[1], 16);
        var snLum = 0.299 * ((snRgb >> 16) & 255) + 0.587 * ((snRgb >> 8) & 255) + 0.114 * (snRgb & 255);
        if (snLum < 145) snMarkInk = '#ffffff';
      }
      html = '<div class="ls-sonnet" data-layout="' + (idx % 4) + '" style="--sn-mark-ink:' + snMarkInk + '">' +
        '<div class="ls-sn-paper">' +
          '<span class="ls-sn-frame" aria-hidden="true"></span>' +
          '<span class="ls-sn-num" aria-hidden="true">' + snNo + '</span>' +
          '<div class="ls-sn-head"><span class="ls-sn-tag">LYRIC / ' + snNo + '</span><span class="ls-sn-artist">' + escHtml((track && track.artist) || (track && track.title) || '') + '</span></div>' +
          '<div class="ls-sn-blocks" aria-hidden="true"><i></i><i></i><i></i></div>' +
          '<div class="ls-sn-body" style="font-size:' + snFit.toFixed(1) + 'px">';
      for (var sr = 0; sr < snRows.length; sr++) {
        var snRowHtml = '';
        for (var suc = 0; suc < snRows[sr].length; suc++) snRowHtml += unitHtml(snRows[sr][suc]);
        html += '<div class="ls-sn-row" style="--ri:' + sr + '"><div class="ls-line ls-sn-line">' + snRowHtml + '</div></div>';
      }
      html += '</div>' +
          '<div class="ls-sn-foot">' +
            (snPrev ? '<div class="ls-sn-prev"><em>PREV</em><span>' + escHtml(snPrev) + '</span></div>' : '') +
            (snNext ? '<div class="ls-sn-next"><em>NEXT</em><span>' + escHtml(snNext) + '</span></div>' : '') +
          '</div>' +
          '<span class="ls-sn-rule" aria-hidden="true"></span>' +
        '</div>' +
      '</div>';
      els.stage.innerHTML = html;
      var snEl = els.stage.querySelector('.ls-sonnet');
      if (snEl) {
        var snLines = snEl.querySelectorAll('.ls-sn-line');
        for (var sf = 0; sf < snLines.length; sf++) fitLineToWidth(snLines[sf], 16);
      }
      makeUnitEls(snEl, units);
      view.rowEls = snEl ? Array.prototype.slice.call(snEl.querySelectorAll('.ls-sn-row')) : null;
    } else if (theme === 'lumiere') {
      // 绘光：舞台光柱 + 大衬线字，当前字随暖光点亮
      var lenLu = 0;
      for (var lui = 0; lui < vis.length; lui++) lenLu += Math.max(1, vis[lui].weight || 1);
      lenLu = Math.max(1, lenLu);
      var maxWLu = Math.min(vw * (vw >= 900 ? 0.82 : 0.84), 1120);
      var maxFLu = vw >= 900 ? 82 : 56;
      var fitLu = clamp(Math.min(maxFLu, maxWLu / (lenLu * 1.15), vh * 0.10), 22, maxFLu);
      var luPrev = lines[idx - 1] ? String(lines[idx - 1].text || '') : '';
      var luNext = lines[idx + 1] ? String(lines[idx + 1].text || '') : '';
      var luNo = ('0' + (idx + 1)).slice(-2);
      html = '<div class="ls-lum">' +
        '<span class="ls-lum-beam b1" aria-hidden="true"></span>' +
        '<span class="ls-lum-beam b2" aria-hidden="true"></span>' +
        '<span class="ls-lum-spot" aria-hidden="true"></span>' +
        '<span class="ls-lum-ghost" aria-hidden="true">' + escHtml((track && track.title) || '') + '</span>' +
        '<div class="ls-lum-inner">' +
          '<div class="ls-lum-meta"><span>LUMIERE</span><i></i><span>' + luNo + '</span></div>' +
          '<div class="ls-line ls-lum-line" style="font-size:' + fitLu.toFixed(1) + 'px">' + units.map(unitHtml).join('') + '</div>' +
          '<div class="ls-lum-foot"><span>' + escHtml(luPrev) + '</span><span>' + escHtml(luNext) + '</span></div>' +
        '</div>' +
      '</div>';
      els.stage.innerHTML = html;
      fitLineToWidth(els.stage.querySelector('.ls-lum-line'), 20);
      makeUnitEls(els.stage.querySelector('.ls-lum'), units);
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
    // 换歌 / 切主题 / 换行：一次轻量淡入，避免生硬跳变
    var animKey = theme + '|' + ((track && track.id) || '') + '|' + idx;
    if (lastAnimKey && lastAnimKey !== animKey && els.stage) {
      els.stage.classList.remove('ls-stage-in');
      try { void els.stage.offsetWidth; } catch (_) {}
      els.stage.classList.add('ls-stage-in');
    }
    lastAnimKey = animKey;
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
    ensureAutoAccent(track);
    updateLikeUI();
    if (!track) {
      if (els.title) els.title.textContent = '随听音乐';
      if (els.artist) els.artist.textContent = '还没有播放歌曲';
      if (force || view.trackId !== '__none__') {
        view.trackId = '__none__'; view.linesRef = null; view.linesLen = 0; view.lineIdx = -2; view.theme = '';
        renderEmpty('还没有播放歌曲', false);
      }
      updateBottomBar(0, 0, '', '');
      return;
    }
    var lines = getLines(track);
    var t = getTime();
    var lyrT = getLyricTime(track);
    var dur = getDuration();

    if (track.isVideo) {
      if (force || view.trackId !== track.id || view.theme !== theme || view.linesLen !== 0) {
        view.trackId = track.id; view.linesRef = lines; view.linesLen = 0; view.lineIdx = -2; view.theme = theme;
        renderEmpty('视频音乐 · 暂无歌词', false);
      }
      updateBottomBar(t, dur, '', '');
      if (latticeOpen) syncLatticeLive();
      return;
    }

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
      updateBottomBar(t, dur, '', '');
      if (latticeOpen) syncLatticeLive();
      return;
    }

    var idx = findLineIndex(lines, lyrT);
    if (force || view.trackId !== track.id || view.linesRef !== lines || view.linesLen !== lines.length || view.theme !== theme || view.lineIdx !== idx) {
      view.linesRef = lines;
      view.linesLen = lines.length;
      view.trackId = track.id;
      buildStageForLine(track, lines, idx, dur);
    }
    var prog = lineProgress(lines, idx, lyrT, dur);
    updateUnitEls(prog);
    var line = lines[idx] || {};
    var nextLine = lines[idx + 1] ? String(lines[idx + 1].text || '') : '';
    updateBottomBar(t, dur, line.tr || '', nextLine);
    if (latticeOpen) syncLatticeLive();
  }

  function updateBottomBar(t, dur, tr, nextText) {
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
    var nextTxt = String(nextText || '').trim();
    if (lastUI.next !== nextTxt) {
      lastUI.next = nextTxt;
      if (els.next) {
        els.next.textContent = nextTxt ? '下一句 · ' + nextTxt : '';
        els.next.classList.toggle('show', !!nextTxt);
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
    stageTimer = setInterval(stageTick, 50);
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
    lastUI.title = ''; lastUI.artist = ''; lastUI.trans = ''; lastUI.next = ''; lastUI.cur = ''; lastUI.dur = ''; lastUI.playing = null; lastUI.seekPct = ''; lastUI.liked = null;
    if (root) root.classList.remove('immersive'); immersive = false;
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
    lastUI.title = ''; lastUI.artist = ''; lastUI.trans = ''; lastUI.next = ''; lastUI.playing = null; lastUI.seekPct = ''; lastUI.liked = null;
    latticeOpen = false;
    if (els.lattice) { els.lattice.classList.add('hidden'); els.lattice.classList.remove('open'); els.lattice.setAttribute('aria-hidden', 'true'); }
    if (root) root.classList.remove('immersive'); immersive = false;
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
      duration: Math.round((getDuration() || 0) * 100) / 100,
      color: normHex(floatStyle.color) || '#ffd166',
      font: Math.round(floatStyle.font),
      alpha: Math.round(floatStyle.alpha),
      mode: (floatStyle.mode === 'pill' || floatStyle.mode === 'big') ? floatStyle.mode : 'card'
    };
    if (includeLines) {
      var arr = [];
      var shift = getLyricShift() || 0;
      for (var i = 0; i < lines.length; i++) {
        // 同步偏移写入给原生悬浮窗的时间轴（歌词显示时间 = 播放时间，行时间 = 原时间 - shift）
        var lt = Math.max(0, Math.round(((Number(lines[i].t) || 0) - shift) * 100) / 100);
        arr.push({ t: lt, text: String(lines[i].text || ''), tr: String(lines[i].tr || '') });
      }
      payload.lines = arr;
    }
    return payload;
  }

  function nativeTrackKey(track, lines) {
    if (!track) return '';
    return (track.id || '') + '|' + lines.length + '|' + (lines.length ? (lines[0].t + ':' + lines[0].text) : '') + '|' + (track.lyricsState || '') + '|s' + getLyricShift().toFixed(2);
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
    pushFloatStyle(true);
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
      if (on) sub.textContent = '已开启 · 切到后台屏幕顶部显示；字号 / 颜色在「悬浮字幕样式」里调';
      else sub.textContent = '切到后台后在屏幕顶部显示动态歌词；可上下拖动，字号 / 颜色 / 透明度在设置里调';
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
        if (latticeOpen) { closeQueue(); return; }
        if (els.bgPop && !els.bgPop.classList.contains('hidden')) { toggleBgPanel(false); return; }
        if (els.colorPop && !els.colorPop.classList.contains('hidden')) { toggleColorPanel(false); return; }
        if (els.tunePop && !els.tunePop.classList.contains('hidden')) { toggleTunePanel(false); return; }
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
    loadSettings();
    theme = normalizeTheme(safeGet(THEME_KEY) || 'lumi');
    customColor = normHex(safeGet(COLOR_KEY) || '');
    var savedBg = safeGet(BG_KEY);
    if (safeGet(BG_DEFAULT_SEEN_KEY) !== '1') {
      // V1.5.3：「莫奈」设为新的默认随听模式背景；仅迁移旧默认值（空 / 隐现），保留用户主动选过的其它背景
      if (!savedBg || savedBg === 'latent') { savedBg = 'monet'; safeSet(BG_KEY, 'monet'); }
      safeSet(BG_DEFAULT_SEEN_KEY, '1');
    }
    bgMode = normalizeBg(savedBg || 'monet');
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
    bindFloatStyleUI();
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
    openQueue: openQueue,
    closeQueue: closeQueue,
    isQueueOpen: isQueueOpen,
    openFloatStyleModal: openFloatStyleModal,
    syncFloatStyle: function () { renderFloatStyleUI(); },
    pushFloatStyle: function () { return pushFloatStyle(true); },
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