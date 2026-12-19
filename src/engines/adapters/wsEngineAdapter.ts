import type {
  BridgeClientMessage,
  BridgeServerMessage,
  RemoteEngineDescriptor,
} from '../../../server/src/protocol';
import { engineRegistry } from '../registry';
import type {
  EngineDescriptor,
  EngineInfo,
  EngineInitProgress,
  EngineOptions,
  SearchRequest,
  SearchResult,
  XiangqiEngine,
} from '../types';

export type WebSocketConstructorLike = new (url: string) => WebSocketLike;

export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  send(data: string): void;
  close(): void;
}

const WS_OPEN = 1;

interface PendingReq {
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
  onInfo?: (info: EngineInfo) => void;
}

/**
 * Manages a WebSocket connection to an optional local/remote EngineXQ Native Bridge,
 * discovering configured UCI/UCCI engines and registering them into `engineRegistry`.
 */
export class NativeBridgeClient {
  private ws: WebSocketLike | null = null;
  private url: string | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingReq>();
  private registeredIds: string[] = [];
  private statusListeners = new Set<(connected: boolean, url: string | null) => void>();

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WS_OPEN;
  }

  getUrl(): string | null {
    return this.url;
  }

  getRegisteredEngineIds(): string[] {
    return [...this.registeredIds];
  }

  subscribeStatus(listener: (connected: boolean, url: string | null) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  private emitStatus(): void {
    const connected = this.isConnected();
    for (const fn of this.statusListeners) {
      fn(connected, this.url);
    }
  }

  async connect(
    url: string,
    wsFactory?: (targetUrl: string) => WebSocketLike,
  ): Promise<EngineDescriptor[]> {
    this.disconnect();

    const factory =
      wsFactory ??
      ((targetUrl: string) => {
        if (typeof WebSocket === 'undefined') {
          throw new Error('WebSocket is unavailable in this environment');
        }
        return new WebSocket(targetUrl) as unknown as WebSocketLike;
      });

    const socket = factory(url);
    this.ws = socket;
    this.url = url;

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.close();
        reject(new Error(`Timed out connecting to engine bridge at ${url}`));
      }, 5000);

      socket.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      socket.onerror = () => {
        clearTimeout(timer);
        reject(new Error(`Unable to connect to engine bridge at ${url}`));
      };
    });

    socket.onmessage = (event) => {
      let msg: BridgeServerMessage;
      try {
        const text = typeof event.data === 'string' ? event.data : String(event.data);
        msg = JSON.parse(text) as BridgeServerMessage;
      } catch {
        return;
      }

      const req = this.pending.get(msg.id);
      if (!req) return;

      if (msg.type === 'info') {
        req.onInfo?.(msg.info);
      } else if (msg.type === 'ok') {
        this.pending.delete(msg.id);
        req.resolve(undefined);
      } else if (msg.type === 'engines') {
        this.pending.delete(msg.id);
        req.resolve(msg.engines);
      } else if (msg.type === 'result') {
        this.pending.delete(msg.id);
        req.resolve(msg.result);
      } else if (msg.type === 'error') {
        this.pending.delete(msg.id);
        req.reject(new Error(msg.message));
      }
    };

    socket.onclose = () => {
      if (this.ws === socket) {
        this.cleanupConnection('Engine bridge disconnected');
      }
    };

    // Discover remote native engines and register them dynamically
    const remoteEngines = await this.sendRequest<RemoteEngineDescriptor[]>({
      type: 'listEngines',
    });

    const descriptors: EngineDescriptor[] = remoteEngines.map((remote) => ({
      id: remote.id,
      name: remote.name,
      author: remote.author,
      license: remote.license,
      transport: 'websocket',
      protocol: remote.protocol,
      descriptionKey: 'engines.nativeBridgeDesc',
      capabilities: remote.capabilities,
    }));

    this.unregisterDiscovered();
    for (const desc of descriptors) {
      engineRegistry.register(desc, () => new WebSocketEngineAdapter(this, desc));
      this.registeredIds.push(desc.id);
    }

    this.emitStatus();
    return descriptors;
  }

  disconnect(): void {
    const socket = this.ws;
    this.cleanupConnection('Disconnected from engine bridge');
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      if (socket.readyState === WS_OPEN) {
        socket.close();
      }
    }
  }

  private unregisterDiscovered(): void {
    for (const id of this.registeredIds) {
      engineRegistry.unregister(id);
    }
    this.registeredIds = [];
  }

  private cleanupConnection(reason: string): void {
    this.ws = null;
    this.url = null;
    for (const req of this.pending.values()) {
      req.reject(new Error(reason));
    }
    this.pending.clear();
    this.unregisterDiscovered();
    this.emitStatus();
  }

  sendRequest<T>(
    payload:
      | Omit<Extract<BridgeClientMessage, { type: 'listEngines' }>, 'id'>
      | Omit<Extract<BridgeClientMessage, { type: 'init' }>, 'id'>
      | Omit<Extract<BridgeClientMessage, { type: 'setOptions' }>, 'id'>
      | Omit<Extract<BridgeClientMessage, { type: 'newGame' }>, 'id'>
      | Omit<Extract<BridgeClientMessage, { type: 'search' }>, 'id'>
      | Omit<Extract<BridgeClientMessage, { type: 'stop' }>, 'id'>
      | Omit<Extract<BridgeClientMessage, { type: 'dispose' }>, 'id'>,
    onInfo?: (info: EngineInfo) => void,
  ): Promise<T> {
    if (!this.ws || this.ws.readyState !== WS_OPEN) {
      return Promise.reject(new Error('Not connected to native engine bridge'));
    }
    const id = this.nextId++;
    const message = { id, ...payload } as BridgeClientMessage;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
        onInfo,
      });
      this.ws!.send(JSON.stringify(message));
    });
  }
}

