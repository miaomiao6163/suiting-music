/* 随听音乐 · 音源层（无 DOM 依赖，可在浏览器 / Capacitor WebView / Node 中复用）
 *
 * 支持音源：汽水音乐(qishui)、网易云(netease)、QQ音乐(qq)、哔哩哔哩(bilibili)、酷我(kuwo)、酷狗(kugou)
 *  - 汽水音乐：抖音车机公开检索接口 + 汽水分享页（音频直链 + KRC 歌词 + 翻译）+ qs.91lx.cn 兜底
 *  - 网易云：GD Studio API
 *  - QQ：vkeys API
 *  - 酷我：oiapi API
 *  - 酷狗：酷狗网页版搜索 + 匿名 getSongInfo
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SuitingSources = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // 常量
  // ---------------------------------------------------------------------------
  const SOURCE_ORDER = ['qishui', 'netease', 'qq', 'bilibili', 'kuwo', 'kugou'];
  const SOURCE_LABELS = {
    qishui: '汽水音乐',
    netease: '网易云音乐',
    qq: 'QQ音乐',
    kuwo: '酷我音乐',
    kugou: '酷狗音乐',
    bilibili: '哔哩哔哩'
  };
  const SOURCE_SHORT = { qishui: '汽水', netease: '网易云', qq: 'QQ', bilibili: 'B站', kuwo: '酷我', kugou: '酷狗' };
  const FEED_SOURCES = ['qishui', 'netease', 'qq'];
  function normalizeFeedSource(src) {
    src = String(src || 'qishui').toLowerCase();
    return FEED_SOURCES.indexOf(src) >= 0 ? src : 'qishui';
  }
  const QUALITY_ORDER = ['hires', 'flac', '320', '128'];
  const QUALITY_LABELS = { hires: 'Hi-Res 母带', flac: 'FLAC 无损', '320': '320k 高品质', '128': '128k 标准' };

  const QISHUI_API_BASE = 'https://open.douyin.com/api/luna/v1/platform';
  const QISHUI_TOKEN_BASE = 'https://open.qishui.com/api/luna/v1/platform';
  const QISHUI_SHARE_BASE = 'https://music.douyin.com/qishui/share/track';
  const QISHUI_ALT_BASE = 'https://qs.91lx.cn/';
  const CORS_PROXY = 'https://proxy.cors.dev/';
  const GD_BASE = 'https://music-api.gdstudio.xyz/api.php';
  const VKEYS_BASE = 'https://api.vkeys.cn/v2/music/tencent';
  const VKEYS_LINK_BASE = 'https://api.vkeys.cn/music/tencent/song/link';
  function isPublicWebOrigin() {
    const P = window.SuiTingPlatform || {};
    if (!P.isWeb) return false;
    const h = String(location.hostname || '');
    return !/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(h);
  }
  const KUWO_BASE = 'https://oiapi.net/api/Kuwo';
  const KUGOU_SEARCH = 'https://songsearch.kugou.com/song_search_v2';
  const KUGOU_PLAY = 'https://m.kugou.com/app/i/getSongInfo.php';
  const NETEASE_API = 'https://music.163.com/api';
  const QQ_TOPLIST = 'https://c.y.qq.com/v8/fcg-bin/fcg_v8_toplist_cp.fcg';

  // V1.0.7：第三方音源偶发返回「酷我登录状态已过期，请您重新登录酷我音乐账号」之类的授权/登录提示文案，
  // 这些文案会被当成歌名/歌手渲染出来。统一识别并丢弃，永不显示给用户。
  const BAD_SOURCE_TEXT = /登录状态|重新登录|登录已过期|登录已失效|请先登录|请登录|扫码登录|授权登录|未授权|授权已过期|授权失败|账号异常|账号已过期|账号已失效/;
  function isBadSourceText(s) { return !!s && BAD_SOURCE_TEXT.test(String(s)); }
  function isBadRow(x) {
    if (!x) return true;
    return isBadSourceText(x.title || x.song || x.name || '') || isBadSourceText(x.artist || x.singer || '');
  }

  // 评论区图片：把各种可能的字段（数组 / 对象 / 字符串）统一抽成 url 数组
  function extractImageUrls(v, out) {
    if (!v) return;
    if (typeof v === 'string') {
      if (/^https?:\/\//i.test(v) && out.indexOf(v) < 0) out.push(v);
      return;
    }
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) extractImageUrls(v[i], out);
      return;
    }
    if (typeof v === 'object') {
      const cand = v.url_list || v.urls || v.uri || v.url || v.src || v.image_url || v.pic_url
        || v.origin_url || v.large_url || v.medium_url || v.thumb_url || v.thumb;
      if (cand) extractImageUrls(cand, out);
    }
  }
  function collectCommentImages(c) {
    const out = [];
    if (!c || typeof c !== 'object') return out;
    ['images', 'image_list', 'pic_urls', 'pictures', 'attachments', 'img_list', 'image_urls',
      'imageUrlList', 'pics', 'photos', 'image_url', 'imageUrl', 'picUrl', 'pic_url', 'image'].forEach((k) => {
      if (c[k]) extractImageUrls(c[k], out);
    });
    return out.slice(0, 9);
  }

  const UA = {
    qishuiCar: 'com.luna.music.car/1.1.33',
    qishuiOpen: 'LunaOpenSDK/1.0.10',
    qishuiShare: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
    desktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    kugouMobile: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1'
  };

  // 汽水开放平台（client token 流程）公共参数
  const QISHUI_OPEN_COMMON = {
    aid: '765213', app_id: '765213', app_name: 'byte_autoservice_lite',
    version_code: '100010', version_name: '1.0.10', channel: 'bydSong',
    sdk_aid: '753999', caller_name: 'luna_open_sdk', sdk_version_code: '100000100',
    sdk_version_name: '0.0.1', sdk_channel: 'Test',
    vehicle_type: 'BYD', device_brand: 'BYD', device_type: 'BYD',
    device_platform: 'android', resolution: '1920x1080', os_version: '13', ac: 'wifi'
  };
  const QISHUI_DEVICE_ID = '7382910461829304751';
  let _qsTokenCache = null;

  function qishuiOpenQuery() {
    return new URLSearchParams(Object.assign({}, QISHUI_OPEN_COMMON, {
      device_id: QISHUI_DEVICE_ID, did: QISHUI_DEVICE_ID, iid: QISHUI_DEVICE_ID,
      vehicle_id: 'qishui-' + QISHUI_DEVICE_ID,
      _timestamp: String(Math.floor(Date.now() / 1000)),
      _nonce: String(Math.floor(Math.random() * 65535) + 1)
    })).toString();
  }
  async function qishuiClientToken(force) {
    if (!force && _qsTokenCache && Date.now() - _qsTokenCache.at < 25 * 60 * 1000) return _qsTokenCache.token;
    const j = await fetchJSON(QISHUI_TOKEN_BASE + '/client/token/get/?' + qishuiOpenQuery() + '&trigger_type=cold_start', {
      headers: { 'User-Agent': UA.qishuiOpen }
    }, 9000);
    if (!j || !j.client_token) throw new Error('QISHUI_NO_TOKEN');
    _qsTokenCache = { token: j.client_token, at: Date.now() };
    return j.client_token;
  }
  // 汽水开放平台 POST 接口（搜索/歌单/推荐流）——带 client token，自动重试一次过期
  async function qishuiPlatform(path, body) {
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const token = await qishuiClientToken(attempt > 0);
        const j = await fetchJSON(QISHUI_API_BASE + path + '?' + qishuiOpenQuery(), {
          method: 'POST',
          headers: {
            'User-Agent': UA.qishuiOpen, 'Content-Type': 'application/json', 'access-token': token
          },
          body: JSON.stringify(Object.assign({ common_params: {} }, body || {}))
        }, 12000);
        const errNo = Number((j && (j.err_no || (j.data && j.data.error_code))) || 0);
        if (errNo) {
          lastErr = new Error('QISHUI_ERR_' + errNo);
          if (errNo === 28001008) { _qsTokenCache = null; continue; }
          throw lastErr;
        }
        return (j && j.data) || {};
      } catch (e) {
        lastErr = e;
        if (attempt === 0 && /TOKEN|28001008|TIMEOUT|network/i.test(String(e && e.message))) { _qsTokenCache = null; continue; }
        throw e;
      }
    }
    throw lastErr || new Error('QISHUI_FAIL');
  }

  // ---------------------------------------------------------------------------
  // 基础工具
  // ---------------------------------------------------------------------------
  function toHttps(u) {
    return u ? String(u).replace(/^http:\/\//i, 'https://') : '';
  }
  function toAbs(u, base) {
    if (!u) return '';
    try { return new URL(String(u), base).href; } catch (_) { return String(u); }
  }
  function uuid() {
    try {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    } catch (_) {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  // 繁体 → 简体（常用字，用于歌名/歌手归一化匹配）
  const TRAD_MAP = {
    '週': '周', '傑': '杰', '倫': '伦', '説': '说', '說': '说', '祕': '秘', '愛': '爱', '夢': '梦',
    '聽': '听', '風': '风', '雲': '云', '電': '电', '華': '华', '語': '语', '樂': '乐', '國': '国',
    '時': '时', '間': '间', '開': '开', '關': '关', '飛': '飞', '點': '点', '線': '线', '紅': '红', '昇': '升', '織': '织',
    '藍': '蓝', '萬': '万', '與': '与', '無': '无', '來': '来', '還': '还', '這': '这', '為': '为',
    '對': '对', '過': '过', '會': '会', '裡': '里', '樣': '样', '氣': '气', '實': '实', '現': '现',
    '陳': '陈', '鄧': '邓', '張': '张', '劉': '刘', '黃': '黄', '許': '许', '楊': '杨', '蔡': '蔡',
    '孫': '孙', '韋': '韦', '蘇': '苏', '盧': '卢', '蕭': '萧', '謝': '谢', '齊': '齐', '葉': '叶',
    '溫': '温', '嵐': '岚', '吳': '吴', '憲': '宪', '榮': '荣', '銘': '铭', '軒': '轩', '潔': '洁',
    '儀': '仪', '靜': '静', '傳': '传', '說': '说', '誰': '谁', '麼': '么', '嗎': '吗', '車': '车',
    '長': '长', '門': '门', '問': '问', '間': '间', '陽': '阳', '陰': '阴', '際': '际', '離': '离',
    '難': '难', '雙': '双', '邊': '边', '發': '发', '頭': '头', '顏': '颜', '願': '愿', '類': '类',
    '飛': '飞', '餘': '余', '駒': '驹', '馬': '马', '魚': '鱼', '鳥': '鸟', '龍': '龙', '鳳': '凤'
  };
  function foldText(str) {
    let s = String(str || '').toLowerCase();
    s = s.replace(/[\(（\[【].*?[\)）\]】]/g, '');
    s = s.replace(/[-–—_·•.,!?'":;~`!@#$%^&*+=/\\|\s]/g, '');
    return s.replace(/./g, ch => TRAD_MAP[ch] || ch);
  }
  function primaryArtistKey(artist) {
    const first = String(artist || '').split(/[\/,&、，xX×]|feat\.?/i)[0] || artist;
    return foldText(first);
  }
  // V1.1.5：严格同曲校验（参考 Apache-2.0 LX Music 的 versionChars / ±5s / 歌手归一化思路）
  // 目标：宁可继续播放试听，也绝不拿翻唱、伴奏、Live、DJ/Remix、变速版或无关歌顶替。
  const VERSION_GROUPS = {
    instrumental: ['instrumental', 'inst', 'karaoke', 'backing track', 'minus one', 'minus vocal', 'no vocal', 'off vocal', 'vocal removed', '伴奏', '伴唱', '卡拉ok', '纯音乐', '无人声', '去人声', '消音', 'オフボーカル', 'インスト', '반주', '노래방'],
    live: ['live', 'concert', 'tour', 'festival', 'stage', 'session', '现场', '演唱会', '巡演', '音乐会', 'ライブ', '공연', '라이브'],
    cover: ['cover', 'tribute', 'rendition', 'remake', '翻唱', '致敬', '改编', 'カバー', '커버'],
    remix: ['remix', 'mix', 'club', 'dance', 'extended', 'house', 'edm', 'dj', 'dub', 'trap', '混音', '重混', '电音', 'リミックス', '리믹스'],
    acoustic: ['acoustic', 'unplugged', 'stripped', '原声', '不插电', 'アコースティック', '어쿠스틱'],
    demo: ['demo', '小样', '试听', 'デモ', '데모'],
    speed: ['slowed', 'slowed reverb', 'sped up', 'speed up', 'nightcore', '慢速', '加速', '变速', 'ナイトコア'],
    medley: ['medley', 'mashup', '串烧', '联唱', '组曲', '片段', '剪辑版', 'cut', 'snippet', 'teaser'],
    special: ['piano', 'guitar', 'orchestra', 'symphony', 'violin', '钢琴', '吉他', '管弦乐', '小提琴', 'ピアノ', 'ギター', '피아노', '기타']
  };
  const VERSION_GROUP_NAMES = Object.keys(VERSION_GROUPS);
  const _versionTokenReCache = {};
  function _escapeRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  function _versionTokenRe(tok) {
    if (_versionTokenReCache[tok]) return _versionTokenReCache[tok];
    // 英文/数字 token 必须处在词边界，避免 "Alive" 被当成 "Live"；中文/日文/韩文直接包含匹配
    const isWordToken = /^[\x00-\x7f]+$/.test(tok) && /[a-z0-9]/i.test(tok);
    const re = isWordToken
      ? new RegExp('(^|[^a-z0-9])' + _escapeRe(tok).replace(/\s+/g, '\\s+') + '($|[^a-z0-9])', 'i')
      : null;
    _versionTokenReCache[tok] = re;
    return re;
  }
  function versionGroupsOf(str) {
    const text = String(str || '').toLowerCase();
    const out = [];
    for (let i = 0; i < VERSION_GROUP_NAMES.length; i++) {
      const group = VERSION_GROUP_NAMES[i];
      const tokens = VERSION_GROUPS[group];
      for (let j = 0; j < tokens.length; j++) {
        const tok = tokens[j];
        const re = _versionTokenRe(tok);
        const hit = re ? re.test(text) : text.indexOf(tok) >= 0;
        if (hit) { out.push(group); break; }
      }
    }
    return out;
  }
  function versionSignatureOf(str) {
    return versionGroupsOf(str).sort().join(',');
  }
  function stripVersionTokens(str) {
    let out = String(str || '').toLowerCase();
    for (let i = 0; i < VERSION_GROUP_NAMES.length; i++) {
      const tokens = VERSION_GROUPS[VERSION_GROUP_NAMES[i]];
      for (let j = 0; j < tokens.length; j++) {
        const tok = tokens[j];
        const re = _versionTokenRe(tok);
        if (re) out = out.replace(new RegExp(re.source, 'gi'), '$1 $2');
        else out = out.split(tok).join(' ');
      }
    }
    return out;
  }
  function stripFeatFromTitle(str) {
    return String(str || '')
      .replace(/[\(（\[【]\s*(?:feat\.?|ft\.?|featuring|with)\s+[^\)）\]】]*[\)）\]】]/ig, ' ')
      .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, ' ');
  }
  function baseTitleKey(str) {
    const cleaned = stripVersionTokens(stripFeatFromTitle(String(str || '')));
    return foldText(cleaned);
  }
  function numberSignature(str) {
    const m = String(str || '').match(/\d+/g);
    return m ? m.join(',') : '';
  }
  function artistNamesOf(artist) {
    const raw = String(artist || '').trim();
    if (!raw) return [];
    const parts = raw
      .replace(/[\(（\[【][^\)）\]】]*[\)）\]】]/g, ' ')
      .split(/\s+(?:feat\.?|ft\.?|featuring|with)\s+|\s*[\/、,&，;；|]\s*|\s+[xX×]\s+/i);
    const out = [];
    parts.forEach((p) => {
      const k = foldText(p);
      if (!k) return;
      if (/^(未知歌手|未知|unknown|unknownartist|variousartists|群星|佚名)$/.test(k)) return;
      if (out.indexOf(k) < 0) out.push(k);
    });
    return out;
  }
  function canonicalArtistKey(artist) {
    return artistNamesOf(artist).slice().sort().join('|');
  }
  function artistMatchResult(targetArtist, candArtist) {
    const a = artistNamesOf(targetArtist);
    const b = artistNamesOf(candArtist);
    if (!a.length) return { ok: true, score: 0, known: false, exact: false };
    if (!b.length) return { ok: false, reason: 'artist_unknown' };
    const inter = a.filter((x) => b.indexOf(x) >= 0);
    if (!inter.length) return { ok: false, reason: 'artist_mismatch' };
    const exact = a.length === b.length && inter.length === a.length;
    return { ok: true, score: exact ? 55 : 30, known: true, exact };
  }
  function durationSec(v) {
    let n = Number(v) || 0;
    if (n > 10000) n = n / 1000;
    return Math.round(n);
  }
  function titleMatchResult(targetTitle, candTitle) {
    const a = baseTitleKey(targetTitle);
    const b = baseTitleKey(candTitle);
    if (!a || !b) return { ok: false, reason: 'title_empty' };
    if (numberSignature(a) !== numberSignature(b)) return { ok: false, reason: 'title_number_mismatch' };
    if (a === b) return { ok: true, score: 100, exact: true };
    const short = a.length <= b.length ? a : b;
    const long = a.length <= b.length ? b : a;
    if (short.length < 2 || long.length === 0) return { ok: false, reason: 'title_mismatch' };
    if (long.indexOf(short) < 0) return { ok: false, reason: 'title_mismatch' };
    if (short.length / long.length < 0.65) return { ok: false, reason: 'title_too_short' };
    return { ok: true, score: 68, exact: false };
  }
  function matchSameTrack(track, cand) {
    if (!track || !cand || !cand.title) return { ok: false, reason: 'empty', score: -1 };
    const targetSig = versionSignatureOf([track.title, track.album || track.subtitle || ''].join(' '));
    const candSig = versionSignatureOf([cand.title, cand.album || ''].join(' '));
    if (targetSig !== candSig) return { ok: false, reason: 'version_mismatch', score: -1, targetVersion: targetSig, candVersion: candSig };
    const tm = titleMatchResult(track.title, cand.title);
    if (!tm.ok) return { ok: false, reason: tm.reason, score: -1 };
    const am = artistMatchResult(track.artist, cand.artist);
    if (!am.ok) return { ok: false, reason: am.reason, score: -1 };
    // 目标歌手未知时只允许歌名完全一致，避免模糊命中
    if (!am.known && !tm.exact) return { ok: false, reason: 'artist_unknown_title_fuzzy', score: -1 };
    const td = durationSec(track.duration);
    const cd = durationSec(cand.duration);
    let durationScore = 0;
    let durationDiff = 0;
    if (td > 0 && cd > 0) {
      durationDiff = Math.abs(td - cd);
      if (durationDiff > 5) return { ok: false, reason: 'duration_mismatch', score: -1, diff: durationDiff };
      durationScore = durationDiff <= 1 ? 35 : (durationDiff <= 3 ? 25 : 15);
    }
    let albumScore = 0;
    const ta = foldText(track.album || track.subtitle || '');
    const ca = foldText(cand.album || '');
    if (ta && ca && ta === ca) albumScore = 10;
    return {
      ok: true,
      score: tm.score + am.score + durationScore + albumScore,
      exactTitle: tm.exact,
      exactArtist: am.exact,
      durationDiff: durationDiff
    };
  }
  // 保留括号里的版本说明（Live / 加速版 / 伴奏 / DJ 阿若版...），只去掉 feat 和常见标点
  function _foldKeepBrackets(str) {
    let s = String(str || '').toLowerCase();
    s = s.replace(/[-–—_·•.,!?'":;~`!@#$%^&*+=/\\|\s]/g, '');
    s = s.replace(/[\(\)（）\[\]【】]/g, '');
    return s.replace(/./g, ch => TRAD_MAP[ch] || ch);
  }
  // 去掉已识别的版本关键词和歌名本身后，剩余的版本限定词（如「阿若版」「粤语版」）
  function trackQualifierKey(title) {
    const noFeat = stripFeatFromTitle(String(title || ''));
    const base = foldText(noFeat);
    let full = _foldKeepBrackets(stripVersionTokens(noFeat));
    if (!full) return '';
    if (base && full.indexOf(base) >= 0) full = full.replace(base, '');
    return full;
  }
  function _trackIdHash(str) {
    let h = 2166136261;
    for (let i = 0; i < String(str || '').length; i++) {
      h ^= String(str).charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }
  // V1.5.9：不同版本（Live / 加速版 / 伴奏 / DJ 版 / 粤语版）必须拥有独立 id，
  // 否则搜索列表里多个版本会写到同一个 state.remote[id]，导致点 A 播 B、歌词串到别的版本。
  function trackId(title, artist, album) {
    const base = 'm:' + foldText(title) + ':' + (primaryArtistKey(artist) || 'any');
    const sig = versionSignatureOf([title || '', album || ''].join(' '));
    const qual = trackQualifierKey(title);
    if (!sig && !qual) return base;
    return base + ':v:' + (sig || 'x') + (qual ? ':q:' + _trackIdHash(qual) : '');
  }

  // ---------------------------------------------------------------------------
  // 网络：带超时的 fetch（同时兼容浏览器 / CapacitorHttp / Node）
  // ---------------------------------------------------------------------------
  function withTimeout(promise, ms, label) {
    return new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        reject(new Error('TIMEOUT' + (label ? ':' + label : '')));
      }, ms);
      Promise.resolve(promise).then(v => {
        if (done) return;
        done = true; clearTimeout(timer); resolve(v);
      }, e => {
        if (done) return;
        done = true; clearTimeout(timer); reject(e);
      });
    });
  }

  // V1.5.5：安卓 Capacitor WebView 里 fetch 有时不走 CapacitorHttp（跨域被拦），
  // 歌词/搜索请求失败时原生通道再兜底一次，确保 QQ/LRCLIB 歌词能加载出来。
  async function nativeTextFetch(url, options) {
    const C = window.Capacitor;
    if (!C) return null;
    const headers = { 'User-Agent': UA.desktop, 'Accept': 'application/json, text/plain, */*' };
    try { new Headers((options && options.headers) || {}).forEach((v, k) => { headers[k] = v; }); } catch (_) {}
    const decode = (r) => {
      if (!r || r.status < 200 || r.status >= 300 || r.data == null) return null;
      return (typeof r.data === 'string') ? r.data : JSON.stringify(r.data);
    };
    try {
      if (C.Plugins && C.Plugins.CapacitorHttp && typeof C.Plugins.CapacitorHttp.get === 'function') {
        const t = decode(await C.Plugins.CapacitorHttp.get({ url: String(url), headers: headers, responseType: 'text' }));
        if (t != null) return t;
      }
    } catch (_) {}
    try {
      if (typeof C.nativePromise === 'function') {
        const t = decode(await C.nativePromise('CapacitorHttp', 'request', { url: String(url), method: (options && options.method) || 'GET', headers: headers, responseType: 'text' }));
        if (t != null) return t;
      }
    } catch (_) {}
    return null;
  }
  async function fetchText(url, opts, timeout) {
    timeout = timeout || 9000;
    const options = Object.assign({}, opts || {});
    let ctrl = null;
    try {
      if (typeof AbortController !== 'undefined') {
        ctrl = new AbortController();
        options.signal = ctrl.signal;
      }
    } catch (_) {}
    let timer = null;
    const guard = new Promise((_, reject) => {
      timer = setTimeout(() => {
        try { if (ctrl) ctrl.abort(); } catch (_) {}
        reject(new Error('TIMEOUT'));
      }, timeout);
    });
    const work = (async () => {
      let res = null;
      try { res = await fetch(url, options); } catch (err) {
        const alt = await nativeTextFetch(url, options);
        if (alt != null) return alt;
        throw err;
      }
      if (!res || !res.ok) {
        const alt = await nativeTextFetch(url, options);
        if (alt != null) return alt;
        throw new Error('HTTP ' + (res && res.status));
      }
      return await res.text();
    })();
    try {
      return await Promise.race([work, guard]);
    } finally {
      clearTimeout(timer);
      try { work.catch(() => {}); } catch (_) {}
    }
  }

  async function fetchJSON(url, opts, timeout) {
    const txt = await fetchText(url, opts, timeout || 9000);
    try {
      return JSON.parse(txt);
    } catch (_) {
      throw new Error('BAD_JSON');
    }
  }

  // ---------------------------------------------------------------------------
  // 歌词工具
  // ---------------------------------------------------------------------------
  function decodeLrcEntities(s) {
    return String(s || '')
      .replace(/\\r\\n|\\n/g, '\n')
      .replace(/&apos;|&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  }

  function parseLrc(raw) {
    const cleaned = decodeLrcEntities(raw);
    const lines = [];
    const plainLines = [];
    // V1.5.7：支持 LRC 标准 [offset:+/-毫秒] 元数据（正数表示整首歌词需要延后）
    let lrcOffsetSec = 0;
    const offMatch = cleaned.match(/\[offset\s*:\s*([+-]?\d+(?:\.\d+)?)\s*\]/i);
    if (offMatch) {
      const ms = Number(offMatch[1]) || 0;
      if (Math.abs(ms) <= 30000) lrcOffsetSec = ms / 1000;
    }
    cleaned.split(/\r?\n/).forEach(line => {
      const tags = [...line.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
      const text = line.replace(/\[[^\]]+\]/g, '').trim();
      if (!text) return;
      plainLines.push(text);
      if (tags.length) {
        tags.forEach(m => {
          const frac = m[3] ? Number('0.' + m[3].padEnd(3, '0')) : 0;
          lines.push({ t: Math.max(0, Number(m[1]) * 60 + Number(m[2]) + frac + lrcOffsetSec), text });
        });
      }
    });
    if (lines.length) return { lines: lines.sort((a, b) => a.t - b.t), synced: true };
    if (plainLines.length >= 2) {
      return { lines: plainLines.map((text, idx) => ({ t: idx * 4, text })), synced: false };
    }
    return { lines: [], synced: false };
  }

  // 把翻译 LRC 按时间/序号对齐到原文行
  function alignTranslation(origLines, transRaw) {
    const orig = (origLines || []).map(l => ({ t: l.t, text: l.text, tr: '' }));
    if (!orig.length) return orig;
    const tr = parseLrc(transRaw).lines;
    if (!tr.length) return orig;
    if (tr.length === orig.length && tr.every((x, i) => Math.abs(x.t - orig[i].t) > 0.5)) {
      // 时间轴完全对不上但行数相同：按序号对齐
      for (let i = 0; i < orig.length; i++) orig[i].tr = tr[i].text;
      return orig;
    }
    let hit = 0;
    for (let i = 0; i < orig.length; i++) {
      let best = null, bestD = 0.85;
      for (let j = 0; j < tr.length; j++) {
        const d = Math.abs(tr[j].t - orig[i].t);
        if (d < bestD) { bestD = d; best = tr[j]; }
      }
      if (best) { orig[i].tr = best.text; hit++; }
    }
    if (hit === 0 && tr.length === orig.length) {
      for (let i = 0; i < orig.length; i++) orig[i].tr = tr[i].text;
    }
    return orig;
  }

  // ===========================================================================
  // 汽水音乐 (qishui)
  // ===========================================================================
  function qishuiCarQuery() {
    const p = new URLSearchParams({
      aid: '765213', app_id: '765213', app_name: 'luna_music_car',
      version_code: '101035', version_name: '1.1.35', channel: 'byd',
      sdk_aid: '753999', caller_name: 'luna_open_sdk', luna_sdk_version_code: '101033',
      sdk_version_name: '1.1.33', sdk_channel: 'byd', device_platform: 'android',
      _timestamp: String(Math.floor(Date.now() / 1000)),
      _nonce: String(Math.floor(Math.random() * 65535) + 1)
    });
    return p.toString();
  }

  function qishuiCoverUrl(c) {
    if (!c) return '';
    if (typeof c === 'string') return toHttps(c);
    const urls = c.urls || [];
    const base = urls[0] || 'https://p3-luna.douyinpic.com/img/';
    const uri = c.uri || '';
    if (!uri) return toHttps(c.url || '');
    const prefix = c.template_prefix || 'tplv-b829550vbb';
    const tpl = c.template ? ('~' + c.template) : ('~' + prefix + '-resize:400:400.webp');
    return base + uri + tpl;
  }

  // 汽水 track 实体（搜索/歌单/推荐流通用）→ 候选
  function qishuiTrackToCand(tr) {
    if (!tr || !tr.base_info || !tr.base_info.id) return null;
    const b = tr.base_info;
    const rel = tr.related_info || {};
    const artists = (rel.artist_links || []).map(a => a && (a.name || a.simple_display_name)).filter(Boolean);
    const cover = qishuiCoverUrl(tr.display_info && tr.display_info.cover_url);
    const li = (tr.display_info && tr.display_info.lyric_info) || {};
    const ltMap = li.lang_translations || {};
    let transLrc = '';
    for (const k of Object.keys(ltMap)) {
      if (ltMap[k] && ltMap[k].content) { transLrc = ltMap[k].content; break; }
    }
    const meta = { trackId: String(b.id) };
    if (rel.album_link && rel.album_link.id) meta.albumId = String(rel.album_link.id);
    if (transLrc) meta.transLrc = transLrc;
    return {
      source: 'qishui',
      sourceId: String(b.id),
      title: b.name || '未知曲目',
      artist: artists.join(' / ') || '未知歌手',
      album: (rel.album_link && rel.album_link.name) || '',
      coverUrl: cover,
      duration: Math.round((b.duration_ms || 0) / 1000),
      audioUrl: '',
      meta
    };
  }

  function qishuiExtractCands(data, type, limit) {
    const out = [];
    const groups = (data && data.result_groups) || [];
    for (const g of groups) {
      for (const it of (g.data || [])) {
        const tr = it && it.entity && it.entity[type || 'track'];
        const c = qishuiTrackToCand(tr);
        if (!c) continue;
        out.push(c);
        if (limit && out.length >= limit) return out;
      }
    }
    return out;
  }

  function parseQishuiCarSearch(j, limit) {
    return qishuiExtractCands(j && j.data, 'track', limit);
  }

  // 开放平台版搜索（client token 流程；车机接口失效时兜底）
  async function searchQishuiOpen(q, limit) {
    const data = await qishuiPlatform('/search/', {
      q: q, cursor: '0', search_id: uuid(), from_search_id: uuid(),
      search_method: 'input', search_type: 'track', search_scene: 'normal',
      scene_name: 'search', ab_param: '', last_viewed_media: {}
    });
    return qishuiExtractCands(data, 'track', limit);
  }

  async function searchQishuiCar(q, limit) {
    const url = QISHUI_API_BASE + '/search/?' + qishuiCarQuery();
    const body = JSON.stringify({
      common_params: { user_id: '' },
      q: q,
      search_type: 'track',
      cursor: '0',
      search_method: 'input',
      search_id: uuid(),
      from_search_id: '',
      search_scene: 'main',
      scene_name: 'search'
    });
    const j = await fetchJSON(url, {
      method: 'POST',
      headers: {
        'User-Agent': UA.qishuiCar,
        'Content-Type': 'application/json',
        'x-luna-teen-mode': '0',
        'x-luna-is-background-req': '0',
        'x-luna-background-type': '0'
      },
      body: body
    }, 10000);
    return parseQishuiCarSearch(j, limit);
  }

  // 兜底：qs.91lx.cn（汽水公开解析站）
  async function searchQishuiAlt(q, limit) {
    const j = await fetchJSON(QISHUI_ALT_BASE + '?action=search&q=' + encodeURIComponent(q), {
      headers: { 'User-Agent': UA.desktop }
    }, 12000);
    if (!j || !j.ok || !j.data || !Array.isArray(j.data.items)) return [];
    return j.data.items.slice(0, limit).map(x => {
      let title = x.name || '';
      let artist = (x.artists && x.artists.length ? x.artists.join(' / ') : x.artist) || '未知歌手';
      // 有些条目 name 形如 "歌名 - 歌手"
      if (title && artist && title.endsWith(' - ' + artist)) title = title.slice(0, title.length - artist.length - 3);
      const meta = { trackId: String(x.id) };
      if (x.preview_duration) meta.previewHint = x.preview_duration;
      return {
        source: 'qishui',
        sourceId: String(x.id),
        title: title || '未知曲目',
        artist: artist,
        album: x.album || '',
        coverUrl: toHttps(x.cover_large || x.cover || ''),
        duration: Math.round(Number(x.duration || 0)),
        audioUrl: '',
        meta
      };
    });
  }

  async function searchQishui(q, limit) {
    limit = limit || 10;
    let rows = [];
    try { rows = await searchQishuiCar(q, limit); } catch (_) { rows = []; }
    if (!rows.length) {
      try { rows = await searchQishuiOpen(q, limit); } catch (_) { rows = []; }
    }
    if (!rows.length) {
      try { rows = await searchQishuiAlt(q, limit); } catch (_) { rows = []; }
    }
    return rows;
  }

  // —— 汽水视频（随听里刷出的视频音乐）——
  function qishuiVideoPlayUrl(vid) {
    if (!vid) return '';
    return 'https://www.douyin.com/aweme/v1/play/?video_id=' + encodeURIComponent(vid) + '&ratio=720p&line=0';
  }

  async function searchQishuiVideo(q, limit) {
    limit = limit || 6;
    const url = QISHUI_API_BASE + '/search/?' + qishuiCarQuery();
    const j = await fetchJSON(url, {
      method: 'POST',
      headers: {
        'User-Agent': UA.qishuiCar, 'Content-Type': 'application/json',
        'x-luna-teen-mode': '0', 'x-luna-is-background-req': '0', 'x-luna-background-type': '0'
      },
      body: JSON.stringify({
        common_params: { user_id: '' }, q: q, search_type: 'video', cursor: '0',
        search_method: 'input', search_id: uuid(), from_search_id: '',
        search_scene: 'main', scene_name: 'search'
      })
    }, 10000);
    const groups = (j && j.data && j.data.result_groups) || [];
    const out = [];
    for (const g of groups) {
      for (const it of (g.data || [])) {
        const v = it && it.entity && it.entity.video;
        if (!v || !v.base_info) continue;
        const b = v.base_info;
        const vid = b.vid || '';
        if (!vid) continue;
        const cover = (v.display_info && v.display_info.cover_url) || {};
        const coverUrl = (cover.urls && cover.urls[0]) || '';
        let title = String(b.title || '').trim() || '汽水音乐 · 视频';
        if (title.length > 60) title = title.slice(0, 58) + '…';
        const artist = '汽水音乐 · 视频';
        out.push({
          source: 'qishui', sourceId: 'vid:' + vid, title: title, artist: artist, album: '',
          coverUrl: coverUrl, duration: Math.round((b.duration_ms || 0) / 1000),
          audioUrl: '', isVideo: true,
          meta: { vid: vid, videoId: String(b.video_id || ''), videoUrl: qishuiVideoPlayUrl(vid), w: b.width || 0, h: b.height || 0 }
        });
        if (out.length >= limit) return out;
      }
    }
    return out;
  }

  // 汽水推荐流（默认「流行」模式用）
  async function fetchQishuiFeed(count) {
    count = count || 20;
    try {
      const d = await qishuiPlatform('/feed/song-tab/', {
        played_media: [], is_first_request: true, with_client_cache: false,
        is_did_first_request: false, count: count,
        feed_preference: {
          scene_mode_id: null, scene_mode_select_time: null, preference_mode: null,
          total_request_count: 1, preference_mode_request_count: 1, current_mode_request_count: 1
        }
      });
      const items = Array.isArray(d.items) ? d.items : [];
      const out = [];
      for (const it of items) {
        const tr = it && it.entity && it.entity.media && it.entity.media.track_entity;
        const c = qishuiTrackToCand(tr);
        if (c) out.push(c);
      }
      return out;
    } catch (_) { return []; }
  }

  // —— 汽水歌单（分享链接导入：playlist_id）——
  // 先用备用公开接口（网页版走 CORS 代理，避免浏览器跨域失败），再走开放平台 playlist/detail，
  // 拿不到（私密/「我的喜欢」等）再解析公开分享页 SSR 数据
  async function qishuiPlaylistViaAlt(playlistId, limit) {
    limit = limit || 300;
    const api = QISHUI_ALT_BASE + '?action=playlist&id=' + encodeURIComponent(String(playlistId));
    let j = null;
    try { j = await fetchJSON(api, {}, 7000); } catch (_) {}
    if (!j || !j.ok) {
      j = await fetchJSON(CORS_PROXY + api, {}, 12000);
    }
    if (!j || !j.ok) throw new Error('QISHUI_PL_ALT_FAIL');
    const d = j.data || {};
    const pl = d.playlist || {};
    const rows = Array.isArray(d.tracks) ? d.tracks : [];
    const out = [];
    for (let i = 0; i < rows.length && out.length < limit; i++) {
      const t = rows[i];
      if (!t || !t.id || !t.name) continue;
      let artist = t.artist || '';
      if (!artist && Array.isArray(t.artists)) {
        artist = t.artists.map((a) => (typeof a === 'string' ? a : (a && a.name) || '')).filter(Boolean).join(' / ');
      }
      out.push({
        source: 'qishui', sourceId: String(t.id), title: t.name || '未知曲目',
        artist: artist || '未知歌手', album: t.album || '',
        coverUrl: t.cover || t.cover_large || '',
        duration: Math.round(Number(t.duration) || 0) || 0,
        audioUrl: '', meta: { trackId: String(t.id) }
      });
    }
    return { title: pl.name || pl.title || '', tracks: out, count: Number(pl.track_count) || out.length };
  }

  async function qishuiPlaylistDetail(playlistId, limit) {
    limit = limit || 300;
    if (isPublicWebOrigin()) {
      try {
        const alt = await qishuiPlaylistViaAlt(playlistId, limit);
        if (alt && alt.tracks && alt.tracks.length) return alt;
      } catch (_) {}
    }
    let cursor = '0';
    let title = '';
    const out = [];
    const seenIds = {};
    try {
      // V1.0.7：开放平台 playlist/detail 每页实际只回 30~36 条（count=100 也会被截），
      // 之前最多翻 5 页（约 160 首）→ 大歌单导不全。这里翻到 has_more=false 为止（上限 16 页 ≈ 500 首）。
      for (let page = 0; page < 16 && out.length < limit; page++) {
        const d = await qishuiPlatform('/playlist/detail/', {
          playlist_id: String(playlistId), owner_id: '', count: 100, cursor: String(cursor), type: null
        });
        if (!title) {
          const bi = (d.playlist && d.playlist.base_info) || {};
          title = bi.title || '';
        }
        const ents = d.media_entities || [];
        for (const e of ents) {
          const tr = e.track_entity || (e.entity && e.entity.media && e.entity.media.track_entity) || e;
          const c = qishuiTrackToCand(tr);
          if (c && !seenIds[c.sourceId]) { seenIds[c.sourceId] = 1; out.push(c); }
          if (out.length >= limit) break;
        }
        const next = String(d.next_cursor == null ? '' : d.next_cursor);
        if (!d.has_more || !next || next === cursor) break;
        cursor = next;
      }
    } catch (_) {}
    if (out.length) return { title: title, tracks: out };
    try {
      const sh = await qishuiPlaylistShareDetail(playlistId, limit);
      if (sh && sh.tracks && sh.tracks.length) return sh;
    } catch (_) {}
    try {
      const alt = await qishuiPlaylistViaAlt(playlistId, limit);
      if (alt && alt.tracks && alt.tracks.length) return alt;
    } catch (_) {}
    return { title: title, tracks: out };
  }

  // —— 汽水分享页 SSR 数据（track 分享页 / playlist 分享页共用）——
  // 页面里 `_ROUTER_DATA = {...}` 是一大段 JSON，用括号配平截取（不能简单用正则，JSON 字符串里可能有 }）
  function parseQishuiRouterData(html) {
    const s = String(html || '');
    const i = s.indexOf('_ROUTER_DATA');
    if (i < 0) return null;
    const start = s.indexOf('{', i);
    if (start < 0) return null;
    let depth = 0, inStr = false, esc = false;
    for (let k = start; k < s.length; k++) {
      const ch = s[k];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(s.slice(start, k + 1)); } catch (_) { return null; }
        }
      }
    }
    return null;
  }

  // 分享页 playlist_page.medias[].entity.track（旧版 track 实体）→ 候选
  function qishuiShareTrackToCand(tr) {
    if (!tr || !tr.id) return null;
    if (tr.base_info && tr.base_info.id) return qishuiTrackToCand(tr);
    const artists = (tr.artists || []).map(a => a && (a.name || a.simple_display_name)).filter(Boolean);
    const album = tr.album || {};
    return {
      source: 'qishui',
      sourceId: String(tr.id),
      title: tr.name || '未知曲目',
      artist: artists.join(' / ') || '未知歌手',
      album: album.name || '',
      coverUrl: qishuiCoverUrl(album.url_cover),
      duration: Math.round((Number(tr.duration) || 0) / 1000),
      audioUrl: '',
      meta: { trackId: String(tr.id) }
    };
  }

  // 从汽水歌单分享页 HTML 里直接解析整张歌单（短链接展开后的页面正文也能直接喂进来）
  function qishuiPlaylistShareFromHtml(html, limit) {
    limit = limit || 200;
    const data = parseQishuiRouterData(html);
    const ld = (data && data.loaderData) || {};
    let page = ld.playlist_page;
    if (!page) {
      for (const k of Object.keys(ld)) {
        if (ld[k] && Array.isArray(ld[k].medias)) { page = ld[k]; break; }
      }
    }
    if (!page || !Array.isArray(page.medias)) return null;
    const info = page.playlistInfo || {};
    const out = [];
    for (const m of page.medias) {
      const ent = m && m.entity;
      const tr = (ent && (ent.track || ent.track_entity)) || (ent && ent.media && ent.media.track_entity) || null;
      const c = qishuiShareTrackToCand(tr);
      if (c) out.push(c);
      if (out.length >= limit) break;
    }
    return { title: info.title || info.public_title || '', tracks: out, count: Number(info.count_tracks) || out.length };
  }

  // 汽水歌单分享页（music.douyin.com/qishui/share/playlist?playlist_id=xxx）
  // 公开分享页 SSR 里直接带整张歌单曲目，包括「我的喜欢」这类在开放平台接口里拿不到的歌单
  async function qishuiPlaylistShareDetail(playlistId, limit) {
    limit = limit || 200;
    const url = 'https://music.douyin.com/qishui/share/playlist?playlist_id=' + encodeURIComponent(String(playlistId));
    let html = '';
    try { html = await fetchText(url, { headers: { 'User-Agent': UA.qishuiShare } }, 9000); } catch (_) {}
    if (!html && isPublicWebOrigin()) {
      try { html = await fetchText(CORS_PROXY + url, { headers: { 'User-Agent': UA.qishuiShare } }, 15000); } catch (_) {}
    }
    if (!html) throw new Error('QISHUI_PL_SHARE_FETCH_FAIL');
    const res = qishuiPlaylistShareFromHtml(html, limit);
    if (!res) throw new Error('QISHUI_PL_SHARE_NO_DATA');
    return res;
  }

  // 汽水「热歌榜」：搜「热歌榜」歌单 → 取最像排行榜的那个歌单曲目
  async function fetchQishuiHotChart(limit) {
    limit = limit || 30;
    try {
      const data = await qishuiPlatform('/search/', {
        q: '热歌榜', cursor: '0', search_id: uuid(), from_search_id: uuid(),
        search_method: 'input', search_type: 'playlist', search_scene: 'normal',
        scene_name: 'search', ab_param: '', last_viewed_media: {}
      });
      const groups = (data && data.result_groups) || [];
      const pls = [];
      for (const g of groups) {
        for (const it of (g.data || [])) {
          const pl = it && it.entity && it.entity.playlist;
          const bi = pl && pl.base_info;
          if (bi && bi.id && bi.title) pls.push(bi);
        }
      }
      const best = pls.find(x => /热歌/.test(x.title) && /(排行|榜)/.test(x.title)) ||
        pls.find(x => /热歌/.test(x.title)) || pls[0];
      if (best) {
        const det = await qishuiPlaylistDetail(best.id, limit);
        if (det.tracks && det.tracks.length) return det.tracks.slice(0, limit);
      }
    } catch (_) {}
    try { return await searchQishui('抖音热歌', limit); } catch (_) { return []; }
  }

  // 汽水分享页（SSR 页面里的 _ROUTER_DATA 含音频直链 + 逐句歌词')
  async function fetchQishuiShare(tid) {
    const url = QISHUI_SHARE_BASE + '?track_id=' + encodeURIComponent(tid);
    let html = '';
    try { html = await fetchText(url, { headers: { 'User-Agent': UA.qishuiShare } }, 9000); } catch (_) {}
    if (!html && isPublicWebOrigin()) {
      // 网页版：汽水分享页无 CORS 头，走公共转接通道（与歌单接口一致）
      try { html = await fetchText(CORS_PROXY + url, { headers: { 'User-Agent': UA.qishuiShare } }, 15000); } catch (_) {}
    }
    if (!html) throw new Error('QISHUI_FETCH_FAIL');
    const m = html.match(/_ROUTER_DATA\s*=\s*(\{[\s\S]*?\});/);
    if (!m) throw new Error('QISHUI_NO_DATA');
    const data = JSON.parse(m[1]);
    const ld = data.loaderData || {};
    let page = ld.track_page;
    if (!page) {
      for (const k of Object.keys(ld)) {
        if (ld[k] && ld[k].audioWithLyricsOption) { page = ld[k]; break; }
      }
    }
    const a = page && page.audioWithLyricsOption;
    if (!a || !a.url) throw new Error('QISHUI_NO_AUDIO');
    const dur = Number(a.duration) || 0;
    const preview = (a.group_playable_level && a.group_playable_level !== 'free')
      || (Number(a.previewStart) > 0.5 && Math.abs(Number(a.previewEnd || dur) - dur) > 1.5 && dur > 0)
      || (Number(a.offsetDuration) > 0 && Number(a.offsetDuration) < dur - 5);
    let lyrics = null;
    if (a.lyrics && Array.isArray(a.lyrics.sentences)) {
      lyrics = a.lyrics.sentences
        .map(s => ({ t: (Number(s.startMs) || 0) / 1000, text: String(s.text || '').trim() }))
        .filter(x => x.text);
      if (!lyrics.length) lyrics = null;
    }
    // 汽水评论（只读）：分享页 commentsStruct
    let comments = null;
    let commentCount = 0;
    try {
      const cs = a.commentsStruct;
      if (cs) {
        commentCount = Number(cs.count || 0) || (Array.isArray(cs.comments) ? cs.comments.length : 0);
        if (Array.isArray(cs.comments) && cs.comments.length) {
          comments = cs.comments.map(c => {
            // V1.0.7：真实结构是 c.user_artist_info.user_brief.{nickname, medium_avatar_url.urls[0]}
            // 之前只读 c.user 导致评论没有头像/昵称
            const uai = (c && c.user_artist_info) || {};
            const u = uai.user_brief || uai.user || (c && c.user) || {};
            const av = (u.medium_avatar_url && (u.medium_avatar_url.urls || [])[0])
              || (u.avatar_medium && (u.avatar_medium.urls || [])[0])
              || (u.avatar_larger && (u.avatar_larger.urls || [])[0])
              || (u.avatar_thumb && (u.avatar_thumb.urls || [])[0])
              || u.avatar_url || '';
            return {
              user: u.nickname || u.public_name || u.unique_id || u.short_id || '用户',
              avatar: av || '',
              content: String((c && c.content) || '').trim(),
              time: Number((c && c.time_created) || 0) || 0,
              likes: Number((c && (c.count_digged || c.digg_count)) || 0) || 0,
              replies: Number((c && c.count_reply) || 0) || 0,
              ip: (c && c.ip_label) || '',
              images: collectCommentImages(c)
            };
          }).filter(x => x.content || (x.images && x.images.length));
        }
      }
    } catch (_) {}
    return {
      url: toAbs(a.url, 'https://music.douyin.com/'),
      preview: !!preview,
      duration: dur,
      coverUrl: a.coverURL || '',
      trackName: a.trackName || '',
      artistName: a.artistName || '',
      lyrics: lyrics,
      comments: comments,
      commentCount: commentCount
    };
  }

  async function fetchQishuiAltTrack(tid) {
    const api = QISHUI_ALT_BASE + '?action=track&id=' + encodeURIComponent(tid);
    let j = null;
    try { j = await fetchJSON(api, { headers: { 'User-Agent': UA.desktop } }, 8000); } catch (_) {}
    if ((!j || !j.ok || !j.data) && isPublicWebOrigin()) {
      // 网页版直连无 CORS 头，走公共转接通道拿音频直链 + LRC 歌词
      try { j = await fetchJSON(CORS_PROXY + api, { headers: { 'User-Agent': UA.desktop } }, 15000); } catch (_) {}
    }
    if (!j || !j.ok || !j.data) throw new Error('ALT_NO_DATA');
    const t = j.data.track || {};
    const s = j.data.stream || {};
    if (!s.url) throw new Error('ALT_NO_STREAM');
    return {
      url: s.url,
      preview: !!s.preview,
      duration: Number(s.duration || t.duration || 0),
      coverUrl: t.cover_large || t.cover || '',
      trackName: t.name || '',
      artistName: t.artist || '',
      lyricRaw: j.data.lyric || '',
      lyrics: null
    };
  }

  async function resolveQishui(cand) {
    const tid = cand.sourceId || (cand.meta && cand.meta.trackId);
    if (!tid) return null;
    try {
      const s = await fetchQishuiShare(tid);
      if (s && s.url) {
        const out = {
          url: s.url,
          preview: s.preview,
          qualityTag: s.preview ? '试听 60s' : '高音质',
          duration: s.duration || 0,
          coverUrl: s.coverUrl || '',
          lyrics: s.lyrics || null
        };
        // 补齐翻译：优先用搜索时带回来的 lang_translations；没有且疑似日文歌则再查 seo_track
        if (out.lyrics && out.lyrics.length) {
          let transLrc = (cand.meta && cand.meta.transLrc) || '';
          if (!transLrc && looksJapanese(out.lyrics)) {
            try {
              const st = await fetchQishuiSeoTrack(tid);
              if (st && st.translations) {
                for (const k of Object.keys(st.translations)) {
                  if (st.translations[k]) { transLrc = st.translations[k]; break; }
                }
              }
            } catch (_) {}
          }
          if (transLrc) out.lyrics = alignTranslation(out.lyrics, transLrc);
        }
        return out;
      }
    } catch (_) {}
    try {
      const s = await fetchQishuiAltTrack(tid);
      if (s && s.url) {
        let lyrics = null;
        if (s.lyricRaw) {
          const parsed = parseLrc(s.lyricRaw);
          if (parsed.lines.length) lyrics = parsed.lines.map(l => ({ t: l.t, text: l.text, tr: '' }));
        }
        if (lyrics && lyrics.length && cand.meta && cand.meta.transLrc) {
          lyrics = alignTranslation(lyrics, cand.meta.transLrc);
        }
        return {
          url: s.url,
          preview: s.preview,
          qualityTag: s.preview ? '试听 60s' : '高音质',
          duration: s.duration || 0,
          coverUrl: s.coverUrl || '',
          lyrics: lyrics
        };
      }
    } catch (_) {}
    return null;
  }

  function looksJapanese(lines) {
    const sample = (lines || []).slice(0, 20).map(l => l.text || '').join('');
    return /[\u3040-\u30ff]/.test(sample);
  }

  // 汽水 H5 SEO 接口：含翻译歌词（仅日文等需要翻译的歌有值）
  async function fetchQishuiSeoTrack(tid) {
    const api = 'https://beta-luna.douyin.com/luna/h5/seo_track?track_id=' + encodeURIComponent(tid) + '&device_platform=web';
    let j = null;
    try { j = await fetchJSON(api, { headers: { 'User-Agent': UA.desktop } }, 8000); } catch (_) {}
    if (!j && isPublicWebOrigin()) {
      try { j = await fetchJSON(CORS_PROXY + api, { headers: { 'User-Agent': UA.desktop } }, 12000); } catch (_) {}
    }
    const ly = (j && j.lyric) || {};
    return {
      content: ly.content || '',
      translations: ly.translations || {}
    };
  }

