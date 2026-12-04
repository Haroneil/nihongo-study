const APP_VERSION = "v3.1.0";
const CACHE_CORE = "nihongo-core-" + APP_VERSION;
const CACHE_DATA = "nihongo-data-" + APP_VERSION;
const CACHE_PACKS = "nihongo-packs-v1";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon.svg",
  "./js/app.js"
];

const DATA_ASSETS = [
  "./data/manifest.json",
  "./data/categories.json",
  "./data/kanji.json",
  "./data/kanjivg.json",
  "./data/kanjivg-LICENSE.txt",
  "./data/verbs.json",
  "./data/grammar_deep.json",
  "./data/vocab_n5.json",
  "./data/vocab_n4.json",
  "./data/vocab_n3.json",
  "./data/vocab_n2.json",
  "./data/vocab_n1.json",
  "./data/grammar_n5.json",
  "./data/grammar_n4.json",
  "./data/grammar_n3.json",
  "./data/grammar_n2.json",
  "./data/grammar_n1.json",
  "./data/exercises_n5.json",
  "./data/exercises_n4.json",
  "./data/exercises_n3.json",
  "./data/exercises_n2.json",
  "./data/exercises_n1.json",
  "./data/license-lexicon-attribution.txt",
  "./data/license-lexical-lessons.txt"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    Promise.all([
      caches.open(CACHE_CORE).then((cache) =>
        Promise.all(CORE_ASSETS.map((url) => cache.add(url).catch(() => {})))
      ),
      caches.open(CACHE_DATA).then((cache) =>
        Promise.all(DATA_ASSETS.map((url) => cache.add(url).catch(() => {})))
      )
    ])
  );
});

self.addEventListener("activate", (e) => {
  const keep = new Set([CACHE_CORE, CACHE_DATA, CACHE_PACKS]);
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function matchAny(req) {
  return caches.match(req).then((hit) => hit || caches.match(req, { ignoreSearch: true }));
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const path = url.pathname;
  const isData = path.includes("/data/");
  const isPack = path.includes("/speech/") || path.includes("/topics/");

  if (isPack) {
    // Cache-first for large optional packs (speech & topic books, including reader.html?topic=...)
    e.respondWith(
      matchAny(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            const key = path.endsWith("/reader.html") ? new URL("./topics/reader.html", self.registration.scope).href : req;
            caches.open(CACHE_PACKS).then((c) => c.put(key, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  if (isData) {
    // Stale-while-revalidate for data/*.json
    e.respondWith(
      caches.open(CACHE_DATA).then((cache) =>
        cache.match(req, { ignoreSearch: true }).then((cached) => {
          const fetched = fetch(req)
            .then((res) => {
              if (res && res.ok) cache.put(req, res.clone());
              return res;
            })
            .catch(() => cached);
          return cached || fetched;
        })
      )
    );
    return;
  }

  // Core app shell: network-first so updates arrive cleanly, fallback to cache offline
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_CORE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => matchAny(req).then((cached) => cached || caches.match("./index.html")))
  );
});
