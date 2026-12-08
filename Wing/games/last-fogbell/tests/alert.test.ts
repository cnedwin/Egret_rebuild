import test from 'node:test';
import assert from 'node:assert/strict';
import { game, advance } from './fixtures.ts';
import { step } from '../src/rules.ts';
test('守卫听枪声查街，取得视线后发出呼号', () => {
  const s = game();
  s.autoFire = false;
  s.guards = s.guards.slice(0, 1);
  Object.assign(s.guards[0], { x: 1, z: 1, angle: 0 });
  const events = step(s, { fire: true, aimZ: 1 });
  assert.equal(s.guards[0].mode, 'investigate');
  advance(s, 1.5);
  assert.equal(s.guards[0].mode, 'engage');
  assert.ok(s.guards[0].lastCall > 0);
});

test('蹲行 3 米内能被听到，站立 9 米的脚步遇墙减半', async () => {
  const { hear }=await import('../src/sim/guards.ts');
  const s=game();s.guards=s.guards.slice(0,1);const g=s.guards[0];
  Object.assign(g,{x:-10,z:-4});
  hear(s,{x:-10,z:2},9);assert.equal(g.mode,'patrol');
  Object.assign(g,{x:0,z:0});hear(s,{x:0,z:4},3);assert.equal(g.mode,'patrol');
  hear(s,{x:0,z:4},9);assert.equal(g.mode,'investigate');
});
test('两个同伴收到同一呼号，第二名从侧路调查最后所见处', () => {
  const s=game();s.autoFire=false;s.guards=s.guards.slice(0,3);
  Object.assign(s.guards[0],{x:0,z:4,angle:0,awareness:1});
  Object.assign(s.guards[1],{x:-3,z:0,angle:Math.PI});
  Object.assign(s.guards[2],{x:4,z:0,angle:Math.PI});
  step(s,{aimZ:1});
  assert.equal(s.guards[0].mode,'engage');assert.equal(s.guards[1].mode,'investigate');
  assert.deepEqual(s.guards[1].memory,{x:0,z:6});
  assert.equal(s.guards[1].approach,undefined);assert.deepEqual(s.guards[2].approach,{x:3,z:6});
});
