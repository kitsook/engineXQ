import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const iconsDir = resolve(process.cwd(), 'public/icons');

const targets = [
  { svg: 'icon.svg', out: 'icon-192.png', size: 192 },
  { svg: 'icon.svg', out: 'icon-512.png', size: 512 },
  { svg: 'icon-maskable.svg', out: 'icon-maskable-512.png', size: 512 },
  { svg: 'icon.svg', out: 'apple-touch-icon.png', size: 180 },
];

async function main() {
  const browser = await chromium.launch();
  try {
    for (const t of targets) {
      const svgContent = await readFile(resolve(iconsDir, t.svg), 'utf8');
      const page = await browser.newPage({
        viewport: { width: t.size, height: t.size },
        deviceScaleFactor: 1,
      });
      await page.setContent(
        `<!doctype html><html><body style="margin:0;padding:0;background:transparent;overflow:hidden;">${svgContent}</body></html>`,
      );
      await page.screenshot({
        path: resolve(iconsDir, t.out),
        omitBackground: true,
      });
      await page.close();
      console.log(`Generated public/icons/${t.out} (${t.size}x${t.size})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
