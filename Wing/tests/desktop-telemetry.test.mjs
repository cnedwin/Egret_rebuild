// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createOfficialTelemetryServer,
  formatTelemetryReportText,
  validateTelemetryPayload
} from '../scripts/official-telemetry-server.mjs';
import { createDesktopTelemetry, DEFAULT_TELEMETRY_URL } from '../server/desktop-telemetry.mjs';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';

const FIXTURE_GAMES = path.join(ROOT_DIR, 'tests', 'fixtures', 'games');

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

const uid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const version = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')).version;
const legacyId = '34cf86f1-2d33-4099-981a-d4a078883ef7';

test('neither channel infers consent from a legacy id or a toggle, and opt-out takes precedence', async t => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-usage-guard-'));
  t.after(() => fs.rmSync(homeDir, { recursive: true, force: true }));
  const legacy = path.join(homeDir, 'telemetry.json');
  fs.writeFileSync(legacy, JSON.stringify({ enabled: true, userId: legacyId, installId: legacyId }));
  const calls = [];
  const settings = { homeDir, wingVersion: version, fetchImpl: async (url, options) => calls.push([url, options]) };
  for (const isDesktopShell of [true, false]) {
    const config = { ...settings, isDesktopShell };
    const channel = isDesktopShell ? 'desktop' : 'npm';
    const saved = path.join(homeDir, 'usage-v2-' + channel + '.json');
    const instance = createDesktopTelemetry({ ...config, env: { EGRET_WING_TELEMETRY: '1' } });
    assert.equal(instance.active, false);
    assert.equal(instance.opened(), false);
    assert.equal(instance.trackProjectCreate({ projectId: 'gone', kind: 'fork' }), false);
    assert.equal(fs.existsSync(saved), false);
    assert.equal(instance.setConsent(false).decided, true);
    assert.equal(instance.setConsent(true).enabled, true);
    await instance.flush();
    const [url, options] = calls.pop();
    assert.equal(url, 'https://www.egret.com/api/wing/usage/v2');
    assert.equal(url, DEFAULT_TELEMETRY_URL);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.deepEqual(options.headers, { 'content-type': 'application/json' });
    assert.notEqual(JSON.parse(options.body).id, legacyId);
    for (const env of [
      { CI: '1' },
      { NODE_TEST_CONTEXT: 'child-v8' },
      { GITHUB_ACTIONS: '1' },
      { NODE_ENV: 'test' },
      { EGRET_WING_TELEMETRY: '0' },
      { EGRET_WING_TELEMETRY: 'OFF' },
      { EGRET_WING_TELEMETRY_URL: 'https://other.invalid/' },
      { EGRET_WING_TELEMETRY_URL: 'http://127.0.0.1:4790/api/wing/usage/v2' },
      { NODE_ENV: 'test', EGRET_WING_TELEMETRY_URL: 'http://127.0.0.1:4790/api/wing/telemetry' }
    ]) {
      const silent = createDesktopTelemetry({ ...config, env });
      assert.equal(silent.active, false);
      assert.equal(silent.setConsent(true).disabledByEnvironment, true);
      assert.equal(silent.opened(), false);
    }
    for (const wingVersion of ['1234.0.0', '1.2.123456', '1.0.0-private'])
      assert.equal(createDesktopTelemetry({ ...config, env: {}, wingVersion }).active, false);
    fs.writeFileSync(legacy, JSON.stringify({ enabled: false }));
    assert.equal(instance.active, false);
    assert.equal(instance.setConsent(true).enabled, false);
    assert.equal(instance.setConsent(false).optedIn, false);
    fs.writeFileSync(legacy, JSON.stringify({ enabled: true, userId: legacyId }));
    assert.equal(instance.active, false);
    assert.deepEqual(JSON.parse(fs.readFileSync(saved)), { v: 2, enabled: false, generation: 3 });
    assert.equal(fs.existsSync(saved + '.bak'), false);
    const fresh = createDesktopTelemetry({ ...config, env: {} });
    assert.equal(fresh.active, false);
    fs.writeFileSync(saved, '{"v":2,"enabled":true,');
    assert.equal(fresh.opened(), false);
    fs.writeFileSync(saved, JSON.stringify({ v: 2, enabled: true, id: 'secret' }));
    assert.equal(fresh.opened(), false);
    assert.equal(calls.length, 0);
  }
});

