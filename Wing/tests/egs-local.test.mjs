// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { WebSocketServer } from 'ws';
import { creatorChoices } from '../server/agent-orchestrator.mjs';
import { createEgsService, probeEgs } from '../server/egs-local.mjs';
import { bundledEgs, compatible, hostEnvironment, latestHost, resolveHost } from '../server/egs-install.mjs';
import { endpoints, onlineSettings, updateOnlineSettings } from '../server/egs-release.mjs';

const valid = { enabled: true, gateway: 'https://game.example.com:443', lobby: 'https://login.example.com/lobby' };

test('only an explicit creation choice opts the agent in and preserves offline prompts', () => {
  assert.equal(creatorChoices({}, '单机跳跃').egs, undefined);
  const picked = creatorChoices({ egs: true });
  assert.equal(picked.egs, true);
  assert.match(picked.prompt, /wing\.egs/);
  const env = hostEnvironment({
    Path: 'test-path',
    EGS_SECRET: 'private',
    EGS_ADMIN_KEY: 'private',
    NODE_OPTIONS: 'untrusted'
  });
  assert.deepEqual(Object.keys(env), ['PATH']);
  assert.ok(env.PATH.endsWith('test-path'));
});

test('EGS accepts stable 0.6 and 0.7 releases only', () => {
  assert.equal(bundledEgs.version, '0.7.0');
  for (const v of ['0.6.0', '0.6.12', '0.7.0', '0.7.10']) assert.equal(compatible(v), true, v);
  for (const v of [
    '0.5.1',
    '0.6.0-rc.1',
    '0.7.0-beta.1',
    '0.7.0+build',
    '0.7.01',
    '0.8.0',
    '1.0.0',
    '0.6.5/bin',
    '0.7.0/..',
    '0.70.0',
    'latest',
    undefined
  ])
    assert.equal(compatible(v), false, v);
});

test('the registry must match both pinned CLI releases and provide SHA-512 for later patches', async t => {
  const previous =
    'sha512-0G/nocVih37X3ZiCm/O4ulJx880baweurzarFI1VGjXVh4sudEoPwRE7rGOBiKS6NwcvBYzPzUKezHeauOAIig==';
  const other = 'sha512-' + Buffer.alloc(64, 7).toString('base64');
  let published;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://registry.npmjs.org/@egret%2fegs/latest');
    assert.equal(options.redirect, 'error');
    return Response.json(published);
  });
  const lookup = (version, integrity, name = '@egret/egs') => {
    published = { name, version, dist: { integrity } };
    return latestHost(AbortSignal.timeout(3000));
  };
  for (const { version, integrity } of [{ version: '0.6.0', integrity: previous }, bundledEgs]) {
    await assert.rejects(lookup(version, other), /SHA-512/);
    assert.deepEqual(await lookup(version, integrity), { version, integrity });
  }
  for (const version of ['0.6.1', '0.7.1']) {
    assert.deepEqual(await lookup(version, other), { version, integrity: other });
    for (const invalid of [undefined, [other], 'sha1-AAAA', 'sha512-short'])
      await assert.rejects(lookup(version, invalid), /SHA-512/);
  }
  await assert.rejects(lookup('0.7.1', other, '@egret/egs-client'), /EGS/);
  await assert.rejects(lookup('0.7.1-rc.1', other), /EGS/);
});

function installOptions(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-egs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return {
    root: path.join(dir, 'hosts'),
    env: {},
    signal: AbortSignal.timeout(10000),
    report() {},
    lookup: assert.fail
  };
}

