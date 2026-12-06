import test from 'node:test';
import assert from 'node:assert/strict';
import { runStats } from '../src/stats.ts';
import { draft, chooseCard } from '../src/drafting.ts';
import { step } from '../src/rules.ts';
import { report, snapshot, restore, state } from '../src/state.ts';
import { idle, launch, tick } from './fixtures.ts';

function near(actual:number, expected:number) {
  assert.ok(Math.abs(actual-expected) < 1e-7, actual + ' should equal ' + expected);
}
function foe(id:number,x:number) {
  return {id,x,y:0,hp:100,telegraph:0,flash:0,facing:-1};
}

test('selecting a copper braid raises reach from 240 to 259.2, saves the rank and advances the reported state', () => {
  const r=launch();
  const before=snapshot();
  near(runStats(r).range * 240,240);
  assert.equal(report().passiveRanks,0);
  r.pendingDrafts=1;
  draft(r);
  assert.equal(r.cards[1],'braid');
  assert.ok(chooseCard(1));
  near(runStats(r).range * 240,259.2);
  assert.equal(report().passiveRanks,1);
  const after=snapshot();
  assert.ok(restore(before));
  assert.equal(report().passiveRanks,0);
  assert.ok(restore(after));
  assert.equal(state.run!.passives.braid,1);
  near(runStats(state.run!).range * 240,259.2);
});

test('one braid reaches a moth 250 away, the dial shortens cooldown to 0.76, and three lenses deal 14 damage', () => {
  const r=launch();
  r.foes=[foe(20,250)];
  assert.equal(step(tick,idle).filter(e=>e.type==='hit').length,0);
  r.passives={braid:1,dial:1,lens:3};
  const hit=step(tick,idle).find(e=>e.type==='hit')!;
  assert.equal(hit.targetId,20);
  assert.equal(hit.value,14);
  near(r.cooldowns.wire,0.76);
});

test('a shell reaches past the 86-unit bell radius and one knot raises attainable move speed to 187.25', () => {
  const r=launch();
  r.owned={bell:1};r.cooldowns={bell:0};
  r.foes=[foe(33,94)];
  assert.equal(step(tick,idle).filter(e=>e.type==='hit').length,0);
  r.passives={shell:1,boot:1};
  const hit=step(tick,idle).find(e=>e.type==='hit')!;
  assert.equal(hit.targetId,33);
  near(runStats(r).area*86,94.6);
  r.foes=[];
  step(0.3,{x:1,y:0});
  near(r.vx,187.25);
});

test('one plate reduces contact from seven to six, oil recovers 0.45 HP per second, and sand pulls stars from 74 units', () => {
  const r=launch();
  r.passives={plate:1,longOil:1,sand:1};
  r.cooldowns.wire=10;r.foes=[foe(44,0)];
  step(tick,idle);
  assert.equal(r.hp,94);
  r.foes=[];
  r.gems=[{id:45,x:74,y:0,value:1,pulling:false,speed:0}];
  step(tick,idle);
  assert.equal(r.gems[0].pulling,true);
  step(1-tick,idle);
  near(r.hp,94.45);
  assert.equal(r.xp,1);
  r.hp=r.maxHp-0.01;
  step(0.1,idle);
  assert.equal(r.hp,r.maxHp);
});
