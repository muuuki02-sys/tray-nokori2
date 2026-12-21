// オフラインでも開けるように、アプリのファイルを端末に保存しておく。
// 新しい版を配るときは VERSION を上げる（index.html の VERSION と合わせる）。
//
// 同じアドレス（github.io）にある他のアプリが、保存場所（Cache Storage）を
// まとめて消してしまうことがあるため、予備をもう1か所（IndexedDB）にも保存する。
// こうすると他のアプリに影響されず、電波がなくても開ける。
const VERSION = '1.0.0';
const PREFIX = 'chairo-dentaku-';
const CACHE = PREFIX + VERSION;
const DB_NAME = 'chairo-dentaku-offline';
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
const fileUrl = f => new URL(f, self.registration.scope).href;
const keyOf = url => { const u = new URL(url); return u.origin + u.pathname; };
const OWN = new Set(FILES.map(f => keyOf(fileUrl(f))));

// ---------- 予備の保存（IndexedDB） ----------
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function dbRun(mode, fn) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction('files', mode);
    const out = fn(tx.objectStore('files'));
    tx.oncomplete = () => { db.close(); resolve(out && out.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  }));
}
async function backup(url, res) {
  const body = await res.arrayBuffer();
  const type = res.headers.get('Content-Type') || '';
  await dbRun('readwrite', store => { store.put({ body, type }, keyOf(url)); });
}
async function fromBackup(url) {
  const rec = await dbRun('readonly', store => store.get(keyOf(url)));
  return rec ? new Response(rec.body, { status: 200, headers: { 'Content-Type': rec.type } }) : null;
}

// ---------- 入れる・入れ直す ----------
async function saveAll() {
  const cache = await caches.open(CACHE);
  await Promise.all(FILES.map(async f => {
    const url = fileUrl(f);
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error('fetch failed: ' + url);
    await cache.put(url, res.clone());
    await backup(url, res);
  }));
}
// 保存分が足りなくなっていたら（他のアプリに消された等）、ネットがあるときに入れ直す
async function refill() {
  const cache = await caches.open(CACHE);
  const keys = await cache.keys();
  if (keys.length < FILES.length) await saveAll();
}

self.addEventListener('install', event => {
  event.waitUntil(saveAll().then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// 保存してあるものをすぐ返し、ネットがあれば裏で新しい版に入れ替える。
// 保存場所が消されていてネットもないときは、予備から返す。
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  const own = OWN.has(keyOf(req.url));
  if (req.mode === 'navigate') event.waitUntil(refill().catch(() => {}));
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    const fresh = fetch(req).then(async res => {
      if (res && res.ok) {
        await cache.put(req, res.clone());
        if (own) await backup(req.url, res.clone()).catch(() => {});
      }
      return res;
    });
    if (hit) {
      const quiet = fresh.catch(() => {});
      try { event.waitUntil(quiet); } catch (_) { /* 古いブラウザでは裏の更新だけ省く */ }
      return hit;
    }
    try {
      return await fresh;
    } catch (err) {
      const saved = own ? await fromBackup(req.url).catch(() => null) : null;
      if (saved) return saved;
      throw err;
    }
  })());
});
