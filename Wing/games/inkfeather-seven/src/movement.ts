/** 把摇杆和羽翼按键转换为受岛岸约束的移动、冲刺和滑翔。 */
import type { Content, Island } from './content.ts';
import type { Enemy, Point, Run } from './state.ts';
import type { CombatEvent } from './rules.ts';
import { passive } from './artStats.ts';
import { clearSegment, excludeWalls } from './navigation.ts';

/** Stick axes are held levels, dash is a single down-edge, glide is a held level. */
export interface MoveInput extends Point {
  dash?: boolean;
  glide?: boolean;
  pick?: string;
}
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
/** The fixed step increments the clock and recharges before checking the press.
 * One press may wait up to 100 ms of simulation time, never a whole cooldown. */
export function dashInputTick(r: Run, hz: number): number {
  if (!r.dashCharges && !r.dashRechargeAt) return 0;
  const next = Math.max(r.tick + 1, r.dashUntil, r.dashCharges ? 0 : r.dashRechargeAt);
  return next - r.tick <= Math.max(1, Math.floor(hz / 10)) ? next : 0;
}

/** Project into the shore rectangle and out of the inland water. Tangential movement is retained. */
export function constrain(p: Point, map: Island, margin: number): void {
  p.x = clamp(p.x, -map.halfWidth + margin, map.halfWidth - margin);
  p.z = clamp(p.z, -map.halfDepth + margin, map.halfDepth - margin);
  if (map.obstacles.length) excludeWalls(p, map, margin);
  if (!map.waterX || !map.waterZ) return;
  const rx = map.waterX + margin, rz = map.waterZ + margin;
  const n = (p.x / rx) ** 2 + (p.z / rz) ** 2;
  if (n >= 1)
    return;
  if (n < 1e-9) {
    p.x = rx;
    return;
  }
  const s = 1 / Math.sqrt(n);
  p.x *= s;
  p.z *= s;
}

/** Subdivide force impulses so a knockback or evolved whirl cannot tunnel through a gallery wall. */
export function displace(p: Point, dx: number, dz: number, map: Island, margin: number): void {
  const steps = map.obstacles.length ? Math.max(1, Math.ceil(Math.hypot(dx, dz) / Math.max(.1, margin))) : 1;
  for (let i = 0; i < steps; i++) {
    p.x += dx / steps;
    p.z += dz / steps;
    constrain(p, map, margin);
  }
}

export function dashTicks(c: Content): number {
  return Math.max(1, Math.ceil(c.mobility.dashSeconds * c.rules.ticksPerSecond - 1e-8));
}

/** A lateral hit shifts the lane but must never turn or extend a locked charge. */
export function rushRemaining(e: Enemy): number {
  return Math.max(0, (e.targetX - e.x) * Math.sin(e.facing) + (e.targetZ - e.z) * Math.cos(e.facing));
}

/** Share the remaining rush lane between the turquoise cue and the counter.
 * Include the radius at the far end, never the ground behind the attacker. */
export function inRushLane(p: Point, e: Enemy, c: Content): boolean {
  const dx = p.x - e.x, dz = p.z - e.z, fx = Math.sin(e.facing), fz = Math.cos(e.facing);
  const along = dx * fx + dz * fz, side = dx * fz - dz * fx;
  const end = rushRemaining(e);
  const reach = c.species[e.kind].reach!;
  return end > 0 && along >= 0 && Math.abs(side) <= reach &&
    (along <= end || (along - end) ** 2 + side ** 2 <= reach ** 2) && clearSegment(c.map, p, e, 0);
}

/** A counter advances only the charge currently filling. A new one starts at full duration. */
export function rechargeDash(r: Run, c: Content, advance = 0): void {
  if (!r.dashRechargeAt) return;
  r.dashRechargeAt -= advance;
  if (r.tick < r.dashRechargeAt) return;
  r.dashCharges++;
  const seconds = c.mobility.rechargeSeconds + passive(r, c, 'recharge');
  r.dashRechargeAt = r.dashCharges < c.mobility.chargeCount
    ? r.tick + Math.max(1, Math.ceil(seconds * c.rules.ticksPerSecond - 1e-8)) : 0;
}

