// The game playing itself, when Wing checks it (`wing.autoplay`): it starts at once, and the level steers the player
// with `steer` toward the nearest pickup, then the goal, turning aside when a wall holds it. A new system keeps it
// playing: its choices are made here too.
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

let wait = 0;
let last = { x: 0, y: 0 };
let stuckFor = 0;
let aside = { x: 0, y: 0, for: 0 };

export function autoplay(seconds: number, game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.4;
  if (wing.scenes.current === 'title') void wing.scenes.goto('level');
}

/** Where the player heads while the game plays itself: a direction of length 1, or none. */
export function steer(player: Sprite, targets: readonly Sprite[], seconds: number, game: PlayGame): { x: number; y: number } {
  if (aside.for > 0) {
    aside.for -= seconds;
    return aside;
  }
  const moved = Math.hypot(player.x - last.x, player.y - last.y);
  last = { x: player.x, y: player.y };
  stuckFor = moved < 0.5 ? stuckFor + seconds : 0;
  if (stuckFor > 0.4) {
    stuckFor = 0;
    const angle = game.random.range(0, Math.PI * 2);
    aside = { x: Math.cos(angle), y: Math.sin(angle), for: 0.5 };
    return aside;
  }
  const target = [...targets].sort(
    (a, b) => Math.hypot(a.x - player.x, a.y - player.y) - Math.hypot(b.x - player.x, b.y - player.y)
  )[0];
  if (!target) return { x: 0, y: 0 };
  const dx = target.x - player.x;
  const dy = target.y - player.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: dx / length, y: dy / length };
}
