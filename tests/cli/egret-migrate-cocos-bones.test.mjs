// SPDX-License-Identifier: Apache-2.0
// Characters with bones of DragonBones in a game from Cocos Creator 3.8: what `egret-migrate rewrite` makes of them, run on a
// genuine engine. tests/fixtures/migrate-cocos/bones.json has the skeletons, what Cocos told of each clip in a browser, and
// where a node that hung on a bone stood in some of the frames. That the two looked alike was measured there as well: no test
// here draws a pixel.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as egret from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createSkinUi } from '@egret/engine/web/skin';
import { PNG } from 'pngjs';
import {
  colour,
  fileOf,
  idOf,
  made,
  node,
  part,
  picture,
  ref,
  sceneText,
  short,
  size,
  vec2,
  vec3
} from '../fixtures/migrate-cocos/editor.mjs';
import { beginGame, compiles, complaintsOf, knowsTheEngine } from '../fixtures/migrate-cocos/project.mjs';
import { host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  { skeletons, plays } = JSON.parse(
    fs.readFileSync(path.join(root, 'tests/fixtures/migrate-cocos/bones.json'), 'utf8')
  );

/* The game. */

/** A picture in the project, all white. */
const white = (file, width, height) => {
    const png = new PNG({ width, height });
    png.data.fill(255);
    return { ...picture(file, { raw: [width, height] }), [file]: PNG.sync.write(png) };
  },
  /** A skeleton with its atlas. `at` is where they lie, without what each file ends in. */
  skeleton = (at, { ske, tex }) => ({
    ...fileOf(`${at}_ske.json`, 'dragonbones', JSON.stringify(ske)),
    ...fileOf(
      `${at}_tex.json`,
      'dragonbones-atlas',
      JSON.stringify({ ...tex, imagePath: `${path.posix.basename(at)}_tex.png` })
    ),
    ...white(`${at}_tex.png`, tex.width, tex.height)
  }),
  /** What shows a character. The editor keeps an older name of `playTimes` beside it. */
  figure = (at, armature, clip, more) =>
    part('dragonBones.ArmatureDisplay', {
      ...{ _srcBlendFactor: 2, _dstBlendFactor: 4, _color: colour(255, 255, 255), premultipliedAlpha: false },
      _dragonAsset: ref(idOf(`${at}_ske.json`), 'dragonBones.DragonBonesAsset'),
      _dragonAtlasAsset: ref(idOf(`${at}_tex.json`), 'dragonBones.DragonBonesAtlasAsset'),
      ...{ _armatureName: armature, _animationName: clip, _timeScale: 1, playTimes: -1, _playTimes: -1, _sockets: [] },
      ...more
    }),
  hangs = (path, target) => ({ __type__: 'dragonBones.ArmatureDisplay.DragonBoneSocket', path, target }),
  box = (width, height, across = 0.5, up = 0.5) =>
    part('cc.UITransform', { _contentSize: size(width, height), _anchorPoint: vec2(across, up) }),
  star = () => [
    box(20, 20),
    part('cc.Sprite', {
      ...{ _srcBlendFactor: 2, _dstBlendFactor: 4, _color: colour(255, 255, 255), _type: 0, _sizeMode: 1 },
      _spriteFrame: ref(`${idOf('assets/star.png')}@f9941`, 'cc.SpriteFrame')
    })
  ];

function game() {
  const [HERO, NESTED] = ['assets/art/hero', 'assets/art/nested'],
    lamp = node('lamp', { _lpos: vec3(33, 44), parts: star() }),
    shade = node('shade', { _lpos: vec3(0, 10), parts: star() }),
    hero = node('hero', {
      _lpos: vec3(-100, 50),
      parts: [
        box(200, 300, 0.5, 0),
        figure(HERO, 'colours', 'go', {
          ...{ playTimes: 3, _timeScale: 2, _color: colour(128, 192, 255) },
          _sockets: [hangs('root/arm', lamp)]
        })
      ],
      children: [shade, lamp]
    }),
    flag = node('flag', { parts: star() }),
    tail = node('tail', { parts: star() }),
    deep = node('deep', { parts: star() }),
    guest = node('guest', {
      _lpos: vec3(100, 50),
      parts: [
        box(100, 100),
        figure(NESTED, 'outer', 'wave', {
          _sockets: [hangs('root/hand', flag), hangs('root/nothing', tail), hangs('root', deep)]
        })
      ],
      children: [flag, tail, node('group', { children: [deep] })]
    }),
    canvas = node('Canvas', {
      _lpos: vec3(360, 640),
      children: [
        node('Camera', { parts: [part('cc.Camera', { _projection: 0, _clearFlags: 7, _color: colour(0, 0, 0) })] }),
        ...[hero, guest],
        node('twin', { parts: [box(80, 80), figure(NESTED, 'inner', 'spin')] }),
        node('still', { parts: [box(80, 80), figure(HERO, 'colours', 'run', { premultipliedAlpha: true })] }),
        node('lost', { parts: [box(80, 80), figure(HERO, 'colours', 'go', { _dragonAtlasAsset: null })] })
      ],
      parts: [box(720, 1280), part('cc.Canvas', { _alignCanvasWithScreen: true })]
    }),
    script = 'assets/Yard.ts';
  canvas._components.push(
    part(short(idOf(script), 5), { hero: hero._components[1], boss: ref(idOf('assets/art/hero_ske.json')) })
  );
  canvas._components.at(-1).node = canvas;
  return {
    ...made('3.8.8', 'yard'),
    ...fileOf('assets/main.scene', 'scene', sceneText([canvas])),
    ...fileOf(
      script,
      'typescript',
      `import { _decorator, Component, dragonBones, resources } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('Yard')
export class Yard extends Component {
  @property(dragonBones.ArmatureDisplay) hero: dragonBones.ArmatureDisplay = null;
  @property(dragonBones.DragonBonesAsset) boss: dragonBones.DragonBonesAsset = null;

  start() {
    this.hero.addEventListener(dragonBones.EventObject.COMPLETE, () => this.hero.playAnimation('once', 1), this);
    this.hero.on(dragonBones.EventObject.FRAME_EVENT, this.onMark, this);
    resources.load('boss/boss_ske', dragonBones.DragonBonesAsset, () => {});
  }
  onMark(event: dragonBones.EventObject) {
    const slot: dragonBones.Slot = this.hero.armature().getSlot('plain'),
      bone = this.hero._armature.getBone('arm');
    slot.displayIndex = event.name === 'half' ? -1 : 0;
    bone.offset.rotation = 0.5;
    bone.invalidUpdate();
    this.hero.armature().animation.fadeIn('go', 0.2);
    this.hero.timeScale = 2;
  }
}
`
    ),
    ...skeleton(HERO, skeletons.colours),
    ...skeleton(NESTED, skeletons.nested),
    ...skeleton('assets/resources/boss/boss', {
      ...skeletons.colours,
      ske: { ...skeletons.colours.ske, armature: [{ ...skeletons.colours.ske.armature[0], name: 'boss' }] }
    }),
    ...white('assets/star.png', 20, 20)
  };
}
let begun;
const yard = () => (begun ??= beginGame(game()));

/** These stand in the text as they are. */
function has(text, ...pieces) {
  for (const piece of pieces) assert.ok(text.includes(piece), `${piece}\nis not in\n${text}`);
}

/* The tests. */

test('characters come over with their skeletons and stand where the nodes stood', compiles, async () => {
  const { report, read, json } = await yard();
  assert.deepEqual(
    report.actors.map(({ id, clips }) => [id, clips]),
    [
      ['actor-colours', ['go', 'once']],
      ['actor-inner', ['spin']],
      ['actor-outer', ['wave', 'held/spin']],
      // Nothing but code shows this one, which asks for it by its address.
      ['actor-boss', ['go', 'once']]
    ]
  );
  assert.deepEqual(
    report.problems.map(one => one.replace('assets/main.scene: ', '')),
    [
      'It goes with the bone `nothing` of `Canvas/guest` in the original, and code has to put it there: `Canvas/guest/tail`',
      'It goes with the bone `root` of `Canvas/guest` in the original, and code has to put it there: `Canvas/guest/group/deep`',
      'Its skeleton has no clip `run`, so it stands still: `Canvas/still`',
      'Its pictures are marked as multiplied by their alpha already. Here they are drawn as any other, so look at their edges: `Canvas/still`',
      'An animation of DragonBones has to be made anew, and an empty box holds its place: `Canvas/lost`'
    ]
  );
  assert.match(read('src/data/addresses.ts'), /ADDRESSES: .* = \{ 'boss\/boss_ske': 'actor-boss' \};/);
  has(
    read('src/data/actors.ts'),
    "  colours: {\n    slot: 'actor-colours',\n    clips: { go: 0, once: 1 },\n    shows: { tinted: ['leaf', 'spark'] },\n    marks: { go: ['half'] }\n  },\n"
  );
  has(read('design.md'), '| Characters with bones | 4 | `src/data/actors.ts`, `src/kit/armature.ts` |');
  has(read('src/data/pictures.ts'), "    actors: [\n      'actor-colours', 'actor-outer', 'actor-inner'\n    ],\n");
  has(
    read('src/scenes/loading.ts'),
    '{ pictures, fonts, actors, sounds } = GROUPS.first;',
    'loadRigs(game, wing, actors)'
  );
  has(
    read('src/skins/main.ts'),
    // The number that the editor shows is that of `playTimes`, whatever stands beside it.
    `  const hero = armature(ui, cast, {
    in: heroSpot, anchor: [100, 300], x: -100, y: -50, width: 200, height: 300, rig: rigOf('actor-colours'),
    clip: 'go', times: 3, speed: 2, tint: 0x80c0ff, origin: [0.5, 1]
  });
  picture(ui, { in: hero, centerX: 0, centerY: 140, picture: 'star' });
  picture(ui, { in: hero.socket('arm'), centerX: 0, centerY: 0, picture: 'star' });
`,
    `    in: root, centerX: 100, centerY: -50, width: 100, height: 100, rig: rigOf('actor-outer'), clip: 'wave'
  });
  picture(ui, { in: guest.socket('hand'), centerX: 0, centerY: 0, picture: 'star' });
  picture(ui, { in: guest, centerX: 0, centerY: 0, picture: 'star' });
`,
    "    in: root, centerX: 0, centerY: 0, width: 80, height: 80, rig: rigOf('actor-colours')\n  });",
    '  const lost = ui.box({ in: root, centerX: 0, centerY: 0, width: 80, height: 80 });',
    // A script may move any of them.
    '  return { hero, guest, twin, still, lost };'
  );
  const slotsOf = id => {
    const { file } = json('wing.game.json').slots.find(one => one.id === id);
    return json(file).slots.map(({ name, blend = '', color = '' }) => [name, blend, color]);
  };
  // Cocos multiplies with the colours of a skeleton and adds none, and rubs nothing out.
  assert.deepEqual(slotsOf('actor-colours'), [
    ...[
      ['ground', '', ''],
      ['plain', '', ''],
      ['add', 'additive', ''],
      ['multiply', 'multiply', '']
    ],
    ...[
      ['screen', 'screen', ''],
      ['erase', '', ''],
      ['tinted', '', '22c951cc'],
      ['lit', '', '']
    ]
  ]);
  // What stands in a slot is drawn in the way of that one and as clear as it, but not in its colour.
  assert.deepEqual(slotsOf('actor-outer').slice(-2), [
    ['held/a', '', '51ffff99'],
    ['held/b', '', 'ffffff99']
  ]);
  assert.deepEqual(slotsOf('actor-inner'), [
    ['a', '', '51ffffff'],
    ['b', 'additive', '']
  ]);
});

test('what is wrong with one skeleton or atlas keeps no other character back', compiles, async () => {
  const PAIR = 'assets/art/pair',
    { ske, tex } = skeletons.colours,
    [first] = ske.armature,
    /** The same character under another `name`, whose pictures begin with `mark`. */
    like = (name, mark) => ({
      ...{ ...first, name },
      skin: first.skin.map(skin => ({
        ...skin,
        slot: skin.slot.map(slot => ({
          ...slot,
          display: slot.display.map(({ path: own, ...one }) => ({ ...one, path: mark + (own ?? one.name) }))
        }))
      }))
    }),
    // Both characters of one file have an atlas of their own, which the nodes name. Nobody has the pictures of the third.
    two = {
      ...tex,
      ...{ imagePath: 'pair_tex_1.png', SubTexture: tex.SubTexture.map(one => ({ ...one, name: `b-${one.name}` })) }
    },
    canvas = node('Canvas', {
      _lpos: vec3(360, 640),
      children: [
        node('Camera', { parts: [part('cc.Camera', { _projection: 0, _clearFlags: 7, _color: colour(0, 0, 0) })] }),
        node('hero', { parts: [box(80, 80), figure(PAIR, 'colours', 'go')] }),
        node('boss', {
          parts: [
            box(80, 80),
            figure(PAIR, 'boss', 'go', {
              _dragonAtlasAsset: ref(idOf(`${PAIR}_tex_1.json`), 'dragonBones.DragonBonesAtlasAsset')
            })
          ]
        }),
        // This picture is called as the first character is in the new project.
        node('badge', {
          parts: [
            box(20, 20),
            part('cc.Sprite', {
              ...{ _srcBlendFactor: 2, _dstBlendFactor: 4, _color: colour(255, 255, 255), _type: 0, _sizeMode: 1 },
              _spriteFrame: ref(`${idOf('assets/art/actor-colours.png')}@f9941`, 'cc.SpriteFrame')
            })
          ]
        })
      ],
      parts: [box(720, 1280), part('cc.Canvas', { _alignCanvasWithScreen: true })]
    }),
    { report, read, json } = await beginGame({
      ...made('3.8.8', 'pair'),
      ...fileOf('assets/main.scene', 'scene', sceneText([canvas])),
      ...skeleton(PAIR, { ske: { ...ske, armature: [first, like('boss', 'b-'), like('old', 'gone-')] }, tex }),
      ...fileOf(`${PAIR}_tex_1.json`, 'dragonbones-atlas', JSON.stringify(two)),
      ...white(`${PAIR}_tex_1.png`, tex.width, tex.height),
      ...white('assets/art/actor-colours.png', 20, 20),
      // Nobody uses these two any more.
      ...fileOf('assets/old/torn_tex.json', 'dragonbones-atlas', '{ "name": "torn", <<<<<<< HEAD'),
      ...fileOf('assets/old/bare_tex.json', 'dragonbones-atlas', '{ "name": "bare" }')
    });
  assert.deepEqual(
    report.actors.map(one => one.id),
    ['actor-colours', 'actor-boss']
  );
  const [bare, torn, old, ...more] = report.problems;
  assert.deepEqual(more, []);
  assert.equal(bare, 'assets/old/bare_tex.json is no atlas that can be read: it has no `SubTexture`.');
  assert.match(torn, /^assets\/old\/torn_tex\.json is no atlas that can be read: /);
  assert.match(old, /^assets\/art\/pair_ske\.json#old did not come over, and no scene shows it: The atlas /);
  // Characters are named first. A picture that is called like one of them gets a name of its own.
  const ids = json('wing.game.json').slots.map(one => one.id);
  assert.equal(new Set(ids).size, ids.length);
  has(
    read('src/skins/main.ts'),
    ...["rig: rigOf('actor-colours')", "rig: rigOf('actor-boss')", "picture: 'actor-colours-2'"]
  );
});

// Break caught: a scene shows one character that lacks its pictures, and all others of that file stayed behind with it. And
// where two names differ in nothing but the case of their letters, the second file took the place of the first.
test('each character of a file comes over by itself, and has a name that no other file has', compiles, async () => {
  const { ske, tex } = skeletons.colours,
    [first] = ske.armature,
    PAIR = 'assets/art/pair',
    called = (name, mark = '') => ({
      ...first,
      name,
      skin: first.skin.map(skin => ({
        ...skin,
        slot: skin.slot.map(slot => ({
          ...slot,
          display: slot.display.map(({ path: own, ...one }) => ({ ...one, path: mark + (own ?? one.name) }))
        }))
      }))
    }),
    begin = (...armatures) => {
      const canvas = node('Canvas', {
        _lpos: vec3(360, 640),
        children: [
          node('Camera', { parts: [part('cc.Camera', { _projection: 0, _clearFlags: 7, _color: colour(0, 0, 0) })] }),
          ...armatures.map(({ name }) => node(`the${name}`, { parts: [box(80, 80), figure(PAIR, name, 'go')] }))
        ],
        parts: [box(720, 1280), part('cc.Canvas', { _alignCanvasWithScreen: true })]
      });
      return beginGame({
        ...made('3.8.8', 'pair'),
        ...fileOf('assets/main.scene', 'scene', sceneText([canvas])),
        ...skeleton(PAIR, { ske: { ...ske, armature: armatures }, tex })
      });
    },
    two = await begin(called('Hero'), called('hero')),
    slots = two.json('wing.game.json').slots.filter(one => one.kind === 'spine2d'),
    rigs = slots.map(one => JSON.parse(two.read(one.file))._wingBonesMeta.dragonBones.source);
  assert.deepEqual(two.report.problems, []);
  assert.deepEqual(
    [slots.map(one => one.id), rigs],
    [
      ['actor-Hero', 'actor-hero-2'],
      ['pair/Hero', 'pair/hero']
    ]
  );
  has(two.read('src/skins/main.ts'), "rig: rigOf('actor-Hero')", "rig: rigOf('actor-hero-2')");
  const some = await begin(called('good'), called('bad', 'gone-')),
    [lost, ...more] = some.report.problems;
  assert.deepEqual(
    some.report.actors.map(one => one.id),
    ['actor-good']
  );
  assert.match(lost, /^assets\/art\/pair_ske\.json#bad did not come over: The atlas /);
  assert.match(more.join('\n'), /thebad/);
});

/* Several skeletons in one file, and atlases that lack their pictures. */

const PAIR = 'assets/art/pair',
  /** The same character under another `name`, whose pictures begin with `mark`. */
  called = (name, mark = '') => {
    const [first] = skeletons.colours.ske.armature;
    return {
      ...{ ...first, name },
      skin: first.skin.map(skin => ({
        ...skin,
        slot: skin.slot.map(slot => ({
          ...slot,
          display: slot.display.map(({ path: own, ...one }) => ({ ...one, path: mark + (own ?? one.name) }))
        }))
      }))
    };
  },
  /** One file with some characters. */
  fileWith = (at, ...armature) => {
    const { ske, tex } = skeletons.colours;
    return skeleton(at, { ske: { ...ske, armature }, tex });
  },
  /** A second atlas for the same file, whose pictures begin with `mark`, and what a node says that shows a character with it. */
  second = mark => {
    const { tex } = skeletons.colours,
      SubTexture = tex.SubTexture.map(one => ({ ...one, name: mark + one.name })),
      atlas = { ...tex, imagePath: 'pair_tex_1.png', SubTexture };
    return {
      ...fileOf(`${PAIR}_tex_1.json`, 'dragonbones-atlas', JSON.stringify(atlas)),
      ...white(`${PAIR}_tex_1.png`, tex.width, tex.height)
    };
  },
  bySecond = { _dragonAtlasAsset: ref(idOf(`${PAIR}_tex_1.json`), 'dragonBones.DragonBonesAtlasAsset') };
/** A game that shows some characters, each of which is a name, what else its node says, and the file that it is in. */
async function pairGame(figures, files) {
  const canvas = node('Canvas', {
      _lpos: vec3(360, 640),
      children: figures.map(([name, more, at = PAIR], i) =>
        node(`the${i}`, { parts: [box(80, 80), figure(at, name, 'go', more)] })
      ),
      parts: [box(720, 1280), part('cc.Canvas', { _alignCanvasWithScreen: true })]
    }),
    { report, read } = await beginGame({
      ...made('3.8.8', 'pair'),
      ...fileOf('assets/main.scene', 'scene', sceneText([canvas])),
      ...files
    });
  return { ids: (report.actors ?? []).map(one => one.id), problems: report.problems, read };
}

// Breaks caught: the pictures that a file lacks were told of a character that nobody shows. And a second atlas came along for
// nothing but a copy of such a one.
test(
  'a file of which nothing that is shown can come over stays behind, and says what that lacks',
  compiles,
  async () => {
    const lack = /^assets\/art\/pair_ske\.json: The atlas .* armature bad\./,
      none = await pairGame([['bad']], fileWith(PAIR, called('old', 'away-'), called('bad', 'gone-')));
    assert.deepEqual(none.ids, []);
    assert.match(none.problems[0], lack);
    const one = await pairGame([['good'], ['bad', bySecond]], {
      ...fileWith(PAIR, called('good'), called('bad', 'gone-'), called('spare')),
      ...second('')
    });
    assert.deepEqual(one.ids, ['actor-good', 'actor-spare']);
    assert.match(one.problems[0], lack);
  }
);

// Break caught: the character had come over with the atlas of another node, so nothing said why this one shows none.
test('what a second atlas lacks of a character that is there with the first one is told', compiles, async () => {
  const { ids, problems } = await pairGame([['hero'], ['hero', bySecond], ['boss', bySecond]], {
    ...fileWith(PAIR, called('hero'), called('boss', 'b-')),
    ...second('b-')
  });
  assert.deepEqual(ids, ['actor-hero', 'actor-boss']);
  assert.match(
    problems[0],
    /^assets\/art\/pair_ske\.json#hero \(assets\/art\/pair_tex_1\.json\) did not come over: The atlas .* armature hero\./
  );
});

// Break caught: it had the other character of its file for a skeleton, which code would have shown in its place.
test('the box of a character that stays behind says which skeleton that had', compiles, async () => {
  const { ids, read } = await pairGame([['good'], ['bad']], fileWith(PAIR, called('good'), called('bad', 'gone-')));
  assert.deepEqual(ids, ['actor-good']);
  has(read('src/skins/main.ts'), "rig: rigOf('actor-good')", "dragonAsset: 'pair_ske'");
});

// Break caught: a character that is called as another one is in the new game took the place of that.
test('each character has a place of its own in the list of all', compiles, async () => {
  const OTHER = 'assets/art/other/pair',
    { problems, read } = await pairGame([['Hero'], ['hero'], ['hero-2'], ['hero', {}, OTHER]], {
      ...fileWith(PAIR, called('Hero'), called('hero'), called('hero-2')),
      ...fileWith(OTHER, called('hero'))
    });
  assert.deepEqual(problems, []);
  assert.deepEqual(
    Array.from(read('src/data/actors.ts').matchAll(/^ {2}(\S+): \{\n {4}slot: '(.+)'/gm), ([, key, id]) => [key, id]),
    [
      ['Hero', 'actor-Hero'],
      ["'hero-2'", 'actor-hero-2'],
      ["'hero-2-2'", 'actor-hero-2-2'],
      ["'pair-hero'", 'actor-pair-hero']
    ]
  );
});

test('what a script does with bones and slots is told, so that nobody forgets it', compiles, async () => {
  const { json } = await yard(),
    { does } = json('design/ledger.json').units['assets/Yard.ts'];
  assert.deepEqual(
    Object.entries(does).map(([id, { what }]) => [id, what]),
    [
      ['5 numbers', 'boss = "hero_ske" · filled in at assets/main.scene:26 Canvas'],
      ['10 bones', "this.hero.playAnimation('once', 1)"],
      ['11 bones', 'this.hero FRAME_EVENT → this.onMark'],
      ['17 bones', "slot.displayIndex = event.name === 'half' ? -1 : 0"],
      ['18 bones', 'bone.offset.rotation = 0.5'],
      ['20 bones', "this.hero.armature().animation.fadeIn('go', 0.2)"],
      ['21 bones', 'this.hero.timeScale = 2']
    ]
  );
});

test('a strict compiler has nothing to say about a game with characters', knowsTheEngine, async () => {
  const { out } = await yard();
  assert.equal(complaintsOf(out, { strict: true, noUncheckedIndexedAccess: true }), '');
});

let opened = 0;
/**
 * The new project on an engine without a screen: its characters, and an interface to put them in. `between` has its turn in
 * a frame where the timers have theirs.
 */
async function open(t, between = []) {
  const { out, json } = await yard(),
    entry = path.join(out, 'node_modules/@egret/2d');
  if (!fs.existsSync(entry)) {
    fs.mkdirSync(entry, { recursive: true });
    fs.writeFileSync(path.join(entry, 'package.json'), '{ "type": "module", "exports": "./index.mjs" }');
    const names = ['@egret/engine', '@egret/engine/bitmapfont', '@egret/engine/shader2d'];
    fs.writeFileSync(
      path.join(entry, 'index.mjs'),
      names.map(name => `export * from ${JSON.stringify(import.meta.resolve(name))};\n`).join('')
    );
  }
  opened++;
  // What a project has loaded belongs to its engine, so each engine has a project of its own.
  const load = name => import(`${pathToFileURL(path.join(out, 'src', name)).href}?${opened}`),
    engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    layer = engine.stage.addChild(scope.use(new egret.Sprite())),
    type = egret.createAssetType('sheets', egret.isTexture),
    window = { x: 0, y: 0, width: 720, height: 1280 };
  t.after(() => engine.dispose());
  engine.assets.register(type, {
    load: async () =>
      egret.createTexture(egret.createImageData2D({ width: 4, height: 4, pixels: new Uint8Array(64).fill(255) })),
    dispose: texture => texture.dispose()
  });
  const game = {
      ...{ engine, scope, ui: layer, fontFamily: 'Arial', canvas: window, screen: window, safe: window },
      browser: {
        ...{ pointer: createPointerInput({ engine, scope, width: 720, height: 1280 }), stage: engine.stage },
        ...{ frame: window, unitsPerCssPixel: 1, onScreenChange: () => () => {} },
        loadTexture: name => engine.assets.acquire(egret.createAssetRef(type, name))
      }
    },
    inline = (type, text) => `data:${type},${encodeURIComponent(text)}`,
    /** The skeletons are read from addresses that carry them. */
    asset = slot => {
      const { file } = json('wing.game.json').slots.find(one => one.id === slot),
        skeleton = json(file),
        atlas = path.posix.join(path.posix.dirname(file), path.posix.basename(skeleton._wingBonesMeta.atlasUrl));
      skeleton._wingBonesMeta.atlasUrl = inline('text/plain', fs.readFileSync(path.join(out, atlas), 'utf8'));
      return inline('application/json', JSON.stringify(skeleton));
    },
    [{ armature, Armatures }, { Frame }, { loadRigs, rigOf }] = await Promise.all(
      ['kit/armature.ts', 'kit/frame.ts', 'app/actors.ts'].map(load)
    );
  await loadRigs(game, { asset }, ['actor-colours', 'actor-inner', 'actor-outer']);
  const cast = new Armatures(),
    frame = new Frame(between),
    ui = createSkinUi(game, { onError: error => assert.fail(error.message) });
  frame.add(cast);
  return {
    ...{ cast, frame, layer, ui },
    show: (id, options) =>
      armature(ui, cast, { ...{ in: layer, x: 0, y: 0, width: 0, height: 0 }, rig: rigOf(`actor-${id}`), ...options })
  };
}

for (const [name, measured] of Object.entries(plays))
  test(`a clip goes on and is told of as in Cocos: ${name}`, compiles, async t => {
    const { armature, clip, speed, times, socket, looks, events = {}, told, hung } = measured,
      { frame, show } = await open(t),
      figure = show(armature, { clip, ...(times && { times }), ...(speed && { speed }) }),
      hook = socket && figure.socket(socket.split('/').at(-1)),
      heard = [];
    figure.actor.onEnd(clip => heard.push(['complete', '', clip]));
    figure.actor.onLoop(clip => heard.push(['loopComplete', '', clip]));
    figure.actor.onEvent(({ name, clip }) => heard.push(['frameEvent', name, clip]));
    for (let i = 0; i <= looks.at(-1); i++) {
      const { play, times, slot, display, hide, bone, offset } = events[i] ?? {};
      if (play) figure.actor.play(play, { times });
      if (slot) figure.actor.show(slot, display < 0 ? null : display);
      if (hide !== undefined) figure.visible = !hide;
      // What code adds to a bone counts upwards in Cocos, against the clock and in radians.
      if (bone) {
        const { y = 0, rotation = 0, ...rest } = offset;
        figure.actor.nudge(bone, { ...rest, y: -y, rotation: (-rotation * 180) / Math.PI });
      }
      frame.step(1 / 60);
      const wanted = hook && looks.includes(i) && hung[looks.indexOf(i)];
      if (!wanted) continue;
      // Cocos counts upwards.
      const { x, y, rotation, scaleX, scaleY } = hook,
        [along, down] = [Math.cos, Math.sin].map(of => of((rotation * Math.PI) / 180)),
        found = [scaleX * along, -scaleX * down, scaleY * down, scaleY * along, x, -y];
      assert.ok(
        found.every((one, at) => Math.abs(one - wanted[at]) < (at < 4 ? 0.01 : 0.2)),
        `frame ${i}: ${found} is not ${wanted}`
      );
    }
    assert.deepEqual(heard, told);
  });

test('characters move after every update and before the timers, and rest while they are hidden', compiles, async t => {
  const seen = [],
    { cast, frame, layer, show } = await open(t, [{ step: () => seen.push(['timer', turn()]) }]),
    around = layer.addChild(new egret.Sprite()),
    hero = show('colours', { in: around, clip: 'go' }),
    hand = hero.socket('arm'),
    turn = () => hero.actor.bone('arm').rotation;
  // The later an object comes in its turn, the later it moves: no turn is as late as that of the characters.
  frame.add({
    order: 1000,
    update: () => seen.push(['update', turn()]),
    lateUpdate: () => seen.push(['late', turn()])
  });
  const start = turn();
  frame.step(0.1);
  const [[, before], [, timer], [, late]] = seen;
  assert.deepEqual([seen.map(([when]) => when), before], [['update', 'timer', 'late'], start]);
  assert.ok(Math.abs(timer - start) > 1);
  assert.deepEqual([late, hand.rotation.toFixed(3)], [timer, timer.toFixed(3)]);

  const passes = seconds => {
    const from = hero.actor.time;
    frame.step(seconds);
    return Number((hero.actor.time - from).toFixed(6));
  };
  assert.equal(passes(0.1), 0.1);
  around.visible = false;
  assert.equal(passes(0.1), 0);
  around.visible = true;
  assert.equal(passes(0.05), 0.05);
  cast.speed = 2;
  assert.equal(passes(0.1), 0.2);
  cast.paused = true;
  assert.equal(passes(0.1), 0);
});

test('a character stands on its own point in a box, which holds what hangs on its bones', compiles, async t => {
  const { cast, frame, show, ui } = await open(t),
    hero = show('colours', { width: 200, height: 300, origin: [0.5, 1], tint: 0x80c0ff }),
    { actor } = hero;
  assert.deepEqual([actor.x, actor.y, actor.clip], [100, 300, null]);
  // What lies at the back is white, so it is drawn in the colour of the node. A mesh has that as light.
  const [mesh] = (function meshesOf(node) {
    return node instanceof egret.Mesh2D
      ? [node]
      : Array.from({ length: node.numChildren ?? 0 }, (_, i) => node.getChildAt(i)).flatMap(meshesOf);
  })(actor);
  assert.deepEqual(
    mesh.geometry.lightColors.slice(0, 4).map(light => Math.round(255 * (light ** (1 / 2.4) * 1.055 - 0.055))),
    [0x80, 0xc0, 0xff, 0xff]
  );
  hero.place({ width: 100, height: 50 });
  frame.step(1 / 60);
  assert.deepEqual([actor.x, actor.y], [50, 50]);

  const hand = hero.socket('arm'),
    { x, y } = actor.bone('arm');
  assert.equal(hero.socket('arm'), hand);
  assert.deepEqual([hand.parent, hand.x, hand.y], [hero, 50 + x, 50 + y]);
  // What hangs there is seen before the character, and one that was taken away with it is made anew.
  const sword = ui.box({ in: hand, centerX: 0, centerY: 0, width: 10, height: 4 });
  assert.ok(hero.getChildIndex(hand) > hero.getChildIndex(actor));
  assert.deepEqual([sword.x, sword.y], [-5, -2]);
  hand.dispose();
  frame.step(1 / 60);
  assert.notEqual(hero.socket('arm'), hand);

  assert.equal(cast.actors.size, 1);
  hero.dispose();
  frame.step(1 / 60);
  assert.deepEqual([cast.actors.size, actor.isDisposed], [0, true]);
});
