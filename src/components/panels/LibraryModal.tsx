import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bot,
  Loader2,
  Search,
  Shuffle,
  Swords,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  LIBRARY_CATEGORY_ORDER,
  type LibraryCatalog,
  type LibraryCategoryId,
  type LibraryItem,
  type LibraryPackMeta,
} from '@/library/types';
import {
  loadLibraryCatalog,
  loadLibraryPack,
} from '@/library/libraryLoader';

interface LibraryModalProps {
  open: boolean;
  onClose: () => void;
  onStudyItem: (item: LibraryItem) => void;
  onPlayAiItem: (item: LibraryItem) => void;
}

const PAGE_SIZE = 60;
const QUICK_MATCH_FILTERS = [
  '許銀川',
  '呂欽',
  '胡榮華',
  '趙國榮',
  '李來群',
  '楊官璘',
  '五羊杯',
  '象甲',
  '銀荔杯',
  '世界盃',
];

function formatResultLabel(
  result: string,
  t: (key: string) => string,
): { text: string; className: string } {
  if (result === '1-0') {
    return {
      text: `1-0 · ${t('library.resultRedWin')}`,
      className: 'border-red-700/60 bg-red-950/60 text-red-200',
    };
  }
  if (result === '0-1') {
    return {
      text: `0-1 · ${t('library.resultBlackWin')}`,
      className: 'border-sky-700/60 bg-sky-950/60 text-sky-200',
    };
  }
  if (result === '1/2-1/2') {
    return {
      text: `½-½ · ${t('library.resultDraw')}`,
      className: 'border-stone-600 bg-stone-800 text-stone-200',
    };
  }
  return {
    text: t('library.resultUnknown'),
    className: 'border-stone-700 bg-stone-900 text-stone-400',
  };
}

function getItemDisplayTitle(item: LibraryItem): string {
  if (item.title) return item.title;
  if (item.red || item.black) {
    return `${item.red || '?'} vs ${item.black || '?'}`;
  }
  return item.ecco ? `ECCO ${item.ecco}` : item.id;
}

