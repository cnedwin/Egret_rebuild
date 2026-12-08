import type { Game,Wing } from './presentation.ts';
import type {MusicMood, SfxRecipe} from '@egret/3d';
import {catalog,enemyMove,rewardFor} from './data.ts';
import type { CombatEvent } from './duelInput.ts';
export function prepareAudio(g:Game) {
  for(const {id,recipe} of catalog.soundCues) g.sfx.define(id,recipe as SfxRecipe);
}

/** The same instrument answers its shore and the closing phrase. The selected sword form can transpose the final note. */
export function playEcho(g:Game,w:Wing,sound:string,pitch=1,signal?:AbortSignal):Promise<void>|void {
  if(signal?.aborted || !w.settings.values.sfx || g.sfx.muted)return;
  const fallback=()=>g.sfx.play(sound,{pitch});
  if(typeof Audio==='undefined')return fallback();
  const source=w.asset('sfx-'+sound) || new URL('../assets/'+sound+'.wav',import.meta.url).href;
  const clip=new Audio(source);
  clip.volume=w.settings.values.sfx;
  clip.preservesPitch=false;
  clip.playbackRate=pitch;
  const unsubscribe=w.settings.onChange(values=>{clip.volume=values.sfx;});
  return new Promise<void>(resolve=>{
    let settled=false;
    const finish=(failed:boolean)=>{
      if(settled)return;
      settled=true;
      clearTimeout(loadTimer);
      clip.onplaying=clip.onended=clip.onerror=clip.onstalled=null;
      signal?.removeEventListener('abort',stop);
      unsubscribe();
      clip.pause();
      if(failed)fallback();
      resolve();
    };
    const stop=()=>finish(false);
    // A replacement asset may be offline. Leave the original synthesized cue available in that case.
    const loadTimer=setTimeout(()=>finish(true),2400);
    clip.onplaying=()=>clearTimeout(loadTimer);
    clip.onended=()=>finish(false);
    clip.onerror=()=>finish(true);
    clip.onstalled=()=>finish(true);
    signal?.addEventListener('abort',stop,{once:true});
    void clip.play().catch(()=>finish(true));
  });
}

/** 蓄力起手无数拍音。落冰、出刃与三道刻痕分别由各自的裁决事件发声。 */
export function combatSound(event:CombatEvent){
  if(event.kind==='telegraph'){
    const family=enemyMove(event.move??'')?.family;
    return family==='charge'?undefined:family;
  }
  if(event.kind==='bossStrike'){
    const sounds=enemyMove(event.move??'')?.strikeSounds;
    return sounds?.[event.tap?.beat??0] ?? sounds?.[0] ?? combatSounds.bossStrike;
  }
  return combatSounds[event.kind];
}
const combatSounds:Partial<Record<CombatEvent['kind'],string>>={
  light:'light',heavy:'heavy',dodge:'slip',guard:'guard',block:'block',stumble:'stumble',
  hit:'hit',hurt:'hurt',deny:'deny',bossStrike:'paddle',chargeBeat:'charge',win:'shore',lose:'fall',
  parry:'parry',riposte:'riposte',break:'poise',rise:'stand',
  execution:'execute',executeHit:'snow',ultimate:'art',phaseBreak:'collapse',phaseRise:'rise',
  floodWarn:'surge',floodSurge:'crest',floodHit:'hurt'
};

/** Return the recovered instruments in journey order. Only the active ending advances its clock. */
export function returnEchoes(shores:readonly string[],ring:(sound:string,shore:string)=>void|Promise<void>,finish:()=>void) {
  let next=0, elapsed=0, finished=false, ringing=false;
  const spacing=.85;
  return (dt:number)=>{
    if(finished)return;
    elapsed+=Math.min(Math.max(0,dt),.2);
    if(next<shores.length && elapsed>=next*spacing){
      const shore=shores[next++];
      const tail=ring(rewardFor(shore).echoSound,shore);
      if(next===shores.length && tail){
        ringing=true;
        void tail.then(()=>{ringing=false;});
      }
    }else if(!ringing && next===shores.length && elapsed>=(next-1)*spacing+1.4){
      finished=true;
      finish();
    }
  };
}
/** Wing 接管已绑定的 BGM 录音；槽清空时引擎恢复最近一次请求的场景乐谱。 */
export function score(g:Game,slotId:string) {
  const row=catalog.music.find(piece=>piece.id===slotId);
  if(!row){g.music.stop();return;}
  g.music.intensity=row.intensity;
  void g.music.play({mood:row.mood as MusicMood,seed:row.seed,tempo:row.tempo,bars:row.bars as 4|8});
}
