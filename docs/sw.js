/* 随听音乐 · Service Worker：只缓存 App 壳（同源静态文件），API / 代理 / 音视频一律直连 */
const CACHE = 'suiting-shell-v120-1';
const SHELL = [
  './', './index.html', './style.css?v=120', './platform.js?v=120',
  './sources.js?v=120', './localmedia.js?v=120', './app.js?v=120', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-1024.png',
  './icons/apple-touch-icon.png', './icons/favicon-32.png', './bg/red.jpg?v=120'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.map((k) => (k === CACHE ? null : caches.delete(k))))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let u;
  try { u = new URL(req.url); } catch (_) { return; }
  if (u.origin !== location.origin) return;
  if (u.pathname.indexOf('__proxy') >= 0) return;
  if (req.mode === 'navigate') {
    // 页面：网络优先（拿最新版），离线回退缓存
    e.respondWith(fetch(req).then((res) => {
      try { const cp = res.clone(); caches.open(CACHE).then((c) => c.put('./index.html', cp)); } catch (_) {}
      return res;
    }).catch(() => caches.match('./index.html').then((r) => r || caches.match('./'))));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => {
    if (hit) return hit;
    return fetch(req).then((res) => {
      if (res && res.ok && (u.pathname.endsWith('.js') || u.pathname.endsWith('.css') || u.pathname.endsWith('.png') || u.pathname.endsWith('.jpg') || u.pathname.endsWith('.webmanifest'))) {
        try { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); } catch (_) {}
      }
      return res;
    });
  }));
});
