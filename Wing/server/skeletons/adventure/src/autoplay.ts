// The game playing itself, when Wing checks it (`wing.autoplay`): the hero heads for the foe of the next quest, goes
// back to rest when hurt, and fights each round, until every quest is done or the hero falls. A new system keeps it
// playing: its choices are made here too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { rest, round, travel } from './rules.ts';
import { place, state } from './state.ts';

let wait = 0;

/** The next place on the shortest road from `from` to `to`; `from` when there is none. */
function stepToward(from: string, to: string): string {
  const back = new Map<string, string>([[from, from]]);
  const queue = [from];
  while (queue.length) {
    const at = queue.shift() as string;
    if (at === to) break;
    for (const next of place(at)?.links || []) {
      if (!back.has(next)) {
        back.set(next, at);
        queue.push(next);
      }
    }
  }
  let step = to;
  if (!back.has(to)) return from;
  while (back.get(step) !== from && step !== from) step = back.get(step) as string;
  return step;
}

export function autoplay(seconds: number, game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.4;
  const scene = wing.scenes.current;
  if (scene === 'title') void wing.scenes.goto('world');
  else if (scene === 'battle') {
    const result = round(game, state.hero.hp < state.hero.maxHp * 0.25);
    if (result !== 'going') void wing.scenes.goto(state.outcome === 'playing' ? 'world' : 'end');
  } else if (scene === 'world' && state.outcome === 'playing') {
    const home = state.places[0]?.id || state.place;
    if (state.hero.hp < state.hero.maxHp * 0.5) {
      if (state.place === home) rest();
      else travel(stepToward(state.place, home));
      return;
    }
    const quest = state.quests.find(entry => !state.done.includes(entry.id));
    const target = state.places.find(entry => entry.foe === quest?.foe);
    if (!target) return;
    if (travel(stepToward(state.place, target.id)) === 'fight') void wing.scenes.goto('battle');
  }
}
