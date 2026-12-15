// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const source = 'src/release-highlights.json';
const count = 5;
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function newest(a, b) {
  const left = a.split('.');
  const right = b.split('.');
  return right[0] - left[0] || right[1] - left[1] || right[2] - left[2];
}

export function checkHighlights(rows, version, published) {
  if (!Array.isArray(rows) || rows.length !== count || rows[0]?.version !== version)
    throw Error(
      'Wing ' +
        version +
        ' needs five releases starting with the package version. Run npm run release:highlight -- path/to/entry.json after the version bump.'
    );
  for (const [index, row] of rows.entries()) {
    if (
      typeof row?.version !== 'string' ||
      !stable.test(row.version) ||
      (index && newest(rows[index - 1].version, row.version) >= 0)
    )
      throw Error('List stable Wing versions once each, newest first.');
    if (!Array.isArray(row.points) || row.points.length < 3 || row.points.length > 5)
      throw Error('Wing ' + row.version + ' needs 3 to 5 highlights.');
    for (const [language, limit] of [
      ['en', 150],
      ['zh', 72]
    ]) {
      const seen = new Set();
      for (const point of row.points) {
        const line = point?.[language];
        if (
          typeof line !== 'string' ||
          !line.trim() ||
          line !== line.trim() ||
          line.length > limit ||
          /[\u0000-\u001f]/.test(line) ||
          seen.has(line)
        )
          throw Error('Expected a distinct, concise ' + language + ' highlight for Wing ' + row.version);
        seen.add(line);
      }
    }
  }
  if (published) {
    const previous = [
      ...new Set(
        published
          .filter(t => t.startsWith('wing-v'))
          .map(t => t.slice(6))
          .filter(v => stable.test(v) && newest(version, v) < 0)
      )
    ].sort(newest);
    if (rows.slice(1).some((row, index) => row.version !== previous[index]))
      throw Error('Wing history does not match the four preceding published stable releases.');
  }
  return rows;
}

export function nextHighlights(rows, current) {
  checkHighlights(rows, rows[0]?.version);
  return checkHighlights([current, ...rows.slice(0, count - 1)], current.version);
}

export function readHighlights(root, published) {
  return checkHighlights(read(path.join(root, source)), read(path.join(root, 'package.json')).version, published);
}

export function highlightsId(rows) {
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

export function verifyBuiltHighlights(root, rows = readHighlights(root)) {
  const file = path.join(root, 'dist/index.html');
  if (
    !fs.existsSync(file) ||
    !fs.readFileSync(file, 'utf8').includes('name="wing-highlights" content="' + highlightsId(rows) + '"')
  )
    throw Error('Missing or stale Wing About page. Run npm run build before packaging.');
}

if (import.meta.main) {
  const root = path.resolve(import.meta.dirname, '..');
  const [command, entry] = process.argv.slice(2);
  if (command === '--add') {
    const version = read(path.join(root, 'package.json')).version;
    if (!entry) throw Error('Provide a JSON file with version and points, each with en and zh.');
    const current = read(entry);
    if (version !== current.version) throw Error('Highlight version must match Wing/package.json');
    const rows = nextHighlights(read(path.join(root, source)), current);
    execFileSync(process.execPath, ['tools/write-repository-text.mjs', '--path', 'Wing/' + source], {
      cwd: path.dirname(root),
      input: JSON.stringify(rows, null, 2)
    });
  } else if (command === '--published') {
    const rows = readHighlights(root, fs.readFileSync(0, 'utf8').trim().split(/\s+/));
    console.log(JSON.stringify(rows[0]));
  } else {
    verifyBuiltHighlights(root);
  }
}