let nextWsAdapterInstanceId = 1;

export class WebSocketEngineAdapter implements XiangqiEngine {
  readonly descriptor: EngineDescriptor;
  private readonly client: NativeBridgeClient;
  private readonly instanceId: string;
  private initialized = false;

  constructor(client: NativeBridgeClient, descriptor: EngineDescriptor) {
    this.client = client;
    this.descriptor = descriptor;
    this.instanceId = `ws-${nextWsAdapterInstanceId++}`;
  }

  async init(onProgress?: (progress: EngineInitProgress) => void): Promise<void> {
    if (this.initialized) return;
    onProgress?.({ stage: 'initializing' });
    await this.client.sendRequest({
      type: 'init',
      engineId: this.descriptor.id,
      instanceId: this.instanceId,
    });
    this.initialized = true;
    onProgress?.({ stage: 'ready' });
  }

  async setOptions(options: EngineOptions): Promise<void> {
    if (!this.initialized) await this.init();
    await this.client.sendRequest({
      type: 'setOptions',
      engineId: this.descriptor.id,
      instanceId: this.instanceId,
      options,
    });
  }

  async newGame(): Promise<void> {
    if (!this.initialized) await this.init();
    await this.client.sendRequest({
      type: 'newGame',
      engineId: this.descriptor.id,
      instanceId: this.instanceId,
    });
  }

  async search(
    request: SearchRequest,
    onInfo?: (info: EngineInfo) => void,
  ): Promise<SearchResult> {
    if (!this.initialized) await this.init();
    return this.client.sendRequest<SearchResult>(
      {
        type: 'search',
        engineId: this.descriptor.id,
        instanceId: this.instanceId,
        request,
      },
      onInfo,
    );
  }

  async stop(): Promise<void> {
    if (this.client.isConnected() && this.initialized) {
      await this.client
        .sendRequest({
          type: 'stop',
          engineId: this.descriptor.id,
          instanceId: this.instanceId,
        })
        .catch(() => undefined);
    }
  }

  async dispose(): Promise<void> {
    const wasInit = this.initialized;
    this.initialized = false;
    if (wasInit && this.client.isConnected()) {
      await this.client
        .sendRequest({
          type: 'dispose',
          engineId: this.descriptor.id,
          instanceId: this.instanceId,
        })
        .catch(() => undefined);
    }
  }
}

export const nativeBridgeClient = new NativeBridgeClient();
