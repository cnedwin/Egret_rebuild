import { createShader2D } from '@egret/engine/shader2d';

/**
 * The harbor floor lies under a hand of water: its engraving sways a little, and short crests of light come and go on it.
 * It reads the picture once, as without a shader, and uses no noise: it covers the whole window in every frame.
 */
export const seaRipple = createShader2D({
  name: 'sea-ripple',
  uniforms: {
    sway: { type: 'float', value: 1.5, min: 0, max: 8, step: 0.1, label: 'Sway / 摆动距离' },
    shimmer: { type: 'float', value: 0.6, min: 0, max: 1, step: 0.05, label: 'Light on the crests / 波光强弱' },
    pace: { type: 'float', value: 1, min: 0, max: 3, step: 0.05, label: 'Speed / 速度' }
  },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  float t = time * pace;
  vec2 p = localPosition;
  // Five sines in all. The slow one and the drift lend their shape to the others.
  float slow = sin(p.x * 0.019 + p.y * 0.007 + t * 0.35);
  float drift = sin(p.x * 0.027 + p.y * 0.012 - t * 0.31 + 1.9 * slow);
  vec2 move = vec2(sin(p.y * 0.13 + t * 1.25 + 1.8 * slow), 0.35 * drift) * sway;
  // The floor is laid from mirrored tiles: a unit of the sea in uv has the sign of its tile, and no tile moves at its edge.
  vec2 unit = vec2(dFdx(uv.x) / dFdx(p.x), dFdy(uv.y) / dFdy(p.y));
  vec2 edge = min(uv, 1.0 - uv);
  float calm = smoothstep(0.0, 0.012, min(edge.x, edge.y));
  vec4 floor = texture(source, uv + move * unit * calm);
  // Short crests that come and go in patches, never a pattern of stripes.
  float patch = 0.5 + 0.5 * drift;
  float broken = sin(p.x * 0.087 + p.y * 0.21 + 3.0 * slow - t * 0.4);
  float crest = sin(p.y * 0.37 + 1.7 * drift + 0.8 * broken + t * 1.1);
  float band = smoothstep(0.35, 1.0, crest) * patch * patch * clamp(0.3 + 0.8 * broken, 0.0, 1.0) - 0.06;
  // Dark stone stays dark: only what already has light catches more of it.
  float light = dot(floor.rgb, vec3(0.3, 0.6, 0.1));
  floor.rgb += floor.rgb * shimmer * band * smoothstep(0.02, 0.3, light);
  return vec4(clamp(floor.rgb, 0.0, 1.0), floor.a);
}`
});
