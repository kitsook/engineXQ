import { liveAnalyzer } from '@/analysis/liveAnalyzer';
import {
  clearEngineStorageCaches,
  markEnginesForReload,
  type ClearEngineCacheResult,
} from '@/engines';
import { useAnalysisStore } from './analysisStore';
import { disposeAllEngines, useEngineStore } from './engineStore';

/**
 * Prompts for confirmation when offline so the user doesn't accidentally wipe
 * cached WASM/NNUE files they cannot re-download until reconnected.
 */
export function confirmClearEngineCacheIfOffline(offlineConfirmMessage: string): boolean {
  if (
    typeof navigator !== 'undefined' &&
    navigator.onLine === false &&
    typeof window !== 'undefined'
  ) {
    return window.confirm(offlineConfirmMessage);
  }
  return true;
}

/**
 * Safely tears down all active engine workers (gameplay pool, LiveAnalyzer, and batch
 * post-game review), clears engine error banners, and wipes cached WASM engine scripts
 * and IndexedDB NNUE weights while preserving saved games and the active game session.
 */
export async function clearEngineCache(): Promise<ClearEngineCacheResult> {
  const analysis = useAnalysisStore.getState();
  analysis.cancelGameReview();
  analysis.setEnabled(false);
  useAnalysisStore.setState({ analysisError: null });
  await liveAnalyzer.dispose();

  const engine = useEngineStore.getState();
  engine.setMvmPlaying(false);
  await engine.cancelSearch();
  await disposeAllEngines();
  engine.clearEngineError();

  const result = await clearEngineStorageCaches();
  markEnginesForReload();
  return result;
}
