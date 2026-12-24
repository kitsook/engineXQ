# engineXQ — Chinese Chess (Xiangqi) Web App Implementation Plan

## 1. Overview & Confirmed Scope

engineXQ is a cross-platform, offline-capable Progressive Web App (PWA) for playing and analyzing Chinese Chess (Xiangqi), fulfilling all requirements in [`requirements.md`](./requirements.md).

### Confirmed Decisions
| Area | Decision |
| --- | --- |
| **Architecture** | **Hybrid**: Built-in browser engines (JS/WASM in Web Workers) for zero-setup offline play, plus an **optional local companion server** (`server/`) to run native UCI/UCCI engine binaries over WebSocket. |
| **Frontend Stack** | React 19 + TypeScript + Vite + Tailwind CSS |
| **Game Modes** | Human vs Human (local pass-and-play), Human vs Machine, Machine vs Machine |
| **Analysis Suite** | Live evaluation bar, best-move & Multi-PV board arrows, move-tree scrubbing/branching, Multi-PV candidate lines, and post-game blunder/accuracy review |
| **Localization & Formats** | Trilingual UI chrome (**Traditional Chinese `zh-TW`**, **Simplified Chinese `zh-CN`**, and **English `en`**); pieces always use classic Traditional Chinese characters (`帥仕相傌俥炮兵` / `將士象馬車砲卒`) across all UI languages; **Traditional / ICCS** move notation toggle; PGN & FEN import/export |
| **Orientation & Layout** | Adaptive vertical (portrait) and horizontal (landscape) layouts, plus 180° Red/Black board flip |
| **Persistence & PWA** | Installable mobile home-screen shortcut (PWA), automatic mid-game resume via IndexedDB, saved games library, undo/redo |

---

## 2. System Architecture

```mermaid
flowchart TB
    subgraph Browser["Browser / Mobile PWA (Offline-Capable)"]
        UI["React UI (Portrait & Landscape Layouts, SVG Board, Themes, i18n)"]
        Store["State & Game Controller (Zustand + Move Tree)"]
        Core["Xiangqi Rules & Notation Core (Pure TS: Moves, FEN, PGN, Chinese/ICCS)"]
        Analysis["Analysis & Blunder Review Orchestrator"]
        Storage["Persistence Layer (IndexedDB: Active Game, Saved Games, NNUE Cache)"]

        subgraph Engines["Pluggable Engine Registry (XiangqiEngine Interface)"]
            Wukong["WukongJS Worker Adapter (Pure JS, Instant Fallback)"]
            Pikafish["Pikafish WASM Worker Adapter (NNUE, Multi/Single-Thread)"]
            RemoteAdapter["WebSocket UCI/UCCI Adapter (Pluggable Remote/Local)"]
        end

        UI <--> Store
        Store <--> Core
        Store <--> Storage
        Store <--> Analysis
        Store --> Engines
        Analysis --> Engines
    end

    subgraph OptionalServer["Optional Local Native Engine Bridge (Node.js + ws)"]
        WSServer["WebSocket JSON-RPC / UCI-UCCI Router"]
        ProcessMgr["Engine Process Manager (engines.json)"]
        NativeBin["Native Binaries (Pikafish, Fairy-Stockfish, EleEye, Custom)"]

        WSServer <--> ProcessMgr
        ProcessMgr <--> NativeBin
    end

    RemoteAdapter <-->|"ws://localhost:9090 (Optional)"| WSServer
```

---

## 3. Technology Stack

### Frontend (`web/` or repo root)
- **Framework**: React + TypeScript + Vite
- **Styling**: Tailwind CSS + CSS Custom Properties for instant board/piece theming
- **State Management**: Zustand (lightweight, predictable, easy subscription for auto-persistence)
- **Persistence**: IndexedDB via `idb` (active session snapshot, saved PGN library, custom settings, cached NNUE weights)
- **PWA**: `vite-plugin-pwa` (Workbox service worker, precaching app shell + Wukong + WASM assets, Web App Manifest, iOS meta tags)
- **Internationalization**: `i18next` + `react-i18next` (`en`, `zh-CN`, `zh-TW`)
- **Board Rendering**: Responsive SVG board + SVG/styled pieces with overlay layer for legal-move indicators, last-move highlights, check glow, and Multi-PV evaluation arrows
- **Charts (Post-Game Review)**: Lightweight custom SVG evaluation graph (zero heavy chart library bloat)

