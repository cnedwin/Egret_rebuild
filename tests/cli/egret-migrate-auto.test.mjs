// SPDX-License-Identifier: Apache-2.0
// `egret-migrate auto` without a browser, an engine or a real agent: how the work is divided, what a piece has to pass,
// how several pieces become one game, what happens to one that nobody finishes, and what the page lets through. The
// agent is a function here, and the comparison of both games answers what the test wants it to.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { causeOf, readEvent, takeTurn } from '../../tools/egret-migrate/auto/agents.mjs';
import { checkPiece, notOwn, writePart } from '../../tools/egret-migrate/auto/gates.mjs';
import { beginVersions, keep, openFolder, takeOver } from '../../tools/egret-migrate/auto/git.mjs';
import { handOver } from '../../tools/egret-migrate/auto/handover.mjs';
import { lateWays, troublesOf, workThrough, writeParts } from '../../tools/egret-migrate/auto/jobs.mjs';
import { doAct } from '../../tools/egret-migrate/auto/acts.mjs';
import { inLayers, planWork } from '../../tools/egret-migrate/auto/plan.mjs';
import { jsonIn, linesOf } from '../../tools/egret-migrate/auto/prompts.mjs';
import { autoMigrate, tapsIn, waysToSeeAll } from '../../tools/egret-migrate/auto/run.mjs';
import { serveRun } from '../../tools/egret-migrate/auto/server.mjs';
import { openState } from '../../tools/egret-migrate/auto/state.mjs';
import { unzipInto } from '../../tools/egret-migrate/auto/unzip.mjs';
import { wordsOf } from '../../tools/egret-migrate/auto/words.mjs';
import { exportsOf, playConfined } from '../../tools/egret-migrate/rewrite/confined.mjs';
import { nameOnStage, stepsOf } from '../../tools/egret-migrate/rewrite/explore.mjs';
import { createLive, framesIn } from '../../tools/egret-migrate/rewrite/live.mjs';

function folder(t, files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-auto-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  put(dir, files);
  return dir;
}
function put(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
}
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');

/** One file of the old game as `design/plan.json` lists it. */
const file = (
  name,
  { kinds = ['code'], lines = 50, things = 4, uses = [], bases = [], skins = [], steps = [] } = {}
) => ({
  ...{ source: `src/${name}.ts`, original: `design/original/src/${name}.ts`, place: `src/${name}.ts` },
  ...{ kinds, classes: [path.basename(name)], units: [`src/${name}.ts`], lines, things },
  ...{ uses: uses.map(one => `src/${one}.ts`), extends: bases.map(one => `src/${one}.ts`) },
  ...{ skins: skins.map(one => `src/skins/${one}.ts`), steps }
});
const GAME = {
  files: [
    file('Main', { kinds: ['entry'], uses: ['core/Panels', 'home/Home'] }),
    file('core/Panels', { uses: ['core/BasePanel', 'core/Toast'] }),
    file('core/Toast', { kinds: ['view'], skins: ['Toast'], lines: 20 }),
    file('core/BasePanel', { kinds: ['view'], uses: ['core/Panels'] }),
    file('core/Save', { things: 10 }),
    file('home/Home', {
      kinds: ['view'],
      uses: ['core/Save', 'home/Boat', 'shop/Shop'],
      skins: ['Home'],
      steps: ['01']
    }),
    file('home/Boat', { kinds: ['view'] }),
    file('shop/Shop', {
      ...{ kinds: ['view'], uses: ['core/BasePanel', 'shop/Row', 'home/Home'], bases: ['core/BasePanel'] },
      ...{ skins: ['Shop'], steps: ['01', '02'] }
    }),
    file('shop/Row', { kinds: ['row'], uses: ['core/Save'], skins: ['Row'] }),
    file('Adapter', { kinds: ['adapter'] })
  ]
};

test('the common layer comes first, and each screen takes along what only it uses', () => {
  const work = planWork(GAME),
    [common, ...features] = work;
  assert.equal(common.kind, 'common');
  // The toast shows up everywhere, so it belongs to those who show it.
  assert.deepEqual(common.files.toSorted(), [
    ...['src/Main.ts', 'src/core/BasePanel.ts', 'src/core/Panels.ts', 'src/core/Save.ts', 'src/core/Toast.ts']
  ]);
  assert.deepEqual(common.skins, ['src/skins/Toast.ts']);
  assert.deepEqual(features.map(one => [one.id, one.files.toSorted(), one.needs, one.opens]).toSorted(), [
    ['home', ['src/home/Boat.ts', 'src/home/Home.ts'], ['common'], ['shop']],
    ['shop', ['src/shop/Row.ts', 'src/shop/Shop.ts'], ['common'], ['home']]
  ]);
  assert.deepEqual(features.find(one => one.id === 'shop').steps, ['01', '02']);
  // Every file but the adapter has exactly one place.
  assert.equal(new Set(work.flatMap(one => one.files)).size, 9);
  assert.equal(work.flatMap(one => one.files).length, 9);
});

test('a large game is divided further, and no piece waits for a later one', () => {
  const files = [file('Main', { kinds: ['entry'] })];
  for (let n = 0; n < 40; n++)
    files.push(file(`core/C${n}`, { lines: 200, uses: [`core/C${(n * 7) % 40}`, `core/C${Math.max(0, n - 1)}`] }));
  for (let n = 0; n < 30; n++)
    files.push(
      file(`ui/V${n}`, { kinds: ['view'], skins: [`V${n}`], lines: 300, uses: [`core/C${n}`, `core/C${39 - n}`] })
    );
  const work = planWork({ files }),
    before = new Set();
  assert.equal(work.flatMap(one => one.files).length, files.length);
  for (const one of work) {
    assert.ok(one.lines <= 900 || one.files.length === 1 || one.kind === 'common', `${one.id} has ${one.lines} lines`);
    for (const need of one.needs) assert.ok(before.has(need), `${one.id} waits for ${need}`);
    before.add(one.id);
  }
  assert.ok(work.filter(one => one.kind === 'feature').length >= 10);
});

