// SPDX-License-Identifier: Apache-2.0
// All credentials are synthetic. Every SSH invocation is intercepted in memory.
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { mock, test } from 'node:test';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { consume, issue, redeem } from '../deploy/linux-join.mjs';

const linux = process.platform === 'linux';
const suffix = linux ? '' : ' (simulated POSIX metadata)';
const bytes = Buffer.from('{"version":1,"files":[]}\n');
const hash = createHash('sha256').update(bytes).digest('hex');
const host = 'west-2', mesh = '10.50.0.12:8791';
const fields = { hostId: host, meshAddress: mesh, kitDigest: hash };
const cluster = { databaseUrl: 'postgresql://example:fictional@db.invalid/egs',
  secret: 's'.repeat(64), profile: { game: 'quest', players: 4, flags: ['one'], limits: { automatic: false } } };
const expected = { ...fields, ...cluster };
const denied = error => error.message === 'Cluster join failed' && !error.cause;
const publish = root => issue(root, host, mesh, hash);

// The CLI fails closed on non-Linux systems. Exercise the same source logic
// with real files on Windows, without claiming Linux ownership/mode coverage.
function metadata(mocks) {
  if (linux) return;
  mocks.method(os, 'platform', () => 'linux');
  for (const name of ['lstatSync', 'fstatSync']) {
    const stat = fs[name];
    mocks.method(fs, name, (...args) => {
      const s = stat(...args);
      s.mode &= ~0o077;
      s.uid = os.userInfo().uid;
      return s;
    });
  }
}

function setup(t, initialize = true) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'egs-join-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 }));
  const config = join(root, 'cluster.json'), inventory = join(root, 'current', 'inventory.json');
  fs.mkdirSync(join(root, 'current'));
  fs.writeFileSync(inventory, bytes);
  if (initialize) fs.writeFileSync(config, JSON.stringify({ ...cluster, adminKey: 'never-transfer' }), { mode: 0o600 });
  return { root, config, inventory, store: join(root, '.join') };
}

if (!isMainThread) {
  metadata(mock);
  parentPort.once('message', () => {
    try {
      const value = consume(workerData.root, workerData.token);
      parentPort.postMessage(value.hostId === host && value.secret === cluster.secret ? 'won' : 'wrong');
    } catch (error) { parentPort.postMessage(denied(error) ? 'lost' : 'wrong'); }
  });
  parentPort.postMessage('ready');
} else {
  sourceTests();
  transportTests();
}

