import test from 'node:test';
import assert from 'node:assert/strict';
import { brushBudget, foeSize, foeTone, nibPressure, trailClock } from '../src/brushRules.ts';

test('三档同时仅画 3/4/6 条羽镖尾迹，1/1/2 道风压；减少动态沿用最低档', () => {
  const tiers = ['low','mid','high'] as const;
  assert.deepEqual(tiers.map(t => brushBudget(t,false).darts), [3,4,6]);
  assert.deepEqual(tiers.map(t => brushBudget(t,false).gusts), [1,1,2]);
  assert.deepEqual(tiers.map(t => brushBudget(t,false).sweeps), [1,2,2]);
  assert.deepEqual(tiers.map(t => brushBudget(t,false).links), [3,4,6]);
  for (const t of tiers) assert.deepEqual(brushBudget(t,true),brushBudget('low',false));
});

test('笔锋两端收尖，中段最厚；六步一采样的试玩与逐步运行在一秒内退去同样长的尾迹', () => {
  assert.equal(nibPressure(0),0);
  assert.equal(nibPressure(1),0);
  assert.ok(nibPressure(.45) > .95 && nibPressure(.97) < .21);
  for (const stride of [1,6,20]) {
    let elapsed = 0;
    for (let tick = stride; tick <= 60; tick += stride) elapsed += trailClock(tick,tick-stride,60);
    assert.ok(Math.abs(elapsed-1) < 1e-12);
  }
});

test('密集队列的同种墨魇有七种稳定剪影大小、六种墨阶，挤入同一阵位时留出更多纸色空隙', () => {
  const ids = Array.from({length:42}, (_,i) => i+1);
  assert.equal(new Set(ids.map(id=>foeSize(id,true))).size,7);
  assert.equal(new Set(ids.map(id=>foeTone(id,3))).size,6);
  for (const id of ids) assert.ok(foeSize(id,true) < foeSize(id,false));
  assert.notEqual(foeTone(12,0),foeTone(12,1));
});
