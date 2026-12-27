// SPDX-License-Identifier: Apache-2.0
// A game made outside Wing, opened as the folder it lies in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { unzipSync, strFromU8 } from 'fflate';
import { createWingServer } from '../server/index.mjs';
import { inputs } from '../server/workspace/input.mjs';
import { WorkspaceManager } from '../server/workspace-manager.mjs';
import { previewIdentity } from '../server/preview-identity.mjs';

async function open(t, files, upgradeModular, protectTemplates = false) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-external-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(home, 'wing');
  const dir = path.join(home, 'harbour');
  fs.mkdirSync(dir);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  const start = () => createWingServer({ gamesRoot: path.join(home, 'games'), port: 0, protectTemplates });
  let app = await start();
  const restart = async () => {
    await app.close();
    app = await start();
    return app;
  };
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const post = (url, body, key) =>
    fetch(app.url + url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key && { 'x-wing-project-key': key }) },
      body: JSON.stringify(body)
    });
  const before = inputs(dir);
  const opened = await post('/api/projects/open-external', { folderPath: dir, upgradeModular });
  return { app, dir, before, post, restart, opened, body: await opened.json() };
}

const GAME = {
  'wing.project.json': JSON.stringify({ id: 'harbour', title: 'Harbour', mode: '2d', width: 720, height: 1280 }),
  'game.mjs': "import './src/main.ts';\n",
  'src/main.ts': 'export {};\n'
};

const legacy = "import { wingPlay } from '/runtime/wing-sdk.mjs';\nawait wingPlay({ width: 800, height: 450 });\n";
const occupied = Object.fromEntries(
  ['ui/hud', 'entities/actors', 'systems/gameplay', 'scenes/stage.scene'].map(name => [
    'src/' + name + '.ts',
    'export const mine = ' + JSON.stringify(name) + ';\r\n'
  ])
);
const openRoute = '/api/projects/open-external';