function sourceTests() {
  test('non-Linux CLI refuses to issue or consume', { skip: linux }, t => {
    const { root, store } = setup(t);
    assert.throws(() => publish(root), denied);
    assert.throws(() => consume(root, 'f'.repeat(64)), denied);
    assert.ok(!fs.existsSync(store));
  });

  test('source checks initialization, deployment identity and RFC 1918 endpoints' + suffix, t => {
    metadata(t.mock);
    const { root, config, store } = setup(t, false);
    assert.throws(() => publish(root), denied);
    assert.ok(!fs.existsSync(store));
    for (const profile of [null, [], { nested: [{ EGS_ADMIN_KEY: 'local-only' }] }, { secret: 'private' }]) {
      fs.writeFileSync(config, JSON.stringify({ ...cluster, profile }), { mode: 0o600 });
      assert.throws(() => publish(root), denied);
    }
    fs.writeFileSync(config, JSON.stringify(cluster));
    for (const bad of ['a/b', '.', '-o', '', 'a'.repeat(65)]) {
      assert.throws(() => issue(root, bad, mesh, hash), denied);
    }
    for (const bad of ['127.0.0.1:22', '172.32.0.1:1', '172.15.1.1:1', '192.169.1.1:1', '10.10.0.1:0',
      '10.2.3.4:65536', '10.0.0.1:12:13', '10.1:12', '192.168.1.1:03', '[::1]:9', '10.02.3.4:1']) {
      assert.throws(() => issue(root, host, bad, hash), denied);
    }
    for (const bad of [hash.slice(2), '0'.repeat(64), 'x'.repeat(64)]) {
      assert.throws(() => issue(root, host, mesh, bad), denied);
    }
    assert.ok(!fs.existsSync(store));
    for (const address of ['172.16.0.1:1', '172.31.0.2:65535', '192.168.0.10:22']) {
      const token = issue(root, host, address, hash);
      assert.equal(consume(root, token).meshAddress, address);
    }
  });

  test('small single-use records bind raw inventory bytes and omit every credential' + suffix, t => {
    metadata(t.mock);
    const { root, inventory, store } = setup(t);
    const token = publish(root);
    assert.match(token, /^[a-f0-9]{64}$/);
    const dir = join(store, fs.readdirSync(store)[0]);
    const file = join(dir, fs.readdirSync(dir)[0]);
    const data = fs.readFileSync(file, 'utf8');
    assert.ok(Buffer.byteLength(data) < 1024);
    for (const value of [token, cluster.databaseUrl, cluster.secret, 'never-transfer'])
      assert.ok(!(file + data).includes(value));
    assert.throws(() => consume(root, '../cluster.json'), denied);
    assert.throws(() => consume(root, 'e'.repeat(64)), denied);
    assert.deepEqual(consume(root, token), expected);
    assert.throws(() => consume(root, token), denied);
    const old = publish(root);
    fs.appendFileSync(inventory, ' ');
    assert.throws(() => consume(root, old), denied);
    fs.writeFileSync(inventory, bytes);
    assert.throws(() => consume(root, old), denied);
  });

  test('a damaged record cannot block other hosts and abandoned files expire' + suffix, t => {
    metadata(t.mock);
    const { root, store } = setup(t);
    const bad = publish(root);
    const dir = join(store, fs.readdirSync(store)[0]);
    fs.writeFileSync(join(dir, fs.readdirSync(dir)[0]), '{broken');
    assert.throws(() => consume(root, bad), denied);
    const good = publish(root);
    assert.deepEqual(consume(root, good), expected);
    const tmp = fs.mkdtempSync(join(store, 'new-'));
    fs.writeFileSync(join(tmp, 'b'.repeat(64) + '.json'), 'partial');
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 121000 });
    const replacement = publish(root);
    assert.equal(fs.readdirSync(store).length, 1);
    assert.deepEqual(consume(root, replacement), expected);
  });

  test('Linux enforces 0600 records, safe directories and no secret file symlinks', { skip: !linux }, t => {
    const { root, config, store } = setup(t);
    const token = publish(root);
    const dir = join(store, fs.readdirSync(store)[0]);
    const file = join(dir, fs.readdirSync(dir)[0]);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(store).mode & 0o777, 0o700);
    fs.chmodSync(file, 0o644);
    assert.throws(() => consume(root, token), denied);
    fs.chmodSync(file, 0o600);
    fs.chmodSync(store, 0o777);
    assert.throws(() => publish(root), denied);
    fs.chmodSync(store, 0o700);
    fs.renameSync(config, config + '.moved');
    fs.symlinkSync(config + '.moved', config);
    assert.throws(() => consume(root, token), denied);
    assert.throws(() => publish(root), denied);
  });

  test('bounded issuance, one free slot and expiry at exactly 120 seconds' + suffix, t => {
    metadata(t.mock);
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const { root, store } = setup(t);
    const all = Array.from({ length: 32 }, () => publish(root));
    assert.equal(new Set(all).size, 32);
    assert.throws(() => publish(root), denied);
    assert.equal(fs.readdirSync(store).length, 32);
    t.mock.timers.tick(119999);
    assert.deepEqual(consume(root, all[0]), expected);
    const last = publish(root);
    t.mock.timers.tick(1);
    assert.throws(() => consume(root, all[1]), denied);
    assert.equal(fs.readdirSync(store).length, 1);
    assert.deepEqual(consume(root, last), expected);
  });

  test('concurrent consumers have exactly one winner' + suffix, { timeout: 15000 }, async t => {
    metadata(t.mock);
    const { root } = setup(t);
    const token = publish(root);
    const workers = Array.from({ length: 4 }, () => new Worker(new URL(import.meta.url), { workerData: { root, token } }));
    t.after(() => Promise.all(workers.map(worker => worker.terminate())));
    const ready = await Promise.all(workers.map(worker => once(worker, 'message')));
    assert.ok(ready.every(([value]) => value === 'ready'));
    const results = Promise.all(workers.map(worker => once(worker, 'message')));
    for (const worker of workers) worker.postMessage('start');
    assert.deepEqual((await results).flat().sort(), ['lost', 'lost', 'lost', 'won']);
    assert.throws(() => consume(root, token), denied);
  });
}