// Keep real install directories and version parsing. Only the host process is simulated.
test('an offline Wing update finds the original Windows host and checks the version it runs', async t => {
  const options = installOptions(t);
  const base = path.dirname(options.root);
  options.env.EGRET_WING_BASE_DIR = base;
  options.report = assert.fail;
  const runtime = path.join(base, 'runtime/egs');
  const prepare = (root, version, reported = version) => {
    const dir = path.join(root, version);
    const project = path.join(dir, 'package/source/GameServer');
    const binary = path.join(dir, process.platform === 'win32' ? 'egs.exe' : 'egs');
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(path.join(project, 'game.json'), '{"game":"buzzer"}');
    fs.writeFileSync(binary, reported);
    return { binary, project, version, source: 'managed' };
  };
  t.mock.method(childProcess, 'spawn', (binary, args) => {
    assert.deepEqual(args, ['--version']);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    queueMicrotask(() => {
      const version = fs.readFileSync(binary, 'utf8');
      if (version === 'broken') return child.emit('error', new Error('cannot launch binary'));
      child.stdout.end('egret-game-server ' + version + '\n');
      child.emit('close', 0);
    });
    return child;
  });
  const legacy = prepare(runtime, '0.6.0');
  assert.deepEqual(await resolveHost(options), legacy);
  prepare(runtime, '0.7.0', '0.6.0');
  assert.deepEqual(await resolveHost(options), legacy);
  const current = prepare(runtime, '0.7.0');
  assert.deepEqual(await resolveHost(options), current);
  const managed = prepare(options.root, '0.6.12');
  assert.deepEqual(await resolveHost({ ...options, env: {} }), managed);
  assert.deepEqual(await resolveHost(options), current);
  assert.deepEqual(await resolveHost({ ...options, update: bundledEgs }), current);
  prepare(options.root, '0.7.1', 'broken');
  assert.deepEqual(await resolveHost(options), current);
  const broken = prepare(runtime, '0.7.0', 'invalid');
  assert.deepEqual(await resolveHost(options), managed);
  await assert.rejects(resolveHost({ ...options, env: { EGS_BIN: broken.binary } }), /EGS/);
  await assert.rejects(resolveHost({ ...options, signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('automatic installation and updates check the CLI archive before extracting anything', async t => {
  const options = installOptions(t);
  const url = 'https://registry.npmjs.org/@egret/egs/-/egs-0.7.0.tgz';
  const requests = [];
  t.mock.method(globalThis, 'fetch', async address => {
    requests.push(address);
    return new Response('incorrect archive');
  });
  const mismatch = { code: 'ENGINE_INTEGRITY' };
  await assert.rejects(resolveHost({ ...options, lookup: async () => bundledEgs }), mismatch);
  await assert.rejects(resolveHost({ ...options, update: bundledEgs }), mismatch);
  const future = { version: '0.8.0', integrity: 'sha512-' + Buffer.alloc(64).toString('base64') };
  await assert.rejects(resolveHost({ ...options, lookup: async () => future }), mismatch);
  for (const version of ['0.6.0', '0.7.0'])
    await assert.rejects(resolveHost({ ...options, update: { ...future, version } }), /SHA-512/);
  assert.deepEqual(requests, [url, url, url]);
  assert.deepEqual(fs.readdirSync(options.root), []);
});

test('installer staging ignores a custom binary and refuses a changed local archive or a reused directory', async t => {
  const options = installOptions(t);
  const archive = path.join(path.dirname(options.root), 'egret-egs-0.7.0.tgz');
  fs.writeFileSync(archive, 'wrong CLI bytes');
  const env = { EGS_BIN: 'ignore-this', WING_EGS_ARCHIVE: archive };
  const stage = () => resolveHost({ ...options, staging: true, env });
  await assert.rejects(stage(), { code: 'ENGINE_INTEGRITY' });
  assert.deepEqual(fs.readdirSync(options.root), []);
  fs.mkdirSync(path.join(options.root, '0.6.0'));
  await assert.rejects(stage(), /暂存目录/);
});

test('only public EGS endpoints may enter a release', () => {
  const config = updateOnlineSettings({ ...valid, secret: 'private', adminKey: 'private' });
  assert.deepEqual(endpoints(config), {
    protocol: 1,
    lobbyUrl: 'https://login.example.com/lobby',
    sessionUrl: 'https://game.example.com/v1/session',
    socketUrl: 'wss://game.example.com/v1/socket'
  });
  assert(!JSON.stringify(config).includes('private'));
  assert.equal(onlineSettings(undefined), undefined);
  assert.throws(() => endpoints(onlineSettings(undefined, true)), /HTTPS/);
  for (const gateway of [
    'http://public.example.com',
    'https://localhost',
    'https://127.0.0.1',
    'https://[::1]',
    'https://10.0.0.2',
    'https://host.local',
    'https://user:password@host.game',
    'https://public.game?token=secret',
    'https://public.game/#token',
    'https://public.game/path'
  ])
    assert.throws(() => updateOnlineSettings({ ...valid, gateway }));
  for (const socketPath of ['//elsewhere', '/../api', '/v1/session', '/api?key=1', '/socket#ticket', '/a%20b'])
    assert.throws(() => updateOnlineSettings({ ...valid, socketPath }));
});

async function fixture(t, wsEnabled) {
  const app = createServer((req, res) => {
    assert.equal(req.url, '/healthz');
    res.end(JSON.stringify({ version: 1, game: 'buzzer', nodeId: 'local', buildHash: 'b'.repeat(64) }));
  });
  if (wsEnabled) {
    const wss = new WebSocketServer({ server: app, path: '/v1/socket' });
    t.after(() => {
      for (const client of wss.clients) client.terminate();
      wss.close();
    });
  } else app.on('upgrade', (_, socket) => socket.destroy());
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  return app.address().port;
}

// The workbench can disconnect without owning the server that answered the probe.
test('two requests share discovery, no download for a live service and stop leaves it running', async t => {
  const port = await fixture(t, true);
  const service = createEgsService({
    env: { EGS_LOCAL_PORT: String(port) },
    install() {
      assert.fail();
    }
  });
  const first = service.start();
  assert.equal(service.start(), first);
  await first;
  assert.equal(service.status().source, 'external');
  assert.equal(service.status().canPlay, false);
  assert.equal(await service.invitations(), undefined);
  await service.stop();
  assert.equal(service.status().phase, 'idle');
  assert.equal((await probeEgs(port, AbortSignal.timeout(2500))).game, 'buzzer');
});

test('a health page without a socket cannot report a working room or silently switch ports', async t => {
  const port = await fixture(t, false);
  const s = createEgsService({ env: { EGS_LOCAL_PORT: String(port) } });
  await s.start();
  assert.equal(s.status().phase, 'error');
  assert.match(s.status().error, /EGS_LOCAL_PORT/);
  await s.stop();
});

test('an interrupted connection returns to idle and leaks no invitations', async t => {
  const port = await fixture(t, true);
  const s = createEgsService({ env: { EGS_LOCAL_PORT: String(port) } });
  const task = s.start();
  await s.stop();
  await task;
  assert.equal(s.status().phase, 'idle');
  assert.equal(s.status().port, undefined);
  assert(!JSON.stringify(s.status()).includes('ticket'));
});

test('real binary, optional update, invitations and process disposal', {
  skip: !process.env.WING_TEST_EGS_BIN
}, async t => {
  const s = createEgsService({
    env: { ...process.env, EGS_LOCAL_PORT: '', EGS_BIN: process.env.WING_TEST_EGS_BIN },
    lookup: async () => ({ version: '0.7.0' })
  });
  t.after(() => s.stop());
  await s.start();
  const first = await s.check();
  assert.equal(first.phase, 'ready');
  assert.equal(first.source, 'custom');
  assert.match(first.version, /^0\.(?:6|7)\.\d+$/);
  assert.equal(first.latest, '0.7.0');
  assert.equal(first.update, first.version.startsWith('0.6.'));
  assert.equal(first.warning, '');
  await s.start();
  assert.equal(first.port, s.status().port);
  assert.deepEqual(Object.keys(await s.invitations()), ['p1', 'p2', 'spectator']);
  assert(!JSON.stringify(first).includes('ticket'));
  await s.stop();
  await assert.rejects(probeEgs(first.port, AbortSignal.timeout(1000)));
});
