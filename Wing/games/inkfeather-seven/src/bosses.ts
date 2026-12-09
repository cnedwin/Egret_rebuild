/** 三位首领的两阶段招式、预告几何和收招时机。 */
import type { Boss, BossKind, BossMove, Content } from './content.ts';
import { makeEvent, type CombatEvent, type CombatKind } from './combat.ts';
import { chase, wound } from './enemyContact.ts';
import { clearSegment } from './navigation.ts';
import type { Enemy, Point, Run } from './state.ts';

const circle = (move?: BossMove) => move === 'eaveDrop' || move === 'inkstone';
const fan = (move?: BossMove) => move === 'tileFan' || move === 'inkFan';

/** The painter and pilot see the same fixed origin, bearing and footprint as the collision test. */
export function bossGroundContains(e: Enemy, row: Boss, p: Point): boolean {
  if (circle(e.bossMove))
    return (p.x - e.targetX) ** 2 + (p.z - e.targetZ) ** 2 <= row.radius! ** 2;
  if (e.bossMove !== 'reedLine' && e.bossMove !== 'reedBack' && e.bossMove !== 'shoreWave') return false;
  const dx = p.x - e.x, dz = p.z - e.z;
  const fx = Math.sin(e.facing), fz = Math.cos(e.facing);
  const along = dx * fx + dz * fz, across = Math.abs(dx * fz - dz * fx);
  return along >= 0 && along <= row.length && across <= row.width! / 2 &&
    (e.bossMove !== 'shoreWave' || across >= row.gap! / 2);
}

function cue(action: CombatKind, e: Enemy, kind: BossKind, amount: number): CombatEvent {
  const p = circle(e.bossMove) ? { x: e.targetX, z: e.targetZ } : e;
  return { ...makeEvent(action, p, e.id, amount, e.facing), bossKind: kind, bossMove: e.bossMove };
}

function beginTell(r: Run, e: Enemy, kind: BossKind, move: BossMove, ticks: number, events: CombatEvent[]) {
  e.bossMove = move;
  e.bossTellTicks = e.windup = Math.max(1, Math.round(ticks));
  if (move === 'reedBack') {
    e.facing += Math.PI;
  } else {
    e.targetX = r.x;
    e.targetZ = r.z;
    e.facing = Math.atan2(r.x - e.x, r.z - e.z);
  }
  events.push(cue('bossTell', e, kind, e.windup));
}

function releaseFan(r: Run, row: Boss, e: Enemy, hz: number, events: CombatEvent[]) {
  const shots = row.fanShots!;
  for (let i = 0; i < shots; i++) {
    const angle = e.facing + (i - (shots - 1) / 2) * row.spread!;
    const shot = { id: r.nextId++, kind: 'shot' as const, sourceId: e.id, bossKind: row.id,
      x: e.x, z: e.z, angle, started: r.tick, until: r.tick + Math.ceil(row.length / row.projectileSpeed! * hz),
      radius: row.projectileRadius!, speed: row.projectileSpeed! };
    r.hazards.push(shot);
    events.push({ ...makeEvent('shot', shot, shot.id, shot.radius, angle), bossKind: row.id, bossMove: e.bossMove });
  }
}

export function actBoss(r: Run, c: Content, e: Enemy, kind: BossKind, events: CombatEvent[]) {
  const row = c.bossByKind[kind], hz = c.rules.ticksPerSecond;
  if (e.bossPhase !== 2 && e.hp <= e.maxHp * row.phaseAt) {
    e.bossPhase = 2;
    if (c.species[kind].behavior === 'eave') e.bossCycles = 0;
    events.push({ ...makeEvent('bossPhase', e, e.id, 2), bossKind: kind });
  }
  if (e.windup > 0) {
    if (--e.windup > 0) return;
    const move = e.bossMove!;
    events.push(cue('bossStrike', e, kind, circle(move) ? row.radius! : row.length));
    if (fan(move)) releaseFan(r, row, e, hz, events);
    else if (bossGroundContains(e, row, r)) wound(r, c, e, events);
    if (e.bossPhase === 2 && move === 'reedLine') {
      beginTell(r, e, kind, 'reedBack', row.secondaryTell! * hz, events);
    } else if (e.bossPhase === 2 && (move === 'shoreWave' || move === 'inkstone')) {
      beginTell(r, e, kind, 'inkFan', row.fanTell! * hz, events);
    } else {
      e.recoverUntil = r.tick + Math.round(row.recovery * hz);
      events.push({ ...makeEvent('bossRecover', e, e.id, e.recoverUntil - r.tick), bossKind: kind, bossMove: move });
      delete e.bossMove;
    }
    return;
  }
  if (r.tick < e.recoverUntil) return;
  if (r.tick < e.readyAt || Math.hypot(r.x - e.x, r.z - e.z) > row.castRange ||
      (c.map.obstacles.length && !clearSegment(c.map, e, r, c.rules.heroRadius))) {
    chase(e, r, c, c.species[kind].speed);
    return;
  }
  const cycle = e.bossCycles ?? 0;
  let move: BossMove;
  if (c.species[kind].behavior === 'reed') move = 'reedLine';
  else if (c.species[kind].behavior === 'eave') move = e.bossPhase === 2 && cycle % 2 === 0 ? 'eaveDrop' : 'tileFan';
  else move = cycle % 2 === 0 ? 'shoreWave' : 'inkstone';
  e.bossCycles = cycle + 1;
  e.readyAt = r.tick + Math.round(row.attackEvery * hz);
  const tell = move === 'eaveDrop' ? row.secondaryTell! : row.tell;
  beginTell(r, e, kind, move, tell * hz, events);
}
