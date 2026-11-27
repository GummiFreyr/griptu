const VERSION = "v4";
const CACHE = "griptu-" + VERSION;

const SHELL = [
  "./",
  "./index.html",
  "./style.css?v=4",
  "./app.js?v=4",
  "./manifest.webmanifest",
  "./favicon.svg",
  "./apple-touch-icon.png",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-192-maskable.png",
  "./icon-512-maskable.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(SHELL.map((url) => cache.add(url)));
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
    self.clients.claim();
  })());
});

function stableKey(request) {
  const url = new URL(request.url);
  if (url.pathname.endsWith("/deals.json") || url.pathname.endsWith("deals.json")) {
    return new Request(url.origin + url.pathname, { method: "GET" });
  }
  return request;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const key = stableKey(request);
  try {
    const res = await fetch(request, { cache: "no-store" });
    if (res && res.ok) {
      cache.put(key, res.clone());
    }
    return res;
  } catch (err) {
    const cached = (await cache.match(key)) || (await cache.match(request));
    if (cached) return cached;
    if (request.mode === "navigate") {
      return (await cache.match("./index.html")) || (await cache.match("./"));
    }
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(networkFirst(event.request));
});
