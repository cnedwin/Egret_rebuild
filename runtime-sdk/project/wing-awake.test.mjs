// SPDX-License-Identifier: Apache-2.0
// A screen that stays awake while a game asks for that: from the game to what the player of a phone is told.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {encodeWav} from '@egret/engine/kit';
import {createAndroidPortableProject} from './portable-android.mjs';
import {design,fixture} from './wing-session.fixture.mjs';

// The page of a packaged game. Its packer resolves this one import.
const hooks=registerHooks({resolve(specifier,context,next) {
  return specifier==='@egret/native-audio' ? {url:new URL('./native-audio.mjs',import.meta.url).href,shortCircuit:true} : next(specifier,context);
}});
let createWingPorts;
try { ({createWingPorts}=await import('../../Wing/server/native-ports.mjs')); }
finally { hooks.deregister(); }

const settle=()=>new Promise(resolve=>setTimeout(resolve,5));

/** A packaged game in the script of the Android player. `told` has what the player heard since it was read last. */
async function phone({senses='vibrate keepAwake',keyboardAndMouse=false,refuses=false}={}) {
  const heard=[],warned=[],replies=new Map();
  let game,window;
  const {host,open}=fixture('2d',async session=>{
    window=await createWingPorts(session,{tuning:{},tables:[]},{...design,assets:{},ranges:[{path:'effects.wav',first:0,count:2}]});
    window.console={...console,log:(...parts)=>warned.push(parts),warn:(...parts)=>warned.push(parts),error:(...parts)=>warned.push(parts)};
    await window.Egret.play({...design,setup(made){game=made;}});
  });
  host.assets.readChunks=async function*(){yield new Uint8Array(encodeWav([Float32Array.of(0,.5)],22050));};
  Object.assign(host.audio,{state:'running',subscribe:()=>()=>{},onTick:()=>()=>{},master:()=>true});
  const own=host.sharedGameCapabilities;
  const player=createAndroidPortableProject({...design,openGame(services) {
    Object.assign(host,{signal:services.signal,host:services.host,keyboardAndMouse,
      sharedGameCapabilities:[...own,...services.sharedGameCapabilities.filter(name=>name.startsWith('host.'))]});
    if(keyboardAndMouse)host.setCursor=()=>{};
    return open();
  }},{page(){},releasePage(){},...(senses!==null&&{senses:()=>senses}),
    hostStart(id,action,json) {
      if(action!=='egret.keepAwake')return false;
      heard.push(JSON.parse(json).on);
      replies.set(id,refuses ? 'No' : 'true');
      queueMicrotask(()=>player.hostResult(id,!refuses));
      return true;
    },
    hostCancel:id=>replies.delete(id),
    hostTake(id){const reply=replies.get(id);replies.delete(id);return reply;}});
  await player.start();
  return {player,game,window,warned,told:()=>heard.splice(0),[Symbol.asyncDispose]:()=>player.close()};
}

test('a phone keeps its screen awake while the game asks, and is asked again when the game is seen again',async()=>{
  await using held=await phone();
  const {player,game,told}=held;
  assert.deepEqual([game.wakeLock,told()],['off',[]]);
  assert.equal(await game.keepAwake(true),'held');
  assert.equal(await game.keepAwake(true),'held');
  assert.deepEqual(told(),[true]);

  player.pause();
  assert.equal(game.wakeLock,'hidden');
  await settle();
  assert.deepEqual(told(),[false]);
  player.resume();
  await settle();
  assert.deepEqual([game.wakeLock,told()],['held',[true]]);

  // As in a page, the screen is one for all scenes of the game.
  await game.restart();
  assert.deepEqual([game.wakeLock,told()],['held',[]]);
  assert.equal(await game.keepAwake(false),'off');
  assert.deepEqual(told(),[false]);
  player.pause();player.resume();
  await settle();
  assert.deepEqual([game.wakeLock,told()],['off',[]]);

  // Asked for out of sight, it is asked of the phone once the game is seen.
  player.pause();
  assert.equal(await game.keepAwake(true),'hidden');
  assert.deepEqual(told(),[]);
  player.resume();
  await settle();
  assert.deepEqual([game.wakeLock,told()],['held',[true]]);
  assert.deepEqual(held.warned,[]);
});

test('a game that has ended lets the screen dim, and the next one asks anew',async()=>{
  for(const round of [1,2]) {
    await using held=await phone();
    const {game,told}=held;
    assert.equal(game.wakeLock,'off','round '+round);
    assert.equal(await game.keepAwake(true),'held');
    assert.deepEqual(told(),[true]);
    await game.dispose();
    await settle();
    assert.deepEqual([game.wakeLock,told(),await game.keepAwake(true),told()],['off',[false],'off',[]]);
  }
});

test('the wake lock of a page works in a phone as it does there',async()=>{
  await using held=await phone();
  const {player,game,window,told}=held,{navigator,Egret}=window,heard=[];
  const lock=await navigator.wakeLock.request('screen');
  assert.deepEqual([lock.type,lock.released,told()],['screen',false,[true]]);
  lock.addEventListener('release',event=>heard.push([event.type,event.target===lock]));
  lock.onrelease=({type})=>heard.push('on'+type);
  // The screen stays awake while one of two still wants that.
  assert.equal(await game.keepAwake(true),'held');
  await lock.release();
  await lock.release();
  assert.deepEqual([lock.released,heard,told()],[true,['onrelease',['release',true]],[true]]);
  await game.keepAwake(false);
  assert.deepEqual(told(),[false]);

  const other=Egret.createBrowserWakeLock();
  assert.equal(await other.keepAwake(true),'held');
  other.dispose();
  assert.deepEqual(told(),[true,false]);
  assert.throws(()=>Egret.createBrowserWakeLock(null),{code:'OPTIONS_INVALID'});

  await assert.rejects(navigator.wakeLock.request('system'),TypeError);
  const lost=await navigator.wakeLock.request();
  player.pause();
  assert.equal(lost.released,true);
  await assert.rejects(navigator.wakeLock.request('screen'),{name:'NotAllowedError'});
  // The answer comes to a game that is not seen any more.
  player.resume();
  const late=navigator.wakeLock.request('screen');
  player.pause();
  await assert.rejects(late,{name:'NotAllowedError'});
  await settle();
  assert.deepEqual(told(),[true,false,true,false]);
  player.resume();
  await settle();
  assert.deepEqual(told(),[]);
});

test('a player that cannot keep its screen awake says so in the status alone',async()=>{
  for(const [name,host] of [['older',{senses:null}],['with other senses',{senses:'vibrate motion location'}],
    ['of a computer',{senses:null,keyboardAndMouse:true}]]) {
    await using held=await phone(host);
    const {player,game,window,told}=held;
    assert.equal('wakeLock' in window.navigator,false,name);
    for(let i=0;i<3;i++)assert.equal(await game.keepAwake(true),'unavailable',name);
    player.pause();player.resume();
    await settle();
    assert.deepEqual([game.wakeLock,await window.Egret.createBrowserWakeLock().keepAwake(true)],['unavailable','unavailable'],name);
    assert.equal(await game.keepAwake(false),'off',name);
    assert.deepEqual([told(),held.warned],[[],[]],name);
  }
  await using refusing=await phone({refuses:true});
  assert.equal(await refusing.game.keepAwake(true),'denied');
  assert.deepEqual(refusing.warned,[]);
});
