// SPDX-License-Identifier: Apache-2.0
// What `egret-migrate` tells of a whole project of Cocos Creator 3.8: that it is one, what each script does, what its
// scenes and prefabs tie to it, and what keeps the original from running. The project was written for these tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { outlineOf, readCocos3 } from '../../tools/egret-migrate/origins/cocos3/read.mjs';
import { noProject, ORIGINS, originIn } from '../../tools/egret-migrate/origins/index.mjs';
import { studyProject } from '../../tools/egret-migrate/rewrite/study.mjs';
import {
  build,
  fileOf,
  idOf,
  made,
  metaOf,
  node,
  part,
  picture,
  prefabText,
  ref,
  sceneText,
  short,
  size,
  vec3
} from '../fixtures/migrate-cocos/editor.mjs';

const typescript = process.env.EGRET_MIGRATE_TYPESCRIPT,
  compiles = { skip: !typescript && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' };

const folders = [];
after(() => folders.forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));
/** Writes files into a folder of their own, which goes away with the tests. */
function folder(files) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-read-'));
  folders.push(dir);
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

const MAIN = `import { _decorator, AudioClip, AudioSource, Component, director, instantiate, Label, Node, Prefab, resources, tween, Vec3 } from 'cc';
import { Rules } from './Rules';
import { Row } from './Row';
const { ccclass, property } = _decorator;

/** The first screen. */
@ccclass('Main')
export class Main extends Component {
  @property(Prefab) row: Prefab = null;
  @property coins = 5; @property step: { node: string; method: string; seconds: number } = null;
  @property(Label) day: Label = null;

  start() {
    this.schedule(this.tick, 1);
    this.node.on(Node.EventType.TOUCH_START, this.onTouch, this);
  }
  update(dt: number) {
    this.day.string = 'Day ' + Rules.dayOf(dt);
  }
  tick() {
    this.coins += Rules.income(this.coins);
  }
  onTouch() {
    tween(this.node).to(0.3, { scale: new Vec3(1.2, 1.2, 1) }).start();
  }
  onPlay(_: unknown, mode: string) {
    const row = instantiate(this.row);
    this.node.addChild(row);
    row.getComponent(Row).show(mode);
    resources.load('sounds/tap', AudioClip, (error, clip) => this.getComponent(AudioSource).playOneShot(clip, 0.5));
    director.loadScene('fight');
  }
}
`,
  ROW = `import { _decorator, Component, Label, resources, Sprite, SpriteFrame } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('Row')
export class Row extends Component {
  @property(Label) label: Label = null;
  show(mode: string) {
    this.label.string = mode;
    resources.load(\`rows/\${mode}/spriteFrame\`, SpriteFrame, (error, frame) => (this.getComponent(Sprite).spriteFrame = frame));
  }
}
`,
  RULES = `/** What a day brings. */
export class Rules {
  static dayOf(seconds: number) {
    return Math.floor(seconds / 60) + 1;
  }
  static income(coins: number) {
    return coins < 100 ? 2 : 3;
  }
}
`;

/** The class by which scenes and prefabs know a script. */
const script = name => short(idOf(`assets/scripts/${name}.ts`), 5);
/** A bundle as the editor builds it, with the one script that no part of the engine is in. */
const BUNDLE = `System.register("chunks:///_virtual/Rules.ts", ['cc'], function (exports) {
  var cclegacy;
  return {
    setters: [function (module) {
      cclegacy = module.cclegacy;
    }],
    execute: function () {
      cclegacy._RF.push({}, "${script('Rules')}", "Rules", undefined);
      /** What a day brings. */
      var Rules = exports('Rules', /*#__PURE__*/function () {
        function Rules() {}
        Rules.dayOf = function dayOf(seconds) {
          return Math.floor(seconds / 60) + 1;
        };
        Rules.income = function income(coins) {
          return coins < 100 ? 2 : 3;
        };
        return Rules;
      }());
      cclegacy._RF.pop();
    }
  };
});
`;

