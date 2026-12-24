// SPDX-License-Identifier: Apache-2.0
// How `egret-migrate rewrite` turns the skins of EUI into functions of Egret 7. Each test writes a skin of its own, runs
// the function that is made of it with an interface that only remembers what it is told, and looks at the parts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { takeBorders } from '../../tools/egret-migrate/rewrite/borders.mjs';
import { controlsOf, controlText } from '../../tools/egret-migrate/rewrite/controls.mjs';
import { readSkin } from '../../tools/egret-migrate/rewrite/skins.mjs';
import { createViews } from '../../tools/egret-migrate/rewrite/views.mjs';
import { wireSkins } from '../../tools/egret-migrate/rewrite/wiring.mjs';

const compiler = process.env.EGRET_MIGRATE_TYPESCRIPT;
const compiles = { skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' };

/** Writes files into a folder of their own, which goes away with the test. */
function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-skins-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return dir;
}

/** A skin as the editor of EUI writes one. */
const exml = (name, inside, more = '') =>
  `<?xml version="1.0" encoding="utf-8"?>
<e:Skin class="${name}" ${more} xmlns:e="http://ns.egret.com/eui" xmlns:w="http://ns.egret.com/wing" xmlns:stall="stall.*">
${inside}
</e:Skin>`;
const read = texts =>
  new Map(
    texts.map(text => {
      const name = /class="([^"]+)"/.exec(text)[1];
      return [name, readSkin(text, `resource/skins/${name.replaceAll('.', '/')}.exml`)];
    })
  );

/** An interface that shows nothing and remembers: each part is what it was made with and what it was set to since. */
function plainUi() {
  const part = (kind, { in: parent, ...options } = {}) => {
    const made = { kind, parent, ...options, set: values => void Object.assign(made, values) };
    made.natural = made.arrange = made.set;
    if (kind === 'scroll') made.content = part('box', { in: made });
    return made;
  };
  const own = {
    view(skin, options) {
      const root = part('box', options);
      return { ...skin(ui, root), root };
    },
    motion: tracks => ({ kind: 'motion', tracks })
  };
  const ui = new Proxy(own, { get: (_, kind) => own[kind] ?? (options => part(kind, options)) });
  return ui;
}
/** What a part was told, without what was left to the engine. */
const look = ({ parent, content, ...part }) => JSON.parse(JSON.stringify(part));

/** Makes functions of skins, and `open(name)` runs one: its parts, its box as `root`, and `show` and `update`. */
async function open(t, texts, options = {}) {
  const skins = Array.isArray(texts) ? read(texts) : texts,
    views = createViews({
      skins,
      themeOf: () => undefined,
      picture: name => ({ id: name, width: 100, height: 60 }),
      ...options
    }),
    files = Object.fromEntries(views.files.map(one => [one.path, one.text])),
    dir = folder(t, { ...files, ...options.files?.(views) }),
    made = new Map();
  for (const { skin, path: file, name } of views.files)
    made.set(skin, (await import(pathToFileURL(path.join(dir, file))))[name]);
  return { views, open: name => plainUi().view(made.get(name)) };
}
/** Says which control of EUI wears each skin, as the code of a game does. */
const worn = kinds => ({ wornBy: new Map(Object.entries(kinds)) });

test('a part keeps the rule of its place: centred stays centred, and a share of its box stays a share', async t => {
  const { open: make } = await open(t, [
      exml(
        'StallSkin',
        `<e:Image id="lamp" source="lamp_png" horizontalCenter="0" verticalCenter="-20"/>
<e:Group id="floor" left="0" right="0" bottom="10" height="25%"/>
<e:Rect id="night" percentWidth="100" percentHeight="50" fillColor="0x102030"/>`
      )
    ]),
    { lamp, floor, night } = make('StallSkin');
  assert.deepEqual(look(lamp), { kind: 'picture', picture: 'lamp_png', centerX: 0, centerY: -20 });
  assert.deepEqual(look(floor), { kind: 'box', left: 0, right: 0, bottom: 10, height: '25%' });
  assert.deepEqual(look(night), { kind: 'shape', width: '100%', height: '50%', color: 0x102030 });
});

const gold = exml(
  'GoldSkin',
  `<e:Image id="plate" source="gold_png" source.down="gold_down_png" width="100%" height="100%" alpha.disabled="0.5"/>
<e:Label id="labelDisplay" textColor="0xffffff" textColor.disabled="0x888888" x.down="2" horizontalCenter="0"/>
<e:Image id="iconDisplay" excludeFrom="disabled" scaleX.down="0.9" scaleY.down="0.9"/>`,
  'states="up,down,disabled"'
);

