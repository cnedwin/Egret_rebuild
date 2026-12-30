// SPDX-License-Identifier: Apache-2.0
// WebGL2 side of the world3d post-processing chain. The renderer draws the
// scene into `scene`, then run() blooms, grades and anti-aliases it into the
// canvas or the caller's target.
import { World3DError } from '../../rendering/world3d/core3D.js';
import { Material3D } from '../../rendering/world3d/Material3D.js';
import { RenderTarget3D } from '../../rendering/world3d/Texture3D.js';
import type { Texture3D } from '../../rendering/world3d/Texture3D.js';
import type { ToneMapping3D } from './frame3D.js';
import type { GpuResources3D, Program3D } from './gpuResources3D.js';
import {
  POST_COPY_GLSL_3D,
  POST_DATA_VECTORS_3D,
  POST_DOF_GLSL_3D,
  postDownGlsl3D,
  POST_FXAA_GLSL_3D,
  POST_SSAO_GLSL_3D,
  POST_UPSCALE_GLSL_3D,
  POST_UP_GLSL_3D,
  POST_VERTEX_GLSL_3D,
  bloomLevelCount3D,
  postCompositeGlsl3D,
  postPassGlsl3D,
  postSettleGlsl3D,
  writeCompositeParams3D
} from './post3D.js';
import type { CustomPost3D, PostProcessSettings3D, PostView3D } from './post3D.js';
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { FRAME_EXT_OFFSETS_3D } from './frameExt3D.js';
import { readsPostData3D } from './postPass3D.js';
import type { PostPassNode3D } from './postPass3D.js';
import type { PostPart3D, PostViewState3D } from './postFrame3D.js';
import type { PostCompositePart3D } from './postEffects3D.js';
import type { PostPartContextWebGL23D } from './postPartWebGL23D.js';
import { isPostPass3D } from './postPlan3D.js';
import type { PostPlan3D, PostStep3D } from './postPlan3D.js';

interface Surface {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
  format: number;
}

const NONE = [0, 0, 0, 0] as const,
  DECODE = [0, 0, 1, 0] as const;
/** Frames a picture surface stays without use. */
const KEPT_FRAMES = 60;

/** What run() takes beside the settings when the plan is extended. */
export interface PostExtrasWebGL23D {
  readonly plan: PostPlan3D;
  camera: Camera3D;
  view: PostViewState3D;
  /** The frame's numbers, laid out as FRAME_EXT_OFFSETS_3D says. */
  readonly frame: Float32Array;
  /** Where in the output the view's picture goes, when that is not all of it. */
  part: PostPart3D | undefined;
}

export class PostChainWebGL23D {
  /** Half-float scene target the renderer draws into before run(). */
  readonly scene = new RenderTarget3D(1, 1, { format: 'rgba16f', depthTexture: true, name: 'world3d.post.scene' });
  /** Target and flat white material for the outline mask. */
  readonly mask = new RenderTarget3D(1, 1, { name: 'world3d.post.mask' });
  readonly maskMaterial = (() => {
    const material = new Material3D('unlit', { side: 'double' });
    material.fog = false;
    material.toneMapped = false;
    return material;
  })();
  readonly #gl: WebGL2RenderingContext;
  readonly #resources: GpuResources3D;
  readonly #levels: Surface[] = [];
  #ldr: Surface | undefined;
  #ao: Surface | undefined;
  #dof: Surface | undefined;
  #black: WebGLTexture | null = null;
  #dataTexture: WebGLTexture | null = null;
  #data: Float32Array | undefined;
  #partContext: { -readonly [K in keyof PostPartContextWebGL23D]: PostPartContextWebGL23D[K] } | undefined;
  readonly #params = new Float32Array(8);
  #view: PostView3D | undefined;
  #aoOn = false;
  #custom: Float32Array | undefined;
  #outline: PostProcessSettings3D | undefined;
  // The picture of an extended plan, and the surfaces it moves through.
  readonly #pictures: (Surface & { used: number })[] = [];
  #picture: WebGLTexture | null = null;
  /** What this frame's picture goes to, and which part of it is the view's. */
  #output: WebGLFramebuffer | null = null;
  #part: PostPart3D | undefined;
  #width = 1;
  #height = 1;
  #frame = 0;
  readonly #programs = new WeakMap<PostPassNode3D, Program3D>();
  readonly #sources = new Map<string, string[]>();
  #draws = 0;
  /** Frames since the plan was last extended. */
  #idle = 0;

