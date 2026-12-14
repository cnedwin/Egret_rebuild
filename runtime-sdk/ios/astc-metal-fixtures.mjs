// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {deflateRawSync} from 'node:zlib';
import {PNG} from 'pngjs';
import {Mesh3D,Scene3D,Texture3D,createPlaneGeometry3D,createPerspectiveCamera3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';
import {stageAssets} from './packaged-assets.mjs';
import {prepareAstc} from './prepare-astc.mjs';

const digest=data=>createHash('sha256').update(data).digest('hex');

export function model(color,alpha=255) {
  const data=Buffer.alloc(256*256*4);
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){
    // The first source is a black/white checkerboard. A linear-light mip
    // should be close to sRGB code 188. A byte-averaged smaller base is 128.
    const value=color??(((y^x)&1)*255);
    data.set([value,value,value,alpha],4*(y*256+x));
  }
  const png=PNG.sync.write({width:256,height:256,data});
  const geometry=Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0,0,0,1,0,0,1]).buffer);
  const size=geometry.length+png.length;
  const json=JSON.stringify({
    asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{material:0,attributes:{POSITION:0,TEXCOORD_0:1}}]}],
    accessors:[{bufferView:0,count:3,componentType:5126,type:'VEC3',min:[0,0,0],max:[1,1,0]},
      {bufferView:1,count:3,componentType:5126,type:'VEC2'}],
    buffers:[{byteLength:size}],bufferViews:[{buffer:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:24},
      {buffer:0,byteOffset:geometry.length,byteLength:png.length}],
    materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0}}}],textures:[{source:0}],
    images:[{mimeType:'image/png',bufferView:2}]
  });
  const head=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4)),bytes=Math.ceil(size/4)*4;
  const file=Buffer.alloc(28+head.length+bytes);
  [0x46546c67,2,file.length,head.length,0x4e4f534a].forEach((n,i)=>file.writeUInt32LE(n,i*4));
  head.copy(file,20);
  file.writeUInt32LE(bytes,20+head.length);file.writeUInt32LE(0x004e4942,24+head.length);
  geometry.copy(file,28+head.length);png.copy(file,28+head.length+geometry.length);
  return {file,data};
}

export async function writeAstcFixtures(dir,resources) {
  const samples=[model(),model(72),model(92),model(123,254),model(170)];
  const assets=[];
  for(const [i,{file,data}] of samples.entries()){
    const name='sample'+i+'.glb',source=join(dir,name);
    await writeFile(source,file);
    await writeFile(join(dir,'astc-'+i+'.rgba'),data);
    assets.push({name,source});
  }
  await stageAssets(resources,assets);
  const report=await prepareAstc(resources);
  assert.equal(report.archiveLimit,1024*1024);
  assert.ok(report.archiveBytes>0&&report.archiveBytes<=report.archiveLimit);
  assert.equal(report.chains,8);
  assert.equal(report.files,5);
  let archiveBytes=0;
  for(let i=0;i<report.files;i++)archiveBytes+=deflateRawSync(await readFile(join(resources,'astc-'+i+'.data'))).length;
  assert.equal(report.archiveBytes,archiveBytes,'shared mip tails incur no extra charge');
  assert.equal(report.saved,3*21872);
  assert.ok(report.bytes<=report.limit && report.peakRms<=5);
  const {pages}=JSON.parse(await readFile(join(resources,'astc-pages.json')));
  assert.equal(pages['256x256'][digest(samples[3].data)],undefined);
  const reduced=Buffer.from(samples[0].data.subarray(0,128*128*4));
  for(let i=0;i<reduced.length;i+=4)reduced.set([128,128,128,255],i);
  assert.equal(pages['128x128'][digest(reduced)][1],0,'the high-contrast Wing base needs its own chain');
  assert.equal(pages['128x128'][digest(Buffer.from(samples[1].data.subarray(0,reduced.length)))][1],65536,
    'the constant page reuses a matching mip tail');
  await writeFile(join(dir,'astc-reduced.rgba'),reduced);
  await writeFile(join(dir,'astc-shared.rgba'),samples[4].data.subarray(0,reduced.length));
  await writeFile(join(dir,'astc-corrupt-tail.rgba'),samples[1].data.subarray(0,reduced.length));
  for(let i=0;i<3;i++){
    const key=digest(samples[i].data);
    const [id,start,hash]=pages['256x256'][key];
    assert.equal(start,0);
    const path=join(resources,'astc-'+id+'.data');
    const data=await readFile(path);
    assert.equal(data.length,87408);
    assert.equal(digest(data),hash);
    if(i===1)await writeFile(path,data.subarray(0,-1));
    if(i===2){data[0]^=1;await writeFile(path,data);}
  }

  const scene=new Scene3D(),camera=createPerspectiveCamera3D({near:.1,far:30,aspect:1.5,fov:60}).setPosition(0,0,6);
  const source={width:256,height:256,data:new Uint8Array(samples[0].data)};
  const map=new Texture3D(source,{colorSpace:'srgb',flipY:false,mipmaps:true,minFilter:'linear'});
  scene.addChild(new Mesh3D(createPlaneGeometry3D({width:3,height:3}),createUnlitMaterial3D({map})));
  const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true});
  const hud=new Uint8Array(24),header=new DataView(hud.buffer);
  [0x32524745,1,144,96,0,0].forEach((n,i)=>header.setUint32(4*i,n,true));
  const packet=Buffer.from(world.encode(hud,new Map([[source,1]]),1,0,new Map()));
  assert.equal(packet.readUInt32LE(168),1);
  await writeFile(join(dir,'astc.bin'),packet);
  await writeFile(join(dir,'astc.batch0'),world.geometryBatch(1,1,0));
}
