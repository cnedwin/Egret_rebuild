// SPDX-License-Identifier: Apache-2.0
// How `egret-migrate rewrite` turns the global scripts, the script libraries and the data files of a classic game into
// modules. What comes out is run, beside the original where there is one, and read by the compiler of this repository.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import {
  declaredNames,
  exportedTypes,
  libraryModule,
  needsClassicEngine
} from '../../tools/egret-migrate/rewrite/libraries.mjs';
import { quietFields, toModules } from '../../tools/egret-migrate/rewrite/modules.mjs';
import { toTables } from '../../tools/egret-migrate/rewrite/tables.mjs';

const compiler = process.env.EGRET_MIGRATE_TYPESCRIPT;
const compiles = { skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' };
const inRepository = file => fileURLToPath(new URL(`../../${file}`, import.meta.url));

/** Writes files into a folder of their own, which goes away with the test. */
function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'egret5-code-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  add(dir, files);
  return dir;
}
function add(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}
const load = (dir, file) => import(pathToFileURL(path.join(dir, file)));

/** What the compiler of this repository finds wrong in `src` of a folder. */
function complaints(dir, paths = {}) {
  const compilerOptions = {
    ...{ target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', allowImportingTsExtensions: true },
    ...{ noEmit: true, strict: false, skipLibCheck: true, types: [], paths }
  };
  add(dir, { 'tsconfig.json': JSON.stringify({ compilerOptions, include: ['src/**/*'] }) });
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [inRepository('node_modules/typescript/bin/tsc'), '-p', dir, '--pretty', 'false'],
    { cwd: dir, encoding: 'utf8' }
  );
  return (stdout + stderr).trim();
}

/** Turns sources into modules in which the compiler finds nothing wrong. Gives what the page ran in their place, too. */
function modulesOf(t, sources) {
  const ts = createRequire(import.meta.url)(compiler),
    old = folder(t, sources),
    names = Object.keys(sources).filter(name => !name.endsWith('.d.ts')),
    program = ts.createProgram(
      Object.keys(sources).map(name => path.join(old, name)),
      { types: [], target: ts.ScriptTarget.ES5, lib: ['lib.es2015.d.ts', 'lib.dom.d.ts'] }
    ),
    scripts = [];
  program.emit(undefined, (_, text) => scripts.push(text));
  const made = toModules({
      ...{ ts, program },
      files: new Map(names.map(name => [path.join(old, name), name.replace(/\.ts$/, '')]))
    }),
    dir = folder(t, {
      ...Object.fromEntries(Object.entries(sources).filter(([name]) => name.endsWith('.d.ts'))),
      ...Object.fromEntries(made.map(one => [`${one.file}.ts`, one.text]))
    });
  assert.equal(complaints(dir), '');
  return { ts, scripts, made, text: Object.fromEntries(made.map(one => [one.file, one.text])) };
}
/** Runs `probe` of `src/Probe.ts` both ways: as the page ran the scripts, one after the other, and from the modules. */
async function bothWays(t, sources) {
  const { ts, scripts, made, text } = modulesOf(t, sources),
    before = vm.runInNewContext(`${scripts.join('\n')};JSON.stringify(probe())`);
  // Node takes types away and nothing else, so what is more than that is made plain first.
  const plain = folder(t);
  for (const { file, text } of made)
    add(plain, {
      [`${file}.ts`]: ts.transpileModule(text, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
      }).outputText
    });
  const now = (await load(plain, 'src/Probe.ts')).probe();
  return { before: JSON.parse(before), now, text, made };
}

