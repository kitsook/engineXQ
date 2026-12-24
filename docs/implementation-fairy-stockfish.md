# Fairy-Stockfish (WASM) Implementation Plan

> **Goal:** Add **Fairy-Stockfish (WASM)** as a first-class browser Xiangqi engine alongside Wukong JS and Pikafish WASM—running strictly in NNUE mode, with preset + custom `Skill Level` (0–20) support, lazy-cached WASM assets in the Service Worker, and a clean MIT Git tree.

## Product Decisions

1. **Asset sourcing (for now):** Fetch prebuilt `fairy-stockfish-nnue.wasm` npm package artifacts + official pinned Xiangqi NNUE (`xiangqi-c07e94a5c7cb.nnue`) via a build/deploy helper script (with URL override args so migrating to a custom pinned repo later requires no app-code changes).
2. **Evaluation mode:** NNUE-only. Require the Xiangqi NNUE file (cached in IndexedDB) and fail initialization cleanly if unavailable—never silently fall back to classical evaluation.
3. **PWA caching:** Lazy-cache all WASM engine JS/WASM/worker binaries on first use via `src/sw.ts` (`CacheFirst`), excluding `engines/**` from Workbox eager precaching in `vite.config.ts`.
4. **Difficulty & `Skill Level`:** Map `Skill Level` (0–20) across the standard difficulty presets (`Beginner` → `Max`) and expose it in the existing `Custom` difficulty slider (already conditionally rendered when `capabilities.skillLevel === true`).

---

## Phase 1 — Asset Fetcher & Upstream Inspection (Completed)

1. **Created `scripts/fetch-fairy-stockfish-wasm.mjs`** (mirroring `scripts/fetch-pikafish-wasm.mjs`):
   - Supports `--force` and optional positional overrides `[baseWasmUrl] [nnueUrl]`.
   - Downloads pinned `fairy-stockfish-nnue.wasm@1.1.12` runtime files (`stockfish.js` 64 KB, `stockfish.wasm` 1.56 MB, `stockfish.worker.js` 3.3 KB) from jsDelivr into gitignored `public/engines/fairy-stockfish/`.
   - Downloads pinned `xiangqi-c07e94a5c7cb.nnue` (10.74 MB, `+914 Elo`, 2025/10/31) from the official Fairy-Stockfish NNUE Google Drive mirror (`drive.usercontent.google.com`) and verifies SHA-256 (`c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11`).
2. **Created `public/engines/fairy-stockfish/README.md`** (tracked in Git, mirroring `public/engines/pikafish/README.md`).
3. **Verified upstream WASM runtime findings (critical for Phase 3):**
   - Engine ID: `Fairy-Stockfish [commit: b2e693ef, emscripten: 2.0.26] LB` (GPL-3.0).
   - **API:** Classic UMD factory `Stockfish(config)` returning a Promise resolving to `sf` with `sf.postMessage(cmd)`, `sf.addMessageListener(fn)`, `sf.FS.writeFile(path, uint8Array)`, and `sf.terminate()`. Note: `stockfish.js` overrides `config.print`/`config.printErr` to dispatch to `addMessageListener`, so output must be consumed via `sf.addMessageListener`.
   - **Module-worker quirk (`!pa && !E`):** Inside `{ type: 'module' }` Web Workers, both `window` and `importScripts` are undefined, which makes `stockfish.js` skip its internal `fetch()` for `stockfish.wasm`. Phase 3's worker must pre-fetch `stockfish.wasm` and pass `wasmBinary: new Uint8Array(wasmBuffer)` alongside `locateFile` (for `stockfish.worker.js`) and `mainScriptUrlOrBlob: scriptUrl`.
   - **Memory & Threads:** Compiled with `INITIAL_MEMORY = 128 MB`, `MAXIMUM_MEMORY = 2048 MB` (`shared: true`), and dynamic on-demand pthread spawning — so engineXQ's existing `1..8` Threads and `16..512 MB` WASM Hash caps fit comfortably with zero adjustments needed to `WASM_HASH_STEPS_MB`.
   - **NNUE & Coordinates verified live:** Writing `/xiangqi-c07e94a5c7cb.nnue` to `sf.FS` and sending `UCI_Variant xiangqi`, `Use NNUE true`, `EvalFile /xiangqi-c07e94a5c7cb.nnue` emits `info string NNUE evaluation using /xiangqi-c07e94a5c7cb.nnue enabled` on `eval`/`go`. Confirmed 1-based ranks (`moves h3e3` → `bestmove h10g8 ponder h1g3`, PV `g10e8 e3e7 f10e9`) and `Skill Level` (`-20..20`, default `20`).

---

## Phase 2 — Protocol Coordinate Translation & Shared Missing-Asset Error (Completed)

