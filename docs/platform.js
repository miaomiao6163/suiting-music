/* ==========================================================================
   随听音乐 · 跨平台适配层 platform.js（V1.0.8 web / iOS）
   - Android App（window.AndroidNative）与 Capacitor 原生壳：保持原生能力不动
   - 手机 / 电脑浏览器（网页版、iOS 主屏幕 PWA）：
       1) 跨域请求：探测同源 /__proxy（server.py 提供），可用则跨域 API 自动走代理绕过 CORS
       2) 剪贴板：navigator.clipboard（安全上下文）→ textarea + execCommand 兜底
       3) 下载：fetch → Blob → IndexedDB，离线播放 / 删除
       4) 分享链接：URL ?share= / ?url= / ?text= / share_target 参数 & 剪贴板读取
   ========================================================================== */
(function () {
  'use strict';
  var ua = navigator.userAgent || '';
  var ST = window.SuiTingPlatform = window.SuiTingPlatform || {};
  ST.isAndroidApp = !!window.AndroidNative;
  ST.isCapacitorNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  ST.isNative = ST.isAndroidApp || ST.isCapacitorNative;
  ST.isWeb = !ST.isNative;
  ST.canWebDownload = !ST.isAndroidApp;   // 纯浏览器 + iOS Capacitor 都用 IndexedDB 下载
  ST.isIOS = /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  ST.isStandalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

  var origFetch = window.fetch ? window.fetch.bind(window) : null;
  ST.origFetch = origFetch;

  function b64enc(str) {
    try { return btoa(unescape(encodeURIComponent(str))); } catch (e) { return ''; }
  }
  function absUrl(u) { try { return new URL(u, location.href); } catch (e) { return null; } }

  // ---------------- 1) 同源代理探测 + 跨域 fetch 重写 ----------------
  var _proxyP = null;
  function detectProxy() {
    if (!ST.isWeb || !origFetch || !/^https?:$/.test(location.protocol)) return Promise.resolve(false);
    // GitHub Pages 静态站没有同源代理，直接跳过 ping，省掉首屏等待
    if (/\.github\.io$/i.test(location.hostname || '')) return Promise.resolve(false);
    if (_proxyP) return _proxyP;
    _proxyP = new Promise(function (resolve) {
      var done = false;
      var fin = function (v) { if (!done) { done = true; resolve(v); } };
      var to = setTimeout(function () { fin(false); }, 1800);
      try {
        origFetch('./__proxy/ping', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
          clearTimeout(to); fin(!!(j && j.stPing));
        }).catch(function () { clearTimeout(to); fin(false); });
      } catch (e) { clearTimeout(to); fin(false); }
    });
    return _proxyP;
  }
  ST.detectProxy = detectProxy;
  ST.hasProxy = function () { return detectProxy(); };

  function shouldProxyUrl(url) {
    if (!/^https?:\/\//i.test(String(url || ''))) return false;
    var u = absUrl(url);
    if (!u) return false;
    if (u.origin === location.origin) return false;
    return /^https?:$/.test(u.protocol);
  }

  if (origFetch && ST.isWeb) {
    window.fetch = function (input, init) {
      var rawUrl = '';
      try { rawUrl = typeof input === 'string' ? input : (input && input.url) || String(input); } catch (e) {}
      if (!shouldProxyUrl(rawUrl)) return origFetch(input, init);
      return detectProxy().then(function (ok) {
        if (!ok) return origFetch(input, init);
        var opt = {};
        try {
          if (input && typeof input === 'object') { opt.method = input.method; opt.headers = input.headers; }
        } catch (e) {}
        if (init) {
          if (init.method) opt.method = init.method;
          if (init.headers) opt.headers = init.headers;
          if (init.body !== undefined) opt.body = init.body;
          if (init.signal) opt.signal = init.signal;
        }
        var method = String(opt.method || 'GET').toUpperCase();
        var hdrs = {};
        try { new Headers(opt.headers || {}).forEach(function (v, k) { hdrs[k] = v; }); } catch (e) {}
        var target = './__proxy?url=' + encodeURIComponent(rawUrl);
        var proxyInit = { method: (method === 'GET' || method === 'HEAD') ? method : 'POST', cache: 'no-store' };
        if (opt.signal) proxyInit.signal = opt.signal;
        if (method !== 'GET' && method !== 'HEAD') {
          proxyInit.headers = { 'x-st-method': method, 'x-st-headers': b64enc(JSON.stringify(hdrs)) };
          if (opt.body !== undefined && opt.body !== null) proxyInit.body = opt.body;
        }
        return origFetch(target, proxyInit);
      });
    };
  }

  // 下载大文件：先直连，失败再走同源代理
  ST.fetchBlob = async function (url) {
    var firstErr = null;
    try {
      var r = await origFetch(url, { cache: 'no-store' });
      if (r && r.ok) {
        var b = await r.blob();
        if (b && b.size > 0) return b;
      }
      firstErr = new Error('HTTP ' + (r && r.status));
    } catch (e) { firstErr = e; }
    if (ST.isWeb) {
      var ok = await detectProxy();
      if (ok) {
        var r2 = await origFetch('./__proxy?url=' + encodeURIComponent(url), { cache: 'no-store' });
        if (r2 && r2.ok) {
          var b2 = await r2.blob();
          if (b2 && b2.size > 0) return b2;
        }
      }
    }
    throw firstErr || new Error('BLOB_FAILED');
  };

  // ---------------- 2) 剪贴板 ----------------
  ST.copyText = function (text) {
    return new Promise(function (resolve) {
      text = String(text == null ? '' : text);
      function legacy() {
        try {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
          document.body.appendChild(ta);
          try { ta.focus(); ta.select(); } catch (e) {}
          try { ta.setSelectionRange(0, text.length); } catch (e) {}
          var ok = false;
          try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
          try { document.body.removeChild(ta); } catch (e) {}
          resolve(!!ok);
        } catch (e) { resolve(false); }
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
          navigator.clipboard.writeText(text).then(function () { resolve(true); }).catch(legacy);
          return;
        }
      } catch (e) {}
      legacy();
    });
  };
  ST.readClipboard = function () {
    return new Promise(function (resolve) {
      var done = false;
      var fin = function (v) { if (!done) { done = true; resolve(String(v || '')); } };
      try {
        if (navigator.clipboard && navigator.clipboard.readText && window.isSecureContext) {
          navigator.clipboard.readText().then(fin).catch(function () { fin(''); });
          setTimeout(function () { fin(''); }, 1600);
          return;
        }
      } catch (e) {}
      fin('');
    });
  };

  // ---------------- 3) 网页下载（IndexedDB，Blob 离线播放） ----------------
  var DB_NAME = 'suiting-web-downloads', DB_VER = 1, STORE = 'items';
  function idbOpen() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('NO_IDB')); return; }
      var req;
      try { req = indexedDB.open(DB_NAME, DB_VER); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IDB_OPEN')); };
    });
  }
  var webDl = ST.webDl = {
    _urls: {},
    list: function () {
      return idbOpen().then(function (db) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction(STORE, 'readonly');
          var req = t.objectStore(STORE).getAll();
          req.onsuccess = function () { resolve(req.result || []); };
          req.onerror = function () { reject(req.error || new Error('IDB_GET')); };
          t.oncomplete = function () { try { db.close(); } catch (e) {} };
        });
      }).then(function (recs) {
        recs.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
        return recs.map(function (r) {
          var ext = r.kind === 'video' ? 'mp4' : 'mp3';
          var file = (r.title || '本地音乐') + (r.artist ? ' - ' + r.artist : '') + '.' + ext;
          var blobUrl = '';
          try {
            if (webDl._urls[r.id]) blobUrl = webDl._urls[r.id];
            else if (r.blob) { blobUrl = URL.createObjectURL(r.blob); webDl._urls[r.id] = blobUrl; }
          } catch (e) {}
          return {
            file: file, title: r.title || '', artist: r.artist || '', cover: r.cover || '',
            kind: r.kind || 'audio', path: 'web:' + r.id, ready: true,
            size: (r.blob && r.blob.size) || r.size || 0, at: r.at || 0, blobUrl: blobUrl, lyrics: r.lyrics || '', source: r.source || '', isWeb: true
          };
        });
      }).catch(function () { return []; });
    },
    save: function (blob, meta) {
      meta = meta || {};
      var id = 'wd_' + Date.now() + '_' + Math.floor(Math.random() * 1e6);
      var rec = {
        id: id, blob: blob, size: (blob && blob.size) || 0,
        title: String(meta.title || ''), artist: String(meta.artist || ''),
        cover: String(meta.cover || ''), kind: meta.kind === 'video' ? 'video' : 'audio',
        source: String(meta.source || ''), lyrics: String(meta.lyrics || ''), at: Date.now()
      };
      return idbOpen().then(function (db) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction(STORE, 'readwrite');
          var req = t.objectStore(STORE).put(rec);
          req.onsuccess = function () { resolve(rec); };
          req.onerror = function () { reject(req.error || new Error('IDB_PUT')); };
          t.oncomplete = function () { try { db.close(); } catch (e) {} };
        });
      });
    },
    del: function (path) {
      var id = String(path || '').replace(/^web:/, '');
      try { if (webDl._urls[id]) { URL.revokeObjectURL(webDl._urls[id]); delete webDl._urls[id]; } } catch (e) {}
      return idbOpen().then(function (db) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction(STORE, 'readwrite');
          var req = t.objectStore(STORE).delete(id);
          req.onsuccess = function () { resolve(true); };
          req.onerror = function () { reject(req.error || new Error('IDB_DEL')); };
          t.oncomplete = function () { try { db.close(); } catch (e) {} };
        });
      });
    }
  };

  // ---------------- 3.5) 本地 MP4 媒体库（IndexedDB，跨启动保留导入的 MP4） ----------------
  var LDB_NAME = 'suiting-local-media', LDB_VER = 1, LSTORE = 'items';
  function localIdbOpen() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('NO_IDB')); return; }
      var req;
      try { req = indexedDB.open(LDB_NAME, LDB_VER); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(LSTORE)) db.createObjectStore(LSTORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IDB_OPEN')); };
    });
  }
  var localMedia = ST.localMedia = {
    _urls: {},
    list: function () {
      return localIdbOpen().then(function (db) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction(LSTORE, 'readonly');
          var req = t.objectStore(LSTORE).getAll();
          req.onsuccess = function () { resolve(req.result || []); };
          req.onerror = function () { reject(req.error || new Error('IDB_GET')); };
          t.oncomplete = function () { try { db.close(); } catch (e) {} };
        });
      }).then(function (recs) {
        recs.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
        return recs.map(function (r) {
          var blobUrl = '';
          try {
            if (localMedia._urls[r.id]) blobUrl = localMedia._urls[r.id];
            else if (r.blob) { blobUrl = URL.createObjectURL(r.blob); localMedia._urls[r.id] = blobUrl; }
          } catch (e) {}
          return {
            id: r.id, title: r.title || '', artist: r.artist || '', album: r.album || '',
            cover: r.cover || '', duration: r.duration || 0, fileName: r.fileName || '',
            size: (r.blob && r.blob.size) || r.size || 0, at: r.at || 0,
            candidates: Array.isArray(r.candidates) ? r.candidates : [],
            matchQuery: r.matchQuery || '', blobUrl: blobUrl
          };
        });
      }).catch(function () { return []; });
    },
    save: function (rec) {
      rec = rec || {};
      var id = String(rec.id || ('lm_' + Date.now() + '_' + Math.floor(Math.random() * 1e6)));
      var out = {
        id: id, blob: rec.blob || null, size: (rec.blob && rec.blob.size) || rec.size || 0,
        title: String(rec.title || ''), artist: String(rec.artist || ''), album: String(rec.album || ''),
        cover: String(rec.cover || ''), duration: Number(rec.duration) || 0,
        fileName: String(rec.fileName || ''), at: rec.at || Date.now(),
        tags: rec.tags || {},
        candidates: Array.isArray(rec.candidates) ? rec.candidates : [],
        matchQuery: String(rec.matchQuery || '')
      };
      return localIdbOpen().then(function (db) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction(LSTORE, 'readwrite');
          var req = t.objectStore(LSTORE).put(out);
          req.onsuccess = function () { resolve(out); };
          req.onerror = function () { reject(req.error || new Error('IDB_PUT')); };
          t.oncomplete = function () { try { db.close(); } catch (e) {} };
        });
      });
    },
    updateMeta: function (id, patch) {
      return localIdbOpen().then(function (db) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction(LSTORE, 'readwrite');
          var store = t.objectStore(LSTORE);
          var g = store.get(String(id));
          g.onsuccess = function () {
            var rec = g.result;
            if (!rec) { resolve(null); return; }
            patch = patch || {};
            ['title', 'artist', 'album', 'cover', 'duration', 'candidates', 'matchQuery', 'tags'].forEach(function (k) {
              if (patch[k] !== undefined) rec[k] = patch[k];
            });
            store.put(rec);
          };
          g.onerror = function () { reject(g.error || new Error('IDB_GET')); };
          t.oncomplete = function () { try { db.close(); } catch (e) {} resolve(true); };
          t.onerror = function () { reject(t.error || new Error('IDB_PUT')); };
        });
      }).catch(function () { return false; });
    },
    del: function (id) {
      id = String(id || '');
      try { if (localMedia._urls[id]) { URL.revokeObjectURL(localMedia._urls[id]); delete localMedia._urls[id]; } } catch (e) {}
      return localIdbOpen().then(function (db) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction(LSTORE, 'readwrite');
          var req = t.objectStore(LSTORE).delete(id);
          req.onsuccess = function () { resolve(true); };
          req.onerror = function () { reject(req.error || new Error('IDB_DEL')); };
          t.oncomplete = function () { try { db.close(); } catch (e) {} };
        });
      }).catch(function () { return false; });
    }
  };

  // ---------------- 4) URL 里携带的分享链接（?share= / ?url= / ?text= / share_target） ----------------
  ST.sharedTextFromUrl = function () {
    try {
      var sp = new URLSearchParams(location.search || '');
      var parts = [];
      ['share', 'url', 'text', 'link', 'title'].forEach(function (k) { var v = sp.get(k); if (v) parts.push(v); });
      var h = String(location.hash || '');
      if (h && /share=/.test(h)) {
        var hp = new URLSearchParams(h.replace(/^#/, ''));
        ['share', 'url', 'text', 'link'].forEach(function (k) { var v = hp.get(k); if (v) parts.push(v); });
      }
      var t = parts.join(' ').trim();
      if (!t) return '';
      return /https?:\/\//i.test(t) ? t : '';
    } catch (e) { return ''; }
  };

  // ---------------- 5) body 上的平台 class（样式用） ----------------
  ST.applyWebClasses = function () {
    try {
      var cl = document.body.classList;
      if (ST.isWeb) cl.add('st-web');
      if (ST.isAndroidApp || /Android/i.test(navigator.userAgent || '')) cl.add('st-android');
      if (!ST.isAndroidApp) cl.add('st-no-ringtone');
      if (ST.isIOS) cl.add('st-ios');
      if (ST.isStandalone) cl.add('st-standalone');
    } catch (e) {}
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ST.applyWebClasses);
  else ST.applyWebClasses();

  // ---------------- 6) Service Worker（PWA 离线壳，仅 https/localhost 生效） ----------------
  if ('serviceWorker' in navigator && ST.isWeb && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () {
      try { navigator.serviceWorker.register('./sw.js').catch(function () {}); } catch (e) {}
    });
  }
})();
