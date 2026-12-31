// SPDX-License-Identifier: Apache-2.0
// Post-processing shared by both world3d backends: the settings object and
// the full-screen shaders in GLSL ES 3.00 and WGSL. The chain is
//   scene (half-float, linear, optionally drawn multisampled and resolved)
//   -> bloom pyramid -> composite (tone map, grade) -> optional FXAA
//   -> canvas or target.
// Bloom uses a dual-filter pyramid: each level is one 5-tap downsample and
// one 8-tap upsample, which is cheap enough for integrated and mobile GPUs.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import { mat4Invert } from '../../rendering/world3d/math3D.js';
import type { ToneMapping3D } from './frame3D.js';
import type { AutoExposure3D } from './postExposure3D.js';
import type { ColorGrade3D } from './postLut3D.js';
import type { MotionBlur3D } from './postMotionBlur3D.js';
import type { PostPass3D } from './postPass3D.js';
import type { ScreenReflections3D } from './postReflections3D.js';
import type { TemporalAA3D } from './temporal3D.js';
// Read here, with the chain's other steps, by the census of shader variants.
export {
  TEMPORAL_RESOLVE_ALPHA_WGSL_3D,
  TEMPORAL_RESOLVE_WGSL_3D,
  TEMPORAL_SHARPEN_ALPHA_WGSL_3D,
  TEMPORAL_SHARPEN_WGSL_3D
} from './temporalShaders3D.js';

/**
 * A full-screen hook that runs after ambient occlusion and bloom and before
 * tone mapping. Supply the function in each shading language you target:
 *   GLSL:  vec3 customPost(vec3 color, vec2 uv)   reading uPostCustom[0..3]
 *   WGSL:  fn customPost(color: vec3f, uv: vec2f) -> vec3f   reading params.custom[0..3]
 * Both may call sceneColor(uv) for the lit scene and sceneDepth(uv) for the
 * distance from the camera plane in world units, which is enough for fog
 * volumes, outlines, contact shadows and similar screen-space effects.
 */
export interface CustomPost3D {
  /** Identifies the source; equal keys share one compiled program. */
  readonly key: string;
  readonly glsl?: string;
  /** Explicit native Metal source; does not enable browser GLSL or WGSL. */
  readonly msl?: string;
  readonly wgsl?: string;
  /** Four vec4 parameters written by the application. */
  readonly uniforms: Float32Array;
}
/** Makes a post-processing pass of your own shader. */
export function createCustomPost3D(input: {
  readonly key: string;
  readonly glsl?: string;
  /** Explicit native Metal source; does not enable browser GLSL or WGSL. */
  readonly msl?: string;
  readonly wgsl?: string;
  readonly uniforms?: ArrayLike<number>;
}): CustomPost3D {
  if (!input || typeof input.key !== 'string' || input.key.length === 0 || /[\s|/]/.test(input.key))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'post key');
  if (input.glsl === undefined && input.wgsl === undefined && input.msl === undefined)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'post source');
  const uniforms = new Float32Array(16);
  if (input.uniforms) uniforms.set(Array.from(input.uniforms).slice(0, 16));
  return Object.freeze({
    key: input.key,
    ...(input.glsl === undefined ? {} : { glsl: input.glsl }),
    ...(input.msl === undefined ? {} : { msl: input.msl }),
    ...(input.wgsl === undefined ? {} : { wgsl: input.wgsl }),
    uniforms
  });
}
/** What is done to a frame after it is drawn: bloom, antialiasing, color, vignette, ambient occlusion, depth of field and outlines. */
export interface PostProcessSettings3D {
  /** Master switch. While false the renderer draws directly and nothing here costs anything. */
  enabled: boolean;
  bloom: boolean;
  /** Linear brightness above which pixels start to glow. */
  bloomThreshold: number;
  /** Width of the soft transition below the threshold, in [0, 1]. */
  bloomKnee: number;
  bloomIntensity: number;
  /** Pyramid depth, 1 to 8; more levels give a wider glow. */
  bloomLevels: number;
  /**
   * Fast approximate anti-aliasing on the final image. Canvas multisampling does not apply while post-processing is
   * on; `msaa` multisamples the scene instead, and the two may run together.
   */
  fxaa: boolean;
  /**
   * Draw the scene multisampled before the chain runs and resolve it into the chain's target, which smooths the edges
   * of geometry where FXAA blurs the whole image. The renderer takes the most samples, up to 4, that the device gives
   * the scene's color format and depth. Where it gives none the scene is drawn single-sampled and FXAA runs in its
   * place; `renderer.info.postSamples` tells which. Off by default.
   */
  msaa: boolean;
  /** 0 is grayscale, 1 unchanged. */
  saturation: number;
  /** Contrast around middle gray; 1 unchanged. */
  contrast: number;
  /** Linear multiplier applied before tone mapping; 1 unchanged. */
  brightness: number;
  /** Darkening toward the corners, in [0, 1]; 0 disables it. */
  vignette: number;
  /** Screen-space ambient occlusion: darkens creases and contact areas using scene depth. */
  ssao: boolean;
  /** World-space reach of the occlusion search. */
  ssaoRadius: number;
  ssaoIntensity: number;
  /** Ignores occluders this close to the surface plane, against self-shadowing on flat faces. */
  ssaoBias: number;
  /** Depth of field: blur what lies nearer or farther than the focused range. */
  dof: boolean;
  /** Distance from the camera, in world units, that is perfectly sharp. */
  dofFocus: number;
  /** Half-depth of the sharp zone around the focus distance, in world units. */
  dofRange: number;
  /** Largest blur radius in pixels. */
  dofRadius: number;
  /** Optional application pass; see CustomPost3D. */
  custom: CustomPost3D | undefined;
  /**
   * Passes of your own from `createPostPass3D`, any number of them. The stage and `order` of each say where in the
   * chain it runs. Empty by default. A pass this backend has no shader for is skipped; `renderer.info.features` tells.
   */
  passes?: PostPass3D[];
  /**
   * Size the scene is drawn at, as a share of the output's edges from 0.5 to 1. Below 1 the scene, its ambient
   * occlusion, `custom` and the `scene` passes run at the smaller size, and the picture is scaled up smoothly before
   * the rest of the chain. `renderer.info.internalWidth` and `internalHeight` tell the size. 1 by default.
   */
  renderScale?: number;
  /**
   * Temporal anti-aliasing from `createTemporalAA3D`: every frame samples other places within its pixels, and the
   * frames are gathered into one steady picture of the output's size, in place of the smooth scaling of `renderScale`.
   * It takes the place of `msaa` and `fxaa`. WebGPU only; WebGL2 draws as without it, and `renderer.info.features`
   * then says `temporal: 'unavailable'`. Undefined by default.
   */
  temporal?: TemporalAA3D | undefined;
  /**
   * Layer bits of the objects to outline; 0 turns outlines off. Give the
   * objects one of these bits in `layers` and they are traced on screen, even
   * where something stands in front of them.
   */
  outlineLayers: number;
  /** Linear RGB of the outline. */
  outlineColor: [number, number, number];
  /** Outline width in pixels. */
  outlineThickness: number;
  /**
   * Reflections of what the picture shows, from `createScreenReflections3D`. WebGPU, with a perspective camera; the
   * scene is then drawn without `msaa`.
   */
  reflections?: ScreenReflections3D | undefined;
  /** Exposure that follows the light of the picture, from `createAutoExposure3D`. */
  autoExposure?: AutoExposure3D | undefined;
  /** A color table over the finished picture, from `createColorGrade3D`. */
  lut?: ColorGrade3D | undefined;
  /** What moves smears along its path, from `createMotionBlur3D`. WebGPU; the scene is then drawn without `msaa`. */
  motionBlur?: MotionBlur3D | undefined;
}
/** Camera values the depth-reading passes need. */
export interface PostView3D {
  readonly inverseProjection: Float32Array;
}
export function postViewFromCamera3D(camera: Camera3D): PostView3D {
  // Oblique projections encode X and Y in clip depth. Unproject the full
  // homogeneous clip position instead of assuming depth depends on Z alone.
  const inverseProjection = new Float32Array(16);
  if (!mat4Invert(inverseProjection, camera.projectionMatrix))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'post-processing projection is singular');
  return { inverseProjection };
}
/** True when the settings ask for outlines. */
export function outlineActive3D(settings: PostProcessSettings3D): boolean {
  return settings.outlineLayers !== 0 && settings.outlineThickness > 0;
}
/** Post uniform layout: a, b, flags, custom[4], outline and inverse projection. */
export const POST_PARAMS_FLOATS_3D = 48;
export function writePostParams3D(
  out: Float32Array,
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  view: PostView3D,
  aoEnabled: boolean,
  width: number,
  height: number,
  custom?: CustomPost3D,
  outline?: PostProcessSettings3D
): void {
  out.fill(0);
  out.set(a, 0);
  out.set(b, 4);
  out[9] = aoEnabled ? 1 : 0;
  out[10] = 1 / width;
  out[11] = 1 / height;
  if (custom) out.set(custom.uniforms, 12);
  if (outline) {
    out.set(outline.outlineColor, 28);
    out[31] = outline.outlineThickness;
  }
  out.set(view.inverseProjection, 32);
}
/** The most bloom levels. */
export const POST3D_LIMITS = Object.freeze({ maxBloomLevels: 8 } as const);
/** Post-processing settings with every effect off. */
export function createPostProcessSettings3D(): PostProcessSettings3D & { passes: PostPass3D[]; renderScale: number };
// Calls get the built-in defaults. Keep the original final overload for adapters typed with ReturnType.
export function createPostProcessSettings3D(): PostProcessSettings3D;
export function createPostProcessSettings3D(): PostProcessSettings3D & { passes: PostPass3D[]; renderScale: number } {
  return {
    enabled: false,
    bloom: true,
    bloomThreshold: 1,
    bloomKnee: 0.5,
    bloomIntensity: 0.6,
    bloomLevels: 5,
    fxaa: true,
    msaa: false,
    saturation: 1,
    contrast: 1,
    brightness: 1,
    vignette: 0,
    ssao: false,
    ssaoRadius: 0.5,
    ssaoIntensity: 1,
    ssaoBias: 0.025,
    dof: false,
    dofFocus: 10,
    dofRange: 3,
    dofRadius: 6,
    custom: undefined,
    passes: [],
    renderScale: 1,
    temporal: undefined,
    outlineLayers: 0,
    outlineColor: [1, 0.6, 0.1],
    outlineThickness: 2,
    reflections: undefined,
    autoExposure: undefined,
    lut: undefined,
    motionBlur: undefined
  };
}
/**
 * The settings a chain runs with after drawing its scene with `samples` per pixel: FXAA stands in when the scene was
 * to be multisampled and the device gave one sample. `into` is filled in that case, so a frame allocates nothing.
 */
