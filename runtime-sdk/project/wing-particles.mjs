// SPDX-License-Identifier: Apache-2.0
import {GpuParticles3D,InstancedMesh3D} from '@egret/engine/world3d';

// The particles a browser draws: count read as a whole number from 0 to the capacity and no more than the instance
// matrices and colors hold, as world3d-instances.mjs reads an instanced mesh. Exported games copy the Wing modules
// without that encoder, so the rule is kept here.
function drawnParticles(source) {
  const {count,capacity,instanceMatrices:matrices,instanceColors:colors,instanceColorSize:size}=source;
  const held=Math.min(Math.floor(matrices.length/16),colors ? Math.floor(colors.length/size) : Infinity);
  return count>0 ? Math.min(Math.trunc(count),capacity,held) : 0;
}

function smooth(x) {
  const t=Math.max(0,Math.min(1,x));
  return t*t*(3-2*t);
}

// GpuParticles3D stores births, velocities and appearance in its matrix
// attributes. Keep that state intact and ask the engine for each live
// position, including world-space respawns, drag and floor bounces. Only
// ordinary transforms and linear RGBA enter the native instancing lane.
export function createWingParticles(report) {
  const batches=new WeakMap();
  function project(source,camera,set,cleanup) {
    const {material,instanceMatrices:data,instanceColors:start}=source;
    const u=material.shader?.uniforms;
    if (material.shader?.key!=='world3d-gpu-particles' || !start || !u || u.length!==16)
      throw TypeError('Wing requires the original particle simulator');
    const count=drawnParticles(source);
    if (count>16384)
      throw RangeError('Wing particles exceed the native instance group');
    let batch=batches.get(source);
    if (!batch || batch.mesh.capacity<count) {
      const mesh=new InstancedMesh3D(source.geometry,material,count,4);
      mesh.instanceColors=new Float32Array(count*4);
      mesh.castShadow=mesh.receiveShadow=false;
      batch={mesh,centers:new Float32Array(3*count),depths:new Float32Array(count),order:[]};
      batches.set(source,batch);
    }
    const {mesh,centers,depths,order}=batch;
    mesh.geometry=source.geometry;
    mesh.material=material;
    mesh.layers=source.layers;
    mesh.renderOrder=source.renderOrder;
    mesh.frustumCulled=source.frustumCulled;
    const world=source.space==='world', point=[0,0,0],view=camera.viewMatrix;
    source.updateWorldMatrix();
    order.length=0;
    for (let i=0; i<count; i++) {
      if (!source.positionAt(i,point)) continue;
      order.push(i);
      if (world) source.worldToLocal(point,point);
      centers.set(point,3*i);
      if (source.sorted || !material.sizeAttenuation) {
        source.localToWorld(point,point);
        depths[i]=-(view[2]*point[0]+view[6]*point[1]+view[10]*point[2]+view[14]);
      }
    }
    if (source.sorted) order.sort((a,b)=>depths[b]-depths[a]);
    // One material-wide billboard rotation cannot express a spinning petal.
    // Expand its two axes in the active camera's basis before submission.
    const eye=camera.matrixWorld,m=source.matrixWorld;
    function axis(n) {
      const v=source.worldToLocal([], [m[12]+eye[n],m[13]+eye[n+1],m[14]+eye[n+2]]);
      return v;
    }
    const right=axis(0),up=axis(4),back=axis(8);
    const width=world?1:Math.hypot(m[0],m[1],m[2]);
    const height=world?1:Math.hypot(m[4],m[5],m[6]);
    const matrices=mesh.instanceMatrices,colors=mesh.instanceColors;
    for (let row=0; row<order.length; row++) {
      const i=order[row],o=16*i,to=16*row;
      const life=Math.max(.0001,data[o+7]);
      let time=source.time-data[o+3];
      if (source.loop) time-=Math.floor(time/life)*life;
      const age=time/life;
      const size=Math.abs(data[o+8]*(1-age)+data[o+9]*age)*(material.sizeAttenuation?1:depths[i]);
      const angle=material.rotation+data[o+10]+time*data[o+11],c=Math.cos(angle),s=Math.sin(angle);
      for (let k=0; k<3; k++) {
        matrices[to+k]=width*size*(c*right[k]+s*up[k]);
        matrices[to+4+k]=height*size*(c*up[k]-s*right[k]);
        matrices[to+8+k]=back[k];
        matrices[to+12+k]=centers[3*i+k];
      }
      for (let k=0; k<4; k++) colors[row*4+k]=start[i*4+k]*(1-age)+u[8+k]*age;
      colors[row*4+3]*=smooth(age/Math.max(.0001,u[2]))*smooth((1-age)/Math.max(.0001,u[3]));
    }
    mesh.count=order.length;
    mesh.instanceVersion++;
    // The child inherits the emitter's transform and visibility. Restore the
    // exact authored graph even if a later draw fails validation.
    // A hook of the game's own can write the count again, so no pass may take the emitter itself.
    set(source,'count',0);
    set(source,'layers',0);
    set(source,'castShadow',false);
    if (source.sorted) set(source,'beforeRender',undefined);
    set(material,'billboard',false);
    set(material,'shader',undefined);
    if (mesh.count) {
      source.addChild(mesh);
      cleanup.push(()=>mesh.removeFromParent());
    }
    report('particles-as-cpu-instances');
  }
  return (scene,camera,set,cleanup)=>{
    const emitters=[];
    scene.traverse(node=>{
      if (!node.visible) return false;
      if (node instanceof GpuParticles3D && drawnParticles(node)) emitters.push(node);
    });
    if (emitters.length) camera.updateViewMatrices();
    for (const emitter of emitters) project(emitter,camera,set,cleanup);
  };
}
