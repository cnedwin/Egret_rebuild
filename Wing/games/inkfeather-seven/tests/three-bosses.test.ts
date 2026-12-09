import test from 'node:test';
import assert from 'node:assert/strict';
import { bossGroundContains } from '../src/bosses.ts';
import { compileContent, isBossKind, type BossKind } from '../src/content.ts';
import type { CombatEvent } from '../src/combat.ts';
import { actEnemy, advanceHazards } from '../src/hunt.ts';
import { newProfile, restore, settle, snapshot, type Enemy, type Run } from '../src/state.ts';
import { step } from '../src/rules.ts';
import { tide } from '../src/tides.ts';
import { ant, content as c, start, still, tables } from './fixture.ts';

function duel(kind: BossKind) {
  const r = start();
  const hp = c.species[kind].hp;
  const boss: Enemy = { ...ant(73, r.x, r.z - 5), kind, hp, maxHp: hp, bossPhase: 1 };
  r.enemies = [boss];
  return { r, boss, events: [] as CombatEvent[] };
}
function advance(r: Run, e: Enemy, n: number, events: CombatEvent[]) {
  for (let i = 0; i < n; i++) {
    r.tick++;
    actEnemy(r, c, e, events);
    advanceHazards(r, c, events);
  }
}

test('三声鼓在第 10800、18000、25200 步响；旧首领全部留场而普通潮在决战停补', () => {
  const r = start(), events: CombatEvent[] = [], ticks: number[] = [], kinds: string[] = [];
  for (r.tick = 1; r.tick <= (c.boss.second+1)*c.rules.ticksPerSecond; r.tick++) {
    events.length = 0;
    tide(r, c, events);
    for (const cue of events.filter(e => e.kind === 'boss')) {
      ticks.push(r.tick);
      kinds.push(cue.bossKind!);
    }
  }
  assert.deepEqual(c.bosses.map(row => row.second / 60), [3, 5, 7]);
  assert.deepEqual(ticks, c.bosses.map(row => row.second*c.rules.ticksPerSecond));
  assert.deepEqual(kinds, c.bosses.map(row => row.id));
  assert.deepEqual(r.bossSpawnTicks, Object.fromEntries(c.bosses.map(row => [row.id, row.second*c.rules.ticksPerSecond])));
  assert.deepEqual(r.enemies.filter(e => isBossKind(c, e.kind)).map(e => e.hp), c.bosses.map(row => c.species[row.enemy].hp * c.normal.hp));
  assert.equal(r.pressurePerMinute, 0);
  assert.equal(r.enemies.length, c.waves.at(-1)!.cap);
  assert.equal(r.outcome, 'playing');
});

test('拔苇锁住九米挑线；半血反挑沿原线反向，收笔后可以贴身反击', () => {
  const { r, boss, events } = duel('reed');
  boss.hp /= 2;
  advance(r, boss, 1, events);
  assert.deepEqual([boss.bossPhase, boss.bossMove, boss.windup], [2,'reedLine',54]);
  const row = c.bossByKind.reed;
  assert.ok(bossGroundContains(boss, row, { x: boss.x + 1, z: boss.z + 9 }));
  assert.ok(!bossGroundContains(boss, row, { x: boss.x + 1.01, z: boss.z + 8 }));
  assert.ok(!bossGroundContains(boss, row, { x: boss.x, z: boss.z + 9.01 }));
  advance(r, boss, 54, events);
  assert.equal(r.incomingDamage, 18);
  assert.equal(boss.bossMove, 'reedBack');
  assert.ok(Math.abs(Math.cos(boss.facing) + 1) < 1e-8);
  r.z = boss.z - 3;
  r.altitude = 1.6;
  advance(r, boss, boss.windup, events);
  assert.equal(r.incomingDamage, 18);
  assert.ok(events.some(ev => ev.kind === 'bossRecover' && ev.bossMove === 'reedBack'));
  const before = [boss.x, boss.z, boss.facing];
  advance(r, boss, boss.recoverUntil - r.tick - 1, events);
  assert.deepEqual([boss.x,boss.z,boss.facing], before);
  assert.equal(events.filter(ev => ev.kind === 'bossPhase').length, 1);
});

test('负檐的三路高瓦弹可击中滑翔；准星在 48 步扇线出现时锁住，半血后交替落檐', () => {
  const { r, boss, events } = duel('eave');
  r.glideActive = true;
  advance(r, boss, 1, events);
  assert.equal(boss.windup, 48);
  advance(r, boss, 48, events);
  assert.deepEqual(r.hazards.map(h => h.angle), [-.32,0,.32]);
  assert.ok(r.hazards.every(h => h.bossKind === 'eave' && h.speed === 8.5));
  const old = restore(snapshot(r, newProfile(c))).run!;
  old.x += 4;
  for (let i = 0; i < 100; i++) {
    r.tick++; old.tick++;
    advanceHazards(r, c, events); advanceHazards(old, c, []);
  }
  assert.equal(r.lastCause, 'eave');
  assert.equal(r.incomingDamage, 22);
  assert.equal(old.incomingDamage, 0);
  boss.hp /= 2;
  r.tick = boss.readyAt - 1;
  advance(r, boss, 1, events);
  assert.equal(boss.bossMove, 'eaveDrop');
  assert.equal(boss.windup, 60);
  const center = [boss.targetX,boss.targetZ];
  r.glideActive = false; r.x += 3.1;
  advance(r, boss, 60, events);
  assert.deepEqual([boss.targetX,boss.targetZ], center);
  assert.equal(r.incomingDamage, 22);
  r.tick = boss.readyAt - 1;
  advance(r, boss, 1, events);
  assert.equal(boss.bossMove, 'tileFan');
});

