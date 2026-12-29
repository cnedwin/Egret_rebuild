// SPDX-License-Identifier: Apache-2.0
// The particle systems and the maps of Tiled that `egret-migrate rewrite` brings over, and the parts of its kit that show
// them on a genuine engine. tests/fixtures/egret5-particles.json and egret5-tilemap.json hold what the libraries of
// Egret 5 showed for the same files, measured in a browser under a controlled clock. All of the files were written for
// these checks.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync, gzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import * as egret from '@egret/engine';
import { importTiledMap } from '@egret/engine/tilemap';
import { readClassicProject } from '../../tools/egret-migrate/classic-project.mjs';
import { findCompiler } from '../../tools/egret-migrate/port.mjs';
import { takeAssets } from '../../tools/egret-migrate/rewrite/assets.mjs';
import { mapText, readMap } from '../../tools/egret-migrate/rewrite/maps.mjs';
import { beginRewrite } from '../../tools/egret-migrate/rewrite/project.mjs';
import { readResources } from '../../tools/egret-migrate/rewrite/resources.mjs';
import { EGRET5_WORDS } from '../../tools/egret-migrate/origins/egret5/vocabulary.mjs';
import { readSources } from '../../tools/egret-migrate/rewrite/sources.mjs';
import { SINGLE_FILE_ENTRIES, STUDIO_ENTRIES, workspaceModules } from '../../tools/pack-single-file.mjs';
import { host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  measured = name => JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures', name), 'utf8')),
  compiler = process.env.EGRET_MIGRATE_TYPESCRIPT;

const folders = [];
after(() => folders.forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));
/** Writes files into a folder of their own, which goes away with the tests. */
function folder(files = {}) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'egret5-extras-'));
  folders.push(dir);
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      typeof content === 'string' || content instanceof Uint8Array ? content : JSON.stringify(content)
    );
  }
  return dir;
}
const paint = (width, height) => PNG.sync.write(new PNG({ width, height, fill: true }));

// The kit stands in a project in small, with the entries that `@egret/2d` is made of under that name. It reads the page
// clock of this file, and no global is changed.
const kit = folder({
  'page-clock.mjs': 'export const page = { now: 0 };\nexport const performance = { now: () => page.now };\n',
  'package.json': { type: 'module' },
  'node_modules/@egret/2d/package.json': { name: '@egret/2d', type: 'module', exports: './index.mjs' },
  'node_modules/@egret/2d/index.mjs': ['@egret/engine', '@egret/engine/bitmapfont']
    .map(entry => `export * from ${JSON.stringify(import.meta.resolve(entry))};\n`)
    .join(''),
  ...Object.fromEntries(
    ['motion.ts', 'picture.ts', 'particles.ts', 'tilemap.ts', 'files.ts'].map(name => [
      name,
      `import { performance } from './page-clock.mjs';\n${fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/kit', name), 'utf8')}`
    ])
  )
});
const { page } = await import(pathToFileURL(path.join(kit, 'page-clock.mjs')).href),
  { particles } = await import(pathToFileURL(path.join(kit, 'particles.ts')).href),
  { loadTiles, tilemap } = await import(pathToFileURL(path.join(kit, 'tilemap.ts')).href);

/** A game as far as these need one: a genuine engine, its scope and a layer, and pictures of any size. */
async function play(run, more) {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    ui = scope.use(new egret.Sprite()),
    type = egret.createAssetType('kit-picture', egret.isTexture);
  engine.stage.addChild(ui);
  page.now = 0;
  engine.advanceTime(0);
  engine.assets.register(type, {
    load: async ({ id }) => {
      const [width, height] = id.split(' ').slice(-2).map(Number);
      return egret.createTexture(
        egret.createImageData2D({ width, height, pixels: new Uint8Array(width * height * 4) })
      );
    },
    dispose: texture => texture.dispose()
  });
  const game = {
      engine,
      scope,
      ui,
      screen: { x: 0, y: 0, width: 640, height: 480 },
      toStage: (x, y) => ({ x, y }),
      ...more,
      begun: 0,
      get time() {
        return engine.clock.elapsedSeconds - this.begun;
      },
      /** Goes on to a time, as the page and its clock do. */
      advance(seconds) {
        page.now = seconds * 1000;
        engine.advanceTime(seconds);
      }
    },
    artOf = async (name, [width, height]) =>
      scope.use(await engine.assets.acquire(egret.createAssetRef(type, `${name} ${width} ${height}`)));
  try {
    await run(game, artOf);
  } finally {
    await engine.dispose();
  }
}
const near = (one, other, most, what) => assert.ok(Math.abs(one - other) <= most, `${what}: ${one}, and not ${other}`);
/** The meshes below a node that are seen, from the lowest to the highest. */
const meshesIn = node =>
  node.visible
    ? [
        ...(node instanceof egret.Mesh2D ? [node] : []),
        ...Array.from({ length: node.numChildren ?? 0 }, (_, i) => meshesIn(node.getChildAt(i))).flat()
      ]
    : [];
/** How many quads there are below a node, whether they are seen or not. */
const heldIn = node =>
  node instanceof egret.Mesh2D
    ? node.geometry.positions.length / 8
    : Array.from({ length: node.numChildren ?? 0 }, (_, i) => heldIn(node.getChildAt(i))).reduce((a, b) => a + b, 0);
/** The four corners of each quad below a node: where it is on its picture in pixels, and where it stands. */
const quadsIn = node =>
  meshesIn(node).flatMap(({ geometry: { positions, uvs, lightColors }, textureLease }) =>
    Array.from({ length: positions.length / 8 }, (_, quad) => ({
      art: textureLease,
      alpha: lightColors[quad * 16 + 3],
      corners: [0, 1, 2, 3].map(corner => {
        const at = (quad * 4 + corner) * 2,
          { width, height } = textureLease.value;
        return { u: uvs[at] * width, v: uvs[at + 1] * height, x: positions[at], y: positions[at + 1] };
      })
    }))
  );

