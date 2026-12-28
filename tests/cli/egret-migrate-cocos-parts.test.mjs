// SPDX-License-Identifier: Apache-2.0
// Particles, masks and drawn sounds that a game from Cocos Creator 3.8 is given, made by the kit on a genuine engine, stage
// and pointer input. tests/fixtures/migrate-cocos/parts.json holds what Cocos 3.8.8 did in a browser: how many particles were
// out in every frame, where each of them stood in every tenth one and in what colour, by the same chance numbers as here; and
// at which points a finger met what a mask held. It holds as well how far the two pictures of a case were from each other: no
// test here draws a pixel.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as egret from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createSkinUi } from '@egret/engine/web/skin';
import { SINGLE_FILE_ENTRIES, STUDIO_ENTRIES, workspaceModules } from '../../tools/pack-single-file.mjs';
import { host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  kit = path.join(root, 'tools/egret-migrate/rewrite/kit-cocos'),
  measured = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/migrate-cocos/parts.json'), 'utf8'));

// A project in small: the files of the kit, and the engine under the name that they know.
const project = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-parts-'));
after(() => fs.rmSync(project, { recursive: true, force: true }));
const put = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), text);
  },
  load = name => import(pathToFileURL(path.join(project, name)).href),
  from = name => JSON.stringify(import.meta.resolve(name)),
  sources = fs.readdirSync(kit).map(name => [name, fs.readFileSync(path.join(kit, name), 'utf8')]);
put('package.json', '{ "type": "module" }');
put('node_modules/@egret/2d/package.json', '{ "name": "@egret/2d", "type": "module", "exports": "./index.mjs" }');
put(
  'node_modules/@egret/2d/index.mjs',
  `import * as shading from ${from('@egret/engine/shader2d')};
export * from ${from('@egret/engine')};
export { encodeWav } from ${from('@egret/engine/kit')};
export const { createShader2D } = shading;
/** The materials and filters that there are, with what each was made of. */
export const uses = new Map();
const kept = make => (scope, options) => {
  const use = make(scope, options),
    { dispose } = use;
  uses.set(use, options);
  use.dispose = () => {
    uses.delete(use);
    dispose();
  };
  return use;
};
export const createShaderMaterial2D = kept(shading.createShaderMaterial2D);
export const createShaderFilter2D = kept(shading.createShaderFilter2D);
/** Without a graphics card it is the game of a test that says what becomes of shaders. */
export const prepareShaders2D = (game, all) => game.prepare(all);
`
);
put(
  'page.mjs',
  `/** What says the next chance number. */
export const chance = { next: globalThis.Math.random };
export const Math = Object.create(globalThis.Math, { random: { value: () => chance.next() } });
/** Those that hear of a finger before the game does. */
export const hearers = new Set();
export const window = {
  addEventListener: (kind, hear, isFirst) => void (kind === 'pointerdown' && isFirst && hearers.add(hear)),
  removeEventListener: (kind, hear, isFirst) => void (kind === 'pointerdown' && isFirst && hearers.delete(hear))
};
/** What sounds are drawn into: it keeps the samples that it is given. */
export class OfflineAudioContext {
  constructor(channels, length, rate) {
    Object.assign(this, { channels, rate, samples: new Float32Array(length) });
  }
  async startRendering() {
    return { getChannelData: () => this.samples };
  }
}
`
);
const GIVEN = { 'particles.ts': 'Math', 'mask.ts': 'window', 'tone.ts': 'OfflineAudioContext' };
for (const [name, text] of sources)
  put(name, name in GIVEN ? `import { ${GIVEN[name]} } from './page.mjs';\n${text}` : text);
const { chance, hearers } = await load('page.mjs'),
  { uses } = await load('node_modules/@egret/2d/index.mjs'),
  { Frame } = await load('frame.ts'),
  { keepHard, look, picture, preparePictures } = await load('picture.ts'),
  { particles, fromPlist } = await load('particles.ts'),
  { mask, prepareMasks } = await load('mask.ts'),
  { drawSound } = await load('tone.ts');

