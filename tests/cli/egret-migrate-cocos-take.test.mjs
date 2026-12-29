// SPDX-License-Identifier: Apache-2.0
// How `egret-migrate` takes the assets and the scripts of a game from Cocos Creator 3.8 over into a new project. Each test
// writes a small game of its own, in the shapes that the editor writes, and looks at what stands in the new one: the
// pictures dot by dot, and the scripts as Node runs them, beside what TypeScript itself makes of the same text.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import { parseBitmapFont } from '@egret/engine/bitmapfont';
import { PNG } from 'pngjs';
import { holdsSecrets, takeCocosAssets } from '../../tools/egret-migrate/origins/cocos3/assets.mjs';
import { takeCocosSources } from '../../tools/egret-migrate/origins/cocos3/modules.mjs';
import { openCocos } from '../../tools/egret-migrate/origins/cocos3/read.mjs';
import { openProject } from '../../tools/egret-migrate/rewrite/write.mjs';
import {
  build,
  bundle,
  cut,
  fileOf,
  idOf,
  made,
  metaOf,
  nested,
  node,
  part,
  picture,
  prefabText,
  ref,
  sceneText,
  short
} from '../fixtures/migrate-cocos/editor.mjs';

const compiler = process.env.EGRET_MIGRATE_TYPESCRIPT,
  compiles = { skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' },
  ts = compiler && createRequire(import.meta.url)(compiler);

/** Two folders that go away with the test: the game, and the new project. */
function folders(t, files) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-take-')),
    [old, out] = [path.join(dir, 'old'), path.join(dir, 'new')];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(out);
  for (const [name, content] of Object.entries({ ...made('3.8.8'), ...files })) {
    const file = path.join(old, name),
      isText = typeof content === 'string' || Buffer.isBuffer(content);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, isText ? content : JSON.stringify(content));
  }
  return { old, out };
}

/** Pictures are drawn with letters here: each is a colour, and a dot is clear. */
const COLOURS = { a: [200, 40, 40, 255], b: [40, 200, 40, 255], c: [40, 40, 200, 128], w: [255, 255, 255, 255] };
function draw(...rows) {
  const png = new PNG({ width: rows[0].length, height: rows.length });
  [...rows.join('')].forEach((letter, index) => png.data.set(COLOURS[letter] ?? [0, 0, 0, 0], index * 4));
  return PNG.sync.write(png);
}
function rowsOf(bytes) {
  const { width, height, data } = PNG.sync.read(bytes),
    known = new Map(Object.entries(COLOURS).map(([letter, colour]) => [colour.join(), letter])),
    letters = Array.from({ length: width * height }, (_, index) => {
      const dot = [...data.subarray(index * 4, index * 4 + 4)];
      return dot[3] ? (known.get(dot.join()) ?? '?') : '.';
    });
  return Array.from({ length: height }, (_, row) => letters.slice(row * width, (row + 1) * width).join(''));
}

/** What the editor finds out about the blank sides of a picture. */
function measuresOf(rows) {
  const raw = [rows[0].length, rows.length],
    [across, down] = [
      [...rows[0]].map((_, at) => rows.some(row => row[at] !== '.')),
      rows.map(row => /[^.]/.test(row))
    ],
    at = [across.indexOf(true), down.indexOf(true)],
    size = [across.lastIndexOf(true) + 1 - at[0], down.lastIndexOf(true) + 1 - at[1]];
  // It counts upwards.
  return { raw, at, size, offset: [at[0] + (size[0] - raw[0]) / 2, (raw[1] - size[1]) / 2 - at[1]] };
}
/** A picture in the project. `border` is from the left, the top, the right and the bottom. */
const drawn = (file, rows, border, texture) => ({
    ...picture(file, { ...measuresOf(rows), border }, texture),
    [file]: draw(...rows)
  }),
  /** One that is no matter by itself. */
  plain = file => drawn(file, ['ab', 'ba']);

const frame = file => ref(`${idOf(file)}@f9941`, 'cc.SpriteFrame'),
  [SIMPLE, SLICED, TILED, FILLED] = [0, 1, 2, 3],
  sprite = (file, { type = SIMPLE, trim = true } = {}) =>
    part('cc.Sprite', { _spriteFrame: frame(file), _type: type, _sizeMode: 1, _isTrimmedMode: trim }),
  /** A script on a node, with what was filled in for it. */
  scripted = (file, fields = {}) => part(short(idOf(file), 5), fields),
  /** A scene with a node for each part. */
  scene = (...parts) =>
    fileOf('assets/main.scene', 'scene', sceneText(parts.map((one, i) => node(`node${i}`, { parts: [one].flat() })))),
  script = (file, text) => fileOf(file, 'typescript', text);

/** A clip that shows some pictures one after the other, on the node that plays it. */
const swapping = (...files) =>
  JSON.stringify([
    {
      ...{ __type__: 'cc.AnimationClip', _name: 'swap', sample: 10, speed: 1, wrapMode: 2, enableTrsBlending: false },
      ...{ _duration: files.length / 10, _tracks: [{ __id__: 1 }], _events: [] }
    },
    {
      __type__: 'cc.animation.ObjectTrack',
      _binding: { path: { __id__: 2 }, proxy: null },
      _channel: { _curve: { __id__: 4 } }
    },
    { __type__: 'cc.animation.TrackPath', _paths: [{ __id__: 3 }, 'spriteFrame'] },
    { __type__: 'cc.animation.ComponentPath', component: 'cc.Sprite' },
    { __type__: 'cc.ObjectCurve', _times: files.map((_, i) => i / 10), _values: files.map(frame) }
  ]);

/** Takes the assets of a small game over. `web` are the files of a build of it. */
async function bring(t, files, web) {
  const { old, out } = folders(t, { ...files, ...web }),
    found = openCocos(old, undefined, 'TEST'),
    { version } = found.project,
    taken = await takeCocosAssets({ ts, ...found, out, projectId: 'small', say: en => en, version });
  return {
    ...taken,
    ids: taken.slots.map(one => one.id).sort(),
    pictureOf: file => taken.pictures.get(`${idOf(file)}@f9941`),
    /** What the file of a slot holds. */
    bytesOf: id => fs.readFileSync(path.join(out, taken.slots.find(one => one.id === id).file)),
    out
  };
}

test('a picture comes without its blank sides, and says how far its middle lay from that of the whole', async t => {
  const { pictureOf, bytesOf, origins, slots, problems } = await bring(t, {
    ...drawn('assets/ui/lamp.png', ['......', '.ab...', '.bc...', '......', '......']),
    ...drawn('assets/ui/wall.png', ['ab', 'ba']),
    ...scene(sprite('assets/ui/lamp.png'), sprite('assets/ui/wall.png'))
  });
  // One dot to the left of the middle of the whole, and half a dot above it.
  assert.deepEqual(pictureOf('assets/ui/lamp.png'), { id: 'lamp', width: 2, height: 2, offset: [-1, -0.5] });
  assert.deepEqual(rowsOf(bytesOf('lamp')), ['ab', 'bc']);
  assert.match(
    slots.find(one => one.id === 'lamp').prompt,
    /^2x2\. assets\/ui\/lamp\.png .* Its blank sides are cut off\.$/
  );
  // One without blank sides is the very file.
  assert.deepEqual(pictureOf('assets/ui/wall.png'), { id: 'wall', width: 2, height: 2, offset: [0, 0] });
  assert.deepEqual(bytesOf('wall'), draw('ab', 'ba'));
  assert.deepEqual([origins.lamp.made, origins.wall.made], ['cut', 'copied']);
  assert.equal(origins.lamp.from, 'assets/ui/lamp.png');
  assert.deepEqual(problems, []);
});

test('a sprite that wants the blank sides gets them, and a picture shown in both forms has two slots', async t => {
  const rows = ['....', '.ab.', '....', '....'],
    { ids, pictureOf, bytesOf } = await bring(t, {
      ...drawn('assets/whole.png', rows),
      ...drawn('assets/both.png', rows),
      ...drawn('assets/filled.png', rows),
      ...scene(
        sprite('assets/whole.png', { trim: false }),
        ...[sprite('assets/both.png'), sprite('assets/both.png', { trim: false })],
        // Only a plain picture asks for them.
        sprite('assets/filled.png', { type: FILLED, trim: false })
      )
    });
  assert.deepEqual(ids, ['both', 'both-whole', 'filled', 'whole']);
  assert.deepEqual(pictureOf('assets/whole.png'), { id: 'whole', width: 4, height: 4, offset: [0, 0] });
  assert.deepEqual(bytesOf('whole'), draw(...rows));
  assert.deepEqual(pictureOf('assets/both.png'), {
    ...{ id: 'both', width: 2, height: 1, offset: [0, -0.5] },
    whole: { id: 'both-whole', width: 4, height: 4 }
  });
  assert.deepEqual([rowsOf(bytesOf('both')), rowsOf(bytesOf('both-whole'))], [['ab'], rows]);
  assert.deepEqual(rowsOf(bytesOf('filled')), ['ab']);
});

test('the borders of a picture come along where a sprite keeps them, counted from what is left of it', async t => {
  const rows = ['......', '.aaaa.', '.abba.', '.aaaa.'],
    { pictureOf, slots } = await bring(t, {
      ...drawn('assets/panel.png', rows, [1, 1, 1, 2]),
      ...drawn('assets/floor.png', rows, [1, 0, 2, 0]),
      ...drawn('assets/plain.png', rows, [1, 1, 1, 2]),
      ...drawn('assets/without.png', rows, [0, 0, 0, 0]),
      ...scene(
        sprite('assets/panel.png', { type: SLICED }),
        // One that is repeated repeats what lies between its borders, and has no blank sides either.
        sprite('assets/floor.png', { type: TILED, trim: false }),
        ...[sprite('assets/plain.png'), sprite('assets/without.png', { type: SLICED })]
      )
    });
  assert.deepEqual(pictureOf('assets/panel.png').slice, [1, 1, 1, 2]);
  assert.deepEqual(pictureOf('assets/floor.png'), {
    ...{ id: 'floor', width: 4, height: 3, offset: [0, 0.5] },
    slice: [1, 0, 2, 0]
  });
  assert.match(slots.find(one => one.id === 'panel').prompt, /1, 1, 1, 2 from the left, top, right and bottom/);
  assert.equal('slice' in pictureOf('assets/plain.png'), false);
  assert.equal('slice' in pictureOf('assets/without.png'), false);
});

