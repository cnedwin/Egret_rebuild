// SPDX-License-Identifier: Apache-2.0
// What the owner of a game changed, said and chose, while `egret-migrate auto` writes the game and long after that: it
// stays, somebody does it, and what did not come of it is told. The agent is a function here. Egret Wing, the browser and
// the commands that study and compare both games are stand-ins.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { doAct } from '../../tools/egret-migrate/auto/acts.mjs';
import { lastLines, placeOf, runAuto } from '../../tools/egret-migrate/auto/command.mjs';
import { beginVersions, git, headOf, keep } from '../../tools/egret-migrate/auto/git.mjs';
import { handOver } from '../../tools/egret-migrate/auto/handover.mjs';
import { acceptedIn, edgeOf, takeByHand, workThrough, writeParts } from '../../tools/egret-migrate/auto/jobs.mjs';
import { planWork } from '../../tools/egret-migrate/auto/plan.mjs';
import { linesOf } from '../../tools/egret-migrate/auto/prompts.mjs';
import { autoMigrate } from '../../tools/egret-migrate/auto/run.mjs';
import { quotedPlace } from '../../tools/egret-migrate/auto/say.mjs';
import { serveRun } from '../../tools/egret-migrate/auto/server.mjs';
import { openState } from '../../tools/egret-migrate/auto/state.mjs';
import { outcomeOf, outdatedIn, wordsOf } from '../../tools/egret-migrate/auto/words.mjs';
import { rm } from '../../tools/egret-migrate/files.mjs';

function put(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
}
function folder(t, files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-owner-')));
  // Git may still tidy up in there.
  t.after(() => rm(dir));
  put(dir, files);
  return dir;
}
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8'),
  json = (dir, name) => JSON.parse(read(dir, name)),
  nobody = { wake() {}, stop() {} },
  /** The files of the owner that an agent hears of. */
  byHandIn = prompt => /What I changed in them stays, whatever the original does: (.*)/.exec(prompt)?.[1];

const BOAT = 'src/a/A.ts',
  file = (name, kinds, more) => ({
    ...{ source: `src/${name}.ts`, original: `design/original/src/${name}.ts`, place: `src/${name}.ts` },
    ...{ kinds, classes: [path.basename(name)], units: [`src/${name}.ts`], lines: 800, things: 1, extends: [] },
    ...{ uses: [], skins: [], steps: ['01'], ...more }
  }),
  /** An old game of two files. Nobody found a way through it, so nothing is compared until somebody writes one. */
  WORLD = {
    plan: { files: [file('Main', ['entry'], { uses: [BOAT] }), file('a/A', ['view'], { skins: ['src/skins/A.ts'] })] },
    ...{ ways: [], reaches: {} }
  };

/** What an agent does that does its work: the files of its piece with their ledger, or else another boat. */
function work({ folder: place }) {
  const piece = json(place, 'design/pieces.json').find(one => one.id === path.basename(place));
  for (const name of piece?.places ?? [BOAT]) put(place, { [name]: `export const by = '${path.basename(place)}';\n` });
  const ledger = json(place, 'design/work/ledger.json');
  for (const [at, entry] of Object.entries(ledger.units))
    for (const one of [entry, ...Object.values(entry.does)]) Object.assign(one, { at, status: 'done' });
  put(place, { 'design/work/ledger.json': ledger });
  return { text: '' };
}

/** A folder with the old game, the tools that move it, and an agent. `run` is the whole migration, or what is left of it. */
async function begin(t, files = WORLD.plan.files) {
  const dir = folder(t),
    at = (...names) => path.join(dir, ...names);
  for (const name of ['command', 'wing', 'zip', 'agent', 'playwright'])
    fs.copyFileSync(new URL(`../fixtures/migrate-auto/${name}.mjs`, import.meta.url), at(`${name}.mjs`));
  put(dir, {
    ...{ 'old/egretProperties.json': '{}', 'old/src/Main.ts': '', 'engine.mjs': '', 'esbuild.js': '' },
    ...{ 'ts/package.json': { name: 'typescript', version: '5.9.3' }, 'ts/typescript.js': '', 'ts/tsc.js': '' },
    'world.json': { ...WORLD, plan: { files } },
    // Like the real one, it notes in the project which engine was chosen, and none for the one that it takes by itself.
    'wing.mjs': read(dir, 'wing.mjs').replace(
      'if (folderPath) {',
      `if (folderPath) globalThis.held = path.join(folderPath, 'wing.project.json');
    if (engine) fs.writeFileSync(held, JSON.stringify({ ...JSON.parse(fs.readFileSync(held, 'utf8')),
      engine: engine === 'default' ? undefined : engine }));
    if (folderPath) {`
    )
  });
  const { agent } = await import(pathToFileURL(at('agent.mjs')).href),
    options = {
      ...{ source: at('old'), out: at('game'), language: 'en', agent: [at('agent.mjs')], judge: false },
      ...{ typescript: at('ts/typescript.js'), engine: at('engine.mjs'), esbuild: at('esbuild.js') },
      ...{ playwright: at('playwright.mjs'), wing: at('wing.mjs') }
    };
  agent.run = work;
  return {
    ...{ dir, at, agent, options, known: () => json(dir, 'game-migration/run.json') },
    run: (more = {}, begun = () => {}) =>
      autoMigrate({ ...options, ...more }, { command: at('command.mjs'), begun: async state => begun(state) })
  };
}