export function chainSettings3D(
  settings: PostProcessSettings3D,
  samples: number,
  into: PostProcessSettings3D
): PostProcessSettings3D {
  if (!settings.msaa || samples > 1 || settings.fxaa) return settings;
  Object.assign(into, settings);
  into.fxaa = true;
  return into;
}
/** Number of bloom levels that fit the output size. */
export function bloomLevelCount3D(settings: PostProcessSettings3D, width: number, height: number): number {
  if (!settings.bloom || !(settings.bloomIntensity > 0)) return 0;
  const wanted = Math.min(Math.max(Math.floor(settings.bloomLevels) || 1, 1), POST3D_LIMITS.maxBloomLevels);
  let levels = 0,
    w = width,
    h = height;
  while (levels < wanted && w >= 4 && h >= 4) {
    w >>= 1;
    h >>= 1;
    levels++;
  }
  return levels;
}
/** Composite parameters in the order both shader languages read them: two vec4. */
export function writeCompositeParams3D(
  out: Float32Array,
  settings: PostProcessSettings3D,
  levels: number,
  toneMapping: ToneMapping3D,
  encode: boolean
): void {
  out[0] = levels > 0 ? settings.bloomIntensity / levels : 0;
  out[1] = toneMapping === 'aces' ? 2 : toneMapping === 'reinhard' ? 1 : 0;
  out[2] = encode ? 1 : 0;
  out[3] = Math.min(Math.max(settings.vignette, 0), 1);
  out[4] = Math.max(settings.saturation, 0);
  out[5] = Math.max(settings.contrast, 0);
  out[6] = Math.max(settings.brightness, 0);
  out[7] = 0;
}

export const POST_VERTEX_GLSL_3D = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    vUv = p;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
const GLSL_HEAD = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSource;
uniform vec4 uA; // per pass, see below
uniform vec4 uB;
`;
const GLSL_DEPTH = /* glsl */ `
uniform highp sampler2D uDepth;
uniform mat4 uInverseProjection;
uniform vec4 uFlags;       // y: ambient occlusion on; z, w: texel size
/** Stored depth, 0 at the near plane and 1 at the far plane. */
float rawDepth(vec2 uv) {
    ivec2 size = textureSize(uDepth, 0);
    return texelFetch(uDepth, clamp(ivec2(uv * vec2(size)), ivec2(0), size - 1), 0).r;
}
vec3 unprojectDepth(vec2 uv, float depth) {
    vec4 view = uInverseProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    return view.xyz / view.w;
}
/** Distance from the camera plane, in world units. */
float sceneDepth(vec2 uv) { return -unprojectDepth(uv, rawDepth(uv)).z; }
`;
/** uA: radius, intensity, bias. Writes occlusion (1 = open) to every channel. */
export const POST_SSAO_GLSL_3D =
  GLSL_HEAD +
  GLSL_DEPTH +
  /* glsl */ `
