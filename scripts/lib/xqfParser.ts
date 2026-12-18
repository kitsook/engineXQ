/**
 * Clean-room TypeScript parser for the public Xiangqi XQF binary file format (v1–v18).
 * Extracts metadata, starting FEN, and branching ICCS move tree (stripping commentary).
 */

import { toIccsSquare } from '../../src/core/xiangqi/notation.ts';
import type { PieceType, Side } from '../../src/core/xiangqi/types.ts';

export interface XqfMoveNode {
  iccs: string;
  children: XqfMoveNode[];
}

export interface ParsedXqfGame {
  version: number;
  title: string;
  event: string;
  red: string;
  black: string;
  result: string;
  initialFen: string;
  firstTurn: Side;
  rootMoves: XqfMoveNode[];
}

interface XqfKeys {
  keyXY: number;
  keyXYf: number;
  keyXYt: number;
  keyRmkSize: number;
  f32Keys: Uint8Array;
}

const gbkDecoder = new TextDecoder('gb18030');

// Standard XQF 32-piece slot order: 16 Red pieces followed by 16 Black pieces
const SLOT_PIECES: { side: Side; type: PieceType; fenChar: string }[] = [
  // Red (indices 0..15): R N B A K A B N R C C P P P P P
  { side: 'red', type: 'rook', fenChar: 'R' },
  { side: 'red', type: 'horse', fenChar: 'N' },
  { side: 'red', type: 'elephant', fenChar: 'B' },
  { side: 'red', type: 'advisor', fenChar: 'A' },
  { side: 'red', type: 'king', fenChar: 'K' },
  { side: 'red', type: 'advisor', fenChar: 'A' },
  { side: 'red', type: 'elephant', fenChar: 'B' },
  { side: 'red', type: 'horse', fenChar: 'N' },
  { side: 'red', type: 'rook', fenChar: 'R' },
  { side: 'red', type: 'cannon', fenChar: 'C' },
  { side: 'red', type: 'cannon', fenChar: 'C' },
  { side: 'red', type: 'pawn', fenChar: 'P' },
  { side: 'red', type: 'pawn', fenChar: 'P' },
  { side: 'red', type: 'pawn', fenChar: 'P' },
  { side: 'red', type: 'pawn', fenChar: 'P' },
  { side: 'red', type: 'pawn', fenChar: 'P' },
  // Black (indices 16..31): r n b a k a b n r c c p p p p p
  { side: 'black', type: 'rook', fenChar: 'r' },
  { side: 'black', type: 'horse', fenChar: 'n' },
  { side: 'black', type: 'elephant', fenChar: 'b' },
  { side: 'black', type: 'advisor', fenChar: 'a' },
  { side: 'black', type: 'king', fenChar: 'k' },
  { side: 'black', type: 'advisor', fenChar: 'a' },
  { side: 'black', type: 'elephant', fenChar: 'b' },
  { side: 'black', type: 'horse', fenChar: 'n' },
  { side: 'black', type: 'rook', fenChar: 'r' },
  { side: 'black', type: 'cannon', fenChar: 'c' },
  { side: 'black', type: 'cannon', fenChar: 'c' },
  { side: 'black', type: 'pawn', fenChar: 'p' },
  { side: 'black', type: 'pawn', fenChar: 'p' },
  { side: 'black', type: 'pawn', fenChar: 'p' },
  { side: 'black', type: 'pawn', fenChar: 'p' },
  { side: 'black', type: 'pawn', fenChar: 'p' },
];

const COPYRIGHT_KEY_STR = '[(C) Copyright Mr. Dong Shiwei.]';

function polyByte(k: number): number {
  const b = k & 0xff;
  return ((((((b * b) * 3 + 9) * 3 + 8) * 2 + 1) * 3 + 8) & 0xff);
}

