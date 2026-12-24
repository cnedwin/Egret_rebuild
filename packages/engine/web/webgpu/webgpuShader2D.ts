// SPDX-License-Identifier: Apache-2.0
// Custom 2D shaders on the WebGPU Host: the template around the author's functions, and the programs it has compiled.
// The Host loads this module with the first frame, or the first call of prepareShaders2D, that has such a shader.
//
// A program compiles outside frames and in error scopes of its own, so a wrong one fails alone. Its layouts are written
// out: a layout the browser derives leaves out what a function happens not to use, and the binding then does not fit.
import type { SharedMaterial2D, SharedRenderFrame2D, SharedShader2D, SharedShaderFinding2D } from '@egret/contracts';
import {
  SHARED_FILTER_PARAMETERS_2D,
  SHARED_SHADER_ROW_STEP_2D,
  SHARED_SHADER_WINDOW_BYTES_2D,
  strideOf
} from '../../rendering/sharedShading2D.js';
import { deferred } from '../shared/sharedHostDeferred.js';
import { createSharedWebGPUPipeline } from './webgpuSharedPass.js';

type Blend = SharedMaterial2D['blend'];
/** `solid` is a draw without a picture, `sampled` one of one page, `filter` a pass over a group's picture. */
type Kind = 'solid' | 'sampled' | 'filter';
interface Variant {
  readonly kind: Kind;
  readonly blend: Blend;
}

// What stands between the pictures of the engine and the colors an author sees. Pages, and targets that mix light, give
// premultiplied light; targets that mix codes hold premultiplied codes. `s2dGiven` makes either into what the function
// is given, `s2dKept` makes what it returns into what a target holds.
const colors = (shader: SharedShader2D, coded: boolean): string => {
  const straight = shader.alpha === 'straight',
    seen = (value: string): string => (straight ? `vec4f(${value}, a)` : `vec4f(${value} * a, a)`);
  return `
fn s2dEncode(c: vec3f) -> vec3f { return select(12.92 * c, 1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c > vec3f(0.0031308)); }
fn s2dDecode(c: vec3f) -> vec3f { return select(c / 12.92, pow((c + 0.055) / 1.055, vec3f(2.4)), c > vec3f(0.04045)); }
fn s2dGiven(c: vec4f) -> vec4f {
    let a = clamp(c.a, 0.0, 1.0); if (a <= 0.0) { return vec4f(); }
    return ${seen('s2dEncode(clamp(c.rgb / a, vec3f(), vec3f(1.0)))')};
}
fn s2dHeld(c: vec4f) -> vec4f {
    ${!coded ? 'return s2dGiven(c);' : straight ? 'if (c.a <= 0.0) { return vec4f(); } return vec4f(clamp(c.rgb / c.a, vec3f(), vec3f(1.0)), c.a);' : 'return c;'}
}
fn s2dKept(value: vec4f) -> vec4f {
    let c = clamp(value, vec4f(), vec4f(1.0));
    ${
      straight
        ? `return vec4f(${coded ? 'c.rgb' : 's2dDecode(c.rgb)'} * c.a, c.a);`
        : coded
          ? 'return c;'
          : 'if (c.a <= 0.0) { return vec4f(s2dDecode(c.rgb), 0.0); } return vec4f(s2dDecode(min(c.rgb / c.a, vec3f(1.0))) * c.a, c.a);'
    }
}
`;
};
/** The bindings of a program beside those every draw has: its window of the table, its pictures and the screen. */
const bindings = (shader: SharedShader2D, group: number, screen: string): string => {
  const pictures = shader.textures.map(
    ({ kind }, i) => `@group(${group}) @binding(${1 + i}) var s2dT${i}: texture_2d<f32>;
@group(${group}) @binding(${5 + i}) var s2dS${i}: sampler;
fn s2d_texture${i}(uv: vec2f) -> vec4f { let c = textureSampleLevel(s2dT${i}, s2dS${i}, uv, 0.0); return ${kind === 'data' ? 'c' : 's2dGiven(c)'}; }
`
  );
  return (
    pictures.join('') +
    (shader.usesScreen
      ? `@group(${group}) @binding(9) var s2dScreen: texture_2d<f32>;
@group(${group}) @binding(10) var s2dSmooth: sampler;
fn s2d_screen(uv: vec2f) -> vec4f {
    let frame = s2dWindow.rows[0].zw;
    return s2dHeld(s2dPart(s2dScreen, s2dSmooth, clamp(uv * frame, vec2f(0.5), frame - 0.5) - ${screen}));
}
`
      : '')
  );
};
const table = (group: number): string => `
struct S2DWindow { rows: array<vec4f, ${SHARED_SHADER_WINDOW_BYTES_2D / 16}> }
@group(${group}) @binding(0) var<uniform> s2dWindow: S2DWindow;
var<private> s2dRow: u32;
var<private> s2dBase: u32;
var<private> s2dPixel: vec2f;
var<private> s2dPlace: vec2f;
fn s2d_param(slot: i32) -> vec4f { return s2dWindow.rows[s2dBase + u32(slot)]; }
fn s2d_time() -> f32 { return s2dWindow.rows[0].x; }
fn s2d_pixelSize() -> vec2f { return s2dPixel; }
fn s2dMoved(row: u32, p: vec2f) -> vec2f {
    let x = s2dWindow.rows[row]; let y = s2dWindow.rows[row + 1u];
    return vec2f(x.x * p.x + x.y * p.y + x.z, y.x * p.x + y.y * p.y + y.z);
}
fn s2d_localPosition() -> vec2f { return s2dMoved(s2dRow, s2dPlace); }
fn s2d_screenUv() -> vec2f { return s2dPlace / s2dWindow.rows[0].zw; }
// A picture of a target at a place in its pixels, clear around it.
fn s2dPart(picture: texture_2d<f32>, soft: sampler, p: vec2f) -> vec4f {
    let size = vec2f(textureDimensions(picture));
    let inside = clamp(min(p, size - p) + 0.5, vec2f(), vec2f(1.0));
    return textureSampleLevel(picture, soft, clamp(p, vec2f(0.5), size - 0.5) / size, 0.0) * (inside.x * inside.y);
}
`;
// The author's text begins each module, so a line the browser names is a line of it.
const UNCHANGED = 'fn s2d_fragment(color: vec4f, uv: vec2f) -> vec4f { return color; }\n';

