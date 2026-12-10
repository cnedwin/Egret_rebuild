import type {PlayGame} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';

interface Cue { id: string; volume: number }
type CuePlayer = (cue:Cue, quiet?:boolean)=>void;
let active: { scope: PlayGame['scope']; play: CuePlayer; stop():void } | undefined;

export function playScore(cue:Cue, quiet=false) {
  active?.play(cue,quiet);
}

/** The owner is the game, not a particular counter or ledger visit.
 * A receipt ducks the same playhead. Rebuilding it would restart the melody. */
export function bindScore(game:PlayGame,w:WingContext) {
  // Wing re-enters setup on every screen but keeps the game scope alive.
  if(active?.scope===game.scope || typeof Audio==='undefined') return;
  active?.stop();
  let current='', level=0;
  let player:HTMLAudioElement|undefined,route='',waiting=false,pending=false,closed=false;
  const failed=new Set<string>();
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
      else if(error?.name!=='AbortError')failed.add(route);
    }).finally(()=>{if(player===track)pending=false;});
  }
  function sync(){
    if(closed || !current)return;
    const url=w.asset('bay-'+current);
    // A custom soundtrack wins. A failed override can fall back to the
    // score for this scene without starting two players or retrying each tick.
    const themeFile=w.asset('theme-bgm');
    const desired=[themeFile,url].find(file=>file && !failed.has(file)) || '';
    if(desired!==route){
      release();route=desired;
      if(desired){
        game.music.stop(0);
        try{
          const track=new Audio();player=track;track.loop=true;track.preload='auto';
          track.onerror=()=>{if(player===track){failed.add(desired);sync();}};
          track.src=desired;
        }catch{
          failed.add(desired);sync();return;
        }
      }
    }
    if(!player)return;
    player.volume=Math.max(0, Math.min(1, level*w.settings.values.music));
    player.muted=w.settings.values.music<=0 || game.sfx.muted;
    if(game.paused || w.pause.paused || (typeof document!=='undefined' && document.hidden)){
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
  const select:CuePlayer=(cue,quiet)=>{
    level=cue.volume*(quiet ? .52 : 1);
    current=cue.id;
    sync();
  };
  active={scope:game.scope,play:select,stop};
  game.scope.use({dispose:stop});
  sync();
}