vec3 viewPosition(vec2 uv) {
    return unprojectDepth(uv, rawDepth(uv));
}
void main() {
    float depth = rawDepth(vUv);
    vec3 p = unprojectDepth(vUv, depth);
    // The surface normal comes from neighbouring depths, so no extra buffer is needed.
    vec3 n = normalize(cross(dFdx(p), dFdy(p)));
    // Derivatives above need the entire quad. Sky pixels need no neighbourhood taps.
    if (depth >= 0.99999) {
        outColor = vec4(1.0);
        return;
    }
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    // The view-space length of one texel gives a local search radius for any projection.
    vec2 texel = uFlags.zw;
    vec2 viewStep = vec2(length(unprojectDepth(vUv + vec2(texel.x, 0.0), depth) - p),
        length(unprojectDepth(vUv + vec2(0.0, texel.y), depth) - p));
    vec2 radiusUv = uA.x * texel / max(viewStep, vec2(0.000001));
    float occlusion = 0.0, reach = uA.x * uA.x;
    for (int i = 0; i < 12; i++) {
        float angle = noise + float(i) * 2.399963;
        vec3 v = viewPosition(vUv + vec2(cos(angle), sin(angle)) * ((float(i) + 0.5) / 12.0) * radiusUv) - p;
        float d2 = dot(v, v);
        occlusion += max(dot(n, v) * inversesqrt(d2 + 0.000001) - uA.z, 0.0) / (1.0 + d2 / reach) * step(d2, reach * 4.0);
    }
    float open = clamp(1.0 - uA.y * occlusion / 12.0 * 2.5, 0.0, 1.0);
    outColor = vec4(vec3(open), 1.0);
}`;
/** uA: xy source texel, z threshold, w knee. uB.x: 1 applies the brightness prefilter. */
export function postDownGlsl3D(exposure?: string): string {
  return (
    GLSL_HEAD +
    (exposure ?? '') +
    /* glsl */ `
void main() {
    vec3 c = texture(uSource, vUv).rgb * 4.0;
    c += texture(uSource, vUv + uA.xy).rgb + texture(uSource, vUv - uA.xy).rgb;
    c += texture(uSource, vUv + vec2(uA.x, -uA.y)).rgb + texture(uSource, vUv + vec2(-uA.x, uA.y)).rgb;
    c *= 0.125;
    if (uB.x > 0.5) {
        // Clamp runaway highlights so single pixels cannot flicker across the whole pyramid.
        ${exposure === undefined ? '' : 'float shown = max(exposure(), 0.000001);\n        c *= shown;\n        '}c = min(c, vec3(64.0));
        float brightness = max(c.r, max(c.g, c.b)), knee = uA.z * uA.w;
        float soft = clamp(brightness - uA.z + knee, 0.0, 2.0 * knee);
        soft = soft * soft / (4.0 * knee + 0.0001);
        c *= max(soft, brightness - uA.z) / max(brightness, 0.0001);
    ${exposure === undefined ? '' : '    c /= shown;\n    '}}
    outColor = vec4(c, 1.0);
}`
  );
}
export const POST_DOWN_GLSL_3D = postDownGlsl3D();
/** uA.xy: source texel. Drawn with additive blending onto the next larger level. */
export const POST_UP_GLSL_3D =
  GLSL_HEAD +
  /* glsl */ `
void main() {
    vec2 h = uA.xy;
    vec3 c = texture(uSource, vUv + vec2(-2.0 * h.x, 0.0)).rgb + texture(uSource, vUv + vec2(2.0 * h.x, 0.0)).rgb
        + texture(uSource, vUv + vec2(0.0, 2.0 * h.y)).rgb + texture(uSource, vUv + vec2(0.0, -2.0 * h.y)).rgb;
    c += 2.0 * (texture(uSource, vUv + vec2(-h.x, h.y)).rgb + texture(uSource, vUv + vec2(h.x, h.y)).rgb
        + texture(uSource, vUv + vec2(h.x, -h.y)).rgb + texture(uSource, vUv + vec2(-h.x, -h.y)).rgb);
    outColor = vec4(c / 12.0, 1.0);
}`;
/** uA: focus distance, sharp half-range, largest radius in pixels. Blurs by distance from the focused zone. */
export const POST_DOF_GLSL_3D =
  GLSL_HEAD +
  GLSL_DEPTH +
  /* glsl */ `
float blurRadius(vec2 uv) { return clamp((abs(sceneDepth(uv) - uA.x) - uA.y) / max(uA.y, 0.001), 0.0, 1.0) * uA.z; }
void main() {
    vec4 center = texture(uSource, vUv);
    float radius = blurRadius(vUv);
    vec3 sum = center.rgb;
    float weight = 1.0;
    // A sharp pixel gathers nothing, so focused objects keep crisp edges against a blurred backdrop.
    if (radius > 0.5) {
        for (int i = 0; i < 16; i++) {
            float angle = float(i) * 2.399963;
            vec2 uv = vUv + vec2(cos(angle), sin(angle)) * sqrt((float(i) + 0.5) / 16.0) * radius * uFlags.zw;
            // Sharp neighbours contribute little, which keeps them from smearing into the blur.
            float w = mix(0.15, 1.0, clamp(blurRadius(uv) / radius, 0.0, 1.0));
            sum += texture(uSource, uv).rgb * w;
            weight += w;
        }
    }
    outColor = vec4(sum / weight, center.a);
}`;
/** uA: bloom scale, tone mapping, sRGB encode, vignette. uB: saturation, contrast, brightness. */
const ENCODE_GLSL = 'c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));',
  DECODE_GLSL = 'c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));',
  GRADED_GLSL = '\n    ' + ENCODE_GLSL + '\n    c = clamp(gradeOf(c), 0.0, 1.0);',
  ENCODED_OUTLINE_GLSL =
    'mix(uOutline.rgb * 12.92, 1.055 * pow(uOutline.rgb, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), uOutline.rgb))';
/** `exposure` and `grade` as in the WGSL below. */
export function postCompositeGlsl3D(customPost?: string, exposure?: string, grade?: string): string {
  return (
    GLSL_HEAD.replace(
      '#version 300 es\n',
      '#version 300 es\n' + (customPost === undefined ? '' : '#define CUSTOM_POST\n')
    ) +
    GLSL_DEPTH +
    /* glsl */ `
