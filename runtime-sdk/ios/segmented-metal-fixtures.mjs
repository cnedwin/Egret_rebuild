// SPDX-License-Identifier: Apache-2.0
// Original high-density plane mesh geometry; draw topology, skin and instance
// paths are identical to the low-resolution E3G1 control.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Attribute3D,Bone3D,InstancedMesh3D,Mesh3D,Scene3D,Skeleton3D,createPlaneGeometry3D,
  createPerspectiveCamera3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
export function writeSegmentedFixtures(dir) {
  const width=144,height=96,series=[];
  for(const [prefix,large] of [['legacy',false],['segmented',true]]) {
    const scene=new Scene3D();scene.background=[0,0,0];
    const camera=createPerspectiveCamera3D({aspect:1.5,fov:50,near:.1,far:60}).setPosition(0,0,12);
    const meshes=[];
    for(const [i,[x,y]] of [[-3,2],[0,2],[3,2],[-3,-1],[0,-1]].entries()){
      const n=large?(i===4?389:330):2;
      const geometry=createPlaneGeometry3D({width:2.25,height:2.25,widthSegments:n,heightSegments:n});
      const material=createUnlitMaterial3D({color:[[1,0,0],[0,1,0],[0,0,1],[1,1,0],[0,1,1]][i]});
      const mesh=i===4?new InstancedMesh3D(geometry,material,2):new Mesh3D(geometry,material).setPosition(x,y,0);
      mesh.frustumCulled=false;mesh.castShadow=false;
      if(i===4){mesh.setTransformAt(0,[x,y,0]);mesh.setTransformAt(1,[3,-1,0]);}
      scene.addChild(mesh);meshes.push(mesh);
    }
    const skin=meshes[0],count=skin.geometry.getAttribute('position').count;
    const joints=new Uint16Array(count*4),weights=new Float32Array(count*4);
    for(let i=0;i<count;i++)weights[i*4]=1;
    skin.geometry.setAttribute('joints',new Attribute3D(joints,4)).setAttribute('weights',new Attribute3D(weights,4));
    const bone=new Bone3D();scene.addChild(bone);skin.updateWorldMatrix();skin.bind(new Skeleton3D([bone]));
    const use=createPortableWorld3D(()=>({scene,camera}),{
      composableWorld3D:true,skinning:true,residentGeometry:true,streamGeometry:true,segmentedGeometry:large
    });
    const cases=[],initial=[];
    let payload=0,largestWire=0,largestMesh=0;
    function save(name,id,base){
      const overlay=new Uint8Array(24),v=new DataView(overlay.buffer);
      [0x32524745,id,width,height,0,0].forEach((n,i)=>v.setUint32(i*4,n,true));
      const bytes=Buffer.from(use.encode(overlay,new Map(),1,base)),count=bytes.readUInt32LE(168);
      const stem=prefix+'-'+name;
      writeFileSync(join(dir,stem+'.bin'),bytes);
      if(id===1){
        for(let ordinal=0;ordinal<count;ordinal++){
          const batch=Buffer.from(use.geometryBatch(1,id,ordinal));
          const file=stem+'.batch'+ordinal;writeFileSync(join(dir,file),batch);
          initial.push({file,sha256:sha(batch),length:batch.length});largestWire=Math.max(largestWire,batch.length);
          if(large&&batch.readUInt32LE(28)===0){const len=12+batch.readUInt32LE(20)*68+batch.readUInt32LE(24)*4;payload+=len;largestMesh=Math.max(largestMesh,len);}
          if(!large)payload+=batch.length-24;
        }
      } else assert.equal(count,0);
      cases.push({name:stem,id,batches:count});
      if(id===2){
        const full=Buffer.from(use.recover(1,id)),count=full.readUInt32LE(168);
        assert.equal(count,initial.length);writeFileSync(join(dir,stem+'.recover.bin'),full);
        const recoveryHashes=[];
        for(let i=0;i<count;i++){
          const original=Buffer.from(use.geometryBatch(1,id,i)),batch=Buffer.from(original);
          // Recovery changes only target tick; store one immutable geometry
          // copy and the exact hash of the actual recovered wire packet.
          batch.writeUInt32LE(1,4);
          assert.equal(sha(batch),initial[i].sha256);
          recoveryHashes.push(sha(original));
        }
        cases.at(-1).recovery={count,hashes:recoveryHashes};
      }
    }
    save('initial',1,-1);
    camera.setPosition(.25,0,12);bone.setPosition(.45,0,0);meshes[4].setTransformAt(1,[3.5,-1,0]);
    save('motion',2,1);
    series.push({prefix,large,cases,initial,geometryPayloadBytes:payload,largestMeshBytes:largestMesh,largestWire});
  }
  assert.ok(series[1].geometryPayloadBytes>54_000_000 && series[1].geometryPayloadBytes<64*1024*1024);
  writeFileSync(join(dir,'world-segmented.json'),JSON.stringify({width,height,series}));
}
