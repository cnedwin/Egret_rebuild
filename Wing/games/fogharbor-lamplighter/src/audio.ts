import type { PlayGame } from '@egret/2d';
import {playScore} from './music.ts';
import type { WingContext } from '@egret/wing/runtime';
import { data } from './data.ts';

const readySounds=new Set<string>();
export function prepareAudio(game: PlayGame): void {
  readySounds.clear();
  for (const {id,recipe} of data.soundEffects){
    game.sfx.define(id,recipe);readySounds.add(id);
  }
}
export function speakKeeper(wing:WingContext,keeper:string,moment:'out'|'fuse'):void {
  const line=data.voiceLines.find(row=>row.id===keeper+'-'+moment);
  if(!line || wing.settings.values.voice<=0)return;
  wing.say('voice-'+line.slot.slice('voice-'.length)+(wing.language==='en'?'-en':''));
}
export function sfx(game: PlayGame, name: string): void {
  if(readySounds.has(name))game.sfx.play(name);
}

export function music(game: PlayGame, theme: string): void {
  playScore(game,theme);
}
