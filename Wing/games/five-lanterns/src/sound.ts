import type { PlayGame, SfxRecipe } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

// Fast transients for jade, cracks and silk. Keep the well arrival audible
// after the initial impact without stacking one voice per matched cell.
const sounds: Record<string, SfxRecipe> = {
  select: {wave:'sine',from:1420,to:693,seconds:.047,noise:.1,decay:3},
  return: {wave:'triangle',from:341,to:96,seconds:.14,noise:.22},
  swap: [{wave:'noise',from:460,to:2280,seconds:.06,volume:.52},
    {wave:'sine',from:964,to:652,seconds:.039,decay:4}],
  match: [{wave:'sine',from:231,to:59,seconds:.059,decay:4},
    {wave:'triangle',from:1982,to:819,noise:.22,seconds:.083,decay:4}],
  cascade: [{wave:'triangle',from:294,to:46,seconds:.089,noise:.25},
    {wave:'sine',from:2160,to:1370,seconds:.101,noise:.14,decay:3}],
  energy: {wave:'sine',from:1046,to:1046,seconds:.143,noise:.016,decay:3,volume:.66},
  shuffle: {wave:'noise',from:1106,to:303,seconds:.188,decay:2},
  card: {wave:'noise',from:2110,to:303,seconds:.108,noise:.7,volume:.58},
  drop: [{wave:'noise',from:352,to:1800,seconds:.064},{wave:'sine',from:1384,to:992,seconds:.14,decay:4}],
  grow: {wave:'sine',from:367,to:980,seconds:.162,noise:.14},
  shift: {wave:'triangle',from:246,to:1022,seconds:.118,noise:.19},
  break: {wave:'triangle',from:2408,to:224,noise:.54,seconds:.148,decay:4},
  counter: {wave:'triangle',from:124,to:728,noise:.46,seconds:.116},
  cast: [{wave:'noise',from:224,to:1408,seconds:.087},{wave:'sine',from:252,to:72,seconds:.104,decay:4}],
  generation: Array.from({length:5},(_,i)=>({wave:'sine' as const,from:1310+i*109,to:733,
    noise:.084,seconds:i===4?.21:.068,volume:.46,decay:4})),
  link: {wave:'triangle',from:710,to:1681,seconds:.15,noise:.062},
  guard: {wave:'triangle',from:640,to:139,seconds:.147,noise:.3},
  hit: [{wave:'noise',from:1493,to:480,seconds:.04},{wave:'sine',from:174,to:45,seconds:.174,decay:4}],
  turn: {wave:'triangle',from:228,to:109,noise:.19,seconds:.096},
  'turn-back': {wave:'sine',from:763,to:972,seconds:.091,decay:5},
  win: {wave:'sine',from:1140,to:1110,seconds:.47,noise:.04,decay:4},
  loss: {wave:'noise',from:1120,to:61,seconds:.49,volume:.45}
};

// A rising pentatonic answer to each break, capped at the octave even on a long cascade.
const intervals=[0,2,4,7,9,12];
export function wavePitch(wave:number):number {
  return 2**(intervals[Math.min(intervals.length-1,wave)]/12);
}

export function prepareSounds(game:PlayGame):void {
  for (const [name, recipe] of Object.entries(sounds)) game.sfx.define(name, recipe);
}

// Reserve the attack of an important sound. The envelopes run on the audio
// clock even when the simulation is fast-forwarded.
const cueMix:Record<string,[number,number,number]>={
  select:[0,45,.33], return:[2,85,.54], swap:[2,78,.57],
  match:[3,90,.74],cascade:[4,116,.83], energy:[1,75,.49], shuffle:[1,95,.42], card:[0,60,.36],
  drop:[4,180,.66], grow:[2,110,.52], shift:[2,120,.53], break:[5,185,.7],
  counter:[4,125,.66], cast:[3,100,.61], link:[3,125,.5], guard:[2,100,.55],
  hit:[4,110,.69], turn:[1,65,.39], 'turn-back':[1,85,.42],
  generation:[7,230,.76], win:[6,360,.74], loss:[6,340,.7]
};
let protectedUntil=0,priority=-1,lastCue='';
export function cue(game:PlayGame, name:string, pitch=1):void {
  const [rank,hold,volume]=cueMix[name] ?? [1,70,.5];
  const now=performance.now();
  if(now<protectedUntil && (rank<priority || name===lastCue)) return;
  lastCue=name; priority=rank; protectedUntil=now+hold;
  game.sfx.play(name, {pitch,volume});
}


