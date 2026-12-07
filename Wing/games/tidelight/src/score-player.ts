import {createBrowserAudio} from '@egret/2d';
import type {AudioSound, PlayGame} from '@egret/2d';
import {renderScore} from './chapter-score.ts';
import type {MusicRow} from './chapter-score.ts';

const scores=new WeakMap<MusicRow,Map<boolean,Uint8Array>>();
function score(mood:MusicRow,finale:boolean) {
  let cache=scores.get(mood);
  if(!cache) scores.set(mood,cache=new Map());
  if(!cache.has(finale)) cache.set(finale,renderScore(mood,finale));
  return cache.get(finale)!;
}

/** A short authored piece on an engine music bus. The procedural native song
 * remains audible until this mixer's output has actually unlocked. */
export function startScorePlayer(game:PlayGame,custom:()=>boolean,restoreNative:()=>void,mood:MusicRow,finale:boolean) {
  let active=true,playing=false,paused=false,gain=-1,frame=0,revision=0;
  const audio=createBrowserAudio({buses:['music'],pauseWhenHidden:true,onError:()=>{if(active) fallback();}});
  const mixer=audio.mixer,bus=mixer.bus('music');
  let queued:AudioSound|undefined,previous:AudioSound|undefined;
  function dispose() {
    if(!active) return;
    active=false;
    cancelAnimationFrame(frame);
    audio.dispose();
  }
  function fallback() {
    if(!active) return;
    dispose();
    restoreNative();
  }
  function tick() {
    if(!active) return;
    if(game.scope.state!=='open') {dispose();return;}
    if(custom()) {fallback();return;}
    const volume=game.sfx.muted ? 0 : game.music.volume;
    if(gain!==volume) {gain=volume;bus.setVolume(volume);}
    if(paused!==game.paused) {
      paused=game.paused;
      if(paused) mixer.music?.pause();else mixer.music?.resume();
    }
    if(queued && !paused && mixer.state==='running') {
      if(!playing) game.music.stop(.12);
      mixer.playMusic(queued,{loop:true,fade:.075});
      previous?.release();
      previous=queued;queued=undefined;playing=true;
    }
    frame=requestAnimationFrame(tick);
  }
  async function select(resolved:boolean) {
    const mine=++revision;
    try {
      const sound=await mixer.decode(score(mood,resolved));
      if(!active || revision!==mine) {sound.release();return;}
      queued?.release();
      queued=sound;
    } catch {if(mine===revision) fallback();}
  }
  game.scope.use({dispose});
  // When this is a later scene, the host may already have accepted a gesture.
  // Older mobile browsers keep this promise pending until the next real tap.
  if('resume' in audio.context) void (audio.context as AudioContext).resume().catch(()=>{});
  void select(finale);
  tick();
  return {dispose,resolve:()=>void select(true)};
}
