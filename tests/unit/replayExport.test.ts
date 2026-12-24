import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import { describe, expect, it } from 'vitest';
import { MoveTree, generateLegalMoves, parseFen } from '@/core/xiangqi';
import { buildReplayFilename, formatFileSize } from '@/export/replayExporter';
import {
  GIF_TRANSPARENT_INDEX,
  REPLAY_END_HOLD_MS,
  REPLAY_SPEED_MS,
  REPLAY_START_HOLD_MS,
  buildGlobalGifPalette,
  buildReplayTimeline,
  buildTransparentDeltaFrame,
  computeDirtyRect,
  extractSubRectRgba,
} from '@/export/replayTimeline';

function playIccs(tree: MoveTree, iccs: string): void {
  const board = tree.getCurrentBoard();
  const legal = generateLegalMoves(board);
  const move = legal.find((m) => {
    const f1 = String.fromCharCode(97 + (m.from % 9));
    const r1 = Math.floor(m.from / 9);
    const f2 = String.fromCharCode(97 + (m.to % 9));
    const r2 = Math.floor(m.to / 9);
    return `${f1}${r1}${f2}${r2}` === iccs;
  });
  if (!move) {
    throw new Error(`Illegal move ${iccs} from ${tree.getCurrentNode().fen}`);
  }
  tree.addMove(move);
}

