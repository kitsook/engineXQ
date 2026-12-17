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
 * Runs stepped iterative deepening for `infinite` analysis so Wukong JS streams
 * progressively deeper results and yields between depths to honor `stop` immediately.
 */
async function runInfiniteSearch(reqId: number, request: SearchRequest, runId: number): Promise<void> {
  const maxDepth = Math.max(1, Math.min(request.depth ?? 10, 10));
  const startedAt = performance.now();
  const maxTotalMs = 60_000;
  let lastResult: SearchResult = { bestMove: '' };

  for (let depth = 1; depth <= maxDepth; depth++) {
    if (runId !== activeRunId) break;
    const remaining = maxTotalMs - (performance.now() - startedAt);
    if (remaining <= 50) break;

    lastResult = engine.search(
      {
        ...request,
        infinite: false,
        depth,
        movetimeMs: Math.min(6000, remaining),
      },
      (info) => {
        if (runId === activeRunId) {
          postMessage({ id: reqId, type: 'info', info } satisfies WorkerResponse);
        }
      },
    );

    // Stop early if forced mate already found or cancelled
    if (runId !== activeRunId || lastResult.info?.score?.type === 'mate') {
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
        if (msg.request.infinite) {
          void runInfiniteSearch(msg.id, msg.request, myRun).catch((err) => {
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
