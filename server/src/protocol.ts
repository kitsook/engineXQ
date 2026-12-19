import type {
  EngineCapabilities,
  EngineInfo,
  EngineOptions,
  EngineProtocol,
  SearchRequest,
  SearchResult,
} from '../../src/engines/types';

export interface NativeEngineConfigEntry {
  id: string;
  name: string;
  author?: string;
  license?: string;
  protocol: EngineProtocol;
  path: string;
  args?: string[];
  cwd?: string;
  options?: Record<string, string | number | boolean>;
  capabilities?: Partial<EngineCapabilities>;
}

export interface BridgeConfigFile {
  host?: string;
  port?: number;
  engines: NativeEngineConfigEntry[];
}

export interface RemoteEngineDescriptor {
  id: string;
  name: string;
  author: string;
  license: string;
  protocol: EngineProtocol;
  capabilities: EngineCapabilities;
}

export type BridgeClientMessage =
  | { id: number; type: 'listEngines' }
  | { id: number; type: 'init'; engineId: string; instanceId?: string }
  | { id: number; type: 'setOptions'; engineId: string; instanceId?: string; options: EngineOptions }
  | { id: number; type: 'newGame'; engineId: string; instanceId?: string }
  | { id: number; type: 'search'; engineId: string; instanceId?: string; request: SearchRequest }
  | { id: number; type: 'stop'; engineId: string; instanceId?: string }
  | { id: number; type: 'dispose'; engineId: string; instanceId?: string };

export type BridgeServerMessage =
  | { id: number; type: 'engines'; engines: RemoteEngineDescriptor[] }
  | { id: number; type: 'ok' }
  | { id: number; type: 'info'; info: EngineInfo }
  | { id: number; type: 'result'; result: SearchResult }
  | { id: number; type: 'error'; message: string };
