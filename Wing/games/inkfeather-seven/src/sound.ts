import type { Game } from './data.ts';
import { session } from './session.ts';

export function voices(g: Game) {
  for (const sound of session.content.sounds) g.sfx.define(sound.id, sound.patch);
}

export function music(g: Game, cue: string) {
  const score = session.content.music[cue];
  g.music.intensity = score.intensity;
  void g.music.play({mood:score.mood, seed:score.seed, tempo:score.tempo, bars:score.bars});
}