test('a picture that was drawn dot by dot says that its edges stay hard, in each form that it is shown in', async t => {
  const rows = ['....', '.ab.', '....'],
    hard = { minfilter: 'nearest', magfilter: 'nearest' },
    taken = await bring(t, {
      ...drawn('assets/dots.png', rows, undefined, hard),
      ...drawn('assets/smooth.png', rows),
      ...scene(sprite('assets/dots.png'), sprite('assets/dots.png', { trim: false }), sprite('assets/smooth.png'))
    });
  assert.deepEqual(taken.hard, ['dots', 'dots-whole']);
  assert.equal(taken.pictureOf('assets/dots.png').isHard, true);
  assert.equal('isHard' in taken.pictureOf('assets/smooth.png'), false);
  assert.deepEqual(
    taken.slots.filter(one => one.prompt.endsWith(' Its edges stay hard where it is shown larger.')).map(one => one.id),
    ['dots', 'dots-whole']
  );
});

/** A sheet that another program has put together, with the places of its pictures. */
const sheet = (file, rows, parts) => ({
  ...picture(file.replace('.plist', '.png'), measuresOf(rows)),
  [file.replace('.plist', '.png')]: draw(...rows),
  [file]: '<plist/>',
  ...metaOf(
    file,
    'sprite-atlas',
    {},
    Object.fromEntries(
      Object.entries(parts).map(([name, measures], i) => [
        `part${i}`,
        { importer: 'sprite-frame', name, userData: cut(file.replace('.plist', '.png'), measures) }
      ])
    )
  )
});

test('each picture on a sheet that is used gets a slot of its own, and stands upright', async t => {
  const files = sheet('assets/ui.plist', ['ca.bb', '.a.cc', '.b...', '.....'], {
      // Turned to the right by a quarter, and with a blank line above it.
      lamp: { raw: [3, 3], size: [3, 2], offset: [0, -0.5], at: [0, 0], rotated: true },
      bed: { raw: [2, 2], at: [3, 0], rotated: false },
      spare: { raw: [2, 2], at: [3, 2], rotated: false }
    }),
    shown = name =>
      part('cc.Sprite', { ...sprite('assets/ui.plist'), _spriteFrame: ref(`${idOf('assets/ui.plist')}@${name}`) }),
    { slots, pictures, bytesOf, origins, ids } = await bring(t, {
      ...files,
      ...scene(
        { ...shown('part0'), _atlas: ref(idOf('assets/ui.plist')) },
        { ...shown('part0'), _isTrimmedMode: false },
        shown('part1')
      )
    });
  // The sheet that a sprite belongs to asks for none of the others on it.
  assert.deepEqual(ids, ['bed', 'lamp', 'lamp-whole']);
  assert.deepEqual(rowsOf(bytesOf('lamp')), ['aab', 'c..']);
  assert.deepEqual(rowsOf(bytesOf('lamp-whole')), ['...', 'aab', 'c..']);
  assert.deepEqual(rowsOf(bytesOf('bed')), ['bb', 'cc']);
  assert.deepEqual(pictures.get(`${idOf('assets/ui.plist')}@part0`).offset, [0, 0.5]);
  assert.equal(origins.bed.from, 'assets/ui.png#bed');
  assert.match(slots.find(one => one.id === 'bed').prompt, /bed on assets\/ui\.plist/);

  // A script that holds the sheet itself may ask it for any of them.
  const held = await bring(t, {
    ...files,
    ...script('assets/Main.ts', "@ccclass('Main') export class Main extends Component {}"),
    ...scene(scripted('assets/Main.ts', { atlas: ref(idOf('assets/ui.plist'), 'cc.SpriteAtlas') }))
  });
  assert.deepEqual(held.ids, ['bed', 'lamp', 'spare']);
});

test('only what a scene, a prefab, a clip or a control shows is taken, and the rest is told of', async t => {
  const names = ['shown', 'inPrefab', 'inClip', 'up', 'down', 'faded', 'spare'],
    button = transition =>
      part('cc.Button', {
        ...{ _transition: transition, _normalSprite: frame('assets/up.png'), _pressedSprite: frame('assets/down.png') },
        ...(transition !== 2 && { _normalSprite: frame('assets/faded.png'), _pressedSprite: frame('assets/faded.png') })
      }),
    // A blank side on each, to tell in which form it was taken.
    pictures = Object.assign({}, ...names.map(name => drawn(`assets/${name}.png`, ['ab.', 'ba.']))),
    { ids, left, pictureOf } = await bring(t, {
      ...pictures,
      ...scene(
        [sprite('assets/shown.png', { trim: false }), button(2)],
        // The colour of this one changes, and not its picture.
        button(1),
        // A clip that swaps the picture of a node below shows them as that does.
        part('cc.Animation', { _clips: [ref(idOf('assets/blink.anim'))], _defaultClip: null })
      ),
      ...fileOf('assets/card.prefab', 'prefab', prefabText(node('card', { parts: [sprite('assets/inPrefab.png')] }))),
      ...fileOf('assets/blink.anim', 'animation-clip', swapping('assets/inClip.png')),
      ...script('assets/Main.ts', "@ccclass('Main') export class Main extends Component {}")
    });
  assert.deepEqual(ids, ['down', 'inClip', 'inPrefab', 'shown', 'up']);
  assert.deepEqual(left.sort(), ['assets/faded.png', 'assets/spare.png']);
  assert.equal(pictureOf('assets/up.png').width, 3);
  assert.equal(pictureOf('assets/inPrefab.png').width, 2);
});

test('a script asks for what it loads by a whole address, by a folder, or by how the address begins', async t => {
  const icons = ['bed', 'lamp', 'lantern'],
    all = {
      ...Object.assign({}, ...icons.map(name => plain(`assets/resources/icons/${name}.png`))),
      ...fileOf('assets/resources/level1.json', 'json', '{ "goal": 3 }'),
      ...fileOf('assets/resources/level2.json', 'json', '{ "goal": 5, "prize": "icons/bed" }'),
      ...fileOf('assets/resources/shop.csv', 'text', 'id,icon\r\n1,icons/lamp\r\n'),
      ...plain('assets/apart.png')
    };
  for (const [text, ...names] of [
    ["resources.load('icons/lamp/spriteFrame', SpriteFrame, done)", 'lamp'],
    ["resources.load('./icons/lamp/texture')", 'lamp'],
    ["resources.loadDir('icons', SpriteFrame, done)", ...icons],
    // The rest of the address is not known before the game runs.
    ['resources.load(`icons/${this.name}/spriteFrame`)', ...icons],
    ["resources.load('icons/' + name + '/spriteFrame')", ...icons],
    ["resources.load('icons/la' + name)", 'lamp', 'lantern'],
    // Data that is asked for may name others.
    ["resources.load('level' + n, JsonAsset)", 'bed', 'level1', 'level2'],
    ["resources.load('level1')", 'level1'],
    ['resources.load("shop")', 'lamp', 'shop'],
    ["resources.loadDir('')", ...icons, 'level1', 'level2', 'shop'],
    // What stands in quotes begins no comment.
    ["accept = 'image/*';\nresources.load('icons/lamp');\n/** The rest. */", 'lamp'],
    // Neither a word that is no address, nor what somebody has switched off.
    ["// resources.load('icons/lamp')\nshow('lamp', 'apart'); /* 'icons' */"]
  ]) {
    const { ids, data, texts, problems } = await bring(t, { ...all, ...script('assets/Main.ts', text) });
    assert.deepEqual([...ids, ...data.map(one => one.name), ...Object.keys(texts)].sort(), names.sort(), text);
    assert.deepEqual(problems, []);
  }
});

test('an address leads to the slot, the table or the font that came of it', async t => {
  const { addresses, data, texts, sounds } = await bring(t, {
    ...drawn('assets/resources/icons/pop.png', ['.a', '..']),
    ...fileOf('assets/resources/icons/pop.mp3', 'audio-clip', 'sound'),
    ...fileOf('assets/resources/level.json', 'json', '{ "goal": 3 }'),
    ...fileOf('assets/resources/words.txt', 'text', 'Hello'),
    ...plain('assets/town/map.png'),
    ...bundle('assets/town'),
    ...script('assets/Main.ts', "const all = ['icons/pop', 'level', 'words', 'map/spriteFrame'];")
  });
  // A sound that is called like a picture gets another name, and the picture keeps its whole address.
  assert.deepEqual(addresses, {
    ...{ 'icons/pop': 'pop-sound', 'icons/pop/spriteFrame': 'pop' },
    ...{ level: 'level', 'town/map': 'map', words: 'words' }
  });
  assert.deepEqual([...sounds], [[idOf('assets/resources/icons/pop.mp3'), 'pop-sound']]);
  assert.deepEqual(data, [{ name: 'level', value: { goal: 3 }, file: 'assets/resources/level.json' }]);
  assert.deepEqual(texts, { words: 'Hello' });
});

test('pictures that a script puts on its sprites are taken in the form in which these show them', async t => {
  const names = ['held', 'loaded', 'other', 'played'],
    { ids, pictureOf } = await bring(t, {
      ...Object.assign({}, ...names.map(name => drawn(`assets/resources/${name}.png`, ['ab.', 'ba.']))),
      ...drawn('assets/hole.png', ['ab.', 'ba.']),
      // The sprite of this one shows blank sides, and its script holds one picture and loads another.
      ...script('assets/Card.ts', "@ccclass('Card') export class Card extends Component { a = 'loaded'; }"),
      // This one has none at hand, and makes one that shows none.
      ...script('assets/Maker.ts', "'other'; node.addComponent(Sprite).spriteFrame = frame;"),
      ...fileOf('assets/swap.anim', 'animation-clip', swapping('assets/resources/played.png')),
      ...scene([
        sprite('assets/hole.png', { trim: false }),
        scripted('assets/Card.ts', { faces: [frame('assets/resources/held.png')] }),
        part('cc.Animation', { _clips: [ref(idOf('assets/swap.anim'))] })
      ])
    });
  assert.deepEqual(ids, ['held', 'hole', 'loaded', 'other', 'played']);
  assert.deepEqual(
    names.map(name => pictureOf(`assets/resources/${name}.png`).width),
    [3, 3, 2, 3]
  );
});

