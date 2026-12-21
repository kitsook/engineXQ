import { PIKAFISH_WASM_MAX_HASH_MB, PIKAFISH_WASM_MAX_THREADS } from '../difficulty';
import {
  formatGoCommand,
  formatPositionCommand,
  formatSetOptionCommand,
  parseBestMoveLine,
  parseInfoLine,
} from '../protocol';
import type {
  EngineInfo,
  EngineInitProgress,
  EngineOptions,
  SearchRequest,
  SearchResult,
} from '../types';
import {
  fetchValidatedScriptText,
  fetchValidatedWasmBinary,
  loadOrFetchWeightFile,
} from '../weightsCache';

interface PikafishModule {
  FS?: {
    writeFile: (path: string, data: Uint8Array) => void;
  };
  sendCommand?: (cmd: string) => void;
  postMessage?: (cmd: string) => void;
  addMessageListener?: (fn: (line: string) => void) => void;
  cwrap?: <T extends (...args: never[]) => unknown>(
    name: string,
    returnType: string | null,
    argTypes: string[],
  ) => T;
  ccall?: (name: string, returnType: string | null, argTypes: string[], args: unknown[]) => unknown;
}

type PikafishFactory = (config: Record<string, unknown>) => Promise<PikafishModule>;

type WorkerInMessage =
  | {
      id: number;
      type: 'init';
      baseUrl: string;
      nnueUrl: string;
      expectedNnueSha256?: string;
      forceReload?: boolean;
    }
  | { id: number; type: 'setOptions'; options: EngineOptions }
  | { id: number; type: 'newGame' }
  | { id: number; type: 'search'; request: SearchRequest }
  | { id: number; type: 'stop' };

type WorkerOutMessage =
  | { id: number; type: 'progress'; progress: EngineInitProgress }
  | { id: number; type: 'ok' }
  | { id: number; type: 'info'; info: EngineInfo }
  | { id: number; type: 'result'; result: SearchResult }
  | { id: number; type: 'error'; code?: string; message: string };

let engineModule: PikafishModule | null = null;
let uciCommandFn: ((cmd: string) => void) | null = null;
let multiThreaded = false;
let appliedThreads: number | null = null;
let appliedHash: number | null = null;
let appliedMultiPV: number | null = null;
const recentEngineOutput: string[] = [];
let activeSearch:
  | {
      reqId: number;
      latestInfo?: EngineInfo;
      lines: Map<number, EngineInfo>;
    }
  | null = null;
let readyResolver: (() => void) | null = null;
let stopResolvers: Array<() => void> = [];

function resolveStopWaiters(): void {
  if (stopResolvers.length === 0) return;
  const waiters = stopResolvers;
  stopResolvers = [];
  for (const fn of waiters) fn();
}

async function stopActiveSearch(): Promise<void> {
  if (!activeSearch || !engineModule) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      resolve();
    }, 1500);
    stopResolvers.push(() => {
      clearTimeout(timer);
      resolve();
    });
    try {
      sendUci('stop');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

function postOut(msg: WorkerOutMessage): void {
  postMessage(msg);
}

function sendUci(cmd: string): void {
  if (uciCommandFn) {
    uciCommandFn(cmd);
    return;
  }
  if (!engineModule) throw new Error('Pikafish WASM module is not loaded');
  if (typeof engineModule.sendCommand === 'function') {
    engineModule.sendCommand(cmd);
  } else if (typeof engineModule.postMessage === 'function') {
    engineModule.postMessage(cmd);
  } else if (typeof engineModule.ccall === 'function') {
    engineModule.ccall('pikafish_command', null, ['string'], [cmd]);
  } else {
    throw new Error('Unsupported Pikafish WASM JS glue interface');
  }
}

function handleEngineLine(rawLine: string): void {
  const line = String(rawLine).trim();
  if (!line) return;

  if (line === 'uciok' || line === 'readyok') {
    const resolve = readyResolver;
    readyResolver = null;
    resolve?.();
    return;
  }

  if (activeSearch) {
    const info = parseInfoLine(line);
    if (info) {
      // Ignore scoreless progress lines (e.g. `info depth 22 currmove h2e2 currmovenumber 1`)
      // so they never overwrite the real evaluation and PV before `bestmove`.
      if (info.score) {
        const pvIdx = info.multipv ?? 1;
        const prev = activeSearch.lines.get(pvIdx);
        const isBoundOnly = Boolean(info.score.bound);
        if (!prev || !isBoundOnly || (info.depth ?? 0) > (prev.depth ?? 0)) {
          activeSearch.latestInfo = info;
          activeSearch.lines.set(pvIdx, info);
        }
        postOut({ id: activeSearch.reqId, type: 'info', info });
      }
      return;
    }

    const best = parseBestMoveLine(line);
    if (best) {
      const finished = activeSearch;
      activeSearch = null;
      const orderedLines = Array.from(finished.lines.entries())
        .sort(([a], [b]) => a - b)
        .map(([, v]) => v);
      postOut({
        id: finished.reqId,
        type: 'result',
        result: {
          bestMove: best.bestMove,
          ponder: best.ponder,
          info: orderedLines[0] ?? finished.latestInfo,
          lines: orderedLines,
        },
      });
      resolveStopWaiters();
    }
  }
}

function waitForToken(command: string, timeoutMs = 15000): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      readyResolver = null;
      reject(new Error(`Timed out waiting for Pikafish response to "${command}"`));
    }, timeoutMs);

    readyResolver = () => {
      clearTimeout(timer);
      resolve();
    };
    sendUci(command);
  });
}

