/** 六式武器的自动选敌、出招时序、进化和伤害判定。 */
import { rawPower, passive } from './artStats.ts';
import { makeEvent, type CombatEvent } from './combat.ts';
import { isBossKind, type Content, type Evolution, type Weapon } from './content.ts';
import { dropFeather } from './growth.ts';
import { armHazard } from './hunt.ts';
import { displace, inRushLane, rechargeDash } from './movement.ts';
import { groundCenterZ } from './shoreCamera.ts';
import { clearSegment } from './navigation.ts';
import { nearbyFoes, movedFoes } from './hordeGrid.ts';
import { inkMark } from './inkRecord.ts';
import type { Enemy, Point, Run } from './state.ts';

export interface Dart extends Point {
  id: number; target: number; until: number; speed: number; angle: number; damage: number; retargeted: boolean;
  evolution?: string;
  pierce?: { remaining: number; factor: number; struck: number[] };
}
export interface Vortex extends Point {
  id: number; radius: number; until: number; nextPulse: number; interval: number; damage: number;
  evolution?: string; pull?: number;
}
interface ReturnSweep {
  due: number; angle: number; arc: number; radius: number; damage: number; target: number; evolution: string;
}
export interface Seven {
  id: number; points: [Point, Point, Point]; start: number; segmentTicks: number;
  width: number; damage: number; struck: number[];
}
export interface WeaponState {
  artReady: Record<string, number>;
  darts: Dart[];
  vortices: Vortex[];
  sevens: Seven[];
  returnSweeps: ReturnSweep[];
  nextArtId: number;
}
export function freshArts(): WeaponState {
  return { artReady: {}, darts: [], vortices: [], sevens: [], returnSweeps: [], nextArtId: 1 };
}

const sq = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
const angleTo = (a: Point, b: Point) => Math.atan2(b.x - a.x, b.z - a.z);
const duration = (seconds: number, hz: number) => Math.max(1, Math.ceil(seconds * hz - 1e-8));

/** Arrival id breaks equidistant ties even after a loaded array has been reordered. */
function nearest(r: Run, from: Point, range: number, except?: Set<number>, map?: Content['map']): Enemy | undefined {
  const tolerance = 1e-9, limit = range ** 2 + tolerance;
  let best: Enemy | undefined, distance = Infinity;
  for (const e of nearbyFoes(r, from, range)) {
    if (e.hp <= 0 || except?.has(e.id)) continue;
    const d = sq(from, e);
    if (d > limit || (map?.obstacles.length && !clearSegment(map,from,e,0))) continue;
    if (!best || d < distance - tolerance || (Math.abs(d - distance) <= tolerance && e.id < best.id)) {
      distance = d;
      best = e;
    }
  }
  return best;
}

function hit(r: Run, c: Content, e: Enemy, from: Point, power: number, events: CombatEvent[]): void {
  if (e.hp <= 0) return;
  const angle = angleTo(from, e);
  const armor = c.species[e.kind];
  if (armor.armor !== undefined) {
    if (Math.cos(angle + Math.PI - e.facing) > -Math.cos(armor.rearArc! * Math.PI / 360))
      power *= 1 - armor.armor!;
  }
  const lost = Math.min(e.hp, Math.max(1, Math.round(power)));
  e.hp -= lost;
  r.weaponDamage += lost;
  events.push(makeEvent('hit', e, e.id, lost, angle));
  if (e.hp > 0) return;
  r.defeated++;
  r.combo = r.tick <= r.comboUntil ? r.combo + 1 : 1;
  r.comboUntil = r.tick + Math.round(c.rules.comboSeconds * c.rules.ticksPerSecond);
  r.bestCombo = Math.max(r.bestCombo, r.combo);
  r.comboTier = c.rules.comboThresholds.filter(threshold => r.combo >= threshold).length;
  const radius = isBossKind(c, e.kind) ? c.rules.bossInkRadius : armor.behavior === 'elite' ? c.rules.eliteInkRadius : c.rules.ordinaryInkRadius;
  // Visual variation is stable across reloads and never consumes the director's random sequence.
  const brush = (Math.imul(e.id, 31) ^ r.seed) & 7;
  r.marks.push(inkMark(e.x,e.z,radius,angle,brush));
  dropFeather(r, c, e);
  events.push({ ...makeEvent('kill', e, e.id, lost, angle), combo: r.combo, comboTier: r.comboTier, radius,
    bossKind: isBossKind(c, e.kind) ? e.kind : undefined });
  if (armor.behavior === 'burst') armHazard(r, c, e, 'blast', events);
  if (armor.behavior === 'elite') {
    r.eliteKills++;
    events.push(makeEvent('eliteKill', e, e.id, lost, angle));
  }
  if (isBossKind(c, e.kind)) {
    r.bossKills++;
    r.bossFalls.push({ kind: e.kind, x: e.x, z: e.z });
    events.push({ ...makeEvent('bossKill', e, e.id, lost, angle), bossKind: e.kind });
    if (e.kind === c.boss.id) r.outcome = 'won';
  }
}

