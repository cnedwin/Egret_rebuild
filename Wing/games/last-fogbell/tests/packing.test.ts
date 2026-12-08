import test from 'node:test';
import assert from 'node:assert/strict';
import { game, searchFirst } from './fixtures.ts';
import { step } from '../src/rules.ts';
test('秤抽屉每次只取一件，格位与重量按实物计算', () => {
  const s = game();
  const c = searchFirst(s);
  assert.equal(s.bag[0].kind, 'teeth');
  assert.equal(s.carriedGrams, 350);
  const count = c.items.length;
  step(s, { interact: true });
  assert.equal(c.items.length, count - 1);
  assert.equal(s.carriedGrams, 550);
  assert.equal(s.bag[1].col, 1);
});
test('有六个空格但仅余二百克时，齿片仍留原柜', () => {
  const s = game();
  const c = searchFirst(s);
  const sample = s.bag[0];
  s.bag = [0, 1, 2].map((n) => ({
    ...sample,
    id: 'plate' + n,
    kind: 'plate',
    w: 2,
    h: 1,
    col: 0,
    row: n,
    grams: 2600
  }));
  s.carriedGrams = 7800;
  c.items = [{ ...sample, id: 'newtooth', col: -1, row: -1 }];
  const events = step(s, { interact: true });
  assert.equal(s.carriedGrams, 7800);
  assert.equal(c.items.length, 1);
  assert.ok(events.some(e => e.kind === 'weight'));
});