test('a resumed project follows its own engine choice, including a reset to the Wing default', async t => {
  const { at, run, known } = await begin(t),
    project = at('game'),
    resume = () => run({ until: 'plan' });
  await resume();
  const before = { ...json(project, 'wing.project.json'), engineVersion: '7.6.0' };
  put(project, { 'wing.project.json': { ...before, engine: '7.6.0' } });
  assert.equal((await resume()).engine, '7.6.0');
  assert.equal(known().engine, '7.6.0');
  put(project, { 'wing.project.json': { ...before, engine: 'builtin' } });
  assert.equal((await resume()).engine, 'builtin');
  // Wing removes the choice when the owner selects the default. The original engineVersion remains.
  put(project, { 'wing.project.json': before });
  assert.equal((await resume()).engine, 'default');
  assert.deepEqual(json(project, 'wing.project.json'), before);
});

test('what the owner changed by hand stays through every later run, and is told as theirs', async t => {
  const { dir, at, agent, run, known } = await begin(t, [file('Main', ['entry'])]),
    project = at('game'),
    filesOf = async words =>
      (await git(project, ['log', '-1', '--format=', '--name-only', `--grep=${words}`])).trim().split('\n'),
    owned = ['src/Gift.ts', 'src/Main.ts', BOAT, 'wing.project.json'],
    told = [];
  // Whoever looks through the plan may change something before anybody writes.
  await run({ until: 'plan' });
  put(project, { 'src/Gift.ts': 'export const gift = 1;\n' });
  await keep(project, 'A gift');
  assert.equal((await run()).pieces.done, 1);
  assert.deepEqual(known().byHand, ['src/Gift.ts']);
  assert.equal(json(project, 'wing.project.json').engine, undefined, 'nobody chose one');

  // Some of it is a version of the owner, and some is none yet.
  put(project, { [BOAT]: 'export const boat = "mine";\n' });
  await keep(project, 'A larger boat');
  put(project, {
    'src/Main.ts': 'export const main = "mine";\n',
    'wing.project.json': { ...json(project, 'wing.project.json'), title: 'Little Boat', engine: '7.7.0' }
  });
  put(dir, { 'game-web/index.html': '<script src="statistics.js"></script>' });
  const report = await run();
  assert.deepEqual(known().byHand, owned);
  assert.deepEqual(await filesOf('Changes made by hand'), ['src/Main.ts', 'wing.project.json']);
  assert.equal(known().title, 'Little Boat');
  assert.equal(read(dir, 'game-migration/events.jsonl').match(/"code":"by-hand"/g).length, 2);
  // The folder for a web server is made anew each time, so its owner hears what was theirs in it.
  assert.deepEqual(report.overwritten, ['index.html']);
  for (const text of [
    lastLines('auto', report, { chinese: false, isPerson: true }).join('\n'),
    read(dir, 'game-migration/report.html')
  ])
    assert.match(text, /You had changed these files there, and they are new now\.[^\n]*: index\.html/);

  // A wish, a new name and a way through the game come together, over another change that is no version yet.
  put(project, { 'src/Main.ts': 'export const main = "mine again";\n' });
  put(dir, { 'late.mjs': 'export default async game => game.step(1);\n' });
  agent.run = task => (told.push(byHandIn(task.prompt)), work(task));
  const last = await run({ steps: [at('late.mjs')], title: 'Lantern Quay' }, state =>
    doAct(state, 'note', { text: 'Make the boat blue.' }, nobody)
  );
  assert.deepEqual([last.status, last.overwritten], ['finished', undefined]);
  // What a whole game costs is said while one is written. After that only what is asked for is paid.
  const begins = read(dir, 'game-migration/events.jsonl')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line))
    .filter(one => one.code === 'writers');
  assert.deepEqual([begins[0].small, begins.at(-1).small], [undefined, true]);
  assert.deepEqual([told, known().byHand], [[owned.join(', ')], owned]);
  assert.deepEqual(await filesOf('More ways through the game'), ['design/steps/late.mjs']);
  assert.equal(read(project, 'src/Main.ts'), 'export const main = "mine again";\n');
  const { title, engine } = json(project, 'wing.project.json');
  assert.deepEqual([title, engine, known().title], ['Lantern Quay', '7.7.0', 'Lantern Quay']);
  // It was the tool that wrote this name, and the next run knows.
  const next = { ...known(), byHand: undefined };
  await takeByHand({ run: next, change: edit => edit(next), note() {} }, project, false);
  assert.equal(next.byHand, undefined);
});