uniform sampler2D uBloom;
uniform sampler2D uAo;
uniform sampler2D uMask;
uniform vec4 uOutline; // rgb and width in pixels; 0 width is off
float maskAt(vec2 uv) { return texture(uMask, uv).r; }
vec3 sceneColor(vec2 uv) { return texture(uSource, uv).rgb; }
#ifdef CUSTOM_POST
uniform vec4 uPostCustom[4];
${customPost ?? ''}
#endif
${exposure ?? ''}${grade ?? ''}void main() {
    vec4 scene = texture(uSource, vUv);
    vec3 c = scene.rgb;
    if (uFlags.y > 0.5) {
        // Five taps hide the per-pixel sampling pattern of the occlusion pass.
        vec2 t = uFlags.zw * 1.5;
        c *= 0.2 * (texture(uAo, vUv).r + texture(uAo, vUv + t).r + texture(uAo, vUv - t).r + texture(uAo, vUv + vec2(t.x, -t.y)).r + texture(uAo, vUv + vec2(-t.x, t.y)).r);
    }
    if (uA.x > 0.0) c += texture(uBloom, vUv).rgb * uA.x;
    #ifdef CUSTOM_POST
    c = max(customPost(c, vUv), vec3(0.0));
    #endif
    ${exposure === undefined ? '' : 'c *= exposure();\n    '}c *= uB.z;
    if (uA.y > 1.5) c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
    else if (uA.y > 0.5) c = c / (1.0 + c);
    c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uB.x);
    c = (c - 0.18) * uB.y + 0.18;
    c *= 1.0 - uA.w * smoothstep(0.3, 0.75, distance(vUv, vec2(0.5)));
    c = clamp(c, 0.0, 1.0);${grade === undefined ? '' : GRADED_GLSL}
    if (uOutline.w > 0.0) {
        // The outline is where the mask is present nearby but not at this pixel.
        vec2 t = uFlags.zw * uOutline.w, d = t * 0.7071;
        float around = max(max(maskAt(vUv + vec2(t.x, 0.0)), maskAt(vUv - vec2(t.x, 0.0))), max(maskAt(vUv + vec2(0.0, t.y)), maskAt(vUv - vec2(0.0, t.y))));
        around = max(around, max(max(maskAt(vUv + d), maskAt(vUv - d)), max(maskAt(vUv + vec2(d.x, -d.y)), maskAt(vUv + vec2(-d.x, d.y)))));
        c = mix(c, ${grade === undefined ? 'uOutline.rgb' : ENCODED_OUTLINE_GLSL}, clamp(around - maskAt(vUv), 0.0, 1.0));
    }
    ${grade === undefined ? 'if (uA.z > 0.5) ' + ENCODE_GLSL : 'if (uA.z <= 0.5) ' + DECODE_GLSL}
    outColor = vec4(c, scene.a);
}`
  );
}
/** uA.xy: source texel; uA.z: 1 converts the sRGB-encoded result back to linear for an encoding target. */
export const POST_FXAA_GLSL_3D =
  GLSL_HEAD +
  /* glsl */ `
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
    vec2 t = uA.xy;
    vec4 middle = texture(uSource, vUv);
    float nw = luma(texture(uSource, vUv + vec2(-t.x, -t.y)).rgb), ne = luma(texture(uSource, vUv + vec2(t.x, -t.y)).rgb);
    float sw = luma(texture(uSource, vUv + vec2(-t.x, t.y)).rgb), se = luma(texture(uSource, vUv + vec2(t.x, t.y)).rgb), m = luma(middle.rgb);
    float low = min(m, min(min(nw, ne), min(sw, se))), high = max(m, max(max(nw, ne), max(sw, se)));
    vec3 result = middle.rgb;
    // Skip flat regions: only edges with visible contrast are filtered.
    if (high - low > max(0.0312, high * 0.125)) {
        vec2 dir = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
        float reduce = max((nw + ne + sw + se) * 0.03125, 0.0078125);
        dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), vec2(-8.0), vec2(8.0)) * t;
        vec3 a = 0.5 * (texture(uSource, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture(uSource, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
        vec3 b = a * 0.5 + 0.25 * (texture(uSource, vUv - dir * 0.5).rgb + texture(uSource, vUv + dir * 0.5).rgb);
        float lb = luma(b);
        result = lb < low || lb > high ? a : b;
    }
    if (uA.z > 0.5) result = mix(result / 12.92, pow((result + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), result));
    outColor = vec4(result, middle.a);
}`;

const WGSL_HEAD = /* wgsl */ `
struct Params {
    a: vec4f,
    b: vec4f,
    flags: vec4f,  // y: ambient occlusion on; z, w: texel size
    custom: array<vec4f, 4>,
    outline: vec4f, // rgb and width in pixels; 0 width is off
    inverseProjection: mat4x4f,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;
@group(0) @binding(3) var bloom: texture_2d<f32>;
@group(0) @binding(4) var depthTexture: texture_depth_2d;
@group(0) @binding(5) var aoTexture: texture_2d<f32>;
@group(0) @binding(6) var maskTexture: texture_2d<f32>;
struct VertexOutput { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> VertexOutput {
    let p = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
    var output: VertexOutput;
    output.position = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
    // Texture rows run top-down, so V is flipped relative to clip space.
    output.uv = vec2f(p.x, 1.0 - p.y);
    return output;
}
fn tap(uv: vec2f) -> vec3f { return textureSampleLevel(source, linearSampler, uv, 0.0).rgb; }
fn sceneColor(uv: vec2f) -> vec3f { return tap(uv); }
/** Stored depth, 0 at the near plane and 1 at the far plane. */
fn rawDepth(uv: vec2f) -> f32 {
    let size = vec2f(textureDimensions(depthTexture));
    return textureLoad(depthTexture, vec2i(clamp(uv * size, vec2f(0.0), size - 1.0)), 0);
}
fn unprojectDepth(uv: vec2f, depth: f32) -> vec3f {
    // Convert top-down texture UVs and stored [0,1] depth to the camera's clip space.
    let clip = vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth * 2.0 - 1.0, 1.0);
    let view = params.inverseProjection * clip;
    return view.xyz / view.w;
}
/** Distance from the camera plane, in world units. */
fn sceneDepth(uv: vec2f) -> f32 { return -unprojectDepth(uv, rawDepth(uv)).z; }
`;
export const POST_SSAO_WGSL_3D =
  WGSL_HEAD +
  /* wgsl */ `
fn viewPosition(uv: vec2f) -> vec3f {
    return unprojectDepth(uv, rawDepth(uv));
}
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let depth = rawDepth(input.uv);
    let p = unprojectDepth(input.uv, depth);
    // Framebuffer Y points down, so the Y derivative is negated to keep the normal facing the camera.
    let n = normalize(cross(dpdx(p), -dpdy(p)));
    let noise = fract(52.9829189 * fract(dot(input.position.xy, vec2f(0.06711056, 0.00583715)))) * 6.2831853;
    let texel = params.flags.zw;
    let viewStep = vec2f(length(unprojectDepth(input.uv + vec2f(texel.x, 0.0), depth) - p),
        length(unprojectDepth(input.uv + vec2f(0.0, texel.y), depth) - p));
    let radiusUv = params.a.x * texel / max(viewStep, vec2f(0.000001));
    let reach = params.a.x * params.a.x;
    var occlusion = 0.0;
    for (var i = 0; i < 12; i++) {
        let angle = noise + f32(i) * 2.399963;
        // The disc is mirrored in Y so both backends sample the same scene points.
        let v = viewPosition(input.uv + vec2f(cos(angle), -sin(angle)) * ((f32(i) + 0.5) / 12.0) * radiusUv) - p;
        let d2 = dot(v, v);
        occlusion += max(dot(n, v) * inverseSqrt(d2 + 0.000001) - params.a.z, 0.0) / (1.0 + d2 / reach) * step(d2, reach * 4.0);
    }
    var open = clamp(1.0 - params.a.y * occlusion / 12.0 * 2.5, 0.0, 1.0);
    if (depth >= 0.99999) { open = 1.0; }
    return vec4f(vec3f(open), 1.0);
}`;
/** `exposure` declares `fn exposure() -> f32`: what is bright is then told by the light the picture is shown with. */
export function postDownWgsl3D(exposure?: string): string {
  return (
    WGSL_HEAD +
    (exposure ?? '') +
    /* wgsl */ `
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let o = params.a.xy;
    var c = tap(input.uv) * 4.0 + tap(input.uv + o) + tap(input.uv - o) + tap(input.uv + vec2f(o.x, -o.y)) + tap(input.uv + vec2f(-o.x, o.y));
    c *= 0.125;
    if (params.b.x > 0.5) {
        ${exposure === undefined ? '' : 'let shown = max(exposure(), 0.000001);\n        c *= shown;\n        '}c = min(c, vec3f(64.0));
        let brightness = max(c.r, max(c.g, c.b));
        let knee = params.a.z * params.a.w;
        var soft = clamp(brightness - params.a.z + knee, 0.0, 2.0 * knee);
        soft = soft * soft / (4.0 * knee + 0.0001);
        c *= max(soft, brightness - params.a.z) / max(brightness, 0.0001);
    ${exposure === undefined ? '' : '    c /= shown;\n    '}}
    return vec4f(c, 1.0);
}`
  );
}
export const POST_DOWN_WGSL_3D = postDownWgsl3D();
export const POST_UP_WGSL_3D =
  WGSL_HEAD +
  /* wgsl */ `
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let h = params.a.xy;
    let uv = input.uv;
    var c = tap(uv + vec2f(-2.0 * h.x, 0.0)) + tap(uv + vec2f(2.0 * h.x, 0.0)) + tap(uv + vec2f(0.0, 2.0 * h.y)) + tap(uv + vec2f(0.0, -2.0 * h.y));
    c += 2.0 * (tap(uv + vec2f(-h.x, h.y)) + tap(uv + vec2f(h.x, h.y)) + tap(uv + vec2f(h.x, -h.y)) + tap(uv + vec2f(-h.x, -h.y)));
    return vec4f(c / 12.0, 1.0);
}`;
export const POST_DOF_WGSL_3D =
  WGSL_HEAD +
  /* wgsl */ `
