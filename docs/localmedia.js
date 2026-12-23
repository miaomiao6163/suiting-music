/* 随听音乐 · 本地 MP4 解析与同名歌曲匹配（V1.0.10 安卓版）
 * - 读取 MP4 内嵌标签（title / artist / album / covr 封面）与时长
 * - 从视频抽一帧作封面
 * - 根据「MP4 内嵌标签 → 文件名（歌名 - 歌手 / 歌手 - 歌名 / 裸歌名）」到汽水 / 网易云 / QQ 搜索同名歌曲
 * - 结果携带候选音源，评论区可据此拉取汽水音乐 / 网易云音乐的评论
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sources.js'));
  else root.SuitingLocalMedia = factory(root.SuitingSources);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (S) {
  'use strict';

  // ---------------------------------------------------------------------------
  // 基础工具
  // ---------------------------------------------------------------------------
  function u32(u8, o) {
    return ((u8[o] << 24) | (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3]) >>> 0;
  }
  function u64(u8, o) {
    return u32(u8, o) * 4294967296 + u32(u8, o + 4);
  }
  function fourcc(u8, o) {
    return String.fromCharCode(u8[o], u8[o + 1], u8[o + 2], u8[o + 3]);
  }
  function bytesToBase64(u8) {
    try {
      if (typeof Buffer !== 'undefined' && Buffer.from) return Buffer.from(u8).toString('base64');
    } catch (_) {}
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, Math.min(u8.length, i + chunk)));
    }
    return btoa(bin);
  }
  function decodeText(u8) {
    let s = '';
    try {
      if (typeof TextDecoder !== 'undefined') s = new TextDecoder('utf-8').decode(u8);
    } catch (_) {}
    if (!s) {
      try { s = decodeURIComponent(escape(String.fromCharCode.apply(null, u8))); } catch (_) { s = ''; }
    }
    return String(s || '').replace(/^\uFEFF/, '').replace(/\0+$/g, '').replace(/\0/g, '').replace(/[\x00-\x1f]/g, '').trim();
  }

  // ---------------------------------------------------------------------------
  // MP4 盒子解析（只读 moov，跳过 mdat 大块）
  // ---------------------------------------------------------------------------
  const ITEM_KEYS = {
    '\u00a9nam': 'title', '\u00a9ART': 'artist', '\u00a9alb': 'album', '\u00a9day': 'day',
    '\u00a9cmt': 'comment', 'aART': 'albumArtist', 'covr': 'coverDataUrl'
  };
  function scanBoxes(u8, start, end, cb) {
    let p = start;
    let guard = 0;
    while (p + 8 <= end && guard++ < 4096) {
      let size = u32(u8, p);
      let header = 8;
      if (size === 1) {
        if (p + 16 > end) break;
        size = u64(u8, p + 8);
        header = 16;
      } else if (size === 0) {
        size = end - p;
      }
      if (size < header || p + size > end) break;
      try { cb(fourcc(u8, p + 4), p + header, p + size); } catch (_) {}
      p += size;
    }
  }
  function parseMvhd(u8, s, e, out) {
    if (e - s < 20) return;
    const ver = u8[s];
    let timescale = 0, duration = 0;
    if (ver === 1) {
      if (e - s < 32) return;
      timescale = u32(u8, s + 20);
      duration = u64(u8, s + 24);
    } else {
      timescale = u32(u8, s + 12);
      duration = u32(u8, s + 16);
    }
    if (timescale > 0 && duration > 0) out.duration = duration / timescale;
  }
  function parseItem(u8, type, s, e, out) {
    const key = ITEM_KEYS[type];
    if (!key) return;
    scanBoxes(u8, s, e, function (dt, ds, de) {
      if (dt !== 'data' || de - ds < 8) return;
      const dtype = u32(u8, ds);
      const payload = u8.subarray(ds + 8, de);
      if (key === 'coverDataUrl') {
        if (out.coverDataUrl || payload.length < 4 || payload.length > 4 * 1024 * 1024) return;
        let mime = 'image/jpeg';
        if (dtype === 14 || (payload[0] === 0x89 && payload[1] === 0x50)) mime = 'image/png';
        out.coverDataUrl = 'data:' + mime + ';base64,' + bytesToBase64(payload);
      } else {
        const txt = decodeText(payload);
        if (txt && !out[key]) out[key] = txt;
      }
    });
  }
  function parseIlst(u8, s, e, out) {
    scanBoxes(u8, s, e, function (t, cs, ce) {
      parseItem(u8, t, cs, ce, out);
    });
  }
  function parseMeta(u8, s, e, out) {
    let start = s;
    if (start + 8 <= e) {
      const sz = u32(u8, start);
      const tp = fourcc(u8, start + 4);
      if (!(sz >= 8 && start + sz <= e && /^[\x20-\x7e\u00a9]{4}$/.test(tp))) start += 4;
    } else {
      start += 4;
    }
    scanBoxes(u8, start, e, function (t, cs, ce) {
      if (t === 'ilst') parseIlst(u8, cs, ce, out);
      else if (t === 'udta') parseUdta(u8, cs, ce, out);
      else if (ITEM_KEYS[t]) parseItem(u8, t, cs, ce, out);
    });
  }
  function parseUdta(u8, s, e, out) {
    scanBoxes(u8, s, e, function (t, cs, ce) {
      if (t === 'meta') parseMeta(u8, cs, ce, out);
      else if (t === 'ilst') parseIlst(u8, cs, ce, out);
      else if (ITEM_KEYS[t]) parseItem(u8, t, cs, ce, out);
    });
  }
  function parseMoov(u8, out) {
    scanBoxes(u8, 0, u8.length, function (t, s, e) {
      if (t === 'udta') parseUdta(u8, s, e, out);
      else if (t === 'meta') parseMeta(u8, s, e, out);
      else if (t === 'mvhd') parseMvhd(u8, s, e, out);
    });
  }
  async function readMp4Tags(file) {
    const out = { title: '', artist: '', album: '', coverDataUrl: '', duration: 0 };
    if (!file || !file.size || typeof file.slice !== 'function') return out;
    let offset = 0, guard = 0;
    while (offset + 8 <= file.size && guard++ < 2048) {
      let head;
      try { head = new Uint8Array(await file.slice(offset, Math.min(file.size, offset + 16)).arrayBuffer()); }
      catch (_) { break; }
      if (head.length < 8) break;
      let size = u32(head, 0);
      let header = 8;
      const type = fourcc(head, 4);
      if (size === 1) {
        if (head.length < 16) break;
        size = u64(head, 8);
        header = 16;
      } else if (size === 0) {
        size = file.size - offset;
      }
      if (size < header || offset + size > file.size + 1) break;
      if (type === 'moov') {
        const len = Math.min(size - header, 24 * 1024 * 1024);
        try {
          const buf = await file.slice(offset + header, offset + header + len).arrayBuffer();
          parseMoov(new Uint8Array(buf), out);
        } catch (_) {}
        break;
      }
      offset += size;
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // 视频抽帧 / 封面提取
  // ---------------------------------------------------------------------------
  function probeVideoFrame(blobUrl) {
    return new Promise(function (resolve) {
      let done = false;
      let v = null;
      function fin(v2) { if (!done) { done = true; try { if (v) { v.removeAttribute('src'); v.load && v.load(); } } catch (_) {} resolve(v2 || {}); } }
      try {
        v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.setAttribute('playsinline', '');
        v.setAttribute('webkit-playsinline', '');
        v.preload = 'auto';
        v.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none;';
        document.body.appendChild(v);
      } catch (_) { resolve({}); return; }
      const timer = setTimeout(function () { fin({ duration: v && isFinite(v.duration) ? v.duration : 0 }); }, 4500);
      function cleanup() { clearTimeout(timer); try { if (v && v.parentNode) v.parentNode.removeChild(v); } catch (_) {} }
      function finish2(res) {
        if (done) return;
        done = true; cleanup(); try { if (v) { v.removeAttribute('src'); try { v.load(); } catch (_) {} } } catch (_) {}
        resolve(res || {});
      }
      v.onloadedmetadata = function () {
        const dur = (v && isFinite(v.duration)) ? v.duration : 0;
        setTimeout(function () {
          try {
            v.currentTime = dur > 1.2 ? Math.min(1.0, dur * 0.15) : 0;
          } catch (_) {}
          if (!dur || dur < 0.1) setTimeout(function () { grab(dur); }, 260);
        }, 60);
        v.onseeked = function () { setTimeout(function () { grab(dur); }, 80); };
        setTimeout(function () { grab(dur); }, 1800);
      };
      let grabbed = false;
      function grab(dur) {
        if (grabbed || done) return;
        grabbed = true;
        let cover = '';
        try {
          const w = v.videoWidth || 0, h = v.videoHeight || 0;
          if (w && h) {
            const size = 480;
            const cv = document.createElement('canvas');
            cv.width = size; cv.height = size;
            const ctx = cv.getContext('2d');
            const side = Math.min(w, h);
            const sx = (w - side) / 2, sy = (h - side) / 2;
            ctx.drawImage(v, sx, sy, side, side, 0, 0, size, size);
            cover = cv.toDataURL('image/jpeg', 0.82);
          }
        } catch (_) {}
        finish2({ duration: dur || 0, coverDataUrl: cover });
      }
      v.onerror = function () { finish2({}); };
      try { v.src = blobUrl; try { v.load(); } catch (_) {} } catch (_) { finish2({}); }
    });
  }
  async function extractMediaInfo(file) {
    const tags = await readMp4Tags(file);
    let duration = Number(tags.duration) || 0;
    let cover = tags.coverDataUrl || '';
    let blobUrl = '';
    try { blobUrl = URL.createObjectURL(file); } catch (_) {}
    if (blobUrl && typeof document !== 'undefined') {
      try {
        const info = await probeVideoFrame(blobUrl);
        if (info && info.duration && info.duration > 0.5) duration = info.duration;
        if (!cover && info && info.coverDataUrl) cover = info.coverDataUrl;
      } catch (_) {}
    }
    try { if (blobUrl) URL.revokeObjectURL(blobUrl); } catch (_) {}
    return { tags: tags, title: tags.title || '', artist: tags.artist || '', album: tags.album || '', coverDataUrl: cover, duration: duration };
  }

  // ---------------------------------------------------------------------------
  // 文件名解析
  // ---------------------------------------------------------------------------
  function cleanName(s) {
    let x = String(s || '').replace(/\.[A-Za-z0-9]{2,5}$/, '');
    try { x = decodeURIComponent(x); } catch (_) {}
    return x.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function parseFileName(fileName) {
    const base = cleanName(fileName);
    const work = base.replace(/^\s*(?:\d{1,3}[\s._、．\-]+)+/, '').trim();
    const variants = [];
    const seen = new Set();
    function add(title, artist) {
      title = String(title || '').replace(/\s+/g, ' ').trim();
      artist = String(artist || '').replace(/\s+/g, ' ').trim();
      if (!title || title.length > 100 || artist.length > 80) return;
      const k = (title + '\u0001' + artist).toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      variants.push({ title: title, artist: artist });
    }
    // 1) 带空格的「歌名 - 歌手」/「歌手 - 歌名」：两种顺序都试
    const spaced = work.split(/\s+[-\u2013\u2014~]\s+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (spaced.length >= 2) {
      const a = spaced[0], b = spaced.slice(1).join(' - ');
      add(a, b);
      add(b, a);
    } else {
      // 2) 没空格的中文/紧贴连字符：按最后一个连字符切两种顺序（如「夜に駆ける-YOASOBI」）
      const m = work.match(/^(.{1,80}?)[-\u2013\u2014](.{1,80})$/);
      if (m) { add(m[1].trim(), m[2].trim()); add(m[2].trim(), m[1].trim()); }
    }
    // 3) 去掉括号说明后的纯歌名（如「晴天 (Official Video)」→ 晴天）
    const noBr = work.replace(/\s*[\(\[（【].*?[\)\]）】]\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (noBr && noBr !== work) add(noBr, '');
    // 4) 整串当歌名（也用于「歌名 歌手」这种空格分隔格式，评分时会在整串里识别歌名与歌手）
    add(work, '');
    if (base && base !== work) add(base, '');
    return { base: base, variants: variants };
  }
  function buildQueries(info) {
    info = info || {};
    const list = [];
    const seen = new Set();
    function push(title, artist, from) {
      title = String(title || '').trim();
      artist = String(artist || '').trim();
      if (!title) return;
      const q = (title + (artist ? ' ' + artist : '')).trim();
      if (!q || seen.has(q.toLowerCase())) return;
      seen.add(q.toLowerCase());
      list.push({ title: title, artist: artist, query: q, from: from });
    }
    const tags = info.tags || {};
    if (tags.title) push(tags.title, tags.artist || '', 'tag');
    if (info.title && (!tags.title || S.foldText(info.title) !== S.foldText(tags.title))) {
      push(info.title, info.artist || '', 'meta');
    }
    const pf = parseFileName(info.fileName || info.title || '');
    pf.variants.forEach(function (v) { push(v.title, v.artist, 'filename'); });
    return list.slice(0, 4);
  }

  // ---------------------------------------------------------------------------
  // 匹配评分
  // ---------------------------------------------------------------------------
  function bigrams(s) {
    const out = [];
    for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
    return out;
  }
  function dice(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const A = bigrams(a), B = bigrams(b);
    if (!A.length || !B.length) return 0;
    const map = new Map();
    A.forEach(function (x) { map.set(x, (map.get(x) || 0) + 1); });
    let hit = 0;
    B.forEach(function (x) { const n = map.get(x) || 0; if (n > 0) { hit++; map.set(x, n - 1); } });
    return (2 * hit) / (A.length + B.length);
  }
  const VARIANT_RE = /(live|现场|演唱会|伴奏|instrumental|纯音乐|cover|翻唱|dj|remix|变速|加速|减速|片段|铃声|英文版|中文版|日语版|english|karaoke|清唱)/i;
  function bracketText(s) {
    const out = [];
    String(s || '').replace(/[（(【\[][^）)】\]]*[）)】\]]/g, function (m) { out.push(m); return ' '; });
    return out.join(' ').toLowerCase();
  }
  function scoreCandidate(cand, attempt, duration) {
    const qFold = S.foldText(attempt.query || '');
    const qt = S.foldText(attempt.title);
    const ct = S.foldText(cand.title);
    if (!ct) return -999;
    let ts = 0;
    if (ct === qt) ts = 100;
    else if (qt && qt.includes(ct) && ct.length >= 2) ts = 88;       // 整串查询里包含候选歌名
    else if (qt && ct.includes(qt)) ts = 64;
    else ts = Math.round(dice(ct, qt) * 55);

    const qa = S.primaryArtistKey(attempt.artist || '');
    const ca = S.primaryArtistKey(cand.artist || '');
    let as = 0;
    if (qa) {
      if (ca && (ca === qa || ca.includes(qa) || qa.includes(ca))) as = 55;
      else if (ca) as = Math.round(dice(ca, qa) * 28);
    } else if (ca && qFold && qFold.includes(ca) && ca !== ct) {
      as = 50;
    }
    let bonus = { qishui: 3, netease: 2, qq: 1 }[cand.source] || 0;
    if (duration && cand.duration && duration > 20 && cand.duration > 20) {
      const d = Math.abs(duration - cand.duration);
      if (d <= 3) bonus += 15;
      else if (d <= 8) bonus += 6;
      else if (d > 30) bonus -= 15;
    }
    const raw = String(cand.title || '');
    const rawQ = String(attempt.title || '');
    if (VARIANT_RE.test(raw) && !VARIANT_RE.test(rawQ)) bonus -= 20;
    // 候选歌名多出原查询没有的括号说明（如「晴天（杰伦）」「晴天 (钢琴版)」）→ 多半是翻唱/改编
    const cb = bracketText(raw);
    if (cb) {
      const qb = (bracketText(rawQ) + ' ' + bracketText(attempt.query || '')).toLowerCase();
      if (qb.indexOf(cb) < 0) bonus -= 20;
    }
    // 「歌名=歌手」的野生上传/翻唱通常不是原曲，稍微降权
    if (ct && ca && ct === ca) bonus -= 15;
    return ts + as + bonus;
  }

  async function searchQuery(q) {
    const tasks = [
      S.searchQishui(q, 5).catch(function () { return []; }),
      S.searchNetease(q, 5).catch(function () { return []; }),
      S.searchQQ(q, 5).catch(function () { return []; })
    ];
    const results = await Promise.all(tasks);
    return [].concat(results[0] || [], results[1] || [], results[2] || []);
  }

  async function matchInfo(info, opts) {
    opts = opts || {};
    const queries = buildQueries(info);
    if (!queries.length) return null;
    const maxQ = opts.maxQueries || 3;
    const useQ = queries.slice(0, maxQ);
    const batches = await Promise.all(useQ.map(async function (att) {
      const rows = await searchQuery(att.query);
      return (rows || []).map(function (c) { return { cand: c, att: att }; });
    }));
    const all = [];
    const seen = new Set();
    batches.forEach(function (arr) {
      (arr || []).forEach(function (x) {
        const c = x.cand;
        if (!c || !c.title || !c.source) return;
        if (S.isBadRow && S.isBadRow(c)) return;
        const key = (x.att && x.att.query ? x.att.query.toLowerCase() : '') + '|' + c.source + ':' + (c.sourceId || '');
        if (seen.has(key)) return;
        seen.add(key);
        all.push(x);
      });
    });
    if (!all.length) return null;
    const duration = Number(info.duration) || 0;
    const scored = all.map(function (x) {
      return { cand: x.cand, att: x.att, score: scoreCandidate(x.cand, x.att, duration) };
    }).filter(function (x) { return x.score >= 95; }).sort(function (a, b) { return b.score - a.score; });
    if (!scored.length) return null;
    const best = scored[0];
    // 每个源取分数最高的一条候选（评论区可切换来源）；只保留接近最佳匹配的结果，避免串到翻唱
    const minScore = Math.max(95, best.score - 38);
    const picked = [];
    const bySrc = {};
    scored.forEach(function (x) {
      if (x.score < minScore) return;
      const src = x.cand.source;
      if (bySrc[src] && bySrc[src].score >= x.score) return;
      bySrc[src] = x;
    });
    ['qishui', 'netease', 'qq'].forEach(function (src) {
      const x = bySrc[src];
      if (!x) return;
      const c = x.cand;
      picked.push({
        source: c.source, sourceId: c.sourceId, title: c.title,
        artist: c.artist || ((x.att && x.att.artist) || '未知歌手'),
        album: c.album || '', coverUrl: c.coverUrl || '', duration: c.duration || 0,
        audioUrl: '', meta: Object.assign({}, c.meta || {}),
        _matchScore: x.score
      });
    });
    const bestCand = best.cand;
    const bestArtist = (bestCand.artist && bestCand.artist !== '未知歌手')
      ? bestCand.artist
      : ((best.att && best.att.artist) || bestCand.artist || '未知歌手');
    return {
      title: bestCand.title || (best.att && best.att.title) || '未知歌曲',
      artist: bestArtist,
      coverUrl: bestCand.coverUrl || '',
      duration: bestCand.duration || 0,
      candidates: picked,
      score: best.score,
      query: (best.att && best.att.query) || ''
    };
  }

  async function matchLocalMedia(info) {
    try { return await matchInfo(info || {}); } catch (_) { return null; }
  }
  async function matchLocalMediaByQuery(query) {
    const q = String(query || '').trim();
    if (!q) return null;
    return matchInfo({ fileName: q, title: q, artist: '' });
  }

  return {
    readMp4Tags: readMp4Tags,
    extractMediaInfo: extractMediaInfo,
    parseFileName: parseFileName,
    buildQueries: buildQueries,
    scoreCandidate: scoreCandidate,
    matchLocalMedia: matchLocalMedia,
    matchLocalMediaByQuery: matchLocalMediaByQuery
  };
});