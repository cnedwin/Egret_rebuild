// SPDX-License-Identifier: Apache-2.0
import {InstancedMesh3D, SkinnedInstancedMesh3D} from '@egret/engine/world3d';

export const INSTANCE_MAGIC=0x39443345; // E3D9
export const MIXED_MAGIC=0x41443345; // E3DA, independently admitted opaque groups + ordinary alpha draws
export const COMPOSABLE_MAGIC=0x42443345; // E3DB, composable resident frame with the same independent lanes
export const INSTANCE_DRAW=132;
const MAX_GROUPS=64, MAX_ACTIVE_GROUP=4096, MAX_ACTIVE_TOTAL=8192;
const LARGE_ACTIVE_GROUP=16384, LARGE_ACTIVE_TOTAL=24576;
const MATRIX=16, COLOR=4, RECORD=32;

function reject(detail) {
  throw new RangeError('Native World3D instancing: '+detail);
}

function identity(id) {
  return Number.isSafeInteger(id) && id>0 && id<=0xffffffff;
}

export function isAdditiveParticleMaterial(material) {
  return material?.alphaMode==='blend' && material.blending==='additive';
}

/**
 * How many instances of a mesh a draw shows, read from InstancedMesh3D.count as the browser renderers read it: a whole
 * number from 0 to the capacity, and no more than the instance matrices and colors hold. A larger value, Infinity
 * included, counts as the capacity, a fraction as its whole part, and a negative value or NaN as 0. Rows past the end
 * of a shorter instanceColors array are not drawn, as in the browsers. count is a plain field and keeps what was
 * written.
 */
export function activeInstanceCount(mesh) {
  const {count,capacity,instanceMatrices:matrices,instanceColors:colors,instanceColorSize:colorSize}=mesh;
  const held=Math.min(Math.floor(matrices?.length/MATRIX),colors ? Math.floor(colors.length/colorSize) : Infinity);
  return count>0 ? Math.min(Math.trunc(count),capacity,held) : 0;
}

function countOf(mesh,maximum=MAX_ACTIVE_GROUP) {
  const count=activeInstanceCount(mesh);
  if (count>maximum) reject('instance count exceeds the bounded active range');
  return count;
}

/**
 * Keep validation stamps weakly owned by the authored mesh. Only currently
 * drawn active prefixes survive as immutable wire snapshots, not the full
 * allocated capacity or an offscreen scene owner.
 */
export function createInstancePlanner(allowParticles=false,allowAdvancedTransparency=false,large=false,hdrOpaque=false) {
  const groupLimit=large?LARGE_ACTIVE_GROUP:MAX_ACTIVE_GROUP,totalLimit=large?LARGE_ACTIVE_TOTAL:MAX_ACTIVE_TOTAL;
  // Wire mode 0: opaque/cutout, 2: normalized additive v5, 4: HDR transparent v9.
  const modeOf=material=>allowAdvancedTransparency && material?.alphaMode==='blend' ? 4 : allowParticles && isAdditiveParticleMaterial(material) ? 2 : 0;
  const validated=new WeakMap();
  function check(mesh,mode=0) {
    const count=countOf(mesh,groupLimit);
    const matrices=mesh.instanceMatrices, colors=mesh.instanceColors, colorSize=mesh.instanceColorSize;
    // The active count already stops at the rows both streams hold.
    if (!(matrices instanceof Float32Array)) reject('invalid instance matrix storage');
    if (colors!==undefined && (!(colors instanceof Float32Array) || (colorSize!==3 && colorSize!==4)))
      reject('invalid instance color storage');
    const old=validated.get(mesh);
    if (old && old.count===count && old.version===mesh.instanceVersion &&
        old.matrices===matrices && old.colors===colors && old.colorSize===colorSize && old.mode===mode) return old;
    for (let i=0;i<count*MATRIX;i++) if (!Number.isFinite(matrices[i])) reject('nonfinite instance matrix');
    if (colors) {
      for (let i=0;i<count*colorSize;i++) {
        const alpha=colorSize===4 && i%4===3, maximum=(mode===4 || (hdrOpaque && mode===0)) && !alpha ? 16 : 1;
        if (!Number.isFinite(colors[i]) || colors[i]<0 || colors[i]>maximum || (alpha && !mode && colors[i]!==1))
          reject('instance color requires bounded RGB and opaque alpha outside admitted transparent groups');
      }
    }
    const state={count,version:mesh.instanceVersion,matrices,colors,colorSize,mode,stamp:{}};
    validated.set(mesh,state);
    return state;
  }

  function capture(mesh,geometry,base,mode) {
    if (mesh instanceof SkinnedInstancedMesh3D || mesh.skeleton)
      reject('animated or skinned instanced meshes are not admitted');
    if (!identity(mesh.id) || !identity(geometry.id)) reject('invalid instance or geometry identity');
    const {count,matrices,colors,colorSize,stamp}=check(mesh,mode);
    if (!count) reject('empty instance groups must be omitted');
    if (base?.geometry===geometry.id && base.stamp===stamp) return base;
    const activeMatrices=matrices.slice(0,count*MATRIX);
    let activeColors;
    if (colors) {
      if (colorSize===COLOR) activeColors=colors.slice(0,count*COLOR);
      else {
        activeColors=new Float32Array(count*COLOR);
        for (let row=0;row<count;row++) {
          activeColors.set(colors.subarray(row*colorSize,(row+1)*colorSize),row*COLOR);
          activeColors[row*COLOR+3]=1;
        }
      }
    }
    return {id:mesh.id,geometry:geometry.id,count,matrices:activeMatrices,colors:activeColors,mode,stamp};
  }

  return Object.freeze({
    validateScene(scene) {
      scene.traverse(object=>{
        if (!(object instanceof InstancedMesh3D)) return;
        // An LOD may select a previously invisible child during list.build.
        // Bound every authored active count before any bounding-sphere loop;
        // visible rows are checked again if the render list admits them.
        countOf(object,groupLimit);
        if (object.visible) check(object,modeOf(object.material));
      });
    },
    groups(items,base) {
      let active=0;
      const groups=new Map();
      for (const {mesh,geometry,material} of items) {
        if (!(mesh instanceof InstancedMesh3D)) continue;
        const mode=modeOf(material);
        const existing=groups.get(mesh.id);
        if (existing) {
          if (existing.geometry!==geometry.id || existing.mode!==mode) reject('conflicting instance geometry or mode identity');
          continue;
        }
        active+=countOf(mesh,groupLimit);
        if (groups.size>=MAX_GROUPS || active>totalLimit)
          reject('visible instance group or row budget exceeded');
        const row=capture(mesh,geometry,base?.get(mesh.id),mode);
        groups.set(row.id,row);
      }
      return groups;
    }
  });
}

