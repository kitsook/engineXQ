# Player Bar Captured Pieces Indicator — Implementation Plan

> **Goal:** Display compact mini piece icons inside each `PlayerBar` showing the opponent pieces captured by that player, grouped by piece type and annotated with a count (`×N`) whenever multiple pieces of the same type have been captured—while preserving engineXQ's zero-jitter layout, active piece-theme styling, and `lang="en"` trilingual glyph invariants.

---

## Product & UX Decisions

1. **What Each Bar Shows:**
   - **Red's `PlayerBar`** displays the **Black** pieces captured by Red (rendered in Black's piece styling/labels from the active piece theme, e.g., `車`, `砲`, `馬`, `象`, `士`, `卒`, or Black symbolic glyphs).
   - **Black's `PlayerBar`** displays the **Red** pieces captured by Black (rendered in Red's piece styling/labels from the active piece theme, e.g., `俥`, `炮`, `傌`, `相`, `仕`, `兵`, or Red symbolic glyphs).
   - Follows board flips automatically because `topSide` / `bottomSide` swap in `AppShell.tsx`.

2. **Grouping, Ordering & Counts:**
   - Captures are grouped by piece type in descending material value order:
     `r` (Chariot) → `c` (Cannon) → `n` (Horse) → `b` (Elephant) → `a` (Advisor) → `p` (Pawn).
     *(Generals `k` are never captured in legal Xiangqi.)*
   - When `count === 1`: show only the mini piece icon (no `×1` noise).
   - When `count > 1`: show an unobtrusive inline count (`×2`, `×3`, …, `×5`) immediately beside the mini icon so the piece glyph itself stays 100% unobstructed.

3. **Capture Source (Move Path from Root to Current Node):**
   - Derive captured pieces from `tree.getPathTo(currentNodeId)` by accumulating `node.move.captured` for the capturing side (`node.move.piece.side`).
   - **Why path-based instead of `MAX_PIECE_COUNTS - board`:**
     - In standard games starting from `INITIAL_FEN`, both methods produce identical results (Xiangqi has no piece promotion).
     - In custom FEN setups, CCPD endgames, and Ming/Qing Classical Manuals (1,700+ positions in the built-in Library), Ply 0 stays clean instead of showing dozens of absent pieces as "captured", while captures played along the line or any side variation appear immediately.
     - Stays automatically synchronized on moves, undo/redo, history scrubbing, branch switching, PGN/library loading, and IndexedDB session hydration.

4. **Theme Consistency & Trilingual Invariant:**
   - Mini icons adapt automatically to all 4 piece sets (`Antique Stone`, `Traditional Carved`, `Modern Flat`, and `Symbolic Icons`), reusing `SymbolicGlyph` for the symbolic theme and `pieceTheme.fontFamily` + `pieceTheme.labels` with `lang="en"` for text themes so switching UI language (`EN` / `繁` / `简`) never alters piece glyphs.

5. **Zero-Jitter Single-Row Layout:**
   - Mini icons (`18px` on mobile portrait, `21px` on `sm:`/desktop) remain shorter than the existing `24px` (`h-6 w-6`) `帥`/`將` badge, so `PlayerBar` height never changes when pieces are captured or undone—preserving the landscape `100dvh - 154px` board sizing budget and mobile viewport fit without horizontal overflow.
   - Layout order inside `PlayerBar`:
     `[帥] Red [controller badge (truncatable)] [turn dot / spinner]   [captured mini icons]   [Check!] [★] [Move N]`

---

## Phase 1 — Pure Domain Helper (`src/core/xiangqi/`) (Completed)

- **Files:** `src/core/xiangqi/moveTree.ts` (already re-exported by `src/core/xiangqi/index.ts`)
- Add pure, zero-DOM types and helpers:
  - `CAPTURED_PIECE_ORDER: readonly PieceType[] = ['r', 'c', 'n', 'b', 'a', 'p']`
  - `CapturedPieceGroup`: `{ type: PieceType; count: number }`
  - `CapturedPiecesBySide`: `{ red: CapturedPieceGroup[]; black: CapturedPieceGroup[] }`
  - `getCapturedPiecesFromPath(path: readonly MoveNode[]): CapturedPiecesBySide`
  - `MoveTree.prototype.getCapturedPieces(nodeId?: string): CapturedPiecesBySide`

