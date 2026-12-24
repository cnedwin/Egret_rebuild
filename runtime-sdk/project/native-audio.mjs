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
// Voices with a speed and a place, on a player that has them. One without them plays packaged sounds at their own speed.
const VOICES = ['play','begin','gain','rate','pan','position','store','forget'];
/** Shorter than a click can be heard, long enough that a step in volume makes none: as on the web. */
const SMOOTH = .005;
/** How far ahead a moving level is told, so that the player draws the line between two frames. */
const AHEAD = 1/60;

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

/** The samples a decoder gives of a Layer III file, counted by its frames, for a file may change its bit rate; or 0. */
function mpegLength(bytes,first) {
  const KBPS={3:[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320],2:[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160]};
  const size=at=>{
    if(at+4>bytes.byteLength || bytes[at]!==0xff || (bytes[at+1]&0xe6)!==0xe2) return 0;
    const version=(bytes[at+1]>>3)&3,bits=bytes[at+2]>>4,hertz=(bytes[at+2]>>2)&3;
    if(version===1 || bits===0 || bits===15 || hertz===3) return 0;
    const rate=[44100,48000,32000][hertz]>>(version===3 ? 0 : version===2 ? 1 : 2);
    return Math.floor((version===3 ? 144000 : 72000)*KBPS[version===3 ? 3 : 2][bits]/rate)+((bytes[at+2]>>1)&1);
  };
  const version=(bytes[first+1]>>3)&3,each=version===3 ? 1152 : 576;
  let frames=0,at=first,skipped=0;
  for(let length=size(at);length && at+length<=bytes.byteLength;length=size(at)) {frames++;at+=length;}
  // What does not end in frames, but for a tag, is not read as they are counted here.
  if(!frames || bytes.byteLength-at>Math.max(256,(at-first)/50)) return 0;
  // The first frame may hold no sound but what the encoder says of the file, and of the silence it added.
  const mono=(bytes[first+3]>>6)===3,tag=first+4+(version===3 ? (mono ? 17 : 32) : (mono ? 9 : 17));
  const name=String.fromCharCode(...bytes.subarray(tag,tag+4));
  if(name==='Xing' || name==='Info') {
    frames--;
    const flags=bytes[tag+7],lame=tag+8+(flags&1 ? 4 : 0)+(flags&2 ? 4 : 0)+(flags&4 ? 100 : 0)+(flags&8 ? 4 : 0);
    if(/^L(?:AME|avc|avf)/.test(String.fromCharCode(...bytes.subarray(lame,lame+4))))
      skipped=(bytes[lame+21]<<4 | bytes[lame+22]>>4)+((bytes[lame+22]&15)<<8 | bytes[lame+23]);
  }
  return Math.max(0,frames*each-skipped);
}

/** The samples of an AAC file without the silence its encoder added, where the file says so, as Apple's do; or 0. */
function gaplessFrames(bytes,from,to) {
  const text=String.fromCharCode(...bytes.subarray(from,Math.min(to,from+4096)));
  const said=/iTunSMPB[^]{16,24}? 00000000 [0-9A-F]{8} [0-9A-F]{8} ([0-9A-F]{16}) /.exec(text);
  const frames=said ? parseInt(said[1],16) : 0;
  return Number.isSafeInteger(frames) ? frames : 0;
}

