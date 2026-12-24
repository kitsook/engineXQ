# Animated GIF Replay Export (Tier 1) Implementation Plan

> **Goal:** Add a **Replay Animation (GIF)** exporter to the **Export** tab of `SavedGamesModal.tsx` so users can generate, preview, download, and share an animated `.gif` replaying the moves of the current game or variation—100% client-side, offline-capable in the PWA, visually identical to the user's active board/piece theme, and MIT-license compliant.

---

## Product Decisions

1. **Format & Encoder:** Pure-JS animated GIF via `gifenc` (**MIT**, zero dependencies, ~5 KB gzipped) running inside a dedicated Vite module Web Worker so the UI stays responsive and cancellable.
2. **Visual Parity via SVG-Sprite Caching:** Reuse EngineXQ's existing `<BoardGridSvg />` and `<Piece />` React components (1 board sprite + 14 piece sprites rasterized once at export resolution) with the 3 bundled `.woff2` fonts inlined as base64 `@font-face` data URIs. This guarantees 100% parity with all 4 board themes, all 4 piece sets (including `Antique Stone` marble veining, `Traditional Carved` walnut wood grain, `MasaFont` river calligraphy, and `Symbolic` icons), and `lang="en"` glyph invariance—while avoiding duplicate drawing code and keeping per-frame compositing under 1 ms.
3. **Exported Line & Variations:** Export the **active line** (`tree.getActiveLine(currentNodeId)`), matching `ReviewPanel.tsx` so users exploring a classical manual or side variation can export that exact branch. When the cursor is not at the end of the line, offer a quick range toggle (`Full line` vs `Up to current move`).
4. **Controls (Minimal & Practical):**
   - **Speed:** `Fast (0.5s)` · `Normal (0.9s)` *(default)* · `Slow (1.4s)` per ply, with automatic breathing room on the starting frame (`1.0s`) and final frame (`2.5s`) before looping.
   - **Size:** `Compact (452px)` *(default — fast & chat-friendly)* · `HD (678px)`.
   - **Caption Bar:** Toggle *(default ON)* — optional header (Red vs Black names) and footer (move number, move notation in the active `Traditional` / `ICCS` format, and final result badge on the ending frame).
   - **Theme & Orientation:** Automatically inherits the user's current `boardThemeId`, `pieceThemeId`, `flipped`, `showCoordinates`, and `notationFormat` from `uiStore`.
5. **Memory & Size Efficiency:** Stream frames one-by-one (with backpressure `frameAck`) from the main thread to the GIF worker via `Transferable` `ArrayBuffer`s (keeping peak RAM bounded to 1 frame in flight + 1 previous index buffer even on 200+ ply games), use a **shared stable 256-color palette** (preventing board background flicker between moves), and apply **per-pixel transparent delta encoding** (`dispose: 1`, `transparentIndex: 255`) on frames `>= 1` to collapse unchanged board regions to near-zero LZW bytes.
6. **Clean Seam for Future Tier 2 (MP4):** Keep timeline building (`replayTimeline.ts`) and Canvas 2D frame rendering (`boardCanvasRenderer.ts`) decoupled from the GIF worker so a future WebCodecs + `mp4-muxer` backend with smooth piece-slide interpolation can reuse them directly.

---

## Phase 1 — Dependency Setup & Pure Timeline Builder (Completed)

1. **Add `gifenc` (MIT):**
   - Install `gifenc` into `package.json` runtime dependencies (`npm install gifenc`).
   - Add a strict TypeScript declaration file (`src/types/gifenc.d.ts`) if `gifenc` does not ship bundled `.d.ts` files.
2. **Create `src/export/replayTimeline.ts` (pure TS, zero DOM):**
   - Export types:
     - `ReplaySpeedPreset = 'fast' | 'normal' | 'slow'` (`500` / `900` / `1400` ms per ply; start hold `1000` ms; final frame hold `2500` ms).
     - `ReplaySizePreset = 'compact' | 'hd'` (`width: 452` / `678`, maintaining exact `BOARD_SVG_WIDTH / BOARD_SVG_HEIGHT` aspect ratio).
     - `ReplayRangeMode = 'full' | 'toCurrent'`.
     - `ReplayFrameSpec`: `{ index, board, lastMove, inCheckSide, moveNumberPrefix, moveLabel, isStart, isEnd, delayMs, resultText? }`.
   - Export `buildReplayTimeline(params)` taking `{ tree, currentNodeId, range, notationFormat, speed }`:
     - Uses `range === 'toCurrent' ? tree.getPathTo(currentNodeId) : tree.getActiveLine(currentNodeId)`.
     - Parses each node's `fen` into a `BoardState`, computes `inCheckSide` via `isInCheck()`, formats move prefix via `tree.getMoveNumberPrefix(node)` (preserving custom starting move numbers and Black-to-move setups), and formats move text via `tree.getMoveLabel(node, notationFormat)`.
     - Evaluates terminal status (`getGameStatus(lastBoard, positionHashes)`) on the final frame so the exported line's true result (`1-0`, `0-1`, `1/2-1/2`, or omitted if ongoing) is accurate even when exporting from a mid-game cursor or side variation.
   - Export `computeDirtyRect(prevRgba, currRgba, width, height)` as a pure helper (easily unit-tested in Node) returning `{ x, y, width, height } | null` for minimal sub-frame GIF updates.

