// SPDX-License-Identifier: Apache-2.0
// Real encoded DPT1 packets. An opaque nearer plate creates a contact edge in
// the rear plate. The custom GLES hook checks physical view-space depth at two distances.
import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';import {join} from 'node:path';
import {Mesh3D,Scene3D,createPerspectiveCamera3D,createPlaneGeometry3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';
import {encodeProjectFrame} from '../scene/project-frame.mjs';

export function writeDepthPostFixtures(dir){
  const width=144,height=96,scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:40}).setPosition(0,0,6);
  scene.background=[0,0,0];
  const mat=createUnlitMaterial3D({color:[.2,.2,.2]});
  scene.addChild(new Mesh3D(createPlaneGeometry3D({width:6,height:3.5}),mat));
  scene.addChild(new Mesh3D(createPlaneGeometry3D({width:1.8,height:1.8}),mat)).setPosition(0,0,2);
  const custom={key:'depth-probes',glsl:'vec3 customPost(vec3 color,vec2 uv){float d=sceneDepth(uv);if(rawDepth(uv)>0.99999)return color;return vec3(d*.1*uPostCustom[0].x,sceneColor(uv).g,.05);}',uniforms:new Float32Array(16)};
  custom.uniforms[0]=1;let post={};
  const world=createPortableWorld3D(()=>({scene,camera,post}),{composableWorld3D:true,composablePost:true,
    composableSsao:true,composableCustomPost:true,residentGeometry:true,streamGeometry:true});
  const materials=[{light:[1,1,1,1],dark:[0,0,0],blend:'normal',filter:'nearest',magFilter:'nearest',minFilter:'nearest',addressU:'clamp-to-edge',addressV:'clamp-to-edge',mipLevel:0,maxAnisotropy:1}];
  function hud(id){const commands=[{kind:'barrier',reason:'effect-enter',boundaryId:1,effect:{clips:[],blurRadius:0,colorMatrix:[0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,1,0]}},
    {kind:'rect',rect:{x:4,y:4,width:8,height:8},fillColor:0xff0000,fillAlpha:1,materialIndex:0,opacity:1,matrix:{a:1,b:0,c:0,d:1,tx:0,ty:0},clips:[]},{kind:'barrier',reason:'effect-exit',boundaryId:1}];
    return encodeProjectFrame({profile:'egret.shared-frame2d/1',colorRecipe:'egret.linear-srgb-pma/1',targetRepresentation:'egret.srgb-pma8-target/1',outputAlpha:'premultiplied',width,height,clearColor:0,clearAlpha:0,pages:[],regions:[],materials,commands},id,new Map());}
  const cases=[],byte=x=>{const a=Math.min(1,Math.max(0,x*(2.51*x+.03)/(x*(2.43*x+.59)+.14)));return Math.round(255*(a<=.0031308?a*12.92:1.055*a**(1/2.4)-.055));};
  const probes=scale=>[[44,48,byte(.6*scale),byte(.2),byte(.05),3],[72,48,byte(.4*scale),byte(.2),byte(.05),3]];
  function save(name,id,{recover=false,custom=0,ao=false}={}){
    function write(stem,packet){const p=Buffer.from(packet),n=p.readUInt32LE(168);assert.equal(p.toString('ascii',0,4),'E3DB');for(let i=0;i<n;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));writeFileSync(join(dir,stem+'.bin'),p);return n;}
    const batches=write(name,world.encode(hud(id),new Map(),1,id-1));const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)):undefined;
    cases.push({name,batches,recover,recoveryBatches,custom:Boolean(custom),ao,probes:custom?probes(custom):[],targets:ao?2:1});
  }
  save('depth-off',1);post={ssao:{radius:2,intensity:4,bias:.025}};save('depth-ao',2,{ao:true});save('depth-ao-repeat',3,{ao:true,recover:true});
  post={custom};save('depth-custom',4,{custom:1});custom.uniforms[0]=.5;save('depth-uniform',5,{custom:.5,recover:true});
  // After a refused custom hook a full reset can still recover the ordinary depth frame.
  post={};save('depth-disabled',6,{recover:true});
  assert.ok(cases[0].batches>0&&cases.slice(1).every(v=>v.batches===0));
  writeFileSync(join(dir,'world-depth-post-composable.json'),JSON.stringify(cases));
}
