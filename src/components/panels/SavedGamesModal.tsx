import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Film,
  FolderOpen,
  Loader2,
  Save,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  MoveTree,
  exportPgn,
  parsePgn,
  serializeFen,
  validateFen,
} from '@/core/xiangqi';
import {
  type ExportReplayGifProgress,
  ReplayExportAbortedError,
  buildReplayFilename,
  canShareFile,
  downloadBlob,
  exportReplayGif,
  formatFileSize,
} from '@/export/replayExporter';
import type {
  ReplayRangeMode,
  ReplaySizePreset,
  ReplaySpeedPreset,
} from '@/export/replayTimeline';
import type { SavedGameRecord } from '@/storage/db';
import {
  deleteSavedGame,
  listSavedGames,
  saveGameRecord,
} from '@/storage/sessionPersistence';
import { useAnalysisStore } from '@/store/analysisStore';
import { useEngineStore } from '@/store/engineStore';
import { useGameStore } from '@/store/gameStore';
import { type NotationFormat, useUiStore } from '@/store/uiStore';
import { BOARD_THEMES } from '@/themes/boardThemes';
import { PIECE_THEMES } from '@/themes/pieceThemes';
import { formatGameResultBadge } from './resultBadge';

type ModalTab = 'library' | 'export' | 'import';

interface SavedGamesModalProps {
  open: boolean;
  onClose: () => void;
}

function getResultString(status: ReturnType<typeof useGameStore.getState>['status']): string {
  if (status.state === 'checkmate' || status.state === 'stalemate') {
    return status.winner === 'red' ? '1-0' : '0-1';
  }
  if (status.state === 'draw') return '1/2-1/2';
  return '*';
}

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SavedGamesModal({ open, onClose }: SavedGamesModalProps) {
  if (!open) return null;
  return <SavedGamesModalContent onClose={onClose} />;
}