---

## Phase 2 — Reusable Mini Piece Icon (`src/components/board/Piece.tsx`) (Completed)

- **Files:** `src/components/board/Piece.tsx`
- Export `SymbolicGlyph` (already defined internally) and add `MiniPieceIcon`:
  - Lightweight `<svg viewBox="-26 -26 52 52" aria-hidden="true">` rendering a crisp mini disc tailored for 18–22px clarity (border, bright disc face, single colored ring, and either scaled `<SymbolicGlyph>` or `<text lang="en">` using `theme.fontFamily`, `theme.labels`, and `theme.redText`/`theme.blackText`).
  - Uses no `<defs>` IDs so multiple icons across top/bottom `PlayerBar`s never collide and render cleanly with minimal DOM weight.

---

## Phase 3 — `PlayerBar` UI, `AppShell` Wiring & Trilingual i18n (Completed)

- **Files:**
  - `src/components/layout/PlayerBar.tsx`
  - `src/components/layout/AppShell.tsx`
  - `src/core/i18n/locales/en.json`
  - `src/core/i18n/locales/zh-TW.json`
  - `src/core/i18n/locales/zh-CN.json`
- **`PlayerBar.tsx`:**
  - Add optional `capturedPieces?: readonly CapturedPieceGroup[]` and `pieceTheme: PieceTheme` props (plus `data-testid={`player-bar-${side}`}` for reliable E2E assertions).
  - Render the grouped captured-piece tray when `capturedPieces.length > 0`, with each group showing `<MiniPieceIcon piece={{ side: oppositeSide(side), type }} theme={pieceTheme} />` and `{count > 1 && <span>×{count}</span>}`.
  - Provide localized `aria-label` on the tray and localized `title` tooltip per group (e.g., `Horse ×2` / `馬 ×2`).
  - Keep left identity flex-truncatable (`min-w-0`) and the captured tray + status badges compact (`shrink-0`) so narrow mobile viewports (`390px`) never overflow horizontally and `PlayerBar` height remains constant.
- **`AppShell.tsx`:**
  - Subscribe to `tree` and `version` in `useGameStore` and compute `capturedBySide` via `useMemo(() => tree.getCapturedPieces(currentNodeId), [tree, currentNodeId, version])`.
  - Pass `capturedPieces={capturedBySide[topSide]}` / `capturedPieces={capturedBySide[bottomSide]}` and `pieceTheme={pieceTheme}` to both landscape and portrait `PlayerBar`s.
- **i18n (`en.json`, `zh-TW.json`, `zh-CN.json`):**
  - Add `status.capturedPieces` and localized `pieces.{r,c,n,b,a,p}` names in all three locales (keeping 100% key parity).

---

## Phase 4 — Tests & Documentation (Completed)

- **Unit tests (`tests/unit/pgn-movetree.test.ts`):**
  - Verify `getCapturedPieces` on initial position (empty), single captures, repeated captures of the same type (`count > 1`), canonical descending value ordering (`r, c, n, b, a, p`), undo/redo and branching variations, and custom FEN starting positions.
  - Existing `tests/unit/stores-i18n.test.ts` automatically validates trilingual key parity.
- **E2E tests (`tests/e2e/app.spec.ts`):**
  - Play a capture sequence including a duplicate piece-type capture (e.g., capturing two Pawns and a Chariot/Horse), and verify:
    - Mini captured piece icons appear in the capturing player's bar only.
    - Single capture shows no count; multiple captures of the same type show `×2`.
    - Undo/redo and board flip keep captured indicators accurate.
    - `PlayerBar` height does not shift before vs. after captures (zero jitter), and no horizontal overflow occurs on desktop (`1440×900`) or mobile portrait (`390×844`).
    - Switching UI language keeps `lang="en"` glyphs unchanged on mini icons.
- **Documentation (`docs/design.md`):**
  - Document `getCapturedPieces()` in §3 and the `PlayerBar` captured-pieces mini icons / single-row zero-jitter rule in §7.
- **Verification commands:**
  - `npm run typecheck`
  - `npm run lint`
  - `npm test`
  - `npm run build`
  - `npm run test:e2e`
