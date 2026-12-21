import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket as NodeWebSocket } from 'ws';
import { liveAnalyzer } from '@/analysis/liveAnalyzer';
import { INITIAL_FEN } from '@/core/xiangqi';
import {
  NativeBridgeClient,
  engineRegistry,
  type EngineInfo,
  type WebSocketLike,
} from '@/engines';
import { acquireEngine } from '@/store/engineStore';
import { createBridgeServer, type RunningBridgeServer } from '../../server/src/bridgeServer';

const MOCK_UCI_SCRIPT = `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const cmd = line.trim();
  if (cmd === 'uci') {
    console.log('id name MockPikafish');
    console.log('uciok');
  } else if (cmd === 'isready') {
    console.log('readyok');
  } else if (cmd.startsWith('go ')) {
    console.log('info depth 8 multipv 1 score cp 42 nodes 1200 nps 120000 pv h2e2 h9g7');
    console.log('bestmove h2e2 ponder h9g7');
  } else if (cmd === 'quit') {
    process.exit(0);
  }
});
`;

const MOCK_UCCI_SCRIPT = `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const cmd = line.trim();
  if (cmd === 'ucci') {
    console.log('id name MockEleEye');
    console.log('ucciok');
  } else if (cmd === 'isready') {
    console.log('readyok');
  } else if (cmd.startsWith('go ')) {
    console.log('info depth 6 score 85 pv b2e2 b9c7');
    console.log('bestmove b2e2');
  } else if (cmd === 'quit') {
    process.exit(0);
  }
});
`;

function createNodeWsFactory() {
  return (url: string): WebSocketLike => {
    const raw = new NodeWebSocket(url);
    const wrapper: WebSocketLike = {
      get readyState() {
        return raw.readyState;
      },
      onopen: null,
      onclose: null,
      onerror: null,
      onmessage: null,
      send(data: string) {
        raw.send(data);
      },
      close() {
        raw.close();
      },
    };
    raw.on('open', () => wrapper.onopen?.({}));
    raw.on('close', () => wrapper.onclose?.({}));
    raw.on('error', (err) => wrapper.onerror?.(err));
    raw.on('message', (data) => wrapper.onmessage?.({ data: data.toString() }));
    return wrapper;
  };
}

