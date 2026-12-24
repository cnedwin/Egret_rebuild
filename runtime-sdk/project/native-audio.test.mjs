// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {encodeWav} from '@egret/engine/kit';
import {createNativeAudio} from './native-audio.mjs';

const wave = samples => encodeWav([Float32Array.from(samples)], 8000);
function fixture({files = {},limiterSupported=false,gamePauseSupported=false,voices:player,stop,alive, ...options} = {}) {
  let time = 0, state = 'running', id = 0;
  const controller = new AbortController(), voices = new Map(), calls = [], listeners = new Set(), ticks = new Set();
  const audio = {
    get state() {return state;},
    subscribe(fn) {listeners.add(fn);return () => listeners.delete(fn);},
    onTick(fn) {ticks.add(fn);return () => ticks.delete(fn);},
    play(path, spec) {calls.push(['play',path,{...spec}]);voices.set(++id,spec);return id;},
    gain(id,value) {calls.push(['gain',id,value]);return voices.has(id);},
    stop(id) {calls.push(['stop',id]);return voices.delete(id);},
    alive(id) {return voices.has(id);},
    master(value) {calls.push(['master',value]);return true;}
  };
  if(limiterSupported)audio.limiter=settings=>{calls.push(['limiter',settings]);return true;};
  if(player)Object.assign(audio,{voices:player,stop,alive});
  if(gamePauseSupported)audio.pauseGame=paused=>{calls.push(['pauseGame',paused]);return true;};
  const assets = {
    async *readChunks(path,signal) {
      if (!(path in files)) throw Error('missing '+path);
      const data=files[path];
      for(let index=0;index<data.byteLength;index+=64) {
        signal.throwIfAborted();
        yield data.subarray(index,index+64);
      }
    },
    async readText(path,signal) {signal.throwIfAborted();return new TextDecoder().decode(files[path]);}
  };
  const output = createNativeAudio({audio,assets,signal:controller.signal},{clock:()=>time,...options});
  return {output,calls,voices,controller,host:{audio,assets,signal:controller.signal},
    tick(at) {time=at;for(const fn of [...ticks]) fn();},
    setState(value,at=time) {time=at;state=value;for(const fn of [...listeners]) fn(value);},
    get listeners() {return listeners.size+ticks.size;}
  };
}

test('native dynamics explicitly admits the original profile and retires its owner',()=>{
  const settings={threshold:-12,knee:18,ratio:4.2,attack:.008,release:.22};
  assert.throws(()=>fixture({limiter:settings,requireLimiter:true}),/dynamics unavailable/);
  assert.throws(()=>fixture({limiter:{ratio:0}}),/ratio/);
  const f=fixture({limiterSupported:true,limiter:settings,requireLimiter:true});
  assert.equal(f.output.limitations.limiter,true);assert.deepEqual(f.calls.find(row=>row[0]==='limiter'),['limiter',settings]);
  f.output.dispose();assert.deepEqual(f.calls.at(-1),['limiter',null]);
});