function compressedContainer(bytes,path) {
  if(!/\.(?:mp3|ogg|m4a|aac)$/i.test(path) || bytes.byteLength<16 || bytes.byteLength>MAX_BYTES)
    throw Error('Unsupported compressed native audio container');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const ext=path.slice(path.lastIndexOf('.')+1).toLowerCase();
  let pos=0;
  if(bytes[0]===0x49 && bytes[1]===0x44 && bytes[2]===0x33 && bytes.byteLength>=10) {
    const tagSize=((bytes[6]&0x7f)<<21)|((bytes[7]&0x7f)<<14)|((bytes[8]&0x7f)<<7)|(bytes[9]&0x7f);
    pos=10+tagSize+((bytes[5]&0x10)?10:0);
  }
  if(ext==='aac' && pos+7<=bytes.byteLength && bytes[pos]===0xff && (bytes[pos+1]&0xf6)===0xf0) {
    const rates=[96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000,7350];
    const freqIdx=(bytes[pos+2]>>2)&0x0f, chanCfg=((bytes[pos+2]&1)<<2)|((bytes[pos+3]>>6)&3);
    const rate=rates[freqIdx], channels=chanCfg===1?1:(chanCfg===2||chanCfg===0)?2:0;
    if(!rate || rate<8000 || !channels) throw Error('Invalid ADTS AAC header');
    let adtsFrames=0, cursor=pos;
    while(cursor+7<=bytes.byteLength && bytes[cursor]===0xff && (bytes[cursor+1]&0xf6)===0xf0) {
      const len=((bytes[cursor+3]&3)<<11)|(bytes[cursor+4]<<3)|(bytes[cursor+5]>>5);
      if(len<7 || cursor+len>bytes.byteLength) break;
      adtsFrames++; cursor+=len;
    }
    if(!adtsFrames) throw Error('Empty ADTS AAC stream');
    return {rate,channels,frames:adtsFrames*1024,compressed:true};
  }
  if(ext==='mp3') {
    const limit=Math.min(bytes.byteLength-4,pos+8192);
    for(let i=pos;i<=limit;i++) {
      if(bytes[i]!==0xff || (bytes[i+1]&0xe0)!==0xe0) continue;
      const ver=(bytes[i+1]>>3)&3, layer=(bytes[i+1]>>1)&3;
      const brIdx=(bytes[i+2]>>4)&0x0f, srIdx=(bytes[i+2]>>2)&3;
      if(ver===1 || layer===0 || brIdx===0 || brIdx===15 || srIdx===3) continue;
      const baseRates=ver===3?[44100,48000,32000]:ver===2?[22050,24000,16000]:[11025,12000,8000];
      const rate=baseRates[srIdx], channels=((bytes[i+3]>>6)&3)===3?1:2;
      const kbpsTable=ver===3
        ?(layer===3?[0,32,64,96,128,160,192,224,256,288,320,352,384,416,448]
          :layer===2?[0,32,48,56,64,80,96,112,128,160,192,224,256,320,384]
          :[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320])
        :(layer===3?[0,32,48,56,64,80,96,112,128,144,160,176,192,224,256]
          :[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160]);
      return {rate,channels,frames:mpegLength(bytes,i) || Math.max(1,Math.round((bytes.byteLength-i)*8/(kbpsTable[brIdx]*1000)*rate)),compressed:true};
    }
    throw Error('Invalid MPEG audio frame header');
  }
  if(ext==='ogg' && fourcc(view,0,0x4f676753) && bytes.byteLength>=28) {
    const p=27+bytes[26];
    let rate=0, channels=0, nominalBr=128000;
    if(p+30<=bytes.byteLength && bytes[p]===1 && fourcc(view,p+1,0x766f7262) && bytes[p+5]===0x69 && bytes[p+6]===0x73) {
      channels=bytes[p+11]; rate=view.getUint32(p+12,true);
      const br=view.getInt32(p+20,true); if(br>0) nominalBr=br;
    } else if(p+19<=bytes.byteLength && fourcc(view,p,0x4f707573) && fourcc(view,p+4,0x48656164)) {
      channels=bytes[p+9]; rate=48000;
    }
    if((channels!==1 && channels!==2) || rate<8000 || rate>192000) throw Error('Invalid Ogg audio stream header');
    let granule=0;
    for(let i=bytes.byteLength-14;i>=Math.max(0,bytes.byteLength-65536);i--) {
      if(bytes[i]===0x4f && bytes[i+1]===0x67 && bytes[i+2]===0x67 && bytes[i+3]===0x53) {
        const lo=view.getUint32(i+6,true), hi=view.getInt32(i+10,true);
        if(hi>=0) {granule=hi*4294967296+lo; if(granule>0) break;}
      }
    }
    const frames=granule>0?granule:Math.max(1,Math.round(((bytes.byteLength*8)/nominalBr)*rate));
    return {rate,channels,frames,compressed:true};
  }
  // The package of an iOS game holds an Ogg file as AAC, under the name that the game gives it.
  if((ext==='m4a' || ext==='ogg') && fourcc(view,4,0x66747970)) {
    let rate=0, channels=0, durationSec=0, exact=0;
    const walk=(start,end)=>{
      for(let off=start;off+8<=end;) {
        let size=view.getUint32(off,false), hdr=8;
        const type=view.getUint32(off+4,false);
        if(size===1) {
          if(off+16>end) break;
          size=view.getUint32(off+8,false)*4294967296+view.getUint32(off+12,false); hdr=16;
        } else if(size===0) size=end-off;
        if(size<hdr || off+size>end) break;
        const body=off+hdr, boxEnd=off+size;
        if(type===0x6d6f6f76 || type===0x7472616b || type===0x6d646961 || type===0x6d696e66 || type===0x7374626c) walk(body,boxEnd);
        else if(type===0x6d766864 && body+20<=boxEnd) {
          const ver=bytes[body];
          const scale=ver===1&&body+32<=boxEnd?view.getUint32(body+20,false):view.getUint32(body+12,false);
          const dur=ver===1&&body+32<=boxEnd
            ?view.getUint32(body+24,false)*4294967296+view.getUint32(body+28,false)
            :view.getUint32(body+16,false);
          if(scale>0 && dur>0) durationSec=dur/scale;
        } else if(type===0x75647461) exact||=gaplessFrames(bytes,body,boxEnd);
        else if(type===0x73747364 && body+16<=boxEnd) {
          const entry=body+8;
          if(entry+36<=boxEnd) {
            const ch=view.getUint16(entry+24,false), sr=view.getUint16(entry+32,false);
            if(ch===1 || ch===2) channels=ch;
            if(sr>=8000 && sr<=192000) rate=sr;
          }
        }
        off=boxEnd;
      }
    };
    walk(0,bytes.byteLength);
    if(!rate) rate=44100;
    if(!channels) channels=2;
    if(durationSec<=0) durationSec=Math.max(0.001,(bytes.byteLength*8)/128000);
    const frames=Math.abs(exact/rate-durationSec)<.2 ? exact : Math.round(durationSec*rate);
    return {rate,channels,frames:Math.max(1,frames),compressed:true};
  }
  throw Error('Invalid compressed native audio container');
}

