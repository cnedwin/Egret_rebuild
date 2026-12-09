import test from 'node:test';
import assert from 'node:assert/strict';
import { pickArt, steer } from '../src/autoplay.ts';
import { forExpedition } from '../src/content.ts';
import { choose } from '../src/growth.ts';
import { step } from '../src/rules.ts';
import { buyUnlock, newProfile, newRun, settle, type Run } from '../src/state.ts';
import { content as catalog, start } from './fixture.ts';

test('过了开场演示，入门间隔 0.55 秒再看局面，熟练间隔 0.18 秒', () => {
  for (const [policy, seconds] of [['casual', .55], ['strong', .18]] as const) {
    const r = start();
    r.tick = 3 * catalog.rules.ticksPerSecond;
    steer(r, catalog, policy);
    assert.equal(r.pilot!.next - r.tick, Math.round(seconds * catalog.rules.ticksPerSecond));
  }
});

test('试玩在合法合笔、补血和新武器同手时先确认合笔', () => {
  const r = start();
  r.weapons = { brush: 4, dart: 4 };
  r.passives.bone = 3;
  r.hp = 40;
  r.offers = ['guard', 'vortex', 'twinbank'];
  assert.ok(choose(structuredClone(r), catalog, 'twinbank'));
  assert.equal(pickArt(r, catalog, 'strong'), 'twinbank');
  assert.equal(pickArt(r, catalog, 'casual'), 'twinbank');
});

for (const {id:map} of catalog.maps) for (const tier of ['mobile', 'desktop'] as Run['crowdTier'][]) {
  test(map + ' ' + tier + ' 普通首局从一把剑出发，真实选牌进化，战场施放成品后打赢', t => {
    const c = forExpedition(catalog, map, 'normal');
    const profile = newProfile(catalog);
    profile.selectedMapId = map;
    const r = newRun(c, 1, 'showcase-' + map + '-' + tier, tier, profile);
    assert.deepEqual(r.unlocks, []);
    assert.deepEqual(r.weapons, { brush: 1 });
    const elected = new Set<string>(), used = new Set<string>();
    const bosses = new Map<number, { kind: string; recoveryEnds: number }>();
    const punished = new Set<string>();
    let firstAt = 0, sevens = 0;
    while (r.outcome === 'playing' && r.tick < 465 * c.rules.ticksPerSecond) {
      const action = steer(r, c);
      const recipe = action.pick && c.evolutions[action.pick];
      if (recipe) {
        assert.ok(r.offers.includes(recipe.id));
        assert.ok(r.xpCollected >= c.rules.xpBase);
      }
      const events = step(r, c, action);
      sevens += events.filter(e => e.kind === 'seven').length;
      if (recipe) {
        elected.add(recipe.id);
        assert.equal(r.evolutions[recipe.main], recipe.id);
        firstAt ||= r.tick;
      }
      for (const [index, event] of events.entries()) {
        const returnHit = event.kind === 'returnSlash' && events[index + 1]?.kind === 'hit';
        if (event.evolution && (returnHit || event.kind === 'dartPierce')) used.add(event.evolution);
        if (event.kind === 'boss' && event.bossKind)
          bosses.set(event.id, {kind:event.bossKind, recoveryEnds:0});
        const target = bosses.get(event.id);
        if (target && event.kind === 'bossRecover') target.recoveryEnds = r.tick + event.amount;
        if (target && event.kind === 'hit' && r.tick < target.recoveryEnds) punished.add(target.kind);
      }
    }
    assert.equal(r.outcome, 'won');
    assert.equal(r.bossKills, c.bosses.length);
    assert.deepEqual([...punished].sort(), c.bosses.map(row=>row.id).sort());
    assert.ok([...used].some(id => elected.has(id)));
    assert.ok(sevens > 0 && r.glideMeters > 0 && r.dashCount >= 2);
    const reward = settle(r, profile, c);
    const heroPlan=structuredClone(profile);
    assert.equal(buyUnlock(heroPlan,c,'jiling-contract'),'purchased');
    assert.equal(buyUnlock(heroPlan,c,'guard-start'),'insufficient');
    for(const id of ['chain-scroll','draw-start']) assert.equal(buyUnlock(profile,c,id),'purchased');
    const contract = c.unlocks.find(row => row.id === 'jiling-contract')!;
    const canRecruit = profile.wallet >= contract.price;
    assert.equal(buyUnlock(profile,c,contract.id),canRecruit ? 'purchased' : 'insufficient');
    if (canRecruit) assert.equal(buyUnlock(profile,c,'guard-start'),'insufficient');
    assert.equal(profile.wallet, reward - profile.lifetimeCrystalsSpent);
    t.diagnostic(JSON.stringify({ map, tier, evolved: [...elected], used: [...used],
      firstAt: firstAt / c.rules.ticksPerSecond, endedAt: r.tick / c.rules.ticksPerSecond,
      hitDuringRecovery: [...punished] }));
  });
}