1. **0-based ↔ 1-based ICCS translation (`src/engines/protocol.ts`):**
   - Fairy-Stockfish in standard `uci` + `UCI_Variant xiangqi` uses **1-indexed ranks (`a1..i10`)**, while engineXQ uses **0-indexed ICCS (`a0..i9`)**.
   - Add pure helpers `iccs0To1(move)` (`h2e2` → `h3e3`, `h9g7` → `h10g8`) and `iccs1To0(move)` (`h3e3` → `h2e2`, `h10g8` → `h9g7`).
   - Add an optional `{ oneBasedRanks?: boolean }` option (default `false`) to:
     - `formatPositionCommand()` — translates outgoing `moves` via `iccs0To1`.
     - `parseInfoLine()` — matches `/^[a-i](?:10|[1-9])[a-i](?:10|[1-9])$/` for `pv` tokens and converts them back to `a0..i9` via `iccs1To0`.
     - `parseBestMoveLine()` — converts `bestMove` and `ponder` via `iccs1To0`.
2. **Generalize missing-asset error & capabilities (`src/engines/types.ts`, `src/engines/adapters/pikafishAdapter.ts`):**
   - Add `EngineAssetsMissingError` (`readonly code = 'ASSETS_MISSING'`, optional `engineId`).
   - Make `PikafishAssetsMissingError` extend `EngineAssetsMissingError` for backwards compatibility.
   - Add optional `maxThreads?: number` and `maxHashMb?: number` to `EngineCapabilities` if the fetched Fairy-Stockfish WASM binary has different limits than Pikafish (`8` threads / `512 MB`).

---

## Phase 3 — Fairy-Stockfish Worker, Adapter & Registry (Completed)

1. **Create `src/engines/workers/fairyStockfish.worker.ts`:**
   - Preserve all concurrency & protocol invariants from `pikafish.worker.ts`:
     - Serialized `commandQueue` + monotonic `latestSearchControlId` stale-search guard.
     - Clean `stopActiveSearch()` awaiting `bestmove` (with 1.5s timeout) before sending the next `setoption`/`position`/`go` (required for `go infinite`).
     - Ignore scoreless `currmove` `info` lines and prevent same-depth `lowerbound`/`upperbound` lines from overwriting exact scores.
   - **NNUE-only initialization:**
     1. Require `crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined'`; `HEAD`-check `stockfish.js`, `stockfish.wasm`, `stockfish.worker.js` (throw `ASSETS_MISSING` if missing).
     2. Fetch/cache `xiangqi-c07e94a5c7cb.nnue` via `loadOrFetchWeightFile('fairy-stockfish-xiangqi-nnue-c07e94a5c7cb', absNnueUrl, onProgress)`. Fail init if download or load fails.
     3. Load `stockfish.js` glue and instantiate the Emscripten factory with `locateFile` resolving `.wasm` and `.worker.js` against the `BASE_URL`-aware `baseUrl` (plus `mainScriptUrlOrBlob`).
     4. Write NNUE bytes into Emscripten FS at `/xiangqi-c07e94a5c7cb.nnue` (retaining the `xiangqi-` prefix required by Fairy-Stockfish).
     5. Run UCI setup:
        - `uci` → wait `uciok`
        - `setoption name UCI_Variant value xiangqi`
        - `setoption name Use NNUE value true`
        - `setoption name EvalFile value /xiangqi-c07e94a5c7cb.nnue`
        - `isready` → wait `readyok`
        - Reject initialization if engine output reports an NNUE load error.
   - **Option & search handling:**
     - Track `appliedThreads`, `appliedHash`, `appliedMultiPV`, and `appliedSkillLevel` (default `20`), only sending `setoption` + `isready` when changed.
     - Clamp `Threads` and `Hash` to verified compiled WASM limits.
     - On `search`: apply `request.skillLevel` (`0..20`) if present, or reset to `20` if omitted (ensuring Live Analysis, Hint, Post-Game Review, and full-strength gameplay never inherit a reduced skill level on a pooled worker).
     - Pass `{ oneBasedRanks: true }` to `formatPositionCommand`, `parseInfoLine`, and `parseBestMoveLine`.
2. **Create `src/engines/adapters/fairyStockfishAdapter.ts`:**
   - Export `FAIRY_STOCKFISH_WASM_DESCRIPTOR`:
     - `id: 'fairy-stockfish-wasm'`
     - `name: 'Fairy-Stockfish (WASM)'`
     - `author: 'Fabian Fichter & Fairy-Stockfish Developers'`
     - `license: 'GPL-3.0'`
     - `transport: 'worker-wasm'`
     - `protocol: 'uci'`
     - `descriptionKey: 'engines.fairyStockfishWasmDesc'`
     - `capabilities: { multiPV: true, skillLevel: true, eloLimit: false, threads: true, hash: true, nodesLimit: true, noiseCp: false, maxDepth: 30 }` (plus `maxThreads`/`maxHashMb` if needed).
   - Implement `FairyStockfishWasmAdapter` mirroring `PikafishWasmAdapter` (`initPromise` deduping, `BASE_URL`-aware defaults, clean `dispose`).
