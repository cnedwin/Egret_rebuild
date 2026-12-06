import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { makeFoe } from '../src/enemies.ts';
import { chooseCard,declineRescue,grantRevive,step } from '../src/rules.ts';
import { chooseAutoplayCard,steer } from '../src/autoplay.ts';
import { report,restore,snapshot,state } from '../src/state.ts';
import { idle,launch,tick } from './fixtures.ts';

function fall(){
  const r=launch(13);r.time=127;r.maxHp=109;r.hp=1;r.coins=r.cardCoins=6;r.cooldowns.wire=100;
  r.foes=[makeFoe(r,'moth',r.x,r.y)];r.foes[0].telegraph=0;
  const events=step(tick,idle);
  assert.ok(events.some(e=>e.type==='downed'));assert.ok(!events.some(e=>e.type==='end'));
  assert.equal(r.phase,'rescue');assert.equal(r.outcome,'playing');assert.equal(r.hp,0);
  return r;
}
test('first down freezes the whole voyage and the wallet until the player explicitly settles once',()=>{
  const r=fall();const frozen=snapshot();assert.equal(report().reviveUsed,0);
  assert.deepEqual(step(50,{x:1,y:1}),[]);assert.deepEqual(snapshot(),frozen);
  assert.equal(declineRescue('older-voyage'),false);assert.ok(restore(frozen));
  assert.equal(state.run!.phase,'rescue');assert.ok(declineRescue(r.id));
  assert.equal(state.run!.endReason,'extinguished');assert.equal(state.career.coins,6);
  const settled=snapshot();assert.equal(declineRescue(r.id),false);assert.equal(grantRevive(r.id),false);
  assert.deepEqual(snapshot(),settled);
});
test('a committed reward brings 109 HP back to 55, moves nearby bodies to 90, preserves pending actions and grants three seconds',()=>{
  const r=fall();r.pendingDrafts=0;r.foes=[];
  for(const x of [0,35,90,91]){const f=makeFoe(r,'crab',x,0);f.telegraph=0;r.foes.push(f)}
  const before=snapshot(),hp=r.foes.map(f=>f.hp);
  assert.equal(grantRevive('wrong-id'),false);assert.equal(grantRevive(r.id,()=>false),false);
  assert.equal(grantRevive(r.id,()=>{throw Error('quota')}),false);assert.deepEqual(snapshot(),before);
  let durable;
  assert.ok(grantRevive(r.id,candidate=>{
    assert.equal(r.phase,'rescue');assert.equal(grantRevive(r.id),false);assert.equal(declineRescue(r.id),false);
    durable=structuredClone(candidate);return true;
  }));
  assert.deepEqual(snapshot(),durable);assert.equal(r.phase,'field');assert.equal(r.hp,55);assert.equal(report().reviveUsed,1);
  assert.equal(r.invulnerable,3);assert.equal(r.reviveProtectionLeft,3);
  assert.equal(r.time,before.run!.time);assert.equal(r.rng,before.run!.rng);assert.deepEqual(r.foes.map(f=>f.hp),hp);
  assert.equal(r.kills,before.run!.kills);assert.equal(r.coins,before.run!.coins);assert.equal(r.foes[3].x,91);
  assert.ok(r.foes.slice(0,3).every(f=>Math.abs(Math.hypot(f.x-r.x,f.y-r.y)-90)<1e-6));
  assert.equal(grantRevive(r.id),false);r.foes=[r.foes[0]];r.foes[0].x=r.x;r.foes[0].y=r.y;
  step(2.9,idle);assert.equal(r.hp,55);assert.ok(r.reviveProtectionLeft>0);
  const protection=snapshot();step(.2,idle);const future=snapshot();assert.ok(r.hp<55);
  assert.ok(restore(protection));step(.2,idle);assert.deepEqual(snapshot(),future);
  state.run!.hp=1;state.run!.invulnerable=0;step(tick,idle);
  assert.equal(state.run!.phase,'end');assert.equal(state.run!.endReason,'extinguished');assert.equal(state.career.coins,6);
});
test('pushing at a corner respects live terrain while a late whale cannot grant more time',()=>{
  const r=fall();r.x=-r.halfWidth+10;r.y=-r.halfHeight+10;r.foes=[makeFoe(r,'moth',r.x-1,r.y)];
  assert.ok(grantRevive(r.id));const f=r.foes[0],radius=data.moth.radius;
  assert.ok(f.x>=-r.halfWidth+radius && f.y>=-r.halfHeight+radius);assert.ok(Math.hypot(f.x-r.x,f.y-r.y)>=90-1e-8);
  const late=launch(13);late.time=600-tick;late.foes=[];step(tick,idle);
  assert.equal(late.endReason,'lostcourse');assert.equal(grantRevive(late.id),false);
});
test('pre-rescue saves keep old paid receipts closed and give live voyages their first rescue',()=>{
  const r=launch(17),old=snapshot();delete (old.run as any).reviveUsed;delete (old.run as any).reviveProtectionLeft;
  assert.ok(restore(old));assert.equal(state.run!.reviveUsed,false);
  state.run!.hp=0;step(tick,idle);assert.ok(declineRescue(r.id));const paid=snapshot();
  delete (paid.run as any).reviveUsed;delete (paid.run as any).reviveProtectionLeft;
  assert.ok(restore(paid));assert.equal(state.run!.phase,'end');assert.equal(grantRevive(r.id),false);
});

test('a reward that returns after the player starts a different voyage cannot overwrite it or its saved clock',()=>{
  const old=fall();
  assert.equal(grantRevive(old.id,()=>{launch(222);return true}),false);
  assert.equal(state.run!.seed,222);assert.equal(state.run!.reviveUsed,false);assert.equal(state.savedRunSecond,0);
  assert.equal(grantRevive(old.id),false);
});

test('seed 5 naturally falls at 146s with 42 coins, its saved rescue branches into a paid loss or continued play',t=>{
  const r=launch(5);let observe=0,move=idle;
  function sail(){
    const run=state.run!;
    for(let i=0;i<23000 && run.phase!=='rescue' && run.phase!=='end';i++){
      if(run.phase==='draft'){assert.ok(chooseCard(chooseAutoplayCard(run)));continue}
      if(run.time>=observe){move=steer(run);observe=run.time+.18-1e-9}
      step(tick,move);
    }
  }
  sail();assert.equal(r.phase,'rescue');assert.equal(Math.floor(r.time),146);assert.equal(r.coins,42);
  const atDown=snapshot();assert.ok(declineRescue(r.id));assert.equal(state.career.goldBanked,42);
  assert.ok(restore(atDown));assert.ok(grantRevive(r.id,()=>true));sail();
  assert.equal(state.run!.endReason,'lostcourse');assert.equal(state.run!.time,600);
  assert.equal(state.career.goldBanked,state.run!.coins);assert.equal(state.career.runs,1);
  t.diagnostic('rescue '+JSON.stringify({seed:r.seed,firstDown:r.time,declined:42,
    restoredHp:Math.ceil(r.maxHp*.5),continuedTo:state.run!.time,banked:state.career.goldBanked}));
});