test('opening a folder never turns a protected template or its children into a writable project', async t => {
  const { app, dir, post } = await open(t, GAME, 'if-empty', true);
  const base = path.dirname(dir);
  const games = path.join(base, 'games');
  const id = 'five-lanterns';
  const source = path.join(games, id);
  const nested = path.join(source, 'empty');
  const alias = path.join(base, 'shortcut');
  const copy = path.join(base, id);
  fs.mkdirSync(nested, { recursive: true });
  fs.mkdirSync(path.join(source, 'src'));
  fs.writeFileSync(path.join(source, 'wing.project.json'), JSON.stringify({ id, title: 'Original' }));
  for (const name of ['game.mjs', 'src/main.ts']) fs.writeFileSync(path.join(source, name), GAME[name]);
  fs.symlinkSync(games, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const before = inputs(games);
  const config = path.join(base, 'wing', 'workspace.json');
  const registered = fs.readFileSync(config);
  for (const folderPath of [source, games, nested, alias, path.join(alias, id), path.join(alias, id, 'empty')]) {
    const response = await post(openRoute, { folderPath, upgradeModular: 'if-empty' });
    assert.equal(response.status, 422, folderPath);
    assert.equal((await response.json()).code, 'TEMPLATE_READ_ONLY');
  }
  const inside = path.join(alias, id, 'uncreated');
  for (const [route, body] of [
    ['/api/workspace/config', { userWorkspaceRoot: games }],
    ['/api/workspace/config', { userWorkspaceRoot: inside }],
    ['/api/projects/harbour/fork', { targetParentDir: inside }]
  ]) {
    const response = await post(route, body);
    assert.equal(response.status, 422, route);
    assert.equal((await response.json()).code, 'TEMPLATE_READ_ONLY');
  }
  assert.ok(!fs.existsSync(inside));
  assert.deepEqual(fs.readFileSync(config), registered);
  assert.deepEqual(inputs(games), before);

  // An unpacked archive may share both the directory name and the ID with a built-in game.
  fs.cpSync(source, copy, { recursive: true });
  const response = await post(openRoute, { folderPath: copy, upgradeModular: 'if-empty' });
  const { project } = await response.json();
  assert.equal(response.status, 200);
  assert.notEqual(project.id, id);
  assert.equal(project.forkedFrom, id);
  assert.equal(project.diskPath, copy);
  assert.equal(project.isTemplate, false);
  const original = await (await fetch(app.url + '/api/projects/' + id)).json();
  assert.equal(original.project.isTemplate, true);
  assert.equal(original.project.diskPath, source);

  // A previous installation may already have registered a shortcut into the template tree.
  const workspace = new WorkspaceManager({ templatesRoot: games, homeDir: path.join(base, 'old-home') });
  const throughAlias = path.join(alias, id);
  workspace.saveConfig({
    ...workspace.getConfig(),
    userWorkspaceRoot: alias,
    externalProjects: [{ id, path: throughAlias }]
  });
  assert.equal(workspace.requireProject(id).isTemplate, true);
  assert.deepEqual(workspace.listCatalog().userProjects, []);
  assert.deepEqual(inputs(games), before);
});

test('a fresh folder starts modular, while a folder of user modules without an entry stays intact', async t => {
  const { body } = await open(t, {}, 'if-empty');
  assert.equal(body.project.isModularTs, true);
  const other = await open(t, { 'src/ui/hud.ts': occupied['src/ui/hud.ts'] }, 'if-empty');
  assert.equal(other.opened.status, 422);
  assert.equal(other.body.code, 'MODULE_ENTRY_REQUIRED');
  assert.deepEqual(inputs(other.dir), other.before);
});

test('neither the hub nor a requested upgrade can overwrite a legacy project or its modules', async t => {
  const files = { 'game.mjs': legacy, ...occupied };
  const { dir, opened, before, post, body } = await open(t, files, true);
  assert.equal(opened.status, 409, body.error);
  assert.equal(body.code, 'MODULE_NAME_TAKEN');
  assert.deepEqual(inputs(dir), before);
  const current = await post(openRoute, { folderPath: dir, upgradeModular: 'if-empty' });
  assert.equal(current.status, 200);
  const { project } = await current.json();
  assert.equal(project.diskPath, dir);
  assert.equal(project.isModularTs, false);
  for (const [file, expected] of Object.entries(files))
    assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), expected);
  const baseline = inputs(dir);
  const upgrade = await post('/api/projects/' + project.id + '/upgrade-modular', {});
  assert.equal(upgrade.status, 409);
  assert.deepEqual(inputs(dir), baseline);
  assert.ok(!fs.existsSync(path.join(dir, '.wing/backups')));
});

for (const [file, text, code] of [
  ['game.mjs', "import './missing.mjs';\n" + legacy, 'MODULE_IMPORT'],
  ['game.mjs', 'export const x = 1;\n' + legacy, 'MODULE_SYNTAX'],
  ['src/main.ts', "import './missing';", 'MODULE_IMPORT'],
  ['src/main.ts', 'const x: number = (;', 'MODULE_SYNTAX']
]) {
  test('a failed migration leaves every input intact: ' + file + ' ' + code, async t => {
    const { dir, before, opened, body } = await open(t, { [file]: text }, true);
    assert.equal(opened.status, 422, body.error);
    assert.equal(body.code, code);
    assert.deepEqual(inputs(dir), before);
  });
}

