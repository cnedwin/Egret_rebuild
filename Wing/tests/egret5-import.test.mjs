// SPDX-License-Identifier: Apache-2.0
// The way of an Egret 5 game into Wing: what Wing says of a folder, the tools it downloads and checks, the steps of an
// import with what each leaves behind, a stop and what goes on after it, and that no import claims more than was done.
// A stand-in for Egret Migrate (`fixtures/stand-in-migrate.mjs`) does the tool's part; no browser is started, and all
// that is downloaded comes from a registry on this computer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { checkEgret5, explained } from '../server/egret5-check.mjs';
import { BuildBusy, BuildJobs } from '../server/build-jobs.mjs';
import { Egret5Imports, finishedWords, ledgerOf, studied } from '../server/egret5-import.mjs';
import { BUILTIN_ENGINE_DIR, builtinEngineVersion } from '../server/engine-versions.mjs';
import {
  COMPILER_SHA256,
  COMPILER_VERSION,
  MIGRATE_ENGINE,
  MIGRATE_PACKAGE,
  MIGRATE_VERSION,
  MigrateError
} from '../server/migrate-tool.mjs';
import { oldGame, registry, sha256, startImportingWing as wing, tempDir } from './egret5-wing.mjs';
import { isolateAgentDiscovery } from './wing-with-agent.mjs';

isolateAgentDiscovery();
const repository = path.resolve(import.meta.dirname, '../..');
/** What an import downloads: the engine only while Wing ships another one. */
const DOWNLOADS = [
  `${MIGRATE_PACKAGE} ${MIGRATE_VERSION}`,
  `TypeScript ${COMPILER_VERSION}`,
  ...(builtinEngineVersion() === MIGRATE_ENGINE ? [] : [`Egret Engine ${MIGRATE_ENGINE}`])
];
const without = names => Object.fromEntries(names.map(name => [name, null]));
const ENGINE_FILES = ['libs/modules/egret/egret.js', 'libs/modules/egret/egret.web.js', 'libs/modules/eui/eui.js'];
const codes = found => found.problems.map(problem => problem.code);
/** Every file below a folder with its bytes and times, to see that nothing touched it. */
const printOf = folder =>
  fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.join(entry.parentPath, entry.name))
    .sort()
    .map(file => [file, sha256(fs.readFileSync(file)), fs.statSync(file).mtimeMs]);

test('Wing names the tool, the engine and the compiler that Egret Migrate itself is made for', async () => {
  const own = await import('../../tools/egret-migrate/compat/versions.mjs');
  assert.equal(MIGRATE_VERSION, own.MIGRATE_VERSION);
  assert.equal(MIGRATE_ENGINE, own.TARGET_ENGINE_VERSION);
  assert.match(
    fs.readFileSync(path.join(repository, 'tools/egret-migrate/semantic-usage.mjs'), 'utf8'),
    new RegExp(`${COMPILER_SHA256}`)
  );
});