test('a state shows all of its values, whichever state was there before', async t => {
  const { open: make } = await open(t, [gold], worn({ GoldSkin: 'Button' })),
    parts = ({ plate, label, icon }) => [plate, label, icon].map(look),
    states = ['up', 'down', 'disabled'];
  for (const state of states) {
    const fresh = make('GoldSkin');
    fresh.show(state);
    for (const before of states) {
      const used = make('GoldSkin');
      used.show(before);
      used.show(state);
      assert.deepEqual(parts(used), parts(fresh), `${before}, then ${state}`);
    }
  }
  const { plate, label, icon, show } = make('GoldSkin');
  show('down');
  assert.deepEqual([plate.picture, plate.alpha, label.color, label.x], ['gold_down_png', undefined, 0xffffff, 2]);
  assert.deepEqual([icon.scale, icon.visible], [0.9, true]);
  show('disabled');
  assert.deepEqual([plate.picture, plate.alpha, label.color, label.x], ['gold_png', 0.5, 0x888888, undefined]);
  // What a state leaves out gives its place to the others.
  assert.deepEqual([icon.scale, icon.visible, icon.collapse], [undefined, false, true]);
});

test('a button whose skin has no look for one that is disabled wears its first one, as in EUI', async t => {
  const plate = (name, states) =>
      exml(name, '<e:Rect id="plate" fillColor="1" fillColor.down="2"/>', `states="${states}"`),
    { open: make } = await open(
      t,
      [plate('PlainSkin', 'up,down'), plate('TurnedSkin', 'down,up')],
      worn({ PlainSkin: 'Button', TurnedSkin: 'Button' })
    ),
    colours = name =>
      ['up', 'down', 'disabled'].map(state => {
        const { plate, show } = make(name);
        show(state);
        return plate.color;
      });
  assert.deepEqual(colours('PlainSkin'), [1, 2, 1]);
  assert.deepEqual(colours('TurnedSkin'), [1, 2, 2]);
});

test('a switch that is on wears its selected look, and one without such a look wears that of a pressed one', async t => {
  const box = more => `<e:Rect id="box" fillColor="1" fillColor.down="2" ${more}/>`,
    { open: make } = await open(
      t,
      [
        exml(
          'TickSkin',
          box('fillColor.upAndSelected="3"'),
          'states="up,down,disabled,upAndSelected,downAndSelected,disabledAndSelected"'
        ),
        exml('PlainTickSkin', box(''), 'states="up,down,disabled"')
      ],
      worn({ TickSkin: 'CheckBox', PlainTickSkin: 'ToggleButton' })
    ),
    colour = (name, ...state) => {
      const { box, show } = make(name);
      show(...state);
      return box.color;
    };
  assert.deepEqual([colour('TickSkin', 'up'), colour('TickSkin', 'up', true)], [1, 3]);
  assert.deepEqual([colour('PlainTickSkin', 'up'), colour('PlainTickSkin', 'up', true)], [1, 2]);
});

test('a layout without a gap gets the 6 units that EUI puts there, and a list gets none', async t => {
  const group = (id, layout) =>
      `<e:Group id="${id}"><e:layout><e:${layout}/></e:layout><e:Image source="lamp_png"/></e:Group>`,
    { open: make } = await open(t, [
      exml(
        'ShelfSkin',
        group('row', 'HorizontalLayout') +
          group('column', 'VerticalLayout') +
          group('tight', 'HorizontalLayout gap="0"') +
          group('grid', 'TileLayout requestedColumnCount="2"') +
          '<e:List id="list" itemRendererSkinName="LampSkin"/>'
      ),
      exml('LampSkin', '<e:Image source="lamp_png"/>')
    ]),
    { row, column, tight, grid, list } = make('ShelfSkin'),
    gaps = ({ layout, gap, rowGap = gap }) => [layout, gap, rowGap];
  assert.deepEqual(gaps(row), ['row', 6, 6]);
  assert.deepEqual(gaps(column), ['column', 6, 6]);
  assert.deepEqual(gaps(tight), ['row', 0, 0]);
  assert.deepEqual(gaps(grid), ['grid', 6, 6]);
  assert.deepEqual(gaps(list), ['column', 0, 0]);
});

test('what stands in a grid fills its place in it, as in EUI, unless the skin says where it stands', async t => {
  const grid = (id, more) =>
      `<e:Group id="${id}"><e:layout><e:TileLayout ${more}/></e:layout><e:Image source="lamp_png"/></e:Group>`,
    { open: make } = await open(t, [
      exml('GridSkin', grid('plain', '') + grid('left', 'horizontalAlign="left" verticalAlign="middle"'))
    ]),
    { plain, left } = make('GridSkin');
  assert.deepEqual([plain.justify, plain.align], ['stretch', 'stretch']);
  assert.deepEqual([left.justify ?? 'start', left.align], ['start', 'center']);
});

test('a progress bar goes by whole numbers up to 100, as in EUI, unless it says otherwise', async t => {
  const { open: make } = await open(t, [
      exml(
        'BarsSkin',
        `<e:ProgressBar id="oil"/>
<e:ProgressBar id="fine" snapInterval="0.1" maximum="1" slideDuration="0"/>
<e:HSlider id="volume"/>
<e:HSlider id="pace" slideDuration="500"/>`
      )
    ]),
    { oil, fine, volume, pace } = make('BarsSkin');
  assert.deepEqual([oil.max, oil.step, oil.seconds], [100, 1, 0.5]);
  assert.deepEqual([fine.max, fine.step, fine.seconds], [1, 0.1, 0]);
  // A slider takes the time that the engine gives it, unless the skin says another one.
  assert.deepEqual([volume.max, volume.seconds, pace.seconds], [10, undefined, 0.5]);
});

