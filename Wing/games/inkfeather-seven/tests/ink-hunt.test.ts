import test from 'node:test';
import assert from 'node:assert/strict';
import { actEnemy, advanceHazards } from '../src/hunt.ts';
import { step, type CombatEvent } from '../src/rules.ts';
import { newProfile, restore, snapshot, type Run, type Enemy } from '../src/state.ts';
import { ant, content as c, start, still } from './fixture.ts';

function foe(r: Run, kind: Enemy['kind'], ahead: number): Enemy {
  const species = c.species[kind];
  return { ...ant(77, r.x, r.z + ahead), kind, hp: species.hp, maxHp: species.hp };
}
function tick(r: Run, e: Enemy, events: CombatEvent[]) { r.tick++; actEnemy(r, c, e, events); }
test('犬压低 27 步、锁定 4.5 米扑线，扑空后留 39 步破绽', () => {
  const r = start(), e = foe(r, 'hound', 3), log: CombatEvent[] = [];
  tick(r, e, log);
  assert.equal(log[0].kind, 'houndTell');
  assert.equal(e.windup, 27);
  assert.ok(Math.abs(e.targetZ - (e.z - 4.5)) < 1e-8);
  const line = e.targetX;
  r.x += 3;
  while (e.windup || e.rushSpeed) tick(r, e, log);
  assert.equal(e.targetX, line);
  assert.equal(e.recoverUntil - r.tick, 39);
  assert.equal(r.incomingDamage, 0);
  assert.ok(log.some(v => v.kind === 'rush'));
});

test('墨卫 39 步后砸锁定圆心；正面仅受六成笔锋，背后受全额', () => {
  const r = start(), g = foe(r, 'guard', 1.5), events: CombatEvent[] = [];
  tick(r, g, events);
  const cx = g.targetX, cz = g.targetZ;
  assert.equal(g.windup, 39);
  r.x += 2;
  while (g.windup) tick(r, g, events);
  assert.equal(r.hp, 100);
  const slam = events.find(e => e.kind === 'guardSlam')!;
  assert.deepEqual([slam.x, slam.z, slam.amount], [cx, cz, 1.8]);
  for (const facing of [Math.PI, 0]) {
    const target = start(); target.tick = 2;
    const guard = foe(target, 'guard', 2);
    guard.facing = facing; guard.recoverUntil = 100;
    target.enemies = [guard];
    step(target, c, still);
    assert.equal(guard.hp, facing === 0 ? 81 : 89);
  }
});

test('墨弓持续举弓 42 步，按出箭朝向发高位弹；展翅中弹，侧移可避，射程 12 米', () => {
  const r = start(), bow = foe(r, 'archer', 8), events: CombatEvent[] = [];
  tick(r, bow, events); assert.equal(bow.windup, 42);
  r.x += .8;
  while (bow.windup) tick(r, bow, events);
  assert.equal(r.hazards.length, 1);
  assert.equal(events.at(-1)?.kind, 'shot');
  const copy = restore(snapshot(r, newProfile(c))).run!;
  copy.x += 2; r.glideActive = true; r.altitude = 1.6;
  for (let i = 0; i < 104; i++) {
    r.tick++; copy.tick++;
    advanceHazards(r, c, events); advanceHazards(copy, c, []);
  }
  assert.equal(r.hp, 90); assert.equal(r.lastCause, 'archer');
  assert.equal(copy.hp, 100); assert.equal(copy.hazards.length, 0);
});

test('爆墨死后留圈 39 步，原处承受 16 地面伤；空中与出圈安全，墨印和斩杀仅一次', () => {
  const r = start(); r.tick = 1;
  const b = foe(r, 'burst', 1.6); b.hp = 1; r.enemies = [b];
  const log = step(r, c, still);
  assert.ok(log.some(e => e.kind === 'blastTell'));
  const safe = restore(snapshot(r, newProfile(c))).run!, air = restore(snapshot(r, newProfile(c))).run!;
  safe.x += 3; air.altitude = 1;
  for (let i = 0; i < 39; i++) {
    for (const run of [r, safe, air]) { run.tick++; advanceHazards(run, c, log); }
    if (i < 38) assert.equal(r.hp, 100);
  }
  assert.deepEqual([r.hp, safe.hp, air.hp, r.defeated, r.marks.length], [84, 100, 100, 1, 1]);
  assert.equal(r.lastCause, 'burst');
});

test('精英双线持续预告 48 步，线距中心 1.2 米、宽 1 米、长 6 米，中缝可以走过', () => {
  for (const [side, damage] of [[0, 0], [1.2, 19], [2.1, 0]]) {
    const r = start(), e = foe(r, 'elite', 4), events: CombatEvent[] = [];
    tick(r, e, events);
    assert.equal(e.windup, 48);
    r.x += side;
    while (e.windup) tick(r, e, events);
    assert.ok(events.some(v => v.kind === 'eliteStrike'));
    assert.equal(r.incomingDamage, damage);
  }
});

test('续局保留战钟与墨晶，已到场的精英不再补发，后续精英正常出现', () => {
  const p = newProfile(c); p.wallet = 34;
  const r = start(); r.tick = 9002; r.nextTide = 2;
  r.lastEliteSecond = 150;
  const restored = restore(snapshot(r, p));
  assert.equal(restored.profile.wallet, 34);
  assert.equal(restored.run!.tick, 9002);
  assert.deepEqual(restored.run!.hazards, []);
  assert.ok(!step(restored.run!, c, still).some(e => e.kind === 'elite'));
  restored.run!.tick = 14399;
  assert.ok(step(restored.run!, c, still).some(e => e.kind === 'elite'));
});
