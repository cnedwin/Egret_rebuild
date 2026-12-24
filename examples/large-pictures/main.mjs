// SPDX-License-Identifier: Apache-2.0
// Draws four pictures of 2048 by 2048 and one of a single pixel in every frame, on the backend the address names:
// index.html?backend=webgpu. Verify.mjs drives the functions below; a person sees the five pictures.
import { Bitmap } from '@egret/engine';
import { createBrowserGame } from '@egret/engine/web/game';

const SIZE = 2048;
/** The four quarters of each picture, so that one drawn at half its size, or turned, is told from a right one. */
const QUARTERS = [
  [0xffff0000, 0xff00ff00, 0xff0000ff, 0xffffffff],
  [0xff102030, 0xff405060, 0xff708090, 0xffa0b0c0],
  [0xffff00ff, 0xffffff00, 0xff00ffff, 0xff808080],
  [0xff204080, 0xff804020, 0xff208040, 0xff402080]
].map(colors => colors.map(color => color >>> 0));
const DOT = 0xff33cc66;

const canvas = document.querySelector('canvas'),
  warnings = [],
  errors = [];
const game = await createBrowserGame({
  canvas,
  width: 384,
  height: 64,
  backend: new URLSearchParams(location.search).get('backend') === 'webgpu' ? 'webgpu' : 'webgl2',
  onWarning: warning => warnings.push(warning.code),
  onError: error => errors.push(String(error))
});
/** One picture whose quarters are these colors, which read as 0xAABBGGRR. */
async function picture(colors, size) {
  const words = new Uint32Array(size * size),
    half = size / 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x += size) {
      const row = y < half ? 0 : 2;
      words.fill(colors[row], y * size, y * size + half);
      words.fill(colors[row + 1], y * size + half, (y + 1) * size);
    }
  return game.scope.use(new Bitmap(await game.textureFromPixels(size, size, new Uint8Array(words.buffer))));
}
const nodes = [];
for (const [index, colors] of QUARTERS.entries()) {
  const node = await picture(colors, SIZE);
  node.scaleX = node.scaleY = 64 / SIZE;
  node.x = 64 * index;
  nodes.push(node);
}
const dot = game.scope.use(new Bitmap(await game.textureFromPixels(1, 1, new Uint8Array(Uint32Array.of(DOT).buffer))));
dot.scaleX = dot.scaleY = 64;
dot.x = 256;
nodes.push(dot);
for (const node of nodes) game.stage.addChild(node);

const copy = new OffscreenCanvas(384, 64).getContext('2d', { willReadFrequently: true });
globalThis.__pictures = {
  /** Draws a frame and reads the middle of each quarter of the five pictures, as 0xAABBGGRR; the last is the dot. */
  draw() {
    const drawn = game.drawFrame(game.frame) !== undefined;
    copy.clearRect(0, 0, 384, 64);
    copy.drawImage(canvas, 0, 0, 384, 64);
    const words = new Uint32Array(copy.getImageData(0, 0, 384, 64).data.buffer),
      at = (x, y) => words[384 * y + x];
    return {
      drawn,
      quarters: nodes.map((_node, i) => [
        at(64 * i + 16, 16),
        at(64 * i + 48, 16),
        at(64 * i + 16, 48),
        at(64 * i + 48, 48)
      ])
    };
  },
  expected: [...QUARTERS, [DOT, DOT, DOT, DOT]].map(colors => colors.map(color => color >>> 0)),
  async settle() {
    await game.host.whenIdle().catch(() => {});
  },
  status() {
    const { current, totals } = game.host.getSharedStatus().resources;
    return {
      backend: game.backend,
      loop: game.loop.state,
      host: game.host.getStatus().state,
      firstFailure: game.host.getStatus().firstFailure?.code ?? null,
      usage: game.getFrameUsage(),
      images: current.images,
      pageWriteBytes: totals.pageWriteBytes,
      warnings: warnings.slice(),
      errors: errors.slice()
    };
  },
  stop: () => game.loop.stop(),
  start: () => game.loop.start()
};
globalThis.__picturesReady = true;