// ===========================================================================
  // 网易云（官方 web API 直连；gdstudio 兜底）
  // ===========================================================================
  function neteaseHeaders() {
    return { 'User-Agent': UA.desktop, Referer: 'https://music.163.com/' };
  }
  function neteaseCandFromSong(s) {
    if (!s || !s.id) return null;
    const artists = (s.artists || s.ar || []).map(a => a && a.name).filter(Boolean);
    const album = s.album || s.al || {};
    return {
      source: 'netease',
      sourceId: String(s.id),
      title: s.name || '未知曲目',
      artist: artists.join(' / ') || '未知歌手',
      album: album.name || '',
      coverUrl: toHttps(album.picUrl || ''),
      duration: Math.round((s.duration || s.dt || 0) / 1000),
      audioUrl: '',
      meta: { urlId: String(s.id), picId: album.picId ? String(album.picId) : '', lyricId: String(s.id) }
    };
  }
  async function searchNeteaseDirect(q, limit) {
    const url = NETEASE_API + '/search/get/web?csrf_token=&s=' + encodeURIComponent(q) +
      '&type=1&offset=0&total=true&limit=' + (limit || 10);
    const j = await fetchJSON(url, { headers: neteaseHeaders() }, 9000);
    const songs = (j && j.result && j.result.songs) || [];
    return songs.slice(0, limit || 10).map(neteaseCandFromSong).filter(Boolean);
  }
  function gdBitrateChain(q) {
    if (q === 'hires') return ['999', '740', '320', '192', '128'];
    if (q === 'flac') return ['740', '999', '320', '192', '128'];
    if (q === '320') return ['320', '192', '128'];
    return ['128', '192'];
  }
  function formatGdQualityTag(url, brNum, fallbackBr) {
    const isFlac = /\.flac(\?|$)/i.test(String(url || '')) || Number(brNum) >= 740 || Number(fallbackBr) >= 740;
    if (isFlac) {
      const k = Number(brNum);
      if (k > 1000) return `Hi-Res FLAC ${k}k`;
      return k >= 740 ? `FLAC 无损 ${k}k` : 'FLAC 无损';
    }
    return `${brNum || fallbackBr || '320'}k`;
  }
  async function searchNeteaseGd(q, limit) {
    limit = limit || 10;
    const p = new URLSearchParams({ types: 'search', source: 'netease', name: q, count: String(limit), pages: '1' });
    const rows = await fetchJSON(GD_BASE + '?' + p.toString(), {}, 9000);
    if (!Array.isArray(rows)) return [];
    return rows.slice(0, limit).map(x => ({
      source: 'netease',
      sourceId: String(x.id),
      title: x.name || '未知曲目',
      artist: Array.isArray(x.artist) ? x.artist.join(' / ') : (x.artist || '未知歌手'),
      album: x.album || '',
      coverUrl: '',
      duration: 0,
      audioUrl: '',
      meta: { urlId: String(x.url_id || x.id), picId: x.pic_id || '', lyricId: String(x.lyric_id || x.id) }
    }));
  }
  async function searchNetease(q, limit) {
    limit = limit || 10;
    try { const rows = await searchNeteaseDirect(q, limit); if (rows.length) return rows; } catch (_) {}
    try { return await searchNeteaseGd(q, limit); } catch (_) { return []; }
  }

  async function resolveNeteaseDirect(cand, quality) {
    const id = (cand.meta && cand.meta.urlId) || cand.sourceId;
    if (!id) return null;
    const chain = (quality === 'hires' || quality === 'flac') ? ['999000', '320000', '192000', '128000']
      : (quality === '320' ? ['320000', '128000'] : ['128000', '320000']);
    for (const br of chain) {
      try {
        const j = await fetchJSON(NETEASE_API + '/song/enhance/player/url?id=' + encodeURIComponent(id) +
          '&ids=' + encodeURIComponent('[' + id + ']') + '&br=' + br, { headers: neteaseHeaders() }, 9000);
        const d = (j && j.data && j.data[0]) || null;
        if (d && d.url) {
          const brNum = Number(d.br || br) || Number(br);
          const tag = brNum >= 999000 ? 'Hi-Res FLAC' : (brNum >= 740000 ? 'FLAC 无损' : (brNum >= 320000 ? '320k' : (brNum >= 128000 ? '128k' : '高音质')));
          return {
            url: toHttps(d.url),
            qualityTag: tag,
            preview: false,
            duration: Math.round((d.time || 0) / 1000) || 0,
            coverUrl: ''
          };
        }
      } catch (_) {}
    }
    return null;
  }

  async function resolveNetease(cand, quality) {
    try {
      const r = await resolveNeteaseDirect(cand, quality);
      if (r && r.url) return r;
    } catch (_) {}
    const id = (cand.meta && cand.meta.urlId) || cand.sourceId;
    for (const br of gdBitrateChain(quality || 'flac')) {
      try {
        const p = new URLSearchParams({ types: 'url', source: 'netease', id: String(id), br: br });
        const d = await fetchJSON(GD_BASE + '?' + p.toString(), {}, 8000);
        if (d && d.url) {
          return {
            url: toHttps(d.url),
            qualityTag: formatGdQualityTag(d.url, d.br, br),
            preview: false,
            duration: 0,
            coverUrl: ''
          };
        }
      } catch (_) {}
    }
    return null;
  }

  async function neteaseCover(picId) {
    if (!picId) return '';
    try {
      const p = new URLSearchParams({ types: 'pic', source: 'netease', id: String(picId), size: '500' });
      const d = await fetchJSON(GD_BASE + '?' + p.toString(), {}, 5000);
      return d && d.url ? toHttps(d.url) : '';
    } catch (_) { return ''; }
  }

  async function fetchNeteaseLyric(id) {
    try {
      const j = await fetchJSON(NETEASE_API + '/song/lyric?id=' + encodeURIComponent(id) + '&lv=1&kv=1&tv=-1', { headers: neteaseHeaders() }, 8000);
      return { lrc: (j && j.lrc && j.lrc.lyric) || '', tlyric: (j && j.tlyric && j.tlyric.lyric) || '' };
    } catch (_) { return { lrc: '', tlyric: '' }; }
  }

  async function fetchNeteaseSongDetail(id) {
    try {
      const j = await fetchJSON(NETEASE_API + '/song/detail/?id=' + encodeURIComponent(id) +
        '&ids=' + encodeURIComponent('[' + id + ']'), { headers: neteaseHeaders() }, 8000);
      return ((j && j.songs) || [])[0] || null;
    } catch (_) { return null; }
  }

  async function fetchNeteaseComments(id, limit, offset) {
    limit = limit || 50;
    offset = Number(offset) || 0;
    const j = await fetchJSON(NETEASE_API + '/v1/resource/comments/R_SO_4_' + encodeURIComponent(id) +
      '?limit=' + limit + '&offset=' + offset, { headers: neteaseHeaders() }, 9000);
    const out = [];
    const seen = new Set();
    const add = (c) => {
      const cid = c && (c.commentId || c.id);
      if (!c || c.content === undefined || seen.has(cid)) return;
      if (cid) seen.add(cid);
      const u = c.user || {};
      const images = collectCommentImages(c);
      // 网易云图片评论：正文 richContent 里是 <img src="...">
      const rc = String(c.richContent || '');
      if (rc && /<img/i.test(rc)) {
        const re = /<img[^>]+src=["']([^"']+)["']/ig;
        let mm;
        while ((mm = re.exec(rc))) {
          if (mm[1] && images.indexOf(mm[1]) < 0) images.push(mm[1]);
        }
      }
      out.push({
        user: u.nickname || '用户',
        avatar: toHttps(u.avatarUrl || ''),
        content: String(c.content || '').trim(),
        time: Number(c.time || 0) || 0,
        likes: Number(c.likedCount || 0) || 0,
        ip: String(c.ipLocation || '').replace(/^IP属地[：:]\s*/, ''),
        images: images.slice(0, 9)
      });
    };
    if (offset === 0) (j.hotComments || []).forEach(add);
    const rawComments = j.comments || [];
    rawComments.forEach(add);
    const comments = out.filter(x => x.content || (x.images && x.images.length)).slice(0, limit);
    const total = Number(j.total || 0) || comments.length;
    const nextOffset = offset + rawComments.length;
    const more = !!(j.more !== undefined ? j.more : (rawComments.length >= limit && nextOffset < total));
    return { total: total, comments: comments, more: more, nextOffset: nextOffset };
  }

  async function fetchNeteaseHotChart(limit) {
    limit = limit || 30;
    const j = await fetchJSON(NETEASE_API + '/playlist/detail?id=3778678', { headers: neteaseHeaders() }, 10000);
    const tracks = (j && j.result && j.result.tracks) || [];
    const out = [];
    for (const t of tracks) {
      const c = neteaseCandFromSong(t);
      if (c) out.push(c);
      if (out.length >= limit) break;
    }
    return out;
  }
  async function fetchNeteaseOfficialFeed(limit) {
    limit = limit || 30;
    const j = await fetchJSON(NETEASE_API + '/personalized/newsong?limit=' + limit, { headers: neteaseHeaders() }, 9000);
    const out = [];
    ((j && j.result) || []).forEach((it) => {
      const s = (it && it.song) || it;
      if (!s || !s.id) return;
      const c = neteaseCandFromSong({
        id: s.id, name: s.name || it.name,
        artists: s.artists || s.ar || [],
        album: s.album || s.al || {},
        duration: s.duration || s.dt || it.duration || 0
      });
      if (c) out.push(c);
    });
    return out.slice(0, limit);
  }

  // ===========================================================================
  // QQ 音乐 (vkeys)
  // ===========================================================================
  function parseInterval(v) {
    if (typeof v === 'number') return v;
    const s = String(v || '').trim();
    if (!s) return 0;
    if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
    const parts = s.split(':').map(Number);
    if (parts.length === 2) return parts[0] * 60 + (parts[1] || 0);
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + (parts[2] || 0);
    return 0;
  }

  async function searchQQ(q, limit) {
    limit = limit || 10;
    const p = new URLSearchParams({ word: q, num: String(limit) });
    const payload = await fetchJSON(VKEYS_BASE + '?' + p.toString(), {}, 9000);
    const rows = Array.isArray(payload && payload.data) ? payload.data : [];
    return rows.slice(0, limit).map(x => ({
      source: 'qq',
      sourceId: String(x.mid || x.id),
      title: x.song || x.title || '未知曲目',
      artist: x.singer || '未知歌手',
      album: x.album || '',
      coverUrl: toHttps(x.cover || ''),
      duration: parseInterval(x.interval),
      audioUrl: '',
      meta: { mid: x.mid || '', songid: x.id || '' }
    }));
  }

  async function resolveQQ(cand, quality) {
    const mid = (cand.meta && cand.meta.mid) || cand.sourceId;
    const qMap = { hires: '10', flac: '8', '320': '6', '128': '4' };
    const q = qMap[quality] || '8';
    const tryV2 = async () => {
      try {
        const p = new URLSearchParams({ mid: mid, quality: q });
        const d = await fetchJSON(VKEYS_BASE + '?' + p.toString(), {}, 9000);
        let info = d && d.data;
        if (Array.isArray(info)) info = info[0];
        if (info && info.url) {
          const url = toHttps(info.url);
          const tag = info.quality || (/\.flac/i.test(url) ? 'FLAC 无损' : '高音质');
          return {
            url: url,
            qualityTag: /试听/.test(String(tag)) ? String(tag) : tag,
            preview: /试听/.test(String(tag)),
            duration: parseInterval(info.interval) || 0,
            coverUrl: info.cover ? toHttps(info.cover) : ''
          };
        }
      } catch (_) {}
      return null;
    };
    // V1.0.11 兜底：部分 VIP / 版权曲 v2 详情接口返回 503，但旧版 song/link 接口仍能拿到可播放 320k 直链
    const tryLink = async () => {
      try {
        const p = new URLSearchParams({ mid: mid, quality: q });
        const d = await fetchJSON(VKEYS_LINK_BASE + '?' + p.toString(), {}, 8000);
        const info = d && (d.code === 0 || d.code === 200) ? d.data : null;
        if (info && info.url) {
          const url = toHttps(info.url);
          return {
            url: url,
            qualityTag: String(info.kbps || '高音质').replace(/kbps/i, 'k').trim(),
            preview: /试听/.test(String(info.message || '')),
            duration: 0,
            coverUrl: ''
          };
        }
      } catch (_) {}
      return null;
    };
    // 公开网页版：先走旧版 link（更快、对 VIP 曲更稳），失败再试 v2；App 端保持 v2 优先
    if (isPublicWebOrigin()) {
      const a = await tryLink();
      if (a) return a;
      return await tryV2();
    }
    const b = await tryV2();
    if (b) return b;
    return await tryLink();
  }

  // ===========================================================================
  // 酷我 (oiapi)
  // ===========================================================================
  async function searchKuwo(q, limit) {
    limit = limit || 10;
    const p = new URLSearchParams({ msg: q, page: '1', limit: String(limit) });
    const payload = await fetchJSON(KUWO_BASE + '?' + p.toString(), {}, 9000);
    // 酷我登录过期时接口会返回「酷我登录状态已过期，请您重新登录酷我音乐账号」→ 直接当无结果
    if (payload && isBadSourceText(payload.message || payload.msg || '')) return [];
    const bag = payload && payload.data;
    const rows = Array.isArray(bag) ? bag : (bag && Array.isArray(bag.items) ? bag.items : []);
    const out = [];
    rows.forEach((x, idx) => {
      const row = { song: x.song, name: x.name, singer: x.singer, title: x.title, artist: x.artist };
      if (isBadRow(row)) return;
      out.push({
        source: 'kuwo',
        sourceId: String(x.rid || (idx + 1)),
        title: x.song || x.name || '未知曲目',
        artist: x.singer || '未知歌手',
        album: x.album || '',
        coverUrl: toHttps(x.picture || x.pic || ''),
        duration: parseInterval(x.time || x.duration),
        audioUrl: '',
        meta: { query: q, rank: idx + 1, rid: x.rid || '' }
      });
    });
    return out.slice(0, limit);
  }

  async function resolveKuwo(cand, quality) {
    const brChain = (quality === 'hires' || quality === 'flac')
      ? ['1', '3', '5']
      : (quality === '320' ? ['3', '5', '1'] : ['5', '4', '3']);
    const query = (cand.meta && cand.meta.query) || cand.title;
    const rank = (cand.meta && cand.meta.rank) || 1;
    for (const br of brChain) {
      try {
        const p = new URLSearchParams({ msg: query, n: String(rank), br: br });
        const d0 = await fetchJSON(KUWO_BASE + '?' + p.toString(), {}, 9000);
        if (d0 && isBadSourceText(d0.message || d0.msg || '')) continue;
        let url = '';
        if (d0 && d0.data && !Array.isArray(d0.data)) url = d0.data.url || d0.data.play_url || '';
        if (!url && d0 && d0.message) {
          const m = String(d0.message).match(/音乐链接[：:]\s*(\S+)/);
          if (m) url = m[1];
        }
        if (url) {
          return {
            url: url,
            qualityTag: /\.flac|format\$flac/i.test(url) ? 'FLAC 无损'
              : (/M800|320/i.test(url) ? '320k' : (/C200|m4a/i.test(url) ? 'AAC' : '128k')),
            preview: false,
            duration: 0,
            coverUrl: ''
          };
        }
      } catch (_) {}
    }
    return null;
  }

  // ===========================================================================
  // 酷狗 (kugou)
  // ===========================================================================
  async function searchKugou(q, limit) {
    limit = limit || 10;
    const p = new URLSearchParams({
      keyword: q, page: '1', pagesize: String(limit), platform: 'WebFilter',
      userid: '-1', clientver: '2000', iscorrection: '1', privilege_filter: '0', filter: '10'
    });
    const j = await fetchJSON(KUGOU_SEARCH + '?' + p.toString(), {
      headers: { 'User-Agent': UA.desktop, Referer: 'https://www.kugou.com/' }
    }, 9000);
    const lists = (j && j.data && j.data.lists) || [];
    return lists.slice(0, limit).map(s => ({
      source: 'kugou',
      sourceId: String(s.FileHash || ''),
      title: String(s.SongName || '未知曲目').replace(/<[^>]+>/g, ''),
      artist: String(s.SingerName || '未知歌手').replace(/<[^>]+>/g, ''),
      album: s.AlbumName || '',
      coverUrl: s.Image ? toHttps(String(s.Image).replace('{size}', '400')) : '',
      duration: Number(s.Duration || 0),
      audioUrl: '',
      meta: { hash: s.FileHash || '', sqhash: s.SQFileHash || '', hqhash: s.HQFileHash || '', payType: s.PayType }
    })).filter(x => x.sourceId);
  }

  async function resolveKugou(cand) {
    const hash = (cand.meta && cand.meta.hash) || cand.sourceId;
    if (!hash) return null;
    try {
      const p = new URLSearchParams({ cmd: 'playInfo', hash: hash });
      const j = await fetchJSON(KUGOU_PLAY + '?' + p.toString(), {
        headers: { 'User-Agent': UA.kugouMobile, Referer: 'https://www.kugou.com/' }
      }, 9000);
      if (j && j.url) {
        const br = Number(j.bitrate || 0);
        return {
          url: j.url,
          qualityTag: br >= 900 ? 'FLAC 无损' : (br >= 300 ? '320k' : (br > 0 ? Math.round(br / 1000) + 'k' : '高音质')),
          preview: false,
          duration: Number(j.time || 0) || 0,
          coverUrl: j.imgUrl ? toHttps(j.imgUrl.replace('{size}', '400')) : ''
        };
      }
    } catch (_) {}
    return null;
  }

