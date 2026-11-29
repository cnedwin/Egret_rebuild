// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createFullAudio} from './full-audio.mjs';
import {createIosScene} from '../../ios/scene.mjs';

const palette = {SCENES:{road:['road','wind'],title:['title','wind'],end:['end','temple']},
  UI:{start:0.58},MIN_GAP:{},forEvent:e=>e.type === 'party' ? ['party',0.53,2] : undefined};

test('the game schedules the original loops, exact Foley slice and spoken clip, then retires its voices', async () => {
  const calls=[], active=new Set();
  const transport={
    play(name,opts) { calls.push([name,opts]); active.add(calls.length); return calls.length; },
    gain(id,value) { return active.has(id); }, alive:id=>active.has(id), stop:id=>active.delete(id),
    master(value){ this.level=value; }
  };
  const host={audio:transport,assets:{async readText(){ return JSON.stringify({sampleRate:22050,cues:{
    'ui-start':['foley-intro',0,13010],party:['foley',200,500],gong:['foley',900,100]
  }}); }}};
  const audio=await createFullAudio(host,palette);
  audio.setMood('title'); audio.start(); audio.playUi('start'); audio.play({type:'wave',x:10,z:0});
  assert.deepEqual(calls.map(x=>x[0]),['audio/title.wav','audio/wind.wav','audio/foley-intro.wav','audio/foley.wav']);
  assert.equal(calls[0][1].loop,true);
  assert.equal(calls[2][1].count,13010);
  assert.equal(calls[3][1].first,200); assert.ok(calls[3][1].pan>0);
  assert.equal(audio.speak('lin-opening'),true); assert.equal(calls.at(-1)[0],'dialogue/lin-opening.mp3');
  assert.equal(audio.speak('../external'),false);
  audio.setVolume(0.5); assert.equal(transport.level,0.435);
  audio.setOn(false); audio.gong(); assert.equal(transport.level,0); assert.equal(calls.length,5);
  audio.setOn(true); audio.setPaused(true); audio.play({type:'wave'}); assert.equal(calls.length,5);
  audio.close(); assert.equal(active.size,0);
  audio.start(); audio.playUi('start'); assert.equal(calls.length,5);
});

test('iOS exposes only the foreground named-asset playback bridge to the open game',async()=>{
  let host,starts=0,gains=0;
  const bridge={audioPlay:()=>++starts,audioGain:()=>++gains,audioAlive:()=>true,audioStop:()=>true,audioMaster:()=>true};
  const scene=createIosScene(bridge,async h=>{host=h;return {width:8,height:8,pages:[],capture(){},close(){return {releases:1};}};});
  await scene.start();
  assert.equal(host.audio.play('sound.wav',{loop:false,first:0,count:1,gain:1,pan:0}),1);
  scene.pause(); assert.equal(host.audio.play('sound.wav',{}),0); scene.resume();
  await scene.close(); assert.equal(host.audio.play('sound.wav',{}),0); assert.equal(starts,1);
  assert.equal(host.audio.gain(1,1),false); assert.equal(gains,0);
});


test('an optional audio host stays silent and accepts a normal game lifecycle',async()=>{
  const audio=await createFullAudio({});
  audio.setMood('title');audio.start();audio.playUi('start');audio.play({type:'wave'});
  assert.equal(audio.speak('lu-meet'),false);
  audio.setPaused(true);audio.setOn(false);audio.setPaused(false);audio.update();audio.close();
});


test('a Home during asynchronous open restores the score after the foreground bridge reopens',async()=>{
  const started=[];
  let audio;
  const bridge={audioPlay(name){started.push(name);return started.length;},audioGain:()=>true,
    audioAlive:()=>true,audioStop:()=>true,audioMaster:()=>true};
  const scene=createIosScene(bridge,async host=>{
    audio=await createFullAudio({...host,assets:{readText:async()=>'{"cues":{}}'}},palette);
    audio.start();
    return {width:8,height:8,pages:[],capture(){},pause(){audio.setPaused(true);},
      resume(){audio.setPaused(false);},close(){audio.close();return {releases:1};}};
  });
  const opening=scene.start();
  scene.pause();
  await opening;
  assert.deepEqual(started,[]);
  scene.resume();
  audio.update();
  assert.deepEqual(started,['audio/road.wav','audio/wind.wav']);
  audio.update();
  assert.equal(started.length,2);
  await scene.close();
});

test('a transient refusal retries only the missing score part and bounds further attempts',async()=>{
  let ready=false;
  const attempts=[];
  const transport={play(name){attempts.push(name);return name==='audio/wind.wav' && !ready ? 0 : attempts.length;},
    alive:()=>true,gain:()=>true,stop:()=>true,master:()=>true};
  const audio=await createFullAudio({audio:transport,assets:{readText:async()=>'{"cues":{}}'}},palette);
  audio.start();
  for(let i=0;i<60;i++) audio.update();
  assert.deepEqual(attempts,['audio/road.wav','audio/wind.wav']);
  audio.setPaused(true);
  ready=true;
  audio.setPaused(false);
  audio.update();
  assert.deepEqual(attempts,['audio/road.wav','audio/wind.wav','audio/wind.wav']);
  audio.close();
});

async function trackedAudio(t, mood) {
  let time=1000;
  t.mock.method(performance,'now',()=>time);
  const attempts=[], alive=new Set();
  const transport={
    play(path,{loop}) { attempts.push({path,loop}); alive.add(attempts.length); return attempts.length; },
    alive:id=>alive.has(id), stop:id=>alive.delete(id), gain:()=>true, master:()=>true
  };
  const audio=await createFullAudio({audio:transport,assets:{readText:async()=>'{"cues":{}}'}},palette);
  audio.setMood(mood); audio.start();
  t.after(()=>audio.close());
  return {audio,attempts,retire:id=>alive.delete(id),advance:ms=>{time+=ms;audio.update();}};
}

test('an asynchronously retired score loop retries after a delay and waits for foreground',async t=>{
  const {audio,attempts,retire,advance}=await trackedAudio(t,'road');
  const paths=()=>attempts.map(({path})=>path);
  assert.deepEqual(paths(),['audio/road.wav','audio/wind.wav']);
  retire(1);
  audio.update();
  advance(499);
  assert.deepEqual(paths(),['audio/road.wav','audio/wind.wav']);
  advance(1);
  assert.deepEqual(paths(),['audio/road.wav','audio/wind.wav','audio/road.wav']);

  retire(3);
  audio.update();
  audio.setPaused(true);
  advance(1500);
  assert.equal(attempts.length,3);
  audio.setPaused(false);
  audio.update();
  assert.deepEqual(paths(),['audio/road.wav','audio/wind.wav','audio/road.wav','audio/road.wav']);
});

test('the completed ending cue stays spent when its ambience loop retries',async t=>{
  const {audio,attempts,retire,advance}=await trackedAudio(t,'end');
  retire(1);
  retire(2);
  audio.update();
  advance(500);
  audio.setMood('end');
  advance(1500);
  assert.deepEqual(attempts,[
    {path:'audio/end.wav',loop:false},{path:'audio/temple.wav',loop:true},{path:'audio/temple.wav',loop:true}
  ]);
});
