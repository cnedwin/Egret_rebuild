// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const freeze = createShader2D({
  name: 'freeze',
  uniforms: {
    amount: { type: 'float', value: 1, min: 0, max: 1, step: 0.01, label: 'Amount / 冰冻进度' },
    grain: { type: 'float', value: 26, min: 6, max: 80, step: 1, label: 'Crystal size / 冰晶大小' },
    shadow: { type: 'color', value: 0x1c5fa8, label: 'Dark ice / 暗部冰色' },
    light: { type: 'color', value: 0xd8f6ff, label: 'Light ice / 亮部冰色' },
    shine: { type: 'float', value: 0.7, min: 0, max: 1, step: 0.05, label: 'Shine / 冰面反光' },
    rim: { type: 'float', value: 3, min: 0, max: 10, step: 0.5, label: 'Frosted edge / 边缘结霜' }
  },
  fragment: `
vec2 random(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
vec4 customFragment(vec4 color, vec2 uv) {
  vec2 place = localPosition / grain;
  vec2 cell = floor(place);
  vec2 inside = fract(place);
  float first = 8.0;
  float second = 8.0;
  vec2 nearest = vec2(0.0);
  vec2 toward = vec2(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 step2 = vec2(float(x), float(y));
      vec2 dots = random(cell + step2);
      vec2 to = step2 + dots - inside;
      float far = dot(to, to);
      if (far < first) {
        second = first;
        first = far;
        nearest = dots;
        toward = to;
      } else if (far < second) {
        second = far;
      }
    }
  }
  float crack = 1.0 - smoothstep(0.01, 0.1, sqrt(second) - sqrt(first));
  // Ice climbs from the feet, crystal by crystal.
  float front = amount * 1.5 - ((1.0 - uv.y) + 0.3 * nearest.x + 0.12 * sqrt(first));
  float cover = smoothstep(0.0, 0.06, front);
  float growing = cover * (1.0 - smoothstep(0.06, 0.2, front)) * step(amount, 0.999);
  float tone = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  vec3 ice = mix(shadow * 0.55, light, smoothstep(0.0, 0.85, pow(tone, 0.8) * 0.95 + 0.42 * (nearest.y - 0.5)));
  // Every crystal is a facet, lit on the side that faces up and left of its middle.
  ice *= 0.72 + 0.5 * smoothstep(-0.6, 0.6, dot(toward, vec2(0.5, 0.8)) + 1.2 * (nearest.x - 0.5));
  ice = mix(ice, color.rgb, 0.12);
  // A slow gleam that every crystal throws back at its own moment.
  float gleam = smoothstep(0.78, 1.0, sin(dot(place, vec2(0.45, 0.35)) + 6.28 * nearest.x - time * 1.4));
  vec2 way = pixelSize * rim;
  float edge = min(
    min(texture(source, uv + vec2(way.x, 0.0)).a, texture(source, uv - vec2(way.x, 0.0)).a),
    min(texture(source, uv + vec2(0.0, way.y)).a, texture(source, uv - vec2(0.0, way.y)).a)
  );
  float frost = clamp(0.7 * crack + shine * 0.45 * gleam + 0.75 * (1.0 - edge) + 0.8 * growing, 0.0, 1.0);
  ice = mix(ice, vec3(0.94, 0.99, 1.0), frost);
  return vec4(mix(color.rgb, ice, cover), color.a);
}`
});
