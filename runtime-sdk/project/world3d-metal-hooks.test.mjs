// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createCustomShader3D,Scene3D,createPerspectiveCamera3D,Mesh3D,createPlaneGeometry3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createCustomPost3D} from './native-world3d-helpers.mjs';
import {createComposableGlslRegistry,createComposableMetalRegistry} from './world3d-glsl-hooks.mjs';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {encodeWorldDepthPost} from './world3d-depth-post.mjs';
import {createIosScene} from '../ios/scene.mjs';

const vertex='float3 customVertex(float3 position,float3 objectPosition,float3 normal,float2 uv,float4 color,constant float4* parameters){return position+parameters[0].xyz;}';
const normal='float3 customNormal(float3 normal,float3 position,float2 uv,constant float4* parameters){return normalize(normal+parameters[1].xyz);}';
const fragment='float4 customFragment(float4 color,float3 position,float3 normal,float2 uv,constant float4* parameters){if(uv.x<0.25f)discard_fragment();return float4(parameters[2].rgb,color.a);}';
const post='float3 customPost(float3 color,float2 uv,constant float4* parameters,texture2d<float> scene,depth2d<float> depth,constant float4x4& inverseProjection){return color+sceneColor(scene,uv)*parameters[0].x+float3(sceneDepth(depth,uv,inverseProjection)*parameters[1].x);}';

test('explicit Metal source uses the same bounded material variant and immutable draw rows, never the GLES entry',()=>{
 const shader=createCustomShader3D({key:'authored-metal',msl:fragment,mslNormal:normal,mslVertex:vertex,uniforms:new Float32Array(16)});
 assert.equal(shader.msl,fragment);assert.equal(shader.mslNormal,normal);assert.equal(shader.mslVertex,vertex);
 assert.throws(()=>createComposableGlslRegistry([{shader}]),/GLSL/);
 const catalog=createComposableMetalRegistry([{shader,variants:[0,2]}]),packet=catalog.catalog(),v=new DataView(packet.buffer);
 assert.equal(v.getUint32(12,true),1);assert.equal(v.getUint32(20,true),5);
 shader.uniforms[5]=.625;
 const rows=catalog.draws(1,false,[{index:0,instance:true,material:{shader,shading:'unlit'}}]);
 assert.equal(new DataView(rows.buffer).getFloat32(16+8+4*5,true),.625);
 assert.throws(()=>catalog.draws(1,true,[{index:0,instance:true,material:{shader,shading:'unlit'}}]),/variant/);
 assert.throws(()=>createComposableMetalRegistry([{shader:{...shader,msl:'fragment '+fragment}}]),/unsupported/);
 assert.throws(()=>createComposableMetalRegistry([{shader:{...shader,mslNormal:normal.replace('return normalize','discard_fragment();return normalize')}}]),/discard/);
});

test('MSL post is explicit in DPT1, impossible to enter old GLSL source path',()=>{
 const camera=createPerspectiveCamera3D({aspect:1,near:.1,far:20});
 const shader=createCustomPost3D({key:'metal-post',msl:post,uniforms:[.1]});
 assert.equal(shader.msl,post);assert.throws(()=>encodeWorldDepthPost(camera,undefined,shader),/source/);
 const packet=encodeWorldDepthPost(camera,undefined,shader,{metal:true});
 assert.equal(new DataView(packet.buffer).getUint32(8,true),6);
 assert.throws(()=>encodeWorldDepthPost(camera,undefined,{...shader,msl:post.replace('return color','discard_fragment();return color')},{metal:true}),/discard/);
});

test('portable Metal World3D requires explicit composable source and never silently substitutes GLSL',()=>{
 const shader=createCustomShader3D({key:'both',msl:fragment});
 const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1});
 const material=createUnlitMaterial3D();material.shader=shader;scene.addChild(new Mesh3D(createPlaneGeometry3D(),material));
 const base={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
 assert.throws(()=>createPortableWorld3D(()=>({scene,camera}),{...base,composableGlslHooks:[{shader}],composableMetalHooks:[{shader}]}),/Metal|dialect/);
 const target=createPortableWorld3D(()=>({scene,camera}),{...base,composableMetalHooks:[{shader}]});
 assert.equal(target.composableMetalHooks,true);assert.equal(target.composableGlslHooks,undefined);
});

test('actual iOS host advertises material and post dialect independently; old, fractional and insufficient renderer revisions refuse',async()=>{
  for(const [composable,material,post,expected] of [[16,undefined,undefined,[false,false]],[16,1,0,[true,false]],
      [16,0,1,[false,true]],[16,1,1,[true,true]],[16,1.5,1.5,[false,false]],[0,1,1,[false,false]],[6,1,1,[true,false]]]){
    let capabilities;
    const bridge={worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1,worldComposableVersion:()=>composable,
      ...(material===undefined?{}:{worldComposableMetalHooksVersion:()=>material}),
      ...(post===undefined?{}:{worldComposableMetalPostVersion:()=>post})};
    const scene=createIosScene(bridge,async host=>{capabilities=host.sharedGameCapabilities;
      return {width:64,height:48,pages:[],capture(){},close(){}};});
    await scene.start();
    assert.deepEqual(['world3d.composableMetalHooks','world3d.composableMetalPost'].map(id=>capabilities.includes(id)),expected);
    assert.equal(capabilities.includes('world3d.composableGlslHooks'),false);
    assert.equal(capabilities.includes('world3d.composableCustomPost'),false);
    await scene.close();
  }
});
