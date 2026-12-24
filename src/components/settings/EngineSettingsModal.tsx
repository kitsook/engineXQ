import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  HardDrive,
  Link2,
  Loader2,
  PlugZap,
  Server,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  NATIVE_HASH_STEPS_MB,
  WASM_HASH_STEPS_MB,
  WASM_MAX_HASH_MB,
  WASM_MAX_THREADS,
  findNearestHashIndex,
  formatCacheBytes,
  formatHashLabel,
  getEngineCacheStats,
  getEngineStrengthMeta,
  type EngineCacheStats,
} from '@/engines';
import { clearEngineCache, confirmClearEngineCacheIfOffline } from '@/store/engineCacheActions';
import { useEngineStore } from '@/store/engineStore';

interface EngineSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function EngineSettingsModal({ open, onClose }: EngineSettingsModalProps) {
  if (!open) return null;
  return <EngineSettingsModalContent onClose={onClose} />;
}

function EngineSettingsModalContent({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();

  const availableEngines = useEngineStore((s) => s.availableEngines);
  const bridgeUrl = useEngineStore((s) => s.bridgeUrl);
  const bridgeConnected = useEngineStore((s) => s.bridgeConnected);
  const bridgeConnecting = useEngineStore((s) => s.bridgeConnecting);
  const bridgeError = useEngineStore((s) => s.bridgeError);
  const redCustomDifficulty = useEngineStore((s) => s.redCustomDifficulty);

  const connectBridge = useEngineStore((s) => s.connectBridge);
  const disconnectBridge = useEngineStore((s) => s.disconnectBridge);
  const setGlobalPerformance = useEngineStore((s) => s.setGlobalPerformance);

  const [urlDraft, setUrlDraft] = useState(bridgeUrl);
  const [prevBridgeUrl, setPrevBridgeUrl] = useState(bridgeUrl);
  const [cacheStats, setCacheStats] = useState<EngineCacheStats | null>(null);
  const [cacheLoading, setCacheLoading] = useState(true);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheFeedback, setCacheFeedback] = useState<'cleared' | 'error' | null>(null);

  if (bridgeUrl !== prevBridgeUrl) {
    setPrevBridgeUrl(bridgeUrl);
    setUrlDraft(bridgeUrl);
  }

  useEffect(() => {
    let cancelled = false;
    void getEngineCacheStats()
      .then((stats) => {
        if (!cancelled) {
          setCacheStats(stats);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setCacheLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleClearEngineCache = async () => {
    if (!confirmClearEngineCacheIfOffline(t('engineSettings.clearCacheOfflineConfirm'))) {
      return;
    }
    setClearingCache(true);
    setCacheFeedback(null);
    try {
      await clearEngineCache();
      setCacheStats(await getEngineCacheStats());
      setCacheFeedback('cleared');
    } catch {
      setCacheFeedback('error');
    } finally {
      setClearingCache(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const isCrossOriginIsolated =
    typeof window !== 'undefined' && Boolean(window.crossOriginIsolated);

  const nativeCount = availableEngines.filter((e) => e.transport === 'websocket').length;
  const hasNativeEngines = bridgeConnected && nativeCount > 0;
  const hashSteps =
    hasNativeEngines || redCustomDifficulty.hashMb > WASM_MAX_HASH_MB
      ? NATIVE_HASH_STEPS_MB
      : WASM_HASH_STEPS_MB;
  const hashStepIdx = findNearestHashIndex(hashSteps, redCustomDifficulty.hashMb);
  const displayHashMb = hashSteps[hashStepIdx] ?? redCustomDifficulty.hashMb;
  const exceedsWasmCap = displayHashMb > WASM_MAX_HASH_MB;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-900 text-stone-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-5 w-5 text-amber-400" />
            <h2 className="text-base font-bold">{t('engineSettings.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 transition hover:bg-stone-800 hover:text-stone-100"
            aria-label={t('actions.close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* Section 1: Local Native Engine Bridge */}
          <section className="rounded-xl border border-stone-800 bg-stone-950/60 p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-stone-100">
                  {t('engineSettings.bridgeTitle')}
                </h3>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  bridgeConnected
                    ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-700/60'
                    : 'bg-stone-800 text-stone-400 border border-stone-700'
                }`}
              >
                {bridgeConnected ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" />
                    {t('engineSettings.connectedCount', { count: nativeCount })}
                  </>
                ) : (
                  t('engineSettings.disconnected')
                )}
              </span>
            </div>

            <p className="mb-3 text-stone-400">{t('engineSettings.bridgeDesc')}</p>

            <div className="flex gap-2">
              <div className="relative min-w-0 flex-1">
                <Link2 className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
                <input
                  type="text"
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  placeholder="ws://127.0.0.1:9090"
                  className="w-full rounded-lg border border-stone-700 bg-stone-900 py-1.5 pr-3 pl-8 font-mono text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              {bridgeConnected ? (
                <button
                  type="button"
                  onClick={disconnectBridge}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-red-700/70 bg-red-950/60 px-3 py-1.5 font-semibold text-red-200 transition hover:bg-red-900/60"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  <span>{t('engineSettings.disconnect')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={bridgeConnecting || !urlDraft.trim()}
                  onClick={() => void connectBridge(urlDraft)}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white transition hover:bg-amber-500 disabled:opacity-40"
                >
                  {bridgeConnecting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PlugZap className="h-3.5 w-3.5" />
                  )}
                  <span>{t('engineSettings.connect')}</span>
                </button>
              )}
            </div>

            {bridgeError && (
              <p className="mt-2 rounded-lg border border-red-800/70 bg-red-950/50 px-2.5 py-1.5 text-red-200">
                {bridgeError}
              </p>
            )}

            <div className="mt-2.5 rounded-lg border border-stone-800 bg-stone-900/80 px-2.5 py-2 font-mono text-[11px] text-stone-400">
              {t('engineSettings.bridgeHint')} <span className="text-amber-300">npm run server</span>
            </div>
          </section>

          {/* Section 2: Performance Options (Threads / Hash) */}
          <section className="rounded-xl border border-stone-800 bg-stone-950/60 p-3.5">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-stone-100">
                {t('engineSettings.performanceTitle')}
              </h3>
              <span className="rounded bg-stone-800 px-2 py-0.5 text-[10px] text-stone-300">
                WASM Pthreads:{' '}
                <strong className={isCrossOriginIsolated ? 'text-emerald-400' : 'text-amber-300'}>
                  {isCrossOriginIsolated ? t('engineSettings.enabled') : t('engineSettings.singleThread')}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-stone-300">
                <span>
                  {t('engineSettings.threads')}:{' '}
                  <strong className="text-amber-300">{redCustomDifficulty.threads}</strong>
                </span>
                <input
                  type="range"
                  min={1}
                  max={WASM_MAX_THREADS}
                  value={redCustomDifficulty.threads}
                  onChange={(e) => setGlobalPerformance({ threads: Number(e.target.value) })}
                  className="accent-amber-500"
                />
              </label>

              <label className="flex flex-col gap-1 text-stone-300">
                <span>
                  {t('engineSettings.hashSize')}:{' '}
                  <strong className="text-amber-300">{formatHashLabel(displayHashMb)}</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={hashSteps.length - 1}
                  step={1}
                  aria-valuetext={formatHashLabel(displayHashMb)}
                  value={hashStepIdx}
                  onChange={(e) => {
                    const nextMb = hashSteps[Number(e.target.value)] ?? 32;
                    setGlobalPerformance({ hashMb: nextMb });
                  }}
                  className="accent-amber-500"
                />
                <span className="text-[10px] leading-snug text-stone-400">
                  {exceedsWasmCap
                    ? t('engineSettings.wasmHashClampedNote', {
                        size: formatHashLabel(displayHashMb),
                      })
                    : t('engineSettings.wasmHashHint')}
                </span>
              </label>
            </div>
          </section>

          {/* Section 3: Offline Engine Cache (WASM scripts + NNUE weights) */}
          <section className="rounded-xl border border-stone-800 bg-stone-950/60 p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-stone-100">
                  {t('engineSettings.cacheTitle')}
                </h3>
              </div>
              <span className="rounded-full border border-stone-700 bg-stone-800 px-2 py-0.5 font-mono text-[11px] font-medium text-stone-300">
                {cacheLoading
                  ? t('engineSettings.cacheChecking')
                  : !cacheStats?.hasCachedData
                    ? t('engineSettings.cacheEmpty')
                    : cacheStats.totalBytes > 0
                      ? formatCacheBytes(cacheStats.totalBytes)
                      : t('engineSettings.cacheCached')}
              </span>
            </div>

            <p className="mb-3 text-stone-400">{t('engineSettings.cacheDesc')}</p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={clearingCache || cacheLoading || !cacheStats?.hasCachedData}
                onClick={() => void handleClearEngineCache()}
                className="flex items-center gap-1.5 rounded-lg border border-red-700/70 bg-red-950/60 px-3 py-1.5 font-semibold text-red-200 transition hover:bg-red-900/60 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {clearingCache ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                <span>
                  {clearingCache
                    ? t('engines.clearingCache')
                    : t('engineSettings.clearCache')}
                </span>
              </button>
            </div>

            {cacheFeedback === 'cleared' && (
              <p className="mt-2 rounded-lg border border-emerald-800/70 bg-emerald-950/40 px-2.5 py-1.5 text-emerald-200">
                {t('engineSettings.clearCacheSuccess')}
              </p>
            )}
            {cacheFeedback === 'error' && (
              <p className="mt-2 rounded-lg border border-red-800/70 bg-red-950/50 px-2.5 py-1.5 text-red-200">
                {t('engineSettings.clearCacheError')}
              </p>
            )}
          </section>

          {/* Section 4: Registered Engines */}
          <section className="rounded-xl border border-stone-800 bg-stone-950/60 p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-stone-100">
                {t('engineSettings.registeredEngines')} ({availableEngines.length})
              </h3>
              <span className="text-[11px] text-stone-400">
                {t('engines.strengthRanking')}
              </span>
            </div>
            <div className="space-y-2">
              {availableEngines.map((eng) => {
                const strength = getEngineStrengthMeta(eng);
                return (
                  <div
                    key={eng.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-800 bg-stone-900/70 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-stone-100">{eng.name}</span>
                        {strength && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              strength.tier === 3
                                ? 'bg-amber-950/80 text-amber-200 border border-amber-600/40'
                                : strength.tier === 2
                                  ? 'bg-sky-950/70 text-sky-200 border border-sky-600/40'
                                  : 'bg-stone-800 text-stone-300 border border-stone-700'
                            }`}
                          >
                            {strength.emoji} {t(strength.labelKey)}
                          </span>
                        )}
                        <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-amber-300">
                          {eng.protocol}
                        </span>
                        <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300">
                          {eng.transport === 'websocket'
                            ? t('engineSettings.transportNative')
                            : eng.transport === 'worker-wasm'
                              ? 'WASM'
                              : 'JS'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-stone-400">
                        {eng.author} · {eng.license}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-1 text-[10px]">
                      {eng.capabilities.multiPV && (
                        <span className="rounded bg-sky-950/70 px-1.5 py-0.5 text-sky-300">
                          Multi-PV
                        </span>
                      )}
                      {eng.capabilities.skillLevel && (
                        <span className="rounded bg-amber-950/70 px-1.5 py-0.5 text-amber-300">
                          Skill Level
                        </span>
                      )}
                      {eng.capabilities.threads && (
                        <span className="rounded bg-emerald-950/70 px-1.5 py-0.5 text-emerald-300">
                          Threads
                        </span>
                      )}
                      {eng.capabilities.hash && (
                        <span className="rounded bg-stone-800 px-1.5 py-0.5 text-stone-300">
                          Hash
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
