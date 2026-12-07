import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, tick, idle } from './fixtures.ts';
import { data } from '../src/data.ts';
import { dropExperience, dropMoney, rollCoin } from '../src/loot.ts';
import { step } from '../src/rules.ts';
import { restore,snapshot,state } from '../src/state.ts';

test('ordinary coins use an independent reproducible 10% roll, including after reload',()=>{
  const r=launch(903);const original=r.rng, saved=snapshot();
  const series=Array.from({length:10000},()=>rollCoin(r));const heads=series.filter(Boolean).length;
  assert.ok(heads>900 && heads<1100);assert.equal(r.rng,original);assert.ok(restore(saved));
  assert.deepEqual(Array.from({length:10000},()=>rollCoin(state.run!)),series);
});
test('37 XP yields 30, 6 and 1, with all three coin denominations kept in separate reserved slots under pressure',()=>{
  const r=launch(),at={x:170,y:50};r.foes=[];data.rules.gemCap=6;
  dropExperience(r,at,37);assert.deepEqual(r.gems.map(g=>g.value),[30,6,1]);
  for(let i=0;i<20;i++)dropExperience(r,{x:i*65,y:16},1);
  for(const kind of ['coin','elite','boss'] as const)dropMoney(r,at,kind);
  assert.equal(r.gems.length+r.bags.length,6);
  assert.equal(r.gems.reduce((n,g)=>n+g.value,0),57);
  assert.deepEqual(r.bags.map(b=>b.value),[1,12,40]);
});
test('pooled stars choose their own 64-unit cell ahead of a closer neighbor, and XP fractions survive saving',()=>{
  const r=launch(),at={x:63,y:0};r.foes=[];data.rules.gemCap=2;
  dropExperience(r,{x:0,y:0},1);dropExperience(r,{x:65,y:0},1);dropExperience(r,at,1);
  assert.deepEqual(r.gems.map(g=>g.value),[2,1]);r.gems=[];r.campRanks={scale:1};
  for(let i=0;i<19;i++){dropExperience(r,r,1);step(tick,idle);if(r.phase==='draft'){r.phase='field';r.pendingDrafts=0}}
  assert.equal(r.picked,19);restore(snapshot());const s=state.run!;
  dropExperience(s,s,1);step(tick,idle);assert.equal(s.picked,21);
});
