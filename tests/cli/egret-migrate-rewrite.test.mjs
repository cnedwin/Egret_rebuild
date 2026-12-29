// SPDX-License-Identifier: Apache-2.0
// `egret-migrate rewrite` from end to end, without a browser: a small stall that sells lanterns, written here in the
// manner of Egret 5, becomes a project of Egret 7. The parts of that way have tests of their own beside this file.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { beginRewrite } from '../../tools/egret-migrate/rewrite/project.mjs';
import { studyProject } from '../../tools/egret-migrate/rewrite/study.mjs';
import {
  SINGLE_FILE_ENTRIES,
  SINGLE_FILE_ENTRIES_3D,
  STUDIO_ENTRIES,
  workspaceModules
} from '../../tools/pack-single-file.mjs';
import { host } from '../helpers/engine.mjs';

const compiler = process.env.EGRET_MIGRATE_TYPESCRIPT;
const compiles = { skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' };
const root = fileURLToPath(new URL('../..', import.meta.url));

const folders = [];
after(() => folders.forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));
/** Writes files into a folder of their own, which goes away with the tests. */
function folder(files = {}) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'egret5-rewrite-'));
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
/** A picture of one colour. */
function paint(width, height, colour = [220, 120, 40, 255]) {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) png.data.set(colour, i);
  return PNG.sync.write(png);
}
const exml = (name, inside, more = '') =>
  `<?xml version="1.0" encoding="utf-8"?>
<e:Skin class="${name}" ${more} xmlns:e="http://ns.egret.com/eui" xmlns:w="http://ns.egret.com/wing" xmlns:stall="*">
${inside}
</e:Skin>`;

const pages = (more = {}) => {
  const said = {
    'entry-class': 'Main',
    'content-width': 720,
    'content-height': 1280,
    'scale-mode': 'fixedWidth',
    ...more
  };
  return `<!DOCTYPE html><html><head><title>Lantern Stall</title></head><body style="background: #123">
<div class="egret-player" ${Object.entries(said)
    .map(([name, value]) => `data-${name}="${value}"`)
    .join(' ')}></div></body></html>`;
};
const skins = {
  'resource/skins/StallSkin.exml': exml(
    'StallSkin',
    `<w:Declarations>
  <e:TweenGroup id="aniGlow"><e:TweenItem target="{lamp}"><e:To duration="400" props="{{alpha:0.5}}"/><e:To duration="400" props="{{alpha:1}}"/></e:TweenItem></e:TweenGroup>
  <e:TweenGroup id="aniGo"><e:TweenItem target="{btnOpen}"><e:To duration="200"><e:props><e:Object x="40"/></e:props></e:To><e:To duration="200" ease="backOut"><e:props><e:Object x="0" alpha="0.2"/></e:props></e:To></e:TweenItem></e:TweenGroup>
</w:Declarations>
<e:Image source="night_png" width="100%" height="100%" scale9Grid="4,4,8,8"/>
<e:Rect id="veil" width="100%" height="100%" fillAlpha="0"/>
<e:Label id="title" text="Lantern Stall" size="40" textColor="0xffcc00" stroke="2" strokeColor="0x112233" horizontalCenter="0" y="30" bold="true"/>
<e:Image id="lamp" source="lamp_png" verticalCenter="-200" horizontalCenter="0" skewY="180"/>
<e:Button id="btnOpen" label="Open" icon="lamp_png" x="20" y="900" width="200" height="70"/>
<e:CheckBox id="tick" label="Late" selected="true" x="20" y="1000"/>
<e:RadioButton id="oilKind" label="Oil" groupName="kind" value="1" x="200" y="1000"/>
<stall:CoinBar id="coins" maximum="40" value="10" width="300" height="24" x="20" y="80"/>
<e:ProgressBar id="oil" width="50%" height="20" skinName="CoinBarSkin" y="120"/>
<e:HSlider id="volume" maximum="1" snapInterval="0.1" value="0.5" skinName="SliderSkin" y="150"/>
<e:TextInput id="guest" text="{data.guest}" prompt="Your name" maxChars="8" skinName="FieldSkin" y="180"/>
<e:EditableText id="note" text="" prompt="Note" y="220"/>
<e:BitmapLabel id="count" font="digits_fnt" text="12" letterSpacing="-2" y="250"/>
<e:Scroller id="scroll" top="300" bottom="500" width="100%" scrollPolicyH="off"><e:List id="list"/></e:Scroller>
<e:TabBar id="tabs" dataProvider="{shelves}" itemRendererSkinName="LampRowSkin" y="800"/>
<e:ViewStack id="shelves" y="840"><e:Group name="Lamps"><e:layout><e:TileLayout requestedColumnCount="3"/></e:layout><e:Image source="lamp_png"/></e:Group><e:Group name="Oil"/></e:ViewStack>
<e:Group id="foot" bottom="0" width="100%"><e:layout><e:HorizontalLayout horizontalAlign="center"/></e:layout><e:Label id="price" text="{data.price+' coins'}"/><e:Label id="both" text="{data.oil+data.wick}"/></e:Group>`,
    'width="720" height="1280"'
  ),
  'resource/skins/GoldSkin.exml': exml(
    'GoldSkin',
    `<e:Image source="night_png" source.down="lamp_png" width="100%" height="100%" alpha.disabled="0.5"/>
<e:Label id="labelDisplay" horizontalCenter="0" verticalCenter="0" verticalCenter.down="2"/><e:Image id="iconDisplay" left="8" verticalCenter="0"/>`,
    'states="up,down,disabled" minWidth="80" minHeight="40"'
  ),
  'resource/skins/TickSkin.exml': exml(
    'TickSkin',
    '<e:Rect width="24" height="24" fillColor="0x333333" fillColor.upAndSelected="0xffcc00"/><e:Label id="labelDisplay" left="30"/>',
    'states="up,down,disabled,upAndSelected,downAndSelected,disabledAndSelected"'
  ),
  'resource/skins/CoinBarSkin.exml': exml(
    'CoinBarSkin',
    '<e:Rect width="100%" height="100%" fillColor="0x222222"/><e:Rect id="thumb" width="100%" height="100%" fillColor="0xffcc00" ellipseWidth="8"/><e:Label id="labelDisplay" horizontalCenter="0"/>'
  ),
  'resource/skins/SliderSkin.exml': exml(
    'SliderSkin',
    '<e:Rect id="track" width="100%" height="6" verticalCenter="0" fillColor="0x222222"/><e:Image id="thumb" source="lamp_png" verticalCenter="0"/>'
  ),
  'resource/skins/FieldSkin.exml': exml(
    'FieldSkin',
    '<e:Rect width="100%" height="100%" fillColor="0xffffff" strokeWeight="1"/><e:EditableText id="textDisplay" left="8" right="8" verticalCenter="0"/><e:Label id="promptDisplay" left="8" verticalCenter="0" textColor="0x888888" touchEnabled="false" includeIn="normalWithPrompt"/>',
    'states="normal,disabled,normalWithPrompt,disabledWithPrompt" minHeight="40"'
  ),
  'resource/skins/LampRowSkin.exml': exml(
    'LampRowSkin',
    '<e:Rect width="100%" height="60" fillColor="0x222222" fillColor.down="0x444444"/><e:Label id="nameLabel" text="{data.name}"/>',
    'states="up,down,disabled"'
  )
};
const moth = {
  'resource/bones/moth_ske.json': {
    ...{ frameRate: 24, name: 'moth', version: '5.5' },
    armature: [
      {
        ...{
          type: 'Armature',
          frameRate: 24,
          name: 'Moth',
          bone: [{ name: 'root' }],
          slot: [{ name: 'body', parent: 'root' }]
        },
        skin: [{ slot: [{ name: 'body', display: [{ name: 'body' }] }] }],
        animation: [
          {
            ...{ name: 'rise', duration: 12, playTimes: 1 },
            bone: [
              {
                name: 'root',
                translateFrame: [
                  { duration: 12, tweenEasing: 0 },
                  { duration: 0, y: -40 }
                ]
              }
            ]
          }
        ]
      }
    ]
  },
  'resource/bones/moth_tex.json': {
    ...{ name: 'moth', imagePath: 'moth_tex.png', width: 8, height: 8 },
    SubTexture: [{ name: 'body', x: 0, y: 0, width: 8, height: 8 }]
  },
  'resource/bones/moth_tex.png': paint(8, 8)
};
/** Something that a game of Egret 5 was made of, each part as small as it can be. */
const project = {
  'egretProperties.json': {
    ...{ engineVersion: '5.4.1', compilerVersion: '5.4.1' },
    modules: [{ name: 'egret' }, { name: 'eui' }, { name: 'glide', path: './libs/glide' }]
  },
  'tsconfig.json': { compilerOptions: { target: 'es5', outDir: 'bin-debug' }, include: ['src', 'libs'] },
  'index.html': pages(),
  'libs/modules/egret/egret.js': 'egret.Capabilities.engineVersion = "5.4.1";',
  'libs/modules/egret/egret.web.js': '// The part for browsers.',
  'libs/modules/egret/egret.d.ts':
    'declare namespace egret { class Sprite { addChild(one: any): any; } class TouchEvent { static TOUCH_TAP: string; } namespace tween { class TweenGroup { play(): void; } } }',
  'libs/modules/eui/eui.js': '// The interface.',
  'libs/modules/eui/eui.d.ts': `declare namespace eui {
  class Component extends egret.Sprite { skinName: any; addEventListener(type: string, call: Function, owner: any): void; protected childrenCreated(): void; }
  class UILayer extends Component { }
  class Button extends Component { label: string; }
  class ProgressBar extends Component { value: number; }
  class ItemRenderer extends Component { data: any; }
  class List extends Component { itemRenderer: any; }
}`,
  'libs/glide/glide.js': 'var Glide = { ease: function (share) { return share * share; } };',
  'libs/glide/glide.d.ts': 'declare namespace Glide { function ease(share: number): number; }',
  'src/Main.ts': `class Main extends eui.UILayer {
  protected childrenCreated(): void {
    this.addChild(new StallView());
  }
}
`,
  'src/StallView.ts': `/** What a guest sees first. */
class StallView extends eui.Component {
  private btnOpen: eui.Button;
  private list: eui.List;
  private coins: CoinBar;
  private aniGlow: egret.tween.TweenGroup;
  constructor() {
    super();
    this.skinName = 'StallSkin';
  }
  protected childrenCreated(): void {
    this.list.itemRenderer = LampRow;
    this.btnOpen.addEventListener(egret.TouchEvent.TOUCH_TAP, this.onOpen, this);
    this.playAnimation(this.aniGlow, true);
  }
  private onOpen(): void {
    this.coins.value = rules.priceOf(3);
  }
  private playAnimation(target: egret.tween.TweenGroup, isLoop: boolean): void {
    target.play();
  }
}
`,
  'src/LampRow.ts': `class LampRow extends eui.ItemRenderer {
  constructor() {
    super();
    this.skinName = 'LampRowSkin';
  }
}
`,
  'src/CoinBar.ts': `/** The coins of the stall, as a bar. */
class CoinBar extends eui.ProgressBar {
  constructor() {
    super();
    this.skinName = 'CoinBarSkin';
  }
}
`,
  'src/rules.ts': `namespace rules {
    /** What a lamp costs with so much oil in it. */
    export function priceOf(oil: number): number {
        return oil * 2 + 1;
    }
}
`,
  'src/Purse.ts': `class Purse {
  public coins = 10;
  /** How full the purse looks. */
  public share(): number {
    return Glide.ease(this.coins / rules.priceOf(10));
  }
}
`,
  ...skins,
  'resource/default.thm.json': {
    skins: {
      'eui.Button': 'resource/skins/GoldSkin.exml',
      'eui.CheckBox': 'resource/skins/TickSkin.exml',
      'eui.RadioButton': 'resource/skins/TickSkin.exml'
    }
  },
  'resource/default.res.json': {
    groups: [
      { name: 'preload', keys: 'ui_json,digits_fnt' },
      { name: 'later', keys: 'moth_ske_json,ring_mp3' }
    ],
    resources: [
      { name: 'ui_json', type: 'sheet', url: 'assets/ui.json' },
      { name: 'digits_fnt', type: 'font', url: 'font/digits.fnt' },
      { name: 'digits_png', type: 'image', url: 'font/digits.png' },
      { name: 'lamps_json', type: 'json', url: 'config/lamps.json' },
      { name: 'lang_zh_json', type: 'json', url: 'config/lang_zh.json' },
      { name: 'lang_en_json', type: 'json', url: 'config/lang_en.json' },
      { name: 'setting_json', type: 'json', url: 'config/setting.json' },
      { name: 'ring_mp3', type: 'sound', url: 'sound/ring.mp3' },
      { name: 'moth_ske_json', type: 'json', url: 'bones/moth_ske.json' },
      { name: 'moth_tex_json', type: 'json', url: 'bones/moth_tex.json' },
      { name: 'moth_tex_png', type: 'image', url: 'bones/moth_tex.png' }
    ]
  },
  'resource/assets/ui.png': paint(48, 16),
  'resource/assets/ui.json': {
    file: 'ui.png',
    frames: {
      night_png: { x: 0, y: 0, w: 16, h: 16, scale9grid: '4,4,8,8' },
      lamp_png: { x: 16, y: 0, w: 28, h: 16, offX: 2, offY: 0, sourceW: 32, sourceH: 16 }
    }
  },
  'resource/assets/unused.png': paint(2, 2),
  'resource/font/digits.fnt':
    'info face="digits" size=8\ncommon lineHeight=8 base=8 scaleW=8 scaleH=8 pages=1\npage id=0 file="digits.png"\nchars count=1\nchar id=49 x=0 y=0 width=8 height=8 xoffset=0 yoffset=0 xadvance=8 page=0 chnl=15\n',
  'resource/font/digits.png': paint(8, 8),
  'resource/config/lamps.json': [
    { id: 1, name: 'Dusk', price: 3 },
    { id: 2, name: 'Dawn', price: 5 }
  ],
  'resource/config/lang_zh.json': { open: '开门', late: '营业到很晚' },
  'resource/config/lang_en.json': { open: 'Open', late: 'Open late' },
  'resource/config/setting.json': { hours: { from: 18, to: 24 }, names: ['Moth'] },
  'resource/sound/ring.mp3': 'the sound of a bell',
  ...moth
};

