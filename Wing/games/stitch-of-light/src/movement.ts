import { content, type Level, type Shuttle, type TileQuery } from './data.ts';
import { talentStats } from './talents.ts';
import { canLift, castTicks, eave, maxLiftTicks, tension } from './silk-lift.ts';
import { ventDrift } from './wind.ts';
import type { Body, GameState } from './state.ts';
import type { Input, FrameEvent } from './rules.ts';
export const DT = 1 / 60;

export function toward(v: number, target: number, delta: number) { return v < target ? Math.min(target, v + delta) : Math.max(target, v - delta); }

// The view samples the same periodic motion as collision, including the stops at both banks.
export function shuttleAt(spawn: Shuttle, seconds: number) {
  const { width, distance, travel, rest } = content.hazards[spawn.kind];
  const half = travel + rest, phase = Math.max(0, seconds) % (2 * half);
  const fraction = phase < half ? Math.max(0, phase - rest) / travel : 1 - Math.max(0, phase - half - rest) / travel;
  return { x: spawn.x + spawn.direction * distance * fraction, y: spawn.y, width };
}

export function movePlayer(s: GameState, level: Level, tile: TileQuery, input: Input, events: FrameEvent[]) {
  const p = s.player, m = content.rules.motion, size = level.tileSize;
  const stats = talentStats(s.heroId, s.runStars);
  const jumpPress = !!input.jump && !p.jumpHeld, dodgePress = !!input.dodge && !p.dodgeHeld;
  p.jumpHeld = !!input.jump;
  p.dodgeHeld = !!input.dodge;
  p.jumpBuffer = jumpPress ? m.jumpBuffer : Math.max(0, p.jumpBuffer - DT);
  p.dodgeTime = Math.max(0, p.dodgeTime - DT);
  p.dodgeCooldown = Math.max(0, p.dodgeCooldown - DT);
  const axis = Math.max(-1, Math.min(1, input.move || 0));
  const wasGrounded = p.grounded;
  if (wasGrounded) {
    p.takeoffY = p.y;
    p.coyote = m.coyote;
    p.jumpsRemaining = 2;
    p.airDodgeUsed = false;
  } else if (p.coyote <= 1e-8) {
    p.jumpsRemaining = Math.min(1, p.jumpsRemaining);
  }
  if (p.liftTick) {
    if (p.jumpBuffer > 0 || input.down) delete p.liftTick;
    else p.liftTick++;
  }
  if (axis && !p.dodgeTime && !p.liftTick) p.facing = Math.sign(axis);
  if (dodgePress && p.dodgeCooldown <= 0 && (p.grounded || !p.airDodgeUsed)) {
    if (p.facing > 0 && !p.jumpBuffer && !input.down && canLift(s, level)) p.liftTick = 1;
    p.dodgeDirection = p.facing;
    p.dodgeTime = content.rules.dodge.dodgeTime;
    p.dodgeCooldown = stats.dodgeCooldown;
    p.airDodgeUsed = !p.grounded;
    events.push({type:'dodge', x:p.x, y:p.y, id:'player', kind:p.liftTick ? 'thread' : undefined});
  }
  if (p.liftTick) {
    tension(p, level, axis, DT);
    if (p.liftTick === castTicks + 1) {
      p.dodgeTime = 0;
      p.jumpsRemaining = Math.min(1, p.jumpsRemaining);
      p.coyote = 0;
      p.airDodgeUsed = true;
      events.push({type:'taut', ...eave(level), id:level.secret.id});
    }
  } else p.vx = p.dodgeTime > 0 ? p.dodgeDirection * content.rules.dodge.dodgeSpeed
    : toward(p.vx, axis * stats.speed, DT * (axis ? m.accel : m.brake) * (p.grounded ? 1 : m.airControl));
  const oldRide = s.ridingMechanismId, shuttles = level.shuttles ?? [];
  const carrier = shuttles.find(shuttle => shuttle.id === oldRide);
  if (p.jumpBuffer > 0 && p.jumpsRemaining > 0) {
    const support = tile(Math.floor(p.x / size), Math.floor((p.y + .1) / size));
    if (input.down && p.grounded && (support === '=' || oldRide)) {
      p.dropTime = m.dropTime;
      p.y += 1;
      p.jumpsRemaining = 1;
    } else {
      const ground = p.jumpsRemaining === 2 && (p.grounded || p.coyote > 1e-8);
      p.vy = -(ground ? content.jumpSpeed : content.airJumpSpeed);
      p.jumpsRemaining = ground ? 1 : 0;
      events.push({type:'jump', x:p.x, y:p.y, id:'player', kind:ground ? 'ground' : 'air'});
    }
    p.grounded = false;
    p.coyote = 0;
    p.jumpBuffer = 0;
  }
  const oldY = p.y, beforeSweep = p.vx;
  // Horizontal carry goes through the same solid wall sweep, without adding momentum every tick.
  const drift = carrier && wasGrounded ? (shuttleAt(carrier, s.elapsed).x - shuttleAt(carrier, s.elapsed - DT).x) / DT : 0;
  p.vx += drift;
  moveBody(p, m.width, m.height, level, tile, p.dropTime > 0, false, ventDrift(level, p, s.elapsed));
  // Leave room for the puppet's extended sleeve when the camera reaches a curtain edge.
  const inset=Math.min(m.stageInset,level.map[0].length*size/2);
  const framedX=Math.max(inset,Math.min(level.map[0].length*size-inset,p.x));
  if(framedX!==p.x){p.x=framedX;p.vx=0;}
  if (drift && p.vx !== 0) p.vx -= drift;
  s.ridingMechanismId = '';
  if (p.vy >= 0 && !p.grounded && !p.dropTime) {
    for (const shuttle of shuttles) {
      const deck = shuttleAt(shuttle, s.elapsed);
      if (oldY > deck.y + .001 || p.y < deck.y || Math.abs(p.x - deck.x) >= (deck.width + m.width) / 2) continue;
      p.y = deck.y;
      p.vy = 0;
      p.grounded = true;
      s.ridingMechanismId = shuttle.id;
      if (oldRide !== shuttle.id) events.push({type:'ride', x:p.x, y:p.y, id:shuttle.id});
      break;
    }
  }
  if (p.grounded) {
    p.jumpsRemaining = 2;
    p.airDodgeUsed = false;
    if (!wasGrounded) events.push({type:'land', x:p.x, y:p.y, id:'player'});
  } else if (!wasGrounded) p.coyote = Math.max(0, p.coyote - DT);
  if (p.liftTick) {
    const pulling = p.liftTick > castTicks;
    if ((beforeSweep && !p.vx) || (pulling && (p.grounded || !p.vy)) || p.liftTick >= maxLiftTicks) {
      delete p.liftTick;
    } else if (pulling && p.y <= eave(level).deck - 20) {
      delete p.liftTick;
      events.push({type:'unhook', x:p.x, y:p.y, id:level.secret.id});
    }
  }
  if (p.dodgeTime > 0 && !p.vx) p.dodgeTime = 0;
}

