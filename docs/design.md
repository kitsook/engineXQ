# engineXQ — Architecture & Design Reference

> **Purpose:** Concise technical reference for contributors and future LLM sessions. Read this before making architectural, engine, UI, or deployment changes.

## 1. System Overview

**engineXQ** is an offline-capable Progressive Web App (PWA) for playing and analyzing Chinese Chess (Xiangqi) on desktop and mobile browsers, with optional local native UCI/UCCI engine integration.

- **Stack:** React 19 · TypeScript (strict) · Vite 6 · Tailwind CSS v4 · Zustand 5 · IndexedDB (`idb`) · `i18next` · `vite-plugin-pwa` (`injectManifest`) · Vitest · Playwright.
- **License:** engineXQ source is **MIT** (`LICENSE`). The bundled Xiangqi Library includes CCPD (`public/library/ccpd/`, **CC BY 4.0**) and Ming/Qing Classical Manuals (`public/library/classical/`, **Public Domain** historical works extracted from MIT-licensed `.xqf` archives with commentary stripped). Third-party Pikafish WASM (GPL-3.0), Fairy-Stockfish WASM (GPL-3.0), and NNUE weights (including Pikafish's non-commercial `NNUE-License`) are **never committed to Git**; they are fetched at build/deploy time. See [`THIRD_PARTY_LICENSES.md`](../THIRD_PARTY_LICENSES.md).

```mermaid
flowchart TB
  subgraph UI["React UI & Zustand Stores"]
    AppShell["AppShell (Portrait / Landscape)"]
    Board["XiangqiBoard + BoardEditor"]
    Panels["EngineMode / GameControls / MoveLog / Analysis / Review / Themes"]
    Stores["gameStore · engineStore · analysisStore · uiStore"]
  end

  subgraph Core["Pure TypeScript Domain (src/core/xiangqi/)"]
    Rules["Board · MoveGen · Rules · FEN · Notation · PGN · MoveTree"]
  end

  subgraph Engines["Pluggable Engine Layer (src/engines/)"]
    Reg["EngineRegistry + resolveDifficulty()"]
    Wukong["WukongEngineAdapter -> wukong.worker.ts (JS)"]
    Pika["PikafishWasmAdapter -> pikafish.worker.ts (WASM + Pthreads)"]
    Fairy["FairyStockfishWasmAdapter -> fairyStockfish.worker.ts (WASM + Pthreads)"]
    WS["WsEngineAdapter -> NativeBridgeClient (WebSocket)"]
  end

  subgraph Infra["Persistence, PWA & Native Bridge"]
    IDB["IndexedDB (enginexq-db: activeSession, savedGames, weights)"]
    SW["Custom Service Worker (src/sw.ts: Workbox + COOP/COEP headers)"]
    Bridge["Optional Node WS Bridge (server/) -> Native UCI/UCCI Binaries"]
  end

  AppShell --> Board & Panels
  Board & Panels --> Stores
  Stores --> Rules
  Stores --> Reg
  Reg --> Wukong & Pika & Fairy & WS
  Stores --> IDB
  Pika --> IDB
  Fairy --> IDB
  WS --> Bridge
  SW -. "Offline cache + SharedArrayBuffer isolation" .-> AppShell
```

---

## 2. Repository Structure

| Path | Responsibility |
| --- | --- |
| `src/core/xiangqi/` | Pure TS, zero-DOM Xiangqi rules engine: `types.ts`, `board.ts`, `movegen.ts`, `fen.ts`, `rules.ts`, `notation.ts`, `moveTree.ts`, `pgn.ts`. |
| `src/core/i18n/` | `i18next` setup + `locales/{en,zh-TW,zh-CN}.json` (UI chrome only). |
| `src/core/audio/` | Procedural Web Audio wood-piece sounds (`soundEffects.ts`) using `latencyHint: 'playback'`, `baseLatency`-aware scheduling lookahead (20–60 ms), iOS `navigator.audioSession.type = 'ambient'` mixing, gesture unlock, a desktop-only sub-audible keep-warm stream (`setKeepWarm`) strictly during active MvM playback (no-op on mobile), a 90 ms cold-start wake primer for non-keepalive gaps (>800 ms), and `AudioContext.suspend()` strictly on mute/background hide. |
| `src/engines/` | Pluggable engine interface (`types.ts`), UCI/UCCI parser/formatter + 0↔1 rank ICCS translation (`protocol.ts`), `registry.ts`, `difficulty.ts`, IndexedDB NNUE cache (`weightsCache.ts`), WASM script/weight cache stats & clearing (`engineCache.ts`), adapters (`wukongAdapter.ts`, `pikafishAdapter.ts`, `fairyStockfishAdapter.ts`, `wsEngineAdapter.ts`), Web Workers (`workers/`), and built-in JS engine (`wukong/searchEngine.ts`). |
| `src/analysis/` | Eval normalization & ΔWP move classification (`evalUtils.ts`), dedicated Live Analysis/Hint runner (`liveAnalyzer.ts`, `useLiveAnalysisController.ts`), and batch Post-Game Blunder Reviewer (`gameReviewer.ts`). |
| `src/store/` | Zustand state: `gameStore.ts`, `engineStore.ts`, `analysisStore.ts`, `uiStore.ts`, `useGameEngineController.ts` (HvM / MvM turn loop), plus `engineCacheActions.ts` (coordinated engine worker teardown & WASM/NNUE cache reset). |
| `src/storage/` | IndexedDB schema (`db.ts`), CRUD + `localStorage` fallback (`sessionPersistence.ts`), debounced auto-save hook (`useSessionAutoSave.ts`). |
| `src/components/` | `board/` (SVG board, pieces, overlays, EvalBar), `editor/` (BoardEditor), `layout/` (AppShell, PlayerBar), `panels/` (EngineModePanel, GameControls, MoveLogPanel, AnalysisPanel, ReviewPanel, LibraryModal, SavedGamesModal), `settings/` (EngineSettingsModal, ThemePicker), `pwa/` (install hook). |
| `src/export/` | Client-side animated GIF replay exporter: pure move-timeline & delta-frame helpers (`replayTimeline.ts`), precached `.woff2` base64 font inliner (`fontInliner.ts`), SVG-sprite Canvas 2D frame compositor (`boardCanvasRenderer.ts`), streaming `gifenc` Web Worker (`gifEncoder.worker.ts`), and export orchestrator (`replayExporter.ts`). |
| `src/library/` | Built-in Xiangqi Library types (`types.ts`) and lazy pack loader / `MoveTree` reconstructor (`libraryLoader.ts`) backed by sharded JSON under `public/library/`. |
| `src/themes/` | 4 board themes (`boardThemes.ts`) and 4 piece sets (`pieceThemes.ts`). |
| `src/assets/fonts/` | Subsetted 8.6 KB `xiangqi-brush-bold.woff2` (14 bold modern brush calligraphy glyphs derived from `Bakudai-Bold` for `Traditional Carved`), 5.0 KB `masafont-river-bold.woff2` (5 bold calligraphy glyphs for board river `楚河 漢界`), and 10.0 KB `huiwen-mincho-xiangqi.woff2` (14 antique letterpress Ming glyphs for `Antique Stone` / `ink-seal`). |
| `src/sw.ts` | Unified Workbox precache + lazy runtime WASM engine JS/WASM cache + COOP/COEP header injector. |
| `server/` | Optional local Node.js WebSocket bridge (`bridgeServer.ts`, `engineProcess.ts`, `protocol.ts`) wrapping native UCI/UCCI executables. |
| `scripts/` | `fetch-pikafish-wasm.mjs` (downloads Pikafish WASM + verified pinned NNUE into gitignored `public/engines/pikafish/`), `fetch-fairy-stockfish-wasm.mjs` (downloads Fairy-Stockfish WASM + verified pinned Xiangqi NNUE into gitignored `public/engines/fairy-stockfish/`), `build-ccpd-library.ts` (converts/deduplicates CCPD Big5 PGNs into `public/library/ccpd/*.json`), `build-classical-library.ts` + `lib/xqfParser.ts` (clean-room `.xqf` parser converting Ming/Qing manuals with variation trees into `public/library/classical/*.json` and merging `catalog.json`), and `generate-icons.mjs` (Playwright-rendered PWA PNGs). |
| `tests/` | `tests/unit/` (Vitest, 12 suites) and `tests/e2e/app.spec.ts` (Playwright Chromium E2E across desktop landscape & mobile portrait). |

---

## 3. Core Xiangqi Domain (`src/core/xiangqi/`)

- **Board Coordinates:** Flat 90-element array (`sq = rank * 9 + file`, `file ∈ [0..8]` = `a..i`, `rank ∈ [0..9]`). Red starts at ranks `0..3` (bottom), Black at `6..9` (top).
- **Rules & Legality:** Full Xiangqi rules including palace bounds, elephant eye & horse leg blocking, flying general (facing kings), cannon screen capture, check evasion, checkmate/stalemate (both are losses in Xiangqi), insufficient material, 60-move draw (`120` half-plies), and threefold repetition / perpetual check (`analyzeRepetition`).
- **Perft Invariants (tested in `tests/unit/perft.test.ts`):** Initial position depth 1 = `44`, depth 2 = `1,920`, depth 3 = `79,666`.
- **MoveTree & Row Pairing (`moveTree.ts`):**
  - Branching tree of `MoveNode`s storing canonical FEN, Zobrist `bigint` hash, ICCS, and Traditional/Simplified Chinese notation.
  - `buildMoveRows(mainLine)` pairs moves into Red/Black rows using the root FEN's starting `turn` and `fullMoveNumber`, so custom Black-to-move setups and mid-game FENs render properly (`10. ... | B`, `11. R | B`).
  - `getCapturedPieces(nodeId)` / `getCapturedPiecesFromPath(path)` aggregates opponent pieces captured by each side along the path from root to `nodeId`, grouped by type in descending material value order (`r, c, n, b, a, p`) so standard games, custom FEN setups, undo/redo, and variations stay synchronized.

---

## 4. State Management (`src/store/`)

| Store | Responsibility | Key Concurrency / UX Invariants |
| --- | --- | --- |
| `gameStore` | Active `BoardState`, `MoveTree`, `currentNodeId`, `lastAction` (`init` \| `move` \| `navigate` \| `reset` \| `idle`), game `status`, `variationMode`, selection/legal moves. | Single `activeSession` snapshot (`id: 'current'`) auto-saved to IndexedDB (200ms debounce) and silently resumed on reload. |
| `engineStore` | `gameMode` (`hvh` / `hvm` / `mvm`), `humanSide`, independent Red/Black engines, difficulty presets, independent `redCustomDifficulty` / `blackCustomDifficulty`, MvM playback & delay, native WS bridge state. | Monotonic `searchGeneration` + target-node check cancel/ignore stale async search replies. `shouldAutoTriggerAi()` triggers HvM AI replies strictly after an active `move` (even when replaying an existing branch after undo) while waiting for an explicit `AI Move` click on loaded/navigated/reset/mode-switched AI turns, and lets MvM play from any node whenever `mvmPlaying` is active (auto-pausing on external navigation/reset). `setGlobalPerformance()` updates both sides' `threads` & `hashMb`. Gameplay engines are cached in a module-level pool. |
| `analysisStore` | Live Analysis (`enabled`, `engineId`, `analysisSpeed`, `multiPV`, `lines`, `linesFen`, `currentRedScore`), Hint (`hintMove`, `hintLoading`), and Post-Game Review (`reviewSpeed`, `reviewRunning`, `reviewProgress`, `reviewReport`). | Separate `liveAnalysisRunId` and `hintRunId` prevent stale async completions from clobbering newer runs; `linesFen` binds Multi-PV lines and arrows strictly to the FEN they were computed for. Turning Live Analysis on/off clears `hintMove`; requesting a Hint cancels overlapping Live Analysis. Options (`engineId`, `analysisSpeed`, `multiPV`, `showArrows`, `reviewSpeed`, `showBestMoveArrow`) are persisted in `localStorage`. |
| `uiStore` | `boardThemeId`, `pieceThemeId`, `flipped`, `showCoordinates`, `notationFormat` (`traditional` \| `iccs`), `soundEnabled`, `language` (`zh-TW` \| `zh-CN` \| `en`), `activeTab`. | Persisted in `localStorage`. |

---

## 5. Pluggable Engine Layer (`src/engines/` & `server/`)

All engines implement the `XiangqiEngine` interface (`init`, `setOptions`, `newGame`, `search`, `stop`, `dispose`) and register an `EngineDescriptor` with explicit `capabilities` (`multiPV`, `skillLevel`, `eloLimit`, `threads`, `hash`, `nodesLimit`, `noiseCp`, `maxDepth`).

### Built-in & External Engines
1. **Wukong JS (`wukong-js`)** — Pure TS engine (`src/engines/wukong/searchEngine.ts`) running inside `wukong.worker.ts` (with direct synchronous fallback in Node unit tests):
   - Negamax + PVS + Quiescence + Transposition Table + killer moves + Multi-PV + `noiseCp` evaluation noise for lower difficulties.
   - Tracks `historyHashes: bigint[]` seeded from `fen` + `moves` to score repeated positions and 60-move draws as `0`.
   - Supports `infinite: true` in `wukong.worker.ts` via stepped async iterative deepening (`d1 → d10`, yielding with `setTimeout(0)` between depths so `stop` cancels immediately).
2. **Pikafish WASM (`pikafish-wasm`)** — Runs inside `pikafish.worker.ts`:
   - Loads classic Emscripten `Pikafish` glue (`pikafish.js`, `PTHREAD_POOL_SIZE = 8`) with `mainScriptUrlOrBlob` pointing to the absolute script URL.
   - Fetches and caches the pinned ~48.4 MB `pikafish.nnue` (`Pikafish.2026-09-06.7z`, key `pikafish-nnue-2026-09-06`) in IndexedDB (`weightsCache.ts`), writes it to `/pikafish.nnue` in Emscripten FS **before** calling `pikafish_initialize()`, then sends `EvalFile` via `pikafish_command()`.
   - Requires `crossOriginIsolated && SharedArrayBuffer` for pthreads; falls back cleanly to single-thread builds (`pikafish-st.js`) if present or reports a clear error.
   - Tracks `appliedThreads`, `appliedHash`, and `appliedMultiPV` so `setoption` is only sent when values actually change (preventing pthread pool teardown and hash wipes on every move).
3. **Fairy-Stockfish WASM (`fairy-stockfish-wasm`)** — Runs inside `fairyStockfish.worker.ts`:
   - Loads `fairy-stockfish-nnue.wasm@1.1.12` (`stockfish.js`, `stockfish.wasm`, `stockfish.worker.js`, Emscripten 2.0.26 with dynamic pthread spawning and 2 GB max shared memory), pre-fetching `stockfish.wasm` into `wasmBinary` and shadowing `importScripts` in the factory loader so `ENVIRONMENT_IS_WORKER` resolves cleanly inside a Vite module worker.
   - Strictly NNUE-only: fetches and caches the pinned ~10.7 MB `xiangqi-c07e94a5c7cb.nnue` (key `fairy-stockfish-xiangqi-nnue-c07e94a5c7cb`) in IndexedDB (`weightsCache.ts`), writes it to `/xiangqi-c07e94a5c7cb.nnue` in Emscripten FS, sets `UCI_Variant xiangqi`, `Use NNUE true`, `EvalFile`, and probes `eval` on init to verify NNUE activation.
   - Translates between engineXQ's 0-based ICCS (`a0..i9`) and Fairy-Stockfish's 1-based Xiangqi UCI ranks (`a1..i10`) via `{ oneBasedRanks: true }` in `src/engines/protocol.ts`.
   - Supports native `Skill Level` (`0..20`, mapped to presets and Custom slider), tracking `appliedThreads`, `appliedHash`, `appliedMultiPV`, and `appliedSkillLevel` (resetting to `20` when omitted so pooled workers never leak weakened skill into full-strength play, Live Analysis, Hints, or Post-Game Review).
4. **Native UCI/UCCI Bridge (`server/`)** — Local WebSocket server (`ws://127.0.0.1:8787`) spawning configured binaries from `server/engines.json` via `NativeEngineProcess` (`server/src/engineProcess.ts`) and registering them dynamically into `engineRegistry`.

### Critical Engine Protocol Invariants
- **Always forward move history:** Gameplay (`engineStore.ts`), Live Analysis, Hint, and Post-Game Review send `position fen <rootFen> moves <m1 m2 ...>` rather than only the current FEN, enabling built-in Xiangqi repetition and perpetual-check/chase detection.
- **Preserve scored PV lines against `currmove`:** `pikafish.worker.ts`, `fairyStockfish.worker.ts`, and `server/src/engineProcess.ts` ignore scoreless UCI `info` progress lines (e.g., `info depth 22 currmove h2e2 currmovenumber 1`) and avoid letting aspiration `lowerbound`/`upperbound` lines clobber an exact score at the same depth.
- **Clean `stop` handshake:** `pikafish.worker.ts`, `fairyStockfish.worker.ts`, and `server/src/engineProcess.ts` await `bestmove` (with a 1.5s timeout) when stopping an active search before starting the next `position` + `go`, preventing stale `bestmove` responses from terminating a new search (essential for `go infinite`).
- **Always forward `threads` & `hash`:** `resolveDifficulty()` in `src/engines/difficulty.ts` applies configured `threads` and `hashMb` on **all** difficulty presets (`Beginner` → `Grandmaster` as well as `Custom`) whenever the engine declares those capabilities. Browser WASM engines clamp `Threads` to `8` and `Hash` to `512 MB` (safe headroom inside the WASM linear heap), while native bridge engines support power-of-2 Hash sizes up to `4 GB`. Default Threads (`detectDefaultThreads()`) is device-aware (`floor(0.5 × navigator.hardwareConcurrency)`, clamped to `1..8`, falling back to `1`), and default Hash (`detectDefaultHashMb()`) is device-aware (`128 MB` on desktop, `32 MB` on mobile / ≤4 GB RAM, `16 MB` on ≤2 GB RAM).

---

## 6. Analysis, Hints & Post-Game Review (`src/analysis/`)

- **Isolated Worker / Process (`LiveAnalyzer`):** Live Analysis & Hints use their own dedicated engine instance (separate Web Worker for Wukong/Pikafish/Fairy-Stockfish, and isolated `instanceId` process handle on the Native WS Bridge) so they never collide with the gameplay worker pool. `useLiveAnalysisController` pauses Live Analysis during HvM AI turns or while a batch review is running, while allowing real-time Multi-PV analysis to run concurrently alongside MvM playback.
- **4-Tier Live Analysis / Hint Speed (`AnalysisPanel.tsx`):** `Fast`, `Standard` (default), `Deep`, and `∞` (Continuous — sends `go infinite` on WASM/Native UCI engines or stepped deepening on Wukong until a move is made or stopped; Hint uses `Deep` when `∞` is selected).
- **3-Tier Post-Game Review (`ReviewPanel.tsx` & `gameReviewer.ts`):**
  - `Fast`: Wukong `d2/0.22s` · WASM/Native UCI `d8/0.3s`
  - `Standard`: Wukong `d3/0.55s` · WASM/Native UCI `d11/0.8s`
  - `Deep`: Wukong `d7/2.0s` · WASM/Native UCI `d22/2.5s`
  - Shares the Analysis/Review engine selector (visible in both tabs) and configured `threads`/`hash`.
  - Reviews the **active line** (`tree.getActiveLine(currentNodeId)`) rather than only the main line, recording variation divergence metadata (`isVariation`, `branchStartPly`, `branchNodeId`) for graph markers, branch indicators, and inline badges on side-variation pills.
  - Evaluates terminal checkmate/stalemate (`generateLegalMoves(board).length === 0`) and insufficient-material positions directly without calling the engine (which would otherwise return `bestmove (none)` with no score).
- **Board Arrow Precedence (`AppShell.tsx`):** `Hint` > `Live Analysis Multi-PV` (when `analysisEnabled && showArrows`) > `Review Best Move` (strictly scoped to `activeTab === 'review' && reviewReport && showBestMoveArrow`).

---

## 7. UI, Typography, Layout & i18n Invariants

Future changes **must preserve** these product decisions:

1. **UI-Only Trilingual i18n (`zh-TW`, `zh-CN`, `en`):**
   - Language switching translates **UI chrome only** via a compact header `<select>` displaying `EN` / `繁` / `简` (`appearance-none`, no icon/arrow).
   - Board piece glyphs, river calligraphy (`楚河 漢界`), board coordinates, player badges, captured-piece mini icons (`MiniPieceIcon`), and editor palette pins MUST keep `lang="en"` so browser CJK font fallback / OpenType `locl` shaping never alters piece characters when switching UI language.
2. **Notation Toggle:** Only **Traditional / ICCS** in the UI (`MoveLogPanel.tsx`), while PGN import still accepts Simplified Chinese files.
3. **Piece Themes (`pieceThemes.ts` & `Piece.tsx`):**
   - Board river calligraphy (`楚河 漢界` in `BoardGridSvg.tsx`) uses bundled `src/assets/fonts/masafont-river-bold.woff2` (`@font-face 'MasaFont'` in `src/index.css`, `fontWeight: 700`, `fontSize: 72`) with true 180° physical board orientation: `楚河` always faces Black and `漢界` always faces Red (the left-half label is rotated 180° to face the top player and swaps with the right-half label on board flip).
   - `Traditional Carved` uses bundled `src/assets/fonts/xiangqi-brush-bold.woff2` (`@font-face 'Xiangqi Brush'` in `src/index.css`, precached by Workbox), with `fontWeight: 700`, `fontSizeScale: 1.18`, `textYScale: 0`, and pure-SVG dark walnut grain / turned-bevel / incised-groove rendering (`surfaceTexture: 'wood'` via `PieceThemeDefs` in `Piece.tsx`), falling back to the serif/calligraphy stack (`"Kaiti TC", "STKaiti", "DFKai-SB", "KaiTi", "Noto Serif TC", Georgia, serif`).
   - `Modern Flat` uses the serif/calligraphy fallback stack (`"Kaiti TC", "STKaiti", "DFKai-SB", "KaiTi", "Noto Serif TC", Georgia, serif`) so `dominant-baseline="central"` aligns consistently (do not put `system-ui` ahead of `serif`).
   - SVG piece text vertical offset scales with `radius` (`y = -1 + radius * (theme.textYScale ?? 0.055)`).
   - `Antique Stone` (`id: 'ink-seal'`, default & first in list) uses bundled `src/assets/fonts/huiwen-mincho-xiangqi.woff2` (`@font-face 'Huiwen Mincho'` in `src/index.css`, precached by Workbox), with `fontWeight: 400`, `fontSizeScale: 1.08`, subtle rounded SVG stroke (`textStrokeScale: 0.012`), `textYScale: 0`, pure-SVG veined marble / chiseled-stone bevel / incised-groove rendering (`surfaceTexture: 'stone'`), and `TRADITIONAL_LABELS`.
4. **Zero-Jitter & Responsive Layout Rules:**
   - **Status bar (`GameControls.tsx`):** Engine loading/NNUE download progress and live `Engine thinking...` telemetry render **in-place** inside the fixed-height (`h-9`) status bar—never mount/unmount a separate banner above it.
   - **Player bars (`PlayerBar.tsx`):** Captured opponent piece icons (`MiniPieceIcon`, grouped by type with inline `×N` counts when `N > 1`) render inline inside the single-row `PlayerBar` at `18px` (mobile) / `21px` (desktop)—shorter than the `24px` `帥`/`將` badge—so bar height never shifts when pieces are captured or undone.
   - **Desktop EvalBar (`AppShell.tsx`):** In landscape, `EvalBar` renders out-of-flow (`absolute right-full`) inside a reserved `pl-10` gutter on the board stage so showing/hiding it never resizes or shifts the board. Review-driven `EvalBar` visibility is scoped to `activeTab === 'review'` on nodes present in `reviewReport`.
   - **Move Log scrolling (`MoveLogPanel.tsx`):** Scroll the active move using container-local `listContainerRef.scrollTop` math—**never** `scrollIntoView()` (which scrolls the outer `window` on mobile portrait when Move Log is below the fold).
   - **Board Editor (`BoardEditor.tsx`):** In landscape (`lg:flex-row`), the board wrapper MUST use `lg:flex-1 lg:min-w-0 lg:min-h-0` with explicit `width: min(100%, calc((100dvh - 104px) * 0.8968))` (never `lg:w-auto`).

---

## 8. Storage, PWA & Deployment

- **IndexedDB (`enginexq-db`, v1):** Three object stores: `activeSession` (single key `'current'`), `savedGames` (indexed by `updatedAt`), and `weights` (NNUE `ArrayBuffer` keyed by versioned ID e.g. `pikafish-nnue-2026-09-06`, `fairy-stockfish-xiangqi-nnue-c07e94a5c7cb`).
- **Unified Service Worker (`src/sw.ts`):**
  - Built via `vite-plugin-pwa` `injectManifest` (MUST keep literal `self.__WB_MANIFEST` token for Workbox manifest injection).
  - Precaches app shell + `woff2` + icons (`globPatterns` in `vite.config.ts`, explicitly excluding `library/**` and `engines/**` via `globIgnores` so the 14 MB library packs and WASM engine binaries are never eagerly precached).
  - Runtime CacheFirst for `/engines/` JS/WASM/worker assets (`ENGINE_ASSETS_CACHE`, explicitly skips `.nnue`, which lives in IndexedDB; validates `status === 200`, non-HTML content-type, unencoded `Content-Length`, and `\0asm` magic bytes before caching, and bypasses cache with `cache: 'reload'` when requested on retry) and `/library/*.json` packs (stored in versioned `LIBRARY_CACHE`, currently `enginexq-library-v3`, with NetworkFirst + offline cache fallback for `/library/catalog.json`). On `activate`, any older `enginexq-library-*`, legacy `enginexq-pikafish-assets-*`, or outdated `enginexq-engine-assets-*` caches are automatically purged.
  - Injects `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: credentialless`, and `Cross-Origin-Resource-Policy: cross-origin` onto all same-origin responses so `SharedArrayBuffer` / WASM pthreads work on static hosts like GitHub Pages (which cannot set custom HTTP headers). `src/main.tsx` reloads once on first visit if `crossOriginIsolated` is false after SW activation.
- **Built-in Library Regeneration & Cache Invalidation:**
  - **Regenerate CCPD packs:** Clone the upstream dataset (`Yvonne761/Chinese-Chess-Practical-Dataset`) to a temporary folder outside the repo, then run:
    ```bash
    npx tsx scripts/build-ccpd-library.ts /path/to/Chinese-Chess-Practical-Dataset
    ```
    The script decodes Big5 PGNs to UTF-8, enforces `validateFen()` on every starting position, normalizes opening variations to `INITIAL_FEN`, deduplicates globally, and merges `public/library/ccpd/*.json` into `public/library/catalog.json` (preserving `classical` packs).
  - **Regenerate Classical Manuals packs:** From a local checkout of `zfdang/chinese-chess-fish-android`, run:
    ```bash
    npx tsx scripts/build-classical-library.ts /path/to/chinese-chess-fish-android/app/src/main/assets/XQF/古谱篇
    ```
    The script parses the 13 Ming/Qing `.xqf` manuals via `scripts/lib/xqfParser.ts`, strips modern commentary, validates all starting FENs and variation branches against engineXQ's rules, and merges `public/library/classical/*.json` into `public/library/catalog.json` (preserving `ccpd` packs). Run `VERIFY_FULL_LIBRARY=1 npm test` afterward to run the exhaustive all-1,714-item variation-tree reconstruction test (default `npm test` samples per pack to keep CI fast).
  - **Invalidate PWA cache for deployed users:** Because `ccpd/*.json` and `classical/*.json` packs are served `CacheFirst`, **bump `LIBRARY_CACHE`** in `src/sw.ts` (e.g., `enginexq-library-v3` → `enginexq-library-v4`) whenever committed pack contents change. On the next SW activation, `src/sw.ts` deletes all older `enginexq-library-*` caches automatically.
  - **Clear cache locally during dev/debugging:** Delete `enginexq-library-*` in browser DevTools → **Application → Cache Storage** (or run `caches.keys().then(ks => ks.filter(k => k.startsWith('enginexq-library-')).forEach(k => caches.delete(k)))` in the browser console) and reload. In unit tests, call `resetLibraryCache()` from `src/library/libraryLoader.ts` to clear the in-memory promise cache.
- **Engine Cache Integrity & Manual Recovery (`weightsCache.ts`, `engineCache.ts` & `engineCacheActions.ts`):**
  - **Download guards:** `weightsCache.ts` and `src/sw.ts` validate `HTTP 200`, reject HTML/XHTML fallback pages, verify `Content-Length` on unencoded responses, verify `\0asm` headers on WASM binaries, and verify NNUE SHA-256 checksums via WebCrypto (`crypto.subtle.digest`) on download before persisting to IndexedDB. `scripts/fetch-pikafish-wasm.mjs` and `scripts/fetch-fairy-stockfish-wasm.mjs` enforce strict pinned upstream SHA-256 verification during CI (failing the build on mismatch), while `vite.config.ts` computes and injects the actual built NNUE hashes via `__ENGINE_NNUE_SHA256__` so client verification always matches the deployed files.
  - **Manual recovery & reload:** Users can clear all cached WASM engine scripts (`enginexq-engine-assets-*` / legacy `enginexq-pikafish-assets-*` in Cache Storage) and IndexedDB NNUE weights (`weights` store) via a single **Clear Engine Cache** button in `EngineSettingsModal.tsx` or via the contextual **Clear Cache & Retry** button on WASM engine error banners (`EngineModePanel.tsx`, `AnalysisPanel.tsx`, `ReviewPanel.tsx`).
  - `clearEngineCache()` safely aborts active reviews, stops/disposes `liveAnalyzer` and pooled gameplay workers (`disposeAllEngines()`), clears error banners, wipes only engine caches — leaving `activeSession`, `savedGames`, Workbox app precache, and `enginexq-library-*` untouched (with an offline confirmation prompt when `navigator.onLine === false`) — and marks WASM engines to fetch with `cache: 'reload'` on their next initialization so the browser HTTP cache is also bypassed until init succeeds.
- **GitHub Pages Deployment (`.github/workflows/deploy-pages.yml`):**
  - Downloads Pikafish WASM + pinned NNUE (`node scripts/fetch-pikafish-wasm.mjs`) and Fairy-Stockfish WASM + pinned Xiangqi NNUE (`node scripts/fetch-fairy-stockfish-wasm.mjs`) during CI, builds with `VITE_BASE_PATH="/<repo>/"`, and deploys via `actions/deploy-pages`.

---

## 9. Verification Workflow & Common Pitfalls

```bash
npm run typecheck   # Strict TypeScript check
npm run lint        # ESLint (0 errors, 0 warnings expected)
npm test            # Vitest unit & integration suite (87 tests across 12 files)
npm run build       # TypeScript + Vite bundle + Workbox SW (dist/)
npm run test:e2e    # Playwright E2E suite (16 tests; runs against dist/ via vite preview)
```

### Pitfalls to Remember
1. **Always `npm run build` before `npm run test:e2e`:** `playwright.config.ts` serves `dist/` via `npm run preview`, not the Vite dev server.
2. **WASM engine assets are gitignored:** `public/engines/pikafish/` and `public/engines/fairy-stockfish/` binaries/weights are excluded from Git by design. If missing locally, run `node scripts/fetch-pikafish-wasm.mjs` and `node scripts/fetch-fairy-stockfish-wasm.mjs`. Their respective Playwright E2E tests auto-skip if assets are absent and run live when present.
3. **Never commit engine binaries or weights:** Keep `public/engines/**/*` (except `README.md`) out of Git to preserve the clean MIT source tree.
4. **Always bump `LIBRARY_CACHE` when regenerating `public/library/`:** Pack JSONs are served `CacheFirst` by `src/sw.ts`; increment `LIBRARY_CACHE` (`enginexq-library-vN`) so returning PWA users automatically evict stale packs on activation.
