// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const water = createShader2D({
  name: 'water',
  uniforms: {
    deep: { type: 'color', value: 0x0b3a55, label: 'Water color / 水的颜色' },
    murk: { type: 'float', value: 0.45, min: 0, max: 1, step: 0.05, label: 'Murkiness / 浑浊程度' },
    wave: { type: 'float', value: 7, min: 0, max: 30, step: 0.5, label: 'Refraction / 折射距离' },
    grain: { type: 'float', value: 26, min: 6, max: 120, step: 1, label: 'Wave length / 波纹长度' },
    speed: { type: 'float', value: 1, min: 0, max: 3, step: 0.05, label: 'Speed / 速度' },
    mirror: { type: 'float', value: 0.6, min: 0, max: 1, step: 0.05, label: 'Reflection / 倒影' },
    glint: { type: 'color', value: 0xfff0c8, label: 'Glint color / 波光颜色' },
    drop: { type: 'vec2', value: [0.5, 0.5], min: 0, max: 1, step: 0.01, label: 'Ring place / 涟漪位置' },
    ring: { type: 'float', value: 1, min: 0, max: 1, step: 0.01, label: 'Ring progress / 涟漪进度' }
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
float swell(vec2 p) {
  float t = time * speed;
  return 0.6 * noise(p + vec2(t * 0.55, t * 0.25)) + 0.4 * noise(p * 1.9 + vec2(-t * 0.7, t * 0.5));
}
vec4 customFragment(vec4 color, vec2 uv) {
  // How uv, the object's units and the screen go together; all three are flat, so this is the same for every pixel.
  vec2 perUv = vec2(dFdx(screenUv.x) / dFdx(uv.x), dFdy(screenUv.y) / dFdy(uv.y));
  vec2 size = vec2(dFdx(localPosition.x) / dFdx(uv.x), dFdy(localPosition.y) / dFdy(uv.y));
  vec2 place = uv * size;
  // The surface lies flat: far away, at the top, waves are smaller and closer together.
  float near = mix(0.35, 1.0, uv.y);
  vec2 p = vec2((place.x - 0.5 * size.x) / (grain * near), log(near) * size.y / grain * 2.4);
  float h = swell(p);
  vec2 slope = vec2(swell(p + vec2(0.12, 0.0)) - h, swell(p + vec2(0.0, 0.12)) - h) / 0.12;
  // One ring of a drop, wider than it is high.
  vec2 away = (uv - drop) * size * vec2(1.0, 2.4);
  float gone = length(away);
  float front = ring * 0.55 * max(size.x, size.y);
  float crest = exp(-(gone - front) * (gone - front) / (grain * grain * 0.12)) * (1.0 - ring) * step(0.001, ring);
  slope += away / max(gone, 0.001) * crest * 2.2 * sin((gone - front) / grain * 9.0);
  vec2 bend = slope * wave * near / size * perUv;
  vec3 through = texture(screen, screenUv + bend).rgb;
  vec2 over = vec2(screenUv.x, screenUv.y - 2.0 * uv.y * perUv.y) + bend * vec2(1.4, 1.0);
  vec3 above = texture(screen, vec2(over.x, abs(over.y))).rgb;
  float murky = murk * mix(0.55, 1.0, uv.y);
  vec3 body = mix(through, deep, murky);
  body = mix(body, above * 0.92, mirror * mix(1.0, 0.45, uv.y) * (1.0 - 0.3 * clamp(length(slope), 0.0, 1.0)));
  // Light catches the crests: thin lines where a second, finer swell passes its middle.
  float fine = swell(p * vec2(0.9, 2.6) + 41.0 + 0.35 * slope);
  float line = 1.0 - smoothstep(0.0, 0.035, abs(fine - 0.52));
  float spark = line * smoothstep(0.46, 0.72, h) * (0.4 + 0.6 * near);
  float shore = smoothstep(3.5, 0.0, place.y + 3.0 * (h - 0.5));
  body = mix(body, glint, clamp(0.75 * spark + 0.5 * shore + 0.3 * crest, 0.0, 1.0));
  return vec4(body, color.a);
}`
});
