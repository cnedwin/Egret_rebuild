// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createWingServer } from '../server/index.mjs';
import { commitSources, planProfessionalFile, planSources } from '../server/retro-sources.mjs';
import { WorkspaceManager } from '../server/workspace-manager.mjs';

const main = 'src/main.ts';
const original = 'export const value = 1;\n';
const entry = "import './src/main.ts';\n";
const next = 'export const value = 2;\n';
const codePath = file => '/code-file?path=' + encodeURIComponent(file);

async function fixture(t, { single = false, template = false } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-code-explorer-'));
  const previous = ['HOME', 'USERPROFILE', 'EGRET_WING_HOME'].map(key => [key, process.env[key]]);
  for (const [key] of previous) process.env[key] = home;
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  assert.equal(os.homedir(), home);
  const gamesRoot = path.join(home, 'games');
  const id = template ? 'five-lanterns' : 'explorer';
  const dir = path.join(gamesRoot, id);
  function write(name, content = original) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  }
  write('wing.project.json', JSON.stringify({ id, title: id, mode: '2d', revision: 1 }));
  write('tuning.json', '{"parameters":[]}');
  write('game.mjs', single ? original : entry);
  if (!single) write(main);
  app = await createWingServer({ gamesRoot, protectTemplates: template, port: 0 });
  const url = app.url + '/api/projects/' + id;
  const { project } = await (await fetch(url)).json();
  const key = project.projectKey;
  assert.ok(key);
  const request = async (route, status = 200, body, owner = key) => {
    const response = await fetch(url + route, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(owner ? { 'x-wing-project-key': owner } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await response.text();
    assert.equal(response.status, status, route + ' : ' + text.slice(0, 180));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return JSON.parse(text);
  };
  return { dir, write, request, key, home, url, memory: app.memory };
}

test('the code tree carries only ownership, exact file names and editing policy; a read returns one current source', async t => {
  const { write, request, key } = await fixture(t);
  const extra = [
    'Tests/game.test.ts',
    'tools/paint.mjs',
    'types/player.d.ts',
    'src/local.d.ts',
    'src/guide.js',
    'src/player.spec.ts',
    'src/__tests__/game.ts',
    'src/test/runner.ts',
    'src/tests/run.ts',
    'special/scene.tsx',
    'special/button.jsx',
    'scripts/build.cjs',
    'mesh.mts',
    'logic.cts',
    'shader/sky.wgsl',
    'src/光 水 + 海.glsl',
    'shaders/basic.vert',
    'shaders/basic.frag'
  ];
  for (const name of extra) write(name);
  write('src/effects.ts');
  write('README.md', 'notes');
  const tree = await request('/code-tree');
  assert.equal(tree.projectKey, key);
  assert.deepEqual(tree.files.map(f => f.path).sort(), [main, 'game.mjs', 'src/effects.ts', ...extra].sort());
  for (const row of tree.files) {
    assert.equal(row.editable, row.path === main || row.path === 'src/effects.ts', row.path);
    assert.ok(Object.keys(row).every(key => ['path', 'editable', 'reason'].includes(key)));
    if (!row.editable) assert.ok(row.reason);
    const content = row.path === 'game.mjs' ? entry : original;
    assert.deepEqual(await request(codePath(row.path)), { projectKey: key, path: row.path, content });
  }
  write('tools/bad.mts', Buffer.from([0xc3, 0x28]));
  await request(codePath('tools/bad.mts'), 409);
  const file = 'src/光 水 + 海.glsl';
  const changed = '\uFEFF// 水面\r\n';
  write(file, changed);
  assert.equal((await request(codePath(file))).content, changed);
  // The separate explorer must not feed shader bodies into the existing project bundle.
  assert.equal(
    (await request('')).sourceFiles.some(row => row.path === file),
    false
  );
});

test('the editor and the legacy project file list hide private, generated, linked and nested sources', async t => {
  const { home, dir, write, request } = await fixture(t);
  const hidden = [
    'private/data.ts',
    'src/PRIVATE/key.js',
    'src/.tokens.ts',
    '.wing/cache.ts',
    '.git/cfg.js',
    'private/prefs.json',
    '.cache/a.md',
    'assets/test.ts',
    'src/Assets/index.ts',
    'vendor/dep.js',
    'node_modules/a/index.ts',
    'dist/old.ts',
    'src/vendor/external.ts',
    'build/output.js',
    'out/chunk.js',
    'backups/test.ts',
    'types/egret/engine.d.ts',
    'types/Egret/special.ts',
    'src/nested/src/app.ts'
  ];
  for (const file of hidden) write(file);
  write('src/nested/wing.project.json', '{"id":"nested"}');
  const external = path.join(home, 'outside');
  fs.mkdirSync(external);
  const secret = path.join(external, 'secret.ts');
  fs.writeFileSync(secret, original);
  fs.linkSync(secret, path.join(dir, 'hard.ts'));
  fs.symlinkSync(external, path.join(dir, 'redirect'), process.platform === 'win32' ? 'junction' : 'dir');
  hidden.push('hard.ts', 'redirect/secret.ts', 'src/nested/wing.project.json');
  if (process.platform !== 'win32') {
    fs.symlinkSync(secret, path.join(dir, 'src', 'soft.ts'));
    hidden.push('src/soft.ts');
  }
  for (const route of ['/files', '', '/code-tree']) {
    const result = await request(route);
    const files = result.files ?? result.sourceFiles;
    for (const name of hidden) assert.ok(!files.some(f => f.path === name), route + ' exposed ' + name);
  }
  for (const name of hidden) await request(codePath(name), 400);
  write('src/visible/logic.ts');
  assert.equal((await request(codePath('src/visible/logic.ts'))).content, original);
  write('src/visible/wing.project.json', '{"id":"newOwner"}');
  await request(codePath('src/visible/logic.ts'), 400);
  for (const file of [
    '../outside/secret.ts',
    'src/../game.mjs',
    '/game.mjs',
    'src\\main.ts',
    'src//main.ts',
    'SRC/main.ts',
    'wing.project.json',
    ''
  ]) {
    await request(codePath(file), 400);
  }
  await request(codePath(main) + '&path=x.ts', 400);
  await request('/code-file', 400);
});

test('a code read requires the physical project and never follows its replacement or an oversized file', async t => {
  const { dir, write, request } = await fixture(t);
  write('src/big.ts', Buffer.alloc(4 * 1024 * 1024 + 1, 32));
  const file = (await request('/code-tree')).files.find(f => f.path === 'src/big.ts');
  assert.equal(file.editable, false);
  assert.match(file.reason, /4 MiB/);
  await request(codePath(file.path), 413);
  assert.equal(
    (await request('/files')).files.some(row => row.path === file.path),
    false
  );
  await request('/files', 400, { legacy: true, filePath: file.path, baseContent: '', content: next });
  for (const route of ['/code-tree', codePath(main)]) await request(route, 400, undefined, null);
  fs.renameSync(dir, dir + '-previous');
  fs.cpSync(dir + '-previous', dir, { recursive: true });
  for (const route of ['/code-tree', codePath(main)]) await request(route, 409);
});

test('read-only code stays protected on professional, unkeyed compatibility and batch save paths', async t => {
  const { dir, write, request } = await fixture(t);
  const files = [
    'tests/start.ts',
    'tools/prepare.mjs',
    'src/play.test.ts',
    'src/Tests/start.ts',
    'src/view.d.ts',
    'src/old.js',
    'src/private/hide.ts',
    'src/vendor/old.ts',
    'src/nested/logic.ts',
    'types/custom.d.ts',
    'src/sky.wgsl'
  ];
  for (const name of files) write(name);
  write('src/nested/wing.project.json', '{"id":"other"}');
  for (const filePath of ['game.mjs', ...files]) {
    const baseContent = filePath === 'game.mjs' ? entry : original;
    const draft = { filePath, baseContent, content: next };
    await request('/files', 400, { ...draft, legacy: true });
    await request('/files', 400, { filePath, content: next }, null);
    await request('/ts-files', 400, { edits: [draft] });
    assert.equal(fs.readFileSync(path.join(dir, filePath), 'utf8'), baseContent);
  }
  for (const filePath of [
    'src/missing.test.ts',
    'src/Tests/missing.ts',
    'src/vendor/missing.ts',
    'src/nested/missing.ts'
  ]) {
    await request('/ts-files', 400, { creates: [{ filePath, content: next }] });
    await request('/files', 400, { filePath, content: next }, null);
  }
  write('src/source.ts');
  await request('/ts-files', 400, {
    renames: [{ filePath: 'src/source.ts', to: 'src/new.spec.ts', baseContent: original }]
  });
  const created = await request('/files', 200, { filePath: 'src/helper.ts', content: next }, null);
  assert.equal(created.bundle.project.revision, 2);
  assert.equal(fs.readFileSync(path.join(dir, 'src/helper.ts'), 'utf8'), next);
  write('README.md', 'notes');
  await request('/files', 200, { filePath: 'README.md', legacy: true, baseContent: 'notes', content: 'updated' });
});

test('module names under src preserve their code, revisions and source export even when they resemble build outputs', async t => {
  const { dir, write, request, url } = await fixture(t);
  const sources = {
    'src/target/score.ts': 'export const score = 3;\n',
    'src/build/league.ts': 'export const league = "A";\n',
    'src/dist/route.ts': 'export const route = 1;\n',
    'src/out/log.ts': 'export const log = true;\n',
    'src/export/button.ts': 'export const button = "save";\n'
  };
  for (const [name, text] of Object.entries(sources)) {
    write(name, text);
    write(name.slice(4), '// generated at root only\n');
  }
  const imports = Object.keys(sources)
    .map(name => "import './" + name.slice(4) + "';")
    .join('\n');
  const content = imports + '\n' + next;
  await request('/files', 200, { filePath: main, baseContent: original, content });
  const tree = (await request('/code-tree')).files;
  const latest = JSON.parse(fs.readFileSync(path.join(dir, '.wing/revisions.json'), 'utf8')).revisions.at(-1);
  const response = await fetch(url + '/export/source.zip');
  assert.equal(response.status, 200);
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  for (const [name, text] of Object.entries(sources)) {
    assert.equal(tree.find(row => row.path === name)?.editable, true, name);
    assert.ok(!tree.some(row => row.path === name.slice(4)));
    assert.equal(latest.sourceFiles[name], text);
    assert.equal(strFromU8(files[name]), text);
  }
});

test('hidden, nested and private modules are neither build inputs nor revision contents when an ordinary file is saved', async t => {
  const { dir, write, request } = await fixture(t);
  const ignored = [
    'src/.secret.ts',
    'src/.cache/a.js',
    'src/private/x.ts',
    'src/backups/b.json',
    'src/vendor/gen.ts',
    'src/embedded/main.ts'
  ];
  for (const file of ignored) write(file, '/* keep private bytes */');
  write('src/embedded/wing.project.json', '{"id":"child"}');
  const saved = await request('/files', 200, { filePath: main, baseContent: original, content: next, legacy: true });
  const history = fs.readFileSync(path.join(dir, '.wing/revisions.json'), 'utf8');
  assert.ok(!history.includes('keep private bytes'));
  assert.deepEqual(JSON.parse(history).revisions.at(-1).sourceFiles, { [main]: next });
  write(main);
  write('src/unrelated.ts');
  const revision = saved.bundle.project.revision;
  const restored = await request('/rollback', 200, { revision });
  assert.deepEqual(restored.removed, []);
  assert.equal(fs.readFileSync(path.join(dir, main), 'utf8'), next);
  for (const file of ignored) assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), '/* keep private bytes */');
  assert.equal(fs.readFileSync(path.join(dir, 'src/unrelated.ts'), 'utf8'), original);
});

