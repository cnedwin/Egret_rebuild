import { createShader2D } from '@egret/engine/shader2d';

/**
 * Lantern light runs over lacquer, brass and glazed food now and then. Buttons and dishes share this one shader: each has
 * its own `area`, strength and moment.
 */
export const lanternShine = createShader2D({
  name: 'lantern-shine',
  uniforms: {
    area: { type: 'vec4', value: [-100, -30, 200, 60], min: -1000, max: 1000, step: 1, label: 'Left, top, width, height / 左、上、宽、高' },
    tone: { type: 'color', value: 0xfff3cf, label: 'Color / 颜色' },
    strength: { type: 'float', value: 0.55, min: 0, max: 1, step: 0.05, label: 'Strength / 强度' },
    width: { type: 'float', value: 15, min: 2, max: 80, step: 1, label: 'Band width / 光带宽度' },
    period: { type: 'float', value: 3.4, min: 0.5, max: 12, step: 0.1, label: 'Seconds between / 间隔秒数' },
    delay: { type: 'float', value: 0, min: 0, max: 12, step: 0.1, label: 'Delay / 错开秒数' }
  },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  float along = localPosition.x - area.x + 0.42 * (localPosition.y - area.y - 0.5 * area.w);
  float room = 2.0 * width + 0.42 * area.w;
  // The band crosses in the first third of the period and then rests.
  float run = clamp(fract((time + delay) / period) * 3.0, 0.0, 1.0);
  float head = mix(-room, area.z + room, run * run * (3.0 - 2.0 * run));
  float far = (along - head) / width;
  float light = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  float glow = strength * exp(-far * far * 2.2) * (0.3 + 0.7 * light);
  return vec4(mix(color.rgb, tone, clamp(glow, 0.0, 1.0)), color.a);
}`
});
