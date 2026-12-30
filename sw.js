// オフラインで動かすためのキャッシュ。
//   コード用  … VERSION（アプリを更新したら上げる）。古い版は activate で消す
//   データ用  … faradaya-data-<dataVersion>（data/ の中身の版。data/index.json を取り直して版が変わったら、古い問題データを捨てる）
//   本文の塊用 … faradaya-chunks（data/b/<塊>.json?h=<中身のハッシュ>。URL が中身で決まるので「まずキャッシュ」。
//                 一覧（data/index.json）を取り直したときに，一覧に無くなった塊・古いハッシュの塊を消す）
// 本文の塊以外は「まずネットワーク、つながらなければキャッシュ」なので、更新はすぐ反映される。
const VERSION = 'faradaya-v0.1.24';
const FILES = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/style.css",
  "js/app.js",
  "js/parser.js",
  "js/graph.js",
  "js/plane.js",
  "js/content.js",
  "js/scheduler.js",
  "js/graph3d.js",
  "js/catalog.js",
  "js/mastery.js",
  "js/answer.js",
  "js/ui.js",
  "js/drill.js",
  "js/drillfeel.js",
  "js/store.js",
  "js/sync.js",
  "js/config.js",
  "js/solution.js",
  "js/records.js",
  "js/revisions.js",
  "js/lab/units.js",
  "js/lab/parts.js",
  "js/lab/net.js",
  "js/lab/engine.js",
  "js/lab/logic.js",
  "js/lab/draw.js",
  "js/lab/editor.js",
  "js/lab/plot.js",
  "js/lab/library.js",
  "js/lab/lab.js",
  "js/lab/saves.js",
  "js/lab/semiphys.js",
  "js/lab/semi.js",
  "privacy.html",
  "terms.html",
  "vendor/katex.min.js",
  "vendor/katex.min.css",
  "vendor/auto-render.min.js",
  "icons/icon-192.png",
  "icons/apple-touch-icon.png",
  "vendor/fonts/KaTeX_AMS-Regular.woff2",
  "vendor/fonts/KaTeX_Caligraphic-Bold.woff2",
  "vendor/fonts/KaTeX_Caligraphic-Regular.woff2",
  "vendor/fonts/KaTeX_Fraktur-Bold.woff2",
  "vendor/fonts/KaTeX_Fraktur-Regular.woff2",
  "vendor/fonts/KaTeX_Main-Bold.woff2",
  "vendor/fonts/KaTeX_Main-BoldItalic.woff2",
  "vendor/fonts/KaTeX_Main-Italic.woff2",
  "vendor/fonts/KaTeX_Main-Regular.woff2",
  "vendor/fonts/KaTeX_Math-BoldItalic.woff2",
  "vendor/fonts/KaTeX_Math-Italic.woff2",
  "vendor/fonts/KaTeX_SansSerif-Bold.woff2",
  "vendor/fonts/KaTeX_SansSerif-Italic.woff2",
  "vendor/fonts/KaTeX_SansSerif-Regular.woff2",
  "vendor/fonts/KaTeX_Script-Regular.woff2",
  "vendor/fonts/KaTeX_Size1-Regular.woff2",
  "vendor/fonts/KaTeX_Size2-Regular.woff2",
  "vendor/fonts/KaTeX_Size3-Regular.woff2",
  "vendor/fonts/KaTeX_Size4-Regular.woff2",
  "vendor/fonts/KaTeX_Typewriter-Regular.woff2",
];

const DATA_PREFIX = 'faradaya-data-';
const CHUNK_CACHE = 'faradaya-chunks';
const isData = (url) => url.pathname.includes('/data/');
const isChunk = (url) => url.pathname.includes('/data/b/') && url.searchParams.has('h');

// 一覧にある塊（名前 → ハッシュ）だけを残す
async function pruneChunks(index) {
  const chunks = index && index.bodies && index.bodies.chunks;
  if (!chunks) return;
  const c = await caches.open(CHUNK_CACHE);
  for (const req of await c.keys()) {
    const u = new URL(req.url);
    const key = decodeURIComponent(u.pathname.split('/').pop().replace(/\.json$/, ''));
    if (chunks[key] !== u.searchParams.get('h')) await c.delete(req);
  }
}
// 本文の塊：まずキャッシュ，無ければネットワーク（取れたら入れておく）
async function chunkFirst(req) {
  const c = await caches.open(CHUNK_CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await c.put(req, res.clone());
  return res;
}

// いまのデータ用キャッシュの名前（無ければ null）
async function currentDataCache() {
  const keys = await caches.keys();
  return keys.find((k) => k.startsWith(DATA_PREFIX)) || null;
}
// データの版が変わったら、新しい名前のキャッシュに切り替えて古いものを消す
async function useDataVersion(v) {
  const name = DATA_PREFIX + (v || 'legacy');
  const keys = await caches.keys();
  await Promise.all(keys.filter((k) => k.startsWith(DATA_PREFIX) && k !== name).map((k) => caches.delete(k)));
  return caches.open(name);
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    // HTTP キャッシュ（GitHub Pages は max-age=600）にある前の版のファイルを入れないように，必ずサーバーから取り直す
    await c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    // 問題の一覧だけは最初から入れておく（本文は開いた分野から順に入る）
    try {
      const res = await fetch('data/index.json', { cache: 'no-cache' });
      if (res.ok) {
        const v = (await res.clone().json()).dataVersion;
        await (await useDataVersion(v)).put('data/index.json', res);
      }
    } catch (err) { /* オフラインでのインストールは一覧なしで続ける */ }
    await self.skipWaiting();
  })());
});

// 消すのは FARADAYA の古いキャッシュだけ（保存領域は同じサイトに置いた別のアプリと共通）
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('faradaya-') && k !== VERSION && k !== CHUNK_CACHE && !k.startsWith(DATA_PREFIX)).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function fromNetwork(req, url) {
  // ページ本体（navigate）の Request には init を付けられない（付けると例外になり，いつもキャッシュの古い HTML を返していた）
  const res = await (req.mode === 'navigate' ? fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req, { cache: 'no-cache' }));
  if (!res.ok) return res;
  try { await keep(req, url, res.clone()); } catch (err) { /* キャッシュに入れられなくても，取れた新しい中身は返す */ }
  return res;
}
async function keep(req, url, copy) {
  if (!isData(url)) {
    await (await caches.open(VERSION)).put(req.mode === 'navigate' ? url.href : req, copy);
  } else if (url.pathname.endsWith('/data/index.json')) {
    const index = await copy.clone().json();
    (await useDataVersion(index.dataVersion)).put(req, copy);
    await pruneChunks(index).catch(() => {});
  } else {
    const name = await currentDataCache();
    await (await caches.open(name || DATA_PREFIX + 'legacy')).put(req, copy);
  }
}

// まずネットワーク、つながらなければキャッシュ（更新がすぐ反映されるように）
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (isChunk(url)) { e.respondWith(chunkFirst(e.request).catch(() => Response.error())); return; }
  e.respondWith(fromNetwork(e.request, url).catch(() => caches.match(e.request).then((r) => r || (isData(url) ? Response.error() : caches.match('./')))));
});
