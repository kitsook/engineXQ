# EngineXQ — Chinese Chess (Xiangqi) Web App

**EngineXQ** is an offline-capable Progressive Web App (PWA) for playing, studying, and analyzing Chinese Chess (Xiangqi) on desktop and mobile browsers. It supports adding as a mobile home-screen app shortcut, ships with a built-in pure JavaScript engine alongside optional browser Pikafish (WASM + NNUE), Fairy-Stockfish (WASM + NNUE), and local native UCI/UCCI engine support, and includes live Multi-PV analysis, post-game blunder review, a custom board editor, and a built-in library of 33,000+ practical games, puzzles, and Ming/Qing classical manuals.

**EngineXQ** 是一款支援離線使用的漸進式網頁應用程式（PWA），專為桌面與行動裝置瀏覽器打造的中國象棋對弈、打譜與分析工具。支援將網頁加入手機主畫面作為應用程式捷徑，內建純 JavaScript 棋力引擎並可搭配瀏覽器端 Pikafish（WASM + NNUE）、Fairy-Stockfish（WASM + NNUE）或本機原生 UCI／UCCI 引擎，同時提供即時多路線局面分析、局後失誤復盤、自訂擺盤，以及內建超過三萬局的實戰棋譜與明清古譜庫。

## Features

- **Play Modes**: Human vs Human (local), Human vs Machine (6 difficulty tiers + Custom, smart 2-ply undo), and Machine vs Machine (dual engine/difficulty selectors, play/pause/step, configurable move delay).
- **Pluggable Engine Architecture**:
  - **Wukong JS** (built-in pure JavaScript Web Worker engine — instant startup, zero binary setup, Multi-PV).
  - **Pikafish (WASM)** (optional browser WebAssembly + NNUE worker with lazy Service Worker caching, IndexedDB weight caching, and COOP/COEP `SharedArrayBuffer` pthreads enabled via the Vite server / PWA service worker; supports an optional single-thread fallback if `pikafish-st.js`/`pikafish-st.wasm` are supplied manually — `node scripts/fetch-pikafish-wasm.mjs` installs the pthread build only).
  - **Fairy-Stockfish (WASM)** (optional browser WebAssembly + Xiangqi NNUE worker with native `Skill Level` `0–20` control, Multi-PV, `SharedArrayBuffer` pthreads, lazy Service Worker caching, and IndexedDB weight caching — installed via `node scripts/fetch-fairy-stockfish-wasm.mjs`).
  - **Optional Local Native Engine Bridge** (`server/`): Run native UCI/UCCI binaries (Pikafish, Fairy-Stockfish, ElephantEye, or custom engines) over WebSocket. See [`docs/native-engines.md`](./docs/native-engines.md).
- **Live Analysis & Post-Game Review**: Evaluation bar, Multi-PV candidate lines (1–5), board PV arrows, 1-tap Hint, and batch post-game blunder review with interactive SVG evaluation graph, accuracy %, and inline move badges (`★`, `?!`, `?`, `??`).
- **Custom Board Setup (Board Editor)**: Piece palette with legal remaining counts, drag-to-move / drag-off-board-to-delete / tap-to-place / erase, presets, FEN import/export, and real-time legality validation.
- **Move Log, Persistence & PGN/FEN**: Branching move tree with variation promotion, Traditional Chinese & ICCS notation toggle, automatic mid-game resume via IndexedDB, Saved Games library, and `.pgn` / FEN import & export.
- **Built-in Xiangqi Library (CCPD + Ming/Qing Classical Manuals)**: Browse, search, and filter **33,131** deduplicated, rule-validated records across **Checkmate Drills**, **Endgames**, **Middlegames**, **Openings (ECCO)**, **Full-Game Tactics**, **Classical Manuals (13 Ming/Qing treatises including *《適情雅趣》*, *《橘中秘》*, *《梅花譜》*, *《百局象棋譜》*, *《竹香齋象戲譜》*, *《心武殘編》*, etc. with full variation trees)**, and **Master & AI Matches** (sharded into lazy-loaded, offline-cached JSON packs). Load any item to **Study / Analyze** (full move & variation tree) or **Play vs AI** (starting position without spoilers, with one-click solution reveal).
- **Themes, Orientation & Trilingual UI**: 4 board themes, 4 piece sets (consistent classic Traditional Chinese characters + Symbolic Icons), adaptive vertical (portrait) & horizontal (landscape) layouts with 180° board flip, Web Audio wood-piece sounds, and Traditional Chinese (`繁體`), Simplified Chinese (`简体`), and English (`EN`) UI switching.
- **PWA / Mobile App Shortcut**: Web App Manifest (`standalone`, `orientation: any`), Workbox service worker offline caching, and install prompt support.

## Difficulty Levels

Each difficulty preset maps to concrete per-engine search limits defined in [`src/engines/difficulty.ts`](./src/engines/difficulty.ts). A search stops as soon as **either** its depth limit **or** max think time is reached.

