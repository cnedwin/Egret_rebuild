// SPDX-License-Identifier: Apache-2.0
// `egret-migrate rewrite` on a whole project of Cocos Creator 3.8, without a browser: a scene, a window and a row of it,
// written for these tests in the shapes of the editor, become a project of Egret 7. It is the game of the examples in
// `skill/rewrite-cocos.md`, so the code of that guide is put into the new project here, and a compiler looks at all of it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { planScreen } from '@egret/engine/web/screen';
import { PNG } from 'pngjs';
import {
  colour,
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
  short,
  size,
  vec2,
  vec3
} from '../fixtures/migrate-cocos/editor.mjs';
import { beginGame, compiles, complaintsOf, folder, knowsTheEngine } from '../fixtures/migrate-cocos/project.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

/* The game. */

const box = (width, height) =>
    part('cc.UITransform', { _contentSize: size(width, height), _anchorPoint: vec2(0.5, 0.5) }),
  /** A picture of one colour in the project. `texture` says how it is drawn. */
  painted = (name, width, height, colour, texture) => {
    const png = new PNG({ width, height });
    for (let i = 0; i < png.data.length; i += 4) png.data.set(colour, i);
    const file = `assets/ui/${name}.png`;
    return { ...picture(file, { raw: [width, height] }, texture), [file]: PNG.sync.write(png) };
  },
  frame = name => ref(`${idOf(`assets/ui/${name}.png`)}@f9941`, 'cc.SpriteFrame'),
  sprite = name =>
    part('cc.Sprite', {
      ...{ _srcBlendFactor: 2, _dstBlendFactor: 4, _color: colour(255, 255, 255), _spriteFrame: frame(name) },
      ...{ _type: 0, _fillType: 0, _sizeMode: 0, _isTrimmedMode: true, _useGrayscale: false }
    }),
  label = (text, fontSize, more = {}) =>
    part('cc.Label', {
      ...{ _color: colour(90, 70, 50), _string: text, _horizontalAlign: 1, _verticalAlign: 1, _fontSize: fontSize },
      ...{ _fontFamily: 'Arial', _lineHeight: fontSize + 8, _overflow: 0, _enableWrapText: true, _font: null },
      ...{ _isSystemFontUsed: true, _isItalic: false, _isBold: false, _isUnderline: false, ...more }
    }),
  inTheFont = { _isSystemFontUsed: false, _font: ref(idOf('assets/ui/title.ttf'), 'cc.TTFFont') },
  scripted = (file, fields = {}) => part(short(idOf(file), 5), fields),
  /** A button that calls a method of a script on another node. */
  button = (target, file, handler) =>
    part('cc.Button', {
      clickEvents: [
        {
          __type__: 'cc.ClickEvent',
          target,
          component: '',
          _componentId: short(idOf(file), 5),
          handler,
          customEventData: ''
        }
      ],
      ...{ _interactable: true, _transition: 3, _duration: 0.1, _zoomScale: 0.9, _target: null }
    });

const [HOME, PANEL, ROW, SFX] = ['HomeScene', 'QuestPanel', 'QuestRow', 'Sfx'].map(name => `assets/scripts/${name}.ts`);
const scripts = {
  [HOME]: `import { _decorator, AudioSource, Component, instantiate, Label, Node, Prefab, resources, tween, Vec3 } from 'cc';
import { Sfx } from './Sfx';
const { ccclass, property } = _decorator;

@ccclass('HomeScene')
export class HomeScene extends Component {
  @property(Label) lblDust: Label = null;
  @property(Label) lblHint: Label = null;
  shown = 0;

  start() {
    this.getComponent(AudioSource)?.play();
    tween(this.lblHint.node).by(1.2, { position: new Vec3(0, 4, 0) }).start();
  }
  update(dt: number) {
    this.shown += dt * 60;
    this.lblDust.string = String(Math.round(this.shown));
  }
  onQuests() {
    Sfx.tap();
    resources.load('prefab/QuestPanel', Prefab, (error, prefab) => this.node.addChild(instantiate(prefab)));
  }
}
`,
  [PANEL]: `import { _decorator, Component, instantiate, Node, Prefab } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('QuestPanel')
export class QuestPanel extends Component {
  @property(Prefab) pbRow: Prefab = null;
  @property(Node) content: Node = null;

  start() {
    for (let i = 0; i < 2; i++) this.content.addChild(instantiate(this.pbRow));
  }
  onClose() {
    this.node.destroy();
  }
}
`,
  [ROW]: `import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import { questState } from '../core/questRules';
const { ccclass, property } = _decorator;

@ccclass('QuestRow')
export class QuestRow extends Component {
  @property(SpriteFrame) sfDone: SpriteFrame = null;
  @property(SpriteFrame) sfReady: SpriteFrame = null;
  @property(Sprite) spState: Sprite = null;
  @property(Label) lblText: Label = null;

  onGet() {
    this.spState.spriteFrame = questState(1, 1, true) === 'done' ? this.sfDone : this.sfReady;
  }
}
`,
  [SFX]: `let context: AudioContext | null = null;
export const Sfx = {
  tap() {
    context ??= new AudioContext();
    const tone = context.createOscillator();
    tone.connect(context.destination);
    tone.start();
    tone.stop(context.currentTime + 0.1);
  }
};
`,
  'assets/core/questRules.ts': `export type QuestState = 'ready' | 'doing' | 'done';
export const questState = (need: number, count: number, taken = false): QuestState => (taken ? 'done' : count >= need ? 'ready' : 'doing');
`
};

