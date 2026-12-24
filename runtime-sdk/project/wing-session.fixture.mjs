// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {createImageData2D} from '@egret/engine';
import {encodeProjectFrame} from '../scene/project-frame.mjs';
import {wingCapabilities} from './wing-profile.mjs';
import * as shaders from './wing-shaders.mjs';

// A player for the tests of Wing's native session: genuine engine objects on services that the test owns, without a
// platform font renderer or GPU. Resolve exactly the public aliases injected by the standalone game packers.
const routes = new Map([
  ['@egret/native-game','./shared-game.mjs'],
  ['@egret/native-world3d','./portable-world3d.mjs'],
  ['@egret/native-world-pages','./native-world-pages.mjs'],
  ['@egret/native-play3d-session','./native-play3d-session.mjs']
]);
const hooks = registerHooks({resolve(specifier,context,next) {
  return routes.has(specifier)
    ? {url:new URL(routes.get(specifier),import.meta.url).href,shortCircuit:true}
    : next(specifier,context);
}});
export let openWingGame;
try { ({openWingGame} = await import('./wing-session.mjs')); }
finally { hooks.deregister(); }

export const design = {width:320,height:200};
export function fixture(mode,start,extras={}) {
  const controller = new AbortController();
  const saves = new Map(), reads = [];
  let now = 0;
  const host = {
    signal:controller.signal,
    sharedGameCapabilities:wingCapabilities(mode),
    audio:{play(){},stop(){},master(){},alive(){},gain(){}},
    storage:{
      setItem(key,value){saves.set(key,value);},
      getItem:key=>saves.get(key) ?? null,
      removeItem:key=>saves.delete(key)
    },
    images:{
      decode(bytes){
        assert.deepEqual([...bytes],[1,2,3]);
        return createImageData2D({width:1,height:1,pixels:Uint8Array.of(100,130,140,255)});
      },
      page(){},updateRegion(){}
    },
    assets:{
      readBytes(){},readText(){},
      async *readChunks(name) {reads.push(name);yield Uint8Array.of(1,2);yield Uint8Array.of(3);}
    },
    raster:{
      loadPng(){throw Error('Unpackaged image');},
      measureText(runs){return runs.map(run=>run.text.length*run.size/2);},
      graphemes(text){return Array.from(text);},
      measureTextInk(runs){return runs.map(run=>({width:run.text.length*run.size/2,
        ascent:run.size*.8,descent:run.size*.2,left:0,right:run.text.length*run.size/2,
        top:-run.size*.8,bottom:run.size*.2}));},
      drawText(width,height){return createImageData2D({width,height,pixels:new Uint8Array(width*height*4).fill(255)});}
    }
  };
  const project = {...design,mode,start,shaders,assets:{'assets/a.png':'assets/packed.png'},...extras};
  return {host,reads,abort:()=>controller.abort(),open:options=>openWingGame(host,project,{clock:()=>now,...options}),elapse:delta=>{now+=delta;}};
}

export function encode(game,tick,renderer) {
  const frame = game.capture(tick);
  const pages = new Map(game.currentPages().map(({source,slot})=>[source,slot]));
  return encodeProjectFrame(frame,tick,pages,renderer);
}

/** What the renderers of the four players draw besides plain pictures: given to `encode` once a host has said it. */
export const renderer = {subtreeEffects:true,alphaMask:true,affineClip:true,spineTintScreen:true,groupErase:true};
export function draws(host) {
  host.sharedGameCapabilities = [...host.sharedGameCapabilities,'ui.alphaMask','ui.affineClip','ui.spineTintScreen','ui.groupErase'];
}