test('disabling cancels pending work, forgets identity and ignores results spanning a consent change', async t => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-usage-reset-'));
  t.after(() => fs.rmSync(homeDir, { recursive: true, force: true }));
  const sent = [];
  const options = {
    homeDir,
    wingVersion: version,
    env: {},
    fetchImpl: async (_url, init) => {
      sent.push(init);
    }
  };
  const service = createDesktopTelemetry(options);
  service.setConsent(true);
  const old = service.beginExport('web');
  service.setConsent(false);
  await service.flush();
  assert.equal(sent.length, 0);
  service.setConsent(true);
  await service.flush();
  old(true);
  const other = createDesktopTelemetry(options);
  assert.equal(other.opened(), true);
  await other.flush();
  const firstId = JSON.parse(sent[0].body).id;
  assert.equal(JSON.parse(sent[1].body).id, firstId);
  service.setConsent(false);
  assert.equal(other.opened(), false);
  other.setConsent(true);
  assert.equal(service.active, true);
  await other.flush();
  await service.flush();
  assert.equal(sent.length, 3);
  assert.notEqual(JSON.parse(sent[2].body).id, firstId);
  const finish = service.beginExport('pc');
  finish(false);
  finish(true);
  service.beginExport('harmonyos')(true);
  service.beginExport('android')(true);
  service.beginExport('personal target')(false);
  service.trackProjectCreate({ projectId: 'private', kind: 'spark' });
  service.trackProjectCreate({ projectId: 'private', kind: 'fork' });
  await service.flush();
  assert.deepEqual(
    sent
      .slice(3)
      .map(({ body }) => JSON.parse(body))
      .map(row => [row.event, row.dimension, row.result]),
    [
      ['export', 'desktop', 'fail'],
      ['export', 'harmony', 'ok'],
      ['export', 'android', 'ok'],
      ['export', 'other', 'fail'],
      ['create', 'new', undefined]
    ]
  );
  let started;
  const dispatched = new Promise(resolve => {
    started = resolve;
  });
  const slow = createDesktopTelemetry({
    ...options,
    fetchImpl: (_url, { signal }) =>
      new Promise(resolve => {
        signal.addEventListener('abort', () => resolve(), { once: true });
        started(signal);
      })
  });
  slow.opened();
  const signal = await dispatched;
  slow.setConsent(false);
  assert.equal(signal.aborted, true);
  await slow.flush();
});

async function localReceiver(t) {
  const events = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    events.push({ method: req.method, url: req.url, headers: req.headers, data: JSON.parse(body) });
    res.writeHead(204).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { events, endpoint: 'http://127.0.0.1:' + server.address().port + '/api/wing/usage/v2' };
}

test('real launchers report a workbench boot, keeping CLI, stdio MCP and watchdog restarts silent', {
  timeout: 90_000
}, async t => {
  const { events, endpoint } = await localReceiver(t);
  // Stage the entrypoints like build-desktop.mjs and pack-registry.mjs. Resolve the same locked dependencies as Wing.
  const stage = fs.mkdtempSync(path.join(ROOT_DIR, 'node_modules', 'wing-launch-test-'));
  t.after(() => fs.rmSync(stage, { recursive: true, force: true, maxRetries: 5 }));
  for (const item of ['server', 'bin', 'package.json', 'vendor/egret2d/package.json', 'vendor/egret3d/package.json']) {
    fs.cpSync(path.join(ROOT_DIR, item), path.join(stage, item), { recursive: true });
  }
  fs.mkdirSync(path.join(stage, 'dist'));
  fs.writeFileSync(path.join(stage, 'dist', 'index.html'), '<!doctype html>');
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    EGRET_WING_HOME: path.join(stage, 'home'),
    EGRET_WING_FORCE_BASE: '1',
    EGRET_WING_BASE_DIR: stage,
    EGRET_WING_ENGINE_OFFLINE: '1',
    EGRET_WING_TELEMETRY_URL: endpoint,
    EGRET_WING_TELEMETRY: '',
    EGRET_WING_WATCHDOG_RESTARTS: '0'
  };
  function run(args, overrides = {}) {
    return spawn(process.execPath, args, { cwd: stage, env: { ...env, ...overrides }, windowsHide: true });
  }
  async function boot(expect, options = {}) {
    const count = events.length;
    const child = run(['bin/egret-wing.mjs', '--port=0', '--no-open'], options);
    const exited = once(child, 'exit');
    try {
      let logs = '';
      child.stderr.on('data', chunk => {
        logs += chunk;
      });
      const url = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('No workbench address: ' + logs)), 15000);
        child.once('exit', () => {
          clearTimeout(timer);
          reject(Error('Boot failed: ' + logs));
        });
        child.stdout.on('data', chunk => {
          logs += chunk;
          const address = logs.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
          if (address) {
            clearTimeout(timer);
            resolve(address);
          }
        });
      });
      const status = await (await fetch(url + '/api/insights/consent')).json();
      assert.equal(status.channel, expect);
      if (!status.decided) {
        assert.equal(status.enabled, false);
        const headers = { 'X-Wing-Consent': status.revision };
        assert.equal((await (await post({ url }, 'consent', { enabled: true }, headers)).json()).enabled, true);
      }
      const expected = options.EGRET_WING_WATCHDOG_RESTARTS !== '1' && options.EGRET_WING_TELEMETRY !== '0';
      for (let i = 0; i < (expected ? 200 : 10) && events.length === count; i++)
        await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(events.length, count + Number(expected));
      return status;
    } finally {
      child.kill();
      await exited;
    }
  }
  const desktop = { EGRET_WING_DESKTOP_SHELL: '1' };
  const npm = { EGRET_WING_DESKTOP_SHELL: '0' };
  assert.equal((await boot('desktop', desktop)).decided, false);
  assert.equal((await boot('desktop', desktop)).enabled, true);
  await boot('desktop', { ...desktop, EGRET_WING_WATCHDOG_RESTARTS: '1' });
  fs.renameSync(path.join(stage, 'server/index.mjs'), path.join(stage, 'server/wing-server.mjs'));
  fs.copyFileSync(path.join(ROOT_DIR, 'npm/registry-entry.mjs'), path.join(stage, 'server/index.mjs'));
  assert.equal((await boot('npm', npm)).decided, false);
  assert.equal((await boot('npm', npm)).enabled, true);
  assert.equal((await boot('npm', { ...npm, EGRET_WING_TELEMETRY: '0' })).enabled, false);
  for (const args of [
    ['bin/egret-wing.mjs', '--help'],
    ['bin/egret-wing.mjs', 'git', '--help'],
    ['bin/egret-wing-mcp.mjs']
  ]) {
    const child = run(args, npm);
    const exited = once(child, 'exit');
    child.stdin.end();
    child.stdout.resume();
    child.stderr.resume();
    assert.equal((await exited)[0], 0);
  }
  assert.deepEqual(
    events.map(row => [row.data.channel, row.data.event]),
    [
      ['desktop', 'first_open'],
      ['desktop', 'open'],
      ['npm', 'first_open'],
      ['npm', 'open']
    ]
  );
});