test('the same command asks for the same thing once, however often it is stopped', async t => {
  const { dir, at, agent, options, known } = await begin(t),
    ask = (more = {}) =>
      runAuto(
        { ...options, note: ['Make the boat bigger.'], 'no-open': true, ...more },
        { command: at('command.mjs') }
      ),
    wishes = () => known().jobs.flatMap(({ id, asked, status }) => (asked ? [[id, status]] : [])),
    /** Presses something on the page of the run. */
    press = async what => {
      const { url } = json(dir, 'game-migration/page.json'),
        headers = { cookie: (await fetch(url)).headers.get('set-cookie').split(';')[0] };
      await fetch(new URL('/do', url), { method: 'POST', headers, body: JSON.stringify({ act: what }) });
    },
    /** Runs the command until the agent has a turn on this job, and stops it there. */
    stopAt = async id => {
      agent.run = async task => {
        if (path.basename(task.folder) !== id) return work(task);
        await press('stop');
        throw new Error('It was stopped.');
      };
      assert.equal((await ask()).status, 'stopped');
      agent.run = work;
    };
  // One part is written then, and whoever writes the other one hears it. So it takes nobody else.
  await stopAt('a');
  assert.equal((await ask()).pieces.done, 2);
  assert.deepEqual([known().notes.length, wishes()], [1, []]);
  // All was done, so whoever says it again wants it once more.
  await stopAt('wish-1');
  agent.run = async task => (await press('leave'), work(task));
  const said = t.mock.method(process.stderr, 'write', () => true);
  await ask({ stay: true });
  said.mock.restore();
  assert.deepEqual(wishes(), [['wish-1', 'done']]);
  // The command alone would do nothing.
  assert.match(said.mock.calls.map(one => one.arguments[0]).join(''), /^That is all\. .* --note /m);
});

test('a project that came into a larger repository is told so, and nothing is kept there', async t => {
  const { dir, at, run, known } = await begin(t);
  await run({ until: 'plan' });
  // With a repository of its own the larger one would not take in its files.
  rm(at('game/.git'));
  put(dir, { 'server/pay.js': 'done' });
  await beginVersions(dir, 'All of the company');
  put(dir, { 'server/pay.js': 'half', 'server/secret.env': 'secret' });
  const stand = async () => [await headOf(dir), await git(dir, ['status', '--porcelain', '--', 'server', 'game'])],
    before = await stand();
  await assert.rejects(run(), ({ code, message, chinese }) => {
    assert.equal(code, 'AUTO_GIT');
    assert.ok([message, chinese].every(words => words.startsWith(at('game'))));
    assert.match(message, /belongs to the repository .*Nothing was changed\./);
    return true;
  });
  assert.deepEqual(await stand(), before);
  assert.equal(known().status, 'planned');
  for (const name of ['game/.git', 'game-migration/running.json']) assert.equal(fs.existsSync(at(name)), false, name);
});

/**
 * The same game once both of its parts are written, in a project with versions. `way` says how its way stands. `go` works
 * until nothing is left to do: `run` is a turn of the agent, and `differs` names the screens that are different, one
 * comparison after another.
 */
async function writtenGame(t, way = 'done') {
  const dir = folder(t),
    project = path.join(dir, 'game'),
    does = [{ id: '1 rule', what: 'does it', ran: true }],
    units = WORLD.plan.files.map(({ source, kinds, classes }) => ({
      ...{ id: source, file: source, kind: kinds[0], class: classes[0], skins: [], does }
    })),
    pieces = planWork(WORLD.plan).map(one => ({ ...one, status: 'done', joined: true, turns: 1, looks: 0 })),
    blank = { units, skins: [] },
    entry = at => ({ at, status: 'done', does: { '1 rule': { at, status: 'done' } } });
  put(dir, {
    'ts/typescript.js': '',
    // A compiler of its own kind: every file with WRONG in it is a type error.
    'ts/tsc.js': `const { readFileSync } = require('fs');
if (readFileSync('${BOAT}', 'utf8').includes('WRONG')) { console.log('${BOAT}(1,1): error TS1: WRONG'); process.exit(2); }`
  });
  put(project, {
    'wing.project.json': { id: 'game' },
    'design/ledger.json': {
      about: '',
      differences: {},
      units: Object.fromEntries(units.map(({ id }) => [id, entry(id)]))
    },
    ...{ 'src/Main.ts': 'export const main = 1;\n', [BOAT]: 'export const boat = 1;\n', '.gitignore': 'types/\n' }
  });
  writeParts(project, pieces);
  await beginVersions(project, 'Begin');
  const state = openState(path.join(dir, 'run'), {
      ...{
        title: 'Game',
        engine: '7.7.0',
        tool: '1.7.1',
        options: { language: 'en' },
        study: { place: 'study' },
        stages: []
      },
      ...{ agents: [{ name: 'One' }], usage: { turns: 0 }, notes: [], questions: [], decisions: [], unreachable: [] },
      jobs: [
        ...pieces,
        {
          ...{ id: 'way-01', kind: 'walk', names: ['01'], needs: pieces.map(one => one.id), steps: ['01.mjs'] },
          ...{ units: units.map(one => one.id), places: [], skins: [], files: [], free: true, status: way, turns: 0 }
        }
      ]
    }),
    { run } = state;
  t.after(() => state.close());
  let plays = 0;
  return {
    ...{ project, state, run, jobOf: id => run.jobs.find(one => one.id === id) },
    act: (what, body) => doAct(state, what, body, nobody),
    hand: () => handOver(state, { project, blank, language: 'en' }),
    go: (turn, differs = []) =>
      workThrough(state, {
        ...{ project, blank, work: path.join(dir, 'work'), typescript: path.join(dir, 'ts/typescript.js') },
        ...{ agents: [{ kind: 'module', name: 'One', run: turn }], workers: 2, language: 'English', judge: false },
        ...{ screensOf: () => [], rest: () => new Promise(done => setTimeout(done, 20)) },
        async play() {
          const wrong = differs[plays++] ?? [],
            out = path.join(state.folder, `reviews/${plays}`),
            list = ['home', 'shop'].map(name => ({
              ...{ name: `01: ${name}`, steps: '01', file: name, share: 0.5 },
              status: wrong.includes(name) ? 'different' : 'same'
            }));
          put(out, { 'review.txt': list.map(one => `# ${one.name}: ${one.status}\n`).join('\n') });
          return {
            screens: { same: 2 - wrong.length, close: 0, different: wrong.length, missing: 0, explained: 0, list },
            ...{ sounds: { status: 'same', notes: [] }, failures: { old: [], new: [] }, errors: { old: [], new: [] } },
            ...{ ledger: { unfinished: [] }, out, version: await headOf(project) }
          };
        }
      })
  };
}