test('another window is looked at along the fewest ways that show everything', () => {
  const does = (...by) => [{ by }, { by: [] }, {}],
    ledger = {
      skins: [
        { file: 'Shop.exml', seen: ['01-start: shop', '02-shop: shop'] },
        { file: 'Quest.exml', seen: ['03-quest: quest-panel'] },
        { file: 'Never.exml', seen: [] }
      ],
      units: [
        { id: 'Home.ts', does: does('01-start', '02-shop', '03-quest') },
        { id: 'Lost.ts', does: does('x-lost') }
      ]
    },
    ways = ['01-start', '02-shop', '03-quest', 'x-lost'];
  assert.deepEqual(waysToSeeAll(ways, ledger), ['01-start', '03-quest', 'x-lost']);
  // Of two that show the same, the shorter one.
  assert.deepEqual(
    waysToSeeAll(ways, ledger, way => (way === '01-start' ? 900 : 300)),
    ['02-shop', '03-quest', 'x-lost']
  );
  assert.deepEqual(waysToSeeAll([], ledger), []);
});

test('files that use each other in a circle stay together', () => {
  const uses = { a: ['b'], b: ['c'], c: ['a', 'd'], d: [], e: ['a'] };
  assert.deepEqual(
    inLayers(['e', 'a', 'b', 'c', 'd'], one => uses[one]),
    [['d'], ['a', 'b', 'c'], ['e']]
  );
});

test('what an agent says is read alike from both of them', () => {
  const claude = [
    { type: 'system', subtype: 'init', session_id: 's1' },
    {
      ...{ type: 'assistant', session_id: 's1' },
      message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/work/src/a.ts' } }] }
    },
    {
      ...{ type: 'result', session_id: 's1', result: 'Done', total_cost_usd: 0.5 },
      usage: { input_tokens: 10, cache_creation_input_tokens: 5, cache_read_input_tokens: 70, output_tokens: 3 }
    }
  ].map(event => readEvent('claude', event, '/work'));
  assert.equal(claude[0].session, 's1');
  assert.deepEqual([claude[1].act, claude[1].what], ['writes', 'src/a.ts']);
  assert.deepEqual([claude[2].answer, claude[2].usage], ['Done', { input: 15, cached: 70, output: 3, dollars: 0.5 }]);
  const codex = [
    { type: 'thread.started', thread_id: 't1' },
    { type: 'item.completed', item: { type: 'file_change', changes: [{ path: '/work/src/b.ts' }] } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'Done' } },
    { type: 'turn.completed', usage: { input_tokens: 90, cached_input_tokens: 80, output_tokens: 4 } }
  ].map(event => readEvent('codex', event, '/work'));
  assert.equal(codex[0].session, 't1');
  assert.deepEqual([codex[1].act, codex[1].what], ['writes', 'src/b.ts']);
  assert.equal(codex[2].answer, 'Done');
  assert.deepEqual(codex[3].usage, { input: 10, cached: 80, output: 4 });
  assert.equal(causeOf('You have hit your usage limit'), 'quota');
  assert.equal(causeOf("Claude Code isn't signed in"), 'signed-out');
  assert.equal(causeOf('The type Foo has no member bar'), undefined);
});

