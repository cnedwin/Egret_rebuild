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
// A wave of one turn per unit, as smooth to the eye as a sine and cheaper over a whole screen.
float wave(float turns) {
  float ramp = abs(2.0 * fract(turns) - 1.0);
  return 2.0 * ramp * ramp * (3.0 - 2.0 * ramp) - 1.0;
}
vec4 customFragment(vec4 color, vec2 uv) {
  float t = time * pace;
  vec2 p = localPosition;
  // The slow drift lends its shape to the other waves.
  float drift = wave(p.x * 0.0043 + p.y * 0.0019 - t * 0.05);
  float swell = p.y * 0.0207 + 0.4 * drift;
  vec2 move = vec2(wave(swell + t * 0.2), 0.35 * drift) * sway;
  // The floor is laid from mirrored tiles: a unit of the sea in uv has the sign of its tile, and no tile moves at its edge.
  vec2 unit = vec2(dFdx(uv.x) / dFdx(p.x), dFdy(uv.y) / dFdy(p.y));
  vec2 edge = min(uv, 1.0 - uv);
  float calm = clamp(min(edge.x, edge.y) * 80.0, 0.0, 1.0);
  vec4 floor = texture(source, uv + move * unit * calm);
  // Short crests that come and go in patches, never a pattern of stripes.
  float patch = 0.5 + 0.5 * drift;
  float broken = wave(p.x * 0.0138 + p.y * 0.0334 + 0.5 * drift - t * 0.064);
  float crest = wave(p.y * 0.0589 + 0.27 * drift + 0.13 * broken + t * 0.175);
  float band = smoothstep(0.35, 1.0, crest) * patch * patch * clamp(0.3 + 0.8 * broken, 0.0, 1.0) - 0.06;
  // Dark stone stays dark: only what already has light catches more of it.
  float light = dot(floor.rgb, vec3(0.3, 0.6, 0.1));
  floor.rgb += floor.rgb * shimmer * band * clamp(3.6 * light - 0.07, 0.0, 1.0);
  return vec4(clamp(floor.rgb, 0.0, 1.0), floor.a);
}`
});
