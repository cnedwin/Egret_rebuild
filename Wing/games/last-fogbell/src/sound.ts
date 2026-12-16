import {content,enemyKind} from './data.ts';
import {
  createAudioListener3D, createPositionalAudio3D, createBrowserAudio, synthesizeSfx,
  type AudioSound, type AudioListener3D, type MusicMood, type Play3DGame, type PositionalAudio3D, type SfxRecipe
} from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { state } from './state.ts';

// 两种木敲、两种簧击与失谐铜泛音构成整套港区声纹，音量由 Wing 设置统管。
const recipes: Record<string, SfxRecipe> = {
  cable:[{wave:'noise',from:1580,to:220,seconds:.075,volume:.32,decay:6},
    {wave:'triangle',from:805,to:540,seconds:.115,volume:.3},
    {wave:'saw',from:68,to:154,seconds:.37,volume:.13,noise:.32}],
  dry:{wave:'triangle',from:1280,to:270,seconds:.038,volume:.27,decay:7},
  lift:[{wave:'noise',from:740,to:180,seconds:.15,volume:.19},{wave:'triangle',from:132,to:62,seconds:.68,volume:.35,noise:.2}],
  clockTick:[{wave:'noise',from:1230,to:390,seconds:.026,volume:.23},{wave:'triangle',from:705,to:430,seconds:.066,volume:.22,decay:7}],
  pulse:[{wave:'noise',from:310,to:90,seconds:.15,volume:.43},{wave:'sine',from:115,to:40,seconds:.35,decay:4}],
  restored:[{wave:'sine',from:196,to:196,seconds:.4,decay:3},{wave:'triangle',from:294,to:294,seconds:.4,volume:.38},{wave:'sine',from:392,to:392,seconds:1.4,decay:4}],
  rivet:[{wave:'noise',from:490,to:115,seconds:.09,volume:.4},{wave:'triangle',from:760,to:530,seconds:.28,volume:.38}],
  reedShot:{wave:'square',from:510,to:130,seconds:.075,decay:6,noise:.25},
  dialShot:{wave:'saw',from:210,to:48,seconds:.24,decay:5,noise:.55},
  paperClick: [{wave:'noise',from:1360,to:413,seconds:.044,noise:.68,volume:.27},{wave:'triangle',from:710,to:239,seconds:.083,volume:.42}],
  cargoDrop: [{ wave: 'noise', from: 180, seconds: .06, volume: .23 }, { wave: 'sine', from: 247, to: 85, seconds: .18 }],
  returnChime: [{ wave: 'sine', from: 349, seconds: .20 }, { wave: 'triangle', from: 523, seconds: .40, volume: .32 }],
  lostChime: [{ wave: 'triangle', from: 165, to: 130, seconds: .38 }, { wave: 'sine', from: 110, seconds: .42 }],
  shot: { wave: 'saw', from: 360, to: 69, seconds: .15, noise: .47, decay: 7 },
  enemyshot: {wave:'saw',from:1510,to:320,seconds:.15,noise:.21,volume:.42},
  paw: {wave:'triangle',from:460,to:150,seconds:.065,noise:.17,volume:.22},
  scuttle: {wave:'noise',from:860,to:380,seconds:.047,volume:.16},
  wall: { wave:'noise', from:990,to:290,seconds:.09,volume:.33 },
  hit: { wave: 'triangle', from: 1420, to: 410, seconds: .13, noise: .15 },
  fall: { wave: 'noise', from: 190, to: 65, seconds: .23, volume: .43 },
  hurt: { wave: 'sine', from: 124, to: 69, seconds: .19 },
  step: { wave: 'noise', from: 165, seconds: .065, volume: .17, decay: 7 },
  softstep: { wave: 'noise', from: 120, seconds: .045, volume: .07 },
  guardstep: { wave: 'triangle', from: 190, to: 69, seconds: .12, volume: .32, noise: .18 },
  shell: { wave: 'sine', from: 1430, to: 975, seconds: .12, volume: .25, decay: 6 },
  tell: { wave: 'triangle', from: 322, to: 806, seconds: .18, volume: .29, noise: .1 },
  stance: {wave:'noise',from:210,to:140,seconds:.105,volume:.16},
  selector: {wave:'triangle',from:580,to:295,seconds:.055,volume:.32},
  roll: { wave: 'noise', from: 240, to: 90, seconds: .19, volume: .22 },
  lock: {wave:'triangle',from:830,to:390,seconds:.10,noise:.12},
  reload: [{ wave: 'noise', from: 270, seconds: .075, volume: .18 }, { wave: 'triangle', from: 635, to: 350, seconds: .11 }],
  search: { wave: 'noise', from: 160, seconds: .26, volume: .2, decay: 2 },
  opened: { wave: 'triangle', from: 310, to: 480, seconds: .11, noise: .1 },
  take: [{ wave: 'sine', from: 380, seconds: .07 }, { wave: 'sine', from: 570, seconds: .16 }],
  pack: { wave: 'triangle', from: 720, to: 440, seconds: .1, noise: .085 },
  fare: {wave:'triangle',from:540,to:790,seconds:.11},
  denied: { wave: 'triangle', from: 128, to: 91, seconds: .18 },
  call: [{ wave: 'triangle', from: 482, to: 580, seconds: .19 }, { wave: 'triangle', from: 643, seconds: .26 }],
  dock: { wave: 'saw', from: 180, to: 78, seconds: .48, volume: .28, noise: .16 },
  bell: [
    {wave:'triangle',from:485.1,to:392,seconds:.045,decay:2,volume:.52},
    {wave:'sine',from:195.4,to:194,seconds:.26,decay:2,volume:.76},
    {wave:'sine',from:98,seconds:2.2,decay:3,volume:.65}
  ]
};

