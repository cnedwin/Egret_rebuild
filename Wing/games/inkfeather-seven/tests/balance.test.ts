import test from 'node:test';
import assert from 'node:assert/strict';
import { steer } from '../src/autoplay.ts';
import type { PilotPolicy as Policy } from '../src/state.ts';
import { simulate, simulateGroup } from './balance-runs.ts';
import { availableParallelism } from 'node:os';
import { step } from '../src/rules.ts';
import { newProfile, settle } from '../src/state.ts';
import { content as catalog, start } from './fixture.ts';
const median = (values: number[]) => {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

type Difficulty = string;
type Records = ReturnType<typeof simulate>;
const policies:Policy[] = ['strong','casual'];
const islands=catalog.maps.map(map=>map.id);
const heroes=Object.keys(catalog.characters);
const difficulties=catalog.difficulties.map(d=>d.id);
const seeds=Array.from({length:12},(_,i)=>i+1);

function assess(t:import('node:test').TestContext, records:Records, mapId:string,
  character:string, difficulty:Difficulty, policy:Policy){
  const victories=records.filter(v=>v.win);
  const wins=victories.length;
  const near = catalog.waves.map((_, minute) => median(records.flatMap(r => r.depth[minute])));
  const density = catalog.waves.map((_, minute) => median(records.map(r => r.arrivals[minute])));
  const crystals = median(victories.map(r => r.reward));
  const duel = median(victories.map(r => r.seconds - catalog.boss.second));
  const endLevel = median(victories.map(r => r.level));
  t.diagnostic('balance ' + JSON.stringify({
    mapId, difficulty, character, policy, runs: records.length, wins: wins / records.length, minutes: median(records.map(r => r.seconds)) / 60,
    duelSeconds: duel, crystals, medianDefeated: median(records.map(r => r.defeated)), nearbyByMinute: near,
    endLevel, xpCollected: median(victories.map(r => r.xp)), firstUpgradeAt: median(victories.map(r => r.firstUpgradeAt)),
    lastGrowthBySevenMinutes: median(victories.map(r => r.lateGrowth.at(-1) ?? 0)),
    lateCharges: median(victories.map(r => r.lateCharges.length)),
    overflowCrystals: median(victories.map(r => r.overflowCrystals)),
    arrivalsByMinute: density, peak: Math.max(...records.map(r => r.peak)),
    bossDefeatSeconds: catalog.bosses.map(b => median(victories.flatMap(r =>
      r.deaths.filter(d => d.kind === b.id).map(d => d.tick / catalog.rules.ticksPerSecond)))),
    losses: records.filter(r => !r.win).map(r => ({ seed: r.seed, cause: r.cause, second: r.seconds }))
  }));

  if(difficulty==='dense' && policy==='strong')
    assert.ok(wins>0,mapId+' / '+character+' must have a dense-ink victory');
  if(difficulty!=='normal') return wins;
  assert.ok(endLevel >= 18 && endLevel <= 30);
  assert.ok(crystals >= 48);
  if (policy === 'strong') {
    assert.ok(wins >= 9 && wins <= 12);
    assert.ok(duel >= 8 && duel <= 35);
    assert.ok(density.at(-2)! + density.at(-1)! >= (density[0] + density[1]) * 2);
    assert.ok(near.at(-2)! + near.at(-1)! > near[0] + near[1]);
  }
  else
    assert.ok(wins >= 2 && wins <= 7);
  return wins;
}

test('双岛十二种出征配置、两种长按滑翔走法（落地松键再按）的整局平衡',async t=>{
  const earnedProfile = newProfile(catalog);
  const first = start(1);
  while (first.outcome === 'playing' && first.tick < (catalog.boss.second+120) * catalog.rules.ticksPerSecond)
    step(first, catalog, steer(first, catalog));
  assert.equal(first.outcome, 'won');
  assert.ok(settle(first, earnedProfile, catalog) >= 48);

  const journey=(mapId:string,character:string,difficulty:Difficulty,policy:Policy,seeds:number[]) =>
    simulate({mapId,character,difficulty,policy,seeds,earnedProfile});
  if(process.env.INKFEATHER_FULL_BALANCE==='1'){
    const totals = Object.fromEntries(difficulties.map(id=>[id,0]));
    const configurations = islands.flatMap(mapId => heroes.flatMap(character =>
      difficulties.flatMap(difficulty => policies.map(policy => ({mapId,character,difficulty,policy})))));
    const concurrency = Math.min(12, availableParallelism());
    for (let i = 0; i < configurations.length; i += concurrency) {
      const groups = configurations.slice(i,i+concurrency);
      const results = await Promise.allSettled(groups.map(config => simulateGroup({...config,seeds,earnedProfile})));
      for (const [j,config] of groups.entries()) {
        const {mapId,character,difficulty,policy} = config;
        await t.test([mapId,character,difficulty,policy].join(' / '),group => {
          const result = results[j];
          if (result.status === 'rejected') throw result.reason;
          totals[difficulty] += assess(group,result.value,mapId,character,difficulty,policy);
        });
      }
    }
    assert.ok(totals.light>=totals.normal && totals.normal>=totals.dense && totals.dense>0);
    return;
  }
  // Rotate the four starting loadouts evenly, keeping the seed and loadout
  // identical for each pair of policies. All battles run to a real outcome.
  const totals={strong:0,casual:0};
  for(const policy of policies){
    const records:Records=[];
    for(const [i,map] of islands.entries()) for(const [j,hero] of heroes.entries()){
      const group=seeds.filter(seed=>(seed-1)%(islands.length*heroes.length)===heroes.length*i+j);
      records.push(...journey(map,hero,'normal',policy,group));
    }
    assert.deepEqual(records.map(r=>r.seed).sort((a,b)=>a-b),seeds);
    totals[policy]=assess(t,records,islands.join('/'),heroes.join('/'),'normal',policy);
  }
  assert.ok(totals.strong>totals.casual);
  const victories=Object.fromEntries(difficulties.map(id=>[id,0]));
  for(const difficulty of difficulties.filter(id=>id!==catalog.normal.id)) for(const map of islands) for(const hero of heroes){
    const [result]=journey(map,hero,difficulty,'strong',[1]);
    victories[difficulty]+=Number(result.win);
  }
  assert.ok(victories.light>=victories.dense && victories.dense>0);
});

test('同一普通局录摇杆、羽闪、展翅，人工回放逐步复现出招、受伤、种子和结局', () => {
  const c = catalog;
  const automated = start(1);
  const replay = start(1);
  while (automated.outcome === 'playing' && automated.tick < (c.boss.second+120)*c.rules.ticksPerSecond) {
    const command = { ...steer(automated, c) };
    const expected = step(automated, c, command);
    const actual = step(replay, c, command);
    assert.deepEqual(actual, expected);
  }
  const { pilot: reactionMemory, ...combat } = automated;
  assert.ok(reactionMemory);
  assert.equal(combat.outcome, 'won');
  assert.equal(combat.bossSpawnTicks[c.boss.id], c.boss.second*c.rules.ticksPerSecond);
  assert.ok(combat.dashCount >= 2 && combat.glideMeters > 0);
  assert.deepEqual(replay, combat);
});