function game() {
  const canvas = node('Canvas', { _lpos: vec3(360, 640) }),
    dust = node('lblDust', { _lpos: vec3(0, 560), parts: [box(80, 50), label('0', 32, inTheFont)] }),
    hint = node('lblHint', { _lpos: vec3(0, -200), parts: [box(120, 45), label('Tap', 28)] }),
    quests = node('btnQuests', {
      _lpos: vec3(0, -300),
      parts: [box(200, 80), sprite('btn_quests'), button(canvas, HOME, 'onQuests')]
    }),
    camera = node('Camera', {
      parts: [part('cc.Camera', { _projection: 0, _clearFlags: 7, _color: colour(17, 34, 51), _orthoHeight: 640 })]
    }),
    text = one => one._components.find(({ __type__ }) => __type__ === 'cc.Label');
  canvas._children = [camera, quests, hint, dust];
  canvas._components = [
    box(720, 1280),
    part('cc.Canvas', { _cameraComponent: camera._components[0], _alignCanvasWithScreen: true }),
    scripted(HOME, { lblDust: text(dust), lblHint: text(hint) })
  ];
  for (const one of canvas._components) one.node = canvas;

  const panel = node('QuestPanel', { parts: [box(600, 800), sprite('panel')] }),
    close = node('btnClose', {
      _lpos: vec3(260, 360),
      parts: [box(60, 60), sprite('btn_close'), button(panel, PANEL, 'onClose')]
    }),
    content = node('content', {
      parts: [
        box(500, 600),
        part('cc.Layout', {
          ...{ _resizeMode: 0, _layoutType: 2, _cellSize: size(40, 40), _startAxis: 0 },
          ...{ _paddingLeft: 0, _paddingRight: 0, _paddingTop: 0, _paddingBottom: 0, _spacingX: 0, _spacingY: 8 },
          ...{
            _verticalDirection: 1,
            _horizontalDirection: 0,
            _constraint: 0,
            _constraintNum: 2,
            _affectedByScale: false
          }
        })
      ]
    });
  panel._children = [close, content];
  panel._components.push(
    scripted(PANEL, { pbRow: ref(idOf('assets/resources/prefab/QuestRow.prefab'), 'cc.Prefab'), content })
  );
  panel._components.at(-1).node = panel;

  const row = node('QuestRow', { parts: [box(500, 90)] }),
    state = node('spState', { _lpos: vec3(-210, 0), parts: [box(40, 40), sprite('ic_ready')] }),
    words = node('lblText', { _lpos: vec3(-60, 0), parts: [box(200, 40), label('Quest', 24)] }),
    get = node('btnGet', {
      _lpos: vec3(180, 0),
      parts: [box(120, 48), sprite('btn_get'), button(row, ROW, 'onGet')]
    });
  row._children = [state, words, get];
  row._components.push(
    scripted(ROW, {
      sfDone: frame('ic_done'),
      sfReady: frame('ic_ready'),
      spState: state._components[1],
      lblText: text(words)
    })
  );
  row._components.at(-1).node = row;

  return {
    ...made('3.8.8', 'quest-game'),
    'settings/v2/packages/project.json': {
      general: { designResolution: { width: 720, height: 1280, fitWidth: true, fitHeight: false } }
    },
    ...fileOf('assets/scenes/home.scene', 'scene', sceneText([canvas])),
    ...fileOf('assets/resources/prefab/QuestPanel.prefab', 'prefab', prefabText(panel)),
    ...fileOf('assets/resources/prefab/QuestRow.prefab', 'prefab', prefabText(row)),
    ...Object.assign({}, ...Object.entries(scripts).map(([file, text]) => fileOf(file, 'typescript', text))),
    ...fileOf('assets/ui/title.ttf', 'ttf-font', 'letters'),
    ...painted('btn_quests', 200, 80, [220, 120, 40, 255]),
    ...painted('btn_close', 60, 60, [200, 40, 40, 255]),
    ...painted('btn_get', 120, 48, [40, 160, 60, 255]),
    ...painted('panel', 60, 80, [255, 247, 238, 255]),
    ...painted('ic_done', 40, 40, [126, 217, 167, 255]),
    ...painted('ic_ready', 40, 40, [255, 201, 77, 255])
  };
}

/** The project that is made of the game, with other files in some places. */
const begin = (options, others, names) => beginGame({ ...game(), ...others }, options, names);
let begun;
/** The same, made once for the tests that only look at it. */
const quest = () => (begun ??= begin());

