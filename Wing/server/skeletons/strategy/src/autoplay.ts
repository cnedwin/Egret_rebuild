// The game playing itself, when Wing checks it (`wing.autoplay`): the player's faction is played by the same AI as
// the others, battles are settled by the rules, and the turns run on until the game ends. A new system keeps it
// playing: its choices are made here too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { aiTurn } from './ai.ts';
import { endTurn, settleBattle } from './rules.ts';
import { state } from './state.ts';

let wait = 0;

export function autoplay(seconds: number, game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.5;
  const scene = wing.scenes.current;
  if (scene === 'title') void wing.scenes.goto('map');
  else if (scene === 'battle') {
    settleBattle();
    void wing.scenes.goto(state.winner ? 'end' : 'map');
  } else if (scene === 'map' && !state.winner) {
    aiTurn(state.player);
    endTurn(aiTurn);
    if (state.winner) void wing.scenes.goto('end');
  }
}
