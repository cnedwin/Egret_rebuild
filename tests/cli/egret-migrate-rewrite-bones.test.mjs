// SPDX-License-Identifier: Apache-2.0
// Armatures of DragonBones in the project that `egret-migrate rewrite` begins: the converter and `src/kit/actor.ts`
// together, on a genuine engine, against what the runtime of Egret 5.4.1 showed and told for the same skeletons. The
// skeletons and the numbers are in tests/fixtures/egret5-bones.json, in egret5-limbs.json those of a figure that moved
// otherwise under the runtime of Egret 5.2, and in egret5-motion.json when a clip moves.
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
import { parseAtlas } from '../../Wing/server/motionforge/lib/atlas.mjs';
import { createBonesRig } from '../../Wing/server/motionforge/lib/pose.mjs';
import { pack } from '../fixtures/dbbin-writer.mjs';
import { writeOlder } from '../fixtures/dragonbones2-writer.mjs';
import { host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  [measured, limbs, { figures }] = ['bones', 'limbs', 'motion'].map(name =>
    JSON.parse(fs.readFileSync(path.join(root, `tests/fixtures/egret5-${name}.json`), 'utf8'))
  );
const { deep, cues, ropes } = measured.skeletons;
measured.skeletons.deep = { ...deep, armature: [...deep.armature, ...cues.armature] };
for (const [name, more] of Object.entries(ropes.others)) ropes.armature.push({ ...ropes.armature[0], name, ...more });

// The entry `@egret/2d` in small, and the files of the kit beside it. They read a page clock of this file's own.
const project = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'egret5-bones-'));
after(() => fs.rmSync(project, { recursive: true, force: true }));
for (const [name, text] of Object.entries({
  'package.json': '{ "type": "module" }',
  'node_modules/@egret/2d/package.json': '{ "name": "@egret/2d", "type": "module", "exports": "./index.mjs" }',
  'node_modules/@egret/2d/index.mjs': ['@egret/engine', '@egret/engine/bitmapfont']
    .map(entry => `export * from ${JSON.stringify(import.meta.resolve(entry))};\n`)
    .join(''),
  'page-clock.mjs': 'export const page = { now: 0 };\nexport const performance = { now: () => page.now };\n',
  ...Object.fromEntries(
    ['actor.ts', 'files.ts', 'motion.ts', 'picture.ts'].map(name => [
      name,
      `import { performance } from './page-clock.mjs';\n${fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/kit', name), 'utf8')}`
    ])
  )
})) {
  fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
  fs.writeFileSync(path.join(project, name), text);
}
const [{ Actor, Cast, loadRig }, { move, repeat, holdTime }, { page }] = await Promise.all(
  ['actor.ts', 'motion.ts', 'page-clock.mjs'].map(name => import(pathToFileURL(path.join(project, name)).href))
);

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
    const game = {
      ...{ engine, scope, ui: layer, browser: { loadTexture } },
      get time() {
        return engine.clock.elapsedSeconds;
      }
    };
    await run({ layer, game });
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

/** Brings the resources of a small project over, as `rewrite` does. `engine` is the version of Egret that it was made for. */
async function bring(files, resources, engine, say = en => en) {
  const dir = fs.mkdtempSync(path.join(project, 'game-')),
    owner = path.join(dir, 'old');
  for (const [name, content] of Object.entries({ ...files, 'resource/default.res.json': { groups: [], resources } })) {
    const file = path.join(owner, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content instanceof Uint8Array ? content : JSON.stringify(content));
  }
  const list = readResources(owner),
    assets = await takeAssets({ owner, resources: list, out: path.join(dir, 'new'), projectId: 'stall', say }),
    problems = [...list.problems, ...assets.problems],
    actors = takeSkeletons({ owner, resources: list, assets, projectId: 'stall', say, problems, engine });
  return { actors, assets, problems, read: file => fs.readFileSync(path.join(dir, 'new', file)) };
}

