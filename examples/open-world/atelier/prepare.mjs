// SPDX-License-Identifier: Apache-2.0
// Deterministic CPU job. Both the inline worker and the host fallback call the same generator.
import { weave } from '../wardrobe.mjs';
import { compile, normals } from './batch.mjs';
import { design, features, ears } from './sculpt.mjs';
import { makeIdentity, shapeFace } from './identity.mjs';
import { sew } from './dress.mjs';
import { atelierRows, prepareAtelierBody } from '../kit/figure.mjs';
import { fitBodyShape } from './body.mjs';
import { hair } from './hair.mjs';
import { robes } from './robes.mjs';
import { patterns } from './looks.mjs';

// Thread count and relief are expressed on a periodic woven tile.
function weaveTile(id, n) {
  const data = new Uint8Array(n * n * 4);
  const { sin, cos, sqrt, abs, exp, PI } = Math;
  const edge = t => exp(-t * t);
  let j = 0;
  for (let b = 0; b < n; b++)
    for (let a = 0; a < n; a++) {
      const u = (a + 0.5) / n,
        v = (b + 0.5) / n;
      const x = u * 2 * PI,
        y = v * 16 * PI;
      if (v < 0.305) {
        // Silk facing with linked clouds, paired seed pearls and a narrow
        // selvedge. Use a band in the existing tile, no second material.
        const t = (v - 0.03) / 0.24,
          band = abs(t - 0.5);
        const shell = [0x37756a, 0x932b41, 0x76919f, 0x323e4a][id];
        const shade = [0x123e38, 0x55182d, 0x253546, 0x581d1b][id];
        const gold = id === 2 ? 0xdce3d7 : 0xe8c784;
        const pat = 0.515 + 0.172 * sin(x) + 0.042 * sin(2 * x);
        const vein = edge((t - pat) * 42) + 0.55 * edge((t - pat - 0.054) * 66);
        const rx = (abs(u - 0.5) - 0.25) * 3,
          ry = (t - 0.5) * 1.45 + (u < 0.5 ? 0.152 : -0.152);
        const curl = edge((sqrt(rx * rx + ry * ry) - 0.145) * 39);
        const stone = edge((rx * rx + ry * ry) * 390);
        const scallop = edge((t - 0.79 - 0.066 * cos(2 * x)) * 69);
        const trim = edge((t - 0.15) * 68) + edge((t - 0.88) * 86) + 0.56 * edge((t - 0.08) * 96);
        const tracer = Math.min(1, trim + 0.82 * vein + 0.51 * scallop + 0.78 * curl + 0.95 * stone);
        const base = Math.min(1, Math.max(0, (band - 0.34) * 8));
        const weave = 0.96 + 0.04 * sin(53 * x + 7 * y);
        for (const bit of [16, 8, 0]) {
          const c = val => (((val >> bit) & 255) / 255) ** 2.2;
          const ink = c(shade) * (1 - base) + c(shell) * base;
          data[j++] = Math.round(255 * weave * (ink * (1 - tracer) + c(gold) * tracer));
        }
        data[j++] = 255;
        continue;
      }
      const field = cos(x) * cos(y);
      const knot = cos(2 * x) * cos(2 * y);
      const reed = sin(4 * x + sin(2 * y)) * sin(4 * y + sin(2 * x));
      const wave = cos(4 * y + 0.85 * cos(2 * x)) + 0.36 * cos(4 * x);
      const tracery = [
        0.13 * edge((field - 0.42 + 0.135 * reed) * 18) +
          0.107 * edge((field - 0.58 + 0.115 * reed) * 16) +
          0.075 * reed,
        0.09 * edge((knot - 0.21) * 11) + 0.108 * edge((field - 0.43 + 0.118 * reed) * 16) + 0.067 * reed,
        0.126 * edge(wave * 6) + 0.114 * edge((wave - 0.34) * 7) + 0.065 * knot,
        0.12 * edge((abs(cos(x)) + abs(cos(y)) - 1.03) * 20) + 0.064 * knot + 0.041 * reed
      ][id];
      const grain = 0.019 * cos(x * 61 + y * 21) * cos(y * 42) + 0.018 * sin(88 * x + sin(2 * y));
      const base = 0.847 + grain + 0.043 * field + tracery;
      for (const s of [1, 0.994, 0.987]) data[j++] = Math.round(255 * Math.min(1, base * s));
      data[j++] = 255;
    }
  return { data, width: n, height: n };
}
export function prepareWeave(id, size) {
  // Ground, lining, ribbon and gilt thread, coordinated with each collar.
  const palette = [
    [0x2d625e, 0x143633, 0x6d9c84, 0xdabc85],
    [0x772237, 0x3c1a2a, 0x9e3d43, 0xe2b26d],
    [0x344d69, 0x172b3a, 0x668990, 0xdac696],
    [0x372630, 0x1f1a26, 0x802c2c, 0xc39465]
  ];
  return weave(palette[id], size);
}

