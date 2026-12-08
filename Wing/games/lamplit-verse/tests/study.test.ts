import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { evaluateVerse } from '../src/verse.ts';
import { loadTestTables } from './catalog.ts';

loadTestTables();
const line = ['spring2','summer3','autumn4'];
const order = ['s01','s02'];

test('each of twelve books improves its own opening base and multiplier only; three volumes give +18 and +3', () => {
  assert.equal(data.books.length,12);
  for (const book of data.books) {
    const pattern = data.patterns.find(row => row.id === book.patternId)!;
    const unrelated = data.patterns.find(row => row.id !== pattern.id)!;
    for (let level = 0; level <= 3; level++) {
      const context = {bookLevels:{[pattern.id]:level}};
      const bill = evaluateVerse(pattern.exampleIds,[],context)!;
      assert.deepEqual([bill.patternId,bill.initialBase,bill.initialMultiplier],
        [pattern.id,pattern.base + 6 * level,pattern.multiplier + level]);
      assert.deepEqual(evaluateVerse(unrelated.exampleIds,[],context),evaluateVerse(unrelated.exampleIds,[]));
    }
  }
  assert.equal(evaluateVerse(line,order,{bookLevels:{p04:1}})!.total,310);
});
