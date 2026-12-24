import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

function normalizeBasePath(raw?: string): string {
  if (!raw || raw === '/') return '/';
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

function computeFileSha256(relPath: string): string | null {
  const fullPath = resolve(process.cwd(), relPath);
  if (!existsSync(fullPath)) return null;
  return createHash('sha256').update(readFileSync(fullPath)).digest('hex');
}

const base = normalizeBasePath(process.env.VITE_BASE_PATH);
const engineNnueSha256 = {
  pikafish: computeFileSha256('public/engines/pikafish/pikafish.nnue'),
  fairyStockfish: computeFileSha256(
    'public/engines/fairy-stockfish/xiangqi-c07e94a5c7cb.nnue',
  ),
};

export default defineConfig({
  base,
  define: {
    __ENGINE_NNUE_SHA256__: JSON.stringify(engineNnueSha256),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      includeAssets: [
        'icons/icon.svg',
        'icons/icon-maskable.svg',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/icon-maskable-512.png',
        'icons/apple-touch-icon.png',
      ],
      manifest: {
        name: 'engineXQ — Chinese Chess',
        short_name: 'engineXQ',
        description:
          'Play and analyze Chinese Chess (Xiangqi) offline in your browser or as a mobile app shortcut.',
        theme_color: '#1c1917',
        background_color: '#0c0a09',
        display: 'standalone',
        orientation: 'any',
        scope: base,
        start_url: base,
        categories: ['games', 'board', 'strategy'],
        icons: [
          {
            src: `${base}icons/icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}icons/icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}icons/icon-maskable-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,json,wasm,woff2}'],
        globIgnores: ['library/**', 'engines/**'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