test('a failed native dynamics retirement cannot admit a second owner with stale processing',()=>{
  const f=fixture({limiterSupported:true,limiter:true,requireLimiter:true});
  f.host.audio.limiter=()=>false;
  assert.throws(()=>f.output.dispose(),/cleanup|retire/i);
  assert.throws(()=>createNativeAudio(f.host),/One native mixer/);
});
test('reuse core mixer buses, fades, music crossfade, voice ends, and exact packaged playback', async () => {
  const f=fixture({files:{'score.wav':wave([0,0.1,0.2,0.3]),'road.wav':wave([0.3,0.2,0.1,0])},
    volume:0.8,buses:[{name:'music',volume:0.5},{name:'menu',volume:1}]});
  const {mixer,readBytes}=f.output;
  const score=await mixer.decode(await readBytes('score.wav'));
  const road=await mixer.decode(await readBytes('road.wav'));
  const first=mixer.playMusic(score,{fade:1});
  assert.deepEqual(f.calls.at(-1),['play','score.wav',{first:0,count:4,loop:true,gain:0,pan:0}]);
  f.tick(0.5);
  assert.deepEqual(f.calls.at(-1),['gain',1,0.25]);
  const second=mixer.playMusic(road,{fade:1});
  assert.equal(first.state,'stopping');
  mixer.bus('music').setVolume(0.25,{fade:1});
  f.tick(1);
  assert.deepEqual(f.calls.filter(call=>call[0]==='gain').slice(-2),[['gain',1,0.09375],['gain',2,0.1875]]);
  f.tick(1.5);
  assert.equal(await first.ended,'stopped');
  assert.equal(second.state,'playing');
  second.stop();
  assert.equal(await second.ended,'stopped');
  score.release();road.release();f.output.dispose();
  assert.equal(f.voices.size,0);
  assert.equal(f.listeners,0);
});

test('generated PCM cue must byte-match a declared bank range, with aliases retaining original file identity',async()=>{
  const source=wave([0.2,-0.3,0.75,-0.75,0.5]);
  const f=fixture({files:{'bank.wav':source,'voice.mp3':Uint8Array.of(1,2,3),'voice.pcm.wav':wave([0,0.3,0.5])},
    ranges:[{path:'bank.wav',first:1,count:3}],aliases:{'voice.mp3':'voice.pcm.wav'}});
  const {mixer,readBytes}=f.output;
  const bank=await readBytes('bank.wav');
  const generated=wave([-0.3,0.75,-0.75]);
  const cue=await mixer.decode(generated);
  mixer.play(cue,{pan:-0.4,volume:0.7});
  assert.deepEqual(f.calls.at(-1),['play','bank.wav',{first:1,count:3,loop:false,gain:0.7,pan:-0.4}]);
  await assert.rejects(mixer.decode(wave([-0.3,0.75,0.75])),/AUDIO_DECODE_FAILED/);
  const bad=new Uint8Array(bank);bad[44]^=1;
  await assert.rejects(mixer.decode(bank),/AUDIO_DECODE_FAILED/);
  const dialog=await mixer.decode(await readBytes('voice.mp3'));
  mixer.play(dialog);
  assert.deepEqual(f.calls.at(-1),['play','voice.pcm.wav',{first:0,count:3,loop:false,gain:1,pan:0}]);
  f.output.dispose();
});

test('host transport suspends mixer time, queues whileSilent, and resumes exactly once',async()=>{
  const f=fixture({files:{'clip.wav':wave([0,0.5,-0.5])}});
  const {mixer,readBytes}=f.output;
  const clip=await mixer.decode(await readBytes('clip.wav'));
  const voice=mixer.play(clip,{loop:true,fadeIn:1});
  f.tick(0.2);
  f.setState('suspended',0.2);
  assert.equal(mixer.state,'suspended');
  const queued=mixer.play(clip,{whileSilent:'start'});
  assert.equal(mixer.play(clip).endReason,'silent');
  f.tick(50);
  assert.equal(f.calls.filter(call=>call[0]==='play').length,1);
  f.setState('running',50);
  assert.equal(mixer.state,'running');
  f.tick(50.2);
  assert.equal(f.calls.filter(call=>call[0]==='play').length,2);
  assert(Math.abs(f.calls.findLast(call=>call[0]==='gain'&&call[1]===1)[2]-.4)<1e-10);
  f.voices.delete(2);f.tick(50.3);
  assert.equal(await queued.ended,'finished');
  f.controller.abort();
  assert.equal(await voice.ended,'closed');
  assert.equal(mixer.state,'closed');
  assert.equal(f.listeners,0);
});

