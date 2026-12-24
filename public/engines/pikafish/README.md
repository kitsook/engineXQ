# Pikafish WASM Assets

engineXQ supports running **Pikafish** (GPL-3.0, derived from Stockfish) directly in the browser via WebAssembly + NNUE inside a Web Worker.

## Automatic Download Helper

Run from the repository root:

```bash
node scripts/fetch-pikafish-wasm.mjs
```

This downloads:
- `pikafish.js`, `pikafish.wasm`, and `NNUE-License.md` from [brianhliou/pikafish-wasm](https://github.com/brianhliou/pikafish-wasm/releases/latest)
- Matching pinned `pikafish.nnue` (~48 MB, SHA-256 verified) extracted from [official-pikafish/Pikafish `Pikafish-2026-09-06`](https://github.com/official-pikafish/Pikafish/releases/tag/Pikafish-2026-09-06)

All downloaded binaries and weights are gitignored automatically. On first use in the browser, `pikafish.nnue` is cached in IndexedDB for instant offline startup.

## Hosting Requirement

`brianhliou/pikafish-wasm` uses Emscripten `pthreads` (`SharedArrayBuffer`), so the host server must send:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
```

engineXQ's Vite `dev` and `preview` servers configure these headers automatically.

## License Attribution

- Pikafish engine code: **GNU General Public License v3.0 (GPL-3.0)** ([official-pikafish/Pikafish](https://github.com/official-pikafish/Pikafish), [brianhliou/pikafish-wasm](https://github.com/brianhliou/pikafish-wasm))
- Pikafish NNUE network weights (`pikafish.nnue`): subject to Pikafish's `NNUE-License.md` (non-commercial use without permission).
