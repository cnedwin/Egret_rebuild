// SPDX-License-Identifier: Apache-2.0
import { EgretError } from '@egret/runtime';
import type { SharedWebGL2TimingPhase, WebGL2HostErrorCode } from './webgl2Types.js';
import type { NativeUnknownDiagnostics } from '../shared/sharedRetentionLedger.js';
export interface GLNativeResourceDiagnostics {
  pageBytes: number;
  highPageBytes: number;
  reservedPageBytes: number;
  highReservedPageBytes: number;
  unknown: NativeUnknownDiagnostics;
  totals: { pageWriteCalls: number; pageWriteBytes: number };
  saturated: boolean;
}

export type GLNativeKind =
  | 'Buffer'
  | 'Texture'
  | 'Renderbuffer'
  | 'Framebuffer'
  | 'Shader'
  | 'Program'
  | 'VertexArray'
  | 'Sync';
export interface GLNativeOwner {
  readonly kind: GLNativeKind;
  readonly bytes: number;
  value: object | undefined;
  outcome: 'owned' | 'deleted' | 'context-invalidated' | 'unknown';
  cleanupCause?: unknown;
  accounting: 'native' | 'retention';
  readonly page?: boolean;
  diagnosticPageOwned?: boolean;
  diagnosticUnknown?: boolean;
}
const failures = new WeakSet<object>();
export function glFailure(code: WebGL2HostErrorCode, cause?: unknown, details?: EgretError['details']): EgretError {
  const failure = new EgretError(code, { cause, details });
  failures.add(failure);
  return failure;
}
export function isGLFailure(value: unknown): value is EgretError {
  return typeof value === 'object' && value !== null && failures.has(value);
}
const METHODS = [
  'getContextAttributes',
  'getError',
  'isContextLost',
  'getParameter',
  'getShaderPrecisionFormat',
  'getFramebufferAttachmentParameter',
  'checkFramebufferStatus',
  'bindFramebuffer',
  'bindBuffer',
  'bufferData',
  'bufferSubData',
  'getBufferSubData',
  'readPixels',
  'shaderSource',
  'attachShader',
  'getShaderParameter',
  'getProgramParameter',
  'getShaderInfoLog',
  'getProgramInfoLog',
  'getUniformBlockIndex',
  'getActiveUniformBlockParameter',
  'getUniformIndices',
  'getActiveUniforms',
  'getUniformLocation',
  'useProgram',
  'clientWaitSync',
  'activeTexture',
  'bindTexture',
  'bindRenderbuffer',
  'bindVertexArray',
  'bindSampler',
  'bindBufferRange',
  'enable',
  'disable',
  'colorMask',
  'depthMask',
  'depthFunc',
  'frontFace',
  'clearDepth',
  'clearColor',
  'clear',
  'viewport',
  'scissor',
  'depthRange',
  'blendEquationSeparate',
  'blendFuncSeparate',
  'pixelStorei',
  'texParameteri',
  'texStorage2D',
  'texSubImage2D',
  'compressedTexSubImage2D',
  'renderbufferStorage',
  'framebufferTexture2D',
  'framebufferRenderbuffer',
  'drawBuffers',
  'readBuffer',
  'compileShader',
  'linkProgram',
  'detachShader',
  'uniformBlockBinding',
  'uniform1i',
  'uniform1f',
  'uniform2f',
  'enableVertexAttribArray',
  'disableVertexAttribArray',
  'vertexAttribPointer',
  'vertexAttribDivisor',
  'drawArrays',
  'drawElements',
  'flush'
] as const;
const KINDS: readonly GLNativeKind[] = [
  'Buffer',
  'Texture',
  'Renderbuffer',
  'Framebuffer',
  'Shader',
  'Program',
  'VertexArray',
  'Sync'
];
/**
 * The compressed page formats in the order a Host lists them, each with the extension that brings it and its two
 * internal formats: UNORM, whose texels texelFetch returns as the page's sRGB codes, as it returns those of RGBA8, and
 * sRGB, which the texture unit decodes to light and filters, as it does SRGB8_ALPHA8. Both come with the extension.
 */
const PAGE_FORMATS = [
  ['astc-4x4', 'WEBGL_compressed_texture_astc', 0x93b0, 0x93d0],
  ['bc7', 'EXT_texture_compression_bptc', 0x8e8c, 0x8e8d],
  ['etc2-rgba8', 'WEBGL_compressed_texture_etc', 0x9278, 0x9279]
] as const;
/** A compressed page format: blocks of 4 x 4 pixels, 16 bytes each. */
type GLPageFormat = (typeof PAGE_FORMATS)[number][0];
/** The extensions a session asks its context for, by name, and no other. */
type GLExtensionName = 'KHR_parallel_shader_compile' | (typeof PAGE_FORMATS)[number][1];

