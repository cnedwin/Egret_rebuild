// SPDX-License-Identifier: Apache-2.0
// Verify the actual prepared campaign and its packaged PCM through a host
// double. Hardware output is a separate acceptance boundary.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {registerHooks} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {readPcm16} from './prepare-audio.mjs';

if(process.argv.length!==3)throw Error('Usage: node check-portable-audio.mjs <prepared Lantern game>');
const root=path.resolve(process.argv[2]);
const load=name=>readFile(path.join(root,name));
const project=JSON.parse(await load('project.json'));
const catalog=JSON.parse(await load('assets/lantern-audio.json'));
assert.equal(Object.keys(catalog.cues).length,19);
assert.equal(Object.keys(catalog.scores).length,3);
const bank=readPcm16(await load(catalog.foley),catalog.foleyRate,1);
assert.equal(bank.length,catalog.foleyFrames);
let ranges=0,after=0;
for(const rates of Object.values(catalog.cues))for(const {takes} of rates)for(const {first,count} of takes){
  assert.equal(first,after);assert.ok(count>0);ranges++;after=first+count;
}
assert.equal(after,bank.length);
assert.ok(bank.some(sample=>sample!==0));
const musicSizes=[];
for(const score of Object.values(catalog.scores)){
  assert.ok(project.assets.includes(score.file));
  const bytes=await load(score.file);
  assert.ok(bytes.length<=16*1024*1024);
  const pcm=readPcm16(bytes,score.rate,2);
  assert.equal(pcm.length,score.frames*2);
  assert.ok(pcm.some(sample=>sample!==0));
  musicSizes.push(pcm.length*2);
}
musicSizes.sort((a,b)=>b-a);
const simultaneousBytes=bank.length*2+musicSizes[0]+musicSizes[1];
assert.ok(simultaneousBytes<=24*1024*1024);

const packageUrls=new Map(['@egret/engine','@egret/engine/camera','@egret/engine/particles','@egret/engine/tilemap',
  '@egret/contracts/resources','@egret/spine'].map(name=>[name,import.meta.resolve(name)]));
const hooks=registerHooks({resolve(name,context,next){
  if(name==='@egret/native-game')return {url:new URL('../../project/shared-game.mjs',import.meta.url).href,shortCircuit:true};
  if(name==='@egret/native-engine-project')return {url:new URL('../../project/portable-engine-project.mjs',import.meta.url).href,shortCircuit:true};
  if(packageUrls.has(name))return {url:packageUrls.get(name),shortCircuit:true};
  return next(name,context);
}});
let game;
const voices=new Map(),requests=[],saved=new Map();
let serial=0;
const audio={
  play(file,options){
    assert.ok(project.assets.includes(file),file);
    if(file===catalog.foley)assert.ok(options.first>=0&&options.count>0&&options.first+options.count<=bank.length);
    else assert.ok(options.loop);
    const id=++serial;const voice={id,file,...options};voices.set(id,voice);requests.push({...voice});return id;
  },
  alive:id=>voices.has(id),
  gain(id,value){if(!voices.has(id))return false;assert.ok(value>=0&&value<=1);voices.get(id).gain=value;return true;},
  stop:id=>voices.delete(id),
  master(value){assert.ok(value>=0&&value<=1);return true;}
};
const controller=new AbortController();
const check=signal=>{if(signal?.aborted)throw signal.reason??Object.assign(Error('Canceled'),{name:'AbortError'});};
const read=async(name,signal)=>{
  check(signal);
  if(!project.assets.includes(name))throw Object.assign(Error(name),{name:'NotFoundError'});
  return load(name);
};
const assets={readText:async(name,signal)=>(await read(name,signal)).toString('utf8'),
  readBytes:async(name,signal)=>new Uint8Array(await read(name,signal)),
  async *readChunks(name,signal){
    const bytes=await read(name,signal);for(let at=0;at<bytes.length;at+=65536){check(signal);yield bytes.subarray(at,at+65536);}
  }
};
const storage={getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value),removeItem:key=>saved.delete(key)};
try {
  const {openGame}=await import(pathToFileURL(path.join(root,'portable.mjs')));
  game=await openGame({assets,storage,audio,signal:controller.signal},{capabilities:['assets','input.touch','storage','ui','audio']});
  assert.deepEqual([game.width,game.height],[960,540]);
  function tap(id,x,y){for(const type of ['down','up'])game.input({type,id,x,y,dx:0,dy:0});}
  let tick=0;
  function draw(){return game.capture(tick++);}
  draw();
  tap(1,480,160);
  await Promise.resolve();draw();
  assert.ok(requests.some(call=>call.file===catalog.scores.act1.file&&call.loop),'actual Start must request Act I score');
  assert.ok(requests.some(call=>call.file===catalog.foley),'actual opening gong must use the cue bank');
  tap(2,707,40);draw(); // Native effect preference.
  assert.equal(saved.get('lantern-effects'),'off');
  assert.ok([...voices.values()].every(voice=>voice.loop));
  tap(3,800,40);draw();
  assert.equal(saved.get('lantern-music'),'off');
  assert.ok([...voices.values()].every(voice=>voice.gain===0));
  tap(4,800,40);tap(5,707,40);draw();
  assert.equal(saved.get('lantern-music'),'on');
  assert.equal(saved.get('lantern-effects'),'on');
  game.pause();game.resume();draw();
} finally {
  try {await game?.close();} finally {hooks.deregister();}
}
assert.equal(voices.size,0,'the actual game close must stop all remaining voices');
console.log(JSON.stringify({cueGroups:Object.keys(catalog.cues).length,rateRanges:ranges,scoreTracks:3,simultaneousDecodedBytes:simultaneousBytes,
  requests:requests.length,act1Score:true,openingFoley:true,independentPreferences:true,closeVoices:0,host:'actual campaign with a Node host double'},null,2));