/** Every pixel of a picture is another one. */
function pixelsOf(name, width, height) {
  const seed = [...name].reduce((sum, one) => sum + one.charCodeAt(0), 0);
  return Uint8Array.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? 255 : (seed + i * 7) % 256));
}
/** An interface on a stage of 1280 by 720, with a finger. `errors` are those that it is told of. */
async function open(t) {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    layer = engine.stage.addChild(scope.use(new egret.Sprite())),
    type = egret.createAssetType('test-pictures', egret.isTexture),
    pointer = createPointerInput({ engine, scope, width: 1280, height: 720 }),
    window = { x: 0, y: 0, width: 1280, height: 720 },
    errors = [];
  engine.assets.register(type, {
    async load({ id }) {
      const name = id.slice(6),
        size = measured.art[name];
      if (size === undefined) throw new Error('There is no such picture.');
      const [width, height] = size;
      return egret.createTexture(egret.createImageData2D({ width, height, pixels: pixelsOf(name, width, height) }));
    },
    dispose: texture => texture.dispose()
  });
  const game = {
      ...{ engine, scope, ui: layer, fontFamily: 'Arial', canvas: window, screen: window, safe: window },
      prepare: async all => all.map(() => ({ state: 'ready' })),
      browser: {
        ...{ pointer, stage: engine.stage, frame: window, unitsPerCssPixel: 1, onScreenChange: () => () => {} },
        toStage: (x, y) => ({ x, y }),
        loadTexture: name => engine.assets.acquire(egret.createAssetRef(type, `files/${name}`))
      }
    },
    ui = createSkinUi(game, { locale: 'en', onError: error => errors.push(error.message) }),
    before = hearers.size;
  let seconds = 0;
  // The game ends with all that is on the stage.
  t.after(async () => {
    await engine.dispose();
    assert.deepEqual([errors, hearers.size], [[], before]);
  });
  await preparePictures(game);
  engine.advanceTime(0);
  return {
    ...{ ui, game, layer, errors, frame: new Frame([]) },
    pass: () => engine.advanceTime((seconds += 1 / 60)),
    /** Has a finger come down, and tells what it is on. The window hears of it first, as in a browser. */
    touch(x, y) {
      for (const hear of [...hearers]) hear({ clientX: x, clientY: y });
      const on = engine.stage.hitTest(x, y),
        sample = { globalX: x, globalY: y, buttons: 1, timestamp: 0 };
      pointer.end(pointer.begin({ pointerId: 1, pointerType: 'touch', ...sample }), sample);
      return on;
    }
  };
}

// ---- Particles ----
/** The chance numbers of a seed, which Cocos was given too. */
const dice = seed => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  },
  /** A number of light as the screen shows it. */
  byteOf = light => Math.round(255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055));
