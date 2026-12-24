// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {copyImageData2DPixels,createImageData2D} from '@egret/engine';
import {createAndroidPortableProject} from './portable-android.mjs';
import {createPortableImages,releaseDecoded} from './portable-images.mjs';

const MiB = 1024 * 1024;
const lifetime = () => new AbortController().signal;

test('a large picture stays as it was packed once the graphics card has it, and is decoded again when it is asked for',async()=>{
  const kept = copyImageData2DPixels[Symbol.for('egret.contracts.imageData2D.heldBytes')];
  let decodes = 0, edge = 1024;
  const images = createPortableImages({decodeImage(bytes) {
    decodes++;
    return {width:edge,height:edge,pixels:new Uint8Array(4*edge*edge).fill(new Uint8Array(bytes)[0])};
  }},lifetime());
  const first = images.decode(Uint8Array.of(7,8,9)), read = () => copyImageData2DPixels(first);
  assert.equal(images.residentBytes(first),3);
  assert.equal(kept(first),0,'the image keeps no pixels itself');
  assert.deepEqual([read()[0],read().length,decodes],[7,4*MiB,1],'the pixels wait for the card');
  assert.equal(images.isReady(first),true);
  releaseDecoded(first);
  assert.equal(images.isReady(first),false);
  releaseDecoded(first);
  assert.deepEqual([read()[5],read()[6],decodes],[7,7,3]);
  // What many pictures wait with is bounded, and the oldest is given up first.
  edge = 2048;
  const more = [1,2,3,4].map(n=>images.decode(Uint8Array.of(n)));
  decodes = 0;
  copyImageData2DPixels(more[3]);
  copyImageData2DPixels(more[1]);
  assert.equal(decodes,0);
  copyImageData2DPixels(more[0]);
  assert.equal(decodes,1);
  images.release(more[2]);
  copyImageData2DPixels(more[2]);
  assert.equal(decodes,2,'nobody waited for it any more');
  images.trim();
  copyImageData2DPixels(more[3]);
  assert.equal(decodes,3);
  // A small picture, and one that is nearly as large packed, keep their pixels.
  edge = 64;
  const small = images.decode(Uint8Array.of(5));
  assert.equal(kept(small),4*64*64);
  assert.equal(images.isReady(small),true);
  assert.equal(images.residentBytes(small),4*64*64);
  assert.equal(copyImageData2DPixels(small)[0],5);
  edge = 512;
  assert.equal(kept(images.decode(new Uint8Array(600*1024))),MiB);
});

/** An Android player with a table of pages. It says what it was given and how. */
function android(more = {}) {
  const pages = new Map(), log = [];
  return {pages,log,native:{
    now:()=>0, pageBinaryVersion:()=>1,
    pageBinary(id,width,height,data) { log.push('page '+id); pages.set(id,data); return true; },
    pageOnce(id,width,height,data) { log.push('once '+id); pages.set(id,data); return true; },
    releasePage(id) { log.push('release '+id); pages.delete(id); },
    textureBudget:()=>112*MiB, textureLimit:()=>256*MiB, ...more
  }};
}
const picture = edge => createImageData2D({width:edge,height:edge,pixels:new Uint8Array(4*edge*edge)});

test('an Android player takes a page once, has it again after its context, and tells of one that its card refused',async()=>{
  const {native,log,pages} = android(), heard = [];
  let memory, table = [1,2].map(slot=>({slot,source:picture(2),width:2,height:2,pixels:()=>new Uint8Array(16)}));
  const project = createAndroidPortableProject({width:8,height:8,openGame:host=>{
    memory = host.textureMemory;
    return {width:8,height:8,get pages(){return table;},currentPages:()=>table,capture(){throw Error('no frame');},close(){},
      memoryPressure:level=>heard.push(level),pagesLost:()=>heard.push('lost'),
      pageRefused(page){heard.push(page.slot);if(page.slot===1)return false;table = table.filter(one=>one!==page);return true;}};
  }},native);
  project.memoryPressure('critical');
  await project.start();
  assert.deepEqual(log,['once 1','once 2']);
  assert.deepEqual(memory,{managed:true,budget:112*MiB,limit:256*MiB,page:64*MiB,upload:16*MiB});
  project.memoryPressure('critical');
  project.memoryPressure('whatever');
  project.pageRefused(2,0,1);
  assert.throws(()=>project.pageRefused(1,0,1),/no memory/);
  log.length = 0;
  project.restorePages();
  assert.deepEqual(log.filter(line=>line.startsWith('once')),['once 1']);
  assert.deepEqual([...pages.keys()].includes(1),true);
  assert.deepEqual(heard,['lost','critical','moderate',2,1,'lost']);
  // The game gives what its next frame shows. A page that it does not give stays in no table: a frame that has a page
  // without its pixels is never drawn.
  table = [1,3,4].map(slot=>({slot,source:picture(2),width:2,height:2,pixels:()=>new Uint8Array(16)}));
  project.restorePages();
  assert.deepEqual([...pages.keys()].sort(),[1,3,4]);
  table = table.slice(0,1);
  log.length = 0;
  project.restorePages();
  assert.deepEqual([...pages.keys()],[1]);
  assert.ok(log.indexOf('release 4') < log.indexOf('once 1'),log.join());
  await project.close();
  project.restorePages();
});

