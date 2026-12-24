/// <reference lib="webworker" />
import {
  GIFEncoder,
  type GIFEncoderInstance,
  applyPalette,
  quantize,
} from 'gifenc';
import {
  GIF_TRANSPARENT_INDEX,
  type RgbColor,
  buildGlobalGifPalette,
  buildTransparentDeltaFrame,
} from './replayTimeline';

export type GifWorkerInMessage =
  | {
      type: 'init';
      width: number;
      height: number;
      totalFrames: number;
      accentColors: RgbColor[];
    }
  | {
      type: 'frame';
      frameIndex: number;
      delayMs: number;
      buffer: ArrayBuffer;
    }
  | {
      type: 'finish';
    };

export type GifWorkerOutMessage =
  | {
      type: 'ready';
    }
  | {
      type: 'frameAck';
      completedFrames: number;
      totalFrames: number;
    }
  | {
      type: 'done';
      buffer: ArrayBuffer;
    }
  | {
      type: 'error';
      message: string;
    };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

let encoder: GIFEncoderInstance | null = null;
let frameWidth = 0;
let frameHeight = 0;
let totalFrames = 0;
let accentColors: RgbColor[] = [];
let activePalette: RgbColor[] = [];
let globalPalette: RgbColor[] = [];
let prevIndexed: Uint8Array | null = null;

function postOut(msg: GifWorkerOutMessage, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    ctx.postMessage(msg, transfer);
  } else {
    ctx.postMessage(msg);
  }
}

ctx.onmessage = (event: MessageEvent<GifWorkerInMessage>) => {
  const msg = event.data;
  try {
    if (msg.type === 'init') {
      frameWidth = msg.width;
      frameHeight = msg.height;
      totalFrames = msg.totalFrames;
      accentColors = msg.accentColors;
      activePalette = [];
      globalPalette = [];
      prevIndexed = null;
      encoder = GIFEncoder({ initialCapacity: 64 * 1024 });
      postOut({ type: 'ready' });
      return;
    }

    if (msg.type === 'frame') {
      if (!encoder) {
        throw new Error('GIF encoder not initialized');
      }

      const rgba = new Uint8Array(msg.buffer);

      if (msg.frameIndex === 0) {
        const maxBaseColors = Math.max(
          16,
          GIF_TRANSPARENT_INDEX - Math.min(accentColors.length, 32),
        );
        const rawPalette = quantize(rgba, maxBaseColors, { format: 'rgb565' });
        const baseRgb: RgbColor[] = rawPalette.map((c) => [c[0], c[1], c[2]]);
        const built = buildGlobalGifPalette(baseRgb, accentColors);
        activePalette = built.activePalette;
        globalPalette = built.globalPalette;

        const indexed = applyPalette(rgba, activePalette, 'rgb565');
        prevIndexed = new Uint8Array(indexed);

        encoder.writeFrame(indexed, frameWidth, frameHeight, {
          palette: globalPalette,
          delay: msg.delayMs,
          repeat: 0,
          dispose: 1,
          transparent: false,
        });
      } else {
        if (!prevIndexed) {
          throw new Error('Missing previous frame buffer');
        }
        const currIndexed = applyPalette(rgba, activePalette, 'rgb565');
        const delta = buildTransparentDeltaFrame(
          prevIndexed,
          currIndexed,
          GIF_TRANSPARENT_INDEX,
        );
        encoder.writeFrame(delta, frameWidth, frameHeight, {
          delay: msg.delayMs,
          dispose: 1,
          transparent: true,
          transparentIndex: GIF_TRANSPARENT_INDEX,
        });
      }

      postOut({
        type: 'frameAck',
        completedFrames: msg.frameIndex + 1,
        totalFrames,
      });
      return;
    }

    if (msg.type === 'finish') {
      if (!encoder) {
        throw new Error('GIF encoder not initialized');
      }
      encoder.finish();
      const bytes = encoder.bytes();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      encoder = null;
      prevIndexed = null;
      postOut({ type: 'done', buffer: copy.buffer }, [copy.buffer]);
    }
  } catch (err) {
    encoder = null;
    prevIndexed = null;
    postOut({
      type: 'error',
      message: err instanceof Error ? err.message : 'GIF encoding failed',
    });
  }
};
