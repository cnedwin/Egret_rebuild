// SPDX-License-Identifier: Apache-2.0
// Original constant individual-mode ETC2 blocks and EAC alpha, no encoder dependency.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Mesh3D,Scene3D,Texture3D,createPlaneGeometry3D,createPerspectiveCamera3D,
  createUnlitMaterial3D,createStandardMaterial3D,createAmbientLight3D} from '@egret/engine/world3d';
import {createPortableCompressedPage,createPortableWorld3D} from '../project/portable-world3d.mjs';
import {capturedEtc2Packet} from '../project/world-etc2-packet.mjs';

export function writeEtc2Fixtures(dir) {
  const size=256, width=144,height=96;
  function source(name,nibbles,alpha=255) {
    // Table zero, selector zero: the ETC1-compatible individual color mode
    // adds 2 to each expanded four-bit component; EAC multiplier zero gives
    // the alpha base value unchanged. These planes exercise both roles.
    const block=new Uint8Array([alpha,0,0,0,0,0,0,0,...nibbles.map(n=>17*n),0,0,0,0,0]);
    const rgb=nibbles.map(n=>Math.min(255,n*17+2));
    const levels=[];
    for(let side=size;;side=Math.max(1,side>>1)){
      const level=new Uint8Array(Math.ceil(side/4)**2*16);
      for(let at=0;at<level.length;at+=16)level.set(block,at);
      levels.push(level);if(side===1)break;
    }
    const textureSource={width:size,height:size,format:'etc2-rgba8',levels};
    const raw=new Uint8Array(size*size*4);
    for(let at=0;at<raw.length;at+=4)raw.set([...rgb,alpha],at);
    writeFileSync(join(dir,name+'.rgba'),raw);
    for(const [suffix,worldColor,worldData] of [['',true,true],['-color',true,false],['-data',false,true]])
      writeFileSync(join(dir,name+suffix+'.ecp'),createPortableCompressedPage(1,textureSource,{worldColor,worldData}).pixels());
    return textureSource;
  }
  const a=source('etc2-first',[8,4,2]),b=source('etc2-replacement',[2,8,4]);
  // Extend the constant authored chain by two levels. The reduced packet should be
  // byte-identical to the independent 256 fixture, including both colour and data roles.
  const large=createPortableCompressedPage(1,{...a,width:1024,height:1024,
    levels:[...[16,4].map(n=>{const level=new Uint8Array(n*a.levels[0].length);
      for(let i=0;i<n;i++)level.set(a.levels[0],i*a.levels[0].length);return level;}),...a.levels]},
    {worldColor:true,worldData:true});
  const reduced=capturedEtc2Packet(large,2);
  assert.deepEqual(reduced,createPortableCompressedPage(1,a,{worldColor:true,worldData:true}).pixels());
  writeFileSync(join(dir,'etc2-full.ecp'),capturedEtc2Packet(large,0));
  writeFileSync(join(dir,'etc2-reduced.ecp'),reduced);
  // Alpha below the material cutoff must expose the background.
  const cut=source('etc2-cutout',[8,4,2],64);
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:30}).setPosition(0,0,6);
  scene.background=[0,0,0];scene.addChild(createAmbientLight3D({intensity:.6}));
  const geom=createPlaneGeometry3D({width:2.5,height:3});
  const texture=new Texture3D(a,{flipY:false,colorSpace:'srgb'});
  const dataTexture=new Texture3D(a,{flipY:false,colorSpace:'linear'});
  const left=createUnlitMaterial3D({map:texture,alphaMode:'mask',alphaCutoff:.5});
  const right=createStandardMaterial3D({color:[1,1,1],roughness:1,metallic:0,occlusionMap:dataTexture,occlusionStrength:1});
  scene.addChild(new Mesh3D(geom,left).setPosition(-1.5,0,0));
  scene.addChild(new Mesh3D(geom,right).setPosition(1.5,0,0));
  const world=createPortableWorld3D(()=>({scene,camera}),{
    composableWorld3D:true,composableLighting:true,composablePbrMaps:true,residentGeometry:true,streamGeometry:true
  });
  const pages=new Map([[a,1]]),dataPages=new Map([[a,1]]);
  const cases=[];
  function save(name,id,file,compressed,compareTo){
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,id,width,height,0,0].forEach((n,i)=>h.setUint32(i*4,n,true));
    function write(stem,bytes){
      const packet=Buffer.from(bytes),batches=packet.readUInt32LE(168);
      assert.equal(packet.toString('ascii',0,4),'E3DB');
      for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),packet);return batches;
    }
    const batches=write(name,world.encode(hud,pages,1,id-1,dataPages));
    const recoveryBatches=write(name+'.recover',world.recover(1,id));
    cases.push({name,id,file,compressed,compareTo,batches,recoveryBatches});
  }
  // The world packet keeps the same source slot; a page version changes storage only.
  save('etc2-raw',1,'etc2-first.rgba',false);
  save('etc2-compressed',2,'etc2-first.ecp',true,'etc2-raw');
  save('etc2-new-raw',3,'etc2-replacement.rgba',false);
  save('etc2-replaced',4,'etc2-replacement.ecp',true,'etc2-new-raw');
  save('etc2-low-alpha-raw',5,'etc2-cutout.rgba',false);
  save('etc2-low-alpha',6,'etc2-cutout.ecp',true,'etc2-low-alpha-raw');
  save('etc2-raw-restored',7,'etc2-first.rgba',false,'etc2-raw');
  assert.notEqual(a,b);assert.notEqual(a,cut);
  // A compressed slot must not be used as a standalone HUD atlas.
  const hud=new Uint8Array(88),v=new DataView(hud.buffer);
  [0x32524745,88,width,height,0x000000ff,1,0xffffff01].forEach((n,i)=>v.setUint32(i*4,n,true));
  [1,0,0,32,0,0,32,0,0,1,1,0,0,width,height].forEach((n,i)=>v.setFloat32(28+i*4,n,true));
  writeFileSync(join(dir,'etc2-forged-hud.bin'),hud);
  writeFileSync(join(dir,'world-etc2.json'),JSON.stringify({width,height,size,logicalRgbaBytes:size*size*4,compressedPayloadBytes:87408,probes:[[51,48],[93,48]],cases}));
}