/** Where the lower left, lower right and upper left of each particle are on the stage, and its colour. */
function seen(system) {
  const mesh = system.numChildren > 0 ? system.getChildAt(0) : undefined,
    { positions = [], lightColors } = (system.visible && mesh?.visible && mesh.geometry) || {};
  return Array.from({ length: positions.length / 8 }, (_, i) => {
    const corners = [3, 2, 0].flatMap(corner => {
        const { x, y } = system.localToGlobal(positions[i * 8 + corner * 2], positions[i * 8 + corner * 2 + 1]);
        return [x, y];
      }),
      [red, green, blue, alpha] = lightColors.slice(i * 16, i * 16 + 4);
    return [...corners, byteOf(red), byteOf(green), byteOf(blue), Math.round(alpha * 255)];
  });
}
/** Puts a box where it is in a frame: it goes on by `dx` and `dy` in each, and turns by `turn`. */
function stand(box, { x, y, dx = 0, dy = 0, rotation = 0, turn = 0, scale: [scaleX, scaleY] = [1, 1], alpha = 1 }, i) {
  Object.assign(box, { x: x + dx * i, y: y + dy * i, rotation: rotation + turn * i, scaleX, scaleY, alpha });
}
for (const [name, given] of Object.entries(measured.swarms))
  test(`particles: ${name}`, async t => {
    const { seed, system, file, events = {}, seconds = {}, counts, shown } = given,
      { holder = { x: 640, y: 420 }, node = { x: 0, y: 0 } } = given,
      { size: [width, height] = [0, 0] } = node,
      { ui, layer, frame } = await open(t),
      around = ui.box({ in: layer, x: 0, y: 0, width: 0, height: 0 });
    await ui.pictures.load(['spark', 'leaf', 'reed']);
    stand(around, holder, 0);
    chance.next = dice(seed);
    const one = particles(ui, frame, {
      ...{ in: around, x: 0, y: 0, width, height, anchor: [width / 2, height / 2], picture: 'spark' },
      ...(file !== undefined && fromPlist(file)),
      ...system
    });
    for (const [i, count] of counts.entries()) {
      if (!one.isDisposed) {
        const event = events[i];
        if (typeof event === 'string') one[event]();
        else Object.assign(one, event);
        stand(around, holder, i);
        stand(one, node, i);
      }
      frame.step(seconds[i] ?? 1 / 60);
      assert.equal(one.isDisposed, count === null, `frame ${i}`);
      if (count === null) continue;
      const all = seen(one);
      assert.equal(all.length, count, `frame ${i}`);
      if (one.visible) assert.equal(one.particleCount, count, `frame ${i}`);
      for (const [n, row] of shown[i]?.entries() ?? [])
        assert.ok(
          row.every((value, at) => Math.abs(value - all[n][at]) <= (at < 6 ? 0.001 : 0)),
          `frame ${i}, particle ${n}: ${JSON.stringify(all[n])}, and in Cocos ${JSON.stringify(row)}`
        );
      if (shown[i]) assert.equal(one.getChildAt(0).sharedMaterial, look({ blend: system?.blend ?? one.blend }));
    }
  });

test('a system waits for its picture, and has none to show without one', async t => {
  const { ui, layer, frame, errors } = await open(t),
    plain = particles(ui, frame, { in: layer, x: 9, y: 9, emissionRate: 60 }),
    late = particles(ui, frame, { in: layer, x: 9, y: 9, emissionRate: 60, picture: 'leaf' }),
    step = count => {
      for (let i = 0; i < count; i++) frame.step(1 / 60);
    };
  step(10);
  assert.deepEqual([plain.particleCount, seen(plain).length], [late.particleCount, seen(late).length]);
  assert.ok(late.particleCount > 5);
  await ui.pictures.load(['leaf']);
  step(1);
  assert.deepEqual([seen(plain).length, seen(late).length], [0, late.particleCount]);
  // One that nobody has is asked for once.
  late.picture = 'nothing';
  step(3);
  await ui.pictures.load(['leaf']);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(errors.splice(0).length, 1);
  assert.equal(seen(late).length, 0);
});

test('a picture that keeps its hard edges keeps them as a particle', async t => {
  const { ui, layer, frame } = await open(t),
    [dots, spark] = ['leaf', 'spark'].map(picture =>
      particles(ui, frame, { in: layer, x: 9, y: 9, emissionRate: 60, picture })
    );
  await ui.pictures.load(['leaf', 'spark']);
  keepHard(['leaf']);
  frame.step(1 / 30);
  assert.equal(dots.getChildAt(0).sharedMaterial, look({ blend: dots.blend }, 'nearest'));
  assert.equal(spark.getChildAt(0).sharedMaterial, look({ blend: spark.blend }));
});

test('particles come out of the middle of a box without a point, and stay on what stands for the world', async t => {
  const { ui, layer, frame } = await open(t),
    map = ui.box({ in: layer, x: 0, y: 0, width: 0, height: 0 }),
    cart = ui.box({ in: map, x: 100, y: 300, width: 0, height: 0 }),
    still = { speed: 0, speedVar: 0, tangentialAccel: 0, startSize: 50, endSize: -1 },
    dust = particles(ui, frame, {
      ...{ in: cart, x: 0, y: 0, width: 40, height: 20, picture: 'spark', world: map, emissionRate: 60 },
      ...still
    }),
    lowerLeft = () => seen(dust)[0].slice(0, 2);
  await ui.pictures.load(['spark']);
  frame.step(1 / 60);
  frame.step(1 / 60);
  assert.deepEqual(lowerLeft(), [100 + 20 - 25, 300 + 10 + 25]);
  // The cart drives on, and the map moves back under it, as before a camera that follows.
  cart.x += 50;
  map.x -= 50;
  frame.step(1 / 60);
  assert.deepEqual(lowerLeft(), [95 - 50, 335]);
});

