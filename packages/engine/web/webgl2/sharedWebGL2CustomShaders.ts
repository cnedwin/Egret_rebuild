// SPDX-License-Identifier: Apache-2.0
// The GLSL around the functions of a custom 2D shader: how a draw or a group's picture reaches them and how what they
// return is written. `shaderPrinter2D.ts` lists the bridge functions a printed text calls, and `sharedShading2D.ts` the
// vectors of its window of parameters. The built-in sources are taken as they are, up to their `main`: a picture is
// sampled for a custom shader exactly as it is for an ordinary draw. Loaded with the first custom shader of a Host.
import type { SharedShader2D, SharedShaderText2D } from '@egret/contracts';
import { SHARED_FILTER_PARAMETERS_2D, SHARED_SHADER_ROW_STEP_2D, strideOf } from '../../rendering/sharedShading2D.js';
import {
  hardwareSampledFragmentSource,
  sampledFragmentSource,
  sharedWebGL2ResolveVertexSource,
  sharedWebGL2SolidFragment,
  sharedWebGL2SolidVertexSource,
  sharedWebGL2VertexSource
} from './sharedWebGL2Shaders.js';

/** What a program draws: images of one page, those whose material repeats a region, rectangles, or a group's picture. */
export type ShaderDrawKind = 'page' | 'repeat' | 'solid' | 'filter';
export interface ShaderSourceSettings {
  /** The target mixes stored codes instead of light. */
  readonly coded: boolean;
  /** Pages of colors are decoded and filtered by the texture unit. */
  readonly hardware: boolean;
}
export interface BuiltShaderSource {
  readonly vertex: string;
  readonly fragment: string;
  /** Lines before the author's text, and the lines it has. */
  readonly place: Readonly<Record<'vertex' | 'fragment', readonly [before: number, lines: number]>>;
}
/** The units of a program: the draw's page or the group's picture, up to four extra pictures, and the screen. */
export const SHADER_SCREEN_UNIT = 5;

const beforeMain = (source: string): string => source.slice(0, source.lastIndexOf('void main() {'));
const lines = (text: string): number => text.split('\n').length - 1;
const WINDOW = `layout(std140) uniform S2DWindow { vec4 s2d_rows[1024]; };
`;
/** Every color of an author is a code as it is seen; the built-in functions work on light. */
const TRANSFER = `vec3 s2d_encode(vec3 c) {
    return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - vec3(0.055), greaterThan(c, vec3(0.0031308)));
}
vec3 s2d_decode(vec3 c) {
    return mix(c / 12.92, pow((c + vec3(0.055)) / 1.055, vec3(2.4)), greaterThan(c, vec3(0.04045)));
}
`;
/** From premultiplied light, or from the premultiplied codes of a coded target, to what the author reads. */
const shown = (name: string, light: boolean, premultiplied: boolean): string =>
  // Codes that a target holds are what such an author writes: color above its alpha, light that one filter adds, too.
  !light && premultiplied
    ? `vec4 ${name}(vec4 c) { return c; }\n`
    : `vec4 ${name}(vec4 c) {
    float a = clamp(c.a, 0.0, 1.0);
    if (a <= 0.0) { return vec4(0.0); }
    vec3 u = clamp(c.rgb / a, vec3(0.0), vec3(1.0));
    ${light ? 'u = s2d_encode(u);' : ''}
    return vec4(${premultiplied ? 'u * a' : 'u'}, a);
}
`;
/** From what the author returns to what the target holds. Premultiplied color above its alpha adds light. */
const written = (coded: boolean, premultiplied: boolean): string => `vec4 s2d_written(vec4 c) {
    float a = clamp(c.a, 0.0, 1.0);
${
  premultiplied
    ? coded
      ? '    return vec4(clamp(c.rgb, vec3(0.0), vec3(1.0)), a);'
      : `    vec3 u = clamp(a > 0.0 ? c.rgb / a : c.rgb, vec3(0.0), vec3(1.0));
    return vec4(s2d_decode(u) * (a > 0.0 ? a : 1.0), a);`
    : `    vec3 u = clamp(c.rgb, vec3(0.0), vec3(1.0));
    return vec4(${coded ? 'u' : 's2d_decode(u)'} * a, a);`
}
}
`;
/** Whether pictures of numbers are declared with different samplings: one image may then stand for two of them. */
export function mixedSampling({ textures }: SharedShader2D): boolean {
  const data = textures.filter(one => one.kind === 'data');
  return data.some(one => one.wrap !== data[0]!.wrap || one.filter !== data[0]!.filter);
}
/**
 * An extra picture. One of numbers is read by the texture unit, whose filter and address the Host sets. One of colors
 * may be the page an ordinary draw samples too, so its texels are read, addressed and mixed in light here.
 */
