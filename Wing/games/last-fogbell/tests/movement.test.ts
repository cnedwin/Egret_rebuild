import test from 'node:test';
import assert from 'node:assert/strict';
import { game } from './fixtures.ts';
import {step} from '../src/rules.ts';
import {damagePlayer} from '../src/sim/strikes.ts';
test('蹲姿与翻滚的免伤区间', () => {
  const s = game();
  step(s, { crouch: true });
  assert.equal(s.stance, 'crouch');
  step(s, { roll: true });
  assert.equal(s.stance, 'roll');
  s.rollAge = .07;
  damagePlayer(s, 12);
  assert.equal(s.player.hp, 88);
  s.rollAge = .08;
  damagePlayer(s, 12);
  assert.equal(s.player.hp, 88);
  s.rollAge = .28;
  damagePlayer(s, 12);
  assert.equal(s.player.hp, 76);
});
test('短于规则步的翻滚按下沿被保留，斜滚仍走满 2.7 米', () => {
  const s = game();
  s.guards = [];
  const { x, z } = s.player;
  step(s, { roll: true, moveX: 1, moveZ: 1 }, 1 / 60);
  step(s, { moveX: 1, moveZ: 1 }, 1 / 60);
  assert.equal(s.stance, 'roll');
  for (let i = 0; i < 12; i++)
    step(s, {});
  assert.ok(Math.abs(Math.hypot(s.player.x - x, s.player.z - z) - 2.7) < .00001);
});

test('贴墙斜滚保留沿墙位移，滚动中不重复发步声', () => {
  const s=game();s.guards=[];
  Object.assign(s.player,{x:-6,z:2});
  const events=step(s,{moveX:-1,moveZ:-1,roll:true},.45);
  assert.ok(s.player.x>=-6.5+.36-.001);
  assert.ok(s.player.z<.2);
  assert.ok(events.some(e=>e.type==='roll'));
  assert.ok(!events.some(e=>e.type==='step'));
  assert.equal(step(s,{roll:true}).filter(e=>e.type==='roll').length,0);
});
