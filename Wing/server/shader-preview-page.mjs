// SPDX-License-Identifier: Apache-2.0
// The page of check.mjs --preview: one shader on one picture, drawn by the engine on a clock that preview.mjs moves.
import { Bitmap, createSharedMaterial2D, Sprite } from '@egret/engine';
import { createShader2D, createShaderFilter2D, createShaderMaterial2D, prepareShaders2D } from '@egret/engine/shader2d';
import { createBrowserGame } from '@egret/engine/web/game';

const SIZE = 320;

/** A figure with a cape, soft edges and a hole, painted here so that a preview needs no picture. */
function figure() {
  const canvas = new OffscreenCanvas(256, 256),
    paint = canvas.getContext('2d');
  const shade = (x, y, r, from, to) => {
    const fill = paint.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    fill.addColorStop(0, from);
    fill.addColorStop(1, to);
    return fill;
  };
  const shape = (fill, draw) => {
    paint.beginPath();
    draw();
    paint.fillStyle = fill;
    paint.fill();
    paint.lineWidth = 5;
    paint.strokeStyle = '#2a1a2e';
    paint.lineJoin = 'round';
    paint.stroke();
  };
  shape(shade(120, 170, 110, '#e8574f', '#7c1f3b'), () => {
    paint.moveTo(104, 88);
    paint.bezierCurveTo(60, 120, 40, 190, 26, 236);
    paint.quadraticCurveTo(70, 222, 92, 240);
    paint.quadraticCurveTo(130, 222, 176, 238);
    paint.bezierCurveTo(182, 180, 170, 120, 150, 88);
  });
  shape(shade(128, 160, 56, '#5fa8d8', '#1f4a7a'), () => paint.roundRect(94, 104, 70, 96, 22));
  shape('#3b2b45', () => paint.roundRect(98, 192, 26, 50, 8));
  shape('#3b2b45', () => paint.roundRect(134, 192, 26, 50, 8));
  shape(shade(128, 66, 46, '#ffe2c2', '#d79a72'), () => paint.arc(128, 66, 40, 0, 7));
  shape('#5a3524', () => {
    paint.arc(128, 58, 42, Math.PI * 0.98, Math.PI * 2.02);
    paint.quadraticCurveTo(140, 44, 112, 46);
    paint.quadraticCurveTo(96, 50, 86, 62);
  });
  for (const x of [116, 146]) {
    paint.fillStyle = '#2a1a2e';
    paint.beginPath();
    paint.ellipse(x, 72, 4, 7, 0, 0, 7);
    paint.fill();
  }
  shape(shade(200, 110, 60, '#fff7c8', '#c9912e'), () => {
    paint.moveTo(168, 160);
    paint.lineTo(222, 34);
    paint.lineTo(236, 24);
    paint.lineTo(232, 44);
    paint.lineTo(178, 166);
    paint.closePath();
  });
  return canvas;
}
/** Soft noise that repeats, in all channels, for an extra picture nobody gave. */
function noise() {
  const size = 128,
    pixels = new Uint8Array(4 * size * size);
  const at = (x, y, cells, seed) => {
    let value = ((x % cells) * 374761393 + (y % cells) * 668265263 + seed * 144665) | 0;
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      for (let channel = 0; channel < 4; channel++) {
        let sum = 0;
        for (const [cells, part] of [
          [4, 0.5],
          [8, 0.3],
          [16, 0.2]
        ]) {
          const u = (x / size) * cells,
            v = (y / size) * cells,
            [i, j] = [Math.floor(u), Math.floor(v)],
            ease = value => value * value * (3 - 2 * value),
            [p, q] = [ease(u - i), ease(v - j)],
            a = at(i, j, cells, channel),
            b = at(i + 1, j, cells, channel),
            c = at(i, j + 1, cells, channel),
            d = at(i + 1, j + 1, cells, channel);
          sum += part * (a + (b - a) * p + (c - a) * q + (a - b - c + d) * p * q);
        }
        pixels[4 * (y * size + x) + channel] = channel === 3 ? 255 : Math.round(255 * sum);
      }
  return { size, pixels };
}

const wanted = await (await fetch('/preview.json')).json(),
  warnings = [];
const canvas = document.querySelector('canvas');
const game = await createBrowserGame({
  canvas,
  width: SIZE,
  height: SIZE,
  backend: wanted.backend,
  blendSpace: 'srgb',
  effects: true,
  pixelRatio: 2,
  autoStart: false,
  onWarning: warning =>
    warnings.push(`${warning.code} ${warning.cause?.cause?.message ?? warning.cause?.message ?? ''}`.trim()),
  onError: error => warnings.push(String(error))
});
const { scope } = game;
const flat = async paint => {
  const pixels = new Uint8Array(4 * 32 * 32);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) pixels.set([...paint(x, y), 255], 4 * (y * 32 + x));
  const node = scope.use(new Bitmap(await game.textureFromPixels(32, 32, pixels)));
  node.scaleX = node.scaleY = SIZE / 32;
  node.visible = false;
  game.stage.addChild(node);
  return node;
};
const grounds = {
  // A checkered ground with a rising light: a shader that reads the screen has something to bend.
  scene: await flat((x, y) => {
    const light = ((x >> 1) + (y >> 1)) % 2 === 0 ? 34 : 0;
    return [44 + 3 * y + light, 62 + 2 * x + light, 96 + light];
  }),
  black: await flat(() => [0, 0, 0]),
  white: await flat(() => [255, 255, 255])
};
/** What the shader is put on: the picture that was named, a white square for a shader that paints everything, a figure. */
function subject() {
  if (wanted.picture === 'white') return game.textureFromPixels(64, 64, new Uint8Array(4 * 64 * 64).fill(255));
  return wanted.picture ? game.loadTexture(wanted.picture) : game.textureFromCanvas(figure());
}
const picture = await subject(),
  holder = scope.use(new Sprite()),
  node = scope.use(new Bitmap(picture)),
  scale = Math.min(224 / node.naturalWidth, 224 / node.naturalHeight);
