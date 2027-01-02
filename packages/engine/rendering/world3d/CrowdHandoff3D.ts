// SPDX-License-Identifier: Apache-2.0
// A crowd row keeps time even while a rig stands in for it. The choice
// belongs to the simulation step, before any camera or shadow list is built.
import { AnimationMixer3D, type AnimationClip3D } from './Animation3D.js';
import { type CrowdPlayback3D, SkinnedInstancedMesh3D, crowdPlayback3D, crowdSkin3D } from './AnimationTexture3D.js';
import { Mesh3D, activeInstances3D } from './Mesh3D.js';
import { Object3D } from './Object3D.js';
import { setCrowdLive3D } from './crowdRows3D.js';
import { World3DError } from './core3D.js';
import { mat4Copy, mat4Invert, mat4Multiply } from './math3D.js';

/** A dedicated live rig at the rest pose used to bake the crowd. Keep the hierarchy and binding fixed. */
export interface CrowdHandoffOptions3D {
  readonly crowd: SkinnedInstancedMesh3D;
  /** Logical row in the crowd, not a row in a camera's compacted draw. */
  readonly index: number;
  /** The rig's root supplies the placement. Put it outside the crowd and use a separate root per actor. */
  readonly root: Object3D;
  /** The live skinned mesh. Its skeleton order and bind space must match the bake. */
  readonly mesh: Mesh3D;
  /** The source clips, in bake order. */
  readonly clips: readonly AnimationClip3D[];
  /** Keep the live mixer's rotations whenever both clips contribute, including during a fade. Default false. */
  readonly keepLiveWhileBlending?: boolean;
}

/** Why a requested crowd draw kept the live rig. */
export type CrowdHandoffReason3D =
  | 'blend'
  | 'inactive'
  | 'attachments'
  | 'animated-placement'
  | 'visibility'
  | 'material'
  | 'instance-color'
  | 'vertex-colors'
  | 'uv1'
  | 'tangent'
  | 'morphs'
  | 'transform';

/** One logical actor with a choice of two renderings and one playback clock. */
export interface CrowdHandoff3D {
  /** The last choice, initially live. */
  readonly mode: 'live' | 'baked';
  /** Present only when a baked request fell back to the rig. */
  readonly reason: CrowdHandoffReason3D | undefined;
  /** Call after setting or advancing the crowd, once before drawing any view. Returns the actual choice. */
  sync(mode: 'live' | 'baked'): 'live' | 'baked';
  /** Write a bone's world matrix in the chosen pose for a separate attachment, after sync. */
  boneWorld(bone: number, out: Float32Array): Float32Array;
  /** Release the row and restore its placement, the rig's rest pose and original visibility. Time stays advanced. */
  dispose(): void;
}

const rigs = new WeakSet<Object3D>();
const rows = new WeakMap<SkinnedInstancedMesh3D, Set<number>>();

function within(node: Object3D, root: Object3D): boolean {
  for (let at: Object3D | undefined = node; at; at = at.parent) if (at === root) return true;
  return false;
}

// Recheck mutable material fields, including coordinate sets that can change without a material version bump.
function unsupported(
  crowd: SkinnedInstancedMesh3D,
  index: number,
  root: Object3D,
  mesh: Mesh3D
): CrowdHandoffReason3D | undefined {
  if (index >= activeInstances3D(crowd)) return 'inactive';
  // The handoff owns root.visible, but it must respect hidden parents and a rig that hides its own mesh.
  for (let at: Object3D | undefined = mesh; at; at = at.parent) if (at !== root && !at.visible) return 'visibility';
  for (let at: Object3D | undefined = crowd; at; at = at.parent) if (!at.visible) return 'visibility';
  if (
    crowd.pickable !== mesh.pickable ||
    crowd.layers !== mesh.layers ||
    crowd.castShadow !== mesh.castShadow ||
    crowd.receiveShadow !== mesh.receiveShadow ||
    mesh.cullDistance !== Infinity ||
    crowd.renderOrder !== mesh.renderOrder
  )
    return 'visibility';
  const colors = crowd.instanceColors,
    size = crowd.instanceColorSize;
  if (colors) for (let i = 0; i < size; i++) if (colors[index * size + i] !== 1) return 'instance-color';
  const geometry = mesh.geometry;
  const morphs = geometry.morphTargets.length;
  if (
    morphs !== crowd.geometry.morphTargets.length ||
    morphs !== crowd.animations.morphCount ||
    morphs > Math.min(crowd.maxMorphInfluences, mesh.maxMorphInfluences)
  )
    return 'morphs';
  const count = Array.isArray(mesh.material) ? mesh.material.length : 1;
  if (count !== (Array.isArray(crowd.material) ? crowd.material.length : 1)) return 'material';
  for (let i = 0; i < count; i++) {
    const material = mesh.materialAt(i);
    if (material !== crowd.materialAt(i)) return 'material';
    if (material.vertexColors && geometry.getAttribute('color')) return 'vertex-colors';
    // Anisotropic highlights follow authored tangents. A baked draw can only reconstruct a frame from UVs.
    if (material.extension?.program.needs.includes('tangent') && geometry.getAttribute('tangent')) return 'tangent';
    if (
      geometry.getAttribute('uv1') &&
      (material.emissiveMap?.channel === 1 || material.lightMap?.channel === 1 || material.occlusionMap?.channel === 1)
    )
      return 'uv1';
  }
  return undefined;
}

