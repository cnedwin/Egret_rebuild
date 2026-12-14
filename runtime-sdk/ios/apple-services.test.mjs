// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {createIosScene} from './scene.mjs';
import {defineSharedGame,openSharedGame} from '../project/shared-game.mjs';

const both={storeKitVersion:()=>1,signInWithAppleVersion:()=>1,appleServicesWake(){},appleServicesClose(){}};
async function fixture(bridge){
  let services;
  const game=defineSharedGame({width:8,height:8,requires:['ui'],create(value){services=value;return {};}});
  const scene=createIosScene(bridge,host=>openSharedGame(game,host,{clock:()=>0}));
  await scene.start();
  return {scene,services,call:services.host.call};
}

test('Apple plugins are negotiated individually and unavailable operations never reach a provider',async()=>{
  for(const patch of [{storeKitVersion:undefined},{signInWithAppleVersion:()=>0},{appleServicesClose:undefined},
    {appleServicesWake:undefined},{storeKitVersion:()=>1.5,signInWithAppleVersion:()=>'1'}]){
    const {scene,services,call}=await fixture({...both,...patch,networkVersion:()=>1,networkWake(){},networkClose(){}});
    for(const id of ['signInWithApple','storeKit']){
      const enabled=!Object.hasOwn(patch,id+'Version')&&Object.keys(patch).every(key=>key.endsWith('Version'));
      assert.equal(services.sharedGameCapabilities.includes('host.'+id),enabled);
      if(!enabled)await assert.rejects(call('egret.'+id,{}),/unavailable/);
    }
    assert.deepEqual(scene.networkRequests(),[]);
    await scene.close();
  }
});

test('Apple replies retain large signed pages, string transaction IDs, cancellation and closure',async()=>{
  let closes=0;
  const {scene,services,call}=await fixture({...both,appleServicesClose(){closes++;},
    gameCenterVersion:()=>1,gameCenterWake(){},gameCenterClose(){}});
  for(const id of ['host.signInWithApple','host.storeKit','host.gameCenter'])assert.ok(services.sharedGameCapabilities.includes(id));
  const appAccountToken='43a90942-3450-4ed7-8bea-97740d500cf2';
  const first=call('egret.storeKit',{operation:'unfinished',appAccountToken});
  const [job]=scene.appleServicesRequests();
  assert.equal(job.action,'egret.storeKit');
  assert.equal(JSON.parse(job.json).appAccountToken,appAccountToken);
  assert.deepEqual(scene.gameCenterRequests(),[]);
  const transaction={productID:'example',transactionID:'18446744073709551614',jws:'q'.repeat(32000)};
  const page={transactions:[transaction],nextCursor:transaction.transactionID};
  scene.appleServicesResult(job.id,true,JSON.stringify(page));
  assert.deepEqual(await first,page);
  const next=call('egret.storeKit',{operation:'unfinished',cursor:page.nextCursor,appAccountToken});
  const [second]=scene.appleServicesRequests();
  assert.deepEqual(JSON.parse(second.json),{operation:'unfinished',cursor:transaction.transactionID,appAccountToken});
  scene.appleServicesResult(second.id,true,'{"transactions":[]}');
  assert.deepEqual(await next,{transactions:[]});
  const controller=new AbortController();
  const login=call('egret.signInWithApple',{operation:'signIn',nonce:'noncenoncenoncenonce',state:'statestatestate1'},controller.signal);
  const [pending]=scene.appleServicesRequests();
  assert.equal(pending.action,'egret.signInWithApple');
  controller.abort();
  await assert.rejects(login,{name:'AbortError'});
  assert.deepEqual(scene.appleServicesRequests(),[{id:pending.id,cancel:true}]);
  const promise=call('egret.storeKit',{operation:'products'});
  const [last]=scene.appleServicesRequests();
  const closing=scene.close();
  await assert.rejects(promise,{name:'AbortError'});
  await closing;
  scene.appleServicesResult(last.id,true,'null');
  await scene.close();
  assert.equal(closes,1);
  assert.deepEqual(scene.appleServicesRequests(),[]);
});
