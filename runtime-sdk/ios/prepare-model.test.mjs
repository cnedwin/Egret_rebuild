// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {loadGltf3D,sampleAnimationTrack3D} from '@egret/engine/world3d';
import {stageIosAssets} from './prepare-media.mjs';
import {readProject} from './packaged-assets.mjs';
import {optimizeModel} from './prepare-model.mjs';

const parse=data=>JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));
function fixture({tile=false,badWeight=false,mode='LINEAR',triples=16,edit=()=>{}}={}) {
  const chunks=[],bufferViews=[],accessors=[];
  let size=0;
  function add(array,type,components,bounds={}) {
    const id=chunks.length;
    chunks.push(Buffer.from(array.buffer));
    bufferViews.push({buffer:0,byteOffset:size,byteLength:array.byteLength});
    accessors.push({bufferView:id,componentType:array instanceof Float32Array?5126:
      array instanceof Uint32Array?5125:5121,type,count:array.length/components,...bounds});
    size+=array.byteLength;
    return id;
  }
  const repeat=values=>Float32Array.from({length:triples*values.length},(_,i)=>values[i%values.length]);
  const position=add(repeat([0,0,0,1,0,0,0,1,0]),'VEC3',3,{min:[0,0,0],max:[1,1,0]});
  const normal=add(repeat([0,0,1,0,0,1,0,0,1]),'VEC3',3);
  const uv=add(repeat([0,0,.123,.46,1,tile?2:1]),'VEC2',2,{min:[0,0],max:[1,tile?2:1]});
  const weight=add(repeat([.1,.2,.7,0,.25,.25,.25,.25,0,badWeight?0:1,0,0]),'VEC4',4);
  const joints=add(Uint8Array.from({length:triples*3*4},(_,i)=>i%4),'VEC4',4);
  const indices=add(Uint32Array.from({length:48},(_,i)=>i),'SCALAR',1);
  const duplicate=add(repeat([0,0,1,0,0,1,0,0,1]),'VEC3',3);
  const input=add(new Float32Array([0,1,2,3,4,5]),'SCALAR',1,{min:[0],max:[5]});
  const output=add(new Float32Array([0,0,0,1,1,1,1,1,1,1,1,1,2,2,2,2,2,2]),'VEC3',3);
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0,1,2,3,4]}],
    nodes:[{mesh:0,skin:0},{},{},{},{}],skins:[{joints:[1,2,3,4]}],
    meshes:[{primitives:[normal,duplicate].map(n=>({indices,
      attributes:{POSITION:position,NORMAL:n,TEXCOORD_0:uv,WEIGHTS_0:weight,JOINTS_0:joints}}))}],
    animations:[{samplers:[{input,output,interpolation:mode}],channels:[{sampler:0,target:{node:0,path:'translation'}}]}],
    buffers:[{byteLength:size}],bufferViews,accessors};
  edit(doc,chunks);
  const text=Buffer.from(JSON.stringify(doc)),end=20+Math.ceil(text.length/4)*4;
  const glb=Buffer.alloc(end+8+size);
  [0x46546c67,2,glb.length,end-20,0x4e4f534a].forEach((v,i)=>glb.writeUInt32LE(v,4*i));
  glb.fill(32,20,end);text.copy(glb,20);
  glb.writeUInt32LE(size,end);glb.writeUInt32LE(0x004e4942,end+4);
  Buffer.concat(chunks).copy(glb,end+8);
  return glb;
}