/** The parts of the Host's own shader that a direct draw shares: what it binds, and how it reads its picture. */
function ownStage(kind: 'solid' | 'sampled', blend: Blend, coded: boolean): Stage {
  let code = '';
  const descriptor = createSharedWebGPUPipeline(
    module => {
      code = module.code;
      return {} as GPUShaderModule;
    },
    made => made,
    kind,
    blend,
    coded,
    kind === 'sampled'
  );
  const vertex = code.indexOf('@vertex fn vertexMain'),
    pages = kind === 'solid' ? code.length : code.indexOf('@group(0) @binding(1)'),
    fragment = code.indexOf('@fragment fn fragmentMain'),
    // The struct ends right before the vertex stage; one more value goes to the fragments, the row of the draw.
    head = code.slice(0, vertex).replace(/\}\n$/, '    @location(8) @interpolate(flat) row: u32,\n}\n');
  return { descriptor, head, reads: kind === 'solid' ? '' : code.slice(pages, fragment) };
}
interface Stage {
  readonly descriptor: GPURenderPipelineDescriptor;
  readonly head: string;
  readonly reads: string;
}
const EXTENT = 'select(vec2f(input.logicalTrim.xy), vec2f(input.page.yz), draw.domain.w == 1u)';

/** The modules of a program, whose stages keep apart the names the two functions of an author may share. */
export function customShaderWGSL2D(
  shader: SharedShader2D,
  kind: Kind,
  coded: boolean
): { readonly vertex: string; readonly fragment: string } {
  const text = shader.text('wgsl', 'fragment')?.text ?? UNCHANGED;
  if (kind === 'filter')
    return {
      vertex: FULL_TARGET,
      fragment: `${text}${table(0)}${colors(shader, coded)}${bindings(shader, 0, 's2dParent()')}
@group(0) @binding(11) var s2dSource: texture_2d<f32>;
@group(0) @binding(12) var s2dLinear: sampler;
struct S2DGroup { values: array<vec4f, 36> }
@group(0) @binding(13) var<uniform> s2dGroup: S2DGroup;
// Where the target a group is laid over lies in the frame: the place of the group less its place there.
fn s2dParent() -> vec2f { return s2dWindow.rows[5].xy - s2dGroup.values[6].zw; }
fn s2d_tint() -> vec4f { return vec4f(1.0); }
fn s2dOutside(uv: vec2f) -> bool { return any(uv < vec2f()) || any(uv > vec2f(1.0)); }
fn s2d_source(uv: vec2f) -> vec4f {
${
  // Past the edge of the picture, a source written for Egret 5 reads its last texels.
  shader.appliesTint
    ? '    let edge = min(0.5 * s2dPixel, vec2f(0.5)); let at = clamp(uv, edge, 1.0 - edge);'
    : '    if (s2dOutside(uv)) { return vec4f(); }\n    let at = uv;'
}
    return s2dHeld(s2dPart(s2dSource, s2dLinear, s2dMoved(6u, at) - s2dWindow.rows[5].xy));
}
@fragment fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
    s2dRow = 3u; s2dBase = ${SHARED_FILTER_PARAMETERS_2D}u;
    s2dPixel = vec2f(s2dWindow.rows[1].w, s2dWindow.rows[2].w);
    s2dPlace = position.xy + s2dWindow.rows[5].xy;
    let uv = s2dMoved(1u, s2dPlace);
    let result = s2d_fragment(s2dHeld(textureLoad(s2dSource, vec2i(position.xy), 0)), uv);
    if (s2dOutside(uv)) { return vec4f(); }
    return s2dKept(result);
}
`
    };
  const { head, reads } = ownStage(kind, 'normal', coded),
    group = kind === 'solid' ? 1 : 2,
    stride = strideOf(shader),
    base = stride - shader.rowVectors,
    tinted = (value: string, opacity: string): string => `tint(${value}, s2dInput.light, s2dInput.dark, ${opacity})`,
    // An Egret 5 source multiplies its tint and alpha itself.
    given = (value: string): string => `s2dGiven(${shader.appliesTint ? value : tinted(value, '1.0')})`,
    moves = shader.vertex ? shader.text('wgsl', 'vertex')?.text : undefined;
  const vertex = `${moves ?? ''}${table(group)}${head}
@vertex fn vertexMain(@location(0) position: vec2f, @location(1) uv: vec2f, @location(2) light: vec4f,
    @location(3) dark: vec3f, @location(4) slotOpacity: vec2f) -> VertexOutput {
    var result: VertexOutput; var at = position;
    let slot = u32(slotOpacity.x);
    result.uv = uv; result.light = light; result.dark = dark; result.opacity = slotOpacity.y;
    result.row = 1u + (slot / ${SHARED_SHADER_ROW_STEP_2D}u) * ${stride}u;
${
  kind === 'solid'
    ? ''
    : `    let row = 3u * (slot % ${SHARED_SHADER_ROW_STEP_2D}u); let last = regionWindow.regions[row + 2u];
    result.logicalTrim = regionWindow.regions[row]; result.contentOrigin = regionWindow.regions[row + 1u];
    result.quarterTurn = last.x; result.page = vec3u(0u, last.zw);
`
}${
  moves === undefined
    ? ''
    : `    s2dRow = result.row; s2dBase = s2dRow + ${base}u;
    ${kind === 'solid' ? 's2dPixel = vec2f(1.0);' : `let input = result; s2dPixel = 1.0 / ${EXTENT};`}
    let x = s2dWindow.rows[s2dRow]; let y = s2dWindow.rows[s2dRow + 1u];
    let local = s2dMoved(s2dRow, position); var by = s2d_vertex(local, uv) - local;
    let far = length(by); if (far > y.w) { by *= y.w / far; }
    at += vec2f(y.y * by.x - x.y * by.y, x.x * by.y - y.x * by.x) * x.w;
`
}    result.position = vec4f(2.0 * (at.x - draw.viewport.z) / draw.viewport.x - 1.0,
        1.0 - 2.0 * (at.y - draw.viewport.w) / draw.viewport.y, 0.0, 1.0);
    return result;
}
`;
  const fragment = `${text}${table(group)}${head}${reads}${colors(shader, coded)}${bindings(shader, group, 'draw.viewport.zw')}
var<private> s2dInput: VertexOutput;
fn s2d_tint() -> vec4f {
    let a = s2dInput.opacity * s2dInput.light.a * draw.materialLight.a;
    return vec4f(s2dEncode(clamp(s2dInput.light.rgb * draw.materialLight.rgb, vec3f(), vec3f(1.0))) * a, a);
}
${
  kind === 'solid'
    ? `fn s2d_source(uv: vec2f) -> vec4f {
${shader.appliesTint ? '' : '    if (any(uv < vec2f()) || any(uv > vec2f(1.0))) { return vec4f(); }\n'}    return ${given('vec4f(1.0)')};
}
`
    : `fn s2dTexel(uv: vec2f) -> vec4f {
    var input = s2dInput; input.uv = uv; let extent = ${EXTENT};
    if (draw.samplerPolicy.z == 2u) { return sampleCodes(input, uv * extent, extent); }
    return sampled(input);
}
fn s2d_source(uv: vec2f) -> vec4f {
${
  // Past an edge, a source written for Egret 5 reads the last texels. A picture that repeats has none.
  shader.appliesTint
    ? ''
    : `    let held = draw.samplerPolicy.xy == vec2u();
    if (any(held & (uv < vec2f())) || any(held & (uv > vec2f(1.0)))) { return vec4f(); }
`
}    return ${given('s2dTexel(uv)')};
}
`
}@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    s2dInput = input; s2dRow = input.row; s2dBase = s2dRow + ${base}u;
    s2dPlace = input.position.xy + draw.viewport.zw;
${
  kind === 'solid'
    ? `    s2dPixel = abs(dpdx(input.uv)) + abs(dpdy(input.uv));
    let value = vec4f(1.0);
`
    : `    let extent = ${EXTENT}; s2dPixel = 1.0 / extent;
    let texels = input.uv * extent;
    let rho = max(length(dpdx(texels)), length(dpdy(texels)));
    var value = s2dTexel(input.uv);
    if (draw.domain.x == 1u) { value = mipmapped(value, input, rho); }
`
}    return s2dKept(s2d_fragment(${given('value')}, input.uv))${shader.appliesTint ? '' : ' * input.opacity'};
}
`;
  return { vertex, fragment };
}
const FULL_TARGET = `@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
    return vec4f(vec2f(f32(index & 1u), f32(index >> 1u)) * 4.0 - 1.0, 0.0, 1.0);
}
`;
const COPY = `@group(0) @binding(0) var drawn: texture_2d<f32>;
@fragment fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
    return textureLoad(drawn, vec2i(position.xy), 0);
}
`;

