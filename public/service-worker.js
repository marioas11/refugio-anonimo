const CACHE_NAME = "refugio-anonimo-v1";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/css/styles.css",
  "/js/app.js",
  "/manifest.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      )
    )
  );
});

// Estrategia: solo para recursos estáticos.
// Las peticiones de Socket.io (ws, polling) NO pasan por aquí normalmente.
self.addEventListener("fetch", (event) => {
  const req = event.request;

  // No cachear peticiones dinámicas (por ejemplo, websockets o /socket.io)
  if (req.url.includes("/socket.io")) {
    return; // dejar que vayan directamente a la red
  }

  if (req.method !== "GET") return;

  event.respondWith(
    caches.match(req).then((cached) => {
      return cached || fetch(req);
    })
  );
});
