// SPDX-License-Identifier: Apache-2.0
import { createAudioMixer } from '@egret/engine/audio';

const MAX_BYTES = 16 * 1024 * 1024;
const MAX_BANK_BYTES = 16 * 1024 * 1024;
const MAX_PROVENANCE_BYTES = 32 * 1024 * 1024;
const MAX_SOURCES = 256;
const MAX_RANGES = 2048;
const fourcc = (view, offset, name) => view.getUint32(offset) === name;
const finite = value => Number.isFinite(value);
const whole = value => Number.isSafeInteger(value) && value >= 0;
const validPath = path => typeof path === 'string' && path.length > 0 && path.length <= 512 &&
  !path.includes('\\') && !path.includes(':') && !/[\x00-\x1f\x7f]/.test(path) && path.split('/').every(part=>part && part!=='.' && part!=='..');
const unsupported = message => Object.assign(new Error(message), {name:'NotSupportedError'});

function nativeLimiter(value){
  if(value===undefined||value===false)return undefined;
  if(value!==true&&(!value||typeof value!=='object'||Array.isArray(value)))throw TypeError('Invalid PCM dynamics options');
  const defaults={threshold:-6,knee:4,ratio:12,attack:.003,release:.16};
  if(value!==true&&Object.keys(value).some(key=>!Object.hasOwn(defaults,key)))throw TypeError('Invalid PCM dynamics option');
  const settings={...defaults,...(value===true?{}:value)};
  for(const [key,min,max] of [['threshold',-100,0],['knee',0,40],['ratio',1,20],['attack',0,1],['release',0,1]])
    if(!finite(settings[key])||settings[key]<min||settings[key]>max)throw RangeError('Invalid PCM dynamics '+key);
  return Object.freeze(settings);
}

function wave(bytes) {
  if (bytes.byteLength < 44 || bytes.byteLength > MAX_BYTES) throw Error('Invalid PCM WAV length');
  const data = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if (!fourcc(data,0,0x52494646) || !fourcc(data,8,0x57415645) ||
      data.getUint32(4,true)+8 !== bytes.byteLength) throw Error('Expected exact PCM RIFF bytes');
  let format, offset, length;
  for(let i=12;i<bytes.byteLength;) {
    if(i+8>bytes.byteLength) throw Error('Incomplete WAV chunk');
    const size=data.getUint32(i+4,true), start=i+8, next=start+size+(size&1);
    if(next>bytes.byteLength) throw Error('Invalid WAV chunk length');
    if(fourcc(data,i,0x666d7420)) {
      if(format!==undefined || size<16) throw Error('Invalid WAV format');
      format=start;
    } else if(fourcc(data,i,0x64617461)) {
      if(offset!==undefined) throw Error('Duplicate WAV samples');
      offset=start; length=size;
    }
    i=next;
  }
  if(format===undefined || offset===undefined || data.getUint16(format,true)!==1 ||
      data.getUint16(format+14,true)!==16) throw Error('Native mixer requires integer PCM16 assets');
  const rate=data.getUint32(format+4,true),channels=data.getUint16(format+2,true),block=channels*2;
  if((channels!==1 && channels!==2) || rate<8000 || rate>192000 ||
      data.getUint32(format+8,true)!==rate*block || data.getUint16(format+12,true)!==block ||
      !length || length%block) throw Error('Invalid native PCM sample format');
  return {rate,channels,block,offset,frames:length/block};
}

function equal(a,b) {
  return a.byteLength===b.byteLength && a.every((value,index)=>value===b[index]);
}

function envelope(value,time) {
  let from=value,to=value,at=time,until=time;
  const sample=now=>now>=until ? to : from+(to-from)*Math.max(0,(now-at)/(until-at));
  return {sample,set(next,seconds,now) {
    from=sample(now);to=next;at=now;until=now+seconds;
  }};
}

const owners = new WeakSet();

