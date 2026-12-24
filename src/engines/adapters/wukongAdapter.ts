import type {
  EngineDescriptor,
  EngineInfo,
  EngineInitProgress,
  EngineOptions,
  SearchRequest,
  SearchResult,
  XiangqiEngine,
} from '../types';
import { WukongSearchEngine } from '../wukong/searchEngine';

export const WUKONG_DESCRIPTOR: EngineDescriptor = {
  id: 'wukong-js',
  name: 'Wukong JS',
  author: 'engineXQ / Wukong-inspired',
  license: 'MIT',
  transport: 'worker-js',
  protocol: 'uci',
  descriptionKey: 'engines.wukongDesc',
  strengthTier: 1,
  capabilities: {
    multiPV: true,
    skillLevel: false,
    eloLimit: false,
    threads: false,
    hash: false,
    nodesLimit: false,
    noiseCp: true,
    maxDepth: 10,
  },
};

type WorkerReply =
  | { id: number; type: 'ok' }
  | { id: number; type: 'info'; info: EngineInfo }
  | { id: number; type: 'result'; result: SearchResult }
  | { id: number; type: 'error'; message: string };

export class WukongEngineAdapter implements XiangqiEngine {
  readonly descriptor = WUKONG_DESCRIPTOR;

  private worker: Worker | null = null;
  private directFallback: WukongSearchEngine | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private nextReqId = 1;
  private options: EngineOptions = {};
  private pending = new Map<
    number,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
      onInfo?: (info: EngineInfo) => void;
    }
  >();

  async init(onProgress?: (progress: EngineInitProgress) => void): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) {
      await this.initPromise;
      return;
    }

    const promise = (async () => {
      onProgress?.({ stage: 'initializing' });

      if (typeof Worker !== 'undefined') {
        const worker = new Worker(new URL('../workers/wukong.worker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = (event: MessageEvent<WorkerReply>) => {
          const msg = event.data;
          const entry = this.pending.get(msg.id);
          if (!entry) return;
          if (msg.type === 'info') {
            entry.onInfo?.(msg.info);
          } else if (msg.type === 'ok') {
            this.pending.delete(msg.id);
            entry.resolve(undefined);
          } else if (msg.type === 'result') {
            this.pending.delete(msg.id);
            entry.resolve(msg.result);
          } else if (msg.type === 'error') {
            this.pending.delete(msg.id);
            entry.reject(new Error(msg.message));
          }
        };
        worker.onerror = (err) => {
          const error = new Error(err.message || 'Wukong worker error');
          for (const entry of this.pending.values()) {
            entry.reject(error);
          }
          this.pending.clear();
        };
        this.worker = worker;
        await this.sendRequest({ type: 'init' });
      } else {
        // Non-browser environment (e.g., Node unit tests)
        this.directFallback = new WukongSearchEngine();
      }

      this.initialized = true;
      onProgress?.({ stage: 'ready' });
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
  ): Promise<T> {
    if (!this.worker) {
      return Promise.reject(new Error('Wukong worker not initialized'));
    }
    const id = this.nextReqId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
        onInfo,
      });
      this.worker!.postMessage({ id, ...payload });
    });
  }

  async setOptions(options: EngineOptions): Promise<void> {
    this.options = { ...this.options, ...options };
  }

  async newGame(): Promise<void> {
    if (!this.initialized) await this.init();
    if (this.worker) {
      await this.sendRequest({ type: 'newGame' });
    } else {
      this.directFallback?.clearHash();
    }
  }

  async search(
    request: SearchRequest,
    onInfo?: (info: EngineInfo) => void,
  ): Promise<SearchResult> {
    if (!this.initialized) await this.init();
    const merged: SearchRequest = {
      ...request,
      multiPV: request.multiPV ?? this.options.multiPV ?? 1,
      skillLevel: request.skillLevel ?? this.options.skillLevel,
      noiseCp: request.noiseCp ?? this.options.noiseCp,
    };

    if (this.worker) {
      return this.sendRequest<SearchResult>({ type: 'search', request: merged }, onInfo);
    }
    return this.directFallback!.search(merged, onInfo);
  }

  async stop(): Promise<void> {
    if (this.worker) {
      const id = this.nextReqId++;
      this.worker.postMessage({ id, type: 'stop' });
    } else {
      this.directFallback?.requestStop();
    }
  }

  async dispose(): Promise<void> {
    this.initPromise = null;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const entry of this.pending.values()) {
      entry.reject(new Error('Engine disposed'));
    }
    this.pending.clear();
    this.directFallback = null;
    this.initialized = false;
  }
}
