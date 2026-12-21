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

export const FAIRY_STOCKFISH_NNUE_FILENAME = 'xiangqi-c07e94a5c7cb.nnue';
export const FAIRY_STOCKFISH_NNUE_CACHE_KEY = 'fairy-stockfish-xiangqi-nnue-c07e94a5c7cb';
const FAIRY_STOCKFISH_WASM_MAX_THREADS = PIKAFISH_WASM_MAX_THREADS;
const FAIRY_STOCKFISH_WASM_MAX_HASH_MB = PIKAFISH_WASM_MAX_HASH_MB;
const COORD_OPTS = { oneBasedRanks: true } as const;

interface FairyStockfishModule {
  FS?: {
    writeFile: (path: string, data: Uint8Array) => void;
  };
  postMessage?: (cmd: string) => void;
  addMessageListener?: (fn: (line: string) => void) => void;
  terminate?: () => void;
}

type FairyStockfishFactory = (config: Record<string, unknown>) => Promise<FairyStockfishModule>;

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

let engineModule: FairyStockfishModule | null = null;
let appliedThreads: number | null = null;
let appliedHash: number | null = null;
let appliedMultiPV: number | null = null;
let appliedSkillLevel: number | null = null;
let nnueEnabledConfirmed = false;
let nnueLoadError: string | null = null;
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
  if (!engineModule || typeof engineModule.postMessage !== 'function') {
    throw new Error('Fairy-Stockfish WASM module is not loaded');
  }
  engineModule.postMessage(cmd);
}

