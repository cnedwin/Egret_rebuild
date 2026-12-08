import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { evaluateVerse, legalLines } from '../src/verse.ts';
import { loadTestTables } from './catalog.ts';

loadTestTables();

test('each of the 12 published glossary examples settles as its advertised form and exact score', () => {
  for (const pattern of data.patterns) {
    const wordPoints = pattern.exampleIds.reduce((sum,id)=>sum+data.cards.find(c=>c.id===id)!.rank,0);
    const bill = evaluateVerse(pattern.exampleIds, []);
    assert.ok(bill, pattern.id);
    assert.equal(bill.patternId, pattern.id);
    assert.deepEqual([bill.initialBase, bill.multiplier, bill.total], [pattern.base,pattern.multiplier,(pattern.base+wordPoints)*pattern.multiplier], pattern.id);
    assert.equal(bill.steps.length, pattern.exampleIds.length);
  }
  assert.equal(new Set(data.cards.map(card => card.slotId)).size, data.cards.length);
});

test('the whole ordered line receives exactly one form, respecting additions, runs and seasons', () => {
  for (const [ids, expected] of [
    [['spring1','summer2','autumn3'], 'p05'],
    [['winter2','summer1','spring3'], 'p05'],
    [['spring3','summer2','autumn1'], 'p01'],
    [['spring2','summer3','autumn4','winter5','spring6'], 'p12'],
    [['spring2','spring3','spring4','spring5','spring6'], 'p10'],
    [['spring3','spring4','spring5','spring6','spring8'], 'p08'],
    [['spring10','summer11','autumn12','winter1','spring2'], 'p01'],
    [['spring5','summer5','autumn5','winter5'], 'p09'],
    [['spring5','summer5','autumn5','winter2'], 'p09'],
    [['spring5','summer5','autumn5','spring2'], 'p01'],
    [['spring5','summer5','autumn2','summer3'], 'p01'],
    [['spring5','summer5','autumn5','winter5','spring2'], 'p01'],
    [['spring5','summer5','spring2','autumn2','winter7'], 'p01'],
    [['spring1','spring2','spring8'], 'p01']
  ] as const) assert.equal(evaluateVerse(ids, [])?.patternId, expected, ids.join(' '));
});

test('an eight-slip rack provides 218 nonempty ordered subsets of at most five, with 99 containing a pinned first', () => {
  const rack = data.cards.slice(0,8).map(card => card.id);
  const lines = [...legalLines(rack)];
  assert.equal(lines.length, 218);
  assert.equal(new Set(lines.map(line => line.join(','))).size, 218);
  assert.ok(lines.every(line => line.length <= 5 && line.every((id,i) => !i || rack.indexOf(id)>rack.indexOf(line[i-1]))));
  const pinned = [...legalLines(rack, rack[0])];
  assert.equal(pinned.length, 99);
  assert.ok(pinned.every(line => line[0] === rack[0]));
  assert.deepEqual([...legalLines(rack, 'absent')], []);
});
