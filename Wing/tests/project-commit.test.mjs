// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  commitProject,
  readProject,
  projectReceipt,
  reserveProjectOperation,
  latestProjectReceipts
} from '../server/project/commit.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-commit-'));
  const dir = path.join(root, 'project');
  fs.mkdirSync(dir);
  const alias = path.join(root, 'alias');
  fs.symlinkSync(dir, alias, 'junction');
  // The commit records follow Wing's home: each case keeps its own, and none reach the user's.
  const variable = process.platform === 'win32' ? 'USERPROFILE' : 'HOME';
  const saved = { [variable]: process.env[variable], EGRET_WING_HOME: process.env.EGRET_WING_HOME };
  process.env[variable] = root;
  process.env.EGRET_WING_HOME = path.join(root, '.egret-wing');
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
  for (const name of ['a', 'b']) fs.writeFileSync(path.join(dir, name), 'old');
  return { dir, alias, read };
}

const pair = text => ({ a: { before: 'old', after: text }, b: { before: 'old', after: text } });

test('one physical project admits just one writer against a baseline across processes', async t => {
  const { dir, alias, read } = fixture(t);
  const module = new URL('../server/project/commit.mjs', import.meta.url).href;
  const writer = (root, text) => {
    const cmd =
      'import {commitProjectSync} from ' +
      JSON.stringify(module) +
      ';try{commitProjectSync(process.argv[1],JSON.parse(process.argv[2]))}catch(e){if(e.status!==409)throw e;process.exitCode=9}';
    const child = spawn(
      process.execPath,
      ['--input-type=module', '-e', cmd, root, JSON.stringify({ changes: pair(text) })],
      { stdio: 'inherit' }
    );
    return once(child, 'exit').then(([code]) => code);
  };
  assert.deepEqual((await Promise.all([writer(dir, 'one'), writer(alias, 'two')])).sort(), [0, 9]);
  assert.equal(read('a'), read('b'));
  assert.notEqual(read('a'), 'old');
});

test('a reader never splices bytes across processes and releases the writer after its callback', async t => {
  const { dir, alias, read } = fixture(t);
  const module = new URL('../server/project/commit.mjs', import.meta.url).href;
  const cmd =
    'import {commitProjectSync} from ' +
    JSON.stringify(module) +
    ";try{commitProjectSync(process.argv[1],JSON.parse(process.argv[2]))}catch(e){if(e.code!=='PROJECT_BUSY')throw e;process.exitCode=9}";
  readProject(dir, () => {
    assert.equal(read('a'), 'old');
    const proc = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', cmd, alias, JSON.stringify({ changes: pair('new') })],
      { timeout: 5000 }
    );
    assert.equal(proc.status, 9, String(proc.stderr));
    assert.equal(read('b'), 'old');
  });
  await commitProject(dir, { changes: pair('new') });
  assert.deepEqual([read('a'), read('b')], ['new', 'new']);
});

test('sequential claims and commits reuse one worker without retaining file handles or claims', async t => {
  const { dir, read } = fixture(t);
  const workers = new Set();
  const observe = thread => workers.add(thread);
  process.on('worker', observe);
  t.after(() => process.off('worker', observe));
  const { claim } = await reserveProjectOperation(dir, 'first', 'hash');
  const saved = await commitProject(dir, { operationId: 'first', requestHash: 'hash', claim, changes: pair('next') });
  assert.equal(saved.seq, 1);
  assert.equal(read('a'), 'next');
  assert.equal((await reserveProjectOperation(dir, 'second', 'other')).state, 'reserved');
  assert.equal(workers.size, 1);
  const [thread] = workers;
  await thread.terminate();
  assert.equal((await reserveProjectOperation(dir, 'first', 'hash')).seq, 1);
  assert.equal(workers.size, 2);
});

test('a stalled claim identifies its phase for verification instead of an internal server error', async t => {
  const { dir } = fixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = reserveProjectOperation(dir, 'stalled', 'hash');
  t.mock.timers.tick(30001);
  await assert.rejects(pending, { status: 503, code: 'PROJECT_COMMIT_TIMEOUT', phase: 'reserve' });
});

test('a reserved operation has one owner, one durable receipt and no second write on retry', async t => {
  const { dir, alias, read } = fixture(t);
  const { claim } = await reserveProjectOperation(dir, 'op', 'digest');
  assert.ok(claim);
  assert.equal((await reserveProjectOperation(alias, 'op', 'digest')).state, 'pending');
  const plan = {
    operationId: 'op',
    requestHash: 'digest',
    changes: pair('new'),
    kind: 'sound',
    key: 'select',
    result: { url: 'clip' }
  };
  await assert.rejects(commitProject(dir, plan), { status: 409 });
  await assert.rejects(reserveProjectOperation(dir, 'op', 'other'), { status: 409 });
  assert.equal(read('a'), 'old');
  const first = await commitProject(dir, { ...plan, claim });
  assert.equal(first.seq, 1);
  assert.equal((await projectReceipt(alias, 'op')).result.url, 'clip');
  const second = await commitProject(alias, {
    changes: { a: { before: 'new', after: 'other' } },
    kind: 'sound',
    key: 'select'
  });
  assert.equal(second.seq, 2);
  assert.equal((await commitProject(dir, { ...plan, claim })).replayed, true);
  assert.equal(read('a'), 'other');
  assert.deepEqual(
    latestProjectReceipts(dir, 'sound').map(r => r.seq),
    [2]
  );
});

