// The game playing itself, when Wing checks it (`wing.autoplay`): the field moves the hero with `steer`, as a player
// would, away from the foes closing in and to the pearls when none is near; at the market it buys what it can pay
// for, a level of a carried weapon first, and sails on. A new system keeps it playing: its choices are made here too.
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { choosePurchase, startRun } from './rules.ts';
import { purchase, sail } from './scenes/screens.ts';
import { H, W } from './stage.ts';

let wait = 0;

export function autoplay(seconds: number, game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.3;
  const scene = wing.scenes.current;
  if (scene === 'title') {
    startRun();
    void wing.scenes.goto('field');
  } else if (scene === 'shop') {
    const index = choosePurchase();
    if (index >= 0) purchase(game, wing, index);
    else sail(wing);
  }
}

/**
 * Where the hero heads while the game plays itself: away from the foes near it, the nearer the more, and to the
 * nearest pearl when no foe is close; a pull to the middle keeps it off the edges.
 */
export function steer(
  hero: Sprite,
  foes: readonly Sprite[],
  pearls: readonly Sprite[]
): { x: number; y: number } {
  let x = (W / 2 - hero.x) / W;
  let y = (H / 2 - hero.y) / H;
  let threatened = false;
  for (const foe of foes) {
    const dx = hero.x - foe.x;
    const dy = hero.y - foe.y;
    const length = Math.hypot(dx, dy) || 1;
    if (length > 170) continue;
    if (length < 90) threatened = true;
    x += (dx / length) * (170 / length);
    y += (dy / length) * (170 / length);
  }
  if (!threatened) {
    const pearl = [...pearls].sort(
      (a, b) => Math.hypot(a.x - hero.x, a.y - hero.y) - Math.hypot(b.x - hero.x, b.y - hero.y)
    )[0];
    if (pearl) {
      const length = Math.hypot(pearl.x - hero.x, pearl.y - hero.y) || 1;
      x += ((pearl.x - hero.x) / length) * 2;
      y += ((pearl.y - hero.y) / length) * 2;
    }
  }
  const length = Math.hypot(x, y);
  return length > 0.05 ? { x: x / length, y: y / length } : { x: 0, y: 0 };
}
