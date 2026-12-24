// SPDX-License-Identifier: Apache-2.0
// Original Egret 5 CustomFilter sources in the ways games write them: the default vertex shader in several spellings
// and complete GLSL ES 1.00 fragment shaders. Vectors are `{ x, y, z, w }`, as Egret 5 reads them.

const vertex = `attribute vec2 aVertexPosition;
attribute vec2 aTextureCoord;
attribute vec4 aColor;
uniform vec2 projectionVector;
varying vec2 vTextureCoord;
varying vec4 vColor;
const vec2 center = vec2(-1.0, 1.0);
void main(void) {
  gl_Position = vec4((aVertexPosition / projectionVector) + center, 0.0, 1.0);
  vTextureCoord = aTextureCoord;
  vColor = aColor;
}`;
const vertexShortColor = [
  'attribute vec2 aVertexPosition;',
  'attribute vec2 aTextureCoord;',
  'attribute vec2 aColor;',
  'uniform vec2 projectionVector;',
  'varying vec2 vTextureCoord;',
  'varying vec4 vColor;',
  'void main(void) {',
  '  gl_Position = vec4(aVertexPosition.x / projectionVector.x - 1.0, aVertexPosition.y / projectionVector.y + 1.0, 0.0, 1.0);',
  '  vTextureCoord = aTextureCoord;',
  '  vColor = vec4(aColor.x, aColor.x, aColor.x, aColor.x);',
  '}'
].join('\n');

export const shaderFilters2D = [
  {
    name: 'filter-sweep',
    vertex,
    uniforms: { sweep: 0.35 },
    fragment: `precision lowp float;
varying vec2 vTextureCoord;
varying vec4 vColor;
uniform sampler2D uSampler;
uniform float sweep;
void main() {
  vec4 fg = texture2D(uSampler, vTextureCoord);
  float near = 1.0 - smoothstep(0.0, 0.2, abs(vTextureCoord.x + vTextureCoord.y * 0.4 - fract(sweep) * 1.4));
  fg.rgb += near * 0.5 * fg.a;
  gl_FragColor = fg * vColor;
}`
  },
  {
    name: 'filter-shock',
    vertex: vertexShortColor,
    uniforms: { middle: { x: 0.5, y: 0.4 }, shape: { x: 10, y: 0.8, z: 0.12 }, time: 0.3 },
    fragment: `#ifdef GL_ES
precision mediump float;
#endif
varying vec2 vTextureCoord;
varying vec4 vColor;
uniform sampler2D uSampler;
uniform vec2 middle;
uniform vec3 shape;
uniform float time;
void main() {
  vec2 uv = vTextureCoord;
  float far = distance(uv, middle);
  if (far <= time + shape.z && far >= time - shape.z) {
    float diff = far - time;
    float power = 1.0 - pow(abs(diff * shape.x), shape.y);
    uv += normalize(uv - middle) * diff * power;
  }
  gl_FragColor = texture2D(uSampler, uv) * vColor;
}`
  },
  {
    name: 'filter-blinds',
    vertex: vertex.replace('vTextureCoord = aTextureCoord;', 'vTextureCoord = aTextureCoord * 0.5 + vec2(0.25, 0.1);'),
    uniforms: { slats: 7, open: 0.6 },
    fragment: `precision highp float;
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform vec2 uTextureSize;
uniform float slats;
uniform float open;
float sample(vec2 at) { return texture2D(uSampler, at).a; }
void main() {
  vec2 texel = 1.0 / uTextureSize;
  if (fract(vTextureCoord.y * slats) > open) discard;
  float edge = sample(vTextureCoord + vec2(texel.x, 0.0)) - sample(vTextureCoord - vec2(texel.x, 0.0));
  gl_FragColor = texture2D(uSampler, vTextureCoord) + vec4(abs(edge)) * vec4(1.0, 0.5, 0.0, 1.0);
}`
  },
  {
    name: 'filter-swirl',
    vertex,
    uniforms: { spin: 2.5 },
    fragment: `precision mediump float;
varying vec2 vTextureCoord;
varying vec4 vColor;
uniform float spin;
vec4 color;
float smooth(float x) { return x * x * (3.0 - 2.0 * x); }
void main() {
  vec2 p = vTextureCoord * 2.0 - 1.0;
  float r = length(p), a = atan(p.y, p.x) + spin * r;
  for (int i = 0; i < 3; i++) {
    float t = 0.5 + 0.5 * sin(a * 3.0 + float(i) * 2.1);
    color[0] += smooth(t) * 0.4;
    color.gb += vec2(t * 0.2, 0.3 - t * 0.1);
  }
  gl_FragColor = vec4(color.rgb * (1.0 - r * 0.5), 1.0) * vColor.a;
}`
  }
];
