import { playRecordedLine } from './scenes/print-bindings.ts';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

import { gameRows, content } from './data.ts';
import { W } from './stage.ts';

export function keeperVoiceId(cue:'start'|'fuse') {
  return 'voice-'+content.hero.id+'-'+cue;
}
export function keeperLine(w:WingContext,cue:'start'|'fuse') {
  const voice=gameRows<{id:string;zh:string;en:string}>(w,'voices').find(row=>row.id===keeperVoiceId(cue));
  return voice?.[w.language==='en'?'en':'zh']??'';
}

interface VoiceLine { id:string; zh:string; en:string; rate:number; pitch:number; preferredVoice:string }
let speaking:SpeechSynthesisUtterance|undefined;
export function speakKeeper(w:WingContext,cue:'start'|'fuse') {
  const id=keeperVoiceId(cue);
  const synth=typeof window==='undefined'?undefined:window.speechSynthesis;
  if(speaking && synth) { synth.cancel(); speaking=undefined; }
  if(w.settings.values.voice<=0 || playRecordedLine(w,id) || !synth || typeof SpeechSynthesisUtterance==='undefined') return;
  const line=gameRows<VoiceLine>(w,'voices').find(row=>row.id===id);
  if(!line) return;
  const lang=w.language==='en'?'en':'zh';
  const utterance=new SpeechSynthesisUtterance(line[lang]);
  utterance.lang=lang==='zh'?'zh-CN':'en-US';
  const voices=synth.getVoices().filter(v=>v.localService && v.lang.toLowerCase().startsWith(lang));
  // 角色音轨可由创作者换录。缺少录音时只调用设备上已有的本地发声人，离线字幕始终跟同一行。
  const voice=voices.find(v=>line.preferredVoice && v.name.toLowerCase().includes(line.preferredVoice.toLowerCase()))??voices[0];
  if(!voice) return;
  utterance.voice=voice;
  utterance.rate=line.rate??1;utterance.pitch=line.pitch??1;utterance.volume=w.settings.values.voice;
  speaking=utterance;
  utterance.onend=utterance.onerror=()=>{if(speaking===utterance) speaking=undefined;};
  synth.speak(utterance);
}

type Recipe = Parameters<PlayGame['sfx']['define']>[1];
type Score = Parameters<PlayGame['music']['play']>[0];
type Tone = Exclude<Recipe, readonly unknown[]>;
interface Song { id:string; play:Score; intensity:number }
let scores = new Map<string,Song>();
// Wing replaces the PlayGame wrapper on every screen. The mixer and player belong to the same game scope.
const mix = new WeakMap<PlayGame['scope'],{ song:string; intensity:number; hold:number }>();

// Keep the editable master slot and the table score as fallback paths.
// Use one player per street session, including rapid visits to the stall.
const records = new WeakMap<PlayGame['scope'], ReturnType<typeof streetRecord>>();
function streetRecord(game:PlayGame, wing:WingContext) {
  const record = new Audio();
  record.loop=true;
  const events = new AbortController();
  let held=false;
  const options = {capture:true,signal:events.signal};
  let url='', blocked=false, fallback:(()=>void)|undefined;
  function sync() {
    const bus=mix.get(game.scope);
    const level=wing.settings.values.music*(bus && bus.hold>0 ? .16:.44);
    if(record.volume!==level) record.volume=level;
    if (!url || document.hidden || game.paused || wing.pause.paused || !record.volume || game.sfx.muted) {
      held=true;
      if (!record.paused) record.pause();
      return;
    }
    if(held) {blocked=false;held=false;}
    if (record.paused && !blocked) {
      const active=url;
      void record.play().catch(()=>{ if (active===url && record.paused && !held) blocked=true; });
    }
  }
  const unlock=()=>{blocked=false;sync();};
  for (const event of ['pointerdown','keydown']) document.addEventListener(event,unlock,options);
  document.addEventListener('visibilitychange',unlock,options);
  record.addEventListener('error',()=>{
    if (!url) return;
    url=''; fallback?.();
  },options);
  const off=wing.settings.onChange(sync);
  game.scope.use({dispose(){
    events.abort();off();records.delete(game.scope);url='';
    record.pause();record.removeAttribute('src');record.load();
  }});
  return {
    sync,
    cue(id:string, generated:()=>void) {
      const target=id==='boss'||id==='lane' ? wing.asset('festival-lane') :
        id==='mist'||id==='stall' ? wing.asset('festival-stall') : wing.asset('festival-front');
      fallback=generated;
      if(!target || wing.asset('theme-bgm')) {
        record.pause();url='';generated();return;
      }
      if(url!==target) {
        record.pause();url=target;record.src=url;blocked=false;
      }
      sync();
    }
  };
}
export function setupAudio(game:PlayGame,wing:WingContext) {
  // 部分手机异步列出离线语音，开街时先请求一次。
  if(typeof window!=='undefined') window.speechSynthesis?.getVoices();
  // 一行可以是一记短响，也可以接续几枚音头。引擎一次合成整段，再按碰点平移、按弹数升调。
  for(const {id,recipe,tail} of gameRows<{id:string;recipe:Tone;tail?:Tone[]}>(wing,'sounds')) {
    game.sfx.define(id,tail?.length?[recipe,...tail]:recipe);
  }
  scores=new Map(gameRows<Song>(wing,'music').map(row=>[row.id,row]));
  mix.set(game.scope,{song:'',intensity:.6,hold:0});
  if (typeof Audio!=='undefined' && !records.has(game.scope)) records.set(game.scope,streetRecord(game,wing));
}
export function sound(game:PlayGame,id:string,pitch=1,x=W/2) {
  const pan=Math.max(-1,Math.min(1,2*x/W-1));
  game.sfx.play(id,{pitch,pan});
  const bus=mix.get(game.scope);
  if(bus && (id==='salvo'||id==='weave'||id==='breach')) {
    bus.hold=.46;
    game.music.intensity=Math.min(bus.intensity,.28);
  }
}
/** One wooden attack over the low skin note, through the same two editable
 * effects and the player's effects bus. Keep the rail melody audible. */
export function drumSound(game:PlayGame) {
  game.sfx.play('click',{pitch:.63,volume:.8,pan:.28});
  game.sfx.play('step',{pitch:1.24,pan:.28});
}
export function stepAudio(game:PlayGame,dt:number) {
  const bus=mix.get(game.scope);
  records.get(game.scope)?.sync();
  if(!bus || bus.hold<=0) return;
  bus.hold=Math.max(0,bus.hold-dt);
  if(bus.hold===0) game.music.intensity=bus.intensity;
}
export function music(game:PlayGame,id:string) {
  const song=scores.get(id);
  const bus=mix.get(game.scope);
  if(!song || !bus || bus.song===id) return;
  bus.song=id;
  bus.intensity=song.intensity??.68;
  bus.hold=0;
  game.music.intensity=bus.intensity;
  // 同一摊内翻页沿用原曲。切场用引擎淡入下一支曲，音量仍归玩家的设置管理。
  const table=()=>{void game.music.play(song.play).catch(()=>{if(bus.song===id) bus.song='';});};
  const record=records.get(game.scope);
  if(record) record.cue(id,table); else table();
}

export function localizeCredits(wing:WingContext) {
  const en=wing.language==='en';
  for(const row of gameRows<{role:string;name:string;roleZh:string;roleEn:string}>(wing,'credits')) {
    row.role=en?row.roleEn:row.roleZh;
  }
}