/** Numbers between 0 and 1 that come out the same for a seed. */
const drawn = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const { systems } = measured('egret5-particles.json');
/** Plays a system and looks at every one of its particles, in a game that shows so many of the pictures of the screen. */
const follow = (system, frameRate = 60) =>
  play(
    async (game, artOf) => {
      const { file, does, counts, shown } = system,
        ended = [],
        arts = { first: await artOf('dot', system.picture) };
      for (const [frame, [what, ...size]] of Object.entries(does))
        if (what === 'picture') arts[frame] = await artOf('other', size);
      let frame = 0,
        time = 0;
      const all = particles(game, {
          ...{ file, art: arts.first, random: drawn(system.seed) },
          onEnd: () => ended.push(frame + 1)
        }),
        lengths = Array.isArray(system.frames) ? system.frames : Array.from({ length: system.frames }, () => 1000 / 60);
      for (const length of lengths) {
        const [what, ...given] = does[frame] ?? [];
        if (what === 'start') all.start(...given.map(one => one / 1000));
        if (what === 'stop') all.stop(...given);
        if (what === 'move') [all.emitterX, all.emitterY] = given;
        if (what === 'picture') all.art = arts[frame];
        time += length;
        if ((frame + 1) % (60 / frameRate) > 0) {
          frame++;
          continue;
        }
        game.advance(time / 1000);
        const quads = quadsIn(all.view);
        assert.deepEqual([all.count, quads.length], [counts[frame], counts[frame]], `frame ${frame}`);
        (shown[frame] ?? []).forEach(([x, y, scale, rotation, alpha], i) => {
          const { width, height } = all.art.value,
            turn = (rotation * Math.PI) / 180,
            where = `particle ${i} of frame ${frame}`;
          // Egret 5 reads sines from a table of whole degrees.
          for (const corner of quads[i].corners) {
            const [across, down] = [(corner.u - width / 2) * scale, (corner.v - height / 2) * scale];
            near(corner.x, x + across * Math.cos(turn) - down * Math.sin(turn), 0.02, where);
            near(corner.y, y + across * Math.sin(turn) + down * Math.cos(turn), 0.02, where);
          }
          near(quads[i].alpha, Math.min(1, Math.max(0, alpha)), 0.001, where);
        });
        frame++;
      }
      assert.deepEqual(ended, system.ended);
    },
    { frameRate }
  );
for (const [name, system] of Object.entries(systems))
  test(`particles: every one of \`${name}\` is where Egret 5 had it, as large, as turned and as clear`, () =>
    follow(system));
// Break caught: particles that flew other ways in a game of 30 frames a second, moved by two of its steps at once.
test('particles: they are where Egret 5 had them in a game of 30 frames a second, too', () =>
  follow(systems.swirl, 30));

test('particles: they stand still while the game does, stop with their layer, and are cut off at their box', () =>
  play(async (game, artOf) => {
    const file = {
      ...{ maxParticles: 10, lifespan: 500, speed: 100, startSize: 8, endSize: 8, startAlpha: 1, endAlpha: 1 },
      ...{ emitter: { x: 30, y: 40 }, useEmitterRect: true, emitterRect: { x: -5, y: -6, width: 10, height: 12 } }
    };
    const layer = game.ui.addChild(new egret.Sprite()),
      ended = [],
      all = particles(game, {
        ...{ file, layer, art: await artOf('dot', [8, 8]), onEnd: () => ended.push(true) },
        ...{ x: 7, y: 9, blend: 'screen', tint: 0xff8000 }
      });
    assert.deepEqual([all.view.x, all.view.y, all.emissionRate, all.maxParticles], [7, 9, 50, 10]);
    all.start(0.2);
    for (let i = 1; i <= 6; i++) game.advance(i / 60);
    assert.ok(all.count > 0);
    assert.deepEqual({ ...all.view.clipRect }, { x: 25, y: 34, width: 10, height: 12 });
    assert.equal(all.view.sharedMaterial.blend, 'screen');
    // Time does not go on in a game that is held, and nothing else moves them.
    const before = JSON.stringify(quadsIn(all.view).map(one => one.corners));
    game.advance(6 / 60);
    assert.equal(JSON.stringify(quadsIn(all.view).map(one => one.corners)), before);
    layer.dispose();
    for (let i = 7; i <= 60; i++) game.advance(i / 60);
    assert.deepEqual(ended, []);
  }));

test('particles: they begin again after the game has, and a box that is asked for with 1 is one', () =>
  play(async (game, artOf) => {
    const file = {
        ...{ maxParticles: 10, lifespan: 500, speed: 100, startSize: 8, endSize: 8, startAlpha: 1, endAlpha: 1 },
        ...{ useEmitterRect: 1, emitterRect: { x: -5, y: -6, width: 10, height: 12 } }
      },
      all = particles(game, { file, art: await artOf('dot', [8, 8]) });
    let frame = 0;
    const frames = count => {
      for (let i = 0; i < count; i++) game.advance(++frame / 60);
      return all.count;
    };
    all.start();
    assert.ok(frames(30) > 0);
    assert.deepEqual({ ...all.view.clipRect }, { x: -5, y: -6, width: 10, height: 12 });
    // `game.restart` sets the time back and calls off what runs. A layer of the game's own is still there afterwards.
    game.begun = game.engine.clock.elapsedSeconds;
    all.stop(true);
    assert.equal(frames(30), 0);
    all.start();
    assert.ok(frames(30) > 0);
  }));

test('particles: one whose picture had lost its empty borders in a sheet is as far off as in Egret 5', () =>
  play(async (game, artOf) => {
    // Pictures of 40 by 40, of which a sheet kept a part. Egret 5 showed the middle of each picture there, for a
    // particle at 200, 150.
    const still = { lifespan: 1000, maxParticles: 1, startSize: 40, endSize: 40, startAlpha: 1, endAlpha: 1 },
      seen = [];
    for (const [width, height] of [
      [40, 40],
      [20, 20],
      [32, 16]
    ]) {
      const all = particles(game, {
        ...{ file: { ...still, middle: { x: width / 2, y: height / 2 } }, art: await artOf('dot', [40, 40]) },
        ...{ x: 200, y: 150 }
      });
      all.start();
      game.advance(game.engine.clock.elapsedSeconds + 0.02);
      const [{ corners }] = quadsIn(all.view);
      seen.push(['x', 'y'].map(axis => all.view[axis] + (corners[0][axis] + corners[2][axis]) / 2));
      // A picture that the game gives later on is a whole one.
      all.art = await artOf('other', [40, 40]);
      game.advance(game.engine.clock.elapsedSeconds + 0.02);
      assert.equal((quadsIn(all.view)[0].corners[0].x + quadsIn(all.view)[0].corners[2].x) / 2, 0);
      all.view.dispose();
    }
    assert.deepEqual(seen, [
      [200, 150],
      [210, 160],
      [204, 162]
    ]);
  }));

