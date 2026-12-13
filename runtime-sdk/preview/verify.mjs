// SPDX-License-Identifier: Apache-2.0
// Verify on first extraction, before installing dependencies or creating any build output.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprintFile, logicalPath } from '../../tools/lib/file-identity.mjs';

const root = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
fingerprintFile(root, 'kit.json');
const manifest = JSON.parse(readFileSync(path.join(root, 'kit.json'), 'utf8'));
if (manifest.schemaVersion !== 1 || !['android', 'ios', 'harmonyos'].includes(manifest.platform)
    || typeof manifest.version !== 'string' || !/^[a-f0-9]{40}$/.test(manifest.sourceCommit)
    || typeof manifest.engineVersion !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(manifest.engineVersion)
    || !Array.isArray(manifest.files) || !manifest.files.length)
  throw Error('Invalid SDK kit manifest');
const expected = new Set();
const content = createHash('sha256');
for (const file of manifest.files) {
  const name = logicalPath(file.path);
  if (name === 'kit.json' || expected.has(name)) throw Error('Duplicate or reserved kit path: ' + name);
  const observed = fingerprintFile(root, name);
  if (observed.bytes !== file.bytes || observed.sha256 !== file.sha256) throw Error('Digest mismatch: ' + name);
  expected.add(name);
  content.update(file.sha256 + '  ' + name + '\n');
}
if (content.digest('hex') !== manifest.contentSha256) throw Error('Invalid preview content digest');
function checkEntries(prefix) {
  for (const item of readdirSync(path.join(root, prefix), { withFileTypes: true })) {
    const name = prefix + item.name;
    if (item.isDirectory()) checkEntries(name + '/');
    else if (!item.isFile() || (name !== 'kit.json' && !expected.has(name))) throw Error('Unexpected kit entry: ' + name);
  }
}
checkEntries('');
console.log(JSON.stringify({ platform: manifest.platform, version: manifest.version, sourceCommit: manifest.sourceCommit,
  contentSha256: manifest.contentSha256, verifiedFiles: expected.size }));