test('a file of a particle editor says what the system is like', () => {
  const plist = values =>
      `<plist><dict>${Object.entries(values)
        .map(
          ([name, [kind, value]]) =>
            `<key>${name}</key>\n  ${value === undefined ? `<${kind}/>` : `<${kind}>${value}</${kind}>`}`
        )
        .join('\n')}</dict></plist>`,
    blendOf = (blendFuncSource, blendFuncDestination) =>
      fromPlist(
        plist({
          blendFuncSource: ['integer', blendFuncSource],
          blendFuncDestination: ['integer', blendFuncDestination]
        })
      ).blend,
    read = fromPlist(
      plist({
        ...{ maxParticles: ['real', '40.9'], particleLifespan: ['real', '2'], emissionRate: ['integer', '0'] },
        ...{ startColorRed: ['real', '0.3'], startColorBlue: ['integer', '1'], startColorAlpha: ['real', '0.5'] },
        ...{ gravityx: ['integer', '-7'], gravityy: ['real', '1.5e2'], sourcePositionVariancex: ['real', '4.25'] },
        ...{ rotationIsDir: ['true'], textureFileName: ['string', 'puff.png'], textureImageData: ['string', ''] }
      })
    );
  const { totalParticles, life, emissionRate, startColor, startColorVar, gravity, posVar, rotationIsDir, duration } =
    read;
  assert.deepEqual(
    [totalParticles, life, emissionRate, startColor, startColorVar, gravity, posVar, rotationIsDir, duration],
    [40, 2, 20, '#4c00ff80', '#00000000', [-7, 150], [4.25, 0], true, 0]
  );
  // Light where the colours of both are added up, and else as pictures lie on each other.
  assert.deepEqual(
    [blendOf(770, 1), blendOf(1, 1), blendOf(770, 771), blendOf(1, 771)],
    ['add', 'add', 'normal', 'normal']
  );
});

// ---- Masks ----
/** What draws a mask. */
const shadeOf = box => box.filters?.at(-1) ?? box.material ?? undefined,
  wayOf = box => (box.filters !== null ? 'filter' : box.material !== null ? 'material' : 'clip'),
  /** The parts of an area, to compare. */
  areaOf = ({ clipRect }) => clipRect && [clipRect.x + 0, clipRect.y + 0, clipRect.width, clipRect.height];
/** A box whose point is its middle, that far from the one of what holds it. */
function middleBox(ui, holder, { size: [width, height] = [100, 100], at: [x, y] = [0, 0], ...how }) {
  const { width: across, height: down } = holder.area;
  return ui.box({
    ...{ in: holder, anchor: [width / 2, height / 2], x: x + across / 2, y: y + down / 2, width, height },
    ...{ rotation: how.rotation, scale: how.scale, alpha: how.alpha }
  });
}
test('what a mask hides is not touched, as in Cocos', async t => {
  const { ui, game, layer, pass, touch } = await open(t);
  await ui.pictures.load(Object.keys(measured.art));
  await prepareMasks(game);
  for (const [name, { mask: given, outer, inside, drawn, meets, rotation = 0, scale = 1, ...rest }] of Object.entries(
    measured.masks
  )) {
    const place = ui.box({ in: layer, x: 200, y: 200, width: 0, height: 0 }),
      around = outer ? middleBox(ui, place, outer) : place,
      box = middleBox(ui, around, { rotation, scale, ...rest }),
      middle = box.globalToLocal(200, 200),
      // What it holds stands upright in the middle, however the mask is turned.
      held = ui.box({ in: box, x: middle.x, y: middle.y, width: 0, height: 0, rotation: -rotation, scale: 1 / scale }),
      cover = ui.box({ in: held, anchor: [75, 75], x: 0, y: 0, width: 150, height: 150, solid: true });
    for (const { picture: art, size: [width, height] = [0, 0], tint: _, text, ...look } of inside ?? [])
      if (text === undefined)
        picture(ui, { in: held, anchor: [width / 2, height / 2], x: 0, y: 0, width, height, picture: art, ...look });
    if (outer) mask(around, outer.mask);
    if (drawn && !given.inverted) box.mask = box.addChild(new egret.Shape());
    mask(box, given);
    pass();
    assert.deepEqual(
      meets.map((_, row) =>
        Array.from(meets[row], (_, i) => (touch(130.25 + 10 * i, 130.25 + 10 * row) === cover ? '#' : '.')).join('')
      ),
      meets,
      name
    );
    // What is grey or turned has a shader of its own, which another in the box around does not reach.
    const isPlain = Object.keys(given).length === 0 || given.threshold === 0,
      way = isPlain ? 'clip' : inside?.some(one => one.gray || one.rotation) ? 'filter' : 'material';
    assert.equal(wayOf(box), way, name);
    if (outer) assert.equal(wayOf(around), outer.mask.round ? 'filter' : 'clip', name);
    place.dispose();
  }
});