test('pictures that lie among prefabs are parts of them, and not what a script loads from there', async t => {
  const { ids, pictureOf } = await bring(t, {
    ...drawn('assets/resources/cards/back.png', ['ab.', 'ba.']),
    ...drawn('assets/resources/cards/front.png', ['ab.', 'ba.']),
    ...fileOf(
      'assets/resources/cards/card.prefab',
      'prefab',
      prefabText(node('card', { parts: [sprite('assets/resources/cards/back.png', { trim: false })] }))
    ),
    ...script('assets/Main.ts', "resources.load('cards/' + name, Prefab); node.addComponent(Sprite);")
  });
  // The one that nothing shows may be asked for all the same.
  assert.deepEqual(ids, ['back', 'front']);
  assert.deepEqual(pictureOf('assets/resources/cards/back.png'), { id: 'back', width: 3, height: 2, offset: [0, 0] });
});

test('data that is written more loosely than JSON says is read as the editor reads it', compiles, async t => {
  const loose = `{ // How many come.
  enemies: 12, 'speeds': [1, -2.5, +3, .5,], /* The rest. */
  "name": 'Ann "A" Lee', far: -Infinity, near: null, isOn: true, "deep": { 0: 0x10, list: [] },
}`,
    { data, problems } = await bring(t, {
      ...fileOf('assets/resources/loose.json', 'json', loose),
      // The editor may be told to take nothing but JSON.
      ...fileOf('assets/resources/strict.json', 'json', loose),
      ...metaOf('assets/resources/strict.json', 'json', { json5: false }),
      ...fileOf('assets/resources/torn.json', 'json', '{ enemies: 12'),
      ...fileOf('assets/resources/made.json', 'json', '{ enemies: count() }'),
      ...script('assets/Main.ts', "resources.loadDir('')")
    });
  assert.deepEqual(data, [
    {
      ...{ name: 'loose', file: 'assets/resources/loose.json' },
      value: {
        ...{ enemies: 12, speeds: [1, -2.5, 3, 0.5], name: 'Ann "A" Lee', far: -Infinity, near: null, isOn: true },
        deep: { 0: 16, list: [] }
      }
    }
  ]);
  assert.deepEqual(
    problems.sort(),
    ['made', 'strict', 'torn'].map(name => `assets/resources/${name}.json is no sound JSON, and was left behind.`)
  );
});

/** What the editor writes down of a character: where it lies, and how far the next one stands from it. */
const letter = (x, y, width, height, xOffset, yOffset, xAdvance) => ({
  ...{ rect: { x, y, width, height }, xOffset, yOffset, xAdvance }
});

test('characters that are pictures become a font of the engine, on the whole picture', async t => {
  const dots = ['......', '.aabb.', '.aabb.'],
    fnt = [
      'info face="Coins" size=20',
      'common lineHeight=9 base=7 scaleW=6 scaleH=3 pages=1',
      'page id=0 file="coins.png"',
      'char id=48 x=1 y=1 width=2 height=2 xoffset=1 yoffset=3 xadvance=4 page=0'
    ].join('\n'),
    { fonts, bytesOf, faces, addresses, problems } = await bring(t, {
      ...drawn('assets/resources/fonts/coins.png', dots),
      ...fileOf('assets/resources/fonts/coins.fnt', 'bitmap-font', fnt),
      ...metaOf('assets/resources/fonts/coins.fnt', 'bitmap-font', {
        ...{ textureUuid: `${idOf('assets/resources/fonts/coins.png')}@6c48a`, fontSize: 20 },
        _fntConfig: { commonHeight: 9, fontSize: 20, atlasName: 'coins.png', fontDefDictionary: {}, kerningDict: {} }
      }),
      ...drawn('assets/fonts/score.png', dots),
      ...fileOf('assets/fonts/score.labelatlas', 'label-atlas', '{}'),
      ...metaOf('assets/fonts/score.labelatlas', 'label-atlas', {
        ...{ itemWidth: 2, itemHeight: 3, startChar: '0', fontSize: 2.6 },
        spriteFrameUuid: `${idOf('assets/fonts/score.png')}@f9941`,
        _fntConfig: {
          ...{ commonHeight: 3, fontSize: 2, atlasName: 'score', kerningDict: {} },
          fontDefDictionary: { 48: letter(0, 0, 2, 3, 0, 0, 2), 49: letter(2, 0, 2, 3, 0, 0, 2) }
        }
      }),
      ...fileOf('assets/fonts/empty.labelatlas', 'label-atlas', '{}'),
      ...metaOf('assets/fonts/empty.labelatlas', 'label-atlas', { _fntConfig: null }),
      ...fileOf('assets/fonts/round.ttf', 'ttf-font', 'letters'),
      ...fileOf('assets/fonts/2 Bold (new).ttf', 'ttf-font', 'more letters'),
      ...scene(
        ...['score.labelatlas', 'round.ttf', '2 Bold (new).ttf', 'empty.labelatlas'].map(name =>
          part('cc.Label', { _string: '10', _fontSize: 20, _font: ref(idOf(`assets/fonts/${name}`), 'cc.Font') })
        )
      ),
      ...script('assets/Main.ts', "load('fonts/coins')")
    }),
    [coins, score] = ['coins', 'score'].map(name => parseBitmapFont(fonts[name].data));
  assert.deepEqual(
    Object.entries(fonts)
      .map(([name, { picture, size }]) => [name, picture, size])
      .sort(),
    [
      ['coins', 'coins', 20],
      ['score', 'score', 2]
    ]
  );
  // Where a character lies was measured on the whole picture.
  assert.deepEqual(rowsOf(bytesOf('coins')), dots);
  assert.deepEqual([coins.lineHeight, coins.glyph(48).x, coins.glyph(48).yOffset], [9, 1, 3]);
  assert.deepEqual([score.lineHeight, score.glyph(49).x, score.glyph(49).xAdvance], [3, 2, 2]);
  // The slot has the name of the family, and CSS does not take every name.
  assert.deepEqual(faces, { round: 'round', '2 Bold (new)': 'font-2-Bold-new' });
  assert.equal(bytesOf('round').toString(), 'letters');
  assert.equal(addresses['fonts/coins'], 'coins');
  assert.match(problems.join(), /^assets\/fonts\/empty\.labelatlas was left behind: the editor has no picture for it/);
});

test('a file with the address of a server or a key to one stays behind, and nothing repeats what it says', async t => {
  const secrets = {
      'servers.json': { list: [{ name: 'East', host: 'east.example.com:8080' }] },
      'login.json': { gateway: 'wss://login.example.com' },
      'push.json': { appKey: 'zx81-4c6f-90ab' },
      // Four numbers with a port are a server, whatever they are called.
      'lobby.json': { room: '10.1.2.3:7001' },
      // Words say it ahead of a sign, and a table at the head of a column or ahead of the cell.
      'net.txt': 'server = north.example.com\nsecret:sx70-0123',
      'rooms.csv': 'id,host\n1,south.example.com',
      'setup.csv': 'name,value\nsocket,wss://setup.example.com'
    },
    harmless = {
      // An address that is no server's, a word that only sounds like a key, and a number.
      'about.json': { home: 'see https://example.com', key: 'coin', token: 3, api: 'none' },
      // Neither the address of a picture, nor that of the machine itself.
      'art.json': { url: 'https://example.com/art/lamp.png', host: '127.0.0.1' },
      'words.txt': 'Host: whoever asks you in. See https://example.com/help'
    },
    files = { ...secrets, ...harmless, 'torn.json': '{ "host": "west.example.com"' },
    { data, texts, left, problems, out } = await bring(t, {
      ...Object.assign(
        {},
        ...Object.entries(files).map(([name, value]) =>
          fileOf(
            `assets/resources/${name}`,
            name.endsWith('.json') ? 'json' : 'text',
            typeof value === 'string' ? value : JSON.stringify(value)
          )
        )
      ),
      ...script('assets/Main.ts', "resources.loadDir('')")
    });
  assert.deepEqual([data.map(one => one.name), Object.keys(texts)], [['about', 'art'], ['words']]);
  // Each has its reason, so none of them is among those that nothing asks for.
  assert.deepEqual(left, []);
  assert.deepEqual(
    problems
      .map(one => /^assets\/resources\/(\S+) (?:.*under (.+), and was|is no sound JSON)/.exec(one)?.slice(1))
      .sort(),
    [
      ['lobby.json', 'room'],
      ['login.json', 'gateway'],
      ['net.txt', 'server, secret'],
      ['push.json', 'appKey'],
      ['rooms.csv', 'host'],
      ['servers.json', 'host'],
      ['setup.csv', 'socket'],
      ['torn.json', undefined]
    ]
  );
  const said = [problems.join(), JSON.stringify([data, texts]), ...fs.readdirSync(out, { recursive: true })].join();
  assert.doesNotMatch(said, /(?:east|west|north|south|login|setup)\.example|zx81|sx70|10\.1/);

  // Whoever hands on a file of the game asks the same of it.
  const { old } = folders(t, files);
  assert.deepEqual(
    [...Object.keys(files), 'nowhere.json'].filter(name => !holdsSecrets(path.join(old, name))),
    [...Object.keys(harmless), 'nowhere.json']
  );
});

test('data that is packed into one long word is looked through at once', t => {
  const { old } = folders(t, { 'map.txt': 'x9'.repeat(100_000) }),
    start = performance.now();
  assert.equal(holdsSecrets(path.join(old, 'map.txt')), false);
  assert.ok(performance.now() - start < 5000);
});

