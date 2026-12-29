// SPDX-License-Identifier: Apache-2.0
// The animation clips of a game from Cocos Creator 3.8: read from its `.anim` files, written as data, and played by the kit
// on a genuine engine. tests/fixtures/migrate-cocos/clips.json holds what Cocos 3.8.8 showed and told in every frame while
// it played the same files, measured in a browser under a controlled clock: once with frames of a sixtieth of a second, and
// once with uneven ones.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, afterEach } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as egret from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createSkinUi } from '@egret/engine/web/skin';
import { clipText, readClip } from '../../tools/egret-migrate/origins/cocos3/clips.mjs';
import { workspaceModules } from '../../tools/pack-single-file.mjs';
import { inEnglish } from '../fixtures/migrate-cocos/editor.mjs';
import { host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  measured = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/migrate-cocos/clips.json'), 'utf8'));

// A project in small: the files of the kit, and the engine under the name that they know.
const project = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-clips-'));
after(() => fs.rmSync(project, { recursive: true, force: true }));
const put = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), text);
    return path.join(project, name);
  },
  load = name => import(pathToFileURL(path.join(project, name)).href);
put('package.json', '{ "type": "module" }');
put('node_modules/@egret/2d/package.json', '{ "name": "@egret/2d", "type": "module", "exports": "./index.mjs" }');
put(
  'node_modules/@egret/2d/index.mjs',
  ['@egret/engine', '@egret/engine/shader2d']
    .map(one => `export * from ${JSON.stringify(import.meta.resolve(one))};\n`)
    .join('')
);
const textOf = name => fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/kit-cocos', name), 'utf8'),
  kit = Object.fromEntries(['clip.ts', 'frame.ts', 'tween.ts'].map(name => [name, textOf(name)]));
// An error that nothing catches would end the tests: the kit hands them over here.
put(
  'src/kit/errors.mjs',
  `export const uncaught = [];
export const setTimeout = run => {
  try {
    run();
  } catch (error) {
    uncaught.push(error.message);
  }
};
`
);
for (const [name, text] of Object.entries(kit))
  put(`src/kit/${name}`, name === 'frame.ts' ? `import { setTimeout } from './errors.mjs';\n${text}` : text);
put('src/kit/picture.ts', textOf('picture.ts'));
const { uncaught } = await load('src/kit/errors.mjs'),
  { Clips, playClip } = await load('src/kit/clip.ts'),
  { picture } = await load('src/kit/picture.ts');
afterEach(() => assert.deepEqual(uncaught.splice(0), []));

/** The pictures of the project, by their numbers: `one@f9941` is called `one 40x30`. */
const assets = { at: id => (id.startsWith('lost') ? undefined : { name: `${id.split('@')[0]} 40x30` }) };
/** What the tool makes of an `.anim` file: what it has read, and the clip as a module of the project has it. */
async function clipOf(anim, name) {
  const { problems, ...clip } = readClip(put(`assets/${name}.anim`, JSON.stringify(anim)), assets),
    text = clipText(name, clip, { from: `assets/${name}.anim` });
  put(`src/data/clips/${name}.ts`, text);
  return { clip: Object.values(await load(`src/data/clips/${name}.ts`))[0], problems, text };
}

/** An interface on a stage. */
async function open() {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    layer = engine.stage.addChild(scope.use(new egret.Sprite())),
    pictures = egret.createAssetType('test-pictures', egret.isTexture),
    errors = [];
  // A picture is as large as its name says.
  engine.assets.register(pictures, {
    async load({ id }) {
      const [width, height] = /(\d+)x(\d+)/.exec(id).slice(1).map(Number);
      return egret.createTexture(
        egret.createImageData2D({ width, height, pixels: new Uint8Array(width * height * 4) })
      );
    },
    dispose: texture => texture.dispose()
  });
  const game = {
    ...{ engine, scope, ui: layer, fontFamily: 'Test', canvas: { width: 720, height: 1280 } },
    ...{ screen: { x: 0, y: 0, width: 720, height: 1280 }, safe: { x: 0, y: 0, width: 720, height: 1280 } },
    browser: {
      ...{ pointer: createPointerInput({ engine, scope, width: 720, height: 1280 }), stage: engine.stage },
      ...{ frame: { width: 720, height: 1280 }, unitsPerCssPixel: 1, onScreenChange: () => () => {} },
      loadTexture: name => engine.assets.acquire(egret.createAssetRef(pictures, `files/${name}`)),
      async createAtlasLabel() {
        const display = new egret.Sprite();
        return { display, ready: Promise.resolve(), set() {}, dispose: () => display.dispose() };
      }
    }
  };
  // Every character is half as wide as it is high.
  const ui = createSkinUi(game, {
    ...{ locale: 'zh-CN', onError: error => errors.push(error.message) },
    measureText: (text, font) => ({ width: (text.length * Number.parseFloat(/([\d.]+)px/.exec(font)[1])) / 2 })
  });
  await ui.pictures.load(['one 40x30', 'two 40x30', 'three 60x50']);
  return { engine, layer, ui, errors };
}

