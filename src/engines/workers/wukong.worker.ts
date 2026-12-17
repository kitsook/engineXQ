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

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    switch (msg.type) {
      case 'init':
        postMessage({ id: msg.id, type: 'ok' } satisfies WorkerResponse);
        break;
      case 'newGame':
        engine.clearHash();
        postMessage({ id: msg.id, type: 'ok' } satisfies WorkerResponse);
        break;
      case 'stop':
        engine.requestStop();
        postMessage({ id: msg.id, type: 'ok' } satisfies WorkerResponse);
        break;
      case 'search': {
        const result = engine.search(msg.request, (info) => {
          postMessage({ id: msg.id, type: 'info', info } satisfies WorkerResponse);
        });
        postMessage({ id: msg.id, type: 'result', result } satisfies WorkerResponse);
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
