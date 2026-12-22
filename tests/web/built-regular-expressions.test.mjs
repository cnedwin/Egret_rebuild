// SPDX-License-Identifier: Apache-2.0
// The built packages hold no regular expression that looks behind. Safari before 16.4 refuses the whole script that
// holds one, when it loads and not when it runs, and no build tool writes one another way.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const packages = path.resolve(import.meta.dirname, '..', '..', 'packages');

test('RX01 no built file looks behind in a regular expression', () => {
  const files = readdirSync(packages).flatMap(name =>
    readdirSync(path.join(packages, name, 'dist'), { recursive: true })
      .filter(file => file.endsWith('.js'))
      .map(file => path.join(name, 'dist', file))
  );
  assert.ok(files.length > 100);
  assert.deepEqual(
    files.filter(file => /\(\?<[=!]/.test(readFileSync(path.join(packages, file), 'utf8'))),
    []
  );
});