test('game audio pause is independent of host suspension and preserves live native voices',async()=>{
  const f=fixture({files:{'clip.wav':wave([0,.5,-.5])},gamePauseSupported:true});
  const {mixer,readBytes}=f.output;
  const clip=await mixer.decode(await readBytes('clip.wav'));
  const voice=mixer.play(clip,{loop:true,fadeIn:1});
  f.tick(.2);
  mixer.suspend('game');mixer.suspend('dialog');
  assert.deepEqual(f.calls.filter(row=>row[0]==='pauseGame'),[['pauseGame',true]]);
  assert.equal(mixer.state,'suspended');
  f.setState('suspended',.2);
  f.setState('running',50);
  f.tick(51);
  assert.equal(mixer.state,'suspended');
  assert.equal(f.calls.filter(row=>row[0]==='play').length,1);
  assert.equal(f.voices.size,1);
  mixer.resume('game');f.tick(52);
  assert.equal(mixer.state,'suspended');
  mixer.resume('dialog');f.tick(52.2);
  assert.deepEqual(f.calls.filter(row=>row[0]==='pauseGame'),[['pauseGame',true],['pauseGame',false]]);
  assert.equal(mixer.state,'running');
  assert.equal(f.calls.filter(row=>row[0]==='play').length,1);
  assert(Math.abs(f.calls.findLast(call=>call[0]==='gain'&&call[1]===1)[2]-.4)<1e-10);
  mixer.suspend('game');f.output.dispose();
  assert.equal(await voice.ended,'closed');
  assert.equal(f.voices.size,0);
  assert.deepEqual(f.calls.filter(row=>row[0]==='pauseGame').slice(-2),[['pauseGame',true],['pauseGame',false]]);
});

test('close cancels a pending chunk read, invalidates snapshots and releases exclusive ownership',async()=>{
  const backing=wave([0.1,-0.1]);
  let started,release;
  const begin=new Promise(resolve=>{started=resolve;});
  const gate=new Promise(resolve=>{release=resolve;});
  const controller=new AbortController();
  const audio={state:'running',play(){return 0;},gain(){return false;},alive(){return false;},
    stop(){return false;},master(){return true;},subscribe(){return ()=>{};},onTick(){return ()=>{};}};
  const host={audio,signal:controller.signal,assets:{
    async *readChunks(path,signal) {
      yield backing.subarray(0,16);
      started();await gate;signal.throwIfAborted();yield backing.subarray(16);
    },
    async readText(){return '{}';}
  }};
  const output=createNativeAudio(host);
  assert.throws(()=>createNativeAudio(host),/One native mixer/);
  const pending=output.readBytes('a.wav');
  await begin;
  output.dispose();release();
  await assert.rejects(pending,{name:'AbortError'});
  const next=createNativeAudio(host);
  const clip=await next.mixer.decode(await next.readBytes('a.wav'));
  const dropped=next.mixer.play(clip);
  assert.equal(dropped.state,'ended');
  assert.equal(next.snapshot().hostRefused,1);
  next.dispose();controller.abort();
});

test('source snapshots are bounded and a previously evicted buffer can be read again',async()=>{
  const file=wave([0.1,0.4]);
  const f=fixture({files:{'a.wav':file}});
  const stale=await f.output.readBytes('a.wav');
  for(let i=0;i<256;i++) await f.output.readBytes('a.wav');
  assert.equal(f.output.snapshot().provenanceBytes,256*file.byteLength);
  await assert.rejects(f.output.mixer.decode(stale),/AUDIO_DECODE_FAILED/);
  const ready=await f.output.mixer.decode(await f.output.readBytes('a.wav'));
  assert.equal(ready.sampleRate,8000);
  f.output.dispose();
  assert.equal(f.output.snapshot().provenanceBytes,0);
});

