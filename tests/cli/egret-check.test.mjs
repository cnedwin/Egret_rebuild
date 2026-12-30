// SPDX-License-Identifier: Apache-2.0
// `egret check` is what an agent runs on a game before running it. Each rule is held to a mistake it must catch and to
// the near miss it must let through, in a game folder written here, and the command to the same answer from a game's
// engine copy. The games of cnedwin/PortedGamesEgret, all of which run, gave no error when this was written.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GUIDE, ROOT, loadCards } from '../../tools/egret-guide.mjs';
import {
  RULES,
  checkGame,
  checkReport,
  exportsFromReference,
  importsOf,
  updateBodies
} from '../../tools/egret-check.mjs';
import { main } from '../../tools/egret.mjs';
import { vendorGame } from '../../tools/vendor-game.mjs';

const MAIN = `import { play } from '@egret/engine/play';
import { Sprite, createCanvasHost } from '@egret/engine';
import { play as again } from '@egret/engine';
import { createSaveStor } from '@egret/engine/kit';
import { createWorld } from '@egret/engine/physics';
import engine from '@egret/engine';
import { audio } from '../vendor/engine/dist/web/audio.js';
import { createSharedMaterial2D } from '@egret/contracts';

window.addEventListener('keydown', event => {
  event.stopPropagation();
}, true);

const game = await play({
  width: 320,
  height: 180,
  transparent: true,
  setup(game) {
    game.text('Score', { x: 10, y: 10 });
  },
  update(seconds, game) {
    if (game.pointer.pressed) game.text('Hit', { x: 20, y: 20 });
  }
});
game.canvas.parentElement.style.background = 'transparent';
localStorage.setItem('best', '3');
try {
  localStorage.setItem('best', '4');
} catch {}
const storage = { setItem: (key, value) => localStorage.setItem(key, value) };
`;

const ACCEPT = `localStorage.setItem('seed', '1');
const x = { update(s) { game.text('in a test'); } };
`;

/** A game folder with the files given, under a new temporary directory. */
function game(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-check-'));
  const folder = path.join(root, 'CheckGame');
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
  return { root, folder };
}
const by = (findings, rule) => findings.filter(item => item.rule === rule);

// Break caught: an import that names nothing found to be right, a misspelled name or entry not told what it should be,
// or an import clause read wrongly.
test('EC01 imports are read in all their forms, and the API reference gives every entry with its names', () => {
  const found = importsOf(
    "import { a, b as c, type D } from '@egret/engine';\nimport * as all from '@egret/engine/kit';\nimport x, { y } from 'z';\nexport { e } from './e.mjs';\nconst m = await import('@egret/engine/play');\n"
  );
  assert.deepEqual(
    found.map(item => [item.specifier, item.names, item.isDefault, item.line]),
    [
      ['@egret/engine', ['a', 'b', 'D'], false, 1],
      ['@egret/engine/kit', undefined, false, 2],
      ['z', ['y'], true, 3],
      ['./e.mjs', ['e'], false, 4],
      ['@egret/engine/play', undefined, false, 5]
    ]
  );
  const entries = exportsFromReference(
    fs.readFileSync(path.join(ROOT, 'knowledge-base/en/docs/api-reference.md'), 'utf8')
  );
  assert.ok(entries.size >= 40);
  assert.ok(entries.get('@egret/engine/play').has('play'));
  assert.ok(entries.get('@egret/engine/kit').has('createSaveStore'));
  const bodies = updateBodies('const o = { setup() {}, update(s, g) { if (a) { b(); } c(); }, other() {} };');
  assert.deepEqual(
    bodies.map(body => body.text),
    ['{ if (a) { b(); } c(); ']
  );
  // Every rule sends its reader to a card that exists.
  const ids = new Set(loadCards().map(card => card.id));
  for (const [rule, { card }] of Object.entries(RULES)) assert.ok(ids.has(card), rule + ' names ' + card);
});

