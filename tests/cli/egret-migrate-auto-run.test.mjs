// SPDX-License-Identifier: Apache-2.0
// `egret-migrate auto` from its first stage to its last. The commands that study the old game, begin the new project and
// compare both games are stand-ins, and so are Egret Wing, the browser and the agent. What is real is the course of it:
// what is kept, how it goes on after a stop, and what is looked at again.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { doAct } from '../../tools/egret-migrate/auto/acts.mjs';
import { runAuto } from '../../tools/egret-migrate/auto/command.mjs';
import { autoMigrate } from '../../tools/egret-migrate/auto/run.mjs';
import { rm } from '../../tools/egret-migrate/files.mjs';
import { build, fileOf, made, node, part, sceneText } from '../fixtures/migrate-cocos/editor.mjs';

const file = (name, { kinds = ['view'], things = 4, uses = [], steps = [] } = {}) => ({
    ...{ source: `src/${name}.ts`, original: `design/original/src/${name}.ts`, place: `src/${name}.ts` },
    ...{ kinds, classes: [path.basename(name)], units: [`src/${name}.ts`], lines: 800, things, extends: [] },
    ...{ uses: uses.map(one => `src/${one}.ts`), skins: kinds[0] === 'view' ? [`src/skins/${name}.ts`] : [], steps }
  }),
  /** One way of the exploration stops in the original, and nobody has found the way into two of the screens. */
  WORLD = {
    plan: {
      files: [
        file('Main', { kinds: ['entry'], things: 1, uses: ['a/A', 'b/B', 'c/C'], steps: ['01'] }),
        file('a/A', { things: 1, steps: ['01'] }),
        file('b/B', { steps: ['x-shop'] }),
        file('c/C', { steps: ['x-more'] })
      ]
    },
    ways: ['01', '02'],
    stops: ['02'],
    explored: { left: ['home: tap Boat at 10,20, without words or a picture'], dropped: 3 },
    reaches: {
      'src/Main.ts': ['01', '02'],
      'src/a/A.ts': ['01'],
      'src/b/B.ts': ['02', 'x-shop'],
      'src/c/C.ts': ['x-more']
    }
  },
  STEPS = 'export default async game => game.step(1);\n',
  pause = milliseconds => new Promise(done => setTimeout(done, milliseconds));

/** A folder with an old game, the tools that move it, and an agent that does its work. */
async function begin(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-auto-run-'))),
    at = (...names) => path.join(dir, ...names),
    put = files => {
      for (const [name, content] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(at(name)), { recursive: true });
        fs.writeFileSync(at(name), typeof content === 'string' ? content : JSON.stringify(content));
      }
    },
    /** What the stand-ins were called for: the folder that each call wrote. */
    calls = name =>
      fs.existsSync(at('calls.jsonl'))
        ? fs
            .readFileSync(at('calls.jsonl'), 'utf8')
            .split('\n')
            // The last line may be written at this very moment.
            .slice(0, -1)
            .map(line => JSON.parse(line))
            .filter(one => one.name === name)
        : [];
  t.after(() => rm(dir));
  for (const name of ['command', 'wing', 'zip', 'agent', 'playwright'])
    fs.copyFileSync(new URL(`../fixtures/migrate-auto/${name}.mjs`, import.meta.url), at(`${name}.mjs`));
  put({
    ...{ 'old/egretProperties.json': '{}', 'old/src/Main.ts': '', 'engine.mjs': '', 'esbuild.js': '' },
    ...{ 'ts/package.json': { name: 'typescript', version: '5.9.3' }, 'ts/typescript.js': '', 'ts/tsc.js': '' },
    'world.json': WORLD
  });
  const { agent } = await import(pathToFileURL(at('agent.mjs')).href),
    held = { asked: [], ends: [] },
    events = [];
  let number = 0;
  agent.run = ({ folder, prompt }) => {
    const id = path.basename(folder),
      job = held.state.run.jobs.find(one => one.id === id),
      write = (name, text) => {
        fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
        fs.writeFileSync(path.join(folder, name), text);
      };
    if (id === 'scout') {
      held.asked.push(prompt);
      const next = ['x-shop', 'x-more'].find(one => !fs.existsSync(path.join(folder, `steps/${one}.mjs`)));
      if (next) write(`steps/${next}.mjs`, STEPS);
    } else if (job.kind === 'walk') write('src/a/A.ts', `export const done = ${++number};\n`);
    else {
      for (const place of job.places) write(place, 'export const done = 0;\n');
      const ledger = JSON.parse(fs.readFileSync(path.join(folder, 'design/work/ledger.json'), 'utf8'));
      for (const [unit, entry] of Object.entries(ledger.units)) {
        Object.assign(entry, { at: unit, status: 'done' });
        for (const one of Object.values(entry.does)) Object.assign(one, { at: unit, status: 'done' });
      }
      write('design/work/ledger.json', JSON.stringify(ledger));
    }
    return { text: '' };
  };
  const options = {
      ...{ source: at('old'), language: 'en', agent: [at('agent.mjs')] },
      ...{ typescript: at('ts/typescript.js'), engine: at('engine.mjs'), esbuild: at('esbuild.js') },
      ...{ playwright: at('playwright.mjs'), wing: at('wing.mjs') }
    },
    run = (more = {}, given = {}) =>
      autoMigrate(
        { ...options, out: at('game'), judge: false, ...more },
        {
          command: at('command.mjs'),
          begun(state, wake) {
            Object.assign(held, { state, wake });
            state.listen(({ event }) => event && events.push(event.code));
          },
          ended: report => held.ends.push(report.status),
          ...given
        }
      ),
    /** Runs until the command that writes the folder `name` is at work, and stops it there. */
    stopIn = async name => {
      put({ 'world.json': { ...WORLD, hang: name } });
      const stopping = new AbortController(),
        count = () => ['study', 'rewrite', 'review'].flatMap(calls).filter(one => one.out === name).length,
        before = count(),
        ended = run({}, { signal: stopping.signal });
      let answer;
      ended.then(
        one => (answer = one),
        error => (answer = error)
      );
      while (count() === before && !answer) await pause(20);
      stopping.abort(new Error('stopped'));
      assert.equal((await ended).status, 'stopped', `it was at work on ${name}`);
      put({ 'world.json': WORLD });
    };
  return { dir, at, put, calls, run, stopIn, held, events, agent, options };
}

