// SPDX-License-Identifier: Apache-2.0
// GPU-side caches for the WebGL2 world3d renderer: linked programs, vertex
// arrays and buffers, textures, bone and morph data. Entries follow the CPU
// resources' version counters and are retired through their onDispose hooks,
// so the scene core never holds a WebGL object.
import { enableMassStreams3D } from './massWebGL23D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import { detailMip3D, detailTexture3D } from '../../rendering/world3d/detail3D.js';
import type { Attribute3D, Geometry3D } from '../../rendering/world3d/Geometry3D.js';
import { instanceStreamRevisions3D } from '../../rendering/world3d/Mesh3D.js';
import { wireIndices3D, wireRevision3D } from '../../rendering/world3d/wireIndices3D.js';
import type { InstancedMesh3D, Skeleton3D } from '../../rendering/world3d/Mesh3D.js';
import {
  type AnimationTexture3D,
  SkinnedInstancedMesh3D,
  drawnInstances3D
} from '../../rendering/world3d/AnimationTexture3D.js';
import { deviceSource3D, requireSameFaces3D } from './deviceSource3D.js';
import { textureRows3D, type TextureImage3D, type TextureStage3D } from './textureSlices3D.js';
import type { TextureStreamingSettings3D } from './textureStreaming3D.js';
import { streamBackendWebGL23D } from './streamUpload3D.js';
import { StreamedTexture3D } from '../../rendering/world3d/StreamedTexture3D.js';
import { TextureResidency3D, type TextureAllocation3D, type TextureReplacement3D } from './textureResidency3D.js';
import {
  Texture3D,
  RenderTarget3D,
  compressedChainLayout3D,
  halfFloatLevels3D,
  isBlockPixels3D,
  isHalfFloatPixels3D,
  isTexturePixels3D
} from '../../rendering/world3d/Texture3D.js';
import type { BlockFormat3D, BlockPixels3D } from '../../rendering/world3d/Texture3D.js';
import type { CubeTexture3D, TextureBase3D, TextureSource3D } from '../../rendering/world3d/Texture3D.js';
import type { TextureArray3D } from '../../rendering/world3d/TextureArray3D.js';
import { ATTRIBUTE_LOCATIONS_3D, TEXTURE_UNITS_3D } from './shaders3D.js';
import type { ShaderSources3D } from './shaders3D.js';

export interface Program3D {
  readonly id: number;
  readonly program: WebGLProgram;
  readonly uniforms: Readonly<Record<string, WebGLUniformLocation>>;
}
export interface ProgramRequest3D {
  readonly key: string;
  readonly sources: () => ShaderSources3D;
}
interface PendingProgram3D {
  readonly key: string;
  readonly program: WebGLProgram;
  readonly shaders: readonly WebGLShader[];
  result?: { readonly value: Program3D } | { readonly error: unknown };
}
export interface GeometryGpu3D {
  readonly vao: WebGLVertexArrayObject;
  indexType: number;
  indexed: boolean;
  morph:
    | {
        readonly texture: WebGLTexture;
        readonly width: number;
        readonly attributes: number;
        readonly vertexCount: number;
      }
    | undefined;
}
interface BufferEntry {
  buffer: WebGLBuffer;
  /** Attribute identity matters: a replacement can start at the same version. Version -1 means upload pending. */
  source: Attribute3D | undefined;
  version: number;
  byteLength: number;
}
interface VertexBufferEntry extends BufferEntry {
  source: Attribute3D;
  readonly dynamic: boolean;
  /** Count geometry attribute slots, including repeated use in a single VAO. */
  references: number;
}
interface GeometryEntry extends GeometryGpu3D {
  vao: WebGLVertexArrayObject;
  readonly buffers: Map<string, VertexBufferEntry>;
  bindingsDirty: boolean;
  instances?: Set<InstanceEntry>;
  /** For masses of instances, which point its instance streams for every draw. */
  mass?: WebGLVertexArrayObject;
  index: BufferEntry | undefined;
  wire: (BufferEntry & { count: number; type: number; vao: WebGLVertexArrayObject }) | undefined;
  layoutVersion: number;
  version: number;
  readonly unsubscribe: () => void;
}
interface InstanceBufferEntry {
  readonly buffer: WebGLBuffer;
  source: Float32Array | undefined;
  version: number;
  byteLength: number;
  uploadedCount: number;
}
interface InstanceEntry {
  vao: WebGLVertexArrayObject | undefined;
  owner: Set<InstanceEntry> | undefined;
  readonly matrices: InstanceBufferEntry;
  colors: InstanceBufferEntry | undefined;
  animation?: InstanceBufferEntry;
  lastFrame: number;
}
interface TextureEntry extends TextureAllocation3D {
  immutable?: boolean;
  texture: WebGLTexture;
  version: number;
  maxMip: number;
  minLod: number;
  width: number;
  height: number;
  readonly unsubscribe: () => void;
  /** Which `setLayer` calls the layers of an array include. */
  layers?: { revision: number; readonly versions: number[] };
}
interface BoneEntry {
  readonly texture: WebGLTexture;
  version: number;
  count: number;
  lastFrame: number;
}
export interface RenderTargetGpu3D {
  readonly framebuffer: WebGLFramebuffer;
  readonly color: WebGLTexture;
  depth: WebGLRenderbuffer | undefined;
  /** Depth attachment as a texture, for targets created with `depthTexture`. */
  depthTexture: WebGLTexture | undefined;
  version: number;
  readonly unsubscribe: () => void;
}

const ATTRIBUTE_NAMES = ['position', 'normal', 'uv', 'tangent', 'color', 'joints', 'weights', 'uv1'] as const;
const PRUNE_INTERVAL = 600;

function flippedRows(data: Uint8Array | Uint8ClampedArray, row: number): Uint8Array {
  const flipped = new Uint8Array(data.length);
  for (let at = 0; at < data.length; at += row) flipped.set(data.subarray(at, at + row), data.length - row - at);
  return flipped;
}

export class GpuResources3D {
  readonly #gl: WebGL2RenderingContext;
  readonly #owner: object;
  readonly residency: TextureResidency3D;
  readonly #programs = new Map<string, Program3D>();
  readonly #pendingPrograms = new Map<string, PendingProgram3D>();
  #programsRetired: 'lost' | 'disposed' | undefined;
  readonly #geometries = new Map<Geometry3D, GeometryEntry>();
  readonly #staticVertices = new Map<Attribute3D, VertexBufferEntry>();
  readonly #instances = new Map<InstancedMesh3D, InstanceEntry>();
  readonly #animations = new Map<AnimationTexture3D, WebGLTexture>();
  readonly #textures = new Map<Texture3D | CubeTexture3D | TextureArray3D, TextureEntry>();
  readonly #bones = new Map<Skeleton3D, BoneEntry>();
  readonly #targets = new Map<RenderTarget3D, RenderTargetGpu3D>();
  readonly #anisotropy: { readonly TEXTURE_MAX_ANISOTROPY_EXT: number } | null;
  readonly #maxAnisotropy: number;
  readonly #maxTextureSize: number;
  #floatTargets: boolean;
  #nextProgramId = 1;

