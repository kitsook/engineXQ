# AGENTS.md — EngineXQ Contributor & Agent Guide

Guidance for coding agents and contributors working in this repository. Keep changes aligned with the architecture, licensing boundaries, and quality gates below.

---

## 1. Key Documentation (Read First)

- [`README.md`](./README.md) — Product overview, feature summary, difficulty table, npm scripts, and GitHub Pages deployment.
- [`docs/design.md`](./docs/design.md) — **Primary technical reference** (architecture, stores, engine protocols, analysis/review, UI/i18n invariants, PWA/caching, common pitfalls). **Read this before making architectural, engine, store, UI, or PWA changes.**
- [`docs/requirements.md`](./docs/requirements.md) — Core product requirements.
- [`docs/native-engines.md`](./docs/native-engines.md) — Optional local WebSocket bridge (`server/`) and native UCI/UCCI engine configuration. Read when modifying `server/` or native bridge code.
- [`LICENSE`](./LICENSE) & [`THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md) — MIT source license and third-party attributions/boundaries.
- [`docs/implementation-plan.md`](./docs/implementation-plan.md) & [`docs/implementation-fairy-stockfish.md`](./docs/implementation-fairy-stockfish.md) — Reference examples for feature implementation plans.

---

## 2. Feature Implementation Workflow

- **Plan before coding features:** Whenever implementing a new feature or multi-file architectural change, **first create an implementation plan saved under `docs/`** using the naming convention `docs/implementation-<feature-slug>.md` (e.g., `docs/implementation-fairy-stockfish.md`).
- **Ask for review before starting:** Present the plan to the user and wait for review/approval before writing implementation code.
- **When a plan is not required:** Small bug fixes, targeted UI/i18n tweaks, documentation updates, or isolated refactors may proceed directly unless requirements are ambiguous.
- **Keep the plan accurate:** Update phase statuses or note material deviations in the plan as work progresses.

---

## 3. Verification & Testing

Always run relevant checks after making code changes and verify they pass before concluding:

```bash
npm run typecheck   # Strict TypeScript check
npm run lint        # ESLint (0 errors, 0 warnings expected)
npm test            # Vitest unit & integration suite
npm run build       # TypeScript check + Vite bundle + Workbox SW (dist/)
npm run test:e2e    # Playwright E2E suite (runs against dist/ via vite preview)
```

- **Build before E2E:** `playwright.config.ts` serves `dist/` via `npm run preview`, so always run `npm run build` before `npm run test:e2e`.
- **When to run E2E:** Run `npm run test:e2e` whenever changes touch UI components, layout, themes, i18n, PWA/service worker, storage, or engine integration. Note that WASM engine E2E tests auto-skip locally if `public/engines/pikafish/` or `public/engines/fairy-stockfish/` assets have not been fetched via `scripts/fetch-*-wasm.mjs`.
- **Library verification:** When modifying `public/library/` packs, `scripts/build-*-library.ts`, or `src/library/`, also run `VERIFY_FULL_LIBRARY=1 npm test`.
- **Maintain test coverage:** Add or update unit tests under `tests/unit/` and/or E2E tests under `tests/e2e/app.spec.ts` for new features and bug fixes.

---

## 4. MIT License & Third-Party Dependency Review

EngineXQ's source code is **MIT-licensed** ([`LICENSE`](./LICENSE)). Before adding **any** new npm package, external library, font, dataset, engine, or copied/adapted code:

1. **Verify license compatibility with MIT:**
   - Prefer permissive licenses (`MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Apache-2.0`, `CC0-1.0`; or `OFL-1.1` for fonts and `CC BY 4.0` / Public Domain for datasets, respecting their terms such as Reserved Font Names and attribution).
   - **Never** add copyleft (`GPL`, `AGPL`, `LGPL`) or proprietary/non-commercial libraries directly into EngineXQ's bundled source code or `package.json` runtime dependencies.
   - If a third-party component has a non-permissive, copyleft, non-commercial, or unclear license, **stop and ask the user for explicit review/approval** before adding it.
2. **Keep external engine artifacts out of Git:**
   - Never commit third-party WASM binaries or NNUE weights under `public/engines/` (only tracked `README.md` files belong there). External GPL/non-commercial engines must remain build/deploy-time fetched assets isolated behind text UCI/UCCI worker or WebSocket boundaries.
3. **Record attributions:**
   - Update [`THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md) (and [`README.md`](./README.md) when user-facing) with the name, version/commit, upstream source URL, license, and any modifications/subsetting performed.

---

## 5. Project Guardrails & Invariants

Refer to [`docs/design.md`](./docs/design.md) (§§3–8) for full details; never silently break these invariants:

- **Core domain purity (`src/core/xiangqi/`):** Zero DOM/React/browser dependencies. Preserve perft invariants (`44` / `1,920` / `79,666` from initial position).
- **Trilingual UI parity:** Keep all three locale files (`src/core/i18n/locales/en.json`, `zh-TW.json`, `zh-CN.json`) in sync for UI strings. Preserve `lang="en"` on board pieces, river calligraphy, coordinates, player badges, and editor palette pins so CJK font fallback never alters piece glyphs.
- **Engine protocol & concurrency:** Always send full move history (`position fen <rootFen> moves ...`) so repetition and perpetual-check rules work; await `bestmove` on `stop` before starting the next search; do not let scoreless `currmove` or bound `info` lines overwrite exact PV scores.
- **Zero-jitter UI:** Preserve fixed-height in-place status bar rendering, out-of-flow landscape `EvalBar`, and container-local `scrollTop` math in `MoveLogPanel` (never call `scrollIntoView()`).
- **PWA cache hygiene:** Keep the literal `self.__WB_MANIFEST` token in `src/sw.ts`. Bump `LIBRARY_CACHE` in `src/sw.ts` whenever regenerating `public/library/` packs so deployed clients evict stale caches.

---

## 6. Keep Documentation in Sync

When a change affects architecture, stores, engine capabilities/difficulty presets, UI invariants, PWA caching, build scripts, or third-party assets, update the corresponding documentation in the same change:

- [`docs/design.md`](./docs/design.md) for architecture, invariants, stores, engines, and verification notes.
- [`README.md`](./README.md) for user-facing features, difficulty tables, scripts, and deployment.
- [`docs/native-engines.md`](./docs/native-engines.md) for local bridge protocol/config changes.
- [`THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md) for new or updated third-party packages, fonts, datasets, or engines.

---

## 7. Code Style & Git Conventions

- **TypeScript:** Strict mode (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedIndexedAccess`, `noFallthroughCasesInSwitch`).
- **Formatting & Linting:** Follow `.prettierrc` (`singleQuote: true`, `semi: true`, `trailingComma: "all"`, `printWidth: 100`, `tabWidth: 2`) and `eslint.config.js` (`npm run format`, `npm run lint`).
- **Commits:** Use Conventional Commits matching repository history (e.g., `feat(engines): ...`, `fix(ui): ...`, `refactor(movelog): ...`, `perf(audio): ...`, `docs: ...`).
