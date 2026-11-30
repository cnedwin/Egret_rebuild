// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Mesh3D,Scene3D,createPerspectiveCamera3D,createPlaneGeometry3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D,nativeWorldSceneScale} from './portable-world3d.mjs';
import {encodeProjectFrame} from '../scene/project-frame.mjs';

/** A physical-resolution HUD edge and a fragment-grid probe distinguish scene scaling from whole-stage scaling. */
export function writeSceneScaleFixtures(dir){
  const width=144,height=96,scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:40}).setPosition(0,0,6);
  scene.background=[0,0,0];
  const mat=createUnlitMaterial3D({color:[.2,.2,.2]});
  scene.addChild(new Mesh3D(createPlaneGeometry3D({width:20,height:20}),mat));
  scene.addChild(new Mesh3D(createPlaneGeometry3D({width:1.8,height:1.8}),mat)).setPosition(0,0,2);
  const custom={key:'scene-grid',glsl:'vec3 customPost(vec3 color,vec2 uv){float stripe=mod(floor(gl_FragCoord.x),2.0);return vec3(.05+stripe*.55,sceneColor(uv).g,0.05);}',uniforms:new Float32Array(16)};
  const viewport={width:72,height:48,pixelWidth:144,pixelHeight:96,pixelRatio:2};
  let post={custom},sceneScale=nativeWorldSceneScale(viewport,2);
  const world=createPortableWorld3D(()=>({scene,camera,post,sceneScale}),{
    composableWorld3D:true,composablePost:true,composableCustomPost:true,composableSsao:true,composableSceneScale:true,
    residentGeometry:true,streamGeometry:true
  });
  const material={light:[1,1,1,1],dark:[0,0,0],blend:'normal',filter:'nearest',magFilter:'nearest',minFilter:'nearest',addressU:'clamp-to-edge',addressV:'clamp-to-edge',mipLevel:0,maxAnisotropy:1};
  function hud(id){return encodeProjectFrame({profile:'egret.shared-frame2d/1',colorRecipe:'egret.linear-srgb-pma/1',
    targetRepresentation:'egret.srgb-pma8-target/1',outputAlpha:'premultiplied',width,height,clearColor:0,clearAlpha:0,pages:[],regions:[],materials:[material],
    commands:[{kind:'rect',rect:{x:5,y:4,width:1,height:7},fillColor:0x0000ff,fillAlpha:1,materialIndex:0,opacity:1,matrix:{a:1,b:0,c:0,d:1,tx:0,ty:0},clips:[]}]},id,new Map());}
  const cases=[];
  function save(name,id,recover=false){
    function write(stem,packet){const p=Buffer.from(packet),n=p.readUInt32LE(168);assert.equal(p.toString('ascii',0,4),'E3DB');
      for(let i=0;i<n;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),p);return n;}
    const batches=write(name,world.encode(hud(id),new Map(),1,id-1));
    const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)):undefined;
    cases.push({name,batches,recover,recoveryBatches,scale:sceneScale});
  }
  save('scale-full',1);
  sceneScale=nativeWorldSceneScale(viewport,1);save('scale-half',2);
  save('scale-half-repeat',3,true);
  post={custom,ssao:{},bloom:{levels:3},fxaa:true,brightness:.5};save('scale-half-effects',4,true);
  sceneScale=undefined;post={custom};save('scale-disabled',5,true);
  assert.ok(cases[0].batches>0&&cases.slice(1).every(v=>v.batches===0));
  writeFileSync(join(dir,'world-scene-scale.json'),JSON.stringify(cases));
}
