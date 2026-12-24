// SPDX-License-Identifier: Apache-2.0
// Armatures of DragonBones in the project that `egret-migrate rewrite` begins: the converter and `src/kit/actor.ts`
// together, on a genuine engine, against what the runtime of Egret 5.4.1 showed and told for the same skeletons. The
// skeletons and the numbers are in tests/fixtures/egret5-bones.json.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import * as egret from '@egret/engine';
import { takeAssets } from '../../tools/egret-migrate/rewrite/assets.mjs';
import { convertFiles } from '../../tools/egret-migrate/rewrite/bones/convert.mjs';
import { isPacked, unpack } from '../../tools/egret-migrate/rewrite/bones/dbbin.mjs';
import { readResources } from '../../tools/egret-migrate/rewrite/resources.mjs';
import { takeSkeletons } from '../../tools/egret-migrate/rewrite/skeletons.mjs';
import { pack } from '../fixtures/dbbin-writer.mjs';
import { host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  measured = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/egret5-bones.json'), 'utf8'));
const { deep, cues } = measured.skeletons;
measured.skeletons.deep = { ...deep, armature: [...deep.armature, ...cues.armature] };

// The entry `@egret/2d` in small, and the file of the kit beside it.
const project = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'egret5-bones-'));
after(() => fs.rmSync(project, { recursive: true, force: true }));
for (const [name, text] of Object.entries({
  'package.json': '{ "type": "module" }',
  'node_modules/@egret/2d/package.json': '{ "name": "@egret/2d", "type": "module", "exports": "./index.mjs" }',
  'node_modules/@egret/2d/index.mjs': `export * from ${JSON.stringify(import.meta.resolve('@egret/engine'))};\n`,
  'actor.ts': fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/kit/actor.ts'), 'utf8')
})) {
  fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
  fs.writeFileSync(path.join(project, name), text);
}
const { Actor, Cast, loadRig } = await import(pathToFileURL(path.join(project, 'actor.ts')).href);

/** A sheet without drawings: what counts here is where things stand. */
const blank = ({ width, height }) => {
  const png = new PNG({ width, height });
  png.data.fill(255);
  return PNG.sync.write(png);
};
const convert = (skeleton, more = {}) =>
  convertFiles(skeleton, measured.sheet, blank(measured.sheet), { name: skeleton.name, ...more });
const inline = (type, text) => `data:${type},${encodeURIComponent(text)}`;
/** The skeletons of a converted file by their armatures. The files are read from addresses that carry them. */
async function rigsOf(made, game) {
  const rigs = {};
  for (const { armature, file } of made.actors) {
    const document = JSON.parse(made.files.get(file)),
      atlas = [...made.files.keys()].find(name => name.endsWith('.atlas'));
    document._wingBonesMeta.atlasUrl = inline('text/plain', made.files.get(atlas));
    rigs[armature] = await loadRig(game, inline('application/json', JSON.stringify(document)));
  }
  return rigs;
}
async function onStage(run) {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    layer = scope.use(new egret.Sprite()),
    texture = egret.createTexture(
      egret.createImageData2D({ width: 4, height: 4, pixels: new Uint8Array(4 * 4 * 4).fill(255) })
    ),
    type = egret.createAssetType('bones-sheet', egret.isTexture);
  engine.stage.addChild(layer);
  engine.assets.register(type, { load: async () => texture, dispose: value => value.dispose() });
  const loadTexture = () => engine.assets.acquire(egret.createAssetRef(type, 'sheet'));
  try {
    await run({ layer, game: { browser: { loadTexture } } });
  } finally {
    await engine.dispose();
  }
}

/** Puts an actor on the stage and writes down what it tells, as the measured rows are written. */
function begin(rig, layer) {
  const cast = new Cast(),
    actor = cast.add(new Actor(rig)),
    told = [],
    last = name => name.slice(name.lastIndexOf('/') + 1),
    row = ({ name, clip, bone, slot, ints, floats, strings, ...one }, kind) => {
      const data = [
        ints ?? [one.int].filter(Boolean),
        floats ?? [one.float].filter(Boolean),
        strings ?? [one.string].filter(Boolean)
      ];
      told.push([
        cast.step,
        kind,
        name,
        last(clip),
        last(bone ?? ''),
        last(slot ?? ''),
        ...(data.flat().length ? [data] : [])
      ]);
    };
  layer.addChild(actor);
  actor.onEvent(event => row(event, 'mark'));
  actor.onLoop(clip => told.push([cast.step, 'loop', clip]));
  actor.onEnd(clip => told.push([cast.step, 'end', clip]));
  cast.onSound(sound => row(sound, 'sound'));
  return { cast, actor, told };
}

