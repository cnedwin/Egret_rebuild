// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {writeDepthPostFixtures} from '../ios/depth-post-metal-fixtures.mjs';
import {encodeWorldDepthPost} from './world3d-depth-post.mjs';
import {analyzeGameCapabilities} from './game-capabilities.mjs';
import {Scene3D,Mesh3D,createPerspectiveCamera3D,createPlaneGeometry3D,createUnlitMaterial3D,mat4Invert} from '@egret/engine/world3d';
const src='vec3 customPost(vec3 color, vec2 uv) { vec3 p=unprojectDepth(uv,rawDepth(uv));return color+vec3(length(p)*uPostCustom[0].x+gl_FragCoord.x*0.001); }';
const film=()=>({key:'depth-a',glsl:src,uniforms:new Float32Array(16)});
function camera(){const c=createPerspectiveCamera3D({fov:55,near:.1,far:50,aspect:1});c.setPosition(0,0,4);return c;}
function lanes(bytes){const p=Buffer.from(bytes),n=p.readUInt32LE(16)>>>16,at=p.length-p.readUInt32LE(8)-n,m=new Map();for(let i=at+16;i<at+n;){const k=p.toString('ascii',i,i+4),s=p.readUInt32LE(i+4);m.set(k,p.subarray(i+8,i+8+s));i+=8+s;}return m;}
test('DPT1 accepts only bounded depth options and structurally valid trusted hooks',()=>{
  const c=camera(),f=film();c.updateProjectionMatrix();
  const p=Buffer.from(encodeWorldDepthPost(c,{radius:.67,intensity:1.14,bias:.025},f));
  assert.equal(p.toString('ascii',0,4),'DPT1');assert.equal(p.readUInt32LE(8),3);assert.equal(p.readUInt32LE(12),src.length);
  const inverse=new Float32Array(16);assert.ok(mat4Invert(inverse,c.projectionMatrix));
  for(let i=0;i<16;i++)assert.equal(p.readFloatLE(16+4*i),inverse[i]);
  assert.equal(p.toString('ascii',160,160+src.length),src);
  for(const value of [{radius:0},{radius:65},{intensity:Infinity},{bias:-.1},{unknown:1}]) assert.throws(()=>encodeWorldDepthPost(c,value,undefined),/depth post/i);
  for(const glsl of ['#define x y\n'+src,'uniform sampler2D tex;'+src,src.replace('gl_FragCoord','gl_FragDepth'),src.replace('customPost','wrong'),src+'}'])
    assert.throws(()=>encodeWorldDepthPost(c,undefined,{...f,glsl}),/depth post/i);
});
test('camera aspect and per-tick post uniforms are captured; same-tick recovery preserves all lanes',()=>{
  const scene=new Scene3D(),c=camera(),f=film();scene.addChild(new Mesh3D(createPlaneGeometry3D(),createUnlitMaterial3D()));
  const view=()=>({scene,camera:c,post:{ssao:{radius:.67},custom:f,bloom:{levels:2},fxaa:true}});
  const base={composableWorld3D:true,composablePost:true,residentGeometry:true,streamGeometry:true};
  const h=Buffer.alloc(24);[0x32524745,1,144,96,0,0].forEach((x,i)=>h.writeUInt32LE(x,i*4));
  assert.throws(()=>createPortableWorld3D(view,base).encode(h,new Map(),1,0),/ssao.*opt.in/i);
  const world=createPortableWorld3D(view,{...base,composableSsao:true,composableCustomPost:true});
  const first=Buffer.from(world.encode(h,new Map(),1,0));const blocks=lanes(first);assert.deepEqual([...blocks.keys()],['PST1','DPT1']);
  assert.equal(c.aspect,1.5);const inverse=new Float32Array(16);mat4Invert(inverse,c.projectionMatrix);assert.equal(blocks.get('DPT1').readFloatLE(16),inverse[0]);
  f.uniforms[0]=.5;h.writeUInt32LE(2,4);const second=Buffer.from(world.encode(h,new Map(),1,1));assert.equal(second.readUInt32LE(168),0);
  assert.equal(lanes(second).get('DPT1').readFloatLE(96),.5);f.uniforms[0]=.75;
  const recovery=lanes(world.recover(1,2));assert.deepEqual(recovery.get('DPT1'),lanes(second).get('DPT1'));
});
test('native exporter separately admits shared SSAO and GLES-only custom post',()=>{
  for(const target of ['android','ios','harmonyos','openharmony-api20']) {
    const requirements=['world3d.composable','world3d.composablePost','world3d.composableSsao'];
    assert.equal(analyzeGameCapabilities({target,required:requirements,metafile:{inputs:{}}}).admitted,true,target);
    assert.equal(analyzeGameCapabilities({target,required:[...requirements,'world3d.composableCustomPost'],metafile:{inputs:{}}}).admitted,target!=='ios',target);
  }
});

test('shared actual opaque depth scene publishes bounded SSAO and GLSL fixtures',()=>{
  const d=mkdtempSync(join(tmpdir(),'egret-depth-post-'));try{writeDepthPostFixtures(d);const frames=JSON.parse(readFileSync(join(d,'world-depth-post-composable.json')));assert.equal(frames.length,6);assert.ok(frames[2].recoveryBatches);assert.ok(frames[4].recoveryBatches);assert.equal(frames[4].probes.length,2);}finally{rmSync(d,{recursive:true,force:true});}
});

test('native host refuses forged/nonnegotiated depth options before bridge submission',async()=>{
  const {createEngine}=await import('@egret/engine');const {createPortableScene}=await import('./portable-scene.mjs');
  const scene=new Scene3D(),c=camera();scene.addChild(new Mesh3D(createPlaneGeometry3D(),createUnlitMaterial3D()));
  const world=createPortableWorld3D(()=>({scene,camera:c,post:{ssao:{},custom:film()}}),{composableWorld3D:true,composablePost:true,composableSsao:true,composableCustomPost:true,residentGeometry:true,streamGeometry:true});
  let current=world;
  const open=async host=>{const engine=await createEngine({host});return {width:144,height:96,pages:[],world3D:current,capture:()=>engine.captureSharedFrame({width:144,height:96,clearAlpha:0}),close:()=>engine.dispose()};};
  const cfg={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,composablePost:true};
  const legacy=createPortableScene({},open,'v8',cfg);await assert.rejects(legacy.start(),/SSAO post profile/i);await legacy.close().catch(()=>{});
  const metal=createPortableScene({},open,'Metal',{...cfg,composableSsao:true});await assert.rejects(metal.start(),/custom depth post profile/i);await metal.close().catch(()=>{});
  const h=Buffer.alloc(24);[0x32524745,0,144,96,0,0].forEach((x,i)=>h.writeUInt32LE(x,i*4));const packet=world.encode(h,new Map(),1,-1);
  current={...world,composableCustomPost:undefined,encode:()=>packet};const forged=createPortableScene({},open,'Metal',{...cfg,composableSsao:true});await forged.start();
  try{assert.throws(()=>forged.frame(0,1,-1),/custom depth post packet/);}finally{await forged.close();}
});
