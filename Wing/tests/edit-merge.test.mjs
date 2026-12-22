// SPDX-License-Identifier: Apache-2.0
// What becomes of a game that the creator went on changing while an agent changed a copy of it: what one of them
// changed is as they have it, and what both changed is as the creator has it, who is told so.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeSince, mergeSlots, mergeTables, mergeTuning } from '../server/edit-merge.mjs';

/** What `merge` makes of three sides, and what it tells of what both changed. */
function merged(merge, base, now, edited) {
  const told = [];
  return { made: merge(base, now, edited, label => told.push(label)), told };
}

test('what one side changed is as that side has it, and entries come and go as the one who moved them had it', () => {
  const base = { a: 1, b: { c: 2, d: 3 }, list: [{ id: 'x', at: 1 }, { id: 'y' }, { id: 'gone' }] };
  const now = { a: 1, b: { c: 20, d: 3 }, list: [{ id: 'x', at: 1 }, { id: 'y' }, { id: 'gone' }, { id: 'mine' }] };
  const edited = { a: 5, b: { c: 2, d: 30 }, list: [{ id: 'x', at: 2 }, { id: 'y' }, { id: 'theirs' }] };
  assert.deepEqual(mergeSince(base, now, edited), {
    a: 5,
    b: { c: 20, d: 30 },
    list: [{ id: 'x', at: 2 }, { id: 'y' }, { id: 'theirs' }, { id: 'mine' }]
  });
  // One the creator took out comes back only when the agent changed it, which its code then counts on.
  const without = { ...base, list: [] };
  assert.deepEqual(
    mergeSince(base, without, { ...base, list: [{ id: 'x', at: 9 }, { id: 'y' }, { id: 'gone' }] }).list,
    [{ id: 'x', at: 9 }]
  );
});

test('a slider the creator moved stays where they left it, within the range the agent gave it', () => {
  const slider = (value, more) => ({ key: 'speed', label: '速度', value, min: 1, max: 10, ...more });
  const base = { parameters: [slider(3), { key: 'jump', label: '跳跃', value: 5 }], presets: [] };
  const now = { parameters: [slider(9), { key: 'jump', label: '跳跃', value: 5 }], presets: [] };
  const edited = {
    parameters: [slider(4, { max: 6 }), { key: 'jump', label: '跳跃', value: 7 }, { key: 'tide', value: 1 }],
    presets: []
  };
  const { made, told } = merged(mergeTuning, base, now, edited);
  assert.deepEqual(
    made.parameters.map(entry => [entry.key, entry.value]),
    [
      ['speed', 6],
      ['jump', 7],
      ['tide', 1]
    ]
  );
  assert.deepEqual(told, ['速度']);
  // Nothing is told of a slider the agent left alone.
  assert.deepEqual(merged(mergeTuning, base, now, base).told, []);
});

test('a picture put in a slot, or a model that arrived for it, stays, and the new slots of the agent come with it', () => {
  const base = [
    { id: 'hero', label: '主角', url: '/assets/hero.svg' },
    { id: 'boat', kind: 'model3d' }
  ];
  const now = [
    { id: 'hero', label: '主角', url: '/assets/hero-upload-1.png' },
    { id: 'boat', kind: 'model3d', glbUrl: '/assets/boat.glb', taskId: 't1' }
  ];
  const edited = [
    { id: 'hero', label: '主角', url: '/assets/hero-2.svg', prompt: 'a braver hero' },
    { id: 'boat', kind: 'model3d', prompt: 'a red boat' },
    { id: 'tide', url: '/assets/tide.svg' }
  ];
  const { made, told } = merged(mergeSlots, base, now, edited);
  assert.deepEqual(made, [
    { id: 'hero', label: '主角', url: '/assets/hero-upload-1.png', prompt: 'a braver hero' },
    { id: 'boat', kind: 'model3d', prompt: 'a red boat', glbUrl: '/assets/boat.glb', taskId: 't1' },
    { id: 'tide', url: '/assets/tide.svg' }
  ]);
  assert.deepEqual(told, ['主角']);
});

test('tables join row by row, and one whose rows cannot be told apart is not joined at all', () => {
  const rows = (...prices) => ({
    shells: { label: '贝壳', rows: prices.map((price, at) => ({ id: `s${at}`, price })) }
  });
  const { made, told } = merged(mergeTables, rows(1, 2, 3), rows(10, 2, 3), {
    ...rows(1, 20, 3, 4),
    tides: { rows: [{ id: 't0' }] }
  });
  assert.deepEqual(made, { ...rows(10, 20, 3, 4), tides: { rows: [{ id: 't0' }] } });
  assert.deepEqual(told, []);
  const both = merged(mergeTables, rows(1), rows(2), rows(3));
  assert.deepEqual(both.made, rows(2));
  assert.deepEqual(both.told, ['贝壳']);
  const unnamed = price => ({ shells: { rows: [{ price }] } });
  assert.equal(merged(mergeTables, unnamed(1), unnamed(2), unnamed(3)).made, null);
  // One side alone may change such a table.
  assert.deepEqual(merged(mergeTables, unnamed(1), unnamed(1), unnamed(3)).made, unnamed(3));
});

test('removing a row, a column, a slider or a slot cannot discard a concurrent edit', () => {
  const rows = (...list) => ({ shells: { label: '贝壳', rows: list } });
  const row = { id: 'x', price: 1 };
  const myPrice = { ...row, price: 10 };
  for (const edited of [rows(), rows({ id: 'x' }), {}]) {
    const { made, told } = merged(mergeTables, rows(row), rows(myPrice), edited);
    assert.deepEqual(made, rows(myPrice));
    assert.deepEqual(told, ['贝壳']);
  }
  const tuning = value => ({ parameters: [{ key: 'speed', label: '速度', value }] });
  assert.deepEqual(merged(mergeTuning, tuning(1), tuning(4), { parameters: [] }), {
    made: tuning(4),
    told: ['速度']
  });
  const slots = url => [{ id: 'hero', label: '主角', url }];
  assert.deepEqual(merged(mergeSlots, slots('hero.svg'), slots('upload.png'), []), {
    made: slots('upload.png'),
    told: ['主角']
  });
});

test('reordering existing rows survives a simultaneous price edit', () => {
  const row = (id, price = 1) => ({ id, price });
  const rows = (...ids) => ({ shells: { rows: ids.map(id => row(id)) } });
  const edited = rows('a', 'b', 'c');
  edited.shells.rows[1].price = 2;
  assert.deepEqual(mergeTables(rows('a', 'b'), rows('b', 'a'), edited).shells.rows, [row('b', 2), row('a'), row('c')]);
});
