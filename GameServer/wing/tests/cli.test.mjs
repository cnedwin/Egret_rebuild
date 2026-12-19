// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { canonicalTextBytes } from '../../../tools/lib/file-identity.mjs';
import { binary } from '../../tests/support.mjs';
import { QuestBudgetError } from '../preview.mjs';

const path = fileURLToPath(new URL('../egs-wing.mjs', import.meta.url));
const script = [path, '--egs', binary];

test('capabilities filters child output and handles older binaries without echoing diagnostics', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'egs-capabilities-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  // Node stands in for the trusted executable. Its first argument must be the project-free subcommand.
  const run = (...args) => promisify(execFile)(process.execPath, [path, 'capabilities', ...args], {
    cwd, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, EGS_BIN: process.execPath,
      EGS_ADMIN_KEY: 'private-admin', EGS_SECRET: 'private-session', EGS_SDK_BEARER: 'private-bearer' }
  });
  const child = source => writeFileSync(join(cwd, 'capabilities'), canonicalTextBytes(source));
  const rejected = code => error => error.stdout === '' && error.stderr.trim() === JSON.stringify({ error: code });
  child("console.error('private failure'); process.exitCode = 1;");
  await assert.rejects(run(), rejected('EGS_CAPABILITIES_UNAVAILABLE'));
  child("console.log('private malformed response');");
  await assert.rejects(run(), rejected('EGS_CAPABILITIES_INVALID'));
  const role = { configured: false, status: 'unconfigured', next: 'configureRole', supported: true };
  const report = { version: 1, modelHttp: true, template: null, description: 'offline', author: role, bot: role };
  const extra = { endpoint: 'https://private.invalid', message: 'private input', authorization: 'Bearer private' };
  const respond = data => child(`
    if (process.argv.length !== 2 || process.env.EGS_SECRET || process.env.EGS_ADMIN_KEY || process.env.EGS_SDK_BEARER) process.exit(1);
    console.error('private warning');
    console.log(${JSON.stringify(JSON.stringify(data))});
  `);
  respond({ ...report, ...extra, author: { ...role, ...extra }, bot: { ...role, ...extra } });
  const { stdout, stderr } = await run();
  assert.equal(stderr, '');
  assert.deepEqual(JSON.parse(stdout), report);
  const missing = { ...role, status: 'featureMissing', next: 'buildModelHttp' };
  const offline = { ...report, modelHttp: false, author: missing, bot: missing };
  respond(offline);
  assert.deepEqual(JSON.parse((await run()).stdout), offline);
  for (const fields of [
    { version: 2 }, { template: 'quest' }, { description: 'private input' }, { modelHttp: 'true' }, { bot: null },
    { author: { ...role, next: extra.endpoint } }, { bot: { ...role, status: extra.authorization } },
    { bot: { ...role, configured: true, status: 'available', next: 'useConfiguredRole' } },
    { bot: { ...role, configured: true, status: 'unavailable', next: 'checkService' } },
    { author: { ...role, status: 'constructor' } }, { author: { ...role, next: 'checkSettings' } },
    { bot: { ...role, supported: false, status: 'private', next: 'chooseSupportedTemplate' } },
    { author: { ...role, status: 'ready', next: 'probeExplicitly' } }, { modelHttp: false },
    { description: 'online' }, { description: 'blocked' },
    { bot: { ...role, configured: 1 } }, { author: { ...role, supported: 'true' } }
  ]) {
    respond({ ...report, ...fields });
    await assert.rejects(run(), rejected('EGS_CAPABILITIES_INVALID'));
  }
});

test('Quest diagnostics reject extra text and malformed numbers', () => {
  const valid = 'Quest full rounds require a turnLimit multiple of 16 in 2..128. Nearest legal total: 128';
  assert.equal(QuestBudgetError.fromStderr('Error: ' + valid + '\r\n').message, valid);
  for (const text of [
    'prefix ' + valid, valid + '\nprivate', valid + ' extra', valid.replace('2..128', '2xx128'),
    valid.replace('16', '0'), valid.replace('16', '-1'), valid.replace('16', '17'),
    valid.replace(': 128', ': 0'), valid.replace(': 128', ': 01'), valid.replace(': 128', ': 129')
  ]) assert.equal(QuestBudgetError.fromStderr(text), undefined);
});

