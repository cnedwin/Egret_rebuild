import test from 'node:test';
import assert from 'node:assert/strict';
import { game } from './fixtures.ts';
import { step } from '../src/rules.ts';
test('485 秒全城听钟集结，倒地者留在街上', () => {
  const s = game();
  s.elapsed = 484.98;
  s.guards[0].hp = 0;s.guards[0].mode='fallen';
  const { x, z } = s.guards[0];
  const events = step(s, {});
  assert.equal(s.rallyExitId, 'q1');
  assert.ok(events.some(e => e.type === 'bell'));
  assert.ok(s.guards.filter(g => g.hp > 0).every(g => g.mode === 'rally'));
  assert.equal(s.guardAlert,'rally');
  assert.deepEqual([s.guards[0].x, s.guards[0].z], [x, z]);
});
import { content } from '../src/data.ts';
test('钟声从本区钟楼发出，班次目标仍指向渡口', () => {
  const s = game();
  s.elapsed = 484.98;
  const bell = step(s, {}).find(e => e.type === 'bell')!;
  const tower = content.map.walls.find(w => w.kind === 'tower')!;
  assert.equal(bell.id, 'q1');
  assert.deepEqual([bell.x, bell.z], [tower.x, tower.z]);
});
