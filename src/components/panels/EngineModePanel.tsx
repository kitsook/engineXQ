import { AlertCircle, Bot, Cpu, Loader2, Pause, Play, SkipForward, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  DIFFICULTY_LIST,
  type CustomDifficultyConfig,
  type DifficultyPresetId,
  type EngineDescriptor,
} from '@/engines';
import { type GameMode, useEngineStore } from '@/store/engineStore';
import { useGameStore } from '@/store/gameStore';
import { useUiStore } from '@/store/uiStore';

const DELAY_OPTIONS = [300, 650, 1200, 2200] as const;
const NODE_LIMIT_OPTIONS = [
  { value: 0, labelKey: 'engines.unlimited' },
  { value: 1_000, label: '1k' },
  { value: 5_000, label: '5k' },
  { value: 20_000, label: '20k' },
  { value: 100_000, label: '100k' },
  { value: 500_000, label: '500k' },
  { value: 2_000_000, label: '2M' },
] as const;
const HASH_OPTIONS = [16, 32, 64, 128, 256, 512] as const;

export function EngineModePanel() {
  const { t } = useTranslation();

  const gameMode = useEngineStore((s) => s.gameMode);
  const humanSide = useEngineStore((s) => s.humanSide);
  const redEngineId = useEngineStore((s) => s.redEngineId);
  const redDifficulty = useEngineStore((s) => s.redDifficulty);
  const redCustomDifficulty = useEngineStore((s) => s.redCustomDifficulty);
  const blackEngineId = useEngineStore((s) => s.blackEngineId);
  const blackDifficulty = useEngineStore((s) => s.blackDifficulty);
  const blackCustomDifficulty = useEngineStore((s) => s.blackCustomDifficulty);
  const availableEngines = useEngineStore((s) => s.availableEngines);
  const mvmPlaying = useEngineStore((s) => s.mvmPlaying);
  const mvmDelayMs = useEngineStore((s) => s.mvmDelayMs);
  const isThinking = useEngineStore((s) => s.isThinking);
  const activeInfo = useEngineStore((s) => s.activeInfo);
  const initProgress = useEngineStore((s) => s.initProgress);
  const engineError = useEngineStore((s) => s.engineError);

  const setGameMode = useEngineStore((s) => s.setGameMode);
  const setHumanSide = useEngineStore((s) => s.setHumanSide);
  const setSideEngine = useEngineStore((s) => s.setSideEngine);
  const setSideDifficulty = useEngineStore((s) => s.setSideDifficulty);
  const setSideCustomDifficulty = useEngineStore((s) => s.setSideCustomDifficulty);
  const setMvmPlaying = useEngineStore((s) => s.setMvmPlaying);
  const setMvmDelayMs = useEngineStore((s) => s.setMvmDelayMs);
  const requestMachineMove = useEngineStore((s) => s.requestMachineMove);
  const fallbackToWukong = useEngineStore((s) => s.fallbackToWukong);

  const statusState = useGameStore((s) => s.status.state);
  const setFlipped = useUiStore((s) => s.setFlipped);

  const findEngine = (id: string): EngineDescriptor | undefined =>
    availableEngines.find((e) => e.id === id);

  const aiSide = humanSide === 'red' ? 'black' : 'red';
  const aiEngineId = aiSide === 'red' ? redEngineId : blackEngineId;
  const aiDifficulty = aiSide === 'red' ? redDifficulty : blackDifficulty;
  const aiCustomDifficulty = aiSide === 'red' ? redCustomDifficulty : blackCustomDifficulty;

  const renderCustomControls = (
    side: 'red' | 'black',
    engineId: string,
    cfg: CustomDifficultyConfig,
    borderClass = 'border-stone-800',
  ) => {
    const desc = findEngine(engineId);
    const caps = desc?.capabilities;
    const maxDepth = caps?.maxDepth ?? 20;
    const displayDepth = Math.min(cfg.depth, maxDepth);
    const maxTimeMs = engineId === 'wukong-js' ? 5000 : 10000;
    const displayTimeMs = Math.min(cfg.movetimeMs, maxTimeMs);
    const sideLabel = t(side === 'red' ? 'sides.red' : 'sides.black');

    return (
      <div
        className={`space-y-2 rounded-md border ${borderClass} bg-stone-900/70 p-2 text-[11px] text-stone-300`}
      >
        {/* Depth & Think Time (supported by all engines) */}
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1">
            <span>
              {t('engines.depth')}: <strong className="text-amber-300">{displayDepth}</strong>
            </span>
            <input
              type="range"
              min={1}
              max={maxDepth}
              aria-label={`${sideLabel} ${t('engines.depth')}`}
              value={displayDepth}
              onChange={(e) => setSideCustomDifficulty(side, { depth: Number(e.target.value) })}
              className="accent-amber-500"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span>
              {t('engines.thinkTime')}:{' '}
              <strong className="text-amber-300">{(displayTimeMs / 1000).toFixed(1)}s</strong>
            </span>
            <input
              type="range"
              min={200}
              max={maxTimeMs}
              step={100}
              aria-label={`${sideLabel} ${t('engines.thinkTime')}`}
              value={displayTimeMs}
              onChange={(e) =>
                setSideCustomDifficulty(side, { movetimeMs: Number(e.target.value) })
              }
              className="accent-amber-500"
            />
          </label>
        </div>

        {/* Wukong-specific: Move Randomness (noiseCp) */}
        {caps?.noiseCp && (
          <label className="flex flex-col gap-1">
            <span>
              {t('engines.randomness')}:{' '}
              <strong className="text-amber-300">
                {cfg.noiseCp === 0 ? '0' : `${cfg.noiseCp} cp`}
              </strong>
            </span>
            <input
              type="range"
              min={0}
              max={250}
              step={10}
              aria-label={`${sideLabel} ${t('engines.randomness')}`}
              value={cfg.noiseCp}
              onChange={(e) => setSideCustomDifficulty(side, { noiseCp: Number(e.target.value) })}
              className="accent-amber-500"
            />
          </label>
        )}

        {/* Native UCI engines with Skill Level (e.g., Fairy-Stockfish) */}
        {caps?.skillLevel && (
          <label className="flex flex-col gap-1">
            <span>
              {t('engines.skillLevel')}:{' '}
              <strong className="text-amber-300">{cfg.skillLevel}</strong>
            </span>
            <input
              type="range"
              min={0}
              max={20}
              aria-label={`${sideLabel} ${t('engines.skillLevel')}`}
              value={cfg.skillLevel}
              onChange={(e) =>
                setSideCustomDifficulty(side, { skillLevel: Number(e.target.value) })
              }
              className="accent-amber-500"
            />
          </label>
        )}

        {/* Pikafish / UCI specific: Node Limit, per-side Threads & Hash */}
        {(caps?.nodesLimit || caps?.threads || caps?.hash) && (
          <div className="grid grid-cols-3 gap-1.5">
            {caps?.nodesLimit && (
              <label className="flex flex-col gap-0.5">
                <span className="truncate text-[10px] text-stone-400">
                  {t('engines.nodesLimit')}
                </span>
                <select
                  aria-label={`${sideLabel} ${t('engines.nodesLimit')}`}
                  value={cfg.nodesLimit}
                  onChange={(e) =>
                    setSideCustomDifficulty(side, { nodesLimit: Number(e.target.value) })
                  }
                  className="rounded border border-stone-700 bg-stone-950 px-1.5 py-1 text-[11px] text-stone-100 focus:border-amber-500 focus:outline-none"
                >
                  {NODE_LIMIT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {'labelKey' in opt ? t(opt.labelKey) : opt.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {caps?.threads && (
              <label className="flex flex-col gap-0.5">
                <span className="truncate text-[10px] text-stone-400">
                  {t('engines.threadsShort')}
                </span>
                <select
                  aria-label={`${sideLabel} ${t('engines.threadsShort')}`}
                  value={cfg.threads}
                  onChange={(e) =>
                    setSideCustomDifficulty(side, { threads: Number(e.target.value) })
                  }
                  className="rounded border border-stone-700 bg-stone-950 px-1.5 py-1 text-[11px] text-stone-100 focus:border-amber-500 focus:outline-none"
                >
                  {[1, 2, 3, 4, 6, 8].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {caps?.hash && (
              <label className="flex flex-col gap-0.5">
                <span className="truncate text-[10px] text-stone-400">
                  {t('engines.hashShort')}
                </span>
                <select
                  aria-label={`${sideLabel} ${t('engines.hashShort')}`}
                  value={cfg.hashMb}
                  onChange={(e) =>
                    setSideCustomDifficulty(side, { hashMb: Number(e.target.value) })
                  }
                  className="rounded border border-stone-700 bg-stone-950 px-1.5 py-1 text-[11px] text-stone-100 focus:border-amber-500 focus:outline-none"
                >
                  {HASH_OPTIONS.map((mb) => (
                    <option key={mb} value={mb}>
                      {mb}M
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </div>
    );
  };

  const handleSelectHumanSide = (side: 'red' | 'black') => {
    setHumanSide(side);
    setFlipped(side === 'black');
  };

  const modes: { id: GameMode; labelKey: string; icon: React.ReactNode }[] = [
    { id: 'hvh', labelKey: 'modes.hvhShort', icon: <Users className="h-3.5 w-3.5" /> },
    { id: 'hvm', labelKey: 'modes.hvmShort', icon: <Bot className="h-3.5 w-3.5" /> },
    { id: 'mvm', labelKey: 'modes.mvmShort', icon: <Cpu className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="flex flex-col gap-2">
      {/* Mode Switcher */}
      <div className="grid grid-cols-3 gap-1 rounded-lg border border-stone-800 bg-stone-950/80 p-1 text-xs font-semibold">
        {modes.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setGameMode(m.id)}
            className={`flex items-center justify-center gap-1 rounded-md py-1.5 transition ${
              gameMode === m.id
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-stone-400 hover:bg-stone-800/70 hover:text-stone-200'
            }`}
          >
            {m.icon}
            <span className="truncate">{t(m.labelKey)}</span>
          </button>
        ))}
      </div>

      {/* Human vs Machine Settings */}
      {gameMode === 'hvm' && (
        <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/50 p-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-stone-400">{t('engines.yourSide')}</span>
            <div className="inline-flex rounded-md border border-stone-700 bg-stone-900 p-0.5">
              <button
                type="button"
                onClick={() => handleSelectHumanSide('red')}
                className={`rounded px-2.5 py-0.5 font-semibold transition ${
                  humanSide === 'red'
                    ? 'bg-red-700 text-white'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                {t('sides.red')}
              </button>
              <button
                type="button"
                onClick={() => handleSelectHumanSide('black')}
                className={`rounded px-2.5 py-0.5 font-semibold transition ${
                  humanSide === 'black'
                    ? 'bg-stone-700 text-white'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                {t('sides.black')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <select
              aria-label={t('engines.selectEngine')}
              value={aiEngineId}
              onChange={(e) => setSideEngine(aiSide, e.target.value)}
              className="rounded-md border border-stone-700 bg-stone-900 px-2 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
            >
              {availableEngines.map((eng) => (
                <option key={eng.id} value={eng.id}>
                  {eng.name}
                </option>
              ))}
            </select>

            <select
              aria-label={t('engines.selectDifficulty')}
              value={aiDifficulty}
              onChange={(e) => setSideDifficulty(aiSide, e.target.value as DifficultyPresetId)}
              className="rounded-md border border-stone-700 bg-stone-900 px-2 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
            >
              {DIFFICULTY_LIST.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {t(preset.labelKey)}
                </option>
              ))}
            </select>
          </div>

          {aiDifficulty === 'custom' &&
            renderCustomControls(aiSide, aiEngineId, aiCustomDifficulty)}
        </div>
      )}

      {/* Machine vs Machine Settings */}
      {gameMode === 'mvm' && (
        <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/50 p-2 text-xs">
          {/* Red AI */}
          <div className="grid grid-cols-[2.7rem_1fr_1fr] items-center gap-1.5">
            <span className="font-semibold text-red-300">{t('sides.red')}</span>
            <select
              aria-label={`${t('sides.red')} ${t('engines.selectEngine')}`}
              value={redEngineId}
              onChange={(e) => setSideEngine('red', e.target.value)}
              className="rounded-md border border-stone-700 bg-stone-900 px-1.5 py-1 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
            >
              {availableEngines.map((eng) => (
                <option key={eng.id} value={eng.id}>
                  {eng.name}
                </option>
              ))}
            </select>
            <select
              aria-label={`${t('sides.red')} ${t('engines.selectDifficulty')}`}
              value={redDifficulty}
              onChange={(e) => setSideDifficulty('red', e.target.value as DifficultyPresetId)}
              className="rounded-md border border-stone-700 bg-stone-900 px-1.5 py-1 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
            >
              {DIFFICULTY_LIST.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {t(preset.labelKey)}
                </option>
              ))}
            </select>
          </div>
          {redDifficulty === 'custom' &&
            renderCustomControls('red', redEngineId, redCustomDifficulty, 'border-red-900/60')}

          {/* Black AI */}
          <div className="grid grid-cols-[2.7rem_1fr_1fr] items-center gap-1.5">
            <span className="font-semibold text-stone-300">{t('sides.black')}</span>
            <select
              aria-label={`${t('sides.black')} ${t('engines.selectEngine')}`}
              value={blackEngineId}
              onChange={(e) => setSideEngine('black', e.target.value)}
              className="rounded-md border border-stone-700 bg-stone-900 px-1.5 py-1 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
            >
              {availableEngines.map((eng) => (
                <option key={eng.id} value={eng.id}>
                  {eng.name}
                </option>
              ))}
            </select>
            <select
              aria-label={`${t('sides.black')} ${t('engines.selectDifficulty')}`}
              value={blackDifficulty}
              onChange={(e) => setSideDifficulty('black', e.target.value as DifficultyPresetId)}
              className="rounded-md border border-stone-700 bg-stone-900 px-1.5 py-1 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
            >
              {DIFFICULTY_LIST.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {t(preset.labelKey)}
                </option>
              ))}
            </select>
          </div>
          {blackDifficulty === 'custom' &&
            renderCustomControls('black', blackEngineId, blackCustomDifficulty, 'border-stone-700')}

          {/* Playback Controls */}
          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={statusState !== 'ongoing'}
              onClick={() => setMvmPlaying(!mvmPlaying)}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-semibold text-white transition disabled:opacity-40 ${
                mvmPlaying
                  ? 'bg-amber-600 hover:bg-amber-500'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              {mvmPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{t(mvmPlaying ? 'engines.pause' : 'engines.play')}</span>
            </button>

            <button
              type="button"
              disabled={mvmPlaying || isThinking || statusState !== 'ongoing'}
              onClick={() => void requestMachineMove()}
              className="flex items-center justify-center gap-1 rounded-md border border-stone-700 bg-stone-800 px-2.5 py-1.5 font-medium text-stone-200 hover:bg-stone-700 disabled:opacity-40"
              title={t('engines.stepMove')}
            >
              <SkipForward className="h-3.5 w-3.5" />
              <span>{t('engines.stepMove')}</span>
            </button>

            <select
              aria-label={t('engines.moveDelay')}
              value={mvmDelayMs}
              onChange={(e) => setMvmDelayMs(Number(e.target.value))}
              className="rounded-md border border-stone-700 bg-stone-900 px-1.5 py-1.5 font-mono text-[11px] text-stone-200 focus:border-amber-500 focus:outline-none"
            >
              {DELAY_OPTIONS.map((ms) => (
                <option key={ms} value={ms}>
                  {(ms / 1000).toFixed(1)}s
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Engine Loading / NNUE Download Progress */}
      {initProgress && initProgress.stage !== 'ready' && (
        <div className="flex items-center gap-2 rounded-lg border border-sky-700/60 bg-sky-950/40 px-2.5 py-1.5 text-xs text-sky-200">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span className="truncate">
            {initProgress.stage === 'downloading-nnue' && initProgress.totalBytes
              ? `${t('engines.downloadingNnue')} (${(initProgress.loadedBytes! / 1048576).toFixed(1)} / ${(initProgress.totalBytes / 1048576).toFixed(1)} MB)`
              : t('engines.loadingEngine')}
          </span>
        </div>
      )}

      {/* Live Thinking Status */}
      {isThinking && !initProgress && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-700/50 bg-amber-950/35 px-2.5 py-1.5 text-xs text-amber-200">
          <span className="flex items-center gap-1.5 font-medium">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
            <span>{t('engines.thinking')}</span>
          </span>
          {activeInfo?.depth !== undefined && (
            <span className="font-mono text-[11px] opacity-85">
              d{activeInfo.depth}
              {activeInfo.nodes ? ` · ${activeInfo.nodes.toLocaleString()}n` : ''}
            </span>
          )}
        </div>
      )}

      {/* Engine Error / Missing Pikafish Assets Helper */}
      {engineError && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-red-700/60 bg-red-950/50 p-2.5 text-xs text-red-200">
          <div className="flex items-start gap-1.5">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>
              {engineError.code === 'ASSETS_MISSING'
                ? t('engines.pikafishAssetsMissing')
                : engineError.message}
            </span>
          </div>
          {engineError.engineId !== 'wukong-js' && (
            <button
              type="button"
              onClick={fallbackToWukong}
              className="self-start rounded-md border border-amber-500/60 bg-amber-700/50 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-600/60"
            >
              {t('engines.switchToWukong')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