/**
 * Hand one actor between a live mixer and an instance. Drive time, rate, looping, fades and blends on the crowd
 * in both modes. A live row is omitted when the crowd compacts, including when it draws every shadow caster.
 * A baked row follows the mesh's world transform. Matrix interpolation can differ from the live mixer's rotations.
 * Use boneWorld for props outside the root. Additional renderables under it keep the actor live.
 */
export function createCrowdHandoff3D(options: CrowdHandoffOptions3D): CrowdHandoff3D {
  const { root, mesh, crowd, index, clips, keepLiveWhileBlending } = options;
  if (
    !(root instanceof Object3D) ||
    !(mesh instanceof Mesh3D) ||
    mesh.isInstanced ||
    !(crowd instanceof SkinnedInstancedMesh3D) ||
    crowd.skeleton ||
    crowd.lookBone !== -1 ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index >= crowd.capacity
  )
    throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd handoff');
  const skeleton = mesh.skeleton,
    table = crowd.animations;
  if (
    !skeleton ||
    skeleton.bones.length !== table.boneCount ||
    !Array.isArray(clips) ||
    clips.length !== table.clips.length ||
    !table.clips.every((entry, i) => entry.name === clips[i]?.name && entry.duration === clips[i]?.duration)
  )
    throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd handoff needs the baked skeleton and clips');
  if (
    !within(mesh, root) ||
    within(crowd, root) ||
    within(root, crowd) ||
    skeleton.bones.some(bone => !within(bone, root))
  )
    throw new World3DError('WORLD3D_HIERARCHY_INVALID', 'crowd handoff needs a separate complete rig');
  const claimed = rows.get(crowd) ?? new Set<number>();
  if (rigs.has(root) || claimed.has(index))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd row or rig already in use');

  // A baked pose is relative to its mesh. It cannot reproduce motion on the way to that mesh.
  const placement = new Set<string>();
  for (let at: Object3D | undefined = mesh; at; at = at.parent) {
    if (at.name) placement.add(at.name);
    if (at === root) break;
  }
  const moves = clips.map((clip: AnimationClip3D) =>
    clip.tracks.some(track => track.path !== 'weights' && placement.has(track.targetName))
  );
  let attachments = false;
  root.traverse(node => {
    if ((node.kind === 'mesh' && node !== mesh) || node.kind === 'light') attachments = true;
  });

  const visible = root.visible,
    original = crowd.instanceMatrices.slice(index * 16, index * 16 + 16);
  let mixer: AnimationMixer3D | undefined;
  const local = new Float32Array(16),
    pose = new Float32Array(16);
  const sockets = new Map<number, Float32Array>();
  const clock: CrowdPlayback3D = { clip: 0, time: 0, second: -1, secondTime: 0, weight: 0 };
  let mode: 'live' | 'baked' = 'live',
    reason: CrowdHandoffReason3D | undefined,
    disposed = false;
  let first: AnimationClip3D | undefined, second: AnimationClip3D | undefined;

  function sample(mixer: AnimationMixer3D, clip: AnimationClip3D, time: number, weight: number): void {
    const action = mixer.clipAction(clip);
    action.time = time;
    action.weight = weight;
    action.paused = true;
    action.play();
  }

  function poseRig(): void {
    // restorePose covers every channel ever bound, even after uncache. Restore only the previous
    // contributors, then rebind when their set changes so retired tracks release their targets.
    const a = clock.weight < 1 ? clips[clock.clip] : undefined,
      b = clock.weight > 0 ? clips[clock.second] : undefined;
    mixer?.restorePose();
    if (!mixer || first !== a || second?.tracks !== b?.tracks) {
      mixer = new AnimationMixer3D(root);
      first = a;
      // A fade can use two different times of the same clip. The mixer keys actions by clip identity.
      second = b && { name: b.name, duration: b.duration, tracks: b.tracks };
    }
    if (first) sample(mixer, first, clock.time, 1 - clock.weight);
    if (second) sample(mixer, second, clock.secondTime, clock.weight);
    mixer.update(0);
  }

  function prepare(): CrowdHandoffReason3D | undefined {
    // Two posed matrices blend differently from two local rotations, even at the exact stored frames.
    if (keepLiveWhileBlending && clock.weight > 0 && clock.weight < 1) return 'blend';
    if (attachments) return 'attachments';
    if ((clock.weight < 1 && moves[clock.clip]) || (clock.weight > 0 && moves[clock.second]))
      return 'animated-placement';
    const mismatch = unsupported(crowd, index, root, mesh);
    if (mismatch) return mismatch;
    crowd.updateWorldMatrix();
    if (!mat4Invert(local, crowd.matrixWorld)) return 'transform';
    if (mixer) {
      mixer.restorePose();
      mixer = undefined;
    }
    mesh.updateWorldMatrix();
    mat4Multiply(local, local, mesh.matrixWorld);
    crowd.setMatrixAt(index, local);
    return undefined;
  }

  function sync(request: 'live' | 'baked'): 'live' | 'baked' {
    if (disposed) throw new World3DError('WORLD3D_DISPOSED', 'crowd handoff');
    if (
      (request !== 'live' && request !== 'baked') ||
      crowd.lookBone !== -1 ||
      crowd.skeleton ||
      mesh.skeleton !== skeleton
    )
      throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd handoff needs an unchanged rig without lookBone');
    crowdPlayback3D(crowd, index, clock);
    reason = request === 'baked' ? prepare() : undefined;
    mode = reason ? 'live' : request;
    if (mode === 'live') poseRig();
    setCrowdLive3D(crowd, index, mode === 'live');
    root.visible = mode === 'live';
    return mode;
  }

  sync('live');
  claimed.add(index);
  rows.set(crowd, claimed);
  rigs.add(root);
  return {
    get mode() {
      return mode;
    },
    get reason() {
      return reason;
    },
    sync,
    boneWorld(bone, out) {
      if (disposed) throw new World3DError('WORLD3D_DISPOSED', 'crowd handoff');
      if (
        !Number.isSafeInteger(bone) ||
        bone < 0 ||
        bone >= table.boneCount ||
        !(out instanceof Float32Array) ||
        out.length < 16
      )
        throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd handoff bone or output');
      if (mode === 'live') {
        const node = skeleton.bones[bone]!;
        node.updateWorldMatrix();
        mat4Copy(out, node.matrixWorld);
      } else {
        // Undo the right factors of inverse(meshWorld) * boneWorld * inverseBind * bindMatrix.
        let socket = sockets.get(bone);
        if (!socket) {
          socket = new Float32Array(16);
          if (
            !mat4Invert(socket, mesh.bindMatrix) ||
            !mat4Invert(pose, skeleton.inverseBindMatrices.subarray(bone * 16, bone * 16 + 16))
          )
            throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd attachment needs invertible bind matrices');
          mat4Multiply(socket, socket, pose);
          sockets.set(bone, socket);
        }
        crowdSkin3D(crowd, index, bone, pose);
        mat4Multiply(out, mesh.matrixWorld, pose);
        mat4Multiply(out, out, socket);
      }
      return out;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      mixer?.restorePose();
      root.visible = visible;
      crowd.setMatrixAt(index, original);
      setCrowdLive3D(crowd, index, false);
      rigs.delete(root);
      claimed.delete(index);
    }
  };
}
