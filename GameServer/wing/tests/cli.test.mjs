// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { binary } from '../../tests/support.mjs';

const path = fileURLToPath(new URL('../egs-wing.mjs', import.meta.url));
const script = [path, '--egs', binary];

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
