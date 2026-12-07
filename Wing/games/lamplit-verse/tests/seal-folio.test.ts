import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { evaluateVerse } from '../src/verse.ts';
import { loadTestTables } from './catalog.ts';

loadTestTables();
test('all thirty illustrated proofs use playable slip IDs and fire their advertised seal',()=>{
  assert.equal(data.seals.length,30);
  for(const seal of data.seals) {
    const sample=seal.sample;
    const bill=evaluateVerse(sample.cardIds,sample.sealIds,sample);
    assert.ok(bill,seal.id);
    assert.ok(bill.steps.find(step=>step.sealId===seal.id)?.triggered,seal.id);
  }
});
test('the printed Ink Eye and Closed Casement proofs compare 948 against 294 by reversing only seal order',()=>{
  for(const id of ['s25','s26']){
    const sample=data.seals.find(s=>s.id===id)!.sample;
    assert.equal(evaluateVerse(sample.cardIds,sample.sealIds,sample)?.total,948);
    assert.equal(evaluateVerse(sample.cardIds,[...sample.sealIds].reverse(),sample)?.total,294);
  }
});