function picture(shader: SharedShader2D, index: number, hardware: boolean): string {
  const { kind, wrap, filter } = shader.textures[index]!,
    name = `S2D_${index}`;
  if (kind === 'data' && !mixedSampling(shader))
    return `vec4 s2d_texture${index}(vec2 uv) { return textureLod(${name}, uv, 0.0); }\n`;
  const repeat = wrap === 'repeat',
    out = kind === 'data' ? '' : 's2d_shown';
  const texel = `vec4 s2d_texel${index}(ivec2 at, ivec2 size) {
    vec4 c = texelFetch(${name}, ${repeat ? '(at + size) % size' : 'clamp(at, ivec2(0), size - ivec2(1))'}, 0);
    return ${hardware || kind === 'data' ? 'c' : 'vec4(s2d_decode(c.rgb), c.a)'};
}
`;
  return (
    texel +
    `vec4 s2d_texture${index}(vec2 uv) {
    ivec2 size = textureSize(${name}, 0);
    vec2 at = ${repeat ? 'fract(uv)' : 'clamp(uv, vec2(0.0), vec2(1.0))'} * vec2(size);
` +
    (filter === 'nearest'
      ? `    return ${out}(s2d_texel${index}(ivec2(floor(at)), size));
}
`
      : `    at -= vec2(0.5);
    ivec2 base = ivec2(floor(at));
    vec2 w = fract(at);
    return ${out}(mix(
        mix(s2d_texel${index}(base, size), s2d_texel${index}(base + ivec2(1, 0), size), w.x),
        mix(s2d_texel${index}(base + ivec2(0, 1), size), s2d_texel${index}(base + ivec2(1, 1), size), w.x), w.y));
}
`)
  );
}
/** The copy of what is drawn holds the target of the draw as it is there, first row at the bottom. */
const SCREEN = `vec4 s2d_screen(vec2 uv) {
    vec2 frame = s2d_rows[0].zw;
    vec2 at = clamp(uv * frame, vec2(0.5), frame - vec2(0.5)) - s2d_screenFrom;
    return s2d_seen(s2d_part(S2D_screen, at, s2d_screenSize));
}
`;
/** Bilinear with transparent texels around a picture in a target: the unit mixes inside, the rest is the share covered. */
const PART = `vec4 s2d_part(highp sampler2D picture, vec2 at, vec2 size) {
    vec2 part = clamp(min(at, size - at) + vec2(0.5), vec2(0.0), vec2(1.0));
    vec2 held = clamp(at, vec2(0.5), size - vec2(0.5));
    return textureLod(picture, vec2(held.x, size.y - held.y) / vec2(textureSize(picture, 0)), 0.0) * (part.x * part.y);
}
`;
const names = (shader: SharedShader2D): string =>
  shader.textures.map((_, i) => `uniform highp sampler2D S2D_${i};\n`).join('') +
  (shader.usesScreen ? 'uniform highp sampler2D S2D_screen;\nuniform vec2 s2d_screenFrom, s2d_screenSize;\n' : '');