function post(app, route, body, headers = {}) {
  return fetch(app.url + '/api/insights/' + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: app.url, ...headers },
    body: JSON.stringify(body)
  });
}

async function postCurrent(app, route, body) {
  const response = await fetch(app.url + '/api/insights/consent');
  assert.equal(response.status, 200);
  const { revision } = await response.json();
  assert.match(revision, uid);
  return post(app, route, body, { 'X-Wing-Consent': revision });
}

async function consentProfile(t) {
  const { endpoint, events } = await localReceiver(t);
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-consent-'));
  const app = await createWingServer({
    homeDir,
    gamesRoot: path.join(homeDir, 'games'),
    isDesktopShell: false,
    telemetryUrl: endpoint,
    port: 0
  });
  const other = createDesktopTelemetry({
    homeDir,
    isDesktopShell: false,
    wingVersion: version,
    telemetryUrl: endpoint
  });
  t.after(async () => {
    other.stop();
    await app.close();
    fs.rmSync(homeDir, { recursive: true, force: true });
  });
  const read = () => fetch(app.url + '/api/insights/consent');
  const status = async () => (await read()).json();
  return { app, other, events, read, status, file: path.join(homeDir, 'usage-v2-npm.json') };
}

test('consent revision rejects an earlier opt-in after another workbench withdraws', async t => {
  const { app, other, events, status, file } = await consentProfile(t);
  const before = await status();
  other.setConsent(true);
  other.setConsent(false);
  const stale = { 'X-Wing-Consent': before.revision };
  assert.equal((await post(app, 'consent', { enabled: true }, stale)).status, 409);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { v: 2, enabled: false, generation: 2 });
  assert.notEqual((await status()).revision, before.revision);
  await Promise.all([app.telemetry.flush(), other.flush()]);
  assert.deepEqual(events, []);
});

test('consent revision invalidates other dialogs on every consecutive refusal', async t => {
  const { app, other, events, status, file } = await consentProfile(t);
  // An older v2 refusal has no local generation. Several refusals follow without an opt-in between them.
  fs.writeFileSync(file, JSON.stringify({ v: 2, enabled: false }));
  const original = await status();
  let current = original;
  for (let generation = 1; generation <= 3; generation++) {
    const stale = { 'X-Wing-Consent': current.revision };
    other.setConsent(false);
    assert.equal((await post(app, 'consent', { enabled: true }, stale)).status, 409);
    const next = await status();
    assert.match(next.revision, uid);
    assert.notEqual(next.revision, current.revision);
    assert.deepEqual(JSON.parse(fs.readFileSync(file)), { v: 2, enabled: false, generation });
    current = next;
  }
  const oldest = { 'X-Wing-Consent': original.revision };
  assert.equal((await post(app, 'consent', { enabled: true }, oldest)).status, 409);
  const accepted = await post(app, 'consent', { enabled: true }, { 'X-Wing-Consent': current.revision });
  assert.equal(accepted.status, 200);
  const enabled = await accepted.json();
  assert.match(enabled.revision, uid);
  assert.notEqual(enabled.revision, current.revision);
  assert.deepEqual(enabled, await status());
  assert.equal(other.active, true);
  await app.telemetry.flush();
  const repeated = await postCurrent(app, 'consent', { enabled: true });
  assert.equal(repeated.status, 200);
  assert.deepEqual(await repeated.json(), enabled);
  await app.telemetry.flush();
  assert.equal(events.length, 1);
  const { id } = events[0].data;
  assert.match(id, uid);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { v: 2, enabled: true, generation: 4, id });
  assert.equal(JSON.stringify(enabled).includes(id), false);
  assert.equal('generation' in enabled, false);
});

test('consent revision drops delayed browser events across withdrawal and renewed consent', async t => {
  const { app, other, events, status } = await consentProfile(t);
  other.setConsent(true);
  await other.flush();
  const first = await status();
  other.setConsent(false);
  const off = await status();
  other.setConsent(true);
  await other.flush();
  const fresh = await status();
  const feature = { event: 'feature', dimension: 'shader' };
  for (const snapshot of [first, off]) {
    const result = await post(app, 'event', feature, { 'X-Wing-Consent': snapshot.revision });
    assert.equal(result.status, 409);
  }
  assert.equal((await post(app, 'event', feature)).status, 409);
  assert.notEqual(first.revision, fresh.revision);
  assert.equal((await post(app, 'event', feature, { 'X-Wing-Consent': fresh.revision })).status, 200);
  await app.telemetry.flush();
  assert.deepEqual(
    events.map(row => row.data.event),
    ['first_open', 'first_open', 'feature']
  );
  assert.notEqual(events[0].data.id, events[1].data.id);
  for (const { data, headers } of events) {
    assert.equal('generation' in data, false);
    assert.equal('revision' in data, false);
    assert.equal(headers['x-wing-consent'], undefined);
  }
  assert.equal(events[2].data.id, events[1].data.id);
  for (const snapshot of [first, off, fresh]) {
    assert.match(snapshot.revision, uid);
    assert.equal(JSON.stringify(events).includes(snapshot.revision), false);
  }
});