let lastFrame = 0;
let voiceClip:HTMLAudioElement | undefined;
let speaking=false;
let previous: {track:string; position:number} | undefined;
let refreshMix: (()=>void) | undefined;
let stopScore: (()=>void) | undefined;
const scoreScopes=new WeakSet<object>();

export function tickSound():void { lastFrame=performance.now(); }

/** Own the clip's transport when a recording exists, so buffering or rejected speech never ducks music. */
export function speak(wing:WingContext,id:string):void {
  speaking=false;
  voiceClip?.pause();
  voiceClip=undefined;
  refreshMix?.();
  const url=wing.asset(id);
  if(!url || typeof Audio==='undefined') {
    const line = id.slice('voice-'.length);
    wing.say('voice-' + line);
    return;
  }
  if(wing.settings.values.voice<=0) return;
  const clip=new Audio(url);
  voiceClip=clip;
  clip.volume=.9*wing.settings.values.voice;
  const audible=(value:boolean)=>{
    if(voiceClip!==clip) return;
    speaking=value;
    refreshMix?.();
  };
  clip.addEventListener('playing',()=>audible(true));
  for(const event of ['waiting','pause','ended','error']) clip.addEventListener(event,()=>audible(false));
  void clip.play().catch(()=>audible(false));
}

export function startScore(game:PlayGame,wing:WingContext,track:string):void {
  stopScore?.();
  if(!scoreScopes.has(game.scope)) {
    scoreScopes.add(game.scope);
    game.scope.use({dispose(){stopScore?.();}});
  }
  const slot='theme-'+track;
  const source=()=>wing.asset(slot) || new URL('../assets/'+slot+'.wav',import.meta.url).href;
  if(typeof Audio==='undefined')return;
  const music=new Audio();
  music.loop=true;
  music.preload='auto';
  let url='',failed=false,waiting=false,needsGesture=false,held=true,dead=false;
  // A missing file leaves sound effects active. A creator override still takes precedence.
  const play=()=>{
    if(dead || failed || held || waiting || needsGesture || !music.paused || !music.src) return;
    waiting=true;
    void music.play().catch(error=>{
      if(error?.name==='NotAllowedError') needsGesture=true;
    }).finally(()=>{waiting=false;});
  };
  const mix=()=>{
    if(dead) return;
    const now=performance.now();
    held=document.hidden || game.paused || wing.pause.paused || now-lastFrame>650 || !!wing.asset('theme-bgm');
    if(voiceClip) voiceClip.volume=.9*wing.settings.values.voice;
    const duck=speaking && wing.settings.values.voice>0 && !held && !music.paused && !music.muted;
    music.muted=game.sfx.muted;
    music.volume=wing.settings.values.music*(duck ? .21 : .52);
    if(held) {if(!music.paused) music.pause();return;}
    const next=source();
    if(next!==url) {
      url=next; failed=false; music.src=url;
      if(previous?.track===track) {
        try {music.currentTime=previous.position;} catch {}
      }
    }
    play();
  };
  const unlock=()=>{needsGesture=false;mix();};
  const onError=()=>{
    if(dead || failed) return;
    failed=true;
    music.pause();
  };
  const onPlaying=()=>{
    if(held) music.pause();
    if(game.sfx.muted)music.muted=true;
  };
  music.addEventListener('error',onError);
  music.addEventListener('playing',onPlaying);
  document.addEventListener('visibilitychange',mix);
  window.addEventListener('pointerdown',unlock,true);
  window.addEventListener('keydown',unlock,true);
  const unsubscribe=wing.settings.onChange(mix);
  // Wing's menus and the studio can suspend updates independently of the browser's audio clock.
  const timer=window.setInterval(mix,200);
  tickSound(); refreshMix=mix;
  mix();
  stopScore=()=>{
    dead=true; previous={track,position:music.currentTime}; refreshMix=undefined;
    window.clearInterval(timer); unsubscribe();
    window.removeEventListener('pointerdown',unlock,true);
    window.removeEventListener('keydown',unlock,true);
    document.removeEventListener('visibilitychange',mix);
    music.removeEventListener('error',onError);
    music.removeEventListener('playing',onPlaying);
    music.pause();music.removeAttribute('src');music.load();
    stopScore=undefined;
  };
}
