// SPDX-License-Identifier: Apache-2.0
// The smallest renderer templates around printed 2D shader functions: each defines the bridge that
// packages/engine/rendering/shader2d/shaderPrinter2D.ts describes and calls the entry function once for a pixel. They
// serve the checks that need a real compiler; the engine's own templates belong to its Hosts.
//
// Every template reads the same block of vec4: 16 parameter slots, then time, 0, pixelSize, then width, height, 0, 0
// and the tint. Pictures are bound in the order source, texture0 to texture3.

const bodies = {
  glsl: {
    s2d_param: 'vec4 s2d_param(int slot) { return S2D.row[slot]; }',
    s2d_time: 'float s2d_time() { return S2D.frame.x; }',
    s2d_pixelSize: 'vec2 s2d_pixelSize() { return S2D.frame.zw; }',
    s2d_localPosition: 'vec2 s2d_localPosition() { return s2d_uv() * S2D.size.xy; }',
    s2d_screenUv: 'vec2 s2d_screenUv() { return s2d_uv(); }',
    s2d_tint: 'vec4 s2d_tint() { return S2D.tint; }',
    s2d_source:
      'vec4 s2d_source(vec2 uv) { return any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))) ? vec4(0.0) : textureLod(S2D_0, uv, 0.0); }',
    s2d_screen: 'vec4 s2d_screen(vec2 uv) { return textureLod(S2D_0, uv, 0.0); }'
  },
  wgsl: {
    s2d_param: 'fn s2d_param(slot: i32) -> vec4f { return S2D.row[slot]; }',
    s2d_time: 'fn s2d_time() -> f32 { return S2D.frame.x; }',
    s2d_pixelSize: 'fn s2d_pixelSize() -> vec2f { return S2D.frame.zw; }',
    s2d_localPosition: 'fn s2d_localPosition() -> vec2f { return s2d_place; }',
    s2d_screenUv: 'fn s2d_screenUv() -> vec2f { return s2d_place / S2D.size.xy; }',
    s2d_tint: 'fn s2d_tint() -> vec4f { return S2D.tint; }',
    s2d_source:
      'fn s2d_source(uv: vec2f) -> vec4f { let c = textureSampleLevel(S2D_0, S2D_S0, uv, 0.0); return select(c, vec4f(), any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))); }',
    s2d_screen: 'fn s2d_screen(uv: vec2f) -> vec4f { return textureSampleLevel(S2D_0, S2D_S0, uv, 0.0); }'
  },
  msl: {
    s2d_param: 'float4 s2d_param(int slot) { return S2D.row[slot]; }',
    s2d_time: 'float s2d_time() { return S2D.frame.x; }',
    s2d_pixelSize: 'float2 s2d_pixelSize() { return S2D.frame.zw; }',
    s2d_localPosition: 'float2 s2d_localPosition() { return place; }',
    s2d_screenUv: 'float2 s2d_screenUv() { return place / S2D.size.xy; }',
    s2d_tint: 'float4 s2d_tint() { return S2D.tint; }',
    s2d_source:
      'float4 s2d_source(float2 uv) { return any(uv < 0.0f) || any(uv > 1.0f) ? float4(0.0f) : pictures.t0.sample(pictures.s0, uv, level(0)); }',
    s2d_screen: 'float4 s2d_screen(float2 uv) { return pictures.t0.sample(pictures.s0, uv, level(0)); }'
  }
};
function bridge(language, names) {
  return names
    .map(name => {
      const picture = /^s2d_texture(\d)$/.exec(name);
      if (!picture) return bodies[language][name];
      const slot = Number(picture[1]) + 1;
      if (language === 'glsl') return `vec4 ${name}(vec2 uv) { return textureLod(S2D_${slot}, uv, 0.0); }`;
      if (language === 'wgsl')
        return `fn ${name}(uv: vec2f) -> vec4f { return textureSampleLevel(S2D_${slot}, S2D_S${slot}, uv, 0.0); }`;
      return `float4 ${name}(float2 uv) { return pictures.t${slot}.sample(pictures.s${slot}, uv, level(0)); }`;
    })
    .join('\n');
}
const pictures = [0, 1, 2, 3, 4];

/** What the last step of a pixel does: the entry of the stage, called with the pixel's coordinates. */
const calls = {
  fragment: { glsl: 's2d_fragment(s2d_color, uv)', wgsl: 's2d_fragment(s2d_color, uv)', msl: 'shader.s2d_fragment(color, in.uv)' },
  // A vertex function is drawn as a picture of its result, so the same comparison serves it.
  vertex: {
    glsl: 'vec4(s2d_vertex(uv * S2D.size.xy, uv) / S2D.size.xy * 0.5 + 0.25, 0.0, 1.0)',
    wgsl: 'vec4f(s2d_vertex(uv * S2D.size.xy, uv) / S2D.size.xy * 0.5 + 0.25, 0.0, 1.0)',
    msl: 'float4(shader.s2d_vertex(in.uv * S2D.size.xy, in.uv) / S2D.size.xy * 0.5f + 0.25f, 0.0f, 1.0f)'
  }
};

