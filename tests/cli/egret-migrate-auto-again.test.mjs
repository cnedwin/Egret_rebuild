// SPDX-License-Identifier: Apache-2.0
// What gets in the way of a migration, and is no fault of the game: a file with an unlucky name, a line that breaks, a
// power cut, a folder that somebody moved, a Git of another time. It goes on all the same, or it says what is in the
// way and what to do. The commands that play the games are stand-ins, and so are Egret Wing, the browser, the agents
// and npm. Git is the real one wherever it does not have to be an old one.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { doAct } from '../../tools/egret-migrate/auto/acts.mjs';
import { findAgents } from '../../tools/egret-migrate/auto/agents.mjs';
import { checkTypes } from '../../tools/egret-migrate/auto/gates.mjs';
import {
  beginVersions,
  changedFiles,
  dropLocks,
  giveBack,
  keep,
  openFolder,
  standStill,
  takeOver
} from '../../tools/egret-migrate/auto/git.mjs';
import { writeParts } from '../../tools/egret-migrate/auto/jobs.mjs';
import { planWork } from '../../tools/egret-migrate/auto/plan.mjs';
import { autoMigrate } from '../../tools/egret-migrate/auto/run.mjs';
import { gatherTools } from '../../tools/egret-migrate/auto/tools.mjs';
import { wordsOf } from '../../tools/egret-migrate/auto/words.mjs';
import { TARGET_ENGINE_VERSION } from '../../tools/egret-migrate/compat/versions.mjs';
import { move, rm } from '../../tools/egret-migrate/files.mjs';
import { beginRewrite } from '../../tools/egret-migrate/rewrite/project.mjs';
import { studyProject } from '../../tools/egret-migrate/rewrite/study.mjs';

// What somebody has set for Git on this computer counts for nothing here.
Object.assign(process.env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });

