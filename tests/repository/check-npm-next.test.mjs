// SPDX-License-Identifier: Apache-2.0
// tools/check-npm-next.mjs: which npm next tags a stable release leaves older than itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, judgeNextTags, releaseTarget, reconcileNext } from '../../tools/check-npm-next.mjs';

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

test('NX02 a stable release distinguishes missing, older, unreadable and current tags', () => {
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
      ['@egret/2d', 'missing'],
      ['@egret/spine', 'behind'],
      ['@egret/3d', 'unknown']
    ]
  );
  assert.throws(() => judgeNextTags('7.3.0-rc.1', {}), TypeError);
});

test('NX03 product prefixes are separate from prerelease suffixes', () => {
  assert.deepEqual(releaseTarget('bones-v7.0.0'), { version: '7.0.0', names: ['@egret/bones'] });
  assert.deepEqual(releaseTarget('v7.2.1'), {
    version: '7.2.1',
    names: ['contracts', 'runtime', 'engine', 'project', 'spine', '2d', '3d'].map(n => '@egret/' + n)
  });
  assert.deepEqual(releaseTarget('v7.2.5', true).names, [
    ...releaseTarget('v7.2.5').names,
    '@egret/guide',
    'create-egret'
  ]);
  assert.deepEqual(releaseTarget('rsdk-v1.0.5', true), releaseTarget('rsdk-v1.0.5'));
  assert.deepEqual(releaseTarget('rsdk-v1.0.5'), {
    version: '1.0.5',
    names: ['@egret/rsdk', '@egret/rsdk-build-tools']
  });
  assert.deepEqual(releaseTarget('egs-v0.4.1'), { version: '0.4.1', names: ['@egret/egs', '@egret/egs-client'] });
  assert.deepEqual(releaseTarget('migrate-v1.1.0-rc.2'), { version: '1.1.0-rc.2', names: ['@egret/migrate'] });
  for (const tag of ['wing-v0.10.0', 'v7.2.1;ls', 'v7.2.1-rc..1', 'v7.2.1-rc.01', 'v7.2.1-rc.'])
    assert.throws(() => releaseTarget(tag));
});

const migrate = 'migrate-v1.0.4';
const noWait = async () => {};

test('NX04 update only missing or stale next, keep a newer preview and make repeated sync a no-op', async () => {
  const tags = [{}, { next: '7.2.0' }, { next: '7.2.1-rc.1' }, { next: '7.3.0-beta.1' }].map(entry => ({
    latest: '7.2.1',
    ...entry
  }));
  const names = releaseTarget('v7.2.1').names;
  const writes = [];
  const options = {
    read: async name => tags[names.indexOf(name)] ?? { latest: '7.2.1', next: '7.2.1' },
    write: async (name, version) => {
      writes.push([name, version]);
      tags[names.indexOf(name)].next = version;
    },
    wait: noWait
  };
  await reconcileNext('v7.2.1', options);
  await reconcileNext('v7.2.1', options);
  assert.deepEqual(
    writes,
    names.slice(0, 3).map(n => [n, '7.2.1'])
  );
  assert.equal(tags[3].next, '7.3.0-beta.1');
});

test('NX05 refuse the whole batch before mutation on partial, malformed or superseded data', async () => {
  let writes = 0;
  for (const bad of [
    undefined,
    {},
    { latest: '1.0.6' },
    { latest: '1.0.4' },
    { latest: '1.0.5', next: 'broken' },
    { latest: '1.0.5', next: null }
  ]) {
    await assert.rejects(
      reconcileNext('rsdk-v1.0.5', {
        read: async name => (name === '@egret/rsdk' ? { latest: '1.0.5' } : bad),
        write: async () => writes++,
        wait: noWait
      })
    );
  }
  assert.equal(writes, 0);
});

test('NX06 guard npm publish itself against late stable and prerelease dispatches', async () => {
  const preflight = (tag, tags) => reconcileNext(tag, { read: async () => tags, preflight: true, wait: noWait });
  await preflight(migrate, { latest: '1.0.3', next: '1.1.0-beta.1' });
  await preflight('rsdk-v1.0.6-rc.2', { latest: '1.0.5', next: '1.0.6-rc.1' });
  await assert.rejects(preflight('rsdk-v1.0.6-rc.2', { latest: '1.0.5', next: '1.0.6-rc.10' }));
  await assert.rejects(preflight('rsdk-v1.0.6-rc.2', { latest: '1.0.6' }));
  await assert.rejects(preflight(migrate, { latest: '1.0.5' }));
  await assert.rejects(preflight('migrate-v1.1.0-rc.1', { latest: '1.1.0-rc.1' }));
});

test('NX07 reread before writing and on ambiguous failure, and require public confirmation', async () => {
  const current = { latest: '1.0.4' };
  let writes = 0;
  const options = { wait: noWait, write: async () => writes++ };
  let reads = 0;
  await reconcileNext(migrate, {
    ...options,
    read: async () => (++reads === 1 ? current : { ...current, next: '1.1.0-rc.1' })
  });
  assert.equal(writes, 0);
  await reconcileNext(migrate, {
    ...options,
    read: async () => (writes ? { ...current, next: '1.0.4' } : current),
    write: async () => {
      writes++;
      throw new Error('lost response');
    }
  });
  assert.equal(writes, 1);
  await assert.rejects(reconcileNext(migrate, { ...options, read: async () => current }));
  assert.ok(writes > 1 && writes <= 4);
});

test('NX08 retry failed reads and writes, never alter latest for a candidate', async () => {
  let reads = 0,
    writes = 0;
  const tags = { latest: '1.0.4' };
  await reconcileNext('migrate-v1.1.0-rc.1', {
    wait: noWait,
    read: async () => (++reads === 1 ? undefined : tags),
    write: async (name, version) => {
      assert.equal(name, '@egret/migrate');
      if (++writes === 1) throw new Error('temporary failure');
      tags.next = version;
    }
  });
  assert.deepEqual(tags, { latest: '1.0.4', next: '1.1.0-rc.1' });
  assert.equal(writes, 2);
});

test('NX09 allow registry propagation without rewriting an acknowledged tag', async () => {
  let writes = 0,
    reads = 0;
  await reconcileNext(migrate, {
    wait: noWait,
    read: async () => (++reads < 6 ? { latest: '1.0.4' } : { latest: '1.0.4', next: '1.0.4' }),
    write: async () => writes++
  });
  assert.equal(writes, 1);
});

test('NX10 a Bones release updates only its own next once and cannot roll either channel back', async () => {
  const tag = 'bones-v7.0.1';
  const tags = { latest: '7.0.1', next: '7.0.0' };
  const writes = [];
  const options = {
    agentTools: true,
    read: async name => {
      assert.equal(name, '@egret/bones');
      return tags;
    },
    write: async (name, version) => {
      writes.push([name, version]);
      tags.next = version;
    },
    wait: noWait
  };
  await reconcileNext(tag, options);
  await reconcileNext(tag, options);
  tags.next = '7.1.0-rc.1';
  await reconcileNext(tag, options);
  await assert.rejects(reconcileNext('bones-v7.0.0', { ...options, preflight: true }), /rollback/);
  assert.deepEqual(writes, [['@egret/bones', '7.0.1']]);
  assert.deepEqual(tags, { latest: '7.0.1', next: '7.1.0-rc.1' });
});
