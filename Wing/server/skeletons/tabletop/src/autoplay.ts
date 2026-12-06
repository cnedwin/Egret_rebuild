// The game playing itself, when Wing checks it (`wing.autoplay`): the player's seat plays as a fair player would, the
// first piece it may play, drawing when it has none, and it goes on through each hand's result to the end of the game.
// It does not see the other hands. A new system keeps it playing: its choices are made here too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { afterHand, playable, startHand } from './rules.ts';
import { drawMine, playMine } from './scenes/table.ts';
import { state } from './state.ts';

let wait = 0;

export function autoplay(seconds: number, game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.3;
  const scene = wing.scenes.current;
  if (scene === 'title') {
    startHand(() => game.random.next());
    void wing.scenes.goto('table');
  } else if (scene === 'result') {
    afterHand(() => game.random.next());
    void wing.scenes.goto(state.outcome === 'playing' ? 'table' : 'end');
  } else if (scene === 'table' && state.turn === 0 && !state.handOver) {
    const can = playable(0);
    if (can.length) playMine(game, can[0]);
    else drawMine(game);
  }
}
