/* Lexicon service worker — caches the app shell for offline use.
   Bump CACHE version whenever app files change to force an update. */
const CACHE = "lexicon-v4";
const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.json",
  "./js/app.js",
  "./js/config.js",
  "./js/db.js",
  "./js/sync.js",
  "./js/api.js",
  "./js/entry.js",
  "./js/history.js",
  "./js/roots.js",
  "./js/srs.js",
  "./js/quiz.js",
  "./js/util.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Never cache API / Supabase calls — they must hit the network.
  if (url.hostname.endsWith("supabase.co") || url.hostname.endsWith("anthropic.com")) return;
  if (e.request.method !== "GET") return;

  // Cache-first for the app shell, with network fallback that refreshes the cache.
  e.respondWith(
    caches.match(e.request).then((cached) => {
      const network = fetch(e.request)
        .then((resp) => {
          if (resp && resp.status === 200 && url.origin === self.location.origin) {
            const copy = resp.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
          }
          return resp;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
