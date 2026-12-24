// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import test from 'node:test';

// The players of the page themselves, with those of the system substituted. A device is not part of this.
const source=await readFile(new URL('./project/entry/src/main/ets/pages/AudioPlayers.ets',import.meta.url),'utf8');
const createClass=new Function('fs','media','audio','deviceInfo',
  stripTypeScriptTypes(source).replace(/^import .*;$/gm,'').replace(/^export /gm,'')+'\nreturn AudioPlayers;');
const small='asset-'+'a'.repeat(64)+'.data',large='asset-'+'b'.repeat(64)+'.data',copy=id=>`/cache/egret-audio-4-${id}.bin`;
const settle=()=>new Promise(resolve=>setImmediate(resolve));

function fixture({api=24,parts=2}={}) {
  const systems=[],told=[],files=[];
  class Player {
    state='idle';duration=10000;currentTime=0;calls=[];events=new Map();
    set fdSrc(value) {this.source=value;void Promise.resolve().then(()=>this.to('initialized'));}
    set loop(value) {this.calls.push(['loop',value]);}
    on(type,call) {this.events.set(type,call);}
    off(type) {this.events.delete(type);}
    to(state) {this.state=state;this.events.get('stateChange')?.(state);}
    setVolume(value) {this.calls.push(['volume',value]);}
    setPlaybackRate(value) {this.calls.push(['rate',value]);}
    seek(time) {this.calls.push(['seek',time]);}
    // The system answers a request later, with a change of the state.
    async prepare() {this.calls.push(['prepare']);}
    async play() {this.calls.push(['play']);}
    async pause() {this.calls.push(['pause']);}
    async release() {this.calls.push(['release']);}
  }
  const media={async createAVPlayer() {const player=new Player();systems.push(player);return player;}};
  let handles=8;
  const fs={OpenMode:{CREATE:1,TRUNC:2,READ_WRITE:4},openSync:path=>{files.push(['open',path]);return {fd:++handles};},
    writeSync:(fd,bytes)=>{files.push(['write',bytes.byteLength]);return bytes.byteLength;},
    closeSync:({fd})=>files.push(['close',fd]),unlinkSync:path=>files.push(['unlink',path])};
  const resourceManager={async getRawFileContent(name) {
      if(name===small) return new Uint8Array(5000);
      const part=Number(/-(\d+)\.data$/.exec(name)[1]);
      if(part>=parts) throw Error('missing '+name);
      return new Uint8Array(part===0 ? 65536 : 100);
    }};
  const AudioPlayers=createClass(fs,media,{InterruptHint:{INTERRUPT_HINT_RESUME:1}},{sdkApiVersion:api});
  const players=new AudioPlayers(4,()=>({cacheDir:'/cache',resourceManager}),
    {place:(...place)=>told.push(place),ended:id=>told.push(['ended',id])});
  const ask=(...jobs)=>players.dispatch(JSON.stringify(jobs));
  const open=(more={})=>ask({op:'open',id:7,resource:small,bytes:5000,loop:true,volumeQ16:65535,startMs:0,rateQ16:65536,...more});
  return {players,systems,told,files,ask,open,calls:()=>systems.at(-1).calls.splice(0)};
}

test('a sound begins at its place and speed, and tells where it is',async()=>{
  const f=fixture();f.players.hold(false);
  f.open({startMs:3500,rateQ16:131072,volumeQ16:32768});await settle();
  const [player]=f.systems;
  assert.deepEqual(player.source,{fd:9,offset:0,length:5000});
  assert.deepEqual(f.calls(),[['prepare']]);
  player.to('prepared');
  assert.deepEqual(f.calls(),[['loop',true],['volume',32768/65535],['rate',2],['seek',3500]]);
  // The time of a player that still looks for its place says nothing.
  player.events.get('timeUpdate')(0);
  player.events.get('seekDone')(3500);
  assert.deepEqual([f.calls(),f.told],[[['play']],[]]);
  player.currentTime=3500;player.to('playing');player.events.get('timeUpdate')(3700);
  assert.deepEqual(f.told.splice(0),[[7,3.5,true],[7,3.7,true]]);
  f.ask({op:'volume',id:7,volumeQ16:0},{op:'rate',id:7,rateQ16:65536},{op:'volume',id:8,volumeQ16:1});
  assert.deepEqual(f.calls(),[['volume',0],['rate',1]]);
  f.ask({op:'stop',id:7});f.ask({op:'stop',id:7});
  assert.deepEqual([f.calls(),f.told,f.files.splice(0),player.events.size],
    [[['release']],[],[['open',copy(7)],['write',5000],['close',9],['unlink',copy(7)]],0]);
});