test('a folder is checked before anything is run, and what is missing is said with what to do', t => {
  const root = tempDir(t, 'egret5-check');
  const at = name => path.join(root, name);

  const good = checkEgret5(oldGame(at('good')));
  assert.deepEqual(
    [good.source, good.title, good.engineVersion, good.problems],
    [at('good'), 'Paper Boat', '5.2.10', []]
  );
  // Quotes and spaces around a path come along when it is pasted.
  assert.equal(checkEgret5(` "${at('good')}" `).source, at('good'));

  for (const [chosen, code] of [
    ['', 'NO_FOLDER'],
    ['good', 'NO_FOLDER'],
    [at('nowhere'), 'NOT_FOUND'],
    [fs.mkdirSync(at('empty'), { recursive: true }), 'NOT_EGRET'],
    [oldGame(at('settings'), { files: { 'egretProperties.json': '{' } }), 'SETTINGS'],
    [oldGame(at('four'), { version: '4.1.0' }), 'BEFORE_EGRET5'],
    [oldGame(at('published'), { files: { 'egretProperties.json': null, 'manifest.json': '{}' } }), 'PUBLISHED'],
    [oldGame(at('compiled'), { files: { 'src/Main.ts': null, 'src/lib.d.ts': '' } }), 'NO_SOURCES']
  ]) {
    const { source, problems } = checkEgret5(chosen);
    assert.deepEqual(
      problems.map(one => [one.code, one.stops]),
      [[code, true]]
    );
    assert.ok(problems[0].help, code);
    assert.ok(code === 'SETTINGS' || code === 'BEFORE_EGRET5' || code === 'NO_SOURCES' || source === null);
  }

  // What keeps the original from being played does not keep a project from being made of its sources.
  const bare = checkEgret5(oldGame(at('bare'), { files: without(ENGINE_FILES) }));
  assert.deepEqual(codes(bare), ['MODULES_MISSING']);
  assert.match(bare.problems[0].message, /egret、eui/);
  assert.ok(!bare.problems[0].stops);
  const oldest = checkEgret5(oldGame(at('oldest'), { version: '5.0.14', files: without(ENGINE_FILES) }));
  assert.deepEqual(codes(oldest), ['MODULES_MISSING', 'ENGINE_TOO_OLD']);
  assert.match(oldest.problems[1].message, /5\.0\.14.*5\.1\.0/);
  const noted = found => found.notes.filter(note => note.includes('resource'));
  assert.equal(noted(checkEgret5(at('good'))).length, 1);
  assert.deepEqual(noted(checkEgret5(oldGame(at('art'), { files: { 'resource/default.res.json': {} } }))), []);
  const library = { modules: [{ name: 'egret' }, { name: 'particles', path: './libs/particles' }] };
  assert.deepEqual(
    codes(checkEgret5(oldGame(at('library'), { files: { 'egretProperties.json': library, 'index.html': null } }))),
    ['LIBRARY_MISSING', 'NO_PAGE']
  );

  // A folder of the engine that the creator has takes the place of the project's own.
  const engine = oldGame(at('engine/release'), { version: '5.4.1' });
  const build = path.join(engine, 'libs/modules');
  const helped = checkEgret5(at('oldest'), { classicEngine: build });
  assert.deepEqual([codes(helped), helped.classicEngine], [[], { folder: build, version: '5.4.1' }]);
  assert.deepEqual(codes(checkEgret5(at('oldest'), { classicEngine: at('empty') })), [
    'NOT_AN_ENGINE',
    'MODULES_MISSING',
    'ENGINE_TOO_OLD'
  ]);

  // A project is found in the folders below, and one of several is the creator's to choose.
  oldGame(at('studio/client/project'), { files: { 'index.html': '<title>Egret</title>' } });
  const inside = checkEgret5(at('studio'));
  assert.deepEqual([inside.source, inside.title], [at('studio/client/project'), 'studio']);
  oldGame(at('studio/client/tool'));
  assert.deepEqual(
    checkEgret5(at('studio')).candidates.map(one => one.name),
    [path.join('client', 'project'), path.join('client', 'tool')]
  );

  // A folder that this account may not read holds nothing for it, and does not end the search beside it.
  fs.mkdirSync(at('closed/a private one'), { recursive: true });
  oldGame(at('closed/game'));
  fs.chmodSync(at('closed/a private one'), 0);
  const beside = checkEgret5(at('closed'));
  fs.chmodSync(at('closed/a private one'), 0o755);
  assert.equal(beside.source, at('closed/game'));
});

test('what the tool says is put into plain words, and kept beside them', () => {
  const said = {
    code: 'PORT_MODULES_MISSING',
    message: 'The project holds no copy of these engine modules: egret, tween. Run `egret build -e`.',
    path: 'libs/modules'
  };
  const words = explained(said);
  assert.match(words.message, /没有带引擎模块：egret、tween/);
  assert.match(words.help, /引擎的文件夹/);
  assert.equal(words.original, said.message);
  assert.match(explained(said, true).message, /选的引擎文件夹里都没有/);
  // A game that never came up says what it threw, and what only a mini-game platform could give it.
  const begun = thrown => ({
    code: 'STUDY_NOT_BEGUN',
    message: `The page opened, but no game came up in it. ${thrown}Often such a game lacks a login.`
  });
  assert.match(
    explained(begun('It threw `ReferenceError: wx is not defined`. ')).message,
    /它要用 wx，微信小游戏里才有/
  );
  assert.match(explained(begun('It threw `TypeError: x is null`. ')).message, /报了错：TypeError: x is null。/);
  assert.match(
    explained(begun('It threw `Error: #1001: 找不到入口类。`. ')).message,
    /报了错：Error: #1001: 找不到入口类。$/
  );
  assert.equal(explained(begun('')).message, '网页打开了，但游戏没有开始。');
  // What Wing has no words for is passed on as it was said.
  assert.deepEqual(explained({ code: 'NEW_CODE', message: 'Something new.' }), {
    code: 'NEW_CODE',
    message: 'Something new.',
    help: ''
  });
});

