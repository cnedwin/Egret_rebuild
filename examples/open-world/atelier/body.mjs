// SPDX-License-Identifier: Apache-2.0
// Dimensions of the adult study figure. Height in metres excludes hair, boots and head ornaments.
const limits = {
  height: [1.825, 1.48, 2.08],
  shoulders: [1, 0.82, 1.22],
  chest: [1, 0.8, 1.28],
  waist: [1, 0.76, 1.3],
  lumbar: [0, -1, 1],
  hips: [1, 0.82, 1.22],
  legs: [1, 0.9, 1.1],
  build: [1, 0.8, 1.25]
};

export function resolveBodyShape(shape = {}) {
  if (
    !shape ||
    typeof shape !== 'object' ||
    Array.isArray(shape) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(shape))
  ) {
    throw new TypeError('Expected a body shape record');
  }
  for (const name of Object.keys(shape)) {
    if (!Object.hasOwn(limits, name)) throw new TypeError('Unknown body dimension: ' + name);
  }
  const out = {};
  for (const [name, [fallback, min, max]] of Object.entries(limits)) {
    const v = Object.hasOwn(shape, name) ? shape[name] : fallback;
    if (!Number.isFinite(v) || v < min || v > max) throw new RangeError(name + ' outside ' + min + ' to ' + max);
    // Keep the original shape contract when a signed lumbar offset isn't supplied.
    if (name !== 'lumbar' || v !== 0) out[name] = v;
  }
  return Object.freeze(out);
}

function blend(low, high, value) {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}
const mix = (a, b, t) => a + (b - a) * t;

// This map runs only at construction, first on the bind pose, then on the same
// rest-space sampling curves for skin, trousers, sleeves, coat and shoes.
export function fitBodyShape(shape, { tailored = false } = {}) {
  const recipe = resolveBodyShape(shape);
  const { height, shoulders, chest, waist, hips, legs, build } = recipe;
  const lift = height - 1.825;
  const strideScale = (1 + lift / 1.49) * legs;
  const hipY = 0.09 + 0.89 * strideScale;
  // The portrait reaches a higher shoulder than the stock stress-test rig.
  // Move the arm chain as a unit. Avoid rescaling the hands or the skull.
  const rise = tailored ? 0.03 : 0;
  const shoulderY = 1.44 + lift + rise;
  const trunk = (1.44 + lift - hipY) / 0.46;
  const shoulderWidth = 0.36 * shoulders;
  const measurements = Object.freeze({
    height,
    headY: 1.6 + lift,
    hipY,
    shoulderY,
    shoulderWidth,
    tailored,
    ankleY: 0.09,
    strideScale
  });
  const base = Object.entries(limits).every(([key, [v]]) => (recipe[key] ?? (key === 'lumbar' ? 0 : undefined)) === v);
  if (base && !tailored) return { recipe, measurements, map: null };

  const armScale = 1 + (0.64 * lift) / 1.825;
  const clearance = Math.max(0, 0.166 * hips * build - 0.181);
  const armOffset = 0.18 * (shoulders - 1);
  const breadth = 1 + 0.53 * (build - 1);
  const pelvis = hips * breadth;
  const middle = waist * breadth;
  const chestWidth = (1 + 0.34 * (chest - 1)) * breadth;
  const chestDepth = chest * (1 + 0.49 * (build - 1));
  // Keep the head, grip and sole rigid. Changing leg length redistributes the
  // same standing height between ankle-to-hip and hip-to-shoulder spans.
  function map(part, [x, y, z], side) {
    if (part === 'head') return [x, y + lift, z];
    const s = side === 'L' ? 1 : -1;
    if (part === 'arm') {
      const down = blend(0.91, 1.44, y);
      const offset = mix(Math.max(armOffset, clearance), armOffset, down);
      const radius = 1 + (build - 1) * blend(0.91, 1.2, y) * 0.82;
      const center = 0.3 - 0.12 * Math.max(0, Math.min(1, (y - 0.91) / 0.53));
      return [
        s * (center + offset) + (x - s * center) * radius,
        y + lift + rise + (Math.max(0.91, y) - 1.44) * (armScale - 1),
        z * radius
      ];
    }
    const up =
      y <= 0.09 ? y : y <= 0.98 ? 0.09 + (y - 0.09) * strideScale : y <= 1.44 ? hipY + (y - 0.98) * trunk : y + lift;
    if (part === 'leg') {
      const high = blend(0.09, 0.93, y);
      const radius = 1 + (build - 1) * blend(0.12, 0.66, y) * 0.74;
      const center = mix(0.11, 0.095, high);
      return [x + s * center * (pelvis - 1) * (0.4 + 0.6 * high) + (x - s * center) * (radius - 1), up, z * radius];
    }
    const lower = mix(1, pelvis, blend(0.35, 0.9, y));
    const belt = mix(lower, middle, blend(0.95, 1.09, y));
    const front = blend(1.09, 1.28, y);
    const high = blend(1.29, 1.44, y);
    const collar = blend(1.44, 1.51, y);
    const wide = mix(mix(belt, chestWidth, front), shoulders, high);
    const deep = mix(mix(belt, mix(breadth, chestDepth, blend(-0.01, 0.09, z)), front), breadth, high);
    const cap = rise * blend(1.33, 1.44, y) * (1 - blend(1.44, 1.54, y));
    // Local back-waist hollow above the belt. At and below the pelvis, the
    // original attachment points, leg and side seams retain their coordinates.
    const pad = (recipe.lumbar ?? 0) * blend(0.014, 0.081, -z) * blend(1.118, 1.204, y) * (1 - blend(1.21, 1.367, y));
    const depth = pad * (0.013 + 0.006 * Math.exp(-(((Math.abs(x) - 0.049) / 0.033) ** 2)));
    return [x * mix(wide, 1, collar), up + cap, z * mix(deep, 1, collar) + depth];
  }
  return { recipe, measurements, map };
}