test(
  'global scripts and namespaces become modules that import what they use, and do what they did',
  compiles,
  async t => {
    const { before, now, text } = await bothWays(t, {
      'src/rules.ts': `namespace rules {
    const EXTRA = 2;
    /** What a lamp costs. */
    export function priceOf(oil: number): number {
        return oil * 3 + EXTRA;
    }
}
`,
      'src/stall/Lamp.ts': `namespace stall {
    export interface Named { name: string }
    export class Lamp implements Named {
        public oil = 4;
        constructor(public name: string) { }
    }
}
`,
      'src/stall/Shelf.ts': `namespace stall {
    export class Shelf {
        private lamps: Lamp[] = [];
        put(name: string): Shelf {
            this.lamps.push(new stall.Lamp(name));
            return this;
        }
        get worth(): number {
            return this.lamps.reduce((sum, lamp) => sum + rules.priceOf(lamp.oil), 0);
        }
    }
}
`,
      'src/Owner.ts': `const GREETING = 'Good evening';
class Owner {
    greet(guest: stall.Named): string {
        return GREETING + ', ' + guest.name;
    }
}
`,
      'src/Probe.ts': `function probe() {
    const shelf = new stall.Shelf().put('Dusk').put('Dawn');
    return [shelf.worth, new Owner().greet({ name: 'Moth' })];
}
`
    });
    assert.deepEqual(before, [28, 'Good evening, Moth']);
    assert.deepEqual(now, before);
    for (const one of Object.values(text)) assert.doesNotMatch(one, /namespace|stall\./);
    // A namespace of functions that fills its file still reads as before. Others are imported by their names.
    const shelf = text['src/stall/Shelf'];
    assert.match(shelf, /^import \{ Lamp \} from '\.\/Lamp\.ts';$/m);
    assert.match(shelf, /^import \* as rules from '\.\.\/rules\.ts';$/m);
    assert.match(shelf, /rules\.priceOf\(lamp\.oil\)/);
    assert.match(text['src/rules'], /^\/\*\* What a lamp costs\. \*\/\nexport function priceOf/m);
  }
);

test('a local name that is also one of the namespace keeps its own meaning', compiles, async t => {
  const { before, now } = await bothWays(t, {
    'src/stock.ts': `namespace stock {
    export let total = 1;
    export const config = { step: 3 };
    export class Item { public price = 7; }
}
`,
    'src/more.ts': `namespace stock {
    export function count(): number {
        const total = 5;
        return total * 10 + stock.total;
    }
    export function priced(Item: number): number {
        return new stock.Item().price + Item;
    }
}
`,
    'src/own.ts': `namespace own {
    export const config = { step: 4 };
    export function twice(): number {
        const config = own.config;
        return config.step * 2;
    }
}
class Beside { }
`,
    'src/Probe.ts': `function probe() {
    return [stock.count(), stock.priced(2), own.twice()];
}
`
  });
  assert.deepEqual(before, [51, 9, 8]);
  assert.deepEqual(now, before);
});

test('a number that other files change is one number for all of them', compiles, async t => {
  const { before, now } = await bothWays(t, {
    'src/purse.ts': `namespace purse {
    export let coins = 10;
    export function empty(): void { coins = 0; }
}
var visits = 0;
`,
    'src/Night.ts': `namespace purse {
    export function earn(): void { coins += 5; }
}
class Night {
    pass(): void {
        purse.coins--;
        purse.earn();
        visits = visits + 1;
    }
}
`,
    'src/Probe.ts': `function probe() {
    const night = new Night();
    night.pass();
    night.pass();
    const seen = [purse.coins, visits];
    purse.empty();
    return [...seen, purse.coins];
}
`
  });
  assert.deepEqual(before, [18, 2, 0]);
  assert.deepEqual(now, before);
});

test('a variable of a namespace that only says its type is one that the others can fill', compiles, async t => {
  const { before, now } = await bothWays(t, {
    'src/Platform.ts': `namespace shop {
    export interface Platform { login(): string }
    export declare let platform: Platform;
    export function begin(): void { platform = { login: () => 'guest' }; }
}
`,
    'src/Probe.ts': `function probe() {
    const before = typeof shop.platform;
    shop.begin();
    return [before, shop.platform.login()];
}
`
  });
  assert.deepEqual(before, ['undefined', 'guest']);
  assert.deepEqual(now, before);
});