/** The project, with a build for the web unless `more` says otherwise. */
function project(more = build('build/web-mobile', { launch: { launchScene: 'db://assets/main.scene' } })) {
  const text = (string, more) => part('cc.Label', { _string: string, _fontSize: 40, _lineHeight: 44, ...more }),
    day = node('Day', { parts: [part('cc.UITransform', { _contentSize: size(200, 50) }), text('Day 1')] }),
    main = part(script('Main'), {
      row: ref(idOf('assets/prefabs/Row.prefab'), 'cc.Prefab'),
      coins: 12,
      day: day._components[1],
      // A class of the game may have the words that the editor has for what an event calls.
      step: { __type__: 'Step', node: 'Door', method: 'open', seconds: 2 }
    }),
    click = {
      __type__: 'cc.ClickEvent',
      component: '',
      _componentId: script('Main'),
      handler: 'onPlay',
      customEventData: 'go'
    },
    play = node('Play', {
      parts: [
        part('cc.UITransform', { _contentSize: size(120, 60) }),
        part('cc.Sprite', { _spriteFrame: ref(`${idOf('assets/pictures/play.png')}@f9941`, 'cc.SpriteFrame') }),
        part('cc.Button', { clickEvents: [click] })
      ],
      _lpos: vec3(0, -100)
    }),
    canvas = node('Canvas', {
      parts: [part('cc.UITransform', { _contentSize: size(720, 1280) }), main],
      children: [day, play]
    }),
    label = text('row');
  click.target = canvas;
  const row = node('Row', {
    parts: [part('cc.UITransform', { _contentSize: size(300, 80) }), label, part(script('Row'), { label })]
  });
  return folder({
    ...made('3.8.8'),
    'settings/v2/packages/project.json': {
      general: { designResolution: { width: 720, height: 1280, fitWidth: false, fitHeight: true } }
    },
    ...fileOf('assets/main.scene', 'scene', sceneText([canvas])),
    ...fileOf('assets/prefabs/Row.prefab', 'prefab', prefabText(row)),
    ...fileOf('assets/scripts/Main.ts', 'typescript', MAIN),
    ...fileOf('assets/scripts/Row.ts', 'typescript', ROW),
    ...fileOf('assets/scripts/Rules.ts', 'typescript', RULES),
    ...{
      'assets/libs/pay.js': 'window.pay = () => 1;',
      ...metaOf('assets/libs/pay.js', 'javascript', { isPlugin: true })
    },
    ...picture('assets/pictures/play.png'),
    ...metaOf('assets/resources', 'directory', { isBundle: true }),
    ...fileOf('assets/resources/sounds/tap.mp3', 'audio-clip', 'mp3'),
    ...picture('assets/resources/rows/go.png'),
    ...more
  });
}

/** What a study begins with, in a folder of its own. */
const read = async (source, more = {}) => {
  const out = path.join(folder({}), 'study');
  return { out, ...(await readCocos3({ source, typescript, ...more }, out)) };
};

test('each script says what a player notices of it, with what the editor has tied to it', compiles, async () => {
  const { units, outside, problems } = await read(project()),
    told = Object.fromEntries(units.map(one => [one.class, one])),
    does = name => told[name].does.map(({ id, what }) => [id, what]);
  assert.deepEqual([outside, problems], [[], []]);
  assert.deepEqual(does('Main'), [
    [
      '8 numbers',
      'row = "Row", coins = 12, step = {"node":"Door","method":"open","seconds":2} · filled in at assets/main.scene:26 Canvas'
    ],
    ['10 numbers', 'coins = 5'],
    ['14 timer', 'this.schedule(this.tick, 1)'],
    ['15 touch', 'this.node TOUCH_START → this.onTouch'],
    ['17 frame', 'update()'],
    ['24 motion', 'tween(this.node).to(0.3, { scale: new Vec3(1.2, 1.2, 1) }).start()'],
    // Nothing in the script speaks of the button. It stands in the scene.
    ['26 press', 'Play clickEvents → onPlay("go") · assets/main.scene:177 Canvas/Play'],
    // It is the one place that says which sound is played.
    ['30 sound', 'sounds/tap'],
    ['30 sound 2', 'this.getComponent(AudioSource).playOneShot(clip, 0.5)'],
    ['31 scene', "director.loadScene('fight')"]
  ]);
  assert.deepEqual(
    told.Main.inner.map(one => one.kind),
    ['lifecycle', 'spawn', 'loading']
  );
  assert.deepEqual(does('Rules'), [
    ['3 rule', 'dayOf(seconds)'],
    ['6 rule', 'income(coins)']
  ]);
  assert.deepEqual(
    units.map(({ file, kind, skins }) => [file, kind, skins]),
    [
      ['assets/scripts/Rules.ts', 'code', []],
      ['assets/scripts/Row.ts', 'view', ['assets/prefabs/Row.prefab']],
      ['assets/scripts/Main.ts', 'view', ['assets/main.scene']]
    ]
  );
});