/** Brings the resources of a small project over, as `rewrite` does. */
async function bring(files, resources) {
  const dir = fs.mkdtempSync(path.join(project, 'game-')),
    owner = path.join(dir, 'old');
  for (const [name, content] of Object.entries({ ...files, 'resource/default.res.json': { groups: [], resources } })) {
    const file = path.join(owner, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content instanceof Uint8Array ? content : JSON.stringify(content));
  }
  const say = en => en,
    list = readResources(owner),
    assets = await takeAssets({ owner, resources: list, out: path.join(dir, 'new'), projectId: 'stall', say }),
    problems = [...list.problems, ...assets.problems],
    actors = takeSkeletons({ owner, resources: list, assets, projectId: 'stall', say, problems });
  return { actors, assets, problems, read: file => fs.readFileSync(path.join(dir, 'new', file)) };
}

/** Plays the measured plays with skeletons that `read` has read, and holds each step to what Egret 5 did. */
const followPlays = (read, skip = []) =>
  onStage(async ({ layer, game }) => {
    const rigs = {};
    for (const [name, skeleton] of Object.entries(measured.skeletons))
      rigs[name] = await rigsOf(convert(read(skeleton)), game);
    for (const [name, { skeleton, armature, steps, events, shown }] of Object.entries(measured.plays)) {
      if (skip.includes(skeleton)) continue;
      const { cast, actor, told } = begin(rigs[skeleton][armature], layer);
      cast.step = -1;
      for (const { dt, count, does = [] } of steps)
        for (let i = 0; i < count; i++) {
          cast.step++;
          if (!i) for (const [method, ...args] of does) actor[method](...args);
          cast.update(dt === '1/60' ? 1 / 60 : dt);
          const want = shown[cast.step];
          if (!want) continue;
          // A clip that gave an order has shown its last picture, and the next one has begun already.
          if (told.at(-1)?.[0] !== cast.step)
            for (const [slot, picture] of Object.entries(want.pictures)) assert.equal(actor.shows(slot), picture, name);
          for (const [bone, [x, y, rotation, scaleX = 1, scaleY = 1]] of Object.entries(want.bones)) {
            const now = actor.bone(bone),
              turn = ((now.rotation - rotation + 540) % 360) - 180,
              far =
                Math.hypot(now.x - x, now.y - y) +
                (Math.abs(turn) * Math.PI) / 6 +
                30 * (Math.abs(now.scaleX - scaleX) + Math.abs(now.scaleY - scaleY));
            assert.ok(far < 0.6, `${name}, step ${cast.step}: ${bone} is ${far.toFixed(2)} pixels off`);
          }
        }
      assert.deepEqual(told, events, name);
      actor.dispose();
    }
  });

test('RB01 clips play, sound, order other clips and repeat step by step as in Egret 5, in nested armatures too', () =>
  followPlays(skeleton => skeleton));

test('RB05 a binary skeleton shows and tells what the same one in JSON does', async () => {
  await followPlays(
    skeleton => {
      const bytes = pack(skeleton);
      assert.ok(isPacked(bytes));
      return unpack(bytes);
      // Where keys without a length stand between others the two forms differ in Egret 5 as well.
    },
    ['odd']
  );
  const bytes = pack(measured.skeletons.cues);
  for (const length of [40, bytes.length >> 1, bytes.length - 40])
    assert.throws(() => unpack(bytes.subarray(0, length)), /cut off/);
  assert.equal(isPacked(Buffer.from('{"armature":[]}')), false);
});

