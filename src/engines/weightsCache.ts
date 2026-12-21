import { getDb } from '@/storage/db';

export interface WeightDownloadProgress {
  loaded: number;
  total: number;
}

export interface LoadWeightOptions {
  /** Optional expected lowercase hex SHA-256 digest verified on download before caching. */
  expectedSha256?: string;
  /** When true, bypasses IndexedDB and fetches with `cache: 'reload'` to bypass browser HTTP cache. */
  bypassCache?: boolean;
}

export function isHtmlContentType(contentType: string | null): boolean {
  const ct = (contentType ?? '').toLowerCase();
  return ct.includes('text/html') || ct.includes('application/xhtml+xml');
}

export function hasWasmMagicHeader(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 4) return false;
  const bytes = new Uint8Array(buffer, 0, 4);
  return bytes[0] === 0x00 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d;
}

export function validateFetchedResponse(
  response: Response,
  url: string,
  kind: 'nnue' | 'wasm' | 'script',
): void {
  if (!response.ok || response.status !== 200) {
    throw new Error(`Failed to fetch ${kind} from ${url} (HTTP ${response.status})`);
  }
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (isHtmlContentType(contentType)) {
    throw new Error(`Invalid ${kind} content-type "${contentType}" from ${url}`);
  }
  if (
    kind === 'wasm' &&
    contentType &&
    (contentType.startsWith('text/') || contentType.includes('application/json'))
  ) {
    throw new Error(`Invalid wasm content-type "${contentType}" from ${url}`);
  }
}

export function validateFetchedByteLength(
  response: Response,
  actualBytes: number,
  url: string,
  label: string,
): void {
  if (actualBytes <= 0) {
    throw new Error(`Empty ${label} response from ${url}`);
  }
  // When Content-Encoding is set (e.g. gzip/br), Content-Length reflects the compressed wire
  // length rather than the decoded payload length, so only compare raw unencoded responses.
  const hasContentEncoding = Boolean(response.headers.get('content-encoding'));
  if (!hasContentEncoding) {
    const rawLen = response.headers.get('content-length');
    const expectedLen = rawLen ? Number.parseInt(rawLen, 10) : 0;
    if (Number.isFinite(expectedLen) && expectedLen > 0 && actualBytes !== expectedLen) {
      throw new Error(
        `Truncated ${label} download from ${url}: expected ${expectedLen} bytes, got ${actualBytes}`,
      );
    }
  }
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string | null> {
  if (typeof globalThis.crypto?.subtle?.digest !== 'function') {
    return null;
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export async function fetchValidatedWasmBinary(
  url: string,
  init?: RequestInit,
): Promise<ArrayBuffer> {
  const response = await fetch(url, init);
  validateFetchedResponse(response, url, 'wasm');
  const buffer = await response.arrayBuffer();
  validateFetchedByteLength(response, buffer.byteLength, url, 'WASM binary');
  if (!hasWasmMagicHeader(buffer)) {
    throw new Error(`Invalid WASM binary header from ${url}`);
  }
  return buffer;
}

export async function fetchValidatedScriptText(url: string, init?: RequestInit): Promise<string> {
  const response = await fetch(url, init);
  validateFetchedResponse(response, url, 'script');
  const buffer = await response.arrayBuffer();
  validateFetchedByteLength(response, buffer.byteLength, url, 'engine script');
  return new TextDecoder().decode(buffer);
}

/**
 * Loads an engine NNUE weight file from IndexedDB cache if present; otherwise downloads
 * it from `url` with streaming progress, validates content-type / content-length / optional
 * SHA-256, and persists it for instant offline reuse.
 */
export async function loadOrFetchWeightFile(
  id: string,
  url: string,
  onProgress?: (progress: WeightDownloadProgress) => void,
  options?: LoadWeightOptions,
): Promise<ArrayBuffer> {
  const db = await getDb();
  if (db && !options?.bypassCache) {
    const cached = await db.get('weights', id);
    if (cached) {
      const actualLen = cached.data?.byteLength ?? 0;
      const sizeValid = actualLen > 0 && (cached.size <= 0 || actualLen === cached.size);
      if (sizeValid) {
        onProgress?.({ loaded: actualLen, total: actualLen });
        return cached.data;
      }
      // Evict obviously corrupted/empty cached entry before re-fetching
      try {
        await db.delete('weights', id);
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  const response = await fetch(url, options?.bypassCache ? { cache: 'reload' } : undefined);
  validateFetchedResponse(response, url, 'nnue');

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

  validateFetchedByteLength(response, buffer.byteLength, url, 'NNUE weights');

  if (options?.expectedSha256) {
    const expected = options.expectedSha256.toLowerCase();
    const actual = await computeSha256Hex(buffer);
    if (actual && actual !== expected) {
      throw new Error(
        `NNUE checksum mismatch for ${id}: expected ${expected.slice(0, 12)}..., got ${actual.slice(0, 12)}...`,
      );
    }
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