const browser = { skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run Chromium' };
async function stage(t) {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(() => browser.close());
  return async (app, id, expected) => {
    const page = await browser.newPage();
    await page.goto(app.orchestrator.previewOrigin + '/stage.html?project=' + id);
    await page.waitForFunction(() => window.loadedValue || window.__stageBootError);
    assert.equal(await page.evaluate(() => window.__stageBootError || window.loadedValue), expected);
    await page.close();
  };
}

test('a requested conversion runs a staged copy with static, side effect and dynamic imports', browser, async t => {
  const code = `import './side.mjs';
import { value as n } from './number.mjs';
const { extra } = await import('./extra.mjs');
globalThis.loadedValue = globalThis.offset + n + extra;
${legacy}`;
  const { app, dir, before, body, opened } = await open(
    t,
    {
      'game.mjs': code,
      'side.mjs': 'globalThis.offset = 1;',
      'number.mjs': 'export const value = 5;',
      'extra.mjs': 'export const extra = 9;'
    },
    true
  );
  assert.equal(opened.status, 200, body.error);
  assert.notEqual(body.project.diskPath, dir);
  assert.ok(body.project.isModularTs);
  assert.deepEqual(inputs(dir), before);
  await (await stage(t))(app, body.project.id, 15);
});

test(
  'TS-only startup and both generations of unpacked archives run edits across restart and re-export',
  browser,
  async t => {
    const play = await stage(t);
    const filePath = 'src/main.ts';
    const source = value => `import { count } from '../count.mjs';
const n: number = count;
globalThis.loadedValue = '${value}' + n;
${legacy}`;
    const { app, body, post, dir, restart } = await open(
      t,
      {
        [filePath]: source('before'),
        'count.mjs': 'export const count = 7;'
      },
      'if-empty'
    );
    const { id } = body.project;
    const route = '/api/projects/' + id;
    assert.match(fs.readFileSync(path.join(dir, 'game.mjs'), 'utf8'), /src\/main\.ts/);
    await play(app, id, 'before7');
    const exported = async (server, key) => {
      const response = await fetch(server.url + route + '/export/source.zip', {
        headers: { 'x-wing-project-key': key }
      });
      assert.equal(response.status, 200, response.ok ? undefined : await response.text());
      return unzipSync(new Uint8Array(await response.arrayBuffer()));
    };
    const archive = await exported(app, body.project.projectKey);
    assert.match(strFromU8(archive['index.html']), /src="\.\/wing-web\.mjs"/);
    assert.match(strFromU8(archive['game.mjs']), /src\/main\.ts/);
    for (const older of [false, true]) {
      const folderPath = path.join(path.dirname(dir), older ? 'old-site' : 'site');
      const entries = { ...archive };
      if (older) {
        entries['index.html'] = strFromU8(entries['index.html']).replace('./wing-web.mjs', './game.mjs');
        entries['AGENTS.md'] =
          '# Game\n- Entry: `game.mjs`, built from the modules of `src/`; rule tests in `tests/`\n';
        entries['game.mjs'] = entries['wing-web.mjs'];
        delete entries['wing-web.mjs'];
      }
      for (const [name, data] of Object.entries(entries)) {
        fs.mkdirSync(path.dirname(path.join(folderPath, name)), { recursive: true });
        fs.writeFileSync(path.join(folderPath, name), data);
      }
      const opened = await post(openRoute, { folderPath, upgradeModular: 'if-empty' });
      assert.equal(opened.status, 200);
      const { project } = await opened.json();
      const save = await post(
        route + '/files',
        { filePath, baseContent: source('before'), content: source('after') },
        project.projectKey
      );
      assert.equal(save.status, 200);
      assert.deepEqual(fs.readFileSync(path.join(folderPath, 'game.mjs')), Buffer.from(entries['game.mjs']));
      const restarted = await restart();
      await play(restarted, id, 'after7');
      const second = await exported(restarted, project.projectKey);
      assert.equal(strFromU8(second[filePath]), source('after'));
      assert.match(strFromU8(second['wing-web.mjs']), /after/);
    }
  }
);

test('professional table validation rejects bad rows before any backup, fork, file or revision change', async t => {
  const baseContent = '{"enemies":[{"hp":50}]}';
  const filePath = 'tables.json';
  const { app, dir, post, body } = await open(t, { ...GAME, [filePath]: baseContent });
  const baseline = inputs(dir);
  const route = '/api/projects/harbour';
  for (const content of ['{"enemies":{"hp":45}}', '{"numbers":[9007199254740993]}', '{"s":[{"__proto__":1}]}']) {
    for (const guarded of [true, false]) {
      const res = guarded
        ? await post(route + '/files', { filePath, baseContent, content, legacy: true }, body.project.projectKey)
        : await post(route + '/files', { filePath, content });
      assert.equal(res.status, 400);
      assert.equal((await res.json()).code, 'TABLES_INVALID');
      assert.deepEqual(inputs(dir), baseline);
      assert.ok(!fs.existsSync(path.join(dir, '.wing/backups')));
      assert.equal((await fetch(app.url + route)).status, 200);
    }
  }
});

for (const filePath of ['tables.json', 'design.md']) {
  test('the preview, restored copy and in-place rollback refer to the same saved ' + filePath, async t => {
    const data = value =>
      filePath === 'tables.json' ? JSON.stringify({ enemies: { rows: [{ hp: value }] } }) : '# Game ' + value + '\n';
    const { dir, post, body, app } = await open(t, { ...GAME, [filePath]: data(50) });
    const route = '/api/projects/harbour';
    const key = body.project.projectKey;
    const read = (name, base = dir) => fs.readFileSync(path.join(base, name), 'utf8');
    for (const value of [45, 40]) {
      const save = await post(
        route + '/files',
        { filePath, content: data(value), baseContent: read(filePath), legacy: true },
        key
      );
      assert.equal(save.status, 200);
      const history = JSON.parse(read('.wing/revisions.json'));
      const snap = history.revisions.at(-1);
      assert.equal(history.texts[snap.kept[filePath]], data(value));
      assert.equal(snap.previewIdentity, previewIdentity(dir));
      const boot = await fetch(app.orchestrator.previewOrigin + '/games-live/harbour/boot.json?rev=' + snap.revision);
      assert.equal(boot.status, 200);
      if (filePath === 'tables.json') assert.equal((await boot.json()).tables.enemies.rows[0].hp, value);
    }
    for (const copy of [true, false]) {
      const restore = body => post(route + '/rollback', { revision: 2, copy, ...body }, key);
      const scope = await (await restore({ preview: true })).json();
      assert.ok(scope.restored.includes(filePath));
      const done = await restore({ baseline: scope.baseline });
      assert.equal(done.status, 200);
      const result = await done.json();
      assert.equal(read(filePath, result.bundle.project.diskPath), data(45));
      assert.equal(read(filePath), data(copy ? 40 : 45));
    }
  });
}

// Break caught: a folder of a Wing project without `tuning.json` was answered with an error of the file system.
test('a game without a table of values opens as one that has none, and takes values later', async t => {
  const { opened, body, dir, post } = await open(t, GAME);
  assert.equal(opened.status, 200, body.error);
  assert.deepEqual(body.bundle.tuning, { parameters: [] });
  fs.rmSync(path.join(dir, 'tuning.json'));
  assert.equal((await post('/api/projects/harbour/tuning', { values: { speed: 3 } })).status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'tuning.json'), 'utf8')), { parameters: [] });
});