const MODES = {
  ...{
    1: { mode: 'once', reverse: false },
    2: { mode: 'loop', reverse: false },
    22: { mode: 'pingPong', reverse: false }
  },
  ...{
    36: { mode: 'once', reverse: true },
    38: { mode: 'loop', reverse: true },
    54: { mode: 'pingPong', reverse: true }
  }
};
/** The clips of the measurements, as the game has them. */
const files = {};
for (const [name, anim] of Object.entries(measured.clips)) files[name] = await clipOf(anim, name);
/** Plays a scene, and gives what it has shown and told. */
async function perform({ acts, hears = {}, watch, steps = 30, players = [''], held }, clock) {
  const { engine, layer, ui, errors } = await open(),
    clips = new Clips(),
    stands = { anchor: [50, 50], x: 50, y: 50, width: 100, height: 100 },
    all = { left: 0, right: 0, top: 0, bottom: 0 },
    // What the edges of the window hold, and what does the same in that.
    [size, inHolder, inRoom] = held
      ? [{ width: 720, height: 1280 }, held === 'edges' ? all : { left: 30, top: 30, width: 720, height: 1280 }, all]
      : [{ width: 100, height: 100 }, stands, stands],
    holder = ui.box({ in: layer, ...size }),
    room = ui.box({ in: holder, ...inHolder }),
    parts = {
      ...{ '': room, a: ui.picture({ in: room, ...inRoom }) },
      ...{ 'a/b': ui.label({ in: room, ...stands, text: '' }), c: ui.picture({ in: room, ...stands }) }
    },
    plays = {},
    heard = {},
    log = [],
    shown = [];
  let now = 0;
  /** A number as Cocos has it, or a colour or a name. */
  function look(what) {
    const [name, property] = what.split('.'),
      part = parts[name];
    if (part.isDisposed) return null;
    return {
      x: () => part.x - part.parent.area.width / 2,
      y: () => part.parent.area.height / 2 - part.y,
      scaleX: () => part.scaleX,
      scaleY: () => part.scaleY,
      rotation: () => -part.rotation,
      visible: () => part.visible,
      opacity: () => part.alpha * 255,
      colour: () => part.color ?? part.look.tint ?? 0xffffff,
      picture: () => part.picture?.split(' ')[0] ?? '',
      text: () => part.text,
      width: () => part.area.width,
      height: () => part.area.height,
      anchorX: () => part.spot.anchor[0] / part.area.width,
      anchorY: () => 1 - part.spot.anchor[1] / part.area.height
    }[property]();
  }
  function tell(player, name, ...given) {
    heard[name] = (heard[name] ?? 0) + 1;
    log.push([now, player, name, look(watch[0]), ...given]);
    for (const [verb, ...rest] of hears[`${name} ${heard[name]}`] ?? hears[name] ?? []) verbs[verb](...rest);
  }
  const verbs = {
    play(name, { wrapMode, repeatCount, speed } = {}, player = players[0]) {
      const { clip } = files[name],
        partOf = path => parts[[player, path].filter(Boolean).join('/')];
      plays[player] = playClip(
        clips,
        clip,
        { ...Object.fromEntries(Object.keys(clip.tracks).map(path => [path, partOf(path)])), '': parts[player] },
        {
          ...{ ...MODES[wrapMode], speed, times: repeatCount },
          ...{ onMark: (...given) => tell(player, ...given), onEnd: () => tell(player, 'end') }
        }
      );
    },
    set: options => Object.assign(plays[''], options),
    time: seconds => (plays[''].time = seconds),
    stop: () => plays[''].stop(),
    pause: () => (plays[''].paused = true),
    resume: () => (plays[''].paused = false),
    off: name => (parts[name].visible = false),
    on: name => (parts[name].visible = true),
    offHolder: () => (holder.visible = false),
    onHolder: () => (holder.visible = true),
    size: (width, height) => holder.place({ width, height }),
    put: (name, x) => Object.assign(parts[name], { x: 50 + x, y: 50 }),
    destroy: name => parts[name].dispose()
  };
  const act = place => {
    for (const [at, where, verb, ...given] of acts) if (at === now && where === place) verbs[verb](...given);
  };
  for (const seconds of clock.slice(0, steps)) {
    now++;
    act('touch');
    act('update');
    clips.step(seconds);
    act('late');
    shown.push(watch.map(look));
  }
  await engine.dispose();
  assert.deepEqual(errors, []);
  return { log, shown };
}