test('a loop that was held goes on from its place, and from its beginning once that end is heard',async()=>{
  const f=fixture({files:{'loop.wav':wave(new Float32Array(8000).fill(.5))}});
  const {mixer,readBytes}=f.output,plays=()=>f.calls.filter(call=>call[0]==='play').map(call=>call[2]);
  const sound=await mixer.decode(await readBytes('loop.wav')),voice=mixer.playMusic(sound,{volume:.5});
  f.tick(.25);
  voice.pause();
  assert.equal(f.voices.size,0);
  f.tick(9);
  voice.resume();
  assert.equal(voice.state,'playing');
  assert.deepEqual(plays().at(-1),{first:2000,count:6000,loop:false,gain:.5,pan:0});
  f.tick(9.1);
  assert(Math.abs(voice.position-.35)<1e-9);
  // Its end is heard, and the whole of it from then on.
  f.voices.clear();f.tick(9.75);
  assert.deepEqual(plays().at(-1),{first:0,count:8000,loop:true,gain:.5,pan:0});
  voice.setVolume(1);
  assert.deepEqual(f.calls.at(-1),['gain',3,1]);
  // A loop that the player ends by itself has ended.
  f.voices.clear();f.tick(9.8);
  assert.equal(await voice.ended,'finished');
  // A place that a game names is one within the file too.
  mixer.playMusic(sound,{offset:.9999999});
  assert.deepEqual(plays().at(-1),{first:7999,count:1,loop:false,gain:1,pan:0});
  assert.equal(plays().length,4);
  f.output.dispose();
});

test('a held loop that waits for its player begins once, where it was',async()=>{
  const f=fixture({files:{'loop.wav':wave(new Float32Array(800).fill(.5))}});
  const {mixer,readBytes}=f.output,voice=mixer.playMusic(await mixer.decode(await readBytes('loop.wav')));
  f.tick(.05);voice.pause();
  f.setState('suspended',.05);
  voice.resume();f.tick(3);
  assert.equal(f.calls.filter(call=>call[0]==='play').length,1);
  f.setState('running',3);f.tick(3);f.tick(3.01);
  assert.deepEqual(f.calls.filter(call=>call[0]==='play').slice(1).map(call=>call[2]),[{first:400,count:400,loop:false,gain:1,pan:0}]);
  f.output.dispose();
});

test('a stream is a packaged file that the player reads itself',async()=>{
  const mp3=new Uint8Array(64);mp3.set([0xff,0xfb,0x90,0x00]);
  const f=fixture({files:{'long.wav':wave(new Float32Array(16000).fill(.5)),'song.mp3':mp3,'talk.mp3':Uint8Array.of(1,2,3),'talk.wav':wave([0,.5,-.5])},
    aliases:{'talk.mp3':'talk.wav'}}),{mixer}=f.output,play=()=>f.calls.findLast(call=>call[0]==='play');
  const long=await mixer.stream('long.wav');
  assert.deepEqual([long.streamed,long.duration,long.decodedBytes],[true,2,0]);
  const first=mixer.playMusic(long);
  assert.deepEqual(play(),['play','long.wav',{first:0,count:16000,loop:true,gain:1,pan:0}]);
  // It has one place: whatever plays it takes that over.
  mixer.play(long,{offset:1});
  assert.equal(first.endReason,'stolen');
  assert.deepEqual(play(),['play','long.wav',{first:8000,count:8000,loop:false,gain:1,pan:0}]);
  // No player goes to a place in a compressed file. It is heard from its beginning.
  const song=mixer.playMusic(await mixer.stream('song.mp3'));
  assert.deepEqual(play(),['play','song.mp3',{first:0,count:0,loop:true,gain:1,pan:0}]);
  f.tick(.001);song.pause();song.resume();
  assert.equal(song.state,'playing');
  assert.deepEqual(play(),['play','song.mp3',{first:0,count:0,loop:true,gain:1,pan:0}]);
  mixer.play(await mixer.stream('talk.mp3'));
  assert.deepEqual(play(),['play','talk.wav',{first:0,count:3,loop:false,gain:1,pan:0}]);
  long.release();
  assert.throws(()=>mixer.play(long),/AUDIO_SOUND_RELEASED/);
  for(const path of ['missing.wav','../long.wav','https://example.test/long.wav']) await assert.rejects(mixer.stream(path),/AUDIO_STREAM_FAILED/);
  f.output.dispose();
  assert.equal(f.voices.size,0);
});

