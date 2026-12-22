// The game playing itself, when Wing checks it (`wing.autoplay`). It plays as a fair player would, without the answers:
// it examines every clue of a case, fills each blank with a word the clues leave it, and checks the page; when that is
// refused, it works out the next from the clues and what was said (`deduce` of the rules). It asks for a hint on each
// blank the clues leave open. It does not try one word after another: that is the lazy way to play, which a rule test
// holds this one against. A new system keeps it playing: its choices are made here too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { deduce, fill, hint, leftFor, nextCase } from './rules.ts';
import { checkPage } from './scenes/dossier.ts';
import { examineClue } from './scenes/scene.ts';
import { current, state } from './state.ts';

let wait = 0;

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
    const page = deduce();
    const unsure = open.blanks.find(blank => leftFor(blank.id).length > 1 && !state.hintLevel[blank.id]);
    const next = open.blanks.find(blank => state.filled[blank.id] !== page?.[blank.id]);
    if (!page) void wing.scenes.goto('scene');
    else if (unsure) hint(unsure.id);
    else if (next) fill(next.id, page[next.id]);
    else checkPage(game, wing);
  } else if (scene === 'closed') {
    nextCase();
    void wing.scenes.goto(state.outcome === 'playing' ? 'scene' : 'end');
  }
}