const { maps, pictures } = measured('egret5-tilemap.json'),
  say = en => en,
  slotOf = file => path.posix.basename(file).replace('.', '_');
/** A map as `rewrite` makes it of the text, and its pictures. */
async function converted(text, artOf, sizes = pictures) {
  const { map, notes } = readMap(text, {
    ...{ file: 'resource/map/cave.tmx', read: () => undefined, say },
    picture: file => ({ slot: slotOf(file), address: `../pic/${path.posix.basename(file)}` })
  });
  const art = {};
  for (const [name, size] of Object.entries(sizes)) art[slotOf(name)] = await artOf(name, size);
  return { notes, tiles: { file: JSON.parse(mapText(map)), art } };
}
/** Each corner of a quad has to be where the matrix of Egret 5 puts it. */
function sameTile(quad, [file, sx, sy, width, height, a, b, c, d, tx, ty], art, where) {
  assert.equal(quad?.art, art[slotOf(file)], where);
  for (const { u, v, x, y } of quad.corners) {
    near(x, a * (u - sx) + c * (v - sy) + tx, 0.001, where);
    near(y, b * (u - sx) + d * (v - sy) + ty, 0.001, where);
  }
  const [us, vs] = ['u', 'v'].map(axis => quad.corners.map(one => one[axis]));
  near(Math.max(...us) - Math.min(...us), width, 0.001, where);
  near(Math.max(...vs) - Math.min(...vs), height, 0.001, where);
}
for (const [name, old] of Object.entries(maps).filter(([name]) => name !== 'moving'))
  test(`maps: each tile of \`${name}\` is where Egret 5 had it, turned as it was and in the same order`, () =>
    play(async (game, artOf) => {
      const { tiles } = await converted(old.map, artOf),
        map = tilemap(game, { tiles });
      assert.equal(map.layers.length, old.layers.length);
      old.layers.forEach((was, i) => {
        const layer = map.layers[i];
        assert.equal(layer.view.visible, was.visible, `layer ${i}`);
        layer.view.visible = true;
        if (was.kind === 'tiles') {
          assert.deepEqual([layer.name, layer.view.alpha], [was.name, was.alpha]);
          const quads = quadsIn(layer.view);
          assert.equal(quads.length, was.tiles.length, was.name);
          was.tiles.forEach((tile, k) => sameTile(quads[k], tile, tiles.art, `${was.name}, tile ${k}`));
        }
        if (was.kind === 'objects')
          was.objects.forEach((one, k) => {
            const { view } = layer.objects[k],
              { x, y, rotation, visible } = view;
            assert.deepEqual(
              { name: layer.objects[k].name, x, y, rotation, visible },
              { name: one.name, x: one.x, y: one.y, rotation: one.rotation, visible: one.visible }
            );
            view.visible = true;
            if (one.tile) sameTile(quadsIn(view)[0], one.tile, tiles.art, one.name);
            else if (one.turned) {
              const shape = view.getChildAt(0);
              near(shape.rotation, one.turned[0], 0.001, one.name);
              near(shape.scaleX, one.turned[1], 0.001, one.name);
            }
          });
      });
      // The library of Egret 5 took places on odd hexagons for even ones. Here the cell that is seen there answers.
      if (/odd/.test(name)) return;
      for (const [x, y, tile] of old.picks) {
        const { column, row } = map.cellAt(x, y);
        // On a diamond map it gave a place left of the map to the first column.
        if (name === 'diamond' && column < 0) continue;
        assert.equal(map.layers[0].at(column, row), tile, `the place ${x}, ${y}`);
      }
    }));

test('maps: tiles that move show each picture as long as Egret 5 did, over those that stand', () =>
  play(async (game, artOf) => {
    const { tiles } = await converted(maps.moving.map, artOf),
      map = tilemap(game, { tiles }),
      seen = () => quadsIn(map.view).map(({ corners }) => Math.min(...corners.map(one => one.u)) / 16);
    // Egret 5 drew the first of these frames when it had made the map.
    const frames = [seen()];
    for (let frame = 1; frame < maps.moving.frames.length; frame++) {
      game.advance(frame / 60);
      frames.push(seen());
    }
    assert.deepEqual(
      frames,
      maps.moving.frames.map(one => [1, ...one])
    );
  }));

