// SPDX-License-Identifier: Apache-2.0
// Half a kilometre of land for the ground example: a river bed, meadows, terraces and a cliff, as one height formula,
// and the rules that say where each of the twelve ground materials lies on it.
const fract = value => value - Math.floor(value);
const hash = (x, z) => fract(Math.sin(x * 127.1 + z * 311.7) * 43758.5453);
function noise(x, z) {
  const ix = Math.floor(x),
    iz = Math.floor(z),
    fx = x - ix,
    fz = z - iz,
    sx = fx * fx * (3 - 2 * fx),
    sz = fz * fz * (3 - 2 * fz);
  const near = hash(ix, iz) * (1 - sx) + hash(ix + 1, iz) * sx,
    far = hash(ix, iz + 1) * (1 - sx) + hash(ix + 1, iz + 1) * sx;
  return near * (1 - sz) + far * sz;
}
const fbm = (x, z) => noise(x, z) * 0.55 + noise(x * 2.1, z * 2.1) * 0.27 + noise(x * 4.3, z * 4.3) * 0.18;
/** Smoothly from 0 at `low` to 1 at `high`. */
export const ease = (low, high, value) => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

/** Where the river runs: its middle in x for a z. */
export const river = z => Math.sin(z * 0.012) * 60 + Math.sin(z * 0.031 + 1) * 14;

/** Height in metres at a point of the land, which is centred on 0, 0. */
export function land(x, z) {
  const hills = fbm(x * 0.008 + 5, z * 0.008 + 9),
    bumps = fbm(x * 0.05, z * 0.05);
  let height = hills * 46 - 12 + bumps * 1.6;
  // One long wall of rock across the north, broken by the river.
  const wall = -120 + 26 * Math.sin(x * 0.013) + (fbm(x * 0.03, 3) - 0.5) * 40;
  height += 34 * ease(9, -9, z - wall) + 9 * ease(4, -4, z - wall - 26 - 10 * bumps);
  const across = Math.abs(x - river(z));
  const bank = ease(9, 62, across);
  return height * bank + (0.4 + bumps * 1.1) * (1 - bank);
}

/** A trodden path from south to north, 0 to 1. */
const path = (x, z) => ease(2.6, 1.3, Math.abs(x + 70 - Math.sin(z * 0.02) * 24 - Math.sin(z * 0.07) * 4));

/** One rule for each ground material, in the order of `GROUND_LAYERS`. */
export const RULES = [
  {},
  { patches: { size: 34, amount: 0.5 }, strength: 0.56 },
  { slope: [0, 0.2], height: [4, 60], patches: { size: 27, amount: 0.68 }, strength: 0.58 },
  { slope: [0.04, 0.3], patches: { size: 15, amount: 0.6 }, strength: 0.7 },
  // Bare soil: a path, and torn places on slopes.
  {
    mask: (x, z, height, slope) =>
      Math.max(path(x, z), ease(0.06, 0.12, slope) * ease(0.45, 0.6, noise(x * 0.12, z * 0.12)))
  },
  { height: [-20, 1.1], heightFade: 0.5, patches: { size: 30, amount: 0.5 } },
  { height: [-20, 2.4], heightFade: 0.9, patches: { size: 22, amount: 0.5 } },
  { height: [-20, 1.7], heightFade: 0.5, patches: { size: 12, amount: 0.55 } },
  { height: [-20, 0.95], heightFade: 0.25, patches: { size: 7, amount: 0.42 } },
  { slope: [0.24, 1], slopeFade: 0.07 },
  { slope: [0.42, 1], slopeFade: 0.08 },
  { slope: [0.15, 0.3], slopeFade: 0.05, height: [10, 80], heightFade: 4, patches: { size: 11, amount: 0.5 } }
];
