// SPDX-License-Identifier: Apache-2.0
// The parts of `egret-migrate study` that run without a browser and without Egret 5: what a game does by its sources, what
// ran by the counts of a browser, where things stand on a described stage, and what is written for a game that cannot run.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readClassicProject } from '../../tools/egret-migrate/classic-project.mjs';
import { findCompiler } from '../../tools/egret-migrate/port.mjs';
import { PNG } from 'pngjs';
import { countsOf, createRunCheck } from '../../tools/egret-migrate/rewrite/coverage.mjs';
import { exploreGame, nameOnStage } from '../../tools/egret-migrate/rewrite/explore.mjs';
import { boxOf, drawn, findOnStage, inPage, middleOf } from '../../tools/egret-migrate/rewrite/find.mjs';
import { describeStage, outline } from '../../tools/egret-migrate/rewrite/scene-page.mjs';
import { blankLedger, settingsOf } from '../../tools/egret-migrate/rewrite/ledger.mjs';
import { EGRET5_WORDS } from '../../tools/egret-migrate/origins/egret5/vocabulary.mjs';
import { readSources } from '../../tools/egret-migrate/rewrite/sources.mjs';
import {
  abreast,
  controlOf,
  lanesFor,
  loadSteps,
  nameSounds,
  noteRuns,
  playSide,
  queryOf,
  readme,
  stopsOf,
  studyProject
} from '../../tools/egret-migrate/rewrite/study.mjs';

const command = fileURLToPath(new URL('../../tools/egret-migrate/bin.mjs', import.meta.url)),
  compiler = process.env.EGRET_MIGRATE_TYPESCRIPT;
const compiles = { skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' };

/** Writes files into a folder of their own, which goes away with the test. */
function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-study-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

const main = `class Main extends eui.UILayer {
  private coins = 0;
  private btnPlay: eui.Button;
  protected createChildren(): void {
    super.createChildren();
    this.addEventListener(egret.Event.ADDED_TO_STAGE, this.onAdded, this);
    this.btnPlay = new eui.Button();
    this.btnPlay.addEventListener(egret.TouchEvent.TOUCH_TAP, this.onPlay, this);
    this.addChild(this.btnPlay);
    egret.setInterval(this.onSecond, this, 1000);
    this.coins = Number(egret.localStorage.getItem('coins'));
  }
  private onAdded(): void {}
  private onSecond(): void {
    this.coins++;
  }
  /** What a round costs. */
  private priceOf(round: number): number {
    return round > 3 ? 20 : 10;
  }
  private onPlay(): void {
    this.coins -= this.priceOf(1);
    egret.localStorage.setItem('coins', String(this.coins));
    (RES.getRes('click_mp3') as egret.Sound).play(0, 1);
    const http = new egret.HttpRequest();
    http.open('https://game.example/score', egret.HttpMethod.POST);
    http.send(this.coins);
    egret.Tween.get(this.btnPlay).to({ alpha: 0 }, 300);
    Score.keep(this.coins);
  }
}
`;
const score = `class Score {
  public static keep(coins: number): void {
    egret.localStorage.setItem('best', String(coins));
  }
  public static forget(): void {
    egret.localStorage.removeItem('best');
  }
}
`;

/** A small Egret 5 project. The module that it names is not there, as when the engine was not checked in. */
const project = {
  'egretProperties.json': {
    engineVersion: '5.4.1',
    compilerVersion: '5.4.1',
    modules: [{ name: 'egret' }, { name: 'eui' }]
  },
  'tsconfig.json': { compilerOptions: { target: 'es5', outDir: 'bin-debug' }, include: ['src', 'libs'] },
  'index.html':
    '<div class="egret-player" data-entry-class="Main" data-content-width="720" data-content-height="1280" data-scale-mode="showAll" data-frame-rate="60"></div>',
  'resource/default.res.json': {
    groups: [],
    resources: [
      { name: 'click_mp3', type: 'sound', url: 'click.mp3' },
      { name: 'lonely_png', type: 'image', url: 'lonely.png' }
    ]
  },
  'resource/click.mp3': 'no real sound',
  'resource/lonely.png': 'no real picture',
  'resource/Home.exml':
    '<e:Skin class="HomeSkin" width="720" height="1280" xmlns:e="http://ns.egret.com/eui"><e:Label id="lblTitle" text="Night" x="10" y="20"/><e:Image id="imgGone" source="gone_png"/></e:Skin>',
  'src/Main.ts': main,
  'src/Score.ts': score
};

test(
  'a game that cannot run is read all the same: what it does, what keeps it from running and a ledger to fill in',
  compiles,
  async t => {
    const source = folder(t, project),
      out = path.join(folder(t), 'study'),
      { status: exit, stdout } = spawnSync(
        process.execPath,
        [command, 'study', '--source', source, '--out', out, '--typescript', compiler],
        { encoding: 'utf8' }
      ),
      report = JSON.parse(stdout);
    assert.deepEqual([exit, report.status], [1, 'incomplete']);
    assert.ok(report.stops.some(one => /libs\/modules/.test(one.path)));
    await assert.rejects(studyProject({ source, out, typescript: compiler }), { code: 'STUDY_OUTPUT' });
    await assert.rejects(studyProject({ source, out: path.join(source, 'study'), typescript: compiler }), {
      code: 'STUDY_OUTPUT',
      message: 'Write the output outside the project.'
    });
    assert.equal(fs.existsSync(path.join(source, 'study')), false);
    const ledger = JSON.parse(fs.readFileSync(path.join(out, 'ledger.json'), 'utf8')),
      [unit, keeper, ...others] = ledger.units;
    assert.deepEqual(others, []);
    assert.deepEqual(
      [unit.id, unit.kind, unit.class, unit.file, unit.line],
      ['src/Main.ts', 'entry', 'Main', 'src/Main.ts', 1]
    );
    // Each thing stands once, at its line, by what a player notices of it.
    const lineOf = text => main.split('\n').findIndex(line => line.includes(text)) + 1,
      does = unit.does.map(one => [one.line, one.kind]);
    for (const [text, kind] of [
      ['this.onPlay, this', 'press'],
      ['egret.setInterval', 'timer'],
      ["getItem('coins')", 'save'],
      ['priceOf(round', 'rule'],
      ["setItem('coins'", 'save'],
      ['click_mp3', 'sound'],
      ['new egret.HttpRequest', 'request'],
      ['egret.Tween', 'motion']
    ])
      assert.equal(does.filter(([line, one]) => line === lineOf(text) && one === kind).length, 1, `${kind} at ${text}`);
    assert.match(unit.does.find(one => one.kind === 'request').what, /https:\/\/game\.example\/score/);
    // What only ties the program together is no thing that a player can do.
    assert.equal(
      does.some(([line]) => line === lineOf('ADDED_TO_STAGE')),
      false
    );
    assert.ok(unit.inner.some(one => one.line === lineOf('ADDED_TO_STAGE') && one.kind === 'lifecycle'));
    // A place that nothing calls is marked: the rewrite may leave it out.
    assert.deepEqual([keeper.id, keeper.kind], ['src/Score.ts', 'code']);
    assert.deepEqual(
      keeper.does.map(one => [one.id, one.unused ?? false]),
      [
        ['3 save', false],
        ['6 save', true]
      ]
    );

    assert.equal(ledger.engine, '5.4.1');
    assert.deepEqual(ledger.missing, [{ name: 'gone_png', where: ['resource/Home.exml'] }]);
    assert.deepEqual([ledger.play, ledger.drawn], [null, []]);
    for (const [file, ...words] of [
      ['README.md', 'What stops it from running', 'Nothing calls these', 'lonely_png', 'gone_png'],
      ['README.zh-CN.md', '为什么跑不起来', '没有代码用到的', 'lonely_png', 'gone_png']
    ])
      for (const one of words) assert.ok(fs.readFileSync(path.join(out, file), 'utf8').includes(one), one);
    const blank = JSON.parse(fs.readFileSync(path.join(out, 'design', 'ledger.json'), 'utf8'));
    assert.deepEqual(blank, JSON.parse(JSON.stringify(blankLedger(ledger.units))));
    assert.deepEqual(
      Object.keys(blank.units[unit.id].does),
      unit.does.map(one => one.id)
    );
    assert.match(blank.units[keeper.id].does['6 save'].note, /Nothing calls it/);
  }
);

test('a folder of `src` may be called like one beside it, and its sources are read all the same', compiles, async t => {
  const { 'src/Score.ts': score, ...others } = project,
    source = folder(t, { ...others, 'src/libs/Score.ts': score, 'libs/Other.ts': 'class Other { }\n' }),
    out = path.join(folder(t), 'study');
  await studyProject({ source, out, typescript: compiler });
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(out, 'ledger.json'), 'utf8')).units.map(one => one.id),
    ['src/Main.ts', 'src/libs/Score.ts']
  );
});

