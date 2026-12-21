// SPDX-License-Identifier: Apache-2.0
// Run after the build. PRs use the API comparison base. Releases need all changes since the last stable tag.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkApiCompatibility, guideInputs } from './check-api-compatibility.mjs';
import { RELEASE_VERSION } from './pack-release.mjs';
import { readChanges } from './changelog.mjs';
import { isolatedGitEnvironment } from './contribution-metadata.mjs';
import { checkUpdates, reportUpdates } from './lib/agent-guidance.mjs';
import { samePhysicalPath } from './lib/file-identity.mjs';

export {
  WAIVERS,
  agentText,
  judgeAgentNames,
  judgeUpdates,
  namedIn,
  namesToTell,
  newSignals,
  readWaivers
} from './lib/agent-guidance.mjs';

const repository = fileURLToPath(new URL('..', import.meta.url));
const validTag = value => value.startsWith('v') && RELEASE_VERSION.test(value.slice(1));
export function previousRelease(tags, release) {
  const target = release.split('-')[0];
  if (!validTag(release)) throw new Error('Expected an engine release tag, got ' + release);
  const compare = (a, b) => {
    const left = a.slice(1).split('.').map(Number);
    const right = b.slice(1).split('.').map(Number);
    return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
  };
  const previous = tags
    .filter(tag => validTag(tag) && !tag.includes('-') && compare(tag, target) < 0)
    .sort(compare)
    .at(-1);
  if (!previous) throw new Error('No previous stable engine tag for ' + release + '. Fetch full history and tags.');
  return previous;
}

function releaseBase(root, release) {
  const result = spawnSync('git', ['tag', '--merged', 'HEAD', '--list', 'v*'], {
    cwd: root,
    encoding: 'utf8',
    env: isolatedGitEnvironment()
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Cannot list reachable tags: ' + result.stderr);
  return 'refs/tags/' + previousRelease(result.stdout.trim().split(/\r?\n/), release);
}

export function checkAgentNames({ root = repository, base, release } = {}) {
  const changes = readChanges(root);
  const compatibility = checkApiCompatibility({ root, base: release ? releaseBase(root, release) : base, changes });
  return checkUpdates(root, compatibility, changes, guideInputs(root, compatibility.base.commit), release);
}

if (process.argv[1] && samePhysicalPath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 2 && ['--base', '--release'].includes(args[0]) && args[1]))
    throw new TypeError('Usage: node tools/check-agent-names.mjs [--base <commit> | --release vX.Y.Z]');
  const result = checkAgentNames(args[0] === '--release' ? { release: args[1] } : { base: args[1] });
  if (!reportUpdates(result)) process.exitCode = 1;
}
