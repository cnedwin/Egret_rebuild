// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const dissolve = createShader2D({
  name: 'dissolve',
  uniforms: {
    progress: { type: 'float', value: 0, min: 0, max: 1, step: 0.01, label: 'Progress / 进度' },
    edge: { type: 'float', value: 0.14, min: 0.01, max: 0.4, step: 0.01, label: 'Edge width / 边缘宽度' },
    grain: { type: 'float', value: 22, min: 4, max: 80, step: 1, label: 'Piece size / 碎块大小' },
    upward: { type: 'float', value: 0.5, min: 0, max: 1, step: 0.05, label: 'From the feet up / 自下而上' },
    tone: { type: 'color', value: 0xff6a1a, label: 'Edge color / 边缘颜色' },
    core: { type: 'color', value: 0xfff2b0, label: 'Hot color / 高温颜色' }
  },
  fragment: `
float random(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float top = mix(random(cell), random(cell + vec2(1.0, 0.0)), f.x);
  float bottom = mix(random(cell + vec2(0.0, 1.0)), random(cell + vec2(1.0, 1.0)), f.x);
  return mix(top, bottom, f.y);
}
vec4 customFragment(vec4 color, vec2 uv) {
  vec2 place = localPosition / grain;
  float n = 0.5 * noise(place) + 0.3 * noise(place * 2.1 + 9.7) + 0.2 * noise(place * 4.3 + 23.1);
  n = clamp((n - 0.2) / 0.6, 0.0, 1.0);
  float height = mix(n, 0.3 * n + 0.7 * (1.0 - uv.y), upward);
  // Below zero is gone. At progress 0 nothing glows, at 1 nothing is left.
  float left = height - mix(-edge, 1.001, progress);
  float near = 1.0 - clamp(left / edge, 0.0, 1.0);
  vec3 ember = mix(tone, core, smoothstep(0.45, 0.95, near));
  vec3 charred = color.rgb * mix(1.0, 0.25, smoothstep(0.0, 0.5, near));
  // About one pixel of the screen, as a step of the noise.
  float soft = 0.7 * length(fwidth(localPosition)) / grain + 0.0001;
  return vec4(mix(charred, ember, smoothstep(0.3, 0.6, near)), color.a * clamp(left / soft + 0.5, 0.0, 1.0));
}`
});