test('墨渊卷岸中缝 2.5 米，沉砚落在一秒前的足迹，每个半血回合发三弹后停留 72 步', () => {
  const { r,boss,events } = duel('abyss');
  advance(r,boss,1,events);
  assert.equal(boss.windup, 60);
  assert.equal(boss.bossMove, 'shoreWave');
  assert.equal(bossGroundContains(boss,c.boss,r), false);
  r.x += 1.24; assert.equal(bossGroundContains(boss,c.boss,r), false);
  r.x += .02; assert.equal(bossGroundContains(boss,c.boss,r), true);
  advance(r,boss,60,events);
  assert.equal(r.incomingDamage, 26);
  boss.hp /= 2; r.tick = boss.readyAt - 1;
  advance(r,boss,1,events);
  assert.equal(boss.bossMove, 'inkstone');
  const saved = restore(snapshot(r,newProfile(c))).run!;
  const copied = saved.enemies[0];
  r.x += 3.5; saved.x += 3.5;
  for (let i=0; i < 60+33; i++) {
    const a: CombatEvent[] = [], b: CombatEvent[] = [];
    advance(r,boss,1,a); advance(saved,copied,1,b);
    assert.deepEqual(a,b);
    events.push(...a);
  }
  assert.deepEqual(saved,r);
  assert.equal(r.incomingDamage,26);
  assert.equal(boss.recoverUntil-r.tick,72);
  assert.equal(r.hazards.length,3);
  assert.deepEqual(events.filter(e=>e.kind==='bossStrike').map(e=>e.bossMove), ['shoreWave','inkstone','inkFan']);
});

test('两只前首领分别留下青羽与墨晶，可继续战斗或阵亡；仅墨渊死亡触发胜局', () => {
  const r = start(); r.tick = 3;
  for (const {id:kind} of c.bosses) {
    const e = { ...ant(r.nextId++,r.x + 1,r.z), kind, hp:1, maxHp:c.species[kind].hp, recoverUntil:1000 };
    r.enemies = [e];
    r.artReady.brush = 0;
    const log = step(r,c,still);
    assert.ok(log.some(ev => ev.kind === 'bossKill' && ev.bossKind === kind));
    assert.equal(r.outcome, kind === c.boss.id ? 'won' : 'playing');
    if (kind === c.bosses[0].id) {
      const copy = restore(snapshot(r,newProfile(c))).run!;
      copy.hp = 1; copy.enemies = [ant(43,copy.x,copy.z)];
      step(copy,c,still);
      assert.equal(copy.outcome,'lost');
      assert.equal(settle(copy,newProfile(c),c),c.rules.bossCrystals);
    }
  }
  assert.equal(r.bossKills,c.bosses.length);
  assert.equal(settle(r,newProfile(c),c),c.bosses.length*c.rules.bossCrystals+c.rules.victoryCrystals);
  assert.equal(r.xpCollected + r.feathers.reduce((n,f)=>n+f.value,0),c.bosses.reduce((n,b)=>n+c.species[b.id].xp,0));
});

test('再次载入后过去的鼓点不重复，已经锁定的沉砚按原时刻落下', () => {
  const r = start();
  const times = c.bosses.map(b => [b.id,Math.round(b.second*c.rules.ticksPerSecond)] as const);
  r.tick = times[1][1]-1;
  r.bossSpawnTicks = Object.fromEntries(times.slice(0,1));
  const restored = restore(snapshot(r,newProfile(c))).run!;
  tide(restored,c,[]);
  assert.ok(!restored.enemies.some(e => isBossKind(c, e.kind)));
  restored.tick++; tide(restored,c,[]);
  assert.deepEqual(restored.bossSpawnTicks, Object.fromEntries(times.slice(0,2)));
  const {r:final,boss} = duel('abyss');
  final.tick = c.boss.second*c.rules.ticksPerSecond;
  final.bossSpawnTicks = Object.fromEntries(times);
  Object.assign(boss,{windup:1,bossMove:'inkstone',bossTellTicks:25,targetX:final.x,targetZ:final.z});
  const copy = restore(snapshot(final,newProfile(c))).run!;
  assert.ok(step(copy,c,still).some(ev=>ev.kind==='bossStrike' && ev.bossMove==='inkstone'));
  assert.deepEqual(copy.bossSpawnTicks,final.bossSpawnTicks);
});

test('添加首领出场行即可复用已有首领，只有标为最终的出场触发胜利', () => {
  const rows = structuredClone(tables);
  const original = rows.bosses.rows.find((row: {final?: boolean}) => row.final);
  original.final = false;
  const extra = {...original, id:'test-final', second: original.second+1, final:true};
  rows.bosses.rows.push(extra);
  const custom = compileContent(id => rows[id].rows);
  const r = start(), events: CombatEvent[] = [];
  r.tick = extra.second * custom.rules.ticksPerSecond;
  tide(r, custom, events);
  assert.ok(events.some(e => e.bossKind === original.id));
  assert.ok(events.some(e => e.bossKind === extra.id));
  const both = [original,extra].map(row => r.enemies.find(e => e.kind === row.id)!);
  for (const e of both) {
    Object.assign(e, {x:r.x+1, z:r.z, hp:1, recoverUntil:r.tick+100});
    r.enemies = [e];
    r.artReady.brush = 0;
    const log = step(r, custom, still);
    assert.ok(log.some(event => event.kind === 'bossKill' && event.bossKind === e.kind));
    assert.equal(r.outcome, e.kind === extra.id ? 'won' : 'playing');
  }
  assert.equal(restore(snapshot(r,newProfile(c)),custom).run!.bossFalls.at(-1)!.kind,extra.id);
});
