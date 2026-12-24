# Third-Party Licenses & Attributions

engineXQ's own source code is licensed under the [MIT License](./LICENSE).
When built or deployed with optional external engine binaries and weights, the following third-party licenses apply to those respective artifacts.

---

## 1. Pikafish (WebAssembly Build) — GPL-3.0

- **Artifacts (downloaded at deploy/build time, not committed to source tree):**
  - `public/engines/pikafish/pikafish.js`
  - `public/engines/pikafish/pikafish.wasm`
- **License:** GNU General Public License v3.0 or later (GPL-3.0-or-later)
  - Full license text: https://www.gnu.org/licenses/gpl-3.0.txt
- **Corresponding Source:**
  - Upstream Pikafish (commit `6a59ee2f7b105bff64d9efc2692591107787e2b1`): https://github.com/official-pikafish/Pikafish
  - WebAssembly build patches & build script (`v0.1.0`): https://github.com/brianhliou/pikafish-wasm
- **Integration Note:** engineXQ communicates with Pikafish strictly via text UCI commands across a Web Worker boundary and does not link Pikafish code into engineXQ's application bundle.

## 2. Pikafish NNUE Evaluation Network (`pikafish.nnue`) — Pikafish NNUE-License

- **Artifact (downloaded at deploy/build time, not committed to source tree):**
  - `public/engines/pikafish/pikafish.nnue` (pinned `Pikafish-2026-09-06` net)
- **License:** Pikafish NNUE-License (`NNUE-License.md`, downloaded alongside the weights)
  - Source: https://github.com/official-pikafish/Networks
  - **Key Terms:**
    1. Only for legal use (any consequences of misuse such as online cheating are borne by the user).
    2. **No commercial use without permission** from the Pikafish team.
- **Exclusion:** `pikafish.nnue` is **not** licensed under the MIT License and may not be used for commercial purposes without permission from the Pikafish authors.

## 3. Fairy-Stockfish (WebAssembly Build & Xiangqi NNUE) — GPL-3.0

- **Artifacts (downloaded at deploy/build time, not committed to source tree):**
  - `public/engines/fairy-stockfish/stockfish.js`
  - `public/engines/fairy-stockfish/stockfish.wasm`
  - `public/engines/fairy-stockfish/stockfish.worker.js`
  - `public/engines/fairy-stockfish/xiangqi-c07e94a5c7cb.nnue`
- **License:** GNU General Public License v3.0 or later (GPL-3.0-or-later)
  - Full license text: https://www.gnu.org/licenses/gpl-3.0.txt
- **Corresponding Source:**
  - Upstream Fairy-Stockfish: https://github.com/fairy-stockfish/Fairy-Stockfish
  - WebAssembly build (`fairy-stockfish-nnue.wasm@1.1.12`): https://github.com/fairy-stockfish/fairy-stockfish.wasm
  - Xiangqi NNUE network (`xiangqi-c07e94a5c7cb.nnue`, trained by the Pikafish developers for Fairy-Stockfish): https://fairy-stockfish.github.io/nnue/
- **Integration Note:** engineXQ communicates with Fairy-Stockfish strictly via text UCI commands across a Web Worker boundary and does not link Fairy-Stockfish code into engineXQ's application bundle.

## 4. Wukong Xiangqi — MIT (Inspiration)

- engineXQ's built-in pure TypeScript JavaScript engine (`src/engines/wukong/`) is inspired by the didactic architecture of Wukong Xiangqi by Maksim Korzh (MIT License, https://github.com/maksimKorzh/wukong-xiangqi).

## 5. Xiangqi Brush Bold (derived from Bakudai / `莫大毛筆字體`) — SIL Open Font License 1.1

