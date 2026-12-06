// The game playing itself, when Wing checks it (`wing.autoplay`): it plays as a fair player would, by the foe's intent,
// which a player sees, a block when a blow is coming, else an attack, and ends its turn when nothing it may play is
// left; after a battle it takes the first card offered. A new system keeps it playing: its choices are made here too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { choosePlay, startRun } from './rules.ts';
import { endPlayerTurn, playFromHand } from './scenes/battle.ts';
import { chooseReward } from './scenes/screens.ts';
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
    startRun(() => game.random.next());
    void wing.scenes.goto('battle');
  } else if (scene === 'battle' && !state.battleOver) {
    const index = choosePlay();
    if (index >= 0) playFromHand(game, index);
    else endPlayerTurn(game);
  } else if (scene === 'reward') {
    chooseReward(game, wing, 0);
  }
}
