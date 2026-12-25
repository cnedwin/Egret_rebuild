import { createShader2D } from '@egret/engine/shader2d';

/**
 * A stall that is not open yet stands there as a drawing for blue-and-white porcelain. When it opens, `fired` runs from 0 to
 * 1 and the colors come out from the foot to the roof. As a filter it sees the finished group: the stall, its shadow and
 * its seal become one drawing.
 */
export const underglaze = createShader2D({
  name: 'underglaze',
  uniforms: {
    fired: { type: 'float', value: 0, min: 0, max: 1, step: 0.01, label: 'Colors that are out / 上色进度' },
    ink: { type: 'color', value: 0x1c4f6b, label: 'Ink / 青花墨色' },
    paper: { type: 'color', value: 0xf3ead2, label: 'Porcelain / 瓷底色' },
    kiln: { type: 'color', value: 0xffc566, label: 'Light of the kiln / 窑火颜色' }
  },
  fragment: `
float shade(vec2 at) {
  vec4 c = texture(source, at);
  // Where nothing is drawn counts as pale, so the outline of the group becomes a line too.
  return mix(0.85, dot(c.rgb, vec3(0.3, 0.59, 0.11)), c.a);
}
vec4 customFragment(vec4 color, vec2 uv) {
  vec2 step1 = 1.2 * max(pixelSize, vec2(0.0));
  float across = shade(uv + vec2(step1.x, 0.0)) - shade(uv - vec2(step1.x, 0.0));
  float down = shade(uv + vec2(0.0, step1.y)) - shade(uv - vec2(0.0, step1.y));
  float line = smoothstep(0.1, 0.42, length(vec2(across, down)));
  float light = dot(color.rgb, vec3(0.3, 0.59, 0.11));
  float wash = 0.62 * (1.0 - smoothstep(0.08, 0.72, light));
  vec3 drawn = mix(paper, ink, clamp(max(wash, 0.85 * line), 0.0, 1.0));
  float front = mix(1.12, -0.16, fired) + 0.02 * sin(uv.x * 19.0);
  float out1 = smoothstep(front - 0.05, front + 0.05, uv.y);
  float seam = (1.0 - smoothstep(0.0, 0.1, abs(uv.y - front))) * step(0.001, fired);
  vec3 shown = mix(drawn, color.rgb, out1);
  return vec4(mix(shown, kiln, 0.75 * seam), color.a);
}`
});