const compiler = process.env.EGRET_MIGRATE_TYPESCRIPT,
  needsCompiler = { skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' },
  /** A program that stands in for another one needs a file that can be run by its name alone. */
  posix = { skip: process.platform === 'win32' },
  here = name => fileURLToPath(new URL(`../../${name}`, import.meta.url)),
  pause = milliseconds => new Promise(done => setTimeout(done, milliseconds)),
  read = (...names) => fs.readFileSync(path.join(...names), 'utf8'),
  git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim(),
  STEPS = 'export default async game => game.step(1);\n';

function put(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
}
function folder(t, files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-auto-again-')));
  t.after(() => rm(dir));
  put(dir, files);
  return dir;
}
/** Sets variables of the environment for one test. */
function within(t, values) {
  for (const [name, value] of Object.entries(values)) {
    const before = process.env[name];
    t.after(() => (before === undefined ? delete process.env[name] : (process.env[name] = before)));
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}
/** Writes a program that can be called by its name. Its words are in `args`, and it answers with `say`. */
function program(file, code) {
  put(path.dirname(file), {
    [path.basename(file)]:
      `#!${process.execPath}\nconst args = process.argv.slice(2), say = one => console.log(one);\n${code}`
  });
  fs.chmodSync(file, 0o755);
}

const file = (name, { kinds = ['view'], things = 4, uses = [], steps = [] } = {}) => ({
    ...{ source: `src/${name}.ts`, original: `design/original/src/${name}.ts`, place: `src/${name}.ts` },
    ...{ kinds, classes: [path.basename(name)], units: [`src/${name}.ts`], lines: 800, things, extends: [] },
    ...{ uses: uses.map(one => `src/${one}.ts`), skins: kinds[0] === 'view' ? [`src/skins/${name}.ts`] : [], steps }
  }),
  /** Nobody has found the way into the shop yet. */
  WORLD = {
    plan: { files: [file('Main', { kinds: ['entry'], things: 1, uses: ['Shop'], steps: ['01'] }), file('Shop')] },
    ways: ['01'],
    reaches: { 'src/Main.ts': ['01'], 'src/Shop.ts': ['x-shop'] }
  };

/** A folder with an old game, the tools that move it, and an agent that does its work. */
async function begin(t) {
  const dir = folder(t, {
      ...{ 'old/egretProperties.json': '{}', 'old/src/Main.ts': '', 'engine.mjs': '', 'esbuild.js': '' },
      ...{ 'ts/package.json': { name: 'typescript', version: '5.9.3' }, 'ts/typescript.js': '', 'ts/tsc.js': '' },
      'world.json': WORLD
    }),
    at = (...names) => path.join(dir, ...names),
    linesOf = name => (fs.existsSync(at(name)) ? read(dir, name).trim().split('\n').map(JSON.parse) : []);
  for (const name of ['command', 'wing', 'zip', 'agent', 'playwright'])
    fs.copyFileSync(new URL(`../fixtures/migrate-auto/${name}.mjs`, import.meta.url), at(`${name}.mjs`));
  const { agent } = await import(pathToFileURL(at('agent.mjs')).href),
    held = { asked: [], events: [] };
  let number = 0;
  agent.run = ({ folder: desk }) => {
    const id = path.basename(desk),
      job = held.run.jobs.find(one => one.id === id);
    held.asked.push(id);
    if (id === 'scout') put(desk, { 'steps/x-shop.mjs': STEPS });
    else if (job.kind === 'walk') put(desk, { 'src/Main.ts': `export const done = ${++number};\n` });
    else {
      const ledger = JSON.parse(read(desk, 'design/work/ledger.json'));
      for (const [unit, entry] of Object.entries(ledger.units))
        for (const one of [entry, ...Object.values(entry.does)]) Object.assign(one, { at: unit, status: 'done' });
      put(desk, { 'design/work/ledger.json': ledger });
      for (const place of job.places) put(desk, { [place]: 'export const done = 0;\n' });
    }
    return { text: '' };
  };
  const options = {
      ...{ source: at('old'), language: 'en', agent: [at('agent.mjs')] },
      ...{ typescript: at('ts/typescript.js'), engine: at('engine.mjs'), esbuild: at('esbuild.js') },
      ...{ playwright: at('playwright.mjs'), wing: at('wing.mjs') }
    },
    run = (more, given) =>
      autoMigrate(
        { ...options, out: at('game'), judge: false, scout: false, ...more },
        {
          command: at('command.mjs'),
          begun(state) {
            held.run = state.run;
            state.listen(({ event }) => event && held.events.push(event));
          },
          ...given
        }
      );
  return { dir, at, run, held, agent, options, linesOf };
}

test('whatever the old files are called, the list of all parts is good code', async t => {
  const names = ['Index', 'Register', 'RegisterParts', 'Package', 'New', 'Continue', 'Await', 'Tell', 'Part'],
    // `Level.ts` of the second folder gets a number, and there is one that has it already.
    screens = [...names, 'sea/Level', 'land/Level', 'Level2'],
    files = [file('Main', { kinds: ['entry'], uses: screens }), ...screens.map(one => file(one))],
    pieces = planWork({ files }, { lines: 900 }),
    compilerOptions = {
      ...{ strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', types: [] },
      ...{ allowImportingTsExtensions: true, noEmit: true }
    },
    dir = folder(t, { 'design/plan.json': '', 'tsconfig.json': { compilerOptions, include: ['src'] } });
  assert.equal(pieces.filter(one => one.kind === 'feature').length, screens.length);
  writeParts(dir, pieces);
  assert.deepEqual(await checkTypes(dir, { typescript: here('node_modules/typescript/lib/tsc.js') }), []);
});

test('what nobody compared, and what another agent found at its last look, is told at the end', async t => {
  const { at, run, held, agent } = await begin(t),
    work = agent.run;
  put(at(), { 'world.json': { ...WORLD, stops: ['01'] } });
  // Whoever writes the shop takes no notice of what the other one says.
  const findings = [{ what: 'Shop.ts:3 takes no fee.', player: 'Nobody pays.', grave: true }];
  agent.run = task =>
    task.readOnly
      ? { text: JSON.stringify({ findings: path.basename(task.folder) === 'shop' ? findings : [] }) }
      : work(task);
  const { status, ways, aside } = await run({ judge: true });
  assert.deepEqual([status, ways.all, aside], ['needs you', 0, []]);
  const [en, zh] = [false, true].map(chinese => wordsOf(held.events.at(-1), chinese));
  assert.match(en, /nothing was compared.*--steps/);
  assert.match(zh, /一幅画面都没有对照过.*--steps/);
  const [text, page] = ['report.md', 'report.html'].map(name => read(at('game-migration'), name));
  for (const report of [text, page]) assert.match(report, /No way through the game was compared/);
  // Whoever looked at it alone once more, after it was mended, still found it. The owner is told what a player notices.
  assert.match(text, /shop: another AI found this, and it was still so when it was looked at once more: Nobody pays\./);
  assert.match(
    page,
    /<h2>Try these yourself before you publish<\/h2>[^]*still not right:<\/p><ul class="plain"><li>Nobody pays\./
  );
});

test('a new project that is gone is told with what to do, and one that was moved goes on where it is', async t => {
  const { at, run, held, agent } = await begin(t),
    work = agent.run,
    stopping = new AbortController(),
    begun = [];
  agent.run = task => {
    if (path.basename(task.folder) === 'common') begun.push(fs.existsSync(path.join(task.folder, 'src/Main.ts')));
    const answer = work(task);
    // It is stopped in the middle of the first turn.
    stopping.abort(new Error('stopped'));
    task.signal?.throwIfAborted();
    return answer;
  };
  assert.equal((await run({}, { signal: stopping.signal })).status, 'stopped');
  move(at('game'), at('moved'));
  await assert.rejects(run(), ({ code, message, chinese }) => {
    assert.equal(code, 'AUTO_OUTPUT');
    assert.match(message, /move it back and run the same command/);
    assert.match(chinese, /就搬回原处，再运行同一条命令/);
    for (const one of [message, chinese])
      assert.ok([at('game'), at('game-migration')].every(place => one.includes(place)));
    return true;
  });
  // All of it went to another folder.
  move(at('game-migration'), at('moved-migration'));
  move(at('old'), at('moved-old'));
  const { status, project } = await run({ source: at('moved-old'), out: at('moved') });
  assert.deepEqual([status, project], ['finished', at('moved')]);
  assert.equal(held.run.options.source, at('moved-old'));
  assert.deepEqual(begun, [false, true], 'what was written before is still there');
  assert.ok(!fs.existsSync(at('game')) && !fs.existsSync(at('game-migration')));
});

test('a migration goes on without what its owner cleared away since', async t => {
  const { at, run, held, linesOf } = await begin(t),
    [save, mine] = ['save.json', 'mine.mjs'].map(name => at(name)),
    log = (...more) => git(at('game'), 'log', '--format=%s', ...more).split('\n');
  put(at(), {
    ...{ 'save.json': '{"coins":"7"}', 'mine.mjs': STEPS },
    'heard.mjs': `import fs from 'node:fs';
fs.appendFileSync(new URL('heard.jsonl', import.meta.url), JSON.stringify(process.argv.slice(2)) + '\\n');
await import('./command.mjs');`
  });
  // The automatically discovered engine serves the study. The comparison must use the exported game.
  within(t, { EGRET_MIGRATE_ENGINE: undefined });
  put(at('old'), { 'egret2d.mjs': `/*! Egret engine ${TARGET_ENGINE_VERSION} */` });
  const again = more => run({ engine: undefined, storage: save, steps: [mine], ...more }, { command: at('heard.mjs') });
  await again({ until: 'plan' });
  rm(save);
  rm(mine);
  // The versions as well: somebody wants to begin their own.
  rm(at('game/.git'));
  await again({ until: 'plan' });
  assert.deepEqual(log(), ['Changes made by hand']);
  // Or it came back from a server.
  move(at('game'), at('server'));
  git(at(), 'clone', '-q', at('server'), at('game'));
  const { status, pieces } = await again();
  assert.deepEqual([status, pieces.done], ['finished', 2]);
  assert.ok(!log('--name-only').some(one => one.startsWith('design/work')));
  assert.ok(held.run.jobs.some(one => one.names[0] === 'mine'));
  const heard = linesOf('heard.jsonl'),
    comparisons = heard.filter(([name]) => name === 'review'),
    saves = comparisons.map(words => read(words[words.indexOf('--storage') + 1]));
  assert.ok(heard.some(words => words[0] === 'study' && words.includes('--engine')));
  assert.ok(comparisons.every(words => !words.includes('--engine')));
  assert.ok(saves.length > 1);
  assert.deepEqual([...new Set(saves)], ['{"coins":"7"}']);
});

test('whoever left the scout out can have it after all, and hears when it is too late', async t => {
  for (const isInTime of [true, false]) {
    const { at, run, held } = await begin(t),
      plan = more => run({ until: 'plan', ...more });
    if (isInTime) {
      put(at(), { 'world.json': { ...WORLD, refuses: { rewrite: ['The disk is full.', 'X'] } } });
      await assert.rejects(plan(), { code: 'AUTO_STEP' });
      put(at(), { 'world.json': WORLD });
    } else await plan();
    assert.deepEqual([held.asked.length, held.run.study.ran], [0, 1]);
    await plan({ scout: true });
    // Once the work is divided, another way through the game is for the owner to give.
    const late = held.events.find(one => one.code === 'scout-late');
    assert.deepEqual(
      [held.asked.includes('scout'), held.run.study.ran, Object.keys(held.run.ways), Boolean(late)],
      isInTime ? [true, 5, ['01', 'x-shop'], false] : [false, 1, ['01'], true]
    );
    if (late) for (const chinese of [false, true]) assert.match(wordsOf(late, chinese), /--steps/);
  }
});

// Break caught: the run that was to have it after all ended while it fetched its tools, and the one after that left it out.
test('a scout that was asked for goes out, also when the run that asked for it ended before that', async t => {
  const { at, run, held } = await begin(t),
    asked = { until: 'plan', scout: true };
  put(at(), { 'world.json': { ...WORLD, refuses: { rewrite: ['The disk is full.', 'X'] } } });
  await assert.rejects(run({ until: 'plan' }), { code: 'AUTO_STEP' });
  put(at(), { 'world.json': WORLD });
  await assert.rejects(run({ ...asked, wing: at('nowhere.mjs') }), { code: 'AUTO_WING' });
  assert.deepEqual(held.asked, []);
  assert.equal((await run(asked)).status, 'planned');
  assert.deepEqual([held.asked, Object.keys(held.run.ways)], [['scout'], ['01', 'x-shop']]);
});

test('a migration resumed before rewrite names the engine of the newly written project', async t => {
  const { at, run } = await begin(t),
    saved = () => JSON.parse(read(at('game-migration/run.json')));
  put(at(), { 'world.json': { ...WORLD, refuses: { rewrite: ['The disk is full.', 'X'] } } });
  await assert.rejects(run({ until: 'plan' }), { code: 'AUTO_STEP' });
  put(at(), {
    'world.json': WORLD,
    'game-migration/run.json': { ...saved(), tool: '1.7.0', engine: '7.6.0' },
    'command.mjs': read(at('command.mjs')).replace(
      "write('wing.project.json', {",
      `write('wing.project.json', { engine: '${TARGET_ENGINE_VERSION}',`
    )
  });
  const answer = await run({ until: 'plan' });
  assert.equal(answer.engine, TARGET_ENGINE_VERSION);
  assert.equal(saved().engine, TARGET_ENGINE_VERSION);
  assert.ok(git(at('game'), 'log', '--format=%s').includes('Egret ' + TARGET_ENGINE_VERSION));
});

test('whatever somebody puts into the folder of the new project stays', async t => {
  const { at, run, held } = await begin(t),
    theirs = ['cover.psd', 'theme.wav'],
    isHalf = () => fs.existsSync(at('game')) && fs.readdirSync(at('game')).join() === 'half.txt';
  // They made the folder themselves, and there is nothing in it yet.
  fs.mkdirSync(at('game'));
  put(at(), { 'world.json': { ...WORLD, hang: 'game' } });
  for (const name of theirs) {
    const stopping = new AbortController(),
      stopped = run({}, { signal: stopping.signal }).then(one => assert.equal(one.status, 'stopped'));
    while (!isHalf()) await Promise.race([pause(20), stopped]);
    stopping.abort(new Error('stopped'));
    await stopped;
    put(at('game'), { [name]: 'three days of work' });
  }
  put(at(), { 'world.json': WORLD });
  assert.equal((await run({ until: 'plan' })).status, 'planned');
  const moved = held.events.filter(one => one.code === 'moved-aside');
  assert.equal(moved.length, 2);
  for (const [n, one] of moved.entries()) {
    assert.deepEqual(fs.readdirSync(one.folder).sort(), ['half.txt', theirs[n]].sort());
    assert.equal(read(one.folder, theirs[n]), 'three days of work');
    for (const chinese of [false, true]) assert.ok(wordsOf(one, chinese).includes(one.folder));
  }
  assert.ok(!theirs.some(name => fs.existsSync(at('game', name))));
});

// Break caught: an empty folder was taken away before the new project was begun. Whoever stood in it was nowhere then, and
// one that was named by a link was no folder at all.
test('the new project goes into an empty folder also from within it, and by a link to it', posix, async t => {
  const names = [];
  for (const name of ['game', 'linked']) {
    const { at, run } = await begin(t),
      before = process.cwd();
    fs.mkdirSync(at('disk'));
    if (name === 'linked') fs.symlinkSync(at('disk'), at(name));
    else move(at('disk'), at(name));
    const { ino } = fs.statSync(at(name));
    process.chdir(name === 'game' ? at(name) : before);
    try {
      const { status, project } = await run({ until: 'plan', out: name === 'game' ? '.' : at(name) });
      assert.deepEqual([status, project], ['planned', at(name)]);
      assert.equal(process.cwd(), name === 'game' ? at(name) : before);
    } finally {
      process.chdir(before);
    }
    assert.equal(fs.statSync(at(name)).ino, ino, 'it is the folder that was there');
    assert.equal(fs.lstatSync(at(name)).isSymbolicLink(), name === 'linked');
    names.push(fs.existsSync(at(name, 'wing.project.json')));
  }
  assert.deepEqual(names, [true, true]);
});

test('what a power cut left behind in Git holds nobody up', async t => {
  const { at, run } = await begin(t),
    old = new Date(Date.now() - 120_000),
    lock = at('game/.git/index.lock');
  await run({ until: 'plan' });
  const cut = JSON.parse(read(at('game-migration/run.json')));
  put(at(), { 'game-migration/run.json': { ...cut, status: 'running' }, 'game/.git/index.lock': '' });
  fs.utimesSync(lock, old, old);
  await run({ until: 'plan' });
  assert.ok(!fs.existsSync(lock));

  // One that is new may belong to a Git at work, and that is waited for. Git tidies up its objects by itself.
  const names = [
      'HEAD.lock',
      'worktrees/a/index.lock',
      'packed-refs.lock',
      'refs/heads/new.lock',
      'objects/pack/x.lock'
    ],
    place = name => at('game/.git', name);
  put(at('game/.git'), Object.fromEntries(names.map(name => [name, ''])));
  for (const name of names.slice(0, 2)) fs.utimesSync(place(name), old, old);
  // Of those that are new one goes by itself, and nobody ever comes back for the other.
  const meanwhile = [() => rm(place(names[2])), () => {}, () => fs.utimesSync(place(names[3]), old, old)];
  await dropLocks(at('game'), async minutes => {
    assert.ok(minutes < 0.1);
    meanwhile.shift()();
  });
  assert.equal(meanwhile.length, 0);
  assert.deepEqual(
    names.filter(name => fs.existsSync(place(name))),
    ['objects/pack/x.lock']
  );
});

test('a Git at work is waited for, and one that stays is named with what to do', async t => {
  const dir = folder(t, { 'a.txt': 'a' }),
    lock = path.join(dir, '.git/index.lock');
  await beginVersions(dir, 'Begin');
  put(dir, { 'a.txt': 'b', '.git/index.lock': '' });
  setTimeout(() => rm(lock), 300);
  assert.equal(await keep(dir, 'Change it'), true);
  put(dir, { 'a.txt': 'c', '.git/index.lock': '' });
  // Every look at the clock is eleven seconds after the last one.
  const { now } = Date;
  let looks = 0;
  t.mock.method(Date, 'now', () => now() + 11_000 * looks++);
  await assert.rejects(keep(dir, 'Change it again'), ({ code, message, chinese }) => {
    assert.equal(code, 'AUTO_GIT');
    // Git writes the rest of the way to it in its own manner.
    const named = `${path.basename(dir)}/.git/index.lock`;
    assert.ok(message.includes(`${named} and run the same command again`), message);
    assert.ok(chinese.includes(`${named}，再运行同一条命令`), chinese);
    return true;
  });
});

test('a folder of the old game is taken over whatever it is called', needsCompiler, async t => {
  const dir = folder(t, {
      'old/egretProperties.json': { engineVersion: '5.4.1', compilerVersion: '5.4.1', modules: [{ name: 'egret' }] },
      'old/index.html':
        '<div class="egret-player" data-entry-class="Main" data-content-width="720" data-content-height="1280"></div>',
      'old/src/Main.ts':
        'class Main extends egret.DisplayObjectContainer { constructor() { super(); this.addChild(new Bag()); } }',
      'old/src/types/Bag.ts': 'class Bag extends egret.Sprite { public kind = ItemType.WEAPON; }',
      'old/src/types/ItemType.ts': 'class ItemType { public static WEAPON = 1; }'
    }),
    at = name => path.join(dir, name),
    project = at('game'),
    options = { source: at('old'), study: at('study'), typescript: compiler };
  await studyProject({ ...options, out: at('study') });
  await beginRewrite({ ...options, out: project });
  // Wing writes these anew.
  put(project, { 'types/egret.d.ts': '', 'node_modules/a/index.js': '' });
  await beginVersions(project, 'Begin');
  const kept = git(project, 'ls-files').split('\n');
  for (const name of ['design/original/src/types/Bag.ts', 'src/types/ItemType.ts'])
    assert.ok(kept.includes(name), name);
  assert.ok(!kept.some(name => /^(?:types|node_modules)\//.test(name)));
});

test('what a computer has Git ignore everywhere is part of a game all the same', async t => {
  const dir = folder(t, { 'game/src/debug/Panel.ts': 'export const old = 1;\n', 'ignore.txt': '[Dd]ebug*/\n*.log\n' }),
    project = path.join(dir, 'game');
  put(dir, { config: `[core]\n\texcludesFile = ${path.join(dir, 'ignore.txt').replaceAll('\\', '/')}\n` });
  within(t, { GIT_CONFIG_GLOBAL: path.join(dir, 'config') });
  await beginVersions(project, 'Begin');
  const work = await openFolder(project, path.join(dir, 'work'), 'a');
  assert.equal(read(work, 'src/debug/Panel.ts'), 'export const old = 1;\n');
  put(work, { 'src/debug/Panel.ts': 'export const done = 1;\n', 'src/debug/More.ts': '' });
  // What nobody wants in a game is left out by the tool itself.
  put(work, { '.DS_Store': '', 'src/Thumbs.db': '', '.idea/workspace.xml': '' });
  assert.deepEqual(await changedFiles(project, work), ['src/debug/More.ts', 'src/debug/Panel.ts']);
  await takeOver(project, work);
  await giveBack(project, work, 'a', 'Write it');
  assert.equal(read(project, 'src/debug/Panel.ts'), 'export const done = 1;\n');
});

/** Gives a project more than 300 MB of `assets` that nobody writes, and that Git knows nothing of. */
function weighDown(project) {
  put(project, { 'assets/all.bin': '', '.git/info/exclude': '/assets/all.bin\n' });
  fs.truncateSync(path.join(project, 'assets/all.bin'), 301 * 1024 * 1024);
}

test('a picture for a heavy game arrives, new or in the place of an empty one', async t => {
  const { at, run, agent } = await begin(t),
    work = agent.run,
    brings = { common: 'sea', shop: 'sail', 'way-01': 'sky' },
    heard = [];
  put(at(), { 'world.json': { ...WORLD, differs: { '01': [0, 1] } } });
  await run({ until: 'plan' });
  put(at('game'), { 'assets/boat.png': 'boat', 'assets/sail.png': '' });
  weighDown(at('game'));
  agent.run = task => {
    const name = brings[path.basename(task.folder)];
    heard.push([fs.existsSync(path.join(task.folder, 'assets')), /`assets` is not in your folder/.test(task.prompt)]);
    put(task.folder, { [`assets/${name}.png`]: name });
    return work(task);
  };
  assert.equal((await run()).status, 'finished');
  assert.deepEqual(heard, Array(3).fill([false, true]));
  for (const name of ['boat', 'sail', 'sea', 'sky']) assert.equal(read(at('game/assets'), `${name}.png`), name);
});

test('the oldest Git that will do brings a picture for a heavy game as well', posix, async t => {
  const dir = folder(t, { 'game/src/a.ts': '', 'game/assets/sail.png': '' }),
    [project, work] = ['game', 'work'].map(name => path.join(dir, name));
  // Git 2.34 takes patterns of what a folder holds, and knows no word for that.
  program(
    path.join(dir, 'bin/git'),
    `if (args.includes('--no-cone')) process.exit(129);
if (args.includes('sparse-checkout')) args.splice(args.indexOf('set') + 1, 0, '--no-cone');
process.env.PATH = process.env.PATH.slice(process.env.PATH.indexOf(':') + 1);
process.exitCode = require('node:child_process').spawnSync('git', args, { stdio: 'inherit' }).status;`
  );
  within(t, { PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}` });
  await beginVersions(project, 'Begin');
  weighDown(project);
  await openFolder(project, work, 'a');
  assert.deepEqual(
    [fs.existsSync(path.join(work, 'src/a.ts')), fs.existsSync(path.join(work, 'assets'))],
    [true, false]
  );
  put(work, { 'assets/sail.png': 'sail', 'assets/sea.png': 'sea' });
  await takeOver(project, work);
  await giveBack(project, work, 'a', 'Write it');
  for (const name of ['sail', 'sea']) assert.equal(read(project, 'assets', `${name}.png`), name);
});

test('a project whose versions lie elsewhere, as those of a submodule do, leaves out the same files', async t => {
  const dir = folder(t, { 'game/src/a.ts': '', 'game/design/work/ledger.json': '{}' }),
    project = path.join(dir, 'game');
  git(dir, 'init', '-q', '--separate-git-dir', path.join(dir, 'versions'), project);
  await beginVersions(project, 'Begin');
  assert.equal(git(project, 'ls-files'), 'src/a.ts');
});

test('a folder that shows the game is made anew when its versions were begun anew', async t => {
  const dir = folder(t, { 'game/src/main.ts': '' }),
    [project, still] = ['game', 'shown'].map(name => path.join(dir, name));
  await beginVersions(project, 'Begin');
  await standStill(project, still);
  rm(path.join(project, '.git'));
  put(project, { 'src/more.ts': '' });
  await beginVersions(project, 'Begin');
  await standStill(project, still);
  assert.deepEqual(fs.readdirSync(path.join(still, 'src')).sort(), ['main.ts', 'more.ts']);
});

// Break caught: nobody could say what was otherwise than in a version that is gone, and that was taken for nothing.
test('the whole game is compared again after a wish, also where its versions were begun anew', async t => {
  for (const isTheirs of [false, true]) {
    const { at, run, held, linesOf } = await begin(t),
      looks = () => linesOf('calls.jsonl').filter(one => one.name === 'review'),
      engine = isTheirs ? at('engine.mjs') : 'chosen.mjs',
      expected = path.resolve(at('old'), engine);
    put(at(), {
      'old/chosen.mjs': '/*! Egret engine 7.6.0 */',
      'command.mjs': read(at('command.mjs')).replace('name, ways, out:', "engine: all('engine'), name, ways, out:")
    });
    assert.equal((await run({ engine })).status, 'finished');
    assert.deepEqual(linesOf('calls.jsonl').find(one => one.name === 'study').engine, [expected]);
    rm(at('game/.git'));
    if (isTheirs) {
      const words = ['-c', 'user.name=x', '-c', 'user.email=x@localhost', '-c', 'commit.gpgSign=false'];
      git(at('game'), 'init', '-q');
      git(at('game'), 'add', '-A');
      git(at('game'), ...words, 'commit', '-qm', 'My own beginning');
    }
    const before = looks().length,
      begun = state => {
        held.run = state.run;
        state.listen(({ event }) => event && held.events.push(event));
        doAct(state, 'note', { text: 'Paint the boat red.', given: true }, { wake() {}, stop() {} });
      };
    held.events.length = 0;
    assert.equal((await run({ engine }, { begun })).status, 'finished');
    assert.equal(held.run.jobs.find(one => one.id === 'wish-1').met, true);
    // Nobody can say which way through the game shows the boat, so there is this one look alone.
    const [last, ...more] = looks().slice(before);
    assert.deepEqual(last?.engine, [expected], 'keep the resolved --engine from study');
    assert.deepEqual([last?.ways, last?.out.replace(/\d+$/, ''), more], [['01'], 'window-last-', []]);
    assert.ok(held.events.some(one => one.code === 'looks-again'));
    // Those that nobody looks at any more are gone. A large game would leave ten gigabytes of pictures.
    const shown = Object.values(held.run.screens).map(one => path.basename(one.report));
    assert.deepEqual(fs.readdirSync(at('game-migration/reviews')).sort(), [...new Set(shown)].sort());
  }
});

// Break caught: Git was told to forget every folder that is not there, and so it knew nothing of one on a disk that was
// away. What had been written in there could not be kept any more.
test('a folder of the owner that is away for a while is still one of the project when it comes back', async t => {
  const { at, run } = await begin(t),
    [project, second, away] = ['game', 'second', 'away'].map(name => at(name));
  await run({ until: 'plan' });
  git(project, 'worktree', 'add', '-q', second);
  put(second, { 'src/mine.ts': 'export const mine = 1;\n' });
  move(second, away);
  assert.equal((await run()).status, 'finished');
  move(away, second);
  assert.equal(git(second, 'status', '--porcelain'), '?? src/mine.ts');
  // Its own folders are gone, and Git knows nothing of them any more.
  assert.equal(git(project, 'worktree', 'list').split('\n').length, 2);
});

// Break caught: a screen where one gives the number of a phone was a piece of the same name as the look at the game on a
// phone. The page asked for another try of the one, and was told of the other that it is not set aside.
test('a comparison of the whole game has a name of its own, whatever the old files are called', async t => {
  const { at, run, held } = await begin(t),
    screens = ['WindowPhone', 'WindowLong', 'WindowLast'],
    files = [
      file('Main', { kinds: ['entry'], things: 1, uses: screens, steps: ['01'] }),
      ...screens.map(name => file(name, { steps: ['01'] }))
    ];
  let state;
  put(at(), { 'world.json': { plan: { files }, ways: ['01'], reaches: {} } });
  await run(
    {},
    {
      begun(one) {
        state = one;
        held.run = one.run;
      }
    }
  );
  const ids = held.run.jobs.map(one => one.id),
    phone = held.run.jobs.find(one => one.id === 'window-phone');
  assert.deepEqual([...new Set(ids)], ids);
  assert.deepEqual([phone.kind, Boolean(phone.view)], ['walk', true]);
  state.change(() => (phone.status = 'aside'));
  doAct(state, 'again', { job: 'window-phone' }, { wake() {}, stop() {} });
  assert.equal(phone.status, 'waiting');
});

test('tools that came only halfway are fetched again', async t => {
  const dir = folder(t, {
      ...{ 'old/egretProperties.json': '{}', 'own/typescript.js': '' },
      'own/package.json': { name: 'typescript', version: '5.9.3' },
      // In place of npm. The first time nothing more comes after the file that shows whether TypeScript is there. What
      // that needs has its first file by then, and npm asks for no other to take it for whole.
      'npm-cli.js': `const fs = require('node:fs'), path = require('node:path'),
  lib = 'node_modules/typescript/lib', needed = 'node_modules/needed', asked = path.join(__dirname, 'asked.txt'),
  isWhole = fs.existsSync(needed);
fs.appendFileSync(asked, process.argv.at(-1) + '\\n');
for (const one of [lib, needed]) fs.mkdirSync(one, { recursive: true });
fs.writeFileSync(needed + '/package.json', '{}');
fs.writeFileSync(lib + '/../package.json', '{"name":"typescript","version":"5.9.3","main":"lib/typescript.js"}');
fs.writeFileSync(lib + '/typescript.js', '');
if (fs.readFileSync(asked, 'utf8').split('\\n').length === 2) setInterval(() => {}, 1000);
else {
  fs.writeFileSync(lib + '/tsc.js', '');
  if (!isWhole) fs.writeFileSync(needed + '/index.js', '');
}`
    }),
    [own, mark] = ['own/typescript.js', 'home/tools/unfinished.json'].map(name => path.join(dir, name)),
    lib = name => path.join(dir, 'home/tools/node_modules/typescript/lib', name),
    needed = path.join(dir, 'home/tools/node_modules/needed/index.js'),
    gather = (signal, typescript) =>
      gatherTools({ source: path.join(dir, 'old'), typescript }, { needs: ['typescript'], signal }),
    asked = () => read(dir, 'asked.txt').trim().split('\n').length;
  within(t, {
    ...{ EGRET_MIGRATE_TYPESCRIPT: undefined, EGRET_MIGRATE_HOME: path.join(dir, 'home') },
    npm_execpath: path.join(dir, 'npm-cli.js')
  });
  const stopping = new AbortController(),
    half = assert.rejects(gather(stopping.signal), /stopped/);
  while (!fs.existsSync(lib('typescript.js'))) await Promise.race([pause(20), half]);
  stopping.abort(new Error('stopped'));
  await half;
  assert.equal(fs.existsSync(lib('tsc.js')), false);
  assert.equal((await gather()).typescript, lib('typescript.js'));
  assert.deepEqual([lib('tsc.js'), needed].map(fs.existsSync), [true, true]);
  await gather();
  assert.equal(asked(), 2, 'what is whole is not fetched again');
  assert.equal((await gather(undefined, own)).typescript, own);
  assert.equal(asked(), 2, 'npm has nothing to do with one that lies elsewhere');
  // Somebody else is at it right now. What came for them already stays, and so does the note of what is still to come.
  fs.rmSync(needed);
  fs.writeFileSync(mark, JSON.stringify({ names: ['typescript', 'engine'], by: process.ppid }));
  await gather();
  assert.deepEqual([asked(), fs.existsSync(needed), JSON.parse(read(mark)).names], [3, false, ['engine']]);
  // After a power cut nobody may be able to read what was still to come.
  fs.writeFileSync(mark, '');
  await gather();
  assert.deepEqual([asked(), fs.existsSync(needed), fs.existsSync(mark)], [4, true, false]);
});

test('a browser that does not come is asked for again, and in the end it says what to do', async t => {
  const dir = folder(t, {
      ...{ 'old/egretProperties.json': '{}', 'engine.mjs': '', 'esbuild.js': '', 'wing.mjs': '' },
      ...{ 'ts/package.json': { name: 'typescript', version: '5.9.3' }, 'ts/typescript.js': '' },
      'pw/package.json': { name: 'playwright-core', version: '1.61.0', main: 'index.js' },
      'pw/index.js': `const fs = require('node:fs'), path = require('node:path');
exports.chromium = { async launch() {
  if (!fs.existsSync(path.join(__dirname, 'browser'))) throw new Error('There is no browser.');
  return { version: () => '9', close: async () => {} };
} };`,
      // It brings the browser once the line has broken as often as `breaks` says.
      'pw/cli.js': `const fs = require('node:fs'), path = require('node:path'),
  breaks = path.join(__dirname, 'breaks'), left = Number(fs.readFileSync(breaks, 'utf8'));
fs.writeFileSync(breaks, String(left - 1));
if (!left) fs.writeFileSync(path.join(__dirname, 'browser'), '');
else { console.error('Error: getaddrinfo ENOTFOUND cdn.playwright.dev'); process.exitCode = 1; }`
    }),
    at = name => path.join(dir, name),
    told = [],
    gather = again =>
      gatherTools(
        {
          ...{ source: at('old'), typescript: at('ts/typescript.js'), playwright: at('pw/index.js') },
          ...{ engine: at('engine.mjs'), esbuild: at('esbuild.js'), wing: at('wing.mjs') }
        },
        { again, tell: (code, detail) => told.push({ code, ...detail }) }
      );
  // All the other tools are elsewhere, so nobody has made the folder for them yet.
  within(t, { EGRET_MIGRATE_HOME: at('home') });
  put(dir, { 'pw/breaks': '3' });
  await assert.rejects(gather([0, 0]), ({ code, message, chinese }) => {
    assert.equal(code, 'AUTO_BROWSER');
    assert.match(message, /Run the same command again[^]*Chrome or Edge[^]*ENOTFOUND/);
    assert.match(chinese, /网好了再运行同一条命令[^]*Chrome 或 Edge[^]*ENOTFOUND/);
    return true;
  });
  assert.deepEqual(
    told.splice(0).map(one => one.code),
    ['installing', 'browser-again', 'browser-again']
  );
  put(dir, { 'pw/breaks': '1' });
  assert.equal((await gather([0])).browser, '9');
  assert.deepEqual(told.slice(1), [{ code: 'browser-again', minutes: 0 }]);
  assert.match(wordsOf({ ...told[1], minutes: 5 }), /browser could not be fetched.*by itself in 5 minutes/);
  assert.match(wordsOf({ ...told[1], minutes: 5 }, true), /浏览器没有下载下来.*5 分钟后自动再试/);
});

test('a Git that is too old is named before anything else is done', posix, async t => {
  const { at, run, options } = await begin(t),
    says = version => program(at('bin/git'), `say('git version ${version}');`);
  within(t, { PATH: `${at('bin')}${path.delimiter}${process.env.PATH}` });
  for (const version of ['2.9.5', '2.33.8 (Apple Git-131)']) {
    says(version);
    await assert.rejects(run(), ({ code, message, chinese }) => {
      assert.equal(code, 'AUTO_GIT');
      const [number] = version.split(' ');
      assert.ok(message.includes(`${number}, which is too old. Install 2.34 or later`), message);
      assert.ok(chinese.includes(`${number}，太旧了，要 2.34 或更新的`), chinese);
      return true;
    });
  }
  assert.equal(fs.existsSync(at('calls.jsonl')), false);
  for (const version of ['2.34.0', '2.50.1 (Apple Git-155)', '2.47.0.windows.1', '3.0.0']) {
    says(version);
    assert.equal((await gatherTools(options)).browser, '1.0', version);
  }
  process.env.PATH = at('old');
  await assert.rejects(run(), { code: 'AUTO_GIT', message: /^Install Git/, chinese: /^请先安装 Git/ });
});

test('Codex takes no part when nobody can say which servers it starts', posix, async t => {
  const codex = path.join(folder(t), 'codex'),
    ask = async answer => {
      program(
        codex,
        `if (args[0] === '--version') say('codex-cli 0.180.0');
else if (args[0] === 'features') say('apps stable true');
else if (!args.includes('mcp')) say('Logged in using ChatGPT');
else { ${answer} }`
      );
      return findAgents({ agents: ['codex'] });
    };
  within(t, { EGRET_MIGRATE_CODEX: codex });
  // What it says beside the list is none of it.
  const { found } = await ask(`console.error('WARNING: could not update PATH'); say('[{ "name": "mail" }]');`);
  assert.deepEqual(found[0].without, ['--disable', 'apps', '-c', 'mcp_servers.mail.enabled=false']);
  for (const answer of [`say('No servers.');`, `say('{}');`, `say('[]'); process.exitCode = 1;`]) {
    const { found, missing } = await ask(answer);
    assert.deepEqual([found, missing], [[], [{ name: 'Codex', why: 'servers', version: '0.180.0' }]], answer);
    assert.match(wordsOf({ code: 'no-agent', ...missing[0] }), /MCP servers.*does not take part/);
    assert.match(wordsOf({ code: 'no-agent', ...missing[0] }, true), /MCP 服务器.*这次不用它/);
  }
});

// Break caught: whoever has two of them and named none saw that one writes, and never why the other one does not.
test('one that is here and takes no part is told of, also when nobody asked for it', posix, async t => {
  const { at, run, held } = await begin(t);
  program(at('bin/claude'), `say(args[0] === '--version' ? '2.1.400 (Claude Code)' : '{"loggedIn": true}');`);
  program(
    at('bin/codex'),
    `say(args[0] === '--version' ? 'codex-cli 0.180.0' : args.includes('mcp') ? 'No servers.' : 'Logged in');`
  );
  within(t, {
    ...{ EGRET_MIGRATE_CLAUDE: at('bin/claude'), EGRET_MIGRATE_CODEX: at('bin/codex') },
    EGRET_MIGRATE_CODEBUDDY: at('bin/nowhere')
  });
  assert.equal((await run({ until: 'plan', agent: undefined })).status, 'planned');
  const of = code => held.events.filter(one => one.code === code);
  assert.deepEqual(
    of('writers').map(one => one.agents),
    [['Claude Code']]
  );
  // That there is no WorkBuddy on this computer is no news.
  assert.deepEqual(
    of('no-agent').map(one => [one.name, one.why]),
    [['Codex', 'servers']]
  );
});

test('guard as a hook of Git keeps the commit whole, and lets go of no other folder', posix, async t => {
  const { at, options } = await begin(t),
    [project, second, away] = ['game', 'second', 'away'].map(name => at(name)),
    guard = pathToFileURL(here('tools/egret-migrate/auto/guard.mjs')).href;
  within(t, { EGRET_MIGRATE_HOME: at('home'), TMPDIR: at() });
  put(project, {
    'wing.project.json': { id: 'game' },
    'design/steps/01.mjs': STEPS,
    'src/a.ts': '',
    '.gitignore': '/types/'
  });
  git(project, 'init', '-q');
  const settings = {
    'user.name': 'x',
    'user.email': 'x@localhost',
    'commit.gpgSign': false,
    'core.hooksPath': at('hooks')
  };
  for (const [name, value] of Object.entries(settings)) git(project, 'config', name, value);
  git(project, 'add', '-A');
  git(project, 'commit', '-qm', 'Begin');
  for (const one of [second, away]) git(project, 'worktree', 'add', '-q', one);
  // The disk that this one is on is not there at the moment.
  move(away, at('elsewhere'));
  // The browser that stands in here only starts, and plays nothing.
  program(
    at('hooks/pre-commit'),
    `const fs = require('node:fs'), options = { ...${JSON.stringify(options)}, project: process.cwd() },
  tell = one => fs.appendFileSync(${JSON.stringify(at('told.txt'))}, one + '\\n');
import(${JSON.stringify(guard)}).then(({ guardProject }) => guardProject(options, { tell }).catch(() => {}));`
  );
  // Git tells a hook where the commit is made from, and in a second folder where the versions are too.
  for (const one of [project, second]) {
    put(one, { 'src/a.ts': 'export {};\n' });
    git(one, 'commit', '-qam', 'Change it');
    assert.equal(git(one, 'show', '--format=', '--name-only'), 'src/a.ts');
    assert.equal(git(one, 'status', '--porcelain'), '');
  }
  // The hook may be that of another repository, and tells of its versions.
  git(at(), 'init', '-q', 'larger');
  execFileSync(at('hooks/pre-commit'), { cwd: project, env: { ...process.env, GIT_DIR: at('larger/.git') } });
  assert.equal(read(at('told.txt')).match(/^Exporting/gm)?.length, 6);
  move(at('elsewhere'), away);
  assert.equal(git(away, 'status', '--porcelain'), '');
  assert.equal(git(project, 'worktree', 'list').split('\n').length, 3);
});