function SavedGamesModalContent({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<ModalTab>('library');
  const [games, setGames] = useState<SavedGameRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const tree = useGameStore((s) => s.tree);
  const currentNodeId = useGameStore((s) => s.currentNodeId);
  const version = useGameStore((s) => s.version);
  const board = useGameStore((s) => s.board);
  const status = useGameStore((s) => s.status);
  const metadata = useGameStore((s) => s.metadata);
  const loadTree = useGameStore((s) => s.loadTree);
  const newGame = useGameStore((s) => s.newGame);
  const setMetadata = useGameStore((s) => s.setMetadata);

  const notationFormat = useUiStore((s) => s.notationFormat);
  const boardThemeId = useUiStore((s) => s.boardThemeId);
  const pieceThemeId = useUiStore((s) => s.pieceThemeId);
  const flipped = useUiStore((s) => s.flipped);
  const showCoordinates = useUiStore((s) => s.showCoordinates);
  const [exportFormat, setExportFormat] = useState<NotationFormat>(notationFormat);

  const [gifSpeed, setGifSpeed] = useState<ReplaySpeedPreset>('normal');
  const [gifSize, setGifSize] = useState<ReplaySizePreset>('compact');
  const [gifCaptionBar, setGifCaptionBar] = useState(true);
  const [gifRange, setGifRange] = useState<ReplayRangeMode>('full');
  const [gifExporting, setGifExporting] = useState(false);
  const [gifProgress, setGifProgress] = useState<ExportReplayGifProgress | null>(null);
  const [gifError, setGifError] = useState<string | null>(null);
  const [gifArtifact, setGifArtifact] = useState<{
    blob: Blob;
    url: string;
    filename: string;
    width: number;
    height: number;
    frameCount: number;
  } | null>(null);
  const gifAbortRef = useRef<AbortController | null>(null);
  const gifUrlRef = useRef<string | null>(null);

  const [titleInput, setTitleInput] = useState(() => metadata.title || '');
  const [redInput, setRedInput] = useState(() => metadata.red || t('sides.red'));
  const [blackInput, setBlackInput] = useState(() => metadata.black || t('sides.black'));

  const [pgnImportText, setPgnImportText] = useState('');
  const [fenImportText, setFenImportText] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const clearGifArtifact = useCallback(() => {
    if (gifUrlRef.current) {
      URL.revokeObjectURL(gifUrlRef.current);
      gifUrlRef.current = null;
    }
    setGifArtifact(null);
  }, []);

  useEffect(() => {
    return () => {
      gifAbortRef.current?.abort();
      if (gifUrlRef.current) {
        URL.revokeObjectURL(gifUrlRef.current);
        gifUrlRef.current = null;
      }
    };
  }, []);

  const refreshGames = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listSavedGames();
      setGames(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void listSavedGames()
      .then((list) => {
        if (!cancelled) setGames(list);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const currentFen = useMemo(() => {
    void version;
    return serializeFen(board);
  }, [board, version]);

  const exportedPgn = useMemo(() => {
    void version;
    return exportPgn(tree, {
      format: exportFormat,
      headers: {
        Event: metadata.event || 'EngineXQ',
        Red: metadata.red || 'Red',
        Black: metadata.black || 'Black',
        Result: getResultString(status),
      },
    });
  }, [tree, version, exportFormat, metadata, status]);

  const replayLineSummary = useMemo(() => {
    void version;
    const activeLine = tree.getActiveLine(currentNodeId);
    const pathToCurrent = tree.getPathTo(currentNodeId);
    const fullMoves = Math.max(0, activeLine.length - 1);
    const toCurrentMoves = Math.max(0, pathToCurrent.length - 1);
    return {
      fullMoves,
      toCurrentMoves,
      canSelectPartial: fullMoves > 0 && toCurrentMoves > 0 && toCurrentMoves < fullMoves,
    };
  }, [tree, version, currentNodeId]);

  const canShareGif = useMemo(() => {
    if (!gifArtifact) return false;
    try {
      const file = new File([gifArtifact.blob], gifArtifact.filename, {
        type: 'image/gif',
      });
      return canShareFile(file);
    } catch {
      return false;
    }
  }, [gifArtifact]);

  const handleGenerateGif = async () => {
    if (gifExporting || replayLineSummary.fullMoves === 0) return;
    gifAbortRef.current?.abort();
    const controller = new AbortController();
    gifAbortRef.current = controller;

    setGifError(null);
    clearGifArtifact();
    setGifExporting(true);
    setGifProgress({
      phase: 'preparing',
      completedFrames: 0,
      totalFrames:
        (replayLineSummary.canSelectPartial && gifRange === 'toCurrent'
          ? replayLineSummary.toCurrentMoves
          : replayLineSummary.fullMoves) + 1,
    });

    try {
      const redName = metadata.red || t('sides.red');
      const blackName = metadata.black || t('sides.black');
      const result = await exportReplayGif(
        {
          tree,
          currentNodeId,
          range: replayLineSummary.canSelectPartial ? gifRange : 'full',
          speed: gifSpeed,
          size: gifSize,
          showCaptionBar: gifCaptionBar,
          boardTheme: BOARD_THEMES[boardThemeId],
          pieceTheme: PIECE_THEMES[pieceThemeId],
          flipped,
          showCoordinates,
          notationFormat: exportFormat,
          redName,
          blackName,
          startLabel: t('panels.startPosition'),
        },
        {
          signal: controller.signal,
          onProgress: (p) => setGifProgress(p),
        },
      );

      const filename = buildReplayFilename(metadata.title || '', redName, blackName);
      const url = URL.createObjectURL(result.blob);
      gifUrlRef.current = url;
      setGifArtifact({
        blob: result.blob,
        url,
        filename,
        width: result.width,
        height: result.height,
        frameCount: result.frameCount,
      });
      downloadBlob(result.blob, filename);
    } catch (err) {
      if (!(err instanceof ReplayExportAbortedError)) {
        setGifError(err instanceof Error ? err.message : t('storage.gif.error'));
      }
    } finally {
      if (gifAbortRef.current === controller) {
        gifAbortRef.current = null;
      }
      setGifExporting(false);
    }
  };

  const handleCancelGif = () => {
    gifAbortRef.current?.abort();
  };

  const handleShareGif = async () => {
    if (!gifArtifact) return;
    try {
      const file = new File([gifArtifact.blob], gifArtifact.filename, {
        type: 'image/gif',
      });
      await navigator.share({
        files: [file],
        title: metadata.title || `${metadata.red || t('sides.red')} vs ${metadata.black || t('sides.black')}`,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setGifError(t('storage.gif.shareFailed'));
    }
  };

  const copyToClipboard = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setFeedback({ kind: 'err', text: t('storage.copyFailed') });
    }
  };

  const handleSaveCurrent = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = Date.now();
    const redName = redInput.trim() || t('sides.red');
    const blackName = blackInput.trim() || t('sides.black');
    const title =
      titleInput.trim() ||
      `${redName} vs ${blackName} (${new Date(now).toLocaleDateString()})`;

    setMetadata({ title, red: redName, black: blackName });

    const result = getResultString(status);
    const pgn = exportPgn(tree, {
      format: notationFormat,
      headers: {
        Event: metadata.event || 'EngineXQ',
        Red: redName,
        Black: blackName,
        Result: result,
      },
    });

    const mainLine = tree.getMainLine();
    const record: SavedGameRecord = {
      id: `game-${now}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      event: metadata.event || 'EngineXQ',
      red: redName,
      black: blackName,
      result,
      initialFen: tree.getRoot().fen,
      pgn,
      tree: tree.serialize(),
      plyCount: Math.max(0, mainLine.length - 1),
      createdAt: now,
      updatedAt: now,
    };

    await saveGameRecord(record);
    setTitleInput('');
    setFeedback({ kind: 'ok', text: t('storage.savedSuccess') });
    await refreshGames();
  };

  const resetTransientStateForLoad = () => {
    const engine = useEngineStore.getState();
    engine.setMvmPlaying(false);
    void engine.cancelSearch();
    engine.clearEngineError();
    useAnalysisStore.getState().clearReview();
  };

  const handleLoadGame = (record: SavedGameRecord) => {
    resetTransientStateForLoad();
    const restored = MoveTree.deserialize(record.tree);
    loadTree(restored, {
      title: record.title,
      event: record.event,
      red: record.red,
      black: record.black,
    });
    onClose();
  };

  const handleDeleteGame = async (id: string) => {
    await deleteSavedGame(id);
    await refreshGames();
  };

  const handleImportPgn = () => {
    setFeedback(null);
    const raw = pgnImportText.trim();
    if (!raw) return;
    try {
      const parsed = parsePgn(raw);
      resetTransientStateForLoad();
      loadTree(parsed.tree, {
        title: parsed.headers.Event || '',
        event: parsed.headers.Event || 'EngineXQ',
        red: parsed.headers.Red || t('sides.red'),
        black: parsed.headers.Black || t('sides.black'),
      });
      setPgnImportText('');
      onClose();
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : t('storage.importPgnError'),
      });
    }
  };

  const handleImportFen = () => {
    setFeedback(null);
    const raw = fenImportText.trim();
    if (!raw) return;
    const validation = validateFen(raw);
    if (!validation.valid) {
      setFeedback({
        kind: 'err',
        text: validation.errors[0]?.message ?? t('storage.importFenError'),
      });
      return;
    }
    resetTransientStateForLoad();
    newGame(raw);
    setFenImportText('');
    onClose();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setPgnImportText(text);
    e.target.value = '';
  };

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
            <FolderOpen className="h-5 w-5 text-amber-400" />
            <h2 className="text-base font-bold">{t('storage.modalTitle')}</h2>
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

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1 border-b border-stone-800 bg-stone-950/60 p-1.5 text-xs font-semibold sm:text-sm">
          {(['library', 'export', 'import'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTab(key);
                setFeedback(null);
              }}
              className={`rounded-lg py-2 transition ${
                tab === key
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'text-stone-400 hover:bg-stone-800/70 hover:text-stone-200'
              }`}
            >
              {t(`storage.tabs.${key}`)}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {feedback && (
            <div
              className={`mb-3 rounded-lg border px-3 py-2 text-xs font-medium ${
                feedback.kind === 'ok'
                  ? 'border-emerald-600/60 bg-emerald-950/60 text-emerald-200'
                  : 'border-red-600/60 bg-red-950/60 text-red-200'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {tab === 'library' && (
            <div className="flex flex-col gap-4">
              {/* Save Current Game Form */}
              <form
                onSubmit={(e) => void handleSaveCurrent(e)}
                className="rounded-xl border border-stone-800 bg-stone-950/60 p-3"
              >
                <h3 className="mb-2.5 text-xs font-semibold tracking-wider text-stone-400 uppercase">
                  {t('storage.saveCurrentTitle')}
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={titleInput}
                    onChange={(e) => setTitleInput(e.target.value)}
                    placeholder={t('storage.gameTitlePlaceholder')}
                    className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-sm text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none sm:col-span-3"
                  />
                  <input
                    type="text"
                    value={redInput}
                    onChange={(e) => setRedInput(e.target.value)}
                    placeholder={t('sides.red')}
                    className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-sm text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={blackInput}
                    onChange={(e) => setBlackInput(e.target.value)}
                    placeholder={t('sides.black')}
                    className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-sm text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-amber-500"
                  >
                    <Save className="h-4 w-4" />
                    <span>{t('storage.saveGame')}</span>
                  </button>
                </div>
              </form>

              {/* Saved Games List */}
              <div>
                <h3 className="mb-2 text-xs font-semibold tracking-wider text-stone-400 uppercase">
                  {t('storage.savedListTitle')} ({games.length})
                </h3>
                {loading ? (
                  <p className="py-6 text-center text-xs text-stone-500">...</p>
                ) : games.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-stone-800 py-8 text-center text-xs text-stone-500">
                    {t('storage.noSavedGames')}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {games.map((g) => {
                      const resBadge = formatGameResultBadge(g.result, t);
                      return (
                        <div
                          key={g.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-800 bg-stone-950/50 px-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-stone-100">
                              {g.title}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-stone-400">
                              <span>
                                {g.red} vs {g.black}
                              </span>
                              <span>·</span>
                              <span>{t('status.totalPlies', { count: g.plyCount })}</span>
                              <span>·</span>
                              <span>{new Date(g.updatedAt).toLocaleString()}</span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${resBadge.className}`}
                              >
                                {resBadge.text}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleLoadGame(g)}
                              className="rounded-lg bg-amber-600/90 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-500"
                            >
                              {t('storage.load')}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                downloadTextFile(
                                  `${g.title.replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]+/g, '_')}.pgn`,
                                  g.pgn,
                                )
                              }
                              title={t('storage.downloadPgn')}
                              className="rounded-lg border border-stone-700 bg-stone-800 p-1.5 text-stone-300 transition hover:bg-stone-700 hover:text-white"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteGame(g.id)}
                              title={t('storage.delete')}
                              className="rounded-lg border border-stone-700 bg-stone-800 p-1.5 text-red-400 transition hover:bg-red-950/60 hover:text-red-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'export' && (
            <div className="flex flex-col gap-4">
              {/* Current FEN */}
              <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wider text-stone-400 uppercase">
                    {t('storage.currentFen')}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyToClipboard('fen', currentFen)}
                    className="flex items-center gap-1 rounded-md border border-stone-700 bg-stone-800 px-2 py-1 text-xs text-stone-200 transition hover:bg-stone-700"
                  >
                    {copiedKey === 'fen' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{t(copiedKey === 'fen' ? 'storage.copied' : 'storage.copy')}</span>
                  </button>
                </div>
                <input
                  type="text"
                  readOnly
                  value={currentFen}
                  className="w-full rounded-lg border border-stone-800 bg-stone-900 px-2.5 py-1.5 font-mono text-xs text-amber-200 focus:outline-none"
                />
              </div>

              {/* Replay Animation (GIF) Export */}
              <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Film className="h-3.5 w-3.5 text-amber-400" />
                    <span className="text-xs font-semibold tracking-wider text-stone-400 uppercase">
                      {t('storage.gif.title')}
                    </span>
                  </div>
                  <span className="text-[11px] text-stone-500">
                    {t('storage.gif.inheritsTheme')}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
                  {/* Speed */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-stone-400">{t('storage.gif.speedLabel')}</span>
                    <div className="inline-flex rounded-lg border border-stone-700 bg-stone-900 p-0.5">
                      {(['fast', 'normal', 'slow'] as const).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={gifExporting}
                          onClick={() => {
                            setGifSpeed(preset);
                            setGifError(null);
                            clearGifArtifact();
                          }}
                          className={`rounded px-2 py-0.5 transition disabled:opacity-50 ${
                            gifSpeed === preset
                              ? 'bg-amber-600 text-white'
                              : 'text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          {t(`storage.gif.speed.${preset}`)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Size */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-stone-400">{t('storage.gif.sizeLabel')}</span>
                    <div className="inline-flex rounded-lg border border-stone-700 bg-stone-900 p-0.5">
                      {(['compact', 'hd'] as const).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={gifExporting}
                          onClick={() => {
                            setGifSize(preset);
                            setGifError(null);
                            clearGifArtifact();
                          }}
                          className={`rounded px-2 py-0.5 transition disabled:opacity-50 ${
                            gifSize === preset
                              ? 'bg-amber-600 text-white'
                              : 'text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          {t(`storage.gif.size.${preset}`)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Caption Bar */}
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-stone-300 select-none">
                    <input
                      type="checkbox"
                      checked={gifCaptionBar}
                      disabled={gifExporting}
                      onChange={(e) => {
                        setGifCaptionBar(e.target.checked);
                        setGifError(null);
                        clearGifArtifact();
                      }}
                      className="h-3.5 w-3.5 rounded border-stone-600 bg-stone-900 accent-amber-500"
                    />
                    <span>{t('storage.gif.captionBar')}</span>
                  </label>
                </div>

                {/* Partial range selector when cursor is mid-line */}
                {replayLineSummary.canSelectPartial && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-stone-400">{t('storage.gif.rangeLabel')}</span>
                    <div className="inline-flex rounded-lg border border-stone-700 bg-stone-900 p-0.5">
                      <button
                        type="button"
                        disabled={gifExporting}
                        onClick={() => {
                          setGifRange('full');
                          setGifError(null);
                          clearGifArtifact();
                        }}
                        className={`rounded px-2 py-0.5 transition disabled:opacity-50 ${
                          gifRange === 'full'
                            ? 'bg-amber-600 text-white'
                            : 'text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        {t('storage.gif.rangeFull', { count: replayLineSummary.fullMoves })}
                      </button>
                      <button
                        type="button"
                        disabled={gifExporting}
                        onClick={() => {
                          setGifRange('toCurrent');
                          setGifError(null);
                          clearGifArtifact();
                        }}
                        className={`rounded px-2 py-0.5 transition disabled:opacity-50 ${
                          gifRange === 'toCurrent'
                            ? 'bg-amber-600 text-white'
                            : 'text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        {t('storage.gif.rangeToCurrent', {
                          count: replayLineSummary.toCurrentMoves,
                        })}
                      </button>
                    </div>
                  </div>
                )}

                {/* Action / Progress row (fixed height to prevent layout jitter) */}
                <div className="mt-3 flex min-h-9 flex-wrap items-center justify-between gap-2">
                  {gifExporting && gifProgress ? (
                    <div className="flex w-full items-center gap-2.5">
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-400" />
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex items-center justify-between text-[11px] text-stone-300">
                          <span>
                            {gifProgress.phase === 'preparing'
                              ? t('storage.gif.preparing')
                              : t('storage.gif.encoding', {
                                  done: gifProgress.completedFrames,
                                  total: gifProgress.totalFrames,
                                })}
                          </span>
                          <span className="font-mono text-stone-400">
                            {Math.round(
                              (gifProgress.completedFrames /
                                Math.max(1, gifProgress.totalFrames)) *
                                100,
                            )}
                            %
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-800">
                          <div
                            className="h-full bg-amber-500 transition-[width] duration-100"
                            style={{
                              width: `${Math.round(
                                (gifProgress.completedFrames /
                                  Math.max(1, gifProgress.totalFrames)) *
                                  100,
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleCancelGif}
                        className="shrink-0 rounded-md border border-stone-700 bg-stone-800 px-2.5 py-1 text-xs text-stone-200 transition hover:bg-stone-700"
                      >
                        {t('storage.gif.cancel')}
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="text-xs text-stone-500">
                        {replayLineSummary.fullMoves === 0
                          ? t('storage.gif.needMoves')
                          : t('storage.gif.readyHint', {
                              count:
                                replayLineSummary.canSelectPartial && gifRange === 'toCurrent'
                                  ? replayLineSummary.toCurrentMoves
                                  : replayLineSummary.fullMoves,
                            })}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleGenerateGif()}
                        disabled={replayLineSummary.fullMoves === 0}
                        className="flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Film className="h-3.5 w-3.5" />
                        <span>{t('storage.gif.generate')}</span>
                      </button>
                    </>
                  )}
                </div>

                {gifError && (
                  <div className="mt-2 rounded-lg border border-red-600/60 bg-red-950/60 px-2.5 py-1.5 text-xs text-red-200">
                    {gifError}
                  </div>
                )}

                {gifArtifact && !gifExporting && (
                  <div className="mt-3 flex flex-col gap-2.5 rounded-lg border border-stone-800 bg-stone-900/80 p-2.5 sm:flex-row sm:items-center">
                    <img
                      src={gifArtifact.url}
                      alt={t('storage.gif.previewAlt')}
                      className="mx-auto max-h-40 w-auto rounded border border-stone-700 object-contain sm:mx-0"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <div className="text-xs text-stone-300">
                        <div className="truncate font-medium text-stone-100">
                          {gifArtifact.filename}
                        </div>
                        <div className="mt-0.5 text-[11px] text-stone-400">
                          {formatFileSize(gifArtifact.blob.size)} · {gifArtifact.width}×
                          {gifArtifact.height} ·{' '}
                          {t('storage.gif.frameCount', { count: gifArtifact.frameCount })}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => downloadBlob(gifArtifact.blob, gifArtifact.filename)}
                          className="flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-amber-500"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>{t('storage.gif.download')}</span>
                        </button>
                        {canShareGif && (
                          <button
                            type="button"
                            onClick={() => void handleShareGif()}
                            className="flex items-center gap-1 rounded-md border border-stone-700 bg-stone-800 px-2.5 py-1 text-xs text-stone-200 transition hover:bg-stone-700"
                          >
                            <Share2 className="h-3.5 w-3.5" />
                            <span>{t('storage.gif.share')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* PGN Export */}
              <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold tracking-wider text-stone-400 uppercase">
                    PGN
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-lg border border-stone-700 bg-stone-900 p-0.5 text-xs">
                      {(['traditional', 'iccs'] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setExportFormat(fmt)}
                          className={`rounded px-2 py-0.5 transition ${
                            exportFormat === fmt
                              ? 'bg-amber-600 text-white'
                              : 'text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          {t(`notation.${fmt}`)}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyToClipboard('pgn', exportedPgn)}
                      className="flex items-center gap-1 rounded-md border border-stone-700 bg-stone-800 px-2.5 py-1 text-xs text-stone-200 transition hover:bg-stone-700"
                    >
                      {copiedKey === 'pgn' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{t(copiedKey === 'pgn' ? 'storage.copied' : 'storage.copy')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `enginexq-${new Date().toISOString().slice(0, 10)}.pgn`,
                          exportedPgn,
                        )
                      }
                      className="flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-amber-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{t('storage.downloadPgn')}</span>
                    </button>
                  </div>
                </div>
                <textarea
                  readOnly
                  rows={8}
                  value={exportedPgn}
                  className="w-full rounded-lg border border-stone-800 bg-stone-900 p-2.5 font-mono text-xs text-stone-200 focus:outline-none"
                />
              </div>
            </div>
          )}

          {tab === 'import' && (
            <div className="flex flex-col gap-4">
              {/* PGN Import */}
              <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wider text-stone-400 uppercase">
                    {t('storage.importPgnTitle')}
                  </span>
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pgn,.txt"
                      onChange={(e) => void handleFileUpload(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-1 rounded-md border border-stone-700 bg-stone-800 px-2.5 py-1 text-xs text-stone-200 transition hover:bg-stone-700"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{t('storage.uploadFile')}</span>
                    </button>
                  </div>
                </div>
                <textarea
                  rows={7}
                  value={pgnImportText}
                  onChange={(e) => setPgnImportText(e.target.value)}
                  placeholder={t('storage.importPgnPlaceholder')}
                  className="w-full rounded-lg border border-stone-700 bg-stone-900 p-2.5 font-mono text-xs text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                />
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={handleImportPgn}
                    disabled={!pgnImportText.trim()}
                    className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-500 disabled:opacity-40"
                  >
                    {t('storage.importPgnAction')}
                  </button>
                </div>
              </div>

              {/* FEN Import */}
              <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-3">
                <div className="mb-2 text-xs font-semibold tracking-wider text-stone-400 uppercase">
                  {t('storage.importFenTitle')}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={fenImportText}
                    onChange={(e) => setFenImportText(e.target.value)}
                    placeholder="rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1"
                    className="min-w-0 flex-1 rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 font-mono text-xs text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleImportFen}
                    disabled={!fenImportText.trim()}
                    className="shrink-0 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-500 disabled:opacity-40"
                  >
                    {t('storage.loadFen')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
