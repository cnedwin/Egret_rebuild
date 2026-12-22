// SPDX-License-Identifier: Apache-2.0
// A draw has one front face, set from the matrix of its mesh. Instances and bones have matrices of their own, and one
// that mirrors turns its triangles over. This tells the renderers whether none, all or some parts of a draw do.
import type { AnimationTexture3D } from './AnimationTexture3D.js';
import { SkinnedInstancedMesh3D } from './AnimationTexture3D.js';
import { GpuParticles3D } from './GpuParticles3D.js';
import type { Material3D } from './Material3D.js';
import { mat3NormalFromMat4, mat4Compose, mat4Multiply } from './math3D.js';
import type { InstancedMesh3D, Mesh3D, Skeleton3D } from './Mesh3D.js';
import { activeInstances3D, instanceEdits3D, instanceStreamRevisions3D } from './Mesh3D.js';
import type { Object3D } from './Object3D.js';
import { ParticleEmitter3D, undoesPlace3D } from './Particles3D.js';
import { turnOf3D } from './turn3D.js';

/** No part of the draw mirrors, or none that shows. */
export const KEEPS_WINDING_3D = 1;
/** Every part mirrors: the front face of the draw is the other one. */
export const TURNS_WINDING_3D = 2;
/** Some parts mirror and some do not: no front face is right for all of them. */
export const MIXED_WINDING_3D = 3;
/** The bit of parts that are flat but show, a card without thickness say: they are drawn as if they did not mirror. */
const FLAT = 4;

/** Magnitude 2 marks a sign recovered from scales. Its determinant is too small to divide by reliably. */
const THIN = 2;

/** A flattened node keeps the front face. Where rounding obscures a very thin mesh, its scales settle the sign. */
export function windingSign3D(mesh: Mesh3D, m: Float32Array): number {
  const turn = turnOf3D(m);
  if (turn || m !== mesh.matrixWorld) return turn || 0;
  let sign = 1;
  for (let node: Object3D | undefined = mesh; node && sign; node = node.parent) {
    const s = node.scale;
    sign *= Math.sign(s[0]! * s[1]! * s[2]!);
  }
  return sign * THIN;
}

/** The inverse transpose, up to a positive factor. A thin mesh takes the sign of its front face, since rounding
 * can reverse the sign of its determinant. A flat mesh keeps the normal of the plane it leaves. */
export function placedNormal3D(out: Float32Array, m: Float32Array, sign: number): Float32Array {
  if (Math.abs(sign) === 1) return mat3NormalFromMat4(out, m) as Float32Array;
  const facing = sign < 0 ? -1 : 1;
  for (let i = 0; i < 3; i++) {
    const a = ((i + 1) % 3) * 4,
      b = ((i + 2) % 3) * 4;
    out[i * 3] = facing * (m[a + 1]! * m[b + 2]! - m[a + 2]! * m[b + 1]!);
    out[i * 3 + 1] = facing * (m[a + 2]! * m[b]! - m[a]! * m[b + 2]!);
    out[i * 3 + 2] = facing * (m[a]! * m[b + 1]! - m[a + 1]! * m[b]!);
  }
  return out;
}

/** What the shaders are told of a draw: below 0 where its front face is the other one, and 2 off 0 for lines and points. */
export function drawnFace3D(mirrored: boolean, lines: boolean): number {
  return (mirrored ? -1 : 1) * (lines ? 2 : 1);
}