function deriveKeys(buf: Uint8Array): XqfKeys {
  const keyMask = buf[3]!;
  const keyOrA = buf[8]!;
  const keyOrB = buf[9]!;
  const keyOrC = buf[10]!;
  const keyOrD = buf[11]!;
  const keysSum = buf[12]!;
  const headKeyXY = buf[13]!;
  const headKeyXYf = buf[14]!;
  const headKeyXYt = buf[15]!;

  const keyXY = (polyByte(headKeyXY) * headKeyXY) & 0xff;
  const keyXYf = (polyByte(headKeyXYf) * keyXY) & 0xff;
  const keyXYt = (polyByte(headKeyXYt) * keyXYf) & 0xff;
  const keyRmkSize = ((keysSum * 256 + headKeyXY) % 32000) + 767;

  const fKeyBytes = [
    (keysSum & keyMask) | keyOrA,
    (headKeyXY & keyMask) | keyOrB,
    (headKeyXYf & keyMask) | keyOrC,
    (headKeyXYt & keyMask) | keyOrD,
  ];

  const f32Keys = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    f32Keys[i] = (COPYRIGHT_KEY_STR.charCodeAt(i) & fKeyBytes[i % 4]!) & 0xff;
  }

  return { keyXY, keyXYf, keyXYt, keyRmkSize, f32Keys };
}

function readPascalString(buf: Uint8Array, offset: number, maxLen: number): string {
  if (offset >= buf.length) return '';
  const len = Math.min(buf[offset]!, maxLen);
  if (len === 0) return '';
  const slice = buf.subarray(offset + 1, Math.min(buf.length, offset + 1 + len));
  return gbkDecoder.decode(slice).replace(/\0/g, '').replace(/\s+/g, ' ').trim();
}

function buildFenFromGrid(grid: (string | null)[], turn: Side): string {
  const ranks: string[] = [];
  for (let rank = 9; rank >= 0; rank--) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < 9; file++) {
      const ch = grid[rank * 9 + file];
      if (!ch) {
        empty++;
      } else {
        if (empty > 0) {
          row += String(empty);
          empty = 0;
        }
        row += ch;
      }
    }
    if (empty > 0) row += String(empty);
    ranks.push(row);
  }
  return `${ranks.join('/')} ${turn === 'red' ? 'w' : 'b'} - - 0 1`;
}

function decodeCoordToSquare(val: number): number | null {
  if (val < 0 || val >= 90) return null;
  const file = Math.floor(val / 10);
  const rank = val % 10;
  if (file < 0 || file > 8 || rank < 0 || rank > 9) return null;
  return rank * 9 + file;
}

function mapResultByte(code: number): string {
  if (code === 1) return '1-0';
  if (code === 2) return '0-1';
  if (code === 3 || code === 4) return '1/2-1/2';
  return '*';
}

/**
 * Parses a binary XQF buffer (v1–v18) into a starting FEN and branching ICCS move tree.
 */