test('Quest diagnostics only return the suggested total and leave the design unchanged', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'egs-cli-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const copy = join(temp, 'quest');
  const design = {
    title: 'Island', energy: 2, targetScore: 7, palette: 'ocean', strategy: 'greedy', turnLimit: 12,
    scenes: [{ name: 'Pier', moves: [
      { label: 'Sail', energy: -1, points: 2, next: 0 }, { label: 'Rest', energy: 1, points: 1, next: 0 }
    ] }]
  };
  const create = (data, players = 5) => promisify(execFile)(process.execPath,
    [...script, 'new', copy, '--design', JSON.stringify(data), '--players', String(players)]);
  const diagnostic = error => {
    assert.equal(error.stdout, '');
    assert.deepEqual(JSON.parse(error.stderr), {
      error: 'Quest full rounds require a turnLimit multiple of 5 in 2..128. Nearest legal total: 10'
    });
    return true;
  };
  await assert.rejects(create(design), diagnostic);
  await assert.rejects(create({ ...design, turnLimit: 129 }, 12), error => {
    assert.equal(error.stdout, '');
    assert.deepEqual(JSON.parse(error.stderr), {
      error: 'Quest full rounds require a turnLimit multiple of 12 in 2..128. Nearest legal total: 120'
    });
    return true;
  });
  for (const field of ['fullRounds', 'turnLimit']) {
    await assert.rejects(create({ ...design, [field]: null }), error => JSON.parse(error.stderr).error === 'EGS new failed');
  }
  assert.ok(!existsSync(copy));
  const { stdout } = await create({ ...design, fullRounds: false });
  assert.deepEqual(JSON.parse(stdout).turnBudget, { mode: 'fixed', turnLimit: 12, perSeat: [3, 3, 2, 2, 2] });
  const file = join(copy, 'game.json');
  const manifest = JSON.parse(readFileSync(file));
  manifest.config.fullRounds = true;
  const invalid = canonicalTextBytes(JSON.stringify(manifest));
  writeFileSync(file, invalid);
  for (const command of ['check', 'preview']) {
    await assert.rejects(promisify(execFile)(process.execPath,
      [...script, '--project', copy, command], { timeout: 10000 }), diagnostic);
    assert.deepEqual(readFileSync(file), invalid);
  }
});

async function openPreview(t, project, ...flags) {
  const preview = spawn(process.execPath, [...script, '--project', project, 'preview', '--stdio', ...flags], { stdio: ['pipe', 'pipe', 'inherit'] });
  const closed = once(preview, 'close');
  t.after(async () => { if (!preview.killed && preview.exitCode === null) preview.kill(); await closed; });
  const lines = createInterface({ input: preview.stdout });
  const message = await Promise.race([once(lines, 'line'), closed.then(() => { throw new Error('Wing exited too early'); })]);
  assert.ok(!/ticket|#p1=/i.test(message[0]));
  const { url } = JSON.parse(message[0]);
  assert.equal(new URL(url).hash, '');
  const landing = await fetch(url);
  assert.equal(landing.status, 200);
  assert.ok(!/ticket|p1\.|本机录制/.test(await landing.text()));
  return { url, async stop() { preview.stdin.end(); await closed; } };
}

test('the checkout CLI creates, checks, compares, previews and exports a copy without a Wing daemon', { timeout: 30000 }, async t => {
  const temp = mkdtempSync(join(tmpdir(), 'egs-cli-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const copy = join(temp, 'my game');
  const record = join(temp, 'private.egs');
  const command = async (...args) => JSON.parse((await promisify(execFile)(process.execPath, [...script, ...args])).stdout);
  assert.equal((await command('new', copy, '--template', 'dribble')).game, 'dribble');
  const args = ['--project', copy];
  const result = await command(...args, 'check', '--record', record);
  assert.equal(result.passed.length, 4);
  assert.equal((await command(...args, 'compare', record)).hash, result.replay.hash);
  assert.equal((await command(...args, 'build', '--output', join(temp, 'export'))).buildHash, result.buildHash);

  const preview = await openPreview(t, copy);
  await preview.stop();
  await assert.rejects(fetch(preview.url));
});

test('Wing CLI --no-hold leaves eight Quest seats to the stage and stops on stdin close', { timeout: 25000 }, async t => {
  const temp = mkdtempSync(join(tmpdir(), 'egs-cli-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const copy = join(temp, 'party');
  const command = (...args) => promisify(execFile)(process.execPath, [...script, ...args]);
  await command('new', copy, '--template', 'quest', '--players', '8');
  await assert.rejects(command('--project', copy, 'check', '--no-hold'), error => error.code === 1 && !error.stdout);
  const preview = await openPreview(t, copy, '--no-hold');
  const origin = new URL(preview.url).origin;
  // Keep the private redirect fragment out of assertions and diagnostics.
  const stage = await new Promise((resolve, reject) => {
    const req = request(new URL('/open', origin), {
      method: 'POST', headers: { origin, 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-User': '?1' }
    }, response => {
      response.resume();
      if (response.statusCode !== 303) reject(new Error('Local activation failed'));
      else resolve(new URL(response.headers.location).origin);
    });
    req.on('error', reject);
    req.end();
  });
  const boot = await (await fetch(stage + '/games-live/egs/boot.json')).json();
  assert.equal(boot.minPlayers, 8);
  assert.deepEqual(boot.heldSeats, []);
  await preview.stop();
  await assert.rejects(fetch(stage));
});
