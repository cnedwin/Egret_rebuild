import type { MusicOptions, PlayGame, SfxRecipe } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

const sounds: Record<string, SfxRecipe> = {
  select: { wave:'triangle', from:480, to:660, seconds:.055, volume:.24 },
  return: [{wave:'triangle',from:350,to:330,seconds:.062},{wave:'triangle',from:247,to:215,seconds:.09}],
  swap: [{wave:'triangle',from:825,to:500,seconds:.033,noise:.16},{wave:'sine',from:630,to:490,seconds:.07}],
  match: [{wave:'sine',from:523,seconds:.065},{wave:'triangle',from:659,to:785,seconds:.12}],
  energy: { wave:'sine', from:880, to:1175, seconds:.14, volume:.3 },
  shuffle: [{wave:'noise',from:610,to:240,seconds:.065},{wave:'noise',from:760,to:285,seconds:.08},
    {wave:'noise',from:510,to:155,seconds:.115}],
  card: { wave:'triangle', from:500, to:325, noise:.5, seconds:.08 },
  drop: [{wave:'triangle',from:540,to:360,noise:.24,seconds:.07},{wave:'sine',from:1047,to:1175,seconds:.18}],
  grow: [{wave:'sine',from:523,seconds:.075},{wave:'triangle',from:659,to:784,seconds:.18}],
  shift: {wave:'sine',from:415,to:830,seconds:.22,decay:1.3},
  break: [{wave:'triangle',from:1580,to:580,noise:.28,seconds:.075},{wave:'sine',from:986,to:740,seconds:.12}],
  counter: [{wave:'triangle',from:190,to:130,seconds:.07},{wave:'triangle',from:490,to:700,seconds:.13}],
  cast: { wave:'triangle', from:190, to:880, noise:.13, seconds:.14 },
  generation: [523,587,659,784,880].map((from,i)=>({
    wave:i===4?'sine':'triangle',from,to:from*1.002,seconds:i===4?.32:.12,
    volume:i===4?.58:.42,decay:i===4?3:2
  })),
  link: [{wave:'sine',from:659,to:660,seconds:.09,volume:.35},
    {wave:'triangle',from:988,to:990,seconds:.17,volume:.28}],
  guard: { wave:'triangle', from:248, to:184, seconds:.23, decay:5 },
  hit: { wave:'triangle', from:184, to:58, noise:.35, seconds:.15 },
  turn: {wave:'triangle',from:262,to:222,noise:.10,seconds:.13},
  'turn-back': [{wave:'triangle',from:330,to:307,seconds:.085},{wave:'sine',from:440,to:392,seconds:.13}],
  win: [{wave:'sine',from:523,seconds:.13},{wave:'sine',from:659,seconds:.15},{wave:'triangle',from:784,seconds:.42}],
  loss: [{wave:'triangle',from:311,to:262,seconds:.22},{wave:'sine',from:196,to:131,seconds:.38}]
};

export function prepareSounds(game:PlayGame):void {
  for (const [name, recipe] of Object.entries(sounds)) game.sfx.define(name, recipe);
}

// Reserve the attack of an important sound. The envelopes run on the audio
// clock even when the simulation is fast-forwarded.
const cueMix:Record<string,[number,number,number]>={
  select:[0,45,.33], return:[2,85,.54], swap:[2,78,.57],
  match:[3,90,.63], energy:[0,75,.36], shuffle:[1,95,.42], card:[0,60,.36],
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

const arrangements: Record<string,MusicOptions> = {
  hearth:{mood:'calm',tempo:76}, stone:{mood:'battle',tempo:88}, tide:{mood:'mystery',tempo:72},
  choice:{mood:'calm',tempo:66}, home:{mood:'triumph',tempo:76}, ash:{mood:'mystery',tempo:64}
};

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
  const fallback = () => {
    game.music.intensity = track==='stone' ? .73 : track==='home' ? .85 : .44;
    void game.music.play({...arrangements[track],seed:slot,bars:4});
  };
  if(typeof Audio==='undefined') {fallback();return;}
  const music=new Audio();
  music.loop=true;
  music.preload='auto';
  let url='',failed=false,waiting=false,needsGesture=false,held=true,dead=false;
  let ownsFallback=false;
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
    if(!wing.asset('theme-bgm')) {fallback();ownsFallback=true;}
  };
  const onPlaying=()=>{
    if(held) music.pause();
    if(ownsFallback){game.music.stop(.35);ownsFallback=false;}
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
