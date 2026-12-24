// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const outline = createShader2D({
  name: 'outline',
  uniforms: {
    width: { type: 'float', value: 3, min: 0.5, max: 12, step: 0.5, label: 'Line width / 线宽' },
    glow: { type: 'float', value: 9, min: 0, max: 24, step: 0.5, label: 'Glow width / 外发光宽度' },
    tone: { type: 'color', value: 0xffd84a, label: 'First color / 颜色一' },
    second: { type: 'color', value: 0xff4a7a, label: 'Second color / 颜色二' },
    speed: { type: 'float', value: 1, min: 0, max: 4, step: 0.05, label: 'Speed / 流动速度' },
    strength: { type: 'float', value: 1, min: 0, max: 1, step: 0.05, label: 'Strength / 强度' }
  },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  // One of the object's own units, as a step in uv.
  vec2 unit = pixelSize / max(length(dFdx(localPosition)), 0.0001);
  float line = 0.0;
  float halo = 0.0;
  for (int i = 0; i < 12; i++) {
    float turn = float(i) * 0.5235988;
    vec2 way = vec2(cos(turn), sin(turn)) * unit;
    line = max(line, texture(source, uv + way * width).a);
    halo += texture(source, uv + way * (width + 0.4 * glow)).a + 0.6 * texture(source, uv + way * (width + glow)).a;
  }
  halo = halo / 19.2;
  float wave = 0.5 + 0.5 * sin(dot(localPosition, vec2(0.045, 0.06)) - time * speed * 5.0);
  vec3 paint = mix(tone, second, smoothstep(0.15, 0.85, wave));
  paint = mix(paint, vec3(1.0), 0.55 * smoothstep(0.92, 1.0, wave));
  float ring = clamp(line + halo * 1.2 * (0.75 + 0.25 * wave), 0.0, 1.0) * strength;
  float alpha = color.a + ring * (1.0 - color.a);
  return vec4((color.rgb * color.a + paint * ring * (1.0 - color.a)) / max(alpha, 0.0001), alpha);
}`
});