function fan(r: Run, c: Content, cast: CombatEvent & {arc: number; radius: number}, events: CombatEvent[], knockback = 0): void {
  const {angle, radius, arc, amount} = cast;
  const ax = Math.sin(angle), az = Math.cos(angle), edge = Math.cos(arc * Math.PI / 360);
  events.push(cast);
  for (const e of r.enemies) {
    if (e.hp <= 0) continue;
    const dx = e.x - r.x, dz = e.z - r.z, d = dx * dx + dz * dz;
    if (d > radius ** 2 || dx * ax + dz * az + 1e-9 < edge * Math.sqrt(d)) continue;
    if (c.map.obstacles.length && !clearSegment(c.map,r,e,0)) continue;
    hit(r, c, e, r, amount, events);
    if (!knockback || e.hp <= 0) continue;
    const push = knockback * (c.species[e.kind].pushFactor ?? 1);
    if (!push) continue;
    const dir = d > 0 ? Math.atan2(dx, dz) : angle;
    displace(e, Math.sin(dir) * push, Math.cos(dir) * push, c.map, c.rules.heroRadius);
    movedFoes(r);
  }
}

function fireDarts(r: Run, c: Content, w: Weapon, first: Enemy, range: number, damage: number, events: CombatEvent[], evo?: Evolution): void {
  const taken = new Set<number>();
  for (let i = 0; i < (evo?.params.shots ?? w.shots!); i++) {
    const target = i === 0 ? first : nearest(r, r, range, taken, c.map) ?? first;
    taken.add(target.id);
    const dart: Dart = { x: r.x, z: r.z, id: r.nextArtId++, target: target.id,
      until: r.tick + duration(w.lifetime!, c.rules.ticksPerSecond), speed: w.speed!, damage,
      angle: angleTo(r, target), retargeted: false };
    if (evo) {
      dart.evolution = evo.id;
      dart.pierce = { remaining: evo.params.pierces!, factor: evo.params.pierceFactor!, struck: [] };
    }
    r.darts.push(dart);
    events.push({ ...makeEvent('dart', dart, dart.id, damage, dart.angle), evolution: evo?.id });
  }
}

function discharge(r: Run, c: Content, w: Weapon, first: Enemy, jumpRange: number, damage: number, events: CombatEvent[], evo?: Evolution): void {
  const struck = new Set<number>();
  const jumps = evo?.params.jumps ?? w.jumps!, retention = evo?.params.retention ?? w.retention!;
  let source: Point = r, target: Enemy | undefined = first;
  for (let hop = 0; target && hop < jumps; hop++) {
    struck.add(target.id);
    events.push({ ...makeEvent('chain', source, target.id, damage, angleTo(source, target)),
      hop, to: { x: target.x, z: target.z }, evolution: evo?.id });
    hit(r, c, target, source, damage, events);
    const last = target;
    source = last;
    target = hop + 1 < jumps ? nearest(r, source, jumpRange, struck) : undefined;
    if (!target && evo) {
      const radius = evo.params.splashRadius!, splash = damage * evo.params.splashFactor!;
      events.push({ ...makeEvent('chainSplash', source, last.id, splash), evolution: evo.id, radius, hop });
      for (const e of r.enemies) {
        if (e.hp > 0 && !struck.has(e.id) && sq(e, source) <= radius ** 2 + 1e-9)
          hit(r, c, e, source, splash, events);
      }
    }
    damage *= retention;
  }
}

