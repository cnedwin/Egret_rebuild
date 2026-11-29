// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
test('public multipage and legacy content APIs compile; invalid page use is refused', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url)),
    tempRoot = fs.realpathSync(os.tmpdir()),
    temp = fs.mkdtempSync(path.join(tempRoot, 'egret-atlas-types-'));
  try {
    for (const kind of ['positive', 'negative']) {
      const config = path.join(temp, kind + '.json');
      fs.writeFileSync(
        config,
        JSON.stringify({
          extends: path.join(root, 'tsconfig.base.json'),
          compilerOptions: {
            noEmit: true,
            composite: false,
            declaration: false,
            declarationMap: false,
            sourceMap: false
          },
          files: [path.join(root, 'tests/types/atlas-pages-' + kind + '.ts')]
        })
      );
      const result = spawnSync(
        process.execPath,
        [path.join(root, 'node_modules/typescript/bin/tsc'), '--project', config, '--pretty', 'false'],
        { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 60000 }
      );
      assert.equal(result.error, undefined);
      assert.equal(result.stderr, '');
      if (kind === 'positive') {
        assert.equal(result.status, 0, result.stdout);
        assert.equal(result.stdout, '');
      } else {
        assert.equal(result.status, 1);
        const lines = result.stdout.trim().split(/\r?\n/);
        assert.equal(lines.length, 3);
        assert.deepEqual(
          lines.map(line => {
            const m = line.match(/atlas-pages-negative.ts\((\d+),(\d+)\): error TS(\d+):/);
            assert.ok(m, line);
            return [Number(m[1]), Number(m[3])];
          }),
          [
            [3, 2345],
            [4, 2339],
            [5, 2554]
          ]
        );
      }
    }
  } finally {
    assert.equal(path.dirname(temp), tempRoot);
    assert.ok(path.basename(temp).startsWith('egret-atlas-types-'));
    fs.rmSync(temp, { recursive: true });
  }
});