### Optional Local Native Engine Bridge (`server/`)
- **Runtime**: Node.js (TypeScript via `tsx` / compiled ESM)
- **Transport**: `ws` (WebSocket server on `localhost`)
- **Capabilities**: Spawns local UCI/UCCI executables listed in `engines.json`, translates UCCI/UCI commands, streams `info` / `bestmove` lines over WebSocket, enforces process timeouts & clean shutdown

### Testing & Quality
- **Unit & Rules Tests**: Vitest (including Xiangqi `perft` test suite against known node counts)
- **E2E & Visual/Layout Tests**: Playwright (desktop landscape + mobile portrait viewports)
- **Linting & Formatting**: ESLint + Prettier + TypeScript strict mode

---

## 4. Proposed Repository Structure

```text
engineXQ/
├── docs/
│   ├── requirements.md
│   └── implementation-plan.md
├── public/
│   ├── icons/                      # PWA icons (192, 512, maskable, apple-touch-icon)
│   ├── engines/
│   │   └── pikafish/               # Prebuilt pikafish.wasm, worker glue, .nnue weights
│   └── sounds/                     # Move, capture, check, game-over audio clips
├── src/
│   ├── core/
│   │   ├── xiangqi/
│   │   │   ├── types.ts            # Board, Piece, Side, Move, GameResult
│   │   │   ├── board.ts            # 9x10 board state, make/unmake move, Zobrist hashing
│   │   │   ├── movegen.ts          # Pseudo-legal & legal move generation + flying general
│   │   │   ├── rules.ts            # Check, checkmate, stalemate, 60-move, repetition checks
│   │   │   ├── fen.ts              # Xiangqi FEN parse, serialize, setup validation
│   │   │   ├── notation.ts         # ICCS/UCCI <-> Chinese notation (Trad & Simp)
│   │   │   ├── pgn.ts              # Xiangqi PGN parser & exporter (headers, tree, comments)
│   │   │   └── moveTree.ts         # Branching move-tree data structure for review & variations
│   │   └── i18n/
│   │       ├── index.ts
│   │       └── locales/            # en.json, zh-CN.json, zh-TW.json
│   ├── engines/
│   │   ├── types.ts                # Unified XiangqiEngine interface, EngineInfo, DifficultyPreset
│   │   ├── registry.ts             # Pluggable engine registry & discovery
│   │   ├── difficulty.ts           # Maps difficulty tiers to UCI/UCCI/Wukong options
│   │   ├── protocol.ts             # UCI & UCCI command formatting and info line parser
│   │   ├── adapters/
│   │   │   ├── wukongAdapter.ts    # Browser JS Web Worker adapter
│   │   │   ├── pikafishAdapter.ts  # Browser WASM Web Worker adapter (COOP/fallback)
│   │   │   └── wsEngineAdapter.ts  # WebSocket adapter for optional local/remote bridge
│   │   └── workers/
│   │       ├── wukong.worker.ts
│   │       └── pikafish.worker.ts
│   ├── analysis/
│   │   ├── liveAnalyzer.ts         # Continuous analysis, eval smoothing, Multi-PV state
│   │   └── gameReviewer.ts         # Batch post-game review, ΔWP & blunder classification
│   ├── storage/
│   │   ├── db.ts                   # IndexedDB schema (session, games, settings, weights)
│   │   └── sessionPersistence.ts   # Auto-save & resume active game
│   ├── store/
│   │   ├── gameStore.ts            # Active game, mode, clocks/delays, undo, move tree
│   │   ├── analysisStore.ts        # Eval score, Multi-PV lines, review results
│   │   ├── engineStore.ts          # Configured engines, active workers, WS server connection
│   │   └── uiStore.ts              # Theme, piece set, board flip, notation mode, language
│   ├── themes/
│   │   ├── boardThemes.ts          # Classic Wood, Ink & Paper, Dark Jade, Minimalist
│   │   └── pieceThemes.ts          # Traditional Carved, Simplified Flat, Ink Seal, Symbolic
│   ├── components/
│   │   ├── board/
│   │   │   ├── XiangqiBoard.tsx    # Responsive 9x10 SVG board, river, palaces, coords
│   │   │   ├── Piece.tsx           # Themed piece renderer (tap & pointer drag)
│   │   │   ├── BoardOverlays.tsx   # Legal moves, last move, check glow, PV arrows
│   │   │   └── EvalBar.tsx         # Adaptive vertical/horizontal advantage bar
│   │   ├── editor/
│   │   │   └── BoardEditor.tsx     # Custom board setup, piece palette, FEN & validation
│   │   ├── panels/
│   │   │   ├── MoveLogPanel.tsx    # Paired moves, variations, Chinese/ICCS toggle, PGN export
│   │   │   ├── AnalysisPanel.tsx   # Multi-PV lines, depth/NPS, hint/ponder toggle
│   │   │   ├── ReviewPanel.tsx     # Eval graph, accuracy summary, blunder navigation
│   │   │   ├── GameControls.tsx    # Mode selector, engine/difficulty pickers, MvM controls
│   │   │   └── SavedGamesModal.tsx # Browse/load/delete/import/export saved games
│   │   ├── settings/
│   │   │   ├── ThemePicker.tsx
│   │   │   └── EngineSettingsModal.tsx # Configure WASM threads/hash & local WS bridge URL
│   │   └── layout/
│   │       └── AppShell.tsx        # Adaptive portrait/landscape shell + orientation hooks
│   ├── App.tsx
│   └── main.tsx
├── server/                         # Optional local native engine bridge
│   ├── package.json
│   ├── engines.example.json        # Example config pointing to local native binaries
│   └── src/
│       ├── index.ts                # WebSocket server entrypoint
│       ├── engineProcess.ts        # Child process stdio wrapper (UCI + UCCI support)
│       └── protocol.ts             # Shared WS message schema
├── tests/
│   ├── unit/                       # Perft, rules, FEN, Chinese notation, PGN, moveTree
│   └── e2e/                        # Playwright flows (desktop landscape + mobile portrait)
├── package.json
├── vite.config.ts
└── tsconfig.json
```

