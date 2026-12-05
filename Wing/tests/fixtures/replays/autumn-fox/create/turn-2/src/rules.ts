import { state, currentLevel, type Rect } from './state.ts';
export interface Feel { speed: number; acceleration: number; friction: number; gravity: number; jump: number; coyote: number; buffer: number }
export interface Input { move: number; jump: boolean; held: boolean }
export const DEFAULT_FEEL: Feel = { speed: 270, acceleration: 2100, friction: 2500, gravity: 1700, jump: 620, coyote: 0.1, buffer: 0.13 };
export const HALF_W = 16, HALF_H = 22;
export function respawn(): void {
  const a = currentLevel().start;
  Object.assign(state.player, { x: a.x, y: a.y, vx: 0, vy: 0, facing: 1, grounded: true, coyote: 0.1, buffer: 0, safe: 1.25 });
}
function near(v: number, to: number, amount: number): number {
  return v < to ? Math.min(to, v + amount) : Math.max(to, v - amount);
}
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
export function playerBox(): Rect {
  const p = state.player; return { x: p.x - HALF_W, y: p.y - HALF_H, w: HALF_W * 2, h: HALF_H * 2 };
}
export function movePlayer(dt: number, input: Input, f: Feel): { jumped: boolean; landed: boolean } {
  const p = state.player, level = currentLevel();
  let jumped = false, landed = false;
  if (input.jump) p.buffer = f.buffer;
  const steps = Math.max(1, Math.ceil(dt / (1 / 120))), step = dt / steps;
  for (let i = 0; i < steps; i++) {
    p.safe = Math.max(0, p.safe - step); p.buffer = Math.max(0, p.buffer - step);
    p.coyote = p.grounded ? f.coyote : Math.max(0, p.coyote - step);
    p.vx = near(p.vx, input.move * f.speed, (input.move ? f.acceleration : f.friction) * step);
    if (input.move) p.facing = Math.sign(input.move);
    if (p.buffer > 0 && p.coyote > 0) {
      p.vy = -f.jump; p.buffer = 0; p.coyote = 0; p.grounded = false; jumped = true; state.jumps++;
    }
    if (!input.held && p.vy < -220) p.vy += f.gravity * step * 1.6;
    p.x += p.vx * step;
    for (const tile of level.platforms) {
      if (overlaps(playerBox(), tile)) {
        if (p.vx > 0) p.x = tile.x - HALF_W;
        else if (p.vx < 0) p.x = tile.x + tile.w + HALF_W;
        p.vx = 0;
      }
    }
    p.x = Math.max(HALF_W, Math.min(level.width - HALF_W, p.x));
    p.vy = Math.min(900, p.vy + f.gravity * step);
    const previousBottom = p.y + HALF_H;
    p.y += p.vy * step; const wasGrounded = p.grounded; p.grounded = false;
    for (const tile of level.platforms) {
      if (!overlaps(playerBox(), tile)) continue;
      if (p.vy >= 0 && previousBottom <= tile.y + 2) {
        p.y = tile.y - HALF_H; p.vy = 0; p.grounded = true;
        if (!wasGrounded) landed = true;
      } else if (p.vy < 0) { p.y = tile.y + tile.h + HALF_H; p.vy = 0; }
    }
  }
  return { jumped, landed };
}
export function pickUp(id: string): boolean {
  if (state.collected.includes(id)) return false;
  state.collected.push(id); state.picked++; state.score += 10; return true;
}
export function hurt(): boolean {
  if (state.player.safe > 0 || state.outcome !== 'playing') return false;
  state.lives = Math.max(0, state.lives - 1); state.hits++;
  if (!state.lives) state.outcome = 'lost'; else respawn();
  return true;
}
export function reachGoal(): boolean {
  if (state.outcome !== 'playing') return false;
  state.clearedLevels++; state.score += 50;
  const next = state.levels.findIndex((l, i) => i > state.level && l.available);
  if (next < 0) state.outcome = 'won';
  else { state.level = next; state.collected = []; }
  return next < 0;
}