test('a button whose method is gone does nothing, and both languages say so', compiles, async () => {
  const folder = project(),
    what = 'Play clickEvents → onPlay("go") · assets/main.scene:177 Canvas/Play';
  fs.writeFileSync(path.join(folder, 'assets/scripts/Main.ts'), MAIN.replace('onPlay(_', 'onStart(_'));
  const { problems } = await read(folder);
  assert.deepEqual(problems, [
    [
      `${what}: Main.onPlay is not in assets/scripts/Main.ts, so nothing comes of it in the original unless something adds that while the game runs.`,
      `${what}：assets/scripts/Main.ts 里没有 Main.onPlay，所以在原作里不起作用，除非游戏运行时另外加上。`
    ]
  ]);
});

// Break caught: an agent that looked for ways was told of buttons by the line of a prefab that it had not.
test('the nodes of scenes and prefabs are told by the names that steps find them by', compiles, async () => {
  const { interfaces } = await read(project());
  assert.equal(
    outlineOf(interfaces),
    `assets/main.scene
  Canvas · Main
    Day · "Day 1"
    Play · press calls Main.onPlay

assets/prefabs/Row.prefab
  Row · Row · "row"
`
  );
  const at = (name, more = {}) => ({ ...{ name, active: true, parts: [], children: [] }, ...more }),
    says = string => ({ type: 'cc.Label', props: { string } }),
    card = 'assets/Card.prefab';
  assert.equal(
    outlineOf([
      {
        file: 'assets/Shop.prefab',
        root: at('Shop', {
          children: [
            at('plain', { children: [at('nothing')] }),
            at('tips', { active: false, children: [at('txt', { parts: [says('long '.repeat(20))] })] }),
            // What the prefab holds is told where that is told.
            at('card', { prefab: card, children: [at('price', { prefab: card, parts: [says('30')] })] })
          ]
        })
      },
      { file: card, root: at('card', { prefab: undefined, children: [at('price', { parts: [says('30')] })] }) }
    ]),
    `assets/Shop.prefab
  Shop
    tips · hidden at first
      txt · "${'long '.repeat(12)}…"
    card · the prefab assets/Card.prefab

assets/Card.prefab
  card
    price · "30"
`
  );
});

test('scenes, prefabs and assets come with who uses them, and the ids of a build have names', compiles, async () => {
  const { out, web, page, scripts, keys, skins, interfaces, resources, holds, stops } = await read(project());
  assert.deepEqual([stops, scripts], [[], ['assets/libs/pay.js']]);
  assert.deepEqual(page, {
    ...{ 'content-width': '720', 'content-height': '1280', 'scale-mode': 'fixedHeight', 'frame-rate': '60' }
  });
  // The build stays as it was, whatever becomes of the project.
  assert.equal(web, path.join(out, 'original/web'));
  assert.ok(fs.existsSync(path.join(web, 'cocos-js/cc.js')));
  assert.deepEqual(keys[`${idOf('assets/pictures/play.png')}@f9941`], 'play');
  assert.deepEqual(
    skins.map(({ sources, worn, ...one }) => [one.class, one.kind, one.size, one.words, sources, worn]),
    [
      ['main', 'scene', [720, 1280], ['Day 1'], ['Row', 'play'], ['assets/scripts/Main.ts']],
      ['Row', 'prefab', [300, 80], ['row'], [], ['assets/scripts/Row.ts']]
    ]
  );
  assert.deepEqual(
    interfaces.map(one => [one.name, one.root.children.map(child => child.path)]),
    [
      ['main', ['Canvas']],
      ['Row', []]
    ]
  );
  const usesOf = name => resources.find(one => one.name === name);
  assert.deepEqual(usesOf('tap'), {
    ...{ name: 'tap', file: 'assets/resources/sounds/tap.mp3', type: 'sound', load: 'sounds/tap' },
    uses: ['assets/scripts/Main.ts:30']
  });
  assert.deepEqual([usesOf('play').type, usesOf('play').uses], ['image', ['assets/main.scene']]);
  // Its address is put together from what a button says.
  assert.deepEqual(usesOf('go').uses, ['assets/scripts/Row.ts:9 (put together)']);
  assert.deepEqual(['Day 1', 'Day 7'].map(holds), [true, false]);
});

