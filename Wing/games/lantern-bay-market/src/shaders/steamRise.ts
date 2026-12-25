import { createShader2D } from '@egret/engine/shader2d';

/** A dish that has just been made comes out of its steam. Each dish has its own `progress`; at 1 it is the plain picture. */
export const steamRise = createShader2D({
  name: 'steam-rise',
  uniforms: {
    progress: { type: 'float', value: 1, min: 0, max: 1, step: 0.01, label: 'Progress / 进度' },
    seed: { type: 'float', value: 0, min: 0, max: 64, step: 1, label: 'Pattern / 花纹' },
    grain: { type: 'float', value: 13, min: 3, max: 60, step: 1, label: 'Cloud size / 蒸汽大小' },
    tone: { type: 'color', value: 0xfff6e2, label: 'Steam color / 蒸汽颜色' }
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
  float n = noise(localPosition / grain + vec2(seed, 2.6 * progress));
  // The steam clears from the foot of the dish upwards and is thickest in the first moment.
  float clears = progress * 1.7 - 0.7 * (1.0 - uv.y);
  float veil = clamp(smoothstep(0.0, 0.7, 0.35 + 0.65 * n - clears), 0.0, 1.0);
  return vec4(mix(color.rgb, tone, 0.92 * veil), color.a * (1.0 - 0.45 * veil * veil));
}`
});
