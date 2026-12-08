import { content, enemyOf, type Enemy, type Level, type StrikeKind, type TileQuery } from './data.ts';
import { DT, floorAhead, moveBody, toward } from './movement.ts';
import type { Foe, GameState } from './state.ts';
import type { FrameEvent } from './rules.ts';

type DamagePlayer = (state: GameState, damage: number, direction: number, events: FrameEvent[], source: string) => void;

/** A raised shield faces the attacker's position. A light can be blocked only once per swing. */
export function meetsShield(foe: Foe, attackerX: number, kind: StrikeKind, events: FrameEvent[]): boolean {
  const breakTime = enemyOf(foe.kind).guardBreak;
  if (!breakTime || foe.guardBroken > 0 || (attackerX - foe.x) * foe.facing < 0)
    return false;
  if (kind === 'light') {
    events.push({ type: 'block', x: foe.x, y: foe.y, id: foe.id, kind });
    return true;
  }
  foe.guardBroken = breakTime;
  foe.clock = 0;
  foe.intent = 'broken';
  events.push({ type: 'guardBreak', x: foe.x, y: foe.y, id: foe.id, kind });
  return false;
}

function walk(foe: Foe, direction: number, def: Enemy, level: Level, tile: TileQuery) {
  if (!foe.grounded || floorAhead(foe, direction, def.width, level, tile))
    foe.vx = direction * def.speed;
}

/** The dive commits to the silk guideline when it appears. Both endpoints and the
 * perch live in the checkpoint, so moving behind the line really evades it. */
export function mothTactics(s: GameState, f: Foe, d: Enemy, level: Level, tile: TileQuery, events: FrameEvent[], hurt: DamagePlayer) {
  const flight = f.flight!, p = s.player, motion = content.rules.motion;
  const dx = p.x - f.x;
  let targetX = f.x, targetY = f.y;
  if (f.intent === 'perch') {
    targetX = toward(f.x, f.homeX, d.speed * DT);
    const bob = d.hoverAmplitude! * Math.sin(s.elapsed * Math.PI * 2 / d.hoverPeriod!);
    targetY = toward(f.y, flight.homeY + bob, d.speed * DT);
    if (Math.abs(dx) <= d.alert) {
      f.facing = Math.sign(dx) || f.facing;
      flight.from = {x: f.x, y: f.y};
      const dy = p.y - motion.height / 2 - (f.y - d.height / 2);
      const len = Math.hypot(dx, dy) || 1;
      flight.to = {x: f.x + d.reach * dx / len, y: f.y + d.reach * dy / len};
      targetY = f.y;
      f.intent = 'sight'; f.clock = d.windup;
      events.push({type: 'warning', id: f.id, kind: f.kind, x: f.x, y: f.y});
    }
  } else if (f.intent === 'sight' && f.clock <= 1e-8) {
    f.intent = 'dive'; f.clock = d.diveTime!; f.hitPlayer = false;
    events.push({type: 'foeAttack', id: f.id, kind: f.kind, x: f.x, y: f.y});
  } else if (f.intent === 'dive' || f.intent === 'roost') {
    const diving = f.intent === 'dive', span = diving ? d.diveTime! : d.recovery;
    const t = Math.min(1, 1 - f.clock / span);
    targetX = flight.from.x + (flight.to.x - flight.from.x) * t;
    targetY = flight.from.y + (flight.to.y - flight.from.y) * t;
  }
  f.vx = (targetX - f.x) / DT; f.vy = (targetY - f.y) / DT;
  moveBody(f, d.width, d.height, level, tile, true, true);
  f.grounded = false;
  if (f.intent === 'dive') {
    if (!f.hitPlayer && Math.abs(f.x - p.x) <= (motion.width + d.width) / 2 &&
        f.y >= p.y - motion.height && f.y - d.height <= p.y) {
      f.hitPlayer = true;
      hurt(s, d.damage, f.facing, events, f.id);
    }
    if (f.clock <= 1e-8 || Math.abs(f.x - targetX) > .01 || Math.abs(f.y - targetY) > .01) {
      f.intent = 'roost'; f.clock = d.recovery;
      flight.from = {x: f.x, y: f.y}; flight.to = {x: f.homeX, y: flight.homeY};
    }
  } else if (f.intent === 'roost' && f.clock <= 1e-8) {
    f.intent = 'perch';
  }
}

/** Once lit the tassel holds its ground. Attack resolution precedes this clock,
 * including on its last frame. A lethal counter therefore extinguishes the fuse. */
export function tasselTactics(s: GameState, f: Foe, d: Enemy, level: Level, tile: TileQuery, events: FrameEvent[], hurt: DamagePlayer) {
  const p = s.player, m = content.rules.motion;
  const dx = p.x - f.x, cy = f.y - d.height / 2;
  const distance = Math.hypot(dx, p.y - m.height / 2 - cy);
  if (f.intent === 'fuse') {
    if (f.clock > 1e-8) return;
    f.hp = 0; f.intent = 'dead';
    events.push({type: 'detonate', id: f.id, kind: f.kind, x: f.x, y: cy});
    if (distance <= d.reach) hurt(s, d.damage, Math.sign(dx) || f.facing, events, f.id);
    return;
  }
  f.intent = 'roll';
  if (Math.abs(dx) > d.alert) return;
  f.facing = Math.sign(dx) || f.facing;
  if (distance <= d.range) {
    f.intent = 'fuse'; f.clock = d.windup;
    events.push({type: 'warning', id: f.id, kind: f.kind, x: f.x, y: cy});
  } else if (Math.abs(dx) > 1) walk(f, f.facing, d, level, tile);
}

