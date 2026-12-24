// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createIosScene} from './scene.mjs';

const senses=['host.vibrate','host.motion','host.location','host.keepAwake'];
async function open(bridge) {
  let host;
  const scene=createIosScene(bridge,async value=>{
    host=value;
    return {width:64,height:64,pages:[],capture(){},close(){}};
  });
  await scene.start();
  return {host,scene};
}

test('a phone offers the senses that its player names, and an older player none',async()=>{
  for(const [profile,expected] of [[{},[]],[{senses:()=>''},[]],[{senses:()=>'motion vibrate'},['host.vibrate','host.motion']],
    [{senses:()=>'location camera'},['host.location']],[{senses:()=>'keepAwake'},['host.keepAwake']]]){
    const {scene,host}=await open({sensesWake(){},sensesClose(){},...profile});
    assert.deepEqual(host.sharedGameCapabilities.filter(name=>senses.includes(name)),expected);
    assert.equal(typeof scene.senseRequests,expected.length ? 'function' : 'undefined');
    await scene.close();
  }
  const {scene,host}=await open({senses:()=>'motion'});
  assert.equal(host.sharedGameCapabilities.includes('host.motion'),false,'without a way to wake the player');
  await scene.close();
});

test('a question to a sense goes to the phone alone, and leaves with the game that asked it',async()=>{
  let wakes=0,closes=0;
  const {scene,host}=await open({senses:()=>'motion location',sensesWake(){wakes++;},sensesClose(){closes++;},
    networkVersion:()=>1,networkWake(){},networkClose(){},textEditorVersion:()=>1,editorWake(){}});
  const ask=(action,value,signal)=>host.host.call(action,value,signal);
  const turned=ask('egret.motion',{orientation:true,motion:false,after:0});
  assert.equal(wakes,1);
  const [job]=scene.senseRequests();
  assert.equal(job.action,'egret.motion');
  assert.deepEqual(JSON.parse(job.json),{orientation:true,motion:false,after:0});
  assert.deepEqual([scene.networkRequests(),scene.editorRequests(),scene.senseRequests()],[[],[],[]]);
  scene.senseResult(job.id,true,'{"at":1,"turned":[0,0,0,1]}');
  assert.deepEqual(await turned,{at:1,turned:[0,0,0,1]});
  await assert.rejects(ask('egret.vibrate',{pattern:[60]}),/unavailable/);

  const left=new AbortController(),place=ask('egret.location',{highAccuracy:true,after:0},left.signal);
  const [asked]=scene.senseRequests();
  left.abort();
  await assert.rejects(place,{name:'AbortError'});
  assert.deepEqual(scene.senseRequests(),[{id:asked.id,cancel:true}]);
  await scene.close();
  assert.equal(closes,1);
  assert.deepEqual(scene.senseRequests(),[]);
});