  constructor(gl: WebGL2RenderingContext, resources: GpuResources3D) {
    this.#gl = gl;
    this.#resources = resources;
  }
  private surface(existing: Surface | undefined, width: number, height: number, format: number): Surface {
    const gl = this.#gl;
    if (existing && existing.width === width && existing.height === height && existing.format === format)
      return existing;
    const texture = existing?.texture ?? gl.createTexture(),
      framebuffer = existing?.framebuffer ?? gl.createFramebuffer();
    if (!texture || !framebuffer) throw new World3DError('WORLD3D_CONTEXT_LOST', 'post surface');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (format === gl.R8) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    else if (format === gl.RGBA16F)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, framebuffer, width, height, format };
  }
  /** Draw what this place of the composite needs. Undefined leaves the place empty. */
  private part(
    place: PostCompositePart3D['place'],
    extras: PostExtrasWebGL23D,
    settings: PostProcessSettings3D
  ): PostCompositePart3D | undefined {
    const part = extras.plan.partAt(place)?.composite;
    if (!part?.webgl2) return undefined;
    const c = (this.#partContext ??= {
      gl: this.#gl,
      settings,
      view: extras.view,
      frame: extras.frame,
      color: this.#picture!,
      width: 1,
      height: 1,
      program: (name, fragment) =>
        this.#resources.program('post/' + name, () => ({ vertex: POST_VERTEX_GLSL_3D, fragment })),
      draw: (target, width, height) => {
        const gl = this.#gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.viewport(0, 0, width, height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        this.#draws++;
      }
    });
    c.settings = settings;
    c.view = extras.view;
    c.frame = extras.frame;
    c.color = this.#picture!;
    c.width = this.#width;
    c.height = this.#height;
    return part.webgl2.record(c) ? part : undefined;
  }
  private pass(
    program: Program3D,
    source: WebGLTexture,
    framebuffer: WebGLFramebuffer | null,
    width: number,
    height: number,
    a: readonly [number, number, number, number],
    b: readonly [number, number, number, number]
  ): void {
    const gl = this.#gl,
      u = program.uniforms;
    gl.useProgram(program.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    const part = framebuffer === this.#output ? this.#part : undefined;
    if (part) {
      if (part.clear) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.viewport(part.x, part.bottom, part.width, part.height);
    } else gl.viewport(0, 0, width, height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source);
    if (u['uSource']) gl.uniform1i(u['uSource'], 0);
    if (u['uBloom']) gl.uniform1i(u['uBloom'], 1);
    if (u['uA']) gl.uniform4f(u['uA'], a[0], a[1], a[2], a[3]);
    if (u['uB']) gl.uniform4f(u['uB'], b[0], b[1], b[2], b[3]);
    // Depth-reading passes: units 2 and 3 are bound by run().
    if (u['uDepth']) gl.uniform1i(u['uDepth'], 2);
    if (u['uAo']) gl.uniform1i(u['uAo'], 3);
    if (u['uMask']) gl.uniform1i(u['uMask'], 4);
    const outline = this.#outline;
    if (u['uOutline'])
      gl.uniform4f(
        u['uOutline'],
        outline ? outline.outlineColor[0] : 0,
        outline ? outline.outlineColor[1] : 0,
        outline ? outline.outlineColor[2] : 0,
        outline ? outline.outlineThickness : 0
      );
    const view = this.#view;
    if (u['uInverseProjection'] && view) gl.uniformMatrix4fv(u['uInverseProjection'], false, view.inverseProjection);
    if (u['uFlags']) gl.uniform4f(u['uFlags'], 0, this.#aoOn ? 1 : 0, 1 / width, 1 / height);
    const customLocation = u['uPostCustom[0]'] ?? u['uPostCustom'];
    if (customLocation && this.#custom) gl.uniform4fv(customLocation, this.#custom);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // ---- the steps of an extended plan --------------------------------------------
  /** A surface of this size that is not the picture. Allocation binds on unit 0, which every pass binds itself. */
  private spare(width: number, height: number): Surface {
    const gl = this.#gl,
      format = this.#resources.floatTargets ? gl.RGBA16F : gl.RGBA8;
    let found: (Surface & { used: number }) | undefined;
    for (let i = this.#pictures.length - 1; i >= 0; i--) {
      const surface = this.#pictures[i]!;
      if (
        surface.width === width &&
        surface.height === height &&
        surface.format === format &&
        surface.texture !== this.#picture
      )
        found = surface;
      else if (this.#frame - surface.used > KEPT_FRAMES) {
        gl.deleteTexture(surface.texture);
        gl.deleteFramebuffer(surface.framebuffer);
        this.#pictures.splice(i, 1);
      }
    }
    if (!found) {
      gl.activeTexture(gl.TEXTURE0);
      found = { ...this.surface(undefined, width, height, format), used: 0 };
      this.#pictures.push(found);
    }
    found.used = this.#frame;
    return found;
  }
  private picture(texture: WebGLTexture, width: number, height: number): void {
    this.#picture = texture;
    this.#width = width;
    this.#height = height;
  }
  private bindAt(unit: number, texture: WebGLTexture | null): void {
    const gl = this.#gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  }
  /** A texture of the application, or black where there is none. */
  private bindOwn(unit: number, texture: Texture3D | undefined): void {
    if (texture && !texture.isDisposed) this.#resources.bindTexture(unit, texture);
    else this.bindAt(unit, this.#black);
  }
  /** The numbers behind postData(), on unit 7. One texture serves every pass, written ahead of each. */
  private bindData(data: Float32Array): void {
    const gl = this.#gl,
      values = (this.#data ??= new Float32Array(POST_DATA_VECTORS_3D * 4));
    values.set(data);
    values.fill(0, data.length);
    this.bindAt(7, (this.#dataTexture ??= gl.createTexture()));
    // The last upload may have left it on.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, POST_DATA_VECTORS_3D, 1, 0, gl.RGBA, gl.FLOAT, values);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }
  /** Draw the picture into a surface of the given size with one of the chain's own programs. */
  private through(key: string, fragment: () => string, width: number, height: number): void {
    const next = this.spare(width, height),
      program = this.#resources.program(key, () => ({ vertex: POST_VERTEX_GLSL_3D, fragment: fragment() }));
    this.pass(program, this.#picture!, next.framebuffer, width, height, NONE, NONE);
    this.picture(next.texture, width, height);
    this.#draws++;
  }
  /** Put what the composite would have added to the scene into the picture now, ahead of the steps that read it. */
  private settle(custom: CustomPost3D | undefined): void {
    this.#custom = custom?.uniforms;
    this.through(
      'post/settle' + (custom ? '|' + custom.key : ''),
      () => postSettleGlsl3D(custom?.glsl),
      this.#width,
      this.#height
    );
    this.#custom = undefined;
  }
  /** A pass of the application's list. Its program may fail: the pass is then left out from here on. */
  private listed(
    pass: PostPassNode3D,
    extras: PostExtrasWebGL23D,
    output: WebGLFramebuffer | null | undefined,
    decode: boolean
  ): boolean {
    const gl = this.#gl,
      resources = this.#resources,
      source = pass.glsl!;
    let program = this.#programs.get(pass);
    try {
      if (!program) {
        program = resources.program(this.nameOf(pass.key, source), () => ({
          vertex: POST_VERTEX_GLSL_3D,
          fragment: postPassGlsl3D(source, readsPostData3D(source))
        }));
        this.#programs.set(pass, program);
      }
    } catch (cause) {
      if (!(cause instanceof World3DError) || cause.code !== 'WORLD3D_SHADER_FAILED') throw cause;
      extras.plan.refused.set(pass.key, source);
      // The browser prints no message for a WebGL2 shader; say it once without losing the frame.
      if (typeof reportError === 'function') reportError(cause);
      return false;
    }
    const { frame, camera } = extras,
      F = FRAME_EXT_OFFSETS_3D,
      u = program.uniforms,
      width = this.#width,
      height = this.#height;
    const next = output === undefined ? this.spare(width, height) : undefined;
    // Before the pass binds its framebuffer: a texture of a render target may make that target first.
    if (u['customTexture0']) this.bindOwn(5, pass.textures[0]);
    if (u['customTexture1']) this.bindOwn(6, pass.textures[1]);
    if (u['uPostData']) this.bindData(pass.data!);
    gl.useProgram(program.program);
    if (u['customTexture0']) gl.uniform1i(u['customTexture0'], 5);
    if (u['customTexture1']) gl.uniform1i(u['customTexture1'], 6);
    if (u['uPostData']) gl.uniform1i(u['uPostData'], 7);
    if (u['uPostCustom']) gl.uniform4fv(u['uPostCustom'], pass.uniforms);
    if (u['uPreviousViewProjection'])
      gl.uniformMatrix4fv(u['uPreviousViewProjection'], false, frame, F.previousViewProjection, 16);
    if (u['uCameraMatrix']) gl.uniformMatrix4fv(u['uCameraMatrix'], false, camera.matrixWorld);
    if (u['uSize']) gl.uniform4f(u['uSize'], width, height, 1 / width, 1 / height);
    if (u['uResolution']) gl.uniform4fv(u['uResolution'], frame, F.size, 4);
    if (u['uTime']) gl.uniform4fv(u['uTime'], frame, F.time, 4);
    const m = camera.matrixWorld;
    if (u['uCameraPosition']) gl.uniform4f(u['uCameraPosition'], m[12]!, m[13]!, m[14]!, 1);
    if (u['uDecode']) gl.uniform1f(u['uDecode'], decode ? 1 : 0);
    this.pass(program, this.#picture!, next ? next.framebuffer : (output ?? null), width, height, NONE, NONE);
    if (next) this.picture(next.texture, width, height);
    this.#draws++;
    return true;
  }
  /** Another pass may come with the same key after this one has gone: its program has a number behind the name. */
  private nameOf(key: string, source: string): string {
    let sources = this.#sources.get(key);
    if (!sources) this.#sources.set(key, (sources = []));
    let at = sources.indexOf(source);
    if (at < 0) at = sources.push(source) - 1;
    return 'post/pass/' + key + (at > 0 ? '/' + (at + 1) : '');
  }
  private steps(steps: readonly PostStep3D[], extras: PostExtrasWebGL23D): void {
    for (const step of steps) {
      if (!isPostPass3D(step)) continue;
      if (step.custom) this.settle(step.custom);
      else this.listed(step, extras, undefined, false);
    }
  }
  /** The scene stage and the enlargement: from the scene's size to the output's. */
  private stageScene(
    extras: PostExtrasWebGL23D,
    ao: Surface | undefined,
    custom: CustomPost3D | undefined,
    width: number,
    height: number
  ): void {
    const { plan } = extras;
    if (ao && plan.settlesOcclusion) {
      const together = plan.settlesCustom && plan.scene.length === 0 ? custom : undefined;
      this.bindAt(3, ao.texture);
      this.#aoOn = true;
      this.settle(together);
      this.#aoOn = false;
      if (together) custom = undefined;
    }
    this.steps(plan.scene, extras);
    if (custom && plan.settlesCustom) this.settle(custom);
    if (this.#width !== width || this.#height !== height)
      this.through('post/upscale', () => POST_UPSCALE_GLSL_3D, width, height);
  }
  /** The display stage on the encoded picture; the last pass writes the output itself unless FXAA follows. */
  private stageDisplay(
    extras: PostExtrasWebGL23D,
    output: WebGLFramebuffer | null | undefined,
    outputEncodes: boolean
  ): void {
    const steps = extras.plan.display,
      last = steps.length - 1;
    for (let i = 0; i < last; i++) this.listed(steps[i] as PostPassNode3D, extras, undefined, false);
    if (this.listed(steps[last] as PostPassNode3D, extras, output, output !== undefined && outputEncodes)) return;
    if (output === undefined) return;
    const copy = this.#resources.program('post/copy', () => ({
      vertex: POST_VERTEX_GLSL_3D,
      fragment: POST_COPY_GLSL_3D
    }));
    this.pass(copy, this.#picture!, output, this.#width, this.#height, outputEncodes ? DECODE : NONE, NONE);
    this.#draws++;
  }
  /**
   * Process `sceneTexture` into `output` (null for the canvas).
   * `outputEncodes` is true when the output converts linear values to sRGB on write.
   */
  run(
    sceneTexture: WebGLTexture,
    depthTexture: WebGLTexture | undefined,
    maskTexture: WebGLTexture | undefined,
    view: PostView3D,
    width: number,
    height: number,
    output: WebGLFramebuffer | null,
    outputEncodes: boolean,
    settings: PostProcessSettings3D,
    toneMapping: ToneMapping3D,
    vao: WebGLVertexArrayObject | null,
    extras?: PostExtrasWebGL23D
  ): number {
    const gl = this.#gl,
      resources = this.#resources,
      // Everything of the scene stage works at the size the scene was drawn.
      innerWidth = extras?.plan.innerWidth ?? width,
      innerHeight = extras?.plan.innerHeight ?? height;
    gl.bindVertexArray(vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.depthMask(false);
    gl.colorMask(true, true, true, true);
    let draws = 0;
    this.#view = view;
    this.#aoOn = false;
    this.#custom = undefined;
    this.#outline = maskTexture ? settings : undefined;
    this.#output = output;
    this.#part = extras?.part;
    const useAo = settings.ssao && depthTexture !== undefined && settings.ssaoIntensity > 0;
    // Allocate before binding the shared units: allocation binds on the active unit.
    // The built-in composite samples only red. A custom shader can read every channel.
    const aoFormat = settings.custom?.glsl !== undefined ? gl.RGBA8 : gl.R8;
    const ao = useAo ? (this.#ao = this.surface(this.#ao, innerWidth, innerHeight, aoFormat)) : undefined;
    const hdrFormat = resources.floatTargets ? gl.RGBA16F : gl.RGBA8;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, depthTexture ?? null);
    gl.activeTexture(gl.TEXTURE0);
    if (ao) {
      const program = resources.program('post/ssao', () => ({
        vertex: POST_VERTEX_GLSL_3D,
        fragment: POST_SSAO_GLSL_3D
      }));
      this.pass(
        program,
        sceneTexture,
        ao.framebuffer,
        innerWidth,
        innerHeight,
        [Math.max(settings.ssaoRadius, 0.001), settings.ssaoIntensity, settings.ssaoBias, 0],
        [0, 0, 0, 0]
      );
      draws++;
    }
    // The hook needs depth; without a depth texture it is left out rather than reading garbage.
    let custom = depthTexture !== undefined && settings.custom?.glsl !== undefined ? settings.custom : undefined;
    this.#draws = 0;
    if (extras) {
      this.#frame++;
      this.#idle = 0;
      this.ensureBlack();
      this.picture(sceneTexture, innerWidth, innerHeight);
      this.stageScene(extras, ao, custom, width, height);
      if (extras.plan.settlesCustom) custom = undefined;
      sceneTexture = this.#picture!;
    } else if (this.#pictures.length > 0 && ++this.#idle > KEPT_FRAMES) {
      for (const surface of this.#pictures) {
        gl.deleteTexture(surface.texture);
        gl.deleteFramebuffer(surface.framebuffer);
      }
      this.#pictures.length = 0;
    }
    if (settings.dof && depthTexture !== undefined && settings.dofRadius > 0) {
      // Everything after this reads the blurred image as the scene.
      const dof = (this.#dof = this.surface(this.#dof, width, height, hdrFormat));
      const program = resources.program('post/dof', () => ({
        vertex: POST_VERTEX_GLSL_3D,
        fragment: POST_DOF_GLSL_3D
      }));
      this.pass(
        program,
        sceneTexture,
        dof.framebuffer,
        width,
        height,
        [settings.dofFocus, Math.max(settings.dofRange, 0.001), settings.dofRadius, 0],
        [0, 0, 0, 0]
      );
      sceneTexture = dof.texture;
      draws++;
    }
    if (extras && extras.plan.hdr.length > 0) {
      this.picture(sceneTexture, width, height);
      this.steps(extras.plan.hdr, extras);
      sceneTexture = this.#picture!;
    }
    let exposure: PostCompositePart3D | undefined, grade: PostCompositePart3D | undefined;
    if (extras && extras.plan.composite.length > 0) {
      this.picture(sceneTexture, width, height);
      exposure = this.part('exposure', extras, settings);
      grade = this.part('grade', extras, settings);
    }
    const levels = bloomLevelCount3D(settings, width, height);
    if (levels > 0) {
      const down = resources.program('post/down', () => ({ vertex: POST_VERTEX_GLSL_3D, fragment: postDownGlsl3D() }));
      // Only the first level picks what is bright, and it does so by the light the picture will show.
      const first = exposure
        ? resources.program('post/down+' + exposure.key, () => ({
            vertex: POST_VERTEX_GLSL_3D,
            fragment: postDownGlsl3D(exposure.webgl2!.glsl)
          }))
        : down;
      const up = resources.program('post/up', () => ({ vertex: POST_VERTEX_GLSL_3D, fragment: POST_UP_GLSL_3D }));
      let w = width,
        h = height,
        source = sceneTexture;
      for (let i = 0; i < levels; i++) {
        const sourceWidth = w,
          sourceHeight = h;
        w = Math.max(w >> 1, 1);
        h = Math.max(h >> 1, 1);
        const level = (this.#levels[i] = this.surface(this.#levels[i], w, h, hdrFormat));
        // After the allocation, which binds on the active unit.
        if (exposure && i === 0) {
          gl.useProgram(first.program);
          exposure.webgl2!.bind(gl, first);
        }
        this.pass(
          i === 0 ? first : down,
          source,
          level.framebuffer,
          w,
          h,
          [1 / sourceWidth, 1 / sourceHeight, settings.bloomThreshold, Math.min(Math.max(settings.bloomKnee, 0), 1)],
          [i === 0 ? 1 : 0, 0, 0, 0]
        );
        source = level.texture;
        draws++;
      }
      // Walk back up, adding each blurred level onto the next larger one.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = levels - 1; i > 0; i--) {
        const from = this.#levels[i]!,
          to = this.#levels[i - 1]!;
        this.pass(
          up,
          from.texture,
          to.framebuffer,
          to.width,
          to.height,
          [1 / from.width, 1 / from.height, 0, 0],
          [0, 0, 0, 0]
        );
        draws++;
      }
      gl.disable(gl.BLEND);
    }
    this.ensureBlack();
    const display = extras !== undefined && extras.plan.display.length > 0;
    // Allocate the intermediate before binding unit 1: allocation binds on the active unit.
    const encoded = display ? this.spare(width, height) : undefined;
    const ldr = settings.fxaa && !display ? (this.#ldr = this.surface(this.#ldr, width, height, gl.RGBA8)) : undefined;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, levels > 0 ? this.#levels[0]!.texture : this.#black);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, maskTexture ?? this.#black);
    gl.activeTexture(gl.TEXTURE3);
    this.#aoOn = ao !== undefined && !extras?.plan.settlesOcclusion;
    gl.bindTexture(gl.TEXTURE_2D, this.#aoOn ? ao!.texture : this.#black);
    this.#custom = custom?.uniforms;
    const composite = resources.program(
      'post/composite' +
        (exposure ? '+' + exposure.key : '') +
        (grade ? '+' + grade.key : '') +
        (custom ? '|' + custom.key : ''),
      () => ({
        vertex: POST_VERTEX_GLSL_3D,
        fragment: postCompositeGlsl3D(custom?.glsl, exposure?.webgl2!.glsl, grade?.webgl2!.glsl)
      })
    );
    if (exposure || grade) {
      gl.useProgram(composite.program);
      exposure?.webgl2!.bind(gl, composite);
      grade?.webgl2!.bind(gl, composite);
    }
    const p = this.#params;
    if (encoded) {
      writeCompositeParams3D(p, settings, levels, toneMapping, true);
      this.pass(
        composite,
        sceneTexture,
        encoded.framebuffer,
        width,
        height,
        [p[0]!, p[1]!, p[2]!, p[3]!],
        [p[4]!, p[5]!, p[6]!, p[7]!]
      );
      draws++;
      this.#custom = undefined;
      this.picture(encoded.texture, width, height);
      this.stageDisplay(extras!, settings.fxaa ? undefined : output, outputEncodes);
      if (settings.fxaa) {
        const fxaa = resources.program('post/fxaa', () => ({
          vertex: POST_VERTEX_GLSL_3D,
          fragment: POST_FXAA_GLSL_3D
        }));
        this.pass(fxaa, this.#picture!, output, width, height, [1 / width, 1 / height, outputEncodes ? 1 : 0, 0], NONE);
        draws++;
      }
    } else if (ldr) {
      // FXAA works on display-encoded color, so the composite always encodes into the intermediate.
      writeCompositeParams3D(p, settings, levels, toneMapping, true);
      this.pass(
        composite,
        sceneTexture,
        ldr.framebuffer,
        width,
        height,
        [p[0]!, p[1]!, p[2]!, p[3]!],
        [p[4]!, p[5]!, p[6]!, p[7]!]
      );
      const fxaa = resources.program('post/fxaa', () => ({ vertex: POST_VERTEX_GLSL_3D, fragment: POST_FXAA_GLSL_3D }));
      this.pass(
        fxaa,
        ldr.texture,
        output,
        width,
        height,
        [1 / width, 1 / height, outputEncodes ? 1 : 0, 0],
        [0, 0, 0, 0]
      );
      draws += 2;
    } else {
      writeCompositeParams3D(p, settings, levels, toneMapping, !outputEncodes);
      this.pass(
        composite,
        sceneTexture,
        output,
        width,
        height,
        [p[0]!, p[1]!, p[2]!, p[3]!],
        [p[4]!, p[5]!, p[6]!, p[7]!]
      );
      draws++;
    }
    if (extras) {
      if (grade) {
        for (const unit of [gl.TEXTURE9, gl.TEXTURE8]) {
          gl.activeTexture(unit);
          gl.bindTexture(gl.TEXTURE_3D, null);
        }
      }
      if (this.#dataTexture || exposure) this.bindAt(7, null);
      this.bindAt(6, null);
      this.bindAt(5, null);
      this.#picture = null;
      this.#part = undefined;
      draws += this.#draws;
    }
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    return draws;
  }
  private ensureBlack(): void {
    if (this.#black) return;
    const gl = this.#gl;
    this.#black = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#black);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }
  /** Release GPU objects. Pass `lost` after a context loss, when they are already gone. */
  dispose(lost = false): void {
    const gl = this.#gl;
    if (!lost) {
      for (const surface of [
        ...this.#levels,
        ...this.#pictures,
        ...(this.#ldr ? [this.#ldr] : []),
        ...(this.#ao ? [this.#ao] : []),
        ...(this.#dof ? [this.#dof] : [])
      ]) {
        gl.deleteTexture(surface.texture);
        gl.deleteFramebuffer(surface.framebuffer);
      }
      if (this.#black) gl.deleteTexture(this.#black);
      if (this.#dataTexture) gl.deleteTexture(this.#dataTexture);
    }
    this.#levels.length = 0;
    this.#pictures.length = 0;
    this.#ldr = undefined;
    this.#ao = undefined;
    this.#dof = undefined;
    this.#black = null;
    this.#dataTexture = null;
    this.scene.dispose();
    this.mask.dispose();
    this.maskMaterial.dispose();
  }
}
