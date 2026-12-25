const SHELL_CACHE = "pokedex-tcg-shell-v6";
const IMAGE_CACHE = "pokedex-tcg-images-v1";
const MAX_CACHED_IMAGES = 1600;

const SHELL_ASSETS = ["./", "./index.html", "./favicon.svg", "./manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== IMAGE_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isNeverCacheHost(hostname) {
  return (
    hostname.includes("script.google.com") ||
    hostname.includes("script.googleusercontent.com") ||
    hostname.includes("api.tcgdex.net") ||
    hostname.includes("generativelanguage.googleapis.com")
  );
}

function isImageAssetRequest(url, request) {
  if (
    url.hostname === "raw.githubusercontent.com" ||
    url.hostname === "assets.tcgdex.net" ||
    url.hostname === "assets.pokemon.com" ||
    url.hostname === "fonts.gstatic.com"
  ) {
    return true;
  }
  return request.destination === "image";
}

async function trimImageCache() {
  try {
    const cache = await caches.open(IMAGE_CACHE);
    const keys = await cache.keys();
    if (keys.length > MAX_CACHED_IMAGES) {
      const excess = keys.length - MAX_CACHED_IMAGES;
      for (let i = 0; i < excess; i++) {
        await cache.delete(keys[i]);
      }
    }
  } catch {
    // ignore quota trimming errors
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Sincronização Google Drive e consultas dinâmicas da TCGdex sempre vão direto à rede
  if (isNeverCacheHost(url.hostname)) return;

  // Binários e modelos OCR pesados usam cache próprio / carregamento direto
  if (url.pathname.includes("/ocr/")) return;

  // Imagens de Pokémon, cartas TCGdex e fontes: Cache-first com salvamento em segundo plano
  if (isImageAssetRequest(url, request)) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response && (response.ok || response.type === "opaque")) {
            cache.put(request, response.clone()).then(() => trimImageCache());
          }
          return response;
        } catch {
          return cached || Response.error();
        }
      }),
    );
    return;
  }

  // Navegação HTML: Network-first para receber atualizações imediatamente, com fallback offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put("./index.html", copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          return (await cache.match("./index.html")) || (await cache.match("./"));
        }),
    );
    return;
  }

  // Assets estáticos do próprio site (JS/CSS): Stale-While-Revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkPromise;
      }),
    );
  }
});