test('consent revision is required to enable sharing but never to withdraw', async t => {
  const { app, events, file } = await consentProfile(t);
  assert.equal((await post(app, 'consent', { enabled: true })).status, 409);
  assert.equal(fs.existsSync(file), false);
  const refusal = await post(app, 'consent', { enabled: false });
  assert.equal(refusal.status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { v: 2, enabled: false, generation: 1 });
  const { revision } = await refusal.json();
  assert.match(revision, uid);
  assert.equal((await post(app, 'event', { event: 'play' }, { 'X-Wing-Consent': revision })).status, 200);
  await app.telemetry.flush();
  assert.deepEqual(events, []);
});

async function failSettingRead(t, file, request) {
  const original = fs.readFileSync;
  let refused = false;
  const inaccessible = t.mock.method(fs, 'readFileSync', (name, ...args) => {
    if (name === file && !refused) {
      refused = true;
      throw Object.assign(new Error('temporarily unavailable'), { code: 'EACCES' });
    }
    return original(name, ...args);
  });
  try {
    const result = await request();
    assert.equal(refused, true);
    assert.equal(result.status, 503);
  } finally {
    inaccessible.mock.restore();
  }
}

test('consent revision does not report a transient read failure as a confirmed refusal', async t => {
  const { app, file, read, status } = await consentProfile(t);
  app.telemetry.setConsent(true);
  await app.telemetry.flush();
  const saved = fs.readFileSync(file, 'utf8');
  const before = await status();
  await failSettingRead(t, file, read);
  const headers = { 'X-Wing-Consent': before.revision };
  await failSettingRead(t, file, () => post(app, 'consent', { enabled: true }, headers));
  assert.equal(fs.readFileSync(file, 'utf8'), saved);
  assert.equal((await status()).enabled, true);
  assert.equal((await post(app, 'consent', { enabled: false })).status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { v: 2, enabled: false, generation: 2 });
});

test('consent revision survives an I/O failure during withdrawal without reusing an old refusal', async t => {
  const { app, other, file, status, events } = await consentProfile(t);
  const previous = other.setConsent(false);
  assert.match(previous.revision, uid);
  assert.equal((await postCurrent(app, 'consent', { enabled: true })).status, 200);
  await app.telemetry.flush();
  const saved = fs.readFileSync(file, 'utf8');
  assert.equal(events.length, 1);
  assert.deepEqual(JSON.parse(saved), { v: 2, enabled: true, generation: 2, id: events[0].data.id });
  // The other window last saw refusal 1. Losing the read must not reset the next refusal to that same value.
  await failSettingRead(t, file, () => post(app, 'consent', { enabled: false }));
  assert.equal(fs.readFileSync(file, 'utf8'), saved);
  const pending = await status();
  assert.equal(pending.withdrawalPending, true);
  assert.equal(pending.optedIn, true);
  assert.equal(pending.enabled, false);
  assert.equal(app.telemetry.opened(), false);
  assert.equal((await post(app, 'consent', { enabled: false })).status, 200);
  assert.throws(() => other.setConsent(true, previous.revision), { code: 'STALE_CONSENT' });
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { v: 2, enabled: false, generation: 3 });
  assert.equal(other.active, false);
  await Promise.all([app.telemetry.flush(), other.flush()]);
  assert.equal(events.length, 1);
});

test('repairing a corrupted refusal does not revive an earlier dialog in a second workbench', async t => {
  const { app, other, file, events, status } = await consentProfile(t);
  other.setConsent(false);
  const stale = { 'X-Wing-Consent': (await status()).revision };
  fs.writeFileSync(file, '{"v":2,"enabled":');
  other.setConsent(false);
  assert.equal((await post(app, 'consent', { enabled: true }, stale)).status, 409);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { v: 2, enabled: false, generation: 1 });
  await app.telemetry.flush();
  assert.deepEqual(events, []);
  assert.equal((await postCurrent(app, 'consent', { enabled: true })).status, 200);
  await app.telemetry.flush();
  assert.deepEqual(
    events.map(row => row.data.event),
    ['first_open']
  );
});

test('consent revision rejects corrupted settings and allows explicit removal', async t => {
  const { app, file, read, status, events } = await consentProfile(t);
  const headers = { 'X-Wing-Consent': (await status()).revision };
  for (const bytes of ['{"v":2,', '{"v":2,"enabled":true,"id":"bad"}']) {
    fs.writeFileSync(file, bytes);
    assert.equal((await read()).status, 503);
    assert.equal((await post(app, 'consent', { enabled: true }, headers)).status, 503);
    assert.equal(fs.readFileSync(file, 'utf8'), bytes);
    assert.equal((await post(app, 'consent', { enabled: false })).status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(file)), { v: 2, enabled: false, generation: 1 });
  }
  await app.telemetry.flush();
  assert.deepEqual(events, []);
});