function advanceDarts(r: Run, c: Content, events: CombatEvent[]): void {
  const hz = c.rules.ticksPerSecond;
  for (let i = 0; i < r.darts.length;) {
    const dart = r.darts[i], stride = dart.speed / hz;
    let target = r.enemies.find(e => e.id === dart.target && e.hp > 0);
    if (!target && !dart.retargeted && r.tick < dart.until) {
      target = nearest(r, dart, stride * (dart.until - r.tick), dart.pierce && new Set(dart.pierce.struck), c.map);
      dart.retargeted = true;
      if (target) dart.target = target.id;
    }
    if (r.tick >= dart.until || !target) {
      r.darts.splice(i, 1);
      continue;
    }
    const distance = Math.sqrt(sq(dart, target));
    dart.angle = angleTo(dart, target);
    const fraction=Math.min(1,stride/(distance||1));
    const nextPoint={x:dart.x+(target.x-dart.x)*fraction,z:dart.z+(target.z-dart.z)*fraction};
    if (c.map.obstacles.length && !clearSegment(c.map,dart,nextPoint,0)) {
      r.darts.splice(i,1);
      continue;
    }
    if (distance <= stride + 1e-8) {
      hit(r, c, target, dart, dart.damage, events);
      const pierce = dart.pierce;
      if (pierce && pierce.remaining > 0) {
        pierce.struck.push(target.id);
        const reach = stride * (dart.until - r.tick - 1);
        const next = nearest(r, target, reach, new Set(pierce.struck), c.map);
        if (next && r.tick + 1 < dart.until) {
          dart.x = target.x;
          dart.z = target.z;
          dart.target = next.id;
          dart.angle = angleTo(target, next);
          dart.damage *= pierce.factor;
          pierce.remaining--;
          events.push({ ...makeEvent('dartPierce', dart, dart.id, dart.damage, dart.angle),
            evolution: dart.evolution, to: { x: next.x, z: next.z } });
          i++;
          continue;
        }
      }
      r.darts.splice(i, 1);
      continue;
    }
    dart.x = nextPoint.x;
    dart.z = nextPoint.z;
    i++;
  }
}

function plantVortex(r: Run, c: Content, w: Weapon, range: number, radius: number, damage: number, events: CombatEvent[], evo?: Evolution): void {
  const candidates = nearbyFoes(r,r,range).filter(e => e.hp > 0 && sq(r, e) <= range ** 2);
  let best: Enemy | undefined, count = 0;
  for (const candidate of candidates) {
    let neighbors = 0;
    for (const e of nearbyFoes(r,candidate,radius)) if (e.hp > 0 && sq(candidate, e) <= radius ** 2) neighbors++;
    if (neighbors > count || (neighbors === count && candidate.id < best!.id)) {
      count = neighbors;
      best = candidate;
    }
  }
  const interval = duration(w.interval!, c.rules.ticksPerSecond);
  const vortex: Vortex = { x: best!.x, z: best!.z, id: r.nextArtId++, radius, damage, interval,
    nextPulse: r.tick + interval, until: r.tick + interval * (evo?.params.ticks ?? w.ticks!) };
  if (evo) {
    vortex.evolution = evo.id;
    vortex.pull = evo.params.pull!;
  }
  r.vortices.push(vortex);
  events.push({ ...makeEvent('vortex', vortex, vortex.id, damage), radius, evolution: evo?.id });
}