test('whatever the owner changes while agents work is told to the next one, and what the tool wrote is not', async t => {
  const { project, run, go } = await writtenGame(t, 'waiting'),
    told = [];
  put(project, { 'src/Main.ts': 'export const main = "mine";\n' });
  await go(
    async ({ folder: place, prompt }) => {
      told.push(byHandIn(prompt));
      put(place, { [BOAT]: `export const boat = ${told.length + 1};\n` });
      if (told.length > 1) return { text: '' };
      put(project, { 'src/Gift.ts': 'export const gift = 1;\n' });
      await keep(project, 'A gift');
      return { text: '' };
    },
    [['home'], ['home']]
  );
  assert.deepEqual(told, ['src/Main.ts', 'src/Main.ts, src/Gift.ts']);
  assert.deepEqual(run.byHand, ['src/Main.ts', 'src/Gift.ts']);
  assert.equal(read(project, 'src/Main.ts'), 'export const main = "mine";\n');
  assert.equal(read(project, BOAT), 'export const boat = 3;\n');
});

// Break caught: whoever had changed a word themselves saw the old pictures and numbers, and nothing said of when they were.
test('what the owner changed after all was compared makes the pictures those of an earlier version', async t => {
  const project = path.join(folder(t), 'game'),
    hour = 3_600_000,
    whole = { whole: true, status: 'done', since: Date.now() - hour },
    run = { jobs: [whole] },
    take = async files => {
      put(project, files);
      await takeByHand({ run, change: edit => edit(run), note() {} }, project, false);
      return outdatedIn(run);
    };
  put(project, { 'src/a.ts': '1', 'docs/map.md': '1' });
  await beginVersions(project, 'Begin');
  assert.equal(await take({}), undefined);
  const first = run.keptAt;
  // What no player sees changes no picture.
  assert.equal(await take({ 'docs/map.md': '2' }), undefined);
  assert.deepEqual(await take({ 'src/a.ts': '2' }), { version: run.outdated.version, last: whole.since });
  const { version } = run.outdated;
  assert.notEqual(version, first, 'the notes were kept in between');
  assert.match(await git(project, ['show', `${version}:src/a.ts`]), /^1/);
  // One change after another counts from the version that was compared.
  assert.deepEqual(await take({ 'src/a.ts': '3' }), { version, last: whole.since });
  whole.since = Date.now() + hour;
  assert.equal(outdatedIn(run), undefined);
});

test('the edge between both pictures lies just before what differs most', () => {
  const place = (at, status = 'different', more) => ({ at, status, ...more }),
    edge = (regions, words) => edgeOf({ regions, words }, '640x1136@1')?.toFixed(3);
  assert.equal(edge([place([320, 40, 90, 30]), place([64, 500, 20, 20])]), '0.460');
  // What moves by itself is no difference, as long as there is one.
  assert.equal(edge([place([320, 40, 90, 30], 'close'), place([128, 500, 20, 20])]), '0.160');
  assert.equal(edge([place([320, 40, 90, 30], 'close')]), '0.460');
  assert.equal(edge([place([0, 40, 90, 30])]), '0.060', 'somebody has to get hold of it');
  assert.equal(edge([], [{ at: [600, 40] }]), '0.897');
  assert.equal(edge([place([112, 252, 420, 77])]), '0.135', 'the title of a game');
  // Of a whole screen half is as good as any other part, and of what agrees too.
  assert.deepEqual([edge([place([0, 0, 640, 1136])]), edge([]), edgeOf({})], [undefined, undefined, undefined]);
});

test('the time that Egret Wing notes in a project is nobody’s change, and all else in there is the owner’s', async t => {
  const project = path.join(folder(t), 'game'),
    events = [],
    // An earlier version of the tool did not say how it left the project.
    run = {},
    take = async files => {
      put(project, files);
      await takeByHand({ run, change: edit => edit(run), note: code => events.push(code) }, project, false);
      return [run.byHand, events.length];
    },
    wings = more => ({ 'wing.project.json': { id: 'game', ...more } });
  put(project, { ...wings({ updatedAt: '1' }), 'src/a.ts': '1', 'src/b.ts': '1' });
  await beginVersions(project, 'Begin');
  assert.deepEqual(await take({ ...wings({ updatedAt: '2' }), 'src/a.ts': '2' }), [['src/a.ts'], 1]);
  assert.deepEqual(await take(wings({ updatedAt: '3' })), [['src/a.ts'], 1]);
  assert.equal(json(project, 'wing.project.json').updatedAt, '1');
  assert.deepEqual(await take(wings({ updatedAt: '4', roadmap: ['A shop'] })), [['src/a.ts', 'wing.project.json'], 2]);
});

