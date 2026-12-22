// SPDX-License-Identifier: Apache-2.0
// The durable-file helper: a write is whole at every step, survives a process killed at any step, keeps one readable
// generation back, never writes over bytes it could not read, and treats a failed read as an error. Processes changing
// one file at once keep every change that reports success, wait a bounded time for each other, and a process that dies
// while it changes the file holds up nobody.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  filesKeptAside,
  lockOf,
  onStorageProblem,
  readJsonChecked,
  readJsonOr,
  removeDurable,
  updateJsonDurable,
  withFileLock,
  writeFileDurable,
  writeJsonDurable
} from '../server/durable-file.mjs';

const helper = path.resolve(import.meta.dirname, '..', 'server', 'durable-file.mjs');
const WRITE_CALLS = ['writeFileSync', 'renameSync', 'openSync', 'fsyncSync'];

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-durable-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const json = value => JSON.stringify(value, null, 2) + '\n';
const bytesOf = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const leftovers = dir => fs.readdirSync(dir).filter(name => name.endsWith('.tmp'));

/** Makes the `n`-th call, counted over `names` of the `fs` module, throw. Returns how many calls were made. */
function failAt(t, n, names = WRITE_CALLS, error = () => Object.assign(new Error('stopped'), { code: 'EIO' })) {
  let calls = 0;
  for (const name of names) {
    const original = fs[name];
    t.mock.method(fs, name, function (...args) {
      if (++calls === n) throw error(name, args);
      return original.apply(this, args);
    });
  }
  return () => calls;
}

/** Records the calls of `names` in order, as `[name, ...arguments]`. */
function record(t, names) {
  const calls = [];
  for (const name of names) {
    const original = fs[name];
    t.mock.method(fs, name, function (...args) {
      calls.push([name, ...args]);
      return original.apply(this, args);
    });
  }
  return calls;
}

function problems(t) {
  const told = [];
  t.after(onStorageProblem(problem => told.push(problem)));
  return told;
}

/**
 * Starts `source` as an ES module in a process of its own with `args`. It may write `ready` on a line of its own and
 * wait for a line on its input, so that several start their work together. Resolves `done` with its exit, its output
 * lines and its errors. `stop` ends it before it is done: a folder with a file it has open cannot be removed on Windows.
 */
function child(t, source, args) {
  const proc = spawn(process.execPath, ['--input-type=module', '-e', source, ...args], { stdio: 'pipe' });
  t.after(() => proc.kill('SIGKILL'));
  let out = '';
  let err = '';
  let readied;
  const ready = new Promise(resolve => (readied = resolve));
  proc.stdout.on('data', data => {
    out += data;
    if (out.split('\n').includes('ready')) readied();
  });
  proc.stderr.on('data', data => (err += data));
  const done = new Promise(resolve =>
    proc.on('exit', (code, signal) => resolve({ code, signal, lines: out.split('\n').filter(Boolean), err }))
  );
  const stop = () => (proc.kill('SIGKILL'), done);
  return { ready, done, stop, go: () => proc.stdin.end('go\n') };
}

const HELPER_URL = JSON.stringify(pathToFileURL(helper).href);
test('a write replaces the file, keeps the previous bytes as .bak and writes nothing for equal bytes', t => {
  const dir = tempDir(t, 'basic');
  const file = path.join(dir, 'nested', 'settings.json');
  assert.deepEqual(writeJsonDurable(file, { a: 1 }), { changed: true });
  assert.equal(bytesOf(file), json({ a: 1 }));
  assert.equal(fs.existsSync(file + '.bak'), false);
  assert.deepEqual(writeJsonDurable(file, { a: 2 }), { changed: true });
  assert.equal(bytesOf(file), json({ a: 2 }));
  assert.equal(bytesOf(file + '.bak'), json({ a: 1 }));
  assert.deepEqual(writeJsonDurable(file, { a: 2 }), { changed: false });
  assert.equal(bytesOf(file + '.bak'), json({ a: 1 }));
  assert.deepEqual(writeFileDurable(path.join(dir, 'plain.txt'), 'x', { keepPrevious: false }), { changed: true });
  writeFileDurable(path.join(dir, 'plain.txt'), 'y', { keepPrevious: false });
  assert.equal(fs.existsSync(path.join(dir, 'plain.txt.bak')), false);
  assert.deepEqual(leftovers(path.dirname(file)), []);
  assert.deepEqual(readJsonChecked(file), { value: { a: 2 }, bytes: fs.readFileSync(file), source: 'file' });
});