test('what a scene fills in for a script comes along, with a word on the address of a server in it', async t => {
  const { problems } = await bring(t, {
    ...script('assets/Net.ts', "@ccclass('Net') export class Net extends Component {}"),
    ...scene(scripted('assets/Net.ts', { host: 'east.example.com', _appKey: 'zx81-4c6f-90ab', level: 'forest' })),
    ...fileOf(
      'assets/card.prefab',
      'prefab',
      prefabText(node('card', { parts: [scripted('assets/Net.ts', { level: 'forest' })] }))
    )
  });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /filled in for a script, and came along as it is: assets\/main\.scene \(host, appKey\)\. /);
  assert.doesNotMatch(problems[0], /example|zx81/);
});

test('a picture that the editor brings itself comes out of a build for the web', async t => {
  const [button, white] = ['20835ba4-6145-4fbc-a58a-051ce700aa3e', '7d8f9b89-4fd1-4c9f-a3ab-38ec7cded7ca'],
    files = scene(...[button, white].map(id => ({ ...sprite(''), _spriteFrame: ref(`${id}@f9941`) }))),
    square = (letter, length) => Array(length).fill(letter.repeat(length)),
    taken = await bring(t, files, {
      // The name of a folder may hold marks that a pattern takes for more.
      ...build('web [1]', { engine: { platform: 'web-mobile' } }),
      [`web [1]/assets/internal/native/20/${button}.0a1b2.png`]: draw(...square('a', 40))
    }),
    without = await bring(t, files);
  assert.deepEqual([taken.ids, taken.problems], [['default_btn_normal', 'default_sprite_splash'], []]);
  assert.deepEqual(rowsOf(taken.bytesOf('default_btn_normal')), square('a', 40));
  // Without a build its slot is there, to be filled. One that is all white is drawn.
  assert.deepEqual(without.ids, taken.ids);
  assert.deepEqual(rowsOf(without.bytesOf('default_btn_normal')), square('.', 40));
  assert.deepEqual(rowsOf(without.bytesOf('default_sprite_splash')), square('w', 2));
  assert.equal(without.problems.length, 1);
  assert.match(
    without.problems[0],
    /default_btn_normal\.png: Only a build for the web has this picture\. Its slot is empty/
  );
});

test('a font that the editor brings comes out of a build for the web, or all words in it are told of', async t => {
  const [italic, letters] = ['0ed97c56-390e-4dd1-96b7-e7f2d93a98ed', '5716f722-8eba-466c-980d-652f561353d8'],
    label = id => part('cc.Label', { _string: '10', _fontSize: 20, _isSystemFontUsed: false, _font: ref(id) }),
    texts = (...ids) => ids.map((id, i) => node(`text${i}`, { parts: [label(id)] })),
    files = {
      ...fileOf('assets/card.prefab', 'prefab', prefabText(node('card', { children: texts(italic) }))),
      ...fileOf(
        'assets/main.scene',
        'scene',
        // What stands in a prefab is told with that.
        sceneText([...texts(italic, letters, italic), nested(idOf('assets/card.prefab'), 'first')])
      )
    },
    taken = await bring(t, files, {
      ...build('web', { engine: { platform: 'web-mobile' } }),
      [`web/assets/internal/native/0e/${italic}.0a1b2/OpenSans-Italic.ttf`]: 'letters'
    }),
    without = await bring(t, files);
  assert.deepEqual([taken.faces, without.faces], [{ 'OpenSans-Italic': 'OpenSans-Italic' }, {}]);
  assert.equal(taken.bytesOf('OpenSans-Italic').toString(), 'letters');
  // The stage of Wing gives out no `.ttf` as it is.
  assert.match(taken.slots[0].file, /\.bin$/);
  const pictures = /^OpenSans-Regular\.fnt is a font of pictures .* They stand here: assets\/main\.scene \(text1\)$/;
  assert.equal(taken.problems.length, 1);
  assert.match(taken.problems[0], pictures);
  assert.equal(without.problems.length, 2);
  assert.match(
    without.problems[0],
    /^OpenSans-Italic\.ttf .* Only a build for the web has its file, .* assets\/card\.prefab \(card\/text0\); assets\/main\.scene \(text0, text2\)$/
  );
  assert.match(without.problems[1], pictures);
});

test('what a map or a material is made of is told with it, and not as something that nothing asks for', async t => {
  const { left, problems } = await bring(t, {
    // Nothing here can show such a map, as Cocos Creator itself cannot.
    ...fileOf(
      'assets/maps/town.tmx',
      'tiled-map',
      '<map orientation="staggered"><tileset firstgid="1" source="town.tsx"/></map>'
    ),
    ...fileOf('assets/maps/town.tsx', '*', '<tileset><image source="../tiles/town.png" width="2"/></tileset>'),
    ...plain('assets/tiles/town.png'),
    ...fileOf(
      'assets/glow.mtl',
      'material',
      JSON.stringify({
        _effectAsset: ref(idOf('assets/wave.effect')),
        _props: [{ noise: ref(`${idOf('assets/noise.png')}@6c48a`) }]
      })
    ),
    ...fileOf('assets/wave.effect', 'effect', 'CCEffect %{ }%'),
    ...plain('assets/noise.png'),
    ...plain('assets/shown.png'),
    ...plain('assets/nobody.png'),
    ...scene(
      { ...sprite('assets/shown.png'), _customMaterial: ref(idOf('assets/glow.mtl')) },
      part('cc.TiledMap', { _tmxFile: ref(idOf('assets/maps/town.tmx')) })
    )
  });
  assert.deepEqual(left, ['assets/nobody.png']);
  assert.deepEqual(problems, [
    'assets/maps/town.tmx was not turned into a map: Its cells are `staggered`.',
    'The game uses these, and nothing here takes them over. They have to be made anew: assets/glow.mtl, assets/maps/town.tmx. They are made of these, which stayed behind as well: assets/noise.png, assets/wave.effect, assets/maps/town.tsx, assets/tiles/town.png'
  ]);
});

test('a map comes with its pictures as they are, and has another name where a picture that is shown has its own', async t => {
  const layer = '<layer name="ground" width="2" height="1"><data encoding="csv">1,1</data></layer>',
    map = `<map orientation="orthogonal" width="2" height="1" tilewidth="2" tileheight="2"><tileset firstgid="1" source="tiles.tsx"/>${layer}</map>`,
    { maps, slots, origins, problems, left, bytesOf } = await bring(t, {
      ...fileOf('assets/maps/town.tmx', 'tiled-map', map),
      ...fileOf('assets/maps/wood.tmx', 'tiled-map', map),
      ...fileOf(
        'assets/maps/tiles.tsx',
        '*',
        '<tileset tilewidth="2" tileheight="2"><image source="../art/tiles.png"/></tileset>'
      ),
      ...drawn('assets/art/tiles.png', ['....', '.ab.']),
      ...plain('assets/art/town.png'),
      ...scene(
        sprite('assets/art/town.png'),
        ...['town', 'wood'].map(name => part('cc.TiledMap', { _tmxFile: ref(idOf(`assets/maps/${name}.tmx`)) }))
      )
    });
  assert.deepEqual([left, problems], [[], []]);
  assert.deepEqual(
    [...maps].map(([id, { id: slot, from, size, layers }]) => [id, slot, from, size, layers]),
    ['town', 'wood'].map((name, i) => [
      ...[idOf(`assets/maps/${name}.tmx`), ['town-map', 'wood'][i], `assets/maps/${name}.tmx`, [4, 2]],
      [{ name: 'ground', type: 'tilelayer', visible: true, size: [4, 2] }]
    ])
  );
  assert.deepEqual([origins.town.from, origins['town-map'].from], ['assets/art/town.png', 'assets/maps/town.tmx']);
  // The blank sides of a sheet belong to its tiles.
  assert.deepEqual(rowsOf(bytesOf('tiles')), ['....', '.ab.']);
  const { tilesets } = JSON.parse(bytesOf('town-map')),
    folderOf = id => path.posix.dirname(slots.find(one => one.id === id).file);
  assert.deepEqual(tilesets, [
    {
      ...{ firstgid: 1, tilewidth: 2, tileheight: 2, image: '../art/tiles.png', imagewidth: 4, imageheight: 2 },
      ...{ properties: [{ name: 'slot', type: 'string', value: 'tiles' }], columns: 2, tilecount: 2 }
    }
  ]);
  assert.equal(path.posix.join(folderOf('town-map'), tilesets[0].image), slots.find(one => one.id === 'tiles').file);
});

// Break caught: what a particle system names by its file was left behind, and with it the picture that only the file names.
test('the file of a particle system comes over as words, with the picture that it names', async t => {
  const dot = { raw: [2, 1], offset: [0, 0] },
    plist = (key, value) => `<plist><dict>\n<key>${key}</key>\n<string>${value}</string>\n</dict></plist>\n`,
    fire = plist('spriteFrameUuid', `${idOf('assets/art/spark.png')}@f9941`),
    { slots, texts, particles, pictures, problems, left } = await bring(t, {
      ...fileOf('assets/fire.plist', 'particle', fire),
      ...fileOf('assets/fx/rain.plist', 'particle', plist('textureFileName', 'drop.png')),
      ...fileOf('assets/idle.plist', 'particle', plist('textureFileName', 'nobody.png')),
      ...Object.assign(
        {},
        ...['art/spark', 'fx/drop', 'nobody'].map(name => ({
          ...picture(`assets/${name}.png`, dot),
          [`assets/${name}.png`]: draw('ab')
        }))
      ),
      ...scene([
        part('cc.ParticleSystem2D', { _file: ref(idOf('assets/fire.plist')) }),
        part('cc.ParticleSystem2D', { _file: ref(idOf('assets/fx/rain.plist')) })
      ])
    });
  assert.deepEqual([slots.map(one => one.id).sort(), problems], [['drop', 'spark'], []]);
  assert.deepEqual([texts.fire, Object.keys(texts).sort()], [fire, ['fire', 'rain']]);
  // A skin that shows one finds both by the id of the file.
  assert.deepEqual(
    ['assets/fire.plist', 'assets/fx/rain.plist'].map(file => {
      const { text, picture } = particles.get(idOf(file));
      return [text, pictures.get(picture).id];
    }),
    [
      ['fire', 'spark'],
      ['rain', 'drop']
    ]
  );
  assert.deepEqual(left.sort(), ['assets/idle.plist', 'assets/nobody.png']);
});

