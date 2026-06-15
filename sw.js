// Service worker — app-shell caching so the game is fully playable offline.
//
// The CACHE version and ASSETS list between the GEN markers below are written by
// `node tools/gen-sw.mjs` (scans art/ + icons/ + the shell), so you do NOT hand-
// maintain them: drop art in art/, run gen-sw, redeploy. Everything outside the
// markers is the (stable) caching strategy.

/* GEN:START — do not edit by hand; run `node tools/gen-sw.mjs` */
const CACHE = "embers-42ee1d596f";
const ASSETS = [
  "./",
  "./index.html",
  "./engine.js",
  "./game.js",
  "./manifest.webmanifest",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/maskable-512.png",
];
/* GEN:END */

self.addEventListener("install", (event) => {
  event.waitUntil(
    // `cache: "reload"` bypasses the browser HTTP cache so a new SW stores the
    // freshly-deployed files, not stale copies.
    caches
      .open(CACHE)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The app shell (page + compiled JS) is the *code* and changes every deploy, so
// it is network-first: online, the newest code always wins; the cache is only
// the offline fallback. Everything else (art, icons) is large and slow-changing,
// so it stays cache-first — that is what makes the game playable offline at all.
function isShell(url) {
  const p = url.pathname;
  return (
    p === "/" ||
    p.endsWith("/") ||
    p.endsWith("/index.html") ||
    p.endsWith("/engine.js") ||
    p.endsWith("/game.js")
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  if (isShell(url)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("./index.html"))),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match("./index.html"));
    }),
  );
});
