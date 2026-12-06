import { encodeScore, type Note } from './morning-score.ts';
import type { MusicOptions, PlayGame } from '@egret/2d';

export type Recipe = Parameters<PlayGame['sfx']['define']>[1];
export interface MusicRow {
  id:string;
  play:MusicOptions & {tempo:number};
  intensity:number;
  notes:Note[];
  ending?:Note[];
  finale?:Note[];
  fittings?:Record<string,Recipe>;
}
export function scoreNotes(song:MusicRow, finale=false):Note[] {
  return song.notes.concat((finale ? song.finale : song.ending) ?? []);
}
export function renderScore(song:MusicRow, finale=false, rate=16000) {
  return encodeScore(scoreNotes(song,finale),song.play.tempo,rate);
}