test('maps: cells are read and changed, places and cells answer each other, and what the file says is there', () =>
  play(async (game, artOf) => {
    const { tiles, notes } = await converted(maps.square.map, artOf),
      map = tilemap(game, { tiles, x: 5, y: 6 }),
      floor = map.layer('floor'),
      over = map.layer('over');
    assert.deepEqual([map.view.x, map.view.y], [5, 6]);
    assert.deepEqual(
      map.layers.map(one => one.name),
      ['floor', 'over', 'turned', 'marks', 'hidden', 'sky', 'fog']
    );
    assert.deepEqual([map.properties, floor.properties], [{ music: 'cave_mp3' }, { walk: 'yes' }]);
    assert.deepEqual([floor.at(1, 1), floor.at(-1, 0), floor.at(0, 3)], [6, 0, 0]);
    assert.deepEqual(map.tileOf(6), { tileset: 'ground', id: 5, type: 'water', properties: { deep: 3 } });
    // The bits of a tile that is turned over are no part of its number.
    assert.equal(map.layer('turned').at(0, 0), 1);
    // A change is seen from the next frame on.
    const before = quadsIn(over.view).length;
    over.set(1, 0, 17);
    over.set(0, 0, 0);
    over.set(9, 9, 1);
    game.advance(1 / 60);
    const quads = quadsIn(over.view);
    assert.equal(quads.length, before);
    assert.equal(quads[0].art, tiles.art.box_png);
    assert.deepEqual([over.at(0, 0), over.at(1, 0)], [0, 17]);
    assert.throws(() => map.layer('cellar'), /The map has no layer called cellar\./);
    const [gate, pond, , field, tree] = map.layer('marks').objects,
      { view, ...said } = gate;
    assert.deepEqual(said, {
      ...{ id: 1, name: 'gate', type: 'door', x: 10, y: 20, width: 30, height: 12, rotation: 0, tile: 0, points: [] },
      properties: { to: 'cave', cost: 5 }
    });
    assert.deepEqual([pond.rotation, field.points.length, tree.tile], [30, 3, 14]);
    view.dispose();
    assert.equal(map.layer('marks').view.numChildren, 5);
    // The picture of a layer lies in the corner of the map, and begins where the layer does.
    const [sky] = quadsIn(map.layer('fog').view);
    assert.equal(sky.art, tiles.art.sky_png);
    assert.deepEqual(
      [sky.corners[0], sky.corners[2]].map(({ x, y, u, v }) => [x, y, u, v].map(Math.round)),
      [
        [3, 4, 3, 4],
        [30, 20, 30, 20]
      ]
    );
    assert.deepEqual(notes, [
      "the picture of the layer `sky` is hidden, as it was in Egret 5: `map.layer('sky').view.visible = true` shows it"
    ]);
    for (const name of Object.keys(maps).filter(one => one !== 'moving')) {
      const { tiles } = await converted(maps[name].map, artOf),
        { placeOf, cellAt, file } = tilemap(game, { tiles });
      for (const [column, row] of [
        [0, 0],
        [2, 1],
        [3, 2]
      ]) {
        const { x, y } = placeOf(column, row);
        assert.deepEqual(cellAt(x + file.tilewidth / 2, y + file.tileheight / 2), { column, row }, name);
      }
    }
  }));

const sheet = (columns, rows) =>
  `<tileset firstgid="1" name="cave" tilewidth="16" tileheight="16" tilecount="${columns * rows}" columns="${columns}"><image source="cave.png" width="${columns * 16}" height="${rows * 16}"/></tileset>`;
const mapOf = (width, height, inside, more = '') =>
  `<map version="1.0" orientation="orthogonal" width="${width}" height="${height}" tilewidth="16" tileheight="16" ${more}>${inside}</map>`;
const cellsOf = (numbers, name = 'floor') => `<layer name="${name}"><data encoding="csv">${numbers}</data></layer>`;

test('maps: staggered diamonds, which Egret 5 refused, stand where Tiled puts them', () =>
  play(async (game, artOf) => {
    // Every second row, or column, is moved by half a cell, and rows of diamonds lie half a cell apart.
    const places = {
      'y odd': (column, row) => [column * 32 + (row % 2) * 16, row * 8],
      'y even': (column, row) => [column * 32 + ((row + 1) % 2) * 16, row * 8],
      'x odd': (column, row) => [column * 16, row * 16 + (column % 2) * 8],
      'x even': (column, row) => [column * 16, row * 16 + ((column + 1) % 2) * 8]
    };
    for (const [name, place] of Object.entries(places)) {
      const [axis, index] = name.split(' '),
        text = `<map version="1.0" orientation="staggered" staggeraxis="${axis}" staggerindex="${index}" width="3" height="4" tilewidth="32" tileheight="16">${sheet(4, 3)}${cellsOf([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])}</map>`,
        { tiles } = await converted(text, artOf, { 'cave.png': [64, 48] }),
        { placeOf, cellAt, layer } = tilemap(game, { tiles }),
        drawn = quadsIn(layer('floor').view).map(({ corners: [{ x, y }] }) => [x, y].join());
      assert.equal(drawn.length, 12);
      for (let row = 0; row < 4; row++)
        for (let column = 0; column < 3; column++) {
          const [x, y] = place(column, row);
          assert.deepEqual(placeOf(column, row), { x, y }, `${name}: ${column}, ${row}`);
          assert.deepEqual(cellAt(x + 16, y + 8), { column, row }, `${name}: ${column}, ${row}`);
          assert.ok(drawn.includes([x, y].join()), `${name}: ${column}, ${row}`);
        }
    }
  }));

test('maps: of a large one only what is near the screen is drawn, wherever the map is moved to', () =>
  play(async (game, artOf) => {
    const [width, height] = [200, 200],
      text = mapOf(width, height, sheet(4, 2) + cellsOf(Array.from({ length: width * height }, (_, i) => (i % 8) + 1))),
      { tiles } = await converted(text, artOf, { 'cave.png': [64, 32] }),
      map = tilemap(game, { tiles }),
      /** Whether each cell on the screen is drawn, and how many are in all. */
      look = () => {
        const drawn = new Set(
          quadsIn(map.view).map(({ corners }) => {
            const [x, y] = ['x', 'y'].map(axis => Math.min(...corners.map(one => one[axis])));
            return `${x / 16} ${y / 16}`;
          })
        );
        const { x, y } = map.view;
        for (let column = Math.floor(-x / 16); column < Math.ceil((640 - x) / 16); column++)
          for (let row = Math.floor(-y / 16); row < Math.ceil((480 - y) / 16); row++)
            if (column >= 0 && row >= 0 && column < width && row < height) assert.ok(drawn.has(`${column} ${row}`));
        return drawn.size;
      };
    assert.ok(look() < 6000);
    let frame = 0;
    for (const [x, y] of [
      [-700, -30],
      [-1333, -1999],
      [-3200 + 640, -3200 + 480]
    ]) {
      Object.assign(map.view, { x, y });
      game.advance(++frame / 60);
      assert.ok(look() < 6000);
      // Nor does what was left behind stay on the stage unseen: a frame holds 65,536 triangles, hidden ones too.
      assert.ok(heldIn(map.view) < 6000);
    }
    // A cell that nobody saw is as it was made when it comes into sight.
    map.layer('floor').set(0, 0, 3);
    Object.assign(map.view, { x: 0, y: 0 });
    game.advance(++frame / 60);
    const corner = quadsIn(map.view).find(({ corners }) => corners.every(one => one.x <= 16 && one.y <= 16));
    assert.equal(Math.min(...corner.corners.map(one => one.u)), 32);
  }));

