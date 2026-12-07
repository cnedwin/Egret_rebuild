import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/rules.ts';
import { restore, snapshot,state } from '../src/state.ts';
import { data } from '../src/data.ts';
import { idle, launch, tick } from './fixtures.ts';

test('the warning precedes the 540-second whale, whose entry and 2400 hp survive a reload',()=>{
  const r=launch();r.time=537-tick;
  assert.ok(step(tick,idle).some(e=>e.type==='encounterWarning' && e.enemy==='whale'));
  assert.equal(r.bossSpawned,false);
  r.time=540-tick;assert.ok(step(tick,idle).some(e=>e.type==='encounterStart' && e.enemy==='whale'));
  assert.equal(r.bossHp,2400);assert.equal(r.bossSpawned,true);
  restore(snapshot());step(tick,idle);assert.equal(state.run!.foes.filter(f=>f.kind==='whale').length,1);
});
test('the whale cycles sweep, expanding breath and a 250-unit roll with a one-second exposed belly',()=>{
  const r=launch();r.foes=[];r.owned={};r.time=540-tick;r.lastFormationAt=498;
  for(const wave of data.waves) wave.rate=0;
  step(tick,idle);const w=r.foes.find(f=>f.rank==='boss')!;
  w.telegraph=0;w.hp=1000;
  for(const [i,kind] of ['sweep','breath','roll'].entries()) {
    w.nextAttack=0;w.x=0;w.y=0;r.x=160;r.y=0;
    step(tick,idle);
    const h=w.hazard!;assert.equal(h.kind,kind);assert.equal(h.windupDuration,[1,1.1,1.2][i]);
    if(kind==='sweep') assert.equal(h.width,48);
    if(kind==='breath') assert.deepEqual([h.startRadius,h.endRadius,h.band],[50,185,18]);
    step(h.windupDuration+h.activeDuration+.05,idle);
  }
  assert.equal(w.action,'exposed');
  assert.ok(Math.abs(w.x-250)<.01);
  r.owned.wire=1;r.cooldowns.wire=0;r.x=w.x-100;r.y=w.y;
  assert.equal(step(tick,idle).find(e=>e.type==='hit' && e.enemy==='whale')?.value,18);
  assert.equal(r.bossHp,982);
  assert.ok(w.actionLeft!>.8 && w.actionLeft!<1);
});

test('all eight standard weapons can hit the whale while zero knockback holds its position',()=>{
  for(const id of ['wire','bell','knife','wick','nail','fan','plumb','reel']){
    const r=launch(6);r.foes=[];r.owned={};r.time=540-tick;r.lastFormationAt=498;
    for(const wave of data.waves)wave.rate=0;
    step(tick,idle);const w=r.foes.find(f=>f.rank==='boss')!;
    data.enemies.find(row=>row.id==='whale')!.speed=0;
    w.telegraph=0;w.x=id==='reel'?-50:64;w.y=0;w.nextAttack=570;
    const originalX=w.x;r.owned={[id]:1};r.cooldowns={[id]:0};
    const events=step(.6,idle);
    assert.ok(events.some(e=>e.type==='hit' && e.weapon===id && e.enemy==='whale'),id);
    assert.ok(w.hp<2400);assert.equal(r.bossHp,w.hp);assert.equal(w.x,originalX);
  }
});

test('a pre-encounter save already in its final minute can still meet the whale exactly once',()=>{
  const r=launch();r.time=551;r.lastFormationAt=498;
  const old=JSON.parse(JSON.stringify(snapshot()));
  for(const k of ['encounterStarted','encounterWarned','defeatedEncounters','strongAlive','eliteKills',
    'bossSpawned','bossDefeated','bossHp','bags','endReason'])delete old.run[k];
  assert.ok(restore(old));assert.equal(state.run!.bossSpawned,false);
  assert.equal(step(tick,idle).filter(e=>e.type==='encounterStart' && e.enemy==='whale').length,1);
  restore(snapshot());assert.equal(step(tick,idle).filter(e=>e.type==='encounterStart').length,0);
});

test('a mid-charge save preserves the locked path, once-only damage and remaining exposed time',()=>{
  const r=launch(9);r.foes=[];r.owned={};r.time=540-tick;r.lastFormationAt=498;
  for(const wave of data.waves)wave.rate=0;
  step(tick,idle);const w=r.foes.find(f=>f.rank==='boss')!;
  w.telegraph=0;w.x=0;w.y=0;w.moveIndex=2;w.nextAttack=0;r.x=80;r.y=0;
  step(1.6,idle);
  assert.equal(w.hazard!.phase,'active');assert.equal(w.hazard!.hit,true);
  const before=snapshot(),events=step(.55,idle),after=snapshot();
  assert.equal(w.action,'exposed');assert.equal(r.hp,74);
  assert.ok(restore(before));
  assert.deepEqual(step(.55,idle),events);assert.deepEqual(snapshot(),after);
});
