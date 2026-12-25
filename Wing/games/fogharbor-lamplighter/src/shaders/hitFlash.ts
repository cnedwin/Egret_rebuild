import { createShader2D } from '@egret/engine/shader2d';

/** A struck enemy lights up in the salt light of the tide. Its engraved lines stay, so it is still the same creature. */
export const hitFlash = createShader2D({
  name: 'hit-flash',
  uniforms: {
    amount: { type: 'float', value: 1, min: 0, max: 1, step: 0.01, label: 'Strength / 强度' },
    tone: { type: 'color', value: 0xfff6d6, label: 'Color / 颜色' },
    lines: { type: 'float', value: 0.5, min: 0, max: 1, step: 0.01, label: 'Keep dark lines / 保留暗部线条' }
  },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  float light = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  float cover = mix(1.0, smoothstep(0.02, 0.36, light), lines);
  return vec4(mix(color.rgb, tone, clamp(amount, 0.0, 1.0) * cover), color.a);
}`
});
