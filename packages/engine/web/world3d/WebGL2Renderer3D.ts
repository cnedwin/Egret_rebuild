// SPDX-License-Identifier: Apache-2.0
// WebGL2 backend for the world3d scene graph. One frame runs a shadow-atlas
// pass, an opaque pass sorted for minimal state changes, an optional skybox
// and a back-to-front transparent pass. The renderer owns its context and
// every GPU object; scene objects stay backend-free.
import type { TexturePreparationOptions3D } from './texturePreparation3D.js';
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import { detailMaterial3D, detailTier3D, setDetailTier3D } from '../../rendering/world3d/detail3D.js';
import { Geometry3D } from '../../rendering/world3d/Geometry3D.js';
import type { Light3D } from '../../rendering/world3d/Light3D.js';
import { Material3D, customTextures3D } from '../../rendering/world3d/Material3D.js';
import { linearToSrgb, mat4Invert } from '../../rendering/world3d/math3D.js';
import type { InstancedMesh3D, Mesh3D } from '../../rendering/world3d/Mesh3D.js';
import { SkinnedInstancedMesh3D, drawnInstances3D } from '../../rendering/world3d/AnimationTexture3D.js';
import { GpuParticles3D } from '../../rendering/world3d/GpuParticles3D.js';
import { MASS_RANGE_STRIDE_3D } from '../../rendering/world3d/massCull3D.js';
import type { MassView3D } from '../../rendering/world3d/massCull3D.js';
import type { MassInstances3D } from '../../rendering/world3d/MassInstances3D.js';
import { eachMassDraw3D, isMass3D, massSource3D } from '../../rendering/world3d/massSource3D.js';
import { IMPOSTOR_SHADER_KEY_3D } from '../../rendering/world3d/massShader3D.js';
import type { Object3D, Scene3D } from '../../rendering/world3d/Object3D.js';
import { NO_TURN3D, tangentsTurn3D } from '../../rendering/world3d/tangentSide3D.js';
import type { TangentTurn3D } from '../../rendering/world3d/tangentSide3D.js';
import {
  KEEPS_WINDING_3D,
  MIXED_WINDING_3D,
  TURNS_WINDING_3D,
  drawnFace3D,
  placeOf3D,
  placedNormal3D,
  showsOneSide3D,
  windingOf3D,
  windingSign3D
} from '../../rendering/world3d/winding3D.js';
import { invalidateReflection3D, type PlanarReflectionPass3D } from '../../rendering/world3d/Water3D.js';
import {
  AutoBatchMesh3D,
  canAutoInstance3D,
  RenderList3D,
  requireDrawRange3D
} from '../../rendering/world3d/RenderList3D.js';
import type { RenderItem3D } from '../../rendering/world3d/RenderList3D.js';
import { CubeTexture3D, RenderTarget3D, TEXTURE3D_LIMITS, isBlockPixels3D } from '../../rendering/world3d/Texture3D.js';
import type { BlockFormat3D, CompressedFormat3D, TextureColorSpace3D } from '../../rendering/world3d/Texture3D.js';
import {
  FRAME_BLOCK_FLOATS_3D,
  FRAME_OFFSETS_3D,
  drawsAfterPost3D,
  hookDiscards3D,
  outputToneMapping3D,
  planShadows3D,
  TILED_LIGHTS_3D,
  viewToneMapping3D,
  writeFrameBlock3D,
  writeTiledLights3D
} from './frame3D.js';
import {
  chainSettings3D,
  createPostProcessSettings3D,
  outlineActive3D,
  postViewFromCamera3D,
  POST_DEPTH_COPY_GLSL_3D,
  POST_VERTEX_GLSL_3D
} from './post3D.js';
import type { PostProcessSettings3D } from './post3D.js';
import { PostChainWebGL23D } from './postWebGL23D.js';
import type { PostExtrasWebGL23D } from './postWebGL23D.js';
import { preparationDraws3D } from './pipelinePreparation3D.js';
import { PostParts3D, PostViews3D } from './postFrame3D.js';
import type { PostPart3D } from './postFrame3D.js';
import { PostPlan3D } from './postPlan3D.js';
import { coversAlike3D, LATE_3D, PATCH_3D, SceneDepthPlan3D } from './sceneDepthPlan3D.js';
import type { Renderer3D, Renderer3DInfo, ToneMapping3D } from './frame3D.js';
import { FeatureReport3D } from './featureReport3D.js';
import { MANY_MORPH_INFLUENCES_3D, manyMorphs3D } from './manyMorphs3D.js';
import { FrameExtWriter3D, ViewHistory3D } from './frameExt3D.js';
import { WEBGPU_ONLY_3D } from './webgpuOnly3D.js';
import { WebGL2FrameMetrics3D } from './webGL2FrameMetrics3D.js';
import type { World3DFrameMetrics, World3DPassKind, World3DViewKind } from './webGL2FrameMetrics3D.js';
import { GpuResources3D } from './gpuResources3D.js';
import type { GeometryGpu3D, Program3D, ProgramRequest3D } from './gpuResources3D.js';
import {
  applyMaterialWebGL23D,
  buildMaterialDefinesWebGL23D,
  customTexturesGlsl3D,
  MATERIAL_VARIANT_WEBGL2_3D as V
} from './materialWebGL23D.js';
import { TextureStreamingSettings3D, streamTextures3D } from './textureStreaming3D.js';
import { MassRowsWebGL23D, applyImpostorWebGL23D, massSources3D } from './massWebGL23D.js';
import { samplesFormat3D } from './deviceSource3D.js';
import { MAX_MORPH_INFLUENCES_3D, SKYBOX_SHADER_3D, TEXTURE_UNITS_3D, buildMaterialShader3D } from './shaders3D.js';

/** A WebGL2 renderer to make: its canvas and context, its tone mapping and exposure, its shadows, and what is called when the context is lost and restored. */
export interface WebGL2Renderer3DOptions {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  readonly antialias?: boolean;
  /** Keep an alpha channel so the page shows through where nothing is drawn. */
  readonly alpha?: boolean;
  readonly powerPreference?: WebGLPowerPreference;
  readonly preserveDrawingBuffer?: boolean;
  /**
   * 'direct' (default) resizes the canvas backing as requested. 'stable' keeps an already
   * presented backing and resizes an internal GPU scene target, then presents it to the canvas.
   * In stable mode use renderer.renderSize for the scene/camera aspect instead of canvas.width/height.
   */
  readonly presentationResize?: 'direct' | 'stable';
  readonly toneMapping?: ToneMapping3D;
  readonly exposure?: number;
  readonly shadows?: boolean;
  /** Edge of the shared shadow atlas in texels; each shadow light receives a quarter. */
  readonly shadowAtlasSize?: number;
  readonly onContextLost?: () => void;
  readonly onContextRestored?: () => void;
}

/** One material program for an expected draw. Color flags describe the view and its available inputs. */
export interface WebGL2ProgramVariant3D {
  readonly mesh: Mesh3D;
  readonly material: Material3D;
  readonly pass?: 'color' | 'shadow' | 'depth-prepass';
  /** The render output target. An enabled post chain uses its own HDR scene target. */
  readonly target?: RenderTarget3D;
  /** Reflected output and object selection. The reflection has no post chain. */
  readonly reflection?: PlanarReflectionPass3D;
  readonly fog?: boolean;
  readonly environment?: boolean;
  readonly receiveShadows?: boolean;
  readonly softDepth?: boolean;
  readonly transmission?: boolean;
}

/** An expected ordinary mesh draw before its Mesh3D exists. Animated skin, instanced and reflected draws need a mesh. */
export type WebGL2PlainProgramVariant3D = Omit<WebGL2ProgramVariant3D, 'mesh' | 'reflection'> & {
  readonly geometry: Geometry3D;
  readonly mesh?: never;
  readonly reflection?: never;
  /** The future ordinary mesh's receiveShadow property (default true). */
  readonly receiveShadow?: boolean;
};

/** Bounded, cooperative preparation of the renderer's ordinary geometry cache. */
export interface WebGL2GeometryPreparationOptions {
  /** Main-thread milliseconds per slice (0.25–16, default 4). A single geometry upload is atomic. */
  readonly budgetMs?: number;
  /** Maximum geometries per slice (1–64, default 16). */
  readonly maxPerSlice?: number;
  /** Stop before the next geometry; completed cache entries remain available to draws. */
  readonly signal?: AbortSignal;
}

function includesReflectionMesh(mesh: Mesh3D, reflection: PlanarReflectionPass3D, shadow: boolean): boolean {
  if (!shadow && (mesh.layers & reflection.layerMask) === 0) return false;
  for (let node: Object3D | undefined = mesh; node; node = node.parent)
    if (reflection.hidden.includes(node)) return false;
  return true;
}

/** A request for a mass of instances asks for each of its levels, with the materials they have. */
function massRequests3D<T extends WebGL2ProgramVariant3D | WebGL2PlainProgramVariant3D>(
  request: T
): (T & { readonly level?: Geometry3D })[] {
  const { mesh, material, pass } = request;
  if (!isMass3D(mesh)) return [request];
  const levels = massSource3D(mesh).parts.filter(part => !(pass === 'shadow' && part.impostor)),
    asked = levels.flatMap(({ geometry: level, material: own }) =>
      (Array.isArray(own) ? own : [own]).map(material => ({ ...request, material, level }))
    );
  return asked.some(own => own.material === material) ? asked : [request, ...asked];
}
const IDENTITY4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function colorProgramFlags(fog: boolean, toneMapping: ToneMapping3D, environment: boolean, linear: boolean): number {
  return (
    (fog ? V.fog : 0) |
    (toneMapping !== 'none' ? V.toneMapped : 0) |
    (environment ? V.environment : 0) |
    (linear ? V.linearOutput : 0)
  );
}

// Writes the depth of the chain's scene into the output, so draws after the chain are hidden behind what it shows.
const SCENE_DEPTH_COPY_GLSL_3D = /* glsl */ `#version 300 es
precision highp float;
uniform highp sampler2D uDepth;
out vec4 outColor;
void main() {
    gl_FragDepth = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r;
    outColor = vec4(0.0);
}`;

