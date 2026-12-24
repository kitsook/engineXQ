import huiwenMinchoUrl from '@/assets/fonts/huiwen-mincho-xiangqi.woff2';
import masafontRiverUrl from '@/assets/fonts/masafont-river-bold.woff2';
import xiangqiBrushUrl from '@/assets/fonts/xiangqi-brush-bold.woff2';

export interface InlinedFontCss {
  riverCss: string;
  pieceCssByTheme: {
    'traditional-carved': string;
    'ink-seal': string;
  };
}

let cachedPromise: Promise<InlinedFontCss> | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function fetchFontAsDataUri(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch bundled font (${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  return `data:font/woff2;base64,${arrayBufferToBase64(buffer)}`;
}

function buildFontFaceRule(family: string, weight: number, dataUri: string): string {
  return `@font-face{font-family:'${family}';src:url(${dataUri}) format('woff2');font-weight:${weight};font-style:normal;}`;
}

/**
 * Fetches and base64-inlines EngineXQ's 3 bundled `.woff2` calligraphy fonts once per session
 * so SVG sprites rasterized into `<canvas>` preserve exact river & piece typography offline.
 */
export function getInlineFontCss(): Promise<InlinedFontCss> {
  if (!cachedPromise) {
    cachedPromise = (async () => {
      if (typeof document !== 'undefined' && 'fonts' in document) {
        await document.fonts.ready;
      }

      const [masaUri, brushUri, huiwenUri] = await Promise.all([
        fetchFontAsDataUri(masafontRiverUrl),
        fetchFontAsDataUri(xiangqiBrushUrl),
        fetchFontAsDataUri(huiwenMinchoUrl),
      ]);

      return {
        riverCss: buildFontFaceRule('MasaFont', 700, masaUri),
        pieceCssByTheme: {
          'traditional-carved': buildFontFaceRule('Xiangqi Brush', 700, brushUri),
          'ink-seal': buildFontFaceRule('Huiwen Mincho', 400, huiwenUri),
        },
      };
    })().catch((err) => {
      cachedPromise = null;
      throw err;
    });
  }
  return cachedPromise;
}