test('a ledger to fill in leaves out what only fits the engine to a platform', () => {
  const { units } = blankLedger([
    {
      id: 'src/Main.ts',
      kind: 'entry',
      does: [
        { id: '5 press', what: 'press btnPlay' },
        { id: '9 motion', what: 'fade', unused: true }
      ]
    },
    { id: 'src/ThemeAdapter.ts', kind: 'adapter', does: [] }
  ]);
  assert.deepEqual(units, {
    'src/Main.ts': {
      ...{ at: '', status: '', note: '' },
      does: {
        '5 press': { what: 'press btnPlay', at: '', status: '', note: '' },
        '9 motion': { what: 'fade', at: '', status: '', note: 'Nothing calls it in the original.' }
      }
    }
  });
});

test('places that the browser counted no run of are told from those that ran', compiles, () => {
  const load = createRequire(import.meta.url),
    ts = load(compiler);
  const source = `class Shop {
  open(coins: number) {
    if (coins > 10) {
      this.buy();
    } else {
      this.refuse();
    }
  }
  buy() {}
  refuse() {}
  later() {
    this.buy();
  }
}
new Shop().open(20);
`;
  const { outputText, sourceMapText } = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES5, sourceMap: true },
      fileName: 'Shop.ts'
    }),
    text = outputText.replace(/\/\/# sourceMappingURL.*\s*$/, '');
  /** What V8 says: whole functions, and the parts of them that ran another number of times. */
  const range = (from, to, count) => ({ startOffset: from, endOffset: to, count }),
    at = (words, after = 0) => text.indexOf(words, after),
    method = name => {
      const from = at(`Shop.prototype.${name} = `) + `Shop.prototype.${name} = `.length,
        to = at('};', from) + 1;
      return [from, to];
    },
    [open, buy, refuse, later] = ['open', 'buy', 'refuse', 'later'].map(method),
    other = at('else', open[0]);
  const functions = [
    { functionName: '', isBlockCoverage: true, ranges: [range(0, text.length, 1)] },
    { functionName: 'open', isBlockCoverage: true, ranges: [range(...open, 1), range(other, at('}', other) + 1, 0)] },
    { functionName: 'buy', isBlockCoverage: true, ranges: [range(...buy, 1)] },
    { functionName: 'refuse', isBlockCoverage: false, ranges: [range(...refuse, 0)] },
    { functionName: 'later', isBlockCoverage: false, ranges: [range(...later, 0)] }
  ];
  const runs = countsOf([{ source: text, functions }], text),
    ran = createRunCheck({ ts, script: { text, map: sourceMapText }, source, runs }),
    probe = words => source.indexOf(words);
  assert.equal(ran(probe('this.buy()')), true);
  assert.equal(ran(probe('this.refuse()')), false);
  assert.equal(ran(source.lastIndexOf('this.buy()')), false);
  assert.equal(ran(probe('new Shop()')), true);
});

const stage = {
  stage: [720, 1280],
  view: [10, 0, 360, 640],
  tree: {
    ...{ class: 'Stage', at: [0, 0, 720, 1280] },
    children: [
      { class: 'eui.Image', picture: 'bg_jpg', at: [0, 0, 720, 1280] },
      {
        ...{ class: 'List', id: 'list', at: [100, 200, 400, 300], clip: [100, 200, 400, 300] },
        children: [
          {
            class: 'Row',
            at: [100, 200, 400, 100],
            children: [
              { class: 'eui.Label', id: 'lblName', text: 'Rope', at: [120, 220, 80, 30] },
              { class: 'eui.Label', text: 'Buy', at: [400, 220, 60, 30] }
            ]
          },
          {
            class: 'Row',
            at: [100, 300, 400, 100],
            children: [
              { class: 'eui.Label', id: 'lblName', text: 'Lamp', at: [120, 320, 80, 30] },
              { class: 'eui.Label', text: 'Buy', at: [400, 320, 60, 30] }
            ]
          },
          // This row lies below the window of the list.
          {
            class: 'Row',
            at: [100, 600, 400, 100],
            children: [{ class: 'eui.Label', id: 'lblName', text: 'Hat', at: [120, 620, 80, 30] }]
          }
        ]
      },
      { class: 'eui.Label', text: 'Faint', alpha: 0.01, at: [0, 0, 80, 30] },
      {
        class: 'eui.Label',
        text: 'Read the news',
        at: [10, 900, 300, 30],
        links: [{ text: 'news', at: [120, 900, 80, 30] }]
      }
    ]
  }
};

test('steps find things by what a player sees, also beside another thing, and not what a list hides', () => {
  const find = what => findOnStage(stage, what);
  assert.deepEqual(find('Lamp').at, [120, 320, 80, 30]);
  assert.equal(find('Hat'), null);
  assert.equal(find('Faint'), null);
  assert.equal(find('Nothing'), null);
  assert.deepEqual(find({ picture: 'bg_jpg' }).at, [0, 0, 720, 1280]);
  assert.deepEqual(find({ text: 'Buy', near: 'Rope' }).at, [400, 220, 60, 30]);
  assert.deepEqual(find({ text: 'Buy', near: 'Lamp' }).at, [400, 320, 60, 30]);
  assert.equal(find({ text: 'Buy', near: 'Nothing' }), null);
  // The one that is drawn last lies on top. `nth` counts in the order they are drawn.
  assert.deepEqual(find('Buy').at, [400, 320, 60, 30]);
  assert.deepEqual(find({ text: 'Buy', nth: 0 }).at, [400, 220, 60, 30]);
  assert.deepEqual(find({ has: 'the ne' }).at, [10, 900, 300, 30]);
  assert.deepEqual(find('news').at, [120, 900, 80, 30]);
  assert.deepEqual(find({ name: 'lblName', nth: 0 }).text, 'Rope');
  // A picture that came over twice has a slot of its own, and is still found by what the original called it.
  const cake = { class: 'Image', picture: 'cake-whole', called: 'cake', at: [0, 0, 86, 86] },
    shelf = { stage: [720, 1280], tree: { class: 'Stage', at: [0, 0, 720, 1280], children: [cake] } };
  for (const picture of ['cake', 'cake-whole']) assert.deepEqual(findOnStage(shelf, { picture }).at, cake.at);
  assert.equal(findOnStage(shelf, { picture: 'whole' }), null);
  assert.deepEqual(inPage(stage, [360, 640]), [190, 320]);
});