export function floorAhead(body: Body, direction: number, width: number, level: Level, tile: TileQuery): boolean {
  const col = Math.floor((body.x + direction * (width / 2 + 3)) / level.tileSize);
  const row = Math.floor((body.y + 2) / level.tileSize);
  return tile(col, row) !== '.' || tile(col, row + 1) !== '.';
}
// All coordinates are in world pixels; the body origin is its foot at the horizontal center.
// The same swept cells are served by the engine in play and by the authored grid in tests.

export function moveBody(body: Body, width: number, height: number, level: Level, tile: TileQuery, ignorePlanks = false, airborne = false, flowSpeed = 0) {
  const motion = content.rules.motion, size = level.tileSize, half = width / 2;
  const impulse = Math.sign(body.push) * Math.min(Math.abs(body.push), content.rules.combat.finisherPush * DT / content.rules.combat.knockTime);
  body.push -= impulse;
  const dx = (body.vx + flowSpeed) * DT + impulse, left = dx < 0;
  let x = Math.max(half, Math.min(level.map[0].length * size - half, body.x + dx));
  if (dx !== 0) {
    const edge = Math.floor((x + (left ? -half : half) + (left ? 0.001 : -0.001)) / size);
    for (let r = Math.floor((body.y - height + 0.001) / size); r <= Math.floor((body.y - 0.001) / size); r++) {
      if (tile(edge, r) === '#') {
        x = left ? (edge + 1) * size + half : edge * size - half;
        body.vx = 0;
        body.push = 0;
        break;
      }
    }
  }
  body.x = x;
  if (!airborne) body.vy = Math.min(motion.maxFall, body.vy + motion.gravity * DT);
  const oldY = body.y, nextY = oldY + body.vy * DT, down = body.vy >= 0;
  body.grounded = false;
  body.y = nextY;
  const first = Math.floor((down ? oldY : nextY - height) / size), last = Math.floor((down ? nextY : oldY - height) / size);
  for (let r = down ? first : last; down ? r <= last : r >= first; r += down ? 1 : -1) {
    const crossed = down ? oldY <= r * size + 0.001 : oldY - height >= (r + 1) * size - 0.001;
    if (!crossed)
      continue;
    for (let c = Math.floor((x - half + 0.001) / size); c <= Math.floor((x + half - 0.001) / size); c++) {
      const kind = tile(c, r);
      if (kind === '#' || (down && kind === '=' && !ignorePlanks)) {
        body.y = down ? r * size : (r + 1) * size + height;
        body.vy = 0;
        body.grounded = down;
        return;
      }
    }
  }
}
