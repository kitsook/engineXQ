import { findKingSquare, makeMoveInPlace, unmakeMoveInPlace } from './board';
import {
  BOARD_FILES,
  BOARD_RANKS,
  BOARD_SIZE,
  type BoardState,
  type Move,
  type Piece,
  type Side,
  type Square,
  fileOf,
  hasCrossedRiver,
  isInPalace,
  isOnBoard,
  isOnOwnSide,
  oppositeSide,
  rankOf,
  squareOf,
} from './types';

const ORTHO_DIRS: readonly [number, number][] = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
];

const DIAG_DIRS: readonly [number, number][] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

// [legDf, legDr, destDf, destDr]
const HORSE_STEPS: readonly [number, number, number, number][] = [
  [0, 1, 1, 2],
  [0, 1, -1, 2],
  [0, -1, 1, -2],
  [0, -1, -1, -2],
  [1, 0, 2, 1],
  [1, 0, 2, -1],
  [-1, 0, -2, 1],
  [-1, 0, -2, -1],
];

/**
 * Returns true if the two Generals are on the same file with no pieces between them.
 */
export function areGeneralsFacing(state: BoardState): boolean {
  const redKing = findKingSquare(state, 'red');
  const blackKing = findKingSquare(state, 'black');
  if (redKing === -1 || blackKing === -1) return false;

  const redFile = fileOf(redKing);
  const blackFile = fileOf(blackKing);
  if (redFile !== blackFile) return false;

  const minRank = Math.min(rankOf(redKing), rankOf(blackKing));
  const maxRank = Math.max(rankOf(redKing), rankOf(blackKing));
  for (let r = minRank + 1; r < maxRank; r++) {
    if (state.squares[squareOf(redFile, r)] !== null) {
      return false;
    }
  }
  return true;
}

/**
 * Checks whether `sq` is attacked by any piece belonging to `attackerSide`.
 * Includes flying-general attack if the target square is the enemy general or checked directly.
 */
export function isSquareAttacked(state: BoardState, sq: Square, attackerSide: Side): boolean {
  const f = fileOf(sq);
  const r = rankOf(sq);
  const squares = state.squares;

  // 1. Orthogonal rays: Chariot, Cannon, and Flying General
  for (const [df, dr] of ORTHO_DIRS) {
    let cf = f + df;
    let cr = r + dr;
    let screens = 0;

    while (isOnBoard(cf, cr)) {
      const p = squares[squareOf(cf, cr)];
      if (p) {
        if (screens === 0) {
          if (p.side === attackerSide) {
            if (p.type === 'r') return true;
            // Flying general along file only (df === 0)
            if (p.type === 'k' && df === 0) return true;
            // Orthogonal adjacent General (within palace, distance 1)
            if (p.type === 'k' && Math.abs(cf - f) + Math.abs(cr - r) === 1) return true;
          }
          screens = 1;
        } else {
          // Exactly one screen piece between sq and p
          if (p.side === attackerSide && p.type === 'c') {
            return true;
          }
          break;
        }
      }
      cf += df;
      cr += dr;
    }
  }

  // 2. Horse attacks (reverse leg check: leg is adjacent to attacker horse)
  // From target (f, r), horse is at (f + destDf, r + destDr); its leg is at (f + legDf, r + legDr)
  // Wait: if horse moves (hf, hr) -> leg (hf + ldf, hr + ldr) -> dest (hf + ddf, hr + ddr),
  // then from dest (f, r): horse is at (f - ddf, r - ddr) and leg is at (f - ddf + ldf, r - ddr + ldr).
  for (const [ldf, ldr, ddf, ddr] of HORSE_STEPS) {
    const hf = f - ddf;
    const hr = r - ddr;
    if (!isOnBoard(hf, hr)) continue;
    const p = squares[squareOf(hf, hr)];
    if (p && p.side === attackerSide && p.type === 'n') {
      const legSq = squareOf(hf + ldf, hr + ldr);
      if (squares[legSq] === null) {
        return true;
      }
    }
  }

  // 3. Soldier attacks
  // A red soldier advances +1 rank, so to attack (f, r) from behind it is at (f, r - 1).
  // A black soldier advances -1 rank, so to attack (f, r) from behind it is at (f, r + 1).
  const pawnBackRank = attackerSide === 'red' ? r - 1 : r + 1;
  if (isOnBoard(f, pawnBackRank)) {
    const p = squares[squareOf(f, pawnBackRank)];
    if (p && p.side === attackerSide && p.type === 'p') {
      return true;
    }
  }
  // Sideways soldier attack is only possible if the attacking soldier has crossed the river
  if (hasCrossedRiver(r, attackerSide)) {
    for (const df of [-1, 1]) {
      const pf = f + df;
      if (isOnBoard(pf, r)) {
        const p = squares[squareOf(pf, r)];
        if (p && p.side === attackerSide && p.type === 'p') {
          return true;
        }
      }
    }
  }

  // 4. Advisor attacks (only relevant if querying non-king squares inside enemy palace)
  if (isInPalace(f, r, attackerSide)) {
    for (const [df, dr] of DIAG_DIRS) {
      const af = f + df;
      const ar = r + dr;
      if (isInPalace(af, ar, attackerSide)) {
        const p = squares[squareOf(af, ar)];
        if (p && p.side === attackerSide && p.type === 'a') {
          return true;
        }
      }
    }
  }

  // 5. Elephant attacks (only relevant if querying non-king squares on attacker's own side)
  if (isOnOwnSide(r, attackerSide)) {
    for (const [df, dr] of DIAG_DIRS) {
      const ef = f + df * 2;
      const er = r + dr * 2;
      if (isOnBoard(ef, er) && isOnOwnSide(er, attackerSide)) {
        const p = squares[squareOf(ef, er)];
        if (p && p.side === attackerSide && p.type === 'b') {
          const eyeSq = squareOf(f + df, r + dr);
          if (squares[eyeSq] === null) {
            return true;
          }
        }
      }
    }
  }

  return false;
}

