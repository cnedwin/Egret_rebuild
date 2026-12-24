// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const burning = createShader2D({
  name: 'burning',
  uniforms: {
    amount: { type: 'float', value: 1, min: 0, max: 1, step: 0.01, label: 'Amount / 强度' },
    tall: { type: 'float', value: 46, min: 8, max: 120, step: 1, label: 'Flame height / 火苗高度' },
    grain: { type: 'float', value: 17, min: 6, max: 60, step: 1, label: 'Flame size / 火苗大小' },
    speed: { type: 'float', value: 1, min: 0, max: 3, step: 0.05, label: 'Speed / 速度' },
    core: { type: 'color', value: 0xfff0a0, label: 'Hot color / 高温颜色' },
    tone: { type: 'color', value: 0xff5a10, label: 'Flame color / 火焰颜色' },
    char: { type: 'float', value: 0.55, min: 0, max: 1, step: 0.05, label: 'Charring / 烧焦程度' }
  },
  fragment: `
float random(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float top = mix(random(cell), random(cell + vec2(1.0, 0.0)), f.x);
  float bottom = mix(random(cell + vec2(0.0, 1.0)), random(cell + vec2(1.0, 1.0)), f.x);
  return mix(top, bottom, f.y);
}
float cloud(vec2 p) {
  return 0.55 * noise(p) + 0.3 * noise(p * 2.03 + 17.1) + 0.15 * noise(p * 4.1 + 31.7);
}
vec4 customFragment(vec4 color, vec2 uv) {
  // One of the object's own units, as a step in uv.
  vec2 unit = pixelSize / max(length(dFdx(localPosition)), 0.0001);
  vec2 place = localPosition / grain;
  float lick = noise(place * 0.7 + vec2(0.0, time * speed * 2.2)) - 0.5;
  float reach = tall * amount;
  float rising = cloud(place * vec2(1.0, 0.6) + vec2(lick * 0.6, time * speed * 3.1));
  // Heat rises: look down from here for the parts of the object that burn. The noise bends the steps of the search, so
  // twelve of them do not show as twelve outlines.
  float heat = 0.0;
  for (int i = 1; i <= 12; i++) {
    float far = (float(i) - 2.0 * rising + 0.6 * noise(place * 6.0)) / 12.0;
    vec2 below = vec2(lick * grain * 1.1 * far, far * reach) * unit;
    heat += texture(source, uv + below).a * (1.7 - 1.4 * far) / 12.0;
  }
  float free = 1.0 - color.a;
  // Beside the object the flames thin out upwards; over it only tongues show.
  float flame = heat * 1.55 - (1.0 - rising) * 1.35 + 0.3 * free;
  // Where nothing burns below there is no flame, however high the noise is.
  float body = smoothstep(0.0, 0.3, flame) * smoothstep(0.0, 0.12, heat) * amount;
  float hot = smoothstep(0.38, 0.95, flame - 0.22 * color.a);
  vec3 fire = mix(mix(tone * vec3(0.75, 0.3, 0.25), tone, smoothstep(0.02, 0.3, flame)), core, hot);
  float veil = body * mix(1.0, 0.8 * smoothstep(0.52, 0.74, rising), color.a);
  vec3 burnt = color.rgb * mix(vec3(1.0), mix(vec3(0.42, 0.26, 0.2), vec3(1.25, 0.7, 0.4), rising * rising), char * amount);
  float alpha = veil + color.a * (1.0 - veil);
  vec3 mixed = fire * veil + burnt * color.a * (1.0 - veil);
  return vec4(mixed / max(alpha, 0.0001), alpha);
}`
});
