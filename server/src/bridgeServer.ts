import { WebSocketServer, type WebSocket } from 'ws';
import { NativeEngineProcess } from './engineProcess';
import type {
  BridgeClientMessage,
  BridgeConfigFile,
  BridgeServerMessage,
  NativeEngineConfigEntry,
  RemoteEngineDescriptor,
} from './protocol';

export interface RunningBridgeServer {
  host: string;
  port: number;
  url: string;
  close: () => Promise<void>;
}

function toDescriptor(entry: NativeEngineConfigEntry): RemoteEngineDescriptor {
  return {
    id: entry.id,
    name: entry.name,
    author: entry.author ?? 'Native Engine',
    license: entry.license ?? 'Custom',
    protocol: entry.protocol,
    capabilities: {
      multiPV: entry.capabilities?.multiPV ?? entry.protocol === 'uci',
      skillLevel: entry.capabilities?.skillLevel ?? false,
      eloLimit: entry.capabilities?.eloLimit ?? false,
      threads: entry.capabilities?.threads ?? true,
      hash: entry.capabilities?.hash ?? true,
      nodesLimit: entry.capabilities?.nodesLimit ?? entry.protocol === 'uci',
      noiseCp: entry.capabilities?.noiseCp ?? false,
      maxDepth: entry.capabilities?.maxDepth ?? 30,
    },
  };
}

function send(ws: WebSocket, msg: BridgeServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

/**
 * Creates and starts the local WebSocket bridge server exposing whitelisted
 * UCI/UCCI native engines configured in `config.engines`.
 */
export async function createBridgeServer(config: BridgeConfigFile): Promise<RunningBridgeServer> {
  const host = config.host ?? '127.0.0.1';
  const requestedPort = config.port ?? 9090;
  const entryMap = new Map<string, NativeEngineConfigEntry>();
  for (const entry of config.engines) {
    entryMap.set(entry.id, entry);
  }

  const wss = new WebSocketServer({ host, port: requestedPort });

  await new Promise<void>((resolve, reject) => {
    wss.once('listening', () => resolve());
    wss.once('error', (err) => reject(err));
  });

  const addr = wss.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : requestedPort;

  const allProcesses = new Set<NativeEngineProcess>();

  wss.on('connection', (ws) => {
    // Each client gets isolated engine process handles (keyed per engineId + optional instanceId)
    // so gameplay, live analysis, and review never collide even when selecting the same native engine.
    const clientProcs = new Map<string, NativeEngineProcess>();

    const toProcKey = (engineId: string, instanceId?: string): string =>
      instanceId ? `${engineId}::${instanceId}` : engineId;

    const getOrCreateProc = (engineId: string, instanceId?: string): NativeEngineProcess => {
      const key = toProcKey(engineId, instanceId);
      let proc = clientProcs.get(key);
      if (!proc) {
        const entry = entryMap.get(engineId);
        if (!entry) {
          throw new Error(`Engine "${engineId}" is not configured on this bridge`);
        }
        proc = new NativeEngineProcess(entry);
        clientProcs.set(key, proc);
        allProcesses.add(proc);
      }
      return proc;
    };

    ws.on('message', async (raw) => {
      let msg: BridgeClientMessage;
      try {
        msg = JSON.parse(String(raw)) as BridgeClientMessage;
      } catch {
        return;
      }

      try {
        switch (msg.type) {
          case 'listEngines': {
            const engines = Array.from(entryMap.values()).map(toDescriptor);
            send(ws, { id: msg.id, type: 'engines', engines });
            break;
          }
          case 'init': {
            const proc = getOrCreateProc(msg.engineId, msg.instanceId);
            await proc.init();
            send(ws, { id: msg.id, type: 'ok' });
            break;
          }
          case 'setOptions': {
            const proc = getOrCreateProc(msg.engineId, msg.instanceId);
            await proc.setOptions(msg.options);
            send(ws, { id: msg.id, type: 'ok' });
            break;
          }
          case 'newGame': {
            const proc = getOrCreateProc(msg.engineId, msg.instanceId);
            await proc.newGame();
            send(ws, { id: msg.id, type: 'ok' });
            break;
          }
          case 'search': {
            const proc = getOrCreateProc(msg.engineId, msg.instanceId);
            const result = await proc.search(msg.request, (info) => {
              send(ws, { id: msg.id, type: 'info', info });
            });
            send(ws, { id: msg.id, type: 'result', result });
            break;
          }
          case 'stop': {
            const proc = clientProcs.get(toProcKey(msg.engineId, msg.instanceId));
            if (proc) await proc.stop();
            send(ws, { id: msg.id, type: 'ok' });
            break;
          }
          case 'dispose': {
            const key = toProcKey(msg.engineId, msg.instanceId);
            const proc = clientProcs.get(key);
            if (proc) {
              clientProcs.delete(key);
              allProcesses.delete(proc);
              await proc.dispose();
            }
            send(ws, { id: msg.id, type: 'ok' });
            break;
          }
        }
      } catch (err) {
        send(ws, {
          id: msg.id,
          type: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });

    ws.on('close', () => {
      for (const proc of clientProcs.values()) {
        allProcesses.delete(proc);
        void proc.dispose();
      }
      clientProcs.clear();
    });
  });

  const close = async () => {
    const closePromise = new Promise<void>((resolve) => wss.close(() => resolve()));
    for (const client of wss.clients) {
      client.terminate();
    }
    const disposals = Array.from(allProcesses).map((p) => p.dispose());
    allProcesses.clear();
    await Promise.all(disposals);
    await closePromise;
  };

  return {
    host,
    port: actualPort,
    url: `ws://${host}:${actualPort}`,
    close,
  };
}