test(
  'what ran in a build tells what ran in the sources, and one of other sources says where it differs',
  compiles,
  async () => {
    const web = 'build/web-mobile',
      source = project({ ...build(web, { engine: { debug: true } }), [`${web}/assets/main/index.js`]: BUNDLE }),
      { checksOf, units, notes } = await read(source);
    assert.deepEqual(
      notes.map(one => `${one.path}: ${one.message}`),
      ['Main', 'Row'].map(name => `assets/scripts/${name}.ts: The build does not have this script.`)
    );
    const range = (name, count) => {
      const start = BUNDLE.indexOf(`function ${name}(`);
      return { startOffset: start, endOffset: BUNDLE.indexOf('};', start) + 1, count };
    };
    const all = { startOffset: 0, endOffset: BUNDLE.length, count: 1 },
      functions = [all, range('dayOf', 3), range('income', 0)].map(one => ({ ranges: [one] })),
      checks = checksOf([{ steps: 'a day', counted: [{ source: BUNDLE, functions }] }]),
      ran = checks.get('assets/scripts/Rules.ts'),
      [rules] = units;
    assert.deepEqual([...checks.keys()], ['assets/scripts/Rules.ts']);
    assert.deepEqual(
      rules.methods.map(({ name, probe }) => [name, ran(probe), ran.by(probe)]),
      [
        ['dayOf', true, ['a day']],
        ['income', false, []]
      ]
    );

    // The same build after somebody went on with the game.
    const file = path.join(source, 'assets/scripts/Rules.ts');
    fs.writeFileSync(file, RULES.replace(/\}\n$/, '  static rest() {\n    return 0;\n  }\n}\n'));
    const later = await read(source);
    assert.deepEqual(
      later.notes.filter(one => one.path.endsWith('Rules.ts')).map(one => one.message),
      ['The build lacks 1 of its 3 functions (Rules.rest, line 9), and 1 of its 6 texts and numbers (0, line 10).']
    );
    // A build for players goes without what nothing calls, which says nothing of its age.
    fs.writeFileSync(path.join(source, web, 'src/settings.json'), '{}');
    assert.deepEqual(
      (await read(source)).notes.filter(one => one.path.endsWith('Rules.ts')),
      []
    );
  }
);

/**
 * Studies the project without steps, for some turns, in a page that tells of these things on the stage and of what hears a
 * finger there. Without `things` no scene is open. The scene is twice as large as the window that shows it.
 */
