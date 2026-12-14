// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {createComposableGlslRegistry,createComposableMetalRegistry} from './world3d-glsl-hooks.mjs';
import {Scene3D,createPerspectiveCamera3D,createCustomShader3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import * as adapter from '../examples/shanhai/materials.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepare} from '../examples/shanhai/prepare.mjs';

test('the prepared stone selects one of three lamps and preserves the second lamp uniform',()=>{
  const code='vec4 customFragment(vec4 lit,vec3 p,vec3 n,vec2 uv){int i=2;return vec4(uCustom[i].xy,vColor.b,uCameraPosition.z);}';
  const shader=adapter.landShader('liubo-stone',code);
  assert.ok(shader.glsl.includes("i==1?uCustom[1]:i==2?uCustom[2]:uCustom[3]"));
  assert.ok(shader.msl.includes("i==1?parameters[1]:i==2?parameters[2]:parameters[3]"));
  const data=new Float32Array(16);
  data[9]=1.25;
  const material=createUnlitMaterial3D();
  material.shader=createCustomShader3D({...shader,uniforms:data});
  for(const create of [createComposableGlslRegistry,createComposableMetalRegistry]){
    const reg=create([{shader,variants:[1]}]);
    const draw=reg.draws(1,true,[{index:0,material,instance:false}]);
    assert.equal(new DataView(draw.buffer).getFloat32(24+9*4,true),1.25);
  }
  assert.throws(()=>adapter.landShader('unknown',''),/surface/);
});

test('a shared surface keeps HDR tags distinct without changing its base lighting or reapplying gain',()=>{
  const material=createUnlitMaterial3D({vertexColors:true});
  material.shader=createCustomShader3D(adapter.landShader('liubo-fire',
    'vec4 customFragment(vec4 lit,vec3 p,vec3 n,vec2 uv){return vColor;}'));
  const input=new Float32Array([.011,1.5,4,.019,1.2,2]);
  const expected=Array.from(input);
  for(let i=0;i<2;i++){
    const encoded=adapter.surfaceColors(material,input);
    assert.ok(encoded.every(v=>v>=0&&v<=1));
    assert.deepEqual(Array.from(encoded,(v,j)=>v*material.color[j%3]),expected);
    assert.deepEqual(Array.from(input),expected);
  }
  assert.throws(()=>adapter.surfaceColors(material,new Float32Array([0,0,17])),/range/);
  const plain=createUnlitMaterial3D();
  assert.equal(adapter.surfaceColors(plain,input),input);
});

// Optional integration with the reviewed game. Only load the freshly prepared,
// fingerprint-checked copy. Keep the external game and all its assets out of CI.
const input=process.env.EGRET_SHANHAI_SOURCE;
test('all ten chapters preserve native surface tags and shaders on both packet paths',
  {skip:!input && 'Set EGRET_SHANHAI_SOURCE to the reviewed Shanhai directory'},async()=>{
  const root=mkdtempSync(join(tmpdir(),'egret-surface-'));
  const game=join(root,'game');
  const aliases=new Map([
    ['@egret/native-world3d','./portable-world3d.mjs'],
    ['@egret/native-world-pages','./native-world-pages.mjs']
  ]);
  let routes;
  try {
    await prepare(input,game);
    const load=path=>import(pathToFileURL(join(game,path)).href);
    routes=registerHooks({resolve(name,context,next){
      if(aliases.has(name))return {url:new URL(aliases.get(name),import.meta.url).href,shortCircuit:true};
      return next(name,name==='@egret/engine'||name.startsWith('@egret/engine/')
        ? {...context,parentURL:import.meta.url}:context);
    }});
    const {framing}=await load('src/camera.mjs');
    const {createGame}=await load('src/sim/game.mjs');
    const {createEnvironment}=await load('src/environment.mjs');
    const {wingWorld}=await load('wing-world.mjs');
    const {materialHooks}=await load('native-materials.mjs');
    for(const [backend,flag] of [['glsl','composableGlslHooks'],['metal','composableMetalHooks']]){
      const declarations=materialHooks[backend];
      assert.equal(declarations.filter(({shader})=>shader[backend==='metal'?'msl':'glsl'].includes('customSurface(')).length,18);
      // The sampler sees atlas coordinates but the fog ramp belongs to a
      // single tile. All nine skies need the same local edge falloff.
      const ridge=declarations.find(({shader})=>shader.key==='shanhai-far-ridge').shader;
      const code=backend==='metal'?ridge.msl:ridge.glsl;
      assert.ok(code.includes('1672./544.,941./306.') && code.includes('smoothstep(.48,.72,a.y)'));
      assert.ok(!code.includes('texture(') && code.includes('edge'));
      for(let chapter=1;chapter<=10;chapter++){
        const scene=new Scene3D(),camera=createPerspectiveCamera3D({near:.095,far:196,fov:43,aspect:1100/630});
        const eye=framing(camera),env=createEnvironment(scene,{low:true,reduced:false});
        try {
          const state=createGame(722);
          state.chapter=chapter;
          state.player.z=48.6;
          for(let i=0;i<144;i++)env.update(state,1/60,eye.move(state,1/60,false,false));
          const changes=new Set();
          const host=wingWorld({},1100,630,name=>changes.add(name),{flag,declarations});
          const world=host.compose(()=>({scene,camera}));
          const hud=new Uint8Array(24),header=new DataView(hud.buffer);
          [0x32524745,1,1100,630].forEach((n,i)=>header.setUint32(i*4,n,true));
          const frame=world.encode(hud,new Map(),1,0);
          assert.ok(new DataView(frame.buffer,frame.byteOffset).getUint16(16,true)>0);
          assert.deepEqual([...changes].filter(name=>name!=='lambert-as-rough-standard'),[],backend+' chapter '+chapter);
        } finally {env.dispose();}
      }
    }
  } finally {
    routes?.deregister();
    rmSync(root,{recursive:true,force:true});
  }
});