test('a migration goes on from wherever it was stopped, and keeps what it knows until there is better', async t => {
  const { at, put, calls, run, stopIn, held, events } = await begin(t);
  await stopIn('study');
  await stopIn('study-2');
  // Whoever looks for more ways knows what went wrong with those that were found, and what they went past.
  for (const known of ['02: Error: No "Buy"', 'home: tap Boat at 10,20']) assert.ok(held.asked[0].includes(known));
  assert.ok(events.includes('ways-dropped'));
  // One way stops in the original, so it is no way to compare, and what it alone showed is not known.
  assert.ok(events.includes('stops-early'));
  assert.deepEqual([held.state.run.study.ran, Object.keys(held.state.run.screens)], [2, ['01: home']]);
  await stopIn('study-3');
  assert.deepEqual([held.state.run.study.place, held.state.run.study.ran], ['study-2', 6]);
  // The project that is half written there is begun anew. That of anybody else stays.
  put({ 'game/mine.txt': 'mine' });
  await assert.rejects(run(), { code: 'AUTO_OUTPUT' });
  assert.equal(fs.readFileSync(at('game/mine.txt'), 'utf8'), 'mine');
  fs.rmSync(at('game'), { recursive: true });
  await stopIn('game');
  assert.ok(fs.existsSync(at('game/half.txt')));
  const planned = await run({ until: 'plan' });
  assert.deepEqual([planned.status, planned.pieces.all, planned.ways.all], ['planned', 4, 6]);
  assert.deepEqual(
    calls('study').map(one => one.out),
    ['study', 'study', 'study-2', 'study-2', 'study-3', 'study-3'],
    'none is written over while it counts'
  );

  // It names another project, which has to stay as it is.
  put({ 'other/design/plan.json': '{}' });
  await assert.rejects(run({ out: at('other'), run: at('game-migration') }), { code: 'AUTO_ARGUMENTS' });
  assert.ok(fs.existsSync(at('other/design/plan.json')));

  // An earlier version of the tool did not keep what is pressed on each way.
  const { ways, ...earlier } = JSON.parse(fs.readFileSync(at('game-migration/run.json'), 'utf8'));
  put({ 'game-migration/run.json': earlier });
  const done = await run();
  assert.deepEqual([done.status, done.pieces.done, done.ways.done], ['finished', 4, 6]);
  assert.deepEqual(Object.keys(ways), ['01', 'x-more', 'x-shop']);
  assert.deepEqual(JSON.parse(JSON.stringify(held.state.run.ways)), ways);
  // The project has one history now. Nothing of the pieces is left beside it.
  const git = (...args) =>
    execFileSync('git', args, { cwd: at('game'), encoding: 'utf8' })
      .trim()
      .split('\n').length;
  assert.deepEqual([git('branch'), git('worktree', 'list')], [1, 1]);
  // What was compared is what goes to a web server.
  assert.equal(done.web, at('game-web'));
  for (const place of ['game-web', 'game-migration/pages'])
    assert.deepEqual(
      fs.readdirSync(at(place)).filter(name => !name.startsWith('.')),
      ['index.html', 'wing-web.js'],
      place
    );
});

