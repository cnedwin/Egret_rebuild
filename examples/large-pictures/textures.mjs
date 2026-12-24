// SPDX-License-Identifier: Apache-2.0
// Prepares pictures before a frame draws them, writes part of one, draws more new pictures than one frame should
// send, and resizes a filtered shape, on the backend the address names: textures.html?backend=webgpu.
// Verify-textures.mjs drives the functions below; a person sees eight squares.
import { Bitmap, Sprite } from '@egret/engine';
import { createBrowserGame } from '@egret/engine/web/game';

const canvas = document.querySelector('canvas'),
  warnings = [],
  errors = [];
const game = await createBrowserGame({
  canvas,
  width: 512,
  height: 64,
  backend: new URLSearchParams(location.search).get('backend') === 'webgpu' ? 'webgpu' : 'webgl2',
  effects: true,
  autoStart: false,
  onWarning: warning => warnings.push(warning.code),
  onError: error => errors.push(String(error))
});
/** Pixels of one color, which reads as 0xAABBGGRR. */
const filled = (width, height, color) => new Uint8Array(new Uint32Array(width * height).fill(color >>> 0).buffer);
/** Shows a texture as the square at this place, in the place of what was there. */
const squares = new Map();
function show(place, texture, width) {
  squares.get(place)?.dispose();
  const node = game.scope.use(new Bitmap(texture));
  node.scaleX = node.scaleY = 64 / width;
  node.x = 64 * place;
  squares.set(place, node);
  game.stage.addChild(node);
}
const made = new Map();
const shape = game.scope.use(new Sprite());
shape.renderEffect = { blurRadius: 3 };
shape.x = shape.y = 8;

const copy = new OffscreenCanvas(512, 64).getContext('2d', { willReadFrequently: true });
globalThis.__textures = {
  async make(name, width, height, color) {
    made.set(name, await game.textureFromPixels(width, height, filled(width, height, color)));
  },
  async makeWritable(name, width, height, color) {
    const lease = await game.createWritableTexture(width, height);
    lease.value.write({ x: 0, y: 0, width, height }, filled(width, height, color));
    made.set(name, lease);
  },
  write: (name, x, y, width, height, color) =>
    made.get(name).value.write({ x, y, width, height }, filled(width, height, color)),
  prepare: (names, options) =>
    game.prepareTextures(
      names.map(name => made.get(name)),
      options
    ),
  show: (place, name) => show(place, made.get(name), made.get(name).value.width),
  clear() {
    for (const node of squares.values()) node.dispose();
    squares.clear();
  },
  /** A blurred square of this size; nothing at size 0. */
  blur(size) {
    shape.graphics.clear();
    if (size) shape.graphics.beginFill(0xff8040).drawRect(0, 0, size, size).endFill();
    game.stage.addChild(shape);
  },
  /** Draws a frame. Its pixels, where asked for, are 512 by 64 words of 0xAABBGGRR. */
  draw(points = [], all = false) {
    const before = game.host.getSharedStatus().resources.totals.pageWriteBytes,
      drawn = game.drawFrame(game.frame) !== undefined,
      sent = game.host.getSharedStatus().resources.totals.pageWriteBytes - before;
    copy.clearRect(0, 0, 512, 64);
    if (drawn) copy.drawImage(canvas, 0, 0, 512, 64);
    const words = new Uint32Array(copy.getImageData(0, 0, 512, 64).data.buffer);
    return { drawn, sent, colors: points.map(([x, y]) => words[512 * y + x]), ...(all && { all: [...words] }) };
  },
  settle: () => game.host.whenIdle().catch(() => {}),
  sent: () => game.host.getSharedStatus().resources.totals.pageWriteBytes,
  status: () => ({
    backend: game.backend,
    host: game.host.getStatus().state,
    textures: game.host.getTextureStatus(),
    warnings: warnings.slice(),
    errors: errors.slice()
  }),
  /** Loses the WebGL2 context and gives it back. */
  async lose() {
    const lost = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    lost.loseContext();
    await new Promise(resolve => setTimeout(resolve, 100));
    lost.restoreContext();
  },
};
globalThis.__texturesReady = true;