function advanceVortices(r: Run, c: Content, events: CombatEvent[]): void {
  for (let i = r.vortices.length - 1; i >= 0; i--) {
    const vortex = r.vortices[i];
    if (r.tick < vortex.nextPulse) continue;
    events.push({ ...makeEvent('vortexPulse', vortex, vortex.id, vortex.damage), radius: vortex.radius, evolution: vortex.evolution });
    for (const e of r.enemies) {
      const distanceSq = sq(e, vortex);
      if (e.hp <= 0 || distanceSq > vortex.radius ** 2 + 1e-9) continue;
      hit(r, c, e, vortex, vortex.damage, events);
      if (vortex.pull && e.hp > 0 && distanceSq > 0 && !isBossKind(c, e.kind) && c.species[e.kind].behavior !== 'elite') {
        const step = Math.min(1, vortex.pull / Math.sqrt(distanceSq));
        displace(e, (vortex.x - e.x) * step, (vortex.z - e.z) * step, c.map, c.rules.heroRadius);
        movedFoes(r);
      }
    }
    vortex.nextPulse += vortex.interval;
    if (r.tick >= vortex.until) r.vortices.splice(i, 1);
  }
}

function beginSeven(r: Run, c: Content, w: Weapon, width: number, damage: number, events: CombatEvent[]): void {
  const center = { x: r.x, z: r.z + groundCenterZ };
  const points = w.path!.map(p => ({ x: center.x + p.x, z: center.z + p.z })) as Seven['points'];
  const stroke = { id: r.nextArtId++, points, start: r.tick, segmentTicks: duration(w.segmentSeconds!, c.rules.ticksPerSecond),
    width, damage, struck: [] };
  r.sevens.push(stroke);
  events.push({ ...makeEvent('seven', center, stroke.id, damage), path: points, width });
}

/** The renderer and collision sweep use the same advancing nib in world coordinates. */
export function sevenStroke(s: Seven, tick: number): { a: Point; b: Point; segment: 0 | 1 } {
  const elapsed = Math.max(0, tick - s.start), segment = elapsed < s.segmentTicks ? 0 : 1;
  const a = s.points[segment], end = s.points[segment + 1];
  const t = Math.min(1, (elapsed - segment * s.segmentTicks + 1) / s.segmentTicks);
  return { a, b: { x: a.x + (end.x - a.x) * t, z: a.z + (end.z - a.z) * t }, segment };
}
function distanceToLineSquared(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return (p.x - a.x - t * dx) ** 2 + (p.z - a.z - t * dz) ** 2;
}
function advanceSevens(r: Run, c: Content, events: CombatEvent[]): void {
  for (let i = r.sevens.length - 1; i >= 0; i--) {
    const s = r.sevens[i];
    const { a, b, segment } = sevenStroke(s, r.tick);
    const firstStep = (r.tick - s.start) % s.segmentTicks === 0;
    const previousNib = firstStep ? a : sevenStroke(s, r.tick - 1).b;
    if (firstStep)
      events.push({ ...makeEvent('sevenStroke', a, s.id, segment, angleTo(a, s.points[segment + 1])), to: s.points[segment + 1], width: s.width });
    for (const e of r.enemies) {
      if (e.hp <= 0 || s.struck.includes(e.id) || distanceToLineSquared(e, previousNib, b) > (s.width / 2) ** 2) continue;
      s.struck.push(e.id);
      hit(r, c, e, previousNib, s.damage, events);
    }
    if (r.tick - s.start + 1 >= 2 * s.segmentTicks) r.sevens.splice(i, 1);
  }
}

/** The enemy must still be rushing towards the take-off point when the
 * swordsman clears its lane. Use the constrained path, never stick intent. */