test('a command that stops says why and what to do, and the same command goes on once that is settled', async t => {
  const { put, run, held } = await begin(t),
    refuses = { study: ['src/A.ts needs egret.js.', 'PORT_MODULES_MISSING'] };
  put({ 'world.json': { ...WORLD, refuses } });
  await assert.rejects(run(), ({ code, message, chinese, told }) => {
    assert.deepEqual([code, told], ['AUTO_STEP', true]);
    assert.match(message, /^study: src\/A\.ts needs egret\.js\.\nWhat to do: .*egret build -e/);
    assert.match(
      chinese,
      /^研究原作时停下了。原因：.*\n怎么办：.*egret build -e.*\n原话：src\/A\.ts needs egret\.js\.$/
    );
    return true;
  });
  assert.equal(held.state.run.failure.code, 'AUTO_STEP');
  put({ 'world.json': WORLD });
  assert.equal((await run({ until: 'plan' })).status, 'planned');
});

// Break caught: only the papers of the study said that the build was an old one, and the new game was held to it.
test('a build that was made from other sources is no measure, unless it was named', async t => {
  const { at, put, run, held, events } = await begin(t),
    notes = [{ path: 'assets/scripts/Shop.ts', message: 'The build does not have this script.' }],
    given = { source: at('shop'), until: 'plan', scout: false };
  put(
    Object.fromEntries(
      Object.entries({ ...made('3.8.8'), ...build('dist', {}) }).map(([name, content]) => [`shop/${name}`, content])
    )
  );
  put({ 'world.json': { ...WORLD, notes, build: 'dist', absent: ['/assets/shop.png'] } });
  await assert.rejects(run(given), ({ code, message, chinese }) => {
    assert.equal(code, 'AUTO_ORIGINAL');
    assert.match(
      message,
      /lies in dist was made from other sources than the project has now: 1 scripts? differs?\..*--old/
    );
    assert.match(chinese, /工程里 dist 这份网页版.*有 1 份脚本对不上.*--old/);
    return true;
  });
  assert.equal(held.state.run.origin.id, 'cocos3');
  // Nor is one in which nobody can tell what ran.
  put({ 'world.json': { ...WORLD, build: 'dist', isScrambled: true } });
  await assert.rejects(run(given), ({ code, message, chinese }) => {
    assert.equal(code, 'AUTO_ORIGINAL');
    assert.match(message, /lies in dist was scrambled after it was made.*--old/);
    assert.match(chinese, /dist 这份网页版混淆过.*--old/);
    return true;
  });
  put({ 'world.json': { ...WORLD, notes, absent: ['/assets/shop.png'], isScrambled: true } });
  assert.equal((await run({ ...given, old: at('shop/dist') })).status, 'planned');
  for (const code of ['other-sources', 'files-absent', 'scrambled'])
    assert.equal(events.filter(one => one === code).length, 1, code);
});

test('nothing is begun with a game that has models in 3D, until somebody can do without them', async t => {
  const { at, put, calls, run } = await begin(t),
    ground = node('ground', { parts: [part('cc.MeshRenderer', {})] }),
    files = { ...made('3.8.8'), ...build('dist', {}), ...fileOf('assets/home.scene', 'scene', sceneText([ground])) },
    given = { source: at('shop'), until: 'plan', scout: false };
  put(Object.fromEntries(Object.entries(files).map(([name, content]) => [`shop/${name}`, content])));
  put({ 'world.json': { ...WORLD, build: 'dist' } });
  await assert.rejects(run(given), ({ code, message, chinese }) => {
    assert.equal(code, 'AUTO_ORIGINAL');
    assert.match(message, /models in 3D \(assets\/home\.scene\)\..*--anyway\.$/);
    assert.match(chinese, /3D 模型（在 assets\/home\.scene 里）。.*--anyway/);
    return true;
  });
  assert.deepEqual(
    [calls('study'), ...['game', 'game-migration'].map(one => fs.existsSync(at(one)))],
    [[], false, false]
  );
  assert.equal((await run({ ...given, anyway: true })).status, 'planned');
});

