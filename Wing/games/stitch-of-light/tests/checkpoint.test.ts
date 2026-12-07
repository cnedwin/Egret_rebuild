import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { step } from '../src/rules.ts';
import { steer } from '../src/autoplay.ts';
import { emptyState, snapshot, restore } from '../src/state.ts';
test('第 30 列灯签存档逐帧续演，包含敌人、拾物、击段、速度及同一时钟', () => {
  const s = fresh('reed');
  assert.equal(s.savedAnchorId, 'drying/start');
  while (s.savedAnchorId === 'drying/start' && s.ticks < 1800)
    step(s, steer(s));
  assert.equal(s.savedAnchorId, 'drying/anchor');
  assert.ok(s.pickedIds.length);
  for (let i = 0; i < 7; i++)
    step(s, steer(s));
  const payload = snapshot(s), other = emptyState();
  assert.ok(restore(JSON.parse(JSON.stringify(payload)), other));
  assert.deepEqual(other, s);
  for (let i = 0; i < 60; i++) {
    const a = steer(s);
    assert.deepEqual(step(other, a), step(s, a));
  }
  assert.deepEqual(other, s);
  assert.notEqual(payload.run.ticks, s.ticks);
  assert.equal(restore({}, other), false);
});
test('布景版本改变，保存的首通目录保留，现场从关头恢复', () => {
  const s = fresh(), v = snapshot(s);
  v.run.revision--;
  v.run.clearedIds = ['drying'];
  v.run.player.hp = 1;
  assert.ok(restore(v, s));
  assert.equal(s.player.hp, 96);
  assert.equal(s.savedAnchorId, 'drying/start');
  assert.deepEqual(s.clearedIds, ['drying']);
});
