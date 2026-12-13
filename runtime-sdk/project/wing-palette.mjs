// SPDX-License-Identifier: Apache-2.0
import { Attribute3D, Geometry3D, Skeleton3D } from '@egret/engine/world3d';

// Native meshes have four weights per vertex and 56 matrices per draw.
// A rig may include many more joints for attachments, facial animation or
// other meshes. Carry precisely the matrices this draw actually samples.
const limit = 56;

function compact(source,joints,weights) {
  const indices = new Map();
  const data = new Uint8Array(joints.data.length);
  for (let i=0; i<data.length; i++) {
    if (!weights.data[i]) continue;
    const joint = joints.data[i];
    if (!Number.isInteger(joint) || joint < 0) throw RangeError('Invalid Wing joint index');
    if (!indices.has(joint)) {
      if (indices.size >= limit) throw RangeError('Wing mesh uses more than 56 active joints');
      indices.set(joint,indices.size);
    }
    data[i]=indices.get(joint);
  }
  if (!indices.size) throw RangeError('Wing mesh has no active joints');
  const geometry = new Geometry3D();
  geometry.topology=source.topology;
  for (const [key,attr] of source.attributes)
    geometry.setAttribute(key,key === 'joints' ? new Attribute3D(data,4) : attr);
  geometry.setIndex(source.index?.data);
  for (const group of source.groups) geometry.addGroup(group.start,group.count,group.materialIndex);
  return {
    geometry, order:[...indices.keys()], rigs:new WeakMap(),
    layout:source.layoutVersion, index:source.index?.version,
    joints:joints.version, weights:weights.version
  };
}

export function createWingPalette() {
  const cache = new WeakMap();
  return (node,set) => {
    const {geometry:source,skeleton}=node;
    if (!skeleton || skeleton.bones.length <= limit || source.isDisposed || source.morphTargets.length) return;
    const joints=source.getAttribute('joints'), weights=source.getAttribute('weights');
    if (joints?.itemSize !== 4 || weights?.itemSize !== 4 || joints.count !== weights.count)
      throw RangeError('Wing mesh requires four joint and weight channels');
    let plan=cache.get(source);
    if (!plan || plan.layout !== source.layoutVersion || plan.index !== source.index?.version ||
        plan.joints !== joints.version || plan.weights !== weights.version) {
      plan=compact(source,joints,weights);
      cache.set(source,plan);
    }
    let rig=plan.rigs.get(skeleton);
    if (!rig) {
      const bones=plan.order.map(id=>{
        if (!skeleton.bones[id]) throw RangeError('Wing mesh references a missing bone');
        return skeleton.bones[id];
      });
      rig=new Skeleton3D(bones,new Float32Array(bones.length*16));
      plan.rigs.set(skeleton,rig);
    }
    // Inverse bind matrices are editable. Ordinary bone animation still reads
    // the original objects, including parents omitted from the compact palette.
    for (let i=0; i<plan.order.length; i++) {
      const offset=plan.order[i]*16;
      for (let j=0; j<16; j++) rig.inverseBindMatrices[i*16+j]=skeleton.inverseBindMatrices[offset+j];
    }
    const position=source.getAttribute('position');
    if (position && plan.position !== position.version) {
      plan.geometry.invalidateBounds();
      plan.position=position.version;
    }
    set(node,'geometry',plan.geometry);
    set(node,'skeleton',rig);
  };
}
