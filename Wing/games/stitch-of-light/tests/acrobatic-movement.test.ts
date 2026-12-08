import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { step, hurt } from '../src/rules.ts';
import type { TileQuery } from '../src/data.ts';

const floor: TileQuery = (_, r) => r >= 14 ? '#' : '.';
const air: TileQuery = () => '.';
function solo() { const s = fresh(); s.foes = []; return s; }

test('宽限期覆盖离台后六步，第七步只剩空跳', () => {
  for (const wait of [0, 4, 5, 6, 8]) {
    const s = solo();
    step(s, {move:0}, air);
    for (let i = 0; i < wait; i++) step(s, {move:0}, air);
    const jump = step(s, {move:0, jump:true}, air).find(e => e.type === 'jump');
    assert.equal(jump?.kind, wait < 6 ? 'ground' : 'air');
    assert.equal(s.player.jumpsRemaining, wait < 6 ? 1 : 0);
  }
});

test('两次按下分用 575 和 470 初速，按住不重发，第三跳无效，落稳补两跳', () => {
  const s = solo(), p = s.player;
  assert.equal(step(s, {move:0, jump:true}, floor)[0].kind,'ground');
  assert.equal(p.vy, -575 + 1560/60);
  for (let i = 0; i < 8; i++) assert.ok(!step(s, {move:0, jump:true}, floor).some(e=>e.type==='jump'));
  step(s, {move:0}, floor);
  assert.equal(step(s, {move:0, jump:true}, floor)[0].kind,'air');
  assert.equal(p.vy, -470 + 1560/60);
  step(s, {move:0}, floor);
  assert.ok(!step(s, {move:0, jump:true}, floor).some(e=>e.type==='jump'));
  for (let i = 0; i < 100; i++) step(s, {move:0}, floor);
  assert.equal(p.jumpsRemaining, 2);
});

test('用完二跳后落地前约六步的跳输入被缓存，十步前的输入过期', () => {
  for (const [y, shouldJump] of [[413,true],[363,false]] as const) {
    const s = solo();
    Object.assign(s.player, {y, vy:290, grounded:false, jumpsRemaining:0});
    let count = 0;
    for (let i=0;i<20;i++) count += step(s,{move:0,jump:i===0},floor).filter(e=>e.type==='jump').length;
    assert.equal(count, Number(shouldJump));
  }
});

test('折袖前 0.16 秒免伤，0.22 秒滑行，0.84 秒内无法再闪', () => {
  const s=solo(), p=s.player;
  assert.ok(step(s,{move:1,dodge:true},floor).some(e=>e.type==='dodge'));
  assert.equal(p.dodgeCooldown,.84);
  assert.equal(p.vx,510);
  for (let i=0;i<9;i++) step(s,{move:-1},floor);
  hurt(s,10,-1);
  assert.equal(s.damageTaken,0);
  step(s,{move:-1},floor);
  hurt(s,10,-1);
  assert.equal(s.damageTaken,10);
  assert.equal(p.facing,1);
  for (let i=0;i<4;i++) step(s,{move:0},floor);
  assert.equal(p.dodgeTime,0);
  assert.ok(!step(s,{move:0,dodge:true},floor).some(e=>e.type==='dodge'));
  for (let i=0;i<40;i++) step(s,{move:0},floor);
  assert.ok(step(s,{move:-1,dodge:true},floor).some(e=>e.type==='dodge'));
  assert.equal(p.vx,-510);
});

test('空中只可闪一次，着地重置；撞墙截住水平位移', () => {
  const s=solo(), p=s.player;
  Object.assign(p,{grounded:false, y:-160});
  step(s,{move:1,dodge:true},air);
  assert.equal(p.airDodgeUsed,true);
  for (let i=0;i<52;i++) step(s,{move:0},air);
  assert.ok(!step(s,{move:0,dodge:true},air).some(e=>e.type==='dodge'));
  Object.assign(p,{y:447,vy:200});
  step(s,{move:0},floor);
  assert.equal(p.airDodgeUsed,false);
  Object.assign(p,{x:210,y:448});
  const wall: TileQuery = (c,r)=>c===7 || r>=14 ? '#' : '.';
  step(s,{move:1,dodge:true},wall);
  assert.equal(p.x,212);
  assert.equal(p.dodgeTime,0);
});
