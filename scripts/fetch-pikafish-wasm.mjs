#!/usr/bin/env node
/**
 * Helper script to download Pikafish WASM & matching NNUE assets into public/engines/pikafish/.
 *
 * Usage:
 *   node scripts/fetch-pikafish-wasm.mjs [--force] [baseWasmUrl] [nnueUrl]
 *
 * Defaults:
 *   WASM/JS: https://github.com/brianhliou/pikafish-wasm/releases/latest/download
 *   NNUE:    Extracted from official Pikafish-2026-09-06 release archive (pinned compatible net)
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const DEFAULT_WASM_BASE =
  'https://github.com/brianhliou/pikafish-wasm/releases/latest/download';
const PINNED_PIKAFISH_ARCHIVE =
  'https://github.com/official-pikafish/Pikafish/releases/download/Pikafish-2026-09-06/Pikafish.2026-09-06.7z';
const EXPECTED_NNUE_SHA256 =
  '7d13d73569a9b571ba0eb20cf1596247bc2a42738967e61afef6482b231e900e';

const rawArgs = process.argv.slice(2);
const force = rawArgs.includes('--force');
const positional = rawArgs.filter((a) => !a.startsWith('--'));

const wasmBase = (positional[0] || DEFAULT_WASM_BASE).replace(/\/$/, '');
const nnueOverride = positional[1];
const targetDir = resolve(process.cwd(), 'public/engines/pikafish');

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

async function extractNnueFrom7z(archivePath, destDir) {
  // Try 7z / 7za / 7zz first (extracts pikafish.nnue flat into destDir)
  for (const bin of ['7z', '7za', '7zz']) {
    try {
      await execFileAsync(bin, ['e', '-y', `-o${destDir}`, archivePath, '*pikafish.nnue']);
      if (existsSync(resolve(destDir, 'pikafish.nnue'))) {
        return true;
      }
    } catch {
      // Try next binary
    }
  }

  // Fallback: bsdtar (ships by default on macOS and many Linux distros)
  try {
    await execFileAsync('bsdtar', [
      '-xf',
      archivePath,
      '-C',
      destDir,
      '--strip-components=1',
      '*/pikafish.nnue',
    ]);
    if (existsSync(resolve(destDir, 'pikafish.nnue'))) {
      return true;
    }
  } catch {
    // Fall through
  }

  return false;
}

async function main() {
  await mkdir(targetDir, { recursive: true });
  console.log(`Downloading Pikafish WASM assets -> ${targetDir}`);

  // 1. Core WASM + JS glue
  for (const file of ['pikafish.js', 'pikafish.wasm']) {
    const ok = await downloadFile(`${wasmBase}/${file}`, resolve(targetDir, file), file);
    if (!ok) {
      throw new Error(`Failed to fetch required asset: ${wasmBase}/${file}`);
    }
  }

  // 2. Optional license file
  await downloadFile(
    `${wasmBase}/NNUE-License.md`,
    resolve(targetDir, 'NNUE-License.md'),
    'NNUE-License.md',
  );

  // 3. Matching NNUE weights
  const nnueDest = resolve(targetDir, 'pikafish.nnue');
  let needNnue = true;

  if (!force && existsSync(nnueDest)) {
    const existingHash = await sha256File(nnueDest);
    if (nnueOverride || existingHash === EXPECTED_NNUE_SHA256) {
      const info = await stat(nnueDest);
      console.log(
        `Skipping pikafish.nnue (already exists & verified, ${(info.size / 1048576).toFixed(2)} MB).`,
      );
      needNnue = false;
    } else {
      console.log(
        `Existing pikafish.nnue hash (${existingHash.slice(0, 12)}...) does not match pinned v0.1.0 net; re-downloading compatible net...`,
      );
    }
  }

  if (needNnue) {
    let ok = false;
    if (nnueOverride) {
      ok = await downloadFile(nnueOverride, nnueDest, 'pikafish.nnue', false);
    } else {
      // Check if release itself now carries pikafish.nnue directly
      ok = await downloadFile(`${wasmBase}/pikafish.nnue`, nnueDest, 'pikafish.nnue', false);
      if (!ok) {
        const tmpArchive = join(tmpdir(), `pikafish-2026-09-06-${Date.now()}.7z`);
        try {
          console.log('Extracting matching pinned NNUE from Pikafish-2026-09-06 release archive...');
          const archiveOk = await downloadFile(
            PINNED_PIKAFISH_ARCHIVE,
            tmpArchive,
            'Pikafish.2026-09-06.7z',
            false,
          );
          if (!archiveOk) {
            throw new Error(`Failed to download ${PINNED_PIKAFISH_ARCHIVE}`);
          }
          ok = await extractNnueFrom7z(tmpArchive, targetDir);
          if (!ok) {
            throw new Error(
              'Could not extract pikafish.nnue from .7z archive. Please install p7zip/7z or bsdtar, or pass a direct pikafish.nnue URL as the 2nd argument.',
            );
          }
        } finally {
          await rm(tmpArchive, { force: true });
        }
      }
    }

    if (!ok || !existsSync(nnueDest)) {
      throw new Error('Failed to install pikafish.nnue');
    }

    const finalHash = await sha256File(nnueDest);
    if (!nnueOverride && EXPECTED_NNUE_SHA256 && finalHash !== EXPECTED_NNUE_SHA256) {
      await rm(nnueDest, { force: true });
      throw new Error(
        `SHA-256 mismatch for pikafish.nnue: expected ${EXPECTED_NNUE_SHA256}, got ${finalHash}`,
      );
    }
    const info = await stat(nnueDest);
    console.log(
      `Verified pikafish.nnue (${(info.size / 1048576).toFixed(2)} MB, sha256=${finalHash})`,
    );
  }

  console.log('\nDone! Reload EngineXQ and select "Pikafish (WASM)" to play or analyze.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
