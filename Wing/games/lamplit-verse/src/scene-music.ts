import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

export type Mood = 'front' | 'table' | 'host' | 'shop' | 'win' | 'loss';
const tracks: Record<Mood,string> = {
  front:'theme-front', table:'theme-table', host:'theme-host', shop:'theme-shop',
  win:'theme-end', loss:'theme-end-loss'
};

let player: { choose(mood:Mood, fallback:()=>void):void } | undefined;

/** Recorded phrases follow the scene, with play and pause on the same transport.
 * The master BGM slot belongs to Wing and takes precedence if the creator fills it. */
export function prepareSceneMusic(game:PlayGame, wing:WingContext):void {
  if (player || typeof Audio==='undefined') return;
  const audio=new Audio();
  audio.loop=true;
  audio.preload='auto';
  let url='', lastMood:Mood|undefined, waiting=false, held=true, frame=0;
  let fallback: (()=>void)|undefined;
  const signal=game.scope.signal;
  const eventScope=new AbortController();
  function attempt() {
    if (!url || held || waiting || !audio.paused) return;
    waiting=true;
    const requested=url;
    void audio.play().then(()=>{
      if (requested===url) waiting=false;
    }).catch(()=>{
      // An unopened page can decode its theme but only a real gesture unlocks it.
      // The input listener below retries the same cue without restarting the phrase.
    });
  }
  function sync() {
    const paused=document.hidden || game.paused || wing.pause.paused || wing.settings.values.music===0;
    audio.volume=.58*wing.settings.values.music;
    if (paused!==held) {
      held=paused;
      if (held) audio.pause();
      else {waiting=false;attempt();}
    }
  }
  function tick() {
    sync();
    if(!signal.aborted) frame=requestAnimationFrame(tick);
  }
  function unlock() {sync();waiting=false;attempt();}
  audio.addEventListener('error',()=>{
    if (!url)return;
    url='';waiting=false;fallback?.();
  },{signal:eventScope.signal});
  for(const event of ['pointerdown','keydown']) document.addEventListener(event,unlock,{capture:true,signal:eventScope.signal});
  document.addEventListener('visibilitychange',sync,{signal:eventScope.signal});
  const off=wing.settings.onChange(sync);
  tick();
  signal.addEventListener('abort',()=>{
    eventScope.abort();cancelAnimationFrame(frame);off();url='';audio.pause();audio.removeAttribute('src');audio.load();player=undefined;
  },{once:true});
  player={choose(mood,generated){
    const next=wing.asset(tracks[mood]);
    if (wing.asset('theme-bgm') || !next) {
      audio.pause();url='';lastMood=undefined;generated();return;
    }
    if (mood===lastMood && url===next) return;
    lastMood=mood;fallback=generated;
    audio.pause();url=next;waiting=false;
    audio.src=next;sync();attempt();
  }};
}
export function playSceneMusic(mood:Mood, generated:()=>void):void {
  if(player) player.choose(mood,generated);
  else generated();
}