test('the numbers of a motion are numbers, also where the editor wrote them as words', async t => {
  const skins = read([
      exml(
        'DriftSkin',
        `<w:Declarations><e:TweenGroup id="aniDrift">
<e:TweenItem target="{lamp}"><e:Set props="{{x:0}}"/><e:To duration="500" ease="backOut" props="{{x:100,alpha:0.5}}"/><e:Wait duration="100"/><e:To duration="200" props="{{x:0}}"/></e:TweenItem>
<e:TweenItem target="{sign}"><e:To duration="300"><e:props><e:Object rotation="90"/></e:props></e:To><e:To duration="300"><e:props><e:Object rotation="-10.5" scaleX="2"/></e:props></e:To></e:TweenItem>
</e:TweenGroup></w:Declarations>
<e:Image id="lamp" source="lamp_png"/><e:Image id="sign" source="sign_png"/>`
      )
    ]),
    { open: make } = await open(t, skins),
    { aniDrift, lamp, sign } = make('DriftSkin');
  assert.equal(aniDrift.tracks[0][0], lamp);
  assert.deepEqual(aniDrift.tracks[0][1], [
    { to: { x: 0 } },
    { to: { x: 100, alpha: 0.5 }, seconds: 0.5, ease: 'backOut' },
    { wait: 0.1 },
    { to: { x: 0 }, seconds: 0.2 }
  ]);
  assert.equal(aniDrift.tracks[1][0], sign);
  assert.deepEqual(aniDrift.tracks[1][1], [
    { to: { rotation: 90 }, seconds: 0.3 },
    { to: { rotation: -10.5, scaleX: 2 }, seconds: 0.3 }
  ]);
  // Egret 5 did not move what was written as words from its second step on, which the plan of the rewrite tells.
  assert.deepEqual(
    skins.get('DriftSkin').motions[0].items.map(item => Boolean(item.jumps)),
    [false, true]
  );
});

test('a motion also turns switches and changes words, colours and pictures, each when its step is over', async t => {
  const { open: make } = await open(t, [
      exml(
        'DuskSkin',
        `<w:Declarations><e:TweenGroup id="aniDusk">
<e:TweenItem target="{lamp}"><e:Set props="{{visible:false}}"/><e:To duration="300" ease="sineIn" props="{{visible:true,alpha:1,source:'lit_png'}}"/></e:TweenItem>
<e:TweenItem target="{word}"><e:To duration="200" props="{{text:'Dusk',textColor:0xff0000}}"/></e:TweenItem>
</e:TweenGroup></w:Declarations>
<e:Image id="lamp" source="lamp_png"/><e:Label id="word" text="Dawn"/>`
      )
    ]),
    { aniDusk } = make('DuskSkin');
  // The engine moves numbers alone, and refuses the whole motion when something else is to take its time.
  assert.deepEqual(
    aniDusk.tracks.map(([, steps]) => steps),
    [
      [
        { to: { visible: false } },
        { to: { alpha: 1 }, seconds: 0.3, ease: 'sineIn' },
        { to: { visible: true, picture: 'lit_png' } }
      ],
      [{ wait: 0.2 }, { to: { text: 'Dusk', color: 0xff0000 } }]
    ]
  );
});

test('the words that the game fills in are what `update` takes, and braces inside of words stay words', async t => {
  const { open: make } = await open(t, [
    exml(
      'LineSkin',
      `<e:Label id="done" text="{data.done+'  ('+data.done+'/'+data.all+')'}"/>
<e:Label id="note" text="{'You have '+data.done+' new lamps left'}"/>
<e:Image id="icon" source="{data.icon}" visible="{data.seen}"/>
<e:Label id="left" text="{0} lamps left"/>`
    ),
    exml('WordSkin', '<e:Label id="word" text="{data}"/>')
  ]);
  const line = make('LineSkin');
  assert.equal(line.left.text, '{0} lamps left');
  line.update({ done: 3, all: 8, icon: 'lamp_png', seen: false });
  assert.deepEqual([line.done.text, line.note.text], ['3  (3/8)', 'You have 3 new lamps left']);
  assert.deepEqual([line.icon.picture, line.icon.visible, line.left.text], ['lamp_png', false, '{0} lamps left']);
  const { word, update } = make('WordSkin');
  update('Dusk');
  assert.equal(word.text, 'Dusk');
});

test('a list takes its rows from the data of its owner, and a tab bar turns the pages that it names', async t => {
  const { open: make } = await open(t, [
      exml(
        'BookSkin',
        `<e:TabBar id="tabs" itemRendererSkinName="LineSkin" dataProvider="{pages}"/>
<e:ViewStack id="pages"><e:Group name="Lamps"/><e:Group name="Oil"/></e:ViewStack>
<e:List id="rows" itemRendererSkinName="LineSkin" dataProvider="{data.rows}"/>
<e:List id="fixed" itemRendererSkinName="LineSkin"><e:ArrayCollection><e:Array><e:Object name="Dawn" cost="3"/></e:Array></e:ArrayCollection></e:List>`
      ),
      exml('LineSkin', '<e:Label text="{data.name}"/>')
    ]),
    { tabs, pages, rows, fixed, update } = make('BookSkin');
  assert.equal(tabs.pages, pages);
  assert.deepEqual(fixed.items, [{ name: 'Dawn', cost: 3 }]);
  const items = [{ name: 'Dusk' }];
  update({ rows: items });
  assert.equal(rows.items, items);
});