test('provenance-verified compressed containers play whole-clip assets when PCM limiter is inactive',async()=>{
  // Synthetic valid MPEG-1 Layer III 44.1 kHz stereo 128 kbps frame (417 bytes) + ADTS AAC 48 kHz stereo frame (16 bytes)
  const mp3=new Uint8Array(417);
  mp3[0]=0xff;mp3[1]=0xfb;mp3[2]=0x90;mp3[3]=0x00;
  const aac=new Uint8Array(16);
  aac[0]=0xff;aac[1]=0xf1;aac[2]=0x4c;aac[3]=0x80;aac[4]=0x02;aac[5]=0x00;aac[6]=0xfc;
  const f=fixture({files:{'bgm.mp3':mp3,'sfx.aac':aac,'bad.mp3':Uint8Array.of(1,2,3,4)}});
  const {mixer,readBytes}=f.output;
  const bgm=await mixer.decode(await readBytes('bgm.mp3'));
  assert.equal(bgm.sampleRate,44100);
  assert.equal(bgm.channels,2);
  const sfx=await mixer.decode(await readBytes('sfx.aac'));
  assert.equal(sfx.sampleRate,48000);
  assert.equal(sfx.channels,2);
  const music=mixer.playMusic(bgm,{volume:0.6});
  assert.deepEqual(f.calls.at(-1),['play','bgm.mp3',{first:0,count:0,loop:true,gain:0.6,pan:0}]);
  mixer.play(sfx);
  assert.deepEqual(f.calls.at(-1),['play','sfx.aac',{first:0,count:0,loop:false,gain:1,pan:0}]);
  // Unpackaged raw buffers and malformed containers remain rejected
  await assert.rejects(mixer.decode(mp3.slice().buffer),/AUDIO_DECODE_FAILED/);
  await assert.rejects(mixer.decode(await readBytes('bad.mp3')),/AUDIO_DECODE_FAILED/);
  music.stop();
  f.output.dispose();

  // When PCM dynamics limiter is active, compressed containers are refused
  const limited=fixture({files:{'bgm.mp3':mp3},limiterSupported:true,limiter:true,requireLimiter:true});
  await assert.rejects(limited.output.mixer.decode(await limited.output.readBytes('bgm.mp3')),/AUDIO_DECODE_FAILED/);
  limited.output.dispose();
});

/** A player with voices of version 1: what it is asked for is kept, and each voice stands where the test puts it. */
function voiced(options={}) {
  const calls=[],stored=new Map(),live=new Map();
  let id=0,room=true;
  const call=(name,...rest)=>{calls.push([name,...rest]);};
  const f=fixture({...options,voices:{
    play(path,spec) {
      if(path.startsWith('pcm:') && !stored.has(path)) return 0;
      call('play',path,spec);live.set(++id,{path,...spec,place:spec.start});return id;
    },
    begin() {call('begin');return true;},
    gain(at,value,seconds) {call('gain',at,value,seconds);return at===0 || live.has(at);},
    rate(at,value) {call('rate',at,value);return live.has(at);},
    pan(at,value) {call('pan',at,value);return live.has(at);},
    position:at=>live.get(at)?.place ?? -1,
    store(name,bytes) {
      assert(bytes instanceof ArrayBuffer);
      if(room) stored.set(name,new Uint8Array(bytes.slice(0)));
      return room;
    },
    forget(name) {call('forget',name);return stored.delete(name);}
  },stop:at=>{call('stop',at);return live.delete(at);},alive:at=>live.has(at)});
  return Object.assign(f,{calls,stored,live,full() {room=false;}});
}

