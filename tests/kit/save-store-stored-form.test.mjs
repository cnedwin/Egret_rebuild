// SPDX-License-Identifier: Apache-2.0
// A text the save store writes is a text the same store reads back without a problem: every write path checks the
// stored form first, and what would not load is refused with `invalid`, not written.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemorySaveStorage, createSaveStore, shapeOf } from '@egret/engine/kit';

const KEY = 'game.save';
const fresh = () => ({ coins: 0, best: 0, tags: ['a'], table: { n: 1 } });
const loose = shapeOf(fresh).validate;

function open(extra = {}, initial = {}) {
  const storage = createMemorySaveStorage(initial);
  const problems = [];
  const options = {
    key: KEY,
    version: 1,
    defaults: fresh,
    validate: loose,
    storage,
    onProblem: problem => problems.push(problem),
    ...extra
  };
  return { storage, problems, options, store: createSaveStore(options) };
}

// What a second store over the same storage makes of it.
function reopen(options) {
  const seen = [];
  const store = createSaveStore({
    ...options,
    onProblem: problem => seen.push(problem.kind)
  });
  return { store, seen };
}

test('SSF01 every write path refuses data that is not stored as itself and keeps the last good text', () => {
  const lossy = [
    ['NaN', () => Number.NaN, 'NaN is stored as null'],
    ['Infinity', () => Number.POSITIVE_INFINITY, 'Infinity is stored as null'],
    ['a Set', () => new Set([1]), 'Set is stored as plain data'],
    ['a Map', () => new Map(), 'Map is stored as plain data'],
    ['a Date', () => new Date(0), 'Date is stored as plain data'],
    ['an undefined in a list', () => [undefined], 'undefined is stored as null'],
    ['a typed array', () => new Uint8Array(2), 'Uint8Array is stored as plain data']
  ];
  for (const [name, make, words] of lossy) {
    const paths = {
      'save() after an edit in place': s => {
        s.data.coins = make();
        return s.save();
      },
      'save(next)': s => s.save({ ...fresh(), coins: make() }),
      update: s =>
        s.update(data => {
          data.coins = make();
        })
    };
    for (const [path, run] of Object.entries(paths)) {
      const { store, storage, problems, options } = open();
      assert.equal(store.save(), true);
      const before = storage.getItem(KEY);
      const object = store.data;
      const result = run(store);
      assert.equal(result, false, name + ' through ' + path);
      assert.equal(storage.getItem(KEY), before, name + ' through ' + path + ': nothing was stored');
      const problem = problems.at(-1);
      assert.equal(problem.kind, 'invalid');
      if (path.startsWith('save()'))
        assert.ok(problem.cause.message.includes(words), name + ': ' + problem.cause.message);
      if (path === 'update' || path === 'save(next)') {
        assert.equal(store.data, object, name + ' through ' + path + ': data is the same object');
      }
      const again = reopen(options);
      assert.deepEqual(again.seen, [], name + ' through ' + path + ': the next launch reads the stored text');
      assert.equal(again.store.loadedVersion, 1);
    }
  }
});

test('SSF02 the cause names the first field that is lost', () => {
  const { store, problems } = open();
  store.data.table.n = Number.NaN;
  assert.equal(store.save(), false);
  assert.match(problems.at(-1).cause.message, /table\.n: NaN is stored as null/);
  const second = open({
    validate: data => Array.isArray(data.tags) && data.tags.every(tag => typeof tag === 'string'),
    defaults: () => ({ tags: [] })
  });
  second.store.data.tags[0] = new Set();
  assert.equal(second.store.save(), false);
  assert.match(second.problems.at(-1).cause.message, /tags\[0\]: Set is stored as plain data/);
});

test('SSF03 a refused update leaves data as the same object and a refused save() leaves the last good text', () => {
  // A check that looks at the value in memory accepts NaN; JSON stores null, which the next launch refuses.
  const { store, storage } = open({
    validate: data => typeof data === 'object' && typeof data.best === 'number'
  });
  const object = store.data;
  assert.equal(
    store.update(data => {
      data.best = Number.NaN;
    }),
    false
  );
  assert.equal(store.data, object);
  assert.equal(storage.getItem(KEY), null);
});

