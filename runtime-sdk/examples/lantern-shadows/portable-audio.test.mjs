// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {createPortableLanternSound} from './portable-audio.mjs';
import {renderRate} from './prepare-audio.mjs';

function fixture() {
  const voices=new Map(),calls=[],saved=new Map(),overlap=[];
  let next=1;
  const audio={
    play(file,options){const id=next++;voices.set(id,{file,...options});calls.push({id,file,...options});
      overlap.push([...voices.values()].filter(v=>v.loop).length);return id;},
    alive:id=>voices.has(id),
    gain(id,value){if(!voices.has(id))return false;voices.get(id).gain=value;return true;},
    stop:id=>voices.delete(id)
  };
  const storage={getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)};
  const catalog={schemaVersion:1,foley:'cues.wav',cues:{
    swish:[{rate:1,takes:[{first:0,count:100}]},{rate:1.7,takes:[{first:100,count:59}]}],
    staff:[{rate:1,takes:[{first:159,count:50}]}]
  },scores:{
    act1:{file:'gate.wav',frames:160000,rate:16000},
    act2:{file:'orchard.wav',frames:192000,rate:16000},
    act3:{file:'furnace.wav',frames:208000,rate:16000}
  }};
  return {audio,storage,catalog,voices,calls,saved,overlap,sound:createPortableLanternSound(audio,storage,catalog)};
}

test('score transitions keep independent music and effect preferences and retire voices',()=>{
  const {sound,voices,calls,saved}=fixture();
  sound.update(0);
  sound.score('act1');
  const gate=calls.at(-1).id;
  assert.equal(calls.at(-1).loop,true);
  for(let t=250;t<=1000;t+=250)sound.update(t);
  assert.ok(Math.abs(voices.get(gate).gain-0.84*0.78)<1e-6);
  sound.play('swish',{rate:1.7,pan:1,volume:0.5});
  const cue=calls.at(-1);
  assert.deepEqual({...cue,id:0},{id:0,file:'cues.wav',first:100,count:59,gain:0.336,pan:0.62});
  sound.play('swish',{rate:1.7});
  assert.equal(calls.length,2);
  sound.muted=true;
  assert.equal(saved.get('lantern-effects'),'off');
  assert.ok(!voices.has(cue.id)&&voices.has(gate));
  sound.musicMuted=true;
  assert.equal(saved.get('lantern-music'),'off');
  assert.equal(voices.get(gate).gain,0);
  sound.score('act2');
  assert.equal(calls.length,2);
  sound.musicMuted=false;
  const orchard=calls.at(-1).id;
  assert.equal(calls.at(-1).file,'orchard.wav');
  assert.equal(sound.state().scoreDecks,2);
  for(let t=1250;t<=2250;t+=250)sound.update(t);
  assert.ok(!voices.has(gate)&&voices.has(orchard));
  sound.dim(true);
  for(let t=2500;t<=4000;t+=250)sound.update(t);
  assert.ok(voices.get(orchard).gain<0.25);
  sound.pause();
  const count=calls.length;
  sound.muted=false;sound.play('staff');
  assert.equal(calls.length,count);
  sound.resume();sound.update(10000);sound.play('staff');
  assert.equal(calls.length,count+1);
  sound.close();sound.close();
  assert.equal(voices.size,0);
  sound.score('act3');sound.play('staff');sound.update(12000);
  assert.equal(voices.size,0);
});

test('a missing score voice can retry after native output retirement',()=>{
  const {sound,voices,calls}=fixture();
  sound.update(0);sound.score('act1');
  voices.clear();
  for(let t=250;t<=1250;t+=250)sound.update(t);
  assert.equal(calls.length,2);
  assert.equal(calls[1].file,'gate.wav');
  assert.ok(voices.has(calls[1].id));
  sound.close();
});

test('rapid act changes release the earlier fade before admitting a third score',()=>{
  const {sound,voices,overlap}=fixture();
  sound.update(0);
  sound.score('act1');sound.update(100);
  sound.score('act2');sound.update(200);
  sound.score('act3');
  assert.deepEqual(overlap,[1,2,2]);
  assert.equal(voices.size,2);
  sound.close();
});

test('fixed-rate preparation preserves unit-rate samples and periodic stereo constants',()=>{
  const mono=Int16Array.of(100,200,-300);
  assert.deepEqual(renderRate(mono,1,1,1),mono);
  const stereo=Int16Array.from({length:200},(_,i)=>i%2?700:-900);
  const converted=renderRate(stereo,2,44100,16000,true);
  assert.equal(converted.length,Math.round(100*16000/44100)*2);
  assert.ok(converted.every((v,i)=>v===(i%2?700:-900)));
});