function handleEngineLine(rawLine: string): void {
  const line = String(rawLine).trim();
  if (!line) return;

  recentEngineOutput.push(line);
  if (recentEngineOutput.length > 30) recentEngineOutput.shift();

  if (line.includes('NNUE evaluation using') && line.includes('enabled')) {
    nnueEnabledConfirmed = true;
  } else if (
    line.includes('NNUE') &&
    (line.toLowerCase().includes('error') ||
      line.toLowerCase().includes('failed') ||
      line.toLowerCase().includes('not found') ||
      line.toLowerCase().includes('disabled'))
  ) {
    nnueLoadError = line;
  }

  if (line === 'uciok' || line === 'readyok') {
    const resolve = readyResolver;
    readyResolver = null;
    resolve?.();
    return;
  }

  if (activeSearch) {
    const info = parseInfoLine(line, COORD_OPTS);
    if (info) {
      // Ignore scoreless progress lines (e.g. `info depth 22 currmove h3e3 currmovenumber 1`)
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

    const best = parseBestMoveLine(line, COORD_OPTS);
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
      reject(new Error(`Timed out waiting for Fairy-Stockfish response to "${command}"`));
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

async function resolveAssetUrls(
  baseUrl: string,
  forceReload = false,
): Promise<{
  scriptUrl: string;
  wasmUrl: string;
  workerUrl: string;
}> {
  const canUseThreads =
    typeof self !== 'undefined' &&
    Boolean((self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated) &&
    typeof SharedArrayBuffer !== 'undefined';

  const scriptUrl = toAbsoluteUrl(`${baseUrl}/stockfish.js`);
  const wasmUrl = toAbsoluteUrl(`${baseUrl}/stockfish.wasm`);
  const workerUrl = toAbsoluteUrl(`${baseUrl}/stockfish.worker.js`);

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

  const [hasJs, hasWasm, hasWorker] = await Promise.all([
    tryHead(scriptUrl),
    tryHead(wasmUrl),
    tryHead(workerUrl),
  ]);

  if (!hasJs || !hasWasm || !hasWorker) {
    throw Object.assign(
      new Error(
        `Fairy-Stockfish WASM assets not found in ${baseUrl}. Run "node scripts/fetch-fairy-stockfish-wasm.mjs" or see public/engines/fairy-stockfish/README.md.`,
      ),
      { code: 'ASSETS_MISSING' },
    );
  }

  if (!canUseThreads) {
    throw new Error(
      'Fairy-Stockfish WASM (pthread build) requires Cross-Origin Isolation (COOP/COEP headers) for SharedArrayBuffer.',
    );
  }

  return { scriptUrl, wasmUrl, workerUrl };
}

/**
 * Loads the classic Emscripten UMD `Stockfish` factory script inside a Vite module worker.
 *
 * Emscripten 2.0.26 detects `ENVIRONMENT_IS_WORKER` strictly via
 * `typeof importScripts === "function"`, which is false inside `{ type: 'module' }` workers.
 * Shadowing `importScripts` with a no-op parameter lets `stockfish.js` recognize the worker
 * environment without polluting `self` (`stockfish.js` never invokes `importScripts` directly).
 */
async function loadFairyStockfishFactory(
  scriptUrl: string,
  forceReload = false,
): Promise<FairyStockfishFactory> {
  const code = await fetchValidatedScriptText(
    scriptUrl,
    forceReload ? { cache: 'reload' } : undefined,
  );

  const loader = new Function(
    'importScripts',
    `${code}\nreturn typeof Stockfish !== 'undefined' ? Stockfish : (typeof self !== 'undefined' ? self.Stockfish : undefined);`,
  ) as (noopImportScripts: () => void) => unknown;

  const factory = loader(() => undefined);
  if (typeof factory !== 'function') {
    throw new Error(`Fairy-Stockfish factory missing after loading ${scriptUrl}`);
  }
  return factory as FairyStockfishFactory;
}

function getNnueVirtualPath(nnueUrl: string): string {
  const pathname = new URL(nnueUrl, self.location.origin).pathname;
  const filename = pathname.split('/').pop() || FAIRY_STOCKFISH_NNUE_FILENAME;
  return filename.startsWith('xiangqi') ? `/${filename}` : `/${FAIRY_STOCKFISH_NNUE_FILENAME}`;
}

async function initializeFairyStockfish(
  id: number,
  baseUrl: string,
  nnueUrl: string,
  expectedNnueSha256?: string,
  forceReload = false,
): Promise<void> {
  postOut({ id, type: 'progress', progress: { stage: 'loading-wasm' } });

  const { scriptUrl, wasmUrl, workerUrl } = await resolveAssetUrls(baseUrl, forceReload);
  const absNnueUrl = toAbsoluteUrl(nnueUrl);

  // Fetch WASM binary, JS glue, and cached/remote Xiangqi NNUE in parallel
  postOut({ id, type: 'progress', progress: { stage: 'downloading-nnue' } });
  const nnuePromise = loadOrFetchWeightFile(
    FAIRY_STOCKFISH_NNUE_CACHE_KEY,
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
  const factoryPromise = loadFairyStockfishFactory(scriptUrl, forceReload);
  // Refresh the pthread worker script in HTTP & SW caches when retrying after a cache clear
  const workerScriptPromise = forceReload
    ? fetchValidatedScriptText(workerUrl, { cache: 'reload' })
    : Promise.resolve('');

  const [factory, wasmBuffer, nnueBuffer] = await Promise.all([
    factoryPromise,
    wasmPromise,
    nnuePromise,
    workerScriptPromise,
  ]);

  if (nnueBuffer.byteLength === 0) {
    throw new Error('Xiangqi NNUE weight file is empty');
  }

  recentEngineOutput.length = 0;
  nnueEnabledConfirmed = false;
  nnueLoadError = null;

  postOut({ id, type: 'progress', progress: { stage: 'initializing' } });
  engineModule = await factory({
    wasmBinary: new Uint8Array(wasmBuffer),
    locateFile: (file: string) => {
      if (file.endsWith('.wasm')) return wasmUrl;
      if (file.endsWith('.worker.js')) return workerUrl;
      return toAbsoluteUrl(`${baseUrl}/${file}`);
    },
    mainScriptUrlOrBlob: scriptUrl,
  });

  if (typeof engineModule.addMessageListener !== 'function') {
    throw new Error('Unsupported Fairy-Stockfish WASM JS glue interface (missing addMessageListener)');
  }
  engineModule.addMessageListener(handleEngineLine);

  if (!engineModule.FS) {
    throw new Error('Fairy-Stockfish WASM module missing Emscripten FS for NNUE loading');
  }
  const nnuePath = getNnueVirtualPath(absNnueUrl);
  engineModule.FS.writeFile(nnuePath, new Uint8Array(nnueBuffer));

  await waitForToken('uci');
  sendUci(formatSetOptionCommand('UCI_Variant', 'xiangqi', 'uci'));
  sendUci(formatSetOptionCommand('Use NNUE', true, 'uci'));
  sendUci(formatSetOptionCommand('EvalFile', nnuePath, 'uci'));
  await waitForToken('isready');

  // Probe `eval` on the default Xiangqi starting position to strictly enforce NNUE-only mode
  sendUci('position startpos');
  sendUci('eval');
  await waitForToken('isready');

  if (nnueLoadError || !nnueEnabledConfirmed) {
    throw new Error(
      nnueLoadError ??
        `Fairy-Stockfish failed to enable Xiangqi NNUE evaluation (${nnuePath}).`,
    );
  }

  appliedThreads = 1;
  appliedHash = null;
  appliedMultiPV = 1;
  appliedSkillLevel = 20;

  postOut({ id, type: 'progress', progress: { stage: 'ready' } });
  postOut({ id, type: 'ok' });
}

let commandQueue: Promise<void> = Promise.resolve();
let latestSearchControlId = 0;

function clampSkillLevel(level: number): number {
  return Math.max(0, Math.min(20, Math.round(level)));
}

async function handleMessage(msg: WorkerInMessage): Promise<void> {
  try {
    switch (msg.type) {
      case 'init':
        await initializeFairyStockfish(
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
            ? Math.max(1, Math.min(FAIRY_STOCKFISH_WASM_MAX_THREADS, opts.threads))
            : null;
        const nextHash =
          opts.hash !== undefined
            ? Math.max(8, Math.min(FAIRY_STOCKFISH_WASM_MAX_HASH_MB, opts.hash))
            : null;
        const nextMultiPV = opts.multiPV !== undefined ? Math.max(1, opts.multiPV) : null;
        const nextSkillLevel =
          opts.skillLevel !== undefined ? clampSkillLevel(opts.skillLevel) : null;

        const willChange =
          (nextThreads !== null && nextThreads !== appliedThreads) ||
          (nextHash !== null && nextHash !== appliedHash) ||
          (nextMultiPV !== null && nextMultiPV !== appliedMultiPV) ||
          (nextSkillLevel !== null && nextSkillLevel !== appliedSkillLevel);

        if (willChange && activeSearch) {
          await stopActiveSearch();
        }

        let dirty = false;
        if (nextThreads !== null && nextThreads !== appliedThreads) {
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
        if (nextSkillLevel !== null && nextSkillLevel !== appliedSkillLevel) {
          sendUci(formatSetOptionCommand('Skill Level', nextSkillLevel, 'uci'));
          appliedSkillLevel = nextSkillLevel;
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

        let dirty = false;
        if (msg.request.multiPV !== undefined) {
          const multiPV = Math.max(1, msg.request.multiPV);
          if (multiPV !== appliedMultiPV) {
            sendUci(formatSetOptionCommand('MultiPV', multiPV, 'uci'));
            appliedMultiPV = multiPV;
            dirty = true;
          }
        }
        // Always sync Skill Level before searching so a pooled worker never carries a weakened
        // Skill Level into full-strength gameplay, Live Analysis, Hints, or Post-Game Review.
        const targetSkill =
          msg.request.skillLevel !== undefined ? clampSkillLevel(msg.request.skillLevel) : 20;
        if (targetSkill !== appliedSkillLevel) {
          sendUci(formatSetOptionCommand('Skill Level', targetSkill, 'uci'));
          appliedSkillLevel = targetSkill;
          dirty = true;
        }
        if (dirty) {
          await waitForToken('isready');
          if (msg.id < latestSearchControlId) {
            postOut({ id: msg.id, type: 'result', result: { bestMove: '' } });
            break;
          }
        }

        activeSearch = { reqId: msg.id, lines: new Map() };
        sendUci(formatPositionCommand(msg.request.fen, msg.request.moves, COORD_OPTS));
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
