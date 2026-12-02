const CACHE_NAME = "carewell-pwa-v27";
const APP_SHELL = [
  "/",
  "/index.html",
  "/login.html",
  "/tv.html",
  "/review.html",
  "/styles.css",
  "/js/core.js",
  "/js/tailwind-config.js",
  "/js/vendor/lucide.min.js",
  "/data.js",
  "/api.js",
  "/automations.js",
  "/file-store.js",
  "/app.js",
  "/auth.js",
  "/security.js",
  "/system.js",
  "/smooth-scroll.js",
  "/pwa.js",
  "/manifest.webmanifest",
  "/assets/aroclin-logo.png",
  "/assets/aroclin-logo-dark.png",
  "/assets/aroclin-mark.png",
  "/icon-192.png",
  "/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => Promise.resolve())
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const reqUrl = new URL(request.url);
  if (reqUrl.origin !== self.location.origin) return;

  const privatePortalPaths = new Set([
    "/patient", "/patient.html", "/patient.js",
    "/doctor", "/doctor.html", "/doctor.js",
    "/receptionist", "/receptionist.html", "/receptionist.js",
    "/admin", "/admin.html", "/admin.js"
  ]);
  if (privatePortalPaths.has(reqUrl.pathname)) {
    event.respondWith(
      fetch(request, { cache: "no-store" }).catch(
        () => new Response("Sign in is required while online to access this portal.", { status: 503 })
      )
    );
    return;
  }

  // Network-only for live API calls with graceful offline JSON fallback
  if (reqUrl.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            JSON.stringify({ error: "Offline mode active. Showing local data where available." }),
            { status: 503, headers: { "Content-Type": "application/json" } }
          )
      )
    );
    return;
  }

  // Network-first for HTML navigations so latest UI loads online and works offline
  if (request.mode === "navigate" || request.headers.get("accept")?.includes("text/html")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          return response;
        })
        .catch(() => caches.match(request, { ignoreSearch: true }).then((cached) => cached || caches.match("/index.html")))
    );
    return;
  }

  // Stale-while-revalidate for static CSS/JS/assets (ignoreSearch matches ?v=... URLs cleanly offline)
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
