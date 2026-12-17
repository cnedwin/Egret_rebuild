// SPDX-License-Identifier: Apache-2.0
// The optional `guard` and `merge` of the save store: one backup generation under `<key>.bak`, a read of the key
// before each write, and no write over a save this store has not seen or one of a newer version.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemorySaveStorage, createSaveStore } from '@egret/engine/kit';

const KEY = 'g.save';
const text = (version, data) => JSON.stringify({ version, savedAt: 'x', data });
const isData = data => typeof data === 'object' && data !== null && typeof data.coins === 'number';

function open(storage, extra = {}) {
  const problems = [];
  const store = createSaveStore({
    key: KEY,
    version: 2,
    defaults: () => ({ coins: 0 }),
    migrations: { 1: data => data },
    validate: isData,
    storage,
    guard: true,
    onProblem: problem => problems.push(problem),
    ...extra
  });
  return { store, problems };
}

function counting(storage) {
  const calls = { get: 0, set: 0 };
  return {
    calls,
    getItem: key => (calls.get++, storage.getItem(key)),
    setItem: (key, value) => (calls.set++, storage.setItem(key, value)),
    removeItem: key => storage.removeItem(key)
  };
}

test('GD01 the loaded text is backed up once, before the first write of the session', () => {
  const storage = createMemorySaveStorage({ [KEY]: text(2, { coins: 5 }) });
  const { store } = open(storage);
  assert.equal(storage.getItem(KEY + '.bak'), null, 'nothing is written by loading');
  assert.equal(store.save({ coins: 6 }), true);
  assert.equal(storage.getItem(KEY + '.bak'), text(2, { coins: 5 }));
  assert.equal(store.save({ coins: 7 }), true);
  assert.equal(
    storage.getItem(KEY + '.bak'),
    text(2, { coins: 5 }),
    'the backup is the text loaded, not the last save'
  );
});

test('GD02 a damaged key loads the backup, keeps the aside copy and leaves the backup alone', () => {
  const storage = createMemorySaveStorage({ [KEY]: '{not json', [KEY + '.bak']: text(2, { coins: 9 }) });
  const { store, problems } = open(storage);
  assert.deepEqual(
    problems.map(problem => problem.kind),
    ['unreadable']
  );
  assert.equal(store.data.coins, 9);
  assert.equal(store.loadedVersion, 2);
  assert.equal(storage.getItem(KEY + '.unread'), '{not json');
  assert.equal(storage.getItem(KEY + '.bak'), text(2, { coins: 9 }));
});

test('GD03 two stores on one storage: the second writer is refused, then merged with merge', () => {
  const storage = createMemorySaveStorage({ [KEY]: text(2, { coins: 1 }) });
  const first = open(storage);
  const second = open(storage);
  assert.equal(first.store.save({ coins: 10 }), true);
  assert.equal(second.store.save({ coins: 20 }), false);
  assert.equal(second.problems.at(-1).kind, 'write-failed');
  assert.equal(second.problems.at(-1).cause.code, 'SAVE_STORE_CONFLICT');
  assert.equal(second.store.data.coins, 1, 'data was as it was');
  assert.equal(JSON.parse(storage.getItem(KEY)).data.coins, 10, 'the other page save stands');

  const merging = open(storage, { merge: (theirs, mine) => ({ coins: theirs.coins + mine.coins }) });
  assert.equal(first.store.save({ coins: 11 }), true);
  assert.equal(merging.store.save({ coins: 5 }), true);
  assert.equal(merging.store.data.coins, 16);
  assert.equal(JSON.parse(storage.getItem(KEY)).data.coins, 16);
  // It has now seen what is stored, and writes again without conflict.
  assert.equal(merging.store.save({ coins: 17 }), true);
});

test('GD04 a save of a newer version is never written over; the backup is not used for it', () => {
  const newerText = text(3, { coins: 3 });
  const storage = createMemorySaveStorage({ [KEY]: newerText, [KEY + '.bak']: text(2, { coins: 1 }) });
  const { store, problems } = open(storage);
  assert.deepEqual(
    problems.map(problem => problem.kind),
    ['too-new']
  );
  assert.equal(store.data.coins, 0, 'the defaults, not the older backup');
  assert.equal(store.save({ coins: 4 }), false);
  assert.equal(storage.getItem(KEY), newerText);

  // A newer build saving while this one runs is seen at the next write too.
  const live = createMemorySaveStorage({ [KEY]: text(2, { coins: 1 }) });
  const running = open(live);
  live.setItem(KEY, newerText);
  assert.equal(running.store.save({ coins: 2 }), false);
  assert.equal(running.problems.at(-1).kind, 'too-new');
  assert.equal(live.getItem(KEY), newerText);
});

test('GD05 recovery: the next launch after a bad write reads the backup', () => {
  const storage = createMemorySaveStorage({ [KEY]: text(2, { coins: 8 }) });
  const { store } = open(storage);
  assert.equal(store.save({ coins: 9 }), true);
  storage.setItem(KEY, '{cut off');
  const again = open(storage);
  assert.equal(again.store.data.coins, 8);
  assert.equal(again.problems.at(0).kind, 'unreadable');
});

test('GD06 data that JSON stores as something else is refused, remove clears both keys, calls are bounded', () => {
  const raw = createMemorySaveStorage({ [KEY]: text(2, { coins: 1 }) });
  const storage = counting(raw);
  const lax = open(storage, { validate: data => typeof data === 'object' });
  const before = storage.calls.set;
  assert.equal(lax.store.save({ coins: 1, when: new Date(0) }), false, 'a Date is refused with guard');
  assert.equal(lax.problems.at(-1).kind, 'invalid');
  assert.equal(storage.calls.set, before, 'nothing was written');
  const getBefore = storage.calls.get;
  assert.equal(lax.store.save({ coins: 2 }), true);
  assert.equal(lax.store.save({ coins: 3 }), true);
  assert.equal(storage.calls.get - getBefore, 2, 'one read per save');
  assert.equal(storage.calls.set - before, 3, 'one backup in the session, one write per save');
  lax.store.remove();
  assert.equal(raw.getItem(KEY), null);
  assert.equal(raw.getItem(KEY + '.bak'), null);
  assert.equal(lax.store.save({ coins: 4 }), true, 'a key removed is written again');
  assert.equal(raw.getItem(KEY + '.bak'), null, 'the removed backup does not come back');
});

test('GD07 without guard nothing is read or written beyond the save', () => {
  const raw = createMemorySaveStorage({ [KEY]: text(2, { coins: 1 }) });
  const storage = counting(raw);
  const { store } = open(storage, { guard: false });
  const gets = storage.calls.get;
  assert.equal(store.save({ coins: 2 }), true);
  assert.equal(storage.calls.get, gets);
  assert.equal(raw.getItem(KEY + '.bak'), null);
  assert.throws(() => open(raw, { guard: 'yes' }), { code: 'SAVE_STORE_OPTIONS_INVALID' });
  assert.throws(() => open(raw, { merge: 5 }), { code: 'SAVE_STORE_OPTIONS_INVALID' });
});
