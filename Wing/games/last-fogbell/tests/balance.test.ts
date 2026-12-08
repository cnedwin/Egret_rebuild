import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { demoInput, demoBlueprint, demoKit } from '../src/autoplay.ts';
import { content, loadData } from '../src/data.ts';
import { restoreSave, startRun, step } from '../src/rules.ts';
import { createState, type GameState, type Input } from '../src/state.ts';
import { installHeart, installPlan, selectFieldKit, updateRoutes } from '../src/sim/workbench.ts';

const tables = JSON.parse(readFileSync(new URL('../tables.json', import.meta.url), 'utf8'));
loadData({table: (key, fallback) => tables[key]?.rows ?? fallback});
const seeds = Array.from({length: 12}, (_, i) => i + 1);

function median(values: number[]) {
  assert.ok(values.length);
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

function auditReceipt(s: GameState, before: Record<string, number>) {
  const receipt = s.lastReceipt!;
  assert.equal(receipt.runId, s.runId);
  assert.equal(receipt.outcome, s.outcome);
  const counts: Record<string, number> = {};
  const kept = new Set(s.lastManifest.map(item => item.id));
  for (const item of s.lastManifest) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
  assert.equal(kept.size, s.lastManifest.length);
  assert.deepEqual(receipt.warehouseDelta, counts);
  assert.equal(s.lastRecoveredGrams, s.lastManifest.reduce((n, item) => n + item.grams, 0));
  for (const {id} of content.loot) {
    assert.equal(s.warehouse[id] ?? 0, (before[id] ?? 0) + (counts[id] ?? 0), id);
  }
  if (s.outcome === 'lost') {
    assert.equal(receipt.paidItems.length, 0);
    assert.ok(s.lastManifest.length <= 1);
    assert.ok(s.lastManifest.every(item => item.id === receipt.insuredId));
  } else {
    const ferry = content.exits.find(e => e.id === receipt.exitId)!;
    assert.equal(receipt.paidItems.length, ferry.quantity);
    assert.ok(receipt.paidItems.every(item => item.kind === ferry.fee && !kept.has(item.id)));
  }
}

test('固定十二种子在各区以初始拨针器出勤，每区成功五至九局且净货与归舱时间达标', t => {
  const allWinningSeconds: number[] = [];
  const encounters = new Map<string, {district: string; seed: number; result: string}>();
  const targets = content.maps.map(map => ({
    district:map.id,
    start:Math.min(...content.exits.filter(exit=>exit.district===map.id).map(exit=>exit.start)),
    end:map.seconds
  }));
  for (const {district, start, end} of targets) {
    const results = seeds.map(seed => {
      const s = createState();
      // 对照组只具备该区通航前置，不配发任何仓储货、额外弹药或非必需改造。
      for (const map of content.maps) {
        if (map.requireUpgrade) s.installedUpgradeIds.push(map.requireUpgrade);
        if (map.requireWin) s.districtWins[map.requireWin] = 1;
        if (map.id === district) break;
      }
      updateRoutes(s);
      assert.ok(selectFieldKit(s, district, content.weapons[0].id));
      startRun(s, seed);
      const confronted = new Set<string>();
      while (s.active) {
        const events = step(s, demoInput(s, {markNorth:false,seekBenchParts:true}));
        for (const e of events) {
          if (e.id && (e.type === 'call' || e.type === 'tell')) confronted.add(e.id);
        }
      }
      if (s.outcome === 'won') {
        for (const guard of s.guards) {
          if (!encounters.has(guard.kind) && (guard.hp === 0 || confronted.has(guard.id))) {
            encounters.set(guard.kind, {district, seed, result: guard.hp === 0 ? 'defeated' : 'escaped'});
          }
        }
      }
      auditReceipt(s, {});
      return {seed, won: s.outcome === 'won', reason: s.reason, seconds: s.elapsed,
        grams: s.lastRecoveredGrams, items: s.lastManifest.length};
    });
    const won = results.filter(row => row.won);
    const lost = results.filter(row => !row.won);
    const grams = median(won.map(row => row.grams));
    const items = median(won.map(row => row.items));
    const seconds = won.map(row => row.seconds);
    allWinningSeconds.push(...seconds);
    t.diagnostic('slice ' + JSON.stringify({district, runs: seeds.length, wins: won.length, losses: lost.length,
      medianWinSeconds: median(seconds), medianNetGrams: grams, medianNetItems: items,
      lossesBySeed: lost.map(row => [row.seed, row.reason, Math.round(row.seconds)])}));
    assert.ok(won.length >= 5 && won.length <= 9, district + ' wins ' + won.length);
    assert.ok(seconds.every(value => value >= start && value <= end), district);
    assert.ok(grams >= 1200 && grams <= 5500, district + ' grams ' + grams);
    assert.ok(items >= 3 && items <= 8, district + ' items ' + items);
  }
  const overall = median(allWinningSeconds);
  t.diagnostic('slice ' + JSON.stringify({districts: 3, medianWinSeconds: overall,
    encounters: Object.fromEntries(encounters)}));
  assert.ok(overall >= 510 && overall <= 645);
  assert.deepEqual([...encounters.keys()].sort(), content.enemies.map(row => row.id).sort());
});

function playCampaignSortie(s: GameState, strong: boolean) {
  let nextDecision = 0;
  let readingUntil = 0;
  let held: Input = {};
  while (s.active) {
    if (s.elapsed < readingUntil) {
      step(s, {});
      continue;
    }
    let input = held;
    if (strong || s.elapsed + 1e-8 >= nextDecision) {
      input = demoInput(s, {markNorth:strong});
      if (!strong && s.magazineRounds > 0) delete input.reload;
      held = {moveX: input.moveX, moveZ: input.moveZ, aimX: input.aimX, aimZ: input.aimZ};
      nextDecision = s.elapsed + .25;
    }
    const events = step(s, input);
    if (!strong && events.some(e => e.type === 'opened' || e.type === 'take')) {
      readingUntil = s.elapsed + 1.8;
      held = {};
    }
  }
}

test('两种策略从十二份空档连续出勤，台架实际扣料且十五局内可经三城把母摆装回钟架', t => {
  const winRates: number[] = [];
  for (const policy of ['strong', 'casual']) {
    const strong = policy === 'strong';
    const completionRuns: (number | null)[] = [];
    const benchSpend: Record<string, number> = {};
    let earlyBenches = 0, sorties = 0, wins = 0, seconds = 0;
    for (const seed of seeds) {
      let s = createState();
      const visited = new Set<string>();
      for (let n = 0; n < 15 && !s.heartInstalled; n++) {
        const kit = demoKit(s);
        assert.ok(selectFieldKit(s, kit.district, strong ? kit.weapon : 'pin'));
        startRun(s, seed + n);
        visited.add(s.currentDistrictId);
        const previous = {...s.warehouse};
        playCampaignSortie(s, strong);
        auditReceipt(s, previous);
        sorties++;
        wins += Number(s.outcome === 'won');
        seconds += s.elapsed;
        for (let i = 0; i < 2; i++) {
          const plan = demoBlueprint(s);
          if (!plan) break;
          const stock = {...s.warehouse};
          assert.ok(installPlan(s, plan.id));
          for (const [kind, cost] of Object.entries(plan.cost)) {
            assert.equal(stock[kind] - s.warehouse[kind], cost);
            if (plan.group === 'bench') benchSpend[kind] = (benchSpend[kind] ?? 0) + cost;
          }
          if (plan.id === 'bench2' && s.record.wins <= 3) earlyBenches++;
        }
        if (installHeart(s)) {
          assert.deepEqual([...visited], content.maps.map(map=>map.id));
          assert.equal(s.warehouse.heart, 0);
          assert.equal(s.stockItems.some(item => item.kind === 'heart'), false);
        }
        const resumed = createState();
        assert.ok(restoreSave(resumed, JSON.parse(JSON.stringify(s))));
        assert.deepEqual(resumed, s);
        s = resumed;
      }
      completionRuns.push(s.heartInstalled ? s.record.runs : null);
    }
    const completed = completionRuns.filter(n => n !== null).length;
    const winsPerSortie = wins / sorties;
    winRates.push(winsPerSortie);
    t.diagnostic('balance ' + JSON.stringify({policy, runs: seeds.length, sorties, wins: winsPerSortie,
      minutes: seconds / (60 * sorties), earlyBenches, benchSpend, completed, completionRuns}));
    if (strong) {
      assert.ok(earlyBenches >= 8, 'early benches ' + earlyBenches);
      assert.ok(completed >= 8, 'restored clocks ' + completed);
    }
  }
  assert.ok(winRates[0] > winRates[1], 'sortie win rates ' + winRates.join(' / '));
});
