// 讓程式在沒網路的地方也打得開：第一次開的時候把所有檔案存進手機，之後都先用手機裡的。
// VERSION 和 FILES 由 tools/stamp.mjs 產生，改完程式要跑 npm run stamp，手機才會收到新版。
const VERSION = '109c9edf81';
const FILES = [
  "config.js",
  "css/app.css",
  "fonts/barlow-condensed-600.woff2",
  "fonts/barlow-condensed-700.woff2",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "index.html",
  "js/app.js",
  "js/core/backup.js",
  "js/core/barcode.js",
  "js/core/calc.js",
  "js/core/places.js",
  "js/scanner.js",
  "js/store/cloud.js",
  "js/store/index.js",
  "js/store/local.js",
  "js/store/ops.js",
  "js/ui/chart.js",
  "js/ui/dom.js",
  "js/ui/form.js",
  "js/ui/parts.js",
  "js/ui/place.js",
  "js/ui/scan.js",
  "js/ui/settings.js",
  "js/ui/views.js",
  "manifest.webmanifest",
  "vendor/firebase.js",
  "vendor/zxing.js",
  "vendor/zxing_reader.wasm"
];
const CACHE = `storeroom-${VERSION}`;
const CONFIG = 'config.js'; // 可能直接在 GitHub 網頁上改，所以另外處理，不跟著版本走

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('storeroom-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => e.data === 'activate' && self.skipWaiting());

// 還沒接雲端時（null）先等網路，一設定好就生效；接好之後先用手機裡的，背後再更新，地下室才不用等
async function getConfig(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(CONFIG);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 2500);
  const fresh = fetch(req.url, { cache: 'no-cache', signal: ctl.signal }).then(async (res) => {
    if (!res.ok) throw new Error(res.status);
    await cache.put(CONFIG, res.clone());
    return res;
  }).finally(() => clearTimeout(timer));
  if (hit && !/^export const firebaseConfig = null/m.test(await hit.clone().text())) {
    fresh.catch(() => {});
    return hit;
  }
  return fresh.catch(() => hit || Response.error());
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Firebase 的連線不經過這裡
  const path = url.href.slice(new URL('./', location.href).href.length).split(/[?#]/)[0];
  if (path === CONFIG) return e.respondWith(getConfig(e.request));
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request.mode === 'navigate' ? 'index.html' : path);
    return hit || fetch(e.request);
  })());
});
