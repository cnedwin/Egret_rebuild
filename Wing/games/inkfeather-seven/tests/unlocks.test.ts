import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceGrowth, choose } from '../src/growth.ts';
import { moveHero } from '../src/movement.ts';
import { buyUnlock, canSelectCharacter, newProfile, newRun, report, restore, settle, snapshot } from '../src/state.ts';
import { content as c, start } from './fixture.ts';

test('雷谱需 4 晶，余额 3 或重复购买均不改账；读档、重看战报只领一次', () => {
  const p = newProfile(c), r = start();
  r.outcome = 'lost';
  const price = c.unlocks.find(item=>item.id==='chain-scroll')!.price;
  r.defeated = (price-1) * c.rules.antsPerCrystal;
  assert.equal(settle(r, p, c), price-1);
  assert.equal(buyUnlock(p, c, 'chain-scroll'), 'insufficient');
  assert.deepEqual(p.ownedUnlocks, []);
  assert.equal(p.wallet, price-1);
  const next = { ...r, id: 'one-crystal', defeated: c.rules.antsPerCrystal };
  settle(next, p, c);
  assert.equal(buyUnlock(p, c, 'chain-scroll'), 'purchased');
  assert.equal(buyUnlock(p, c, 'missing'), 'unknown');
  const copy = restore(snapshot(next, p));
  assert.equal(settle(copy.run!, copy.profile, c), 1);
  assert.equal(buyUnlock(copy.profile, c, 'chain-scroll'), 'owned');
  assert.deepEqual([copy.profile.wallet, copy.profile.lifetimeCrystalsSpent, copy.profile.lifetimeCrystalsEarned], [0, price, price]);
  assert.equal(report(copy.run, copy.profile).ownedUnlocks, 1);
});

test('四次兑换共 456 晶；两项起式同时生效，霁翎持羽镖奔跑到 7.8 米/秒', () => {
  const p = newProfile(c), r = start();
  const total = c.unlocks.reduce((sum,item)=>sum+item.price,0);
  r.outcome = 'lost'; r.defeated = total * c.rules.antsPerCrystal;
  settle(r, p, c);
  assert.ok(c.unlocks.every(item=>Number.isInteger(item.price) && item.price>0));
  assert.equal(canSelectCharacter(p, c, 'jiling'), false);
  assert.equal(canSelectCharacter(p, c, 'moyu'), true);
  assert.equal(canSelectCharacter(p, c, 'toString'), false);
  const existing = newRun(c, 77, 'existing', 'mobile', p);
  const before = snapshot(existing, p).run;
  for (const item of c.unlocks) {
    const before = p.wallet;
    assert.equal(buyUnlock(p, c, item.id), 'purchased');
    assert.equal(p.wallet, before-item.price);
  }
  assert.equal(p.wallet, 0);
  assert.equal(p.lifetimeCrystalsEarned, p.wallet + p.lifetimeCrystalsSpent);
  assert.equal(canSelectCharacter(p, c, 'jiling'), true);
  p.selectedCharacter = 'jiling';
  const activeSave = restore(snapshot(existing, p));
  assert.deepEqual(activeSave.run, before);
  const hero = newRun(c, 77, 'jiling-first', 'desktop', activeSave.profile);
  const character = c.characters[p.selectedCharacter];
  const starters = c.unlocks.filter(item=>item.kind==='passive').map(item=>c.passives[item.target]);
  const expectedHp = character.hp+starters.filter(item=>item.effect==='health').reduce((sum,item)=>sum+item.amount,0);
  assert.deepEqual(hero.weapons, { [character.weapon]: 1 });
  assert.deepEqual(hero.passives, Object.fromEntries(starters.map(item=>[item.id,1])));
  assert.deepEqual([hero.characterId, hero.hp, hero.maxHp, hero.unlocks.length], [character.id, expectedHp, expectedHp, c.unlocks.length]);
  for (let i = 0; i < 16; i++) { hero.tick++; moveHero(hero, c, { x: 0, z: 1 }, []); }
  assert.ok(Math.abs(hero.vz - character.speed) < 1e-8);
  assert.equal(report(hero, p).ownedUnlocks, c.unlocks.length);
  assert.equal(report(hero, p).characterId, 'jiling');
  const loaded = restore(snapshot(hero, p));
  assert.deepEqual(loaded.run, hero);
  assert.deepEqual(loaded.profile, p);
});

test('雷谱只为新出战开牌，实抽到青雷可学入第二节点', () => {
  const p = newProfile(c), before = newRun(c, 13, 'before', 'mobile', p);
  p.lifetimeCrystalsEarned = p.wallet = 18;
  buyUnlock(p, c, 'chain-scroll');
  const after = newRun(c, 13, 'after', 'mobile', p);
  let dealt = false;
  for (let seed = 1; seed <= 128; seed++) {
    const old = structuredClone(before), fresh = structuredClone(after);
    for (const run of [old, fresh]) { run.deckSeed = seed; run.xp = 8; advanceGrowth(run, c, []); }
    assert.ok(!old.offers.includes('chain'));
    if (!fresh.offers.includes('chain')) continue;
    assert.ok(choose(fresh, c, 'chain'));
    assert.deepEqual(fresh.weapons, { brush: 1, chain: 1 });
    dealt = true;
    break;
  }
  assert.ok(dealt);
});

test('续局保留待选手牌、原凭据和余额，已结算的出战编号不能再领奖', () => {
  const r = start(18), p = newProfile(c);
  r.xp = 8; advanceGrowth(r, c, []);
  r.tick = 6030;
  const prior = { ...r, id: 'prior', defeated: 54, outcome: 'lost' as const };
  settle(prior, p, c);
  const copy = restore(snapshot(r,p));
  assert.deepEqual(copy.run, r);
  assert.deepEqual(copy.profile, p);
  assert.equal(settle(prior, copy.profile, c), 3);
  assert.equal(copy.profile.wallet, 3);
});