test('a mask is as large as its box, and as strong as what is around it lets it be', async t => {
  const { ui, layer, pass } = await open(t),
    around = ui.box({ in: layer, x: 0, y: 0, width: 300, height: 300, alpha: 0.5 }),
    box = ui.box({ in: around, x: 0, y: 0, width: 100, height: 60 }),
    told = () => ({ ...shadeOf(box).uniforms });
  await ui.pictures.load(['star']);
  mask(box, { round: 64 });
  assert.deepEqual(told(), { width: 100, height: 60, sides: 64, threshold: 0, inverted: 0 });
  // Pixels at the edge are covered in part, and are not cut off.
  assert.deepEqual(areaOf(box), [-1, -1, 102, 62]);
  box.place({ width: 40 });
  assert.deepEqual([told().width, areaOf(box)], [40, [-1, -1, 42, 62]]);
  mask(box, { picture: 'star', inverted: true });
  assert.deepEqual(told(), { width: 40, height: 60, sides: 0, threshold: 1, inverted: 1 });
  assert.equal(areaOf(box), undefined);
  around.alpha = 1;
  pass();
  assert.equal(told().threshold, 0.5);
  box.alpha = 0;
  mask(box, { picture: 'star', threshold: 0.2 });
  assert.equal(told().threshold, 200);
});

test('a mask can be another one, and be taken off', async t => {
  const { ui, layer, pass, touch } = await open(t),
    box = ui.box({ in: layer, x: 0, y: 0, width: 100, height: 100, solid: true }),
    before = [hearers.size, uses.size],
    off = mask(box, { round: 64 });
  assert.equal(touch(2, 2), undefined);
  assert.equal(touch(50, 50), box);
  // What was closed to one finger is open to the next, and in the next frame.
  assert.equal(touch(2, 2), undefined);
  assert.deepEqual([box.touchEnabled, box.touchChildren], [false, false]);
  pass();
  assert.deepEqual([box.touchEnabled, box.touchChildren], [true, true]);
  assert.deepEqual([hearers.size, uses.size], [before[0] + 1, before[1] + 1]);

  mask(box);
  assert.deepEqual([wayOf(box), areaOf(box), touch(2, 2)], ['clip', [0, 0, 100, 100], box]);
  assert.deepEqual([hearers.size, uses.size], before);
  mask(box, { inverted: true });
  assert.deepEqual([wayOf(box), areaOf(box), touch(50, 50)], ['material', undefined, undefined]);
  // The edge is a part of a box, and not of an ellipse.
  assert.equal(touch(0, 50), undefined);
  mask(box, { round: 64, inverted: true });
  assert.equal(touch(0, 50), box);
  off();
  assert.deepEqual([wayOf(box), areaOf(box), touch(50, 50)], ['clip', undefined, box]);
  off();
  // What else cuts it off now does not go by its size.
  box.clipRect = { x: 5, y: 5, width: 9, height: 9 };
  box.place({ width: 50 });
  assert.deepEqual(areaOf(box), [5, 5, 9, 9]);

  mask(box, { round: 64 });
  touch(1, 1);
  box.dispose();
  assert.deepEqual([hearers.size, uses.size], before);
  mask(box, { round: 64 })();
  assert.deepEqual([hearers.size, uses.size], before);
});

