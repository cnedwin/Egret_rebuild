// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Texture3D,Mesh3D,Scene3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {UVT1,worldUvTransform,encodeWorldUvTransforms} from './world3d-uv-transform.mjs';

import {createPortableWorld3D} from './portable-world3d.mjs';
import {createNativeWorldPageRegistry} from './native-world-pages.mjs';

const image={width:2,height:2,data:new Uint8Array(16)};
const color=()=>new Texture3D(image);
const linear=()=>new Texture3D(image,{colorSpace:'linear'});
const approx=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-5,actual+' != '+expected);
function rows(bytes){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  assert.equal(v.getUint32(0,true),UVT1);
  assert.equal(v.getUint32(4,true),bytes.length);
  const count=v.getUint32(8,true);
  assert.equal(12+28*count,bytes.length);
  return Array.from({length:count},(_,i)=>{
    const at=12+i*28;
    return [v.getUint32(at,true),...Array.from({length:6},(_,k)=>v.getFloat32(at+4+4*k,true))];
  });
}
function sample(row,u,v){return [row[0]*u+row[1]*v+row[2],row[3]*u+row[4]*v+row[5]];}

test('UVT1 records only nonidentity transforms in final draw order and preserves the Web UV0 affine',()=>{
  const map=color(),m=createStandardMaterial3D({map,normalMap:linear(),metallicRoughnessMap:linear(),
    occlusionMap:linear(),emissiveMap:color()});
  const plain=createStandardMaterial3D(),unlit=createUnlitMaterial3D({map:color()});
  assert.equal(worldUvTransform(m),undefined);
  assert.equal(encodeWorldUvTransforms([{material:plain},{material:m}]),undefined);
  // Web rotates (uv * repeat) around the origin, then adds offset; negative
  // repeat is not a special row flip or independent per-map transform.
  map.repeat.set([2,-3]);map.rotation=Math.PI/2;map.offset.set([.25,.75]);
  unlit.map.offset.set([.1,-.2]);
  const packet=encodeWorldUvTransforms([{material:plain},{material:m},{material:unlit},{material:m}]);
  const records=rows(packet);
  assert.deepEqual(records.map(row=>row[0]),[1,2,3]);
  for(const i of [0,2]){
    const [u,v]=sample(records[i].slice(1),.125,.5);
    approx(u,1.75);approx(v,1.0);
    assert.deepEqual(records[i].slice(1),Array.from(worldUvTransform(m)));
  }
  const [u,v]=sample(records[1].slice(1),.4,.8);
  approx(u,.5);approx(v,.6);
  // Material/texture state changes need no geometry or texture pixel touch.
  const prior=packet.slice(),version=map.version;
  map.offset[0]=.5;map.rotation=0;
  assert.equal(map.version,version);
  const next=encodeWorldUvTransforms([{material:m}]);
  assert.notDeepEqual(next,prior);
  approx(sample(rows(next)[0].slice(1),.125,.5)[0],.75);
  assert.deepEqual(packet,prior);
});

test('UV1 and independent secondary-map transforms remain explicit refusals, never a silent visual downgrade',()=>{
  for(const slot of ['metallicRoughnessMap','normalMap','emissiveMap','occlusionMap']){
    const map=color(),secondary=slot==='emissiveMap'?color():linear(),material=createStandardMaterial3D({map});
    material[slot]=secondary;map.repeat.set([2,3]);
    assert.ok(worldUvTransform(material));
    secondary.offset[0]=.125;
    assert.throws(()=>worldUvTransform(material),/secondary.*transform/i,slot);
    secondary.offset[0]=0;secondary.channel=1;
    assert.throws(()=>worldUvTransform(material),/UV0/i,slot);
  }
  const material=createUnlitMaterial3D({map:color()});
  material.map.channel=1;
  assert.throws(()=>worldUvTransform(material),/UV0/i);
});

