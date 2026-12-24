/* ==========================================================================
   随听音乐 V1.5.12 · app.js（歌词点击跳转 + 通知栏媒体控制 + 更新安装器持久化修复）
   - 随听：抖音式上下滑刷歌（默认 / 熟悉 / 新鲜 + 打游戏 / 动感健身 / 日语 / 视频），
     默认汽水流按歌单个性化推荐相似新歌并混入汽水视频音乐；视频模式只刷视频音乐
   - 搜索：音源分类（全部 / 汽水 / 网易云 / QQ / 酷我 / 酷狗）、热门搜索 + 各源热歌榜
   - 我的：喜欢（可自定义背景图）+ 歌单分类 + 最近播放 + 本地音乐 + 设置（齿轮）
   - 播放页：歌词、音质、加歌单、只读评论区、分享（复制链接 / 微信 / QQ）
   - 导入：网易云 / QQ / 汽水歌单分享链接（默认导入「我的喜欢」）
   ========================================================================== */
(function () {
  'use strict';

  const S = window.SuitingSources;
  if (!S) { console.error('[随听音乐] sources.js 未加载'); return; }

  // V1.0.18：当前版本 & 更新检测（多源多线程高速下载 + 放到后台继续听歌 + 通知栏进度 + 自动安装）
  const APP_VERSION = '1.5.19';
  const APP_VERSION_CODE = 10519;
  const UPDATE_REPO = 'miaomiao6163/suiting-music';
  const UPDATE_API_URL = 'https://api.github.com/repos/' + UPDATE_REPO + '/releases/latest';
  const UPDATE_PAGE_URL = 'https://github.com/' + UPDATE_REPO + '/releases/latest';
  // 兜底更新源：GitHub Pages 上的 latest.json（CORS 全开、不限流，每次发版同步更新），避免匿名 API 限流导致检查失败
  const UPDATE_FEED_URL = 'https://miaomiao6163.github.io/suiting-music/latest.json';
  const APP_SHARE_APK_URL = 'https://miaomiao6163.github.io/suiting-music/download/SuiTing-Music-latest.apk';
  const APP_SHARE_WEB_URL = 'https://miaomiao6163.github.io/suiting-music/';

  const $ = (id) => document.getElementById(id);
  const STORE_KEY = 'suiting-music-v102';
  const LEGACY_KEY = 'noir-luxe-ios27-v5';
  // V1.1.7：用户核心数据独立备份（我的喜欢 / 歌单 / 历史 / 设置）
  // 覆盖安装新版本后即使主存储丢失或 localStorage 配额写满，也能自动恢复
  const CORE_KEY = 'suiting-user-core-v117';
  let _lastCoreJson = '';
  let _idbCore = null;
  let _idbOpening = null;
  const GD_BASE = 'https://music-api.gdstudio.xyz/api.php';
  const METING_BASE = 'https://api.injahow.cn/meting/';
  const MODE_POOL_MAX = 140;

  // =========================================================================
  // 0. 小工具
  // =========================================================================
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function cssEsc(s) { return String(s == null ? '' : s).replace(/["\\]/g, '\\$&'); }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function firstChar(s) {
    const t = String(s || '').trim();
    if (!t) return '♪';
    return Array.from(t)[0].toUpperCase();
  }
  function hashHue(str) {
    let h = 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }
  function fallbackCover(text) {
    const ch = esc(firstChar(text));
    const hue = hashHue(text || 'x');
    const hue2 = (hue + 46) % 360;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="hsl(' + hue + ',44%,27%)"/>' +
      '<stop offset="1" stop-color="hsl(' + hue2 + ',52%,16%)"/>' +
      '</linearGradient></defs>' +
      '<rect width="320" height="320" fill="url(#g)"/>' +
      '<text x="160" y="168" fill="rgba(255,255,255,.5)" font-size="128" font-family="sans-serif" font-weight="700" text-anchor="middle" dominant-baseline="middle">' + ch + '</text>' +
      '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  function setCoverImg(imgEl, url, title) {
    if (!imgEl) return;
    const fb = fallbackCover(title || '?');
    imgEl.onerror = function () { imgEl.onerror = null; imgEl.src = fb; };
    imgEl.src = url || fb;
  }
  function debounce(fn, ms) {
    let t = 0;
    return function () {
      const args = arguments;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(null, args), ms);
    };
  }
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }
  function httpJSON(url, opts, timeout) {
    return new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('timeout')); } }, timeout || 9000);
      fetch(url, opts || {}).then((r) => r.json()).then((j) => {
        if (done) return; done = true; clearTimeout(timer); resolve(j);
      }).catch((e) => {
        if (done) return; done = true; clearTimeout(timer); reject(e);
      });
    });
  }
  function httpText(url, opts, timeout) {
    return new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('timeout')); } }, timeout || 9000);
      fetch(url, opts || {}).then((r) => r.text()).then((t) => {
        if (done) return; done = true; clearTimeout(timer); resolve(t);
      }).catch((e) => {
        if (done) return; done = true; clearTimeout(timer); reject(e);
      });
    });
  }

  // =========================================================================
  // 1. 图标
  // =========================================================================
  const HEART_PATH = 'M12 20.5s-7.5-4.8-9.5-9.2C.9 7.8 3.2 4.5 6.8 4.5c2.1 0 3.7 1.1 5.2 2.8 1.5-1.7 3.1-2.8 5.2-2.8 3.6 0 5.9 3.3 4.3 6.8-2 4.4-9.5 9.2-9.5 9.2Z';
  const ICONS = {
    play: '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M8 5.14v14l11-7-11-7Z"/></svg>',
    playBig: '<svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor"><path d="M8 5.14v14l11-7-11-7Z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M7 5h3.5v14H7V5Zm6.5 0H17v14h-3.5V5Z"/></svg>',
    playSm: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5.14v14l11-7-11-7Z"/></svg>',
    pauseSm: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M7 5h3.5v14H7V5Zm6.5 0H17v14h-3.5V5Z"/></svg>',
    heart: '<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="' + HEART_PATH + '"/></svg>',
    heartFill: '<svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor"><path d="' + HEART_PATH + '"/></svg>',
    heartSm: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="' + HEART_PATH + '"/></svg>',
    heartSmFill: '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="' + HEART_PATH + '"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    dislike: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5.5v13l9.5-6.5L5 5.5Zm11.5 0H19v13h-2.5v-13Z"/></svg>',
    modeLoop: '<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
    modeSingle: '<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><text x="10.8" y="15.2" font-size="8.5" fill="currentColor" stroke="none" font-weight="800">1</text></svg>',
    modeShuffle: '<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="m4 4 5 5"/></svg>'
  };
  const MODE_ICONS = { loop: ICONS.modeLoop, single: ICONS.modeSingle, shuffle: ICONS.modeShuffle };
  const MODE_LABELS = { loop: '列表循环', single: '单曲循环', shuffle: '随机播放' };
  const QUALITY_SHORT = { hires: 'Hi-Res', flac: 'FLAC', '320': '320K', '128': '128K' };
  const QUALITY_DESC = { hires: '最高音质 · 体积大', flac: '无损音质（推荐）', '320': '高品质 MP3', '128': '省流量' };
  // V1.0.8：倍速改为 0.5x–2.0x 连续滑杆（步进 0.05，像汽水音乐一样拖动竖条）
  const SPEED_MIN = 0.5, SPEED_MAX = 2, SPEED_STEP = 0.05;
  function normalizeSpeed(v) {
    v = Number(v);
    if (!isFinite(v)) return 1;
    v = Math.round(v / SPEED_STEP) * SPEED_STEP;
    if (v < SPEED_MIN) v = SPEED_MIN;
    if (v > SPEED_MAX) v = SPEED_MAX;
    return Math.round(v * 100) / 100;
  }
  function speedLabel(v) {
    v = normalizeSpeed(v);
    const oneDec = Math.abs(v * 10 - Math.round(v * 10)) < 1e-6;
    return (oneDec ? v.toFixed(1) : v.toFixed(2)) + 'x';
  }
  function currentSpeed() { return normalizeSpeed(state.settings && state.settings.speed); }

  // =========================================================================
  // 2. 随听模式（关键词池）
  // =========================================================================
  const MODES = {
    pop: {
      name: '默认',
      desc: '热梗新歌 · 你喜欢的风格 · 年轻向推荐',
      // V1.0.11：只保留近期热门/新歌/风格化关键词，去掉热歌榜等容易带出老歌的词
      keywords: ['2026 抖音热歌 爆款', '2026 新歌速递', '汽水音乐 热歌 2026', '2026 新歌 热门', '抖音爆款 BGM 2026', '抖音热梗 翻唱 2026', '二次元 电音 高燃', '动漫 电音 2026', 'Funk 电子 2026', 'Phonk 2026', '氛围感 纯音乐 热门', '氛围感 热歌 2026', '轻音乐 新歌 2026', '新中式 国风 新歌', '国风 戏腔 2026', '游戏 高燃 BGM 2026', '王者荣耀 BGM 高燃', '说唱 新歌 2026', 'R&B 新歌 2026', 'K-Pop 新歌 2026', '日语 新歌 2026', '欧美 新歌 2026', '降调 慢摇 2026', '电子 舞曲 2026', '高能 卡点 2026', '宝藏 新歌 2026']
    },
    familiar: {
      name: '熟悉',
      desc: '你常听的风格',
      keywords: ['2026 热门新歌', '2026 抖音热歌 爆款', 'R&B 新歌 2026', 'K-Pop 新歌 2026', '日语 新歌 2026', '说唱 新歌 2026', '氛围感 纯音乐 热门', '二次元 电音 高燃', '新中式 国风 新歌', '电子 舞曲 2026']
    },
    fresh: {
      name: '新鲜',
      desc: '没听过的风格',
      keywords: ['爵士', '独立民谣', '摇滚', '灵魂乐', 'City Pop', 'Bossa Nova', '乡村音乐', '后摇', 'Funk', 'Disco', '古典 钢琴', '日语 摇滚', '韩语 R&B', '氛围 电子', '雷鬼', '拉丁 音乐', '蓝调', '世界音乐']
    },
    game: {
      name: '打游戏',
      desc: '燃 · 电音 · 战歌',
      keywords: ['phonk', '电音 燃', 'hardstyle', '游戏 战歌', 'Alan Walker', '赛博朋克 电音', '热血 动漫 燃曲', 'dj 串烧 燃', 'dubstep', 'fade alan walker', '电音 纯音乐', 'phonk 慢摇', 'boss 战 音乐', '燃 战歌 高燃', 'epic music 燃']
    },
    fit: {
      name: '动感健身',
      desc: '动感 · 高能 · 节奏',
      keywords: ['健身 音乐', '动感 节奏', 'gym workout', 'remix 动感', 'dj 蹦迪', '跑步 音乐', '动感单车 音乐', 'fitness music', '高能 燃', 'Hip Hop 节奏', '电音 串烧', 'tabata 音乐', '帕梅拉 音乐', '动感 舞曲']
    },
    jp: {
      name: '日语',
      desc: 'J-POP · 动漫',
      keywords: ['夜に駆ける', 'YOASOBI', '米津玄師', 'Lemon 米津玄師', '紅蓮華 LiSA', 'Aimer', 'ヨルシカ', 'King Gnu', '藤井風', 'あいみょん', 'RADWIMPS', 'Ado', 'Official髭男dism', 'アニメ OP', 'ずっと真夜中でいいのに']
    },
    video: {
      name: '视频',
      desc: '汽水视频音乐 · 按你的歌单发现',
      keywords: []
    }
  };
  const FEED_MODE_KEYS = ['pop', 'familiar', 'fresh', 'game', 'fit', 'jp', 'video'];
  const FEED_VIDEO_KWS = ['2026 抖音热歌 爆款', '电音 卡点 2026', '动漫 电音 高燃', '说唱 新歌 2026', 'K-Pop 新歌 2026', 'DJ 慢摇 2026', '二次元 电子 2026', 'Phonk 卡点 2026', '王者荣耀 BGM 高燃', '游戏 高燃 混剪', '氛围感 纯音乐 风景', '新中式 国风 混音', '真人翻唱 剧情 热歌 2026', '欧美 暗调 新歌 2026', '摇 电子 舞曲 2026', 'Funk 卡点 2026'];

  // V1.0.11：从「我的喜欢」/最近播放学习风格，并把这些风格的新歌关键词优先用于默认模式
  const FEED_SOURCE_OPTIONS = [
    { id: 'qishui', name: '汽水音乐', desc: '默认 · 基于你的汽水「我喜欢的音乐」生成个性化发现流（相似新歌 + 汽水视频音乐）' },
    { id: 'netease', name: '网易云音乐', desc: '网易云音乐官方新歌推荐' },
    { id: 'qq', name: 'QQ音乐', desc: 'QQ音乐官方热歌榜 / 新歌榜' }
  ];
  function feedSourceSubText(opt) {
    if (!opt) return '';
    return opt.id === 'qishui' ? '当前：汽水音乐 · 全部分类优先使用汽水完整音源（按你的歌单）' : ('当前：' + opt.name + ' · 全部分类优先使用' + opt.name);
  }
  function feedSourceOption(id) {
    const safe = (window.SuitingSources && window.SuitingSources.normalizeFeedSource) ? window.SuitingSources.normalizeFeedSource(id) : (String(id || 'qishui') === 'netease' || String(id || 'qishui') === 'qq' ? String(id) : 'qishui');
    return FEED_SOURCE_OPTIONS.find((x) => x.id === safe) || FEED_SOURCE_OPTIONS[0];
  }
  const POP_STYLE_PROFILES = [
    { id: 'douyin', re: /抖音|热梗|爆款|热歌|翻唱|慢摇|降调|dj|remix|卡点|bgm|混音|摇歌/i, kws: ['2026 抖音热歌 爆款', '抖音热梗 翻唱 2026', '抖音爆款 BGM 2026'], webKws: ['抖音热歌2026', '热梗翻唱', '慢摇2026'] },
    { id: 'anime', re: /二次元|动漫|电音|电子|funk|phonk|eurobeat|nightcore|赛博|vocaloid|初音|op|ed|高燃|崩坏|原神/i, kws: ['二次元 电音 高燃', '动漫 电音 2026', 'Funk 电子 2026', 'Phonk 2026'], webKws: ['二次元电音', 'Funk 音乐', 'Phonk'] },
    { id: 'ambient', re: /纯音乐|伴奏|钢琴|氛围|ambient|lo-?fi|轻音乐|治愈|雨声|夜色|星河|静谧/i, kws: ['氛围感 纯音乐 热门', '氛围感 热歌 2026', '轻音乐 新歌 2026'], webKws: ['氛围感纯音乐', '轻音乐纯音乐'] },
    { id: 'guofeng', re: /国风|戏腔|古风|民乐|琵琶|古筝|二胡|新中式|山河|长安|江南|江湖/i, kws: ['新中式 国风 新歌', '国风 戏腔 2026', '古风 新歌 2026'], webKws: ['国风新歌', '新中式国风'] },
    { id: 'game', re: /游戏|王者|原神|崩坏|bgm|战歌|高燃|boss|混剪|ost|原声带/i, kws: ['游戏 高燃 BGM 2026', '王者荣耀 BGM 高燃', '动漫 高燃 战歌'], webKws: ['游戏高燃BGM', '动漫高燃BGM'] },
    { id: 'emo', re: /emo|伤感|治愈|情绪|遗憾|孤独|晚风|心事|想见|泪|失恋/i, kws: ['2026 情绪 热歌', '抖音 治愈 新歌 2026', '氛围感 热歌 2026'], webKws: ['2026最新热歌', '氛围感纯音乐'] },
    { id: 'rap', re: /说唱|rap|hip-?hop|trap|押韵|flow|rapper|diss/i, kws: ['说唱 新歌 2026', 'RAP 2026 新歌', 'HipHop 新歌 2026'], webKws: ['说唱新歌', 'R&B新歌'] },
    { id: 'global', re: /slowed|reverb|midnight|neon|love|baby|night|city|欧美|海外|新歌速递|k-?pop|韩语|韩系|女团|男团|blackpink|bts|ive|aespa|newjeans|j-?pop|日语|日文|yoasobi|米津|ado|aimer/i, kws: ['欧美 暗调 新歌 2026', 'K-Pop 新歌 2026', '日语 新歌 2026', '2026 新歌速递'], webKws: ['欧美新歌', 'K-Pop新歌', '日语新歌'] }
  ];
  // 默认模式的关键词分组：每次刷新从不同风格组各取一个，避免连续刷到同一类
  const POP_KEYWORD_GROUPS = [
    ['2026 抖音热歌 爆款', '抖音热梗 翻唱 2026', '抖音爆款 BGM 2026'],
    ['2026 新歌速递', '2026 新歌 热门', '汽水音乐 热歌 2026'],
    ['二次元 电音 高燃', '动漫 电音 2026', 'Funk 电子 2026', 'Phonk 2026'],
    ['氛围感 纯音乐 热门', '氛围感 热歌 2026', '轻音乐 新歌 2026'],
    ['新中式 国风 新歌', '国风 戏腔 2026'],
    ['游戏 高燃 BGM 2026', '王者荣耀 BGM 高燃'],
    ['说唱 新歌 2026', 'R&B 新歌 2026'],
    ['K-Pop 新歌 2026', '日语 新歌 2026', '欧美 新歌 2026'],
    ['降调 慢摇 2026', '电子 舞曲 2026', '高能 卡点 2026', '宝藏 新歌 2026']
  ];
  function userStyleProfiles() {
    const favs = (state.favorites || []).map(getTrack).filter(Boolean);
    const hist = (state.history || []).slice(-80).map(getTrack).filter(Boolean);
    const scores = {};
    const apply = (list, weight) => list.forEach((t) => {
      const text = [t.title, t.artist, t.album].filter(Boolean).join(' ');
      POP_STYLE_PROFILES.forEach((p) => { p.re.lastIndex = 0; if (p.re.test(text)) scores[p.id] = (scores[p.id] || 0) + weight; });
    });
    apply(favs, 4);
    apply(hist, 1);
    return POP_STYLE_PROFILES.map((p) => ({ p: p, s: scores[p.id] || 0 })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  }
  function learnedStyleKeywords(count) {
    const prof = userStyleProfiles();
    const out = [];
    const used = state.feedUsedKws.pop || [];
    const useWeb = webDirectOnly();
    for (const x of prof) {
      const srcKws = useWeb ? (x.p.webKws || x.p.kws) : x.p.kws;
      const fresh = srcKws.filter((k) => used.indexOf(k) < 0);
      const arr = fresh.length ? fresh : srcKws;
      const pick = arr[Math.floor(Math.random() * arr.length)];
      if (pick && out.indexOf(pick) < 0) out.push(pick);
      if (out.length >= count) break;
    }
    return out;
  }
  function trackSourceId(t) {
    const c = (t && t.candidates && t.candidates[0]) || {};
    return String((t && t.sourceId) || (t && t.meta && t.meta.trackId) || c.sourceId || (c.meta && c.meta.trackId) || '');
  }
  function isFreshPopTrack(t) {
    if (!t) return false;
    const title = String(t.title || '');
    if (/怀旧|经典老歌|80年代|90年代|老歌|粤语经典|岁月留声|港台经典|经典回顾/.test(title)) return false;
    // 默认流不要“合集/串烧/榜单盘点”这类长串烧，优先单曲
    if (/合集|串烧|歌单|盘点|TOP\s*10|热歌榜|车载慢摇|最火歌曲|DJ舞曲/i.test(title)) return false;
    const c = (t.candidates && t.candidates[0]) || {};
    const sid = trackSourceId(t);
    const src = String(c.source || t.source || '');
    // 汽水目录曲目已在生成端做过年轻向筛选，且自带可播放直链，直接放行
    if (src === 'qishui' && c.audioUrl && c.meta && c.meta.qsExpireAt) return true;
    if (src === 'qishui' && /^\d{19}$/.test(sid) && sid < '7480000000000000000') {
      if (!/202[4-9]|新歌|热歌|爆款|dj|remix|0\.9x|版|纯音乐|伴奏/i.test(title)) return false;
    }
    if (src !== 'qishui' && !webDirectOnly()) {
      // 非汽水来源没有新歌 ID 可判断，只放行标题明显是近期新歌/混音/纯音的，避免老歌混进默认流
      // 网页版公开站只有 QQ 源可用，关键词本身已是年轻向，放宽标题年份限制否则可选歌曲太少
      if (!/202[5-9]|新歌|热歌|热梗|爆款|dj|remix|0\.9x|纯音乐|伴奏|版/i.test(title)) return false;
    }
    return true;
  }
  function sortFreshRows(rows) {
    return (rows || []).slice().sort((a, b) => {
      const ia = trackSourceId(a), ib = trackSourceId(b);
      if (/^\d{19}$/.test(ia) && /^\d{19}$/.test(ib)) return ib.localeCompare(ia);
      return 0;
    });
  }

  // =========================================================================
  // 3. 全局状态
  // =========================================================================
  const state = {
    view: 'feed',
    feedMode: 'pop',
    feedPools: { pop: [], familiar: [], fresh: [], game: [], fit: [], jp: [], video: [] },
    feedIndex: { pop: 0, familiar: 0, fresh: 0, game: 0, fit: 0, jp: 0, video: 0 },
    feedPoolAt: {},
    feedModeFix: 0,
    feedUsedKws: { pop: [], familiar: [], fresh: [], game: [], fit: [], jp: [], video: [] },
    unplayable: {},
    _autoSkipAt: 0,
    _autoSkipCount: 0,
    feedLoadingMode: '',
    _feedLoadingText: '',
    _poolBusy: false,
    _resolving: false,
    _resolvingVisible: false,

    searchQuery: '',
    searchSource: 'all',
    searchResults: [],
    searchLoading: false,
    searchStatusText: '',
    searchHistory: [],

    quality: 'flac',
    playMode: 'loop',

    queue: [],
    queueIndex: -1,
    currentTrackId: null,
    currentTime: 0,
    duration: 0,
    isPlaying: false,
    _resumeTime: 0,

    favorites: [],
    favAt: {},        // V1.0.9：喜欢时间戳（按喜欢时间排序用）
    dlLyrics: {},     // V1.0.9：下载曲目的歌词缓存（安卓原生下载文件不带歌词字段，按「歌名 - 歌手.扩展名」存这里）
    playlists: [],
    history: [],
    remote: {},
    localTracks: [],
    blocked: [],
    taste: { artists: {}, titles: {}, sourcePlays: {} },

    settings: { likesBg: 'preset:red', speed: 1, feedPlatform: 'qishui' },
    hotCharts: {},
    hotChartAt: {},
    videoMode: false,
    _commentsCache: {},
    _importMp4Files: [],

    playerOpen: false,
    pdState: null,
    // V1.0.9：歌单详情（搜索 / 排序 / 批量管理）
    _pdQuery: '', _pdSearchOpen: false, _pdSort: 'default', _pdBatch: false, _pdSel: [],

    _addtoTrackId: null,
    _createCtx: null
  };

  // DOM 引用
  const el = {};
  function cacheEls() {
    [
      'app', 'feed-stage', 'feed-track', 'feed-loading', 'feed-loading-text', 'feed-tap-play', 'feed-refresh', 'feed-play-btn',
      'mode-chips', 'search-input', 'search-paste-btn', 'clear-search-btn', 'source-chips', 'search-status', 'search-results',
      'btn-import', 'btn-create-pl', 'mine-likes', 'likes-count', 'playlist-grid', 'playlist-count', 'clear-history-btn',
      'recent-list', 'local-file-input', 'local-list', 'mine-quality-btn', 'mini-player', 'mini-progress-fill',
      'mini-open', 'mini-cover', 'mini-title', 'mini-artist', 'mini-play', 'mini-next', 'dock',
      'player', 'player-bg', 'player-body', 'player-close', 'player-top-title', 'player-top-artist', 'player-like',
      'player-cover-wrap', 'player-cover', 'player-source-badge', 'player-quality-badge', 'player-lyrics',
      'time-current', 'time-total', 'seek-bar', 'seek-fill', 'seek-thumb', 'player-mode', 'player-prev',
      'player-play', 'player-next', 'player-quality-btn',
      'playlist-detail', 'pd-back', 'pd-title', 'pd-sub', 'pd-more', 'pd-play-all', 'pd-rename', 'pd-delete', 'pd-list',
      'modal-create', 'modal-create-title', 'create-pl-name', 'create-pl-confirm',
      'modal-import', 'import-input', 'import-paste-btn', 'import-copy-btn', 'import-cut-btn', 'import-clear-btn',
      'import-target', 'import-new-name-row', 'import-new-name', 'import-status', 'import-confirm',
      'modal-addto', 'addto-list', 'addto-new',
      'modal-quality', 'quality-options', 'modal-pdmore', 'pdmore-title', 'pdmore-rename', 'pdmore-delete',
      'toast', 'splash', 'btn-settings', 'modal-settings', 'settings-bg-pick', 'settings-bg-reset', 'settings-bg-note', 'settings-bg-file', 'settings-bg-presets',
      'settings-lyric-stage', 'settings-lyric-theme-sub', 'settings-float-lyric', 'settings-float-lyric-state', 'settings-float-lyric-sub',
      'modal-comments', 'comments-title', 'comments-list', 'modal-share', 'share-title', 'share-copy', 'share-wechat', 'share-qq',
      'player-comments', 'player-more',
      'modal-more', 'more-title', 'more-lyric-stage', 'more-addto', 'more-ringtone', 'more-mode', 'more-mode-val', 'more-speed', 'more-speed-val',
      'more-download', 'more-share', 'more-quality', 'more-quality-val',
      // V1.0.8
      'feed-comment-btn', 'feed-share-btn', 'more-mode-ico', 'more-mode-pill', 'more-mode-pill-ico', 'more-mode-pill-txt', 'more-lattice', 'settings-float-style',
      'more-queue', 'more-queue-more', 'modal-speed', 'speed-title-val', 'speed-ticks', 'speed-range',
      'share-link-preview', 'share-moments', 'share-qzone', 'share-weibo',
      'mine-tabs', 'mine-pane-pl', 'mine-pane-dl', 'mine-pane-video', 'dl-list', 'dlv-list', 'dl-count', 'dlv-count',
      'import-target-btn', 'import-target-label', 'import-target-list',
      // V1.0.9
      'pd-share-btn', 'pd-search-btn', 'pd-sort-btn', 'pd-play-rev', 'pd-batch-btn',
      'pd-search-bar', 'pd-search-input', 'pd-search-clear', 'pd-sort-line', 'pd-sort-label', 'pd-sort-reset',
      'pd-batch-head', 'pd-sel-all', 'pd-sel-all-box', 'pd-sel-all-txt', 'pd-sel-count', 'pd-batch-done',
      'pd-batch-foot', 'modal-pd-sort', 'pd-sort-options', 'modal-batch-addto', 'batch-addto-list',
      'modal-confirm', 'confirm-title', 'confirm-desc', 'confirm-ok',
      'modal-update', 'update-title', 'update-ver', 'update-notes', 'update-status', 'update-go', 'update-later', 'update-browser',
      'update-progress', 'update-progress-text', 'update-progress-pct', 'update-progress-fill', 'update-progress-sub',
      'settings-check-update', 'settings-version-sub',
      // V1.0.16
      'btn-app-share', 'modal-app-share', 'app-share-apk-url', 'app-share-web-url', 'app-share-apk-copy', 'app-share-web-copy',
      // V1.0.17
      'modal-downloads', 'dl-ver', 'dl-status', 'dl-progress', 'dl-progress-text', 'dl-progress-pct', 'dl-progress-fill', 'dl-progress-sub',
      'dl-action', 'dl-close', 'dl-floating', 'dl-floating-text', 'dl-floating-pct', 'dl-floating-sub', 'dl-floating-fill',
      'settings-my-downloads', 'settings-download-sub',
      // V1.0.13
      'settings-feed-source', 'settings-feed-source-sub', 'modal-feed-source', 'feed-source-options',
      // V1.0.10（安卓版）
      'import-pick-mp4', 'import-mp4-note', 'import-mp4-input', 'import-mp4-list',
      'comments-match', 'comments-sources', 'comments-more'
    ].forEach((id) => { el[id.replace(/-/g, '_')] = $(id); });
  }

  // =========================================================================
  // 4. 持久化
  // =========================================================================
  let persistTimer = 0;
  function schedulePersist() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(persistNow, 500);
  }
  function slimTrackForCore(t) {
    if (!t || t.isLocal) return null;
    const cands = (t.candidates || []).slice(0, 3).map((c) => ({
      source: c.source, sourceId: c.sourceId, title: c.title, artist: c.artist, album: c.album || '',
      coverUrl: c.coverUrl || '', duration: c.duration || 0, meta: c.meta || {},
      audioUrl: c.audioUrl || '', qualityTag: c.qualityTag || '', preview: !!c.preview
    }));
    return {
      id: t.id, title: t.title, artist: t.artist, subtitle: t.subtitle || '',
      coverUrl: t.coverUrl || '', duration: t.duration || 0,
      source: t.source, sourceName: t.sourceName, isRemote: true,
      candidates: cands, activeCandidateIndex: t.activeCandidateIndex || 0,
      qualityTag: t.qualityTag || '', preview: !!t.preview,
      isVideo: !!t.isVideo, videoUrl: t.videoUrl || '',
      bili: t.bili || null, biliCacheId: t.biliCacheId || '', biliCacheAt: t.biliCacheAt || 0, biliCacheSize: t.biliCacheSize || 0, biliNativeSaved: !!t.biliNativeSaved,
      audioUrl: t.audioUrl || '', _qualityWant: t._qualityWant || '', _resolvedAt: t._resolvedAt || 0, _idv: t._idv || 0
    };
  }
  function buildUserCore() {
    const ids = new Set();
    (state.favorites || []).forEach((id) => ids.add(id));
    (state.playlists || []).forEach((pl) => (pl.trackIds || []).forEach((id) => ids.add(id)));
    (state.queue || []).slice(0, 80).forEach((id) => ids.add(id));
    if (state.currentTrackId) ids.add(state.currentTrackId);
    const remote = {};
    ids.forEach((id) => {
      const t = state.remote && state.remote[id];
      if (t && !t.isLocal) { const slim = slimTrackForCore(t); if (slim) remote[id] = slim; }
    });
    return {
      v: 1,
      at: Date.now(),
      favorites: (state.favorites || []).slice(),
      favAt: state.favAt || {},
      playlists: (state.playlists || []).map((pl) => ({ id: pl.id, name: pl.name, trackIds: (pl.trackIds || []).slice(), createdAt: pl.createdAt || 0 })),
      history: (state.history || []).slice(0, 60),
      queue: (state.queue || []).slice(0, 80),
      queueIndex: state.queueIndex,
      currentTrackId: state.currentTrackId || null,
      currentTime: state.currentTime || 0,
      settings: state.settings ? { likesBg: state.settings.likesBg, speed: state.settings.speed, feedPlatform: state.settings.feedPlatform } : null,
      remote
    };
  }
  function parseCoreJson(raw) {
    if (!raw || typeof raw !== 'string') return null;
    try { const c = JSON.parse(raw); return c && typeof c === 'object' ? c : null; } catch (_) { return null; }
  }
  function readNativeBackup() {
    try {
      if (window.AndroidNative && typeof window.AndroidNative.userBackup === 'function') {
        return parseCoreJson(window.AndroidNative.userBackup('load', ''));
      }
    } catch (_) {}
    return null;
  }
  function readCoreBackup() {
    let local = null;
    try { local = parseCoreJson(localStorage.getItem(CORE_KEY)); } catch (_) {}
    const native = readNativeBackup();
    if (local && native) return (Number(native.at) || 0) > (Number(local.at) || 0) ? native : local;
    return local || native || _idbCore || null;
  }
  function saveUserCore() {
    try {
      const core = buildUserCore();
      const json = JSON.stringify(core);
      _idbCore = core;
      if (json !== _lastCoreJson) {
        _lastCoreJson = json;
        try { localStorage.setItem(CORE_KEY, json); } catch (_) {
          // 极端配额不足：只保核心列表，不保曲目详情
          try { localStorage.setItem(CORE_KEY, JSON.stringify({ v: 1, at: core.at, favorites: core.favorites, favAt: core.favAt, playlists: core.playlists, history: core.history, settings: core.settings, remote: {} })); } catch (_2) {}
        }
        try {
          if (window.AndroidNative && typeof window.AndroidNative.userBackup === 'function') {
            window.AndroidNative.userBackup('save', json);
          }
        } catch (_) {}
        idbSaveCore(json);
      }
    } catch (_) {}
  }
  function idbOpenCore() {
    if (!window.indexedDB) return Promise.resolve(null);
    if (_idbOpening) return _idbOpening;
    _idbOpening = new Promise((resolve) => {
      try {
        const req = indexedDB.open('suiting-meta-v117', 1);
        req.onupgradeneeded = () => { try { if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv'); } catch (_) {} };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
    return _idbOpening;
  }
  function idbSaveCore(json) {
    try {
      idbOpenCore().then((db) => {
        if (!db) return;
        try {
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put({ json: json, at: Date.now() }, 'user_core');
        } catch (_) {}
      }).catch(() => {});
    } catch (_) {}
  }
  function idbLoadCore() {
    return idbOpenCore().then((db) => new Promise((resolve) => {
      if (!db) { resolve(null); return; }
      try {
        const req = db.transaction('kv', 'readonly').objectStore('kv').get('user_core');
        req.onsuccess = () => resolve(req.result && req.result.json ? parseCoreJson(req.result.json) : null);
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    })).catch(() => null);
  }
  function applyCoreBackup(core, opts) {
    if (!core || typeof core !== 'object') return false;
    opts = opts || {};
    let changed = false;
    if (core.remote && typeof core.remote === 'object') {
      Object.keys(core.remote).forEach((id) => {
        const ct = core.remote[id];
        if (!ct || !ct.id) return;
        if (!state.remote[id]) { state.remote[id] = ct; changed = true; }
        else {
          const cur = state.remote[id];
          if ((!cur.candidates || !cur.candidates.length) && ct.candidates && ct.candidates.length) { cur.candidates = ct.candidates; changed = true; }
          if (!cur.coverUrl && ct.coverUrl) cur.coverUrl = ct.coverUrl;
          if (!cur.duration && ct.duration) cur.duration = ct.duration;
          if (!cur.audioUrl && ct.audioUrl) cur.audioUrl = ct.audioUrl;
        }
      });
    }
    if (Array.isArray(core.favorites) && core.favorites.length && !state.favorites.length) {
      state.favorites = core.favorites.filter(Boolean);
      changed = true;
    }
    if (core.favAt && typeof core.favAt === 'object' && (!state.favAt || !Object.keys(state.favAt).length)) {
      state.favAt = core.favAt; changed = true;
    }
    if (Array.isArray(core.playlists) && core.playlists.length && !state.playlists.length) {
      state.playlists = core.playlists.map(normalizePlaylist).filter(Boolean);
      changed = true;
    }
    if (Array.isArray(core.history) && core.history.length && !state.history.length) {
      state.history = core.history.filter(Boolean); changed = true;
    }
    if (Array.isArray(core.queue) && core.queue.length && !state.queue.length) {
      state.queue = core.queue.filter(Boolean);
      state.queueIndex = Number.isInteger(core.queueIndex) ? core.queueIndex : state.queueIndex;
      changed = true;
    }
    if (core.currentTrackId && !state.currentTrackId && state.remote[core.currentTrackId]) {
      state.currentTrackId = core.currentTrackId;
      if (core.currentTime) state._resumeTime = core.currentTime;
      changed = true;
    }
    if (opts.full && core.settings && typeof core.settings === 'object') {
      try {
        state.settings = {
          likesBg: normalizeBgSetting(core.settings.likesBg),
          speed: normalizeSpeed(core.settings.speed),
          feedPlatform: (window.SuitingSources && window.SuitingSources.normalizeFeedSource) ? window.SuitingSources.normalizeFeedSource(core.settings.feedPlatform) : (['qishui', 'netease', 'qq'].includes(core.settings.feedPlatform) ? core.settings.feedPlatform : 'qishui')
        };
        changed = true;
      } catch (_) {}
    }
    return changed;
  }
  async function restoreFromIdbIfNeeded() {
    if (state.favorites.length || state.playlists.length) return;
    const core = await idbLoadCore();
    if (!core) return;
    _idbCore = core;
    if (applyCoreBackup(core, { full: false })) {
      try { renderMine(); } catch (_) {}
      try { restoreCurrentUI(); } catch (_) {}
      try { updateTransportUI(); } catch (_) {}
      persistNow();
      try { toast('已自动恢复你的喜欢和歌单'); } catch (_) {}
    }
  }
  function compactRemote() {
    const keep = new Set();
    if (state.currentTrackId) keep.add(state.currentTrackId);
    state.favorites.forEach((id) => keep.add(id));
    state.queue.slice(0, 120).forEach((id) => keep.add(id));
    state.history.slice(0, 60).forEach((id) => keep.add(id));
    state.playlists.forEach((p) => (p.trackIds || []).forEach((id) => keep.add(id)));
    Object.keys(state.feedPools).forEach((m) => (state.feedPools[m] || []).forEach((id) => keep.add(id)));
    Object.keys(state.remote).forEach((id) => { const t = state.remote[id]; if (t && t.isLocal) keep.add(id); });
    const out = {};
    let n = 0;
    keep.forEach((id) => {
      const t = state.remote[id];
      if (!t || t.isLocal || n >= 420) return;
      n++;
      out[id] = {
        id: t.id, title: t.title, artist: t.artist, subtitle: t.subtitle || '',
        coverUrl: t.coverUrl || '', duration: t.duration || 0,
        source: t.source, sourceName: t.sourceName, isRemote: true,
        candidates: (t.candidates || []).map((c) => ({
          source: c.source, sourceId: c.sourceId, title: c.title, artist: c.artist, album: c.album || '',
          coverUrl: c.coverUrl || '', duration: c.duration || 0, meta: c.meta || {},
          audioUrl: c.audioUrl || '', qualityTag: c.qualityTag || '', preview: !!c.preview
        })),
        activeCandidateIndex: t.activeCandidateIndex || 0,
        qualityTag: t.qualityTag || '', preview: !!t.preview,
        isVideo: !!t.isVideo, videoUrl: t.videoUrl || '',
        bili: t.bili || null, biliCacheId: t.biliCacheId || '', biliCacheAt: t.biliCacheAt || 0, biliCacheSize: t.biliCacheSize || 0, biliNativeSaved: !!t.biliNativeSaved,
        lyricMatch: t.lyricMatch || null,
        _idv: t._idv || 0
      };
    });
    return out;
  }
  function persistNow() {
    const data = {
      v: 117,
      view: state.view,
      feedMode: state.feedMode,
      feedPools: state.feedPools,
      feedIndex: state.feedIndex,
      feedPoolAt: state.feedPoolAt,
      feedModeFix: state.feedModeFix || 0,
      quality: state.quality,
      playMode: state.playMode,
      favorites: state.favorites,
      playlists: state.playlists,
      history: state.history.slice(0, 60),
      blocked: state.blocked.slice(-200),
      taste: state.taste,
      searchHistory: state.searchHistory.slice(0, 12),
      queue: state.queue.slice(0, 150),
      queueIndex: state.queueIndex,
      currentTrackId: state.currentTrackId,
      currentTime: state.currentTime || 0,
      settings: state.settings,
      favAt: state.favAt || {},
      dlLyrics: state.dlLyrics || {},
      unplayable: state.unplayable || {},
      remote: compactRemote()
    };
    let mainOk = false;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
      mainOk = true;
    } catch (_) {
      // V1.1.7：主数据超出配额时降级保存，优先保住「我的喜欢 / 歌单 / 设置 / 历史」
      try {
        const slimRemote = {};
        const keepIds = new Set([...(state.favorites || []), ...((state.playlists || []).reduce((a, pl) => a.concat(pl.trackIds || []), []))]);
        if (state.currentTrackId) keepIds.add(state.currentTrackId);
        keepIds.forEach((id) => { const t = state.remote[id]; if (t && !t.isLocal) { const slim = slimTrackForCore(t); if (slim) slimRemote[id] = slim; } });
        const slim = Object.assign({}, data, {
          remote: slimRemote,
          dlLyrics: {},
          blocked: [],
          taste: { artists: {}, titles: {}, sourcePlays: {} },
          feedPools: { pop: [], familiar: [], fresh: [], game: [], fit: [], jp: [], video: [] }
        });
        localStorage.setItem(STORE_KEY, JSON.stringify(slim));
        mainOk = true;
      } catch (_2) {}
    }
    // 独立核心备份：localStorage 小 key + 安卓内部文件 + 网页 IndexedDB 三保险
    saveUserCore();
    if (!mainOk) {
      try { localStorage.setItem(CORE_KEY, JSON.stringify(buildUserCore())); } catch (_) {}
    }
  }
  function normalizePlaylist(p) {
    if (!p || typeof p !== 'object') return null;
    return {
      id: String(p.id || ('pl:' + Date.now().toString(36) + Math.floor(Math.random() * 1e5).toString(36))),
      name: String(p.name || '歌单'),
      trackIds: Array.isArray(p.trackIds) ? p.trackIds.filter(Boolean) : (Array.isArray(p.tracks) ? p.tracks.filter(Boolean) : []),
      createdAt: p.createdAt || Date.now()
    };
  }
  // V1.5.11：统一清理历史曲目里的酷我/酷狗候选（登录态易过期），后续播放按设置页选中的平台重新找有效音源
  const DEAD_PLAY_SOURCES = ['kuwo', 'kugou'];
  function sanitizeDeadSourceTracks() {
    const remote = state.remote || {};
    const badIds = new Set();
    let changed = 0;
    Object.keys(remote).forEach((id) => {
      const t = remote[id];
      if (!t || t.isLocal) return;
      // 历史搜索/导入若把「酷我登录状态已过期…」之类的接口报错文案当成歌曲存进来，直接清掉
      try {
        if (S.isBadSourceText && (S.isBadSourceText(t.title || '') || S.isBadSourceText(t.artist || ''))) {
          badIds.add(id);
          delete remote[id];
          return;
        }
      } catch (_) {}
      if (t.isVideo || t.bili || t.source === 'bilibili') return;
      if (!Array.isArray(t.candidates) || !t.candidates.length) return;
      const valid = t.candidates.filter((c) => c && !DEAD_PLAY_SOURCES.includes(c.source));
      if (valid.length === t.candidates.length) return;
      t.candidates = valid;
      if (DEAD_PLAY_SOURCES.includes(t.source) || !valid.some((c) => c && c.source === t.source)) {
        const first = valid[0];
        if (first) {
          t.source = first.source;
          t.sourceName = S.SOURCE_LABELS[first.source] || first.source;
        } else {
          t.source = '';
          t.sourceName = '';
        }
        t.audioUrl = '';
        t.qualityTag = '';
        t.preview = false;
        t._resolvedAt = 0;
        t._qualityWant = '';
      }
      t.activeCandidateIndex = 0;
      changed++;
    });
    if (badIds.size) {
      const keep = (id) => !badIds.has(id);
      state.favorites = (state.favorites || []).filter(keep);
      state.history = (state.history || []).filter(keep);
      state.queue = (state.queue || []).filter(keep);
      (state.playlists || []).forEach((pl) => { if (pl && Array.isArray(pl.trackIds)) pl.trackIds = pl.trackIds.filter(keep); });
      Object.keys(state.feedPools || {}).forEach((m) => {
        if (Array.isArray(state.feedPools[m])) state.feedPools[m] = state.feedPools[m].filter(keep);
      });
      if (state.currentTrackId && badIds.has(state.currentTrackId)) state.currentTrackId = null;
      changed += badIds.size;
    }
    return changed;
  }
  function loadState() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (_) {}
    const coreBackup = readCoreBackup();
    if (raw && typeof raw === 'object') {
      if (['feed', 'search', 'mine'].includes(raw.view)) state.view = raw.view;
      // V1.0.3 起默认模式 = 「默认」(pop)；v>=103 才沿用用户上次选的模式，老版本升级上来直接默认
      if (Number(raw.v) >= 103 && raw.feedMode && MODES[raw.feedMode]) state.feedMode = raw.feedMode;
      if (raw.feedPools && typeof raw.feedPools === 'object') {
        FEED_MODE_KEYS.forEach((m) => { state.feedPools[m] = Array.isArray(raw.feedPools[m]) ? raw.feedPools[m].filter(Boolean) : []; });
      }
      if (raw.feedIndex && typeof raw.feedIndex === 'object') {
        FEED_MODE_KEYS.forEach((m) => {
          const pool = state.feedPools[m];
          let i = Number(raw.feedIndex[m]) || 0;
          if (i < 0) i = 0;
          if (i > Math.max(0, pool.length - 1)) i = Math.max(0, pool.length - 1);
          state.feedIndex[m] = i;
        });
      }
      if (raw.unplayable && typeof raw.unplayable === 'object') {
        const cut = Date.now() - 7 * 24 * 3600 * 1000;
        Object.keys(raw.unplayable).forEach((k) => { const t = Number(raw.unplayable[k]) || 0; if (k && t > cut) state.unplayable[k] = t; });
      }
      if (raw.feedPoolAt && typeof raw.feedPoolAt === 'object') state.feedPoolAt = raw.feedPoolAt;
      // V1.0.11 网页修订：默认流改为 70% 汽水目录 + 30% QQ，升级后清掉旧的纯 QQ 默认池，立即重新拉歌
      if (Number(raw.v) < 112) {
        state.feedPools.pop = [];
        state.feedIndex.pop = 0;
        state.feedPoolAt.pop = 0;
        state.feedUsedKws.pop = [];
      }
      if (raw.quality && S.QUALITY_LABELS[raw.quality]) state.quality = raw.quality;
      if (['loop', 'single', 'shuffle'].includes(raw.playMode)) state.playMode = raw.playMode;
      if (Array.isArray(raw.favorites)) state.favorites = raw.favorites.filter(Boolean);
      if (raw.favAt && typeof raw.favAt === 'object') state.favAt = raw.favAt;
      if (raw.dlLyrics && typeof raw.dlLyrics === 'object') state.dlLyrics = raw.dlLyrics;
      if (Array.isArray(raw.playlists)) state.playlists = raw.playlists.map(normalizePlaylist).filter(Boolean);
      if (Array.isArray(raw.history)) state.history = raw.history.map((h) => (typeof h === 'string' ? h : (h && h.id))).filter(Boolean);
      if (raw.remote && typeof raw.remote === 'object') state.remote = raw.remote;
      try { sanitizeDeadSourceTracks(); } catch (_) {}
      if (Array.isArray(raw.blocked)) state.blocked = raw.blocked.filter(Boolean);
      if (raw.taste && typeof raw.taste === 'object') state.taste = { artists: raw.taste.artists || {}, titles: raw.taste.titles || {}, sourcePlays: raw.taste.sourcePlays || {} };
      if (Number(raw.v) < 113) {
        state.feedPools.pop = [];
        state.feedIndex.pop = 0;
        state.feedPoolAt.pop = 0;
        state.feedUsedKws.pop = [];
      }
      if (Number(raw.v) < 114) {
        // V1.0.14：默认模式升级为按汽水歌单生成的个性化发现流，清掉旧版本缓存的默认池
        state.feedPools.pop = [];
        state.feedIndex.pop = 0;
        state.feedPoolAt.pop = 0;
        state.feedUsedKws.pop = [];
      }
      if (Number(raw.v) < 115) {
        // V1.0.15：默认模式混入按歌单推荐的汽水视频音乐；清掉旧默认池让视频立即出现
        state.feedPools.pop = [];
        state.feedIndex.pop = 0;
        state.feedPoolAt.pop = 0;
        state.feedUsedKws.pop = [];
        state.feedPools.video = [];
        state.feedIndex.video = 0;
        state.feedPoolAt.video = 0;
      }
      if (raw.settings && typeof raw.settings === 'object') state.settings = { likesBg: normalizeBgSetting(raw.settings.likesBg), speed: normalizeSpeed(raw.settings.speed), feedPlatform: (window.SuitingSources && window.SuitingSources.normalizeFeedSource) ? window.SuitingSources.normalizeFeedSource(raw.settings.feedPlatform) : (['qishui', 'netease', 'qq'].includes(raw.settings.feedPlatform) ? raw.settings.feedPlatform : 'qishui') };
      // V1.5.10：旧版把熟悉/新鲜/打游戏/动感健身/日语都缓存成了纯 QQ 不可播歌单（会无限跳歌加载），升级后清空这些池立即按选中平台重建；默认与视频池保留
      if (Number(raw.feedModeFix || 0) < 2) {
        // V1.5.11：清掉 V1.5.10 混入的 30% 非选中平台曲目，重建为选中平台尽量填满的纯优先源池；
        // 同时把喜欢/歌单/队列里残留的酷我/酷狗旧候选清理掉，避免再弹登录过期、乱跳源。
        ['familiar', 'fresh', 'game', 'fit', 'jp'].forEach((m) => {
          state.feedPools[m] = [];
          state.feedIndex[m] = 0;
          state.feedPoolAt[m] = 0;
          state.feedUsedKws[m] = [];
        });
        try { sanitizeDeadSourceTracks(); } catch (_) {}
      }
      state.feedModeFix = 2;
      if (Array.isArray(raw.searchHistory)) state.searchHistory = raw.searchHistory.filter(Boolean).slice(0, 12);
      if (Array.isArray(raw.queue)) state.queue = raw.queue.filter(Boolean);
      state.queueIndex = Number.isInteger(raw.queueIndex) ? raw.queueIndex : -1;
      if (raw.currentTrackId && state.remote[raw.currentTrackId]) state.currentTrackId = raw.currentTrackId;
      if (typeof raw.currentTime === 'number' && raw.currentTime > 0) state._resumeTime = raw.currentTime;
      // V1.1.7：主存储如果少了「我的喜欢 / 歌单」或缺失曲目详情，从核心备份自动补回
      const restoredCore = applyCoreBackup(coreBackup, { full: false });
      if (restoredCore) { try { sanitizeDeadSourceTracks(); } catch (_) {} try { schedulePersist(); } catch (_) {} }
      return;
    }
    // V1.1.7：主存储完全丢失（覆盖安装 / WebView 数据被清）时，优先从核心备份恢复
    if (coreBackup && applyCoreBackup(coreBackup, { full: true })) {
      try { sanitizeDeadSourceTracks(); } catch (_) {}
      try { schedulePersist(); } catch (_) {}
      return;
    }
    // 迁移旧版（NOIR LUXE）数据
    try {
      const old = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
      if (!old || typeof old !== 'object') return;
      if (Array.isArray(old.favorites)) state.favorites = old.favorites.filter(Boolean);
      if (Array.isArray(old.playlists)) state.playlists = old.playlists.map(normalizePlaylist).filter(Boolean);
      if (Array.isArray(old.history)) state.history = old.history.map((h) => (typeof h === 'string' ? h : (h && h.id))).filter(Boolean);
      if (old.remote && typeof old.remote === 'object') state.remote = old.remote;
      if (old.quality && S.QUALITY_LABELS[old.quality]) state.quality = old.quality;
      if (old.playMode) state.playMode = old.playMode === 'single' || old.playMode === 'shuffle' ? old.playMode : 'loop';
      schedulePersist();
    } catch (_) {}
  }

  // =========================================================================
  // 5. 曲目 / 歌单 基础操作
  // =========================================================================
  function getTrack(id) {
    if (!id) return null;
    if (state.remote[id]) return state.remote[id];
    const lt = state.localTracks.find((t) => t.id === id);
    if (lt) return lt;
    const sr = (state.searchResults || []).find((t) => t && t.id === id);
    return sr || null;
  }
  // V1.5.9：判断两条记录是不是同一版本（Live / 加速版 / 伴奏 / 粤语版等不能互相并档）
  function remoteTrackVersionKey(t) {
    try {
      if (t && t.title && S.trackId) return S.trackId(t.title, t.artist || '', t.album || t.subtitle || '');
    } catch (_) {}
    return '';
  }
  function sameRemoteTrackVersion(a, b) {
    if (!a || !b) return false;
    // B 站音频使用独立 id（bili:bvid:cid），保持原有合并逻辑
    if (a.bili || b.bili) return true;
    const ka = remoteTrackVersionKey(a), kb = remoteTrackVersionKey(b);
    if (ka && kb && ka !== kb) return false;
    try {
      if (S.versionSignatureOf) {
        const sa = S.versionSignatureOf([a.title || '', a.album || a.subtitle || ''].join(' '));
        const sb = S.versionSignatureOf([b.title || '', b.album || b.subtitle || ''].join(' '));
        if (sa !== sb) return false;
      }
    } catch (_) {}
    return true;
  }
  // 把曲目并入 state.remote，并让 state.remote[id] 与传入对象保持同一引用
  function registerRemote(track) {
    if (!track || !track.id || track.isLocal) return track;
    let existing = state.remote[track.id];
    if (existing && existing !== track) {
      const isBili = !!(track.bili || existing.bili);
      // V1.5.9：旧版（_idv !== 2）的非 B 站记录可能因版本 id 冲突混入了别的版本的歌词/音源，
      // 同版本也先丢弃旧缓存，改用当前正确版本重新解析；B 站缓存不要动。
      const legacyContaminated = !isBili && existing._idv !== 2;
      const compatible = sameRemoteTrackVersion(track, existing);
      if (!compatible || legacyContaminated) {
        delete state.remote[track.id];
        existing = null;
      }
    }
    if (existing && existing !== track) {
      Object.keys(existing).forEach((k) => {
        const v = track[k];
        if (v === undefined || v === null || v === '') track[k] = existing[k];
      });
      if (Array.isArray(existing.candidates) && existing.candidates.length) {
        if (!Array.isArray(track.candidates)) track.candidates = [];
        existing.candidates.forEach((c) => {
          if (!c || !sameRemoteTrackVersion(track, c)) return;
          if (!track.candidates.some((x) => x.source === c.source)) track.candidates.push(c);
        });
      }
      if ((!track.lyrics || !track.lyrics.length) && existing.lyrics && existing.lyrics.length) {
        track.lyrics = existing.lyrics; track.lyricsState = existing.lyricsState;
      }
      if (!track.audioUrl && existing.audioUrl && existing._qualityWant === state.quality) {
        track.audioUrl = existing.audioUrl; track.source = existing.source; track.sourceName = existing.sourceName;
        track.qualityTag = existing.qualityTag; track.preview = existing.preview;
        track._qualityWant = existing._qualityWant; track._resolvedAt = existing._resolvedAt;
      }
    }
    track._idv = 2;
    state.remote[track.id] = track;
    return track;
  }
  function isFav(id) { return state.favorites.includes(id); }
  function artistKey(artist) {
    return S.primaryArtistKey ? S.primaryArtistKey(artist) : String(artist || '').toLowerCase();
  }
  function mainArtist(artist) {
    return String(artist || '').split(/[\/,&、，]|feat\.?/i)[0].trim();
  }
  function toggleFavorite(id) {
    if (!id) return;
    const i = state.favorites.indexOf(id);
    if (i >= 0) {
      state.favorites.splice(i, 1);
      if (state.favAt) delete state.favAt[id];
      toast('已取消喜欢');
    } else {
      state.favorites.unshift(id);
      if (state.favAt) state.favAt[id] = Date.now();
      toast('已加入「我的喜欢」');
      const t = getTrack(id);
      if (t) {
        const ak = artistKey(t.artist);
        state.taste.artists[ak] = (state.taste.artists[ak] || 0) + 3;
        const tk = S.foldText(t.title);
        state.taste.titles[tk] = (state.taste.titles[tk] || 0) + 2;
      }
    }
    refreshLikeUI(id);
    schedulePersist();
  }
  function renderPlayerLike(fav) {
    if (!el.player_like) return;
    el.player_like.classList.toggle('liked', fav);
    el.player_like.setAttribute('aria-pressed', fav ? 'true' : 'false');
    el.player_like.setAttribute('aria-label', fav ? '取消喜欢' : '喜欢');
    el.player_like.innerHTML = (fav ? ICONS.heartFill : ICONS.heart) + '<span>' + (fav ? '已喜欢' : '喜欢') + '</span>';
  }
  function refreshLikeUI(id) {
    const fav = isFav(id);
    if (state.currentTrackId === id && state.playerOpen) renderPlayerLike(fav);
    document.querySelectorAll('[data-like-btn]').forEach((b) => {
      if (b.dataset.likeBtn !== id) return;
      b.classList.toggle('on', fav);
      b.innerHTML = fav ? ICONS.heartSmFill : ICONS.heartSm;
    });
    document.querySelectorAll('[data-feed-like]').forEach((b) => {
      if (b.dataset.feedLike !== id) return;
      b.classList.toggle('liked', fav);
    });
    if (el.likes_count) el.likes_count.textContent = state.favorites.length + ' 首';
    if (state.pdState && state.pdState.type === 'fav' && !el.playlist_detail.classList.contains('hidden')) renderPlaylistDetail();
  }
  function createPlaylist(name) {
    const pl = {
      id: 'pl:' + Date.now().toString(36) + Math.floor(Math.random() * 1e5).toString(36),
      name: String(name || '').trim() || ('歌单 ' + (state.playlists.length + 1)),
      trackIds: [],
      createdAt: Date.now()
    };
    state.playlists.unshift(pl);
    return pl;
  }
  function addToPlaylist(plId, trackId) {
    const pl = state.playlists.find((p) => p.id === plId);
    if (!pl || !trackId) return false;
    if (pl.trackIds.includes(trackId)) return false;
    pl.trackIds.unshift(trackId);
    return true;
  }
  // V1.0.15：批量导入按原歌单顺序整批插入（逐条 unshift 会把整张歌单倒过来）
  function addTrackIdsInOrderToFavorites(ids) {
    const fresh = [];
    const has = new Set(state.favorites);
    (ids || []).forEach((id) => {
      if (!id || has.has(id)) return;
      has.add(id);
      fresh.push(id);
    });
    if (!fresh.length) return 0;
    state.favorites = fresh.concat(state.favorites);
    const base = Date.now();
    fresh.forEach((id, i) => { state.favAt[id] = base + (fresh.length - i); });
    return fresh.length;
  }
  function addTrackIdsInOrderToPlaylist(pl, ids) {
    if (!pl) return 0;
    const fresh = [];
    const has = new Set(pl.trackIds || []);
    (ids || []).forEach((id) => {
      if (!id || has.has(id)) return;
      has.add(id);
      fresh.push(id);
    });
    if (!fresh.length) return 0;
    pl.trackIds = fresh.concat(pl.trackIds || []);
    return fresh.length;
  }
  function topTasteArtists(n) {
    const entries = Object.keys(state.taste.artists || {})
      .filter((k) => k && state.taste.artists[k] > 0)
      .sort((a, b) => state.taste.artists[b] - state.taste.artists[a]);
    return entries.slice(0, n || 2);
  }

  // =========================================================================
  // 6. 音频播放引擎
  // =========================================================================
  let audioEl = null;
  let activeSrc = '';
  let playToken = 0;
  let switchingSrc = false;
  let pendingSeek = 0;
  let seekDrag = { active: false, ratio: 0, barEl: null, rect: null };

  // V1.5.4：全局媒体互斥 —— 播放器音频与随听视频永远只能有一个在出声。
  // 用 WeakSet 记录「被主动静音」的媒体元素，避免 pause 事件异步回来把新播放状态误改成暂停。
  const _suppressedPause = (typeof WeakSet !== 'undefined') ? new WeakSet() : null;
  function pauseMediaSilently(media) {
    if (!media || media.paused) return;
    try { if (_suppressedPause) _suppressedPause.add(media); } catch (_) {}
    try { media.pause(); } catch (_) { try { if (_suppressedPause) _suppressedPause.delete(media); } catch (_2) {} }
  }
  function consumeSuppressedPause(media) {
    if (!_suppressedPause || !media) return false;
    try {
      if (_suppressedPause.has(media)) { _suppressedPause.delete(media); return true; }
    } catch (_) {}
    return false;
  }
  function enforceSingleMedia(keepMedia) {
    if (audioEl && audioEl !== keepMedia) pauseMediaSilently(audioEl);
    if (feedVideoEl && feedVideoEl !== keepMedia) pauseMediaSilently(feedVideoEl);
    try {
      document.querySelectorAll('video, audio').forEach((m) => {
        if (m !== keepMedia && m !== audioEl && !m.paused) pauseMediaSilently(m);
      });
    } catch (_) {}
    try { if (keepMedia && keepMedia !== feedVideoEl) syncFeedVideoOverlay(); } catch (_) {}
  }

  function ensureAudio() {
    if (audioEl) return audioEl;
    const a = new Audio();
    a.preload = 'auto';
    try { a.referrerPolicy = 'no-referrer'; } catch (_) {}
    try { a.playbackRate = currentSpeed(); } catch (_) {}
    audioEl = a;
    a.addEventListener('timeupdate', () => { if (!switchingSrc && !seekDrag.active) state.currentTime = a.currentTime || 0; });
    a.addEventListener('durationchange', () => {
      if (!isFinite(a.duration) || a.duration <= 0) return;
      const t = getTrack(state.currentTrackId);
      if (t && (!t.duration || Math.abs(t.duration - a.duration) > 2)) t.duration = Math.round(a.duration);
    });
    a.addEventListener('loadedmetadata', () => {
      if (pendingSeek > 0) {
        try { a.currentTime = pendingSeek; } catch (_) {}
        pendingSeek = 0;
      }
    });
    a.addEventListener('play', () => {
      // 音频开始出声 → 立即停掉随听视频，保证同一时间只有一个声音
      try { if (_suppressedPause) _suppressedPause.delete(a); } catch (_) {}
      enforceSingleMedia(a);
      state.videoMode = false;
      if (!switchingSrc && !state.isPlaying) { state.isPlaying = true; updateTransportUI(); }
      try { syncFeedVideoOverlay(); } catch (_) {}
    });
    a.addEventListener('playing', () => {
      // 真正出声了 → 连续跳过计数清零
      state._autoSkipCount = 0;
      state._feedRefillCount = 0;
    });
    a.addEventListener('pause', () => {
      if (consumeSuppressedPause(a)) return;
      if (switchingSrc) return;
      if (state.videoMode) return;
      if (state.isPlaying) { state.isPlaying = false; updateTransportUI(); schedulePersist(); }
    });
    a.addEventListener('ended', onAudioEnded);
    a.addEventListener('error', onAudioError);
    return a;
  }

  function setResolving(on) {
    state._resolving = !!on;
    if (resolvingShowTimer) { clearTimeout(resolvingShowTimer); resolvingShowTimer = 0; }
    if (on) {
      resolvingShowTimer = setTimeout(() => {
        resolvingShowTimer = 0;
        if (state._resolving) { state._resolvingVisible = true; updateFeedLoadingUI(); }
      }, 850);
    } else {
      state._resolvingVisible = false;
      updateFeedLoadingUI();
    }
    updateTransportUI();
  }
  let resolvingShowTimer = 0;

  function getDuration() {
    if (state.videoMode && feedVideoEl) {
      if (isFinite(feedVideoEl.duration) && feedVideoEl.duration > 0) return feedVideoEl.duration;
      const vt = getTrack(state.currentTrackId);
      return (vt && vt.duration) || 0;
    }
    if (audioEl && activeSrc && isFinite(audioEl.duration) && audioEl.duration > 0) return audioEl.duration;
    const t = getTrack(state.currentTrackId);
    return (t && t.duration) || 0;
  }
  // V1.5.7：安卓 WebView 的 audio.currentTime 有时按 100~250ms 阶梯更新，歌词会显得慢半拍；
  // 播放中在两次 currentTime 更新之间按 playbackRate 平滑插值（最多补 0.35s，暂停/切歌/拖动立即回到真实值）。
  const mediaClock = { el: null, baseCt: 0, basePerf: 0, rate: 1 };
  function smoothAudioTime(a) {
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const ct = Number(a.currentTime) || 0;
    const rate = Number(a.playbackRate) || 1;
    if (!state.isPlaying || a.paused || a.ended || switchingSrc) {
      mediaClock.el = a; mediaClock.baseCt = ct; mediaClock.basePerf = now; mediaClock.rate = rate;
      return ct;
    }
    if (mediaClock.el !== a || Math.abs(ct - mediaClock.baseCt) > 0.001 || Math.abs(rate - mediaClock.rate) > 0.001 || now - mediaClock.basePerf > 1200 || now < mediaClock.basePerf) {
      mediaClock.el = a; mediaClock.baseCt = ct; mediaClock.basePerf = now; mediaClock.rate = rate;
      return ct;
    }
    const extra = Math.min(0.35, Math.max(0, (now - mediaClock.basePerf) / 1000 * rate));
    let est = ct + extra;
    const dur = isFinite(a.duration) && a.duration > 0 ? a.duration : 0;
    if (dur > 0) est = Math.min(est, Math.max(ct, dur - 0.05));
    return est;
  }
  function getCurrentTime() {
    if (seekDrag.active) return seekDrag.ratio * (getDuration() || 0);
    if (state.videoMode && feedVideoEl) return feedVideoEl.currentTime || state.currentTime || 0;
    if (audioEl && activeSrc && audioEl.readyState >= 1) return smoothAudioTime(audioEl);
    return state.currentTime || 0;
  }
  function seekTo(sec) {
    const dur = getDuration() || 0;
    sec = Math.max(0, Number(sec) || 0);
    if (dur > 0) sec = Math.min(sec, Math.max(0, dur - 0.15));
    state.currentTime = sec;
    if (state.videoMode && feedVideoEl) { try { feedVideoEl.currentTime = sec; } catch (_) {} }
    else if (audioEl && activeSrc) { try { audioEl.currentTime = sec; } catch (_) {} }
    updateProgressUI();
    try { syncNativeMediaState(true); } catch (_) {}
  }

  function applyResolution(track, cand, r) {
    const idx = (track.candidates || []).indexOf(cand);
    if (idx >= 0) track.activeCandidateIndex = idx;
    track.source = cand.source;
    track.sourceName = S.SOURCE_LABELS[cand.source] || cand.source;
    track.audioUrl = r.url;
    track.qualityTag = r.qualityTag || '';
    track.preview = !!r.preview;
    track._qualityWant = state.quality;
    track._resolvedAt = Date.now();
    if (r.duration && (!track.duration || Math.abs(track.duration - r.duration) > 3)) track.duration = Math.round(r.duration);
    if (!track.coverUrl && r.coverUrl) track.coverUrl = r.coverUrl;
    if (r.lyrics && r.lyrics.length) { track.lyrics = r.lyrics; track.lyricsState = 'synced'; }
    state.remote[track.id] = track;
    schedulePersist();
    return r;
  }

  // V1.0.4：记录已确认坏掉的直链（30 分钟过期）
  const deadUrls = new Map();
  function isDeadUrl(u) {
    if (!u) return false;
    const at = deadUrls.get(u);
    if (!at) return false;
    if (Date.now() - at > 30 * 60 * 1000) { deadUrls.delete(u); return false; }
    return true;
  }

  // V1.5.11：所有模式/搜索/喜欢的播放解析都优先跟随设置页选中的平台；酷我/酷狗彻底不参与自动解析
  function playbackSourceOrder() {
    const primary = feedModePrimarySource();
    const out = [];
    [primary, 'qishui', 'netease', 'qq'].forEach((src) => {
      if (src && out.indexOf(src) < 0) out.push(src);
    });
    return out;
  }

  async function resolveTrack(track, token) {
    if (!track || track.isLocal) return null;
    // V1.5.4：B 站导入的曲目永远只用 B 站音频，绝不因为失败/过期被汽水 30s 试听或其它音源顶替
    const isBiliTrack = !!(track.bili || track.source === 'bilibili' || (Array.isArray(track.candidates) && track.candidates.some((c) => c && c.source === 'bilibili')));
    if (!Array.isArray(track.candidates)) track.candidates = [];
    if (isBiliTrack && !track.candidates.length) return null;
    const prefOrder = playbackSourceOrder();
    const usableCands = isBiliTrack
      ? track.candidates.filter((c) => c && c.source === 'bilibili')
      : track.candidates.filter((c) => c && !DEAD_PLAY_SOURCES.includes(c.source) && prefOrder.indexOf(c.source) >= 0);
    const order = usableCands.map((c, i) => ({ c, i }))
      .sort((a, b) => (prefOrder.indexOf(a.c.source) - prefOrder.indexOf(b.c.source)) || (a.i - b.i));
    const sameTrack = (cand) => {
      if (!cand) return false;
      if (typeof S.matchSameTrack !== 'function') return true;
      const m = S.matchSameTrack(track, cand);
      return !!(m && m.ok);
    };
    const tryOne = async (cand) => {
      if (!cand || cand._bad) return null;
      if (DEAD_PLAY_SOURCES.includes(cand.source)) return null;
      if (cand.source === 'bilibili' && cand.meta && cand.meta.bvid && cand.meta.cid) {
        const at = Number(cand.meta.urlAt || 0);
        if (!cand.audioUrl || !at || (Date.now() - at > 20 * 60 * 1000)) {
          try {
            const pu = await biliPlayUrl(cand.meta.bvid, cand.meta.cid);
            cand.audioUrl = pu.url; cand.qualityTag = pu.qualityTag || cand.qualityTag; cand.meta.urlAt = Date.now();
            track.audioUrl = pu.url; track.qualityTag = cand.qualityTag; track._qualityWant = state.quality; track._resolvedAt = Date.now();
          } catch (_) {}
        }
      }
      const rc = cand._resolved;
      if (rc && rc.quality === state.quality && rc.data && rc.at && (Date.now() - rc.at < 20 * 60 * 1000) && !isDeadUrl(rc.data.url)) return rc.data;
      const r = await S.resolveCandidate(cand, state.quality);
      if (r && r.url) cand._resolved = { quality: state.quality, at: Date.now(), data: r };
      return r;
    };
    const consider = async (cand, r) => {
      if (!r || !r.url) return null;
      if (!sameTrack(cand)) return null;
      if (isDeadUrl(r.url)) { cand._bad = true; return null; }
      // 播放前先体检直链：明确坏链（4xx/5xx / 返回网页）直接淘汰换下一条；网络抖动（null）放行给播放器试
      // V1.0.11：网页版跳过前置 HEAD 体检，直接交给 audio 播放（失败由 error 事件自动换源），首曲出声更快
      const isWebMode = !!(window.SuiTingPlatform && window.SuiTingPlatform.isWeb);
      let ok = true;
      if (!isWebMode) {
        try { ok = await S.probeAudioUrl(r.url); } catch (_) { ok = null; }
      }
      if (ok === false) {
        deadUrls.set(r.url, Date.now());
        cand._bad = true;
        if (cand._resolved) cand._resolved = null;
        return null;
      }
      // 试听识别：接口标记 preview，或解析出的实际时长明显短于原曲（避免把 30/60 秒试听当完整版）
      // V1.5.11：宁可静默跳过也不播放试听版，等下一首完整版
      const td = Number(track.duration) || 0;
      const rd = Number(r.duration) || 0;
      const streamPreview = !!r.preview || (td > 0 && rd > 0 && Math.abs(td - rd) > 8);
      if (streamPreview) return null;
      return applyResolution(track, cand, r);
    };
    for (let k = 0; k < order.length; k++) {
      if (token !== playToken) return null;
      if (!sameTrack(order[k].c)) continue;
      const r = await tryOne(order[k].c);
      if (token !== playToken) return null;
      const ok = await consider(order[k].c, r);
      if (token !== playToken) return null;
      if (ok) return ok;
    }
    // 候选源都失败/候选只有酷我酷狗 → 按选中平台优先顺序跨源扩展同曲（严格同曲过滤，不允许翻唱/伴奏/Live/DJ 混入）
    // V1.5.4：B 站音频失败时不跨源，宁可不播也不拿汽水试听顶替
    if (isBiliTrack) return null;
    try {
      const added = await S.expandCandidates(track, [], 12, { sources: prefOrder });
      if (token !== playToken) return null;
      for (let k = 0; k < added.length; k++) {
        const c = added[k];
        if (!c || DEAD_PLAY_SOURCES.includes(c.source) || !sameTrack(c)) continue;
        if (prefOrder.indexOf(c.source) < 0) continue;
        if (track.candidates.some((x) => x && x.source === c.source && String(x.sourceId) === String(c.sourceId))) continue;
        track.candidates.push(c);
        const r = await tryOne(c);
        if (token !== playToken) return null;
        const ok = await consider(c, r);
        if (token !== playToken) return null;
        if (ok) return ok;
      }
    } catch (_) {}
    return null;
  }

  // 随听池子里移除某首歌（所有模式），保持指针不越界
  function dropFromFeedPool(id) {
    let found = false;
    FEED_MODE_KEYS.forEach((m) => {
      const pool = state.feedPools[m] || [];
      let i = pool.indexOf(id);
      while (i >= 0) {
        pool.splice(i, 1);
        found = true;
        if (i < (state.feedIndex[m] || 0)) state.feedIndex[m] = Math.max(0, (state.feedIndex[m] || 0) - 1);
        i = pool.indexOf(id);
      }
      if ((state.feedIndex[m] || 0) > pool.length - 1) state.feedIndex[m] = Math.max(0, pool.length - 1);
    });
    return found;
  }

  // 标记一首歌为「不可播」：持久保存 + 从随听池子移除（以后刷歌不再出现）
  function markUnplayable(track) {
    if (!track || track.isLocal) return false;
    if (!state.unplayable || typeof state.unplayable !== 'object') state.unplayable = {};
    state.unplayable[track.id] = Date.now();
    const keys = Object.keys(state.unplayable);
    if (keys.length > 500) {
      keys.sort((a, b) => state.unplayable[a] - state.unplayable[b]);
      keys.slice(0, keys.length - 500).forEach((k) => { delete state.unplayable[k]; });
    }
    const wasInFeed = dropFromFeedPool(track.id);
    schedulePersist();
    return wasInFeed;
  }

  // 一首歌解析/播放彻底失败：标记不可播 + 从池子删除 + 自动跳下一首（永不弹「暂时无法播放」）
  function handleTrackUnplayable(track) {
    if (!track) return;
    // V1.5.5：B 站曲目播放失败绝不能自动跳到下一首（否则用户点上面却听到下面那首）
    if (track.bili || track.source === 'bilibili') {
      state.isPlaying = false;
      state._audioRetry = 0;
      track._audioRetry = 0;
      (track.candidates || []).forEach((c) => { if (c && c.source === 'bilibili') { c._bad = false; c._resolved = null; } });
      updateTransportUI();
      schedulePersist();
      toast('B 站音频加载失败，请检查网络后再点一次播放');
      return;
    }
    const wasInFeed = markUnplayable(track);
    const now = Date.now();
    if (now - (state._autoSkipAt || 0) > 10000) state._autoSkipCount = 0;
    state._autoSkipAt = now;
    const count = state._autoSkipCount || 0;
    if (state.view === 'feed' && wasInFeed) {
      state._autoSkipCount = count + 1;
      const mode = state.feedMode;
      const pool = state.feedPools[mode] || [];
      if (count < 5 && pool.length) {
        if (state.feedIndex[mode] > pool.length - 1) state.feedIndex[mode] = Math.max(0, pool.length - 1);
        renderFeed();
        onFeedIndexChange();
        return;
      }
      if (count < 6) {
        // 整个池子都是坏歌 → 重新拉一批（拉回的曲目会自动跳过 unplayable），最多连续补 2 次
        const refill = state._feedRefillCount || 0;
        if (refill < 2) {
          state._feedRefillCount = refill + 1;
          state._autoSkipCount = 0;
          renderFeed();
          loadFeedBatch(mode, { autoplay: true });
          return;
        }
      }
    }
    // 其它场景（搜索 / 歌单 / 队列）：静默切到下一首
    if (state.queue && state.queue.length > 1 && count < 6) {
      state._autoSkipCount = count + 1;
      playNext();
      return;
    }
    toast('这首歌暂无可用音源，已跳过');
  }

  function applySpeed() {
    const sp = currentSpeed();
    if (el.speed_title_val) el.speed_title_val.textContent = speedLabel(sp);
    try { if (audioEl) audioEl.playbackRate = sp; } catch (_) {}
    try { if (feedVideoEl) feedVideoEl.playbackRate = sp; } catch (_) {}
    if (el.more_speed_val) el.more_speed_val.textContent = speedLabel(sp);
  }

  async function startAudio(track, opts) {
    opts = opts || {};
    if (!track) return;
    const token = ++playToken;
    ensureAudio();
    track = registerRemote(track) || track;
    state.currentTrackId = track.id;
    state.videoMode = false;
    // V1.5.5：歌词在点击播放时就开始匹配，不等音频解析/缓存完成（避免 B 站歌一直无歌词）
    if (!track.isVideo && hasLyricsSource(track) && !(track.lyrics && track.lyrics.length) && track.lyricsState !== 'loading') loadLyricsFor(track);

    let info = null;
    // V1.5.5：B 站音频必须播放本地缓存（blob / 手机本地文件），不能直接把 CDN 直链交给 <audio>：
    // 安卓 WebView 无法携带 B 站要求的 Referer/桌面 UA，直链必 403；下载失败后还会自动跳到下一首。
    if (track.bili && !track._biliCachedUrl) {
      setResolving(true);
      try {
        if (track._biliCaching) { try { await track._biliCaching; } catch (_) {} }
        if (!track._biliCachedUrl && track.biliCacheId) { try { await hydrateBiliCache(); } catch (_) {} }
        if (!track._biliCachedUrl) { try { await cacheBiliTrack(track, { quiet: true }); } catch (_) {} }
      } catch (_) {}
      if (token !== playToken) { setResolving(false); return; }
      setResolving(false);
    }
    if (track.bili && track._biliCachedUrl) {
      info = { url: track._biliCachedUrl, preview: false, qualityTag: '本地缓存' };
    } else if (track.isLocal) {
      if (!track.audioUrl) { toast('本地文件不可用，请重新添加'); return; }
      info = { url: track.audioUrl, preview: false, qualityTag: '本地' };
    } else if (track.audioUrl && track._qualityWant === state.quality && track._resolvedAt && (Date.now() - track._resolvedAt < 25 * 60 * 1000)) {
      info = { url: track.audioUrl, preview: !!track.preview, qualityTag: track.qualityTag || '' };
    } else {
      setResolving(true);
      let res = null;
      try { res = await resolveTrack(track, token); } catch (_) { res = null; }
      if (token !== playToken) { return; }
      setResolving(false);
      if (!res || !res.url) {
        state.isPlaying = false;
        updateTransportUI();
        handleTrackUnplayable(track);
        return;
      }
      info = { url: res.url, preview: !!res.preview, qualityTag: res.qualityTag || '' };
    }

    const a = ensureAudio();
    // V1.5.4：音频开始前先停掉随听视频，避免视频与播放器同时出声
    enforceSingleMedia(a);
    try { syncFeedVideoOverlay(); } catch (_) {}
    const seekToSec = typeof opts.seekTo === 'number' && opts.seekTo > 0 ? opts.seekTo : 0;
    const isNewSrc = activeSrc !== info.url;
    switchingSrc = true;
    try {
      if (isNewSrc) {
        activeSrc = info.url;
        pendingSeek = seekToSec;
        a.src = info.url;
        try { a.load(); } catch (_) {}
      } else if (seekToSec > 0 && Math.abs((a.currentTime || 0) - seekToSec) > 1.5) {
        try { a.currentTime = seekToSec; } catch (_) {}
      }
      state.currentTime = seekToSec || (isNewSrc ? 0 : (a.currentTime || 0));
      try { a.playbackRate = currentSpeed(); } catch (_) {}
      state.isPlaying = true;
      updateNowPlayingUI(track);
      updateTransportUI();
    } finally {
      setTimeout(() => { switchingSrc = false; }, 0);
    }
    try {
      const p = a.play();
      if (p && p.catch) {
        p.catch((err) => {
          if (token !== playToken) return;
          state.isPlaying = false;
          updateTransportUI();
          if (err && err.name === 'NotAllowedError') { /* 需要用户手势：显示「点击播放」 */ }
          else onAudioError();
        });
      }
    } catch (_) {}
    if (!track.isVideo && hasLyricsSource(track) && !(track.lyrics && track.lyrics.length) && track.lyricsState !== 'loading') loadLyricsFor(track);
    if (!track.isVideo && track.lyrics && track.lyrics.length) scheduleLyricAutoSync(track, 700);
    if (opts.manual && track.source) bumpSourcePlay(track.source);
    schedulePersist();
  }

  // 统计「用户主动听某个平台」的次数（用于随听刷歌的音源比例自适应）
  function bumpSourcePlay(source) {
    if (!source || !S.SOURCE_ORDER.includes(source)) return;
    if (!state.taste.sourcePlays || typeof state.taste.sourcePlays !== 'object') state.taste.sourcePlays = {};
    state.taste.sourcePlays[source] = (Number(state.taste.sourcePlays[source]) || 0) + 1;
    schedulePersist();
  }

  function onAudioEnded() {
    if (state.playMode === 'single') {
      seekTo(0);
      if (audioEl) { try { audioEl.play().catch(() => {}); } catch (_) {} }
      return;
    }
    playNext();
  }

  function onAudioError() {
    if (switchingSrc) return;
    const track = getTrack(state.currentTrackId);
    if (!track) { state.isPlaying = false; updateTransportUI(); return; }
    if (track.isLocal) { state.isPlaying = false; updateTransportUI(); toast('本地文件播放失败'); return; }
    const a = audioEl;
    if (!a) return;
    const errSrc = a.src || activeSrc;
    // 迟到的旧 src 错误（已经切到别的地址了）→ 忽略
    if (activeSrc && errSrc && errSrc !== activeSrc) return;
    if (errSrc) deadUrls.set(errSrc, Date.now());
    const curCand = (track.candidates || [])[track.activeCandidateIndex];
    if (curCand) curCand._bad = true;
    (track.candidates || []).forEach((c) => {
      if (!c) return;
      if (c === curCand || (c._resolved && c._resolved.data && c._resolved.data.url === errSrc)) c._resolved = null;
    });
    track.audioUrl = '';
    track._resolvedAt = 0;
    const n = track._audioRetry || 0;
    if (n >= 3) {
      track._audioRetry = 0;
      state.isPlaying = false;
      updateTransportUI();
      handleTrackUnplayable(track);
      return;
    }
    track._audioRetry = n + 1;
    const at = state.currentTime || 0;
    activeSrc = '';
    startAudio(track, { seekTo: at });
  }

  function playTrack(track, opts) {
    opts = opts || {};
    if (typeof track === 'string') track = getTrack(track);
    if (!track) return;
    track = registerRemote(track) || track;
    state.currentTrackId = track.id;
    track._audioRetry = 0;
    if (opts.queue && opts.queue.length) state.queue = opts.queue.slice();
    state.queueIndex = state.queue.indexOf(track.id);
    try { window.__suitingLastPlay = { id: track.id, queue: state.queue.slice(), queueIndex: state.queueIndex, at: Date.now() }; } catch (_) {}
    if (state.queueIndex < 0) { state.queue.unshift(track.id); state.queueIndex = 0; }
    if (!track.isLocal) {
      state.history = state.history.filter((x) => x !== track.id);
      state.history.unshift(track.id);
      if (state.history.length > 80) state.history.length = 80;
    }
    state.currentTime = 0;
    if (track.isVideo) {
      playToken++;
      // V1.5.4：切到随听视频时先把播放器音频停掉
      if (audioEl) pauseMediaSilently(audioEl);
      activeSrc = '';
      state.videoMode = true;
      state.isPlaying = false;
      updateNowPlayingUI(track);
      refreshTrackListsCurrent();
      startFeedVideo();
      schedulePersist();
      return;
    }
    state.videoMode = false;
    // V1.5.4：切到普通音频时立刻停掉随听视频（包括正在缓冲/解析新音源的阶段）
    if (feedVideoEl) { pauseMediaSilently(feedVideoEl); try { syncFeedVideoOverlay(); } catch (_) {} }
    const fvEl = $('view-feed');
    if (fvEl) fvEl.classList.remove('media-keep');
    if (!track.isVideo && hasLyricsSource(track) && !(track.lyrics && track.lyrics.length) && track.lyricsState !== 'loading') loadLyricsFor(track);
    updateNowPlayingUI(track);
    refreshTrackListsCurrent();
    startAudio(track, { seekTo: 0, manual: !!opts.manual });
    schedulePersist();
  }

  function playNext() {
    if (!state.queue.length) return;
    const len = state.queue.length;
    let idx = state.queueIndex;
    if (state.playMode === 'shuffle' && len > 1) {
      let n = idx; let guard = 0;
      while (n === idx && guard++ < 32) n = Math.floor(Math.random() * len);
      idx = n;
    } else {
      idx = (idx + 1) % len;
    }
    let guard = 0;
    while (guard++ < len && !getTrack(state.queue[idx])) {
      idx = (idx + 1) % len;
      state.queue.splice(idx, 1);
      if (!state.queue.length) return;
      idx = idx % state.queue.length;
    }
    state.queueIndex = idx;
    const t = getTrack(state.queue[idx]);
    if (t) playTrack(t);
  }
  function playPrev() {
    if (getCurrentTime() > 4) { seekTo(0); return; }
    if (!state.queue.length) return;
    const len = state.queue.length;
    let idx = (state.queueIndex - 1 + len) % len;
    let guard = 0;
    while (guard++ < len && !getTrack(state.queue[idx])) idx = (idx - 1 + len) % len;
    state.queueIndex = idx;
    const t = getTrack(state.queue[idx]);
    if (t) playTrack(t);
  }
  function cyclePlayMode() {
    const order = ['loop', 'single', 'shuffle'];
    const i = order.indexOf(state.playMode);
    state.playMode = order[(i + 1) % order.length];
    toast(MODE_LABELS[state.playMode]);
    syncMoreSheet();
    if (state.playerOpen) renderPlayer();
    schedulePersist();
  }
  function togglePlay() {
    const track = getTrack(state.currentTrackId);
    if (!track) { onFeedIndexChange(); return; }
    if (track.isVideo) {
      if (!feedVideoEl) { startFeedVideo(); return; }
      state.videoMode = true;
      if (state.isPlaying) {
        try { feedVideoEl.pause(); } catch (_) {}
        state.isPlaying = false;
        updateTransportUI();
        syncFeedVideoOverlay();
      } else {
        // V1.5.4：恢复视频播放前先停掉播放器音频
        enforceSingleMedia(feedVideoEl);
        try {
          const p = feedVideoEl.play();
          if (p && p.catch) p.catch(() => { state.isPlaying = false; updateTransportUI(); syncFeedVideoOverlay(); });
        } catch (_) {}
      }
      return;
    }
    if (state.isPlaying) {
      if (audioEl) { try { audioEl.pause(); } catch (_) {} }
      state.isPlaying = false;
      updateTransportUI();
      schedulePersist();
      return;
    }
    if (audioEl && activeSrc && activeSrc === track.audioUrl && track.audioUrl) {
      enforceSingleMedia(audioEl);
      state.isPlaying = true;
      updateTransportUI();
      try {
        const p = audioEl.play();
        if (p && p.catch) p.catch(() => { state.isPlaying = false; updateTransportUI(); onAudioError(); });
      } catch (_) {}
      return;
    }
    state.isPlaying = true;
    updateTransportUI();
    startAudio(track, { seekTo: state.currentTime || 0 });
  }

  // =========================================================================
  // 7.5 汽水视频（随听里刷出的视频音乐 · 仅竖屏播放）
  // =========================================================================
  let feedVideoEl = null;

  function destroyFeedVideo() {
    const v = feedVideoEl;
    feedVideoEl = null;
    const fvEl = $('view-feed');
    if (fvEl && state.view !== 'feed') fvEl.classList.remove('media-keep');
    if (v) {
      pauseMediaSilently(v);
      try { v.removeAttribute('src'); } catch (_) {}
    }
  }
  function syncFeedVideoOverlay() {
    if (!el.feed_track) return;
    const btn = el.feed_track.querySelector('.fc-video-play');
    if (btn) btn.classList.toggle('hidden', !!state.isPlaying);
  }
  function setupFeedVideo(track) {
    destroyFeedVideo();
    if (!track || !track.isVideo) return;
    const holder = el.feed_track && el.feed_track.querySelector('.feed-card[data-active="1"]');
    const v = holder && holder.querySelector('video.fc-video');
    if (!v) return;
    feedVideoEl = v;
    try { v.muted = false; v.volume = 1; v.referrerPolicy = 'no-referrer'; v.playbackRate = currentSpeed(); } catch (_) {}
    v.addEventListener('play', () => {
      if (feedVideoEl !== v) return;
      try { if (_suppressedPause) _suppressedPause.delete(v); } catch (_) {}
      // V1.5.4：视频开始出声 → 立即停掉播放器音频；两个通道永远只有先点的那个在响
      enforceSingleMedia(v);
      state.videoMode = true;
      state.isPlaying = true;
      updateTransportUI();
      syncFeedVideoOverlay();
    });
    v.addEventListener('pause', () => {
      if (feedVideoEl !== v) return;
      if (consumeSuppressedPause(v)) return;
      // V1.5.6：切到「我的 / 搜索」时安卓 WebView 可能强行暂停已隐藏的 video；
      // 只要不是用户主动点暂停（state.isPlaying 仍为 true）就自动恢复，避免切 Tab 断歌。
      if (state.view !== 'feed' && state.isPlaying && state.currentTrackId === track.id && !v.ended && !v.dataset.failed) {
        const now = Date.now();
        if (!v.__autoResumeAt || now - v.__autoResumeAt > 1200) {
          v.__autoResumeAt = now;
          try {
            const p = v.play();
            if (p && p.catch) p.catch(() => {});
          } catch (_) {}
          return;
        }
      }
      state.isPlaying = false; updateTransportUI(); syncFeedVideoOverlay();
    });
    v.addEventListener('timeupdate', () => { if (feedVideoEl !== v) return; if (state.currentTrackId === track.id) state.currentTime = v.currentTime || 0; });
    v.addEventListener('loadedmetadata', () => {
      if (isFinite(v.duration) && v.duration > 0) track.duration = Math.round(v.duration);
      updateProgressUI();
    });
    v.addEventListener('ended', () => { if (feedVideoEl === v) playNext(); });
    // V1.0.7：视频加载失败不再弹 toast，直接按「不可播」静默跳过并换下一首
    v.addEventListener('error', () => {
      if (feedVideoEl !== v) return;
      try { v.dataset.failed = '1'; } catch (_) {}
      handleTrackUnplayable(track);
    });
    syncFeedVideoOverlay();
  }
  function startFeedVideo() {
    if (!feedVideoEl) { toast('视频还在加载，稍等一下'); return; }
    enforceSingleMedia(feedVideoEl);
    state.videoMode = true;
    state.isPlaying = false;
    updateTransportUI();
    try {
      feedVideoEl.playbackRate = currentSpeed();
      feedVideoEl.referrerPolicy = 'no-referrer';
      const p = feedVideoEl.play();
      if (p && p.catch) p.catch(() => { state.isPlaying = false; updateTransportUI(); syncFeedVideoOverlay(); });
    } catch (_) {}
  }
  // V1.1.6：已彻底移除横屏播放 / 旋转舞台功能，视频音乐统一只按竖屏显示。

  // =========================================================================
  // 6.5 歌词自动音轨同步（V1.5.7）
  // 通过真实音频的「人声中心声道占比 + 人声段/伴奏空隙对比」估计整首歌词偏移量，
  // 让歌词时间轴自动贴合当前正在播放的音轨；检测结果按曲目持久化。
  // =========================================================================
  const LYRIC_SYNC_KEY = 'suiting-lyric-sync-v2';
  const LYRIC_SYNC_LEGACY_KEY = 'suiting-lyric-sync-v1';
  const LYRIC_SYNC_SKIP_MS = 7 * 24 * 3600 * 1000;
  let _lyricSyncMap = null;
  let _lyricSyncToastAt = 0;

  function _lyricSyncNorm(s) {
    return String(s || '').toLowerCase().replace(/[\s\-—–_《》【】\[\]()（）·.,，。!?！？'"“”‘’]/g, '');
  }
  function lyricSyncHash(track) {
    const ls = (track && Array.isArray(track.lyrics)) ? track.lyrics : [];
    if (!ls.length) return '';
    const f = ls[0] || {}, l = ls[ls.length - 1] || {};
    return ls.length + '|' + (Number(f.t) || 0).toFixed(2) + '|' + (Number(l.t) || 0).toFixed(2) + '|' + String(f.text || '').slice(0, 16);
  }
  function _readLyricSyncRec(rec) {
    if (!rec || !isFinite(Number(rec.shift))) return null;
    return {
      shift: Math.max(-30, Math.min(30, Number(rec.shift) || 0)),
      at: Number(rec.at) || 0,
      hash: String(rec.hash || ''),
      conf: Number(rec.conf) || 0,
      rawShift: Number(rec.rawShift) || 0,
      auto: rec.auto !== false
    };
  }
  function getLyricSyncMap() {
    if (_lyricSyncMap) return _lyricSyncMap;
    _lyricSyncMap = {};
    let hasV2 = false;
    try {
      const txt = localStorage.getItem(LYRIC_SYNC_KEY);
      hasV2 = txt !== null;
      const raw = JSON.parse(txt || '{}');
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        Object.keys(raw).forEach((id) => {
          const rec = _readLyricSyncRec(raw[id]);
          if (rec) _lyricSyncMap[id] = rec;
        });
      }
    } catch (_) { _lyricSyncMap = {}; }
    // V1.5.9：旧版非 B 站曲目可能把不同版本混在同一个 id 下，自动同步结果不可信，升级后重算；
    // 只迁移 B 站曲目（bili:...，Billie Jean / 战无不胜等不受版本冲突影响）和用户手动校准结果。
    if (!hasV2) {
      try {
        const oldRaw = JSON.parse(localStorage.getItem(LYRIC_SYNC_LEGACY_KEY) || '{}');
        if (oldRaw && typeof oldRaw === 'object' && !Array.isArray(oldRaw)) {
          Object.keys(oldRaw).forEach((id) => {
            const rec = _readLyricSyncRec(oldRaw[id]);
            if (!rec) return;
            if (String(id).indexOf('bili:') === 0 || rec.auto === false) _lyricSyncMap[id] = rec;
          });
        }
        try { localStorage.setItem(LYRIC_SYNC_KEY, JSON.stringify(_lyricSyncMap)); } catch (_) {}
      } catch (_) {}
    }
    return _lyricSyncMap;
  }
  function saveLyricSyncMap() {
    try {
      const map = getLyricSyncMap();
      const ids = Object.keys(map);
      if (ids.length > 400) {
        ids.sort((a, b) => (Number(map[a].at) || 0) - (Number(map[b].at) || 0));
        ids.slice(0, ids.length - 400).forEach((id) => { delete map[id]; });
      }
      localStorage.setItem(LYRIC_SYNC_KEY, JSON.stringify(map));
    } catch (_) {}
  }
  function getLyricShift(track) {
    if (!track || !track.id) return 0;
    const rec = getLyricSyncMap()[track.id];
    if (!rec || !isFinite(Number(rec.shift))) return 0;
    const h = lyricSyncHash(track);
    if (rec.hash && h && rec.hash !== h) return 0;
    return Math.max(-30, Math.min(30, Number(rec.shift) || 0));
  }
  function refreshLyricSyncUI(track) {
    try { if (state.playerOpen && (!track || state.currentTrackId === track.id)) updateLyricHighlight(true); } catch (_) {}
    try {
      if (window.SuiTingLyricStage) {
        if (typeof window.SuiTingLyricStage.refresh === 'function') window.SuiTingLyricStage.refresh();
        else if (typeof window.SuiTingLyricStage.transportChanged === 'function') window.SuiTingLyricStage.transportChanged();
      }
    } catch (_) {}
  }
  function setLyricShift(track, shift, meta) {
    if (!track || !track.id) return;
    const map = getLyricSyncMap();
    const s = Math.round(Math.max(-30, Math.min(30, Number(shift) || 0)) * 100) / 100;
    map[track.id] = {
      shift: s,
      at: Date.now(),
      hash: lyricSyncHash(track),
      conf: Math.round((Number(meta && meta.margin) || 0) * 1000) / 1000,
      rawShift: Math.round((Number(meta && meta.rawShift) || 0) * 100) / 100,
      auto: !(meta && meta.manual)
    };
    saveLyricSyncMap();
    refreshLyricSyncUI(track);
  }
  function clearLyricShift(track) {
    if (!track || !track.id) return;
    const map = getLyricSyncMap();
    if (map[track.id]) { delete map[track.id]; saveLyricSyncMap(); refreshLyricSyncUI(track); }
  }

  // ---- 轻量 DSP：双二阶带通 + 立体声中/侧声道人声活动特征 ----
  function _syncBiquad(type, fc, fs, q) {
    const w0 = 2 * Math.PI * fc / fs;
    const cs = Math.cos(w0);
    const al = Math.sin(w0) / (2 * (q || 0.707));
    const a0 = 1 + al;
    if (type === 'highpass') {
      return { b0: ((1 + cs) / 2) / a0, b1: -(1 + cs) / a0, b2: ((1 + cs) / 2) / a0, a1: (-2 * cs) / a0, a2: (1 - al) / a0 };
    }
    return { b0: ((1 - cs) / 2) / a0, b1: (1 - cs) / a0, b2: ((1 - cs) / 2) / a0, a1: (-2 * cs) / a0, a2: (1 - al) / a0 };
  }
  function _syncFilter(x, c) {
    const out = new Float32Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      const y = c.b0 * v + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = y;
      out[i] = y;
    }
    return out;
  }
  function lyricSyncFeaturesFromBuffer(buf) {
    if (!buf || !buf.sampleRate || !buf.numberOfChannels) return null;
    const sr = Number(buf.sampleRate) || 44100;
    const ch = buf.numberOfChannels;
    const ch0 = buf.getChannelData(0);
    const ch1 = ch > 1 ? buf.getChannelData(1) : null;
    if (!ch0 || ch0.length < sr * 2) return null;
    const step = Math.max(1, Math.round(sr / 8000));
    const effFs = sr / step;
    const len = Math.floor(ch0.length / step);
    if (len < effFs * 4) return null;
    const mid = new Float32Array(len);
    const side = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const base = i * step;
      let sm = 0, ss = 0;
      for (let k = 0; k < step; k++) {
        const l = ch0[base + k] || 0;
        const r = ch1 ? (ch1[base + k] || 0) : l;
        sm += l + r;
        ss += l - r;
      }
      mid[i] = sm / (2 * step);
      side[i] = ss / (2 * step);
    }
    const hp = _syncBiquad('highpass', 250, effFs, 0.707);
    const lp = _syncBiquad('lowpass', 3600, effFs, 0.707);
    const fm = _syncFilter(_syncFilter(mid, hp), lp);
    const fsd = ch1 ? _syncFilter(_syncFilter(side, hp), lp) : null;
    const hop = Math.max(1, Math.round(effFs * 0.02));
    const n = Math.floor(len / hop);
    if (n < 100) return null;
    const em = new Float64Array(n);
    const es = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const base = i * hop;
      let a = 0, b = 0;
      for (let k = 0; k < hop; k++) {
        const mv = fm[base + k] || 0;
        a += mv * mv;
        if (fsd) { const sv = fsd[base + k] || 0; b += sv * sv; }
      }
      em[i] = Math.sqrt(a / hop);
      es[i] = fsd ? Math.sqrt(b / hop) : 0;
    }
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (fsd) {
        // 人声通常居中：中声道能量高、侧声道能量低；用占比抑制伴奏
        const ratio = em[i] / (es[i] + 0.0001);
        const dom = Math.max(0, Math.min(1.6, (ratio - 1.12) / 0.85));
        raw[i] = em[i] * dom;
      } else {
        raw[i] = em[i];
      }
    }
    // 220ms 平滑
    const win = 11;
    const sm = new Float32Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += raw[i];
      if (i >= win) sum -= raw[i - win];
      sm[i] = sum / Math.min(i + 1, win);
    }
    const sorted = Array.prototype.slice.call(sm).sort((a, b) => a - b);
    const p90 = sorted[Math.floor(sorted.length * 0.9)] || 1e-6;
    for (let i = 0; i < n; i++) sm[i] = sm[i] / p90;
    return { vs: sm, frameSec: hop / effFs, duration: len / effFs, stereo: !!ch1, frames: n };
  }
  function sanitizeLyricSyncLines(track, lines, duration) {
    const out = [];
    const CREDIT = /^(作词|作曲|编曲|填词|谱曲|制作人|制作|监制|出品|发行|录音|混音|母带|和声|吉他|贝斯|鼓|键盘|弦乐|策划|统筹|企划|营销|版权|词|曲|Lyrics?\s*(?:by)?|Composer|Arranger|Producer|Written(?:\s+by)?|Mixed|Master(?:ing|ed)?|Recorded(?:\s+by)?|Vocals?|Backing|Guitar|Bass|Drums|Piano|Strings|Label|Publisher|Copyright|OP|SP|ISRC)\s*[:：]/i;
    const titleK = _lyricSyncNorm(track && track.title);
    const artistK = _lyricSyncNorm(String((track && track.artist) || '').split(/[\/,&、，]|feat\.?/i)[0]);
    (lines || []).forEach((l) => {
      if (!l) return;
      const t = Number(l.t);
      const text = String(l.text || '').trim();
      if (!isFinite(t) || t < 0 || t > duration - 0.3 || !text) return;
      if (CREDIT.test(text) || /纯音乐/.test(text)) return;
      const nk = _lyricSyncNorm(text);
      if (t < 4 && ((titleK && titleK.length >= 2 && nk.indexOf(titleK) >= 0) || (artistK && artistK.length >= 2 && nk.indexOf(artistK) >= 0))) return;
      if (out.length && Math.abs(out[out.length - 1].t - t) < 0.18) return;
      out.push({ t: t, text: text });
    });
    return out;
  }
  function _lyricSyncBlocks(ls) {
    const groups = [];
    let cur = [ls[0]];
    for (let i = 1; i < ls.length; i++) {
      if (ls[i].t - ls[i - 1].t > 6.5) { groups.push(cur); cur = []; }
      cur.push(ls[i]);
    }
    if (cur.length) groups.push(cur);
    return groups.map((g) => {
      const gaps = [];
      for (let i = 1; i < g.length; i++) gaps.push(g[i].t - g[i - 1].t);
      gaps.sort((a, b) => a - b);
      const med = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 3.4;
      const tail = Math.min(4.5, Math.max(1.6, med * 0.92));
      return { start: g[0].t, end: g[g.length - 1].t + tail };
    });
  }
  function estimateLyricShiftFromFeatures(feat, track, lines) {
    if (!feat || !feat.vs || !feat.vs.length) return null;
    const dur = Number(feat.duration) || 0;
    if (dur < 6) return null;
    const clean = sanitizeLyricSyncLines(track, lines, dur);
    if (clean.length < 3) return null;
    const blocks = _lyricSyncBlocks(clean);
    if (!blocks.length) return null;
    // 前奏空隙只在整个原始歌词（含标题/制作信息行）都在首句前留了 >6.5s 空白时才算纯伴奏；
    // 避免把「作词/作曲/编曲」等制作信息行过滤掉后，把开头 20 多秒误判成纯伴奏。
    const rawTs = [];
    (lines || []).forEach((l) => {
      if (!l) return;
      const t = Number(l.t);
      if (isFinite(t) && t >= 0 && t <= dur && String(l.text || '').trim()) rawTs.push(t);
    });
    rawTs.sort((a, b) => a - b);
    let lastRawBefore = null;
    for (let i = 0; i < rawTs.length; i++) {
      if (rawTs[i] < blocks[0].start - 0.05) lastRawBefore = rawTs[i];
      else break;
    }
    const gapSpans = [];
    const introClear = (lastRawBefore == null && blocks[0].start > 6.5) || (lastRawBefore != null && blocks[0].start - lastRawBefore > 6.5);
    if (blocks[0].start > 2.2 && introClear) gapSpans.push([0.4, blocks[0].start - 0.45]);
    for (let i = 0; i < blocks.length - 1; i++) {
      const a = blocks[i].end + 0.6, b = blocks[i + 1].start - 0.4;
      if (b - a > 1.0) gapSpans.push([a, b]);
    }
    const tailGapStart = blocks[blocks.length - 1].end + 1.0;
    if (dur - tailGapStart > 1.8) gapSpans.push([tailGapStart, dur - 0.4]);

    const vs = feat.vs;
    const fs = feat.frameSec || 0.02;
    const n = vs.length;
    const pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + vs[i];
    function meanRange(a, b) {
      a = Math.max(0, a); b = Math.min(dur, b);
      if (b - a < 0.12) return null;
      let ia = Math.floor(a / fs), ib = Math.ceil(b / fs);
      if (ia < 0) ia = 0; if (ib > n) ib = n;
      if (ib - ia < 2) return null;
      return (pre[ib] - pre[ia]) / (ib - ia);
    }
    function score(shift) {
      let sv = 0, sw = 0;
      for (let i = 0; i < blocks.length; i++) {
        const a = blocks[i].start - shift, b = blocks[i].end - shift;
        if (a < 0.05 || b > dur + 1.4) return -99;
        const m = meanRange(a, b);
        if (m == null) continue;
        const w = Math.max(0.2, b - a);
        sv += m * w; sw += w;
      }
      if (sw < 0.8) return -99;
      const vm = sv / sw;
      let gv = 0, gw = 0;
      for (let i = 0; i < gapSpans.length; i++) {
        const a = gapSpans[i][0] - shift, b = gapSpans[i][1] - shift;
        const m = meanRange(a, b);
        if (m == null) continue;
        const w = Math.max(0.2, Math.min(b, dur) - Math.max(a, 0));
        gv += m * w; gw += w;
      }
      const gm = gw > 0 ? gv / gw : 0;
      let ov = 0, on = 0;
      for (let i = 0; i < blocks.length; i++) {
        const h = blocks[i].start - shift;
        if (h < 0.85 || h + 1.0 > dur) continue;
        const after = meanRange(h + 0.05, h + 1.0);
        const before = meanRange(h - 1.0, h - 0.05);
        if (after != null && before != null) { ov += (after - before); on++; }
      }
      const om = on ? ov / on : 0;
      return vm - 0.55 * gm + 0.35 * om;
    }
    // 自动校准只处理常见的整首偏移（前奏/剪辑差几秒）；超大偏移极易被相似段带偏，不自动猜测
    const maxShift = Math.min(8, Math.max(5, dur * 0.25));
    let bestS = 0, bestV = -1e9;
    let secondV = -1e9;
    const coarse = [];
    for (let s = -maxShift; s <= maxShift + 1e-6; s += 0.1) {
      const ss = Math.round(s * 100) / 100;
      const v = score(ss);
      coarse.push({ s: ss, v: v });
      if (v > bestV) { bestV = v; bestS = ss; }
    }
    // 二次精细搜索（20ms 级）
    let fineS = bestS, fineV = bestV;
    for (let s = bestS - 0.45; s <= bestS + 0.45 + 1e-6; s += 0.02) {
      const ss = Math.round(s * 1000) / 1000;
      const v = score(ss);
      if (v > fineV) { fineV = v; fineS = ss; }
    }
    for (let i = 0; i < coarse.length; i++) {
      if (Math.abs(coarse[i].s - fineS) > 1.2 && coarse[i].v > secondV) secondV = coarse[i].v;
    }
    if (secondV < -1e8) secondV = -99;
    const score0 = score(0);
    const margin = fineV - secondV;
    const delta0 = fineV - score0;
    const atEdge = Math.abs(fineS) >= maxShift - 0.15;
    // 收紧阈值：正常歌曲里偶然也有能量相似段（如 2 段式副歌），旧阈值 0.03/0.055 会把
    // 对齐好的歌词误判成提前/延后 2~3 秒。实测真实整首偏移的 margin≥0.07、delta0≥0.11，
    // 误判样本只有 margin 0.03~0.05 / delta0 0.05~0.10，这里取中间值区分。
    const needMargin = (feat.stereo ? 0.055 : 0.07) + (atEdge ? 0.02 : 0);
    const needDelta = (feat.stereo ? 0.095 : 0.13) + (atEdge ? 0.02 : 0);
    let accepted = fineV > 0.2 && margin >= needMargin && delta0 >= needDelta;
    let shift = fineS;
    if (Math.abs(fineS) < 0.35) { accepted = true; shift = 0; }
    else if (!accepted) shift = 0;
    return {
      shift: Math.round(shift * 100) / 100,
      rawShift: Math.round(fineS * 100) / 100,
      accepted: accepted,
      score: Math.round(fineV * 1000) / 1000,
      score0: Math.round(score0 * 1000) / 1000,
      second: Math.round(secondV * 1000) / 1000,
      margin: Math.round(margin * 1000) / 1000,
      delta0: Math.round(delta0 * 1000) / 1000,
      stereo: !!feat.stereo,
      lines: clean.length,
      blocks: blocks.length,
      duration: Math.round(dur * 100) / 100
    };
  }

  // ---- 自动分析当前音轨：优先直接读取本地缓存/本地文件，远程曲目经代理/原生读取 ----
  function _syncBlobFromData(data) {
    try {
      if (!data) return null;
      if (typeof Blob !== 'undefined' && data instanceof Blob) return data.size > 1024 ? data : null;
      if (typeof ArrayBuffer !== 'undefined') {
        if (data instanceof ArrayBuffer) { const b = new Blob([data]); return b.size > 1024 ? b : null; }
        if (ArrayBuffer.isView && ArrayBuffer.isView(data)) { const b = new Blob([data.buffer]); return b.size > 1024 ? b : null; }
      }
      if (typeof data === 'object') {
        if (data.type === 'Buffer' && Array.isArray(data.data)) { const b = new Blob([new Uint8Array(data.data)]); return b.size > 1024 ? b : null; }
        if (typeof data.base64 === 'string') data = data.base64;
        else if (typeof data.data === 'string') data = data.data;
        else return null;
      }
      if (typeof data === 'string') {
        let str = String(data).trim();
        const m = str.match(/^data:[^;]+;base64,([\s\S]*)$/);
        if (m) str = m[1];
        str = str.replace(/\s+/g, '');
        if (str.length > 1500) {
          const bin = atob(str);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const b = new Blob([bytes]);
          if (b.size > 1024) return b;
        }
      }
    } catch (_) {}
    return null;
  }
  async function _syncFetchBlob(url, opts) {
    opts = opts || {};
    const u = String(url || '');
    if (!u) return null;
    if (/^(blob:|data:)/i.test(u)) {
      try { const r = await fetch(u); if (r && r.ok) { const b = await r.blob(); if (b && b.size > 20000) return b; } } catch (_) {}
      return null;
    }
    const isWeb = !!(window.SuiTingPlatform && window.SuiTingPlatform.isWeb);
    const headers = opts.headers || {};
    // 1) 同源/直接 fetch（B 站 CDN、网页测试等）
    try {
      const timeout = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = timeout ? setTimeout(() => { try { timeout.abort(); } catch (_) {} }, 15000) : 0;
      try {
        const r = await fetch(u, { cache: 'no-store', headers: headers, signal: timeout ? timeout.signal : undefined });
        if (r && r.ok) { const b = await r.blob(); if (b && b.size > 20000) return b; }
      } finally { if (timer) clearTimeout(timer); }
    } catch (_) {}
    // 2) 网页版经同源代理（支持 126.net/qq.com/bilivideo 等白名单域名）
    if (isWeb) {
      try {
        const rp = await fetch('./__proxy?url=' + encodeURIComponent(u), { cache: 'no-store' });
        if (rp && rp.ok) { const b = await rp.blob(); if (b && b.size > 20000) return b; }
      } catch (_) {}
    } else {
      // 3) 安卓 Capacitor 原生请求（CapacitorHttp 可跨域 + 大文件 arraybuffer）
      const C = window.Capacitor;
      const tries = [];
      const reqOpts = { url: u, method: 'GET', headers: headers, responseType: 'arraybuffer', connectTimeout: 12000, readTimeout: 25000 };
      if (C && typeof C.nativePromise === 'function') {
        tries.push(() => C.nativePromise('CapacitorHttp', 'request', reqOpts));
        tries.push(() => C.nativePromise('CapacitorHttp', 'request', Object.assign({}, reqOpts, { responseType: 'blob' })));
      }
      if (C && C.Plugins && C.Plugins.CapacitorHttp && typeof C.Plugins.CapacitorHttp.get === 'function') {
        tries.push(() => C.Plugins.CapacitorHttp.get(reqOpts));
      }
      for (let i = 0; i < tries.length; i++) {
        try {
          const r = await tries[i]();
          if (r && r.status >= 200 && r.status < 300 && r.data != null) {
            const b = _syncBlobFromData(r.data);
            if (b && b.size > 20000) return b;
          }
        } catch (_) {}
      }
    }
    return null;
  }
  async function fetchSyncAudioBlob(track) {
    if (!track) return null;
    const list = [];
    const add = (u, kind) => {
      const s = String(u || '');
      if (!s) return;
      if (!list.some((x) => x.u === s)) list.push({ u: s, kind: kind || 'remote' });
    };
    if (track._biliCachedUrl) add(track._biliCachedUrl, 'local');
    if (track.isLocal && track.audioUrl) add(track.audioUrl, 'local');
    if (track.bili && !track._biliCachedUrl) {
      try { await cacheBiliTrack(track, { quiet: true }); } catch (_) {}
      if (track._biliCachedUrl) add(track._biliCachedUrl, 'local');
    }
    const cand = (track.candidates || [])[Number(track.activeCandidateIndex) || 0] || (track.candidates || [])[0] || null;
    if (track.audioUrl) add(track.audioUrl, track.bili ? 'bili' : 'remote');
    if (cand && cand.audioUrl) add(cand.audioUrl, track.bili ? 'bili' : 'remote');
    if (track.bili) {
      if (track.bili.url) add(track.bili.url, 'bili');
      (track.bili.urls || []).forEach((u) => add(u, 'bili'));
      (track.biliCacheUrls || []).forEach((u) => add(u, 'bili'));
    }
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      try {
        let blob = null;
        if (item.kind === 'bili' && typeof biliFetchBlob === 'function') {
          try { blob = await biliFetchBlob(item.u); } catch (_) {}
        }
        if (!blob || blob.size <= 20000) {
          const headers = item.kind === 'bili' && typeof biliHeaders === 'function' ? biliHeaders(item.u) : {};
          blob = await _syncFetchBlob(item.u, { headers: headers });
        }
        if (blob && blob.size > 20000) return blob;
      } catch (_) {}
    }
    return null;
  }
  async function decodeSyncAudioBlob(blob) {
    if (!blob || blob.size < 20000) return null;
    const ab = await blob.arrayBuffer();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || typeof AC.prototype.decodeAudioData !== 'function') return null;
    let ctx = null;
    try {
      ctx = new AC();
      return await new Promise((resolve, reject) => {
        let done = false;
        const ok = (b) => { if (!done) { done = true; resolve(b); } };
        const bad = (e) => { if (!done) { done = true; reject(e || new Error('DECODE_FAILED')); } };
        try {
          const p = ctx.decodeAudioData(ab.slice(0), ok, bad);
          if (p && typeof p.then === 'function') p.then(ok, bad);
        } catch (e) { bad(e); }
      });
    } catch (_) { return null; }
    finally { try { if (ctx && ctx.close) ctx.close(); } catch (_) {} }
  }
  async function analyzeTrackLyricsSync(track, opts) {
    opts = opts || {};
    if (!track || track.isVideo || !Array.isArray(track.lyrics) || track.lyrics.length < 4) return null;
    if (track.lyricsState === 'plain' || track.lyricsState === 'none' || track.lyricsState === 'loading') return null;
    if (track._lyricSyncPromise) return track._lyricSyncPromise;
    const h = lyricSyncHash(track);
    if (!opts.force && h) {
      const rec = getLyricSyncMap()[track.id];
      if (rec && rec.hash === h && rec.at && (Date.now() - rec.at < LYRIC_SYNC_SKIP_MS)) {
        return { shift: rec.shift, cached: true, accepted: true };
      }
    }
    track._lyricSyncPromise = (async () => {
      const blob = await fetchSyncAudioBlob(track);
      if (!blob) return null;
      const buf = await decodeSyncAudioBlob(blob);
      if (!buf) return null;
      const feat = lyricSyncFeaturesFromBuffer(buf);
      if (!feat) return null;
      const est = estimateLyricShiftFromFeatures(feat, track, track.lyrics);
      if (!est) return null;
      const prevRec = getLyricSyncMap()[track.id];
      const prevShift = (prevRec && prevRec.hash === h) ? Number(prevRec.shift) || 0 : 0;
      if (est.accepted) {
        setLyricShift(track, est.shift, est);
        if (Math.abs(est.shift) >= 0.35) {
          const now = Date.now();
          if (now - _lyricSyncToastAt > 1800) {
            _lyricSyncToastAt = now;
            toast('已自动检测音轨同步：歌词' + (est.shift > 0 ? '提前 ' : '延后 ') + Math.abs(est.shift).toFixed(1) + ' 秒');
          }
        } else if (Math.abs(prevShift) >= 0.35) {
          toast('已自动检测音轨同步：歌词时间轴已对齐');
        }
      }
      return est;
    })().catch(() => null).finally(() => { track._lyricSyncPromise = null; });
    return track._lyricSyncPromise;
  }
  function scheduleLyricAutoSync(track, delay) {
    if (!track || track.isVideo || !Array.isArray(track.lyrics) || track.lyrics.length < 4) return;
    if (track.lyricsState === 'plain' || track.lyricsState === 'none' || track.lyricsState === 'loading') return;
    try { clearTimeout(track._lyricSyncTimer); } catch (_) {}
    track._lyricSyncTimer = setTimeout(() => {
      track._lyricSyncTimer = 0;
      if (state.currentTrackId !== track.id) return;
      try { analyzeTrackLyricsSync(track, {}); } catch (_) {}
    }, typeof delay === 'number' ? delay : 700);
  }
  try {
    window.SuiTingLyricSync = {
      version: APP_VERSION,
      estimateFromBuffer: function (buffer, track, lines) {
        const feat = lyricSyncFeaturesFromBuffer(buffer);
        return feat ? estimateLyricShiftFromFeatures(feat, track, lines || (track && track.lyrics)) : null;
      },
      getShift: function (track) { return getLyricShift(track); },
      setShift: function (track, shift, meta) { setLyricShift(track, shift, meta || {}); },
      clearShift: function (track) { clearLyricShift(track); },
      analyzeTrack: function (track, opts) { return analyzeTrackLyricsSync(track, opts || {}); },
      hash: function (track) { return lyricSyncHash(track); }
    };
  } catch (_) {}

  // =========================================================================
  // 7. 歌词
  // =========================================================================
  let lyricLineEls = null;
  let lyricActiveIndex = -1;
  let lyricsTokenSeq = 0;
  const lyricsReqTokens = new Map();

  function hasLyricsSource(track) {
    if (!track || track.isVideo) return false;
    if (!track.isLocal) return true;
    // V1.5.17：本地 / MP4 / 本地视频导入的歌曲没有平台候选时也允许自动搜歌词
    const t = String(track.title || '').trim();
    return !!t && !/^(?:本地音乐|本地视频|本地|未知歌曲|未知曲目|未知音乐)$/.test(t);
  }

  function lyricMatchMetaFromRes(res) {
    if (!res || !Array.isArray(res.lines) || !res.lines.length) return null;
    return {
      title: res._matchedTitle || '', artist: res._matchedArtist || '',
      id: res._matchedId || '', cover: res._matchedCover || '',
      duration: Number(res._matchedDuration) || 0, score: Number(res._matchedScore) || 0,
      exactTitle: !!res._matchedExactTitle, artistMatched: !!res._matchedArtistMatched,
      parsedTitle: res._parsedTitle || '', parsedArtist: res._parsedArtist || '',
      source: res._source || ''
    };
  }

  // V1.5.17：B 站视频自动匹配到歌词后，把识别出的真实歌名/歌手回写到曲目
  function applyMatchedSongInfo(track, res) {
    if (!track || !res || !Array.isArray(res.lines) || !res.lines.length) return false;
    const meta = lyricMatchMetaFromRes(res);
    let changed = false;
    if (meta) {
      try { track.lyricMatch = meta; } catch (_) {}
    }
    const isBili = !!(track.bili || track.source === 'bilibili');
    if (!isBili || !res._matchedExactTitle) return false;
    const newTitle = String(res._parsedTitle || '').trim();
    const newArtist = String(res._parsedArtist || '').trim();
    if (newTitle && newTitle.length <= 60 && newTitle !== track.title) {
      track.title = newTitle;
      changed = true;
    }
    if (newArtist && newArtist.length <= 40 && newArtist !== track.artist) {
      // 仅认从视频标题/简介里识别出的歌手；已有歌手且无新信息时不动
      track.artist = newArtist;
      changed = true;
    }
    if (changed) {
      try {
        (track.candidates || []).forEach((c) => {
          if (c && c.source === 'bilibili') { c.title = track.title; c.artist = track.artist; }
        });
      } catch (_) {}
      try { if (track.bili) { track.bili.title = track.title; track.bili.artist = track.artist; } } catch (_) {}
    }
    if (!track.coverUrl && res._matchedCover) {
      track.coverUrl = res._matchedCover;
      changed = true;
    }
    return changed;
  }

  function refreshAfterTrackMetaChange(track) {
    try { if (state.currentTrackId === track.id) updateNowPlayingUI(track); } catch (_) {}
    try { if (state.playerOpen && state.currentTrackId === track.id) renderLyricsPanel(true); } catch (_) {}
    try { if (state.view === 'mine') renderMine(); } catch (_) {}
    try { if (state.pdState && el.playlist_detail && !el.playlist_detail.classList.contains('hidden')) renderPlaylistDetail(); } catch (_) {}
  }

  // V1.5.19：旧版本导入的 B 站曲目可能因为 view 接口 412 没存到视频标题/简介。
  // 播放/匹配歌词前补拉一次元数据，并用新的解析器回写正确歌名/歌手。
  const biliMetaRefreshInflight = new Map();
  async function refreshBiliTrackMeta(track) {
    const b = track && track.bili;
    if (!b || !b.bvid || b.videoTitle) return false;
    const rmKey = String(b.bvid) + ':' + String(b.cid || '');
    // 同一时间只发一次请求；并发调用（连续点播/自动匹配）等待同一个 Promise，避免先用旧分 P 解析结果回写
    if (biliMetaRefreshInflight.has(rmKey)) {
      try { return await biliMetaRefreshInflight.get(rmKey); } catch (_) { return false; }
    }
    const task = (async function () {
      try {
        const v = await biliFetchJson('https://api.bilibili.com/x/web-interface/view?bvid=' + encodeURIComponent(b.bvid));
        if (!v || Number(v.code) !== 0 || !v.data) return false;
        const d = v.data;
        b.videoTitle = String(d.title || '');
        b.desc = String(d.desc || '');
        b.owner = String((d.owner && d.owner.name) || '');
        try {
          const pages = Array.isArray(d.pages) ? d.pages : [];
          const pg = pages.find(function (p) { return String(p && p.cid) === String(b.cid); }) || pages[0];
          if (pg && pg.part) b.part = String(pg.part);
        } catch (_) {}
        try {
          const tg = await biliFetchJson('https://api.bilibili.com/x/tag/archive/tags?bvid=' + encodeURIComponent(b.bvid));
          if (tg && Number(tg.code) === 0 && Array.isArray(tg.data)) {
            b.tags = tg.data.map(function (x) { return String((x && x.tag_name) || '').trim(); }).filter(Boolean).slice(0, 20);
          }
        } catch (_) {}
        let changed = false;
        try {
          const meta = S.parseBiliSongMeta({
            videoTitle: b.videoTitle, part: b.part || '', desc: b.desc || '', owner: b.owner || '', tags: b.tags || [],
            fallbackTitle: track.title, fallbackArtist: track.artist
          });
          if (meta && meta.confident) {
            if (meta.title && meta.title !== track.title) { track.title = meta.title; changed = true; }
            if (meta.artist && meta.artist !== track.artist) { track.artist = meta.artist; changed = true; }
            if (changed) {
              b.title = track.title; b.artist = track.artist;
              try {
                (track.candidates || []).forEach(function (c) {
                  if (c && c.source === 'bilibili') { c.title = track.title; c.artist = track.artist; }
                });
              } catch (_) {}
              try { if (state.currentTrackId === track.id) updateNowPlayingUI(track); } catch (_) {}
            }
          }
        } catch (_) {}
        schedulePersist();
        return true;
      } catch (_) { return false; }
    })();
    biliMetaRefreshInflight.set(rmKey, task);
    try { return await task; }
    finally { biliMetaRefreshInflight.delete(rmKey); }
  }

  async function loadLyricsFor(track, opts) {
    opts = opts || {};
    if (!track || track.isVideo) return null;
    if (!hasLyricsSource(track)) return null;
    // V1.5.19：B 站旧曲目补全视频元数据（只对缺失 videoTitle 的旧数据发一次请求）
    if (track.bili && track.bili.bvid && !track.bili.videoTitle) {
      try { await refreshBiliTrackMeta(track); } catch (_) {}
    }
    if (!opts.force) {
      if (lyricsReqTokens.has(track.id)) return null;
      if (track.lyrics && track.lyrics.length) return { lines: track.lyrics, state: track.lyricsState || 'synced' };
    }
    const token = ++lyricsTokenSeq;
    lyricsReqTokens.set(track.id, token);
    track.lyricsState = 'loading';
    if (state.playerOpen && state.currentTrackId === track.id) renderLyricsPanel();
    let res = null;
    try {
      const srcTrack = track.isLocal
        ? { title: track.title, artist: track.artist, candidates: track.candidates, source: track.source || '', duration: track.duration || 0, bili: track.bili || null, fileName: track.fileName || '' }
        : track;
      res = await S.fetchLyricsForTrack(srcTrack);
    } catch (_) { res = null; }
    if (lyricsReqTokens.get(track.id) !== token) return null;
    lyricsReqTokens.delete(track.id);
    track.lyrics = (res && res.lines) || [];
    track.lyricsState = (res && res.state) || 'none';
    const infoChanged = applyMatchedSongInfo(track, res);
    if (infoChanged) {
      refreshAfterTrackMetaChange(track);
    } else if (state.playerOpen && state.currentTrackId === track.id) {
      renderLyricsPanel(true);
    }
    schedulePersist();
    try { refreshLyricSyncUI(track); } catch (_) {}
    if (state.currentTrackId === track.id) scheduleLyricAutoSync(track, 600);
    return res;
  }

  async function autoMatchLyricsForTrack(track, opts) {
    opts = opts || {};
    if (!track || track.isVideo) return { ok: false };
    if (!hasLyricsSource(track)) return { ok: false };
    if (track.lyrics && track.lyrics.length) return { ok: true, cached: true };
    if (lyricsReqTokens.has(track.id)) return { ok: false, pending: true };
    let res = null;
    try { res = await loadLyricsFor(track, { force: false }); } catch (_) { res = null; }
    if (res && res.lines && res.lines.length) return { ok: true, res: res };
    return { ok: false, res: res };
  }

  // V1.5.17：导入后自动为 B 站 / 本地视频 / 本地歌曲匹配歌词；串行避免打爆网易云接口
  async function autoMatchImportedLyrics(tracks, opts) {
    opts = opts || {};
    const list = (tracks || []).filter((t) => t && !t.isVideo && (t.bili || t.source === 'bilibili' || t.isLocal));
    let matched = 0;
    const results = [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (opts.onProgress) {
        try { opts.onProgress('正在自动匹配歌词（' + (i + 1) + '/' + list.length + '）：' + (t.title || '') + '…'); } catch (_) {}
      }
      const r = await autoMatchLyricsForTrack(t, { silent: true });
      results.push({ track: t, res: r });
      if (r && r.ok) {
        matched++;
        if (opts.onMatched) { try { opts.onMatched(t); } catch (_) {} }
      }
      if (i < list.length - 1) await new Promise((resolve) => setTimeout(resolve, 450));
    }
    return { total: list.length, matched: matched, results: results };
  }

  let lyricPlayHideTimer = 0;
  function showLyricPlayButtons() {
    if (!el.player_lyrics) return;
    clearTimeout(lyricPlayHideTimer);
    lyricPlayHideTimer = 0;
    el.player_lyrics.classList.add('line-play-ready');
  }
  function hideLyricPlayButtons() {
    clearTimeout(lyricPlayHideTimer);
    lyricPlayHideTimer = 0;
    if (el.player_lyrics) el.player_lyrics.classList.remove('line-play-ready');
  }
  function scheduleHideLyricPlayButtons(ms) {
    clearTimeout(lyricPlayHideTimer);
    lyricPlayHideTimer = setTimeout(() => {
      lyricPlayHideTimer = 0;
      if (el.player_lyrics) el.player_lyrics.classList.remove('line-play-ready');
    }, Math.max(600, Number(ms) || 2600));
  }
  function renderLyricsPanel(forceScroll) {
    const box = el.player_lyrics;
    if (!box) return;
    hideLyricPlayButtons();
    const track = getTrack(state.currentTrackId);
    lyricLineEls = null;
    lyricActiveIndex = -1;
    if (!track) { box.innerHTML = ''; return; }
    if (track.isVideo) {
      box.innerHTML = '<div class="lyrics-placeholder"><div>视频音乐 · 暂无歌词</div></div>';
      return;
    }
    const lines = track.lyrics || [];
    if (lines.length) {
      let html = '';
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i] || {};
        html += '<div class="lyric-line" data-lyi="' + i + '"><div class="ly-main">' + esc(l.text || '') + '</div>' +
          (l.tr ? '<div class="ly-tr">' + esc(l.tr) + '</div>' : '') +
          '<button type="button" class="lyric-play-btn" data-lyric-play="' + i + '" aria-label="从这一句开始播放">' +
          '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M8 5.2v13.6L19 12Z"/></svg></button></div>';
      }
      box.innerHTML = html;
      lyricLineEls = Array.prototype.slice.call(box.querySelectorAll('.lyric-line'));
      updateLyricHighlight(true);
      return;
    }
    // V1.0.10：本地 MP4 若已匹配到在线歌曲，可拉取逐句歌词；没有匹配/没歌词才显示占位
    if (track.isLocal) {
      if (hasLyricsSource(track) && (track.lyricsState === 'loading' || !track.lyricsState)) {
        box.innerHTML = '<div class="lyrics-placeholder"><div class="spinner"></div><div>歌词匹配中…</div></div>';
        if (track.lyricsState !== 'loading') loadLyricsFor(track);
        return;
      }
      box.innerHTML = '<div class="lyrics-placeholder"><div>本地音乐 · 暂无歌词</div></div>';
      return;
    }
    if (track.lyricsState === 'loading' || !track.lyricsState) {
      box.innerHTML = '<div class="lyrics-placeholder"><div class="spinner"></div><div>歌词匹配中…</div></div>';
      if (track.lyricsState !== 'loading') loadLyricsFor(track);
      return;
    }
    box.innerHTML = '<div class="lyrics-placeholder"><div>暂无歌词 · 好好听歌</div></div>';
  }

  function updateLyricHighlight(force) {
    if (!lyricLineEls || !lyricLineEls.length) return;
    const track = getTrack(state.currentTrackId);
    if (!track || !track.lyrics) return;
    const lines = track.lyrics;
    const t = getCurrentTime() + getLyricShift(track);
    let idx = -1;
    let lo = 0, hi = lines.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if ((lines[mid].t || 0) <= t + 0.08) { idx = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    if (!force && idx === lyricActiveIndex) return;
    if (lyricActiveIndex >= 0 && lyricLineEls[lyricActiveIndex]) lyricLineEls[lyricActiveIndex].classList.remove('active');
    lyricActiveIndex = idx;
    if (idx >= 0 && lyricLineEls[idx]) {
      const node = lyricLineEls[idx];
      node.classList.add('active');
      const box = el.player_lyrics;
      const top = node.offsetTop - box.offsetTop - box.clientHeight / 2 + node.clientHeight / 2;
      if (box.scrollTo) {
        try { box.scrollTo({ top: Math.max(0, top), behavior: force ? 'auto' : 'smooth' }); } catch (_) { box.scrollTop = Math.max(0, top); }
      } else {
        box.scrollTop = Math.max(0, top);
      }
    }
  }

  // =========================================================================
  // V1.5.12：App 通知栏 / 系统媒体控制（Android 原生 MediaSession）
  // =========================================================================
  let _nativeMediaSyncAt = 0;
  let _nativeMediaLastKey = '';
  let _nativeMediaTimer = 0;
  let _notifPromptedThisSession = false;
  let _notifOpening = false;
  let _notifGrantedToastShown = false;
  let _notifDeniedToastAt = 0;

  function nativeNotifStatus() {
    try {
      if (!window.AndroidNative || typeof window.AndroidNative.getMediaNotificationStatus !== 'function') return '';
      return String(window.AndroidNative.getMediaNotificationStatus() || '');
    } catch (_) { return ''; }
  }
  function scheduleNativeNotifSync() {
    [500, 1500, 3200].forEach((ms) => setTimeout(() => {
      if (nativeNotifStatus() === 'granted') { try { syncNativeMediaState(true); } catch (_) {} }
    }, ms));
  }
  // V1.5.15：首次播放主动申请通知权限；V1.5.16：应用内安装改用原生 RobustApkInstaller，失败自动改浏览器下载
  function ensureNativeMediaNotification() {
    try {
      if (!window.AndroidNative) return;
      if (typeof window.AndroidNative.getMediaNotificationStatus !== 'function') return;
      const st = nativeNotifStatus();
      if (st === 'granted') {
        _notifPromptedThisSession = true;
        try { syncNativeMediaState(true); } catch (_) {}
        return;
      }
      if (_notifPromptedThisSession || _notifOpening) return;
      if (typeof window.AndroidNative.ensureMediaNotificationPermission !== 'function') return;
      _notifOpening = true;
      _notifPromptedThisSession = true;
      let r = '';
      try {
        r = String(window.AndroidNative.ensureMediaNotificationPermission() || '');
      } finally { _notifOpening = false; }
      if (r === 'granted') {
        _notifGrantedToastShown = true;
        try { syncNativeMediaState(true); } catch (_) {}
        scheduleNativeNotifSync();
      } else if (r === 'requested') {
        toast('请允许通知权限，通知栏和锁屏才会显示播放控制');
        scheduleNativeNotifSync();
      } else if (r === 'settings') {
        toast('请开启随听音乐的通知权限，返回后自动显示通知栏播放控制');
        scheduleNativeNotifSync();
      } else {
        toast('申请通知权限失败，请到系统设置开启随听音乐通知');
      }
    } catch (_) {}
  }
  // 原生权限弹窗确认 / 从系统设置返回前台时回调
  window.__suitingNotifPermissionChanged = function () {
    try {
      const st = nativeNotifStatus();
      if (st === 'granted') {
        const first = !_notifGrantedToastShown;
        _notifGrantedToastShown = true;
        _notifPromptedThisSession = true;
        try { syncNativeMediaState(true); } catch (_) {}
        setTimeout(() => { try { syncNativeMediaState(true); } catch (_) {} }, 300);
        if (first) toast('通知栏播放控制已开启');
      } else if (_notifPromptedThisSession) {
        const now = Date.now();
        if (now - _notifDeniedToastAt > 4000) {
          _notifDeniedToastAt = now;
          toast('通知权限未开启，通知栏和锁屏不会显示播放控制；可在系统设置开启');
        }
      }
    } catch (_) {}
  };
  function buildNativeMediaPayload() {
    const track = getTrack(state.currentTrackId);
    if (!track) return null;
    const dur = getDuration() || 0;
    const cur = getCurrentTime() || 0;
    return {
      title: String(track.title || '未知歌曲'),
      artist: String(track.artist || ''),
      cover: String(track.coverUrl || ''),
      liked: isFav(track.id),
      playing: !!state.isPlaying,
      duration: Math.max(0, Math.round(dur * 1000)),
      position: Math.max(0, Math.round(cur * 1000))
    };
  }
  function syncNativeMediaState(force) {
    try {
      if (!window.AndroidNative || typeof window.AndroidNative.updateMediaState !== 'function') return;
      const payload = buildNativeMediaPayload();
      if (!payload) return;
      const key = payload.title + '\n' + payload.artist + '\n' + (payload.playing ? '1' : '0') + '\n' + payload.duration;
      const now = Date.now();
      if (!force && key === _nativeMediaLastKey && now - _nativeMediaSyncAt < 4000) return;
      if (!force && now - _nativeMediaSyncAt < 300) {
        if (!_nativeMediaTimer) {
          _nativeMediaTimer = setTimeout(() => { _nativeMediaTimer = 0; syncNativeMediaState(true); }, 320);
        }
        return;
      }
      _nativeMediaLastKey = key;
      _nativeMediaSyncAt = now;
      window.AndroidNative.updateMediaState(JSON.stringify(payload));
    } catch (_) {}
  }

  // =========================================================================
  // 8. 进度条 & 传输 UI
  // =========================================================================
  let uiRaf = 0;
  let lastUi = { seek: '', cur: '', total: '', mini: '', feed: '' };
  let feedRefs = null;
  let suppressClickUntil = 0;

  function startUiLoop() {
    if (uiRaf) return;
    const tick = () => {
      try { updateProgressUI(); } catch (_) {}
      uiRaf = requestAnimationFrame(tick);
    };
    uiRaf = requestAnimationFrame(tick);
  }

  function updateProgressUI() {
    const dur = getDuration() || 0;
    const cur = getCurrentTime() || 0;
    const ratio = dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0;
    const pct = (ratio * 100).toFixed(2) + '%';

    if (el.seek_fill && lastUi.seek !== pct) {
      lastUi.seek = pct;
      if (el.seek_fill) el.seek_fill.style.width = pct;
      if (el.seek_thumb) el.seek_thumb.style.left = pct;
      if (el.mini_progress_fill) el.mini_progress_fill.style.width = pct;
    }
    const curTxt = fmtTime(cur), durTxt = fmtTime(dur);
    if (lastUi.cur !== curTxt) { lastUi.cur = curTxt; if (el.time_current) el.time_current.textContent = curTxt; }
    if (lastUi.total !== durTxt) { lastUi.total = durTxt; if (el.time_total) el.time_total.textContent = durTxt; }

    // feed 当前卡片进度
    if (feedRefs && feedRefs.fill) {
      let fr = 0, fd = 0, fc = 0;
      if (state.currentTrackId === feedRefs.trackId) { fr = ratio; fd = dur; fc = cur; }
      else { const ft = getTrack(feedRefs.trackId); fd = (ft && ft.duration) || 0; }
      const fpct = (fr * 100).toFixed(2) + '%';
      if (feedRefs.lastPct !== fpct) {
        feedRefs.lastPct = fpct;
        feedRefs.fill.style.width = fpct;
        if (feedRefs.thumb) feedRefs.thumb.style.left = fpct;
      }
      const fcur = fmtTime(fc), fdur = fmtTime(fd);
      if (feedRefs.cur && feedRefs.cur.textContent !== fcur) feedRefs.cur.textContent = fcur;
      if (feedRefs.dur && feedRefs.dur.textContent !== fdur) feedRefs.dur.textContent = fdur;
    }
    if (state.playerOpen) updateLyricHighlight(false);
    if (window.AndroidNative && Date.now() - _nativeMediaSyncAt > 4000) { try { syncNativeMediaState(true); } catch (_) {} }
  }

  function updateTransportUI() {
    try { window.SuiTingLyricStage && window.SuiTingLyricStage.transportChanged && window.SuiTingLyricStage.transportChanged(); } catch (_) {}
    const playing = !!state.isPlaying;
    if (el.player_play) el.player_play.innerHTML = playing ? ICONS.pause : ICONS.playBig;
    if (el.mini_play) el.mini_play.innerHTML = playing ? ICONS.pause : ICONS.play;
    if (el.feed_play_btn) {
      el.feed_play_btn.innerHTML = playing ? ICONS.pause : ICONS.playBig;
      el.feed_play_btn.classList.toggle('playing', playing);
    }
    const showTap = state.view === 'feed' && !!state.currentTrackId && !playing && !state._resolving && !state._resolvingVisible;
    if (el.feed_tap_play) el.feed_tap_play.classList.toggle('hidden', !showTap);
    if (playing) { try { ensureNativeMediaNotification(); } catch (_) {} }
    try { syncNativeMediaState(true); } catch (_) {}
    try { refreshRowPlayButtons(); } catch (_) {}
  }

  function refreshRowPlayButtons() {
    document.querySelectorAll('[data-row-play]').forEach((btn) => {
      const active = btn.dataset.rowPlay === state.currentTrackId && state.isPlaying;
      btn.innerHTML = active ? ICONS.pauseSm : ICONS.playSm;
      btn.classList.toggle('playing', active);
      btn.setAttribute('aria-label', active ? '暂停' : '播放');
    });
  }

  function updateMiniVisibility() {
    const show = !!state.currentTrackId && state.view !== 'feed';
    if (el.mini_player) el.mini_player.classList.toggle('hidden', !show);
  }

  function refreshTrackListsCurrent() {
    document.querySelectorAll('.track-row').forEach((r) => {
      r.classList.toggle('current', r.dataset.trackId === state.currentTrackId);
    });
    try { refreshRowPlayButtons(); } catch (_) {}
  }

  function updateNowPlayingUI(track) {
    track = track || getTrack(state.currentTrackId);
    if (!track) {
      if (el.mini_player) el.mini_player.classList.add('hidden');
      return;
    }
    if (el.mini_title) el.mini_title.textContent = track.title || '未知歌曲';
    if (el.mini_artist) el.mini_artist.textContent = track.artist || '';
    if (el.mini_cover) setCoverImg(el.mini_cover, track.coverUrl, track.title);
    updateMiniVisibility();
    refreshActiveFeedCard();
    if (state.playerOpen) renderPlayer();
    updateTransportUI();
    try { syncNativeMediaState(true); } catch (_) {}
  }

  function renderPlayer() {
    const track = getTrack(state.currentTrackId);
    if (!track) return;
    const fav = isFav(track.id);
    const cover = track.coverUrl || fallbackCover(track.title);
    if (el.player_bg) el.player_bg.style.backgroundImage = 'url("' + String(cover).replace(/"/g, '%22') + '")';
    if (el.player_cover) setCoverImg(el.player_cover, track.coverUrl, track.title);
    if (el.player_top_title) el.player_top_title.textContent = track.title || '未知歌曲';
    if (el.player_top_artist) el.player_top_artist.textContent = (track.artist || '') + (track.subtitle ? ' · ' + track.subtitle : '');
    if (el.player_like) renderPlayerLike(fav);
    const srcName = track.isLocal ? '本地' : (track.sourceName || S.SOURCE_LABELS[track.source] || '');
    if (el.player_source_badge) {
      el.player_source_badge.textContent = srcName;
      el.player_source_badge.style.display = srcName ? '' : 'none';
    }
    const qTag = track.preview ? '试听 60s' : (track.qualityTag || QUALITY_SHORT[state.quality] || '');
    if (el.player_quality_badge) {
      el.player_quality_badge.textContent = qTag;
      el.player_quality_badge.style.display = qTag ? '' : 'none';
      el.player_quality_badge.classList.toggle('warn', !!track.preview);
    }
    if (el.player_play) el.player_play.innerHTML = state.isPlaying ? ICONS.pause : ICONS.playBig;
    if (el.player_mode) {
      el.player_mode.innerHTML = MODE_ICONS[state.playMode] || ICONS.modeLoop;
      el.player_mode.setAttribute('aria-label', MODE_LABELS[state.playMode] || '播放模式');
    }
    if (el.player_quality_btn) el.player_quality_btn.textContent = QUALITY_SHORT[state.quality] || 'FLAC';
    syncMoreSheet();
    renderLyricsPanel();
    updateProgressUI();
  }

  function openPlayer() {
    if (!state.currentTrackId || !getTrack(state.currentTrackId)) return;
    state.playerOpen = true;
    el.player.classList.remove('hidden');
    el.player.classList.remove('open-anim');
    void el.player.offsetWidth;
    el.player.classList.add('open-anim');
    el.player.classList.remove('lyrics-mode');
    const track = getTrack(state.currentTrackId);
    if (track && !track.isVideo && hasLyricsSource(track) && !(track.lyrics && track.lyrics.length) && track.lyricsState !== 'loading') loadLyricsFor(track);
    renderPlayer();
    schedulePersist();
  }
  function closePlayer() {
    state.playerOpen = false;
    hideLyricPlayButtons();
    el.player.classList.add('hidden');
    el.player.classList.remove('open-anim');
    schedulePersist();
  }

  // =========================================================================
  // 9. 随听 Feed
  // =========================================================================
  function modeKeywordsUsedPush(mode, kws) {
    const arr = state.feedUsedKws[mode] || (state.feedUsedKws[mode] = []);
    kws.forEach((k) => { const i = arr.indexOf(k); if (i >= 0) arr.splice(i, 1); arr.push(k); });
    while (arr.length > 8) arr.shift();
  }
  function pickModeKeywords(mode, count) {
    const used = state.feedUsedKws[mode] || [];
    const picked = [];
    const pushUnique = (k) => { if (k && picked.length < count && picked.indexOf(k) < 0) picked.push(k); };
    // V1.0.11：默认模式优先带上从「我的喜欢」学到的风格关键词
    if (mode === 'pop') {
      learnedStyleKeywords(Math.min(2, count)).forEach(pushUnique);
      // 公开网页版只有 QQ 搜索可用，短关键词的搜索结果更准（带空格/年份长句容易搜出老歌）
      const groups = webDirectOnly()
        ? POP_STYLE_PROFILES.map((p) => (p.webKws || []).slice()).filter((g) => g.length)
        : POP_KEYWORD_GROUPS.slice();
      // 优先从未用过的组里选，且组顺序随机，保证每次刷新风格不重样
      for (let i = groups.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const tmp = groups[i]; groups[i] = groups[j]; groups[j] = tmp; }
      for (const g of groups) {
        if (picked.length >= count) break;
        const fresh = g.filter((k) => used.indexOf(k) < 0 && picked.indexOf(k) < 0);
        const arr = fresh.length ? fresh : g.filter((k) => picked.indexOf(k) < 0);
        if (arr.length) pushUnique(arr[Math.floor(Math.random() * arr.length)]);
      }
    }
    const pool = (MODES[mode] && MODES[mode].keywords) || [];
    const score = pool.map((k) => ({ k, s: used.indexOf(k) >= 0 ? used.indexOf(k) + 1 : 0 }));
    let guard = 0;
    while (picked.length < count && guard++ < 60) {
      const cand = score.filter((x) => !picked.includes(x.k));
      if (!cand.length) break;
      cand.sort((a, b) => (a.s + Math.random() * 1.5) - (b.s + Math.random() * 1.5));
      pushUnique(cand[0].k);
    }
    return picked;
  }
  function withSoftTimeout(promise, ms) {
    let timer = 0;
    return Promise.race([
      Promise.resolve(promise).catch(() => []),
      new Promise((resolve) => { timer = setTimeout(() => resolve([]), ms); })
    ]).finally(() => { clearTimeout(timer); });
  }
  function interleaveShuffle(batches) {
    const pools = batches.filter((b) => Array.isArray(b) && b.length).map((b) => shuffle(b));
    const out = [];
    let guard = 0;
    while (pools.some((p) => p.length) && guard++ < 500) {
      for (let i = 0; i < pools.length; i++) {
        if (pools[i].length) out.push(pools[i].shift());
      }
    }
    return out;
  }

  // =========================================================================
  // 9.4 网页版默认流：70% 汽水音乐（同源静态曲库）+ 30% QQ 音乐
  // =========================================================================
  function styleIdsFromKeywords(kws) {
    const ids = [];
    POP_STYLE_PROFILES.forEach((p) => {
      const list = (p.webKws || []).concat(p.kws || []);
      if ((kws || []).some((k) => list.indexOf(k) >= 0) && ids.indexOf(p.id) < 0) ids.push(p.id);
    });
    // 「我的喜欢」里学到的风格也纳入优先
    userStyleProfiles().slice(0, 2).forEach((x) => { if (ids.indexOf(x.p.id) < 0) ids.push(x.p.id); });
    return ids;
  }
  function prioritizeQishuiRows(rows, kws) {
    const styleIds = styleIdsFromKeywords(kws);
    if (!styleIds.length) return shuffle((rows || []).slice());
    const matched = [], feed = [], other = [];
    (rows || []).forEach((t) => {
      const c = (t && t.candidates && t.candidates[0]) || {};
      const styles = (c.meta && c.meta.qsStyles) || (t && t.meta && t.meta.qsStyles) || [];
      if (styleIds.some((s) => styles.indexOf(s) >= 0)) matched.push(t);
      else if (styles.indexOf('feed') >= 0) feed.push(t);
      else other.push(t);
    });
    return shuffle(matched).concat(shuffle(feed)).concat(shuffle(other));
  }
  function mixQishuiQQ(qsRows, qqRows, total) {
    total = total || 26;
    const qs = [], qq = [], seen = new Set();
    const take = (list, out) => {
      (list || []).forEach((t) => {
        if (!t || !t.id) return;
        const key = String(t.title || '').toLowerCase().replace(/\s+/g, '') + '|' + String(t.artist || '').toLowerCase().replace(/\s+/g, '');
        if (seen.has(key)) return;
        seen.add(key); out.push(t);
      });
    };
    take(qsRows, qs); take(qqRows, qq);
    if (!qs.length) return qq.slice(0, total);
    if (!qq.length) return qs.slice(0, total);
    // QQ 候选不足时同步缩减总量，保证曲库里汽水:QQ 仍稳定在 7:3，而不是被汽水填满
    total = Math.max(10, Math.min(total, Math.floor(qq.length / 0.3)));
    const qCap = Math.min(qs.length, total), uCap = Math.min(qq.length, total);
    let qTarget = Math.min(qCap, Math.round(total * 0.7));
    let uTarget = Math.min(uCap, total - qTarget);
    if (qTarget + uTarget < total) qTarget = Math.min(qCap, total - uTarget);
    // 固定 7:3 交错，首屏第一首是汽水音乐
    let qi = 0, ui = 0, out = [], acc = 0.35;
    while (out.length < total && (qi < qTarget || ui < uTarget)) {
      if (qi >= qTarget) { out.push(qq[ui++]); continue; }
      if (ui >= uTarget) { out.push(qs[qi++]); continue; }
      acc += 0.7;
      if (acc >= 0.999999) { out.push(qs[qi++]); acc -= 1; } else out.push(qq[ui++]);
    }
    return out;
  }

  function updateFeedLoadingUI() {
    const box = el.feed_loading;
    if (box) {
      let text = '';
      if (state.view === 'feed' && state.feedLoadingMode && state.feedMode === state.feedLoadingMode && !state._feedLoadingSilent) {
        text = state._feedLoadingText || ('正在为「' + (MODES[state.feedMode] ? MODES[state.feedMode].name : '') + '」挑选歌曲…');
      }
      if (text) {
        if (el.feed_loading_text) el.feed_loading_text.textContent = text;
        box.classList.remove('hidden');
      } else {
        box.classList.add('hidden');
      }
    }
    const hint = document.getElementById('feed-hint');
    if (hint) {
      hint.textContent = (state._resolving && state._resolvingVisible && state.view === 'feed') ? '正在加载音源…' : '';
    }
  }

  // =========================================================================
  // 9.5 随听音源比例：默认 70% 汽水 → 20% 网易云 → 10% 其它；
  //     如果用户经常主动听某个平台，就把该平台提到 70%
  // =========================================================================
  function webDirectOnly() {
    const P = window.SuiTingPlatform || {};
    if (!P.isWeb) return false;
    const h = String(location.hostname || '');
    return !/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(h);
  }
  function feedModePrimarySource() {
    try { return S.normalizeFeedSource(state.settings && state.settings.feedPlatform); } catch (_) { return 'qishui'; }
  }
  function feedSourceWeights() {
    // V1.5.10：所有随听分类都遵守设置里选中的平台：该平台固定 70%，其余平台分 30%。
    // 之前网页版强制返回 { qq: 1 }，导致熟悉/新鲜/打游戏/动感健身/日语全部变成 QQ 搜索流。
    const primary = feedModePrimarySource();
    const w = {};
    w[primary] = 0.7;
    const others = ['qishui', 'netease', 'qq'].filter((s) => s !== primary);
    if (others[0]) w[others[0]] = 0.2;
    if (others[1]) w[others[1]] = 0.1;
    return w;
  }
  // —— V1.5.10：公开网页版用同源静态曲库为所有分类构造「选中平台 70% + 其它平台 30%」推荐流 ——
  function feedModeKeywordTokens(kws) {
    const out = [];
    (kws || []).forEach((k) => {
      String(k || '').toLowerCase().split(/[\s,，、/|()（）\-–—]+/).forEach((w) => {
        if (w && w.length >= 2 && out.indexOf(w) < 0) out.push(w);
      });
    });
    return out;
  }
  const FEED_MODE_MATCH_RULES = {
    game: /phonk|funk|hardstyle|dubstep|edm|remix|dj|电音|舞曲|高能|燃|战歌|boss|epic|rap|trap|bass|cyber|game|游戏|动漫|anime|rock|metal/i,
    fit: /remix|dj|舞曲|电音|高能|节奏|健身|workout|gym|run|dance|disco|funk|phonk|house|tabata|燃|bass|club|party|卡点|慢摇|蹦迪/i,
    jp: /[ぁ-んァ-ヶ一-龯]|yoasobi|米津|aimer|ado|radwimps|lisa|king gnu|藤井|あいみょん|ヨルシカ|真夜中|j-?pop|jpop|日语|日文|动漫|anime/i,
    fresh: /爵士|jazz|民谣|folk|摇滚|rock|灵魂|soul|city ?pop|bossa|乡村|country|后摇|post|funk|disco|古典|classical|钢琴|piano|日语|韩语|r&b|电子|electronic|雷鬼|reggae|拉丁|latin|蓝调|blues|世界|world|独立|indie/i
  };
  function feedCatalogTrackText(t) {
    const c = (t && t.candidates && t.candidates[0]) || {};
    const meta = c.meta || (t && t.meta) || {};
    return [t && t.title, t && t.artist, t && t.album, meta.reason, meta.seedArtist, (meta.qsStyles || []).join(' ')]
      .filter(Boolean).join(' ').toLowerCase();
  }
  // V1.5.10：随听各分类只听完整版，带「试听」标记或 preview 的候选不进池（和默认模式同款完整音源曲库）
  function isPreviewFeedTrack(t) {
    if (!t) return true;
    const c = (t.candidates && t.candidates[0]) || {};
    const meta = c.meta || t.meta || {};
    const tag = String(t.qualityTag || c.qualityTag || '');
    if (t.preview || c.preview || meta.preview) return true;
    if (/试听|preview|60s/i.test(tag)) return true;
    return false;
  }
  function rankCatalogForMode(rows, mode, kws) {
    const tokens = feedModeKeywordTokens(kws);
    const rule = FEED_MODE_MATCH_RULES[mode] || null;
    const famSet = familiarArtistSet();
    const histSet = new Set(state.history || []);
    const favSet = new Set(state.favorites || []);
    const scored = (rows || []).map((t) => {
      if (!t || !t.id) return null;
      const text = feedCatalogTrackText(t);
      let s = Math.random() * 1.2;
      tokens.forEach((tok) => { if (text.indexOf(tok) >= 0) s += 3; });
      if (rule && rule.test(text)) s += 2;
      const ak = S.primaryArtistKey ? S.primaryArtistKey(t.artist) : String(t.artist || '').toLowerCase();
      const isFam = !!(ak && famSet.has(ak));
      if (mode === 'familiar') { if (isFam) s += 6; }
      else if (mode === 'fresh') {
        if (isFam) s -= 4;
        if (histSet.has(t.id) || favSet.has(t.id)) s -= 3;
      }
      return { t: t, s: s };
    }).filter(Boolean);
    scored.sort((a, b) => b.s - a.s);
    return scored.map((x) => x.t);
  }
  async function fetchStaticPlatformRows(src) {
    const jobs = [];
    try {
      if (src === 'qishui') {
        if (S.fetchPersonalizedCatalog) jobs.push(withSoftTimeout(S.fetchPersonalizedCatalog(false), 4600).catch(() => []));
        if (S.fetchPlatformCatalog) jobs.push(withSoftTimeout(S.fetchPlatformCatalog('qishui', false, { skipPersonalized: true }), 4600).catch(() => []));
      } else if (S.fetchPlatformCatalog) {
        jobs.push(withSoftTimeout(S.fetchPlatformCatalog(src, false), 4600).catch(() => []));
      }
    } catch (_) { return []; }
    if (!jobs.length) return [];
    const got = await Promise.all(jobs);
    let rows = [];
    got.forEach((a) => { if (Array.isArray(a)) rows = rows.concat(a); });
    try { return S.dedupeAndMerge(rows).filter((t) => !isPreviewFeedTrack(t)); } catch (_) { return rows.filter((t) => !isPreviewFeedTrack(t)); }
  }
  function mixPrimaryByRatio(primaryRows, secondaryRows, total, ratio) {
    total = total || 26; ratio = ratio || 0.7;
    const seen = new Set();
    const takeUnique = (rows) => {
      const out = [];
      (rows || []).forEach((t) => {
        if (!t || !t.id) return;
        const key = String(t.title || '').toLowerCase().replace(/\s+/g, '') + '|' + String(t.artist || '').toLowerCase().replace(/\s+/g, '');
        if (seen.has(key)) return;
        seen.add(key); out.push(t);
      });
      return out;
    };
    const p = takeUnique(primaryRows);
    const s = takeUnique(secondaryRows);
    if (!p.length) return s.slice(0, total);
    if (!s.length) return p.slice(0, total);
    // V1.5.11：选中平台能抓到足够完整曲目时就优先全部用它（至少 70%，通常 100%），
    // 只有选中平台曲库不足时才用其它平台补齐，避免熟悉/新鲜等分类出现 QQ/酷我/网易云标签乱跳。
    if (p.length >= total) return p.slice(0, total);
    return p.slice(0, total).concat(s.slice(0, Math.max(0, total - p.length)));
  }
  async function fetchStaticModeFeedRows(mode, kws, maxItems, excludeIds) {
    const primarySrc = feedModePrimarySource();
    const otherSrcs = ['qishui', 'netease', 'qq'].filter((s) => s !== primarySrc);
    const primaryP = fetchStaticPlatformRows(primarySrc);
    const secondaryPs = otherSrcs.map((s) => fetchStaticPlatformRows(s).catch(() => []));
    const both = await Promise.all([primaryP, Promise.all(secondaryPs)]);
    const primaryRaw = both[0] || [];
    let secondaryRaw = [];
    (both[1] || []).forEach((a) => { if (Array.isArray(a)) secondaryRaw = secondaryRaw.concat(a); });
    const ex = (excludeIds && excludeIds.size) ? excludeIds : null;
    const withoutSeen = (rows) => ex ? (rows || []).filter((t) => t && !ex.has(t.id)) : (rows || []);
    const primary = rankCatalogForMode(withoutSeen(primaryRaw), mode, kws);
    const secondary = shuffle(rankCatalogForMode(withoutSeen(secondaryRaw), mode, kws).slice());
    return mixPrimaryByRatio(primary, secondary, maxItems || 26, 0.7);
  }
  function filterFreshModeTracks(mode, mixed) {
    if (mode !== 'fresh' || !Array.isArray(mixed) || mixed.length < 10) return mixed;
    const famSet = familiarArtistSet();
    const filtered = mixed.filter((t) => {
      const ak = S.primaryArtistKey ? S.primaryArtistKey(t && t.artist) : String((t && t.artist) || '').toLowerCase();
      return !(ak && famSet.has(ak));
    });
    return filtered.length >= 8 ? filtered : mixed;
  }

  // 「熟悉」模式：从常听歌单/最近播放里取常听歌手 + 常听风格词
  function familiarKeywords(n) {
    const out = [];
    const push = (x) => { x = String(x || '').trim(); if (x && !out.includes(x)) out.push(x); };
    topTasteArtists(n || 5).forEach(push);
    const h = state.history || [];
    const cnt = {};
    for (let i = h.length - 1; i >= 0 && i >= h.length - 80; i--) {
      const t = getTrack(h[i]);
      if (!t || !t.artist || t.artist === '未知歌手') continue;
      const a = String(t.artist).split(/[\/,&、，]|feat\.?/i)[0].trim();
      if (a) cnt[a] = (cnt[a] || 0) + 1;
    }
    Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x]).forEach((a) => { if (out.length < (n || 5)) push(a); });
    return out.slice(0, n || 5);
  }

  function familiarArtistSet() {
    const set = new Set();
    Object.keys(state.taste.artists || {}).forEach((k) => { if (k && state.taste.artists[k] > 0) set.add(k); });
    (state.favorites || []).forEach((id) => {
      const t = getTrack(id);
      if (t && t.artist) { const a = S.primaryArtistKey ? S.primaryArtistKey(t.artist) : String(t.artist).toLowerCase(); if (a) set.add(a); }
    });
    return set;
  }

  async function searchFeedByWeights(kw, total, timeoutMs) {
    total = total || 16;
    const w = feedSourceWeights();
    const sources = Object.keys(w).filter((s) => w[s] > 0);
    // 每个来源最多等 timeoutMs，慢源不拖住首屏
    const maxWait = timeoutMs || 3200;
    const batches = await Promise.all(sources.map(async (src) => {
      const n = Math.max(1, Math.round(w[src] * total));
      try { return await withSoftTimeout(S.searchSource(src, kw, n), maxWait); } catch (_) { return []; }
    }));
    const rows = [];
    batches.forEach((b) => { if (Array.isArray(b)) b.forEach((c) => { if (c) rows.push(c); }); });
    return S.dedupeAndMerge(rows);
  }

  function addTracksToFeedPool(mode, mixed, pool, opts, limit) {
    const seen = new Set(opts && opts.refresh ? [] : pool);
    const addedIds = [];
    for (let i = 0; i < mixed.length && addedIds.length < limit; i++) {
      const t = mixed[i];
      if (!t || !t.id || seen.has(t.id)) continue;
      if (state.blocked.includes(t.id)) continue;
      if (state.unplayable && state.unplayable[t.id]) continue;
      if (isPreviewFeedTrack(t)) continue;
      if (t.duration && t.duration < 25) continue;
      seen.add(t.id);
      registerRemote(t);
      addedIds.push(t.id);
    }
    return addedIds;
  }

  function mixAudioWithVideos(audioTracks, videoTracks, maxItems) {
    const out = [];
    const a = audioTracks || [];
    const v = videoTracks || [];
    let vi = 0;
    for (let i = 0; i < a.length && out.length < maxItems; i++) {
      out.push(a[i]);
      if (vi < v.length && out.length < maxItems && ((i + 1) % 5 === 0 || i === a.length - 1)) out.push(v[vi++]);
    }
    while (out.length < maxItems && vi < v.length) out.push(v[vi++]);
    return out.slice(0, maxItems);
  }

  // V1.0.15：汽水默认流 = 个性化相似新歌 + 按歌单推荐的汽水视频音乐（每 5 首音频插入 1 个视频音乐）
  async function fetchDefaultFeedRows(src, maxItems) {
    const audioP = withSoftTimeout(S.fetchPlatformFeed(src, 48), 7000).catch(() => []);
    const videoP = (src === 'qishui' && S.fetchPersonalizedVideoCatalog)
      ? withSoftTimeout(S.fetchPersonalizedVideoCatalog(false), 3600).catch(() => [])
      : Promise.resolve([]);
    const both = await Promise.all([audioP, videoP]);
    const audioRaw = both[0];
    const videoRaw = both[1];
    let rows = S.dedupeAndMerge(Array.isArray(audioRaw) ? audioRaw : []);
    rows = shuffle(rows.slice());
    if (src === 'qishui' && Array.isArray(videoRaw) && videoRaw.length) {
      const vTracks = shuffle(videoRaw.map(videoCandToTrack).filter(Boolean));
      rows = mixAudioWithVideos(rows, vTracks, maxItems || 30);
    }
    return rows;
  }

  async function loadFeedBatch(mode, opts) {
    opts = opts || {};
    mode = mode || state.feedMode;
    if (state.feedLoadingMode === mode) return;
    const pool = state.feedPools[mode] || (state.feedPools[mode] = []);
    const fresh = Date.now() - (state.feedPoolAt[mode] || 0) < 6 * 3600 * 1000;
    if (!opts.refresh && !opts.append && pool.length >= 16 && fresh) return;
    if (!opts.refresh && pool.length >= MODE_POOL_MAX) return;
    const loadSeq = (state._feedLoadSeq || 0) + 1;
    state._feedLoadSeq = loadSeq;
    state.feedLoadingMode = mode;
    state._feedLoadingSilent = !!opts.append;
    if (opts.refresh) {
      if (!state._feedNoMoreAt) state._feedNoMoreAt = {};
      delete state._feedNoMoreAt[mode];
    }
    state._feedLoadingText = opts.refresh
      ? ('正在重新挑选「' + MODES[mode].name + '」…')
      : ('正在为「' + MODES[mode].name + '」挑选歌曲…');
    updateFeedLoadingUI();
    try {
      const kws = pickModeKeywords(mode, mode === 'fresh' ? 4 : 3);
      modeKeywordsUsedPush(mode, kws);
      let kwsUse = kws.slice();
      if (mode === 'familiar') {
        // 「熟悉」：优先用「我的喜欢」学到的风格词；没有则回退常听歌手
        const fk = familiarKeywords(5);
        kwsUse = fk.length ? fk : kws.slice(0, 2);
      }

      // V1.0.15：独立「视频」模式 —— 只刷按歌单口味推荐的汽水视频音乐
      if (mode === 'video') {
        state._feedLoadingText = '正在按你的歌单推荐汽水视频…';
        updateFeedLoadingUI();
        let videoRows = [];
        try { videoRows = await withSoftTimeout(S.fetchPersonalizedVideoCatalog(false), 5500); } catch (_) { videoRows = []; }
        if (state._feedLoadSeq !== loadSeq) return;
        let vTracks = (Array.isArray(videoRows) ? videoRows : []).map(videoCandToTrack).filter(Boolean);
        if (!vTracks.length && !webDirectOnly() && S.searchQishuiVideo) {
          const kws = familiarKeywords(3);
          for (let i = 0; i < kws.length && i < 2; i++) {
            try {
              const found = await withSoftTimeout(S.searchQishuiVideo(kws[i], 4), 3500);
              (found || []).forEach((c) => { const t = videoCandToTrack(c); if (t) vTracks.push(t); });
            } catch (_) {}
          }
          if (state._feedLoadSeq !== loadSeq) return;
        }
        vTracks = shuffle(vTracks.slice());
        const addedIds = addTracksToFeedPool(mode, vTracks, pool, opts, opts.refresh ? 24 : 12);
        state.feedPools[mode] = opts.refresh ? addedIds : pool.concat(addedIds);
        if (opts.refresh) state.feedIndex[mode] = 0;
        state.feedPoolAt[mode] = Date.now();
        schedulePersist();
        state.feedLoadingMode = '';
        updateFeedLoadingUI();
        if (state.view === 'feed' && state.feedMode === mode) {
          renderFeed();
          if (opts.refresh || opts.autoplay) onFeedIndexChange();
        }
        if (state._feedRefreshPending) {
          state._feedRefreshPending = false;
          loadFeedBatch(mode, { refresh: true, autoplay: true });
        }
        if (!addedIds.length) toast('汽水视频推荐加载失败，稍后再试');
        return;
      }

      // V1.0.14/V1.0.15：默认模式优先读取按「我的汽水喜欢歌单」生成的个性化发现流；其他平台仍走官方推荐流
      if (mode === 'pop') {
        const src = S.normalizeFeedSource(state.settings && state.settings.feedPlatform);
        const srcLabel = S.SOURCE_LABELS[src] || '官方';
        state._feedLoadingText = src === 'qishui' ? '正在按你的歌单发现相似新歌与视频…' : ('正在加载「' + srcLabel + '」官方推荐…');
        updateFeedLoadingUI();
        let mixed = [];
        try { mixed = await fetchDefaultFeedRows(src, opts.refresh ? 30 : 26); } catch (_) { mixed = []; }
        if (state._feedLoadSeq !== loadSeq) return;
        let addedIds = addTracksToFeedPool(mode, mixed, pool, opts, opts.refresh ? 26 : 22);
        if (!addedIds.length && !mixed.length) {
          try {
            const retryMixed = await fetchDefaultFeedRows(src, 26);
            if (state._feedLoadSeq !== loadSeq) return;
            addedIds = addTracksToFeedPool(mode, retryMixed, pool, opts, opts.refresh ? 26 : 22);
          } catch (_) {}
        }
        state.feedPools[mode] = opts.refresh ? addedIds : pool.concat(addedIds);
        if (opts.refresh) state.feedIndex[mode] = 0;
        state.feedPoolAt[mode] = Date.now();
        schedulePersist();
        state.feedLoadingMode = '';
        updateFeedLoadingUI();
        if (state.view === 'feed' && state.feedMode === mode) {
          renderFeed();
          if (opts.refresh || opts.autoplay) onFeedIndexChange();
        }
        if (state._feedRefreshPending) {
          state._feedRefreshPending = false;
          loadFeedBatch(mode, { refresh: true, autoplay: true });
        }
        if (!addedIds.length) toast('官方推荐加载失败，稍后再试');
        return;
      }

      // V1.5.10/V1.5.11：熟悉/新鲜/打游戏/动感健身/日语全部分类统一改用默认模式同款「完整音源曲库」逻辑：
      // 优先全部使用设置选中的平台（公开网页版读同源静态曲库，App 读线上曲库），只有该平台曲库不足才用其它平台补齐，
      // 过滤试听/preview 条目；不再只搜 QQ 或混入 30% 其它平台导致标签乱跳、无限加载和 60s 试听。
      {
        const src = feedModePrimarySource();
        const srcLabel = S.SOURCE_LABELS[src] || '推荐';
        state._feedLoadingText = '正在按「' + srcLabel + '」优先挑选「' + MODES[mode].name + '」…';
        updateFeedLoadingUI();
        const seenForBatch = opts.refresh ? null : new Set(pool);
        let mixed = [];
        try { mixed = await fetchStaticModeFeedRows(mode, kwsUse, opts.refresh ? 28 : 24, seenForBatch); } catch (_) { mixed = []; }
        if (state._feedLoadSeq !== loadSeq) return;
        mixed = filterFreshModeTracks(mode, mixed);
        const addedIds = addTracksToFeedPool(mode, mixed, pool, opts, opts.refresh ? 26 : 22);
        if (!addedIds.length && !mixed.length) {
          try {
            const retryMixed = await fetchStaticModeFeedRows(mode, kwsUse, 26, seenForBatch);
            if (state._feedLoadSeq !== loadSeq) return;
            const retryIds = addTracksToFeedPool(mode, filterFreshModeTracks(mode, retryMixed), pool, opts, opts.refresh ? 26 : 22);
            if (retryIds.length) {
              state.feedPools[mode] = opts.refresh ? retryIds : pool.concat(retryIds);
              if (opts.refresh) state.feedIndex[mode] = 0;
              state.feedPoolAt[mode] = Date.now();
              schedulePersist();
              state.feedLoadingMode = '';
              updateFeedLoadingUI();
              if (state.view === 'feed' && state.feedMode === mode) {
                renderFeed();
                if (opts.refresh || opts.autoplay) onFeedIndexChange();
              }
              return;
            }
          } catch (_) {}
        }
        state.feedPools[mode] = opts.refresh ? addedIds : pool.concat(addedIds);
        if (opts.refresh) state.feedIndex[mode] = 0;
        state.feedPoolAt[mode] = Date.now();
        if (!addedIds.length && opts.append) {
          if (!state._feedNoMoreAt) state._feedNoMoreAt = {};
          state._feedNoMoreAt[mode] = Date.now();
        }
        schedulePersist();
        state.feedLoadingMode = '';
        updateFeedLoadingUI();
        if (state.view === 'feed' && state.feedMode === mode) {
          renderFeed();
          if (opts.refresh || opts.autoplay) onFeedIndexChange();
        }
        if (state._feedRefreshPending) {
          state._feedRefreshPending = false;
          loadFeedBatch(mode, { refresh: true, autoplay: true });
        }
        if (!addedIds.length && !opts.append) toast('推荐加载失败，稍后再试');
        return;
      }

      const tasks = kwsUse.map((kw) => searchFeedByWeights(kw, 18, 3400).catch(() => []));
      if (mode !== 'familiar') topTasteArtists(2).forEach((a) => tasks.push(searchFeedByWeights(a, 8, 2600).catch(() => [])));
      const batches = await Promise.all(tasks);
      let mixed = interleaveShuffle(batches);
      mixed = filterFreshModeTracks(mode, mixed);
      const addedIds = addTracksToFeedPool(mode, mixed, pool, opts, opts.refresh ? 26 : 22);
      if (state._feedLoadSeq !== loadSeq) return;
      if (opts.refresh) {
        state.feedPools[mode] = addedIds;
        state.feedIndex[mode] = 0;
      } else {
        state.feedPools[mode] = pool.concat(addedIds);
      }
      state.feedPoolAt[mode] = Date.now();
      schedulePersist();
      state.feedLoadingMode = '';
      updateFeedLoadingUI();
      if (state.view === 'feed' && state.feedMode === mode) {
        renderFeed();
        if (opts.refresh || opts.autoplay) onFeedIndexChange();
      }
      if (state._feedRefreshPending) {
        state._feedRefreshPending = false;
        loadFeedBatch(mode, { refresh: true, autoplay: true });
      }
    } catch (_) {
      state.feedLoadingMode = '';
      updateFeedLoadingUI();
      if (state.view === 'feed' && state.feedMode === mode) toast('获取歌曲失败，检查网络后点右上角刷新');
    }
  }
  function loadMoreFeed(mode) {
    mode = mode || state.feedMode;
    if (state.feedLoadingMode === mode) return;
    if (state._feedNoMoreAt && state._feedNoMoreAt[mode] && (Date.now() - state._feedNoMoreAt[mode] < 6 * 3600 * 1000)) return;
    const pool = state.feedPools[mode] || [];
    if (pool.length >= MODE_POOL_MAX) return;
    loadFeedBatch(mode, { append: true });
  }

  function feedTagsHTML(track) {
    const srcName = track.isLocal ? '本地' : (track.sourceName || S.SOURCE_LABELS[track.source] || '');
    const qTag = track.preview ? '试听 60s' : (track.qualityTag || QUALITY_SHORT[state.quality] || '');
    let html = '';
    if (srcName) html += '<span class="tag src-tag">' + esc(srcName) + '</span>';
    if (track.preview) html += '<span class="tag warn">试听 60s</span>';
    if (qTag && !track.preview) html += '<span class="tag">' + esc(qTag) + '</span>';
    html += '<span class="tag">' + esc(MODES[state.feedMode].name) + '</span>';
    return html;
  }

  // V1.0.8：右侧「不想听」下方 —— 设铃声胶囊 + ⋮ 更多（汽水音乐同款）
  function feedSideExtraHTML(track) {
    const id = esc(track.id);
    return '<button type="button" class="fc-side-ring" data-feed-ringtone="' + id + '" aria-label="设为铃声">设铃声</button>' +
      '<button type="button" class="fc-side-more" data-feed-more="' + id + '" aria-label="更多">' +
        '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="12" cy="5.2" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="18.8" r="1.9"/></svg>' +
      '</button>';
  }

  function videoFeedCardHTML(track, offset, isActive) {
    const liked = isFav(track.id);
    const cover = String(track.coverUrl || fallbackCover(track.title)).replace(/"/g, '%22').replace(/'/g, '%27');
    const videoHtml = isActive
      ? '<div class="fc-video-wrap"><video class="fc-video" src="' + esc(track.videoUrl || '') + '" playsinline webkit-playsinline preload="auto" referrerpolicy="no-referrer"></video></div>' +
        '<button type="button" class="fc-video-play" data-feed-vplay="1" aria-label="播放">' + ICONS.playBig + '</button>'
      : '<div class="fc-video-wrap" style="background-image:url(\'' + cover + '\');background-size:cover;background-position:center"></div>';
    return '<article class="feed-card is-video" data-idx="' + offset + '" data-active="' + (isActive ? '1' : '0') + '" data-track-id="' + esc(track.id) + '" style="top:' + (offset * 100) + '%">' +
      videoHtml +
      '<div class="fc-video-info">' +
        '<span class="fc-video-badge">汽水视频</span>' +
        '<div class="fc-title">' + esc(track.title || '汽水音乐 · 视频') + '</div>' +
        '<div class="fc-artist">' + esc(track.artist || '汽水音乐') + '</div>' +
      '</div>' +
      '<div class="fc-side">' +
        '<button type="button" class="fc-side-btn' + (liked ? ' liked' : '') + '" data-feed-like="' + esc(track.id) + '" aria-label="喜欢">' +
          '<span class="bubble">' + ICONS.heart + '</span><span>喜欢</span></button>' +
        '<button type="button" class="fc-side-btn" data-feed-dislike="' + esc(track.id) + '" aria-label="不感兴趣">' +
          '<span class="bubble">' + ICONS.dislike + '</span><span>不想听</span></button>' +
        feedSideExtraHTML(track) +
      '</div>' +
      '<div class="fc-seek">' +
        '<div class="fc-seek-track"><div class="fc-seek-fill"></div></div>' +
        '<div class="fc-seek-thumb"></div>' +
        '<div class="fc-seek-times"><span class="fc-cur">00:00</span><span class="fc-dur">00:00</span></div>' +
      '</div>' +
    '</article>';
  }

  function feedCardHTML(track, offset, isActive) {
    if (track.isVideo) return videoFeedCardHTML(track, offset, isActive);
    const liked = isFav(track.id);
    const fb = fallbackCover(track.title);
    const bg = String(track.coverUrl || fb).replace(/"/g, '%22').replace(/'/g, '%27');
    return '<article class="feed-card" data-idx="' + offset + '" data-active="' + (isActive ? '1' : '0') + '" data-track-id="' + esc(track.id) + '" style="top:' + (offset * 100) + '%">' +
      '<div class="fc-bg" style="background-image:url(\'' + bg + '\')"></div>' +
      '<div class="fc-shade"></div>' +
      '<div class="fc-body">' +
        '<div class="fc-cover-wrap" data-feed-open="1"><img class="fc-cover" alt=""></div>' +
        '<div class="fc-info" data-feed-open="1">' +
          '<div class="fc-title">' + esc(track.title || '未知歌曲') + '</div>' +
          '<div class="fc-artist">' + esc(track.artist || '未知歌手') + '</div>' +
          '<div class="fc-tags">' + feedTagsHTML(track) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="fc-side">' +
        '<button type="button" class="fc-side-btn' + (liked ? ' liked' : '') + '" data-feed-like="' + esc(track.id) + '" aria-label="喜欢">' +
          '<span class="bubble">' + ICONS.heart + '</span><span>喜欢</span></button>' +
        '<button type="button" class="fc-side-btn" data-feed-dislike="' + esc(track.id) + '" aria-label="不感兴趣">' +
          '<span class="bubble">' + ICONS.dislike + '</span><span>不想听</span></button>' +
        feedSideExtraHTML(track) +
      '</div>' +
      '<div class="fc-seek">' +
        '<div class="fc-seek-track"><div class="fc-seek-fill"></div></div>' +
        '<div class="fc-seek-thumb"></div>' +
        '<div class="fc-seek-times"><span class="fc-cur">00:00</span><span class="fc-dur">00:00</span></div>' +
      '</div>' +
    '</article>';
  }

  function renderFeed() {
    const trackEl = el.feed_track;
    if (!trackEl) return;
    const pool = state.feedPools[state.feedMode] || [];
    let idx = state.feedIndex[state.feedMode] || 0;
    feedRefs = null;
    lastUi.feed = '';
    if (!pool.length) { trackEl.innerHTML = ''; return; }
    if (idx < 0) idx = 0;
    if (idx > pool.length - 1) idx = pool.length - 1;
    let html = '';
    for (let k = idx - 1; k <= idx + 1; k++) {
      if (k < 0 || k >= pool.length) continue;
      const t = getTrack(pool[k]);
      if (!t) continue;
      html += feedCardHTML(t, k - idx, k === idx);
    }
    trackEl.innerHTML = html;
    trackEl.classList.remove('animating');
    trackEl.style.transform = 'translate3d(0,0,0)';
    trackEl.querySelectorAll('.feed-card').forEach((card) => {
      const t = getTrack(card.dataset.trackId);
      if (!t) return;
      const img = card.querySelector('.fc-cover');
      if (img) setCoverImg(img, t.coverUrl, t.title);
    });
    const active = trackEl.querySelector('.feed-card[data-active="1"]');
    if (active) {
      feedRefs = {
        trackId: active.dataset.trackId,
        fill: active.querySelector('.fc-seek-fill'),
        thumb: active.querySelector('.fc-seek-thumb'),
        cur: active.querySelector('.fc-cur'),
        dur: active.querySelector('.fc-dur'),
        lastPct: ''
      };
    }
    const activeTrack = active ? getTrack(active.dataset.trackId) : null;
    if (activeTrack && activeTrack.isVideo) setupFeedVideo(activeTrack);
    else destroyFeedVideo();
    updateProgressUI();
  }

  function refreshActiveFeedCard() {
    const track = getTrack(state.currentTrackId);
    if (!track || !el.feed_track) return;
    const active = el.feed_track.querySelector('.feed-card[data-active="1"]');
    if (!active || active.dataset.trackId !== track.id) return;
    const likeBtn = active.querySelector('[data-feed-like]');
    if (likeBtn) likeBtn.classList.toggle('liked', isFav(track.id));
    const tags = active.querySelector('.fc-tags');
    if (tags) tags.innerHTML = feedTagsHTML(track);
    const titleEl = active.querySelector('.fc-title');
    if (titleEl) titleEl.textContent = track.title || '未知歌曲';
    const artistEl = active.querySelector('.fc-artist');
    if (artistEl) artistEl.textContent = track.artist || '未知歌手';
  }

  function refreshActiveFeedCardAll() {
    if (!el.feed_track) return;
    el.feed_track.querySelectorAll('.feed-card').forEach((card) => {
      const t = getTrack(card.dataset.trackId);
      if (!t) return;
      const likeBtn = card.querySelector('[data-feed-like]');
      if (likeBtn) likeBtn.classList.toggle('liked', isFav(t.id));
      const tags = card.querySelector('.fc-tags');
      if (tags) tags.innerHTML = feedTagsHTML(t);
    });
  }

  function onFeedIndexChange() {
    const mode = state.feedMode;
    const pool = state.feedPools[mode] || [];
    const idx = state.feedIndex[mode] || 0;
    const id = pool[idx];
    if (!id) return;
    const track = getTrack(id);
    if (!track) return;
    playTrack(track, { queue: pool.slice() });
    if (idx >= pool.length - 4) loadMoreFeed(mode);
  }

  function syncFeedToCurrent() {
    const mode = state.feedMode;
    const pool = state.feedPools[mode] || [];
    if (!state.currentTrackId || !pool.includes(state.currentTrackId)) return false;
    const at = pool.indexOf(state.currentTrackId);
    if (at !== state.feedIndex[mode]) {
      state.feedIndex[mode] = at;
      renderFeed();
    }
    return true;
  }

  function onEnterFeed() {
    const mode = state.feedMode;
    const pool = state.feedPools[mode] || [];
    if (!pool.length) {
      loadFeedBatch(mode, { autoplay: true });
      return;
    }
    // V1.5.6：从「我的 / 搜索」切回随听时，如果当前正在播放随听视频，
    // 直接复用原来的 video 节点（不 renderFeed / destroyFeedVideo），视频画面和声音无缝继续。
    const cur = getTrack(state.currentTrackId);
    const activeCard = el.feed_track && el.feed_track.querySelector('.feed-card[data-active="1"]');
    if (feedVideoEl && cur && cur.isVideo && pool.indexOf(cur.id) >= 0 && activeCard && activeCard.dataset.trackId === cur.id) {
      try { feedVideoEl.playbackRate = currentSpeed(); } catch (_) {}
      if (state.isPlaying && feedVideoEl.paused) {
        try {
          enforceSingleMedia(feedVideoEl);
          const p = feedVideoEl.play();
          if (p && p.catch) p.catch(() => { state.isPlaying = false; updateTransportUI(); syncFeedVideoOverlay(); });
        } catch (_) {}
      }
      syncFeedVideoOverlay();
      updateProgressUI();
      updateNowPlayingUI();
      updateTransportUI();
      return;
    }
    renderFeed();
    if (syncFeedToCurrent()) {
      updateNowPlayingUI();
      updateTransportUI();
    } else {
      onFeedIndexChange();
    }
  }

  function setFeedMode(mode) {
    if (!MODES[mode]) return;
    if (state.feedMode === mode) return;
    state.feedMode = mode;
    // V1.5.4：切换模式即进入新的随听队列，先停掉旧的播放器音频（新歌加载后会接着播）
    const curTrack = getTrack(state.currentTrackId);
    const nextPool = state.feedPools[mode] || [];
    if (curTrack && !curTrack.isVideo && nextPool.indexOf(curTrack.id) < 0 && audioEl && !audioEl.paused) {
      pauseMediaSilently(audioEl);
      state.isPlaying = false;
      updateTransportUI();
    }
    document.querySelectorAll('.mode-chip').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    lastUi.feed = '';
    const pool = state.feedPools[mode] || [];
    if (!pool.length) {
      renderFeed();
      state._feedLoadingText = '正在为「' + MODES[mode].name + '」挑选歌曲…';
      loadFeedBatch(mode, { autoplay: true });
    } else {
      renderFeed();
      onFeedIndexChange();
    }
    schedulePersist();
  }

  // —— 手势：上下滑 ——
  const feedDrag = { active: false, pointerId: null, startY: 0, startX: 0, lastY: 0, lastT: 0, v: 0, moved: false, startedAt: 0 };

  function stagePointerDown(e) {
    if (state.view !== 'feed' || state.playerOpen) return;
    if (e.target.closest('.fc-seek, button, .fc-side, .feed-loading')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    feedDrag.active = true;
    feedDrag.pointerId = e.pointerId;
    feedDrag.startY = e.clientY;
    feedDrag.startX = e.clientX;
    feedDrag.lastY = e.clientY;
    feedDrag.lastT = performance.now();
    feedDrag.v = 0;
    feedDrag.moved = false;
    feedDrag.startedAt = performance.now();
    feedDrag.captured = false;
    el.feed_track.classList.remove('animating');
    /* 注意：不能在这里 setPointerCapture —— 捕获后 click 会被派发到 stage 上，点封面就失效了。
       只在真正开始拖动（pointermove 判定 moved）后才捕获。 */
  }
  function stagePointerMove(e) {
    if (!feedDrag.active || e.pointerId !== feedDrag.pointerId) return;
    const now = performance.now();
    const dt = now - feedDrag.lastT;
    if (dt > 0) {
      const inst = (e.clientY - feedDrag.lastY) / dt;
      feedDrag.v = feedDrag.v * 0.7 + inst * 0.3;
    }
    feedDrag.lastT = now;
    feedDrag.lastY = e.clientY;
    const dy = e.clientY - feedDrag.startY;
    const dx = e.clientX - feedDrag.startX;
    if (!feedDrag.moved) {
      if (Math.abs(dy) > 6 || Math.abs(dx) > 6) {
        if (Math.abs(dy) < Math.abs(dx)) { feedDrag.active = false; return; }
        feedDrag.moved = true;
      } else {
        return;
      }
    }
    if (!feedDrag.captured) {
      feedDrag.captured = true;
      try { el.feed_stage.setPointerCapture(e.pointerId); } catch (_) {}
    }
    e.preventDefault();
    const pool = state.feedPools[state.feedMode] || [];
    const idx = state.feedIndex[state.feedMode] || 0;
    let eff = dy;
    if (dy < 0 && idx >= pool.length - 1) eff = dy * 0.28;
    if (dy > 0 && idx <= 0) eff = dy * 0.28;
    el.feed_track.style.transform = 'translate3d(0,' + eff + 'px,0)';
  }
  function stagePointerEnd(e, cancelled) {
    if (!feedDrag.active) return;
    if (e && e.pointerId !== undefined && feedDrag.pointerId !== null && e.pointerId !== feedDrag.pointerId) return;
    feedDrag.active = false;
    feedDrag.pointerId = null;
    if (!feedDrag.moved) return;
    suppressClickUntil = performance.now() + 380;
    const now = performance.now();
    const total = (e && typeof e.clientY === 'number' ? e.clientY : feedDrag.lastY) - feedDrag.startY;
    const H = el.feed_stage.clientHeight || window.innerHeight || 600;
    const mode = state.feedMode;
    const pool = state.feedPools[mode] || [];
    const idx = state.feedIndex[mode] || 0;
    let dir = 0;
    if (!cancelled && Math.abs(total) > 8) {
      const strong = Math.abs(total) >= H * 0.16;
      const fast = Math.abs(feedDrag.v) >= 0.45 && Math.abs(total) >= 24;
      if (strong || fast) dir = total < 0 ? 1 : -1;
    }
    if (dir === 1 && idx >= pool.length - 1) {
      loadMoreFeed(mode);
      dir = 0;
    }
    if (dir === -1 && idx <= 0) dir = 0;
    animateFeed(dir);
  }

  function animateFeed(dir) {
    const trackEl = el.feed_track;
    if (!trackEl) return;
    const stage = el.feed_stage;
    const H = stage.clientHeight || window.innerHeight || 600;
    if (!dir) {
      trackEl.classList.add('animating');
      trackEl.style.transform = 'translate3d(0,0,0)';
      setTimeout(() => { trackEl.classList.remove('animating'); }, 340);
      return;
    }
    const mode = state.feedMode;
    const pool = state.feedPools[mode] || [];
    const idx = state.feedIndex[mode] || 0;
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= pool.length) { animateFeed(0); return; }
    trackEl.classList.add('animating');
    trackEl.style.transform = 'translate3d(0,' + (-dir * H) + 'px,0)';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      trackEl.removeEventListener('transitionend', onEnd);
      if (state.feedMode !== mode) return;
      state.feedIndex[mode] = newIdx;
      trackEl.classList.remove('animating');
      renderFeed();
      onFeedIndexChange();
      schedulePersist();
    };
    const onEnd = (e) => { if (e.target === trackEl && e.propertyName === 'transform') finish(); };
    trackEl.addEventListener('transitionend', onEnd);
    setTimeout(finish, 400);
  }

  function dislikeFeedTrack(id) {
    if (!id) return;
    if (!state.blocked.includes(id)) state.blocked.push(id);
    if (state.blocked.length > 400) state.blocked.shift();
    const mode = state.feedMode;
    const pool = state.feedPools[mode] || [];
    const idx = pool.indexOf(id);
    if (idx >= 0) {
      pool.splice(idx, 1);
      if (idx < state.feedIndex[mode]) state.feedIndex[mode] -= 1;
      if (state.feedIndex[mode] > pool.length - 1) state.feedIndex[mode] = Math.max(0, pool.length - 1);
    }
    toast('已减少这类推荐');
    if (!pool.length) {
      renderFeed();
      loadFeedBatch(mode, { autoplay: true });
    } else {
      renderFeed();
      onFeedIndexChange();
    }
    schedulePersist();
  }

  // =========================================================================
  // 10. 搜索
  // =========================================================================
  let searchToken = 0;
  const searchDebounced = debounce(() => {
    const q = (el.search_input.value || '').trim();
    if (q === state.searchQuery && state.searchResults.length) return;
    doSearch(q);
  }, 450);

  async function doSearch(q) {
    q = String(q || '').trim();
    state.searchQuery = q;
    const token = ++searchToken;
    if (!q) {
      state.searchLoading = false;
      state.searchResults = [];
      state.searchStatusText = '';
      refreshSearchInputUI();
      renderSearchResults();
      renderSearchStatus();
      return;
    }
    pushSearchHistory(q);
    state.searchLoading = true;
    state.searchResults = [];
    state.searchStatusText = '正在搜索「' + q + '」…';
    renderSearchStatus();
    renderSearchResults();
    const srcs = state.searchSource === 'all' ? null : [state.searchSource];
    try {
      const merged = await S.searchAllMerged(q, 12, (partial) => {
        if (token !== searchToken) return;
        state.searchResults = partial || [];
        state.searchResults.forEach((t) => { try { registerRemote(t); } catch (_) {} });
        renderSearchResults();
        renderSearchStatus('已找到 ' + state.searchResults.length + ' 首…');
      }, srcs);
      if (token !== searchToken) return;
      state.searchLoading = false;
      state.searchResults = merged || [];
      state.searchResults.forEach((t) => { try { registerRemote(t); } catch (_) {} });
      renderSearchResults();
      renderSearchStatus();
    } catch (_) {
      if (token !== searchToken) return;
      state.searchLoading = false;
      renderSearchResults();
      renderSearchStatus();
    }
  }

  function pushSearchHistory(q) {
    if (!q) return;
    state.searchHistory = state.searchHistory.filter((x) => x !== q);
    state.searchHistory.unshift(q);
    if (state.searchHistory.length > 12) state.searchHistory.length = 12;
    schedulePersist();
  }

  function renderSearchStatus(textOverride) {
    const box = el.search_status;
    if (!box) return;
    if (textOverride) { box.textContent = textOverride; return; }
    const q = state.searchQuery;
    if (!q) { box.textContent = ''; return; }
    if (state.searchLoading) { box.textContent = state.searchStatusText || ('正在搜索「' + q + '」…'); return; }
    const list = state.searchResults || [];
    if (!list.length) { box.textContent = '没有找到「' + q + '」的结果，换个关键词或换音源试试'; return; }
    if (state.searchSource !== 'all') {
      box.textContent = (S.SOURCE_LABELS[state.searchSource] || '') + ' · 找到 ' + list.length + ' 首';
      return;
    }
    const counts = {};
    list.forEach((t) => (t.candidates || []).forEach((c) => { counts[c.source] = (counts[c.source] || 0) + 1; }));
    const parts = S.SOURCE_ORDER.filter((s) => counts[s]).map((s) => (S.SOURCE_SHORT[s] || s) + ' ' + counts[s]);
    box.textContent = '找到 ' + list.length + ' 首' + (parts.length ? ' · ' + parts.join(' · ') : '');
  }

  function renderSearchResults() {
    const box = el.search_results;
    if (!box) return;
    const q = state.searchQuery;
    if (!q) { renderSearchHistory(); return; }
    const list = state.searchResults || [];
    if (!list.length) {
      if (state.searchLoading) {
        box.innerHTML = '<div class="empty-box"><div class="spinner"></div><div>正在同时搜索多个音源…</div></div>';
      } else {
        box.innerHTML = '<div class="empty-box">没有找到相关歌曲<br>试试歌手名 / 歌名，或切换上方音源分类</div>';
      }
      return;
    }
    box.innerHTML = list.map((t) => trackRowHTML(t, { showSources: true, addBtn: true })).join('');
  }

  const HOT_SEARCHES = ['时过境迁', '跳楼机', '晴天', '起风了', '稻香', '孤勇者', '若月亮没来', 'APT.', '后来', '夜曲', '悬溺', '爱如火'];

  // 搜索页空态：最近搜索 + 热门搜索 + 当前音源的「热歌榜」
  function renderSearchHistory() {
    const box = el.search_results;
    if (!box) return;
    const hist = state.searchHistory || [];
    let html = '';
    if (hist.length) {
      html += '<div class="section-head" style="padding-top:8px"><span>最近搜索</span><button type="button" class="link-btn" id="clear-search-history">清空</button></div>';
      html += '<div class="hot-chips">' +
        hist.map((h) => '<button type="button" class="hot-chip" data-search-history="' + esc(h) + '">' + esc(h) + '</button>').join('') + '</div>';
    }
    html += '<div class="section-head" style="padding-top:10px"><span>热门搜索</span></div>';
    html += '<div class="hot-chips">' + HOT_SEARCHES.map((h) => '<button type="button" class="hot-chip" data-hot-search="' + esc(h) + '">' + esc(h) + '</button>').join('') + '</div>';

    const src = state.searchSource || 'all';
    const key = 'chart:' + src;
    const cached = state.hotCharts[key];
    const chartTitle = (src === 'all' ? '汽水音乐' : (S.SOURCE_LABELS[src] || '')) + ' · 热歌榜';
    html += '<div class="section-head" style="padding-top:12px"><span>' + esc(chartTitle) + '</span>' +
      (cached && cached.length ? '<span class="sheet-note" style="padding:0">' + cached.length + ' 首</span>' : '') + '</div>';
    if (state.hotChartLoading === key) {
      html += '<div class="empty-box"><div class="spinner"></div><div>正在加载热歌榜…</div></div>';
    } else if (cached && cached.length) {
      html += cached.map((t, i) => trackRowHTML(t, { showSources: false, addBtn: true, rank: i + 1 })).join('');
    } else {
      html += '<div class="empty-box">暂时没加载到热歌榜<br>可以直接点上面的热门搜索</div>';
    }
    box.innerHTML = html;
    updateHotChartLoad(src);
  }

  async function updateHotChartLoad(src) {
    const key = 'chart:' + src;
    const at = state.hotChartAt[key] || 0;
    if (state.hotCharts[key] && Date.now() - at < 30 * 60 * 1000) return;
    if (state.hotChartLoading === key) return;
    state.hotChartLoading = key;
    try {
      const cands = await S.fetchHotChart(src, 30);
      const tracks = [];
      const seen = new Set();
      (cands || []).forEach((c) => {
        const t = candToTrack(c);
        if (t && !seen.has(t.id)) { seen.add(t.id); tracks.push(t); }
      });
      state.hotCharts[key] = tracks;
      state.hotChartAt[key] = Date.now();
    } catch (_) {
      state.hotCharts[key] = state.hotCharts[key] || [];
      state.hotChartAt[key] = Date.now();
    }
    state.hotChartLoading = '';
    if (state.view === 'search' && !state.searchQuery) renderSearchHistory();
  }

  function refreshSearchInputUI() {
    const input = el.search_input;
    if (!input) return;
    const v = input.value || '';
    if (el.clear_search_btn) el.clear_search_btn.classList.toggle('hidden', !v);
    // V1.0.3：「搜索」按钮常驻（输入框为空时点它 = 读剪贴板并搜索；有内容时点它 = 直接搜索）
  }

  function setSearchSource(src) {
    if (src !== 'all' && !S.SOURCE_LABELS[src]) src = 'all';
    if (state.searchSource === src) return;
    state.searchSource = src;
    document.querySelectorAll('#source-chips .src-chip').forEach((b) => b.classList.toggle('active', b.dataset.source === src));
    if (state.searchQuery) doSearch(state.searchQuery);
    else renderSearchHistory();
    schedulePersist();
  }

  async function doPasteFromClipboard() {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const txt = await navigator.clipboard.readText();
        if (txt && txt.trim()) {
          const input = el.search_input;
          input.value = txt.trim().replace(/\s+/g, ' ').slice(0, 60);
          refreshSearchInputUI();
          doSearch(input.value);
          toast('已粘贴并搜索');
          return;
        }
        toast('剪贴板是空的');
        return;
      }
    } catch (_) {}
    toast('长按输入框后点右侧「搜索」按钮');
  }

  // =========================================================================
  // 11. 列表行 / 我的
  // =========================================================================
  function trackRowHTML(track, opts) {
    opts = opts || {};
    const isCur = state.currentTrackId === track.id;
    const fav = isFav(track.id);
    const fb = fallbackCover(track.title);
    const cover = track.coverUrl
      ? '<img src="' + esc(track.coverUrl) + '" alt="" onerror="this.onerror=null;this.src=\'' + fb.replace(/'/g, '%27') + '\'">'
      : '<img src="' + fb.replace(/'/g, '%27') + '" alt="">';
    let dots = '';
    if (opts.showSources) {
      const srcs = [];
      (track.candidates || []).forEach((c) => { if (!srcs.includes(c.source)) srcs.push(c.source); });
      if (track.isLocal) srcs.push('local');
      dots = '<div class="tr-srcs">' + srcs.map((s) => '<span class="src-dot ' + esc(s) + '">' + esc(S.SOURCE_SHORT[s] || '本地') + '</span>').join('') + '</div>';
    }
    const dur = track.duration ? fmtTime(track.duration) : '';
    let actions = '';
    if (opts.removeFrom) {
      actions += '<button type="button" class="tr-btn" data-remove-btn="1" data-pl-id="' + esc(opts.removeFrom) + '" aria-label="移出歌单">移</button>';
    }
    if (opts.addBtn) {
      actions += '<button type="button" class="tr-btn" data-addto-btn="' + esc(track.id) + '" aria-label="添加到歌单">' + ICONS.plus + '</button>';
    }
    if (opts.likeBtn !== false) {
      actions += '<button type="button" class="tr-btn' + (fav ? ' on' : '') + '" data-like-btn="' + esc(track.id) + '" aria-label="喜欢">' + (fav ? ICONS.heartSmFill : ICONS.heartSm) + '</button>';
    }
    const rankHtml = opts.rank ? '<span class="tr-rank' + (opts.rank <= 3 ? ' top' : '') + '">' + opts.rank + '</span>' : '';
    const rowPlaying = isCur && state.isPlaying;
    const playBtn = '<button type="button" class="tr-btn tr-play' + (rowPlaying ? ' playing' : '') + '" data-row-play="' + esc(track.id) + '" aria-label="' + (rowPlaying ? '暂停' : '播放') + '">' + (rowPlaying ? ICONS.pauseSm : ICONS.playSm) + '</button>';
    return '<div class="track-row' + (isCur ? ' current' : '') + '" data-track-id="' + esc(track.id) + '">' +
      rankHtml +
      '<div class="tr-cover">' + cover + '</div>' +
      '<div class="tr-meta">' +
        '<div class="tr-title">' + esc(track.isLocal ? track.title : (track.title || '未知歌曲')) + '</div>' +
        '<div class="tr-sub">' + esc(track.artist || (track.isLocal ? '本地音乐' : '未知歌手')) + '</div>' +
        dots +
      '</div>' +
      (dur ? '<span class="tr-dur">' + dur + '</span>' : '') +
      '<div class="tr-actions">' + actions + playBtn + '</div>' +
    '</div>';
  }

  function renderMine() {
    if (!el.likes_count) return;
    el.likes_count.textContent = state.favorites.length + ' 首';
    // 歌单
    const grid = el.playlist_grid;
    if (grid) {
      if (!state.playlists.length) {
        grid.innerHTML = '<div class="pl-empty">还没有歌单分类<br>点右上角「＋ 创建」，比如「网易音乐」「QQ音乐」「日语」</div>';
        el.playlist_count.textContent = '';
      } else {
        el.playlist_count.textContent = state.playlists.length + ' 个';
        grid.innerHTML = state.playlists.map((pl) => {
          const hue = hashHue(pl.name);
          const art = 'linear-gradient(135deg,hsl(' + hue + ',62%,46%),hsl(' + ((hue + 50) % 360) + ',66%,38%))';
          return '<button type="button" class="pl-card" data-pl-open="' + esc(pl.id) + '">' +
            '<span class="pl-card-art" style="background:' + art + '">' + esc(firstChar(pl.name)) + '</span>' +
            '<span class="pl-card-meta"><span class="pl-card-name">' + esc(pl.name) + '</span>' +
            '<span class="pl-card-count">' + pl.trackIds.length + ' 首</span></span></button>';
        }).join('');
      }
    }
    // 最近播放
    const recent = el.recent_list;
    if (recent) {
      const ids = (state.history || []).filter((id) => getTrack(id)).slice(0, 20);
      recent.innerHTML = ids.length
        ? ids.map((id) => trackRowHTML(getTrack(id), { addBtn: true })).join('')
        : '<div class="tr-empty-tip">还没有播放记录</div>';
    }
    // 本地音乐
    const local = el.local_list;
    if (local) {
      local.innerHTML = state.localTracks.length
        ? state.localTracks.map((t) => trackRowHTML(t, { addBtn: true })).join('')
        : '<div class="tr-empty-tip">点右上角「添加本地文件」从手机选歌；也可在「导入」里选择 MP4 文件自动匹配歌曲和评论</div>';
    }
    if (el.mine_quality_btn) el.mine_quality_btn.textContent = S.QUALITY_LABELS[state.quality] || 'FLAC 无损';
    renderDownloadPanes();
    applyLikesBg();
  }

  // =========================================================================
  // V1.0.8：我的 —— 歌单 / 下载 / 视频 分页 & 本地播放
  // =========================================================================
  function setMineTab(tab) {
    if (!['pl', 'dl', 'video'].includes(tab)) tab = 'pl';
    state._mineTab = tab;
    if (el.mine_tabs) el.mine_tabs.querySelectorAll('.mine-tab').forEach((b) => b.classList.toggle('active', b.dataset.mt === tab));
    if (el.mine_pane_pl) el.mine_pane_pl.classList.toggle('active', tab === 'pl');
    if (el.mine_pane_dl) el.mine_pane_dl.classList.toggle('active', tab === 'dl');
    if (el.mine_pane_video) el.mine_pane_video.classList.toggle('active', tab === 'video');
    if (tab !== 'pl') {
      renderDownloadPanes();
      if (webDlSupported()) refreshWebDownloads().then(() => { if (state.view === 'mine' && state._mineTab === tab) renderDownloadPanes(); });
    }
  }
  // V1.0.8 web/iOS：浏览器（及 iOS 壳）没有 AndroidNative —— 下载存 IndexedDB，离线播放
  let _webDlItems = null;
  function webDlSupported() {
    const P = window.SuiTingPlatform;
    return !!(P && P.canWebDownload && P.webDl);
  }
  function refreshWebDownloads() {
    if (!webDlSupported()) return Promise.resolve(null);
    return window.SuiTingPlatform.webDl.list().then((items) => {
      _webDlItems = Array.isArray(items) ? items : [];
      return _webDlItems;
    }).catch(() => { _webDlItems = []; return _webDlItems; });
  }
  function nativeListDownloads() {
    try {
      if (window.AndroidNative && typeof window.AndroidNative.listDownloads === 'function') {
        const raw = window.AndroidNative.listDownloads();
        const arr = JSON.parse(String(raw || '[]'));
        return Array.isArray(arr) ? arr : [];
      }
    } catch (_) {}
    if (webDlSupported()) return _webDlItems || [];
    return null;
  }
  function localFileUrl(path) {
    try {
      if (window.Capacitor && typeof window.Capacitor.convertFileSrc === 'function') return window.Capacitor.convertFileSrc(path);
    } catch (_) {}
    return 'file://' + path;
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n ? n + ' B' : '';
  }
  function renderDownloadPanes() {
    const all = nativeListDownloads();
    const audio = all === null ? null : all.filter((x) => x && (x.kind || 'audio') !== 'video');
    const video = all === null ? null : all.filter((x) => x && x.kind === 'video');
    state._dlItems = { audio: audio || [], video: video || [] };
    renderDlList('audio', el.dl_list, el.dl_count, audio);
    renderDlList('video', el.dlv_list, el.dlv_count, video);
  }
  function renderDlList(kind, box, countEl, items) {
    if (!box) return;
    const noun = kind === 'video' ? '视频' : '音乐';
    if (items === null) {
      box.innerHTML = '<div class="dl-empty">请在「随听音乐」App 内查看已下载的' + noun + '<br>在播放页 / 随听「更多 → 下载」即可下载到本地</div>';
      if (countEl) countEl.textContent = '';
      return;
    }
    const readyCount = items.filter((x) => x.ready).length;
    if (countEl) countEl.textContent = items.length ? (readyCount + ' 首可离线听' + (items.length > readyCount ? ' · ' + (items.length - readyCount) + ' 个下载中' : '')) : '';
    if (!items.length) {
      box.innerHTML = '<div class="dl-empty">还没有下载的' + noun + '<br>在播放页或随听卡片「更多 → 下载」下载后<br>会出现在这里，离线也能直接听</div>';
      return;
    }
    box.innerHTML = items.map((x, i) => {
      const cover = x.cover
        ? '<img src="' + esc(x.cover) + '" alt="" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">'
        : '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg>';
      const sub = x.ready ? ('已下载 · ' + fmtSize(x.size) + ' · 点一下离线播放') : '下载中…';
      return '<div class="dl-row">' +
        '<button type="button" class="dl-row-main" data-dl-play="' + kind + ':' + i + '"' + (x.ready ? '' : ' disabled') + '>' +
          '<span class="dl-cover">' + cover + '</span>' +
          '<span class="dl-meta"><span class="dl-title">' + esc(x.title || x.file || '') + '</span>' +
          '<span class="dl-sub' + (x.ready ? ' ready' : '') + '">' + esc(sub) + '</span></span>' +
        '</button>' +
        '<button type="button" class="dl-del" data-dl-del="' + esc(x.path || x.file || '') + '">删除</button>' +
      '</div>';
    }).join('');
    box.querySelectorAll('.dl-title,.dl-sub').forEach((n) => { n.style.display = 'block'; });
  }
  function playDownloaded(kind, idx) {
    const items = (state._dlItems && state._dlItems[kind]) || [];
    const picked = items[idx];
    if (!picked) return;
    if (!picked.ready) { toast('还在下载中，稍等一下'); return; }
    const tracks = items.filter((x) => x.ready).map((x) => {
      const id = 'dl:' + kind + ':' + (x.path || x.file);
      // V1.0.9：读取下载时缓存的歌词（网页版直接存在下载记录里；安卓原生下载按文件名从 dlLyrics 取）
      let lines = null;
      try {
        if (x.lyrics) { const arr = JSON.parse(x.lyrics); if (Array.isArray(arr) && arr.length) lines = arr; }
      } catch (_) {}
      if (!lines) {
        const map = state.dlLyrics || {};
        const keyNoExt = String(x.file || '').replace(/\.[^.]+$/, '');
        const raw = map[x.file] || map[keyNoExt] || map[String(x.title || '') + (x.artist ? ' - ' + x.artist : '')];
        if (raw) { try { const arr = JSON.parse(raw); if (Array.isArray(arr) && arr.length) lines = arr; } catch (_) {} }
      }
      const t = {
        id: id, title: x.title || '本地音乐', artist: x.artist || '已下载', subtitle: '',
        coverUrl: x.cover || '', duration: 0, isLocal: true, audioUrl: (x.blobUrl || localFileUrl(x.path)),
        lyrics: lines || [], lyricsState: (lines && lines.length) ? 'synced' : 'none'
      };
      state.remote[id] = t;
      return t;
    });
    const cur = tracks.find((t) => t.id === 'dl:' + kind + ':' + (picked.path || picked.file));
    if (!cur) return;
    playTrack(cur, { queue: tracks.map((t) => t.id), manual: true });
    openPlayer();
  }
  function deleteDownloadItem(path) {
    if (!path) return;
    if (webDlSupported() && /^web:/.test(String(path))) {
      window.SuiTingPlatform.webDl.del(path).then(() => { toast('已删除'); return refreshWebDownloads(); }).then(() => renderDownloadPanes()).catch(() => toast('删除失败，请重试'));
      return;
    }
    try {
      if (window.AndroidNative && window.AndroidNative.deleteDownload === 'function') {
        window.AndroidNative.deleteDownload(String(path));
        toast('已删除');
      } else { toast('请在「随听音乐」App 内删除'); }
    } catch (_) {}
    setTimeout(renderDownloadPanes, 150);
  }

  // =========================================================================
  // V1.0.9：歌单详情（我的喜欢 / 自建歌单）—— 播放全部 / 倒序播放 / 分享歌单 / 歌单内搜索 / 排序 / 批量管理
  // =========================================================================
  function pdGetIds(st) {
    if (!st) return [];
    if (st.type === 'fav') return state.favorites.slice();
    const pl = state.playlists.find((p) => p.id === st.id);
    return pl ? pl.trackIds.slice() : [];
  }
  function pdSetIds(st, ids) {
    if (!st) return;
    if (st.type === 'fav') state.favorites = ids.slice();
    else { const pl = state.playlists.find((p) => p.id === st.id); if (pl) pl.trackIds = ids.slice(); }
    schedulePersist();
  }
  function pdNameOf(st) {
    if (!st) return '歌单';
    if (st.type === 'fav') return '我的喜欢';
    const pl = state.playlists.find((p) => p.id === st.id);
    return pl ? pl.name : '歌单';
  }
  const PD_SORT_LABELS = {
    default: '默认排序',
    time_desc: '按喜欢时间 · 最近优先',
    time_asc: '按喜欢时间 · 最早优先',
    title_asc: '按歌名首字母 A-Z',
    artist_asc: '按歌手首字母 A-Z'
  };
  function pdSortLabel(key) {
    const fav = !(state.pdState && state.pdState.type === 'pl');
    if (key === 'time_desc') return fav ? '按喜欢时间 · 最近优先' : '按加入时间 · 最近优先';
    if (key === 'time_asc') return fav ? '按喜欢时间 · 最早优先' : '按加入时间 · 最早优先';
    return PD_SORT_LABELS[key] || '默认排序';
  }
  // 把英文首字母映射到同音汉字锚点，再交给 zh-Hans-CN 排序器 → 中英文按拼音首字母混排
  const PD_PINYIN_ANCHOR = { A: '阿', B: '八', C: '擦', D: '搭', E: '蛾', F: '发', G: '嘎', H: '哈', I: '衣', J: '鸡', K: '喀', L: '拉', M: '妈', N: '拿', O: '哦', P: '啪', Q: '期', R: '然', S: '撒', T: '他', U: '乌', V: '微', W: '挖', X: '昔', Y: '压', Z: '匝' };
  function pdInitialKey(v) {
    const t = String(v || '').trim();
    if (!t) return '';
    const c = t.charAt(0).toUpperCase();
    if (PD_PINYIN_ANCHOR[c]) return PD_PINYIN_ANCHOR[c] + t.slice(1);
    return t;
  }
  function pdSortedIds(st) {
    const ids = pdGetIds(st);
    const sort = state._pdSort || 'default';
    if (sort === 'default') return ids;
    const arr = ids.map((id, i) => ({ id: id, i: i, t: getTrack(id) }));
    const base = 1000000000000;
    const timeOf = (x) => {
      const v = state.favAt && state.favAt[x.id];
      if (typeof v === 'number' && v > 0) return v;
      if (st && st.type === 'fav') return base + (ids.length - x.i);   // 没记到时间的老数据：越早加的越早
      return base + x.i;
    };
    // 中文按拼音首字母、英文按 A-Z，混排成同一条 A→Z 顺序（例：Alpha → Bounce → 晴天(q) → 夜曲(y) → Zebra）
    const cmpText = (a, b) => pdInitialKey(a).localeCompare(pdInitialKey(b), 'zh-Hans-CN', { sensitivity: 'base', numeric: true });
    if (sort === 'time_desc') arr.sort((a, b) => timeOf(b) - timeOf(a) || a.i - b.i);
    else if (sort === 'time_asc') arr.sort((a, b) => timeOf(a) - timeOf(b) || a.i - b.i);
    else if (sort === 'title_asc') arr.sort((a, b) => cmpText(a.t && a.t.title, b.t && b.t.title) || a.i - b.i);
    else if (sort === 'artist_asc') arr.sort((a, b) => cmpText(a.t && a.t.artist, b.t && b.t.artist) || a.i - b.i);
    return arr.map((x) => x.id);
  }
  function pdBatchRowHTML(track) {
    const sel = (state._pdSel || []).indexOf(track.id) >= 0;
    const fb = fallbackCover(track.title);
    const cover = track.coverUrl
      ? '<img src="' + esc(track.coverUrl) + '" alt="" onerror="this.onerror=null;this.src=\'' + fb.replace(/'/g, '%27') + '\'">'
      : '<img src="' + fb.replace(/'/g, '%27') + '" alt="">';
    const dur = track.duration ? fmtTime(track.duration) : '';
    return '<div class="track-row pd-batch-row" data-pd-select="' + esc(track.id) + '">' +
      '<span class="pd-check' + (sel ? ' on' : '') + '">✓</span>' +
      '<div class="tr-cover">' + cover + '</div>' +
      '<div class="tr-meta"><div class="tr-title">' + esc(track.isLocal ? track.title : (track.title || '未知歌曲')) + '</div>' +
      '<div class="tr-sub">' + esc(track.artist || (track.isLocal ? '本地音乐' : '未知歌手')) + '</div></div>' +
      (dur ? '<span class="tr-dur">' + dur + '</span>' : '') +
    '</div>';
  }
  function renderPlaylistDetail() {
    const st = state.pdState;
    if (!st) return;
    let isFavList = false, plId = null;
    if (st.type === 'fav') { isFavList = true; }
    else {
      const pl = state.playlists.find((p) => p.id === st.id);
      if (!pl) { closePlaylistDetail(); return; }
      plId = pl.id;
    }
    const title = pdNameOf(st);
    const batch = !!state._pdBatch;
    if (!batch && state._pdQuery && el.pd_search_input && el.pd_search_input.value !== state._pdQuery) el.pd_search_input.value = state._pdQuery;
    const sortedIds = pdSortedIds(st);
    const allTracks = sortedIds.map((id) => getTrack(id)).filter(Boolean);
    const q = String(state._pdQuery || '').trim().toLowerCase();
    const tracks = q ? allTracks.filter((t) => {
      const hay = ((t.title || '') + ' ' + (t.artist || '') + ' ' + (t.album || '')).toLowerCase();
      return q.split(/\s+/).every((w) => hay.indexOf(w) >= 0);
    }) : allTracks;

    el.pd_title.textContent = title;
    el.pd_sub.textContent = q
      ? ('找到 ' + tracks.length + ' 首 / 共 ' + allTracks.length + ' 首')
      : (allTracks.length + ' 首' + (batch && state._pdSel.length ? ' · 已选 ' + state._pdSel.length + ' 首' : ''));
    el.pd_rename.classList.toggle('hidden', isFavList);
    el.pd_delete.classList.toggle('hidden', isFavList);
    el.pd_more.classList.toggle('hidden', isFavList);
    el.pd_play_all.disabled = !allTracks.length;
    el.pd_play_rev.disabled = !allTracks.length;
    el.pd_batch_btn.disabled = !allTracks.length;
    if (el.playlist_detail) el.playlist_detail.classList.toggle('batch-on', batch);
    if (el.pd_search_bar) el.pd_search_bar.classList.toggle('hidden', !state._pdSearchOpen || batch);
    const sortKey = state._pdSort || 'default';
    if (el.pd_sort_line) el.pd_sort_line.classList.toggle('hidden', sortKey === 'default' || batch);
    if (el.pd_sort_label && sortKey !== 'default') el.pd_sort_label.textContent = '当前排序：' + pdSortLabel(sortKey);

    if (el.pd_batch_head) el.pd_batch_head.classList.toggle('hidden', !batch);
    if (el.pd_batch_foot) el.pd_batch_foot.classList.toggle('hidden', !batch);
    if (batch) {
      const visIds = tracks.map((t) => t.id);
      const selAll = visIds.length > 0 && visIds.every((id) => state._pdSel.indexOf(id) >= 0);
      if (el.pd_sel_all_box) el.pd_sel_all_box.classList.toggle('on', selAll);
      if (el.pd_sel_all_txt) el.pd_sel_all_txt.textContent = selAll ? '取消全选' : '全选';
      if (el.pd_sel_count) el.pd_sel_count.textContent = '已选 ' + state._pdSel.length + ' 首';
      el.pd_batch_foot.querySelectorAll('.pd-bf-btn').forEach((b) => { b.disabled = !state._pdSel.length; });
    }

    if (!tracks.length) {
      const emptyTxt = q
        ? ('没有找到「' + esc(state._pdQuery) + '」相关的歌曲<br>换个歌名或歌手试试')
        : (isFavList ? '还没有喜欢的歌<br>在随听或搜索里点 ♥ 就能收藏' : '歌单还是空的<br>点「全曲」里歌曲的 ＋ 添加，或用右上角「导入」');
      el.pd_list.innerHTML = '<div class="pd-empty">' + emptyTxt + '</div>';
    } else if (batch) {
      el.pd_list.innerHTML = tracks.map(pdBatchRowHTML).join('');
    } else {
      el.pd_list.innerHTML = tracks.map((t) => trackRowHTML(t, { addBtn: !isFavList, removeFrom: isFavList ? null : plId })).join('');
    }
  }
  function pdResetTransient() {
    state._pdQuery = '';
    state._pdSearchOpen = false;
    state._pdBatch = false;
    state._pdSel = [];
    if (el.pd_search_input) el.pd_search_input.value = '';
    if (el.playlist_detail) el.playlist_detail.classList.remove('batch-on');
  }
  function openFavoritesDetail() {
    state.pdState = { type: 'fav' };
    pdResetTransient();
    renderPlaylistDetail();
    el.playlist_detail.classList.remove('hidden');
  }
  function openPlaylistDetail(id) {
    const pl = state.playlists.find((p) => p.id === id);
    if (!pl) return;
    state.pdState = { type: 'pl', id: id };
    pdResetTransient();
    renderPlaylistDetail();
    el.playlist_detail.classList.remove('hidden');
  }
  function closePlaylistDetail() {
    state.pdState = null;
    pdResetTransient();
    el.playlist_detail.classList.add('hidden');
    renderMine();
  }
  function openPdSortSheet() {
    const cur = state._pdSort || 'default';
    const fav = !(state.pdState && state.pdState.type === 'pl');
    if (el.pd_sort_options) {
      const oDesc = el.pd_sort_options.querySelector('[data-pd-sort="time_desc"] > span');
      const oAsc = el.pd_sort_options.querySelector('[data-pd-sort="time_asc"] > span');
      if (oDesc) oDesc.innerHTML = (fav ? '按喜欢时间（最近优先）<span class="opt-sub">最近喜欢的排在前面</span>' : '按加入时间（最近优先）<span class="opt-sub">最近加入的排在前面</span>');
      if (oAsc) oAsc.innerHTML = (fav ? '按喜欢时间（最早优先）<span class="opt-sub">最早喜欢的排在前面</span>' : '按加入时间（最早优先）<span class="opt-sub">最早加入的排在前面</span>');
      el.pd_sort_options.querySelectorAll('.pd-sort-opt').forEach((b) => b.classList.toggle('active', b.dataset.pdSort === cur));
    }
    openModal('modal-pd-sort');
  }
  function openBatchAddTo() {
    const ids = (state._pdSel || []).filter((id) => getTrack(id));
    if (!ids.length) { toast('先勾选歌曲'); return; }
    const targets = [{ id: '__fav__', name: '我的喜欢', count: state.favorites.length }]
      .concat(state.playlists.map((p) => ({ id: p.id, name: p.name, count: p.trackIds.length })));
    el.batch_addto_list.innerHTML = targets.map((t) =>
      '<button type="button" class="addto-item" data-batch-target="' + esc(t.id) + '"><b>' + esc(t.name) + '</b><span class="cnt">' + t.count + ' 首</span></button>'
    ).join('');
    openModal('modal-batch-addto');
  }
  function batchDeleteSelected() {
    const st = state.pdState;
    if (!st) return;
    const curIds = pdGetIds(st);
    const sel = (state._pdSel || []).filter((id) => curIds.indexOf(id) >= 0);
    if (!sel.length) { toast('先勾选要删除的歌曲'); return; }
    const name = pdNameOf(st);
    openConfirm({
      title: '删除选中歌曲',
      desc: '确定从「' + name + '」删除选中的 ' + sel.length + ' 首歌？删除后不会影响本地已下载文件。',
      confirmText: '删除 ' + sel.length + ' 首',
      onConfirm: function () {
        const stNow = state.pdState || st;
        const curNow = pdGetIds(stNow);
        const selNow = (state._pdSel || []).filter((id) => curNow.indexOf(id) >= 0);
        if (!selNow.length) return;
        pdSetIds(stNow, curNow.filter((id) => selNow.indexOf(id) < 0));
        state._pdSel = [];
        toast('已从「' + name + '」删除 ' + selNow.length + ' 首');
        renderPlaylistDetail();
        renderMine();
        if (state.currentTrackId) refreshLikeUI(state.currentTrackId);
      }
    });
  }
  async function batchDownloadSelected() {
    const ids = (state._pdSel || []).slice();
    const tracks = ids.map(getTrack).filter((t) => t && !t.isLocal);
    if (!tracks.length) { toast('先勾选要下载的歌曲'); return; }
    state._pdBatch = false;
    state._pdSel = [];
    renderPlaylistDetail();
    await downloadTracksSequential(tracks);
  }

  function deletePlaylist(id) {
    const i = state.playlists.findIndex((p) => p.id === id);
    if (i < 0) return;
    const nm = state.playlists[i].name;
    state.playlists.splice(i, 1);
    toast('已删除「' + nm + '」');
    schedulePersist();
  }

  // =========================================================================
  // 11.5 V1.0.3：评论区（只读）/ 分享 / 设置（我的喜欢背景图）
  // =========================================================================
  function fmtCommentTime(ts) {
    let ms = Number(ts) || 0;
    if (ms > 0 && ms < 1e12) ms = ms * 1000;
    if (!ms) return '';
    const d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    return (d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function commentImagesOf(c) {
    const out = [];
    const push = (u) => {
      u = String(u || '').trim();
      if (!u || !/^https?:\/\//i.test(u)) return;
      if (out.indexOf(u) < 0) out.push(u);
    };
    const visit = (v) => {
      if (!v) return;
      if (typeof v === 'string') { push(v); return; }
      if (Array.isArray(v)) { v.forEach(visit); return; }
      if (typeof v === 'object') visit(v.url_list || v.urls || v.uri || v.url || v.src || v.image_url || v.pic_url || v.origin_url || v.large_url || v.thumb_url || v.thumb);
    };
    if (Array.isArray(c.images)) c.images.forEach(visit);
    ['image_list', 'pic_urls', 'pictures', 'attachments', 'img_list', 'image_urls', 'pics', 'photos'].forEach((k) => { if (c[k]) visit(c[k]); });
    ['image', 'image_url', 'imageUrl', 'pic_url', 'picUrl'].forEach((k) => { if (c[k]) visit(c[k]); });
    return out.slice(0, 9);
  }
  function commentHTML(c) {
    const av = c.avatar
      ? '<img src="' + esc(c.avatar) + '" alt="" referrerpolicy="no-referrer" onerror="this.onerror=null;this.style.display=\'none\'">'
      : esc(firstChar(c.user || '匿'));
    const t = c.time ? fmtCommentTime(c.time) : '';
    const imgs = commentImagesOf(c);
    const imgHtml = imgs.length
      ? '<div class="comment-imgs' + (imgs.length === 1 ? ' one' : '') + '">' +
          imgs.map((u) => '<img class="comment-img" src="' + esc(u) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.parentNode.style.display=\'none\'">').join('') +
        '</div>'
      : '';
    return '<div class="comment-item">' +
      '<span class="comment-avatar">' + av + '</span>' +
      '<div class="comment-main">' +
        '<div class="comment-head"><b>' + esc(c.user || '用户') + '</b>' + (c.ip ? '<span class="comment-ip">' + esc(c.ip) + '</span>' : '') + '</div>' +
        (c.content ? '<div class="comment-text">' + esc(c.content || '') + '</div>' : '') +
        imgHtml +
        '<div class="comment-meta">' + (t ? '<span>' + esc(t) + '</span>' : '') + (c.likes ? '<span>♡ ' + c.likes + '</span>' : '') + (c.replies ? '<span>回复 ' + c.replies + '</span>' : '') + '</div>' +
      '</div>' +
    '</div>';
  }
  // =========================================================================
  // V1.0.10：评论区（更多评论、分页加载、多源切换；安卓 MP4 本地曲目按歌名/封面匹配后同步评论）
  // =========================================================================
  let commentsSeq = 0;
  let commentsState = null;

  function fmtCommentsCount(n) {
    n = Number(n) || 0;
    if (n >= 100000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    return String(n);
  }

  function commentSourcesFromTrack(track) {
    const out = [];
    const seen = {};
    const cands = Array.isArray(track.candidates) ? track.candidates.slice() : [];
    if (!cands.length && track.source) {
      cands.push({ source: track.source, sourceId: track.sourceId, meta: track.meta || {} });
    }
    ['qishui', 'netease'].forEach((src) => {
      const c = cands.find((x) => x && x.source === src && (x.sourceId || (x.meta && (x.meta.trackId || x.meta.urlId))));
      if (c && !seen[src]) {
        seen[src] = 1;
        out.push({ key: src, label: S.SOURCE_LABELS[src] || src, cand: c, res: null, loading: false, loadingMore: false, error: false });
      }
    });
    return out;
  }

  function manualMatchHTML() {
    return '<div class="cmt-manual">' +
      '<div class="cmt-manual-tip">没匹配到正确歌曲？输入「歌名 - 歌手」再匹配一次：</div>' +
      '<div class="cmt-manual-row">' +
        '<input id="comments-manual-input" class="text-input" type="text" placeholder="例如：晴天 - 周杰伦" autocomplete="off" />' +
        '<button type="button" class="cmt-manual-btn" id="comments-manual-btn">匹配</button>' +
      '</div>' +
    '</div>';
  }

  function renderCommentsMatch() {
    const box = el.comments_match;
    if (!box) return;
    const st = commentsState;
    if (!st || !st.isLocal) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    const track = st.track;
    if (Array.isArray(track.candidates) && track.candidates.length) {
      box.classList.remove('hidden');
      const srcNames = [];
      track.candidates.forEach((c) => {
        if (c && c.source && srcNames.indexOf(S.SOURCE_LABELS[c.source] || c.source) < 0) srcNames.push(S.SOURCE_LABELS[c.source] || c.source);
      });
      box.innerHTML = '<span>已匹配 <b>' + esc(track.title || '') + (track.artist ? ' - ' + esc(track.artist) : '') + '</b>' +
        (srcNames.length ? '（' + esc(srcNames.join(' / ')) + '）' : '') + '</span>' +
        '<button type="button" class="cmt-match-edit" id="comments-match-edit">' + (st.manualOpen ? '收起' : '修改匹配') + '</button>';
    } else {
      box.classList.remove('hidden');
      box.innerHTML = '<span>未自动匹配到同名歌曲，可在下方手动输入歌名匹配</span>';
    }
  }

  function renderCommentSources() {
    const box = el.comments_sources;
    if (!box) return;
    const st = commentsState;
    const list = (st && st.sources) || [];
    if (list.length <= 1) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    box.classList.remove('hidden');
    box.innerHTML = list.map((s, i) => {
      const cnt = s.res ? ' · ' + fmtCommentsCount(s.res.total || (s.res.comments ? s.res.comments.length : 0)) : '';
      return '<button type="button" class="cmt-src-pill' + (i === st.active ? ' active' : '') + '" data-cmt-src="' + i + '">' +
        esc(s.label) + esc(cnt) + '</button>';
    }).join('');
  }

  function renderCommentsMore() {
    const box = el.comments_more;
    if (!box) return;
    const st = commentsState;
    const active = st && st.sources && st.sources[st.active];
    if (!active || !active.res || !active.res.more) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');
    box.innerHTML = '<button type="button" class="cmt-more-btn" id="comments-more-btn"' + (active.loadingMore ? ' disabled' : '') + '>' +
      (active.loadingMore ? '正在加载更多评论…' : '加载更多评论') + '</button>';
  }

  function renderCommentsView() {
    const st = commentsState;
    if (!st) return;
    const active = st.sources && st.sources[st.active];
    if (el.comments_title) {
      if (active && active.res) {
        el.comments_title.textContent = '评论 · ' + (active.res.sourceName || active.label) + '（' + (active.res.total || active.res.comments.length || 0) + '）';
      } else if (active) {
        el.comments_title.textContent = '评论 · ' + active.label;
      } else {
        el.comments_title.textContent = '评论';
      }
    }
    renderCommentsMatch();
    renderCommentSources();
    let html = '';
    if (st.manualOpen) html += manualMatchHTML();
    if (!active) {
      html += st.noMatchReason || '<div class="comments-empty">暂无评论<br>（汽水音乐 / 网易云音乐 的评论区会显示在这里）</div>';
    } else if (active.loading && !active.res) {
      html += '<div class="comments-empty"><div class="spinner"></div>正在加载评论…</div>';
    } else if (active.res && active.res.comments && active.res.comments.length) {
      if (active.key === 'qishui') {
        const total = active.res.total || active.res.comments.length;
        if (total > active.res.comments.length) {
          html += '<div class="cmt-note">汽水分享页只提供精选 ' + active.res.comments.length + ' 条评论，点上方「网易云音乐」可看更多</div>';
        }
      }
      html += active.res.comments.map(commentHTML).join('');
    } else if (active.error) {
      html += '<div class="comments-empty">评论加载失败<br><button type="button" class="cmt-more-btn" id="comments-retry-btn" style="margin-top:10px">重新加载评论</button></div>';
    } else {
      html += '<div class="comments-empty">该平台暂无评论<br>（汽水音乐 / 网易云音乐 的评论区会显示在这里）</div>';
    }
    if (el.comments_list) el.comments_list.innerHTML = html;
    renderCommentsMore();
  }

  async function loadCommentsAllSources(track, token) {
    const st = commentsState;
    if (!st) return;
    const cacheRec = state._commentsCache[track.id];
    const cacheOK = cacheRec && cacheRec.at && Date.now() - cacheRec.at < 10 * 60 * 1000 && cacheRec.bySource;
    if (cacheOK) {
      st.sources.forEach((s) => { if (cacheRec.bySource[s.key]) s.res = cacheRec.bySource[s.key]; });
    }
    const need = st.sources.filter((s) => !s.res);
    if (need.length) {
      need.forEach((s) => { s.loading = true; });
      if (!cacheOK) renderCommentsView();
      await Promise.all(need.map(async (s) => {
        try {
          const r = await S.fetchCommentsForCandidate(s.cand, 50, 0);
          if (r && r.comments) { r.candidate = s.cand; s.res = r; s.error = false; }
          else { s.res = null; s.error = true; }
        } catch (_) { s.res = null; s.error = true; }
        s.loading = false;
      }));
      if (!commentsState || commentsState.token !== token) return;
      const bySource = {};
      st.sources.forEach((s) => { if (s.res) bySource[s.key] = s.res; });
      if (Object.keys(bySource).length) state._commentsCache[track.id] = { at: Date.now(), bySource: bySource };
    }
    if (!commentsState || commentsState.token !== token) return;
    // 默认切到评论数最多的源，保证看到尽可能完整的评论区；用户手动切换后不再自动改
    if (st.autoPick !== false) {
      let bestIdx = 0, bestN = -1;
      st.sources.forEach((s, i) => {
        const n = s.res && s.res.comments ? (s.res.total || s.res.comments.length) : 0;
        if (n > bestN) { bestN = n; bestIdx = i; }
      });
      st.active = bestIdx;
    }
    st.autoPick = false;
    renderCommentsView();
    if (el.comments_list) el.comments_list.scrollTop = 0;
  }

  async function loadMoreComments() {
    const st = commentsState;
    if (!st) return;
    const s = st.sources && st.sources[st.active];
    if (!s || !s.cand || !s.res || !s.res.more || s.loadingMore) return;
    s.loadingMore = true;
    renderCommentsMore();
    const token = st.token;
    const box = el.comments_list;
    const prevScroll = box ? box.scrollTop : 0;
    let r = null;
    try { r = await S.fetchCommentsForCandidate(s.cand, 50, s.res.nextOffset || 0); } catch (_) { r = null; }
    if (!commentsState || commentsState.token !== token) return;
    if (r && r.comments && r.comments.length) {
      const keyOf = (c) => (c.user || '') + '|' + (c.time || 0) + '|' + (c.content || '');
      const have = new Set((s.res.comments || []).map(keyOf));
      const add = r.comments.filter((c) => !have.has(keyOf(c)));
      s.res.comments = (s.res.comments || []).concat(add);
      s.res.nextOffset = r.nextOffset || ((s.res.nextOffset || 0) + r.comments.length);
      s.res.more = !!r.more;
      if (r.total) s.res.total = r.total;
      const bySource = {};
      st.sources.forEach((x) => { if (x.res) bySource[x.key] = x.res; });
      state._commentsCache[st.trackId] = { at: Date.now(), bySource: bySource };
    } else {
      s.res.more = false;
      toast('没有更多评论了');
    }
    s.loadingMore = false;
    if (commentsState && commentsState.token === token) {
      renderCommentsView();
      if (box) box.scrollTop = prevScroll;
    }
  }

  async function rematchLocalComments(query) {
    const st = commentsState;
    if (!st || !st.track || !st.track.isLocal) return;
    const q = String(query || '').trim();
    if (!q) { toast('请输入「歌名 - 歌手」'); return; }
    const track = st.track;
    const token = st.token;
    if (el.comments_list) el.comments_list.innerHTML = '<div class="comments-empty"><div class="spinner"></div>正在按「' + esc(q) + '」匹配歌曲…</div>';
    let m = null;
    try { m = await ensureLocalTrackMatched(track, q); } catch (_) { m = null; }
    if (!commentsState || commentsState.token !== token) return;
    if (!m) {
      st.manualOpen = true;
      st.noMatchReason = '<div class="cmt-note">没找到「' + esc(q) + '」的同名歌曲<br>换个写法再试试，例如加上歌手名</div>';
      renderCommentsView();
      return;
    }
    st.manualOpen = false;
    st.autoPick = true;
    delete state._commentsCache[track.id];
    st.sources = commentSourcesFromTrack(track);
    st.noMatchReason = '';
    if (!st.sources.length) {
      st.noMatchReason = '<div class="cmt-note"><b>' + esc(track.title) + ' - ' + esc(track.artist) + '</b><br>已匹配到该歌曲，但当前音源暂不支持评论同步</div>';
      renderCommentsView();
      return;
    }
    renderCommentsView();
    await loadCommentsAllSources(track, token);
  }

  async function openCommentsSheet() {
    const track = getTrack(state.currentTrackId);
    if (!track) return;
    const token = ++commentsSeq;
    commentsState = {
      token: token, trackId: track.id, track: track, isLocal: !!track.isLocal,
      sources: [], active: 0, autoPick: true, manualOpen: false, noMatchReason: ''
    };
    openModal('modal-comments');
    if (el.comments_match) { el.comments_match.classList.add('hidden'); el.comments_match.innerHTML = ''; }
    if (el.comments_sources) { el.comments_sources.classList.add('hidden'); el.comments_sources.innerHTML = ''; }
    if (el.comments_more) { el.comments_more.classList.add('hidden'); el.comments_more.innerHTML = ''; }
    if (el.comments_title) el.comments_title.textContent = '评论';
    if (el.comments_list) {
      el.comments_list.innerHTML = '<div class="comments-empty"><div class="spinner"></div>' +
        (track.isLocal ? '正在根据文件名 / 封面匹配歌曲并加载评论…' : '正在加载评论…') + '</div>';
    }
    if (track.isLocal) {
      try { await ensureLocalTrackMatched(track); } catch (_) {}
      if (!commentsState || commentsState.token !== token || state.currentTrackId !== track.id) return;
      if (!Array.isArray(track.candidates) || !track.candidates.length) {
        commentsState.manualOpen = true;
        commentsState.noMatchReason = '<div class="cmt-note">没有自动匹配到同名歌曲<br>输入「歌名 - 歌手」手动匹配后即可同步评论区</div>';
        renderCommentsView();
        return;
      }
      commentsState.sources = commentSourcesFromTrack(track);
      if (!commentsState.sources.length) {
        commentsState.manualOpen = true;
        commentsState.noMatchReason = '<div class="cmt-note"><b>' + esc(track.title) + ' - ' + esc(track.artist) + '</b><br>已匹配到该歌曲，但当前音源暂不支持评论同步</div>';
        renderCommentsView();
        return;
      }
      renderCommentsView();
      await loadCommentsAllSources(track, token);
      return;
    }
    commentsState.sources = commentSourcesFromTrack(track);
    if (!commentsState.sources.length) {
      // 兜底：按老逻辑再试一次（可能有 track.source=qishui/netease）
      let res = null;
      try { res = await S.fetchCommentsForTrack(track, 50, 0); } catch (_) { res = null; }
      if (!commentsState || commentsState.token !== token) return;
      if (!res || !res.comments || !res.comments.length) {
        commentsState.noMatchReason = '<div class="comments-empty">暂无评论<br>（汽水音乐 / 网易云音乐 的评论区会显示在这里）</div>';
        renderCommentsView();
        return;
      }
      commentsState.sources = [{ key: res.source || 'qishui', label: res.sourceName || '原平台', cand: res.candidate || null, res: res, loading: false, loadingMore: false, error: false }];
      commentsState.autoPick = false;
      renderCommentsView();
      return;
    }
    renderCommentsView();
    await loadCommentsAllSources(track, token);
  }

  // —— 分享 ——
  function trackShareLink(track) {
    if (!track) return '';
    const cands = (track.candidates || []).slice();
    const qs = cands.find((c) => c.source === 'qishui');
    if (qs) return 'https://music.douyin.com/qishui/share/track?track_id=' + encodeURIComponent(qs.sourceId);
    const ne = cands.find((c) => c.source === 'netease');
    if (ne) return 'https://music.163.com/song?id=' + encodeURIComponent((ne.meta && ne.meta.urlId) || ne.sourceId);
    const qq = cands.find((c) => c.source === 'qq');
    if (qq) return 'https://y.qq.com/n/ryqq/songDetail/' + encodeURIComponent(qq.sourceId);
    const kw = cands.find((c) => c.source === 'kuwo');
    if (kw) return 'https://www.kuwo.cn/play_detail/' + encodeURIComponent(String(kw.sourceId || '').replace(/^MUSIC_/, ''));
    const kg = cands.find((c) => c.source === 'kugou');
    if (kg) return 'https://www.kugou.com/song/#hash=' + encodeURIComponent(kg.sourceId);
    return '';
  }
  function trackShareText(track) {
    if (!track) return '';
    const link = trackShareLink(track);
    const name = '「' + (track.title || '未知歌曲') + (track.artist ? ' - ' + track.artist : '') + '」';
    return link ? (name + ' 我在随听音乐听到这首歌，分享给你：' + link) : (name + ' 我在随听音乐听到这首歌');
  }
  // V1.5.10：歌单分享改为「随听短链接」（形如 歌单｜我的喜欢 https://.../#p=xxxx）
  // 1) 把整张歌单（含全部 210 首的标题/歌手/音源候选/B站信息）打包上传到公共文本暂存，生成 9 位短码；
  // 2) 上传失败时回退为 gzip+base64 自包含链接（#pd=...），再失败回退为包含全部歌曲的完整文字；
  // 3) 对方粘贴链接或直接点开链接，App 直接还原每首歌（不再逐首搜索，也不会卡在 60 首上限）。
  const SUITING_SHARE_BASE = 'https://miaomiao6163.github.io/suiting-music/';
  function shareCandidateSlim(c, t) {
    if (!c || !c.source) return null;
    const srcMeta = c.meta || {};
    const meta = {};
    ['trackId', 'urlId', 'mid', 'bvid', 'cid', 'page', 'part', 'picId', 'lyricId', 'qsStyles', 'reason', 'seedArtist', 'vid', 'videoId'].forEach((k) => {
      if (srcMeta[k] !== undefined && srcMeta[k] !== '' && srcMeta[k] !== null) meta[k] = srcMeta[k];
    });
    let sid = String(c.sourceId || meta.trackId || meta.urlId || meta.mid || (meta.bvid ? (meta.bvid + ':' + meta.cid) : '') || '');
    if (!sid) return null;
    return {
      source: c.source, sourceId: sid,
      title: c.title || t.title || '', artist: c.artist || t.artist || '',
      album: c.album || '', coverUrl: c.coverUrl || '', duration: Number(c.duration) || 0,
      qualityTag: c.qualityTag || '', preview: false, meta: meta
    };
  }
  function shareTrackSlim(t) {
    if (!t || t.isLocal) return null;
    const cands = (t.candidates || []).map((c) => shareCandidateSlim(c, t)).filter(Boolean);
    let bili = null;
    if (t.bili && t.bili.bvid && t.bili.cid) {
      bili = {
        bvid: t.bili.bvid, cid: t.bili.cid, page: Number(t.bili.page) || 1, part: t.bili.part || '',
        title: t.bili.title || t.title || '', artist: t.bili.artist || t.artist || '',
        coverUrl: t.bili.coverUrl || t.coverUrl || '', duration: Number(t.bili.duration) || Number(t.duration) || 0,
        qualityTag: t.bili.qualityTag || 'B站音频', videoTitle: t.bili.videoTitle || '', owner: t.bili.owner || ''
      };
    }
    if (!cands.length && !bili && !t.isVideo) return null;
    const item = {
      id: t.id, title: t.title || '', artist: t.artist || '', album: t.subtitle || '',
      coverUrl: t.coverUrl || '', duration: Number(t.duration) || 0,
      source: t.source || (cands[0] && cands[0].source) || '', sourceName: t.sourceName || '',
      qualityTag: t.qualityTag || '', preview: false, candidates: cands
    };
    if (bili) item.bili = bili;
    if (t.isVideo) { item.isVideo = true; item.videoUrl = t.videoUrl || ''; }
    return item;
  }
  function buildPlaylistSharePayload(name, tracks) {
    const items = [];
    (tracks || []).forEach((t) => { const x = shareTrackSlim(t); if (x) items.push(x); });
    return { v: 1, kind: 'suiting-playlist', name: String(name || '分享歌单'), at: Date.now(), tracks: items };
  }
  function buildFullPlaylistShareText(name, tracks) {
    const list = (tracks || []).map((t, i) => (i + 1) + '. ' + (t.title || '未知歌曲') + (t.artist ? ' - ' + t.artist : ''));
    return '我在随听音乐分享歌单「' + name + '」（' + (tracks || []).length + ' 首）：\n' + (list.join('\n') || '（空歌单）') +
      '\n—— 复制这段文字，在随听音乐「我的 → 导入」里粘贴，就能把整个歌单导入收听';
  }
  function gzipToB64Url(str) {
    if (typeof CompressionStream === 'undefined' || typeof Response === 'undefined') return Promise.resolve('');
    try {
      const cs = new CompressionStream('gzip');
      const w = cs.writable.getWriter();
      w.write(new TextEncoder().encode(str)); w.close();
      return new Response(cs.readable).arrayBuffer().then((buf) => {
        const b = new Uint8Array(buf); let bin = '';
        for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
      }).catch(() => '');
    } catch (_) { return Promise.resolve(''); }
  }
  function gunzipFromB64Url(b64) {
    if (typeof DecompressionStream === 'undefined' || typeof Response === 'undefined') return Promise.reject(new Error('当前系统版本不支持压缩分享链接，请升级系统或粘贴完整文字'));
    try {
      let s = String(b64 || '').replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      const bin = atob(s); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const ds = new DecompressionStream('gzip');
      const w = ds.writable.getWriter(); w.write(bytes); w.close();
      return new Response(ds.readable).text().then((txt) => JSON.parse(txt));
    } catch (_) { return Promise.reject(new Error('压缩分享链接内容损坏，请让好友重新分享')); }
  }
  async function uploadPlaylistSharePayload(payload) {
    const json = JSON.stringify(payload);
    // 首选 dpaste：允许跨域、保留 365 天，返回 9 位短码
    try {
      if (typeof fetch === 'function') {
        const body = new URLSearchParams();
        body.set('content', json); body.set('syntax', 'json'); body.set('expiry_days', '365');
        const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 9000) : 0;
        let r = null;
        try {
          r = await fetch('https://dpaste.com/api/v2/', {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(), signal: ctrl ? ctrl.signal : undefined
          });
        } finally { if (timer) clearTimeout(timer); }
        if (r && r.ok) {
          const t = (await r.text()).trim();
          const m = t.match(/https?:\/\/dpaste\.com\/([A-Za-z0-9]{4,})/);
          if (m) return { link: SUITING_SHARE_BASE + '#p=' + m[1], kind: 'short', id: m[1] };
        }
      }
    } catch (_) {}
    // 备用：自包含 gzip+base64 链接（不依赖第三方，链接较长但能直接还原整张歌单）
    try {
      const b64 = await gzipToB64Url(json);
      if (b64 && b64.length <= 16000) return { link: SUITING_SHARE_BASE + '#pd=' + b64, kind: 'inline' };
    } catch (_) {}
    return null;
  }
  async function fetchSharedPlaylistPayloadById(id) {
    const clean = String(id || '').replace(/[^A-Za-z0-9]/g, '');
    if (!clean) throw new Error('分享链接不完整');
    const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 12000) : 0;
    let r = null;
    try {
      r = await fetch('https://dpaste.com/' + clean + '.txt', { method: 'GET', cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
    } catch (_) { throw new Error('分享短链接读取失败，请检查网络后重试'); }
    finally { if (timer) clearTimeout(timer); }
    if (!r || !r.ok) throw new Error('分享短链接已失效（' + ((r && r.status) || '网络错误') + '），请让好友重新分享');
    const txt = await r.text();
    let j = null;
    try { j = JSON.parse(txt); } catch (_) {}
    if (!j || typeof j !== 'object' || !Array.isArray(j.tracks)) throw new Error('这个链接不是有效的随听歌单分享链接');
    return j;
  }
  function shareTrackFromItem(it) {
    if (!it || !it.title) return null;
    const title = String(it.title || '未知歌曲');
    const artist = String(it.artist || '未知歌手');
    const cands = [];
    (it.candidates || []).forEach((c) => {
      if (!c || !c.source) return;
      const meta = {};
      ['trackId', 'urlId', 'mid', 'bvid', 'cid', 'page', 'part', 'picId', 'lyricId', 'qsStyles', 'reason', 'seedArtist', 'vid', 'videoId'].forEach((k) => {
        if (c.meta && c.meta[k] !== undefined && c.meta[k] !== '' && c.meta[k] !== null) meta[k] = c.meta[k];
      });
      const sid = String(c.sourceId || meta.trackId || meta.urlId || meta.mid || (meta.bvid ? (meta.bvid + ':' + meta.cid) : '') || '');
      if (!sid) return;
      cands.push({
        source: c.source, sourceId: sid, title: c.title || title, artist: c.artist || artist,
        album: c.album || it.album || '', coverUrl: c.coverUrl || it.coverUrl || '',
        duration: Number(c.duration) || Number(it.duration) || 0, audioUrl: '',
        qualityTag: c.qualityTag || it.qualityTag || '高音质', preview: false, meta: meta
      });
    });
    let bili = null;
    if (it.bili && it.bili.bvid && it.bili.cid) {
      bili = Object.assign({}, it.bili);
      if (!bili.title) bili.title = title;
      if (!bili.artist) bili.artist = artist;
      if (!bili.coverUrl) bili.coverUrl = it.coverUrl || '';
      if (!Number(bili.duration)) bili.duration = Number(it.duration) || 0;
      bili.url = ''; bili.urls = []; bili.urlAt = 0;
    }
    if (bili && !cands.some((c) => c.source === 'bilibili')) {
      cands.unshift({
        source: 'bilibili', sourceId: bili.bvid + ':' + String(bili.cid), title, artist,
        album: '哔哩哔哩 · ' + bili.bvid, coverUrl: it.coverUrl || bili.coverUrl || '',
        duration: Number(it.duration) || Number(bili.duration) || 0, audioUrl: '',
        qualityTag: bili.qualityTag || 'B站音频', preview: false,
        meta: { bvid: bili.bvid, cid: bili.cid, page: Number(bili.page) || 1, part: bili.part || '' }
      });
    }
    const src = it.source || (cands[0] && cands[0].source) || (bili ? 'bilibili' : 'qishui');
    let id = String(it.id || '');
    if (!id) {
      if (bili) id = 'bili:' + bili.bvid + ':' + String(bili.cid || '');
      else id = S.trackId(title, artist, it.album || '');
    }
    return {
      id: id, title: title, artist: artist, subtitle: it.album || '',
      coverUrl: it.coverUrl || (cands[0] && cands[0].coverUrl) || '', duration: Number(it.duration) || 0,
      source: src, sourceName: it.sourceName || S.SOURCE_LABELS[src] || src, isRemote: true,
      candidates: cands, activeCandidateIndex: 0, audioUrl: '', qualityTag: '', preview: false,
      isVideo: !!it.isVideo, videoUrl: it.videoUrl || '', bili: bili
    };
  }
  function tracksFromSharePayload(payload) {
    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.tracks)) throw new Error('分享歌单内容格式不正确');
    const out = []; const seen = new Set();
    payload.tracks.forEach((it) => {
      const t = shareTrackFromItem(it);
      if (!t || !t.id || seen.has(t.id)) return;
      if (!(t.candidates && t.candidates.length) && !t.isVideo) return;
      seen.add(t.id); out.push(t);
    });
    return out;
  }
  function playlistShareTracks(st) {
    return { name: pdNameOf(st), tracks: pdGetIds(st).map(getTrack).filter(Boolean) };
  }
  function getShareInfo() {
    if (state._shareKind === 'playlist' && state._sharePlaylist) {
      const st = state._sharePlaylist;
      const name = pdNameOf(st);
      const tracks = pdGetIds(st).map(getTrack).filter(Boolean);
      const cache = state._sharePlaylistCache || null;
      if (cache && cache.url) {
        const text = '歌单｜' + name + ' ' + cache.url;
        return {
          kind: 'playlist', title: '歌单「' + name + '」', link: cache.url, text: text,
          preview: '共 ' + tracks.length + ' 首 · ' + cache.url
        };
      }
      if (cache && cache.fallbackText) {
        return {
          kind: 'playlist', title: '歌单「' + name + '」', link: '', text: cache.fallbackText,
          preview: '共 ' + tracks.length + ' 首 · 短链接生成失败，已改为完整文字分享（包含全部 ' + tracks.length + ' 首，不再截断）'
        };
      }
      return {
        kind: 'playlist', title: '歌单「' + name + '」', link: '', text: '',
        preview: '共 ' + tracks.length + ' 首 · 正在生成随听短链接…'
      };
    }
    const track = getTrack(state._shareTrackId || state.currentTrackId);
    if (!track) return null;
    const link = trackShareLink(track);
    return {
      kind: 'track', title: track.title || '随听音乐', link: link, text: trackShareText(track),
      preview: link ? ('链接：' + link) : '这首本地音乐没有在线链接，可直接分享文字给好友'
    };
  }
  function refreshSharePreview() {
    if (!el.share_link_preview) return;
    const info = getShareInfo();
    el.share_link_preview.textContent = info ? info.preview : '';
  }
  async function preparePlaylistShare(st, seq) {
    const name = pdNameOf(st);
    const tracks = pdGetIds(st).map(getTrack).filter(Boolean);
    const payload = buildPlaylistSharePayload(name, tracks);
    const cache = { loading: true, url: '', fallbackText: '', kind: '', shareable: payload.tracks.length, total: tracks.length };
    state._sharePlaylistCache = cache;
    refreshSharePreview();
    if (!payload.tracks.length) {
      if (state._sharePrepSeq === seq) {
        cache.loading = false; cache.fallbackText = buildFullPlaylistShareText(name, tracks); cache.kind = 'text';
        refreshSharePreview();
      }
      return;
    }
    let up = null;
    try { up = await uploadPlaylistSharePayload(payload); } catch (_) { up = null; }
    if (state._sharePrepSeq !== seq) return;
    cache.loading = false;
    if (up && up.link) { cache.url = up.link; cache.kind = up.kind || 'short'; }
    else { cache.fallbackText = buildFullPlaylistShareText(name, tracks); cache.kind = 'text'; }
    // 本地跳过不可分享的本地音乐时给出提示（远程/B站曲目全部包含）
    if (payload.tracks.length < tracks.length) cache.skippedLocal = tracks.length - payload.tracks.length;
    refreshSharePreview();
  }
  async function ensurePlaylistShareReady() {
    if (state._shareKind !== 'playlist' || !state._sharePlaylist) return;
    const cache = state._sharePlaylistCache;
    if (cache && !cache.loading && (cache.url || cache.fallbackText)) return;
    if (state._sharePrepPromise) { try { await state._sharePrepPromise; } catch (_) {} }
    const c2 = state._sharePlaylistCache;
    if (c2 && !c2.loading && (c2.url || c2.fallbackText)) return;
    const seq = (state._sharePrepSeq = (state._sharePrepSeq || 0) + 1);
    state._sharePrepPromise = preparePlaylistShare(state._sharePlaylist, seq).catch(() => {
      if (state._sharePrepSeq === seq) {
        const st = state._sharePlaylist; if (!st) return;
        const tracks = pdGetIds(st).map(getTrack).filter(Boolean);
        state._sharePlaylistCache = { loading: false, url: '', fallbackText: buildFullPlaylistShareText(pdNameOf(st), tracks), kind: 'text' };
        refreshSharePreview();
      }
    });
    try { await state._sharePrepPromise; } catch (_) {}
  }
  function openShareSheet() {
    const track = getTrack(state.currentTrackId);
    if (!track) { toast('还没有歌曲可以分享'); return; }
    state._shareKind = 'track';
    state._shareTrackId = track.id;
    state._sharePlaylist = null;
    state._sharePlaylistCache = null;
    state._sharePrepPromise = null;
    state._sharePrepSeq = (state._sharePrepSeq || 0) + 1;
    if (el.share_title) el.share_title.textContent = '分享给';
    refreshSharePreview();
    openModal('modal-share');
  }
  function openPlaylistShareSheet() {
    const st = state.pdState;
    if (!st) return;
    const tracks = pdGetIds(st).map(getTrack).filter(Boolean);
    if (!tracks.length) { toast('歌单还是空的，先添加歌曲再分享'); return; }
    state._shareKind = 'playlist';
    state._sharePlaylist = { type: st.type, id: st.id || null };
    const seq = (state._sharePrepSeq = (state._sharePrepSeq || 0) + 1);
    state._sharePlaylistCache = { loading: true, url: '', fallbackText: '', kind: '' };
    state._sharePrepPromise = preparePlaylistShare(state._sharePlaylist, seq).catch(() => {});
    if (el.share_title) el.share_title.textContent = '分享歌单给';
    refreshSharePreview();
    openModal('modal-share');
  }
  async function copyToClipboard(text) {
    // V1.0.8：App 内优先走原生剪贴板（WebView 里 navigator.clipboard 常被拦），失败再回退
    try {
      if (window.AndroidNative && window.AndroidNative.copyText) { window.AndroidNative.copyText(text); return true; }
    } catch (_) {}
    try {
      if (window.SuiTingPlatform && SuiTingPlatform.copyText) { const ok = await SuiTingPlatform.copyText(text); if (ok) return true; }
    } catch (_) {}
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
    } catch (_) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
      return true;
    } catch (_) { return false; }
  }
  async function doShareCopy() {
    if (state._shareKind === 'playlist') {
      const c0 = state._sharePlaylistCache;
      if (!c0 || c0.loading) toast('正在生成歌单短链接…');
      await ensurePlaylistShareReady();
    }
    const info = getShareInfo();
    if (!info || !info.text) { toast('分享内容还在生成，请稍后再点一次'); return; }
    const ok = await copyToClipboard(info.text);
    closeModal('modal-share');
    if (info.kind === 'playlist') toast(ok ? (info.link ? '已复制歌单短链接，发给朋友打开或粘贴到「我的 → 导入」即可' : '已复制完整歌单内容，发给朋友就能导入收听') : '复制失败，请长按复制');
    else toast(ok ? '已复制链接，发给朋友就能听' : '复制失败，请长按复制');
  }
  async function doShareTo(pkg, appName) {
    if (state._shareKind === 'playlist') await ensurePlaylistShareReady();
    const info = getShareInfo();
    if (!info || !info.text) { toast('分享内容还在生成，请稍后再点一次'); return; }
    const text = info.text;
    const title = info.title || '随听音乐';
    const copyFallback = () => copyToClipboard(text).then((ok) => toast(ok ? ('已复制分享内容，打开' + appName + '粘贴给好友就能看') : '复制失败，请长按复制'));
    // 1) Android 原生：直达对应 App
    let ok = false;
    try {
      if (window.AndroidNative && window.AndroidNative.shareTo) ok = window.AndroidNative.shareTo(pkg, text) !== false;
    } catch (_) { ok = false; }
    if (ok) { closeModal('modal-share'); return; }
    let ok2 = false;
    try { if (window.AndroidNative && window.AndroidNative.shareText) ok2 = window.AndroidNative.shareText(text) !== false; } catch (_) {}
    if (ok2) { toast('未检测到' + appName + '，已为你打开系统分享'); closeModal('modal-share'); return; }
    // 2) 网页 / iOS：系统分享面板（iOS Safari 里就是 微信 / QQ / 朋友圈 等），不支持时复制文案
    closeModal('modal-share');
    if (navigator.share) {
      try {
        navigator.share({ title: title, text: text }).catch(() => copyFallback());
        return;
      } catch (_) {}
    }
    copyFallback();
  }
  // V1.0.8：分享面板（复制链接 / 微信好友 / 微信朋友圈 / QQ好友 / QQ空间 / 新浪微博）

  // —— 设置（我的右上角齿轮）：App 全局背景图（覆盖 随听 / 搜索 / 我的 / 播放页 / 歌单页 整个 App）——
  // V1.1.4：内置 4 款背景：绯红（默认）/ 初音未来 / 星空 / 系统默认；也支持从相册自定义（dataURL）
  // 优先使用 WebP 高清图（1080×1920），旧浏览器回退 JPEG；三张在启动时一起预编码解码，切换时直接出图不闪不糊
  const BG_PRESET_URLS = {
    red: { webp: 'bg/red.webp?v=137', jpg: 'bg/red.jpg?v=120' },
    miku: { webp: 'bg/miku.webp?v=137', jpg: 'bg/miku.jpg?v=120' },
    star: { webp: 'bg/star.webp?v=137', jpg: 'bg/star.jpg?v=120' }
  };
  const BG_PRESET_NAMES = { red: '绯红（默认）', miku: '初音未来', star: '星空', system: '系统默认' };
  let _bgWebpSupport = null;
  function supportsWebpBg() {
    if (_bgWebpSupport !== null) return _bgWebpSupport;
    try {
      const c = document.createElement('canvas');
      _bgWebpSupport = c.toDataURL('image/webp').indexOf('data:image/webp') === 0;
    } catch (_) { _bgWebpSupport = false; }
    return _bgWebpSupport;
  }
  function bgPresetAssetUrl(key) {
    const p = BG_PRESET_URLS[key];
    if (!p) return '';
    return supportsWebpBg() ? p.webp : p.jpg;
  }
  const _bgPresetImgs = {};
  const _bgPresetDecoded = {};
  function loadBgPresetImage(key) {
    if (_bgPresetImgs[key]) return _bgPresetImgs[key].p;
    const url = bgPresetAssetUrl(key);
    const img = new Image();
    img.decoding = 'async';
    const p = new Promise((resolve) => {
      let done = false;
      const finish = () => { if (done) return; done = true; _bgPresetDecoded[key] = true; resolve(img); };
      img.onload = () => { try { if (img.decode) img.decode().then(finish, finish); else finish(); } catch (_) { finish(); } };
      img.onerror = finish;
      img.src = url;
      if (img.complete && img.naturalWidth) finish();
    });
    _bgPresetImgs[key] = { img, p };
    return p;
  }
  let _bgAllReadyP = null;
  let _bgPreloadTimer = 0;
  // V1.1.9：除当前背景外的两张大图不在启动关键路径预加载，首屏显示后再空闲预热，避免抢占带宽拖慢启动
  function scheduleBgPresetPreload() {
    if (_bgPreloadTimer) return;
    _bgPreloadTimer = setTimeout(() => {
      const cur = bgCurrentValue();
      ['red', 'miku', 'star'].forEach((k) => {
        if (cur === 'preset:' + k || _bgPresetImgs[k]) return;
        try { loadBgPresetImage(k); } catch (_) {}
      });
    }, 1800);
  }
  function preloadAllBgPresets() {
    if (!_bgAllReadyP) {
      const list = ['red', 'miku', 'star'].map((k) => loadBgPresetImage(k));
      _bgAllReadyP = Promise.all(list).then(() => true);
    }
    return _bgAllReadyP;
  }
  function normalizeBgSetting(v) {
    const s0 = String(v == null ? '' : v);
    if (s0 === 'preset:system') return 'preset:system';
    const m = s0.match(/^preset:(red|miku|star)$/);
    if (m) return s0;
    if (/^(data:image\/|blob:|https?:\/\/)/i.test(s0)) return s0;
    // 旧版默认（空字符串）与首次启动：统一使用绯红默认背景
    return 'preset:red';
  }
  function bgCurrentValue() {
    return normalizeBgSetting(state.settings && state.settings.likesBg);
  }
  function bgDisplayText(val) {
    const v = normalizeBgSetting(val);
    const m = v.match(/^preset:(red|miku|star|system)$/);
    if (m) return '当前：' + BG_PRESET_NAMES[m[1]] + (m[1] === 'system' ? '' : '（覆盖整个 App，高清无水印）');
    return '当前：相册自定义背景（覆盖整个 App）';
  }
  function updateBgPresetUI() {
    if (!el.settings_bg_presets) return;
    const cur = bgCurrentValue();
    let key = 'custom';
    const m = cur.match(/^preset:(red|miku|star|system)$/);
    if (m) key = m[1];
    try {
      el.settings_bg_presets.querySelectorAll('[data-bg-preset]').forEach((b) => {
        b.classList.toggle('active', b.dataset.bgPreset === key);
      });
    } catch (_) {}
  }
  function applyLikesBg() {
    const raw = bgCurrentValue();
    if (state.settings) state.settings.likesBg = raw;
    const m = raw.match(/^preset:(red|miku|star|system)$/);
    const key = m ? m[1] : 'custom';
    const url = m ? bgPresetAssetUrl(key) : raw;
    try {
      const rootEl = document.documentElement;
      if (url) {
        rootEl.style.setProperty('--app-bg-img', 'url("' + String(url).replace(/"/g, '%22') + '")');
        document.body.classList.add('has-app-bg');
      } else {
        rootEl.style.removeProperty('--app-bg-img');
        document.body.classList.remove('has-app-bg');
      }
      document.body.dataset.bgPreset = key;
    } catch (_) {}
    updateBgPresetUI();
    if (el.settings_bg_note) el.settings_bg_note.textContent = bgDisplayText(raw);
    // 旧版只给「我的喜欢」卡片铺图；V1.0.7 起改为整页背景，卡片不再单独铺图（保留半透明质感）
    const card = el.mine_likes;
    if (card) { card.classList.remove('has-bg'); card.style.backgroundImage = ''; }
  }
  function setBgPreset(key) {
    if (!['red', 'miku', 'star', 'system'].includes(key)) return;
    state.settings.likesBg = 'preset:' + key;
    schedulePersist();
    // V1.1.4：目标背景解码完成后才整张替换，避免出现半张/模糊/黑块；已预解码则瞬间直接切换
    if (key === 'system' || _bgPresetDecoded[key]) {
      applyLikesBg();
    } else {
      updateBgPresetUI();
      if (el.settings_bg_note) el.settings_bg_note.textContent = bgDisplayText(state.settings.likesBg);
      loadBgPresetImage(key).then(() => {
        if (bgCurrentValue() === 'preset:' + key) applyLikesBg();
      });
    }
    toast(key === 'system' ? '已切换为系统默认背景' : ('已切换背景：' + BG_PRESET_NAMES[key]));
  }
  function openSettingsModal() {
    try { scheduleBgPresetPreload(); } catch (_) {}
    if (el.settings_bg_note) el.settings_bg_note.textContent = bgDisplayText(bgCurrentValue());
    updateBgPresetUI();
    if (el.settings_version_sub) el.settings_version_sub.textContent = '当前版本 V' + APP_VERSION + ' · 应用内高速多线路下载更新（真实进度 + 速度显示 + 自动安装）';
    try { renderUpdateUI(); } catch (_) {}
    const opt = feedSourceOption(state.settings && state.settings.feedPlatform);
    if (el.settings_feed_source_sub) el.settings_feed_source_sub.textContent = feedSourceSubText(opt);
    try { window.SuiTingLyricStage && window.SuiTingLyricStage.refreshSettingsUI(); } catch (_) {}
    openModal('modal-settings');
  }
  function openFeedSourceModal() {
    if (!el.feed_source_options) return;
    const cur = feedSourceOption(state.settings && state.settings.feedPlatform).id;
    el.feed_source_options.innerHTML = FEED_SOURCE_OPTIONS.map((o) =>
      '<button type="button" class="sheet-option' + (o.id === cur ? ' active' : '') + '" data-feed-source="' + o.id + '">' +
      '<span>' + esc(o.name) + '<span class="opt-sub">' + esc(o.desc) + '</span></span>' +
      '<span class="opt-check">' + (o.id === cur ? '✓' : '') + '</span></button>'
    ).join('');
    openModal('modal-feed-source');
  }
  function setFeedPlatform(id) {
    const opt = feedSourceOption(id);
    if ((state.settings.feedPlatform || 'qishui') === opt.id) { closeModal('modal-feed-source'); return; }
    state.settings.feedPlatform = opt.id;
    // V1.5.10：平台比例对所有随听分类生效（默认 / 熟悉 / 新鲜 / 打游戏 / 动感健身 / 日语），切换后全部重建；视频分类固定汽水视频不动
    FEED_MODE_KEYS.forEach((m) => {
      if (m === 'video') return;
      state.feedPools[m] = [];
      state.feedIndex[m] = 0;
      state.feedPoolAt[m] = 0;
      state.feedUsedKws[m] = [];
      if (state._feedNoMoreAt) delete state._feedNoMoreAt[m];
    });
    schedulePersist();
    if (el.settings_feed_source_sub) el.settings_feed_source_sub.textContent = feedSourceSubText(opt);
    closeModal('modal-feed-source');
    toast('已切换为「' + opt.name + '」· 全部分类优先使用该平台音源');
    if (state.feedMode === 'video') return;
    if (state.view === 'feed') { renderFeed(); loadFeedBatch(state.feedMode, { refresh: true, autoplay: true }); }
  }
  function onLikesBgPicked(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxW = 1080;
          const sc = Math.min(1, maxW / (img.width || maxW));
          const w = Math.max(1, Math.round((img.width || maxW) * sc));
          const h = Math.max(1, Math.round((img.height || maxW) * sc));
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          const ctx = cv.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = cv.toDataURL('image/jpeg', 0.82);
          state.settings.likesBg = dataUrl;
          applyLikesBg();
          schedulePersist();
          if (el.settings_bg_note) el.settings_bg_note.textContent = '当前：相册自定义背景（覆盖整个 App）';
          toast('已更换 App 背景图');
        } catch (_) { toast('图片处理失败，换一张试试'); }
      };
      img.onerror = () => toast('图片加载失败，换一张试试');
      img.src = String(reader.result || '');
    };
    reader.onerror = () => toast('读取图片失败');
    reader.readAsDataURL(file);
  }
  function resetLikesBg() {
    state.settings.likesBg = 'preset:red';
    applyLikesBg();
    schedulePersist();
    toast('已恢复默认背景（绯红）');
  }

  // =========================================================================
  // V1.0.9：设置 → 检查新版本（对接 GitHub 仓库 miaomiao6163/suiting-music 的最新 Release）
  // =========================================================================
  let _latestRelease = null;
  let _updateChecking = false;
  function parseVerParts(v) {
    const m = String(v || '').match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
    if (!m) return [0, 0, 0];
    return [Number(m[1]) || 0, Number(m[2]) || 0, Number(m[3]) || 0];
  }
  function cmpVer(a, b) {
    const x = parseVerParts(a), y = parseVerParts(b);
    for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1; }
    return 0;
  }
  async function fetchLatestRelease() {
    const P = window.SuiTingPlatform || {};
    // 网页版只看 web 版本线（latest.json 里的 web_tag_name），不把仅安卓的新版本推给网页版
    if (P.isWeb) {
      try {
        const fj = await httpJSON(UPDATE_FEED_URL, { cache: 'no-store' }, 10000);
        if (fj && fj.tag_name) {
          if (fj.web_tag_name) {
            return Object.assign({}, fj, {
              tag_name: fj.web_tag_name,
              html_url: fj.web_html_url || ('https://github.com/' + UPDATE_REPO + '/releases/tag/' + encodeURIComponent(fj.web_tag_name)),
              assets: []
            });
          }
          return fj;
        }
      } catch (_) {}
      return null;
    }
    // 优先读 Pages 上的 latest.json：新版本上传百度网盘后，维护者在这里同步 tag 与 download_url，
    // 客户端检测到新版本后直接用百度网盘链接下载；GitHub API 仅作兜底，避免又把用户带去 GitHub 下载
    try {
      const fj = await httpJSON(UPDATE_FEED_URL, { cache: 'no-store' }, 10000);
      if (fj && fj.tag_name) return fj;
    } catch (_) {}
    try {
      const j = await httpJSON(UPDATE_API_URL, { headers: { 'Accept': 'application/vnd.github+json' } }, 12000);
      if (j && j.tag_name) return j;
    } catch (_) {}
    // 兜底 2：直接读 releases/latest 的跳转地址（不依赖 GitHub API 限额）
    try {
      const res = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 12000);
        fetch(UPDATE_PAGE_URL, { headers: { 'Accept': 'text/html' }, cache: 'no-store' }).then((r) => { clearTimeout(timer); resolve(r); }).catch((e) => { clearTimeout(timer); reject(e); });
      });
      let finalUrl = '';
      try { finalUrl = res.url || ''; } catch (_) {}
      try { const h = res.headers && res.headers.get('x-st-final-url'); if (h) finalUrl = h; } catch (_) {}
      const m = String(finalUrl).match(/\/releases\/tag\/(v?[0-9][0-9A-Za-z._-]*)/);
      if (m) return { tag_name: m[1], html_url: finalUrl, body: '', assets: [] };
    } catch (_) {}
    return null;
  }
  // V1.5.2：应用内高速下载（原生 8 线程分段 + 多线路实测选速 + 实时进度/速度 + 悬浮条 + 设置·我的下载）
  const UPDATE_META_KEY = 'suiting-update-dl-meta';
  let _updatePollTimer = 0;
  let _updateDl = { active: false, complete: false, ready: false, failed: false, lastBytes: 0, lastAt: 0, speed: 0, mirrors: 0, engine: '', startedAt: 0, apkName: '', tag: '', url: '', downloaded: 0, total: 0, pct: 0, status: 0, installRequested: false, installError: '', error: '', mirrorList: [], mirrorIndex: 0, attemptAt: 0, lastProgressAt: 0, browserFallbackOpened: false, probing: false };
  function stopUpdatePolling() {
    if (_updatePollTimer) { clearInterval(_updatePollTimer); _updatePollTimer = 0; }
  }
  function fmtUpdateMB(bytes) {
    const mb = (Number(bytes) || 0) / 1048576;
    return mb >= 10 ? mb.toFixed(0) : mb.toFixed(1);
  }
  function fmtUpdateSpeed(bps) {
    bps = Number(bps) || 0;
    if (bps >= 1048576) return (bps / 1048576).toFixed(1) + ' MB/s';
    if (bps >= 1024) return Math.round(bps / 1024) + ' KB/s';
    return Math.round(bps) + ' B/s';
  }
  function loadUpdateMeta() {
    try { const o = JSON.parse(localStorage.getItem(UPDATE_META_KEY) || '{}'); return (o && typeof o === 'object' && o.tag) ? o : null; } catch (_) { return null; }
  }
  function saveUpdateMeta(meta) {
    try {
      localStorage.setItem(UPDATE_META_KEY, JSON.stringify(meta));
      localStorage.setItem('suiting-update-dl-tag', String(meta.tag || ''));
    } catch (_) {}
  }
  function clearUpdateMeta() {
    try { localStorage.removeItem(UPDATE_META_KEY); localStorage.removeItem('suiting-update-dl-tag'); } catch (_) {}
  }
  function parseUpdateNativeState(raw) {
    try {
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return (o && typeof o === 'object') ? o : null;
    } catch (_) { return null; }
  }
  function getUpdateNativeState() {
    try {
      if (!window.AndroidNative) return null;
      // V1.5.18：高速下载启动失败自动切到系统下载后，改读系统下载状态，避免被旧的高速失败状态卡住
      if (_updateDl && _updateDl._fastFallback && _updateDl.engine === 'legacy'
          && typeof window.AndroidNative.getLegacyUpdateDownloadState === 'function') {
        return parseUpdateNativeState(window.AndroidNative.getLegacyUpdateDownloadState());
      }
      if (typeof window.AndroidNative.getUpdateDownloadState !== 'function') return null;
      return parseUpdateNativeState(window.AndroidNative.getUpdateDownloadState());
    } catch (_) { return null; }
  }
  // V1.5.14：安装器结果可感知 + 失败原因持久展示 + 不再静默吞异常
  function describeInstallError(res) {
    const r = String(res || '');
    if (r.indexOf('need_permission') >= 0) return '请在系统设置中允许「随听音乐」安装未知应用，返回后再点「打开安装包」';
    if (r.indexOf('missing') >= 0) return '安装包文件已不存在，请重新下载';
    if (r.indexOf('bad_apk') >= 0) return '安装包校验失败，请重新下载';
    if (r.indexOf('bridge_') >= 0 || r.indexOf('fatal_') >= 0 || r.indexOf('all_') >= 0 || r.indexOf('ses_') >= 0) return '应用内安装器调用失败';
    if (r.indexOf('start_') >= 0) return '系统安装器未能启动';
    if (r.indexOf('uri') >= 0) return '安装包路径授权失败，请重新下载';
    if (r.indexOf('no_context') >= 0) return '应用上下文异常，请重试';
    if (r.indexOf('perm_') >= 0) return '安装权限检查失败';
    return '调起系统安装器失败，请再点一次「打开安装包」或点「浏览器下载」';
  }
  function requestNativeInstall(manual) {
    if (!window.AndroidNative) return false;
    let res = '';
    let bridgeErr = '';
    try {
      if (typeof window.AndroidNative.installUpdateWithResult === 'function') {
        res = String(window.AndroidNative.installUpdateWithResult() || '');
      } else if (typeof window.AndroidNative.installUpdate === 'function') {
        window.AndroidNative.installUpdate();
        res = 'ok';
      } else return false;
    } catch (e) {
      bridgeErr = '调起安装器异常：' + ((e && e.message) ? e.message : '未知错误');
    }
    if (bridgeErr) {
      _updateDl.installRequested = false;
      _updateDl.installError = bridgeErr;
      renderUpdateUI();
      if (manual) {
        toast('应用内安装器异常，正在改用浏览器下载');
        try { setTimeout(() => { openUpdateInBrowser(true); }, 300); } catch (_) {}
      }
      return false;
    }
    if (res === 'ok') { _updateDl.installRequested = true; _updateDl.installError = ''; renderUpdateUI(); return true; }
    _updateDl.installRequested = false;
    if (res.indexOf('missing') >= 0) {
      _updateDl.ready = false; _updateDl.complete = false; _updateDl.failed = true;
      _updateDl.active = false; _updateDl.speed = 0; _updateDl.installError = ''; _updateDl.error = '安装包文件已不存在，请重新下载';
      renderUpdateUI();
      toast('安装包文件已不存在，请重新下载');
      return false;
    }
    const msg = describeInstallError(res);
    const detail = res ? (msg + '（' + res + '）') : msg;
    _updateDl.installError = detail;
    renderUpdateUI();
    const hardFail = /(bridge_|fatal_|all_|start_|ses_|uri_)/.test(res);
    if (res.indexOf('need_permission') >= 0 || manual) toast(detail);
    if (manual && hardFail) {
      // V1.5.16：原生安装器仍不可用时，自动改走系统浏览器下载，避免只报错不动作
      try { setTimeout(() => { openUpdateInBrowser(true); }, 400); } catch (_) {}
    }
    return false;
  }
  function renderUpdateUI() {
    const d = _updateDl;
    const hasTask = !!(d.tag || d.active || d.ready || d.failed);
    const pct = Math.max(0, Math.min(100, Number(d.pct) || 0));
    const sizeTxt = d.total > 0 ? (fmtUpdateMB(d.downloaded) + ' / ' + fmtUpdateMB(d.total) + ' MB') : (d.downloaded > 0 ? (fmtUpdateMB(d.downloaded) + ' MB') : '');
    const speedTxt = d.active && d.speed > 0 ? fmtUpdateSpeed(d.speed) : '';
    const mList = Array.isArray(d.mirrorList) ? d.mirrorList : [];
    const lineTxt = d.active && d.mirrors > 0
      ? (d.engine === 'legacy' && mList.length > 1
        ? ('线路 ' + (Math.min(Number(d.mirrorIndex) || 0, mList.length - 1) + 1) + '/' + mList.length)
        : (d.mirrors + ' 线路加速'))
      : '';
    const subText = d.active
      ? (d.probing ? '正在测速选择最快下载线路…' : ([sizeTxt ? ('已下载 ' + sizeTxt) : '', speedTxt, lineTxt].filter(Boolean).join(' · ') || '正在连接最快下载线路…'))
      : (d.ready ? (d.installError || '安装包已下载完成，点击即可安装') : (d.failed ? (d.error || '请检查网络后重试') : ''));
    const titleText = d.ready ? '下载完成' : (d.failed ? '下载失败' : (d.probing ? '正在准备下载…' : ((d.status === 1 || d.status === 0) ? '正在启动下载…' : ('正在下载安装包 V' + (d.tag || '')))));
    const showProgress = hasTask && (d.active || d.ready || d.failed);
    const showTask = hasTask && showProgress;

    // 1) 更新弹窗进度区
    if (el.update_progress) el.update_progress.classList.toggle('hidden', !showProgress);
    if (el.update_progress_text) el.update_progress_text.textContent = titleText;
    if (el.update_progress_pct) el.update_progress_pct.textContent = pct + '%';
    if (el.update_progress_fill) el.update_progress_fill.style.width = pct + '%';
    if (el.update_progress_sub) el.update_progress_sub.textContent = subText;
    if (showProgress) {
      if (el.update_go) {
        if (d.ready) { el.update_go.textContent = '打开安装包'; el.update_go.disabled = false; }
        else if (d.active) { el.update_go.textContent = '下载中 ' + pct + '%'; el.update_go.disabled = true; }
        else { el.update_go.textContent = '重新下载'; el.update_go.disabled = false; }
      }
      if (el.update_later) el.update_later.textContent = d.active ? '放到后台下载' : '关闭';
      if (el.update_status) {
        el.update_status.className = 'update-status' + (d.ready ? ' ok' : (d.failed ? ' err' : ''));
        el.update_status.textContent = d.active
          ? (d.engine === 'fast'
            ? '多线路高速下载中；点「放到后台下载」可继续听歌，底部进度条和「设置 → 我的下载」都能看进度和速度，下载完成自动弹出安装。'
            : '应用内下载中，线路不通会自动切换备用线路；也可以点「浏览器下载」直接交给系统浏览器下载。')
          : (d.ready ? (d.installError ? ('安装未成功：' + d.installError + '；也可以点「浏览器下载」直接安装。') : '新版本已下载完成，覆盖安装即可，数据不丢。') : ('应用内下载失败：' + (d.error || '请检查网络后重试')));
      }
    }

    // 2) 设置 → 我的下载
    if (el.settings_download_sub) {
      if (d.active) el.settings_download_sub.textContent = '正在下载 V' + d.tag + ' · ' + pct + '%' + (speedTxt ? ' · ' + speedTxt : '');
      else if (d.ready) el.settings_download_sub.textContent = 'V' + d.tag + ' 安装包已下载，点击安装';
      else if (d.failed) el.settings_download_sub.textContent = 'V' + d.tag + ' 下载失败，点击重试';
      else el.settings_download_sub.textContent = '查看应用内更新下载进度';
    }
    if (el.dl_ver) el.dl_ver.textContent = hasTask ? ('随听音乐 V' + d.tag + ' · 应用内更新') : '应用内更新下载';
    if (el.dl_status) {
      el.dl_status.className = 'update-status' + (d.ready ? ' ok' : (d.failed ? ' err' : ''));
      el.dl_status.textContent = d.active
        ? ('高速下载进行中' + (d.mirrors > 0 ? (' · ' + d.mirrors + ' 条线路并行') : '') + '，可返回继续听歌，下载不会中断。')
        : (d.ready ? (d.installError ? ('安装未成功：' + d.installError + '，可点「浏览器下载」直接安装。') : '新版本已下载完成，点击「打开安装包」立即安装。') : (d.failed ? ('下载失败：' + (d.error || '请检查网络后重试')) : '暂无进行中的下载任务。'));
    }
    if (el.dl_progress) el.dl_progress.classList.toggle('hidden', !showProgress);
    if (el.dl_progress_text) el.dl_progress_text.textContent = titleText;
    if (el.dl_progress_pct) el.dl_progress_pct.textContent = pct + '%';
    if (el.dl_progress_fill) el.dl_progress_fill.style.width = pct + '%';
    if (el.dl_progress_sub) el.dl_progress_sub.textContent = subText;
    if (el.dl_action) {
      if (!showTask) { el.dl_action.classList.add('hidden'); }
      else {
        el.dl_action.classList.remove('hidden');
        if (d.ready) { el.dl_action.textContent = '打开安装包'; el.dl_action.disabled = false; }
        else if (d.active) { el.dl_action.textContent = '下载中 ' + pct + '%'; el.dl_action.disabled = true; }
        else { el.dl_action.textContent = '重新下载'; el.dl_action.disabled = false; }
      }
    }

    // 3) 后台下载悬浮进度条（任何页面都能看到，点击回到「我的下载」）
    if (el.dl_floating) {
      el.dl_floating.classList.toggle('hidden', !showTask);
      el.dl_floating.classList.toggle('ready', !!d.ready);
      el.dl_floating.classList.toggle('failed', !!d.failed && !d.active);
      if (showTask) {
        if (el.dl_floating_text) el.dl_floating_text.textContent = d.active ? (titleText.indexOf('V') >= 0 ? titleText : ('正在下载 V' + d.tag)) : (d.ready ? ('V' + d.tag + ' 下载完成') : ('V' + d.tag + ' 下载失败'));
        if (el.dl_floating_pct) el.dl_floating_pct.textContent = pct + '%';
        if (el.dl_floating_sub) el.dl_floating_sub.textContent = d.active ? (subText || '应用内下载中…') : (d.ready ? '点击打开安装包' : '点击查看并重试');
        if (el.dl_floating_fill) el.dl_floating_fill.style.width = pct + '%';
      }
    }
  }
  function resetUpdateUIIdle() {
    if (el.update_progress) el.update_progress.classList.add('hidden');
    if (el.update_progress_fill) el.update_progress_fill.style.width = '0%';
    if (el.update_progress_text) el.update_progress_text.textContent = '准备下载…';
    if (el.update_progress_pct) el.update_progress_pct.textContent = '0%';
    if (el.update_progress_sub) el.update_progress_sub.textContent = '';
  }
  function applyNativeState(st) {
    if (!st) return false;
    const status = Number(st.status || 0);
    const downloaded = Math.max(0, Number(st.downloaded || 0) || 0);
    const total = Number(st.total || 0) || 0;
    if (status === 0) {
      if (_updateDl.engine !== 'legacy' && _updateDl.active && Date.now() - _updateDl.startedAt > 12000) {
        if (_updateDl.engine === 'fast' && !_updateDl._fastFallback && fallbackFastToLegacy('启动超时')) return true;
        failUpdateDownload('启动超时，正在改用浏览器下载', true);
      }
      return true;
    }
    const wasActive = !!(_updateDl.active || status === 1 || status === 2);
    _updateDl.status = status;
    _updateDl.downloaded = downloaded;
    if (total > 0) _updateDl.total = total;
    _updateDl.mirrors = Math.max(0, Number(st.mirrors || 0) || 0);
    _updateDl.engine = String(st.engine || _updateDl.engine || '');
    _updateDl.error = String(st.error || '');
    const nativeSpeed = Math.max(0, Number(st.speed || 0) || 0);
    const now = Date.now();
    if (status === 2 && downloaded > 0) {
      if (nativeSpeed > 0) {
        _updateDl.speed = nativeSpeed;
        _updateDl.lastBytes = downloaded;
        _updateDl.lastAt = now;
      } else if (_updateDl.lastAt && downloaded !== _updateDl.lastBytes) {
        const dt = (now - _updateDl.lastAt) / 1000;
        if (dt > 0.15) {
          const inst = Math.max(0, (downloaded - _updateDl.lastBytes) / dt);
          if (inst > 0) _updateDl.speed = _updateDl.speed ? (_updateDl.speed * 0.5 + inst * 0.5) : inst;
          _updateDl.lastBytes = downloaded;
          _updateDl.lastAt = now;
        }
      } else if (!_updateDl.lastAt) {
        _updateDl.lastBytes = downloaded;
        _updateDl.lastAt = now;
      }
      _updateDl.lastProgressAt = now;
    } else if (status === 1) {
      _updateDl.speed = nativeSpeed || 0;
    } else if (status === 4) {
      _updateDl.speed = 0;
    }
    if (status === 8) {
      const justFinished = !!_updateDl.active;
      _updateDl.active = false; _updateDl.complete = true; _updateDl.ready = true; _updateDl.failed = false; _updateDl.pct = 100; _updateDl.installError = '';
      if (_updateDl.total > 0) _updateDl.downloaded = _updateDl.total;
      stopUpdatePolling();
      // 下载完成自动拉起安装器：legacy 由 ApkDownloadReceiver 完成后直接拉起，避免重复弹两次
      if (justFinished && !_updateDl.installRequested && _updateDl.engine !== 'legacy') {
        _updateDl.installRequested = true;
        setTimeout(() => {
          try {
            if (!requestNativeInstall(false)) _updateDl.installRequested = false;
          } catch (_) { _updateDl.installRequested = false; }
        }, 450);
      }
    } else if (status === 16) {
      if (_updateDl.engine === 'legacy' && _updateDl.active) {
        if (!_updateDl._switching) {
          _updateDl._switching = true;
          try { advanceLegacyMirror('当前线路不可用'); } finally { _updateDl._switching = false; }
        }
        return true;
      }
      // V1.5.18：高速下载 0 字节启动失败 → 自动切系统下载；系统下载也拉不起 → 自动转浏览器
      if (_updateDl.engine === 'fast' && _updateDl.active && downloaded === 0 && !_updateDl._fastFallback) {
        if (fallbackFastToLegacy(String(st.error || _updateDl.error || '启动下载失败'))) return true;
      }
      failUpdateDownload(String(st.error || _updateDl.error || '启动下载失败'), _updateDl.engine === 'fast' && downloaded === 0);
    } else if (status === 1 || status === 2 || status === 4) {
      _updateDl.active = true; _updateDl.complete = false; _updateDl.ready = false; _updateDl.failed = false;
      if (status === 1 && total === 0) _updateDl.pct = 0;
      else if (_updateDl.total > 0 && downloaded > 0) _updateDl.pct = Math.max(1, Math.min(status === 8 ? 100 : 99, Math.round(downloaded * 100 / _updateDl.total)));
      else if (_updateDl.total > 0 && downloaded >= _updateDl.total) _updateDl.pct = 100;
      else _updateDl.pct = _updateDl.pct || 0;
    }
    renderUpdateUI();
    return true;
  }
  function refreshUpdateProgressFromNative() {
    const st = getUpdateNativeState();
    if (!st) { renderUpdateUI(); return false; }
    const ok = applyNativeState(st);
    if (_updateDl.active && _updateDl.engine === 'legacy' && !_updateDl._switching) {
      const status = Number(st.status || 0);
      const downloaded = Math.max(0, Number(st.downloaded || 0) || 0);
      const now = Date.now();
      const base = _updateDl.lastProgressAt || _updateDl.attemptAt || _updateDl.startedAt || now;
      const elapsed = now - base;
      const waitingFirstByte = (status === 0 || status === 1) && downloaded === 0;
      if ((waitingFirstByte && elapsed > 18000) || (!waitingFirstByte && elapsed > 45000)) {
        _updateDl._switching = true;
        try { advanceLegacyMirror(waitingFirstByte ? '连接超时' : '下载卡住'); } finally { _updateDl._switching = false; }
      }
    }
    return ok;
  }
  function startUpdateProgressPolling() {
    stopUpdatePolling();
    _updatePollTimer = setInterval(() => { refreshUpdateProgressFromNative(); }, 220);
    refreshUpdateProgressFromNative();
  }
  function adoptNativeState(meta) {
    if (!meta || !meta.tag) return false;
    const st = getUpdateNativeState();
    if (!st) return false;
    const status = Number(st.status || 0);
    if (![1, 2, 4, 8, 16].includes(status)) return false;
    const downloaded = Math.max(0, Number(st.downloaded || 0) || 0);
    const total = Number(st.total || 0) || 0;
    _updateDl = {
      active: status === 1 || status === 2 || status === 4,
      complete: status === 8, ready: status === 8, failed: status === 16,
      lastBytes: downloaded, lastAt: 0, speed: 0, mirrors: Number(st.mirrors || 0) || 0, engine: String(st.engine || ''), error: String(st.error || ''), startedAt: Date.now(),
      apkName: meta.apkName || ('SuiTing-Music-v' + meta.tag + '.apk'),
      tag: String(meta.tag), url: meta.url || '',
      downloaded: (status === 8 && total > 0) ? total : downloaded,
      total: total,
      pct: status === 8 ? 100 : (total > 0 ? Math.max(0, Math.min(100, Math.round(downloaded * 100 / total))) : 0),
      status: status, installRequested: false, installError: '',
      mirrorList: Array.isArray(meta.mirrors) ? meta.mirrors.slice() : [],
      mirrorIndex: Number(meta.mirrorIndex || 0) || 0,
      attemptAt: Date.now(), lastProgressAt: 0, browserFallbackOpened: false
    };
    renderUpdateUI();
    if (_updateDl.active) startUpdateProgressPolling();
    return true;
  }
  function nativeReadyMeta(st) {
    const tag = String((st && st.tag) || '').trim();
    if (!tag || cmpVer(tag, APP_VERSION) <= 0) return null;
    return { tag: tag, apkName: 'SuiTing-Music-v' + tag + '.apk', url: '', mirrors: [] };
  }
  function syncUpdateDownloadOnOpen(tag) {
    if (!window.AndroidNative) return false;
    const a = String(tag || '');
    const meta = loadUpdateMeta();
    let savedTag = '';
    try { savedTag = (meta && meta.tag) || localStorage.getItem('suiting-update-dl-tag') || ''; } catch (_) {}
    if (savedTag !== a) {
      const st = getUpdateNativeState();
      if (!(st && Number(st.status || 0) === 8 && String(st.tag || '') === a)) return false;
    }
    if (_updateDl.tag === a && (_updateDl.active || _updateDl.ready || _updateDl.failed)) { renderUpdateUI(); return true; }
    const m = (meta && meta.tag === a) ? meta : { tag: a, apkName: 'SuiTing-Music-v' + a + '.apk', url: '', mirrors: [] };
    return adoptNativeState(m);
  }
  function restoreUpdateDownloadOnLaunch() {
    if (!window.AndroidNative) return;
    let meta = loadUpdateMeta();
    if (!meta || !meta.tag) {
      const st0 = getUpdateNativeState();
      if (st0 && Number(st0.status || 0) === 8) {
        const m0 = nativeReadyMeta(st0);
        if (m0) { saveUpdateMeta(m0); meta = m0; }
      }
    }
    if (!meta || !meta.tag) return;
    // 上一个版本已安装完成后，旧下载任务标记自动清掉，不再显示悬浮条
    if (cmpVer(meta.tag, APP_VERSION) <= 0) { clearUpdateMeta(); return; }
    adoptNativeState(meta);
  }
  function buildUpdateMirrors(tag, apkName, extra) {
    const t = String(tag || '').replace(/^v/i, '');
    const list = [];
    const add = (u) => { u = String(u || '').trim(); if (/^https?:\/\//i.test(u) && !list.includes(u)) list.push(u); };
    const rel = _latestRelease || {};
    const em = extra && extra.mirrors;
    if (Array.isArray(em)) em.forEach(add); else if (typeof em === 'string') em.split(/[\r\n,]+/).forEach(add);
    if (Array.isArray(rel.mirrors)) rel.mirrors.forEach(add); else if (typeof rel.mirrors === 'string') rel.mirrors.split(/[\r\n,]+/).forEach(add);
    if (t) {
      const js = '/gh/' + UPDATE_REPO + '@v' + t + '/docs/download/SuiTing-Music-latest.apk';
      add('https://gcore.jsdelivr.net' + js);
      add('https://fastly.jsdelivr.net' + js);
      add('https://cdn.jsdelivr.net' + js);
      const gh = 'https://github.com/' + UPDATE_REPO + '/releases/download/v' + t + '/' + (apkName || ('SuiTing-Music-v' + t + '.apk'));
      add(gh);
      add('https://gh-proxy.com/' + gh);
    }
    return list;
  }
  function legacyDownloadName(base, seq) {
    const b = String(base || 'SuiTing-Music-latest.apk');
    const n = Math.max(1, Number(seq) || 1);
    return b.replace(/\.apk$/i, '') + '-try' + n + '.apk';
  }
  function openUpdateInBrowser(auto) {
    const meta = loadUpdateMeta() || {};
    const rel = _latestRelease || {};
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const apk = assets.find((a) => /\.apk$/i.test(a.name || ''));
    const relTag = String(rel.tag_name || '').replace(/^v/i, '');
    const metaTag = String(meta.tag || '');
    let url = '';
    if (relTag && (!metaTag || cmpVer(relTag, metaTag) >= 0)) {
      url = String(rel.download_url || (apk && (apk.browser_download_url || apk.url)) || rel.html_url || '');
    }
    if (!/^https?:\/\//i.test(url)) {
      url = String(meta.url || (meta.mirrors && meta.mirrors[0]) || rel.download_url || (apk && (apk.browser_download_url || apk.url)) || rel.html_url || UPDATE_PAGE_URL || '');
    }
    if (!/^https?:\/\//i.test(url)) { toast('没有可用的下载链接，请稍后重试'); return false; }
    try {
      if (window.AndroidNative && typeof window.AndroidNative.openExternal === 'function') {
        window.AndroidNative.openExternal(url);
        toast(auto ? '已改用系统浏览器下载安装包' : '已打开系统浏览器下载');
        return true;
      }
    } catch (_) {}
    try { window.open(url, '_blank', 'noopener'); return true; } catch (_) {}
    try { if (window.AndroidNative && typeof window.AndroidNative.copyText === 'function') window.AndroidNative.copyText(url); } catch (_) {}
    toast('请把下载链接粘贴到浏览器打开：' + url);
    return false;
  }
  function probeFastestMirrors(list, timeoutMs) {
    return new Promise((resolve) => {
      const arr = Array.isArray(list) ? list.slice() : [];
      if (arr.length <= 1) { resolve(arr); return; }
      const started = [];
      let settled = false;
      const finish = (bestIdx) => {
        if (settled) return;
        settled = true;
        if (bestIdx > 0) {
          const best = arr[bestIdx];
          arr.splice(bestIdx, 1);
          arr.unshift(best);
        }
        resolve(arr);
      };
      const t = setTimeout(() => finish(-1), timeoutMs || 2600);
      arr.forEach((u, i) => {
        if (i >= 5) return;
        try {
          const ctl = (typeof AbortController === 'function') ? new AbortController() : null;
          const to = setTimeout(() => { try { ctl && ctl.abort(); } catch (_) {} }, (timeoutMs || 2600) + 200);
          fetch(u, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: ctl ? ctl.signal : undefined })
            .then(() => { clearTimeout(to); if (!settled) { clearTimeout(t); finish(i); } })
            .catch(() => { clearTimeout(to); });
        } catch (_) {}
      });
    });
  }
  function advanceLegacyMirror(reason) {
    if (!window.AndroidNative || typeof window.AndroidNative.downloadApk !== 'function') return false;
    const meta = loadUpdateMeta() || {};
    const list = (Array.isArray(meta.mirrors) && meta.mirrors.length) ? meta.mirrors.slice() : ((Array.isArray(_updateDl.mirrorList) && _updateDl.mirrorList.length) ? _updateDl.mirrorList.slice() : []);
    let idx = Number(meta.mirrorIndex || _updateDl.mirrorIndex || 0);
    if (!(idx >= 0)) idx = 0;
    if (idx + 1 < list.length) {
      idx += 1;
      meta.mirrors = list; meta.mirrorIndex = idx;
      meta.attemptSeq = (Number(meta.attemptSeq) || 0) + 1;
      saveUpdateMeta(meta);
      _updateDl.mirrorIndex = idx;
      _updateDl.mirrorList = list;
      _updateDl.mirrors = list.length;
      _updateDl.url = list[idx];
      _updateDl.active = true; _updateDl.failed = false; _updateDl.ready = false; _updateDl.complete = false;
      _updateDl.status = 1; _updateDl.downloaded = 0; _updateDl.pct = 0; _updateDl.speed = 0; _updateDl.probing = false;
      _updateDl.lastBytes = 0; _updateDl.lastAt = 0; _updateDl.attemptAt = Date.now(); _updateDl.lastProgressAt = 0; _updateDl.error = '';
      try {
        window.AndroidNative.downloadApk(list[idx], legacyDownloadName(meta.apkName || _updateDl.apkName, meta.attemptSeq));
      } catch (_) {
        failUpdateDownload('系统下载启动失败，正在改用浏览器下载', true);
        return true;
      }
      renderUpdateUI();
      return true;
    }
    _updateDl.active = false; _updateDl.complete = false; _updateDl.ready = false; _updateDl.failed = true; _updateDl.speed = 0;
    _updateDl.error = (reason && reason !== '当前线路不可用') ? reason : '所有下载线路均失败';
    stopUpdatePolling();
    renderUpdateUI();
    if (!_updateDl.browserFallbackOpened) {
      _updateDl.browserFallbackOpened = true;
      setTimeout(() => { try { if (_updateDl.failed && !_updateDl.ready) openUpdateInBrowser(true); } catch (_) {} }, 600);
    }
    return false;
  }
  // V1.5.18：更新下载兜底（高速启动失败 → 系统 DownloadManager → 浏览器）
  function failUpdateDownload(message, fallbackBrowser) {
    _updateDl.active = false; _updateDl.complete = false; _updateDl.ready = false; _updateDl.failed = true;
    _updateDl.speed = 0; _updateDl.probing = false;
    _updateDl.error = String(message || '请检查网络后重试');
    stopUpdatePolling();
    renderUpdateUI();
    if (fallbackBrowser) {
      if (!_updateDl.browserFallbackOpened) {
        _updateDl.browserFallbackOpened = true;
        setTimeout(() => { try { if (_updateDl.failed && !_updateDl.ready) openUpdateInBrowser(true); } catch (_) {} }, 600);
      }
    }
  }
  function fallbackFastToLegacy(reason) {
    if (!window.AndroidNative || typeof window.AndroidNative.downloadApk !== 'function') return false;
    const bundle = loadUpdateMeta() || {};
    let list = (Array.isArray(bundle.mirrors) && bundle.mirrors.length) ? bundle.mirrors.slice()
      : ((Array.isArray(_updateDl.mirrorList) && _updateDl.mirrorList.length) ? _updateDl.mirrorList.slice() : []);
    list = list.filter((u) => /^https?:\/\//i.test(String(u || '').trim()));
    if (!list.length) return false;
    const meta = bundle;
    if (!meta.apkName) meta.apkName = _updateDl.apkName || ('SuiTing-Music-v' + (_updateDl.tag || 'latest') + '.apk');
    if (!meta.tag) meta.tag = _updateDl.tag || '';
    if (!meta.url) meta.url = _updateDl.url || list[0];
    meta.mirrors = list; meta.mirrorIndex = 0; meta.url = list[0];
    meta.attemptSeq = (Number(meta.attemptSeq) || 0) + 1;
    saveUpdateMeta(meta);
    _updateDl.engine = 'legacy';
    _updateDl._fastFallback = true;
    _updateDl._switching = false;
    _updateDl.probing = false;
    _updateDl.active = true; _updateDl.failed = false; _updateDl.ready = false; _updateDl.complete = false;
    _updateDl.status = 1; _updateDl.downloaded = 0; _updateDl.pct = 0; _updateDl.speed = 0;
    _updateDl.mirrorList = list.slice(); _updateDl.mirrors = list.length; _updateDl.mirrorIndex = 0; _updateDl.url = list[0];
    _updateDl.lastBytes = 0; _updateDl.lastAt = 0; _updateDl.attemptAt = Date.now(); _updateDl.lastProgressAt = 0;
    _updateDl.error = ''; _updateDl.browserFallbackOpened = false;
    renderUpdateUI();
    try {
      window.AndroidNative.downloadApk(list[0], legacyDownloadName(meta.apkName || _updateDl.apkName, meta.attemptSeq));
    } catch (_) {
      failUpdateDownload('系统下载启动失败，正在改用浏览器下载', true);
      return true;
    }
    startUpdateProgressPolling();
    return true;
  }
  function startInAppUpdateDownload(url, apkName, tag, extra) {
    const canFast = window.AndroidNative && typeof window.AndroidNative.startFastUpdate === 'function';
    const canLegacy = window.AndroidNative && typeof window.AndroidNative.downloadApk === 'function';
    if (!canFast && !canLegacy) return false;
    if (!/\.apk(\?|$)/i.test(String(url))) return false;
    stopUpdatePolling();
    const rel = _latestRelease || {};
    const finalName = String(apkName || ('SuiTing-Music-v' + (tag || 'latest') + '.apk'));
    const rawMirrors = buildUpdateMirrors(tag, finalName, extra);
    const primary = String(url);
    // V1.1.6：主线路优先，其次备用线路；旧原生层按顺序自动换源
    const mirrors = [];
    const addMirror = (u) => { u = String(u || '').trim(); if (/^https?:\/\//i.test(u) && !mirrors.includes(u)) mirrors.push(u); };
    addMirror(primary);
    rawMirrors.forEach(addMirror);
    const expectedSha = String((extra && extra.sha256) || rel.sha256 || (rel.assets && rel.assets[0] && rel.assets[0].sha256) || '');
    const expectedSize = String((extra && extra.size) || rel.size || (rel.assets && rel.assets[0] && rel.assets[0].size) || '');
    const meta = { url: primary, apkName: finalName, tag: String(tag || ''), mirrors, mirrorIndex: 0, sha256: expectedSha, size: expectedSize };
    saveUpdateMeta(meta);
    _updateDl = { active: true, complete: false, ready: false, failed: false, lastBytes: 0, lastAt: 0, speed: 0, mirrors: mirrors.length, engine: canFast ? 'fast' : 'legacy', installError: '', error: '', startedAt: Date.now(), apkName: meta.apkName, tag: meta.tag, url: meta.url, downloaded: 0, total: Number(expectedSize) || 0, pct: 0, status: canFast ? 1 : 0, installRequested: false, mirrorList: mirrors.slice(), mirrorIndex: 0, attemptAt: Date.now(), lastProgressAt: 0, browserFallbackOpened: false, probing: !canFast && mirrors.length > 1 };
    renderUpdateUI();
    if (canFast) {
      try {
        window.AndroidNative.startFastUpdate(String(meta.url), String(meta.apkName), mirrors.join('\n'), String(expectedSha || ''), String(expectedSize || ''));
      } catch (e) {
        if (fallbackFastToLegacy('启动下载失败')) return true;
        failUpdateDownload('启动下载失败（' + ((e && e.message) ? e.message : '未知错误') + '），正在改用浏览器下载', true);
        return true;
      }
      startUpdateProgressPolling();
      return true;
    }
    const token = Date.now();
    _updateDl._probeToken = token;
    const beginLegacy = (ordered) => {
      if (!_updateDl.active || _updateDl._probeToken !== token || _updateDl.ready || _updateDl.failed) return;
      const list2 = (Array.isArray(ordered) && ordered.length) ? ordered : mirrors;
      _updateDl.probing = false;
      _updateDl.mirrorList = list2.slice();
      _updateDl.mirrors = list2.length;
      _updateDl.mirrorIndex = 0;
      _updateDl.url = list2[0];
      _updateDl.status = 1;
      _updateDl.attemptAt = Date.now();
      _updateDl.lastProgressAt = 0;
      _updateDl.lastBytes = 0;
      _updateDl.lastAt = 0;
      const m2 = loadUpdateMeta() || meta;
      m2.mirrors = list2;
      m2.mirrorIndex = 0;
      m2.url = list2[0];
      m2.attemptSeq = (Number(m2.attemptSeq) || 0) + 1;
      saveUpdateMeta(m2);
      renderUpdateUI();
      try {
        window.AndroidNative.downloadApk(list2[0], legacyDownloadName(m2.apkName || meta.apkName, m2.attemptSeq));
      } catch (_) {
        failUpdateDownload('系统下载启动失败，正在改用浏览器下载', true);
        return;
      }
      startUpdateProgressPolling();
    };
    probeFastestMirrors(mirrors, 2400).then((ordered) => beginLegacy(ordered)).catch(() => beginLegacy(mirrors));
    return true;
  }
  function retryUpdateDownload() {
    const meta = loadUpdateMeta() || {};
    let url = String(meta.url || '');
    let tag = String(meta.tag || '');
    let apkName = String(meta.apkName || '');
    let extra = { mirrors: meta.mirrors, sha256: meta.sha256, size: meta.size };
    if (meta.mirrorIndex) { try { meta.mirrorIndex = 0; saveUpdateMeta(meta); } catch (_) {} }
    const rel = _latestRelease;
    if ((!url || !/\.apk(\?|$)/i.test(url)) && rel) {
      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const apk = assets.find((a) => /\.apk$/i.test(a.name || ''));
      const htmlUrl = rel.html_url || UPDATE_PAGE_URL;
      url = String(rel.download_url || (apk && (apk.browser_download_url || apk.url)) || htmlUrl || '');
      tag = String(rel.tag_name || '').replace(/^v/i, '') || tag;
      apkName = (apk && apk.name) || apkName || ('SuiTing-Music-v' + tag + '.apk');
      extra = { mirrors: rel.mirrors, sha256: rel.sha256 || (apk && apk.sha256) || '', size: rel.size || (apk && apk.size) || '' };
    }
    if (!url || !/\.apk(\?|$)/i.test(url)) return false;
    return startInAppUpdateDownload(url, apkName || ('SuiTing-Music-v' + (tag || 'latest') + '.apk'), tag, extra);
  }
  function openMyDownloadsModal() {
    if (window.AndroidNative) {
      const meta = loadUpdateMeta();
      if (meta && meta.tag && cmpVer(meta.tag, APP_VERSION) > 0 && !_updateDl.active && !_updateDl.ready && !_updateDl.failed) adoptNativeState(meta);
      else if (_updateDl.active) refreshUpdateProgressFromNative();
      else if (!_updateDl.ready && !_updateDl.failed) {
        const st = getUpdateNativeState();
        if (st && Number(st.status || 0) === 8) {
          const m2 = (meta && meta.tag) ? meta : nativeReadyMeta(st);
          if (m2) adoptNativeState(m2);
        }
      }
    }
    renderUpdateUI();
    openModal('modal-downloads');
  }
  function doMyDownloadAction() {
    if (_updateDl.ready) { requestNativeInstall(true); return; }
    if (_updateDl.failed) {
      if (retryUpdateDownload()) return;
      toast('请先检查新版本后重试');
      return;
    }
    if (_updateDl.active) toast('正在下载中…');
  }
  function showUpdateModal(rel, curVer) {
    const tag = String(rel.tag_name || '').replace(/^v/i, '');
    const notes = String(rel.body || '').trim() || '优化体验并修复已知问题。';
    if (el.update_title) el.update_title.textContent = '发现新版本 V' + tag;
    if (el.update_ver) el.update_ver.textContent = '当前版本 V' + curVer + ' → 最新版本 V' + tag;
    if (el.update_notes) el.update_notes.textContent = notes;
    if (el.update_status) el.update_status.className = 'update-status';
    const hasActive = syncUpdateDownloadOnOpen(tag);
    const hasTask = !!(_updateDl.active || _updateDl.ready || _updateDl.failed);
    if (!hasActive && !hasTask) {
      resetUpdateUIIdle();
      if (el.update_go) { el.update_go.textContent = '现在更新'; el.update_go.disabled = false; }
      if (el.update_later) el.update_later.textContent = '下次更新';
      if (el.update_status) {
        const P = window.SuiTingPlatform || {};
        let tip = '点「现在更新」会优先走国内可直连线路在软件内下载，失败自动切换备用线路；全部线路失败会自动打开系统浏览器下载，也可以随时点「浏览器下载」。下载中点「放到后台下载」可继续听歌，通知栏、底部悬浮条和「设置 → 我的下载」都能查看进度，下载完成自动弹出安装器。点「下次更新」下次打开软件会再提醒。';
        if (P.isWeb) tip = '网页版：打开即最新，不提示更新。';
        else if (P.isIOS) tip = 'iOS 版：点「现在更新」会打开最新版本页面，按页面提示安装更新；点「下次更新」关闭。';
        el.update_status.textContent = tip;
      }
    } else if (hasActive) {
      renderUpdateUI();
    }
    openModal('modal-update');
  }
  async function checkForUpdate(manual) {
    const P0 = window.SuiTingPlatform || {};
    if (P0.isWeb) return; // 网页版打开即最新，不提示更新
    if (_updateChecking) return;
    _updateChecking = true;
    const cur = APP_VERSION;
    const sub = el.settings_version_sub;
    if (manual) { if (sub) sub.textContent = '当前版本 V' + cur + ' · 正在检查…'; toast('正在检查新版本…'); }
    try {
      const rel = await fetchLatestRelease();
      if (!rel || !rel.tag_name) {
        if (sub) sub.textContent = '当前版本 V' + cur + ' · 检查失败，请检查网络后重试';
        if (manual) toast('检查更新失败，请检查网络后重试');
        return;
      }
      const tag = String(rel.tag_name).replace(/^v/i, '');
      if (cmpVer(tag, cur) > 0) {
        _latestRelease = rel;
        if (sub) sub.textContent = '当前版本 V' + cur + ' · 发现新版本 V' + tag;
        showUpdateModal(rel, cur);
      } else {
        if (sub) sub.textContent = '当前版本 V' + cur + ' · 已是最新版本（刚刚检查）';
        if (manual) toast('已是最新版本 V' + cur);
      }
    } finally { _updateChecking = false; }
  }
  function doUpdateNow() {
    const P = window.SuiTingPlatform || {};
    if (P.isWeb) { try { location.reload(); } catch (_) {} return; }
    if (window.AndroidNative) {
      // 已下载完成：打开系统安装器
      if (_updateDl.ready) { requestNativeInstall(true); return; }
      if (_updateDl.active) { openModal('modal-update'); toast('正在下载中，请稍候…'); return; }
      if (_updateDl.failed) { if (retryUpdateDownload()) return; }
    }
    const rel = _latestRelease;
    if (!rel) return;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const htmlUrl = rel.html_url || UPDATE_PAGE_URL;
    const tag = String(rel.tag_name || '').replace(/^v/i, '') || '';
    const apk = assets.find((a) => /\.apk$/i.test(a.name || ''));
    const target = String(rel.download_url || (apk && (apk.browser_download_url || apk.url)) || htmlUrl || '');
    if (window.AndroidNative) {
      // 应用内直接下载 APK，进度条显示在当前弹窗 / 悬浮条 / 通知栏 / 我的下载
      const apkName = (apk && apk.name) || ('SuiTing-Music-v' + tag + '.apk');
      try { localStorage.setItem('suiting-update-dl-tag', tag); } catch (_) {}
      if (startInAppUpdateDownload(target, apkName, tag, { mirrors: rel.mirrors, sha256: rel.sha256 || (apk && apk.sha256) || '', size: rel.size || (apk && apk.size) || '' })) return;
      // 非 .apk 旧链接兜底（正常配置不会走到）
      if (window.AndroidNative.openExternal) {
        try { window.AndroidNative.openExternal(String(target)); } catch (_) {}
        toast('已打开下载页面，下载完成后点安装即可升级');
        return;
      }
    }
    if (P.isIOS) {
      closeModal('modal-update');
      closeModal('modal-settings');
      try {
        const Cap = window.Capacitor;
        if (Cap && Cap.Plugins && Cap.Plugins.Browser && Cap.Plugins.Browser.open) {
          Cap.Plugins.Browser.open({ url: String(htmlUrl) }).catch(() => { try { window.open(String(htmlUrl), '_blank', 'noopener'); } catch (_) {} });
        } else {
          window.open(String(htmlUrl), '_blank', 'noopener');
        }
      } catch (_) {}
      return;
    }
    closeModal('modal-update');
    closeModal('modal-settings');
    try { window.open(String(htmlUrl), '_blank', 'noopener'); } catch (_) {}
  }
  window.SuiTingUpdate = { version: APP_VERSION, code: APP_VERSION_CODE, check: checkForUpdate, openDownloads: openMyDownloadsModal };

  // =========================================================================
  // 12. 弹层
  // =========================================================================
  let toastTimer = 0;
  function toast(msg) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2100);
  }
  function openModal(id) { const m = $(id); if (m) m.classList.remove('hidden'); }
  function closeModal(id) {
    const m = $(id);
    if (m) m.classList.add('hidden');
    if (id === 'modal-create') state._createCtx = null;
    if (id === 'modal-addto') state._addtoTrackId = null;
    if (id === 'modal-confirm') state._confirmCb = null;
    if (id === 'modal-more') { const sp = $('modal-speed'); if (sp) sp.classList.add('hidden'); }
  }
  function openConfirm(opts) {
    opts = opts || {};
    if (el.confirm_title) el.confirm_title.textContent = opts.title || '确认操作';
    if (el.confirm_desc) el.confirm_desc.textContent = opts.desc || '';
    if (el.confirm_ok) el.confirm_ok.textContent = opts.confirmText || '确定';
    state._confirmCb = typeof opts.onConfirm === 'function' ? opts.onConfirm : null;
    openModal('modal-confirm');
  }
  function anyModalOpen() {
    return ['modal-create', 'modal-import', 'modal-addto', 'modal-quality', 'modal-pdmore', 'modal-settings', 'modal-float-style', 'modal-comments', 'modal-share', 'modal-app-share', 'modal-more', 'modal-speed', 'modal-pd-sort', 'modal-batch-addto', 'modal-confirm', 'modal-update', 'modal-downloads', 'modal-feed-source'].some((id) => $(id) && !$(id).classList.contains('hidden'));
  }
  function closeTopModal() {
    const order = ['modal-confirm', 'modal-update', 'modal-downloads', 'modal-float-style', 'modal-speed', 'modal-share', 'modal-app-share', 'modal-pd-sort', 'modal-batch-addto', 'modal-comments', 'modal-feed-source', 'modal-settings', 'modal-quality', 'modal-more', 'modal-pdmore', 'modal-addto', 'modal-create', 'modal-import'];
    for (const id of order) {
      const m = $(id);
      if (m && !m.classList.contains('hidden')) { closeModal(id); return true; }
    }
    return false;
  }

  // 创建 / 重命名歌单
  function openCreateModal(ctx) {
    state._createCtx = ctx || { mode: 'create' };
    const isRename = state._createCtx.mode === 'rename';
    el.modal_create_title.textContent = isRename ? '重命名歌单分类' : '新建歌单分类';
    el.create_pl_confirm.textContent = isRename ? '保存' : '创建';
    let initVal = '';
    if (isRename) {
      const pl = state.playlists.find((p) => p.id === state._createCtx.targetId);
      initVal = pl ? pl.name : '';
    }
    el.create_pl_name.value = initVal;
    openModal('modal-create');
    setTimeout(() => { try { el.create_pl_name.focus(); } catch (_) {} }, 80);
  }
  function confirmCreateModal() {
    const ctx = state._createCtx || { mode: 'create' };
    const name = (el.create_pl_name.value || '').trim();
    if (!name) { toast('请输入分类名称'); return; }
    if (ctx.mode === 'rename') {
      const pl = state.playlists.find((p) => p.id === ctx.targetId);
      if (pl) { pl.name = name; toast('已重命名为「' + name + '」'); }
      closeModal('modal-create');
      renderMine();
      if (state.pdState && state.pdState.type === 'pl') renderPlaylistDetail();
      schedulePersist();
      return;
    }
    const pl = createPlaylist(name);
    if (ctx.afterAddTrackId) addToPlaylist(pl.id, ctx.afterAddTrackId);
    closeModal('modal-create');
    toast('已创建「' + pl.name + '」');
    renderMine();
    if (ctx.onCreated) { try { ctx.onCreated(pl); } catch (_) {} }
    schedulePersist();
  }

  // 添加到歌单
  function openAddToModal(trackId) {
    state._addtoTrackId = trackId;
    renderAddToModal();
    openModal('modal-addto');
  }
  function renderAddToModal() {
    const id = state._addtoTrackId;
    el.addto_list.innerHTML = state.playlists.length
      ? state.playlists.map((pl) => {
        const has = pl.trackIds.includes(id);
        return '<button type="button" class="addto-item" data-addto-pl="' + esc(pl.id) + '"><span>' + esc(pl.name) + '</span><span class="cnt">' + (has ? '已添加 · ' : '') + pl.trackIds.length + ' 首</span></button>';
      }).join('')
      : '<div class="addto-empty">还没有歌单分类，点右下角「新建歌单」</div>';
  }

  // 音质
  function openQualityModal() {
    const order = S.QUALITY_ORDER || ['hires', 'flac', '320', '128'];
    el.quality_options.innerHTML = order.map((k) => {
      const active = state.quality === k;
      return '<button type="button" class="sheet-option' + (active ? ' active' : '') + '" data-quality="' + k + '">' +
        '<span>' + esc(S.QUALITY_LABELS[k] || k) + '<span class="opt-sub">' + esc(QUALITY_DESC[k] || '') + '</span></span>' +
        (active ? '<span class="opt-check">✓</span>' : '') + '</button>';
    }).join('');
    openModal('modal-quality');
  }
  function setQuality(q) {
    if (!S.QUALITY_LABELS[q]) return;
    if (state.quality === q) {
      toast('当前已是「' + S.QUALITY_LABELS[q] + '」');
      closeModal('modal-quality');
      return;
    }
    state.quality = q;
    closeModal('modal-quality');
    if (el.mine_quality_btn) el.mine_quality_btn.textContent = S.QUALITY_LABELS[q] || q;
    if (el.player_quality_btn) el.player_quality_btn.textContent = QUALITY_SHORT[q] || 'FLAC';
    syncMoreSheet();
    toast('已切换音质：' + (S.QUALITY_LABELS[q] || q));
    const track = getTrack(state.currentTrackId);
    if (track && !track.isLocal) {
      track.audioUrl = '';
      (track.candidates || []).forEach((c) => { c._resolved = null; });
      if (state.isPlaying) {
        startAudio(track, { seekTo: state.currentTime || 0 });
      }
    }
    if (state.playerOpen) renderPlayer();
    schedulePersist();
  }

  // =========================================================================
  // 12.5 播放页「更多」面板（播放键左侧三条杠）
  //   加歌单 / 设为铃声 / 播放倍速 / 播放模式（列表·单曲·随机）/ 本地下载 / 分享 / 音质
  // =========================================================================
  function syncMoreSheet() {
    const modeLbl = MODE_LABELS[state.playMode] || '列表循环';
    if (el.more_mode_val) el.more_mode_val.textContent = modeLbl;
    if (el.more_mode_ico) el.more_mode_ico.innerHTML = MODE_ICONS[state.playMode] || ICONS.modeLoop;
    if (el.more_mode_pill_ico) el.more_mode_pill_ico.innerHTML = MODE_ICONS[state.playMode] || ICONS.modeLoop;
    if (el.more_mode_pill_txt) el.more_mode_pill_txt.textContent = modeLbl;
    if (el.more_speed_val) el.more_speed_val.textContent = speedLabel(currentSpeed());
    if (el.more_quality_val) el.more_quality_val.textContent = QUALITY_SHORT[state.quality] || 'FLAC';
    renderMoreQueue();
  }
  function renderMoreQueue() {
    const box = el.more_queue;
    if (!box) return;
    const ids = (state.queue || []).filter((id) => getTrack(id));
    const expanded = !!state._moreQueueExpanded;
    const max = expanded ? 80 : 4;
    const list = ids.slice(0, max);
    if (!list.length) {
      box.innerHTML = '<div class="dl-empty" style="padding:22px 10px">播放列表是空的</div>';
    } else {
      box.innerHTML = list.map((id) => {
        const t = getTrack(id);
        const cur = id === state.currentTrackId;
        const ico = cur
          ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="4" y="10" width="3" height="9" rx="1.2"/><rect x="9.5" y="5" width="3" height="14" rx="1.2"/><rect x="15" y="8" width="3" height="11" rx="1.2"/></svg>'
          : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
        return '<button type="button" class="more-q-row' + (cur ? ' current' : '') + '" data-more-play="' + esc(id) + '">' +
          '<span class="q-main"><span class="q-title">' + esc(t.title || '未知歌曲') + '</span><span class="q-sub">' + esc((t.artist || '未知歌手') + (t.album ? ' · ' + t.album : '')) + '</span></span>' +
          '<span class="q-ico">' + ico + '</span></button>';
      }).join('');
    }
    if (el.more_queue_more) {
      el.more_queue_more.classList.toggle('hidden', ids.length <= 4);
      el.more_queue_more.textContent = expanded ? '收起 ⌃' : '查看更多 ⌄';
    }
    // q-title/q-sub 是 span，要按块显示
    box.querySelectorAll('.q-title,.q-sub').forEach((n) => { n.style.display = 'block'; });
  }
  function openMoreSheet() {
    const track = getTrack(state.currentTrackId);
    if (!track) { toast('还没有在播的歌曲'); return; }
    state._moreQueueExpanded = false;
    openModal('modal-more');
    syncMoreSheet();
  }
  function setSpeed(sp, silent) {
    state.settings.speed = normalizeSpeed(sp);
    applySpeed();
    syncMoreSheet();
    syncSpeedSheet();
    if (!silent) toast('播放倍速：' + speedLabel(state.settings.speed));
    schedulePersist();
  }
  function cycleSpeed() { setSpeed(normalizeSpeed(currentSpeed() + 0.25) > 2 ? 0.5 : currentSpeed() + 0.25); }
  // —— 倍速播放面板（0.5x–2.0x 拖动竖条）——
  let speedTicksBuilt = false;
  function buildSpeedTicks() {
    if (!el.speed_ticks || speedTicksBuilt) return;
    let html = '';
    const n = Math.round((SPEED_MAX - SPEED_MIN) / SPEED_STEP);
    for (let i = 0; i <= n; i++) {
      const v = SPEED_MIN + i * SPEED_STEP;
      const big = Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? ' big' : '';
      html += '<i class="' + big.trim() + '" data-v="' + (Math.round(v * 100) / 100) + '"></i>';
    }
    el.speed_ticks.innerHTML = html;
    speedTicksBuilt = true;
    // 点刻度也能直接跳到该倍速
    el.speed_ticks.style.pointerEvents = 'none';
  }
  function syncSpeedSheet() {
    const sp = currentSpeed();
    if (el.speed_title_val) el.speed_title_val.textContent = speedLabel(sp);
    if (el.speed_range) { try { if (Math.abs(Number(el.speed_range.value) - sp) > 1e-6) el.speed_range.value = String(sp); } catch (_) {} }
    if (el.speed_ticks) {
      el.speed_ticks.querySelectorAll('i').forEach((t) => {
        const v = Number(t.dataset.v) || 0;
        t.classList.toggle('on', v <= sp + 1e-6 && v >= SPEED_MIN);
      });
    }
    const box = el.modal_speed;
    if (box) {
      box.querySelectorAll('.speed-labels span').forEach((sp2) => {
        const v = parseFloat(sp2.textContent) || 0;
        sp2.classList.toggle('cur', Math.abs(v - sp) < 0.025);
      });
    }
  }
  function openSpeedSheet() {
    buildSpeedTicks();
    syncSpeedSheet();
    openModal('modal-speed');
  }
  function currentPlayableUrl(track) {
    if (!track) return '';
    if (track.isVideo) return track.videoUrl || '';
    if (track.bili && track._biliCachedUrl) return track._biliCachedUrl;
    return track.audioUrl || '';
  }
  function morePanelToast(msg) { closeModal('modal-more'); toast(msg); }
  async function resolveUrlOnDemand(track) {
    let url = currentPlayableUrl(track);
    if (url) return url;
    if (track && !track.isLocal && Array.isArray(track.candidates) && track.candidates.length) {
      try {
        const res = await resolveTrack(track, playToken);
        url = (res && res.url) || track.audioUrl || '';
      } catch (_) {}
    }
    return url || '';
  }
  async function prepareTrackLyricsForDownload(track) {
    try {
      if (!track || track.isLocal || track.isVideo) return '';
      if (track.lyrics && track.lyrics.length) return JSON.stringify(track.lyrics);
      const res = await S.fetchLyricsForTrack(track);
      const lines = (res && res.lines) || [];
      if (lines.length) {
        track.lyrics = lines;
        track.lyricsState = (res && res.state) || 'synced';
        return JSON.stringify(lines);
      }
    } catch (_) {}
    return '';
  }
  function rememberDownloadLyrics(track, lyricsJson) {
    if (!lyricsJson) return;
    try {
      const key = String(track.title || '未知歌曲') + (track.artist ? ' - ' + track.artist : '');
      const safeKey = key.replace(/[\\/:*?"<>|]/g, '_');
      const exts = track.isVideo ? ['mp4'] : ['mp3', 'flac', 'm4a', 'aac', 'wav'];
      if (!state.dlLyrics) state.dlLyrics = {};
      state.dlLyrics[key] = lyricsJson;
      state.dlLyrics[safeKey] = lyricsJson;
      exts.forEach((e) => {
        state.dlLyrics[key + '.' + e] = lyricsJson;
        state.dlLyrics[safeKey + '.' + e] = lyricsJson;
      });
      // 最多留 300 条，避免 localStorage 太大
      const ks = Object.keys(state.dlLyrics);
      if (ks.length > 300) ks.slice(0, ks.length - 300).forEach((k) => { delete state.dlLyrics[k]; });
      schedulePersist();
    } catch (_) {}
  }
  // 统一下载入口：原生下载（安卓）/ IndexedDB 下载（网页 & iOS）+ 同步缓存歌词
  async function startTrackDownload(track, opts) {
    opts = opts || {};
    if (!track) return false;
    if (track.isLocal) { if (!opts.quiet) toast('本地音乐已经在手机里了'); return false; }
    if (track.bili) {
      const ok = await cacheBiliTrack(track, { quiet: !!opts.quiet });
      if (ok && webDlSupported()) { await refreshWebDownloads(); renderDownloadPanes(); }
      return ok;
    }
    let url = currentPlayableUrl(track);
    if (!url) { if (!opts.quiet) toast('正在准备下载…'); url = await resolveUrlOnDemand(track); }
    if (!url) { if (!opts.quiet) toast('音频解析失败，先点一下播放再试'); return false; }
    const lyricsJson = await prepareTrackLyricsForDownload(track);
    rememberDownloadLyrics(track, lyricsJson);
    if (window.AndroidNative && window.AndroidNative.download) {
      try {
        const meta = JSON.stringify({
          title: String(track.title || '未知歌曲'), artist: String(track.artist || ''),
          cover: String(track.coverUrl || ''), source: String(track.source || ''),
          kind: track.isVideo ? 'video' : 'audio', lyrics: lyricsJson || ''
        });
        const r = String(window.AndroidNative.download(String(url), String((track.title || '随听音乐') + (track.artist ? ' - ' + track.artist : '')), '', meta) || '');
        return r.indexOf('ok') === 0;
      } catch (_) { return false; }
    }
    if (webDlSupported()) {
      try {
        const P = window.SuiTingPlatform;
        const blob = await P.fetchBlob(String(url));
        await P.webDl.save(blob, {
          title: String(track.title || '未知歌曲'), artist: String(track.artist || ''),
          cover: String(track.coverUrl || ''), source: String(track.source || ''),
          kind: track.isVideo ? 'video' : 'audio', lyrics: lyricsJson || ''
        });
        await refreshWebDownloads();
        renderDownloadPanes();
        return true;
      } catch (_) { return false; }
    }
    return false;
  }
  async function nativeDownloadCurrent() {
    const track = getTrack(state.currentTrackId);
    if (!track) { morePanelToast('还没有在播的歌曲'); return; }
    if (track.isLocal) { morePanelToast('本地音乐已经在手机里了'); return; }
    const canNative = !!(window.AndroidNative && window.AndroidNative.download);
    if (!canNative && !webDlSupported()) { morePanelToast('请在「随听音乐」App 内使用下载'); return; }
    closeModal('modal-more');
    if (!currentPlayableUrl(track)) toast('正在准备下载…');
    const ok = await startTrackDownload(track, { quiet: true });
    toast(ok ? (track.bili ? (track.biliNativeSaved ? '已保存到本地缓存和「我的 → 下载」' : '已保存到本地缓存，离线也能听') : ('已开始下载，可在「我的 → ' + (track.isVideo ? '视频' : '下载') + '」里离线听')) : '下载失败，请稍后再试');
  }
  async function downloadTracksSequential(tracks) {
    const canNative = !!(window.AndroidNative && window.AndroidNative.download);
    if (!canNative && !webDlSupported()) { toast('当前环境不支持下载'); return; }
    let okCount = 0;
    for (let i = 0; i < tracks.length; i++) {
      toast('正在下载 ' + (i + 1) + '/' + tracks.length + '：' + (tracks[i].title || ''));
      const ok = await startTrackDownload(tracks[i], { quiet: true });
      if (ok) okCount++;
    }
    toast(okCount ? ('已开始下载 ' + okCount + ' 首，可在「我的 → 下载 / 视频」里离线听') : '下载失败，请稍后再试');
  }
  let _ringBusy = false;
  async function nativeSetRingtone() {
    if (_ringBusy) return;
    const track = getTrack(state.currentTrackId);
    if (!track) { morePanelToast('还没有在播的歌曲'); return; }
    if (track.isLocal) { morePanelToast('本地音乐暂不支持设为铃声'); return; }
    if (track.isVideo) { morePanelToast('视频音乐暂不支持设为铃声'); return; }
    if (!(window.AndroidNative && window.AndroidNative.setRingtone)) { morePanelToast('网页版 / iOS 版不支持设置手机铃声，请在安卓 App 内使用'); return; }
    _ringBusy = true;
    try {
      let url = currentPlayableUrl(track);
      if (!url) { toast('正在准备铃声…'); url = await resolveUrlOnDemand(track); }
      if (!url) { morePanelToast('音频解析失败，先点一下播放再试'); return; }
      closeModal('modal-more');
      const r = String(window.AndroidNative.setRingtone(String(url), String(track.title || '随听音乐'), '') || '');
      if (r === 'needperm') toast('请先打开「修改系统设置」开关，返回后再点一次「设铃声」');
      else if (r.indexOf('ok') === 0) toast('正在下载并设为手机铃声…');
      else toast('设为铃声失败，请稍后再试');
    } catch (_) { toast('设为铃声失败，请稍后再试'); }
    finally { setTimeout(() => { _ringBusy = false; }, 800); }
  }

  // =========================================================================
  // 13. 导入（链接 / 文本）
  // =========================================================================
  // V1.5.3：哔哩哔哩音频导入 + 本地缓存（视频下架后仍可离线听）
  // V1.5.5：B 站 CDN / playurl 对移动端 WebView UA 会 403（桌面 UA 才放行），所有 B 站请求统一桌面 UA
  const BILI_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
  function biliHeaders(url) {
    // V1.5.19：B 站 view / tags 接口不带 buvid3 会直接 412（旧逻辑静默吞异常导致标题/简介全空，歌词识别不到）。
    // 但 playurl 接口带 Cookie 反而会 412，所以只对 view / tags 这类元数据接口附加 Cookie。
    const h = {
      'User-Agent': BILI_UA,
      'Referer': 'https://www.bilibili.com/',
      'Accept': 'application/json, text/plain, */*'
    };
    const u = String(url || '');
    if (/\/x\/(?:web-interface\/(?:view|wbi\/view)|tag\/archive\/tags)/i.test(u)) {
      h['Cookie'] = 'buvid3=infoc;';
    }
    return h;
  }
  async function biliFetchText(url) {
    const C = window.Capacitor;
    if (C && typeof C.nativePromise === 'function') {
      try {
        const r = await C.nativePromise('CapacitorHttp', 'request', { url: String(url), method: 'GET', headers: biliHeaders(url), responseType: 'text' });
        if (r && r.status >= 200 && r.status < 300 && r.data != null) return (typeof r.data === 'string') ? r.data : JSON.stringify(r.data);
        if (r && r.status) throw new Error('BILI_HTTP_' + r.status);
      } catch (e) {
        if (e && /^BILI_HTTP_/.test(String(e.message || e))) throw e;
      }
    }
    const P = window.SuiTingPlatform || {};
    if (P.isWeb) {
      try {
        const rp = await fetch('./__proxy?url=' + encodeURIComponent(String(url)), { cache: 'no-store' });
        if (rp && rp.ok) { const t = await rp.text(); if (t && !/^<!doctype html>/i.test(t.trim())) return t; }
      } catch (_) {}
    }
    try {
      const rd = await fetch(String(url), { cache: 'no-store', headers: { 'Referer': 'https://www.bilibili.com/' } });
      if (rd && rd.ok) return await rd.text();
    } catch (_) {}
    try {
      const rc = await fetch('https://proxy.cors.dev/' + String(url), { cache: 'no-store' });
      if (rc && rc.ok) { const t = await rc.text(); if (t && !/^<!doctype html>/i.test(t.trim())) return t; }
    } catch (_) {}
    throw new Error(P.isWeb ? 'B 站接口受跨域限制，请用「随听音乐」App 导入，或在电脑上运行 server.py 打开网页版' : 'B 站接口请求失败，请检查网络后重试');
  }
  // V1.5.4：展开 b23.tv 短链。网页版代理会把 302 的最终地址放在 X-ST-Final-Url 响应头里，
  // 不能只读正文（B 站可能返回 412 验证页），必须优先读 final url / Location。
  async function biliExpandShort(url) {
    const pick = (u) => {
      const s = String(u || '');
      const m = s.match(/BV[0-9A-Za-z]{10}/);
      if (!m) return null;
      const pm = s.match(/[?&]p=(\d+)/i);
      return { bvid: m[0], page: pm ? Math.max(1, parseInt(pm[1], 10) || 1) : 1 };
    };
    const C = window.Capacitor;
    if (C && typeof C.nativePromise === 'function') {
      try {
        const r = await C.nativePromise('CapacitorHttp', 'request', { url: String(url), method: 'GET', headers: biliHeaders(url), responseType: 'text' });
        let hit = pick(r && r.url);
        if (!hit && r && r.headers) {
          for (const k of Object.keys(r.headers)) {
            if (/^location$/i.test(k)) { hit = pick(r.headers[k]); if (hit) break; }
          }
        }
        if (!hit && r && typeof r.data === 'string') hit = pick((r.data.match(/https?:[^"'<>\s]+/i) || [])[0] || '');
        if (hit) return hit;
      } catch (_) {}
    }
    const P = window.SuiTingPlatform || {};
    if (P.isWeb) {
      try {
        const rp = await fetch('./__proxy?url=' + encodeURIComponent(String(url)), { cache: 'no-store' });
        const fin = (rp && rp.headers && (rp.headers.get('X-ST-Final-Url') || rp.headers.get('x-st-final-url'))) || '';
        let hit = pick(fin);
        if (!hit && rp && rp.url) hit = pick(rp.url);
        if (!hit) { try { const t = await rp.text(); hit = pick((t.match(/BV[0-9A-Za-z]{10}/) || [])[0] || ''); } catch (_) {} }
        if (hit) return hit;
      } catch (_) {}
    }
    try {
      const r = await fetch(String(url), { method: 'GET', redirect: 'follow', cache: 'no-store' });
      let hit = pick(r && r.url);
      if (!hit) { try { const t = await r.text(); hit = pick((t.match(/BV[0-9A-Za-z]{10}/) || [])[0] || ''); } catch (_) {} }
      if (hit) return hit;
    } catch (_) {}
    try {
      const html = await biliFetchText(String(url));
      const hit = pick((String(html).match(/BV[0-9A-Za-z]{10}/) || [])[0] || '');
      if (hit) return hit;
    } catch (_) {}
    return null;
  }
  async function biliFetchJson(url) {
    const txt = await biliFetchText(url);
    const clean = String(txt || '').replace(/^\uFEFF/, '').trim();
    if (!clean || clean.charAt(0) === '<') throw new Error('B 站接口返回异常');
    try { return JSON.parse(clean); } catch (_) {
      const m = clean.match(/^[\w$.]+\((.*)\)\s*;?\s*$/s);
      if (m) { try { return JSON.parse(m[1]); } catch (_2) {} }
      throw new Error('B 站接口返回异常');
    }
  }
  function biliAudioLabel(a, kind) {
    const bw = Number(a && a.bandwidth) || 0;
    const mt = String((a && (a.mimeType || a.codecs)) || '');
    if (kind === 'flac' || /flac/i.test(mt)) return 'B站 FLAC 无损';
    if (bw >= 900000) return 'B站 Hi-Res';
    if (bw >= 280000) return 'B站 320K';
    if (bw >= 180000) return 'B站 192K';
    return 'B站音频';
  }
  async function biliPlayUrl(bvid, cid) {
    const base = 'https://api.bilibili.com/x/player/playurl?bvid=' + encodeURIComponent(bvid) + '&cid=' + encodeURIComponent(String(cid));
    // V1.5.5：按 B 站 Hi-Res 视频逻辑请求最高规格（fnval=4048 同时要 DASH + 4K + 杜比 + 8K + FLAC），
    // 未登录/普通视频没有 FLAC 时自动退回最高码率 AAC；有 FLAC 无损优先用 FLAC。
    let d = null;
    for (const extra of ['&qn=127&fnval=4048&fnver=0&fourk=1&try_look=1', '&qn=80&fnval=16&fnver=0&fourk=1']) {
      try {
        const r = await biliFetchJson(base + extra);
        if (r && Number(r.code) === 0 && r.data) { d = r.data; break; }
      } catch (_) {}
    }
    if (d && d.dash) {
      const streams = [];
      const addStream = (a, kind) => {
        if (!a) return;
        if (Array.isArray(a)) { a.forEach((x) => addStream(x, kind)); return; }
        const u = a.baseUrl || a.base_url || a.url;
        if (!u) return;
        const urls = [];
        const pushU = (x) => { const uu = String(x || '').replace(/^http:\/\//i, 'https://'); if (uu && urls.indexOf(uu) < 0) urls.push(uu); };
        pushU(u);
        const backups = a.backupUrl || a.backup_url || [];
        if (Array.isArray(backups)) backups.forEach(pushU);
        streams.push({ url: urls[0], urls: urls, bandwidth: Number(a.bandwidth) || 0, kind: kind, label: biliAudioLabel(a, kind) });
      };
      if (d.dash.flac) addStream(d.dash.flac.audio || d.dash.flac, 'flac');
      if (Array.isArray(d.dash.audio)) addStream(d.dash.audio, 'aac');
      if (d.dash.dolby) addStream(d.dash.dolby.audio || d.dash.dolby, 'dolby');
      const rank = (x) => (x.kind === 'flac' ? 3 : (x.kind === 'aac' ? 2 : 1));
      streams.sort((a, b) => (rank(b) - rank(a)) || (b.bandwidth - a.bandwidth));
      if (streams.length) {
        const best = streams[0];
        return { url: best.url, urls: best.urls, qualityTag: best.label };
      }
    }
    const r2 = await biliFetchJson(base + '&qn=64&fnval=0&platform=html5&high_quality=1');
    const d2 = r2 && r2.data;
    const durl = (d2 && Array.isArray(d2.durl) && d2.durl[0]) ? d2.durl[0] : null;
    if (durl && (durl.url || durl.base_url)) {
      const u = String(durl.url || durl.base_url).replace(/^http:\/\//i, 'https://');
      return { url: u, urls: [u], qualityTag: 'B站音频' };
    }
    throw new Error('这首 B 站音频暂时解析不到，可能视频已下架或需要登录');
  }
  function cleanBiliSongTitle(rawTitle) {
    let s = String(rawTitle || '').trim().replace(/^\s*\d{1,4}\s*[.、．\-_)）]\s*/, '').trim();
    const book = s.match(/《([^《》]{1,60})》/);
    if (book && book[1].trim()) return book[1].trim();
    s = s.replace(/^[【\[][^】\]]{0,80}[】\]]\s*/, '').trim();
    s = s.replace(/^(?:4K|8K|Hi-?Res|无损|高音质|超清|高清|官方|MV)\s*[-|丨·]?\s*/i, '').trim();
    return s || String(rawTitle || '').trim();
  }
  async function biliResolveAudio(bvid, page) {
    const pl = await biliFetchJson('https://api.bilibili.com/x/player/pagelist?bvid=' + encodeURIComponent(bvid));
    if (!pl || pl.code !== 0 || !Array.isArray(pl.data) || !pl.data.length) {
      throw new Error(pl && pl.message ? ('B 站解析失败：' + pl.message) : 'B 站视频不存在或已下架');
    }
    let pg = pl.data.find((x) => Number(x.page) === Number(page)) || pl.data[0];
    const cid = Number(pg.cid);
    if (!cid) throw new Error('B 站视频分 P 信息异常');
    let rawPart = String(pg.part || '').trim();
    rawPart = rawPart.replace(/^\s*\d{1,4}\s*[.、．\-_)）]\s*/, '').trim();
    let title = rawPart || ('B 站音频 ' + bvid);
    let artist = '哔哩哔哩';
    const dm = title.match(/^(.{1,60}?)\s*[-–—]\s*([^-–—]{1,30})$/);
    if (dm) { title = dm[1].trim(); artist = dm[2].trim(); }
    // V1.5.4：从「【4K|Hi-Res...】《战无不胜》- 陈小春」这类视频分 P 标题里提取真正的歌名
    title = cleanBiliSongTitle(title) || title;
    const cover = (typeof S.toHttps === 'function') ? S.toHttps(String(pg.first_frame || '')) : String(pg.first_frame || '');
    let videoTitle = '', ownerName = '', videoDesc = '', tname = '', tags = [];
    try {
      const v = await biliFetchJson('https://api.bilibili.com/x/web-interface/view?bvid=' + encodeURIComponent(bvid));
      if (v && Number(v.code) === 0 && v.data) {
        videoTitle = String(v.data.title || '');
        ownerName = String((v.data.owner && v.data.owner.name) || '');
        // V1.5.17：简介里常写「BGM：歌名 - 歌手」，用于识别歌名并去网易云匹配歌词
        videoDesc = String(v.data.desc || '');
        tname = String(v.data.tname || '');
      }
    } catch (_) {}
    // V1.5.19：用视频标题/简介/分 P 综合识别真正的歌名与歌手，修正「歌手 - 歌名」分 P 被当成「歌名 - 歌手」的问题
    let parsed = null;
    try {
      parsed = S.parseBiliSongMeta({ videoTitle: videoTitle, part: String(pg.part || ''), desc: videoDesc, owner: ownerName, tags: tags, fallbackTitle: title, fallbackArtist: artist });
    } catch (_) { parsed = null; }
    if (videoTitle && (!parsed || !parsed.artist)) {
      try {
        const tg = await biliFetchJson('https://api.bilibili.com/x/tag/archive/tags?bvid=' + encodeURIComponent(bvid));
        if (tg && Number(tg.code) === 0 && Array.isArray(tg.data)) {
          tags = tg.data.map(function (x) { return String((x && x.tag_name) || '').trim(); }).filter(Boolean).slice(0, 20);
          if (tags.length) parsed = S.parseBiliSongMeta({ videoTitle: videoTitle, part: String(pg.part || ''), desc: videoDesc, owner: ownerName, tags: tags, fallbackTitle: title, fallbackArtist: artist });
        }
      } catch (_) {}
    }
    if (parsed && parsed.confident) {
      if (parsed.title) title = parsed.title;
      if (parsed.artist) artist = parsed.artist;
    }
    const pu = await biliPlayUrl(bvid, cid);
    return { bvid: bvid, cid: cid, page: Number(pg.page) || Number(page) || 1, part: String(pg.part || ''), title: title, artist: artist, cover: cover, duration: Number(pg.duration) || 0, url: pu.url, urls: pu.urls || [pu.url], qualityTag: pu.qualityTag || 'B站音频', videoTitle: videoTitle, owner: ownerName, desc: videoDesc, tname: tname, tags: tags };
  }
  async function importBilibili(target, setStatus) {
    let info;
    try { info = await biliResolveAudio(target.bvid, target.page || 1); } catch (e) { const msg = String((e && e.message) || e || ''); if (/^BILI_HTTP_/.test(msg)) throw new Error('B 站接口暂时拒绝请求（' + msg.replace('BILI_HTTP_', 'HTTP ') + '），请稍后重试'); throw e; }
    const bili = { bvid: info.bvid, cid: info.cid, page: info.page, part: info.part, title: info.title, artist: info.artist, coverUrl: info.cover, duration: info.duration, url: info.url, urls: info.urls || [info.url], qualityTag: info.qualityTag, urlAt: Date.now(), videoTitle: info.videoTitle || '', owner: info.owner || '', desc: info.desc || '', tname: info.tname || '', tags: info.tags || [] };
    const cand = {
      source: 'bilibili', sourceId: info.bvid + ':' + info.cid, title: info.title, artist: info.artist,
      album: '哔哩哔哩 · ' + info.bvid, coverUrl: info.cover, duration: info.duration,
      audioUrl: info.url, qualityTag: info.qualityTag || 'B站音频', preview: false,
      meta: { bvid: info.bvid, cid: info.cid, page: info.page, part: info.part, urls: info.urls || [info.url], urlAt: Date.now(), bili: bili }
    };
    // V1.5.4：B 站导入的曲目使用独立 id（bili:bvid:cid），与汽水/网易云/QQ 同曲完全分开，互不抢占
    const biliId = 'bili:' + info.bvid + ':' + String(info.cid || '');
    let existingBili = null;
    try {
      Object.keys(state.remote || {}).forEach((id) => {
        const x = state.remote[id];
        if (x && x.bili && x.bili.bvid === info.bvid && String(x.bili.cid || '') === String(info.cid || '')) existingBili = x;
      });
    } catch (_) {}
    const t = existingBili || candToTrack(cand, biliId);
    if (t) {
      // V1.5.17：已经通过歌词匹配回写过真实歌名/歌手的曲目，重复导入时不要把标题又覆盖回「1080P 高清 / 哔哩哔哩」
      const keepAutoMatched = !!(existingBili && existingBili.lyricMatch && existingBili.lyricMatch.exactTitle && existingBili.lyricMatch.parsedTitle);
      if (keepAutoMatched) {
        bili.title = existingBili.title || bili.title;
        bili.artist = existingBili.artist || bili.artist;
      }
      t.bili = bili; t.source = 'bilibili'; t.sourceName = '哔哩哔哩';
      // 重新导入同一分 P 时顺便把旧版带【4K…】装饰的标题更新成真正的歌名
      if (info.title && !keepAutoMatched) t.title = info.title;
      if (info.artist && !keepAutoMatched) t.artist = info.artist;
      t.duration = Number(info.duration) || t.duration || 0;
      t.audioUrl = info.url; t.qualityTag = cand.qualityTag; t._qualityWant = state.quality; t._resolvedAt = Date.now();
      const c = (t.candidates || []).find((x) => x.source === 'bilibili');
      if (c) {
        c.bili = bili; c.title = t.title; c.artist = t.artist; c.duration = Number(info.duration) || c.duration || 0;
        c.audioUrl = info.url; c.qualityTag = cand.qualityTag;
        c.meta = Object.assign({}, c.meta || {}, { bvid: info.bvid, cid: info.cid, page: info.page, part: info.part, urls: info.urls || [info.url], urlAt: Date.now(), bili: bili });
      }
      // V1.5.4：B 站导入的音乐只认 B 站音频，清掉可能因同曲合并带进来的汽水/网易云/QQ 候选
      t.candidates = (t.candidates || []).filter((x) => x && x.source === 'bilibili');
      t.activeCandidateIndex = 0;
      t._biliFixedSource = true;
      if (!t.coverUrl && info.cover) t.coverUrl = info.cover;
    }
    if (setStatus) setStatus('已识别 B 站第 ' + info.page + ' P：' + info.title + ' - ' + info.artist);
    return t;
  }
  function biliBlobFromData(data) {
    try {
      if (!data) return null;
      if (typeof Blob !== 'undefined' && data instanceof Blob) return data.size > 1024 ? data : null;
      if (typeof ArrayBuffer !== 'undefined') {
        if (data instanceof ArrayBuffer) { const b = new Blob([data], { type: 'audio/mp4' }); return b.size > 1024 ? b : null; }
        if (ArrayBuffer.isView && ArrayBuffer.isView(data)) { const b = new Blob([data.buffer], { type: 'audio/mp4' }); return b.size > 1024 ? b : null; }
      }
      if (typeof data === 'object') {
        if (data.type === 'Buffer' && Array.isArray(data.data)) { const b = new Blob([new Uint8Array(data.data)], { type: 'audio/mp4' }); return b.size > 1024 ? b : null; }
        if (typeof data.base64 === 'string') data = data.base64;
        else if (typeof data.data === 'string') data = data.data;
        else return null;
      }
      if (typeof data === 'string') {
        let str = data.trim();
        const m = str.match(/^data:[^;]+;base64,([\s\S]*)$/);
        if (m) str = m[1];
        str = str.replace(/\s+/g, '');
        if (str.length > 1500) {
          try {
            const bin = atob(str);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const b = new Blob([bytes], { type: 'audio/mp4' });
            if (b.size > 1024) return b;
          } catch (_) {}
        }
      }
    } catch (_) {}
    return null;
  }
  async function biliFetchBlob(url) {
    const C = window.Capacitor;
    const hdrs = Object.assign({}, biliHeaders(url), { 'Range': 'bytes=0-' });
    const tries = [];
    if (C && typeof C.nativePromise === 'function') {
      tries.push(() => C.nativePromise('CapacitorHttp', 'request', { url: String(url), method: 'GET', headers: hdrs, responseType: 'blob' }));
      tries.push(() => C.nativePromise('CapacitorHttp', 'request', { url: String(url), method: 'GET', headers: hdrs, responseType: 'arraybuffer' }));
    }
    if (C && C.Plugins && C.Plugins.CapacitorHttp && typeof C.Plugins.CapacitorHttp.get === 'function') {
      tries.push(() => C.Plugins.CapacitorHttp.get({ url: String(url), headers: hdrs, responseType: 'blob' }));
      tries.push(() => C.Plugins.CapacitorHttp.get({ url: String(url), headers: hdrs, responseType: 'arraybuffer' }));
    }
    for (let i = 0; i < tries.length; i++) {
      try {
        const r = await tries[i]();
        if (r && r.status >= 200 && r.status < 300 && r.data != null) {
          const b = biliBlobFromData(r.data);
          if (b) return b;
        }
      } catch (_) {}
    }
    try {
      const rf = await fetch(String(url), { cache: 'no-store' });
      if (rf && rf.ok) { const b = await rf.blob(); if (b && b.size > 1024) return b; }
    } catch (_) {}
    const P = window.SuiTingPlatform || {};
    if (P.isWeb) {
      try {
        const rp = await fetch('./__proxy?url=' + encodeURIComponent(String(url)), { cache: 'no-store' });
        if (rp && rp.ok) { const b = await rp.blob(); if (b && b.size > 1024) return b; }
      } catch (_) {}
    }
    throw new Error('BILI_BLOB_FAILED');
  }
  async function refreshBiliTrack(track) {
    const b = track && track.bili;
    if (!b || !b.bvid || !b.cid) return '';
    const pu = await biliPlayUrl(b.bvid, b.cid);
    b.url = pu.url; b.urls = pu.urls || [pu.url]; b.urlAt = Date.now(); b.qualityTag = pu.qualityTag || b.qualityTag || 'B站音频';
    const cand = (track.candidates || []).find((c) => c.source === 'bilibili');
    if (cand) { cand.audioUrl = pu.url; cand.qualityTag = b.qualityTag; cand.meta = Object.assign({}, cand.meta || {}, { urls: b.urls, urlAt: Date.now(), bili: b }); }
    track.audioUrl = pu.url; track.qualityTag = b.qualityTag; track._qualityWant = state.quality; track._resolvedAt = Date.now(); track.preview = false;
    return pu.url;
  }
  async function cacheBiliTrack(track, opts) {
    opts = opts || {};
    if (!track || !track.bili) return false;
    if (track._biliCachedUrl) return true;
    const P = window.SuiTingPlatform || {};
    if (!P.webDl || !P.webDl.save) return false;
    if (track._biliCaching) return track._biliCaching;
    track._biliCaching = (async () => {
      let nativeOk = false;
      try {
        let url = track.bili.url || track.audioUrl;
        if (!url || !track.bili.urlAt || (Date.now() - Number(track.bili.urlAt) > 20 * 60 * 1000)) {
          try { url = await refreshBiliTrack(track); } catch (_) {}
        }
        if (!url) throw new Error('NO_BILI_URL');
        // 安卓：先交给原生 DownloadManager 落盘到手机本地，作为 IndexedDB 缓存失败时的兜底
        if (window.AndroidNative && typeof window.AndroidNative.download === 'function' && !track.biliNativeSaved) {
          try {
            const meta = JSON.stringify({ title: String(track.title || 'B站音频'), artist: String(track.artist || ''), cover: String(track.coverUrl || ''), source: 'bilibili', kind: 'audio' });
            const r = String(window.AndroidNative.download(String(url), String((track.title || 'B站音频') + (track.artist ? ' - ' + track.artist : '')), 'https://www.bilibili.com/', meta) || '');
            if (r.indexOf('ok') === 0) { track.biliNativeSaved = true; nativeOk = true; }
          } catch (_) {}
        }
        try {
          const urlList = [];
          const pushUrl = (x) => { const u = String(x || ''); if (u && urlList.indexOf(u) < 0) urlList.push(u); };
          pushUrl(url);
          (track.bili.urls || []).forEach(pushUrl);
          if (track.biliCacheUrls) track.biliCacheUrls.forEach(pushUrl);
          let blob = null, lastErr = null;
          for (let ui = 0; ui < urlList.length && !blob; ui++) {
            try { blob = await biliFetchBlob(urlList[ui]); } catch (e) { lastErr = e; }
          }
          if (!blob || blob.size < 1024) throw (lastErr || new Error('EMPTY_BILI_BLOB'));
          const rec = await P.webDl.save(blob, { title: String(track.title || 'B站音频'), artist: String(track.artist || ''), cover: String(track.coverUrl || ''), source: 'bilibili', kind: 'audio' });
          track.biliCacheId = rec && rec.id;
          track.biliCacheAt = Date.now(); track.biliCacheSize = blob.size;
          try { track._biliCachedUrl = URL.createObjectURL(blob); } catch (_) {}
          track.subtitle = 'B 站音频 · 已存本地缓存';
          schedulePersist();
          try { if (state.view === 'mine') renderMine(); } catch (_) {}
          if (!opts.quiet) toast('已下载并保存到本地缓存，视频下架也能听');
          return true;
        } catch (blobErr) {
          if (nativeOk) {
            track.subtitle = 'B 站音频 · 已保存到手机本地';
            schedulePersist();
            try { if (state.view === 'mine') renderMine(); } catch (_) {}
            // V1.5.5：原生下载先落盘后轮询拿到本地文件路径，立刻可离线播放，不再等 6 秒后才回填
            const nu = await waitNativeBiliDownload(track, 8000);
            if (nu) { schedulePersist(); return true; }
            setTimeout(async () => {
              try {
                const nu2 = await findNativeBiliDownload(track);
                if (nu2 && !track._biliCachedUrl) { track._biliCachedUrl = nu2; schedulePersist(); }
              } catch (_) {}
            }, 6000);
            if (!opts.quiet) toast('已保存到手机本地，视频下架也能听');
            return true;
          }
          throw blobErr;
        }
      } catch (e) {
        if (!opts.quiet) toast('音频已加入，本地缓存会自动重试');
        return false;
      } finally { track._biliCaching = null; }
    })();
    return track._biliCaching;
  }
  async function findNativeBiliDownload(track) {
    try {
      if (!(window.AndroidNative && typeof window.AndroidNative.listDownloads === 'function')) return '';
      const raw = window.AndroidNative.listDownloads();
      const arr = JSON.parse(String(raw || '[]'));
      if (!Array.isArray(arr)) return '';
      const hit = arr.find((x) => x && x.ready && String(x.title || '') === String(track.title || '') && (!x.artist || String(x.artist) === String(track.artist || '')));
      if (hit && hit.path) return localFileUrl(hit.path);
    } catch (_) {}
    return '';
  }
  async function waitNativeBiliDownload(track, timeoutMs) {
    const end = Date.now() + (timeoutMs || 8000);
    while (Date.now() < end) {
      const nu = await findNativeBiliDownload(track);
      if (nu) { track._biliCachedUrl = nu; return nu; }
      await new Promise((r) => setTimeout(r, 500));
    }
    return '';
  }
  async function hydrateBiliCache() {
    const P = window.SuiTingPlatform || {};
    let items = [];
    if (P.webDl && P.webDl.list) { try { items = await P.webDl.list(); } catch (_) { items = []; } }
    if (!Array.isArray(items)) items = [];
    const byId = {};
    items.forEach((it) => { const id = String(it.path || '').replace(/^web:/, ''); if (id) byId[id] = it; });
    const biliTracks = [];
    Object.keys(state.remote || {}).forEach((id) => {
      const t = state.remote[id];
      if (!t || t.isLocal) return;
      const c = (t.candidates || []).find((x) => x.source === 'bilibili' && x.meta && x.meta.bili);
      if (c && (!t.bili)) t.bili = c.meta.bili;
      if (!t.bili) return;
      // V1.5.4：老版本可能把汽水试听候选合并进了 B 站曲目 —— 启动时纠正回纯 B 站音频
      t.source = 'bilibili'; t.sourceName = '哔哩哔哩';
      // V1.5.5：清掉旧版占位歌词（如「纯音乐，请欣赏」），让歌词重新严格匹配
      try {
        if (t.lyrics && t.lyrics.length && S.lyricContentCheck && !S.lyricContentCheck(t.lyrics).ok) { t.lyrics = []; t.lyricsState = ''; }
      } catch (_) {}
      if (Array.isArray(t.candidates) && t.candidates.some((x) => x && x.source !== 'bilibili')) {
        t.candidates = t.candidates.filter((x) => x && x.source === 'bilibili');
        t.activeCandidateIndex = 0;
      }
      // 老版本把「【4K|Hi-Res…】《战无不胜》」整段当歌名：启动时清理成真正的歌名
      try {
        if (/[【《]/.test(String(t.title || '')) || /[【《]/.test(String(t.bili.title || ''))) {
          const cleanT = cleanBiliSongTitle(t.bili.title || t.title);
          if (cleanT) {
            t.title = cleanT; t.bili.title = cleanT;
            (t.candidates || []).forEach((c) => { if (c && c.source === 'bilibili') c.title = cleanT; });
          }
        }
      } catch (_) {}
      biliTracks.push(t);
      let rec = t.biliCacheId ? byId[String(t.biliCacheId)] : null;
      if (!rec) {
        rec = items.find((it) => it.source === 'bilibili' && it.title === t.title && (it.artist || '') === (t.artist || ''));
        if (rec) t.biliCacheId = String(rec.path || '').replace(/^web:/, '');
      }
      if (rec && rec.blobUrl) {
        t._biliCachedUrl = rec.blobUrl;
        if (t.subtitle !== 'B 站音频 · 已存本地缓存') t.subtitle = 'B 站音频 · 已存本地缓存';
      }
    });
    if (biliTracks.length && window.AndroidNative && typeof window.AndroidNative.listDownloads === 'function') {
      for (let i = 0; i < biliTracks.length; i++) {
        const t = biliTracks[i];
        if (t._biliCachedUrl) continue;
        const nu = await findNativeBiliDownload(t);
        if (nu) { t._biliCachedUrl = nu; t.biliNativeSaved = true; if (t.subtitle !== 'B 站音频 · 已存本地缓存') t.subtitle = 'B 站音频 · 已保存到手机本地'; }
      }
    }
    // V1.5.4：老版本里因被误识别成汽水而没下载成功的 B 站曲目，启动后自动补存到本地缓存
    const needCache = biliTracks.filter((t) => !t._biliCachedUrl && !t.biliCacheId && !t.biliNativeSaved);
    if (needCache.length) {
      setTimeout(() => {
        needCache.slice(0, 2).forEach((t) => {
          if (t._biliCachedUrl || t.biliCacheId || t._biliCaching) return;
          try { cacheBiliTrack(t, { quiet: true }); } catch (_) {}
        });
      }, 1500);
    }
  }
  function detectShareTarget(rawInput) {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) return { mode: 'empty' };
    const lines = trimmed.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    // V1.5.10：随听自己的歌单分享链接（https://miaomiao6163.github.io/suiting-music/#p=短码 或 #pd=压缩包）
    const shareHash = trimmed.match(/#(p|pd)=([A-Za-z0-9_\-]+)/i);
    if (shareHash && (/suiting-music|github\.io\/suiting-music|localhost|127\.0\.0\.1|suiting\.test/i.test(trimmed) || /^#(?:p|pd)=/i.test(trimmed))) {
      return { mode: 'suiting_share', sub: shareHash[1].toLowerCase() === 'pd' ? 'inline' : 'id', id: shareHash[2] };
    }
    let urlMatch = trimmed.match(/https?:\/\/[^\s<>"']+/i);
    if (urlMatch) {
      let url = urlMatch[0].replace(/[),.;!?，。；！？】》」]+$/, '');
      // 复制文案里链接常直接跟着中文（没空格）→ 截掉中文部分
      url = url.replace(/[\u3000-\u9fff\uff00-\uffef【】《》「」『』].*$/, '');
      url = url.replace(/[@#]+$/, '').replace(/[),.;!?@，。；！？、]+$/, '');
      const dp = url.match(/^https?:\/\/dpaste\.com\/([A-Za-z0-9]{4,})(?:\.txt)?\/?(?:[?#].*)?$/i);
      if (dp) return { mode: 'suiting_share', sub: 'id', id: dp[1] };
      if (/163cn\.tv|c6\.y\.qq\.com|qishui\.douyin\.com\/s\/|v\.douyin\.com|iesdouyin\.com|douyin\.com\/s\//i.test(url)) return { mode: 'short_url', url };
      if (/163\.com|music\.163\.com/i.test(url)) {
        const m = url.match(/[?&#/]id=(\d+)/i) || url.match(/\/playlist\/(\d+)/i);
        if (m) return { mode: 'netease', id: m[1] };
      }
      if (/y\.qq\.com|i\.y\.qq\.com/i.test(url)) {
        const m = url.match(/[?&#](?:id|disstid)=(\d+)/i) || url.match(/\/playlist\/(\d+)/i);
        if (m) return { mode: 'qq', id: m[1] };
        const sm = url.match(/[?&#]songid=(\w+)/i);
        if (sm) return { mode: 'qq_song', id: sm[1] };
      }
      if (/b23\.tv\//i.test(url)) return { mode: 'bili_short', url };
      const bv = url.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i) || url.match(/[?&]bvid=(BV[0-9A-Za-z]+)/i);
      if (bv) {
        const pm = url.match(/[?&]p=(\d+)/i);
        return { mode: 'bilibili', bvid: bv[1], page: pm ? Math.max(1, parseInt(pm[1], 10) || 1) : 1 };
      }
      if (/douyin\.com|qishui\.com/i.test(url)) {
        const tm = url.match(/track_id=(\d+)/i) || url.match(/\/track\/(\d+)/i);
        if (tm) return { mode: 'qishui_song', id: tm[1] };
        const m = url.match(/[?&#](?:playlist_id|id)=(\d+)/i) || url.match(/\/playlist\/(\d+)/i);
        if (m) return { mode: 'qishui', id: m[1] };
      }
      return { mode: 'unknown_url', url };
    }
    // 没有 http 前缀的裸链接（如 qishui.douyin.com/s/xxxx/、b23.tv/xxxx）也认
    const bare = trimmed.match(/(?:[\w-]+\.)+(?:com|cn|tv|net|link)\/[^\s<>"'\u4e00-\u9fff]*/i);
    if (bare && (/qishui|douyin|163|y\.qq|b23\.tv|bilibili\.com/i.test(bare[0]))) return detectShareTarget('https://' + bare[0].replace(/^\/+/, '').replace(/[),.;!?]+$/, ''));
    if (lines.length === 1 && /^(?:netease|wy|qq|tx|qishui|qs)[:：](\d{4,})$/i.test(lines[0])) {
      const m = lines[0].match(/^(netease|wy|qq|tx|qishui|qs)[:：](\d{4,})$/i);
      const p = m[1].toLowerCase();
      return { mode: (p === 'wy' || p === 'netease') ? 'netease' : ((p === 'tx' || p === 'qq') ? 'qq' : 'qishui'), id: m[2] };
    }
    if (lines.length === 1 && /^\d{5,}$/.test(lines[0])) return { mode: 'netease', id: lines[0] };
    return { mode: 'text', lines };
  }

  function candToTrack(c, forcedId) {
    if (!c || !c.title) return null;
    if (S.isBadSourceText && (S.isBadSourceText(c.title) || S.isBadSourceText(c.artist))) return null;
    let id = forcedId || S.trackId(c.title, c.artist, c.album || '');
    let existing = state.remote[id];
    // V1.5.4：来源隔离 —— B 站音频与汽水/网易云/QQ 音频即使歌名歌手相同也各自保留独立曲目，绝不互相合并/顶替
    if (existing && !forcedId) {
      const existingIsBili = !!(existing.bili || existing.source === 'bilibili' || (existing.candidates || []).some((x) => x && x.source === 'bilibili'));
      const incomingIsBili = c.source === 'bilibili';
      if (existingIsBili !== incomingIsBili) {
        id = incomingIsBili
          ? ('bili:' + ((c.meta && c.meta.bvid) || '') + ':' + String((c.meta && c.meta.cid) || ''))
          : (id + ':' + String(c.source || 'other') + ':' + String(c.sourceId || Date.now().toString(36)));
        existing = state.remote[id];
      }
    }
    if (existing) {
      if (c.source && !(existing.candidates || []).some((x) => x.source === c.source)) {
        (existing.candidates || (existing.candidates = [])).push(c);
      }
      return existing;
    }
    const t = {
      id, title: c.title, artist: c.artist || '未知歌手', subtitle: c.album || '',
      coverUrl: c.coverUrl || '', duration: c.duration || 0,
      source: c.source, sourceName: S.SOURCE_LABELS[c.source] || c.source, isRemote: true,
      candidates: [c], activeCandidateIndex: 0, audioUrl: '', qualityTag: '', preview: false
    };
    state.remote[id] = t;
    return t;
  }

  function videoCandToTrack(v) {
    if (!v || !v.meta || !v.meta.vid) return null;
    const id = 'vid:' + v.meta.vid;
    const existing = state.remote[id];
    if (existing) return existing;
    const t = {
      id: id, title: v.title || '汽水音乐 · 视频', artist: v.artist || '汽水音乐',
      subtitle: '汽水视频', coverUrl: v.coverUrl || '', duration: v.duration || 0,
      source: 'qishui', sourceName: '汽水音乐', isRemote: true, isVideo: true,
      videoUrl: v.meta.videoUrl || S.qishuiVideoPlayUrl(v.meta.vid),
      candidates: [], activeCandidateIndex: 0, audioUrl: '', qualityTag: '', preview: false
    };
    state.remote[id] = t;
    return t;
  }

  async function fetchNeteasePlaylist(id) {
    try {
      const d = await httpJSON(GD_BASE + '?' + new URLSearchParams({ types: 'playlist', id: String(id) }), {}, 10000);
      const pl = d && d.playlist;
      if (pl && Array.isArray(pl.tracks) && pl.tracks.length) {
        return pl.tracks.map((t) => {
          const artist = Array.isArray(t.ar) ? t.ar.map((a) => a.name).filter(Boolean).join(' / ') : (Array.isArray(t.artists) ? t.artists.map((a) => a.name).filter(Boolean).join(' / ') : '未知歌手');
          return {
            source: 'netease', sourceId: String(t.id), title: t.name || '未知曲目', artist: artist || '未知歌手',
            album: (t.al && t.al.name) || (t.album && t.album.name) || '',
            coverUrl: S.toHttps((t.al && t.al.picUrl) || (t.album && t.album.picUrl) || ''),
            duration: Math.round((t.dt || t.duration || 0) / 1000) || 0,
            audioUrl: '', meta: { urlId: String(t.id), picId: (t.al && (t.al.pic_str || String(t.al.pic || ''))) || '', lyricId: String(t.id) }
          };
        });
      }
    } catch (_) {}
    const list = await httpJSON(METING_BASE + '?' + new URLSearchParams({ type: 'playlist', id: String(id), server: 'netease' }), {}, 10000);
    if (!Array.isArray(list) || !list.length) throw new Error('未能解析该网易云歌单（可能为私密歌单）');
    const out = [];
    list.forEach((x) => {
      const tid = (String(x.url || '').match(/[?&]id=([^&]+)/) || [])[1] || '';
      if (!tid) return;
      out.push({
        source: 'netease', sourceId: tid, title: x.name || x.title || '未知曲目', artist: x.artist || x.author || '未知歌手',
        album: '', coverUrl: S.toHttps(x.pic || ''), duration: 0, audioUrl: '', meta: { urlId: tid, picId: '', lyricId: tid }
      });
    });
    if (!out.length) throw new Error('未能解析该网易云歌单');
    return out;
  }

  async function fetchQQPlaylist(id) {
    const list = await httpJSON(METING_BASE + '?' + new URLSearchParams({ type: 'playlist', id: String(id), server: 'tencent' }), {}, 10000);
    if (!Array.isArray(list) || !list.length) throw new Error('未能解析该 QQ 音乐歌单（请确认为公开歌单）');
    const out = [];
    list.forEach((x) => {
      const mid = (String(x.url || '').match(/[?&]id=([^&]+)/) || [])[1] || '';
      if (!mid) return;
      out.push({
        source: 'qq', sourceId: mid, title: x.name || x.title || '未知曲目', artist: x.artist || '未知歌手',
        album: '', coverUrl: S.toHttps(x.pic || ''), duration: 0, audioUrl: '', meta: { mid }
      });
    });
    if (!out.length) throw new Error('未能解析该 QQ 音乐歌单');
    return out;
  }

  async function fetchQishuiPlaylist(id) {
    // 1) 开放平台 playlist/detail
    try {
      const det = await S.qishuiPlaylistDetail(String(id), 300);
      if (det && Array.isArray(det.tracks) && det.tracks.length) return det.tracks;
    } catch (_) {}
    // 2) 公开分享页 SSR 数据（「我的喜欢」这类歌单走这里）
    try {
      const sh = await S.qishuiPlaylistShareDetail(String(id), 300);
      if (sh && Array.isArray(sh.tracks) && sh.tracks.length) return sh.tracks;
    } catch (_) {}
    throw new Error('未能解析该汽水歌单（可能为私密歌单，或链接不完整）');
  }

  function detectFromShortHtml(html) {
    const plain = String(html || '').replace(/\\u002F/g, '/').replace(/\\u0026/g, '&').replace(/\\\//g, '/');
    const m = plain.match(/qishui\/share\/(track|playlist)[^"'<>\\]*?[?&](track_id|playlist_id)=(\d+)/i);
    if (m) return m[1].toLowerCase() === 'track' ? { mode: 'qishui_song', id: m[3] } : { mode: 'qishui', id: m[3] };
    const t = plain.match(/qishui\/share\/track[^"'<>\\]*?track_id=(\d+)/i);
    if (t) return { mode: 'qishui_song', id: t[1] };
    const p = plain.match(/qishui\/share\/playlist[^"'<>\\]*?playlist_id=(\d+)/i);
    if (p) return { mode: 'qishui', id: p[1] };
    const anyPl = plain.match(/playlist_id=(\d{10,})/);
    if (anyPl) return { mode: 'qishui', id: anyPl[1] };
    const anyTr = plain.match(/track_id=(\d{10,})/);
    if (anyTr) return { mode: 'qishui_song', id: anyTr[1] };
    return null;
  }

  async function parseTextTracks(lines, setStatus) {
    const out = [];
    const seen = new Set();
    // V1.5.10：取消 60 首上限（旧版超过 60 首就静默停止，导致 210 首歌单只导入 60 多首）；并跳过分享文案里的标题/说明行
    const maxLines = Math.min(lines.length, 3000);
    for (let i = 0; i < maxLines && out.length < 3000; i++) {
      const raw = lines[i].replace(/^\d+\s*[.、)\]]\s*/, '').trim();
      if (!raw) continue;
      if (/^…+\s*[（(]还有\s*\d+\s*首[）)]$/.test(raw) || /^——.*复制这段文字/.test(raw) || /^我在随听音乐分享歌单/.test(raw) || /^（空歌单）$/.test(raw) || /^歌单｜/.test(raw)) continue;
      if (setStatus) setStatus('正在匹配 ' + (i + 1) + ' / ' + lines.length + '：' + raw.slice(0, 22));
      let title = raw, artist = '';
      const parts = raw.split(/\s*[-—–|]\s*/);
      if (parts.length > 1) { title = parts[0].trim(); artist = parts.slice(1).join(' ').trim(); }
      let merged = [];
      try { merged = await S.searchAllMerged(raw, 6); } catch (_) { merged = []; }
      if (!merged.length && artist) { try { merged = await S.searchAllMerged(title, 6); } catch (_) { merged = []; } }
      if (!merged.length) continue;
      const tk = S.foldText(title);
      let hit = merged.find((t) => S.foldText(t.title) === tk && (!artist || S.foldText(t.artist).includes(S.foldText(artist).split(' ')[0])));
      if (!hit) hit = merged.find((t) => S.foldText(t.title) === tk);
      if (!hit) hit = merged[0];
      if (!hit || seen.has(hit.id)) continue;
      seen.add(hit.id);
      out.push(hit);
    }
    return out;
  }

  // V1.0.7：短链展开（汽水 qishui.douyin.com/s/xxx、网易云 163cn.tv、QQ c6.y.qq.com、抖音 v.douyin.com）
  // 真机 WebView 里 fetch 被 CapacitorHttp 接管，302 的 Location 头可能拿不到 → 多通道依次尝试：
  //   ① 页面 fetch（follow）  ② CapacitorHttp 原生 GET  ③ httpText  ④ fetch(manual) 只取 Location
  // 拿到 location / 最终地址 / 正文任意一种能定位 playlist_id · track_id 就成功。
  async function expandShortUrl(url) {
    const out = { html: '', location: '', finalUrl: '' };
    const abs = (u) => { try { return new URL(u, url).href; } catch (_) { return ''; } };
    const grabLoc = (h) => {
      try {
        if (!h) return;
        const loc = (h.get && (h.get('location') || h.get('Location'))) || h.location || h.Location || '';
        if (loc) out.location = out.location || abs(loc);
      } catch (_) {}
    };
    try {
      const r = await fetch(url, { method: 'GET', redirect: 'follow' });
      if (r) {
        if (r.url && r.url !== url) out.finalUrl = out.finalUrl || r.url;
        grabLoc(r.headers);
        if (r.type !== 'opaqueredirect' && typeof r.text === 'function') {
          try { const t = await r.text(); if (t) out.html = t; } catch (_) {}
        }
      }
    } catch (_) {}
    try {
      const CH = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;
      if (CH && typeof CH.get === 'function') {
        const res = await CH.get({ url: url, headers: { 'User-Agent': navigator.userAgent || '' } });
        if (res) {
          grabLoc(res.headers);
          if (res.url && res.url !== url) out.finalUrl = out.finalUrl || res.url;
          if (typeof res.data === 'string' && res.data && !out.html) out.html = res.data;
        }
      }
    } catch (_) {}
    if (!out.html && !out.location && !out.finalUrl) {
      try { const t = await httpText(url, {}, 12000); if (t) out.html = t; } catch (_) {}
    }
    if (!out.html && !out.location && !out.finalUrl) {
      try {
        const r2 = await fetch(url, { method: 'GET', redirect: 'manual' });
        grabLoc(r2 && r2.headers);
      } catch (_) {}
    }
    // 网页版补齐：浏览器直接 fetch 被汽水 CORS 拦截，走公共转接通道解析短链。
    // 先走轻量 resolve（只回 500 字节左右 JSON），失败再取短链最终 HTML。
    if (!out.html && !out.location && !out.finalUrl) {
      try {
        const resolveApi = 'https://qs.91lx.cn/?action=resolve&url=' + encodeURIComponent(url);
        const rp = await fetch('https://proxy.cors.dev/' + resolveApi, { method: 'GET', cache: 'no-store' });
        if (rp && rp.ok) {
          const pj = await rp.json();
          const d = pj && pj.ok && pj.data;
          if (d && d.id) {
            if (d.type === 'track' || d.track) out.finalUrl = 'https://www.qishui.com/track/' + d.id;
            else out.finalUrl = 'https://music.douyin.com/qishui/share/playlist?playlist_id=' + d.id;
          }
        }
      } catch (_) {}
    }
    if (!out.html && !out.location && !out.finalUrl) {
      try {
        const r3 = await fetch('https://proxy.cors.dev/' + url, { method: 'GET', cache: 'no-store' });
        if (r3 && r3.ok) {
          const t3 = await r3.text();
          if (t3) out.html = t3;
        }
      } catch (_) {}
    }
    return out;
  }

  async function parseImportInput(rawInput, setStatus) {
    let target = detectShareTarget(rawInput);
    if (target.mode === 'empty') throw new Error('请先粘贴歌单链接或「歌名 - 歌手」列表');
    if (target.mode === 'suiting_share') {
      setStatus(target.sub === 'inline' ? '正在解压随听分享歌单…' : '正在读取随听分享歌单…');
      let payload = null;
      if (target.sub === 'inline') payload = await gunzipFromB64Url(target.id);
      else payload = await fetchSharedPlaylistPayloadById(target.id);
      const sharedTracks = tracksFromSharePayload(payload);
      if (!sharedTracks.length) throw new Error('分享歌单里没有可导入的曲目');
      setStatus('已读取分享歌单「' + (payload.name || '歌单') + '」（' + sharedTracks.length + ' 首）');
      return sharedTracks;
    }
    if (target.mode === 'short_url') {
      setStatus('正在展开短链接…');
      const ex = await expandShortUrl(target.url);
      const html = ex.html || '';
      // ① 3xx Location 头 / 重定向后的最终地址
      const locCand = ex.location || ex.finalUrl || '';
      if (locCand) {
        const t1 = detectShareTarget(locCand);
        if (t1.mode !== 'short_url' && t1.mode !== 'unknown_url') target = t1;
      }
      // ② 正文里找 playlist_id / track_id
      if (html && target.mode === 'short_url') {
        const t2 = detectFromShortHtml(html);
        if (t2) target = t2;
      }
      // ③ 正文就是汽水歌单分享页（SSR 带曲目）→ 直接解析，不再发第二次请求
      if (html && target.mode === 'short_url') {
        try {
          const pd = S.qishuiPlaylistShareFromHtml(html, 300);
          if (pd && pd.tracks && pd.tracks.length) {
            const out = []; const seen0 = new Set();
            pd.tracks.forEach((c) => { const t = candToTrack(c); if (t && !seen0.has(t.id)) { seen0.add(t.id); out.push(t); } });
            if (out.length) return out.slice(0, 400);
          }
        } catch (_) {}
      }
      if (target.mode === 'short_url' && html && /qishui\.douyin\.com|music\.douyin\.com/i.test(target.url)) {
        // 汽水分短链但正文没识别出来：直接用 html 里任意歌单 id 兜底
        const anyId = (String(html).match(/playlist_id["']?\s*[=:]\s*["']?(\d{10,})/) || [])[1] || (String(html).match(/playlist_id=?(\d{10,})/) || [])[1];
        if (anyId) target = { mode: 'qishui', id: anyId };
      }
      if (target.mode === 'short_url') throw new Error('短链接展开失败：请确认网络正常后，从汽水音乐「分享 → 复制链接」重新复制完整文案再试');
    }
    if (target.mode === 'unknown_url') throw new Error('没认出这个链接，支持网易云 / QQ / 汽水音乐歌单 / 哔哩哔哩视频链接，或「歌名 - 歌手」文本');

    if (target.mode === 'bili_short') {
      setStatus('正在展开 B 站短链接…');
      let ex = null;
      try { ex = await biliExpandShort(target.url); } catch (_) { ex = null; }
      if (!ex || !ex.bvid) throw new Error('B 站短链接展开失败，请从 B 站「分享 → 复制链接」复制完整链接再试');
      target = { mode: 'bilibili', bvid: ex.bvid, page: ex.page || 1 };
    }
    if (target.mode === 'bilibili') {
      setStatus('正在解析 B 站音频…');
      const t = await importBilibili(target, setStatus);
      return t ? [t] : [];
    }

    if (target.mode === 'qishui_song') {
      const cand = { source: 'qishui', sourceId: target.id, title: '汽水歌曲 ' + target.id, artist: '', album: '', coverUrl: '', duration: 0, audioUrl: '', meta: { trackId: target.id } };
      try {
        const s = await S.fetchQishuiShare(target.id);
        if (s && (s.trackName || s.name)) {
          cand.title = s.trackName || s.name; cand.artist = s.artistName || s.artist || '';
          cand.coverUrl = s.coverUrl || ''; cand.duration = s.duration || 0;
        }
      } catch (_) {}
      const t = candToTrack(cand);
      return t ? [t] : [];
    }
    if (target.mode === 'qq_song') {
      const cand = { source: 'qq', sourceId: target.id, title: 'QQ 歌曲 ' + target.id, artist: '', album: '', coverUrl: '', duration: 0, audioUrl: '', meta: { mid: target.id } };
      const t = candToTrack(cand);
      return t ? [t] : [];
    }
    let cands = [];
    if (target.mode === 'netease') { setStatus('正在获取网易云歌单曲目…'); cands = await fetchNeteasePlaylist(target.id); }
    else if (target.mode === 'qq') { setStatus('正在获取 QQ 音乐歌单曲目…'); cands = await fetchQQPlaylist(target.id); }
    else if (target.mode === 'qishui') { setStatus('正在获取汽水歌单曲目…'); cands = await fetchQishuiPlaylist(target.id); }
    else if (target.mode === 'text') { return parseTextTracks(target.lines, setStatus); }
    const out = [];
    const seen = new Set();
    for (let i = 0; i < cands.length && out.length < 400; i++) {
      const t = candToTrack(cands[i]);
      if (!t || seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
    }
    return out;
  }

  function fillImportTargetOptions() {
    const sel = el.import_target;
    if (!sel) return;
    let html = '<option value="fav">我的喜欢</option>';
    state.playlists.forEach((pl) => { html += '<option value="' + esc(pl.id) + '">' + esc(pl.name) + '</option>'; });
    html += '<option value="__new__">＋ 新建分类…</option>';
    sel.innerHTML = html;
    // V1.0.3：默认导入到「我的喜欢」
    sel.value = 'fav';
    if (el.import_target_list) el.import_target_list.classList.add('hidden');
    syncImportTargetUI();
    toggleImportNewNameRow();
  }
  // V1.0.8：修复「导入到」下拉展开后看不清 —— 改成弹窗内自绘的高亮列表（白字 / 选中粉底）
  function syncImportTargetUI() {
    const sel = el.import_target;
    if (!sel) return;
    const cur = sel.value || 'fav';
    const opts = Array.prototype.slice.call(sel.options || []);
    const hit = opts.find((o) => o.value === cur);
    if (el.import_target_label) el.import_target_label.textContent = hit ? hit.textContent : '我的喜欢';
    if (el.import_target_list) {
      el.import_target_list.innerHTML = opts.map((o) =>
        '<button type="button" class="imp-opt' + (o.value === cur ? ' active' : '') + '" data-imp-val="' + esc(o.value) + '">' + esc(o.textContent) + '</button>'
      ).join('');
    }
  }
  function toggleImportNewNameRow() {
    const isNew = el.import_target.value === '__new__';
    el.import_new_name_row.classList.toggle('hidden', !isNew);
  }
  // =========================================================================
  // V1.0.10（安卓独占）：MP4 导入 → 按文件名 / 内嵌标签 / 封面匹配同名歌曲 → 同步评论区
  // =========================================================================
  function localMediaStore() {
    return (window.SuiTingPlatform && window.SuiTingPlatform.localMedia) || null;
  }
  function localMediaLib() {
    return window.SuitingLocalMedia || null;
  }
  function rebuildLocalMp4Track(rec) {
    return {
      id: rec.id, title: rec.title || '未知歌曲', artist: rec.artist || '本地视频', subtitle: '本地 MP4',
      coverUrl: rec.cover || '', duration: rec.duration || 0,
      isLocal: true, isMp4: true, audioUrl: rec.blobUrl || '',
      fileName: rec.fileName || '', fileSize: rec.size || 0, tags: rec.tags || {},
      candidates: Array.isArray(rec.candidates) ? rec.candidates : [],
      matchQuery: rec.matchQuery || '', lyrics: [], lyricsState: ''
    };
  }
  async function hydrateLocalMedia() {
    const store = localMediaStore();
    if (!store) return;
    let recs = [];
    try { recs = await store.list(); } catch (_) { recs = []; }
    if (!Array.isArray(recs) || !recs.length) return;
    let added = 0;
    recs.forEach((rec) => {
      if (!rec || !rec.id || !rec.blobUrl) return;
      if (state.localTracks.some((t) => t.id === rec.id)) return;
      state.localTracks.push(rebuildLocalMp4Track(rec));
      added++;
    });
    if (added) {
      if (state.view === 'mine') renderMine();
      if (state.videoMode) updateMiniVisibility();
      schedulePersist();
    }
  }
  async function saveLocalTrackToStore(track, blob) {
    const store = localMediaStore();
    if (!store) return false;
    try {
      await store.save({
        id: track.id, blob: blob, title: track.title, artist: track.artist,
        album: track.album || '', cover: track.coverUrl || '', duration: track.duration || 0,
        fileName: track.fileName || '', tags: track.tags || {}, at: Date.now(),
        candidates: track.candidates || [], matchQuery: track.matchQuery || ''
      });
      return true;
    } catch (_) { return false; }
  }
  async function updateLocalTrackStoreMeta(track) {
    const store = localMediaStore();
    if (!store || !track || !track.isMp4) return;
    try {
      await store.updateMeta(track.id, {
        title: track.title, artist: track.artist, cover: track.coverUrl || '',
        duration: track.duration || 0, candidates: track.candidates || [],
        matchQuery: track.matchQuery || '', tags: track.tags || {}
      });
    } catch (_) {}
  }
  function applyLocalMatch(track, match, query) {
    if (!track || !match) return;
    if (match.title) track.title = match.title;
    if (match.artist) track.artist = match.artist;
    if (!track.coverUrl && match.coverUrl) track.coverUrl = match.coverUrl;
    track.candidates = Array.isArray(match.candidates) ? match.candidates.map((c) => Object.assign({}, c)) : [];
    track.matchQuery = query || match.query || '';
    if (!track.duration && match.duration) track.duration = match.duration;
    track.lyrics = [];
    track.lyricsState = '';
    delete state._commentsCache[track.id];
    if (state.currentTrackId === track.id) {
      updateNowPlayingUI(track);
      if (state.playerOpen) renderPlayer();
    }
    if (state.view === 'mine') renderMine();
  }
  async function ensureLocalTrackMatched(track, forceQuery) {
    const LM = localMediaLib();
    if (!LM || !track || !track.isLocal) return null;
    let query = typeof forceQuery === 'string' ? forceQuery.trim() : '';
    if (query) {
      let m = null;
      try { m = await LM.matchLocalMediaByQuery(query); } catch (_) { m = null; }
      if (!m) return null;
      applyLocalMatch(track, m, query);
      await updateLocalTrackStoreMeta(track);
      return m;
    }
    if (Array.isArray(track.candidates) && track.candidates.length) {
      return { title: track.title, artist: track.artist, candidates: track.candidates, query: track.matchQuery || '' };
    }
    let m = null;
    try {
      m = await LM.matchLocalMedia({
        fileName: track.fileName || '', title: track.title || '', artist: track.artist || '',
        duration: track.duration || 0, tags: track.tags || {}
      });
    } catch (_) { m = null; }
    if (!m) return null;
    applyLocalMatch(track, m, m.query || '');
    await updateLocalTrackStoreMeta(track);
    return m;
  }
  function updateImportMp4List() {
    if (!el.import_mp4_list) return;
    const files = state._importMp4Files || [];
    if (!files.length) {
      el.import_mp4_list.classList.add('hidden');
      el.import_mp4_list.innerHTML = '';
      if (el.import_mp4_note) el.import_mp4_note.textContent = '可导入手机里的音乐视频/MP4，按文件名或内嵌封面信息自动匹配歌曲并同步评论';
      return;
    }
    el.import_mp4_list.classList.remove('hidden');
    el.import_mp4_list.innerHTML = files.map((f, i) =>
      '<div class="import-mp4-item"><span class="imp-file-name">' + esc(f.name || 'MP4') + '</span>' +
      '<span class="imp-file-size">' + esc(fmtSize(f.size || 0)) + '</span>' +
      '<button type="button" class="imp-file-del" data-imp-mp4-del="' + i + '" aria-label="移除">✕</button></div>'
    ).join('');
    if (el.import_mp4_note) el.import_mp4_note.textContent = '已选择 ' + files.length + ' 个 MP4 文件，点「开始导入」自动匹配歌曲并同步评论';
  }
  async function importMp4Files(files, targetIsFav, targetPl, setStatus) {
    const LM = localMediaLib();
    const out = { added: 0, matched: 0, unmatched: 0, failed: 0, saved: 0, lyricsMatched: 0 };
    if (!LM) return out;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const name = (file && file.name) || '本地视频.mp4';
      const isMp4 = /\.(mp4|m4v)$/i.test(name) || /^video\/mp4/i.test((file && file.type) || '');
      if (!isMp4) { out.failed++; continue; }
      if (setStatus) setStatus('正在读取 MP4（' + (i + 1) + '/' + files.length + '）：' + name + '…');
      let info = { tags: {}, coverDataUrl: '', duration: 0, title: '', artist: '' };
      try { info = await LM.extractMediaInfo(file); } catch (_) {}
      if (setStatus) setStatus('正在匹配歌曲（' + (i + 1) + '/' + files.length + '）：' + name + '…');
      let match = null;
      try {
        match = await LM.matchLocalMedia({
          fileName: name, title: info.title || '', artist: info.artist || '',
          duration: info.duration || 0, tags: info.tags || {}
        });
      } catch (_) { match = null; }
      let blobUrl = '';
      try { blobUrl = URL.createObjectURL(file); } catch (_) {}
      if (!blobUrl) { out.failed++; continue; }
      let parsed = [];
      try { parsed = (LM.parseFileName(name) || {}).variants || []; } catch (_) {}
      const fallbackTitle = info.title || (parsed[0] && parsed[0].title) || name.replace(/\.[^.]+$/, '') || '未知歌曲';
      const fallbackArtist = info.artist || (parsed[0] && parsed[0].artist) || '本地视频';
      const id = 'mp4:' + Date.now().toString(36) + ':' + i + ':' + Math.floor(Math.random() * 1e5).toString(36);
      const track = {
        id: id,
        title: (match && match.title) || fallbackTitle,
        artist: (match && match.artist) || fallbackArtist,
        subtitle: '本地 MP4',
        coverUrl: info.coverDataUrl || (match && match.coverUrl) || '',
        duration: Math.round(Number(info.duration) || (match && match.duration) || 0),
        isLocal: true, isMp4: true, audioUrl: blobUrl,
        fileName: name, fileSize: (file && file.size) || 0, tags: info.tags || {},
        candidates: (match && Array.isArray(match.candidates)) ? match.candidates.map((c) => Object.assign({}, c)) : [],
        matchQuery: match ? (match.query || '') : '',
        lyrics: [], lyricsState: ''
      };
      state.localTracks.push(track);
      if (targetIsFav) {
        if (!state.favorites.includes(track.id)) {
          state.favorites.unshift(track.id);
          state.favAt[track.id] = Date.now();
          out.added++;
        }
      } else if (targetPl) {
        if (addToPlaylist(targetPl.id, track.id)) out.added++;
      } else {
        out.added++;
      }
      if (match) out.matched++; else out.unmatched++;
      const saved = await saveLocalTrackToStore(track, file);
      if (saved) out.saved++;
      // V1.5.17：MP4 导入后自动匹配歌词
      if (setStatus) setStatus('正在为 MP4 匹配歌词（' + (i + 1) + '/' + files.length + '）：' + track.title + '…');
      let lyricRes = null;
      try { lyricRes = await autoMatchLyricsForTrack(track, { silent: true }); } catch (_) { lyricRes = null; }
      if (lyricRes && lyricRes.ok) out.lyricsMatched++;
      if (setStatus) {
        const srcNames = [];
        (track.candidates || []).forEach((c) => { const nm = S.SOURCE_LABELS[c.source] || c.source; if (srcNames.indexOf(nm) < 0) srcNames.push(nm); });
        setStatus('已处理 ' + (i + 1) + '/' + files.length + '：' + track.title + ' - ' + track.artist +
          (match ? ('（已匹配 ' + srcNames.join('/') + ' 评论）') : '（未自动匹配，可在评论区手动匹配）') +
          (lyricRes && lyricRes.ok ? '，歌词已匹配' : ''));
      }
    }
    return out;
  }

  async function runImport() {
    const raw = (el.import_input.value || '').trim();
    const mp4Files = (state._importMp4Files || []).slice();
    const P = window.SuiTingPlatform || {};
    const mp4Allowed = !!window.AndroidNative && !P.isWeb;
    if (!raw && (!mp4Files.length || !mp4Allowed)) {
      el.import_status.textContent = '请先粘贴链接或歌名列表' + (mp4Allowed ? '，或选择 MP4 文件' : '');
      return;
    }
    const targetVal = el.import_target.value;
    let targetPl = null, targetIsFav = false;
    if (targetVal === '__new__') {
      const nm = (el.import_new_name.value || '').trim() || ('导入歌单 ' + (state.playlists.length + 1));
      targetPl = createPlaylist(nm);
      el.import_new_name.value = '';
      fillImportTargetOptions();
      el.import_target.value = targetPl.id;
      syncImportTargetUI();
      toggleImportNewNameRow();
    } else if (targetVal === 'fav') {
      targetIsFav = true;
    } else {
      targetPl = state.playlists.find((p) => p.id === targetVal) || null;
    }
    el.import_confirm.disabled = true;
    try {
      let addedTotal = 0;
      let parsedCount = 0;
      let mp4Summary = '';
      let importedTracks = [];
      if (mp4Files.length && mp4Allowed) {
        el.import_status.textContent = '正在读取 MP4 文件…';
        const st = await importMp4Files(mp4Files, targetIsFav, targetPl, (msg) => { el.import_status.textContent = msg; });
        addedTotal += st.added;
        if (st.added) {
          mp4Summary = 'MP4 ' + st.added + ' 个（' + (st.matched ? '已匹配歌曲 ' + st.matched + ' 个' : '未匹配到歌曲') +
            (st.unmatched ? '，未匹配 ' + st.unmatched + ' 个' : '') +
            (st.lyricsMatched ? '，歌词已匹配 ' + st.lyricsMatched + ' 个' : '') + '）';
          if (st.saved < st.added) mp4Summary += '；部分文件无法离线保存，本次打开可用';
        }
        state._importMp4Files = [];
        updateImportMp4List();
      }
      if (raw) {
        el.import_status.textContent = '正在解析…';
        const tracks = await parseImportInput(raw, (msg) => { el.import_status.textContent = msg; });
        parsedCount = tracks.length;
        importedTracks = tracks.slice();
        if (!tracks.length && !addedTotal) throw new Error('没有解析到有效曲目');
        const importedIds = [];
        tracks.forEach((t) => {
          registerRemote(t);
          if (t && t.id) importedIds.push(t.id);
        });
        let added = 0;
        if (targetIsFav) added = addTrackIdsInOrderToFavorites(importedIds);
        else if (targetPl) added = addTrackIdsInOrderToPlaylist(targetPl, importedIds);
        addedTotal += added;
        tracks.forEach((t) => { if (t && t.bili) { try { cacheBiliTrack(t, { quiet: true }).then((ok) => { if (ok) toast('B 站音频已保存到本地缓存，视频下架也能听'); }); } catch (_) {} } });
      }
      const where = targetIsFav ? '我的喜欢' : (targetPl ? targetPl.name : '歌单');
      // V1.5.5：重复导入同一条 B 站链接时不再报「没有导入到新曲目」，而是提示已存在并刷新音频/缓存
      if (!addedTotal) {
        if (raw && parsedCount > 0) {
          // V1.5.17：重复导入 B 站链接时也补一次自动歌词匹配（旧曲目可能还没匹配过）
          let dupLyricNote = '';
          if (importedTracks.length) {
            const ar = await autoMatchImportedLyrics(importedTracks, { onProgress: (msg) => { el.import_status.textContent = msg; } });
            if (ar.matched) {
              const mt = (ar.results.find((r) => r && r.res && r.res.ok) || {}).track;
              dupLyricNote = '；已自动匹配歌词' + (mt && mt.title ? ('：' + mt.title + (mt.artist ? ' - ' + mt.artist : '')) : '');
            }
          }
          el.import_status.textContent = '这首歌已经在「' + where + '」中，已刷新 B 站音频' + dupLyricNote;
          toast('已在「' + where + '」中，已刷新音频' + (dupLyricNote ? '，并匹配歌词' : ''));
          if (state.pdState && el.playlist_detail && !el.playlist_detail.classList.contains('hidden')) renderPlaylistDetail();
          renderMine();
          refreshLikeUI(state.currentTrackId);
          schedulePersist();
          setTimeout(() => {
            if (!el.modal_import.classList.contains('hidden')) closeModal('modal-import');
          }, 1600);
          return;
        }
        throw new Error('没有导入到新曲目');
      }
      // V1.5.17：导入完成后自动识别 B 站歌名/歌手并匹配歌词
      let lyricNote = '';
      if (importedTracks.length) {
        const ar = await autoMatchImportedLyrics(importedTracks, { onProgress: (msg) => { el.import_status.textContent = msg; } });
        if (ar.total > 0) {
          if (ar.matched) {
            const mt = (ar.results.find((r) => r && r.res && r.res.ok) || {}).track;
            lyricNote = '；已自动匹配歌词' + (mt && mt.title ? ('：' + mt.title + (mt.artist ? ' - ' + mt.artist : '')) : '');
          } else {
            lyricNote = '；暂未匹配到歌词';
          }
        }
      }
      el.import_status.textContent = '成功导入 ' + addedTotal + ' 首到「' + where + '」' + (mp4Summary ? '：' + mp4Summary : '') + lyricNote;
      toast('已导入 ' + addedTotal + ' 首到「' + where + '」' + (lyricNote ? (lyricNote.indexOf('已自动匹配') >= 0 ? '，已自动匹配歌词' : '，暂未匹配到歌词') : ''));
      if (state.pdState && el.playlist_detail && !el.playlist_detail.classList.contains('hidden')) renderPlaylistDetail();
      renderMine();
      refreshLikeUI(state.currentTrackId);
      schedulePersist();
      setTimeout(() => {
        if (!el.modal_import.classList.contains('hidden')) closeModal('modal-import');
      }, 1600);
    } catch (err) {
      el.import_status.textContent = (err && err.message) ? err.message : '导入失败，请检查链接或网络';
    } finally {
      el.import_confirm.disabled = false;
    }
  }

  // =========================================================================
  // 14. 本地音乐
  // =========================================================================
  function onLocalFilesPicked(e) {
    const files = Array.prototype.slice.call(e.target.files || []);
    if (!files.length) return;
    const addedTracks = [];
    files.forEach((file, i) => {
      let url = '';
      try { url = URL.createObjectURL(file); } catch (_) { return; }
      const title = String(file.name || '本地音乐').replace(/\.[^.]+$/, '');
      const track = {
        id: 'local:' + Date.now().toString(36) + ':' + i + ':' + Math.floor(Math.random() * 1e4).toString(36),
        title, artist: '本地音乐', subtitle: '', coverUrl: '', duration: 0,
        isLocal: true, audioUrl: url, lyrics: [], lyricsState: ''
      };
      state.localTracks.push(track);
      addedTracks.push(track);
    });
    e.target.value = '';
    toast('已添加 ' + files.length + ' 首本地音乐');
    renderMine();
    // V1.5.17：本地歌曲导入后自动匹配歌词
    if (addedTracks.length) {
      setTimeout(() => {
        autoMatchImportedLyrics(addedTracks, {}).then((r) => {
          if (r && r.matched) { try { toast('已自动匹配歌词 ' + r.matched + ' 首'); } catch (_) {} }
          try { renderMine(); } catch (_) {}
        }).catch(() => {});
      }, 80);
    }
  }

  // =========================================================================
  // 15. 视图切换
  // =========================================================================
  function showView(view) {
    if (!['feed', 'search', 'mine'].includes(view)) view = 'feed';
    state.view = view;
    // V1.5.6：安卓 WebView 在视频容器 display:none 时会暂停 <video>；
    // 切到「我的 / 搜索」时让随听页保持 display:flex 挂载、透明且不接收点击，声音继续播放。
    const cur = getTrack(state.currentTrackId);
    const keepFeedMedia = view !== 'feed' && !!(cur && cur.isVideo && feedVideoEl);
    const feedView = $('view-feed');
    if (feedView) feedView.classList.toggle('media-keep', keepFeedMedia);
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
    document.querySelectorAll('.dock-item').forEach((b) => b.classList.toggle('active', b.dataset.nav === view));
    updateMiniVisibility();
    updateFeedLoadingUI();
  }
  function switchView(view) {
    if (!['feed', 'search', 'mine'].includes(view)) view = 'feed';
    const changed = state.view !== view;
    showView(view);
    const viewEl = $('view-' + view);
    if (viewEl && changed) {
      viewEl.classList.remove('fade-in');
      void viewEl.offsetWidth;
      viewEl.classList.add('fade-in');
    }
    if (view === 'feed') {
      // V1.5.4：从「我的喜欢/搜索」切回随听时，先立刻停掉不属于当前随听池的播放器音频
      const pool = state.feedPools[state.feedMode] || [];
      const cur = getTrack(state.currentTrackId);
      if (cur && !cur.isVideo && pool.indexOf(cur.id) < 0 && audioEl && !audioEl.paused) {
        pauseMediaSilently(audioEl);
        state.isPlaying = false;
        updateTransportUI();
        schedulePersist();
      }
      onEnterFeed();
    } else if (view === 'mine') {
      renderMine();
    } else if (view === 'search') {
      refreshSearchInputUI();
      if (state.searchQuery && state.searchResults.length) renderSearchResults();
      else if (!state.searchQuery) renderSearchHistory();
      renderSearchStatus();
    }
    updateTransportUI();
    schedulePersist();
  }

  // =========================================================================
  // 16. 进度条拖动（播放页 & feed 卡片）
  // =========================================================================
  function startSeekDrag(e, barEl) {
    if (!state.currentTrackId) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = barEl.getBoundingClientRect();
    if (!rect.width) return;
    seekDrag.active = true;
    seekDrag.barEl = barEl;
    seekDrag.rect = rect;
    const isPlayerBar = barEl === el.seek_bar;
    if (isPlayerBar) showLyricPlayButtons();
    const update = (ev) => {
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      seekDrag.ratio = ratio;
      updateProgressUI();
    };
    update(e);
    try { barEl.setPointerCapture(e.pointerId); } catch (_) {}
    const move = (ev) => {
      if (!seekDrag.active) return;
      ev.preventDefault();
      update(ev);
    };
    const up = (ev, cancelled) => {
      if (!seekDrag.active) return;
      seekDrag.active = false;
      barEl.removeEventListener('pointermove', move);
      barEl.removeEventListener('pointerup', onUp);
      barEl.removeEventListener('pointercancel', onCancel);
      const dur = getDuration() || 0;
      const target = seekDrag.ratio * dur;
      seekTo(target);
      if (isPlayerBar) {
        if (cancelled) hideLyricPlayButtons();
        else scheduleHideLyricPlayButtons(2600);
      }
    };
    const onUp = (ev) => up(ev, false);
    const onCancel = (ev) => up(ev, true);
    barEl.addEventListener('pointermove', move);
    barEl.addEventListener('pointerup', onUp);
    barEl.addEventListener('pointercancel', onCancel);
  }

  // =========================================================================
  // 17. 全局事件
  // =========================================================================
  function findRowQueue(row) {
    const listEl = row.parentElement;
    if (!listEl) return [];
    return Array.prototype.slice.call(listEl.querySelectorAll('.track-row')).map((r) => r.dataset.trackId).filter(Boolean);
  }

  function onClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;

    // 弹层背景 / 关闭按钮
    if (t.classList && t.classList.contains('modal')) { closeModal(t.id); return; }
    const closeBtn = t.closest('[data-close-modal]');
    if (closeBtn) { closeModal(closeBtn.dataset.closeModal); return; }

    // 底部导航
    const nav = t.closest('[data-nav]');
    if (nav) { switchView(nav.dataset.nav); return; }

    // 随听模式
    const chip = t.closest('.mode-chip');
    if (chip && chip.dataset.mode) { setFeedMode(chip.dataset.mode); return; }

    // 音源分类
    const srcChip = t.closest('#source-chips .src-chip');
    if (srcChip) { setSearchSource(srcChip.dataset.source); return; }

    // 热门搜索
    const hot = t.closest('[data-hot-search]');
    if (hot) {
      el.search_input.value = hot.dataset.hotSearch;
      refreshSearchInputUI();
      doSearch(hot.dataset.hotSearch);
      return;
    }

    // 搜索历史
    const hist = t.closest('[data-search-history]');
    if (hist) {
      el.search_input.value = hist.dataset.searchHistory;
      refreshSearchInputUI();
      doSearch(hist.dataset.searchHistory);
      return;
    }
    if (t.closest('#clear-search-history')) {
      state.searchHistory = [];
      renderSearchHistory();
      schedulePersist();
      return;
    }

    // 歌单卡片
    const plCard = t.closest('[data-pl-open]');
    if (plCard) { openPlaylistDetail(plCard.dataset.plOpen); return; }

    // 添加到歌单弹层
    const addPl = t.closest('[data-addto-pl]');
    if (addPl) {
      const id = addPl.dataset.addtoPl;
      const trackId = state._addtoTrackId;
      if (trackId && id) {
        const pl = state.playlists.find((p) => p.id === id);
        if (addToPlaylist(id, trackId)) {
          toast('已添加到「' + (pl ? pl.name : '歌单') + '」');
          renderAddToModal();
          renderMine();
          schedulePersist();
        } else {
          toast('已经在「' + (pl ? pl.name : '歌单') + '」里了');
        }
      }
      return;
    }

    // 音质选项
    const qOpt = t.closest('[data-quality]');
    if (qOpt) { setQuality(qOpt.dataset.quality); return; }

    // 歌曲行内按钮
    const likeBtn = t.closest('[data-like-btn]');
    if (likeBtn) { e.stopPropagation(); toggleFavorite(likeBtn.dataset.likeBtn); return; }
    const addBtn = t.closest('[data-addto-btn]');
    if (addBtn) { e.stopPropagation(); openAddToModal(addBtn.dataset.addtoBtn); return; }
    const removeBtn = t.closest('[data-remove-btn]');
    if (removeBtn) {
      e.stopPropagation();
      const plId = removeBtn.dataset.plId;
      const row = removeBtn.closest('.track-row');
      const trackId = row && row.dataset.trackId;
      const pl = state.playlists.find((p) => p.id === plId);
      if (pl && trackId) {
        pl.trackIds = pl.trackIds.filter((x) => x !== trackId);
        toast('已移出歌单');
        renderPlaylistDetail();
        renderMine();
        schedulePersist();
      }
      return;
    }
    // V1.5.13：歌曲行右侧独立播放按钮（不跳转播放页，直接在列表里播放/暂停）
    const rowPlay = t.closest('[data-row-play]');
    if (rowPlay) {
      e.stopPropagation();
      const id = rowPlay.dataset.rowPlay;
      const row = rowPlay.closest('.track-row');
      const track = getTrack(id);
      if (track) {
        if (state.currentTrackId === id) {
          togglePlay();
        } else {
          const q = row ? findRowQueue(row) : null;
          playTrack(track, { queue: q, manual: true });
        }
        try { refreshRowPlayButtons(); } catch (_) {}
      }
      return;
    }
    // 歌曲行点击
    const row = t.closest('.track-row');
    if (row && row.dataset.trackId) {
      const q = findRowQueue(row);
      const id = row.dataset.trackId;
      const track = getTrack(id);
      if (track) {
        playTrack(track, { queue: q, manual: true });
        openPlayer();
      }
      return;
    }
  }

  function bindEvents() {
    document.addEventListener('click', onClick);
    if (el.confirm_ok) el.confirm_ok.addEventListener('click', () => {
      const cb = state._confirmCb;
      closeModal('modal-confirm');
      if (cb) cb();
    });

    // V1.5.5：输入框/文本域恢复文本选择与编辑（之前全局禁用导致粘贴/删除出现黑块）
    const editableTarget = (t) => !!(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable));
    document.addEventListener('contextmenu', (e) => { if (editableTarget(e.target)) return; e.preventDefault(); }, { capture: true });
    document.addEventListener('selectstart', (e) => { if (editableTarget(e.target)) return; e.preventDefault(); }, { capture: true });

    // ---- 底部导航 / 视图
    // (dock buttons handled by onClick via data-nav)

    // ---- 随听手势
    el.feed_stage.addEventListener('pointerdown', stagePointerDown);
    el.feed_stage.addEventListener('pointermove', stagePointerMove);
    el.feed_stage.addEventListener('pointerup', (e) => stagePointerEnd(e, false));
    el.feed_stage.addEventListener('pointercancel', (e) => stagePointerEnd(e, true));
    el.feed_stage.addEventListener('click', (e) => {
      if (performance.now() < suppressClickUntil) return;
      const likeBtn = e.target.closest('[data-feed-like]');
      if (likeBtn) { toggleFavorite(likeBtn.dataset.feedLike); return; }
      const dislikeBtn = e.target.closest('[data-feed-dislike]');
      if (dislikeBtn) { dislikeFeedTrack(dislikeBtn.dataset.feedDislike); return; }
      const ringBtn = e.target.closest('[data-feed-ringtone]');
      if (ringBtn) {
        const rid = ringBtn.dataset.feedRingtone;
        if (rid && state.currentTrackId !== rid) { const tt = getTrack(rid); if (tt) playTrack(tt, { queue: (state.feedPools[state.feedMode] || []).slice() }); }
        nativeSetRingtone();
        return;
      }
      const moreBtn = e.target.closest('[data-feed-more]');
      if (moreBtn) {
        const mid = moreBtn.dataset.feedMore;
        if (mid && state.currentTrackId !== mid) { const tt = getTrack(mid); if (tt) playTrack(tt, { queue: (state.feedPools[state.feedMode] || []).slice() }); }
        openMoreSheet();
        return;
      }
      const vplay = e.target.closest('[data-feed-vplay]');
      if (vplay) { togglePlay(); return; }
      if (e.target.closest('.fc-seek')) return;
      if (e.target.closest('.fc-video-wrap')) { togglePlay(); return; }
      if (e.target.closest('[data-feed-open]')) { openPlayer(); return; }
    });
    // feed 内进度条拖动
    el.feed_stage.addEventListener('pointerdown', (e) => {
      const seek = e.target.closest('.fc-seek');
      if (seek) startSeekDrag(e, seek);
    });
    el.feed_refresh.addEventListener('click', () => {
      const mode = state.feedMode;
      if (state.feedLoadingMode === mode) { state._feedRefreshPending = true; return; }
      state.feedPools[mode] = [];
      state.feedIndex[mode] = 0;
      renderFeed();
      loadFeedBatch(mode, { refresh: true, autoplay: true });
    });
    el.feed_tap_play.addEventListener('click', () => { togglePlay(); });
    if (el.feed_play_btn) el.feed_play_btn.addEventListener('click', () => { togglePlay(); });
    // V1.0.8：播放键左右 —— 评论 / 分享
    if (el.feed_comment_btn) el.feed_comment_btn.addEventListener('click', () => {
      if (!state.currentTrackId) { toast('还没有歌曲'); return; }
      openCommentsSheet();
    });
    if (el.feed_share_btn) el.feed_share_btn.addEventListener('click', () => {
      if (!state.currentTrackId) { toast('还没有歌曲'); return; }
      openShareSheet();
    });

    // ---- 搜索
    el.search_input.addEventListener('input', () => {
      refreshSearchInputUI();
      searchDebounced();
    });
    el.search_input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        try { el.search_input.blur(); } catch (_) {}
        doSearch(el.search_input.value);
      }
    });
    el.clear_search_btn.addEventListener('click', () => {
      el.search_input.value = '';
      refreshSearchInputUI();
      doSearch('');
      try { el.search_input.focus(); } catch (_) {}
    });
    el.search_paste_btn.addEventListener('click', () => {
      const v = (el.search_input.value || '').trim();
      if (v) doSearch(v);
      else doPasteFromClipboard();
    });

    // 搜索框自定义长按 → 读剪贴板
    let lpTimer = 0, lpStart = null;
    el.search_input.addEventListener('pointerdown', (e) => {
      lpStart = { x: e.clientX, y: e.clientY };
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => {
        lpTimer = 0; lpStart = null;
        doPasteFromClipboard();
      }, 480);
    });
    el.search_input.addEventListener('pointermove', (e) => {
      if (lpStart && (Math.abs(e.clientX - lpStart.x) > 8 || Math.abs(e.clientY - lpStart.y) > 8)) {
        clearTimeout(lpTimer); lpTimer = 0; lpStart = null;
      }
    });
    el.search_input.addEventListener('pointerup', () => { clearTimeout(lpTimer); lpTimer = 0; lpStart = null; });
    el.search_input.addEventListener('pointercancel', () => { clearTimeout(lpTimer); lpTimer = 0; lpStart = null; });

    // ---- 我的
    if (el.app_share_apk_url) el.app_share_apk_url.textContent = APP_SHARE_APK_URL;
    if (el.app_share_web_url) el.app_share_web_url.textContent = APP_SHARE_WEB_URL;
    if (el.btn_app_share) el.btn_app_share.addEventListener('click', () => { openModal('modal-app-share'); });
    if (el.app_share_apk_copy) el.app_share_apk_copy.addEventListener('click', async () => {
      const ok = await copyToClipboard(APP_SHARE_APK_URL);
      toast(ok ? '已复制安卓版 APK 链接，发给朋友即可下载' : '复制失败，请长按链接复制');
    });
    if (el.app_share_web_copy) el.app_share_web_copy.addEventListener('click', async () => {
      const ok = await copyToClipboard(APP_SHARE_WEB_URL);
      toast(ok ? '已复制网页版链接，发给朋友即可打开' : '复制失败，请长按链接复制');
    });
    el.mine_likes.addEventListener('click', () => { openFavoritesDetail(); });
    el.btn_create_pl.addEventListener('click', () => { openCreateModal({ mode: 'create' }); });

    // ---- V1.5.8：导入输入框编辑工具条（安卓端关闭原生黑色选择浮层，避免黑块遮住文字）
    let importEditCaret = -1;
    const syncImportCaret = () => {
      if (!el.import_input) return;
      try {
        const s = el.import_input.selectionStart;
        if (typeof s === 'number' && s >= 0) importEditCaret = s;
      } catch (_) {}
    };
    const importSelectionInfo = () => {
      const ta = el.import_input;
      if (!ta) return { start: 0, end: 0, len: 0, hasSel: false };
      const val = ta.value || '';
      const len = val.length;
      let s = ta.selectionStart, e = ta.selectionEnd;
      if (typeof s !== 'number' || s < 0) s = len;
      if (typeof e !== 'number' || e < 0) e = s;
      s = Math.max(0, Math.min(len, s));
      e = Math.max(s, Math.min(len, e));
      // 安卓端已禁用原生选区；输入框未聚焦时按上次光标位置插入，没有记录就追加到末尾
      if (s === e && document.activeElement !== ta) {
        if (importEditCaret >= 0 && importEditCaret <= len) s = e = Math.min(importEditCaret, len);
        else s = e = len;
      }
      return { start: s, end: e, len, hasSel: e > s };
    };
    const setImportValue = (next, caret, keepFocus) => {
      const ta = el.import_input;
      if (!ta) return;
      ta.value = next;
      const pos = Math.max(0, Math.min(next.length, typeof caret === 'number' ? caret : next.length));
      importEditCaret = pos;
      try {
        if (keepFocus) ta.focus({ preventScroll: true });
        ta.setSelectionRange(pos, pos);
      } catch (_) {}
      try { ta.dispatchEvent(new Event('input', { bubbles: true })); } catch (_) {}
      if (el.import_status) el.import_status.textContent = '';
    };
    if (el.import_input) {
      ['keyup', 'click', 'focus', 'input', 'blur', 'touchend'].forEach((ev) => {
        el.import_input.addEventListener(ev, syncImportCaret, true);
      });
      // 安卓端拦截系统长按选择/右键菜单，避免原生黑色工具条盖住文字
      el.import_input.addEventListener('contextmenu', (e) => {
        if (document.body.classList.contains('st-android')) e.preventDefault();
      });
      el.import_input.addEventListener('selectstart', (e) => {
        if (document.body.classList.contains('st-android')) e.preventDefault();
      });
    }
    if (el.import_new_name) {
      el.import_new_name.addEventListener('contextmenu', (e) => {
        if (document.body.classList.contains('st-android')) e.preventDefault();
      });
      el.import_new_name.addEventListener('selectstart', (e) => {
        if (document.body.classList.contains('st-android')) e.preventDefault();
      });
    }
    const importEditBar = $('import-edit-bar');
    if (importEditBar) {
      // 桌面端点击按钮不抢输入框焦点/选区
      importEditBar.addEventListener('mousedown', (e) => { e.preventDefault(); });
    }
    const importInputWrap = $('import-input-wrap');
    if (importInputWrap && el.import_input) {
      const focusImportInput = () => {
        if (!document.body.classList.contains('st-android')) return;
        try { el.import_input.focus({ preventScroll: true }); } catch (_) { try { el.import_input.focus(); } catch (_) {} }
        try {
          if (importEditCaret >= 0) el.import_input.setSelectionRange(importEditCaret, importEditCaret);
        } catch (_) {}
      };
      importInputWrap.addEventListener('pointerdown', focusImportInput);
      importInputWrap.addEventListener('click', focusImportInput);
      importInputWrap.addEventListener('touchend', focusImportInput, { passive: true });
    }
    if (el.import_paste_btn) el.import_paste_btn.addEventListener('click', async () => {
      const ta = el.import_input;
      if (!ta) return;
      let txt = '';
      try { txt = await readClipboardText(); } catch (_) { txt = ''; }
      if (!txt) { toast('剪贴板为空或无法读取，也可以用输入法粘贴'); return; }
      const info = importSelectionInfo();
      const val = ta.value || '';
      const next = val.slice(0, info.start) + txt + val.slice(info.end);
      setImportValue(next, info.start + txt.length, false);
      toast(info.hasSel ? '已粘贴并替换选中内容' : '已粘贴');
    });
    if (el.import_copy_btn) el.import_copy_btn.addEventListener('click', async () => {
      const ta = el.import_input;
      if (!ta) return;
      const val = ta.value || '';
      if (!val) { toast('没有可复制的内容'); return; }
      const info = importSelectionInfo();
      const text = info.hasSel ? val.slice(info.start, info.end) : val;
      const ok = await copyToClipboard(text);
      toast(ok ? (info.hasSel ? '已复制选中内容' : '已复制全部内容') : '复制失败，请重试');
    });
    if (el.import_cut_btn) el.import_cut_btn.addEventListener('click', async () => {
      const ta = el.import_input;
      if (!ta) return;
      const val = ta.value || '';
      if (!val) { toast('没有可剪切的内容'); return; }
      const info = importSelectionInfo();
      const text = info.hasSel ? val.slice(info.start, info.end) : val;
      const ok = await copyToClipboard(text);
      if (!ok) { toast('剪切失败，请先复制再清空'); return; }
      const next = info.hasSel ? (val.slice(0, info.start) + val.slice(info.end)) : '';
      setImportValue(next, info.hasSel ? info.start : 0, false);
      toast(info.hasSel ? '已剪切选中内容' : '已剪切全部内容');
    });
    if (el.import_clear_btn) el.import_clear_btn.addEventListener('click', () => {
      const ta = el.import_input;
      if (!ta) return;
      if (!(ta.value || '')) { toast('输入框已经是空的'); return; }
      setImportValue('', 0, false);
      toast('已清空');
    });

    el.btn_import.addEventListener('click', () => {
      importEditCaret = -1;
      el.import_input.value = '';
      el.import_new_name.value = '';
      el.import_status.textContent = '';
      const allowMp4 = !!window.AndroidNative && !(window.SuiTingPlatform && window.SuiTingPlatform.isWeb);
      const mp4Row = el.import_pick_mp4 && el.import_pick_mp4.parentElement;
      if (mp4Row) mp4Row.classList.toggle('hidden', !allowMp4);
      if (!allowMp4) {
        state._importMp4Files = [];
        if (el.import_mp4_input) el.import_mp4_input.value = '';
        if (el.import_mp4_list) { el.import_mp4_list.classList.add('hidden'); el.import_mp4_list.innerHTML = ''; }
      } else {
        updateImportMp4List();
      }
      fillImportTargetOptions();
      openModal('modal-import');
    });
    if (el.import_pick_mp4) el.import_pick_mp4.addEventListener('click', () => { try { el.import_mp4_input.click(); } catch (_) {} });
    if (el.import_mp4_input) el.import_mp4_input.addEventListener('change', (e) => {
      const fs = Array.prototype.slice.call(e.target.files || []);
      const cur = state._importMp4Files || (state._importMp4Files = []);
      fs.forEach((f) => {
        if (!f) return;
        if (cur.some((x) => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified)) return;
        if (cur.length < 20) cur.push(f);
      });
      e.target.value = '';
      updateImportMp4List();
      if (fs.length && el.import_status) el.import_status.textContent = '已选择 ' + cur.length + ' 个 MP4 文件，点「开始导入」';
      if (cur.length >= 20) toast('一次最多导入 20 个 MP4');
    });
    if (el.modal_import) el.modal_import.addEventListener('click', (e) => {
      const del = e.target.closest('[data-imp-mp4-del]');
      if (!del) return;
      const idx = Number(del.dataset.impMp4Del);
      if (!isFinite(idx) || idx < 0) return;
      (state._importMp4Files || []).splice(idx, 1);
      updateImportMp4List();
    });
    el.clear_history_btn.addEventListener('click', () => {
      state.history = [];
      renderMine();
      schedulePersist();
      toast('已清空最近播放');
    });
    el.local_file_input.addEventListener('change', onLocalFilesPicked);
    el.mine_quality_btn.addEventListener('click', openQualityModal);
    // V1.0.8：我的 —— 歌单 / 下载 / 视频 分页
    if (el.mine_tabs) el.mine_tabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.mine-tab');
      if (tab && tab.dataset.mt) setMineTab(tab.dataset.mt);
    });
    if (el.dl_list) el.dl_list.addEventListener('click', (e) => {
      const del = e.target.closest('[data-dl-del]');
      if (del) { deleteDownloadItem(del.dataset.dlDel); return; }
      const row = e.target.closest('[data-dl-play]');
      if (row) { const pr = String(row.dataset.dlPlay || '').split(':'); playDownloaded(pr[0], Number(pr[1])); }
    });
    if (el.dlv_list) el.dlv_list.addEventListener('click', (e) => {
      const del = e.target.closest('[data-dl-del]');
      if (del) { deleteDownloadItem(del.dataset.dlDel); return; }
      const row = e.target.closest('[data-dl-play]');
      if (row) { const pr = String(row.dataset.dlPlay || '').split(':'); playDownloaded(pr[0], Number(pr[1])); }
    });

    // ---- 设置（齿轮）/ 我的喜欢背景
    el.btn_settings.addEventListener('click', openSettingsModal);
    el.settings_bg_pick.addEventListener('click', () => { try { el.settings_bg_file.click(); } catch (_) {} });
    el.settings_bg_reset.addEventListener('click', resetLikesBg);
    el.settings_bg_file.addEventListener('change', onLikesBgPicked);
    if (el.settings_bg_presets) el.settings_bg_presets.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bg-preset]');
      if (btn) setBgPreset(btn.dataset.bgPreset);
    });
    if (el.settings_feed_source) el.settings_feed_source.addEventListener('click', openFeedSourceModal);
    if (el.feed_source_options) el.feed_source_options.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-feed-source]');
      if (btn) setFeedPlatform(btn.dataset.feedSource);
    });
    if (el.settings_my_downloads) el.settings_my_downloads.addEventListener('click', () => { closeModal('modal-settings'); openMyDownloadsModal(); });
    if (el.settings_check_update) el.settings_check_update.addEventListener('click', () => { checkForUpdate(true); });
    if (el.update_go) el.update_go.addEventListener('click', doUpdateNow);
    if (el.update_browser) el.update_browser.addEventListener('click', () => openUpdateInBrowser(false));
    if (el.dl_action) el.dl_action.addEventListener('click', doMyDownloadAction);
    if (el.dl_floating) el.dl_floating.addEventListener('click', openMyDownloadsModal);
    if (el.update_later) el.update_later.addEventListener('click', () => {
      // V1.0.18：下载中点「放到后台下载」→ 关闭更新弹窗和设置弹窗，回到 App 可继续听歌；下载在后台继续
      if (_updateDl.active) {
        try { closeModal('modal-update'); closeModal('modal-settings'); } catch (_) {}
        renderUpdateUI();
      }
    });

    // ---- 播放页：播放键左侧「☰ 更多」/ 右侧「评论」
    if (el.player_more) el.player_more.addEventListener('click', openMoreSheet);
    if (el.player_comments) el.player_comments.addEventListener('click', openCommentsSheet);
    if (el.modal_comments) el.modal_comments.addEventListener('click', (e) => {
      const pill = e.target.closest('.cmt-src-pill');
      if (pill && commentsState) {
        const idx = Number(pill.dataset.cmtSrc);
        if (isFinite(idx) && idx >= 0 && idx < commentsState.sources.length) {
          commentsState.active = idx;
          commentsState.autoPick = false;
          renderCommentsView();
          if (el.comments_list) el.comments_list.scrollTop = 0;
        }
        return;
      }
      if (e.target.closest('#comments-more-btn')) { loadMoreComments(); return; }
      if (e.target.closest('#comments-manual-btn')) {
        const inp = document.getElementById('comments-manual-input');
        rematchLocalComments(inp ? inp.value : '');
        return;
      }
      if (e.target.closest('#comments-match-edit')) {
        if (!commentsState) return;
        commentsState.manualOpen = !commentsState.manualOpen;
        renderCommentsView();
        if (commentsState.manualOpen) {
          const inp = document.getElementById('comments-manual-input');
          if (inp) { try { inp.focus(); } catch (_) {} }
        }
        return;
      }
      if (e.target.closest('#comments-retry-btn')) {
        if (!commentsState) return;
        (commentsState.sources || []).forEach((src) => { src.error = false; src.res = null; });
        delete state._commentsCache[commentsState.trackId];
        renderCommentsView();
        loadCommentsAllSources(commentsState.track, commentsState.token);
      }
    });
    if (el.modal_comments) el.modal_comments.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target && e.target.id === 'comments-manual-input') {
        e.preventDefault();
        rematchLocalComments(e.target.value);
      }
    });
    // ---- 更多面板（全屏歌词 / 加歌单 / 设为铃声 / 播放模式 / 倍速 / 本地下载 / 分享 / 音质）
    if (el.more_lyric_stage) el.more_lyric_stage.addEventListener('click', () => {
      closeModal('modal-more');
      setTimeout(() => { try { window.SuiTingLyricStage && window.SuiTingLyricStage.open(); } catch (_) {} }, 130);
    });
    if (el.more_addto) el.more_addto.addEventListener('click', () => { closeModal('modal-more'); if (state.currentTrackId) openAddToModal(state.currentTrackId); });
    if (el.more_ringtone) el.more_ringtone.addEventListener('click', nativeSetRingtone);
    if (el.more_mode) el.more_mode.addEventListener('click', cyclePlayMode);
    if (el.more_speed) el.more_speed.addEventListener('click', openSpeedSheet);
    if (el.more_download) el.more_download.addEventListener('click', nativeDownloadCurrent);
    if (el.more_share) el.more_share.addEventListener('click', () => { closeModal('modal-more'); openShareSheet(); });
    if (el.more_quality) el.more_quality.addEventListener('click', () => { closeModal('modal-more'); openQualityModal(); });
    if (el.more_mode_pill) el.more_mode_pill.addEventListener('click', cyclePlayMode);
    if (el.more_lattice) el.more_lattice.addEventListener('click', () => {
      closeModal('modal-more');
      setTimeout(() => { try { window.SuiTingLyricStage && window.SuiTingLyricStage.openQueue(); } catch (_) {} }, 130);
    });
    if (el.more_queue) el.more_queue.addEventListener('click', (e) => {
      const row = e.target.closest('[data-more-play]');
      if (!row) return;
      const t = getTrack(row.dataset.morePlay);
      if (t) { playTrack(t, { manual: true }); syncMoreSheet(); }
    });
    if (el.more_queue_more) el.more_queue_more.addEventListener('click', () => {
      state._moreQueueExpanded = !state._moreQueueExpanded;
      renderMoreQueue();
    });
    // 倍速滑杆：拖动即时生效
    if (el.speed_range) {
      el.speed_range.addEventListener('input', () => { setSpeed(parseFloat(el.speed_range.value), true); });
      el.speed_range.addEventListener('change', () => { setSpeed(parseFloat(el.speed_range.value), false); });
    }
    // 分享面板：复制链接 / 微信好友 / 微信朋友圈 / QQ好友 / QQ空间 / 新浪微博
    el.share_copy.addEventListener('click', doShareCopy);
    el.share_wechat.addEventListener('click', () => doShareTo('com.tencent.mm', '微信'));
    if (el.share_moments) el.share_moments.addEventListener('click', () => doShareTo('com.tencent.mm', '微信朋友圈'));
    el.share_qq.addEventListener('click', () => doShareTo('com.tencent.mobileqq', 'QQ'));
    if (el.share_qzone) el.share_qzone.addEventListener('click', () => doShareTo('com.qzone', 'QQ空间'));
    if (el.share_weibo) el.share_weibo.addEventListener('click', () => doShareTo('com.sina.weibo', '新浪微博'));

    // ---- 迷你播放条
    el.mini_open.addEventListener('click', openPlayer);
    el.mini_play.addEventListener('click', togglePlay);
    el.mini_next.addEventListener('click', playNext);

    // ---- 播放页
    el.player_close.addEventListener('click', closePlayer);
    el.player_play.addEventListener('click', togglePlay);
    el.player_next.addEventListener('click', playNext);
    el.player_prev.addEventListener('click', playPrev);
    el.player_like.addEventListener('click', () => { if (state.currentTrackId) toggleFavorite(state.currentTrackId); });
    if (el.settings_lyric_stage) el.settings_lyric_stage.addEventListener('click', () => {
      closeModal('modal-settings');
      setTimeout(() => { try { window.SuiTingLyricStage && window.SuiTingLyricStage.open(); } catch (_) {} }, 150);
    });
    if (el.settings_float_style) el.settings_float_style.addEventListener('click', () => {
      try { window.SuiTingLyricStage && window.SuiTingLyricStage.openFloatStyleModal && window.SuiTingLyricStage.openFloatStyleModal(); } catch (_) {}
    });
    if (el.settings_float_lyric) el.settings_float_lyric.addEventListener('click', () => {
      try {
        if (window.SuiTingLyricStage) {
          window.SuiTingLyricStage.toggleFloating();
          window.SuiTingLyricStage.refreshSettingsUI();
        }
      } catch (_) {}
    });
    // 点封面 / 歌词区域：切换「封面大图 ↔ 歌词」模式
    el.player_body.addEventListener('click', (e) => {
      if (e.target.closest('.lyric-line')) return;
      hideLyricPlayButtons();
      if (e.target.closest('#player-cover-wrap')) { el.player.classList.add('lyrics-mode'); return; }
      if (el.player.classList.contains('lyrics-mode') && !el.player_lyrics.querySelector('.lyrics-placeholder')) {
        el.player.classList.remove('lyrics-mode');
      }
    });
    // V1.5.15：点击歌词行或右侧三角播放键，跳到该句时间点并开始播放；操作后隐藏三角键
    if (el.player_lyrics) el.player_lyrics.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.lyric-play-btn') : null;
      const row = e.target && e.target.closest ? e.target.closest('.lyric-line') : null;
      if (!row) return;
      const track = getTrack(state.currentTrackId);
      if (!track || !Array.isArray(track.lyrics)) return;
      const idx = Number((btn && btn.dataset.lyricPlay) || row.dataset.lyi);
      const line = track.lyrics[idx];
      if (!line || typeof line.t !== 'number' || !isFinite(line.t)) return;
      e.preventDefault();
      e.stopPropagation();
      const shift = Number(getLyricShift(track)) || 0;
      let target = Math.max(0, line.t - shift);
      const dur = getDuration() || 0;
      if (dur > 0) target = Math.min(target, Math.max(0, dur - 0.15));
      seekTo(target);
      try { updateLyricHighlight(true); } catch (_) {}
      if (!state.isPlaying) togglePlay();
      hideLyricPlayButtons();
      try { syncNativeMediaState(true); } catch (_) {}
    });
    // 播放页进度条拖动
    el.seek_bar.addEventListener('pointerdown', (e) => startSeekDrag(e, el.seek_bar));

    // ---- 歌单详情
    el.pd_back.addEventListener('click', closePlaylistDetail);
    el.pd_play_all.addEventListener('click', () => {
      const st = state.pdState;
      if (!st) return;
      const tracks = pdSortedIds(st).map(getTrack).filter(Boolean);
      if (!tracks.length) { toast('歌单还是空的'); return; }
      playTrack(tracks[0], { queue: tracks.map((t) => t.id), manual: true });
    });
    el.pd_rename.addEventListener('click', () => {
      const st = state.pdState;
      if (st && st.type === 'pl') openCreateModal({ mode: 'rename', targetId: st.id });
    });
    el.pd_delete.addEventListener('click', () => {
      const st = state.pdState;
      if (!st || st.type !== 'pl') return;
      const pl = state.playlists.find((p) => p.id === st.id);
      if (!pl) return;
      openConfirm({
        title: '删除歌单',
        desc: '确定删除歌单「' + pl.name + '」？歌单里的歌曲不会从「我的喜欢」中删除。',
        confirmText: '删除歌单',
        onConfirm: function () { deletePlaylist(pl.id); closePlaylistDetail(); }
      });
    });
    el.pd_more.addEventListener('click', () => {
      const st = state.pdState;
      if (!st || st.type !== 'pl') return;
      const pl = state.playlists.find((p) => p.id === st.id);
      if (!pl) return;
      el.pdmore_title.textContent = pl.name;
      openModal('modal-pdmore');
    });
    el.pdmore_rename.addEventListener('click', () => {
      const st = state.pdState;
      closeModal('modal-pdmore');
      if (st && st.type === 'pl') openCreateModal({ mode: 'rename', targetId: st.id });
    });
    el.pdmore_delete.addEventListener('click', () => {
      const st = state.pdState;
      closeModal('modal-pdmore');
      if (!st || st.type !== 'pl') return;
      const pl = state.playlists.find((p) => p.id === st.id);
      if (!pl) return;
      openConfirm({
        title: '删除歌单',
        desc: '确定删除歌单「' + pl.name + '」？歌单里的歌曲不会从「我的喜欢」中删除。',
        confirmText: '删除歌单',
        onConfirm: function () { deletePlaylist(pl.id); closePlaylistDetail(); }
      });
    });

    // ---- V1.0.9：歌单详情（分享 / 搜索 / 排序 / 倒序播放 / 批量管理）
    if (el.pd_share_btn) el.pd_share_btn.addEventListener('click', openPlaylistShareSheet);
    if (el.pd_search_btn) el.pd_search_btn.addEventListener('click', () => {
      state._pdSearchOpen = !state._pdSearchOpen;
      if (!state._pdSearchOpen) { state._pdQuery = ''; if (el.pd_search_input) el.pd_search_input.value = ''; }
      renderPlaylistDetail();
      if (state._pdSearchOpen) { try { el.pd_search_input.focus(); } catch (_) {} }
    });
    if (el.pd_search_input) el.pd_search_input.addEventListener('input', () => { state._pdQuery = el.pd_search_input.value || ''; renderPlaylistDetail(); });
    if (el.pd_search_clear) el.pd_search_clear.addEventListener('click', () => { if (el.pd_search_input) el.pd_search_input.value = ''; state._pdQuery = ''; renderPlaylistDetail(); try { el.pd_search_input.focus(); } catch (_) {} });
    if (el.pd_sort_btn) el.pd_sort_btn.addEventListener('click', openPdSortSheet);
    if (el.pd_sort_reset) el.pd_sort_reset.addEventListener('click', () => { state._pdSort = 'default'; renderPlaylistDetail(); toast('已恢复默认排序'); });
    if (el.pd_sort_options) el.pd_sort_options.addEventListener('click', (e) => {
      const b = e.target.closest('.pd-sort-opt');
      if (!b) return;
      state._pdSort = b.dataset.pdSort || 'default';
      closeModal('modal-pd-sort');
      renderPlaylistDetail();
      toast('排序已更新');
    });
    if (el.pd_play_rev) el.pd_play_rev.addEventListener('click', () => {
      const st = state.pdState;
      if (!st) return;
      const tracks = pdSortedIds(st).map(getTrack).filter(Boolean);
      if (!tracks.length) { toast('歌单还是空的'); return; }
      playTrack(tracks[tracks.length - 1], { queue: tracks.map((t) => t.id), manual: true });
      toast('倒序播放：从最后一首开始往上听');
    });
    if (el.pd_batch_btn) el.pd_batch_btn.addEventListener('click', () => {
      const st = state.pdState;
      if (!st || !pdGetIds(st).length) { toast('歌单还是空的'); return; }
      state._pdBatch = true; state._pdSel = [];
      state._pdSearchOpen = false; state._pdQuery = '';
      if (el.pd_search_input) el.pd_search_input.value = '';
      renderPlaylistDetail();
    });
    if (el.pd_batch_done) el.pd_batch_done.addEventListener('click', () => { state._pdBatch = false; state._pdSel = []; renderPlaylistDetail(); });
    if (el.pd_sel_all) el.pd_sel_all.addEventListener('click', () => {
      const st = state.pdState;
      if (!st) return;
      const idsNow = pdGetIds(st).filter((id) => getTrack(id));
      const allSel = idsNow.length && idsNow.every((id) => state._pdSel.indexOf(id) >= 0);
      state._pdSel = allSel ? [] : idsNow.slice();
      renderPlaylistDetail();
    });
    if (el.pd_list) el.pd_list.addEventListener('click', (e) => {
      if (!state._pdBatch) return;
      const row = e.target.closest('[data-pd-select]');
      if (!row) return;
      const id = row.dataset.pdSelect;
      const i = state._pdSel.indexOf(id);
      if (i >= 0) state._pdSel.splice(i, 1); else state._pdSel.push(id);
      renderPlaylistDetail();
    });
    if (el.pd_batch_foot) el.pd_batch_foot.addEventListener('click', (e) => {
      const b = e.target.closest('[data-batch-act]');
      if (!b || b.disabled) return;
      const act = b.dataset.batchAct;
      if (act === 'add') openBatchAddTo();
      else if (act === 'download') batchDownloadSelected();
      else if (act === 'delete') batchDeleteSelected();
    });
    if (el.batch_addto_list) el.batch_addto_list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-batch-target]');
      if (!b) return;
      const tid = b.dataset.batchTarget;
      const ids = (state._pdSel || []).filter((id) => getTrack(id));
      closeModal('modal-batch-addto');
      if (!ids.length) return;
      let added = 0;
      let targetName = '我的喜欢';
      if (tid === '__fav__') {
        for (let i = ids.length - 1; i >= 0; i--) { if (state.favorites.indexOf(ids[i]) < 0) { state.favorites.unshift(ids[i]); if (state.favAt) state.favAt[ids[i]] = Date.now(); added++; } }
      } else {
        const pl = state.playlists.find((p) => p.id === tid);
        if (pl) { targetName = pl.name; ids.forEach((id) => { if (pl.trackIds.indexOf(id) < 0) { pl.trackIds.push(id); added++; } }); }
      }
      schedulePersist();
      if (state.currentTrackId) refreshLikeUI(state.currentTrackId);
      toast(added ? ('已添加 ' + added + ' 首到「' + targetName + '」') : '这些歌已经在目标歌单里了');
      renderPlaylistDetail();
      renderMine();
    });

    // ---- 弹层内的按钮
    el.create_pl_confirm.addEventListener('click', confirmCreateModal);
    el.create_pl_name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); confirmCreateModal(); } });
    el.addto_new.addEventListener('click', () => {
      const trackId = state._addtoTrackId;
      closeModal('modal-addto');
      openCreateModal({ mode: 'create', afterAddTrackId: trackId });
    });
    el.import_target.addEventListener('change', () => { syncImportTargetUI(); toggleImportNewNameRow(); });
    if (el.import_target_btn) el.import_target_btn.addEventListener('click', () => {
      if (el.import_target_list) el.import_target_list.classList.toggle('hidden');
    });
    if (el.import_target_list) el.import_target_list.addEventListener('click', (e) => {
      const op = e.target.closest('[data-imp-val]');
      if (!op) return;
      el.import_target.value = op.dataset.impVal;
      el.import_target_list.classList.add('hidden');
      syncImportTargetUI();
      toggleImportNewNameRow();
    });
    el.import_confirm.addEventListener('click', runImport);

    // ---- 系统事件
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { persistNow(); return; }
      // V1.0.8：回到 App 时识别剪贴板里的分享链接
      setTimeout(() => { try { tryOpenClipboardShareLink(); } catch (_) {} }, 600);
      // V1.5.12：切屏/切后台回来时同步原生更新状态与媒体控制卡片
      setTimeout(() => {
        try {
          if (window.AndroidNative) {
            const st = getUpdateNativeState();
            const status = Number((st && st.status) || 0);
            if (status === 8 && !_updateDl.ready) {
              const meta = loadUpdateMeta();
              if (meta && meta.tag) adoptNativeState(meta);
            } else if (_updateDl.active) refreshUpdateProgressFromNative();
            syncNativeMediaState(true);
          }
        } catch (_) {}
      }, 350);
      if (state.view === 'mine' && state._mineTab) {
        if (webDlSupported()) refreshWebDownloads().then(() => renderDownloadPanes());
        else renderDownloadPanes();
      }
    });
    window.addEventListener('focus', () => { setTimeout(() => { try { tryOpenClipboardShareLink(); } catch (_) {} }, 500); });
    window.addEventListener('pagehide', persistNow);
    window.addEventListener('beforeunload', persistNow);

    // ---- 安卓返回键（原生层通过 evaluateJavascript 调 window.__suitingBack）
    window.__suitingBack = function () {
      try {
        if (window.SuiTingLyricStage && window.SuiTingLyricStage.isQueueOpen && window.SuiTingLyricStage.isQueueOpen()) { window.SuiTingLyricStage.closeQueue(); return true; }
        if (window.SuiTingLyricStage && window.SuiTingLyricStage.isOpen()) { window.SuiTingLyricStage.close(); return true; }
        if (closeTopModal()) return true;
        if (state.playerOpen) { closePlayer(); return true; }
        if (el.playlist_detail && !el.playlist_detail.classList.contains('hidden')) { closePlaylistDetail(); return true; }
        if (state.view !== 'feed') { switchView('feed'); return true; }
      } catch (_) {}
      return false;
    };
    window.__androidBack = window.__suitingBack;

    // V1.5.12：通知栏 / 系统媒体控制 / 耳机线控回传
    window.__suitingNativeMediaAction = function (action) {
      try {
        const a = String(action || '');
        if (a === 'next') { playNext(); return true; }
        if (a === 'prev') { playPrev(); return true; }
        if (a === 'toggle') { togglePlay(); return true; }
        if (a === 'favorite') {
          if (state.currentTrackId) toggleFavorite(state.currentTrackId);
          try { syncNativeMediaState(true); } catch (_) {}
          return true;
        }
        if (a === 'play') { if (!state.isPlaying) togglePlay(); return true; }
        if (a === 'pause') { if (state.isPlaying) togglePlay(); return true; }
        if (a.indexOf('seek:') === 0) {
          const ms = Number(a.slice(5));
          if (isFinite(ms) && ms >= 0) {
            seekTo(ms / 1000);
            if (!state.isPlaying) togglePlay();
          }
          return true;
        }
      } catch (_) {}
      return false;
    };

    // 原生保活桥（可选）
    window.__suitingMinimize = function () {
      try {
        if (window.AndroidNative && window.AndroidNative.moveTaskToBack) { window.AndroidNative.moveTaskToBack(); return true; }
      } catch (_) {}
      return false;
    };
  }

  // =========================================================================
  // 18. 启动
  // =========================================================================
  function restoreCurrentUI() {
    const t = getTrack(state.currentTrackId);
    if (!t) { state.currentTrackId = null; return; }
    state.currentTime = state._resumeTime || 0;
    state.isPlaying = false;
    updateNowPlayingUI(t);
    updateTransportUI();
  }

  // =========================================================================
  // V1.0.8：剪贴板分享链接识别 —— 别人复制了我们分享的链接，打开 App 自动进入这首歌并播放
  // =========================================================================
  let _lastClipKey = '';
  let _clipChecking = false;
  function readClipboardText() {
    return new Promise((resolve) => {
      let done = false;
      const fin = (v) => { if (!done) { done = true; resolve(String(v || '')); } };
      try {
        if (window.AndroidNative && typeof window.AndroidNative.getClipboard === 'function') {
          const s = window.AndroidNative.getClipboard();
          if (s) { fin(s); return; }
        }
      } catch (_) {}
      try {
        if (window.SuiTingPlatform && SuiTingPlatform.isWeb && SuiTingPlatform.readClipboard) {
          SuiTingPlatform.readClipboard().then((t) => fin(t)).catch(() => fin(''));
          setTimeout(() => fin(''), 1700);
          return;
        }
      } catch (_) {}
      try {
        if (navigator.clipboard && navigator.clipboard.readText) {
          navigator.clipboard.readText().then((t) => fin(t)).catch(() => fin(''));
          setTimeout(() => fin(''), 900);
          return;
        }
      } catch (_) {}
      fin('');
    });
  }
  async function fetchAnyHtml(url) {
    try {
      const CH = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;
      if (CH && typeof CH.get === 'function') {
        const res = await CH.get({ url: url, headers: { 'User-Agent': navigator.userAgent || '' } });
        if (res && typeof res.data === 'string' && res.data) return res.data;
      }
    } catch (_) {}
    try { return await httpText(url, {}, 9000); } catch (_) {}
    return '';
  }
  function titleFromHtml(html) {
    if (!html) return '';
    let m = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
    if (m && m[1]) return m[1];
    m = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (m && m[1]) return m[1];
    return '';
  }
  async function resolveSharedTrackFromText(text) {
    const raw = String(text || '').trim();
    const um = raw.match(/https?:\/\/[^\s<>"']+/i);
    if (!um) return null;
    const url = um[0].replace(/[),.;!?，。；！？】》」'"]+$/, '');
    let m;
    // ① 汽水单曲分享链接
    if (/qishui|douyin/i.test(url) && (m = url.match(/[?&#]track_id=(\d+)/i) || url.match(/\/track\/(\d+)/i))) {
      const tid = m[1];
      const cand = { source: 'qishui', sourceId: tid, title: '汽水歌曲 ' + tid, artist: '', album: '', coverUrl: '', duration: 0, audioUrl: '', meta: { trackId: tid } };
      try {
        const sh = await S.fetchQishuiShare(tid);
        if (sh) { cand.title = sh.trackName || cand.title; cand.artist = sh.artistName || ''; cand.coverUrl = sh.coverUrl || ''; cand.duration = sh.duration || 0; }
      } catch (_) {}
      return candToTrack(cand);
    }
    // ② 网易云单曲链接
    if (/163\.com|163cn\.tv/i.test(url)) {
      if (/163cn\.tv/i.test(url)) {
        try { const ex = await expandShortUrl(url); const loc = ex.location || ex.finalUrl || ''; if (loc) { const t2 = await resolveSharedTrackFromText(loc); if (t2) return t2; } } catch (_) {}
      }
      m = url.match(/[?&#]id=(\d+)/i) || url.match(/\/song\/(\d+)/i);
      if (m && S.fetchNeteaseSongDetail) {
        try {
          const sd = await S.fetchNeteaseSongDetail(m[1]);
          if (sd) {
            const artists = (sd.artists || sd.ar || []).map((a) => a && a.name).filter(Boolean);
            const album = sd.album || sd.al || {};
            const cand = {
              source: 'netease', sourceId: String(sd.id), title: sd.name || '未知曲目',
              artist: artists.join(' / ') || '未知歌手', album: album.name || '',
              coverUrl: S.toHttps(album.picUrl || ''), duration: Math.round((sd.duration || sd.dt || 0) / 1000),
              audioUrl: '', meta: { urlId: String(sd.id), picId: album.picId ? String(album.picId) : '', lyricId: String(sd.id) }
            };
            const t3 = candToTrack(cand);
            if (t3) return t3;
          }
        } catch (_) {}
      }
    }
    // ③ QQ / 酷我 / 酷狗 / 其它：取分享页标题 → 搜索匹配
    try {
      const html = await fetchAnyHtml(url);
      let title = titleFromHtml(html);
      title = title.replace(/[-_–|]\s*(QQ音乐|酷我音乐|酷狗音乐|网易云音乐|汽水音乐|抖音).*$/i, '').trim();
      if (title) {
        let hits = [];
        if (/y\.qq\.com/i.test(url)) hits = await S.searchQQ(title, 3);
        else if (/kuwo/i.test(url)) hits = await S.searchKuwo(title, 3);
        else if (/kugou/i.test(url)) hits = await S.searchKugou(title, 3);
        else hits = await S.searchAllMerged(title, 3);
        if (hits && hits.length) return candToTrack(hits[0]);
      }
    } catch (_) {}
    return null;
  }
  async function tryOpenSharedText(text) {
    if (!text || !/https?:\/\//i.test(text)) return false;
    if (!/(qishui\.douyin\.com|music\.douyin\.com|douyin\.com|163\.com|163cn\.tv|y\.qq\.com|c6\.y\.qq\.com|kuwo\.cn|kugou\.com)/i.test(text)) return false;
    const key = text.trim().slice(0, 400);
    if (key === _lastClipKey) return false;
    _lastClipKey = key;
    const t = await resolveSharedTrackFromText(text);
    if (!t) return false;
    toast('已识别到分享链接，正在播放「' + (t.title || '') + '」');
    playTrack(t, { queue: [t.id], manual: true });
    openPlayer();
    return true;
  }
  async function tryOpenClipboardShareLink(force) {
    if (_clipChecking) return;
    if (!force && (state.playerOpen || anyModalOpen() || state._resolving)) return;
    _clipChecking = true;
    try {
      const text = await readClipboardText();
      await tryOpenSharedText(text);
    } finally { _clipChecking = false; }
  }

  // V1.5.10：好友点开随听歌单短链接（#p=短码 / #pd=压缩包）时，直接打开导入弹窗并预填链接
  function openSharedPlaylistFromHash() {
    try {
      const m = String(location.hash || '').match(/^#(p|pd)=([A-Za-z0-9_\-]+)/i);
      if (!m) return;
      const link = location.href;
      if (!el.modal_import || !el.import_input) return;
      el.import_input.value = '';
      if (el.import_new_name) el.import_new_name.value = '';
      if (el.import_status) el.import_status.textContent = '';
      const allowMp4 = !!window.AndroidNative && !(window.SuiTingPlatform && window.SuiTingPlatform.isWeb);
      const mp4Row = el.import_pick_mp4 && el.import_pick_mp4.parentElement;
      if (mp4Row) mp4Row.classList.toggle('hidden', !allowMp4);
      if (!allowMp4) { state._importMp4Files = []; if (el.import_mp4_input) el.import_mp4_input.value = ''; if (el.import_mp4_list) { el.import_mp4_list.classList.add('hidden'); el.import_mp4_list.innerHTML = ''; } }
      fillImportTargetOptions();
      openModal('modal-import');
      el.import_input.value = link;
      if (el.import_status) el.import_status.textContent = '已打开好友分享的随听歌单，选择「导入到」后点「开始导入」';
      try { history.replaceState(null, '', location.pathname + location.search); } catch (_) {}
    } catch (_) {}
  }

  function boot() {
    cacheEls();
    loadState();
    try { persistNow(); } catch (_) {}   // V1.1.7：启动即落盘核心备份（喜欢/歌单/设置），覆盖安装也不丢
    applyLikesBg();   // V1.0.7：自定义背景图立即覆盖整个 App（默认背景已由 index.html 同 URL 预加载）
    syncMoreSheet();  // V1.0.8：启动即把已保存的播放模式/倍速/音质同步到「更多」面板

    // 恢复 UI 选择态
    document.querySelectorAll('.mode-chip').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.feedMode));
    document.querySelectorAll('#source-chips .src-chip').forEach((b) => b.classList.toggle('active', b.dataset.source === state.searchSource));
    if (el.search_input) el.search_input.value = state.searchQuery || '';
    refreshSearchInputUI();

    bindEvents();
    try {
      if (window.SuiTingLyricStage) {
        window.SuiTingLyricStage.init({
          getTrack: () => getTrack(state.currentTrackId),
          getQueue: () => (state.queue || []).map((id) => getTrack(id)).filter(Boolean),
          getQueueIndex: () => state.queueIndex,
          playQueueTrack: (id) => {
            const tr = getTrack(id);
            if (tr) playTrack(tr, { queue: (state.queue || []).slice(), manual: true });
          },
          getTime: () => getCurrentTime(),
          getLyricShift: () => {
            const tr = getTrack(state.currentTrackId);
            return tr ? getLyricShift(tr) : 0;
          },
          getDuration: () => getDuration(),
          isPlaying: () => !!state.isPlaying,
          getSpeed: () => currentSpeed(),
          isLiked: () => !!(state.currentTrackId && isFav(state.currentTrackId)),
          toggleLike: () => { if (state.currentTrackId) toggleFavorite(state.currentTrackId); },
          playPause: () => togglePlay(),
          prev: () => playPrev(),
          next: () => playNext(),
          seek: (t) => seekTo(t),
          loadLyrics: () => {
            const tr = getTrack(state.currentTrackId);
            if (tr && !tr.isVideo && hasLyricsSource(tr) && !(tr.lyrics && tr.lyrics.length) && tr.lyricsState !== 'loading') loadLyricsFor(tr);
          },
          toast: (m) => toast(m)
        });
      }
    } catch (_) {}
    showView(state.view);
    restoreCurrentUI();
    renderMine();
    refreshSearchInputUI();
    setTimeout(() => { try { openSharedPlaylistFromHash(); } catch (_) {} }, 1050);
    hydrateLocalMedia();   // V1.0.10：回填已导入的本地 MP4（IndexedDB）
    try { hydrateBiliCache(); } catch (_) {}   // V1.5.3：回填 B 站音频本地缓存

    if (state.view === 'feed') {
      renderFeed();
      if (state.feedPools[state.feedMode] && state.feedPools[state.feedMode].length) {
        if (syncFeedToCurrent()) { /* 沿用上次曲目，不自动播 */ }
        else if (!state.currentTrackId) onFeedIndexChange();
      } else {
        loadFeedBatch(state.feedMode, { autoplay: true });
      }
    } else if (state.view === 'search') {
      if (state.searchQuery && state.searchResults.length) { renderSearchResults(); renderSearchStatus(); }
      else if (!state.searchQuery) renderSearchHistory();
    }

    updateTransportUI();
    updateFeedLoadingUI();
    startUiLoop();

    // V1.0.17：若上次有未安装完成的更新下载，恢复悬浮进度条 / 我的下载入口
    setTimeout(() => { try { restoreUpdateDownloadOnLaunch(); } catch (_) {} }, 900);
    // V1.1.7：主存储被清时从 IndexedDB 异步恢复「我的喜欢 / 歌单」
    setTimeout(() => { try { restoreFromIdbIfNeeded(); } catch (_) {} }, 80);
    // V1.0.10：打开软件自动检查新版本；发现新版本立即弹窗（左「现在更新」/ 右「下次更新」）
    (function scheduleLaunchUpdateCheck() {
      const P = window.SuiTingPlatform || {};
      const nativeApp = !!window.AndroidNative || !!P.isIOS;
      if (!nativeApp) return;
      let tries = 0;
      const run = () => {
        if (_updateChecking) return;
        if ((anyModalOpen() || state.playerOpen) && tries++ < 3) {
          setTimeout(run, 2200);
          return;
        }
        try { checkForUpdate(false); } catch (_) {}
      };
      setTimeout(run, 1250);
    })();

    // V1.0.8：打开 App 后识别剪贴板里复制的分享链接 → 直接进歌并播放
    setTimeout(() => { try { tryOpenClipboardShareLink(); } catch (_) {} }, 1600);

    // V1.0.8 web / iOS：链接参数 ?share= / ?url= / ?text=（含 PWA share_target 分享进来）直接进歌
    try {
      const sharedText = (window.SuiTingPlatform && SuiTingPlatform.sharedTextFromUrl) ? SuiTingPlatform.sharedTextFromUrl() : '';
      if (sharedText) {
        setTimeout(() => {
          tryOpenSharedText(sharedText).then((ok) => {
            if (ok) { try { history.replaceState(null, '', location.pathname); } catch (_) {} }
          });
        }, 1650);
      }
    } catch (_) {}

    // 网页 / iOS PWA：首次触摸时尝试读一次剪贴板（浏览器要求用户手势；不支持 / 拒绝就静默跳过）
    let _clipGestureTried = false;
    document.addEventListener('pointerdown', function () {
      if (_clipGestureTried) return;
      const P = window.SuiTingPlatform;
      if (!(P && P.isWeb)) return;
      if (!(window.isSecureContext && navigator.clipboard && navigator.clipboard.readText)) return;
      _clipGestureTried = true;
      setTimeout(() => { try { tryOpenClipboardShareLink(); } catch (_) {} }, 500);
    }, true);

    // web / iOS：启动后把 IndexedDB 里的离线下载回填到「我的 → 下载 / 视频」
    if (webDlSupported()) {
      setTimeout(() => { refreshWebDownloads().then(() => { if (state.view === 'mine') renderDownloadPanes(); }); }, 0);
    }

    // V1.1.4：开屏等当前默认背景解码完成就收起（另两张继续后台预加载）；首屏即完整清晰背景，不先糊后清/不黑块
    // 切换其他背景时如果刚好还没解码完，也会等解码完成再整张替换，绝不显示半成品
    const splash = $('splash');
    if (splash) {
      let dismissed = false;
      const dismissSplash = () => {
        if (dismissed) return;
        dismissed = true;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          splash.classList.add('out');
          setTimeout(() => { try { if (splash.parentNode) splash.parentNode.removeChild(splash); } catch (_) {} }, 190);
        }));
      };
      const minDelay = new Promise((r) => setTimeout(r, 60));
      // V1.1.9：首屏最多等当前背景 900ms（命中缓存通常 <100ms），不再让慢网把开屏拖到 4 秒以上；其余背景随后空闲预热
      const maxWait = new Promise((r) => setTimeout(r, 900));
      const curSel = bgCurrentValue().match(/^preset:(red|miku|star)$/);
      const readyFirst = curSel ? loadBgPresetImage(curSel[1]) : Promise.resolve();
      Promise.race([Promise.all([minDelay, readyFirst]).then(() => true), maxWait]).then(() => {
        dismissSplash();
        setTimeout(() => { try { scheduleBgPresetPreload(); } catch (_) {} }, 700);
      });
    } else {
      setTimeout(() => { try { scheduleBgPresetPreload(); } catch (_) {} }, 1400);
    }

    // 定时持久化播放进度
    setInterval(() => { if (state.isPlaying) persistNow(); }, 20000);

    // 首次触摸后尝试预热 audio
    const warm = () => { try { ensureAudio(); } catch (_) {} document.removeEventListener('pointerdown', warm, true); };
    document.addEventListener('pointerdown', warm, true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})();