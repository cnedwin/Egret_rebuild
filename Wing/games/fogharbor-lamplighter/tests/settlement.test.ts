import test from 'node:test';
import assert from 'node:assert/strict';
import { step,declineRescue } from '../src/rules.ts';
import { restore, snapshot, state } from '../src/state.ts';
import { idle, launch, tick } from './fixtures.ts';
import { makeFoe } from '../src/enemies.ts';

test('a live whale at the deadline produces lostcourse without paying a berth bonus',()=>{
  const r=launch();r.time=540-tick;step(tick,idle);
  const before=state.career.coins;
  r.time=600-tick;step(tick,idle);
  assert.equal(r.endReason,'lostcourse');assert.equal(r.outcome,'lost');assert.equal(state.career.coins,before);
});

test('a last-tick killing blow is resolved before the ferry verdict and receipt remains idempotent',()=>{
  const r=launch();r.time=540-tick;step(tick,idle);
  const w=r.foes.find(f=>f.rank==='boss')!;
  r.foes=[w];w.hp=1;w.telegraph=0;w.x=60;w.y=0;r.x=0;r.y=0;r.cooldowns.wire=0;
  r.time=600-tick;const before=state.career.coins;step(tick,idle);
  assert.equal(r.endReason,'berth');assert.equal(r.bossDefeated,true);assert.equal(r.bossHp,0);
  assert.equal(r.bags[0].value,40);assert.equal(r.coins,0);assert.equal(state.career.coins,before+30);
  restore(snapshot());step(1,idle);assert.equal(state.career.coins,before+30);
});

test('an early whale kill keeps the voyage open and the keeper can still die before landing',()=>{
  const r=launch();r.time=540-tick;step(tick,idle);const w=r.foes.find(f=>f.rank==='boss')!;
  r.foes=[w];w.hp=1;w.telegraph=0;w.x=65;w.y=0;r.cooldowns.wire=0;
  step(tick,idle);assert.equal(r.bossDefeated,true);assert.equal(r.phase,'field');
  r.hp=0;step(tick,idle);assert.ok(declineRescue(r.id));assert.equal(r.endReason,'extinguished');
});

test('if the keeper and whale fall on the final tick the ferry records an extinguished lamp',()=>{
  const r=launch();r.foes=[];r.time=540-tick;step(tick,idle);
  const w=r.foes.find(f=>f.rank==='boss')!;w.hp=1;w.telegraph=0;w.x=55;w.y=0;
  const crab=makeFoe(r,'crab',0,0);crab.telegraph=0;r.foes=[w,crab];
  r.owned={bell:1};r.cooldowns={bell:0};r.hp=1;r.invulnerable=0;r.time=600-tick;
  const wallet=state.career.coins;step(tick,idle);
  assert.equal(r.bossDefeated,true);assert.equal(r.hp,0);assert.equal(r.endReason,'extinguished');
  assert.equal(state.career.coins,wallet);
});
