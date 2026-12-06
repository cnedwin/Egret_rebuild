import { evolutionCamera, checkRecipes } from '../src/evolutions.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, maxWeaponLevel } from '../src/data.ts';
import { chooseCard, step } from '../src/rules.ts';
import { snapshot,restore,state,report } from '../src/state.ts';
import { launch,idle } from './fixtures.ts';
import { makeFoe } from '../src/enemies.ts';

test('at one HP a keeper in contact survives the entire seal, releases at 0.70s and can be hurt again after 1.45s',()=>{
  const r=launch(1);r.hp=1;r.owned.wire=5;
  r.phase='draft';r.pendingDrafts=1;r.cards=['braid'];chooseCard(0);
  const crab=makeFoe(r,'crab',r.x,r.y);
  crab.hp=100000;crab.telegraph=0;r.foes=[crab];
  const before=step(.69,idle);
  assert.ok(before.some(e=>e.type==='evolutionStart'));
  assert.equal(before.some(e=>e.type==='hurt'||e.type==='evolutionFirst'),false);
  assert.equal(r.hp,1);
  const midway=snapshot();assert.ok(restore(midway));
  const live=state.run!;
  const rest=step(.76,idle);
  assert.equal(rest.filter(e=>e.type==='evolutionFirst').length,1);
  assert.ok(rest.some(e=>e.type==='evolutionEnd'));
  assert.equal(live.hp,1);assert.equal(live.phase,'field');
  const contact=makeFoe(live,'crab',live.x,live.y);contact.telegraph=0;contact.hp=100000;
  live.foes=[contact];live.cooldowns.wire=10;
  assert.ok(step(1/30,idle).some(e=>e.type==='downed'));
});

test('all eight rank-V plans evolve once in the original slot with the named level-one part, in either order',()=>{
  for(const e of (launch(),data.evolutions)) for(const partFirst of [false,true]) {
    const r=launch();r.foes=[];const max=maxWeaponLevel(e.weapon);r.owned={[e.weapon]:partFirst?max-1:max};r.passives=partFirst?{[e.passive]:1}:{};
    r.phase='draft';r.pendingDrafts=1;r.cards=[partFirst?e.weapon:e.passive];
    assert.ok(chooseCard(0));assert.equal(r.evolved[e.weapon],e.id);
    assert.deepEqual(Object.keys(r.owned),[e.weapon]);assert.equal(r.passives[e.passive],1);
    assert.equal(report().evolvedWeapons,1);assert.equal(r.phase,'field');
  }
});

test('a wrong passive does not fuse and several qualifying recipes are presented in equipped order',()=>{
  const r=launch();r.owned={bell:5,wire:5};r.phase='draft';r.pendingDrafts=1;r.cards=['boot'];
  chooseCard(0);assert.equal(Object.keys(r.evolved).length,0);
  r.passives.shell=1;r.cards=['braid'];r.phase='draft';r.pendingDrafts=1;chooseCard(0);
  step(.1,idle);assert.equal(r.evolutionScene?.weapon,'bell');
  step(1.7,idle);assert.equal(r.evolutionScene?.weapon,'wire');
});

test('the full-screen first release really slows the battle clock, lets the keeper move and resumes exactly once',()=>{
  const r=launch();r.owned.wire=5;r.phase='draft';r.pendingDrafts=1;r.cards=['braid'];chooseCard(0);
  const a=step(.32,{x:1,y:0});
  assert.ok(a.some(e=>e.type==='evolutionStart'));assert.ok(r.x>0);
  assert.ok(Math.abs(r.time-.32*.18)<.0001);assert.equal(r.evolutionScene?.firstReleased,false);
  step(.37,idle);const s=snapshot();
  const events=step(.77,idle);assert.equal(events.filter(e=>e.type==='evolutionFirst').length,1);
  assert.equal(r.evolutionScene,null);const result=snapshot();
  assert.ok(restore(s));assert.deepEqual(step(.77,idle),events);assert.deepEqual(snapshot(),result);
  assert.equal(state.run!.evolved.wire,'grid');
});

test('an eligible fourth-milestone save queues its existing recipes without adding slots or replaying the first hit',()=>{
  const r=launch();r.owned={wick:5,wire:5};r.passives={longOil:1,braid:2};
  const old=JSON.parse(JSON.stringify(snapshot()));
  for(const k of ['evolved','evolutionQueue','evolutionScene','charges','discharge','pulseCounter','bestDischargeKills',
    'galaxy','lastGalaxyValue','lastGalaxyCredited'])delete old.run[k];
  assert.ok(restore(old));assert.deepEqual(state.run!.evolutionQueue,['wick','wire']);
  const first=step(.80,idle);assert.equal(first.filter(e=>e.type==='evolutionFirst').length,1);
  assert.ok(restore(snapshot()));const second=step(.4,idle);
  assert.ok(!second.some(e=>e.type==='evolutionFirst'));
  assert.deepEqual(Object.keys(state.run!.owned),['wick','wire']);
});

test('the final configured rank and its paired item trigger one seal, with a stationary calm camera',()=>{
  const r=launch();
  const row=data.evolutions[0],max=maxWeaponLevel(row.weapon);
  r.owned={[row.weapon]:max-1};r.passives={[row.passive]:1};
  checkRecipes(r);assert.deepEqual(r.evolutionQueue,[]);
  r.owned[row.weapon]=max;checkRecipes(r);checkRecipes(r);
  assert.deepEqual(r.evolutionQueue,[row.weapon]);
  assert.equal(evolutionCamera(data.rules.evolutionZoomAt,false).zoom,data.rules.evolutionZoom);
  for(const t of [0,data.rules.evolutionZoomAt,data.rules.evolutionReleaseAt,data.rules.evolutionEnd]){
    assert.deepEqual(evolutionCamera(t,true),{zoom:1,focus:0});
  }
});