test('a class or an enum with a namespace of the same name keeps both', compiles, async t => {
  const { before, now } = await bothWays(t, {
    'src/Mood.ts': `enum Mood { Calm, Merry }
namespace Mood {
    export function nameOf(mood: Mood): string { return Mood[mood].toLowerCase(); }
}
class Guest {
    constructor(public mood: Mood) { }
}
namespace Guest {
    export const SEATS = 3;
    export function merry(): Guest { return new Guest(Mood.Merry); }
}
`,
    'src/Probe.ts': `function probe() {
    return [Mood.nameOf(Mood.Calm), Mood.nameOf(Guest.merry().mood), Guest.SEATS, new Guest(Mood.Calm).mood];
}
`
  });
  assert.deepEqual(before, ['calm', 'merry', 3, 0]);
  assert.deepEqual(now, before);
});

test(
  'two namespaces of one file may share a name, and words over several lines keep their spaces',
  compiles,
  async t => {
    const { before, now } = await bothWays(t, {
      'src/price.ts': `namespace lamps {
    export const price = 3;
}
`,
      'src/both.ts': `namespace lamps {
    export class Row {
        public kind = 'lamp';
        tag(): any { return { price }; }
    }
}
namespace oil {
    export const price = 5;
    export class Row { public kind = 'oil'; }
}
`,
      'src/words.ts': `namespace words {
    export const NOTE = \`Open:
    at dusk
        and later\`;
}
`,
      'src/Probe.ts': `function probe() {
    return [new lamps.Row().kind, new lamps.Row().tag(), new oil.Row().kind, oil.price, words.NOTE];
}
`
    });
    assert.deepEqual(before, ['lamp', { price: 3 }, 'oil', 5, 'Open:\n    at dusk\n        and later']);
    assert.deepEqual(now, before);
  }
);

test(
  'what a file takes of the engine is told with its line, and what the page knows stays known',
  compiles,
  async t => {
    const { now, text, made } = await bothWays(t, {
      'src/egret.d.ts':
        'declare namespace egret { class Tween { static get(target: any): Tween; } function getTimer(): number; }',
      'src/page.ts': `// Copyright 2016 The lamp makers
declare const BUILD: string;
interface Window { cheat: number }
class Page {
    build(): string { return typeof BUILD === 'undefined' ? 'none' : BUILD; }
}
namespace till {
    export function parseInt(words: string): number { return words.length; }
}
`,
      'src/View.ts': `class View {
    show(): void {
        egret.Tween.get(this);
        const now = egret.getTimer();
    }
}
`,
      'src/Probe.ts': `function probe() {
    return [new Page().build(), till.parseInt('12'), parseInt('12')];
}
`
    });
    assert.deepEqual(now, ['none', 2, 12]);
    const lines = new Map(made.find(one => one.file === 'src/View').engine.map(({ name, line }) => [name, line]));
    assert.deepEqual([lines.get('egret.Tween.get'), lines.get('egret.getTimer')], [3, 4]);
    assert.deepEqual(made.find(one => one.file === 'src/page').engine, []);
    assert.match(text['src/page'], /^\/\/ Copyright 2016 The lamp makers\n/);
  }
);

test('a name that a game hangs on the window is asked for there, for a mini game knows no other way', compiles, t => {
  const { text } = modulesOf(t, {
    'src/Platform.ts': `declare let platform: Platform;
declare interface Window { platform: Platform }
interface Platform { login(): string }
class DebugPlatform implements Platform { login() { return 'guest'; } }
if (!window.platform) window.platform = new DebugPlatform();
`,
    'src/Probe.ts': `function probe() {
  const platform = { login: () => 'mine' };
  return [ask(), platform.login()];
}
function ask() { return platform.login(); }
`
  });
  // Of the two names only the one of the window is asked for there.
  assert.match(text['src/Probe'], /return window\.platform\.login\(\);/);
  assert.match(text['src/Probe'], /return \[ask\(\), platform\.login\(\)\];/);
  assert.doesNotMatch(text['src/Platform'], /(?:let|var|const) platform\b/);
});

test('a script that fills a name of the page without saying `window` says it as a module', compiles, t => {
  const { text } = modulesOf(t, {
    'src/Page.ts': `declare var stallName: string;
class Page { open() { stallName = 'Dusk'; } }
`,
    'src/Probe.ts': 'function probe() { return stallName; }\n'
  });
  assert.match(text['src/Page'], /open\(\) \{ window\.stallName = 'Dusk'; \}/);
  assert.match(text['src/Probe'], /return window\.stallName;/);
});