function changedRange(current,previous,width) {
  if (!current) return {start:0,count:0};
  if (current===previous) return {start:0,count:0};
  const rows=current.length/width;
  if (!previous) return {start:0,count:rows};
  let start=rows,end=0;
  for (let row=0;row<rows;row++) {
    let changed=(row+1)*width>previous.length;
    for (let lane=0;!changed && lane<width;lane++) {
      const index=row*width+lane;
      changed=!Object.is(current[index],previous[index]);
    }
    if (changed) {start=Math.min(start,row);end=row+1;}
  }
  return end===0 ? {start:0,count:0} : {start,count:end-start};
}

function sectionPlan(groups,base) {
  let bytes=4;
  const entries=[];
  for (const row of groups.values()) {
    const candidate=base?.get(row.id);
    const previous=candidate?.geometry===row.geometry ? candidate : undefined;
    const matrix=changedRange(row.matrices,previous?.matrices,MATRIX);
    const color=changedRange(row.colors,previous?.colors,COLOR);
    entries.push({row,matrix,color});
    bytes+=RECORD+matrix.count*MATRIX*4+color.count*COLOR*4;
  }
  return {entries,bytes};
}

/** Full recovery remains bounded even when the current incremental packet is small. */
export function fullInstanceSectionBytes(groups) {
  let bytes=4;
  for (const group of groups.values())
    bytes+=RECORD+group.matrices.byteLength+(group.colors?.byteLength??0);
  return bytes;
}

/** Serialize only changed active ranges, in deterministic draw order. */
export function encodeInstanceSection(groups,base,large=false,hdrOpaque=false) {
  const {entries,bytes}=sectionPlan(groups,base);
  const data=new Uint8Array(bytes),view=new DataView(data.buffer);
  // The opt-in tag is deliberately invalid on earlier decoders and on E3D9/E3DA.
  view.setUint32(0,entries.length+(large?0x80000000:0)+(hdrOpaque?0x40000000:0),true);
  let offset=4;
  for (const {row,matrix,color} of entries) {
    const header=[row.id,row.geometry,row.count,(Number(Boolean(row.colors))|row.mode),matrix.start,matrix.count,color.start,color.count];
    header.forEach((word,index)=>view.setUint32(offset+4*index,word,true));
    offset+=RECORD;
    for (const [values,range,width] of [[row.matrices,matrix,MATRIX],[row.colors,color,COLOR]]) {
      for (let lane=range.start*width;lane<(range.start+range.count)*width;lane++,offset+=4)
        view.setFloat32(offset,values[lane],true);
    }
  }
  return data;
}