test('a part that the owner added and what they wrote into the map outlast every hand-over', async t => {
  const { project, hand } = await writtenGame(t),
    index = 'src/parts/index.ts';
  await hand();
  const parts = `${read(project, index)}// And the mail: ./mail.ts\n`,
    map = read(project, 'docs/map.md');
  put(project, { [index]: parts, 'docs/map.md': `The mail is ours.\n\n${map}\nAsk Li about the prices.\n` });
  await hand();
  assert.equal(read(project, index), parts);
  assert.equal(read(project, 'docs/map.md'), `The mail is ours.\n\n${map}\nAsk Li about the prices.\n`);
  // They may have another name for that folder by now.
  fs.renameSync(path.join(project, 'src/parts'), path.join(project, 'src/areas'));
  await hand();
  assert.equal(fs.existsSync(path.join(project, 'src/parts')), false);
});

test('a decision that is taken back, an answer and a word with another try reach somebody who acts on them', () => {
  const [hears, begins, another] = ['hears it', 'begins anew with it', 'another one does it'];
  for (const [kind, status, expected] of [
    // Whoever writes a part has a turn yet, and hears it there.
    ...['waiting', 'writing', 'checking', 'judged', 'joining'].map(one => ['feature', one, hears]),
    ['feature', 'aside', begins],
    ['feature', 'done', another],
    // Both games may agree the next time, and then nobody has a turn on the way any more.
    ...['waiting', 'queued', 'playing', 'mending', 'done', 'aside'].map(one => ['walk', one, another])
  ])
    for (const what of ['undo', 'answer', ...(status === 'aside' ? ['again'] : [])]) {
      const job = { ...{ id: 'x', kind, status, names: ['01'], steps: ['01.mjs'], units: [], needs: ['a'] }, turns: 1 },
        run = { options: { language: 'en' }, jobs: [job], notes: [], questions: [{ job: 'x', text: 'Keep it?' }] };
      run.decisions = [{ job: 'x', text: 'It is larger.' }];
      doAct(
        { run, change: edit => edit(run), note() {} },
        what,
        { decision: 0, question: 0, job: 'x', text: 'No' },
        nobody
      );
      const [, wish] = run.jobs;
      assert.equal(
        wish ? another : job.status !== status ? begins : hears,
        expected,
        `${what}: ${kind} that is ${status}`
      );
      assert.deepEqual(
        [wish?.asked ?? run.notes[0].text, wish?.back, wish?.question],
        what === 'undo'
          ? ['Not so. Do here as the original does: It is larger.', wish && true, undefined]
          : what === 'again'
            ? ['No', undefined, undefined]
            : [wish ? 'No' : 'Keep it? — No', undefined, wish && 'Keep it?']
      );
    }
});

test('whoever writes a part hears what is taken back until it is in the game, and of which wish it was a part', async t => {
  const { state, run, jobOf, act, go } = await writtenGame(t),
    a = jobOf('a'),
    told = [],
    { change } = state;
  Object.assign(a, { status: 'waiting', joined: undefined });
  run.jobs.push({ ...jobOf('way-01'), id: 'wish-1', asked: 'Make the boat blue.', met: true });
  run.decisions.push({ job: 'wish-1', text: 'The sail is blue as well.', undone: true });
  // Every check is behind it by then.
  state.change = edit => {
    const result = change(edit);
    if (a.status === 'joining' && !run.decisions[1].undone) act('undo', { decision: 1 });
    return result;
  };
  await go(task => {
    told.push(task.prompt);
    return { ...work(task), text: 'DECISION: The boat is larger.' };
  });
  assert.deepEqual([a.status, told.length], ['done', 2]);
  assert.match(told[1], /The owner of the game says\n\n- Not so\. Do here as the original does: The boat is larger\./);
  assert.match(
    told[0],
    /has it otherwise: Make the boat blue\. But this part of it is to be as in the original again: The sail is blue as well\./
  );
});

test('what the owner takes as it is while an agent mends it stays so, and the rest is mended', async t => {
  const { project, run, act, jobOf, go } = await writtenGame(t, 'waiting'),
    told = [];
  await go(
    ({ folder: place, prompt, session }) => {
      const turn = told.push([session, ...['home', 'shop', 'WRONG'].filter(name => prompt.includes(name))]);
      if (turn === 2) act('accept', { screen: '01: home' });
      put(
        place,
        turn === 3
          ? { 'src/Main.ts': 'export const main = 2;\n' }
          : { [BOAT]: `export const boat = ${turn === 1 ? 'WRONG' : '"as in the original"'};\n` }
      );
      return { text: '', session: 's' };
    },
    [['home', 'shop'], ['home', 'shop'], ['home']]
  );
  assert.deepEqual(
    [jobOf('way-01').status, ...['home', 'shop'].map(one => run.screens[`01: ${one}`].status)],
    ['done', 'explained', 'same']
  );
  // Nothing is left of either turn on it, and whoever remembers them does not go on.
  assert.equal(read(project, BOAT), 'export const boat = 1;\n');
  assert.equal(read(project, 'src/Main.ts'), 'export const main = 2;\n');
  assert.deepEqual(told, [
    [undefined, 'home', 'shop'],
    ['s', 'WRONG'],
    [undefined, 'shop']
  ]);
});