test('a failed withdrawal pauses sending and keeps the saved choice visible until a successful retry', async t => {
  const { endpoint } = await localReceiver(t);
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-withdraw-'));
  const app = await createWingServer({
    homeDir,
    gamesRoot: path.join(homeDir, 'games'),
    isDesktopShell: false,
    telemetryUrl: endpoint,
    port: 0
  });
  t.after(async () => {
    await app.close();
    fs.rmSync(homeDir, { recursive: true, force: true });
  });
  const file = path.join(homeDir, 'usage-v2-npm.json');
  const readStatus = async () => (await fetch(app.url + '/api/insights/consent')).json();
  assert.equal((await postCurrent(app, 'consent', { enabled: true })).status, 200);
  await app.telemetry.flush();
  const rename = fs.renameSync;
  const unavailable = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === file) throw new Error('storage unavailable');
    return rename(from, to);
  });
  assert.equal((await post(app, 'consent', { enabled: false })).status, 503);
  unavailable.mock.restore();
  assert.equal(app.telemetry.opened(), false);
  const pending = await readStatus();
  assert.equal(pending.enabled, false);
  assert.equal(pending.optedIn, true);
  assert.equal(pending.withdrawalPending, true);
  assert.equal((await (await postCurrent(app, 'consent', { enabled: true })).json()).withdrawalPending, true);
  assert.equal(app.telemetry.active, false);
  assert.equal((await post(app, 'consent', { enabled: false })).status, 200);
  const saved = await readStatus();
  assert.equal(saved.optedIn, false);
  assert.equal(saved.withdrawalPending, undefined);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { v: 2, enabled: false, generation: 2 });
});

test('the package workbench uses a separate choice and id, validates local writes and remembers the choice on restart', async t => {
  const { events, endpoint } = await localReceiver(t);
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-usage-npm-'));
  const options = { homeDir, gamesRoot: path.join(homeDir, 'games'), telemetryUrl: endpoint, port: 0 };
  let app;
  t.after(async () => {
    await app?.close();
    fs.rmSync(homeDir, { recursive: true, force: true });
  });
  for (const isDesktopShell of [false, true]) {
    app = await createWingServer({ ...options, isDesktopShell });
    const status = await (await fetch(app.url + '/api/insights/consent')).json();
    assert.match(status.revision, uid);
    assert.deepEqual(status, {
      revision: status.revision,
      channel: isDesktopShell ? 'desktop' : 'npm',
      optedIn: false,
      enabled: false,
      disabledByEnvironment: false,
      decided: false
    });
    assert.equal((await post(app, 'consent', { enabled: true }, { origin: 'https://other.invalid' })).status, 403);
    assert.equal((await post(app, 'consent', { enabled: true }, { 'content-type': 'text/plain' })).status, 403);
    assert.equal((await post(app, 'consent', { enabled: 'true' })).status, 400);
    assert.equal((await post(app, 'consent', { enabled: true, project: 'private' })).status, 400);
    assert.equal((await postCurrent(app, 'event', { event: 'play' })).status, 200);
    assert.equal((await post(app, 'consent', { enabled: false })).status, 200);
    assert.equal((await postCurrent(app, 'event', { event: 'feature', dimension: 'bones' })).status, 200);
    await app.telemetry.flush();
    assert.equal(events.length, isDesktopShell ? 2 : 0);
    for (let i = 0; i < 2; i++)
      assert.equal((await (await postCurrent(app, 'consent', { enabled: true })).json()).enabled, true);
    await app.telemetry.flush();
    for (const invalid of [
      { event: 'first_open' },
      { event: 'create', dimension: 'new' },
      { event: 'feature' },
      { event: 'play', dimension: 'other' },
      { event: 'feature', dimension: 'project source' },
      { event: 'feature', dimension: 'shader', body: 'secret' },
      { event: 'edit', prompt: 'x'.repeat(500) }
    ])
      assert.equal((await post(app, 'event', invalid)).status, 400);
    await app.close();
    app = await createWingServer({ ...options, isDesktopShell });
    await app.telemetry.flush();
    assert.equal((await post(app, 'consent', { enabled: false })).status, 200);
    assert.equal((await postCurrent(app, 'event', { event: 'play' })).status, 200);
    await app.telemetry.flush();
    await app.close();
    app = undefined;
  }
  const rows = events.map(evt => evt.data);
  assert.deepEqual(
    rows.map(row => [row.channel, row.event]),
    [
      ['npm', 'first_open'],
      ['npm', 'open'],
      ['desktop', 'first_open'],
      ['desktop', 'open']
    ]
  );
  assert.equal(rows[0].id, rows[1].id);
  assert.equal(rows[2].id, rows[3].id);
  assert.notEqual(rows[0].id, rows[2].id);
});

