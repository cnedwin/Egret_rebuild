// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const uiShine = createShader2D({
  name: 'ui-shine',
  uniforms: {
    size: { type: 'vec2', value: [200, 64], min: 1, max: 1024, step: 1, label: 'Size of the control / 控件大小' },
    tone: { type: 'color', value: 0xfff6d8, label: 'Color / 颜色' },
    strength: { type: 'float', value: 0.75, min: 0, max: 1, step: 0.05, label: 'Strength / 强度' },
    width: { type: 'float', value: 18, min: 2, max: 80, step: 1, label: 'Band width / 光带宽度' },
    slant: { type: 'float', value: 0.45, min: -2, max: 2, step: 0.05, label: 'Slant / 倾斜' },
    period: { type: 'float', value: 2.6, min: 0.5, max: 10, step: 0.1, label: 'Seconds between / 间隔秒数' }
  },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  // Measured on the whole control, so the frame, the icon and the words share one band.
  float along = localPosition.x + slant * (localPosition.y - 0.5 * size.y);
  float room = 2.0 * width + abs(slant) * size.y;
  // The band crosses in the first 45 % of the period and then rests.
  float head = mix(-room, size.x + room, clamp(fract(time / period) / 0.45, 0.0, 1.0));
  float far = (along - head) / width;
  float band = exp(-far * far * 2.2);
  float thin = exp(-(far + 1.7) * (far + 1.7) * 18.0);
  float light = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  float glow = strength * (band * (0.4 + 0.6 * light) + 0.5 * thin);
  return vec4(color.rgb + (1.0 - color.rgb) * tone * clamp(glow, 0.0, 1.0), color.a);
}`
});