/**
 * Where Cocos loses its way among the marks: a clip turns, or is sent back into what it has played. Here every mark is told
 * that a clip comes by. First what only we tell, then what only Cocos tells.
 */
const DIFFERENT = {
  even: {
    'played backwards there and back': [[], ['2 two']],
    'backwards from here on': [['7 two', '12 three'], []]
  },
  uneven: {
    pingPong: [['16 two', '20 two'], []],
    pingPongReverse: [['7 two', '16 two'], []],
    'one at 4, there and back': [['16 one', '20 one'], []],
    'many there and back': [['6 one', '6 two', '16 two', '16 three', '28 two'], []],
    'played there and back': [['16 two', '20 two'], []],
    'played there and back, reversed': [['7 two', '16 two'], []],
    'played there and back twice': [['16 two'], []],
    'played backwards there and back': [['19 two', '29 two'], ['2 two']],
    'backwards from here on': [['9 one', '9 three', '14 three'], ['7 two']]
  }
};
/** What was heard, without some of it. */
function without(log, left) {
  const over = [...log];
  for (const one of left) {
    const i = over.findLastIndex(([at, , name]) => `${at} ${name}` === one);
    assert.notEqual(i, -1, `${one} was not heard`);
    over.splice(i, 1);
  }
  return over;
}
const channels = color => [16, 8, 0].map(shift => (color >> shift) & 255);
/** Whether one is what the other is. Cocos counts in single precision, and rounds a colour that lies between two either way. */
function isLike(value, expected, what) {
  if (typeof expected === 'number') return Math.abs(value - expected) < 2e-3;
  if (!what.endsWith('.colour')) return value === expected;
  const parts = channels(Number.parseInt(expected.slice(1, 7), 16));
  return channels(value).every((one, i) => Math.abs(one - parts[i]) <= 1);
}

for (const clock of ['even', 'uneven'])
  test(`clips show and tell in every frame what they do in Cocos: ${clock} frames`, async () => {
    const scenes = Object.entries(measured.scenes).filter(([, scene]) => scene[clock]);
    assert.ok(scenes.length > 60);
    for (const [name, scene] of scenes) {
      const { log, shown } = await perform(scene, measured.clocks[clock]),
        cocos = scene[clock],
        [ours, theirs] = DIFFERENT[clock][name] ?? [[], []],
        heard = without(log, ours),
        expected = without(cocos.log, theirs),
        [first] = scene.watch;
      assert.equal(shown.length, cocos.shown.length);
      cocos.shown.forEach((values, i) =>
        values.forEach((value, k) => {
          const what = scene.watch[k];
          // On the first frame of a clip the edges have the last word in Cocos. What slides in is seen where it ends then.
          if (scene.held && i === 0 && /^\.[xy]$/.test(what)) return;
          assert.ok(
            isLike(shown[i][k], value, what),
            `${name}, frame ${i + 1}: ${what} is ${shown[i][k]}, not ${value}`
          );
        })
      );
      const named = list => list.map(([at, who, what, , ...given]) => [at, who, what, ...given]);
      assert.deepEqual(named(heard), named(expected), name);
      // Whoever hears of it finds everything where Cocos has it.
      heard.forEach(([at, , what, value], i) =>
        assert.ok(isLike(value, expected[i][3], first), `${name}: ${first} is ${value} when frame ${at} tells ${what}`)
      );
    }
  });

