// SPDX-License-Identifier: Apache-2.0
// The way of an Egret 5 game into Wing: what Wing says of a folder, the tools it downloads and checks, the steps of an
// import with what each leaves behind, a stop and what goes on after it, and that no import claims more than was done.
// A stand-in for Egret Migrate (`fixtures/stand-in-migrate.mjs`) does the tool's part; no browser is started, and all
// that is downloaded comes from a registry on this computer.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkEgret5, explained } from '../server/egret5-check.mjs';
import { ledgerOf } from '../server/egret5-import.mjs';
import { builtinEngineVersion } from '../server/engine-versions.mjs';
import { createWingServer } from '../server/index.mjs';
import {
  COMPILER_SHA256,
  COMPILER_VERSION,
  MIGRATE_ENGINE,
  MIGRATE_PACKAGE,
  MIGRATE_VERSION
} from '../server/migrate-tool.mjs';
import { standInRelease, startEngineSources, tarGz } from './fixtures/engine-releases.mjs';
import { isolateAgentDiscovery } from './wing-with-agent.mjs';

isolateAgentDiscovery();
const repository = path.resolve(import.meta.dirname, '../..');
/** What an import downloads: the engine only while Wing ships another one. */
const DOWNLOADS = [
  `${MIGRATE_PACKAGE} ${MIGRATE_VERSION}`,
  `TypeScript ${COMPILER_VERSION}`,
  ...(builtinEngineVersion() === MIGRATE_ENGINE ? [] : [`Egret Engine ${MIGRATE_ENGINE}`])
];
const COMPILER = "module.exports = 'a stand-in for the TypeScript compiler';\n";
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

function tempDir(t, name) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return dir;
}

/** A small project of Egret 5, written for these tests. `files` adds to it, and null leaves one of its files out. */
function oldGame(folder, { version = '5.2.10', files = {} } = {}) {
  const all = {
    'egretProperties.json': { engineVersion: version, modules: [{ name: 'egret' }, { name: 'eui' }] },
    'index.html': '<!doctype html><title>Paper Boat</title><div class="egret-player"></div>',
    'tsconfig.json': { include: ['src'] },
    'src/Main.ts': 'class Main extends egret.DisplayObjectContainer {}\n',
    'libs/modules/egret/egret.js': `egret.Capabilities.engineVersion = "${version}";\n`,
    'libs/modules/egret/egret.web.js': '',
    'libs/modules/eui/eui.js': '',
    ...files
  };
  for (const [name, data] of Object.entries(all)) {
    if (data === null) continue;
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), typeof data === 'string' ? data : JSON.stringify(data));
  }
  return folder;
}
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
  // What Wing has no words for is passed on as it was said.
  assert.deepEqual(explained({ code: 'NEW_CODE', message: 'Something new.' }), {
    code: 'NEW_CODE',
    message: 'Something new.',
    help: ''
  });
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

/** An npm registry on this computer with a stand-in for each thing an import downloads. */
async function registry(t) {
  const script = fs.readFileSync(path.join(import.meta.dirname, 'fixtures/stand-in-migrate.mjs'));
  const pack = (name, version, files) =>
    tarGz([
      ['package.json', JSON.stringify({ name, version, type: name === 'typescript' ? 'commonjs' : 'module' })],
      ...files
    ]);
  const served = await startEngineSources({
    releases: [{ version: MIGRATE_ENGINE, packages: await standInRelease(MIGRATE_ENGINE) }],
    dependencies: {
      [MIGRATE_PACKAGE]: { [MIGRATE_VERSION]: pack(MIGRATE_PACKAGE, MIGRATE_VERSION, [['bin.mjs', script]]) },
      typescript: { [COMPILER_VERSION]: pack('typescript', COMPILER_VERSION, [['lib/typescript.js', COMPILER]]) }
    }
  });
  t.after(() => served.close());
  return served;
}