// Break caught: a list of servers stayed out of the new project, and lay before the agent that looked for ways all the same.
test('an agent that looks for ways gets the scripts and the data of a game, and no file that names a server', async t => {
  const { at, put, run, agent } = await begin(t),
    work = agent.run,
    files = {
      ...{ ...made('3.8.8'), ...build('dist', {}) },
      'assets/scripts/Shop.ts': 'export const price = 5;\n',
      'assets/data/levels.json': { levels: [{ moves: 20 }] },
      'assets/data/servers.json': { servers: [{ name: 'east', url: 'https://game.example.com:9000' }] },
      'assets/data/net.txt': 'host = https://game.example.com\n',
      'assets/data/net.xml': '<net><server url="https://game.example.com:9000"/></net>\n'
    };
  let given, nodes, asked;
  put(Object.fromEntries(Object.entries(files).map(([name, content]) => [`shop/${name}`, content])));
  // It has no scene and no prefab, but is told what their nodes are called.
  const button = { name: 'btnBuy', active: false, parts: [], children: [] };
  put({
    'world.json': {
      ...WORLD,
      skins: [
        {
          file: 'assets/Shop.prefab',
          kind: 'prefab',
          root: { ...button, name: 'Shop', active: true, children: [button] }
        }
      ]
    }
  });
  agent.run = task => {
    if (path.basename(task.folder) === 'scout') {
      given ??= fs.readdirSync(path.join(task.folder, 'original/assets'), { recursive: true });
      nodes ??= fs.readFileSync(path.join(task.folder, 'interfaces.txt'), 'utf8');
      asked ??= task.prompt;
    }
    return work(task);
  };
  assert.equal((await run({ source: at('shop'), until: 'plan' })).status, 'planned');
  assert.deepEqual(
    given
      .filter(one => /\.\w+$/.test(one) && !/\.meta$/.test(one))
      .map(one => path.basename(one))
      .sort(),
    ['Shop.ts', 'levels.json']
  );
  assert.equal(nodes, 'assets/Shop.prefab\n  Shop\n    btnBuy · hidden at first\n');
  assert.match(
    asked,
    /^- `original\/` is the source of the game: its code and its tables\.\n- `interfaces\.txt` has the nodes/m
  );
});

test('what stopped a migration is settled while its page stays, and the next run has the same address', async t => {
  const { at, put, options } = await begin(t),
    known = name => JSON.parse(fs.readFileSync(at('game-migration', name), 'utf8')),
    given = { ...options, out: at('game'), 'no-scout': true, until: 'plan', 'no-open': true };
  put({ 'world.json': { ...WORLD, refuses: { study: ['src/A.ts needs egret.js.', 'PORT_MODULES_MISSING'] } } });
  const ended = runAuto({ ...given, stay: true }, { command: at('command.mjs') }),
    hasFailed = () => fs.existsSync(at('game-migration/run.json')) && known('run.json').status === 'failed';
  while (!hasFailed()) await pause(20);
  assert.equal(known('run.json').title, 'old', 'it has its name before anything is known of it');
  const { url } = known('page.json'),
    { origin } = new URL(url),
    headers = { cookie: (await fetch(url)).headers.get('set-cookie').split(';')[0] },
    act = what => fetch(`${origin}/do`, { method: 'POST', headers, body: JSON.stringify({ act: what }) });
  assert.equal((await act('pause')).status, 400, 'nobody works on it');
  put({ 'world.json': WORLD });
  assert.equal((await act('retry')).status, 200);
  assert.equal((await ended).status, 'planned');
  // Nobody answers there any more. The next run does, for a page that is still open.
  const { port, key, ...rest } = known('page.json');
  assert.deepEqual([rest, `${origin}/?key=${key}`, Number(new URL(url).port)], [{}, url, port]);
  const shown = runAuto({ show: true, run: at('game-migration'), 'no-open': true });
  for (let turn = 0; turn < 100 && !(await fetch(url).catch(() => {}))?.ok; turn++) await pause(20);
  assert.equal((await act('leave')).status, 200);
  assert.equal((await shown).status, 'planned');
  // Whoever ends it instead hears once more what stopped it.
  put({ 'world.json': { ...WORLD, refuses: { study: ['It is full.', 'STUDY_OUTPUT'] } } });
  const other = runAuto({ ...given, out: at('other'), stay: true }, { command: at('command.mjs') }),
    end = assert.rejects(other, { code: 'AUTO_STEP', message: /^study: It is full\./ });
  while (!fs.existsSync(at('other-migration/page.json'))) await pause(20);
  const place = JSON.parse(fs.readFileSync(at('other-migration/page.json'), 'utf8')).url,
    cookie = (await fetch(place)).headers.get('set-cookie').split(';')[0],
    leave = () =>
      fetch(new URL('/do', place), { method: 'POST', headers: { cookie }, body: JSON.stringify({ act: 'leave' }) });
  // It hears that only once it has stopped.
  while (JSON.parse(fs.readFileSync(at('other-migration/run.json'), 'utf8')).status !== 'failed') await pause(20);
  assert.equal((await leave()).status, 200);
  await end;
});