/** Which kinds a run of matrices holds, one bit each. A part that is hidden counts as none. */
function kinds(data: ArrayLike<number>, first: number, end: number, seen = 0): number {
  for (let i = first; i < end && (seen & MIXED_WINDING_3D) !== MIXED_WINDING_3D; i++) {
    const turn = turnOf3D(data, i * 16);
    if (turn > 0) seen |= KEEPS_WINDING_3D;
    else if (turn < 0) seen |= TURNS_WINDING_3D;
    else if (turn === 0) seen |= FLAT;
  }
  return seen;
}
/** The kinds that come of placing parts of some kinds in parts of others: two mirrors make none, flat stays flat. */
function placed(a: number, b: number): number {
  if (!a || !b) return a || b;
  const other = ((b & KEEPS_WINDING_3D) << 1) | ((b & TURNS_WINDING_3D) >> 1);
  return ((a | b) & FLAT) | (a & KEEPS_WINDING_3D ? b & MIXED_WINDING_3D : 0) | (a & TURNS_WINDING_3D ? other : 0);
}
/** Whether some of the kinds need the other front face and some do not. */
function mixed(seen: number): boolean {
  return (seen & TURNS_WINDING_3D) !== 0 && seen !== TURNS_WINDING_3D;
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
      known.count === count && !mixed(known.seen)
        ? instanceEdits3D(revisions, known.matrices, known.colors)
        : undefined;
    if (edits) {
      for (const field of edits) {
        const row = field >> 1;
        if ((field & 1) === 0 && row < count) known.seen = kinds(mesh.instanceMatrices, row, row + 1, known.seen);
      }
    }
    // What was seen before may have been the instance that changed.
    if (!edits || mixed(known.seen)) known.seen = kinds(mesh.instanceMatrices, 0, count);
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
/** Where a node will stand, from the places above it: before its first frame its matrices may be out of date. */
function placeAhead(node: Object3D): Float32Array {
  const local = mat4Compose(new Float32Array(16), node.position, node.quaternion, node.scale) as Float32Array;
  return node.parent ? (mat4Multiply(new Float32Array(16), placeAhead(node.parent), local) as Float32Array) : local;
}
/** The kinds of the bones before the first frame has posed them. */
function kindsOfBonesAhead(skeleton: Skeleton3D): number {
  const { bones, inverseBindMatrices } = skeleton,
    matrices = new Float32Array(bones.length * 16);
  bones.forEach((bone, i) =>
    mat4Multiply(
      matrices.subarray(i * 16, i * 16 + 16),
      placeAhead(bone),
      inverseBindMatrices.subarray(i * 16, i * 16 + 16)
    )
  );
  return kinds(matrices, 0, bones.length);
}

const bakedKinds = new WeakMap<AnimationTexture3D, number>();
function kindsOfTable(table: AnimationTexture3D): number {
  let seen = bakedKinds.get(table);
  if (seen === undefined) {
    seen = 0;
    // Frame 0 holds turning points, and the last matrix of a frame morph weights: neither is a pose.
    for (let frame = 1; frame < table.frameCount && (seen & MIXED_WINDING_3D) !== MIXED_WINDING_3D; frame++)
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

/**
 * Whether none, all or some of the instances and bones of a mesh mirror, besides its own matrix. `skinned` says that
 * the draw follows the skeleton, whose bones place it in the world. `ahead` answers for a frame still to come, whose
 * matrices are not worked out yet.
 */
export function windingOf3D(mesh: Mesh3D, skinned: boolean, ahead = false): number {
  // The matrix slots of these particles hold other numbers, and a particle never mirrors.
  if (mesh instanceof GpuParticles3D) return KEEPS_WINDING_3D;
  if (!skinned) {
    const turn = turnOf3D(ahead ? placeAhead(mesh) : mesh.matrixWorld);
    // In a flat place every part is flat.
    if (!turn) return KEEPS_WINDING_3D;
    // Particles left behind in the world undo the place of their emitter, its mirror too. While none shows, the draw is
    // set for the first that will.
    if (turn < 0 && mesh instanceof ParticleEmitter3D && undoesPlace3D(mesh) && !kindsOfInstances(mesh))
      return TURNS_WINDING_3D;
  }
  let seen = mesh.isInstanced ? kindsOfInstances(mesh as InstancedMesh3D) : KEEPS_WINDING_3D;
  if (skinned) {
    const skeleton = mesh.skeleton!;
    seen = placed(seen, ahead ? kindsOfBonesAhead(skeleton) : kindsOfBones(skeleton));
    seen = placed(seen, kinds(mesh.bindMatrix, 0, 1));
  } else if (mesh instanceof SkinnedInstancedMesh3D) seen = placed(seen, kindsOfTable(mesh.animations));
  return mixed(seen) ? MIXED_WINDING_3D : seen === TURNS_WINDING_3D ? TURNS_WINDING_3D : KEEPS_WINDING_3D;
}