test('a kind of asset that nothing here takes over is told of, and so is a picture that cannot be read', async t => {
  const { slots, problems, bytesOf, pictureOf } = await bring(t, {
    ...fileOf('assets/dragon.skel', 'spine-data', 'bones'),
    ...fileOf('assets/glow.mtl', 'material', '{}'),
    ...fileOf('assets/spare.mtl', 'material', '{}'),
    ...picture('assets/old.tga', { raw: [2, 1], offset: [0, 0] }),
    'assets/old.tga': 'no picture',
    ...scene([
      { ...sprite('assets/old.tga'), _customMaterial: ref(idOf('assets/glow.mtl')) },
      part('sp.Skeleton', { _skeletonData: ref(idOf('assets/dragon.skel')) })
    ])
  });
  assert.equal(problems.length, 2);
  assert.match(problems[0], /^assets\/old\.tga: old\.tga is no picture that can be read\. Its slot is empty/);
  assert.match(problems[1], /^The game uses these, .*: assets\/glow\.mtl, assets\/dragon\.skel$/);
  assert.deepEqual(
    slots.map(one => one.id),
    ['old']
  );
  assert.deepEqual([rowsOf(bytesOf('old')), pictureOf('assets/old.tga').width], [['..'], 2]);
});

/**
 * Takes the scripts of a small game over. `plugins` are those that the editor was told to load ahead of the others, for
 * the whole page. What it was told besides stands behind the text of one, as in `[text, { loadPluginInWeb: false }]`.
 */
function take(t, files, plugins = {}) {
  const written = (list, isPlugin) =>
      Object.entries(list).map(([file, content]) => {
        const [text, more] = [content].flat(),
          importer = file.endsWith('ts') ? 'typescript' : 'javascript';
        return {
          [file]: text,
          ...(/\.[cm]?[jt]s$/.test(file) && metaOf(file, importer, { isPlugin, ...more }))
        };
      }),
    { old, out } = folders(t, Object.assign({}, ...written(files, false), ...written(plugins, true))),
    project = openProject({
      ...{ out, options: { language: 'en' }, from: ['Cocos', 'Cocos'], title: 'Small', words: '', sources: [] }
    });
  project.write('package.json', '{ "type": "module" }');
  return {
    ...takeCocosSources({ ts, ...openCocos(old, undefined, 'TEST'), ...project }),
    out,
    textOf: file => fs.readFileSync(path.join(out, file), 'utf8'),
    load: file => import(pathToFileURL(path.join(out, file)))
  };
}

/**
 * What the TypeScript of this repository asks about in the new project at its strictest, and whether there is anything in
 * it that Node cannot leave out, or an import that it would look for in vain.
 */
function askedIn(out, options) {
  const root = fileURLToPath(new URL('../..', import.meta.url)),
    compilerOptions = {
      ...{ target: 'ES2024', module: 'ESNext', moduleResolution: 'bundler', lib: ['ES2024', 'DOM'], types: [] },
      ...{ strict: true, erasableSyntaxOnly: true, verbatimModuleSyntax: true, allowImportingTsExtensions: true },
      ...{ noEmit: true, ...options }
    };
  fs.writeFileSync(path.join(out, 'tsconfig.json'), JSON.stringify({ compilerOptions, include: ['src'] }));
  const { stdout } = spawnSync(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', out], {
    ...{ cwd: out, encoding: 'utf8' }
  });
  return stdout.split('\n').filter(Boolean);
}

test(
  'a script that takes nothing from the engine goes on where it stood, and what stands on another goes where that goes',
  compiles,
  async t => {
    const main = `import { _decorator, Component, Label as Text } from 'cc';
import { best } from './score';
const { ccclass, property } = _decorator;
@ccclass('Main')
export class Main extends Component {
  static home = 1;
  @property(Text) label: Text = null;
  start() {
    this.label.string = String(best());
  }
}
`,
      { kept, modules, homes, problems, libraries, textOf, load, out } = take(t, {
        'assets/scripts/core/rules.ts': '\uFEFF// The rules.\r\nexport const LIMIT = 3;\r\n',
        'assets/scripts/core/index.ts': "export * from './rules';\n",
        'assets/scripts/score.ts': "import { LIMIT } from './core';\nexport const best = () => LIMIT * 2;\n",
        'assets/scripts/Main.ts': main,
        'assets/scripts/ending.ts': "import { Main } from './Main';\nexport const home = () => Main.home;\n",
        'assets/scripts/env.ts': "import { EDITOR } from 'cc/env';\nexport const isEditor = EDITOR;\n",
        // These never import the engine, and stand on it all the same.
        'assets/scripts/old.ts': "export const tell = () => cc.log('here');\n",
        'assets/scripts/more.ts': "declare module 'cc' {\n  interface Node {\n    tag: string;\n  }\n}\nexport {};\n"
      });
    assert.deepEqual(kept.sort(), ['src/scripts/core/index.ts', 'src/scripts/core/rules.ts', 'src/scripts/score.ts']);
    assert.equal(homes.get('assets/scripts/score.ts'), 'src/scripts/score.ts');
    assert.equal(homes.has('assets/scripts/Main.ts'), false);
    assert.deepEqual(Object.fromEntries(modules.map(({ file, ...one }) => [file, one])), {
      'src/scripts/Main': {
        ...{ from: 'assets/scripts/Main.ts', uses: ['assets/scripts/score.ts'], engine: ['Component', 'Label'] }
      },
      'src/scripts/ending': { from: 'assets/scripts/ending.ts', uses: ['assets/scripts/Main.ts'], engine: [] },
      'src/scripts/env': { from: 'assets/scripts/env.ts', uses: [], engine: ['EDITOR'] },
      'src/scripts/old': { from: 'assets/scripts/old.ts', uses: [], engine: ['cc'] },
      'src/scripts/more': { from: 'assets/scripts/more.ts', uses: [], engine: ['cc'] }
    });
    // The others are there to be read, as they were.
    assert.equal(textOf('design/original/src/scripts/Main.ts'), main);
    assert.equal(textOf('src/scripts/core/rules.ts'), '// The rules.\nexport const LIMIT = 3;\n');
    assert.equal(fs.existsSync(path.join(out, 'design/original/src/scripts/score.ts')), false);
    assert.equal((await load('src/scripts/score.ts')).best(), 6);
    assert.deepEqual([problems, libraries, askedIn(out)], [[], [], []]);
  }
);

