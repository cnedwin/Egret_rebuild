// The game playing itself, when Wing checks it (`wing.autoplay`): the player's seat plays as a fair player would, with
// `choose` of the rules, drawing when it has nothing to play, and it goes on through each hand's result to the end of
// the game. It does not see the other hands, nor play the first piece that goes: that is the lazy way to play, which a
// rule test holds this one against. A new system keeps it playing: its choices are made here too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { afterHand, choose, startHand } from './rules.ts';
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
    const index = choose(0);
    if (index >= 0) playMine(game, index);
    else drawMine(game);
  }
}
