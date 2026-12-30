// SPDX-License-Identifier: Apache-2.0
// Offline maintainer command. Unpack Unihan_Readings.txt from the pinned archive and keep the license with it.
// node tools/lip-sync/build-mandarin.mjs path/to/Unihan_Readings.txt path/to/Unicode-LICENSE.txt
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function source(path, sha256) {
  const bytes = readFileSync(path);
  if (createHash('sha256').update(bytes).digest('hex') !== sha256)
    throw new Error('Unexpected input digest for ' + path);
  return bytes.toString('utf8');
}

const readings = source(process.argv[2], '575e69c9ad85a4737a889a4f94cbd987042a90a1a6cc16dd3f4ed995c715b17c');
const license = source(process.argv[3], 'e7a93b009565cfce55919a381437ac4db883e9da2126fa28b91d12732bc53d96');
const syllables = new Map();
for (const row of readings.split('\n')) {
  if (!row.startsWith('U+')) continue;
  const [code, key, value] = row.split('\t');
  if (key !== 'kMandarin') continue;
  // Use the first listed reading. Tone has no separate mouth shape, but the diaeresis in ü matters.
  const syllable = value
    .split(' ')[0]
    .normalize('NFD')
    .replace(/[\u0300\u0301\u0304\u030c]/g, '')
    .normalize('NFC');
  const han = String.fromCodePoint(Number.parseInt(code.slice(2), 16));
  syllables.set(syllable, (syllables.get(syllable) ?? '') + han);
}
const lines = [
  '# SPDX-License-Identifier: Unicode-3.0',
  '# Derived from Unicode Character Database 17.0.0, © 2025 Unicode®, Inc.',
  '# https://www.unicode.org/Public/17.0.0/ucd/Unihan.zip',
  '# SHA-256 f7a48b2b545acfaa77b2d607ae28747404ce02baefee16396c5d2d7a8ef34b5e',
  '# kMandarin, first reading without tone. Rebuild with tools/lip-sync/build-mandarin.mjs.',
  '# https://www.unicode.org/license.txt',
  ...license
    .trimEnd()
    .split(/\r?\n/)
    .map(line => (line ? '# ' + line : '#')),
  '',
  ...[...syllables.keys()].sort().map(key => key + ' ' + syllables.get(key))
];
const writer = fileURLToPath(new URL('../write-repository-text.mjs', import.meta.url));
execFileSync(process.execPath, [writer, '--path', 'tools/lip-sync/mandarin.txt'], { input: lines.join('\n') });
