// SPDX-License-Identifier: Apache-2.0
// The ground that `egret-migrate auto` stands on: how a game is divided when its code can be read, what a piece has to
// pass, and what becomes of versions and state on a computer with settings of its own, or after it was cut off.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  checkPiece,
  checkTypes,
  joinPart,
  LOADING,
  runTests,
  writePart
} from '../../tools/egret-migrate/auto/gates.mjs';
import {
  beginVersions,
  changedByHand,
  closeFolder,
  giveBack,
  keep,
  openFolder,
  takeOver
} from '../../tools/egret-migrate/auto/git.mjs';
import { planWork } from '../../tools/egret-migrate/auto/plan.mjs';
import { pieceText, scoutText } from '../../tools/egret-migrate/auto/prompts.mjs';
import { openState, readRun } from '../../tools/egret-migrate/auto/state.mjs';
import { rm } from '../../tools/egret-migrate/files.mjs';
import { ORIGINS } from '../../tools/egret-migrate/origins/index.mjs';

function put(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
}
function folder(t, files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-auto-')));
  t.after(() => rm(dir));
  put(dir, files);
  return dir;
}
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8'),
  readJson = (dir, name) => JSON.parse(read(dir, name));

/** A game for `planWork`: each file with its code, whose words for other files are what it uses. */
function gameOf(files) {
  const names = Object.keys(files),
    texts = new Map();
  const plan = {
    files: names.map(name => {
      const { code = '', kinds = ['view'], lines = 50, things = 2, skin, bases = [] } = files[name];
      texts.set(`old/${name}.ts`, code);
      if (skin !== undefined) texts.set(`src/skins/${name}.ts`, skin);
      return {
        ...{ source: `src/${name}.ts`, original: `old/${name}.ts` },
        place: name === 'Loading' ? LOADING : `src/${name}.ts`,
        ...{ kinds, classes: [name], units: [`src/${name}.ts`], lines, things, steps: [] },
        uses: names.filter(one => one !== name && new RegExp(`\\b${one}\\b`).test(code)).map(one => `src/${one}.ts`),
        extends: bases.map(one => `src/${one}.ts`),
        skins: skin === undefined ? [] : [`src/skins/${name}.ts`]
      };
    })
  };
  return { plan, textOf: file => texts.get(file) };
}
const filesOf = (work, id) =>
  work
    .find(one => one.id === id)
    ?.files.map(one => one.slice(4, -3))
    .toSorted();

test('a control belongs to those that show it, and a window that others open is a piece of its own', () => {
  const { plan, textOf } = gameOf({
      Main: { kinds: ['entry'], code: 'const picture = new Loading(); Panels.open(Home);' },
      Panels: { kinds: ['code'], code: 'open(one) { Toast.show("opened"); }' },
      Loading: { skin: '' },
      Toast: { skin: '', lines: 100 },
      Icon: { skin: '', code: 'Panels.open(Tip, { id: 1 });' },
      Bar: { skin: '' },
      Slot: { skin: '' },
      Tip: { skin: '', code: 'private icon: Icon;' },
      Home: {
        skin: "import { createBar } from '../Bar.ts';",
        code: 'Panels.open(Shop); Panels.open(Tip); const slot = new Slot(); // new Shop()'
      },
      Shop: {
        skin: "import { createBar } from '../Bar.ts';",
        lines: 500,
        code: 'private icon: Icon; private home: Home = Panels.find(Home); this.addChild(new Icon()); Toast.show("x");'
      }
    }),
    work = planWork(plan, { textOf });
  // Both show the bar, though only their interfaces speak of it.
  assert.deepEqual(filesOf(work, 'common'), ['Bar', 'Icon', 'Loading', 'Main', 'Panels', 'Toast']);
  assert.deepEqual(filesOf(work, 'home'), ['Home', 'Slot']);
  assert.deepEqual(filesOf(work, 'shop'), ['Shop']);
  assert.deepEqual(filesOf(work, 'tip'), ['Tip']);
  assert.equal(work.length, 4);
});