// Change only ownership or the entry mode during the real backup. The edited
// bytes and the top-level project key stay the same, even on an automatic copy.
for (const scenario of ['nested owner', 'fork destination', 'single to modular', 'modular to single']) {
  test('saving code rechecks the target after backup: ' + scenario, async t => {
    const single = scenario === 'single to modular';
    const template = scenario === 'fork destination';
    const { dir, write, memory } = await fixture(t, { single, template });
    const workspace = new WorkspaceManager({ templatesRoot: path.dirname(dir), protectTemplates: template });
    const source = workspace.requireProject(path.basename(dir));
    const filePath = single ? 'game.mjs' : 'src/child/logic.ts';
    const destination = 'src/other/logic.ts';
    if (!single) write(filePath);
    const edit = { filePath, baseContent: original, content: next };
    const plan = template
      ? planSources(source, { renames: [{ filePath, baseContent: original, to: destination }] })
      : planProfessionalFile(source, edit);
    const target = workspace.ensureWritableTarget(source.id);
    assert.equal(target.autoForked, template);
    const live = file => path.join(target.dir, file);
    const meta = fs.readFileSync(live('wing.project.json'));
    const history = memory.getRevisions(target.id);
    const backup = workspace.saveSnapshotBackup.bind(workspace);
    let backedUp = false;
    workspace.saveSnapshotBackup = (...args) => {
      const result = backup(...args);
      backedUp = true;
      if (single) write(main);
      else if (scenario === 'modular to single') fs.unlinkSync(live(main));
      else {
        const child = path.dirname(live(template ? destination : filePath));
        fs.mkdirSync(child, { recursive: true });
        fs.writeFileSync(path.join(child, 'wing.project.json'), '{"id":"child"}');
      }
      return result;
    };
    assert.throws(() => commitSources(target, plan, workspace, memory, () => ({})), {
      status: 409,
      code: 'MODULE_STALE'
    });
    assert.ok(backedUp);
    assert.equal(fs.readFileSync(live(filePath), 'utf8'), original);
    assert.equal(fs.existsSync(live(destination)), false);
    assert.deepEqual(fs.readFileSync(live('wing.project.json')), meta);
    assert.deepEqual(memory.getRevisions(target.id), history);
  });
}