test('plays of one sound at once each read a file of their own, and one that ends leaves the others theirs',async()=>{
  const f=fixture();f.players.hold(false);
  f.open({loop:false});f.open({id:8,loop:false});await settle();
  const [first,second]=f.systems;
  assert.deepEqual([first.source.fd,second.source.fd],[9,10]);
  f.files.length=0;
  // A third is about to have its player as the first one ends.
  f.open({id:9,loop:false});first.to('prepared');first.to('completed');await settle();
  assert.deepEqual([f.told.splice(0),f.systems[2].source.fd],[[['ended',7]],11]);
  assert.deepEqual(f.files.filter(([kind])=>kind!=='open' && kind!=='write'),[['close',9],['unlink',copy(7)]]);
});

test('sounds stand still while the page is away, however soon it is back, and go on',async()=>{
  const f=fixture();f.open();await settle();
  const [player]=f.systems;player.to('prepared');
  // The page was not there yet.
  assert.deepEqual(f.calls().slice(-1),[['volume',1]]);
  f.players.hold(false);player.to('playing');
  assert.deepEqual(f.calls(),[['play']]);
  f.players.hold(true);player.currentTime=2000;player.to('paused');
  assert.deepEqual([f.calls(),f.told.at(-1)],[[['pause']],[7,2,false]]);
  f.players.hold(false);player.to('playing');
  assert.deepEqual(f.calls(),[['play']]);
  // Back before the player has paused: it plays again once it has.
  f.players.hold(true);f.players.hold(false);
  assert.deepEqual(f.calls(),[['pause']]);
  player.to('paused');
  assert.deepEqual(f.calls(),[['play']]);
  player.to('playing');
  // The system pauses it for a call, and lets it go on.
  player.to('paused');
  assert.deepEqual(f.calls(),[]);
  player.events.get('audioInterrupt')({hintType:0});player.events.get('audioInterrupt')({hintType:1});
  assert.deepEqual(f.calls(),[['play']]);
});

test('a player is asked once for what the page tells twice, and one that refuses to pause is asked again',async()=>{
  const f=fixture();f.players.hold(false);f.open();await settle();
  const [player]=f.systems;player.to('prepared');f.calls();
  // The page tells that it is hidden, and then that its application is.
  f.players.hold(false);f.players.hold(false);
  assert.deepEqual(f.calls(),[]);
  player.to('playing');
  f.players.hold(true);f.players.hold(true);
  assert.deepEqual(f.calls(),[['pause']]);
  player.to('paused');
  f.players.hold(false);f.players.hold(false);
  assert.deepEqual(f.calls(),[['play']]);
  player.to('playing');
  player.pause=async()=>{player.calls.push(['pause']);throw Error('refused');};
  f.players.hold(true);await settle();f.players.hold(true);
  assert.deepEqual([f.calls(),f.told.filter(([kind])=>kind==='ended')],[[['pause'],['pause']],[]]);
});

test('the end and the failure of a sound are told once, and its copy is removed',async()=>{
  const f=fixture();f.players.hold(false);
  f.open({resource:large,bytes:65636,loop:false});
  await settle();await settle();
  f.systems[0].to('prepared');f.systems[0].to('completed');
  assert.deepEqual(f.told.splice(0),[['ended',7]]);
  const path=copy(7);
  assert.deepEqual(f.files.splice(0),[['open',path],['write',65536],['write',100],['close',9],['unlink',path]]);
  // A part is missing.
  f.open({resource:large,bytes:200000});await settle();await settle();
  assert.deepEqual([f.told.splice(0),f.files.splice(0).at(-1),f.systems.length],[[['ended',7]],['unlink',path],1]);
  f.open();await settle();
  f.systems[1].to('error');f.systems[1].events.get('error')?.();
  assert.deepEqual(f.told.splice(0),[['ended',7]]);
  // One that is stopped while it is opened has no player and no copy left, and nothing is told of it.
  f.files.length=0;f.open();f.ask({op:'stop',id:7});await settle();
  assert.deepEqual([f.systems.length,f.files.splice(0).at(-1),f.told],[2,['unlink',path],[]]);
  f.open();while(f.systems.length<3) await Promise.resolve();
  f.ask({op:'stop',id:7});await settle();
  assert.deepEqual([f.systems[2].calls,f.systems[2].source,f.files.splice(0).at(-1),f.told],[[['release']],undefined,['unlink',path],[]]);
  f.open();await settle();f.players.close();
  assert.deepEqual([f.systems[3].calls.at(-1),f.told],[['release'],[]]);
  f.ask({op:'open',id:8,resource:'../other',bytes:5});await settle();
  assert.equal(f.systems.length,4);
});

test('a system before API 20 plays a sound at its own speed',async()=>{
  const f=fixture({api:12});f.players.hold(false);
  f.open({rateQ16:131072});await settle();f.systems[0].to('prepared');
  assert.deepEqual(f.calls(),[['prepare'],['loop',true],['volume',1],['play']]);
});
