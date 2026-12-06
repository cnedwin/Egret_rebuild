import test from 'node:test';
import assert from 'node:assert/strict';
import { launch,nextVoyage,tick,idle } from './fixtures.ts';
import { state, snapshot, restore, report } from '../src/state.ts';
import { runStats } from '../src/stats.ts';
import { previewUpgrade, purchaseUpgrade } from '../src/workshop.ts';
import { step } from '../src/rules.ts';
import { makeFoe } from '../src/enemies.ts';

test('glass costs 24 then 48, atomically persists one purchase and only adds 8 HP to future voyages',()=>{
  const active=launch();state.career.coins=71;
  assert.deepEqual([previewUpgrade('glass')!.cost,previewUpgrade('glass')!.rank],[24,0]);
  const before=snapshot();
  assert.equal(purchaseUpgrade('glass',0,()=>false),false);
  assert.equal(purchaseUpgrade('glass',0,()=>{throw Error('storage')}),false);
  assert.deepEqual(snapshot(),before);
  assert.equal(purchaseUpgrade('glass',0,c=>c.coins===47 && !purchaseUpgrade('glass',0)),true);
  assert.equal(purchaseUpgrade('glass',0),false);
  assert.equal(purchaseUpgrade('glass',1),false);
  assert.equal(previewUpgrade('glass')!.cost,48);assert.equal(active.maxHp,100);
  assert.equal(state.career.goldBanked,before.career.goldBanked);assert.equal(report().campRanks,1);
  restore(snapshot());assert.equal(state.run!.maxHp,100);assert.equal(nextVoyage().maxHp,108);
});

test('all eight rank-five stations alter the next run and cap at forty permanent ranks',()=>{
  launch();state.career.campRanks={};state.career.coins=10000;
  for(const id of ['glass','sail','stone','clock','anvil','magnet','scale','oil']){
    for(let i=0;i<5;i++)assert.ok(purchaseUpgrade(id,i));
    assert.equal(purchaseUpgrade(id,5),false);
  }
  const r=nextVoyage(),s=runStats(r);assert.equal(report().campRanks,40);
  assert.deepEqual([r.hp,s.damage,s.cooldown,s.armor,s.pickRadius,s.xp,s.regen],[140,1.2,.9,5,86,1.25,.75]);
  assert.ok(Math.abs(s.walkSpeed-201.25)<1e-8);
  const target=makeFoe(r,'moth',0,0);target.telegraph=0;target.hp=100;r.foes=[target];
  r.gems=[{id:800,x:85,y:0,value:1,pulling:false,speed:0}];
  const events=step(tick,idle);
  assert.equal(events.find(e=>e.type==='hit')!.value,14);
  assert.ok(Math.abs(r.cooldowns.wire-.72)<1e-8);
  assert.equal(events.find(e=>e.type==='hurt')!.value,2);assert.equal(r.hp,138);
  assert.equal(r.gems[0].pulling,true);r.foes=[];
  step(.3,{x:1,y:0});
  assert.ok(Math.abs(r.hp-138.225)<1e-8);assert.ok(Math.abs(r.vx-201.25)<1e-8);
});