test('source export keeps declaration files required only by TypeScript outside the editable tree', async t => {
  const { write, url, request } = await fixture(t);
  const types = 'src/vendor/player.d.ts';
  const content = 'export interface Player { name: string }\n';
  write(types, content);
  write('src/vendor/private/other.d.ts', content);
  write(main, "import type { Player } from './vendor/player';\nexport const p: Player = { name: 'p' };\n");
  await request(codePath(types), 400);
  const response = await fetch(url + '/export/source.zip');
  assert.equal(response.status, 200);
  const archive = unzipSync(new Uint8Array(await response.arrayBuffer()));
  assert.equal(strFromU8(archive[types]), content);
  assert.equal(archive['src/vendor/private/other.d.ts'], undefined);
});

test('a move cannot orphan a live dependency, even through a local library', async t => {
  const { dir, write, request } = await fixture(t);
  write(main, "import './vendor/counter';\n");
  write('src/vendor/counter.ts', "import '../helper';\n");
  write('src/helper.ts', original);
  const response = await request('/ts-files', 400, {
    renames: [{ filePath: 'src/helper.ts', to: 'src/renamed.ts', baseContent: original }]
  });
  assert.match(response.error, /vendor\/counter\.ts/);
  assert.equal(fs.readFileSync(path.join(dir, 'src/helper.ts'), 'utf8'), original);
  assert.ok(!fs.existsSync(path.join(dir, 'src/renamed.ts')));
});