- **Artifact (subsetted to 14 Xiangqi piece glyphs):**
  - `src/assets/fonts/xiangqi-brush-bold.woff2` (derived from `tw/Bakudai-Bold.ttf` v1.48 with centered glyph bounding boxes for SVG piece alignment and renamed to `Xiangqi Brush` in compliance with OFL 1.1's Reserved Font Name clause; full copyright notice and OFL 1.1 text retained in the font `name` table)
- **Authors / Upstream:** Max (`max32002`), derived from *Kouzan Brush Font* (`衡山毛筆フォント`) by Japanese calligrapher Aoyagi Kouzan (`青柳衡山`) / Chun yu Yao
- **Source:** https://github.com/max32002/bakudaifont
- **License:** SIL Open Font License, Version 1.1 (https://scripts.sil.org/OFL — permits commercial use, modification/subsetting, and bundling/redistribution under OFL 1.1; Reserved Font Name: `Bakudai`, not used by this modified subset).

## 6. MasaFont Bold (`正風毛筆字體`) — SIL Open Font License 1.1

- **Artifact (subsetted to 5 Xiangqi river calligraphy glyphs: `楚河漢界汉`):**
  - `src/assets/fonts/masafont-river-bold.woff2` (derived from `tw/MasaFont-Bold.ttf` v2.1; full copyright notice and OFL 1.1 text retained in the font `name` table)
- **Authors / Upstream:** Max (`max32002`), derived from *Kouzan Brush Font Gyousho* (`衡山毛筆フォント行書`) by Japanese calligrapher Aoyagi Kouzan (`青柳衡山`) / Chun yu Yao
- **Source:** https://github.com/max32002/masafont
- **License:** SIL Open Font License, Version 1.1 (https://scripts.sil.org/OFL — permits commercial use, modification/subsetting, and bundling/redistribution under OFL 1.1; Reserved Font Name: `KouzanBrushFontGyousyo`, not used by this modified subset).

## 7. Huiwen Mincho (`匯文明朝體`) — CC0 1.0 Universal / Public Domain

- **Artifact (subsetted to 14 Xiangqi piece glyphs):**
  - `src/assets/fonts/huiwen-mincho-xiangqi.woff2` (derived from `匯文明朝體.ttf` v1.00 with centered glyph bounding boxes for SVG piece alignment)
- **Authors / Source:** Original typeface by Terry Wang (`特里王`); punctuation-improved redistribution via https://github.com/bosswnx/huiwenmincho-improved
- **License:** CC0 1.0 Universal / Public Domain (https://creativecommons.org/publicdomain/zero/1.0/ — permits unrestricted commercial use, modification/subsetting, and redistribution).

## 8. Chinese Chess Practical Dataset (CCPD) — CC BY 4.0

- **Artifacts (deduplicated & converted to compact UTF-8 JSON packs):**
  - `public/library/catalog.json`
  - `public/library/ccpd/*.json` (31,417 unique verified checkmate drills, practical endgames, middlegames, opening variations, full-game tactics, and master/computer matches)
- **Authors:** Yu-Han Tseng & Bo-Nian Chen (2026)
- **Source:** https://github.com/Yvonne761/Chinese-Chess-Practical-Dataset
- **License:** Creative Commons Attribution 4.0 International (CC BY 4.0) — https://creativecommons.org/licenses/by/4.0/
- **Changes Made:** Decoded Big5 PGN files to UTF-8, validated moves against Xiangqi rules via `scripts/build-ccpd-library.ts`, removed exact and move-level duplicates (merging metadata), and sharded into lazy-loaded compact ICCS JSON packs by category and ECCO classification.

## 9. Ming & Qing Classical Xiangqi Manuals (`public/library/classical/`) — Public Domain / MIT Source Archive

- **Artifacts (deduplicated & converted to compact UTF-8 JSON packs with variation trees):**
  - `public/library/classical/*.json` (1,714 unique validated positions & games across 13 Ming/Qing treatises: *《適情雅趣》*, *《橘中秘》*, *《梅花譜》*, *《反梅花譜》*, *《百局象棋譜》*, *《竹香齋象戲譜》*, *《心武殘編》*, *《自出洞來無敵手》*, *《金鵬十八變》*, *《梅花泉》*, *《淵深海闊》*, *《象局匯存》*, *《爛柯神機》*)
- **Historical Works:** Ming & Qing Dynasty treatises (1570–1877) — **Public Domain**
- **XQF Archive Source:** `zfdang/chinese-chess-fish-android` (https://github.com/zfdang/chinese-chess-fish-android), MIT License (`Copyright (c) 2024 Zhengfa Dang`)
- **Changes Made:** Parsed via engineXQ's clean-room MIT TypeScript XQF parser (`scripts/lib/xqfParser.ts`), stripped all modern commentary/annotations, excluded 20th-century/modern books, validated all starting FENs and variation branches against Xiangqi rules via `scripts/build-classical-library.ts`, and exported as compact ICCS JSON packs.

## 10. Core Open-Source Libraries

- **React / React DOM** — MIT
- **Zustand** — MIT
- **i18next / react-i18next** — MIT
- **Tailwind CSS** — MIT
- **Lucide Icons** — ISC
- **idb** — ISC
- **Workbox / vite-plugin-pwa** — MIT
- **ws** — MIT
- **gifenc** (`1.0.3`, https://github.com/mattdesl/gifenc) — MIT