---

## Phase 2 — Font Inliner & SVG-Sprite Canvas Compositor (Completed)

1. **Create `src/export/fontInliner.ts`:**
   - Import the 3 local font asset URLs via Vite (`@/assets/fonts/xiangqi-brush-bold.woff2`, `@/assets/fonts/masafont-river-bold.woff2`, `@/assets/fonts/huiwen-mincho-xiangqi.woff2`).
   - Fetch each precached `.woff2` file once (memoized in a module-level `Promise`), encode to base64 data URI, and build a `<style>@font-face { ... }</style>` string matching `src/index.css`.
   - Wait for `document.fonts.ready` before rasterizing. Zero bundle duplication and 100% offline-compatible with Workbox precache.
2. **Create `src/export/boardCanvasRenderer.ts`:**
   - **SVG Sprite Serialization (`renderSvgSprite`):**
     - Uses `createRoot` + `flushSync` from existing `react-dom/client` & `react-dom` on a detached container (zero extra `react-dom/server` bundle weight) to serialize:
       1. **Board Sprite (1×):** `<svg viewBox="0 0 904 1008">` containing the outer frame `<rect>` (`boardTheme.frameBg` / `frameBorder`) + `<BoardGridSvg />` + inlined `MasaFont` `@font-face`.
       2. **Piece Sprites (14×):** `<svg viewBox="-52 -52 104 104">` containing `<PieceThemeDefs />` + `<Piece cx={0} cy={0} />` (with `isInCheck={false}`) + inlined piece `@font-face` (`Xiangqi Brush` / `Huiwen Mincho`), preserving `lang="en"` and exact marble/wood/symbolic rendering.
     - Rasterizes each SVG string via `Blob('image/svg+xml')` → `HTMLImageElement` → offscreen `<canvas>` scaled cleanly to the target export resolution.
   - **Canvas 2D Frame Compositor (`renderReplayFrame`):**
     - Computes final canvas dimensions: `boardWidth × (boardHeight + headerHeight + footerHeight)` (header/footer = `0` when Caption Bar is off).
     - Draws in order:
       1. Frame background + optional **Top Caption Bar** (Red badge & player name vs Black badge & player name).
       2. Cached **Board Sprite** (`drawImage`).
       3. **Last-Move Highlight** (dashed origin circle + destination corner brackets, matching `BoardOverlays.tsx` geometry & `boardTheme` colors).
       4. **Check Halo** (static crimson ring around `findKingSquare(board, inCheckSide)` when `inCheckSide !== null`).
       5. **14 Cached Piece Sprites** stamped at scaled `squareToPoint(sq, flipped)` coordinates.
       6. Optional **Bottom Caption Bar** (move counter & notation on the left, subtle playback progress bar, and result pill / ply count on the right).
     - Returns `ctx.getImageData(0, 0, width, height)` for streaming to the encoder worker.

---

## Phase 3 — Streaming GIF Worker & Export Orchestrator (Completed)

> *Implementation note:* Because `gifenc@1.0.3` hardcodes image descriptor offsets `(0, 0)`, frames `>= 1` use GIF89a `dispose: 1` + `transparentIndex: 255` per-pixel transparent delta encoding (`buildTransparentDeltaFrame`) against a 255-color active palette (slot 255 reserved for transparency), achieving even stronger LZW compression across long diagonal moves while keeping full-frame bounds simple.

1. **Create `src/export/gifEncoder.worker.ts` (Vite module Web Worker):**
   - Uses `GIFEncoder`, `quantize`, `applyPalette` from `gifenc`.
   - Typed message protocol:
     - Main → Worker:
       - `{ type: 'init', width, height, totalFrames, accentColorsRgb }`
       - `{ type: 'frame', frameIndex, delayMs, buffer: ArrayBuffer }` (transferred)
       - `{ type: 'finish' }`
     - Worker → Main:
       - `{ type: 'progress', completedFrames, totalFrames }`
       - `{ type: 'done', buffer: ArrayBuffer }` (transferred)
       - `{ type: 'error', message: string }`
   - **Palette Stability:**
     - Builds a single 256-color global palette once from frame 0's RGBA pixels (quantized to `256 - reserved` colors) merged with exact RGB entries for theme accent colors (`lastMoveToStroke`, `checkGlow`, caption text, result badge colors) so highlights stay crisp and the board surface never shimmers between moves.
   - **Dirty-Rect Sub-Frame Encoding:**
     - Frame 0 writes the full frame with `palette` and `repeat: 0` (infinite loop).
     - Frames `>= 1` call `computeDirtyRect(prevRgba, currRgba, width, height)` and write only the cropped sub-rectangle (`xOffset`, `yOffset`, `dispose: 1`) using the global palette—greatly reducing both encoding time and output `.gif` size.
     - Copies `currRgba` into `prevRgba` in-place (reusing one buffer so memory never grows with game length).