test('rows that a skin holds without what they are to show, as the editor leaves them, are left out and told', async t => {
  const list = (id, ...rows) =>
      `<e:List id="${id}" itemRendererSkinName="LineSkin"><e:ArrayCollection><e:Array>${rows
        .map(row => `<e:Object ${row}/>`)
        .join('')}</e:Array></e:ArrayCollection></e:List>`,
    { views, open: make } = await open(t, [
      exml('BookSkin', list('blank', 'null=""', 'null=""') + list('rows', 'name="Dawn"', 'cost="3"')),
      exml('LineSkin', '<e:Label text="{data.name}"/>')
    ]),
    { blank, rows } = make('BookSkin');
  assert.deepEqual([blank.items, rows.items], [undefined, [{ name: 'Dawn' }]]);
  assert.equal(views.problems.filter(one => /lack what a row shows \(name\)/.test(one.text)).length, 2);
});

test('a clear sheet that catches touches still catches them', async t => {
  const { open: make } = await open(t, [
      exml(
        'CoverSkin',
        `<e:Rect id="cover" width="100%" height="100%" fillAlpha="0"/>
<e:Rect id="idle" width="100%" height="100%" fillAlpha="0" touchEnabled="false"/>
<e:Rect id="seen" width="100" height="40" fillAlpha="0.5"/>`
      )
    ]),
    { cover, idle, seen } = make('CoverSkin');
  assert.deepEqual([cover.solid, idle.solid, seen.solid], [true, undefined, undefined]);
});

test('what reaches out of its window still catches the finger there', async t => {
  const { open: make } = await open(t, [
      exml(
        'HomeSkin',
        `<e:Image id="sign" source="sign_png" y="-30"/><e:Image id="lamp" source="lamp_png" y="30"/><e:Button id="go" skinName="GoSkin"/>
<e:Group id="title" top="-26" height="72"><e:Image source="title_png"/></e:Group>
<e:Group id="sparks" top="-26" height="72" touchThrough="true"/><e:Rect id="rim" left="-4" right="-4" height="8"/>`
      ),
      exml(
        'GoSkin',
        '<e:Image source="glow_png" left="-8" right="-8"/><e:Label id="labelDisplay"/>',
        'states="up,down,disabled"'
      )
    ]),
    { sign, lamp, title, sparks, rim } = make('HomeSkin');
  assert.deepEqual(
    [sign.solid, lamp.solid, title.solid, sparks.solid, rim.solid],
    [true, undefined, true, undefined, true]
  );
});

test('a rectangle masks the part that names it, whichever of them comes first', async t => {
  const { open: make } = await open(t, [
      exml(
        'CutSkin',
        '<e:Group id="rows" mask="hole"/><e:Rect id="hole" width="200" height="20"/><e:Image id="bar" source="bar_png" mask="hole"/>'
      )
    ]),
    { rows, hole, bar } = make('CutSkin');
  assert.deepEqual([rows.mask === hole, bar.mask === hole], [true, true]);
});

test('what a skin asks for and cannot have is told, and the skin opens all the same', async t => {
  const { views, open: make } = await open(
      t,
      [
        exml(
          'GapSkin',
          `<e:Image id="lost" source="lost_png"/><e:Component id="hole" skinName="LostSkin"/>
<e:Image id="shade" source="lost_png"/><e:Group id="cut" mask="shade"/><e:Group id="late" mask.down="shade"/>`,
          'states="up,down"'
        )
      ],
      { picture: () => undefined }
    ),
    { lost, hole, cut } = make('GapSkin');
  assert.equal(lost.picture, 'lost_png');
  assert.ok(hole && cut);
  const told = views.problems.map(one => `${one.skin}: ${one.text}`).join('\n');
  for (const word of ['lost_png', 'LostSkin', 'mask shade', 'mask\\.down'])
    assert.match(told, new RegExp(`GapSkin: .*${word}`));
});

test('a part changes to its own looks when the skin around it changes', async t => {
  const { open: make } = await open(t, [
      exml(
        'NightSkin',
        '<e:Component id="lamp" skinName="LampSkin" currentState.day="off" currentState.night="lit"/>',
        'states="day,night"'
      ),
      exml('LampSkin', '<e:Rect id="glow" fillColor="1" fillColor.lit="2"/>', 'states="off,lit"')
    ]),
    { lamp, show } = make('NightSkin'),
    colours = ['night', 'day'].map(state => {
      show(state);
      return lamp.glow.color;
    });
  assert.deepEqual(colours, [2, 1]);
});