test('a missing path differs from empty bytes and a path outside the project never commits', async t => {
  const { dir, read } = fixture(t);
  for (const file of ['../x', '/escaped', 'a/../b', 'a\\b']) {
    await assert.rejects(commitProject(dir, { changes: { [file]: { before: null, after: 'oops' } } }), { status: 409 });
  }
  await assert.rejects(commitProject(dir, { changes: { ...pair('bad'), x: { before: '', after: 'oops' } } }), {
    status: 409
  });
  assert.equal(read('a'), 'old');
  await commitProject(dir, { changes: { 'src/nested.ts': { before: null, after: '' } } });
  assert.equal(
    readProject(dir, () => read('src/nested.ts')),
    ''
  );
});

// Only the disposable child intercepts its own verified renames. Stop after the OS has really replaced a file.
async function interrupt(dir, at, recovering = false) {
  const module = new URL('../server/project/commit.mjs', import.meta.url).href;
  const cmd = [
    "import fs from 'node:fs'; import path from 'node:path';",
    'import {commitProjectSync,readProject} from ' + JSON.stringify(module) + ';',
    'const dir=process.argv[1], original=fs.renameSync;',
    'let count=0;fs.renameSync=(from,to)=>{original(from,to); if(path.dirname(to)===fs.realpathSync.native(dir)&&++count===' +
      at +
      ')process.exit(72);};',
    recovering ? 'readProject(dir,()=>{});' : 'commitProjectSync(dir,JSON.parse(process.argv[2]));'
  ].join('\n');
  const plan = { changes: pair('new'), operationId: 'disconnected' };
  const child = spawn(process.execPath, ['--input-type=module', '-e', cmd, dir, JSON.stringify(plan)], {
    stdio: 'inherit'
  });
  assert.equal((await once(child, 'exit'))[0], 72);
}

test('a reader cannot mistake a live writer between durable prepare and replace for a crashed one', t => {
  const { dir, alias, read } = fixture(t);
  const module = JSON.stringify(new URL('../server/project/commit.mjs', import.meta.url).href);
  const reader =
    'import {readProject} from ' +
    module +
    ';try{readProject(process.argv[1],()=>{})}catch(e){if(e.code!=="PROJECT_BUSY")throw e;process.exitCode=9}';
  const writer = [
    "import {DatabaseSync} from 'node:sqlite';import {spawnSync} from 'node:child_process';",
    'import {commitProjectSync} from ' + module + ';',
    'const original=DatabaseSync.prototype.exec;let first=true;',
    'DatabaseSync.prototype.exec=function(sql){const result=original.call(this,sql);',
    'if(first&&sql==="COMMIT"){first=false;',
    'const other=spawnSync(process.execPath,["--input-type=module","-e",process.argv[3],process.argv[2]],{timeout:5000});',
    'if(other.status!==9) throw new Error("concurrent reader status "+other.status);',
    '}return result};commitProjectSync(process.argv[1],JSON.parse(process.argv[4]));'
  ].join('\n');
  const child = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', writer, dir, alias, reader, JSON.stringify({ changes: pair('new') })],
    { timeout: 10000 }
  );
  assert.equal(child.status, 0, String(child.stderr));
  assert.deepEqual([read('a'), read('b')], ['new', 'new']);
});

test('restart repairs interrupted swaps and may itself be interrupted without losing the original', async t => {
  const { dir, alias, read } = fixture(t);
  await interrupt(dir, 2);
  assert.equal(read('b'), 'new');
  await interrupt(alias, 1, true);
  assert.deepEqual(
    readProject(dir, () => [read('a'), read('b')]),
    ['old', 'old']
  );
  assert.notEqual((await projectReceipt(dir, 'disconnected')).state, 'committed');
});

test('recovery quarantines a third version before touching any other file', async t => {
  const { dir, read } = fixture(t);
  await interrupt(dir, 1);
  fs.writeFileSync(path.join(dir, 'b'), 'external');
  assert.throws(() => readProject(dir, () => {}), { code: 'PROJECT_RECOVERY' });
  await assert.rejects(commitProject(dir, { changes: pair('other') }), { code: 'PROJECT_RECOVERY' });
  assert.deepEqual([read('a'), read('b')], ['new', 'external']);
});

test('standalone MCP reads expose a guarded baseline and an older writer cannot overwrite a newer one', async t => {
  const { dir, read } = fixture(t);
  const home = path.dirname(dir);
  const personal = path.join(home, 'projects');
  fs.mkdirSync(personal);
  const root = path.join(personal, 'story');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'wing.project.json'), '{"id":"story","revision":1}');
  fs.writeFileSync(path.join(root, 'game.mjs'), 'export const value = 1;');
  fs.writeFileSync(path.join(root, 'tuning.json'), '{"parameters":[{"key":"speed","value":1}]}');
  const call = (name, args = {}) => {
    const result = spawnSync(process.execPath, [path.join(import.meta.dirname, '../bin/egret-wing-mcp.mjs')], {
      env: { ...process.env, EGRET_WING_HOME: home },
      timeout: 10000,
      encoding: 'utf8',
      input:
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: { projectId: 'story', ...args } }
        }) + '\n'
    });
    assert.equal(result.status, 0, result.stderr);
    const reply = JSON.parse(result.stdout);
    return reply.error ?? JSON.parse(reply.result.content[0].text);
  };
  const { baseVersion } = call('wing_get_project');
  assert.ok(baseVersion);
  assert.equal(call('wing_patch_tuning', { baseVersion, values: { speed: 2 } }).ok, true);
  assert.notEqual(call('wing_patch_tuning', { baseVersion, values: { speed: 9 } }).ok, true);
  assert.equal(call('wing_get_project').tuning.parameters[0].value, 2);
});
