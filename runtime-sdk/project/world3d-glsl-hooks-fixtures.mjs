// SPDX-License-Identifier: Apache-2.0
// Real portable packets for independent native shader pixel/recovery checks.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Attribute3D,createOrthographicCamera3D,createCustomShader3D,createStandardMaterial3D,createUnlitMaterial3D,createBoxGeometry3D,createPlaneGeometry3D,createPerspectiveCamera3D,createDirectionalLight3D,createAmbientLight3D,InstancedMesh3D,Mesh3D,Scene3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';

export function writeGlslHookFixtures(dir){
 const W=144,H=96,scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,aspect:1.5,near:.1,far:30}).setPosition(0,0,6);scene.background=[0,0,0];
 const ambient=createAmbientLight3D({intensity:0});scene.addChild(ambient);
 const sun=createDirectionalLight3D({intensity:1});sun.setPosition(0,0,5).lookAt(0,0,0);scene.addChild(sun);
 // Fragment output controls RGB and discard; separate normal uses a helper
 // declared in the fragment source, as supported by the browser hook unit.
 const paint=createCustomShader3D({key:'paint',glsl:'vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){if(uv.x<0.5)discard;return vec4(0.,uCustom[0].x,0.,c.a);}',uniforms:[1]});
 const relight=createCustomShader3D({key:'relight',glsl:'vec3 flipNormal(vec3 n,float f){return n*f;} vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){return c;}',glslNormal:'vec3 customNormal(vec3 n,vec3 p,vec2 uv){return flipNormal(n,uCustom[0].x);}',uniforms:[1]});
 const move=createCustomShader3D({key:'move',glslVertex:'vec3 customVertex(vec3 p,vec3 local,vec3 n,vec2 uv,vec4 c){return p+vec3(uCustom[0].x,0.,0.);}',uniforms:[0]});
 const geom=createPlaneGeometry3D({width:2,height:2});
 const leftMat=createUnlitMaterial3D({color:[1,0,0]}),left=new Mesh3D(geom,leftMat).setPosition(-1.8,0,0);left.castShadow=false;scene.addChild(left);
 const rightMat=createStandardMaterial3D({color:[.5,.5,.5],roughness:1}),right=new Mesh3D(geom,rightMat).setPosition(1.8,0,0);right.castShadow=false;scene.addChild(right);
 const small=createPlaneGeometry3D({width:.6,height:.6}),groupMat=createUnlitMaterial3D({color:[0,0,1]});groupMat.shader=move;
 const group=new InstancedMesh3D(small,groupMat,1);group.setTransformAt(0,[0,1.5,0]);group.castShadow=false;scene.addChild(group);
 const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableGlslHooks:[{shader:paint},{shader:relight},{shader:move}]});
 const cases=[];
 function save(name,id,recover=false){
   const hud=new Uint8Array(24),h=new DataView(hud.buffer);[0x32524745,id,W,H,0,0].forEach((v,i)=>h.setUint32(i*4,v,true));
   function write(stem,bytes){const p=Buffer.from(bytes),batches=p.readUInt32LE(168);assert.equal(p.toString('ascii',0,4),'E3DB');for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));writeFileSync(join(dir,stem+'.bin'),p);return batches;}
   const batches=write(name,world.encode(hud,new Map(),1,id-1));const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)):0;cases.push({name,batches,recover,recoveryBatches});
 }
 save('hook-base',1);
 leftMat.shader=paint;rightMat.shader=relight;relight.uniforms[0]=-1;move.uniforms[0]=.6;save('hook-active',2,true);
 leftMat.shader=undefined;rightMat.shader=undefined;move.uniforms[0]=0;save('hook-clear',3);
 writeFileSync(join(dir,'world-hooks.json'),JSON.stringify(cases));
}

