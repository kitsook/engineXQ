import { cleanupOutdatedCaches, PrecacheController, type PrecacheEntry } from 'workbox-precaching';

interface SwExtendableEvent extends Event {
  waitUntil(f: Promise<unknown>): void;
}

interface SwFetchEvent extends SwExtendableEvent {
  readonly request: Request;
  respondWith(r: Response | Promise<Response>): void;
}

interface SwGlobalScope {
  readonly __WB_MANIFEST: Array<PrecacheEntry | string>;
  readonly location: Location;
  readonly clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (ev: SwExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (ev: SwFetchEvent) => void): void;
}

declare const self: SwGlobalScope;

const ENGINE_ASSETS_CACHE = 'enginexq-engine-assets-v1';
const LIBRARY_CACHE = 'enginexq-library-v3';
const precache = new PrecacheController();
precache.addToCacheList(self.__WB_MANIFEST);

function withCoiHeaders(response: Response): Response {
  // Never alter opaque responses (status 0)
  if (response.status === 0) return response;

  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Embedder-Policy', 'credentialless');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');

  // Null-body statuses (204, 205, 304) must not receive a ReadableStream body
  const hasNullBody =
    response.status === 204 || response.status === 205 || response.status === 304;

  return new Response(hasNullBody ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

self.addEventListener('install', (event) => {
  void self.skipWaiting();
  event.waitUntil(precache.install(event));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      cleanupOutdatedCaches();
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter(
            (name) =>
              (name.startsWith('enginexq-library-') && name !== LIBRARY_CACHE) ||
              name.startsWith('enginexq-pikafish-assets-') ||
              (name.startsWith('enginexq-engine-assets-') && name !== ENGINE_ASSETS_CACHE),
          )
          .map((name) => caches.delete(name)),
      );
      await precache.activate(event);
      await self.clients.claim();
    })(),
  );
});

async function isValidEngineAssetResponse(url: URL, response: Response): Promise<boolean> {
  if (response.status !== 200) return false;

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
    return false;
  }

  const isWasm = url.pathname.endsWith('.wasm');
  if (
    isWasm &&
    contentType &&
    (contentType.startsWith('text/') || contentType.includes('application/json'))
  ) {
    return false;
  }

  try {
    const buf = await response.clone().arrayBuffer();
    if (buf.byteLength === 0) return false;

    const hasContentEncoding = Boolean(response.headers.get('content-encoding'));
    if (!hasContentEncoding) {
      const rawLen = response.headers.get('content-length');
      const expectedLen = rawLen ? Number.parseInt(rawLen, 10) : 0;
      if (Number.isFinite(expectedLen) && expectedLen > 0 && buf.byteLength !== expectedLen) {
        return false;
      }
    }

    if (isWasm) {
      if (buf.byteLength < 4) return false;
      const magic = new Uint8Array(buf, 0, 4);
      if (magic[0] !== 0x00 || magic[1] !== 0x61 || magic[2] !== 0x73 || magic[3] !== 0x6d) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

async function handleSameOriginGet(request: Request): Promise<Response> {
  const url = new URL(request.url);

  // 1. Workbox precache match (app shell, JS/CSS bundles, icons, workers)
  const precached = await precache.matchPrecache(request);
  if (precached) {
    return withCoiHeaders(precached);
  }

  // 2. Runtime CacheFirst for lazy-loaded WASM engine JS/WASM assets
  //    (NNUE weights are cached separately in IndexedDB)
  if (url.pathname.includes('/engines/') && !url.pathname.endsWith('.nnue')) {
    const cache = await caches.open(ENGINE_ASSETS_CACHE);
    const bypassCache = request.cache === 'reload' || request.cache === 'no-cache';
    if (!bypassCache) {
      const cached = await cache.match(request);
      if (cached) {
        return withCoiHeaders(cached);
      }
    }
    const netRes = await fetch(
      bypassCache ? new Request(request, { cache: 'reload' }) : request,
    );
    if (await isValidEngineAssetResponse(url, netRes)) {
      await cache.put(request, netRes.clone());
    }
    return withCoiHeaders(netRes);
  }

  // 2b. Runtime caching for built-in Library JSON packs (lazy-loaded & offline-capable)
  if (url.pathname.includes('/library/') && url.pathname.endsWith('.json')) {
    const cache = await caches.open(LIBRARY_CACHE);
    const isCatalog = url.pathname.endsWith('/catalog.json');
    if (isCatalog) {
      try {
        const netRes = await fetch(request);
        if (netRes.ok) {
          await cache.put(request, netRes.clone());
        }
        return withCoiHeaders(netRes);
      } catch (err) {
        const cached = await cache.match(request);
        if (cached) {
          return withCoiHeaders(cached);
        }
        throw err;
      }
    }

    const cached = await cache.match(request);
    if (cached) {
      return withCoiHeaders(cached);
    }
    const netRes = await fetch(request);
    if (netRes.ok) {
      await cache.put(request, netRes.clone());
    }
    return withCoiHeaders(netRes);
  }

  // 3. Network fetch with COOP/COEP headers + offline navigation fallback
  try {
    const netRes = await fetch(request);
    return withCoiHeaders(netRes);
  } catch (err) {
    if (request.mode === 'navigate') {
      const fallback = await precache.matchPrecache('index.html');
      if (fallback) {
        return withCoiHeaders(fallback);
      }
    }
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(handleSameOriginGet(request));
});
