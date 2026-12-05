// The game playing itself, when Wing checks it (`wing.autoplay`): it starts at once, and the arena moves the hero with
// `steer` toward the nearest foe and strikes when one is in reach. A new system keeps it playing: its choices are
// made here too.
import type { Play3DGame, PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';

let wait = 0;

export function autoplay(seconds: number, game: Play3DGame, wing: WingContext<Play3DGame>): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.4;
  if (wing.scenes.current === 'title') void wing.scenes.goto('arena');
}

/** Where the hero heads while the game plays itself, on the ground (`x`, and `y` for z), and whether to strike. */
export function steer(hero: PlayThing3D, foes: readonly PlayThing3D[]): { x: number; y: number; strike: boolean } {
  const nearest = [...foes].sort(
    (a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z)
  )[0];
  if (!nearest) return { x: 0, y: 0, strike: false };
  const dx = nearest.x - hero.x;
  const dz = nearest.z - hero.z;
  const length = Math.hypot(dx, dz) || 1;
  return length < 1.8 ? { x: 0, y: 0, strike: true } : { x: dx / length, y: dz / length, strike: false };
}
