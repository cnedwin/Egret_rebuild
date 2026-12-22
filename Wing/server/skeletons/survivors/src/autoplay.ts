// The game playing itself, when Wing checks it (`wing.autoplay`): the field moves the hero with `steer`, as a fair
// player would, clear of the foes and to the pearls between them; at the market it buys what it can pay for, a level of
// a carried weapon first, and sails on. A rule test plays with `steer` and `choosePurchase` too, so they ask nothing of
// the engine. A new system keeps the game playing: its choices are made here too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { choosePurchase, startRun } from './rules.ts';
import { purchase, sail } from './scenes/screens.ts';
import { H, W } from './stage.ts';
import type { Field, Spot } from './state.ts';
import { distance, within } from './wave.ts';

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

/** The ways a player may head: none, and sixteen round about. */
const WAYS: Spot[] = [{ x: 0, y: 0 }];
for (let i = 0; i < 16; i++) WAYS.push({ x: Math.cos((i * Math.PI) / 8), y: Math.sin((i * Math.PI) / 8) });

/**
 * Where a fair player heads: a direction of length 1, or none. It looks a little way off along each, and takes the one
 * where the foes are farthest, the nearest of them counting by far the most, and the nearest pearl is close; with no
 * pearl on the field it keeps to the middle.
 */
export function steer({ hero, foes, pearls }: Field): Spot {
  const [aim = { x: W / 2, y: H / 2 }] = [...pearls].sort((a, b) => distance(a, hero) - distance(b, hero));
  let best = WAYS[0];
  let least = Infinity;
  for (const way of WAYS) {
    const there = within({ x: hero.x + way.x * 60, y: hero.y + way.y * 60 });
    const risk = foes.reduce((sum, foe) => sum + (60 / (distance(foe, there) || 1)) ** 3, distance(aim, there) / 100);
    if (risk >= least) continue;
    least = risk;
    best = way;
  }
  return best;
}