test('what the owner takes as it is while the tool checks how it was mended stays so as well', async t => {
  const { project, state, run, act, jobOf, go } = await writtenGame(t, 'waiting'),
    { change } = state,
    key = '01: home';
  // The agent has ended its turn by then, and its files are still to be looked at.
  state.change = edit => {
    const result = change(edit);
    if (jobOf('way-01').status === 'checking' && !run.accepted?.[key]) setImmediate(act, 'accept', { screen: key });
    return result;
  };
  await go(({ folder: place }) => (put(place, { [BOAT]: 'export const boat = 2;\n' }), { text: '' }), [['home']]);
  assert.equal(jobOf('way-01').status, 'done');
  assert.equal(read(project, BOAT), 'export const boat = 1;\n');
});

// Break caught: the owner wanted the sky of a screen dark, and nobody could do it. Whatever went wrong on that screen from
// then on was told as their wish, and nobody was sent to mend it.
test('a wish for a screen that came to nothing explains nothing there, and what held before it holds again', async t => {
  const { project, run, act, jobOf, go, hand } = await writtenGame(t),
    [key, other] = ['01: home', '01: shop'],
    dark = 'Make the sky dark.',
    unable = () => ({ text: 'UNFIXABLE: The sky is one picture.' }),
    paint =
      colour =>
      ({ folder: place }) => (put(place, { [BOAT]: `export const boat = '${colour}';\n` }), { text: '' }),
    statusOf = () => run.screens[key].status;
  run.screens = Object.fromEntries([key, other].map(name => [name, { way: '01', name, status: 'same' }]));
  act('change', { screen: key, text: dark });
  assert.deepEqual(acceptedIn(run), { [key]: dark });
  // Something is otherwise there already. As long as somebody works on the wish, it may be that.
  await go(unable, [['home']]);
  assert.deepEqual([jobOf('wish-1').status, acceptedIn(run), statusOf()], ['aside', {}, 'different']);

  const told = [];
  act('change', { screen: other, text: 'Sell apples.' });
  await go(
    task => {
      told.push(/home: different/.test(task.prompt));
      return paint(told.length)(task);
    },
    [undefined, [], ['home']]
  );
  assert.deepEqual([told, statusOf()], [[false, true], 'same']);
  await hand();
  assert.deepEqual(json(project, 'design/ledger.json').differences, { [other]: 'Sell apples.' });

  // Whoever has it tried again wants it as before.
  act('again', { job: 'wish-1' });
  assert.equal(acceptedIn(run)[key], dark);
  await go(paint('dark'), [...Array(4), [], ['home']]);
  assert.deepEqual([jobOf('wish-1').status, jobOf('wish-1').met, statusOf()], ['done', true, 'explained']);
  act('change', { screen: key, text: 'Let it snow.' });
  await go(unable, [...Array(6), ['home']]);
  assert.deepEqual([jobOf('wish-3').status, acceptedIn(run)[key], statusOf()], ['aside', dark, 'explained']);
  await hand();
  assert.equal(json(project, 'design/ledger.json').differences[key], dark);
});

test('a screen that is wrong in two windows is settled for both at once', () => {
  const window = (id, more) => ({ id, kind: 'walk', status: 'aside', turns: 1, names: [id], ...more }),
    jobs = [
      window('way-01', { names: ['01'], status: 'done' }),
      window('way-02', { names: ['02'] }),
      window('window-long', { view: '720x1560', steps: ['01.mjs', '02.mjs'] }),
      // What agreed there before is not played again, and still belongs to it.
      window('window-phone', { view: '390x844', steps: [], all: ['01.mjs'] }),
      window('window-last', { whole: true, steps: ['02.mjs'], all: ['02.mjs'] })
    ],
    // The album knows only the last one of them.
    elsewhere = { job: 'window-phone', status: 'different' },
    run = { options: {}, jobs, screens: { '01: home': { way: '01', job: 'way-01', status: 'same', elsewhere } } };
  doAct({ run, change: edit => edit(run), note() {} }, 'accept', { screen: '01: home' }, nobody);
  assert.deepEqual(
    jobs.map(one => one.status),
    ['done', 'aside', 'waiting', 'waiting', 'aside']
  );
});

