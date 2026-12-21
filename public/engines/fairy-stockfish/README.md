# Fairy-Stockfish WASM Assets

EngineXQ supports running **Fairy-Stockfish** (GPL-3.0, derived from Stockfish) directly in the browser via WebAssembly + NNUE inside a Web Worker.

## Automatic Download Helper

Run from the repository root:

```bash
node scripts/fetch-fairy-stockfish-wasm.mjs
```

This downloads:
- `stockfish.js`, `stockfish.wasm`, and `stockfish.worker.js` from [`fairy-stockfish-nnue.wasm@1.1.12`](https://github.com/fairy-stockfish/fairy-stockfish.wasm)
- Pinned Xiangqi NNUE network `xiangqi-c07e94a5c7cb.nnue` (~10.7 MB, SHA-256 verified) from [Fairy-Stockfish NNUE](https://fairy-stockfish.github.io/nnue/)

All downloaded binaries and weights are gitignored automatically. On first use in the browser, `stockfish.js`, `stockfish.wasm`, and `stockfish.worker.js` are lazily cached by the Service Worker, and the NNUE network is cached in IndexedDB for instant offline startup.

## Hosting Requirement

`fairy-stockfish-nnue.wasm` uses Emscripten `pthreads` (`SharedArrayBuffer`), so the host server must send:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
```

EngineXQ's Vite `dev` and `preview` servers configure these headers automatically, and EngineXQ's Service Worker injects them on static hosts such as GitHub Pages.

## License Attribution

- Fairy-Stockfish engine & WASM build: **GNU General Public License v3.0 (GPL-3.0)** ([fairy-stockfish/Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish), [fairy-stockfish/fairy-stockfish.wasm](https://github.com/fairy-stockfish/fairy-stockfish.wasm))
- Xiangqi NNUE network (`xiangqi-c07e94a5c7cb.nnue`): distributed via [fairy-stockfish/Fairy-Stockfish-NNUE](https://fairy-stockfish.github.io/nnue/) for use with Fairy-Stockfish.