// ===========================================================================
  // 榜单（搜索页音源标签下的「热歌榜」）& 评论
  // ===========================================================================
  async function fetchQQHotChart(limit) {
    limit = limit || 30;
    const j = await fetchJSON(QQ_TOPLIST + '?topid=26&format=json&num=' + limit + '&page=1', {
      headers: { 'User-Agent': UA.desktop, Referer: 'https://y.qq.com/' }
    }, 10000);
    const list = (j && j.songlist) || [];
    const out = [];
    for (const it of list) {
      const d = (it && it.data) || {};
      const mid = d.songmid || '';
      if (!mid) continue;
      out.push({
        source: 'qq', sourceId: mid,
        title: d.songname || '未知曲目',
        artist: (d.singer || []).map(s => s && s.name).filter(Boolean).join(' / ') || '未知歌手',
        album: d.albumname || '',
        coverUrl: d.albummid ? ('https://y.qq.com/music/photo_new/T002R300x300M000' + d.albummid + '.jpg') : '',
        duration: Number(d.interval || 0) || 0,
        audioUrl: '', meta: { mid: mid }
      });
      if (out.length >= limit) break;
    }
    return out;
  }

  async function fetchKuwoHotChart(limit) {
    try { const l = await searchKuwo('热歌', limit || 30); return Array.isArray(l) ? l.filter(x => !isBadRow(x)) : []; } catch (_) { return []; }
  }
  async function fetchKugouHotChart(limit) {
    try { return await searchKugou('热歌', limit || 30); } catch (_) { return []; }
  }

  async function fetchHotChart(source, limit) {
    limit = limit || 30;
    try {
      if (source === 'qishui' || source === 'all' || !source) return await fetchQishuiHotChart(limit);
      if (source === 'netease') return await fetchNeteaseHotChart(limit);
      if (source === 'qq') return await fetchQQHotChart(limit);
      if (source === 'kuwo') return await fetchKuwoHotChart(limit);
      if (source === 'kugou') return await fetchKugouHotChart(limit);
    } catch (_) {}
    return [];
  }

  // 只读评论：按单条候选音源取评论（汽水分享页 / 网易云评论接口）
  async function fetchCommentsForCandidate(cand, limit, offset) {
    limit = limit || 50;
    offset = Number(offset) || 0;
    if (!cand) return null;
    try {
      if (cand.source === 'qishui') {
        const tid = cand.sourceId || (cand.meta && cand.meta.trackId);
        if (!tid) return null;
        const s = await fetchQishuiShare(tid);
        if (s && Array.isArray(s.comments) && s.comments.length) {
          return {
            source: 'qishui', sourceName: SOURCE_LABELS.qishui,
            total: s.commentCount || s.comments.length, comments: s.comments.slice(0, limit),
            more: false, nextOffset: s.comments.length, candidate: cand
          };
        }
      } else if (cand.source === 'netease') {
        const id = (cand.meta && cand.meta.urlId) || cand.sourceId;
        if (!id) return null;
        const r = await fetchNeteaseComments(id, limit, offset);
        if (r && r.comments && r.comments.length) {
          return {
            source: 'netease', sourceName: SOURCE_LABELS.netease, total: r.total, comments: r.comments,
            more: !!r.more, nextOffset: r.nextOffset || 0, candidate: cand
          };
        }
      }
    } catch (_) {}
    return null;
  }
  // 按当前歌曲的候选音源依次尝试（汽水分享页 / 网易云评论接口）
  async function fetchCommentsForTrack(track, limit, offset) {
    limit = limit || 50;
    if (!track) return null;
    const cands = Array.isArray(track.candidates) ? track.candidates.slice() : [];
    if (!cands.length && track.source) {
      cands.push({ source: track.source, sourceId: track.sourceId, meta: track.meta || {} });
    }
    const srcOrder = [track.source].concat(SOURCE_ORDER).filter((s, i, a) => s && a.indexOf(s) === i);
    cands.sort((a, b) => srcOrder.indexOf(a.source) - srcOrder.indexOf(b.source));
    for (const c of cands) {
      if (!c) continue;
      const r = await fetchCommentsForCandidate(c, limit, offset);
      if (r) return r;
    }
    return null;
  }

  // ===========================================================================
  // 统一检索 & 归并
  // ===========================================================================
  const SEARCHERS = {
    qishui: searchQishui,
    netease: searchNetease,
    qq: searchQQ,
    kuwo: searchKuwo,
    kugou: searchKugou
  };
  const RESOLVERS = {
    qishui: resolveQishui,
    netease: resolveNetease,
    qq: resolveQQ,
    kuwo: resolveKuwo,
    kugou: resolveKugou
  };

  async function searchSource(source, q, limit) {
    const fn = SEARCHERS[source];
    if (!fn) return [];
    try { return await fn(q, limit || 10); } catch (_) { return []; }
  }

  function dedupeAndMerge(rawCandidates) {
    const mergedList = [];
    const keyMap = new Map();
    const ordered = (rawCandidates || []).slice().sort((a, b) => SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source));

    for (const c of ordered) {
      const tKey = foldText(c.title);
      const aKey = canonicalArtistKey(c.artist) || primaryArtistKey(c.artist);
      const vKey = versionSignatureOf([c.title, c.album || ''].join(' '));
      const qKey = trackQualifierKey(c.title);
      if (!tKey) continue;
      let group = keyMap.get(tKey + '|' + aKey + '|' + vKey + '|' + qKey);
      if (!group) {
        group = mergedList.find(g => {
          if (g._tKey !== tKey || g._vKey !== vKey || g._qKey !== qKey) return false;
          const am = artistMatchResult(g.artist, c.artist);
          return am.ok;
        });
      }
      if (!group) {
        group = {
          id: trackId(c.title, c.artist, c.album),
          _tKey: tKey,
          _aKey: aKey,
          _vKey: vKey,
          _qKey: qKey,
          title: c.title,
          artist: c.artist,
          subtitle: c.album || '',
          coverUrl: c.coverUrl || '',
          duration: c.duration || 0,
          source: c.source,
          sourceName: SOURCE_LABELS[c.source] || c.source,
          isRemote: true,
          candidates: [c],
          activeCandidateIndex: 0,
          audioUrl: '',
          qualityTag: '',
          preview: false
        };
        mergedList.push(group);
        keyMap.set(tKey + '|' + aKey + '|' + vKey + '|' + qKey, group);
      } else {
        if (!group.candidates.some(x => x.source === c.source)) group.candidates.push(c);
        if (!group.coverUrl && c.coverUrl) group.coverUrl = c.coverUrl;
        if (!group.duration && c.duration) group.duration = c.duration;
        if (!group.subtitle && c.album) group.subtitle = c.album;
      }
    }
    // 跨音源越多越优先；同分时保持原顺序
    return mergedList
      .map((g, i) => ({ g, i }))
      .sort((a, b) => (b.g.candidates.length - a.g.candidates.length) || (a.i - b.i))
      .map(x => x.g);
  }

  // 全源合并搜索（渐进式回调：哪个源先回来就先渲染）
  async function searchAllMerged(q, perSourceLimit, onPartial, sources) {
    perSourceLimit = perSourceLimit || 10;
    const list = sources && sources.length ? sources : SOURCE_ORDER;
    const collected = [];
    const tasks = list.map(src => searchSource(src, q, perSourceLimit).then(rows => ({ src, rows })));
    await Promise.all(tasks.map(async task => {
      const r = await task;
      if (r.rows && r.rows.length) collected.push(...r.rows);
      if (typeof onPartial === 'function') {
        try { onPartial(dedupeAndMerge(collected.slice()), r.src); } catch (_) {}
      }
    }));
    return dedupeAndMerge(collected.slice());
  }

  // 公开网页版平台官方推荐流：GitHub Actions 抓取各平台官方推荐流/榜单生成同源静态 JSON
  const PLATFORM_FEED_FILES = {
    qishui: './qishui_catalog.json',
    netease: './netease_feed.json',
    qq: './qq_feed.json'
  };
  // V1.0.14：汽水默认流改为「基于我的汽水喜欢歌单」生成的个性化发现流
  // GitHub Actions 每 30 分钟用歌单种子 + 汽水官方接口刷新，排除歌单已有歌曲，只推相似新歌
  const PERSONALIZED_FEED_FILE = './personalized_feed.json';
  const PERSONALIZED_FEED_REMOTE = 'https://miaomiao6163.github.io/suiting-music/personalized_feed.json';
  // V1.0.15：按用户汽水歌单常听歌手生成的「汽水视频音乐」快照
  const PERSONALIZED_VIDEO_FEED_FILE = './personalized_video_feed.json';
  const PERSONALIZED_VIDEO_FEED_REMOTE = 'https://miaomiao6163.github.io/suiting-music/personalized_video_feed.json';
  const _personalizedFeedCache = { at: 0, rows: null };
  const _personalizedVideoCache = { at: 0, rows: null };
  function personalizedFeedUrl() {
    const P = window.SuiTingPlatform || {};
    if (isPublicWebOrigin()) return PERSONALIZED_FEED_FILE;
    if (P.isWeb) return PERSONALIZED_FEED_FILE; // 本地网页调试 / 预览服务器
    return PERSONALIZED_FEED_REMOTE; // 安卓 App 从线上读取最新个性化快照
  }
  async function fetchPersonalizedCatalog(force) {
    if (!force && _personalizedFeedCache.rows && (Date.now() - _personalizedFeedCache.at < 2 * 60 * 1000)) return _personalizedFeedCache.rows;
    const url = personalizedFeedUrl();
    const v = Math.floor(Date.now() / 300000);
    const res = await fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=' + v, { cache: 'no-store' });
    if (!res || !res.ok) throw new Error('PERSONALIZED_HTTP_' + (res && res.status));
    const j = await res.json();
    const now = Math.floor(Date.now() / 1000);
    const rows = [];
    ((j && j.tracks) || []).forEach((t) => {
      if (!t || !t.id || !t.audioUrl) return;
      const exp = Number(t.expireAt) || 0;
      if (exp && exp <= now + 30) return;
      const sid = String(t.sourceId || t.id);
      const meta = {
        qsExpireAt: exp, feedExpireAt: exp, trackId: sid,
        personalized: true, seedArtist: t.seedArtist || '', reason: t.reason || '',
        qsStyles: Array.isArray(t.styles) ? t.styles.slice() : []
      };
      rows.push({
        source: 'qishui', sourceId: sid, title: t.title || '未知曲目',
        artist: t.artist || '未知歌手', album: t.album || '', coverUrl: t.coverUrl || '',
        duration: Number(t.duration) || 0, audioUrl: t.audioUrl, qualityTag: t.qualityTag || '高音质',
        preview: false, meta: meta
      });
    });
    _personalizedFeedCache.at = Date.now();
    _personalizedFeedCache.rows = rows;
    return rows;
  }
  function personalizedVideoFeedUrl() {
    const P = window.SuiTingPlatform || {};
    if (isPublicWebOrigin()) return PERSONALIZED_VIDEO_FEED_FILE;
    if (P.isWeb) return PERSONALIZED_VIDEO_FEED_FILE;
    return PERSONALIZED_VIDEO_FEED_REMOTE;
  }
  async function fetchPersonalizedVideoCatalog(force) {
    if (!force && _personalizedVideoCache.rows && (Date.now() - _personalizedVideoCache.at < 2 * 60 * 1000)) return _personalizedVideoCache.rows;
    const url = personalizedVideoFeedUrl();
    const v = Math.floor(Date.now() / 300000);
    let res;
    try {
      res = await fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=' + v, { cache: 'no-store' });
      if (!res || !res.ok) throw new Error('PERSONALIZED_VIDEO_HTTP_' + (res && res.status));
    } catch (e) {
      if (_personalizedVideoCache.rows && _personalizedVideoCache.rows.length) return _personalizedVideoCache.rows;
      throw e;
    }
    const j = await res.json();
    const now = Math.floor(Date.now() / 1000);
    const rows = [];
    ((j && j.tracks) || []).forEach((t) => {
      if (!t || !t.vid || !t.videoUrl) return;
      const exp = Number(t.expireAt) || 0;
      if (exp && exp <= now + 30) return;
      const vid = String(t.vid);
      rows.push({
        source: 'qishui', sourceId: 'vid:' + vid, title: t.title || '汽水音乐 · 视频',
        artist: t.artist || '汽水视频', album: '', coverUrl: t.coverUrl || '',
        duration: Number(t.duration) || 0, audioUrl: '', isVideo: true,
        meta: {
          vid: vid, videoId: String(t.videoId || ''), videoUrl: t.videoUrl,
          seedArtist: t.seedArtist || '', reason: t.reason || '',
          personalizedVideo: true, feedExpireAt: exp, qsExpireAt: exp,
          qsStyles: Array.isArray(t.styles) ? t.styles.slice() : ['personalized', 'video']
        }
      });
    });
    _personalizedVideoCache.at = Date.now();
    _personalizedVideoCache.rows = rows;
    return rows;
  }
  const _platformFeedCache = {};
  async function fetchPlatformCatalog(source, force, opts) {
    source = normalizeFeedSource(source);
    const skipPersonalized = !!(opts && opts.skipPersonalized);
    let personalizedRows = [];
    if (source === 'qishui' && !skipPersonalized) {
      try {
        const rows = await fetchPersonalizedCatalog(force);
        if (rows && rows.length >= 6) {
          // V1.5.12：非强制刷新保持默认流优先用个性化歌单；强制刷新（旧直链过期）时和官方曲库合并，
          // 否则旧池里的非个性化曲目找不到刷新地址会掉进慢速网络解析，出现「正在加载音源…」和跨源换台。
          if (!force) return rows;
          personalizedRows = rows;
        }
      } catch (_) {}
    }
    const file = PLATFORM_FEED_FILES[source];
    if (!file) return [];
    const c = _platformFeedCache[source];
    if (!force && c && (Date.now() - c.at < 2 * 60 * 1000) && !personalizedRows.length) return c.rows;
    const v = Math.floor(Date.now() / 300000);
    // V1.5.10：安卓 App 资源包里没有这些同源 JSON，改从线上 Pages 读取；网页版仍读同源文件
    let feedUrl = file;
    try {
      const P = window.SuiTingPlatform || {};
      if (!P.isWeb) feedUrl = 'https://miaomiao6163.github.io/suiting-music/' + String(file).replace(/^\.\//, '');
    } catch (_) {}
    let rows = [];
    try {
      const res = await fetch(feedUrl + (feedUrl.indexOf('?') >= 0 ? '&' : '?') + 'v=' + v, { cache: 'no-store' });
      if (!res || !res.ok) throw new Error('FEED_HTTP_' + (res && res.status));
      const j = await res.json();
      const now = Math.floor(Date.now() / 1000);
      ((j && j.tracks) || []).forEach((t) => {
        if (!t || !t.id || !t.audioUrl) return;
        // V1.5.12：过期快照也保留曲目（解析阶段会刷新直链或走官方解析），避免网易云/QQ 整点刷新的几分钟空窗期
        // 被误判成空曲库而悄悄回退到汽水，导致设置里换了平台却不生效。
        const exp = Number(t.expireAt) || 0;
        const sid = String(t.sourceId || t.id);
        const meta = { qsExpireAt: exp, feedExpireAt: exp, qsStyles: Array.isArray(t.styles) ? t.styles.slice() : [] };
        if (source === 'qishui') meta.trackId = sid;
        if (source === 'netease') meta.urlId = sid;
        if (source === 'qq') meta.mid = sid;
        rows.push({
          source: source, sourceId: sid, title: t.title || '未知曲目',
          artist: t.artist || '未知歌手', album: t.album || '', coverUrl: t.coverUrl || '',
          duration: Number(t.duration) || 0, audioUrl: t.audioUrl, qualityTag: t.qualityTag || '高音质',
          preview: false, meta: meta
        });
      });
    } catch (_) {
      if (c && Array.isArray(c.rows)) rows = c.rows;
    }
    if (personalizedRows.length) {
      const seen = new Set();
      const merged = [];
      personalizedRows.concat(rows).forEach((r) => {
        if (!r) return;
        const k = String(r.source || 'qishui') + ':' + String(r.sourceId || '');
        if (seen.has(k)) return;
        seen.add(k);
        merged.push(r);
      });
      rows = merged;
    }
    if (rows.length) _platformFeedCache[source] = { at: Date.now(), rows: rows };
    return rows;
  }
  async function fetchQishuiCatalog(force) { return fetchPlatformCatalog('qishui', force); }

  // 默认模式官方推荐流入口：App 直连平台官方接口；公开网页读同源官方快照
  async function fetchPlatformFeed(source, count) {
    source = normalizeFeedSource(source);
    count = count || 40;
    if (source === 'qishui') {
      // 优先：按用户汽水歌单生成的个性化发现流（网页与 App 都读同源/线上快照）
      try {
        const rows = await fetchPersonalizedCatalog(false);
        if (rows && rows.length >= 6) return rows;
      } catch (_) {}
      if (isPublicWebOrigin()) return await fetchPlatformCatalog('qishui');
      return (await fetchQishuiFeed(Math.max(40, count))) || [];
    }
    if (source === 'netease') {
      if (isPublicWebOrigin()) return await fetchPlatformCatalog('netease');
      try {
        const rows = await fetchNeteaseOfficialFeed(count);
        if (rows && rows.length) return rows;
      } catch (_) {}
      return await fetchNeteaseHotChart(count);
    }
    if (source === 'qq') {
      if (isPublicWebOrigin()) return await fetchPlatformCatalog('qq');
      return await fetchQQHotChart(count);
    }
    return [];
  }

  // 解析一个候选音源 → 可播放直链
  async function resolveCandidate(cand, quality) {
    if (!cand) return null;
    // V1.5.12：酷我/酷狗候选容易出现「登录状态已过期，请重新登录」类失效，播放层不再解析这两个源，统一走汽水/网易云/QQ
    if (cand.source === 'kuwo' || cand.source === 'kugou') return null;
    // 官方推荐流静态快照（汽水/网易云/QQ）：优先用已验证直链；过期时刷新目录再取新直链
    if (cand.audioUrl) {
      const exp = Number((cand.meta && (cand.meta.feedExpireAt || cand.meta.qsExpireAt)) || 0);
      const usable = () => (!exp || exp * 1000 > Date.now() + 15000);
      if (usable()) {
        return { url: cand.audioUrl, preview: false, qualityTag: cand.qualityTag || '高音质', duration: Number(cand.duration) || 0, coverUrl: cand.coverUrl || '' };
      }
      try {
        const rows = await fetchPlatformCatalog(cand.source, true);
        const hit = rows.find((x) => String(x.sourceId) === String(cand.sourceId));
        if (hit && hit.audioUrl && (!hit.meta.feedExpireAt || hit.meta.feedExpireAt * 1000 > Date.now() + 15000)) {
          cand.audioUrl = hit.audioUrl;
          cand.qualityTag = hit.qualityTag || cand.qualityTag || '高音质';
          cand.meta = Object.assign({}, cand.meta || {}, hit.meta || {});
          return { url: hit.audioUrl, preview: false, qualityTag: cand.qualityTag, duration: hit.duration || Number(cand.duration) || 0, coverUrl: hit.coverUrl || cand.coverUrl || '' };
        }
      } catch (_) {}
    }
    const fn = RESOLVERS[cand.source];
    if (!fn) return null;
    try {
      const r = await fn(cand, quality || 'flac');
      if (!r || !r.url) return null;
      return r;
    } catch (_) {
      return null;
    }
  }

  // 音频直链体检：true=能播；false=明确坏链（4xx/5xx、或返回网页/JSON）；null=网络抖动无法判断（按能播交给播放器）
  async function probeAudioUrl(url, timeout) {
    if (!url) return false;
    let timer = 0;
    try {
      const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      timer = setTimeout(() => { try { if (ctrl) ctrl.abort(); } catch (_) {} }, timeout || 6500);
      const opt = (method) => ({ method: method, headers: { Range: 'bytes=0-1023' }, signal: ctrl ? ctrl.signal : undefined });
      let res = null;
      try {
        res = await fetch(url, opt('HEAD'));
      } catch (_) { res = null; }
      const st0 = res ? (Number(res.status) || 0) : 0;
      if (!res || st0 === 400 || st0 === 403 || st0 === 405 || st0 === 501 || st0 === 0) {
        // 部分 CDN 不支持 HEAD / 拒绝 HEAD → 用 Range GET 再探一次
        res = await fetch(url, opt('GET'));
      }
      if (!res) return null;
      const st = Number(res.status) || 0;
      const ct = String((res.headers && res.headers.get && res.headers.get('content-type')) || '').toLowerCase();
      try { if (res.body && typeof res.body.cancel === 'function') res.body.cancel(); } catch (_) {}
      if (st >= 400) return false;
      if (ct && /text\/|application\/json|application\/xhtml|application\/xml/.test(ct)) return false;
      return true;
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // 跨源扩展同曲候选（用于：从某源导入/搜索到的歌播放失败，或只有试听，自动找其它源完整版）
  // 支持同源不同 sourceId（原候选坏了换该源另一条），酷狗解析已失效不再浪费时间
  async function expandCandidates(track, excludeSources, limit, opts) {
    const out = [];
    const seen = new Set();
    // V1.5.4：B 站导入的音频不允许跨源扩展（否则会被汽水 30/60 秒试听顶替）
    if (track && (track.bili || track.source === 'bilibili' || (track.candidates || []).some(c => c && c.source === 'bilibili'))) return out;
    const existing = (track && Array.isArray(track.candidates)) ? track.candidates : [];
    existing.forEach(c => { if (c && c.sourceId) seen.add(c.source + ':' + c.sourceId); });
    // V1.5.12：酷我/酷狗授权易过期且会返回登录提示，自动兜底彻底不再调用；扩展顺序跟随设置页选中的平台
    const badSrc = (excludeSources || []).concat(['kugou', 'kuwo']);
    const allow = (opts && Array.isArray(opts.sources)) ? opts.sources : null;
    let srcList = allow
      ? allow.filter((s) => s && !badSrc.includes(s))
      : (isPublicWebOrigin() ? ['qishui', 'netease', 'qq'] : SOURCE_ORDER.filter(s => !badSrc.includes(s)));
    srcList = srcList.filter((s, i) => srcList.indexOf(s) === i && FEED_SOURCES.indexOf(s) >= 0);
    if (!srcList.length) return out;
    const artist = String(track.artist || '').split(/[\/,&、，]|feat\.?/i)[0].trim();
    const hasArtist = !!artist && artist !== '未知歌手';
    const rawTitle = String(track.title || '').trim();
    if (!rawTitle) return out;
    const baseTitle = stripVersionTokens(stripFeatFromTitle(rawTitle)).replace(/\s+/g, ' ').trim();
    const titleQueries = [rawTitle];
    if (baseTitle && foldText(baseTitle) !== foldText(rawTitle)) titleQueries.push(baseTitle);
    const querySet = new Set();
    const queries = [];
    const addQuery = (q) => {
      q = String(q || '').replace(/\s+/g, ' ').trim();
      const k = q.toLowerCase();
      if (!q || querySet.has(k)) return;
      querySet.add(k);
      queries.push(q);
    };
    if (hasArtist) {
      titleQueries.forEach(t => addQuery(t + ' ' + artist));
      addQuery(rawTitle + ' ' + track.artist);
    }
    titleQueries.forEach(t => addQuery(t));
    const tasks = [];
    srcList.forEach(src => {
      queries.slice(0, 4).forEach((q, qi) => {
        tasks.push(searchSource(src, q, qi < 2 ? 8 : 5).catch(() => []));
      });
    });
    // V1.5.12：先并行匹配一次静态完整曲库（汽水/网易云/QQ，带新鲜直链），旧歌单/喜欢里的失效酷我曲目
    // 可以在网页版不用等慢搜索，直接优先换成汽水完整版；搜索作为补充继续并行跑。
    const catalogTasks = srcList.map((src) => {
      try {
        if (typeof fetchPlatformCatalog !== 'function') return Promise.resolve([]);
        return fetchPlatformCatalog(src, false, src === 'qishui' ? { skipPersonalized: true } : undefined).catch(() => []);
      } catch (_) { return Promise.resolve([]); }
    });
    const settled = await Promise.all([Promise.all(tasks), Promise.all(catalogTasks)]);
    const results = settled[0] || [];
    const catalogResults = settled[1] || [];
    const matched = [];
    const considerCandidate = (c, fromCatalog) => {
      if (!c || !c.title) return;
      if (badSrc.includes(c.source)) return;
      const m = matchSameTrack(track, c);
      if (!m.ok) return;
      if (c.sourceId) {
        const k = c.source + ':' + c.sourceId;
        if (seen.has(k)) return;
        seen.add(k);
      }
      matched.push({ c: c, m: m, fromCatalog: !!fromCatalog });
    };
    catalogResults.forEach((rows) => { (rows || []).forEach((c) => considerCandidate(c, true)); });
    results.flat().forEach((c) => considerCandidate(c, false));
    matched.sort((a, b) => (srcList.indexOf(a.c.source) - srcList.indexOf(b.c.source))
      || (b.m.score - a.m.score)
      || ((b.fromCatalog ? 1 : 0) - (a.fromCatalog ? 1 : 0))
      || ((a.m.durationDiff || 0) - (b.m.durationDiff || 0)));
    matched.forEach(x => out.push(x.c));
    return out.slice(0, limit || 12);
  }

  // ===========================================================================
  // V1.5.4 歌词匹配：多源严格匹配 + 拒绝纯音乐占位/错版/翻唱，保持原语言
  // ===========================================================================
  const LYRIC_CREDIT_LINE_RE = /^(作词|作曲|编曲|填词|谱曲|制作人|制作|监制|出品|发行|录音|混音|母带|和声|吉他|贝斯|鼓|键盘|弦乐|策划|统筹|企划|营销|版权|词|曲|Lyrics?\s*(?:by)?|Composer|Arranger|Producer|Written(?:\s+by)?|Mixed|Master(?:ing|ed)?|Recorded(?:\s+by)?|Vocals?|Backing|Guitar|Bass|Drums|Piano|Strings|Label|Publisher|Copyright|OP|SP|ISRC)\s*[:：]/i;

  function isPlaceholderLyricArtist(artist) {
    const k = foldText(artist);
    if (!k) return true;
    return /^(哔哩哔哩|bilibili|未知歌手|未知|unknown|unknownartist|variousartists|群星|佚名|网络歌手|翻唱|音乐|music|本地视频|本地音乐|本地歌曲|本机音乐|本地文件)$/.test(k);
  }

  // 判断歌词是不是「纯音乐，请欣赏」「作曲：xxx」这种不能当正文歌词的内容
  function lyricContentCheck(lines) {
    const texts = (lines || []).map(l => String((l && l.text) || '').trim()).filter(Boolean);
    const joined = texts.join('\n');
    const meaningful = texts.filter((t) => {
      if (LYRIC_CREDIT_LINE_RE.test(t)) return false;
      if (/^[\s\-—–:：/·.。!！?？,，;；'"“”‘’()（）\[\]【】]+$/.test(t)) return false;
      if (/^[（(【\[].{0,14}[）)】\]]$/.test(t)) return false;
      if (/^(纯音乐|纯音乐请欣赏|music|instrumental)$/i.test(t)) return false;
      return true;
    });
    const junk = /纯音乐[，,]?\s*请欣赏|此歌曲为没有填词的纯音乐|没有填词的纯音乐|instrumental\s*(?:version)?/i.test(joined);
    return { ok: !junk && meaningful.length >= 2 && texts.length >= 3, meaningful: meaningful.length, total: texts.length };
  }

  // 从「【4K|Hi-Res音质|...】《战无不胜》」这类视频标题里提取可搜索的歌名
  function lyricTitleVariants(title) {
    const raw = String(title || '').replace(/\s+/g, ' ').trim();
    const out = [];
    const add = (v) => {
      const x = String(v || '').replace(/\s+/g, ' ').trim();
      if (x && out.indexOf(x) < 0) out.push(x);
    };
    add(raw);
    if (!raw) return out;
    if (/^\s*[【\[]/.test(raw)) {
      const book = raw.match(/《([^《》]{1,60})》/);
      if (book && book[1].trim()) add(book[1]);
      else add(raw.replace(/^\s*[【\[][^】\]]{0,80}[】\]]\s*/, '').replace(/^(?:4K|8K|Hi-?Res|无损|高音质|超清|高清|官方|MV)\s*[-|丨·]?\s*/i, ''));
    } else {
      const book = raw.match(/^《([^《》]{1,60})》/);
      if (book && book[1].trim()) add(book[1]);
    }
    return out;
  }

  function lyricSearchQueries(track) {
    const out = [];
    const seen = new Set();
    const add = (q) => {
      q = String(q || '').replace(/\s+/g, ' ').trim();
      const k = q.toLowerCase();
      if (!q || seen.has(k)) return;
      seen.add(k); out.push(q);
    };
    const rawArtist = String(track.artist || '').split(/[\/,&、，]|feat\.?/i)[0].trim();
    const hasArtist = rawArtist && !isPlaceholderLyricArtist(rawArtist);
    let titles = [];
    const addTitle = (t) => { lyricTitleVariants(t).forEach(v => { if (titles.indexOf(v) < 0) titles.push(v); }); };
    addTitle(track.title);
    if (track.bili) {
      if (track.bili.part) addTitle(String(track.bili.part).replace(/^\s*\d{1,4}\s*[.、．\-_)）]\s*/, ''));
      if (track.bili.videoTitle) addTitle(track.bili.videoTitle);
    }
    // 先搜去掉【4K…】装饰后的纯歌名，再退回原始标题
    const ordered = [];
    titles.slice().reverse().forEach(t => { if (ordered.indexOf(t) < 0) ordered.push(t); });
    ordered.slice(0, 3).forEach((t) => {
      if (hasArtist) add(t + ' ' + rawArtist);
      add(t);
    });
    if (track.bili && track.bili.owner && !isPlaceholderLyricArtist(track.bili.owner) && ordered.length) {
      add(ordered[0] + ' ' + String(track.bili.owner).trim());
    }
    return out.slice(0, 5);
  }

  function lyricMetaMatch(track, hit) {
    if (!track || !hit || !hit.title) return null;
    const targetSig = versionSignatureOf([track.title, track.subtitle || ''].join(' '));
    const candSig = versionSignatureOf([hit.title, hit.album || ''].join(' '));
    if (targetSig !== candSig) return null;
    const tm = titleMatchResult(track.title, hit.title);
    if (!tm.ok) return null;
    const placeholder = isPlaceholderLyricArtist(track.artist);
    let artistScore = 0, exactArtist = false;
    if (!placeholder) {
      const am = artistMatchResult(track.artist, hit.artist || '');
      if (!am.ok) return null;
      artistScore = am.score || 0;
      exactArtist = !!am.exact;
    } else if (!tm.exact) {
      return null;
    }
    const td = durationSec(track.duration);
    const cd = durationSec(hit.duration);
    let durationScore = 0, diff = 0;
    if (td > 0 && cd > 0) {
      diff = Math.abs(td - cd);
      if (diff > 12) return null;
      durationScore = diff <= 2 ? 40 : (diff <= 5 ? 30 : (diff <= 9 ? 15 : 5));
    }
    let albumScore = 0;
    const ta = foldText(track.album || '');
    const ca = foldText(hit.album || '');
    if (ta && ca && ta === ca) albumScore = 8;
    return {
      score: tm.score + artistScore + durationScore + albumScore,
      exactTitle: !!tm.exact, exactArtist: exactArtist, durationDiff: diff
    };
  }

  // 只保留原语言主歌词；拒绝纯音乐占位、明显语言不符的错配
  function parseValidatedLyrics(raw, track) {
    const p = parseLrc(raw || '');
    if (!p.lines || !p.lines.length) return null;
    const chk = lyricContentCheck(p.lines);
    if (!chk.ok) return null;
    const sample = p.lines.slice(0, 40).map(l => l.text || '').join('');
    const title = String(track && track.title || '');
    if (/[\u3040-\u30ff]/.test(title) && !/[\u3040-\u30ff]/.test(sample)) return null;
    if (/[\u4e00-\u9fff]/.test(title) && !/[a-zA-Z]/.test(title) && !/[\u3040-\u30ff]/.test(title) && !/[\u4e00-\u9fff]/.test(sample)) return null;
    return {
      lines: p.lines.map(l => ({ t: l.t, text: l.text, tr: '' })),
      state: p.synced ? 'synced' : 'plain',
      synced: !!p.synced,
      meaningful: chk.meaningful,
      lineCount: p.lines.length
    };
  }

  async function fetchLyricsNeteaseByCand(cand) {
    const id = String((cand.meta && cand.meta.lyricId) || (cand.meta && cand.meta.urlId) || cand.sourceId);
    try {
      const r = await fetchNeteaseLyric(id);
      if (r && r.lrc) return r;
    } catch (_) {}
    try {
      const p = new URLSearchParams({ types: 'lyric', source: 'netease', id: id });
      const d = await fetchJSON(GD_BASE + '?' + p.toString(), {}, 6000);
      return { lrc: (d && d.lyric) || '', tlyric: '' };
    } catch (_) { return { lrc: '', tlyric: '' }; }
  }
  async function fetchLyricsQQByCand(cand) {
    try {
      const mid = (cand.meta && cand.meta.mid) || cand.sourceId;
      const d = await fetchJSON(VKEYS_BASE + '/lyric?mid=' + encodeURIComponent(mid), {}, 6000);
      const data = (d && d.data) || {};
      return data.lrc || (typeof d.data === 'string' ? d.data : '') || '';
    } catch (_) { return ''; }
  }

  async function searchQQLyrics(track, queryList) {
    for (let qi = 0; qi < queryList.length; qi++) {
      let hits = [];
      try { hits = await searchQQ(queryList[qi], 10); } catch (_) { hits = []; }
      const ranked = [];
      (hits || []).forEach((h) => {
        const m = lyricMetaMatch(track, h);
        if (m) ranked.push({ h: h, m: m });
      });
      ranked.sort((a, b) => (b.m.score - a.m.score) || ((a.m.durationDiff || 0) - (b.m.durationDiff || 0)));
      for (let i = 0; i < ranked.length && i < 3; i++) {
        let raw = '';
        try { raw = await fetchLyricsQQByCand(ranked[i].h); } catch (_) { raw = ''; }
        const v = parseValidatedLyrics(raw, track);
        if (v) return Object.assign(v, { _score: ranked[i].m.score + (v.synced ? 25 : 0) + Math.min(10, v.meaningful / 4), _source: 'qq', _providerRank: 2 });
      }
    }
    return null;
  }

  async function searchLrclibLyrics(track, queryList) {
    const paramsList = [];
    const titles = lyricTitleVariants(track.title);
    const cleanTitle = titles.length > 1 ? titles[titles.length - 1] : titles[0];
    const rawArtist = String(track.artist || '').split(/[\/,&、，]|feat\.?/i)[0].trim();
    const hasArtist = rawArtist && !isPlaceholderLyricArtist(rawArtist);
    if (cleanTitle) {
      const p = { track_name: cleanTitle };
      if (hasArtist) p.artist_name = rawArtist;
      paramsList.push(p);
    }
    if (queryList && queryList.length) paramsList.push({ q: queryList[0] });
    const seenIds = new Set();
    for (let pi = 0; pi < paramsList.length; pi++) {
      let list = [];
      try {
        const u = 'https://lrclib.net/api/search?' + new URLSearchParams(paramsList[pi]).toString();
        const lrHeaders = { 'Accept': 'application/json' };
        try { if (!(window.SuiTingPlatform && window.SuiTingPlatform.isWeb)) lrHeaders['User-Agent'] = UA.desktop; } catch (_) {}
        const r = await fetchJSON(u, { headers: lrHeaders }, 7000);
        list = Array.isArray(r) ? r : [];
      } catch (_) { list = []; }
      const ranked = [];
      list.forEach((x) => {
        if (!x || seenIds.has(x.id)) return;
        const h = {
          title: x.trackName || x.name || '',
          artist: x.artistName || '',
          album: x.albumName || '',
          duration: Number(x.duration) || 0
        };
        const m = lyricMetaMatch(track, h);
        if (m) ranked.push({ x: x, h: h, m: m });
      });
      ranked.sort((a, b) => (b.m.score - a.m.score) || ((a.m.durationDiff || 0) - (b.m.durationDiff || 0)) || ((b.x.syncedLyrics ? 1 : 0) - (a.x.syncedLyrics ? 1 : 0)));
      for (let i = 0; i < ranked.length && i < 3; i++) {
        const x = ranked[i].x;
        if (x.id != null) seenIds.add(x.id);
        const raw = x.syncedLyrics || x.plainLyrics || '';
        const v = parseValidatedLyrics(raw, track);
        if (v) return Object.assign(v, { _score: ranked[i].m.score + (v.synced ? 25 : 0) + Math.min(10, v.meaningful / 4), _source: 'lrclib', _providerRank: 1 });
      }
    }
    return null;
  }

  async function searchNeteaseLyrics(track, queryList) {
    for (let qi = 0; qi < Math.min(2, queryList.length); qi++) {
      let hits = [];
      try { hits = await searchNetease(queryList[qi], 8); } catch (_) { hits = []; }
      const ranked = [];
      (hits || []).forEach((h) => {
        const m = lyricMetaMatch(track, h);
        if (m) ranked.push({ h: h, m: m });
      });
      ranked.sort((a, b) => (b.m.score - a.m.score) || ((a.m.durationDiff || 0) - (b.m.durationDiff || 0)));
      for (let i = 0; i < ranked.length && i < 2; i++) {
        let rawObj = null;
        try { rawObj = await fetchLyricsNeteaseByCand(ranked[i].h); } catch (_) { rawObj = null; }
        const raw = rawObj && rawObj.lrc || '';
        const v = parseValidatedLyrics(raw, track);
        if (v) return Object.assign(v, { _score: ranked[i].m.score + (v.synced ? 20 : 0) + Math.min(10, v.meaningful / 4), _source: 'netease', _providerRank: 0 });
      }
    }
    return null;
  }

  // ===========================================================================
  // V1.5.17：B 站导入曲目自动识别歌名/歌手，并优先从网易云匹配歌词
  // 解决两类常见问题：
  // 1) 分 P 标题是「高清 / 1080P / P1」，真正歌名只在视频标题里；
  // 2) 标题是「歌名 - UP主 / 翻唱者」，严格歌手匹配会拒绝网易云原曲歌词。
  // ===========================================================================
  function biliStripNoise(s) {
    let x = String(s || '').replace(/\s+/g, ' ').trim();
    if (!x) return '';
    // 保留书名号里的歌名，去掉【4K修复】【MV】这类装饰
    x = x.replace(/[【\[]([^】\]]{0,90})[】\]]/g, function (m, inner) {
      const t = String(inner || '').trim();
      if (!t) return ' ';
      if (/(?:4k|8k|hi-?res|1080|720|2160|60fps|杜比|全景声|修复|高清|超清|官方|mv|歌词|动态|无损|高音质|完整|纯享|live|现场|字幕|中字)/i.test(t)) return ' ';
      return ' ' + t + ' ';
    });
    x = x.replace(/[\(（]([^()（）]{0,60})[\)）]/g, function (m, inner) {
      const t = String(inner || '').trim();
      if (/(?:official|mv|video|audio|lyric|visualizer|4k|8k|1080p|720p|hd|高清|修复|完整|纯享|动态|歌词|伴奏|纯音乐|live|现场)/i.test(t)) return ' ';
      return m;
    });
    x = x.replace(/《([^《》]{1,80})》/g, ' $1 ');
    x = x.replace(/\b(?:official\s*(?:mv|video|audio)?|music\s*video|lyric\s*video|visualizer|audio|mv|4k|8k|1080p|720p|2160p|60fps|hi-?res|flac|full\s*version|hd)\b/ig, ' ');
    x = x.replace(/(?:官方(?:MV|视频)?|高清(?:版)?|超清|4K修复|4K|8K|完整版|纯享版?|无损|高音质|音质增强|修复版?|动态歌词|歌词版|歌词|现场版?|演唱会版?|字幕版?|中字|双语字幕)/g, ' ');
    x = x.replace(/^[\s\-–—|丨·:：]+|[\s\-–—|丨·:：]+$/g, '');
    x = x.replace(/\s+/g, ' ').trim();
    return x;
  }

  // V1.5.19：B 站歌名/歌手解析（供导入回写与歌词匹配共用）
  // 真实样本：标题「【4K60FPS】上杉升、织田哲郎《直到世界的尽头》核爆现场！《灌篮高手》片尾曲！」，
  // 分 P「上彬升 - 直到世界的尽头 4K修复版」。旧逻辑把分 P 的「歌手 - 歌名」当成「歌名 - 歌手」，
  // 又把标题/简介里每个《》前后的整句都当歌手候选，导致歌名歌手颠倒、搜索词被「核爆 / 片尾曲」污染。
  function _biliCleanSpaces(s) {
    return String(s || '').replace(/\s+/g, ' ')
      .replace(/^[\s\-–—|丨·:：,，、;；]+|[\s\-–—|丨·:：,，、;；]+$/g, '').trim();
  }
  function _biliCleanSongName(s) {
    let x = _biliCleanSpaces(s);
    if (!x) return '';
    x = x.replace(/^\s*\d{1,4}\s*[.、．\-_)）]\s*/, '').trim();
    let prev;
    do {
      prev = x;
      x = x.replace(/\s*[-–—|丨·]?\s*[\[【(（]?\s*(?:4k(?:\s*60fps)?|8k|60fps|120fps|1080p\+?|720p|2160p|hi-?res|flac|无损|高音质|超清|高清|修复版?|完整版|纯享版?|现场版?|live版?|演唱会版?|歌词版?|动态歌词|字幕版?|中字|双语字幕|mv|official(?:\s*(?:mv|video))?)\s*[\]】)）]?\s*$/i, '').trim();
    } while (x && x !== prev);
    x = _biliCleanSpaces(x).replace(/^《+|》+$/g, '').trim();
    return x;
  }
  function _biliLooksLikeArtist(s) {
    let x = _biliCleanSpaces(s);
    if (!x) return false;
    x = x.replace(/[【\[][^】\]]{0,60}[】\]]/g, ' ').replace(/[\(（][^()（）]{0,60}[\)）]/g, ' ').trim();
    if (!x || x.length > 36) return false;
    if (/(?:的|了|是|很多|一首|超级|经典|推荐|值得|值得一提|大家|我们|这首|歌曲|音乐|视频|现场|演唱会|完整版|修复版?|高清|超清|字幕|中字|片尾|片头|主题曲|插曲|作词|作詞|作曲|编曲|編曲|原唱|翻唱|制作|上传|混音|剪辑|官方|无损|纯音乐|伴奏|歌词|核爆)/.test(x)) return false;
    if (/(?:4k|8k|1080p|720p|60fps|120fps|\bmv\b|\blive\b|\bcover\b|\bremix\b|\bversion\b|\bofficial\b|hi-?res|flac)/i.test(x)) return false;
    if (!/^[A-Za-z0-9\u00C0-\u024F\u3040-\u30ff\u3400-\u9fff·\s、&,，/|.\-']+$/.test(x)) return false;
    if (!/[\u3040-\u30ff\u3400-\u9fffA-Za-z]/.test(x)) return false;
    return true;
  }
  function parseBiliSongMeta(input) {
    const b = input || {};
    const videoTitle = String(b.videoTitle || '').trim();
    const partRaw = String(b.part || '').trim();
    const desc = String(b.desc || '');
    const tags = Array.isArray(b.tags) ? b.tags.map(function (x) { return String(x || '').trim(); }).filter(Boolean) : [];
    const fallbackTitle = b.fallbackTitle != null ? String(b.fallbackTitle) : String(b.title || '');
    const fallbackArtist = b.fallbackArtist != null ? String(b.fallbackArtist) : String(b.artist || '');
    const tagKeys = new Set(tags.map(function (t) { return foldText(t); }).filter(Boolean));
    const candMap = new Map();
    const addCand = function (raw, delta, from) {
      const t = _biliCleanSongName(raw);
      if (!t || t.length > 60) return;
      if (/^(?:哔哩哔哩|bilibili|未知.*|高清|超清|4k|8k|1080p|720p|2160p|mv|视频|音乐|现场|live|完整版|纯享版?|动态歌词|歌词版?|伴奏|纯音乐|p\d+|第?\d+p?)$/i.test(t)) return;
      const key = foldText(t);
      if (!key) return;
      let c = candMap.get(key);
      if (!c) { c = { title: t, score: 0, work: 0, from: {} }; candMap.set(key, c); }
      c.score += (Number(delta) || 0);
      c.from[from] = (c.from[from] || 0) + 1;
    };
    // 1) 视频标题里的《》：《直到世界的尽头》通常是歌名，《灌篮高手》+片尾曲 是作品名
    if (videoTitle) {
      let m, idx = 0;
      const re = /《([^《》]{1,80})》/g;
      while ((m = re.exec(videoTitle))) {
        const inner = m[1];
        const after = videoTitle.slice(re.lastIndex, re.lastIndex + 28);
        const isWork = /^\s*(?:片尾曲|片头曲|主题曲|插曲|印象曲|片尾|片头|op|ed)/i.test(after);
        let delta = 1 + (idx === 0 ? 2 : 0);
        if (isWork) delta -= 4;
        if (/^\s*(?:是由|由|作词|作詞|作曲|編曲|编曲|演唱|原唱|翻唱|歌曲|这首)/.test(after)) delta += 2;
        addCand(inner, delta, 'video');
        if (isWork) {
          const c = candMap.get(foldText(_biliCleanSongName(inner)));
          if (c) c.work += 1;
        }
        idx++;
      }
    }
    // 2) 简介里的《》：「《歌名》是由X作词」加分；「《作品名》片尾曲」扣分
    if (desc) {
      let m;
      const re = /《([^《》]{1,80})》/g;
      while ((m = re.exec(desc))) {
        const inner = m[1];
        const after = desc.slice(re.lastIndex, re.lastIndex + 30);
        const isWork = /^\s*(?:片尾曲|片头曲|主题曲|插曲|印象曲|片尾|片头|op|ed)/i.test(after);
        let delta = 0;
        if (isWork) delta -= 3;
        if (/^\s*(?:是|为)?\s*(?:由|作词|作詞|作曲|編曲|编曲|演唱|原唱|翻唱)/.test(after)) delta += 4;
        const before = desc.slice(Math.max(0, m.index - 26), m.index);
        if (/(?:BGM|背景音乐|歌曲|歌名|曲名|音乐|Music|Song|这首|单曲)\s*[:：]?\s*$/i.test(before)) delta += 2;
        addCand(inner, delta, 'desc');
        if (isWork) {
          const c = candMap.get(foldText(_biliCleanSongName(inner)));
          if (c) c.work += 1;
        }
      }
      let mm, count = 0;
      const hintRe = /(?:BGM|背景音乐|歌曲|歌名|曲名|音乐|Music|Song)\s*[:：]\s*([^\n\r#]{1,60})/ig;
      while ((mm = hintRe.exec(desc)) && count < 2) {
        const v = String(mm[1] || '').trim();
        const dash = v.match(/^(.{1,50}?)\s*[-–—|]\s*(.{1,30})$/);
        addCand(dash ? dash[1] : v, 2, 'descHint');
        count++;
      }
    }
    // 3) 分 P：「歌手 - 歌名」或「歌名 - 歌手」；带 4K修复版 等版本后缀的一侧、以及出现在视频标题/简介里的一侧更像歌名
    const partCleanRaw = partRaw.replace(/^\s*\d{1,4}\s*[.、．\-_)）]\s*/, '').trim();
    const partRawSegs = partCleanRaw.split(/\s*[-–—|丨]\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
    const partSegs = [];
    let partHadDash = false;
    const appearsAsBookCredit = function (seg) {
      if (!videoTitle || !seg) return false;
      const sk = foldText(seg);
      if (!sk) return false;
      let m;
      const re = /《([^《》]{1,80})》/g;
      while ((m = re.exec(videoTitle))) {
        const before = videoTitle.slice(Math.max(0, m.index - 30), m.index);
        if (foldText(before).indexOf(sk) >= 0) return true;
        const after = videoTitle.slice(re.lastIndex, re.lastIndex + 24);
        if (foldText(after).indexOf(sk) >= 0) return true;
      }
      return false;
    };
    if (partRawSegs.length >= 2) {
      partHadDash = true;
      partRawSegs.forEach(function (seg) {
        const clean = _biliCleanSongName(seg);
        partSegs.push(clean);
        if (!clean) return;
        // 「周杰伦 - 晴天」且视频标题是「周杰伦《晴天》」：周杰伦是歌手位，不能当歌名候选
        if (appearsAsBookCredit(clean)) return;
        let delta = 0;
        if (clean !== seg) delta += 2;
        const ck = foldText(clean);
        if (videoTitle) {
          const vk = foldText(videoTitle);
          if (ck && vk.indexOf(ck) >= 0) delta += 4;
        }
        if (desc) {
          const dk = foldText(desc);
          if (ck && dk.indexOf(ck) >= 0) delta += 2;
        }
        if (tagKeys.has(ck)) delta += 1;
        if (clean.length >= 4) delta += 1;
        addCand(clean, delta, 'part');
      });
    } else if (partCleanRaw) {
      const clean = _biliCleanSongName(partCleanRaw);
      if (clean) addCand(clean, 0, 'part');
    }
    // 4) 标题 tags 命中：只做小幅加权
    tags.forEach(function (tg) {
      const c = candMap.get(foldText(tg));
      if (c) c.score += 1;
    });
    // 5) 兜底：调用方现有的 title（可能是旧版解析错的，只给 -1 低权重）
    const ft = _biliCleanSongName(fallbackTitle);
    if (ft && !/^p?\d+$/i.test(ft) && !/^(?:4k|8k|高清|超清|1080p|720p|2160p|mv|视频|音乐|现场|live)$/i.test(ft)) {
      addCand(ft, -1, 'fallback');
    }

    const allCands = Array.from(candMap.values());
    const nonWork = allCands.filter(function (c) { return !c.work && c.score >= 0; });
    let ranked = allCands.slice();
    if (nonWork.length) ranked = ranked.filter(function (c) { return !c.work; });
    const hasStrong = ranked.some(function (c) { return c.score >= 1; });
    ranked = ranked.filter(function (c) { return (hasStrong ? c.score >= 1 : c.score >= 0) || !nonWork.length; });
    ranked.sort(function (a, b) { return (b.score - a.score) || (a.title.length - b.title.length); });
    const titles = ranked.slice(0, 8).map(function (c) { return c.title; });
    const primaryTitle = titles[0] || ft || '';
    const titleEntries = ranked.map(function (c) { return { title: c.title, key: foldText(c.title) }; });
    const primaryKey = foldText(primaryTitle);

    // 歌手候选：按权威顺序 视频标题歌名前的文字 → 简介作词/作曲/演唱 → tags → 分 P 另一侧 → 旧 artist
    const artists = [];
    const artistPri = [];
    const addArtist = function (raw, priority) {
      let x = _biliCleanSpaces(String(raw || '').replace(/^(?:由|是|演唱|原唱|歌手|Artist|Vocals?|Singer)\s*[:：]?\s*/i, ''));
      x = x.replace(/^[\-–—|丨:：]+|[\-–—|丨:：]+$/g, '').trim();
      x = x.replace(/[\s,，]*(?:演唱|原唱|翻唱|合唱|献唱|演绎)$/i, '').trim();
      if (!_biliLooksLikeArtist(x)) return;
      const k = foldText(x);
      if (!k) return;
      if (primaryKey && (k === primaryKey || (primaryKey.length >= 2 && k.indexOf(primaryKey) >= 0 && k.length <= primaryKey.length + 10))) return;
      for (let i = 0; i < artists.length; i++) {
        const ek = foldText(artists[i]);
        if (ek === k) return;
        // 同长度且只差一个字：保留更权威的写法，例如分 P 里的错别字「上彬升」不覆盖标题里的「上杉升」
        if (priority >= artistPri[i] && x.length === artists[i].length && x.length >= 2 && x.length <= 8) {
          let same = 0;
          for (let j = 0; j < x.length; j++) if (x[j] === artists[i][j]) same++;
          if (same === x.length - 1) return;
        }
      }
      artists.push(x);
      artistPri.push(priority);
    };
    const matchesPrimary = function (inner) {
      const k = foldText(_biliCleanSongName(inner));
      if (!k || !primaryKey) return false;
      return k === primaryKey || k.indexOf(primaryKey) >= 0 || primaryKey.indexOf(k) >= 0;
    };
    if (videoTitle && primaryKey) {
      let m;
      const re = /《([^《》]{1,80})》/g;
      while ((m = re.exec(videoTitle))) {
        if (!matchesPrimary(m[1])) continue;
        let before = videoTitle.slice(0, m.index);
        const lastBookEnd = before.lastIndexOf('》');
        if (lastBookEnd >= 0) before = before.slice(lastBookEnd + 1);
        before = _biliCleanSpaces(biliStripNoise(before));
        addArtist(before, 0);
        const after = videoTitle.slice(re.lastIndex);
        const dashAfter = after.match(/^\s*[-–—|丨]\s*([^\-–—|丨\n\r！!。《》]{1,24})/);
        if (dashAfter) addArtist(_biliCleanSpaces(biliStripNoise(dashAfter[1])), 0);
      }
    }
    if (desc) {
      const creditRes = [
        /(?:作词|作詞|填词|词|詞|作曲|编曲|編曲|演唱|原唱|歌手|Artist|Vocals?|Singer)\s*[:：]\s*([^\n\r，,。；;|]{1,24})/ig,
        /(?:由)\s*([A-Za-z0-9\u3040-\u30ff\u3400-\u9fff·\s、&/]{1,20}?)\s*(?:作词|作詞|作曲|編曲|编曲|演唱|原唱|翻唱)/g,
        /(?:^|[，,；;。！!\s])\s*([A-Za-z0-9\u3040-\u30ff\u3400-\u9fff·]{1,20}?)\s*(?:作词|作詞|作曲|編曲|编曲|演唱|原唱|翻唱)/g
      ];
      creditRes.forEach(function (re) {
        let m, count = 0;
        while ((m = re.exec(desc)) && count < 4) {
          addArtist(_biliCleanSpaces(m[1]), 1);
          count++;
        }
      });
    }
    if (tags.length && artists.length) {
      const joined = artists.map(function (a) { return foldText(a); }).join('|');
      tags.forEach(function (tg) {
        const k = foldText(tg);
        if (!k || k.length < 2) return;
        if (joined.indexOf(k) >= 0) addArtist(tg, 2);
      });
    }
    if (partHadDash && primaryKey) {
      let titleIdx = -1;
      partSegs.forEach(function (seg, i) {
        if (!seg) return;
        const sk = foldText(seg);
        if (sk && (sk === primaryKey || sk.indexOf(primaryKey) >= 0 || primaryKey.indexOf(sk) >= 0)) {
          if (titleIdx < 0) titleIdx = i;
        }
      });
      if (titleIdx >= 0) {
        partSegs.forEach(function (seg, i) { if (i !== titleIdx && seg) addArtist(seg, 3); });
      }
    }
    if (fallbackArtist) {
      addArtist(_biliCleanSpaces(biliStripNoise(fallbackArtist)), 4);
    }
    const hasSongSignal = !!(videoTitle.indexOf('《') >= 0 || desc.indexOf('《') >= 0 || partHadDash || /(?:BGM|背景音乐|歌曲|歌名|曲名|音乐)\s*[:：]/i.test(desc));
    return {
      title: primaryTitle,
      artist: artists[0] || '',
      titles: titles.length ? titles : (ft ? [ft] : []),
      artists: artists.slice(0, 8),
      confident: hasSongSignal && !!primaryTitle
    };
  }

  function biliTitleCandidates(track) {
    const b = (track && track.bili) || {};
    const meta = parseBiliSongMeta({
      videoTitle: b.videoTitle || '', part: b.part || '', desc: b.desc || '',
      owner: b.owner || '', tags: b.tags || [],
      fallbackTitle: (track && track.title) || b.title || '',
      fallbackArtist: (track && track.artist) || b.artist || ''
    });
    return (meta.titles || []).slice(0, 10);
  }

  function biliArtistCandidates(track, titleCands) {
    const b = (track && track.bili) || {};
    const meta = parseBiliSongMeta({
      videoTitle: b.videoTitle || '', part: b.part || '', desc: b.desc || '',
      owner: b.owner || '', tags: b.tags || [],
      fallbackTitle: (track && track.title) || b.title || '',
      fallbackArtist: (track && track.artist) || b.artist || ''
    });
    // 解析阶段已经把主歌名/主歌名+版本号从歌手候选里剔除；此处直接返回
    return (meta.artists || []).slice(0, 8);
  }

  function biliLyricHitScore(track, hit, titleCands, artistCands, opts) {
    if (!hit || !hit.title) return null;
    opts = opts || {};
    const hitText = [hit.title || '', hit.album || ''].join(' ');
    const hitGroups = versionGroupsOf(hitText);
    const targetText = [track && track.title || '', track && track.bili && track.bili.part || '', track && track.bili && track.bili.videoTitle || ''].join(' ');
    const targetGroups = versionGroupsOf(targetText);
    const hardGroups = ['instrumental', 'cover', 'remix', 'demo', 'speed', 'medley'];
    for (let i = 0; i < hitGroups.length; i++) {
      if (hardGroups.indexOf(hitGroups[i]) >= 0 && targetGroups.indexOf(hitGroups[i]) < 0) return null;
    }
    let artistMatched = false, artistScore = 0;
    (artistCands || []).forEach(function (a) {
      const am = artistMatchResult(a, hit.artist || '');
      if (am.ok) { artistMatched = true; artistScore = Math.max(artistScore, Number(am.score) || 0); }
    });
    const td = durationSec(track && track.duration);
    const cd = durationSec(hit.duration);
    let dDiff = 0;
    let best = null;
    (titleCands || []).forEach(function (t) {
      const tm = titleMatchResult(t, hit.title);
      if (!tm.ok) return;
      const cand = { t: t, tm: tm };
      cand._key = tm.score * 1000 - t.length;
      if (!best || cand._key > best._key) best = cand;
    });
    if (best) {
      if (!best.tm.exact && !artistMatched) return null;
      const hasDur = td > 0 && cd > 0;
      if (hasDur) {
        dDiff = Math.abs(td - cd);
        // 视频时长常包含片头/片尾/字幕；歌手已知可放宽，未知时收紧
        if (!artistMatched && dDiff > 45) return null;
        if (artistMatched && dDiff > 150) return null;
      }
      const durationScore = !hasDur ? 0 : (dDiff <= 5 ? 15 : (dDiff <= 20 ? 8 : (dDiff <= 60 ? 3 : 0)));
      const targetSig = versionSignatureOf((best.t || '') + ' ' + (track && track.bili && track.bili.part || ''));
      const candSig = versionSignatureOf((hit.title || '') + ' ' + (hit.album || ''));
      const versionBonus = targetSig && targetSig === candSig ? 10 : 0;
      const score = best.tm.score + (artistMatched ? (artistScore || 55) : ((artistCands || []).length ? -25 : 0)) + durationScore + versionBonus;
      return { score: score, title: best.t, exactTitle: !!best.tm.exact, exactQueryAlias: false, artistMatched: artistMatched, durationDiff: dDiff };
    }

    // V1.5.19：网易云经常用日文原名收录（如《直到世界的尽头》→「世界が終るまでは···」/ WANDS）。
    // 仅当查询词就是识别出的主歌名（或主歌名+歌手）时，允许用「搜索首位 + 时长几乎一致」兜底；
    // 再结合歌词正文/翻译校验（见 fetchLyricsForBiliTrack），避免把同名翻唱/伴奏错配进来。
    if (!opts.strongQuery || !opts.queryTitle) return null;
    const rank = Number(opts.rank) || 0;
    const hasDur = td > 0 && cd > 0;
    if (hasDur) {
      dDiff = Math.abs(td - cd);
      if (dDiff > (artistMatched ? 15 : 8)) return null;
    } else if (rank > (artistMatched ? 1 : 0)) {
      // GD 备用搜索不返回时长：只认首位结果（或第 2 位且歌手匹配），后面还会用歌词/翻译正文二次确认
      return null;
    }
    const strictGroups = hardGroups.concat(['special', 'acoustic', 'live']);
    for (let i = 0; i < hitGroups.length; i++) {
      if (strictGroups.indexOf(hitGroups[i]) >= 0 && targetGroups.indexOf(hitGroups[i]) < 0) return null;
    }
    const durationScore = hasDur ? (dDiff <= 2 ? 30 : (dDiff <= 5 ? 22 : 10)) : 25;
    const score = 55 + durationScore + (artistMatched ? 35 : 0) + (rank === 0 ? 10 : 0);
    return {
      score: score, title: opts.queryTitle, exactTitle: false, exactQueryAlias: true,
      artistMatched: artistMatched, durationDiff: dDiff, aliasRank: rank
    };
  }

  const _biliSearchCache = {};
  async function biliSearchNeteaseCached(q, limit) {
    const key = String(q || '').toLowerCase();
    const now = Date.now();
    if (_biliSearchCache[key] && (now - _biliSearchCache[key].at) < 5 * 60 * 1000) {
      return _biliSearchCache[key].rows;
    }
    let rows = [];
    try { rows = await searchNetease(q, limit || 10); } catch (_) { rows = []; }
    if (rows && rows.length) {
      _biliSearchCache[key] = { at: now, rows: rows };
      const keys = Object.keys(_biliSearchCache);
      if (keys.length > 30) {
        keys.sort(function (a, b) { return (_biliSearchCache[a].at || 0) - (_biliSearchCache[b].at || 0); });
        for (let i = 0; i < keys.length - 30; i++) delete _biliSearchCache[keys[i]];
      }
    }
    return rows || [];
  }

  async function fetchLyricsForBiliTrack(track) {
    if (!track) return null;
    const titleCands = biliTitleCandidates(track);
    if (!titleCands.length) return null;
    const artistCands = biliArtistCandidates(track, titleCands);
    const queries = [];
    const seenQ = new Set();
    const addQ = function (q, title, strong) {
      q = String(q || '').replace(/\s+/g, ' ').trim();
      if (!q) return;
      const k = q.toLowerCase();
      if (seenQ.has(k)) return;
      seenQ.add(k);
      queries.push({ q: q, title: String(title || ''), strong: !!strong });
    };
    const primaryTitle = titleCands[0] || '';
    // V1.5.19：先搜纯歌名（网易云会把中文别名映射到日文原名），再搜「歌名 + 歌手」
    if (primaryTitle) addQ(primaryTitle, primaryTitle, true);
    artistCands.slice(0, 3).forEach(function (a) {
      if (primaryTitle && a && foldText(a) !== foldText(primaryTitle)) addQ(primaryTitle + ' ' + a, primaryTitle, true);
    });
    titleCands.slice(1, 3).forEach(function (t) { addQ(t, t, false); });

    const tried = new Set();
    let triedCount = 0;
    const startedAt = Date.now();
    for (let qi = 0; qi < Math.min(5, queries.length) && triedCount < 4; qi++) {
      if (Date.now() - startedAt > 10000) break;
      const qinfo = queries[qi];
      let hits = [];
      try { hits = await withTimeout(biliSearchNeteaseCached(qinfo.q, 10), 5000, 'biliSearch'); } catch (_) { hits = []; }
      const scored = [];
      (hits || []).forEach(function (h, hi) {
        if (!h || !h.sourceId) return;
        const hid = String(h.sourceId);
        if (tried.has(hid)) return;
        const m = biliLyricHitScore(track, h, titleCands, artistCands, {
          query: qinfo.q, queryTitle: qinfo.title, strongQuery: qinfo.strong, rank: hi
        });
        if (!m) return;
        scored.push({ h: h, m: m, rank: hi });
      });
      scored.sort(function (a, b) {
        return (b.m.score - a.m.score) || ((a.m.durationDiff || 0) - (b.m.durationDiff || 0));
      });
      for (let i = 0; i < scored.length && i < 2 && triedCount < 4; i++) {
        const h = scored[i].h;
        const hid = String(h.sourceId);
        if (tried.has(hid)) continue;
        tried.add(hid); triedCount++;
        let rawObj = null;
        try { rawObj = await withTimeout(fetchLyricsNeteaseByCand(h), 5000, 'biliLyric'); } catch (_) { rawObj = null; }
        const raw = rawObj && rawObj.lrc || '';
        const v = parseValidatedLyrics(raw, { title: h.title || track.title, artist: h.artist || track.artist, duration: h.duration || track.duration });
        if (!v) continue;
        let lines = v.lines;
        if (rawObj && rawObj.tlyric) {
          try { lines = alignTranslation(lines, rawObj.tlyric); } catch (_) {}
        }
        // 别名兜底时，用歌词/翻译正文再确认一次：中文译词里常直接出现中文歌名（如「直到世界的尽头」）
        let aliasConfirmed = false;
        if (scored[i].m.exactQueryAlias) {
          try {
            const qkey = foldText(scored[i].m.title || '');
            const fullText = foldText(String(raw) + ' ' + String((rawObj && rawObj.tlyric) || ''));
            if (qkey && fullText.indexOf(qkey) >= 0) aliasConfirmed = true;
          } catch (_) {}
        }
        const exactForWriteback = !!(scored[i].m.exactTitle || (scored[i].m.exactQueryAlias && (aliasConfirmed || (scored[i].rank === 0 && (scored[i].m.durationDiff || 0) <= 2))));
        return {
          lines: lines, state: v.state, _source: 'netease',
          _matchedTitle: h.title || '', _matchedArtist: h.artist || '',
          _matchedId: hid, _matchedCover: h.coverUrl || '',
          _matchedDuration: h.duration || 0, _matchedScore: scored[i].m.score,
          _matchedExactTitle: exactForWriteback, _matchedArtistMatched: !!scored[i].m.artistMatched,
          _matchedByAlias: !!scored[i].m.exactQueryAlias, _aliasConfirmedByLyric: aliasConfirmed,
          _parsedTitle: primaryTitle || track.title || '', _parsedArtist: artistCands[0] || ''
        };
      }
      // 这一条查询已经有高分完全匹配，但歌词内容校验没过，继续下一条查询
    }
    return null;
  }

  async function fetchLyricsForTrack(track) {
    if (!track) return { lines: [], state: 'none' };
    const cands = Array.isArray(track.candidates) ? track.candidates : [];
    const mainArtist = String(track.artist || '').split(/[\/,&、，]|feat\.?/i)[0].trim();
    // V1.5.4：B 站导入的曲目只认 B 站音频，歌词按「歌名 + 歌手 / 视频分 P 标题」多源严格匹配
    const isBiliTrack = !!(track.bili || track.source === 'bilibili');
    const usableCands = isBiliTrack ? cands.filter(c => c && c.source === 'bilibili') : cands;

    // V1.5.17：B 站曲目先用「分 P + 视频标题 + 简介」识别歌名/歌手，再优先搜网易云歌词
    if (isBiliTrack) {
      try {
        const biliRes = await fetchLyricsForBiliTrack(track);
        if (biliRes) return biliRes;
      } catch (_) {}
    }

    // 1) 汽水：resolve 时通常已带逐句歌词
    if (track.lyrics && track.lyrics.length) {
      const chk = lyricContentCheck(track.lyrics);
      if (chk.ok) return { lines: track.lyrics, state: track.lyricsState || 'synced' };
    }
    const qs = usableCands.find(c => c.source === 'qishui');
    if (qs) {
      try {
        const s = await fetchQishuiShare(qs.sourceId);
        if (s.lyrics && s.lyrics.length && lyricContentCheck(s.lyrics).ok) {
          let lines = s.lyrics;
          let transLrc = (qs.meta && qs.meta.transLrc) || '';
          if (!transLrc && looksJapanese(lines)) {
            try {
              const st = await fetchQishuiSeoTrack(qs.sourceId);
              for (const k of Object.keys(st.translations || {})) {
                if (st.translations[k]) { transLrc = st.translations[k]; break; }
              }
            } catch (_) {}
          }
          if (transLrc) lines = alignTranslation(lines, transLrc);
          return { lines: lines, state: 'synced' };
        }
      } catch (_) {}
    }

    // 2) 网易云候选（歌词必须是正常正文，不能是纯音乐占位）
    const ne = usableCands.find(c => c.source === 'netease');
    if (ne) {
      const rawObj = await fetchLyricsNeteaseByCand(ne);
      const v = parseValidatedLyrics(rawObj.lrc || '', track);
      if (v) {
        let lines = v.lines;
        if (rawObj.tlyric) lines = alignTranslation(lines, rawObj.tlyric);
        return { lines: lines, state: v.state };
      }
    }

    // 3) QQ 候选
    const qq = usableCands.find(c => c.source === 'qq');
    if (qq) {
      const raw = await fetchLyricsQQByCand(qq);
      const v = parseValidatedLyrics(raw, track);
      if (v) return { lines: v.lines, state: v.state };
    }

    // 4) 按歌名/歌手/视频分P标题多查询：QQ 音乐 + LRCLIB 并行；严格校验歌手、版本、时长、正文
    const queryList = lyricSearchQueries(track);
    const dynamic = await Promise.all([
      searchQQLyrics(track, queryList).catch(() => null),
      searchLrclibLyrics(track, queryList).catch(() => null)
    ]);
    let best = null;
    dynamic.forEach((r) => {
      if (!r) return;
      if (!best || r._score > best._score || (r._score === best._score && (r._providerRank || 0) > (best._providerRank || 0))) best = r;
    });
    if (best) return { lines: best.lines, state: best.state };

    // 5) 网易云动态兜底（仍走同样的严格匹配与正文校验）
    const neDyn = await searchNeteaseLyrics(track, queryList).catch(() => null);
    if (neDyn) return { lines: neDyn.lines, state: neDyn.state };

    return { lines: [], state: 'none' };
  }

  return {
    SOURCE_ORDER, SOURCE_LABELS, SOURCE_SHORT, QUALITY_ORDER, QUALITY_LABELS,
    foldText, primaryArtistKey, trackId, toHttps, parseLrc, alignTranslation,
    matchSameTrack, versionSignatureOf, canonicalArtistKey, baseTitleKey,
    searchQishui, searchQishuiOpen, searchNetease, searchQQ, searchKuwo, searchKugou,
    searchSource, searchAllMerged, dedupeAndMerge,
    resolveCandidate, resolveQishui, resolveNetease, resolveQQ, resolveKuwo, resolveKugou,
    expandCandidates, fetchLyricsForTrack, fetchLyricsForBiliTrack, lyricContentCheck, fetchQishuiShare, neteaseCover, fetchQishuiSeoTrack,
    // V1.0.4 新增：音频直链体检 / 汽水分享页解析 / 汽水歌单分享页解析
    probeAudioUrl, parseQishuiRouterData, qishuiPlaylistShareDetail, qishuiPlaylistShareFromHtml, qishuiShareTrackToCand,
    // V1.0.3 新增
    searchQishuiVideo, qishuiVideoPlayUrl, qishuiPlaylistDetail, fetchQishuiHotChart, fetchQishuiFeed, fetchQishuiCatalog,
    fetchPlatformFeed, fetchPlatformCatalog, fetchPersonalizedCatalog, fetchPersonalizedVideoCatalog, normalizeFeedSource, fetchNeteaseOfficialFeed, fetchQQHotChart,
    fetchNeteaseHotChart, fetchQQHotChart, fetchHotChart,
    fetchCommentsForTrack, fetchCommentsForCandidate, fetchNeteaseComments, fetchNeteaseLyric, fetchNeteaseSongDetail,
    parseBiliSongMeta,
    // V1.0.7 新增：坏音源文案识别 / 评论图片抽取
    isBadSourceText, isBadRow, collectCommentImages, extractImageUrls
  };
});