test('a clip is written as data that one can go on with', async () => {
  const { text, problems } = await clipOf(measured.clips.many, 'many steps');
  assert.equal(
    text,
    `// Made from assets/many steps.anim of the original.
// A key is \`[frame, value]\`, and how it goes on from there unless that is straight.
import type { ClipData } from '../../kit/clip.ts';

export const manySteps = {
  rate: 60,
  frames: 10,
  mode: 'loop',
  tracks: { a: { x: [[0, 0], [10, 100]], y: [[0, 0], [10, -50]] } },
  marks: [[1, 'one'], [2, 'two'], [2, 'three', 'again', 5], [3, 'one'], [7, 'two'], [9, 'three']]
} satisfies ClipData;
`
  );
  assert.deepEqual(problems, []);
  const { clip } = files.all;
  assert.deepEqual(clip.tracks.c, {
    visible: [
      [0, 0],
      [7, 0],
      [8, 1],
      [16, 0],
      [20, 0],
      [24, 1]
    ],
    rotation: [
      [0, 0],
      [24, -720]
    ],
    y: [
      [0, 0, 'hold'],
      [6, -10, 'hold'],
      [12, -20, 'quartOutIn'],
      [24, -30]
    ]
  });
  assert.deepEqual(clip.tracks['a/b'], {
    visible: [
      [0, false],
      [4, true],
      [15, false],
      [20, true]
    ],
    text: [
      [0, 'three'],
      [8, 'two'],
      [16, 'one']
    ],
    tint: [
      [0, '#ff0a00'],
      [20, '#fffa00']
    ],
    alpha: [
      [3, 1, 'hold'],
      [12, 0, 'hold'],
      [15, 0.70588]
    ]
  });
  assert.deepEqual(clip.tracks.a.picture, [
    [0, 'one 40x30'],
    [5, 'two 40x30'],
    [13, 'one 40x30'],
    [20, '']
  ]);
  // What stays as it is has one key.
  assert.deepEqual(files.outer.clip.tracks.a.scaleY, [[0, 1]]);
  assert.deepEqual([files.slow.clip.speed, files.once.clip.speed], [0.4, undefined]);
  assert.deepEqual(
    ['once', 'loop', 'pingPong', 'reverse', 'loopReverse', 'pingPongReverse'].map(name => {
      const { mode, reverse } = files[name].clip;
      return [mode, reverse];
    }),
    [
      [undefined, undefined],
      ['loop', undefined],
      ['pingPong', undefined],
      [undefined, true],
      ['loop', true],
      ['pingPong', true]
    ]
  );
});

const real = keys => ({
    ...{ __type__: 'cc.RealCurve', preExtrapolation: 1, postExtrapolation: 1, _times: keys.map(([at]) => at) },
    _values: keys.map(([, value]) => ({ value, interpolationMode: 0, easingMethod: 0 }))
  }),
  things = keys => ({
    __type__: 'cc.ObjectCurve',
    _times: keys.map(([at]) => at),
    _values: keys.map(([, one]) => one)
  });
/** An `.anim` file of one second. A track has the way to what it moves, its kind, and its curves. */
function animOf(tracks, more) {
  const list = [{ sample: 10, speed: 1, wrapMode: 1, _duration: 1, ...more }],
    add = one => ({ __id__: list.push(one) - 1 });
  list[0]._tracks = tracks.map(([way, kind, ...curves]) =>
    add({
      __type__: `cc.animation.${kind}`,
      _channels: curves.map(curve => add({ _curve: add(curve) })),
      _binding: { path: add({ _paths: way.map(step => (typeof step === 'string' ? step : add(step))) }) }
    })
  );
  return list;
}
test('what fades by its colour is told from what does so by its opacity', () => {
  const sprite = { component: 'cc.Sprite' },
    still = real([[0, 255]]),
    fade = real([
      [0, 255],
      [1, 0]
    ]),
    anim = animOf([
      [[{ path: 'a' }, { component: 'cc.UIOpacity' }, 'opacity'], 'RealTrack', fade],
      [[{ path: 'b' }, sprite, 'color'], 'ColorTrack', still, still, still, fade],
      // This one is seen as it is all along.
      [[{ path: 'c' }, sprite, 'color'], 'ColorTrack', still, still, still, still]
    ]),
    { tracks, shaded } = readClip(put('assets/fades.anim', JSON.stringify(anim)), assets);
  assert.deepEqual(tracks.a.alpha, [
    [0, 1],
    [10, 0]
  ]);
  assert.deepEqual([tracks.b.alpha, tracks.c.alpha], [tracks.a.alpha, undefined]);
  assert.deepEqual([...shaded], ['b']);
});

