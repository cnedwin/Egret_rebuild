// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const portal = createShader2D({
  name: 'portal',
  uniforms: {
    open: { type: 'float', value: 1, min: 0, max: 1, step: 0.01, label: 'Opening / 张开程度' },
    tone: { type: 'color', value: 0x7a4dff, label: 'Ring color / 光环颜色' },
    core: { type: 'color', value: 0x9ff4ff, label: 'Hot color / 高亮颜色' },
    swirl: { type: 'float', value: 2.2, min: 0, max: 8, step: 0.1, label: 'Swirl / 旋转扭曲' },
    speed: { type: 'float', value: 1, min: -3, max: 3, step: 0.05, label: 'Speed / 速度' },
    rough: { type: 'float', value: 0.11, min: 0, max: 0.3, step: 0.01, label: 'Rough edge / 边缘起伏' }
  },
  textures: { beyond: { wrap: 'clamp' } },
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
vec2 turned(vec2 p, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}
vec4 customFragment(vec4 color, vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  float r = length(p);
  // Turning the plane, more towards the middle, needs no angle and so has no seam.
  vec2 q = turned(p, swirl * (1.2 - r) + time * speed * 0.9);
  float n = 0.6 * noise(q * 3.4 + 11.0) + 0.4 * noise(q * 8.0 - time * 0.4 + 40.0);
  float size = 0.72 * open;
  float away = r - size - (n - 0.5) * 2.0 * rough * open;
  float inside = 1.0 - smoothstep(-0.03, 0.0, away);
  float deep = clamp(-away / max(size, 0.001), 0.0, 1.0);
  // What lies beyond turns near the ring and stands still in the middle.
  vec2 look = turned(p, (1.0 - smoothstep(0.0, 0.55, deep)) * (0.9 * swirl * 0.4) * (0.6 + 0.4 * sin(time * speed)));
  vec3 there = texture(beyond, clamp(0.5 + look * 0.5 / 0.78, 0.0, 1.0)).rgb;
  float shade = smoothstep(0.0, 0.3, deep);
  there = mix(tone * 0.35, there, shade);
  float ring = exp(-pow(abs(away) * 15.0, 1.3));
  float arms = exp(-max(away, 0.0) * 7.0) * smoothstep(0.42, 0.8, n) * step(0.0, away);
  float light = clamp(ring * (0.7 + 0.8 * n) + 0.85 * arms, 0.0, 1.0) * smoothstep(0.0, 0.08, open);
  light *= 1.0 - smoothstep(0.86, 1.0, r);
  vec3 fire = mix(tone, core, smoothstep(0.35, 0.95, light));
  float alpha = inside + light * (1.0 - inside);
  vec3 mixed = mix(there, fire, light) * inside + fire * light * (1.0 - inside);
  return vec4(mixed / max(alpha, 0.0001), alpha * color.a);
}`
});