export function isInCheck(state: BoardState, side: Side): boolean {
  const kingSq = findKingSquare(state, side);
  if (kingSq === -1) return false;
  return isSquareAttacked(state, kingSq, oppositeSide(side));
}

function pushMoveIfValidTarget(
  moves: Move[],
  squares: (Piece | null)[],
  from: Square,
  to: Square,
  piece: Piece,
): void {
  const target = squares[to];
  if (target === null) {
    moves.push({ from, to, piece });
  } else if (target && target.side !== piece.side) {
    moves.push({ from, to, piece, captured: target });
  }
}

export function generatePseudoLegalMoves(state: BoardState): Move[] {
  const moves: Move[] = [];
  const squares = state.squares;
  const side = state.turn;

  for (let sq = 0; sq < BOARD_SIZE; sq++) {
    const piece = squares[sq];
    if (!piece || piece.side !== side) continue;

    const f = fileOf(sq);
    const r = rankOf(sq);

    switch (piece.type) {
      case 'k': {
        for (const [df, dr] of ORTHO_DIRS) {
          const nf = f + df;
          const nr = r + dr;
          if (isInPalace(nf, nr, side)) {
            pushMoveIfValidTarget(moves, squares, sq, squareOf(nf, nr), piece);
          }
        }
        break;
      }

      case 'a': {
        for (const [df, dr] of DIAG_DIRS) {
          const nf = f + df;
          const nr = r + dr;
          if (isInPalace(nf, nr, side)) {
            pushMoveIfValidTarget(moves, squares, sq, squareOf(nf, nr), piece);
          }
        }
        break;
      }

      case 'b': {
        for (const [df, dr] of DIAG_DIRS) {
          const nf = f + df * 2;
          const nr = r + dr * 2;
          if (!isOnBoard(nf, nr) || !isOnOwnSide(nr, side)) continue;
          const eyeSq = squareOf(f + df, r + dr);
          if (squares[eyeSq] === null) {
            pushMoveIfValidTarget(moves, squares, sq, squareOf(nf, nr), piece);
          }
        }
        break;
      }

      case 'n': {
        for (const [ldf, ldr, ddf, ddr] of HORSE_STEPS) {
          const nf = f + ddf;
          const nr = r + ddr;
          if (!isOnBoard(nf, nr)) continue;
          const legSq = squareOf(f + ldf, r + ldr);
          if (squares[legSq] === null) {
            pushMoveIfValidTarget(moves, squares, sq, squareOf(nf, nr), piece);
          }
        }
        break;
      }

      case 'r': {
        for (const [df, dr] of ORTHO_DIRS) {
          let nf = f + df;
          let nr = r + dr;
          while (isOnBoard(nf, nr)) {
            const to = squareOf(nf, nr);
            const target = squares[to];
            if (target === null) {
              moves.push({ from: sq, to, piece });
            } else {
              if (target && target.side !== side) {
                moves.push({ from: sq, to, piece, captured: target });
              }
              break;
            }
            nf += df;
            nr += dr;
          }
        }
        break;
      }

      case 'c': {
        for (const [df, dr] of ORTHO_DIRS) {
          let nf = f + df;
          let nr = r + dr;
          let jumped = false;
          while (isOnBoard(nf, nr)) {
            const to = squareOf(nf, nr);
            const target = squares[to];
            if (!jumped) {
              if (target === null) {
                moves.push({ from: sq, to, piece });
              } else {
                jumped = true;
              }
            } else if (target !== null) {
              if (target && target.side !== side) {
                moves.push({ from: sq, to, piece, captured: target });
              }
              break;
            }
            nf += df;
            nr += dr;
          }
        }
        break;
      }

      case 'p': {
        const forward = side === 'red' ? 1 : -1;
        const fr = r + forward;
        if (isOnBoard(f, fr)) {
          pushMoveIfValidTarget(moves, squares, sq, squareOf(f, fr), piece);
        }
        if (hasCrossedRiver(r, side)) {
          for (const df of [-1, 1]) {
            const nf = f + df;
            if (isOnBoard(nf, r)) {
              pushMoveIfValidTarget(moves, squares, sq, squareOf(nf, r), piece);
            }
          }
        }
        break;
      }
    }
  }

  return moves;
}

/**
 * Generates all strictly legal moves for the side to move (filtering out self-check
 * and flying-general exposure).
 */
export function generateLegalMoves(state: BoardState): Move[] {
  const pseudo = generatePseudoLegalMoves(state);
  const legal: Move[] = [];
  const movingSide = state.turn;

  for (const move of pseudo) {
    const token = makeMoveInPlace(state, move);
    const illegal = isInCheck(state, movingSide);
    unmakeMoveInPlace(state, token);
    if (!illegal) {
      legal.push(move);
    }
  }

  return legal;
}

export function generateLegalMovesFrom(state: BoardState, from: Square): Move[] {
  return generateLegalMoves(state).filter((m) => m.from === from);
}

/**
 * Fast perft node counter for move-generator verification.
 */
export function perft(state: BoardState, depth: number): number {
  if (depth === 0) return 1;
  const moves = generateLegalMoves(state);
  if (depth === 1) return moves.length;

  let nodes = 0;
  for (const move of moves) {
    const token = makeMoveInPlace(state, move);
    nodes += perft(state, depth - 1);
    unmakeMoveInPlace(state, token);
  }
  return nodes;
}

export { BOARD_FILES, BOARD_RANKS };
