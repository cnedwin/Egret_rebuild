// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createCustomShader3D,createStandardMaterial3D,createUnlitMaterial3D,createBoxGeometry3D,createPerspectiveCamera3D,InstancedMesh3D,Mesh3D,Scene3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createComposableGlslRegistry} from './world3d-glsl-hooks.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {analyzeGameCapabilities} from './game-capabilities.mjs';
import {createEngine} from '@egret/engine';
const fragment='float hookHelper(float n){return n;} vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){if(uv.x<0.2)discard;return vec4(c.rgb*hookHelper(uCustom[0].x),c.a);}';
const normal='vec3 customNormal(vec3 n,vec3 p,vec2 uv){return n+vec3(hookHelper(uCustom[0].y),0.,0.);}';
const vertex='vec3 customVertex(vec3 p,vec3 local,vec3 n,vec2 uv,vec4 color){return p+vec3(uCustom[0].z,0.,0.);}';
const shader=()=>createCustomShader3D({key:'trusted-hook',glsl:fragment,glslNormal:normal,glslVertex:vertex,uniforms:[.3,.1,.2]});
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const HKS1=0x31534b48,HKD1=0x31444b48,WFX1=0x31584657;
function lanes(packet){const v=view(packet),length=v.getUint32(16,true)>>>16,at=packet.length-v.getUint32(8,true)-length,result=new Map();assert.equal(v.getUint32(at,true),WFX1);for(let p=at+16;p<at+length;){let n=v.getUint32(p+4,true);result.set(v.getUint32(p,true),packet.slice(p+8,p+8+n));p+=8+n;}return result;}
function hud(id){const b=new Uint8Array(24),v=view(b);[0x32524745,id,144,96,0,0].forEach((n,i)=>v.setUint32(i*4,n,true));return b;}
test('trusted declarations preserve exact three stages and reject foreign resources or discard outside fragment body',()=>{
 const value=shader(),reg=createComposableGlslRegistry([{shader:value,variants:[0,2]}]);const cat=reg.catalog(),c=view(cat);
 assert.equal(c.getUint32(0,true),HKS1);assert.equal(c.getUint32(4,true),1);assert.equal(c.getUint32(20,true),5);
 assert.equal(c.getUint32(24,true),fragment.length);assert.equal(c.getUint32(28,true),normal.length);assert.equal(c.getUint32(32,true),vertex.length);
 const material=createStandardMaterial3D();material.shader=value;
 const rows=reg.draws(3,false,[{index:1,material,instance:true}]),d=view(rows);assert.equal(d.getUint32(0,true),HKD1);assert.equal(d.getUint32(8,true),1);assert.equal(d.getUint32(16,true),1);assert.equal(d.getUint32(20,true),1);assert.equal(d.getFloat32(24,true),Math.fround(.3));
 assert.throws(()=>reg.draws(3,true,[{index:1,material,instance:true}]),/variant/i);
 for(const patch of [{glslVertex:vertex.replace('return p','discard;return p')},{glsl:fragment.replace('return n','discard;return n')},{glsl:'#version 300 es\n'+fragment},{glslNormal:'uniform vec4 foreign;'+normal},{glsl:'vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){return texture(foreign,uv);}'}]){
  assert.throws(()=>createComposableGlslRegistry([{shader:createCustomShader3D({key:'invalid',glsl:fragment,glslNormal:normal,glslVertex:vertex,...patch})}]),/shader|hook|source|symbol|discard/i);
 }
 assert.throws(()=>createComposableGlslRegistry([{shader:createCustomShader3D({key:'object',glsl:fragment,objectSpace:true})}]),/objectSpace hooks run in the browser/);
 material.shader=createCustomShader3D({key:'trusted-hook',glsl:fragment+' ',glslNormal:normal,glslVertex:vertex});assert.throws(()=>reg.draws(1,false,[{index:0,material,instance:false}]),/source/i);
});
test('customSurface transports tint and eye inputs as one bounded fragment stage',()=>{
 const surface='/* customFragment */ vec4 customSurface(vec4 color,vec3 p,vec3 n,vec2 uv,vec4 raw,vec3 camera){if(uv.x<.1)discard;return color*raw+vec4(camera-p,0.)*uCustom[3].x;}';
 const make=(glsl,options={})=>createCustomShader3D({key:'surface',glsl,...options});
 const register=(glsl,options)=>createComposableGlslRegistry([{shader:make(glsl,options)}]);
 const source=surface.padEnd(16384),declaration=register(source),bytes=declaration.catalog();
 assert.equal(view(bytes).getUint32(24,true),16384);
 assert.equal(new TextDecoder().decode(bytes.subarray(36)),source);
 const material=createStandardMaterial3D();material.shader=make(source);
 const draws=declaration.draws(1,true,[{index:0,material,instance:true}]);
 assert.equal(view(draws).getUint32(20,true),1);
 assert.doesNotThrow(()=>register(('// customSurface\n'+fragment).padEnd(8192)));
 const local=fragment.replace('{','{float customSurface=1.;');
 assert.doesNotThrow(()=>register(local));
 assert.throws(()=>register(local.padEnd(8193)),RangeError);
 for(const invalid of [source+' ',('/* customSurface */'+fragment).padEnd(8193),surface+fragment,
   surface.replace('vec4 raw','vec3 raw'),surface.replace('[3]','[4]'),surface.replace('raw+','texture(other,uv)+')]){
   assert.throws(()=>register(invalid),RangeError);
 }
 assert.throws(()=>register(surface,{glslNormal:surface}),RangeError);
 assert.throws(()=>register(surface,{glslVertex:vertex.padEnd(8193)}),RangeError);
 const declarations=Array.from({length:4},(_,i)=>({shader:make(surface.replace('/*','/*'+i).padEnd(16384),{key:'surface'+i})}));
 assert.throws(()=>createComposableGlslRegistry(declarations),/budget/);
});
test('large surface catalogs round-trip every original byte with the ordinary draw and variant limits',()=>{
 const surface='vec4 customSurface(vec4 c,vec3 p,vec3 n,vec2 uv,vec4 tint,vec3 camera){return vec4(tint.rgb+camera,c.a);}';
 const rows=Array.from({length:28},(_,i)=>({shader:{key:'k'+i,glsl:('/*'+i+'*/'+surface).padEnd(3000)},variants:[1]}));
 const catalog=createComposableGlslRegistry(rows).catalog(),header=view(catalog);
 assert.equal(header.getUint32(4,true),28);
 assert.equal(header.getUint32(8,true),catalog.length);
 assert.equal(header.getUint32(16,true),0x31485a4c);
 assert.ok(catalog.length<=49120);
 const end=28+header.getUint32(24,true),out=[];
 for(let at=28;at<end;){
   const tag=catalog[at++];
   if(tag<128)for(let i=0;i<=tag;i++)out.push(catalog[at++]);
   else{
     const distance=header.getUint16(at,true);at+=2;
     assert.ok(distance>0&&distance<=out.length);
     for(let i=0;i<(tag&127)+4;i++)out.push(out[out.length-distance]);
   }
 }
 assert.equal(out.length,header.getUint32(20,true));
 assert.ok(catalog.subarray(end).every(x=>x===0));
 let at=0;
 for(const [i,row] of rows.entries()){
   const single=createComposableGlslRegistry([row]).catalog().slice(16);
   view(single).setUint32(0,i+1,true);
   assert.deepEqual(new Uint8Array(out.slice(at,at+single.length)),single);
   at+=single.length;
 }
 assert.equal(at,out.length);
 assert.throws(()=>createComposableGlslRegistry([...rows,rows[0]]),RangeError);
 assert.throws(()=>createComposableGlslRegistry(rows.map(row=>({...row,variants:[0,1]}))),/budget/);
 assert.throws(()=>createComposableGlslRegistry(rows.map(({shader,variants})=>({shader:{...shader,glsl:shader.glsl.padEnd(4000)},variants}))),/budget/);
 assert.throws(()=>createComposableGlslRegistry(rows.map(({shader,variants})=>({shader:{...shader,glsl:'/* customSurface '+shader.key+' */'+fragment},variants}))),RangeError);
});
test('the final packed surface ID survives a camera-only update and context recovery',async()=>{
 const {createSurfaceHookWorld}=await import('./world3d-glsl-hooks-fixtures.mjs');
 const {world,camera}=createSurfaceHookWorld();
 const first=lanes(world.encode(hud(1),new Map(),1,0));
 const bindings=first.get(HKD1);
 assert.equal(view(first.get(HKS1)).getUint32(4,true),28);
 assert.equal(view(bindings).getUint32(8,true),2);
 for(const at of [20,92])assert.equal(view(bindings).getUint32(at,true),28);
 camera.setPosition(0,0,12);
 const next=lanes(world.encode(hud(2),new Map(),1,1));
 assert.equal(next.has(HKS1),false);assert.deepEqual(next.get(HKD1),bindings);
 const restored=lanes(world.recover(1,2));
 assert.deepEqual(restored.get(HKS1),first.get(HKS1));assert.deepEqual(restored.get(HKD1),bindings);
});
test('E3DB includes catalog once, immutable same-tick uniforms, separate per-draw variant and HDR hook albedo',()=>{
 const scene=new Scene3D(),camera=createPerspectiveCamera3D().setPosition(0,0,6),value=shader(),geom=createBoxGeometry3D(1,1,1);
 const material=createStandardMaterial3D();material.shader=value;const group=new InstancedMesh3D(geom,material,1);group.setTransformAt(0,[0,0,0]);scene.addChild(group);
 const effect=createUnlitMaterial3D({alphaMode:'blend',depthWrite:false});effect.color.set([1.3,1.6,2.1]);effect.shader=value;const mesh=new Mesh3D(geom,effect);mesh.castShadow=false;scene.addChild(mesh);
 const base={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
 assert.throws(()=>createPortableWorld3D(()=>({scene,camera}),base).encode(hud(1),new Map(),1,0),/material|instanced/i);
 const world=createPortableWorld3D(()=>({scene,camera}),{...base,composableGlslHooks:[{shader:value,variants:[0,2]}]});assert.equal(world.composableGlslHooks,true);
 const first=lanes(world.encode(hud(1),new Map(),1,0));assert.deepEqual([...first.keys()],[HKS1,HKD1]);assert.equal(view(first.get(HKD1)).getUint32(8,true),2);
 value.uniforms[0]=.8;const second=lanes(world.encode(hud(2),new Map(),1,1));assert.deepEqual([...second.keys()],[HKD1]);
 value.uniforms[0]=1.2;const recovered=lanes(world.recover(1,2));assert.deepEqual(recovered.get(HKS1),first.get(HKS1));assert.deepEqual(recovered.get(HKD1),second.get(HKD1));
 effect.shader=undefined;assert.throws(()=>world.encode(hud(3),new Map(),1,2),/parameters/i);
});


test('trusted GLSL capability is independent from composable revisions and refuses forged Metal/native packets', async()=>{
 const scene=new Scene3D(),camera=createPerspectiveCamera3D().setPosition(0,0,6),value=shader(),material=createStandardMaterial3D();material.shader=value;scene.addChild(new Mesh3D(createBoxGeometry3D(1,1,1),material));
 const base={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,composableLighting:true,composableShadows:true,composablePbrMaps:true,composableReflection:true};
 const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableGlslHooks:[{shader:value}]});let selected=world,capabilities;
 const open=async host=>{capabilities=host.sharedGameCapabilities;const engine=await createEngine({host});return {width:144,height:96,pages:[],world3D:selected,capture:()=>engine.captureSharedFrame({width:144,height:96,clearAlpha:0}),close:()=>engine.dispose()};};
 const metal=createPortableScene({},open,'Metal',base);await assert.rejects(metal.start(),/GLSL hooks profile/i);await metal.close().catch(()=>{});
 const gles=createPortableScene({},open,'GLES',{...base,composableGlslHooks:true});await gles.start();assert.ok(capabilities.includes('world3d.composableGlslHooks'));await gles.close();
 const bytes=world.encode(hud(1),new Map(),1,0);selected={...world,composableGlslHooks:undefined,encode:()=>bytes,recover:()=>bytes};const forged=createPortableScene({},open,'GLES',{...base,composableGlslHooks:true});await forged.start();try{assert.throws(()=>forged.frame(0,1,-1),/GLSL hooks packet/i);}finally{await forged.close();}
 for(const target of ['android','harmonyos','openharmony-api20','ios']){const report=analyzeGameCapabilities({target,required:['world3d.composableGlslHooks'],metafile:{inputs:{}}});assert.equal(report.admitted,target!=='ios');assert.equal(report.profile.composableGlslHooksVersion,target==='ios'?0:1);}
});

test('draws require the declared primitive source bytes even for objects with identical JSON',()=>{
  const value=shader(),reg=createComposableGlslRegistry([{shader:value}]);
  const material=createStandardMaterial3D();
  material.shader={...value,glsl:Object(value.glsl)};
  assert.throws(()=>reg.draws(1,false,[{index:0,material,instance:false}]),/source/i);
});