test('screens that make each other stay screens', () => {
  const { plan, textOf } = gameOf({
      Main: { kinds: ['entry'], code: 'this.addChild(new Start());' },
      Start: { skin: '', code: 'this.parent.addChild(new Game());' },
      Game: { skin: '', lines: 500, code: 'this.parent.addChild(new End(this.score));' },
      End: { skin: '', code: 'this.parent.addChild(new Start());' }
    }),
    work = planWork(plan, { textOf });
  assert.deepEqual(filesOf(work, 'common'), ['Main']);
  assert.deepEqual(
    work
      .filter(one => one.kind === 'feature')
      .flatMap(one => one.names)
      .toSorted(),
    ['End', 'Game', 'Start']
  );
});

/** A common layer of far more than one piece may hold: tools that stand alone, and data in a circle around the save. */
function largeGame() {
  const data = ['Bag', 'Quest', 'Pet', 'Mail'];
  return gameOf({
    Main: { kinds: ['entry'], code: 'const picture = new Loading(); Save.load(); Panels.open(Home);' },
    Loading: { skin: '', lines: 240 },
    Save: { kinds: ['code'], lines: 300, code: `load() { ${data.map(one => `${one}.read();`).join(' ')} }` },
    ...Object.fromEntries(data.map(one => [one, { kinds: ['code'], lines: 300, code: 'Save.write();' }])),
    Panels: { kinds: ['code'], lines: 100 },
    Motion: { kinds: ['code'], lines: 400 },
    Model: { kinds: ['code'], lines: 800 },
    Field: { kinds: ['view'], lines: 300, code: 'Model.step();' },
    Home: { skin: '', code: 'Bag.count(); Motion.fade(); Panels.open(Fight);' },
    Album: { skin: '', lines: 500, code: 'Motion.fade(); Quest.next(); Pet.name(); Mail.all();' },
    Fight: { skin: '', lines: 200, code: 'Bag.count(); Motion.fade(); new Field(); new Model(); Panels.open(Home);' }
  });
}

test('what is too large for one piece is divided, and nobody waits for more than it uses', () => {
  const { plan, textOf } = largeGame(),
    work = planWork(plan, { textOf }),
    of = name => work.find(one => one.files.includes(`src/${name}.ts`)),
    before = new Set();
  assert.deepEqual(work.flatMap(one => one.files).toSorted(), plan.files.map(one => one.source).toSorted());
  for (const one of work) {
    assert.ok(one.lines <= 900, `${one.id} has ${one.lines} lines`);
    for (const need of one.needs) assert.ok(before.has(need), `${one.id} waits for ${need}`);
    before.add(one.id);
  }
  // Others wait for the common ones, so those begin before any screen does.
  assert.ok(work.findLastIndex(one => one.kind === 'common') < work.findIndex(one => one.kind === 'feature'));
  const [first] = work;
  assert.deepEqual([first.id, first.kind, first.needs, of('Main').id], ['common', 'common', [], 'common']);
  // The entry of the template imports its loading screen already, so nobody may be told to do without it.
  assert.equal(of('Loading'), first);
  // The save lies in a circle with all data. It comes first and leaves them a place, and they tie themselves to it.
  assert.equal(of('Save'), first);
  assert.ok(first.later.includes('src/Mail.ts'));
  assert.deepEqual([of('Mail').kind, of('Mail').earlier, of('Mail').needs], ['common', ['src/Save.ts'], ['common']]);
  // Its rules alone fill a piece, so a large screen has them written before it.
  assert.deepEqual([of('Model').id, of('Model').kind, of('Fight').kind], ['model', 'common', 'feature']);
  assert.ok(of('Fight').needs.includes('model'));
  assert.ok(!of('Home').needs.includes('model'));
  assert.deepEqual(of('Home').needs.toSorted(), [...new Set(['common', of('Bag').id, of('Motion').id])].toSorted());
});