function riposte(r: Run, c: Content, events: CombatEvent[]): void {
  if (r.tick >= r.dashUntil || r.riposteDash === r.dashCount || r.hp <= 0) return;
  const from = r.dashes.at(-1)?.from;
  if (!from) return;
  let attacker: Enemy | undefined;
  for (const e of r.enemies) {
    if (!e.rushSpeed || e.windup || e.hp <= 0 || (attacker && e.id > attacker.id)) continue;
    if (!inRushLane(from, e, c)) continue;
    const reach = c.species[e.kind].reach!, fx = Math.sin(e.facing), fz = Math.cos(e.facing);
    const side = (from.x - e.x) * fz - (from.z - e.z) * fx;
    const across = (r.x - from.x) * fz - (r.z - from.z) * fx;
    if (Math.abs(across) < reach || Math.abs(side + across) <= reach || !clearSegment(c.map, r, e, 0)) continue;
    attacker = e;
  }
  if (!attacker) return;
  r.riposteDash = r.dashCount;
  r.ripostes++;
  // Spending the last feather risks an empty escape reserve. Only that
  // counter earns time back, without advancing the following charge.
  if (!r.dashCharges) rechargeDash(r, c, c.rules.ticksPerSecond);
  // Return the attacker's own base power, independent of the automatic arts.
  const damage = c.species[attacker.kind].damage;
  events.push({ ...makeEvent('riposte', r, attacker.id, damage, angleTo(r, attacker)),
    to: { x: attacker.x, z: attacker.z } });
  hit(r, c, attacker, r, damage, events);
}

export function advanceArts(r: Run, c: Content, events: CombatEvent[]): void {
  const previousKills = r.defeated;
  riposte(r, c, events);
  for (const id in r.weapons) {
    if (!r.weapons[id] || r.tick < (r.artReady[id] || 0)) continue;
    const w = c.weapons[id];
    if (!w) continue;
    const evo = c.evolutions[r.evolutions[id]];
    const area = 1 + passive(r, c, 'area'), aim = 1 + passive(r, c, 'range');
    const isFan = w.behavior === 'brush' || w.behavior === 'gust';
    const radius = w.range * area;
    // Fans acquire inside their actual blade edge. Ranged arts have a separate search radius.
    const range = isFan ? radius : w.range * aim;
    const target = nearest(r, r, range, undefined, isFan || w.behavior === 'dart' ? c.map : undefined);
    if (!target) continue;
    const damage = rawPower(r, c, id);
    const next = r.tick + duration(w.cooldown * (1 + passive(r, c, 'cooldown')), c.rules.ticksPerSecond);
    r.artReady[id] = next;
    if (isFan) {
      const angle = angleTo(r, target), arc = evo?.params.arc ?? w.arc;
      const kind = w.behavior === 'gust' ? 'gust' : 'slash';
      fan(r, c, { ...makeEvent(kind, r, target.id, damage, angle), radius, arc, evolution: evo?.id }, events, w.knockback);
      if (evo?.params.returnDelay) {
        r.returnSweeps.push({ due: r.tick + duration(evo.params.returnDelay, c.rules.ticksPerSecond),
          angle, radius, arc, damage: damage * evo.params.returnFactor!, target: target.id, evolution: evo.id });
      }
    }
    else if (w.behavior === 'dart') fireDarts(r, c, w, target, range, damage, events, evo);
    else if (w.behavior === 'chain') discharge(r, c, w, target, w.jumpRange! * aim, damage, events, evo);
    else if (w.behavior === 'vortex') plantVortex(r, c, w, range, w.radius! * area * (evo?.params.radiusFactor ?? 1), damage, events, evo);
    else if (w.behavior === 'seven') beginSeven(r, c, w, w.strokeWidth! * area, damage, events);
  }
  for (let i = r.returnSweeps.length - 1; i >= 0; i--) {
    const sweep = r.returnSweeps[i];
    if (r.tick < sweep.due) continue;
    fan(r, c, { ...makeEvent('returnSlash', r, sweep.target, sweep.damage, sweep.angle),
      radius: sweep.radius, arc: sweep.arc, evolution: sweep.evolution }, events);
    r.returnSweeps.splice(i, 1);
  }
  advanceDarts(r, c, events);
  advanceVortices(r, c, events);
  advanceSevens(r, c, events);
  if (r.defeated !== previousKills) r.enemies = r.enemies.filter(e => e.hp > 0);
}
