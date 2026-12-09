import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceGrowth, choose, dropFeather, xpNeeded } from '../src/growth.ts';
import type { CombatEvent } from '../src/combat.ts';
import { newProfile, report, restore, settle, snapshot } from '../src/state.ts';
import { ant, content as c, start } from './fixture.ts';

test('击杀落羽，吸附后持续追踪，只在送达时获得墨卫的四点经验', () => {
  const r = start(), events: CombatEvent[] = [];
  dropFeather(r, c, { ...ant(90, r.x + 3, r.z), kind: 'guard' });
  advanceGrowth(r, c, events);
  assert.equal(r.feathers[0].flying, false);
  r.passives.draw = 1;
  advanceGrowth(r, c, events);
  assert.equal(r.feathers[0].flying, true);
  assert.equal(r.xpCollected, 0);
  r.x -= 2;
  for (let i = 0; i < 24; i++) advanceGrowth(r, c, events);
  assert.deepEqual([r.xp, r.xpCollected, r.feathers.length], [c.species.guard.xp, c.species.guard.xp, 0]);
  assert.deepEqual(events.map(e => [e.kind, e.id, e.amount]), [['pickup', 90, c.species.guard.xp]]);
});

test('大群的同格落羽合束，保留总值；已经离地的羽束不吞掉新羽', () => {
  const r = start();
  for (let id = 0; id < 120; id++) dropFeather(r, c, ant(id, r.x, r.z));
  assert.equal(r.feathers.length, c.rules.bundleThreshold);
  assert.equal(r.feathers.reduce((sum, f) => sum + f.value, 0), 120);
  r.feathers.forEach(f => { f.flying = true; });
  dropFeather(r, c, ant(120, r.x, r.z));
  assert.equal(r.feathers.length, c.rules.bundleThreshold + 1);
  advanceGrowth(r, c, []);
  assert.equal(r.xpCollected, 121);
});

test('一次拾取足够连升两级，逐次择艺并保留余量和抽牌种子', () => {
  const r = start(12);
  r.feathers.push({ id: 42, x: r.x, z: r.z, value: 23, flying: true });
  advanceGrowth(r, c, []);
  assert.equal(r.level, 2);
  assert.equal(r.xp, 15);
  assert.equal(xpNeeded(r, c), 12);
  assert.equal(r.offers.length, c.rules.pickCount);
  assert.equal(new Set(r.offers).size, c.rules.pickCount);
  assert.ok(r.offers.includes('brush'));
  assert.ok(!r.offers.includes('seven') && !r.offers.includes('chain'));
  const loaded = restore(snapshot(r, newProfile(c))).run!;
  const savedHand = [...r.offers];
  for (let i = 0; i < 60; i++) advanceGrowth(loaded, c, []);
  assert.deepEqual(loaded.offers, savedHand);
  assert.equal(choose(loaded, c, 'chain'), false);
  assert.deepEqual(r, loaded);
  assert.ok(choose(r, c, 'brush') && choose(loaded, c, 'brush'));
  assert.equal(r.weapons.brush, 2);
  assert.equal(r.level, 3);
  assert.equal(r.xp, 3);
  assert.deepEqual(loaded.offers, r.offers);
  assert.equal(report(r, newProfile(c)).occupiedNodes, 1);
});

test('四种新招仅占四个剩余节点，满阶和未解锁的牌退出候选', () => {
  const r = start(9);
  const added = new Set<string>();
  for (const id of ['vortex', 'gust', 'dart', 'seven']) {
    r.xp = xpNeeded(r, c);
    advanceGrowth(r, c, []);
    // Try different seeds until this real deal contains the sought card.
    for (let seed = 1; !r.offers.includes(id) && seed < 500; seed++) {
      r.offers = [];
      r.level--;
      r.deckSeed = seed;
      r.xp = xpNeeded(r, c);
      advanceGrowth(r, c, []);
    }
    assert.ok(choose(r, c, id), id);
    added.add(id);
    assert.equal(report(r, newProfile(c)).occupiedNodes, added.size + 1);
  }
  r.weapons.brush = c.weaponRanks.at(-1)!.rank;
  r.passives.bone = c.passives.bone.maxRank;
  for (let seed = 1; seed < 32; seed++) {
    const copy = restore(snapshot(r, newProfile(c))).run!;
    copy.deckSeed = seed;
    copy.xp = xpNeeded(copy, c);
    advanceGrowth(copy, c, []);
    assert.equal(copy.offers.length, c.rules.pickCount);
    assert.ok(!copy.offers.some(id => ['bone', 'brush', 'chain'].includes(id)));
  }
});

