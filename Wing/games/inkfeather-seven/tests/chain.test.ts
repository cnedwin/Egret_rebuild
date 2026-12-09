import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceArts } from '../src/arts.ts';
import type { CombatEvent } from '../src/combat.ts';
import type { Run } from '../src/state.ts';
import { ant, content, start } from './fixture.ts';

function sortie() {
  const r = start();
  r.x = r.z = 0;
  r.weapons = { chain: 1 };
  return r;
}
function foe(r: Run, id: number, x: number, z = 0, hp = 100) {
  const e = ant(id, x, z);
  e.maxHp = e.hp = hp;
  r.enemies.push(e);
  return e;
}
function cast(r: Run) {
  const events: CombatEvent[] = [];
  advanceArts(r, content, events);
  return events;
}

test('青雷从九米边缘起跳，每段寻找前一敌附近最近的活敌，同距按编号取舍，四敌各受一击', () => {
  const r = sortie();
  foe(r, 15, 9); foe(r, 14, -9);
  foe(r, 7, -11); foe(r, 8, -14); foe(r, 9, -17); foe(r, 10, -19);
  const events = cast(r);
  assert.deepEqual(events.filter(e => e.kind === 'hit').map(e => [e.id, e.amount]),
    [[14, 24], [7, 19], [8, 15], [9, 12]]);
  const chain = events.filter(e => e.kind === 'chain');
  assert.deepEqual(chain.map(e => [e.x, e.to?.x, e.hop]), [[0, -9, 0], [-9, -11, 1], [-11, -14, 2], [-14, -17, 3]]);
  assert.equal(r.weaponDamage, 70);
  assert.equal(r.artReady.chain, 102);
  r.tick = 101;
  assert.deepEqual(cast(r), []);
  r.tick++;
  assert.equal(cast(r).filter(e => e.kind === 'chain').length, 4);
});

test('空场不耗冷却，3.4 米断路；听潮同时扩大索敌和跳距，砚骨、回锋与武器阶数参与结算', () => {
  const r = sortie();
  foe(r, 1, 9.5); foe(r, 2, 13.1); foe(r, 3, 17);
  assert.deepEqual(cast(r), []);
  assert.equal(r.artReady.chain, undefined);
  r.weapons.chain = 4; r.passives = { listen: 1, bone: 3, return: 3 };
  const hits = cast(r).filter(e => e.kind === 'hit');
  assert.deepEqual(hits.map(e => [e.id, e.amount]), [[1, 66], [2, 52]]);
  assert.equal(r.artReady.chain, 84);
  const gap = sortie();
  foe(gap, 1, 5); foe(gap, 2, 8.41);
  assert.deepEqual(cast(gap).filter(e => e.kind === 'hit').map(e => e.id), [1]);
  const boundary = sortie();
  foe(boundary, 1, 9); foe(boundary, 2, 12.4);
  assert.deepEqual(cast(boundary).filter(e => e.kind === 'hit').map(e => e.id), [1, 2]);
});

test('青雷可从已击倒的目标位置继续传导；掉羽、永久墨迹、精英击杀均只入账一次', () => {
  const r = sortie();
  const first = foe(r, 1, 3, 0, 1);
  first.kind = 'elite';
  foe(r, 2, 5, 0, 1);
  assert.deepEqual(cast(r).filter(e => e.kind === 'kill').map(e => e.id), [1, 2]);
  assert.equal(r.weaponDamage, 2);
  assert.equal(r.eliteKills, 1);
  assert.deepEqual(r.marks.map(({x,z}) => ({x,z})), [{ x: 3, z: 0 }, { x: 5, z: 0 }]);
  assert.deepEqual(r.feathers.map(f => f.id), [1, 2]);
});