// Break caught: the tools came first, and after 300 MB it said that there is nobody here to write the game.
test('whoever has nobody who can write hears it before anything is fetched', async t => {
  const { at, run, events } = await begin(t),
    asked = [],
    registry = http
      .createServer((request, response) => {
        asked.push(request.url);
        response.writeHead(404).end();
      })
      .listen(0, '127.0.0.1');
  await once(registry, 'listening');
  const given = {
      EGRET_MIGRATE_HOME: at('home'),
      EGRET_MIGRATE_CODEX: at('codex'),
      EGRET_MIGRATE_TYPESCRIPT: '',
      npm_config_registry: `http://127.0.0.1:${registry.address().port}/`
    },
    before = Object.fromEntries(Object.keys(given).map(name => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(before))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    registry.close();
  });
  Object.assign(process.env, given);
  await assert.rejects(run({ agent: ['codex'], typescript: undefined, engine: undefined }), { code: 'AUTO_AGENT' });
  assert.deepEqual([events.includes('installing'), asked], [false, []]);
});

test('nobody reads once more what the owner is told when no second agent is wanted', async t => {
  const { run, agent } = await begin(t),
    work = agent.run,
    read = [];
  agent.run = task => {
    if (path.basename(task.folder) === 'game') {
      read.push(task.prompt);
      return { text: '{}' };
    }
    return { text: `${work(task).text}\nDECISION: The boat waits where it waited before.` };
  };
  assert.equal((await run()).status, 'finished');
  assert.deepEqual(read, []);
  assert.equal((await run({ judge: true })).status, 'finished');
  assert.equal(read.length, 1);
  assert.match(read[0], /The boat waits where it waited before\./);
});

// Break caught: its owner tried the game, and changed a line, while the end of the migration was checked. That was kept as
// a change of the tool, and the next agent put the original back. And where the allowance of the only agent was used up by
// then, there was no report and no folder for a web site until hours later.
test('what the owner changes while the end is checked is theirs, and the end comes without an agent as well', async t => {
  const { at, put, run, held, events, agent } = await begin(t),
    work = agent.run,
    known = () => JSON.parse(fs.readFileSync(at('game-migration/run.json'), 'utf8')),
    kept = file =>
      execFileSync('git', ['log', '-1', '--format=%s', '--', file], { cwd: at('game'), encoding: 'utf8' }).trim();
  let answer;
  agent.run = task =>
    path.basename(task.folder) === 'game'
      ? answer(task)
      : { text: `${work(task).text}\nDECISION: The boat waits where it waited before.` };
  assert.equal((await run()).status, 'finished');

  answer = () => {
    put({ 'game/src/a/A.ts': 'export const mine = 1;\n' });
    return { text: '{}' };
  };
  assert.equal((await run({ judge: true })).status, 'finished');
  assert.deepEqual([known().byHand, kept('src/a/A.ts')], [['src/a/A.ts'], 'Changes made by hand']);
  assert.equal(events.filter(one => one === 'by-hand').length, 1);

  let asked = 0;
  answer = () => {
    asked++;
    throw new Error('You have hit your usage limit');
  };
  rm(at('game-migration/report.html'));
  // Nobody here waits as long as it does.
  const waking = setInterval(() => held.wake(), 20),
    third = await run({ judge: true });
  clearInterval(waking);
  assert.deepEqual([third.status, asked, events.includes('not-checked')], ['finished', 2, true]);
  assert.ok(fs.existsSync(at('game-migration/report.html')));

  // What they took as it is on the page is written into the ledger by the tool, and that is no change of theirs.
  answer = () => ({ text: '{}' });
  put({
    'game-migration/run.json': { ...known(), byHand: undefined, accepted: { '01: home': 'The moon is larger.' } }
  });
  assert.equal((await run({ judge: true })).status, 'finished');
  assert.deepEqual(JSON.parse(fs.readFileSync(at('game/design/ledger.json'), 'utf8')).differences, {
    '01: home': 'The moon is larger.'
  });
  assert.equal(known().byHand, undefined);
  assert.notEqual(kept('design/ledger.json'), 'Changes made by hand');
});

