// SPDX-License-Identifier: Apache-2.0
// The climbing and prone poses gather the loose pleats above the boots.
// Work in pelvis space so transport of the actor never drags the cloth.
const widths = [0, 0.183, 0.202, 0.244, 0.286],
  depths = [0, 0.153, 0.167, 0.186, 0.207];
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const point = (root, bone) => root.worldToLocal([0, 0, 0], bone.getWorldPosition());
export function traverseCloth(coat, b, leg, profile, longFront, W, kind, t, transition = false) {
  if (kind !== 'crawl' && kind !== 'climb') return;
  const climb = kind === 'climb',
    slender = profile === 'slender',
    short = !slender && !longFront;
  const length = slender ? (longFront ? 0.51 : 0.29) : longFront ? 0.47 : 0.07;
  const split = slender ? (longFront ? 0.008 : 0.053) : longFront ? 0.002 : 0.105;
  const fall = ((0.022 + 0.33 * leg) * length) / 0.515;
  const train = slender ? (longFront ? 0.222 : 0.187) : 0;
  const L = point(b.hips, b.shinL),
    R = point(b.hips, b.shinR);
  const l = point(b.hips, b.footL),
    r = point(b.hips, b.footR);
  // The hips roll down during the quarter-second blend. Open the folds
  // ahead of the knee, then use only the space left above the floor.
  const settle = climb ? 0 : 1 - smooth((t - 0.165) / 0.065);
  const gap = climb ? 0 : smooth((b.hips.position[1] - 0.216) / 0.029);
  let dx = 0,
    dy = 0,
    dz = 0;
  for (let k = 0; k < coat.length; k++) {
    const { n, i, bind, side } = coat[k];
    n.setQuaternion(0, 0, 0, 1);
    if (!i) {
      n.setPosition(...bind);
      dx = dy = dz = 0;
      continue;
    }
    const knee = side > 0 ? L : R,
      ankle = side > 0 ? l : r;
    const a = ((k - i + 2.5) * 2 * Math.PI) / coat.length;
    const v = i * 0.25,
      s = Math.sin(a),
      c = Math.cos(a);
    const rear = slender ? smooth(-c * 1.28) * smooth((v - 0.31) / 0.68) : 0;
    // Match the dress cut before lifting its gathered hem.
    const rest = (0.08 - 0.64 * v) * leg + (0.5 * (1 + c) * split - fall) * v * v + 0.044 * rear * v;
    const drape = transition
      ? 0.19
      : climb
        ? longFront
          ? 0.53
          : short
            ? 0.26
            : 0.43
        : longFront
          ? 0.4
          : short
            ? 0.185
            : 0.43;
    const progress = i === 1 ? 0.39 : i === 2 ? 0.89 : 1 + (i === 3 ? 0.38 : 1) * drape;
    const h = Math.max(0, progress - 1);
    const focus = smooth((c + 0.92) / 0.83);
    const width =
      Math.abs(knee[0]) * Math.min(1, progress) +
      (0.113 + 0.011 * Math.min(i, 2) + (transition ? 0.038 : climb ? 0 : i === 1 ? 0.034 : 0.027)) -
      h * (Math.abs(knee[0] - ankle[0]) + 0.013);
    const radiusX = widths[i] + (slender ? 0.015 : 0) * v;
    const radiusZ = depths[i];
    const depth = knee[2] * Math.min(1, progress) + (ankle[2] - knee[2]) * h;
    const toward = transition ? 0.2 : climb ? 0.16 : 0.104;
    const flank = smooth((Math.abs(s) - 0.28) / 0.38) * smooth((c - 0.13) / 0.45);
    const tuck = short ? smooth(4 * v - 2) : 0;
    const spread = climb ? 0 : ((short ? 0.03 : 0.026) - 0.031 * tuck + 0.029 * settle) * smooth(v * 2);
    const x =
      side * flank * spread +
      s * (width - radiusX) * (0.86 + 0.14 * focus) * smooth((Math.abs(s) - 0.25) / 0.22) +
      side * 0.036 * smooth((Math.abs(s) - 0.43) / 0.22) * (1 - smooth((Math.abs(s) - 0.77) / 0.16));
    const sink = Math.min(1, progress) * knee[1] + (ankle[1] - knee[1]) * h;
    // Round the back from the sash to the hanging train while climbing.
    const trail = climb ? smooth(-c) * (0.026 - 0.072 * v) * smooth(3 * v) : 0;
    const y = trail + sink + 0.046 * (i === 1 ? 1 : i === 2 ? 0.65 : 0) - rest;
    const back = smooth((-c - 0.06) / 0.73);
    const front = smooth(c / 0.64);
    const cover = depth * (1 - back * (i === 1 ? 1.18 : i === 2 ? 0.84 : 0.55));
    const relief =
      back * (climb ? (i === 1 ? -0.028 : i === 2 ? -0.006 : i === 3 ? 0.017 : -0.009) : i === 1 ? 0.025 : 0.008);
    // The underside follows the moving knee, with a flatter lip at the front slit.
    const gather =
      front *
        ((i === 1 ? 0.05 : short ? 0.054 : slender && longFront ? 0.066 : 0.057) * (1 - smooth((c - 0.71) / 0.25)) +
          (slender && longFront ? 0.015 : 0.027) -
          (i === 4 && c > 0.9 ? (longFront ? 0.03 : 0.012) : 0)) +
      (i === 1 ? 0.029 : 0.065) * smooth((c + 0.36) / 0.52) * (1 - front);
    const lip = smooth((v - 0.75) * 4);
    const clearance = (short ? 0.028 : 0.019) * gap + 0.008 * tuck + 0.056 * settle * (1 - lip);
    const slit = (short ? 0.023 : longFront ? 0.011 * lip : 0) * gap;
    const underside = climb ? 0 : smooth(2 * v) * (flank * clearance + slit * smooth((c - 0.76) / 0.2));
    const z =
      underside +
      cover +
      c * (toward - radiusZ) +
      train * rear -
      relief -
      (climb ? 0 : front * Math.max(0, depth + 0.112 - 0.168) - gather);
    // Each section inherits the correction of its parent.
    n.setPosition(bind[0] + x - dx, bind[1] + y - dy, bind[2] + z - dz);
    dx = x;
    dy = y;
    dz = z;
  }
}
