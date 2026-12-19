import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import {
  formatGoCommand,
  formatPositionCommand,
  formatSetOptionCommand,
  parseBestMoveLine,
  parseInfoLine,
} from '../../src/engines/protocol';
import type { EngineInfo, EngineOptions, SearchRequest, SearchResult } from '../../src/engines/types';
import type { NativeEngineConfigEntry } from './protocol';

/**
 * Wraps a native UCI or UCCI Xiangqi engine binary via child_process stdio.
 */
export class NativeEngineProcess {
  private readonly entry: NativeEngineConfigEntry;
  private child: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuffer = '';
  private stderrBuffer = '';
  private initialized = false;
  private disposing = false;
  private waitToken: { expected: string; resolve: () => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> } | null = null;
  private stopWaiters: Array<() => void> = [];
  private activeSearch: {
    resolve: (res: SearchResult) => void;
    reject: (err: Error) => void;
    onInfo?: (info: EngineInfo) => void;
    latestInfo?: EngineInfo;
    lines: Map<number, EngineInfo>;
  } | null = null;

  constructor(entry: NativeEngineConfigEntry) {
    this.entry = entry;
  }

  async init(): Promise<void> {
    if (this.initialized && this.child && !this.child.killed) {
      return;
    }

    const child = spawn(this.entry.path, this.entry.args ?? [], {
      cwd: this.entry.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    this.disposing = false;
    this.stdoutBuffer = '';
    this.stderrBuffer = '';

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      this.stdoutBuffer += chunk;
      let idx = this.stdoutBuffer.indexOf('\n');
      while (idx !== -1) {
        const line = this.stdoutBuffer.slice(0, idx).replace(/\r$/, '');
        this.stdoutBuffer = this.stdoutBuffer.slice(idx + 1);
        this.handleLine(line);
        idx = this.stdoutBuffer.indexOf('\n');
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      this.stderrBuffer += chunk;
      let idx = this.stderrBuffer.indexOf('\n');
      while (idx !== -1) {
        const line = this.stderrBuffer.slice(0, idx).replace(/\r$/, '');
        this.stderrBuffer = this.stderrBuffer.slice(idx + 1);
        if (line.trim()) {
          console.error(`[EngineXQ Bridge] [${this.entry.id} stderr] ${line}`);
        }
        idx = this.stderrBuffer.indexOf('\n');
      }
    });

    child.on('error', (err) => {
      const msg = `Failed to spawn "${this.entry.name}": ${err.message}`;
      console.error(`[EngineXQ Bridge] ${msg}`);
      this.failPending(new Error(msg));
    });

    child.on('exit', (code, signal) => {
      const trailingStderr = this.stderrBuffer.replace(/\r$/, '').trim();
      this.stderrBuffer = '';
      if (trailingStderr) {
        console.error(`[EngineXQ Bridge] [${this.entry.id} stderr] ${trailingStderr}`);
      }
      const msg = `Engine "${this.entry.name}" exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`;
      if (!this.disposing) {
        console.error(`[EngineXQ Bridge] ${msg}`);
      }
      this.child = null;
      this.initialized = false;
      this.failPending(new Error(msg));
    });

    const isUcci = this.entry.protocol === 'ucci';
    await this.sendAndWait(isUcci ? 'ucci' : 'uci', isUcci ? 'ucciok' : 'uciok', 10_000);

    // Apply static config options from engines.json
    if (this.entry.options) {
      for (const [k, v] of Object.entries(this.entry.options)) {
        this.sendRaw(formatSetOptionCommand(k, v, this.entry.protocol));
      }
    }

    await this.sendAndWait('isready', 'readyok', 10_000);
    this.initialized = true;
  }

  private sendRaw(cmd: string): void {
    if (!this.child || this.child.killed || !this.child.stdin.writable) {
      throw new Error(`Engine "${this.entry.name}" process is not running`);
    }
    this.child.stdin.write(`${cmd}\n`);
  }

  private sendAndWait(cmd: string, expectedToken: string, timeoutMs: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.waitToken?.expected === expectedToken) {
          this.waitToken = null;
          const msg = `Timed out waiting for "${expectedToken}" from "${this.entry.name}"`;
          console.error(`[EngineXQ Bridge] ${msg}`);
          reject(new Error(msg));
        }
      }, timeoutMs);

      this.waitToken = { expected: expectedToken, resolve, reject, timer };
      try {
        this.sendRaw(cmd);
      } catch (err) {
        clearTimeout(timer);
        this.waitToken = null;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private handleLine(raw: string): void {
    const line = raw.trim();
    if (!line) return;

    if (this.waitToken && (line === this.waitToken.expected || line.startsWith(this.waitToken.expected))) {
      const pending = this.waitToken;
      this.waitToken = null;
      clearTimeout(pending.timer);
      pending.resolve();
      return;
    }

    if (this.activeSearch) {
      const info = parseInfoLine(line);
      if (info) {
        // Ignore scoreless progress lines (e.g. `currmove`) so real score/PV are preserved
        if (info.score) {
          const pvIdx = info.multipv ?? 1;
          const prev = this.activeSearch.lines.get(pvIdx);
          const isBoundOnly = Boolean(info.score.bound);
          if (!prev || !isBoundOnly || (info.depth ?? 0) > (prev.depth ?? 0)) {
            this.activeSearch.latestInfo = info;
            this.activeSearch.lines.set(pvIdx, info);
          }
          this.activeSearch.onInfo?.(info);
        }
        return;
      }

      const best = parseBestMoveLine(line);
      if (best) {
        const finished = this.activeSearch;
        this.activeSearch = null;
        const orderedLines = Array.from(finished.lines.entries())
          .sort(([a], [b]) => a - b)
          .map(([, v]) => v);
        finished.resolve({
          bestMove: best.bestMove,
          ponder: best.ponder,
          info: orderedLines[0] ?? finished.latestInfo,
          lines: orderedLines,
        });
        this.flushStopWaiters();
      }
    }
  }

  private flushStopWaiters(): void {
    if (this.stopWaiters.length === 0) return;
    const waiters = this.stopWaiters;
    this.stopWaiters = [];
    for (const fn of waiters) fn();
  }

  private failPending(err: Error): void {
    if (this.waitToken) {
      const pending = this.waitToken;
      this.waitToken = null;
      clearTimeout(pending.timer);
      pending.reject(err);
    }
    if (this.activeSearch) {
      const search = this.activeSearch;
      this.activeSearch = null;
      search.reject(err);
    }
    this.flushStopWaiters();
  }

  async setOptions(options: EngineOptions): Promise<void> {
    if (!this.initialized) await this.init();
    const proto = this.entry.protocol;
    if (options.threads !== undefined && this.entry.capabilities?.threads !== false) {
      this.sendRaw(formatSetOptionCommand(proto === 'ucci' ? 'threads' : 'Threads', options.threads, proto));
    }
    if (options.hash !== undefined && this.entry.capabilities?.hash !== false) {
      this.sendRaw(formatSetOptionCommand(proto === 'ucci' ? 'hashsize' : 'Hash', options.hash, proto));
    }
    if (options.multiPV !== undefined && this.entry.capabilities?.multiPV) {
      this.sendRaw(formatSetOptionCommand('MultiPV', options.multiPV, proto));
    }
    if (options.skillLevel !== undefined && this.entry.capabilities?.skillLevel) {
      this.sendRaw(formatSetOptionCommand('Skill Level', options.skillLevel, proto));
    }
    await this.sendAndWait('isready', 'readyok', 5000);
  }

  async newGame(): Promise<void> {
    if (!this.initialized) await this.init();
    if (this.entry.protocol === 'uci') {
      this.sendRaw('ucinewgame');
    } else {
      this.sendRaw('setoption newgame');
    }
    await this.sendAndWait('isready', 'readyok', 5000);
  }

  async search(request: SearchRequest, onInfo?: (info: EngineInfo) => void): Promise<SearchResult> {
    if (!this.initialized) await this.init();
    if (this.activeSearch) {
      await this.stop();
    }

    const proto = this.entry.protocol;
    if (request.multiPV !== undefined && this.entry.capabilities?.multiPV) {
      this.sendRaw(formatSetOptionCommand('MultiPV', request.multiPV, proto));
    }
    if (request.skillLevel !== undefined && this.entry.capabilities?.skillLevel) {
      this.sendRaw(formatSetOptionCommand('Skill Level', request.skillLevel, proto));
    }

    return new Promise<SearchResult>((resolve, reject) => {
      this.activeSearch = {
        resolve,
        reject,
        onInfo,
        lines: new Map(),
      };
      try {
        this.sendRaw(formatPositionCommand(request.fen, request.moves));
        this.sendRaw(formatGoCommand(request, proto));
      } catch (err) {
        this.activeSearch = null;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async stop(): Promise<void> {
    if (!this.child || this.child.killed || !this.activeSearch) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        resolve();
      }, 1500);
      this.stopWaiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
      try {
        this.sendRaw('stop');
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });
  }

  async dispose(): Promise<void> {
    this.disposing = true;
    const child = this.child;
    this.child = null;
    this.initialized = false;
    this.failPending(new Error('Engine disposed'));

    if (!child || child.killed) return;
    try {
      child.stdin.write('quit\n');
    } catch {
      // Ignore
    }

    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => {
        if (!child.killed) {
          child.kill('SIGKILL');
        }
        resolve();
      }, 600);

      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
    });
  }
}