test('a mask goes by what is in its box', async t => {
  const { ui, layer, pass } = await open(t),
    box = ui.box({ in: layer, x: 0, y: 0, width: 100, height: 100 }),
    { createShaderFilter2D } = await load('node_modules/@egret/2d/index.mjs');
  await ui.pictures.load(['leaf']);
  picture(ui, { in: box, x: 0, y: 0, picture: 'leaf' });
  mask(box, { round: 64 });
  const { shader, textures } = uses.get(shadeOf(box)),
    own = createShaderFilter2D(ui.game.scope, { shader, textures });
  assert.equal(wayOf(box), 'material');
  const gray = picture(ui, { in: box, x: 0, y: 0, picture: 'leaf', gray: true });
  pass();
  assert.equal(wayOf(box), 'filter');
  // Other filters of the box stay.
  box.filters = [own, ...box.filters];
  gray.visible = false;
  pass();
  assert.deepEqual([box.filters, box.material !== null], [[own], true]);
  gray.visible = true;
  pass();
  assert.deepEqual(box.filters, [own, shadeOf(box)]);
  // The engine can read the shader, for each kind of graphics card.
  assert.equal((await shader.ready).state, 'ready');
});

test('a picture comes when it is loaded, and by itself where it lies on a page with others', async t => {
  const { ui, layer, errors, pass } = await open(t),
    box = ui.box({ in: layer, x: 0, y: 0, width: 100, height: 100 }),
    stencil = () => uses.get(shadeOf(box)).textures.stencil;
  mask(box, { picture: 'star' });
  assert.deepEqual([wayOf(box), areaOf(box)], ['clip', [-1, -1, 102, 102]]);
  await ui.pictures.load(['star']);
  pass();
  assert.deepEqual([wayOf(box), stencil()], ['material', ui.pictures.art('star')]);
  await ui.pictures.load(['spark', 'leaf']);
  mask(box, { picture: 'leaf' });
  const { width, height } = stencil(),
    [wide, high] = measured.art.leaf;
  assert.notDeepEqual(ui.pictures.art('leaf').value.imageData.width, wide);
  assert.deepEqual([width, height], [wide, high]);
  assert.deepEqual(egret.copyImageData2DPixels(stencil()), pixelsOf('leaf', wide, high));
  const page = stencil();
  mask(box, { round: 64 });
  mask(box, { picture: ui.pictures.art('leaf') });
  assert.equal(stencil(), page);
  mask(box, { picture: 'nothing' });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(errors.splice(0).length, 1);
});

test('the loading screen can wait for the masks, whatever becomes of them', async t => {
  const { game } = await open(t),
    before = uses.size;
  for (const answer of [() => Promise.resolve([]), () => Promise.reject(new Error('There are no shaders.'))]) {
    let asked = 0;
    game.prepare = all => {
      asked = all.length;
      return answer();
    };
    assert.equal(await prepareMasks(game), undefined);
    assert.deepEqual([asked, uses.size], [2, before]);
  }
});

// ---- Sounds ----
test('a sound that the code draws becomes a file with the same samples', async () => {
  let told;
  const file = await drawSound(0.01, to => {
      told = [to.channels, to.rate, to.samples.length];
      to.samples.set([0, 0.5, -0.5, 1]);
    }),
    bytes = Buffer.from(file.replace('data:audio/wav;base64,', ''), 'base64'),
    at = bytes.indexOf('data') + 8;
  assert.deepEqual(told, [1, 44100, 441]);
  // One channel, samples to a second, bits to a sample, and as many of them as were drawn.
  assert.deepEqual([bytes.readUInt16LE(22), bytes.readUInt32LE(24), bytes.readUInt16LE(34)], [1, 44100, 16]);
  assert.equal(bytes.length - at, 441 * 2);
  for (const [i, sample] of [0, 0.5, -0.5, 1, 0].entries())
    assert.ok(Math.abs(bytes.readInt16LE(at + 2 * i) / 32768 - sample) < 1e-4, `sample ${i}`);
});