// Break caught: the letters of a bitmap font and its words were missing on the stage, though every export has them.
test('the stage serves the fonts and texts that a game keeps among its assets, as the exports carry them', async t => {
  const texts = {
    'assets/score.fnt': 'info face="Score" size=32\n',
    'assets/words.txt': '港口\n',
    'assets/map.xml': '<map width="20"/>\n',
    'assets/boat.atlas': 'boat.png\n'
  };
  const { app } = await open(t, { ...GAME, ...texts, 'assets/notes.md': 'not for the stage' });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const read = name => fetch(`${previewOrigin}/games-live/harbour/${name}`);
  for (const [name, text] of Object.entries(texts)) {
    const answer = await read(name);
    assert.equal(answer.status, 200, name);
    assert.match(answer.headers.get('content-type'), /^(?:text\/plain|application\/xml); charset=utf-8$/, name);
    assert.equal(await answer.text(), text, name);
  }
  assert.equal((await read('assets/notes.md')).status, 404);
});

// Break caught: an error on the stage, as from an engine too old for the game, answered by writing one of Wing's own
// games over the entry of a game whose code lies under src/.
test('an error on the stage does not replace the entry of a game in modules', async t => {
  const { dir, post } = await open(t, GAME);
  const answer = await post('/api/projects/harbour/auto-heal', { errorMessage: 'no export named createSkinUi' });
  assert.equal(answer.status, 409);
  assert.match((await answer.json()).error, /src\//);
  for (const [name, text] of Object.entries(GAME))
    if (name !== 'wing.project.json') assert.equal(fs.readFileSync(path.join(dir, name), 'utf8'), text);
});
