import type { Play3DGame } from '@egret/3d';
import { createBrowserAudio } from '@egret/engine/web/audio';
import type { WingContext } from '@egret/wing/runtime';
import type { TrackRow } from './defaults.ts';

/** Three four-bar recordings share a sample clock. Muting a stem keeps its place in the bar. */
export function startCourseMusic(game:Play3DGame,w:WingContext<Play3DGame>,track:TrackRow){
  game.music.stop(.18);
  const fallback=()=>game.music.play({mood:'tense',seed:track.id,tempo:track.tempo,bars:4});
  let audio:ReturnType<typeof createBrowserAudio>;
  try { audio=createBrowserAudio({buses:['music']}); }
  catch { void fallback();return {mix(_lastLap:boolean,_overWater:boolean,_starting:boolean){},dispose(){}}; }
  const bus=audio.mixer.bus('music');
  // Make room for the start cues without restarting the score or overriding mute.
  let starting=true;
  const level=(preference:number)=>preference*(starting ? .39 : .70);
  bus.setVolume(level(w.settings.values.music));
  let paused=false;
  const pauseCheck=setInterval(()=>{
    if(paused===w.pause.paused)return;
    paused=w.pause.paused;
    if(paused)audio.mixer.suspend('race');else audio.mixer.resume('race');
  },100);
  const off=w.settings.onChange(v=>bus.setVolume(level(v.music)));
  const abort=new AbortController();
  const channels=['music','beat','whistle'].map((part,i)=>({
    url:w.asset(part+'-'+track.art) || new URL('../assets/'+part+'-'+track.art+'.wav',import.meta.url).href,
    line:audio.createInput('music',{volume:i===2?0:1})
  }));
  const sources:AudioBufferSourceNode[]=[];
  let disposed=false;
  async function begin(){
    const buffers=await Promise.all(channels.map(async channel=>{
      const response=await fetch(channel.url,{signal:abort.signal});
      if(!response.ok)throw new Error(String(response.status));
      return audio.context.decodeAudioData(await response.arrayBuffer());
    }));
    if(disposed)return;
    const at=audio.context.currentTime+.035;
    buffers.forEach((buffer,i)=>{
      const source=audio.context.createBufferSource();
      source.buffer=buffer;source.loop=true;
      source.playbackRate.value=track.tempo*buffer.duration/(60*16);
      source.connect(channels[i].line.input);
      sources.push(source);source.start(at);
    });
  }
  void begin().catch(()=>{
    if(!disposed)void fallback();
  });
  let lastLap=false,overWater=false;
  const handle={
    mix(finalLap:boolean,quiet:boolean,onGrid:boolean){
      if (starting!==onGrid) {
        starting=onGrid;
        bus.setVolume(level(w.settings.values.music), {fade:.32});
      }
      if(lastLap!==finalLap)channels[2].line.setVolume(finalLap?.8:0,{timeConstant:.055});
      if(overWater!==quiet)channels[1].line.setVolume(quiet?0:1,{timeConstant:.035});
      lastLap=finalLap;overWater=quiet;
    },
    dispose(){
      if(disposed)return;
      disposed=true;clearInterval(pauseCheck);abort.abort();off();
      for(const source of sources){source.stop();source.disconnect();}
      for(const channel of channels)channel.line.dispose();
      audio.dispose();
    }
  };
  // It ends with the race's screen, as the race's own takedown ends it; the game's scope lasts as long as the game.
  w.scenes.scope.use(handle);
  return handle;
}
