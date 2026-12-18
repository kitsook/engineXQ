# Third-Party Licenses & Attributions

EngineXQ's own source code is licensed under the [MIT License](./LICENSE).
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
- **Integration Note:** EngineXQ communicates with Pikafish strictly via text UCI commands across a Web Worker boundary and does not link Pikafish code into EngineXQ's application bundle.

## 2. Pikafish NNUE Evaluation Network (`pikafish.nnue`) — Pikafish NNUE-License

- **Artifact (downloaded at deploy/build time, not committed to source tree):**
  - `public/engines/pikafish/pikafish.nnue` (pinned `Pikafish-2026-09-06` net)
- **License:** Pikafish NNUE-License (`NNUE-License.md`, downloaded alongside the weights)
  - Source: https://github.com/official-pikafish/Networks
  - **Key Terms:**
    1. Only for legal use (any consequences of misuse such as online cheating are borne by the user).
    2. **No commercial use without permission** from the Pikafish team.
- **Exclusion:** `pikafish.nnue` is **not** licensed under the MIT License and may not be used for commercial purposes without permission from the Pikafish authors.

## 3. Wukong Xiangqi — MIT (Inspiration)

- EngineXQ's built-in pure TypeScript JavaScript engine (`src/engines/wukong/`) is inspired by the didactic architecture of Wukong Xiangqi by Maksim Korzh (MIT License, https://github.com/maksimKorzh/wukong-xiangqi).

## 4. CNS11643 Shuowen Jiezi Small Seal Font (`全字庫說文解字`) — Open Government Data License v1.0

- **Artifact (subsetted to 12 Xiangqi piece glyphs):**
  - `src/assets/fonts/shuowen-small-seal.woff2` (derived from `ebas927.ttf` with normalized horizontal metrics for SVG centering)
- **Provider:** CNS11643 Chinese Standard Interchange Code Full Repertoire (Ministry of Digital Affairs / National Development Council, Taiwan)
- **Source:** https://www.cns11643.gov.tw/downloadList.jsp?ID=2&ID2=20
- **License:** Taiwan Open Government Data License, version 1.0 (https://data.gov.tw/license — compatible with CC-BY 4.0; permits commercial use, modification/subsetting, and redistribution with attribution).

## 5. Chinese Chess Practical Dataset (CCPD) — CC BY 4.0

- **Artifacts (deduplicated & converted to compact UTF-8 JSON packs):**
  - `public/library/catalog.json`
  - `public/library/ccpd/*.json` (31,417 unique verified checkmate drills, practical endgames, middlegames, opening variations, full-game tactics, and master/computer matches)
- **Authors:** Yu-Han Tseng & Bo-Nian Chen (2026)
- **Source:** https://github.com/Yvonne761/Chinese-Chess-Practical-Dataset
- **License:** Creative Commons Attribution 4.0 International (CC BY 4.0) — https://creativecommons.org/licenses/by/4.0/
- **Changes Made:** Decoded Big5 PGN files to UTF-8, validated moves against Xiangqi rules via `scripts/build-ccpd-library.ts`, removed exact and move-level duplicates (merging metadata), and sharded into lazy-loaded compact ICCS JSON packs by category and ECCO classification.

## 6. Ming & Qing Classical Xiangqi Manuals (`public/library/classical/`) — Public Domain / MIT Source Archive

- **Artifacts (deduplicated & converted to compact UTF-8 JSON packs with variation trees):**
  - `public/library/classical/*.json` (1,714 unique validated positions & games across 13 Ming/Qing treatises: *《適情雅趣》*, *《橘中秘》*, *《梅花譜》*, *《反梅花譜》*, *《百局象棋譜》*, *《竹香齋象戲譜》*, *《心武殘編》*, *《自出洞來無敵手》*, *《金鵬十八變》*, *《梅花泉》*, *《淵深海闊》*, *《象局匯存》*, *《爛柯神機》*)
- **Historical Works:** Ming & Qing Dynasty treatises (1570–1877) — **Public Domain**
- **XQF Archive Source:** `zfdang/chinese-chess-fish-android` (https://github.com/zfdang/chinese-chess-fish-android), MIT License (`Copyright (c) 2024 Zhengfa Dang`)
- **Changes Made:** Parsed via EngineXQ's clean-room MIT TypeScript XQF parser (`scripts/lib/xqfParser.ts`), stripped all modern commentary/annotations, excluded 20th-century/modern books, validated all starting FENs and variation branches against Xiangqi rules via `scripts/build-classical-library.ts`, and exported as compact ICCS JSON packs.

## 7. Core Open-Source Libraries

- **React / React DOM** — MIT
- **Zustand** — MIT
- **i18next / react-i18next** — MIT
- **Tailwind CSS** — MIT
- **Lucide Icons** — ISC
- **idb** — ISC
- **Workbox / vite-plugin-pwa** — MIT
- **ws** — MIT