---

## 5. Detailed Module Design

### 5.1 Xiangqi Rules & Notation Engine (`src/core/xiangqi/`)
Implemented in pure, framework-agnostic TypeScript so it can run on the main thread, inside Web Workers, and in unit tests:
- **Board Representation**: 9 files (`a`–`i`) × 10 ranks (`0`–`9`), 90-square array + piece-count tracking + 64-bit Zobrist hash (using `BigInt`) for fast repetition detection.
- **Exact Move Generation**:
  - General (`K`/`k`): 1 step orthogonal within 3×3 palace + **Flying General** check (generals cannot face each other on an open file).
  - Advisor (`A`/`a`): 1 step diagonal within 3×3 palace.
  - Elephant (`B`/`b`): 2 steps diagonal, blocked by "elephant eye" midpoint, cannot cross the river.
  - Horse (`N`/`n`): 1 orthogonal + 1 diagonal, blocked by "horse leg" adjacent square.
  - Chariot (`R`/`r`): Orthogonal sliding.
  - Cannon (`C`/`c`): Orthogonal sliding for non-captures; jumps exactly 1 screen piece to capture.
  - Soldier (`P`/`p`): 1 step forward before river; forward or sideways after crossing river.
- **Game Termination Rules**:
  - **Checkmate** and **Stalemate**: In Xiangqi, a player with zero legal moves **loses** (even if not currently in check).
  - **60-Move (120-Ply) Rule**: Draw after 120 half-moves without a capture.
  - **Insufficient Material**: Automatic draw when neither side retains any attacking pieces (e.g., only Kings, Advisors, Elephants).
  - **Repetition / Perpetual Check**: Track Zobrist hashes along the move history. Flag 3-fold repetition; detect simple perpetual check (continuous checks by the same side in a cycle → illegal/forfeit warning per Xiangqi convention).
