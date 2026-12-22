import { clearEngineForceReload, shouldForceReloadEngine } from '../engineCache';
import {
  EngineAssetsMissingError,
  type EngineDescriptor,
  type EngineInfo,
  type EngineInitProgress,
  type EngineOptions,
  type SearchRequest,
  type SearchResult,
  type XiangqiEngine,
} from '../types';

export const FAIRY_STOCKFISH_DEFAULT_NNUE = 'xiangqi-c07e94a5c7cb.nnue';
export const FAIRY_STOCKFISH_DEFAULT_NNUE_SHA256 =
  'c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11';

function resolveDefaultFairyStockfishNnueSha256(): string {
  const buildHash =
    typeof __ENGINE_NNUE_SHA256__ !== 'undefined' ? __ENGINE_NNUE_SHA256__.fairyStockfish : null;
  return buildHash || FAIRY_STOCKFISH_DEFAULT_NNUE_SHA256;
}

export const FAIRY_STOCKFISH_WASM_DESCRIPTOR: EngineDescriptor = {
  id: 'fairy-stockfish-wasm',
  name: 'Fairy-Stockfish (WASM)',
  author: 'Fabian Fichter & Fairy-Stockfish Developers',
  license: 'GPL-3.0',
  transport: 'worker-wasm',
  protocol: 'uci',
  descriptionKey: 'engines.fairyStockfishWasmDesc',
  strengthTier: 2,
  capabilities: {
    multiPV: true,
    skillLevel: true,
    eloLimit: false,
    threads: true,
    hash: true,
    nodesLimit: true,
    noiseCp: false,
    maxDepth: 30,
  },
};

type WorkerOutMessage =
  | { id: number; type: 'progress'; progress: EngineInitProgress }
  | { id: number; type: 'ok' }
  | { id: number; type: 'info'; info: EngineInfo }
  | { id: number; type: 'result'; result: SearchResult }
  | { id: number; type: 'error'; code?: string; message: string };

export interface FairyStockfishAdapterConfig {
  baseUrl?: string;
  nnueUrl?: string;
  expectedNnueSha256?: string;
}

export class FairyStockfishWasmAdapter implements XiangqiEngine {
  readonly descriptor = FAIRY_STOCKFISH_WASM_DESCRIPTOR;

  private readonly baseUrl: string;
  private readonly nnueUrl: string;
  private readonly expectedNnueSha256?: string;
  private worker: Worker | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private nextReqId = 1;
  private pending = new Map<
    number,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
      onInfo?: (info: EngineInfo) => void;
      onProgress?: (progress: EngineInitProgress) => void;
    }
  >();

  constructor(config: FairyStockfishAdapterConfig = {}) {
    const base =
      typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
        ? import.meta.env.BASE_URL.replace(/\/$/, '')
        : '';
    this.baseUrl = config.baseUrl ?? `${base}/engines/fairy-stockfish`;
    this.nnueUrl = config.nnueUrl ?? `${this.baseUrl}/${FAIRY_STOCKFISH_DEFAULT_NNUE}`;
    this.expectedNnueSha256 =
      config.expectedNnueSha256 ??
      (config.nnueUrl ? undefined : resolveDefaultFairyStockfishNnueSha256());
  }

  async init(onProgress?: (progress: EngineInitProgress) => void): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) {
      await this.initPromise;
      return;
    }

    if (typeof Worker === 'undefined') {
      throw new EngineAssetsMissingError(
        'Web Workers are unavailable in this environment',
        this.descriptor.id,
      );
    }

    const promise = (async () => {
      const worker = new Worker(
        new URL('../workers/fairyStockfish.worker.ts', import.meta.url),
        { type: 'module' },
      );

      worker.onmessage = (event: MessageEvent<WorkerOutMessage>) => {
        const msg = event.data;
        const entry = this.pending.get(msg.id);
        if (!entry) return;

        if (msg.type === 'progress') {
          entry.onProgress?.(msg.progress);
        } else if (msg.type === 'info') {
          entry.onInfo?.(msg.info);
        } else if (msg.type === 'ok') {
          this.pending.delete(msg.id);
          entry.resolve(undefined);
        } else if (msg.type === 'result') {
          this.pending.delete(msg.id);
          entry.resolve(msg.result);
        } else if (msg.type === 'error') {
          this.pending.delete(msg.id);
          const err =
            msg.code === 'ASSETS_MISSING'
              ? new EngineAssetsMissingError(msg.message, this.descriptor.id)
              : new Error(msg.message);
          entry.reject(err);
        }
      };

      worker.onerror = (err) => {
        const error = new Error(err.message || 'Fairy-Stockfish WASM worker error');
        for (const entry of this.pending.values()) {
          entry.reject(error);
        }
        this.pending.clear();
      };

      this.worker = worker;
      try {
        const forceReload = shouldForceReloadEngine(this.descriptor.id);
        await this.sendRequest(
          {
            type: 'init',
            baseUrl: this.baseUrl,
            nnueUrl: this.nnueUrl,
            expectedNnueSha256: this.expectedNnueSha256,
            forceReload,
          },
          undefined,
          onProgress,
        );
        clearEngineForceReload(this.descriptor.id);
        this.initialized = true;
      } catch (err) {
        await this.dispose();
        throw err;
      }
    })().finally(() => {
      if (this.initPromise === promise) {
        this.initPromise = null;
      }
    });

    this.initPromise = promise;
    await promise;
  }

  private sendRequest<T>(
    payload: Record<string, unknown>,
    onInfo?: (info: EngineInfo) => void,
    onProgress?: (progress: EngineInitProgress) => void,
  ): Promise<T> {
    if (!this.worker) {
      return Promise.reject(new Error('Fairy-Stockfish WASM worker not initialized'));
    }
    const id = this.nextReqId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
        onInfo,
        onProgress,
      });
      this.worker!.postMessage({ id, ...payload });
    });
  }

  async setOptions(options: EngineOptions): Promise<void> {
    if (!this.initialized) await this.init();
    await this.sendRequest({ type: 'setOptions', options });
  }

  async newGame(): Promise<void> {
    if (!this.initialized) await this.init();
    await this.sendRequest({ type: 'newGame' });
  }

  async search(
    request: SearchRequest,
    onInfo?: (info: EngineInfo) => void,
  ): Promise<SearchResult> {
    if (!this.initialized) await this.init();
    return this.sendRequest<SearchResult>({ type: 'search', request }, onInfo);
  }

  async stop(): Promise<void> {
    if (this.worker && this.initialized) {
      const id = this.nextReqId++;
      this.worker.postMessage({ id, type: 'stop' });
    }
  }

  async dispose(): Promise<void> {
    this.initPromise = null;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const entry of this.pending.values()) {
      entry.reject(new Error('Fairy-Stockfish engine disposed'));
    }
    this.pending.clear();
    this.initialized = false;
  }
}