test('a wish is told as done only when it is in the game, and otherwise with the reason', async t => {
  const { project, state, run, act, jobOf, go, hand } = await writtenGame(t),
    told = {},
    parts = 'src/parts/index.ts';
  for (const text of ['Make it wide.', 'Let the sea move.', 'Add a harbour.']) act('note', { text });
  run.screens = { '01: home': { way: '01', name: '01: home', status: 'same' } };
  act('change', { screen: '01: home', text: 'Add a mailbox.' });
  act('note', { text: 'Hang up a bell.' });
  await go(({ folder: place, prompt }) => {
    const id = path.basename(place),
      turn = (told[id] ??= []).push(prompt);
    // Only Egret Wing writes the settings of a project.
    if (id === 'wish-1' && turn === 1) put(place, { 'wing.project.json': { id: 'game', width: 1280 } });
    if (id === 'wish-1' && turn > 1) return { text: 'UNFIXABLE: The size is set in Egret Wing.' };
    if (id === 'wish-2') return { text: 'UNFIXABLE: The sea is one picture.' };
    if (id === 'wish-3' && turn === 1) put(place, { [BOAT]: 'export const WRONG = 1;\n' });
    // What it notes on the side is put back as well, and no reason to say that nothing came of the wish.
    if (id === 'wish-4' && turn === 1)
      put(place, {
        'design.md': 'The mail is new.',
        [parts]: `${read(place, parts)}// And the mail: ./mail.ts\n`,
        'src/parts/mail.ts': 'export {};\n'
      });
    // Break caught: after a second turn for the notes alone it was told that the game need not be changed.
    if (id === 'wish-5' && turn === 1) put(place, { 'design.md': 'It rings.', 'src/bell.ts': 'export {};\n' });
    if (id === 'wish-5' && turn === 2) put(place, { 'docs/bell.md': 'It is in `src/bell.ts`.\n' });
    if (id === 'wish-5') return { text: 'MENDED: A bell hangs on the pier.' };
    return { text: '' };
  });
  assert.deepEqual(
    [1, 2, 3, 4, 5].map(n => jobOf(`wish-${n}`)).map(({ status, met, heard }) => [status, met, heard]),
    [
      ...Array.from({ length: 3 }, () => ['aside', undefined, undefined]),
      ['done', true, true],
      ['done', true, undefined]
    ]
  );
  // Its owner reads more than that it is done, also after a turn that no longer tells of it.
  assert.deepEqual([jobOf('wish-5').answer, jobOf('wish-4').answer], ['A bell hangs on the pier.', undefined]);
  assert.match(told['wish-5'][0], /The owner reads what came of this\.[^]*what you could not try/);
  assert.match(told['wish-5'][0], /mend it wherever that can show, not only where the owner saw it/);
  assert.match(read(project, parts), /mail\.ts/);
  const mended = read(state.folder, 'events.jsonl')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line))
    .filter(one => one.code === 'mended' && one.job === 'wish-5');
  assert.deepEqual(
    mended.map(one => wordsOf(one, true)),
    ['改好了：A bell hangs on the pier.']
  );
  assert.deepEqual(json(project, 'wing.project.json'), { id: 'game' });
  assert.equal(read(project, BOAT), 'export const boat = 1;\n');
  // Whoever changed what is not theirs to change hears it, once.
  assert.deepEqual(
    told['wish-1'].map(one => /They were put back:\n- wing\.project\.json\n/.test(one)),
    [false, true, false]
  );
  assert.equal(outcomeOf(run).asks, 3);
  // The next run takes up again what was set aside, so the same command brings nothing new but for what is done.
  for (const text of ['Make it wide.', 'Add a mailbox.']) act('note', { text, given: true });
  assert.deepEqual(
    run.jobs.slice(8).map(one => one.asked),
    ['Add a mailbox.']
  );
  await hand();
  for (const reason of ['The size is set in Egret Wing.', 'The sea is one picture.'])
    for (const report of ['report.html', 'report.md']) assert.ok(read(state.folder, report).includes(reason), reason);
});

test('a note that answers what an agent asked settles the question', async t => {
  const { run, act, go } = await writtenGame(t);
  let told;
  run.questions.push(
    ...[{ text: 'Keep the gift?', answer: 'Yes' }, { text: 'Send mail?' }, { text: 'Which colour?' }].map(one => ({
      job: 'a',
      ...one
    }))
  );
  act('note', { text: 'Blue like the sea.' });
  await go(({ prompt }) => ((told = prompt), { text: 'It is blue already.\n**ANSWERED:** 3' }));
  assert.match(told, /\n- 2: Send mail\?\n- 3: Which colour\?\n[^]*`ANSWERED: <its number>`/);
  assert.doesNotMatch(told, /Keep the gift/);
  assert.deepEqual(
    run.questions.map(one => one.answer),
    ['Yes', undefined, 'Blue like the sea.']
  );
  assert.equal(outcomeOf(run).asks, 1, 'the other one still waits');
});

test('the marks of Markdown around a line are no part of what it says', () => {
  for (const line of [
    ...['TITLE: Little Boat', '**TITLE:** Little Boat', '**TITLE**: Little Boat', '**TITLE: Little Boat**'],
    ...['TITLE: **Little Boat**', 'TITLE: `Little Boat`'],
    ...['`TITLE: Little Boat`', '`TITLE:` Little Boat', '- **TITLE：** Little Boat', '> *TITLE:* Little Boat']
  ])
    assert.deepEqual(linesOf('TITLE', `All is done.\n${line}\n`), ['Little Boat'], line);
  assert.deepEqual(linesOf('MENDED', 'MENDED: It says `Buy`'), ['It says `Buy`'], 'these belong to it');
});

