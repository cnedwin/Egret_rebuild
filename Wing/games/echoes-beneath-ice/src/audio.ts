import type { Game,Wing } from './presentation.ts';
import type {createBrowserAudio, AudioSound, SfxRecipe} from '@egret/3d';
import {catalog,enemyMove,rewardFor} from './data.ts';
import type { CombatEvent } from './duelInput.ts';
import type { RiposteCue } from './duelGuide.ts';
export function prepareAudio(g:Game,w:Wing,makeAudio:typeof createBrowserAudio) {
  if(!players.has(g.canvas))players.set(g.canvas,lakePlayer(g,w,makeAudio));
  g.sfx.define('iceThump',[{wave:'sine',from:122,to:40,seconds:.16,volume:.64,noise:.12},
    {wave:'noise',from:4400,to:350,seconds:.28,volume:.19}]);
  for(const {id,recipe} of catalog.soundCues) g.sfx.define(id,recipe as SfxRecipe);
  g.sfx.define('iceStep',[{wave:'triangle',from:310,to:106,seconds:.12,volume:.5,noise:.17,decay:3}]);
  // 只借本岸器物的起音。完整还声仍留给胜利，不在交锋中加载录音或拖出长尾。
  for(const {bossId,echoSound} of catalog.rewards){
    const recipe=catalog.soundCues.find(c=>c.id===echoSound)?.recipe;
    const onset=Array.isArray(recipe)?recipe[0]:recipe;
    g.sfx.define('iceAnswer-'+bossId,[
      {wave:'sine',from:806,to:1210,seconds:.15,volume:.32,decay:3},
      ...(onset?[{...onset,seconds:Math.min(.11,onset.seconds)}]:[])
    ] as SfxRecipe);
  }
}

/** 让开触刃的第一声。每次弹反各响一次，冰上反复进出剑距不连响。 */
export function riposteNotes() {
  let parry=-1,age=0,approached=false,answered=false;
  return (count:number,bossId:string,cue:RiposteCue|undefined,dt:number)=>{
    if(parry!==count){
      parry=count;age=0;approached=answered=false;
    }else age+=dt;
    if(age<.075)return;
    if(cue?.kind==='step'&&!approached){
      approached=true;
      return 'iceStep';
    }
    if(cue?.kind==='ready'&&!answered){
      answered=true;
      return 'iceAnswer-'+bossId;
    }
  };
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
// Only the most recent scene may start a loop. Keep the loaded sound when revisiting a shore.
function lakePlayer(g:Game,w:Wing,makeAudio:typeof createBrowserAudio) {
    const requests=new AbortController();
    const audio=makeAudio({buses:['music'],pauseWhenHidden:true});
    const mixer=audio.mixer;
    const tracksByUrl=new Map<string,Promise<AudioSound>>();
    let lastVolume=-1, revision=0, paused=false, queued:AudioSound|undefined, last='', frame=0;
    function update(){
        const volume=g.sfx.muted ? 0 : w.settings.values.music;
        if(volume!==lastVolume){mixer.master.setVolume(volume);lastVolume=volume;}
        if(paused!==w.pause.paused){
            paused=w.pause.paused;
            if(paused)mixer.suspend('game-pause');else mixer.resume('game-pause');
        }
        if(queued&&!paused&&mixer.state==='running'){
            mixer.playMusic(queued,{loop:true,fade:.24,volume:.54});
            queued=undefined;
        }
        frame=requestAnimationFrame(update);
    }
    update();
    g.scope.use({dispose(){
        revision++;
        if(players.get(g.canvas)===player)players.delete(g.canvas);
        requests.abort();
        cancelAnimationFrame(frame);
        audio.dispose();
    }});
    function stop(fade:number){
        ++revision;
        queued=undefined;
        last='';
        mixer.stopMusic({fade});
    }
    const player={stop,async play(slot:string){
        const url=w.asset(slot.slice(4)+'-bgm') || w.asset(slot);
        if(!url){stop(.25);return;}
        if(last===url)return;
        const ticket=++revision;
        last=url;
        queued=undefined;
        if('resume' in audio.context)void (audio.context as AudioContext).resume().catch(()=>{});
        try{
            let task=tracksByUrl.get(url);
            if(!task){
                task=fetch(url,{signal:requests.signal}).then(async response=>{
                    if(!response.ok)throw Error('Music '+response.status);
                    return mixer.decode(await response.arrayBuffer());
                });
                tracksByUrl.set(url,task);
            }
            const sound=await task;
            if(ticket===revision)queued=sound;
        }catch(error){
            if(!requests.signal.aborted)console.warn('Music unavailable',slot,error);
            tracksByUrl.delete(url);
            if(ticket===revision)stop(.15);
        }
    }};
    return player;
}
const players=new WeakMap<HTMLCanvasElement,ReturnType<typeof lakePlayer>>();

export function score(g:Game,slotId:string) {
  const deck=players.get(g.canvas);
  if(!catalog.music.some(piece=>piece.id===slotId)){deck?.stop(.15);return;}
  void deck?.play('ice-'+slotId.replace(/-bgm$/,''));
}
