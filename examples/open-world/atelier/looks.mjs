// SPDX-License-Identifier: Apache-2.0
import { epidermis } from './epidermis.mjs';
import { threads as combThreads, strandMap as combStrandMap, hairFinish } from './strands.mjs';
// All maps are made here, once, from analytical fields in portrait space.

const cap = x => Math.max(0, Math.min(1, x)),
  B = (x, w) => {
    const a = (x * x) / (w * w);
    return a >= 14 ? 0 : Math.exp(-a);
  };
function field(n, fn) {
  const data = new Uint8Array(n * n * 4);
  let j = 0;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const rgb = fn((x + 0.5) / n, (y + 0.5) / n, x, y);
      data[j++] = Math.round(255 * cap(rgb[0]));
      data[j++] = Math.round(255 * cap(rgb[1]));
      data[j++] = Math.round(255 * cap(rgb[2]));
      data[j++] = 255;
    }
  return { width: n, height: n, data };
}
// Compatibility with earlier portrait jobs and external drawings without
// materialUse. Keep their original palette and precedence frozen here.
const hairColors = [
  0x211923, 0x21151b, 0x141825, 0x191719, 0x30202b, 0x301f23, 0x1e2330, 0x272427, 0x45313b, 0x462e28, 0x30354a, 0x363031
];
const silks = [
  0x326b68, 0xe5e1ce, 0x82a794, 0x1a4947, 0x416c61, 0x4e998f, 0xe9ecdd, 0xb1d1b7, 0x21675e, 0x802130, 0x521f28,
  0xa33e3c, 0x2e5265, 0xe0ddcc, 0x779393, 0x18384b
];

function legacyMaterialUse(role, m, skin) {
  if (m.color === skin || m.tag === 'skin') return 'skin';
  if (role === 'hair' && (m.tag === 'hair' || hairColors.includes(m.color))) return 'hair';
  if (m.tag === 'eye') return 'eye';
  if (role === 'body' && silks.includes(m.color)) return 'silk';
  return 'standard';
}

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
  const profile = { ...grids[job.quality] };
  if (job.images?.normalMap) profile.normalMap = 1024;
  for (const [key, n] of Object.entries(profile)) {
    const map = job.images?.[key];
    if (map?.width !== n || map.height !== n || !(map.data instanceof Uint8Array) || map.data.length !== 4 * n * n)
      throw new TypeError('Mismatched portrait texture: ' + key);
  }
}

