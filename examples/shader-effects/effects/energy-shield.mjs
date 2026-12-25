// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const energyShield = createShader2D({
  name: 'energy-shield',
  uniforms: {
    tone: { type: 'color', value: 0x35c8ff, label: 'Color / 颜色' },
    strength: { type: 'float', value: 1, min: 0, max: 2, step: 0.05, label: 'Strength / 强度' },
    cells: { type: 'float', value: 7, min: 2, max: 20, step: 0.5, label: 'Cells across / 格子数量' },
    rim: { type: 'float', value: 4.5, min: 1, max: 8, step: 0.1, label: 'Rim sharpness / 边缘锐度' },
    hit: { type: 'vec2', value: [0.2, 0.4], min: 0, max: 1, step: 0.01, label: 'Hit place / 受击位置' },
    impact: { type: 'float', value: 1, min: 0, max: 1, step: 0.01, label: 'Hit progress / 受击进度' }
  },
  fragment: `
// Distance to the border of a honeycomb cell in x, a number of the cell in y.
vec2 honeycomb(vec2 p) {
  vec2 pitch = vec2(1.0, 1.7320508);
  vec2 a = mod(p, pitch) - pitch * 0.5;
  vec2 b = mod(p - pitch * 0.5, pitch) - pitch * 0.5;
  vec2 local = dot(a, a) < dot(b, b) ? a : b;
  vec2 cell = p - local;
  vec2 side = abs(local);
  float border = 0.5 - max(side.x, dot(side, vec2(0.5, 0.8660254)));
  return vec2(border, fract(sin(dot(cell, vec2(1.27, 3.11))) * 4.37));
}
vec4 customFragment(vec4 color, vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  float r = length(p);
  float soft = 2.0 * length(fwidth(uv)) + 0.0001;
  float inside = clamp((1.0 - r) / soft, 0.0, 1.0);
  // The honeycomb lies on a ball: cells shrink towards the rim.
  vec2 ball = p * (1.0 + 0.55 * r * r) * cells * 0.5;
  vec2 hex = honeycomb(ball + vec2(0.0, time * 0.12));
  float lines = 1.0 - smoothstep(0.02, 0.1, hex.x);
  float rise = pow(r, rim);
  float sweep = smoothstep(0.75, 1.0, sin(p.y * 3.2 + p.x * 1.1 - time * 2.1));
  float blink = 0.5 + 0.5 * sin(time * 2.3 + hex.y * 6.28);
  float far = length(p - (hit * 2.0 - 1.0));
  float wave = exp(-pow(abs(far - impact * 1.9) * 4.5, 2.0)) * (1.0 - impact) * step(0.001, impact);
  float spot = exp(-far * far * 14.0) * pow(1.0 - impact, 3.0) * step(0.001, impact);
  float light = 0.95 * rise + lines * (0.13 + 0.42 * sweep + 0.35 * rise + 1.5 * wave) + 0.07 * blink * blink * r;
  light += 0.4 * wave + 1.2 * spot + 0.5 * exp(-13.0 * length((p - vec2(-0.45, -0.58)) * vec2(1.0, 1.7)));
  light *= strength;
  vec3 paint = mix(tone, vec3(1.0), clamp(light * 0.75 - 0.28, 0.0, 0.9));
  return vec4(paint, clamp(light, 0.0, 1.0) * inside * color.a);
}`
});
