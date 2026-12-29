// SPDX-License-Identifier: Apache-2.0
// Where the vertices of skinned, instanced and crowd meshes were in the last frame, so that the scene pass can write
// how far they moved on screen. The renderer gives one buffer of the last frame's data for all of them, and this file
// keeps that data and writes the WGSL that reads it.
import type { ShaderFeatures3D } from './wgsl3D.js';
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';

/** Vec4f of the buffer that belong to nobody: an offset of 0 says that there is no last frame. */
const RESERVED = 1;
/** Vec4f that one drawn instance takes: its matrix, and for a crowd the frames, blends and turn of its pose. */
export const PREVIOUS_ROW_3D = Object.freeze({ instance: 4, crowd: 7 } as const);

/** The instances of a mesh as the caller holds them, before any are left out of a draw. */
export interface PreviousRows3D {
  /** Goes up whenever the matrices or poses change. */
  readonly version: number;
  /** Instances in the arrays below. */
  readonly count: number;
  /** 16 floats each. */
  readonly matrices: Float32Array;
  /** 12 floats each, for a crowd. */
  readonly animation?: Float32Array | undefined;
  /** Instances drawn, and which one stands in each drawn row; without the list the rows are the instances in order. */
  readonly drawn: number;
  readonly order?: Uint32Array | undefined;
}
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
  count: number;
  version: number;
  /** Frame it was last looked at, and what it was told then. */
  frame: number;
  answer: number;
}

/**
 * Keeps one frame of bones, instances and hook parameters. Call `next` when a new frame of the main view begins, the
 * methods that return an offset for everything the frame draws, then `upload` once, before its passes are encoded.
 * Offsets count vec4f in `previousData`. 0 means that the object was not drawn in the last frame, or has not changed
 * since: it then stands still but for its own matrix.
 *
 * What is recorded this frame is what the next one uploads, so nothing is copied twice and the GPU copies nothing: a
 * copy between buffers would run after all writes of the frame, not before them.
 */