export function patterns(p, scale = 1, profile) {
  const side = (key, n) => (profile ? grids[profile][key] : Math.max(16, Math.round(n * scale)));
  const image = (key, n, fn) => field(side(key, n), fn);
  const portrait = (u, v) => [(u - 0.5) * 240, (v - 0.5) * 260];
  const thicknessMap = image('thicknessMap', 128, (u, v) => {
    const [x, y] = portrait(u, v);
    const nasal = B(Math.abs(x) - 8, 8) * B(y + 28, 11);
    const malar = B(Math.abs(x) - 36, 22) * B(y + 22, 21);
    const lips = B(x, p.lip * 0.91) * B(y - p.lipY, 8);
    return [
      0.97 - 0.74 * nasal - 0.51 * lips,
      0.16 + 0.42 * nasal + 0.29 * malar + 0.19 * lips + 0.3 * B(x, 8) * B(y + 15, 12),
      0
    ];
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
    const wet = B(x, p.lip * 0.72) * B(y - p.lipY + 2 - (p.corner || 0) * cap(Math.abs(x) / p.lip), 5.4 * p.full);
    return [
      1,
      0.979 -
        0.128 * B(x, 10) * B(y + 24, 16) -
        0.092 * B(x, 29) * B(y - 32, 18) -
        0.155 * B(Math.abs(x) - 37, 13) * B(y + 15, 8) -
        (p.male ? 0.23 : 0.354) * wet +
        (p.male ? 0.134 : 0.092) * (fog(x * 2.3, y * 2.3) - 0.5),
      0
    ];
  });
  const threads = image('threads', 768, combThreads),
    strandMap = image('strandMap', 512, combStrandMap);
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
      1.12 * B(x - 0.047, 0.021) * B(y - 0.053, 0.018) +
      0.96 * B(x - 0.083, 0.008) * B(y - 0.049, 0.011) +
      0.26 * B(x + 0.08, 0.008) * B(y + 0.045, 0.012) +
      0.14 * B(x + 0.015, 0.061) * B(y + 0.096 + 0.37 * x * x, 0.012);
    return [q * 0.88, q * 0.95, q];
  });
  const eyeMap = image('eyeMap', 512, (u, v) => {
    const x = u - 0.5,
      y = v - 0.5,
      R = (Math.hypot(x, y) * 36) / p.iris,
      a = Math.atan2(y, x),
      grain = Math.sin(a * 79 + Math.cos(R * 5)) * Math.cos(a * 19 + R * 6);
    const ring = cap((1 - R) * 6.5),
      pupil = cap((R - 0.426) * 38),
      angle = a + Math.sin(6 * a) * 0.037;
    const filament = 0.64 + 0.24 * grain + 0.26 * Math.sin(angle * 134 + R * 4.1) + 0.28 * fog(x * 190, y * 190);
    const fire = 1.24 * B(R - 0.54, 0.16) * (0.69 + 0.29 * Math.sin(10 * a + R * 8.1));
    const depth = (0.247 + 1.93 * cap(0.46 - Math.sin(a))) * pupil * (0.24 + 0.76 * ring);
    const light =
      B(x - 0.062, 0.021) * B(y - 0.055, 0.016) +
      0.72 * B(x - 0.104, 0.008) * B(y - 0.054, 0.011) +
      0.39 * B(x + 0.089, 0.012) * B(y + 0.071, 0.01) +
      0.26 * B(R - 0.61, 0.047) * B(Math.sin(a) + 1, 0.33) * grain;
    return [0.523, 0.492, 0.476].map(
      (c, i) =>
        mix(
          [0.006, 0.004, 0.009][i] +
            depth *
              ([
                [0.086, 0.068, 0.046],
                [0.085, 0.048, 0.033],
                [0.044, 0.062, 0.064],
                [0.076, 0.043, 0.024]
              ][p.id][i] *
                filament +
                [0.173, 0.119, 0.064][i] * fire),
          c,
          cap((R - 0.978) * 22)
        ) + light
    );
  });
  // Paint characteristic landmarks in head coordinates; the map is rebuilt from strokes, not stored pixels.
  // Sample each separable stroke once per column or row. Keep the original
  // double-precision products, including their order, until the byte write.
  const size = side('pigment', 1024);
  const columns = Array.from({ length: size }, (_, i) => {
    const x = ((i + 0.5) / size - 0.5) * 240,
      px = Math.abs(x),
      eye = px - p.eye;
    return {
      x,
      px,
      eye,
      cheek: B(px - 40, 22),
      lid: B(eye, 19),
      lower: B(eye, 17),
      corner: B(eye - 11, 11),
      shadow: B(eye, 16),
      line: B(eye, 15),
      freckles: B(eye, 31),
      under: B(eye + 10, 4.2),
      temple: B(x + 32, 26),
      ear: B(px - 54, 14),
      wing: B(px - 8, 10),
      basin: B(x, 13),
      lip: B(x, p.lip * 0.75),
      mouth: cap(1 - (px / p.lip) ** 3),
      glint: B(x, 11),
      glabella: B(x, 17),
      cool: B(px - 51, 21),
      bridge: B(eye + 10, 8),
      hinge: B(eye - 8, 12)
    };
  });
  const rows = Array.from({ length: size }, (_, i) => {
    const y = ((i + 0.5) / size - 0.5) * 260;
    return {
      y,
      shadow: B(y - 6, 6),
      lip: B(y - p.lipY, 6 * p.full),
      mouth: B((y - p.lipY) / p.full, 5.31),
      freckles: B(y + 19, 9.7),
      lid: B(y - 7, 6.85),
      lower: B(y + 5, 2.8),
      corner: B(y - 4, 8),
      curtain: B(y - 48, 25),
      ear: B(y - 25, 42),
      glint: B(y - p.lipY + 4.74, 1.32),
      brow: B(y - 16.6, 4.15),
      line: B(y + 4.1, 1.38),
      orbit: B(y + 7, 6),
      wing: B(y + 31, 8),
      basin: B(y - p.lipY + 10.6, 3.3),
      under: B(y + 1.94, 2.9),
      glabella: B(y - 19, 12),
      cool: B(y + 49, 16),
      bridge: B(y + 8, 6)
    };
  });
  const pigment = field(size, (u, v, i, j) => {
    const col = columns[i],
      row = rows[j],
      { x, px, eye } = col,
      { y } = row;
    if (Math.abs(x) >= 86 || y < -102 || y > 106) return [1, 1, 1];
    const cheek = col.cheek * B(y + 21 - (p.cheekRise ?? 0) - 0.24 * (Math.abs(x) - 40), 16);
    const age = p.id === 3;
    // Blue-grey beard shadow follows the mandible and breaks up around the lips.
    const stubble = age ? cap((-y - 63 + 0.52 * px) / 19) * cap((84 - px) / 25) * cap((y + 107) / 16) : 0;
    const whisker = age ? B(px - 12, 11) * B(y - p.lipY - 9, 4.2) : 0;
    const beard = (stubble + 0.55 * whisker) * (0.28 + 0.72 * hash(Math.floor(x * 2.15), Math.floor(y * 3.3)));
    const line = x + 38 + (y - 17) * 0.28 + 0.28 * Math.sin(y * 0.53);
    const scar = age ? B(line, 0.68 + 0.39 * B(y - 14, 4)) * B(y - 14, 16) : 0;
    const mole = p.id === 0 ? B(x - 43, 1.2) * B(y + 10, 1.14) : p.id === 2 ? B(x + 25, 1.14) * B(y + 45, 1.2) : 0;
    const brow = p.id === 1 ? B(x, 1.4) * B(y - 29, 3.8) : 0;
    const shadow = col.lid * row.shadow;
    const inLip = row.mouth * col.mouth;
    const lines = 0.069 * inLip * Math.sin(2.83 * x - (0.17 * (y - p.lipY) * x) / 5 + Math.sin(4 * x));
    const freckles = (flecks(x - 5, y + 6, 4.2) + 0.49 * flecks(x + 9, y + 16, 2.96)) * row.freckles * col.freckles;
    const speck = hash(Math.floor(x * 4.1), Math.floor(y * 4.35)) - 0.5;
    const tone = 0.057 * (fog(x * 0.47, y * 0.47) - 0.5) + 0.061 * speck + 0.043 * (fog(x * 0.107, y * 0.12) - 0.5);
    const lids = col.lid * row.lid + 0.29 * col.lower * row.lower + 0.33 * col.corner * row.corner;
    const curtain = 0.21 * row.curtain * (0.54 + 0.46 * col.temple) + 0.162 * col.ear * row.ear;
    const lipGlints = 0.31 * row.glint * col.glint * Math.pow(fog(x * 1.51, y * 0.57), 3);
    const face =
      1 -
      (p.male ? 0.36 : 0.32) * freckles -
      (p.male ? 0.16 : 0.15) * lids -
      (p.male ? 0.155 : 0.18) * col.shadow * row.brow -
      curtain;

    const wash =
      face +
      0.89 * tone +
      lipGlints -
      0.65 * mole -
      0.148 * beard -
      (p.male ? 0.055 : 0.076) * shadow +
      lines -
      0.07 * col.line * row.line;
    const fade = age ? cap((y + 96) / 16) * cap((76 - px) / 22) : cap((y + 100) / 27) * cap((86 - px) / 23);
    const orbit = col.lid * row.orbit;
    // Soft cavities on either side of the nasal wings and below the vermilion.
    const nx = px / (1 + ((p.alaScale ?? 1) - 1) * B(y + 31, 12));
    const ny = y - (p.tipLift ?? 0) * B(nx, 11.8) * B(y + 30, 11);
    const notch = B(nx - (p.male ? 9.1 : 7.9), 2.81) * B(ny + 35.67 + 0.29 * (nx - 8), 1.09);
    const alar = B(nx - 14 + 0.16 * (ny + 30), 2.81) * B(ny + 32, 4.45);
    const basin = 0.046 * col.basin * row.basin;
    const cornerShadow = col.under * row.under;
    const under = 0.28 * notch + 0.072 * alar + basin + 0.058 * cornerShadow;
    const vascular = 0.88 + 0.24 * fog(x * 0.16, y * 0.18) + 0.09 * (fog(0.47 * x, 0.23 * y) - 0.5);
    const warmth = vascular * ((age ? 0.098 : 0.147) * cheek + 0.11 * col.wing * row.wing + 0.062 * orbit);
    const lip = col.lip * row.lip;
    const beardLine = p.male ? 0.035 * B(px - 25, 21) * B(y + 61 - 0.36 * px, 17) : 0;
    const hinge = col.hinge * B(y + 7 - 0.012 * eye * eye - 0.08 * eye, 1.64);
    const glabella = col.glabella * row.glabella;
    const cool = 0.093 * col.cool * row.cool + 0.052 * col.bridge * row.bridge;
    return [
      wash * (1 - under - 0.62 * cool - 0.069 * hinge - beardLine - 0.03 * glabella - 0.09 * lip) +
        0.059 * scar -
        0.33 * brow,
      wash *
        (1 -
          under -
          warmth -
          0.099 * hinge -
          0.076 * lip -
          (p.male ? 0.041 : 0.124) * shadow -
          0.079 * lids -
          0.07 * freckles -
          0.333 * scar -
          0.91 * brow),
      wash *
        (1 -
          under -
          0.31 * warmth -
          0.085 * hinge -
          0.032 * lip -
          0.047 * shadow -
          0.033 * lids -
          0.059 * freckles -
          0.198 * scar -
          0.95 * brow) +
        0.069 * beard +
        0.61 * cool
    ].map(c => 1 + (c - 1) * fade);
  });
  const detail = scale >= 0.99 ? { normalMap: epidermis(p, 1024, hash, fog, B, cap) } : {};
  return {
    thicknessMap,
    faceShadowMap,
    metallicRoughnessMap,
    threads,
    strandMap,
    weave,
    sparkle,
    eyeMap,
    pigment,
    ...detail
  };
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
    rim: 0.64,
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
    const use = m.materialUse ?? legacyMaterialUse(role, m, p.skin);
    if (use === 'skin') {
      const face = role === 'face';
      made = createSkinMaterial3D({
        ...b,
        ...shared,
        roughness: face ? (p.male ? 0.625 : 0.6) : 0.76,
        scatterDistance: face ? 0.0054 : 0.0037,
        shadowColor: [0.96, 0.813, 0.875],
        contour: 0.34,
        rim: 0.47,
        thickness: face ? 0.032 : role === 'ears' ? 0.0066 : 0.028,
        curvature: face ? 204 : 26,
        ...(face
          ? {
              map: pigment,
              normalMap: images.normalMap,
              normalScale: 1.42,
              thicknessMap,
              faceShadowMap,
              metallicRoughnessMap,
              faceShadow: 0.105
            }
          : {})
      });
    } else if (use === 'hair') {
      made = createHairMaterial3D({
        ...b,
        ...shared,
        map: threads,
        strandMap,
        ...hairFinish
      });
    } else if (use === 'eye') {
      made = createEyeMaterial3D({
        ...b,
        ...shared,
        map: eyeMap,
        emissiveMap: sparkle,
        emissive: 0xf9fcff,
        emissiveIntensity: 1.05,
        irisRadius: p.iris / 36,
        catchlight: 0.26,
        corneaBulge: 0.38,
        corneaRoughness: 0.145,
        limbus: 0.48,
        lidShadow: 0.5,
        irisDepth: 0.24,
        caustic: 0.53
      });
    } else if (use === 'silk')
      return createSilkMaterial3D({ ...b, map: weave, stylization: 0.15, luster: 0.12, sheen: 0.08, roughness: 0.66 });
    else return createStandardMaterial3D(b);
    materials.push(made);
    return made;
  };
}