function toAbsoluteUrl(pathOrUrl: string): string {
  return new URL(pathOrUrl, self.location.origin).href;
}

async function resolveScriptUrl(
  baseUrl: string,
  forceReload = false,
): Promise<{ scriptUrl: string; wasmUrl: string; isMt: boolean }> {
  const canUseThreads =
    typeof self !== 'undefined' &&
    Boolean((self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated) &&
    typeof SharedArrayBuffer !== 'undefined';

  const mtUrl = toAbsoluteUrl(`${baseUrl}/pikafish.js`);
  const mtWasmUrl = toAbsoluteUrl(`${baseUrl}/pikafish.wasm`);
  const stUrl = toAbsoluteUrl(`${baseUrl}/pikafish-st.js`);
  const stWasmUrl = toAbsoluteUrl(`${baseUrl}/pikafish-st.wasm`);

  const tryHead = async (url: string): Promise<boolean> => {
    try {
      const res = await fetch(url, {
        method: 'HEAD',
        cache: forceReload ? 'reload' : 'default',
      });
      const ct = res.headers.get('content-type') ?? '';
      return res.ok && !ct.includes('text/html');
    } catch {
      return false;
    }
  };

  if (canUseThreads && (await tryHead(mtUrl))) {
    return { scriptUrl: mtUrl, wasmUrl: mtWasmUrl, isMt: true };
  }
  if (await tryHead(stUrl)) {
    return { scriptUrl: stUrl, wasmUrl: stWasmUrl, isMt: false };
  }
  if (await tryHead(mtUrl)) {
    if (!canUseThreads) {
      throw new Error(
        'Pikafish WASM (pthread build) requires Cross-Origin Isolation (COOP/COEP headers) for SharedArrayBuffer.',
      );
    }
    return { scriptUrl: mtUrl, wasmUrl: mtWasmUrl, isMt: true };
  }

  throw Object.assign(
    new Error(
      `Pikafish WASM assets not found in ${baseUrl}. Run "node scripts/fetch-pikafish-wasm.mjs" or see public/engines/pikafish/README.md.`,
    ),
    { code: 'ASSETS_MISSING' },
  );
}

/**
 * Loads either a classic Emscripten factory script (`var Pikafish = ...` / `self.Pikafish`)
 * or an ES module build exporting `default` / `Pikafish`.
 */
async function loadPikafishFactory(
  scriptUrl: string,
  forceReload = false,
): Promise<PikafishFactory> {
  // Fetch and inspect text so classic Emscripten UMD/IIFE scripts work cleanly inside module workers
  const code = await fetchValidatedScriptText(
    scriptUrl,
    forceReload ? { cache: 'reload' } : undefined,
  );

  // If the script uses ES module `export`, load via native dynamic import
  if (/\bexport\s+(default|\{|const|function|var)\b/.test(code)) {
    const imported = (await import(/* @vite-ignore */ scriptUrl)) as {
      default?: PikafishFactory;
      Pikafish?: PikafishFactory;
    };
    const factory = imported.default ?? imported.Pikafish;
    if (typeof factory === 'function') return factory;
  }

  // Classic Emscripten script (e.g., brianhliou/pikafish-wasm): evaluate and extract global factory
  const loader = new Function(
    `${code}\nreturn typeof Pikafish !== 'undefined' ? Pikafish : (typeof self !== 'undefined' ? self.Pikafish : undefined);`,
  ) as () => unknown;
  const factory = loader();
  if (typeof factory !== 'function') {
    throw new Error(`Pikafish factory missing after loading ${scriptUrl}`);
  }
  return factory as PikafishFactory;
}

async function initializePikafish(
  id: number,
  baseUrl: string,
  nnueUrl: string,
  expectedNnueSha256?: string,
  forceReload = false,
): Promise<void> {
  postOut({ id, type: 'progress', progress: { stage: 'loading-wasm' } });

  const { scriptUrl, wasmUrl, isMt } = await resolveScriptUrl(baseUrl, forceReload);
  multiThreaded = isMt;

  const absNnueUrl = toAbsoluteUrl(nnueUrl);

  // Fetch/cache NNUE weights in parallel with validated JS glue and WASM binary
  postOut({ id, type: 'progress', progress: { stage: 'downloading-nnue' } });
  const nnuePromise = loadOrFetchWeightFile(
    'pikafish-nnue-2026-09-06',
    absNnueUrl,
    ({ loaded, total }) => {
      postOut({
        id,
        type: 'progress',
        progress: { stage: 'downloading-nnue', loadedBytes: loaded, totalBytes: total },
      });
    },
    {
      expectedSha256: expectedNnueSha256,
      bypassCache: forceReload,
    },
  );
  const wasmPromise = fetchValidatedWasmBinary(
    wasmUrl,
    forceReload ? { cache: 'reload' } : undefined,
  );
  const factoryPromise = loadPikafishFactory(scriptUrl, forceReload);

  const [factory, wasmBuffer, nnueBuffer] = await Promise.all([
    factoryPromise,
    wasmPromise,
    nnuePromise,
  ]);

  recentEngineOutput.length = 0;

  postOut({ id, type: 'progress', progress: { stage: 'initializing' } });
  engineModule = await factory({
    wasmBinary: new Uint8Array(wasmBuffer),
    locateFile: (file: string) =>
      file.endsWith('.wasm') ? wasmUrl : toAbsoluteUrl(`${baseUrl}/${file}`),
    mainScriptUrlOrBlob: scriptUrl,
    print: (line: string) => {
      const str = String(line);
      recentEngineOutput.push(str);
      if (recentEngineOutput.length > 25) recentEngineOutput.shift();
      handleEngineLine(str);
    },
    printErr: (line: string) => {
      const str = String(line);
      recentEngineOutput.push(str);
      if (recentEngineOutput.length > 25) recentEngineOutput.shift();
      if (str.startsWith('info ') || str.startsWith('bestmove')) {
        handleEngineLine(str);
      }
    },
  });

  if (typeof engineModule.addMessageListener === 'function') {
    engineModule.addMessageListener(handleEngineLine);
  }

  // Write NNUE weights into Emscripten FS BEFORE calling pikafish_initialize()
  if (engineModule.FS) {
    engineModule.FS.writeFile('/pikafish.nnue', new Uint8Array(nnueBuffer));
  }

  // Bind brianhliou/pikafish-wasm C entrypoints if exposed
  if (typeof engineModule.cwrap === 'function') {
    let initFn: (() => void) | null = null;
    try {
      initFn = engineModule.cwrap<() => void>('pikafish_initialize', null, []);
      uciCommandFn = engineModule.cwrap<(cmd: string) => void>('pikafish_command', null, [
        'string',
      ]);
    } catch {
      initFn = null;
      uciCommandFn = null;
    }
    if (initFn) {
      initFn();
    }
  }

  await waitForToken('uci');
  sendUci(formatSetOptionCommand('EvalFile', '/pikafish.nnue', 'uci'));
  appliedThreads = 1;
  appliedHash = null;
  appliedMultiPV = 1;
  if (!multiThreaded) {
    sendUci(formatSetOptionCommand('Threads', 1, 'uci'));
  }
  await waitForToken('isready');

  postOut({ id, type: 'progress', progress: { stage: 'ready' } });
  postOut({ id, type: 'ok' });
}

let commandQueue: Promise<void> = Promise.resolve();
let latestSearchControlId = 0;

async function handleMessage(msg: WorkerInMessage): Promise<void> {
  try {
    switch (msg.type) {
      case 'init':
        await initializePikafish(
          msg.id,
          msg.baseUrl,
          msg.nnueUrl,
          msg.expectedNnueSha256,
          msg.forceReload,
        );
        break;
      case 'setOptions': {
        const opts = msg.options;
        const nextThreads =
          opts.threads !== undefined
            ? multiThreaded
              ? Math.max(1, Math.min(PIKAFISH_WASM_MAX_THREADS, opts.threads))
              : 1
            : null;
        // Cap at 512 MB so Hash + NNUE weights + thread stacks stay safely inside the 1024 MB WASM linear heap
        const nextHash =
          opts.hash !== undefined
            ? Math.max(8, Math.min(PIKAFISH_WASM_MAX_HASH_MB, opts.hash))
            : null;
        const nextMultiPV = opts.multiPV !== undefined ? Math.max(1, opts.multiPV) : null;

        const willChange =
          (nextThreads !== null && nextThreads !== appliedThreads) ||
          (nextHash !== null && nextHash !== appliedHash) ||
          (nextMultiPV !== null && nextMultiPV !== appliedMultiPV);

        if (willChange && activeSearch) {
          await stopActiveSearch();
        }

        let dirty = false;
        if (nextThreads !== null && nextThreads !== appliedThreads) {
          // Cap at 8 threads to match PTHREAD_POOL_SIZE=8 in pikafish-wasm
          sendUci(formatSetOptionCommand('Threads', nextThreads, 'uci'));
          appliedThreads = nextThreads;
          dirty = true;
        }
        if (nextHash !== null && nextHash !== appliedHash) {
          sendUci(formatSetOptionCommand('Hash', nextHash, 'uci'));
          appliedHash = nextHash;
          dirty = true;
        }
        if (nextMultiPV !== null && nextMultiPV !== appliedMultiPV) {
          sendUci(formatSetOptionCommand('MultiPV', nextMultiPV, 'uci'));
          appliedMultiPV = nextMultiPV;
          dirty = true;
        }
        if (dirty) {
          await waitForToken('isready');
        }
        postOut({ id: msg.id, type: 'ok' });
        break;
      }
      case 'newGame':
        if (activeSearch) {
          await stopActiveSearch();
        }
        sendUci('ucinewgame');
        await waitForToken('isready');
        postOut({ id: msg.id, type: 'ok' });
        break;
      case 'stop':
        await stopActiveSearch();
        postOut({ id: msg.id, type: 'ok' });
        break;
      case 'search': {
        if (msg.id < latestSearchControlId) {
          postOut({ id: msg.id, type: 'result', result: { bestMove: '' } });
          break;
        }
        if (activeSearch) {
          await stopActiveSearch();
        }
        if (msg.id < latestSearchControlId) {
          postOut({ id: msg.id, type: 'result', result: { bestMove: '' } });
          break;
        }
        if (msg.request.multiPV !== undefined) {
          const multiPV = Math.max(1, msg.request.multiPV);
          if (multiPV !== appliedMultiPV) {
            sendUci(formatSetOptionCommand('MultiPV', multiPV, 'uci'));
            appliedMultiPV = multiPV;
          }
        }
        activeSearch = { reqId: msg.id, lines: new Map() };
        sendUci(formatPositionCommand(msg.request.fen, msg.request.moves));
        sendUci(formatGoCommand(msg.request, 'uci'));
        break;
      }
    }
  } catch (err) {
    const code = (err as { code?: string })?.code;
    const baseMsg =
      err instanceof Error
        ? err.message
        : err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : String(err);
    const tail = recentEngineOutput.slice(-6).join(' | ');
    const message = tail && !baseMsg.includes(tail) ? `${baseMsg} (${tail})` : baseMsg;
    postOut({
      id: msg.id,
      type: 'error',
      code,
      message,
    });
  }
}

self.onmessage = (event: MessageEvent<WorkerInMessage>) => {
  const msg = event.data;
  if (msg.type === 'search' || msg.type === 'stop' || msg.type === 'newGame') {
    latestSearchControlId = Math.max(latestSearchControlId, msg.id);
  }
  commandQueue = commandQueue.then(() => handleMessage(msg));
};
