import type { PieceType, Side } from '@/core/xiangqi';

export type PieceThemeId = 'traditional-carved' | 'simplified-modern' | 'ink-seal' | 'symbolic';

export interface PieceTheme {
  id: PieceThemeId;
  nameKey: string;
  renderMode: 'text' | 'symbolic';
  fontFamily: string;
  fontWeight?: number;
  fontSizeScale?: number;
  textYScale?: number;
  textStrokeScale?: number;
  discFill: string;
  discHighlight: string;
  discBorder: string;
  discShadow: string;
  redText: string;
  redRing: string;
  blackText: string;
  blackRing: string;
  hasDoubleRing: boolean;
  labels: Record<Side, Record<PieceType, string>>;
}

const TRADITIONAL_LABELS: Record<Side, Record<PieceType, string>> = {
  red: { k: '帥', a: '仕', b: '相', n: '傌', r: '俥', c: '炮', p: '兵' },
  black: { k: '將', a: '士', b: '象', n: '馬', r: '車', c: '砲', p: '卒' },
};

/**
 * Historical Small Seal script (小篆) labels from Shuowen Jiezi (說文解字).
 * Uses classical 馬 / 車 / 炮 / 包 forms authentic to ancient seal-script sets.
 */
const SEAL_LABELS: Record<Side, Record<PieceType, string>> = {
  red: { k: '帥', a: '仕', b: '相', n: '馬', r: '車', c: '炮', p: '兵' },
  black: { k: '將', a: '士', b: '象', n: '馬', r: '車', c: '包', p: '卒' },
};

export const PIECE_THEMES: Record<PieceThemeId, PieceTheme> = {
  'traditional-carved': {
    id: 'traditional-carved',
    nameKey: 'themes.piece.traditionalCarved',
    renderMode: 'text',
    fontFamily: '"Kaiti TC", "STKaiti", "DFKai-SB", "KaiTi", "Noto Serif TC", Georgia, serif',
    discFill: '#f7e5c0',
    discHighlight: '#fff6df',
    discBorder: '#9c713b',
    discShadow: 'rgba(38, 22, 8, 0.45)',
    redText: '#b91c1c',
    redRing: '#b91c1c',
    blackText: '#1c1917',
    blackRing: '#292524',
    hasDoubleRing: true,
    labels: TRADITIONAL_LABELS,
  },
  'simplified-modern': {
    id: 'simplified-modern',
    nameKey: 'themes.piece.simplifiedModern',
    renderMode: 'text',
    fontFamily: '"Kaiti TC", "STKaiti", "DFKai-SB", "KaiTi", "Noto Serif TC", Georgia, serif',
    discFill: '#fdfbf7',
    discHighlight: '#ffffff',
    discBorder: '#cbd5e1',
    discShadow: 'rgba(15, 23, 42, 0.32)',
    redText: '#dc2626',
    redRing: '#ef4444',
    blackText: '#0f172a',
    blackRing: '#334155',
    hasDoubleRing: false,
    labels: TRADITIONAL_LABELS,
  },
  'ink-seal': {
    id: 'ink-seal',
    nameKey: 'themes.piece.inkSeal',
    renderMode: 'text',
    fontFamily: '"Shuowen Small Seal", "Songti TC", "STSong", "Noto Serif TC", "SimSun", serif',
    fontWeight: 400,
    fontSizeScale: 1.08,
    textYScale: 0,
    textStrokeScale: 0.024,
    discFill: '#f3ead8',
    discHighlight: '#fbf6ec',
    discBorder: '#57534e',
    discShadow: 'rgba(28, 25, 23, 0.4)',
    redText: '#991b1b',
    redRing: '#991b1b',
    blackText: '#1c1917',
    blackRing: '#1c1917',
    hasDoubleRing: true,
    labels: SEAL_LABELS,
  },
  symbolic: {
    id: 'symbolic',
    nameKey: 'themes.piece.symbolic',
    renderMode: 'symbolic',
    fontFamily: 'system-ui, sans-serif',
    discFill: '#faf8f5',
    discHighlight: '#ffffff',
    discBorder: '#94a3b8',
    discShadow: 'rgba(15, 23, 42, 0.35)',
    redText: '#c81e1e',
    redRing: '#dc2626',
    blackText: '#1e293b',
    blackRing: '#334155',
    hasDoubleRing: false,
    labels: TRADITIONAL_LABELS,
  },
};

export const PIECE_THEME_LIST: PieceTheme[] = Object.values(PIECE_THEMES);
