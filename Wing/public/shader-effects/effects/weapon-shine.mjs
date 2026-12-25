// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const weaponShine = createShader2D({
  name: 'weapon-shine',
  uniforms: {
    tone: { type: 'color', value: 0x9fe8ff, label: 'Color / 颜色' },
    strength: { type: 'float', value: 1, min: 0, max: 2, step: 0.05, label: 'Strength / 强度' },
    angle: { type: 'float', value: -1.1, min: -3.14, max: 3.14, step: 0.01, label: 'Direction / 方向' },
    width: { type: 'float', value: 0.09, min: 0.02, max: 0.4, step: 0.01, label: 'Band width / 光带宽度' },
    period: { type: 'float', value: 1.8, min: 0.4, max: 6, step: 0.1, label: 'Seconds between / 间隔秒数' },
    energy: { type: 'float', value: 0.45, min: 0, max: 1, step: 0.05, label: 'Flowing energy / 流动能量' }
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
  vec2 size = 1.0 / pixelSize;
  vec2 way = vec2(cos(angle), sin(angle));
  vec2 place = (uv - 0.5) * size;
  // 0 at one end of the picture and 1 at the other, along the direction of the shine.
  float along = dot(place, way) / (abs(way.x) * size.x + abs(way.y) * size.y) + 0.5;
  float across = dot(place, vec2(-way.y, way.x)) / max(size.x, size.y);
  float head = mix(-3.0 * width, 1.0 + 8.0 * width, fract(time / period));
  float behind = head - along;
  float band = exp(-behind * behind / (width * width * 0.35));
  float second = exp(-(behind - 1.7 * width) * (behind - 1.7 * width) / (width * width * 0.03));
  float tail = step(0.0, behind) * exp(-behind / (3.0 * width));
  float flow = noise(vec2(along * 9.0 - time * 2.6, across * 26.0)) * noise(vec2(along * 23.0 - time * 4.1, across * 40.0));
  float light = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  // Bright metal catches the light, dark grips and outlines hardly do.
  float metal = smoothstep(0.08, 0.55, light);
  float streaks = energy * smoothstep(0.12, 0.42, flow) * (0.5 + 1.5 * tail);
  float glow = strength * (metal * (1.15 * band + 0.8 * second + 0.25 * tail) + (0.3 + 0.7 * metal) * streaks);
  vec3 shine = mix(tone, vec3(1.0), clamp(0.75 * band * metal, 0.0, 1.0));
  return vec4(color.rgb + (1.0 - color.rgb) * shine * min(glow, 1.0), color.a);
}`
});
