// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { WebSocketServer } from 'ws';
import { creatorChoices } from '../server/agent-orchestrator.mjs';
import { createEgsService, probeEgs } from '../server/egs-local.mjs';
import { compatible, hostEnvironment } from '../server/egs-install.mjs';
import { endpoints, onlineSettings, updateOnlineSettings } from '../server/egs-release.mjs';

const valid = { enabled: true, gateway: 'https://game.example.com:443', lobby: 'https://login.example.com/lobby' };

test('only an explicit creation choice opts the agent in and preserves offline prompts', () => {
  assert.equal(creatorChoices({}, '单机跳跃').egs, undefined);
  const picked = creatorChoices({ egs: true });
  assert.equal(picked.egs, true);
  assert.match(picked.prompt, /wing\.egs/);
  assert.equal(compatible('0.6.0'), true);
  for (const v of ['0.6.0-rc.1', '0.5.1', '0.7.0', '0.6.5/bin', 'latest']) assert.equal(compatible(v), false);
  const env = hostEnvironment({
    Path: 'test-path',
    EGS_SECRET: 'private',
    EGS_ADMIN_KEY: 'private',
    NODE_OPTIONS: 'untrusted'
  });
  assert.deepEqual(Object.keys(env), ['PATH']);
  assert.ok(env.PATH.endsWith('test-path'));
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
test('two requests share discovery, no download for a live service and stop leaves it running', async (t) => {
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

test('a health page without a socket cannot report a working room or silently switch ports', async (t) => {
  const port = await fixture(t, false);
  const s = createEgsService({ env: { EGS_LOCAL_PORT: String(port) } });
  await s.start();
  assert.equal(s.status().phase, 'error');
  assert.match(s.status().error, /EGS_LOCAL_PORT/);
  await s.stop();
});

test('an interrupted connection returns to idle and leaks no invitations', async (t) => {
  const port = await fixture(t, true);
  const s = createEgsService({ env: { EGS_LOCAL_PORT: String(port) } });
  const task = s.start();
  await s.stop();
  await task;
  assert.equal(s.status().phase, 'idle');
  assert.equal(s.status().port, undefined);
  assert(!JSON.stringify(s.status()).includes('ticket'));
});

test(
  'real binary, optional update, invitations and process disposal',
  { skip: !process.env.WING_TEST_EGS_BIN },
  async (t) => {
    const s = createEgsService({
      env: { ...process.env, EGS_LOCAL_PORT: '', EGS_BIN: process.env.WING_TEST_EGS_BIN },
      lookup: async () => ({ version: '0.6.9' })
    });
    t.after(() => s.stop());
    await s.start();
    const first = await s.check();
    assert.equal(first.phase, 'ready');
    assert.equal(first.source, 'custom');
    assert.equal(first.update, true);
    assert.equal(first.version, '0.6.0');
    await s.start();
    assert.equal(first.port, s.status().port);
    assert.deepEqual(Object.keys(await s.invitations()), ['p1', 'p2', 'spectator']);
    assert(!JSON.stringify(first).includes('ticket'));
    await s.stop();
    await assert.rejects(probeEgs(first.port, AbortSignal.timeout(1000)));
  }
);