test('a game of Cocos Creator comes over with its scenes, prefabs, pictures and rules', compiles, async () => {
  const { out, report, read, json } = await quest();
  assert.deepEqual([report.id, report.title, report.stage], ['quest-game', 'quest-game', [720, 1280, 'fixedWidth']]);
  assert.deepEqual([report.skins, report.slots, report.left], [3, 7, []]);
  // Rules that never touched the engine go on as they are, and each script that did has a file to be written.
  assert.deepEqual(report.modules, {
    kept: ['src/core/questRules.ts', 'src/scripts/Sfx.ts'],
    anew: ['src/scripts/HomeScene.ts', 'src/scripts/QuestPanel.ts', 'src/scripts/QuestRow.ts']
  });
  assert.equal(read('design/original/src/scripts/HomeScene.ts'), scripts[HOME]);
  assert.deepEqual(fs.readdirSync(path.join(out, 'src/skins')).sort(), [
    ...['QuestPanel.ts', 'QuestRow.ts', 'all.ts', 'scenes', 'theme.ts']
  ]);
  // The first scene has the group that is loaded before anything is seen, and a prefab with an address one of its own.
  const data = read('src/data/pictures.ts');
  assert.deepEqual(
    [...data.matchAll(/^ {2}(\w+): \{$/gm)].map(([, name]) => name),
    ['first', 'QuestPanel', 'QuestRow']
  );
  // Words are drawn once, so their font is there before them. Nothing but the first scene has any in it.
  assert.deepEqual(
    [...data.matchAll(/^ {4}faces: \[([^\]]*)\]/gm)].map(([, names]) => names.trim()),
    ["'title'", '', '']
  );
  assert.doesNotMatch(read('src/app/ui.ts'), /STAGE|keepDesign|moveWithScreen/);
  assert.match(
    read('src/scenes/loading.ts'),
    /Promise\.all\(\[load\(\[\], fonts\), loadFaces\(faces, name => wing\.asset\(name\)\), prepareEffects/
  );
  assert.match(data, /FIRST_PICTURES: readonly string\[\] = \[\s*'btn_quests'\s*\]/);
  assert.match(read('src/data/addresses.ts'), /= \{\}|QuestPanel/);
  // The frame goes on in the order of Cocos, and nothing of the kit for Egret 5 that this has no use for came along.
  assert.match(
    read('src/main.ts'),
    /^ {4}wing\.scenes\.step\(seconds, game\);\n {4}frame\.step\(secondsPassed\(seconds, game\.timeScale\)\);$/m
  );
  assert.deepEqual(fs.readdirSync(path.join(out, 'src/kit')).sort(), [
    ...['clip.ts', 'effects.ts', 'faces.ts', 'files.ts', 'frame.ts', 'frames.ts', 'label.ts', 'picture.ts'],
    ...['shading.ts', 'timer.ts', 'tone.ts', 'touch.ts', 'tween.ts']
  ]);
  // A script that is kept and makes its own sounds has to be changed, which is said to whoever begins with the writing.
  assert.match(read('src/scripts/Sfx.ts'), /new AudioContext\(\)/);
  assert.equal(report.problems.length, 1);
  assert.deepEqual(json('design/plan.json').change, report.problems);
  assert.match(report.problems[0], /`drawSound` in `src\/kit\/tone\.ts`.*: `src\/scripts\/Sfx\.ts`$/);
  assert.match(read('src/stage.ts'), /background: 0x112233/);
  const { version, engine } = json('design/plan.json');
  assert.deepEqual([version, engine], ['3.8.8', '7.7.0']);
  const project = json('wing.project.json');
  assert.deepEqual([project.engine, project.engineVersion], ['7.7.0', '7.7.0']);
  // What an Agent reads first names the original, the order of the work and the guide to it.
  const plan = read('design.md');
  assert.match(plan, /^# quest-game: from Cocos Creator 3\.8\.8 to Egret 7$/m);
  assert.match(plan, /`src\/scripts\/QuestRow\.ts`/);
  assert.match(
    plan,
    /The first scene is `home`, of `assets\/scenes\/home\.scene`: `NEXT` in `src\/scenes\/loading\.ts` has to name it\./
  );
});

test('an explicit older engine stays in the Cocos plan and the Wing project', compiles, async () => {
  const { json } = await begin({ engineVersion: '7.6.0' });
  const project = json('wing.project.json');
  assert.deepEqual(
    [json('design/plan.json').engine, project.engine, project.engineVersion],
    ['7.6.0', '7.6.0', '7.6.0']
  );
});

test(
  'a scene and a prefab of one name keep a group each, and code finds that of the scene by its name',
  compiles,
  async () => {
    const label = name => node(name, { parts: [box(100, 40), sprite('ic_done')] }),
      canvas = node('Canvas', { _lpos: vec3(360, 640), parts: [box(720, 1280), part('cc.Canvas', {})] });
    canvas._children = [label('shown')];
    const { report, read } = await begin(
      { notes: 'en' },
      {
        ...fileOf('assets/scenes/later/QuestPanel.scene', 'scene', sceneText([canvas])),
        ...fileOf('assets/resources/other/QuestRow.prefab', 'prefab', prefabText(label('QuestRow')))
      }
    );
    const groups = [...read('src/data/pictures.ts').matchAll(/^ {2}(\S+): \{\n {4}pictures: \[([^\]]*)\]/gm)].map(
      ([, name, pictures]) => [name, pictures.trim()]
    );
    assert.deepEqual(
      groups.filter(([name]) => /Quest/.test(name)),
      [
        ['QuestPanel', "'ic_done'"],
        // Two prefabs of one name have that of their folders with it.
        ["'other-QuestRow'", "'ic_done'"],
        ["'prefab-QuestPanel'", "'panel', 'btn_close', 'ic_ready', 'btn_get', 'ic_done'"],
        ["'prefab-QuestRow'", "'ic_ready', 'btn_get', 'ic_done'"]
      ]
    );
    assert.equal(report.problems.filter(one => /`loadGroup\('prefab-QuestPanel'\)`/.test(one)).length, 1);
  }
);

// Break caught: a tick in the editor played the music of a screen, and nobody was told that the new one has to.
test(
  'a sound that begins by itself is told to the class that has to play it, and to who reads the notes',
  compiles,
  async () => {
    const sounding = (name, more = {}) =>
        part('cc.AudioSource', {
          ...{
            _clip: ref(idOf(`assets/sound/${name}.mp3`), 'cc.AudioClip'),
            _loop: false,
            _playOnAwake: true,
            _volume: 1
          },
          ...more
        }),
      canvas = node('Canvas', {
        _lpos: vec3(360, 640),
        parts: [box(720, 1280), part('cc.Canvas', {}), sounding('bgm', { _loop: true, _volume: 0.5 })]
      });
    canvas._children = [
      node('fire', { _active: false, children: [node('spark', { parts: [sounding('crackle')] })] }),
      // Those of a prefab are told with it, or here where it has no script of its own, and that once.
      ...['bird', 'bird', 'cat', 'cat'].map((name, n) =>
        nested(idOf(`assets/resources/${name}.prefab`), `${name}${n}`)
      ),
      // One that a script plays is told where the script is.
      node('tap', { parts: [sounding('tap', { _playOnAwake: false })] }),
      // One that is turned off never plays by itself.
      node('mute', { parts: [sounding('tap', { _enabled: false })] }),
      // What a prefab has of another one is told with that which has a script to play it.
      nested(idOf('assets/resources/nest.prefab'), 'nest0')
    ];
    canvas._components.push(scripted(PANEL, {}));
    canvas._components.at(-1).node = canvas;
    const bird = node('bird', { parts: [box(40, 40), sounding('chirp')] }),
      cat = node('cat', { parts: [box(40, 40), sounding('meow')] });
    bird._components.push(scripted(ROW, {}));
    bird._components.at(-1).node = bird;
    const nest = node('nest', {
      parts: [box(40, 40)],
      children: [nested(idOf('assets/resources/cat.prefab'), 'kitten')]
    });
    nest._components.push(scripted(ROW, {}));
    nest._components.at(-1).node = nest;
    const { read, json } = await begin(
      { notes: 'en' },
      {
        ...fileOf('assets/scenes/garden.scene', 'scene', sceneText([canvas])),
        ...fileOf('assets/resources/bird.prefab', 'prefab', prefabText(bird)),
        ...fileOf('assets/resources/cat.prefab', 'prefab', prefabText(cat)),
        ...fileOf('assets/resources/nest.prefab', 'prefab', prefabText(nest)),
        ...Object.assign(
          {},
          ...['bgm', 'crackle', 'tap', 'chirp', 'meow'].map(name =>
            fileOf(`assets/sound/${name}.mp3`, 'audio-clip', name)
          )
        )
      }
    );
    assert.deepEqual(
      read('design.md')
        .split('## Sounds that begin by themselves, each time their node is shown, and stop when it hides\n\n')[1]
        .split('\n\n')[0]
        .split('\n'),
      [
        '- `chirp` with `src/skins/bird.ts` `bird`: once. Played by `QuestRow`.',
        '- `meow` with `src/skins/cat.ts` `cat`: once.',
        '- `meow` with `src/skins/nest.ts` `nest/cat`: once. Played by `QuestRow`.',
        '- `bgm` with `src/skins/scenes/garden.ts` `Canvas`: again and again, at a volume of 0.5. Played by `QuestPanel`.',
        '- `crackle` with `src/skins/scenes/garden.ts` `Canvas/fire/spark`: once, its node is hidden at first. Played by `QuestPanel`.',
        '- `meow` with `src/skins/scenes/garden.ts` `Canvas/cat`: once. Played by `QuestPanel`.'
      ]
    );
    const { units } = json('design/ledger.json');
    assert.deepEqual(
      Object.entries(units)
        .flatMap(([unit, { does }]) =>
          Object.values(does).map(one => [unit, one.told ?? one.what ?? JSON.stringify(one)])
        )
        .filter(([, told]) => /begins by itself/.test(told))
        .map(([unit, told]) => [unit, told.replace(/:\d+ /, ' ')]),
      [
        ['assets/scripts/QuestPanel.ts', 'bgm begins by itself, again and again · assets/scenes/garden.scene Canvas'],
        ['assets/scripts/QuestPanel.ts', 'crackle begins by itself · assets/scenes/garden.scene Canvas/fire/spark'],
        ['assets/scripts/QuestPanel.ts', 'meow begins by itself · assets/scenes/garden.scene Canvas/cat'],
        ['assets/scripts/QuestRow.ts', 'chirp begins by itself · assets/resources/bird.prefab bird'],
        ['assets/scripts/QuestRow.ts', 'meow begins by itself · assets/resources/nest.prefab nest/cat']
      ]
    );
    // A screen waits for the sounds of its group, and not for a piece of music.
    assert.deepEqual(
      [...read('src/data/pictures.ts').matchAll(/^ {2}(\w+): \{[\s\S]*?^ {4}sounds: \[([^\]]*)\]/gm)]
        .map(([, name, sounds]) => [name, (sounds.match(/\w+/g) ?? []).sort().join(' ')])
        .filter(([name]) => name === 'first'),
      [['first', 'chirp crackle meow tap']]
    );
    const quiet = await quest();
    assert.doesNotMatch(quiet.read('design.md'), /begin by themselves/);
  }
);

test('a game whose first scene cannot be read is begun with another one, and that is told', compiles, async () => {
  const { report, read } = await begin(
    { notes: 'en' },
    {
      ...fileOf('assets/scenes/home.scene', 'scene', '['),
      ...fileOf(
        'assets/scenes/later.scene',
        'scene',
        sceneText([node('Canvas', { parts: [box(720, 1280), part('cc.Canvas', {}), sprite('ic_done')] })])
      )
    }
  );
  assert.match(read('src/data/pictures.ts'), /^ {2}first: \{\s+pictures: \[\s+'ic_done'\s+\]/m);
  assert.equal(report.problems.filter(one => one.startsWith('assets/scenes/home.scene: ')).length, 1);
  assert.equal(
    report.problems.filter(one =>
      /`assets\/scenes\/home\.scene`, cannot be read\. `assets\/scenes\/later\.scene` stands in for it/.test(one)
    ).length,
    1
  );
});

// Break caught: what stands in no script and no scene was lost: who meets whom, how hard things are pulled down, which
// plugin goes ahead of the others, and which pictures are drawn dot by dot.
test('what only the settings of a game say comes over as well', compiles, async () => {
  const plugin = (name, text, more) => ({
      [`assets/libs/${name}.js`]: text,
      ...metaOf(`assets/libs/${name}.js`, 'javascript', { isPlugin: true, ...more })
    }),
    general = { designResolution: { width: 720, height: 1280, fitWidth: true, fitHeight: false } },
    settings = more => ({ 'settings/v2/packages/project.json': { general, ...more } }),
    /** A script that asks for bodies, and for data. */
    falls = fileOf(
      'assets/scripts/Falls.ts',
      'typescript',
      `import { Component, JsonAsset, resources, RigidBody2D } from 'cc';
export class Falls extends Component {
  start() {
    this.getComponent(RigidBody2D).gravityScale = 2;
    resources.load('levels', JsonAsset, () => {});
  }
}
`
    ),
    load = (out, name) => import(pathToFileURL(path.join(out, 'src/data', name)).href);
  const { out, read } = await begin(
    {},
    {
      ...settings({
        physics: {
          gravity: { x: 0, y: -20 },
          collisionGroups: [
            { index: 1, name: 'HERO' },
            { index: 2, name: 'COIN' },
            { index: 31, name: 'LAST' }
          ],
          // The hero would meet what has no group of its own, which wants none of it.
          collisionMatrix: { 0: 0b001, 1: 0b101, 2: 0b110 | (1 << 31), 31: 0b100 }
        },
        script: { sortingPlugin: ['zero', 'alpha'].map(name => idOf(`assets/libs/${name}.js`)) }
      }),
      ...falls,
      // The editor reads comments in its data, and what the engine does with it goes on.
      ...fileOf('assets/resources/levels.json', 'json', '{\n  // The first one.\n  levels: [{ moves: 20 }],\n}\n'),
      ...plugin('alpha', 'var alpha = zero + 1;\n'),
      ...plugin('zero', 'var zero = 1;\n'),
      ...plugin('native', 'var native = 1;\n', { loadPluginInWeb: false }),
      ...painted('ic_ready', 40, 40, [255, 201, 77, 255], { magfilter: 'nearest' })
    }
  );
  const { GRAVITY, GROUPS_2D } = await load(out, 'physics.ts');
  assert.deepEqual(GRAVITY, { x: 0, y: 640 });
  assert.deepEqual(GROUPS_2D, {
    DEFAULT: { layer: 1, mask: 1 },
    HERO: { layer: 2, mask: 4 },
    // The engine takes bits from 0 to 0xffffffff.
    COIN: { layer: 4, mask: 0x80000006 },
    LAST: { layer: 0x80000000, mask: 4 }
  });
  assert.match(read('design.md'), /`src\/data\/physics\.ts`/);
  assert.deepEqual((await load(out, 'pictures.ts')).HARD, ['ic_ready']);
  assert.match(read('src/app/ui.ts'), /^ {2}keepHard\(HARD\);$/m);
  assert.match(
    read('src/main.ts'),
    /^import '\.\/sdk\/zero\.js';\nimport '\.\/sdk\/alpha\.js';\nimport \{ wingPlay \}/m
  );
  assert.ok(!fs.existsSync(path.join(out, 'src/sdk/native.js')));
  assert.deepEqual((await load(out, 'levels.ts')).levels, { levels: [{ moves: 20 }] });
  if (!knowsTheEngine.skip) assert.equal(complaintsOf(out), '');

  // One that never opened that page of the settings has what the engine does by itself.
  const plain = await begin({}, falls);
  assert.deepEqual((await load(plain.out, 'physics.ts')).GRAVITY, { x: 0, y: 320 });
  // The game itself has no bodies, and no such file.
  const { out: none } = await quest();
  assert.ok(!fs.existsSync(path.join(none, 'src/data/physics.ts')));
});

test('what lies in a folder where Wing looks for no code gets a place where it is found', compiles, async () => {
  const script = (file, text) => fileOf(`assets/${file}`, 'typescript', text),
    { out, read } = await begin(
      {},
      {
        ...script('i18n/assets/words.ts', "export const words = { hi: 'Hi' };\n"),
        ...script('i18n/Private/more.ts', "export { words } from '../assets/words';\n"),
        ...script(
          'i18n/assets/Greeter.ts',
          `import { Component } from 'cc';
import { words } from '../Private/more';
export class Greeter extends Component {
  start() {
    console.log(words.hi);
  }
}
`
        ),
        ...fileOf('assets/backup/Old.prefab', 'prefab', prefabText(node('Old', { parts: [box(10, 10)] })))
      }
    ),
    { files } = JSON.parse(read('design/plan.json'));
  assert.match(read('src/i18n/Private_/more.ts'), /from '\.\.\/assets_\/words\.ts'/);
  assert.equal(files.find(one => one.source === 'assets/i18n/assets/Greeter.ts').place, 'src/i18n/assets_/Greeter.ts');
  assert.match(read('src/skins/backup_/Old.ts'), /export (?:const|function) old/i);
  const folders = fs.readdirSync(path.join(out, 'src'), { recursive: true, withFileTypes: true });
  assert.deepEqual(
    folders.filter(one => one.isDirectory() && /^(?:private|assets|backup)$/i.test(one.name)).map(one => one.name),
    []
  );
  if (!knowsTheEngine.skip) assert.equal(complaintsOf(out), '');
});

test(
  'what steps look for by its name keeps that name, and code is told of what no interface has',
  compiles,
  async () => {
    const { report, read } = await begin({ notes: 'en' }, {}, ['QuestRow', 'firework']);
    assert.match(read('src/skins/QuestRow.ts'), /^ {2}root\.name \|\|= 'QuestRow';$/m);
    assert.doesNotMatch(read('src/skins/QuestPanel.ts'), /root\.name/);
    const told = report.problems.filter(one => one.startsWith('Steps find these by their names'));
    assert.deepEqual(told.length, 1);
    assert.match(told[0], /no interface has them: `firework`\. .*`ui\.box\(\{ in: root, name: '…' \}\)`\.$/);
    // Who writes the code reads it there.
    assert.ok(read('design.md').includes('`firework`'));
  }
);

test('the notes are in Chinese for a game that is, and for who asks for them', compiles, async () => {
  const { read } = await begin({ notes: 'zh-CN' });
  assert.match(read('design.md'), /^# quest-game：从 Cocos Creator 3\.8\.8 到白鹭 7$/m);
});

test('a frame that took long goes on by all of its time, and by a single frame after more than a second', async t => {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const kit = name => fs.readFileSync(path.join(root, `tools/egret-migrate/rewrite/${name}`), 'utf8'),
    paceOf = async frameRate => {
      const place = folder({
        'package.json': '{ "type": "module" }',
        'node_modules/@egret/2d/package.json': '{ "type": "module", "exports": "./index.js" }',
        'node_modules/@egret/2d/index.js': 'export class Stage {}\nexport class DisplayObject {}\n',
        'src/stage.ts': `export const STAGE = ${JSON.stringify({ width: 720, frameRate })} as const;\n`,
        'src/app/frame.ts': kit('template-cocos/src/app/frame.ts'),
        ...Object.fromEntries(
          ['clip', 'frame', 'timer', 'tween'].map(one => [`src/kit/${one}.ts`, kit(`kit-cocos/${one}.ts`)])
        )
      });
      const { secondsPassed } = await import(pathToFileURL(path.join(place, 'src/app/frame.ts')).href);
      const step = (took, { still = 0, scale = 1 } = {}) => {
        now += still + took;
        return secondsPassed(Math.min(0.1, took / 1000) * scale, scale);
      };
      // What the game stood still for is not made up for: the original counts on while it is paused.
      assert.deepEqual([step(16, { still: 500 }), step(16)], [0.016, 0.016]);
      assert.deepEqual([step(16, { scale: 0.5 }), step(250, { scale: 0.5 })], [0.008, 0.125]);
      return [16, 250, 700, 1000, 1300, 16].map(took => step(took));
    };
  // The engine tells a game of a tenth of a second at most, however long it stood still.
  assert.deepEqual(await paceOf(undefined), [0.016, 0.25, 0.7, 1, 1 / 60, 0.016]);
  assert.deepEqual(await paceOf(30), [0.016, 0.25, 0.7, 1, 1 / 30, 0.016]);
});

const shape = (width, height) => ({ width, height }),
  phone = { screen: shape(390, 844), ratio: 3, isHeld: true },
  desk = { screen: shape(1728, 1117), ratio: 2, isHeld: false };
/** Opens a new game with some stage in a window, as far as its window goes, and tells what is to be seen of it there. */
async function openIn(t, { stage, window: first, screen, ratio, isHeld }) {
  const from = path.join(root, 'tools/egret-migrate/rewrite/template-cocos/src/app'),
    // What is settled once for a page is settled anew in files of its own.
    place = folder({
      'package.json': '{ "type": "module" }',
      'src/stage.ts': `export const STAGE = ${JSON.stringify(stage)} as const;\n`,
      ...Object.fromEntries(
        ['sharpness.ts', 'window.ts'].map(one => [`src/app/${one}`, fs.readFileSync(path.join(from, one), 'utf8')])
      )
    }),
    style = { position: 'fixed', width: '100%', height: '100%' },
    listeners = [];
  let window = first;
  const lengthOf = (text, whole) => (text === '100%' ? whole : Number.parseFloat(text)),
    around = () => shape(lengthOf(style.width, window.width), lengthOf(style.height, window.height)),
    lies = () => isHeld && stage.orientation && window.width > window.height !== (stage.orientation === 'landscape'),
    // The engine plans the stage of a game that lies on its side for the window turned.
    room = () => (lies() ? shape(around().height, around().width) : around()),
    plan = () => planScreen({ box: room(), design: stage, fit: stage.fit }),
    boxAt = stands => {
      const box = { stands, place: next => void (box.stands = next), own() {}, layOutAgain() {}, dispose() {} };
      return box;
    },
    game = {
      canvas: { parentElement: { style, getBoundingClientRect: around } },
      ui: { x: 0, y: 0 },
      get screen() {
        const { width, height, designRect } = plan();
        return { x: -designRect.x, y: -designRect.y, width, height };
      },
      browser: { onScreenChange() {} }
    },
    ui = { game, density: 1, box: ({ in: _, ...stands }) => boxAt(stands), screen: () => boxAt() },
    page = {
      ...{ innerWidth: first.width, innerHeight: first.height, devicePixelRatio: ratio, screen },
      ...{ matchMedia: () => ({ matches: isHeld }), addEventListener: (_, run) => listeners.push(run) }
    };
  t.after(() => Object.keys(page).forEach(name => delete globalThis[name]));
  Object.assign(globalThis, page);
  const { followWindow } = await import(pathToFileURL(path.join(place, 'src/app/window.ts')).href);
  followWindow(ui);
  return {
    ...{ game, style, box: ui.screen() },
    /** The pixels of the canvas, and those of the screen that it is shown on. */
    look() {
      const { width, height } = plan();
      return {
        // The engine leaves out a last pixel of which the stage covers 9/16 or less.
        canvas: [width, height].map(one => Math.max(1, Math.ceil(one * ui.density - 9 / 16))),
        shown: [room().width, room().height].map(one => Math.round(one * ratio))
      };
    },
    turn(next) {
      window = next;
      listeners.forEach(run => run());
    }
  };
}

test('the new game draws on the same pixels as the original, whatever window it is opened in', async t => {
  const tall = { ...shape(720, 1280), fit: 'fixedWidth' },
    wide = { ...shape(1280, 720), fit: 'fixedWidth' },
    round = values => values.map(one => (one + 0).toFixed(6).replace(/^-(?=0\.0+$)/, ''));
  // The canvas of Cocos has the pixels of its window, two for one of the page at most. Pixels that lie otherwise are mixed
  // once more on their way to the screen: words are blurred then, and stand up to two pixels beside those of the original.
  for (const [name, stage, place, later] of [
    ['a window on a desk', wide, { ...desk, window: shape(1560, 720), ratio: 1 }],
    ['the same on a fine screen', wide, { ...desk, window: shape(1000, 611) }],
    ['a window that is smaller than the design', wide, { ...desk, window: shape(720, 411), ratio: 1 }],
    ['a phone', tall, { ...phone, window: shape(390, 664) }],
    ['one that is turned after the start', tall, { ...phone, window: shape(844, 390) }, shape(390, 844)],
    ['a game that lies, in a phone that stands at first', wide, { ...phone, window: shape(390, 664) }, shape(844, 390)],
    ['all of the design is seen', { ...tall, fit: 'expand' }, { ...phone, window: shape(390, 664) }],
    ['the design fills the window', { ...wide, fit: 'fixedWide' }, { ...desk, window: shape(1500, 560) }],
    ['the height is given', { ...wide, fit: 'fixedHeight' }, { ...desk, window: shape(1500, 811) }],
    ['made to lie', { ...wide, orientation: 'landscape' }, { ...phone, window: shape(844, 390) }],
    [
      'the same in a phone that is kept upright',
      { ...wide, orientation: 'landscape' },
      { ...phone, window: shape(390, 844) }
    ],
    ['made to stand, in a phone that lies', { ...tall, orientation: 'portrait' }, { ...phone, window: shape(844, 390) }]
  ]) {
    const { look, turn, game, box, style } = await openIn(t, { stage, ...place });
    if (later) turn(later);
    const { width, height } = later ?? place.window,
      { orientation = 'any', fit } = stage,
      turned = /^(?:landscape 390|portrait 844)$/.test(`${orientation} ${width}`),
      seen = turned ? [height, width] : [width, height],
      [x, y] = [seen[0] / stage.width, seen[1] / stage.height],
      scale = { fixedWidth: x, fixedHeight: y, expand: Math.min(x, y), fixedWide: Math.max(x, y) }[fit],
      { canvas, shown } = look();
    assert.deepEqual(
      canvas.map(one => (one * place.ratio) / Math.min(2, place.ratio)),
      shown,
      name
    );
    // A few units lie beside the window, and what is seen of the stage goes to its very edges.
    for (const [i, one] of shown.entries())
      assert.ok(
        one >= Math.round(seen[i] * place.ratio) && one / place.ratio < seen[i] + 17 * scale,
        `${name}: ${one}`
      );
    const { screen, ui } = game;
    assert.deepEqual(round([screen.width, screen.height]), round(seen.map(one => one / scale)), name);
    assert.deepEqual(round([ui.x, ui.y]), round([-screen.x, -screen.y]), name);
    // What goes by the edges goes by those of the window, or of the design where Cocos has it so.
    const { width: broad, height: high } = /^(?:expand|fixedWide)$/.test(fit) ? stage : screen;
    assert.deepEqual([box.stands.width, box.stands.height], [broad, high], name);
    // On its side the stage begins at the right edge of the window, or at the lower one.
    const [left, top] = ['left', 'top'].map(one => Number.parseFloat(style[one])),
      [beyond, below] = [width - Number.parseFloat(style.width), height - Number.parseFloat(style.height)];
    assert.deepEqual(
      round([left, top]),
      round([turned && orientation === 'landscape' ? beyond : 0, turned && orientation === 'portrait' ? below : 0]),
      name
    );
  }
  // On a desk a game that is made to stand is shown whole in the middle of a window that lies. The engine does that.
  const { style } = await openIn(t, { stage: { ...tall, orientation: 'portrait' }, ...desk, window: shape(1500, 800) });
  assert.deepEqual([style.left, style.width, style.height], ['0', '100%', '100%']);
  // A canvas of more than 16.7 million pixels ends the game, also when a window is pulled narrow after the start.
  for (const [stage, window, later] of [
    [wide, shape(2560, 1305), shape(560, 1305)],
    [{ ...tall, fit: 'fixedHeight' }, shape(1000, 2000), shape(2560, 1097)]
  ]) {
    const { look, turn } = await openIn(t, { stage, ...desk, window });
    for (const one of [window, later]) {
      turn(one);
      const [width, height] = look().canvas;
      assert.ok(width * height <= 16777216, `${width} by ${height}`);
    }
  }
});

test('a compiler that knows the engine finds nothing wrong in the new project', knowsTheEngine, async () => {
  // A stage that fits both sides shows more than itself in most windows, and what goes by its edges stays at those.
  const both = { designResolution: { width: 720, height: 1280, fitWidth: true, fitHeight: true } },
    { out, report, read } = await begin({}, { 'settings/v2/packages/project.json': { general: both } });
  assert.deepEqual([report.stage, report.problems.length], [[720, 1280, 'expand'], 1]);
  assert.match(read('src/app/ui.ts'), /^ {2}followWindow\(made\);$/m);
  fs.writeFileSync(
    path.join(out, 'src/scripts/Sfx.ts'),
    `import { addSound, playSound } from '../app/sound.ts';
import { drawSound } from '../kit/tone.ts';
void addSound('tap', drawSound(0.1, to => {
  const tone = to.createOscillator();
  tone.connect(to.destination);
  tone.start();
  tone.stop(0.1);
}));
export const Sfx = { tap: () => playSound('tap') };
`
  );
  assert.equal(complaintsOf(out, { strict: true }), '');
});

test(
  'the code of the guide fits what the command makes of its game, for a strict compiler too',
  knowsTheEngine,
  async () => {
    const { out, read } = await begin(),
      guide = fs.readFileSync(path.join(root, 'tools/egret-migrate/skill/rewrite-cocos.md'), 'utf8'),
      blocks = [...guide.matchAll(/^```ts\n([^]*?)^```$/gm)].map(([, text]) => text),
      [loading] = blocks.filter(text => text.startsWith('part = 0;')),
      files = blocks.filter(text => /^\/\/ (?:src|tests)\/\S+\.ts\n/.test(text));
    assert.equal(files.length, 10);
    assert.equal(blocks.length, files.length + 1);
    for (const text of files) {
      const place = path.join(out, /^\/\/ (\S+)/.exec(text)[1]);
      fs.mkdirSync(path.dirname(place), { recursive: true });
      fs.writeFileSync(place, text);
    }
    const screen = read('src/scenes/loading.ts'),
      changed = screen
        .replace(/^ {6}let done = 0;\n[^]*?^ {6}\}\)\(\);$/m, loading.replace(/^(?=.)/gm, '      '))
        .replace("const NEXT = 'gallery';", "const NEXT = 'home';")
        .replace(/^import \{ prepareEffects/m, "import { loadGroup } from '../core/Res.ts';\n$&");
    assert.notEqual(changed, screen);
    assert.match(changed, /preparePictures\(game\)/);
    fs.writeFileSync(path.join(out, 'src/scenes/loading.ts'), changed);
    // What the loading screen of a game may get ready besides, in the words around that block.
    assert.match(guide, /`prepareMasks\(game\)` of `src\/kit\/mask\.ts`: keep it/);
    // And how a picture is shown that code writes to.
    const [, make, show] =
      /`(const map = await game\.browser\.createWritableTexture\(256, 256\))`, shown as the picture `([^`]+)`/.exec(
        guide
      );
    fs.writeFileSync(
      path.join(out, 'src/small-map.ts'),
      `import type { PlayGame, SkinBox, SkinUi } from '@egret/2d';
import { picture, type Art } from './kit/picture.ts';

export async function showMap(game: PlayGame, ui: SkinUi, box: SkinBox) {
  ${make};
  picture(ui, { in: box, picture: ${show} });
  map.value.write({ x: 0, y: 0, width: 1, height: 1 }, new Uint8Array(4));
}
`
    );
    assert.equal(complaintsOf(out, { strict: true, noUncheckedIndexedAccess: true }), '');
    const { status, stdout } = spawnSync(process.execPath, ['--test', 'tests/quests.test.ts', 'tests/data.test.ts'], {
      cwd: out,
      encoding: 'utf8',
      env: { ...process.env, NODE_TEST_CONTEXT: undefined }
    });
    assert.equal(status, 0, stdout);
  }
);

test('the stage has the colour of a camera that is on', compiles, async () => {
  const camera = (name, [r, g, b], more, props) =>
      node(name, {
        ...more,
        parts: [part('cc.Camera', { _clearFlags: 7, _color: { __type__: 'cc.Color', r, g, b, a: 255 }, ...props })]
      }),
    home = more => ({
      ...fileOf(
        'assets/scenes/home.scene',
        'scene',
        sceneText([
          ...more,
          camera('on', [0, 0, 255]),
          node('Canvas', { parts: [box(720, 1280), part('cc.Canvas', {}), sprite('ic_done')] })
        ])
      )
    });
  for (const off of [
    camera('off', [255, 0, 0], {}, { _enabled: false }),
    camera('off', [255, 0, 0], { _active: false })
  ]) {
    const { read } = await begin({}, home([off]));
    assert.match(read('src/stage.ts'), /background: 0x0000ff|background: 255\b/);
  }
});

test('a scene that is called `first` has a group of its own, and what loads it is told', compiles, async () => {
  const canvas = node('Canvas', { parts: [box(720, 1280), part('cc.Canvas', {}), sprite('ic_done')] }),
    { report, read } = await begin(
      { notes: 'en' },
      {
        ...fileOf('assets/scenes/first.scene', 'scene', sceneText([canvas])),
        'settings/v2/packages/builder.json': { common: { startScene: idOf('assets/scenes/home.scene') } }
      }
    );
  assert.match(read('src/data/pictures.ts'), /^ {2}'scenes-first': \{\s+pictures: \[\s*'ic_done'\s*\]/m);
  assert.equal(
    report.problems.filter(one =>
      /^`first` is the group of what the game opens with, .*`goTo\('first'\)` does not do that by itself\.$/.test(one)
    ).length,
    1
  );
});