/** What the Host gives of the device of its generation, each method read once and bound. */
export interface WebGPUShaderDevice2D {
  readonly module: GPUDevice['createShaderModule'];
  readonly pipeline: GPUDevice['createRenderPipelineAsync'];
  readonly groupLayout: GPUDevice['createBindGroupLayout'];
  readonly pipelineLayout: GPUDevice['createPipelineLayout'];
  readonly push: GPUDevice['pushErrorScope'];
  readonly pop: GPUDevice['popErrorScope'];
}
/** A compiled variant and what its draws bind: group 0 and the regions as the Host's own draws do, and its own group. */
export interface WebGPUShaderRole2D {
  readonly pipeline: GPURenderPipeline;
  readonly layout: GPUBindGroupLayout;
  readonly regions: GPUBindGroupLayout | undefined;
  readonly own: GPUBindGroupLayout;
  readonly group: number;
}
interface Made {
  readonly variant: Variant;
  role: WebGPUShaderRole2D | undefined;
  /** Settles when it is compiled or refused, across a lost device. */
  settled: ReturnType<typeof deferred<void>>;
  busy: boolean;
}
interface Program {
  readonly id: string;
  /** Every shader with this source: each is told once. */
  readonly shaders: Set<SharedShader2D>;
  readonly variants: Map<string, Made>;
  finding: SharedShaderFinding2D | undefined;
  /** The last frame with a shader that asked for it. */
  used: number;
  /** When a frame with it was first submitted on this device, and when the device had finished that frame. */
  drawn: number | undefined;
  finished: number | undefined;
  /** Whether the device has that frame so long that a loop in it may have no end. */
  held: boolean;
  /** Where that frame was when a device was lost that this program alone may have been lost by. */
  doubt: 'drawing' | 'drawn' | undefined;
}
/** A program that no frame asked for in this many is dropped, looked for once in so many. */
const IDLE_FRAMES = 3600,
  SWEEP_FRAMES = 600,
  /** A device lost this soon after the first frame with a program may have been lost by it. */
  SUSPECT_MS = 2000;
