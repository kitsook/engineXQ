import { describe, expect, it } from 'vitest';
import {
  MoveTree,
  buildMoveRows,
  exportPgn,
  parseIccsMove,
  parsePgn,
} from '@/core/xiangqi';

describe('MoveTree & PGN Import/Export', () => {
  it('supports branching variations, navigation, promotion, truncation, and serialization', () => {
    const tree = new MoveTree();
    const m1 = parseIccsMove(tree.getCurrentBoard(), 'h2e2')!;
    const n1 = tree.addMove(m1, 'Central Cannon');

    const m2Main = parseIccsMove(tree.getCurrentBoard(), 'h9g7')!;
    const n2Main = tree.addMove(m2Main);

    // Go back and add a variation (Same-direction Cannon: h7e7)
    tree.goBack();
    const m2Var = parseIccsMove(tree.getCurrentBoard(), 'h7e7')!;
    const n2Var = tree.addMove(m2Var, 'Same-direction Cannon');

    expect(n1.children).toEqual([n2Main.id, n2Var.id]);
    expect(tree.getMainLine().map((n) => n.iccs)).toEqual(['', 'h2e2', 'h9g7']);

    // Promote variation to main line
    tree.promoteVariation(n2Var.id);
    expect(tree.getMainLine().map((n) => n.iccs)).toEqual(['', 'h2e2', 'h7e7']);

    // Round-trip serialize/deserialize
    const serialized = tree.serialize();
    const restored = MoveTree.deserialize(serialized);
    expect(restored.getCurrentId()).toBe(tree.getCurrentId());
    expect(restored.getMainLine().map((n) => n.iccs)).toEqual(['', 'h2e2', 'h7e7']);
    expect(restored.getNode(n2Var.id)?.comment).toBe('Same-direction Cannon');

    // Truncate after n1
    restored.truncateAfter(n1.id);
    expect(restored.getNode(n1.id)?.children).toEqual([]);
    expect(restored.getCurrentId()).toBe(n1.id);
  });

  it('round-trips Chinese PGN with comments and variations', () => {
    const tree = new MoveTree();
    const addIccs = (iccs: string, comment?: string) => {
      const m = parseIccsMove(tree.getCurrentBoard(), iccs)!;
      return tree.addMove(m, comment);
    };

    addIccs('h2e2', '中炮开局');
    addIccs('h9g7');
    addIccs('h0g2');
    addIccs('i9h9');

    // Branch at ply 1 (Black's 1st move)
    tree.goToStart();
    tree.goForward();
    addIccs('h7e7', '顺炮');
    addIccs('h0g2');

    const pgn = exportPgn(tree, {
      format: 'traditional',
      headers: {
        Event: 'Test Match',
        Red: 'Player A',
        Black: 'Player B',
        Result: '1-0',
      },
    });

    expect(pgn).toContain('[Game "Chinese Chess"]');
    expect(pgn).toContain('[Event "Test Match"]');
    expect(pgn).toContain('炮二平五');
    expect(pgn).toContain('(1... 砲8平5');

    const parsed = parsePgn(pgn);
    expect(parsed.headers.Red).toBe('Player A');
    expect(parsed.headers.Result).toBe('1-0');
    expect(parsed.tree.getMainLine().map((n) => n.iccs)).toEqual([
      '',
      'h2e2',
      'h9g7',
      'h0g2',
      'i9h9',
    ]);

    // Verify variation preserved
    const firstMoveNode = parsed.tree.getMainLine()[1]!;
    expect(firstMoveNode.comment).toBe('中炮开局');
    expect(firstMoveNode.children).toHaveLength(2);
    const varFirstNode = parsed.tree.getNode(firstMoveNode.children[1]!)!;
    expect(varFirstNode.iccs).toBe('h7e7');
    expect(varFirstNode.comment).toBe('顺炮');
  });

  it('round-trips ICCS PGN with custom starting FEN (Black to move)', () => {
    const customFen = '3k5/9/9/9/9/9/9/9/3R5/5K3 b - - 0 10';
    const tree = new MoveTree(customFen);
    tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'd9e9')!);
    tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'd1d9')!);

    const pgn = exportPgn(tree, { format: 'iccs', headers: { Result: '1-0' } });
    expect(pgn).toContain(`[FEN "${customFen}"]`);
    expect(pgn).toContain('10... d9e9 11. d1d9 1-0');

    const parsed = parsePgn(pgn);
    expect(parsed.tree.getRoot().fen).toBe(customFen);
    expect(parsed.tree.getMainLine().map((n) => n.iccs)).toEqual(['', 'd9e9', 'd1d9']);
  });

  it('pairs MoveLog rows accurately when Black moves first and preserves starting move number', () => {
    // Black to move on move 10: 10. ... d9e9, 11. d1d2 e9e8, 12. d2d1
    const customFen = '3k5/9/9/9/9/9/9/9/3R5/5K3 b - - 0 10';
    const tree = new MoveTree(customFen);
    tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'd9e9')!);
    tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'd1d2')!);
    tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'e9e8')!);
    tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'd2d1')!);

    const rows = buildMoveRows(tree.getMainLine());
    expect(rows).toHaveLength(3);
    expect(rows[0]!.moveNumber).toBe(10);
    expect(rows[0]!.red).toBeUndefined();
    expect(rows[0]!.black?.iccs).toBe('d9e9');

    expect(rows[1]!.moveNumber).toBe(11);
    expect(rows[1]!.red?.iccs).toBe('d1d2');
    expect(rows[1]!.black?.iccs).toBe('e9e8');

    expect(rows[2]!.moveNumber).toBe(12);
    expect(rows[2]!.red?.iccs).toBe('d2d1');
    expect(rows[2]!.black).toBeUndefined();
  });

  it('returns the full active line including continuation moves when revisiting a branch or sub-branch', () => {
    const tree = new MoveTree();
    const play = (iccs: string) => tree.addMove(parseIccsMove(tree.getCurrentBoard(), iccs)!);

    // Main line: h2e2 -> h9g7 -> h0g2
    const n1 = play('h2e2');
    const n2Main = play('h9g7');
    play('h0g2');

    // Branch off n1: h7e7 -> h0g2 -> b9c7
    tree.goTo(n1.id);
    const n2Var = play('h7e7');
    const n3Var = play('h0g2');
    const n4Var = play('b9c7');

    // Sub-branch off n2Var: b0c2 -> b9c7
    tree.goTo(n2Var.id);
    const n3Sub = play('b0c2');
    const n4Sub = play('b9c7');

    // Jump back to main line, then re-enter branch at its entry node (n2Var)
    tree.goTo(n2Main.id);
    expect(tree.getActiveLine().map((n) => n.iccs)).toEqual(['', 'h2e2', 'h9g7', 'h0g2']);

    tree.goTo(n2Var.id);
    expect(tree.getActiveLine().map((n) => n.iccs)).toEqual([
      '',
      'h2e2',
      'h7e7',
      'h0g2',
      'b9c7',
    ]);
    expect(tree.getActiveLine().map((n) => n.id)).toEqual([
      'root',
      n1.id,
      n2Var.id,
      n3Var.id,
      n4Var.id,
    ]);

    // Stepping into sub-branch entry (n3Sub) also includes its downstream continuation (n4Sub)
    tree.goTo(n3Sub.id);
    expect(tree.getActiveLine().map((n) => n.id)).toEqual([
      'root',
      n1.id,
      n2Var.id,
      n3Sub.id,
      n4Sub.id,
    ]);

    // Paired rows for a branch slice starting on Black's 1st move: 1. ... | h7e7, 2. b0c2 | b9c7
    const branchRows = buildMoveRows(tree.getActiveLine().slice(1));
    expect(branchRows).toHaveLength(2);
    expect(branchRows[0]!.moveNumber).toBe(1);
    expect(branchRows[0]!.red).toBeUndefined();
    expect(branchRows[0]!.black?.id).toBe(n2Var.id);
    expect(branchRows[1]!.moveNumber).toBe(2);
    expect(branchRows[1]!.red?.id).toBe(n3Sub.id);
    expect(branchRows[1]!.black?.id).toBe(n4Sub.id);

    // Full-move prefixes match standard PGN numbering
    expect(tree.getMoveNumberPrefix(n1)).toBe('1.');
    expect(tree.getMoveNumberPrefix(n2Var)).toBe('1...');
    expect(tree.getMoveNumberPrefix(n3Sub)).toBe('2.');
    expect(tree.getMoveNumberPrefix(n4Sub)).toBe('2...');
  });

  it('aggregates captured pieces per side grouped by type in descending material order across undo and branches', () => {
    const tree = new MoveTree();
    const play = (iccs: string) => tree.addMove(parseIccsMove(tree.getCurrentBoard(), iccs)!);

    // Initial position has no captures
    expect(tree.getCapturedPieces()).toEqual({ red: [], black: [] });

    play('b2e2');
    play('b9c7');
    const nCapturePawn1 = play('e2e6'); // Red captures 1st Black Pawn
    expect(tree.getCapturedPieces()).toEqual({
      red: [{ type: 'p', count: 1 }],
      black: [],
    });

    play('a9a8');
    play('e6a6'); // Red captures 2nd Black Pawn
    play('a8a6'); // Black captures Red Cannon
    play('h2h9'); // Red captures Black Horse (ordered before Pawns)

    expect(tree.getCapturedPieces()).toEqual({
      red: [
        { type: 'n', count: 1 },
        { type: 'p', count: 2 },
      ],
      black: [{ type: 'c', count: 1 }],
    });

    // Undo / navigating back updates captured counts accurately
    tree.goBack();
    expect(tree.getCapturedPieces()).toEqual({
      red: [{ type: 'p', count: 2 }],
      black: [{ type: 'c', count: 1 }],
    });

    // Branching from an earlier node only counts captures on that branch's path
    tree.goTo(nCapturePawn1.id);
    play('h9g7');
    expect(tree.getCapturedPieces()).toEqual({
      red: [{ type: 'p', count: 1 }],
      black: [],
    });

    // Custom FEN starts with zero captures at root and tracks captures made from root onward
    const customTree = new MoveTree('3k5/9/9/9/9/9/9/9/3r5/3R1K3 w - - 0 1');
    expect(customTree.getCapturedPieces()).toEqual({ red: [], black: [] });
    customTree.addMove(parseIccsMove(customTree.getCurrentBoard(), 'd0d1')!);
    expect(customTree.getCapturedPieces()).toEqual({
      red: [{ type: 'r', count: 1 }],
      black: [],
    });
  });
});
