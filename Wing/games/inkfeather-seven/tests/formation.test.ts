import test from 'node:test';
import assert from 'node:assert/strict';
import { tide } from '../src/tides.ts';
import { holdSurroundSeat, nearbyFoes, separateCrowd } from '../src/hordeGrid.ts';
import { step } from '../src/rules.ts';
import { ant, content as c, start, still } from './fixture.ts';

test('八百席逐向轮排；手机取二十向各十五席，桌面各四十席，实战席位唯一且可复用', () => {
  for (const tier of ['mobile','desktop'] as const) {
    const r = start();
    r.crowdTier = tier;
    const last = c.waves.at(-1)!;
    const cap = tier === 'desktop' ? last.desktopCap : last.cap;
    const seats = c.formationSeats.slice(0, cap);
    assert.equal(new Set(seats.map(s => s.id)).size, cap);
    assert.equal(new Set(seats.map(s => [s.denseX,s.denseZ].join('/'))).size, cap);
    for (let d = 0; d < 20; d++) assert.equal(seats.filter(s => s.direction === d).length, cap / 20);
    for (r.tick = 1; r.tick <= c.boss.second*c.rules.ticksPerSecond; r.tick++) tide(r, c, []);
    const active = new Set(r.enemies.map(e => e.seat));
    assert.equal(active.size, cap);
    for (let i = 0; i < cap; i++) assert.ok(active.has(i));
    const old = r.enemies.shift()!;
    const remaining = r.enemies.map(e => e.seat);
    r.tick = c.boss.second*c.rules.ticksPerSecond - 1;
    r.spawnBudget = 1;
    // All appointments have occurred, so a free slot is immediately available to a regular.
    tide(r, c, []);
    assert.deepEqual(r.enemies.slice(0, -1).map(e => e.seat),remaining);
    assert.equal(r.enemies.at(-1)!.seat,old.seat);
    assert.notEqual(r.enemies.at(-1)!.id,old.id);
  }
});

test('同点密阵疏开，保留锁线中的墨犬；邻域与逐体接触查询一致', () => {
  const r=start();
  r.tick=c.rules.crowdSpacingTicks;
  r.enemies=Array.from({length:c.waves.at(-1)!.cap},(_,seat)=>({...ant(seat+1,r.x,r.z),seat}));
  r.enemies[0].kind='hound'; r.enemies[0].windup=10;
  separateCrowd(r,c);
  assert.deepEqual([r.enemies[0].x,r.enemies[0].z],[r.x,r.z]);
  assert.ok(new Set(r.enemies.map(e=>e.x.toFixed(3)+'/'+e.z.toFixed(3))).size>200);
  const probe={x:r.x+.41,z:r.z+.12};
  const contact=(e:typeof r.enemies[number])=>(e.x-probe.x)**2+(e.z-probe.z)**2<.12**2;
  const ids=(list:typeof r.enemies)=>list.filter(contact).map(e=>e.id).sort((a,b)=>a-b);
  assert.deepEqual(ids(nearbyFoes(r,probe,.12)),ids(r.enemies));
});

test('八十只近身持续 1.5 秒转为轮攻，三百活体展开后仍有近身伤害，跑出即解围', () => {
  const r=start(); r.tick=c.boss.second*c.rules.ticksPerSecond + 1;
  r.bossSpawnTicks=Object.fromEntries(c.bosses.map(row=>[row.id,row.second*c.rules.ticksPerSecond]));
  r.nextTide=c.waves.length-1;
  r.x=-20; r.z=3; r.hp=r.maxHp=10000; r.weapons={}; r.level=c.rules.maxLevel;
  r.enemies=Array.from({length:c.waves.at(-1)!.cap},(_,seat)=>({...ant(seat+1,r.x,r.z),seat}));
  for (let i=0;i<720;i++) step(r,c,still);
  assert.ok(r.surround?.active);
  const points=new Set(r.enemies.map(e=>e.x.toFixed(2)+'/'+e.z.toFixed(2)));
  assert.ok(points.size>275);
  const extent=(axis:'x'|'z')=>Math.max(...r.enemies.map(e=>e[axis]))-Math.min(...r.enemies.map(e=>e[axis]));
  assert.ok(extent('x')>15 && extent('z')>8);
  const first=r.enemies.filter(e=>!holdSurroundSeat(r,c,e)).map(e=>e.seat);
  r.tick+=Math.round(c.rules.attackRelaySeconds*c.rules.ticksPerSecond);
  const second=r.enemies.filter(e=>!holdSurroundSeat(r,c,e)).map(e=>e.seat);
  assert.equal(first.length,c.rules.attackSeats);
  assert.ok(second.every(seat=>!first.includes(seat)));
  assert.ok(r.incomingDamage>0);
  for(let i=0;i<20;i++) step(r,c,{x:-1,z:0});
  assert.equal(r.surround,undefined);
});