function transportTests() {
  const target = 'op@east.example', path = '/srv/egs_08/test-1';
  const token = randomBytes(32).toString('hex');
  const call = () => redeem(target, path, token);

  function intercept(t) {
    const calls = [];
    t.mock.method(childProcess, 'spawn', (file, args, options) => {
      const p = Object.assign(new EventEmitter(), {
        file, args, options, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
        kill(signal) { this.killed = signal; }
      });
      calls.push(p);
      return p;
    });
    return calls;
  }

  test('SSH gets a fixed command and a single token line on stdin only', async t => {
    const calls = intercept(t);
    const result = call();
    assert.equal(calls.length, 1);
    const [p] = calls;
    assert.equal(p.file, 'ssh');
    assert.equal(p.options.shell, false);
    assert.ok(!JSON.stringify([p.args, p.options]).includes(token));
    assert.deepEqual(p.args.slice(-3), ['--', target,
      path + '/current/bin/node ' + path + '/current/linux-host.mjs consume ' + path]);
    assert.deepEqual(p.args.slice(0, 2), ['-F', '/dev/null']);
    for (const value of ['-T', 'BatchMode=yes', 'StrictHostKeyChecking=yes', 'PasswordAuthentication=no',
      'KbdInteractiveAuthentication=no', 'PreferredAuthentications=publickey', 'ClearAllForwardings=yes',
      'ForwardAgent=no', 'ForwardX11=no']) assert.ok(p.args.includes(value));
    assert.ok(p.stdin.read().toString() === token + '\n');
    assert.equal(p.stdin.writableEnded, true);
    const output = JSON.stringify(expected);
    p.stdout.write(output.slice(0, 7));
    p.stdout.end(output.slice(7) + '\n');
    p.emit('close', 0, null);
    assert.deepEqual(await result, expected);
  });

  test('invalid destinations, paths and tokens never start a transport', async t => {
    const calls = intercept(t);
    for (const bad of ['-oProxyCommand=x', 'a@-s', 'a b', 'a@b@c', 'a;echo', 'a\nb', 'x:22', '']) {
      await assert.rejects(redeem(bad, path, token), denied);
    }
    for (const bad of ['/', 'relative', '/a/../b', '/a b', '/a//b', '/a.b', '/a\n', '/a;id', '/a$(id)']) {
      await assert.rejects(redeem(target, bad, token), denied);
    }
    await assert.rejects(redeem(target, path, token + '\n'), denied);
    assert.equal(calls.length, 0);
  });

  test('only successful, bounded, strictly decoded six-field replies are accepted', async t => {
    const calls = intercept(t);
    const body = JSON.stringify(expected);
    for (const [data, code, signal] of [
      [body, 7], [body, null, 'SIGTERM'], [body + body, 0], ['banner\n' + body, 0],
      [Buffer.concat([Buffer.from([0xff]), Buffer.from(body)]), 0],
      [JSON.stringify({ ...expected, adminKey: token }), 0],
      [JSON.stringify({ ...expected, profile: { flags: [{ admin_key: token }] } }), 0],
      [JSON.stringify({ ...expected, meshAddress: '1.1.1.1:22' }), 0],
      [JSON.stringify({ ...expected, kitDigest: 'wrong' }), 0],
      [JSON.stringify({ ...expected, secret: undefined }), 0],
      ['null', 0], ['{}', 0]
    ]) {
      const result = call();
      const p = calls.at(-1);
      p.stderr.write('diagnostic ' + token);
      p.stdout.end(data);
      p.emit('close', code, signal ?? null);
      await assert.rejects(result, denied);
    }
  });

  test('SSH timeout, pipe errors, excessive output and spawn failures are redacted', async t => {
    const calls = intercept(t);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (const fault of ['timeout', 'stdout', 'stderr', 'stdin', 'child']) {
      const result = call();
      const p = calls.at(-1);
      if (fault === 'timeout') t.mock.timers.tick(15000);
      else if (fault === 'stdout' || fault === 'stderr') p[fault].write(Buffer.alloc(65537));
      else (fault === 'stdin' ? p.stdin : p).emit('error', new Error(token));
      p.emit('close', 0, null);
      await assert.rejects(result, denied);
      assert.equal(p.killed, 'SIGKILL');
    }
    childProcess.spawn.mock.mockImplementation(() => { throw new Error(token); });
    await assert.rejects(call(), denied);
  });
}