export function LibraryModal({
  open,
  onClose,
  onStudyItem,
  onPlayAiItem,
}: LibraryModalProps) {
  const { t } = useTranslation();

  const [catalog, setCatalog] = useState<LibraryCatalog | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [activeCategory, setActiveCategory] = useState<LibraryCategoryId>('checkmate');
  const [activePackId, setActivePackId] = useState<string | null>(null);

  const [items, setItems] = useState<LibraryItem[]>([]);
  const [packLoading, setPackLoading] = useState(false);
  const [packError, setPackError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [positionFilter, setPositionFilter] = useState<'all' | 'custom' | 'full'>('all');
  const [turnFilter, setTurnFilter] = useState<'all' | 'red' | 'black'>('all');
  const [resultFilter, setResultFilter] = useState<'all' | '1-0' | '0-1' | '1/2-1/2'>('all');
  const [eccoFilter, setEccoFilter] = useState<string>('all');
  const [subgroupFilter, setSubgroupFilter] = useState<string>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [pickedRandomId, setPickedRandomId] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Load catalog on first open
  useEffect(() => {
    if (!open || catalog) return;
    let cancelled = false;
    setCatalogLoading(true);
    setCatalogError(null);
    loadLibraryCatalog()
      .then((cat) => {
        if (cancelled) return;
        setCatalog(cat);
      })
      .catch((err) => {
        if (cancelled) return;
        setCatalogError(err instanceof Error ? err.message : t('library.loadError'));
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, catalog, retryNonce, t]);

  // Packs per category & category totals
  const categoryTotals = useMemo(() => {
    const totals: Record<LibraryCategoryId, number> = {
      checkmate: 0,
      endgame: 0,
      midgame: 0,
      opening: 0,
      tactics: 0,
      classical: 0,
      matches: 0,
    };
    if (!catalog) return totals;
    for (const p of catalog.packs) {
      totals[p.category] = (totals[p.category] ?? 0) + p.count;
    }
    return totals;
  }, [catalog]);

  const packsInCategory = useMemo<LibraryPackMeta[]>(() => {
    if (!catalog) return [];
    return catalog.packs.filter((p) => p.category === activeCategory);
  }, [catalog, activeCategory]);

  // Ensure activePackId belongs to activeCategory
  const selectedPack = useMemo<LibraryPackMeta | null>(() => {
    if (packsInCategory.length === 0) return null;
    return packsInCategory.find((p) => p.id === activePackId) ?? packsInCategory[0]!;
  }, [packsInCategory, activePackId]);

  // Load selected pack on demand
  useEffect(() => {
    if (!open || !selectedPack) return;
    let cancelled = false;
    setPackLoading(true);
    setPackError(null);
    setVisibleCount(PAGE_SIZE);
    setPickedRandomId(null);

    loadLibraryPack(selectedPack)
      .then((loaded) => {
        if (cancelled) return;
        setItems(loaded);
      })
      .catch((err) => {
        if (cancelled) return;
        setItems([]);
        setPackError(err instanceof Error ? err.message : t('library.loadError'));
      })
      .finally(() => {
        if (!cancelled) setPackLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, selectedPack, retryNonce, t]);

  const handleSelectCategory = useCallback((cat: LibraryCategoryId) => {
    setActiveCategory(cat);
    setActivePackId(null);
    setSearchQuery('');
    setPositionFilter('all');
    setTurnFilter('all');
    setResultFilter('all');
    setEccoFilter('all');
    setSubgroupFilter('all');
    setVisibleCount(PAGE_SIZE);
    setPickedRandomId(null);
  }, []);

  const hasMixedPositionTypes = useMemo(() => {
    if (!selectedPack) return false;
    return selectedPack.customFenCount > 0 && selectedPack.customFenCount < selectedPack.count;
  }, [selectedPack]);

  const showTurnFilter =
    activeCategory === 'checkmate' ||
    activeCategory === 'endgame' ||
    activeCategory === 'midgame';
  const showEccoFilter = activeCategory === 'opening' || activeCategory === 'tactics';
  const showResultFilter = activeCategory === 'matches' || activeCategory === 'tactics';
  const classicalChapters = useMemo(() => {
    if (activeCategory !== 'classical' || !selectedPack?.subgroups) return [];
    return selectedPack.subgroups.length > 1 ? selectedPack.subgroups : [];
  }, [activeCategory, selectedPack]);

  const filteredItems = useMemo(() => {
    const terms = searchQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return items.filter((item) => {
      if (positionFilter === 'custom' && !item.isCustomFen) return false;
      if (positionFilter === 'full' && item.isCustomFen) return false;
      if (turnFilter !== 'all' && item.startTurn !== turnFilter) return false;
      if (resultFilter !== 'all' && item.result !== resultFilter) return false;
      if (subgroupFilter !== 'all' && item.subgroup !== subgroupFilter) return false;
      if (eccoFilter !== 'all') {
        const first = item.ecco[0] ?? '';
        if (eccoFilter === 'other') {
          if (first && 'ABCDE'.includes(first)) return false;
        } else if (first !== eccoFilter) {
          return false;
        }
      }
      if (terms.length > 0) {
        for (const term of terms) {
          if (!item.searchText.includes(term)) return false;
        }
      }
      return true;
    });
  }, [items, searchQuery, positionFilter, turnFilter, resultFilter, subgroupFilter, eccoFilter]);

  const pickedRandomItem = useMemo(() => {
    if (!pickedRandomId) return null;
    return filteredItems.find((item) => item.id === pickedRandomId) ?? null;
  }, [filteredItems, pickedRandomId]);

  const displayedItems = useMemo(() => {
    const slice = filteredItems.slice(0, visibleCount);
    if (!pickedRandomItem) return slice;
    return [pickedRandomItem, ...slice.filter((item) => item.id !== pickedRandomItem.id)];
  }, [filteredItems, visibleCount, pickedRandomItem]);

  const handleRandomPick = useCallback(() => {
    if (filteredItems.length === 0) return;
    const idx = Math.floor(Math.random() * filteredItems.length);
    const chosen = filteredItems[idx];
    if (chosen) setPickedRandomId(chosen.id);
  }, [filteredItems]);

  if (!open) return null;

  const totalRemaining = Math.max(0, filteredItems.length - visibleCount);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2.5 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('library.title')}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-900 text-stone-100 shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-800 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <BookOpen className="h-5 w-5 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-stone-100">{t('library.title')}</h2>
              <p className="truncate text-xs text-stone-400">{t('library.subtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('actions.close')}
            className="rounded-lg p-1.5 text-stone-400 transition hover:bg-stone-800 hover:text-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Category Tabs */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-stone-800 bg-stone-950/60 px-3 py-2.5 sm:px-4">
          {LIBRARY_CATEGORY_ORDER.map((cat) => {
            const count = categoryTotals[cat];
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => handleSelectCategory(cat)}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-amber-500/70 bg-amber-600/20 text-amber-100'
                    : 'border-stone-800 bg-stone-900/80 text-stone-300 hover:border-stone-700 hover:text-stone-100'
                }`}
              >
                <span>{t(`library.categories.${cat}`)}</span>
                {catalog && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                      active ? 'bg-amber-500/30 text-amber-100' : 'bg-stone-800 text-stone-400'
                    }`}
                  >
                    {count.toLocaleString()}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Sub-pack selector (when a category is sharded into multiple packs, e.g. Master Games) */}
        {packsInCategory.length > 1 && (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-stone-800/80 bg-stone-900/90 px-3 py-2 sm:px-4">
            <span className="text-[11px] font-medium text-stone-400">
              {t('library.packSelector')}:
            </span>
            {packsInCategory.map((pack) => {
              const active = selectedPack?.id === pack.id;
              return (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() => {
                    setActivePackId(pack.id);
                    setSubgroupFilter('all');
                  }}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'border-amber-500/70 bg-stone-800 text-amber-200'
                      : 'border-stone-800 bg-stone-950/60 text-stone-400 hover:border-stone-700 hover:text-stone-200'
                  }`}
                >
                  {t(`library.packs.${pack.labelKey}`)}{' '}
                  <span className="text-[10px] opacity-75">({pack.count.toLocaleString()})</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Search & Filter Controls */}
        <div className="flex shrink-0 flex-col gap-2 border-b border-stone-800 bg-stone-900/70 px-3 py-2.5 sm:px-4">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                  setPickedRandomId(null);
                }}
                placeholder={t('library.searchPlaceholder')}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 py-1.5 pr-8 pl-8 text-xs text-stone-100 placeholder-stone-500 focus:border-amber-500 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t('actions.close')}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-stone-400 hover:text-stone-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleRandomPick}
              disabled={filteredItems.length === 0 || packLoading}
              title={t('library.randomPickTitle')}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-800 px-2.5 py-1.5 text-xs font-medium text-stone-200 transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Shuffle className="h-3.5 w-3.5 text-amber-400" />
              <span>{t('library.randomPick')}</span>
            </button>
          </div>

          {/* Filter Pills Row */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {hasMixedPositionTypes && (
              <div className="flex items-center gap-1 rounded-lg border border-stone-800 bg-stone-950/70 p-0.5">
                {(['all', 'custom', 'full'] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setPositionFilter(val);
                      setVisibleCount(PAGE_SIZE);
                    }}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      positionFilter === val
                        ? 'bg-stone-700 text-amber-200'
                        : 'text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {val === 'all'
                      ? t('library.allFilter')
                      : val === 'custom'
                        ? t('library.customPositionsOnly')
                        : t('library.fullGamesOnly')}
                  </button>
                ))}
              </div>
            )}

            {showTurnFilter && (
              <div className="flex items-center gap-1 rounded-lg border border-stone-800 bg-stone-950/70 p-0.5">
                {(['all', 'red', 'black'] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setTurnFilter(val);
                      setVisibleCount(PAGE_SIZE);
                    }}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      turnFilter === val
                        ? 'bg-stone-700 text-amber-200'
                        : 'text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {val === 'all'
                      ? t('library.allFilter')
                      : val === 'red'
                        ? t('library.redToMove')
                        : t('library.blackToMove')}
                  </button>
                ))}
              </div>
            )}

            {showEccoFilter && (
              <div className="flex items-center gap-1 rounded-lg border border-stone-800 bg-stone-950/70 p-0.5">
                {(['all', 'A', 'B', 'C', 'D', 'E'] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setEccoFilter(val);
                      setVisibleCount(PAGE_SIZE);
                    }}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      eccoFilter === val
                        ? 'bg-stone-700 text-amber-200'
                        : 'text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {val === 'all' ? t('library.allFilter') : `ECCO ${val}`}
                  </button>
                ))}
              </div>
            )}

            {showResultFilter && (
              <div className="flex items-center gap-1 rounded-lg border border-stone-800 bg-stone-950/70 p-0.5">
                {(['all', '1-0', '0-1', '1/2-1/2'] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setResultFilter(val);
                      setVisibleCount(PAGE_SIZE);
                    }}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      resultFilter === val
                        ? 'bg-stone-700 text-amber-200'
                        : 'text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {val === 'all'
                      ? t('library.allFilter')
                      : val === '1-0'
                        ? t('library.resultRedWin')
                        : val === '0-1'
                          ? t('library.resultBlackWin')
                          : t('library.resultDraw')}
                  </button>
                ))}
              </div>
            )}

            {classicalChapters.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-stone-800 bg-stone-950/70 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setSubgroupFilter('all');
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={`rounded-md px-2 py-0.5 font-medium transition ${
                    subgroupFilter === 'all'
                      ? 'bg-stone-700 text-amber-200'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {t('library.allFilter')}
                </button>
                {classicalChapters.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setSubgroupFilter(ch.id);
                      setVisibleCount(PAGE_SIZE);
                    }}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      subgroupFilter === ch.id
                        ? 'bg-stone-700 text-amber-200'
                        : 'text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {ch.id} <span className="text-[10px] opacity-70">({ch.count})</span>
                  </button>
                ))}
              </div>
            )}

            {activeCategory === 'matches' && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-stone-500">{t('library.quickMasters')}</span>
                {QUICK_MATCH_FILTERS.map((kw) => {
                  const active = searchQuery.trim() === kw;
                  return (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => {
                        setSearchQuery(active ? '' : kw);
                        setVisibleCount(PAGE_SIZE);
                      }}
                      className={`rounded border px-1.5 py-0.5 transition ${
                        active
                          ? 'border-amber-500/70 bg-amber-600/20 text-amber-100'
                          : 'border-stone-800 bg-stone-950/60 text-stone-300 hover:border-stone-700 hover:text-stone-100'
                      }`}
                    >
                      {kw}
                    </button>
                  );
                })}
              </div>
            )}

            {!packLoading && !catalogLoading && (
              <span className="ml-auto text-[11px] text-stone-400 tabular-nums">
                {t('library.showingCount', {
                  shown: Math.min(displayedItems.length, filteredItems.length).toLocaleString(),
                  total: filteredItems.length.toLocaleString(),
                })}
              </span>
            )}
          </div>
        </div>

        {/* Item List */}
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5 sm:px-4">
          {catalogLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-stone-400">
              <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
              <span>{t('library.loadingCatalog')}</span>
            </div>
          ) : catalogError ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-red-300">
              <span>{catalogError}</span>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="rounded-lg border border-stone-700 bg-stone-800 px-3 py-1 text-xs text-stone-100 hover:bg-stone-700"
              >
                {t('library.retry')}
              </button>
            </div>
          ) : packLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-stone-400">
              <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
              <span>{t('library.loadingPack')}</span>
            </div>
          ) : packError ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-red-300">
              <span>{packError}</span>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="rounded-lg border border-stone-700 bg-stone-800 px-3 py-1 text-xs text-stone-100 hover:bg-stone-700"
              >
                {t('library.retry')}
              </button>
            </div>
          ) : displayedItems.length === 0 ? (
            <div className="py-12 text-center text-sm text-stone-400">
              {t('library.emptyResults')}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {displayedItems.map((item) => {
                const resBadge = formatResultLabel(item.result, t);
                const isRandomHighlight = pickedRandomId === item.id;
                const displayTitle = getItemDisplayTitle(item);
                const hasPlayers = Boolean(item.red || item.black);

                return (
                  <div
                    key={item.id}
                    className={`flex flex-col justify-between gap-2 rounded-xl border p-2.5 transition sm:flex-row sm:items-center ${
                      isRandomHighlight
                        ? 'border-amber-500/80 bg-amber-950/30'
                        : 'border-stone-800 bg-stone-950/60 hover:border-stone-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-stone-100">
                          {displayTitle}
                        </span>
                        {item.ecco && (
                          <span className="rounded border border-amber-700/50 bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                            {item.ecco}
                          </span>
                        )}
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                            item.isCustomFen
                              ? 'border-violet-700/50 bg-violet-950/50 text-violet-200'
                              : 'border-stone-700 bg-stone-900 text-stone-300'
                          }`}
                        >
                          {item.isCustomFen
                            ? t('library.positionBadge')
                            : t('library.fullGameBadge')}
                        </span>
                        {item.hasVariations && (
                          <span className="rounded border border-emerald-700/60 bg-emerald-950/50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200">
                            {t('library.variationsBadge')}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-400">
                        {item.category === 'classical' && item.subgroup && (
                          <span className="text-amber-300/90">{item.subgroup}</span>
                        )}
                        {hasPlayers && (
                          <span className="text-stone-300">
                            <span className="text-red-300">{item.red || t('sides.red')}</span>
                            <span className="mx-1 text-stone-500">vs</span>
                            <span className="text-sky-300">{item.black || t('sides.black')}</span>
                          </span>
                        )}
                        {item.date && <span className="tabular-nums">{item.date}</span>}
                        {item.isCustomFen && (
                          <span
                            className={
                              item.startTurn === 'red' ? 'text-red-300' : 'text-sky-300'
                            }
                          >
                            {item.startTurn === 'red'
                              ? t('library.redToMove')
                              : t('library.blackToMove')}
                          </span>
                        )}
                        <span className="tabular-nums">
                          {t('library.pliesCount', { count: item.plyCount })}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.2 text-[10px] ${resBadge.className}`}
                        >
                          {resBadge.text}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onStudyItem(item)}
                        title={t('library.studyTitle')}
                        className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-800 px-2.5 py-1.5 text-xs font-medium text-stone-100 transition hover:bg-stone-700"
                      >
                        <Swords className="h-3.5 w-3.5 text-amber-400" />
                        <span>{t('library.study')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onPlayAiItem(item)}
                        title={t('library.playAiTitle')}
                        className="flex items-center gap-1 rounded-lg border border-amber-500/70 bg-amber-600/25 px-2.5 py-1.5 text-xs font-semibold text-amber-100 transition hover:bg-amber-600/40"
                      >
                        <Bot className="h-3.5 w-3.5 text-amber-300" />
                        <span>{t('library.playAi')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              {totalRemaining > 0 && (
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-800/80 py-2 text-xs font-medium text-stone-200 transition hover:bg-stone-700"
                >
                  {t('library.loadMore', { remaining: totalRemaining.toLocaleString() })}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Attribution Footer (CC BY 4.0 compliance) */}
        {catalog && catalog.sources.length > 0 && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-stone-800 bg-stone-950/80 px-4 py-2 text-[11px] text-stone-400">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>{t('library.attributionPrefix')}</span>
              {catalog.sources.map((src) => (
                <span key={src.id} className="inline-flex items-center gap-1">
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-amber-300/90 underline-offset-2 hover:underline"
                  >
                    {src.name}
                  </a>
                  <span>({src.attribution}) ·</span>
                  <a
                    href={src.licenseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-stone-300 underline-offset-2 hover:underline"
                  >
                    {src.license}
                  </a>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