test('only the first part of the common layer begins the game, and the others go on from it', () => {
  const { plan, textOf } = largeGame(),
    work = planWork(plan, { textOf }),
    told = name =>
      pieceText(
        work.find(one => one.files.includes(`src/${name}.ts`)),
        { language: 'English', origin: ORIGINS.egret5 }
      ),
    [first, later, screen] = [told('Main'), told('Mail'), told('Home')];
  assert.match(first, /no longer shows the gallery, `src\/scenes\/gallery\.ts`, and the tool then takes that file out/);
  assert.match(first, /later parts write: [^:]*`src\/Mail\.ts`/);
  assert.doesNotMatch(later, /gallery|src\/parts\//);
  assert.match(later, /`docs\/common\.md`: what the common layer offers\. Use it/);
  assert.match(later, /Add a chapter for yours/);
  assert.match(later, /written before yours[^:]*: `src\/Save\.ts`/);
  assert.match(screen, /`src\/parts\/home\.ts` is yours/);
  assert.doesNotMatch(screen, /gallery|chapter/);
});

test('who writes steps hears of one way to find what says nothing, which is there in the new game too', () => {
  const told = origin => scoutText({ missing: 'All of it.', left: ['home: Button'], language: 'English', origin });
  assert.match(told(ORIGINS.egret5), /What says nothing is found by its class, `\{ class, nth \}`\./);
  // The new game has no class of Cocos Creator.
  assert.match(told(ORIGINS.cocos3), /What says nothing is found by the name of its node, `\{ name, nth \}`\./);
  assert.doesNotMatch(told(ORIGINS.cocos3), /\{ class/);
});

test('a game in which no class starts has a first part all the same, which is told how to begin', () => {
  const told = (work, origin, more) => pieceText(work[0], { language: 'English', origin, ...more }),
    small = gameOf({ Room: { skin: '', code: 'Rules.next();' }, Rules: { kinds: ['code'] } }),
    [only, ...none] = planWork(small.plan, { textOf: small.textOf });
  assert.deepEqual([only.kind, only.files.toSorted(), none], ['common', ['src/Room.ts', 'src/Rules.ts'], []]);
  assert.match(
    told([only], ORIGINS.cocos3),
    /`src\/scenes\/loading\.ts` stays\. It loads what that scene shows at once/
  );
  assert.doesNotMatch(told([only], ORIGINS.egret5), /loading\.ts|has to change/);
  // Files that came over as they were belong to no part, so what is wrong with them is told here.
  assert.match(
    told([only], ORIGINS.cocos3, { change: ['These beep by themselves: `src/beep.ts`'] }),
    /has to change in these modules .*:\n {2}- These beep by themselves: `src\/beep\.ts`\.\n/
  );
  // What the editor put into two screens is a control of both, and so is what they find in themselves.
  const { plan, textOf } = gameOf({
      Login: { skin: '', code: '@property(Bar) bar: Bar = null; start() { director.loadScene("fight"); }' },
      Fight: {
        skin: '',
        lines: 500,
        code: '@property(Bar) bar: Bar = null; private row: Row = this.node.getComponentInChildren(Row); Windows.open(Shop);'
      },
      Shop: { skin: '', lines: 500, code: 'private row: Row; onLoad() { this.row = this.node.addComponent(Row); }' },
      Bar: { skin: '' },
      Row: { skin: '' }
    }),
    work = planWork(plan, { textOf });
  assert.deepEqual(
    work.map(one => [one.id, one.kind, one.files.map(name => name.slice(4, -3)).toSorted()]),
    [
      ['common', 'common', ['Bar', 'Row']],
      ['login', 'feature', ['Login']],
      ['shop', 'feature', ['Shop']],
      ['fight', 'feature', ['Fight']]
    ]
  );
});

const COMPILER = `const fs = require('fs'), path = require('path');
let bad = 0;
for (const name of fs.readdirSync('src', { recursive: true })) {
  const file = path.join('src', name);
  if (fs.statSync(file).isFile() && fs.readFileSync(file, 'utf8').includes('WRONG')) { bad++; console.log(file + '(1,1): error TS1: wrong'); }
}
process.exit(bad ? 2 : 0);`;

/** A project with versions, two screens and an entry, and a folder for the piece \`a\`. */
async function begun(t, { place = 'work/a' } = {}) {
  const dir = folder(t, { 'ts/typescript.js': '', 'ts/tsc.js': COMPILER }),
    project = path.join(dir, 'game'),
    piece = (id, kind, source) => ({
      ...{ id, kind, names: [id], files: [source], places: [source], units: [source], needs: [], opens: [] },
      skins: kind === 'feature' ? [`src/skins/${id}.ts`] : []
    }),
    pieces = [
      piece('common', 'common', 'src/main.ts'),
      piece('a', 'feature', 'src/a.ts'),
      piece('b', 'feature', 'src/b.ts')
    ],
    planned = [...pieces, piece('loading', 'common', LOADING)],
    blank = { units: pieces.map(one => ({ id: one.units[0], kind: 'view', does: [{ id: '3 rule', what: 'rule' }] })) },
    entry = { at: '', status: '', note: '', does: { '3 rule': { at: '', status: '', note: '' } } };
  put(project, {
    'wing.project.json': { id: 'game' },
    'design/ledger.json': {
      ...{ about: '', differences: {} },
      units: Object.fromEntries(blank.units.map(({ id }) => [id, entry]))
    },
    'src/main.ts': 'export const gallery = 1;\n',
    [LOADING]: 'export const loading = 1;\n',
    ...Object.fromEntries(['a', 'b'].map(id => [`src/parts/${id}.ts`, 'export function register(): void {}\n'])),
    ...Object.fromEntries(['a', 'b'].map(id => [`src/skins/${id}.ts`, `export const ${id} = 1;\n`]))
  });
  await beginVersions(project, 'Begin');
  const work = await openFolder(project, path.join(dir, place), 'a'),
    given = {
      ...{ project, folder: work, pieces: planned, blank, typescript: path.join(dir, 'ts/typescript.js') },
      habits: ORIGINS.egret5.habits
    };
  return { dir, work, project, pieces, check: more => checkPiece({ ...given, piece: pieces[1], ...more }) };
}
/** Says in the ledger of a piece that all of it is there. */
function claim(work, at, status = 'done') {
  const ledger = readJson(work, 'design/work/ledger.json'),
    said = { at, status, note: 'Because.' };
  for (const entry of Object.values(ledger.units)) {
    Object.assign(entry, said);
    for (const one of Object.values(entry.does)) Object.assign(one, said);
  }
  put(work, { 'design/work/ledger.json': ledger });
}

test('a ledger that names what nobody wrote is not filled', async t => {
  const { work, project, pieces, check } = await begun(t),
    open = async () => (await check()).counts.ledger;
  writePart(project, work, pieces[1]);
  for (const at of ['src/parts/a.ts', 'src/skins/a.ts', 'src/parts/a.ts:1, src/skins/a.ts#export']) {
    claim(work, at);
    assert.equal(await open(), 2, at);
  }
  // A control that the tool began is there, but does none of the things yet. The loading screen of the template does.
  claim(work, 'src/main.ts');
  assert.equal(await open(), 1);
  claim(work, LOADING);
  assert.equal(await open(), 0);
  // Whoever mends a finding of the comparison answers for that alone.
  assert.equal((await check({ piece: { ...pieces[1], free: true } })).counts.ledger, 0);
  claim(work, 'src/skins/a.ts', 'changed');
  assert.match((await check()).lines.join('\n'), /src\/a\.ts > 3 rule: nothing was written in src\/skins\/a\.ts yet/);
  put(work, { 'src/a.ts': '// Later.\nexport {};\n' });
  claim(work, 'src/a.ts:1');
  assert.equal(await open(), 2);
  put(work, { 'src/a.ts': 'export const a = 1;\n' });
  assert.equal(await open(), 0);
  // An interface that was mended holds something of its own, and what is left out is nowhere.
  put(work, { 'src/skins/a.ts': 'export const a = 2;\n' });
  claim(work, 'src/skins/a.ts');
  assert.equal(await open(), 0);
  claim(work, '', 'dropped');
  assert.equal(await open(), 0);
});

test('two that began with the same entries both keep what they wrote', async t => {
  const { dir, work, project, pieces } = await begun(t),
    other = await openFolder(project, path.join(dir, 'work/b'), 'b'),
    all = { units: pieces.flatMap(one => one.units) },
    say = (at, edit) => {
      const ledger = readJson(at, 'design/work/ledger.json');
      edit(ledger);
      put(at, { 'design/work/ledger.json': ledger });
    };
  for (const at of [work, other]) writePart(project, at, all);
  say(work, ledger => {
    Object.assign(ledger.units['src/main.ts'], { at: 'src/new.ts', status: 'done' });
    ledger.differences.home = 'On purpose.';
  });
  say(other, ledger => {
    Object.assign(ledger.units['src/main.ts'].does['3 rule'], { at: 'src/rule.ts', status: 'done' });
    ledger.differences.shop = 'As well.';
  });
  for (const [at, id] of [
    [work, 'a'],
    [other, 'b']
  ]) {
    await takeOver(project, at);
    joinPart(at);
    await keep(at, id);
    await giveBack(project, at, id, id);
  }
  const { units, differences } = readJson(project, 'design/ledger.json');
  assert.deepEqual([units['src/main.ts'].at, units['src/main.ts'].does['3 rule'].at], ['src/new.ts', 'src/rule.ts']);
  assert.deepEqual(differences, { home: 'On purpose.', shop: 'As well.' });

  // What a dropped unit held needs no words, and an agent may write that as nothing.
  say(work, ledger => {
    ledger.units['src/a.ts'] = { status: 'dropped', note: 'Gone.', does: null };
    ledger.differences = null;
  });
  joinPart(work);
  const { does, status } = readJson(work, 'design/ledger.json').units['src/a.ts'];
  assert.deepEqual([status, Object.keys(does)], ['dropped', ['3 rule']]);
});

test('the rules look at code alone, and see every way to write any', async t => {
  const { work, check } = await begun(t),
    told = async text => {
      put(work, { 'src/a.ts': text });
      return (await check()).lines.flatMap(line => /src\/a\.ts:(\d+) (\w+)/.exec(line)?.slice(1).join(' ') ?? []);
    };
  assert.deepEqual(
    await told(
      [
        ...['/**', ' * egret.Tween.get(this) faded it. It takes: any number.', ' */'],
        ...['const text = `egret.Tween of ${1}', ' RES.getRes and x: any`;', "const said = 'as any'; // : any"],
        ...['const anyway: anyone = Promise.any(all), quote = /["\'`]/;', 'const { any } = own;', '']
      ].join('\n')
    ),
    []
  );
  assert.deepEqual(
    await told(
      [
        ...['type Loose = any;', 'const table: Record<string, any> = {};', 'const list = new Map<string, any[]>();'],
        ...['const last = 1; // @ts-ignore', 'window.egret.Tween.get(a);', 'const inside = `${egret.getTimer()}`;'],
        ...['const plain: any = 1;', 'const known: string = "";', 'function of<T = any>(): T;'],
        ...['let pair: [any, string];', 'let rest: readonly any[];', '']
      ].join('\n')
    ),
    ['1 takes', '2 takes', '3 takes', '4 switches', '5 uses', '6 uses', '7 takes', '9 takes', '10 takes', '11 takes']
  );
});

test('a check that was ended says nothing good of the types', { skip: process.platform === 'win32' }, async t => {
  const dir = folder(t, { 'ts/typescript.js': '', 'ts/tsc.js': "process.kill(process.pid, 'SIGTERM');" }),
    typescript = path.join(dir, 'ts/typescript.js');
  assert.deepEqual(await checkTypes(dir, { typescript }), ['The type check ended with SIGTERM.']);
  // Once all work has ended nothing begins, and nothing is said of a piece.
  put(dir, { 'ts/tsc.js': "require('fs').writeFileSync('ran.txt', '');" });
  await assert.rejects(checkTypes(dir, { typescript, signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.ok(!fs.existsSync(path.join(dir, 'ran.txt')));
  put(dir, { 'tests/a.test.mjs': "process.kill(process.pid, 'SIGKILL');" });
  assert.match((await runTests(dir, {})).join(), /^The tests ended with SIGKILL\./);
});

test('nothing is said of a piece when all work ends while it is checked', async t => {
  const { dir, check } = await begun(t),
    stopping = new AbortController();
  put(dir, { 'ts/tsc.js': "require('fs').writeFileSync('ran.txt', ''); setTimeout(() => {}, 30_000);" });
  const checked = check({ signal: stopping.signal });
  const looking = setInterval(() => fs.existsSync(path.join(dir, 'work/a/ran.txt')) && stopping.abort(), 20);
  t.after(() => clearInterval(looking));
  await assert.rejects(checked, { name: 'AbortError' });
});

test('the settings that a user has for Git change nothing here', { skip: process.platform === 'win32' }, async t => {
  const dir = folder(t, { 'external.sh': '#!/bin/sh\necho changed\n' }),
    named = process.env.GIT_CONFIG_GLOBAL;
  fs.chmodSync(path.join(dir, 'external.sh'), 0o755);
  t.after(() => (named === undefined ? delete process.env.GIT_CONFIG_GLOBAL : (process.env.GIT_CONFIG_GLOBAL = named)));
  for (const ff of ['false', 'only']) {
    const config = path.join(dir, `config-${ff}`);
    fs.writeFileSync(
      config,
      `[merge]\n\tff = ${ff}\n\tverifySignatures = true\n[diff]\n\tinterHunkContext = 9\n\texternal = ${path.join(dir, 'external.sh')}\n`
    );
    process.env.GIT_CONFIG_GLOBAL = config;
    const { work, project, check } = await begun(t);
    put(work, {
      'src/a.ts': 'egret.getTimer();\n',
      'src/skins/a.ts': '// First.\nexport const a = 1;\negret.getTimer();\n'
    });
    const { counts, lines } = await check();
    assert.equal(counts.habits, 2);
    assert.match(lines.join('\n'), /src\/skins\/a\.ts:3 uses/);
    await keep(work, 'Mine');
    put(project, { 'src/b.ts': 'export {};\n' });
    await keep(project, 'Yours');
    assert.deepEqual(await takeOver(project, work), { moved: true, conflicts: [] });
    await giveBack(project, work, 'a', 'Write a');
    assert.equal(read(project, 'src/a.ts'), 'egret.getTimer();\n');
  }
});

test('a collision that nobody settled does not keep a folder from going on', async t => {
  const { work, project, check } = await begun(t),
    shared = 'src/shared.ts';
  put(work, { [shared]: 'export const mine = 1;\n' });
  await keep(work, 'Mine');
  put(project, { [shared]: 'export const yours = 1;\n' });
  await keep(project, 'Yours');
  assert.deepEqual((await takeOver(project, work)).conflicts, [shared]);
  // While both versions stand in a file, neither types nor tests were looked at.
  put(work, { 'src/a.ts': 'WRONG\n' });
  const { counts } = await check();
  assert.deepEqual([counts.marks, counts.types], [1, 0]);
  put(project, { 'src/more.ts': 'export {};\n' });
  await keep(project, 'More');
  assert.deepEqual(await takeOver(project, work), { moved: true, conflicts: [] });
  assert.equal((await check()).counts.marks, 1);
  put(work, { [shared]: 'export const mine = 1, yours = 1;\n' });
  const settled = await check();
  assert.deepEqual([settled.counts.marks, settled.counts.types], [0, 1]);
});

test('files that collide without marks are named', async t => {
  const { work, project, check } = await begun(t);
  fs.rmSync(path.join(work, 'src/main.ts'));
  put(work, { 'assets/one.bin': 'a\0b' });
  await keep(work, 'Mine');
  put(project, { 'src/main.ts': 'export const more = 1;\n', 'assets/one.bin': 'a\0c' });
  await keep(project, 'Yours');
  await takeOver(project, work);
  const { counts, lines } = await check();
  assert.equal(counts.marks, 2);
  assert.match(lines.join('\n'), /one version of the two[^]*- assets\/one\.bin\n- src\/main\.ts/);
});

test('a folder that was cut off while it was made is made again, and one with work in it stays', async t => {
  const { dir, project } = await begun(t),
    git = (...args) => execFileSync('git', args, { cwd: project, stdio: 'pipe' }),
    place = path.join(dir, 'work/b');
  git('worktree', 'add', '-q', '--no-checkout', '-b', 'migrate/b', place, 'HEAD');
  await openFolder(project, place, 'b');
  assert.ok(fs.existsSync(path.join(place, 'src/main.ts')));
  put(place, { 'src/b.ts': 'export const b = 1;\n' });
  fs.rmSync(path.join(place, 'wing.project.json'));
  await openFolder(project, place, 'b');
  assert.equal(read(place, 'src/b.ts'), 'export const b = 1;\n');
});

// Windows refuses to clear a folder that something holds. Elsewhere one that nobody may change refuses as well.
test('a folder that something holds for a moment is cleared after it, and one that it keeps holds nobody up', async t => {
  const dir = folder(t, { 'held/a/b.txt': 'b', 'project/src/a.ts': 'export {};\n' }),
    held = path.join(dir, 'held/a'),
    letGo = place => fs.chmodSync(place, 0o755);
  fs.chmodSync(held, 0o555);
  const other = spawn(process.execPath, [
    ...['-e', 'setTimeout(() => require("node:fs").chmodSync(process.argv[1], 0o755), 300)', held]
  ]);
  rm(held);
  assert.equal(fs.existsSync(held), false);
  await new Promise(resolve => (other.exitCode === null ? other.once('exit', resolve) : resolve()));

  const project = path.join(dir, 'project'),
    place = path.join(dir, 'work/a');
  await beginVersions(project);
  const work = await openFolder(project, place, 'a');
  fs.writeFileSync(path.join(work, 'src/a.ts'), 'export const a = 1;\n');
  await keep(work, 'Write it');
  const pointer = read(work, '.git');
  fs.chmodSync(path.join(work, 'src'), 0o555);
  t.after(() => fs.existsSync(path.join(work, 'src')) && letGo(path.join(work, 'src')));
  await closeFolder(project, work);
  // What is left there is no folder to work in, also when it still looks like one. The next one gets it whole.
  if (fs.existsSync(path.join(work, 'src'))) letGo(path.join(work, 'src'));
  rm(work);
  put(work, { '.git': pointer });
  await openFolder(project, place, 'a');
  assert.equal(read(work, 'src/a.ts'), 'export const a = 1;\n');
});

test('what the Finder leaves behind is no work, and chapters of several parts stand beside each other', async t => {
  const { dir, work, project } = await begun(t),
    other = await openFolder(project, path.join(dir, 'work/b'), 'b'),
    guide = 'docs/common.md';
  put(project, { '.DS_Store': 'x', 'src/.DS_Store': 'x' });
  assert.equal(await changedByHand(project), false);
  put(project, { [guide]: '# Common\n' });
  assert.equal(await changedByHand(project), true);
  await keep(project, 'Guide');
  const both = [
    [work, 'a'],
    [other, 'b']
  ];
  for (const [at, id] of both) {
    await takeOver(project, at);
    fs.appendFileSync(path.join(at, guide), `\n## Of ${id}\n`);
  }
  for (const [at, id] of both) {
    assert.deepEqual((await takeOver(project, at)).conflicts, []);
    await giveBack(project, at, id, id);
  }
  assert.match(read(project, guide), /^# Common\n[^]*## Of a\n/);
  assert.match(read(project, guide), /## Of b\n/);
});

test('a lock from before the computer started holds nobody up', t => {
  const run = path.join(folder(t), 'run'),
    lock = path.join(run, 'running.json');
  put(run, { 'running.json': { pid: process.ppid } });
  assert.throws(
    () => openState(run),
    error => error.code === 'AUTO_RUNNING' && error.message.includes(lock)
  );
  const early = Date.now() / 1000 - os.uptime() - 3600;
  fs.utimesSync(lock, early, early);
  openState(run, { jobs: [] }).close();
  // A power cut can leave it empty.
  fs.writeFileSync(lock, '');
  openState(run).close();
});

test('a state that cannot be read is taken from the copy of a moment before', t => {
  const run = path.join(folder(t), 'run'),
    begin = openState(run, { jobs: ['first'] });
  begin.save();
  begin.change(state => state.jobs.push('second'));
  begin.close();
  fs.writeFileSync(path.join(run, 'run.json'), '');
  assert.equal(readRun(run).jobs[0], 'first');
  const again = openState(run);
  assert.deepEqual([again.restored, again.run.jobs[0]], [true, 'first']);
  again.close();
  assert.equal(readJson(run, 'run.before.json').jobs[0], 'first', 'the good copy is still there');
  const whole = openState(run);
  assert.equal(whole.restored, false);
  whole.close();
  for (const name of ['run.json', 'run.before.json']) fs.writeFileSync(path.join(run, name), '{"jobs');
  assert.throws(() => openState(run), { code: 'AUTO_STATE' });
  // One that is there and cannot be opened may be good, so nothing older takes its place.
  fs.rmSync(path.join(run, 'run.json'));
  fs.mkdirSync(path.join(run, 'run.json'));
  put(run, { 'run.before.json': { schemaVersion: 1, jobs: [] } });
  assert.throws(() => openState(run), { code: 'EISDIR' });
});