test('an agent that is started here gets its task, and what it says comes back', {
  skip: process.platform === 'win32'
}, async t => {
  // A stand-in for Claude Code: a program that reads the task, writes a file and answers in its form.
  const dir = folder(t, {
    'claude': `#!${process.execPath}
let text = '';
process.stdin.on('data', part => (text += part)).on('end', () => {
  require('fs').writeFileSync('got.txt', text + '\\n' + process.argv.slice(2).join(' '));
  console.log(JSON.stringify({ type: 'system', session_id: 's9' }));
  if (text.includes('fail')) console.log(JSON.stringify({ type: 'result', is_error: true, result: 'You have hit your usage limit' }));
  else console.log(JSON.stringify({ type: 'result', result: 'QUESTION: Keep the bonus?', usage: { output_tokens: 2 } }));
});
`,
    'work/a.txt': ''
  });
  fs.chmodSync(path.join(dir, 'claude'), 0o755);
  const agent = { kind: 'claude', name: 'Claude Code', file: path.join(dir, 'claude') },
    work = path.join(dir, 'work'),
    answer = await takeTurn(agent, { folder: work, prompt: 'Write it', session: 's8' });
  assert.deepEqual([answer.text, answer.session, answer.failure], ['QUESTION: Keep the bonus?', 's9', undefined]);
  const got = read(work, 'got.txt');
  assert.match(got, /^Write it\n/);
  assert.match(got, /--resume s8/);
  assert.match(got, /blockWritesOutsideWorkingDirectories":true/);
  assert.doesNotMatch(got, /Bash/);
  const failed = await takeTurn(agent, { folder: work, prompt: 'fail', readOnly: true });
  assert.equal(failed.cause, 'quota');
  assert.doesNotMatch(read(work, 'got.txt'), /Write,Edit/);
});

test('questions, decisions and findings are found in what an agent writes', () => {
  const text =
    'All is written.\n\n**QUESTION: Keep the daily bonus?**\n- DECISION：The clock is right now.\nThe QUESTION: is no line.';
  assert.deepEqual(linesOf('QUESTION', text), ['Keep the daily bonus?']);
  assert.deepEqual(linesOf('DECISION', text), ['The clock is right now.']);
  assert.deepEqual(jsonIn('Here:\n```json\n{"findings":[]}\n```'), { findings: [] });
  assert.equal(jsonIn('Nothing.'), undefined);
});

/** A small game that was begun: two screens over a common layer, in a project with versions. */
async function begunGame(t, { steps = ['01'] } = {}) {
  const dir = folder(t),
    project = path.join(dir, 'game'),
    plan = {
      files: [
        file('Main', { kinds: ['entry'], uses: ['a/A', 'b/B'], things: 1, steps }),
        file('a/A', { kinds: ['view'], skins: ['A'], things: 1, lines: 800, steps }),
        file('b/B', { kinds: ['view'], skins: ['B'], things: 1, lines: 800 })
      ]
    },
    units = plan.files.map(({ source, kinds, classes }) => ({
      ...{ id: source, file: source, kind: kinds[0], class: classes[0], skins: [] },
      does: [{ id: '3 rule', what: 'does it', ran: true }]
    })),
    blank = { units, skins: [] },
    entry = { at: '', status: '', note: '', does: { '3 rule': { at: '', status: '', note: '' } } };
  put(project, {
    'wing.project.json': { id: 'game' },
    'design/ledger.json': { about: '', differences: {}, units: Object.fromEntries(units.map(({ id }) => [id, entry])) },
    'design.md': '# Game\n',
    'src/skins/A.ts': 'export const a = 1;\n',
    'src/skins/B.ts': 'export const b = 1;\n',
    'types/egret.d.ts': '',
    '.gitignore': 'types/\n'
  });
  // A compiler of its own kind: every line with WRONG in it is a type error.
  put(dir, {
    'ts/typescript.js': '',
    'ts/tsc.js': `const fs = require('fs'), path = require('path');
let bad = 0;
if (!fs.existsSync('types/egret.d.ts')) { console.log('no types'); process.exit(1); }
for (const name of fs.readdirSync('src', { recursive: true })) {
  const file = path.join('src', name);
  if (fs.statSync(file).isFile()) fs.readFileSync(file, 'utf8').split('\\n').forEach((line, n) => {
    if (line.includes('WRONG')) { bad++; console.log(file + '(' + (n + 1) + ',1): error TS1: ' + line); }
  });
}
process.exit(bad ? 2 : 0);`
  });
  const pieces = planWork(plan, { lines: 900 }).map(one => ({ ...one, status: 'waiting', turns: 0, looks: 0 }));
  writeParts(project, pieces);
  await beginVersions(project, 'Begin');
  const walks = steps.map(name => ({
    ...{
      id: `way-${name}`,
      kind: 'walk',
      names: [name],
      needs: ['common', 'a'],
      units: units.slice(0, 2).map(one => one.id)
    },
    ...{ steps: [`${name}.mjs`], places: [], skins: [], files: [], free: true, status: 'waiting', turns: 0 }
  }));
  const state = openState(path.join(dir, 'run'), {
    ...{
      title: 'Game',
      engine: '7.6.0',
      tool: '1.7.0',
      options: {},
      study: { place: 'study' },
      jobs: [...pieces, ...walks]
    },
    ...{ agents: [{ name: 'One' }], usage: { turns: 0 }, notes: [], questions: [], decisions: [], unreachable: [] },
    stages: []
  });
  t.after(() => state.close());
  return { dir, project, blank, state, pieces, typescript: path.join(dir, 'ts/typescript.js') };
}

/** What an agent does that does its work: the files of the piece, and its ledger. */
function writeAll(work, piece, text = 'export const done = 1;\n') {
  for (const place of piece.places) put(work, { [place]: text });
  const ledger = JSON.parse(read(work, 'design/work/ledger.json'));
  for (const [unit, entry] of Object.entries(ledger.units)) {
    Object.assign(entry, { at: unit, status: 'done' });
    for (const one of Object.values(entry.does)) Object.assign(one, { at: `${unit}:1`, status: 'done' });
  }
  put(work, { 'design/work/ledger.json': ledger });
}
const same = {
    screens: { same: 2, close: 0, different: 0, missing: 0, explained: 0, list: [] },
    sounds: { status: 'same', notes: [] }
  },
  rest = { states: [], failures: { old: [], new: [] }, errors: { old: [], new: [] }, ledger: { unfinished: [] } };
const kitOf = (game, run, more = {}) => ({
  ...{ project: game.project, work: path.join(game.dir, 'work'), blank: game.blank, typescript: game.typescript },
  ...{ agents: [{ kind: 'module', name: 'One', run }], workers: 2, language: 'English', judge: false },
  ...{ screensOf: () => [], rest: minutes => new Promise(done => setTimeout(done, Math.min(minutes * 60_000, 20))) },
  async play(job) {
    const out = path.join(game.dir, 'run/reviews', `${job.id}-${job.plays ?? 0}`);
    put(out, { 'review.txt': 'Result: same.\n\n# Open entries of the ledger\n- all of it' });
    return { ...same, ...rest, out };
  },
  ...more
});

test('a piece is held to its types, its tests, its ledger, the rules and its own files', async t => {
  const game = await begunGame(t),
    piece = game.pieces.find(one => one.id === 'a'),
    work = await openFolder(game.project, path.join(game.dir, 'work/a'), 'a'),
    check = () => checkPiece({ ...game, folder: work, piece, blank: game.blank });
  writePart(game.project, work, piece);
  assert.ok(fs.existsSync(path.join(work, 'types/egret.d.ts')), 'the types of the engine are there');
  // The file itself, and the one thing that it does.
  assert.equal((await check()).counts.ledger, 2);

  writeAll(
    work,
    piece,
    "const a = egret.getTimer(); // egret.Sprite is only spoken of\nconst b: any = 'as any';\nWRONG\n"
  );
  put(work, {
    'src/b/B.ts': 'export {};\n',
    'src/skins/B.ts': 'export const b = 2;\n',
    'design.md': 'Changed',
    'design/steps/more.mjs': '',
    'tests/a.test.ts':
      "import test from 'node:test';\nimport fs from 'node:fs';\ntest('writes', () => fs.writeFileSync('x', ''));\n"
  });
  const found = await check();
  assert.deepEqual(found.counts, { marks: 0, types: 1, tests: 1, habits: 2, ledger: 0 });
  assert.match(found.lines.join('\n'), /src\/a\/A\.ts:1 uses or imitates Egret 5/);
  assert.match(found.lines.join('\n'), /src\/a\/A\.ts:2 takes `any`/);
  assert.match(found.lines.join('\n'), /Tests that fail:\n- writes: .*access/i);
  assert.match(found.lines.join('\n'), /They were put back:[^]*src\/b\/B\.ts/);
  // What belongs to someone else is as it was, and what belongs to nobody stays.
  assert.equal(read(work, 'src/skins/B.ts'), 'export const b = 1;\n');
  assert.equal(read(work, 'design.md'), '# Game\n');
  assert.ok(!fs.existsSync(path.join(work, 'src/b/B.ts')));
  assert.ok(fs.existsSync(path.join(work, 'design/steps/more.mjs')));

  writeAll(work, piece);
  fs.rmSync(path.join(work, 'tests'), { recursive: true });
  assert.equal((await check()).open, 0);
  // Steps may get another start, and lose none of their pictures.
  put(game.project, { 'design/steps/01.mjs': "await player.shot('home');\nawait player.shot('shop');\n" });
  await keep(game.project, 'Steps');
  await keep(work, 'Mine');
  await takeOver(game.project, work);
  put(work, { 'design/steps/01.mjs': "export const query = 'seed=7';\nawait player.shot('home');\n" });
  assert.match((await check()).lines.join('\n'), /lost a picture[^]*design\/steps\/01\.mjs/);
  assert.match(read(work, 'design/steps/01.mjs'), /shop/);
  put(work, { 'design/steps/01.mjs': `export const query = 'seed=7';\n${read(work, 'design/steps/01.mjs')}` });
  assert.deepEqual((await check()).lines, []);
  assert.deepEqual(
    notOwn(['src/a/A.ts', 'src/core/New.ts', 'src/parts/index.ts', 'src/parts/b.ts'], piece, game.pieces),
    [...['src/parts/index.ts', 'src/parts/b.ts']]
  );
});

test('two versions of one line are told and settled, and what others wrote is no change of this piece', async t => {
  const game = await begunGame(t),
    piece = game.pieces.find(one => one.id === 'a'),
    work = await openFolder(game.project, path.join(game.dir, 'work/a'), 'a');
  writePart(game.project, work, piece);
  writeAll(work, piece);
  put(work, { 'src/core/Shared.ts': 'export const mine = 1;\n' });
  await keep(work, 'Mine');
  put(game.project, { 'src/core/Shared.ts': 'export const yours = 1;\n', 'src/b/B.ts': 'export {};\n' });
  await keep(game.project, 'Yours');
  assert.deepEqual((await takeOver(game.project, work)).conflicts, ['src/core/Shared.ts']);
  const found = await checkPiece({ ...game, folder: work, piece });
  assert.deepEqual([found.counts.marks, found.changed.includes('src/b/B.ts')], [1, false]);
  assert.ok(fs.existsSync(path.join(work, 'src/b/B.ts')), 'the work of others stays');
  put(work, { 'src/core/Shared.ts': 'export const mine = 1;\nexport const yours = 1;\n' });
  assert.equal((await checkPiece({ ...game, folder: work, piece })).open, 0);
  assert.equal(await keep(work, 'Both'), true);
});

test('pieces become one game, its ways are played, and what differs is mended', async t => {
  const game = await begunGame(t),
    { state } = game,
    { run } = state,
    told = [];
  let plays = 0;
  await workThrough(
    state,
    kitOf(
      game,
      ({ prompt, folder: work }) => {
        const id = path.basename(work),
          piece = run.jobs.find(one => one.id === id);
        told.push([id, prompt]);
        if (id === 'way-01') {
          put(work, { 'src/a/A.ts': 'export const done = 2;\n' });
          return { text: 'DECISION: The river is wider.', session: 's' };
        }
        // The first turn on `b` leaves a type error behind.
        writeAll(work, piece, id === 'b' && piece.turns === 0 ? 'WRONG\n' : undefined);
        return { text: 'QUESTION: Is this right?', session: `of ${id}`, usage: { output: 5 } };
      },
      {
        async play(job, steps) {
          const out = path.join(game.dir, 'run/reviews', `${job.id}-${job.plays ?? 0}`);
          put(out, {
            'review.txt': 'Result.\n\n# home: different\n- moved\n\n# Open entries of the ledger\n- all',
            'old-home.png': 'o',
            'new-home.png': 'n'
          });
          assert.deepEqual(steps, ['01.mjs']);
          if (plays++) return { ...same, ...rest, out };
          const list = [{ name: 'home', file: 'home', status: 'different' }];
          return { ...same, ...rest, out, screens: { ...same.screens, different: 1, list } };
        }
      }
    )
  );
  assert.deepEqual(run.jobs.map(one => [one.id, one.status, one.turns]).toSorted(), [
    ...[
      ['a', 'done', 1],
      ['b', 'done', 2],
      ['common', 'done', 1],
      ['way-01', 'done', 1]
    ]
  ]);
  assert.equal(told[0][0], 'common', 'nothing begins before the common layer is there');
  const again = told.filter(([id]) => id === 'b')[1][1];
  assert.match(again, /src[/\\]b[/\\]B\.ts\(1,1\): error TS1/);
  const mend = told.find(([id]) => id === 'way-01')[1];
  assert.match(mend, /# home: different\n- moved/);
  assert.doesNotMatch(mend, /- all/, 'the ledger is not told again');
  assert.match(mend, /design\/work\/review\/old-home\.png/);
  assert.equal(plays, 2);

  // All of it is in the project, in versions, and nothing of the desk is.
  assert.equal(read(game.project, 'src/a/A.ts'), 'export const done = 2;\n');
  assert.equal(read(game.project, 'src/b/B.ts'), 'export const done = 1;\n');
  const ledger = JSON.parse(read(game.project, 'design/ledger.json'));
  assert.ok(Object.values(ledger.units).every(one => one.status === 'done'));
  const git = (...args) => execFileSync('git', args, { cwd: game.project, encoding: 'utf8' });
  assert.equal(git('status', '--porcelain'), '');
  assert.doesNotMatch(git('ls-files'), /design\/work|types\//);
  assert.deepEqual([run.questions.length, run.decisions.map(one => one.text)], [1, ['The river is wider.']]);
  assert.equal(run.usage.output, 20);

  const report = await handOver(state, { project: game.project, blank: game.blank, language: 'en' });
  assert.match(fs.readFileSync(report, 'utf8'), /\| Parts of the game that are written \| 3 \/ 3 \|/);
  assert.match(read(game.project, 'docs/map.md'), /\| `src\/a\/A\.ts` \| `src\/a\/A\.ts` \| a \| `01` \|/);
  assert.match(read(game.project, 'AGENTS.md'), /guard --project \./);
  assert.match(read(game.project, 'design.md'), /The river is wider\./);
  // Written once more it replaces its own words, and leaves those of others.
  fs.appendFileSync(path.join(game.project, 'AGENTS.md'), '\nMine.\n');
  await handOver(state, { project: game.project, blank: game.blank, language: 'en' });
  const guide = read(game.project, 'AGENTS.md');
  assert.deepEqual([guide.split('Going on with this game').length, /\nMine\.\n/.test(guide)], [2, true]);
});

test('a slow computer gets more time, and what agreed is played again only after a change', async t => {
  const game = await begunGame(t),
    { run } = game.state,
    played = [],
    screen = (steps, name, status) => ({ steps, name: `${steps}: ${name}`, file: `${steps}-${name}`, status });
  run.jobs.push({
    ...{ id: 'window', kind: 'walk', names: ['window'], needs: ['way-01'], steps: ['01.mjs', '02.mjs', '03.mjs'] },
    ...{ units: [], places: [], files: [], skins: [], free: true, view: '720x1560', status: 'waiting', turns: 0 }
  });
  await workThrough(
    game.state,
    kitOf(
      game,
      ({ folder: work }) => {
        const piece = run.jobs.find(one => one.id === path.basename(work));
        if (piece.kind === 'walk') put(work, { 'src/a/A.ts': 'export const done = 3;\n' });
        else writeAll(work, piece);
        return { text: '', session: 's' };
      },
      {
        async play(job, steps) {
          const out = path.join(game.dir, 'run/reviews', `${job.id}-${job.plays ?? 0}-${played.length}`),
            found = more => ({ ...same, ...rest, out, ...more });
          put(out, { 'review.txt': 'Result.' });
          if (job.id !== 'window') return found();
          played.push([run.patience ?? 1, ...steps.map(one => one.slice(0, 2))].join(' '));
          if (played.length === 1)
            return found({
              failures: { old: [], new: ['02: Error: The time ran out. Pass --seconds for more.'] },
              screens: {
                ...same.screens,
                missing: 1,
                list: [screen('01', 'home', 'same'), screen('02', 'shop', 'missing')]
              }
            });
          if (played.length === 2)
            return found({ screens: { ...same.screens, different: 1, list: [screen('02', 'shop', 'different')] } });
          return found({
            screens: { ...same.screens, list: [screen('01', 'home', 'same'), screen('02', 'shop', 'same')] }
          });
        }
      }
    )
  );
  assert.deepEqual(played, ['1 01 02 03', '3 02', '3 02', '3 01 03']);
  assert.deepEqual(
    run.jobs.filter(one => one.id === 'window').map(one => [one.status, one.turns]),
    [['done', 1]]
  );
  // The clock had cut that screen off. Nobody is told that it is missing.
  assert.equal(run.screens['01: home']?.elsewhere, undefined);
  assert.equal(run.screens['02: shop']?.elsewhere, undefined);
});

test('the clock is told apart from the game', () => {
  const late = 'Error: The time ran out. Pass --seconds for more. | at x';
  assert.deepEqual(lateWays(['01.mjs'], { old: [], new: [late] }), ['01.mjs']);
  assert.deepEqual(lateWays(['01.mjs', '02.mjs'], { old: [], new: ['01: Error: No "Buy"'], again: [`02: ${late}`] }), [
    '02.mjs'
  ]);
  assert.deepEqual(lateWays(['01.mjs'], { old: [], new: ['Error: No "Buy"'] }), []);
});

test('a piece that nobody brings further is set aside with the reason, and the rest goes on', async t => {
  const game = await begunGame(t),
    { run } = game.state,
    sessions = [];
  await workThrough(
    game.state,
    kitOf(game, ({ folder: work, session, prompt }) => {
      const id = path.basename(work),
        piece = run.jobs.find(one => one.id === id);
      if (id !== 'a') return (writeAll(work, piece), { text: '', session: 's' });
      sessions.push([session, /To be written|Read these first/.test(prompt)]);
      writeAll(work, piece, 'WRONG\n');
      return { text: '', session: 'same' };
    })
  );
  const of = id => run.jobs.find(one => one.id === id);
  assert.deepEqual(
    ['common', 'b', 'a', 'way-01'].map(id => of(id).status),
    ['done', 'done', 'aside', 'aside']
  );
  assert.match(of('a').why, /Type errors:[^]*WRONG/);
  assert.match(of('way-01').why, /It needs a/);
  // Without progress a session is given up, and a new one gets the whole task.
  assert.ok(sessions.some(([session, whole], n) => n > 0 && session === undefined && whole));
  assert.ok(sessions.length <= 6);
  // What does not hold is not in the game.
  assert.ok(!fs.existsSync(path.join(game.project, 'src/a/A.ts')));
});

test('an agent that cannot work is waited for, and another one takes over', async t => {
  const game = await begunGame(t, { steps: [] }),
    { run } = game.state,
    turns = [];
  run.agents.push({ name: 'Two' });
  const work =
    name =>
    ({ folder: place }) => {
      turns.push(name);
      if (name === 'One') throw new Error('You have hit your usage limit');
      if (turns.length === 2) throw new Error('ECONNRESET');
      writeAll(
        place,
        run.jobs.find(one => one.id === path.basename(place))
      );
      return { text: '' };
    };
  const kit = kitOf(game, work('One'), { workers: 1 });
  kit.agents.push({ kind: 'module', name: 'Two', run: work('Two') });
  await workThrough(game.state, kit);
  assert.ok(run.jobs.every(one => one.status === 'done' && one.turns === 1));
  assert.deepEqual(turns.slice(0, 3), ['One', 'Two', 'Two']);
  assert.equal(run.waiting, undefined);
});

test('what a comparison found is told apart from what an agent need not mend', () => {
  const report = {
    ...rest,
    screens: {
      list: [
        { name: 'a', status: 'different' },
        { name: 'b', status: 'close' },
        { name: 'c', status: 'explained' }
      ]
    },
    sounds: { status: 'different', notes: [{ sound: 'click', kind: 'never' }] },
    errors: { old: [], new: ['warning: No available adapters.', 'exception: Error: x'] },
    ledger: { unfinished: [{ unit: 'src/A.ts', thing: '3 rule' }] }
  };
  assert.deepEqual(troublesOf(report), ['error: exception: Error: x', 'different: a', 'sound: click never']);
  assert.equal(troublesOf(report, { whole: true }).at(-1), 'ledger: src/A.ts > 3 rule');
});

test('a run keeps its state, and only one process works on it', t => {
  const dir = folder(t),
    state = openState(path.join(dir, 'run'), { jobs: [] });
  state.change(run => run.jobs.push({ id: 'a' }));
  state.note('stage', { stage: 'tools' });
  state.close();
  fs.appendFileSync(path.join(dir, 'run/events.jsonl'), '{"n":2,"co');
  const again = openState(path.join(dir, 'run'), { jobs: ['never'] });
  assert.deepEqual([again.run.jobs, again.recent().map(one => one.code)], [[{ id: 'a' }], ['stage']]);
  again.close();
  // The parent of this process is alive and not this one.
  put(dir, { 'run/running.json': { pid: process.ppid } });
  assert.throws(() => openState(path.join(dir, 'run')), { code: 'AUTO_RUNNING' });
  put(dir, { 'run/running.json': { pid: 2 ** 22 + 1 } });
  openState(path.join(dir, 'run')).close();
});

test('a migration begins in new folders alone, and never in those of the old project', async t => {
  const root = folder(t, {
      'old/egretProperties.json': '{}',
      'mine/steps/notes.txt': 'my own notes',
      'mine/study/plan.txt': 'my own plan'
    }),
    at = (...names) => path.join(root, ...names),
    refused = async (options, code) =>
      assert.rejects(autoMigrate({ source: at('old'), ...options }), error => error.code === code);
  await refused({ out: at('mine') }, 'AUTO_OUTPUT');
  await refused({ out: at('new'), run: at('mine') }, 'AUTO_OUTPUT');
  await refused({ out: at('new'), run: at('new', 'run') }, 'AUTO_OUTPUT');
  await refused({ out: at('old', 'new') }, 'AUTO_OUTPUT');
  await refused({ out: at('new'), run: at('old', 'run') }, 'AUTO_OUTPUT');
  await refused({ source: at('mine'), out: at('new') }, 'AUTO_ARGUMENTS');
  assert.equal(fs.readFileSync(at('mine/steps/notes.txt'), 'utf8'), 'my own notes');
  assert.deepEqual(fs.readdirSync(root).sort(), ['mine', 'old']);
  assert.deepEqual(fs.readdirSync(at('old')), ['egretProperties.json']);
});

test('every event has words in both languages', () => {
  const source = fs.readFileSync(new URL('../../tools/egret-migrate/auto/jobs.mjs', import.meta.url), 'utf8'),
    codes = [...source.matchAll(/state\.note\('([\w-]+)'/g)].map(([, code]) => code);
  assert.ok(codes.length > 10);
  for (const code of codes) assert.notEqual(wordsOf({ code, text: 'x', cause: 'quota' }, true), code);
  assert.equal(
    wordsOf({ code: 'checked', open: 3, types: 2, ledger: 1, turn: 1 }),
    'turn 1: 2 type errors, 1 open entry left'
  );
  assert.equal(
    wordsOf({ code: 'checked', open: 3, types: 2, ledger: 1, turn: 1 }, true),
    '第 1 轮：还有 2 个类型错误，1 件事没有着落'
  );
});

test('the page opens with its key alone, and shows only what belongs to it', async t => {
  const dir = folder(t, {
      'run/reviews/a-1/index.html': '<p>',
      'run/report.md': 'R',
      'run/secret.json': '{}',
      'run/wing/wing.log': ''
    }),
    state = openState(path.join(dir, 'run'), { jobs: [] }),
    acts = [],
    server = await serveRun(state, { act: (what, body) => void acts.push([what, body]) }),
    { port, search } = new URL(server.url);
  t.after(() => {
    server.close();
    state.close();
  });
  const ask = (address, { method = 'GET', headers = {}, body } = {}) =>
    new Promise((resolve, reject) => {
      const request = http.request({ host: '127.0.0.1', port, path: address, method, headers }, response => {
        let text = '';
        response
          .on('data', part => (text += part))
          .on('end', () => resolve({ status: response.statusCode, text, cookie: response.headers['set-cookie']?.[0] }));
      });
      request.on('error', reject);
      request.end(body);
    });
  assert.equal((await ask('/')).status, 403);
  assert.equal((await ask('/?key=wrong')).status, 403);
  const page = await ask(`/${search}`);
  assert.deepEqual([page.status, /HttpOnly; SameSite=Strict/.test(page.cookie)], [200, true]);
  const cookie = page.cookie.split(';')[0];
  for (const place of ['/words.mjs', '/app.mjs', '/style.css', '/'])
    assert.equal((await ask(place, { headers: { cookie } })).status, 200);
  assert.equal((await ask('/words.mjs', { headers: { cookie, host: `evil.example:${port}` } })).status, 403);
  assert.equal((await ask('/files/reviews/a-1/index.html', { headers: { cookie } })).text, '<p>');
  assert.equal((await ask('/files/report.md', { headers: { cookie } })).text, 'R');
  for (const place of ['secret.json', 'run.json', 'reviews/../secret.json', '..%2F..%2Fetc/passwd', 'wing/wing.log'])
    assert.equal((await ask(`/files/${place}`, { headers: { cookie } })).status, 404, place);
  const body = JSON.stringify({ act: 'note', text: 'Hello' });
  assert.equal((await ask('/do', { method: 'POST', body })).status, 403);
  assert.equal(
    (await ask('/do', { method: 'POST', body, headers: { cookie, origin: 'http://evil.example' } })).status,
    403
  );
  assert.equal((await ask('/do', { method: 'POST', body, headers: { cookie } })).status, 200);
  assert.deepEqual(acts, [['note', { text: 'Hello' }]]);
});

test('a ZIP is unpacked, and nothing in it leads outside', t => {
  const dir = folder(t),
    entry = (name, text) => {
      const packed = zlib.deflateRawSync(text),
        local = Buffer.alloc(30),
        central = Buffer.alloc(46);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(Buffer.byteLength(name), 26);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(8, 10);
      central.writeUInt32LE(packed.length, 20);
      central.writeUInt16LE(Buffer.byteLength(name), 28);
      return { name, local: Buffer.concat([local, Buffer.from(name), packed]), central };
    },
    zip = entries => {
      let at = 0;
      const lists = [];
      for (const { name, local, central } of entries) {
        central.writeUInt32LE(at, 42);
        lists.push(central, Buffer.from(name));
        at += local.length;
      }
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0);
      end.writeUInt16LE(entries.length, 10);
      end.writeUInt32LE(at, 16);
      return Buffer.concat([...entries.map(one => one.local), ...lists, end]);
    };
  unzipInto(zip([entry('src/画.txt', 'Hello'), entry('index.html', '')]), path.join(dir, 'out'));
  assert.deepEqual([read(dir, 'out/src/画.txt'), read(dir, 'out/index.html')], ['Hello', '']);
  assert.throws(() => unzipInto(zip([entry('../up.txt', 'x')]), path.join(dir, 'out')), { code: 'AUTO_EXPORT' });
  assert.throws(() => unzipInto(Buffer.from('nothing of the kind, only words'), dir), { code: 'AUTO_EXPORT' });
});

test('steps that nobody read play through the player, and reach nothing else', async t => {
  const dir = folder(t, {
      'secret.txt': 'secret',
      'steps/way.mjs': `import { near } from './other.mjs';
export const query = 'seed=7';
export default async player => {
  await player.until(near);
  const { place, away } = await player.find('Shop');
  await player.tap(...away(2, 1));
  await player.state('coins', () => 60);
  await player.part('shop', async () => { await player.tapOn('gone'); });
  await player.page.keyboard.press('Enter');
  return player.page.context ? 'reached' : undefined;
};`,
      'steps/other.mjs': "export const near = { text: 'Go', near: 'Shop' };",
      'steps/reads.mjs':
        "import fs from 'node:fs';\nfs.readFileSync(new URL('../secret.txt', import.meta.url));\nexport default () => {};",
      'steps/starts.mjs':
        "import { execSync } from 'node:child_process';\nexport default async () => { execSync('id'); };",
      'steps/fails.mjs': "export default async player => {\n  await player.tapOn('gone');\n};"
    }),
    calls = [],
    note =
      name =>
      async (...args) =>
        void calls.push([name, ...args]),
    player = {
      ...{ name: 'old', until: note('until'), tap: note('tap') },
      async tapOn() {
        throw new Error('Nothing on the stage shows "gone".');
      },
      find: async () => ({ place: [10, 20], away: (x, y) => [10 + 2 * x, 20 + 3 * y] }),
      state: note('state'),
      async part(label, run) {
        await run().catch(error => calls.push(['part', label, error.message]));
      },
      page: { keyboard: { press: note('key') } }
    };
  assert.deepEqual(await exportsOf(path.join(dir, 'steps/way.mjs')), {
    ...{ plays: true, query: 'seed=7', storage: undefined }
  });
  await playConfined(path.join(dir, 'steps/way.mjs'), player);
  assert.deepEqual(calls[0], ['until', { text: 'Go', near: 'Shop' }]);
  assert.deepEqual(calls[1], ['tap', 14, 23]);
  // A function for the page goes over as its text.
  assert.deepEqual([calls[2][1], eval(calls[2][2])], ['coins', 60]);
  assert.deepEqual(calls.slice(3), [
    ['part', 'shop', 'Nothing on the stage shows "gone".'],
    ['key', 'Enter']
  ]);
  await assert.rejects(exportsOf(path.join(dir, 'steps/reads.mjs')), /access|permission/i);
  await assert.rejects(playConfined(path.join(dir, 'steps/starts.mjs'), player), /access|permission/i);
  const failed = await playConfined(path.join(dir, 'steps/fails.mjs'), player).catch(error => error);
  assert.match(failed.stack, /gone[^]*fails\.mjs:2/);
});

test('the exploration names things as a player sees them, and writes its ways as steps', () => {
  const label = (n, text, at) => ({ n, class: 'eui.Label', text, at, ink: at }),
    row = (n, name, price, y) => ({
      ...{ n, class: 'ShopItem', at: [0, y, 700, 100] },
      children: [
        label(n + 1, name, [20, y + 20, 200, 30]),
        {
          ...{ n: n + 2, class: 'eui.Button', at: [500, y + 20, 150, 60] },
          children: [label(n + 3, 'Buy', [540, y + 30, 60, 30]), label(n + 4, String(price), [600, y + 30, 40, 30])]
        }
      ]
    }),
    told = {
      stage: [720, 1280],
      view: [0, 0, 720, 1280],
      tree: {
        ...{ n: 0, class: 'egret.Stage', at: [0, 0, 720, 1280] },
        children: [
          row(10, 'Lamp oil', 40, 100),
          row(20, 'Silk', 80, 300),
          { n: 30, class: 'eui.Image', at: [640, 20, 60, 60], picture: 'close_png' }
        ]
      }
    };
  // A price is no name, and every row has a button that says the same.
  assert.deepEqual(nameOnStage(told, 22), { text: 'Buy', near: 'Silk' });
  assert.deepEqual(nameOnStage(told, 30), { picture: 'close_png' });
  assert.equal(nameOnStage(told, 99), null);

  const tap = what => ({ kind: 'tap', what }),
    [steps] = stepsOf(
      [
        {
          ...{
            fresh: 2,
            finds: ['home', 'shop'],
            shots: [
              { at: 0, name: 'home' },
              { at: 2, name: 'shop' }
            ]
          },
          path: [
            tap('Shop'),
            { kind: 'watch', frames: 30 },
            { kind: 'watch', frames: 10 },
            tap({ text: 'Buy', near: 'Silk' })
          ]
        },
        { fresh: 0, finds: [], shots: [], path: [tap('Shop')] }
      ],
      [{ order: 0, words: ['Day 3', 'Lantern Quay'] }]
    );
  assert.deepEqual([steps.name, steps.screens], ['01-shop', ['home', 'shop']]);
  assert.deepEqual(steps.text.match(/player\.\w+\(.*\)/g), [
    'player.until("Lantern Quay", { within: 1800 })',
    'player.step(40)',
    'player.shot("home")',
    'player.tapOn("Shop")',
    'player.step(30)',
    'player.shot("shop")',
    'player.step(10)',
    'player.tapOn({"text":"Buy","near":"Silk"})',
    "player.shot('end')"
  ]);
  assert.deepEqual(tapsIn(steps.text), ['Shop', 'Buy']);
  assert.equal(framesIn(steps.text), 240 + 1800 * 0 + 40 + 30 + 10 + 3 * 44 + 3 * 24);
});

test('the owner takes a difference as it is, or has something changed, while the run goes on', async t => {
  const game = await begunGame(t),
    { state } = game,
    { run } = state,
    told = [],
    key = '01: home';
  run.screens = { [key]: { way: '01', name: key, old: 'study/pictures/home.png', status: 'old' } };
  const act = (what, body) => doAct(state, what, body, { wake() {}, stop() {} }),
    differs = { screens: { ...same.screens, same: 0, different: 1 } };
  await workThrough(
    state,
    kitOf(
      game,
      ({ folder: work, prompt }) => {
        const id = path.basename(work);
        told.push([id, prompt]);
        if (id === 'way-01') act('accept', { screen: key, text: 'The moon is larger now.' });
        else if (id === 'wish-1') put(work, { 'src/a/A.ts': 'export const done = 3;\n' });
        else
          writeAll(
            work,
            run.jobs.find(one => one.id === id)
          );
        return { text: '' };
      },
      {
        async play(job) {
          const out = path.join(game.dir, 'run/reviews', `${job.id}-${job.plays ?? 0}`);
          put(out, { 'review.txt': 'Result.\n' });
          // Both games never look the same here.
          const list = [
            { name: 'home', steps: '01', file: 'home', status: 'different', share: 0.2, mark: 'diff-home.png' }
          ];
          if (job.id === 'way-01' && job.plays === 1) act('change', { screen: key, text: 'Make the boat blue.' });
          return { ...structuredClone({ ...same, ...rest, ...differs }), screens: { ...differs.screens, list }, out };
        }
      }
    )
  );
  const of = id => run.jobs.find(one => one.id === id);
  assert.deepEqual([of('way-01').status, of('way-01').turns], ['done', 1]);
  // What the owner asked for goes to an agent in the owner's words, and is not held against the original.
  assert.deepEqual([of('wish-1').status, of('wish-1').turns], ['done', 1]);
  assert.match(
    told.find(([id]) => id === 'wish-1')[1],
    /Its owner looked at the new game and says: “Make the boat blue\.”/
  );
  assert.equal(read(game.project, 'src/a/A.ts'), 'export const done = 3;\n');
  const screen = run.screens[key];
  assert.deepEqual([screen.status, screen.mark], ['explained', 'reviews/wish-1-1/diff-home.png']);
  await handOver(state, { project: game.project, blank: game.blank, language: 'en' });
  const { differences } = JSON.parse(read(game.project, 'design/ledger.json'));
  assert.deepEqual(differences, { [key]: 'Make the boat blue.' });

  // Something that was set aside begins anew, with what was said.
  Object.assign(of('b'), { status: 'aside', why: 'x', session: 's', idle: 5 });
  act('again', { job: 'b', text: 'Leave the ranking out.' });
  assert.deepEqual([of('b').status, of('b').session, run.notes.at(-1).job], ['waiting', undefined, 'b']);
  run.questions.push({ job: 'a', text: 'Keep it?' });
  act('answer', { question: 0, text: 'Yes' });
  assert.deepEqual([run.questions[0].answer, run.notes.at(-1).text], ['Yes', 'Keep it? — Yes']);
  act('pause', {});
  assert.equal(run.paused, true);
  for (const [what, body] of [
    ['accept', { screen: 'none' }],
    ['change', { screen: key, text: ' ' }],
    ['constructor', {}]
  ])
    assert.throws(() => act(what, body), what);
});

test('whoever watches sees one way at a time, and how much of all of them is played', async t => {
  const place = path.join(folder(t), 'live'),
    live = createLive(place),
    devtools = { send: async () => ({ data: Buffer.from('picture').toString('base64') }) },
    moved = (way, name, done) => way.moved(name, done, devtools, { width: 100, height: 200 }, 1),
    told = async () => {
      await new Promise(go => setTimeout(go, 200));
      return JSON.parse(fs.readFileSync(path.join(place, 'now.json'), 'utf8'));
    },
    first = live.way(0, 2, 100),
    second = live.way(1, 2, 100);
  await moved(first, 'old', 50);
  await moved(second, 'old', 90);
  first.did('old', { text: 'Buy' });
  second.did('old', { text: 'Sail' });
  assert.deepEqual(((one = {}) => [one.did, one.part, one.size])(await told()), ['Buy', 0.25, [100, 200]]);
  await moved(first, 'new', 100);
  // The original plays a third time, to tell chance from change. Nobody has to see that.
  first.over('old');
  first.over('new');
  await moved(first, 'again', 10);
  second.did('old', { text: 'Sail' });
  assert.equal((await told()).did, 'Buy');
  await new Promise(go => setTimeout(go, 500));
  await moved(second, 'old', 95);
  await moved(second, 'new', 95);
  second.did('old', { text: 'Sail' });
  const last = await told();
  assert.equal(last.did, 'Sail');
  assert.ok(last.part > 0.9, `${last.part}`);
});