export function seedTactics(s: GameState, foe: Foe, def: Enemy, level: Level, tile: TileQuery, events: FrameEvent[]) {
  const dx = s.player.x - foe.x;
  if (foe.intent === 'aim') {
    if (foe.clock > 1e-8) return;
    const shot = { id: foe.id + '/' + s.ticks, ownerId: foe.id, x: foe.x, y: foe.y - def.shotHeight!,
      facing: foe.facing, remaining: def.reach };
    s.projectiles.push(shot);
    events.push({ type: 'shot', x: shot.x, y: shot.y, id: shot.id, kind: foe.kind });
    foe.intent = 'recover';
    // Includes the next windup so successive unobstructed releases are 1.35 seconds apart.
    foe.clock = Math.max(0, def.recovery - def.windup);
    return;
  }
  if (foe.intent === 'recover' && foe.clock > 1e-8)
    return;
  foe.facing = Math.sign(dx) || foe.facing;
  if (Math.abs(dx) < def.retreatRange!) {
    foe.intent = 'retreat';
    walk(foe, -foe.facing, def, level, tile);
  }
  else if (Math.abs(dx) > def.range) {
    foe.intent = 'approach';
    walk(foe, foe.facing, def, level, tile);
  }
  else {
    foe.intent = 'aim';
    foe.clock = def.windup;
    events.push({ type: 'warning', x: foe.x, y: foe.y, id: foe.id, kind: foe.kind });
  }
}

export function foldTactics(s: GameState, foe: Foe, def: Enemy, level: Level, tile: TileQuery, events: FrameEvent[]) {
  if (foe.guardBroken > 0) {
    foe.guardBroken = Math.max(0, foe.guardBroken - DT);
    if (foe.guardBroken > 1e-8) return;
    foe.guardBroken = 0;
  }
  if (foe.intent === 'windup') {
    if (foe.clock > 1e-8) return;
    foe.intent = 'strike';
    foe.clock = content.rules.combat.enemyActive;
    foe.hitPlayer = false;
    events.push({ type: 'foeAttack', x: foe.x, y: foe.y, id: foe.id, kind: foe.kind });
    return;
  }
  if (foe.intent === 'strike') {
    if (foe.clock <= 1e-8) {
      foe.intent = 'recover';
      foe.clock = def.recovery;
    }
    return;
  }
  if (foe.intent === 'recover' && foe.clock > 1e-8) return;
  foe.intent = 'guard';
  const dx = s.player.x - foe.x;
  if (Math.abs(dx) > def.alert) return;
  foe.facing = Math.sign(dx) || foe.facing;
  if (Math.abs(dx) <= def.range && Math.abs(foe.y - s.player.y) < content.rules.combat.contactHeight) {
    foe.intent = 'windup';
    foe.clock = def.windup;
    events.push({ type: 'warning', x: foe.x, y: foe.y, id: foe.id, kind: foe.kind });
  }
  else if (Math.abs(dx) > def.range)
    walk(foe, foe.facing, def, level, tile);
}

/** Sweep the disk's bounding box along the actual shot direction. A wall in front of a body takes priority. */
export function advanceProjectiles(s: GameState, level: Level, tile: TileQuery, events: FrameEvent[], hurt: DamagePlayer) {
  if (!s.projectiles.length) return;
  const m = content.rules.motion, size = level.tileSize;
  s.projectiles = s.projectiles.filter(shot => {
    const owner = s.foes.find(foe => foe.id === shot.ownerId)!;
    const spec = enemyOf(owner.kind), radius = spec.shotRadius!;
    let travel = Math.min(shot.remaining, spec.shotSpeed! * DT);
    const endX = shot.x + travel * shot.facing;
    const first = Math.floor((Math.min(shot.x, endX) - radius) / size);
    const last = Math.floor((Math.max(shot.x, endX) + radius) / size);
    let impact = '';
    for (let col = first; col <= last; col++) {
      for (let row = Math.floor((shot.y - radius) / size); row <= Math.floor((shot.y + radius) / size); row++) {
        if (tile(col, row) !== '#') continue;
        const contact = shot.facing > 0 ? col * size - radius : (col + 1) * size + radius;
        const distance = Math.max(0, (contact - shot.x) * shot.facing);
        if (distance <= travel) {
          travel = distance;
          impact = 'wall';
        }
      }
    }
    const p = s.player;
    if (shot.y + radius >= p.y - m.height && shot.y - radius <= p.y) {
      const center = (p.x - shot.x) * shot.facing, half = m.width / 2 + radius;
      const distance = Math.max(0, center - half);
      if (center + half >= 0 && (distance < travel || (distance === travel && !impact))) {
        travel = distance;
        impact = 'body';
      }
    }
    shot.x += travel * shot.facing;
    shot.remaining -= travel;
    if (!impact && shot.remaining > 1e-8) return true;
    if (impact === 'body') hurt(s, spec.damage, shot.facing, events, shot.ownerId);
    events.push({ type: 'shotBreak', x: shot.x, y: shot.y, id: shot.id, kind: impact || 'range' });
    return false;
  });
}
