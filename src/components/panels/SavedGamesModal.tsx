import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FolderOpen,
  Save,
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
  const version = useGameStore((s) => s.version);
  const board = useGameStore((s) => s.board);
  const status = useGameStore((s) => s.status);
  const metadata = useGameStore((s) => s.metadata);
  const loadTree = useGameStore((s) => s.loadTree);
  const newGame = useGameStore((s) => s.newGame);
  const setMetadata = useGameStore((s) => s.setMetadata);

  const notationFormat = useUiStore((s) => s.notationFormat);
  const [exportFormat, setExportFormat] = useState<NotationFormat>(notationFormat);

  const [titleInput, setTitleInput] = useState(() => metadata.title || '');
  const [redInput, setRedInput] = useState(() => metadata.red || t('sides.red'));
  const [blackInput, setBlackInput] = useState(() => metadata.black || t('sides.black'));

  const [pgnImportText, setPgnImportText] = useState('');
  const [fenImportText, setFenImportText] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
                  rows={10}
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
