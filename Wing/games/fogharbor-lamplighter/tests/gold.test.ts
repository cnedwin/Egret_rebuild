import test from 'node:test';
import assert from 'node:assert/strict';
import { launch,nextVoyage,tick,idle } from './fixtures.ts';
import { dropMoney } from '../src/loot.ts';
import { step,chooseCard,declineRescue } from '../src/rules.ts';
import { settleVoyage } from '../src/economy.ts';
import { snapshot,restore,state,report } from '../src/state.ts';
import { data } from '../src/data.ts';
import { purchaseUpgrade } from '../src/workshop.ts';

for(const win of [false,true])test('three physical port coins and an elite purse bank '+(win?45:15)+' only on settlement',()=>{
  const r=launch(11),before=state.career.goldBanked;
  const at={x:57,y:0};for(let i=0;i<3;i++)dropMoney(r,at,'coin');dropMoney(r,at,'elite');
  r.foes=[];step(tick,idle);assert.equal(r.coins,0);assert.ok(r.bags.every(b=>!b.pulling));
  r.x=2;step(tick,idle);assert.equal(r.coins,0);assert.ok(r.bags.every(b=>b.pulling));step(.4,idle);
  assert.equal(r.groundCoins,15);assert.equal(r.ordinaryCoinsPicked,3);assert.equal(report().careerGoldBanked,before);
  if(win){r.bossDefeated=true;r.time=600-tick}else r.hp=0;
  step(tick,idle);if(!win)assert.ok(declineRescue(r.id));
  assert.deepEqual(state.career.lastSettlement,{id:r.id,ground:15,card:0,legacy:0,bonus:win?30:0,total:win?45:15,outcome:win?'won':'lost'});
  const paid=snapshot();settleVoyage(r);assert.deepEqual(snapshot(),paid);
  assert.equal(state.career.goldBanked-before,win?45:15);
});
test('a card pays six separately, receipt replay after another voyage and purchase cannot spend or pay twice',()=>{
  const old=launch(12),before=state.career.goldBanked;
  const card=data.upgrades.find(c=>c.kind==='coins')!;
  old.phase='draft';old.pendingDrafts=1;old.cards=[card.id];assert.ok(chooseCard(0));
  assert.equal(old.cardCoins,6);assert.equal(old.groundCoins,0);
  old.hp=0;step(tick,idle);assert.ok(declineRescue(old.id));assert.equal(state.career.goldBanked-before,6);
  assert.equal(state.career.lastSettlement!.card,6);
  const next=nextVoyage(12);next.time=600-tick;next.bossDefeated=true;step(tick,idle);
  assert.ok(purchaseUpgrade('glass',0));const paid=snapshot();settleVoyage(old);assert.deepEqual(snapshot(),paid);
});
test('v5 saves preserve unsplit money, existing wallet, HP and all future boss damage readings',()=>{
  const original=launch(30),s=snapshot(),r=s.run!;
  assert.equal(report().bossHp,2400);r.coins=18;r.bossHp=0;s.career.coins=44;
  r.gems=Array.from({length:320},(_,i)=>({id:100+i,x:400,y:90,value:2,pulling:false,speed:0}));
  r.bags=[{id:500,x:410,y:100,value:12,kind:'elite',pulling:false,speed:0}];
  for(const key of ['campRanks','goldBanked','settledThrough','lastSettlement','revision'])delete (s.career as any)[key];
  for(const key of ['campRanks','groundCoins','cardCoins','legacyCoins','lootRng','nextLootId','winBonus','xpRemainder'])delete (r as any)[key];
  assert.ok(restore(s));const loaded=state.run!;
  assert.equal(loaded.id,original.id);assert.equal(loaded.legacyCoins,18);assert.equal(loaded.bossHp,2400);
  assert.equal(state.career.goldBanked,44);assert.deepEqual(loaded.campRanks,{});
  assert.equal(loaded.gems.length+loaded.bags.length,320);assert.equal(loaded.gems.reduce((n,g)=>n+g.value,0),640);
  assert.equal(loaded.bags[0].pickup,'purse-elite');
  loaded.hp=0;step(tick,idle);assert.ok(declineRescue(loaded.id));assert.equal(state.career.lastSettlement!.legacy,18);assert.equal(state.career.coins,62);
});
