// SPDX-License-Identifier: Apache-2.0
// The parts of `egret-migrate study` that run without a browser and without Egret 5: what a game does by its sources, what
// ran by the counts of a browser, where things stand on a described stage, and what is written for a game that cannot run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { countsOf, createRunCheck } from '../../tools/egret-migrate/rewrite/coverage.mjs';
import { boxOf, drawn, findOnStage, inPage, middleOf } from '../../tools/egret-migrate/rewrite/find.mjs';
import {
  abreast,
  blankLedger,
  controlOf,
  loadSteps,
  queryOf,
  settingsOf,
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
    const readme = fs.readFileSync(path.join(out, 'README.md'), 'utf8');
    for (const words of ['What stops it from running', 'Nothing calls these', 'lonely_png', 'gone_png'])
      assert.ok(readme.includes(words), words);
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
  for (const scenes of [[], [page]]) {
    const [stop, ...others] = stopsOf([], { scenes });
    assert.deepEqual([stop.code, stop.path, others], ['STUDY_NOT_BEGUN', 'index.html', []]);
    assert.match(stop.message, /--query/);
  }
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
});
