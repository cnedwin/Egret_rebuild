import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import { content } from '../src/data.ts';
import { pressAt } from '../src/press.ts';
import { step } from '../src/rules.ts';
import { emptyState, startRun } from '../src/state.ts';

const level = content.levels.find(row => row.id === 'drum')!;
const press = level.presses![0];

test('鼓门压花板先亮 0.55 秒，下压 0.18、停 0.35、抬升 0.60、留路 0.90 秒', () => {
  for (const [time, phase] of [[0,'warn'],[.549,'warn'],[.551,'drop'],[.729,'drop'],[.731,'hold'],
    [1.079,'hold'],[1.081,'rise'],[1.679,'rise'],[1.681,'rest'],[2.579,'rest'],[2.581,'warn']] as const)
    assert.equal(pressAt(press,time).phase, phase, String(time));
  assert.equal(pressAt(press,.32).bottom, press.y - 94);
  assert.equal(pressAt(press,.91).bottom, press.y);
  assert.ok(pressAt(press,.60).bottom < pressAt(press,.69).bottom);
  assert.ok(pressAt(press,1.15).bottom > pressAt(press,1.50).bottom);
});

test('压花板只对真实重叠的侠客每轮扣 15，左右与上方的空处安全', () => {
  const victim = startRun('anvil',emptyState(),'drum');
  Object.assign(victim.player,{x:press.x,y:press.y});
  const hp = victim.player.hp;
  for(let i=0;i<32;i++) step(victim,{move:0});
  assert.equal(victim.player.hp,hp);
  for(let i=0;i<96;i++) step(victim,{move:0});
  assert.equal(victim.player.hp,hp-15);
  for (const [x,y] of [[press.x+49,press.y],[press.x,press.y-120]]) {
    const clear = startRun('anvil',emptyState(),'drum');
    Object.assign(clear.player,{x,y});
    clear.ticks=48;
    step(clear,{move:0});
    assert.equal(clear.player.hp,hp);
  }
});
