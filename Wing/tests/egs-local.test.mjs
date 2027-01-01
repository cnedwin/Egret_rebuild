// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { WebSocket, WebSocketServer } from 'ws';
import { creatorChoices } from '../server/agent-orchestrator.mjs';
import { createEgsService, probeEgs } from '../server/egs-local.mjs';
import { bundledEgs, compatible, hostEnvironment, latestHost, resolveHost } from '../server/egs-install.mjs';
import { endpoints, onlineSettings, updateOnlineSettings } from '../server/egs-release.mjs';
import { tarGz } from './fixtures/engine-releases.mjs';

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

test('EGS accepts stable 0.6, 0.7 and 0.8 releases only', () => {
  assert.equal(bundledEgs.version, '0.8.5');
  for (const v of [
    '0.6.0',
    '0.6.12',
    '0.7.0',
    '0.7.10',
    '0.8.0',
    '0.8.1',
    '0.8.2',
    '0.8.3',
    '0.8.4',
    '0.8.5',
    '0.8.10'
  ])
    assert.equal(compatible(v), true, v);
  for (const v of [
    '0.5.1',
    '0.6.0-rc.1',
    '0.7.0-beta.1',
    '0.7.0+build',
    '0.7.01',
    '0.8.0-rc.1',
    '0.8.0+build',
    '0.8.01',
    '0.9.0',
    '1.0.0',
    '0.6.5/bin',
    '0.7.0/..',
    '0.70.0',
    'latest',
    undefined
  ])
    assert.equal(compatible(v), false, v);
});

