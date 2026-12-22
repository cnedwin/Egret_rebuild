// The game playing itself, when Wing checks it (`wing.autoplay`): it starts a run and acts as a player would, through
// the same functions as the buttons and the keys, until the result shows.
// STAND-IN: the game's own choices take the place of `press`. A new system keeps it playing: its choices are made here
// too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { press } from './scenes/play.ts';
import { begin } from './scenes/screens.ts';

let wait = 0;

export function autoplay(seconds: number, game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.6;
  const scene = wing.scenes.current;
  if (scene === 'title') begin(wing);
  else if (scene === 'play') press(game, wing);
}
