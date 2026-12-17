import { getDb } from '@/storage/db';

export interface WeightDownloadProgress {
  loaded: number;
  total: number;
}

/**
 * Loads an engine NNUE weight file from IndexedDB cache if present; otherwise downloads
 * it from `url` with streaming progress and persists it for instant offline reuse.
 */
export async function loadOrFetchWeightFile(
  id: string,
  url: string,
  onProgress?: (progress: WeightDownloadProgress) => void,
): Promise<ArrayBuffer> {
  const db = await getDb();
  if (db) {
    const cached = await db.get('weights', id);
    if (cached && cached.data.byteLength > 0) {
      onProgress?.({ loaded: cached.size, total: cached.size });
      return cached.data;
    }
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch NNUE weights from ${url} (HTTP ${response.status})`);
  }

  const totalHeader = Number.parseInt(response.headers.get('content-length') ?? '0', 10) || 0;
  let buffer: ArrayBuffer;

  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        onProgress?.({ loaded, total: totalHeader || loaded });
      }
    }

    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    buffer = merged.buffer;
  } else {
    buffer = await response.arrayBuffer();
    onProgress?.({ loaded: buffer.byteLength, total: buffer.byteLength });
  }

  if (db) {
    try {
      await db.put('weights', {
        id,
        data: buffer,
        size: buffer.byteLength,
        updatedAt: Date.now(),
      });
    } catch {
      // Ignore storage quota errors — engine can still use the in-memory buffer
    }
  }

  return buffer;
}

export async function hasCachedWeight(id: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const record = await db.get('weights', id);
  return Boolean(record && record.data.byteLength > 0);
}
