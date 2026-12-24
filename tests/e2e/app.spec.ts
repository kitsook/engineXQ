import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const BOARD_SVG_WIDTH = 904;
const BOARD_SVG_HEIGHT = 1008;
const MARGIN_X = 68;
const MARGIN_Y = 72;
const CELL = 96;

/**
 * Clicks a specific Xiangqi intersection (file 0..8, rank 0..9) on the SVG board.
 */
async function clickSquare(page: Page, file: number, rank: number, flipped = false) {
  const board = page.locator('svg[aria-label="Chinese Chess Board"]');
  const box = await board.boundingBox();
  expect(box).not.toBeNull();
  const visualCol = flipped ? 8 - file : file;
  const visualRow = flipped ? rank : 9 - rank;
  const svgX = MARGIN_X + visualCol * CELL;
  const svgY = MARGIN_Y + visualRow * CELL;
  const clickX = box!.x + (svgX / BOARD_SVG_WIDTH) * box!.width;
  const clickY = box!.y + (svgY / BOARD_SVG_HEIGHT) * box!.height;
  await page.mouse.click(clickX, clickY);
}

test.describe('engineXQ E2E — Desktop Landscape & Mobile Portrait', () => {
  test('Desktop Landscape: HvH move, notation toggle, undo/redo, flip, and mid-game resume across reload', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // Ensure English UI for consistent assertions
    await page.getByLabel('Language').selectOption('en');
    await expect(page.getByText('Red to move')).toBeVisible();

    // Verify no horizontal overflow on desktop landscape
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);

    // Play 1. 炮二平五 (h2 -> e2: file 7, rank 2 -> file 4, rank 2)
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);

    await expect(page.getByText('炮二平五')).toBeVisible();
    await expect(page.getByText('Black to move')).toBeVisible();

    // Toggle ICCS notation -> shows h2e2, then toggle back to Traditional
    await page.getByRole('button', { name: 'ICCS', exact: true }).click();
    await expect(page.getByText('h2e2')).toBeVisible();
    await page.getByRole('button', { name: 'Traditional', exact: true }).click();
    await expect(page.getByText('炮二平五')).toBeVisible();

    // Wait for debounced IndexedDB auto-save, then reload and verify silent mid-game resume
    await page.waitForTimeout(450);
    await page.reload();
    await expect(page.getByText('炮二平五')).toBeVisible();
    await expect(page.getByText('Black to move')).toBeVisible();

    // Undo and Redo
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Ply 0')).toBeVisible();
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(page.getByText('Ply 1')).toBeVisible();

    // Board Flip button works without error
    await page.getByRole('button', { name: 'Flip' }).click();
  });

  test('Move Log preserves full branch continuation and sibling/child switchers when switching branches', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    // Main line: 1. 炮二平五 (h2->e2), 1... 馬8進7 (h9->g7)
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);
    await clickSquare(page, 7, 9);
    await clickSquare(page, 6, 7);
    await expect(page.getByText('馬8進7')).toBeVisible();

    // Go back to 1. 炮二平五 and create a branch with 3 moves:
    // 1... 砲8平5 (h7->e7), 2. 傌二進三 (h0->g2), 2... 馬2進3 (b9->c7)
    await page.getByRole('button', { name: '炮二平五' }).click();
    await clickSquare(page, 7, 7);
    await clickSquare(page, 4, 7);
    await clickSquare(page, 7, 0);
    await clickSquare(page, 6, 2);
    await clickSquare(page, 1, 9);
    await clickSquare(page, 2, 7);

    const sidePanel = page.getByTestId('side-variation-panel');
    await expect(sidePanel).toBeVisible();
    await expect(sidePanel.getByText('1.', { exact: true })).toBeVisible();
    await expect(sidePanel.getByText('...', { exact: true })).toBeVisible();
    await expect(sidePanel.getByText('2.', { exact: true })).toBeVisible();
    await expect(sidePanel.getByRole('button', { name: /砲8平5/ })).toBeVisible();
    await expect(sidePanel.getByRole('button', { name: /傌二進三/ })).toBeVisible();
    await expect(sidePanel.getByRole('button', { name: /馬2進3/ })).toBeVisible();

    // Jump away to the original main line (馬8進7)
    await page.getByRole('button', { name: '馬8進7', exact: true }).first().click();
    await expect(sidePanel).toBeHidden();

    // Switch back into the branch via the Variations switcher
    const switcher = page.getByTestId('variation-switcher');
    await expect(switcher).toBeVisible();
    await switcher.getByRole('button', { name: '砲8平5', exact: true }).click();

    // Full branch continuation MUST still be visible and clickable right away
    await expect(sidePanel).toBeVisible();
    await expect(sidePanel.getByRole('button', { name: /砲8平5/ })).toBeVisible();
    await expect(sidePanel.getByRole('button', { name: /傌二進三/ })).toBeVisible();
    await expect(sidePanel.getByRole('button', { name: /馬2進3/ })).toBeVisible();

    // Clicking the last move in the branch jumps straight to Ply 4
    await sidePanel.getByRole('button', { name: /馬2進3/ }).click();
    await expect(page.getByText('Ply 4')).toBeVisible();

    // Create a sub-branch from 砲8平5 (2. 傌八進七: b0->c2) so 砲8平5 has both sibling & child variations
    await sidePanel.getByRole('button', { name: /砲8平5/ }).click();
    await clickSquare(page, 1, 0);
    await clickSquare(page, 2, 2);
    await sidePanel.getByRole('button', { name: /砲8平5/ }).click();

    // Both sibling alternatives (馬8進7 / 砲8平5) and next-move branches (傌二進三 / 傌八進七) appear
    await expect(switcher.getByText('Alternatives at this move')).toBeVisible();
    await expect(switcher.getByText('Next move branches')).toBeVisible();
    await expect(switcher.getByRole('button', { name: '馬8進7', exact: true })).toBeVisible();
    await expect(switcher.getByRole('button', { name: '傌八進七', exact: true })).toBeVisible();

    // Row 0 (Start Position) jumps directly back before Move 1, highlights active state, and allows root branching
    const startRowBtn = page.getByTestId('move-log-start');
    await expect(startRowBtn).toBeVisible();
    await expect(startRowBtn).toHaveText('Start Position');
    await startRowBtn.click();
    await expect(page.getByText('Ply 0')).toBeVisible();
    await expect(startRowBtn).toHaveClass(/bg-amber-600/);
    await expect(sidePanel).toBeHidden();

    // Play an alternative first move (1. 相三進五: g0->e2) and return to Ply 0 via Row 0
    await clickSquare(page, 6, 0);
    await clickSquare(page, 4, 2);
    await expect(page.getByText('Ply 1')).toBeVisible();
    await expect(sidePanel).toBeVisible();
    await startRowBtn.click();
    await expect(page.getByText('Ply 0')).toBeVisible();
    await expect(sidePanel).toBeHidden();
    await expect(switcher.getByRole('button', { name: '炮二平五', exact: true })).toBeVisible();
    await expect(switcher.getByRole('button', { name: '相三進五', exact: true })).toBeVisible();
  });

  test('Mobile Portrait (390x844): fits cleanly without horizontal overflow and switches tabs', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);

    // Play a move in portrait and verify the page does NOT auto-scroll down to the move log
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);
    await expect(page.getByText('炮二平五')).toBeVisible();
    await page.waitForTimeout(150);
    const scrollAfter = await page.evaluate(() => window.scrollY);
    expect(scrollAfter).toBe(scrollBefore);

    // Switch across all 4 tabs
    await page.getByRole('button', { name: 'Analysis' }).last().click();
    await expect(page.getByRole('button', { name: 'Hint' })).toBeVisible();
    await page.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByRole('button', { name: 'Analyze Game' })).toBeVisible();
    await page.getByRole('button', { name: 'Themes' }).click();
    await expect(page.getByText('Classic Wood')).toBeVisible();
  });

  test('Trilingual UI (EN / 繁體 / 简体) translates UI chrome while keeping piece text identical', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');

    const getPieceTexts = () =>
      page.locator('svg[aria-label="Chinese Chess Board"] text[lang="en"]').allTextContents();

    await page.getByLabel('Language').selectOption('en');
    const enPieces = await getPieceTexts();
    await expect(page.getByText('Red to move')).toBeVisible();

    await page.getByLabel('Language').selectOption('zh-TW');
    await expect(page.getByText('輪到紅方走棋')).toBeVisible();
    expect(await getPieceTexts()).toEqual(enPieces);

    await page.getByLabel('Language').selectOption('zh-CN');
    await expect(page.getByText('轮到红方走棋')).toBeVisible();
    expect(await getPieceTexts()).toEqual(enPieces);
  });

  test('Human vs Machine (Wukong JS) replies automatically and supports 2-ply smart undo', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    await page.getByRole('button', { name: 'vs AI', exact: true }).click();
    // Pick Beginner for fast response
    await page.locator('select[aria-label="Difficulty"]').selectOption('beginner');

    // Play 炮二平五 as Red
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);

    // Wait for Wukong JS worker to reply (Ply 2, back to Red to move)
    await expect(page.getByText('Ply 2')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Red to move')).toBeVisible();

    // Smart undo reverts 2 plies back to Ply 0
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Ply 0')).toBeVisible();
  });

  test('Live Analysis clears stale arrows on move and AI still replies after undo + replaying same move', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    // Switch to Human vs AI (Wukong JS, Beginner) and enable Live Analysis
    await page.getByRole('button', { name: 'vs AI', exact: true }).click();
    await page.locator('select[aria-label="Difficulty"]').selectOption('beginner');
    await page.getByRole('button', { name: 'Analysis' }).first().click();

    // Wait for Live Analysis arrows to render for the initial Red position
    const arrows = page.locator('svg[aria-label="Chinese Chess Board"] g[data-board-arrow="true"]');
    await expect(arrows.first()).toBeVisible({ timeout: 10_000 });

    // Human plays 炮二平五 (h2 -> e2)
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);

    // Stale Red suggested-move arrows must clear immediately after moving
    await expect(arrows).toHaveCount(0);

    // Wait for AI reply (Ply 2, back to Red to move) and new Live Analysis arrows for Red
    await expect(page.getByText('Ply 2')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Red to move')).toBeVisible();
    await expect(arrows.first()).toBeVisible({ timeout: 10_000 });

    // Roll back via Undo (2 plies back to Ply 0)
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Ply 0')).toBeVisible();
    await expect(page.getByText('Red to move')).toBeVisible();

    // Replay the EXACT SAME move 炮二平五 (h2 -> e2) in default branch mode
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);

    // Stale arrows clear and AI opponent MUST reply again instead of stalling
    await expect(arrows).toHaveCount(0);
    await expect(page.getByText('Ply 2')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Red to move')).toBeVisible();
  });

  test('vs AI waits on loaded Black-to-move saved game and plays when AI Move is clicked', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    // Play 2 moves in 2 Players mode, then step back to ply 1 (Black to move, interior node) and save
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);
    await clickSquare(page, 7, 9);
    await clickSquare(page, 6, 7);
    await expect(page.getByText('Ply 2')).toBeVisible();

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Ply 1')).toBeVisible();
    await expect(page.getByText('Black to move')).toBeVisible();

    await page.getByRole('button', { name: 'Games / PGN' }).click();
    await page.getByPlaceholder('Game title (optional)').fill('Black Turn Midgame');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Game saved to library.')).toBeVisible();
    await expect(page.getByText('Unfinished', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();

    // Switch to vs AI (Human = Red, AI = Black, Beginner) and load the saved game
    await page.getByRole('button', { name: 'vs AI', exact: true }).click();
    await page.locator('select[aria-label="Difficulty"]').selectOption('beginner');
    await page.getByRole('button', { name: 'Games / PGN' }).click();
    await page.getByRole('button', { name: 'Load', exact: true }).first().click();

    // AI must NOT start unexpectedly; contextual AI Move button should be ready
    await page.waitForTimeout(350);
    await expect(page.getByText('Black to move')).toBeVisible();
    const aiMoveBtn = page.getByRole('button', { name: 'AI Move' });
    await expect(aiMoveBtn).toBeVisible();

    // Clicking AI Move lets Black play and returns turn to Red
    await aiMoveBtn.click();
    await expect(page.getByText('Red to move')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Ply 2')).toBeVisible();
  });

  test('AI vs AI starts playing after stepping back from a finished game', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    // Load a valid 1-move-to-checkmate position via FEN import: Red Rook b1 -> b9 delivers checkmate
    await page.getByRole('button', { name: 'Games / PGN' }).click();
    await page.getByRole('button', { name: 'Import' }).click();
    await page
      .getByPlaceholder('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1')
      .fill('3k5/R8/9/9/9/9/9/9/1R7/4K4 w - - 0 1');
    await page.getByRole('button', { name: 'Load FEN' }).click();

    // Deliver checkmate: b1 (file 1, rank 1) -> b9 (file 1, rank 9)
    await clickSquare(page, 1, 1);
    await clickSquare(page, 1, 9);
    await expect(page.getByText('Checkmate — Red wins')).toBeVisible();

    // Switch to AI vs AI (fast Beginner + 0.5s delay), step back 1 move, then click Play
    await page.getByRole('button', { name: 'AI vs AI', exact: true }).click();
    await page.locator('select[aria-label="Red Difficulty"]').selectOption('beginner');
    await page.locator('select[aria-label="Black Difficulty"]').selectOption('beginner');
    await page.locator('select[aria-label="Move delay"]').selectOption('500');

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Red to move')).toBeVisible();
    await expect(page.getByText('Ply 0')).toBeVisible();

    await page.getByRole('button', { name: 'Play', exact: true }).click();

    // AI opponents must actually play from the backed-up interior node (advancing past Ply 0)
    await expect(page.getByText('Ply 0')).toBeHidden({ timeout: 10_000 });
  });

  test('Board Editor validates positions and launches custom games', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    await page.getByRole('button', { name: 'Setup' }).click();
    await expect(page.getByText('Board Editor')).toBeVisible();
    await expect(page.getByText('Valid Xiangqi position — ready to play.')).toBeVisible();

    // Switch to Kings Only preset -> both kings on default squares (e9/e0), flagging facing generals
    await page.getByRole('button', { name: 'Kings Only' }).click();
    await expect(page.locator('input[type="text"]')).toHaveValue('4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1');
    await expect(
      page.getByText('Red and Black Generals cannot face each other directly.'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play Position' })).toBeDisabled();

    // Move Black King off file e -> valid insufficient-material position, start game from position
    await page.locator('input[type="text"]').fill('3k5/9/9/9/9/9/9/9/9/4K4 w - - 0 1');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByText('Valid Xiangqi position — ready to play.')).toBeVisible();
    await page.getByRole('button', { name: 'Play Position' }).click();
    await expect(page.getByText('Draw — Insufficient material')).toBeVisible();
  });

  test('Live Analysis & Post-Game Blunder Review render EvalBar, Multi-PV, and Accuracy', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    // Play 2 quick moves
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);
    await clickSquare(page, 7, 9);
    await clickSquare(page, 6, 7);

    // Open Analysis tab and click Hint
    await page.getByRole('button', { name: 'Analysis' }).last().click();
    await page.getByRole('button', { name: 'Hint' }).click();
    await expect(page.locator('[aria-label^="Evaluation "]')).toBeVisible({ timeout: 10_000 });

    // Open Review tab and run fast review
    await page.getByRole('button', { name: 'Review' }).click();
    await page.getByRole('button', { name: 'Analyze Game' }).click();
    await expect(page.getByText('Evaluation Graph')).toBeVisible({ timeout: 15_000 });

    // Create a side branch from ply 1 (砲8平5: h7->e7) and run branch review
    await page.getByRole('button', { name: 'Moves' }).click();
    await page.getByRole('button', { name: '炮二平五' }).click();
    await clickSquare(page, 7, 7);
    await clickSquare(page, 4, 7);
    await expect(page.getByTestId('side-variation-panel')).toBeVisible();

    await page.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByTestId('review-off-line-notice')).toBeVisible();
    await page.getByRole('button', { name: 'Analyze Branch' }).click();
    await expect(page.getByTestId('review-branch-badge')).toContainText('Branch 1... 砲8平5', {
      timeout: 15_000,
    });
    await expect(page.getByText('1... 砲8平5').last()).toBeVisible();
    await expect(page.getByTestId('eval-graph-branch-marker')).toBeVisible();
    await expect(page.getByTestId('review-off-line-notice')).toBeHidden();

    // Verify analysis & review options persist across reload
    await page.getByRole('button', { name: 'Deep', exact: true }).click();
    await page.getByRole('button', { name: 'Analysis' }).last().click();
    await page.getByLabel('Engine').last().selectOption('pikafish-wasm');
    await page.getByLabel('Candidate lines').selectOption('4');
    await page.getByRole('button', { name: 'Deep', exact: true }).click();

    await page.reload();
    await page.getByRole('button', { name: 'Analysis' }).last().click();
    await expect(page.getByLabel('Engine').last()).toHaveValue('pikafish-wasm');
    await expect(page.getByLabel('Candidate lines')).toHaveValue('4');
    await expect(page.getByRole('button', { name: 'Deep', exact: true })).toHaveClass(/text-amber-200/);

    await page.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByLabel('Engine').last()).toHaveValue('pikafish-wasm');
    await expect(page.getByRole('button', { name: 'Deep', exact: true })).toHaveClass(/text-amber-200/);
  });

  test('PWA manifest and icons are served cleanly', async ({ request }) => {
    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.ok()).toBe(true);
    const manifest = (await manifestRes.json()) as {
      short_name: string;
      display: string;
      orientation: string;
      icons: { src: string }[];
    };
    expect(manifest.short_name).toBe('engineXQ');
    expect(manifest.display).toBe('standalone');
    expect(manifest.orientation).toBe('any');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      const iconRes = await request.get(icon.src);
      expect(iconRes.ok(), `Icon ${icon.src} should return 200`).toBe(true);
    }
  });

  test('Pikafish (WASM) initializes with NNUE and plays a real reply when assets are installed', async ({
    page,
  }) => {
    const hasPikafish =
      existsSync(resolve(process.cwd(), 'public/engines/pikafish/pikafish.wasm')) &&
      existsSync(resolve(process.cwd(), 'public/engines/pikafish/pikafish.nnue'));
    test.skip(!hasPikafish, 'Pikafish WASM assets not downloaded');

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    await page.getByRole('button', { name: 'vs AI', exact: true }).click();
    await page.locator('select[aria-label="Engine"]').selectOption('pikafish-wasm');
    await page.locator('select[aria-label="Difficulty"]').selectOption('beginner');

    // Play 炮二平五 as Red
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);

    // Pikafish loads NNUE into WASM FS, initializes, and replies with Ply 2
    await expect(page.getByText('Ply 2')).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText('Red to move')).toBeVisible();
  });

  test('Fairy-Stockfish (WASM) initializes with Xiangqi NNUE, exposes Skill Level, plays a legal reply, and runs Live Analysis when assets are installed', async ({
    page,
  }) => {
    const hasFairyStockfish =
      existsSync(resolve(process.cwd(), 'public/engines/fairy-stockfish/stockfish.js')) &&
      existsSync(resolve(process.cwd(), 'public/engines/fairy-stockfish/stockfish.wasm')) &&
      existsSync(resolve(process.cwd(), 'public/engines/fairy-stockfish/stockfish.worker.js')) &&
      existsSync(
        resolve(process.cwd(), 'public/engines/fairy-stockfish/xiangqi-c07e94a5c7cb.nnue'),
      );
    test.skip(!hasFairyStockfish, 'Fairy-Stockfish WASM assets not downloaded');

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    await page.getByRole('button', { name: 'vs AI', exact: true }).click();
    await page.locator('select[aria-label="Engine"]').selectOption('fairy-stockfish-wasm');

    // Verify Custom difficulty exposes Fairy-Stockfish's Skill Level slider
    await page.locator('select[aria-label="Difficulty"]').selectOption('custom');
    await expect(page.getByLabel('Black Skill Level')).toBeVisible();

    await page.locator('select[aria-label="Difficulty"]').selectOption('beginner');

    // Play 炮二平五 (h2e2 -> h3e3) as Red
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);

    // Fairy-Stockfish loads NNUE into WASM FS, translates coordinates, and replies with Ply 2
    await expect(page.getByText('Ply 2')).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText('Red to move')).toBeVisible();

    // Switch to Live Analysis with Fairy-Stockfish (WASM) and verify Multi-PV output renders
    await page.getByRole('button', { name: 'Analysis' }).last().click();
    await page.getByLabel('Engine').last().selectOption('fairy-stockfish-wasm');
    await page.getByRole('button', { name: 'Fast', exact: true }).click();
    await page.getByRole('button', { name: 'Live Analysis' }).click();

    await expect(page.locator('button[title="Click to play this move"]').first()).toBeVisible({
      timeout: 25_000,
    });
    await expect(page.locator('[aria-label^="Evaluation "]')).toBeVisible();
  });

  test('Built-in Xiangqi Library: browse categories, Play vs AI with solution reveal, and Study master games', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    // Open dedicated Library modal
    await page.getByRole('button', { name: 'Library' }).click();
    const dialog = page.getByRole('dialog', { name: 'Xiangqi Library' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('CC BY 4.0')).toBeVisible();

    // Verify all first-level category tabs fit cleanly inside the modal on desktop without horizontal overflow
    const categoryTabs = dialog.getByTestId('library-category-tabs');
    const modalPanel = dialog.getByTestId('library-modal-panel');
    const categoryOverflow = await categoryTabs.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(categoryOverflow).toBe(false);
    const panelBox = await modalPanel.boundingBox();
    const lastTabBox = await categoryTabs.getByRole('button').last().boundingBox();
    expect(panelBox).not.toBeNull();
    expect(lastTabBox).not.toBeNull();
    expect(lastTabBox!.x + lastTabBox!.width).toBeLessThanOrEqual(panelBox!.x + panelBox!.width);

    // Switch to Endgames and start first item in Play vs AI mode (no spoilers)
    await dialog.getByRole('button', { name: /Endgames/ }).click();
    await expect(dialog.getByRole('button', { name: 'Play vs AI' }).first()).toBeVisible({
      timeout: 10_000,
    });
    await dialog.getByRole('button', { name: 'Play vs AI' }).first().click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText(/Practicing vs AI:/)).toBeVisible();
    await expect(page.getByText('Ply 0')).toBeVisible();

    // Click Load Solution to reveal reference move tree
    await page.getByRole('button', { name: /Load Solution/ }).click();
    await expect(page.getByText(/Practicing vs AI:/)).toBeHidden();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText('Ply 1')).toBeVisible();

    // Reopen Library, browse Classical Manuals (with variations), and Study a Plum Flower game
    await page.getByRole('button', { name: 'Library' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /Classical Manuals/ }).click();
    await dialog.getByLabel('Collection').selectOption('classical-meihuapu');
    await expect(
      dialog.getByTestId('library-item-list').getByText('Variations', { exact: true }).first(),
    ).toBeVisible({ timeout: 10_000 });
    await dialog.getByRole('button', { name: 'Study' }).first().click();

    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText('Ply 1')).toBeVisible();

    // Reopen Library, browse Master Games, and Study a game
    await page.getByRole('button', { name: 'Library' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /Master Games/ }).click();
    await expect(dialog.getByRole('button', { name: 'Study' }).first()).toBeVisible({
      timeout: 10_000,
    });
    await dialog.getByRole('button', { name: 'Study' }).first().click();

    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText('Ply 1')).toBeVisible();
  });

  test('Mobile Portrait (390x844): Library modal keeps headers compact in Master Games and Classical Manuals', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    await page.getByRole('button', { name: 'Library' }).click();
    const dialog = page.getByRole('dialog', { name: 'Xiangqi Library' });
    await expect(dialog).toBeVisible();

    const modalPanel = dialog.getByTestId('library-modal-panel');
    const itemList = dialog.getByTestId('library-item-list');

    // Switch to Master Games (7 collections + result & quick master filters)
    await dialog.getByRole('button', { name: /Master Games/ }).click();
    await expect(dialog.getByRole('button', { name: 'Study' }).first()).toBeVisible({
      timeout: 10_000,
    });

    // Secondary filters start collapsed on mobile so the game list gets the majority of the screen
    await expect(dialog.getByTestId('library-filters-drawer')).toBeHidden();

    const masterPanelBox = await modalPanel.boundingBox();
    const masterListBox = await itemList.boundingBox();
    expect(masterPanelBox).not.toBeNull();
    expect(masterListBox).not.toBeNull();
    expect(masterListBox!.height).toBeGreaterThanOrEqual(masterPanelBox!.height * 0.55);
    expect(masterListBox!.height).toBeGreaterThanOrEqual(380);

    // Expanding Filters reveals result & quick master filters while preserving plenty of list space
    await dialog.getByRole('button', { name: /Filters/ }).click();
    await expect(dialog.getByTestId('library-filters-drawer')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Red Win' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: '許銀川' })).toBeVisible();

    const expandedListBox = await itemList.boundingBox();
    expect(expandedListBox).not.toBeNull();
    expect(expandedListBox!.height).toBeGreaterThanOrEqual(masterPanelBox!.height * 0.45);

    // Switching collection via dropdown works cleanly
    await dialog.getByLabel('Collection').selectOption('ccpd-matches-ecco-a');
    await expect(dialog.getByRole('button', { name: 'Study' }).first()).toBeVisible({
      timeout: 10_000,
    });

    // Collapse filters and check Classical Manuals (12 treatises + chapters)
    await dialog.getByRole('button', { name: /Filters/ }).click();
    await expect(dialog.getByTestId('library-filters-drawer')).toBeHidden();
    await dialog.getByRole('button', { name: /Classical Manuals/ }).click();
    await dialog.getByLabel('Collection').selectOption('classical-meihuapu');
    await expect(dialog.getByLabel('Chapter')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Study' }).first()).toBeVisible({
      timeout: 10_000,
    });

    const classicalPanelBox = await modalPanel.boundingBox();
    const classicalListBox = await itemList.boundingBox();
    expect(classicalPanelBox).not.toBeNull();
    expect(classicalListBox).not.toBeNull();
    expect(classicalListBox!.height).toBeGreaterThanOrEqual(classicalPanelBox!.height * 0.55);

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);
  });

  test('Desktop EvalBar toggles without resizing or shifting the board and removes cleanly in MvM', async ({
    page,
  }) => {
    // Test both wide (1440x900) and width-constrained (900x800) desktop landscape viewports
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 900, height: 800 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await page.getByLabel('Language').selectOption('en');

      const board = page.locator('svg[aria-label="Chinese Chess Board"]');
      const evalBar = page.locator('[aria-label^="Evaluation "]');

      await expect(board).toBeVisible();
      await expect(evalBar).toBeHidden();
      const boxBefore = await board.boundingBox();
      expect(boxBefore).not.toBeNull();

      // Enable Live Analysis -> EvalBar appears in reserved left gutter with zero board resize/shift
      await page.getByRole('button', { name: 'Analysis' }).first().click();
      await expect(evalBar).toBeVisible({ timeout: 10_000 });

      const boxWithEval = await board.boundingBox();
      const evalBox = await evalBar.boundingBox();
      expect(boxWithEval).not.toBeNull();
      expect(evalBox).not.toBeNull();
      expect(Math.abs(boxWithEval!.width - boxBefore!.width)).toBeLessThan(1);
      expect(Math.abs(boxWithEval!.height - boxBefore!.height)).toBeLessThan(1);
      expect(Math.abs(boxWithEval!.x - boxBefore!.x)).toBeLessThan(1);
      expect(Math.abs(boxWithEval!.y - boxBefore!.y)).toBeLessThan(1);
      expect(evalBox!.x).toBeGreaterThanOrEqual(0);
      expect(Math.abs(evalBox!.height - boxWithEval!.height)).toBeLessThan(8);

      // Disable Live Analysis -> EvalBar hides and board stays pixel-identical
      await page.getByRole('button', { name: 'Analysis' }).first().click();
      await expect(evalBar).toBeHidden();
      const boxAfter = await board.boundingBox();
      expect(boxAfter).not.toBeNull();
      expect(Math.abs(boxAfter!.width - boxBefore!.width)).toBeLessThan(1);
      expect(Math.abs(boxAfter!.x - boxBefore!.x)).toBeLessThan(1);
    }

    // MvM + prior ReviewReport regression: turning Live Analysis ON shows AI-paused notice + EvalBar,
    // and turning Live Analysis OFF removes the EvalBar instead of leaving it stuck.
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    // Play 2 moves and run a fast Review so reviewReport is populated
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);
    await clickSquare(page, 7, 9);
    await clickSquare(page, 6, 7);
    await page.getByRole('button', { name: 'Review' }).click();
    await page.getByRole('button', { name: 'Analyze Game' }).click();
    await expect(page.getByText('Evaluation Graph')).toBeVisible({ timeout: 15_000 });

    // Switch to MvM (Beginner + 1s delay so Live Analysis streams candidate lines & arrows live)
    await page.getByRole('button', { name: 'AI vs AI', exact: true }).click();
    await page.locator('select[aria-label="Red Difficulty"]').selectOption('beginner');
    await page.locator('select[aria-label="Black Difficulty"]').selectOption('beginner');
    await page.locator('select[aria-label="Move delay"]').selectOption('1000');
    await page.getByRole('button', { name: 'Play', exact: true }).click();

    // Turn Live Analysis ON during active MvM playback -> live Multi-PV lines, arrows, and EvalBar MUST appear
    await page.getByRole('button', { name: 'Analysis' }).first().click();
    const evalBar = page.locator('[aria-label^="Evaluation "]');
    const arrows = page.locator('svg[aria-label="Chinese Chess Board"] g[data-board-arrow="true"]');
    await expect(evalBar).toBeVisible();
    await expect(page.getByTestId('analysis-paused-ai-notice')).toBeHidden();
    await expect(arrows.first()).toBeVisible({ timeout: 10_000 });

    // Wait for MvM to advance at least 1 ply while Live Analysis is running
    await expect(page.getByText('Ply 2')).toBeHidden({ timeout: 10_000 });

    // Turn Live Analysis OFF while MvM is playing -> EvalBar MUST be removed (not stuck!)
    await page.getByRole('button', { name: 'Stop Analysis' }).click();
    await expect(evalBar).toBeHidden();
    await expect(arrows).toHaveCount(0);

    // Pause MvM cleanly
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
  });

  test('Engine Settings clears cached WASM engine scripts & NNUE weights without touching saved games or library cache', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    // Play a move and persist a saved game so we can verify user data survives cache clearing
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);
    await page.waitForTimeout(350);

    // Seed fake cached NNUE weight in IndexedDB `weights` + engine & library entries in Cache Storage
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('enginexq-db', 1);
        req.onupgradeneeded = () => {
          const upgradeDb = req.result;
          if (!upgradeDb.objectStoreNames.contains('activeSession')) {
            upgradeDb.createObjectStore('activeSession', { keyPath: 'id' });
          }
          if (!upgradeDb.objectStoreNames.contains('savedGames')) {
            const store = upgradeDb.createObjectStore('savedGames', { keyPath: 'id' });
            store.createIndex('by-updatedAt', 'updatedAt');
          }
          if (!upgradeDb.objectStoreNames.contains('weights')) {
            upgradeDb.createObjectStore('weights', { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('weights', 'readwrite');
        tx.objectStore('weights').put({
          id: 'pikafish-nnue-test',
          data: new ArrayBuffer(2 * 1024 * 1024),
          size: 2 * 1024 * 1024,
          updatedAt: Date.now(),
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();

      const engineCache = await caches.open('enginexq-engine-assets-v1');
      await engineCache.put(
        '/engines/pikafish/pikafish.wasm',
        new Response(new Uint8Array(512 * 1024), {
          headers: { 'content-length': String(512 * 1024) },
        }),
      );

      const libCache = await caches.open('enginexq-library-v3');
      await libCache.put('/library/catalog.json', new Response('{"packs":[]}'));
    });

    // Open Engine Settings and verify Offline Engine Cache shows ~2.5 MB
    await page.getByRole('button', { name: 'Engines' }).click();
    await expect(page.getByText('Offline Engine Cache')).toBeVisible();
    await expect(page.getByText('2.5 MB')).toBeVisible();

    const clearBtn = page.getByRole('button', { name: 'Clear Engine Cache' });
    await expect(clearBtn).toBeEnabled();
    // Accept offline confirmation prompt if the test runner has no non-loopback network interface
    page.on('dialog', (dialog) => {
      void dialog.accept();
    });
    await clearBtn.click();

    await expect(
      page.getByText(
        'Engine cache cleared. WASM scripts and NNUE weights will re-download on next use.',
      ),
    ).toBeVisible();
    await expect(page.getByText('Empty', { exact: true })).toBeVisible();
    await expect(clearBtn).toBeDisabled();

    // Verify storage state directly: engine caches gone, library cache & activeSession preserved
    const storageCheck = await page.evaluate(async () => {
      const cacheNames = await caches.keys();
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('enginexq-db', 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const weightCount = await new Promise<number>((resolve, reject) => {
        const req = db.transaction('weights', 'readonly').objectStore('weights').count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const session = await new Promise<unknown>((resolve, reject) => {
        const req = db
          .transaction('activeSession', 'readonly')
          .objectStore('activeSession')
          .get('current');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return {
        hasEngineCache: cacheNames.some((n) => n.startsWith('enginexq-engine-assets-')),
        hasLibraryCache: cacheNames.includes('enginexq-library-v3'),
        weightCount,
        hasSession: Boolean(session),
      };
    });

    expect(storageCheck).toEqual({
      hasEngineCache: false,
      hasLibraryCache: true,
      weightCount: 0,
      hasSession: true,
    });
  });

  test('Engine dropdowns show relative strength emojis and tooltips (Pikafish > Fairy-Stockfish > Wukong)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    await page.getByRole('button', { name: 'vs AI', exact: true }).click();
    const engineSelect = page.locator('select[aria-label="Engine"]').first();
    const optionTexts = await engineSelect.locator('option').allTextContents();
    expect(optionTexts).toEqual([
      '🥇 Pikafish (WASM)',
      '🥈 Fairy-Stockfish (WASM)',
      '🥉 Wukong JS',
    ]);

    await expect(page.getByTestId('engine-strength-indicator')).toHaveCount(0);
    await expect(engineSelect).toHaveAttribute(
      'title',
      'Strength: Fast & Light (Pikafish > Fairy-Stockfish > Wukong)',
    );

    await engineSelect.selectOption('fairy-stockfish-wasm');
    await expect(engineSelect).toHaveAttribute(
      'title',
      'Strength: Strong (Pikafish > Fairy-Stockfish > Wukong)',
    );

    await engineSelect.selectOption('pikafish-wasm');
    await expect(engineSelect).toHaveAttribute(
      'title',
      'Strength: Strongest (Pikafish > Fairy-Stockfish > Wukong)',
    );

    // Verify Analysis and Review dropdowns also expose strength tooltips without redundant badges
    await page.getByRole('button', { name: 'Analysis' }).last().click();
    const analysisEngineSelect = page.getByLabel('Engine').last();
    await analysisEngineSelect.selectOption('pikafish-wasm');
    await expect(analysisEngineSelect).toHaveAttribute(
      'title',
      'Strength: Strongest (Pikafish > Fairy-Stockfish > Wukong)',
    );
    await expect(page.getByTestId('engine-strength-indicator')).toHaveCount(0);

    await page.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByLabel('Engine').last()).toHaveAttribute(
      'title',
      'Strength: Strongest (Pikafish > Fairy-Stockfish > Wukong)',
    );
    await expect(page.getByTestId('engine-strength-indicator')).toHaveCount(0);

    // Verify Engine Settings modal shows strength badges and ranking
    await page.getByRole('button', { name: 'Engines' }).click();
    await expect(page.getByText('Pikafish > Fairy-Stockfish > Wukong')).toBeVisible();
    await expect(page.getByText('🥇 Strongest')).toBeVisible();
    await expect(page.getByText('🥈 Strong')).toBeVisible();
    await expect(page.getByText('🥉 Fast & Light')).toBeVisible();
  });

  test('Board Editor plays move audio when placing or moving pieces and respects mute', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const types: string[] = [];
      (window as unknown as { __editorOscTypes: string[] }).__editorOscTypes = types;
      const proto = AudioContext.prototype;
      const origCreateOscillator = proto.createOscillator;
      proto.createOscillator = function (this: AudioContext) {
        const osc = origCreateOscillator.call(this);
        const origStart = osc.start.bind(osc);
        osc.start = ((when?: number) => {
          types.push(osc.type);
          return origStart(when);
        }) as typeof osc.start;
        return osc;
      };
    });

    const getWoodTapCount = () =>
      page.evaluate(
        () =>
          (window as unknown as { __editorOscTypes: string[] }).__editorOscTypes.filter(
            (t) => t === 'triangle',
          ).length,
      );

    const editorSquarePoint = async (file: number, rank: number) => {
      const board = page.locator('svg[aria-label="Board Editor"]');
      const box = await board.boundingBox();
      expect(box).not.toBeNull();
      const svgX = MARGIN_X + file * CELL;
      const svgY = MARGIN_Y + (9 - rank) * CELL;
      return {
        x: box!.x + (svgX / BOARD_SVG_WIDTH) * box!.width,
        y: box!.y + (svgY / BOARD_SVG_HEIGHT) * box!.height,
      };
    };

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    // Open Setup Board and clear to Kings Only (no move sound on preset)
    await page.getByRole('button', { name: 'Setup' }).click();
    await expect(page.locator('svg[aria-label="Board Editor"]')).toBeVisible();
    await page.getByRole('button', { name: 'Kings Only' }).click();
    expect(await getWoodTapCount()).toBe(0);

    // Place a Red Chariot (俥) on e4 -> plays move sound (2 triangle oscillators)
    await page.getByRole('button', { name: /俥/ }).click();
    const e4 = await editorSquarePoint(4, 4);
    await page.mouse.click(e4.x, e4.y);
    await expect.poll(getWoodTapCount).toBe(2);

    // Tapping same piece toggles it off -> silent
    await page.mouse.click(e4.x, e4.y);
    await page.waitForTimeout(100);
    expect(await getWoodTapCount()).toBe(2);

    // Place Red Chariot again on e4 -> plays move sound (4 triangle oscillators)
    await page.mouse.click(e4.x, e4.y);
    await expect.poll(getWoodTapCount).toBe(4);

    // Switch to Move / Drag tool and drag from e4 to e5 -> plays move sound (6 triangle oscillators)
    await page.getByRole('button', { name: 'Move / Drag' }).click();
    const e5 = await editorSquarePoint(4, 5);
    await page.mouse.move(e4.x, e4.y);
    await page.mouse.down();
    await page.mouse.move(e5.x, e5.y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(getWoodTapCount).toBe(6);

    // Erase the piece at e5 -> silent
    await page.getByRole('button', { name: 'Erase' }).click();
    await page.mouse.click(e5.x, e5.y);
    await page.waitForTimeout(100);
    expect(await getWoodTapCount()).toBe(6);

    // Close editor, mute sound, reopen editor, and verify placing is silent when muted
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByTitle('Sound On').click();
    await expect(page.getByTitle('Muted')).toBeVisible();

    await page.getByRole('button', { name: 'Setup' }).click();
    await page.getByRole('button', { name: 'Kings Only' }).click();
    await page.getByRole('button', { name: /俥/ }).click();
    await page.mouse.click(e4.x, e4.y);
    await page.waitForTimeout(100);
    expect(await getWoodTapCount()).toBe(6);
  });

  test('Export Replay Animation (GIF) generates a valid GIF89a download and preview', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');

    // Switch to 2 Players and play 2 moves: 炮二平五 then 馬8進7
    await page.getByRole('button', { name: '2 Players', exact: true }).click();
    await clickSquare(page, 7, 2);
    await clickSquare(page, 4, 2);
    await clickSquare(page, 7, 9);
    await clickSquare(page, 6, 7);
    await expect(page.getByText('Ply 2')).toBeVisible();

    // Open Saved Games modal -> Export tab
    await page.getByRole('button', { name: 'Games / PGN' }).click();
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(page.getByText('Replay Animation (GIF)')).toBeVisible();

    // Generate GIF and capture download
    const downloadPromise = page.waitForEvent('download', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Generate GIF' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/^enginexq-.*\.gif$/);
    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    const bytes = readFileSync(filePath!);
    expect(bytes.subarray(0, 6).toString('ascii')).toBe('GIF89a');
    expect(bytes[bytes.length - 1]).toBe(0x3b);
    expect(bytes.length).toBeGreaterThan(5_000);

    // Verify inline preview image renders at Compact width (452px)
    const preview = page.getByAltText('Animated game replay preview');
    await expect(preview).toBeVisible();
    await expect
      .poll(async () => preview.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBe(452);
  });

  test('PlayerBar displays grouped captured mini icons with counts, zero jitter, flip & i18n invariance', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByLabel('Language').selectOption('en');
    await page.getByRole('button', { name: '2 Players', exact: true }).click();

    const redBar = page.getByTestId('player-bar-red');
    const blackBar = page.getByTestId('player-bar-black');
    await expect(redBar).toBeVisible();
    await expect(blackBar).toBeVisible();

    // Record baseline PlayerBar heights before any capture (zero-jitter check)
    const redHeightBefore = (await redBar.boundingBox())!.height;
    const blackHeightBefore = (await blackBar.boundingBox())!.height;
    await expect(page.getByTestId('captured-pieces-red')).toHaveCount(0);
    await expect(page.getByTestId('captured-pieces-black')).toHaveCount(0);

    // 1. b2e2 (1,2 -> 4,2), 1... b9c7 (1,9 -> 2,7)
    await clickSquare(page, 1, 2);
    await clickSquare(page, 4, 2);
    await clickSquare(page, 1, 9);
    await clickSquare(page, 2, 7);

    // 2. e2e6 (4,2 -> 4,6): Red captures 1st Black Pawn (卒) -> icon shown, no count badge
    await clickSquare(page, 4, 2);
    await clickSquare(page, 4, 6);
    await expect(page.getByTestId('captured-piece-red-p')).toBeVisible();
    await expect(page.getByTestId('captured-count-red-p')).toHaveCount(0);

    // 2... a9a8 (0,9 -> 0,8), 3. e6a6 (4,6 -> 0,6): Red captures 2nd Black Pawn -> shows ×2
    await clickSquare(page, 0, 9);
    await clickSquare(page, 0, 8);
    await clickSquare(page, 4, 6);
    await clickSquare(page, 0, 6);
    await expect(page.getByTestId('captured-count-red-p')).toHaveText('×2');

    // 3... a8a6 (0,8 -> 0,6): Black captures Red Cannon (炮) -> shown in Black's bar
    await clickSquare(page, 0, 8);
    await clickSquare(page, 0, 6);
    await expect(page.getByTestId('captured-piece-black-c')).toBeVisible();
    await expect(page.getByTestId('captured-count-black-c')).toHaveCount(0);

    // 4. h2h9 (7,2 -> 7,9): Red captures Black Horse (馬) -> ordered before Pawns (n, p)
    await clickSquare(page, 7, 2);
    await clickSquare(page, 7, 9);
    const redCapturedIds = await page
      .locator('[data-testid="captured-pieces-red"] > span')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
    expect(redCapturedIds).toEqual(['captured-piece-red-n', 'captured-piece-red-p']);

    // Verify PlayerBar heights remained identical (zero layout shift)
    expect((await redBar.boundingBox())!.height).toBeCloseTo(redHeightBefore, 0);
    expect((await blackBar.boundingBox())!.height).toBeCloseTo(blackHeightBefore, 0);

    // Trilingual switch keeps mini piece SVG text identical with lang="en"
    const getMiniGlyphs = () =>
      page
        .locator('[data-testid^="captured-pieces-"] svg text[lang="en"]')
        .allTextContents();
    expect(await getMiniGlyphs()).toEqual(['炮', '馬', '卒']);
    await page.getByLabel('Language').selectOption('zh-CN');
    expect(await getMiniGlyphs()).toEqual(['炮', '馬', '卒']);
    await page.getByLabel('Language').selectOption('en');

    // Flipping board keeps captured icons attached to each player's bar
    await page.getByRole('button', { name: 'Flip' }).click();
    await expect(redBar.getByTestId('captured-count-red-p')).toHaveText('×2');
    await expect(blackBar.getByTestId('captured-piece-black-c')).toBeVisible();

    // Undo removes the Horse capture; Redo restores it
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('captured-piece-red-n')).toHaveCount(0);
    await expect(page.getByTestId('captured-count-red-p')).toHaveText('×2');
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(page.getByTestId('captured-piece-red-n')).toBeVisible();

    // Mobile portrait viewport still fits with zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('captured-piece-red-n')).toBeVisible();
    await expect(page.getByTestId('captured-count-red-p')).toHaveText('×2');
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(mobileOverflow).toBe(false);
  });
});
