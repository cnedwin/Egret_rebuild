/** 普通墨魇的追击、预告、攻击与高低位弹道判定。 */
import { isBossKind, type Content } from './content.ts';
import type { Run, Enemy } from './state.ts';
import { constrain, rushRemaining } from './movement.ts';
import { clearSegment, walkable } from './navigation.ts';
import { makeEvent, type CombatEvent } from './combat.ts';

import { chase, wound } from './enemyContact.ts';
import { actBoss } from './bosses.ts';

export function armHazard(r: Run, c: Content, e: Enemy, kind: 'shot' | 'blast', events: CombatEvent[]): void {
  const spec = c.species[e.kind];
  const life = kind === 'shot' ? spec.range! / spec.projectileSpeed! : spec.tell!;
  const h = {
    id: r.nextId++, sourceId: e.id, enemy: e.kind, kind, x: e.x, z: e.z, angle: e.facing,
    radius: kind === 'shot' ? spec.projectileRadius! : spec.range!, started: r.tick,
    until: r.tick + Math.ceil(life * c.rules.ticksPerSecond)
  };
  r.hazards.push(h);
  events.push(makeEvent(kind === 'shot' ? 'shot' : 'blastTell', h, h.id, h.radius, h.angle));
}

export function advanceHazards(r: Run, c: Content, events: CombatEvent[]): void {
  let write = 0;
  for (const h of r.hazards) {
    if (h.kind === 'shot' && h.started < r.tick) {
      const speed = (h.speed ?? c.species[h.enemy ?? c.firstByBehavior.archer!.id].projectileSpeed!) / c.rules.ticksPerSecond;
      h.x += Math.sin(h.angle) * speed;
      h.z += Math.cos(h.angle) * speed;
      if (c.map.obstacles.length && !walkable(c.map, h.x, h.z, 0)) continue;
      if ((r.x - h.x) ** 2 + (r.z - h.z) ** 2 <= h.radius ** 2) {
        wound(r, c, { kind: h.bossKind ?? h.enemy ?? c.firstByBehavior.archer!.id, id: h.sourceId }, events, 'high');
        continue;
      }
    }
    if (r.tick >= h.until) {
      if (h.kind === 'blast') {
        events.push(makeEvent('blast', h, h.id, h.radius));
        if ((r.x - h.x) ** 2 + (r.z - h.z) ** 2 <= h.radius ** 2)
          wound(r, c, { kind: h.enemy ?? c.firstByBehavior.burst!.id, id: h.sourceId }, events);
      }
    } else r.hazards[write++] = h;
  }
  r.hazards.length = write;
}

function finishRush(e: Enemy, tick: number, recovery: number | undefined, hz: number): void {
  delete e.rushSpeed;
  e.recoverUntil = tick + Math.round((recovery ?? 0) * hz);
}

function hunt(r: Run, c: Content, e: Enemy, events: CombatEvent[]): void {
  const hz = c.rules.ticksPerSecond, s = c.species[e.kind];
  const dx = r.x - e.x, dz = r.z - e.z, d2 = dx * dx + dz * dz;
  if (e.windup > 0) {
    if (s.behavior === 'archer') {
      e.facing = Math.atan2(dx, dz);
      e.targetX = r.x;
      e.targetZ = r.z;
    }
    if (--e.windup !== 0) return;
    if (e.rushSpeed) {
      const length = rushRemaining(e);
      if (length > 0) events.push(makeEvent('rush', e, e.id, length, e.facing));
      else finishRush(e, r.tick, s.recovery, hz);
    } else if (s.behavior === 'guard') {
      const mark = { x: e.targetX, z: e.targetZ };
      events.push(makeEvent('guardSlam', mark, e.id, s.range!));
      if ((r.x - mark.x) ** 2 + (r.z - mark.z) ** 2 <= s.range! ** 2) wound(r, c, e, events);
      e.recoverUntil = r.tick + Math.round(s.recovery! * hz);
    } else if (s.behavior === 'archer') {
      e.facing = Math.atan2(dx, dz);
      armHazard(r, c, e, 'shot', events);
      e.recoverUntil = r.tick + Math.round(s.recovery! * hz);
    } else if (s.behavior === 'elite') {
      const fx = Math.sin(e.facing), fz = Math.cos(e.facing);
      const forward = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
      events.push({...makeEvent('eliteStrike', e, e.id, s.range!, e.facing), enemy: e.kind});
      if (forward >= 0 && forward <= s.range! && Math.abs(side - s.offset!) <= s.width! / 2) wound(r, c, e, events);
      e.recoverUntil = r.tick + Math.round(s.recovery! * hz);
    }
    return;
  }
  if (e.rushSpeed) {
    const remaining = rushRemaining(e);
    if (!remaining) return finishRush(e, r.tick, s.recovery, hz);
    const stride = Math.min(e.rushSpeed / hz, remaining);
    const oldX = e.x, oldZ = e.z;
    e.x += Math.sin(e.facing) * stride;
    e.z += Math.cos(e.facing) * stride;
    constrain(e, c.map, c.rules.heroRadius);
    if ((r.x - e.x) ** 2 + (r.z - e.z) ** 2 <= s.reach! ** 2) wound(r, c, e, events);
    if (remaining <= stride + .001 || Math.hypot(e.x - oldX, e.z - oldZ) < stride * .8) {
      finishRush(e, r.tick, s.recovery, hz);
    }
    return;
  }
  if (r.tick < e.recoverUntil) return;
  if (s.behavior === 'ant' || s.behavior === 'burst') {
    chase(e, r, c, s.speed);
    if ((r.x - e.x) ** 2 + (r.z - e.z) ** 2 <= s.reach! ** 2) wound(r, c, e, events);
    return;
  }
  const inSight = !c.map.obstacles.length || clearSegment(c.map, e, r, 0);
  if (r.tick >= e.readyAt && d2 <= s.castRange! ** 2 && inSight) {
    e.facing = Math.atan2(dx, dz);
    e.windup = Math.max(1, Math.round(s.tell! * hz));
    e.readyAt = r.tick + Math.round(s.attackEvery! * hz);
    e.targetX = r.x;
    e.targetZ = r.z;
    if (s.behavior === 'hound') {
      e.rushSpeed = s.rushSpeed!;
      e.targetX = e.x + Math.sin(e.facing) * s.range!;
      e.targetZ = e.z + Math.cos(e.facing) * s.range!;
    }
    const tell = s.behavior === 'hound' ? 'houndTell' : s.behavior === 'guard' ? 'guardTell' : s.behavior === 'archer' ? 'archerTell' : 'eliteTell';
    events.push(makeEvent(tell, s.behavior === 'guard' ? r : e, e.id, s.range!, e.facing));
    return;
  }
  if (s.behavior === 'archer' && inSight) {
    if (d2 < s.keepAway! ** 2) {
      const stride = s.speed / hz / (Math.sqrt(d2) || 1);
      e.x -= dx * stride;
      e.z -= dz * stride;
      constrain(e, c.map, c.rules.heroRadius);
    }
    if (d2 <= s.castRange! ** 2) { e.facing = Math.atan2(dx, dz); return; }
  }
  chase(e, r, c, s.speed);
}

export function actEnemy(r: Run, c: Content, e: Enemy, events: CombatEvent[]): void {
  if (isBossKind(c, e.kind)) actBoss(r, c, e, e.kind, events);
  else hunt(r, c, e, events);
}
