import type { MusicOptions, PlayGame, SfxRecipe, SfxTone, SfxWave } from '@egret/2d';
import { recitalPitch } from './recital.ts';

import { playSceneMusic, type Mood } from './scene-music.ts';
const scores: Record<Mood, MusicOptions> = {
  front: { mood: 'calm', tempo: 58, seed: 'reed-lamp', bars: 4 },
  table: { mood: 'mystery', tempo: 72, seed: 'stone-steps', bars: 8 },
  host: { mood: 'tense', tempo: 66, seed: 'lamp-keeper', bars: 4 },
  shop: { mood: 'calm', tempo: 88, seed: 'paper-stall', bars: 4 },
  win: { mood: 'triumph', tempo: 72, seed: 'first-light', bars: 4 },
  loss: { mood: 'mystery', tempo: 54, seed: 'quiet-reeds', bars: 4 },
};

function tone(wave: SfxWave, from: number, to: number, seconds: number, volume: number, decay = 4): SfxTone {
  return { wave, from, to, seconds, volume, decay };
}

// Narrow noise bands suggest paper friction. A shorter triangle transient accompanies the stamp. Each recipe is
// keyed by the sound's full name, so Wing finds its audio_sfx slot in the code and a file there replaces it.
const effects: Record<string, SfxRecipe> = {
  'sfx-open': tone('noise', 980, 1800, .20, .18),
  'sfx-ui': tone('triangle', 530, 280, .075, .28, 7),
  'sfx-pick': [tone('noise', 2850, 568, .058, .19, 3), tone('triangle', 474, 291, .072, .24, 5)],
  'sfx-lift': tone('noise', 1740, 720, .08, .13),
  'sfx-place': tone('noise', 620, 210, .09, .22),
  'sfx-deal': tone('noise', 880, 2300, .13, .19),
  'sfx-discard': tone('noise', 1700, 220, .22, .26),
  'sfx-submit': [tone('noise', 1310, 330, .048, .3), tone('triangle', 183, 61, .135, .42, 4)],
  'sfx-glyph': tone('noise', 2100, 910, .04, .12, 7),
  'sfx-seal': [tone('noise', 1220, 365, .021, .24, 3), tone('triangle', 155, 62, .086, .58, 4)],
  // A short overtone at the nail gives way to the ringing string. Both
  // parts use the event's pitch and follow the player's sound-effects level.
  'sfx-step': [tone('triangle', 895, 881, .022, .27, 3),
    { ...tone('triangle', 295, 293.665, .31, .47, 4.2), noise: .012 }],
  'sfx-bloom': tone('noise', 160, 460, .32, .19, 1.5),
  'sfx-burn': [tone('noise', 1850, 530, .13, .18, 2), tone('sine', 880, 880, .31, .19, 3)],
  'sfx-fee': tone('triangle', 690, 910, .15, .30),
  'sfx-buy': tone('triangle', 620, 420, .10, .35),
  'sfx-edit': tone('noise', 510, 1530, .19, .20),
  'sfx-read': tone('noise', 1500, 500, .18, .18),
  'sfx-no': tone('triangle', 150, 100, .11, .25),
  'sfx-win': [tone('sine', 587, 587, .10, .35), tone('triangle', 880, 880, .33, .32)],
  'sfx-loss': tone('triangle', 196, 146.8, .52, .32, 2.4),
};

const initialized = new WeakSet<PlayGame>();
function prepare(game: PlayGame): void {
  if (initialized.has(game)) return;
  initialized.add(game);
  for (const [name, recipe] of Object.entries(effects)) game.sfx.define(name, recipe);
}

export function music(game: PlayGame, mood: Mood): void {
  prepare(game);
  game.music.intensity = { front: .27, table: .44, host: .60, shop: .53, win: .79, loss: .18 }[mood];
  playSceneMusic(mood,()=>{void game.music.play(scores[mood]);});
}

export function sfx(game: PlayGame, name: string, pitch = 1): void {
  prepare(game);
  game.sfx.play(name.startsWith('sfx-') ? name : 'sfx-' + name, { pitch });
}

// Five notes per octave, one new note per scoring event. Silence does not consume a step.
export function scoreTone(game: PlayGame, index: number): void {
  sfx(game, 'step', recitalPitch(index));
}
