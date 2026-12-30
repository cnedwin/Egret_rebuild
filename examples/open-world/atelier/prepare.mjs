// SPDX-License-Identifier: Apache-2.0
// Deterministic CPU job. Both the inline worker and the host fallback call the same generator.
import { compile, normals } from './batch.mjs';
import { design, features, ears } from './sculpt.mjs';
import { makeIdentity, shapeFace } from './identity.mjs';
import { prepareAtelierBody } from '../kit/figure.mjs';
import { fitBodyShape } from './body.mjs';
import { hair } from './hair.mjs';
import { robes } from './robes.mjs';
import { patterns } from './looks.mjs';

export function preparePortrait(input, quality = 'hero', { prepareBody = false, powerOfTwo = false } = {}) {
  if (typeof powerOfTwo !== 'boolean' || typeof prepareBody !== 'boolean')
    throw new TypeError('Expected boolean powerOfTwo and prepareBody options');
  const recipe = makeIdentity(input),
    p = shapeFace(design(recipe.id), recipe.face);
  if (!['hero', 'play'].includes(quality)) throw RangeError('Unknown portrait quality');
  p.longCoat = true;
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
  const face = compile((g, s) => features(g, p, s), ['blink', 'smile', 'jaw', 'round', 'brow'], p.chin, reduced);
  const ornaments = compile(g => ears(g, p), [], p.chin, reduced),
    locks = compile(g => hair(g, p), [], p.chin, reduced);
  return {
    recipe,
    quality,
    headScale,
    eyeDrop,
    ...(powerOfTwo ? { powerOfTwo } : {}),
    ...(prepareBody ? { body: prepareAtelierBody(recipe.shape) } : {}),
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