describe('Optional Local Native Engine Bridge (UCI & UCCI)', () => {
  let server: RunningBridgeServer | null = null;
  const client = new NativeBridgeClient();

  afterEach(async () => {
    client.disconnect();
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('discovers native UCI & UCCI engines over WebSocket, streams search info, and cleans up on disconnect', async () => {
    server = await createBridgeServer({
      host: '127.0.0.1',
      port: 0,
      engines: [
        {
          id: 'test-native-uci',
          name: 'Mock Pikafish',
          protocol: 'uci',
          path: process.execPath,
          args: ['-e', MOCK_UCI_SCRIPT],
          capabilities: { multiPV: true, skillLevel: true, threads: true, hash: true },
        },
        {
          id: 'test-native-ucci',
          name: 'Mock EleEye',
          protocol: 'ucci',
          path: process.execPath,
          args: ['-e', MOCK_UCCI_SCRIPT],
          capabilities: { multiPV: false, hash: true },
        },
      ],
    });

    const discovered = await client.connect(server.url, createNodeWsFactory());
    expect(discovered.map((d) => d.id)).toEqual(['test-native-uci', 'test-native-ucci']);
    expect(engineRegistry.has('test-native-uci')).toBe(true);
    expect(engineRegistry.has('test-native-ucci')).toBe(true);

    // 1. Test UCI native engine end-to-end
    const uciEngine = engineRegistry.create('test-native-uci');
    await uciEngine.init();
    await uciEngine.setOptions({ threads: 2, hash: 64, multiPV: 1 });
    await uciEngine.newGame();

    const streamedInfos: EngineInfo[] = [];
    const uciResult = await uciEngine.search(
      { fen: INITIAL_FEN, depth: 8, movetimeMs: 500 },
      (info) => streamedInfos.push(info),
    );
    expect(uciResult.bestMove).toBe('h2e2');
    expect(uciResult.ponder).toBe('h9g7');
    expect(streamedInfos).toHaveLength(1);
    expect(streamedInfos[0]?.score).toEqual({ type: 'cp', value: 42 });
    await uciEngine.dispose();

    // 2. Test UCCI native engine end-to-end
    const ucciEngine = engineRegistry.create('test-native-ucci');
    await ucciEngine.init();
    await ucciEngine.newGame();
    const ucciResult = await ucciEngine.search({ fen: INITIAL_FEN, movetimeMs: 400 });
    expect(ucciResult.bestMove).toBe('b2e2');
    expect(ucciResult.info?.score).toEqual({ type: 'cp', value: 85 });
    await ucciEngine.dispose();

    // 3. Two adapter instances for the same native engine ID use isolated processes on the bridge
    const gameplayInstance = engineRegistry.create('test-native-uci');
    const analysisInstance = engineRegistry.create('test-native-uci');
    await Promise.all([gameplayInstance.init(), analysisInstance.init()]);
    const [gameplayRes, analysisRes] = await Promise.all([
      gameplayInstance.search({ fen: INITIAL_FEN, depth: 8, movetimeMs: 500 }),
      analysisInstance.search({ fen: INITIAL_FEN, depth: 8, movetimeMs: 500, multiPV: 2 }),
    ]);
    expect(gameplayRes.bestMove).toBe('h2e2');
    expect(analysisRes.bestMove).toBe('h2e2');
    await gameplayInstance.dispose();
    // Disposing gameplay instance must not kill the live analysis instance
    const stillAliveRes = await analysisInstance.search({
      fen: INITIAL_FEN,
      depth: 8,
      movetimeMs: 500,
    });
    expect(stillAliveRes.bestMove).toBe('h2e2');
    await analysisInstance.dispose();

    // 4. Disconnect unregisters native engines cleanly
    client.disconnect();
    expect(engineRegistry.has('test-native-uci')).toBe(false);
    expect(engineRegistry.has('test-native-ucci')).toBe(false);
    // Built-in browser engines remain registered
    expect(engineRegistry.has('wukong-js')).toBe(true);
    expect(engineRegistry.has('pikafish-wasm')).toBe(true);
    expect(engineRegistry.has('fairy-stockfish-wasm')).toBe(true);
  });

  it('closes promptly even while a client WebSocket is still connected', async () => {
    server = await createBridgeServer({
      host: '127.0.0.1',
      port: 0,
      engines: [
        {
          id: 'test-native-close',
          name: 'Mock Pikafish',
          protocol: 'uci',
          path: process.execPath,
          args: ['-e', MOCK_UCI_SCRIPT],
        },
      ],
    });

    await client.connect(server.url, createNodeWsFactory());
    const engine = engineRegistry.create('test-native-close');
    await engine.init();

    // Closing the server without disconnecting the client first must not hang
    const startedAt = Date.now();
    await server.close();
    server = null;
    expect(Date.now() - startedAt).toBeLessThan(2000);
  });

  it('evicts stale cached engine instances from enginePool and liveAnalyzer when bridge reconnects with updated capabilities', async () => {
    server = await createBridgeServer({
      host: '127.0.0.1',
      port: 0,
      engines: [
        {
          id: 'test-native-reconnect',
          name: 'Mock Pikafish',
          protocol: 'uci',
          path: process.execPath,
          args: ['-e', MOCK_UCI_SCRIPT],
          capabilities: { multiPV: true, maxDepth: 30 },
        },
      ],
    });

    await client.connect(server.url, createNodeWsFactory());
    const firstEngine = await acquireEngine('test-native-reconnect');
    expect(firstEngine.descriptor.capabilities.maxDepth).toBe(30);

    const firstLines = await liveAnalyzer.analyze(
      { fen: INITIAL_FEN, engineId: 'test-native-reconnect', multiPV: 1, depth: 8, movetimeMs: 500 },
      { onLines: () => undefined },
    );
    expect(firstLines.length).toBeGreaterThan(0);

    // Restart bridge with updated maxDepth: 64 and reconnect in the same session
    client.disconnect();
    await server.close();
    server = await createBridgeServer({
      host: '127.0.0.1',
      port: 0,
      engines: [
        {
          id: 'test-native-reconnect',
          name: 'Mock Pikafish',
          protocol: 'uci',
          path: process.execPath,
          args: ['-e', MOCK_UCI_SCRIPT],
          capabilities: { multiPV: true, maxDepth: 64 },
        },
      ],
    });

    await client.connect(server.url, createNodeWsFactory());
    const refreshedEngine = await acquireEngine('test-native-reconnect');
    expect(refreshedEngine).not.toBe(firstEngine);
    expect(refreshedEngine.descriptor.capabilities.maxDepth).toBe(64);

    const refreshedLines = await liveAnalyzer.analyze(
      { fen: INITIAL_FEN, engineId: 'test-native-reconnect', multiPV: 1, depth: 8, movetimeMs: 500 },
      { onLines: () => undefined },
    );
    expect(refreshedLines.length).toBeGreaterThan(0);
    await liveAnalyzer.dispose();
  });

  it('logs engine stderr and unexpected exits to server stderr without leaking stderr details to UI', async () => {
    const crashingScript = `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const cmd = line.trim();
  if (cmd === 'uci') {
    console.log('uciok');
  } else if (cmd === 'isready') {
    console.log('readyok');
  } else if (cmd.startsWith('go ')) {
    console.error('ERROR: missing nnue file');
    process.exit(1);
  }
});
`;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      server = await createBridgeServer({
        host: '127.0.0.1',
        port: 0,
        engines: [
          {
            id: 'test-native-crash',
            name: 'Crashing Engine',
            protocol: 'uci',
            path: process.execPath,
            args: ['-e', crashingScript],
          },
        ],
      });

      await client.connect(server.url, createNodeWsFactory());
      const engine = engineRegistry.create('test-native-crash');
      await engine.init();

      let uiError: Error | null = null;
      try {
        await engine.search({ fen: INITIAL_FEN, depth: 8, movetimeMs: 500 });
      } catch (err) {
        uiError = err as Error;
      }

      expect(uiError).not.toBeNull();
      expect(uiError!.message).toContain('Engine "Crashing Engine" exited (code=1');
      expect(uiError!.message).not.toContain('missing nnue file');

      const logged = errSpy.mock.calls.map((args) => args.join(' ')).join('\n');
      expect(logged).toContain('[test-native-crash stderr] ERROR: missing nnue file');
      expect(logged).toContain('Engine "Crashing Engine" exited (code=1');
    } finally {
      errSpy.mockRestore();
    }
  });
});