export class PreviousFrame3D {
  /** Bytes of instance snapshots kept at most; meshes past it move as if their instances stood still. */
  static readonly maxSnapshotBytes = 16 * 1024 * 1024;
  readonly #memory: WebGPUMemoryTracker3D;
  #record = new Float32Array(1024);
  #recorded = RESERVED * 4;
  #upload = new Float32Array(1024);
  #uploaded = RESERVED * 4;
  #frame = 1;
  #blocks = new WeakMap<object, Block>();
  #snapshots = new WeakMap<object, Snapshot>();
  #snapshotBytes = 0;
  #forgotten = new FinalizationRegistry<number>(bytes => {
    this.#snapshotBytes -= bytes;
  });
  #device: GPUDevice | undefined;
  #buffer: GPUBuffer | undefined;

  constructor(memory: WebGPUMemoryTracker3D) {
    this.#memory = memory;
  }
  next(): void {
    const spare = this.#upload;
    this.#upload = this.#record;
    this.#uploaded = this.#recorded;
    this.#record = spare;
    this.#recorded = RESERVED * 4;
    this.#frame++;
  }
  /** Forget the last frame, as at a cut: nothing moves in the next one. */
  reset(): void {
    this.#blocks = new WeakMap();
    this.#frame += 2;
  }
  /**
   * Keep `length` floats of `values` under `key`, a skeleton or a material, and get where the last frame's are. A
   * length that changed has no last frame.
   */
  block(key: object, values: Float32Array, length = values.length): number {
    let block = this.#blocks.get(key);
    if (!block)
      this.#blocks.set(key, (block = { offset: 0, length: 0, frame: 0, lastOffset: 0, lastLength: 0, lastFrame: 0 }));
    if (block.frame !== this.#frame) {
      block.lastOffset = block.offset;
      block.lastLength = block.length;
      block.lastFrame = block.frame;
      this.#record = room(this.#record, this.#recorded + length + 3);
      const at = this.#recorded;
      for (let i = 0; i < length; i++) this.#record[at + i] = values[i]!;
      this.#recorded = (at + length + 3) & ~3;
      block.offset = at / 4;
      block.length = length;
      block.frame = this.#frame;
    }
    return block.lastFrame === this.#frame - 1 && block.lastLength === length ? block.lastOffset : 0;
  }
  /**
   * Where the last frame's rows of an instanced mesh are, in the order this frame draws them. Rows are only written
   * for a mesh whose instances changed. The first change of a mesh that never changed before is not seen, since the
   * matrices are written over in place and keeping a copy of every forest would cost its size again.
   */
  rows(key: object, rows: PreviousRows3D): number {
    const { version, count, drawn, matrices, animation, order } = rows,
      frame = this.#frame;
    let kept = this.#snapshots.get(key);
    if (kept?.frame === frame) return kept.answer;
    if (!kept) {
      const none = new Float32Array(0);
      this.#snapshots.set(key, (kept = { matrices: none, animation: undefined, count: 0, version, frame, answer: 0 }));
      return 0;
    }
    const follows = kept.frame === frame - 1;
    kept.frame = frame;
    kept.answer = 0;
    if (kept.version === version) return 0;
    kept.version = version;
    if (follows && kept.count > 0) {
      const stride = (animation ? PREVIOUS_ROW_3D.crowd : PREVIOUS_ROW_3D.instance) * 4;
      let at = this.#uploaded;
      const answer = at / 4,
        old = kept.matrices,
        oldAnimation = kept.animation;
      const into = (this.#upload = room(this.#upload, at + drawn * stride));
      for (let row = 0; row < drawn; row++, at += stride) {
        const index = order ? order[row]! : row,
          known = index < kept.count,
          from = known ? old : matrices;
        for (let i = 0; i < 16; i++) into[at + i] = from[index * 16 + i]!;
        if (animation) {
          const pose = known && oldAnimation ? oldAnimation : animation;
          for (let i = 0; i < 12; i++) into[at + 16 + i] = pose[index * 12 + i]!;
        }
      }
      this.#uploaded = at;
      kept.answer = answer;
    }
    if (kept.matrices.length < count * 16 || (animation && (kept.animation?.length ?? 0) < count * 12)) {
      const had = kept.matrices.byteLength + (kept.animation?.byteLength ?? 0),
        bytes = count * (animation ? 112 : 64);
      if (this.#snapshotBytes - had + bytes > PreviousFrame3D.maxSnapshotBytes) {
        kept.count = 0;
        return kept.answer;
      }
      kept.matrices = new Float32Array(count * 16);
      kept.animation = animation ? new Float32Array(count * 12) : undefined;
      this.#snapshotBytes += bytes - had;
      this.#forgotten.unregister(kept);
      this.#forgotten.register(key, bytes, kept);
    }
    for (let i = 0; i < count * 16; i++) kept.matrices[i] = matrices[i]!;
    if (animation) for (let i = 0; i < count * 12; i++) kept.animation![i] = animation[i]!;
    kept.count = count;
    return kept.answer;
  }
  /** Write the frame's data. The buffer changes when it has to grow, so ask for it before the view's bind group is made. */
  upload(device: GPUDevice): GPUBuffer {
    const bytes = this.#uploaded * 4;
    if (!this.#buffer || this.#device !== device || this.#buffer.size < bytes) {
      if (this.#device === device) this.#memory.destroy(this.#buffer);
      this.#buffer = this.#memory.buffer(device, 'animation', {
        label: 'previous frame',
        size: Math.max(4096, 2 ** Math.ceil(Math.log2(bytes))),
        usage: STORAGE | COPY_DST
      });
      this.#device = device;
    }
    device.queue.writeBuffer(this.#buffer, 0, this.#upload.buffer, 0, bytes);
    return this.#buffer;
  }
  /** The device is gone, and the buffer with it. What was recorded holds for the next device. */
  forgetDevice(): void {
    this.#device = this.#buffer = undefined;
  }
  dispose(): void {
    this.#memory.destroy(this.#buffer);
    this.forgetDevice();
  }
}
const STORAGE = 0x80,
  COPY_DST = 0x08;
/** The array itself, or a longer one that starts with its content. */
function room(array: Float32Array<ArrayBuffer>, length: number): Float32Array<ArrayBuffer> {
  if (array.length >= length) return array;
  const longer = new Float32Array(Math.max(length, array.length * 2));
  longer.set(array);
  return longer;
}

// ---- WGSL ---------------------------------------------------------------------------

/** Whether the vertex stage can tell where a draw of these features was. What it cannot, moves with the camera alone. */
export function knowsPreviousPlace3D(f: ShaderFeatures3D): boolean {
  return !f.depthOnly && !f.billboard && !f.gpuParticles && !f.screenSpace;
}
/**
 * A copy of a vertex hook that reads the last frame's parameters: everything it declares gets another name, and
 * `material.custom` becomes `previousCustom`. Undefined when a name of its own is also the name of a member it reads,
 * which plain text cannot tell apart; the hook then runs with this frame's parameters.
 */
