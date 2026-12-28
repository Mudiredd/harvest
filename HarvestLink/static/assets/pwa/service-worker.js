const CACHE_NAME = "harvestlink-static-v3";
const STATIC_PREFIX = "/static/";
const PRECACHE_URLS = [
  "/static/css/design-tokens.css",
  "/static/css/farmer-pages.css",
  "/static/js/common.js",
  "/static/js/farmer-pages.js",
  "/static/js/farmer-cache.js",
  "/static/assets/pwa/icon-192.png",
  "/static/assets/pwa/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names
        .filter((name) => name.startsWith("harvestlink-static-") && name !== CACHE_NAME)
        .map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Never cache authenticated HTML, API responses, or any non-static request.
  if (request.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(STATIC_PREFIX)) {
    return;
  }
  if (request.headers.has("Authorization") || request.cache === "no-store") return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const isAdminAsset = url.pathname.startsWith("/static/procurement_center/");
    if (!isAdminAsset) {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type === "basic" && !response.headers.get("Cache-Control")?.includes("no-store")) {
        event.waitUntil(cache.put(request, response.clone()));
      }
      return response;
    }
    try {
      const response = await fetch(request);
      if (response.ok && response.type === "basic" && !response.headers.get("Cache-Control")?.includes("no-store")) {
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      const cached = await cache.match(request);
      if (cached) return cached;
      throw error;
    }
  })());
});