/**
 * Native backend for Egret's existing audio mixer. Only declared, read-only
 * package assets or byte-exact PCM bank ranges are admitted; it is not a
 * general-purpose Web Audio implementation or dynamic PCM upload interface.
 */
export function createNativeAudio(host, {buses,volume,muted,limiter,requireLimiter=false,ranges=[],aliases={},
  maxVoices=24,maxSounds=256,maxDecodedBytes,clock=()=>performance.now()/1000}={}) {
  const {audio,assets,signal}=host??{};
  if (!signal || typeof signal.throwIfAborted!=='function' ||
      !['play','gain','stop','alive','master','subscribe','onTick'].every(key=>typeof audio?.[key]==='function') ||
      typeof assets?.readChunks!=='function' || typeof assets.readText!=='function' ||
      !['running','suspended'].includes(audio.state)) throw unsupported('Native mixer host unavailable');
  signal.throwIfAborted();
  const dynamics=nativeLimiter(limiter);if(typeof requireLimiter!=='boolean'||(requireLimiter&&!dynamics))throw TypeError('Expected requested native limiter');
  if(typeof clock!=='function' || !finite(clock()) || !whole(maxVoices) || maxVoices<1 || maxVoices>24 ||
      !Array.isArray(ranges) || ranges.length>MAX_RANGES || !aliases || typeof aliases!=='object' || Array.isArray(aliases) ||
      Object.keys(aliases).length>MAX_RANGES)
    throw TypeError('Invalid native mixer options');
  if(owners.has(audio)) throw Error('One native mixer may own the audio host at a time');
  const byPath=new Map(), aliasPaths=new Map();
  for(const range of ranges) {
    const {path,first,count}=range??{};
    if(!validPath(path) || !whole(first) || !whole(count) || count===0 || !whole(first+count))
      throw TypeError('Invalid native PCM cue range');
    const list=byPath.get(path)??[];
    if(!list.some(cue=>cue.first===first && cue.count===count)) list.push({first,count});
    byPath.set(path,list);
  }
  for(const [source,target] of Object.entries(aliases)) {
    if(!validPath(source) || !validPath(target) || source===target || !/\.wav$/i.test(target) || byPath.has(source))
      throw TypeError('Invalid prepared native audio alias');
    aliasPaths.set(source,target);
  }
  owners.add(audio);
  const lifetime=new AbortController();
  let sources=new WeakMap();
  const banks=new Map(), prepared=new Map(), clips=new WeakMap(), rawVoices=new Set(), provenanceSnapshots=new Map();
  let bankBytes=0, provenanceBytes=0, hostRefused=0, closed=false, mixer, unsubscribe, untick, masterBus, appliedMaster,limiterInstalled=false;
  const gamePauseSupported=typeof audio.pauseGame==='function';
  let gamePaused=false,lastWall=clock(), elapsed=0, active=audio.state==='running';
  function time() {
    const wall=Math.max(lastWall,clock());
    if(active) elapsed+=wall-lastWall;
    lastWall=wall;
    return elapsed;
  }

  async function readAll(path) {
    if(!validPath(path)) throw TypeError('Invalid packaged audio path');
    lifetime.signal.throwIfAborted();
    const chunks=[];
    let size=0;
    for await(const chunk of assets.readChunks(path,lifetime.signal)) {
      lifetime.signal.throwIfAborted();
      if(!(chunk instanceof Uint8Array) || !chunk.byteLength || chunk.byteLength>MAX_BYTES-size)
        throw RangeError('Native audio asset exceeds 16 MiB');
      chunks.push(chunk);size+=chunk.byteLength;
    }
    lifetime.signal.throwIfAborted();
    if(!size) throw Error('Packaged audio asset is empty');
    const result=new Uint8Array(size);
    let offset=0;
    for(const chunk of chunks) {result.set(chunk,offset);offset+=chunk.length;}
    return result;
  }

  async function readBytes(path) {
    const stored=await readAll(path);
    lifetime.signal.throwIfAborted();
    if(byPath.has(path)) {
      const metadata=wave(stored),old=banks.get(path);
      if(byPath.get(path).some(cue=>cue.first+cue.count>metadata.frames)) throw RangeError('PCM cue exceeds its bank');
      if(old && !equal(stored,old.bytes)) throw Error('Packaged PCM bank changed within a session');
      if(!old) {
        if(stored.byteLength>MAX_BANK_BYTES-bankBytes) throw RangeError('Native PCM bank index exceeds 16 MiB');
        bankBytes+=stored.byteLength;
        banks.set(path,{bytes:stored,metadata});
      }
    }
    // The caller may retain or mutate its buffer. Keep only a bounded exact
    // snapshot; a caller whose provenance expired must read the asset again.
    while(provenanceSnapshots.size>=MAX_SOURCES || provenanceBytes+stored.byteLength>MAX_PROVENANCE_BYTES) {
      const oldest=provenanceSnapshots.keys().next().value;
      provenanceBytes-=provenanceSnapshots.get(oldest).byteLength;
      provenanceSnapshots.delete(oldest);
    }
    const record={path};
    const result=stored.slice();
    sources.set(result.buffer,record);
    provenanceSnapshots.set(record,stored);provenanceBytes+=stored.byteLength;
    return result.buffer;
  }

  async function readJson(path) {
    if(!validPath(path)) throw TypeError('Invalid packaged JSON path');
    lifetime.signal.throwIfAborted();
    const text=await assets.readText(path,lifetime.signal);
    lifetime.signal.throwIfAborted();
    return JSON.parse(text);
  }

  async function aliasMetadata(path) {
    let loading=prepared.get(path);
    if(!loading) {
      loading=readAll(path).then(wave);
      prepared.set(path,loading);
      loading.catch(()=>{if(prepared.get(path)===loading) prepared.delete(path);});
    }
    return loading;
  }

  async function descriptor(bytes) {
    lifetime.signal.throwIfAborted();
    const provenance=sources.get(bytes.buffer);
    if(provenance) {
      const snapshot=provenanceSnapshots.get(provenance);
      if(!snapshot) throw Error('Packaged audio provenance expired; read the asset again');
      if(!equal(bytes,snapshot)) throw Error('Packaged audio bytes were changed');
      const path=aliasPaths.get(provenance.path)??provenance.path;
      const info=path!==provenance.path ? await aliasMetadata(path) : wave(bytes);
      lifetime.signal.throwIfAborted();
      return {path,first:0,count:info.frames,rate:info.rate,channels:info.channels};
    }
    const info=wave(bytes);
    const samples=bytes.subarray(info.offset,info.offset+info.frames*info.block);
    for(const [path,{bytes:bank,metadata}] of banks) {
      if(info.rate!==metadata.rate || info.channels!==metadata.channels) continue;
      for(const cue of byPath.get(path)) {
        if(cue.count!==info.frames) continue;
        const begin=metadata.offset+cue.first*info.block;
        // PCM samples, not a hash or nearest match, establish range identity.
        if(equal(samples,bank.subarray(begin,begin+samples.byteLength)))
          return {path,first:cue.first,count:cue.count,rate:info.rate,channels:info.channels};
      }
    }
    throw unsupported('PCM bytes do not equal an explicitly declared packaged cue');
  }

  function gainOf(bus,at) {return bus.gain.sample(at);}
  function applyMaster(at) {
    if(!masterBus || closed || !active) return;
    const value=gainOf(masterBus,at);
    if(appliedMaster!==value) {
      if(!audio.master(value)) throw Error('Native master gain refused');
      appliedMaster=value;
    }
  }
  function gainOfVoice(voice,at) {return gainOf(voice.bus,at)*voice.gain.sample(at);}
  function finish(voice,halt) {
    if(!rawVoices.delete(voice)) return;
    if(halt && voice.nativeId) audio.stop(voice.nativeId);
    voice.nativeId=0;
    voice.ended();
  }
  function launch(voice,at) {
    if(!active || voice.nativeId || !rawVoices.has(voice)) return;
    const {clip,offset,loop,pan}=voice;
    voice.applied=gainOfVoice(voice,at);
    const id=audio.play(clip.path,{first:clip.first+offset,count:clip.count-offset,loop,gain:voice.applied,pan});
    if(!Number.isSafeInteger(id) || id<=0) {hostRefused++;finish(voice,false);return;}
    voice.nativeId=id;
  }
  function update() {
    if(closed) return;
    const at=time();
    if(!active) return;
    applyMaster(at);
    for(const voice of [...rawVoices]) {
      if(voice.stopAt!==undefined && at>=voice.stopAt) {finish(voice,true);continue;}
      launch(voice,at);
      if(!rawVoices.has(voice)) continue;
      if(!audio.alive(voice.nativeId)) {finish(voice,false);continue;}
      const value=gainOfVoice(voice,at);
      if(value!==voice.applied) {
        if(!audio.gain(voice.nativeId,value)) {finish(voice,true);continue;}
        voice.applied=value;
      }
    }
  }

  const backend = {
    get time() {return time();},
    async decode(bytes) {
      const clip=await descriptor(bytes);
      lifetime.signal.throwIfAborted();
      const raw={duration:clip.count/clip.rate,sampleRate:clip.rate,channels:clip.channels,release() {clips.delete(raw);}};
      clips.set(raw,clip);
      return raw;
    },
    createBus(parent) {
      const bus={gain:envelope(1,time()),setGain(value,seconds) {
        bus.gain.set(value,seconds,time());
        if(!parent) applyMaster(time());
      },release(){}};
      if(!parent) masterBus=bus;
      else if(parent!==masterBus) throw unsupported('Native audio allows one named bus level');
      return bus;
    },
    start(request,ended) {
      const clip=clips.get(request.sound);
      if(!clip || request.rate!==1 || request.loop && request.offset!==0)
        throw unsupported('Native audio does not support changing speed or seeking into a loop');
      const offset=Math.round(request.offset*clip.rate);
      if(offset>=clip.count) throw RangeError('Native audio offset exceeds its clip');
      const at=time(),voice={clip,offset,bus:request.bus,loop:request.loop,pan:request.pan,
        gain:envelope(request.fadeIn>0 ? 0 : request.gain,at),ended,nativeId:0};
      if(request.fadeIn>0) voice.gain.set(request.gain,request.fadeIn,at);
      rawVoices.add(voice);
      try {launch(voice,at);}
      catch(error) {rawVoices.delete(voice);throw error;}
      return {
        setGain(value,seconds) {voice.gain.set(value,seconds,time()); if(!seconds && !closed) update();},
        setRate(value) {if(value!==1) throw unsupported('Native audio playback rate is fixed');},
        setPan(value) {if(value!==voice.pan) throw unsupported('Native stereo pan is fixed for one voice');},
        stop(seconds) {
          if(!seconds) finish(voice,true);
          else voice.stopAt=time()+seconds;
        }
      };
    },
    suspend() {
      // The platform owns the actual foreground transport. Do not claim an
      // arbitrary game-triggered pause when we cannot pause its native voices.
      if(!gamePauseSupported&&audio.state!=='suspended') throw unsupported('Native mixer suspension is controlled by host lifecycle');
    },
    resume() {
      if(!gamePauseSupported&&audio.state!=='running') throw unsupported('Native mixer resumes only with its host');
    },
    close() {
      if(closed) return;
      closed=true;
      lifetime.abort();
      for(const voice of [...rawVoices]) finish(voice,true);
      banks.clear();prepared.clear();sources=new WeakMap();provenanceSnapshots.clear();bankBytes=provenanceBytes=0;
      unsubscribe?.();untick?.();signal.removeEventListener('abort',retire);
      // A failed reset must not admit another mixer into stale native processing.
      if(limiterInstalled&&audio.state!=='closed'&&!signal.aborted&&!audio.limiter(null))throw Error('Native PCM dynamics could not retire');
      if(gamePaused&&audio.state!=='closed'&&!signal.aborted&&!audio.pauseGame(false))throw Error('Native game audio pause could not retire');
      owners.delete(audio);
    }
  };
  function retire() {if(!closed) mixer?.dispose();}
  function transport(state) {
    if(closed) return;
    time();
    active=state==='running'&&!gamePaused;
    if(state==='closed') retire();
    else if(state==='running') {
      mixer.resume('host');
      // On resume, the first actual frame launches deferred voices, once the
      // platform has restored its audio service.
      appliedMaster=undefined;
    } else mixer.suspend('host');
  }
  function applyGamePause(wanted){
    if(wanted===gamePaused)return;
    time();
    if(audio.pauseGame(wanted)!==true)throw Error('Native game audio transport refused');
    gamePaused=wanted;active=audio.state==='running'&&!gamePaused;appliedMaster=undefined;
  }
  function gameTransport(method,reason='game'){
    if(reason==='host')throw unsupported('Native host audio suspension reason is reserved');
    const snapshot=mixer.snapshot(),reasons=snapshot.suspendedBy;
    const present=reasons.includes(reason);
    if(typeof reason!=='string'||!reason.length||reason.length>32||closed||
       (method==='suspend'&&(present||reasons.length>=8))||(method==='resume'&&!present))
      return mixer[method](reason);
    const desired=(method==='suspend'?[...reasons,reason]:reasons.filter(value=>value!==reason)).some(value=>value!=='host');
    // Transport is independent of device foreground: a game-paused mixer
    // must not become audible merely because the app resumes.
    applyGamePause(desired);
    try{mixer[method](reason);}
    catch(error){
      applyGamePause(mixer.snapshot().suspendedBy.some(value=>value!=='host'));
      throw error;
    }
  }
  try {
    mixer=createAudioMixer({backend,buses,volume,muted,maxVoices,maxSounds,maxDecodedBytes});
    if(dynamics&&typeof audio.limiter==='function')limiterInstalled=audio.limiter(dynamics)===true;
    if(requireLimiter&&!limiterInstalled)throw unsupported('Native PCM dynamics unavailable');
    if(!active) mixer.suspend('host');
    unsubscribe=audio.subscribe(transport);
    untick=audio.onTick(update);
    signal.addEventListener('abort',retire,{once:true});
    signal.throwIfAborted();
  } catch(error) {
    if(mixer) mixer.dispose();
    else backend.close();
    throw error;
  }
  // Keep the existing immutable mixer API/getters. Only the public game
  // reasons are intercepted; the internal lifecycle still owns 'host'.
  let publicMixer=mixer;
  if(gamePauseSupported){
    const descriptors=Object.getOwnPropertyDescriptors(mixer);
    descriptors.suspend={...descriptors.suspend,value:reason=>gameTransport('suspend',reason)};
    descriptors.resume={...descriptors.resume,value:reason=>gameTransport('resume',reason)};
    publicMixer=Object.freeze(Object.defineProperties({},descriptors));
  }
  return Object.freeze({mixer:publicMixer,readBytes,readJson,dispose:retire,
    // This is the native linked-stereo PCM curve, not waveform-identical Web Audio.
    limitations:Object.freeze({limiterRequested:dynamics!==undefined,limiter:limiterInstalled,
      dynamicPcm:false,arbitraryCodec:false,dynamicPan:false,playbackRate:false,
      gamePause:gamePauseSupported,
      audioClock:'frame-observed host transport'}),
    snapshot:()=>Object.freeze({hostRefused,pendingVoices:[...rawVoices].filter(voice=>!voice.nativeId).length,
      indexedBankBytes:bankBytes,provenanceBytes,...mixer.snapshot()})});
}