test('what a clip cannot do here is told, with its keys', async () => {
  const told = async (tracks, more) => inEnglish((await clipOf(animOf(tracks, more), 'told')).problems),
    a = { path: 'a' },
    sprite = { component: 'cc.Sprite' },
    still = real([[0, 0]]),
    moves = real([
      [0, 5],
      [0.5, 9]
    ]);
  assert.deepEqual(await told([[[{ component: 'cc.Widget' }, 'editorBottom'], 'RealTrack', moves]]), [
    'told.anim: the node itself moves `cc.Widget.editorBottom`, which no clip does here. Its keys: [[0,5],[5,9]].'
  ]);
  // What lies before or behind something does not show, and neither does a turn about another axis that is none.
  assert.deepEqual(
    await told([
      [[a, 'position'], 'VectorTrack', moves, still, moves, real([])],
      [[a, 'eulerAngles'], 'VectorTrack', still, moves, moves, real([])]
    ]),
    ['told.anim: `a` moves `eulerAngles.y`, which no clip does here. Its keys: [[0,5],[5,9]].']
  );
  assert.deepEqual(
    await told([
      [
        [a, sprite, 'color'],
        'ColorTrack',
        moves,
        still,
        real([
          [0, 1],
          [1, 2]
        ]),
        still
      ]
    ]),
    ['told.anim: `a` has a colour whose red, green and blue are not keyed together, and keeps the one it has.']
  );
  assert.deepEqual(await told([[[a, sprite, 'spriteFrame'], 'ObjectTrack', things([[0, { __uuid__: 'lost' }]])]]), [
    'told.anim: `a` shows a picture that is not in the project: lost.'
  ]);
  // Another way to go on than to stand still matters where there is time left.
  const goesOn = { ...moves, preExtrapolation: 0, postExtrapolation: 2 };
  assert.deepEqual(await told([[[a, 'position'], 'VectorTrack', goesOn, still, still, real([])]]), [
    'told.anim: `a` also moves `position.x` before its first key or behind its last one, and does not here.'
  ]);
  assert.deepEqual(
    await told([[[a, 'position'], 'VectorTrack', goesOn, still, still, real([])]], { _duration: 0.5 }),
    []
  );
  assert.deepEqual(await told([], { _curves: [{}], _exoticAnimation: {}, _embeddedPlayers: [{}] }), [
    'told.anim: it has keys of an older version. Open it in Cocos Creator 3.8 and save it.',
    'told.anim: it moves a model, which no clip does here.',
    'told.anim: it starts other clips or particles on its way, which no clip does here.'
  ]);
  assert.deepEqual(inEnglish(files.all.problems), [
    'all.anim: `a` has two tracks for its `alpha`, and the second is left out.'
  ]);
});

const at = (part, digits = 3) => [part.x, part.y].map(value => Number(value.toFixed(digits)));
test('places count from the point of what holds a part', async () => {
  const { engine, layer, ui } = await open(),
    clips = new Clips(),
    slide = {
      ...{ rate: 60, frames: 4 },
      tracks: {
        it: {
          x: [
            [0, -60],
            [4, 60]
          ],
          y: [[0, 10]],
          rotation: [[0, 90]]
        }
      }
    },
    box = ui.box({ in: layer, width: 200, height: 100 }),
    it = ui.picture({ in: box, picture: 'one 40x30', centerX: 0, centerY: 0 });
  // Neither of them has an `anchor`: they go by their middle.
  playClip(clips, slide, { '': box, it });
  clips.step(0);
  assert.deepEqual(
    [at(it), it.spot.anchor],
    [
      [40, 60],
      [20, 15]
    ]
  );
  box.place({ width: 300, height: 200 });
  assert.deepEqual(at(it), [90, 110]);
  // A picture of another size stands by the same point.
  it.picture = 'three 60x50';
  assert.deepEqual(
    [at(it), it.spot.anchor],
    [
      [90, 110],
      [30, 25]
    ]
  );
  clips.step(1 / 60);
  assert.deepEqual(at(it), [120, 110]);
  // What the game puts elsewhere stays there.
  it.x = 7;
  box.place({ width: 100 });
  assert.deepEqual(at(it), [7, 110]);

  const corner = ui.box({ in: layer, width: 200, height: 100, anchor: [0, 100], x: 5, y: 105 }),
    one = ui.picture({ in: corner, picture: 'one 40x30', anchor: [40, 0], x: 0, y: 0 }),
    sprite = layer.addChild(new egret.Sprite());
  playClip(clips, slide, { '': corner, it: one });
  playClip(clips, slide, { '': layer, it: sprite });
  clips.step(0);
  assert.deepEqual(
    [at(one), one.spot.anchor, at(sprite)],
    [
      [-60, 110],
      [40, 0],
      [-60, 10]
    ]
  );
  await engine.dispose();
});