test('强化护纸增加上限和现有体力；满阶每80点经验凝成一枚墨晶并保留余羽', () => {
  const r = start();
  r.hp = 19;
  r.offers = ['guard', 'brush', 'well'];
  assert.ok(choose(r, c, 'guard'));
  assert.deepEqual([r.hp, r.maxHp, r.passives.guard], [19+c.passives.guard.amount, c.hero.hp+c.passives.guard.amount, 1]);
  assert.equal(report(r, newProfile(c)).occupiedNodes, 1);
  r.level = c.rules.maxLevel-1;
  const lastCost = xpNeeded(r,c);
  const events: CombatEvent[] = [];
  r.feathers = [{ x: r.x, z: r.z, value: 250, id: 14, flying: true }];
  advanceGrowth(r, c, events);
  assert.equal(r.level, c.rules.maxLevel);
  assert.ok(choose(r, c, r.offers[0]));
  dropFeather(r, c, ant(15, r.x, r.z));
  advanceGrowth(r, c, []);
  assert.equal(r.xpCollected, 251);
  const cost = c.rules.overflowXpPerCrystal;
  assert.equal(cost,80);
  const surplus = 251-lastCost;
  assert.deepEqual([r.xp, r.offers.length, r.overflowCrystals], [surplus%cost, 0, Math.floor(surplus/cost)]);
  assert.equal(events.find(e=>e.kind==='inkCrystal')?.amount,1);
  const profile = newProfile(c), saved = snapshot(r,profile);
  const loaded = restore(saved,c).run!;
  assert.deepEqual(loaded,r);
  loaded.outcome = 'lost';
  assert.equal(settle(loaded,profile,c),r.overflowCrystals);
  assert.equal(settle(loaded,profile,c),r.overflowCrystals);
  assert.equal(profile.wallet,r.overflowCrystals);
  Reflect.deleteProperty(saved.run!, 'overflowCrystals');
  assert.equal(restore(saved,c).run!.overflowCrystals,0);
});

test('满阶每晶回充0.4秒，优先七斩；冷却至多回到就绪，续局不重复回充', () => {
  for (const art of ['brush','seven']) {
    const r = start();
    r.level = c.rules.maxLevel;
    r.weapons[art] = 1;
    r.tick = 600;
    r.artReady = {brush:700, seven:700};
    r.xp = 2*c.rules.overflowXpPerCrystal + 7;
    const events: CombatEvent[] = [];
    advanceGrowth(r,c,events);
    assert.equal(c.rules.overflowChargeSeconds,.4);
    assert.equal(r.artReady[art],652);
    assert.equal(r.artReady[art==='seven'?'brush':'seven'],700);
    assert.deepEqual([events[0].chargedArt,events[0].amount,r.xp],[art,2,7]);
    const copy = restore(snapshot(r,newProfile(c)),c).run!;
    advanceGrowth(copy,c,[]);
    assert.deepEqual(copy,r);
    copy.xp += 3*c.rules.overflowXpPerCrystal;
    advanceGrowth(copy,c,[]);
    assert.equal(copy.artReady[art],copy.tick);
  }
});

test('载入一剑一节点的战斗保留战钟、体力与未消耗经验', () => {
  const run = start(55);
  run.tick = 420;
  run.hp = 81;
  run.xp = run.xpCollected = 7;
  const copy = restore(snapshot(run, newProfile(c))).run!;
  assert.deepEqual([copy.tick, copy.hp, copy.xp, copy.xpCollected, copy.level], [420,81,7,7,1]);
  assert.deepEqual(copy.weapons, { brush: 1 });
  assert.deepEqual(copy.offers, []);
});
