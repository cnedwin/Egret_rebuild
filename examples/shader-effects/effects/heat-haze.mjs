// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const heatHaze = createShader2D({
  name: 'heat-haze',
  uniforms: {
    strength: { type: 'float', value: 5, min: 0, max: 24, step: 0.5, label: 'Distance / 扭曲距离' },
    grain: { type: 'float', value: 20, min: 4, max: 80, step: 1, label: 'Ripple size / 波纹大小' },
    speed: { type: 'float', value: 1, min: 0, max: 4, step: 0.05, label: 'Speed / 速度' },
    fade: { type: 'float', value: 0.3, min: 0.02, max: 0.5, step: 0.01, label: 'Soft border / 边缘淡出' },
    tone: { type: 'color', value: 0xffb070, label: 'Warm color / 暖色' },
    warmth: { type: 'float', value: 0.12, min: 0, max: 0.6, step: 0.01, label: 'Warmth / 暖色程度' }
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
  vec2 place = localPosition / grain * vec2(1.0, 0.55);
  float t = time * speed;
  vec2 push = vec2(
    noise(place + vec2(0.0, t * 2.3)) + 0.5 * noise(place * 2.3 + vec2(7.0, t * 4.1)),
    noise(place + vec2(31.0, t * 2.0)) + 0.5 * noise(place * 2.3 + vec2(53.0, t * 3.7))
  ) - 0.75;
  // Nothing moves at the border, so the object leaves no visible edge.
  vec2 border = smoothstep(vec2(0.0), vec2(fade), uv) * smoothstep(vec2(0.0), vec2(fade), 1.0 - uv);
  float inside = border.x * border.y * color.a;
  vec2 unit = vec2(length(vec2(dFdx(screenUv.x), dFdy(screenUv.x))), length(vec2(dFdx(screenUv.y), dFdy(screenUv.y))));
  unit /= max(length(dFdx(localPosition)), 0.0001);
  vec3 seen = texture(screen, screenUv + push * strength * 2.0 * inside * unit).rgb;
  return vec4(mix(seen, seen + (1.0 - seen) * tone, warmth * inside), color.a);
}`
});
