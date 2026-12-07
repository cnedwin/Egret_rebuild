// SPDX-License-Identifier: Apache-2.0
/**
 * Shrinks the art of a staged template before it is imported: the style picture, `assets/style.png`, becomes a JPEG
 * 1024 pixels wide, `assets/style.jpg` (Wing finds a game's style picture as `.png`, `.jpg` or `.webp`), and an icon
 * (`assets/icon.png`, `assets/app-icon.png`) over 600 KB becomes a PNG 512 pixels wide. The pictures are drawn again
 * in a headless Edge or Chrome, the browser Wing's playtests use. It changes the folder it is given: run it on the
 * staged copy, never on the game in Wing's home.
 *
 *   node Wing/scripts/templates/shrink-art.mjs <staged game folder>
 */
import fs from 'node:fs';
import path from 'node:path';
import { findBrowser } from '../../server/playtest.mjs';

const STYLE_WIDTH = 1024;
const STYLE_QUALITY = 0.86;
const ICON_WIDTH = 512;
const ICON_OVER_BYTES = 600 * 1024;

const [dir] = process.argv.slice(2);
if (!dir || !fs.existsSync(path.join(dir, 'wing.project.json'))) {
  console.error('Usage: node shrink-art.mjs <staged game folder>  (the folder holds wing.project.json)');
  process.exit(2);
}
const executablePath = findBrowser();
if (!executablePath) throw new Error('No Edge or Chrome found: set WING_BROWSER_EXE to the browser');
const { chromium } = await import('playwright-core');
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage();
/** The picture `bytes` drawn again at most `width` wide, as `type`. */
const convert = async (bytes, { width, type, quality }) =>
  Buffer.from(
    await page.evaluate(
      async ({ data, width, type, quality }) => {
        const image = new Image();
        image.src = data;
        await image.decode();
        const scale = Math.min(1, width / image.naturalWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.naturalWidth * scale);
        canvas.height = Math.round(image.naturalHeight * scale);
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL(type, quality).split(',')[1];
      },
      { data: `data:image/png;base64,${bytes.toString('base64')}`, width, type, quality }
    ),
    'base64'
  );
try {
  const assets = path.join(dir, 'assets');
  const style = path.join(assets, 'style.png');
  if (fs.existsSync(style)) {
    const before = fs.statSync(style).size;
    const jpeg = await convert(fs.readFileSync(style), {
      width: STYLE_WIDTH,
      type: 'image/jpeg',
      quality: STYLE_QUALITY
    });
    fs.writeFileSync(path.join(assets, 'style.jpg'), jpeg);
    fs.rmSync(style);
    console.log(
      `assets/style.png ${Math.round(before / 1024)} KB -> assets/style.jpg ${Math.round(jpeg.length / 1024)} KB`
    );
  }
  for (const name of ['icon.png', 'app-icon.png']) {
    const icon = path.join(assets, name);
    if (!fs.existsSync(icon) || fs.statSync(icon).size < ICON_OVER_BYTES) continue;
    const before = fs.statSync(icon).size;
    const png = await convert(fs.readFileSync(icon), { width: ICON_WIDTH, type: 'image/png' });
    fs.writeFileSync(icon, png);
    console.log(`assets/${name} ${Math.round(before / 1024)} KB -> ${Math.round(png.length / 1024)} KB`);
  }
} finally {
  await browser.close();
}
