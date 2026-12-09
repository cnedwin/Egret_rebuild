// SPDX-License-Identifier: Apache-2.0
// Two public consumers of rich-text links and text shadows; no source mutation, private product import or suppression.
// The refusals are the compiler's actual unsuppressed diagnostics.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../..', import.meta.url));
const at = (line, column, code, message) => ({
  file: 'tests/types/paragraph-links-negative.ts',
  line,
  column,
  code,
  message
});
const expected = [
  at(7, 48, 2322, "Type 'number' is not assignable to type 'string'."),
  at(8, 7, 2741, "Property 'color' is missing in type '{ alpha: number; }' but required in type 'TextShadow'."),
  at(
    9,
    29,
    2379,
    "Argument of type 'EventType<{ readonly x: number; readonly y: number; }>' is not assignable to parameter of type " +
      "'EventType<ParagraphActivationPoint>' with 'exactOptionalPropertyTypes: true'. Consider adding 'undefined' to " +
      "the types of the target's properties."
  ),
  at(10, 6, 2540, "Cannot assign to 'href' because it is a read-only property."),
  at(11, 11, 2540, "Cannot assign to 'LINK' because it is a read-only property."),
  at(12, 24, 2345, "Argument of type 'string' is not assignable to parameter of type 'ParagraphLink'.")
];
test('rich-text link and shadow public types compile valid controls and keep their actual unsuppressed refusals', () => {
  const temporaryRoot = fs.realpathSync(os.tmpdir()),
    temporary = fs.mkdtempSync(path.join(temporaryRoot, 'egret-paragraph-links-types-'));
  try {
    for (const kind of ['positive', 'negative']) {
      const config = path.join(temporary, kind + '.json');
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
            // The browser game's options are declared beside the page's own types.
            lib: ['ES2022', 'DOM']
          },
          files: [path.join(root, 'tests/types/paragraph-links-' + kind + '.ts')]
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
        continue;
      }
      assert.equal(result.status, 1);
      const observed = result.stdout
        .trim()
        .split(/\r?\n/)
        .filter(line => !line.startsWith('  '))
        .map(line => {
          const m = line.match(/^(.*?)\((\d+),(\d+)\): error TS(\d+): (.*)$/);
          assert.ok(m, line);
          return {
            file: path.relative(root, path.resolve(root, m[1])).split(path.sep).join('/'),
            line: Number(m[2]),
            column: Number(m[3]),
            code: Number(m[4]),
            message: m[5]
          };
        });
      assert.deepEqual(observed, expected);
    }
  } finally {
    assert.equal(path.dirname(temporary), temporaryRoot);
    assert.ok(path.basename(temporary).startsWith('egret-paragraph-links-types-'));
    fs.rmSync(temporary, { recursive: true });
  }
});
