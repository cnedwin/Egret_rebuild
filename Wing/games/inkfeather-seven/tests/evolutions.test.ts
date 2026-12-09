import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceGrowth, choose, evolutionProgress, xpNeeded } from '../src/growth.ts';
import { newProfile, report, restore, snapshot, type Run } from '../src/state.ts';
import { content as c, start } from './fixture.ts';

const weaponCap = c.weaponRanks.at(-1)!.rank;
function deal(r: Run) {
  r.xp = xpNeeded(r, c);
  advanceGrowth(r, c, []);
}

for (const recipe of Object.values(c.evolutions)) {
  const {id, main, support, passive} = recipe;
  test(id + ' · 主辅强化任缺一阶都不能领取，齐备时原位合笔', () => {
    assert.ok(c.weapons[main] && c.weapons[support] && c.passives[passive]);
    assert.notEqual(main,support);
    const r = start();
    r.unlocks = c.unlocks.filter(item => item.kind === 'weapon').map(item => item.id);
    r.weapons = { [main]: weaponCap, [support]: weaponCap };
    r.passives[passive] = c.passives[passive].maxRank;
    for (const key of [main, support, passive]) {
      const ranks = key === passive ? r.passives : r.weapons;
      ranks[key]--;
      const parts = evolutionProgress(r, c, recipe);
      assert.deepEqual(parts.filter(p => p.rank < p.required).map(p => p.id), [key]);
      r.offers = [id];
      assert.equal(choose(r, c, id), false);
      r.offers = [];
      deal(r);
      assert.ok(!r.offers.includes(id));
      r.offers = [];
      ranks[key]++;
    }
    deal(r);
    assert.equal(r.offers.length, c.rules.pickCount);
    assert.equal(new Set(r.offers).size, c.rules.pickCount);
    assert.ok(r.offers.includes(id));
    const restored = restore(snapshot(r, newProfile(c))).run!;
    assert.deepEqual(restored.offers, r.offers);
    assert.ok(choose(restored, c, id));
    assert.deepEqual(restored.weapons, { [main]: weaponCap, [support]: weaponCap });
    assert.deepEqual(restored.evolutions, { [main]: id });
    assert.equal(report(restored, newProfile(c)).evolvedWeapons, 1);
    assert.equal(report(restored, newProfile(c)).occupiedNodes, 2);
    restored.offers = [id];
    assert.equal(choose(restored, c, id), false);
    restored.offers = [];
    deal(restored);
    assert.ok(!restored.offers.includes(id));
  });
}

test('未解锁雷谱时，主笔或辅笔都显示封存且不能合笔', () => {
  let lockedMain = false, lockedSupport = false;
  for (const recipe of Object.values(c.evolutions)) {
    const required = [recipe.main,recipe.support].filter(id => c.weapons[id].unlock);
    if (!required.length) continue;
    lockedMain ||= required.includes(recipe.main);
    lockedSupport ||= required.includes(recipe.support);
    const r = start();
    r.weapons = { [recipe.main]: weaponCap, [recipe.support]: weaponCap };
    r.passives[recipe.passive] = c.passives[recipe.passive].maxRank;
    assert.deepEqual(evolutionProgress(r, c, recipe).filter(p => p.locked).map(p => p.id), required);
    deal(r);
    assert.ok(!r.offers.includes(recipe.id));
  }
  assert.ok(lockedMain && lockedSupport);
});

test('新满阶配方优先入牌，已进化的辅笔照常按原武器计算', () => {
  const r = start();
  r.weapons = { brush: weaponCap, dart: weaponCap, gust: weaponCap, vortex: 1, seven: 1 };
  r.passives = { bone: c.passives.bone.maxRank, return: c.passives.return.maxRank - 1 };
  r.offers = ['return'];
  r.xp = xpNeeded(r, c);
  assert.ok(choose(r, c, 'return'));
  assert.equal(r.offers[0], 'needle');
  assert.ok(r.offers.some(id => id === 'vortex' || id === 'seven'));
  const skipped = r.offers.find(id => id === 'seven' || id === 'vortex')!;
  assert.ok(choose(r, c, skipped));
  const loaded = restore(snapshot(r, newProfile(c))).run!;
  deal(loaded);
  assert.equal(loaded.offers[0], 'needle');
  assert.ok(choose(loaded, c, 'needle'));
  deal(loaded);
  assert.ok(choose(loaded, c, 'twinbank'));
  assert.deepEqual(loaded.evolutions, { dart: 'needle', brush: 'twinbank' });
  assert.equal(report(loaded, newProfile(c)).occupiedNodes, 5);
});

test('保存当前手牌后续局，下一次升级通过现有装备获得合笔', () => {
  const r = start();
  r.weapons = { brush: weaponCap, dart: weaponCap };
  r.passives.bone = c.passives.bone.maxRank;
  r.offers = ['light', 'gust', 'guard'];
  const loaded = restore(snapshot(r, newProfile(c))).run!;
  assert.deepEqual(loaded.offers, r.offers);
  assert.deepEqual(loaded.evolutions, {});
  assert.equal(report(loaded, newProfile(c)).evolvedWeapons, 0);
  assert.ok(choose(loaded, c, 'guard'));
  deal(loaded);
  assert.ok(choose(loaded, c, 'twinbank'));
});