test('a field that only says its type is nothing that an object has, as in the older scripts', compiles, async t => {
  const ts = createRequire(import.meta.url)(compiler),
    text = quietFields(
      ts,
      `export class Lamp {
  public oil: number;
  public wick!: string;
  public price = 3;
}
declare global {
  class Page { title: string; }
}
`
    ),
    dir = folder(t, { 'src/Lamp.ts': text });
  assert.equal(complaints(dir), '');
  const { outputText } = ts.transpileModule(text, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
  });
  add(dir, { 'Lamp.mjs': outputText });
  assert.deepEqual(Object.keys(new (await load(dir, 'Lamp.mjs')).Lamp()), ['price']);
});

test('a script library is a module with the names it gave the page, however it put them there', async t => {
  const styles = {
      Glide: 'var Glide = { ease: function (n) { return n * n; } };',
      Chime: `(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Chime = factory();
})(this, function () { return { notes: [1, 2, 3] }; });`,
      Hush: `(function (page) {
  var Hush = { loud: false, wing: 2 };
  (typeof exports === 'object' ? exports : page).Hush = Hush;
  if (typeof exports === 'object') exports.version = '1.2';
})(this);`,
      Tally:
        '(function (page) { page.Tally = function () { this.sum = 0; }; page.Tally.prototype.add = function (n) { this.sum += n; return this; }; })(this);'
    },
    dir = folder(
      t,
      Object.fromEntries(
        Object.entries(styles).map(([name, script]) => {
          const { text, trouble } = libraryModule({ title: name, scripts: [script], names: [name] });
          assert.equal(trouble, undefined);
          return [`${name}.mjs`, text];
        })
      )
    );
  t.after(() => delete globalThis.Tally);
  assert.equal((await load(dir, 'Glide.mjs')).Glide.ease(4), 16);
  assert.deepEqual((await load(dir, 'Chime.mjs')).Chime.notes, [1, 2, 3]);
  assert.equal((await load(dir, 'Hush.mjs')).Hush.wing, 2);
  const { Tally } = await load(dir, 'Tally.mjs');
  assert.equal(new Tally().add(2).add(3).sum, 5);
  const { trouble } = libraryModule({ title: 'Broken', scripts: ['var a = 010;'], names: ['a'] });
  assert.match(trouble, /Broken/);
});

test('two libraries in one script each keep their name, though both hand themselves over whole', async t => {
  const script = `!function (make) {
  if (typeof exports == 'object' && typeof module != 'undefined') module.exports = make();
  else window.Pack = make();
}(function () { return function (words) { this.words = words; }; });
var saveAs = saveAs || (function () { return function (words) { return 'saved ' + words; }; })();
if (typeof module !== 'undefined' && module.exports) module.exports = saveAs;
`,
    { text, trouble } = libraryModule({ title: 'pack', scripts: [script], names: ['Pack', 'saveAs'] }),
    { Pack, saveAs } = await load(folder(t, { 'pack.mjs': text }), 'pack.mjs');
  assert.equal(trouble, undefined);
  assert.deepEqual([new Pack('two').words, saveAs('two')], ['two', 'saved two']);
});

test('a library that adds to the classic engine is told from one that only mentions it', () => {
  assert.equal(needsClassicEngine('egret.DisplayObject.prototype.glow = function () {};'), true);
  assert.equal(
    needsClassicEngine("/* made for egret.Tween */ var Glide = { name: 'egret.Glide' }; // eui.Button"),
    false
  );
});

test('the declarations of a library say which names a game may import', compiles, () => {
  const ts = createRequire(import.meta.url)(compiler);
  assert.deepEqual(
    [...declaredNames(ts, 'var Glide = {}; window.Chime = 1; (function () { var inner = 1; })();')],
    ['Glide', 'Chime']
  );
  const { names, text } = exportedTypes(
    ts,
    'declare namespace Glide { function ease(n: number): number; }\ninterface GlideOptions { speed: number }\ndeclare var VERSION: string;\n'
  );
  assert.deepEqual(names, ['Glide', 'VERSION']);
  assert.match(text, /^export declare namespace Glide/m);
  assert.match(text, /^export interface GlideOptions/m);
});

