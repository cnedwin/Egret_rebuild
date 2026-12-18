// SPDX-License-Identifier: Apache-2.0
// Shared fixture prerequisites and publication feedback; protected CI owns complete merge admission.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
if (args.length > 1 || args.some(arg => arg !== '--committed'))
  throw new TypeError('Usage: node tools/check-push.mjs [--committed]');
// The checks read the checked-out tree, which --committed requires to be the commit HEAD names; the refs a push sends
// are not read. The last line says which commit that was.
const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' });
const commit = head.status === 0 && /^[0-9a-f]{4,64}\n?$/.test(head.stdout) ? ' ' + head.stdout.trim() : '';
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
const checked = args.length ? 'the checked-out commit' + commit : 'the working tree' + (commit && ' at' + commit);
console.log(
  `Push feedback PASS for ${checked} only; complete merge checks and required browser acceptance remain required.`
);