test('maps: an empty one that the game fills, and one in a window that opens, draw what is near the screen too', () =>
  play(async (game, artOf) => {
    const [width, height] = [200, 200],
      empty = Array(width * height).fill(0),
      { tiles } = await converted(mapOf(width, height, sheet(4, 2) + cellsOf(empty)), artOf, { 'cave.png': [64, 32] }),
      around = game.ui.addChild(new egret.Sprite());
    // A window grows out of nothing. No place on the screen has one in it as long as its scale is 0.
    Object.assign(around, { scaleX: 0, scaleY: 0 });
    const map = tilemap(game, { tiles, layer: around }),
      floor = map.layer('floor');
    for (let row = 0; row < height; row++)
      for (let column = 0; column < width; column++) floor.set(column, row, 1 + (column % 8));
    game.advance(1 / 60);
    assert.equal(quadsIn(map.view).length, 0);
    Object.assign(around, { scaleX: 1, scaleY: 1 });
    game.advance(2 / 60);
    const near = quadsIn(map.view).length;
    assert.ok(near >= 40 * 30 && near < 6000, String(near));
    // Taken out again, they leave nothing behind.
    for (let cell = 0; cell < width * height; cell++) floor.set(cell % width, Math.floor(cell / width), 0);
    game.advance(3 / 60);
    assert.equal(quadsIn(map.view).length, 0);
  }));

test('maps: tiles are cut as Tiled cuts them, also where the borders of a set are not as wide as its gaps', () =>
  play(async (game, artOf) => {
    for (const [margin, spacing] of [
      [0, 0],
      [1, 1],
      [0, 2],
      [2, 0],
      [2, 1]
    ]) {
      const size = count => 2 * margin + count * 16 + (count - 1) * spacing,
        [wide, high] = [size(4), size(2)],
        set = `<tileset firstgid="1" name="cave" tilewidth="16" tileheight="16" margin="${margin}" spacing="${spacing}"><image source="cave.png" width="${wide}" height="${high}"/></tileset>`,
        { tiles, notes } = await converted(mapOf(4, 2, set + cellsOf([1, 2, 3, 4, 5, 6, 7, 8])), artOf, {
          'cave.png': [wide, high]
        }),
        map = tilemap(game, { tiles }),
        what = `a border of ${margin} and gaps of ${spacing}`;
      assert.equal(tiles.file.tilesets[0].columns, 4, what);
      assert.deepEqual(
        quadsIn(map.view).map(({ corners: [{ u, v }] }) => [u, v].map(Math.round)),
        Array.from({ length: 8 }, (_, i) => [i % 4, Math.floor(i / 4)].map(at => margin + at * (16 + spacing))),
        what
      );
      // Egret 5 took the one for the other, so such a map looks otherwise now.
      assert.deepEqual(
        notes,
        margin === spacing
          ? []
          : [
              `the tiles of \`cave\` are cut as Tiled cuts them, with a margin of ${margin} and a spacing of ${spacing}. Egret 5 took the one for the other and cut beside them`
            ]
      );
      map.view.dispose();
    }
  }));

test('maps: a layer with too many or too few cells is still a layer', () =>
  play(async (game, artOf) => {
    const text = mapOf(2, 2, sheet(4, 2) + cellsOf([1, 2, 3, 4, 5, 6], 'more') + cellsOf([7], 'fewer')),
      { tiles } = await converted(text, artOf, { 'cave.png': [64, 32] }),
      map = tilemap(game, { tiles }),
      [more, fewer] = [map.layer('more'), map.layer('fewer')];
    assert.deepEqual([quadsIn(more.view).length, quadsIn(fewer.view).length], [4, 1]);
    fewer.set(1, 1, 8);
    game.advance(1 / 60);
    assert.deepEqual([fewer.at(1, 1), quadsIn(fewer.view).length], [8, 2]);
  }));

test('maps: a picture that is smaller than the file says is cut off where it ends', () =>
  play(async (game, artOf) => {
    const things =
        '<tileset firstgid="1" name="things" tilewidth="20" tileheight="30" columns="0"><tile id="0"><image source="jar.png" width="12" height="18"/></tile></tileset>',
      turned = 0x80000000 + 0x40000000 + 1,
      { tiles } = await converted(mapOf(2, 1, things + cellsOf([1, turned])), artOf, { 'jar.png': [12, 18] }),
      map = tilemap(game, { tiles }),
      [plain, over] = quadsIn(map.view).map(({ corners }) =>
        corners.map(({ u, v, x, y }) => [u, v, x, y].map(Math.round))
      );
    // Egret 5 cuts so much as the tiles of the set are large out of the corner of the picture. Beyond it is nothing.
    assert.deepEqual(plain, [
      [0, 0, 0, -14],
      [12, 0, 12, -14],
      [12, 18, 12, 4],
      [0, 18, 0, 4]
    ]);
    assert.deepEqual(over, [
      [12, 18, 24, -2],
      [0, 18, 36, -2],
      [0, 0, 36, 16],
      [12, 0, 24, 16]
    ]);
  }));

test('maps: a file is read with the pictures that it names, by their slots or by their files', () =>
  play(async (game, artOf) => {
    const { tiles } = await converted(maps.square.map, artOf),
      asked = [],
      ui = { load: async names => void asked.push(...names), pictures: { art: name => tiles.art[name] } },
      address = file => `data:application/json,${encodeURIComponent(JSON.stringify(file))}`,
      read = await loadTiles(ui, address(tiles.file));
    assert.deepEqual(asked.sort(), ['box_png', 'ground_png', 'jar_png', 'sky_png', 'trees_png']);
    assert.deepEqual(read.file, tiles.file);
    // What Tiled itself exports has no slots.
    const plain = {
      ...tiles.file,
      layers: [],
      tilesets: [{ firstgid: 1, tilewidth: 8, tileheight: 8, image: 'a/b.c.png' }]
    };
    asked.length = 0;
    await loadTiles(ui, address(plain));
    assert.deepEqual(asked, ['b_c_png']);
    await assert.rejects(loadTiles(ui, null), /is its slot filled\?/);
  }));

