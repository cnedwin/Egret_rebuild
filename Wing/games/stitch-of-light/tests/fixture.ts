import assert from 'node:assert/strict';
import { bestStarsTotal } from '../src/ratings.ts';
import { readFileSync } from 'node:fs';
import { bossMoveOf, content, loadTables, gridQuery } from '../src/data.ts';
import { emptyState, startRun, currentLevel, restore, snapshot, type GameState } from '../src/state.ts';
import { step, type Input } from '../src/rules.ts';
import { steer } from '../src/autoplay.ts';
const tables = JSON.parse(readFileSync(new URL('../tables.json', import.meta.url), 'utf8'));
loadTables(key => tables[key].rows);

export function fresh(hero = content.heroes[0].id) { return startRun(hero, emptyState()); }

export function advance(s: ReturnType<typeof fresh>, n: number, move = 0) { for (let i = 0; i < n; i++)
  step(s, { move }); }

export function run(hero: string, seed: number) {
  const s = fresh(hero), intents = new Set<string>(), events = new Set<string>();
  let peakCombo = 0, minEnergy = s.player.energy, maxEnergy = minEnergy;
  const query = gridQuery(currentLevel(s));
  while (s.outcome === 'playing' && s.ticks < 60 * 45) {
    for (const e of step(s, steer(s, seed), query))
      events.add(e.type);
    for (const f of s.foes)
      intents.add(f.intent);
    minEnergy = Math.min(minEnergy, s.player.energy);
    maxEnergy = Math.max(maxEnergy, s.player.energy);
    peakCombo = Math.max(peakCombo, s.comboStep);
  }
  return { s, events, intents, peakCombo, minEnergy, maxEnergy };
}

