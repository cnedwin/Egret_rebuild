// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const hitFlash = createShader2D({
  name: 'hit-flash',
  uniforms: {
    amount: { type: 'float', value: 0, min: 0, max: 1, step: 0.01, label: 'Amount / 强度' },
    tone: { type: 'color', value: 0xffffff, label: 'Color / 颜色' },
    lines: { type: 'float', value: 0.35, min: 0, max: 1, step: 0.01, label: 'Keep dark lines / 保留暗部线条' }
  },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  // The drawn lines stay a little darker, so a flashing figure is still a figure and not a white hole.
  float light = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  float cover = mix(1.0, smoothstep(0.02, 0.4, light), lines);
  return vec4(mix(color.rgb, tone, clamp(amount, 0.0, 1.0) * cover), color.a);
}`
});