export function parseXqf(rawBuf: Uint8Array): ParsedXqfGame {
  if (rawBuf.length < 1024 || rawBuf[0] !== 0x58 || rawBuf[1] !== 0x51) {
    throw new Error('Invalid XQF signature');
  }

  const version = rawBuf[2]!;
  const encrypted = version >= 11;
  const keys = encrypted ? deriveKeys(rawBuf) : null;

  // Decode 32 starting piece slots (header bytes 0x10..0x2F)
  const pieceBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    pieceBytes[i] = rawBuf[0x10 + i]!;
  }

  const slotPositions = new Uint8Array(32);
  if (!encrypted || !keys) {
    slotPositions.set(pieceBytes);
  } else {
    for (let i = 0; i < 32; i++) {
      const targetSlot = (i + keys.keyXY + 1) & 31;
      slotPositions[targetSlot] = (pieceBytes[i]! - keys.keyXY) & 0xff;
    }
  }

  // Place pieces on 9x10 board (sq = rank * 9 + file)
  const grid: (string | null)[] = Array.from({ length: 90 }, () => null);
  for (let i = 0; i < 32; i++) {
    const sq = decodeCoordToSquare(slotPositions[i]!);
    if (sq !== null) {
      grid[sq] = SLOT_PIECES[i]!.fenChar;
    }
  }

  // Header metadata fields
  const result = mapResultByte(rawBuf[0x33]!);
  const title = readPascalString(rawBuf, 0x50, 63);
  const event = readPascalString(rawBuf, 0xd0, 63);
  const red = readPascalString(rawBuf, 0x170, 15);
  const black = readPascalString(rawBuf, 0x180, 15);

  // Decrypt move data payload (bytes 0x400..end)
  const payload = new Uint8Array(rawBuf.length - 1024);
  if (!encrypted || !keys) {
    payload.set(rawBuf.subarray(1024));
  } else {
    for (let i = 0; i < payload.length; i++) {
      const fileOffset = 1024 + i;
      payload[i] = (rawBuf[fileOffset]! - keys.f32Keys[fileOffset & 31]!) & 0xff;
    }
  }

  let cursor = 0;

  function readUint32LE(): number {
    if (cursor + 4 > payload.length) return 0;
    const v =
      (payload[cursor]! |
        (payload[cursor + 1]! << 8) |
        (payload[cursor + 2]! << 16) |
        (payload[cursor + 3]! << 24)) >>>
      0;
    cursor += 4;
    return v;
  }

  function readNodeRaw(): {
    fromByte: number;
    toByte: number;
    hasChild: boolean;
    hasSibling: boolean;
  } | null {
    if (cursor + 4 > payload.length) return null;
    const b0 = payload[cursor]!;
    const b1 = payload[cursor + 1]!;
    const b2 = payload[cursor + 2]!;
    cursor += 4; // skip b3 (reserved/checksum)

    let hasChild = false;
    let hasSibling = false;
    let hasComment = false;

    if (version <= 10) {
      hasChild = (b2 & 0xf0) !== 0;
      hasSibling = (b2 & 0x0f) !== 0;
      hasComment = true; // v10 always writes a 4-byte comment length (0 if empty)
    } else {
      hasChild = (b2 & 0x80) !== 0;
      hasSibling = (b2 & 0x40) !== 0;
      hasComment = (b2 & 0x20) !== 0;
    }

    if (hasComment) {
      const rawLen = readUint32LE();
      const commentLen =
        version <= 10 ? rawLen : (rawLen - (keys ? keys.keyRmkSize : 0)) >>> 0;
      if (commentLen > 0 && commentLen <= payload.length - cursor) {
        cursor += commentLen; // intentionally skip modern commentary
      } else if (commentLen > payload.length - cursor) {
        cursor = payload.length;
      }
    }

    const fromByte = encrypted && keys ? (b0 - 24 - keys.keyXYf) & 0xff : (b0 - 24) & 0xff;
    const toByte = encrypted && keys ? (b1 - 32 - keys.keyXYt) & 0xff : (b1 - 32) & 0xff;

    return { fromByte, toByte, hasChild, hasSibling };
  }

  // First node in XQF stream is always the root position header node
  const rootRaw = readNodeRaw();
  const rootMoves: XqfMoveNode[] = [];

  function readSiblingList(): XqfMoveNode[] {
    const list: XqfMoveNode[] = [];
    let guard = 0;
    while (guard++ < 4096) {
      const raw = readNodeRaw();
      if (!raw) break;

      const fromSq = decodeCoordToSquare(raw.fromByte);
      const toSq = decodeCoordToSquare(raw.toByte);
      const iccs =
        fromSq !== null && toSq !== null ? `${toIccsSquare(fromSq)}${toIccsSquare(toSq)}` : '';

      const children = raw.hasChild ? readSiblingList() : [];
      if (iccs) {
        list.push({ iccs, children });
      }
      if (!raw.hasSibling) break;
    }
    return list;
  }

  if (rootRaw && rootRaw.hasChild) {
    rootMoves.push(...readSiblingList());
  }

  // Infer side to move from the first move's starting piece (most reliable across all XQF versions)
  let firstTurn: Side = 'red';
  if (rootMoves.length > 0) {
    const firstIccs = rootMoves[0]!.iccs;
    const file = firstIccs.charCodeAt(0) - 97;
    const rank = Number.parseInt(firstIccs[1]!, 10);
    const sq = rank * 9 + file;
    const ch = grid[sq];
    if (ch && ch === ch.toLowerCase()) {
      firstTurn = 'black';
    }
  }

  const initialFen = buildFenFromGrid(grid, firstTurn);

  return {
    version,
    title,
    event,
    red,
    black,
    result,
    initialFen,
    firstTurn,
    rootMoves,
  };
}