export const glslVertexTemplate = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;
export function glslTemplate(printed, stage = 'fragment') {
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(std140) uniform S2DBlock { vec4 row[16]; vec4 frame; vec4 size; vec4 tint; } S2D;
${pictures.map(i => `uniform sampler2D S2D_${i};`).join('\n')}
out vec4 s2d_out;
vec2 s2d_uv() { return vec2(gl_FragCoord.x, S2D.size.y - gl_FragCoord.y) / S2D.size.xy; }
${printed.text}${bridge('glsl', printed.bridge)}
void main() {
  vec2 uv = s2d_uv();
  vec4 s2d_color = textureLod(S2D_0, uv, 0.0);
  s2d_out = ${calls[stage].glsl};
}`;
}
export function wgslTemplate(printed, stage = 'fragment') {
  return `struct S2DBlock { row: array<vec4f, 16>, frame: vec4f, size: vec4f, tint: vec4f }
@group(0) @binding(0) var<uniform> S2D: S2DBlock;
${pictures.map(i => `@group(0) @binding(${1 + i * 2}) var S2D_${i}: texture_2d<f32>;\n@group(0) @binding(${2 + i * 2}) var S2D_S${i}: sampler;`).join('\n')}
var<private> s2d_place: vec2f;
${printed.text}${bridge('wgsl', printed.bridge)}
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32(i & 1u), f32(i >> 1u)) * 4.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let uv = at.xy / S2D.size.xy;
  s2d_place = at.xy;
  let s2d_color = textureSampleLevel(S2D_0, S2D_S0, uv, 0.0);
  return ${calls[stage].wgsl};
}`;
}
export function mslTemplate(printed, stage = 'fragment') {
  return `#include <metal_stdlib>
using namespace metal;
struct S2DBlock { float4 row[16]; float4 frame; float4 size; float4 tint; };
struct Pictures { ${pictures.map(i => `texture2d<float> t${i} [[texture(${i})]]; sampler s${i} [[sampler(${i})]];`).join(' ')} };
struct Author {
  constant S2DBlock& S2D;
  thread Pictures& pictures;
  float2 place;
${bridge('msl', printed.bridge)}
${printed.text}};
struct Varying { float4 position [[position]]; float2 uv; };
fragment float4 author_fragment(Varying in [[stage_in]], constant S2DBlock& S2D [[buffer(0)]], Pictures pictures) {
  Author shader{S2D, pictures, in.uv * S2D.size.xy};
  float4 color = pictures.t0.sample(pictures.s0, in.uv, level(0));
  return ${calls[stage].msl};
}
`;
}

/** The author's own text compiled by the browser as it stands, with the names of the language as plain GLSL. */
export function nativeTemplate(shader) {
  const names = Object.keys(shader.textures ?? {});
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(std140) uniform S2DBlock { vec4 row[16]; vec4 frame; vec4 size; vec4 tint; } S2D;
${pictures.map(i => `uniform sampler2D S2D_${i};`).join('\n')}
${Object.entries(shader.uniforms ?? {})
  .map(([name, { type }]) => `uniform ${type === 'color' ? 'vec3' : type} ${name};`)
  .join('\n')}
out vec4 s2d_out;
vec4 s2d_read(int i, vec2 uv) {
  if (i == 0) return any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))) ? vec4(0.0) : textureLod(S2D_0, uv, 0.0);
  return i == 1 ? textureLod(S2D_1, uv, 0.0) : i == 2 ? textureLod(S2D_2, uv, 0.0) : textureLod(S2D_3, uv, 0.0);
}
#define texture(picture, uv) s2d_read(picture, uv)
#define sampler2D int
#define source 0
${names.map((name, i) => `#define ${name} ${i + 1}`).join('\n')}
#define time S2D.frame.x
#define pixelSize S2D.frame.zw
#define screenUv (vec2(gl_FragCoord.x, S2D.size.y - gl_FragCoord.y) / S2D.size.xy)
#define localPosition vec2(gl_FragCoord.x, S2D.size.y - gl_FragCoord.y)
#define dFdy(x) (-dFdy(x))
${shader.fragment ?? shader.vertex}
void main() {
  vec2 s2d_uv = screenUv;
  s2d_out = ${
    shader.fragment
      ? 'customFragment(textureLod(S2D_0, s2d_uv, 0.0), s2d_uv)'
      : 'vec4(customVertex(s2d_uv * S2D.size.xy, s2d_uv) / S2D.size.xy * 0.5 + 0.25, 0.0, 1.0)'
  };
}`;
}