test('a referenced CommonJS library is checked but never restored as a writable module', async t => {
  const { dir, write, request } = await fixture(t);
  const library = 'src/vendor/counter.cjs';
  write(library, 'module.exports = 42;\n');
  const content = "import './vendor/counter.cjs';\n" + next;
  const saved = await request('/files', 200, { filePath: main, baseContent: original, content });
  write(main);
  const receipt = await request('/rollback', 200, { revision: saved.bundle.project.revision });
  assert.ok(!receipt.restored.includes(library));
  assert.equal(fs.readFileSync(path.join(dir, main), 'utf8'), content);
});

test('local dependencies in a legacy game.mjs keep their original paths in the archive', async t => {
  const { write, url } = await fixture(t, { single: true });
  const file = 'src/vendor/score.mjs';
  const content = 'export const score = 23;\n';
  const code = "import { score } from './src/vendor/score.mjs';\nexport const value = score;\n";
  write(file, content);
  write('game.mjs', code);
  const response = await fetch(url + '/export/source.zip');
  assert.equal(response.status, 200);
  const archive = unzipSync(new Uint8Array(await response.arrayBuffer()));
  assert.equal(strFromU8(archive['game.mjs']), code);
  assert.equal(strFromU8(archive[file]), content);
});

test('local dependencies used by the game survive save, history and export without becoming editor files', async t => {
  const { dir, write, request, url } = await fixture(t);
  const deps = {
    'src/vendor/score.ts': "import { scale } from '../third_party/scale';\nexport const score = scale * 2;\n",
    'src/third_party/scale.ts': 'export const scale = 37;\n'
  };
  const unused = 'src/vendor/unrelated.ts';
  write(unused, 'export const unrelated = 0;\n');
  for (const [name, text] of Object.entries(deps)) write(name, text);
  const content = "import { score } from './vendor/score';\nexport const value = score;\n";
  const result = await request('/files', 200, { filePath: main, baseContent: original, content });
  const latest = JSON.parse(fs.readFileSync(path.join(dir, '.wing/revisions.json'), 'utf8')).revisions.at(-1);
  const response = await fetch(url + '/export/source.zip');
  assert.equal(response.status, 200);
  const archive = unzipSync(new Uint8Array(await response.arrayBuffer()));
  for (const [name, text] of Object.entries(deps)) {
    assert.equal(latest.sourceFiles[name], text);
    assert.equal(strFromU8(archive[name]), text);
    assert.ok(!result.bundle.sourceFiles.some(f => f.path === name));
    await request(codePath(name), 400);
  }
  assert.match(latest.code, /scale = 37/);
  assert.equal(archive[unused], undefined);
  assert.equal(latest.sourceFiles[unused], undefined);
  write(main);
  const restored = await request('/rollback', 200, { revision: latest.revision });
  assert.equal(fs.readFileSync(path.join(dir, main), 'utf8'), content);
  for (const name of Object.keys(deps)) assert.ok(!restored.restored.includes(name));
  write('src/third_party/scale.ts', 'export const scale = 38;\n');
  write(main);
  await request('/rollback', 409, { revision: latest.revision });
  assert.equal(fs.readFileSync(path.join(dir, main), 'utf8'), original);
  assert.equal(fs.readFileSync(path.join(dir, 'src/third_party/scale.ts'), 'utf8'), 'export const scale = 38;\n');
});

