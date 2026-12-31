// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeWorldSceneScale,encodeWorldSceneScale} from './world3d-scene-scale.mjs';

test('a measured native viewport yields bounded lower-resolution world pixels, not a changed UI stage',()=>{
  const viewport={width:800,height:400,pixelWidth:2400,pixelHeight:1200,pixelRatio:3};
  assert.deepEqual(nativeWorldSceneScale(viewport,1.25),{width:1000,height:500,pixelWidth:2400,pixelHeight:1200});
  const r=nativeWorldSceneScale(viewport,3);
  assert.deepEqual(r,{width:2400,height:1200,pixelWidth:2400,pixelHeight:1200});
  const data=encodeWorldSceneScale(nativeWorldSceneScale(viewport,1.25)),v=new DataView(data.buffer);
  assert.deepEqual(Array.from({length:6},(_,i)=>v.getUint32(i*4,true)),[0x314c5352,1000,500,2400,1200,0]);
  const rounded=nativeWorldSceneScale({width:1001/3,height:601/3,pixelWidth:1001,pixelHeight:601,pixelRatio:3},1.25);
  assert.deepEqual(rounded,{width:417,height:250,pixelWidth:1001,pixelHeight:601});
  for(const value of [
    {...viewport,pixelRatio:2},
    {...viewport,pixelWidth:0},
    {...viewport,width:NaN},
  ])assert.throws(()=>nativeWorldSceneScale(value,1),/viewport/i);
  for(const value of [0,4,NaN])assert.throws(()=>nativeWorldSceneScale(viewport,value),/ratio/i);
  for(const value of [
    {width:1,height:100,pixelWidth:2400,pixelHeight:1200},
    {width:2401,height:1200,pixelWidth:2400,pixelHeight:1200},
    {width:1000,height:500,pixelWidth:2400,pixelHeight:1200,extra:1}
  ])assert.throws(()=>encodeWorldSceneScale(value),/scale/i);
});
import {Scene3D,createPerspectiveCamera3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {analyzeGameCapabilities} from './game-capabilities.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {createEngine} from '@egret/engine';
import {defineSharedGame,openSharedGame} from './shared-game.mjs';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeSceneScaleFixtures} from './world3d-scene-scale-fixtures.mjs';
function lane(bytes){const p=Buffer.from(bytes),n=p.readUInt32LE(16)>>>16,at=p.length-p.readUInt32LE(8)-n;
  for(let i=at+16;i<at+n;){const k=p.toString('ascii',i,i+4),s=p.readUInt32LE(i+4);if(k==='RSL1')return p.subarray(i+8,i+8+s);i+=8+s;}}
