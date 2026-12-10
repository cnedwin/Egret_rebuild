// SPDX-License-Identifier: Apache-2.0
// tools/check-npm-next.mjs: which npm next tags a stable release leaves older than itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, judgeNextTags } from '../../tools/check-npm-next.mjs';

test('NX01 versions compare as semver does: a prerelease is below its release', () => {
  const ordered = ['7.0.1-rc.3', '7.0.1', '7.2.0-alpha', '7.2.0-rc.1', '7.2.0-rc.2', '7.2.0-rc.10', '7.2.0', '7.10.0'];
  for (let i = 0; i < ordered.length; i++)
    for (let j = 0; j < ordered.length; j++)
      assert.equal(
        Math.sign(compareVersions(ordered[i], ordered[j])),
        Math.sign(i - j),
        ordered[i] + ' vs ' + ordered[j]
      );
  assert.throws(() => compareVersions('7.2', '7.2.0'), TypeError);
});

test('NX02 a stable release flags a next tag older than itself, and nothing else', () => {
  assert.deepEqual(
    judgeNextTags('7.2.0', {
      '@egret/engine': { latest: '7.2.0', next: '7.0.1-rc.3' },
      '@egret/runtime': { latest: '7.2.0', next: '7.2.0' },
      '@egret/project': { latest: '7.2.0', next: '7.3.0-rc.1' },
      '@egret/2d': { latest: '7.2.0' },
      '@egret/spine': { latest: '7.2.0', next: '7.2.0-rc.4' },
      '@egret/3d': undefined
    }).map(row => [row.name, row.state]),
    [
      ['@egret/engine', 'behind'],
      ['@egret/runtime', 'current'],
      ['@egret/project', 'current'],
      ['@egret/2d', 'current'],
      ['@egret/spine', 'behind'],
      ['@egret/3d', 'unknown']
    ]
  );
  assert.throws(() => judgeNextTags('7.3.0-rc.1', {}), TypeError);
});
