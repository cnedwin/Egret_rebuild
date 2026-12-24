// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const wind = createShader2D({
  name: 'wind',
  reach: 48,
  grid: [3, 8],
  uniforms: {
    strength: { type: 'float', value: 18, min: 0, max: 32, step: 0.5, label: 'Sway / 摆动幅度' },
    speed: { type: 'float', value: 1, min: 0, max: 4, step: 0.05, label: 'Speed / 速度' },
    gust: { type: 'float', value: 0.6, min: 0, max: 1, step: 0.05, label: 'Gusts / 阵风' },
    stiff: { type: 'float', value: 1.8, min: 0.5, max: 4, step: 0.1, label: 'Stiffness of the foot / 根部硬度' },
    phase: { type: 'float', value: 0, min: 0, max: 6.28, step: 0.01, label: 'Moment of its own / 各自的时刻' }
  },
  vertex: `
vec2 customVertex(vec2 position, vec2 uv) {
  // The foot at the bottom of the picture stays, the top moves most.
  float free = pow(max(1.0 - uv.y, 0.0), stiff);
  float t = time * speed;
  float blow = 0.5 + 0.5 * sin(t * 0.7 - phase * 0.4) * sin(t * 0.31 + 1.7);
  float sway = 0.35 + gust * blow + 0.45 * sin(t * 2.1 + phase) + 0.2 * sin(t * 4.7 + phase * 1.7 - uv.y * 2.5);
  float aside = strength * sway * free;
  // A stem that leans is also a little lower, so it does not grow longer.
  float height = 1.0 / max(pixelSize.y, 0.0001);
  return position + vec2(aside, 0.6 * aside * aside / max(height * 0.5, 1.0));
}`
});
