import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceArts, sevenStroke } from '../src/arts.ts';
import type { CombatEvent } from '../src/combat.ts';
import { moveHero } from '../src/movement.ts';
import { groundCenterZ } from '../src/shoreCamera.ts';
import { newProfile, restore, snapshot, type Run } from '../src/state.ts';
import { ant, content as c, start } from './fixture.ts';

function setup(weapon: string) {
  const r = start();
  r.x = -12; r.z = 9;
  r.weapons = { [weapon]: 1 };
  return r;
}
function add(r: Run, id: number, dx: number, dz: number, hp = 100) {
  const e = ant(id, r.x + dx, r.z + dz);
  e.hp = hp; e.maxHp = hp;
  r.enemies.push(e);
  return e;
}
function cast(r: Run, ticks = 1) {
  const events: CombatEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    r.tick++;
    advanceArts(r, c, events);
  }
  return events;
}

test('两镖优先分靶，活靶随动；死靶只在剩余路程内另找一次，超时消失', () => {
  const r = setup('dart');
  const left = add(r, 2, -5, 0), right = add(r, 1, 5, 0), replacement = add(r, 3, 6, -1);
  cast(r);
  assert.deepEqual(r.darts.map(d => d.target), [right.id, left.id]);
  assert.ok(Math.abs(r.darts[0].x - r.x - 16 / 60) < 1e-8);
  right.hp = 0;
  left.x = r.x - 7;
  cast(r);
  assert.equal(r.darts[0].target, replacement.id);
  assert.equal(r.darts[0].retargeted, true);
  replacement.hp = 0;
  cast(r, 28);
  assert.equal(r.darts.length, 0);
  assert.equal(left.hp, 89);
  const expire = setup('dart'), runner = add(expire, 5, 10, 0);
  cast(expire);
  runner.x += 30;
  cast(expire, 60);
  assert.equal(expire.darts.length, 0);
  assert.equal(runner.hp, 100);
  const range = setup('dart'), original = add(range, 6, 11.5, 0), far = add(range, 7, -11.5, 0);
  cast(range, 20);
  original.hp = 0;
  cast(range);
  assert.ok(range.darts.every(d => d.target === far.id));
  assert.equal(range.darts.length, 1);
});

test('旋涡选最密的聚落并留在原地，延续六次 0.4 秒的范围命中，快照完全复现', () => {
  const r = setup('vortex');
  const solitary = add(r, 1, -1, 0), cluster = [add(r, 2, 6, 0), add(r, 3, 6.5, 0), add(r, 4, 7, 0)];
  cast(r);
  const v = r.vortices[0];
  assert.equal(v.x, cluster[0].x);
  assert.equal(v.radius, 2.4);
  r.x += 7;
  cast(r, 23);
  assert.equal(cluster[0].hp, 100);
  cast(r);
  assert.equal(cluster[0].hp, 92);
  const continued = restore(snapshot(r, newProfile(c))).run!;
  assert.deepEqual(cast(r, 120), cast(continued, 120));
  assert.deepEqual(r, continued);
  assert.deepEqual(cluster.map(e => e.hp), [52, 52, 52]);
  assert.equal(solitary.hp, 100);
  assert.equal(r.vortices.length, 0);
});

test('风压按扇面推普通 2.6 米、墨卫一半、墨渊原地，背后的敌人保留', () => {
  const r = setup('gust');
  const normal = add(r, 1, 1.5, 0), guard = add(r, 2, 2, 0), boss = add(r, 3, 3, 0), behind = add(r, 4, -4, 0);
  guard.kind = 'guard'; boss.kind = 'abyss';
  const x = r.x;
  const gust = cast(r).find(e => e.kind === 'gust')!;
  assert.deepEqual([gust.radius, gust.arc], [5, 100]);
  assert.ok(Math.abs(normal.x - (x + 1.5 + 2.6)) < 1e-8);
  assert.ok(Math.abs(guard.x - (x + 2 + 1.3)) < 1e-8);
  assert.equal(boss.x, x + 3);
  assert.equal(boss.hp, 87);
  assert.equal(behind.hp, 100);
});