export function installSounds(game: Play3DGame): void {
  for (const [name, recipe] of Object.entries(recipes)) game.sfx.define(name, recipe);
}

const scores={
  front:['music-streets','mystery',86,.48],home:['music-manifest','calm',107,.39],
  streets:['music-streets','mystery',66,.45],alert:['music-alert','tense',82,.24],
  bell:['music-bell','tense',60,.17],win:['music-manifest','triumph',78,.53],
  loss:['music-loss','calm',52,.38],restored:['music-restored','triumph',66,.52]
} as const;
type Score=keyof typeof scores;

function scorePlayer(game:Play3DGame,wing:WingContext<Play3DGame>){
  let serial=0,current:Score|undefined,paused=false,watch=0;
  let audio:ReturnType<typeof createBrowserAudio>|undefined;
  const sounds=new Map<string,Promise<AudioSound>>();
  const off=wing.settings.onChange(v=>audio?.mixer.master.setVolume(v.music));
  game.scope.use({dispose(){serial++;cancelAnimationFrame(watch);off();audio?.dispose();players.delete(game.canvas);}});
  function pollPause(){
    if(!audio)return;
    if(paused!==wing.pause.paused){
      paused=wing.pause.paused;
      if(paused)audio.mixer.suspend('game-pause');else audio.mixer.resume('game-pause');
    }
    watch=requestAnimationFrame(pollPause);
  }
  return async (which:Score)=>{
    if(which===current)return;
    if(current && !wing.asset('theme-bgm') && scores[which][0]===scores[current][0]){
      current=which;
      return;
    }
    current=which;
    const turn=++serial,[slot,mood,tempo,volume]=scores[which];
    const generated=()=>{
      audio?.mixer.stopMusic({fade:.35});
      game.music.intensity=volume;
      return game.music.play({mood:mood as MusicMood,seed:'fog-clock-'+which,tempo});
    };
    // Wing 的全局主题替换优先；分场音乐经引擎混音器解码，可在同一出勤内交叉淡入。
    if(wing.asset('theme-bgm')){await generated();return;}
    const url=wing.asset(slot)??new URL('../assets/'+slot+'.wav',import.meta.url).href;
    try{
      if(!audio){
        audio=createBrowserAudio({buses:['music']});
        audio.mixer.master.setVolume(wing.settings.values.music);
        if(navigator.userActivation?.hasBeenActive && 'resume' in audio.context)
          void (audio.context as AudioContext).resume().catch(()=>{});
        pollPause();
      }
      let sound=sounds.get(url);
      if(!sound){
        const mixer=audio.mixer;
        sound=fetch(url).then(async response=>{
          if(!response.ok)throw Error('Audio '+response.status);
          return mixer.decode(await response.arrayBuffer());
        });
        sounds.set(url,sound);
      }
      const track=await sound;
      if(serial!==turn)return;
      game.music.stop(.35);
      audio.mixer.playMusic(track,{volume,fade:which==='streets'?1.8:.35});
    }catch{
      sounds.delete(url);
      if(serial===turn){current=undefined;audio?.mixer.stopMusic({fade:.25});}
    }
  };
}
// Wing 切页会重建 game 的包装对象，同一画布只保留一个混音器和一轨配乐。
const players=new WeakMap<HTMLCanvasElement,ReturnType<typeof scorePlayer>>();
export function playScore(game:Play3DGame,wing:WingContext<Play3DGame>,which:Score){
  let player=players.get(game.canvas);
  if(!player){player=scorePlayer(game,wing);players.set(game.canvas,player);}
  void player(which).catch(()=>{});
}

function bronzeBell(rate: number): Float32Array {
  const pcm = new Float32Array(rate * 3);
  const partials = [[98, .31, 1.65], [195.4, .29, 1.18], [238.4, .14, .70], [485.1, .10, .55], [755, .07, .28]];
  for (let i = 0; i < pcm.length; i++) {
    const t = i / rate;
    let sum = 0;
    for (const [hz, gain, sustain] of partials) sum += gain * Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / sustain);
    pcm[i] = sum * Math.min(1, t * 240, (3 - t) * 18);
  }
  return pcm;
}

