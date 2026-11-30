// SPDX-License-Identifier: Apache-2.0
// Actual Engine capture, authored normal-blend colors and independent code
// arithmetic. Nothing in the oracle copies the output of the tested GPU.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Sprite,Mesh2D,createEngine,createImageData2D,createTexture,createAssetType,createAssetRef,isTexture,createTexturedGeometry2D} from '@egret/engine';
import {Scene3D,Mesh3D,createPerspectiveCamera3D,createPlaneGeometry3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {captureHost} from './scene.mjs';
import {encodeProjectFrame} from './project-frame.mjs';
import {encodeCodedColorFrame} from './coded-color-frame.mjs';
import {createPortableWorld3D,nativeWorldSceneScale} from '../project/portable-world3d.mjs';

const physical=[64,48],logical=[32,24],blue=[0,0,255],purpleLinear=[188,0,188],purpleCoded=[128,0,127];
const probe=(x,y,rgb,tolerance=1)=>[x,y,...rgb,tolerance];
export async function writeCodedColorFixtures(dir){
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  const operations=[],pages=new Map();
  const save=(name,op,packet,extra={})=>{
    const file=packet?name+(op==='upload'?'.rgba':'.bin'):undefined;if(file)writeFileSync(join(dir,file),packet);
    operations.push({name,op,...(file&&{file}),accept:true,...extra});
  };
  try{
    const marker=engine.stage.addChild(scope.use(new Sprite()));
    marker.graphics.beginFill(0xff0000,.5).drawRect(2,2,4,4).endFill();
    const capture=opaque=>engine.captureSharedFrame({width:logical[0],height:logical[1],clearColor:opaque?0x0000ff:0,
      clearAlpha:opaque?1:0,outputAlpha:opaque?'opaque':'premultiplied'});
    const solid=encodeProjectFrame(capture(true),1,pages);assert.equal(Buffer.from(solid.subarray(0,4)).toString(),'EGR2');
    save('standalone-linear','draw',solid,{probes:[probe(0,0,blue),probe(6,6,purpleLinear)]});
    const coded=encodeCodedColorFrame(solid,255);
    save('standalone-coded','draw',coded,{probes:[probe(0,0,blue),probe(6,6,purpleCoded)]});
    save('standalone-coded-repeat','draw',coded,{sameAs:'standalone-coded'});
    const pixels=Uint8Array.of(255,255,255,255),image=createImageData2D({width:1,height:1,pixels});
    const type=createAssetType('coded-color-test',isTexture);
    engine.assets.register(type,{async load(){return createTexture(image);},dispose(value){value.dispose();}});
    const lease=scope.use(await engine.assets.acquire(createAssetRef(type,'white')));
    pages.set(image,1);save('white-page','upload',pixels,{slot:1,width:1,height:1});
    const geometry=createTexturedGeometry2D({
      positions:Float32Array.of(0,0,4,0,0,4,4,4),uvs:Float32Array.of(0,0,1,0,0,1,1,1),
      indices:Uint16Array.of(0,1,2,2,1,3),
      lightColors:Float32Array.from({length:16},(_,i)=>[.25,1,0,.5][i%4])
    });
    marker.visible=false;
    const mesh=engine.stage.addChild(scope.use(new Mesh2D(lease,geometry)));mesh.x=2;mesh.y=2;
    const typed=encodeProjectFrame(capture(true),2,pages);assert.equal(Buffer.from(typed.subarray(0,4)).toString(),'EGR5');
    const meshCoded=encodeCodedColorFrame(typed,255);
    save('mesh-coded','draw',meshCoded,{probes:[probe(0,0,blue),probe(6,6,[68,128,127],2)]});
    const wrong=typed.slice(),tag=new DataView(wrong.buffer,wrong.byteOffset,wrong.byteLength);
    tag.setUint32(24,tag.getUint32(24,true)|8,true);
    save('refuse-non-normal','draw',encodeCodedColorFrame(wrong,255),{accept:false,unchanged:'mesh-coded'});
    const bad=coded.slice();new DataView(bad.buffer,bad.byteOffset,bad.byteLength).setUint32(4,99,true);
    save('refuse-identity','draw',bad,{accept:false,unchanged:'mesh-coded'});
    mesh.visible=false;marker.visible=true;save('release-white','releasePage',null,{slot:1});
    const scene=new Scene3D();scene.background=[0,0,1];
    const camera=createPerspectiveCamera3D({fov:60,aspect:4/3,near:.1,far:40}).setPosition(0,0,6);
    scene.addChild(new Mesh3D(createPlaneGeometry3D({width:1,height:1}),createUnlitMaterial3D({color:[.3,.2,.1]})));
    let post,sceneScale;
    const adapter=createPortableWorld3D(()=>({scene,camera,post,sceneScale}),{residentGeometry:true,streamGeometry:true,
      composableWorld3D:true,composablePost:true,composableSceneScale:true,composableSrgbHud:true});
    let next=0,confirmed=-1;
    const worldDraw=(name,mode,extra={})=>{
      const id=++next,inner=encodeProjectFrame(capture(false),id,pages);
      const hud=mode==='coded'?encodeCodedColorFrame(inner,0):inner;
      const packet=adapter.encode(hud,pages,1,confirmed),v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),batches=v.getUint32(168,true);
      for(let i=0;i<batches;i++)writeFileSync(join(dir,name+'.batch'+i),adapter.geometryBatch(1,id,i));
      save(name,'draw',packet,{batches,...extra});confirmed=id;return id;
    };
    const oldProbes=[probe(0,0,blue),probe(6,6,purpleLinear)];
    const newProbes=[probe(0,0,blue),probe(6,6,purpleCoded)];
    worldDraw('world-linear','linear',{probes:oldProbes});
    worldDraw('world-coded','coded',{probes:newProbes});
    const last=worldDraw('world-coded-repeat','coded',{sameAs:'world-coded'});
    const recovery=adapter.recover(1,last);
    const recoverData=new DataView(recovery.buffer,recovery.byteOffset,recovery.byteLength),count=recoverData.getUint32(168,true);
    save('reset-world','reset');
    for(let i=0;i<count;i++)writeFileSync(join(dir,'world-coded-recovery.batch'+i),adapter.geometryBatch(1,last,i));
    save('world-coded-recovery','draw',recovery,{batches:count,sameAs:'world-coded',probes:newProbes});
    post={brightness:.5,bloom:{levels:2,intensity:.3},fxaa:true};
    marker.visible=false;worldDraw('post-world-control','linear');
    marker.visible=true;worldDraw('post-coded-hud','coded',{
      equalPixels:[{state:'post-world-control',x:0,y:0,tolerance:1},{state:'post-world-control',x:32,y:24,tolerance:1}],
      codedOver:[{state:'post-world-control',x:6,y:6,rgb:[255,0,0],alpha:.5,tolerance:2}]
    });
    sceneScale=nativeWorldSceneScale({width:32,height:24,pixelWidth:64,pixelHeight:48,pixelRatio:2},1);
    marker.visible=false;worldDraw('scale-world-control','linear',{glesOnly:true});
    marker.visible=true;worldDraw('scale-coded-hud','coded',{glesOnly:true,
      equalPixels:[{state:'scale-world-control',x:0,y:0,tolerance:1},{state:'scale-world-control',x:32,y:24,tolerance:1}],
      codedOver:[{state:'scale-world-control',x:6,y:6,rgb:[255,0,0],alpha:.5,tolerance:2}]
    });
    post=sceneScale=undefined;confirmed=-1;
    worldDraw('world-linear-again','linear',{probes:oldProbes,sameAs:'world-linear'});
    // Scene and camera are CPU objects owned only by this finite fixture.
  }finally{scope.dispose();await engine.dispose();}
  writeFileSync(join(dir,'native-coded-ui.json'),JSON.stringify({physical,logical,operations}));
}
