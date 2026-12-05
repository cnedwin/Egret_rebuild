import { state, currentLevel, type Rect, type Player, type Boar } from './state.ts';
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
  const result = moveBody(state.player, dt, input, f, HALF_W, HALF_H, true);
  if (result.jumped) state.jumps++;
  return result;
}
function moveBody(p: Player | Boar, dt: number, input: Input, f: Feel, hw: number, hh: number, jumping: boolean): { jumped: boolean; landed: boolean } {
  const level = currentLevel();
  const box = (): Rect => ({ x: p.x - hw, y: p.y - hh, w: hw * 2, h: hh * 2 });
  const hero = p as Player;
  let jumped = false, landed = false;
  if (jumping && input.jump) hero.buffer = f.buffer;
  const steps = Math.max(1, Math.ceil(dt / (1 / 120))), step = dt / steps;
  for (let i = 0; i < steps; i++) {
    if (jumping) { hero.safe = Math.max(0, hero.safe - step); hero.buffer = Math.max(0, hero.buffer - step); }
    if (jumping) hero.coyote = p.grounded ? f.coyote : Math.max(0, hero.coyote - step);
    p.vx = near(p.vx, input.move * f.speed, (input.move ? f.acceleration : f.friction) * step);
    if (input.move) p.facing = Math.sign(input.move);
    if (jumping && hero.buffer > 0 && hero.coyote > 0) {
      p.vy = -f.jump; hero.buffer = 0; hero.coyote = 0; p.grounded = false; jumped = true;
    }
    if (!input.held && p.vy < -220) p.vy += f.gravity * step * 1.6;
    p.x += p.vx * step;
    for (const tile of level.platforms) {
      if (overlaps(box(), tile)) {
        if (p.vx > 0) p.x = tile.x - hw;
        else if (p.vx < 0) p.x = tile.x + tile.w + hw;
        p.vx = 0;
      }
    }
    p.x = Math.max(hw, Math.min(level.width - hw, p.x));
    p.vy = Math.min(900, p.vy + f.gravity * step);
    const previousBottom = p.y + hh;
    p.y += p.vy * step; const wasGrounded = p.grounded; p.grounded = false;
    for (const tile of level.platforms) {
      if (!overlaps(box(), tile)) continue;
      if (p.vy >= 0 && previousBottom <= tile.y + 2) {
        p.y = tile.y - hh; p.vy = 0; p.grounded = true;
        if (!wasGrounded) landed = true;
      } else if (p.vy < 0) { p.y = tile.y + tile.h + hh; p.vy = 0; }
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
  else { state.level = next; state.collected = []; enterLevel(); }
  return next < 0;
}

export function enterLevel(): void {
  state.boars = currentLevel().boars.map(b => ({ ...b, vx: 0, vy: 0, facing: -1, grounded: true, turns: 0 }));
  respawn();
}
export function boarBox(b: Boar): Rect { return { x: b.x - 25, y: b.y - 19, w: 50, h: 38 }; }
export function moveBoars(dt: number, f: Feel, speed = 76): void {
  for (const b of state.boars) {
    const ahead = b.x + b.facing * (27 + speed * dt);
    const ground = currentLevel().platforms.some(t => ahead >= t.x && ahead <= t.x + t.w && t.y >= b.y + 17 && t.y <= b.y + 32);
    const wall = currentLevel().platforms.some(t => overlaps({ x: ahead - 2, y: b.y - 17, w: 4, h: 33 }, t));
    if (ahead <= b.left || ahead >= b.right || (b.grounded && !ground) || wall) {
      b.facing *= -1; b.turns++; state.boarTurns++;
    }
    moveBody(b, dt, { move: b.facing, jump: false, held: true }, { ...f, speed, acceleration: 10000 }, 25, 19, false);
  }
}

export function forecastPlayer(p: Player, dt: number, input: Input, feel: Feel): Player {
 const copy = { ...p }; moveBody(copy, dt, input, feel, HALF_W, HALF_H, true); return copy;
}