test('maps: what Tiled packs is unpacked, tilesets in files of their own are taken in, and the engine reads it too', () => {
  const numbers = [1, 2, 3, 4, 0, 6],
    bytes = Buffer.alloc(24),
    packed = (kind, data) =>
      `<layer name="${kind}" width="3" height="2"><data encoding="base64" compression="${kind}">\n  ${data.toString('base64')}\n</data></layer>`;
  numbers.forEach((one, i) => bytes.writeUInt32LE(one, i * 4));
  const files = {
    'resource/tiles/cave.tsx': `<?xml version="1.0"?>${sheet(4, 2).replace(' firstgid="1"', '')}`
  };
  const text = mapOf(
      3,
      2,
      `<!-- a cave --><properties><property name="tale">one &quot;line&quot;
and another</property></properties><tileset firstgid="1" source="../tiles/cave.tsx"/>${packed('zlib', deflateSync(bytes))}${packed('gzip', gzipSync(bytes))}<objectgroup name="words"><object id="1" x="1" y="2" width="30" height="9"><text pixelsize="9" color="#ff0000">Mind the "step"</text></object></objectgroup>`
    ),
    asked = [],
    { map } = readMap(text, {
      ...{ file: 'resource/map/cave.tmx', read: file => files[file], say },
      picture: (file, from) => (asked.push([file, from]), { slot: 'cave_png', address: '../tiles/cave.png' })
    });
  assert.deepEqual(asked, [['resource/tiles/cave.png', 'resource/tiles/cave.tsx']]);
  const [set] = map.tilesets;
  assert.deepEqual([set.firstgid, set.columns, set.image], [1, 4, '../tiles/cave.png']);
  assert.deepEqual(set.properties, [{ name: 'slot', type: 'string', value: 'cave_png' }]);
  assert.deepEqual(
    map.layers.slice(0, 2).map(one => one.data),
    [numbers, numbers]
  );
  assert.equal(map.properties[0].value, 'one "line"\nand another');
  assert.deepEqual(map.layers[2].objects[0].text, { pixelsize: '9', color: '#ff0000', text: 'Mind the "step"' });
  // The engine has a reader of its own for what Tiled exports, and takes this for that.
  const known = importTiledMap(JSON.parse(mapText(map)));
  assert.deepEqual([known.width, known.height, [...known.layers[0].data]], [3, 2, numbers]);
});

test('maps: one that Egret 5 could not read either is told with its reason', () => {
  const read = text => () =>
    readMap(text, { file: 'resource/map/cave.tmx', read: () => undefined, picture: () => undefined, say });
  assert.throws(read('<tileset/>'), /It is no map of Tiled\./);
  assert.throws(read(mapOf(1, 1, '', 'infinite="1"')), /It has no end/);
  assert.throws(
    read(mapOf(1, 1, '<layer name="floor"><data encoding="base64" compression="lzma">AAAA</data></layer>')),
    /Its cells are packed with lzma\./
  );
  assert.throws(
    read(mapOf(1, 1, '<tileset firstgid="1" source="cave.tsx"/>')),
    /resource\/map\/cave\.tsx is not there/
  );
  assert.match(
    read(mapOf(1, 1, `<group name="attic">${cellsOf([1])}</group>`))().notes.join(),
    /the layers in the group `attic` are left out, as in Egret 5/
  );
});

const fire = { maxParticles: 5, lifespan: 300, emitter: { x: 0, y: 0 }, startSize: 4, endSize: 4 };
/** Brings the resources of a small project over. */
async function bring(files, options = {}) {
  const owner = folder(files),
    out = folder(),
    resources = readResources(owner),
    assets = await takeAssets({ owner, resources, out, projectId: 'cave', say, ...options });
  return { out, assets };
}
test('rewrite: a particle system finds its picture by the name of either, and one without a picture is told', async () => {
  const { assets } = await bring(
    {
      'resource/fx/fire.json': fire,
      'resource/fx/fire.png': paint(4, 4),
      'resource/fx/smoke.json': { ...fire, texture: 'puff.png' },
      'resource/fx/puff.png': paint(4, 4),
      'resource/fx/rain.json': fire,
      'resource/pic/drop.png': paint(2, 2),
      'resource/fx/snow.json': fire,
      'resource/fx/late.json': fire,
      'resource/fx/late.png': paint(6, 6),
      'resource/default.res.json': {
        groups: [],
        resources: [
          { name: 'fire_json', type: 'json', url: 'fx/fire.json' },
          { name: 'smoke_json', type: 'json', url: 'fx/smoke.json' },
          { name: 'rain_json', type: 'json', url: 'fx/rain.json' },
          { name: 'rain_png', type: 'image', url: 'pic/drop.png' },
          { name: 'snow_json', type: 'json', url: 'fx/snow.json' }
        ]
      }
    },
    { mentions: 'RES.getResByUrl(`resource/fx/${name}.json`)' }
  );
  assert.deepEqual(assets.particles, {
    fire_json: { picture: 'fire_png', ...fire },
    smoke_json: { picture: 'puff_png', ...fire, texture: 'puff.png' },
    rain_json: { picture: 'rain_png', ...fire },
    snow_json: fire,
    late_json: { picture: 'late_png', ...fire }
  });
  assert.deepEqual(assets.data, []);
  assert.deepEqual(assets.problems, [
    'resource/fx/snow.json is a particle system, and no picture goes by its name. Give `particles` the one that the game shows with it.'
  ]);
});

