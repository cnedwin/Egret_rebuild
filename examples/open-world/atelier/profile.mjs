// SPDX-License-Identifier: Apache-2.0
// The sample wardrobe uses four adult silhouettes. These ranges are an art direction choice.
import { castFromStudy, castIdentity, studyIdentity } from './identity.mjs';
import { fitBodyShape } from './body.mjs';
import { profiles } from './sculpt.mjs';
const dims = ['height', 'shoulders', 'chest', 'waist', 'hips', 'legs', 'build'];
const tables = [
  [
    [1.58, 1.77],
    [0.88, 0.99],
    [0.94, 1.18],
    [0.86, 0.97],
    [0.96, 1.06],
    [0.99, 1.05],
    [0.9, 1.04]
  ],
  [
    [1.6, 1.8],
    [0.87, 0.98],
    [0.98, 1.22],
    [0.87, 1.0],
    [1, 1.13],
    [0.98, 1.04],
    [0.89, 1.04]
  ],
  [
    [1.68, 1.93],
    [0.98, 1.1],
    [0.95, 1.08],
    [0.9, 1.04],
    [0.94, 1.06],
    [0.99, 1.05],
    [0.92, 1.08]
  ],
  [
    [1.7, 1.98],
    [1.06, 1.2],
    [1.05, 1.2],
    [0.94, 1.1],
    [0.96, 1.09],
    [0.96, 1.04],
    [1, 1.19]
  ]
];
export const bounds = tables.map((values, index) =>
  Object.fromEntries(dims.map((key, i) => [key, [values[i][0], studyIdentity(index).shape[key], values[i][1]]]))
);
// Ratio of joint span to height, then two ratios of normalized workshop controls, not anatomical measurements.
export const ratios = [
  { span: [0.181, 0.213], shoulderDialToHipDial: [0.8, 1.015], waistDialToHipDial: [0.805, 0.968], heads: [7.5, 7.75] },
  { span: [0.197, 0.237], shoulderDialToHipDial: [0.99, 1.225], waistDialToHipDial: [0.88, 1.065], heads: [7.75, 8] }
];
const clip = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// The jaw is smoothed before tessellation. Both detail levels keep the
// centre meridian, but its neutral tip can sit above the design landmark.
// Reserve one millimetre when casting without a mesh. Check a fitted head
// against its own rest vertices, including any hand-authored chin edits.
const ceiling = (p, limit) => ((p.h + p.chin - 1) * 1.09 * limit) / 1000;
const skulls = new WeakMap();
export function skullSpan(actor) {
  const head = actor?.head;
  if (!head) return;
  if (skulls.has(head)) return skulls.get(head);
  const skin = head.poses.find(({ mesh, keys }) => keys.includes('jaw') && mesh.geometry.getAttribute('joints'));
  const positions = skin.mesh.geometry.getAttribute('position').data;
  let top = -Infinity,
    tip = Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1];
    top = Math.max(top, y);
    if (y > -135 && Math.abs(positions[i]) < 19 && positions[i + 2] > 57) tip = Math.min(tip, y);
  }
  if (!(top > tip)) throw Error('Missing atelier chin section');
  skulls.set(head, top - tip);
  return top - tip;
}
export function inspect(shape, id, skull) {
  const p = profiles[id],
    height = shape.height;
  const { measurements: m } = fitBodyShape(shape, { tailored: true });
  const c = ratios[Number(id > 1)];
  const headScale = clip((height * 1000) / ((p.chin + p.h) * (id < 2 ? 7.61 : 7.88)), 0.95, 1.09);
  const checks = {
    span: m.shoulderWidth / height,
    shoulderDialToHipDial: shape.shoulders / shape.hips,
    waistDialToHipDial: shape.waist / shape.hips,
    heads: (height * 1000) / ((skull ?? p.h + p.chin) * headScale)
  };
  const bad = [];
  for (const [name, [low, , high]] of Object.entries(bounds[id]))
    if (!(shape[name] >= low && shape[name] <= high)) bad.push(name);
  for (const [name, [low, high]] of Object.entries(c))
    if (!(checks[name] >= low && checks[name] <= high)) bad.push(name);
  if (skull == null && height > ceiling(p, c.heads[1]) && !bad.includes('heads')) bad.push('heads');
  return { checks, bad };
}
export function choose(seed, index, id, family, height, options) {
  if (
    !['female', 'male'].includes(family) ||
    !Number.isInteger(id) ||
    id < 0 ||
    id > 3 ||
    (family === 'female') !== id < 2
  )
    throw RangeError('Choose a matching adult atelier study');
  const band = bounds[id];
  const draw = castIdentity(seed, index),
    axis = draw.shape;
  const bias = (v, L, M, H) => M + v * (v < 0 ? M - L : H - M);
  const mass = (axis.build - 1) / 0.11;
  const body = studyIdentity(id).shape;
  const rule = ratios[Number(id > 1)];
  // The authored stature interval must also fit the portrait's head scale.
  // Only remap previously impossible auto draws. Never rewrite an explicit height.
  const p = profiles[id],
    unit = (p.h + p.chin) / 1000;
  const lo = Math.max(band.height[0], Math.ceil(unit * 0.95 * rule.heads[0] * 10000) / 10000);
  const hi = Math.min(band.height[2], Math.floor(ceiling(p, rule.heads[1]) * 10000) / 10000);
  const u = clip((axis.height - studyIdentity(draw.id).shape.height) / 0.1, -1, 1);
  const raw = bias(u, ...band.height);
  const h = height ?? (raw < lo || raw > hi ? clip(bias(u, lo, band.height[1], hi), lo, hi) : raw);
  if (!Number.isFinite(h) || h < lo || h > hi) throw RangeError('Height requires an explicit custom recipe');
  // Intersect the control ranges before sampling, so an extreme stature cannot
  // reset every dial just to satisfy one coupled condition.
  const shoulderLo = Math.max(band.shoulders[0], (rule.span[0] * h) / 0.36 + 0.0001);
  const shoulderHi = Math.min(band.shoulders[2], (rule.span[1] * h) / 0.36 - 0.0001);
  const [shMin, shMax] = rule.shoulderDialToHipDial,
    [waMin, waMax] = rule.waistDialToHipDial;
  const sample = (k, min = band[k][0], max = band[k][2], center = body[k]) => {
    const lo = Math.ceil(min * 10000) / 10000,
      hi = Math.floor(max * 10000) / 10000;
    if (lo > hi) throw Error('Empty interval for ' + k);
    const u = (axis[k] - 1) / (k === 'legs' ? 0.06 : 0.11);
    const t = k === 'legs' || k === 'build' ? u : 0.7 * u + 0.3 * mass;
    const mid = clip(center, lo + 0.12 * (hi - lo), hi - 0.12 * (hi - lo));
    return +bias(clip(t, -1, 1), lo, mid, hi).toFixed(4);
  };
  const hips = sample(
    'hips',
    Math.max(band.hips[0], shoulderLo / shMax + 0.0005, band.waist[0] / waMax + 0.0005),
    Math.min(band.hips[2], shoulderHi / shMin - 0.0005, band.waist[2] / waMin - 0.0005)
  );
  const shoulders = sample(
    'shoulders',
    Math.max(shoulderLo, shMin * hips + 0.0001),
    Math.min(shoulderHi, shMax * hips - 0.0001),
    body.shoulders * (0.35 + (0.65 * h) / body.height)
  );
  const waist = sample(
    'waist',
    Math.max(band.waist[0], waMin * hips + 0.0001),
    Math.min(band.waist[2], waMax * hips - 0.0001)
  );
  const s = { height: h, hips, shoulders, waist, chest: sample('chest'), legs: sample('legs'), build: sample('build') };
  if (inspect(s, id).bad.length) throw Error('Unapproved combination');
  return { recipe: castFromStudy(seed, index, id, s, options) };
}

// Constrain a single dial to the connected interval that still fits this recipe.
// Manual overrides and imported recipes are kept verbatim.
export function rangeFor(recipe, key, skull) {
  const { id, shape } = recipe,
    start = shape[key];
  if (key === 'lumbar') return [-1, 1];
  const [lo, , hi] = bounds[id][key];
  const fits = v => inspect({ ...shape, [key]: v }, id, skull).bad.length === 0;
  if (!fits(start)) return null;
  function edge(outside) {
    if (fits(outside)) return outside;
    let inside = start;
    for (let i = 0; i < 16; i++) {
      const next = (inside + outside) * 0.5;
      if (fits(next)) inside = next;
      else outside = next;
    }
    return inside;
  }
  return [Math.ceil((edge(lo) - 1e-10) * 1e4) / 1e4, Math.floor((edge(hi) + 1e-10) * 1e4) / 1e4];
}
