// SPDX-License-Identifier: Apache-2.0
// The guides' TypeScript compiles against the built declarations under strict settings.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('CT01 a strict consumer of the abilities for large scenes compiles, and its one mistake is refused', () => {
  const compiled = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/world3d-open-world.json', '--pretty', 'false'],
    { cwd: fileURLToPath(new URL('../../', import.meta.url)), encoding: 'utf8' }
  );
  assert.equal(compiled.stdout, '');
  assert.equal(compiled.status, 0, compiled.stderr);
});