export function previousHook3D(source: string): string | undefined {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '');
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
    if (!names.has(name)) return whole;
    if (member) readable = false;
    return name + 'Before';
  });
  return readable ? renamed.replace(/\bmaterial\s*\.\s*custom\b/g, 'previousCustom') : undefined;
}
/** Module-scope text of a draw that writes velocity, after the hook itself. `previousData` is declared elsewhere. */
export function previousDeclarations3D(f: ShaderFeatures3D): string {
  if (!knowsPreviousPlace3D(f) || f.customVertexWgsl === undefined) return '';
  const hook = previousHook3D(f.customVertexWgsl);
  return hook === undefined ? '' : `var<private> previousCustom: array<vec4f, 4>;\n${hook}\n`;
}
/**
 * Statements of the vertex stage that set `previousWorld`, a vec4f in the world: the vertex as the last frame placed
 * it. They read what `vertexMain` has declared by the time it knows `world`: `position` and `normal` after morphing,
 * `input` and `object`. Morph weights are this frame's.
 *
 * `object.bind` holds the last frame's world matrix of a mesh without a skeleton, and `object.morph.w` the offset of
 * its bones or instances. `material.uvRow1.w` holds the offset of the hook's last parameters. `instanceIndex` is
 * `@builtin(instance_index)`, which instanced draws have to ask for.
 */
export function previousPlace3D(f: ShaderFeatures3D): string {
  if (!knowsPreviousPlace3D(f)) return 'previousWorld = world;\n    ';
  let text = 'let previousAt = u32(max(object.morph.w, 0));\n    ';
  if (f.skinning)
    text += `var skinBefore = skin;
    if (previousAt > 0u) { skinBefore = ${weighted(joint => `previousMatrix(previousAt + ${joint} * 4u)`)}; }
    previousWorld = skinBefore * object.bind * vec4f(position, 1.0);
    `;
  else if (f.instancing || f.skinInstancing) {
    const row = f.skinInstancing ? PREVIOUS_ROW_3D.crowd : PREVIOUS_ROW_3D.instance;
    text += `var instanceBefore = mat4x4f(input.instance0, input.instance1, input.instance2, input.instance3);
    ${
      f.skinInstancing
        ? `var firstBefore = input.instanceAnimation;
    var secondBefore = input.instanceAnimation2;
    var lookBefore = input.instanceLook;
    `
        : ''
    }if (previousAt > 0u) {
        let row = previousAt + input.instanceIndex * ${row}u;
        instanceBefore = previousMatrix(row);${
          f.skinInstancing
            ? `
        firstBefore = previousData[row + 4u];
        secondBefore = previousData[row + 5u];
        lookBefore = previousData[row + 6u];`
            : ''
        }
    }
    previousWorld = object.bind * instanceBefore * ${
      f.skinInstancing ? `(${weighted(joint => `bakedJoint(${joint}, firstBefore, secondBefore, lookBefore)`)}) * ` : ''
    }vec4f(position, 1.0);
    `;
  } else text += 'previousWorld = object.bind * vec4f(position, 1.0);\n    ';
  if (f.customVertexWgsl !== undefined) {
    const own = previousHook3D(f.customVertexWgsl) !== undefined,
      uv = f.uv ? 'input.uv' : 'vec2f(0.0)',
      color = f.vertexColor ? 'input.color' : 'vec4f(1.0)';
    if (own)
      text += `previousCustom = material.custom;
    let customAt = u32(max(material.uvRow1.w, 0.0));
    if (customAt > 0u) { for (var i = 0u; i < 4u; i++) { previousCustom[i] = previousData[customAt + i]; } }
    `;
    text += `previousWorld = vec4f(customVertex${own ? 'Before' : ''}(previousWorld.xyz, position, normal, ${uv}, ${color}), 1.0);
    `;
  }
  return text;
}
const weighted = (of: (joint: string) => string): string =>
  ['x', 'y', 'z', 'w'].map(i => `input.weights.${i} * ${of('input.joints.' + i)}`).join(' + ');
/** Reads a matrix of the last frame. Goes with `previousDeclarations3D` where a draw has bones or instances. */
export const PREVIOUS_MATRIX_WGSL_3D = /* wgsl */ `
fn previousMatrix(at: u32) -> mat4x4f {
    return mat4x4f(previousData[at], previousData[at + 1u], previousData[at + 2u], previousData[at + 3u]);
}
`;
