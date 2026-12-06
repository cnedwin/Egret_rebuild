import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { closeVoyage } from '../src/economy.ts';
import { passageReceipt } from '../src/receipt.ts';
import { restore, snapshot, state } from '../src/state.ts';
import { launch } from './fixtures.ts';

test('boarding, missing the berth and losing the lamp print distinct receipts only after settlement',()=>{
  const pictures=new Set<string>(),scores=new Set<string>(),chimes=new Set<string>();
  for(const reason of ['berth','lostcourse','extinguished'] as const){
    const run=launch(30);
    run.coins=run.groundCoins=15;run.ordinaryCoinsPicked=3;
    assert.equal(passageReceipt(run,null),null);
    closeVoyage(run,reason);
    const archive=snapshot();
    assert.ok(restore(archive));
    const receipt=passageReceipt(state.run!,state.career.lastSettlement)!;
    const bonus=reason==='berth'?30:0;
    assert.deepEqual(receipt.entries,[['portCoins',3],['purses',12],['wages',0],['bonus',bonus]]);
    assert.equal(receipt.total,15+bonus);
    pictures.add(receipt.ending.picture);scores.add(receipt.ending.music);chimes.add(receipt.ending.sound);
    assert.deepEqual(archive,snapshot());
  }
  assert.deepEqual([pictures.size,scores.size,chimes.size],[3,3,3]);
});

test('an older unsplit wallet prints one earnings line and keeps its original payout after spending',()=>{
  const run=launch(31);run.coins=run.legacyCoins=28;
  closeVoyage(run,'berth');
  state.career.coins-=24;
  const receipt=passageReceipt(run,state.career.lastSettlement)!;
  assert.deepEqual(receipt.entries,[['earned',28],['bonus',30]]);
  assert.equal(receipt.total,58);
  assert.equal(state.career.coins,34);
});

test('the receipt counts each scheduled elite, including an added encounter, and excludes the boss',()=>{
  const run=launch();
  closeVoyage(run,'lostcourse');
  const tally=()=>passageReceipt(run,state.career.lastSettlement)!.eliteTotal;
  assert.equal(tally(),4);
  const elite=data.encounters.find(row=>row.rank==='elite')!;
  data.encounters.push({...elite,id:'extra-elite'});
  assert.equal(tally(),5);
});
