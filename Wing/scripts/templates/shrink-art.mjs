// SPDX-License-Identifier: Apache-2.0
/**
 * Shrinks the art of a template, staged or imported, without changing what a player sees:
 *
 * 1. The style picture, `assets/style.png`, becomes a JPEG 1024 pixels wide, `assets/style.jpg` (Wing finds a game's
 *    style picture as `.png`, `.jpg` or `.webp`). It is the project's picture to draw from, and no player gets it.
 * 2. An icon (`assets/icon.png`, `assets/app-icon.png`) over 600 KB and wider than 512 pixels becomes a PNG 512 pixels
 *    wide.
 * 3. The pictures a player downloads are made smaller as Wing makes a game's at the end of a build (`slimPictures` of
 *    `server/art-weight.mjs`): an opaque picture over 300 KB becomes a JPEG of the same size, quality 0.86, and every
 *    mention of its file name in the game's text files follows it; every other PNG is written again without loss. A
 *    picture `release.json` names stays a PNG, as the stores take PNGs, and so do the icons.
 *
 * The pictures are drawn again in a headless Edge or Chrome, the browser Wing's playtests use. It changes the folder
 * it is given: run it on a staged copy or a template in the repository, never on a game in Wing's home, and run the
 * game's tests after it.
 *
 *   node Wing/scripts/templates/shrink-art.mjs <game folder>
 */
import fs from 'node:fs';
import path from 'node:path';
import { slimPictures } from '../../server/art-weight.mjs';
import { findBrowser } from '../../server/playtest.mjs';

const STYLE_WIDTH = 1024;
const STYLE_QUALITY = 0.86;
const ICON_WIDTH = 512;
const ICON_OVER_BYTES = 600 * 1024;

const [dir] = process.argv.slice(2);
if (!dir || !fs.existsSync(path.join(dir, 'wing.project.json'))) {
  console.error('Usage: node shrink-art.mjs <game folder>  (the folder holds wing.project.json)');
  process.exit(2);
}
const kb = bytes => `${Math.round(bytes / 1024)} KB`;
const executablePath = findBrowser();
if (!executablePath) throw new Error('No Edge or Chrome found: set WING_BROWSER_EXE to the browser');
const { chromium } = await import('playwright-core');
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage();
/** The picture `bytes` drawn again at most `width` wide, as `type`. */
const convert = async (bytes, { width = Infinity, type, quality }) =>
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
      {
        data: `data:image/png;base64,${bytes.toString('base64')}`,
        width: Number.isFinite(width) ? width : 1e9,
        type,
        quality
      }
    ),
    'base64'
  );

try {
  const assets = path.join(dir, 'assets');
  const style = path.join(assets, 'style.png');
  if (fs.existsSync(style)) {
    const size = fs.statSync(style).size;
    const jpeg = await convert(fs.readFileSync(style), {
      width: STYLE_WIDTH,
      type: 'image/jpeg',
      quality: STYLE_QUALITY
    });
    fs.writeFileSync(path.join(assets, 'style.jpg'), jpeg);
    fs.rmSync(style);
    console.log(`assets/style.png ${kb(size)} -> assets/style.jpg ${kb(jpeg.length)}`);
  }
  for (const name of ['icon.png', 'app-icon.png']) {
    const icon = path.join(assets, name);
    if (!fs.existsSync(icon) || fs.statSync(icon).size < ICON_OVER_BYTES) continue;
    // An icon already as small as that is left to the lossless pass below.
    if (fs.readFileSync(icon).readUInt32BE(16) <= ICON_WIDTH) continue;
    const size = fs.statSync(icon).size;
    const png = await convert(fs.readFileSync(icon), { width: ICON_WIDTH, type: 'image/png' });
    fs.writeFileSync(icon, png);
    console.log(`assets/${name} ${kb(size)} -> ${kb(png.length)}`);
  }
  const slimmed = await slimPictures(dir, (bytes, quality) => convert(bytes, { type: 'image/jpeg', quality }));
  console.log(
    `${slimmed.jpegs.length} pictures as JPEGs${slimmed.jpegs.length ? ` (${slimmed.jpegs.join(', ')})` : ''}, ${
      slimmed.recompressed
    } PNGs written again without loss: ${kb(slimmed.before)} -> ${kb(slimmed.after)}`
  );
} finally {
  await browser.close();
}
