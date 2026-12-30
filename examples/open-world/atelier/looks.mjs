// SPDX-License-Identifier: Apache-2.0
// All maps are made here, once, from analytical fields in portrait space.

const cap = x => Math.max(0, Math.min(1, x)),
  B = (x, w) => Math.exp(-((x * x) / (w * w)));
function field(n, fn) {
  const data = new Uint8Array(n * n * 4);
  let j = 0;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const rgb = fn((x + 0.5) / n, (y + 0.5) / n);
      for (const c of rgb) data[j++] = Math.round(255 * cap(c));
      data[j++] = 255;
    }
  return { width: n, height: n, data };
}
const hairColors = [
  0x211923, 0x21151b, 0x141825, 0x191719, 0x30202b, 0x301f23, 0x1e2330, 0x272427, 0x45313b, 0x462e28, 0x30354a, 0x363031
];
const silks = [
  0x326b68, 0xe5e1ce, 0x82a794, 0x1a4947, 0x416c61, 0x4e998f, 0xe9ecdd, 0xb1d1b7, 0x21675e, 0x802130, 0x521f28,
  0xa33e3c, 0x2e5265, 0xe0ddcc, 0x779393, 0x18384b
];

const fract = v => v - Math.floor(v),
  mix = (a, b, t) => a + (b - a) * t;
function hash(x, y) {
  let v = Math.imul(x, 15823) ^ Math.imul(y, 53479);
  v = Math.imul(v ^ (v >>> 16), 0x7feb352d);
  v = Math.imul(v ^ (v >>> 15), 0x846ca68b);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}
function fog(x, y) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = fract(x),
    v = fract(y);
  return mix(
    mix(hash(i, j), hash(i + 1, j), u * u * (3 - 2 * u)),
    mix(hash(i, j + 1), hash(i + 1, j + 1), u * u * (3 - 2 * u)),
    v * v * (3 - 2 * v)
  );
}
function flecks(x, y, scale) {
  const i = Math.floor(x / scale),
    j = Math.floor(y / scale),
    k = hash(i, j);
  if (k < 0.49) return 0;
  const xx = fract(x / scale) - 0.2 - 0.6 * hash(i, j + 824),
    yy = fract(y / scale) - 0.2 - 0.6 * hash(i - 725, j);
  return k * B(xx, 0.03 + 0.071 * k) * B(yy, 0.12 - 0.037 * k);
}
// Set the sampling grid before generating pixels. Preserve facial detail without
// rounding every surface up or resampling an already allocated map.
const grids = {
  play: {
    thicknessMap: 64,
    faceShadowMap: 64,
    metallicRoughnessMap: 128,
    threads: 256,
    strandMap: 256,
    weave: 128,
    sparkle: 128,
    eyeMap: 256,
    pigment: 512
  },
  hero: {
    thicknessMap: 128,
    faceShadowMap: 256,
    metallicRoughnessMap: 512,
    threads: 512,
    strandMap: 512,
    weave: 512,
    sparkle: 256,
    eyeMap: 512,
    pigment: 1024
  }
};
export function checkPortraitMaps(job) {
  if (job.powerOfTwo === undefined || job.powerOfTwo === false) return;
  if (job.powerOfTwo !== true || !Object.hasOwn(grids, job.quality))
    throw new TypeError('Invalid portrait texture profile');
  for (const [key, n] of Object.entries(grids[job.quality])) {
    const map = job.images?.[key];
    if (map?.width !== n || map.height !== n || !(map.data instanceof Uint8Array) || map.data.length !== 4 * n * n)
      throw new TypeError('Mismatched portrait texture: ' + key);
  }
}