test('names that would hide each other are told apart, and every part is still found by its own', async t => {
  const row = name => exml(name, `<e:Label id="labelDisplay" text="${name}"/>`),
    { views, open: make } = await open(
      t,
      [
        row('lamps.RowSkin'),
        row('oil.RowSkin'),
        exml(
          'AllSkin',
          `<e:Component id="rowSkin" skinName="lamps.RowSkin"/><e:Component id="other" skinName="oil.RowSkin"/>
<e:Label id="delete" text="gone"/><e:Label id="ui" text="inner"/><e:Label id="show" text="shown"/>`
        ),
        // The game itself puts this one in its states, so what does it has another name.
        exml('SignSkin', '<e:Label id="look" text="plain" text.gold="gold"/>', 'states="plain,gold"')
      ],
      worn({ SignSkin: 'Button' })
    ),
    textsOf = name =>
      Object.values(make(name))
        .map(one => one?.text ?? one?.labelDisplay?.text)
        .filter(Boolean)
        .sort();
  assert.equal(new Set(views.files.map(one => one.path)).size, 4);
  assert.deepEqual(textsOf('AllSkin'), ['gone', 'inner', 'lamps.RowSkin', 'oil.RowSkin', 'shown']);
  assert.deepEqual(textsOf('SignSkin'), ['plain']);
});

test('a control works with its own words and pictures, also where another part has their names', async t => {
  const { open: make } = await open(
      t,
      [
        exml(
          'BadgeSkin',
          `<e:Rect id="icon"/><e:Image id="iconDisplay"/>
<e:Label id="label" text="NEW"/><e:Label id="labelDisplay" size="20"/>`,
          'states="up,down"'
        ),
        exml('OilSkin', '<e:Rect id="fill"/><e:Image id="thumb" source="oil_png"/>')
      ],
      worn({ BadgeSkin: 'Button', OilSkin: 'ProgressBar' })
    ),
    { icon, icon2, label, label2 } = make('BadgeSkin'),
    { fill, fill2 } = make('OilSkin');
  assert.deepEqual([icon.kind, icon2.kind, label.size, label2.text], ['picture', 'shape', 20, 'NEW']);
  assert.deepEqual([fill.picture, fill2.kind], ['oil_png', 'shape']);
});

/** The controls of a game as `study` lists them. */
const unit = (name, extended, more) => ({
  ...{ id: `src/${name}.ts`, kind: 'control', class: name, file: `src/${name}.ts`, line: 1, extends: extended },
  ...{ skins: [], does: [], words: [], ...more }
});
/** Those controls with the files that are written for them. `wears` names the skins that their classes put on. */
function withControls(units, wears = {}) {
  const controls = controlsOf(units);
  return {
    controls,
    files: ({ used, names }) =>
      Object.fromEntries(
        [...used.controls].map(([name, { props: asked, changed, skinned }]) => {
          const control = controls.get(name),
            skin = names.get(wears[name]);
          return [`${control.file}.ts`, controlText({ control, asked, changed, skinned, skin, original: name })];
        })
      )
  };
}

test('a control of the game wears the skin that its class gives it, and takes what a skin sets of it', async t => {
  const own = withControls(
      [
        unit('stall.CoinBar', ['eui.ProgressBar', 'eui.Range', 'eui.Component']),
        unit('stall.Purse', ['eui.Component'])
      ],
      { 'stall.CoinBar': 'CoinBarSkin', 'stall.Purse': 'PurseSkin' }
    ),
    { views, open: make } = await open(
      t,
      [
        exml(
          'StallSkin',
          '<stall:CoinBar id="coins" maximum="40" width="200" currency="gold"/><stall:Purse id="purse" x="8"/>'
        ),
        exml('CoinBarSkin', '<e:Rect id="thumb" fillColor="0xffcc00"/><e:Label id="labelDisplay"/>'),
        exml('PurseSkin', '<e:Label id="count" text="0"/>')
      ],
      { ...own, ...worn({ CoinBarSkin: 'ProgressBar' }) }
    ),
    { coins, purse } = make('StallSkin');
  assert.deepEqual([coins.bar.kind, coins.bar.max, coins.bar.step, coins.bar.width], ['bar', 40, 1, 200]);
  // The engine puts the skin on when it makes a bar. It is the one that the class names, whose parts have its names.
  assert.deepEqual(Object.keys(plainUi().view(coins.bar.skin)).sort(), ['fill', 'label', 'root']);
  assert.deepEqual([purse.count.text, purse.root.x], ['0', 8]);
  // What only the class of the game knows is an option of the new one, for whoever writes what it does.
  const [bar] = Object.values(own.files(views));
  assert.match(bar, /readonly currency\?: string;/);
});

test('a control is found by the whole name of its class too, as the editor writes it', async t => {
  const { open: make } = await open(
      t,
      [
        exml(
          'BarSkin',
          `<e:Group><own:stall.coins.Purse id="purse" x="8"/>
<own:stall.coins.Tray><e:Label id="inTray" text="on"/></own:stall.coins.Tray></e:Group>`,
          'xmlns:own="*"'
        ),
        exml('PurseSkin', '<e:Label id="count" text="0"/>')
      ],
      withControls([unit('stall.coins.Purse', ['eui.Component']), unit('stall.coins.Tray', ['eui.Group'])], {
        'stall.coins.Purse': 'PurseSkin'
      })
    ),
    { purse, inTray } = make('BarSkin');
  assert.deepEqual([purse?.count.text, purse?.root.x, inTray?.text], ['0', 8, 'on']);
});

