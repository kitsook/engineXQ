#!/usr/bin/env node
/**
 * Helper script to download Fairy-Stockfish WASM & matching Xiangqi NNUE assets
 * into public/engines/fairy-stockfish/.
 *
 * Usage:
 *   node scripts/fetch-fairy-stockfish-wasm.mjs [--force] [baseWasmUrl] [nnueUrl]
 *
 * Defaults:
 *   WASM/JS: https://cdn.jsdelivr.net/npm/fairy-stockfish-nnue.wasm@1.1.12
 *   NNUE:    https://fairy-stockfish.github.io/nnue/xiangqi-c07e94a5c7cb.nnue
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const DEFAULT_WASM_BASE = 'https://cdn.jsdelivr.net/npm/fairy-stockfish-nnue.wasm@1.1.12';
const DEFAULT_NNUE_FILENAME = 'xiangqi-c07e94a5c7cb.nnue';
const DEFAULT_NNUE_URL =
  'https://drive.usercontent.google.com/download?id=18-zDt7z4H9_IQVvcWIvndnKjC5LZhAfm&export=download&confirm=t';
const EXPECTED_NNUE_SHA256 =
  'c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11';

const rawArgs = process.argv.slice(2);
const force = rawArgs.includes('--force');
const positional = rawArgs.filter((a) => !a.startsWith('--'));

const wasmBase = (positional[0] || DEFAULT_WASM_BASE).replace(/\/$/, '');
const nnueOverride = positional[1];
const targetDir = resolve(process.cwd(), 'public/engines/fairy-stockfish');

async function sha256File(filePath) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(filePath), hash);
  return hash.digest('hex');
}

async function downloadFile(url, destPath, label, skipIfExists = true) {
  if (!force && skipIfExists && existsSync(destPath)) {
    const info = await stat(destPath);
    if (info.size > 0) {
      console.log(
        `Skipping ${label} (already exists, ${(info.size / 1048576).toFixed(2)} MB). Use --force to re-download.`,
      );
      return true;
    }
  }

  console.log(`Fetching ${url} ...`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    return false;
  }

  const total = Number(res.headers.get('content-length')) || 0;
  let loaded = 0;
  let lastLog = 0;

  if (res.body) {
    const reader = res.body.getReader();
    const stream = new Readable({
      async read() {
        try {
          const { done, value } = await reader.read();
          if (done) {
            this.push(null);
            return;
          }
          loaded += value.byteLength;
          const now = Date.now();
          if (total > 2_000_000 && now - lastLog > 400) {
            lastLog = now;
            const pct = ((loaded / total) * 100).toFixed(0);
            process.stdout.write(
              `\r  ${label}: ${(loaded / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB (${pct}%)`,
            );
          }
          this.push(Buffer.from(value));
        } catch (err) {
          this.destroy(err);
        }
      },
    });
    await pipeline(stream, createWriteStream(destPath));
    if (total > 2_000_000) process.stdout.write('\n');
  } else {
    const buf = Buffer.from(await res.arrayBuffer());
    loaded = buf.byteLength;
    await pipeline(Readable.from([buf]), createWriteStream(destPath));
  }

  console.log(`Saved ${label} (${(loaded / 1048576).toFixed(2)} MB)`);
  return true;
}

async function main() {
  await mkdir(targetDir, { recursive: true });
  console.log(`Downloading Fairy-Stockfish WASM assets -> ${targetDir}`);

  // 1. Core WASM + JS glue + Emscripten pthread worker
  for (const file of ['stockfish.js', 'stockfish.wasm', 'stockfish.worker.js']) {
    const ok = await downloadFile(`${wasmBase}/${file}`, resolve(targetDir, file), file);
    if (!ok) {
      throw new Error(`Failed to fetch required asset: ${wasmBase}/${file}`);
    }
  }

  // 2. Pinned Xiangqi NNUE weights
  const nnueDest = resolve(targetDir, DEFAULT_NNUE_FILENAME);
  let needNnue = true;

  if (!force && existsSync(nnueDest)) {
    const existingHash = await sha256File(nnueDest);
    if (nnueOverride || !EXPECTED_NNUE_SHA256 || existingHash === EXPECTED_NNUE_SHA256) {
      const info = await stat(nnueDest);
      console.log(
        `Skipping ${DEFAULT_NNUE_FILENAME} (already exists & verified, ${(info.size / 1048576).toFixed(2)} MB).`,
      );
      needNnue = false;
    } else {
      console.log(
        `Existing ${DEFAULT_NNUE_FILENAME} hash (${existingHash.slice(0, 12)}...) does not match pinned net; re-downloading...`,
      );
    }
  }

  if (needNnue) {
    const url = nnueOverride || DEFAULT_NNUE_URL;
    const ok = await downloadFile(url, nnueDest, DEFAULT_NNUE_FILENAME, false);
    if (!ok || !existsSync(nnueDest)) {
      throw new Error(`Failed to fetch required NNUE weights: ${url}`);
    }

    const finalHash = await sha256File(nnueDest);
    if (!nnueOverride && EXPECTED_NNUE_SHA256 && finalHash !== EXPECTED_NNUE_SHA256) {
      await rm(nnueDest, { force: true });
      throw new Error(
        `SHA-256 mismatch for ${DEFAULT_NNUE_FILENAME}: expected ${EXPECTED_NNUE_SHA256}, got ${finalHash}`,
      );
    }
    const info = await stat(nnueDest);
    console.log(
      `Verified ${DEFAULT_NNUE_FILENAME} (${(info.size / 1048576).toFixed(2)} MB, sha256=${finalHash})`,
    );
  }

  console.log('\nDone! Reload engineXQ and select "Fairy-Stockfish (WASM)" to play or analyze.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