/** A file of the game with what it does, as `study` writes it down. */
const unit = (name, kind, extended, does = [], more = {}) => ({
  ...{ id: `src/${name}.ts`, kind, class: name, file: `src/${name}.ts`, line: 1, lines: 10, extends: extended },
  ...{ skins: [], inner: [], words: [], rest: [], ...more },
  does: does.map(([id, what]) => ({ id, line: Number.parseInt(id, 10), kind: id.replace(/^\d+ /, ''), what }))
});
const units = [
  unit('Main', 'entry', ['eui.UILayer', 'eui.Component']),
  unit(
    'StallView',
    'view',
    ['eui.Component'],
    [
      ['13 press', 'a tap on btnOpen calls onOpen'],
      ['14 motion', 'aniGlow plays again and again'],
      ['16 press', 'onOpen sets coins']
    ],
    { skins: ['resource/skins/StallSkin.exml'] }
  ),
  unit('LampRow', 'row', ['eui.ItemRenderer', 'eui.Component'], [], { skins: ['resource/skins/LampRowSkin.exml'] }),
  unit('CoinBar', 'control', ['eui.ProgressBar', 'eui.Component'], [], {
    skins: ['resource/skins/CoinBarSkin.exml'],
    line: 2
  }),
  unit('rules', 'code', [], [['3 rule', 'priceOf answers what a lamp costs']]),
  unit('Purse', 'code', [], [['4 rule', 'share answers how full the purse looks']])
];
const ledger = {
  ...{ units, page: { 'content-width': '720', 'content-height': '1280' }, missing: [], play: null },
  skins: Object.keys(skins).map(file => ({ file, class: path.basename(file, '.exml'), words: ['Lantern'] }))
};

/** Begins the rewrite of a project whose study is this ledger. */
async function begin(files, { study = { 'ledger.json': ledger }, ...options } = {}) {
  const dir = folder(),
    out = path.join(dir, 'lantern-stall'),
    report = await beginRewrite({
      ...{ source: folder(files), study: typeof study === 'string' ? study : folder(study), out },
      ...{ typescript: compiler, engineVersion: '7.5.0', ...options }
    });
  const read = name => fs.readFileSync(path.join(out, name), 'utf8');
  return { out, report, read, json: name => JSON.parse(read(name)) };
}
let begun;
/** The stall, begun once for the tests that only look at what came of it. */
const stall = () => (begun ??= begin(project));

test(
  'a game comes over with its pictures, tables, interfaces, rules and libraries, and names what is left',
  compiles,
  async () => {
    const { out, report, read, json } = await stall();
    assert.deepEqual(report.problems, []);
    // A package for computers begins with the look of the original, without a glow.
    assert.deepEqual(json('release.json').pc, { post: false });
    assert.deepEqual(
      [report.id, report.title, report.stage],
      ['lantern-stall', 'Lantern Stall', [720, 1280, 'fixedWidth']]
    );
    assert.deepEqual([report.skins, report.controls, report.tables], [7, 1, 2]);
    assert.deepEqual(report.left, ['resource/assets/unused.png']);
    // Rules that never touched the engine go on as they are. What did is there to be read.
    assert.deepEqual(report.modules, {
      kept: ['src/Purse.ts', 'src/rules.ts'],
      anew: ['src/CoinBar.ts', 'src/LampRow.ts', 'src/Main.ts', 'src/StallView.ts']
    });
    const { Purse } = await import(pathToFileURL(path.join(out, 'src/Purse.ts')));
    assert.equal(new Purse().share(), (10 / 21) ** 2);
    assert.match(read('design/original/src/StallView.ts'), /this\.coins\.value = rules\.priceOf\(3\);/);
    const { slots } = json('slots.json');
    assert.deepEqual(slots.map(one => one.id).sort(), [
      'actor-Moth',
      'digits_png',
      'lamp_png',
      'night_png',
      'ring_mp3'
    ]);
    for (const { id, file } of slots) assert.ok(fs.existsSync(path.join(out, file)), id);
    assert.deepEqual(json('tables.json').lamps, project['resource/config/lamps.json']);
    assert.match(
      read('src/stage.ts'),
      /width: 720,\n {2}height: 1280,\n {2}fit: 'fixedWidth',\n {2}background: 0x112233,/
    );
    const { title, mode, aspect, width, height, engineVersion } = json('wing.project.json');
    assert.deepEqual([title, mode, aspect, width, height], ['Lantern Stall', '2d', '9:16', 720, 1280]);
    assert.equal(engineVersion, '7.5.0');
  }
);