test('a picture stands by its pivot while a clip moves it and shows others in it', async () => {
  const { engine, layer, ui, errors } = await open(),
    clips = new Clips(),
    box = ui.box({ in: layer, width: 200, height: 100 }),
    [it, turned, late] = ['one 40x30', 'one 40x30', 'late 80x20'].map(name =>
      picture(ui, { in: box, picture: name, pivot: [0, 1], x: 0, y: 0 })
    ),
    look = part => [at(part), part.pivot, part.spot.anchor];
  playClip(
    clips,
    {
      ...{ rate: 60, frames: 4 },
      tracks: {
        it: {
          x: [
            [0, -60],
            [4, 60]
          ],
          y: [[0, 10]],
          picture: [
            [0, 'one 40x30'],
            [2, 'three 60x50']
          ]
        },
        turned: {
          rotation: [[0, 90]],
          anchorX: [
            [0, 0],
            [4, 1]
          ]
        },
        late: { x: [[0, 5]] }
      }
    },
    { '': box, it, turned, late }
  );
  clips.step(0);
  assert.deepEqual(look(it), [
    [40, 60],
    [0, 1],
    [0, 30]
  ]);
  clips.step(2 / 60);
  assert.deepEqual(look(it), [
    [100, 60],
    [0, 1],
    [0, 50]
  ]);
  // Its point goes along, and it stays where that is.
  assert.deepEqual(look(turned), [
    [0, 0],
    [0.5, 1],
    [20, 30]
  ]);
  // This one had no size yet when the clip began.
  await ui.pictures.load(['late 80x20']);
  await Promise.resolve();
  assert.deepEqual(look(late), [
    [105, 0],
    [0, 1],
    [0, 20]
  ]);
  await engine.dispose();
  assert.deepEqual(errors, []);
});

test('a box moves while the picture in it changes', async () => {
  const { engine, layer, ui } = await open(),
    clips = new Clips(),
    box = ui.box({ in: layer, width: 200, height: 100, centerX: 0, centerY: 0 }),
    picture = ui.picture({ in: box, width: '100%', height: '100%', picture: 'one 40x30' }),
    walk = {
      ...{ rate: 60, frames: 4 },
      tracks: {
        '': {
          rotation: [[0, 30]],
          tint: [[0, '#336699']],
          picture: [
            [0, 'one 40x30'],
            [2, 'two 40x30']
          ]
        }
      }
    },
    play = playClip(clips, walk, { '': [box, picture] });
  clips.step(0);
  assert.deepEqual(
    [box.rotation, picture.rotation, picture.picture, picture.look.tint],
    [30, 0, 'one 40x30', 0x336699]
  );
  clips.step(2 / 60);
  assert.equal(picture.picture, 'two 40x30');
  // It is the box that plays, one clip at a time.
  playClip(clips, { rate: 60, frames: 1, tracks: { '': { rotation: [[0, 5]] } } }, { '': box });
  assert.equal(play.isPlaying, false);
  await engine.dispose();
});

