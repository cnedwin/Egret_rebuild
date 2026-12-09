import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/rules.ts';
import { ant, content as c, start, still } from './fixture.ts';

test('3.4 米内朝最近敌横扫 150 度，不以过量伤害记账，冷却 47 战步', () => {
  const r = start();
  r.tick = 1;
  r.enemies = [ant(9, r.x + 1.9, r.z), ant(10, r.x + 1.5, r.z + 2), ant(11, r.x - 2.7, r.z), ant(12, r.x + 4, r.z)];
  const events = step(r, c, still);
  assert.deepEqual(events.filter(e => e.kind === 'kill').map(e => e.id), [9, 10]);
  assert.equal(r.weaponDamage, 30);
  assert.equal(r.defeated, 2);
  assert.equal(r.artReady.brush - r.tick, 47);
  assert.equal(step(r, c, still).filter(e => e.kind === 'slash').length, 0);
  const empty = start();
  empty.tick = 1;
  assert.equal(step(empty, c, still).length, 0);
});