test('what is said in the old project goes to the migration of it, wherever that lies', t => {
  const dir = folder(t, {
      'boats/egretProperties.json': '{}',
      'other/egretProperties.json': '{}',
      'fresh/egretProperties.json': '{}'
    }),
    at = name => path.join(dir, name),
    begun = (name, source) => put(dir, { [name]: { options: { source: at(source), out: at(path.dirname(name)) } } }),
    note = ['Make the boat blue.'],
    refused = (given, here) => {
      try {
        return placeOf(given, at(here));
      } catch (error) {
        assert.equal(error.code, 'MIGRATE_ARGUMENTS');
        return [error.message, error.chinese];
      }
    };
  // `--out` had the new project elsewhere, and another one beside it is of another game.
  put(dir, {
    'seven-migration/run.json': { options: { source: at('boats'), out: at('seven') } },
    'other-egret7-migration/run.json': { options: { source: at('other'), out: at('other-egret7') } }
  });
  const known = { source: at('boats'), out: at('seven'), run: at('seven-migration') };
  assert.deepEqual([placeOf({ note }, at('boats')), placeOf({}, at('boats'))], [known, known]);
  assert.deepEqual(placeOf({ note }, at('other')), { source: at('other'), out: at('other-egret7') });
  // Nobody wants hours of work for a word that was meant for something else.
  // Its own words for the way out run as they stand, whatever the folder is called.
  for (const words of refused({ note }, 'fresh'))
    assert.ok(words.includes(`--out ${quotedPlace(at('fresh-egret7'))}`), words);
  assert.deepEqual(placeOf({}, at('fresh')), { source: at('fresh'), out: at('fresh-egret7') });
  put(dir, { 'new eight-migration/run.json': { options: { source: at('boats'), out: at('new eight') } } });
  for (const words of refused({ note }, 'boats'))
    for (const name of ['seven', 'new eight']) assert.ok(words.includes(`--out ${quotedPlace(at(name))}`), words);
  // `--run` had only the folder of the migration elsewhere. The new project says where.
  put(dir, { 'state/fresh/run.json': '{}', 'fresh-egret7/design/play.json': { migration: '../state/fresh' } });
  const [out, run] = [at('fresh-egret7'), at('state/fresh')];
  assert.deepEqual(placeOf({ note }, out), { out, run });
  assert.deepEqual(placeOf({ note }, at('fresh')), { source: at('fresh'), out, run });
  // Break caught: in a clone, or once the folder of the migration was deleted, one refusal sent people to the next, and the
  // last one had them move the whole game anew.
  rm(run);
  for (const here of ['fresh-egret7', 'fresh'])
    for (const words of refused({ note }, here)) {
      assert.ok(words.includes(run) && words.includes('AGENTS.md') && words.includes('--run'), words);
      assert.doesNotMatch(words, /--out|egretProperties/);
    }
  assert.match(refused({ show: true }, 'fresh-egret7')[1], /迁移的文件夹不在了/);
  assert.deepEqual(placeOf({}, at('fresh')), { source: at('fresh'), out });
});

test('a long note is kept to its last word, and what did not arrive is still there and told on the page', async t => {
  const state = openState(folder(t), { options: {}, jobs: [], notes: [] }),
    server = await serveRun(state, { act: (what, body) => doAct(state, what, body, nobody) }),
    cookie = (await fetch(server.url)).headers.get('set-cookie').split(';')[0],
    code = name => fs.readFileSync(new URL(`../../tools/egret-migrate/auto/${name}`, import.meta.url), 'utf8'),
    dir = folder(t, {
      'words.mjs': code('words.mjs'),
      // The page draws nothing before it hears of a run, so this is all that it needs of a browser.
      'app.mjs': `const box = () => ({
    ...{ querySelector: box, append() {}, elements: { text: { dataset: {}, style: {} } } },
    classList: { add() {}, remove() {}, toggle() {} }
  }),
  [boxes, web, navigator, localStorage] = [{}, {}, { language: 'en' }, { getItem() {} }],
  [addEventListener, setInterval, EventSource] = [() => {}, () => {}, class {}],
  document = { body: box(), getElementById: id => (boxes[id] ??= box()) },
  fetch = (...asked) => web.fetch(...asked);
export { document, web };
${code('page/app.mjs')}`
    });
  t.after(() => (server.close(), state.close()));
  const { document, web } = await import(pathToFileURL(path.join(dir, 'app.mjs')).href),
    [talk, unsent] = ['talk', 'unsent'].map(document.getElementById),
    { text } = talk.elements,
    send = async words => {
      text.value = words;
      await talk.onsubmit({ preventDefault() {}, target: talk });
      return [text.value, unsent.hidden || unsent.textContent.split('.')[0]];
    },
    long = `${'A boat costs ten. '.repeat(1000)}And leave the saves alone.`,
    tooLong = long + ' And more.'.repeat(200);
  web.fetch = (address, asked) =>
    fetch(new URL(address, server.url), { ...asked, headers: { ...asked.headers, cookie } });
  assert.deepEqual(await send(long), ['', true]);
  assert.deepEqual(await send(tooLong), [tooLong, 'This is too long and was not sent']);
  assert.deepEqual(
    state.run.notes.map(one => one.text),
    [long]
  );
  // It arrives in pieces, and one may end in the middle of a character.
  const asked = http.request(new URL('/do', server.url), { method: 'POST', headers: { cookie } }),
    answered = once(asked, 'response'),
    body = Buffer.from(JSON.stringify({ act: 'note', text: '船' }));
  await new Promise(done => asked.write(body.subarray(0, -3), done));
  await fetch(server.url);
  asked.end(body.subarray(-3));
  (await answered)[0].resume();
  assert.equal(state.run.notes.at(-1).text, '船');
  web.fetch = () => Promise.reject(new Error('Nobody is there.'));
  assert.deepEqual(await send('Hello?'), ['Hello?', 'It did not arrive']);
});