const PRESENT_ENCODED_GLSL_3D = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
out vec4 outColor;
void main() {
    outColor = texture(uSource, vUv);
}`;

interface ShadowAtlas3D {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
  readonly size: number;
}
// A shader can change what a surface covers, or use source that only one of the passes has.
// Compare all three sources, even when the caller reuses its shader object.
const knownCoverage = new WeakMap<
  object,
  {
    source: string;
    normal: string;
    vertex: string;
    compatible: boolean;
  }
>();
/** Whether the scene gives an item the depth the pass before it would: see SceneDepthPlan3D. */
function drawsItsDepth(item: RenderItem3D): boolean {
  if (!coversAlike3D(item)) return false;
  const shader = item.material.shader;
  if (!shader) return true;
  const source = shader.glsl ?? '',
    normal = shader.glslNormal ?? '',
    vertex = shader.glslVertex ?? '';
  const known = knownCoverage.get(shader);
  if (known && known.source === source && known.normal === normal && known.vertex === vertex) return known.compatible;
  const compatible =
    !unsafeDepthSource.test(source) &&
    !unsafeDepthSource.test(normal) &&
    !unsafeDepthSource.test(vertex) &&
    // The depth prepass runs before the current frame uniforms are uploaded.
    !/\bu(?!Custom\b)[A-Z]/.test(vertex);
  knownCoverage.set(shader, { source, normal, vertex, compatible });
  return compatible;
}
const unsafeDepthSource = /#|discard|gl_FragDepth|gl_Position|uDepthViewProjection/;

/** A scene color copy for refractive materials, resized when its source format or extent changes. */
interface SceneGrab3D {
  // Borrowed from the renderer's scene-depth target. Only that target owns the texture.
  depth?: WebGLTexture | null;
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
  format: number;
}
/** Multisampled color and depth a post-processed scene is drawn into, then resolved into the chain's target. */
interface Multisample3D {
  readonly framebuffer: WebGLFramebuffer;
  readonly color: WebGLRenderbuffer;
  readonly depth: WebGLRenderbuffer;
  readonly width: number;
  readonly height: number;
  readonly samples: number;
  readonly format: number;
}
/** The scenes of this backend are sampled in the middle of each pixel. */
const NO_JITTER = [0, 0] as const;

/** Draws 3D scenes with WebGL2: set its size, render a scene from a camera, and read what it drew. */
export class WebGL2Renderer3D implements Renderer3D {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  toneMapping: ToneMapping3D;
  exposure: number;
  shadowsEnabled: boolean;
  /** Bloom, color grading and FXAA; set `enabled` to turn the chain on. */
  readonly postProcess: PostProcessSettings3D = createPostProcessSettings3D();
  /** Budget and pace of the textures made by `loadStreamedTexture3D`. */
  readonly textureStreaming = new TextureStreamingSettings3D();
  viewport: readonly [number, number, number, number] | undefined;
  autoClear = true;
  readonly presentationResize: 'direct' | 'stable';
  #presented = false;
  #presentationSize: { width: number; height: number } | undefined;
  #presentationTarget: RenderTarget3D | undefined;
  #post: PostChainWebGL23D | undefined;
  readonly #frameMetrics: WebGL2FrameMetrics3D;
  #viewKind: World3DViewKind = 'main';
  #reflectionTarget: RenderTarget3D | undefined;
  #validReflections = new WeakSet<RenderTarget3D>();
  #viewIndex = -1;
  #frameToneMapping: ToneMapping3D = 'none';
  /** While the chain's scene is drawn, the draws that wait for the chain are gathered here instead. */
  #afterPost: RenderItem3D[] | undefined;
  readonly #afterPostItems: RenderItem3D[] = [];
  #afterPostScene = { fog: false, environment: undefined as CubeTexture3D | undefined };
  readonly info: Renderer3DInfo = {
    frame: 0,
    drawCalls: 0,
    triangles: 0,
    visited: 0,
    culled: 0,
    lightsDropped: 0,
    lightsTiled: 0,
    shadowMaps: 0,
    programs: 0,
    geometries: 0,
    textures: 0,
    postSamples: 1,
    internalWidth: 0,
    internalHeight: 0,
    features: {}
  };
  /** What the picture's scene and materials ask for that only WebGPU draws. */
  readonly #featureReport = new FeatureReport3D(this.info.features!);
  readonly #plan = new PostPlan3D('glsl');
  readonly #postParts = new PostParts3D();
  readonly #planReport = new FeatureReport3D(this.info.features!);
  readonly #views = new PostViews3D(view => this.#plan.forgetView(view));
  readonly #frameExt = new FrameExtWriter3D();
  readonly #viewSize = [1, 1, 1, 1];
  #postExtras: PostExtrasWebGL23D | undefined;
  #multisample: Multisample3D | undefined;
  // The settings the chain runs with when FXAA stands in for multisampling the device does not give.
  readonly #chainSettings = createPostProcessSettings3D();
  // Samples a multisampled scene gets in each color format on this context, once asked.
  readonly #sampleCounts = new Map<number, number>();
  // While a post-processed scene is multisampled, drawing into the chain's target goes here instead.
  #drawFramebuffer: WebGLFramebuffer | undefined;
  readonly #gl: WebGL2RenderingContext;
  readonly #alpha: boolean;
  // Whether the canvas the context draws into is multisampled, as the context reports it.
  readonly #canvasMultisampled: boolean;
  readonly #options: WebGL2Renderer3DOptions;
  readonly #list = new RenderList3D();
  readonly #frameData = new Float32Array(FRAME_BLOCK_FLOATS_3D);
  readonly #materialPrograms = new Map<
    number,
    { version: number; variants: Map<number, Program3D>; unsubscribe: () => void }
  >();
  #resources: GpuResources3D;
  readonly #massRows: MassRowsWebGL23D;
  #frameBuffer: WebGLBuffer | null = null;
  #emptyVao: WebGLVertexArrayObject | null = null;
  #shadowAtlas: ShadowAtlas3D | undefined;
  #shadowFallback: ShadowAtlas3D | undefined;
  #sceneDepth: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number } | undefined;
  #sceneDepthReady = false;
  /** Where that image comes from. */
  private readonly sceneDepthPlan = new SceneDepthPlan3D('webgl2');
  #shadowAtlasSize!: number;
  #maxDisplayEdge!: number;
  #shadowCount = 0;
  #lost = false;
  #disposed = false;
  // Cached pipeline state avoids redundant driver calls.
  #program: Program3D | undefined;
  #cull = '';
  #blend = '';
  #depthTest: boolean | undefined;
  #depthWrite: boolean | undefined;
  #coverage: boolean | undefined;
  #frontCw = false;
  #offset: readonly [number, number] | undefined;
  readonly #scratch16 = new Float32Array(16);
  readonly #scratch9 = new Float32Array(9);
  #lightMatrix: Float32Array = new Float32Array(16);
  readonly #morphIndices = new Int32Array(MAX_MORPH_INFLUENCES_3D);
  readonly #morphWeights = new Float32Array(MAX_MORPH_INFLUENCES_3D);
  readonly #manyMorphIndices = new Int32Array(MANY_MORPH_INFLUENCES_3D);
  readonly #manyMorphWeights = new Float32Array(MANY_MORPH_INFLUENCES_3D);
  readonly #onLost: (event: Event) => void;
  readonly #onRestored: () => void;

  constructor(options: WebGL2Renderer3DOptions) {
    const canvas = options?.canvas;
    if (!canvas || typeof (canvas as HTMLCanvasElement).getContext !== 'function')
      throw new World3DError('WORLD3D_INPUT_INVALID', 'canvas');
    if (
      options.presentationResize !== undefined &&
      options.presentationResize !== 'direct' &&
      options.presentationResize !== 'stable'
    )
      throw new World3DError('WORLD3D_INPUT_INVALID', 'presentation resize');
    this.presentationResize = options.presentationResize ?? 'direct';
    this.#options = options;
    this.#alpha = options.alpha ?? false;
    const gl = (canvas as HTMLCanvasElement).getContext('webgl2', {
      alpha: this.#alpha,
      antialias: options.antialias ?? true,
      depth: true,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: options.powerPreference ?? 'high-performance',
      preserveDrawingBuffer: options.preserveDrawingBuffer ?? false
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new World3DError('WORLD3D_CONTEXT_UNAVAILABLE', 'webgl2');
    this.canvas = canvas;
    this.#gl = gl;
    this.#canvasMultisampled =
      typeof gl.getContextAttributes === 'function' && gl.getContextAttributes()?.antialias === true;
    this.#frameMetrics = new WebGL2FrameMetrics3D(gl);
    this.toneMapping = options.toneMapping ?? 'aces';
    this.exposure = options.exposure ?? 1;
    this.shadowsEnabled = options.shadows ?? true;
    // Cache both limits for the life of this context. MSAA also needs renderbuffers of the scene size.
    const refreshLimits = (): void => {
      const texture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
      const renderbuffer = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number | null;
      this.#shadowAtlasSize = Math.min(options.shadowAtlasSize ?? 2048, texture);
      this.#maxDisplayEdge = Math.min(TEXTURE3D_LIMITS.maxEdge, texture, renderbuffer ?? texture);
    };
    refreshLimits();
    this.#massRows = new MassRowsWebGL23D(gl);
    this.#resources = new GpuResources3D(gl, this, this.textureStreaming);
    this.info.textureResidency = this.#resources.residency.info;
    this.info.textureStreaming = this.#resources.residency.streaming.info;
    this.#onLost = (event: Event): void => {
      // Without preventDefault the browser never restores the context.
      event.preventDefault();
      this.#lost = true;
      this.#resources.reset();
      this.#massRows.forgetContext();
      this.#frameMetrics.reset(true);
      this.#validReflections = new WeakSet();
      options.onContextLost?.();
    };
    this.#onRestored = (): void => {
      refreshLimits();
      this.#resources.reset();
      this.#resources = new GpuResources3D(gl, this, this.textureStreaming);
      this.info.textureResidency = this.#resources.residency.info;
      this.info.textureStreaming = this.#resources.residency.streaming.info;
      this.#post?.dispose(true);
      this.#post = undefined;
      this.#plan.forgetDevice();
      this.#views.clear();
      this.#multisample = this.#drawFramebuffer = undefined;
      this.#sampleCounts.clear();
      this.clearMaterialPrograms();
      this.#frameBuffer = this.#emptyVao = null;
      this.#tiledTexture = null;
      this.#shadowAtlas = this.#shadowFallback = undefined;
      this.#sceneDepth = undefined;
      this.#sceneDepthReady = false;
      this.#grab = this.#mirrorGrab = undefined;
      this.resetState();
      this.#lost = false;
      options.onContextRestored?.();
    };
    canvas.addEventListener('webglcontextlost', this.#onLost);
    canvas.addEventListener('webglcontextrestored', this.#onRestored);
  }
  get isContextLost(): boolean {
    return this.#lost || this.#gl.isContextLost();
  }
  /**
   * Link the requested draws without rendering. A request for a mass of instances links all of its levels, fading ones
   * included. With includeAutoInstancing, also warm the
   * matrix-only batch program that eligible plain meshes may use once enough are visible.
   */
  async preparePrograms(
    requests: readonly (WebGL2ProgramVariant3D | WebGL2PlainProgramVariant3D)[],
    options: { readonly includeAutoInstancing?: boolean } = {}
  ): Promise<void> {
    await this.#resources.preparePrograms(this.programsOf(requests, options.includeAutoInstancing, this.postProcess));
  }
  /**
   * Link the programs of a scene without drawing it, for the canvas or `target`, as WebGPU's method of this name
   * prepares its pipelines: every material the camera may come to see, its shadows and its automatic batches.
   * `settings` are the post settings to prepare for, those of the renderer unless given. The sky and the steps of the
   * post chain link with their first frame. The promise is true once the programs are ready; a lost or disposed
   * renderer rejects it.
   */
  async preparePipelines(
    scene: Scene3D,
    camera: Camera3D,
    target?: RenderTarget3D,
    settings: PostProcessSettings3D = this.postProcess
  ): Promise<boolean> {
    const resources = this.#resources,
      check = (): void => {
        if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
        if (this.isContextLost || this.#resources !== resources)
          throw new World3DError('WORLD3D_CONTEXT_LOST', 'program preparation');
        if (target?.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'render target');
      };
    check();
    const fog = scene.fog !== undefined,
      environment = !!scene.environment && !scene.environment.isDisposed,
      asked = new Set<string>(),
      programs: ProgramRequest3D[] = [];
    let steps = 0;
    for (const draw of preparationDraws3D(
      scene,
      camera,
      'hdr',
      settings.enabled ? 'canvas' : undefined,
      this.shadowsEnabled,
      this.#list.autoInstanceThreshold
    )) {
      if (++steps % 128 === 0) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        check();
      }
      if (!draw) continue;
      const { mesh, geometry, material } = draw.item,
        pass = draw.kind === 'depth' ? 'shadow' : draw.kind === 'scene-depth' ? 'depth-prepass' : 'color';
      if (geometry.isDisposed || material.isDisposed) continue;
      const flags = {
          receiveShadows: draw.shadows,
          softDepth: draw.soft && material.softness > 0,
          transmission: draw.grab
        },
        key = [mesh.id, material.id, pass, draw.batch, ...Object.values(flags)].join();
      if (asked.has(key)) continue;
      asked.add(key);
      const request: WebGL2ProgramVariant3D = {
        mesh,
        material,
        pass,
        fog,
        environment,
        ...flags,
        ...(target && { target })
      };
      programs.push(...this.programsOf([request], draw.batch, settings));
    }
    await resources.preparePrograms(programs);
    return true;
  }
  /** The programs of the requested draws under these post settings. */
  private programsOf(
    requests: readonly (WebGL2ProgramVariant3D | WebGL2PlainProgramVariant3D)[],
    includeAutoInstancing: boolean | undefined,
    settings: PostProcessSettings3D
  ): ProgramRequest3D[] {
    if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
    if (this.isContextLost) throw new World3DError('WORLD3D_CONTEXT_LOST', 'program preparation');
    const programs: ProgramRequest3D[] = [];
    for (const request of requests.flatMap(massRequests3D)) {
      const { mesh, material, reflection } = request;
      const target = reflection?.target ?? request.target;
      if (reflection && request.target && reflection.target !== request.target)
        throw new World3DError('WORLD3D_INPUT_INVALID', 'reflection program target');
      let geometry: Geometry3D;
      let receiveShadow: boolean | undefined;
      if (mesh === undefined) {
        if (
          !('geometry' in request) ||
          !(request.geometry instanceof Geometry3D) ||
          !(material instanceof Material3D) ||
          reflection !== undefined ||
          (request.receiveShadow !== undefined && typeof request.receiveShadow !== 'boolean')
        )
          throw new World3DError('WORLD3D_INPUT_INVALID', 'plain program preparation input');
        geometry = request.geometry;
        receiveShadow = request.receiveShadow ?? true;
      } else {
        if ('geometry' in request) throw new World3DError('WORLD3D_INPUT_INVALID', 'mixed program preparation input');
        geometry = request.level ?? mesh.geometry;
      }
      if (geometry.isDisposed || material.isDisposed || target?.isDisposed)
        throw new World3DError('WORLD3D_DISPOSED', 'program preparation input');
      const pass = request.pass ?? 'color';
      if (pass !== 'color' && pass !== 'shadow' && pass !== 'depth-prepass')
        throw new World3DError('WORLD3D_INPUT_INVALID', 'program preparation pass');
      const shadows = this.shadowsEnabled && (reflection?.shadows ?? true);
      if (
        reflection &&
        mesh &&
        ((pass === 'shadow' && !shadows) || !includesReflectionMesh(mesh, reflection, pass === 'shadow'))
      )
        continue;
      // The main post chain draws into a linear HDR scene target. The mirror uses its own output. Untoned draws
      // follow the chain, without the curve, into the output itself.
      const post = !reflection && settings.enabled;
      const afterPost = post && pass === 'color' && drawsAfterPost3D(material);
      const toneMapping = post
        ? 'none'
        : outputToneMapping3D(viewToneMapping3D(this.toneMapping, settings.enabled, reflection), target);
      // Cut-out materials cover samples where the view is multisampled: the canvas drawn directly, or the chain's
      // scene with msaa. An untoned draw after the chain goes to the output, as a draw without the chain does.
      const coverage =
        !reflection &&
        (post && !afterPost
          ? settings.msaa
          : !target && this.#canvasMultisampled && !(this.presentationResize === 'stable' && this.#presentationSize));
      const flags =
        pass === 'color'
          ? colorProgramFlags(
              request.fog === true,
              toneMapping,
              request.environment === true,
              afterPost ? Boolean(target) : post || Boolean(target)
            ) |
            (request.receiveShadows && (!reflection || shadows) ? V.receiveShadow : 0) |
            (request.softDepth ? V.softDepth : 0) |
            (request.transmission ? V.transmission : 0) |
            (coverage ? V.alphaToCoverage : 0)
          : V.depthOnly;
      const morphs = geometry.morphTargets;
      const morphAttributes = !morphs.length ? 0 : morphs.some(morph => morph.normal) ? 2 : 1;
      const mass = isMass3D(mesh);
      let variant = this.meshProgramVariant(
        mesh,
        geometry,
        material,
        flags,
        morphAttributes,
        receiveShadow,
        mass ? 0 : -1
      );
      const skinned = (variant & V.skin) !== 0;
      if (
        mesh &&
        pass !== 'shadow' &&
        (skinned || mesh.isInstanced) &&
        showsOneSide3D(material, geometry.topology) &&
        windingOf3D(mesh, skinned, true) === MIXED_WINDING_3D
      )
        variant |= material.side === 'back' ? V.discardNear : V.discardFar;
      programs.push(this.programRequest(material, variant));
      if (mass) {
        programs.push(this.programRequest(material, variant | V.massFading));
        continue;
      }
      if (mesh && includeAutoInstancing && this.autoInstancing) {
        // Match the render list's winding test even before the scene's first frame.
        mesh.updateWorldMatrix();
        const shadow = pass === 'shadow';
        if (
          canAutoInstance3D(mesh, material, shadow) &&
          (!shadow || (shadows && mesh.castShadow)) &&
          (pass === 'color' || geometry.topology === 'triangles') &&
          (pass !== 'depth-prepass' || material.depthWrite)
        ) {
          programs.push(this.programRequest(material, variant | V.instancing));
        }
      }
    }
    return programs;
  }
  /**
   * Prepare the next view's material Texture3D pixel rows and compressed mip chains, including streamed tails.
   * Keep the scene and camera stable until ready. Limits are soft for one row, decoding and mip generation.
   * Browser images, render targets, live ray images, arrays and cubes stay on the normal draw path.
   * Completed uploads follow their texture's lifetime. Reissue after a device change or source edit.
   */
  async prepareSceneTextures(
    scene: Scene3D,
    camera: Camera3D,
    options: TexturePreparationOptions3D = {}
  ): Promise<void> {
    const resources = this.#resources;
    return resources.residency.preparation.run(this, scene, camera, options, {
      shadowsEnabled: this.shadowsEnabled,
      check: () => {
        if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
        if (this.isContextLost || this.#resources !== resources)
          throw new World3DError('WORLD3D_CONTEXT_LOST', 'texture preparation');
      },
      supported: (format, srgb) => resources.compressedFormat(format, srgb) !== undefined,
      cached: texture => resources.cached(texture),
      start: (texture, image) => resources.stageTexture(texture, image, false)
    });
  }

  /**
   * Upload an explicit list of geometries into the normal draw cache, without a draw or
   * shader link. Yield before and between bounded slices, restoring touched GL bindings.
   * This is CPU submission scheduling, not a GPU completion fence.
   */
  async prepareGeometries(
    geometries: readonly Geometry3D[],
    options: WebGL2GeometryPreparationOptions = {}
  ): Promise<void> {
    const gl = this.#gl,
      resources = this.#resources;
    const requireCurrent = (): void => {
      if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
      if (this.isContextLost || this.#resources !== resources)
        throw new World3DError('WORLD3D_CONTEXT_LOST', 'geometry preparation');
    };
    requireCurrent();
    if (!Array.isArray(geometries) || !options || typeof options !== 'object')
      throw new World3DError('WORLD3D_INPUT_INVALID', 'geometry preparation');
    if (geometries.length > 16384) throw new World3DError('WORLD3D_BUDGET', 'geometry preparation list');
    const { budgetMs = 4, maxPerSlice = 16, signal } = options;
    if (
      !Number.isFinite(budgetMs) ||
      budgetMs < 0.25 ||
      budgetMs > 16 ||
      !Number.isInteger(maxPerSlice) ||
      maxPerSlice < 1 ||
      maxPerSlice > 64 ||
      (signal !== undefined && (!signal || typeof signal !== 'object' || typeof signal.aborted !== 'boolean'))
    )
      throw new World3DError('WORLD3D_INPUT_INVALID', 'geometry preparation options');
    const check = (): void => {
      requireCurrent();
      if (signal?.aborted)
        throw new World3DError('WORLD3D_RESOURCE_FAILED', 'geometry preparation cancelled', signal.reason);
    };
    check();
    const unique = new Set<Geometry3D>();
    for (const geometry of geometries) {
      if (!(geometry instanceof Geometry3D))
        throw new World3DError('WORLD3D_INPUT_INVALID', 'geometry preparation input');
      if (geometry.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'geometry preparation input');
      unique.add(geometry);
    }
    const inputs = [...unique];
    let cursor = 0;
    while (cursor < inputs.length) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      check();
      const started = performance.now();
      const end = Math.min(inputs.length, cursor + maxPerSlice);
      const vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null;
      const array = gl.getParameter(gl.ARRAY_BUFFER_BINDING) as WebGLBuffer | null;
      // Geometry normally only changes vertex/index bindings. Morph storage is a geometry-owned
      // data texture, and additionally touches one texture unit and unpack flip state.
      const hasMorph = inputs.slice(cursor, end).some(geometry => geometry.morphTargets.length > 0);
      const morphUnit = gl.TEXTURE0 + TEXTURE_UNITS_3D.morph;
      let active: number | undefined,
        texture: WebGLTexture | null = null,
        flip = false;
      try {
        if (hasMorph) {
          active = gl.getParameter(gl.ACTIVE_TEXTURE) as number;
          flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL) as boolean;
          gl.activeTexture(morphUnit);
          texture = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
          gl.activeTexture(active);
        }
        do {
          check();
          const geometry = inputs[cursor]!;
          if (geometry.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'geometry preparation input');
          // A rejected edit can occur while this slice is waiting. Apply the draw guard before its first upload.
          void geometry.drawCount;
          resources.geometry(geometry);
          cursor++;
          check();
        } while (cursor < end && performance.now() - started < budgetMs);
      } finally {
        // Do not resurrect handles from a lost generation. A layout refresh may retire a
        // previously bound buffer/texture; in that case null is the only valid restoration.
        if (!this.#disposed && this.#resources === resources && !this.isContextLost) {
          gl.bindVertexArray(vao && gl.isVertexArray(vao) ? vao : null);
          gl.bindBuffer(gl.ARRAY_BUFFER, array && gl.isBuffer(array) ? array : null);
          if (active !== undefined) {
            gl.activeTexture(morphUnit);
            gl.bindTexture(gl.TEXTURE_2D, texture && gl.isTexture(texture) ? texture : null);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
            gl.activeTexture(active);
          }
        }
      }
    }
    check();
    for (const geometry of inputs)
      if (geometry.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'geometry preparation input');
  }
  /** The underlying context, for advanced interop. Restore any state you change. */
  get context(): WebGL2RenderingContext {
    return this.#gl;
  }

  /**
   * On-demand snapshot of this renderer's geometry buffer payloads in bytes. Static vertex attributes shared
   * by identity count once. `sharedVertexBytes` is the extra storage avoided across bindings, excluded from
   * `totalBytes`. Indices include wireframes. Excludes instance streams, textures and driver overhead.
   * Collecting a snapshot walks the resident geometry cache.
   */
  get geometryMemory(): Readonly<{
    vertexBuffers: number;
    vertexBytes: number;
    indexBuffers: number;
    indexBytes: number;
    sharedVertexBytes: number;
    totalBytes: number;
  }> {
    return this.#resources.geometryMemory;
  }

  /** Actual scene rendering size; the stable presentation canvas can have different backing dimensions. */
  get renderSize(): Readonly<{ width: number; height: number }> {
    return this.#presentationSize ?? { width: this.canvas.width, height: this.canvas.height };
  }
  private resizeOutput(width: number, height: number): boolean {
    const current = this.renderSize;
    if (current.width === width && current.height === height) return false;
    if (this.presentationResize === 'stable' && this.#presented) {
      this.#presentationSize = Object.freeze({ width, height });
    } else {
      if (this.canvas.width !== width) this.canvas.width = width;
      if (this.canvas.height !== height) this.canvas.height = height;
    }
    return true;
  }
  /** Resize the scene; stable presentation keeps the backing after its first successful canvas draw. */
  setSize(width: number, height: number, pixelRatio = 1): void {
    const w = Math.max(1, Math.floor(width * pixelRatio)),
      h = Math.max(1, Math.floor(height * pixelRatio));
    if (!Number.isFinite(w) || !Number.isFinite(h)) throw new World3DError('WORLD3D_INPUT_INVALID', 'size');
    this.resizeOutput(w, h);
  }
  /** Match the scene size to the canvas CSS size. Returns true when the scene size changed. */
  resizeToDisplaySize(pixelRatio = 1): boolean {
    const element = this.canvas as HTMLCanvasElement;
    const width = element.clientWidth;
    if (typeof width !== 'number') return false;
    const height = element.clientHeight;
    // Keep the camera aspect when an automatic quality change would outgrow a scene target.
    const ratio = Math.min(pixelRatio, this.#maxDisplayEdge / Math.max(1, width, height));
    const w = Math.max(1, Math.floor(width * ratio)),
      h = Math.max(1, Math.floor(height * ratio));
    return this.resizeOutput(w, h);
  }

  // ---- frame ---------------------------------------------------------------
  /**
   * Draw one frame to the canvas, or into `target` when given. Returns false
   * when the context is lost and nothing was drawn.
   */
  /**
   * Draw runs of plain meshes that share a geometry and a material as one
   * instanced draw each, in the main view and in shadow maps. On by default;
   * the meshes themselves are untouched.
   */
  get autoInstancing(): boolean {
    return this.#list.autoInstanceThreshold > 1;
  }
  set autoInstancing(value: boolean) {
    this.#list.autoInstanceThreshold = value ? 8 : 0;
  }
  /**
   * Light point lights past the eight a frame lights directly through a tiled list: each pixel visits only the
   * lights whose range reaches its screen tile, up to 32 a tile and 256 in all. On by default.
   */
  get tiledLights(): boolean {
    return this.#list.tiledLights;
  }
  set tiledLights(value: boolean) {
    this.#list.tiledLights = Boolean(value);
  }
  #tiledTable = new Float32Array(TILED_LIGHTS_3D.width * TILED_LIGHTS_3D.rows * 4);
  #tiledTexture: WebGLTexture | null = null;
  /** Writes the tiled lights for this view and binds their table; an empty table when there are none. */
  private bindTiledLights(camera: Camera3D, width: number, height: number, x: number, y: number): void {
    const gl = this.#gl;
    const count = writeTiledLights3D(
      this.#frameData,
      this.#tiledTable,
      this.#list.tiledPointLights,
      camera.viewProjectionMatrix,
      width,
      height,
      false,
      x,
      y
    );
    gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.tiledLights);
    if (!this.#tiledTexture) {
      this.#tiledTexture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.#tiledTexture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        TILED_LIGHTS_3D.width,
        TILED_LIGHTS_3D.rows,
        0,
        gl.RGBA,
        gl.FLOAT,
        this.#tiledTable
      );
    } else gl.bindTexture(gl.TEXTURE_2D, this.#tiledTexture);
    if (count > 0)
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        TILED_LIGHTS_3D.width,
        TILED_LIGHTS_3D.rows,
        gl.RGBA,
        gl.FLOAT,
        this.#tiledTable
      );
    this.info.lightsTiled = count;
  }
  /** Measure the WebGL2 renderer calls made synchronously by one application frame. */
  measureFrame(draw: () => void, options?: { readonly gpuTiming?: boolean }): World3DFrameMetrics {
    if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
    return this.#frameMetrics.capture(draw, options?.gpuTiming === true);
  }

  /** Resolve ready GPU samples without waiting. Call from a later browser turn. */
  pollFrameTimings(): void {
    this.#frameMetrics.poll();
  }

  render(scene: Scene3D, camera: Camera3D, target?: RenderTarget3D): boolean {
    if (!target && this.presentationResize === 'stable' && this.#presentationSize) {
      const { width, height } = this.#presentationSize;
      if (width !== this.canvas.width || height !== this.canvas.height) {
        const surface = (this.#presentationTarget ??= new RenderTarget3D(width, height, {
          name: 'world3d.presentation'
        }));
        surface.setSize(width, height);
        return this.renderMeasuredView(scene, camera, surface, 'main');
      }
      this.#presentationTarget?.dispose();
      this.#presentationTarget = undefined;
    }
    const rendered = this.renderMeasuredView(
      scene,
      camera,
      target,
      target !== undefined && this.#reflectionTarget === target ? 'reflection' : target ? 'offscreen' : 'main'
    );
    if (!target && rendered) this.#presented = true;
    return rendered;
  }

  /** Draw the view prepared by PlanarReflection3D and identify it in frame metrics. */
  renderReflection(scene: Scene3D, camera: Camera3D, target: RenderTarget3D): boolean {
    const saved = this.#reflectionTarget;
    this.#reflectionTarget = target;
    try {
      return this.recordReflection(target, this.render(scene, camera, target));
    } finally {
      this.#reflectionTarget = saved;
    }
  }

  /** Draw the mirror directly with its own output, shadows and object selection. */
  renderReflectionPass(scene: Scene3D, camera: Camera3D, pass: PlanarReflectionPass3D): boolean {
    return this.recordReflection(pass.target, this.renderMeasuredView(scene, camera, pass.target, 'reflection', pass));
  }

  private recordReflection(target: RenderTarget3D, rendered: boolean): boolean {
    if (rendered) {
      this.#validReflections.add(target);
      this.#frameMetrics.recordReflection('rendered');
    }
    return rendered;
  }

  /** The retained mirror image must still belong to the live WebGL2 context. */
  reuseReflection(target: RenderTarget3D): boolean {
    if (this.#disposed || this.isContextLost || !this.#validReflections.has(target)) return false;
    this.#frameMetrics.recordReflection('reused');
    return true;
  }

  private renderMeasuredView(
    scene: Scene3D,
    camera: Camera3D,
    target: RenderTarget3D | undefined,
    kind: World3DViewKind,
    reflection?: PlanarReflectionPass3D
  ): boolean {
    if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
    if (this.isContextLost) return false;
    if (target) invalidateReflection3D(target);
    const viewIndex = this.#frameMetrics.beginView();
    const post = !reflection && this.postProcess.enabled;
    if (viewIndex < 0) return this.renderOutput(scene, camera, target, post, reflection);
    const start = performance.now(),
      oldIndex = this.#viewIndex,
      oldKind = this.#viewKind;
    this.#viewIndex = viewIndex;
    this.#viewKind = kind;
    try {
      return this.renderOutput(scene, camera, target, post, reflection);
    } finally {
      this.#viewIndex = oldIndex;
      this.#viewKind = oldKind;
      this.#frameMetrics.endView(start);
    }
  }

  private isPresentationTarget(target: RenderTarget3D | undefined): boolean {
    return target !== undefined && target === this.#presentationTarget;
  }

  private renderOutput(
    scene: Scene3D,
    camera: Camera3D,
    target: RenderTarget3D | undefined,
    post: boolean,
    reflection?: PlanarReflectionPass3D
  ): boolean {
    const report = !reflection && (!target || this.isPresentationTarget(target)) ? this.#featureReport : undefined;
    if (report) {
      report.begin();
      for (const only of WEBGPU_ONLY_3D) if (only.asked(scene, camera)) report.set(only.key, 'unavailable');
    }
    const rendered = post
      ? this.renderPost(scene, camera, target)
      : this.renderView(scene, camera, target, 'color', reflection);
    report?.end();
    if (rendered && !post && !reflection) {
      this.info.internalWidth = target?.width ?? this.#gl.drawingBufferWidth;
      this.info.internalHeight = target?.height ?? this.#gl.drawingBufferHeight;
      if (!target || this.isPresentationTarget(target)) {
        this.#planReport.clear();
        this.#views.clear();
      }
    }
    if (rendered && target && this.isPresentationTarget(target)) this.presentStableOutput(target);
    return rendered;
  }

  /** A GPU-only copy of the already encoded canvas output, with filtering across internal sizes. */
  private presentStableOutput(target: RenderTarget3D): void {
    const gl = this.#gl,
      width = gl.drawingBufferWidth,
      height = gl.drawingBufferHeight,
      source = this.#resources.target(target, true).color;
    const program = this.#resources.program('presentation/encoded', () => ({
      vertex: POST_VERTEX_GLSL_3D,
      fragment: PRESENT_ENCODED_GLSL_3D
    }));
    const pass = this.#frameMetrics.begin(this.#viewKind, this.#viewIndex, 'postprocess', width, height);
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      gl.depthMask(false);
      gl.colorMask(true, true, true, true);
      gl.useProgram(program.program);
      gl.bindVertexArray((this.#emptyVao ??= gl.createVertexArray()));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, source);
      if (program.uniforms['uSource']) gl.uniform1i(program.uniforms['uSource'], 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      this.info.drawCalls++;
      this.info.triangles++;
      this.info.programs = this.#resources.counts.programs;
      this.#frameMetrics.record(1, 1);
    } finally {
      this.#frameMetrics.end(pass);
      this.resetState();
    }
  }

  /** Draw one view; while it is drawn into `target`, materials that read that target read transparent black. */
  private renderView(
    scene: Scene3D,
    camera: Camera3D,
    target?: RenderTarget3D,
    passKind: World3DPassKind = 'color',
    reflection?: PlanarReflectionPass3D
  ): boolean {
    const resources = this.#resources,
      drawing = resources.drawing;
    resources.drawing = target;
    try {
      return this.drawView(scene, camera, target, passKind, reflection);
    } finally {
      resources.drawing = drawing;
    }
  }
  private drawView(
    scene: Scene3D,
    camera: Camera3D,
    target: RenderTarget3D | undefined,
    passKind: World3DPassKind,
    reflection: PlanarReflectionPass3D | undefined
  ): boolean {
    if (target?.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'render target');
    const gl = this.#gl,
      list = this.#list,
      info = this.info;
    // Draws that wait for the post chain are gathered for it rather than drawn into its scene.
    const after = this.#afterPost;
    this.#afterPost = undefined;
    const toneMapping = (this.#frameToneMapping = outputToneMapping3D(
      viewToneMapping3D(this.toneMapping, this.postProcess.enabled, reflection),
      target
    ));
    // An outline mask skips shadows locally, leaving the game's shadow setting untouched.
    const drawShadows = passKind !== 'outline-mask' && this.shadowsEnabled && (reflection?.shadows ?? true);
    setDetailTier3D(list, detailTier3D(this));
    list.build(scene, camera, reflection, drawShadows);
    const mainView = !reflection && (!target || this.isPresentationTarget(target) || target === this.#post?.scene),
      { residency } = this.#resources;
    residency.begin(list, mainView);
    streamTextures3D(residency.streaming, list, camera, target?.height ?? this.canvas.height, this, mainView);
    info.frame = list.frame;
    info.drawCalls = info.triangles = 0;
    info.visited = list.stats.visited;
    info.culled = list.stats.culled;
    info.lightsDropped = list.stats.lightsDropped;
    this.resetState();
    this.bindFrameBlock();
    this.renderShadows(camera, drawShadows);
    const soft = list.transparent.some(item => item.material.softness > 0);
    const depthPlan = this.sceneDepthPlan;
    const transmission = list.transparent.some(
      ({ material }) =>
        material.transmission > 0 && material.shading === 'standard' && !(after && drawsAfterPost3D(material))
    );
    // A single-sampled post scene has the same 24-bit depth as the image soft surfaces read.
    const reuses =
      soft &&
      target !== undefined &&
      target === this.#post?.scene &&
      !reflection &&
      !this.#drawFramebuffer &&
      !this.viewport &&
      scene.clippingPlanes.length === 0;
    if (reuses) depthPlan.update(list, after !== undefined, transmission, drawsItsDepth);
    const takesDepth =
      reuses && depthPlan.source !== 'draw' && this.ensureSceneDepth(target.width, target.height) !== undefined;
    // Where nothing is drawn between the two, the copy of the color brings the depth along.
    const copyDepth =
      takesDepth &&
      transmission &&
      !depthPlan.late &&
      !depthPlan.patched &&
      this.ensureGrab(false) &&
      this.#sceneDepth!.texture;
    if (takesDepth) gl.clearDepth(1);
    this.#sceneDepthReady = soft && !takesDepth && this.renderSceneDepth(camera, target);

    const view = this.viewport,
      width = target?.width ?? gl.drawingBufferWidth,
      height = target?.height ?? gl.drawingBufferHeight;
    const viewWidth = view ? Math.max(Math.round(view[2] * width), 1) : width;
    const viewHeight = view ? Math.max(Math.round(view[3] * height), 1) : height;
    const pass = this.#frameMetrics.begin(this.#viewKind, this.#viewIndex, passKind, width, height);
    try {
      if (target) {
        const entry = this.#resources.target(target, this.isPresentationTarget(target));
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.#drawFramebuffer ?? entry.framebuffer);
        gl.viewport(0, 0, target.width, target.height);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      }
      this.#linearOutput = target !== undefined && !this.isPresentationTarget(target);
      const background = scene.background;
      gl.depthMask(true);
      this.#depthWrite = true;
      // sRGB targets encode on write, so they are cleared with linear values.
      const encode = this.#linearOutput ? (value: number): number => value : linearToSrgb;
      if (Array.isArray(background))
        gl.clearColor(encode(background[0]!), encode(background[1]!), encode(background[2]!), 1);
      else gl.clearColor(0, 0, 0, (this.#linearOutput || this.#alpha) && !background ? 0 : 1);
      gl.clear(this.autoClear ? gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT : gl.DEPTH_BUFFER_BIT);
      if (view) {
        const x = Math.round(view[0] * width),
          y = Math.round(view[1] * height);
        gl.viewport(x, y, viewWidth, viewHeight);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(x, y, viewWidth, viewHeight);
      }

      let environmentMaxMip = 0;
      this.#lastEnvironment = scene.environment;
      if (scene.environment)
        environmentMaxMip = this.#resources.bindCube(TEXTURE_UNITS_3D.environment, scene.environment);
      writeFrameBlock3D(this.#frameData, scene, camera, list, this.#shadowSlots, {
        exposure: this.exposure,
        toneMapping,
        environmentMaxMip
      });
      this.#frameData[FRAME_OFFSETS_3D.clipInfo + 2] = view ? view[2] : 1;
      this.#frameData[FRAME_OFFSETS_3D.clipInfo + 3] = view ? view[3] : 1;
      this.bindTiledLights(
        camera,
        viewWidth,
        viewHeight,
        view ? Math.round(view[0] * width) : 0,
        view ? Math.round(view[1] * height) : 0
      );
      this.uploadFrameBlock();
      const flags =
        colorProgramFlags(Boolean(scene.fog), toneMapping, Boolean(scene.environment), this.#linearOutput) |
        // Cut-out materials spread their edge over the samples where the output is multisampled.
        ((target ? this.#drawFramebuffer !== undefined : this.#canvasMultisampled) ? V.alphaToCoverage : 0);
      const drawn = (item: RenderItem3D): boolean => {
        if (!after || !drawsAfterPost3D(item.material)) return true;
        after.push(item);
        return false;
      };
      if (after) this.#afterPostScene = { fog: Boolean(scene.fog), environment: scene.environment };
      const late = takesDepth && depthPlan.late,
        { roles } = depthPlan;
      for (let i = 0; i < list.opaque.length; i++) {
        const item = list.opaque[i]!;
        if (drawn(item) && !(late && roles[i]! & LATE_3D)) this.draw(item, flags);
      }
      if (takesDepth && !copyDepth) {
        this.copySceneDepth(camera, target);
        for (let i = 0; late && i < roles.length; i++) if (roles[i]! & LATE_3D) this.draw(list.opaque[i]!, flags);
      }
      if (background instanceof CubeTexture3D) this.drawSkybox(background, scene.backgroundIntensity, camera);
      // See-through surfaces read a copy of everything drawn so far.
      this.#grabbed = false;
      if (transmission) {
        this.#grabbed = this.grabScene(target, reflection !== undefined, copyDepth || undefined);
        if (copyDepth) this.#sceneDepthReady = this.#grabbed;
      }
      for (const item of list.transparent) if (drawn(item)) this.draw(item, flags);
      this.#grabbed = false;
      gl.bindVertexArray(null);
      if (view) gl.disable(gl.SCISSOR_TEST);
      if (target) gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } finally {
      // Later passes and other users of the context draw without it.
      if (this.#coverage !== false && !gl.isContextLost()) gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      this.#coverage = false;
      this.#frameMetrics.end(pass);
    }
    this.#resources.prune(list.frame);
    if (list.frame % 600 === 0) this.#massRows.retire(list.frame - 599);
    const counts = this.#resources.counts;
    info.programs = counts.programs;
    info.geometries = counts.geometries;
    info.textures = counts.textures;
    info.shadowMaps = this.#shadowCount;
    return true;
  }
  /** Draw what the chain works on. A view with a part of the output fills all of it. */
  private renderPart(
    scene: Scene3D,
    camera: Camera3D,
    into: RenderTarget3D,
    part: PostPart3D | undefined,
    kind?: World3DPassKind
  ): boolean {
    if (!part) return this.renderView(scene, camera, into, kind);
    const { viewport, autoClear } = this;
    this.viewport = undefined;
    this.autoClear ||= !this.#postParts.same;
    try {
      return this.renderView(scene, camera, into, kind);
    } finally {
      this.viewport = viewport;
      this.autoClear = autoClear;
    }
  }
  /** Draw the scene into the half-float chain target, then post-process into the output. */
  private renderPost(scene: Scene3D, camera: Camera3D, target: RenderTarget3D | undefined): boolean {
    const gl = this.#gl;
    if (target?.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'render target');
    const fullWidth = target ? target.width : gl.drawingBufferWidth,
      fullHeight = target ? target.height : gl.drawingBufferHeight;
    let width = fullWidth,
      height = fullHeight;
    const post = (this.#post ??= new PostChainWebGL23D(gl, this.#resources));
    const plan = this.#plan,
      report = this.#planReport;
    plan.floatTargets = this.#resources.floatTargets;
    plan.update(this.postProcess, Math.max(width, 1), Math.max(height, 1), report, camera);
    let part: PostPart3D | undefined;
    if (plan.extended) part = this.#postParts.of(this.viewport, width, height, target, this.autoClear);
    else this.#postParts.forget();
    if (part) {
      ({ width, height } = part);
      plan.fit(width, height);
    }
    const { innerWidth, innerHeight } = plan;
    this.info.internalWidth = innerWidth;
    this.info.internalHeight = innerHeight;
    post.scene.setSize(innerWidth, innerHeight);
    if (this.isContextLost) return false;
    // Made first, so a half-float scene the context refuses has already fallen back to 8 bits when the
    // multisampled storage picks its format below.
    this.#resources.target(post.scene);
    // The chain's scene target is half-float where float color buffers can be drawn, else sRGB bytes.
    const multisample = this.postProcess.msaa
      ? this.multisample(
          post.scene.width,
          post.scene.height,
          this.#resources.floatTargets ? gl.RGBA16F : gl.SRGB8_ALPHA8
        )
      : undefined;
    this.info.postSamples = multisample?.samples ?? 1;
    if (this.postProcess.msaa && plan.extended) report.set('msaa', multisample ? 'active' : 'unavailable');
    report.end();
    // Outlined objects are drawn once more, flat white, into a mask the composite traces. The mask is drawn first,
    // so the scene's frame data, shadows and lights stay in place for the draws that follow the chain.
    let maskTexture: WebGLTexture | undefined;
    if (outlineActive3D(this.postProcess)) {
      post.mask.setSize(Math.max(width, 1), Math.max(height, 1));
      const saved = {
        layerMask: camera.layerMask,
        override: scene.overrideMaterial,
        background: scene.background
      };
      camera.layerMask = this.postProcess.outlineLayers;
      scene.overrideMaterial = post.maskMaterial;
      scene.background = [0, 0, 0];
      // Legacy scene counters exclude the helper pass, which frame metrics include.
      const counted = { ...this.info };
      try {
        if (!this.isContextLost && this.renderPart(scene, camera, post.mask, part, 'outline-mask'))
          maskTexture = this.#resources.target(post.mask).color;
      } finally {
        camera.layerMask = saved.layerMask;
        scene.overrideMaterial = saved.override;
        scene.background = saved.background;
        Object.assign(this.info, counted);
      }
    }
    const untoned = this.#afterPostItems;
    untoned.length = 0;
    this.#afterPost = untoned;
    this.#drawFramebuffer = multisample?.framebuffer;
    let drawn: boolean;
    try {
      drawn = this.renderPart(scene, camera, post.scene, part);
    } finally {
      this.#afterPost = undefined;
      this.#drawFramebuffer = undefined;
    }
    if (!drawn) {
      untoned.length = 0;
      return false;
    }
    if (multisample) {
      // Color and depth both: depth-reading passes need the resolved depth of the same picture.
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, multisample.framebuffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.#resources.target(post.scene).framebuffer);
      gl.blitFramebuffer(
        0,
        0,
        multisample.width,
        multisample.height,
        0,
        0,
        multisample.width,
        multisample.height,
        gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT,
        gl.NEAREST
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    // 8-bit targets encode sRGB on write and half-float targets store linear light; only the canvas needs encoded values.
    const output = target ? this.#resources.target(target, this.isPresentationTarget(target)).framebuffer : null;
    const sceneEntry = this.#resources.target(post.scene);
    let extras: PostExtrasWebGL23D | undefined;
    if (plan.extended) {
      const view = this.#views.next(camera, target),
        size = this.#viewSize;
      size[0] = innerWidth;
      size[1] = innerHeight;
      size[2] = width;
      size[3] = height;
      this.#frameExt.write(scene, camera, (view.history ??= new ViewHistory3D()), size, NO_JITTER);
      extras = this.#postExtras ??= { plan, camera, view, frame: this.#frameExt.data, part };
      extras.part = part;
      extras.camera = camera;
      extras.view = view;
    } else this.#views.clear();
    const postPass = this.#frameMetrics.begin(this.#viewKind, this.#viewIndex, 'postprocess', width, height);
    try {
      const draws = post.run(
        sceneEntry.color,
        sceneEntry.depthTexture,
        maskTexture,
        postViewFromCamera3D(camera),
        width,
        height,
        output,
        target !== undefined && !this.isPresentationTarget(target),
        chainSettings3D(this.postProcess, multisample?.samples ?? 1, this.#chainSettings),
        target?.format === 'rgba16f' ? 'none' : this.toneMapping,
        (this.#emptyVao ??= gl.createVertexArray()),
        extras
      );
      this.info.drawCalls += draws;
      this.#frameMetrics.record(draws, draws);
    } finally {
      this.#frameMetrics.end(postPass);
    }
    this.resetState();
    const ratio = width / innerWidth;
    if (untoned.length > 0 && (part || innerWidth !== width || innerHeight !== height))
      this.resizeFrame(ratio, part, fullWidth, fullHeight);
    try {
      if (untoned.length > 0)
        this.drawAfterPost(untoned, sceneEntry.depthTexture, output, target, fullWidth, fullHeight);
    } finally {
      untoned.length = 0;
      this.#afterPostScene = { fog: false, environment: undefined };
    }
    return true;
  }
  /**
   * Point the frame's tiled lights at an output larger than the scene was drawn, for the draws after the chain: they
   * are looked up by pixel. So is the depth image soft surfaces fade against; those draws have a hard edge instead.
   */
  private resizeFrame(ratio: number, part: PostPart3D | undefined, width: number, height: number): void {
    this.#sceneDepthReady = false;
    if (this.info.lightsTiled === 0 && !part) return;
    const gl = this.#gl,
      data = this.#frameData,
      at = FRAME_OFFSETS_3D;
    data[at.tileGrid + 2]! *= ratio;
    // The scene of a part starts at its own corner, the output's pixels at the output's.
    data[at.tileGrid + 3] = part ? part.x : data[at.tileGrid + 3]! * ratio;
    data[at.tileInfo + 3] = part ? part.bottom : data[at.tileInfo + 3]! * ratio;
    if (part) {
      data[at.clipInfo + 2] = part.width / width;
      data[at.clipInfo + 3] = part.height / height;
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.#frameBuffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, data);
  }
  /**
   * Draw what the chain must not reach over its finished picture: the scene's untoned draws, in list order, with the
   * frame's lights, fog and shadows, depth tested against the scene the chain processed and encoded for the output.
   */
  private drawAfterPost(
    items: readonly RenderItem3D[],
    sceneDepth: WebGLTexture | undefined,
    output: WebGLFramebuffer | null,
    target: RenderTarget3D | undefined,
    width: number,
    height: number
  ): void {
    const gl = this.#gl,
      resources = this.#resources,
      drawing = resources.drawing;
    const pass = this.#frameMetrics.begin(this.#viewKind, this.#viewIndex, 'color', width, height);
    // A material that reads the output reads transparent black.
    resources.drawing = target;
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, output);
      const view = this.viewport;
      // The same part of the output as the scene's view.
      const frame = (): void => {
        if (!view) {
          gl.viewport(0, 0, width, height);
          return;
        }
        const x = Math.round(view[0] * width),
          y = Math.round(view[1] * height),
          w = Math.max(Math.round(view[2] * width), 1),
          h = Math.max(Math.round(view[3] * height), 1);
        gl.viewport(x, y, w, h);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(x, y, w, h);
      };
      frame();
      if (sceneDepth) {
        // The output's own depth was not drawn: write the scene's into it.
        const resized = this.info.internalWidth !== width || this.info.internalHeight !== height;
        const program = resources.program(resized ? 'post/scene-depth-resized' : 'post/scene-depth', () => ({
          vertex: POST_VERTEX_GLSL_3D,
          fragment: resized ? POST_DEPTH_COPY_GLSL_3D : SCENE_DEPTH_COPY_GLSL_3D
        }));
        gl.useProgram(program.program);
        gl.bindVertexArray((this.#emptyVao ??= gl.createVertexArray()));
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.ALWAYS);
        gl.depthMask(true);
        gl.colorMask(false, false, false, false);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, sceneDepth);
        if (program.uniforms['uDepth']) gl.uniform1i(program.uniforms['uDepth'], 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindVertexArray(null);
        this.resetState();
        frame();
      }
      // The frame's shared units, as the scene left them; output allocation may have bound over one.
      const shadow = this.#shadowCount > 0 ? this.#shadowAtlas : (this.#shadowFallback ?? this.#shadowAtlas);
      if (shadow) {
        gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.shadow);
        gl.bindTexture(gl.TEXTURE_2D, shadow.texture);
      }
      if (this.#sceneDepthReady && this.#sceneDepth) {
        gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.sceneDepth);
        gl.bindTexture(gl.TEXTURE_2D, this.#sceneDepth.texture);
      }
      if (this.#tiledTexture) {
        gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.tiledLights);
        gl.bindTexture(gl.TEXTURE_2D, this.#tiledTexture);
      }
      const { fog, environment } = this.#afterPostScene;
      if (environment) resources.bindCube(TEXTURE_UNITS_3D.environment, environment);
      this.#linearOutput = target !== undefined && !this.isPresentationTarget(target);
      this.#grabbed = false;
      const flags =
        colorProgramFlags(fog, 'none', environment !== undefined, this.#linearOutput) |
        // Cut-out materials spread their edge over the samples where the output is multisampled: only the canvas is.
        (output === null && this.#canvasMultisampled ? V.alphaToCoverage : 0);
      for (const item of items) this.draw(item, flags);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } finally {
      // Later passes and other users of the context draw without it.
      if (this.#coverage !== false && !gl.isContextLost()) gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      this.#coverage = false;
      resources.drawing = drawing;
      this.#frameMetrics.end(pass);
      this.resetState();
    }
  }
  /**
   * Multisampled storage for a post-processed scene of this size and color format: the most samples up to 4 that the
   * context lists for both the format and 24-bit depth. Undefined where it lists none, or once storage of a listed
   * count would not complete, after which this format is drawn single-sampled.
   */
  private multisample(width: number, height: number, format: number): Multisample3D | undefined {
    const gl = this.#gl;
    let samples = this.#sampleCounts.get(format);
    if (samples === undefined) {
      samples = 1;
      try {
        const color = gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array | null,
          depth = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, gl.SAMPLES) as Int32Array | null;
        if (color && depth)
          for (const count of color) if (count > samples && count <= 4 && depth.includes(count)) samples = count;
      } catch {
        samples = 1;
      }
      this.#sampleCounts.set(format, samples);
    }
    if (samples < 2) return undefined;
    const current = this.#multisample;
    if (
      current &&
      current.width === width &&
      current.height === height &&
      current.samples === samples &&
      current.format === format
    )
      return current;
    this.releaseMultisample();
    const framebuffer = gl.createFramebuffer(),
      color = gl.createRenderbuffer(),
      depth = gl.createRenderbuffer();
    const made = { framebuffer, color, depth, width, height, samples, format };
    if (!framebuffer || !color || !depth) {
      this.releaseMultisample(made);
      return undefined;
    }
    const previous = gl.getParameter(gl.RENDERBUFFER_BINDING) as WebGLRenderbuffer | null;
    gl.bindRenderbuffer(gl.RENDERBUFFER, color);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, width, height);
    gl.bindRenderbuffer(gl.RENDERBUFFER, previous);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!complete) {
      this.releaseMultisample(made);
      // A lost context says nothing about the device; ask again after it is restored.
      if (!gl.isContextLost()) this.#sampleCounts.set(format, 1);
      return undefined;
    }
    return (this.#multisample = made as Multisample3D);
  }
  private releaseMultisample(
    storage:
      | {
          readonly framebuffer: WebGLFramebuffer | null;
          readonly color: WebGLRenderbuffer | null;
          readonly depth: WebGLRenderbuffer | null;
        }
      | undefined = this.#multisample
  ): void {
    if (storage === this.#multisample) this.#multisample = undefined;
    if (!storage || this.isContextLost) return;
    const gl = this.#gl;
    if (storage.framebuffer) gl.deleteFramebuffer(storage.framebuffer);
    if (storage.color) gl.deleteRenderbuffer(storage.color);
    if (storage.depth) gl.deleteRenderbuffer(storage.depth);
  }
  private ensureGrab(mirror: boolean): SceneGrab3D | undefined {
    const gl = this.#gl;
    let grab = mirror ? this.#mirrorGrab : this.#grab;
    if (!grab) {
      const texture = gl.createTexture(),
        framebuffer = gl.createFramebuffer();
      if (!texture || !framebuffer) {
        if (texture) gl.deleteTexture(texture);
        if (framebuffer) gl.deleteFramebuffer(framebuffer);
        gl.activeTexture(gl.TEXTURE0);
        return undefined;
      }
      grab = { texture, framebuffer, width: 0, height: 0, format: 0 };
      if (mirror) this.#mirrorGrab = grab;
      else this.#grab = grab;
      gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.sceneColor);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    return grab;
  }
  /** Copy the output drawn so far into a texture on the scene-color unit. */
  private grabScene(target: RenderTarget3D | undefined, reflected: boolean, depth?: WebGLTexture): boolean {
    // A multisampled scene is resolved by the copy below, which a blit between these formats allows.
    const gl = this.#gl,
      source = target
        ? (this.#drawFramebuffer ?? this.#resources.target(target, this.isPresentationTarget(target)).framebuffer)
        : null;
    const width = target ? target.width : gl.drawingBufferWidth,
      height = target ? target.height : gl.drawingBufferHeight;
    const format = this.isPresentationTarget(target)
      ? gl.RGBA8
      : target
        ? target.format === 'rgba16f' && this.#resources.floatTargets
          ? gl.RGBA16F
          : gl.SRGB8_ALPHA8
        : this.#alpha
          ? gl.RGBA8
          : gl.RGB8;
    // Alternating a small mirror and an HDR scene would redefine the same texture twice
    // per reflection. Keep one extra allocation, capped at 1 MiB. Always copy fresh pixels.
    const mirror = reflected && width * height * (format === gl.RGBA16F ? 8 : 4) <= 1024 * 1024;
    const grab = this.ensureGrab(mirror);
    if (!grab) return false;
    gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.sceneColor);
    gl.bindTexture(gl.TEXTURE_2D, grab.texture);
    if (grab.width !== width || grab.height !== height || grab.format !== format) {
      if (format === gl.RGBA16F)
        gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else if (format === gl.RGB8)
        gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      grab.width = width;
      grab.height = height;
      grab.format = format;
      gl.bindFramebuffer(gl.FRAMEBUFFER, grab.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, grab.texture, 0);
    }
    if (target) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, grab.framebuffer);
      if ((grab.depth ?? null) !== (depth ?? null)) {
        gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth ?? null, 0);
        grab.depth = depth ?? null;
      }
      const mask = gl.COLOR_BUFFER_BIT | (depth ? gl.DEPTH_BUFFER_BIT : 0);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, mask, gl.NEAREST);
      if (depth) {
        gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.sceneDepth);
        gl.bindTexture(gl.TEXTURE_2D, depth);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, source);
    } else {
      // The canvas may be antialiased; a texture copy reads its resolved image.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
    }
    gl.activeTexture(gl.TEXTURE0);
    return true;
  }
  #grab: SceneGrab3D | undefined;
  #mirrorGrab: SceneGrab3D | undefined;
  #grabbed = false;
  /** Stands for every plain opaque material while drawing depth only. */
  readonly #plainDepth = {} as Material3D;
  private resetState(): void {
    const gl = this.#gl;
    this.#appliedProgram = undefined;
    this.#appliedMaterial = undefined;
    this.#program = undefined;
    this.#cull = '';
    this.#blend = '';
    this.#depthTest = undefined;
    this.#depthWrite = undefined;
    this.#coverage = undefined;
    this.#offset = undefined;
    this.#frontCw = false;
    if (this.#gl.isContextLost()) return;
    gl.frontFace(gl.CCW);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
  }
  /** std140 blocks stay active even when unused, so the buffer must be bound before the shadow pass. */
  private bindFrameBlock(): void {
    const gl = this.#gl;
    if (!this.#frameBuffer) {
      this.#frameBuffer = gl.createBuffer();
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.#frameBuffer);
      gl.bufferData(gl.UNIFORM_BUFFER, this.#frameData.byteLength, gl.DYNAMIC_DRAW);
    }
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.#frameBuffer);
  }
  private uploadFrameBlock(): void {
    const gl = this.#gl;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.#frameBuffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.#frameData);
  }

  // ---- shadows -------------------------------------------------------------
  readonly #shadowSlots = new Map<Light3D, number>();
  private createShadowAtlas(size: number): ShadowAtlas3D {
    const gl = this.#gl;
    const texture = gl.createTexture(),
      framebuffer = gl.createFramebuffer();
    if (!texture || !framebuffer) {
      if (texture) gl.deleteTexture(texture);
      if (framebuffer) gl.deleteFramebuffer(framebuffer);
      throw new World3DError('WORLD3D_CONTEXT_LOST', 'shadow atlas');
    }
    gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.shadow);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { texture, framebuffer, size };
  }
  private renderShadows(camera: Camera3D, enabled: boolean): void {
    const gl = this.#gl;
    // A shadow-free reflection can run before the main view. Keep its comparison sampler complete
    // without replacing the full atlas needed by the next pass.
    const atlas = enabled
      ? (this.#shadowAtlas ??= this.createShadowAtlas(this.#shadowAtlasSize))
      : (this.#shadowFallback ??= this.createShadowAtlas(1));
    this.#shadowCount = 0;
    gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.shadow);
    gl.bindTexture(gl.TEXTURE_2D, atlas.texture);
    const plans = planShadows3D(this.#frameData, this.#list, atlas.size, enabled, false, this.#shadowSlots, camera);
    if (plans.length === 0) return;
    const pass =
      this.#viewIndex < 0
        ? undefined
        : this.#frameMetrics.begin(
            this.#viewKind,
            this.#viewIndex,
            'shadow',
            atlas.size,
            atlas.size,
            plans.map(plan => plan.tile)
          );
    try {
      // Unbind the atlas while rendering into it to avoid a feedback loop.
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, atlas.framebuffer);
      gl.viewport(0, 0, atlas.size, atlas.size);
      gl.depthMask(true);
      this.#depthWrite = true;
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 4);
      gl.colorMask(false, false, false, false);
      for (const plan of plans) {
        gl.viewport(plan.x, plan.y, plan.tile, plan.tile);
        gl.scissor(plan.x, plan.y, plan.tile, plan.tile);
        this.#lightMatrix = plan.matrix;
        for (const mesh of plan.casters) this.drawDepth(mesh, plan.slot);
      }
      gl.colorMask(true, true, true, true);
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.shadow);
      gl.bindTexture(gl.TEXTURE_2D, atlas.texture);
      this.#shadowCount = plans.length;
      this.#program = undefined;
      this.#appliedProgram = undefined;
    } finally {
      this.#frameMetrics.end(pass);
    }
  }
  private ensureSceneDepth(width: number, height: number) {
    const gl = this.#gl;
    let entry = this.#sceneDepth;
    if (!entry || entry.width !== width || entry.height !== height) {
      if (entry) {
        if (this.#grab?.depth === entry.texture) {
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.#grab.framebuffer);
          gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, null, 0);
          this.#grab.depth = null;
        }
        gl.deleteTexture(entry.texture);
        gl.deleteFramebuffer(entry.framebuffer);
        this.#sceneDepth = undefined;
      }
      const texture = gl.createTexture(),
        framebuffer = gl.createFramebuffer();
      if (!texture || !framebuffer) {
        if (texture) gl.deleteTexture(texture);
        if (framebuffer) gl.deleteFramebuffer(framebuffer);
        return undefined;
      }
      gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.sceneDepth);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      entry = this.#sceneDepth = { texture, framebuffer, width, height };
    }
    return entry;
  }
  /** Draw the depth of the opaque scene, as the camera sees it, into a texture of the output's size. */
  private renderSceneDepth(camera: Camera3D, target: RenderTarget3D | undefined): boolean {
    const gl = this.#gl,
      width = target ? target.width : gl.drawingBufferWidth,
      height = target ? target.height : gl.drawingBufferHeight;
    const view = this.viewport;
    const viewWidth = view ? Math.max(Math.round(view[2] * width), 1) : width;
    const viewHeight = view ? Math.max(Math.round(view[3] * height), 1) : height;
    const pass = this.#frameMetrics.begin(this.#viewKind, this.#viewIndex, 'depth-prepass', width, height);
    try {
      const entry = this.ensureSceneDepth(width, height);
      if (!entry) return false;
      // The texture must not be bound for reading while it is drawn into.
      gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.sceneDepth);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, entry.framebuffer);
      if (view) gl.viewport(Math.round(view[0] * width), Math.round(view[1] * height), viewWidth, viewHeight);
      else gl.viewport(0, 0, width, height);
      gl.depthMask(true);
      this.#depthWrite = true;
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      this.#lightMatrix = camera.viewProjectionMatrix;
      // Keep the camera view's face culling and material offset.
      for (const item of this.#list.opaque) {
        if (
          item.geometry.topology === 'triangles' &&
          item.material.depthWrite &&
          !item.material.billboard &&
          !item.material.screenSpace
        )
          this.draw(item, 0, 'scene');
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.sceneDepth);
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      this.#program = undefined;
      this.#appliedProgram = undefined;
      return true;
    } finally {
      this.#frameMetrics.end(pass);
    }
  }
  /**
   * Take the depth of what the scene has drawn so far for its soft surfaces, and add what the scene leaves out or draws
   * after it. The scene's framebuffer is bound again.
   */
  private copySceneDepth(camera: Camera3D, target: RenderTarget3D): void {
    const gl = this.#gl,
      { texture, framebuffer, width, height } = this.#sceneDepth!,
      scene = this.#resources.target(target).framebuffer;
    gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.sceneDepth);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    if (this.sceneDepthPlan.patched) {
      const { roles } = this.sceneDepthPlan,
        { opaque } = this.#list;
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      this.#lightMatrix = camera.viewProjectionMatrix;
      for (let i = 0; i < roles.length; i++) if (roles[i]! & PATCH_3D) this.draw(opaque[i]!, 0, 'scene');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
    gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.sceneDepth);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    this.#sceneDepthReady = true;
  }
  private readonly depthItem: RenderItem3D = {
    mesh: undefined as unknown as Mesh3D,
    geometry: undefined as unknown as Geometry3D,
    material: undefined as unknown as Material3D,
    start: 0,
    count: 0,
    depth: 0
  };
  /** Apart from `drawDepth`, whose every call would otherwise make room for what the callback here holds on to. */
  private drawMassDepth(mesh: MassInstances3D, slot: number): void {
    const mass = massSource3D(mesh).view(slot + 1),
      of = { ...this.depthItem, mesh, mass, massPart: 0 };
    eachMassDraw3D(mesh, mass, (geometry, material, start, count, massPart) => {
      if (geometry.topology === 'triangles' && material.visible && !material.isDisposed && !material.billboard)
        this.draw(Object.assign(of, { geometry, material, start, count, massPart }), 0, 'shadow');
    });
  }
  private drawDepth(mesh: Mesh3D, slot: number): void {
    const geometry = mesh.geometry,
      item = this.depthItem,
      groups = geometry.groups;
    if (isMass3D(mesh)) return this.drawMassDepth(mesh, slot);
    if (geometry.topology !== 'triangles') return;
    item.mesh = mesh;
    item.geometry = geometry;
    if (Array.isArray(mesh.material) && groups.length > 0) {
      for (const group of groups) {
        item.material = mesh.materialAt(group.materialIndex);
        item.start = group.start;
        item.count = group.count;
        if (item.material.visible && !item.material.isDisposed && !item.material.billboard)
          this.draw(item, 0, 'shadow');
      }
    } else {
      item.material = mesh.materialAt(0);
      item.start = 0;
      item.count = geometry.drawCount;
      if (item.material.visible && !item.material.isDisposed && !item.material.billboard) this.draw(item, 0, 'shadow');
    }
  }

  // ---- programs --------------------------------------------------------------
  private selectProgram(material: Material3D, variant: number): Program3D {
    let cache = this.#materialPrograms.get(material.id);
    if (!cache) {
      const unsubscribe = material.onDispose(() => {
        this.#materialPrograms.delete(material.id);
      });
      cache = { version: material.version, variants: new Map(), unsubscribe };
      this.#materialPrograms.set(material.id, cache);
    } else if (cache.version !== material.version) {
      cache.version = material.version;
      cache.variants.clear();
    }
    let program = cache.variants.get(variant);
    if (program) return program;
    const { key, sources } = this.programRequest(material, variant);
    try {
      program = this.#resources.program(key, sources);
    } catch (cause) {
      // A hook written for the color pass may name what a depth pass leaves out; such a depth program is drawn
      // without the hook, as before hooks ran there, until the material changes.
      if (
        !(cause instanceof World3DError && cause.code === 'WORLD3D_SHADER_FAILED') ||
        (variant & V.depthOnly) === 0 ||
        !hookDiscards3D(material.shader?.glsl)
      )
        throw cause;
      const plain = this.programRequest(material, variant, false);
      program = this.#resources.program(plain.key, plain.sources);
    }
    cache.variants.set(variant, program);
    return program;
  }
  private programRequest(material: Material3D, variant: number, depthHook = true): ProgramRequest3D {
    const depthOnly = (variant & V.depthOnly) !== 0;
    const defines = buildMaterialDefinesWebGL23D(material, variant, depthOnly);
    // A fragment hook that discards cuts the same holes into shadow and depth images, so it runs there too.
    const custom = depthOnly
        ? depthHook && hookDiscards3D(material.shader?.glsl)
          ? material.shader?.glsl
          : undefined
        : material.shader?.glsl,
      customVertex = material.shader?.glslVertex;
    const customNormal =
      depthOnly || material.shading === 'unlit' || material.shading === 'matcap'
        ? undefined
        : material.shader?.glslNormal;
    if (custom !== undefined) defines.push('CUSTOM_FRAGMENT');
    if (customVertex !== undefined) defines.push('CUSTOM_VERTEX');
    if (customNormal !== undefined) {
      defines.push('CUSTOM_NORMAL');
      if (material.shader?.normalRoughness) defines.push('NORMAL_ROUGHNESS');
    }
    // The vertex hook is given these places already; only a hook that runs for the pixels needs them carried on.
    if (material.shader?.objectSpace === true && (custom !== undefined || customNormal !== undefined))
      defines.push('OBJECT_SPACE');
    // One key may come with other pictures, never with another number of them in one program.
    const pictures = (custom ?? customVertex ?? customNormal) ? customTextures3D(material.shader) : 0,
      declared = customTexturesGlsl3D(pictures);
    if (pictures > 0) defines.push('CUSTOM_TEXTURES ' + pictures);
    if ((variant & V.mass) !== 0) {
      const { key, sources } = this.programRequest(material, variant & ~(V.mass | V.massFading), depthHook),
        fading = (variant & V.massFading) !== 0,
        impostor = material.extension?.program.key === IMPOSTOR_SHADER_KEY_3D;
      return {
        key: 'MASS' + (fading ? '_FADING ' : ' ') + (impostor ? 'IMPOSTOR ' : '') + key,
        sources: () => massSources3D(sources(), fading, impostor)
      };
    }
    return {
      key:
        defines.join(' ') +
        (custom === undefined && customVertex === undefined && customNormal === undefined
          ? ''
          : '|' + material.shader!.key),
      sources: () =>
        pictures === 0
          ? buildMaterialShader3D(defines, custom, customVertex, customNormal)
          : buildMaterialShader3D(
              defines,
              custom === undefined ? undefined : declared + custom,
              customVertex === undefined ? undefined : declared + customVertex,
              customNormal === undefined || custom !== undefined ? customNormal : declared + customNormal
            )
    };
  }
  private applyMaterial(program: Program3D, material: Material3D, depthOnly: boolean, turn: TangentTurn3D): void {
    this.#resources.adaptiveMaps = detailMaterial3D(material, this.#list);
    if (program.uniforms['uImpostor']) {
      applyImpostorWebGL23D(this.#gl, program, this.#resources, material);
      if (!depthOnly) this.#featureReport.set('impostor', 'active');
    } else {
      const program3D = material.extension?.program;
      if (program3D) this.#featureReport.set(program3D.feature ?? program3D.key, 'unavailable');
    }
    applyMaterialWebGL23D(this.#gl, program.uniforms, this.#resources, this.#scratch9, material, depthOnly, turn);
  }
  private applyState(material: Material3D, shadow: boolean, mirrored: boolean, coverage = false, mixed = false): void {
    const gl = this.#gl;
    if (coverage !== this.#coverage) {
      if (coverage) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      else gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      this.#coverage = coverage;
    }
    // Shadow maps draw both faces: closed and open meshes then cast alike.
    const cull = shadow || mixed || material.side === 'double' || material.billboard ? 'none' : material.side;
    if (cull !== this.#cull) {
      if (cull === 'none') gl.disable(gl.CULL_FACE);
      else {
        gl.enable(gl.CULL_FACE);
        gl.cullFace(cull === 'back' ? gl.FRONT : gl.BACK);
      }
      this.#cull = cull;
    }
    if (mirrored !== this.#frontCw) {
      gl.frontFace(mirrored ? gl.CW : gl.CCW);
      this.#frontCw = mirrored;
    }
    // Shadow maps always test and write depth, as on WebGPU, whatever the material asks of its own passes.
    const depthTest = shadow || material.depthTest,
      depthWrite = shadow || material.depthWrite;
    if (depthTest !== this.#depthTest) {
      if (depthTest) gl.enable(gl.DEPTH_TEST);
      else gl.disable(gl.DEPTH_TEST);
      this.#depthTest = depthTest;
    }
    if (depthWrite !== this.#depthWrite) {
      gl.depthMask(depthWrite);
      this.#depthWrite = depthWrite;
    }
    if (shadow) return;
    const blend = material.alphaMode === 'blend' ? material.blending : 'off';
    if (blend !== this.#blend) {
      if (blend === 'off') gl.disable(gl.BLEND);
      else {
        gl.enable(gl.BLEND);
        if (blend === 'additive') gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ZERO, gl.ONE);
        else if (blend === 'multiply') gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE);
        else if (blend === 'premultiplied') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        else gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      this.#blend = blend;
    }
    const offset = material.polygonOffset;
    if (offset !== this.#offset) {
      if (offset) {
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(offset[0], offset[1]);
      } else gl.disable(gl.POLYGON_OFFSET_FILL);
      this.#offset = offset;
    }
  }

  // ---- drawing -----------------------------------------------------------------
  private meshProgramVariant(
    mesh: Mesh3D | undefined,
    geometry: Geometry3D,
    material: Material3D,
    variant: number,
    morphAttributes: number,
    receiveShadow = mesh?.receiveShadow ?? true,
    massPart = -1
  ): number {
    const depthOnly = (variant & V.depthOnly) !== 0;
    const instanced = mesh?.isInstanced === true,
      skinned =
        mesh?.skeleton !== undefined &&
        geometry.getAttribute('joints') !== undefined &&
        geometry.getAttribute('weights') !== undefined;
    if (geometry.getAttribute('normal')) variant |= V.normal;
    // Baked instances already fill the vertex inputs both backends can count on; they do without tangents, vertex colors and second coordinates.
    const baked = mesh instanceof SkinnedInstancedMesh3D && mesh.skeleton === undefined;
    if (geometry.getAttribute('tangent') && !baked) variant |= V.tangent;
    if (geometry.getAttribute('uv1') && !baked) {
      variant |= V.uv1;
      // A texture's coordinate set can change without changing the material version.
      if (!depthOnly && material.occlusionMap?.channel === 1) variant |= V.occlusionSecond;
      if (!depthOnly && material.emissiveMap?.channel === 1) variant |= V.emissiveSecond;
      if (!depthOnly && material.lightMap?.channel === 1) variant |= V.lightSecond;
    }
    if (geometry.getAttribute('uv')) {
      variant |= V.uv;
      // A texture can change its source without changing the material version.
      if (!depthOnly && material.map?.source instanceof RenderTarget3D) variant |= V.mapFromTarget;
      const normals = depthOnly ? undefined : material.normalMap?.source;
      if (isBlockPixels3D(normals) && normals.format === 'bc5') variant |= V.normalTwoChannel;
    }
    if (material.vertexColors && geometry.getAttribute('color') && !baked) variant |= V.color;
    if (skinned) variant |= V.skin;
    if (morphAttributes > 0) variant |= V.morph | (morphAttributes === 2 ? V.morphNormals : 0);
    if (morphAttributes > 0 && mesh && manyMorphs3D(mesh, geometry)) variant |= V.manyMorphs;
    if (massPart >= 0) variant |= V.instancing | V.instanceColor | V.mass | ((massPart & 1) !== 0 ? V.massFading : 0);
    if (instanced) variant |= V.instancing | ((mesh as InstancedMesh3D).instanceColors ? V.instanceColor : 0);
    if (
      !skinned &&
      mesh instanceof SkinnedInstancedMesh3D &&
      geometry.getAttribute('joints') !== undefined &&
      geometry.getAttribute('weights') !== undefined
    )
      variant |= V.skinInstancing;
    if (instanced && mesh instanceof GpuParticles3D) variant |= V.gpuParticles;
    if (geometry.topology === 'points') variant |= V.points;
    if (!depthOnly) {
      if (!(material.softness > 0)) variant &= ~V.softDepth;
      if (!receiveShadow) variant &= ~V.receiveShadow;
      if (!(material.transmission > 0)) variant &= ~V.transmission;
      if (material.alphaMode !== 'mask') variant &= ~V.alphaToCoverage;
    }
    return variant;
  }

  private draw(
    item: RenderItem3D,
    frameFlags: number,
    depthPass?: 'shadow' | 'scene',
    memberWorld?: Float32Array
  ): void {
    const depthOnly = depthPass !== undefined,
      shadow = depthPass === 'shadow';
    const gl = this.#gl,
      { mesh, geometry, material } = item,
      resources = this.#resources;
    requireDrawRange3D(item);
    const gpu: GeometryGpu3D = resources.geometry(geometry);
    const flags = depthOnly
      ? V.depthOnly
      : frameFlags |
        (this.#sceneDepthReady ? V.softDepth : 0) |
        (this.#shadowCount > 0 ? V.receiveShadow : 0) |
        (this.#grabbed ? V.transmission : 0);
    let variant = this.meshProgramVariant(
      mesh,
      geometry,
      material,
      flags,
      gpu.morph?.attributes ?? 0,
      mesh.receiveShadow,
      item.mass ? item.massPart : -1
    );
    if (memberWorld) variant &= ~V.instancing;
    else if (
      resources.hasPendingPrograms &&
      mesh instanceof AutoBatchMesh3D &&
      material.shader === undefined &&
      resources.canUsePreparedAlternative(
        this.programRequest(material, variant).key,
        this.programRequest(material, variant & ~V.instancing).key
      )
    ) {
      // A linked ordinary program can draw these same transforms while the batch program is pending.
      // Authored instance meshes and custom shaders may rely on per-instance attributes or gl_InstanceID.
      for (let i = 0; i < mesh.count; i++)
        this.draw(item, frameFlags, depthPass, mesh.instanceMatrices.subarray(i * 16, i * 16 + 16));
      return;
    }
    const instanced = (variant & V.instancing) !== 0,
      skinned = (variant & V.skin) !== 0;
    const crowd = (variant & V.skinInstancing) !== 0 ? (mesh as SkinnedInstancedMesh3D) : undefined;
    // Shadow maps draw both faces, and the members of a folded batch never mirror.
    const winding =
      !shadow &&
      (instanced || skinned) &&
      !(mesh instanceof AutoBatchMesh3D) &&
      showsOneSide3D(material, geometry.topology)
        ? windingOf3D(mesh, skinned)
        : KEEPS_WINDING_3D;
    // No culling fits parts that turn both ways: the shader leaves out the side that is not shown.
    if (winding === MIXED_WINDING_3D) variant |= material.side === 'back' ? V.discardNear : V.discardFar;
    const program = this.selectProgram(material, variant),
      u = program.uniforms,
      frame = this.#list.frame;
    if (program !== this.#program) {
      gl.useProgram(program.program);
      this.#program = program;
    }
    // Texture units are shared by all programs, so material state is reapplied
    // whenever either the program or the material differs from the previous draw.
    // In a shadow pass an opaque material without a vertex hook contributes nothing but its
    // program, so casters that share the program need no per-material work.
    const applied =
      depthOnly &&
      material.alphaMode === 'opaque' &&
      material.shader === undefined &&
      material.extension?.program.key !== IMPOSTOR_SHADER_KEY_3D
        ? this.#plainDepth
        : material;
    // Baked instances are drawn without the tangents of their geometry, which may turn the relief of the normal map.
    const turn =
      !depthOnly && material.normalMap !== undefined && (variant & V.tangent) === 0
        ? tangentsTurn3D(geometry, material.map)
        : NO_TURN3D;
    const world = memberWorld ?? placeOf3D(mesh);
    // The bones place a skin, and a billboard is laid out facing the camera whatever its matrix mirrors.
    const sign = skinned ? 1 : windingSign3D(mesh, world);
    const mirrored = (!material.billboard && sign < 0) !== (winding === TURNS_WINDING_3D);
    const face = drawnFace3D(mirrored, material.wireframe || geometry.topology !== 'triangles');
    if (u['uLines'] && (program !== this.#appliedProgram || face !== this.#appliedFace))
      gl.uniform1f(u['uLines'], face);
    this.#appliedFace = face;
    if (program !== this.#appliedProgram || applied !== this.#appliedMaterial || turn !== this.#appliedTurn) {
      this.applyMaterial(program, material, depthOnly, turn);
      this.#appliedProgram = program;
      this.#appliedMaterial = applied;
      this.#appliedTurn = turn;
    }
    if (depthOnly && u['uDepthViewProjection'])
      gl.uniformMatrix4fv(u['uDepthViewProjection'], false, this.#lightMatrix);
    this.applyState(material, shadow, mirrored, (variant & V.alphaToCoverage) !== 0, winding === MIXED_WINDING_3D);
    if (skinned) {
      const bones = resources.bones(mesh.skeleton!, frame);
      gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.bones);
      gl.bindTexture(gl.TEXTURE_2D, bones);
      if (u['uBindMatrix']) gl.uniformMatrix4fv(u['uBindMatrix'], false, mesh.bindMatrix);
      if (u['uModel']) gl.uniformMatrix4fv(u['uModel'], false, IDENTITY4);
    } else {
      if (crowd) {
        // Creating the table binds another unit, so fetch it before selecting this one.
        const table = resources.animations(crowd.animations);
        gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.bones);
        gl.bindTexture(gl.TEXTURE_2D, table);
      }
      if (u['uModel']) gl.uniformMatrix4fv(u['uModel'], false, world);
      if (u['uNormalMatrix']) {
        // A folded member drawn on its own carries normals as the instanced program does: by the inverse transpose.
        placedNormal3D(this.#scratch9, world, sign);
        gl.uniformMatrix3fv(u['uNormalMatrix'], false, this.#scratch9);
      }
    }
    if (gpu.morph) this.applyMorph(program, mesh, gpu);
    // Baked instances take their morph weights from the table; the shader only needs to know how many targets to read.
    if (gpu.morph && crowd && u['uMorphCount'])
      gl.uniform1i(
        u['uMorphCount'],
        Math.min(crowd.maxMorphInfluences, crowd.animations.morphCount, geometry.morphTargets.length)
      );
    const wire =
      material.wireframe && !shadow && geometry.topology === 'triangles' ? resources.wireframe(geometry) : undefined;
    if (item.mass) return this.drawMass(item, item.mass, gpu, wire, !depthOnly);
    gl.bindVertexArray(instanced ? resources.instances(mesh as InstancedMesh3D, frame) : wire ? wire.vao : gpu.vao);
    const topology = geometry.topology;
    const mode = wire
      ? gl.LINES
      : topology === 'triangles'
        ? gl.TRIANGLES
        : topology === 'lines'
          ? gl.LINES
          : topology === 'line-strip'
            ? gl.LINE_STRIP
            : gl.POINTS;
    const instances = instanced ? drawnInstances3D(mesh as InstancedMesh3D) : 1;
    if (instances <= 0) return;
    if (wire) {
      // Wireframe draws the whole geometry: its edge list is not split by groups.
      if (instanced) {
        // The instance streams are bound in the mesh's own vertex array: it borrows the edge list for this draw.
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wire.buffer);
        gl.drawElementsInstanced(mode, wire.count, wire.type, 0, instances);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, resources.indexBuffer(geometry));
      } else gl.drawElements(mode, wire.count, wire.type, 0);
    } else if (gpu.indexed) {
      const bytes = gpu.indexType === gl.UNSIGNED_INT ? 4 : gpu.indexType === gl.UNSIGNED_SHORT ? 2 : 1;
      if (instanced) gl.drawElementsInstanced(mode, item.count, gpu.indexType, item.start * bytes, instances);
      else gl.drawElements(mode, item.count, gpu.indexType, item.start * bytes);
    } else if (instanced) gl.drawArraysInstanced(mode, item.start, item.count, instances);
    else gl.drawArrays(mode, item.start, item.count);
    if (this.#viewIndex >= 0)
      this.#frameMetrics.record(1, mode === gl.TRIANGLES ? Math.floor(item.count / 3) * instances : 0);
    if (!depthOnly) {
      this.info.drawCalls++;
      if (mode === gl.TRIANGLES) this.info.triangles += (item.count / 3) * instances;
    }
  }
  /** One draw for each run of rows of a mass: first those among all the rows, then the ones picked for the view. */
  private drawMass(
    { mesh, geometry, start, count, massPart }: RenderItem3D,
    { ranges, starts }: MassView3D,
    gpu: GeometryGpu3D,
    wire: { readonly buffer: WebGLBuffer; readonly count: number; readonly type: number } | undefined,
    shown: boolean
  ): void {
    const gl = this.#gl,
      resources = this.#resources,
      triangles = !wire && geometry.topology === 'triangles' ? count / 3 : 0,
      topology = wire ? 'lines' : geometry.topology,
      mode =
        topology === 'triangles'
          ? gl.TRIANGLES
          : topology === 'lines'
            ? gl.LINES
            : topology === 'line-strip'
              ? gl.LINE_STRIP
              : gl.POINTS,
      type = wire ? wire.type : gpu.indexed ? gpu.indexType : 0,
      offset = wire ? 0 : start * (type === gl.UNSIGNED_INT ? 4 : type === gl.UNSIGNED_SHORT ? 2 : 1);
    if (shown) this.#featureReport.set('mass', 'active');
    gl.bindVertexArray(resources.massVertices(geometry));
    if (wire) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wire.buffer);
    let bound = -1;
    for (let i = starts[massPart!]!; i < starts[massPart! + 1]!; i++) {
      const at = i * MASS_RANGE_STRIDE_3D,
        picked = ranges[at + 2]!,
        rows = ranges[at + 4]!;
      if (picked !== bound) this.#massRows.bind(mesh as MassInstances3D, this.#list.frame, picked === 1);
      bound = picked;
      this.#massRows.point(ranges[at + 3]!);
      if (type !== 0) gl.drawElementsInstanced(mode, wire ? wire.count : count, type, offset, rows);
      else gl.drawArraysInstanced(mode, start, count, rows);
      if (this.#viewIndex >= 0) this.#frameMetrics.record(1, Math.floor(triangles) * rows);
      if (shown) {
        this.info.drawCalls++;
        this.info.triangles += triangles * rows;
      }
    }
    if (wire) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, resources.indexBuffer(geometry));
  }
  /** Upload the strongest morph influences; the shader blends at most a fixed number. */
  private applyMorph(program: Program3D, mesh: Mesh3D, gpu: GeometryGpu3D): void {
    const gl = this.#gl,
      u = program.uniforms,
      morph = gpu.morph!,
      weights = mesh.morphWeights;
    const many = manyMorphs3D(mesh, mesh.geometry),
      limit = many ? mesh.maxMorphInfluences : MAX_MORPH_INFLUENCES_3D,
      indices = many ? this.#manyMorphIndices : this.#morphIndices,
      values = many ? this.#manyMorphWeights : this.#morphWeights;
    let count = 0;
    for (let i = 0; i < weights.length; i++) {
      const weight = weights[i]!;
      // A weight that is no number moves nothing, as in native games; one would take the whole mesh with it.
      if (weight === 0 || !Number.isFinite(weight)) continue;
      if (count < limit) {
        indices[count] = i;
        values[count] = weight;
        count++;
        continue;
      }
      // Replace the weakest selected influence when this one is stronger.
      let weakest = 0;
      for (let k = 1; k < count; k++) if (Math.abs(values[k]!) < Math.abs(values[weakest]!)) weakest = k;
      if (Math.abs(weight) > Math.abs(values[weakest]!)) {
        indices[weakest] = i;
        values[weakest] = weight;
      }
    }
    gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNITS_3D.morph);
    gl.bindTexture(gl.TEXTURE_2D, morph.texture);
    if (u['uMorphLayout']) gl.uniform3i(u['uMorphLayout'], morph.vertexCount, morph.width, morph.attributes);
    if (u['uMorphCount']) gl.uniform1i(u['uMorphCount'], count);
    if (u['uMorphIndices']) gl.uniform1iv(u['uMorphIndices'], indices);
    if (u['uMorphWeights']) gl.uniform1fv(u['uMorphWeights'], values);
  }
  private drawSkybox(texture: CubeTexture3D, intensity: number, camera: Camera3D): void {
    const gl = this.#gl,
      program = this.#resources.program('skybox', () => SKYBOX_SHADER_3D),
      u = program.uniforms;
    gl.useProgram(program.program);
    this.#program = program;
    this.#appliedProgram = undefined;
    this.#resources.bindCube(TEXTURE_UNITS_3D.environment, texture);
    if (!mat4Invert(this.#scratch16, camera.viewProjectionMatrix)) return;
    if (u['uInverseViewProjection']) gl.uniformMatrix4fv(u['uInverseViewProjection'], false, this.#scratch16);
    if (u['uOutput'])
      gl.uniform4f(
        u['uOutput'],
        intensity,
        this.#linearOutput ? 1 : 0,
        this.exposure,
        this.#frameToneMapping === 'aces' ? 2 : this.#frameToneMapping === 'reinhard' ? 1 : 0
      );
    gl.disable(gl.CULL_FACE);
    this.#cull = 'none';
    gl.disable(gl.BLEND);
    this.#blend = 'off';
    gl.enable(gl.DEPTH_TEST);
    this.#depthTest = true;
    gl.depthMask(false);
    this.#depthWrite = false;
    gl.bindVertexArray((this.#emptyVao ??= gl.createVertexArray()));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.#viewIndex >= 0) this.#frameMetrics.record(1, 1);
    this.info.drawCalls++;
    // Restore the scene environment binding the skybox may have replaced.
    const environment = this.#lastEnvironment;
    if (environment && environment !== texture) this.#resources.bindCube(TEXTURE_UNITS_3D.environment, environment);
  }
  #lastEnvironment: CubeTexture3D | undefined;
  #linearOutput = false;
  #appliedProgram: Program3D | undefined;
  #appliedMaterial: Material3D | undefined;
  #appliedTurn = NO_TURN3D;
  #appliedFace = 0;

  private assertReadbackAvailable(): void {
    if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
    if (this.isContextLost) throw new World3DError('WORLD3D_CONTEXT_LOST', 'readback');
  }
  private readFramebuffer(
    framebuffer: WebGLFramebuffer | null,
    x: number,
    y: number,
    width: number,
    height: number
  ): Uint8Array {
    const gl = this.#gl,
      out = new Uint8Array(width * height * 4);
    const previousRead = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
    try {
      gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    } finally {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previousRead);
    }
    return out;
  }
  /** Read back RGBA8 pixels of the last frame; requires preserveDrawingBuffer or a call right after render(). */
  readPixels(x = 0, y = 0, width = this.#gl.drawingBufferWidth, height = this.#gl.drawingBufferHeight): Uint8Array {
    this.assertReadbackAvailable();
    return this.readFramebuffer(null, x, y, width, height);
  }
  /** RGBA8 pixels of a render target, top row first. Resolves immediately on WebGL2. */
  async readRenderTargetPixels(target: RenderTarget3D): Promise<Uint8Array> {
    this.assertReadbackAvailable();
    const width = target.width,
      height = target.height;
    if (target.format === 'rgba16f')
      throw new World3DError('WORLD3D_INPUT_INVALID', 'half-float targets cannot be read back as bytes');
    const rows = this.readFramebuffer(this.#resources.target(target).framebuffer, 0, 0, width, height);
    const out = new Uint8Array(rows.length);
    // WebGL returns the bottom row first; flip to the shared top-first order.
    for (let y = 0; y < height; y++)
      out.set(rows.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4);
    return out;
  }
  private clearMaterialPrograms(): void {
    for (const entry of this.#materialPrograms.values()) entry.unsubscribe();
    this.#materialPrograms.clear();
  }
  /** Check one of the six original compressed formats, with the same color space rules as supportsBlockFormat. */
  supportsCompressedFormat(format: CompressedFormat3D, colorSpace?: TextureColorSpace3D): boolean {
    return this.supportsBlockFormat(format, colorSpace);
  }
  /**
   * True when textures in this compressed format can be used on this device, in `colorSpace`, or in both colour
   * spaces when it is left out. BC1 and BC3 need an extension of their own for sRGB textures, which some devices
   * lack while offering the linear formats. BC5 and BC6H have no sRGB variant and count as usable without it.
   */
  supportsBlockFormat(format: BlockFormat3D, colorSpace?: TextureColorSpace3D): boolean {
    const resources = this.#resources;
    return samplesFormat3D((name, srgb) => resources.compressedFormat(name, srgb) !== undefined, format, colorSpace);
  }
  /** Release every GPU object and detach from the canvas. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#frameMetrics.reset(this.isContextLost);
    const gl = this.#gl;
    this.canvas.removeEventListener('webglcontextlost', this.#onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.#onRestored);
    this.#list.clear();
    this.#presentationTarget?.dispose();
    this.#presentationTarget = undefined;
    this.clearMaterialPrograms();
    if (this.isContextLost) {
      this.#plan.forgetDevice();
      this.#post?.dispose(true);
      this.#post = undefined;
      this.#multisample = undefined;
      this.#resources.reset();
      return;
    }
    this.#plan.dispose();
    this.#post?.dispose();
    this.#post = undefined;
    this.#resources.dispose();
    this.#massRows.retire(Infinity);
    if (this.#frameBuffer) gl.deleteBuffer(this.#frameBuffer);
    if (this.#tiledTexture) gl.deleteTexture(this.#tiledTexture);
    this.#tiledTexture = null;
    if (this.#emptyVao) gl.deleteVertexArray(this.#emptyVao);
    for (const atlas of [this.#shadowAtlas, this.#shadowFallback]) {
      if (!atlas) continue;
      gl.deleteTexture(atlas.texture);
      gl.deleteFramebuffer(atlas.framebuffer);
    }
    this.#shadowAtlas = this.#shadowFallback = undefined;
    for (const grab of [this.#grab, this.#mirrorGrab]) {
      if (!grab) continue;
      gl.deleteTexture(grab.texture);
      gl.deleteFramebuffer(grab.framebuffer);
    }
    this.#grab = this.#mirrorGrab = undefined;
    if (this.#sceneDepth) {
      gl.deleteTexture(this.#sceneDepth.texture);
      gl.deleteFramebuffer(this.#sceneDepth.framebuffer);
      this.#sceneDepth = undefined;
    }
    this.releaseMultisample();
  }
}

/** Makes a renderer that draws 3D scenes with WebGL2. */
export function createWebGL2Renderer3D(options: WebGL2Renderer3DOptions): WebGL2Renderer3D {
  return new WebGL2Renderer3D(options);
}