2. **Create `src/export/replayExporter.ts`:**
   - Exposes `exportReplayGif(options, { signal, onProgress }): Promise<{ blob: Blob; frameCount: number; width: number; height: number }>`.
   - Spawns `new Worker(new URL('./gifEncoder.worker.ts', import.meta.url), { type: 'module' })`.
   - Builds timeline → rasterizes sprite cache once → loops over frames, rendering each onto a single reusable canvas, transferring `imageData.data.buffer` to the worker, and yielding (`setTimeout(0)`) between frames so React progress updates and Cancel clicks stay instantaneous.
   - Terminates the worker immediately on `AbortSignal` abort, error, or completion.
   - Exports `buildReplayFilename(metadata)` (sanitized slug + date, e.g., `enginexq-red-vs-black-2026-12-24.gif`) and `downloadBlob(blob, filename)` + `canShareGifFile(file)` helper for optional mobile Web Share API support.

---

## Phase 4 — `SavedGamesModal` Export UI & Trilingual i18n (Completed)

1. **Update `src/components/panels/SavedGamesModal.tsx` (`export` tab):**
   - Add a **Replay Animation (GIF)** card alongside **Current Position FEN** and **PGN**:
     - Compact option controls:
       - Speed pills (`Fast` / `Normal` / `Slow`).
       - Size pills (`Compact` / `HD`).
       - `Caption bar` checkbox toggle.
       - Range selector (`Full line (N moves)` / `Up to move M`) shown only when `currentNodeId` is not at the end of the active line.
     - Subtle note indicating it uses the active board/piece theme & orientation.
     - Primary **Generate GIF** button (disabled with helper text when the line has `0` moves).
     - While exporting: fixed-layout in-place progress bar (`Frame X / N` + percentage) and **Cancel** button (no layout jitter).
     - After completion:
       - Automatically triggers browser download of the `.gif`.
       - Displays a compact result strip with file size (e.g., `420 KB · 452×564`), **Preview** thumbnail (`<img>` bound to object URL), **Download .gif** button, and **Share** button (rendered only when `navigator.canShare?.({ files: [file] })` is true).
     - Cleanly aborts any in-flight export and revokes object URLs when changing export options, switching tabs, or closing the modal.
2. **Trilingual i18n (`src/core/i18n/locales/{en,zh-TW,zh-CN}.json`):**
   - Add `storage.gif.*` keys (section title, speed labels, size labels, caption bar toggle, range options, generate/generating/cancel/download/share actions, no-moves hint, error message) across all 3 locales with exact key parity.

---

## Phase 5 — Testing, Licensing & Documentation (Completed)

1. **Unit Tests (`tests/unit/replayExport.test.ts`):**
   - `buildReplayTimeline`:
     - Standard opening sequence (`ply 0..N`) produces `N + 1` frames with expected `delayMs` (start/middle/end holds) and move labels in both `traditional` and `iccs`.
     - Custom Black-to-move FEN with non-1 starting move number produces accurate `moveNumberPrefix` (`10...`, `11.`).
     - Active variation branch exports that branch rather than the main line; `range: 'toCurrent'` stops at `currentNodeId`.
     - Check detection sets `inCheckSide` on checking moves; checkmate final frame sets `1-0` / `0-1`.
   - `computeDirtyRect`:
     - Identical buffers return `null`.
     - Single changed region returns exact tight bounding box.
     - Disjoint changed regions (e.g., piece origin + destination + caption bar) return combined bounding box.
   - `gifenc` integration sanity test in Node: encode 2 synthetic RGBA frames and verify valid `GIF89a` header (`[0x47, 0x49, 0x46, 0x38, 0x39, 0x61]`) and trailing trailer byte (`0x3b`).
2. **Playwright E2E Test (`tests/e2e/app.spec.ts`):**
   - Play 2 moves (`炮二平五` + Black reply), open `SavedGamesModal` → `Export` tab.
   - Click `Generate GIF`, capture the Playwright `download` event, assert filename ends in `.gif`, read the downloaded file header bytes and verify `GIF89a` magic header + non-trivial size (> 5 KB), and assert the preview image is visible.
3. **Attribution & Architecture Docs:**
   - Update `THIRD_PARTY_LICENSES.md` (§10 Core Open-Source Libraries) with `gifenc` (MIT, version, `https://github.com/mattdesl/gifenc`).
   - Update `docs/design.md` (Repository Structure table with `src/export/`).
4. **Verification Gate:**
   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run build
   npm run test:e2e
   ```
