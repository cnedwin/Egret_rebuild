// SPDX-License-Identifier: Apache-2.0
// Twelve original 2D effects written in the shader language, in the shape createShader2D takes. They are the corpus of
// the language tests and of tests/fixtures/shader2d-browser.mjs, which draws them with WebGL2 and WebGPU.

export const shaderEffects2D = [
  {
    name: 'hit-flash',
    uniforms: {
      amount: { type: 'float', value: 0.6, min: 0, max: 1 },
      flashColor: { type: 'color', value: 0xffffff }
    },
    fragment: `vec4 customFragment(vec4 color, vec2 uv) {
  return vec4(mix(color.rgb, flashColor, amount), color.a);
}`
  },
  {
    name: 'streamer',
    uniforms: {
      speed: { type: 'float', value: 0.7, min: 0, max: 4 },
      width: { type: 'float', value: 0.16, min: 0.01, max: 0.5 },
      glow: { type: 'color', value: 0x66ddff }
    },
    textures: { noise: { wrap: 'repeat' } },
    fragment: `// A band of light runs along the blade and wavers with the noise.
vec4 customFragment(vec4 color, vec2 uv) {
  float along = uv.x * 0.8 + uv.y * 0.6;
  float waver = (texture(noise, uv * 1.5 + vec2(time * 0.1, 0.0)).r - 0.5) * 0.2;
  float place = fract(along - time * speed + waver);
  float band = smoothstep(width, 0.0, abs(place - 0.5));
  float bright = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  return vec4(color.rgb + glow * band * (0.35 + bright), color.a);
}`
  },
  {
    name: 'fire',
    uniforms: {
      height: { type: 'float', value: 0.8, min: 0.1, max: 1.5 },
      core: { type: 'color', value: 0xfff2a0 },
      flame: { type: 'color', value: 0xff5a10 }
    },
    textures: { noise: { wrap: 'repeat' } },
    fragment: `const int OCTAVES = 4;

float turbulence(vec2 p) {
  float sum = 0.0;
  float weight = 0.5;
  for (int i = 0; i < OCTAVES; i++) {
    sum += texture(noise, p).r * weight;
    p = p * 2.03 + vec2(0.17, 0.31);
    weight *= 0.5;
  }
  return sum;
}

vec4 customFragment(vec4 color, vec2 uv) {
  float rise = 1.0 - uv.y;
  vec2 flow = vec2(uv.x * 0.6, uv.y * 0.5 + time * 0.45);
  float heat = turbulence(flow) + (0.55 - rise / height) * 0.9;
  heat *= 1.0 - pow(abs(uv.x * 2.0 - 1.0), 3.0);
  float body = smoothstep(0.32, 0.62, heat);
  vec3 lit = mix(flame, core, smoothstep(0.55, 0.95, heat));
  return vec4(mix(color.rgb, lit, body), max(color.a, body));
}`
  },
  {
    name: 'dissolve',
    uniforms: {
      progress: { type: 'float', value: 0.45, min: 0, max: 1 },
      edge: { type: 'float', value: 0.08, min: 0.001, max: 0.3 },
      edgeColor: { type: 'color', value: 0xff8800 }
    },
    textures: { noise: { wrap: 'repeat' } },
    fragment: `vec4 customFragment(vec4 color, vec2 uv) {
  float n = texture(noise, uv).r * 0.999 + 0.001;
  if (n <= progress) discard;
  float near = 1.0 - smoothstep(0.0, edge, n - progress);
  return vec4(mix(color.rgb, edgeColor, near * step(0.001, progress)), color.a);
}`
  },
  {
    name: 'water-ripple',
    uniforms: {
      center: { type: 'vec2', value: [0.5, 0.45] },
      strength: { type: 'float', value: 0.03, min: 0, max: 0.2 },
      waves: { type: 'float', value: 34, min: 1, max: 100 }
    },
    fragment: `vec2 ripple(vec2 uv, vec2 from, float phase) {
  vec2 away = uv - from;
  float far = length(away);
  if (far < 0.0001) return vec2(0.0);
  float fade = 1.0 / (1.0 + far * 8.0);
  return away / far * sin(far * waves - phase) * strength * fade;
}

vec4 customFragment(vec4 color, vec2 uv) {
  vec2 bend = ripple(uv, center, time * 5.0) + ripple(uv, vec2(0.2, 0.8), time * 3.7 + 1.0) * 0.5;
  vec4 seen = texture(source, uv + bend);
  float shine = clamp(dot(bend, vec2(0.7, -0.7)) * 30.0, 0.0, 0.35);
  return vec4(seen.rgb + shine, seen.a);
}`
  },
  {
    name: 'freeze',
    uniforms: {
      cover: { type: 'float', value: 0.7, min: 0, max: 1 },
      ice: { type: 'color', value: 0x9fd8ff }
    },
    textures: { noise: { wrap: 'repeat' } },
    fragment: `vec4 customFragment(vec4 color, vec2 uv) {
  float crystal = texture(noise, uv * 2.0).r;
  float vein = 1.0 - abs(texture(noise, uv * 3.0 + 0.37).r * 2.0 - 1.0);
  float front = smoothstep(cover - 0.1, cover + 0.1, uv.y + crystal * 0.3);
  float frozen = cover <= 0.0 ? 0.0 : 1.0 - front;
  float grey = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  vec3 cold = mix(ice * (0.35 + grey), vec3(1.0), pow(vein, 6.0) * 0.8);
  return vec4(mix(color.rgb, cold, frozen), color.a);
}`
  },
  {
    name: 'outline',
    uniforms: {
      thickness: { type: 'float', value: 3, min: 0, max: 8 },
      lineColor: { type: 'color', value: 0x33ff88 },
      pulse: { type: 'float', value: 2, min: 0, max: 10 }
    },
    fragment: `const int AROUND = 12;

vec4 customFragment(vec4 color, vec2 uv) {
  float most = 0.0;
  for (int i = 0; i < AROUND; i++) {
    float angle = float(i) * 6.2831853 / float(AROUND);
    vec2 step2 = vec2(cos(angle), sin(angle)) * thickness * pixelSize;
    most = max(most, texture(source, uv + step2).a);
  }
  float line = clamp(most - color.a, 0.0, 1.0) * (0.75 + 0.25 * sin(time * pulse));
  float alpha = color.a + line;
  if (alpha <= 0.0) return vec4(0.0);
  return vec4((color.rgb * color.a + lineColor * line) / alpha, alpha);
}`
  },
  {
    name: 'energy-shield',
    uniforms: {
      tint: { type: 'color', value: 0x40a0ff },
      hit: { type: 'vec3', value: [0.7, 0.35, 0.5] },
      cells: { type: 'float', value: 9, min: 2, max: 30 }
    },
    fragment: `// Distance to the edge of the nearest hexagon.
float hexEdge(vec2 p) {
  vec2 cell = vec2(1.0, 1.7320508);
  vec2 a = mod(p, cell) - cell * 0.5;
  vec2 b = mod(p - cell * 0.5, cell) - cell * 0.5;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  g = abs(g);
  return 0.5 - max(dot(g, normalize(cell)), g.x);
}

vec4 customFragment(vec4 color, vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) return color;
  float bulge = sqrt(1.0 - r * r);
  float rim = pow(1.0 - bulge, 2.0);
  float lattice = 1.0 - smoothstep(0.02, 0.08, hexEdge(p / (0.4 + bulge) * cells));
  float ring = abs(distance(uv, hit.xy) - hit.z * 0.6);
  float wave = (1.0 - smoothstep(0.0, 0.08, ring)) * (1.0 - hit.z);
  float shield = clamp(rim + lattice * (0.18 + 0.12 * sin(time * 2.0 + r * 6.0)) + wave, 0.0, 1.0);
  float alpha = shield + color.a * (1.0 - shield);
  vec3 mixed = tint * shield + color.rgb * color.a * (1.0 - shield);
  return alpha > 0.0 ? vec4(mixed / alpha, alpha) : vec4(0.0);
}`
  },
  {
    name: 'portal',
    uniforms: {
      twist: { type: 'float', value: 4, min: 0, max: 12 },
      inner: { type: 'color', value: 0x2a0a5e },
      outer: { type: 'color', value: 0xff66cc }
    },
    textures: { noise: { wrap: 'repeat' } },
    fragment: `void turn(inout vec2 p, float angle) {
  float s = sin(angle), c = cos(angle);
  p = mat2(c, s, -s, c) * p;
}

vec4 customFragment(vec4 color, vec2 uv) {
  vec2 p = uv - 0.5;
  float r = length(p) * 2.0;
  turn(p, (1.0 - r) * twist + time);
  float arms = texture(noise, vec2(r * 0.8 - time * 0.3, atan(p.y, p.x) * 0.31830989)).r;
  float edge = 1.0 - smoothstep(0.75, 0.98, r + (arms - 0.5) * 0.25);
  vec3 glow = mix(inner, outer, smoothstep(0.25, 0.95, r * 0.7 + arms * 0.5));
  glow += vec3(pow(max(0.0, 1.0 - abs(r - 0.82) * 6.0), 2.0));
  return vec4(mix(color.rgb, glow, edge), max(color.a, edge));
}`
  },
  {
    name: 'normal-light',
    uniforms: {
      light: { type: 'vec3', value: [0.3, 0.25, 0.35] },
      lightColor: { type: 'color', value: 0xffe0b0 },
      ambient: { type: 'color', value: 0x283048 },
      gloss: { type: 'float', value: 18, min: 1, max: 64 }
    },
    textures: { normals: {} },
    fragment: `vec4 customFragment(vec4 color, vec2 uv) {
  vec3 n = normalize(texture(normals, uv).rgb * 2.0 - 1.0 + vec3(0.0, 0.0, 0.001));
  // Normal maps point upwards, uv points down.
  vec3 to = vec3(light.xy - uv, light.z) * vec3(1.0, -1.0, 1.0);
  float far = length(to);
  vec3 l = to / far;
  float reach = 1.0 / (1.0 + 6.0 * far * far);
  float diffuse = max(dot(n, l), 0.0) * reach * 2.2;
  float shine = pow(max(dot(reflect(-l, n), vec3(0.0, 0.0, 1.0)), 0.0), gloss) * reach;
  return vec4(color.rgb * (ambient + lightColor * diffuse) + lightColor * shine, color.a);
}`
  },
  {
    name: 'grass-wind',
    uniforms: {
      sway: { type: 'float', value: 9, min: 0, max: 40 },
      gust: { type: 'vec2', value: [1.7, 0.02] }
    },
    vertex: `// The root stays, the tip moves most.
vec2 customVertex(vec2 position, vec2 uv) {
  float bend = pow(1.0 - uv.y, 2.0);
  float phase = time * gust.x + position.x * gust.y;
  float wind = sin(phase) + 0.4 * sin(phase * 2.7 + 1.3);
  return position + vec2(wind * sway, abs(wind) * sway * 0.25) * bend;
}`
  },
  {
    name: 'button-sweep',
    uniforms: {
      period: { type: 'float', value: 2.5, min: 0.5, max: 10 },
      slant: { type: 'float', value: 0.35, min: -1, max: 1 },
      power: { type: 'float', value: 0.7, min: 0, max: 1 }
    },
    fragment: `vec4 customFragment(vec4 color, vec2 uv) {
  float run = mod(time, period) / period * 2.0 - 0.5;
  float far = abs(uv.x + (uv.y - 0.5) * slant - run);
  float light = exp(-far * far * 180.0) + 0.5 * exp(-abs(far - 0.11) * 60.0);
  return vec4(color.rgb + (1.0 - color.rgb) * light * power, color.a);
}`
  }
];