test('rewrite: a particle system tells what a sheet had kept of its picture, and only then', async () => {
  const part = (x, more) => ({ x, y: 0, w: 8, h: 6, offX: 0, offY: 0, sourceW: 8, sourceH: 6, ...more }),
    { assets } = await bring({
      'resource/fx.json': {
        file: 'fx.png',
        frames: { spark_png: part(0, { offX: 5, offY: 2, sourceW: 20, sourceH: 10 }), star_png: part(8) }
      },
      ...{ 'resource/fx.png': paint(16, 6), 'resource/spark.json': fire, 'resource/star.json': fire },
      'resource/default.res.json': {
        groups: [],
        resources: [
          { name: 'spark_json', type: 'json', url: 'spark.json' },
          { name: 'star_json', type: 'json', url: 'star.json' },
          { name: 'fx_json', type: 'sheet', subkeys: 'spark_png,star_png', url: 'fx.json' }
        ]
      }
    });
  assert.deepEqual(assets.particles, {
    spark_json: { picture: 'spark_png', middle: { x: 4, y: 3 }, ...fire },
    star_json: { picture: 'star_png', ...fire }
  });
});

test('rewrite: a map becomes a slot with the pictures that it names, and one that cannot stays as text', async () => {
  const text = mapOf(2, 1, sheet(4, 2) + cellsOf([1, 2])),
    endless = mapOf(1, 1, '', 'infinite="1"'),
    { out, assets } = await bring({
      'resource/map/cave.tmx': text,
      'resource/map/cave.png': paint(64, 32),
      'resource/map/lost.tmx': text.replace('cave.png', 'lost.png'),
      'resource/map/endless.tmx': endless,
      'resource/default.res.json': {
        groups: [],
        resources: [
          { name: 'cave_tmx', type: 'text', url: 'map/cave.tmx' },
          { name: 'wall_png', type: 'image', url: 'map/cave.png' },
          { name: 'lost_tmx', type: 'bin', url: 'map/lost.tmx' },
          { name: 'endless_tmx', type: 'text', url: 'map/endless.tmx' }
        ]
      }
    }),
    slot = assets.slots.find(one => one.id === 'cave_tmx'),
    map = JSON.parse(fs.readFileSync(path.join(out, slot.file), 'utf8')),
    [set] = map.tilesets;
  assert.deepEqual(assets.maps, { cave_tmx: 'cave_tmx', lost_tmx: 'lost_tmx' });
  assert.deepEqual(assets.origins.cave_tmx, { from: 'resource/map/cave.tmx', made: 'converted' });
  assert.deepEqual(set.properties, [{ name: 'slot', type: 'string', value: 'wall_png' }]);
  // Tiled finds the picture from where the map stands now.
  assert.ok(fs.existsSync(path.join(out, path.dirname(slot.file), set.image)), set.image);
  assert.deepEqual(map.layers[0].data, [1, 2]);
  assert.deepEqual(assets.texts, { endless_tmx: endless });
  assert.deepEqual(assets.problems, [
    'resource/map/lost.tmx asks for resource/map/lost.png, which the project does not have.',
    'resource/map/endless.tmx was not turned into a map: It has no end, which Egret 5 did not read. Its text is in `TEXTS`.'
  ]);
});

