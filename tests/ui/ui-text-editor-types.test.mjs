// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
test('public native editor consumer compiles and six invalid uses are unsuppressed', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url)),
    tempRoot = fs.realpathSync(os.tmpdir()),
    temp = fs.mkdtempSync(path.join(tempRoot, 'egret-edit-types-'));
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
            sourceMap: false,
            lib: ['ES2022', 'DOM']
          },
          files: [path.join(root, 'tests/types/ui-text-editor-' + kind + '.ts')]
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
        const lines = result.stdout
          .trim()
          .split(/\r?\n/)
          .filter(line => /error TS/.test(line));
        assert.equal(lines.length, 6, result.stdout);
        assert.deepEqual(
          lines.map(line => {
            const match = line.match(/ui-text-editor-negative.ts\((\d+),(\d+)\): error TS(\d+):/);
            assert.ok(match, line);
            return [Number(match[1]), Number(match[3])];
          }),
          [
            [5, 2345],
            [6, 2322],
            [7, 2540],
            [8, 2741],
            [9, 2322],
            [10, 2741]
          ]
        );
      }
    }
  } finally {
    assert.equal(path.dirname(temp), tempRoot);
    assert.ok(path.basename(temp).startsWith('egret-edit-types-'));
    fs.rmSync(temp, { recursive: true });
  }
});