export function preparePortrait(
  input,
  quality = 'hero',
  { prepareBody = false, prepareOutfit = false, powerOfTwo = false } = {}
) {
  if (typeof prepareOutfit !== 'boolean') throw new TypeError('Expected boolean prepareOutfit option');
  if (typeof powerOfTwo !== 'boolean' || typeof prepareBody !== 'boolean')
    throw new TypeError('Expected boolean powerOfTwo and prepareBody options');
  const recipe = makeIdentity(input),
    p = shapeFace(design(recipe.id), recipe.face);
  if (!['hero', 'play'].includes(quality)) throw RangeError('Unknown portrait quality');
  p.longCoat = true;
  // Additional front ease begins above the former two adult study values.
  // It is local to the shaped panels, never the whole rib cage.
  p.frontEase =
    recipe.id < 2 ? Math.min(1.46, Math.max(0, (recipe.shape.chest - (recipe.id === 0 ? 1 : 1.04)) / 0.12)) : 0;
  const reduced = quality === 'play';
  const collar = compile(g => robes(g, p), [], p.chin, reduced);
  // The seated neck rings finish inside the garment. Only the buried
  // portion of the insert is inset, below the last free section of the neck.
  // Keep the skull top at the authored height. Allow exceptionally tall or
  // short builds to depart from the adult study rather than distort a head.
  const heads = p.male ? 7.88 : 7.61;
  const headScale = Math.max(0.95, Math.min(1.09, (recipe.shape.height * 1000) / (heads * (p.chin + p.h))));
  const eyeDrop = p.h * headScale - 116;
  const neck = p.neck;
  p.neck = (angle, depth) => {
    const pt = neck(angle, depth);
    const f = Math.min(1, Math.max(0, (depth - 145) / 36));
    pt[1] -= f * f * (3 - 2 * f) * 14;
    // Seat only the free neck rings in the unscaled collar. Nothing above
    // the under-chin section changes, even at the height slider limits.
    const t = Math.min(1, (depth - 116) / 54);
    const join = t * t * (3 - 2 * t);
    pt[0] += join * (pt[0] / headScale - pt[0]);
    pt[1] += join * ((pt[1] + 6 + eyeDrop) / headScale - pt[1] - 6);
    pt[2] += join * (pt[2] / headScale - pt[2]);
    return pt;
  };
  const form = fitBodyShape(recipe.shape, { tailored: true });
  // Follow the same torso measurements as the sleeves. Keep the neck seam fixed.
  if (form.map)
    for (const { data } of collar.meshes) {
      const v = data.positions;
      for (let i = 0; i < v.length; i += 3) {
        const y = v[i + 1];
        if (y >= -174) continue;
        const t = Math.min(1, (-y - 174) / 85),
          f = t * t * (3 - 2 * t);
        const x = v[i] / 1000,
          z = v[i + 2] / 1000,
          base = 1.709 + y / 1000;
        const [u, h, d] = form.map('trunk', [x, base, z]);
        v[i] += f * (1000 * u - v[i]);
        v[i + 1] += f * ((h - form.measurements.height + 0.116) * 1000 - y);
        v[i + 2] += f * (1000 * d - v[i + 2]);
      }
      data.normals = normals(v, data.indices, false);
    }
  const face = compile(
    (g, s) => features(g, p, s, !Object.keys(s).length),
    ['blink', 'smile', 'jaw', 'round', 'brow'],
    p.chin,
    reduced
  );
  const ornaments = compile(g => ears(g, p), [], p.chin, reduced),
    locks = compile(g => hair(g, p), [], p.chin, reduced);
  const body = prepareBody ? prepareAtelierBody(recipe.shape) : undefined;
  let garment;
  if (body && prepareOutfit) {
    const rows = atelierRows(form.map);
    const joints = rows.map(({ name, parent, at }) => ({
      name,
      position: at.map((x, i) => Math.fround(x - (rows[parent]?.at[i] ?? 0)))
    }));
    const torso = collar.meshes.find(({ data: { positions: v } }) => {
      let low = false,
        back = false;
      for (let i = 0; i < v.length; i += 3) {
        low ||= v[i + 1] < -450;
        back ||= v[i + 2] < -100;
        if (low && back) return true;
      }
      return false;
    });
    garment = sew(recipe, form.measurements, joints, torso?.data.positions, body.parts.coat);
  }
  return {
    recipe,
    quality,
    headScale,
    eyeDrop,
    ...(powerOfTwo ? { powerOfTwo } : {}),
    ...(body ? { body } : {}),
    ...(garment ? { garment } : {}),
    ...(prepareOutfit ? { outfitMap: prepareWeave(recipe.id, powerOfTwo ? (reduced ? 512 : 1024) : 768) } : {}),
    clothTile: weaveTile(recipe.id, reduced ? 128 : 256),
    collar,
    face,
    ornaments,
    locks,
    images: patterns(p, reduced ? 0.375 : 1, powerOfTwo ? quality : undefined)
  };
}

export function buffers(job) {
  const buffers = new Set();
  function visit(v) {
    if (v === null || typeof v !== 'object') return;
    if (ArrayBuffer.isView(v)) buffers.add(v.buffer);
    else for (const x of Object.values(v)) visit(x);
  }
  visit(job);
  return Array.from(buffers);
}