test('七斩两段各 10 步，共用图形端点和 2 米笔宽；转折只受一次，不命中空隙', () => {
  const r = setup('seven');
  const corner = add(r, 1, 8, groundCenterZ - 4);
  const first = add(r, 2, -8, groundCenterZ - 4 + .95);
  const outside = add(r, 3, -8, groundCenterZ - 4 + 1.05);
  const last = add(r, 4, -3, groundCenterZ + 7);
  const firstEvents = cast(r);
  const s = r.sevens[0];
  assert.equal(s.segmentTicks, 10);
  assert.equal(s.width, 2);
  assert.deepEqual(firstEvents.find(e => e.kind === 'seven')!.path, s.points);
  assert.deepEqual(sevenStroke(s, r.tick + 9).b, s.points[1]);
  assert.deepEqual(firstEvents.find(e => e.kind === 'sevenStroke')!.to, s.points[1]);
  assert.equal(first.hp, 30); assert.equal(outside.hp, 100);
  assert.equal(corner.hp, 100); assert.equal(last.hp, 100);
  cast(r, 9);
  assert.equal(corner.hp, 30);
  const secondEvents = cast(r);
  assert.deepEqual(secondEvents.find(e => e.kind === 'sevenStroke')!.to, s.points[2]);
  assert.equal(corner.hp, 30); assert.equal(last.hp, 100);
  cast(r, 9);
  assert.equal(last.hp, 30); assert.equal(outside.hp, 100);
  assert.equal(r.sevens.length, 0);
});

test('武器 IV、砚骨 III、蓄墨 III 与回锋 III 叠加，统一在护甲之后取整', () => {
  const r = setup('brush');
  r.weapons.brush = 4;
  r.passives = { bone: 3, well: 3, return: 3 };
  const e = add(r, 1, 4.35, 0);
  e.kind = 'guard'; e.facing = -Math.PI / 2;
  const arc = cast(r).find(e => e.kind === 'slash')!;
  assert.ok(Math.abs(arc.radius! - 4.42) < 1e-8);
  assert.equal(e.hp, 100 - Math.round(19 * 2.1 * 1.3 * (1 - c.species.guard.armor!)));
  assert.equal(r.artReady.brush - r.tick, Math.ceil(0.78 * .82 * 60));
});

test('五招空场均不耗冷却，横扫击倒两敌各留一印一羽，后续武器不重复结算', () => {
  const r = setup('brush');
  r.weapons = { brush: 1, dart: 1, vortex: 1, gust: 1, seven: 1 };
  assert.deepEqual(cast(r), []);
  assert.deepEqual(r.artReady, {});
  const antAtEdge = add(r, 108, 2, 0, 1);
  const elite = add(r, 109, 2.1, 0, 1);
  elite.kind = 'elite';
  const events = cast(r);
  assert.deepEqual(events.filter(e => e.kind === 'kill').map(e => e.id), [antAtEdge.id, elite.id]);
  assert.deepEqual(r.marks.map(({x,z}) => ({x,z})), [{x: antAtEdge.x, z: antAtEdge.z}, {x: elite.x, z: elite.z}]);
  assert.deepEqual(r.feathers.map(f => [f.id, f.value]), [[antAtEdge.id,c.ant.xp], [elite.id,c.species.elite.xp]]);
  assert.equal(r.eliteKills, 1);
  assert.equal(r.weaponDamage, 2);
  assert.equal(r.defeated, 2);
  assert.deepEqual(r.artReady, {brush:r.tick+Math.ceil(c.weapons.brush.cooldown*c.rules.ticksPerSecond)});
});

test('听潮扩大索敌，轻翮 III 使跑速 ×1.18，留风 III 单枚回充 153 步', () => {
  const r = setup('dart');
  add(r, 1, 14, 0);
  assert.equal(cast(r).filter(e => e.kind === 'dart').length, 0);
  r.passives.listen = 2;
  assert.equal(cast(r).filter(e => e.kind === 'dart').length, 2);
  r.passives.light = 3; r.passives.breeze = 3;
  for (let i = 0; i < 9; i++) {
    r.tick++;
    moveHero(r, c, {x: 0, z: 1}, []);
  }
  assert.ok(Math.abs(r.vz - 7.2 * 1.18) < 1e-8);
  moveHero(r, c, {x: 0, z: 1, dash: true}, []);
  assert.equal(r.dashRechargeAt - r.tick, 153);
});