fn blurRadius(uv: vec2f) -> f32 { return clamp((abs(sceneDepth(uv) - params.a.x) - params.a.y) / max(params.a.y, 0.001), 0.0, 1.0) * params.a.z; }
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let center = textureSampleLevel(source, linearSampler, input.uv, 0.0);
    let radius = blurRadius(input.uv);
    var sum = center.rgb;
    var weight = 1.0;
    // A sharp pixel gathers nothing, so focused objects keep crisp edges against a blurred backdrop.
    if (radius > 0.5) {
        for (var i = 0; i < 16; i++) {
            let angle = f32(i) * 2.399963;
            let uv = input.uv + vec2f(cos(angle), -sin(angle)) * sqrt((f32(i) + 0.5) / 16.0) * radius * params.flags.zw;
            // Sharp neighbours contribute little, which keeps them from smearing into the blur.
            let w = mix(0.15, 1.0, clamp(blurRadius(uv) / radius, 0.0, 1.0));
            sum += tap(uv) * w;
            weight += w;
        }
    }
    return vec4f(sum / weight, center.a);
}`;
const ENCODE = 'c = mix(c * 12.92, 1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, step(vec3f(0.0031308), c));',
  DECODE = 'c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3f(2.4)), step(vec3f(0.04045), c));',
  GRADED = '\n    ' + ENCODE + '\n    c = clamp(gradeOf(c), vec3f(0.0), vec3f(1.0));',
  ENCODED_OUTLINE =
    'mix(params.outline.rgb * 12.92, 1.055 * pow(params.outline.rgb, vec3f(1.0 / 2.4)) - 0.055, step(vec3f(0.0031308), params.outline.rgb))';
/**
 * `exposure` and `grade` are what effects put in, with the functions `exposure` and `gradeOf`. A grade is looked up
 * by the encoded color, so the outline after it is mixed encoded as well, and a target that encodes gets linear light
 * back.
 */
export function postCompositeWgsl3D(customPost?: string, exposure?: string, grade?: string): string {
  return (
    WGSL_HEAD +
    (customPost ?? '') +
    (exposure ?? '') +
    (grade ?? '') +
    /* wgsl */ `
fn occlusionTap(uv: vec2f) -> f32 { return textureSampleLevel(aoTexture, linearSampler, uv, 0.0).r; }
fn maskAt(uv: vec2f) -> f32 { return textureSampleLevel(maskTexture, linearSampler, uv, 0.0).r; }
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let scene = textureSampleLevel(source, linearSampler, input.uv, 0.0);
    var c = scene.rgb;
    if (params.flags.y > 0.5) {
        // Five taps hide the per-pixel sampling pattern of the occlusion pass.
        let t = params.flags.zw * 1.5;
        c *= 0.2 * (occlusionTap(input.uv) + occlusionTap(input.uv + t) + occlusionTap(input.uv - t) + occlusionTap(input.uv + vec2f(t.x, -t.y)) + occlusionTap(input.uv + vec2f(-t.x, t.y)));
    }
    c += textureSampleLevel(bloom, linearSampler, input.uv, 0.0).rgb * params.a.x;
    ${customPost === undefined ? '' : 'c = max(customPost(c, input.uv), vec3f(0.0));'}
    ${exposure === undefined ? '' : 'c *= exposure();\n    '}c *= params.b.z;
    if (params.a.y > 1.5) { c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }
    else if (params.a.y > 0.5) { c = c / (1.0 + c); }
    c = mix(vec3f(dot(c, vec3f(0.2126, 0.7152, 0.0722))), c, params.b.x);
    c = (c - 0.18) * params.b.y + 0.18;
    c *= 1.0 - params.a.w * smoothstep(0.3, 0.75, distance(input.uv, vec2f(0.5)));
    c = clamp(c, vec3f(0.0), vec3f(1.0));${grade === undefined ? '' : GRADED}
    if (params.outline.w > 0.0) {
        // The outline is where the mask is present nearby but not at this pixel.
        let t = params.flags.zw * params.outline.w;
        let d = t * 0.7071;
        let uv = input.uv;
        var around = max(max(maskAt(uv + vec2f(t.x, 0.0)), maskAt(uv - vec2f(t.x, 0.0))), max(maskAt(uv + vec2f(0.0, t.y)), maskAt(uv - vec2f(0.0, t.y))));
        around = max(around, max(max(maskAt(uv + d), maskAt(uv - d)), max(maskAt(uv + vec2f(d.x, -d.y)), maskAt(uv + vec2f(-d.x, d.y)))));
        c = mix(c, ${grade === undefined ? 'params.outline.rgb' : ENCODED_OUTLINE}, clamp(around - maskAt(uv), 0.0, 1.0));
    }
    ${grade === undefined ? 'if (params.a.z > 0.5) { ' + ENCODE + ' }' : 'if (params.a.z <= 0.5) { ' + DECODE + ' }'}
    return vec4f(c, scene.a);
}`
  );
}
export const POST_FXAA_WGSL_3D =
  WGSL_HEAD +
  /* wgsl */ `
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.299, 0.587, 0.114)); }
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let t = params.a.xy;
    let uv = input.uv;
    let middle = textureSampleLevel(source, linearSampler, uv, 0.0);
    let nw = luma(tap(uv + vec2f(-t.x, -t.y)));
    let ne = luma(tap(uv + vec2f(t.x, -t.y)));
    let sw = luma(tap(uv + vec2f(-t.x, t.y)));
    let se = luma(tap(uv + vec2f(t.x, t.y)));
    let m = luma(middle.rgb);
    let low = min(m, min(min(nw, ne), min(sw, se)));
    let high = max(m, max(max(nw, ne), max(sw, se)));
    var result = middle.rgb;
    if (high - low > max(0.0312, high * 0.125)) {
        var dir = vec2f(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
        let reduce = max((nw + ne + sw + se) * 0.03125, 0.0078125);
        dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), vec2f(-8.0), vec2f(8.0)) * t;
        let a = 0.5 * (tap(uv + dir * (1.0 / 3.0 - 0.5)) + tap(uv + dir * (2.0 / 3.0 - 0.5)));
        let b = a * 0.5 + 0.25 * (tap(uv - dir * 0.5) + tap(uv + dir * 0.5));
        let lb = luma(b);
        if (lb < low || lb > high) { result = a; } else { result = b; }
    }
    if (params.a.z > 0.5) { result = mix(result / 12.92, pow((result + 0.055) / 1.055, vec3f(2.4)), step(vec3f(0.04045), result)); }
    return vec4f(result, middle.a);
}`;

// ---- the longer chain: settled color, upscaling and the application's list of passes ----
/** Occlusion and the custom hook applied to the scene ahead of the composite, at the scene's own size. */
export function postSettleGlsl3D(customPost?: string): string {
  return (
    GLSL_HEAD.replace(
      '#version 300 es\n',
      '#version 300 es\n' + (customPost === undefined ? '' : '#define CUSTOM_POST\n')
    ) +
    GLSL_DEPTH +
    /* glsl */ `