type SoundEvent = { type: string; x: number; z: number;kind?:string };

const replaceableSlot: Record<string, string> = { fare:'pack',paw:'guardstep',scuttle:'guardstep',shot: 'pin', hit: 'impact', wall:'impact', lock:'reload', stance:'roll', selector:'reload' };

export function createStreetAudio(game: Play3DGame, wing: WingContext<Play3DGame>) {
  let listener: AudioListener3D | null = null;
  let available = true;
  let disposed = false;
  const buffers = new Map<string, AudioBuffer>();
  const replacements = new Map<string, AudioBuffer>();
  const requested=new Set<string>();
  const pending=new AbortController();
  const voices: PositionalAudio3D[] = [];
  let towerVoice: PositionalAudio3D | undefined;
  let fieldPaused=false;

  // 在第一次真人手势中恢复声场；硬件没有 Web Audio 时使用同配方的引擎音效。
  function unlock() {
    if (disposed || !available) return;
    try {
      listener ??= createAudioListener3D({ volume: wing.settings.values.sfx });
      if(!fieldPaused)void listener.resume().catch(() => {});
      // 替换的街声也进入同一 HRTF 声场。远钟和起吊的随包录音提前解码。
      for(const name of ['bell','lift']){
        const url=wing.asset('sfx-'+name)??new URL('../assets/sfx-'+name+'.wav',import.meta.url).href;
        loadSlot(url);
      }
    } catch { available = false; }
  }
  function loadSlot(url:string){
    if(!listener || requested.has(url))return;
    requested.add(url);
    void listener.load(url,pending.signal).then(buffer=>{if(!disposed)replacements.set(url,buffer);}).catch(()=>{});
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    if (typeof navigator !== 'undefined' && navigator.userActivation?.hasBeenActive) unlock();
  }

  return {
    pause(paused:boolean){
      if(paused===fieldPaused)return;
      fieldPaused=paused;
      if(!listener)return;
      if(paused)void listener.context.suspend().catch(()=>{});
      else void listener.resume().catch(()=>{});
    },
    update() {
      if (!listener) return;
      // 监听器位于折灯脚点上方，北向固定，左右与屏幕一致。暂停冻结声场位置。
      listener.setPosition(state.player.x, 1.5, state.player.z);
      listener.volume = wing.pause.paused ? 0 : wing.settings.values.sfx;
      listener.update();
    },
    play(event: SoundEvent) {
      const name = event.type==='shot'?content.weapon.shotSound:event.type==='guardstep'&&event.kind?(enemyKind(event.kind).stepSound??'guardstep'):event.type==='reload'&&event.kind==='ready'?'lock':event.type;
      if (!recipes[name]||fieldPaused) return;
      // 随身动作使用近身声效，街面声源保留方位。
      if(['take','pack','reload','lock','roll','hurt','dry','selector','cable'].includes(name)){
        game.sfx.play(name,{volume:.78});
        return;
      }
      const dx = event.x - state.player.x;
      const dz = event.z - state.player.z;
      if (!listener || listener.context.state !== 'running') {
        game.sfx.play(name, { pan: Math.max(-1, Math.min(1, dx / (name==='bell'?45:12))), volume: Math.max(name==='bell'?.46:.12, 1 / (1 + Math.hypot(dx, dz) * .055)) });
        return;
      }
      const local=name==='bell'||name==='lift';
      const url=wing.asset('sfx-' + (replaceableSlot[name] ?? name))??(local?new URL('../assets/sfx-'+name+'.wav',import.meta.url).href:null);
      if(url)loadSlot(url);
      let buffer = (url && replacements.get(url)) || buffers.get(name);
      if (!buffer) {
        const rate = 22050;
        buffer = listener.bufferFrom(name === 'bell' ? bronzeBell(rate) : synthesizeSfx(recipes[name], rate, 17), rate);
        buffers.set(name, buffer);
      }
      // Reserve a long-range source for the city bell even during a full volley.
      if(name==='bell'){
        towerVoice??=createPositionalAudio3D(listener,{refDistance:20,maxDistance:190,rolloffFactor:.22});
        towerVoice.buffer=buffer;towerVoice.setPosition(event.x,5,event.z);listener.update();towerVoice.play();
        return;
      }
      let voice = voices.find(source => !source.isPlaying);
      if (!voice && voices.length < 20) {
        voice = createPositionalAudio3D(listener, { refDistance: 5, maxDistance: 65, rolloffFactor: .65 });
        voices.push(voice);
      }
      if (!voice) return;
      voice.buffer = buffer;
      voice.setPosition(event.x,.8,event.z);
      listener.update();
      voice.play();
    },
    dispose() {
      disposed = true;
      pending.abort();
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      }
      for (const voice of voices) voice.dispose();
      towerVoice?.dispose();
      listener?.dispose();
    }
  };
}