/** Plays the measured plays of some skeletons as `read` has made them, and holds each step to what Egret 5 did. */
const followPlays = (read, which = Object.keys(measured.skeletons), { skeletons, plays } = measured, more = {}) =>
  onStage(async ({ layer, game }) => {
    const rigs = {};
    for (const name of which) rigs[name] = await rigsOf(convert(read(skeletons[name]), more), game);
    for (const [name, { skeleton, armature, steps, events, shown }] of Object.entries(plays)) {
      if (!which.includes(skeleton)) continue;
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
            // A bone whose children do not grow with it is two now, and the second one has its size.
            const now = actor.bone(rigs[skeleton][armature].old.sizes?.[bone] ?? bone),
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

const packed = skeleton => {
  const bytes = pack(skeleton);
  assert.ok(isPacked(bytes));
  return unpack(bytes);
};
test('RB05 a binary skeleton shows and tells what the same one in JSON does', async () => {
  // `odd` has keys without a length among others, on which the two forms differ in Egret 5 as well.
  await followPlays(packed, ['cues', 'deep', 'bin', 'young', 'bent', 'ropes', 'lines']);
  const bytes = pack(measured.skeletons.cues);
  for (const length of [40, bytes.length >> 1, bytes.length - 40])
    assert.throws(() => unpack(bytes.subarray(0, length)), /cut off/);
  assert.equal(isPacked(Buffer.from('{"armature":[]}')), false);
});

test('RB10 what lies on a surface bends with it, point by point, as in Egret 5', () => {
  for (const read of [skeleton => skeleton, packed]) {
    const made = convert(read(measured.skeletons.bent)),
      flag = made.actors.find(one => one.armature === 'flag'),
      rig = createBonesRig(JSON.parse(made.files.get(flag.file)), parseAtlas(made.files.get('bent.atlas')));
    for (const { name, duration, playTimes } of measured.skeletons.bent.armature[0].animation)
      for (const [step, { points }] of Object.entries(measured.plays[`flag-${name}`].shown)) {
        const passed = (+step + 1) / 60,
          seconds = duration / 24,
          { draws } = rig.pose({ animation: name, time: playTimes ? Math.min(passed, seconds) : passed % seconds });
        for (const [slot, want] of Object.entries(points)) {
          const { positions } = draws.find(one => one.slot === slot),
            far = want.map((v, i) => Math.abs(v - (i % 2 ? -positions[i] : positions[i])));
          assert.equal(positions.length, want.length);
          assert.ok(Math.max(...far) < 0.35, `${name}, step ${step}: ${slot} is ${Math.max(...far)} pixels off`);
        }
      }
    // Where a surface goes evenly from one shape to the next, so does what lies on it, without keys between.
    const { deform } = JSON.parse(made.files.get(flag.file)).animations.wave.attachments.default.sail.sail;
    assert.deepEqual(
      deform.map(key => key.time).filter(time => time >= 0.25),
      [0.25, 0.666667, 1]
    );
  }
});

test('RB09 a skeleton takes all of its sheets, by their names or by what they hold, and nobody else’s', async () => {
  const { cues } = measured.skeletons,
    parts = Object.fromEntries(measured.sheet.SubTexture.map(part => [part.name, part])),
    list = names =>
      Object.keys(names).map(name => ({ name, type: /\.png$/.test(name) ? 'image' : 'json', url: `bones/${name}` })),
    /** Two sheets of the one that was measured. Both hold `a`, and the first one gives it. */
    split = (first, second, more = {}) => {
      const sheet = (name, picture, SubTexture) => ({
          ...{ name, imagePath: picture, width: 64, height: 32 },
          SubTexture
        }),
        files = {
          'cues_ske.json': cues,
          [`${first}.json`]: sheet('one', `${first}.png`, [parts.body, { ...parts.a, x: 40 }]),
          [`${first}.png`]: blank(measured.sheet),
          [`${second}.json`]: sheet('two', `${second}.png`, [parts.a, { ...parts.b, x: 20 }]),
          [`${second}.png`]: blank(measured.sheet),
          ...more
        };
      return bring(
        Object.fromEntries(Object.entries(files).map(([name, content]) => [`resource/bones/${name}`, content])),
        list(files)
      );
    },
    /** Where each picture lies: the number of its page, and how far to the right. */
    placesIn = text => {
      let page = -1;
      const places = {};
      for (const [, name, x] of text.matchAll(/^(?:(\S+\.png)|bounds: ?(\d+).*)$/gm))
        name ? page++ : (places[page] ??= []).push(+x);
      return places;
    };
  for (const [first, second] of [
    ['cues_tex_0', 'cues_tex_1'],
    ['red', 'white']
  ]) {
    const { actors, problems, read } = await split(first, second, {
      // Another skeleton stands beside it with a sheet of its own, which has pictures of the same names.
      'guest_ske.json': {
        ...cues,
        name: 'guest',
        armature: [{ ...cues.armature[0], name: 'guest', slot: [], skin: [] }]
      },
      'guest_tex.json': { ...measured.sheet, name: 'guest', imagePath: 'guest_tex.png' },
      'guest_tex.png': blank(measured.sheet)
    });
    assert.deepEqual(problems, []);
    assert.deepEqual(
      actors.map(one => one.armature),
      ['hero']
    );
    const { pageUrls } = JSON.parse(read('assets/bones/actor-hero.bones.json'))._wingBonesMeta;
    assert.deepEqual(
      Object.keys(pageUrls).map(name => name.replace(/^.*?(?=(?:-2)?(?:\.flash)?\.png$)/, '')),
      ['.png', '-2.png']
    );
    assert.deepEqual(placesIn(String(read('assets/bones/cues.atlas'))), { 0: [0, 40], 1: [20] });
  }
  // Without the second sheet its picture is told, and what a neighbour has under that name stays there.
  const alone = await bring(
    {
      'resource/bones/cues_ske.json': cues,
      'resource/bones/cues_tex.json': {
        ...measured.sheet,
        imagePath: 'cues_tex.png',
        SubTexture: [parts.body, parts.a]
      },
      'resource/bones/cues_tex.png': blank(measured.sheet),
      'resource/bones/guest_ske.json': { ...cues, name: 'guest', armature: [] },
      'resource/bones/guest_tex.json': { ...measured.sheet, imagePath: 'guest_tex.png' },
      'resource/bones/guest_tex.png': blank(measured.sheet)
    },
    list({ 'cues_ske.json': 1, 'cues_tex.json': 1, 'cues_tex.png': 1, 'guest_ske.json': 1, 'guest_tex.json': 1 })
  );
  const hero = alone.actors.find(one => one.armature === 'hero');
  assert.ok(hero.notes.lost.some(note => note.includes('no picture b')));
});

test('RB07 a skeleton of version 2 with places from its origin moves as the same one of version 5.5', () =>
  followPlays(skeleton => writeOlder(skeleton, measured.sheet), ['young']));

test('RB08 what version 2 said by itself is read: easings, points in pixels, depths and slots in the skins', () => {
  const place = (x, y, turn = 0, more) => ({ x, y, skX: turn, skY: turn, scX: 1, scY: 1, ...more }),
    older = more => ({
      ...{ name: 'cues', version: '2.3', frameRate: 24, ...more },
      armature: [
        {
          name: 'flag',
          bone: [
            { name: 'pole', transform: place(100, 0, 90) },
            { name: 'cloth', parent: 'pole', transform: place(100, 50, 90) }
          ],
          skin: [
            {
              name: '',
              slot: [
                {
                  ...{ name: 'cloth', parent: 'cloth', z: 1 },
                  display: [{ name: 'a', type: 'image', transform: place(0, 0, 0, { pX: 0, pY: 6 }) }]
                },
                { name: 'pole', parent: 'pole', z: 0, display: [{ name: 'b', type: 'image', transform: place(0, 0) }] }
              ]
            }
          ],
          animation: [
            {
              ...{ name: 'wave', duration: 12, loop: 0, tweenEasing: 0 },
              timeline: [
                {
                  name: 'pole',
                  frame: [
                    { duration: 6, transform: place(100, 0, 90) },
                    { duration: 6, transform: place(100, 0, 0) },
                    { duration: 0, transform: place(100, 0, 90) }
                  ]
                },
                {
                  ...{ name: 'cloth', pX: 2 },
                  frame: [
                    { duration: 6, tweenEasing: null, transform: place(100, 50, 90) },
                    { duration: 6, hide: 1, transform: place(150, 0, 0, { pY: 3 }) },
                    { duration: 0, transform: place(100, 50, 90) }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }),
    fileOf = skeleton => {
      const made = convert(skeleton);
      return JSON.parse(made.files.get(made.actors[0].file));
    };
  const { bones, slots, skins, animations } = fileOf(older()),
    [pole, cloth] = ['pole', 'cloth'].map(name => bones.find(bone => bone.name === name));
  // From the pole, which points down, the cloth lies 50 pixels ahead. y goes up in the new file, and angles with it.
  assert.deepEqual([pole.x, pole.rotation], [100, -90]);
  assert.deepEqual([cloth.x, cloth.y ?? 0, cloth.rotation ?? 0], [50, 0, 0]);
  assert.deepEqual(
    slots.map(slot => slot.name),
    ['pole', 'cloth']
  );
  // Pictures hang by the point that was said, or by their upper left corner.
  const { pole: b, cloth: a } = skins[0].attachments;
  assert.deepEqual([b.b.x, b.b.y], [6, -8]);
  assert.deepEqual([a.a.x, a.a.y ?? 0], [6, 0]);
  // The pole turns evenly, for its clip says so. The cloth keeps its place until its next key.
  const { rotate } = animations.wave.bones.pole,
    { translatex, translatey } = animations.wave.bones.cloth;
  assert.deepEqual(
    rotate.map(key => [key.time, key.value]),
    [
      [0, 0],
      [0.25, 90],
      [0.5, 0]
    ]
  );
  // The point that a line or a key adds goes with the turn of the key: two down at first, two across and three down then.
  assert.deepEqual(
    [translatex, translatey].map(keys => keys.map(key => [key.time, key.value, key.curve])),
    [
      [[0, 2, undefined]],
      [
        [0, 0, 'stepped'],
        [0.25, -3, undefined],
        [0.5, 0, undefined]
      ]
    ]
  );
  assert.deepEqual(
    animations.wave.slots.cloth.attachment.map(key => [key.time, key.name]),
    [
      [0, 'a'],
      [0.25, null],
      [0.5, 'a']
    ]
  );
  // Files of version 3 may be local already, and later ones are, whatever they say.
  const local = fileOf(older({ version: '3.0', isGlobal: 0 })).bones.find(bone => bone.name === 'cloth');
  assert.deepEqual([local.x, local.y, local.rotation], [100, -50, -90]);
  assert.deepEqual(fileOf({ ...measured.skeletons.cues, isGlobal: 1 }), fileOf(measured.skeletons.cues));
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

/** The file of the first armature of a skeleton, with whatever a sheet of its own gives it. */
const fileOf = (skeleton, sheet = measured.sheet) => {
  const made = convertFiles(skeleton, sheet, blank(sheet), { name: skeleton.name });
  return JSON.parse(made.files.get(made.actors[0].file));
};

test('RB11 numbers that a file leaves out or writes oddly are read as the runtime read them', () => {
  const skeleton = winker([{ duration: 12 }]),
    [say] = skeleton.armature[0].animation;
  // No frame rate is 24 frames a second, a clip without a name is the default one, and half a frame at the end is shown.
  skeleton.frameRate = 0;
  say.duration = 11.5;
  delete say.name;
  const { skeleton: head, animations } = fileOf(skeleton);
  assert.equal(head.fps, 24);
  assert.deepEqual(Object.keys(animations), ['default', 'calm', 'eye/open', 'eye/shut']);
  assert.equal(animations.default.bones.root.translatex.at(-1).time, 0.5);
});

test('RB12 a slanted picture shows what its sheet holds of it, and nothing that lies beside that', () => {
  // Ten by eight pixels of a picture of twenty by sixteen, for the rest of it is clear.
  const cut = {
      name: 'a',
      x: 40,
      y: 10,
      width: 10,
      height: 8,
      frameX: -3,
      frameY: -2,
      frameWidth: 20,
      frameHeight: 16
    },
    skeleton = winker([{ duration: 12 }]);
  skeleton.armature[1].skin[0].slot[0].display[0].transform = { skX: 30, skY: 0 };
  const { uvs, vertices } = fileOf(skeleton, { ...measured.sheet, SubTexture: [cut] }).skins[0].attachments['eye/lid']
      .a,
    corner = (x, y) => [x - Math.sin(Math.PI / 6) * y, -Math.cos(Math.PI / 6) * y];
  assert.deepEqual(uvs, [0.15, 0.125, 0.65, 0.125, 0.65, 0.625, 0.15, 0.625]);
  [corner(-7, -6), corner(3, -6), corner(3, 2), corner(-7, 2)].flat().forEach((want, i) => {
    assert.ok(Math.abs(vertices[i] - want) < 1e-3, `${i}: ${vertices[i]}, not ${want}`);
  });
});

test('RB13 meshes of one name in two skins bend by their own keys on a surface', () => {
  const { bent } = structuredClone(measured.skeletons),
    [flag] = bent.armature,
    [{ slot }] = flag.skin,
    sail = slot.find(one => one.name === 'sail'),
    track = skin => ({
      ...{ name: 'sail', slot: 'sail', skin },
      frame: [{ duration: 24, tweenEasing: 0, vertices: skin ? [40, 40] : [-9, 5] }]
    }),
    deformOf = () => fileOf(bent).animations.wave.attachments.default.sail.sail;
  bent.armature = [flag, ...bent.armature.slice(1)];
  flag.animation = flag.animation.filter(clip => clip.name === 'wave');
  flag.animation[0].ffd = [track('')];
  const alone = deformOf();
  flag.skin.push({ name: 'winter', slot: [structuredClone(sail)] });
  flag.animation[0].ffd = [track('winter'), track('')];
  assert.deepEqual(deformOf(), alone);
});

test('RB14 a nested armature that began by an order to play on takes another one', async () => {
  const skeleton = winker([{ duration: 12 }]),
    [{ skin, animation }] = skeleton.armature;
  skin[0].slot[0].display[0].actions = [['play']];
  animation[0].slot = [{ name: 'eye', frame: [{ duration: 3 }, { duration: 9, actions: [['play']] }] }];
  await onStage(async ({ layer, game }) => {
    const { cast, actor } = begin((await rigsOf(convert(skeleton), game)).winker, layer);
    actor.play('say');
    for (let n = 0; n < 6; n++) cast.update(1 / 24);
    assert.deepEqual([actor.clip, xOf(actor, 'root')], ['say', 6]);
  });
});

test('RB15 a clip that is one pose is shown, repeats and ends at once, and the next one follows it', async () => {
  await onStage(async ({ layer, game }) => {
    const made = convert(winker([{ duration: 12 }])),
      [{ file }] = made.actors,
      document = JSON.parse(made.files.get(file));
    // As the bones editor of Wing writes one.
    document.animations.pose = { bones: { root: { translatex: [{ time: 0, value: 30 }] } } };
    made.files.set(file, JSON.stringify(document));
    const { cast, actor, told } = begin((await rigsOf(made, game)).winker, layer);
    cast.step = 0;
    actor.play('pose', { then: 'calm' });
    cast.update(1 / 24);
    assert.deepEqual(told, [
      [0, 'loop', 'pose'],
      [0, 'end', 'pose']
    ]);
    cast.update(1 / 24);
    assert.equal(actor.clip, 'calm');
  });
});

test('RB16 a mesh swings past the shape it goes to, and back behind the one it left, as far as a bone does', async () => {
  const swings = [
      { duration: 36, curve: [0.2, 1.8, 0.6, 1.6] },
      { duration: 36, curve: [0.4, -0.9, 0.7, 0.2] },
      { duration: 36, curve: [0.1, 6, 0.5, 5] },
      { duration: 0 }
    ],
    places = [0, 20, -10, 5],
    skeleton = winker([{ duration: 108 }]),
    [figure] = skeleton.armature;
  figure.bone.push({ name: 'beside', parent: 'root' });
  figure.slot = [{ name: 'cloth', parent: 'root' }];
  const mesh = { uvs: [0, 0, 1, 0, 1, 1, 0, 1], vertices: [-9, -9, 9, -9, 9, 9, -9, 9], triangles: [0, 1, 2, 0, 2, 3] };
  figure.skin = [{ slot: [{ name: 'cloth', display: [{ type: 'mesh', name: 'cloth', path: 'body', ...mesh }] }] }];
  figure.animation = [
    {
      ...{ name: 'say', duration: 108, playTimes: 1 },
      bone: [{ name: 'beside', translateFrame: swings.map((key, i) => ({ ...key, x: places[i] })) }],
      ffd: [{ name: 'cloth', slot: 'cloth', frame: swings.map((key, i) => ({ ...key, vertices: [places[i]] })) }]
    }
  ];
  await onStage(async ({ layer, game }) => {
    const { cast, actor } = begin((await rigsOf(convert(skeleton), game)).winker, layer),
      far = [];
    actor.play('say');
    for (let n = 0; n < 36; n++) {
      cast.update(1 / 8);
      const { positions } = actor.getChildAt(0).getChildAt(0).geometry;
      assert.ok(Math.abs(positions[0] + 9 - actor.bone('beside').x) < 0.25, `step ${n}: ${positions[0] + 9}`);
      far.push(positions[0] + 9);
    }
    // Beyond 20, back from there first, and beyond 5 by three times the way.
    assert.ok(far[5] > 28 && far[14] > 29 && Math.max(...far) > 50);
  });
});

test('RB17 where keys would fill more than Wing opens, fewer of them stay a little further from what was', () => {
  const { bent } = measured.skeletons,
    whole = convert(bent).actors.find(one => one.armature === 'flag'),
    largest = Math.floor(whole.bytes * 0.8),
    small = convert(bent, { largest }).actors.find(one => one.armature === 'flag');
  assert.ok(small.bytes <= largest);
  assert.ok(small.errors.every(({ mesh }) => mesh < 1));
  assert.ok([...small.notes.near].some(note => note.includes('within 0.3 pixels')));
  assert.ok(![...whole.notes.near].some(note => note.includes('within 0.3 pixels')));
  assert.throws(() => convert(bent, { largest: 999 }), /larger than the 8 MiB that Wing opens/);
});

test('RB18 a clip that repeats in even steps tells each repeat, and what stands at both ends of it, once', async () => {
  const skeleton = winker([]),
    [figure] = skeleton.armature,
    [, calm] = figure.animation,
    mark = name => ({ events: [{ name }] });
  figure.animation = [2, 3, 4, 5, 8].map(duration => ({
    ...{ ...calm, name: `of ${duration}`, duration },
    frame: [
      { duration, ...mark('first') },
      { duration: 0, ...mark('last') }
    ]
  }));
  await onStage(async ({ layer, game }) => {
    const { winker: rig } = await rigsOf(convert(skeleton), game);
    for (const { name } of figure.animation)
      for (const rate of [30, 60, 120]) {
        const { cast, actor, told } = begin(rig, layer);
        actor.play(name);
        for (let n = 0; n < rate * 20; n++) cast.update(1 / rate);
        const [loops, first, last] = [name, 'first', 'last'].map(one => told.filter(row => row[2] === one).length);
        assert.deepEqual([first, last], [loops + 1, loops], `${name} frames, ${rate} steps a second`);
        actor.dispose();
      }
  });
});

test('RB19 limbs that reach for a goal, fades, mirrored bones and clips of one frame go as the runtime of the game had them', async () => {
  const { skeletons, plays, older } = limbs,
    stem = 'resource/bones/limbs';
  await followPlays(skeleton => skeleton, ['limbs'], { skeletons, plays });
  await followPlays(skeleton => skeleton, ['limbs'], { skeletons, plays: older }, { runtime56: true });
  // The copy of the runtime in the project says which one that was, or else the version of Egret.
  const library = version => ({
      'libs/modules/dragonBones/dragonBones.min.js': Buffer.from(`t.VERSION="${version}",t.yDown=!0`)
    }),
    clipsOf = async (engine, more = {}) => {
      const { read } = await bring(
        {
          [`${stem}_ske.json`]: skeletons.limbs,
          [`${stem}_tex.json`]: { ...measured.sheet, imagePath: 'limbs_tex.png' },
          [`${stem}_tex.png`]: blank(measured.sheet),
          ...more
        },
        ['limbs_ske', 'limbs_tex'].map(name => ({ name, type: 'json', url: `bones/${name}.json` })),
        engine
      );
      return JSON.parse(read('assets/bones/actor-limbs.bones.json')).animations;
    },
    [before, since] = [true, false].map(
      runtime56 => JSON.parse(convert(skeletons.limbs, { runtime56 }).files.get('actor-limbs.bones.json')).animations
    );
  assert.notDeepEqual(before.held, since.held);
  assert.deepEqual(await clipsOf('5.2.29'), before);
  assert.deepEqual(await clipsOf('5.4.1'), since);
  assert.deepEqual(await clipsOf(undefined), since);
  assert.deepEqual(await clipsOf('5.4.1', library('5.6.300')), before);
  assert.deepEqual(await clipsOf('5.2.9', library('5.7.000')), since);
});

test('RB20 a mesh is in its first shape again when its clip repeats, and what is nested lies where its slot does', () =>
  onStage(async ({ layer, game }) => {
    const { shown, met } = limbs.plays['limbs-flap'],
      { cast, actor } = begin((await rigsOf(convert(limbs.skeletons.limbs), game)).limbs, layer);
    actor.play('flap');
    for (let n = 0; n < met.length; n++) {
      cast.update(1 / 60);
      // Two areas lie on each other, and the slot of something that sorts its own pictures passes between them.
      assert.equal(actor.containsPoint(10, 0)[0], met[n], `step ${n}`);
      if (!shown[n]) continue;
      const { positions } = actor.getChildAt(0).getChildAt(0).geometry;
      shown[n].sail.forEach((v, i) =>
        assert.ok(Math.abs(positions[i] - v) < 0.1, `step ${n}: ${positions[i]}, not ${v}`)
      );
    }
  }));

/** A game of so many frames a second with a figure whose clip `hurt` was measured, at a picture of the screen before that. */
async function sheepIn(layer, game, { frameRate, began, first }, opened) {
  const skin = [{ slot: [{ name: 'body', display: [{ type: 'image', name: 'a', path: 'a' }] }] }],
    steps = [{ duration: 14, tweenEasing: 0 }, { x: 14 }],
    hurt = { name: 'hurt', duration: 14, playTimes: 1, bone: [{ name: 'root', translateFrame: steps }] },
    sheep = { name: 'sheep', bone: [{ name: 'root' }], slot: [{ name: 'body', parent: 'root' }], skin },
    animation = [hurt, { ...hurt, name: 'idle', playTimes: 0 }],
    skeleton = { name: 'sheep', version: '5.5', frameRate: 30, armature: [{ ...sheep, animation }] },
    every = 60 / frameRate,
    /** Shows the next picture, and with it a frame of the game if it is time for one. Then a finger may come. */
    show = (picture, rules, finger = () => {}) => {
      page.now = began + (picture * 1000) / 60;
      if ((picture - first) % every === 0) {
        game.engine.advanceTime((picture - opened) / 60);
        rules(every / 60);
      }
      return Promise.resolve().then(finger);
    };
  page.now = began + (opened * 1000) / 60;
  game.frameRate = frameRate;
  game.engine.advanceTime(0);
  return {
    show,
    isFrame: picture => (picture - first) % every === 0,
    rig: (await rigsOf(convert(skeleton), game)).sheep
  };
}

// Break caught: a blow that a timer began, a picture ahead of the original for the rest of the fight, and clips that ended
// a picture early, because the runtime counts whole milliseconds. Both games then never look alike at the same moment.
for (const { where, at, time, end, ...row } of figures.begun)
  test(`RB21 in a game of ${row.frameRate} frames a second, a clip begun ${where} is as far as in Egret 5 at every frame`, async () => {
    // A game moves its figures before or after its own rules, and either is right.
    for (const comesLast of [false, true])
      await onStage(async ({ layer, game }) => {
        const opened = -12,
          { show, isFrame, rig } = await sheepIn(layer, game, row, opened),
          { cast, actor, told } = begin(rig, layer),
          play = () => actor.play('hurt', { times: 1 }),
          start = {
            'in a timer': () => repeat(game, { seconds: 0.05, times: 1, call: play }),
            'at the end of a tween': () => move(game, { x: 0 }, [{ to: { x: 5 }, seconds: 0.05 }, { call: play }]),
            'in ENTER_FRAME': () => {}
          };
        for (let picture = opened + 1; picture <= time.length; picture++) {
          cast.step = picture;
          const own = () => where === 'in ENTER_FRAME' && picture === at && play();
          await show(
            picture,
            seconds => {
              if (!comesLast) own();
              cast.update(seconds);
              if (comesLast) own();
              const far = time[picture - 1] ?? 0;
              assert.ok(Math.abs(actor.time - far) < 1e-4, `picture ${picture}: ${actor.time}, and not ${far}`);
            },
            () => picture === 0 && (start[where] ?? play)()
          );
        }
        assert.deepEqual(
          told.filter(([, kind]) => kind === 'end'),
          [[isFrame(end) ? end : end + 1, 'end', 'hurt']]
        );
      });
  });

// Break caught: figures that went on behind another window while all else stood still, and then made up for that time once
// more; and `advance` right after `play`, which did nothing when both came in a frame.
for (const { case: what, time, end, ...row } of figures.others)
  test(`RB22 in a game of ${row.frameRate} frames a second, a clip ${what} is as far as in Egret 5 at every frame`, async () => {
    // What begins after a frame may as well begin in it, before or after the figures have moved.
    for (const when of what === 'sent ahead' ? ['before', 'after', 'later'] : ['later'])
      await onStage(async ({ layer, game }) => {
        const opened = -12,
          { show, isFrame, rig } = await sheepIn(layer, game, row, opened),
          { cast, actor, told } = begin(rig, layer),
          play = () => actor.play('hurt', { times: 1 }),
          start = {
            away: play,
            'begun when back': () => actor.play('idle'),
            'sent ahead': () => play().advance(0.1)
          }[what];
        for (let picture = opened + 1; picture <= time.length; picture++) {
          cast.step = picture;
          await show(
            picture,
            seconds => {
              if (picture === 0 && when === 'before') start();
              cast.update(seconds);
              if (picture === 0 && when === 'after') start();
              if (picture < 1) return;
              const far = time[picture - 1];
              assert.ok(Math.abs(actor.time - far) < 1e-4, `picture ${picture}: ${actor.time}, and not ${far}`);
            },
            () => {
              if (picture === 0 && when === 'later') start();
              if (what === 'sent ahead') return;
              if (picture === 4) holdTime(game, true);
              if (picture !== 14) return;
              holdTime(game, false);
              if (what === 'begun when back') play();
            }
          );
        }
        assert.deepEqual(
          told.filter(([, kind, clip]) => kind === 'end' && clip === 'hurt'),
          [[isFrame(end) ? end : end + 1, 'end', 'hurt']]
        );
      });
  });

// Break caught: the angry look that a game gives a boss by `displayIndex`. It stayed through every later clip, where the
// next one that turns the eyes had to take it back; and it must not go as early as any clip begins.
test('RB23 what the game turns a slot to stays until a clip turns it to another picture, or through all clips', () =>
  onStage(async ({ layer, game }) => {
    const { hero } = await rigsOf(convert(measured.skeletons.cues), game),
      { about, ...turns } = measured.turns;
    assert.ok(about);
    for (const [name, { steps, does, index }] of Object.entries(turns)) {
      const cast = new Cast(),
        actor = cast.add(new Actor(hero)),
        isOwn = does[0].includes('own'),
        shown = () =>
          [
            ['eye/lid', 0],
            ['eye', 1],
            ['eye#2/lid', 2]
          ].flatMap(([slot, number]) => (actor.shows(slot) === null ? [] : [number]));
      layer.addChild(actor);
      let want;
      for (let step = 0; step < steps; step++) {
        const todo = [...(does[step] ?? [])];
        while (todo.length) {
          const what = todo.shift();
          if (what === 'play') actor.play(todo.shift());
          else if (what === 'fade') actor.play(todo.shift(), { fade: todo.shift() });
          else if (what === 'turn') {
            const number = todo.shift();
            actor.show('eye', number < 0 ? null : number, isOwn ? {} : { lasts: false });
          }
        }
        cast.update(1 / 60);
        want = index.find(([from]) => from === step)?.[1] ?? want;
        assert.deepEqual(shown(), want < 0 ? [] : [want], `${name}, step ${step}`);
      }
      actor.dispose();
    }
  }));

// Break caught: every skeleton was converted anew for each name that was taken, so a game with a `hero_ske.json` in each of
// its folders took as many times longer as it had of them.
test('RB24 skeletons of one name are converted twice at most, each under the first name that is free', async () => {
  const { cues } = measured.skeletons,
    folders = Array.from({ length: 6 }, (_, i) => `r${i}`),
    files = { 'cues_ske.json': cues, 'cues_tex.json': { ...measured.sheet, imagePath: 'cues_tex.png' } },
    told = [],
    { actors, problems } = await bring(
      Object.fromEntries(
        folders.flatMap(folder =>
          Object.entries({ ...files, 'cues_tex.png': blank(measured.sheet) }).map(([name, content]) => [
            `resource/${folder}/${name}`,
            content
          ])
        )
      ),
      folders.flatMap(folder =>
        Object.keys(files).map(name => ({ name: `${folder}_${name}`, type: 'json', url: `${folder}/${name}` }))
      ),
      undefined,
      en => {
        told.push(en);
        return en;
      }
    );
  assert.deepEqual(problems, []);
  assert.deepEqual(
    actors.map(one => one.id),
    ['actor-hero', 'actor-cues-hero', ...[2, 3, 4, 5].map(i => `actor-cues-${i}-hero`)]
  );
  // This is told each time that the skeleton is converted.
  assert.equal(told.filter(text => text.startsWith('Sounds stand in the clips: ')).length, 1 + 5 * 2);
});
