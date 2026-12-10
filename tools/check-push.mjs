// SPDX-License-Identifier: Apache-2.0
// Shared fixture prerequisites and publication feedback; protected CI owns complete merge admission.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
if (args.length > 1 || args.some(arg => arg !== '--committed'))
  throw new TypeError('Usage: node tools/check-push.mjs [--committed]');
for (const command of [
  ['tools/doctor.mjs'],
  ['tools/check-repository-hygiene.mjs', ...args],
  ['tools/check-test-baselines.mjs'],
  // The baselines built the packages; their public names and members are compared with the base commit.
  ['tools/check-api-compatibility.mjs'],
  ['tools/check-publication.mjs', '--contribution'],
  ['tools/validate-knowledge-base.mjs', '--check-only']
]) {
  const result = spawnSync(process.execPath, command, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log('Push feedback PASS; complete merge checks and required browser acceptance remain required.');