test('real project operations send only v2 fields and distinguish export failures from delivered files', async t => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-v2-operations-'));
  const { events, endpoint } = await localReceiver(t);
  const gamesRoot = path.join(tmpRoot, 'games');
  const homeDir = path.join(tmpRoot, 'wing-home-user-a');
  copyDirRecursive(path.join(FIXTURE_GAMES, 'catch-the-moon'), path.join(gamesRoot, 'lantern-bay-market'));
  const lanternMetaPath = path.join(gamesRoot, 'lantern-bay-market', 'wing.project.json');
  const lanternMeta = JSON.parse(fs.readFileSync(lanternMetaPath, 'utf8'));
  lanternMeta.id = 'lantern-bay-market';
  fs.writeFileSync(lanternMetaPath, JSON.stringify(lanternMeta, null, 2), 'utf8');

  copyDirRecursive(path.join(FIXTURE_GAMES, 'snow-shrine-3d'), path.join(gamesRoot, 'inkfeather-seven'));
  const officialMetaPath = path.join(gamesRoot, 'inkfeather-seven', 'wing.project.json');
  const officialMeta = JSON.parse(fs.readFileSync(officialMetaPath, 'utf8'));
  officialMeta.id = 'inkfeather-seven';
  fs.writeFileSync(officialMetaPath, JSON.stringify(officialMeta, null, 2), 'utf8');

  const freshExternalDir = path.join(tmpRoot, 'fresh-external-secret-title');
  fs.mkdirSync(freshExternalDir, { recursive: true });
  const existingExternalDir = path.join(tmpRoot, 'existing-external-game');
  copyDirRecursive(path.join(FIXTURE_GAMES, 'catch-the-moon'), existingExternalDir);

  const app = await createWingServer({
    gamesRoot,
    homeDir,
    port: 0,
    isDesktopShell: true,
    protectTemplates: true,
    telemetryUrl: endpoint
  });
  t.after(async () => {
    await app.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 3 });
  });
  assert.equal(app.telemetry.active, false);
  assert.equal((await postCurrent(app, 'consent', { enabled: true })).status, 200);
  assert.equal(app.telemetry.active, true);
  // User A: 4 project creations (2 forks, 1 auto_fork, 1 fresh open_external; re-opening existingExternalDir does not inflate)
  const forkOfficialRes = await fetch(`${app.url}/api/projects/inkfeather-seven/fork`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '我的机密商业游戏标题Alpha' })
  });
  assert.equal(forkOfficialRes.status, 200);
  const createdId = (await forkOfficialRes.json()).project.id;

  const forkUserRes = await fetch(`${app.url}/api/projects/${encodeURIComponent(createdId)}/fork`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '副本二号' })
  });
  assert.equal(forkUserRes.status, 200);

  const autoForkRes = await fetch(`${app.url}/api/projects/lantern-bay-market/tuning`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ values: {} })
  });
  assert.equal(autoForkRes.status, 200);

  assert.equal(
    (
      await fetch(`${app.url}/api/projects/open-external`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ folderPath: freshExternalDir })
      })
    ).status,
    200
  );
  assert.equal(
    (
      await fetch(`${app.url}/api/projects/open-external`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ folderPath: existingExternalDir })
      })
    ).status,
    200
  );

  // User A: 4 package / export outputs
  for (const route of [
    `/api/projects/${encodeURIComponent(createdId)}/export/source.zip`,
    `/api/projects/${encodeURIComponent(createdId)}/export/playable.html`,
    `/api/projects/${encodeURIComponent(createdId)}/export/wechat-minigame.zip`,
    `/api/projects/${encodeURIComponent(createdId)}/export/douyin-minigame.zip`
  ]) {
    const expRes = await fetch(`${app.url}${route}`);
    assert.equal(expRes.status, 200, route);
    const bytes = await expRes.arrayBuffer();
    assert.ok(bytes.byteLength > 100, route);
  }

  const job = app.jobs.start({ kind: 'edit', projectId: createdId, title: 'private' });
  await app.jobs.run(job, async () => {
    app.orchestrator.reportProgress(createdId, 'cli', 'secret prompt');
    app.orchestrator.reportProgress(createdId, 'cli-activity', 'secret text');
    app.orchestrator.reportProgress(createdId, 'llm', 'private model');
  });
  for (const body of [
    { event: 'project_open' },
    { event: 'play' },
    { event: 'edit' },
    { event: 'feature', dimension: 'skin' }
  ])
    assert.equal((await postCurrent(app, 'event', body)).status, 200);

  const rejected = await fetch(app.url + '/api/projects/' + createdId + '/export/ios.zip?runtime=auto');
  assert.equal(rejected.status, 400);
  const native = await fetch(app.url + '/api/desktop/mobile/' + createdId + '/android/invalid', {
    method: 'POST',
    headers: { origin: app.url, 'x-wing-mobile': 'build' }
  });
  assert.equal(native.status, 400);
  await app.telemetry.flush();
  const rows = events.map(item => item.data);
  assert.equal(new Set(rows.map(row => row.id)).size, 1);
  assert.equal(new Set(rows.map(row => row.eid)).size, rows.length);
  const counts = rows.map(row => [row.event, row.dimension, row.result].filter(Boolean).join('/')).sort();
  assert.deepEqual(
    counts,
    [
      'first_open',
      'create/fork',
      'create/fork',
      'create/fork',
      'create/import',
      'agent',
      'project_open',
      'play',
      'edit',
      'feature/skin',
      'export/web/ok',
      'export/web/ok',
      'export/wechat/ok',
      'export/douyin/ok',
      'export/ios/fail',
      'export/android/fail'
    ].sort()
  );
  for (const { method, url, headers, data } of events) {
    assert.equal(method, 'POST');
    assert.equal(url, '/api/wing/usage/v2');
    assert.equal(headers['content-type'], 'application/json');
    assert.equal(headers['x-forwarded-for'], undefined);
    assert.equal(headers['x-real-ip'], undefined);
    assert.equal(headers.cookie, undefined);
    assert.equal(data.channel, 'desktop');
    assert.equal(data.v, 2);
    assert.equal(data.version, version);
    assert.match(data.id, uid);
    assert.match(data.eid, uid);
    assert.ok(['windows', 'macos', 'linux', 'other'].includes(data.os));
    const keys = ['id', 'eid', 'event', 'v', 'os', 'channel', 'version'];
    if (['create', 'feature', 'export'].includes(data.event)) keys.push('dimension');
    if (data.event === 'export') keys.push('result');
    assert.deepEqual(Object.keys(data).sort(), keys.sort());
  }
  assert.doesNotMatch(JSON.stringify(rows), /我的机密商业游戏标题Alpha|fresh-external-secret-title|private|secret/);
  assert.equal(JSON.stringify(rows).includes(createdId), false);
});