async function tour(things, pressable, turns) {
  const png = Buffer.alloc(24);
  png.writeUInt32BE(360, 16);
  png.writeUInt32BE(640, 20);
  const told = {
      describeCocos: things && {
        ...{ stage: [720, 1280], view: [0, 0, 360, 640], scene: 'main' },
        tree: { class: 'cc.Scene', n: 0, at: [0, 0, 720, 1280], children: things }
      },
      findPressableInCocos: pressable,
      ...{ playedSounds: { sounds: [], on: [] }, drawn: [], stateOfCocos: 'draws' }
    },
    dir = folder({
      'playwright.mjs': `import fs from 'node:fs';
      const told = ${JSON.stringify(told)}, data = '${png.toString('base64')}';
      const evaluate = async run => told[run.name] ?? (String(run) === '() => true' || undefined);
      const coverage = { startJSCoverage: async () => {}, stopJSCoverage: async () => [] };
      const newPage = async () => ({ evaluate, coverage, on() {}, addInitScript() {}, goto() {} });
      const send = async (what, { type, touchPoints } = {}) => {
        if (what.endsWith('TouchEvent')) fs.appendFileSync(new URL('touches.txt', import.meta.url), \`\${type} \${touchPoints.map(one => \`\${one.x},\${one.y}\`)}\\n\`);
        return { data };
      };
      const context = { newPage, newCDPSession: async () => ({ send }), close: async () => {} };
      export const chromium = { launch: async () => ({ newContext: async () => context, close: async () => {} }) };`,
      'touches.txt': ''
    }),
    out = path.join(dir, 'study');
  await studyProject({
    ...{ source: project(), out, typescript, playwright: path.join(dir, 'playwright.mjs') },
    ...{ view: '360x640', turns }
  });
  const { play } = JSON.parse(fs.readFileSync(path.join(out, 'ledger.json'), 'utf8'));
  return { play, touches: fs.readFileSync(path.join(dir, 'touches.txt'), 'utf8').split('\n').slice(0, -1) };
}

test(
  'without steps the original is played by pressing what hears a finger, one thing after another',
  compiles,
  async () => {
    // Its list is pulled, and its field is left alone.
    const words = (n, text) => ({ class: 'cc.Label', id: 'words', n, at: [300, 700, 120, 60], text }),
      { play, touches } = await tour(
        [
          { class: 'cc.Button', id: 'Play', n: 1, at: [300, 700, 120, 60], children: [words(2, 'Start  now')] },
          { class: 'cc.ScrollView', id: 'Days', n: 3, at: [100, 100, 520, 400] },
          { class: 'cc.EditBox', id: 'Name', n: 4, at: [100, 900, 520, 60], text: 'Ada' }
        ],
        [
          { n: 1, kind: 'tap', x: 360, y: 730 },
          { n: 3, kind: 'drag', by: [0, -200], x: 360, y: 300 },
          { n: 4, kind: 'input', x: 360, y: 930 }
        ],
        2
      );
    // Each thing has its turn before one comes twice.
    assert.deepEqual(play.scenes.map(one => one.name).sort(), ['000-start', '001-Play Start now', '002-Days']);
    assert.ok(touches.includes('touchStart 180,365') && touches.includes('touchStart 180,150'), touches.join('\n'));
    assert.ok(touches.includes('touchMove 180,50'), touches.join('\n'));
    // Those of one name and with the same words are told apart by what they lie in.
    const fruits = ['Apple', 'Pear', 'Plum', 'Fig'],
      rows = await tour(
        fruits.map((id, i) => ({
          ...{ class: 'cc.Node', id, n: 10 * i + 1, at: [0, 0, 720, 100] },
          children: [
            { class: 'cc.Button', id: 'Buy', n: 10 * i + 2, at: [0, 0, 100, 60], children: [words(10 * i + 3, '30')] }
          ]
        })),
        fruits.map((_, i) => ({ n: 10 * i + 2, kind: 'tap', x: 100, y: 200 * (i + 1) })),
        4
      );
    assert.deepEqual(
      rows.touches.filter(one => one.startsWith('touchStart')).sort(),
      [100, 200, 300, 400].map(y => `touchStart 50,${y}`)
    );
    // As long as no scene is open there is nothing to press, and nothing goes wrong.
    const none = await tour(null, [], 2);
    assert.deepEqual([none.play.failures, none.touches], [[], []]);
  }
);

test('without a build for the web all is read, and somebody hears how to make one', compiles, async () => {
  const source = project({}),
    { stops, units } = await read(source),
    [english, chinese] = ORIGINS.cocos3.trouble({ source });
  assert.deepEqual([units.length, stops.map(one => one.code)], [3, ['STUDY_NO_BUILD']]);
  assert.match(english, /choose Project > Build, make a build for Web Mobile with Debug ticked/);
  assert.match(chinese, /「项目 → 构建发布」.*「Web 手机端」.*「调试模式」.*--old/);
  // One that lies elsewhere does as well, and is not copied.
  const old = path.join(folder(build('web', {})), 'web'),
    given = await read(source, { old });
  assert.equal(ORIGINS.cocos3.trouble({ source, old }), undefined);
  assert.deepEqual([given.web, given.stops], [old, []]);
  assert.ok(!fs.existsSync(path.join(given.out, 'original')));
  assert.equal(ORIGINS.cocos3.trouble({ source: project() }), undefined);
});