test('two controls of one name stand in one skin, each with its own look', async t => {
  const { open: make } = await open(
      t,
      [
        exml('BothSkin', '<stall:Purse id="day"/><night:Purse id="late"/>', 'xmlns:night="night.*"'),
        exml('DaySkin', '<e:Label id="count" text="day"/>'),
        exml('LateSkin', '<e:Label id="count" text="late"/>')
      ],
      withControls([unit('stall.Purse', ['eui.Component']), unit('night.Purse', ['eui.Component'])], {
        'stall.Purse': 'DaySkin',
        'night.Purse': 'LateSkin'
      })
    ),
    { day, late } = make('BothSkin');
  assert.deepEqual([day.count.text, late.count.text], ['day', 'late']);
});

test('a list, a box or a scroll area of the game keeps what a skin puts in it', async t => {
  const { open: make } = await open(
      t,
      [
        exml(
          'StallSkin',
          `<stall:Rows id="rows" itemRendererSkinName="LampSkin"><stall:layout><e:TileLayout requestedColumnCount="3"/></stall:layout></stall:Rows>
<stall:Pane id="pane"><stall:viewport><e:Group><e:Label id="inPane" text="in"/></e:Group></stall:viewport></stall:Pane>
<stall:Tray id="tray"><stall:layout><e:VerticalLayout gap="2"/></stall:layout><e:Label id="inTray" text="on"/></stall:Tray>`
        ),
        exml('LampSkin', '<e:Image source="lamp_png"/>')
      ],
      withControls([
        unit('stall.Rows', ['eui.List', 'eui.DataGroup', 'eui.Group']),
        unit('stall.Pane', ['eui.Scroller', 'eui.Component']),
        unit('stall.Tray', ['eui.Group'])
      ])
    ),
    { rows, pane, tray, inPane, inTray } = make('StallSkin');
  assert.deepEqual([rows.list.layout, rows.list.columns, typeof rows.list.item], ['grid', 3, 'function']);
  assert.equal(inPane.parent, pane.scroll.content);
  assert.deepEqual([tray.root.layout, tray.root.gap, inTray.parent], ['column', 2, tray.root]);
});

test(
  'what only the code says of a skin is in it too: the rows of a list, a motion without an end, a touch',
  compiles,
  async t => {
    const dir = folder(t, {
        'eui.d.ts': `declare namespace egret { class TouchEvent { static TOUCH_TAP: string; } namespace tween { class TweenGroup { play(): void; } } }
declare namespace eui { class Component { skinName: any; addEventListener(type: string, call: Function, owner: any): void; } class ItemRenderer extends Component { data: any; } class List extends Component { itemRenderer: any; } class Group extends Component { } class Image extends Component { } }`,
        'src/Stall.ts': `class Stall extends eui.Component {
  private list: eui.List;
  private floor: eui.Group;
  private lane1: eui.List;
  private lane2: eui.List;
  private lamp: eui.Image;
  private aniGlow: egret.tween.TweenGroup;
  private aniOnce: egret.tween.TweenGroup;
  constructor() {
    super();
    this.skinName = StallSkin;
  }
  protected childrenCreated(): void {
    this.list.itemRenderer = LampRow;
    for (let i = 1; i <= 2; i++) this['lane' + i].itemRenderer = LampRow;
    for (const part of [this.floor, this.lamp]) part.addEventListener(egret.TouchEvent.TOUCH_TAP, this.onTap, this);
    this.playAnimation(this.aniGlow, true);
    this.playAnimation(this.aniOnce, false);
  }
  private onTap(): void {}
  private playAnimation(target: egret.tween.TweenGroup, isLoop: boolean): void {}
}
declare const StallSkin: any;
class LampRow extends eui.ItemRenderer {
  constructor() {
    super();
    this.skinName = 'LampRowSkin';
  }
}
`
      }),
      ts = createRequire(import.meta.url)(compiler),
      file = path.join(dir, 'src/Stall.ts'),
      program = ts.createProgram([file, path.join(dir, 'eui.d.ts')], { noEmit: true, types: [], target: 1 }),
      glow = id =>
        `<e:TweenGroup id="${id}"><e:TweenItem target="{sign}"><e:Set props="{{alpha:1}}"/></e:TweenItem>
<e:TweenItem target="{lamp}"><e:To duration="500" props="{{alpha:0.5}}"/></e:TweenItem></e:TweenGroup>`,
      skins = read([
        exml(
          'StallSkin',
          `<w:Declarations>${glow('aniGlow')}${glow('aniOnce')}</w:Declarations>
<e:Group id="floor" width="100%" height="100%"/><e:Image id="lamp" source="lamp_png"/><e:Image id="sign" source="sign_png"/>
<e:List id="list"/><e:List id="lane1"/><e:List id="lane2"/>`
        ),
        exml('LampRowSkin', '<e:Label id="nameLabel" text="{data.name}"/>')
      ]),
      wired = wireSkins({
        ...{ ts, program, own: [file], skins, nameOf: name => (skins.has(name) ? name : undefined) },
        units: [
          unit('Stall', ['eui.Component'], { file: 'src/Stall.ts', kind: 'view' }),
          unit('LampRow', ['eui.ItemRenderer', 'eui.Component'], { file: 'src/Stall.ts', kind: 'row' })
        ]
      });
    assert.deepEqual([wired.rows, wired.touched], [3, 2]);
    assert.deepEqual([wired.wornBy('Stall'), wired.wornBy('LampRow')], [['StallSkin'], ['LampRowSkin']]);
    const { open: make } = await open(t, skins),
      { list, lane1, lane2, floor, lamp, sign, aniGlow, aniOnce } = make('StallSkin');
    for (const one of [list, lane1, lane2])
      assert.deepEqual(Object.keys(plainUi().view(one.item)), ['nameLabel', 'update', 'root']);
    assert.deepEqual([floor.solid, lamp.solid, sign.solid], [true, true, undefined]);
    // What takes no time has no round to go, and the engine refuses the whole motion for it.
    assert.deepEqual(
      [aniGlow, aniOnce].map(({ tracks }) => tracks.map(([part, , more]) => [part === lamp, more?.loop])),
      [
        [[true, true]],
        [
          [false, undefined],
          [true, undefined]
        ]
      ]
    );
  }
);