const VERTEX = 1,
  FRAGMENT = 2;
/** What `DisplayObject.blendMode` sets. */
const BLENDS = ['normal', 'add-accumulate', 'multiply-factor', 'screen', 'erase'] as const;
const variantKey = ({ kind, blend }: Variant): string => kind + ':' + blend;

export class WebGPUShaderPrograms2D {
  readonly #host: object;
  readonly #coded: boolean;
  readonly #now: () => number;
  readonly #watch: (isDone: () => boolean, over: () => void) => void;
  /** Draws made without a shader that is fine but waits to be tried, all told. */
  public heldBack = 0;
  readonly #programs = new Map<string, Program>();
  /** Programs that a device may have been lost by. They are tried again one at a time. */
  readonly #suspects = new Set<Program>();
  #trial: Program | undefined;
  #device: WebGPUShaderDevice2D | undefined;
  #layouts = new Map<string, GPUBindGroupLayout>();
  #modules = new Map<string, Promise<{ vertex: GPUShaderModule; fragment: GPUShaderModule } | undefined>>();
  #copy: Promise<{ pipeline: GPURenderPipeline; layout: GPUBindGroupLayout } | undefined> | undefined;
  /** Copies what is drawn for shaders that read it; there once a program that does is. */
  public copy: { readonly pipeline: GPURenderPipeline; readonly layout: GPUBindGroupLayout } | undefined;
  #frame = 0;
  #closed = false;
  public screenCopies = 0;
  public screenCopiesSkipped = 0;