export function moveHero(r: Run, c: Content, input: MoveInput, events: CombatEvent[]): void {
  const hz = c.rules.ticksPerSecond, m = c.mobility;
  const ticks = (seconds: number) => Math.max(1, Math.ceil(seconds * hz - 1e-8));
  const event = (kind: 'dash' | 'takeoff' | 'land', angle = r.facing) =>
    events.push({ kind, id: 0, x: r.x, z: r.z, amount: 0, angle });
  const x = Number.isFinite(input.x) ? input.x : 0, z = Number.isFinite(input.z) ? input.z : 0;
  const held = !!input.glide;
  if (!held) {
    r.glideNeedsRelease = false;
    r.glideHoldTicks = 0;
  }
  rechargeDash(r, c);
  const beginDash = !!input.dash && r.tick >= r.dashUntil && r.dashCharges > 0;
  if (r.glideActive && (!held || beginDash || r.tick - r.glideStarted >= ticks(m.glideSeconds))) {
    r.glideActive = false;
    r.glideHoldTicks = 0;
    r.glideNeedsRelease = held;
    r.landingFrom = r.altitude;
    r.landingTick = r.tick + ticks(m.settleSeconds) - 1;
    r.glideReadyAt = r.landingTick + ticks(m.landingCooldown);
  }
  if (r.landingTick) {
    const fraction = Math.max(0, (r.landingTick - r.tick) / ticks(m.settleSeconds));
    r.altitude = r.landingFrom * fraction;
    if (r.tick >= r.landingTick) {
      r.landingTick = 0;
      r.landingFrom = 0;
      event('land');
    }
  }
  if (beginDash) {
    r.dashes.push({ from: { x: r.x, z: r.z }, to: { x: r.x, z: r.z } });
    r.dashAngle = x || z ? Math.atan2(x, z) : r.facing;
    r.dashUntil = r.tick + dashTicks(c);
    r.dashImmuneUntil = r.tick + ticks(m.dashImmuneSeconds);
    r.dashCharges--;
    r.dashCount++;
    if (!r.dashRechargeAt) r.dashRechargeAt = r.tick + ticks(m.rechargeSeconds + passive(r, c, 'recharge'));
    r.glideHoldTicks = 0;
    event('dash', r.dashAngle);
  }
  const dashing = r.tick < r.dashUntil;
  if (!dashing && held && !r.glideActive && !r.glideNeedsRelease && r.tick >= r.glideReadyAt) {
    if (++r.glideHoldTicks >= ticks(m.holdSeconds)) {
      r.glideActive = true;
      r.glideStarted = r.tick;
      r.glideHoldTicks = 0;
      event('takeoff');
    }
  }
  if (r.glideActive)
    r.altitude = m.glideHeight * Math.min(1, (r.tick - r.glideStarted + 1) / ticks(m.liftSeconds));

  const lastX = r.x, lastZ = r.z;
  if (dashing) {
    const speed = m.dashMeters * hz / dashTicks(c);
    r.vx = Math.sin(r.dashAngle) * speed;
    r.vz = Math.cos(r.dashAngle) * speed;
  } else {
    // A dash has a fixed displacement. Return its momentum to normal running speed on exit.
    const hero = c.characters[r.characterId];
    const speed = hero.speed * (1 + passive(r, c, 'speed')) * (r.glideActive ? m.glideSpeed : 1);
    const carry = Math.hypot(r.vx, r.vz);
    if (carry > speed) {
      r.vx *= speed / carry;
      r.vz *= speed / carry;
    }
    const inputScale = Math.max(1, Math.hypot(x, z));
    const dx = speed * x / inputScale - r.vx, dz = speed * z / inputScale - r.vz;
    const increment = speed / ((x || z ? hero.accelSeconds : hero.brakeSeconds) * hz);
    const blend = Math.min(1, increment / (Math.hypot(dx, dz) || 1));
    r.vx += dx * blend;
    r.vz += dz * blend;
  }
  r.x += r.vx / hz;
  r.z += r.vz / hz;
  constrain(r, c.map, c.rules.heroRadius);
  const movedX = r.x - lastX, movedZ = r.z - lastZ, moved = Math.hypot(movedX, movedZ);
  const spacing = c.rules.routeSpacing;
  if (moved > 0 && spacing > 0) {
    // Interpolate each crossing along the actual constrained step, carrying distance through turns.
    const first = (Math.floor(r.travelMeters / spacing) + 1) * spacing;
    for (let distance = first; distance <= r.travelMeters + moved; distance += spacing) {
      const fraction = (distance - r.travelMeters) / moved;
      r.route.push({ x: lastX + fraction * movedX, z: lastZ + fraction * movedZ });
    }
  }
  if (dashing && r.dashes.length) {
    const tip = r.dashes[r.dashes.length - 1].to;
    tip.x = r.x;
    tip.z = r.z;
  }
  r.travelMeters += moved;
  if (r.glideActive) r.glideMeters += moved;
  if (moved > .0001) r.facing = Math.atan2(movedX, movedZ);
}