uniform sampler2D uAo;
vec3 sceneColor(vec2 uv) { return texture(uSource, uv).rgb; }
#ifdef CUSTOM_POST
uniform vec4 uPostCustom[4];
${customPost ?? ''}
#endif
void main() {
    vec4 scene = texture(uSource, vUv);
    vec3 c = scene.rgb;
    if (uFlags.y > 0.5) {
        vec2 t = uFlags.zw * 1.5;
        c *= 0.2 * (texture(uAo, vUv).r + texture(uAo, vUv + t).r + texture(uAo, vUv - t).r + texture(uAo, vUv + vec2(t.x, -t.y)).r + texture(uAo, vUv + vec2(-t.x, t.y)).r);
    }
    #ifdef CUSTOM_POST
    c = max(customPost(c, vUv), vec3(0.0));
    #endif
    outColor = vec4(c, scene.a);
}`
  );
}
export function postSettleWgsl3D(customPost?: string): string {
  return (
    WGSL_HEAD +
    (customPost ?? '') +
    /* wgsl */ `
fn occlusionTap(uv: vec2f) -> f32 { return textureSampleLevel(aoTexture, linearSampler, uv, 0.0).r; }
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let scene = textureSampleLevel(source, linearSampler, input.uv, 0.0);
    var c = scene.rgb;
    if (params.flags.y > 0.5) {
        let t = params.flags.zw * 1.5;
        c *= 0.2 * (occlusionTap(input.uv) + occlusionTap(input.uv + t) + occlusionTap(input.uv - t) + occlusionTap(input.uv + vec2f(t.x, -t.y)) + occlusionTap(input.uv + vec2f(-t.x, t.y)));
    }
    ${customPost === undefined ? '' : 'c = max(customPost(c, input.uv), vec3f(0.0));'}
    return vec4f(c, scene.a);
}`
  );
}
// Bicubic (Catmull-Rom) enlargement. Colors are weighed down by their brightness while they are mixed, so a very
// bright texel does not spread, and the result stays within its four nearest texels, so edges grow no halo.
export const POST_UPSCALE_GLSL_3D =
  GLSL_HEAD +
  /* glsl */ `
vec3 weigh(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
vec4 cubic(float f) {
    return vec4(f * (-0.5 + f * (1.0 - 0.5 * f)), 1.0 + f * f * (-2.5 + 1.5 * f), f * (0.5 + f * (2.0 - 1.5 * f)), f * f * (-0.5 + 0.5 * f));
}
void main() {
    ivec2 size = textureSize(uSource, 0);
    vec2 at = vUv * vec2(size) - 0.5, base = floor(at), f = at - base;
    vec4 wx = cubic(f.x), wy = cubic(f.y);
    vec3 sum = vec3(0.0), low = vec3(1.0), high = vec3(0.0);
    for (int y = 0; y < 4; y++) {
        for (int x = 0; x < 4; x++) {
            vec3 c = weigh(max(texelFetch(uSource, clamp(ivec2(base) + ivec2(x - 1, y - 1), ivec2(0), size - 1), 0).rgb, vec3(0.0)));
            sum += c * wx[x] * wy[y];
            if (x > 0 && x < 3 && y > 0 && y < 3) { low = min(low, c); high = max(high, c); }
        }
    }
    vec3 c = clamp(sum, low, high);
    outColor = vec4(c / max(1.0 - max(c.r, max(c.g, c.b)), 0.0001), texture(uSource, vUv).a);
}`;
export const POST_UPSCALE_WGSL_3D =
  WGSL_HEAD +
  /* wgsl */ `
fn weigh(c: vec3f) -> vec3f { return c / (1.0 + max(c.r, max(c.g, c.b))); }
fn cubic(f: f32) -> vec4f {
    return vec4f(f * (-0.5 + f * (1.0 - 0.5 * f)), 1.0 + f * f * (-2.5 + 1.5 * f), f * (0.5 + f * (2.0 - 1.5 * f)), f * f * (-0.5 + 0.5 * f));
}
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let size = vec2i(textureDimensions(source));
    let at = input.uv * vec2f(size) - 0.5;
    let base = floor(at);
    let wx = cubic(at.x - base.x);
    let wy = cubic(at.y - base.y);
    var sum = vec3f(0.0);
    var low = vec3f(1.0);
    var high = vec3f(0.0);
    for (var y = 0; y < 4; y++) {
        for (var x = 0; x < 4; x++) {
            let c = weigh(max(textureLoad(source, clamp(vec2i(base) + vec2i(x - 1, y - 1), vec2i(0), size - 1), 0).rgb, vec3f(0.0)));
            sum += c * wx[x] * wy[y];
            if (x > 0 && x < 3 && y > 0 && y < 3) { low = min(low, c); high = max(high, c); }
        }
    }
    let c = clamp(sum, low, high);
    return vec4f(c / max(1.0 - max(c.r, max(c.g, c.b)), 0.0001), textureSampleLevel(source, linearSampler, input.uv, 0.0).a);
}`;
/** uA.z: 1 converts the sRGB-encoded picture back to linear for an encoding target. */
export const POST_COPY_GLSL_3D =
  GLSL_HEAD +
  /* glsl */ `