test('borders that only the code gives belong to the pictures that it shows there', compiles, t => {
  const dir = folder(t, {
      'egret.d.ts': `declare namespace egret { class Rectangle { constructor(x?: number, y?: number, width?: number, height?: number); }
class Texture { } class Bitmap { constructor(texture?: Texture); texture: Texture; scale9Grid: Rectangle; } }
declare namespace eui { class Component { skinName: any; } class Image extends egret.Bitmap { constructor(source?: any); source: any; } }
declare namespace RES { function getRes(name: string): any; }`,
      'src/Stall.ts': `const EDGE = 8;
const createPicture = (name: string): egret.Bitmap => new egret.Bitmap(RES.getRes(name));
class Sign extends egret.Bitmap {
  constructor(isOpen: boolean) {
    super(RES.getRes(isOpen ? 'open_png' : 'closed_png'));
    this.scale9Grid = new egret.Rectangle(10, 10, 10, 10);
  }
}
class Stall extends eui.Component {
  private paper: egret.Bitmap;
  private frame: eui.Image;
  private late: egret.Bitmap;
  private board: eui.Image;
  constructor() {
    super();
    this.skinName = 'StallSkin';
  }
  private open(kind: number): void {
    this.paper = new egret.Bitmap();
    if (kind === 1) this.paper.texture = RES.getRes('green_png');
    else this.paper.texture = RES.getRes('blue_png');
    this.paper.scale9Grid = new egret.Rectangle(10, 10, 14, 13);
    this.frame = new eui.Image;
    this.frame.source = 'frame_png';
    this.frame['scale9Grid'] = new egret.Rectangle(EDGE, EDGE, 40 - 2 * EDGE, 4);
    // this.frame.scale9Grid = new egret.Rectangle(1, 1, 1, 1);
    this.board.scale9Grid = new egret.Rectangle(5, 5, 20, 20);
    let bitmap = createPicture('shelf_png');
    bitmap.scale9Grid = new egret.Rectangle(4, 4, 32, 22);
    bitmap = createPicture('lamp_png');
    bitmap.scale9Grid = null;
    this.boxed('box_png');
    this.boxed('crate_png');
  }
  private boxed(name: string): egret.Bitmap {
    const box = new egret.Bitmap(RES.getRes(name));
    box.scale9Grid = new egret.Rectangle(3, 3, 34, 24);
    return box;
  }
  private rest(size: number, loaded: egret.Texture): void {
    this.late = new egret.Bitmap();
    this.late.texture = loaded;
    this.late.scale9Grid = new egret.Rectangle(5, 8, 7, 5);
    const wide = createPicture('wide_png'), one = createPicture('two_png'), other = createPicture('two_png');
    wide.scale9Grid = new egret.Rectangle(size, size, size, size);
    one.scale9Grid = new egret.Rectangle(2, 2, 36, 26);
    other.scale9Grid = new egret.Rectangle(6, 6, 28, 18);
    createPicture('sheet_png').scale9Grid = new egret.Rectangle(1, 1, 38, 28);
  }
}
`
    }),
    ts = createRequire(import.meta.url)(compiler),
    file = path.join(dir, 'src/Stall.ts'),
    program = ts.createProgram([file, path.join(dir, 'egret.d.ts')], { noEmit: true, types: [], target: 1 }),
    skins = read([
      exml(
        'StallSkin',
        `<e:Image id="board" source="board_png" width="300" height="80"/>
<e:Image source="green_png"/><e:Image source="sheet_png" width="100%"/><e:Image source="frame_png" height="9" scale9Grid="8,8,24,4"/>`
      )
    ]),
    names = 'open closed green blue frame shelf lamp box crate wide two sheet board'.split(' '),
    pictures = new Map(names.map(name => [`${name}_png`, { id: name, width: 40, height: 30 }])),
    { taken, rest } = takeBorders({
      ...{ ts, program, own: [file], skins, pictures },
      nameOf: () => 'src/Stall.ts',
      wornBy: name => (name === 'Stall' ? ['StallSkin'] : [])
    });
  assert.deepEqual(Object.fromEntries(taken.map(one => [one.id, one.slice])), {
    ...{ open: [10, 10, 20, 10], closed: [10, 10, 20, 10], green: [10, 10, 16, 7], blue: [10, 10, 16, 7] },
    ...{ frame: [8, 8, 8, 18], board: [5, 5, 15, 5], shelf: [4, 4, 4, 4], box: [3, 3, 3, 3], crate: [3, 3, 3, 3] }
  });
  assert.deepEqual(skins.get('StallSkin').children[0].props.scale9Grid, [5, 5, 20, 20]);
  // Pictures that are loaded, numbers that are computed, two borders for one picture, and one that a skin stretches whole.
  assert.deepEqual(
    rest.map(({ place, ...one }) => one),
    [
      { says: 'new egret.Rectangle(5, 8, 7, 5)', open: true, known: [] },
      { says: 'new egret.Rectangle(size, size, size, size)', open: true, known: [] },
      { says: 'new egret.Rectangle(2, 2, 36, 26)', pictures: [{ id: 'two', slice: [2, 2, 2, 2] }] },
      { says: 'new egret.Rectangle(6, 6, 28, 18)', pictures: [{ id: 'two', slice: [6, 6, 6, 6] }] },
      { says: 'new egret.Rectangle(1, 1, 38, 28)', pictures: [{ id: 'sheet', slice: [1, 1, 1, 1] }] }
    ]
  );
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  for (const { place, says } of rest) assert.ok(lines[Number(place.split(':')[1]) - 1].endsWith(`${says};`), place);
});