test('a sound that the game makes is given to the player and played at any speed, on any side',async()=>{
  const f=voiced({files:{'clip.wav':wave([0,.5,-.5])}}),{mixer,readBytes}=f.output;
  assert.deepEqual([f.output.limitations.dynamicPcm,f.output.limitations.playbackRate,f.output.limitations.dynamicPan],[true,true,true]);
  const bytes=wave([.1,.2,.3,.4]),sound=await mixer.decode(bytes);
  assert.deepEqual([...f.stored],[['pcm:1',bytes]]);
  const voice=mixer.play(sound,{rate:1.5,pan:-.25,volume:.5});
  assert.deepEqual(f.calls,[['play','pcm:1',{first:0,count:4,start:0,loop:false,gain:.5,pan:-.25,rate:1.5}]]);
  await undefined;
  assert.deepEqual(f.calls.at(-1),['begin']);
  voice.setRate(.5);voice.setPan(1);voice.setVolume(.25);
  assert.deepEqual(f.calls.slice(2),[['rate',1,.5],['pan',1,1],['gain',1,.25,.005]]);
  // What the player says of its place is where the sound is.
  f.live.get(1).place=.0002;
  assert.equal(voice.position,.0002);
  // The player ends it.
  f.live.clear();f.tick(.1);
  assert.equal(await voice.ended,'finished');
  sound.release();
  assert.equal(f.stored.size,0);
  // A packaged file is played from the package, at any speed too.
  mixer.play(await mixer.decode(await readBytes('clip.wav')),{rate:4});
  assert.deepEqual(f.calls.at(-1),['play','clip.wav',{first:0,count:3,start:0,loop:false,gain:1,pan:0,rate:4}]);
  f.full();
  await assert.rejects(mixer.decode(wave([.7])),/AUDIO_DECODE_FAILED/);
  await assert.rejects(mixer.decode(Uint8Array.of(1,2,3)),/AUDIO_DECODE_FAILED/);
  f.output.dispose();
  assert.equal(f.live.size,0);
});

test('sounds that begin in one turn begin together, and those of a host tick at its end',async()=>{
  const f=voiced(),{mixer}=f.output,names=()=>f.calls.map(([name])=>name).join(' ');
  const parts=await Promise.all([.1,.2,.3,.4].map(level=>mixer.decode(wave([level,level]))));
  for(const part of parts) mixer.play(part,{loop:true});
  await undefined;
  assert.equal(names(),'play play play play begin');
  f.setState('suspended',1);
  for(const part of parts) mixer.play(part,{loop:true,whileSilent:'start'});
  await undefined;
  assert.equal(f.calls.length,5);
  f.setState('running',2);f.tick(2);
  assert.equal(names(),'play play play play begin play play play play begin');
  await undefined;f.tick(2.1);
  assert.equal(f.calls.length,10);
  f.output.dispose();
});

test('a level moves in a line that is told a frame ahead, for a voice and for the whole mix',async()=>{
  const f=voiced({buses:['music']}),{mixer}=f.output,near=(row,at,value)=>{
    assert.equal(row[0],'gain');assert.equal(row[1],at);assert(Math.abs(row[2]-value)<1e-9,`${row}`);assert.equal(row[3],1/60);
  };
  const voice=mixer.playMusic(await mixer.decode(wave([.1,.2])),{fade:1});
  assert.equal(f.calls[0][2].gain,0);
  await undefined;
  f.tick(.5);near(f.calls.at(-1),1,.5+1/60);
  f.tick(1);near(f.calls.at(-1),1,1);
  const {length}=f.calls;
  f.tick(1.1);assert.equal(f.calls.length,length);
  mixer.bus('music').setVolume(.5);f.tick(1.2);near(f.calls.at(-1),1,.5);
  mixer.master.setVolume(0,{fade:1});f.tick(1.7);near(f.calls.at(-1),0,.5-1/60);
  voice.stop({fade:1});f.tick(2.2);
  near(f.calls.at(-1),1,.25-.5/60);
  f.tick(2.7);
  assert.deepEqual(f.calls.at(-1),['stop',1]);
  assert.equal(await voice.ended,'stopped');
  f.output.dispose();
});