// Break caught: any rule that stops finding its mistake, or starts finding the near miss beside it.
test('EC02 every rule finds its mistake and lets the right way through', () => {
  const { root, folder } = game({
    'src/main.mjs': MAIN,
    'test/accept.mjs': ACCEPT,
    'vendor/importmap.json': JSON.stringify({
      imports: {
        '@egret/engine': './vendor/engine/dist/index.js',
        '@egret/engine/play': './vendor/engine/dist/web/play.js'
      }
    }),
    'index.html':
      '<script type="importmap">{"imports": {"@egret/engine": "./a.js", "@egret/engine/play": "./b.js", "@egret/engine/kit": "./c.js"}}</script>',
    'ENGINE-NOTES.md':
      '### 1. Keys — open\n<!-- engine-note: {"id": "CheckGame#1", "status": "open", "topic": "play-page-keys"} -->\n'
  });
  try {
    const { findings } = checkGame(folder, ROOT, { resolvedGuide: GUIDE });
    const names = by(findings, 'unknown-name').map(item => [item.line, item.message]);
    assert.deepEqual(
      names.map(([line]) => line),
      [2, 3, 4, 6],
      JSON.stringify(names)
    );
    assert.match(names[0][1], /^createCanvasHost is not exported by @egret\/engine\. Look it up/);
    assert.match(names[1][1], /^play is not exported by @egret\/engine\. It is exported by @egret\/engine\/play\.$/);
    assert.match(names[2][1], /Did you mean createSaveStore\?$/);
    assert.match(names[3][1], /has no default export/);
    assert.deepEqual(
      by(findings, 'unknown-entry').map(item => [item.line, item.message]),
      [[5, '@egret/engine/physics is not an entry of the engine. The nearest is @egret/engine/physics2d.']]
    );
    assert.deepEqual(
      by(findings, 'entry-not-in-copy').map(item => item.line),
      [4, 8],
      'kit and @egret/contracts are not in the copy; physics, not an entry, is told once'
    );
    assert.deepEqual(
      by(findings, 'entry-not-in-page').map(item => item.line),
      []
    );
    assert.deepEqual(
      by(findings, 'engine-internals').map(item => item.line),
      [7]
    );
    assert.deepEqual(
      by(findings, 'text-in-update').map(item => [item.file, item.line]),
      [['src/main.mjs', 22]]
    );
    assert.deepEqual(
      by(findings, 'stale-workaround').map(item => item.line),
      [10, 25]
    );
    assert.deepEqual(
      by(findings, 'bare-storage').map(item => [item.file, item.line]),
      [['src/main.mjs', 26]]
    );
    assert.deepEqual(
      by(findings, 'notes-resolved').map(item => item.line),
      [1]
    );
    for (const item of findings) assert.equal(item.severity, RULES[item.rule].severity);
    // A page whose import map leaves an entry out is told; one that loads the copy's importmap.js is not.
    fs.writeFileSync(
      path.join(folder, 'index.html'),
      '<script type="importmap">{"imports": {"@egret/engine/play": "./b.js"}}</script>'
    );
    assert.deepEqual(
      by(checkGame(folder, ROOT).findings, 'entry-not-in-page').map(item => item.line),
      [2, 3, 4, 6]
    );
    fs.writeFileSync(path.join(folder, 'index.html'), '<script src="vendor/importmap.js"></script>');
    assert.equal(by(checkGame(folder, ROOT).findings, 'entry-not-in-page').length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Break caught: a game with errors passing, a clean game failing, warnings failing without --strict, or a report that
// does not say where to look.
test('EC03 the report fails on an error, on a warning only with --strict, and names the card of each finding', () => {
  const clean = game({
    'src/main.mjs': "import { play } from '@egret/engine/play';\nawait play({ width: 1, height: 1 });\n"
  });
  const warned = game({
    'src/main.mjs': "import { play } from '@egret/engine/play';\nlocalStorage.setItem('a', 'b');\n"
  });
  const broken = game({ 'src/main.mjs': "import { plays } from '@egret/engine/play';\n" });
  try {
    const ok = checkReport(clean.folder, ROOT, { command: 'egret' });
    assert.equal(ok.code, 0);
    assert.match(ok.text, /^0 errors and 0 warnings in 1 files, 1 imports of the engine\. Run the game next\.\n$/);
    assert.equal(checkReport(warned.folder, ROOT, { command: 'egret' }).code, 0);
    assert.equal(checkReport(warned.folder, ROOT, { command: 'egret', strict: true }).code, 1);
    const bad = checkReport(broken.folder, ROOT, { command: 'node vendor/egret.mjs' });
    assert.equal(bad.code, 1);
    assert.match(
      bad.text,
      /^error {3}src\/main\.mjs:1 {2}unknown-name {2}plays is not exported by @egret\/engine\/play\. Did you mean play\? {2}\(node vendor\/egret\.mjs card choose-entry\)$/m
    );
    const json = JSON.parse(checkReport(broken.folder, ROOT, { json: true }).text);
    assert.equal(json.findings[0].rule, 'unknown-name');
    assert.equal(checkReport(path.join(clean.root, 'nowhere'), ROOT, {}).code, 2);
  } finally {
    for (const item of [clean, warned, broken]) fs.rmSync(item.root, { recursive: true, force: true });
  }
});

// Break caught: the engine copy without what the check reads, or a copy that checks against other names than here.
test('EC04 the engine copy checks the game it sits in, against the names of its own pin', () => {
  const { root, folder } = game({ 'src/main.mjs': "import { play, plays } from '@egret/engine/play';\n" });
  try {
    vendorGame(folder, ['@egret/engine', '@egret/engine/play']);
    const kit = JSON.parse(fs.readFileSync(path.join(folder, 'vendor', 'egret', 'exports.json'), 'utf8')).entries;
    assert.ok(kit['@egret/engine/play'].includes('play'));
    const run = spawnSync(process.execPath, ['vendor/egret.mjs', 'check'], { cwd: folder, encoding: 'utf8' });
    assert.equal(run.status, 1, run.stderr);
    assert.match(
      run.stdout,
      /src\/main\.mjs:1 {2}unknown-name {2}plays is not exported by @egret\/engine\/play\. Did you mean play\?/
    );
    assert.match(run.stdout, /\(node vendor\/egret\.mjs card choose-entry\)/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// The CLI loads cards before it scans a game. A consumer checkout must not fail before the actual check runs.
test('EC05 the vendored strict check reads guide cards in a CRLF consumer checkout', () => {
  const { root, folder } = game({
    'src/main.mjs': "import { play } from '@egret/engine/play';\nawait play({ width: 1, height: 1 });\n",
    'index.html': '<script src="vendor/importmap.js"></script>'
  });
  try {
    vendorGame(folder, ['@egret/engine', '@egret/engine/play']);
    const run = () =>
      spawnSync(process.execPath, ['vendor/egret.mjs', 'check', '.', '--strict', '--json'], {
        cwd: folder,
        encoding: 'utf8'
      });
    const lf = run();
    assert.equal(lf.status, 0, lf.stderr || lf.stdout);
    const guide = path.join(folder, 'vendor', 'egret', 'guide');
    const cards = loadCards(guide);
    assert.ok(cards.some(card => card.id === 'sequence-markers'));
    for (const card of cards) {
      const file = path.join(guide, ...card.file.split('/'));
      const crlf = card.text.replace(/\r?\n/g, '\r\n');
      fs.writeFileSync(file, crlf);
      assert.equal(fs.readFileSync(file).subarray(0, 5).toString('hex'), '2d2d2d0d0a');
    }
    const windows = run();
    assert.equal(windows.status, 0, windows.stderr || windows.stdout);
    assert.deepEqual(JSON.parse(windows.stdout), JSON.parse(lf.stdout));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Break caught: a damaged engine copy or a link that leads nowhere stopping the check with a stack, where an agent reads
// the findings, or a check that reads a folder as a script.
test('EC06 a damaged import map of the engine copy is a finding, and a link that leads nowhere is not read', t => {
  const source = "import { play } from '@egret/engine/play';\n";
  const damaged = game({ 'src/main.mjs': source, 'vendor/importmap.json': '{ not json' });
  const empty = game({ 'src/main.mjs': source, 'vendor/importmap.json': 'null' });
  const linked = game({ 'src/main.mjs': source, 'assets/.keep': '' });
  try {
    for (const item of [damaged, empty]) {
      const { files, findings } = checkGame(item.folder, ROOT);
      assert.equal(files, 1);
      assert.deepEqual(
        findings.map(finding => [finding.rule, finding.file, finding.line]),
        [['entry-not-in-copy', 'vendor/importmap.json', 1]]
      );
      assert.match(findings[0].message, /copy the engine again/);
      const report = checkReport(item.folder, ROOT, { json: true });
      assert.equal(report.code, 1);
      assert.equal(JSON.parse(report.text).findings.length, 1);
    }
    try {
      fs.symlinkSync('nowhere.js', path.join(linked.folder, 'broken.js'));
      fs.symlinkSync(path.join(linked.folder, 'assets'), path.join(linked.folder, 'lib.js'), 'junction');
    } catch (error) {
      // Windows refuses a file link to an account without the privilege to make one.
      if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
      t.skip('this account may not make a symbolic link');
      return;
    }
    const result = checkGame(linked.folder, ROOT);
    assert.equal(result.files, 1);
    assert.deepEqual(result.findings, []);
    assert.match(checkReport(linked.folder, ROOT, { command: 'egret' }).text, /^0 errors and 0 warnings in 1 files/);
  } finally {
    for (const item of [damaged, empty, linked]) fs.rmSync(item.root, { recursive: true, force: true });
  }
});

// Break caught: --json printing nothing, or a stack with the host path of the game, when a command stops on an error it
// did not expect; an agent and Wing's check tool parse stdout as one result object.
test('EC07 with --json a check prints one result object, also when a command stops on an unexpected error', async () => {
  const { root, folder } = game({
    'src/main.mjs': "import { play } from '@egret/engine/play';\n",
    'vendor/importmap.json': '{ not json',
    'index.html': '<script src="vendor/importmap.js"></script>',
    'pw.mjs': ''
  });
  try {
    const checked = await main(['check', folder, '--json'], []);
    assert.equal(checked.code, 1);
    const result = JSON.parse(checked.text);
    assert.equal(result.command, 'check');
    assert.equal(result.ok, false);
    assert.deepEqual(
      result.diagnostics.map(item => [item.code, item.file]),
      [['entry-not-in-copy', 'vendor/importmap.json']]
    );
    const run = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('../../tools/egret.mjs', import.meta.url)), 'check', folder, '--json'],
      { encoding: 'utf8' }
    );
    assert.equal(run.status, 1, run.stderr);
    assert.equal(run.stderr, '');
    assert.deepEqual(JSON.parse(run.stdout), result);
    // A command that throws: its message names a host path, which the result leaves out.
    const secret = path.join(root, 'private-host-folder');
    const thrown = () => {
      throw Object.assign(new Error(`spawn ${secret} EACCES`), { code: 'EACCES' });
    };
    const args = ['verify', path.join(folder, 'index.html'), '--playwright', path.join(folder, 'pw.mjs')];
    const stopped = await main([...args, '--out', path.join(root, 'out'), '--json'], [], { spawnSync: thrown });
    assert.equal(stopped.code, 1);
    assert.ok(!stopped.text.includes('private-host-folder'), stopped.text);
    const failed = JSON.parse(stopped.text);
    assert.equal(failed.command, 'verify');
    assert.equal(failed.exitCode, 1);
    assert.deepEqual(
      failed.diagnostics.map(item => [item.severity, item.code]),
      [['error', 'EGRET_CLI_FAILED']]
    );
    assert.match(failed.diagnostics[0].message, /EACCES/);
    // Without --json the error is not caught: the text form keeps the stack of where it stopped.
    await assert.rejects(main([...args, '--out', path.join(root, 'out2')], [], { spawnSync: thrown }), /EACCES/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// A declaration-only dependency needs an exported name, but never a browser import map entry.
test('EC08 check follows the Wing entry into TypeScript and checks both types and values at the imported name', async t => {
  const { folder, root } = game({
    'game.mjs': "import './src/main.ts';",
    'src/main.ts': "import { Hero } from './nested/hero.ts';",
    'src/nested/hero.ts': [
      "import type { BitmapResourceSlot as Slot } from '@egret/engine';",
      "export type { WingContext } from '@egret/wing/runtime';",
      "export { Sprite as Hero, type PlayGame } from '@egret/2d';",
      'import /* comments */ {',
      '  createEngine as engine,',
      '  WrongName as renamed',
      "} from '@egret/2d';",
      "// import { falseAlarm } from '@egret/engine';",
      "/* export { falseAlarm } from '@egret/3d'; */",
      'const example = "import { bad } from \'@egret/2d\'";'
    ].join('\n'),
    'src/other.mts': "export type { Missing as Alias } from '@egret/3d';",
    'tests/check.cts': "import { type PlayGame } from '@egret/2d';",
    'types/egret/egret2d.d.ts': "export { Sprite, PlayGame, createEngine } from 'engine';",
    'types/egret/egret3d.d.ts': "export { Sprite3D } from 'engine';",
    'types/egret7-wing.d.ts': 'export interface WingContext {}',
    'index.html': '<script type="importmap">{"imports":{"@egret/2d":"./vendor.js"}}</script>',
    'node_modules/pkg/skip.ts': "import { Bad } from '@egret/engine';",
    'dist/main.js': "import { Bad } from '@egret/engine';"
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const response = await main(['check', folder, '--strict', '--json', '--detail'], []);
  assert.equal(response.code, 1, response.text);
  const report = JSON.parse(response.text);
  assert.deepEqual(
    report.diagnostics.map(d => [d.code, d.file, d.line]),
    [
      ['unknown-name', 'src/nested/hero.ts', 6],
      ['unknown-name', 'src/other.mts', 1]
    ]
  );
  assert.equal(report.counts.engineImports, 6);
  assert.equal(report.coverage.entry, 'src/main.ts');
  assert.equal(report.coverage.typeScriptFiles, 4);
  assert.ok(report.details.sources.includes('src/nested/hero.ts'));
  assert.match(report.diagnostics[0].message, /WrongName is not exported/);
  assert.match(report.diagnostics[1].message, /Missing is not exported/);
});

test('EC09 strict check refuses empty and incomplete scans without requiring an engine import', async t => {
  for (const files of [
    { 'types/x.d.ts': 'export interface X {}' },
    { 'src/main.ts': ' '.repeat(2 * 1024 * 1024 + 1), 'helper.js': '' },
    { 'game.mjs': "import './src/main.ts';" }
  ]) {
    const { root, folder } = game(files);
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const result = JSON.parse((await main(['check', folder, '--strict', '--json'], [])).text);
    assert.equal(result.ok, false, JSON.stringify(files).slice(0, 70));
    assert.equal(result.coverage.complete, false);
    assert.ok(result.diagnostics.some(item => item.code === 'incomplete-check'));
  }
  const { root, folder } = game({ 'src/main.ts': 'export const count: number = 1;' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const valid = JSON.parse((await main(['check', folder, '--strict', '--json'], [])).text);
  assert.equal(valid.ok, true);
  assert.equal(valid.coverage.complete, true);
  assert.equal(valid.counts.engineImports, 0);
});

test('EC10 the standalone kit checks TS exports, aliases and erased imports against its own pin', t => {
  const { root, folder } = game({
    'src/main.ts': [
      "import type { PlayGame } from '@egret/engine/play';",
      "export { Sprite as Hero } from '@egret/engine';",
      "import { Spritee as Hero2 } from '@egret/engine';",
      "type Active = import('@egret/engine/play').PlayGame;",
      "type Missing = import('@egret/engine/play').PlayGem;"
    ].join('\n')
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  vendorGame(folder, ['@egret/engine']);
  const run = spawnSync(process.execPath, ['vendor/egret.mjs', 'check', '.', '--strict', '--json'], {
    cwd: folder,
    encoding: 'utf8'
  });
  assert.equal(run.status, 1, run.stderr || run.stdout);
  const report = JSON.parse(run.stdout);
  assert.deepEqual(
    report.diagnostics.map(d => [d.code, d.file, d.line]),
    [
      ['unknown-name', 'src/main.ts', 3],
      ['unknown-name', 'src/main.ts', 5]
    ]
  );
  assert.equal(report.counts.engineImports, 5);
});

test('EC11 literal names and namespace forms survive comments, multibyte aliases and escaped slashes', () => {
  const text = [
    String.raw`const regex = /\/\//; export { "Sprite" as 主角 } from '@egret/engine';`,
    "import type * as 类型 from '@egret/engine';",
    "export * from '@egret/engine/input';",
    "import 主角 from '@egret/engine';",
    "const tutorial = `import { Missing } from '@egret/3d';`;"
  ].join('\n');
  assert.deepEqual(
    importsOf(text).map(item => [item.line, item.names, item.typeOnly, item.isDefault]),
    [
      [1, ['Sprite'], false, false],
      [2, undefined, true, false],
      [3, undefined, false, false],
      [4, undefined, false, true]
    ]
  );
});

test('EC12 a missing declaration table cannot stand in for a strict pass', t => {
  const { root, folder } = game({
    'src/main.ts': "import { Sprite } from '@egret/2d';",
    'types/egret/egret2d.d.ts': '/* truncated before the exports */'
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const response = checkReport(folder, ROOT, { strict: true, json: true });
  const result = JSON.parse(response.text);
  assert.equal(response.code, 1);
  assert.equal(result.coverage.complete, false);
  assert.equal(result.findings[0].rule, 'incomplete-check');
  assert.equal(result.findings[0].file, 'src/main.ts');
});

test('EC13 every modular Wing template checks its own sources and resolves the Wing declarations', () => {
  const templates = path.join(ROOT, 'Wing/games');
  const games = fs.readdirSync(templates).filter(name => fs.existsSync(path.join(templates, name, 'src/main.ts')));
  assert.ok(games.length > 0);
  for (const name of games) {
    const dir = path.join(templates, name);
    const scanned = checkGame(dir, ROOT, { resolvedGuide: GUIDE });
    assert.equal(scanned.coverage.entry, 'src/main.ts', name);
    assert.deepEqual(scanned.findings, [], name);
    const owner = fs.existsSync(path.join(dir, 'types/egret7-wing.d.ts')) ? 'project' : 'Wing';
    assert.equal(scanned.coverage.declarations['@egret/wing/runtime']?.owner, owner, name);
    const expected = fs
      .readdirSync(path.join(dir, 'src'), { recursive: true })
      .filter(file => file.endsWith('.ts') && !file.endsWith('.d.ts'))
      .map(file => 'src/' + file.split(path.sep).join('/'));
    assert.deepEqual(
      scanned.sources.filter(file => file.startsWith('src/') && file.endsWith('.ts')).sort(),
      expected.sort(),
      name
    );
  }
});

test('EC14 HTML checks isolate scripts from page text, comments and non-code script bodies', t => {
  const { root, folder } = game({
    'index.html': [
      "<p>Don't worry.</p><pre>import { Tutorial } from '@egret/2d';</pre>",
      "<!-- <script>import { Hidden } from '@egret/2d';</script> -->",
      "<script type='text/plain'>import { Example } from '@egret/2d';</script>",
      "<script type='module'>import { Unknown } from '@egret/2d';</script>",
      "<p>I've finished.</p><script>import('@egret/wing/rumtime');</script>"
    ].join('\n')
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = checkGame(folder, ROOT);
  assert.deepEqual(
    result.findings.map(item => [item.rule, item.line]),
    [
      ['unknown-name', 4],
      ['unknown-entry', 5]
    ]
  );
  assert.match(result.findings[0].message, /Unknown/);
  assert.equal(
    importsOf("<p>Don't worry.</p><script type='module'>import { Unknown } from '@egret/2d';</script>")[0].names[0],
    'Unknown'
  );
  assert.match(result.findings[1].message, /@egret\/wing\/runtime/);
});

test('EC15 regex literals, division and nested template expressions preserve live imports only', () => {
  const text = [
    "const re=/[//]/; import { Nothing } from '@egret/engine';",
    "const quoted = /['\"]import { Hidden } from 'elsewhere'/;",
    "const ratio = a / b / c; export { Sprite as Hero } from '@egret/2d';",
    "const tutorial = `import('hidden') \\${import('escaped')}`;",
    "const url = `prefix ${opts ? { load: `${import('@egret/3d')}` } : import('@egret/engine/play')}`;",
    "import type { WingContext as Context } from '@egret/wing/runtime';",
    'const literal = import(`@egret/2d`);'
  ].join('\n');
  assert.deepEqual(
    importsOf(text, true).map(item => [item.line, item.specifier]),
    [
      [1, '@egret/engine'],
      [3, '@egret/2d'],
      [5, '@egret/3d'],
      [5, '@egret/engine/play'],
      [6, '@egret/wing/runtime'],
      [7, '@egret/2d']
    ]
  );
});

test('EC16 missing Wing aliases fail without a vendor copy map, but other packages remain independent', t => {
  const { root, folder } = game({
    'src/main.ts': [
      "import type { Context } from '@egret/wing/rumtime';",
      "export { Sprite as Player } from '@egret/22d';",
      "import { Sprite } from '@egret/2d';",
      "import { Other } from '@egret/runtime';",
      "import { Widget } from '@egret/2d-widgets';"
    ].join('\n')
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = checkGame(folder, ROOT);
  assert.deepEqual(
    result.findings.map(item => [item.rule, item.line]),
    [
      ['unknown-entry', 1],
      ['unknown-entry', 2]
    ]
  );
  assert.match(result.findings[1].message, /@egret\/2d/);
});

test('EC17 a standalone quote in JSX or unfinished code and attribute examples cannot hide later imports', t => {
  const { root, folder } = game({
    'src/page.tsx': '<span>Don\'t worry.</span>\nimport { Ghost } from "@egret/2d";',
    'src/unclosed.ts': "const message = \"unfinished\nexport { Ghost } from '@egret/3d';",
    'index.html': "<script data-msg=\" type='note'\" type=module>import { Ghost } from '@egret/2d';</script>"
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = checkGame(folder, ROOT);
  assert.deepEqual(
    result.findings.map(item => [item.rule, item.file, item.line]),
    [
      ['unknown-name', 'index.html', 1],
      ['unknown-name', 'src/page.tsx', 2],
      ['unknown-name', 'src/unclosed.ts', 2]
    ]
  );
});

test('EC18 only complete literal imports count, and an erased module type needs no page mapping', t => {
  const { root, folder } = game({
    'index.html': [
      '<script type="importmap">{"imports":{}}</script>',
      '<script type="module" SRC="main.js">import { Missing } from "@egret/engine"</script>',
      '<script src="main.js" type=module>localStorage.setItem("x", 1)</script>',
      '<pre>localStorage.setItem("x", 1)</pre>'
    ].join('\n'),
    'main.js': '// localStorage.setItem("x", 1)',
    'src/main.ts': [
      "const lazy = import('@egret/engine/' /* suffix */ + entry);",
      "type D = typeof import('@egret/engine/display');",
      "const tutorial = 'localStorage.setItem(1, 2); update() { game.text() }';",
      "void import('@egret/engine', { with: {} }).then(use);",
      "localStorage.setItem('real', '1');"
    ].join('\n')
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = checkGame(folder, ROOT);
  assert.deepEqual(
    result.findings.map(item => [item.rule, item.file, item.line]),
    [
      ['entry-not-in-page', 'src/main.ts', 4],
      ['bare-storage', 'src/main.ts', 5]
    ]
  );
  assert.equal(result.engineImports, 2);
  assert.equal(importsOf("const runtime = typeof import('@egret/engine');", true)[0].typeOnly, false);
});

test('EC19 local module suffixes cannot hide a missing or excluded source', t => {
  const { root, folder } = game({
    'src/main.ts': [
      "import './missing.ts?rev=5';",
      "import './missing.ts#v1';",
      "import './build/score';",
      "import './missing';",
      "import './score?rev=1#v2';",
      "import './nested';",
      "import './nested/';",
      "import './score.ts?rev=1#v2';",
      "import './missing.mjs#v1';"
    ].join('\n'),
    'src/build/score.ts': "import { Missing } from '@egret/engine';",
    'src/nested/index.js': '',
    'src/score.ts': ''
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = checkGame(folder, ROOT);
  assert.equal(result.coverage.complete, false);
  assert.deepEqual(
    by(result.findings, 'incomplete-check').map(item => item.line),
    [1, 2, 3, 4, 9]
  );
});

test('EC20 the Wing bundle must export each value, while standalone entry checks stay independent', t => {
  const { root, folder } = game({
    'src/main.ts': [
      "import { Sprite } from '@egret/engine';",
      "import { setZIndex } from '@egret/engine/display';",
      "export { Object3D } from '@egret/engine/world3d';",
      "import { play, type PlayGame } from '@egret/engine/play';",
      "import type { PlayGame as Game } from '@egret/engine/play';",
      'console.log(Sprite, setZIndex, play);'
    ].join('\n')
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(checkGame(folder, ROOT).findings, []);
  for (const mode of ['2d', '3d']) {
    fs.writeFileSync(path.join(folder, 'wing.project.json'), JSON.stringify({ mode, engine: 'builtin' }));
    const result = checkGame(folder, ROOT);
    assert.deepEqual(
      result.findings.map(item => [item.rule, item.line]),
      mode === '2d'
        ? [
            ['entry-not-in-copy', 2],
            ['entry-not-in-copy', 3]
          ]
        : [['entry-not-in-copy', 2]]
    );
    assert.match(result.findings[0].message, /setZIndex.*@egret\/engine\/display.*builtin/);
    if (mode === '2d') {
      fs.writeFileSync(path.join(folder, 'src/alias.ts'), "export { Object3D } from '@egret/3d';");
      const alias = checkGame(folder, ROOT).findings.find(item => item.file === 'src/alias.ts');
      assert.match(alias?.message ?? '', /Object3D.*egret2d\.mjs/);
    }
  }
});

test('EC21 a declared type cannot be used as a runtime export of the Wing bundle', t => {
  const { root, folder } = game({
    'src/main.ts': [
      "import { PlayGame as Active } from '@egret/2d';",
      "export { type PlayGame, play } from '@egret/2d';",
      'console.log(Active);'
    ].join('\n')
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = checkGame(folder, ROOT);
  assert.deepEqual(
    result.findings.map(item => [item.rule, item.line]),
    [['entry-not-in-copy', 1]]
  );
  assert.match(result.findings[0].message, /PlayGame.*egret2d\.mjs/);
});

test('EC22 a property initializer and a conditional arm evaluate typeof import at runtime', t => {
  const { root, folder } = game({
    'index.html': '<script type="importmap">{"imports":{}}</script>',
    'src/main.ts': [
      "const flags = { loaded: typeof import('@egret/engine/display') };",
      "const state = ready ? 'ok' : typeof import('@egret/engine/play');",
      "type Shape = typeof import('@egret/engine');",
      "declare const values: typeof import('@egret/engine');",
      "const state2 = { first: 0, second: typeof import('@egret/engine') };",
      "function load(x: number, api: typeof import('@egret/engine')) { return api; }",
      "interface Context { api: typeof import('@egret/engine'); }",
      "type Options = { api: typeof import('@egret/engine') };"
    ].join('\n')
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = checkGame(folder, ROOT);
  assert.deepEqual(
    result.findings.map(item => [item.rule, item.line]),
    [
      ['entry-not-in-page', 1],
      ['entry-not-in-page', 2],
      ['entry-not-in-page', 5]
    ]
  );
});

test('EC23 Wing resolves a literal .js path without the TypeScript substitution of a standalone build', t => {
  const { root, folder } = game({
    'src/main.ts': "import './score.js?v=1';\nimport './score';\nimport './score.ts';",
    'src/score.ts': 'export const score = 1;'
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(checkReport(folder, ROOT, { strict: true }).code, 0);
  fs.writeFileSync(path.join(folder, 'wing.project.json'), '{"engine":"builtin"}');
  const result = checkGame(folder, ROOT);
  assert.deepEqual(
    result.findings.map(item => [item.rule, item.line]),
    [['incomplete-check', 1]]
  );
  assert.equal(result.coverage.complete, false);
  assert.equal(checkReport(folder, ROOT, { strict: true }).code, 1);
  fs.writeFileSync(path.join(folder, 'src/score.js'), 'export const score = 2;');
  assert.equal(checkReport(folder, ROOT, { strict: true }).code, 0);
});

test('EC24 Wing scans authored modules under src even when their names resemble output directories', t => {
  const { root, folder } = game({
    'wing.project.json': '{"engine":"builtin"}',
    'src/main.ts': "import './build/score';\nimport './dist/league.ts';\nimport './out/log';",
    'src/build/score.ts': "import { Unknown } from '@egret/engine';",
    'src/dist/league.ts': 'export const league = 2;',
    'src/out/log/index.js': 'export const log = true;',
    'src/build/vendor/runtime.ts': "import { Vendor } from '@egret/engine';",
    'src/dist/node_modules/pkg/main.js': "import { ThirdParty } from '@egret/engine';",
    'src/build/nested/wing.project.json': '{}',
    'src/build/nested/main.ts': "import { Nested } from '@egret/engine';",
    'build/score.ts': "import { Generated } from '@egret/engine';"
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = checkGame(folder, ROOT);
  assert.equal(result.coverage.complete, true);
  assert.deepEqual(result.sources, ['src/build/score.ts', 'src/dist/league.ts', 'src/main.ts', 'src/out/log/index.js']);
  assert.deepEqual(
    result.findings.map(item => [item.rule, item.file]),
    [['unknown-name', 'src/build/score.ts']]
  );
});

const nativeEntry = '<script type="module" src="./game.mjs"></script>';
test('EC25 a direct browser import needs its URL even when its source was scanned', async t => {
  const { root, folder } = game({
    'index.html': nativeEntry,
    'package.json': '{"type":"module"}',
    'game.mjs': "import './dep.mjs';",
    'dep.mjs': ''
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const check = async (...flags) => JSON.parse((await main(['check', folder, ...flags, '--json'], [])).text);
  assert.equal((await check('--strict')).exitCode, 0);
  fs.writeFileSync(path.join(folder, 'game.mjs'), "\nimport './dep';");
  const warn = await check();
  assert.equal(warn.exitCode, 0);
  assert.equal(warn.coverage.complete, true);
  assert.deepEqual(
    warn.diagnostics.map(d => [d.code, d.severity, d.file, d.line]),
    [['native-module-url', 'warning', 'game.mjs', 2]]
  );
  assert.match(warn.diagnostics[0].message, /\/dep\b.*dep\.mjs/);
  assert.equal((await check('--strict')).exitCode, 1);
  assert.equal((await check('--strict', '--rewritten-urls')).exitCode, 0);
  assert.match((await main(['help'], [])).text, /--rewritten-urls/);
  fs.writeFileSync(path.join(folder, 'game.mjs'), "import './absent.mjs';");
  for (const flags of [[], ['--rewritten-urls']]) {
    const missing = await check('--strict', ...flags);
    assert.equal(missing.exitCode, 1);
    assert.equal(missing.coverage.complete, false);
    assert.deepEqual(
      missing.diagnostics.map(d => d.code),
      ['incomplete-check']
    );
  }
});

test('EC26 native module paths follow the page, exact files, directory URLs and import maps', t => {
  const { root, folder } = game({
    'index.html': [
      '<!-- <script type=module src=unused.js></script> -->',
      "<script type='importmap'>" +
        JSON.stringify({
          imports: { './src/alias': './entry.js', './src/remap': './other.mjs', './src/lib/': './real/' },
          scopes: { './src/': { './src/scoped': './other.mjs' } }
        }) +
        '</script>',
      '<script type=module>import "./src/first.js?v=2";</script>',
      '<script src="unused.js"></script>'
    ].join('\n'),
    'src/first.js': [
      "export * from './alias';",
      "import './remap';",
      "import './lib/thing.js';",
      "import './scoped';",
      "import './exact';",
      "import './sub/';",
      "import './sub';",
      "import('./hello%20world?rev=1#v2');",
      "import './score.js';"
    ].join('\n'),
    'src/exact': "import './hit';",
    'src/hit.js': '',
    'src/exact.js': '',
    'src/sub/index.mjs': '',
    'src/hello world.mjs': '',
    'src/score.ts': '',
    'src/remap.js': '',
    'src/scoped.mjs': '',
    'other.mjs': '',
    'real/thing.js': '',
    'entry.js': "export * from './src/first.js';\nimport './child';",
    'child.js': '',
    'unused.js': "import './child';"
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = checkGame(folder, ROOT);
  assert.deepEqual(
    result.findings.map(d => [d.rule, d.file, d.line]),
    [
      ['native-module-url', 'entry.js', 2],
      ['native-module-url', 'src/exact', 1],
      ['native-module-url', 'src/first.js', 6],
      ['native-module-url', 'src/first.js', 7],
      ['native-module-url', 'src/first.js', 8]
    ]
  );
  assert.match(result.findings[2].message, /sub\/index\.mjs/);
  assert.match(result.findings[4].message, /hello%20world\?rev=1.*hello world\.mjs/);
  assert.equal(result.coverage.complete, true);
});

test('EC27 Wing, TypeScript and bundler inputs keep their source-resolution rules', t => {
  for (const files of [
    { 'wing.project.json': '{"engine":"builtin"}' },
    { 'index.html': '<script type=module src="./src/main.ts"></script>', 'src/main.ts': "import '../game.mjs';" },
    { 'package.json': '{"scripts":{"build":"vite build"}}' },
    { 'webpack.config.js': '' },
    { 'index.html': '<script type=module src="https://outside.invalid/game.mjs"></script>' }
  ]) {
    const { root, folder } = game({ 'index.html': nativeEntry, 'game.mjs': "import './dep';", 'dep.js': '', ...files });
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    assert.deepEqual(checkGame(folder, ROOT).findings, [], JSON.stringify(files));
  }
});

test('EC28 browser URLs honor the page base and keep unreadable paths incomplete', t => {
  const { root, folder } = game({
    'index.html': [
      '<!-- <base href="/no/"> -->',
      '<base href="./client/">',
      '<script type="module" src="game.js?ver=1#start"></script>',
      '<script type=module>import "./dep#tag";</script>'
    ].join('\n'),
    'client/game.js': [
      "import '../';",
      "import './bad%ZZ';",
      "import './sub%2Fpart.mjs';",
      "import './encoded%23thing.mjs?rev=1';"
    ].join('\n'),
    'client/dep.js': '',
    'index.mjs': '',
    'client/encoded#thing.mjs': '',
    'client/sub/part.mjs': ''
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { findings, coverage } = checkGame(folder, ROOT);
  assert.equal(coverage.complete, false);
  assert.deepEqual(
    findings.map(item => [item.file, item.line, item.rule]),
    [
      ['client/game.js', 1, 'native-module-url'],
      ['client/game.js', 2, 'incomplete-check'],
      ['client/game.js', 3, 'incomplete-check'],
      ['index.html', 4, 'native-module-url']
    ]
  );
  assert.match(findings[0].message, /index\.mjs/);
  assert.match(findings[3].message, /\/client\/dep for \.\/dep#tag/);
});