test('errors of the old game are told beside its pictures, and what its sources lack beside the project', t => {
  const folder = tempDir(t, 'egret5-trouble'),
    play = errors => {
      fs.writeFileSync(path.join(folder, 'ledger.json'), JSON.stringify({ play: { scenes: [], errors } }));
      return studied(folder, { status: 'studied', problems: ["src/Main.ts:9 '}' expected."] });
    };
  const { problems, notes } = play([
    'missing file: /resource/default.res.json',
    'error: 1001 |     at onError (/libs/a.js:3:4)',
    'exception: ReferenceError: wx is not defined |     at Main (/bin-debug/Main.js:88:25)',
    'exception: Object'
  ]);
  assert.deepEqual(problems, ["src/Main.ts:9 '}' expected."]);
  assert.deepEqual(
    notes.map(note => note.message),
    ['原来的游戏运行时出过错，画面可能不完整：缺文件 resource/default.res.json；ReferenceError: wx is not defined。']
  );
  assert.deepEqual(play(['error: Permissions policy violation']).notes, []);
});

test('the ledger is counted entry by entry, and an entry without a reason is still open', t => {
  const dir = tempDir(t, 'egret5-ledger');
  const units = {
    'a.ts': { status: 'done', does: { one: { status: 'done' }, two: { status: 'changed' }, three: { status: '' } } },
    'b.ts': { status: 'dropped', note: 'not used', does: { one: { status: '' }, two: {} } },
    'c.ts': { status: 'changed', note: 'redrawn', does: {} }
  };
  fs.mkdirSync(path.join(dir, 'design'));
  assert.equal(ledgerOf(dir), null);
  fs.writeFileSync(path.join(dir, 'design/ledger.json'), JSON.stringify({ units }));
  assert.deepEqual(ledgerOf(dir), { entries: 8, done: 2, changed: 1, dropped: 3, open: 2 });
});

test('a finished game is told with the screens that differ on purpose, which a player does see', () => {
  const told = explained =>
    finishedWords({ entries: 3 }, { screens: { same: 4, close: 1, explained, different: 0, missing: 0 } });
  assert.match(told(0), /对照过 5 个画面，没有玩家看得见的差别。$/);
  assert.match(told(2), /对照过 7 个画面，除了有意不同的 2 个，没有玩家看得见的差别。$/);
});