void main() {
    vec4 c = texture(uSource, vUv);
    if (uA.z > 0.5) c.rgb = mix(c.rgb / 12.92, pow((c.rgb + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c.rgb));
    outColor = c;
}`;
export const POST_COPY_WGSL_3D =
  WGSL_HEAD +
  /* wgsl */ `
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let c = textureSampleLevel(source, linearSampler, input.uv, 0.0);
    if (params.a.z > 0.5) { return vec4f(mix(c.rgb / 12.92, pow((c.rgb + 0.055) / 1.055, vec3f(2.4)), step(vec3f(0.04045), c.rgb)), c.a); }
    return c;
}`;
/** The vertex stage put before the source of an engine effect; see PostContext3D.pipeline. */
export const POST_VERTEX_WGSL_3D = /* wgsl */ `
struct VertexOutput { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> VertexOutput {
    let p = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
    // Texture rows run top-down, so V is flipped relative to clip space.
    return VertexOutput(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
`;
/** The scene's depth, read at its nearest texel, written as the depth of a larger or smaller attachment. */
export const POST_DEPTH_COPY_GLSL_3D = /* glsl */ `#version 300 es
precision highp float;
uniform highp sampler2D uDepth;
in vec2 vUv;
out vec4 outColor;
void main() {
    ivec2 size = textureSize(uDepth, 0);
    gl_FragDepth = texelFetch(uDepth, clamp(ivec2(vUv * vec2(size)), ivec2(0), size - 1), 0).r;
    outColor = vec4(0.0);
}`;
export const POST_DEPTH_COPY_WGSL_3D =
  /* wgsl */ `
@group(0) @binding(0) var depthTexture: texture_depth_2d;` +
  POST_VERTEX_WGSL_3D +
  /* wgsl */ `
@fragment fn fragmentMain(input: VertexOutput) -> @builtin(frag_depth) f32 {
    let size = vec2f(textureDimensions(depthTexture));
    return textureLoad(depthTexture, vec2i(clamp(input.uv * size, vec2f(0.0), size - 1.0)), 0);
}`;

/**
 * What the scene pass writes beside its color, read back. Normals: world normal folded into rg by its octahedron,
 * roughness in b, a above one half where a surface wrote them. Velocities: the part of the screen a point moved since
 * the last frame, x right and y down; values past 2 stand where nothing was written.
 */
export const POST_SURFACE_WGSL_3D = /* wgsl */ `
fn normalWritten(texel: vec4f) -> bool { return texel.a > 0.5; }
fn unfoldNormal(texel: vec4f) -> vec3f {
    let e = texel.rg * 2.0 - 1.0;
    var n = vec3f(e, 1.0 - abs(e.x) - abs(e.y));
    if (n.z < 0.0) { n = vec3f((1.0 - abs(e.yx)) * select(vec2f(-1.0), vec2f(1.0), e >= vec2f(0.0)), n.z); }
    return normalize(n);
}
fn velocityWritten(texel: vec4f) -> bool { return abs(texel.x) < 2.0; }
`;
/** What POST_SURFACE_WGSL_3D takes for "not written", as an 8-bit normal and a half-float velocity texel. */
export const POST_UNWRITTEN_3D = Object.freeze({ normal: 0, velocityHalf: 0x4400, velocity: 4 } as const);

/** Floats of the uniform block of a list pass, and where its members start. */
export const POST_PASS_FLOATS_3D = 148;
export const POST_PASS_OFFSETS_3D = Object.freeze({
  custom: 0,
  viewProjection: 64,
  previousViewProjection: 80,
  cameraMatrix: 96,
  inverseProjection: 112,
  size: 128,
  resolution: 132,
  time: 136,
  cameraPosition: 140,
  output: 144
} as const);
/** Vectors of the block behind `postData`, whatever length a pass's data has: the rest is zero. */
export const POST_DATA_VECTORS_3D = 256;
const POST_DATA_WGSL = /* wgsl */ `
struct PostData { values: array<vec4f, ${POST_DATA_VECTORS_3D}> }
@group(0) @binding(9) var<uniform> passData: PostData;
/** Four numbers of the pass's data, from 4 * index on. */
fn postData(index: i32) -> vec4f {
    if (index < 0 || index >= ${POST_DATA_VECTORS_3D}) { return vec4f(0.0); }
    return passData.values[index];
}
`;
// A texture, since a fragment shader need not have room for so many uniforms.
const POST_DATA_GLSL = /* glsl */ `
uniform highp sampler2D uPostData;
vec4 postData(int index) {
    return index < 0 || index >= ${POST_DATA_VECTORS_3D} ? vec4(0.0) : texelFetch(uPostData, ivec2(index, 0), 0);
}
`;
/**
 * A pass of the application's list. Its source is put between these names and the entry point; `data` when it calls
 * postData().
 */
export function postPassWgsl3D(source: string, data = false): string {
  return (
    /* wgsl */ `
struct Params {
    custom: array<vec4f, 16>,
    viewProjection: mat4x4f,
    previousViewProjection: mat4x4f,
    cameraMatrix: mat4x4f,
    inverseProjection: mat4x4f,
    size: vec4f,           // width and height of the picture, and one over each
    resolution: vec4f,     // width and height the scene was drawn at, then of the output
    time: vec4f,           // seconds, seconds of the last frame, frame number, seconds of this frame
    cameraPosition: vec4f,
    output: vec4f,         // x: 1 converts the encoded picture to linear for an encoding target
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;
@group(0) @binding(3) var depthTexture: texture_depth_2d;
@group(0) @binding(4) var normalTexture: texture_2d<f32>;
@group(0) @binding(5) var velocityTexture: texture_2d<f32>;
@group(0) @binding(6) var customTexture0: texture_2d<f32>;
@group(0) @binding(7) var customTexture1: texture_2d<f32>;
@group(0) @binding(8) var customTextureSampler: sampler;
` +
    POST_VERTEX_WGSL_3D +
    POST_SURFACE_WGSL_3D +
    /* wgsl */ `
fn texelAt(uv: vec2f, size: vec2u) -> vec2i {
    let edge = vec2f(size);
    return vec2i(clamp(uv * edge, vec2f(0.0), edge - 1.0));
}
/** The picture so far, at any place. */
fn sceneColor(uv: vec2f) -> vec3f { return textureSampleLevel(source, linearSampler, uv, 0.0).rgb; }
/** Stored depth, 0 at the near plane and 1 at the far plane. */
fn rawDepth(uv: vec2f) -> f32 { return textureLoad(depthTexture, texelAt(uv, textureDimensions(depthTexture)), 0); }
fn unprojectDepth(uv: vec2f, depth: f32) -> vec3f {
    let view = params.inverseProjection * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth * 2.0 - 1.0, 1.0);
    return view.xyz / view.w;
}
/** Relative to the camera, which looks along its negative z. */
fn viewPosition(uv: vec2f) -> vec3f { return unprojectDepth(uv, rawDepth(uv)); }
/** Distance from the camera plane, in world units. */
fn sceneDepth(uv: vec2f) -> f32 { return -viewPosition(uv).z; }
fn worldPosition(uv: vec2f) -> vec3f { return (params.cameraMatrix * vec4f(viewPosition(uv), 1.0)).xyz; }
/** Unit world normal: the drawn one, or the slope of the depth image where none was written. */
fn sceneNormal(uv: vec2f) -> vec3f {
    let stored = textureLoad(normalTexture, texelAt(uv, textureDimensions(normalTexture)), 0);
    if (normalWritten(stored)) { return unfoldNormal(stored); }
    let size = vec2f(textureDimensions(depthTexture));
    let t = 1.0 / size;
    let at = (floor(clamp(uv * size, vec2f(0.0), size - 1.0)) + 0.5) * t;
    let p = viewPosition(at);
    let l = p - viewPosition(at - vec2f(t.x, 0.0));
    let r = viewPosition(at + vec2f(t.x, 0.0)) - p;
    let u = p - viewPosition(at - vec2f(0.0, t.y));
    let d = viewPosition(at + vec2f(0.0, t.y)) - p;
    // The nearer neighbour lies on the same surface more often.
    let across = select(r, l, abs(l.z) < abs(r.z));
    let down = select(d, u, abs(u.z) < abs(d.z));
    let n = cross(down, across);
    let reach = length(n);
    let facing = select(vec3f(0.0, 0.0, 1.0), n / max(reach, 1e-30), reach > 0.0);
    return normalize((params.cameraMatrix * vec4f(facing, 0.0)).xyz);
}
/** 0 smooth to 1 rough; 1 where none was written. */
fn sceneRoughness(uv: vec2f) -> f32 {
    let stored = textureLoad(normalTexture, texelAt(uv, textureDimensions(normalTexture)), 0);
    return select(1.0, stored.b, normalWritten(stored));
}
/** How far this point moved on screen since the last frame, in uv, if only the camera did. Reads nothing but depth. */
fn cameraVelocity(uv: vec2f) -> vec2f {
    let before = params.previousViewProjection * vec4f(worldPosition(uv), 1.0);
    if (before.w <= 0.0) { return vec2f(0.0); }
    return uv - vec2f(before.x / before.w * 0.5 + 0.5, 0.5 - before.y / before.w * 0.5);
}
/** The same with the movement of the surfaces themselves; that of the camera where none was written. */
fn sceneVelocity(uv: vec2f) -> vec2f {
    let stored = textureLoad(velocityTexture, texelAt(uv, textureDimensions(velocityTexture)), 0);
    if (velocityWritten(stored)) { return stored.xy; }
    return cameraVelocity(uv);
}
` +
    (data ? POST_DATA_WGSL : '') +
    source +
    /* wgsl */ `
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let picture = textureSampleLevel(source, linearSampler, input.uv, 0.0);
    // Half-float surfaces hold no more; an overflow would spread through every blur that follows.
    var c = clamp(postPass(picture.rgb, input.uv), vec3f(0.0), vec3f(65000.0));
    if (params.output.x > 0.5) { c = min(c, vec3f(1.0)); c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3f(2.4)), step(vec3f(0.04045), c)); }
    return vec4f(c, picture.a);
}`
  );
}
/** The same for WebGL2, where no normals or velocities are written: both come from depth. */
export function postPassGlsl3D(source: string, data = false): string {
  return /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSource;
uniform highp sampler2D uDepth;
uniform sampler2D customTexture0;
uniform sampler2D customTexture1;
uniform vec4 uPostCustom[16];
uniform mat4 uPreviousViewProjection;
uniform mat4 uCameraMatrix;
uniform mat4 uInverseProjection;
uniform vec4 uSize;           // width and height of the picture, and one over each
uniform vec4 uResolution;     // width and height the scene was drawn at, then of the output
uniform vec4 uTime;           // seconds, seconds of the last frame, frame number, seconds of this frame
uniform vec4 uCameraPosition;
uniform float uDecode;
vec3 sceneColor(vec2 uv) { return texture(uSource, uv).rgb; }
float rawDepth(vec2 uv) {
    ivec2 size = textureSize(uDepth, 0);
    return texelFetch(uDepth, clamp(ivec2(uv * vec2(size)), ivec2(0), size - 1), 0).r;
}
vec3 unprojectDepth(vec2 uv, float depth) {
    vec4 view = uInverseProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    return view.xyz / view.w;
}
vec3 viewPosition(vec2 uv) { return unprojectDepth(uv, rawDepth(uv)); }
float sceneDepth(vec2 uv) { return -viewPosition(uv).z; }
vec3 worldPosition(vec2 uv) { return (uCameraMatrix * vec4(viewPosition(uv), 1.0)).xyz; }
vec3 sceneNormal(vec2 uv) {
    vec2 size = vec2(textureSize(uDepth, 0)), t = 1.0 / size;
    vec2 at = (floor(clamp(uv * size, vec2(0.0), size - 1.0)) + 0.5) * t;
    vec3 p = viewPosition(at);
    vec3 l = p - viewPosition(at - vec2(t.x, 0.0)), r = viewPosition(at + vec2(t.x, 0.0)) - p;
    vec3 d = p - viewPosition(at - vec2(0.0, t.y)), u = viewPosition(at + vec2(0.0, t.y)) - p;
    vec3 across = abs(l.z) < abs(r.z) ? l : r, up = abs(d.z) < abs(u.z) ? d : u;
    vec3 n = cross(across, up);
    float reach = length(n);
    return normalize((uCameraMatrix * vec4(reach > 0.0 ? n / reach : vec3(0.0, 0.0, 1.0), 0.0)).xyz);
}
float sceneRoughness(vec2 uv) { return 1.0; }
vec2 cameraVelocity(vec2 uv) {
    vec4 before = uPreviousViewProjection * vec4(worldPosition(uv), 1.0);
    return before.w <= 0.0 ? vec2(0.0) : uv - (before.xy / before.w * 0.5 + 0.5);
}
vec2 sceneVelocity(vec2 uv) { return cameraVelocity(uv); }
${data ? POST_DATA_GLSL : ''}${source}
void main() {
    vec4 picture = texture(uSource, vUv);
    vec3 c = clamp(postPass(picture.rgb, vUv), vec3(0.0), vec3(65000.0));
    if (uDecode > 0.5) { c = min(c, vec3(1.0)); c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
    outColor = vec4(c, picture.a);
}`;
}

// The effects of the chain bring their own programs. They are named here for the shader variant census, which reads
// this module.
export { EXPOSURE_ADAPT_GLSL_3D, EXPOSURE_METER_GLSL_3D, EXPOSURE_REDUCE_GLSL_3D } from './postExposure3D.js';
export { POST_EFFECTS_3D } from './postEffects3D.js';
