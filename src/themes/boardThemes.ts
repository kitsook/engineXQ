export type BoardThemeId = 'classic-wood' | 'ink-paper' | 'dark-jade' | 'tournament-flat';

export interface BoardTheme {
  id: BoardThemeId;
  nameKey: string;
  /** Preview swatch colors for theme picker */
  swatch: [string, string, string];
  /** Page/app chrome background tone */
  isDark: boolean;
  frameBg: string;
  frameBorder: string;
  boardBg: string;
  boardBgAccent: string;
  gridStroke: string;
  outerBorderStroke: string;
  riverTextColor: string;
  coordColor: string;
  lastMoveFromFill: string;
  lastMoveToStroke: string;
  selectedStroke: string;
  legalDotFill: string;
  legalCaptureRing: string;
  checkGlow: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  'classic-wood': {
    id: 'classic-wood',
    nameKey: 'themes.board.classicWood',
    swatch: ['#e7c389', '#c89452', '#5b3617'],
    isDark: false,
    frameBg: '#6d411c',
    frameBorder: '#49290e',
    boardBg: '#e8c488',
    boardBgAccent: '#dba963',
    gridStroke: '#4a2c11',
    outerBorderStroke: '#3b210b',
    riverTextColor: 'rgba(74, 44, 17, 0.72)',
    coordColor: '#f3dec0',
    lastMoveFromFill: 'rgba(217, 119, 6, 0.28)',
    lastMoveToStroke: '#b45309',
    selectedStroke: '#0284c7',
    legalDotFill: 'rgba(14, 116, 144, 0.55)',
    legalCaptureRing: 'rgba(220, 38, 38, 0.75)',
    checkGlow: '#ef4444',
  },
  'ink-paper': {
    id: 'ink-paper',
    nameKey: 'themes.board.inkPaper',
    swatch: ['#f5f0e6', '#e3dac8', '#2c2925'],
    isDark: false,
    frameBg: '#3a352f',
    frameBorder: '#24201c',
    boardBg: '#f4efe4',
    boardBgAccent: '#eae1cf',
    gridStroke: '#2f2b27',
    outerBorderStroke: '#1c1917',
    riverTextColor: 'rgba(47, 43, 39, 0.65)',
    coordColor: '#e7dfd0',
    lastMoveFromFill: 'rgba(180, 83, 9, 0.22)',
    lastMoveToStroke: '#9a3412',
    selectedStroke: '#1d4ed8',
    legalDotFill: 'rgba(30, 64, 175, 0.48)',
    legalCaptureRing: 'rgba(185, 28, 28, 0.75)',
    checkGlow: '#dc2626',
  },
  'dark-jade': {
    id: 'dark-jade',
    nameKey: 'themes.board.darkJade',
    swatch: ['#1e322e', '#142421', '#a7c4b5'],
    isDark: true,
    frameBg: '#0f1c1a',
    frameBorder: '#28453f',
    boardBg: '#1a2e2a',
    boardBgAccent: '#142522',
    gridStroke: '#83a89a',
    outerBorderStroke: '#a7c4b5',
    riverTextColor: 'rgba(167, 196, 181, 0.58)',
    coordColor: '#a7c4b5',
    lastMoveFromFill: 'rgba(245, 158, 11, 0.24)',
    lastMoveToStroke: '#f59e0b',
    selectedStroke: '#38bdf8',
    legalDotFill: 'rgba(56, 189, 248, 0.6)',
    legalCaptureRing: 'rgba(248, 113, 113, 0.85)',
    checkGlow: '#f87171',
  },
  'tournament-flat': {
    id: 'tournament-flat',
    nameKey: 'themes.board.tournamentFlat',
    swatch: ['#e8ecd7', '#cbd5b1', '#2f4832'],
    isDark: false,
    frameBg: '#2f4832',
    frameBorder: '#1f3322',
    boardBg: '#eef1e1',
    boardBgAccent: '#e2e8cf',
    gridStroke: '#2d4530',
    outerBorderStroke: '#1d3020',
    riverTextColor: 'rgba(45, 69, 48, 0.65)',
    coordColor: '#dce6cd',
    lastMoveFromFill: 'rgba(234, 179, 8, 0.34)',
    lastMoveToStroke: '#ca8a04',
    selectedStroke: '#2563eb',
    legalDotFill: 'rgba(37, 99, 235, 0.5)',
    legalCaptureRing: 'rgba(220, 38, 38, 0.8)',
    checkGlow: '#ef4444',
  },
};

export const BOARD_THEME_LIST: BoardTheme[] = Object.values(BOARD_THEMES);