test('a write that fails at any call leaves the old or the new bytes, a whole backup and no temporary file', async t => {
  const before = json({ version: 'before' });
  const after = { version: 'after' };
  let completed = false;
  for (let n = 1; n < 40 && !completed; n++) {
    await t.test(`failing call ${n}`, t => {
      const dir = tempDir(t, 'fail');
      const file = path.join(dir, 'workspace.json');
      fs.writeFileSync(file, before);
      fs.writeFileSync(file + '.bak', json({ version: 'older' }));
      const calls = failAt(t, n);
      try {
        writeJsonDurable(file, after);
        completed = calls() < n;
      } catch (error) {
        assert.equal(error.code, 'EIO');
      }
      t.mock.restoreAll();
      assert.ok([before, json(after)].includes(bytesOf(file)), bytesOf(file));
      assert.ok([json({ version: 'older' }), before].includes(bytesOf(file + '.bak')), bytesOf(file + '.bak'));
      assert.deepEqual(leftovers(dir), []);
      assert.ok(['before', 'after'].includes(readJsonChecked(file).value.version));
    });
  }
  assert.ok(completed, 'a write completes once no call fails');
});

test('a process killed at any step of a write leaves the old or the new bytes, and its leftovers are swept', t => {
  const before = json({ version: 'before' });
  let completed = false;
  for (let n = 1; n < 40 && !completed; n++) {
    const dir = tempDir(t, 'crash');
    const file = path.join(dir, 'providers.local.json');
    fs.writeFileSync(file, before);
    const child = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import fs from 'node:fs';
const { writeJsonDurable } = await import(${JSON.stringify(pathToFileURL(helper).href)});
let calls = 0;
for (const name of ${JSON.stringify(WRITE_CALLS)}) {
  const original = fs[name];
  fs[name] = function (...args) {
    if (++calls === ${n}) process.kill(process.pid, 'SIGKILL');
    return original.apply(this, args);
  };
}
writeJsonDurable(${JSON.stringify(file)}, { version: 'after' });`
      ],
      { encoding: 'utf8' }
    );
    completed = child.status === 0;
    if (!completed) assert.ok(child.signal === 'SIGKILL' || child.status !== 0, child.stderr);
    assert.ok([before, json({ version: 'after' })].includes(bytesOf(file)), `step ${n}: ${bytesOf(file)}`);
    const backup = bytesOf(file + '.bak');
    assert.ok(backup === null || backup === before, `step ${n}: ${backup}`);
    // A temporary file the crash left is removed by the next write of the file once it is an hour old.
    const stale = leftovers(dir);
    for (const name of stale) {
      const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
      fs.utimesSync(path.join(dir, name), old, old);
    }
    writeJsonDurable(file, { version: 'next' });
    assert.deepEqual(leftovers(dir), [], `step ${n}`);
    assert.equal(readJsonChecked(file).value.version, 'next');
  }
  assert.ok(completed, 'a write completes once nothing stops it');
});

test('an unreadable file with a good backup is kept aside before the backup takes its place, and the caller is told', t => {
  const dir = tempDir(t, 'restore');
  const file = path.join(dir, 'workspace.json');
  const told = problems(t);
  writeJsonDurable(file, { root: 'D:/MyGames', list: [1] });
  writeJsonDurable(file, { root: 'D:/MyGames', list: [1, 2] });
  fs.writeFileSync(file, '{"root": "D:/MyG');
  const calls = record(t, ['writeFileSync', 'renameSync']);
  const read = readJsonChecked(file, { fallback: { root: null } });
  t.mock.restoreAll();
  assert.equal(read.source, 'previous');
  assert.deepEqual(read.value, { root: 'D:/MyGames', list: [1] });
  assert.equal(bytesOf(file), json({ root: 'D:/MyGames', list: [1] }));
  const [aside] = filesKeptAside(dir);
  assert.equal(aside.name, 'workspace.json');
  assert.equal(bytesOf(aside.file), '{"root": "D:/MyG');
  assert.deepEqual(told, [read.problem]);
  assert.equal(told[0].code, 'RESTORED_FROM_PREVIOUS');
  assert.equal(told[0].movedTo, aside.file);
  assert.equal(told[0].restoredFrom, file + '.bak');
  // The unreadable bytes were safe under the other name before anything was renamed onto the file.
  const keptAt = calls.findIndex(([name, target]) => name === 'writeFileSync' && target === aside.file);
  const replacedAt = calls.findIndex(([name, , target]) => name === 'renameSync' && target === file);
  assert.ok(keptAt >= 0 && keptAt < replacedAt, JSON.stringify(calls));
});

test('an unreadable file without a backup is renamed aside and reads as the fallback; an absent one is not restored', t => {
  const dir = tempDir(t, 'aside');
  const file = path.join(dir, 'workspace.json');
  const told = problems(t);
  fs.writeFileSync(file, '');
  const read = readJsonChecked(file, { fallback: { root: 'home' } });
  assert.deepEqual(read.value, { root: 'home' });
  assert.equal(read.source, 'default');
  assert.equal(read.problem.code, 'MOVED_ASIDE');
  assert.equal(fs.existsSync(file), false);
  assert.equal(bytesOf(read.problem.movedTo), '');
  assert.deepEqual(told, [read.problem]);
  // Bytes that parse but fail validation are kept aside the same way.
  fs.writeFileSync(file, '[]');
  const invalid = readJsonChecked(file, { fallback: {}, validate: value => !Array.isArray(value) });
  assert.equal(invalid.problem.code, 'MOVED_ASIDE');
  assert.equal(bytesOf(invalid.problem.movedTo), '[]');
  // A file removed on purpose stays removed, although its backup is there.
  writeJsonDurable(file, { a: 1 });
  writeJsonDurable(file, { a: 2 });
  fs.rmSync(file);
  assert.deepEqual(readJsonChecked(file, { fallback: { a: 0 } }), { value: { a: 0 }, bytes: null, source: 'default' });
  assert.equal(told.length, 2);
  // Removing a file takes its backup with it and leaves the bytes kept aside.
  writeJsonDurable(file, { a: 3 });
  removeDurable(file);
  assert.equal(fs.existsSync(file + '.bak'), false);
  assert.equal(filesKeptAside(dir).length, 2);
  assert.deepEqual(readJsonOr(file, { a: 0 }), { a: 0 });
});

test('a write that finds unreadable bytes keeps them aside instead of making them the backup', t => {
  const dir = tempDir(t, 'unreadable-write');
  const file = path.join(dir, 'pins.json');
  const told = problems(t);
  writeJsonDurable(file, { pins: [1] });
  writeJsonDurable(file, { pins: [1, 2] });
  fs.writeFileSync(file, '{"pins": [1, 2');
  writeJsonDurable(file, { pins: [3] });
  assert.equal(bytesOf(file + '.bak'), json({ pins: [1] }));
  assert.equal(told.length, 1);
  assert.equal(told[0].code, 'UNREADABLE_REPLACED');
  assert.equal(bytesOf(told[0].movedTo), '{"pins": [1, 2');
});

test('a read that keeps failing is an error, and writes nothing; a brief one is retried', t => {
  const dir = tempDir(t, 'busy');
  const file = path.join(dir, 'workspace.json');
  writeJsonDurable(file, { root: 'D:/MyGames' });
  const original = fs.readFileSync;
  const busy = count => {
    let left = count;
    t.mock.method(fs, 'readFileSync', function (target, ...rest) {
      if (target === file && left-- > 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      return original.call(this, target, ...rest);
    });
  };
  busy(6);
  const writes = record(t, ['writeFileSync', 'renameSync']);
  assert.throws(() => updateJsonDurable(file, { fallback: {} }, cfg => ({ ...cfg, recent: ['x'] })), { code: 'EBUSY' });
  busy(6);
  assert.throws(() => readJsonOr(file, {}), { code: 'EBUSY' });
  assert.deepEqual(writes, []);
  t.mock.restoreAll();
  assert.equal(bytesOf(file), json({ root: 'D:/MyGames' }));
  busy(5);
  assert.deepEqual(readJsonOr(file, {}), { root: 'D:/MyGames' });
  // Any other failure of a read is not retried.
  t.mock.restoreAll();
  let reads = 0;
  t.mock.method(fs, 'readFileSync', function (target, ...rest) {
    if (target === file) {
      reads++;
      throw Object.assign(new Error('io'), { code: 'EIO' });
    }
    return original.call(this, target, ...rest);
  });
  assert.throws(() => readJsonOr(file, {}), { code: 'EIO' });
  assert.equal(reads, 1);
});

test('two interleaved updates keep both changes; a stale expectation is refused', t => {
  const dir = tempDir(t, 'update');
  const file = path.join(dir, 'workspace.json');
  writeJsonDurable(file, { list: [] });
  let nested = false;
  let runs = 0;
  const result = updateJsonDurable(file, { fallback: { list: [] } }, value => {
    runs++;
    if (!nested) {
      nested = true;
      updateJsonDurable(file, { fallback: { list: [] } }, other => {
        other.list.push('other process');
      });
    }
    value.list.push('this process');
  });
  assert.equal(runs, 2);
  assert.deepEqual(result.value, { list: ['other process', 'this process'] });
  assert.deepEqual(readJsonOr(file, null), { list: ['other process', 'this process'] });
  assert.throws(() => writeFileDurable(file, 'x', { expected: Buffer.from('not what is there') }), {
    code: 'FILE_CHANGED'
  });
  const fresh = path.join(dir, 'fresh.json');
  writeFileDurable(fresh, '{}', { expected: null });
  assert.throws(() => writeFileDurable(fresh, '[]', { expected: null }), { code: 'FILE_CHANGED' });
  assert.throws(() => writeJsonDurable(fresh, undefined), { code: 'INVALID_VALUE' });
  assert.throws(() => writeJsonDurable(fresh, { a: 1 }, { validate: value => value.a === 2 }), {
    code: 'INVALID_VALUE'
  });
  assert.equal(bytesOf(fresh), '{}');
});

// Each process adds its own items to one list, as fast as it can, all of them starting together.
const UPDATER = `
const { updateJsonDurable } = await import(${HELPER_URL});
const [file, tag, count] = process.argv.slice(1);
process.stdout.write('ready\\n');
await new Promise(resolve => process.stdin.once('data', resolve));
const ok = [];
const refused = [];
for (let i = 0; i < Number(count); i++) {
  try {
    updateJsonDurable(file, { fallback: { items: [] }, flush: false }, value => {
      value.items.push(tag + '-' + i);
    });
    ok.push(tag + '-' + i);
  } catch (error) {
    refused.push(error.code || error.message);
  }
}
process.stdout.write(JSON.stringify({ ok, refused }) + '\\n');
process.exit(0);
`;

test('processes updating one file at once keep every change that reports success', async t => {
  const dir = tempDir(t, 'processes');
  const file = path.join(dir, 'workspace.json');
  const runs = ['a', 'b', 'c'].map(tag => child(t, UPDATER, [file, tag, '100']));
  await Promise.all(runs.map(run => run.ready));
  for (const run of runs) run.go();
  const results = await Promise.all(runs.map(run => run.done));
  const reported = results.map(({ code, lines, err }) => {
    assert.equal(code, 0, err);
    return JSON.parse(lines.at(-1));
  });
  const kept = readJsonOr(file, null).items;
  const succeeded = reported.flatMap(result => result.ok);
  // A change that waited too long is refused as busy and left out; none that reported success is missing.
  assert.deepEqual(
    reported.flatMap(result => result.refused).filter(code => code !== 'FILE_BUSY'),
    []
  );
  assert.equal(kept.length, succeeded.length, `${succeeded.length} reported, ${kept.length} kept`);
  assert.deepEqual([...kept].sort(), [...succeeded].sort());
  assert.ok(succeeded.length > 0);
});

test('an update waits a bounded time for a process that holds the file, then is refused with nothing written', async t => {
  const dir = tempDir(t, 'held');
  const file = path.join(dir, 'workspace.json');
  writeJsonDurable(file, { items: [] });
  // The other process holds the file for two seconds in the middle of its own update.
  const holder = child(
    t,
    `const { updateJsonDurable } = await import(${HELPER_URL});
const fs = await import('node:fs');
updateJsonDurable(process.argv[1], { fallback: { items: [] } }, value => {
  fs.writeSync(1, 'ready\\n');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
  value.items.push('other');
});`,
    [file]
  );
  await holder.ready;
  const before = fs.readFileSync(file);
  const started = performance.now();
  assert.throws(
    () =>
      updateJsonDurable(file, { fallback: { items: [] }, wait: 300 }, value => {
        value.items.push('this');
      }),
    error => error.code === 'FILE_BUSY' && error.file === file
  );
  const waited = performance.now() - started;
  assert.ok(waited >= 250 && waited < 1900, `waited ${Math.round(waited)} ms`);
  assert.deepEqual(fs.readFileSync(file), before);
  assert.equal((await holder.done).code, 0);
  // Once the other process is done, the update starts from its result.
  updateJsonDurable(file, { fallback: { items: [] } }, value => {
    value.items.push('this');
  });
  assert.deepEqual(readJsonOr(file, null).items, ['other', 'this']);
});

test('a process that changes a file without a break lets another one have its turn', async t => {
  const file = path.join(tempDir(t, 'turns'), 'workspace.json');
  // Each hold is as long as a write on a slow disk, and the next one follows at once.
  const holder = child(
    t,
    `const { lockOf, withFileLock } = await import(${HELPER_URL});
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
for (let i = 0; i < 400; i++) {
  withFileLock(lockOf(process.argv[1]), () => pause(150), { wait: 60000 });
  if (i === 3) console.log('ready');
}`,
    [file]
  );
  await holder.ready;
  // The two compete all the time, and the wait is far below the usual one.
  try {
    for (let i = 0; i < 4; i++)
      assert.equal(
        withFileLock(lockOf(file), () => i, { wait: 2000 }),
        i
      );
  } finally {
    await holder.stop();
  }
});

test('a process that dies in the middle of an update holds up no later update', async t => {
  const dir = tempDir(t, 'died');
  const file = path.join(dir, 'workspace.json');
  writeJsonDurable(file, { items: ['first'] });
  const killed = child(
    t,
    `const { updateJsonDurable } = await import(${HELPER_URL});
const fs = await import('node:fs');
updateJsonDurable(process.argv[1], { fallback: { items: [] } }, value => {
  value.items.push('never');
  fs.writeSync(2, 'killed');
  process.kill(process.pid, 'SIGKILL');
});`,
    [file]
  );
  // The child says so before it kills itself. A POSIX system reports the signal; Windows ends a process that kills
  // itself with exit code 1 and no signal.
  const { code, signal, err } = await killed.done;
  assert.ok(err.endsWith('killed'), err);
  if (process.platform === 'win32') assert.equal(code, 1, err);
  else assert.equal(signal, 'SIGKILL', err);
  // Not waiting at all: the system let the dead process's lock go.
  updateJsonDurable(file, { fallback: { items: [] }, wait: 0 }, value => {
    value.items.push('next');
  });
  assert.deepEqual(readJsonOr(file, null).items, ['first', 'next']);
  // What the dead process had begun is gone; the lock stays, empty, for the next change.
  assert.deepEqual(fs.readdirSync(dir).sort(), ['.workspace.json.lock', 'workspace.json', 'workspace.json.bak']);
  assert.equal(fs.statSync(path.join(dir, '.workspace.json.lock')).size, 0);
});

test('the temporary file is created exclusively and flushed, and on POSIX the folder is flushed after the rename', t => {
  const dir = tempDir(t, 'flush');
  const file = path.join(dir, 'taste-profile.json');
  fs.writeFileSync(file, json({ a: 0 }));
  const calls = record(t, ['writeFileSync', 'renameSync', 'fsyncSync']);
  writeJsonDurable(file, { a: 1 }, { keepPrevious: false });
  t.mock.restoreAll();
  const names = calls.map(([name]) => name);
  assert.equal(names.filter(name => name === 'writeFileSync').length, 1);
  const writeAt = names.indexOf('writeFileSync');
  const renameAt = names.indexOf('renameSync');
  const [, temp, , options] = calls[writeAt];
  assert.equal(path.dirname(temp), dir);
  assert.match(path.basename(temp), /^\.taste-profile\.json\.[0-9a-f-]{36}\.tmp$/);
  assert.equal(options.flag, 'wx');
  assert.equal(options.flush, true);
  // The file's bytes are flushed before the rename, the folder's entry after it.
  assert.ok(names.slice(writeAt, renameAt).includes('fsyncSync'), names.join());
  assert.deepEqual(calls[renameAt], ['renameSync', temp, file]);
  assert.deepEqual(names.slice(renameAt + 1), process.platform === 'win32' ? [] : ['fsyncSync']);
  // A cache may give up the flushes; the write is still whole.
  const quiet = record(t, ['writeFileSync', 'fsyncSync']);
  writeJsonDurable(file, { a: 2 }, { flush: false, keepPrevious: false });
  assert.deepEqual(
    quiet.map(([name, , , options]) => [name, options?.flush]),
    [['writeFileSync', false]]
  );
  assert.equal(bytesOf(file), json({ a: 2 }));
});

test('a folder or a link is not replaced', t => {
  const dir = tempDir(t, 'regular');
  const folder = path.join(dir, 'workspace.json');
  fs.mkdirSync(folder);
  assert.throws(() => writeJsonDurable(folder, {}), { code: 'FILE_NOT_REGULAR' });
  const target = path.join(dir, 'target.json');
  fs.writeFileSync(target, '{}');
  const link = path.join(dir, 'link.json');
  try {
    fs.symlinkSync(target, link);
  } catch {
    return; // Creating a link needs a privilege on some Windows accounts.
  }
  assert.throws(() => writeJsonDurable(link, { a: 1 }), { code: 'FILE_NOT_REGULAR' });
  assert.equal(bytesOf(target), '{}');
});

test('a file keeps the permissions it is given, and so does its backup', { skip: process.platform === 'win32' }, t => {
  const dir = tempDir(t, 'mode');
  const file = path.join(dir, 'providers.local.json');
  writeJsonDurable(file, { key: 'a' }, { mode: 0o600 });
  writeJsonDurable(file, { key: 'b' }, { mode: 0o600 });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(file + '.bak').mode & 0o777, 0o600);
  // Without a mode a file keeps its own.
  const other = path.join(dir, 'workspace.json');
  fs.writeFileSync(other, '{}');
  fs.chmodSync(other, 0o640);
  writeJsonDurable(other, { a: 1 });
  assert.equal(fs.statSync(other).mode & 0o777, 0o640);
  // Bytes kept aside keep the permissions of the file they came from.
  fs.writeFileSync(file, '{"key": ');
  const read = readJsonChecked(file, { fallback: {} });
  assert.equal(read.source, 'previous');
  assert.equal(fs.statSync(read.problem.movedTo).mode & 0o777, 0o600);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});