test('objects know what they are by what holds them, and how much of them is seen', () => {
  const all = drawn(stage),
    names = all.filter(one => one.id === 'lblName');
  assert.deepEqual(new Set(names.map(one => one.path)), new Set(['/Stage/list/Row/lblName']));
  assert.deepEqual(
    all.filter(one => one.text === 'Buy').map(one => one.path),
    ['/Stage/list/Row/eui.Label 2', '/Stage/list/Row/eui.Label 2']
  );
  assert.deepEqual(names[0].within, [100, 200, 500, 500]);
  assert.equal(
    all.some(one => one.text === 'Faint'),
    false
  );
  // A picture that is turned by a quarter and twice as large.
  const turned = { at: [100, 100, 40, 20], scale: [2, 2], turned: 90, leans: 90 };
  assert.deepEqual(boxOf(turned).map(Math.round), [60, 100, 100, 180]);
  assert.deepEqual(middleOf(turned).map(Math.round), [80, 140]);
});

/**
 * A small game: a loading screen, a title 76 frames later, and what lies behind its buttons. A button leads to the screen
 * of its name, or to the one that `leads` names instead. A `curtain` hides each for so many frames.
 */
function smallGame(
  buttons = { Title: ['Shop', 'Map'], Shop: ['Lamp oil'], Map: [] },
  leads = {},
  { curtain = () => 0 } = {}
) {
  let frames = 0,
    lifts = 76,
    screen = 'Title';
  const taps = [],
    label = (n, text, y) => ({ n, class: 'eui.Label', text, at: [100, y, 200, 40] }),
    shown = () => (frames < lifts ? [] : buttons[screen]),
    side = {
      taps,
      get frames() {
        return frames;
      },
      step: async (count = 1) => void (frames += count),
      async scene() {
        const holder = frames < 76 ? 'Loading' : frames < lifts ? 'Curtain' : screen,
          words = frames < 76 ? ['Wait a moment'] : shown(),
          children = words.map((text, index) =>
            label(index + 2, text, Math.min(100, 1200 / words.length) * (index + 1))
          );
        return {
          stage: [720, 1280],
          tree: {
            n: 0,
            class: 'egret.Stage',
            at: [0, 0, 720, 1280],
            children: [{ n: 1, class: holder, at: [0, 0, 720, 1280], children }]
          }
        };
      },
      pressable: async () => shown().map((_, index) => ({ kind: 'tap', n: index + 2 })),
      async until(what) {
        for (; !findOnStage(await side.scene(), what); frames += 2) assert.ok(frames < 1800, `${what} never came`);
      },
      async tapOn(what) {
        await side.until(what);
        taps.push(`${what} at ${frames}`);
        const next = leads[what] ?? what;
        if (buttons[next]) screen = next;
        frames += 5;
        lifts = frames + curtain(what);
      },
      shot: () => side.step(42),
      close: async () => {}
    };
  return side;
}