/** Turns data files into tables and modules, and reads them back as the new game does. */
async function readBack(t, data) {
  const { tables, files } = toTables(Object.entries(data).map(([name, value]) => ({ name, value }))),
    dir = folder(t, Object.fromEntries(files.map(one => [one.path, one.text])));
  assert.equal(
    complaints(dir, { '@egret/wing/runtime': [inRepository('Wing/server/project-types/egret7-wing.d.ts')] }),
    ''
  );
  // Wing gives the rows as they stand in tables.json.
  const kept = JSON.parse(JSON.stringify(tables)),
    { readConfig } = await load(dir, 'src/data/config.ts');
  return { tables, config: readConfig({ table: name => kept[name] ?? assert.fail(`There is no table ${name}.`) }) };
}

test('the data of a game reads back as it was, whatever its shape, and its rows stand in tables', async t => {
  const data = {
      lamps_json: [
        { id: 1, name: 'Dusk', price: 1.5, parts: ['wick', 'oil'] },
        { id: 2, name: "Moth's", at: { x: -3, y: 0 }, sold: null }
      ],
      shelf_json: { top: { id: 7, wide: 3 }, low: { id: 8, wide: 4 } },
      hours_json: { 18: { open: true }, 6: { open: false } },
      setting_json: { speed: 0.25, words: 'line one\r\nline "two" \\ end', steps: [1, [2, 3], {}], none: null },
      signs_json: { 'one\rtwo': 1, "it's\nso": { 'a\\b': 2 }, '\u2028': 3 },
      large_json: [{ id: 2 ** 60 }],
      empty_json: [],
      one_json: 5
    },
    { tables, config } = await readBack(t, data);
  assert.deepEqual(config, data);
  assert.deepEqual(Object.keys(tables), ['lamps', 'shelf', 'hours']);
  assert.deepEqual(tables.shelf[0], { key: 'top', id: 7, wide: 3 });
});

test('the languages of a game stand side by side in the table that Wing knows as its words', async t => {
  const data = {
      lang_zh_json: { open: '开门', price: '价格：{0}', night: '夜里' },
      lang_en_json: { open: 'Open', price: 'Price: {0}' },
      tips_json: { first: 'Buy oil.', second: 'Light a lamp.' }
    },
    { tables, config } = await readBack(t, data);
  assert.deepEqual(config, data);
  assert.deepEqual(tables.strings, [
    { id: 'open', zh: '开门', en: 'Open' },
    { id: 'price', zh: '价格：{0}', en: 'Price: {0}' },
    { id: 'night', zh: '夜里' }
  ]);
  // The first language of a game often says nothing of itself in the name of its file.
  const files = { hint_json: { open: '开门', shut: '关门' }, hint_en_json: { open: 'Open', shut: 'Shut' } },
    hints = await readBack(t, files);
  assert.deepEqual(hints.config, files);
  for (const name of Object.keys(hints.tables.hint[0])) assert.match(name, /^\w+$/);
});

test('data files whose names are taken in code or by each other all read back', async t => {
  const words = (one, two) => ({ ok: one, no: two }),
    data = {
      // Indonesian is called `id`, as the rows of a table are found by.
      ...{ lang_en_json: words('OK', 'No'), lang_id_json: words('Oke', 'Tidak') },
      ...{ tip_a_json: words('one', 'two'), tip_b_json: words('three', 'four'), tip_json: [{ n: 1 }] },
      ...{ class_json: { size: 1 }, default_json: { size: 2 }, config_json: { size: 3 } },
      ...{ record_json: [{ size: 4 }], configs_json: [{ size: 5 }], shelf_json: { top: { n: 1 }, low: { n: 2 } } },
      ...{ 'a-b.json': [{ n: 1 }], a_b: [{ n: 2 }], '1st': [{ n: 3 }], 灯_json: [{ n: 4 }] }
    },
    { config } = await readBack(t, data);
  assert.deepEqual(config, data);
});
