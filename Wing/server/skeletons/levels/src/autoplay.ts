// The game playing itself, when Wing checks it (`wing.autoplay`): it starts at once, and the level leads the player
// with `steer`, as a fair player would, to the pickups, then the goal, round the hazards and out of the enemies' way.
// A rule test plays with `steer` too, so it reads the board and asks nothing of the engine. A new system keeps the game
// playing: its choices are made here too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { Board, Spot } from './state.ts';

let wait = 0;

export function autoplay(seconds: number, game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.4;
  if (wing.scenes.current === 'title') void wing.scenes.goto('level');
}

const WAYS = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 }
];

/**
 * Where a fair player heads: a direction of length 1, or none. It goes from tile to tile to the nearest pickup, or to
 * the goal when none is left, and into no tile that an enemy is near. How near is left to chance at every look, as a
 * person judges it now better, now worse: an enemy catches it now and then.
 */
export function steer({ map, player, pickups, enemies, goal }: Board, random: () => number): Spot {
  const tile = (spot: Spot) => `${Math.floor(spot.x)} ${Math.floor(spot.y)}`;
  const away = (from: Spot, to: Spot) => Math.hypot(to.x - from.x, to.y - from.y);
  const berth = 0.8 + random();
  // Looked for from the pickups outward: the first tile found next to the player's is on the shortest way.
  const open: Spot[] = pickups.length ? [...pickups] : goal ? [goal] : [];
  const seen = new Set(open.map(tile));
  for (const spot of open) {
    if (enemies.some(enemy => away(enemy, spot) < berth)) continue;
    const near = WAYS.map(way => ({ x: spot.x + way.x, y: spot.y + way.y }));
    if ([spot, ...near].some(next => tile(next) === tile(player))) {
      const length = away(player, spot) || 1;
      return { x: (spot.x - player.x) / length, y: (spot.y - player.y) / length };
    }
    for (const next of near) {
      if (seen.has(tile(next)) || '#x'.includes(map[Math.floor(next.y)]?.[Math.floor(next.x)] ?? '#')) continue;
      seen.add(tile(next));
      open.push(next);
    }
  }
  return { x: 0, y: 0 };
}