test('a picture that cannot be decoded again is left out as one that the card refused, and an old player ends as it did',async()=>{
  for (const isOld of [false,true]) {
    const {native,log} = android(isOld ? {pageOnce:undefined,textureBudget:undefined,textureLimit:undefined} : {}), heard = [];
    const page = (slot,edge,pixels) => ({slot,source:picture(edge),width:edge,height:edge,pixels});
    let table = [page(1,2,()=>new Uint8Array(16)),page(2,1024,()=>{throw Error('no memory to decode');}),page(3,2,()=>{throw Error('gone');}),
      page(4,1024,()=>new Uint8Array(4*MiB))];
    const project = createAndroidPortableProject({width:8,height:8,openGame:()=>({width:8,height:8,get pages(){return table;},currentPages:()=>table,
      capture(){throw Error('no frame');},close(){},
      pageRefused(page){heard.push(page.slot);table = table.filter(one=>one!==page);return true;}})},native);
    if (isOld) {
      await assert.rejects(project.start(),/no memory to decode/);
      continue;
    }
    await project.start();
    assert.deepEqual(heard.sort(),[2,3]);
    assert.deepEqual(log.filter(line=>line.startsWith('once')),['once 1','once 4']);
    await project.close();
  }
});

test('an Android player from before keeps its pages itself, up to 64 MiB, and a refused one ends the game as it did',async()=>{
  const {native,log} = android({pageOnce:undefined,textureBudget:undefined,textureLimit:undefined});
  let memory = 'unset';
  const large = picture(2048), pages = [1,2,3,4,5].map(slot=>({slot,source:slot===1?large:picture(1),width:2048,height:2048,pixels:()=>new Uint8Array(16*MiB)}));
  const open = count => createAndroidPortableProject({width:8,height:8,openGame:host=>{
    memory = host.textureMemory;
    return {width:8,height:8,pages:pages.slice(0,count),currentPages:()=>pages.slice(0,count),capture(){},close(){}};
  }},native);
  const project = open(4);
  await project.start();
  assert.equal(memory,undefined);
  assert.deepEqual(log,['page 1','page 2','page 3','page 4']);
  assert.throws(()=>project.pageRefused(1,0,1),/no memory/);
  await project.close();
  await assert.rejects(open(5).start(),/atlas set exceeds 64 MiB/);
});

test('an Android player decodes into the memory of the script, where it can',async()=>{
  let given, images;
  const {native} = android({decodeImage(){throw Error('the slow way');},
    decodeImageBinary(bytes){given = [...new Uint8Array(bytes)];return given[0]===9?'{"error":"broken"}':`{"width":2,"height":${given[0]}}`;},
    takeDecodedImage(target){new Uint8Array(target).fill(3);return given[1]!==0;}});
  const project = createAndroidPortableProject({width:8,height:8,openGame:host=>{
    images = host.images;
    return {width:8,height:8,pages:[],currentPages:()=>[],capture(){},close(){}};
  }},native);
  await project.start();
  const image = images.decode(Uint8Array.of(3,1));
  assert.deepEqual([image.width,image.height,...copyImageData2DPixels(image)],[2,3,...Array(24).fill(3)]);
  assert.throws(()=>images.decode(Uint8Array.of(9)),/broken/);
  assert.throws(()=>images.decode(Uint8Array.of(1,0)),/Incomplete/);
  await project.close();
});
