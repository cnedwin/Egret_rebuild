import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { state, currentLevel } from './state.ts';
import type { Input } from './rules.ts';
export function autoplay(_dt: number, _game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  // scenes.step() may already have disposed this frame's game during goto().
  // Clock configuration belongs in setup of the new, live game instead.
  if (wing.scenes.current === 'title') void wing.scenes.goto('level');
}
export function steer(): Input {
  const p = state.player, l = currentLevel();
  const hazard = l.spikes.some(s => s.x - p.x < 92 && s.x + s.w > p.x - 12);
  const ledge = l.platforms.some(s => s.y < 440 && s.x - p.x < 102 && s.x + s.w > p.x && s.y < p.y + 22);
  const fruit = l.fruits.some(f => !state.collected.includes(f.id) && f.x > p.x && f.x - p.x < 95 && f.y < p.y - 35);
  // The check run first demonstrates one real collision and respawn, then avoids it.
  const demonstrateHit = state.hits === 0 && p.x > 570 && p.x < 800;
  const jump = !demonstrateHit && p.grounded && (hazard || ledge || fruit);
  state.autoplayActions++;
  return { move: 1, jump, held: true };
}
