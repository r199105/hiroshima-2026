const CACHE_NAME = "travel-hub-v19";
const WEATHER_CACHE = "travel-hub-weather-v1";
const IMG_CACHE = "travel-hub-img-v1";

const APP_SHELL = [
  "./",
  "./index.html",
  "./style.css?v=19",
  "./supabase-config.js?v=19",
  "./hiroshima-seed.js?v=19",
  "./db.js?v=19",
  "./app.js?v=19",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const keep = new Set([CACHE_NAME, WEATHER_CACHE, IMG_CACHE]);
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((k) => (keep.has(k) ? null : caches.delete(k)))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Never cache version.json so PWA always detects fresh GitHub deployments immediately
  if (url.pathname.endsWith("/version.json")) {
    event.respondWith(fetch(new Request(req, { cache: "no-store" })));
    return;
  }

  // Never cache Supabase API / Auth / Realtime endpoints
  if (url.hostname.endsWith(".supabase.co") || url.hostname.endsWith(".supabase.in")) {
    if (url.pathname.includes("/storage/v1/object/public/")) {
      event.respondWith(
        caches.open(IMG_CACHE).then((cache) =>
          cache.match(req).then((cached) => {
            const net = fetch(req).then((res) => {
              if (res && res.ok) cache.put(req, res.clone());
              return res;
            }).catch(() => cached);
            return cached || net;
          })
        )
      );
    }
    return;
  }

  // Open-Meteo Weather API: network-first with offline cache fallback
  if (url.hostname.includes("api.open-meteo.com")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(WEATHER_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Supabase JS CDN: cache-first after first fetch so app loads offline
  if (url.hostname.includes("cdn.jsdelivr.net")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) =>
          cached || fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          })
        )
      )
    );
    return;
  }

  // Same-origin App Shell: bypass iOS HTTP disk cache (no-cache), fallback to SW cache offline
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(new Request(req, { cache: "no-cache" }))
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("./index.html")))
    );
    return;
  }

  // Scenic images: stale-while-revalidate
  if (req.destination === "image") {
    event.respondWith(
      caches.open(IMG_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          const net = fetch(req).then((res) => {
            if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
            return res;
          }).catch(() => cached);
          return cached || net;
        })
      )
    );
  }
});
