// SPDX-License-Identifier: Apache-2.0
// Every code that Egret Migrate can report has one row in DIAGNOSTICS.md and one in DIAGNOSTICS.zh-CN.md.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../tools/egret-migrate/', import.meta.url));
const pages = ['DIAGNOSTICS.md', 'DIAGNOSTICS.zh-CN.md'];
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const found = (text, pattern) => Array.from(text.matchAll(pattern), match => match[1]);

/** The codes in the sources of the tool, where a code is always a whole string. */
const codes = new Set(
  fs
    .readdirSync(root, { recursive: true })
    .filter(name => name.endsWith('.mjs') && !name.split(path.sep).includes('node_modules'))
    .flatMap(name =>
      found(
        read(name),
        /['"`]((?:AUTO|GUARD|WEB|MIGRATE|PORT|COMPARE|LEGACY|STUDY|REWRITE|REVIEW|SHADER)_[A-Z0-9_]+)['"`]/g
      )
    )
);
/** The codes in the first column of the tables of a page, from top to bottom. */
const rows = page => found(read(page), /^\|\s*`([A-Z][A-Z0-9_]*)`\s*\|/gm);
/** The codes that a page names anywhere, in a table or in a sentence. */
const named = page =>
  found(read(page), /`((?:AUTO|GUARD|WEB|MIGRATE|PORT|COMPARE|LEGACY|STUDY|REWRITE|REVIEW|SHADER)_[A-Z0-9_]+)`/g);

for (const page of pages) {
  test(`${page} has one row for each code in the sources`, () => {
    const listed = rows(page),
      missing = [...codes].filter(code => !listed.includes(code)).sort(),
      repeated = listed.filter((code, index) => listed.indexOf(code) !== index);
    assert.deepEqual(missing, [], `Add a row to ${page} for ${missing.join(', ')}.`);
    assert.deepEqual(repeated, [], `Keep one row in ${page} for ${repeated.join(', ')}.`);
  });

  test(`${page} names only codes that the sources have`, () => {
    const unknown = [...new Set([...rows(page), ...named(page)])].filter(code => !codes.has(code));
    assert.deepEqual(unknown, [], `No source reports ${unknown.join(', ')}.`);
  });
}

test('both languages list the codes in the same order', () => {
  assert.deepEqual(rows(pages[1]), rows(pages[0]));
});