test('an address leads to the same file from its new place, however it was written', compiles, async t => {
  const { load, textOf, out } = take(t, {
      'extensions/words/package.json': JSON.stringify({
        ...{ name: 'words', contributions: { 'asset-db': { mount: { path: './assets' } } } }
      }),
      'extensions/words/assets/Words.ts': "export const word = 'hello';\n",
      'assets/a/one.ts': 'export const one = 1;\nexport interface One {\n  id: number;\n}\n',
      'assets/a/index.ts': "export { one as first } from './one';\n",
      'assets/b/two.ts': `import { one } from '../a/one';
import { one as same } from "db://assets/a/one";
import { first } from '../a';
import { word } from '../../extensions/words/assets/Words';
import '../c/noted';
export const all: unknown[] = [one, same, first, word];
export const later = () => import('../a/one');
export const made: import('../a/one').One = { id: one };
`,
      'assets/c/noted.ts': "export {};\n(globalThis as any).noted = 'yes';\n"
    }),
    { all, later, made } = await load('src/b/two.ts');
  assert.deepEqual([...all, (await later()).one, made.id], [1, 1, 1, 'hello', 1, 1]);
  assert.equal(globalThis.noted, 'yes');
  delete globalThis.noted;
  assert.deepEqual(
    [...textOf('src/b/two.ts').matchAll(/(?:from |import\(|import )(['"][^'"]+['"])/g)].map(one => one[1]),
    [
      ...[
        "'../a/one.ts'",
        '"../a/one.ts"',
        "'../a/index.ts'",
        // Wing looks for no code in a folder called `assets`.
        "'../extensions/words/assets_/Words.ts'",
        "'../c/noted.ts'"
      ],
      ...["'../a/one.ts'", "'../a/one.ts'"]
    ]
  );
  assert.deepEqual(askedIn(out), []);
});

test('what only TypeScript knows is written as the JavaScript that it stands for', compiles, async t => {
  const { textOf, kept, problems, out } = take(t, {
    'assets/kinds.ts': `/** What a figure does. */
export enum State {
  /** It stands. */
  Idle,
  Walk = 4,
  Run, // faster
  Both = Walk | 1,
}
export const enum Word { Yes = 'yes', No = 'no' }
enum Side { Left = -1, Right = 1 }
/** What \`Side\` calls a number. */
export const sideOf = (value: Side) => Side[value];
export const first: State.Idle = State.Idle;
export type Moves = State.Walk | Word.Yes;
export class Figure {
  steps = 0;

  /** Says who it is. */
  constructor(
    public readonly name: string,
    private state = State.Idle,
    protected mark?: Word,
  ) {
    this.steps = this.state;
  }
}
export class Dog extends Figure {
  constructor(private age: number) { super('dog'); this.steps += this.age; }
}
export const size = (one: unknown) => (<string>one).length + (<any[]>one)[0].length;
`
  });
  assert.deepEqual([kept, problems], [['src/kinds.ts'], []]);
  assert.equal(
    textOf('src/kinds.ts'),
    `/** What a figure does. */
export const State = {
  /** It stands. */
  Idle: 0,
  Walk: 4,
  Run: 5, // faster
  Both: 5 /* Walk | 1 */,
} as const;
export type State = (typeof State)[keyof typeof State];
export const Word = { Yes: 'yes', No: 'no' } as const;
export type Word = (typeof Word)[keyof typeof Word];
const Side = { [-1]: 'Left', 1: 'Right', Left: -1, Right: 1 } as const;
type Side = (typeof Side)[Exclude<keyof typeof Side, number>];
/** What \`Side\` calls a number. */
export const sideOf = (value: Side) => Side[value];
export const first: typeof State.Idle = State.Idle;
export type Moves = typeof State.Walk | typeof Word.Yes;
export class Figure {
  steps = 0;

  public readonly name: string;
  private state: State;
  protected mark?: Word;
  /** Says who it is. */
  constructor(
    name: string,
    state = State.Idle,
    mark?: Word,
  ) {
    this.name = name;
    this.state = state;
    this.mark = mark;
    this.steps = this.state;
  }
}
export class Dog extends Figure {
  private age: number;
  constructor(age: number) { super('dog');
    this.age = age;
    this.steps += this.age; }
}
export const size = (one: unknown) => (one as string).length + (one as any[])[0].length;
`
  );
  assert.deepEqual(askedIn(out), []);
});

test('what was written otherwise does the same as what TypeScript makes of it', compiles, async t => {
  const files = {
      'assets/colours.ts': `export enum Colour { Red, Green = 'green', Blue = 1 << 2, Sky = Blue }
export default class Paint {
  constructor(readonly colour: Colour, public coats = 1) {}
  toString() { return Colour[this.colour as Colour.Red] + this.coats; }
}
`,
      'assets/play.ts': `import Paint, { Colour } from './colours';
import type * as colours from './colours';
enum Level { Easy = 1, Hard = Easy * 10 }
namespace Told { export type Name = string; }
abstract class Shape<T> {
  declare readonly kind: string;
  sides!: number;
  static made = 0;
  readonly list: T[] = [];
  protected constructor(name: Told.Name);
  protected constructor(private readonly name: Told.Name, public near?: Shape<T>) {
    Shape.made++;
    this.begin();
  }
  protected begin() { this.list.push(this.name as unknown as T); }
  abstract area(): number;
  tell() { return [this.name, this.sides, this.near === undefined, this.list.length].join(); }
}
class Square extends Shape<string> {
  size = this.list.length;
  constructor(protected edge: number, private readonly paint = new Paint(Colour.Blue)) {
    super('square');
    this.size += edge;
  }
  protected override begin() { super.begin(); this.edge = 99; }
  area() { return (<number>this.edge) ** 2; }
  say = () => this.paint + ' ' + this.edge;
}
export function play() {
  const square = new Square(3),
    all: colours.Colour[] = [Colour.Red, Colour.Green],
    names: string[] = [];
  for (const key in Colour) names.push(key + '=' + Colour[key as keyof typeof Colour]);
  return [
    ...[square.tell(), square.area(), square.say(), square.size, Shape.made],
    ...[Level.Hard, Level['Easy'], Colour['Sky'], all, names, Object.keys(Colour), typeof window],
  ];
}
`
    },
    { kept, load, textOf, out } = take(t, files),
    compiled = path.join(out, 'compiled');
  assert.deepEqual(kept.sort(), ['src/colours.ts', 'src/play.ts']);
  for (const [file, text] of Object.entries(files)) {
    const { outputText } = ts.transpileModule(text, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
    });
    fs.mkdirSync(compiled, { recursive: true });
    fs.writeFileSync(path.join(compiled, path.basename(file, '.ts') + '.js'), outputText);
  }
  fs.writeFileSync(path.join(compiled, 'package.json'), '{ "type": "commonjs" }');
  const before = createRequire(import.meta.url)(path.join(compiled, 'play.js')).play();
  assert.deepEqual((await load('src/play.ts')).play(), before);
  // Both have really played.
  assert.deepEqual(before.slice(0, 7), ['square,,true,1', 9, 'Sky1 3', 4, 1, 10, 1]);
  // Nobody asks `Level` what a number is called.
  assert.match(textOf('src/play.ts'), /const Level = \{ Easy: 1, Hard: 10 \/\* Easy \* 10 \*\/ \} as const;/);
  assert.match(textOf('src/colours.ts'), /const Colour = \{ 0: 'Red', 4: 'Sky', Red: 0,/);
});

test(
  'what is only spoken of as a type is imported as one, and what is never spoken of is not imported',
  compiles,
  async t => {
    const { kept, textOf, load, out, problems } = take(t, {
      'assets/things.ts': `export interface Thing { id: number }
export type Name = string;
export class Box { static made = 0; id = ++Box.made; }
export const makeThing = (id: number): Thing => ({ id });
export default interface Shelf { boxes: Box[] }
`,
      'assets/list.ts': `import Shelf, { Thing, makeThing, Box as Case, Name } from './things';
import * as things from './things';
import { Main } from './Main';
export { Thing, makeThing } from './things';
export { Case, Name };
const own = 1;
type Own = typeof own;
export { own, Own };
export const shelf: Shelf = { boxes: [] };
export const all: things.Thing[] = [makeThing(own)];
export let last: Case | undefined;
`,
      'assets/store.ts': "import { Box } from './things';\nexport class Store extends Box {}\n",
      'assets/Main.ts': "import { Component } from 'cc';\nexport class Main extends Component {}\n"
    });
    // Nothing is left of the import that would have led to the engine.
    assert.deepEqual(kept.sort(), ['src/list.ts', 'src/store.ts', 'src/things.ts']);
    assert.equal(
      textOf('src/list.ts').split('const own')[0],
      `import { type default as Shelf, type Thing, makeThing, Box as Case, type Name } from './things.ts';
import type * as things from './things.ts';
export { type Thing, makeThing } from './things.ts';
export { Case, type Name };
`
    );
    const { all, Case } = await load('src/list.ts');
    assert.deepEqual([all, new Case().id], [[{ id: 1 }], 1]);
    assert.equal(new (await load('src/store.ts')).Store().id, 2);
    assert.deepEqual([askedIn(out), problems], [[], []]);
  }
);

test('a type that is the default of its file is gone when the program runs, and a class is not', compiles, async t => {
  const { problems, textOf, load, out } = take(t, {
    'assets/speed.ts':
      'type Speed = { value: number };\nexport const START: Speed = { value: 3 };\nexport default Speed;\n',
    'assets/shape.ts': 'interface Shape {\n  sides: number;\n}\nexport default Shape;\nexport const SIDES = 4;\n',
    'assets/level.ts': 'class Level {\n  n = 1;\n}\nexport default Level;\n',
    'assets/rules.ts': `import Speed, { START } from './speed';
import Shape, { SIDES } from './shape';
import Level from './level';
export const all: [Speed, Shape, number] = [START, { sides: SIDES }, new Level().n];
`
  });
  assert.deepEqual((await load('src/rules.ts')).all, [{ value: 3 }, { sides: 4 }, 1]);
  assert.match(textOf('src/speed.ts'), /\nexport type \{ Speed as default \};\n$/);
  assert.match(textOf('src/level.ts'), /\nexport default Level;\n$/);
  assert.deepEqual([askedIn(out), problems], [[], []]);
});

test('what marks a class for the editor alone is left out, and the class stays', compiles, async t => {
  const { kept, modules, textOf, load, out, problems } = take(t, {
    'assets/Purse.ts': `import { _decorator } from 'cc';
const { ccclass, property } = _decorator;

/** What a player has. */
@ccclass('Purse')
export class Purse {
  @property({ tooltip: 'What it begins with' })
  coins = 3;
  @property private best = 0;
  add(more: number) { this.coins += more; return Math.max(this.best, this.coins); }
}
`,
    'assets/Shop.ts': "import { _decorator } from 'cc';\n@_decorator.ccclass\nexport class Shop {}\n",
    // This one goes on with the mark itself, and that is work of the engine.
    'assets/marks.ts':
      "import { _decorator } from 'cc';\nexport const { ccclass } = _decorator;\nexport const mark = ccclass;\n"
  });
  assert.deepEqual(kept.sort(), ['src/Purse.ts', 'src/Shop.ts']);
  assert.deepEqual(
    modules.map(({ from, engine }) => [from, engine]),
    [['assets/marks.ts', ['_decorator']]]
  );
  assert.equal(
    textOf('src/Purse.ts'),
    `/** What a player has. */
export class Purse {
  coins = 3;
  private best = 0;
  add(more: number) { this.coins += more; return Math.max(this.best, this.coins); }
}
`
  );
  assert.equal(new (await load('src/Purse.ts')).Purse().add(2), 5);
  assert.deepEqual([askedIn(out), problems], [[], []]);
});

test(
  'a script that Node cannot run, or that asks for what is not there, is kept to be read and told of',
  compiles,
  t => {
    const { kept, modules, problems } = take(t, {
      'assets/own.ts': 'const once = (made: any) => made;\n@once\nexport class Own {}\n',
      'assets/space.ts': 'namespace Space {\n  export const wide = 3;\n}\nexport const wide = Space.wide;\n',
      'assets/older.ts': 'module Older {\n  export type Name = string;\n}\nexport const name: Older.Name = "";\n',
      'assets/taken.ts': "import all = require('./space');\nexport const taken = all;\n",
      'assets/given.ts': 'const given = 1;\nexport = given;\n',
      'assets/lots.ts': 'export enum Lot { Drawn = Math.random() }\n',
      'assets/late.ts': 'export const later = (name: string) => import(name);\n',
      'assets/net.ts': "import { io } from 'socket.io-client';\nexport const open = () => io();\n",
      'assets/after.ts': "import { open } from './net';\nexport const again = () => open();\n"
    });
    assert.deepEqual(kept, []);
    assert.equal(modules.length, 9);
    assert.deepEqual(
      problems.map(one => [...one.matchAll(/`(assets\/\S+)` \(([^)]*\)?`)\)/g)].map(([, file, why]) => [file, why])),
      [
        [['assets/net.ts', '`socket.io-client`']],
        [
          ['assets/own.ts', '`@once`'],
          ['assets/space.ts', '`namespace`'],
          ['assets/older.ts', '`namespace`'],
          ['assets/taken.ts', '`import =`'],
          ['assets/given.ts', '`export =`'],
          ['assets/lots.ts', '`enum`'],
          ['assets/late.ts', '`import()`']
        ].sort(([a], [b]) => (a < b ? -1 : 1))
      ]
    );
  }
);

test(
  'a script that asks the page or a platform by itself comes along, with what the new project has for that',
  compiles,
  async t => {
    const { kept, change, textOf, load, problems } = take(t, {
      'assets/save.ts': "export const best = () => Number(localStorage.getItem('best') ?? 0);\n",
      'assets/share.ts': `declare const tt: any;
const page = window as any;
export const share = () => page.shares ?? (<any>window).wx?.share() ?? window['qq'] ?? tt.share();
export const here = typeof window === 'undefined' ? 'node' : 'page';
export const wide = () => ({ window: 1, wide: window.innerWidth });
`,
      'assets/beep.ts': `const Context = (window as any).AudioContext || (window as any).webkitAudioContext;
export const canBeep = Boolean(Context);
`,
      // A field of the game may be called like something of the page.
      'assets/quiet.ts':
        "export const quiet = { wx: 1, localStorage: 2 };\nexport const all = [quiet.wx, quiet['localStorage']];\n",
      'assets/words.ts': "const page = window as any;\npage.words = { hello: 'Hello' };\n",
      'assets/start.ts': "import './begin';\nexport {};\n",
      'assets/begin.ts': 'console.assert(true);\n'
    });
    assert.equal(kept.length, 7);
    // Node has no `window`. What asks whether there is one still does so.
    assert.deepEqual([(await load('src/share.ts')).here, (await load('src/beep.ts')).canBeep], ['node', false]);
    assert.match(
      textOf('src/share.ts'),
      /page\.shares \?\? \(globalThis as any\)\.wx\?\.share\(\) \?\? globalThis\['qq'\]/
    );
    assert.match(textOf('src/share.ts'), /\{ window: 1, wide: globalThis\.innerWidth \}/);
    await load('src/words.ts');
    assert.deepEqual(globalThis.words, { hello: 'Hello' });
    delete globalThis.words;
    assert.deepEqual(
      problems.map(one => [/`(?:localStorage|wx|AudioContext)`|^Cocos runs/.exec(one)[0], one.split(': ').at(-1)]),
      [
        ['`localStorage`', '`src/save.ts`'],
        ['`wx`', '`src/share.ts`'],
        ['`AudioContext`', '`src/beep.ts`'],
        // `begin.ts` is asked for by another.
        ['Cocos runs', '`src/words.ts`']
      ]
    );
    // None of it belongs to a file that is written anew, so whoever writes the first part hears of it.
    assert.deepEqual(
      change,
      problems.filter(one => !one.includes('design/original'))
    );
  }
);

test(
  'a library that gives itself to the whole page becomes a module, and who uses it asks for it by its name',
  compiles,
  async t => {
    const { kept, libraries, problems, textOf, load, out } = take(
      t,
      {
        'assets/lib/counter.d.ts': 'declare namespace counter {\n  function up(by: number): number;\n}\n',
        'assets/game.ts': `declare const Mill: any;
export const count = () => counter.up(2) + (window as any).Dice.roll();
export const mill = () => Mill.turn();
`,
        'assets/plain.ts': 'export const none = 0;\n'
      },
      {
        'assets/lib/counter.min.js': '\uFEFFvar counter = { n: 0, up: function (by) { return (this.n += by); } };',
        'assets/lib/dice.js': '(function (root) { root.Dice = { roll: function () { return 3; } }; })(this);',
        // The names of this one are its own, though they are short.
        'assets/lib/mill.js':
          '!function(t){var cc={go:1};t.Mill={turn:function(){return cc.go+counter.up(0)}}}(window);',
        'assets/lib/extend.js': 'cc.Node.prototype.shake = function () {};'
      }
    );
    assert.deepEqual(kept.sort(), ['src/game.ts', 'src/plain.ts']);
    assert.deepEqual(libraries, [
      { name: 'counter', from: 'assets/lib/counter.min.js', file: 'src/sdk/counter.js', names: ['counter'] },
      { name: 'dice', from: 'assets/lib/dice.js', file: 'src/sdk/dice.js', names: ['Dice'] },
      { name: 'extend', from: 'assets/lib/extend.js', anew: true },
      { name: 'mill', from: 'assets/lib/mill.js', file: 'src/sdk/mill.js', names: ['Mill'] }
    ]);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /^The library extend stands on the engine of Cocos/);
    assert.equal(
      textOf('src/game.ts'),
      `import { counter } from './sdk/counter.js';
import './sdk/dice.js';
import { Mill } from './sdk/mill.js';

export const count = () => counter.up(2) + (globalThis as any).Dice.roll();
export const mill = () => Mill.turn();
`
    );
    assert.equal(textOf('src/plain.ts'), 'export const none = 0;\n');
    globalThis.window = globalThis;
    try {
      const { count, mill } = await load('src/game.ts');
      assert.deepEqual([count(), mill()], [5, 3]);
    } finally {
      for (const name of ['window', 'counter', 'Dice', 'Mill']) delete globalThis[name];
    }
    // Nothing says what is in the others.
    assert.deepEqual(askedIn(out, { noImplicitAny: false }), []);
  }
);

test('scripts in JavaScript come along as well, those with `exports` of their own as modules', compiles, async t => {
  const { kept, libraries, modules, problems, load, textOf, out } = take(
    t,
    {
      'assets/lib/round.js':
        "import { base } from './base';\nexport const round = value => Math.round(value) + base;\n",
      'assets/lib/base.js': 'export const base = 0;\n',
      'assets/lib/pack.js':
        'exports.pack = list => list.join();\nmodule.exports.size = 3;\nexports.mark = Badge.text;\n',
      'assets/lib/pack.d.ts':
        'export function pack(list: unknown[]): string;\nexport const size: number;\nexport const mark: string;\n',
      'assets/lib/make.js': 'module.exports = function make() { return { made: true }; };\n',
      'assets/lib/look.js': "import { find } from 'cc';\nexport const look = () => find('Canvas');\n",
      'assets/use.ts': `import { round } from './lib/round';
import { pack as packed, size } from './lib/pack';
import make from './lib/make.js';
export const all = [round(1.6), packed([1, 2]), size, make().made];
export const label = (one: Badge.Style) => one.wide + new Badge().text;
`,
      // What declares the library below is a module, and has a name for the page.
      'assets/badge.d.ts': `export = Badge;
export as namespace Badge;
declare class Badge {
  text: string;
}
declare namespace Badge {
  interface Style {
    wide: number;
  }
}
`
    },
    {
      'assets/badge.js':
        "(function (root) { root.Badge = function () { this.text = 'new'; }; root.Badge.text = 'B'; })(window);"
    }
  );
  assert.deepEqual(kept, ['src/use.ts']);
  assert.deepEqual(problems, []);
  assert.deepEqual(
    modules.map(({ from, engine }) => [from, engine]),
    [['assets/lib/look.js', ['find']]]
  );
  assert.deepEqual(libraries.map(({ from, file, names }) => [from, file, names]).sort(), [
    ['assets/badge.js', 'src/sdk/badge.js', ['Badge']],
    ['assets/lib/base.js', 'src/lib/base.js', ['base']],
    ['assets/lib/make.js', 'src/lib/make.js', []],
    ['assets/lib/pack.js', 'src/lib/pack.js', ['pack', 'size']],
    ['assets/lib/round.js', 'src/lib/round.js', ['round']]
  ]);
  assert.match(textOf('src/lib/pack.d.ts'), /^export function pack/);
  assert.equal(fs.existsSync(path.join(out, 'src/badge.d.ts')), false);
  globalThis.window = globalThis;
  try {
    const { all, label } = await load('src/use.ts');
    assert.deepEqual([...all, label({ wide: 1 })], [2, '1,2', 3, true, '1new']);
    assert.equal((await load('src/lib/pack.js')).default.mark, 'B');
  } finally {
    for (const name of ['window', 'Badge']) delete globalThis[name];
  }
  assert.deepEqual(askedIn(out, { noImplicitAny: false }), []);
});

test(
  'a script that asks for another with `require` is kept to be read, unless it has all of that in itself',
  compiles,
  async t => {
    const { kept, libraries, modules, problems, load } = take(t, {
      'assets/Proto.js': "var minimal = require('protobufjs/minimal');\nmodule.exports = { tag: minimal.tag };\n",
      'assets/Codec.ts': "import proto from './Proto.js';\nexport const tag = proto.tag;\n",
      'assets/sum.js': "var table = require('./table');\nmodule.exports = table[0] + table[1];\n",
      'assets/table.js': 'module.exports = [1, 2];\n',
      // One that was packed before hands its parts a `require` of its own.
      'assets/packed.js': `module.exports = (function (parts) {
  function require(name) { return parts[name]; }
  return require('./two') + 1;
})({ './two': 2 });
`,
      // What is of Node is on no page. A library only asks for it where that is.
      'assets/random.js': "module.exports = function (isNode) { return isNode ? require('crypto') : 4; };\n",
      'assets/use.ts': `import packed from './packed.js';
import random from './random.js';
export const all = [packed, random(false)];
`
    });
    assert.deepEqual(kept, ['src/use.ts']);
    assert.deepEqual(
      modules.map(({ from, uses }) => [from, uses]),
      [
        ['assets/Codec.ts', ['assets/Proto.js']],
        ['assets/Proto.js', []],
        ['assets/sum.js', ['assets/table.js']]
      ]
    );
    assert.deepEqual(
      libraries.map(one => one.from),
      ['assets/packed.js', 'assets/random.js', 'assets/table.js']
    );
    assert.deepEqual(
      problems.map(one => one.split(': ').at(-1)),
      ['`assets/Proto.js` (`protobufjs/minimal`)', '`assets/sum.js` (`require`)']
    );
    assert.deepEqual((await load('src/use.ts')).all, [3, 4]);
  }
);

test('who imports a script with `module.exports` gets what that is in the end', compiles, async t => {
  const { load } = take(t, {
    'assets/bus.js': "class Bus { on() { return 'heard'; } }\nmodule.exports = new Bus();\n",
    'assets/list.js': 'module.exports = [];\n',
    'assets/off.js': 'module.exports = false;\n',
    'assets/twice.js': 'module.exports = { a: 1 };\nmodule.exports = { b: 2 };\n',
    'assets/use.ts': `import bus from './bus.js';
import list from './list.js';
import off from './off.js';
import twice, { b } from './twice.js';
export const all = [bus.on(), list, off, twice, b];
`
  });
  assert.deepEqual((await load('src/use.ts')).all, ['heard', [], false, { b: 2 }, 2]);
});

test('a script with the ending of a module goes by that of the others', compiles, async t => {
  const { kept, libraries, load } = take(t, {
    'assets/lib/tone.mjs': 'export const tone = 440;\n',
    'assets/use.ts': "import { tone } from './lib/tone.mjs';\nexport const high = tone * 2;\n"
  });
  assert.deepEqual([kept, libraries.map(one => one.file)], [['src/use.ts'], ['src/lib/tone.js']]);
  assert.equal((await load('src/use.ts')).high, 880);
});

test('a plugin finds the page by all of its names, and neither a loader of modules nor Node', compiles, async t => {
  const { problems, load, textOf } = take(
    t,
    {
      'assets/use.ts': `declare const Base: any, Case: any, Codec: any, Own: any;
export const all = [Base.one, Case.two, Codec.isPage, Own.three];
`
    },
    {
      // What a bundler puts around a library, so that it goes with whatever is there.
      'assets/lib/base.js': `(function (page, make) {
  typeof exports === 'object' && typeof module !== 'undefined' ? (module.exports = make()) : (page.Base = make());
})(this, function () { return { one: 1 }; });`,
      'assets/lib/case.js': `(function (page, make) {
  if (typeof module === 'object') module.exports = make(require('base'));
  else if (typeof define === 'function') define(['base'], make);
  else page.Case = make(page.Base);
})(typeof self === 'undefined' ? this : self, function (base) { return { two: base.one + 1 }; });`,
      'assets/lib/codec.js': `global.Codec = {
  isPage: [window, self, globalThis, this].every(one => one === global) && typeof require === 'undefined'
};`,
      // One of its own goes first.
      'assets/lib/own.js': 'const global = { three: 3 };\nwindow.Own = global;'
    }
  );
  try {
    assert.deepEqual((await load('src/use.ts')).all, [1, 2, true, 3]);
  } finally {
    for (const name of ['Base', 'Case', 'Codec', 'Own']) delete globalThis[name];
  }
  // Node has a `global` of its own, and a page has none. That may have a loader of modules, which a plugin must not find.
  const page = createContext({ define() {}, require() {}, module: {}, exports: {} });
  for (const name of ['base', 'case', 'codec'])
    runInContext(`{${textOf(`src/sdk/${name}.js`).replace(/^(?:import|export) .*/gm, '')}}`, page);
  assert.deepEqual([page.Case.two, page.Codec.isPage], [2, true]);
  assert.deepEqual(problems, []);
});

test('plugins run in the order of Cocos, whether a script asks for them or not', compiles, async t => {
  const written = names =>
      Object.fromEntries(names.map(name => [`assets/${name}.js`, `(window.ran ??= []).push('${name}');`])),
    settings = first => ({
      'settings/v2/packages/project.json': {
        script: { sortingPlugin: first.map(name => idOf(`assets/${name}.js`)) }
      }
    }),
    orderOf = async (names, first = []) => {
      const { plugins, load } = take(t, settings(first), written(names));
      try {
        for (const file of plugins) await load(file);
        return globalThis.ran;
      } finally {
        delete globalThis.ran;
      }
    };
  // As words are sorted, wherever they lie.
  assert.deepEqual(await orderOf(['b/Alpha', 'a/beta', 'a/Zlib']), ['b/Alpha', 'a/beta', 'a/Zlib']);
  // Each that a project puts ahead of another goes right before that. This one is in the manual of Cocos.
  assert.deepEqual(await orderOf([...'12345678'], [...'83175']), [...'83124756']);
  assert.deepEqual(await orderOf(['one', 'two'], ['gone', 'two', 'one']), ['two', 'one']);
});

test('a plugin that a project does not load on the web stays behind, and is told of', compiles, t => {
  const { plugins, libraries, problems, textOf, out } = take(
    t,
    {
      'assets/pay.d.ts': 'declare const Pay: { now(): number };\n',
      'assets/use.ts': 'export const pay = (isPhone: boolean) => (isPhone ? Pay.now() : 0);\n'
    },
    { 'assets/all.js': 'window.All = 1;', 'assets/pay.js': ['window.Pay = phone.pay;', { loadPluginInWeb: false }] }
  );
  assert.deepEqual([plugins, libraries.map(one => one.from)], [['src/sdk/all.js'], ['assets/all.js']]);
  assert.deepEqual(problems, [
    'The project does not load these plugins on the web, so they were left behind: `assets/pay.js`'
  ]);
  // What it is made of is still known.
  assert.equal(textOf('src/pay.d.ts'), 'declare const Pay: { now(): number };\n');
  assert.deepEqual(askedIn(out), []);
});

test('a name that nothing puts on the page is told of, with what the original had it from', compiles, t => {
  const files = {
      'assets/track.ts': `declare const GameTrack: any;
export const start = () => GameTrack.start() + (window as any).hideLoading() + (window as any).Score.best;
`,
      'assets/Main.ts': `import { Component } from 'cc';
declare const GameTrack: any, Rank: any;
export class Main extends Component {
  start() { GameTrack.end(); Rank.show(); }
}
`,
      // Some pages have these, some script puts them there, or the names are of the game itself.
      'assets/most.ts': `declare const FBInstant: any, Store: any, Extra: any, Pay: any;
const page = window as any, window_ = { Shop: { open: () => 1 } };
page.Store = { open: () => 2 };
Object.defineProperty(window, 'Extra', { value: { open: () => 3 } });
export const all = () => [Store.open(), Extra.open(), Pay.open(), window_.Shop.open(), (window as any).Late?.open()];
export const ads = () => page.Ads && (window as any).Ads && (window as any).Ads.show();
export const start = () => (typeof FBInstant === 'undefined' ? navigator.language : FBInstant.start());
export const save = () => (globalThis as any).webkitAudioContext.now() + (globalThis as any).tt.save();
export const near = (window: any) => window.Near.open();
`
    },
    plugins = { 'assets/pay.js': "(function (page) { page['P' + 'ay'] = 1; /* Pay */ })(window);" },
    tellOf = more => take(t, { ...files, ...more }, plugins),
    { problems, change } = tellOf({
      'build-templates/web-mobile/index.ejs': `<title>Rank</title><script src="sdk.js"></script>
<script async src="https://cdn.example.com/rank.js"></script>
<script>function hideLoading() {} window.Late = { open() {} };</script>
`,
      'build-templates/web-mobile/sdk.js': 'window.GameTrack = { start() {}, end() {} };\n',
      'build-templates/web-mobile/score.js': 'Object.assign(window, { Score: { best: window.Ads ? 2 : 1 } });\n',
      // No page of the web.
      'build-templates/wechatgame/game.js': 'window.Rank = {};\n'
    }),
    told = problems.filter(one => /names/.test(one)),
    bare = tellOf({}).problems.filter(one => /names/.test(one));
  assert.deepEqual(
    told.map(one => [...one.matchAll(/`([^`]+)`/g)].map(([, said]) => said)),
    [
      ['build-templates/web-mobile/sdk.js', 'GameTrack', 'src/track.ts'],
      ['build-templates/web-mobile/sdk.js', 'GameTrack', 'assets/Main.ts'],
      // What comes from elsewhere may give a name, and so may a script that does no more than speak of it.
      ['https://cdn.example.com/rank.js', 'build-templates/web-mobile/score.js', 'Score', 'src/track.ts'],
      ['https://cdn.example.com/rank.js', 'build-templates/web-mobile/score.js', 'Rank', 'assets/Main.ts'],
      // One that a script only uses where it is counts as well, once it is seen to be there.
      ['build-templates/web-mobile/index.ejs', 'Late', 'src/most.ts', 'hideLoading', 'src/track.ts']
    ]
  );
  // Whoever writes the new code hears of what came along.
  assert.deepEqual(
    change.filter(one => /names/.test(one)),
    told.filter(one => one.includes('`src/track.ts`'))
  );
  assert.deepEqual(
    bare.map(one => one.replace(/^.* Bring that script along, or write what the game needs of it: /, '')),
    [
      '`GameTrack` (`src/track.ts`), `hideLoading` (`src/track.ts`), `Score` (`src/track.ts`)',
      '`GameTrack` (`assets/Main.ts`), `Rank` (`assets/Main.ts`)'
    ]
  );
});

test('a script with the address of a server or a key to one comes along, and only where it is is told', compiles, t => {
  const { kept, problems } = take(
    t,
    {
      'assets/net.ts': `export const SERVER = 'wss://game.example.com/ws';
export const keys = { appSecret: 'k3y-0123456789' };
export const open = (port: number) => new WebSocket(\`ws://10.1.2.3:\${port}\`);
export const load = (id: number) => fetch('https://api.example.com/list?id=' + id);
`,
      // None of these leads to a server of the game.
      'assets/page.ts': `export const help = 'https://www.example.com/help';
export const picture = { url: 'https://cdn.example.com/art/lamp.png' };
export const own = { host: '127.0.0.1', token: 'coin', version: '1.2.3.4' };
`
    },
    { 'assets/push.js': "window.Push = { apiKey: 'ab12cd34ef' };" }
  );
  assert.deepEqual(kept, ['src/net.ts', 'src/page.ts']);
  assert.equal(problems.length, 1);
  assert.equal(
    problems[0].split(': ').at(-1),
    '`assets/net.ts` (`SERVER`, `appSecret`, `WebSocket()`, `fetch()`), `assets/push.js` (`apiKey`)'
  );
  assert.doesNotMatch(problems[0], /example|10\.1|k3y|ab12/);
});