test('a part that its box holds grows from its point all the same', async () => {
  const { engine, layer, ui, errors } = await open(),
    clips = new Clips(),
    grow = (from, more) => ({
      ...{ rate: 60, frames: 4 },
      tracks: {
        it: {
          scaleX: [
            [0, from],
            [4, 1]
          ],
          scaleY: [
            [0, from],
            [4, 1]
          ],
          ...more
        }
      }
    }),
    show = (it, clip, options) => {
      playClip(clips, clip, { '': it, it }, options);
      clips.step(0);
    },
    end = () => clips.step(4 / 60),
    screen = ui.box({ in: layer, width: 720, height: 1280 }),
    look = part => [at(part), part.area, part.scaleX],
    small = { width: 60, height: 40 };

  // What fills its box is as large as that when it comes back from nothing, though the box has had another size meanwhile.
  const all = ui.box({ in: screen, width: '100%', height: '100%' });
  show(all, grow(0), { reverse: true });
  end();
  screen.place({ width: 800, height: 1000 });
  show(all, grow(0));
  clips.step(1 / 60);
  assert.deepEqual(look(all), [[400, 500], { width: 800, height: 1000 }, 0.25]);

  // At each side it stays what it was: held by an edge, a share of the box, so far from its middle.
  const strip = ui.box({ in: screen, left: 10, right: 30, top: 100, height: 40 }),
    half = ui.box({ in: screen, centerX: 5, top: 0, width: '50%', height: 40 }),
    button = ui.box({ in: screen, anchor: [30, 20], right: 20, bottom: 10, ...small }),
    moved = ui.box({ in: screen, right: 20, bottom: 10, ...small });
  for (const it of [strip, half, button, moved]) show(it, grow(1));
  moved.place({ right: 0 });
  screen.place({ width: 720, height: 1280 });
  assert.deepEqual(look(strip), [[350, 120], { width: 680, height: 40 }, 1]);
  assert.deepEqual(look(half), [[365, 20], { width: 360, height: 40 }, 1]);
  assert.deepEqual(
    [look(button), look(moved)],
    [
      [[670, 1250], small, 1],
      [[690, 1250], small, 1]
    ]
  );

  // A picture that comes only after the clip has begun, or after it has ended, stands where it would have stood.
  const late = ui.picture({ in: screen, picture: 'late 80x20', centerX: 10, centerY: 0 }),
    later = ui.picture({ in: screen, picture: 'later 80x20', anchor: [80, 20], x: 100, y: 100 });
  playClip(
    clips,
    grow(0.5, {
      x: [
        [0, -50],
        [4, 50]
      ]
    }),
    { '': late, it: late }
  );
  playClip(clips, grow(0.5), { '': later, it: later });
  clips.step(0);
  end();
  await Promise.all([late.ready, later.ready]);
  assert.deepEqual(
    [look(late), late.spot.anchor],
    [
      [[410, 640], { width: 80, height: 20 }, 1],
      [40, 10]
    ]
  );
  assert.deepEqual(
    [look(later), later.spot.anchor],
    [
      [[100, 100], { width: 80, height: 20 }, 1],
      [80, 20]
    ]
  );

  // Nobody knows the point of one that stands by its corner.
  const lost = ui.box({ in: screen, x: 10, y: 10, ...small });
  assert.throws(() => show(lost, grow(1)), /^Error: A clip moves `it`, which stands by its corner\./);
  show(lost, { rate: 60, frames: 1, tracks: { '': { alpha: [[0, 0.5]] } } });
  assert.deepEqual([at(lost), lost.alpha, lost.spot.anchor], [[10, 10], 0.5, undefined]);
  await engine.dispose();
  assert.deepEqual(errors, []);
});

test('a clip can be held, hurried and stopped, and an error in what it tells ends nothing', async () => {
  const { engine, layer } = await open(),
    clips = new Clips(),
    [sprite, other] = [new egret.Sprite(), new egret.Sprite()].map(one => layer.addChild(one)),
    told = [],
    clip = {
      ...{
        rate: 10,
        frames: 10,
        tracks: {
          '': {
            x: [
              [0, 0],
              [10, 10]
            ]
          }
        }
      },
      marks: [
        [2, 'two', 7],
        [2, 'again']
      ]
    },
    play = playClip(
      clips,
      clip,
      { '': sprite },
      {
        onMark(name, ...given) {
          told.push(name, ...given);
          throw new Error(`no ${name}`);
        },
        onEnd() {
          told.push('end');
          throw new Error('no end');
        }
      }
    );
  assert.deepEqual([play.isPlaying, play.paused, play.speed, play.time], [true, false, 1, 0]);
  assert.equal(play.duration, clip.frames / clip.rate);
  clips.step(0.1);
  assert.deepEqual([sprite.x, play.time], [0, 0]);
  clips.step(0.2);
  assert.deepEqual([sprite.x, play.time, told.splice(0)], [2, 0.2, ['two', 7, 'again']]);
  play.paused = true;
  clips.step(1);
  play.paused = false;
  play.speed = 2;
  clips.step(0.1);
  assert.deepEqual([sprite.x, play.isPlaying], [4, true]);
  clips.step(10);
  play.paused = true;
  assert.deepEqual([sprite.x, play.isPlaying, play.paused, told], [10, false, false, ['end']]);
  assert.deepEqual(uncaught.splice(0), ['no two', 'no again', 'no end']);

  const plays = [sprite, other].map(thing => playClip(clips, clip, { '': thing }));
  clips.step(0.1);
  clips.stop(sprite);
  clips.step(0.1);
  assert.deepEqual([plays.map(({ isPlaying }) => isPlaying), sprite.x, other.x], [[false, true], 0, 1]);
  clips.stop();
  clips.step(0.1);
  assert.deepEqual([plays.map(({ isPlaying }) => isPlaying), sprite.x, other.x], [[false, false], 0, 1]);
  await engine.dispose();
});

