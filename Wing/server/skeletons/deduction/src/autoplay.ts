// The game playing itself, when Wing checks it (`wing.autoplay`). It plays as a player would, without the answers: it
// examines every clue of a case, fills each blank with a word of its colour, and checks; when the page is not true it
// tries the next words in turn, as it cannot tell which blank is wrong, and asks for a hint now and then. A new system
// keeps it playing: its choices are made here too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { fill, full, hint, nextCase, wordsFor } from './rules.ts';
import { checkPage } from './scenes/dossier.ts';
import { examineClue } from './scenes/scene.ts';
import { current, state } from './state.ts';

let wait = 0;
let failed = 0;

/** Puts the next combination of words in the blanks, as an odometer turns: the first blank first. */
function nextCombination(): void {
  for (const blank of current()?.blanks ?? []) {
    const words = wordsFor(blank.id);
    const at = words.indexOf(state.filled[blank.id] ?? '');
    if (at + 1 < words.length) {
      fill(blank.id, words[at + 1]);
      return;
    }
    fill(blank.id, words[0]);
  }
}

export function autoplay(seconds: number, game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.3;
  const scene = wing.scenes.current;
  const open = current();
  if (scene === 'title') void wing.scenes.goto('scene');
  else if (scene === 'scene' && open) {
    const next = open.clues.find(clue => !state.examined.includes(clue.id));
    if (next) examineClue(game, next.id);
    else void wing.scenes.goto('dossier');
  } else if (scene === 'dossier' && open) {
    if (!full()) {
      for (const blank of open.blanks) if (!state.filled[blank.id]) fill(blank.id, wordsFor(blank.id)[0] ?? '');
      if (!full()) void wing.scenes.goto('scene');
      return;
    }
    if (state.lastCheck && state.lastCheck !== 'sealed') {
      failed += 1;
      if (failed % 3 === 0) hint(open.blanks[failed % open.blanks.length].id);
      nextCombination();
      return;
    }
    checkPage(game, wing);
  } else if (scene === 'closed') {
    failed = 0;
    nextCase();
    void wing.scenes.goto(state.outcome === 'playing' ? 'scene' : 'end');
  }
}