test('an import downloads its tools once, plays the old game, makes a project and says that it is no game yet', async t => {
  const served = await registry(t),
    { app, ask, begin, settled, calls, home } = await wing(t, { served }),
    source = oldGame(tempDir(t, 'egret5-source')),
    before = printOf(source);

  const { body: found } = await ask('/api/egret5/check', { source });
  assert.deepEqual([found.ready, found.playable, found.tools.missing], [true, true, DOWNLOADS]);
  assert.equal(calls().length, 0, 'nothing is downloaded or run by a check alone');

  const { id } = await begin({ source, title: '纸船' });
  const made = await settled(id);
  assert.equal(made.state, 'made', made.says);
  assert.deepEqual(
    made.steps.map(step => step.state),
    ['done', 'done', 'done', 'todo', 'todo']
  );
  assert.equal(made.complete, false);
  assert.match(made.says, /还没有重写完：台账 3 条里还有 3 条没有着落；还没有和原作对照过/);
  assert.deepEqual(
    made.study.pictures.map(one => one.name),
    ['000-start', '001-menu']
  );

  // Every tool is named to the command, which must not look for one in the folder of the old game.
  const study = calls().find(call => call.command === 'study');
  assert.equal(study.flags.source, source);
  assert.equal(study.flags.executable, process.execPath);
  assert.ok(study.cwd.startsWith(home));
  for (const name of ['typescript', 'engine', 'esbuild', 'playwright'])
    assert.ok(path.isAbsolute(study.flags[name]), name);
  assert.ok(study.flags.typescript.startsWith(path.join(home, 'tools', 'typescript', COMPILER_VERSION)));
  const engineDir =
    builtinEngineVersion() === MIGRATE_ENGINE ? BUILTIN_ENGINE_DIR : path.join(home, 'engines', MIGRATE_ENGINE);
  assert.equal(study.flags.engine, path.join(engineDir, 'egret2d', 'egret2d.mjs'));
  assert.ok(!study.env.some(name => name.startsWith('NODE_TEST')));

  // The project is one of the workspace's own: it opens, its types are there and a first version is kept.
  const { body: catalog } = await ask('/api/bootstrap');
  assert.ok(catalog.projects.some(project => project.id === made.project.id));
  const { body: opened } = await ask('/api/projects/' + made.project.id);
  assert.equal(opened.project.title, '纸船');
  assert.equal(opened.project.engine, MIGRATE_ENGINE);
  const saved = JSON.parse(fs.readFileSync(path.join(opened.project.diskPath, 'wing.project.json'), 'utf8'));
  assert.deepEqual([saved.engine, saved.engineVersion], [MIGRATE_ENGINE, MIGRATE_ENGINE]);
  assert.equal(opened.project.backupCount, 1);
  assert.match(JSON.stringify(opened.chat ?? opened.messages ?? opened), /游戏还没有重写/);
  assert.ok(fs.existsSync(path.join(opened.project.diskPath, 'types/egret7-wing.d.ts')));
  assert.deepEqual(
    fs.readdirSync(path.dirname(opened.project.diskPath)).filter(name => name.startsWith('.egret5-')),
    []
  );
  assert.deepEqual(printOf(source), before, 'the old project is as it was');

  // Its pictures are shown; the old game's page, and anything else of the import, are not.
  const file = name => fetch(`${app.url}/api/egret5/imports/${id}/files/${name}`);
  const picture = await file('study/pictures/000-start.png');
  assert.deepEqual([picture.status, picture.headers.get('content-type')], [200, 'image/png']);
  for (const name of ['study/original/web/index.html', 'import.json', '..%2F..%2Fworkspace.json', 'study/ledger.json'])
    assert.ok([400, 404].includes((await file(name)).status), name);

  // The next import finds the tools here, without a registry. A name may look like a flag of the tool.
  const asked = served.requests.length;
  const second = await settled((await begin({ source })).id);
  const third = await settled((await begin({ source, title: '--id' })).id);
  assert.deepEqual([second.title, third.title], ['Paper Boat', '--id']);
  assert.equal((await ask('/api/projects/' + third.project.id)).body.project.title, '--id');
  assert.equal(new Set([made, second, third].map(one => one.project.id)).size, 3);
  assert.equal(served.requests.length, asked);

  // Taking an import off the list leaves the game it made.
  const { body: left } = await ask(`/api/egret5/imports/${id}/remove`, {});
  assert.deepEqual(
    left.imports.map(one => one.id),
    [third.id, second.id]
  );
  assert.ok(fs.existsSync(opened.project.diskPath));
  assert.ok(!fs.existsSync(path.join(home, 'imports', id)));
});

test('a game that cannot be played waits for its creator, who goes on with an engine or without the pictures', async t => {
  const served = await registry(t),
    { ask, begin, settled, calls } = await wing(t, { served }),
    source = oldGame(tempDir(t, 'egret5-bare'), {
      files: {
        ...without(ENGINE_FILES),
        'stand-in.json': {
          stops: [
            { code: 'PORT_MODULES_MISSING', message: 'The project holds no copy of these engine modules: egret, eui.' }
          ]
        }
      }
    }),
    engine = path.join(oldGame(tempDir(t, 'egret5-engine'), { version: '5.4.1' }), 'libs/modules');

  const waiting = await settled((await begin({ source })).id);
  assert.deepEqual([waiting.state, waiting.step, waiting.project], ['waiting', 'study', null]);
  assert.match(waiting.says, /停在“看原来的游戏”：工程里没有带引擎模块：egret、eui/);
  assert.ok(waiting.problems[0].help);

  // Without the pictures: a project, and never a finished game.
  const { body } = await ask(`/api/egret5/imports/${waiting.id}/resume`, { withoutPlaying: true });
  assert.equal(body.import.state, 'running');
  const made = await settled(waiting.id);
  assert.equal(made.state, 'made');
  assert.equal(made.steps.find(step => step.id === 'study').state, 'lacking');
  assert.match(made.says, /没有拍到原来的画面，还不能对照/);
  assert.equal(calls().filter(call => call.command === 'study').length, 1, 'the study was not made again for it');

  // With an engine from the creator the original is played after all, and the project stays the same one.
  await ask(`/api/egret5/imports/${waiting.id}/resume`, {
    classicEngine: engine,
    withoutPlaying: false,
    playAgain: true
  });
  const played = await settled(waiting.id);
  assert.equal(played.study.complete, true);
  assert.equal(played.project.id, made.project.id);
  // The project was made without a picture of the original, and whoever writes the game goes by them.
  const { body: opened } = await ask('/api/projects/' + made.project.id);
  assert.deepEqual(fs.readdirSync(path.join(opened.project.diskPath, 'design/original/screens')), [
    '000-start.jpg',
    '001-menu.jpg'
  ]);
  assert.equal(calls().findLast(call => call.command === 'study').flags['classic-modules'], engine);

  // Where the folder holds several projects, or none, there is nothing to begin with.
  const several = tempDir(t, 'egret5-several');
  for (const name of ['one', 'two']) oldGame(path.join(several, name));
  assert.equal((await ask('/api/egret5/imports', { source: several })).status, 400);
  const refused = await ask('/api/egret5/imports', { source: path.join(several, 'gone') });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /找不到这个文件夹/);
});

