import { createShader2D } from '@egret/engine/shader2d';

/**
 * A rim of lamplight around a whole figure. As a filter it sees the finished figure, so the parts of the keeper do not each
 * get a line of their own.
 */
export const lampRim = createShader2D({
  name: 'lamp-rim',
  uniforms: {
    strength: { type: 'float', value: 1, min: 0, max: 1, step: 0.05, label: 'Strength / 强度' },
    width: { type: 'float', value: 1.6, min: 0.5, max: 6, step: 0.1, label: 'Line width / 线宽' },
    glow: { type: 'float', value: 6, min: 1, max: 16, step: 0.5, label: 'Glow width / 外发光宽度' },
    tone: { type: 'color', value: 0xffe0a0, label: 'Color / 颜色' }
  },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  vec2 unit = pixelSize / max(length(dFdx(localPosition)), 0.0001);
  float line = 0.0;
  float halo = 0.0;
  for (int i = 0; i < 6; i++) {
    float turn = float(i) * 1.0471976;
    vec2 way = vec2(cos(turn), sin(turn)) * unit;
    line = max(line, texture(source, uv + way * width).a);
    halo += texture(source, uv + way * glow).a;
  }
  float ring = clamp(0.92 * line + 0.073 * halo, 0.0, 1.0) * strength;
  // The light also falls a little on the edge of the figure itself.
  float inside = strength * 0.4 * (1.0 - halo / 6.0) * color.a;
  vec3 lit = mix(color.rgb, tone, clamp(inside, 0.0, 1.0));
  float under = ring * (1.0 - color.a);
  float alpha = color.a + under;
  return vec4((lit * color.a + tone * under) / max(alpha, 0.0001), alpha);
}`
});