/** A program whose shaders are compiled and which is linked, its outcome not yet asked. */
interface SubmittedProgram {
  readonly program: WebGLProgram;
  readonly v: GLNativeOwner;
  readonly f: GLNativeOwner;
  readonly verified: boolean;
}

/** One context generation owns every returned native object before another native call. */
export class GLNativeSession {
  public readonly gl: WebGL2RenderingContext;
  public readonly owners = new Set<GLNativeOwner>();
  public invalidated = false;
  public cleanupFailure: { readonly cause: unknown } | undefined;
  public recordOwners: GLNativeOwner[] | undefined;
  public timingSerial: number | null = null;
  /** How many native objects this session made, fences aside. A frame that adds none can use only what was proven. */
  public created = 0;
  /** Runs before a deletion asks for errors, which would be taken for its own. */
  public beforeCleanup: (() => void) | undefined;
  /** Working targets hold codes (RGBA8, mixed as a 2D canvas mixes) rather than light (SRGB8_ALPHA8). */
  public codedTargets = false;
  /** Page textures hold SRGB8_ALPHA8 for hardware sRGB decode and TMU filtering instead of RGBA8 integer fetches. */
  public hardwarePages = false;
  /** The context has KHR_parallel_shader_compile, found when its first programs were made. */
  public parallelPrograms = false;
  private readonly calls = new Map<string, (...args: unknown[]) => unknown>();
  /** The context's getExtension once it is read: null when the context has none. */
  private lookup: ((name: string) => unknown) | null | undefined;
  private readonly qualifiedColorTargets = new WeakSet<WebGLTexture>();
  private readonly qualifiedDepthTargets = new WeakMap<WebGLTexture, WeakSet<WebGLRenderbuffer>>();
  public constructor(
    public readonly context: WebGL2RenderingContext,
    /** Throws unless this context is the Host's and is there; `before` a captured call of this session. */
    private readonly gate: (before?: boolean) => void,
    private readonly diagnostics?: GLNativeResourceDiagnostics,
    private readonly timing?: (phase: SharedWebGL2TimingPhase, started: number, serial: number | null) => void
  ) {
    const captured = Object.create(null) as WebGL2RenderingContext;
    // Capture only the finite methods used by this executor. Never enumerate a native context.
    for (const name of [
      ...METHODS,
      ...KINDS.flatMap(kind => [kind === 'Sync' ? 'fenceSync' : 'create' + kind, 'delete' + kind])
    ]) {
      const candidate = (context as unknown as Record<string, unknown>)[name];
      gate();
      if (typeof candidate !== 'function') throw new TypeError(name);
      const raw = candidate.bind(context) as (...args: unknown[]) => unknown;
      this.calls.set(name, raw);
      // The bytes of a pixel a page write carries: four of RGBA8, or one of blocks, 16 for 4 x 4 pixels. None else.
      const texel = name === 'texSubImage2D' ? 4 : name === 'compressedTexSubImage2D' ? 1 : 0;
      // Specialize once so ordinary native draws and binds never read the clock.
      const call =
        timing && texel
          ? (...args: unknown[]): unknown => {
              const start = this.recordOwners ? this.startTiming() : undefined;
              try {
                return raw(...args);
              } finally {
                this.finishTiming('texture-upload', start);
              }
            }
          : raw;
      Object.defineProperty(captured, name, {
        value: (...args: unknown[]): unknown => {
          gate(true);
          const value = call(...args);
          // Observe the real page write before the existing post-call gate can throw.
          if (texel && this.diagnostics) {
            const state = this.diagnostics,
              bytes = (args[4] as number) * (args[5] as number) * texel;
            if (
              state.totals.pageWriteCalls === Number.MAX_SAFE_INTEGER ||
              bytes > Number.MAX_SAFE_INTEGER - state.totals.pageWriteBytes
            )
              state.saturated = true;
            state.totals.pageWriteCalls = Math.min(Number.MAX_SAFE_INTEGER, state.totals.pageWriteCalls + 1);
            state.totals.pageWriteBytes = Math.min(Number.MAX_SAFE_INTEGER, state.totals.pageWriteBytes + bytes);
          }
          gate();
          return value;
        }
      });
    }
    // Constants are fixed WebGL2 specification tokens, independent of mutable context properties.
    const constants = {
      NO_ERROR: 0,
      OUT_OF_MEMORY: 1285,
      CONTEXT_LOST_WEBGL: 37442,
      ARRAY_BUFFER: 34962,
      ELEMENT_ARRAY_BUFFER: 34963,
      UNIFORM_BUFFER: 35345,
      PIXEL_PACK_BUFFER: 35051,
      PIXEL_UNPACK_BUFFER: 35052,
      DYNAMIC_DRAW: 35048,
      STREAM_READ: 35041,
      TEXTURE_2D: 3553,
      TEXTURE0: 33984,
      TEXTURE1: 33985,
      TEXTURE_MIN_FILTER: 10241,
      TEXTURE_MAG_FILTER: 10240,
      TEXTURE_WRAP_S: 10242,
      TEXTURE_WRAP_T: 10243,
      TEXTURE_BASE_LEVEL: 33084,
      TEXTURE_MAX_LEVEL: 33085,
      NEAREST: 9728,
      NEAREST_MIPMAP_NEAREST: 9984,
      LINEAR_MIPMAP_NEAREST: 9985,
      NEAREST_MIPMAP_LINEAR: 9986,
      LINEAR_MIPMAP_LINEAR: 9987,
      LINEAR: 9729,
      REPEAT: 10497,
      CLAMP_TO_EDGE: 33071,
      MIRRORED_REPEAT: 33648,
      RGBA: 6408,
      RGBA8: 32856,
      SRGB8_ALPHA8: 35907,
      SRGB: 35904,
      UNSIGNED_NORMALIZED: 35863,
      UNSIGNED_BYTE: 5121,
      UNSIGNED_INT: 5125,
      FLOAT: 5126,
      FRAMEBUFFER: 36160,
      DRAW_FRAMEBUFFER: 36009,
      READ_FRAMEBUFFER: 36008,
      RENDERBUFFER: 36161,
      FRAMEBUFFER_COMPLETE: 36053,
      COLOR_ATTACHMENT0: 36064,
      DEPTH_ATTACHMENT: 36096,
      BACK: 1029,
      FRAMEBUFFER_ATTACHMENT_COLOR_ENCODING: 33296,
      FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE: 33297,
      FRAMEBUFFER_ATTACHMENT_RED_SIZE: 33298,
      FRAMEBUFFER_ATTACHMENT_GREEN_SIZE: 33299,
      FRAMEBUFFER_ATTACHMENT_BLUE_SIZE: 33300,
      FRAMEBUFFER_ATTACHMENT_ALPHA_SIZE: 33301,
      DEPTH_COMPONENT32F: 36012,
      COLOR_BUFFER_BIT: 16384,
      DEPTH_BUFFER_BIT: 256,
      VERTEX_SHADER: 35633,
      FRAGMENT_SHADER: 35632,
      COMPILE_STATUS: 35713,
      LINK_STATUS: 35714,
      HIGH_FLOAT: 36338,
      MAX_TEXTURE_SIZE: 3379,
      MAX_RENDERBUFFER_SIZE: 34024,
      MAX_VIEWPORT_DIMS: 3386,
      MAX_VERTEX_ATTRIBS: 34921,
      MAX_UNIFORM_BLOCK_SIZE: 35376,
      UNIFORM_BUFFER_OFFSET_ALIGNMENT: 35380,
      MAX_UNIFORM_BUFFER_BINDINGS: 35375,
      MAX_VERTEX_UNIFORM_BLOCKS: 35371,
      MAX_FRAGMENT_UNIFORM_BLOCKS: 35373,
      MAX_TEXTURE_IMAGE_UNITS: 34930,
      UNIFORM_BLOCK_DATA_SIZE: 35392,
      UNIFORM_OFFSET: 35387,
      INVALID_INDEX: 4294967295,
      PACK_ALIGNMENT: 3333,
      PACK_ROW_LENGTH: 3330,
      PACK_SKIP_ROWS: 3331,
      PACK_SKIP_PIXELS: 3332,
      UNPACK_ALIGNMENT: 3317,
      UNPACK_ROW_LENGTH: 3314,
      UNPACK_SKIP_ROWS: 3315,
      UNPACK_SKIP_PIXELS: 3316,
      UNPACK_IMAGE_HEIGHT: 32878,
      UNPACK_SKIP_IMAGES: 32877,
      UNPACK_FLIP_Y_WEBGL: 37440,
      UNPACK_PREMULTIPLY_ALPHA_WEBGL: 37441,
      UNPACK_COLORSPACE_CONVERSION_WEBGL: 37443,
      NONE: 0,
      BLEND: 3042,
      DEPTH_TEST: 2929,
      STENCIL_TEST: 2960,
      SCISSOR_TEST: 3089,
      CULL_FACE: 2884,
      DITHER: 3024,
      RASTERIZER_DISCARD: 35977,
      SAMPLE_ALPHA_TO_COVERAGE: 32926,
      SAMPLE_COVERAGE: 32928,
      POLYGON_OFFSET_FILL: 32823,
      FUNC_ADD: 32774,
      ONE: 1,
      ZERO: 0,
      ONE_MINUS_SRC_ALPHA: 771,
      ONE_MINUS_SRC_COLOR: 769,
      DST_COLOR: 774,
      GREATER: 516,
      CCW: 2305,
      TRIANGLES: 4,
      SYNC_GPU_COMMANDS_COMPLETE: 37143,
      ALREADY_SIGNALED: 37146,
      TIMEOUT_EXPIRED: 37147,
      CONDITION_SATISFIED: 37148,
      WAIT_FAILED: 37149
    };
    Object.assign(captured, constants);
    this.gl = captured;
  }
  public startTiming(): number | undefined {
    if (!this.timing) return undefined;
    try {
      const value = performance.now();
      return Number.isFinite(value) ? value : undefined;
    } catch {
      return undefined;
    }
  }
  public finishTiming(phase: SharedWebGL2TimingPhase, start: number | undefined): void {
    // Optional observations never alter the native result or resource ownership.
    if (start !== undefined)
      try {
        this.timing!(phase, start, this.timingSerial);
      } catch {}
  }
  /** Observe original owner transitions; established unknown remains a once-only obligation. */
  public observeResource(owner: GLNativeOwner): void {
    const diagnostics = this.diagnostics;
    if (!diagnostics) return;
    const page =
      owner.page === true && owner.value !== undefined && (owner.outcome === 'owned' || owner.outcome === 'unknown');
    if (page !== !!owner.diagnosticPageOwned) {
      diagnostics.pageBytes += (page ? 1 : -1) * owner.bytes;
      owner.diagnosticPageOwned = page;
      diagnostics.highPageBytes = Math.max(diagnostics.highPageBytes, diagnostics.pageBytes);
    }
    const unknown = owner.outcome === 'unknown' && owner.accounting === 'native';
    if (unknown && !owner.diagnosticUnknown) {
      const state = diagnostics.unknown,
        bytes = state.knownLogicalBytes + owner.bytes,
        objects = state.objects + 1;
      if (bytes > Number.MAX_SAFE_INTEGER || objects > Number.MAX_SAFE_INTEGER) state.saturated = true;
      state.knownLogicalBytes = Math.min(Number.MAX_SAFE_INTEGER, bytes);
      state.objects = Math.min(Number.MAX_SAFE_INTEGER, objects);
      state.highKnownLogicalBytes = Math.max(state.highKnownLogicalBytes, state.knownLogicalBytes);
      state.highObjects = Math.max(state.highObjects, state.objects);
      owner.diagnosticUnknown = true;
    }
  }
  public create(
    kind: GLNativeKind,
    bytes = 0,
    parameter?: number,
    page?: { reservedPageBytes: number }
  ): GLNativeOwner {
    this.gate();
    const owner: GLNativeOwner = {
      kind,
      bytes,
      value: undefined,
      outcome: 'owned',
      accounting: 'native',
      page: page !== undefined
    };
    // The slot exists before the native call; registration cannot lose a returned object.
    this.owners.add(owner);
    this.recordOwners?.push(owner);
    const call = this.calls.get(kind === 'Sync' ? 'fenceSync' : 'create' + kind)!;
    let value: unknown;
    try {
      value = kind === 'Sync' ? call(37143, 0) : kind === 'Shader' ? call(parameter) : call();
    } catch (cause) {
      owner.outcome = 'unknown';
      owner.cleanupCause = cause;
      this.cleanupFailure ??= { cause };
      this.observeResource(owner);
      throw cause;
    }
    if (value !== null && typeof value === 'object') {
      owner.value = value;
      if (kind !== 'Sync') this.created++;
    } else {
      owner.outcome = 'deleted';
      this.owners.delete(owner);
      throw new Error('WebGL2 allocation returned null: ' + kind);
    }
    if (page) {
      page.reservedPageBytes -= bytes;
      if (this.diagnostics) this.diagnostics.reservedPageBytes -= bytes;
    }
    this.observeResource(owner);
    this.gate();
    return owner;
  }
  /** With `ask` false no error query follows the deletion; the next query of the context finds what it raised. */
  public cleanup(owner: GLNativeOwner, ask = true): boolean {
    if (owner.outcome !== 'owned') return owner.outcome !== 'unknown';
    if (!owner.value) {
      owner.outcome = 'deleted';
      this.observeResource(owner);
      this.owners.delete(owner);
      return true;
    }
    if (ask && !this.invalidated) this.beforeCleanup?.();
    if (this.invalidated) {
      owner.outcome = 'context-invalidated';
      this.observeResource(owner);
      this.owners.delete(owner);
      return true;
    }
    // Mark before invoking externally controlled code; a thrown deletion is never retried/refunded.
    owner.outcome = 'unknown';
    try {
      this.calls.get('delete' + owner.kind)!(owner.value);
      const lost = this.calls.get('isContextLost')!();
      const query = this.calls.get('getError')!;
      let error: unknown = 0;
      if (!ask) {
        // Left to the next query.
      } else if (this.timing && owner.kind === 'Sync') {
        const start = this.startTiming();
        try {
          error = query();
        } finally {
          this.finishTiming('sync-delete-error-query', start);
        }
      } else error = query();
      if (lost === true) {
        this.invalidated = true;
        owner.outcome = 'context-invalidated';
      } else if (error === 0) owner.outcome = 'deleted';
      else owner.cleanupCause = error;
    } catch (cause) {
      owner.cleanupCause = cause;
    }
    this.observeResource(owner);
    if (owner.outcome !== 'unknown') this.owners.delete(owner);
    else this.cleanupFailure ??= { cause: owner.cleanupCause };
    return owner.outcome !== 'unknown';
  }
  /** Deletes objects with one question for errors after all of them. An error leaves the outcome of each unknown. */
  public cleanupTogether(owners: readonly GLNativeOwner[]): boolean {
    const [last, ...others] = owners.filter(({ outcome, value }) => outcome === 'owned' && value);
    if (last === undefined || others.length === 0 || this.invalidated) {
      let safe = true;
      for (const owner of owners) if (!this.cleanup(owner)) safe = false;
      return safe;
    }
    this.beforeCleanup?.();
    // It may have found the context gone, and its objects with it.
    if (this.invalidated) return this.cleanup(last);
    for (const owner of others) {
      owner.outcome = 'unknown';
      try {
        this.calls.get('delete' + owner.kind)!(owner.value);
      } catch (cause) {
        owner.cleanupCause = cause;
      }
    }
    this.cleanup(last);
    for (const owner of others) {
      if (owner.cleanupCause === undefined) {
        owner.outcome = last.outcome;
        owner.cleanupCause = last.cleanupCause;
      }
      this.observeResource(owner);
      if (owner.outcome !== 'unknown') this.owners.delete(owner);
      else this.cleanupFailure ??= { cause: owner.cleanupCause };
    }
    return others.every(({ outcome }) => outcome !== 'unknown') && last.outcome !== 'unknown';
  }
  public lose(): void {
    this.invalidated = true;
    for (const owner of this.owners)
      if (owner.outcome === 'owned') {
        owner.outcome = 'context-invalidated';
        this.observeResource(owner);
        this.owners.delete(owner);
      }
  }
  public cleanupAll(): boolean {
    let safe = true;
    for (const owner of this.owners) if (!this.cleanup(owner)) safe = false;
    return safe;
  }
  public unknown(): { bytes: number; objects: number } {
    let bytes = 0,
      objects = 0;
    for (const owner of this.owners)
      if (owner.outcome === 'unknown' && owner.accounting === 'native') {
        bytes += owner.bytes;
        objects++;
      }
    return { bytes, objects };
  }
  public check(): void {
    const value = this.gl.getError();
    if (value === 0) return;
    // A texture there was no memory for refuses the writes and draws that follow, so a second error may stand beside
    // the first. Both are taken: one left behind would be found at the next deletion, which it says nothing of.
    const short = value !== 37442 && this.takeErrors(value);
    throw glFailure(
      short ? 'WEBGL2_OUT_OF_MEMORY' : value === 37442 ? 'WEBGL2_CONTEXT_LOST' : 'WEBGL2_VALIDATION',
      short ? 1285 : value
    );
  }
  /** Takes the errors that wait after `first`, one of each kind; whether out of memory is among them. */
  private takeErrors(first: number): boolean {
    let short = false;
    for (let value = first, asked = 0; value !== 0 && value !== 37442 && asked < 8; asked++) {
      if (value === 1285) short = true;
      value = this.gl.getError();
    }
    return short;
  }
  /** Whether there was room for everything allocated since the errors were last asked for. */
  public hasRoom(): boolean {
    try {
      this.check();
      return true;
    } catch (cause) {
      if (isGLFailure(cause) && cause.code === 'WEBGL2_OUT_OF_MEMORY') return false;
      throw cause;
    }
  }
  /** Whether a frame failed for want of memory, which it may not say itself: a target without storage is incomplete. */
  public isOutOfMemory(cause: unknown): boolean {
    if (isGLFailure(cause)) return cause.code === 'WEBGL2_OUT_OF_MEMORY';
    try {
      return !this.hasRoom();
    } catch {
      return false;
    }
  }
  /** Start linking without synchronously querying either shader. Finish on demand in this generation. */
  public beginProgram(vertex: string, fragment: string): () => WebGLProgram {
    const submitted = this.submitProgram(vertex, fragment, false);
    return () => this.finishProgram(submitted, true);
  }
  public program(vertex: string, fragment: string): WebGLProgram {
    return this.finishProgram(this.submitProgram(vertex, fragment, true));
  }
  /**
   * The context's extension of this name, or null. `getExtension` is read once a generation, by that name, between
   * gates, and asked only for the extensions this session names; it is no part of the finite capture, and a context
   * without it, or without the extension, is not refused. Asking for an extension enables it for the generation.
   */
  private extension(name: GLExtensionName): object | null {
    this.gate();
    if (this.lookup === undefined) {
      const lookup = (this.context as unknown as { readonly getExtension?: unknown }).getExtension;
      this.gate();
      this.lookup = typeof lookup === 'function' ? (lookup as (name: string) => unknown) : null;
    }
    const extension = this.lookup === null ? null : this.lookup.call(this.context, name);
    this.gate();
    return typeof extension === 'object' && extension !== null ? extension : null;
  }
  /**
   * The compressed page formats this context samples, in the order a Host lists them: ASTC 4x4 when
   * WEBGL_compressed_texture_astc lists the LDR profile, BC7 with EXT_texture_compression_bptc and ETC2 RGBA8 with
   * WEBGL_compressed_texture_etc. Asked once a generation, before its first page; the profiles are read and asked
   * between gates as well. A context without these extensions is not refused: its Host lists no format.
   */
  public compressedPageFormats(): readonly GLPageFormat[] {
    const formats: GLPageFormat[] = [];
    for (const [format, name] of PAGE_FORMATS) {
      const extension = this.extension(name);
      if (extension === null) continue;
      if (format === 'astc-4x4') {
        const profiles = (extension as { readonly getSupportedProfiles?: unknown }).getSupportedProfiles;
        this.gate();
        const listed = typeof profiles === 'function' ? (profiles as () => unknown).call(extension) : undefined;
        this.gate();
        // A page is a low dynamic range image: the HDR profile alone does not decode it.
        if (!Array.isArray(listed) || !listed.includes('ldr')) continue;
      }
      formats.push(format);
    }
    return Object.freeze(formats);
  }
  /** The internal format of a compressed page's texture: sRGB when this session's pages are, else UNORM. */
  public pageFormat(format: GLPageFormat): number {
    for (const [name, , unorm, srgb] of PAGE_FORMATS) if (name === format) return this.hardwarePages ? srgb : unorm;
    throw new TypeError(format);
  }
  /**
   * The programs of `sources`, made together when the context has KHR_parallel_shader_compile: every shader is
   * compiled and every program linked first, and their completion is then asked, with `wait` between the asks, so the
   * driver builds them side by side and the page goes on meanwhile. Undefined without the extension: the caller makes
   * them one by one with `program`, as before. The extension is looked up by name, between gates.
   */
  public preparePrograms(
    sources: readonly (readonly [vertex: string, fragment: string])[],
    wait: () => Promise<void>
  ): Promise<WebGLProgram[]> | undefined {
    const extension = this.extension('KHR_parallel_shader_compile') as {
      readonly COMPLETION_STATUS_KHR?: unknown;
    } | null;
    const completion = extension?.COMPLETION_STATUS_KHR;
    this.gate();
    // COMPLETION_STATUS_KHR is 0x91B1 by the extension's specification; anything else is not that extension.
    this.parallelPrograms = completion === 0x91b1;
    return completion === 0x91b1 ? this.prepareTogether(sources, completion, wait) : undefined;
  }
  private async prepareTogether(
    sources: readonly (readonly [string, string])[],
    completion: number,
    wait: () => Promise<void>
  ): Promise<WebGLProgram[]> {
    const batch = sources.map(([vertex, fragment]) => this.submitProgram(vertex, fragment, false));
    // Each ask goes through the gate: a context lost or replaced meanwhile ends the wait with its failure.
    let pending = batch;
    while (pending.length) {
      pending = pending.filter(({ program }) => !this.gl.getProgramParameter(program, completion));
      if (pending.length) await wait();
    }
    return batch.map(entry => this.finishProgram(entry));
  }
  /** Compiles two shaders and links them; checks the compile at once when `verify`, else when the link fails. */
  private submitProgram(vertex: string, fragment: string, verify: boolean): SubmittedProgram {
    const gl = this.gl,
      v = this.create('Shader', 0, gl.VERTEX_SHADER),
      f = this.create('Shader', 0, gl.FRAGMENT_SHADER);
    for (const [owner, source] of [
      [v, vertex],
      [f, fragment]
    ] as const) {
      const shader = owner.value as WebGLShader;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (verify && !gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader compilation');
    }
    const p = this.create('Program'),
      program = p.value as WebGLProgram;
    gl.attachShader(program, v.value as WebGLShader);
    gl.attachShader(program, f.value as WebGLShader);
    gl.linkProgram(program);
    return { program, v, f, verified: verify };
  }
  /** Checks a submitted program's link, then lets its shaders go. A failed link names a failed compile first. */
  private finishProgram({ program, v, f, verified }: SubmittedProgram, together = false): WebGLProgram {
    const gl = this.gl;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      if (!verified)
        for (const owner of [v, f])
          if (!gl.getShaderParameter(owner.value as WebGLShader, gl.COMPILE_STATUS))
            throw new Error(gl.getShaderInfoLog(owner.value as WebGLShader) ?? 'Shader compilation');
      throw new Error(gl.getProgramInfoLog(program) ?? 'Program link');
    }
    gl.detachShader(program, v.value as WebGLShader);
    gl.detachShader(program, f.value as WebGLShader);
    // A late link is checked in the render loop. Retire the pair with a single checked GL round trip.
    if (together) {
      if (!this.cleanupTogether([v, f])) throw glFailure('WEBGL2_CLOSE_UNSAFE', this.cleanupFailure?.cause);
      return program;
    }
    const vSafe = this.cleanup(v),
      fSafe = this.cleanup(f);
    if (!vSafe || !fSafe) throw glFailure('WEBGL2_CLOSE_UNSAFE', this.cleanupFailure?.cause);
    return program;
  }
  public block(program: WebGLProgram, name: string, members: readonly string[], bytes: number, binding = 0): void {
    const gl = this.gl,
      index = gl.getUniformBlockIndex(program, name);
    if (
      index === gl.INVALID_INDEX ||
      gl.getActiveUniformBlockParameter(program, index, gl.UNIFORM_BLOCK_DATA_SIZE) !== bytes
    )
      throw glFailure('WEBGL2_CONTEXT_LIMIT');
    const indices = gl.getUniformIndices(program, [...members]);
    if (!indices || indices.some(value => value === gl.INVALID_INDEX)) throw glFailure('WEBGL2_CONTEXT_LIMIT');
    const offsets = gl.getActiveUniforms(program, indices, gl.UNIFORM_OFFSET) as number[];
    if (offsets.length !== members.length || offsets.some((value, i) => value !== i * 16))
      throw glFailure('WEBGL2_CONTEXT_LIMIT');
    gl.uniformBlockBinding(program, index, binding);
  }
  /**
   * Qualifies the bound working framebuffer, once for each target of this generation. With `ask` false a target that
   * is already qualified is not followed by an error query: each query waits for the GPU process, over a millisecond on
   * some phones, and GL keeps an error until it is asked for. The caller then has to ask before the canvas is drawn.
   */
  public workingAttachment(
    color: WebGLTexture,
    depth: WebGLRenderbuffer | null,
    ask = true,
    fixedFormat = false
  ): void {
    // The host owns level-zero immutable color storage and allocates depth once per owner.
    // Weak keys keep the proof in this generation without retaining released targets.
    if (depth === null) {
      if (this.qualifiedColorTargets.has(color)) {
        if (ask) this.check();
        return;
      }
      // The private render target uses the exact immutable level-zero format tested at startup.
      // Check each new framebuffer for completeness and errors before admitting the first draw.
      this.attachment(true, true, fixedFormat);
      this.qualifiedColorTargets.add(color);
      return;
    }
    let qualified = this.qualifiedDepthTargets.get(color);
    if (qualified?.has(depth)) {
      if (ask) this.check();
      return;
    }
    this.attachment(true);
    if (!qualified) this.qualifiedDepthTargets.set(color, (qualified = new WeakSet()));
    qualified.add(depth);
  }
  public attachment(working: boolean, ask = true, fixedFormat = false): void {
    const gl = this.gl,
      attachment = working ? gl.COLOR_ATTACHMENT0 : gl.BACK;
    const start = this.recordOwners ? this.startTiming() : undefined;
    try {
      if (!fixedFormat)
        for (const [name, expected] of [
          [gl.FRAMEBUFFER_ATTACHMENT_COLOR_ENCODING, working && !this.codedTargets ? gl.SRGB : gl.LINEAR],
          [gl.FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE, gl.UNSIGNED_NORMALIZED],
          [gl.FRAMEBUFFER_ATTACHMENT_RED_SIZE, 8],
          [gl.FRAMEBUFFER_ATTACHMENT_GREEN_SIZE, 8],
          [gl.FRAMEBUFFER_ATTACHMENT_BLUE_SIZE, 8],
          [gl.FRAMEBUFFER_ATTACHMENT_ALPHA_SIZE, 8]
        ])
          if (gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER, attachment!, name!) !== expected)
            throw glFailure('WEBGL2_FORMAT_UNSUPPORTED');
      if (working && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw glFailure('WEBGL2_FORMAT_UNSUPPORTED');
    } finally {
      this.finishTiming(working ? 'working-framebuffer-validation' : 'default-framebuffer-validation', start);
    }
    if (ask) this.check();
  }
  public reset(width: number, height: number): void {
    const gl = this.gl;
    for (const cap of [
      gl.BLEND,
      gl.DEPTH_TEST,
      gl.STENCIL_TEST,
      gl.SCISSOR_TEST,
      gl.CULL_FACE,
      gl.DITHER,
      gl.RASTERIZER_DISCARD,
      gl.SAMPLE_ALPHA_TO_COVERAGE,
      gl.SAMPLE_COVERAGE,
      gl.POLYGON_OFFSET_FILL
    ])
      gl.disable(cap);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.depthRange(0, 1);
    gl.viewport(0, 0, width, height);
    gl.scissor(0, 0, width, height);
    gl.blendEquationSeparate(gl.FUNC_ADD, gl.FUNC_ADD);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindSampler(0, null);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    for (const name of [
      gl.UNPACK_ROW_LENGTH,
      gl.UNPACK_SKIP_ROWS,
      gl.UNPACK_SKIP_PIXELS,
      gl.UNPACK_IMAGE_HEIGHT,
      gl.UNPACK_SKIP_IMAGES,
      gl.PACK_ROW_LENGTH,
      gl.PACK_SKIP_ROWS,
      gl.PACK_SKIP_PIXELS
    ])
      gl.pixelStorei(name, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  }
  /**
   * Allocates a texture and sets how it is sampled. A page of a compressed `format` takes that of its blocks, and one
   * of `data` holds its bytes as they are, which nothing decodes.
   */
  public texture(
    owner: GLNativeOwner,
    width: number,
    height: number,
    working: boolean | 'data',
    levels = 1,
    format?: GLPageFormat
  ): void {
    const gl = this.gl;
    const srgb = working === 'data' ? false : working ? !this.codedTargets : this.hardwarePages;
    gl.bindTexture(gl.TEXTURE_2D, owner.value as WebGLTexture);
    gl.texStorage2D(
      gl.TEXTURE_2D,
      levels,
      format === undefined ? (srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8) : this.pageFormat(format),
      width,
      height
    );
    for (const [name, value] of [
      // Keep every uploaded level accessible to explicit texelFetch on ANGLE D3D11.
      [gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.NEAREST_MIPMAP_NEAREST : gl.NEAREST],
      [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_BASE_LEVEL, 0],
      [gl.TEXTURE_MAX_LEVEL, levels - 1]
    ])
      gl.texParameteri(gl.TEXTURE_2D, name!, value!);
  }
}