test(
  'an interface wears what the code puts on it: rows, a motion without an end, the look of a control',
  compiles,
  async () => {
    const { read } = await stall(),
      text = read('src/skins/Stall.ts');
    assert.match(text, /const list = ui\.list\(\{ in: scroll\.content, item: lampRowSkin,/);
    assert.match(text, /aniGlow = ui\.motion\(\[\n.*\{ loop: true \}\]\n/);
    assert.match(text, /const btnOpen = ui\.button\(\{[^}]*skin: goldSkin/s);
    // A control that the code makes without a skin has that of the theme, as before.
    assert.match(read('src/app/ui.ts'), /^ {4}skins: THEME,$/m);
    for (const line of ['loadPatiently(made)', 'moveWithScreen(made)', 'watchFrames(game)'])
      assert.ok(read('src/app/ui.ts').includes(`\n  ${line};\n`), line);
    for (const line of [
      'pixelRatio: engineIsReady ? sharpness() : 1',
      'beforeRender: spareFrame',
      'onError: error => console.error(error)'
    ])
      assert.ok(read('src/main.ts').includes(`\n  ${line},\n`), line);
    assert.match(read('src/skins/theme.ts'), /^export const THEME = \{\n {2}button: goldSkin,\n {2}toggle: tickSkin/m);
    const bar = read('src/CoinBar.ts');
    assert.match(bar, /^import \{ coinBarSkin \} from '\.\/skins\/CoinBar\.ts';$/m);
    assert.match(bar, /\/\*\* The coins of the stall, as a bar\. \*\/\nexport function createCoinBar\(ui: SkinUi, /);
    assert.match(bar, /ui\.bar\(\{ skin: coinBarSkin, \.\.\.options \}\)/);
  }
);

test('the new project passes the test that it comes with', compiles, async () => {
  const { out } = await stall(),
    { status, stdout } = spawnSync(process.execPath, ['--test', 'tests/data.test.ts'], {
      cwd: out,
      encoding: 'utf8',
      env: { ...process.env, NODE_TEST_CONTEXT: undefined }
    });
  assert.equal(status, 0, stdout);
});

test('the lines that the skill gives for the loading screen move the bar that the screen has', () => {
  const read = name => fs.readFileSync(path.join(root, 'tools/egret-migrate', name), 'utf8');
  assert.match(read('rewrite/template/src/scenes/loading.ts'), /^ +let [^;]*\bpart = 0,/m);
  for (const name of ['rewrite', 'rewrite-cocos'].flatMap(one => [`skill/${one}.md`, `skill/${one}.zh-CN.md`])) {
    const [, lines] = /```ts\n([^`]*loadGroup\('first', [^`]*)```/.exec(read(name));
    // The bar follows the `part` of the file, and never moves when these lines have one of their own.
    assert.match(lines, /^part = 0;$/m, name);
    assert.doesNotMatch(lines, /\b(?:let|const|var)\b/, name);
  }
});

/** The parts of a guide: pieces of code and tables, headings, and what stands between empty lines. */
const partsOf = text => text.match(/^```\w*\n[^]*?^```$|^(?!```)[^\n][^]*?(?=\n\n|\n*$(?![^]))/gm) ?? [];

test('the two guides say the same of what is the same whichever engine the original has', () => {
  // Each stands by itself, for an Agent reads one of them. These parts are changed in both, or in none.
  for (const [ending, ...common] of [
    [
      '.md',
      ...['```sh\n# Wing runs on this computer', "In Wing's window, the pages are under", '```js\n// steps/quests.mjs'],
      ...['| Step | What it does |', '**What only a platform gives**', '**Rules with chance in them**'],
      ...['**Several Agents.**', '```ts\n// src/core/events.ts', '```ts\n// src/core/SaveData.ts'],
      ...['```ts\n// src/core/questRules.ts', '```ts\n// tests/quests.test.ts', '| Rule | Code |'],
      ...['| Limit of Egret 7 in 2D |', '```json\n{\n  "units"', 'A thing goes by the line of the old file'],
      'A difference on purpose is written in three places'
    ],
    [
      '.zh-CN.md',
      ...['```sh\n# Wing runs on this computer', '在 Wing 的窗口里，网页版在', '```js\n// steps/quests.mjs'],
      ...['| 步骤 | 作用 |', '**只有平台才给的东西**', '**带随机数的规则**'],
      ...['**分给几个 Agent 做。**', '```ts\n// src/core/events.ts', '```ts\n// src/core/SaveData.ts'],
      ...['```ts\n// src/core/questRules.ts', '```ts\n// tests/quests.test.ts', '| 规则 | 代码 |'],
      ...['| 白鹭 7 二维的上限 |', '```json\n{\n  "units"', '每件事的编号是旧文件里的行号加种类'],
      '有意不同的地方写在三处'
    ]
  ]) {
    const [egret, cocos] = ['rewrite', 'rewrite-cocos'].map(name =>
      partsOf(fs.readFileSync(path.join(root, `tools/egret-migrate/skill/${name}${ending}`), 'utf8'))
    );
    for (const start of common) {
      const [one, other] = [egret, cocos].map(parts => parts.filter(part => part.startsWith(start)));
      assert.deepEqual([one.length, other.length], [1, 1], start);
      // A slot has the name of its resource, and those of Egret 5 end as their files do.
      assert.equal(
        other[0],
        one[0].replace(/`[^`]*`/g, code => code.replace(/([a-z])_(?:json|wav)\b/g, '$1'))
      );
    }
  }
});

test('both editions of the guide to a game of Cocos Creator have the same code and the same tables', () => {
  const [english, chinese] = ['', '.zh-CN'].map(edition =>
      partsOf(fs.readFileSync(path.join(root, `tools/egret-migrate/skill/rewrite-cocos${edition}.md`), 'utf8'))
    ),
    /** The code in a row, but for words that a reader sees. One of the languages may name something twice. */
    codeIn = row =>
      new Set(
        [...row.matchAll(/`` (.+?) ``|`([^`]+)`/g)]
          .map(([, one, other]) => one ?? other)
          .filter(one => !/[\u4e00-\u9fff]|"label"|left, top, right/.test(one))
      );
  assert.equal(chinese.length, english.length);
  for (const [i, part] of english.entries())
    if (part.startsWith('```')) assert.equal(chinese[i], part);
    else if (part.startsWith('|')) {
      const [rows, others] = [part, chinese[i]].map(one => one.split('\n'));
      assert.equal(others.length, rows.length, part.slice(0, 80));
      for (const [n, row] of rows.entries()) assert.deepEqual(codeIn(others[n]), codeIn(row));
    }
});

/** What a compiler that knows the engine says of a new project: nothing, or its complaints. */
function complaintsOf(out) {
  // Wing puts the declarations of the engine and of itself into a project. Here they are those of this repository.
  const types = folder({
      'egret2d.d.ts': [...SINGLE_FILE_ENTRIES, ...STUDIO_ENTRIES].map(one => `export * from '${one}';\n`).join(''),
      'egret3d.d.ts': SINGLE_FILE_ENTRIES_3D.map(one => `export * from '${one}';\n`).join('')
    }),
    paths = {
      ...Object.fromEntries(
        [...workspaceModules(root)].map(([name, file]) => [name, [file.replace(/\.js$/, '.d.ts')]])
      ),
      ...{ '@egret/2d': [path.join(types, 'egret2d.d.ts')], '@egret/3d': [path.join(types, 'egret3d.d.ts')] },
      '@egret/wing/runtime': [path.join(root, 'Wing/server/project-types/egret7-wing.d.ts')]
    },
    settings = path.join(out, 'tsconfig.check.json');
  fs.writeFileSync(
    settings,
    JSON.stringify({ extends: './tsconfig.json', compilerOptions: { paths }, include: ['src/**/*'] })
  );
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', settings, '--pretty', 'false'],
    { cwd: out, encoding: 'utf8' }
  );
  return (stdout + stderr).trim();
}
const knowsTheEngine = {
  skip:
    compiles.skip ||
    (!fs.existsSync(path.join(root, 'packages/engine/dist/web/skin.d.ts')) &&
      'Build the engine with its skin interface to check the types.')
};

test('a compiler that knows the engine finds nothing wrong in the new project', knowsTheEngine, async () => {
  const { out } = await stall();
  assert.equal(complaintsOf(out), '');
});

test(
  'a game that shows the ranking of friends gets what draws it, connected and named, and no other does',
  knowsTheEngine,
  async () => {
    const uses = `declare const platform: any;
class Friends extends egret.Sprite {
  open(): void {
    this.addChild(platform.openDataContext.createDisplayObject(null, 720, 1280));
    platform.openDataContext.postMessage({ command: 'open' });
  }
}
`,
      kitOf = out => fs.readdirSync(path.join(out, 'src/kit')).sort(),
      template = fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/template/src/main.ts'), 'utf8');
    // With characters that have bones, and without.
    for (const [files, more] of [
      [project, {}],
      [small('5.4.1'), alone]
    ]) {
      const { out, read, report } = await begin({ ...files, 'src/Friends.ts': uses }, more);
      assert.ok(kitOf(out).includes('shared-canvas.ts'));
      assert.equal(kitOf(out).includes('actor.ts'), files === project);
      const main = read('src/main.ts');
      assert.match(main, /^import \{ drawSharedCanvas \} from '\.\/kit\/shared-canvas\.ts';$/m);
      assert.match(main, /^ {2}onFrameTiming: drawSharedCanvas,$/m);
      const added = main.split('\n').filter(line => !template.split('\n').includes(line));
      assert.equal(added.length, 3, 'The entry is else as ever.');
      assert.match(
        report.problems.join('\n'),
        /\(`src\/Friends\.ts`\): `showSharedCanvas` of `src\/kit\/shared-canvas\.ts`/
      );
      assert.match(read('design.md').split('## To look at')[1], /`showSharedCanvas` of `src\/kit\/shared-canvas\.ts`/);
      assert.equal(complaintsOf(out), '');
    }
    // The template of Egret 5 for WeChat, and a line that is a note, do not show it.
    const { out, read } = await begin(
      {
        ...small('5.4.1'),
        'src/Main.ts': `class Main extends egret.Sprite {
  /** Showed the sharedCanvas once. */
  open(): void { } // as platform.openDataContext does
  /* platform.openDataContext.createDisplayObject(null, 1, 1); */
  /*
  openDataContext = wx.getOpenDataContext();
  */
}
// platform.openDataContext.createDisplayObject(null, 1, 1);
`,
        'scripts/wxgame/platform.js': 'class WxgamePlatform { openDataContext = new WxGameOpenDataContext(); }\n'
      },
      alone
    );
    assert.deepEqual(kitOf(out), ['effects.ts', 'files.ts', 'frames.ts', 'motion.ts', 'picture.ts', 'shading.ts']);
    assert.equal(read('src/main.ts'), template);
  }
);

test('the plan says what is written anew and in which order, and what will look otherwise', compiles, async () => {
  const { read } = await stall(),
    plan = read('design.md');
  assert.match(plan, /^# Lantern Stall: from Egret 5\.4\.1 to Egret 7$/m);
  // What the kept files do is not written anew, and a file may ask for one that comes after it.
  assert.match(plan, /^## What is written anew: 4 files, 3 things$/m);
  assert.match(plan, /^In this order, a file stands on those above it as far as the original lets it: /m);
  const rows = [...plan.matchAll(/^\| `src\/(\w+)\.ts` \| (\w+)(?: \(`.*`\))? \| (\d+) \| (.*) \|$/gm)].map(
    ([, file, , things]) => [file, Number(things)]
  );
  // A control before the view that holds it, and the entry last. What that did goes on in the file of the template.
  assert.deepEqual(
    rows.map(([file]) => file),
    ['CoinBar', 'LampRow', 'StallView', 'main']
  );
  assert.match(plan, /^\| `src\/main\.ts` \| Main \(`design\/original\/src\/Main\.ts`\) \|/m);
  assert.equal(new Map(rows).get('StallView'), 3);
  // Egret 5 did not move numbers that its editor had written as words.
  const different = plan.slice(plan.indexOf('## Different from the original on purpose'));
  assert.match(different, /`src\/skins\/Stall\.ts`, `aniGo`/);
  assert.doesNotMatch(different, /aniGlow/);
  assert.match(plan, /^- `resource\/assets\/unused\.png`$/m);
});

test(
  'each thing that the game does has a line of its own to be filled in, and what came over is settled',
  compiles,
  async () => {
    const { json } = await stall(),
      { units: entries } = json('design/ledger.json');
    assert.deepEqual(
      Object.keys(entries),
      units.map(one => one.id)
    );
    const view = entries['src/StallView.ts'];
    assert.deepEqual([view.at, view.status, view.note], ['', '', '']);
    assert.deepEqual(Object.keys(view.does), ['13 press', '14 motion', '16 press']);
    for (const one of Object.values(view.does)) assert.deepEqual([one.at, one.status], ['', '']);
    assert.equal(view.does['13 press'].what, 'a tap on btnOpen calls onOpen');
    const rule = entries['src/rules.ts'];
    assert.deepEqual([rule.status, rule.at, rule.does['3 rule'].status], ['done', 'src/rules.ts', 'done']);
  }
);

/** A project with one screen, for what takes no more than that. */
const small = (version, more = {}) => ({
  'egretProperties.json': { engineVersion: version, modules: [{ name: 'egret' }] },
  'tsconfig.json': project['tsconfig.json'],
  'index.html': pages(more),
  'libs/modules/egret/egret.js': `egret.Capabilities.engineVersion = "${version}";`,
  'libs/modules/egret/egret.d.ts': project['libs/modules/egret/egret.d.ts'],
  'src/Main.ts': 'class Main extends egret.Sprite { }\n',
  'resource/default.res.json': { groups: [], resources: [] },
  'resource/HomeSkin.exml': exml('HomeSkin', '<e:Label text="Lamp 12"/>')
});
const alone = { study: { 'ledger.json': { ...ledger, units: units.slice(0, 1), skins: [] } } };

test('the plan speaks the language of the game', compiles, async () => {
  const skins = [{ file: 'resource/HomeSkin.exml', class: 'HomeSkin', words: ['灯笼'] }],
    { read } = await begin(small('5.4.1'), {
      study: { 'ledger.json': { ...ledger, units: units.slice(0, 1), skins } }
    });
  assert.match(read('design.md'), /^# Lantern Stall：从白鹭 5\.4\.1 到白鹭 7$/m);
});

// Break caught: whoever shared the page of a game in Chinese sent along “A game of Egret 5, rewritten for Egret 7.”
test(
  'the notes speak the language of whoever goes on, and the game says of itself what it always did',
  compiles,
  async () => {
    const files = small('5.4.1'),
      begun = async (words, more) => {
        const { read } = await begin(
          { ...files, 'index.html': project['index.html'].replace('</title>', `</title>${words}`) },
          { ...alone, ...more }
        );
        // Egret Wing takes the subtitle for the page, and the summary where there is none.
        const [game, whole] = ['wing.game.json', 'wing.project.json'].map(file => JSON.parse(read(file)));
        assert.deepEqual([game.subtitle, whole.subtitle], [game.summary, game.summary]);
        return [read('design.md').split('\n')[0], game];
      };
    const [title, game] = await begun('<meta name="description" content="Light every lamp.">', { notes: 'zh-CN' });
    assert.match(title, /^# Lantern Stall：从白鹭/);
    assert.deepEqual([game.summary, game.language], ['Light every lamp.', 'en']);
    const [other, silent] = await begun('', { language: 'zh-CN', notes: 'en' });
    assert.match(other, /^# Lantern Stall: from Egret/);
    assert.deepEqual([silent.summary, silent.language], ['', 'zh']);
  }
);

test(
  'rules that came over run, with the libraries they ask for, however those say what they are',
  compiles,
  async () => {
    const libraries = {
        glide: [project['libs/glide/glide.js'], project['libs/glide/glide.d.ts']],
        bell: [
          `!function (page, make) {
  typeof exports == 'object' && typeof module < 'u' ? make(exports) : make(page.Bell = {});
}(this, function (bell) { bell.ring = function (times) { return Glide.ease(times) + 1; }; });`,
          'export as namespace Bell;\nexport function ring(times: number): number;\n'
        ],
        tally: [
          `(function (make) {
  if (typeof exports === 'object' && typeof module !== 'undefined') module.exports = make();
  else window.Tally = make();
})(function () { return function Tally() { this.sum = 5; }; });`,
          'declare class Tally { sum: number; }\nexport = Tally;\nexport as namespace Tally;\n'
        ],
        // It never says `var`, which the script of a page may leave out and a module may not.
        chime: ['Chime = { notes: Bell.ring(1) };', 'declare var Chime: { notes: number };\n'],
        // Nobody declares the one. The other is told of where the tool of Egret 5 keeps its copies.
        drum: ['var Drum = { beats: 4 };'],
        flute: ['var Flute = { holes: 6 };']
      },
      names = Object.keys(libraries),
      { report, out } = await begin(
        {
          ...small('5.4.1'),
          'egretProperties.json': {
            engineVersion: '5.4.1',
            modules: [{ name: 'egret' }, ...names.map(name => ({ name, path: `./libs/${name}` }))]
          },
          ...Object.fromEntries(names.map(name => [`libs/${name}/${name}.js`, libraries[name][0]])),
          ...Object.fromEntries(
            names.filter(name => libraries[name][1]).map(name => [`libs/${name}/${name}.d.ts`, libraries[name][1]])
          ),
          'libs/modules/flute/flute.d.ts': 'declare var Flute: { holes: number };\n',
          'src/Hours.ts':
            'class Hours { late(hour: number) { return [Bell.ring(hour - 20), new Tally().sum, Chime.notes, Drum.beats, Flute.holes]; } }\n'
        },
        alone
      );
    assert.deepEqual([report.modules.kept, report.problems], [['src/Hours.ts'], []]);
    // What the libraries of another test left on the page must not help here.
    for (const name of ['Glide', 'Bell', 'Tally', 'Chime', 'Drum', 'Flute']) delete globalThis[name];
    const { Hours } = await import(pathToFileURL(path.join(out, 'src/Hours.ts')));
    assert.deepEqual(new Hours().late(23), [10, 5, 2, 4, 6]);
  }
);

test(
  'sources beside `src`, and files called like those of a new project, come over and hide nothing',
  compiles,
  async () => {
    const { out, read } = await begin(
        {
          ...small('5.4.1'),
          'tsconfig.json': { compilerOptions: { target: 'es5' }, include: ['src', 'core', 'libs'] },
          'core/util/Oil.ts': 'class Oil { static half(drops: number): number { return drops / 2; } }\n',
          'src/Hours.ts': 'class Hours { late(hour: number): number { return Oil.half(hour); } }\n',
          'src/stage.ts': 'class OldStage { lamps = 3; }\n',
          'src/app/ui.ts': 'class OldDesk { drawers = 2; }\n',
          'src/data/Config.ts': 'class OldTable { rows = 4; }\n'
        },
        alone
      ),
      { Hours } = await import(pathToFileURL(path.join(out, 'src/Hours.ts')));
    assert.equal(new Hours().late(4), 2);
    assert.match(read('src/stage.ts'), /^export const STAGE = /m);
    assert.match(read('src/app/ui.ts'), /^export function openUi/m);
    const names = fs.readdirSync(out, { recursive: true }).filter(name => name.endsWith('.ts')),
      all = names.map(read).join('\n');
    for (const one of ['class OldStage', 'class OldDesk', 'class OldTable', 'function readConfig'])
      assert.match(all, new RegExp(`${one}\\b`));
    // Windows and macOS take `Config.ts` and `config.ts` for the same file.
    assert.equal(new Set(names.map(name => name.toLowerCase())).size, names.length);
  }
);

test(
  'a folder of `src` may be called like one beside it, and sources from outside of the project are told',
  compiles,
  async () => {
    const dir = folder({
        ...Object.fromEntries(Object.entries(small('5.4.1')).map(([name, content]) => [`game/${name}`, content])),
        'game/tsconfig.json': { compilerOptions: { target: 'es5' }, include: ['src', 'libs', '../shared'] },
        'game/src/libs/Oil.ts': 'class Oil { static half(drops: number): number { return drops / 2; } }\n',
        'game/src/template/Hours.ts': 'class Hours { late(hour: number): number { return Oil.half(hour); } }\n',
        'shared/Rules.ts': 'class Rules { }\n'
      }),
      { report } = await begin({}, { ...alone, source: path.join(dir, 'game') });
    assert.deepEqual(report.modules.kept, ['src/libs/Oil.ts', 'src/template/Hours.ts']);
    assert.equal(report.problems.length, 1);
    assert.match(report.problems[0], /\.\.\/shared\/Rules\.ts/);
  }
);

test('files that the game names beside `resource` are told, for they do not come along', compiles, async () => {
  const { 'index.html': page, ...files } = small('5.4.1'),
    { report } = await begin(
      {
        ...files,
        'index.html': page.replace('</body>', '<script src="pay.js"></script></body>'),
        'pay.js': 'var pay = 1;',
        'remote/cloud.png': paint(2, 2),
        'notes/plan.txt': 'What nobody asks for.',
        'src/Main.ts': "class Main extends egret.Sprite { sky = 'remote/cloud.png'; }\n"
      },
      alone
    );
  assert.equal(report.problems.length, 1);
  assert.match(report.problems[0], /did not come along: pay\.js, remote\/\./);
});

test('sources that are modules already stand as they were, and are told', compiles, async () => {
  const rules = "import { half } from './tools';\nexport class Rules { late(hour: number) { return half(hour); } }\n",
    { read, report } = await begin(
      {
        ...small('5.4.1'),
        'src/tools.ts': 'export function half(drops: number): number { return drops / 2; }\n',
        'src/Rules.ts': rules
      },
      alone
    );
  assert.equal(read('design/original/src/Rules.ts'), rules);
  assert.deepEqual(report.modules.kept, ['src/tools.ts']);
  assert.equal(report.problems.length, 1);
  assert.match(report.problems[0], /design\/original.*: `src\/Rules\.ts`$/);
});

test('what lies in a folder where Wing looks for no code gets a place where it is found', compiles, async () => {
  const { json, read, report } = await begin(
    {
      ...small('5.4.1'),
      'src/assets/Tools.ts': 'class Tools { static half(drops: number): number { return drops / 2; } }\n',
      'src/private/Lamp.ts': 'class Lamp extends egret.Sprite { drops = Tools.half(4); }\n'
    },
    alone
  );
  assert.deepEqual(report.modules.kept, ['src/assets_/Tools.ts']);
  assert.match(read('src/assets_/Tools.ts'), /export class Tools/);
  assert.equal(
    json('design/plan.json').files.find(one => one.source === 'src/private/Lamp.ts').place,
    'src/private_/Lamp.ts'
  );
});

test('two folders that come to have one name lose no source, and imports are told of it', compiles, async () => {
  // Break caught: `assets` becomes `assets_`, and what lay in an `assets_` of the game was written over without a word.
  const half = name => `class ${name} { static half(drops: number): number { return drops / 2; } }\n`,
    { read, report } = await begin(
      {
        ...small('5.4.1'),
        'src/assets/Tools.ts': half('Tools'),
        'src/assets_/Tools.ts': half('OtherTools'),
        'src/Rules.ts':
          "import { late } from './private/hours';\nexport class Rules { ends(hour: number) { return late(hour); } }\n",
        'src/private/hours.ts': 'export const late = (hour: number): boolean => hour > 22;\n'
      },
      alone
    ),
    tools = report.modules.kept.filter(one => /Tools/.test(one)).sort();
  assert.deepEqual(tools, ['src/assets_/Tools.ts', 'src/assets_/Tools2.ts']);
  assert.deepEqual(tools.map(one => /export class (\w+)/.exec(read(one))[1]).sort(), ['OtherTools', 'Tools']);
  assert.match(
    report.problems.find(one => /imports of their own/.test(one)),
    /Folders have other names there, so change that in the imports: `assets` is `assets_`, `private` is `private_`$/
  );
});

test('a namespace that the game used as an object is told, for there is none any more', compiles, async () => {
  const { report } = await begin(
    {
      ...small('5.4.1'),
      'src/Oil.ts': 'namespace shop.goods { export class Oil { } }\n',
      'src/Wick.ts': 'namespace shop.goods { export class Wick { } }\n',
      'src/Main.ts': `class Main extends egret.Sprite {
  one: shop.goods.Oil;
  all(): any[] { return Object.keys(shop.goods); }
}
`
    },
    alone
  );
  assert.equal(report.problems.length, 1);
  assert.match(report.problems[0], /`shop\.goods` as an object, at src\/Main\.ts:3\. .* 2 files: `src\/Oil/);
});

test('characters whose armatures share a name are each there for the game', compiles, async () => {
  const skeletons = ['moth', 'bat'].flatMap(name =>
      Object.entries(moth).map(([file, content]) => [file.replace('moth', name), content])
    ),
    { out } = await begin(
      {
        ...small('5.4.1'),
        ...Object.fromEntries(skeletons),
        'resource/bones/bat_tex.json': { ...moth['resource/bones/moth_tex.json'], imagePath: 'bat_tex.png' },
        'resource/default.res.json': {
          groups: [],
          resources: ['moth', 'bat'].flatMap(name =>
            ['ske', 'tex'].map(kind => ({
              ...{ name: `${name}_${kind}_json`, type: 'json' },
              url: `bones/${name}_${kind}.json`
            }))
          )
        }
      },
      alone
    ),
    { ACTORS } = await import(pathToFileURL(path.join(out, 'src/data/actors.ts')));
  assert.deepEqual(
    Object.values(ACTORS).map(one => one.slot),
    ['actor-Moth', 'actor-bat-Moth']
  );
});

test('what is written anew has a place that no file of the new project takes', compiles, async () => {
  const { out, read } = await begin(
      {
        ...small('5.4.1'),
        'src/data/Config.ts': "class Config { lamps() { return RES.getRes('lamps_json'); } }\n",
        'src/stage.ts': 'class OldStage extends egret.Sprite { }\n'
      },
      alone
    ),
    places = [...read('design.md').matchAll(/^\| `(src\/[^`]+\.ts)` \|/gm)].map(([, place]) => place.toLowerCase()),
    taken = fs.readdirSync(out, { recursive: true }).map(name => name.split(path.sep).join('/').toLowerCase());
  assert.equal(places.length, 3);
  // The entry goes on in the one that is there.
  assert.deepEqual(
    places.filter(place => place !== 'src/main.ts' && taken.includes(place)),
    []
  );
});

test('a file that acts as soon as it is loaded is told where no other asks for it', compiles, async () => {
  const { report } = await begin(
    {
      ...small('5.4.1'),
      'src/Platform.ts': `class HomePlatform { login(): string { return 'guest'; } }
if (!window['platform']) window['platform'] = new HomePlatform();
`
    },
    alone
  );
  assert.deepEqual(report.modules.kept, ['src/Platform.ts']);
  assert.match(report.problems.join(), /src\/Platform\.ts/);
});

test(
  'two files that need each other as they are loaded are told, with an order in which they do',
  compiles,
  async () => {
    const { out, report } = await begin(
        {
          ...small('5.4.1'),
          'src/Lamp.ts': `class Lamp {
    name = 'lamp';
    static make(kind: string): Lamp { return kind === 'oil' ? new OilLamp() : new Lamp(); }
}
`,
          'src/OilLamp.ts': "class OilLamp extends Lamp { name = 'oil'; }\n"
        },
        alone
      ),
      load = file => import(pathToFileURL(path.join(out, file)));
    assert.equal(report.problems.length, 1);
    const [, first] = /import `(src\/\w+\.ts)` first/.exec(report.problems[0]);
    await load(first);
    const { Lamp } = await load('src/Lamp.ts');
    assert.equal(Lamp.make('oil').name, 'oil');
  }
);

test('pictures that several lists load under one name are all there for the game to load', compiles, async () => {
  const list = (name, groups = []) => ({
      groups: [...groups, { name: 'later', keys: `${name}_png` }],
      resources: [{ name: `${name}_png`, type: 'image', url: `${name}.png` }]
    }),
    { out } = await begin(
      {
        ...small('5.4.1'),
        ...{ 'resource/dusk.png': paint(2, 2), 'resource/dawn.png': paint(2, 2) },
        'resource/default.res.json': list('dusk', [{ name: 'preload', keys: '' }]),
        'resource/more.res.json': list('dawn')
      },
      alone
    ),
    { GROUPS } = await import(pathToFileURL(path.join(out, 'src/data/pictures.ts')));
  assert.deepEqual(GROUPS.first.pictures, []);
  const later = Object.values(GROUPS).flatMap(one => one.pictures);
  assert.deepEqual(later.sort(), ['dawn_png', 'dusk_png']);
});

test('a game from before 5.4 lets a number begin a line of words, as its engine did', compiles, async () => {
  const rule = async version =>
      /neverFirst: (\/.*\/),/.exec((await begin(small(version), alone)).read('src/app/ui.ts'))?.[1],
    [older, newer] = await Promise.all(['5.3.10', '5.4.0'].map(rule));
  assert.equal(newer, undefined);
  const first = new RegExp(older.slice(1, -1));
  assert.deepEqual(
    ['1', 'a', ',', '。', ')'].map(sign => first.test(sign)),
    [false, false, true, true, true]
  );
});

test('each way to fill a window has its word, and one that Egret 7 does not know is told', compiles, async () => {
  const fill = async mode => {
    const { report } = await begin(small('5.4.1', { 'scale-mode': mode }), alone);
    return [report.stage[2], report.problems];
  };
  const [whole, wide, exact] = await Promise.all(['showAll', 'fixedHeight', 'exactFit'].map(fill));
  assert.deepEqual(
    [whole, wide],
    [
      ['contain', []],
      ['fixedHeight', []]
    ]
  );
  assert.equal(exact[0], 'contain');
  assert.match(exact[1].join(), /exactFit/);
});

test('a page that works out the size of the stage says it when it runs, and else that is told', compiles, async () => {
  const { 'index.html': page, ...without } = small('5.4.1'),
    computed = small('5.4.1', { 'content-width': "' + wide + '" }),
    /** What a study writes of the page that ran, or without one. */
    studied = settings => ({ study: { 'ledger.json': { ...alone.study['ledger.json'], page: settings } } });
  for (const files of [computed, without]) {
    const { stage, problems } = (await begin(files, studied({}))).report;
    assert.ok(stage.slice(0, 2).every(Number.isInteger));
    assert.match(problems.join(), /src\/stage\.ts/);
  }
  const { stage, problems } = (await begin(computed, studied({ 'content-width': '580', 'scale-mode': 'showAll' })))
    .report;
  // What the page says in plain words stays: another window may have made the script say something else.
  assert.deepEqual([stage, problems], [[580, 1280, 'fixedWidth'], []]);
});

test('the stage is drawn as often as in the original, and has the whole window of a mini game', compiles, async () => {
  const text = async more => (await begin(small('5.4.1', more), alone)).read('src/stage.ts'),
    [slow, usual] = await Promise.all([{ 'frame-rate': 30 }, { 'frame-rate': 60 }].map(text));
  assert.match(slow, /^ {2}frameRate: 30,$/m);
  assert.doesNotMatch(usual, /frameRate/);
  for (const one of [slow, usual]) assert.match(one, /^ {2}wholeWindow: true$/m);
});

// Break caught: the page that Wing exports reaches under a phone's notch and grows when a field is tapped, which that of
// the original did not, and it is dark at the edges of a game with a bright sky.
test('the page around the game has the viewport and the colour of the original', compiles, async () => {
  const files = small('5.4.1'),
    meta = '<meta content="width=device-width, initial-scale = 1; user-scalable=no,`${1}`" name=viewport>',
    begunWith = html => begin({ ...files, 'index.html': html }, alone),
    { out, read } = await begunWith(files['index.html'].replace('<body', `${meta}\n<body style="background: #8FD3E8"`)),
    bare = (await begunWith(files['index.html'])).read('src/stage.ts');
  const page = "export const PAGE = {\\n? *color: '(#\\w+)',\\n? *viewport: '([^']*)'\\n? *} as const;",
    said = text => new RegExp(page).exec(text)?.slice(1);
  assert.deepEqual(said(bare), ['#112233', '']);
  assert.deepEqual(said(read('src/stage.ts')), ['#8fd3e8', 'width=device-width,initial-scale=1,user-scalable=no']);

  const { dressPage } = await import(pathToFileURL(path.join(out, 'src/app/page.ts'))),
    before = Object.getOwnPropertyDescriptor(globalThis, 'document'),
    metas = { viewport: 'viewport-fit=cover', 'theme-color': '#0B141B' },
    show = document => {
      Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
      dressPage();
      return document;
    };
  try {
    const { body, documentElement } = show({
      head: {
        querySelector(asked) {
          const name = /^meta\[name="(.+)"\]$/.exec(asked)[1];
          return name in metas ? { setAttribute: (key, value) => key === 'content' && (metas[name] = value) } : null;
        }
      },
      body: { style: { background: '#0B141B' } },
      documentElement: { style: {} }
    });
    assert.deepEqual(metas, {
      viewport: 'width=device-width,initial-scale=1,user-scalable=no',
      'theme-color': '#8fd3e8'
    });
    assert.deepEqual([body.style.background, documentElement.style.background], ['#8fd3e8', '#8fd3e8']);
    // The page that a host of mini games stands in for has none of this.
    for (const none of [{}, { head: {} }, { head: { querySelector: () => null } }]) show(none);
  } finally {
    if (before) Object.defineProperty(globalThis, 'document', before);
    else delete globalThis.document;
  }
});

test('a game that turned its stage with the window still does, whatever the page called it', compiles, async () => {
  const turned = async orientation =>
    /orientation: '(\w+)'/.exec((await begin(small('5.4.1', { orientation }), alone)).read('src/stage.ts'))?.[1];
  assert.deepEqual(await Promise.all(['portrait', 'landscape ', 'landscapeFlipped', 'auto'].map(turned)), [
    'portrait',
    'landscape',
    'landscape',
    undefined
  ]);
});

test(
  'a button skin that only code names is one, without the words and the picture that stood in for others',
  compiles,
  async () => {
    const { read, report } = await begin(
        {
          ...small('5.4.1'),
          ...{ 'libs/modules/eui/eui.js': '', 'libs/modules/eui/eui.d.ts': project['libs/modules/eui/eui.d.ts'] },
          'src/Main.ts': `class Main extends eui.UILayer {
  private buy: eui.Button;
  dress(isCheap: boolean): void { this.buy.skinName = isCheap ? 'PlainChipSkin' : 'GoldChipSkin'; }
}
`,
          ...Object.fromEntries(
            ['Plain', 'Gold'].map(name => [
              `resource/${name}ChipSkin.exml`,
              exml(
                `${name}ChipSkin`,
                '<e:Rect width="100%" height="100%" fillColor="0x222222" fillColor.down="0x444444"/><e:Image id="iconDisplay" source="lamp_png"/><e:Label id="labelDisplay" text="Demo" left="30"/>',
                'states="up,down,disabled"'
              )
            ])
          ),
          'resource/lamp.png': paint(8, 8),
          'resource/default.res.json': {
            groups: [],
            resources: [{ name: 'lamp_png', type: 'image', url: 'lamp.png' }]
          }
        },
        alone
      ),
      texts = ['Plain', 'Gold'].map(name => read(`src/skins/resource/${name}Chip.ts`));
    assert.deepEqual(report.problems, []);
    for (const text of texts) {
      assert.match(text, /return \{ icon, label, show[ :}]/);
      assert.doesNotMatch(text, /Demo|lamp_png/);
    }
  }
);

test('words without a colour or a size have those that the game gave to all of its words', compiles, async () => {
  const files = code => ({
      ...small('5.4.1'),
      'src/Main.ts': `class Main extends egret.Sprite { begin() {
${code}
} }\n`,
      'resource/HomeSkin.exml': exml(
        'HomeSkin',
        '<e:Label id="plain" text="Plain"/><e:Label id="own" text="Own" textColor="0xff0000" size="20"/>'
      )
    }),
    look = async code => {
      const text = (await begin(files(code), alone)).read('src/skins/resource/Home.ts');
      return ['Plain', 'Own'].map(words => {
        const options = new RegExp(`ui\\.label\\(\\{[^}]*text: '${words}'[^}]*\\}`).exec(text)[0];
        return ['size', 'color'].map(name => new RegExp(`${name}: ([^,\\s}]+)`).exec(options)?.[1]?.toLowerCase());
      });
    };
  assert.deepEqual(await look('egret.TextField.default_textColor = 0x4B3A32; egret.TextField.default_size = 24;'), [
    ['24', '0x4b3a32'],
    ['20', '0xff0000']
  ]);
  // One that is only a remark says nothing.
  const [[size, colour]] = await look('// egret.TextField.default_textColor = 0x4B3A32;');
  assert.deepEqual([size, colour], [undefined, undefined]);
});

test('an interface of more pictures than a frame holds is told before anyone opens it', compiles, async () => {
  const told = async count => {
    const names = Array.from({ length: count }, (_, i) => `lamp${i}`);
    const { report } = await begin(
      {
        ...small('5.4.1'),
        ...Object.fromEntries(names.map(name => [`resource/${name}.png`, paint(1, 1)])),
        'resource/HomeSkin.exml': exml('HomeSkin', names.map(name => `<e:Image source="${name}_png"/>`).join('')),
        'resource/default.res.json': {
          groups: [],
          resources: names.map(name => ({ name: `${name}_png`, type: 'image', url: `${name}.png` }))
        }
      },
      alone
    );
    return report.problems.join();
  };
  const [many, few] = await Promise.all([65, 64].map(told));
  assert.match(many, /`src\/skins\/resource\/Home\.ts` \(65\)/);
  assert.equal(few, '');
});

test(
  'only the opening skin and its initial visible images suggest textures for the loading screen',
  compiles,
  async () => {
    const names = ['front', 'hidden', 'later', 'other', 'inside', 'day', 'off'];
    const { out } = await begin(
      {
        ...small('5.4.1'),
        ...Object.fromEntries(names.map((name, i) => [`resource/${name}.png`, paint(16 + i, 32)])),
        'resource/default.res.json': {
          groups: [{ name: 'preload', keys: names.map(name => name + '_png').join(',') }],
          resources: names.map(name => ({ name: name + '_png', type: 'image', url: name + '.png' }))
        },
        'resource/HomeSkin.exml': exml(
          'HomeSkin',
          `<e:Image source="front_png"/><e:Image source="front_png"/>
         <e:Group visible="false"><e:Image source="hidden_png"/></e:Group>
         <e:Image source="later_png" includeIn="night"/>
         <e:Image source="off_png" excludeFrom="day"/>
         <e:Group><e:Image source="inside_png"/></e:Group>
         <e:Image source="later_png" source.day="day_png"/>`,
          'states="day,night"'
        ),
        'resource/ShopSkin.exml': exml('ShopSkin', '<e:Image source="other_png"/>')
      },
      alone
    );
    const { FIRST_PICTURES, GROUPS } = await import(pathToFileURL(path.join(out, 'src/data/pictures.ts')));
    assert.equal(GROUPS.first.pictures.length, names.length);
    assert.deepEqual(FIRST_PICTURES, ['front_png', 'inside_png', 'day_png']);
    const hidden = await begin(
      {
        ...small('5.4.1'),
        'resource/HomeSkin.exml': exml(
          'HomeSkin',
          '<e:Image source="front_png"/>',
          'states="off,on" visible.off="false"'
        ),
        'resource/front.png': paint(12, 12),
        'resource/default.res.json': { groups: [], resources: [{ name: 'front_png', type: 'image', url: 'front.png' }] }
      },
      alone
    );
    const empty = await import(pathToFileURL(path.join(hidden.out, 'src/data/pictures.ts')));
    assert.deepEqual(empty.FIRST_PICTURES, []);
  }
);

/**
 * The sounds of the template with a mixer that writes down what it is told, or without one. `voices` are those that play,
 * and `finish` ends one of them. `leave` and `back` are what the player does, and `set` is a volume in the settings.
 */
async function openSounds(t, { hasMixer = true } = {}) {
  const dir = folder({
      'package.json': '{ "type": "module" }',
      'node_modules/@egret/2d/package.json': '{ "name": "@egret/2d", "type": "module", "exports": "./index.mjs" }',
      'node_modules/@egret/2d/index.mjs': 'export const createBrowserAudio = () => globalThis.madeAudio();\n',
      'src/kit/files.ts': "export const readFile = async (file: string) => file.replace('files/', '');\n",
      'src/app/away.ts':
        'export const whenAway = (scope: any, ...turns: (() => void)[]) => void Object.assign(scope, { turns });\n',
      'src/app/sound.ts': fs.readFileSync(
        new URL('../../tools/egret-migrate/rewrite/template/src/app/sound.ts', import.meta.url),
        'utf8'
      )
    }),
    log = [],
    voices = [],
    voice = {
      begin(name, more) {
        let finish;
        const one = { position: 0.5, ended: new Promise(resolve => (finish = resolve)), finish };
        for (const call of ['setVolume', 'pause', 'resume', 'stop'])
          one[call] = (...given) => {
            log.push([call, ...given]);
            if (call === 'stop') finish('stopped');
          };
        log.push([name, more]);
        voices.push(one);
        return one;
      }
    },
    mixer = {
      decode: async name => ({ name, duration: 2 }),
      stream: async file => ({ name: file, duration: 2, release() {} }),
      play: ({ name }, options) => voice.begin(`play ${name}`, options),
      playMusic: ({ name }, options) => voice.begin(`music ${name}`, options)
    };
  globalThis.madeAudio = () => {
    if (!hasMixer) throw new Error('There is no Web Audio.');
    return { mixer };
  };
  t.after(() => {
    delete globalThis.madeAudio;
    delete globalThis.Audio;
  });
  globalThis.Audio = class {
    constructor(file) {
      voices.push(this);
      log.push([`element ${file}`]);
    }
    play = async () => void log.push(['play']);
    pause = () => void log.push(['pause']);
  };
  const sound = await import(pathToFileURL(path.join(dir, 'src/app/sound.ts')).href),
    values = { sfx: 0.8, music: 1 },
    scope = { use: one => one };
  let changed;
  sound.openSound(
    { scope, sfx: { muted: false } },
    {
      asset: slot => (slot === 'none' ? undefined : `files/${slot}`),
      settings: { values, onChange: hear => (changed = hear) }
    }
  );
  return {
    ...{ ...sound, voices, leave: () => scope.turns[0](), back: () => scope.turns[1]() },
    set(name, value) {
      values[name] = value;
      changed();
    },
    /** What was told since the last time. */
    async told() {
      await new Promise(resolve => setImmediate(resolve));
      return log.splice(0);
    }
  };
}

// Break caught: an effect could only be begun. An agent had to rebuild this file for one that goes round until it is
// stopped, and for one whose end the game waits for.
test('an effect that the game holds follows the settings, rests while the player is away, and tells its end', async t => {
  const { startSound, playMusic, musicNow, voices, leave, back, set, told } = await openSounds(t),
    rain = startSound('rain', { volume: 0.5, loop: true });
  assert.deepEqual(await told(), [['play rain', { volume: 0.4, loop: true, whileSilent: 'start' }], ['resume']]);
  assert.equal(rain.position, 0.5);
  set('sfx', 0.5);
  rain.setVolume(1);
  assert.deepEqual(await told(), [
    ['setVolume', 0.25],
    ['setVolume', 0.5]
  ]);
  leave();
  back();
  rain.pause();
  leave();
  back();
  rain.resume();
  assert.deepEqual(await told(), [['pause'], ['resume'], ['pause'], ['pause'], ['pause'], ['resume']]);
  rain.stop();
  assert.equal(await rain.ended, false);
  leave();
  back();
  rain.setVolume(0.1);
  assert.deepEqual(await told(), [['stop']]);

  const coin = startSound('coin'),
    early = startSound('early');
  early.stop();
  assert.deepEqual(await told(), [['play coin', { volume: 0.5, loop: false, whileSilent: 'start' }], ['resume']]);
  voices.at(-1).finish('finished');
  assert.deepEqual([await coin.ended, await early.ended, await startSound('none').ended], [true, false, false]);

  // A piece that is played once can be asked for again after that.
  playMusic('win', 0.6, 0, false);
  assert.deepEqual(await told(), [['music win', { volume: 0.6, offset: 0, loop: false }], ['resume']]);
  assert.equal(musicNow(), 'win');
  voices.at(-1).finish('finished');
  await told();
  assert.equal(musicNow(), undefined);
});

test('an effect that the game holds is played by an element where the engine has no sound', async t => {
  const { startSound, voices, told } = await openSounds(t, { hasMixer: false }),
    [coin, rain] = [startSound('coin'), startSound('rain', { loop: true })];
  assert.deepEqual(
    (await told()).filter(([what]) => what.startsWith('element')),
    [['element files/coin'], ['element files/rain']]
  );
  assert.deepEqual(
    voices.map(one => [one.loop, one.volume]),
    [
      [false, 0.8],
      [true, 0.8]
    ]
  );
  voices[0].onended();
  rain.stop();
  assert.deepEqual([await coin.ended, await rain.ended, await told()], [true, false, [['pause']]]);
});

test('opening textures use only loaded pages, share uploads, and leave the rest for the draw', async () => {
  const { prepareFirstPictures } = await import('../../tools/egret-migrate/rewrite/template/src/app/first-pictures.ts');
  const lease = id => ({ value: { imageData: { id } } });
  const a = lease('a'),
    b = lease('b');
  const pages = { a, b, second: { value: { imageData: a.value.imageData } } };
  const seen = [];
  const ui = { pictures: { art: key => pages[key] } };
  const game = {
    browser: {
      async prepareTextures([page]) {
        seen.push(page);
        return page !== b;
      }
    }
  };
  await prepareFirstPictures(game, ui, []);
  await prepareFirstPictures(game, ui, ['missing', 'a', 'second', 'b', 'a']);
  assert.deepEqual(seen, [a, b]);
  const c = lease('c');
  pages.c = c;
  seen.length = 0;
  await prepareFirstPictures(game, ui, ['b', 'c']);
  assert.deepEqual(seen, [b]);
  seen.length = 0;
  for (let i = 0; i < 12; ++i) pages['page' + i] = lease(i);
  await prepareFirstPictures(
    game,
    ui,
    Object.keys(pages).filter(key => key.startsWith('page'))
  );
  assert.equal(seen.length, 4);
  await prepareFirstPictures({ browser: {} }, ui, ['a']);
  await prepareFirstPictures(
    {
      browser: {
        prepareTextures: async () => {
          throw Error('context lost');
        }
      }
    },
    ui,
    ['a']
  );
});

test('what a group of the game loads includes its sounds, but no music', compiles, async () => {
  const { out } = await stall(),
    { GROUPS } = await import(pathToFileURL(path.join(out, 'src/data/pictures.ts')));
  assert.deepEqual([GROUPS.first?.sounds ?? [], GROUPS.later.sounds], [[], ['ring_mp3']]);
});

test(
  'borders that the code gives a picture hold wherever it is shown, and those that it only computes are told',
  compiles,
  async () => {
    const names = ['paper_png', 'sign_png'],
      { report, read, json, out } = await begin(
        {
          ...small('5.4.1'),
          'src/Main.ts': `class Main extends egret.Sprite {
  open(size: number) {
    const paper = this.show('paper_png');
    paper.scale9Grid = new egret.Rectangle(4, 5, 6, 7);
    this.show('sign_png').scale9Grid = new egret.Rectangle(size, size, 2, 2);
  }
  show(name: string): any { return new egret.Bitmap(RES.getRes(name)); }
}
`,
          ...Object.fromEntries(names.map(name => [`resource/${name.replace('_', '.')}`, paint(20, 16)])),
          'resource/default.res.json': {
            groups: [],
            resources: names.map(name => ({ name, type: 'image', url: name.replace('_', '.') }))
          }
        },
        alone
      ),
      { SLICES } = await import(pathToFileURL(path.join(out, 'src/data/pictures.ts')));
    assert.deepEqual(SLICES, { paper_png: [4, 5, 10, 4] });
    const [paper, sign] = names.map(name => json('slots.json').slots.find(one => one.id === name).prompt);
    assert.match(paper, / 4, 5, 10, 4 from the left, top, right and bottom\.$/);
    assert.ok(!sign.includes('borders'));
    assert.equal(report.problems.length, 1);
    assert.match(report.problems[0], /`src\/Main\.ts:5` `new egret\.Rectangle\(size, size, 2, 2\)`/);
    assert.match(read('design.md'), /^- .*`src\/Main\.ts:5`/m);
  }
);

test('what the loading screen did goes on in the one that the new project has', compiles, async () => {
  const files = {
      ...small('5.4.1'),
      'src/LoadingUI.ts': `class LoadingUI extends egret.Sprite {
  onProgress(now: number, all: number) { this.addChild(new egret.TextField()).text = now + '/' + all; }
}
`
    },
    study = { 'ledger.json': { ...ledger, units: [...units.slice(0, 1), unit('LoadingUI', 'view', [])], skins: [] } },
    { read, out } = await begin(files, { study });
  assert.match(
    read('design.md'),
    /^\| `src\/scenes\/loading\.ts` \| LoadingUI \(`design\/original\/src\/LoadingUI\.ts`\) \|/m
  );
  assert.ok(fs.existsSync(path.join(out, 'src/scenes/loading.ts')));
});

test('radio buttons that the code puts into groups of their own are told where no skin says so', compiles, async () => {
  const files = code => ({
    ...small('5.4.1'),
    'src/Main.ts': `class Main extends egret.Sprite { choose(one: any) { ${code} } }\n`,
    'resource/HomeSkin.exml': exml('HomeSkin', '<e:RadioButton id="one"/><e:RadioButton id="two"/>')
  });
  const [told, quiet] = await Promise.all(
    ["one.groupName = 'pace';", 'one.selected = true;'].map(code => begin(files(code), alone))
  );
  assert.match(told.report.problems.join(), /`src\/skins\/resource\/Home\.ts`/);
  assert.deepEqual(quiet.report.problems, []);
});

test(
  'what `study` finds in a game is what `rewrite` begins from, also where the game could not be run',
  compiles,
  async () => {
    // Without its engine the game does not run, so no browser is opened.
    const { 'libs/modules/egret/egret.js': engine, 'libs/modules/egret/egret.web.js': web, ...files } = project,
      source = folder(files),
      study = path.join(folder(), 'study'),
      { status, problems } = await studyProject({ source, out: study, typescript: compiler });
    assert.deepEqual([status, problems], ['incomplete', []]);
    const out = path.join(folder(), 'stall'),
      report = await beginRewrite({ source, study, out, typescript: compiler, engineVersion: '7.5.0' });
    assert.deepEqual(report.modules.kept, ['src/Purse.ts', 'src/rules.ts']);
    assert.equal(report.controls, 1);
    const entries = JSON.parse(fs.readFileSync(path.join(out, 'design/ledger.json'), 'utf8')).units,
      things = Object.values(entries['src/StallView.ts'].does);
    assert.ok(things.length >= 2);
    for (const one of things) assert.deepEqual([typeof one.what, one.status], ['string', '']);
    assert.equal(entries['src/rules.ts'].status, 'done');
  }
);

// Break caught: whoever had made the folder for the new project beforehand, and stood in it, had to name another one.
test('an empty folder takes the new project, and is there and empty when nothing came of it', compiles, async () => {
  const source = folder(small('5.4.1')),
    study = folder({ 'ledger.json': alone.study['ledger.json'] }),
    // What goes wrong here does so when a few files are written already.
    broken = folder({ 'ledger.json': alone.study['ledger.json'], 'shaders.json': '{' }),
    made = folder(),
    away = path.join(folder(), 'new');
  for (const out of [made, away])
    await assert.rejects(beginRewrite({ source, study: broken, out, typescript: compiler }), SyntaxError);
  assert.deepEqual([fs.readdirSync(made), fs.existsSync(away)], [[], false]);
  await beginRewrite({ source, study, out: made, typescript: compiler });
  assert.ok(fs.existsSync(path.join(made, 'wing.project.json')));
});

test('a folder that is there already is left alone, and what cannot be begun from is refused with its reason', async () => {
  const source = folder(small('5.4.1')),
    study = folder({ 'ledger.json': alone.study['ledger.json'] }),
    out = () => path.join(folder(), 'new'),
    there = folder({ 'mine.txt': 'my own work' });
  await assert.rejects(beginRewrite({ source, study, out: there }), { code: 'REWRITE_OUTPUT' });
  assert.deepEqual(fs.readdirSync(there), ['mine.txt']);
  await assert.rejects(beginRewrite({ source, study: folder(), out: out() }), { code: 'REWRITE_INPUT' });
  // A published build holds no sources to read.
  const build = folder({
      'index.html': pages(),
      'manifest.json': { initial: ['js/egret.min.js'], game: ['js/main.min.js'] },
      'js/egret.min.js': '',
      'js/main.min.js': ''
    }),
    away = out();
  await assert.rejects(beginRewrite({ source: build, study, out: away }), { code: 'REWRITE_INPUT' });
  // The folder of the old game stays as it is, also where a link leads into it.
  const inside = { code: 'REWRITE_OUTPUT', message: 'Write the output outside the project.' },
    link = path.join(folder(), 'link');
  await assert.rejects(beginRewrite({ source, study, out: path.join(source, 'deep/new') }), inside);
  fs.symlinkSync(source, link, 'junction');
  await assert.rejects(beginRewrite({ source, study, out: path.join(link, 'new') }), inside);
  assert.deepEqual(
    ['deep', 'new'].filter(name => fs.existsSync(path.join(source, name))),
    []
  );
  await assert.rejects(beginRewrite({ source, study, out: away, typescript: path.join(source, 'none') }), {
    code: 'REWRITE_TYPESCRIPT'
  });
  assert.equal(fs.existsSync(away), false);
});

test('the study of another game is refused, and one from before the sources changed is taken', compiles, async () => {
  const source = folder(small('5.4.1')),
    // The project has `src/Main.ts` alone.
    studyOf = names =>
      folder({
        'ledger.json': { ...ledger, skins: [], units: names.map(name => ({ ...units[0], file: `src/${name}.ts` })) }
      }),
    out = path.join(folder(), 'new');
  await assert.rejects(beginRewrite({ source, study: studyOf(['Main', 'Shop', 'Hero']), out }), error => {
    assert.equal(error.code, 'REWRITE_INPUT');
    assert.match(
      error.message,
      /of another game: --source holds 1 of the 3 files that it tells of\. Run `egret-migrate study --source /
    );
    return true;
  });
  assert.equal(fs.existsSync(out), false);
  await beginRewrite({ source, study: studyOf(['Main', 'Shop']), out });
  assert.ok(fs.existsSync(path.join(out, 'design.md')));
});

let kits;
/** The kit that every new project is given, on the engine of this repository. */
const kit = () =>
  (kits ??= (async () => {
    const modules = workspaceModules(root),
      entries = ['@egret/engine', '@egret/engine/bitmapfont'].map(name => pathToFileURL(modules.get(name)).href),
      dir = folder({
        'node_modules/@egret/2d/package.json': { type: 'module', exports: './index.js' },
        'node_modules/@egret/2d/index.js': entries.map(file => `export * from '${file}';\n`).join('')
      }),
      load = file => import(pathToFileURL(path.join(dir, file)).href);
    fs.cpSync(path.join(root, 'tools/egret-migrate/rewrite/kit'), path.join(dir, 'kit'), { recursive: true });
    // Motion reads a page clock of this file's own. It goes on with the frames, as the clock of a real page does.
    const motion = path.join(dir, 'kit/motion.ts');
    fs.writeFileSync(
      path.join(dir, 'kit/page-clock.mjs'),
      'export const page = { now: 0 };\nexport const performance = { now: () => page.now };\n'
    );
    fs.writeFileSync(motion, `import { performance } from './page-clock.mjs';\n${fs.readFileSync(motion, 'utf8')}`);
    const [egret, ...files] = await Promise.all(
      [
        'node_modules/@egret/2d/index.js',
        'kit/page-clock.mjs',
        ...['motion', 'picture', 'effects', 'frames', 'shared-canvas'].map(name => `kit/${name}.ts`)
      ].map(load)
    );
    /** Another copy of a file, with a state of its own. */
    const anew = file => import(`${pathToFileURL(path.join(dir, file)).href}?anew`);
    return Object.assign({ egret, anew }, ...files);
  })());
/** A game that has a stage and a clock and little else: `frames(10)` lets half a second pass. */
async function kitGame(t) {
  const { egret, page } = await kit(),
    engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    { assets, stage } = engine,
    images = egret.createAssetType('image', egret.isTexture),
    paper = () => egret.createImageData2D({ width: 40, height: 10, pixels: new Uint8Array(1600).fill(255) }),
    add = (parent, name) => Object.assign(parent.addChild(new egret.Sprite()), { name }),
    game = {
      ...{ engine, scope, ui: add(stage, 'ui') },
      ...{ browser: { stage, loadTexture: file => assets.acquire(egret.createAssetRef(images, file)) } },
      get time() {
        return engine.clock.elapsedSeconds;
      }
    };
  t.after(async () => {
    scope.dispose();
    await engine.dispose();
  });
  assets.register(images, { load: async () => egret.createTexture(paper()), dispose: texture => texture.dispose() });
  let at = 0;
  const frames = count => {
    for (let i = 0; i < count; i++) {
      page.now += 1000 / 20;
      engine.advanceTime((at += 1 / 20));
    }
  };
  engine.advanceTime(0);
  return { egret, game, stage, frames, add };
}
/** That game on a page that notes what is seen: the names of what the last frame showed, and those on each photograph. */
async function kitPage(t) {
  const made = await kitGame(t),
    { game, stage } = made,
    canvas = { width: 40, height: 40, seen: [] },
    seenOf = (node, over = 1) => {
      const alpha = node.visible ? node.alpha * over : 0,
        inner = Array.from({ length: node.numChildren }, (_, i) => node.getChildAt(i));
      return alpha > 0 ? [node.name, ...inner.flatMap(one => seenOf(one, alpha))].filter(Boolean) : [];
    },
    createElement = () => {
      const photo = { seen: [] };
      return Object.assign(photo, { getContext: () => ({ drawImage: ({ seen }) => photo.seen.push(...seen) }) });
    },
    page = Object.getOwnPropertyDescriptor(globalThis, 'document');
  let frames = 0,
    waiting = 0;
  Object.assign(game, { canvas });
  Object.assign(game.browser, {
    ...{ frame: { width: 40, height: 40 }, loop: { state: 'stopped', stop() {}, start() {} } },
    ...{ host: { whenIdle: async () => void (waiting = 0) } },
    getStartupTiming: () => ({ firstSubmitMs: frames || undefined }),
    drawFrame() {
      // A card takes two frames that it has not drawn yet, and no third one.
      if (++waiting > 2) throw new Error('The card is busy.');
      frames++;
      canvas.seen = seenOf(stage);
      return {};
    }
  });
  t.after(() => (page ? Object.defineProperty(globalThis, 'document', page) : delete globalThis.document));
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement } });
  // While the game is set up, nobody sees anything yet.
  made.frames(1);
  return made;
}

test('a timer without a count, or with a count of 0, does not end, as in Egret 5', async t => {
  const { repeat } = await kit(),
    { game, frames } = await kitGame(t),
    calls = [undefined, 0, 3].map(times => {
      const heard = [];
      repeat(game, { seconds: 0.05, times, call: count => heard.push(count) });
      return heard;
    });
  frames(10);
  assert.deepEqual(
    calls.map(heard => heard.length),
    [10, 10, 3]
  );
});

test('a clip that is not told how often plays as often as it was told before, and else once, as in Egret 5', async t => {
  const { clip } = await kit(),
    { game, frames } = await kitGame(t),
    part = x => ({ x, y: 0, w: 10, h: 10 }),
    file = {
      mc: { boom: { frameRate: 20, frames: ['a', 'b'].map(res => ({ res })) } },
      res: { a: part(0), b: part(10) }
    },
    art = await game.browser.loadTexture('boom.png'),
    heard = [],
    boom = clip(game, { file, name: 'boom', art, onEnd: () => heard.push('end'), onLap: () => heard.push('lap') }),
    played = (...given) => {
      heard.length = 0;
      boom.play(...given);
      frames(6);
      return heard.join(' ');
    };
  assert.deepEqual([played(), played(1), played(1, 2)], ['end', 'end', 'lap end']);
  // What goes round for ever still does after it was halted.
  assert.deepEqual([played(1, -1), (boom.stop(), played())], ['lap lap lap', 'lap lap lap']);
});

test('a thing that is removed while its motion moves it is left alone from then on, and the game goes on', async t => {
  const { move } = await kit(),
    { game, stage, frames, add } = await kitGame(t),
    [lamp, moth] = ['lamp', 'moth'].map(name => add(stage, name)),
    seen = [];
  move(game, moth, [{ to: { x: 50 }, seconds: 0.25 }]);
  move(game, lamp, [{ to: { x: 100 }, seconds: 0.1 }, { set: { alpha: 0.5 } }, { call: () => seen.push('late') }], {
    onChange: () => {
      seen.push(lamp.x);
      if (lamp.x === 100) lamp.dispose();
    }
  });
  frames(5);
  assert.deepEqual([seen, moth.x], [[50, 100], 50]);
});

test('pictures that are loaded twice at a time, or called by their addresses, are all there', async t => {
  const { loadPictures } = await kit(),
    { game } = await kitGame(t),
    files = { lamp: 'lamp.png', oil: 'oil.png' },
    loaded = await Promise.all([files, files, { 'moth.png': 'moth.png' }].map(set => loadPictures(game, set)));
  assert.deepEqual(
    loaded.map(art => Object.entries(art).map(([name, { value }]) => [name, value.width, value.height])),
    [
      [
        ['lamp', 40, 10],
        ['oil', 40, 10]
      ],
      [
        ['lamp', 40, 10],
        ['oil', 40, 10]
      ],
      [['moth.png', 40, 10]]
    ]
  );
});

test('a photograph shows what it is asked for, also a whole layer, and what is hidden or faded', async t => {
  const { photograph } = await kit(),
    { game, add } = await kitPage(t),
    box = add(game.ui, 'box'),
    take = async node => (await photograph(game, node, { width: 10, height: 10 })).seen;
  add(box, 'lamp');
  add(game.ui, 'sign');
  assert.deepEqual(await take(box), ['box', 'lamp']);
  assert.deepEqual(await take(game.ui), ['ui', 'box', 'lamp', 'sign']);
  box.alpha = 0;
  assert.deepEqual(await take(box), ['box', 'lamp']);
  Object.assign(box, { alpha: 0.5, visible: false });
  assert.deepEqual(await take(box), ['box', 'lamp']);
  // The player sees nothing of that: what was hidden is so again.
  assert.deepEqual([box.alpha, box.visible, game.canvas.seen], [0.5, false, ['ui', 'sign']]);
});

test('a photograph with a density of its own may be the first thing that a game draws', async t => {
  const { photograph } = await kit(),
    { game, add } = await kitPage(t),
    lamp = add(game.ui, 'lamp');
  assert.deepEqual((await photograph(game, lamp, { width: 10, height: 10, density: 2 })).seen, ['lamp']);
});

// Break caught: on a tablet the ground behind the window with the result was sharper than in the original. An agent had it
// blurred as it was taken, at half a pixel to a unit. The engine blurs by whole units, and made 3 pixels of what is 4.
test('a photograph is blurred as it is taken, as much on a screen of any density, and nothing runs in from beside it', async t => {
  const { photograph } = await kit(),
    { game, stage, add } = await kitPage(t),
    box = add(game.ui, 'box'),
    draw = game.browser.drawFrame,
    part = { x: 2, y: 1, width: 10, height: 20 };
  let taken;
  game.browser.drawFrame = (...given) => {
    const holder = stage.getChildAt(stage.numChildren - 1);
    if (!game.ui.visible) {
      const sheet = holder.getChildAt(0);
      taken = {
        units: holder.renderEffect.blurRadius,
        scale: holder.scaleX,
        clip: { ...sheet.clipRect },
        inside: sheet.getChildAt(0)
      };
    }
    return draw(...given);
  };
  for (const [screen, shot, units, density] of [
    [1, { density: 0.5, blur: 8 }, 4, 0.5],
    [2, { density: 0.5, blur: 8 }, 2, 0.5],
    // Three pixels are the least that a unit has there, and at half a pixel to a unit they were 6 units, not 8.
    [3, { density: 0.5, blur: 8 }, 1, 3 / 8],
    [3, { blur: 4 }, 4, 3],
    [3, { blur: 20 }, 5, 15 / 20]
  ]) {
    Object.assign(game.canvas, { width: 40 * screen, height: 40 * screen });
    // Its density is measured once for every game.
    const { width, height } = await photograph({ ...game }, box, { ...part, ...shot });
    assert.deepEqual(
      [width, height],
      [10, 20].map(side => Math.ceil(side * density))
    );
    assert.deepEqual(taken, { units, scale: density / screen, clip: part, inside: box });
    // What the engine makes of it is what was asked for.
    assert.equal(Math.min(16, Math.ceil(units * screen)) / density, shot.blur);
    assert.deepEqual([box.parent, box.renderEffect], [game.ui, undefined]);
  }
});

// Break caught: a scene had a glow on a part of it, and the ground behind the window over it was taken sharp. The blur of a
// photograph is the largest effect of all, so it was the first to go. The frame that held too much was counted as one of
// the game besides, and the scene lost its glow as well.
test('a photograph that holds too much is taken with fewer pixels and as blurred, and the game keeps its effects', async t => {
  const { photograph, watchFrames, spareFrame } = await kit(),
    { game, stage, add } = await kitPage(t),
    scene = add(game.ui, 'scene'),
    /** The blur of each photograph that was tried, whether the panel and the fog had their light, and whether it was drawn. */
    taken = [];
  let refusedFrames = 0;
  const part = (name, height) => {
      const one = add(scene, name);
      one.graphics.beginFill(0xffffff).drawRect(0, 0, 40, height).endFill();
      return one;
    },
    panel = part('panel', 12),
    fog = part('fog', 40),
    shine = { glow: { color: 0xffcc66, blur: 4, strength: 1 } };
  panel.renderEffect = shine;
  Object.assign(game.browser, {
    getFrameUsage: () => ({ refusedFrames }),
    drawFrame({ clearAlpha }) {
      const holder = stage.getChildAt(stage.numChildren - 1),
        isPhoto = clearAlpha === 0,
        worn = [isPhoto && holder.renderEffect && 1, panel.renderEffect && 0.3, fog.renderEffect && 1],
        // Each takes as much as it is large, and all of them may take little more than the canvas.
        held = worn.reduce((sum, one) => sum + (one || 0), 0) * (isPhoto ? holder.scaleX ** 2 : 1),
        isDrawn = !stage.visible || !scene.visible || held < 1.2;
      if (isPhoto) taken.push([holder.renderEffect?.blurRadius, ...worn.slice(1).map(Boolean), isDrawn]);
      if (!isDrawn) refusedFrames++;
      return isDrawn ? {} : undefined;
    }
  });
  watchFrames(game);
  const blurred = await photograph(game, scene, { width: 40, height: 40, blur: 8 });
  assert.deepEqual(taken, [
    [8, true, false, false],
    [7, true, false, true]
  ]);
  // Seven pixels are as much of it as eight are of the larger one.
  assert.deepEqual([blurred.width, blurred.height], [35, 35]);
  spareFrame();
  assert.ok(panel.renderEffect, 'the game has drawn all of its own frames');

  // One that is not blurred goes without the largest effects of what it shows, as every frame would. The player does not
  // see this scene.
  taken.length = 0;
  fog.renderEffect = shine;
  scene.visible = false;
  const sharp = await photograph(game, scene, { width: 40, height: 40 });
  assert.deepEqual(taken, [
    [undefined, true, true, false],
    [undefined, true, false, true]
  ]);
  spareFrame();
  assert.deepEqual([sharp.width, ...[panel, fog].map(one => one.renderEffect?.glow.color)], [40, 0xffcc66, 0xffcc66]);

  // The least blur that there is cannot be taken with fewer pixels. It stays, and what is in the picture gives way.
  taken.length = 0;
  await photograph(game, scene, { width: 40, height: 40, blur: 1 });
  assert.deepEqual(taken.at(-1), [1, false, false, true]);
});

test('an installed game paints its photograph itself, and shows and stops nothing for it', async t => {
  const { photograph } = await kit(),
    { game, stage, add } = await kitPage(t),
    box = add(game.ui, 'box'),
    asked = [],
    { canvas, browser } = game,
    photo = {},
    refuse = () => assert.fail('the page way');
  Object.assign(browser, {
    drawFrame: refuse,
    loop: { state: 'running', stop: refuse, start: refuse },
    getStartupTiming: () => ({ firstSubmitMs: 0 })
  });
  add(game.ui, 'sign');
  Object.assign(box, { x: 30, scaleX: 2, visible: false });
  canvas.photograph = async size => {
    const names = Array.from({ length: stage.numChildren }, (_, i) => stage.getChildAt(i)).filter(one => one.visible),
      { x, y, scaleX, numChildren } = names[0];
    asked.push({
      size,
      x,
      y,
      scaleX,
      numChildren,
      node: names[0].getChildAt(0).name,
      seen: names[0].getChildAt(0).visible
    });
    return photo;
  };
  assert.equal(await photograph(game, box, { x: 5, y: 2, width: 10.2, height: 10, density: 2 }), photo);
  assert.deepEqual(asked, [
    { size: { width: 21, height: 20, density: 1 }, x: -10, y: -4, scaleX: 2, numChildren: 1, node: 'box', seen: true }
  ]);
  assert.deepEqual(
    [box.parent, box.x, box.scaleX, box.visible, game.ui.getChildIndex(box)],
    [game.ui, 30, 2, false, 0]
  );
  // What has gone in the meantime is refused, as in a page.
  const late = photograph(game, box, { width: 10, height: 10 });
  box.dispose();
  await assert.rejects(late, /disposed/);
  assert.equal(asked.length, 1);
});

test('what is removed before its photograph is taken leaves the screen as it was', async t => {
  const { photograph } = await kit(),
    { game, stage, add } = await kitPage(t),
    lamp = add(game.ui, 'lamp'),
    photo = photograph(game, lamp, { width: 10, height: 10 });
  add(stage, 'sky');
  lamp.dispose();
  await assert.rejects(photo);
  // The stage itself cannot be taken, and is left as it was too.
  await assert.rejects(photograph(game, stage, { width: 10, height: 10 }));
  game.browser.drawFrame();
  assert.deepEqual(game.canvas.seen, ['ui', 'sky']);
});

test('a part of an interface keeps to its box after a photograph', async t => {
  const { photograph } = await kit(),
    { egret, game } = await kitPage(t);
  /** As the parts of `createSkinUi`, it forgets how it stood in its box when it is told where it stands. */
  class Part extends egret.Sprite {
    spot = { centerX: 0 };
    get x() {
      return super.x;
    }
    set x(x) {
      super.x = x;
      this.spot = { x };
    }
  }
  const part = game.ui.addChild(new Part());
  await photograph(game, part, { width: 10, height: 10 });
  assert.deepEqual(part.spot, { centerX: 0 });
});

test('what was changed in the editor reaches the parts of a view also when the code has removed one of them', async t => {
  const { game, add } = await kitGame(t),
    { letWingEdit } = await import('../../tools/egret-migrate/rewrite/template/src/app/editable.ts'),
    view = add(game.ui, 'Shop'),
    parts = Object.fromEntries(['banner', 'coins', 'btnClose'].map(name => [name, add(view, name)])),
    changed = [];
  letWingEdit(
    {
      // It writes what was changed on the part, which a part that is gone refuses.
      tag(part, { id }) {
        part.x = 20;
        changed.push(id);
      }
    },
    view,
    parts
  );
  parts.banner.dispose();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(changed, ['Shop-coins', 'Shop-btnClose']);
});

/**
 * A WebGL 2 context in the hands of an engine: nothing in it is as a new one has it, so what is not put back is seen. Its
 * names stand for themselves. It draws nothing, keeps what each drawing had, and refuses a call that it does not know.
 */
function heldContext() {
  const state = Object.fromEntries(
      [
        ['CURRENT_PROGRAM', 'its program'],
        ['VERTEX_ARRAY_BINDING', 'its corners'],
        ['DRAW_FRAMEBUFFER_BINDING', 'its frame'],
        ['PIXEL_UNPACK_BUFFER_BINDING', 'its pixels'],
        ['TEXTURE0 TEXTURE_BINDING_2D', 'its picture'],
        ['TEXTURE0 SAMPLER_BINDING', 'its sampler'],
        ['TEXTURE5 TEXTURE_BINDING_2D', 'its page'],
        ['ACTIVE_TEXTURE', 'TEXTURE5'],
        ['VIEWPORT', [1, 2, 3, 4]],
        ['COLOR_WRITEMASK', [true, false, true, false]],
        ['BLEND_EQUATION_RGB BLEND_EQUATION_ALPHA', 'FUNC_SUBTRACT', 'MAX'],
        ['BLEND_SRC_RGB BLEND_DST_RGB BLEND_SRC_ALPHA BLEND_DST_ALPHA', 'SRC_COLOR', 'DST_COLOR', 'ZERO', 'SRC_ALPHA'],
        ['BLEND CULL_FACE DEPTH_TEST SCISSOR_TEST STENCIL_TEST', false, true, true, true, true],
        ['UNPACK_FLIP_Y_WEBGL UNPACK_PREMULTIPLY_ALPHA_WEBGL', true, false],
        ['UNPACK_ROW_LENGTH UNPACK_SKIP_PIXELS UNPACK_SKIP_ROWS', 7, 2, 3]
      ].flatMap(([names, ...values]) =>
        values.length === 1 ? [[names, values[0]]] : names.split(' ').map((name, i) => [name, values[i]])
      )
    ),
    [drawn, alive, given] = [[], new Set(), {}],
    context = { gl: undefined, drawn, alive, state, calls: 0, lost: false, refuses: false };
  let upload;
  const set = (names, ...values) => names.split(' ').forEach((name, i) => (state[name] = values[i])),
    unitOf = name => (/^TEXTURE_BINDING_2D$|^SAMPLER_BINDING$/.test(name) ? `${state.ACTIVE_TEXTURE} ${name}` : name),
    make = kind => {
      const one = { kind };
      alive.add(one);
      return one;
    },
    methods = {
      getParameter: name => state[unitOf(name)],
      isEnabled: name => state[name],
      enable: name => set(name, true),
      disable: name => set(name, false),
      pixelStorei: (name, value) => set(name, typeof state[name] === 'boolean' ? Boolean(value) : value),
      useProgram: one => set('CURRENT_PROGRAM', one),
      bindVertexArray: one => set('VERTEX_ARRAY_BINDING', one),
      bindFramebuffer: (target, one) => set(`${target}_BINDING`, one),
      bindBuffer: (target, one) => set(`${target}_BINDING`, one),
      activeTexture: unit => set('ACTIVE_TEXTURE', unit),
      bindTexture: (_, one) => void (state[unitOf('TEXTURE_BINDING_2D')] = one),
      bindSampler: (unit, one) => void (state[`TEXTURE${unit} SAMPLER_BINDING`] = one),
      viewport: (...box) => set('VIEWPORT', box),
      colorMask: (...all) => set('COLOR_WRITEMASK', all),
      blendFunc: (from, to) => methods.blendFuncSeparate(from, to, from, to),
      blendFuncSeparate: (...all) => set('BLEND_SRC_RGB BLEND_DST_RGB BLEND_SRC_ALPHA BLEND_DST_ALPHA', ...all),
      blendEquation: sum => methods.blendEquationSeparate(sum, sum),
      blendEquationSeparate: (...all) => set('BLEND_EQUATION_RGB BLEND_EQUATION_ALPHA', ...all),
      isProgram: one => alive.has(one),
      getProgramParameter: () => true,
      getUniformLocation: (_, name) => name,
      // A matrix that is turned round has zeros below zero.
      uniformMatrix3fv: (name, _, all) => void (given[name] = [...all].map(one => one + 0)),
      texImage2D(...all) {
        if (context.refuses) throw new Error('The platform refuses it.');
        upload = { source: all.at(-1), ...state };
      },
      drawArrays: () => void drawn.push({ upload, given: { ...given }, held: { ...state } }),
      getError: () => 'NO_ERROR',
      isContextLost: () => context.lost
    };
  for (const name of ['shaderSource', 'compileShader', 'attachShader', 'linkProgram', 'texParameteri'])
    methods[name] = () => {};
  for (const name of ['uniform1i', 'uniform1f', 'uniform2f', 'uniform4f'])
    methods[name] = (place, ...all) => void (given[place] = all);
  for (const kind of ['Program', 'Shader', 'Texture', 'VertexArray']) {
    methods[`create${kind}`] = () => make(kind);
    methods[`delete${kind}`] = one => void alive.delete(one);
  }
  context.gl = new Proxy(
    { drawingBufferWidth: 80, drawingBufferHeight: 40 },
    {
      get(sizes, name) {
        if (name in sizes) return sizes[name];
        if (/^[A-Z][A-Z0-9_]+$/.test(name)) return name;
        if (!(name in methods)) throw new Error(`This context knows no ${String(name)}.`);
        if (name !== 'isContextLost') context.calls++;
        return methods[name];
      }
    }
  );
  return context;
}
/** Makes what stands on the stage a part of an interface, as far as a board asks: its box, and what ends with it. */
function asPart(node, width, height) {
  const ends = [];
  return Object.assign(node, {
    area: { width, height },
    isShown: true,
    own: end => void ends.push(end),
    endOf: () => ends.forEach(end => end())
  });
}

test('the ranking of friends is drawn after a frame of the engine alone, and WebGL is then as the engine left it', async t => {
  const { drawSharedCanvas, showSharedCanvas } = await kit(),
    { game, stage, add } = await kitGame(t),
    context = heldContext(),
    { gl, drawn, state, alive } = context,
    before = structuredClone(state),
    outer = add(stage, 'panel'),
    box = asPart(add(outer, 'board'), 10, 6),
    close = asPart(add(outer, 'close'), 4, 4),
    // Whoever asks this canvas for anything but its size reads it.
    canvas = new Proxy(
      { width: 100, height: 60 },
      {
        get(sizes, name) {
          if (!(name in sizes)) throw new Error(`Nobody may ask the shared canvas for its ${String(name)}.`);
          return sizes[name];
        },
        set(_, name) {
          throw new Error(`A canvas that the game gives keeps its ${String(name)}.`);
        }
      }
    ),
    frame = outcome => {
      const already = drawn.length;
      drawSharedCanvas({ outcome });
      assert.deepEqual(state, before, outcome);
      return drawn.length - already;
    };
  Object.assign(game, { canvas: { width: 80, height: 40, getContext: kind => (kind === 'webgl2' ? gl : null) } });
  Object.assign(game.browser, {
    backend: 'webgl2',
    frame: { width: 40, height: 20 },
    loop: { snapshot: () => ({ frames: 0 }) },
    getStartupTiming: () => ({ firstSubmitMs: 1 })
  });
  Object.assign(outer, { x: 4, y: 2, scaleX: 2, scaleY: 2, alpha: 0.5 });
  Object.assign(box, { x: 1, alpha: 0.5 });
  const board = showSharedCanvas(game, { in: box, canvas, free: [{ part: close, radius: 9 }] });
  // Without a frame of the engine the canvas is empty, and nothing in WebGL is even asked for.
  for (const outcome of ['retained', 'backpressure', 'refused', 'retry', 'interrupted', 'failed'])
    assert.equal(frame(outcome), 0, outcome);
  assert.equal(context.calls, 0);
  assert.equal(frame('submitted'), 1);
  const [{ upload, given, held }] = drawn;
  assert.equal(upload.source, canvas);
  // From its first row on, with colours that are multiplied by their alpha, onto the screen and over what is there.
  assert.deepEqual(
    [upload.UNPACK_FLIP_Y_WEBGL, upload.UNPACK_PREMULTIPLY_ALPHA_WEBGL, upload.PIXEL_UNPACK_BUFFER_BINDING],
    [false, true, null]
  );
  assert.deepEqual([upload.UNPACK_ROW_LENGTH, upload.UNPACK_SKIP_PIXELS, upload.UNPACK_SKIP_ROWS], [0, 0, 0]);
  assert.deepEqual(
    [held.DRAW_FRAMEBUFFER_BINDING, held.VIEWPORT, held.COLOR_WRITEMASK],
    [null, [0, 0, 80, 40], [true, true, true, true]]
  );
  assert.deepEqual(
    [held.BLEND, held.CULL_FACE, held.DEPTH_TEST, held.SCISSOR_TEST, held.STENCIL_TEST],
    [true, false, false, false, false]
  );
  assert.deepEqual(
    [held.BLEND_SRC_RGB, held.BLEND_DST_RGB, held.BLEND_SRC_ALPHA, held.BLEND_DST_ALPHA],
    ['ONE', 'ONE_MINUS_SRC_ALPHA', 'ONE', 'ONE_MINUS_SRC_ALPHA']
  );
  assert.deepEqual(
    [held.BLEND_EQUATION_RGB, held.BLEND_EQUATION_ALPHA, held['TEXTURE0 SAMPLER_BINDING']],
    ['FUNC_ADD', 'FUNC_ADD', null]
  );
  // In its place on the stage, as strong as all that holds it, and free of the round button.
  assert.deepEqual(
    [given.at, given.box, given.stage, given.alpha],
    [[2, 0, 0, 0, 2, 0, 6, 2, 1], [0, 0, 10, 6], [40, 20], [0.25]]
  );
  assert.deepEqual(
    [given.count, given['into[0]'], given['shape[0]']],
    [[1], [0.5, 0, 0, 0, 0.5, 0, -4, -3, 1], [2, 2, 2, 4]]
  );
  outer.visible = false;
  assert.equal(frame('submitted'), 0, 'hidden');
  outer.visible = true;
  assert.equal(frame('submitted'), 1);
  // A context that is lost is left alone, and all is made anew in the one that comes back.
  context.lost = true;
  assert.equal(frame('submitted'), 0, 'lost');
  context.lost = false;
  alive.clear();
  assert.equal(frame('submitted'), 1);
  assert.deepEqual(
    [...alive].map(one => one.kind),
    ['Program', 'Texture', 'VertexArray']
  );
  board.dispose();
  assert.equal(frame('submitted'), 0, 'taken away');
  assert.equal(alive.size, 0);
  // It ends with its part as well.
  showSharedCanvas(game, { in: box, canvas });
  assert.equal(frame('submitted'), 1);
  box.endOf();
  assert.equal(frame('submitted'), 0, 'the part is gone');
  // The game goes on where the platform refuses the canvas or gives none, and the console hears of it once.
  const { warn } = console,
    heard = [];
  t.after(() => Object.assign(console, { warn }));
  console.warn = (...all) => void heard.push(all.join(' '));
  showSharedCanvas(game, { in: box, canvas });
  context.refuses = true;
  assert.deepEqual([frame('submitted'), frame('submitted')], [0, 0]);
  showSharedCanvas(game, { in: box }).dispose();
  assert.deepEqual(heard, ['The canvas of the open data domain is not shown. Error: The platform refuses it.']);
  assert.equal(alive.size, 0);
});

test('in the mini games that Wing packs the ranking goes onto the screen, after each copy of the game', async t => {
  const { drawSharedCanvas, showSharedCanvas } = await kit(),
    { game, stage, add } = await kitGame(t),
    box = asPart(add(stage, 'board'), 10, 6),
    shared = { width: 100, height: 60 },
    drawn = [],
    asIs = () => {},
    held = [];
  let alpha = 1;
  const pen = {
      ...{ beginPath: asIs, rect: asIs, clip: asIs, translate: asIs, scale: asIs, transform: asIs },
      ...{ save: () => void held.push(alpha), restore: () => void (alpha = held.pop()) },
      set globalAlpha(value) {
        alpha = value;
      },
      drawImage: (...what) => void drawn.push([...what, alpha])
    },
    { drawImage } = pen,
    screen = { getContext: () => pen },
    names = ['document', 'wx'],
    kept = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name)),
    give = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() =>
    names.forEach((name, i) => (kept[i] ? Object.defineProperty(globalThis, name, kept[i]) : delete globalThis[name]))
  );
  give('document', { querySelector: () => screen });
  give('wx', { getOpenDataContext: () => ({ canvas: shared }) });
  // The canvas of a game has its size from its first frame on, and the ranking may be asked for sooner.
  let firstSubmitMs;
  Object.assign(game, { canvas: { width: 300, height: 150 } });
  Object.assign(game.browser, {
    backend: 'webgl2',
    frame: { width: 40, height: 20 },
    loop: { snapshot: () => ({ frames: 0 }) },
    getStartupTiming: () => ({ firstSubmitMs }),
    drawFrame() {
      firstSubmitMs = 1;
      Object.assign(game.canvas, { width: 80, height: 40 });
    }
  });
  /** What the package does after each frame: the game goes onto the screen. */
  const copy = (image = game.canvas) => {
    drawn.length = 0;
    pen.drawImage(image, 0, 0, 160, 80);
    assert.deepEqual([held.length, alpha], [0, 1]);
    return drawn.map(([image, ...rest]) => [
      image === shared ? 'ranking' : image === game.canvas ? 'game' : 'other',
      ...rest
    ]);
  };
  let board = showSharedCanvas(game, { in: box });
  // It has as many pixels as its place on the screen: by that the other program lays out what it draws.
  assert.deepEqual(shared, { width: 20, height: 12 });
  const alone = [['game', 0, 0, 160, 80, 1]];
  assert.deepEqual(copy(), alone, 'before the first frame');
  box.alpha = 0.5;
  drawSharedCanvas({ outcome: 'submitted' });
  assert.deepEqual(copy(), [...alone, ['ranking', 0, 0, 10, 6, 0.5]]);
  // The screen is emptied for each copy, also where the engine left a frame out.
  drawSharedCanvas({ outcome: 'refused' });
  assert.deepEqual(copy(), [...alone, ['ranking', 0, 0, 10, 6, 0.5]]);
  assert.deepEqual(copy({}), [['other', 0, 0, 160, 80, 1]]);
  box.visible = false;
  drawSharedCanvas({ outcome: 'submitted' });
  assert.deepEqual(copy(), alone, 'hidden');
  board.dispose();
  assert.equal(pen.drawImage, drawImage);
  // A size would empty it, also the one that it has.
  Object.freeze(shared);
  box.visible = true;
  board = showSharedCanvas(game, { in: box });
  drawSharedCanvas({ outcome: 'submitted' });
  assert.deepEqual(copy(), [...alone, ['ranking', 0, 0, 10, 6, 0.5]]);
  board.dispose();
});

test('a ranking that the entry never draws is told of once, and one of a game that has just begun is not', async t => {
  const { anew } = await kit(),
    { drawSharedCanvas, showSharedCanvas } = await anew('kit/shared-canvas.ts'),
    { game, stage, add } = await kitGame(t),
    { gl, drawn } = heldContext(),
    { warn } = console,
    heard = [],
    show = () => showSharedCanvas(game, { in: asPart(add(stage, 'board'), 10, 6), canvas: { width: 100, height: 60 } });
  t.after(() => Object.assign(console, { warn }));
  console.warn = (...all) => void heard.push(all.join(' '));
  let frames = 0;
  Object.assign(game, { canvas: { width: 80, height: 40, getContext: () => gl } });
  Object.assign(game.browser, {
    backend: 'webgl2',
    frame: { width: 40, height: 20 },
    loop: { snapshot: () => ({ frames }) },
    getStartupTiming: () => ({ firstSubmitMs: 1 })
  });
  show();
  assert.deepEqual(heard, []);
  // Frames have come and gone, and nobody was told of them.
  frames = 3;
  show();
  show();
  assert.deepEqual(heard, [
    'The canvas of the open data domain is not shown. Error: Give wingPlay `onFrameTiming: drawSharedCanvas`.'
  ]);
  // The first one is drawn as soon as somebody is.
  drawSharedCanvas({ outcome: 'submitted' });
  assert.equal(drawn.length, 1);
  show();
  drawSharedCanvas({ outcome: 'submitted' });
  assert.equal(drawn.length, 3);
});

test('the editor is told which line of the game opened the view that a part is in', async t => {
  const { game, add } = await kitGame(t),
    view = add(game.ui, 'Home'),
    parts = { btnShop: add(view, 'btnShop') },
    dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'egret5-opener-')),
    tagged = [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const editable = path.resolve(import.meta.dirname, '../../tools/egret-migrate/rewrite/template/src/app/editable.ts');
  fs.mkdirSync(path.join(dir, 'src/home'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src/home/HomeScene.ts'),
    `import { letWingEdit } from ${JSON.stringify(pathToFileURL(editable).href)};

export const open = (...given) => {
  letWingEdit(...given);
};
`
  );
  const { open } = await import(pathToFileURL(path.join(dir, 'src/home/HomeScene.ts')).href);
  open({ tag: (_part, meta) => tagged.push(meta) }, view, parts);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(
    tagged.map(({ id, source }) => [id, source]),
    [['Home-btnShop', 'src/home/HomeScene.ts:4']]
  );
});
