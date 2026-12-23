import { useEffect, useRef } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  GitBranch,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { classificationSymbol } from '@/analysis/evalUtils';
import { buildMoveRows, type MoveNode } from '@/core/xiangqi';
import { useGameStore } from '@/store/gameStore';
import { type NotationFormat, useUiStore } from '@/store/uiStore';

const NOTATION_OPTIONS: readonly NotationFormat[] = ['traditional', 'iccs'];

export function MoveLogPanel() {
  const { t } = useTranslation();
  const tree = useGameStore((s) => s.tree);
  const version = useGameStore((s) => s.version);
  const currentNodeId = useGameStore((s) => s.currentNodeId);
  const variationMode = useGameStore((s) => s.variationMode);
  const goToNode = useGameStore((s) => s.goToNode);
  const goToStart = useGameStore((s) => s.goToStart);
  const goBack = useGameStore((s) => s.goBack);
  const goForward = useGameStore((s) => s.goForward);
  const goToEnd = useGameStore((s) => s.goToEnd);
  const promoteVariation = useGameStore((s) => s.promoteVariation);
  const setVariationMode = useGameStore((s) => s.setVariationMode);

  const notationFormat = useUiStore((s) => s.notationFormat);
  const setNotationFormat = useUiStore((s) => s.setNotationFormat);

  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const activeButtonRef = useRef<HTMLButtonElement | null>(null);
  const variationContainerRef = useRef<HTMLDivElement | null>(null);
  const activeVariationRef = useRef<HTMLButtonElement | null>(null);

  void version;
  const currentNode = tree.getCurrentNode();
  const mainLine = tree.getMainLine();
  const activeLine = tree.getActiveLine(currentNodeId);

  // Determine whether the cursor is currently inside a non-mainline variation
  const mainLineIds = new Set(mainLine.map((n) => n.id));
  const isInSideVariation = !mainLineIds.has(currentNodeId);
  const firstVariationIdx = isInSideVariation
    ? activeLine.findIndex((node, idx) => idx > 0 && !mainLineIds.has(node.id))
    : -1;
  const sideVariationRows =
    firstVariationIdx > 0 ? buildMoveRows(activeLine.slice(firstVariationIdx - 1)) : [];

  // Pair main line moves (excluding root) into Red/Black rows
  const rows = buildMoveRows(mainLine);

  // Sibling variations at the current node's parent (if any)
  const parentNode = currentNode.parentId ? tree.getNode(currentNode.parentId) : undefined;
  const siblingVariations =
    parentNode && parentNode.children.length > 1
      ? parentNode.children.map((id) => tree.getNode(id)!).filter(Boolean)
      : [];

  // Child variations branching FROM the current node (if >1 child)
  const childVariations =
    currentNode.children.length > 1
      ? currentNode.children.map((id) => tree.getNode(id)!).filter(Boolean)
      : [];

  useEffect(() => {
    const scrollIntoContainer = (
      container: HTMLDivElement | null,
      activeEl: HTMLButtonElement | null,
    ) => {
      if (!container || !activeEl) return;
      const containerRect = container.getBoundingClientRect();
      const elRect = activeEl.getBoundingClientRect();

      if (elRect.top < containerRect.top) {
        container.scrollTop -= containerRect.top - elRect.top + 6;
      } else if (elRect.bottom > containerRect.bottom) {
        container.scrollTop += elRect.bottom - containerRect.bottom + 6;
      }
    };

    scrollIntoContainer(listContainerRef.current, activeButtonRef.current);
    scrollIntoContainer(variationContainerRef.current, activeVariationRef.current);
  }, [currentNodeId]);

  const canGoBack = currentNode.parentId !== null;
  const canGoForward = currentNode.children.length > 0;
  const isAtRoot = currentNodeId === tree.rootId;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      {/* Top Bar: Notation Selector & Branch Mode */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-stone-700 bg-stone-950/70 p-0.5 text-xs">
          {NOTATION_OPTIONS.map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => setNotationFormat(fmt)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                notationFormat === fmt
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              {t(`notation.${fmt}`)}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950/70 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setVariationMode('branch')}
            className={`rounded-md px-2 py-1 transition ${
              variationMode === 'branch'
                ? 'bg-stone-700 text-stone-100'
                : 'text-stone-400 hover:text-stone-200'
            }`}
            title={t('panels.variationHint')}
          >
            {t('actions.branchMode')}
          </button>
          <button
            type="button"
            onClick={() => setVariationMode('overwrite')}
            className={`rounded-md px-2 py-1 transition ${
              variationMode === 'overwrite'
                ? 'bg-stone-700 text-stone-100'
                : 'text-stone-400 hover:text-stone-200'
            }`}
            title={t('panels.variationHint')}
          >
            {t('actions.overwriteMode')}
          </button>
        </div>
      </div>

      {/* Active Side-Variation Paired Table */}
      {isInSideVariation && sideVariationRows.length > 0 && (
        <div
          data-testid="side-variation-panel"
          className="rounded-lg border border-sky-700/60 bg-sky-950/40 px-2 py-1.5 text-xs text-sky-200"
        >
          <div className="mb-1 flex items-center justify-between px-0.5">
            <span className="flex items-center gap-1 font-semibold">
              <GitBranch className="h-3.5 w-3.5" />
              {t('panels.variations')}
            </span>
          </div>
          <div
            ref={variationContainerRef}
            className="max-h-32 space-y-0.5 overflow-y-auto pr-0.5"
          >
            {sideVariationRows.map((row) => (
              <div
                key={`var-row-${row.moveNumber}`}
                className="grid grid-cols-[2.2rem_1fr_1fr] items-center gap-1 text-xs"
              >
                <span className="text-right font-mono text-[11px] text-sky-300/70">
                  {row.moveNumber}.
                </span>

                {row.red ? (
                  <MoveCell
                    node={row.red}
                    label={tree.getMoveLabel(row.red, notationFormat)}
                    hasVariations={
                      (tree.getNode(row.red.parentId!)?.children.length ?? 0) > 1
                    }
                    isActive={row.red.id === currentNodeId}
                    activeRef={row.red.id === currentNodeId ? activeVariationRef : undefined}
                    onClick={() => goToNode(row.red!.id)}
                    side="red"
                    variant="variation"
                  />
                ) : (
                  <span className="px-2 py-0.5 text-sky-300/45">...</span>
                )}

                {row.black ? (
                  <MoveCell
                    node={row.black}
                    label={tree.getMoveLabel(row.black, notationFormat)}
                    hasVariations={
                      (tree.getNode(row.black.parentId!)?.children.length ?? 0) > 1
                    }
                    isActive={row.black.id === currentNodeId}
                    activeRef={row.black.id === currentNodeId ? activeVariationRef : undefined}
                    onClick={() => goToNode(row.black!.id)}
                    side="black"
                    variant="variation"
                  />
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Move Table */}
      <div
        ref={listContainerRef}
        className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-stone-800 bg-stone-950/50 p-1.5"
      >
        {rows.length === 0 ? (
          <div className="flex h-28 items-center justify-center text-center text-xs text-stone-500">
            {t('panels.noMovesYet')}
          </div>
        ) : (
          <div className="space-y-0.5">
            {/* Row 0: Initial / Start Position */}
            <div className="grid grid-cols-[2.2rem_1fr_1fr] items-center gap-1 text-sm">
              <span className="text-right font-mono text-xs text-stone-500">0.</span>
              <button
                ref={isAtRoot ? activeButtonRef : undefined}
                type="button"
                data-testid="move-log-start"
                onClick={goToStart}
                className={`col-span-2 flex items-center justify-between rounded px-2 py-1 text-left font-medium transition ${
                  isAtRoot
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'text-stone-400 hover:bg-stone-800 hover:text-stone-200'
                }`}
              >
                <span className="truncate">{t('panels.startPosition')}</span>
              </button>
            </div>
            {rows.map((row) => (
              <div
                key={`row-${row.moveNumber}`}
                className="grid grid-cols-[2.2rem_1fr_1fr] items-center gap-1 text-sm"
              >
                <span className="text-right font-mono text-xs text-stone-500">
                  {row.moveNumber}.
                </span>

                {row.red ? (
                  <MoveCell
                    node={row.red}
                    label={tree.getMoveLabel(row.red, notationFormat)}
                    hasVariations={
                      (tree.getNode(row.red.parentId!)?.children.length ?? 0) > 1
                    }
                    isActive={row.red.id === currentNodeId}
                    activeRef={row.red.id === currentNodeId ? activeButtonRef : undefined}
                    onClick={() => goToNode(row.red!.id)}
                    side="red"
                  />
                ) : (
                  <span className="px-2 py-1 text-stone-600">...</span>
                )}

                {row.black ? (
                  <MoveCell
                    node={row.black}
                    label={tree.getMoveLabel(row.black, notationFormat)}
                    hasVariations={
                      (tree.getNode(row.black.parentId!)?.children.length ?? 0) > 1
                    }
                    isActive={row.black.id === currentNodeId}
                    activeRef={row.black.id === currentNodeId ? activeButtonRef : undefined}
                    onClick={() => goToNode(row.black!.id)}
                    side="black"
                  />
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sibling / Child Variations Switcher */}
      {(siblingVariations.length > 1 || childVariations.length > 1) && (
        <div
          data-testid="variation-switcher"
          className="space-y-2 rounded-lg border border-stone-800 bg-stone-900/80 p-2 text-xs"
        >
          {siblingVariations.length > 1 && childVariations.length > 1 ? (
            <>
              <div>
                <div className="mb-1 flex items-center gap-1.5 font-medium text-stone-300">
                  <GitBranch className="h-3.5 w-3.5 text-amber-400" />
                  <span>{t('panels.siblingVariations')}</span>
                </div>
                <VariationChips
                  variations={siblingVariations}
                  currentNodeId={currentNodeId}
                  getLabel={(v) => tree.getMoveLabel(v, notationFormat)}
                  promoteTitle={t('actions.promoteVariation')}
                  onSelect={goToNode}
                  onPromote={promoteVariation}
                />
              </div>
              <div className="border-t border-stone-800 pt-1.5">
                <div className="mb-1 flex items-center gap-1.5 font-medium text-stone-300">
                  <GitBranch className="h-3.5 w-3.5 text-sky-400" />
                  <span>{t('panels.nextVariations')}</span>
                </div>
                <VariationChips
                  variations={childVariations}
                  currentNodeId={currentNodeId}
                  getLabel={(v) => tree.getMoveLabel(v, notationFormat)}
                  promoteTitle={t('actions.promoteVariation')}
                  onSelect={goToNode}
                  onPromote={promoteVariation}
                />
              </div>
            </>
          ) : (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 font-medium text-stone-300">
                <GitBranch className="h-3.5 w-3.5 text-amber-400" />
                <span>{t('panels.variations')}</span>
              </div>
              <VariationChips
                variations={childVariations.length > 1 ? childVariations : siblingVariations}
                currentNodeId={currentNodeId}
                getLabel={(v) => tree.getMoveLabel(v, notationFormat)}
                promoteTitle={t('actions.promoteVariation')}
                onSelect={goToNode}
                onPromote={promoteVariation}
              />
            </div>
          )}
        </div>
      )}

      {/* Navigation Transport Bar */}
      <div className="grid grid-cols-4 gap-1.5">
        <button
          type="button"
          onClick={goToStart}
          disabled={!canGoBack}
          title={t('actions.firstMove')}
          className="flex items-center justify-center rounded-lg border border-stone-700 bg-stone-800 py-1.5 text-stone-200 transition hover:bg-stone-700 disabled:opacity-35"
        >
          <ChevronsLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={goBack}
          disabled={!canGoBack}
          title={t('actions.prevMove')}
          className="flex items-center justify-center rounded-lg border border-stone-700 bg-stone-800 py-1.5 text-stone-200 transition hover:bg-stone-700 disabled:opacity-35"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => goForward(0)}
          disabled={!canGoForward}
          title={t('actions.nextMove')}
          className="flex items-center justify-center rounded-lg border border-stone-700 bg-stone-800 py-1.5 text-stone-200 transition hover:bg-stone-700 disabled:opacity-35"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={goToEnd}
          disabled={!canGoForward}
          title={t('actions.lastMove')}
          className="flex items-center justify-center rounded-lg border border-stone-700 bg-stone-800 py-1.5 text-stone-200 transition hover:bg-stone-700 disabled:opacity-35"
        >
          <ChevronsRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function VariationChips({
  variations,
  currentNodeId,
  getLabel,
  promoteTitle,
  onSelect,
  onPromote,
}: {
  variations: MoveNode[];
  currentNodeId: string;
  getLabel: (node: MoveNode) => string;
  promoteTitle: string;
  onSelect: (nodeId: string) => void;
  onPromote: (nodeId: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {variations.map((v, idx) => (
        <div
          key={v.id}
          className={`inline-flex items-center overflow-hidden rounded border ${
            v.id === currentNodeId
              ? 'border-amber-500 bg-amber-600/25 text-amber-100'
              : 'border-stone-700 bg-stone-800 text-stone-300'
          }`}
        >
          <button
            type="button"
            onClick={() => onSelect(v.id)}
            className="px-2 py-1 hover:bg-stone-700/60"
          >
            {getLabel(v)}
          </button>
          {idx > 0 && (
            <button
              type="button"
              onClick={() => onPromote(v.id)}
              className="border-l border-stone-700 px-1.5 py-1 text-stone-400 hover:bg-stone-700 hover:text-amber-300"
              title={promoteTitle}
            >
              <ArrowUpRight className="h-3 w-3" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function getEvalBadge(node: MoveNode): { symbol: string; colorClass: string } | null {
  const cls = node.evaluation?.classification;
  if (!cls || cls === 'good' || cls === 'great') return null;
  const symbol = classificationSymbol(cls);
  if (!symbol) return null;
  const colorClass =
    cls === 'blunder'
      ? 'text-red-400'
      : cls === 'mistake'
        ? 'text-orange-400'
        : cls === 'inaccuracy'
          ? 'text-yellow-300'
          : cls === 'best'
            ? 'text-emerald-300'
            : '';
  return { symbol, colorClass };
}

function MoveCell({
  node,
  label,
  hasVariations,
  isActive,
  activeRef,
  onClick,
  side,
  variant = 'main',
}: {
  node: MoveNode;
  label: string;
  hasVariations: boolean;
  isActive: boolean;
  activeRef?: React.RefObject<HTMLButtonElement | null>;
  onClick: () => void;
  side: 'red' | 'black';
  variant?: 'main' | 'variation';
}) {
  const evalBadge = getEvalBadge(node);
  const isVariation = variant === 'variation';

  const cellClasses = isVariation
    ? isActive
      ? 'bg-sky-500 font-semibold text-stone-950 shadow-sm'
      : side === 'red'
        ? 'text-red-200/95 hover:bg-sky-900/60'
        : 'text-sky-100 hover:bg-sky-900/60'
    : isActive
      ? 'bg-amber-600 text-white shadow-sm'
      : side === 'red'
        ? 'text-red-200/90 hover:bg-stone-800'
        : 'text-stone-200 hover:bg-stone-800';

  const activeBadgeColor = isVariation ? 'text-stone-950' : 'text-white';
  const branchIconColor = isVariation
    ? isActive
      ? 'text-stone-900'
      : 'text-sky-300/90'
    : isActive
      ? 'text-amber-100'
      : 'text-amber-400/80';

  return (
    <button
      ref={activeRef}
      type="button"
      onClick={onClick}
      className={`flex items-center justify-between rounded px-2 ${
        isVariation ? 'py-0.5' : 'py-1'
      } text-left font-medium transition ${cellClasses}`}
    >
      <span className="truncate">{label}</span>
      <span className="ml-1 flex shrink-0 items-center gap-1">
        {evalBadge && (
          <span
            data-testid={isVariation ? 'variation-eval-badge' : undefined}
            className={`font-mono text-[10px] font-bold ${isActive ? activeBadgeColor : evalBadge.colorClass}`}
          >
            {evalBadge.symbol}
          </span>
        )}
        {hasVariations && <GitBranch className={`h-3 w-3 shrink-0 ${branchIconColor}`} />}
      </span>
    </button>
  );
}