test('rewrite: the kit has these parts for a game that has such things or asks for them, and for no other', {
  skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.'
}, async () => {
  const begin = async (source, files = {}) => {
    const owner = folder({
        ...{ 'egretProperties.json': { engineVersion: '5.4.1', modules: [{ name: 'egret' }] } },
        ...{ 'tsconfig.json': { include: ['src', 'libs'] }, 'src/Main.ts': source },
        'index.html':
          '<div class="egret-player" data-entry-class="Main" data-content-width="640" data-content-height="960"></div><script src="libs/modules/particle/particle.min.js"></script>',
        'libs/modules/egret/egret.js': 'egret.Capabilities.engineVersion = "5.4.1";',
        'libs/modules/egret/egret.web.js': '',
        'libs/modules/egret/egret.d.ts': 'declare namespace egret { class Sprite { } }',
        ...files
      }),
      out = path.join(folder(), 'cave');
    await beginRewrite({
      ...{ source: owner, out, typescript: compiler, engineVersion: '7.5.0', language: 'zh' },
      study: folder({ 'ledger.json': { units: [], page: {}, missing: [], play: null, skins: [] } })
    });
    return {
      read: name => fs.readFileSync(path.join(out, name), 'utf8'),
      kit: fs.readdirSync(path.join(out, 'src/kit')).sort()
    };
  };
  const plain = ['effects.ts', 'files.ts', 'frames.ts', 'motion.ts', 'picture.ts', 'shading.ts'];
  const bare = await begin('class Main extends egret.Sprite { }');
  assert.deepEqual(bare.kit, plain);
  assert.doesNotMatch(bare.read('design.md'), /ColorMatrixFilter/);
  // The plan names the files that make pictures in code, and what does it now.
  const grey = await begin('class Main { filters = [new egret.ColorMatrixFilter([]), new egret.BlurFilter(4, 0)]; }');
  assert.match(
    grey.read('design.md'),
    /^- `ColorMatrixFilter`.*`setEffect\(node, \{ matrix: GRAY \}\)`.* `src\/Main\.ts`$/m
  );
  assert.match(grey.read('design.md'), /^- `BlurFilter`.*`blurY`.* `src\/Main\.ts`$/m);
  assert.deepEqual(
    (await begin('class Main { run(): void { new particle.GravityParticleSystem(null, null).start(); } }')).kit,
    ['effects.ts', 'files.ts', 'frames.ts', 'motion.ts', 'particles.ts', 'picture.ts', 'shading.ts']
  );
  const { read, kit } = await begin('class Main extends egret.Sprite { }', {
    'resource/fx/fire.json': fire,
    'resource/fx/fire.png': paint(4, 4),
    'resource/map/cave.tmx': mapOf(2, 1, sheet(4, 2) + cellsOf([1, 2])),
    'resource/map/cave.png': paint(64, 32),
    'resource/default.res.json': {
      groups: [{ name: 'preload', keys: 'fire_json,cave_tmx' }],
      resources: [
        { name: 'fire_json', type: 'json', url: 'fx/fire.json' },
        { name: 'flame_png', type: 'image', url: 'fx/fire.png' },
        { name: 'cave_tmx', type: 'text', url: 'map/cave.tmx' }
      ]
    }
  });
  assert.deepEqual(kit, [
    'effects.ts',
    'files.ts',
    'frames.ts',
    'motion.ts',
    'particles.ts',
    'picture.ts',
    'shading.ts',
    'tilemap.ts'
  ]);
  assert.match(
    read('src/data/particles.ts'),
    /export const PARTICLES = \{\n {2}fire_json: \{ picture: 'flame_png', maxP/
  );
  // A group that loads a system has its picture as well.
  assert.match(read('src/data/pictures.ts'), /first: \{\n {4}pictures: \[\n {6}'flame_png'\n/);
  const plan = read('design.md');
  assert.match(plan, /^\| 粒子配置 \| 1 \| `src\/data\/particles\.ts`, `src\/kit\/particles\.ts` \|$/m);
  assert.match(plan, /^\| Tiled 地图 \| 1 \| `cave_tmx`, `src\/kit\/tilemap\.ts` \|$/m);
});

test('study: a map that the game shows is a thing that it does, as a particle system is', {
  skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.'
}, () => {
  const library = (name, declared) => ({
      [`libs/${name}/${name}.js`]: '',
      [`libs/${name}/${name}.d.ts`]: `declare namespace ${name} { ${declared} }`
    }),
    owner = folder({
      'egretProperties.json': {
        engineVersion: '5.4.1',
        modules: [{ name: 'egret' }, ...['tiled', 'particle'].map(name => ({ name, path: `./libs/${name}` }))]
      },
      ...{ 'tsconfig.json': { include: ['src'] }, 'libs/modules/egret/egret.d.ts': '' },
      'index.html': '<div class="egret-player" data-entry-class="Main"></div>',
      ...library(
        'tiled',
        `class TMXTilemap { constructor(width: number, height: number, data: any, url: string); }
class TMXUtils { static create(width: number, height: number, url: string, parent: any): void; }`
      ),
      ...library(
        'particle',
        'class GravityParticleSystem { constructor(texture: any, config: any); start(time: number): void; }'
      ),
      'src/Main.ts': `class Main {
  begin(data: any): void {
    const map = new tiled.TMXTilemap(2000, 2000, data, 'resource/map/cave.tmx');
    const fire = new particle.GravityParticleSystem(null, data);
    fire.start(1500);
    tiled.TMXUtils.create(2000, 2000, 'resource/map/hall.tmx', this);
  }
}
`
    }),
    { units } = readSources({
      words: EGRET5_WORDS,
      ...{ compiler: findCompiler(compiler, owner).compiler, project: readClassicProject(owner, {}), entry: 'Main' }
    });
  assert.deepEqual(
    units.flatMap(({ does }) => does.map(one => `${one.line} ${one.kind} ${one.what}`)),
    [
      "3 map new tiled.TMXTilemap(2000, 2000, data, 'resource/map/cave.tmx')",
      '4 particles new particle.GravityParticleSystem(null, data) · start(1500)',
      "6 map tiled.TMXUtils.create(2000, 2000, 'resource/map/hall.tmx', this)"
    ]
  );
});

test('the lines that the skill gives for them pass a strict compiler, and so do these parts of the kit', {
  skip:
    !fs.existsSync(path.join(root, 'packages/engine/dist/web/skin.d.ts')) &&
    'Build the engine with its skin interface to check the types.'
}, () => {
  const [lines, chinese] = ['rewrite.md', 'rewrite.zh-CN.md'].map(name => {
    const text = fs.readFileSync(path.join(root, 'tools/egret-migrate/skill', name), 'utf8');
    return /```ts\n(const file = PARTICLES\.[^`]*)```/.exec(text)?.[1];
  });
  assert.ok(lines);
  assert.equal(chinese, lines);
  const files = Object.fromEntries(
      ['motion', 'picture', 'particles', 'tilemap', 'files'].map(name => [
        `src/kit/${name}.ts`,
        fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/kit', `${name}.ts`), 'utf8')
      ])
    ),
    dir = folder({
      ...files,
      'src/data/particles.ts': `export const PARTICLES = { fire_json: ${JSON.stringify({ picture: 'fire_png', ...fire, blendMode: 1 })} };`,
      'src/use.ts': `import type { PlayGame, SkinUi, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { PARTICLES } from './data/particles.ts';
import { particles, type Particles } from './kit/particles.ts';
import { loadTiles, tilemap, type MapObject } from './kit/tilemap.ts';

export async function use(game: PlayGame, wing: WingContext, ui: SkinUi, box: Sprite, done: () => void) {
${lines}
  // What the table after these lines names.
  const again: Particles = fire,
    first: MapObject | undefined = doors[0];
  again.art = ui.pictures.art('fire_png')!;
  again.gravityY = again.startSize + again.maxParticles;
  cave.layer('floor').set(3, 4, cave.layer('floor').at(column, row));
  return [first?.name, cave.layers.length, cave.file.backgroundcolor, cave.tileOf(3).properties.deep];
}
`,
      'types/egret2d.d.ts': [...SINGLE_FILE_ENTRIES, ...STUDIO_ENTRIES].map(one => `export * from '${one}';\n`).join('')
    }),
    paths = {
      ...Object.fromEntries(
        [...workspaceModules(root)].map(([name, file]) => [name, [file.replace(/\.js$/, '.d.ts')]])
      ),
      '@egret/2d': [path.join(dir, 'types/egret2d.d.ts')],
      '@egret/wing/runtime': [path.join(root, 'Wing/server/project-types/egret7-wing.d.ts')]
    },
    compilerOptions = {
      ...{ target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', allowImportingTsExtensions: true },
      ...{ noEmit: true, strict: true, noUncheckedIndexedAccess: true, skipLibCheck: true, types: [], paths }
    };
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions, include: ['src/**/*'] }));
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', dir, '--pretty', 'false'],
    { cwd: dir, encoding: 'utf8' }
  );
  assert.equal((stdout + stderr).trim(), '');
});
