// The game playing itself, when Wing checks it (`wing.autoplay`). It plays as a player would, without knowing what
// each person likes: it gets to know the one it likes best so far, learns from how she takes each tone and gift and
// keeps to what pleased her, spends the other parts of the day on what she values, earns money for a gift and buys
// one. A new system keeps it playing: its choices are made here too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { giveGift, nextLine, startGame } from './rules.ts';
import { act, visit } from './scenes/day.ts';
import { answer, leave } from './scenes/talk.ts';
import { personOf, placeOf, state, type Tone } from './state.ts';

const TONES: Tone[] = ['polite', 'close', 'quiet'];
let wait = 0;
/** What the self-play has learned of each person: how she took each tone it tried. */
const learned: Record<string, Partial<Record<Tone, number>>> = {};
/** The day the self-play last talked to each person. */
const metOn: Record<string, number> = {};

/** The tone to answer a person in: the best she has taken so far, else one not tried yet. */
function toneFor(id: string): Tone {
  const known = learned[id] ?? {};
  const best = TONES.filter(tone => (known[tone] ?? 0) > 0).sort((a, b) => (known[b] ?? 0) - (known[a] ?? 0))[0];
  return best ?? TONES.find(tone => known[tone] === undefined) ?? 'polite';
}

/** The person the self-play is getting to know: the one with the most affection, or the first. */
function favourite(): string {
  return [...state.people].sort((a, b) => (state.affection[b.id] ?? 0) - (state.affection[a.id] ?? 0))[0]?.id ?? '';
}

export function autoplay(seconds: number, game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.3;
  const scene = wing.scenes.current;
  if (scene === 'title') {
    startGame();
    void wing.scenes.goto('day');
  } else if (scene === 'day') {
    // Someone to talk to now, once a day each: the favourite if she is here, else anyone here not met yet.
    const here = state.people.filter(person => placeOf(person) && metOn[person.id] !== state.day);
    const chosen =
      here.find(person => person.id === favourite()) ?? here.find(person => !(state.affection[person.id] > 0));
    if (chosen) {
      metOn[chosen.id] = state.day;
      return visit(wing, chosen.id);
    }
    const values = personOf(favourite())?.values;
    const price = Math.min(...state.gifts.map(gift => gift.price));
    if (!state.bag.length && state.money >= price) return act(game, wing, 'shop');
    if (state.money < price) return act(game, wing, 'work');
    act(game, wing, values === 'fitness' ? 'train' : values === 'charm' ? 'work' : 'class');
  } else if (scene === 'talk' && state.talk) {
    const talk = state.talk;
    if (talk.step === 'lines') nextLine();
    else if (talk.step === 'choose') {
      if (state.bag.length && !talk.reaction) return giveGift();
      const tried = toneFor(talk.person);
      const before = state.affection[talk.person] ?? 0;
      answer(game, tried);
      learned[talk.person] = { ...learned[talk.person], [tried]: (state.affection[talk.person] ?? 0) - before };
    } else leave(wing);
  }
}
