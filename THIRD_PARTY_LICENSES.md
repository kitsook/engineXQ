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

## 4. Core Open-Source Libraries

- **React / React DOM** — MIT
- **Zustand** — MIT
- **i18next / react-i18next** — MIT
- **Tailwind CSS** — MIT
- **Lucide Icons** — ISC
- **idb** — ISC
- **Workbox / vite-plugin-pwa** — MIT
- **ws** — MIT
