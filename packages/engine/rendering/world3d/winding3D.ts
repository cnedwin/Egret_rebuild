// SPDX-License-Identifier: Apache-2.0
// A draw has one front face, set from the matrix of its mesh. Instances and bones have matrices of their own, and one
// that mirrors turns its triangles over. This tells the renderers whether none, all or some parts of a draw do.
import type { AnimationTexture3D } from './AnimationTexture3D.js';
import { SkinnedInstancedMesh3D } from './AnimationTexture3D.js';
import { GpuParticles3D } from './GpuParticles3D.js';
import type { Material3D } from './Material3D.js';
import type { InstancedMesh3D, Mesh3D, Skeleton3D } from './Mesh3D.js';
import { activeInstances3D, instanceEdits3D, instanceStreamRevisions3D } from './Mesh3D.js';
import type { Object3D } from './Object3D.js';

/** No part of the draw mirrors, or none that shows. */
export const KEEPS_WINDING_3D = 1;
/** Every part mirrors: the front face of the draw is the other one. */
export const TURNS_WINDING_3D = 2;
/** Some parts mirror and some do not: no front face is right for all of them. */
export const MIXED_WINDING_3D = 3;

/** Above 0 where a matrix keeps the winding, below 0 where it mirrors, 0 where it is flat. */
export function windingSign3D(m: ArrayLike<number>, o = 0): number {
  return (
    m[o]! * (m[o + 5]! * m[o + 10]! - m[o + 6]! * m[o + 9]!) -
    m[o + 4]! * (m[o + 1]! * m[o + 10]! - m[o + 2]! * m[o + 9]!) +
    m[o + 8]! * (m[o + 1]! * m[o + 6]! - m[o + 2]! * m[o + 5]!)
  );
}

/** Which kinds a run of matrices holds, one bit each. A flat matrix shows nothing and counts as neither. */
function kinds(data: ArrayLike<number>, first: number, end: number, seen = 0): number {
  for (let i = first; i < end && seen !== MIXED_WINDING_3D; i++) {
    const sign = windingSign3D(data, i * 16);
    if (sign > 0) seen |= KEEPS_WINDING_3D;
    else if (sign < 0) seen |= TURNS_WINDING_3D;
  }
  return seen;
}
/** The kinds that come of placing parts of one kind in parts of another: two mirrors make none. */
function placed(a: number, b: number): number {
  if (!a || !b) return a || b;
  if (a === MIXED_WINDING_3D || b === MIXED_WINDING_3D) return MIXED_WINDING_3D;
  return a === b ? KEEPS_WINDING_3D : TURNS_WINDING_3D;
}

interface InstanceKinds {
  matrices: number;
  colors: number;
  count: number;
  seen: number;
}
const instanceKinds = new WeakMap<InstancedMesh3D, InstanceKinds>();
function kindsOfInstances(mesh: InstancedMesh3D): number {
  const revisions = instanceStreamRevisions3D(mesh),
    { matrices, colors } = revisions,
    count = activeInstances3D(mesh),
    known = instanceKinds.get(mesh);
  if (!known) {
    const seen = kinds(mesh.instanceMatrices, 0, count);
    instanceKinds.set(mesh, { matrices, colors, count, seen });
    return seen;
  }
  if (known.count !== count || known.matrices !== matrices) {
    // One instance that moves among many is looked at alone.
    const edits =
      known.count === count && known.seen !== MIXED_WINDING_3D
        ? instanceEdits3D(revisions, known.matrices, known.colors)
        : undefined;
    if (edits) {
      for (const field of edits) {
        const row = field >> 1;
        if ((field & 1) === 0 && row < count) known.seen = kinds(mesh.instanceMatrices, row, row + 1, known.seen);
      }
    }
    // What was seen before may have been the instance that changed.
    if (!edits || known.seen === MIXED_WINDING_3D) known.seen = kinds(mesh.instanceMatrices, 0, count);
    known.count = count;
    known.matrices = matrices;
  }
  known.colors = colors;
  return known.seen;
}

