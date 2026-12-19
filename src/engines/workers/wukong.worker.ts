import type { EngineInfo, SearchRequest, SearchResult } from '../types';
import { WukongSearchEngine } from '../wukong/searchEngine';

type WorkerRequest =
  | { id: number; type: 'init' }
  | { id: number; type: 'newGame' }
  | { id: number; type: 'search'; request: SearchRequest }
  | { id: number; type: 'stop' };

type WorkerResponse =
  | { id: number; type: 'ok' }
  | { id: number; type: 'info'; info: EngineInfo }
  | { id: number; type: 'result'; result: SearchResult }
  | { id: number; type: 'error'; message: string };

const engine = new WukongSearchEngine();
let activeRunId = 0;

/**
 * Runs stepped iterative deepening for `infinite` and Multi-PV analysis so Wukong JS
 * streams progressively deeper results immediately and yields between depths to honor
 * `stop` or newer `search` messages without building a worker queue backlog.
 */
async function runSteppedSearch(reqId: number, request: SearchRequest, runId: number): Promise<void> {
  const isInfinite = Boolean(request.infinite);
  const maxDepth = isInfinite
    ? Math.max(1, Math.min(request.depth ?? 10, 10))
    : Math.max(1, Math.min(request.depth ?? 6, 12));
  const startedAt = performance.now();
  const maxTotalMs = isInfinite ? 60_000 : (request.movetimeMs ?? 1200);
  let lastResult: SearchResult = { bestMove: '' };

  for (let depth = 1; depth <= maxDepth; depth++) {
    if (runId !== activeRunId) break;
    const remaining = maxTotalMs - (performance.now() - startedAt);
    if (depth > 1 && remaining <= 25) break;

    lastResult = engine.search(
      {
        ...request,
        infinite: false,
        depth,
        movetimeMs: Math.max(50, isInfinite ? Math.min(6000, remaining) : remaining),
      },
      (info) => {
        if (runId === activeRunId && (info.depth === undefined || info.depth >= depth)) {
          postMessage({ id: reqId, type: 'info', info } satisfies WorkerResponse);
        }
      },
    );

    // Stop early if forced mate already found (single-PV) or cancelled
    if (
      runId !== activeRunId ||
      ((request.multiPV ?? 1) === 1 && lastResult.info?.score?.type === 'mate')
    ) {
      break;
    }

    // Yield to worker event loop so incoming `stop` / new `search` messages execute immediately
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  postMessage({ id: reqId, type: 'result', result: lastResult } satisfies WorkerResponse);
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    switch (msg.type) {
      case 'init':
        postMessage({ id: msg.id, type: 'ok' } satisfies WorkerResponse);
        break;
      case 'newGame':
        activeRunId += 1;
        engine.requestStop();
        engine.clearHash();
        postMessage({ id: msg.id, type: 'ok' } satisfies WorkerResponse);
        break;
      case 'stop':
        activeRunId += 1;
        engine.requestStop();
        postMessage({ id: msg.id, type: 'ok' } satisfies WorkerResponse);
        break;
      case 'search': {
        const myRun = ++activeRunId;
        if (msg.request.infinite || (msg.request.multiPV ?? 1) > 1) {
          void runSteppedSearch(msg.id, msg.request, myRun).catch((err) => {
            postMessage({
              id: msg.id,
              type: 'error',
              message: err instanceof Error ? err.message : String(err),
            } satisfies WorkerResponse);
          });
        } else {
          const result = engine.search(msg.request, (info) => {
            postMessage({ id: msg.id, type: 'info', info } satisfies WorkerResponse);
          });
          postMessage({ id: msg.id, type: 'result', result } satisfies WorkerResponse);
        }
        break;
      }
    }
  } catch (err) {
    postMessage({
      id: msg.id,
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};
