/* Offline support. With a connection the newest files are used; without one
   (or with a very weak signal) the copy saved on the phone opens instead.
   This never touches her workout data. */
const CACHE = "creamlift-shell-v3"; // unique to this app
const FILES = ["./", "index.html", "styles.css", "app.js", "calendar.js", "progress.js", "manifest.webmanifest", "apple-touch-icon.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  // Remove only this app's own older caches.
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys
      .filter((k) => k.startsWith("creamlift-") && k !== CACHE)
      .map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request.url, { cache: "no-cache", signal: AbortSignal.timeout(3000) });
      // A Wi-Fi sign-in page or an error page must not replace the saved copy.
      if (!response.ok || response.redirected) throw new Error("bad response");
      await cache.put(request.url, response.clone());
      return response;
    } catch (error) {
      const saved = await cache.match(request.url, { ignoreSearch: true });
      return saved || fetch(request);
    }
  })());
});