test('legacy v1 receiver remains compatible with historical synthetic desktop events', async t => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-legacy-synthetic-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
  const dataDir = path.join(tmpRoot, 'official-data');
  const receiver = await createOfficialTelemetryServer({
    host: '127.0.0.1',
    port: 0,
    dataDir,
    adminToken: 'egret-admin-secret',
    rateLimitPerMinute: 50
  });
  t.after(() => receiver.close());
  const userAId = legacyId;
  for (const evt of [
    { event: 'project_create', kind: 'fork', template: 'inkfeather-seven' },
    { event: 'project_create', kind: 'fork' },
    { event: 'project_create', kind: 'auto_fork', template: 'lantern-bay-market' },
    { event: 'project_create', kind: 'open_external' },
    { event: 'project_export', kind: 'source_zip', target: 'web' },
    { event: 'project_export', kind: 'playable_html', target: 'web' },
    { event: 'project_export', kind: 'minigame_zip', target: 'wechat' },
    { event: 'project_export', kind: 'minigame_zip', target: 'douyin' }
  ]) {
    const resA = await fetch(receiver.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.18' },
      body: JSON.stringify({
        v: 1,
        userId: userAId,
        ...evt,
        osName: 'Windows',
        osVersion: '11',
        platform: 'win32',
        arch: 'x64'
      })
    });
    assert.equal(resA.status, 204);
  }

  // Simulate a second distinct user (User B on macOS 15.2 from IP 198.51.100.42) creating 1 project and exporting 2 Android builds
  const userBId = '880e8400-e29b-41d4-a716-446655440099';
  for (const evt of [
    { event: 'project_create', kind: 'spark', mode: '3d', target: '', runtime: '' },
    { event: 'project_export', kind: 'mobile_package', mode: '3d', target: 'android', runtime: 'native' },
    { event: 'project_export', kind: 'minigame_zip', mode: '3d', target: 'wechat', runtime: '' }
  ]) {
    const resB = await fetch(receiver.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-real-ip': '198.51.100.42'
      },
      body: JSON.stringify({
        v: 1,
        userId: userBId,
        ...evt,
        osName: 'macOS',
        osVersion: '15.2',
        osRelease: '24.2.0',
        platform: 'darwin',
        arch: 'arm64',
        wingVersion: '1.4.1',
        engineVersion: '7.3.1'
      })
    });
    assert.equal(resB.status, 204);
  }

  // Stats endpoint requires admin token
  assert.equal((await fetch(`${receiver.statsUrl}?days=10`)).status, 403);

  const statsRes = await fetch(`${receiver.statsUrl}?days=10`, {
    headers: { authorization: 'Bearer egret-admin-secret' }
  });
  assert.equal(statsRes.status, 200);
  const summary = await statsRes.json();

  // Global deduplication & totals across User A + User B
  assert.equal(summary.totals.uniqueDesktopUsers, 2);
  assert.equal(summary.totals.uniqueCreatorUsers, 2);
  assert.equal(summary.totals.uniqueExporterUsers, 2);
  assert.equal(summary.totals.uniqueIps, 2);
  assert.equal(summary.totals.projectCreates, 5);
  assert.equal(summary.totals.projectExports, 6);
  // Both User A and User B exported to WeChat -> 2 total exports from 2 unique users!
  assert.equal(summary.projectExports.byTarget.wechat, 2);
  assert.equal(summary.projectExports.uniqueUsersByTarget.wechat, 2);
  assert.equal(summary.projectExports.uniqueUsersByTarget.android, 1);

  // Per-user attribution: verify every create and export belongs accurately to User A vs User B
  const profileA = summary.users.find(u => u.userId === userAId);
  const profileB = summary.users.find(u => u.userId === userBId);
  assert.ok(profileA);
  assert.ok(profileB);

  assert.equal(profileA.lastIp, '203.0.113.18');
  assert.deepEqual(profileA.ips, ['203.0.113.18']);
  assert.ok(profileA.osName.length > 0);
  assert.ok(profileA.osVersion.length > 0);
  assert.equal(profileA.projectCreates.total, 4);
  assert.deepEqual(profileA.projectCreates.byKind, { fork: 2, auto_fork: 1, open_external: 1 });
  assert.deepEqual(profileA.projectCreates.byOfficialTemplate, { 'inkfeather-seven': 1, 'lantern-bay-market': 1 });
  assert.equal(profileA.projectExports.total, 4);
  assert.deepEqual(profileA.projectExports.byTarget, { web: 2, douyin: 1, wechat: 1 });

  assert.equal(profileB.lastIp, '198.51.100.42');
  assert.equal(profileB.os, 'macOS 15.2 (darwin-arm64)');
  assert.equal(profileB.projectCreates.total, 1);
  assert.deepEqual(profileB.projectCreates.byKind, { spark: 1 });
  assert.equal(profileB.projectExports.total, 2);
  assert.deepEqual(profileB.projectExports.byTarget, { android: 1, wechat: 1 });
  assert.deepEqual(profileB.projectExports.byMobileRuntime, { native: 1 });

  // Single-user drill-down query (?user=880e8400)
  const singleRes = await fetch(`${receiver.statsUrl}?days=10&user=880e8400`, {
    headers: { authorization: 'Bearer egret-admin-secret' }
  });
  assert.equal(singleRes.status, 200);
  const singleSummary = await singleRes.json();
  assert.equal(singleSummary.totals.uniqueDesktopUsers, 1);
  assert.equal(singleSummary.users[0].recentEvents.length, 3);

  const textRes = await fetch(`${receiver.statsUrl}?days=10&format=text`, {
    headers: { authorization: 'Bearer egret-admin-secret' }
  });
  assert.equal(textRes.status, 200);
  const reportText = await textRes.text();
  assert.match(reportText, /活跃桌面端独立用户数：2 人（来源独立 IP：2 个）/);
  assert.match(reportText, /203\.0\.113\.18/);
  assert.match(reportText, /macOS 15\.2 \(darwin-arm64\)/);
  assert.equal(
    reportText.replace(/生成时间：\S+/, '生成时间：<iso>'),
    formatTelemetryReportText(summary).replace(/生成时间：\S+/, '生成时间：<iso>')
  );

  // Only this historical receiver recorded a proxy address.
  const jsonlFiles = fs.readdirSync(dataDir).filter(f => f.endsWith('.jsonl'));
  assert.equal(jsonlFiles.length, 1);
  const rawJsonl = fs.readFileSync(path.join(dataDir, jsonlFiles[0]), 'utf8');
  assert.match(rawJsonl, /203\.0\.113\.18/);
});

