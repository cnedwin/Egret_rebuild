// SPDX-License-Identifier: Apache-2.0
import { createShader2D } from '@egret/engine/shader2d';

export const normalLight = createShader2D({
  name: 'normal-light',
  uniforms: {
    lamp: { type: 'vec2', value: [0, 0], min: -512, max: 512, step: 1, label: 'Lamp place / 灯的位置' },
    height: { type: 'float', value: 60, min: 5, max: 300, step: 1, label: 'Lamp height / 灯的高度' },
    radius: { type: 'float', value: 190, min: 20, max: 1000, step: 5, label: 'Lamp reach / 照射范围' },
    tone: { type: 'color', value: 0xffc27a, label: 'Lamp color / 灯光颜色' },
    power: { type: 'float', value: 2.4, min: 0, max: 5, step: 0.05, label: 'Lamp power / 灯光强度' },
    ambient: { type: 'color', value: 0x4a5a94, label: 'Shadow color / 暗处颜色' },
    shine: { type: 'float', value: 0.5, min: 0, max: 2, step: 0.05, label: 'Shine / 高光' }
  },
  textures: { normals: { kind: 'data' } },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  // Red is right, green is up and blue faces the player, as painting tools write normal maps; y grows down here.
  vec3 normal = texture(normals, uv).xyz * 2.0 - 1.0;
  normal = normalize(vec3(normal.x, -normal.y, max(normal.z, 0.05)));
  vec3 way = vec3(lamp - localPosition, height);
  float far = length(way);
  way /= max(far, 0.001);
  float fade = clamp(1.0 - far / radius, 0.0, 1.0);
  fade *= fade * (3.0 - 2.0 * fade);
  float lit = max(dot(normal, way), 0.0);
  float gleam = pow(max(dot(normal, normalize(way + vec3(0.0, 0.0, 1.0))), 0.0), 28.0) * shine;
  vec3 light = ambient + tone * power * fade * lit;
  return vec4(min(color.rgb * light + tone * gleam * fade * power * 0.6, vec3(1.0)), color.a);
}`
});