// Break caught: what cannot be brought over stood only in the papers of the new project, with the agents at work already.
test('models in 3D and animations of Spine are told before anything else, and somebody may go on without them', () => {
  const showing = (name, ...parts) => node(name, { parts: parts.map(type => part(type, {})) }),
    scene = (...nodes) => fileOf('assets/home.scene', 'scene', sceneText(nodes)),
    prefab = (name, ...parts) => fileOf(`assets/${name}.prefab`, 'prefab', prefabText(showing(name, ...parts))),
    // A light, a camera that sees depth and particles in 3D are in flat games as well.
    flat = scene(
      showing('light', 'cc.DirectionalLight'),
      showing('eye', 'cc.Camera'),
      showing('dust', 'cc.ParticleSystem')
    ),
    told = (files, options) =>
      ORIGINS.cocos3.trouble({
        source: folder({ ...made('3.8.0'), ...build('build/web-mobile', {}), ...flat, ...files }),
        ...options
      });
  assert.equal(told({}), undefined);
  for (const type of ['MeshRenderer', 'SkinnedMeshRenderer', 'SkinnedMeshBatchRenderer', 'Terrain', 'ModelComponent']) {
    const [english, chinese] = told(prefab('hero', `cc.${type}`));
    assert.match(
      english,
      /^Not all of this game .* it has models in 3D \(assets\/hero\.prefab\)\. .* no AI was asked\. .* with --anyway\.$/
    );
    assert.match(chinese, /^这款游戏里有带不过来的东西：3D 模型（在 assets\/hero\.prefab 里）。.*加上 --anyway/);
    assert.doesNotMatch(english + chinese, /Spine/);
  }
  const [english, chinese] = told(prefab('hero', 'sp.Skeleton'));
  assert.match(
    english,
    /it has animations of Spine \(assets\/hero\.prefab\)\. .* once Spine 4\.3 has exported it again\./
  );
  assert.match(chinese, /：Spine 动画（在 assets\/hero\.prefab 里）。.*用 Spine 4\.3 重新导出以后，可以自己放进去。/);
  // Scenes stand before prefabs, and of many only the first are named.
  const many = {
    ...scene(showing('ground', 'cc.MeshRenderer')),
    ...Object.assign({}, ...['a', 'b', 'c', 'd'].map(name => prefab(name, 'cc.MeshRenderer'))),
    ...prefab('pet', 'sp.Skeleton')
  };
  assert.ok(
    told(many)[0].includes(
      'it has models in 3D (assets/home.scene, assets/a.prefab, assets/b.prefab and 2 more) and animations of Spine (assets/pet.prefab).'
    )
  );
  assert.ok(
    told(many)[1].includes(
      '3D 模型（在 assets/home.scene、assets/a.prefab、assets/b.prefab 等 5 个场景和预制体里），Spine 动画（在 assets/pet.prefab 里）。'
    )
  );
  assert.equal(told(many, { anyway: true }), undefined);
  // One that was laid into a scene stands there as the file that it came in. A file that nobody shows is no reason to stop.
  const model = metaOf('assets/hero.fbx', 'fbx'),
    laid = scene({
      ...node('hero'),
      _prefab: { __type__: 'cc.PrefabInfo', asset: ref(`${idOf('assets/hero.fbx')}@1a2b3`, 'cc.Prefab') }
    });
  assert.equal(told({ ...model, 'assets/hero.fbx': '' }), undefined);
  assert.match(told({ ...model, 'assets/hero.fbx': '', ...laid })[0], /models in 3D \(assets\/home\.scene\)/);
  // Nobody makes a build in vain: this is told before that there is none.
  const bare = folder({ ...made('3.8.0'), ...many });
  assert.match(ORIGINS.cocos3.trouble({ source: bare })[0], /models in 3D/);
  assert.match(ORIGINS.cocos3.trouble({ source: bare, anyway: true })[0], /has no build for the web/);
});

