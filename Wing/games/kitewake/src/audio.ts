import type {Play3DGame} from '@egret/3d';
import {session} from './session.ts';

export function configureAudio(game:Play3DGame){
  for(const row of session.data.sounds){
    game.sfx.define(row.id,row.notes.length===1?row.notes[0]:row.notes);
  }
}
export function playMood(game:Play3DGame,id:string){
  const song=session.data.menuMusic.find(row=>row.id===id);
  if(!song)return;
  void game.music.play({mood:song.mood,seed:song.seed,tempo:song.tempo,bars:song.bars});
  game.music.intensity=song.intensity;
}