  constructor(gl: WebGL2RenderingContext, owner: object, streaming: TextureStreamingSettings3D) {
    this.#gl = gl;
    this.#owner = owner;
    this.residency = new TextureResidency3D(
      owner,
      (texture, source) => this.prepareChain(texture, source),
      (texture, source) => this.stageTexture(texture, source, true),
      texture => this.releaseTexture(texture),
      streamBackendWebGL23D({
        gl,
        format: texture => this.compressedFormat(texture.format, texture.colorSpace === 'srgb'),
        maxEdge: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
        sample: texture => this.applySampler(gl.TEXTURE_2D, texture),
        replace: (texture, chain) => {
          const entry = this.#textures.get(texture)!;
          gl.deleteTexture(entry.texture);
          entry.texture = chain;
          // A new texture has the default clamp.
          entry.minLod = 0;
        }
      }),
      streaming
    );
    this.#anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    this.#maxAnisotropy = this.#anisotropy ? (gl.getParameter(0x84ff) as number) : 1;
    this.#maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.#floatTargets =
      gl.getExtension('EXT_color_buffer_float') !== null || gl.getExtension('EXT_color_buffer_half_float') !== null;
  }
  /**
   * True when half-float color targets can be rendered to: the context lists float color buffers, and no half-float
   * target has yet failed to complete on it.
   */
  get floatTargets(): boolean {
    return this.#floatTargets;
  }
  get counts(): { programs: number; geometries: number; textures: number } {
    return { programs: this.#programs.size, geometries: this.#geometries.size, textures: this.#textures.size };
  }

  // ---- programs ------------------------------------------------------------
  get hasPendingPrograms(): boolean {
    return this.#pendingPrograms.size > 0;
  }

  canUsePreparedAlternative(key: string, alternativeKey: string): boolean {
    // Preparation owns completion polling and publishes the linked program for the next draw.
    return this.#pendingPrograms.has(key) && this.#programs.has(alternativeKey);
  }

  program(key: string, sources: () => ShaderSources3D): Program3D {
    const cached = this.#programs.get(key);
    if (cached) return cached;
    return this.finishProgram(this.startProgram(key, sources), false);
  }

  async preparePrograms(requests: readonly ProgramRequest3D[]): Promise<void> {
    const gl = this.#gl;
    this.requireProgramContext();
    if (!requests.some(({ key }) => !this.#programs.has(key))) return;
    const completion = gl.getExtension('KHR_parallel_shader_compile')?.COMPLETION_STATUS_KHR;
    const pending = new Set<PendingProgram3D>();
    let failure: { error: unknown } | undefined;
    try {
      for (const { key, sources } of requests)
        if (!this.#programs.has(key)) pending.add(this.startProgram(key, sources));
    } catch (error) {
      // A later submission can fail after a shared program has already started.
      // Drain the submitted entries so all waiters see a terminal result.
      failure = { error };
    }
    while (pending.size) {
      // The extension reports completion even for lost contexts. Never finalize an old handle.
      this.requireProgramContext();
      for (const entry of pending) {
        if (!entry.result && completion !== undefined && !gl.getProgramParameter(entry.program, completion)) continue;
        try {
          this.finishProgram(entry, true);
        } catch (error) {
          failure ??= { error };
        }
        pending.delete(entry);
      }
      if (pending.size) await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    if (failure) throw failure.error;
  }

  private requireProgramContext(): void {
    if (this.#programsRetired === 'disposed') throw new World3DError('WORLD3D_DISPOSED', 'renderer');
    if (this.#programsRetired === 'lost' || this.#gl.isContextLost())
      throw new World3DError('WORLD3D_CONTEXT_LOST', 'program preparation');
  }

  private startProgram(key: string, sources: () => ShaderSources3D): PendingProgram3D {
    this.requireProgramContext();
    const existing = this.#pendingPrograms.get(key);
    if (existing) return existing;
    const gl = this.#gl;
    const { vertex, fragment } = sources();
    const shaders: WebGLShader[] = [];
    let program: WebGLProgram | null = null;
    try {
      for (const [type, source] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment]
      ] as const) {
        const shader = gl.createShader(type);
        if (!shader) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createShader');
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
      }
      program = gl.createProgram();
      if (!program) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createProgram');
      for (const shader of shaders) gl.attachShader(program, shader);
      gl.linkProgram(program);
      const entry = { key, program, shaders };
      this.#pendingPrograms.set(key, entry);
      return entry;
    } catch (error) {
      if (!gl.isContextLost()) {
        for (const shader of shaders) gl.deleteShader(shader);
        if (program) gl.deleteProgram(program);
      }
      throw error;
    }
  }

  private finishProgram(entry: PendingProgram3D, restoreProgram: boolean): Program3D {
    this.requireProgramContext();
    const cached = entry.result;
    if (cached) {
      if ('error' in cached) throw cached.error;
      return cached.value;
    }
    const gl = this.#gl;
    const { key, program, shaders } = entry;
    try {
      const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
      this.requireProgramContext();
      if (!linked) {
        // Shader logs are needed only when link validation has already failed.
        const log = [...shaders.map(shader => gl.getShaderInfoLog(shader)), gl.getProgramInfoLog(program)]
          .filter(Boolean)
          .join('\n');
        throw new World3DError('WORLD3D_SHADER_FAILED', key + '\n' + log);
      }
      const value = this.initializeProgram(program, restoreProgram);
      this.requireProgramContext();
      entry.result = { value };
      this.#programs.set(key, value);
      return value;
    } catch (error) {
      entry.result = { error };
      if (!gl.isContextLost()) gl.deleteProgram(program);
      throw error;
    } finally {
      this.#pendingPrograms.delete(key);
      if (!gl.isContextLost()) for (const shader of shaders) gl.deleteShader(shader);
    }
  }

  private initializeProgram(program: WebGLProgram, restoreProgram: boolean): Program3D {
    const gl = this.#gl;
    const uniforms: Record<string, WebGLUniformLocation> = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      if (!info) continue;
      const name = info.name.replace(/\[0\]$/, ''),
        location = gl.getUniformLocation(program, info.name);
      if (location) uniforms[name] = location;
    }
    const block = gl.getUniformBlockIndex(program, 'Frame');
    if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(program, block, 0);
    const samplers: Record<string, number> = {
      uMap: TEXTURE_UNITS_3D.map,
      uNormalMap: TEXTURE_UNITS_3D.normalMap,
      uMetallicRoughnessMap: TEXTURE_UNITS_3D.metallicRoughnessMap,
      uOcclusionMap: TEXTURE_UNITS_3D.occlusionMap,
      uEmissiveMap: TEXTURE_UNITS_3D.emissiveMap,
      uLightMap: TEXTURE_UNITS_3D.lightMap,
      uReflectionMap: TEXTURE_UNITS_3D.reflectionMap,
      uSceneDepth: TEXTURE_UNITS_3D.sceneDepth,
      uTiledLights: TEXTURE_UNITS_3D.tiledLights,
      uSplatWeights: TEXTURE_UNITS_3D.lightMap,
      uSplat0: TEXTURE_UNITS_3D.map,
      uSplat1: TEXTURE_UNITS_3D.emissiveMap,
      uSplat2: TEXTURE_UNITS_3D.occlusionMap,
      uSplat3: TEXTURE_UNITS_3D.metallicRoughnessMap,
      uEnvironment: TEXTURE_UNITS_3D.environment,
      uShadowMap: TEXTURE_UNITS_3D.shadow,
      uBoneTexture: TEXTURE_UNITS_3D.bones,
      uMorphTexture: TEXTURE_UNITS_3D.morph,
      uSceneColor: TEXTURE_UNITS_3D.sceneColor,
      customTexture0: TEXTURE_UNITS_3D.customTexture,
      customTexture1: TEXTURE_UNITS_3D.customTexture + 1,
      customTexture2: TEXTURE_UNITS_3D.customTexture + 2,
      customTexture3: TEXTURE_UNITS_3D.customTexture + 3
    };
    // Preparation runs between draws, so keep the program tracked by the renderer bound.
    const previous = restoreProgram ? (gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null) : undefined;
    gl.useProgram(program);
    try {
      for (const name in samplers) if (uniforms[name]) gl.uniform1i(uniforms[name]!, samplers[name]!);
    } finally {
      if (previous !== undefined && previous !== program && !gl.isContextLost()) gl.useProgram(previous);
    }
    return { id: this.#nextProgramId++, program, uniforms };
  }

  // ---- geometry ----------------------------------------------------------------
  /** Only sampled on demand. The per-frame counts path remains constant-time. */
  get geometryMemory() {
    let vertexBuffers = 0,
      vertexBytes = 0,
      indexBuffers = 0,
      indexBytes = 0,
      sharedVertexBytes = 0;
    for (const buffer of this.#staticVertices.values()) {
      if (buffer.byteLength < 0) continue;
      vertexBuffers++;
      vertexBytes += buffer.byteLength;
      sharedVertexBytes += (buffer.references - 1) * buffer.byteLength;
    }
    for (const entry of this.#geometries.values()) {
      for (const buffer of entry.buffers.values()) {
        if (!buffer.dynamic || buffer.byteLength < 0) continue;
        vertexBuffers++;
        vertexBytes += buffer.byteLength;
      }
      if (entry.index && entry.index.byteLength >= 0) {
        indexBuffers++;
        indexBytes += entry.index.byteLength;
      }
      if (entry.wire) {
        indexBuffers++;
        indexBytes += entry.wire.byteLength;
      }
    }
    return Object.freeze({
      vertexBuffers,
      vertexBytes,
      indexBuffers,
      indexBytes,
      sharedVertexBytes,
      totalBytes: vertexBytes + indexBytes
    });
  }
  private releaseVertex(entry: VertexBufferEntry): void {
    if (--entry.references !== 0) return;
    if (!entry.dynamic) this.#staticVertices.delete(entry.source);
    this.#gl.deleteBuffer(entry.buffer);
  }
  /** Attribute identity carries the revision. Equal views with independent touch() calls must stay independent. */
  private vertexBuffer(attribute: Attribute3D, previous: VertexBufferEntry | undefined): VertexBufferEntry {
    const dynamic = attribute.dynamic;
    if (previous?.source === attribute && previous.dynamic === dynamic) return previous;
    let next = dynamic ? undefined : this.#staticVertices.get(attribute);
    if (next) next.references++;
    else if (previous?.references === 1 && previous.dynamic === dynamic) {
      // Keep the existing allocation for a private replacement, including same-size bufferSubData updates.
      if (!dynamic) this.#staticVertices.delete(previous.source);
      previous.source = attribute;
      previous.version = -1;
      next = previous;
    } else {
      next = { buffer: this.buffer(), source: attribute, version: -1, byteLength: -1, dynamic, references: 1 };
    }
    if (previous && previous !== next) this.releaseVertex(previous);
    if (!dynamic) this.#staticVertices.set(attribute, next);
    return next;
  }
  private upload(target: number, entry: BufferEntry, attribute: Attribute3D): void {
    if (entry.source === attribute && entry.version === attribute.version) return;
    const gl = this.#gl,
      data = attribute.data;
    gl.bindBuffer(target, entry.buffer);
    if (entry.byteLength === data.byteLength) gl.bufferSubData(target, 0, data);
    else gl.bufferData(target, data, attribute.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    entry.byteLength = data.byteLength;
    entry.source = attribute;
    entry.version = attribute.version;
  }
  private glType(data: ArrayBufferView): number {
    const gl = this.#gl;
    return data instanceof Float32Array
      ? gl.FLOAT
      : data instanceof Uint16Array
        ? gl.UNSIGNED_SHORT
        : data instanceof Uint32Array
          ? gl.UNSIGNED_INT
          : data instanceof Uint8Array
            ? gl.UNSIGNED_BYTE
            : data instanceof Int16Array
              ? gl.SHORT
              : gl.BYTE;
  }
  private buffer(): WebGLBuffer {
    const buffer = this.#gl.createBuffer();
    if (!buffer) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createBuffer');
    return buffer;
  }
  /** Bind every known attribute of a geometry into the currently bound vertex array. */
  private bindAttributes(geometry: Geometry3D, entry: GeometryEntry): void {
    const gl = this.#gl;
    for (const name of ATTRIBUTE_NAMES) {
      const location = ATTRIBUTE_LOCATIONS_3D[name],
        attribute = geometry.getAttribute(name),
        buffer = entry.buffers.get(name);
      if (!attribute || !buffer) {
        gl.disableVertexAttribArray(location);
        continue;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer.buffer);
      gl.enableVertexAttribArray(location);
      if (name === 'joints') gl.vertexAttribIPointer(location, attribute.itemSize, this.glType(attribute.data), 0, 0);
      else
        gl.vertexAttribPointer(location, attribute.itemSize, this.glType(attribute.data), attribute.normalized, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, entry.index ? entry.index.buffer : null);
  }
  /** Create or refresh GPU buffers for a geometry and return its vertex array. */
  geometry(geometry: Geometry3D): GeometryGpu3D {
    const gl = this.#gl;
    let entry = this.#geometries.get(geometry);
    if (
      entry &&
      !entry.bindingsDirty &&
      entry.version === geometry.version &&
      entry.layoutVersion === geometry.layoutVersion
    ) {
      // Attribute data may still have changed through Attribute3D.touch().
      let stale = false;
      for (const [name, buffer] of entry.buffers) {
        const attribute = geometry.getAttribute(name);
        if (
          attribute !== buffer.source ||
          attribute.version !== buffer.version ||
          attribute.dynamic !== buffer.dynamic
        ) {
          stale = true;
          break;
        }
      }
      const index = geometry.index;
      if (!stale && (!entry.index || (entry.index.source === index && entry.index.version === index?.version)))
        return entry;
    }
    if (!entry) {
      const vao = gl.createVertexArray();
      if (!vao) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createVertexArray');
      const created: GeometryEntry = {
        vao,
        buffers: new Map(),
        bindingsDirty: true,
        index: undefined,
        wire: undefined,
        layoutVersion: -1,
        version: -1,
        indexType: gl.UNSIGNED_SHORT,
        indexed: false,
        morph: undefined,
        unsubscribe: geometry.onDispose(() => this.releaseGeometry(geometry))
      };
      this.#geometries.set(geometry, (entry = created));
    }
    const layoutChanged = entry.layoutVersion !== geometry.layoutVersion;
    let replacedVao = false;
    gl.bindVertexArray(null);
    for (const name of ATTRIBUTE_NAMES) {
      const attribute = geometry.getAttribute(name);
      const previous = entry.buffers.get(name);
      if (!attribute) {
        if (previous) {
          // Disabling a slot leaves its buffer attached. Retire the VAO when dropping any slots.
          if (!replacedVao) {
            const vao = gl.createVertexArray();
            if (!vao) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createVertexArray');
            gl.deleteVertexArray(entry.vao);
            entry.vao = vao;
            replacedVao = true;
          }
          this.releaseVertex(previous);
          entry.buffers.delete(name);
        }
        continue;
      }
      const buffer = this.vertexBuffer(attribute, previous);
      if (buffer !== previous) {
        // Changing the usage hint can replace a buffer without changing the geometry's layout.
        // Record ownership before upload so a failed write can be retried or released exactly once.
        entry.buffers.set(name, buffer);
        entry.bindingsDirty = true;
      }
      this.upload(gl.ARRAY_BUFFER, buffer, attribute);
    }
    const index = geometry.index;
    if (index) {
      entry.index ??= { buffer: this.buffer(), source: undefined, version: -1, byteLength: -1 };
      // Element buffers are vertex-array state: upload with the array bound.
      gl.bindVertexArray(entry.vao);
      this.upload(gl.ELEMENT_ARRAY_BUFFER, entry.index, index);
      entry.indexType = this.glType(index.data);
    } else if (entry.index) {
      gl.deleteBuffer(entry.index.buffer);
      entry.index = undefined;
    }
    entry.indexed = index !== undefined;
    if (layoutChanged || entry.bindingsDirty) {
      gl.bindVertexArray(entry.vao);
      this.bindAttributes(geometry, entry);
      if (layoutChanged) this.buildMorph(geometry, entry);
      this.releaseWire(entry);
      this.releaseInstanceArrays(entry);
      entry.bindingsDirty = false;
    }
    gl.bindVertexArray(null);
    entry.layoutVersion = geometry.layoutVersion;
    entry.version = geometry.version;
    return entry;
  }
  private buildMorph(geometry: Geometry3D, entry: GeometryEntry): void {
    const gl = this.#gl,
      targets = geometry.morphTargets;
    if (entry.morph) {
      gl.deleteTexture(entry.morph.texture);
      entry.morph = undefined;
    }
    if (targets.length === 0) return;
    const vertexCount = geometry.vertexCount,
      attributes = targets.some(target => target.normal) ? 2 : 1;
    const texels = targets.length * attributes * vertexCount;
    const width = Math.min(this.#maxTextureSize, Math.max(1, Math.ceil(Math.sqrt(texels)))),
      height = Math.ceil(texels / width);
    if (height > this.#maxTextureSize) throw new World3DError('WORLD3D_BUDGET', 'morph target data');
    const data = new Float32Array(width * height * 4);
    targets.forEach((target, t) => {
      [target.position, target.normal].slice(0, attributes).forEach((source, k) => {
        if (!source) return;
        const base = (t * attributes + k) * vertexCount * 4;
        for (let v = 0; v < vertexCount; v++) {
          data[base + v * 4] = source[v * 3]!;
          data[base + v * 4 + 1] = source[v * 3 + 1]!;
          data[base + v * 4 + 2] = source[v * 3 + 2]!;
        }
      });
    });
    const texture = this.dataTexture(width, height, data);
    entry.morph = { texture, width, attributes, vertexCount };
  }
  private dataTexture(width: number, height: number, data: Float32Array | null): WebGLTexture {
    const gl = this.#gl,
      texture = gl.createTexture();
    if (!texture) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createTexture');
    gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.morph);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }
  /** Vertex array whose element buffer lists every triangle edge, for wireframe drawing. */
  wireframe(geometry: Geometry3D): {
    vao: WebGLVertexArrayObject;
    buffer: WebGLBuffer;
    count: number;
    type: number;
  } {
    const entry = this.#geometries.get(geometry)!;
    // The revision both renderers read; it follows the index data as well as the geometry.
    const revision = wireRevision3D(geometry);
    if (entry.wire && entry.wire.version === revision) return entry.wire;
    const gl = this.#gl;
    const lines = wireIndices3D(geometry, geometry.vertexCount > 65535);
    this.releaseWire(entry);
    const buffer = this.buffer(),
      vao = gl.createVertexArray();
    if (!vao) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createVertexArray');
    // A dedicated vertex array keeps the geometry's own element binding untouched.
    gl.bindVertexArray(vao);
    this.bindAttributes(geometry, entry);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, lines, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const wire = {
      vao,
      buffer,
      source: undefined,
      version: revision,
      byteLength: lines.byteLength,
      count: lines.length,
      type: this.glType(lines)
    };
    entry.wire = wire;
    return wire;
  }
  /** The buffer the vertex arrays of a geometry take their indices from; null without an index. */
  indexBuffer(geometry: Geometry3D): WebGLBuffer | null {
    return this.#geometries.get(geometry)?.index?.buffer ?? null;
  }
  private releaseWire(entry: GeometryEntry): void {
    if (!entry.wire) return;
    this.#gl.deleteBuffer(entry.wire.buffer);
    this.#gl.deleteVertexArray(entry.wire.vao);
    entry.wire = undefined;
  }
  private releaseGeometry(geometry: Geometry3D): void {
    const entry = this.#geometries.get(geometry),
      gl = this.#gl;
    if (!entry) return;
    this.#geometries.delete(geometry);
    this.releaseInstanceArrays(entry);
    for (const buffer of entry.buffers.values()) this.releaseVertex(buffer);
    if (entry.index) gl.deleteBuffer(entry.index.buffer);
    this.releaseWire(entry);
    if (entry.morph) gl.deleteTexture(entry.morph.texture);
    gl.deleteVertexArray(entry.vao);
  }

  // ---- instancing ---------------------------------------------------------------
  /** Retire only VAOs referencing this layout. The independently versioned instance streams remain reusable. */
  private releaseInstanceArrays(base: GeometryEntry): void {
    if (base.mass) this.#gl.deleteVertexArray(base.mass);
    delete base.mass;
    if (!base.instances) return;
    for (const instance of base.instances) {
      if (instance.vao) this.#gl.deleteVertexArray(instance.vao);
      instance.vao = undefined;
      instance.owner = undefined;
    }
    base.instances.clear();
  }
  private instanceBuffer(): InstanceBufferEntry {
    return { buffer: this.buffer(), source: undefined, version: -1, byteLength: -1, uploadedCount: 0 };
  }

  private uploadInstances(
    entry: InstanceBufferEntry,
    source: Float32Array,
    width: number,
    count: number,
    version: number
  ): void {
    if (entry.source === source && entry.version === version && count <= entry.uploadedCount) return;
    const gl = this.#gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer);
    if (entry.byteLength !== source.byteLength) {
      gl.bufferData(gl.ARRAY_BUFFER, source, gl.DYNAMIC_DRAW);
      entry.byteLength = source.byteLength;
      entry.uploadedCount = source.length / width;
    } else {
      // A partial upload covers only the active prefix of this stream's revision.
      if (count > 0) gl.bufferSubData(gl.ARRAY_BUFFER, 0, source, 0, count * width);
      entry.uploadedCount = count;
    }
    entry.source = source;
    entry.version = version;
  }

  /** Vertex array of a geometry's attributes whose instance streams the draws of a mass set themselves. */
  massVertices(geometry: Geometry3D): WebGLVertexArrayObject {
    const gl = this.#gl,
      entry = this.#geometries.get(geometry)!;
    if (entry.mass) return entry.mass;
    const vao = gl.createVertexArray();
    if (!vao) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createVertexArray');
    gl.bindVertexArray(vao);
    this.bindAttributes(geometry, entry);
    enableMassStreams3D(gl);
    gl.bindVertexArray(null);
    return (entry.mass = vao);
  }

  /** Vertex array combining a geometry's attributes with per-instance transforms and colors. */
  instances(mesh: InstancedMesh3D, frame: number): WebGLVertexArrayObject {
    const gl = this.#gl,
      geometry = mesh.geometry;
    this.geometry(geometry);
    const base = this.#geometries.get(geometry)!;
    const owner = (base.instances ??= new Set());
    let entry = this.#instances.get(mesh);
    if (!entry) {
      entry = {
        vao: undefined,
        owner: undefined,
        matrices: this.instanceBuffer(),
        colors: undefined,
        lastFrame: frame
      };
      this.#instances.set(mesh, entry);
    }
    entry.lastFrame = frame;
    const crowd = mesh instanceof SkinnedInstancedMesh3D ? mesh : undefined;
    const matrices = crowd?.drawMatrices ?? mesh.instanceMatrices;
    const colors = crowd ? crowd.drawColors : mesh.instanceColors;
    // The draw submits the same number, which no stream assigned to the mesh is too short for.
    const count = drawnInstances3D(mesh);
    const animated = crowd?.drawAnimation;
    const rebind =
      entry.owner !== owner ||
      Boolean(colors) !== Boolean(entry.colors?.source) ||
      (animated !== undefined && !entry.animation);
    const revisions = crowd ? undefined : instanceStreamRevisions3D(mesh);
    // Crowd compaction can repack all three streams when a view changes.
    const matrixVersion = revisions?.matrices ?? mesh.instanceVersion;
    const colorVersion = revisions?.colors ?? mesh.instanceVersion;
    this.uploadInstances(entry.matrices, matrices, 16, count, matrixVersion);
    if (colors) {
      entry.colors ??= this.instanceBuffer();
      this.uploadInstances(entry.colors, colors, mesh.instanceColorSize, count, colorVersion);
    } else if (entry.colors) entry.colors.source = undefined;
    if (animated) {
      entry.animation ??= this.instanceBuffer();
      this.uploadInstances(entry.animation, animated, 12, count, mesh.instanceVersion);
    }
    if (!entry.vao || entry.owner !== owner) {
      const vao = gl.createVertexArray();
      if (!vao) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createVertexArray');
      if (entry.vao) gl.deleteVertexArray(entry.vao);
      entry.owner?.delete(entry);
      entry.vao = vao;
      entry.owner = owner;
      owner.add(entry);
    }
    if (rebind) {
      gl.bindVertexArray(entry.vao);
      this.bindAttributes(geometry, base);
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.matrices.buffer);
      for (let column = 0; column < 4; column++) {
        const location = ATTRIBUTE_LOCATIONS_3D.instanceMatrix + column;
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 64, column * 16);
        gl.vertexAttribDivisor(location, 1);
      }
      if (entry.colors?.source) {
        gl.bindBuffer(gl.ARRAY_BUFFER, entry.colors.buffer);
        gl.enableVertexAttribArray(ATTRIBUTE_LOCATIONS_3D.instanceColor);
        gl.vertexAttribPointer(ATTRIBUTE_LOCATIONS_3D.instanceColor, mesh.instanceColorSize, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(ATTRIBUTE_LOCATIONS_3D.instanceColor, 1);
      } else if (entry.colors) gl.disableVertexAttribArray(ATTRIBUTE_LOCATIONS_3D.instanceColor);
      if (entry.animation) {
        gl.bindBuffer(gl.ARRAY_BUFFER, entry.animation.buffer);
        for (let part = 0; part < 3; part++) {
          gl.enableVertexAttribArray(ATTRIBUTE_LOCATIONS_3D.instanceAnimation + part);
          gl.vertexAttribPointer(ATTRIBUTE_LOCATIONS_3D.instanceAnimation + part, 4, gl.FLOAT, false, 48, part * 16);
          gl.vertexAttribDivisor(ATTRIBUTE_LOCATIONS_3D.instanceAnimation + part, 1);
        }
      }
      gl.bindVertexArray(null);
    }
    return entry.vao;
  }

  // ---- skinning ------------------------------------------------------------------
  /** Float texture holding one 4x4 matrix per row (four RGBA texels). */
  bones(skeleton: Skeleton3D, frame: number): WebGLTexture {
    const gl = this.#gl,
      count = skeleton.bones.length;
    let entry = this.#bones.get(skeleton);
    if (!entry || entry.count !== count) {
      if (entry) gl.deleteTexture(entry.texture);
      this.#bones.set(
        skeleton,
        (entry = { texture: this.dataTexture(4, Math.max(count, 1), null), version: -1, count, lastFrame: frame })
      );
    }
    entry.lastFrame = frame;
    if (entry.version !== skeleton.version && count > 0) {
      gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.bones);
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      // Row order here is data, not an image: never let an earlier image upload's flip apply.
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, count, gl.RGBA, gl.FLOAT, skeleton.boneMatrices);
      entry.version = skeleton.version;
    }
    return entry.texture;
  }

  /** Float texture holding every baked frame: four texels per bone matrix, wrapped into rows of 2048. */
  animations(source: AnimationTexture3D): WebGLTexture {
    let texture = this.#animations.get(source);
    if (!texture) {
      const width = 2048,
        height = Math.max(1, Math.ceil(source.data.length / 4 / width));
      let data = source.data;
      if (data.length !== width * height * 4) {
        data = new Float32Array(width * height * 4);
        data.set(source.data);
      }
      texture = this.dataTexture(width, height, data);
      this.#animations.set(source, texture);
      const gl = this.#gl,
        created = texture;
      source.onDispose(() => {
        if (this.#animations.get(source) === created) {
          gl.deleteTexture(created);
          this.#animations.delete(source);
        }
      });
    }
    return texture;
  }

  // ---- textures ----------------------------------------------------------------------
  private applySampler(target: number, texture: TextureBase3D): void {
    const gl = this.#gl;
    const wrap = (mode: string): number =>
      mode === 'clamp' ? gl.CLAMP_TO_EDGE : mode === 'mirror' ? gl.MIRRORED_REPEAT : gl.REPEAT;
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap(texture.wrapS));
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap(texture.wrapT));
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, texture.magFilter === 'nearest' ? gl.NEAREST : gl.LINEAR);
    const min = texture.mipmaps
      ? texture.minFilter === 'nearest'
        ? gl.NEAREST_MIPMAP_LINEAR
        : gl.LINEAR_MIPMAP_LINEAR
      : texture.minFilter === 'nearest'
        ? gl.NEAREST
        : gl.LINEAR;
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min);
    if (this.#anisotropy && texture.anisotropy > 1) {
      gl.texParameterf(
        target,
        this.#anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(texture.anisotropy, this.#maxAnisotropy)
      );
    }
  }
  private image(target: number, source: TextureSource3D, internalFormat: number): [number, number] {
    const gl = this.#gl;
    if (isHalfFloatPixels3D(source)) {
      halfFloatLevels3D(source).forEach((data, level) => {
        const width = Math.max(1, source.width >> level),
          height = Math.max(1, source.height >> level);
        gl.texImage2D(target, level, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, data);
      });
      return [source.width, source.height];
    }
    if (isTexturePixels3D(source)) {
      gl.texImage2D(target, 0, internalFormat, source.width, source.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, source.data);
      return [source.width, source.height];
    }
    gl.texImage2D(target, 0, internalFormat, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    const size = source as {
      width?: number;
      height?: number;
      videoWidth?: number;
      videoHeight?: number;
      naturalWidth?: number;
      naturalHeight?: number;
    };
    return [
      size.videoWidth ?? size.naturalWidth ?? size.width ?? 1,
      size.videoHeight ?? size.naturalHeight ?? size.height ?? 1
    ];
  }
  private releaseTexture(texture: Texture3D | CubeTexture3D | TextureArray3D): void {
    const entry = this.#textures.get(texture);
    if (!entry) return;
    this.#textures.delete(texture);
    entry.unsubscribe();
    if (texture instanceof Texture3D) this.residency.release(texture, entry);
    this.#gl.deleteTexture(entry.texture);
  }
  private prepareChain(texture: Texture3D, source: BlockPixels3D): TextureReplacement3D {
    const gl = this.#gl;
    const entry = this.#textures.get(texture)!;
    const handle = gl.createTexture();
    if (!handle) throw new World3DError('WORLD3D_RESOURCE_FAILED', 'compressed texture replacement');
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, handle);
      this.compressedImage(source, texture.colorSpace === 'srgb');
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, source.levels.length - 1);
      this.applySampler(gl.TEXTURE_2D, texture);
      // Capture upload errors before another draw or an external reader can consume them.
      if (gl.getError() !== gl.NO_ERROR) throw new World3DError('WORLD3D_RESOURCE_FAILED', 'compressed texture upload');
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!fence) throw new World3DError('WORLD3D_RESOURCE_FAILED', 'texture upload fence');
      return {
        poll() {
          const status = gl.clientWaitSync(fence, 0, 0);
          if (status === gl.TIMEOUT_EXPIRED) return 'pending';
          const completed = status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED;
          return completed && !gl.isContextLost() ? 'ready' : 'failed';
        },
        finish(commit) {
          gl.deleteSync(fence);
          const previous = entry.texture;
          if (commit) {
            entry.texture = handle;
            entry.minLod = 0;
          }
          // Deletes are ordered after the draws submitted with the previous handle.
          gl.deleteTexture(commit ? previous : handle);
        }
      };
    } catch (cause) {
      gl.deleteTexture(handle);
      throw cause;
    }
  }
  /** Fill an immutable candidate without exposing its binding or unpack state to the next draw. */
  stageTexture(texture: Texture3D, image: TextureImage3D, replacement: boolean): TextureStage3D {
    const gl = this.#gl,
      target = gl.TEXTURE_2D,
      rows = textureRows3D(image, false, texture.flipY),
      srgb = texture.colorSpace === 'srgb',
      blocks = isBlockPixels3D(image),
      half = isHalfFloatPixels3D(image),
      generate = !blocks && !half && texture.mipmaps,
      maxMip = generate ? Math.floor(Math.log2(Math.max(image.width, image.height))) : rows.levels - 1,
      format = blocks
        ? this.compressedFormat(image.format, srgb)
        : half
          ? gl.RGBA16F
          : srgb
            ? gl.SRGB8_ALPHA8
            : gl.RGBA8;
    if (format === undefined) throw new World3DError('WORLD3D_RESOURCE_FAILED', 'unsupported compressed texture');
    if (Math.max(rows.width, rows.height) > this.#maxTextureSize)
      throw new World3DError('WORLD3D_BUDGET', 'texture size');
    let handle: WebGLTexture | null = null,
      fence: WebGLSync | null = null;
    return {
      width: rows.width,
      height: rows.height,
      advance: (bytes, until) => {
        const previous = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null,
          flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL) as boolean,
          premultiply = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL) as boolean,
          alignment = gl.getParameter(gl.UNPACK_ALIGNMENT) as number;
        try {
          if (!handle) {
            handle = gl.createTexture();
            if (!handle) throw new World3DError('WORLD3D_RESOURCE_FAILED', 'texture storage');
            gl.bindTexture(target, handle);
            gl.texStorage2D(target, maxMip + 1, format, rows.width, rows.height);
            gl.texParameteri(target, gl.TEXTURE_MAX_LEVEL, maxMip);
            this.applySampler(target, texture);
          } else gl.bindTexture(target, handle);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
          const sent = rows.write(bytes, until, ({ level, top, width, height, data }) => {
            if (blocks) gl.compressedTexSubImage2D(target, level, 0, top, width, height, format, data);
            else
              gl.texSubImage2D(
                target,
                level,
                0,
                top,
                width,
                height,
                gl.RGBA,
                half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
                data
              );
          });
          if (rows.done && generate) gl.generateMipmap(target);
          if (gl.getError() !== gl.NO_ERROR) throw new World3DError('WORLD3D_RESOURCE_FAILED', 'texture upload');
          if (rows.done) {
            fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
            if (!fence) throw new World3DError('WORLD3D_RESOURCE_FAILED', 'texture upload fence');
            gl.flush();
          }
          return sent;
        } finally {
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, alignment);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
          gl.bindTexture(target, previous);
        }
      },
      poll: () => {
        if (!fence) return 'writing';
        const status = gl.clientWaitSync(fence, 0, 0);
        if (status === gl.TIMEOUT_EXPIRED) return 'pending';
        return !gl.isContextLost() && (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED)
          ? 'ready'
          : 'failed';
      },
      finish: commit => {
        if (fence) gl.deleteSync(fence);
        if (!commit) {
          if (handle) gl.deleteTexture(handle);
          return;
        }
        if (!replacement) this.releaseTexture(texture);
        const entry = this.textureEntry(texture, handle!);
        if (replacement) gl.deleteTexture(entry.texture);
        entry.texture = handle!;
        entry.immutable = true;
        entry.minLod = 0;
        if (!replacement) {
          entry.width = rows.width;
          entry.height = rows.height;
          entry.maxMip = maxMip;
          entry.version = texture.version;
          this.residency.register(texture, entry, rows.width, rows.height, maxMip + 1, image);
        }
      }
    };
  }

  cached(texture: Texture3D): boolean {
    return this.#textures.get(texture)?.version === texture.version;
  }

  private textureEntry(texture: Texture3D | CubeTexture3D | TextureArray3D, prepared?: WebGLTexture): TextureEntry {
    let entry = this.#textures.get(texture);
    if (!entry) {
      const handle = prepared ?? this.#gl.createTexture();
      if (!handle) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createTexture');
      const created: TextureEntry = {
        texture: handle,
        version: -1,
        maxMip: 0,
        minLod: 0,
        bytes: 0,
        firstMip: 0,
        revision: 0,
        width: 1,
        height: 1,
        unsubscribe: texture.onDispose(() => this.releaseTexture(texture))
      };
      this.#textures.set(texture, (entry = created));
    }
    return entry;
  }
  /**
   * The target the renderer is drawing into, if any. A material that reads it reads transparent black instead, as
   * sampling an attachment of the framebuffer being drawn is a feedback loop WebGL2 refuses to draw.
   */
  drawing: RenderTarget3D | undefined;
  #clear: WebGLTexture | undefined;
  /** A 1x1 transparent black texture, made on first use, standing in for a target that is being drawn into. */
  private clearTexture(): WebGLTexture {
    if (this.#clear) return this.#clear;
    const gl = this.#gl,
      texture = gl.createTexture();
    if (!texture) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createTexture');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return (this.#clear = texture);
  }
  adaptiveMaps = false;
  /** Bind a 2D texture to a unit, uploading new content first when its version changed. */
  bindTexture(unit: number, texture: Texture3D): void {
    const gl = this.#gl;
    if (texture.source instanceof RenderTarget3D) {
      // A target's texture samples the framebuffer color attachment directly, unless that framebuffer is being drawn.
      const color = texture.source === this.drawing ? undefined : this.target(texture.source).color;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, color ?? this.clearTexture());
      return;
    }
    let entry = this.textureEntry(texture);
    if (
      (entry.immutable || texture instanceof StreamedTexture3D) &&
      entry.version > 0 &&
      entry.version !== texture.version
    ) {
      // The storage of a staged or streamed chain is fixed in size and cannot take the small levels again.
      this.releaseTexture(texture);
      entry = this.textureEntry(texture);
    }
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, entry.texture);
    if (entry.version !== texture.version) this.uploadTexture(texture, entry);
    const minLod =
      texture instanceof StreamedTexture3D
        ? (entry.fade ?? 0)
        : this.adaptiveMaps && detailTexture3D(texture)
          ? Math.max(0, detailMip3D(this.#owner, entry.width, entry.height, entry.maxMip) - entry.firstMip)
          : 0;
    if (entry.minLod !== minLod) {
      // A clamp changes only the renderer's own texture. Restore WebGL's default before a full-detail draw.
      gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MIN_LOD, minLod || -1000);
      entry.minLod = minLod;
    }
  }
  private uploadTexture(texture: Texture3D, entry: TextureEntry): void {
    const gl = this.#gl;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, texture.flipY);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const srgb = texture.colorSpace === 'srgb',
      source = deviceSource3D(
        texture.source,
        format => this.compressedFormat(format, srgb) !== undefined,
        texture instanceof StreamedTexture3D
      );
    if (isBlockPixels3D(source)) {
      this.compressedImage(source, texture.colorSpace === 'srgb');
      // Sampling must stay inside the stored chain: no further levels can be generated.
      entry.width = source.width;
      entry.height = source.height;
      entry.maxMip = source.levels.length - 1;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, entry.maxMip);
    } else if (isHalfFloatPixels3D(source)) {
      [entry.width, entry.height] = this.image(gl.TEXTURE_2D, source, gl.RGBA16F);
      entry.maxMip = source.mips?.length ?? 0;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, entry.maxMip);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 1000);
      [entry.width, entry.height] = this.image(
        gl.TEXTURE_2D,
        source,
        texture.colorSpace === 'srgb' ? gl.SRGB8_ALPHA8 : gl.RGBA8
      );
      entry.maxMip = texture.mipmaps ? Math.floor(Math.log2(Math.max(entry.width, entry.height))) : 0;
      if (texture.mipmaps) gl.generateMipmap(gl.TEXTURE_2D);
    }
    this.applySampler(gl.TEXTURE_2D, texture);
    // The flip belongs to this upload only; leave the context as every other upload expects it.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    entry.version = texture.version;
    this.residency.register(texture, entry, entry.width, entry.height, entry.maxMip + 1);
  }
  /** Internal format for a compressed format on this context, or undefined when its extension is missing. */
  compressedFormat(format: BlockFormat3D, srgb: boolean): number | undefined {
    const gl = this.#gl;
    // Enumerants are fixed by the extension specifications; the extension only has to be enabled.
    const table: Record<BlockFormat3D, [string[], number, number?]> = {
      'bc1': [['WEBGL_compressed_texture_s3tc', 'WEBGL_compressed_texture_s3tc_srgb'], 0x83f1, 0x8c4d],
      'bc3': [['WEBGL_compressed_texture_s3tc', 'WEBGL_compressed_texture_s3tc_srgb'], 0x83f3, 0x8c4f],
      'bc7': [['EXT_texture_compression_bptc'], 0x8e8c, 0x8e8d],
      'etc2-rgb8': [['WEBGL_compressed_texture_etc'], 0x9274, 0x9275],
      'etc2-rgba8': [['WEBGL_compressed_texture_etc'], 0x9278, 0x9279],
      'astc-4x4': [['WEBGL_compressed_texture_astc'], 0x93b0, 0x93d0],
      'bc5': [['EXT_texture_compression_rgtc'], 0x8dbd],
      'bc6h': [['EXT_texture_compression_bptc'], 0x8e8f]
    };
    const entry = table[format];
    if (!entry || (srgb && entry[2] === undefined)) return undefined;
    const needed = entry[0].length === 2 ? [entry[0][srgb ? 1 : 0]!] : entry[0];
    for (const name of needed) if (!gl.getExtension(name)) return undefined;
    return srgb ? entry[2] : entry[1];
  }
  private compressedImage(source: BlockPixels3D, srgb: boolean, target: number = this.#gl.TEXTURE_2D): void {
    const gl = this.#gl,
      internal = this.compressedFormat(source.format, srgb);
    if (internal === undefined)
      throw new World3DError(
        'WORLD3D_RESOURCE_FAILED',
        'compressed format ' + source.format + ' is not supported by this device'
      );
    // WebGL2 takes each level at its own size; the layout is the one WebGPU rounds to whole blocks.
    const layout = compressedChainLayout3D(source, false);
    source.levels.forEach((level, index) => {
      const { uploadWidth, uploadHeight } = layout.levels[index]!;
      gl.compressedTexImage2D(target, index, internal, uploadWidth, uploadHeight, 0, level);
    });
  }
  readonly #whites = new Map<number, WebGLTexture>();
  /** Bind what a custom shader reads in place of a texture that was disposed of. */
  bindWhite(unit: number, array: boolean): void {
    const gl = this.#gl,
      target = array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
    gl.activeTexture(gl.TEXTURE0 + unit);
    const known = this.#whites.get(target);
    gl.bindTexture(target, known ?? null);
    if (known) return;
    const texture = gl.createTexture();
    if (!texture) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createTexture');
    this.#whites.set(target, texture);
    gl.bindTexture(target, texture);
    // One level is all there is, so sampling needs no mipmap filter.
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    const pixel = new Uint8Array(4).fill(255);
    if (array) gl.texImage3D(target, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    else gl.texImage2D(target, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  }
  /** Bind a texture array to a unit, uploading first what is new: all of it, or the layers that were replaced. */
  bindTextureArray(unit: number, texture: TextureArray3D): void {
    const gl = this.#gl,
      target = gl.TEXTURE_2D_ARRAY,
      { layers } = texture,
      first = layers[0]!,
      packed = isBlockPixels3D(first),
      entry = this.textureEntry(texture);
    gl.activeTexture(gl.TEXTURE0 + unit);
    const known = entry.version === texture.version ? entry.layers : undefined;
    if (known) {
      gl.bindTexture(target, entry.texture);
      if (known.revision === texture.revision) return;
    } else {
      // The storage of an array is fixed once made, so another version of it is another texture.
      if (entry.layers) {
        const handle = gl.createTexture();
        if (!handle) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createTexture');
        gl.deleteTexture(entry.texture);
        entry.texture = handle;
      }
      gl.bindTexture(target, entry.texture);
      const srgb = texture.colorSpace === 'srgb',
        format = packed ? this.compressedFormat(first.format, srgb) : srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8;
      if (format === undefined)
        throw new World3DError(
          'WORLD3D_RESOURCE_FAILED',
          'compressed format ' + (first as BlockPixels3D).format + ' is not supported by this device'
        );
      entry.width = texture.width;
      entry.height = texture.height;
      entry.maxMip = packed
        ? first.levels.length - 1
        : texture.mipmaps
          ? Math.floor(Math.log2(Math.max(texture.width, texture.height)))
          : 0;
      gl.texStorage3D(target, entry.maxMip + 1, format, texture.width, texture.height, layers.length);
      this.applySampler(target, texture);
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const versions = known?.versions ?? [];
    for (let layer = 0; layer < layers.length; layer++) {
      const version = texture.layerVersion(layer);
      if (versions[layer] === version) continue;
      versions[layer] = version;
      this.arrayLayer(texture, layer);
    }
    if (!packed && entry.maxMip > 0) gl.generateMipmap(target);
    entry.version = texture.version;
    entry.layers = { revision: texture.revision, versions };
  }
  private arrayLayer(texture: TextureArray3D, layer: number): void {
    const gl = this.#gl,
      target = gl.TEXTURE_2D_ARRAY,
      source = texture.layers[layer]!;
    if (isBlockPixels3D(source)) {
      const format = this.compressedFormat(source.format, texture.colorSpace === 'srgb')!,
        layout = compressedChainLayout3D(source, false);
      source.levels.forEach((level, index) => {
        const { uploadWidth, uploadHeight } = layout.levels[index]!;
        gl.compressedTexSubImage3D(target, index, 0, 0, layer, uploadWidth, uploadHeight, 1, format, level);
      });
      return;
    }
    const { width, height } = texture;
    if (isTexturePixels3D(source)) {
      // WebGL2 turns no pixels over on their way into a layer.
      const data = texture.flipY ? flippedRows(source.data, width * 4) : source.data;
      gl.texSubImage3D(target, 0, 0, 0, layer, width, height, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return;
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, texture.flipY);
    gl.texSubImage3D(
      target,
      0,
      0,
      0,
      layer,
      width,
      height,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      source as Exclude<TexImageSource, VideoFrame>
    );
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }
  /** Bind a cube texture and return its highest mip level (used as a roughness scale). */
  bindCube(unit: number, texture: CubeTexture3D): number {
    const gl = this.#gl,
      entry = this.textureEntry(texture);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, entry.texture);
    if (entry.version === texture.version) return entry.maxMip;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const faces = texture.faces.map(face =>
        deviceSource3D(face, format => this.compressedFormat(format, false) !== undefined)
      ),
      first = faces[0];
    if (faces.every(isHalfFloatPixels3D)) {
      requireSameFaces3D(faces).forEach((face, i) => this.image(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, face, gl.RGBA16F));
      entry.maxMip = faces[0]!.mips?.length ?? 0;
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAX_LEVEL, entry.maxMip);
      this.applySampler(gl.TEXTURE_CUBE_MAP, texture);
      entry.version = texture.version;
      return entry.maxMip;
    }
    if (isBlockPixels3D(first)) {
      // Faces of one compressed format, as a KTX2 cube map holds them: every stored level is uploaded, none made.
      requireSameFaces3D(faces.filter(isBlockPixels3D)).forEach((face, i) =>
        this.compressedImage(face, texture.colorSpace === 'srgb', gl.TEXTURE_CUBE_MAP_POSITIVE_X + i)
      );
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAX_LEVEL, first.levels.length - 1);
      this.applySampler(gl.TEXTURE_CUBE_MAP, texture);
      entry.maxMip = first.levels.length - 1;
      entry.version = texture.version;
      return entry.maxMip;
    }
    let size = 1;
    faces.forEach((face, i) => {
      size = Math.max(
        ...this.image(
          gl.TEXTURE_CUBE_MAP_POSITIVE_X + i,
          face,
          texture.colorSpace === 'srgb' ? gl.SRGB8_ALPHA8 : gl.RGBA8
        )
      );
    });
    if (texture.mipmaps) gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    this.applySampler(gl.TEXTURE_CUBE_MAP, texture);
    entry.maxMip = texture.mipmaps ? Math.floor(Math.log2(size)) : 0;
    entry.version = texture.version;
    return entry.maxMip;
  }

  // ---- render targets -----------------------------------------------------------------
  /** Create or resize the framebuffer of a render target. */
  target(target: RenderTarget3D, encodedCanvasOutput = false): RenderTargetGpu3D {
    const gl = this.#gl;
    if (target.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'render target');
    let entry = this.#targets.get(target);
    if (entry && entry.version === target.version) return entry;
    if (target.width > this.#maxTextureSize || target.height > this.#maxTextureSize)
      throw new World3DError('WORLD3D_BUDGET', 'render target size');
    const isNew = !entry;
    if (!entry) {
      const framebuffer = gl.createFramebuffer(),
        color = gl.createTexture();
      if (!framebuffer || !color) {
        if (framebuffer) gl.deleteFramebuffer(framebuffer);
        if (color) gl.deleteTexture(color);
        throw new World3DError('WORLD3D_CONTEXT_LOST', 'createFramebuffer');
      }
      entry = {
        framebuffer,
        color,
        depth: undefined,
        depthTexture: undefined,
        version: -1,
        unsubscribe: target.onDispose(() => this.releaseTarget(target))
      };
      this.#targets.set(target, entry);
    }
    // A sampled target can allocate here while a different target is being drawn.
    // Keep the current texture unit and preserve both the draw target and its bindings.
    const previousDraw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const previousTexture = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    const previousDepth = gl.getParameter(gl.RENDERBUFFER_BINDING) as WebGLRenderbuffer | null;
    const color = entry.color;
    // Mutable storage lets setSize() reallocate the same texture object.
    const storeColor = (half: boolean): void => {
      gl.bindTexture(gl.TEXTURE_2D, color);
      if (half)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, target.width, target.height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          encodedCanvasOutput ? gl.RGBA8 : gl.SRGB8_ALPHA8,
          target.width,
          target.height,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          null
        );
    };
    try {
      const half = target.format === 'rgba16f' && this.#floatTargets;
      storeColor(half);
      this.applySampler(gl.TEXTURE_2D, target.texture);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, entry.framebuffer);
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, entry.color, 0);
      if (target.depthTexture) {
        entry.depthTexture ??= gl.createTexture() ?? undefined;
        if (!entry.depthTexture) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createTexture');
        gl.bindTexture(gl.TEXTURE_2D, entry.depthTexture);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.DEPTH_COMPONENT24,
          target.width,
          target.height,
          0,
          gl.DEPTH_COMPONENT,
          gl.UNSIGNED_INT,
          null
        );
        // Depth textures cannot be filtered; they are read texel by texel.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, entry.depthTexture, 0);
      } else if (target.depth) {
        entry.depth ??= gl.createRenderbuffer() ?? undefined;
        if (!entry.depth) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createRenderbuffer');
        gl.bindRenderbuffer(gl.RENDERBUFFER, entry.depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, target.width, target.height);
        gl.framebufferRenderbuffer(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, entry.depth);
      }
      let complete = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      if (!complete && half && !gl.isContextLost()) {
        // A context can list float color buffers and still refuse to draw this one. Its half-float targets are then
        // drawn in 8 bits, as on a context without the extension, this one and every one after it.
        this.#floatTargets = false;
        storeColor(false);
        complete = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      }
      if (!complete && !gl.isContextLost()) {
        throw new World3DError('WORLD3D_RESOURCE_FAILED', 'render target is incomplete');
      }
      entry.version = target.version;
      return entry;
    } catch (error) {
      if (isNew) {
        entry.unsubscribe();
        this.releaseTarget(target);
      }
      throw error;
    } finally {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, previousDraw);
      gl.bindTexture(gl.TEXTURE_2D, previousTexture);
      gl.bindRenderbuffer(gl.RENDERBUFFER, previousDepth);
    }
  }
  private releaseTarget(target: RenderTarget3D): void {
    const entry = this.#targets.get(target),
      gl = this.#gl;
    if (!entry) return;
    this.#targets.delete(target);
    gl.deleteFramebuffer(entry.framebuffer);
    gl.deleteTexture(entry.color);
    if (entry.depth) gl.deleteRenderbuffer(entry.depth);
    if (entry.depthTexture) gl.deleteTexture(entry.depthTexture);
  }

  // ---- lifetime -----------------------------------------------------------------------
  /** Retire per-mesh and per-skeleton data that has not been drawn recently. */
  prune(frame: number): void {
    if (frame % PRUNE_INTERVAL !== 0) return;
    const gl = this.#gl;
    for (const [mesh, entry] of this.#instances) {
      if (frame - entry.lastFrame < PRUNE_INTERVAL) continue;
      gl.deleteBuffer(entry.matrices.buffer);
      if (entry.colors) gl.deleteBuffer(entry.colors.buffer);
      if (entry.animation) gl.deleteBuffer(entry.animation.buffer);
      if (entry.vao) gl.deleteVertexArray(entry.vao);
      entry.owner?.delete(entry);
      this.#instances.delete(mesh);
    }
    for (const [skeleton, entry] of this.#bones) {
      if (frame - entry.lastFrame < PRUNE_INTERVAL) continue;
      gl.deleteTexture(entry.texture);
      this.#bones.delete(skeleton);
    }
  }
  /** Forget every GPU handle without deleting it; used after the context was lost. */
  reset(): void {
    this.#programsRetired = 'lost';
    this.residency.clear(true);
    this.#pendingPrograms.clear();
    this.#clear = undefined;
    this.#whites.clear();
    this.drawing = undefined;
    for (const entry of this.#geometries.values()) entry.unsubscribe();
    for (const entry of this.#textures.values()) entry.unsubscribe();
    for (const entry of this.#targets.values()) entry.unsubscribe();
    this.#programs.clear();
    this.#geometries.clear();
    this.#staticVertices.clear();
    this.#instances.clear();
    this.#textures.clear();
    this.#bones.clear();
    this.#targets.clear();
    this.#animations.clear();
  }
  /** Delete every GPU object owned by this cache. */
  dispose(): void {
    const gl = this.#gl;
    this.#programsRetired = 'disposed';
    this.residency.clear(false);
    for (const { program, shaders } of this.#pendingPrograms.values()) {
      for (const shader of shaders) gl.deleteShader(shader);
      gl.deleteProgram(program);
    }
    this.#pendingPrograms.clear();
    for (const geometry of [...this.#geometries.keys()]) {
      this.#geometries.get(geometry)!.unsubscribe();
      this.releaseGeometry(geometry);
    }
    for (const entry of this.#textures.values()) {
      entry.unsubscribe();
      gl.deleteTexture(entry.texture);
    }
    for (const entry of this.#instances.values()) {
      gl.deleteBuffer(entry.matrices.buffer);
      if (entry.colors) gl.deleteBuffer(entry.colors.buffer);
      if (entry.animation) gl.deleteBuffer(entry.animation.buffer);
      if (entry.vao) gl.deleteVertexArray(entry.vao);
    }
    for (const texture of this.#animations.values()) gl.deleteTexture(texture);
    this.#animations.clear();
    for (const entry of this.#bones.values()) gl.deleteTexture(entry.texture);
    for (const target of [...this.#targets.keys()]) {
      this.#targets.get(target)!.unsubscribe();
      this.releaseTarget(target);
    }
    for (const entry of this.#programs.values()) gl.deleteProgram(entry.program);
    if (this.#clear) gl.deleteTexture(this.#clear);
    for (const texture of this.#whites.values()) gl.deleteTexture(texture);
    this.#whites.clear();
    this.#clear = undefined;
    this.drawing = undefined;
    this.#programs.clear();
    this.#textures.clear();
    this.#instances.clear();
    this.#bones.clear();
  }
}
