// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {encodeWav} from '@egret/engine/kit';
import {createNativeAudio} from './native-audio.mjs';

const wave = samples => encodeWav([Float32Array.from(samples)], 8000);
function fixture({files = {},limiterSupported=false,gamePauseSupported=false, ...options} = {}) {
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
