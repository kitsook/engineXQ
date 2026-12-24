import type { MoveTree } from '@/core/xiangqi';
import type { NotationFormat } from '@/store/uiStore';
import type { BoardTheme } from '@/themes/boardThemes';
import type { PieceTheme } from '@/themes/pieceThemes';
import {
  collectThemeAccentColors,
  createBoardSpriteCache,
  renderReplayFrame,
} from './boardCanvasRenderer';
import type {
  GifWorkerInMessage,
  GifWorkerOutMessage,
} from './gifEncoder.worker';
import {
  type ReplayRangeMode,
  type ReplaySizePreset,
  type ReplaySpeedPreset,
  buildReplayTimeline,
} from './replayTimeline';

export interface ExportReplayGifOptions {
  tree: MoveTree;
  currentNodeId: string;
  range: ReplayRangeMode;
  speed: ReplaySpeedPreset;
  size: ReplaySizePreset;
  showCaptionBar: boolean;
  boardTheme: BoardTheme;
  pieceTheme: PieceTheme;
  flipped: boolean;
  showCoordinates: boolean;
  notationFormat: NotationFormat;
  redName: string;
  blackName: string;
  startLabel: string;
}

export interface ExportReplayGifProgress {
  phase: 'preparing' | 'encoding' | 'finalizing';
  completedFrames: number;
  totalFrames: number;
}

export interface ExportReplayGifResult {
  blob: Blob;
  frameCount: number;
  width: number;
  height: number;
}

export class ReplayExportAbortedError extends Error {
  constructor() {
    super('Replay export cancelled');
    this.name = 'ReplayExportAbortedError';
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new ReplayExportAbortedError();
  }
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function sendWorkerMessage(
  worker: Worker,
  msg: GifWorkerInMessage,
  expectedType: GifWorkerOutMessage['type'],
  signal?: AbortSignal,
  transfer?: Transferable[],
): Promise<GifWorkerOutMessage> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ReplayExportAbortedError());
      return;
    }

    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      cleanup();
      reject(new ReplayExportAbortedError());
    };

    const onError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(err.message || 'GIF worker crashed'));
    };

    const onMessage = (event: MessageEvent<GifWorkerOutMessage>) => {
      const data = event.data;
      if (data.type === 'error') {
        cleanup();
        reject(new Error(data.message));
        return;
      }
      if (data.type === expectedType) {
        cleanup();
        resolve(data);
      }
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    signal?.addEventListener('abort', onAbort, { once: true });

    if (transfer && transfer.length > 0) {
      worker.postMessage(msg, transfer);
    } else {
      worker.postMessage(msg);
    }
  });
}

export async function exportReplayGif(
  options: ExportReplayGifOptions,
  callbacks?: {
    signal?: AbortSignal;
    onProgress?: (progress: ExportReplayGifProgress) => void;
  },
): Promise<ExportReplayGifResult> {
  const signal = callbacks?.signal;
  const onProgress = callbacks?.onProgress;

  throwIfAborted(signal);

  const frames = buildReplayTimeline({
    tree: options.tree,
    currentNodeId: options.currentNodeId,
    range: options.range,
    notationFormat: options.notationFormat,
    speed: options.speed,
  });

  if (frames.length <= 1) {
    throw new Error('At least one move is required to export a replay GIF');
  }

  onProgress?.({
    phase: 'preparing',
    completedFrames: 0,
    totalFrames: frames.length,
  });

  const spriteCache = await createBoardSpriteCache({
    boardTheme: options.boardTheme,
    pieceTheme: options.pieceTheme,
    flipped: options.flipped,
    showCoordinates: options.showCoordinates,
    notationFormat: options.notationFormat,
    sizePreset: options.size,
    showCaptionBar: options.showCaptionBar,
  });

  throwIfAborted(signal);

  const { width, height } = spriteCache.dimensions;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  const worker = new Worker(
    new URL('./gifEncoder.worker.ts', import.meta.url),
    { type: 'module' },
  );

  try {
    await sendWorkerMessage(
      worker,
      {
        type: 'init',
        width,
        height,
        totalFrames: frames.length,
        accentColors: collectThemeAccentColors(options.boardTheme),
      },
      'ready',
      signal,
    );

    const totalMoves = Math.max(0, frames.length - 1);

    for (let i = 0; i < frames.length; i++) {
      throwIfAborted(signal);
      const frame = frames[i]!;

      renderReplayFrame(ctx, spriteCache, frame, {
        boardTheme: options.boardTheme,
        flipped: options.flipped,
        showCaptionBar: options.showCaptionBar,
        caption: {
          redName: options.redName,
          blackName: options.blackName,
          startLabel: options.startLabel,
          totalMoves,
        },
      });

      const imageData = ctx.getImageData(0, 0, width, height);
      const buffer = imageData.data.buffer;

      const ack = await sendWorkerMessage(
        worker,
        {
          type: 'frame',
          frameIndex: i,
          delayMs: frame.delayMs,
          buffer,
        },
        'frameAck',
        signal,
        [buffer],
      );

      if (ack.type === 'frameAck') {
        onProgress?.({
          phase: 'encoding',
          completedFrames: ack.completedFrames,
          totalFrames: ack.totalFrames,
        });
      }

      if (i % 4 === 3) {
        await yieldToMainThread();
      }
    }

    throwIfAborted(signal);
    onProgress?.({
      phase: 'finalizing',
      completedFrames: frames.length,
      totalFrames: frames.length,
    });

    const done = await sendWorkerMessage(worker, { type: 'finish' }, 'done', signal);
    if (done.type !== 'done') {
      throw new Error('Unexpected GIF worker response');
    }

    return {
      blob: new Blob([done.buffer], { type: 'image/gif' }),
      frameCount: frames.length,
      width,
      height,
    };
  } finally {
    worker.terminate();
  }
}

export function buildReplayFilename(title: string, red: string, black: string): string {
  const dateStr = new Date().toISOString().slice(0, 10);
  const rawBase = title.trim() || `${red}-vs-${black}`;
  const slug = rawBase
    .replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return slug ? `enginexq-${slug}-${dateStr}.gif` : `enginexq-replay-${dateStr}.gif`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function canShareFile(file: File): boolean {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}