test('a clip knows which parts it needs, and what they have to be', () => {
  for (const [name, text] of Object.entries(kit)) put(`typed/src/kit/${name}`, text);
  for (const [name, { text }] of Object.entries(files)) put(`typed/src/data/clips/${name}.ts`, text);
  put(
    'typed/src/show.ts',
    `import type { SkinBox, SkinLabel, SkinPicture } from '@egret/2d';
import { all } from './data/clips/all.ts';
import { many } from './data/clips/many.ts';
import { Clips, playClip, type ClipData, type ClipPlay } from './kit/clip.ts';
import { Frame } from './kit/frame.ts';

const clips = new Clips();
export const frame = new Frame([clips]);
type View = SkinBox & { readonly a: SkinPicture; readonly words: SkinLabel; readonly c: SkinBox };

export function show(view: View, told: (words: string) => void, close: () => void): ClipPlay {
  const parts = { '': view, a: view.a, 'a/b': view.words, c: view.c, missing: undefined };
  playClip(clips, all, { ...parts, c: undefined });
  // @ts-expect-error It moves c as well.
  playClip(clips, all, { '': view, a: view.a, 'a/b': view.words, missing: undefined });
  // @ts-expect-error A picture has no words.
  playClip(clips, all, { ...parts, 'a/b': view.a });
  // @ts-expect-error A box shows no picture.
  playClip(clips, all, { ...parts, a: view });
  playClip(clips, all, { ...parts, a: [view, view.a], c: [undefined, undefined] });
  // @ts-expect-error That one shows none either.
  playClip(clips, all, { ...parts, a: [view, view.c] });
  // @ts-expect-error Something has to play it.
  playClip(clips, many, { a: view.a });
  // @ts-expect-error And that is there.
  playClip(clips, many, { '': [undefined, view.a], a: view.a });
  const play = playClip(clips, many, { '': view, a: view.a }, {
    ...{ mode: 'pingPong', reverse: true, speed: 2, times: 4 },
    onMark: (name, what: string, count: number) => told(name + what + count),
    onEnd: close
  });
  play.paused = !play.isPlaying;
  play.time = play.speed;
  clips.stop(view);
  return play;
}
export const bounce = {
  rate: 60,
  frames: 1,
  tracks: { '': { x: [[0, 0, 'bounceOut'], [1, 1, [0.2, 0, 0.8, 1]], [2, 2, 'hold']] } }
} satisfies ClipData;
// @ts-expect-error There is no such curve.
export const curve = { rate: 60, frames: 1, tracks: { '': { x: [[0, 0, 'quadOutBack']] } } } satisfies ClipData;
// @ts-expect-error Nothing that a clip moves is called that.
export const left = { rate: 60, frames: 1, tracks: { '': { left: [[0, 0]] } } } satisfies ClipData;
`
  );
  put('typed/egret2d.d.ts', "export * from '@egret/engine';\nexport * from '@egret/engine/web/skin';\n");
  const compilerOptions = {
    ...{ target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler' },
    ...{ allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, types: [] },
    ...{ strict: true, noUncheckedIndexedAccess: true, noUnusedLocals: true, noUnusedParameters: true },
    ...{ erasableSyntaxOnly: true, verbatimModuleSyntax: true },
    paths: {
      ...Object.fromEntries(
        [...workspaceModules(root)].map(([name, file]) => [name, [file.replace(/\.js$/, '.d.ts')]])
      ),
      '@egret/2d': ['./egret2d.d.ts']
    }
  };
  put('typed/tsconfig.json', JSON.stringify({ compilerOptions, include: ['src/**/*'] }));
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(project, 'typed'), '--pretty', 'false'],
    { encoding: 'utf8' }
  );
  assert.equal(stdout + stderr, '');
});