const skeletonKinds = new WeakMap<Skeleton3D, { version: number; seen: number }>();
function kindsOfBones(skeleton: Skeleton3D): number {
  let known = skeletonKinds.get(skeleton);
  if (!known) skeletonKinds.set(skeleton, (known = { version: -1, seen: 0 }));
  if (known.version !== skeleton.version) {
    known.version = skeleton.version;
    known.seen = kinds(skeleton.boneMatrices, 0, skeleton.bones.length);
  }
  return known.seen;
}
/** The same before the first frame, from which bones stand in a mirrored place. */
function kindsOfRest(skeleton: Skeleton3D, mirrored: (bone: Object3D) => boolean): number {
  let seen = 0;
  skeleton.bones.forEach((bone, i) => {
    const sign = windingSign3D(skeleton.inverseBindMatrices, i * 16);
    if (sign !== 0) seen |= sign < 0 !== mirrored(bone) ? TURNS_WINDING_3D : KEEPS_WINDING_3D;
  });
  return seen;
}

const bakedKinds = new WeakMap<AnimationTexture3D, number>();
function kindsOfTable(table: AnimationTexture3D): number {
  let seen = bakedKinds.get(table);
  if (seen === undefined) {
    seen = 0;
    // Frame 0 holds turning points, and the last matrix of a frame morph weights: neither is a pose.
    for (let frame = 1; frame < table.frameCount && seen !== MIXED_WINDING_3D; frame++)
      seen = kinds(table.data, frame * table.stride, frame * table.stride + table.boneCount, seen);
    bakedKinds.set(table, seen);
  }
  return seen;
}

const UNMOVED = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
/** The matrix a draw places a mesh by: particles left behind in the world do not follow their emitter. */
export function placeOf3D(mesh: Mesh3D): Float32Array {
  return mesh instanceof GpuParticles3D && mesh.space === 'world' ? UNMOVED : mesh.matrixWorld;
}

/** Whether a draw shows one side of its triangles, so that their winding decides what is seen. */
export function showsOneSide3D(material: Material3D, topology: string): boolean {
  return (
    material.side !== 'double' &&
    topology === 'triangles' &&
    !material.wireframe &&
    !material.billboard &&
    !material.screenSpace
  );
}

/** Whether a node stands in a mirrored place, from the scales above it alone: its matrices may not be up to date. */
export function standsMirrored3D(node: Object3D): boolean {
  let mirrored = false;
  for (let at: Object3D | undefined = node; at; at = at.parent)
    if (at.scale[0]! * at.scale[1]! * at.scale[2]! < 0) mirrored = !mirrored;
  return mirrored;
}

/**
 * Whether none, all or some of the instances and bones of a mesh mirror, besides its own matrix. `skinned` says that
 * the draw follows the skeleton, whose bones place it in the world. `mirrored` stands in for bones not yet posed.
 */
export function windingOf3D(mesh: Mesh3D, skinned: boolean, mirrored?: (bone: Object3D) => boolean): number {
  // The matrix slots of these particles hold other numbers, and a particle never mirrors.
  if (mesh instanceof GpuParticles3D) return KEEPS_WINDING_3D;
  let seen = mesh.isInstanced ? kindsOfInstances(mesh as InstancedMesh3D) : KEEPS_WINDING_3D;
  if (skinned) {
    const skeleton = mesh.skeleton!,
      bones = mirrored ? kindsOfRest(skeleton, mirrored) : kindsOfBones(skeleton);
    seen = placed(seen, bones);
    if (windingSign3D(mesh.bindMatrix) < 0) seen = placed(seen, TURNS_WINDING_3D);
  } else if (mesh instanceof SkinnedInstancedMesh3D) seen = placed(seen, kindsOfTable(mesh.animations));
  return seen || KEEPS_WINDING_3D;
}
