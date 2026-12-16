// SPDX-License-Identifier: Apache-2.0
// How a 3D game's models look beside its style picture: the kit's materials, shading, faceted stones and world look,
// and the palette Wing compares the models with after each playtest.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const wingDir = path.resolve(import.meta.dirname, '..');
const engineUrl = pathToFileURL(path.join(wingDir, 'vendor', 'egret3d', 'egret3d.mjs')).href;
registerHooks({
  resolve(specifier, context, next) {
    return specifier === '@egret/3d' ? { url: engineUrl, shortCircuit: true } : next(specifier, context);
  }
});
const kit = await import(pathToFileURL(path.join(wingDir, 'server', 'kits', 'model3d.ts')).href);
const { checkModel, colourDistance, modelLines, offStyle, paletteOf, readStandIns } = await import(
  '../server/model-check.mjs'
);

const close = (actual, expected, what, within = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} is not ${expected}`);

/** The volume a closed mesh holds: above 0 only when every face faces out. */
function volume(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = points.slice(i, i + 9);
    sum += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return sum / 6;
}

/** Every part a model was built of, as the kit keeps it for Wing's check. */
function built(kind) {
  kind.triangles;
  return globalThis.__wingModelKit.kinds.get(kind.kind);
}

test('the review keeps smooth normals in model space through rotation and nonuniform scale', async () => {
  const { Object3D } = await import(engineUrl);
  const kind = kit.defineModel('look-profile', m => {
    m.loft(
      [
        [0, 0, 0, 0.3, 0.25],
        [0.1, 0.6, 0, 0.4, 0.3],
        [0.15, 1, 0, 0, 0]
      ],
      0xffaaaa
    ).name('body');
    m.box(0.5, 0.1, 0.4, 0x333333).name('base');
  });
  const root = new Object3D();
  const child = kind.object();
  child
    .setScale(2, 1, 0.5)
    .setRotation(0, 0, Math.PI / 2)
    .setPosition(3, 1, 2);
  root.addChild(child);
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const page = { __wingController: { getStandIns: () => [{ slotId: 'shape', thing: root, count: 1 }] } };
  try {
    globalThis.window = page;
    const [read] = readStandIns();
    assert.equal(read.parts[0].normals, undefined, 'large normal buffers stay in the browser');
    const [body, base] = page.__wingModelSheetData[0].parts;
    assert.equal(base.normals, undefined, 'flat parts still use the existing face normals');
    const original = built(kind).parts[0].normals;
    assert.equal(body.normals.length, original.length);
    for (let i = 0; i < original.length; i += 3) {
      const n = [-original[i + 1], original[i] / 2, original[i + 2] * 2];
      const length = Math.hypot(...n);
      for (let d = 0; d < 3; d++) close(body.normals[i + d], n[d] / length, 'inverse transpose');
    }
  } finally {
    if (before) Object.defineProperty(globalThis, 'window', before);
    else delete globalThis.window;
  }
});

test('inspection skips an oversized model as a whole and keeps the next complete slot', async () => {
  const huge = kit.defineModel('look-too-large', m => {
    m.box(1, 1, 1, 0xffcc33);
    m.box(1, 1, 1, 0xaa4444);
  });
  const small = kit.defineModel('look-just-right', m => {
    m.box(1, 1, 1, 0xeebb33);
  });
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const objects = [huge, small].map((kind, i) => ({ slotId: i ? 'small' : 'large', thing: kind.object(), count: 1 }));
  try {
    globalThis.window = { __wingController: { getStandIns: () => objects } };
    const limits = { maxTriangles: small.triangles };
    assert.equal(readStandIns({ ...limits, quiet: true }), 1);
    const [model, record] = readStandIns(limits);
    assert.equal(model.slotId, 'small');
    assert.equal(model.parts.length, 1);
    assert.deepEqual(record.omitted, ['large']);
    assert.match(modelLines({ ...record, models: [checkModel(model)] }).join(' '), /not checked.*large/);
    const close = checkModel({ ...model, budget: 1 });
    assert.match(modelLines({ models: [close] }).join(' '), /advisory budget.*silhouette/);
  } finally {
    if (before) Object.defineProperty(globalThis, 'window', before);
    else delete globalThis.window;
  }
});

test('a failed model or image check reaches the agent', () => {
  assert.match(modelLines({ error: 'unreadable', models: [] }).join(' '), /inspection unavailable.*unreadable/);
  assert.match(
    modelLines({ sheetError: 'no canvas', models: [{ slotId: 'shape', problems: [] }] }).join(' '),
    /four views unavailable.*no canvas/
  );
});

const pointsOf = piece => piece.partsOf().flatMap(part => part.points);

test('a model is a mesh for each way its parts take the light, shared by every thing of it', () => {
  const lamp = kit.defineModel('look-lamp', m => {
    const base = m.prism(0.3, 0.2, 0x4a4f57, 8).ground().name('base');
    const post = m.prism(0.06, 1, 0xb8873a).on(base).material('metal').name('post');
    const shade = m.taper(0.2, 0.12, 0.25, 0x9fd8e0).on(post).material('gem').name('glass');
    m.ball(0.08, 0xffc46b).on(shade, { y: -0.2 }).sink(0.1).glow().name('flame');
    m.box(0.05, 0.05, 0.05, 0x4a4f57).on(base, { x: 0.2 }).sink(0.02).name('foot');
  });
  const one = lamp.object();
  const two = lamp.object();
  const meshes = one.children;
  assert.equal(meshes.length, 4, 'matte, metal, gem and what glows');
  meshes.forEach((mesh, i) => {
    assert.equal(mesh.geometry, two.children[i].geometry);
    assert.equal(mesh.material, two.children[i].material);
  });
  const [matte, metal, gem, glow] = meshes.map(mesh => mesh.material);
  close(matte.metallic, 0, 'matte is not metal');
  assert.ok(matte.roughness > 0.7, 'matte is rough');
  assert.ok(metal.metallic > 0.5 && metal.roughness < 0.5, 'metal shines');
  assert.ok(gem.roughness < 0.3 && gem.metallic === 0, 'a gem is smooth');
  assert.equal(glow.shading, 'unlit');
  const parts = built(lamp).parts;
  assert.equal(built(lamp).meshes, 4);
  assert.deepEqual(
    parts.map(part => [part.name, part.material, part.glow]),
    [
      ['base', 'matte', false],
      ['post', 'metal', false],
      ['glass', 'gem', false],
      ['flame', 'matte', true],
      ['foot', 'matte', false]
    ]
  );
  assert.equal(parts[1].color, 0xb8873a, 'the colour it was given, for the comparison with the style picture');
  assert.ok(parts[1].surface.metallic > 0.5, 'the sheet draws it as the game does');
  assert.throws(
    () => new kit.ModelBuilder().box(1, 1, 1, 0).material('stone'),
    /no material stone: matte, metal or gem/
  );
  const plain = kit.defineModel('look-plain', m => m.box(1, 1, 1, 0x808080).ground().name('crate'));
  assert.equal(plain.object().children.length, 1, 'a model of one material is still one mesh');
});

test('a model is darker at its foot than at its top, as its shade asks', () => {
  const linear = value => ((value / 255 + 0.055) / 1.055) ** 2.4;
  const grey = linear(0x80);
  const colours = shade => {
    const kind = kit.defineModel(`look-shade-${shade}`, m => m.box(1, 2, 1, 0x808080).ground().name('pillar'), {
      shade
    });
    const part = built(kind).parts[0];
    const at = { foot: [], top: [] };
    for (let i = 0; i < part.positions.length; i += 3)
      (part.positions[i + 1] < 1 ? at.foot : at.top).push(part.colors[i]);
    return { foot: Math.min(...at.foot), top: Math.max(...at.top) };
  };
  const none = colours(0);
  close(none.foot, grey, 'no shade at the foot', 1e-6);
  close(none.top, grey, 'no shade at the top', 1e-6);
  const shaded = colours(0.4);
  close(shaded.foot, grey * 0.6, 'the foot loses the shade', 1e-6);
  close(shaded.top, grey, 'the top keeps its colour', 1e-6);
  const usual = kit.defineModel('look-shade-usual', m => m.box(1, 2, 1, 0x808080).ground().name('pillar'));
  const part = built(usual).parts[0];
  const foot = Math.min(...part.colors.filter((_, i) => i % 3 === 0));
  close(foot, grey * 0.75, 'a quarter unless given', 1e-6);
  const lamp = kit.defineModel('look-shade-glow', m => {
    const post = m.prism(0.05, 1, 0x808080).ground().name('post');
    m.box(0.2, 0.2, 0.2, 0xffc46b).on(post).glow().name('light');
  });
  const light = built(lamp).parts[1];
  close(Math.min(...light.colors.filter((_, i) => i % 3 === 0)), linear(0xff), 'what glows is not shaded', 1e-6);
});

test('a hull is the solid round its outermost corners, and a rock a seeded stone of facets', () => {
  const m = new kit.ModelBuilder();
  const corners = [];
  for (const x of [-0.5, 0.5]) for (const y of [0, 1]) for (const z of [-0.5, 0.5]) corners.push([x, y, z]);
  const cube = m.hull([...corners, [0, 0.5, 0], [0.1, 0.2, -0.1]], 0x808080);
  const cubePoints = pointsOf(cube);
  assert.equal(cubePoints.length / 9, 12, 'six faces of two triangles; corners inside make none');
  close(volume(cubePoints), 1, 'closed and facing out');
  close(cube.box.min[1], 0, 'made where its corners are');
  const crystal = m.hull(
    [
      [0, 0, 0.3],
      [0.25, 0, -0.15],
      [-0.25, 0, -0.15],
      [0.05, 1.2, 0]
    ],
    0x9fd8e0
  );
  assert.equal(pointsOf(crystal).length / 9, 4, 'a pyramid of three corners and a tip');
  assert.ok(volume(pointsOf(crystal)) > 0);
  assert.throws(
    () =>
      m.hull(
        [
          [0, 0, 0],
          [1, 0, 0],
          [0, 0, 1],
          [1, 0, 1]
        ],
        0
      ),
    /on one plane/
  );
  assert.throws(
    () =>
      m.hull(
        [
          [0, 0, 0],
          [1, 0, 0],
          [0, 1, 0]
        ],
        0
      ),
    /four corners/
  );

  const stone = m.rock(1.2, 0.6, 0.9, 0x6b6f76, { seed: 7 });
  const again = m.rock(1.2, 0.6, 0.9, 0x6b6f76, { seed: 7 });
  const other = m.rock(1.2, 0.6, 0.9, 0x6b6f76, { seed: 8 });
  close(stone.width, 1.2, 'its width', 1e-9);
  close(stone.height, 0.6, 'its height', 1e-9);
  close(stone.depth, 0.9, 'its depth', 1e-9);
  assert.deepEqual(pointsOf(again), pointsOf(stone), 'the same seed cuts the same stone');
  assert.notDeepEqual(pointsOf(other), pointsOf(stone), 'another seed, another stone');
  assert.ok(volume(pointsOf(stone)) > 0.1, 'closed and facing out');
  const many = m.rock(1, 1, 1, 0, { seed: 3, corners: 20 });
  assert.ok(pointsOf(many).length > pointsOf(stone).length, 'more corners, more facets');

  const cairn = kit.defineModel('look-cairn', b => {
    const low = b.rock(1, 0.5, 0.8, 0x6b6f76, { seed: 1 }).ground().name('low');
    b.rock(0.6, 0.4, 0.5, 0x7d828a, { seed: 2 }).on(low).sink(0.08).name('high');
  });
  const report = checkModel({
    slotId: 'cairn',
    kit: 'look-cairn',
    ...built(cairn),
    parts: built(cairn).parts.map(part => ({ ...part, positions: Array.from(part.positions) }))
  });
  assert.deepEqual(report.problems, [], 'stones stacked by the kit are sound');
});

test('the world look sets how strongly the device draws each effect, and turns none on', () => {
  const post = () => ({
    enabled: true,
    bloom: true,
    bloomIntensity: 0.6,
    bloomThreshold: 1,
    ssao: true,
    ssaoIntensity: 1,
    vignette: 0,
    saturation: 1,
    contrast: 1
  });
  const game = { app: { renderer: { exposure: 1, postProcess: post() } } };
  kit.worldLook(game, { bloom: 1, occlusion: 0.5, vignette: 0.3, saturation: 0.9, contrast: 1.1, exposure: 1.2 });
  const drawn = game.app.renderer;
  close(drawn.exposure, 1.2, 'exposure');
  close(drawn.postProcess.bloomIntensity, 1.2, 'the strongest bloom');
  close(drawn.postProcess.bloomThreshold, 0.6, 'and from a lower brightness');
  close(drawn.postProcess.ssaoIntensity, 1.2, 'occlusion');
  close(drawn.postProcess.vignette, 0.3, 'corners');
  close(drawn.postProcess.saturation, 0.9, 'saturation');
  close(drawn.postProcess.contrast, 1.1, 'contrast');
  assert.equal(drawn.postProcess.bloom, true);

  const phone = {
    app: { renderer: { exposure: 1, postProcess: { ...post(), enabled: false, bloom: false, ssao: false } } }
  };
  kit.worldLook(phone, { bloom: 0.8, occlusion: 0.8 });
  assert.equal(phone.app.renderer.postProcess.enabled, false, 'a device drawing without effects keeps none');
  assert.equal(phone.app.renderer.postProcess.bloom, false);
  assert.equal(phone.app.renderer.postProcess.ssao, false);
  close(
    phone.app.renderer.postProcess.bloomIntensity,
    0.25 + 0.95 * 0.8,
    'but its strength is kept for a quality that draws it'
  );

  const off = { app: { renderer: { exposure: 1, postProcess: post() } } };
  kit.worldLook(off, { bloom: 0, occlusion: 0, vignette: 5, saturation: Number.NaN, exposure: 99 });
  assert.equal(off.app.renderer.postProcess.bloom, false, 'a strength of 0 turns it off');
  assert.equal(off.app.renderer.postProcess.ssao, false);
  close(off.app.renderer.postProcess.vignette, 1, 'within 0 to 1');
  close(off.app.renderer.postProcess.saturation, 1, 'what is not a number is left');
  close(off.app.renderer.exposure, 4, 'within its range');
  assert.doesNotThrow(() => kit.worldLook({}, { bloom: 1 }), 'a game without a renderer is left as it is');
});

test("a picture's palette is its colours by the share of it they cover, the same for the same pixels", () => {
  const pixels = [];
  const fill = (rgb, count) => {
    for (let i = 0; i < count; i++) pixels.push(...rgb);
  };
  fill([20, 40, 60], 600);
  fill([200, 120, 40], 300);
  fill([60, 120, 90], 90);
  fill([255, 0, 255], 10);
  const palette = paletteOf(pixels);
  assert.deepEqual(paletteOf(pixels), palette, 'the same pixels, the same palette');
  assert.deepEqual(
    palette.map(entry => [entry.color, entry.share]),
    [
      [0x14283c, 0.6],
      [0xc87828, 0.3],
      [0x3c785a, 0.09]
    ],
    'a colour of less than a fiftieth of the picture is left out'
  );
  assert.ok(colourDistance(0x14283c, 0x14283c) === 0);
  assert.ok(
    colourDistance(0x14283c, 0x28506e) < colourDistance(0x14283c, 0xc87828),
    'darker blue is nearer than orange'
  );
  assert.deepEqual(paletteOf([]), []);
});

test("the models' colours far from the style picture are named, those covering the most first", () => {
  const palette = [
    { color: 0x152a3c, share: 0.5 },
    { color: 0xcd7c26, share: 0.2 },
    { color: 0x2d6558, share: 0.2 }
  ];
  const square = size => [0, 0, 0, size, 0, 0, 0, size, 0, size, 0, 0, size, size, 0, 0, size, 0];
  const models = [
    {
      slotId: 'tower-tesla',
      parts: [
        { name: 'coil', color: 0xb9a4e8, positions: square(2) },
        { name: 'base', color: 0x18304a, positions: square(3) },
        { name: 'trim', color: 0xc98a30, positions: square(1) }
      ]
    },
    { slotId: 'crystal', parts: [{ name: 'tip', color: 0xffef60, positions: square(1) }] },
    // A stand-in read mesh by mesh, its corners' colours linear.
    { slotId: 'lamp', parts: [{ name: 'mesh 1', colors: [1, 0, 1, 1, 0, 1, 1, 0, 1], positions: square(0.5) }] }
  ];
  const off = offStyle(models, palette);
  assert.deepEqual(
    off.map(entry => [entry.color, entry.parts, entry.models]),
    [
      [0xb9a4e8, ['coil'], ['tower-tesla']],
      [0xffef60, ['tip'], ['crystal']],
      [0xff00ff, ['mesh 1'], ['lamp']]
    ]
  );
  assert.equal(off[0].nearest, 0x152a3c);
  assert.equal(off[1].nearest, 0xcd7c26);
  assert.deepEqual(offStyle(models, []), [], 'no style picture, nothing to compare');
  assert.deepEqual(offStyle(models, palette, { limit: 1 }).length, 1);

  const lines = modelLines({
    models: [{ slotId: 'tower-tesla', kit: 'tower-tesla', count: 1, meshes: 2, problems: [] }],
    style: { shot: { name: '5-style.png' }, off }
  });
  const told = lines.join('\n');
  assert.match(told, /5-style\.png sets the style picture beside the game as it played/);
  assert.match(told, /0xb9a4e8 \(`coil` of `tower-tesla`; nearest there 0x152a3c\)/);
  assert.match(told, /Name the three differences that matter most/);
});

test('a playtest sets a 3D game beside its style picture, and names the colours far from it', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the game in Chromium'
}, async t => {
  const { prepareStudioWorkspace, stylePicture } = await import('../server/game-studio.mjs');
  const { createWingServer } = await import('../server/index.mjs');
  const { describePlaytest, playtestGame } = await import('../server/playtest.mjs');
  const { decodePngToRgba, encodeRgbaToPng } = await import('../server/atlas-baker.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-look-playtest-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const id = 'night-towers';
  const dir = path.join(gamesRoot, id);
  prepareStudioWorkspace({ dir, mode: '3d', brief: id });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id, title: id, mode: '3d', width: 960, height: 540, revision: 1 })
  );
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  // A style picture of a night: dark blue above, warm amber below.
  const [width, height] = [64, 48];
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      rgba.set(y < 32 ? [21, 42, 60, 255] : [205, 124, 38, 255], at);
    }
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'style.png'), encodeRgbaToPng(width, height, rgba));
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    [
      "import { wingPlay3d } from '@egret/wing/runtime';",
      "import { defineModel, worldLook } from './kit/model3d.ts';",
      // A tower of a purple the style picture has none of, on amber stone.
      "const tower = defineModel('tower', m => {",
      "  const base = m.rock(1.2, 0.5, 1.2, 0xcd7c26, { seed: 4 }).ground().name('base');",
      "  m.prism(0.3, 1.6, 0xb9a4e8, 6).on(base).sink(0.1).material('gem').name('coil');",
      '});',
      'await wingPlay3d({',
      '  width: 960,',
      '  height: 540,',
      '  setup(game, wing) {',
      "    game.look('night');",
      '    worldLook(game, { bloom: 0.6, occlusion: 0.5 });',
      '    game.ground(20, 0x152a3c);',
      '    for (let i = 0; i < 3; i++)',
      "      wing.slot3d('tower', { id: 'tower-' + i, fallback: () => tower.add(game, { x: i * 2 - 2 }) });",
      '  },',
      '  update(seconds, game, wing) {',
      "    wing.state({ outcome: 'playing' });",
      '  }',
      '});',
      ''
    ].join('\n')
  );
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${id}`,
    outDir: path.join(home, 'playtest'),
    autoplaySeconds: 3,
    style: stylePicture(dir)
  });
  assert.equal(seen.bootError, '');
  assert.deepEqual(seen.errors, []);
  const view = seen.autoplay.modelView;
  assert.deepEqual(view.standIns, ['tower']);
  assert.equal(view.count, 3);
  assert.deepEqual(view.ready, []);
  assert.ok(view.canvases.some(surface => surface.css.every(n => n > 0) && surface.buffer.every(n => n > 0)));
  const inspected = seen.autoplay.models;
  assert.deepEqual(inspected.models.find(model => model.slotId === 'tower')?.problems, []);
  assert.deepEqual(
    inspected.style.stylePalette.map(entry => [entry.color, entry.share]),
    [
      [0x152a3c, 0.667],
      [0xcd7c26, 0.333]
    ]
  );
  assert.deepEqual(
    inspected.style.off.map(entry => [entry.color, entry.parts]),
    [[0xb9a4e8, ['coil']]],
    "the purple coil is named; the amber stone is the style picture's own"
  );
  const shot = seen.shots.find(each => each.name === '5-style.png');
  assert.ok(shot, seen.shots.map(each => each.name).join(', '));
  assert.ok(seen.shots.indexOf(shot) < seen.shots.findIndex(each => each.name === '6-models.png'));
  const picture = decodePngToRgba(fs.readFileSync(shot.file));
  assert.equal(picture.width, 1200);
  const told = describePlaytest(seen);
  assert.match(told, /5-style\.png: the style picture, style\.png, beside the game as it played/);
  assert.match(told, /0xb9a4e8 \(`coil` of `tower`/);
});
