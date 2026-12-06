import type {PlayGame} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import {data} from './data.ts';
import {state} from './state.ts';

let wing:WingContext|undefined;
let active:{game:PlayGame;theme:string;stop:()=>void}|undefined;

export function bindMusic(context:WingContext){wing=context;}

export function playScore(game:PlayGame,theme:string):void{
  if(active?.game===game && active.theme===theme)return;
  active?.stop();
  const score=data.scores.find(row=>row.id===theme)??data.scores[0],w=wing;
  const compose=()=>{void game.music.play({mood:score.mood,tempo:score.tempo,seed:score.seed,bars:4}).catch(()=>{});};
  game.music.intensity=score.intensity;
  if(!w || typeof Audio==='undefined'){compose();return;}
  let player:HTMLAudioElement|undefined,route='',failed='',waiting=false,pending=false,closed=false;
  function release(){
    if(player){
      player.onerror=null;player.pause();player.removeAttribute('src');player.load();player=undefined;
    }
    pending=false;waiting=false;
  }
  function start(){
    const track=player;
    if(!track || !track.paused || waiting || pending)return;
    pending=true;
    void Promise.resolve(track.play()).catch(error=>{
      if(player!==track)return;
      if(error?.name==='NotAllowedError')waiting=true;
      else if(error?.name!=='AbortError')failed=route;
    }).finally(()=>{if(player===track)pending=false;});
  }
  function sync(){
    if(closed)return;
    const url=score.slot?w!.asset(score.slot):null;
    // Wing owns the global replacement and pauses the engine score when it takes over.
    const desired=w!.asset('theme-bgm')?'global':url && url!==failed?url:'engine';
    if(desired!==route){
      release();route=desired;
      if(desired==='engine' || desired==='global')compose();
      else{
        game.music.stop(0);
        try{
          const track=new Audio();player=track;track.loop=true;track.preload='auto';
          track.onerror=()=>{if(player===track){failed=desired;sync();}};
          track.src=desired;
        }catch{
          failed=desired;sync();return;
        }
      }
    }
    if(!player)return;
    const moment=state.run?.evolutionScene?.elapsed;
    const hush=w!.scenes.current==='field' && moment!==undefined && moment>=data.rules.evolutionReleaseAt-.18 && moment<data.rules.evolutionReleaseAt;
    const strength=theme==='whale' && game.music.intensity>.9?1:.87;
    player.volume=Math.min(1,game.music.volume*strength);
    player.muted=w!.settings.values.music<=0 || game.sfx.muted || hush;
    if(game.paused || w!.pause.paused || (typeof document!=='undefined' && document.hidden)){
      if(!player.paused)player.pause();
    }else start();
  }
  function unlock(){waiting=false;sync();}
  function suspend(){player?.pause();}
  const unwatch=w.settings.onChange(sync);
  const timer=setInterval(sync,100);
  if(typeof window!=='undefined'){
    window.addEventListener('pointerdown',unlock,true);window.addEventListener('keydown',unlock,true);
    window.addEventListener('pagehide',suspend);window.addEventListener('pageshow',sync);
  }
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',sync);
  function stop(){
    if(closed)return;
    closed=true;clearInterval(timer);unwatch();release();
    if(typeof window!=='undefined'){
      window.removeEventListener('pointerdown',unlock,true);window.removeEventListener('keydown',unlock,true);
      window.removeEventListener('pagehide',suspend);window.removeEventListener('pageshow',sync);
    }
    if(typeof document!=='undefined')document.removeEventListener('visibilitychange',sync);
    if(active?.stop===stop)active=undefined;
  }
  active={game,theme,stop};game.scope.use({dispose:stop});sync();
}