- **FEN Support**: Standard Xiangqi FEN (`rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1`) supporting both `w`/`r` (Red) and `b` (Black) turn indicators.
- **Move Notation**:
  - **ICCS/UCCI**: 4-character coordinates (`h2e2`).
  - **Chinese Notation** (Traditional & Simplified): e.g., `炮二平五` / `馬八進七` (Red uses Chinese numerals `一`–`九` right-to-left; Black uses Arabic numerals `1`–`9` right-to-left from Black's view), including stacked-piece disambiguation (`前`/`後` for 2 pieces on a file, `前`/`中`/`後` or ordinal prefixes for 3–5 pawns on a file).
- **PGN Import/Export**: Standard Xiangqi PGN headers (`Event`, `Date`, `Red`, `Black`, `Result`, `FEN`, `Format`), supports parsing both ICCS and Chinese notation move text, comments, and variations.

### 5.2 Pluggable Engine Architecture (`src/engines/` & `server/`)

#### Unified Engine Contract
Every engine (browser JS, browser WASM, or local/remote native binary) implements a single TypeScript interface:
```ts
export interface XiangqiEngine {
  readonly id: string;
  readonly name: string;
  readonly transport: 'worker-js' | 'worker-wasm' | 'websocket';
  readonly capabilities: {
    multiPV: boolean;
    skillLevel: boolean;
    eloLimit: boolean;
    threads: boolean;
    hash: boolean;
  };

  init(): Promise<void>;
  setOptions(options: EngineOptions): Promise<void>;
  newGame(): Promise<void>;
  search(request: SearchRequest, onInfo: (info: EngineInfo) => void): Promise<SearchResult>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
}
```

#### Built-in & Pluggable Engines
1. **WukongJS (Default Lightweight Browser Engine)**
   - Runs in a dedicated Web Worker (`wukong.worker.ts`).
   - Zero WASM requirements, works in every browser (including older iOS Safari and environments without `SharedArrayBuffer`), near-instant startup (<100ms).
   - Serves both as a selectable engine and as a guaranteed fallback if WASM fails to load.
2. **Pikafish WASM (Default Strong Browser Engine)**
   - Runs in a Web Worker (`pikafish.worker.ts`) using Emscripten-compiled Pikafish + NNUE network file.
   - **Cross-Origin Isolation handling**: Detects `window.crossOriginIsolated` (`COOP`/`COEP` headers). Uses multi-threaded WASM (`pthread`) when available, and seamlessly falls back to single-threaded WASM when hosted on static hosts without custom headers.
   - **NNUE Weight Caching**: Downloads `.nnue` network once with progress indicator and persists it in IndexedDB / Cache API for instant offline reuse.
   - **License Compliance**: Pikafish is GPLv3. Include proper license attribution, NOTICE/LICENSE files, and build/source link documentation.
3. **Optional Local Native Engine Bridge (`server/`)**
   - Standalone lightweight Node.js WebSocket server (`npm run server`) with a declarative `engines.json` registry:
     ```json
     {
       "engines": [
         { "id": "native-pikafish", "name": "Pikafish (Native)", "protocol": "uci", "path": "/path/to/pikafish", "options": { "Threads": 4, "Hash": 256 } },
         { "id": "native-eleeye", "name": "ElephantEye", "protocol": "ucci", "path": "/path/to/eleeye" }
       ]
     }
     ```
   - Protocol normalizer handles both **UCI** (Pikafish, Fairy-Stockfish) and **UCCI** (ElephantEye, Cyclone, etc.) (`ucci`/`ucciok`, `isready`/`readyok`, `position fen ... moves ...`, `go depth/time`, `bestmove`, `info`).
   - In the web app's **Engine Settings**, users can connect to `ws://localhost:9090` (or a custom LAN/remote endpoint); discovered native engines automatically appear in the same engine dropdown alongside built-in browser engines.
4. **Adding Future Engines**:
   - Browser engine: add an adapter implementing `XiangqiEngine` and register it in `src/engines/registry.ts`.
   - Native engine: add one entry to `server/engines.json` — zero frontend code changes needed.

#### Difficulty Levels
Provide 6 intuitive presets plus **Custom** mode, normalized across engines:

| Preset | Label (EN / 繁體 / 简体) | Pikafish Mapping | Wukong Mapping |
| --- | --- | --- | --- |
| `beginner` | Beginner / 入門 / 入门 | Skill 0, Depth 2, Movetime 150ms + top-3 noise | Depth 1–2 + top-3 softmax noise |
| `casual` | Casual / 業餘 / 业余 | Skill 4, Depth 5, Movetime 300ms | Depth 3, Movetime 300ms |
| `intermediate` | Intermediate / 進階 / 进阶 | Skill 9, Depth 8, Movetime 600ms | Depth 4, Movetime 600ms |
| `advanced` | Advanced / 高手 / 高手 | Skill 14, Depth 12, Movetime 1200ms | Depth 5, Movetime 1200ms |
| `master` | Master / 大師 / 大师 | Skill 18, Depth 16, Movetime 2500ms | Depth 6, Movetime 2500ms |
| `max` | Grandmaster / 特級大師 / 特级大师 | Skill 20 (Full Strength), Movetime 4000ms | Max Depth, Movetime 4000ms |
| `custom` | Custom / 自訂 / 自定义 | User-defined Depth / Movetime / Threads / Hash / Skill | User-defined Depth / Movetime |

### 5.3 Game Modes, Move Tree, Undo & Mid-Game Resume
- **Move Tree (`MoveNode`)**: Each node stores `id`, `parentId`, `move`, `fenAfter`, `chineseNotation`, `iccsNotation`, `children[]`, optional `comment`, and optional `evaluation`.
  - Clicking any past move jumps the board to that position without losing subsequent moves.
  - Playing a move from an earlier position lets the user either **create a variation branch** (default in Analysis) or **play from here** (truncating or branching cleanly).
- **Undo Behavior**:
  - **Human vs Human**: Undo reverts 1 ply.
  - **Human vs Machine**: If the engine is thinking, `engine.stop()` is called and the human's last move is undone (1 ply). If it's the human's turn, undo reverts 2 plies (engine reply + human move) so it returns cleanly to the human's decision point.
  - **Machine vs Machine**: Pause auto-play before stepping back/undoing; supports Play, Pause, Step Forward 1 move, Reset, and adjustable Move Delay (e.g., 200ms–3000ms) + separate Engine A (Red) / Engine B (Black) & difficulty selectors.
- **Mid-Game Resume**:
  - Debounced auto-save to IndexedDB (`activeSession` store) on every move, setup change, or mode switch.
  - On app load, restores the exact move tree, current cursor position, game mode, board orientation, and engine settings automatically, showing a subtle non-intrusive toast ("Resumed previous game") with a quick "New Game" action.

### 5.4 Analysis Mode & Post-Game Blunder Review
- **Live Analysis**:
  - Runs the selected analysis engine (default: Pikafish WASM or connected native engine) on the current board position whenever analysis is enabled.
  - Displays:
    - **Evaluation Bar**: Smoothly animated bar showing Red vs Black advantage using a Xiangqi-tuned win-probability sigmoid (`WP = 1 / (1 + exp(-cp / 400))`) and Mate-in-N badges (`M3` / `-M2`).
    - **Board Arrows**: Best move arrow (primary color, thicker) + optional secondary Multi-PV arrows (translucent, labeled `1`, `2`, `3`).
    - **Multi-PV Panel**: Configurable 1–5 lines showing score, depth, NPS, and formatted continuation moves (click a line to step/preview).
- **Post-Game Blunder Review**:
  - One-click **"Analyze Game"** button runs a cancellable background pass across all main-line plies at user-selectable speed (Fast ~300ms/ply, Standard ~800ms/ply, Deep ~2000ms/ply) with a progress bar.
  - Evaluates win-probability loss (`ΔWP`) relative to the engine's best move at each ply:
    - **Best / Great** (`ΔWP ≤ 1%` or matches engine #1)
    - **Good** (`1% < ΔWP ≤ 4%`)
    - **Inaccuracy** (`4% < ΔWP ≤ 10%`, `?!`)
    - **Mistake** (`10% < ΔWP ≤ 20%`, `?`)
    - **Blunder** (`ΔWP > 20%`, `??`)
  - Renders an interactive **Evaluation Graph** across the full game, per-side **Accuracy %** and error counts, inline move-log badges, and a "Show Best Move" comparison arrow on any flagged mistake/blunder.

### 5.5 Custom Board Setup (Board Editor)
- Interactive mode to edit any position before starting a game or analysis:
  - **Piece Palette**: Red and Black pieces with remaining legal counts (e.g., max 1 General, 2 Advisors, 2 Elephants, 2 Horses, 2 Chariots, 2 Cannons, 5 Soldiers) plus Erase tool.
  - **Interaction**: Tap piece in palette then tap board intersection, or drag pieces directly on the board; drag off-board to delete.
  - **Quick Actions**: Standard Position, Clear Board (keep both Generals), Mirror/Flip, Side to Move toggle (Red/Black), Import/Copy FEN.
  - **Live Validation**: Inline checklist flagging invalid placements (missing General, Advisor/General outside palace, Elephant across river, Soldier on illegal home rank, Generals facing each other, or non-moving side already in check) — prevents starting Play with an illegal position while showing clear localized error hints (`zh-TW`, `zh-CN`, `en`).

### 5.6 Themes, Responsive Orientation & Trilingual UI
- **UI Languages (`zh-TW`, `zh-CN`, `en`) — UI Chrome Only**:
  - Dedicated locale bundles (`src/core/i18n/locales/zh-TW.json`, `zh-CN.json`, `en.json`) with complete coverage of all menus, controls, difficulty labels, analysis/review terminology, board editor validation messages, and status banners.
  - Instant header switcher (`繁體` / `简体` / `EN`), persisted in user preferences and synced to `<html lang="...">`.
  - Switching UI language translates interface text only — board river calligraphy (`楚河 漢界`), piece characters (classic Traditional Chinese `帥仕相傌俥炮兵` / `將士象馬車砲卒`), and the **Traditional / ICCS** move notation toggle stay consistent across all UI languages (while PGN import still accepts Simplified Chinese files for compatibility).
- **Themes**:
  - **Board Themes**:
    1. *Classic Wood* (warm bamboo/rosewood grain, crisp dark lines, traditional `楚河 漢界` calligraphy)
    2. *Ink & Paper* (minimal Xuan parchment, sumi-ink grid)
    3. *Dark Jade* (dark slate/jade palette optimized for night play & OLED screens)
    4. *Tournament Flat* (high-contrast clean daylight theme)
  - **Piece Themes**:
    1. *Traditional Carved* (classic wooden discs with subtle 3D shadow and Traditional Chinese characters: `帥/將 仕/士 相/象 傌/馬 俥/車 炮/砲 兵/卒`)
    2. *Modern Flat* (clean flat high-contrast discs using the same classic Traditional Chinese characters)
    3. *Ink Seal* (traditional seal-style red/black calligraphy)
    4. *Symbolic / International* (pictographic icons for players learning Chinese Chess)
- **Adaptive Vertical & Horizontal Orientation**:
  - Uses viewport aspect ratio + `ResizeObserver` to scale the 9:10 board cleanly without page scrolling:
    - **Vertical (Portrait)**: Top compact bar (Mode/Menu + Opponent badge) → Horizontal slim Eval Bar (when analysis active) → Full-width Board → Bottom Player badge + Quick Action Bar (Undo, Hint, Flip, New Game) → Tabbed bottom panel/drawer (Move Log | Analysis / Multi-PV | Review).
    - **Horizontal (Landscape)**: Left/Center area contains Vertical Eval Bar + Height-fitted Board (framed by top/bottom player strips); Right-hand split panel displays Controls, Multi-PV Analysis, and Move Log simultaneously without needing tabs.
  - **Board Flip**: 1-tap toggle flips Red/Black between bottom and top, updating coordinate labels and move arrows accurately.
- **Mobile Touch UX**:
  - Both **tap-to-select + tap-destination** and **pointer drag-and-drop** (with touch offset so finger doesn't obscure the piece).
  - Safe-area inset support (`env(safe-area-inset-*)`) for notched phones when launched from home screen shortcut.

### 5.7 PWA & Offline Capabilities
- `manifest.webmanifest`: `display: "standalone"`, `orientation: "any"` (allows seamless vertical & horizontal rotation on mobile/tablet), theme color synced to active theme, standard + maskable app icons.
- iOS Safari support: `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-touch-icon`.
- Service Worker (`vite-plugin-pwa`): Precaches app shell, CSS, locales, sounds, and WukongJS; runtime-caches Pikafish WASM and `.nnue` weights so full offline play works after first load.

---

## 6. Phased Implementation Roadmap

### Phase 1: Project Scaffolding & Xiangqi Core Engine
- Initialize Vite + React + TypeScript + Tailwind CSS + Vitest + ESLint/Prettier workspace.
- Implement `src/core/xiangqi/` (`board.ts`, `movegen.ts`, `rules.ts`, `fen.ts`, `notation.ts`, `pgn.ts`, `moveTree.ts`).
- Write comprehensive unit tests including Xiangqi `perft` verification, flying general, checkmate vs stalemate-loss, Chinese notation disambiguation, and PGN round-trip tests.
- **Exit Criteria**: 100% passing rules/perft/notation test suite with zero UI dependencies.

### Phase 2: Board UI, Themes, Responsive Layouts & Human vs Human
- Build responsive `XiangqiBoard`, `Piece`, and `BoardOverlays` (SVG grid, river, palace diagonals, star points, tap & drag movement, legal-move dots, last-move highlight, check indicator, sound effects).
- Implement board & piece themes (`Classic Wood`, `Ink & Paper`, `Dark Jade`, `Tournament Flat`; `Traditional Carved`, `Simplified Modern`, `Ink Seal`, `Symbolic`).
- Build `AppShell` with adaptive Vertical (Portrait) and Horizontal (Landscape) layouts + 180° Board Flip.
- Wire up `gameStore`, Move Log panel (Traditional Chinese & ICCS toggle, move scrubbing, variations), Undo/Redo, and trilingual UI i18n (`zh-TW`, `zh-CN`, `en`) with instant language switching.
- **Exit Criteria**: Playable, responsive Human vs Human game in portrait & landscape with themes, undo, move navigation, and full Traditional Chinese / Simplified Chinese / English UI.

### Phase 3: Persistence, Mid-Game Resume, Save/Load & Board Editor
- Implement IndexedDB layer (`src/storage/`) for auto-saving active sessions and resuming mid-game on startup.
- Build Saved Games Library modal (save current game, load, delete, import/export PGN & FEN files/clipboard).
- Build `BoardEditor` (piece palette with count limits, drag/tap placement, presets, FEN import/export, live legality validation, "Play from position" / "Analyze position").
- **Exit Criteria**: Refreshing mid-game resumes exact state; users can set up arbitrary valid custom positions and save/load PGN games.

### Phase 4: Pluggable Engine Layer, Built-in Engines & Game Modes
- Implement `XiangqiEngine` interface, `EngineRegistry`, UCI/UCCI protocol parser, and difficulty preset mapper.
- Integrate **WukongJS** in a Web Worker (`wukongAdapter.ts`).
- Integrate **Pikafish WASM** in a Web Worker (`pikafishAdapter.ts`) with COOP/COEP multi-thread detection, single-thread fallback, and IndexedDB/Cache NNUE weight caching.
- Enable **Human vs Machine** (side selection, engine & difficulty pickers, smart 2-ply undo, cancel in-flight search) and **Machine vs Machine** (dual engine/difficulty selectors, play/pause/step/speed controls).
- **Exit Criteria**: Smooth Human vs Machine and Machine vs Machine play with both Wukong and Pikafish across all difficulty tiers.

### Phase 5: Live Analysis, Multi-PV & Post-Game Blunder Review
- Implement `liveAnalyzer.ts`, `EvalBar`, Multi-PV candidate lines panel, board PV arrows, and in-game Hint button.
- Implement `gameReviewer.ts` for batch game review (configurable depth/speed, cancellable progress, `ΔWP` blunder/mistake/inaccuracy classification, SVG evaluation graph, accuracy summary, and "show best move" overlay).
- **Exit Criteria**: Full interactive analysis with live Multi-PV arrows and complete post-game blunder review workflow.

### Phase 6: Optional Local Native Engine Bridge (`server/`)
- Create `server/` Node.js TypeScript WebSocket bridge with `engines.example.json` and UCI + UCCI protocol support.
- Implement `wsEngineAdapter.ts` and `EngineSettingsModal` UI (enter server URL, test connection, auto-discover native engines, configure threads/hash).
- Document setup instructions in `docs/native-engines.md` (how to plug in native Pikafish, Fairy-Stockfish, ElephantEye, or any custom UCI/UCCI engine).
- **Exit Criteria**: Web app seamlessly discovers and plays/analyzes against native engines via local WebSocket bridge while remaining fully functional offline without it.

### Phase 7: PWA Packaging, Mobile Polish & End-to-End Verification
- Configure `vite-plugin-pwa`, Web App Manifest, icons (standard, maskable, Apple touch), offline caching of app + engine assets, and install prompt helper.
- Run Playwright E2E tests across mobile portrait (390×844), tablet, and desktop landscape (1440×900) viewports.
- Audit offline functionality, mobile touch ergonomics, memory usage with WASM worker lifecycle, and Lighthouse PWA scores.
- **Exit Criteria**: Installable on iOS/Android/Desktop home screen, works completely offline, passes all unit & E2E tests.

---

## 7. Testing & Verification Strategy

| Layer | Coverage |
| --- | --- |
| **Xiangqi Perft & Rules** | Standard start position perft depths 1–4, tricky tactical FENs (flying general pins, blocked horse/elephant, cannon double-jump, stalemate = loss, 60-move rule, repetition). |
| **Notation & PGN** | Bidirectional ICCS ↔ Chinese notation tests including front/mid/back stacked pieces (`前`/`後`/`中`), Simplified & Traditional variants, PGN with variations & custom FEN headers. |
| **Engine Adapters** | Mock worker protocol tests for UCI & UCCI parsing (`score cp`, `score mate`, `multipv`, `bestmove`), search cancellation (`stop`), and difficulty option mapping. |
| **Persistence** | Simulated reload tests verifying mid-game resume, move tree integrity, and PGN import/export. |
| **E2E (Playwright)** | Full flows: HvH, HvM, MvM, custom board editor validation, theme/language toggle, board flip, undo, analysis arrows, blunder review, portrait & landscape responsive layout assertions. |

---

## 8. Key Risks & Mitigations

1. **Pikafish WASM Size & Cross-Origin Isolation (`SharedArrayBuffer`)**
   - *Risk*: Multi-threaded WASM requires `COOP`/`COEP` HTTP headers (not supported on all static hosts) and NNUE weights can be 10–30 MB.
   - *Mitigation*: Ship both single-threaded and multi-threaded WASM builds with automatic runtime detection; cache the NNUE file in IndexedDB/Cache API with a download progress indicator; keep WukongJS immediately available as an instant zero-wait engine.
2. **Mobile Memory & Thermal Limits**
   - *Risk*: Large WASM hash tables or running two Pikafish instances simultaneously in Machine vs Machine can crash mobile Safari tabs.
   - *Mitigation*: Cap default WASM Hash (e.g., 16–32 MB on mobile), reuse a single engine instance sequentially in MvM when both sides select the same WASM engine, and explicitly terminate/dispose idle workers.
3. **Perpetual Check / Perpetual Chase Rule Complexity**
   - *Risk*: Full official Chinese Xiangqi Federation repetition arbitration (distinguishing perpetual chase of protected vs unprotected pieces) is notoriously complex.
   - *Mitigation*: Implement accurate 3-fold repetition tracking + perpetual-check detection in v1, clearly surface repetition state to the player, and design the repetition analyzer as an isolated module (`rules.ts`) that can be expanded later.
4. **Open-Source Licensing**
   - *Risk*: Pikafish is licensed under **GPLv3**; WukongJS is permissively licensed.
   - *Mitigation*: Maintain clear third-party notices, ship Pikafish WASM as an isolated worker artifact with full GPLv3 license text and source-build instructions, and keep engine interfaces cleanly decoupled.
