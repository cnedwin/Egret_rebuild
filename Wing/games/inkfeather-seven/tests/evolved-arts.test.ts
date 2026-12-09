import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceArts } from '../src/arts.ts';
import { rawPower } from '../src/artStats.ts';
import type { CombatEvent } from '../src/combat.ts';
import { newProfile, snapshot, restore, type Run } from '../src/state.ts';
import { ant, content as c, start } from './fixture.ts';

function sortie(main: string, recipe: string) {
  const r = start();
  r.x = -12; r.z = 12;
  r.weapons = { [main]: 4 };
  r.evolutions = { [main]: recipe };
  return r;
}
function add(r: Run, id: number, x: number, z = 0) {
  const e = ant(id, r.x + x, r.z + z);
  e.hp = e.maxHp = 500;
  r.enemies.push(e);
  return e;
}
function advance(r: Run, steps = 1) {
  const events: CombatEvent[] = [];
  for (let i = 0; i < steps; i++) {
    r.tick++;
    advanceArts(r, c, events);
  }
  return events;
}

test('双岸开锋扫过 210 度，十步后依原朝向回扫角色所在处，存档后只回扫一次', () => {
  const r = sortie('brush', 'twinbank');
  r.passives.bone = 3;
  const power = rawPower(r, c, 'brush');
  add(r, 1, 0, 1);
  const flank = add(r, 2, 2 * Math.sin(104 * Math.PI / 180), 2 * Math.cos(104 * Math.PI / 180));
  const rear = add(r, 3, 2 * Math.sin(106 * Math.PI / 180), 2 * Math.cos(106 * Math.PI / 180));
  const first = advance(r);
  assert.equal(first.find(e => e.kind === 'slash')!.arc, 210);
  assert.equal(flank.hp, 500 - Math.round(power));
  assert.equal(rear.hp, 500);
  r.x += 6;
  const arrival = add(r, 4, 0, 1);
  arrival.hp = Math.round(power * .65);
  assert.equal(advance(r, 9).length, 0);
  const loaded = restore(snapshot(r, newProfile(c))).run!;
  const second = advance(r);
  assert.deepEqual(advance(loaded), second);
  assert.deepEqual(loaded, r);
  const back = second.find(e => e.kind === 'returnSlash')!;
  assert.deepEqual([back.evolution, back.angle, back.arc, back.x], ['twinbank', 0, 210, r.x]);
  assert.equal(second.find(e => e.kind === 'hit')!.amount, Math.round(power * .65));
  assert.equal(r.defeated, 1);
  assert.deepEqual(r.feathers.map(f => f.id), [4]);
  assert.deepEqual(advance(r, 8), []);
});

test('雁字回针四枚活镖各续穿另一敌一次，穿伤七成，换靶和已中名单随档保存', () => {
  const r = sortie('dart', 'needle');
  for (let i = 0; i < 4; i++) add(r, i + 1, (i % 2 ? -1 : 1) * (i < 2 ? 1 : 3));
  const events = advance(r, 5);
  assert.equal(events.filter(e => e.kind === 'dart').length, 4);
  const pierces = events.filter(e => e.kind === 'dartPierce');
  assert.equal(pierces.length, 2);
  const loaded = restore(snapshot(r, newProfile(c))).run!;
  const tail = advance(r, 27);
  assert.deepEqual(advance(loaded, 27), tail);
  assert.deepEqual(loaded, r);
  const all = [...events, ...tail], hits = all.filter(e => e.kind === 'hit');
  const damage = rawPower(r, c, 'dart');
  assert.deepEqual(hits.map(e => e.amount).sort((a,b) => a-b),
    [...Array(4).fill(Math.round(damage * .70)), ...Array(4).fill(Math.round(damage))]);
  assert.equal(all.filter(e => e.kind === 'dartPierce').length, 4);
  assert.equal(r.darts.length, 0);
  const solo = sortie('dart', 'needle');
  add(solo, 1, 1);
  assert.equal(advance(solo, 15).filter(e => e.kind === 'hit').length, 4);
});

test('潮眼留书半径叠加蓄墨，每次拉近普通敌 0.35 米，九次脉冲不移动精英或首领', () => {
  const r = sortie('vortex', 'tideeye');
  r.passives.well = 3;
  add(r, 1, 0, 2);
  const ordinary = add(r, 2, 3.9, 2);
  const elite = add(r, 3, .4, 2), boss = add(r, 4, .6, 2), near = add(r, 5, .1, 2);
  elite.kind = 'elite'; boss.kind = 'abyss';
  const startX = ordinary.x;
  const cast = advance(r).find(e => e.kind === 'vortex')!;
  assert.ok(Math.abs(cast.radius! - 2.4 * 1.3 * 1.4) < 1e-9);
  r.artReady.vortex = 10000;
  assert.equal(advance(r, 24).filter(e => e.kind === 'vortexPulse').length, 1);
  assert.ok(Math.abs(ordinary.x - (startX - .35)) < 1e-9);
  assert.equal(near.x, cast.x);
  const saved = restore(snapshot(r, newProfile(c))).run!;
  const rest = advance(r, 8 * 24);
  assert.deepEqual(advance(saved, 8 * 24), rest);
  assert.deepEqual(saved, r);
  assert.equal(rest.filter(e => e.kind === 'vortexPulse').length, 8);
  assert.deepEqual([elite.x, boss.x], [r.x + .4, r.x + .6]);
  assert.ok(Math.abs(ordinary.x - (startX - 9 * .35)) < 1e-9);
  assert.equal(r.vortices.length, 0);
});

test('一脉穿云至多七跳、逐跳保留 92%，尾击在 1.4 米内溅射未命中的敌人', () => {
  const r = sortie('chain', 'cloudline');
  for (let i = 1; i <= 7; i++) add(r, i, i * 2);
  const edge = add(r, 8, 14, 1.4), outside = add(r, 9, 14, 1.41);
  const splashed = add(r, 10, 14.8, .4);
  edge.kind = 'burst'; edge.hp = 1;
  const events = advance(r);
  const power = rawPower(r, c, 'chain');
  const arcs = events.filter(e => e.kind === 'chain');
  assert.deepEqual(arcs.map(e => e.id), [1,2,3,4,5,6,7]);
  const hits = events.filter(e => e.kind === 'hit');
  assert.deepEqual(hits.slice(0, 7).map(e => e.amount),
    Array.from({length: 7}, (_, i) => Math.round(power * .92 ** i)));
  const splash = events.find(e => e.kind === 'chainSplash')!;
  assert.deepEqual([splash.x, splash.z, splash.radius, splash.hop], [r.x + 14, r.z, 1.4, 6]);
  assert.ok(Math.abs(splash.amount - power * .92 ** 6 * .5) < 1e-8);
  assert.equal(splashed.hp, 500 - Math.round(splash.amount));
  assert.equal(outside.hp, 500);
  assert.equal(r.defeated, 1);
  assert.deepEqual(r.feathers.map(f => f.id), [8]);
  assert.ok(events.some(e => e.kind === 'blastTell'));
});