test('RB06 a binary skeleton comes along from the resource list, and once where its JSON lies beside it', async () => {
  const { cues } = measured.skeletons,
    sheet = { ...measured.sheet, name: 'cues' },
    files = {
      'resource/bones/cues_ske.dbbin': pack(cues),
      'resource/bones/cues_tex.json': { ...sheet, imagePath: 'cues_tex.png' },
      'resource/bones/cues_tex.png': blank(sheet)
    },
    resources = [
      { name: 'cues_ske', type: 'bin', url: 'bones/cues_ske.dbbin' },
      { name: 'cues_tex', type: 'json', url: 'bones/cues_tex.json' },
      { name: 'cues_png', type: 'image', url: 'bones/cues_tex.png' }
    ];
  const { actors, assets, problems, read } = await bring(files, resources);
  assert.deepEqual(problems, []);
  assert.deepEqual(
    actors.map(one => [one.id, one.armature, one.resource]),
    [['actor-hero', 'hero', 'cues_ske']]
  );
  assert.deepEqual(
    assets.slots.map(slot => slot.id),
    ['actor-hero']
  );
  assert.equal(JSON.parse(read(assets.slots[0].file)).format, 'egret.bones/1');
  const both = await bring({ ...files, 'resource/bones/cues_ske.json': cues }, [
    ...resources,
    { name: 'cues_ske_json', type: 'json', url: 'bones/cues_ske.json' }
  ]);
  assert.deepEqual(both.problems, []);
  assert.deepEqual(
    both.actors.map(one => [one.id, one.resource]),
    [['actor-hero', 'cues_ske_json']]
  );
  const cut = await bring({ ...files, 'resource/bones/cues_ske.dbbin': pack(cues).subarray(0, 900) }, resources);
  assert.deepEqual(cut.actors, []);
  assert.match(cut.problems[0], /^resource\/bones\/cues_ske\.dbbin: This binary skeleton is cut off/);
});

/** A figure with an eye in a slot, whose one clip gives the orders that a test is about. */
const winker = (frame, eye = []) => {
  const skin = (slot, display) => [{ slot: [{ name: slot, display: [display] }] }],
    grow = {
      bone: [
        {
          name: 'root',
          translateFrame: [
            { duration: 12, tweenEasing: 0 },
            { duration: 0, x: 12 }
          ]
        }
      ]
    };
  return {
    ...{ name: 'winker', version: '5.5', frameRate: 24 },
    armature: [
      {
        ...{ name: 'winker', bone: [{ name: 'root' }], slot: [{ name: 'eye', parent: 'root' }] },
        skin: skin('eye', { type: 'armature', name: 'eye', path: 'eye' }),
        animation: [
          { name: 'say', duration: 12, playTimes: 1, frame, ...grow },
          { name: 'calm', duration: 12, playTimes: 0, ...grow }
        ]
      },
      {
        ...{ name: 'eye', bone: [{ name: 'root' }], slot: [{ name: 'lid', parent: 'root' }] },
        skin: skin('lid', { type: 'image', name: 'a', path: 'a' }),
        animation: [
          { name: 'open', duration: 12, playTimes: 0, ...grow, frame: eye },
          {
            name: 'shut',
            duration: 12,
            playTimes: 1,
            bone: [{ name: 'root', translateFrame: [{ duration: 12, y: 5 }] }]
          }
        ]
      }
    ]
  };
};
const xOf = (actor, bone) => Math.round(actor.bone(bone).x * 100) / 100;

test('RB04 the areas of a figure are hit where Egret 5 has them, by places and by lines, and go with their bones', async () => {
  const { ask, slots, plays } = measured.areas,
    letter = name => (name === null ? '.' : 'abcde'[slots.indexOf(name)]);
  await onStage(async ({ layer, game }) => {
    const made = convert(measured.skeletons.hits),
      rigs = await rigsOf(made, game);
    assert.ok([...made.actors[0].notes.near].some(note => note.includes('containsPoint')));
    for (const [name, { armature, steps, shown }] of Object.entries(plays)) {
      const { cast, actor } = begin(rigs[armature], layer);
      let step = -1;
      for (const { count, does = [] } of steps)
        for (let i = 0; i < count; i++) {
          step++;
          if (!i)
            for (const [what, ...args] of does)
              if (typeof actor[what] === 'function') actor[what](...args);
              else actor[what] = args[0];
          cast.update(1 / 60);
          const want = shown[step];
          if (!want) continue;
          assert.equal(
            ask.points.map(place => letter(actor.containsPoint(...place))).join(''),
            want.points,
            `${name} ${step}`
          );
          ask.lines.forEach((line, k) => {
            const hit = actor.intersectsSegment(...line),
              row = want.lines[k],
              where = `${name}, step ${step}, line ${line}`;
            if (!row) return assert.equal(hit, null, where);
            const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180) % 360;
            assert.equal(letter(hit.slot), row[0], where);
            assert.ok(Math.hypot(hit.enter.x - row[1], hit.enter.y - row[2]) < 0.1, where);
            assert.ok(turn(hit.enter.rotation, row[5]) < 0.5, where);
            // Of what an upright line leaves last the old runtime could not tell: it compared how far across that is.
            if (line[0] === line[2]) return;
            assert.ok(Math.hypot(hit.leave.x - row[3], hit.leave.y - row[4]) < 0.1, where);
            assert.ok(turn(hit.leave.rotation, row[6]) < 0.5, where);
          });
        }
      actor.dispose();
    }
    // One slot by its name, which may be one of a nested armature.
    const { cast, actor } = begin(rigs.target, layer),
      { x, y } = actor.bone('in/b');
    assert.equal(actor.containsPoint(x, y), null);
    assert.equal(actor.containsPoint(x, y, 'in/dotBox'), 'in/dotBox');
    assert.equal(actor.intersectsSegment(x - 50, y, x + 50, y, 'in/dotBox').slot, 'in/dotBox');
    // A line inside meets no edge, and one that begins inside meets one.
    assert.equal(actor.intersectsSegment(x - 1, y, x + 1, y, 'in/dotBox'), null);
    const { enter, leave } = actor.intersectsSegment(x, y, x + 50, y, 'in/dotBox');
    assert.deepEqual([enter.x, enter.y], [leave.x, leave.y]);
    // Its clip turns to nothing after twelve of its sixteen frames.
    for (let n = 0; n < 13; n++) cast.update(1 / 24);
    const now = actor.bone('in/b');
    assert.equal(actor.containsPoint(now.x, now.y, 'in/dotBox'), null);
    assert.throws(() => actor.containsPoint(0, 0, 'gone'), /No slot gone/);
  });
});