node.scaleX = node.scaleY = scale;
holder.x = (SIZE - node.naturalWidth * scale) / 2;
holder.y = (SIZE - node.naturalHeight * scale) / 2;
holder.sharedMaterial = createSharedMaterial2D({ filter: 'linear', mipmapFilter: 'linear' });
holder.addChild(node);
game.stage.addChild(holder);

const shader = createShader2D(wanted.shader),
  textures = {};
let soft;
for (const name of Object.keys(shader && (wanted.shader.textures ?? {}))) {
  if (wanted.textures[name]) textures[name] = await game.loadTexture(wanted.textures[name]);
  else {
    const { size, pixels } = noise();
    textures[name] = soft ??= await game.textureFromPixels(size, size, pixels);
  }
}
const given = { shader, uniforms: wanted.uniforms, ...(Object.keys(textures).length > 0 && { textures }) },
  use =
    wanted.as === 'filter'
      ? createShaderFilter2D(scope, { ...given, padding: wanted.padding })
      : createShaderMaterial2D(scope, given),
  put = yes => {
    if (wanted.as === 'filter') holder.filters = yes ? [use] : null;
    else holder.material = yes ? use : null;
  };
const [report] = await prepareShaders2D(game, [use]);

let source = 0;
game.engine.advanceTime(source);
globalThis.__preview = {
  report,
  warnings,
  async draw(time, { on, ground, uniforms }) {
    for (let left; (left = time - game.engine.clock.elapsedSeconds) > 1e-6; )
      game.engine.advanceTime((source += Math.min(left, 0.05)));
    for (const [name, value] of Object.entries(uniforms)) use.uniforms[name] = value;
    for (const [name, plane] of Object.entries(grounds)) plane.visible = name === ground;
    put(on);
    if (game.drawFrame(game.frame) === undefined) warnings.push('A frame was refused.');
    const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', { willReadFrequently: true });
    copy.drawImage(canvas, 0, 0);
    const { data, width, height } = copy.getImageData(0, 0, canvas.width, canvas.height);
    await game.host.whenIdle().catch(() => {});
    let text = '';
    for (let at = 0; at < data.length; at += 0x8000) text += String.fromCharCode(...data.subarray(at, at + 0x8000));
    return { width, height, pixels: btoa(text) };
  }
};
globalThis.__previewReady = true;