test('SSF04 reset and import and the migration write-back are checked', () => {
  const a = open(
    {
      defaults: () => ({ best: Number.NaN }),
      validate: data => Number.isFinite(data.best)
    },
    {}
  );
  assert.equal(a.store.reset(), false);
  assert.equal(a.storage.getItem(KEY), null, 'reset wrote nothing');
  assert.equal(a.problems.at(-1).kind, 'invalid');

  // A migration that returns a Set works for this launch and is not written; the old text stays.
  const old = JSON.stringify({
    version: 1,
    savedAt: 'x',
    data: { best: 1, unlocked: [1] }
  });
  const migrating = {
    key: KEY,
    version: 2,
    defaults: () => ({ best: 0, unlocked: [] }),
    migrations: {
      1: data => ({ ...data, unlocked: new Set(data.unlocked) })
    },
    validate: data =>
      typeof data === 'object' && data !== null && (Array.isArray(data.unlocked) || data.unlocked instanceof Set),
    storage: createMemorySaveStorage({ [KEY]: old }),
    onProblem: () => {}
  };
  const problems = [];
  const store = createSaveStore({
    ...migrating,
    onProblem: problem => problems.push(problem.kind)
  });
  assert.equal(store.loadedVersion, 1);
  assert.deepEqual(problems, ['invalid']);
  assert.equal(migrating.storage.getItem(KEY), old, 'the old text was not overwritten');

  // import of text that migrates to unstorable data: refused, data unchanged.
  const b = open({
    version: 2,
    migrations: { 1: data => ({ ...data, best: Number.NaN }) }
  });
  const object = b.store.data;
  assert.equal(b.store.import(JSON.stringify({ version: 1, savedAt: 'x', data: { best: 1 } })), false);
  assert.equal(b.store.data, object);
  assert.equal(b.storage.getItem(KEY), null);
});

test('SSF05 a text the 7.2 store wrote for data that loads is written byte for byte as before', () => {
  const realDate = globalThis.Date;
  const stamp = '2026-01-02T03:04:05.000Z';
  class Frozen extends realDate {
    constructor(...args) {
      super(...(args.length ? args : [stamp]));
    }
  }
  globalThis.Date = Frozen;
  try {
    const samples = [
      fresh(),
      { coins: 5, best: -0, tags: [], table: {} },
      {
        coins: 1e21,
        best: 0.1,
        tags: ['é', '\u{1F600}', '\ud800'],
        table: { a: { b: [1, null, { c: true }] } }
      },
      { best: 3, undefinedField: undefined, fn: () => 1 }
    ];
    for (const sample of samples) {
      const { store, storage } = open();
      assert.equal(store.save(sample), true);
      assert.equal(
        storage.getItem(KEY),
        JSON.stringify({ version: 1, savedAt: stamp, data: sample }),
        'the bytes are what JSON.stringify gives'
      );
    }
  } finally {
    globalThis.Date = realDate;
  }
});

test('SSF06 shapeOf refuses a Set, Map or Date where the defaults have a table', () => {
  const shape = shapeOf(() => ({ unlocked: {}, name: 'x' }));
  for (const bad of [new Set(), new Map(), new Date(0)]) {
    assert.equal(shape.validate({ unlocked: bad, name: 'x' }), false);
    assert.deepEqual(shape.problems({ unlocked: bad, name: 'x' }), ['unlocked: a table of fields']);
  }
  assert.equal(shape.validate({ unlocked: { a: 1 }, name: 'x' }), true);
  const { store, problems } = open({
    validate: shape.validate,
    defaults: () => ({ unlocked: {}, name: 'x' })
  });
  assert.equal(
    store.update(data => {
      data.unlocked = new Set([1]);
    }),
    false
  );
  assert.equal(problems.at(-1).kind, 'invalid');
});

test('SSF07 a JSON failure and a full storage are reported as write-failed as before', () => {
  const { store, problems } = open({ validate: () => true });
  const cycle = {};
  cycle.self = cycle;
  assert.equal(store.save(cycle), false);
  assert.equal(problems.at(-1).kind, 'write-failed');
  const full = open({}, {});
  full.storage.setItem = () => {
    throw new Error('quota');
  };
  assert.equal(full.store.save(), false);
  assert.equal(full.problems.at(-1).kind, 'write-failed');
});