describe('replayTimeline & GIF helpers', () => {
  it('builds N+1 frames for a standard opening sequence with expected delays and labels', () => {
    const tree = new MoveTree();
    playIccs(tree, 'h2e2'); // 炮二平五
    playIccs(tree, 'h9g7'); // 馬8進7
    playIccs(tree, 'h0g2'); // 傌二進三

    const frames = buildReplayTimeline({
      tree,
      currentNodeId: tree.getCurrentId(),
      range: 'full',
      notationFormat: 'traditional',
      speed: 'normal',
    });

    expect(frames).toHaveLength(4);
    expect(frames[0]!.isStart).toBe(true);
    expect(frames[0]!.isEnd).toBe(false);
    expect(frames[0]!.lastMove).toBeNull();
    expect(frames[0]!.delayMs).toBe(REPLAY_START_HOLD_MS);
    expect(frames[0]!.moveLabel).toBe('');

    expect(frames[1]!.moveNumberPrefix).toBe('1.');
    expect(frames[1]!.moveLabel).toBe('炮二平五');
    expect(frames[1]!.delayMs).toBe(REPLAY_SPEED_MS.normal);

    expect(frames[2]!.moveNumberPrefix).toBe('1...');
    expect(frames[2]!.moveLabel).toBe('馬8進7');

    expect(frames[3]!.isEnd).toBe(true);
    expect(frames[3]!.delayMs).toBe(REPLAY_END_HOLD_MS);
    expect(frames[3]!.resultText).toBeNull();
  });

  it('supports ICCS notation, custom Black-to-move FENs, variations, and partial range', () => {
    // Custom mid-game position with Black to move on full move 10
    const customFen = '4k4/9/9/9/9/9/9/9/4R4/4K4 b - - 0 10';
    const tree = new MoveTree(customFen);
    playIccs(tree, 'e9d9'); // 10... Black king left
    const branchParentId = tree.getCurrentId();
    playIccs(tree, 'e1d1'); // 11. Main line Red rook left

    // Create side variation at move 11
    tree.goTo(branchParentId);
    playIccs(tree, 'e1f1'); // 11. Variation Red rook right
    const varNode1Id = tree.getCurrentId();
    playIccs(tree, 'd9d8'); // 11... Black king down (avoids flying general on e-file)

    // Export full active variation from varNode1Id
    const fullVarFrames = buildReplayTimeline({
      tree,
      currentNodeId: varNode1Id,
      range: 'full',
      notationFormat: 'iccs',
      speed: 'fast',
    });
    expect(fullVarFrames).toHaveLength(4);
    expect(fullVarFrames[1]!.moveNumberPrefix).toBe('10...');
    expect(fullVarFrames[1]!.moveLabel).toBe('e9d9');
    expect(fullVarFrames[2]!.moveNumberPrefix).toBe('11.');
    expect(fullVarFrames[2]!.moveLabel).toBe('e1f1');
    expect(fullVarFrames[3]!.moveNumberPrefix).toBe('11...');
    expect(fullVarFrames[3]!.moveLabel).toBe('d9d8');

    // Export partial range stopping at varNode1Id
    const partialFrames = buildReplayTimeline({
      tree,
      currentNodeId: varNode1Id,
      range: 'toCurrent',
      notationFormat: 'iccs',
      speed: 'slow',
    });
    expect(partialFrames).toHaveLength(3);
    expect(partialFrames[2]!.moveLabel).toBe('e1f1');
    expect(partialFrames[2]!.isEnd).toBe(true);
  });

  it('detects check and terminal checkmate result on the final frame', () => {
    // Double-rook ladder mate in 1: Red R at b8 seals rank 8, R at a7 delivers mate via a7a9#
    const mateInOneFen = '4k4/1R7/R8/9/9/9/9/9/9/3K5 w - - 0 1';
    const board = parseFen(mateInOneFen);
    expect(board.turn).toBe('red');

    const tree = new MoveTree(mateInOneFen);
    playIccs(tree, 'a7a9');

    const frames = buildReplayTimeline({
      tree,
      currentNodeId: tree.getCurrentId(),
      range: 'full',
      notationFormat: 'traditional',
      speed: 'normal',
    });

    expect(frames).toHaveLength(2);
    expect(frames[0]!.inCheckSide).toBeNull();
    expect(frames[1]!.inCheckSide).toBe('black');
    expect(frames[1]!.resultText).toBe('1-0');
  });

  it('computes tight dirty rectangles and extracts sub-rectangle RGBA data', () => {
    const w = 4;
    const h = 4;
    const a = new Uint8Array(w * h * 4).fill(10);
    const b = new Uint8Array(a);

    expect(computeDirtyRect(a, b, w, h)).toBeNull();

    // Change pixels (1, 1) and (2, 3)
    const setPx = (buf: Uint8Array, x: number, y: number, r: number) => {
      const i = (y * w + x) * 4;
      buf[i] = r;
      buf[i + 1] = 20;
      buf[i + 2] = 30;
      buf[i + 3] = 255;
    };
    setPx(b, 1, 1, 200);
    setPx(b, 2, 3, 250);

    const rect = computeDirtyRect(a, b, w, h);
    expect(rect).toEqual({ x: 1, y: 1, width: 2, height: 3 });

    const sub = extractSubRectRgba(b, w, rect!);
    expect(sub.length).toBe(2 * 3 * 4);
    expect(sub[0]).toBe(200);
    // Bottom-right pixel of 2x3 rect is (1, 2) -> index (2*2 + 1)*4 = 20
    expect(sub[20]).toBe(250);
  });

  it('builds a 256-entry global palette with slot 255 reserved and encodes transparent delta frames', () => {
    const basePalette: [number, number, number][] = [
      [200, 160, 100],
      [40, 20, 10],
    ];
    const accents: [number, number, number][] = [
      [220, 38, 38],
      [40, 20, 10], // duplicate should be deduped
    ];

    const { activePalette, globalPalette } = buildGlobalGifPalette(basePalette, accents);
    expect(activePalette).toHaveLength(3);
    expect(globalPalette).toHaveLength(256);
    expect(globalPalette[GIF_TRANSPARENT_INDEX]).toEqual([0, 0, 0]);

    const prev = new Uint8Array([0, 1, 2, 1]);
    const curr = new Uint8Array([0, 2, 2, 0]);
    const delta = buildTransparentDeltaFrame(prev, curr, GIF_TRANSPARENT_INDEX);
    expect(Array.from(delta)).toEqual([GIF_TRANSPARENT_INDEX, 2, GIF_TRANSPARENT_INDEX, 0]);
    expect(Array.from(prev)).toEqual([0, 2, 2, 0]);
  });

  it('encodes multi-frame GIF89a bytes via gifenc with global palette + transparent delta', () => {
    const width = 8;
    const height = 8;
    const frame0 = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      frame0[i * 4] = 220;
      frame0[i * 4 + 1] = 180;
      frame0[i * 4 + 2] = 120;
      frame0[i * 4 + 3] = 255;
    }

    const frame1 = new Uint8Array(frame0);
    // Paint a 2x2 red square in frame 1
    for (let y = 2; y < 4; y++) {
      for (let x = 2; x < 4; x++) {
        const idx = (y * width + x) * 4;
        frame1[idx] = 200;
        frame1[idx + 1] = 20;
        frame1[idx + 2] = 20;
      }
    }

    const raw = quantize(frame0, 240, { format: 'rgb565' }).map(
      (c) => [c[0], c[1], c[2]] as [number, number, number],
    );
    const { activePalette, globalPalette } = buildGlobalGifPalette(raw, [[200, 20, 20]]);

    const idx0 = applyPalette(frame0, activePalette, 'rgb565');
    const prev = new Uint8Array(idx0);
    const idx1 = applyPalette(frame1, activePalette, 'rgb565');
    const delta1 = buildTransparentDeltaFrame(prev, idx1, GIF_TRANSPARENT_INDEX);

    const enc = GIFEncoder();
    enc.writeFrame(idx0, width, height, {
      palette: globalPalette,
      delay: 1000,
      repeat: 0,
      dispose: 1,
      transparent: false,
    });
    enc.writeFrame(delta1, width, height, {
      delay: 2500,
      dispose: 1,
      transparent: true,
      transparentIndex: GIF_TRANSPARENT_INDEX,
    });
    enc.finish();

    const bytes = enc.bytes();
    const header = String.fromCharCode(...bytes.subarray(0, 6));
    expect(header).toBe('GIF89a');
    expect(bytes[bytes.length - 1]).toBe(0x3b);
    expect(bytes.length).toBeGreaterThan(800);
  });

  it('formats filenames and file sizes cleanly', () => {
    expect(buildReplayFilename('Wuyang Cup: Round 1', 'Red', 'Black')).toMatch(
      /^enginexq-Wuyang_Cup_Round_1-\d{4}-\d{2}-\d{2}\.gif$/,
    );
    expect(buildReplayFilename('', '許銀川', '呂欽')).toMatch(
      /^enginexq-許銀川-vs-呂欽-\d{4}-\d{2}-\d{2}\.gif$/,
    );
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(42 * 1024)).toBe('42 KB');
    expect(formatFileSize(1.5 * 1024 * 1024)).toBe('1.50 MB');
  });
});
