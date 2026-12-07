import test from 'node:test';
import assert from 'node:assert/strict';
import {onePlaceEarlier, recordedImpressions} from '../src/impressions.ts';
import {evaluateVerse} from '../src/verse.ts';
import {loadTestTables} from './catalog.ts';

loadTestTables();
test('the last ledger counts actual gains and replays a neighbouring swap under the same freeze',()=>{
  const context={edict:{operation:'freezeRightSeal' as const,value:1}};
  const bill=evaluateVerse(['spring2','summer3','autumn4'],['s01','s06','s02'],context)!;
  assert.deepEqual(recordedImpressions(bill),[
    {id:'s01',status:'struck',gain:50},
    {id:'s06',status:'inactive',gain:0},
    {id:'s02',status:'frozen',gain:0}
  ]);
  assert.equal(bill.total,100);
  assert.equal(onePlaceEarlier(bill,'s02',context),200);
  assert.equal(onePlaceEarlier(bill,'s01',context),undefined);
  assert.equal(bill.steps.at(-1)?.sealId,'s02');
});
