// SPDX-License-Identifier: Apache-2.0
// The engine release workflow publishes only a tag on main, and marks only the highest stable version as latest.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
function job(name) {
  const start = workflow.indexOf('\n  ' + name + ':\n');
  assert.notEqual(start, -1, name);
  const next = workflow.slice(start + 3).search(/\n  [a-z-]+:\n/);
  return workflow.slice(start, next < 0 ? undefined : start + 3 + next);
}

test('ER01 a pushed tag is packed only from a commit that is an ancestor of main', () => {
  const pack = job('pack');
  assert.match(pack, /- uses: actions\/checkout@[0-9a-f]{40}\n        with:\n          fetch-depth: 0\n/);
  const source = pack.indexOf('          commit=$(git rev-parse HEAD)\n');
  assert.notEqual(source, -1);
  const guard =
    '          if [[ "$GITHUB_EVENT_NAME" == push ]]; then\n' +
    '            # Publish only a commit that has passed through main.\n' +
    '            git merge-base --is-ancestor "$commit" origin/main\n' +
    '          fi\n';
  assert.equal(pack.split(guard).length, 2, 'One ancestor test, on push only');
  assert.ok(pack.indexOf(guard) > source, 'The test reads the commit that was packed');
  assert.ok(pack.indexOf(guard) < pack.indexOf('node tools/record-release-assets.mjs'), 'Before the record is written');
  assert.ok(job('publish').includes('\n    needs: pack\n'));
});

test('ER02 publication runs only for a pushed tag in the repository', () => {
  assert.ok(
    job('publish').includes("\n    if: github.event_name == 'push' && github.repository == 'cnedwin/Egret_rebuild'\n")
  );
});

test('ER03 only the highest stable engine version becomes the latest release', () => {
  const publish = job('publish');
  const decision =
    '          if [[ "$TAG" == *-* ]]; then\n' +
    '            kind=(--prerelease --latest=false)\n' +
    '          else\n' +
    '            # A late or older stable tag must not take the latest release from a higher engine version.\n' +
    '            published=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100"' +
    " --jq '.[] | select(.draft == false and .prerelease == false) | .tag_name')\n" +
    '            newest=$(printf \'%s\\n\' "$published" "$TAG"' +
    " | sed -n 's/^v\\([0-9][0-9]*\\.[0-9][0-9]*\\.[0-9][0-9]*\\)$/\\1/p' | sort -V | tail -n 1)\n" +
    '            kind=(--latest=false)\n' +
    '            if [[ "$newest" == "${TAG#v}" ]]; then kind=(--latest); fi\n' +
    '          fi\n';
  assert.equal(publish.split(decision).length, 2);
  // `--latest` is chosen in that one place, and the release is created with the decision.
  assert.equal(publish.split('kind=(--latest)').length, 2);
  assert.ok(publish.indexOf(decision) < publish.indexOf('gh release create "$TAG"'));
  assert.ok(publish.includes('--verify-tag "${kind[@]}"'));
});

test('ER04 tags pushed together are published one at a time', () => {
  const publish = job('publish');
  // One group for every tag, not one for each ref or run: two stable tags pushed together would otherwise both read
  // the releases before either was published, and both choose --latest. The next tag does not cancel the one being
  // published, and with queue: max a third tag does not cancel the second, which waits its turn.
  const concurrency =
    '\n    concurrency:\n' +
    '      group: egret-engine-release-publish\n' +
    '      cancel-in-progress: false\n' +
    '      queue: max\n';
  assert.equal(publish.split(concurrency).length, 2);
  assert.ok(publish.indexOf(concurrency) < publish.indexOf('\n    steps:\n'));
  assert.equal(workflow.split('concurrency:').length, 2, 'the one group is the publish job');
});

test('ER05 guide checks use the PR base or previous stable engine tag before packing', () => {
  for (const file of [
    'packages/**',
    'guide/**',
    'llms.txt',
    'changes/**',
    'knowledge-base/en/CHANGELOG.md',
    'tools/lib/agent-guidance.mjs'
  ])
    assert.ok(workflow.includes("      - '" + file + "'"), file);
  const pack = job('pack');
  const build = pack.indexOf('run: pnpm build');
  const guard = pack.indexOf('- name: Check updated topics and llms.txt');
  const archive = pack.indexOf('node tools/pack-release.mjs');
  assert.ok(build >= 0 && build < guard && guard < archive);
  const check = pack.slice(guard, archive);
  assert.match(
    check,
    /if \[\[ "\$GITHUB_EVENT_NAME" == push \]\]; then\s+node tools\/check-agent-names\.mjs --release "\$TAG"\s+else/
  );
  assert.ok(check.includes("git rev-parse --verify 'HEAD^2^{commit}'"));
  assert.ok(check.includes("node tools/check-agent-names.mjs --base 'HEAD^1'"));
  assert.doesNotMatch(pack.slice(build, archive), /continue-on-error|^ +if:/m);
  assert.ok(check.includes('tests/repository/agent-names.test.mjs'));
});