function randomSource(seed:number) {
  let a = seed;
  return () => {
    a = (Math.imul(a,1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

function median(values:number[]) {
  if (!values.length) return null;
  const v = [...values].sort((a,b) => a-b), n = v.length;
  return (v[Math.floor((n-1)/2)] + v[Math.floor(n/2)]) / 2;
}

function loadFromSave(s: GameState) {
  const disk = JSON.parse(JSON.stringify(snapshot(s))), resumed = emptyState();
  assert.ok(restore(disk,resumed), s.levelId + '/' + s.outcome);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot(resumed))), disk);
  return resumed;
}

const policies = {
  skilled: {reactionMin:.10, reactionMax:.26, missMin:.08, missMax:.16, hesitate:0, explore:true},
  casual:  {reactionMin:.20, reactionMax:.40, missMin:.25, missMax:.40, hesitate:.20, explore:false}
};

function campaignControls(strategy: typeof policies.skilled, hidden: boolean, walkingPace: number,
  missDodge: number, random: () => number, travelRandom: () => number) {
  let due = Infinity, queued:Input | undefined, dodgeHeld = false;
  // A jump prompted by a wind vent needs time to react; planned platform jumps do not.
  let jumpDue = Infinity, drop = false;
  return (s: GameState): Input => {
    const read = steer(s,1,hidden);
    const action:Input = {...read, light:false, heavy:false, dodge:false, ultimate:false};
    const nearWind = currentLevel(s).vents?.some(v => Math.abs(v.x - s.player.x) < 70 && Math.abs(v.y - s.player.y) < 10);
    if (nearWind && read.jump && jumpDue === Infinity && !s.player.jumpHeld) {
      jumpDue = s.elapsed + strategy.reactionMin + travelRandom()*(strategy.reactionMax-strategy.reactionMin);
      drop = !!read.down;
    }
    if (nearWind || jumpDue < Infinity) action.jump = s.elapsed >= jumpDue;
    if (s.elapsed >= jumpDue) {
      action.down = drop;
      jumpDue = Infinity;
    }
    const boss = s.boss, move = boss?.moveId && bossMoveOf(boss.moveId);
    const mark = boss?.marks?.[boss.strikeIndex];
    const inDanger = boss && move && (move.kind === 'close' ? Math.abs(s.player.x-mark!) > move.reach-12
      : mark !== undefined ? boss.marks!.some(x=> Math.abs(x-s.player.x)<=move.reach+12)
      : Math.abs(s.player.x-boss.x)<move.reach+24);
    const forewarned = boss?.intent === 'windup' && boss.clock <= strategy.reactionMax && inDanger
      && s.player.dodgeCooldown <= 0;
    const wantsDodge = forewarned || !!read.dodge;
    const dodgeEdge = wantsDodge && !dodgeHeld;
    dodgeHeld = wantsDodge;
    const evade = dodgeEdge && random() >= missDodge;
    if (evade || !queued && (read.light || read.heavy || read.ultimate)) {
      const delay = strategy.reactionMin + (strategy.reactionMax-strategy.reactionMin)*random();
      const hesitates = !evade && (read.light || read.heavy) && strategy.hesitate > 0 && random() < strategy.hesitate;
      due = s.elapsed + delay * (hesitates ? 2 : 1);
      queued = {move:0,light:!evade && read.light,heavy:!evade && read.heavy,ultimate:!evade && read.ultimate,dodge:evade};
    }
    if (queued && s.elapsed >= due) {
      Object.assign(action,queued,{move:action.move});
      queued=undefined;
    }
    // Only committed floor markers matter for this sidestep. After escaping a falling
    // plate hold the clear tile until it lands; running back too soon crosses the mark.
    if (boss && move && mark !== undefined && (boss.intent === 'windup' || boss.intent === 'active')) {
      if (move.kind === 'close') {
        const distance = mark-s.player.x;
        action.move = Math.abs(distance)>8 ? Math.sign(distance) : 0;
      } else if (move.kind === 'drop' || move.kind === 'register') {
        const distance = s.player.x-mark;
        action.move = Math.abs(distance)<move.reach+22 ? (Math.sign(distance) || s.player.facing) : 0;
      }
    }
    // Approach open ground at a walk. Commit to running jumps, docking and combat.
    if (s.player.grounded && !s.boss && !s.ridingMechanismId && !read.jump && !read.dodge
      && !s.foes.some(f => f.hp > 0 && Math.abs(f.x - s.player.x) < 165))
      action.move *= walkingPace;
    return action;
  };
}

export function playCampaign(policy: keyof typeof policies) {
  const strategy = policies[policy];
  const byHero = Object.fromEntries(content.heroes.map(h => [h.id,{wins:0, losses:0, completions:0}]));
  const byLevel = Object.fromEntries(content.levels.map(l => [l.id,{wins:0, losses:0, times:[] as number[], timeMet:0, damageMet:0, damage:[] as number[]}]));
  const minutes:number[] = [], stars:number[] = [], wicks:number[] = [];
  let wins = 0, losses = 0, ultimates = 0, checkpointLoads = 0, lossLoads = 0, retries = 0;
  for (let seed=1;seed<=12;seed++) {
    const random = randomSource(seed * 104729);
    let s = emptyState();
    const hero = content.heroes[(seed-1)%3];
    const missDodge = strategy.missMin + random()*(strategy.missMax-strategy.missMin);
    const travelRandom = randomSource(seed * 65537);
    let seconds = 0;
    for (const [index,level] of content.levels.entries()) {
      // The stick is partly tilted on clear ground. Each scene has its own walking pace.
      const walkingPace = .19 + travelRandom() * .46;
      const hidden = strategy.explore && index % 3 !== 1;
      for (let attempt=0;attempt<3;attempt++) {
        const oldStars = bestStarsTotal(s), oldWicks = JSON.stringify(s.wickBook);
        startRun(hero.id,s,level.id);
        if (attempt) {
          retries++;
          assert.equal(s.player.hp,s.player.maxHp);
          assert.equal(s.elapsed,0);
          assert.equal(s.pickedIds.length,0);
          assert.equal(bestStarsTotal(s),oldStars);
          assert.equal(JSON.stringify(s.wickBook),oldWicks);
        }
        const prior = bestStarsTotal(s);
        const controls = campaignControls(strategy, hidden, walkingPace, missDodge, random, travelRandom);
        while (s.outcome === 'playing' && s.elapsed < 120) {
          const events=step(s,controls(s));
          for (const e of events) if(e.type === 'ultimate') ultimates++;
          if(events.some(e=>e.type==='anchor')) {
            s=loadFromSave(s);
            checkpointLoads++;
          }
          assert.ok(s.player.energy>=0 && s.player.energy<=100);
        }
        assert.notEqual(s.outcome,'playing',level.id + ' ' + hero.id + ' ' + Math.round(s.player.x));
        seconds += s.elapsed;
        s=loadFromSave(s);
        if (s.outcome==='won') {
          wins++;
          byHero[hero.id].wins++;
          const stage = byLevel[level.id];
          stage.wins++;
          stage.times.push(s.elapsed);
          stage.damage.push(s.damageTaken);
          stage.timeMet += Number(s.lastRating!.timeMet);
          stage.damageMet += Number(s.lastRating!.damageMet);
          wicks.push(s.pickedIds.length);
          break;
        }
        losses++; lossLoads++;
        byHero[hero.id].losses++;
        byLevel[level.id].losses++;
        assert.equal(bestStarsTotal(s),prior);
      }
      if(s.outcome !== 'won') break;
    }
    if(s.clearedIds.length === content.levels.length) {
      byHero[hero.id].completions++;
      const total = bestStarsTotal(s);
      assert.ok(total >= 9 && total <= 27);
      minutes.push(seconds/60); stars.push(total);
    }
  }
  const stages = Object.fromEntries(Object.entries(byLevel).map(([id, stage]) => [id,{
    wins:stage.wins, losses:stage.losses, medianSeconds:median(stage.times), medianDamage:median(stage.damage),
    timeMet:stage.timeMet, damageMet:stage.damageMet
  }]));
  const timeRate = Object.values(byLevel).reduce((sum,l)=>sum+l.timeMet,0) / wins;
  return {policy, runs:12, completions:stars.length, wins, losses, winRate:wins/(wins+losses), timeRate,
    medianMinutes:median(minutes), medianStars:median(stars), medianWicks:median(wicks),
    ultimates, checkpointLoads, lossLoads, retries, byHero, stages};
}