export function patterns(p, scale = 1, profile) {
  const image = (key, n, fn) => field(profile ? grids[profile][key] : Math.max(16, Math.round(n * scale)), fn);
  const portrait = (u, v) => [(u - 0.5) * 240, (v - 0.5) * 260];
  const thicknessMap = image('thicknessMap', 128, (u, v) => {
    const [x, y] = portrait(u, v);
    const nasal = B(Math.abs(x) - 8, 8) * B(y + 23, 11);
    return [0.98 - 0.84 * nasal, 0.087 + 0.32 * nasal + 0.4 * B(x, 9) * B(y + 15, 12), 0];
  });
  const faceShadowMap = image('faceShadowMap', 192, (u, v) => {
    const [x, y] = portrait(u, v);
    const angle = side =>
      0.53 +
      side * x * 0.0059 +
      0.108 * B(x, 8) * B(y + 21, 12) -
      0.26 * B(x + side * 12, 6) * B(y + 19, 14) -
      0.14 * B(Math.abs(x) - 30, 18) * B(y, 10);
    return [angle(1), angle(-1), cap((87 - Math.abs(x)) / 36) * cap((88 - Math.abs(y)) / 41)];
  });
  const metallicRoughnessMap = image('metallicRoughnessMap', 512, (u, v) => {
    const [x, y] = portrait(u, v);
    const wet = B(x, 16) * B(y - p.lipY + 2, 5.4);
    return [
      1,
      0.93 -
        0.17 * B(x, 10) * B(y + 30, 9) -
        0.14 * B(x, 34) * B(y - 36, 17) -
        0.12 * B(Math.abs(x) - 36, 15) * B(y + 22, 18) -
        0.43 * wet +
        0.054 * (fog(x * 3.5, y * 3.5) - 0.55),
      0
    ];
  });
  const threads = image('threads', 768, (u, v) => {
    const arc = u * 92 + 0.44 * Math.sin(v * 4.31) + 0.21 * Math.sin(v * 13 + 6 * u);
    const long = hash(Math.floor(arc), 8),
      hue = hash(Math.floor(arc * 3.13), 76);
    const wide =
      0.38 + 0.3 * long + 0.26 * hue + 0.085 * Math.sin(arc * 4.84 + v * 6.52) + 0.28 * B(long - 0.74, 0.039);
    return [wide, wide * 0.975, wide * 0.956];
  });
  const strandMap = image('strandMap', 512, (u, v) => {
    const t = u * 257 + Math.sin(v * 8) * 0.34;
    return [0.5 + 0.29 * Math.sin(t * 1.69) + 0.14 * Math.sin(t * 0.78), 0.77 + 0.15 * Math.sin(t * 2.48), 1];
  });
  const weave = image('weave', 512, (u, v) => {
    const q =
      0.971 +
      0.021 * Math.sin(u * 1226 + v * 17) * Math.sin(v * 628) +
      0.012 * (hash(Math.floor(u * 512), Math.floor(v * 512)) - 0.5);
    return [q, q, q];
  });
  const sparkle = image('sparkle', 256, (u, v) => {
    const x = u - 0.5,
      y = v - 0.5;
    const q =
      0.9 * B(x - 0.085, 0.014) * B(y - 0.052, 0.014) +
      0.73 * B(x - 0.112, 0.005) * B(y - 0.041, 0.008) +
      0.58 * B(x + 0.069, 0.008) * B(y - 0.062, 0.009) +
      0.046 * B(x + 0.015, 0.057) * B(y + 0.092, 0.021);
    return [q * 0.88, q * 0.95, q];
  });
  const eyeMap = image('eyeMap', 512, (u, v) => {
    const x = u - 0.5,
      y = v - 0.5,
      R = (Math.hypot(x, y) * 36) / p.iris,
      a = Math.atan2(y, x),
      grain = Math.sin(a * 79 + Math.cos(R * 5)) * Math.cos(a * 19 + R * 6);
    const ring = cap((1 - R) * 6.5),
      pupil = cap((R - 0.456) * 38),
      angle = a + Math.sin(6 * a) * 0.037;
    const filament = 0.64 + 0.26 * grain + 0.26 * Math.sin(angle * 134 + R * 4.1) + 0.28 * fog(x * 190, y * 190);
    const fire = 1.12 * B(R - 0.54, 0.16) * (0.69 + 0.29 * Math.sin(10 * a + R * 8.1));
    const depth = (0.28 + 1.55 * cap(0.46 - Math.sin(a))) * pupil * (0.24 + 0.76 * ring);
    const light =
      B(x - 0.062, 0.027) * B(y - 0.055, 0.016) +
      0.72 * B(x - 0.104, 0.009) * B(y - 0.054, 0.011) +
      0.93 * B(x + 0.089, 0.012) * B(y + 0.071, 0.01) +
      0.26 * B(R - 0.61, 0.047) * B(Math.sin(a) + 1, 0.33) * grain;
    return [0.59, 0.559, 0.535].map(
      (c, i) =>
        mix(
          [0.006, 0.004, 0.009][i] + depth * ([0.063, 0.091, 0.121][i] * filament + [0.125, 0.087, 0.036][i] * fire),
          c,
          cap((R - 0.978) * 22)
        ) + light
    );
  });
  // Paint characteristic landmarks in head coordinates; the map is rebuilt from strokes, not stored pixels.
  const pigment = image('pigment', 1024, (u, v) => {
    const [x, y] = portrait(u, v),
      cheek = B(Math.abs(x) - 39, 21) * B(y + 20, 15);
    const age = p.id === 3,
      px = Math.abs(x),
      eye = px - p.eye;
    const beard = age
      ? (0.38 + 0.45 * cap((px - 25) / 26)) *
        cap((-y - 51 + 0.31 * px) / 42) *
        (0.64 + 0.21 * Math.sin(45131.94 * Math.sin(Math.floor(x * 4.12) * 17 + Math.floor(y * 3.7) * 23.71)))
      : 0;
    const line = x + 38 + (y - 17) * 0.28;
    const scar = age ? B(line, 0.92) * B(y - 14, 19) : 0;
    const mole = p.id === 0 ? B(x - 43, 1.2) * B(y + 10, 1.14) : p.id === 2 ? B(x + 25, 1.14) * B(y + 45, 1.2) : 0;
    const brow = p.id === 1 ? B(x, 1.4) * B(y - 29, 3.8) : 0;
    const shadow = B(eye, 19) * B(y - 6, 6);
    const inLip = B((y - p.lipY) / p.full, 5.31) * cap(1 - (px / p.lip) ** 3);
    const lines = 0.105 * inLip * Math.sin(2.83 * x - (0.17 * (y - p.lipY) * x) / 5 + Math.sin(4 * x));
    const freckles = (flecks(x - 5, y + 6, 4.2) + 0.49 * flecks(x + 9, y + 16, 2.96)) * B(y + 19, 9.7) * B(eye, 31);
    const speck = hash(Math.floor(x * 4.1), Math.floor(y * 4.35)) - 0.5;
    const tone = 0.076 * (fog(x * 0.47, y * 0.47) - 0.5) + 0.048 * speck + 0.083 * (fog(x * 0.107, y * 0.12) - 0.5);
    const lids = B(eye, 19) * B(y - 7, 6.85) + 0.29 * B(eye, 17) * B(y + 5, 2.8) + 0.33 * B(eye - 11, 11) * B(y - 4, 8);
    const curtain = 0.28 * B(y - 42, 27) * (0.54 + 0.46 * B(x + 32, 26)) + 0.11 * B(px - 52, 13) * B(y - 25, 42);
    const lipGlints = 0.22 * B(y - p.lipY + 4.74, 1.32) * B(x, 11) * Math.pow(fog(x * 1.51, y * 0.57), 3);
    const face = 1 - 0.51 * freckles - 0.258 * lids - 0.203 * B(eye, 16) * B(y - 16.6, 4.15) - curtain;

    const wash =
      face +
      1.21 * tone +
      lipGlints -
      0.65 * mole -
      0.38 * beard * cap((89 - px) / 26) -
      0.185 * shadow +
      lines -
      0.07 * B(eye, 15) * B(y + 4.1, 1.38);
    const fade = cap((y + 100) / 27) * cap((86 - px) / 23);
    return [
      wash + 0.17 * scar - 0.33 * brow,
      wash *
        (1 - (age ? 0.054 : 0.108) * cheek - 0.25 * shadow - 0.07 * lids - 0.09 * freckles - 0.51 * scar - 0.91 * brow),
      wash *
        (1 - (age ? 0.036 : 0.068) * cheek - 0.11 * shadow - 0.04 * lids - 0.1 * freckles - 0.37 * scar - 0.95 * brow) +
        0.07 * beard
    ].map(c => 1 + (c - 1) * fade);
  });
  return { thicknessMap, faceShadowMap, metallicRoughnessMap, threads, strandMap, weave, sparkle, eyeMap, pigment };
}
export function wardrobe(W, p, materials, images) {
  const {
    createSkinMaterial3D,
    createHairMaterial3D,
    createEyeMaterial3D,
    createSilkMaterial3D,
    createStandardMaterial3D
  } = W;
  const { thicknessMap, faceShadowMap, metallicRoughnessMap, threads, strandMap, weave, sparkle, eyeMap, pigment } =
    images;
  const shared = {
    stylization: 0.35,
    contour: 0.7,
    rim: 0.85,
    rimColor: 0xbdd6ff,
    rimWidth: 0.074,
    shadowSoftness: 0.221
  };
  return (role, m, vertexColors) => {
    let made;
    const b = {
      color: m.color,
      roughness: m.roughness,
      metallic: m.metallic,
      side: 'double',
      vertexColors,
      ...(m.glow ? { emissive: m.color, emissiveIntensity: m.glow } : {})
    };
    if (m.color === p.skin || m.tag === 'skin') {
      const face = role === 'face';
      made = createSkinMaterial3D({
        ...b,
        ...shared,
        roughness: face ? 0.7 : 0.72,
        thickness: face ? 0.04 : role === 'ears' ? 0.0051 : 0.028,
        curvature: face ? 180 : 21,
        ...(face ? { map: pigment, thicknessMap, faceShadowMap, metallicRoughnessMap, faceShadow: 0.58 } : {})
      });
    } else if (role === 'hair' && hairColors.includes(m.color)) {
      made = createHairMaterial3D({
        ...b,
        ...shared,
        flatten: 0.45,
        map: threads,
        strandMap,
        highlight: 0.74,
        secondary: 0.42,
        translucency: 0.16,
        highlightColor: [0.61, 0.52, 0.53]
      });
    } else if (m.tag === 'eye') {
      made = createEyeMaterial3D({
        ...b,
        ...shared,
        map: eyeMap,
        emissiveMap: sparkle,
        emissive: 0xf9fcff,
        emissiveIntensity: 2.13,
        irisRadius: p.iris / 36,
        catchlight: 0.45,
        corneaBulge: 0.38,
        corneaRoughness: 0.145,
        limbus: 0.48,
        lidShadow: 0.5,
        irisDepth: 0.24,
        caustic: 0.53
      });
    } else if (role === 'body' && silks.includes(m.color))
      return createSilkMaterial3D({ ...b, map: weave, stylization: 0.15, luster: 0.12, sheen: 0.08, roughness: 0.66 });
    else return createStandardMaterial3D(b);
    materials.push(made);
    return made;
  };
}
