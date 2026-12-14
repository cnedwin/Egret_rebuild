// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createIosScene} from './scene.mjs';
import {defineSharedGame,openSharedGame} from '../project/shared-game.mjs';

const enabled={gameCenterVersion:()=>1,gameCenterWake(){},gameCenterClose(){}};
const online={networkVersion:()=>1,networkWake(){},networkClose(){}};

test('an ordinary shared game sees the optional plugin on its existing services.host channel',async()=>{
  let services;
  const game=defineSharedGame({width:8,height:8,requires:['ui'],create(value){services=value;return {};}});
  const scene=createIosScene(enabled,host=>openSharedGame(game,host,{clock:()=>0}));
  try{
    await scene.start();
    assert.ok(services.sharedGameCapabilities.includes('host.gameCenter'));
    const request=services.host.call('egret.gameCenter',{operation:'reportAchievement',achievementID:'first',percentComplete:100});
    const [job]=scene.gameCenterRequests();
    assert.deepEqual(JSON.parse(job.json),{operation:'reportAchievement',achievementID:'first',percentComplete:100});
    scene.gameCenterResult(job.id,true,'{"ok":true}');
    assert.deepEqual(await request,{ok:true});
  }finally{await scene.close();}
});
async function open(bridge) {
  let host;
  const scene=createIosScene(bridge,async value=>{
    host=value;
    return {width:64,height:64,pages:[],capture(){},close(){}};
  });
  await scene.start();
  return {host,scene,call:(operation,signal)=>host.host.call('egret.gameCenter',{operation},signal)};
}

test('Game Center requires a complete native plugin and never falls through to network',async()=>{
  for(const profile of [{},{...enabled,gameCenterVersion:()=>0},{...enabled,gameCenterVersion:()=>1.5},
    {...enabled,gameCenterVersion:()=> '1'},{...enabled,gameCenterWake:null},{...enabled,gameCenterClose:null}]){
    const {scene,host,call}=await open({...profile,...online});
    assert.equal(host.sharedGameCapabilities.includes('host.gameCenter'),false);
    assert.equal(scene.gameCenterRequests,undefined);
    await assert.rejects(call('authenticate'),/unavailable/);
    assert.deepEqual(scene.networkRequests(),[]);
    await scene.close();
  }
});

test('Game Center owns replies, cancellation and scene closure independently of editor and network',async()=>{
  let closes=0;
  const {scene,host,call}=await open({...enabled,...online,gameCenterClose(){closes++;},textEditorVersion:()=>1,editorWake(){}});
  assert.ok(host.sharedGameCapabilities.includes('host.gameCenter'));
  assert.deepEqual(scene.gameCenterRequests(),[]);
  const status=call('status');
  const [job]=scene.gameCenterRequests();
  assert.deepEqual(JSON.parse(job.json),{operation:'status'});
  assert.deepEqual(scene.networkRequests(),[]);
  assert.deepEqual(scene.editorRequests(),[]);
  scene.networkResult(job.id,true,'null');
  scene.gameCenterResult(job.id,true,'{"authenticated":false}');
  scene.gameCenterResult(job.id,true,'null');
  assert.deepEqual(await status,{authenticated:false});
  const controller=new AbortController();
  const auth=call('authenticate',controller.signal);
  const [pending]=scene.gameCenterRequests();
  scene.pause();
  controller.abort();
  await assert.rejects(auth,{name:'AbortError'});
  assert.deepEqual(scene.gameCenterRequests(),[{id:pending.id,cancel:true}]);
  scene.resume();
  scene.gameCenterResult(pending.id,true,'{"authenticated":true}');
  const score=host.host.call('egret.gameCenter',{operation:'submitScore',leaderboardID:'wrong',score:42});
  const [rejected]=scene.gameCenterRequests();
  scene.gameCenterResult(rejected.id,false,'GAME_CENTER_INVALID_REQUEST');
  await assert.rejects(score,/GAME_CENTER_INVALID_REQUEST/);
  const dashboard=call('showAchievements');
  const [active]=scene.gameCenterRequests();
  const closing=scene.close();
  await assert.rejects(dashboard,{name:'AbortError'});
  await closing;
  scene.gameCenterResult(active.id,true,'{"ok":true}');
  await assert.rejects(call('status'),{name:'AbortError'});
  assert.deepEqual(scene.gameCenterRequests(),[]);
  await scene.close();
  assert.equal(closes,1);
});

test('Game Center works offline and shares the bounded host request budget',async()=>{
  const {scene,call}=await open(enabled);
  const calls=Array.from({length:32},()=>call('status'));
  await assert.rejects(call('status'),/capacity/);
  for(let i=0;i<4;i++){
    const batch=scene.gameCenterRequests();
    assert.equal(batch.length,8);
    for(const job of batch)scene.gameCenterResult(job.id,true,'{"authenticated":true}');
  }
  assert.ok((await Promise.all(calls)).every(value=>value.authenticated));
  await scene.close();
});