/** A Wing with a home of its own that imports with the stand-in. `browser` is what it takes for a browser. */
async function wing(t, { home = tempDir(t, 'egret5-home'), served = null, browser = process.execPath, ...tools } = {}) {
  const log = path.join(home, 'calls.jsonl'),
    previous = [process.env.EGRET_WING_HOME, process.env.STAND_IN_MIGRATE_LOG];
  Object.assign(process.env, { EGRET_WING_HOME: home, STAND_IN_MIGRATE_LOG: log });
  const app = await createWingServer({
    homeDir: home,
    gamesRoot: path.join(home, 'games'),
    port: 0,
    engineSources: served?.sources ?? null,
    importBrowser: () => browser,
    migrateTools: { repository: null, env: {}, compilerSha256: sha256(COMPILER), ...tools }
  });
  let closed;
  const close = () => (closed ??= app.close());
  t.after(async () => {
    await close();
    for (const [index, name] of ['EGRET_WING_HOME', 'STAND_IN_MIGRATE_LOG'].entries())
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
  });
  const ask = async (pathname, body) => {
    const response = await fetch(app.url + pathname, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    return { status: response.status, body: await response.json() };
  };
  const calls = () =>
    fs.existsSync(log)
      ? fs
          .readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map(line => JSON.parse(line))
      : [];
  /** Waits until an import is no longer at work, or for what `until` asks of it. */
  const settled = async (id, until = one => one.state !== 'running') => {
    for (const end = Date.now() + 60_000; ; await new Promise(resolve => setTimeout(resolve, 40))) {
      const one = (await ask('/api/egret5/imports/' + id)).body.import;
      if (until(one)) return one;
      assert.ok(Date.now() < end, `Still ${one.state}: ${one.says}`);
    }
  };
  const begin = async body => {
    const { status, body: answer } = await ask('/api/egret5/imports', body);
    assert.equal(status, 202, JSON.stringify(answer));
    return answer.import;
  };
  return { app, ask, begin, settled, calls, close, home };
}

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
  assert.ok(!study.env.some(name => name.startsWith('NODE_TEST')));

  // The project is one of the workspace's own: it opens, its types are there and a first version is kept.
  const { body: catalog } = await ask('/api/bootstrap');
  assert.ok(catalog.projects.some(project => project.id === made.project.id));
  const { body: opened } = await ask('/api/projects/' + made.project.id);
  assert.equal(opened.project.title, '纸船');
  assert.equal(opened.project.engine, MIGRATE_ENGINE);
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

  // The next import finds the tools here, without a registry.
  const asked = served.requests.length;
  const second = await settled((await begin({ source })).id);
  assert.equal(second.title, 'Paper Boat');
  assert.notEqual(second.project.id, made.project.id);
  assert.equal(served.requests.length, asked);

  // Taking an import off the list leaves the game it made.
  const { body: left } = await ask(`/api/egret5/imports/${id}/remove`, {});
  assert.deepEqual(
    left.imports.map(one => one.id),
    [second.id]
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
  assert.equal(calls().findLast(call => call.command === 'study').flags['classic-modules'], engine);

  // Where the folder holds several projects, or none, there is nothing to begin with.
  const several = tempDir(t, 'egret5-several');
  for (const name of ['one', 'two']) oldGame(path.join(several, name));
  assert.equal((await ask('/api/egret5/imports', { source: several })).status, 400);
  const refused = await ask('/api/egret5/imports', { source: path.join(several, 'gone') });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /找不到这个文件夹/);
});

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
  assert.equal(playing.progress.latest, 'study/pictures/001-menu.png');
  const { body: queue } = await first.ask('/api/builds');
  assert.deepEqual(
    queue.running.map(build => [build.kindName, build.title, build.stageName]),
    [['导入白鹭 5 项目', 'Paper Boat', '看原来的游戏']]
  );

  assert.equal((await first.ask(`/api/egret5/imports/${id}/stop`, {})).status, 200);
  const stopped = await first.settled(id);
  assert.equal(stopped.state, 'stopped');
  assert.match(stopped.says, /可以接着做/);
  assert.ok(
    first.calls().some(call => call.closed),
    'the command was told to end, and closed its browser itself'
  );
  assert.ok(!fs.existsSync(path.join(home, 'imports', id, 'study')), 'half a study does not pass for a whole one');

  // Closing Wing stops an import that is under way; the next Wing on this home knows it and can go on.
  await first.ask(`/api/egret5/imports/${id}/resume`, {});
  await first.settled(id, one => one.progress?.pictures === 2);
  await first.close();
  assert.equal(first.calls().filter(call => call.closed).length, 2);
  fs.rmSync(path.join(source, 'stand-in.json'));
  const second = await wing(t, { home, served });
  assert.equal((await second.ask('/api/egret5/imports')).body.imports[0].state, 'stopped');
  await second.ask(`/api/egret5/imports/${id}/resume`, {});
  assert.equal((await second.settled(id)).state, 'made');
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
  assert.match(failed.says, /@egret\/migrate 1\.5\.0/);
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