/** One directional shadow uses exactly the same vertex displacement in both color and depth. */
export function writeShadowHookFixtures(dir){
 const W=144,H=96,scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:58,aspect:1.5,near:.1,far:30}).setPosition(0,4,6).lookAt(0,0,0);scene.background=[.06,.07,.08];
 const sun=createDirectionalLight3D({color:[1,1,1],intensity:2,castShadow:true});sun.setPosition(3,7,4).lookAt(0,0,0);Object.assign(sun.shadow,{extent:5,near:1,far:20,cascades:1,bias:.001,normalBias:.01,radius:1});scene.addChild(sun);
 scene.addChild(createAmbientLight3D({intensity:.1}));
 const groundMat=createStandardMaterial3D({color:[.8,.8,.8],roughness:1}),ground=new Mesh3D(createPlaneGeometry3D({width:8,height:8}),groundMat).setRotation(-Math.PI/2,0,0);ground.castShadow=false;ground.receiveShadow=true;scene.addChild(ground);
 const shader=createCustomShader3D({key:'shadow-move',glslVertex:'vec3 customVertex(vec3 p,vec3 local,vec3 n,vec2 uv,vec4 c){return p+vec3(uCustom[0].x,0.,0.);}'});
 const material=createStandardMaterial3D({color:[.7,.2,.1]}),group=new InstancedMesh3D(createBoxGeometry3D(.6,1.2,.6),material,1);group.setTransformAt(0,[-1,.7,0]);group.castShadow=true;group.receiveShadow=false;scene.addChild(group);
 const world=createPortableWorld3D(()=>({scene,camera,shadows:{mapSize:256}}),{composableWorld3D:true,composableLighting:true,composableShadows:true,residentGeometry:true,streamGeometry:true,composableGlslHooks:[{shader,variants:[3]}]});
 const cases=[];function save(name,id){const hud=new Uint8Array(24),h=new DataView(hud.buffer);[0x32524745,id,W,H,0,0].forEach((v,i)=>h.setUint32(i*4,v,true));const p=Buffer.from(world.encode(hud,new Map(),2,id-1)),batches=p.readUInt32LE(168);for(let i=0;i<batches;i++)writeFileSync(join(dir,name+'.batch'+i),world.geometryBatch(2,id,i));writeFileSync(join(dir,name+'.bin'),p);cases.push({name,batches});}
 save('hook-shadow-base',1);group.setTransformAt(0,[.5,.7,0]);save('hook-shadow-reference-moved',2);
 group.setTransformAt(0,[-1,.7,0]);material.shader=shader;shader.uniforms[0]=1.5;save('hook-shadow-hook-moved',3);
 shader.uniforms[0]=0;save('hook-shadow-restored',4);
 writeFileSync(join(dir,'world-shadow-hooks.json'),JSON.stringify(cases));
}

/** Probe x=48,72,96 at y=48 on a 144x96 target. With black albedo the
 * red/green channels must come from raw vertex and instance colors. Moving
 * the camera from z=6 to 12 changes only blue from .5 to 1 before mapping. */
export function createSurfaceHookWorld(){
 const scene=new Scene3D(),camera=createOrthographicCamera3D({height:4,aspect:1.5,near:.1,far:40}).setPosition(0,0,6);
 scene.background=[0,0,0];scene.addChild(camera);
 const glsl='vec4 customSurface(vec4 c,vec3 p,vec3 n,vec2 uv,vec4 raw,vec3 camera){return vec4(raw.rg,camera.z*uCustom[3].x,c.a);}';
 const shader=createCustomShader3D({key:'surface',glsl:glsl.padEnd(16384)});
 shader.uniforms[12]=1/12;
 const material=createUnlitMaterial3D({color:[0,0,0],vertexColors:true});material.shader=shader;
 const geometry=createPlaneGeometry3D({width:1,height:1});
 const colors=new Float32Array(geometry.getAttribute('position').count*4);
 for(let i=0;i<colors.length;i+=4)colors.set([.25,.5,0,1],i);
 geometry.setAttribute('color',new Attribute3D(colors,4));
 scene.addChild(new Mesh3D(geometry,material));
 const pair=new InstancedMesh3D(geometry,material,2);
 pair.setTransformAt(0,[-1,0,0]);pair.setTransformAt(1,[1,0,0]);
 pair.setColorAt(0,1,0,1);pair.setColorAt(1,0,1,1);scene.addChild(pair);
 const hooks=Array.from({length:27},(_,i)=>({
   shader:createCustomShader3D({key:'legacy-'+i,glsl:'vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){return c*'+i+'.;}'}),
   variants:[0]
 }));
 hooks.push({shader,variants:[0,2]});
 const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableGlslHooks:hooks});
 return {world,camera};
}