test('what is done stays: the old game is played again only when it is another one now', async t => {
  const served = await registry(t),
    { ask, begin, settled, calls } = await wing(t, { served }),
    source = oldGame(tempDir(t, 'egret5-again'), { files: { 'stand-in.json': { fail: 'rewrite', times: 1 } } }),
    played = () => calls().filter(call => call.command === 'study').length;
  const { id, ...failed } = await settled((await begin({ source })).id);
  assert.deepEqual([failed.state, failed.step, failed.study.complete], ['failed', 'project', true]);
  // The window names the engine folder that it shows, which is none here.
  await ask(`/api/egret5/imports/${id}/resume`, { classicEngine: '' });
  const made = await settled(id);
  assert.deepEqual([made.state, made.study.at, played()], ['made', failed.study.at, 1], made.says);

  // A project that was deleted is made anew, and nothing of the one before it is told of this one.
  await ask(`/api/egret5/imports/${id}/review`, {});
  assert.ok((await settled(id)).review);
  await ask(`/api/projects/${made.project.id}/delete`, {});
  const { body: gone } = await ask('/api/egret5/imports/' + id);
  assert.match(gone.import.says, /不在工作区里.*可以再建一个/);
  await ask(`/api/egret5/imports/${id}/resume`, { classicEngine: '' });
  const anew = await settled(id);
  assert.notEqual(anew.project.id, made.project.id);
  assert.deepEqual([anew.state, anew.review, anew.rewrite, played()], ['made', null, null, 1]);
  assert.match(anew.says, /还没有和原作对照过/);

  // Pictures of a game that was changed since would show another one.
  await ask(`/api/projects/${anew.project.id}/delete`, {});
  fs.appendFileSync(path.join(source, 'src/Main.ts'), '// mended\n');
  await ask(`/api/egret5/imports/${id}/resume`, { classicEngine: '' });
  assert.equal((await settled(id)).state, 'made');
  assert.equal(played(), 2);
});

test('an import that cannot go on just now keeps all it had', async t => {
  const home = tempDir(t, 'egret5-busy'),
    study = { complete: false, pictures: [], stops: [], notes: [] },
    record = {
      ...{ schemaVersion: 1, id: 'waiting', title: 'Paper Boat', source: oldGame(tempDir(t, 'egret5-busy-game')) },
      ...{ engineVersion: '5.2.10', classicEngine: '', withoutPlaying: false, createdAt: '', updatedAt: '' },
      ...{ state: 'waiting', step: 'study', detail: '', problems: [], error: null, study, projectId: '', reviews: [] }
    };
  fs.mkdirSync(path.join(home, 'imports/waiting'), { recursive: true });
  fs.writeFileSync(path.join(home, 'imports/waiting/import.json'), JSON.stringify(record));
  const imports = new Egret5Imports({
    home,
    projectDir: () => null,
    jobs: {
      start: () => {
        throw new BuildBusy({ title: 'another build' });
      }
    }
  });
  const before = imports.get('waiting');
  await assert.rejects(imports.resume('waiting', { withoutPlaying: true, playAgain: true }), { code: 'BUILD_RUNNING' });
  assert.deepEqual(imports.get('waiting'), before);
});