test(
  'borders that lead back to themselves or change on the way are left to a person, and every branch counts',
  compiles,
  t => {
    const file = path.join(folder(t, {}), 'M.ts'),
      ts = createRequire(import.meta.url)(compiler),
      head = `class Rectangle { x: number; constructor(x?: number, y?: number, width?: number, height?: number) { } setTo(...all: number[]): void { } clone(): Rectangle { return this; } }
class Bitmap { constructor(name?: string) { } texture: any; scale9Grid: Rectangle; }
const pic = (name: string): Bitmap => new Bitmap(name), here = new Rectangle(4, 4, 32, 22);
`,
      /** The borders that a piece of code gives by picture, and how many places are left with what is known there. */
      told = code => {
        fs.writeFileSync(file, head + code);
        const pictures = new Map(['a', 'b', 'c'].map(id => [`${id}_png`, { id, width: 40, height: 30 }]));
        pictures.set('lost_png', { id: 'lost' });
        const { taken, rest } = takeBorders({
          ...{ ts, own: [file], skins: new Map(), pictures, nameOf: () => 'M.ts', wornBy: () => [] },
          program: ts.createProgram([file], { noEmit: true, types: [], target: 1 })
        });
        return [taken.map(one => `${one.id} ${one.slice}`), rest.map(one => one.known)];
      },
      left = [[], [[]]];
    // The only line of a game that says `scale9Grid` may copy those of another picture.
    assert.deepEqual(told(`function f(from: Bitmap) { pic('a_png').scale9Grid = from.scale9Grid; }`), left);
    assert.deepEqual(
      told(`let one: Rectangle, two: Rectangle; one = two; two = one; pic('a_png').scale9Grid = one;`),
      left
    );
    assert.deepEqual(
      told(
        `class A { w: number; f() { this.w = this.w * 2; pic('a_png').scale9Grid = new Rectangle(this.w, 4, 4, 4); } }`
      ),
      left
    );
    for (const change of ['edge += 6', 'edge++', '--edge'])
      assert.deepEqual(
        told(`let edge = 4; ${change}; pic('a_png').scale9Grid = new Rectangle(edge, 4, 4, 4);`),
        left,
        change
      );
    for (const change of ['late.x = 4', 'late.setTo(4, 4, 4, 4)'])
      assert.deepEqual(told(`const late = new Rectangle(); ${change}; pic('a_png').scale9Grid = late;`), left, change);
    assert.deepEqual(told(`here.clone(); pic('a_png').scale9Grid = here;`), [['a 4,4,4,4'], []]);

    const all = [['a 4,4,4,4', 'b 4,4,4,4'], []];
    assert.deepEqual(
      told(
        `function f(on: boolean) { let b: Bitmap; if (on) b = pic('a_png'); else b = pic('b_png'); b.scale9Grid = here; }`
      ),
      all
    );
    assert.deepEqual(
      told(`function f(on: boolean) { let b = pic('a_png'); if (on) b = pic('b_png'); b.scale9Grid = here; }`),
      all
    );
    assert.deepEqual(
      told(`function f(kind: number) { let b: Bitmap; switch (kind) { case 1: b = pic('a_png'); break; default: b = pic('b_png'); }
b.scale9Grid = here; }`),
      all
    );
    // One that is made anew for sure hides the one before it.
    assert.deepEqual(told(`let b = pic('c_png'); b = pic('a_png'); b.scale9Grid = here;`), [['a 4,4,4,4'], []]);
    // How wide the borders are of a picture that the project lacks cannot be told either.
    assert.deepEqual(told(`function f(on: boolean) { pic(on ? 'a_png' : 'lost_png').scale9Grid = here; }`), [
      ['a 4,4,4,4'],
      [['a']]
    ]);
  }
);