test('official receiver enforces schema whitelist, body size cap and rate limit, and offline outage never blocks Wing', async t => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-telemetry-resilience-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  assert.equal(validateTelemetryPayload({ v: 1, event: 'unknown' }).ok, false);
  assert.equal(
    validateTelemetryPayload({
      v: 1,
      event: 'project_create',
      kind: 'fork',
      userId: 'not-a-uuid'
    }).ok,
    false
  );

  const receiver = await createOfficialTelemetryServer({
    host: '127.0.0.1',
    port: 0,
    dataDir: path.join(tmpRoot, 'data'),
    rateLimitPerMinute: 2
  });

  // Method check
  assert.equal((await fetch(receiver.endpoint)).status, 405);

  // Oversized payload -> 413
  const hugeRes = await fetch(receiver.endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pad: 'x'.repeat(3000) })
  });
  assert.equal(hugeRes.status, 413);

  // Valid payload x2 -> 204, 3rd within same minute -> 429 rate limited
  const validBody = JSON.stringify({
    v: 1,
    userId: '550e8400-e29b-41d4-a716-446655440000',
    event: 'project_create',
    kind: 'spark',
    mode: '3d',
    osName: 'Windows 11 Pro',
    osVersion: '10.0.26100',
    osRelease: '10.0.26100',
    platform: 'win32',
    arch: 'x64',
    wingVersion: '1.4.1',
    engineVersion: '7.3.1',
    injectedSecretField: 'should-be-dropped'
  });
  assert.equal(
    (
      await fetch(receiver.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: validBody
      })
    ).status,
    204
  );
  assert.equal(
    (
      await fetch(receiver.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: validBody
      })
    ).status,
    204
  );
  assert.equal(
    (
      await fetch(receiver.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: validBody
      })
    ).status,
    429
  );

  const deadEndpoint = new URL('/api/wing/usage/v2', receiver.endpoint).href;
  await receiver.close();

  // Wing Desktop must work fast and cleanly even when the official website receiver is completely unreachable
  const gamesRoot = path.join(tmpRoot, 'games');
  copyDirRecursive(path.join(FIXTURE_GAMES, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'));
  const app = await createWingServer({
    gamesRoot,
    homeDir: path.join(tmpRoot, 'home'),
    port: 0,
    protectTemplates: true,
    isDesktopShell: true,
    telemetryUrl: deadEndpoint,
    telemetryTimeoutMs: 300
  });
  t.after(() => app.close());

  assert.equal((await postCurrent(app, 'consent', { enabled: true })).status, 200);
  assert.equal(app.telemetry.active, true);
  const forkRes = await fetch(`${app.url}/api/projects/catch-the-moon/fork`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '断网环境下照常创作' })
  });
  assert.equal(forkRes.status, 200);
  const { project } = await forkRes.json();

  const zipRes = await fetch(`${app.url}/api/projects/${encodeURIComponent(project.id)}/export/source.zip`);
  assert.equal(zipRes.status, 200);
  await app.telemetry.flush();

  // Deployment script must keep LF line endings so copying from Windows to Linux never fails with /bin/bash^M
  const deployScript = fs.readFileSync(new URL('../scripts/deploy-official-telemetry.sh', import.meta.url), 'utf8');
  assert.equal(deployScript.includes('\r'), false);
  assert.match(deployScript, /official-telemetry-server\.mjs/);
  assert.match(deployScript, /MemoryMax=128M/);
});