test('RSL1 requires post, independent host negotiation and exact same-tick recovery',async()=>{
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5}),viewport={width:72,height:48,pixelWidth:144,pixelHeight:96,pixelRatio:2};
  let sceneScale=nativeWorldSceneScale(viewport,1),post={};
  const desc=()=>({scene,camera,post,sceneScale}),base={composableWorld3D:true,composablePost:true,residentGeometry:true,streamGeometry:true};
  const hud=new Uint8Array(24),view=new DataView(hud.buffer);[0x32524745,0,144,96,0,0].forEach((word,i)=>view.setUint32(i*4,word,true));
  assert.throws(()=>createPortableWorld3D(desc,base).encode(hud,new Map(),1,-1),/scale requires/i);
  assert.throws(()=>createPortableWorld3D(desc,{...base,composablePost:false,composableSceneScale:true}),/scale requires/i);
  const world=createPortableWorld3D(desc,{...base,composableSceneScale:true});
  const packet=world.encode(hud,new Map(),1,-1);assert.deepEqual(lane(packet),Buffer.from(encodeWorldSceneScale(sceneScale)));
  sceneScale=nativeWorldSceneScale(viewport,2);
  assert.deepEqual(lane(world.recover(1,0)),lane(packet));
  post=undefined;assert.throws(()=>world.encode(hud,new Map(),1,-1),/scale requires/i);post={};
  const config={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,composablePost:true};
  let current=world,offered;
  const open=async host=>{offered=host.sharedGameCapabilities;const engine=await createEngine({host});
    return {width:144,height:96,pages:[],world3D:current,capture:()=>engine.captureSharedFrame({width:144,height:96,clearAlpha:0}),close:()=>engine.dispose()};};
  const old=createPortableScene({},open,'old renderer',config);await assert.rejects(old.start(),/scene scale profile/i);await old.close().catch(()=>{});
  const modern=createPortableScene({},open,'GLES',{...config,composableSceneScale:true});await modern.start();
  try{assert(offered.includes('world3d.composableSceneScale'));modern.frame(0,1,-1);}finally{await modern.close();}
  current={...world,composableSceneScale:undefined,encode:()=>packet};
  const forged=createPortableScene({},open,'old renderer',config);await forged.start();
  try{assert.throws(()=>forged.frame(0,1,-1),/scene scale packet/i);}finally{await forged.close();}
  for(const target of ['android','ios','harmonyos','openharmony-api20'])
    assert.equal(analyzeGameCapabilities({target,required:['world3d.composableSceneScale'],metafile:{inputs:{}}}).admitted,target!=='ios',target);
});
test('genuine post+HUD encodings preserve geometry during world-only resolution changes',()=>{
  const dir=mkdtempSync(join(tmpdir(),'egret-scene-scale-'));
  try{writeSceneScaleFixtures(dir);const cases=JSON.parse(readFileSync(join(dir,'world-scene-scale.json')));
    assert.equal(cases.length,5);assert(cases[0].batches>0&&cases.slice(1).every(row=>row.batches===0));
    for(const row of cases.filter(x=>x.recover)){
      const bytes=readFileSync(join(dir,row.name+'.bin')),recovered=readFileSync(join(dir,row.name+'.recover.bin'));
      assert.deepEqual(lane(bytes),lane(recovered));
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('shared game facade retains declared scene scale admission to the actual host',async()=>{
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5});
  const base={composableWorld3D:true,composablePost:true,residentGeometry:true,streamGeometry:true,composableSceneScale:true};
  const requires=['world3d','world3d.composable','world3d.composablePost','world3d.composableSceneScale'];
  assert.throws(()=>defineSharedGame({width:1,height:1,requires:['world3d','world3d.composable','world3d.composableSceneScale'],create(){return {};}}),/requires.*composablePost/);
  const definition=defineSharedGame({width:144,height:96,requires,create(){return {world3D:()=>({scene,camera,post:{},sceneScale:{width:72,height:48,pixelWidth:144,pixelHeight:96}})};}});
  const host={signal:new AbortController().signal,sharedGameCapabilities:[...requires,'world3d.instancing','world3d.residentGeometry','world3d.streamGeometry']};
  const session=await openSharedGame(definition,host,{world3D:{kind:'native',compose:view=>createPortableWorld3D(view,base)}});
  try{assert.equal(session.world3D.composableSceneScale,true);}finally{await session.close();}
});

test('native helpers reuse host-independent code while direct browser imports remain refused',async()=>{
  const {planScreen,createDynamicResolution3D,createPostProcessSettings3D,createCustomPost3D}=await import('./portable-world3d.mjs');
  const v=planScreen({box:{width:800,height:400},design:{width:640,height:360},fit:'expand',pixelRatio:3});
  assert(v.width>=640&&v.height>=360);
  const pace=createDynamicResolution3D({min:.7,max:1.25});
  assert.equal(pace.scale,1.25);assert.ok(pace.update(.03)<=1.25);
  assert.equal(createPostProcessSettings3D().enabled,false);
  assert.equal(createCustomPost3D({key:'probe',glsl:'vec3 customPost(vec3 c,vec2 at){return c;}'}).uniforms.length,16);
  const root=process.cwd(),known='runtime-sdk/project/native-world3d-helpers.mjs',screen='packages/engine/dist/web/screen.js';
  function analyze(importer,path=screen){return analyzeGameCapabilities({target:'android',metafile:{inputs:{[importer]:{imports:[
    {path,original:path,kind:'import-statement'}]}}},workspaceRoot:root,workingDirectory:root});}
  assert.equal(analyze(known).admitted,true);
  const streaming='packages/engine/dist/web/world3d/textureStreaming3D.js';
  assert.equal(analyze(known,streaming).admitted,true);
  assert.equal(analyze('game/native-world3d-helpers.mjs',streaming).admitted,false);
  assert.equal(analyze('runtime-sdk/project/native-play3d-session.mjs',streaming).admitted,false);
  assert.equal(analyze(known,'packages/engine/dist/web/world3d/BrowserPlay3D.js').admitted,false);
  assert.equal(analyze('runtime-sdk/project/other.mjs').admitted,false);
  assert.equal(analyze(known,'packages/engine/dist/web/play.js').admitted,false);
});