/** The bridge functions that are the same for a draw and for a filter. */
function shared(shader: SharedShader2D, hardware: boolean, filter: boolean): string {
  return (
    `float s2d_time() { return s2d_rows[0].x; }
vec2 s2d_screenUv() { return s2d_place / s2d_rows[0].zw; }
` +
    shader.textures.map((_, i) => picture(shader, i, hardware)).join('') +
    (shader.usesScreen || filter ? PART : '') +
    (shader.usesScreen ? SCREEN : '')
  );
}

function drawVertex(shader: SharedShader2D, solid: boolean, text: SharedShaderText2D | undefined): [string, number] {
  const local = shader.usesLocal || shader.vertex,
    head =
      beforeMain(solid ? sharedWebGL2SolidVertexSource : sharedWebGL2VertexSource) +
      WINDOW +
      `// Where the target of a group that reaches over the edge of the frame begins; the positions count from there.
uniform vec2 s2d_origin;
flat out int s2d_first;
out vec2 s2d_place;
out vec2 s2d_local;
int s2d_line;
`;
  return [
    head +
      (text === undefined
        ? ''
        : text.text +
          `
vec4 s2d_param(int slot) { return s2d_rows[s2d_line + slot]; }
float s2d_time() { return s2d_rows[0].x; }
vec2 s2d_texel;
vec2 s2d_pixelSize() { return s2d_texel; }
`) +
      `void main() {
    int slot = int(slotOpacity.x);
    int first = 1 + (slot / ${SHARED_SHADER_ROW_STEP_2D}) * ${strideOf(shader)};
    s2d_line = first + ${local ? 2 : 0};
    s2d_first = s2d_line;
    vec2 at = position;
    s2d_place = position + s2d_origin;
${
  local
    ? `    vec4 across = s2d_rows[first], down = s2d_rows[first + 1];
    s2d_local = vec2(dot(across.xyz, vec3(s2d_place, 1.0)), dot(down.xyz, vec3(s2d_place, 1.0)));`
    : '    s2d_local = vec2(0.0);'
}
${
  solid
    ? ''
    : `    int row = 3 * (slot % ${SHARED_SHADER_ROW_STEP_2D});
    logicalTrim = regions[row];
    contentOrigin = regions[row + 1];
    uvec4 last = regions[row + 2];
    quarterTurn = last.x;
    pageOfRegion = uvec3(0u, last.zw);`
}
${
  text === undefined
    ? ''
    : `    s2d_texel = ${solid ? 'vec2(1.0)' : 'vec2(1.0) / (domain.w == 1u ? vec2(pageOfRegion.yz) : vec2(logicalTrim.xy))'};
    vec2 move = s2d_vertex(s2d_local, uv) - s2d_local;
    float far = length(move);
    if (far > down.w) { move *= down.w / far; }
    move = across.w * vec2(down.y * move.x - across.y * move.y, across.x * move.y - down.x * move.x);
    at += move;
    s2d_place += move;
    // As for every pixel, the place it is drawn at counts, not the one its corner came from.
    s2d_local = vec2(dot(across.xyz, vec3(s2d_place, 1.0)), dot(down.xyz, vec3(s2d_place, 1.0)));`
}
    // Prepared positions use top-left backing pixels; the GL viewport starts at (0, 0).
    gl_Position = vec4(2.0 * at.x / viewport.x - 1.0, 1.0 - 2.0 * at.y / viewport.y, 0.0, 1.0);
    vertexUV = uv;
    vertexLight = light;
    vertexDark = dark;
    drawOpacity = slotOpacity.y;
}
`,
    lines(head)
  ];
}
function drawFragment(
  shader: SharedShader2D,
  kind: Exclude<ShaderDrawKind, 'filter'>,
  settings: ShaderSourceSettings,
  text: SharedShaderText2D
): [string, number] {
  const { coded, hardware } = settings,
    solid = kind === 'solid',
    premultiplied = shader.alpha === 'premultiplied';
  const built = solid
    ? sharedWebGL2SolidFragment(coded)
    : (hardware ? hardwareSampledFragmentSource : sampledFragmentSource)(false, coded, kind === 'repeat');
  const head =
    beforeMain(built) +
    WINDOW +
    names(shader) +
    `flat in int s2d_first;
in vec2 s2d_place;
in vec2 s2d_local;
vec2 s2d_texel;
float s2d_rho;
`;
  return [
    head +
      text.text +
      '\n' +
      TRANSFER +
      shown('s2d_shown', true, premultiplied) +
      (shader.usesScreen ? shown('s2d_seen', !coded, premultiplied) : '') +
      written(coded, premultiplied) +
      `vec4 s2d_param(int slot) { return s2d_rows[s2d_first + slot]; }
vec2 s2d_pixelSize() { return s2d_texel; }
vec2 s2d_localPosition() { return s2d_local; }
` +
      shared(shader, hardware, false) +
      // The tint and the alpha of the material and the corners. The opacity of the object comes after the author.
      `vec4 s2d_colored(vec4 value) {
    float a = clamp(value.a, 0.0, 1.0);
    vec3 p = clamp(value.rgb, vec3(0.0), vec3(a));
    vec3 v = p * vertexLight.rgb + (vec3(a) - p) * vertexDark;
    float factor = vertexLight.a * materialLight.a;
    return vec4(factor * (v * materialLight.rgb + (vec3(a) - v) * materialDark.rgb), factor * a);
}
vec4 s2d_tint() {
    float a = drawOpacity * vertexLight.a * materialLight.a;
    return vec4(s2d_encode(clamp(vertexLight.rgb * materialLight.rgb, vec3(0.0), vec3(1.0))) * a, a);
}
vec4 s2d_read(vec2 uv) {
` +
      (solid
        ? '    vec4 value = vec4(1.0);\n'
        : hardware
          ? `    vec2 extent = domain.w == 1u ? vec2(pageOfRegion.yz) : vec2(logicalTrim.xy);
    vec4 value = samplerPolicy.z == 2u ? sampleCodes(uv * extent, extent) : hardwareSampled(uv, s2d_rho);
`
          : `    vec2 extent = domain.w == 1u ? vec2(pageOfRegion.yz) : vec2(logicalTrim.xy);
    vec4 value = samplerPolicy.z == 2u ? sampleCodes(uv * extent, extent) : sampled(uv);
    if (domain.x == 1u) { value = mipmapped(value, uv, s2d_rho); }
`) +
      `    return s2d_shown(${shader.appliesTint ? 'value' : 's2d_colored(value)'});
}
vec4 s2d_source(vec2 uv) {
` +
      // An axis that repeats has no edge. Past an edge, a source written for Egret 5 reads the last texels.
      (shader.appliesTint
        ? '    return s2d_read(uv);\n'
        : solid
          ? '    return uv == clamp(uv, vec2(0.0), vec2(1.0)) ? s2d_read(uv) : vec4(0.0);\n'
          : `    bvec2 beside = notEqual(uv, clamp(uv, vec2(0.0), vec2(1.0)));
    bvec2 ends = equal(samplerPolicy.xy, uvec2(0u));
    return (beside.x && ends.x) || (beside.y && ends.y) ? vec4(0.0) : s2d_read(uv);
`) +
      `}
void main() {
` +
      (solid
        ? '    s2d_rho = 1.0;\n    s2d_texel = abs(dFdx(vertexUV)) + abs(dFdy(vertexUV));\n'
        : `    vec2 extent = domain.w == 1u ? vec2(pageOfRegion.yz) : vec2(logicalTrim.xy);
    vec2 texels = vertexUV * extent;
    s2d_rho = max(length(dFdx(texels)), length(dFdy(texels)));
    s2d_texel = vec2(1.0) / extent;
`) +
      `    vec4 color = s2d_fragment(${shader.appliesTint ? 'vec4(0.0)' : 's2d_read(vertexUV)'}, vertexUV);
    fragmentColor = s2d_written(color)${shader.appliesTint ? '' : ' * drawOpacity'};
}
`,
    lines(head)
  ];
}
function filterFragment(
  shader: SharedShader2D,
  { coded, hardware }: ShaderSourceSettings,
  text: SharedShaderText2D
): [string, number] {
  const premultiplied = shader.alpha === 'premultiplied',
    head = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D S2D_picture;
${WINDOW}${names(shader)}layout(location = 0) out vec4 fragmentColor;
vec2 s2d_place;
`;
  return [
    head +
      text.text +
      '\n' +
      TRANSFER +
      (shader.textures.some(one => one.kind === 'color') ? shown('s2d_shown', true, premultiplied) : '') +
      shown('s2d_seen', !coded, premultiplied) +
      written(coded, premultiplied) +
      `vec2 s2d_by(int row, vec2 at) {
    return vec2(dot(s2d_rows[row].xyz, vec3(at, 1.0)), dot(s2d_rows[row + 1].xyz, vec3(at, 1.0)));
}
vec4 s2d_param(int slot) { return s2d_rows[${SHARED_FILTER_PARAMETERS_2D} + slot]; }
vec2 s2d_pixelSize() { return vec2(s2d_rows[1].w, s2d_rows[2].w); }
vec2 s2d_localPosition() { return s2d_by(3, s2d_place); }
vec4 s2d_tint() { return vec4(1.0); }
` +
      shared(shader, hardware, true) +
      `vec4 s2d_source(vec2 uv) {
${
  // Past the edge of the picture, a source written for Egret 5 reads its last texels.
  shader.appliesTint
    ? '    vec2 edge = min(0.5 * s2d_pixelSize(), vec2(0.5));\n    uv = clamp(uv, edge, vec2(1.0) - edge);'
    : '    if (any(notEqual(uv, clamp(uv, vec2(0.0), vec2(1.0))))) { return vec4(0.0); }'
}
    vec4 box = s2d_rows[5];
    return s2d_seen(s2d_part(S2D_picture, s2d_by(6, uv) - box.xy, box.zw));
}
void main() {
    vec4 box = s2d_rows[5];
    s2d_place = vec2(gl_FragCoord.x, box.w - gl_FragCoord.y) + box.xy;
    vec2 uv = s2d_by(1, s2d_place);
    vec4 color = s2d_fragment(s2d_seen(texelFetch(S2D_picture, ivec2(gl_FragCoord.xy), 0)), uv);
    fragmentColor = any(notEqual(uv, clamp(uv, vec2(0.0), vec2(1.0)))) ? vec4(0.0) : s2d_written(color);
}
`,
    lines(head)
  ];
}
/** The two stages of a program, or undefined for a source without a text in GLSL. */
export function customWebGL2Sources(
  shader: SharedShader2D,
  kind: ShaderDrawKind,
  settings: ShaderSourceSettings
): BuiltShaderSource | undefined {
  const text = shader.text('glsl', 'fragment'),
    corners = shader.vertex && kind !== 'filter' ? shader.text('glsl', 'vertex') : undefined;
  if (text === undefined || (shader.vertex && kind !== 'filter' && corners === undefined)) return undefined;
  const [fragment, above] =
      kind === 'filter' ? filterFragment(shader, settings, text) : drawFragment(shader, kind, settings, text),
    [vertex, over] =
      kind === 'filter' ? [sharedWebGL2ResolveVertexSource, 0] : drawVertex(shader, kind === 'solid', corners);
  return {
    vertex,
    fragment,
    place: { vertex: [over, corners?.lines.length ?? 0], fragment: [above, text.lines.length] }
  };
}
/** Copies the texel under each pixel: a part of the frame's target into the picture shaders read as the screen. */
export const SCREEN_COPY_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D S2D_picture;
layout(location = 0) out vec4 fragmentColor;
void main() { fragmentColor = texelFetch(S2D_picture, ivec2(gl_FragCoord.xy), 0); }
`;
