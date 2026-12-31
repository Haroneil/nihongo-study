const APP_VERSION = "v3.15.0";
const CACHE_CORE = "nihongo-core-" + APP_VERSION;
const CACHE_DATA = "nihongo-data-" + APP_VERSION;
const CACHE_PACKS = "nihongo-packs-v1";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon.svg",
  "./js/app.js",
  "./js/eink.js",
  "./js/pitch-accent.js",
  "./pitch-accent.html",
  "./dialogue.html"
];

const DATA_ASSETS = [
  "./data/manifest.json",
  "./data/categories.json",
  "./data/kanji.json",
  "./data/kanjivg.json",
  "./data/kanjivg-LICENSE.txt",
  "./data/verbs.json",
  "./data/verb-examples.json",
  "./data/kana-words.json",
  "./data/pitch.json",
  "./data/license-pitch-accent.txt",
  "./data/grammar_deep.json",
  "./data/reading.json",
  "./data/practice.json",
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
  "./data/jlpt-mock/n1-01.json",
  "./data/jlpt-mock/n5-01.json",
  "./data/jlpt-mock/n4-01.json",
  "./data/jlpt-mock/n3-01.json",
  "./data/jlpt-mock/n2-01.json",
  "./data/license-lexicon-attribution.txt",
  "./data/license-lexical-lessons.txt"
];

self.addEventListener("install", (e) => {
  self.skipWaiting();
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
  const isPack = path.includes("/speech/") || path.includes("/topics/") || path.includes("/audio/");

  if (isPack) {
    // Kana voice packs (audio/*.json) get revised in place: network-first so
    // fixes reach users immediately, cached copy only as offline fallback.
    // (v3.2.8 lesson: cache-first in the static packs cache hid the fix.)
    if (path.includes("/audio/")) {
      e.respondWith(
        fetch(req, { cache: "no-cache" })
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_PACKS).then((c) => c.put(req, copy));
            }
            return res;
          })
          .catch(() => matchAny(req))
      );
      return;
    }
    // Speech audio rarely changes: keep pure cache-first so playback never re-downloads.
    if (path.includes("/speech/")) {
      e.respondWith(
        matchAny(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_PACKS).then((c) => c.put(req, copy));
            }
            return res;
          });
        })
      );
      return;
    }
    // Topic books, catalog and reader shell: stale-while-revalidate, so that
    // reader/topic updates reach installed users on their next visit instead
    // of being stuck behind the pack cache forever (the old code returned the
    // cached copy and never re-fetched, so even a hard reload showed stale files).
    e.respondWith(
      caches.open(CACHE_PACKS).then((cache) =>
        matchAny(req).then((cached) => {
          const key = path.endsWith("/reader.html") ? new URL("./topics/reader.html", self.registration.scope).href : req;
          const isIndex = /\/(catalog|files|installed)\.json$/.test(path);
          const fetched = fetch(req, isIndex ? { cache: "no-cache" } : undefined)
            .then((res) => {
              if (res && res.ok) cache.put(key, res.clone()).catch(() => {});
              return res;
            })
            .catch(() => cached);
          return cached || fetched;
        })
      )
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