test('compressed music goes on from its place after a pause and starts at a place that a game names',async()=>{
  const frame=new Uint8Array(417);frame.set([0xff,0xfb,0x90,0x00]);
  const song=new Uint8Array(417*200);for(let i=0;i<200;i++) song.set(frame,417*i);
  const f=voiced({files:{'song.mp3':song}}),{mixer}=f.output,sound=await mixer.stream('song.mp3');
  assert(Math.abs(sound.duration-200*1152/44100)<1e-9);
  const spec={first:0,count:0,start:0,loop:true,gain:1,pan:0,rate:1};
  const music=mixer.playMusic(sound);
  assert.deepEqual(f.calls.at(-1),['play','song.mp3',spec]);
  f.live.get(1).place=3.25;
  music.pause();
  assert.equal(f.live.size,0);
  assert.equal(music.position,3.25);
  f.tick(60);music.resume();
  assert.deepEqual(f.calls.at(-1),['play','song.mp3',{...spec,start:3.25}]);
  music.stop();
  mixer.playMusic(sound,{offset:2});
  assert.deepEqual(f.calls.at(-1),['play','song.mp3',{...spec,start:2}]);
  // A player that does not say where it is: the clock does, round and round and at the speed of the voice.
  f.live.get(3).place=undefined;
  const loop=mixer.music;
  f.tick(63);
  assert(Math.abs(loop.position-5)<1e-9);
  loop.setRate(2);f.tick(64);
  assert(Math.abs(loop.position-(7-sound.duration))<1e-9);
  f.output.dispose();
});

// Break caught: loops and effects that play on behind the pause menu of a game whose player has no pause of its own.
test('a game that suspends its sound holds every voice in its place, whatever the app does meanwhile',async()=>{
  const f=voiced({files:{'engine.wav':wave([0,.5,-.5,.25])}}),{mixer,readBytes}=f.output;
  assert.equal(f.output.limitations.gamePause,true);
  const engine=await mixer.decode(await readBytes('engine.wav')),bell=await mixer.decode(wave(Array(16000).fill(.1)));
  const loop=mixer.play(engine,{loop:true,rate:2}),once=mixer.play(bell,{pan:-1}),over=mixer.play(bell);
  mixer.playMusic(engine,{fade:1});
  await undefined;
  f.tick(.5);
  f.live.get(1).place=.0003;f.live.get(2).place=.75;f.live.delete(3);
  mixer.suspend();mixer.suspend('menu');
  assert.deepEqual([f.live.size,mixer.state,loop.state,loop.position,once.position],[0,'suspended','playing',.0003,.75]);
  // The app is away and comes back, and the game still holds its sound.
  f.setState('suspended',1);f.setState('running',9);
  const {length}=f.calls;
  f.tick(9);mixer.resume();f.tick(10);
  assert.deepEqual([f.calls.length,f.live.size],[length,0]);
  mixer.resume('menu');f.tick(10);
  const again=f.calls.slice(length).filter(([name])=>name==='play' || name==='begin');
  assert.deepEqual(again.map(([name,path,spec])=>path ? [path,spec.start,spec.loop,spec.pan,spec.rate] : name),
    [['engine.wav',.0003,true,0,2],['pcm:1',.75,false,-1,1],['engine.wav',again[2][2].start,true,0,1],'begin']);
  // The fade goes on where it was, and what was over when the game paused is over.
  assert.equal(again[2][2].gain,.5);
  assert.equal(await over.ended,'finished');
  f.output.dispose();
  assert.equal(f.live.size,0);
});