// Break caught: whoever ran the same command once more read that the game had been changed today, though nothing had been.
test('the day on which a game was done stays, and that it was changed later is told only where it was', async t => {
  const { at, put, run } = await begin(t),
    file = at('game-migration/run.json'),
    known = () => JSON.parse(fs.readFileSync(file, 'utf8')),
    days = () => [known().firstDone, known().changedAt];
  await run();
  const [done] = days();
  assert.ok(done);
  await run();
  assert.deepEqual(days(), [done, undefined]);
  // A version that did not note it noted when it ended.
  const { firstDone: _, ...earlier } = known(),
    ended = '2026-12-01T01:00:00.000Z';
  put({ 'game-migration/run.json': { ...earlier, ended } });
  await run();
  assert.deepEqual(days(), [ended, undefined]);
  // Egret Wing notes the time in a project that somebody only looks at.
  put({
    'game/wing.project.json': {
      ...JSON.parse(fs.readFileSync(at('game/wing.project.json'), 'utf8')),
      updatedAt: '2027-01-01T01:00:00.000Z'
    }
  });
  await run();
  assert.deepEqual(days(), [ended, undefined]);
  put({ 'game/src/a/A.ts': 'export const mine = 1;\n' });
  await run();
  const [, changed] = days();
  assert.ok(changed > done);
  await run();
  assert.deepEqual(days(), [ended, changed]);
  // A new name is a change as well, though no agent has a part in it.
  await run({ title: 'Boats' });
  assert.ok(days()[1] > changed);
});

// Break caught: an agent had written the whole game, and another one did the last wish. The report knew only that one.
test('whoever worked on a game stays known, and goes on counting where they come back', async t => {
  const { at, run, held, agent } = await begin(t),
    turnsOf = () => {
      const { agents, earlier = [] } = held.state.run;
      return [agents, earlier].map(all => all.map(one => [one.name, one.turns]));
    };
  await run();
  const [[[, turns]]] = turnsOf();
  assert.ok(turns > 0);
  fs.writeFileSync(at('other.mjs'), "export { default } from './agent.mjs';\nexport const name = 'Other';\n");
  await run({ agent: [at('other.mjs')] });
  assert.deepEqual(turnsOf(), [[['Other', 0]], [['agent', turns]]]);
  agent.run = () => ({ text: '{}' });
  await run({ agent: [at('other.mjs')], judge: true, note: undefined });
  await run();
  const [[mine], [other]] = turnsOf();
  assert.deepEqual([mine, other?.[0] ?? 'Other'], [['agent', turns], 'Other']);
});

test('steps that an agent wrote badly are told to it, and end nothing', async t => {
  const { run, held, agent } = await begin(t),
    work = agent.run;
  agent.run = task => {
    if (path.basename(task.folder) === 'scout' && !held.asked.length) {
      fs.writeFileSync(path.join(task.folder, 'far.mjs'), '');
      fs.writeFileSync(path.join(task.folder, 'steps/x-far.mjs'), `import '../far.mjs';\n${STEPS}`);
    }
    return work(task);
  };
  assert.equal((await run({ until: 'plan' })).status, 'planned');
  assert.match(held.asked[1], /x-far: .* Steps can only read the folder they lie in/);
});

test('a pause holds before the next step from the very beginning', async t => {
  const { calls, run, held } = await begin(t),
    act = name => doAct(held.state, name, {}, { wake: held.wake, stop() {} }),
    ended = run(
      { until: 'plan' },
      {
        begun(state, wake) {
          Object.assign(held, { state, wake });
          act('pause');
        }
      }
    );
  await pause(400);
  assert.deepEqual(calls('study'), []);
  act('continue');
  assert.equal((await ended).status, 'planned');
});

