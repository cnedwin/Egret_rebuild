import { createShader2D } from '@egret/engine/shader2d';

/**
 * The water of a painted bay moves; the sky, the hills and the houses above `shore` stay as they were painted. It reads the
 * picture once, as without a shader.
 */
export const bayRipple = createShader2D({
  name: 'bay-ripple',
  uniforms: {
    shore: { type: 'float', value: 0.5, min: 0, max: 1, step: 0.01, label: 'Where the water begins / 水面起点' },
    sway: { type: 'float', value: 1.4, min: 0, max: 8, step: 0.1, label: 'Sway / 摆动距离' },
    wave: { type: 'float', value: 15, min: 3, max: 80, step: 1, label: 'Wave length / 波纹长度' },
    shimmer: { type: 'float', value: 0.25, min: 0, max: 1, step: 0.05, label: 'Light on the water / 波光强弱' },
    pace: { type: 'float', value: 1, min: 0, max: 3, step: 0.05, label: 'Speed / 速度' }
  },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  float water = smoothstep(shore, shore + 0.05, uv.y) * smoothstep(1.0, 0.985, uv.y);
  float side = smoothstep(0.0, 0.015, min(uv.x, 1.0 - uv.x));
  float t = time * pace;
  vec2 p = localPosition / wave;
  float slow = sin(p.x * 0.31 + p.y * 0.17 + t * 0.4);
  // Far away, at the shore, the waves are closer together and lower.
  float depth = mix(0.45, 1.0, clamp((uv.y - shore) / max(1.0 - shore, 0.01), 0.0, 1.0));
  float roll = sin(p.y * 6.2832 / depth + t * 1.7 + 1.6 * slow);
  vec2 unit = vec2(dFdx(uv.x) / dFdx(localPosition.x), dFdy(uv.y) / dFdy(localPosition.y));
  vec2 move = vec2(roll, 0.3 * sin(p.x * 1.7 - t * 1.1)) * sway * depth * water * side;
  vec4 bay = texture(source, uv + move * unit);
  // Lamps and the moon break on the crests: what is bright flickers, what is dark stays quiet.
  float light = smoothstep(0.25, 0.8, max(bay.r, max(bay.g, bay.b)));
  float patch = 0.5 + 0.5 * sin(p.x * 1.3 - t * 0.5 + 1.9 * sin(p.y * 0.9 + t * 0.23));
  bay.rgb *= 1.0 + shimmer * water * light * (smoothstep(0.2, 1.0, roll) * 1.4 * patch - 0.25);
  return vec4(clamp(bay.rgb, 0.0, 1.0), bay.a);
}`
});
