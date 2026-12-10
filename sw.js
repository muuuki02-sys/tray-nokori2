// オフラインでも開けるように、アプリのファイルを端末に保存しておく。
// 新しい版を配るときは CACHE の番号を上げる（index.html の VERSION と合わせる）。
// 同じアドレス（github.io）の他のアプリの保存分は消さないように、名前の頭で見分ける。
const PREFIX = 'tray-nokori-';
const CACHE = PREFIX + '1.0.0';
const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// 保存分が足りなくなっていたら（他のアプリに消された等）、ネットがあるときに入れ直す
function refill(cache) {
  return cache.keys().then(keys => (keys.length < FILES.length ? cache.addAll(FILES) : null)).catch(() => {});
}

// 保存してあるものをすぐ返し、ネットがあれば裏で新しい版に入れ替える
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') event.waitUntil(caches.open(CACHE).then(refill));
  event.respondWith(
    caches.open(CACHE).then(cache =>
      cache.match(req, { ignoreSearch: true }).then(hit => {
        const fresh = fetch(req)
          .then(res => { if (res && res.ok) cache.put(req, res.clone()); return res; })
          .catch(() => hit);
        return hit || fresh;
      })
    )
  );
});