test('as many voices as on the web are played at once by a player that has them',async()=>{
  const f=voiced(),{mixer}=f.output,sound=await mixer.decode(wave([.1,.2]));
  const loops=Array.from({length:33},()=>mixer.play(sound,{loop:true}));
  assert.deepEqual([f.live.size,loops[31].state,loops[32].endReason],[32,'playing','limit']);
  f.output.dispose();
  assert.throws(()=>fixture({maxVoices:25}),TypeError);
});

test('the length of an MP3 is that of its frames, without what its encoder added',async()=>{
  // 32 to 320 kbit/s in turn: the bit rate of the first frame says nothing of the length.
  const sizes={1:104,9:417,14:1044},make=bits=>{const part=new Uint8Array(sizes[bits]);part.set([0xff,0xfb,bits<<4,0]);return part;};
  const join=parts=>{const all=new Uint8Array(parts.reduce((sum,part)=>sum+part.length,0));let at=0;for(const part of parts){all.set(part,at);at+=part.length;}return all;};
  const parts=Array.from({length:300},(_,index)=>make([1,14,9][index%3]));
  const info=make(9);
  info.set(new TextEncoder().encode('Xing'),36);info[43]=0;
  info.set(new TextEncoder().encode('LAME'),44);info.set([0x24,0x06,0x40],65);
  const tag=new Uint8Array(128);tag.set(new TextEncoder().encode('TAG'));
  const id3=new Uint8Array(20);id3.set([0x49,0x44,0x33,3,0,0,0,0,0,10]);
  const f=voiced({files:{'vbr.mp3':join(parts),'info.mp3':join([id3,info,...parts,tag]),'cut.mp3':join([make(9),new Uint8Array(9000)])}});
  const seconds=async path=>(await f.output.mixer.stream(path)).duration;
  assert.equal(await seconds('vbr.mp3'),300*1152/44100);
  assert.equal(await seconds('info.mp3'),(300*1152-576-1600)/44100);
  // What is not read to its end keeps the estimate from its bit rate.
  assert(Math.abs(await seconds('cut.mp3')-9417*8/128000)<1e-4);
  f.output.dispose();
});

test('a file named Ogg that a package holds as AAC is read by what it holds, with its length to the sample',async()=>{
  const box=(type,...parts)=>{
    const body=Buffer.concat(parts.map(part=>Buffer.from(part))),head=Buffer.alloc(8);
    head.writeUInt32BE(8+body.length);head.write(type,4,'latin1');
    return Buffer.concat([head,body]);
  };
  const words=(...values)=>{const bytes=Buffer.alloc(4*values.length);values.forEach((value,at)=>bytes.writeUInt32BE(value,4*at));return bytes;};
  // 1.5 s, written with 2112 samples of silence before it and 80 after it.
  const sound=Buffer.alloc(28);sound.writeUInt16BE(2,16);sound.writeUInt16BE(44100,24);
  const file=said=>new Uint8Array(Buffer.concat([box('ftyp','M4A ',words(0)),box('moov',
    box('mvhd',words(0,0,0,44100,66150+2192),Buffer.alloc(80)),
    box('trak',box('mdia',box('minf',box('stbl',box('stsd',words(0,1),box('mp4a',sound)))))),
    box('udta',said))]));
  const gapless=box('----','iTunSMPB',words(132),'data',words(1,0),' 00000000 00000840 00000050 0000000000010266 00000000');
  const f=fixture({files:{'fog.ogg':file(gapless),'fog.m4a':file('nothing'),'bad.ogg':new Uint8Array(64)}}),{mixer,readBytes}=f.output;
  const fog=await mixer.decode(await readBytes('fog.ogg'));
  assert.deepEqual([fog.duration,fog.sampleRate,fog.channels],[1.5,44100,2]);
  assert.equal((await mixer.decode(await readBytes('fog.m4a'))).duration,(66150+2192)/44100);
  await assert.rejects(readBytes('bad.ogg').then(bytes=>mixer.decode(bytes)),/AUDIO_DECODE_FAILED|container/);
  f.controller.abort();
});
