/* 随听音乐 V1.1.7 · Service Worker：App 壳秒开缓存 + 背景高清图全量预缓存 + 页面网络优先 350ms 兜底回缓存 */
const CACHE = 'suiting-shell-v137-1';
const SHELL = [
  './', './index.html', './style.css?v=137', './lyric-stage.css?v=137', './platform.js?v=137',
  './sources.js?v=137', './localmedia.js?v=137', './lyric-stage.js?v=137', './app.js?v=137', './manifest.webmanifest',
  './icons/icon-192.png', './icons/apple-touch-icon.png', './icons/favicon-32.png',
  './bg/red.webp?v=137', './bg/miku.webp?v=137', './bg/star.webp?v=137',
  './bg/thumb/red.webp?v=137', './bg/thumb/miku.webp?v=137', './bg/thumb/star.webp?v=137'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u)).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.map((k) => (k === CACHE ? null : caches.delete(k)))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let u;
  try { u = new URL(req.url); } catch (_) { return; }
  if (u.origin !== location.origin) return;
  if (u.pathname.indexOf('__proxy') >= 0) return;

  if (req.mode === 'navigate') {
    // 页面：优先网络拿最新（350ms 内返回就直接用）；慢网/离线立即用缓存 HTML，后台继续刷新缓存
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match('./index.html');
      const netP = fetch(req).then((res) => {
        if (res && res.ok) { try { cache.put('./index.html', res.clone()); } catch (_) {} }
        return res;
      }).catch(() => null);
      if (!cached) {
        const r = await netP;
        return r || (await cache.match('./')) || Response.error();
      }
      e.waitUntil(netP.then(() => {}).catch(() => {}));
      const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), 350));
      const first = await Promise.race([netP.then((r) => r || 'timeout'), timeout]);
      if (first && first !== 'timeout') return first;
      return cached;
    })());
    return;
  }

  // 静态资源（带 ?v=131 版本号，内容不变）：缓存优先，命中直接秒开
  e.respondWith(caches.match(req).then((hit) => {
    if (hit) return hit;
    return fetch(req).then((res) => {
      if (res && res.ok && /\.(js|css|png|jpg|jpeg|webp|webmanifest)$/i.test(u.pathname)) {
        try { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(req, cp)).catch(() => {}); } catch (_) {}
      }
      return res;
    });
  }));
});