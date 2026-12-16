import { content, type Level } from './data.ts';
import type { GameState, Player } from './state.ts';

// Hang only over a real one-way landing. The low slits still lead down, through the floor.
export function eave(level: Level) {
  const {entry} = level.secret, size = level.tileSize;
  const x = entry.x + entry.width / 2, row = Math.floor((entry.y + entry.height) / size);
  if (level.map[row]?.[Math.floor(x / size)] !== '=') return;
  return { x, y: row * size - 108, deck: row * size };
}

export const castTicks = 4, maxLiftTicks = 36;
export const pinX = 10, pinY = -72;

export function canLift(s: GameState, level: Level) {
  const p = s.player;
  if (s.secretRouteId || s.ultimate || p.liftTick || p.dodgeCooldown > 0 || p.dropTime > 0
      || (!p.grounded && p.airDodgeUsed)) return false;
  const knot = eave(level);
  return !!knot && p.x >= knot.x - 6 * level.tileSize && p.x <= knot.x + level.tileSize / 2
    && p.y >= knot.deck + 1.5 * level.tileSize && p.y <= knot.deck + 4.5 * level.tileSize;
}

// The gold cord pulls at the brass pin on the shoulder. Limit the first tug,
// then damp the spring as the span shortens. Gravity and sweeps still run in moveBody.
export function tension(p: Player, level: Level, axis: number, dt: number) {
  const knot = eave(level)!;
  const dx = knot.x - (p.x + pinX), dy = knot.y - (p.y + pinY);
  if (p.liftTick <= castTicks) {
    // Fold the slide into the lift when the player taps directly under the knot.
    p.vx = Math.min(content.rules.dodge.dodgeSpeed, Math.max(0, dx * 7));
    return;
  }
  const pull = (distance: number, velocity: number) => distance * 210 - velocity * 26;
  const steer = axis * content.rules.motion.accel * .4;
  p.vx += dt * Math.max(-10800, Math.min(10800, pull(dx, p.vx) + steer));
  p.vx = Math.max(-615, Math.min(615, p.vx));
  p.vy = Math.max(-740, p.vy + dt * Math.max(-12300, pull(dy, p.vy)));
}
