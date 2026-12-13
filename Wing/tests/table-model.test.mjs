// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fields,
  canEdit,
  columnSummary,
  appendRow,
  rowsOf,
  materialize,
  adjust,
  cellKey,
  mergeDiscovered,
  proposals
} from '../src/table-model.ts';
const initial = {
  foes: {
    label: '妖怪',
    rows: [
      { id: 'bat', hp: 5, skills: [{ cooldownMs: 200 }], rare: true },
      { id: 'rat', damage: 2, hp: 12 }
    ]
  },
  drops: [{ id: 'drops_2', rate: 0.15 }]
};

test('nested edits are typed, atomic and reversible without rewriting adjacent cells or metadata', () => {
  const [bat] = rowsOf(initial.foes);
  const list = fields(bat);
  const hp = list.find(f => f.label.includes('生命'));
  const timer = list.find(f => f.label.includes('毫秒'));
  const pending = {
    [cellKey('foes', 0, timer.path)]: '100',
    [cellKey('foes', 0, ['rare'])]: 'false',
    [cellKey('foes', 0, hp.path)]: '8',
    [cellKey('drops', 0, ['rate'])]: '0.125'
  };
  const result = materialize(initial, pending);
  assert.equal(result.changes.length, 4);
  assert.equal(result.tables.foes.rows[1], initial.foes.rows[1]);
  assert.notEqual(result.tables.foes.rows[0], initial.foes.rows[0]);
  assert.equal(result.errors.length, 0);
  assert.deepEqual(result.tables.foes.rows[0], { id: 'bat', hp: 8, skills: [{ cooldownMs: 100 }], rare: false });
  assert.equal(result.tables.drops[0].rate, 0.125);
  assert.equal(result.tables.foes.label, '妖怪');
  assert.deepEqual(initial.foes.rows[0], bat);
  assert.equal(initial.foes.rows[0].hp, 5);
  assert.equal(fields(initial.foes.rows[1]).find(f => f.path[0] === 'damage').value, 2);
});
test('invalid intermediate numbers and stale or fabricated cells cannot become valid edits', () => {
  for (const input of ['', '-', '0x10', 'Infinity', '1e999', 'NaN', '9007199254740993']) {
    const result = materialize(initial, { [cellKey('foes', 0, ['hp'])]: input });
    assert.equal(result.errors.length, 1, input);
    assert.equal(result.tables.foes.rows[0].hp, 5);
  }
  for (const path of [['missing'], ['__proto__', 'poison'], ['skills', '0', 'cooldownMs'], ['id']])
    assert.throws(() => materialize(initial, { [cellKey('foes', 0, path)]: '5' }));
  assert.equal({}.poison, undefined);
  assert.equal(materialize(initial, { [cellKey('foes', 0, ['hp'])]: '5.00' }).changes.length, 0);
});
test('additions keep their type, preserve authored keys and do not reuse an existing id', () => {
  const expanded = appendRow(initial, 'drops');
  assert.equal(expanded.drops.length, 2);
  assert.notEqual(expanded.drops[1].id, 'drops_2');
  assert.equal(initial.drops.length, 1);
  let t = mergeDiscovered(initial, 'foes', [{ hp: 999 }]);
  assert.equal(t.foes.rows[0].hp, 5);
  t = mergeDiscovered(t, 'loot', [{ id: 'x', cost: 0 }]);
  t = mergeDiscovered(t, 'spells', [{ id: 'y' }]);
  assert.equal(t.loot.rows[0].cost, 0);
  assert.equal(t.spells.rows[0].id, 'y');
});
test('bounded batch changes and agent suggestions never write a value outside the selected numeric fields', () => {
  const keys = [cellKey('foes', 0, ['hp']), cellKey('foes', 1, ['hp'])];
  assert.equal(adjust(0.15, 10), 0.165);
  assert.equal(adjust(20, -10), 18);
  const rows = proposals(keys, [{ id: 'c1', value: 3 }]);
  assert.deepEqual(rows, { [keys[1]]: '3' });
  for (const cells of [
    [{ id: 'c2', value: 3 }],
    [
      { id: 'c1', value: 1 },
      { id: 'c1', value: 2 }
    ],
    [{ id: 'c1', value: Infinity }],
    [{ id: '__proto__', value: 1 }]
  ])
    assert.throws(() => proposals(keys, cells));
});

test('authored limits, steps, units and descriptions apply to the right column only', () => {
  const source = {
    foes: {
      ...initial.foes,
      columns: {
        hp: { label: '首领生命', unit: '点', description: '第二阶段触发', min: 1, max: 9, step: 2 }
      }
    }
  };
  const hp = fields(source.foes.rows[0], source.foes).find(f => f.path[0] === 'hp');
  assert.equal(hp.label, '首领生命 · 点');
  assert.equal(hp.description, '第二阶段触发');
  const key = cellKey('foes', 0, ['hp']);
  for (const invalid of ['-1', '2', '10', '11']) assert.equal(materialize(source, { [key]: invalid }).errors.length, 1);
  assert.equal(materialize(source, { [key]: '7' }).tables.foes.rows[0].hp, 7);
  assert.equal(adjust(123456789012345, 0), 123456789012345);
  assert.throws(() => appendRow({ empty: [] }, 'empty'));
  const music = { label: '音乐', rows: [{ tempo: 120 }], columns: { tempo: { readOnly: true } } };
  assert.ok(fields(music.rows[0], music)[0].locked);
  assert.throws(() => materialize({ music }, { [cellKey('music', 0, ['tempo'])]: '110' }), /只读/);
  assert.equal(columnSummary([10, 15, 20]), '均值 15，范围 10 至 20');
  assert.notEqual(cellKey('foes', 0, ['a.b']), cellKey('foes', 0, ['a', 'b']));
  assert.notEqual(cellKey('foes', 0, ['a', 0]), cellKey('foes', 0, ['a', '0']));
});

test('conditional columns exclude irrelevant rows and prevent incompatible changes in one draft', () => {
  const table = {
    columns: { power: { onlyWhen: { kind: 'attack' } }, reference: { readOnly: true } },
    rows: [
      { kind: 'attack', power: 4, reference: { bpm: 113 } },
      { kind: 'guard', power: 0 }
    ]
  };
  const source = { cards: table };
  const attackTowers = { onlyWhen: { tower: ['arrow', 'cannon'] } };
  assert.equal(canEdit({ tower: 'arrow' }, attackTowers), true);
  assert.equal(canEdit({ tower: 'support' }, attackTowers), false);
  const edits = {
    [cellKey('cards', 0, ['power'])]: '5',
    [cellKey('cards', 0, ['kind'])]: 'guard'
  };
  const attack = fields(table.rows[0], table),
    guard = fields(table.rows[1], table);
  assert.equal(attack.find(f => f.path[0] === 'power').locked, false);
  assert.equal(guard.find(f => f.path[0] === 'power').locked, true);
  assert.equal(attack.find(f => f.path[0] === 'reference').locked, true);
  for (const [index, p] of [
    [0, ['reference', 'bpm']],
    [1, ['power']]
  ])
    assert.throws(() => materialize(source, { [cellKey('cards', index, p)]: '7' }), /只读/);
  const result = materialize(source, edits);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].label, /不适用/);
  assert.equal(source.cards.rows[0].power, 4);
});
