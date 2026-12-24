import { createShader2D } from '@egret/engine/shader2d';

/**
 * A beaten enemy comes apart into sea mist from its top to its feet. Every fallen body has its own `progress` and `seed`;
 * all of one kind are still one drawing.
 */
export const mistFade = createShader2D({
  name: 'mist-fade',
  uniforms: {
    progress: { type: 'float', value: 0, min: 0, max: 1, step: 0.01, label: 'Progress / 进度' },
    seed: { type: 'float', value: 0, min: 0, max: 64, step: 1, label: 'Pattern / 花纹' },
    grain: { type: 'float', value: 9, min: 3, max: 60, step: 1, label: 'Wisp size / 雾缕大小' },
    tone: { type: 'color', value: 0xaff8e7, label: 'Mist color / 雾的颜色' }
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
  // Wisps are wider than they are high, as fog over water.
  float n = noise(localPosition / vec2(grain * 1.7, grain) + seed);
  float stays = 0.62 * n + 0.38 * uv.y;
  float left = stays - mix(-0.22, 1.0, progress);
  float near = 1.0 - clamp(left / 0.22, 0.0, 1.0);
  // The body is pale from the start: nobody takes it for an enemy that still stands. What is about to go is mist already.
  vec3 body = mix(color.rgb, tone, clamp(0.42 + 0.3 * progress + near * 0.6, 0.0, 1.0));
  return vec4(body, color.a * smoothstep(0.0, 0.16, left) * (0.86 - 0.36 * near));
}`
});