for(const mode of ['LINEAR','STEP'])test('iOS '+mode+' packing keeps decoded geometry, joints, endpoints and motion',async t=>{
  const source=fixture({mode}),copy=Buffer.from(source),packed=optimizeModel(source);
  assert.deepEqual(source,copy);
  assert.ok(packed.length<source.length);
  assert.deepEqual(optimizeModel(packed),packed);
  const {accessors,bufferViews}=parse(packed);
  assert.equal(bufferViews[1].byteOffset,bufferViews[6].byteOffset);
  assert.equal(accessors[5].componentType,5123);
  assert.deepEqual(accessors[2].max,[65535,65535]);
  for(const i of [2,3]){
    assert.equal(accessors[i].componentType,5123);
    assert.equal(accessors[i].normalized,true);
  }
  const a=await loadGltf3D(source,{strictFourInfluences:true});t.after(()=>a.dispose());
  const b=await loadGltf3D(packed,{strictFourInfluences:true});t.after(()=>b.dispose());
  assert.equal(b.geometries.length,2);
  for(const [i,actual] of b.geometries.entries()){
    const reference=a.geometries[i];
    assert.deepEqual(actual.boundingBox,reference.boundingBox);
    assert.deepEqual([...actual.index.data],[...reference.index.data]);
    for(const name of ['position','normal','joints'])assert.deepEqual(actual.getAttribute(name).data,reference.getAttribute(name).data);
    for(const name of ['uv','weights']){
      const old=reference.getAttribute(name).data,now=actual.getAttribute(name).data;
      for(let j=0;j<now.length;j++){
        assert.ok(Math.abs(old[j]-now[j])<=(name==='uv'?0.5:1)/65535+4e-8);
        if(name==='weights'&&j%4===0){
          const sum=now.subarray(j,j+4).reduce((n,v)=>n+Math.round(v*65535),0);
          assert.equal(sum,65535);
        }
      }
    }
  }
  const sample=(asset,time)=>{
    const out=new Float32Array(3);
    sampleAnimationTrack3D(asset.animations[0].tracks[0],time,out,{index:0});
    return out;
  };
  assert.deepEqual([...b.animations[0].tracks[0].times],mode==='LINEAR'?[0,1,3,4,5]:[0,1,4,5]);
  for(let i=0;i<=80;i++)assert.deepEqual(sample(b,i/16),sample(a,i/16));
});

test('wrapped UVs, non-unit weights, restart range and shared animation inputs retain their encoding',()=>{
  const source=fixture({tile:true,badWeight:true,triples:21846,edit(doc,chunks){
    chunks[5].writeUInt32LE(65535);
    doc.animations[0].channels.push({sampler:0,target:{node:1,path:'translation'}});
  }});
  const packed=optimizeModel(source);
  assert.ok(packed.length<source.length);
  const {accessors}=parse(packed);
  for(const i of [2,3,5,7,8])assert.deepEqual(accessors[i],parse(source).accessors[i]);
});

test('unsupported or ambiguous GLB layouts retain the exact original buffer',()=>{
  for(const edit of [
    d=>d.extensionsUsed=['EXT_meshopt_compression'],
    d=>d.bufferViews[1].extensions={EXT_meshopt_compression:{}},
    d=>d.buffers[0].uri='other.bin',
    d=>d.meshes[0].primitives[0].attributes._CUSTOM=2,
    d=>d.meshes[0].primitives[1].attributes.NORMAL=2,
    d=>d.accessors[3].sparse={count:1},
    d=>d.accessors[3].type={toString:null},
    d=>d.animations[0].samplers[0].unknown=true,
    (d,parts)=>parts[5].writeUInt32LE(48),
    d=>d.accessors[3].count=Number.MAX_SAFE_INTEGER,
    d=>d.bufferViews[1].byteOffset=0,
    d=>d.bufferViews[0].byteStride=12,
    d=>d.bufferViews[0].byteLength=-1,
    d=>d.accessors[2].bufferView=1
  ]){
    const bytes=fixture({edit});
    assert.equal(optimizeModel(bytes),bytes);
  }
  const truncated=fixture().subarray(0,-4);
  assert.equal(optimizeModel(truncated),truncated);
});

test('iOS stages only declared models and hashes exactly the representation delivered',async t=>{
  const root=await mkdtemp(join(tmpdir(),'egret-model-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const target=join(root,'stage'),assets=['mesh.glb','bytes.glb'];
  await mkdir(target);
  await writeFile(join(root,'main.mjs'),'export {};\n');
  const raw=fixture(),packed=optimizeModel(raw);
  for(const name of assets)await writeFile(join(root,name),raw);
  await writeFile(join(root,'project.json'),JSON.stringify({assets,nativeModels:['mesh.glb']}));
  await stageIosAssets(target,(await readProject(root,true)).assets);
  const table=JSON.parse(await readFile(join(target,'assets.json'),'utf8'));
  assert.ok(packed.length<raw.length);
  for(const name of assets){
    const expected=name==='bytes.glb'?raw:packed;
    const sha256=createHash('sha256').update(expected).digest('hex');
    assert.deepEqual(table[name],{bytes:expected.length,resource:'asset-'+sha256+'.data',sha256});
    assert.deepEqual(await readFile(join(target,table[name].resource)),expected);
    assert.deepEqual(await readFile(join(root,name)),raw);
  }
});
