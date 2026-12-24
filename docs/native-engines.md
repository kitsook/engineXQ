# Plugging In Native Xiangqi Engines (Optional Local Bridge)

engineXQ runs completely offline in the browser using built-in JS/WASM engines (`Wukong JS` and `Pikafish WASM`). For full native multi-core speed or to plug in **any** UCI or UCCI Xiangqi binary (such as native Pikafish, Fairy-Stockfish, ElephantEye, Cyclone, or your own custom engine), you can run the optional local WebSocket bridge in `server/`.

---

## 1. Configure `server/engines.json`

Copy the example config and point `path` to your local engine binaries:

```bash
cp server/engines.example.json server/engines.json
```

Example `server/engines.json`:

```json
{
  "host": "127.0.0.1",
  "port": 9090,
  "engines": [
    {
      "id": "native-pikafish",
      "name": "Pikafish (Native)",
      "author": "Pikafish Developers",
      "license": "GPL-3.0",
      "protocol": "uci",
      "path": "/usr/local/bin/pikafish",
      "options": {
        "Threads": 4,
        "Hash": 256,
        "EvalFile": "/usr/local/share/pikafish/pikafish.nnue"
      },
      "capabilities": {
        "multiPV": true,
        "skillLevel": false,
        "eloLimit": false,
        "threads": true,
        "hash": true,
        "nodesLimit": true,
        "maxDepth": 64
      }
    },
    {
      "id": "native-eleeye",
      "name": "ElephantEye (UCCI)",
      "author": "Huang Chen",
      "license": "LGPL-2.1",
      "protocol": "ucci",
      "path": "/usr/local/bin/eleeye",
      "capabilities": {
        "multiPV": false,
        "skillLevel": false,
        "eloLimit": false,
        "threads": false,
        "hash": true,
        "nodesLimit": false,
        "maxDepth": 30
      }
    }
  ]
}
```

### Supported Protocols
- **`uci`**: Standard UCI Xiangqi engines (e.g., Pikafish, Fairy-Stockfish with `"UCI_Variant": "xiangqi"`). Uses `uci`/`uciok`, `setoption name <k> value <v>`, `ucinewgame`, `go depth <d> movetime <ms>`.
- **`ucci`**: Universal Chinese Chess Interface engines (e.g., ElephantEye). Uses `ucci`/`ucciok`, `setoption <k> <v>`, `setoption newgame`, `go depth <d> time <ms>`.

---

## 2. Start the Companion Bridge

From the repository root:

```bash
npm run server
```

Environment variable overrides:
- `ENGINEXQ_CONFIG=/path/to/engines.json` — custom config file path
- `HOST=127.0.0.1` — bind address (defaults to loopback `127.0.0.1` for safety)
- `PORT=9090` — WebSocket port

---

## 3. Connect from engineXQ

1. Open engineXQ in your browser (`npm run dev` or your deployed PWA).
2. Click the **Engines** (`引擎`) button in the top header bar.
3. Confirm the WebSocket URL (`ws://127.0.0.1:9090`) and click **Connect**.
4. All configured native engines are automatically discovered and appear in the **Human vs Machine**, **Machine vs Machine**, **Live Analysis**, and **Post-Game Review** engine dropdowns.

When you disconnect (or stop the bridge server), engineXQ automatically unregisters the native engines and falls back seamlessly to built-in browser engines.

---

## 4. Security Notes

- The bridge binds to `127.0.0.1` by default so only local browser tabs can access it.
- Only engine binaries explicitly allowlisted in `engines.json` can be spawned — WebSocket clients cannot pass arbitrary executable paths or command-line arguments.
- If exposing the bridge across a trusted LAN (`HOST=0.0.0.0`), run behind a reverse proxy with TLS (`wss://`) and authentication.