// Break caught: a mini game and many phones draw with WebGL 2, and nothing had ever been compared with it.
test('the screen of a phone is drawn with WebGL 2, unless somebody named one way to draw', async t => {
  for (const [backend, others, phone] of [
    [undefined, undefined, 'webgl2'],
    ['webgpu', 'webgpu', 'webgpu']
  ]) {
    const { calls, run, held } = await begin(t);
    assert.equal((await run({ ...(backend && { backend }), density: 2 })).status, 'finished');
    const looks = new Map(calls('review').map(one => [one.out.replace(/-\d+$/, ''), one]));
    assert.deepEqual(
      ['window-long', 'window-phone', 'window-last'].map(id => [looks.get(id).backend, looks.get(id).density]),
      [
        [others, '2'],
        [phone, '3'],
        [others, '2']
      ]
    );
    // Both windows have the same shape, so one of them is enough to show what happens when it is turned.
    assert.deepEqual(
      calls('review')
        .filter(one => one.turned)
        .map(one => one.out),
      ['window-long-1']
    );
    assert.equal(
      held.state.run.jobs.find(one => one.id === 'window-phone').drew,
      phone === 'webgl2' ? 'WebGL 2' : 'WebGPU'
    );
  }
});

// Break caught: where not even the original got past its first screen in the window that lay on its side, nothing was
// compared in a longer one at all, and the migration waited for its owner, who could do nothing about it.
test('a window that cannot lie on its side is compared upright from the start', async t => {
  const { at, put, calls, run, held, events } = await begin(t),
    whole = fs.readFileSync(at('command.mjs'), 'utf8'),
    whole2 = whole.replace(
      '...{ failures: { old: [], new: [] }',
      `...{ failures: args.includes('--turned')
        ? { old: ways.map(way => (ways.length > 1 ? way + ': ' : '') + 'Error: Nothing on the stage shows "Start".'), new: [] }
        : { old: [], new: [] }`
    );
  assert.notEqual(whole, whole2);
  put({ 'command.mjs': whole2 });
  assert.equal((await run()).status, 'finished');
  const looks = calls('review').filter(one => one.out.startsWith('window-long')),
    job = held.state.run.jobs.find(one => one.id === 'window-long');
  assert.deepEqual(
    looks.map(one => Boolean(one.turned)),
    [true, false]
  );
  assert.deepEqual(looks[0].ways, looks[1].ways);
  assert.deepEqual([job.status, job.turned, job.leftOut], ['done', undefined, undefined]);
  assert.ok(events.includes('stands'));
  // The report says of no window that it was turned.
  assert.match(fs.readFileSync(at('game-migration/report.html'), 'utf8'), /No window was turned or pulled/);
});

test('steps that come before the last look are a part of it', async t => {
  const { at, put, calls, run, agent } = await begin(t),
    work = agent.run;
  await run({ until: 'plan' });
  put({ 'late.mjs': STEPS, 'world.json': { ...WORLD, differs: { late: [0, 1] } } });
  // Mending what they show takes longer than all else that the last look waits for.
  agent.run = async task => {
    if (path.basename(task.folder) === 'way-late') await pause(2000);
    return work(task);
  };
  assert.equal((await run({ steps: [at('late.mjs')] })).status, 'finished');
  const played = calls('review'),
    ways = played.map(one => one.ways);
  assert.deepEqual([ways.length, ways.at(-1)], [8, ['01', 'x-more', 'x-shop', 'late']]);
  // What every comparison would find again is looked at in the first one and in the last one.
  assert.deepEqual(
    played.filter(one => one.shaders).map(one => one.ways),
    [['01'], ways.at(-1)]
  );
});