test('where a project has several builds, it is told which one is read and how to have another', compiles, async () => {
  const [first, second] = ['build/web-mobile', 'build/web-mobile-001'],
    mobile = debug => ({ engine: { platform: 'web-mobile', debug } }),
    source = project({ ...build(first, mobile(false)), ...build(second, mobile(true)) }),
    found = await read(source),
    [[english, chinese], ...more] = found.problems;
  assert.deepEqual([found.build, more], [second, []]);
  assert.match(
    english,
    /^The project has 2 builds for the web, and the one in build\/web-mobile-001 is used: .* --old\.$/
  );
  assert.match(chinese, /^工程里有 2 份网页版，用的是 build\/web-mobile-001：.*--old/);
  // Somebody who names one has nothing to choose.
  const named = await read(source, { old: path.join(source, first) }),
    apart = await read(source, { old: path.join(folder(build('web', {})), 'web') });
  assert.deepEqual([named.build, named.problems], [first, []]);
  assert.deepEqual([apart.build, apart.problems], [undefined, []]);
  assert.equal((await read(project({}))).build, undefined);
});

test('a folder says which kind of old game it holds, or none', async () => {
  const cocos = folder(made('3.8.2')),
    before = folder(made('3.6.0'));
  assert.equal(originIn(cocos), 'cocos3');
  assert.equal(originIn(folder({ 'egretProperties.json': {} })), 'egret5');
  assert.equal(originIn(folder({ 'package.json': { name: 'site' } })), undefined);
  // One of an older version is known as well, and told what to do.
  assert.equal(originIn(before), 'cocos3');
  assert.match(ORIGINS.cocos3.trouble({ source: before })[0], /Cocos Creator 3\.6\.0.*Open a copy of it/);
  // The first releases of 3.x wrote theirs as the version of the project.
  const early = folder({ 'package.json': { name: 'steps', type: '3d', version: '3.0.0', uuid: idOf('steps') } });
  assert.equal(originIn(early), 'cocos3');
  assert.match(
    ORIGINS.cocos3.trouble({ source: early })[1],
    /Cocos Creator 3\.0\.0 的工程.*用 Cocos Creator 3\.8 打开/
  );
  assert.equal(originIn(folder({ 'package.json': { name: 'site', type: 'module', version: '3.0.0' } })), undefined);
  await assert.rejects(readCocos3({ source: before }, 'nowhere'), { code: 'STUDY_SOURCE' });
  const [english, chinese] = noProject('/games/x');
  assert.match(
    english,
    /^\/games\/x holds no old project .*egretProperties\.json, and .*Cocos Creator 3\.8 has a package\.json/
  );
  assert.match(
    chinese,
    /没有能重写的旧工程：白鹭 5 的工程里有 egretProperties\.json，Cocos Creator 3\.8 的工程里有 package\.json/
  );
});

test('a study tells which build it went by, and whether that was scrambled', compiles, async () => {
  const { studyProject } = await import('../../tools/egret-migrate/rewrite/study.mjs'),
    web = 'build/web-mobile',
    // Nothing in this one leads to a script any more.
    scrambled = 'var _0x1a2b = 1;\n'.repeat(200),
    study = async bundle => {
      const source = project({ ...build(web, { engine: { debug: true } }), [`${web}/assets/main/index.js`]: bundle });
      // No browser is there, so nothing is played.
      return studyProject({
        source,
        typescript,
        out: path.join(folder({}), 'study'),
        playwright: path.join(source, 'none.mjs')
      });
    };
  const plain = await study(BUNDLE),
    told = await study(scrambled);
  assert.deepEqual([plain.build, plain.isScrambled], [web, undefined]);
  assert.deepEqual([told.build, told.isScrambled], [web, true]);
  assert.deepEqual(
    plain.stops.map(one => one.code),
    ['COMPARE_BROWSER']
  );
});