test('an import that Wing gave up as stalled begins again only when its command has ended', async t => {
  const home = tempDir(t, 'egret5-stalled'),
    jobs = new BuildJobs({ stallMs: () => 1000 }),
    ready = { needs: [] },
    closed = Promise.withResolvers();
  let playing = false;
  const imports = new Egret5Imports({
      ...{ home, jobs, createRoot: () => home, projectDir: () => null, browser: () => process.execPath },
      tools: { state: () => ({ missing: [], online: false }), prepare: async () => ({ engine: 'engine.js' }) },
      run: async (tools, command, args, { signal }) => {
        if (command === 'doctor') return { commands: { study: ready, rewrite: ready } };
        await new Promise(resolve => {
          playing = true;
          signal.addEventListener('abort', resolve);
        });
        // The command closes its browser, and what it wrote is cleared away after that.
        await closed.promise;
        throw new MigrateError('MIGRATE_STOPPED', '已停止');
      }
    }),
    until = async seen => {
      while (!seen()) await new Promise(resolve => setTimeout(resolve, 5));
    },
    { id } = await imports.start({ source: oldGame(tempDir(t, 'egret5-stalled-game')) });
  await until(() => playing);
  assert.equal(jobs.checkStalls(Date.now() + 60_000).length, 1);
  await new Promise(resolve => setTimeout(resolve, 20));
  await assert.rejects(imports.resume(id), { code: 'IMPORT_RUNNING' });
  closed.resolve();
  await until(() => !imports.running.size);
  const { state, error } = imports.get(id);
  assert.deepEqual([state, error.code], ['failed', 'BUILD_STALLED']);
});

/** Whether a process is there. */
function isAlive(pid) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

test('a stop ends the browser and keeps what is done, and the import goes on after it or after Wing was closed', async t => {
  const served = await registry(t),
    home = tempDir(t, 'egret5-home'),
    first = await wing(t, { home, served }),
    source = oldGame(tempDir(t, 'egret5-stop'), { files: { 'stand-in.json': { hang: 'study' } } });
  const { id } = await first.begin({ source });
  assert.equal((await first.ask('/api/egret5/imports', { source })).status, 409, 'one import of a project at a time');
  const playing = await first.settled(id, one => one.progress?.pictures === 2);
  assert.equal(playing.step, 'study');
  assert.match(playing.detail, /已经拍下 2 张画面/);
  assert.match(playing.progress.latest, /^study-\w+\/pictures\/001-menu\.png$/);
  const seen = await fetch(`${first.app.url}/api/egret5/imports/${id}/files/${playing.progress.latest}`);
  assert.deepEqual([seen.status, seen.headers.get('content-type')], [200, 'image/png']);
  const { body: queue } = await first.ask('/api/builds');
  assert.deepEqual(
    queue.running.map(build => [build.kindName, build.title, build.stageName]),
    [['导入白鹭 5 项目', 'Paper Boat', '看原来的游戏']]
  );

  assert.equal((await first.ask(`/api/egret5/imports/${id}/stop`, {})).status, 200);
  const stopped = await first.settled(id);
  assert.equal(stopped.state, 'stopped');
  assert.match(stopped.says, /可以接着做/);
  // Windows has no signal that a command could answer: there Wing ends it and its browser.
  const isAnswered = process.platform !== 'win32',
    ended = () => first.calls().filter(call => call.closed).length;
  assert.equal(ended(), isAnswered ? 1 : 0, 'the command was told to end, and closed its browser itself');
  assert.deepEqual(
    first.calls().flatMap(call => (call.hanging && isAlive(call.pid) ? [call.pid] : [])),
    [],
    'no command goes on'
  );
  const here = () => fs.readdirSync(path.join(home, 'imports', id)).sort();
  assert.deepEqual(here(), ['import.json'], 'half a study does not pass for a whole one');

  // Closing Wing stops an import that is under way; the next Wing on this home knows it and can go on.
  await first.ask(`/api/egret5/imports/${id}/resume`, {});
  await first.settled(id, one => one.progress?.pictures === 2);
  await first.close();
  assert.equal(ended(), isAnswered ? 2 : 0);
  fs.rmSync(path.join(source, 'stand-in.json'));
  // A Wing that broke off leaves its commands at work, each in a folder of its own, which is cleared away.
  const left = [
    path.join(home, 'imports', id, 'study-left/pictures'),
    path.join(home, `games/.egret5-${id}-left/project`)
  ];
  for (const folder of left) fs.mkdirSync(folder, { recursive: true });
  const second = await wing(t, { home, served });
  assert.equal((await second.ask('/api/egret5/imports')).body.imports[0].state, 'stopped');
  await second.ask(`/api/egret5/imports/${id}/resume`, {});
  const made = await second.settled(id);
  assert.equal(made.state, 'made');
  assert.deepEqual(here(), ['import.json', 'study']);
  assert.deepEqual(fs.readdirSync(path.join(home, 'games')), [made.project.id]);
  const outs = second.calls().flatMap(call => call.flags?.out ?? []);
  assert.equal(new Set(outs).size, 4, 'three studies and a project');
});