test('side by side in a browser the two looked alike', () => {
  // How far a colour was off at most, of 255, and how many pixels were so by more than 16. Particles were looked at with one
  // pixel to a unit, and masks with one and with two. A case that is named here is off for the reason that stands over it.
  const most = { swarms: [16, 0], masks: [130, 25] },
    exceptions = {
      // The rim of a picture that is strong up to there is smoothed in Cocos, and not here.
      'turned to where it flies': [160, 600],
      'a picture that is higher than wide': [90, 300],
      // Particles fade with what holds them, and in Cocos they do not.
      'half seen': [90, 3000],
      'half seen itself': [90, 3000],
      // The engine cuts off along whole pixels.
      'the box, half a unit off': [170, 300],
      'the box, turned': [110, 620],
      'drawn': [180, 140],
      'a drawn hole': [110, 150],
      // At a round edge a quarter of what lies below shows through what lies on it.
      'two on each other': [60, 450],
      // Letters have other rims everywhere.
      'words': [210, 1500]
    };
  for (const kind of ['swarms', 'masks'])
    for (const [name, { gap }] of Object.entries(measured[kind]))
      for (const [off, seen] of Array.isArray(gap[0]) ? gap : [gap]) {
        const [largest, count] = exceptions[name] ?? most[kind];
        assert.ok(off <= largest && seen <= count, `${kind}, ${name}: ${off}, ${seen}`);
      }
});

test('a strict compiler has nothing to say about them, nor about what a game writes with them', () => {
  for (const [name, text] of sources) put(`game/src/kit/${name}`, text);
  put(
    'game/src/cave.ts',
    `import type { PlayGame, SkinBox, SkinUi } from '@egret/2d';
import type { Frame } from './kit/frame.ts';
import { mask, prepareMasks, type Masking } from './kit/mask.ts';
import { fromPlist, particles, type Particles, type System } from './kit/particles.ts';

export async function open(game: PlayGame, ui: SkinUi, frame: Frame, file: string): Promise<Particles> {
  await prepareMasks(game);
  const face: SkinBox = ui.box({ in: ui.screen(), width: 104, height: 104 }),
    star: Masking = { picture: 'star', threshold: 0.2, inverted: true },
    uncover = mask(face, { round: 64 });
  mask(face, star);
  uncover();
  const slow: Partial<System> = { life: 2, posVar: [40, 0] },
    smoke = particles(ui, frame, { in: face, centerX: 0, top: 0, ...fromPlist(file), ...slow, picture: 'puff' });
  smoke.gravity = [0, -300];
  if (smoke.particleCount === 0) smoke.resetSystem();
  // @ts-expect-error A mask has no such shape.
  mask(face, { square: 4 });
  // @ts-expect-error A place has two numbers.
  smoke.sourcePos = [1];
  // @ts-expect-error How many are out is told, not set.
  smoke.particleCount = 3;
  return smoke;
}
`
  );
  put(
    'game/egret2d.d.ts',
    [...SINGLE_FILE_ENTRIES, ...STUDIO_ENTRIES].map(entry => `export * from '${entry}';\n`).join('')
  );
  const compilerOptions = {
    ...{ target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler' },
    ...{ allowImportingTsExtensions: true, noEmit: true, strict: true, exactOptionalPropertyTypes: true },
    ...{ noUncheckedIndexedAccess: true, noUnusedLocals: true, noUnusedParameters: true, noImplicitOverride: true },
    ...{ erasableSyntaxOnly: true, verbatimModuleSyntax: true, skipLibCheck: true, types: [] },
    paths: {
      ...Object.fromEntries(
        [...workspaceModules(root)].map(([name, file]) => [name, [file.replace(/\.js$/, '.d.ts')]])
      ),
      '@egret/2d': ['./egret2d.d.ts']
    }
  };
  put('game/tsconfig.json', JSON.stringify({ compilerOptions, files: ['src/cave.ts'] }));
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(project, 'game'), '--pretty', 'false'],
    { encoding: 'utf8' }
  );
  assert.equal(stdout + stderr, '');
});