test('UVT1 rejects nonfinite input and bounded row overflow without mutating the source',()=>{
  const map=color(),material=createStandardMaterial3D({map});
  for(const invalid of [Infinity,NaN]){
    map.rotation=invalid;assert.throws(()=>worldUvTransform(material),/finite/i);
    map.rotation=0;map.repeat[0]=invalid;assert.throws(()=>worldUvTransform(material),/finite/i);
    map.repeat[0]=1;map.offset[1]=invalid;assert.throws(()=>worldUvTransform(material),/finite/i);
    map.offset[1]=0;
  }
  map.repeat.set([2,1]);
  assert.throws(()=>encodeWorldUvTransforms(Array(1025).fill({material})),/row budget/i);
  assert.equal(rows(encodeWorldUvTransforms(Array(1024).fill({material}))).length,1024);
  assert.equal(map.repeat[0],2);
});

const opts={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
function hud(id){const b=new Uint8Array(24),v=new DataView(b.buffer);[0x32524745,id,320,192,0,0].forEach((n,i)=>v.setUint32(i*4,n,true));return b;}
function uvLane(packet){
  const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),n=v.getUint32(16,true)>>>16,base=packet.length-v.getUint32(8,true)-n;
  if(!n||v.getUint32(base,true)!==0x31584657)return undefined;
  for(let at=base+16;at<base+n;){const kind=v.getUint32(at,true),size=v.getUint32(at+4,true);if(kind===UVT1)return packet.slice(at+8,at+8+size);at+=8+size;}
}
test('actual E3DB UVT1 keeps the original page/geometry, captures updates, and preserves prior profiles',()=>{
  const map=color(),normal=linear(),material=createStandardMaterial3D({map,normalMap:normal});
  const scene=new Scene3D(),camera=createPerspectiveCamera3D().setPosition(0,0,6);
  scene.addChild(new Mesh3D(createBoxGeometry3D(),material));
  const registry=createNativeWorldPageRegistry(),pages=registry.capture(scene);
  const colorPages=new Map(pages.filter(p=>p.worldColor).map(p=>[p.source,p.slot]));
  const dataPages=new Map(pages.filter(p=>p.worldData).map(p=>[p.source,p.slot]));
  const current=()=>({scene,camera});
  const legacy=createPortableWorld3D(current,opts),world=createPortableWorld3D(current,{...opts,composableUvTransform:true});
  assert.equal(world.composableUvTransform,true);
  assert.deepEqual(world.encode(hud(0),colorPages,1,-1,dataPages),legacy.encode(hud(0),colorPages,1,-1,dataPages));
  assert.throws(()=>createPortableWorld3D(current,{...opts,composableWorld3D:false,composableUvTransform:true}),/UV transform/i);
  assert.throws(()=>createPortableWorld3D(current,{...opts,composableUvTransform:1}),/UV transform/i);
  map.offset.set([.25,-.1]);map.repeat.set([1.5,2]);map.rotation=.5;
  assert.throws(()=>legacy.encode(hud(1),colorPages,1,0,dataPages),/texture sampler/);
  const packet=world.encode(hud(1),colorPages,1,0,dataPages),lane=uvLane(packet);
  assert.ok(lane);
  assert.equal(new DataView(packet.buffer).getUint32(168,true),0);
  assert.deepEqual(rows(lane)[0].slice(1),Array.from(worldUvTransform(material)));
  map.offset[0]=.5;
  assert.deepEqual(uvLane(world.recover(1,1)),lane);
  assert.equal(registry.capture(scene),pages,'a UV-only change does not replace the image slot');
  const next=world.encode(hud(2),colorPages,1,1,dataPages);
  assert.equal(new DataView(next.buffer).getUint32(168,true),0);
  assert.notDeepEqual(uvLane(next),lane);
  normal.offset[0]=.2;
  assert.throws(()=>world.encode(hud(3),colorPages,1,2,dataPages),/secondary.*transform/i);
  registry.dispose();
});
