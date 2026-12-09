/** 波次导演按战钟、地形和敌群预算补员，并在预定时刻召入精英与首领。 */
import { isBossKind, type Content, type FoeKind } from './content.ts';
import type { Run, Enemy, Point } from './state.ts';
import { constrain } from './movement.ts';
import { makeEvent, type CombatEvent } from './combat.ts';
import { claimSeat } from './formation.ts';

function rand(run: Run): number {
  run.rng = (Math.imul(run.rng, 1664525) + 1013904223) >>> 0;
  return run.rng / 4294967296;
}
function spawn(r: Run, c: Content, kind: Enemy['kind'], first = false, fixed?: Point): Enemy {
  const seat = claimSeat(r,c), position = c.formationSeats[seat];
  const roll = fixed ? 0 : rand(r);
  let angle = fixed ? 0 : isBossKind(c, kind) ? roll * Math.PI * 2 :
    Math.floor(r.tick / (c.rules.formationSeconds * c.rules.ticksPerSecond)) * c.rules.formationTurn +
    (roll - .5) * c.rules.formationSpread;
  if (!fixed && !first && c.map.entrances.length) {
    const group = isBossKind(c, kind) ? Math.floor(roll * c.map.entrances.length) :
      Math.floor(r.tick / (c.rules.formationSeconds * c.rules.ticksPerSecond)) % c.map.entrances.length;
    const gate = c.map.entrances[group];
    angle = Math.atan2(gate.x - r.x, gate.z - r.z) + (roll - .5) * c.rules.formationSpread;
  }
  if (r.surround?.active && !fixed && !first && !isBossKind(c, kind)) {
    // A stationary siege can afford to fill every approach. Rotate the twenty spokes through
    // the map's open gates; the lake has a continuous bank instead of fixed entrances.
    const turn=Math.floor(r.tick/(c.rules.formationSeconds*c.rules.ticksPerSecond));
    const spoke=(position.direction+turn)%20;
    const gate=c.map.entrances[Math.floor(spoke*c.map.entrances.length/20)];
    const bearing=gate ? Math.atan2(gate.x-r.x,gate.z-r.z) : spoke*Math.PI/10;
    angle=bearing+(roll-.5)*c.rules.formationSpread;
  }
  const distance = fixed ? 0 : c.rules.spawnInner + rand(r) * (c.rules.spawnOuter - c.rules.spawnInner) + position.entryZ;
  angle += Math.atan2(position.entryX,distance || 1);
  const hp = c.species[kind].hp * c.normal.hp;
  const e: Enemy = {
    kind, seat, id: r.nextId++, hp, maxHp: hp, x: r.x + Math.sin(angle) * distance, z: r.z + Math.cos(angle) * distance,
    facing: angle + Math.PI, windup: 0, targetX: r.x, targetZ: r.z, readyAt: r.tick, recoverUntil: 0
  };
  if (first) {
    e.x = c.map.firstAnt.x;
    e.z = c.map.firstAnt.z;
  }
  if (fixed) { e.x = fixed.x; e.z = fixed.z; }
  constrain(e, c.map, c.rules.heroRadius);
  // A bank or island edge must never project a new attacker onto the player's feet.
  if (!first && !fixed && Math.hypot(e.x - r.x, e.z - r.z) < c.rules.spawnInner * c.rules.spawnClearance) {
    e.x = r.x - Math.sin(angle) * distance;
    e.z = r.z - Math.cos(angle) * distance;
    constrain(e, c.map, c.rules.heroRadius);
  }
  r.enemies.push(e);
  return e;
}
export function tide(r: Run, c: Content, events: CombatEvent[]): void {
  const hz = c.rules.ticksPerSecond;
  for (const row of c.bosses) {
    const due = Math.round(row.second * hz);
    if (r.tick < due || r.bossSpawnTicks[row.id] !== undefined) continue;
    const boss = spawn(r, c, row.id);
    boss.bossPhase = 1;
    r.bossSpawnTicks[row.id] = r.tick;
    events.push({ ...makeEvent('boss', boss, boss.id, boss.hp), bossKind: row.id });
  }
  if (r.tick >= Math.round(c.boss.second * hz)) {
    r.pressurePerMinute = 0;
    return;
  }
  while (r.nextTide + 1 < c.waves.length && r.tick >= Math.round(c.waves[r.nextTide + 1].second * hz)) {
    r.nextTide++;
    events.push(makeEvent('wave', r, r.nextTide, c.waves[r.nextTide].rate * c.normal.spawn * 60));
  }
  const wave = c.waves[r.nextTide];
  r.pressurePerMinute = wave.rate * c.normal.spawn * 60;
  if (r.tick === 1) {
    spawn(r, c, c.ant.id, true);
    for (const entry of c.opening) {
      const ant = spawn(r, c, entry.enemy, false, { x: c.map.startX + entry.offsetX, z: c.map.startZ + entry.offsetZ });
      if (!entry.rush || !entry.tellSeconds || !entry.speed || !entry.reach) continue;
      ant.facing = Math.atan2(r.x - ant.x, r.z - ant.z);
      ant.targetX = ant.x + Math.sin(ant.facing) * entry.reach;
      ant.targetZ = ant.z + Math.cos(ant.facing) * entry.reach;
      ant.windup = Math.round(entry.tellSeconds * hz);
      ant.rushSpeed = entry.speed;
      events.push(makeEvent('rushTell', ant, ant.id, entry.reach, ant.facing));
    }
  }
  const second = r.tick / hz;
  const previousEliteSecond = r.lastEliteSecond;
  for (const special of wave.elites) {
    if (second >= special.second && special.second > previousEliteSecond) {
      const elite = spawn(r, c, special.enemy);
      r.lastEliteSecond = Math.max(r.lastEliteSecond, special.second);
      events.push({...makeEvent('elite', elite, elite.id, elite.hp), enemy: elite.kind});
    }
  }
  const cap = r.crowdTier === 'desktop' ? wave.desktopCap : wave.cap;
  // Reserve the next appointment even if a previous boss survives into the next tide.
  const reserved = Number(c.bosses.some(row => row.second > second && r.bossSpawnTicks[row.id] === undefined)) +
    wave.elites.filter(at => at.second > second && at.second > r.lastEliteSecond).length;
  if (wave.introEnemy && r.tick === Math.round(wave.introSecond! * hz) && r.enemies.length < cap - reserved) {
    // The first hound springs from the edge of the clearing. Its fixed lane teaches the same attack as the pack.
    const s = c.species[wave.introEnemy];
    const direction = Math.atan2(-r.x, -r.z);
    const range = s.range!;
    const hound = spawn(r, c, s.id, false, { x: r.x + Math.sin(direction) * range, z: r.z + Math.cos(direction) * range });
    if (Math.hypot(hound.x - r.x, hound.z - r.z) < range * c.rules.spawnClearance) {
      hound.x = r.x - Math.sin(direction) * range;
      hound.z = r.z - Math.cos(direction) * range;
      constrain(hound, c.map, c.rules.heroRadius);
    }
    r.spawnBudget--;
  }
  r.spawnBudget += wave.rate * c.normal.spawn / hz;
  while (r.spawnBudget >= 1) {
    r.spawnBudget -= 1;
    if (r.enemies.length >= cap - reserved)
      continue;
    const pool = c.wavePools[r.nextTide];
    let kind: FoeKind = wave.openingEnemy ?? pool.entries[0].enemy;
    if (second >= (wave.introSecond ?? 0)) {
      let roll = rand(r) * pool.total;
      for (const entry of pool.entries) {
        roll -= entry.weight;
        if (roll < 0) { kind = entry.enemy; break; }
      }
    }
    spawn(r, c, kind);
  }
}