test('what goes wrong on the way is made good, and what is wanted later is done and looked at', async t => {
  const { at, put, calls, run, held, events, agent, options } = await begin(t),
    work = agent.run,
    lost = [];
  let mends = 0;
  agent.run = async task => {
    const id = path.basename(task.folder),
      { run: now, folder } = held.state;
    // Egret Wing ends while a piece is written.
    if (id === 'common') process.kill(Number(fs.readFileSync(at('game-migration/wing/pid'), 'utf8')));
    // The first report is long gone, but for what the album shows of it.
    if (id === 'window-last' && ++mends === 4)
      lost.push(
        ...Object.values(now.screens)
          .flatMap(one => [one.old, one.new])
          .filter(one => one && !fs.existsSync(path.join(folder, one)))
      );
    return work(task);
  };
  // Alone and in two other windows it is right. In the last look at everything it takes four turns to mend.
  put({ 'world.json': { ...WORLD, differs: { 'x-more': [3, 4] } }, 'game-web/photo.txt': 'mine' });
  const first = await run();
  assert.equal(first.status, 'finished');
  assert.ok(events.includes('wing-again'));
  // Somebody has something else where the folder for a web server goes. The migration is done all the same.
  assert.deepEqual([first.web, events.includes('no-web')], [undefined, true]);
  assert.deepEqual(fs.readdirSync(at('game-web')), ['photo.txt']);
  rm(at('game-web'));
  assert.deepEqual([mends, lost], [4, []]);
  // The project keeps the course of every way in the usual window, as the last look found it.
  const courses = JSON.parse(fs.readFileSync(at('game/design/courses.json'), 'utf8'));
  for (const way of ['01', 'x-more', 'x-shop']) assert.match(courses[way].steps, /^window-last-\d$/);
  assert.deepEqual([courses['way-01-1']?.steps, courses['window-long-1']], ['way-01-1', undefined]);

  // Steps that come late are played like the others, and in the last look at everything.
  const played = calls('review').length;
  put({ 'late.mjs': STEPS });
  const second = await run({ steps: [at('late.mjs')] });
  assert.deepEqual([second.ways.done, second.web], [7, at('game-web')]);
  assert.deepEqual(
    calls('review')
      .slice(played)
      .map(one => one.ways),
    [['late'], ['01', 'x-more', 'x-shop', 'late']]
  );

  // Whoever still looks through it wants something. Then nobody does, and it is over.
  // A resumed run can still show the previous 'finished' state until its first new report.
  const stopping = new AbortController(),
    ready = Promise.withResolvers(),
    changed = Promise.withResolvers();
  held.ends = [];
  const ended = run(
    {},
    {
      signal: stopping.signal,
      stay: true,
      ended(report) {
        held.ends.push(report.status);
        (held.ends.length === 1 ? ready : changed).resolve();
      }
    }
  );
  try {
    await Promise.race([ready.promise, ended]);
    doAct(held.state, 'note', { text: 'Make the boat blue.' }, { wake: held.wake, stop() {} });
    await Promise.race([changed.promise, ended]);
    const wish = held.state.run.jobs.at(-1);
    assert.deepEqual([wish.asked, wish.status, wish.met], ['Make the boat blue.', 'done', true]);
    assert.deepEqual(calls('review').at(-1).ways, ['01', 'x-more', 'x-shop', 'late'], 'it may have broken something');
    // Whoever sits at the terminal hears each time how it ended, and not only once they close the page.
    assert.deepEqual(held.ends, ['finished', 'finished']);
  } finally {
    stopping.abort(new Error('stopped'));
    await ended;
  }
  assert.equal((await ended).status, 'finished');

  // What the terminal is told is done as well.
  agent.run = ({ folder }) => {
    fs.writeFileSync(path.join(folder, 'src/a/A.ts'), 'export const done = "red";\n');
    return { text: '' };
  };
  const said = await runAuto(
    { ...options, out: at('game'), note: ['And the sail red.'], 'no-open': true },
    { command: at('command.mjs') }
  );
  assert.equal(said.status, 'finished');
  const red = JSON.parse(fs.readFileSync(at('game-migration/run.json'), 'utf8')).jobs.at(-1);
  assert.deepEqual([red.asked, red.status], ['And the sail red.', 'done']);
});

test('one script among ten that a build does not have is told, and stops nothing', async t => {
  const { at, put, run, events } = await begin(t),
    notes = [{ path: 'assets/scripts/Shop.ts', message: 'The build does not have this script.' }],
    more = Array.from({ length: 6 }, (_, n) => file(`more/M${n}`, { steps: ['01'] })),
    files = [...WORLD.plan.files, ...more];
  put(
    Object.fromEntries(
      Object.entries({ ...made('3.8.8'), ...build('dist', {}) }).map(([name, content]) => [`shop/${name}`, content])
    )
  );
  const given = { source: at('shop'), until: 'plan', scout: false };
  put({ 'world.json': { ...WORLD, plan: { files: files.slice(1) }, notes, build: 'dist' } });
  await assert.rejects(run(given), { code: 'AUTO_ORIGINAL' });
  put({ 'world.json': { ...WORLD, plan: { files }, notes, build: 'dist' } });
  assert.equal((await run(given)).status, 'planned');
  assert.equal(events.filter(one => one === 'other-sources').length, 1);
});
