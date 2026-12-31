// SPDX-License-Identifier: Apache-2.0
// Where the vertices of a draw were in the last frame, so that the scene pass can write how far they moved on screen.
// This file keeps the last frame's bones, instances, morph weights and hook parameters, and writes the WGSL that reads
// them from one buffer, `previousData`.
import { SkinnedInstancedMesh3D, crowdPoses3D, drawnInstances3D } from '../../rendering/world3d/AnimationTexture3D.js';
import { activeInstances3D, instanceStreamRevisions3D } from '../../rendering/world3d/Mesh3D.js';
import type { InstancedMesh3D } from '../../rendering/world3d/Mesh3D.js';
import { VELOCITY_EXTENSION_3D } from './sceneOutputs3D.js';
import type { ShaderFeatures3D } from './wgsl3D.js';

/** Vec4f of the buffer that belong to nobody: an offset of 0 says that there is no last frame. */
const RESERVED = 1;
/** Vec4f that one drawn instance takes: its matrix, and for a crowd the frames, blends and turn of its pose. */
export const PREVIOUS_ROW_3D = Object.freeze({ instance: 4, crowd: 7 } as const);

interface Block {
  offset: number;
  length: number;
  frame: number;
  /** Where the frame before put it, and how long it was. */
  lastOffset: number;
  lastLength: number;
  lastFrame: number;
}
interface Snapshot {
  matrices: Float32Array<ArrayBuffer>;
  animation: Float32Array<ArrayBuffer> | undefined;
  /** Instances in the copies, 0 when there are none. */
  count: number;
  /** The array the copies were taken from, and its revision. */
  source: Float32Array;
  version: number;
  /** Frame it was last looked at, and what it was told then. */
  frame: number;
  answer: number;
}

/**
 * What one view draws, kept for a frame. Call `next` when another frame of the view begins, the methods that return an
 * offset while its draws are encoded, then write the first `size` floats of `data` to the GPU before they run. `room`
 * is the most that can be, and known from the start, so that the buffer never has to grow in the middle of a frame.
 * Offsets count vec4f. 0 means that the object was not drawn in the last frame, or has not changed since: it then
 * stands still but for its own matrix.
 */
