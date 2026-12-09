/** 墨魇沿地形接近角色，并按攻击高度、羽闪和受伤保护结算命中。 */
import type { Content } from './content.ts';
import type { Run, Enemy } from './state.ts';
import { constrain } from './movement.ts';
import { waypoint } from './navigation.ts';
import { makeEvent, type CombatEvent } from './combat.ts';

/** Tangent round the lake when a chase points into the bank. Each actor keeps a stable side at the antipode. */
export function chase(e: Enemy, r: Run, c: Content, speed: number): void {
  let aim: { x: number; z: number } = r;
  if (r.surround?.active && e.seat !== undefined && (c.species[e.kind].behavior === 'ant' || c.species[e.kind].behavior === 'burst')) {
    // Each front-row body stops at its own contact point inside the player's damage radius.
    const angle = (e.seat % c.rules.attackSeats) * 2 * Math.PI / c.rules.attackSeats;
    const radius = c.species[e.kind].reach! * .78;
    aim = {x:r.x+Math.sin(angle)*radius, z:r.z+Math.cos(angle)*radius};
  }
  const target = c.map.obstacles.length ? waypoint(c.map, e, aim, c.rules.heroRadius) : aim;
  let dx = target.x - e.x, dz = target.z - e.z;
  const rx = c.map.waterX + c.rules.heroRadius, rz = c.map.waterZ + c.rules.heroRadius;
  if (c.map.waterX && (e.x / rx) ** 2 + (e.z / rz) ** 2 < 1.08 && dx * e.x / (rx * rx) + dz * e.z / (rz * rz) < 0) {
    const side = Math.sign(e.x * r.z - e.z * r.x) || (e.id % 2 ? 1 : -1);
    dx = -side * e.z * rx / rz;
    dz = side * e.x * rz / rx;
  }
  const length = Math.sqrt(dx * dx + dz * dz) || 1;
  const stride = Math.min(length, speed / c.rules.ticksPerSecond);
  e.x += dx / length * stride;
  e.z += dz / length * stride;
  e.facing = Math.atan2(dx, dz);
  constrain(e, c.map, c.rules.heroRadius);
}
/** High projectiles still collide during a glide. A dash protects against either height. */
function canReceiveHit(r: Run, height: 'ground' | 'high'): boolean {
  return r.hp > 0 && r.tick >= r.immuneUntil && r.tick >= r.dashImmuneUntil &&
    (height === 'high' || (!r.glideActive && r.altitude <= 0));
}
export function wound(r: Run, c: Content, e: Pick<Enemy, 'id' | 'kind'>, events: CombatEvent[], height: 'ground' | 'high' = 'ground'): void {
  if (!canReceiveHit(r, height))
    return;
  const dmg = Math.min(r.hp, Math.round(c.species[e.kind].damage * c.normal.damage));
  r.hp -= dmg;
  r.incomingDamage += dmg;
  r.lastCause = e.kind;
  r.immuneUntil = r.tick + Math.round(c.rules.protection * c.rules.ticksPerSecond);
  events.push(makeEvent('hurt', r, e.id, dmg));
}