for (const single of [false, true]) {
  test('the project response refuses a linked ' + (single ? 'game.mjs' : main) + ' entry', async t => {
    const { dir, home, url } = await fixture(t, { single });
    const file = path.join(dir, single ? 'game.mjs' : main);
    const outside = path.join(home, 'other.ts');
    fs.writeFileSync(outside, 'export const notOwnedByGame = 5;');
    fs.unlinkSync(file);
    fs.linkSync(outside, file);
    const response = await fetch(url);
    assert.equal(response.status, 409);
    assert.doesNotMatch(await response.text(), /notOwnedByGame/);
  });
}

test('a formerly owned module that is now in another game cannot be reclaimed by an older snapshot', async t => {
  const { dir, write, request } = await fixture(t);
  const name = 'src/other/sub.ts';
  write(name);
  const saved = await request('/files', 200, { filePath: main, baseContent: original, content: next });
  write('src/other/wing.project.json', '{"id":"owner"}');
  write(name, next);
  const revision = saved.bundle.project.revision;
  for (const options of [{ preview: true }, { copy: true }, {}]) {
    const failure = await request('/rollback', 409, { revision, ...options });
    assert.equal(failure.code, 'REVISION_INVALID');
  }
  assert.equal(fs.readFileSync(path.join(dir, name), 'utf8'), next);
});

test('game.mjs stays editable in a single-file template and its first saved copy remains single-file', async t => {
  const { dir, request, write } = await fixture(t, { single: true, template: true });
  write('src/helper.ts');
  const result = await request('/files', 200, {
    legacy: true,
    filePath: 'game.mjs',
    baseContent: original,
    content: next
  });
  assert.equal(result.autoForked, true);
  assert.equal(result.bundle.project.isModularTs, false);
  assert.equal(result.bundle.code, next);
  const { files } = await request('/code-tree');
  assert.equal(files.find(f => f.path === 'game.mjs').editable, true);
  assert.equal(files.find(f => f.path === 'src/helper.ts').editable, false);
  assert.equal(fs.readFileSync(path.join(dir, 'game.mjs'), 'utf8'), original);
});