/** Whether two files hold the same bytes. They are read by fours where they lie so: a player may have no JIT. */
function equal(a,b) {
  const size=a.byteLength;
  if(b.byteLength!==size) return false;
  let i=0;
  if(a.byteOffset%4===0 && b.byteOffset%4===0) {
    const words=size>>2,left=new Uint32Array(a.buffer,a.byteOffset,words),right=new Uint32Array(b.buffer,b.byteOffset,words);
    while(i<words && left[i]===right[i]) i++;
    if(i<words) return false;
    i*=4;
  }
  while(i<size && a[i]===b[i]) i++;
  return i===size;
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
 * Native backend for Egret's existing audio mixer: packaged files, ranges of
 * PCM banks and, where the player has voices for them, 16-bit PCM sounds that
 * the game makes itself. It is no general-purpose Web Audio implementation.
 */
export function createNativeAudio(host, {buses,volume,muted,limiter,requireLimiter=false,ranges=[],aliases={},
  maxVoices,maxSounds=256,maxDecodedBytes,clock=()=>performance.now()/1000}={}) {
  const {audio,assets,signal}=host??{};
  const voices=VOICES.every(key=>typeof audio?.voices?.[key]==='function') ? audio.voices : undefined;
  const mostVoices=voices ? 32 : 24;
  maxVoices??=mostVoices;
  if (!signal || typeof signal.throwIfAborted!=='function' ||
      !['play','gain','stop','alive','master','subscribe','onTick'].every(key=>typeof audio?.[key]==='function') ||
      typeof assets?.readChunks!=='function' || typeof assets.readText!=='function' ||
      !['running','suspended'].includes(audio.state)) throw unsupported('Native mixer host unavailable');
  signal.throwIfAborted();
  const dynamics=nativeLimiter(limiter);if(typeof requireLimiter!=='boolean'||(requireLimiter&&!dynamics))throw TypeError('Expected requested native limiter');
  if(typeof clock!=='function' || !finite(clock()) || !whole(maxVoices) || maxVoices<1 || maxVoices>mostVoices ||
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
  let made=0, starting=false;
  let bankBytes=0, provenanceBytes=0, hostRefused=0, closed=false, mixer, unsubscribe, untick, masterBus, appliedMaster,limiterInstalled=false;
  // A player that does not pause a game has its voices taken away for as long, if each can begin again at its place.
  const playerPauses=typeof audio.pauseGame==='function',gamePauseSupported=playerPauses || voices!==undefined;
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

  /** What the player plays of a packaged file: all of it, or of the PCM that was prepared for it. */
  async function clipOf(source,bytes) {
    const path=aliasPaths.get(source)??source;
    const info=path!==source
      ? await aliasMetadata(path)
      : (!limiterInstalled && /\.(?:mp3|ogg|m4a|aac)$/i.test(path) ? compressedContainer(bytes,path) : wave(bytes));
    lifetime.signal.throwIfAborted();
    return {path,first:0,count:info.frames,rate:info.rate,channels:info.channels,compressed:info.compressed===true};
  }

  async function descriptor(bytes) {
    lifetime.signal.throwIfAborted();
    const provenance=sources.get(bytes.buffer);
    if(provenance) {
      const snapshot=provenanceSnapshots.get(provenance);
      if(!snapshot) throw Error('Packaged audio provenance expired; read the asset again');
      if(!equal(bytes,snapshot)) throw Error('Packaged audio bytes were changed');
      return clipOf(provenance.path,bytes);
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
    if(!voices) throw unsupported('PCM bytes do not equal an explicitly declared packaged cue');
    // A sound the game made. The player keeps a copy of it until the game gives the sound back.
    const path='pcm:'+ ++made;
    if(!voices.store(path,bytes.byteLength===bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer))
      throw RangeError('The player has no room for another sound');
    return {path,first:0,count:info.frames,rate:info.rate,channels:info.channels,made:true};
  }

  function gainOf(bus,at) {return bus.gain.sample(at);}
  function applyMaster(at) {
    if(!masterBus || closed || !active) return;
    const known=appliedMaster!==undefined,value=gainOf(masterBus,voices && known ? at+AHEAD : at);
    if(appliedMaster!==value) {
      if(!(voices && known ? voices.gain(0,value,AHEAD) : audio.master(value))) throw Error('Native master gain refused');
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
  /** What was launched since the last time is heard, together: the parts of a piece of music keep time. */
  function begin() {
    if(starting) voices.begin();
    starting=false;
  }
  /** The place in its sound a voice is heard at, by the player that plays it or else by the clock. */
  function placeOf(voice) {
    const place=voice.nativeId ? voices.position(voice.nativeId) : -1,{duration}=voice;
    const passed=place>=0 ? place : voice.from+(voice.nativeId ? (time()-voice.since)*voice.rate : 0);
    return voice.loop ? passed%duration : Math.min(passed,duration);
  }
  function launchVoice(voice,at) {
    const {clip,loop,pan,rate}=voice;
    voice.since=at;
    const id=voices.play(clip.path,{first:clip.compressed ? 0 : clip.first,count:clip.compressed ? 0 : clip.count,
      start:voice.from,loop,gain:voice.applied,pan,rate});
    if(!Number.isSafeInteger(id) || id<=0) {hostRefused++;finish(voice,false);return;}
    voice.nativeId=id;
    if(starting) return;
    starting=true;
    void Promise.resolve().then(begin);
  }
  /** Takes a voice from the player and keeps its place. One that is over by now is found to be so later. */
  function hold(voice) {
    if(!voice.nativeId || !audio.alive(voice.nativeId)) return;
    voice.from=placeOf(voice);
    audio.stop(voice.nativeId);
    voice.nativeId=0;
  }
  function launch(voice,at) {
    if(!active || voice.nativeId || !rawVoices.has(voice)) return;
    const {clip,offset,pan}=voice;
    voice.applied=gainOfVoice(voice,at);
    if(voices) {launchVoice(voice,at);return;}
    // A player goes round all of a range. What goes round from a place within it is first heard to its end.
    const loop=voice.loop && offset===0;
    const range=clip.compressed ? {first:0,count:0} : {first:clip.first+offset,count:clip.count-offset};
    const id=audio.play(clip.path,{...range,loop,gain:voice.applied,pan});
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
      if(!audio.alive(voice.nativeId)) {
        if(voices || !voice.loop || voice.offset===0) {finish(voice,false);continue;}
        voice.offset=voice.nativeId=0;
        launch(voice,at);
        if(!rawVoices.has(voice)) continue;
      }
      const value=gainOfVoice(voice,voices ? at+AHEAD : at);
      if(value!==voice.applied) {
        if(!(voices ? voices.gain(voice.nativeId,value,AHEAD) : audio.gain(voice.nativeId,value))) {finish(voice,true);continue;}
        voice.applied=value;
      }
    }
    begin();
  }

  function admit(clip,streamed) {
    const raw={duration:clip.count/clip.rate,sampleRate:clip.rate,channels:clip.channels,
      ...(streamed && {streamed}),release() {
        if(clips.delete(raw) && clip.made && !closed && !signal.aborted) voices.forget(clip.path);
      }};
    clips.set(raw,clip);
    return raw;
  }
  const backend = {
    get time() {return time();},
    async decode(bytes) {
      const clip=await descriptor(bytes);
      lifetime.signal.throwIfAborted();
      return admit(clip);
    },
    // A player reads every file itself as it plays it. A stream is a packaged file, by its path, in one place at a time.
    async openStream(path) {return admit(await clipOf(path,await readAll(path)),true);},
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
      if(!clip || (request.rate!==1 && !voices)) throw unsupported('Native audio does not support changing speed');
      // An older player goes to no place in a compressed file, so that is heard from its beginning again.
      const offset=clip.compressed ? 0 : Math.min(clip.count-1,Math.round(request.offset*clip.rate));
      const at=time(),voice={clip,offset,bus:request.bus,loop:request.loop,pan:request.pan,rate:request.rate,
        from:request.offset,since:at,duration:request.sound.duration,
        gain:envelope(request.fadeIn>0 ? 0 : request.gain,at),ended,nativeId:0};
      if(request.fadeIn>0) voice.gain.set(request.gain,request.fadeIn,at);
      rawVoices.add(voice);
      try {launch(voice,at);}
      catch(error) {rawVoices.delete(voice);throw error;}
      return {
        setGain(value,seconds) {
          const now=time();
          voice.gain.set(value,seconds,now);
          if(seconds || closed) return;
          if(!voices) {update();return;}
          const level=gainOfVoice(voice,now);
          if(voice.nativeId && level!==voice.applied && voices.gain(voice.nativeId,level,SMOOTH)) voice.applied=level;
        },
        setRate(value) {
          if(!voices) {
            if(value!==1) throw unsupported('Native audio playback rate is fixed');
            return;
          }
          voice.from=placeOf(voice);voice.since=time();voice.rate=value;
          if(voice.nativeId) voices.rate(voice.nativeId,value);
        },
        setPan(value) {
          if(!voices) {
            if(value!==voice.pan) throw unsupported('Native stereo pan is fixed for one voice');
            return;
          }
          voice.pan=value;
          if(voice.nativeId) voices.pan(voice.nativeId,value);
        },
        ...(voices && {position:()=>placeOf(voice)}),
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
      if(playerPauses&&gamePaused&&audio.state!=='closed'&&!signal.aborted&&!audio.pauseGame(false))throw Error('Native game audio pause could not retire');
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
    if(!playerPauses) {if(wanted) rawVoices.forEach(hold);}
    else if(audio.pauseGame(wanted)!==true)throw Error('Native game audio transport refused');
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
      dynamicPcm:voices!==undefined,arbitraryCodec:false,dynamicPan:voices!==undefined,playbackRate:voices!==undefined,
      gamePause:gamePauseSupported,
      audioClock:'frame-observed host transport'}),
    snapshot:()=>Object.freeze({hostRefused,pendingVoices:[...rawVoices].filter(voice=>!voice.nativeId).length,
      indexedBankBytes:bankBytes,provenanceBytes,...mixer.snapshot()})});
}
