import assert from 'node:assert/strict';
import { Worker, parentPort, workerData } from 'node:worker_threads';
import { steer } from '../src/autoplay.ts';
import type { PilotPolicy as Policy } from '../src/state.ts';
import { forExpedition } from '../src/content.ts';
import { step } from '../src/rules.ts';
import { buyUnlock, newProfile, type Profile, newRun, settle, restore, snapshot } from '../src/state.ts';
import { content as catalog } from './fixture.ts';

interface Batch {
  mapId:string; difficulty:string; character:string; policy:Policy; seeds:number[]; earnedProfile:Profile;
}
export function simulate({mapId,difficulty,character,policy,seeds,earnedProfile}:Batch) {
  const c = forExpedition(catalog, mapId, difficulty);
  const profile = newProfile(catalog);
  const unlock = c.characters[character].unlock;
  if (unlock) {
    Object.assign(profile, structuredClone(earnedProfile));
    assert.equal(buyUnlock(profile, c, unlock), 'purchased');
  }
  profile.selectedCharacter = character;
  profile.selectedMapId = mapId;
  profile.selectedDifficultyId = difficulty;
  const records = [];
  const openingWallet = profile.wallet;
  for (const seed of seeds) {
    let run = newRun(c, seed, [mapId, difficulty, character, policy, seed].join('-'), 'mobile', profile);
    assert.deepEqual([run.mapId, run.difficultyId], [mapId, difficulty]);
    assert.deepEqual([run.characterId, run.hp, run.weapons[c.characters[character].weapon]],
      [character, c.characters[character].hp, 1]);
    const spawns: {kind:string; tick:number}[] = [], deaths: {kind:string; tick:number}[] = [];
    const bossIds = new Map<number, string>();
    const arrivals = c.waves.map(() => 0), depth = c.waves.map(() => [] as number[]);
    let firstUpgradeAt = 0, sevens = 0, resumed = false;
    const lateGrowth: number[] = [], lateCharges: number[] = [];
    while (run.outcome === 'playing' && run.tick < (c.boss.second+120) * c.rules.ticksPerSecond) {
      const before = run.enemies.length + run.defeated, tick = run.tick, level = run.level;
      const events = step(run, c, steer(run, c, policy));
      const second = run.tick / c.rules.ticksPerSecond;
      if (second >= 300 && second <= c.boss.second &&
          (run.level > level || events.some(e => e.kind === 'inkCrystal'))) lateGrowth.push(second);
      if (second >= 300 && second < c.boss.second && events.some(e => e.kind === 'inkCrystal' && e.chargedArt))
        lateCharges.push(second);
      arrivals[run.nextTide] += run.enemies.length + run.defeated - before -
        events.filter(e => e.kind === 'boss' || e.kind === 'elite').length;
      if (tick !== run.tick && run.tick % c.rules.ticksPerSecond === 0 && run.bossSpawnTicks[c.boss.id] === undefined)
        depth[run.nextTide].push(run.enemies.filter(e => (e.x-run.x)**2 + (e.z-run.z)**2 < 64).length);
      if (seed === 1 && !resumed && run.tick >= 10 * c.rules.ticksPerSecond) {
        const read = restore(JSON.parse(JSON.stringify(snapshot(run, profile))));
        assert.deepEqual(read.profile, profile);
        assert.deepEqual(read.run, run);
        run = read.run!;
        resumed = true;
      }
      if (!firstUpgradeAt && run.level > 1) firstUpgradeAt = run.tick / c.rules.ticksPerSecond;
      if (events.some(e => e.kind === 'seven')) sevens++;
      for (const e of events) {
        if (e.kind === 'boss' && e.bossKind) {
          bossIds.set(e.id, e.bossKind);
          spawns.push({kind: e.bossKind, tick: run.tick});
        }
        if (e.kind === 'kill' && bossIds.has(e.id)) deaths.push({kind: bossIds.get(e.id)!, tick: run.tick});
      }
    }
    const bosses = run.enemies.filter(e => bossIds.has(e.id)).map(e => ({
      kind: e.kind, hp: e.hp, distance: Math.hypot(e.x - run.x, e.z - run.z)
    }));
    assert.notEqual(run.outcome, 'playing', 'unfinished ' + JSON.stringify({
      mapId, difficulty, character, policy, seed, x: run.x, z: run.z, hp: run.hp, weapons: run.weapons, bosses
    }));
    const reward = settle(run, profile, c);
    if (seed === 1) {
      assert.ok(resumed);
      const reloaded = restore(snapshot(run, profile));
      assert.equal(settle(reloaded.run!, reloaded.profile, c), reward);
      assert.equal(reloaded.profile.wallet, profile.wallet);
    }
    const ordinary = run.defeated - run.eliteKills - run.bossKills;
    const base = Math.floor(ordinary / c.rules.antsPerCrystal) + run.bossKills * c.rules.bossCrystals +
      run.eliteKills * c.rules.eliteCrystals + (run.outcome === 'won' ? c.rules.victoryCrystals : 0);
    assert.equal(reward, Math.floor(base * c.normal.reward) + run.overflowCrystals);
    const seconds = run.tick / c.rules.ticksPerSecond;
    if (run.outcome === 'won') {
      assert.equal(run.bossSpawnTicks[c.boss.id], c.boss.second*c.rules.ticksPerSecond);
      assert.deepEqual(spawns, c.bosses.map(row => ({kind:row.id, tick:Math.round(row.second*c.rules.ticksPerSecond)})));
      assert.equal(run.bossKills, deaths.length);
      assert.equal(deaths.at(-1)?.kind, c.boss.id);
      assert.ok(seconds >= c.boss.second && seconds <= c.boss.second + (difficulty === catalog.normal.id ? 45 : 120));
      assert.ok(run.weaponDamage >= c.abyss.hp * c.normal.hp);
      if (difficulty === catalog.normal.id) assert.ok(firstUpgradeAt > 0 && firstUpgradeAt <= 25);
    }
    if (mapId === catalog.map.id && difficulty === catalog.normal.id && character === catalog.hero.id && policy === 'strong' && seed === 1) {
      assert.equal(run.outcome, 'won');
      assert.equal(run.bossKills, c.bosses.length);
      assert.equal(Object.keys(run.weapons).length, c.wingNodes.length);
      assert.ok(sevens > 0 && run.incomingDamage > 0);
      assert.ok(lateCharges.length >= 2, 'ordinary pilot recharges repeatedly between minutes five and seven');
    }
    records.push({ seed, deaths, win: run.outcome === 'won', seconds, reward, arrivals, depth,
      level: run.level, xp: run.xpCollected, firstUpgradeAt, peak: run.peakHordeSize, lateGrowth, lateCharges, overflowCrystals: run.overflowCrystals,
      defeated: run.defeated, cause: run.outcome === 'lost' ? run.lastCause : '' });
  }
  assert.equal(profile.wallet - openingWallet, records.reduce((sum, r) => sum + r.reward, 0));
  assert.equal(profile.wallet + profile.lifetimeCrystalsSpent, profile.lifetimeCrystalsEarned);
  return records;
}

/** Full-matrix configurations have independent profiles. Keep Node workers out of daily smoke tests. */
export function simulateGroup(batch: Batch): Promise<ReturnType<typeof simulate>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {workerData: {balance: batch}});
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => { if (code !== 0) reject(Error('Balance worker exited with ' + code)); });
  });
}
if (parentPort && workerData?.balance) parentPort.postMessage(simulate(workerData.balance));
