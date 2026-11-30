// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const source = new URL('../../../examples/play/roll3d.mjs', import.meta.url);
const requirements = ['input.touch', 'ui', 'ui.text', 'audio', 'world3d',
  'world3d.residentGeometry', 'world3d.streamGeometry', 'world3d.advanced'];

test('Roll3D prepares a single shared game entry without changing its original level', async t => {
  const temp = await mkdtemp(path.join(tmpdir(), 'egret-roll3d-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const destination = path.join(temp, 'game');
  await execute(process.execPath, [fileURLToPath(new URL('./prepare.mjs', import.meta.url)), destination]);
  const original = await readFile(source);
  assert.equal(createHash('sha256').update(original).digest('hex'),
    'cdc16b58ce7a17eca4cfad2d55cb664c786598508ff5b4d4da40cd4054d718b5');
  const [manifest, level, shared, main] = await Promise.all([
    readFile(path.join(destination, 'project.json'), 'utf8').then(JSON.parse),
    readFile(path.join(destination, 'level.mjs'), 'utf8'),
    readFile(path.join(destination, 'shared.mjs'), 'utf8'),
    readFile(path.join(destination, 'main.mjs'), 'utf8')
  ]);
  assert.equal(level, original.toString('utf8').replace("import { play3d } from '@egret/engine/webgl2/world3d';",
    'export async function runLevel(play3d) {') + '\n}\n');
  assert.equal(manifest.portableEntry, 'shared.mjs');
  assert.deepEqual(manifest.nativeCapabilities, { required: requirements });
  assert.equal(manifest.orientation, 'landscape');
  assert.match(shared, /import \{ defineSharedGame, openSharedGame \} from '@egret\/native-game';/);
  assert.match(shared, /from '@egret\/native-play3d-session';/);
  assert.match(shared, /requires: \['input.touch', 'ui', 'ui.text', 'audio', 'world3d'\],/,
    'browser gameplay does not require a native packet protocol');
  assert.match(shared, /advancedWorld3D: true/, 'rounded replay button requires the advanced native HUD');
  assert.match(shared, /export async function openGame\(/);
  assert.match(main, /installAndroidPortableProject/);
  assert.match(main, /from '\.\/shared\.mjs';/);
  assert.doesNotMatch(main, /runLevel\(|newRound\(|update\(now\)/, 'entry must not duplicate game lifecycle');
});