| Preset | Wukong JS (Depth / Max Time / Randomness) | Pikafish WASM (Depth / Max Time) | Fairy-Stockfish WASM & Native UCI/UCCI (Depth / Max Time / Skill\*) |
| --- | --- | --- | --- |
| **Beginner** | Depth 2 / 200 ms / 160 cp | Depth 2 / 180 ms | Depth 2 / 180 ms / Skill 0 |
| **Casual** | Depth 3 / 350 ms / 65 cp | Depth 5 / 350 ms | Depth 5 / 350 ms / Skill 4 |
| **Intermediate** | Depth 4 / 650 ms / 18 cp | Depth 8 / 650 ms | Depth 8 / 650 ms / Skill 9 |
| **Advanced** | Depth 5 / 1,200 ms / 0 cp | Depth 12 / 1,200 ms | Depth 12 / 1,200 ms / Skill 14 |
| **Master** | Depth 6 / 2,200 ms / 0 cp | Depth 16 / 2,400 ms | Depth 16 / 2,400 ms / Skill 18 |
| **Grandmaster** | Depth 8 / 3,500 ms / 0 cp | Depth 22 / 4,000 ms | Depth 22 / 4,000 ms / Skill 20 |

- **Randomness (`cp`)**: Applies to **Wukong JS** — adds centipawn evaluation noise at lower tiers so the engine makes more human-like mistakes.
- **\*Skill Level (`0–20`)**: Sent to **Fairy-Stockfish (WASM)** and native UCI engines that declare `skillLevel` support. Pikafish 2026 does not expose a `Skill Level` UCI option, so its presets scale strength via depth and time limits.
- **Custom**: Lets you tune parameters directly (independently for Red and Black in Machine vs Machine mode):
  - **Wukong JS**: Depth (`1–10`), Max Think Time (`0.2s–10s`), Randomness (`0–250 cp`).
  - **Pikafish (WASM)**: Depth (`1–30`), Max Think Time (`0.2s–60s`), Node Limit (`Unlimited`, `1k`–`2M`), Threads (`1–8`), Hash (`16–512 MB`, capped for WASM heap safety; defaults to `128 MB` on desktop and `16–32 MB` on mobile/low-memory devices).
  - **Fairy-Stockfish (WASM)**: Depth (`1–30`), Max Think Time (`0.2s–60s`), `Skill Level` (`0–20`), Node Limit (`Unlimited`, `1k`–`2M`), Threads (`1–8`), Hash (`16–512 MB`).
  - **Native UCI / UCCI**: Depth (`1–30`), Max Think Time (`0.2s–60s`), plus `Skill Level`, `Node Limit`, `Threads`, and `Hash` (`16 MB–4 GB`) according to each engine's declared capabilities.

## Scripts

```bash
# Development server (with COOP/COEP headers for WASM pthreads)
npm run dev

# Production build (TypeScript check + Vite bundle + PWA service worker)
npm run build

# Preview production build
npm run preview

# Unit & perft test suite (Vitest)
npm test

# End-to-end tests across desktop landscape & mobile portrait (Playwright)
npm run test:e2e

# Optional local native UCI/UCCI engine WebSocket bridge
npm run server

# Optional: download Pikafish WASM + NNUE assets into public/engines/pikafish/
node scripts/fetch-pikafish-wasm.mjs

# Optional: download Fairy-Stockfish WASM + Xiangqi NNUE assets into public/engines/fairy-stockfish/
node scripts/fetch-fairy-stockfish-wasm.mjs

# Optional: rebuild public/library/ccpd/*.json from a local clone of CCPD
npx tsx scripts/build-ccpd-library.ts /path/to/Chinese-Chess-Practical-Dataset

# Optional: rebuild public/library/classical/*.json from Ming/Qing .xqf manuals
npx tsx scripts/build-classical-library.ts /path/to/古谱篇
```

## Deployment (GitHub Pages Project Site)

EngineXQ includes a ready-to-use workflow at [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml):

1. In your GitHub repository, go to **Settings → Pages → Source** and select **GitHub Actions**.
2. Push to `main` or `master` (or trigger **Deploy EngineXQ to GitHub Pages** manually).
3. The workflow downloads the pinned Pikafish WASM + NNUE and Fairy-Stockfish WASM + Xiangqi NNUE assets at deploy time (keeping them out of Git), builds with `VITE_BASE_PATH="/<repo>/"`, and deploys the PWA with a unified Workbox + COOP/COEP Service Worker (`src/sw.ts`) so WASM binaries are lazily cached on first use and `SharedArrayBuffer` pthreads work directly on `github.io`.

## Documentation

- [Architecture & Design Reference](./docs/design.md)
- [Requirements](./docs/requirements.md)
- [Implementation Plan](./docs/implementation-plan.md)
- [Native Engine Bridge Setup](./docs/native-engines.md)

## License

- EngineXQ source code is licensed under the [MIT License](./LICENSE).
- The bundled Xiangqi game & puzzle library under `public/library/ccpd/` is derived from the [Chinese Chess Practical Dataset (CCPD)](https://github.com/Yvonne761/Chinese-Chess-Practical-Dataset) by Yu-Han Tseng & Bo-Nian Chen (2026) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- The bundled Ming & Qing classical manuals under `public/library/classical/` contain public-domain historical compositions (1570–1877) extracted from MIT-licensed `.xqf` archives in [`zfdang/chinese-chess-fish-android`](https://github.com/zfdang/chinese-chess-fish-android) with modern commentary stripped. See [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md).
- Optional third-party engine artifacts downloaded at build/deploy time (Pikafish WASM and Fairy-Stockfish WASM + Xiangqi NNUE under GPL-3.0, and Pikafish NNUE under Pikafish's non-commercial NNUE-License) remain subject to their own licenses. See [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md).