3. **Register in `src/engines/index.ts`:**
   - Register `FAIRY_STOCKFISH_WASM_DESCRIPTOR` in `registerDefaultEngines()` and re-export the adapter.

---

## Phase 4 — Difficulty Presets, Stores, UI & i18n (Completed)

1. **Difficulty & caps (`src/engines/difficulty.ts`):**
   - `resolveDifficulty()` already forwards `skillLevel` for presets (`0, 4, 9, 14, 18, 20`) and `custom` when `capabilities.skillLevel` is `true`; verify preset play quality and respect any engine-specific `maxHashMb` / `maxThreads` caps.
2. **Store error checks (`src/store/engineStore.ts`, `src/store/analysisStore.ts`):**
   - Replace `err instanceof PikafishAssetsMissingError` with `err instanceof EngineAssetsMissingError` at all 4 catch sites (`engineStore.ts:580`, `analysisStore.ts:320,386,460`).
3. **UI missing-assets banners (`EngineModePanel.tsx`, `AnalysisPanel.tsx`, `ReviewPanel.tsx`):**
   - Resolve `ASSETS_MISSING` error copy by `engineId` (`fairy-stockfish-wasm` → `engines.fairyStockfishAssetsMissing`, `pikafish-wasm` → `engines.pikafishAssetsMissing`, fallback to `error.message`).
4. **Trilingual i18n (`src/core/i18n/locales/{en,zh-TW,zh-CN}.json`):**
   - Add `engines.fairyStockfishWasmDesc` and `engines.fairyStockfishAssetsMissing`.
   - Generalize `engineSettings.wasmHashHint` and `engineSettings.wasmHashClampedNote` from "Pikafish WASM" to "WASM engines".

---

## Phase 5 — Lazy-Cache PWA Service Worker & Vite Config (Completed)

1. **`vite.config.ts`:**
   - Update `injectManifest.globIgnores` to `['library/**', 'engines/**']` so neither Pikafish nor Fairy-Stockfish WASM binaries are eagerly precached on initial visit.
2. **`src/sw.ts`:**
   - Replace `PIKAFISH_CACHE = 'enginexq-pikafish-assets-v1'` with `ENGINE_ASSETS_CACHE = 'enginexq-engine-assets-v1'`.
   - Broaden the runtime `CacheFirst` route to `url.pathname.includes('/engines/') && !url.pathname.endsWith('.nnue')` (with `withCoiHeaders()`), keeping `.nnue` files exclusively in IndexedDB.
   - Evict legacy `enginexq-pikafish-assets-*` and outdated `enginexq-engine-assets-*` caches in the `activate` handler.

---

## Phase 6 — CI/CD, Docs & Verification (Completed)

1. **CI (`.github/workflows/deploy-pages.yml`):**
   - Add `node scripts/fetch-fairy-stockfish-wasm.mjs` right after `node scripts/fetch-pikafish-wasm.mjs`.
2. **Docs:**
   - Update `THIRD_PARTY_LICENSES.md` with Fairy-Stockfish WASM (GPL-3.0) and Xiangqi NNUE attribution.
   - Update `docs/design.md` (architecture diagram, engine details, lazy `engines/**` caching, scripts).
3. **Tests:**
   - **Unit (`tests/unit/engines.test.ts`):**
     - `iccs0To1` / `iccs1To0` round-trips (including rank `0`↔`1` and `9`↔`10`).
     - `formatPositionCommand`, `parseInfoLine`, and `parseBestMoveLine` with `{ oneBasedRanks: true }`.
     - `fairy-stockfish-wasm` registration, capabilities (`skillLevel: true`), `resolveDifficulty()`, and `EngineAssetsMissingError`.
   - **E2E (`tests/e2e/app.spec.ts`):**
     - Add a live Playwright test (auto-skipping when `public/engines/fairy-stockfish/` assets are absent) verifying `Fairy-Stockfish (WASM)` selection, `Skill Level` slider in `Custom`, real NNUE reply to `炮二平五` (`Ply 2`), and Live Analysis Multi-PV output.
4. **Full Verification Run:**
   ```bash
   node scripts/fetch-fairy-stockfish-wasm.mjs
   npm run typecheck
   npm run lint
   npm test
   npm run build
   npm run test:e2e
   ```