test('steps that the exploration writes press the same things in the same frames as it did', async () => {
  const games = [],
    open = async () => games[games.push(smallGame()) - 1],
    { files, screens, trouble } = await exploreGame({ open, milliseconds: 60000, pause: 42 });
  assert.deepEqual([files.length, trouble], [3, []]);
  assert.deepEqual(
    screens.map(one => one.title),
    ['title', 'shop', 'map']
  );
  const played = [];
  for (const { text } of files) {
    assert.match(text, /until\("Shop"/, 'The loading screen says nothing about when the game is there.');
    const game = smallGame(),
      steps = await import(`data:text/javascript,${encodeURIComponent(text)}`);
    await steps.default(game);
    played.push(game.taps);
  }
  // The first game only tells what to wait for, and in the last one the title was watched for a while.
  assert.deepEqual(
    played,
    games.slice(1).map(one => one.taps)
  );
  assert.deepEqual(played, [['Shop at 158', 'Lamp oil at 245'], ['Map at 116'], []]);
});

test('the exploration drags a list from where the finger stays on it, and so do its steps', async () => {
  const drags = [],
    open = async () => {
      const game = smallGame({ Title: ['Silk', 'Lamp oil', 'Rope'] });
      return Object.assign(game, {
        pressable: async () => (game.frames < 76 ? [] : [{ kind: 'drag', n: 1, by: [0, -140] }]),
        dragOn: async (what, by) => void drags.push([what, ...by])
      });
    },
    { files } = await exploreGame({ open, milliseconds: 60000, pause: 42 });
  assert.deepEqual(drags[0], ['Lamp oil', 0, -140]);
  assert.match(files.map(one => one.text).join(), /dragOn\("Lamp oil", \[0,-140\]\)/);
});

test('the exploration goes no way for ever', async () => {
  // What is first seen after the last press that a way may have.
  const rooms = Array.from({ length: 20 }, (_, n) => `Room ${'abcdefghijklmnopqrst'[n]}`),
    row = Object.fromEntries(['Title', ...rooms].map((name, n) => [name, rooms.slice(n, n + 1)])),
    long = await exploreGame({ open: async () => smallGame(row), milliseconds: 3000, pause: 42 });
  assert.deepEqual([long.screens.length, long.left], [21, []]);
  // Chance leads to another screen, which has a button of the same name.
  const shops = { Title: ['Shop'], Shop: ['Lamp oil', 'Silk'], 'Lamp oil': [], Closed: ['Silk'] };
  let opened = 0;
  const open = async () => smallGame(shops, ++opened > 2 ? { Shop: 'Closed' } : {}),
    { left } = await exploreGame({ open, milliseconds: 3000, pause: 42 });
  assert.deepEqual(left, []);
  assert.ok(opened < 10);
});

test('a page that breaks costs its own way, and the exploration goes on without it', async () => {
  let opened;
  const explore = (spoil, more) => {
      opened = 0;
      const open = async () => {
        const game = smallGame();
        spoil(++opened, game);
        return game;
      };
      return exploreGame({ open, milliseconds: 60000, pause: 42, ...more });
    },
    fail = message => {
      throw new Error(message);
    },
    closed = 'page.goto: Timeout 1ms exceeded.';
  // The first page may be slow to come as well.
  const slow = await explore(number => number < 3 && fail(closed));
  assert.deepEqual([slow.screens.length, slow.trouble], [3, [closed]]);
  const never = await explore(number => number > 2 && fail(`${closed}\nCall log:`));
  assert.deepEqual([never.files.map(one => one.name), never.trouble], [['01-shop'], [closed]]);
  assert.ok(opened < 12, 'nobody asks for ever');
  await assert.rejects(
    explore(number => number > 1 && fail(closed)),
    /Timeout/
  );
  const crashed = await explore((number, game) => {
    if (number === 3) game.scene = async () => fail('page.evaluate: Target crashed');
  });
  assert.deepEqual([crashed.screens.length, crashed.trouble], [3, ['page.evaluate: Target crashed']]);

  // The third game is caught in a loop, until the browser breaks it off.
  let broken = 0;
  const caught = await explore(
    (number, game) => {
      if (number !== 3) return;
      game.tapOn = () => new Promise(() => {});
      game.breakOff = async () => void broken++;
    },
    { answer: 40 }
  );
  assert.deepEqual([broken, caught.trouble.length, caught.files.length], [1, 1, 2]);
});

test('what comes behind a curtain is waited for each time', async () => {
  const buttons = { Title: ['Shop'], Shop: ['Lamp oil'], 'Lamp oil': ['Wick'], Wick: [] },
    games = [],
    open = async () => games[games.push(smallGame(buttons, {}, { curtain: () => 200 })) - 1],
    { screens, left } = await exploreGame({ open, milliseconds: 60000, pause: 42 });
  assert.deepEqual([screens.map(one => one.title), left], [['title', 'curtain', 'shop', 'lamp-oil', 'wick'], []]);
  // It is no round of the game, after which everything would be pressed again. Each screen is only watched for a while.
  assert.deepEqual(
    games.map(one => one.taps.map(tap => tap.replace(/ at .*/, ''))),
    [[], ['Shop', 'Lamp oil', 'Wick'], [], ['Shop'], ['Shop', 'Lamp oil']]
  );
});

test('a way that is long by the time a curtain falls is gone on with behind it', async () => {
  const names = Array.from({ length: 19 }, (_, n) => `Room ${String.fromCharCode(97 + n)}`),
    buttons = { Title: [names[0]], ...Object.fromEntries(names.map((one, n) => [one, names.slice(n + 1, n + 2)])) },
    // It falls once in the beginning, and again after as many presses as a way gets.
    curtain = what => (['Room a', 'Room q'].includes(what) ? 200 : 0),
    open = async () => smallGame(buttons, {}, { curtain }),
    { screens, left } = await exploreGame({ open, milliseconds: 60000, pause: 42 });
  assert.deepEqual([screens.length, screens.at(-1).title, left], [21, 'room-s', []]);
});

test('a game that shows itself for ever keeps nobody from the rest of it', async () => {
  const open = async () => {
      const game = smallGame({ Title: ['Demo', 'Shop'], Demo: [], Shop: ['Lamp oil'], 'Lamp oil': [] }),
        { scene } = game;
      // Two scenes take turns by themselves, and nothing can be pressed on them.
      game.scene = async () => {
        const told = await scene(),
          [holder] = told.tree.children;
        if (holder.class === 'Demo' && game.frames % 600 < 300) holder.class = 'Demo2';
        return told;
      };
      return game;
    },
    { screens } = await exploreGame({ open, milliseconds: 1500, pause: 42 });
  assert.ok(screens.some(one => one.title === 'lamp-oil'));
});

test('a talk is pressed on until it ends, and what only looks different is not pressed for ever', async () => {
  /** A talk that lies over the whole stage. Its words are beside what takes the press. */
  const talking = lines => {
    let said = 0,
      frames = 0;
    const node = (n, more) => ({ n, at: [0, 0, 720, 1280], ...more }),
      side = {
        get frames() {
          return frames;
        },
        step: async (count = 1) => void (frames += count),
        async scene() {
          const children =
            said < lines.length
              ? [
                  node(2, { class: 'eui.Image', picture: 'mask_png' }),
                  node(3, { class: 'eui.Label', text: lines[said] })
                ]
              : [node(2, { class: 'eui.Label', text: 'Set sail' })];
          const holder = node(1, { class: said < lines.length ? 'Talk' : 'Home', children });
          return { stage: [720, 1280], tree: node(0, { class: 'egret.Stage', children: [holder] }) };
        },
        pressable: async () => [{ kind: 'tap', n: 2 }],
        until: async () => {},
        tapOn: async () => void said++,
        close: async () => {}
      };
    return side;
  };
  const explore = lines =>
      exploreGame({ open: async () => talking(lines), milliseconds: 60000, pause: 42 }).then(({ screens }) =>
        screens.map(one => one.title)
      ),
    lines = ['The lamps are lit again.', 'You are new here.', 'I am.', 'See the workshop first.', 'Mind the wind.'];
  assert.deepEqual(await explore(lines), ['talk', 'home']);
  assert.deepEqual(await explore(Array(20).fill(lines.slice(0, 2)).flat()), ['talk']);
});

test('of too many ways those that show the most are kept, and how many were left out is told', async () => {
  const letters = [...'abcdefgh'],
    rooms = letters.flatMap(one => letters.map(other => `Room ${one}${other}`)),
    buttons = { Title: rooms, ...Object.fromEntries(rooms.map(one => [one, []])), 'Room hh': ['Cellar'], Cellar: [] },
    { files, dropped } = await exploreGame({ open: async () => smallGame(buttons), milliseconds: 60000, pause: 42 });
  assert.equal(files.length, 60);
  assert.ok(files.some(one => one.screens.includes('cellar')));
  // One for each room, and two more to watch the screens on which something could be pressed.
  assert.equal(dropped, 6);
});

test('what can be pressed and has no name is told with its place', async () => {
  const game = smallGame({ Title: ['Shop'], Shop: [] }),
    { scene, pressable } = game;
  Object.assign(game, {
    async scene() {
      const told = await scene();
      told.tree.children.push({ n: 9, class: 'Boat', at: [300, 800, 100, 60] });
      return told;
    },
    pressable: async () => [...(await pressable()), { kind: 'tap', n: 9 }]
  });
  const { left } = await exploreGame({ open: async () => game, milliseconds: 60000, pause: 42 });
  assert.ok(left.includes('title: tap Boat at 350,830, without words or a picture'));
});

test('steps files bring what the browser kept, and what the page is asked with', async t => {
  const dir = folder(t, {
    'first.mjs': 'export default async player => player.shot("home");\n',
    'again/first.mjs':
      "export const storage = { coins: '12' };\nexport const query = 'guide=0&seed=3';\nexport default async () => {};\n",
    'none.mjs': 'export const steps = 1;\n'
  });
  const steps = await loadSteps([path.join(dir, 'first.mjs'), path.join(dir, 'again', 'first.mjs')], 'STUDY_INPUT');
  assert.deepEqual(
    steps.map(({ name, storage, query }) => [name, storage, query]),
    [
      ['first', undefined, undefined],
      ['first-2', { coins: '12' }, 'guide=0&seed=3']
    ]
  );
  await assert.rejects(loadSteps(path.join(dir, 'none.mjs'), 'STUDY_INPUT'), {
    code: 'STUDY_INPUT',
    message: /exports no default function/
  });
  await assert.rejects(loadSteps(path.join(dir, 'gone.mjs'), 'STUDY_INPUT'), { code: 'STUDY_INPUT' });
  assert.deepEqual(await loadSteps(undefined, 'STUDY_INPUT'), []);
  // The command line has the last word.
  assert.equal(queryOf({ query: ['seed=7', 'a=1&a=2'] }, steps[1].query), '?guide=0&seed=7&a=1&a=2');
  assert.equal(queryOf({}), '');
  assert.deepEqual(controlOf({ seed: 9 }, steps[1].storage).storage, { coins: '12' });
  assert.equal(controlOf({}).storage, null);
});

test('settings that a script of the page puts together are those of the page that ran', () => {
  const written = {
      'content-width': "' + urlParam['egretWidth'] + '",
      'scale-mode': "' + mode + '",
      'entry-class': 'Main',
      orientation: 'landscape ',
      'show-fps-style': 'x:0,y:0,size:12,textColor:0xffffff,bgAlpha:0.9'
    },
    { 'entry-class': entry, orientation, 'show-fps-style': style } = written;
  assert.deepEqual(settingsOf(written, { 'content-width': '580', 'entry-class': 'Other', 'frame-rate': '30' }), {
    'content-width': '580',
    'frame-rate': '30',
    ...{ 'entry-class': entry, orientation, 'show-fps-style': style }
  });
  assert.deepEqual(Object.keys(settingsOf(written)), ['entry-class', 'orientation', 'show-fps-style']);
});

test('a page in which no game came up is told, and not taken for a game that was seen', () => {
  const lacks = { code: 'PORT_MODULE', path: 'libs/modules/egret', message: 'gone' },
    page = { name: '000-start', picture: 'pictures/000-start.png' };
  assert.deepEqual(stopsOf([], { scenes: [page, { ...page, outline: 'pictures/000-start.txt' }] }), []);
  assert.deepEqual(stopsOf([lacks], null), [lacks]);
  const says = (seen, ...words) => {
    const [stop, ...others] = stopsOf([], seen);
    assert.deepEqual([stop.code, stop.path, others], ['STUDY_NOT_BEGUN', 'index.html', []]);
    for (const word of words) assert.match(stop.message, word);
  };
  says({ scenes: [page] }, /The pictures show what it waits for.*--query/);
  // The game itself went wrong, or the steps did.
  const errors = [
    'missing file: /a.png',
    'logged exception: TypeError: no user: 7 |     at Main.start (/js/main.js:1:9)'
  ];
  says({ scenes: [page], errors }, /It threw `TypeError: no user: 7`/);
  // Without its files a game stays black, and says so to nobody.
  says({ scenes: [page], errors: errors.slice(0, 1) }, /came up in it\. Its folder has no \/a\.png\. .*build it again/);
  says(
    { scenes: [page], failures: ['Error: The time ran out. |     at'] },
    /came up in it\. Error: The time ran out\. /
  );
  says({ scenes: [], failures: ['start: Error: Nothing on the stage shows "Go". |     at'] }, /"Go"\.$/);
  says({ scenes: [] }, /took no picture.*`await`/);
});

test('every picture of a study has a file of its own, and a study that fails leaves no folder', async t => {
  // A browser as far as a study needs one: its pages show one small picture, and no game comes up in them.
  const data = PNG.sync.write(new PNG({ width: 40, height: 40 })).toString('base64'),
    dir = folder(t, {
      'playwright.mjs': `const coverage = { startJSCoverage: async () => {}, stopJSCoverage: async () => [] },
        evaluate = async run => (run.name === 'drawnPictures' ? [] : null),
        page = { coverage, evaluate, on() {}, addInitScript() {}, goto() {} },
        send = async () => ({ data: '${data}' }),
        context = { newPage: async () => page, newCDPSession: async () => ({ send }), close: async () => {} };
        export const chromium = { launch: async () => ({ newContext: async () => context, close: async () => {} }) };`,
      'game/index.html': '<!doctype html>',
      'game/manifest.json': { initial: [], game: [] },
      'level.mjs': "export default player => player.shot('2-start');\n",
      'level-2.mjs': "export default player => player.shot('start');\n"
    }),
    [source, playwright, ...steps] = ['game', 'playwright.mjs', 'level.mjs', 'level-2.mjs'].map(name =>
      path.join(dir, name)
    ),
    given = { ...{ source, playwright, steps, view: '40x40' }, old: source, out: path.join(dir, 'study') };
  await assert.rejects(studyProject({ ...given, view: 'large' }), /--view/);
  assert.equal(fs.existsSync(given.out), false);
  await studyProject(given);
  const { scenes } = JSON.parse(fs.readFileSync(path.join(given.out, 'ledger.json'), 'utf8')).play;
  assert.deepEqual(
    scenes.map(one => one.name),
    ['level: 2-start', 'level-2: start']
  );
  assert.equal(new Set(scenes.map(one => one.picture)).size, 2);
  for (const { picture } of scenes) assert.ok(fs.existsSync(path.join(given.out, picture)), picture);
});

test('some steps files are played at a time, and the results keep their order', async () => {
  let running = 0,
    most = 0;
  const results = await abreast([30, 1, 20, 1, 1, 1], async wait => {
    most = Math.max(most, ++running);
    await new Promise(resolve => setTimeout(resolve, wait));
    running--;
    return wait * 2;
  });
  assert.deepEqual(results, [60, 2, 40, 2, 2, 2]);
  assert.ok(most <= 3);
  assert.deepEqual(await abreast([], assert.fail), []);
  // Three at once took nine gigabytes on the screen of a phone: a computer with less plays fewer of them.
  const lanes = (cores, gigabytes) => lanesFor(cores, gigabytes * 2 ** 30);
  assert.deepEqual(
    [lanes(14, 64), lanes(32, 24), lanes(8, 16), lanes(8, 8), lanes(4, 64), lanes(2, 4)],
    [3, 3, 2, 1, 1, 1]
  );
});

/** What the scripts of a small game do. `declared` is what its engine declares. */
function read(t, files, { declared = '', sounds = [] } = {}) {
  const { 'src/Main.ts': _, 'src/Score.ts': __, ...rest } = project,
    owner = folder(t, { ...rest, 'src/Main.ts': '', 'libs/modules/egret/egret.d.ts': declared, ...files });
  return readSources({
    words: EGRET5_WORDS,
    ...{ compiler: findCompiler(compiler, owner).compiler, project: readClassicProject(owner, {}), entry: 'Main' },
    resources: new Map(sounds.map(name => [name, { name, type: 'sound' }]))
  });
}
const things = ({ units }) =>
  units.flatMap(({ file, does }) => does.map(one => `${file}:${one.line} ${one.kind} ${one.what}`));

test('sources may lie in a folder that is called scripts, libs or template', compiles, t => {
  const score = "egret.localStorage.setItem('best', '1');\n",
    kept = "save egret.localStorage.setItem('best', '1')";
  const found = read(t, {
    ...{ 'src/scripts/A.ts': score, 'src/libs/B.ts': score, 'src/template/C.ts': score },
    // The tools of the engine have these beside the sources.
    ...{ 'scripts/config.ts': score, 'libs/D.ts': score }
  });
  assert.deepEqual(things(found), [
    `src/libs/B.ts:1 ${kept}`,
    `src/scripts/A.ts:1 ${kept}`,
    `src/template/C.ts:1 ${kept}`
  ]);
});

test('calls to scripts of others are told, also where the game takes them from the window', compiles, t => {
  const found = read(t, {
    'src/Pay.ts': `class Pay {
  public static open(order: any): void {
    window['wx']['requestPayment'](order);
    (window as any).tracker.send('pay');
    (window as any).Pay.close();
    window['RES'].getRes('a_png');
    window['setTimeout'](() => Pay.close(), 10);
    window.bank.open();
    window['mine'].close();
  }
  public static close(): void {}
}
interface Window { bank: any; RES: any }
window['mine'] = Pay;
window['tracker'] = window['tracker'] || {};
`
  });
  assert.deepEqual(
    things(found).filter(one => one.includes(' sdk ')),
    [
      "src/Pay.ts:3 sdk window['wx']['requestPayment'](order)",
      "src/Pay.ts:4 sdk (window as any).tracker.send('pay')",
      'src/Pay.ts:8 sdk window.bank.open()'
    ]
  );
  assert.deepEqual(found.outside.map(({ name, uses }) => [name, uses]).sort(), [
    ['bank', { open: ['src/Pay.ts:8'] }],
    ['tracker', { send: ['src/Pay.ts:4'] }],
    ['wx', { requestPayment: ['src/Pay.ts:3'] }]
  ]);
});

test('a size, a pace and a number of fingers that the code gives the stage are told', compiles, t => {
  const files = {
      'src/Main.ts': `class Main extends eui.UILayer {
  protected createChildren(): void {
    this.stage.frameRate = 30;
    this.stage.maxTouches = 1;
    this.stage.setContentSize(720, 1280);
  }
}
`
    },
    declared = `declare namespace egret {
  class Stage { frameRate: number; maxTouches: number; setContentSize(width: number, height: number): void }
}
declare namespace eui { class UILayer { stage: egret.Stage } }
`;
  assert.deepEqual(things(read(t, files, { declared })), [
    'src/Main.ts:3 screen this.stage.frameRate = 30',
    'src/Main.ts:4 screen this.stage.maxTouches = 1',
    'src/Main.ts:5 screen this.stage.setContentSize(720, 1280)'
  ]);
});

test('a sound that a helper plays is told where the game names it', compiles, t => {
  const files = {
      'src/Sfx.ts': `class Sfx {
  public static play(name: string): void {
    const sound: egret.Sound = RES.getRes(name + '_wav');
    if (sound) sound.play(0, 1);
  }
}
`,
      'src/Main.ts': `Sfx.play('paper');
Sfx.play('');
`
    },
    declared = `declare namespace egret { class Sound { play(startTime?: number, loops?: number): any } }
declare namespace RES { function getRes(key: string): any }
`;
  assert.deepEqual(things(read(t, files, { declared, sounds: ['paper_wav'] })), [
    "src/Main.ts:1 sound Sfx.play('paper')",
    "src/Sfx.ts:3 sound name + '_wav': paper_wav",
    'src/Sfx.ts:4 sound sound.play(0, 1)'
  ]);
});

test('a button ran when its own answer did, and not when its answer was only made ready', compiles, t => {
  const files = {
    'src/Panel.ts': `class Panel extends eui.Component {
  protected close(): void {
    this.visible = false;
  }
}
`,
    'src/Shop.ts': `class Shop extends Panel {
  private btnBuy: eui.Button;
  private btnHelp: eui.Button;
  private btnClose: eui.Button;
  private btnMore: eui.Button;
  private btnBack: eui.Button;
  public constructor() {
    super();
    this.btnBuy.addEventListener(egret.TouchEvent.TOUCH_TAP, this.onTap, this);
    this.btnHelp.addEventListener(egret.TouchEvent.TOUCH_TAP, this.onTap, this);
    this.btnClose.addEventListener(egret.TouchEvent.TOUCH_TAP, this.close, this);
    this.btnMore.addEventListener(egret.TouchEvent.TOUCH_TAP, window['more'], this);
  }
  private onTap(e: egret.TouchEvent): void {
    switch (e.currentTarget) {
      case this.btnBuy:
        this.pay(3);
        break;
      case this.btnHelp:
        this.help();
        break;
    }
  }
  private again(): void {
    this.btnBack.addEventListener(egret.TouchEvent.TOUCH_TAP, this.pay, this);
  }
  private pay(coins: number): void {}
  private help(): void {}
}
new Shop();
`
  };
  const { units } = read(t, files),
    // The browser saw all of the code run but these places.
    checks = new Map(
      Object.entries(files).map(([file, text]) => [
        file,
        at => !['this.help();', 'this.visible', 'this.btnBack'].some(one => text.startsWith(one, at))
      ])
    );
  for (const unit of units) noteRuns(unit, checks);
  assert.deepEqual(
    units
      .find(unit => unit.class === 'Shop')
      .does.filter(one => one.kind === 'press')
      .map(one => [one.what.split(' ')[0], one.ran]),
    [
      ['this.btnBuy', true],
      ['this.btnHelp', false],
      ['this.btnClose', false],
      // Nobody finds this answer, so nothing is known.
      ['this.btnMore', undefined],
      // Its answer ran for another button. This one was never made ready.
      ['this.btnBack', false]
    ]
  );
});

test('addresses that gave the original nothing are named, and a study from before that has none', () => {
  const told = (play, zh) =>
    readme(
      {
        ...{
          page: {},
          modules: [],
          skins: [],
          resources: [],
          drawn: [],
          missing: [],
          outside: [],
          stops: [],
          notes: []
        },
        ...{ play: { scenes: [], sounds: [], failures: [], errors: [], ...play }, problems: [], units: [] }
      },
      zh
    );
  const unanswered = ['https://faces.test', 'wss://shop.test'];
  assert.match(
    told({ unanswered }),
    /^## Addresses that gave nothing\n\n.+\n\n- https:\/\/faces\.test\n- wss:\/\/shop\.test$/m
  );
  assert.match(told({ unanswered }, true), /^## 没有取到东西的网址\n\n.+\n\n- https:\/\/faces\.test$/m);
  assert.doesNotMatch(told({}), /Addresses/);
});

test('what may not have run is told beside what did not, unless nothing was counted', () => {
  const told = (...runs) =>
    readme({
      ...{ page: {}, modules: [], skins: [], resources: [], drawn: [], missing: [], outside: [], stops: [], notes: [] },
      ...{ play: { scenes: [], sounds: [], failures: [], errors: [] }, problems: [] },
      units: [{ file: 'A.ts', does: runs.map((ran, i) => ({ kind: 'press', line: i + 1, what: 'button', ran })) }]
    });
  const counted = told(true, false, undefined);
  assert.match(counted, /The run came to 1 of them\./);
  assert.match(
    counted,
    /## Not reached yet\n\n.*\n\n- A\.ts:2 press: button\n- A\.ts:3 press: button \(nothing tells whether it ran\)\n$/
  );
  // Another compiler wrote this build, so its counts fit no source.
  const other = told(undefined, undefined);
  assert.match(other, /Nothing tells which of them the run came to\./);
  assert.doesNotMatch(other, /Not reached yet/);
});

test('what is read first says the same in English and in Chinese', () => {
  const where = ['src/A.ts'],
    ledger = {
      ...{ engine: '5.4.1', migrate: '1.7.0', modules: ['egret', 'eui'], notes: [{ path: '.', message: 'No theme.' }] },
      page: { 'content-width': 640, 'content-height': 1136, 'scale-mode': 'fixedWidth', 'frame-rate': 60 },
      stops: [{ path: 'src', message: 'No entry.' }],
      units: [
        {
          file: 'src/A.ts',
          does: [
            { kind: 'press', line: 2, what: 'button', ran: true },
            { kind: 'press', line: 3, what: 'button', ran: false },
            { kind: 'sound', line: 4, what: 'tap_mp3' },
            ...Array.from({ length: 203 }, (_, i) => ({ kind: 'press', line: i + 9, what: 'old', unused: true }))
          ]
        }
      ],
      skins: [{ file: 'resource/Home.exml', seen: [] }],
      resources: ['image', 'sound'].map(type => ({ name: type, type, uses: [] })),
      drawn: [{ name: 'spark' }],
      missing: [{ name: 'gone_png', where: ['resource/Home.exml'] }],
      outside: [{ name: 'wx', from: 'a platform', uses: { login: where } }],
      play: {
        scenes: [{ name: 'home', picture: 'pictures/home.png', outline: 'pictures/home.txt', frame: 90 }],
        ...{ sounds: [], failures: ['The time ran out.'], errors: [] }
      },
      problems: []
    },
    [english, chinese] = [readme(ledger), readme(ledger, true)],
    shape = text => text.split('\n').map(line => /^(?:#+ |- |\| )?/.exec(line)[0]);
  assert.deepEqual(shape(chinese), shape(english));
  assert.equal(shape(english).filter(mark => mark === '## ').length, 10);
  for (const line of chinese.split('\n'))
    if (/^(?:# |## |\| [^-])/.test(line)) assert.match(line, /\p{Script=Han}/u, line);
  assert.doesNotMatch(english.split('\n').slice(1).join('\n'), /\p{Script=Han}/u);
  for (const text of [english, chinese]) assert.doesNotMatch(text, /undefined|NaN|\[object /);
  assert.match(chinese, /## 还没走到的地方\n\n.*\n\n- src\/A\.ts:3 press: button\n/);
});

test('a class that nothing names is no gap of the steps, and is not called unused when it ran', compiles, t => {
  const files = {
    'src/Old.ts': `class Old {
  public go(): void {
    egret.localStorage.setItem('old', '1');
  }
}
`,
    // Something else is called by the same name.
    'src/Used.ts': `class Used {
  public go(): void {}
}
new Used().go();
`
  };
  const marked = has => {
    const unit = read(t, files).units.find(one => one.class === 'Old');
    noteRuns(unit, new Map([['src/Old.ts', () => has]]));
    return [unit.unused, unit.does.map(({ ran, unused }) => ({ ran, unused }))];
  };
  assert.deepEqual(marked(false), [true, [{ ran: false, unused: true }]]);
  // A game may put the name together, as in `new window['O' + 'ld']()`.
  assert.deepEqual(marked(true), [undefined, [{ ran: true, unused: undefined }]]);
});

test('a page that no longer answers is told to go on, so that everything else can be asked of it', async () => {
  const side = { frames: 3, failures: [], breakOff: async () => true };
  await playSide(side, () => new Promise(() => {}), 1);
  assert.match(side.failures.join('\n'), /The time ran out.*\n.*a loop of the game never ends/);
  const healthy = { frames: 3, failures: [], breakOff: async () => false };
  await playSide(healthy, async () => {}, 1000);
  assert.deepEqual(healthy.failures, []);
});

test('sounds that hold the same are told apart by the file that the game asked for', t => {
  const files = { 'click.mp3': 'tick', 'shop.mp3': 'tick', 'gold.mp3': 'cling' },
    sounds = [...Object.keys(files), 'gone.mp3'].map(file => ({ name: file.replace('.', '_'), type: 'sound', file })),
    soundOf = nameSounds(folder(t, files), sounds),
    [tick, cling] = ['tick', 'cling'].map(text => createHash('sha256').update(text).digest('hex'));
  assert.equal(soundOf(tick, 'click.mp3'), 'click_mp3');
  assert.equal(soundOf(tick, 'shop.mp3?v=3'), 'shop_mp3');
  assert.equal(soundOf(cling, 'web audio 1.2 s'), 'gold_mp3');
  // The bytes alone do not say which one it was.
  assert.deepEqual(soundOf(tick, 'web audio 0.1 s'), ['click_mp3', 'shop_mp3']);
  assert.equal(soundOf(undefined, 'click.mp3'), undefined);
});

test('a list of resources with a broken entry is read, and the entry is told', compiles, async t => {
  const { groups, resources } = project['resource/default.res.json'],
    source = folder(t, {
      ...project,
      'resource/default.res.json': { groups, resources: [{ name: 'half_png', type: 'image' }, null, ...resources] },
      'resource/empty.res.json': 'null'
    }),
    out = path.join(folder(t), 'study'),
    { problems } = await studyProject({ source, out, typescript: compiler }),
    known = JSON.parse(fs.readFileSync(path.join(out, 'ledger.json'), 'utf8')).resources;
  assert.deepEqual(
    known.map(({ name, missing }) => [name, missing]),
    [['half_png', true], ...resources.map(({ name }) => [name, undefined])]
  );
  assert.deepEqual(problems, [
    'resource/default.res.json: an entry lacks its name or url: {"name":"half_png","type":"image"}',
    'resource/default.res.json: an entry lacks its name or url: null'
  ]);
});

test('a theme with a byte order mark still says which class wears which skin', compiles, async t => {
  const source = folder(t, {
      ...project,
      'resource/default.thm.json': '\uFEFF' + JSON.stringify({ skins: { Score: 'resource/Home.exml' } }),
      'resource/broken.thm.json': '{ "skins": '
    }),
    out = path.join(folder(t), 'study'),
    { problems } = await studyProject({ source, out, typescript: compiler }),
    { units } = JSON.parse(fs.readFileSync(path.join(out, 'ledger.json'), 'utf8'));
  assert.deepEqual(units.find(unit => unit.class === 'Score').skins, ['resource/Home.exml']);
  assert.match(problems.join('\n'), /^resource\/broken\.thm\.json: .+$/);
});

test('an option that does not fit is told before anything is written', compiles, async t => {
  const dir = folder(t, {
      'kept.json': 'coins=7',
      'steps.mjs': 'export default async player => {\n  await player.shot("home";\n};\n'
    }),
    [storage, steps] = ['kept.json', 'steps.mjs'].map(name => path.join(dir, name)),
    source = folder(t, project),
    out = path.join(folder(t), 'study'),
    study = options => studyProject({ source, out, typescript: compiler, ...options });
  await assert.rejects(study({ view: '720' }), { code: 'COMPARE_INPUT', message: /--view/ });
  await assert.rejects(study({ storage }), { code: 'COMPARE_INPUT', message: /--storage/ });
  await assert.rejects(study({ steps }), { code: 'STUDY_INPUT', message: /steps\.mjs cannot be read: / });
  assert.equal(fs.existsSync(out), false);
});

test('what a press is called by is what the game itself holds, before what chance put together', () => {
  const told = {
      stage: [720, 1280],
      tree: {
        ...{ n: 0, class: 'egret.Stage', at: [0, 0, 720, 1280] },
        children: [
          {
            ...{ n: 1, class: 'Row', at: [0, 100, 720, 100] },
            children: [
              { n: 2, class: 'eui.Label', text: 'Mira of the Swift Gull', at: [20, 120, 300, 40] },
              { n: 3, class: 'eui.Label', text: 'Befriend', at: [500, 120, 160, 40] }
            ]
          }
        ]
      }
    },
    holds = text => text === 'Befriend';
  assert.equal(nameOnStage(told, 1), 'Mira of the Swift Gull');
  assert.equal(nameOnStage(told, 1, holds), 'Befriend');
  assert.equal(
    nameOnStage(told, 1, () => false),
    'Mira of the Swift Gull'
  );
});

// Break caught: a list that was dragged by its first row, so the finger left it on its way and Egret 5 let go of it.
test('what is dragged is taken where the finger stays on it the whole way', () => {
  const rows = [
      ['Silk', 110],
      ['Lamp oil', 300],
      ['Rope', 500]
    ],
    told = {
      stage: [720, 1280],
      tree: {
        ...{ n: 0, class: 'egret.Stage', at: [0, 0, 720, 1280] },
        children: [
          {
            ...{ n: 1, class: 'eui.Scroller', at: [0, 100, 720, 500] },
            children: rows.map(([text, top], n) => ({ n: n + 2, class: 'eui.Label', text, at: [20, top, 200, 40] }))
          }
        ]
      }
    };
  assert.equal(nameOnStage(told, 1), 'Silk');
  assert.equal(nameOnStage(told, 1, undefined, [0, 200]), 'Silk');
  assert.equal(nameOnStage(told, 1, undefined, [0, -200]), 'Lamp oil');
  assert.equal(nameOnStage(told, 1, undefined, [0, -350]), 'Rope');
  // Even words that chance has put together are better than those from where the finger leaves the list.
  assert.equal(
    nameOnStage(told, 1, text => text === 'Silk', [0, -200]),
    'Lamp oil'
  );
  // Nothing in the list has room for a way that long. It is dragged all the same.
  assert.equal(nameOnStage(told, 1, undefined, [0, -900]), 'Silk');
});

test('a map is told by how many tiles it has, and a font of pictures by its name', () => {
  class BitmapFont {}
  class Texture {}
  const font = new BitmapFont(),
    show = (kind, more) => ({
      ...{ kind, visible: true, alpha: 1, width: 80, height: 40, blendMode: 'normal' },
      ...{ localToGlobal: (x, y) => ({ x, y }), hasEventListener: () => false, ...more }
    }),
    $children = [
      // As the module has it: what stands still lies in one holder, and what moves in the other.
      show('tiled.TMXLayer', { numChildren: 2, $children: [show('egret.Sprite', { numChildren: 640 }), show('x')] }),
      show('egret.BitmapText', { text: '128', font }),
      show('egret.BitmapText', { text: '64', font: 'digits_fnt' })
    ],
    canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 400 }) },
    player = { 'egret-player': { stage: { stageWidth: 400, stageHeight: 800, $children } } },
    page = vm.createContext({
      window: {
        egret: { is: (object, name) => object.kind === name, Rectangle: class {}, BitmapFont, Texture },
        RES: { getRes: key => (key === 'score_fnt' ? font : null) }
      },
      document: { querySelector: name => (name.endsWith('canvas') ? canvas : player) }
    }),
    told = vm.runInContext(`(${describeStage})(['score_fnt'])`, page);
  assert.deepEqual(
    Array.from(told.tree.children, one => [one.tiles, one.children, one.bitmapFont]),
    [
      [640, undefined, undefined],
      [undefined, undefined, 'score_fnt'],
      [undefined, undefined, 'digits_fnt']
    ]
  );
  assert.match(outline(told), /640 tiles[^]*bitmap font score_fnt/);
});

test('a skin whose class has no name of its own is known by its file', () => {
  const { $exmlClass7: Plain } = { $exmlClass7: class {} };
  class ButtonSkin {}
  const show = (skin, skinName) => ({
    ...{ skin, skinName, visible: true, alpha: 1, width: 80, height: 40, blendMode: 'normal' },
    ...{ localToGlobal: (x, y) => ({ x, y }), hasEventListener: () => false }
  });
  // The game asks for one skin by its file. A theme holds the other as a script.
  const $children = [show(new Plain(), 'resource/Plain.exml'), show(new ButtonSkin(), 'skins.ButtonSkin')],
    canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 400 }) },
    player = { 'egret-player': { stage: { stageWidth: 400, stageHeight: 800, $children } } };
  const page = vm.createContext({
    window: {
      egret: { is: (_, name) => name === 'eui.Component', Rectangle: class {} },
      generateEUI: { paths: { 'resource/Button.exml': ButtonSkin } }
    },
    document: { querySelector: name => (name.endsWith('canvas') ? canvas : player) }
  });
  assert.deepEqual(
    Array.from(vm.runInContext(`(${describeStage})([])`, page).tree.children, one => [one.skin, one.skinName]),
    [
      ['$exmlClass7', 'resource/Plain.exml'],
      ['ButtonSkin', 'resource/Button.exml']
    ]
  );
});

/** A browser as far as the study around it needs one. Its pages show one stage and run no script. `load` opens one. */
function standInBrowser(t, load = '') {
  const png = Buffer.alloc(24);
  png.writeUInt32BE(360, 16);
  png.writeUInt32BE(640, 20);
  const plain = { class: 'Shop', at: [0, 0, 720, 1280], skin: '$exmlClass7', skinName: 'resource/Plain.exml' },
    told = {
      describeStage: { stage: [720, 1280], tree: { class: 'egret.Stage', at: [0, 0, 720, 1280], children: [plain] } },
      ...{ playedSounds: { sounds: [], on: [] }, drawnPictures: [], findTargets: [], stageState: 'draws' }
    };
  const dir = folder(t, {
    'playwright.mjs': `const told = ${JSON.stringify(told)}, data = '${png.toString('base64')}';
    const evaluate = async run => told[run.name] ?? (String(run) === '() => true' || undefined);
    const coverage = { startJSCoverage: async () => {}, stopJSCoverage: async () => [] };
    const newPage = async () => ({ evaluate, coverage, on() {}, addInitScript() {}, goto() { ${load} } });
    const context = { newPage, newCDPSession: async () => ({ send: async () => ({ data }) }), close: async () => {} };
    export const chromium = { launch: async () => ({ newContext: async () => context, close: async () => {} }) };`
  });
  return path.join(dir, 'playwright.mjs');
}

test('an original that runs from another folder is played, and one that does not run is read', compiles, async t => {
  const page = `${project['index.html']}<script>load("manifest.json")</script>`,
    source = folder(t, {
      ...{ ...project, 'index.html': page, 'template/web/index.html': page.replace('rate="60"', 'rate="30"') },
      'resource/Plain.exml': '<e:Skin xmlns:e="http://ns.egret.com/eui"/>'
    }),
    old = folder(t, { 'index.html': '<title>game</title>' }),
    study = async options => {
      const out = path.join(folder(t), 'study'),
        report = await studyProject({ source, out, old, typescript: compiler, view: '360x640', turns: 0, ...options });
      return { ...report, readme: fs.readFileSync(path.join(out, 'README.md'), 'utf8') };
    },
    namesOf = ({ out }) => JSON.parse(fs.readFileSync(path.join(out, 'ledger.json'), 'utf8')).play.names;
  const played = await study({ playwright: standInBrowser(t) });
  assert.deepEqual([played.pictures, played.skinsSeen, namesOf(played)], [1, 1, undefined]);
  // Its scripts are not those of these sources, and the sources could not be built.
  assert.match(played.readme, /Nothing tells which of them the run came to\./);
  assert.doesNotMatch(played.readme, /was not played|`original\/web\/`/);
  // The live game may use the other page.
  assert.match(played.readme, /- index\.html: template.*frame-rate: 60 here, 30 there/);

  // Whatever the steps know by its name has to have that name in the new game as well.
  const [first, second] = [
    "async player => void (await player.shows({ name: 'gold', near: { id: 'purse', near: 'Shop' } }), await player.shot('a'))",
    "async player => void (await player.shows({ name: 'gold' }), await player.shows('Buy'), await player.shows({ id: 'bag' }))"
  ].map((text, i) => path.join(folder(t, { [`${i}.mjs`]: `export default ${text};\n` }), `${i}.mjs`));
  assert.deepEqual(namesOf(await study({ playwright: standInBrowser(t), steps: [first, second] })), [
    'bag',
    'gold',
    'purse'
  ]);

  // A page that never finishes loading, and no browser at all.
  const hung = await study({ playwright: standInBrowser(t, "throw new Error('Timeout 30000ms exceeded.');") }),
    bare = await study({ playwright: path.join(old, 'none.mjs') });
  assert.deepEqual([hung.stops.at(-1).code, bare.stops.at(-1).code], ['STUDY_NOT_BEGUN', 'COMPARE_BROWSER']);
  assert.deepEqual([hung.units, bare.units], [2, 2]);
  assert.match(hung.readme, /- index\.html: No picture of the game was taken\. tour: Timeout 30000ms exceeded\./);
  assert.match(bare.readme, /- browser: Install Playwright/);
});

test('a study that is told to end does so by itself, so that its browser ends with it', compiles, async t => {
  if (process.platform === 'win32') return;
  const old = folder(t, {
      'index.html': '<title>game</title>',
      'steps.mjs': 'export default () => new Promise(() => { console.log("playing"); setInterval(() => {}, 1000); });'
    }),
    running = spawn(
      process.execPath,
      [
        ...[command, 'study', '--source', folder(t, project), '--old', old, '--out', path.join(folder(t), 'study')],
        ...['--typescript', compiler, '--playwright', standInBrowser(t), '--steps', path.join(old, 'steps.mjs')]
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] }
    );
  await once(running.stdout, 'data');
  running.kill('SIGTERM');
  assert.deepEqual(await once(running, 'close'), [143, null]);
});

test('a game that was only published says that its sources are not there', async t => {
  // Nothing of it is read with TypeScript, so a computer without a compiler will do.
  delete process.env.EGRET_MIGRATE_TYPESCRIPT;
  t.after(() => compiler && (process.env.EGRET_MIGRATE_TYPESCRIPT = compiler));
  const { 'index.html': page, 'resource/default.res.json': list } = project,
    source = folder(t, {
      ...{ 'index.html': `${page}<script>load("manifest.json")</script>`, 'manifest.json': { initial: [], game: [] } },
      'resource/default.res.json': list
    }),
    out = path.join(folder(t), 'study');
  await studyProject({ source, out, playwright: standInBrowser(t), view: '360x640', turns: 0 });
  const readme = fs.readFileSync(path.join(out, 'README.md'), 'utf8');
  assert.match(readme, /The sources are not here.*\nThere are 0 skins and 2 resources\./);
  assert.doesNotMatch(readme, /0 units|Resources that nothing names/);
});