test('without a browser, or where the tool fails, the import says so and claims nothing', async t => {
  const served = await registry(t),
    { ask, begin, settled } = await wing(t, { served, browser: null }),
    source = oldGame(tempDir(t, 'egret5-blind'));
  const { body: found } = await ask('/api/egret5/check', { source });
  assert.deepEqual([codes(found), found.ready, found.playable], [['NO_BROWSER'], true, false]);
  const waiting = await settled((await begin({ source })).id);
  assert.equal(waiting.state, 'waiting');
  assert.deepEqual(
    waiting.problems.map(one => one.code),
    ['NO_BROWSER'],
    'the tool found no browser because Wing named none, so its own words would mislead'
  );
  fs.writeFileSync(path.join(source, 'stand-in.json'), JSON.stringify({ fail: 'rewrite' }));
  await ask(`/api/egret5/imports/${waiting.id}/resume`, { withoutPlaying: true });
  const failed = await settled(waiting.id);
  assert.deepEqual([failed.state, failed.project, failed.error.code], ['failed', null, 'STAND_IN_FAILED']);
  assert.match(failed.says, /没有做成，停在“建白鹭 7 工程”/);
  // A tool that breaks off tells no reason of its own, and what Node writes below the error would say nothing.
  fs.writeFileSync(path.join(source, 'stand-in.json'), JSON.stringify({ fail: 'rewrite breaks off' }));
  await ask(`/api/egret5/imports/${waiting.id}/resume`, { withoutPlaying: true });
  const { state, project, error } = await settled(waiting.id);
  assert.deepEqual([state, project, error.original], ['failed', null, 'TypeError: The stand-in broke off.']);
  assert.match(error.message, /迁移工具自己出了错/);
  const { body: catalog } = await ask('/api/bootstrap');
  assert.ok(!catalog.projects.some(project => project.title === 'Paper Boat'), 'no half-made project is listed');
});

test('a download that is not what the registry records is refused, and without a network Wing says what it lacks', async t => {
  const served = await registry(t),
    { begin, settled, ask } = await wing(t, { served }),
    source = oldGame(tempDir(t, 'egret5-tampered'));
  served.state.tamper.add(`${MIGRATE_PACKAGE}@${MIGRATE_VERSION}`);
  const failed = await settled((await begin({ source })).id);
  assert.deepEqual([failed.state, failed.step, failed.error.code], ['failed', 'tools', 'MIGRATE_DOWNLOAD']);
  assert.ok(failed.says.includes(`${MIGRATE_PACKAGE} ${MIGRATE_VERSION}`), failed.says);
  served.state.tamper.clear();
  await ask(`/api/egret5/imports/${failed.id}/resume`, {});
  assert.equal((await settled(failed.id)).state, 'made');

  // Another compiler under the same name and version is not the one the tool was made with.
  const other = await wing(t, { served, compilerSha256: sha256('something else') });
  const refused = await other.settled((await other.begin({ source })).id);
  assert.equal(refused.error.code, 'MIGRATE_COMPILER');

  const offline = await wing(t, {});
  const { body: found } = await offline.ask('/api/egret5/check', { source });
  assert.deepEqual([codes(found), found.ready], [['MIGRATE_OFFLINE'], false]);
  assert.ok(found.problems[0].message.includes(DOWNLOADS.join('、')));
  assert.equal((await offline.ask('/api/egret5/imports', { source })).status, 400);
});
