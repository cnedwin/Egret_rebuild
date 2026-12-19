// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

  const preview = spawn(process.execPath, [...script, ...args, 'preview', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const closed = once(preview, 'close');
  t.after(async () => { if (!preview.killed && preview.exitCode === null) preview.kill(); await closed; });
  const lines = createInterface({ input: preview.stdout });
  const message = await Promise.race([once(lines, 'line'), closed.then(() => { throw new Error('Wing exited too early'); })]);
  const { url } = JSON.parse(message[0]);
  assert.equal((await fetch(url)).status, 200);
  preview.stdin.end();
  await closed;
  await assert.rejects(fetch(url));
});