test('RB02 the older ways to write an order are carried out as they read', async () => {
  await onStage(async ({ layer, game }) => {
    /** The figure after six and after nine frames of its clip, whose third frame gives the orders. */
    const after = async (actions, more = {}) => {
      const made = convert(winker([{ duration: 3 }, { duration: 9, actions }], more.eye)),
        { winker: rig } = await rigsOf(made, game),
        { cast, actor } = begin(rig, layer),
        places = [];
      actor.play('say');
      for (let n = 1; n <= 9; n++) {
        cast.update(1 / 24);
        if (n > 5 && n % 3 === 0) places.push([actor.clip, xOf(actor, 'root'), xOf(actor, 'eye/root')]);
      }
      return { places, notes: [...made.actors[0].notes.near], made };
    };
    // Each figure moves by a pixel a frame, and the eye in it by another one.
    assert.deepEqual((await after([])).places, [
      ['say', 6, 12],
      ['say', 9, 18]
    ]);
    assert.deepEqual((await after(['gotoAndPlay', 'calm'])).places, [
      ['calm', 3, 9],
      ['calm', 6, 15]
    ]);
    assert.deepEqual((await after([['gotoAndPlay', 'calm', 0.25, 2]])).places, [
      ['calm', 9, 15],
      ['calm', 0, 9]
    ]);
    assert.deepEqual((await after([{ gotoAndStop: 'calm' }])).places, [
      ['calm', 0, 6],
      ['calm', 0, 9]
    ]);
    assert.deepEqual((await after([['gotoAndStop', 'calm', 0.125]])).places, [
      ['calm', 3, 9],
      ['calm', 3, 12]
    ]);
    const stopped = await after([['stop']]);
    assert.deepEqual(stopped.places, [
      ['say', 3, 9],
      ['say', 3, 12]
    ]);
    // What the last runtimes of Egret 5 passed over is told, and what they did is not.
    assert.ok(stopped.notes.some(note => note.includes('["stop"]')));
    assert.ok(!(await after([{ gotoAndPlay: 'calm' }])).notes.length);
    // An eye that has stopped itself goes on when the figure tells it to.
    const eye = [{ duration: 1 }, { duration: 11, actions: [['stop']] }];
    assert.deepEqual((await after([], { eye })).places, [
      ['say', 6, 7],
      ['say', 9, 10]
    ]);
  });
});

test('RB03 a skeleton of an earlier version, which says less of what was nested, plays as before', async () => {
  await onStage(async ({ layer, game }) => {
    const made = convert(winker([{ duration: 12 }])),
      [{ file }] = made.actors,
      document = JSON.parse(made.files.get(file)),
      { nested, turns, ...old } = document._wingBonesMeta.dragonBones;
    assert.deepEqual([nested.length, Object.keys(turns)], [1, ['eye']]);
    document._wingBonesMeta.dragonBones = old;
    made.files.set(file, JSON.stringify(document));
    const { cast, actor } = begin((await rigsOf(made, game)).winker, layer);
    for (let n = 0; n < 18; n++) cast.update(1 / 24);
    assert.equal(xOf(actor, 'eye/root'), 6);
  });
});