  /** `watch` calls `over` when the device has had something as long as only a loop without an end takes. */
  public constructor(
    host: object,
    coded: boolean,
    now: () => number,
    watch: (isDone: () => boolean, over: () => void) => void
  ) {
    this.#host = host;
    this.#coded = coded;
    this.#now = now;
    this.#watch = watch;
  }
  public status(): {
    readonly programs: number;
    readonly compiling: number;
    readonly refused: number;
    readonly screenCopies: number;
    readonly screenCopiesSkipped: number;
  } {
    let programs = 0,
      compiling = 0,
      refused = 0;
    for (const program of this.#programs.values()) {
      if (program.finding !== undefined) refused++;
      for (const made of program.variants.values())
        if (made.role !== undefined) programs++;
        else if (program.finding === undefined) compiling++;
    }
    return Object.freeze({
      programs,
      compiling,
      refused,
      screenCopies: this.screenCopies,
      screenCopiesSkipped: this.screenCopiesSkipped
    });
  }

  /** A device of the Host is ready: everything known, whose shader no device refused, compiles on it. */
  public attach(device: WebGPUShaderDevice2D): void {
    if (this.#closed) return;
    this.#device = device;
    for (const program of this.#programs.values())
      for (const made of program.variants.values()) this.#start(program, made);
  }
  /** The device is gone. A program it was lost by is refused; one that may be it waits until it is tried alone. */
  public detach(lost: boolean): void {
    const now = this.#now(),
      recent = [...this.#programs.values()].filter(
        one => one.drawn !== undefined && (one.finished === undefined || now - one.finished < SUSPECT_MS)
      ),
      unfinished = recent.filter(one => one.finished === undefined),
      pool = unfinished.length > 0 ? unfinished : recent,
      held = unfinished.some(one => one.held);
    const known = new Set([...this.#programs.values()].filter(one => one.finished !== undefined));
    this.#device = undefined;
    this.#layouts.clear();
    this.#modules.clear();
    this.#copy = this.copy = undefined;
    for (const program of this.#programs.values()) {
      program.drawn = program.finished = undefined;
      program.held = false;
      for (const made of program.variants.values()) {
        if (made.role !== undefined && program.finding === undefined) made.settled = deferred();
        made.role = undefined;
        made.busy = false;
      }
    }
    this.#trial = undefined;
    if (!lost) return;
    // The others have drawn long enough to be trusted.
    for (const program of this.#programs.values())
      if (known.has(program) && !pool.includes(program)) program.doubt = undefined;
    // A device is also lost for reasons of its own, twice in a row at times. One program is off when its frame held the
    // device as a loop without an end does, or when it is the only one it can be for the second time.
    for (const program of pool) {
      const alone = pool.length === 1;
      if (alone && (held || program.doubt !== undefined))
        this.#refuse(program, {
          stage: 'device',
          target: 'wgsl',
          log: 'The graphics device was lost while it drew with this shader for the first time. The shader is off on this Host; look for a loop that is too long.'
        });
      else {
        if (alone) program.doubt = unfinished.length === 1 ? 'drawing' : 'drawn';
        this.#suspects.add(program);
      }
    }
  }
  /** The Host stopped or failed: nobody waits any longer. */
  public settle(): void {
    for (const program of this.#programs.values()) for (const made of program.variants.values()) made.settled.resolve();
  }
  /** The Host closed. */
  public close(): void {
    this.#closed = true;
    this.detach(false);
    this.settle();
    this.#programs.clear();
    this.#suspects.clear();
  }

  /** A frame with custom shaders is about to be prepared. */
  public begin(): void {
    if (++this.#frame % SWEEP_FRAMES !== 0) return;
    for (const [id, program] of this.#programs)
      if (program.used < this.#frame - IDLE_FRAMES && ![...program.variants.values()].some(made => made.busy)) {
        for (const made of program.variants.values()) made.settled.resolve();
        this.#programs.delete(id);
        this.#suspects.delete(program);
        for (const kind of ['solid', 'sampled', 'filter']) this.#modules.delete(id + kind);
      }
  }
  /** Whether a draw, or a filter, may run a shader in this frame. What is missing begins to compile. */
  public admit(
    shader: SharedShader2D,
    draw?: { readonly material: SharedMaterial2D; readonly solid: boolean }
  ): boolean {
    const program = this.#program(shader);
    program.used = this.#frame;
    if (program.finding !== undefined) return false;
    const made = this.#variant(
      program,
      draw === undefined
        ? { kind: 'filter', blend: 'normal' }
        : { kind: draw.solid ? 'solid' : 'sampled', blend: draw.material.blend }
    );
    return made.role !== undefined && this.#mayTry(program);
  }
  public role(shader: SharedShader2D, kind: Kind, blend: Blend = 'normal'): WebGPUShaderRole2D {
    return this.#programs.get(shader.id)!.variants.get(variantKey({ kind, blend }))!.role!;
  }
  /** Settles when each shader is compiled or refused, or the Host has closed: for the draws of a frame, or as usual ones. */
  public async prepare(shaders: readonly SharedShader2D[], frame?: SharedRenderFrame2D): Promise<void> {
    if (this.#closed) return;
    const wait: Promise<void>[] = [];
    const want = (shader: SharedShader2D, variant: Variant): void => {
      const program = this.#program(shader);
      program.used = this.#frame;
      if (program.finding === undefined) wait.push(this.#variant(program, variant).settled.promise);
    };
    if (frame === undefined)
      for (const shader of shaders) {
        const before = [...((shader.replaces && this.#programs.get(shader.replaces)?.variants.values()) || [])];
        if (before.length > 0) for (const { variant } of before) want(shader, variant);
        else if (shader.drawing === 'offscreen') want(shader, { kind: 'filter', blend: 'normal' });
        else {
          // A pipeline is of one blend, and a picture may be drawn with any.
          for (const blend of BLENDS) want(shader, { kind: 'sampled', blend });
          want(shader, { kind: 'solid', blend: 'normal' });
        }
      }
    else
      for (const command of frame.commands)
        if (command.kind !== 'barrier' && command.shader !== undefined)
          want(shaders[frame.shaderUses![command.shader.use]!.shaderIndex]!, {
            kind: command.kind === 'rect' ? 'solid' : 'sampled',
            blend: frame.materials[command.materialIndex]!.blend
          });
    await Promise.all(wait);
  }
  /** A frame was submitted. `done` settles when the device has finished it. */
  public drew(shaders: readonly SharedShader2D[], done: Promise<unknown>): void {
    const first: Program[] = [];
    for (const { id } of shaders) {
      const program = this.#programs.get(id);
      if (program === undefined || program.drawn !== undefined) continue;
      program.drawn = this.#now();
      first.push(program);
    }
    if (first.length === 0) return;
    const device = this.#device;
    let settled = false;
    this.#watch(
      () => settled || this.#device !== device,
      () => {
        for (const program of first) program.held = true;
      }
    );
    done.then(
      () => {
        settled = true;
        if (this.#device !== device) return;
        for (const program of first) {
          program.finished = this.#now();
          // The same frame is done this time, so the device was not lost by it before.
          if (program.doubt === 'drawing') program.doubt = undefined;
          if (!this.#suspects.delete(program)) continue;
          // The next one may be tried: a game that draws on demand has to draw for it.
          this.#trial = undefined;
          for (const waiting of this.#suspects) for (const shader of waiting.shaders) shader.compiled(this.#host);
        }
      },
      () => void (settled = true)
    );
  }
  #mayTry(program: Program): boolean {
    if (this.#suspects.size === 0 || !this.#suspects.has(program)) return true;
    // One that left the scene before it was drawn makes room for another.
    if (this.#trial === undefined || (this.#trial.drawn === undefined && this.#trial.used < this.#frame - 1))
      this.#trial = program;
    if (this.#trial !== program) this.heldBack++;
    return this.#trial === program;
  }

  #program(shader: SharedShader2D): Program {
    let program = this.#programs.get(shader.id);
    if (program === undefined)
      this.#programs.set(
        shader.id,
        (program = {
          id: shader.id,
          shaders: new Set(),
          variants: new Map(),
          finding: undefined,
          used: this.#frame,
          drawn: undefined,
          finished: undefined,
          held: false,
          doubt: undefined
        })
      );
    if (!program.shaders.has(shader)) {
      program.shaders.add(shader);
      if (program.finding !== undefined) shader.report(this.#host, program.finding);
      else if ([...program.variants.values()].some(made => made.role !== undefined)) shader.compiled(this.#host);
    }
    return program;
  }
  #variant(program: Program, variant: Variant): Made {
    const key = variantKey(variant);
    let made = program.variants.get(key);
    if (made === undefined) {
      program.variants.set(key, (made = { variant, role: undefined, settled: deferred(), busy: false }));
      this.#start(program, made);
    }
    return made;
  }
  #refuse(program: Program, finding: SharedShaderFinding2D): void {
    if (program.finding !== undefined) return;
    program.finding = finding;
    this.#suspects.delete(program);
    if (this.#trial === program) this.#trial = undefined;
    for (const shader of program.shaders) shader.report(this.#host, finding);
    for (const made of program.variants.values()) made.settled.resolve();
  }
  #start(program: Program, made: Made): void {
    const device = this.#device;
    if (device === undefined || made.busy || made.role !== undefined || program.finding !== undefined) return;
    made.busy = true;
    this.#compile(program, made.variant, device).then(
      role => {
        if (this.#device !== device) return;
        made.busy = false;
        if (role === undefined || program.finding !== undefined) return;
        made.role = role;
        made.settled.resolve();
        for (const shader of program.shaders) shader.compiled(this.#host);
      },
      (cause: unknown) => {
        // A device that is lost refuses everything, and says nothing about the shader.
        if (this.#device !== device) return;
        made.busy = false;
        this.#refuse(program, {
          stage: 'link',
          target: 'wgsl',
          log: cause instanceof Error ? cause.message : String(cause)
        });
      }
    );
  }
  async #compile(
    program: Program,
    variant: Variant,
    device: WebGPUShaderDevice2D
  ): Promise<WebGPUShaderRole2D | undefined> {
    const shader = program.shaders.values().next().value!;
    await shader.prepare('wgsl');
    if (this.#device !== device) return undefined;
    if (shader.text('wgsl', 'fragment') === undefined && shader.text('wgsl', 'vertex') === undefined) {
      this.#refuse(program, { stage: 'compile', target: 'wgsl', log: 'The source has no WebGPU text.' });
      return undefined;
    }
    const { kind, blend } = variant,
      place = program.id + kind;
    let modules = this.#modules.get(place);
    if (modules === undefined) this.#modules.set(place, (modules = this.#read(program, shader, kind, device)));
    if (shader.usesScreen) {
      const copy = await (this.#copy ??= this.#makeCopy(device));
      // An answer of a device that is gone says nothing about the copy that the next one has made meanwhile.
      if (this.#device !== device) return undefined;
      this.copy ??= copy;
    }
    const made = await modules;
    if (made === undefined || this.#device !== device) return undefined;
    const layouts = this.#layoutsOf(shader, kind, device),
      stage = ownStage(kind === 'solid' ? 'solid' : 'sampled', blend, this.#coded).descriptor;
    const [target] = stage.fragment!.targets as GPUColorTargetState[],
      { blend: _mixed, ...whole } = target!;
    const pipeline = await device.pipeline({
      ...stage,
      layout: device.pipelineLayout({ bindGroupLayouts: layouts }),
      vertex:
        kind === 'filter'
          ? { module: made.vertex, entryPoint: 'vertexMain' }
          : { ...stage.vertex, module: made.vertex },
      fragment: { module: made.fragment, entryPoint: 'fragmentMain', targets: [kind === 'filter' ? whole : target!] }
    });
    return {
      pipeline,
      layout: layouts[0]!,
      regions: kind === 'sampled' ? layouts[1] : undefined,
      own: layouts[layouts.length - 1]!,
      group: layouts.length - 1
    };
  }
  /** Both modules of a program, or undefined once a mistake in one was reported at the author's line. */
  async #read(
    program: Program,
    shader: SharedShader2D,
    kind: Kind,
    device: WebGPUShaderDevice2D
  ): Promise<{ vertex: GPUShaderModule; fragment: GPUShaderModule } | undefined> {
    const code = customShaderWGSL2D(shader, kind, this.#coded),
      parts = (['vertex', 'fragment'] as const).map(part => ({
        part,
        ...scoped(device, () => device.module({ code: code[part] }))
      }));
    const said = await Promise.all(
      parts.map(async ({ part, value, fault }) => {
        const messages = (await value.getCompilationInfo?.())?.messages ?? [],
          wrong = messages.find(message => message.type === 'error'),
          failure = await fault;
        if (wrong === undefined && failure === null) return undefined;
        const lines = shader.text('wgsl', part)?.lines.length ?? 0,
          line = wrong !== undefined && wrong.lineNum > 0 && wrong.lineNum <= lines ? wrong.lineNum : undefined;
        return {
          stage: 'compile',
          target: 'wgsl',
          part,
          log: wrong?.message ?? failure!.message,
          ...(line === undefined ? {} : { line })
        } as const;
      })
    );
    if (this.#device !== device) return undefined;
    const finding = said.find(one => one !== undefined);
    if (finding === undefined) return { vertex: parts[0]!.value, fragment: parts[1]!.value };
    this.#refuse(program, finding);
    return undefined;
  }
  async #makeCopy(
    device: WebGPUShaderDevice2D
  ): Promise<{ pipeline: GPURenderPipeline; layout: GPUBindGroupLayout } | undefined> {
    const module = device.module({ code: FULL_TARGET + COPY }),
      layout = device.groupLayout({ entries: [{ binding: 0, visibility: FRAGMENT, texture: {} }] });
    const pipeline = await device.pipeline({
      layout: device.pipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: {
        module,
        entryPoint: 'fragmentMain',
        targets: [{ format: this.#coded ? 'rgba8unorm' : 'rgba8unorm-srgb' }]
      },
      primitive: { topology: 'triangle-list' }
    });
    return this.#device === device ? { pipeline, layout } : undefined;
  }
  /** The groups of a pipeline in order. Programs whose bindings are alike share a layout. */
  #layoutsOf(shader: SharedShader2D, kind: Kind, device: WebGPUShaderDevice2D): GPUBindGroupLayout[] {
    const layout = (key: string, entries: () => GPUBindGroupLayoutEntry[]): GPUBindGroupLayout => {
      let made = this.#layouts.get(key);
      if (made === undefined) this.#layouts.set(key, (made = device.groupLayout({ entries: entries() })));
      return made;
    };
    const picture = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: FRAGMENT, texture: {} }),
      sampler = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: FRAGMENT, sampler: {} }),
      block = (binding: number, visibility: number): GPUBindGroupLayoutEntry => ({ binding, visibility, buffer: {} });
    const own = layout(`${kind === 'filter' ? kind : ''}${shader.textures.length}${shader.usesScreen}`, () => [
      block(0, kind === 'filter' ? FRAGMENT : VERTEX | FRAGMENT),
      ...shader.textures.flatMap((_, i) => [picture(1 + i), sampler(5 + i)]),
      ...(shader.usesScreen ? [picture(9), sampler(10)] : []),
      ...(kind === 'filter' ? [picture(11), sampler(12), block(13, FRAGMENT)] : [])
    ]);
    if (kind === 'filter') return [own];
    const drawn = layout(kind, () =>
      kind === 'solid' ? [block(0, VERTEX | FRAGMENT)] : [block(0, VERTEX | FRAGMENT), picture(1), sampler(2)]
    );
    return kind === 'solid' ? [drawn, own] : [drawn, layout('regions', () => [block(0, VERTEX)]), own];
  }
}
/** Runs one native call in an error scope of its own, so that a mistake of an author is no error of the Host. */
function scoped<T>(device: WebGPUShaderDevice2D, work: () => T): { value: T; fault: Promise<GPUError | null> } {
  device.push('validation');
  let value: T;
  let fault: Promise<GPUError | null> = Promise.resolve(null);
  try {
    value = work();
  } finally {
    fault = device.pop();
    fault.catch(() => undefined);
  }
  return { value, fault };
}
