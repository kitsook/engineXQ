import { getDb } from '@/storage/db';

export const ENGINE_ASSETS_CACHE_PREFIXES = [
  'enginexq-engine-assets-',
  'enginexq-pikafish-assets-',
] as const;

export const WASM_ENGINE_IDS = ['pikafish-wasm', 'fairy-stockfish-wasm'] as const;

const pendingForceReloadEngines = new Set<string>();

export function markEnginesForReload(engineIds: readonly string[] = WASM_ENGINE_IDS): void {
  for (const id of engineIds) {
    pendingForceReloadEngines.add(id);
  }
}

export function shouldForceReloadEngine(engineId: string): boolean {
  return pendingForceReloadEngines.has(engineId);
}

export function clearEngineForceReload(engineId: string): void {
  pendingForceReloadEngines.delete(engineId);
}

export interface EngineCacheStats {
  weightCount: number;
  weightBytes: number;
  assetEntryCount: number;
  assetBytes: number;
  totalBytes: number;
  hasCachedData: boolean;
}

export interface ClearEngineCacheResult {
  weightsCleared: number;
  assetCachesCleared: number;
}

export function isEngineAssetCacheName(name: string): boolean {
  return ENGINE_ASSETS_CACHE_PREFIXES.some((prefix) => name.startsWith(prefix));
}

export function formatCacheBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/**
 * Inspects cached WASM engine assets (Service Worker Cache Storage) and NNUE weights
 * (IndexedDB `weights` store) without touching `activeSession`, `savedGames`, or library caches.
 */
export async function getEngineCacheStats(): Promise<EngineCacheStats> {
  let weightCount = 0;
  let weightBytes = 0;
  let assetEntryCount = 0;
  let assetBytes = 0;

  try {
    const db = await getDb();
    if (db) {
      const tx = db.transaction('weights', 'readonly');
      let cursor = await tx.store.openCursor();
      while (cursor) {
        weightCount += 1;
        const size = cursor.value.size || cursor.value.data?.byteLength || 0;
        weightBytes += size;
        cursor = await cursor.continue();
      }
      await tx.done;
    }
  } catch {
    // Ignore storage read failures and report partial stats
  }

  if (typeof caches !== 'undefined') {
    try {
      const names = (await caches.keys()).filter(isEngineAssetCacheName);
      for (const name of names) {
        const cache = await caches.open(name);
        const requests = await cache.keys();
        assetEntryCount += requests.length;
        for (const req of requests) {
          const res = await cache.match(req);
          if (!res) continue;
          const headerLen = Number.parseInt(res.headers.get('content-length') ?? '', 10);
          if (Number.isFinite(headerLen) && headerLen > 0) {
            assetBytes += headerLen;
          } else if (typeof res.blob === 'function') {
            try {
              const blob = await res.clone().blob();
              assetBytes += blob.size;
            } catch {
              // Ignore opaque/unreadable response bodies
            }
          }
        }
      }
    } catch {
      // Ignore Cache Storage access failures (e.g., restricted context)
    }
  }

  const totalBytes = weightBytes + assetBytes;
  return {
    weightCount,
    weightBytes,
    assetEntryCount,
    assetBytes,
    totalBytes,
    hasCachedData: weightCount > 0 || assetEntryCount > 0,
  };
}

/**
 * Clears all cached NNUE weight files from IndexedDB `weights` without touching
 * `activeSession` or `savedGames`.
 */
export async function clearCachedWeights(): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const count = await db.count('weights');
  await db.clear('weights');
  return count;
}

/**
 * Deletes Service Worker runtime caches holding WASM engine JS/WASM/worker files
 * without touching Workbox app precache or Xiangqi Library caches.
 */
export async function clearCachedEngineAssets(): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  const names = (await caches.keys()).filter(isEngineAssetCacheName);
  const deleted = await Promise.all(names.map((name) => caches.delete(name)));
  return deleted.filter(Boolean).length;
}

/**
 * Clears both IndexedDB NNUE weights and Cache Storage WASM engine scripts/binaries.
 */
export async function clearEngineStorageCaches(): Promise<ClearEngineCacheResult> {
  const [weightsCleared, assetCachesCleared] = await Promise.all([
    clearCachedWeights(),
    clearCachedEngineAssets(),
  ]);
  return { weightsCleared, assetCachesCleared };
}