export class PreviousFrame3D {
  /** Bytes of instance snapshots kept at most; the instances of meshes past it count as standing still. */
  static readonly maxSnapshotBytes = 16 * 1024 * 1024;
  // What this frame shows, which the next one hands to the GPU.
  #record = new Float32Array(1024);
  #recorded = RESERVED * 4;
  #data = new Float32Array(1024);
  #size = RESERVED * 4;
  #frame = 1;
  #room = RESERVED * 4;
  // Floats that the instances copied by the end of this frame can take in the next.
  #rows = 0;
  #blocks = new WeakMap<object, Block>();
  #snapshots = new WeakMap<object, Snapshot>();
  #snapshotBytes = 0;
  readonly #forgotten = new FinalizationRegistry<number>(bytes => {
    this.#snapshotBytes -= bytes;
  });

  /** What the draws of this frame read. */
  get data(): Float32Array<ArrayBuffer> {
    return this.#data;
  }
  /** Floats of `data` in use so far. */
  get size(): number {
    return this.#size;
  }
  /** The most floats this frame can come to use. */
  get room(): number {
    return this.#room;
  }
  next(): void {
    const spare = this.#data;
    this.#data = this.#record;
    this.#size = this.#recorded;
    this.#record = spare;
    this.#recorded = RESERVED * 4;
    this.#room = this.#size + this.#rows;
    this.#rows = 0;
    this.#frame++;
  }
  /** Note `length` floats under `key`, to be filled from `#record` on, unless this frame did. */
  #note(key: object, length: number): Block {
    let block = this.#blocks.get(key);
    if (!block)
      this.#blocks.set(key, (block = { offset: 0, length: 0, frame: 0, lastOffset: 0, lastLength: 0, lastFrame: 0 }));
    block.lastOffset = block.offset;
    block.lastLength = block.length;
    block.lastFrame = block.frame;
    this.#record = room(this.#record, this.#recorded + length + 3);
    block.offset = this.#recorded / 4;
    block.length = length;
    block.frame = this.#frame;
    this.#recorded = (this.#recorded + length + 3) & ~3;
    return block;
  }
  /** Keep `values`, the bones of a skeleton or the numbers of a hook, and get where the last frame's are. */
  block(key: object, values: Float32Array): number {
    const { length } = values;
    let block = this.#blocks.get(key);
    if (block?.frame !== this.#frame) {
      block = this.#note(key, length);
      this.#record.set(values, block.offset * 4);
    }
    // A list that changed its length is another one.
    return block!.lastFrame === this.#frame - 1 && block!.lastLength === length ? block!.lastOffset : 0;
  }
  /**
   * Keep the morph targets that move a mesh, `count` numbers of targets in `ints` from `targets` on and their weights
   * in `floats` from `weights` on. The answer is where the last frame's list stands, however long it was: a vec4f with
   * its count and `place`, the offset of the last bones or instances of the same draw, then two pairs to a vec4f.
   */
  morph(
    key: object,
    ints: Int32Array,
    targets: number,
    floats: Float32Array,
    weights: number,
    count: number,
    place: number
  ): number {
    let block = this.#blocks.get(key);
    if (block?.frame !== this.#frame) {
      block = this.#note(key, 4 + count * 2);
      const record = this.#record,
        at = block.offset * 4;
      record[at] = count;
      record[at + 1] = record[at + 2] = record[at + 3] = 0;
      for (let i = 0; i < count; i++) {
        record[at + 4 + i * 2] = ints[targets + i]!;
        record[at + 5 + i * 2] = floats[weights + i]!;
      }
    }
    if (block!.lastFrame !== this.#frame - 1) return 0;
    this.#data[block!.lastOffset * 4 + 1] = place;
    return block!.lastOffset;
  }
  /**
   * Where the last frame's rows of an instanced mesh are, in the order this frame draws them. Rows are only written
   * for a mesh whose instances changed. The first change of a mesh that never changed before is not seen, since the
   * matrices are written over in place and keeping a copy of every forest would cost its size again.
   */
  rows(mesh: InstancedMesh3D): number {
    const frame = this.#frame;
    let kept = this.#snapshots.get(mesh);
    if (kept?.frame === frame) return kept.answer;
    const crowd = mesh instanceof SkinnedInstancedMesh3D ? mesh : undefined,
      poses = crowd && crowdPoses3D(crowd),
      matrices = mesh.instanceMatrices,
      version = crowd ? mesh.instanceVersion : instanceStreamRevisions3D(mesh).matrices;
    if (!kept) {
      const none = new Float32Array(0);
      kept = { matrices: none, animation: undefined, count: 0, source: matrices, version, frame, answer: 0 };
      this.#snapshots.set(mesh, kept);
      return 0;
    }
    const follows = kept.frame === frame - 1;
    kept.frame = frame;
    kept.answer = 0;
    const animation = poses?.animation,
      stride = (crowd ? PREVIOUS_ROW_3D.crowd : PREVIOUS_ROW_3D.instance) * 4;
    if (kept.version !== version || kept.source !== matrices) {
      kept.version = version;
      kept.source = matrices;
      if (follows && kept.count > 0 && (!crowd || poses))
        kept.answer = this.#write(kept, matrices, animation, poses?.order, drawnInstances3D(mesh), stride);
      this.#copy(mesh, kept, activeInstances3D(mesh), matrices, animation);
    }
    this.#rows += kept.count * stride;
    return kept.answer;
  }
  #write(
    kept: Snapshot,
    matrices: Float32Array,
    animation: Float32Array | undefined,
    order: Uint32Array | undefined,
    drawn: number,
    stride: number
  ): number {
    let at = this.#size;
    if (drawn === 0 || at + drawn * stride > this.#room) return 0;
    const answer = at / 4,
      into = (this.#data = room(this.#data, at + drawn * stride));
    this.#size += drawn * stride;
    if (!animation && !order && drawn <= kept.count) {
      into.set(kept.matrices.subarray(0, drawn * 16), at);
      return answer;
    }
    for (let row = 0; row < drawn; row++, at += stride) {
      // An instance that is new has not moved.
      const index = order ? order[row]! : row,
        known = index < kept.count,
        from = known ? kept.matrices : matrices;
      for (let i = 0; i < 16; i++) into[at + i] = from[index * 16 + i]!;
      if (!animation) continue;
      const pose = known && kept.animation ? kept.animation : animation;
      for (let i = 0; i < 12; i++) into[at + 16 + i] = pose[index * 12 + i]!;
    }
    return answer;
  }
  #copy(
    mesh: InstancedMesh3D,
    kept: Snapshot,
    count: number,
    matrices: Float32Array,
    animation: Float32Array | undefined
  ): void {
    kept.count = 0;
    if (kept.matrices.length < count * 16 || (animation && (kept.animation?.length ?? 0) < count * 12)) {
      const had = kept.matrices.byteLength + (kept.animation?.byteLength ?? 0),
        bytes = count * (animation ? 112 : 64);
      if (this.#snapshotBytes - had + bytes > PreviousFrame3D.maxSnapshotBytes) return;
      kept.matrices = new Float32Array(count * 16);
      kept.animation = animation ? new Float32Array(count * 12) : undefined;
      this.#snapshotBytes += bytes - had;
      this.#forgotten.unregister(kept);
      this.#forgotten.register(mesh, bytes, kept);
    }
    kept.matrices.set(matrices.subarray(0, count * 16));
    if (animation) kept.animation!.set(animation.subarray(0, count * 12));
    kept.count = count;
  }
}
/** The array itself, or a longer one that starts with its content. */
function room(array: Float32Array<ArrayBuffer>, length: number): Float32Array<ArrayBuffer> {
  if (array.length >= length) return array;
  const longer = new Float32Array(Math.max(length, array.length * 2));
  longer.set(array);
  return longer;
}

// ---- WGSL ---------------------------------------------------------------------------

/** Whether the vertex stage can tell where a draw of these features was. What it cannot, moves with the camera alone. */
const knowsPreviousPlace = (f: ShaderFeatures3D): boolean => !f.billboard && !f.gpuParticles && !f.screenSpace;
/** Whether a draw's offset leads to the list of its last morph targets, which leads on to its bones or instances. */
export const listsPreviousMorphs3D = (f: ShaderFeatures3D): boolean => f.morph && !f.skinInstancing;
/** Whether the vertex stage finds the last frame's instance by its number. */
export const countsPreviousRows3D = (f: ShaderFeatures3D): boolean => knowsPreviousPlace(f) && f.instancing;
/** WGSL without its comments. Those between `/*` and its end hold others, and a line's end closes the ones after `//`. */
function withoutComments(source: string): string {
  let text = '',
    depth = 0;
  for (let i = 0; i < source.length; i++) {
    const pair = source.slice(i, i + 2);
    if (pair === '/*') {
      depth++;
      i++;
    } else if (depth > 0) {
      if (pair !== '*/') continue;
      i++;
      if (--depth === 0) text += ' ';
    } else if (pair === '//') while (i + 1 < source.length && source[i + 1] !== '\n') i++;
    else text += source[i];
  }
  return text;
}
/**
 * A copy of a vertex hook that reads the last frame's parameters: everything it declares gets another name, and
 * `material.custom` becomes `previousCustom`. Undefined when a name of its own is also the name of a member it reads,
 * which plain text cannot tell apart, or when the new name is taken; the hook then runs with this frame's parameters.
 */
export function previousHook3D(source: string): string | undefined {
  const code = withoutComments(source);
  const names = new Set<string>();
  let depth = 0;
  for (const [token, name] of code.matchAll(
    /[{}]|\b(?:fn|struct|alias|const|override|var(?:\s*<[^>]*>)?)\s+([A-Za-z_]\w*)/g
  )) {
    if (token === '{') depth++;
    else if (token === '}') depth--;
    else if (depth === 0) names.add(name!);
  }
  let readable = names.has('customVertex');
  const renamed = code.replace(/(\.\s*)?\b([A-Za-z_]\w*)\b/g, (whole, member: string | undefined, name: string) => {
    if (name.endsWith('Before') && names.has(name.slice(0, -6))) readable = false;
    if (!names.has(name)) return whole;
    if (member) readable = false;
    return name + 'Before';
  });
  // A user structure can itself contain a member called material. Only the root uniform is ours.
  // If a local shadows it, leave the hook on the existing current-frame fallback.
  if (
    !readable ||
    /\b(?:let|const|var(?:\s*<[^>]*>)?)\s+material\b|(?:\(|,)\s*material\s*:|\bpreviousCustom\b/.test(code)
  )
    return undefined;
  return renamed.replace(/(\.\s*)?\bmaterial\s*\.\s*custom\b/g, (match, member) => (member ? match : 'previousCustom'));
}
/** Module-scope text of a draw that writes velocity, after the hook itself. */
export function previousDeclarations3D(f: ShaderFeatures3D): string {
  if (!knowsPreviousPlace(f)) return '';
  let text = '';
  if (f.skinning || f.instancing)
    text += `
fn previousMatrix(at: u32) -> mat4x4f {
    return mat4x4f(previousData[at], previousData[at + 1u], previousData[at + 2u], previousData[at + 3u]);
}
`;
  const hook = f.customVertexWgsl === undefined ? undefined : previousHook3D(f.customVertexWgsl);
  if (hook !== undefined) text += `\nvar<private> previousCustom: array<vec4f, 4>;\n${hook}\n`;
  return text;
}
/**
 * For an extension that places the vertices itself: `lastCustomVertex` is the material's vertex hook as the last frame
 * ran it, and in a pass without velocity the hook as it is.
 */
export function lastCustomVertex3D(f: ShaderFeatures3D): string {
  if (f.customVertexWgsl === undefined || f.extensions === undefined) return '';
  const moves = f.extensions.includes(VELOCITY_EXTENSION_3D) && knowsPreviousPlace(f),
    own = moves && previousHook3D(f.customVertexWgsl) !== undefined;
  return `
fn lastCustomVertex(world: vec3f, position: vec3f, normal: vec3f, uv: vec2f, color: vec4f) -> vec3f {
    return customVertex${own ? 'Before' : ''}(world, position, normal, uv, color);
}
`;
}
/**
 * Statements of the vertex stage that set `previousWorld`, a vec4f in the world: the vertex as the last frame placed
 * it. They read what `vertexMain` has declared by the time it knows `world`, among it `morphed`, what this frame's
 * morph targets add to the position. The normal a hook is given is this frame's.
 *
 * `object.bind` holds the last frame's world matrix of a mesh without a skeleton, and `object.morph.w` the offset of
 * its morph targets, bones or instances. `material.uvRow1.w` holds the offset of the hook's last parameters.
 */
export function previousPlace3D(f: ShaderFeatures3D): string {
  if (!knowsPreviousPlace(f)) return 'previousWorld = world;\n    ';
  let text = '',
    at = 'previousAt',
    position = 'position';
  if (f.skinning || f.morph || f.instancing) text += 'let previousAt = u32(max(object.morph.w, 0));\n    ';
  if (f.morph) {
    position = 'positionBefore';
    text += 'var positionBefore = position;\n    ';
  }
  if (listsPreviousMorphs3D(f)) {
    at = 'placedAt';
    text += `var placedAt = 0u;
    if (previousAt > 0u) {
        let list = previousData[previousAt];
        placedAt = u32(list.y);
        positionBefore -= morphed;
        for (var i = 0u; i < u32(list.x); i++) {
            var pair = previousData[previousAt + 1u + i / 2u];
            if ((i & 1u) == 1u) { pair = pair.zwxy; }
            positionBefore += morphDelta(i32(pair.x), 0, input.vertexIndex) * pair.y;
        }
    }
    `;
  }
  if (f.skinning)
    text += `var skinBefore = skin;
    if (${at} > 0u) { skinBefore = ${weighted(joint => `previousMatrix(${at} + ${joint} * 4u)`)}; }
    previousWorld = skinBefore * object.bind * vec4f(${position}, 1.0);
    `;
  else if (f.skinInstancing)
    text += `var instanceBefore = instance;
    var firstBefore = first;
    var secondBefore = second;
    var lookBefore = input.instanceLook;
    if (previousAt > 0u) {
        let row = previousAt + input.instanceIndex * ${PREVIOUS_ROW_3D.crowd}u;
        instanceBefore = previousMatrix(row);
        firstBefore = previousData[row + 4u];
        secondBefore = previousData[row + 5u];
        lookBefore = previousData[row + 6u];${
          f.morph
            ? `
        let weightsBefore = bakedBlend(u32(firstBefore.w) % 2048u - 1u, firstBefore, secondBefore);
        positionBefore -= morphed;
        for (var i = 0; i < object.morph.z; i++) {
            positionBefore += morphDelta(i, 0, input.vertexIndex) * weightsBefore[i / 4][i % 4];
        }`
            : ''
        }
    }
    previousWorld = object.bind * instanceBefore * (${weighted(
      joint => `bakedJoint(${joint}, firstBefore, secondBefore, lookBefore)`
    )}) * vec4f(${position}, 1.0);
    `;
  else if (f.instancing)
    text += `var instanceBefore = instance;
    if (${at} > 0u) { instanceBefore = previousMatrix(${at} + input.instanceIndex * ${PREVIOUS_ROW_3D.instance}u); }
    previousWorld = object.bind * instanceBefore * vec4f(${position}, 1.0);
    `;
  else text += `previousWorld = object.bind * vec4f(${position}, 1.0);\n    `;
  if (f.customVertexWgsl !== undefined) {
    const own = previousHook3D(f.customVertexWgsl) !== undefined,
      uv = f.uv ? 'input.uv' : 'vec2f(0.0)',
      color = f.vertexColor ? 'input.color' : 'vec4f(1.0)';
    if (own)
      text += `previousCustom = material.custom;
    let customAt = u32(max(material.uvRow1.w, 0.0));
    if (customAt > 0u) { for (var i = 0u; i < 4u; i++) { previousCustom[i] = previousData[customAt + i]; } }
    `;
    text += `previousWorld = vec4f(customVertex${own ? 'Before' : ''}(previousWorld.xyz, ${position}, normal, ${uv}, ${color}), 1.0);
    `;
  }
  return text;
}
const weighted = (of: (joint: string) => string): string =>
  ['x', 'y', 'z', 'w'].map(i => `input.weights.${i} * ${of('input.joints.' + i)}`).join(' + ');