test('the registry must match all pinned CLI releases and provide SHA-512 for later patches', async t => {
  const legacy = 'sha512-0G/nocVih37X3ZiCm/O4ulJx880baweurzarFI1VGjXVh4sudEoPwRE7rGOBiKS6NwcvBYzPzUKezHeauOAIig==';
  const previous = 'sha512-oscq7OVU+P/DEbvJKDE7QmqVJbMQz8M2ERXDcShwsOMiulli5JZOVVciGHh7qiXJNUgw0C13/OvwdDFmXn6FoQ==';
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
  for (const { version, integrity } of [
    { version: '0.6.0', integrity: legacy },
    { version: '0.7.0', integrity: previous },
    {
      version: '0.8.0',
      integrity: 'sha512-ar4YvvdxKgOn4c2QR1P66cJhVO8dSSt9XrmCWHzinNiAOzvr3HGPsSAKYxc/HfyaQsGDOLCbPOS66iWfwB2JcQ=='
    },
    {
      version: '0.8.1',
      integrity: 'sha512-grStzjRI3nVrMAuLjdQDejv5YlY+mpVi/a7d3DfF+WylzOFq0nfxqRP182ec1c4jtrLEDKyh0Vlwc+ZLlne3zQ=='
    },
    {
      version: '0.8.2',
      integrity: 'sha512-4dW6t5J/RlID/qFjhVJubOuw8E95j895iUH5NCFBDFRB8om2OAaEMaArtXHZHhdEk+i3vSV3Vfb0js80T0ygSw=='
    },
    {
      version: '0.8.3',
      integrity: 'sha512-iR2g52CzJZsKTkWVIxUvxQURspf22lBzqStRVCP6gSdsENSpaNKCcUqFBS2ZGnbv/7dUVaWVtMqOh6UzJioRgw=='
    },
    {
      version: '0.8.4',
      integrity: 'sha512-n1yl6RW6IuZNVAD+qG/EqbTVwd+owlHTd3xCZ0dR+LGpI6gwTk5RkDatV4ssxl80zoEK+Z7WmIbmw4kcO0MHuw=='
    },
    {
      version: '0.8.5',
      integrity: 'sha512-aTtWF7YnTsQnau6+SXvhqQJbQ5RMJe8jmJOlsdvSU+SHvVh1b2x2gatbPBnsQc8vNj6Ecuq7rkLXeAKF4nCwtA=='
    }
  ]) {
    await assert.rejects(lookup(version, other), /SHA-512/);
    assert.deepEqual(await lookup(version, integrity), { version, integrity });
  }
  for (const version of ['0.6.1', '0.7.1', '0.8.6']) {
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
  const previous = prepare(runtime, '0.7.0');
  assert.deepEqual(await resolveHost(options), previous);
  prepare(runtime, '0.8.0', '0.7.0');
  assert.deepEqual(await resolveHost(options), previous);
  const original = prepare(runtime, '0.8.0');
  assert.deepEqual(await resolveHost(options), original);
  const managed = prepare(options.root, '0.6.12');
  assert.deepEqual(await resolveHost({ ...options, env: {} }), managed);
  assert.deepEqual(await resolveHost(options), original);
  const patch = prepare(options.root, '0.8.1');
  assert.deepEqual(await resolveHost(options), patch);
  const prior = prepare(runtime, '0.8.2');
  assert.deepEqual(await resolveHost(options), prior);
  const older = prepare(runtime, '0.8.3');
  assert.deepEqual(await resolveHost(options), older);
  const retained = prepare(runtime, '0.8.4');
  assert.deepEqual(await resolveHost(options), retained);
  assert.deepEqual(await resolveHost({ ...options, env: {} }), patch);

  // An in-app update keeps Wing 1.9.0's host. A bad upgrade must leave it usable offline.
  const requests = [];
  t.mock.method(globalThis, 'fetch', async address => {
    requests.push(address);
    return new Response('incorrect archive');
  });
  await assert.rejects(resolveHost({ ...options, update: bundledEgs, report() {} }), { code: 'ENGINE_INTEGRITY' });
  assert.deepEqual(requests, ['https://registry.npmjs.org/@egret/egs/-/egs-0.8.5.tgz']);
  assert.deepEqual(await resolveHost(options), retained);

  const current = prepare(runtime, '0.8.5');
  assert.deepEqual(await resolveHost(options), current);
  assert.deepEqual(await resolveHost({ ...options, update: bundledEgs }), current);
  const sameVersion = prepare(options.root, '0.8.5');
  assert.deepEqual(await resolveHost(options), sameVersion);
  prepare(options.root, '0.8.6', 'broken');
  assert.deepEqual(await resolveHost(options), sameVersion);
  prepare(options.root, '0.8.5', 'broken');
  assert.deepEqual(await resolveHost(options), current);
  prepare(runtime, '0.8.5', '0.8.4');
  assert.deepEqual(await resolveHost(options), retained);
  prepare(runtime, '0.8.4', '0.8.3');
  assert.deepEqual(await resolveHost(options), older);
  prepare(runtime, '0.8.3', '0.8.2');
  assert.deepEqual(await resolveHost(options), prior);
  prepare(runtime, '0.8.2', 'invalid');
  assert.deepEqual(await resolveHost(options), patch);
  prepare(options.root, '0.8.1', 'invalid');
  assert.deepEqual(await resolveHost(options), original);
  prepare(runtime, '0.8.0', 'invalid');
  assert.deepEqual(await resolveHost(options), previous);
  const broken = prepare(runtime, '0.7.0', 'invalid');
  assert.deepEqual(await resolveHost(options), managed);
  await assert.rejects(resolveHost({ ...options, env: { EGS_BIN: broken.binary } }), /EGS/);
  await assert.rejects(resolveHost({ ...options, signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('automatic installation and updates check the CLI archive before extracting anything', async t => {
  const options = installOptions(t);
  const url = 'https://registry.npmjs.org/@egret/egs/-/egs-0.8.5.tgz';
  const requests = [];
  t.mock.method(globalThis, 'fetch', async address => {
    requests.push(address);
    return new Response('incorrect archive');
  });
  const mismatch = { code: 'ENGINE_INTEGRITY' };
  await assert.rejects(resolveHost({ ...options, lookup: async () => bundledEgs }), mismatch);
  await assert.rejects(resolveHost({ ...options, update: bundledEgs }), mismatch);
  const future = { version: '0.9.0', integrity: 'sha512-' + Buffer.alloc(64).toString('base64') };
  await assert.rejects(resolveHost({ ...options, lookup: async () => future }), mismatch);
  for (const version of ['0.6.0', '0.7.0', '0.8.0', '0.8.1', '0.8.2', '0.8.3', '0.8.4', '0.8.5'])
    await assert.rejects(resolveHost({ ...options, update: { ...future, version } }), /SHA-512/);
  assert.deepEqual(requests, [url, url, url]);
  assert.deepEqual(fs.readdirSync(options.root), []);
});

test('a verified retry repairs a damaged managed host and restores it if activation fails', async t => {
  const options = installOptions(t);
  const version = '0.8.99';
  const sourceCommit = 'a'.repeat(40);
  const archive = tarGz([
    ['package.json', JSON.stringify({ name: '@egret/egs', version, sourceCommit })],
    ['source/GameServer/game.json', '{}']
  ]);
  const update = { version, integrity: 'sha512-' + createHash('sha512').update(archive).digest('base64') };
  const cache = path.dirname(options.root);
  options.env = { LOCALAPPDATA: cache, XDG_CACHE_HOME: cache };
  const exe = process.platform === 'win32' ? 'egs.exe' : 'egs';
  const compiled = path.join(cache, 'egret/game-server', process.platform + '-' + process.arch, sourceCommit, exe);
  fs.mkdirSync(path.dirname(compiled), { recursive: true });
  fs.writeFileSync(compiled, version);
  const dest = path.join(options.root, version);
  const binary = path.join(dest, exe);
  fs.mkdirSync(path.join(dest, 'package/source/GameServer'), { recursive: true });
  fs.writeFileSync(path.join(dest, 'package/source/GameServer/game.json'), '{}');
  fs.writeFileSync(binary, '0.8.4');
  t.mock.method(globalThis, 'fetch', async () => new Response(archive));
  t.mock.method(childProcess, 'spawn', file => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    queueMicrotask(() => {
      child.stdout.end('egret-game-server ' + fs.readFileSync(file, 'utf8') + '\n');
      child.emit('close', 0);
    });
    return child;
  });
  const rename = fs.renameSync;
  const failure = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === dest && path.basename(from).startsWith('.install-')) throw new Error('activation failed');
    return rename(from, to);
  });
  await assert.rejects(resolveHost({ ...options, update }), /activation failed/);
  assert.equal(fs.readFileSync(binary, 'utf8'), '0.8.4');
  assert.deepEqual(fs.readdirSync(options.root), [version]);
  failure.mock.restore();

  // A concurrent installer wins after the last probe, just as we move the bad directory aside.
  const winner = path.join(cache, 'winner');
  fs.cpSync(dest, winner, { recursive: true });
  fs.writeFileSync(path.join(winner, exe), version);
  fs.writeFileSync(path.join(winner, 'other-window'), 'ready');
  const race = t.mock.method(fs, 'renameSync', (from, to) => {
    if (from === dest) {
      rename(dest, path.join(cache, 'original'));
      rename(winner, dest);
    }
    return rename(from, to);
  });
  await assert.rejects(resolveHost({ ...options, update }), /安装目录已变化/);
  race.mock.restore();
  assert.equal(fs.readFileSync(path.join(dest, 'other-window'), 'utf8'), 'ready');
  assert.equal((await resolveHost({ ...options, update, report: assert.fail })).binary, binary);
  assert.deepEqual(fs.readdirSync(options.root), [version]);
  rename(dest, winner);
  rename(path.join(cache, 'original'), dest);

  const host = await resolveHost({ ...options, update });
  assert.equal(host.binary, binary);
  assert.equal(fs.readFileSync(binary, 'utf8'), version);
  const saved = fs.readdirSync(options.root).filter(name => name.startsWith('.damaged-'));
  assert.equal(saved.length, 1);
  assert.equal(fs.readFileSync(path.join(options.root, saved[0], version, exe), 'utf8'), '0.8.4');
  assert.deepEqual(await resolveHost({ ...options, report: assert.fail }), host);
});

test('installer staging ignores a custom binary and refuses a changed local archive or a reused directory', async t => {
  const options = installOptions(t);
  const archive = path.join(path.dirname(options.root), 'egret-egs-0.8.5.tgz');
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

test('an integrity failure rejects a first install and preserves the running room on update', async t => {
  const oldPort = await fixture(t, true);
  const newPort = await fixture(t, true);
  const request = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (url === 'http://127.0.0.1:8787/healthz') throw new Error('no external service');
    return request(url, options);
  });

  // Simulate the CLI startup line, but require the real HTTP and WebSocket probes.
  const stopped = [];
  const spawn = t.mock.method(childProcess, 'spawn', binary => {
    const port = binary === '0.8.4' ? oldPort : newPort;
    const child = new EventEmitter();
    child.exitCode = null;
    child.kill = () => {
      stopped.push(binary);
      child.exitCode = 0;
      child.emit('close');
    };
    child.stdout = new PassThrough();
    const links = {};
    for (const seat of ['p1', 'p2', 'spectator'])
      links[seat] = 'http://127.0.0.1:' + port + '/?roomId=test&game=buzzer#ticket=' + seat + '.test';
    queueMicrotask(() => child.stdout.end(JSON.stringify({ port, roomId: 'test', game: 'buzzer', links }) + '\n'));
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => {
    spawn.mock.restore();
    syncBuiltinESMExports();
  });

  let reject = true;
  const service = createEgsService({
    env: {},
    lookup: async () => bundledEgs,
    install: async ({ update }) => {
      if (reject)
        throw Object.assign(new Error('EGS /private/archive.tgz#ticket=secret'), { code: 'ENGINE_INTEGRITY' });
      const version = update?.version || '0.8.4';
      return { source: 'managed', binary: version, project: 'test', version };
    }
  });
  t.after(() => service.stop());
  await service.start();
  assert.equal(service.status().phase, 'error');
  assert.equal(service.status().error, 'EGS 下载校验失败，已拒绝安装。请稍后重试。');
  assert.doesNotMatch(JSON.stringify(service.status()), /private|ticket|secret/);
  reject = false;
  await service.start();
  const old = await service.check();
  assert.equal(old.version, '0.8.4');
  assert.equal(old.port, oldPort);
  assert.equal(old.update, true);
  const invitations = await service.invitations();
  assert.ok(invitations.p1);
  reject = true;
  await service.start(true);
  assert.deepEqual(service.status(), { ...old, error: 'EGS 下载校验失败，已保留原服务。' });
  assert.doesNotMatch(JSON.stringify(service.status()), /private|ticket|secret/);
  assert.deepEqual(await service.invitations(), invitations);
  assert.deepEqual(stopped, []);
  reject = false;
  await service.start(true);
  const current = await service.check();
  assert.equal(current.version, '0.8.5');
  assert.equal(current.port, newPort);
  assert.equal(current.update, false);
  assert.equal(current.error, '');
  assert.deepEqual(stopped, ['0.8.4']);
  await service.stop();
  assert.deepEqual(stopped, ['0.8.4', '0.8.5']);
});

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

// Exercise the same ticket fragments as the workbench without logging them.
async function join(t, invitation, seat) {
  const url = new URL(invitation);
  const signal = AbortSignal.timeout(5000);
  const socket = new WebSocket('ws://' + url.host + '/v1/socket', { origin: url.origin });
  t.after(() => socket.terminate());
  await once(socket, 'open', { signal });
  const message = once(socket, 'message', { signal });
  socket.send(
    JSON.stringify({
      type: 'join',
      version: 1,
      roomId: url.searchParams.get('roomId'),
      game: url.searchParams.get('game'),
      ticket: new URLSearchParams(url.hash.slice(1)).get('ticket')
    })
  );
  const [bytes] = await message;
  const frame = JSON.parse(bytes);
  assert.equal(frame.type, 'view');
  assert.equal(frame.version, 1);
  assert.equal(frame.seat, seat);
  assert.equal(frame.roomId, url.searchParams.get('roomId'));
  assert.ok(frame.matchId);
  return { socket, frame };
}

test('real binary, version discovery, local seats, reconnection and process disposal', {
  skip: !process.env.WING_TEST_EGS_BIN
}, async t => {
  let latest = bundledEgs;
  const s = createEgsService({
    env: { ...process.env, EGS_LOCAL_PORT: '', EGS_BIN: process.env.WING_TEST_EGS_BIN },
    lookup: async () => latest
  });
  t.after(() => s.stop());
  await s.start();
  const first = await s.check();
  assert.equal(first.phase, 'ready', first.error);
  assert.equal(first.protocol, 1);
  assert.equal(first.source, 'custom');
  assert.ok(compatible(first.version));
  assert.equal(first.latest, '0.8.5');
  assert.equal(first.update, /^0\.(?:[67]\.|8\.[01234]$)/.test(first.version));
  assert.equal(first.warning, '');
  await s.start();
  assert.equal(first.port, s.status().port);
  const links = await s.invitations();
  assert.deepEqual(Object.keys(links), ['p1', 'p2', 'spectator']);
  const p1 = await join(t, links.p1, 'p1');
  const p2 = await join(t, links.p2, 'p2');
  const spectator = await join(t, links.spectator, 'spectator');
  assert.equal(p1.frame.matchId, p2.frame.matchId);
  assert.equal(p1.frame.matchId, spectator.frame.matchId);
  const closed = once(p2.socket, 'close', { signal: AbortSignal.timeout(3000) });
  p2.socket.terminate();
  await closed;
  const resumed = await join(t, (await s.invitations()).p2, 'p2');
  assert.equal(resumed.frame.matchId, p2.frame.matchId);

  latest = { version: '0.9.0' };
  const future = await s.check();
  assert.equal(future.latest, '0.9.0');
  assert.equal(future.update, false);
  assert.match(future.warning, /兼容/);
  assert(!JSON.stringify(first).includes('ticket'));
  await s.stop();
  assert.equal(await s.invitations(), undefined);
  await assert.rejects(probeEgs(first.port, AbortSignal.timeout(1000)));
});
