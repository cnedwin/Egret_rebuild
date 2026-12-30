// SPDX-License-Identifier: Apache-2.0
// A person made in code: head, hands, clothes, a long coat and hair over a skeleton with finger, coat and hair bones.
// Each surface is a sheet of points bent into a tube, so its triangle count can be set, and each point follows the
// bones nearest to it. The rest pose stands with the arms down and faces +Z; the figure is 1.8 metres tall.

import { fitBodyShape } from '../atelier/body.mjs';

const TAU = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t;
const bump = (x, center, width) => Math.exp(-(((x - center) / width) ** 2));
/** Reads a curve given as [position, value…] rows: cubic between rows, its slope at a row set by the rows beside it. */
function curve(rows, x) {
  let i = 1;
  while (i < rows.length - 1 && rows[i][0] < x) i++;
  const a = rows[i - 1],
    b = rows[i],
    before = rows[i - 2] ?? a,
    after = rows[i + 1] ?? b,
    span = b[0] - a[0],
    t = Math.min(1, Math.max(0, (x - a[0]) / span)),
    out = [];
  for (let k = 1; k < a.length; k++) {
    const from = ((b[k] - before[k]) / (b[0] - before[0])) * span,
      to = ((after[k] - a[k]) / (after[0] - a[0])) * span;
    out.push(
      a[k] * (1 + 2 * t) * (1 - t) ** 2 + from * t * (1 - t) ** 2 + b[k] * t * t * (3 - 2 * t) + to * t * t * (t - 1)
    );
  }
  return out;
}

/** Name, parent and place of every bone, `count` in all: 64 for the body, the rest in the coat and the hair. */
function boneRows(count) {
  const rows = [];
  const add = (name, parent, x, y, z) => {
    rows.push({ name, parent: rows.findIndex(row => row.name === parent), at: [x, y, z] });
    return name;
  };
  add('hips', '', 0, 0.98, 0);
  add('spine1', 'hips', 0, 1.08, 0);
  add('spine2', 'spine1', 0, 1.2, 0);
  add('spine3', 'spine2', 0, 1.33, 0);
  add('neck1', 'spine3', 0, 1.48, -0.01);
  add('neck2', 'neck1', 0, 1.54, 0);
  add('head', 'neck2', 0, 1.6, 0.01);
  add('jaw', 'head', 0, 1.6, 0.05);
  for (const [side, s] of [
    ['L', 1],
    ['R', -1]
  ]) {
    add('eye' + side, 'head', s * 0.032, 1.68, 0.09);
    add('clavicle' + side, 'spine3', s * 0.04, 1.45, 0);
    add('upperArm' + side, 'clavicle' + side, s * 0.18, 1.44, -0.01);
    add('upperTwist' + side, 'upperArm' + side, s * 0.215, 1.3, -0.01);
    add('foreArm' + side, 'upperArm' + side, s * 0.25, 1.16, -0.01);
    add('foreTwist' + side, 'foreArm' + side, s * 0.275, 1.03, 0);
    add('hand' + side, 'foreArm' + side, s * 0.3, 0.91, 0.015);
    for (let finger = 0; finger < 5; finger++) {
      const z = finger === 0 ? 0.06 : 0.052 - finger * 0.019,
        x = s * (finger === 0 ? 0.29 : 0.312),
        y = finger === 0 ? 0.875 : 0.825,
        long = [0.026, 0.028, 0.031, 0.029, 0.023][finger];
      let parent = 'hand' + side;
      for (let joint = 0; joint < 3; joint++)
        parent = add(`finger${finger}${joint}${side}`, parent, x + s * joint * 0.002, y - joint * long, z);
    }
    add('thigh' + side, 'hips', s * 0.095, 0.93, 0);
    add('thighTwist' + side, 'thigh' + side, s * 0.1, 0.72, 0);
    add('shin' + side, 'thigh' + side, s * 0.105, 0.51, 0);
    add('shinTwist' + side, 'shin' + side, s * 0.108, 0.3, -0.01);
    add('foot' + side, 'shin' + side, s * 0.11, 0.09, -0.02);
    add('toe' + side, 'foot' + side, s * 0.115, 0.03, 0.11);
  }
  const strands = (name, parent, number, joints, place) => {
    for (let strand = 0; strand < number; strand++) {
      let last = parent;
      for (let joint = 0; joint < joints; joint++)
        last = add(`${name}${strand}_${joint}`, last, ...place(strand / number, joint / (joints - 1)));
    }
  };
  const spare = count - rows.length,
    coat = Math.floor((spare * 0.64) / 5),
    hair = Math.floor((spare - coat * 5) / 4);
  strands('coat', 'hips', coat, 5, (around, down) => coatPoint((around + 0.5 / coat) * TAU, down));
  strands('hair', 'head', hair, 4, (around, down) =>
    hairPoint(Math.PI + ((around + 0.5 / hair) * 1.5 - 0.75) * Math.PI, 0.3 + down * 0.7)
  );
  while (rows.length < count) add('spare' + rows.length, 'hips', 0, 0.98, 0);
  return rows;
}

// The cloud collar and the fitted sleeve share this rest curve, including
// the two joint stations where the sleeve leaves the clavicle.
const shoulderStart = 0.012,
  shoulderEnd = 0.2;
function sleeveRows(s) {
  return [
    [0, s * 0.121, 1.48, -0.01, 0.019, 0.035],
    [0.044, s * 0.152, 1.468, -0.01, 0.041, 0.055],
    [0.1, s * 0.171, 1.44, -0.01, 0.052, 0.062],
    [0.185, s * 0.191, 1.39, -0.01, 0.051, 0.061],
    [0.3, s * 0.21, 1.32, -0.01, 0.046, 0.056],
    [0.44, s * 0.233, 1.23, -0.009, 0.041, 0.048],
    [0.55, s * 0.25, 1.16, -0.01, 0.038, 0.042],
    [0.658, s * 0.264, 1.094, -0.003, 0.04, 0.044],
    [0.82, s * 0.283, 1.01, 0.006, 0.035, 0.039],
    [1, s * 0.297, 0.92, 0.012, 0.031, 0.036]
  ];
}

export function sleeveCap(s) {
  const rows = sleeveRows(s);
  return v => {
    const t = Math.max(0, Math.min(1, (v - shoulderStart) / (shoulderEnd - shoulderStart)));
    return { ring: curve(rows, v), weight: t * t * (3 - 2 * t) };
  };
}

/** The coat's skirt: open at the front, from the waist down to the calf. `around` is 0 at +Z. */
function coatPoint(around, down) {
  const folds = 1 + 0.07 * down * Math.sin(around * 9) + 0.03 * down * Math.sin(around * 23 + 1),
    x = mix(0.158, 0.27, down ** 0.8) * folds,
    z = mix(0.125, 0.25, down ** 0.8) * folds;
  return [Math.sin(around) * x, mix(1.06, 0.42, down), Math.cos(around) * z];
}
// The fitted overskirt hangs from the pelvis, leaving the two front edges
// independent. Values are half-width, half-depth and offset in metres.
const hem = [
  [0, 0.146, 0.113, 0],
  [0.09, 0.165, 0.131, -0.002],
  [0.22, 0.181, 0.149, -0.008],
  [0.34, 0.186, 0.156, -0.012],
  [0.58, 0.197, 0.163, -0.01],
  [0.78, 0.204, 0.172, -0.006],
  [1, 0.219, 0.185, 0]
];
function drape(u, v) {
  const [rx, rz, z] = curve(hem, v);
  const split = 0.032 + 0.162 * v * v;
  const a = mix(split, TAU - split, u);
  const folds = 1 + v * (0.056 * Math.sin(11 * a + 0.51 * v) + 0.024 * Math.sin(21 * a - 0.63 * v));
  return [rx * folds * Math.sin(a), mix(1.06, 0.42, v), z + rz * folds * Math.cos(a)];
}

// Parameter-space skinning keeps adjacent pleats connected even as the
// two sides of the slit follow opposite legs. Never wrap across the slit.
function hemSkin(out, bones, u, v, belt, back) {
  const n = bones.length / 5;
  const col = Math.max(0, Math.min(n - 1, u * n - 0.5));
  const row = Math.min(3, Math.floor(4 * v));
  const a = Math.floor(col) * 5 + row;
  const b = Math.min(n - 1, Math.floor(col) + 1) * 5 + row;
  const x = col - Math.floor(col),
    y = 4 * v - row;
  // Pin the top to the same spine blend as the sash. Between the hips and
  // the next ring, transfer the weight to the two neighbouring pleat chains.
  // Those joints inherit their root rotation. Both slit edges remain distinct.
  if (row === 0) {
    const t = Math.max(0, 2 * y - 1);
    const free = t * t * (3 - 2 * t);
    out.joints.push(belt.hips, belt.spine, bones[a + 1], bones[b + 1]);
    out.weights.push((1 - back) * (1 - free), back * (1 - free), (1 - x) * free, x * free);
    return;
  }
  out.joints.push(bones[a], bones[a + 1], bones[b], bones[b + 1]);
  out.weights.push((1 - x) * (1 - y), (1 - x) * y, x * (1 - y), x * y);
}

/** Hair from the crown: to the hairline over the forehead, past the ears at the sides, to the neck behind. */
function hairPoint(around, down) {
  const front = Math.max(0, Math.cos(around)),
    // How far down over the skull the sheet lies, as an angle from the crown, before it hangs free.
    reach = mix(1.85, 1.02, Math.min(1, front * 1.5)),
    over = Math.min(down / 0.6, 1) * reach,
    fall = Math.max(0, (down - 0.6) / 0.4),
    hang = 0.15 * (1 - Math.min(1, front * 1.6));
  const strand = 1 + (0.02 * Math.sin(around * 41) + 0.012 * Math.sin(around * 97 + down * 7)) * Math.min(1, down * 4),
    // The front edge curls back under itself instead of ending in the air.
    ring = Math.sin(over) * strand * (1 - 0.06 * front * fall);
  return [
    Math.sin(around) * ring * (0.088 + 0.006 * fall),
    1.7 + Math.cos(over) * 0.138 - fall * hang,
    Math.cos(around) * ring * 0.114 + 0.008 - 0.02 * fall * (1 - front)
  ];
}

function headPoint(u, v) {
  const polar = v * Math.PI,
    around = u * TAU,
    ring = Math.sin(polar),
    up = Math.cos(polar);
  let x = Math.sin(around) * ring,
    z = Math.cos(around) * ring;
  const front = Math.max(0, z),
    low = Math.max(0, -up);
  // The jaw narrows, the back of the head stays round, and the face carries a brow, nose, lips and chin.
  x *= 0.078 * (1 - 0.3 * low * low) * (1 + 0.04 * bump(up, -0.1, 0.25) * front);
  z *= (z > 0 ? 0.096 : 0.1) * (1 - (z > 0 ? 0.1 : 0.35) * low * low);
  const face = front ** 3,
    wide = x / 0.078;
  z +=
    face *
    (0.021 * bump(wide, 0, 0.11 + 0.1 * Math.max(0, 0.1 - up)) * bump(up, -0.14, 0.16) +
      0.006 * bump(up, 0.17, 0.09) * bump(Math.abs(wide), 0.34, 0.3) -
      0.012 * bump(up, 0.05, 0.09) * bump(Math.abs(wide), 0.4, 0.17) +
      0.007 * bump(up, -0.43, 0.035) * bump(wide, 0, 0.26) +
      0.007 * bump(up, -0.52, 0.04) * bump(wide, 0, 0.22) -
      0.004 * bump(up, -0.475, 0.018) * bump(wide, 0, 0.26) +
      0.009 * bump(up, -0.78, 0.13) * bump(wide, 0, 0.3));
  // Ears.
  const ear = bump(up, -0.05, 0.2) * bump(z, -0.004, 0.016);
  x += Math.sign(x) * ear * 0.014;
  return [x, 1.7 + up * 0.125, z + 0.012];
}
/** A tube along a curve of rows [t, x, y, z, half width, half depth]. */
function tube(rows, detail) {
  return (u, v) => {
    const [x, y, z, wide, deep] = curve(rows, v),
      around = u * TAU,
      grow = 1 + (detail ? detail(u, v) : 0);
    return [x + Math.sin(around) * wide * grow, y, z + Math.cos(around) * deep * grow];
  };
}
/** The same tube, closed at its end by drawing the last tenth in to a round tip. */
function finger(rows) {
  const open = tube(rows);
  return (u, v) => {
    const body = Math.min(v / 0.85, 1),
      tip = Math.max(0, (v - 0.85) / 0.15),
      point = open(u, body),
      middle = curve(rows, body),
      shrink = Math.sqrt(Math.max(0, 1 - tip * tip));
    return [mix(middle[0], point[0], shrink), point[1] - tip * middle[3] * 0.9, mix(middle[2], point[2], shrink)];
  };
}

/** Every surface: its material, share of the triangles, how many times longer it is than round, bones and points. */
// Derive a common frame for every bone and the sheets attached to it.
function frame(name) {
  if (/^(head|hair|eye|jaw)/.test(name)) return 'head';
  if (/^(upper|fore|hand|finger)/.test(name)) return 'arm';
  if (/^(thigh|shin|foot|toe)/.test(name)) return 'leg';
  return 'trunk';
}

function sheets(rows, fit, headless) {
  const list = [];
  const named = (...parts) =>
    rows.map((row, i) => (parts.some(part => row.name.startsWith(part)) ? i : -1)).filter(i => i >= 0);
  const add = (material, share, aspect, bones, point, root = bones[0]) => {
    if (headless && (root === 'head' || root === 'neck')) return;
    const part = frame(root),
      side = root.at(-1);
    const sample = fit ? (u, v) => fit(part, point(u, v), side) : point;
    // With few bones there are no coat strands; the skirt then hangs from the hips.
    const near = named(...bones);
    list.push({ material, share, aspect, bones: near.length > 0 ? near : named('hips'), point: sample });
  };
  add('skin', 0.2, 0.8, ['neck2', 'head', 'jaw'], headPoint, 'head');
  add(
    'skin',
    0.02,
    0.6,
    ['spine3', 'neck', 'head'],
    tube([
      [0, 0, 1.4, -0.005, 0.075, 0.062],
      [0.4, 0, 1.49, 0, 0.056, 0.056],
      [1, 0, 1.63, 0.005, 0.052, 0.058]
    ]),
    'neck'
  );
  // For a fitted limb each cross-section shares one weight along the
  // joint chain. Nearest-bone changes across a single ring kinked the cloth.
  function limb(base, upper, lower, start, end, bend) {
    if (headless)
      list.at(-1).limb = {
        joints: [base, upper, lower].map(name => rows.findIndex(row => row.name === name)),
        start,
        end,
        bend
      };
  }
  const wrinkle = (scale, depth) => (u, v) =>
    depth *
    (Math.sin(v * scale + Math.sin(u * TAU * 2) * 1.7) + 0.5 * Math.sin(v * scale * 2.3 + Math.sin(u * TAU * 3 + 1)));
  add(
    'coat',
    0.13,
    1.1,
    ['spine', 'hips', 'clavicle', 'neck1'],
    tube(
      [
        [0, 0, 1.0, 0, 0.165, 0.13],
        [0.18, 0, 1.08, 0, 0.152, 0.118],
        [0.5, 0, 1.25, 0.005, 0.172, 0.13],
        [0.75, 0, 1.38, 0, 0.185, 0.125],
        [0.88, 0, 1.445, -0.008, 0.15, 0.1],
        [1, 0, 1.51, -0.005, 0.068, 0.07]
      ],
      wrinkle(26, 0.012)
    )
  );
  add('coat', 0.13, 0.55, ['coat'], headless ? drape : (u, v) => coatPoint(mix(0.16, TAU - 0.16, u), v));
  if (headless && list.at(-1).bones.length >= 5) list.at(-1).hem = true;
  add('hair', 0.12, 0.7, ['head', 'hair'], (u, v) => hairPoint(u * TAU, v), 'head');
  add(
    'trousers',
    0.03,
    0.4,
    headless ? ['hips'] : ['hips', 'spine1', 'thigh'],
    tube([
      [0, 0, 1.06, 0, 0.145, 0.112],
      [0.6, 0, 0.94, -0.005, 0.166, 0.128],
      [1, 0, 0.84, 0, 0.14, 0.1]
    ])
  );
  if (headless) list.at(-1).waist = true;
  for (const [side, s] of [
    ['L', 1],
    ['R', -1]
  ]) {
    add(
      'coat',
      0.05,
      2.6,
      ['clavicle' + side, 'upperArm' + side, 'upperTwist' + side, 'foreArm' + side, 'foreTwist' + side],
      tube(
        headless
          ? sleeveRows(s)
          : [
              [0, s * 0.13, 1.475, -0.01, 0.03, 0.05],
              [0.1, s * 0.17, 1.44, -0.01, 0.066, 0.072],
              [0.3, s * 0.21, 1.32, -0.01, 0.055, 0.064],
              [0.55, s * 0.25, 1.16, -0.01, 0.046, 0.052],
              [0.7, s * 0.268, 1.07, -0.003, 0.046, 0.05],
              [1, s * 0.297, 0.92, 0.012, 0.04, 0.044]
            ],
        wrinkle(headless ? 27 : 48, headless ? 0.012 : 0.035)
      ),
      'upperArm' + side
    );
    limb('clavicle' + side, 'upperArm' + side, 'foreArm' + side, shoulderStart, shoulderEnd, 0.55);
    add(
      'skin',
      0.012,
      1.1,
      ['foreTwist' + side, 'hand' + side, `finger10${side}`, `finger20${side}`, `finger30${side}`, `finger40${side}`],
      finger(
        headless
          ? [
              [0, s * 0.292, 0.95, 0.01, 0.02, 0.026],
              [0.27, s * 0.3, 0.909, 0.015, 0.017, 0.027],
              [0.47, s * 0.3, 0.881, 0.018, 0.019, 0.036],
              [0.65, s * 0.305, 0.855, 0.01, 0.018, 0.039],
              [0.82, s * 0.31, 0.835, 0.006, 0.015, 0.039],
              [1, s * 0.311, 0.824, 0.005, 0.011, 0.034]
            ]
          : [
              [0, s * 0.292, 0.95, 0.01, 0.02, 0.026],
              [0.35, s * 0.302, 0.89, 0.016, 0.017, 0.036],
              [0.8, s * 0.31, 0.835, 0.012, 0.015, 0.041],
              [1, s * 0.313, 0.812, 0.012, 0.011, 0.038]
            ]
      )
    );
    // The metacarpals rotate with the wrist. Attaching their outer surface
    // to a nearby finger used to pull out spikes when closing a fist.
    limb('foreArm' + side, 'hand' + side, 'hand' + side, 0.07, 0.44, 0.74);
    for (let f = 0; f < 5; f++) {
      const bones = rows.filter(row => row.name.startsWith('finger' + f) && row.name.endsWith(side)).map(row => row.at),
        [a, b, c] = bones,
        size = headless ? [0.0108, 0.0093, 0.0096, 0.009, 0.0082][f] : f === 0 ? 0.0105 : 0.0092;
      const row = (t, p, scale) => [t, p[0], p[1], p[2], size * scale, size * scale];
      add(
        'skin',
        0.005,
        2.4,
        [`finger${f}0${side}`, `finger${f}1${side}`, `finger${f}2${side}`],
        finger([
          headless
            ? [
                0,
                a[0] - s * 0.004,
                a[1] + (f === 0 ? 0.012 : 0.014),
                a[2] - (f === 0 ? 0.023 : (2.5 - f) * 0.005),
                size * 0.81,
                size * 0.89
              ]
            : [0, a[0] - s * 0.002, a[1] + 0.022, a[2] - (f === 0 ? 0.014 : 0), size, size],
          row(0.3, a, headless ? 1.046 : 1.02),
          row(0.6, b, 0.95),
          row(0.85, c, 0.86),
          row(1, [c[0], c[1] - (headless && f === 4 ? 0.016 : 0.02), c[2]], headless ? 0.733 : 0.8)
        ])
      );
    }
    add(
      'trousers',
      0.055,
      2.4,
      ['hips', 'thigh' + side, 'thighTwist' + side, 'shin' + side, 'shinTwist' + side],
      tube(
        headless
          ? [
              [0, s * 0.082, 0.97, 0, 0.078, 0.086],
              [0.115, s * 0.092, 0.875, -0.004, 0.081, 0.092],
              [0.27, s * 0.099, 0.746, -0.002, 0.074, 0.084],
              [0.48, s * 0.104, 0.57, 0.001, 0.056, 0.063],
              [0.56, s * 0.105, 0.51, 0.001, 0.049, 0.055],
              [0.63, s * 0.106, 0.455, -0.004, 0.048, 0.052],
              [0.743, s * 0.107, 0.356, -0.012, 0.054, 0.059],
              [0.83, s * 0.109, 0.284, -0.017, 0.051, 0.056],
              [1, s * 0.11, 0.14, -0.015, 0.043, 0.048]
            ]
          : [
              [0, s * 0.082, 0.97, 0, 0.08, 0.1],
              [0.12, s * 0.09, 0.87, -0.004, 0.087, 0.1],
              [0.5, s * 0.103, 0.56, 0, 0.061, 0.066],
              [0.66, s * 0.106, 0.42, -0.012, 0.06, 0.066],
              [1, s * 0.11, 0.14, -0.015, 0.05, 0.054]
            ],
        wrinkle(40, headless ? 0.018 : 0.03)
      ),
      'thigh' + side
    );
    limb('hips', 'thigh' + side, 'shin' + side, 0, 0.17, 0.56);
    add('boots', 0.025, 0.9, ['shinTwist' + side, 'foot' + side, 'toe' + side], (u, v) => {
      // The leg of the boot, then the foot, whose rings turn from level to upright as they run forward.
      const around = u * TAU;
      if (v < 0.45) {
        const t = v / 0.45,
          x = mix(0.067, 0.05, t),
          z = mix(0.071, 0.058, t);
        return [s * 0.11 + Math.sin(around) * x, mix(0.32, 0.09, t), -0.018 + Math.cos(around) * z];
      }
      const t = (v - 0.45) / 0.55,
        tilt = Math.min(1, t / 0.35) * (Math.PI / 2),
        close = Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.72) / 0.28) ** 2)),
        wide = mix(0.05, 0.052, t) * close,
        tall = mix(0.058, 0.03, Math.min(1, t * 1.3)) * close;
      const forward = mix(-0.018, 0.2, t),
        y = mix(0.09, 0.034, Math.min(1, t * 1.6));
      const c = Math.cos(around) * tall;
      return [
        s * 0.112 + Math.sin(around) * wide,
        Math.max(0.002, y + c * Math.sin(tilt)),
        forward + c * Math.cos(tilt)
      ];
    });
  }
  return list;
}

/** Points, normals, tangents, bones and weights of one surface at the given number of triangles. */
function fill(sheet, triangles, rows, ends, out) {
  const quads = triangles / 2,
    across = Math.max(6, Math.round(Math.sqrt(quads / sheet.aspect))),
    along = Math.max(2, Math.round(quads / across)),
    first = out.positions.length / 3,
    e = 1e-3;
  let belt;
  if (sheet.hem || sheet.waist) {
    const hips = rows.findIndex(r => r.name === 'hips');
    const spine = rows.findIndex(r => r.name === 'spine1');
    const hipY = rows[hips].at[1];
    belt = { hips, spine, hipY, span: rows[spine].at[1] - hipY };
  }
  const near = sheet.bones.map(() => 0),
    order = sheet.bones.map((_, i) => i);
  for (let j = 0; j <= along; j++)
    for (let i = 0; i <= across; i++) {
      const u = i / across,
        v = Math.min(Math.max(j / along, 1e-4), 1 - 1e-4),
        p = sheet.point(u, v);
      const a = sheet.point(u + e, v),
        b = sheet.point(u - e, v),
        c = sheet.point(u, Math.min(v + e, 1)),
        d = sheet.point(u, Math.max(v - e, 0));
      const tx = a[0] - b[0],
        ty = a[1] - b[1],
        tz = a[2] - b[2],
        bx = c[0] - d[0],
        by = c[1] - d[1],
        bz = c[2] - d[2];
      let nx = by * tz - bz * ty,
        ny = bz * tx - bx * tz,
        nz = bx * ty - by * tx;
      const length = Math.hypot(nx, ny, nz) || 1;
      nx /= length;
      ny /= length;
      nz /= length;
      const along3 = Math.hypot(tx, ty, tz) || 1;
      out.positions.push(p[0], p[1], p[2]);
      out.normals.push(nx, ny, nz);
      out.tangents.push(tx / along3, ty / along3, tz / along3, -1);
      out.uvs.push(u * Math.max(1, Math.round(4 / sheet.aspect)) * 0.5, v * 2);
      if (belt) {
        const back = Math.max(0, Math.min(1, (p[1] - belt.hipY) / belt.span));
        if (sheet.hem) {
          hemSkin(out, sheet.bones, u, v, belt, back);
        } else {
          // The top of the trousers sits behind the same sash.
          out.joints.push(belt.hips, belt.spine, 0, 0);
          out.weights.push(1 - back, back, 0, 0);
        }
        continue;
      }
      if (sheet.limb) {
        const { joints, start, end, bend } = sheet.limb;
        const k = v < bend - 0.17 || joints[1] === joints[2] ? 0 : 1;
        const blend = k ? (v - bend + 0.17) / 0.34 : (v - start) / (end - start);
        const t = Math.min(1, Math.max(0, blend));
        const w = t * t * (3 - 2 * t);
        out.joints.push(joints[k], joints[k + 1], 0, 0);
        out.weights.push(1 - w, w, 0, 0);
        continue;
      }
      // Four nearest bones, each as the line from its joint to its child's.
      sheet.bones.forEach((bone, k) => {
        const from = rows[bone].at,
          to = ends[bone];
        const vx = to[0] - from[0],
          vy = to[1] - from[1],
          vz = to[2] - from[2],
          size = vx * vx + vy * vy + vz * vz;
        const t =
          size > 0
            ? Math.min(1, Math.max(0, ((p[0] - from[0]) * vx + (p[1] - from[1]) * vy + (p[2] - from[2]) * vz) / size))
            : 0;
        near[k] =
          (p[0] - from[0] - vx * t) ** 2 + (p[1] - from[1] - vy * t) ** 2 + (p[2] - from[2] - vz * t) ** 2 + 1e-5;
      });
      order.sort((l, r) => near[l] - near[r]);
      let sum = 0;
      const weights = [0, 1, 2, 3].map(k => {
        const weight = k < order.length ? near[order[k]] ** -2.5 : 0;
        sum += weight;
        return weight;
      });
      for (let k = 0; k < 4; k++) {
        out.joints.push(k < order.length ? sheet.bones[order[k]] : 0);
        out.weights.push(weights[k] / sum);
      }
    }
  const row = across + 1;
  for (let j = 0; j < along; j++)
    for (let i = 0; i < across; i++) {
      const at = first + j * row + i;
      out.indices.push(at, at + row, at + 1, at + 1, at + row, at + row + 1);
    }
}

function fitRows(rest, fit) {
  return fit
    ? rest.map(row => ({
        ...row,
        at: fit(frame(row.name), row.at, row.name.at(-1))
      }))
    : rest;
}

// Generate only numeric data. Workers never create render resources or
// populate the per-engine cache. Fingers still sample the original rows.
function cut(rest, rows, fit, triangles, headless) {
  const list = sheets(rest, fit, headless);
  const ends = rows.map((row, i) => {
    const child = rows.find(other => other.parent === i);
    if (row.name === 'head') return fit ? fit('head', [0, 1.78, 0.01]) : [0, 1.78, 0.01];
    return child ? child.at : [row.at[0], row.at[1] - 0.03, row.at[2]];
  });
  const total = list.reduce((sum, sheet) => sum + sheet.share, 0),
    parts = {};
  for (const sheet of list) {
    const out = (parts[sheet.material] ??= {
      positions: [],
      normals: [],
      tangents: [],
      uvs: [],
      joints: [],
      weights: [],
      indices: []
    });
    fill(sheet, (triangles * sheet.share) / total, rows, ends, out);
  }
  return parts;
}

export const atelierRig = Object.freeze({ triangles: 42000, bones: 160, headless: true });

export function prepareAtelierBody(shape) {
  const { recipe, map } = fitBodyShape(shape, { tailored: true });
  const rest = boneRows(atelierRig.bones);
  const parts = cut(rest, fitRows(rest, map), map, atelierRig.triangles, true);
  for (const out of Object.values(parts)) {
    for (const key of ['positions', 'normals', 'tangents', 'uvs', 'weights']) out[key] = new Float32Array(out[key]);
    out.joints = new Uint16Array(out.joints);
    out.indices = new Uint32Array(out.indices);
  }
  return { version: 1, shape: recipe, parts };
}

function checkBody(body, shape, triangles, count, headless) {
  const invalid = () => {
    throw new TypeError('Mismatched prepared figure');
  };
  if (
    !headless ||
    triangles !== atelierRig.triangles ||
    count !== atelierRig.bones ||
    body?.version !== 1 ||
    Object.keys(shape).some(key => body.shape?.[key] !== shape[key])
  )
    invalid();
  const parts = body.parts;
  if (!parts || Object.keys(parts).length !== 4) invalid();
  for (const material of ['coat', 'trousers', 'skin', 'boots']) {
    const part = parts[material];
    if (!part || !(part.positions instanceof Float32Array)) invalid();
    const n = part.positions.length / 3;
    if (
      !Number.isInteger(n) ||
      !n ||
      !(part.indices instanceof Uint32Array) ||
      !part.indices.length ||
      part.indices.length % 3 ||
      !(part.joints instanceof Uint16Array) ||
      part.joints.length !== 4 * n
    )
      invalid();
    for (const [key, size] of Object.entries({ normals: 3, tangents: 4, uvs: 2, weights: 4 })) {
      if (!(part[key] instanceof Float32Array) || part[key].length !== size * n) invalid();
    }
    // Validate all four parts before creating any render resource. Not all
    // of them are equipped through the outfit API, which checks only its slot.
    for (const data of [part.positions, part.normals, part.tangents, part.uvs]) {
      for (let i = 0; i < data.length; i++) if (!Number.isFinite(data[i])) invalid();
    }
    for (let i = 0; i < part.joints.length; i += 4) {
      let total = 0;
      for (let j = i; j < i + 4; j++) {
        const w = part.weights[j];
        if (part.joints[j] >= count || !(w >= 0 && w <= 1)) invalid();
        total += w;
      }
      if (Math.abs(total - 1) > 1e-4) invalid();
    }
    const idx = part.indices;
    for (let i = 0; i < idx.length; i++) if (idx[i] >= n) invalid();
    if (material === 'coat') {
      // The upper panel is removed at assembly. The other three must
      // remain independent, complete triangle lists for tailoring.
      const bounds = [0],
        uv = part.uvs;
      for (let i = 1; i < n; i++) if (uv[i * 2 + 1] < uv[i * 2 - 1]) bounds.push(i);
      if (bounds.length !== 4) invalid();
      bounds.push(n);
      let at = 0;
      for (let panel = 0; panel < 4; panel++) {
        // tailor() normalizes U by the repeat count within this panel.
        // Reject a collapsed row here instead of waiting for a costume change.
        const first = bounds[panel],
          end = bounds[panel + 1];
        if (uv[first * 2] !== 0 || uv[(end - 1) * 2] <= 0) invalid();
        for (let i = first; i < end; i++) {
          if (uv[2 * i] < 0 || uv[2 * i] > uv[(end - 1) * 2] || uv[2 * i + 1] < 0 || uv[2 * i + 1] > 2) invalid();
        }
        const start = at;
        while (at < idx.length && idx[at] < bounds[panel + 1]) {
          if (idx[at] < bounds[panel]) invalid();
          at++;
        }
        if (at === start || at % 3 !== 0) invalid();
      }
      if (at !== idx.length) invalid();
    }
  }
}

const models = new WeakMap();
function model(W, triangles, count, fit, headless, owned, prepared) {
  if (!models.has(W)) models.set(W, new Map());
  const cache = models.get(W),
    key = triangles + '/' + count;
  if (!owned && cache.has(key)) return cache.get(key);
  const rest = boneRows(count);
  const rows = fitRows(rest, fit);
  const parts = prepared ? prepared.parts : cut(rest, rows, fit, triangles, headless);
  const geometries = Object.entries(parts).map(([material, out]) => {
    const geometry = W.createGeometry3D(out);
    geometry.setAttribute('tangent', new W.Attribute3D(new Float32Array(out.tangents), 4));
    geometry.setAttribute('joints', new W.Attribute3D(new Uint16Array(out.joints), 4));
    geometry.setAttribute('weights', new W.Attribute3D(new Float32Array(out.weights), 4));
    return { material, geometry, triangles: out.indices.length / 3 };
  });
  const made = { rows, geometries };
  if (!owned) cache.set(key, made);
  return made;
}

/**
 * Makes one figure. `triangles` is close to what is drawn; `bones` is 64 to 1024; `coat`, `hair` and `skin` are
 * colours; `phase` sets it apart from its neighbours. Returns its node, skeleton, meshes by material, bones by name
 * and `update(time)`. A custom `shape` or `headless: true` creates private geometry. Release it after the
 * last user when `ownsGeometry` is true. Headless figures retain their two hands and full attachment skeleton.
 */
export function createFigure(
  W,
  kit,
  {
    triangles = 20000,
    bones: count = 160,
    skin = 0xc68e6d,
    coat = 0x39445a,
    trousers = 0x2d2b2a,
    hair = 0x2a1c14,
    boots = 0x1f1712,
    phase = 0,
    speed = 0,
    shape,
    prepared,
    headless = false
  } = {}
) {
  if (!(count >= 64 && count <= 1024)) throw new Error('A figure has 64 to 1024 bones');
  if (typeof headless !== 'boolean') throw new TypeError('Expected a boolean for headless');
  const { recipe, measurements, map } = fitBodyShape(shape, { tailored: headless });
  if (prepared !== undefined) checkBody(prepared, recipe, triangles, count, headless);
  const ownsGeometry = shape !== undefined || headless;
  const { rows, geometries } = model(W, triangles, count, map, headless, ownsGeometry, prepared);
  const object = new W.Object3D(),
    bones = [],
    byName = {},
    meshes = {};
  object.name = 'figure';
  for (const row of rows) {
    const bone = new W.Bone3D(),
      from = row.parent < 0 ? [0, 0, 0] : rows[row.parent].at;
    bone.name = row.name;
    bone.setPosition(row.at[0] - from[0], row.at[1] - from[1], row.at[2] - from[2]);
    (row.parent < 0 ? object : bones[row.parent]).addChild(bone);
    bones.push(bone);
    byName[row.name] = bone;
  }
  kit.cloth ??= kit.surface({ color: 0xffffff, vary: 0.12, size: 256, grain: 64, strength: 0.5, seed: 7 });
  const looks = {
    skin: { color: skin, roughness: 0.55 },
    coat: { ...kit.cloth, color: coat, roughness: 1, side: 'double' },
    trousers: { ...kit.cloth, color: trousers, roughness: 1 },
    hair: { color: hair, roughness: 0.42, side: 'double' },
    boots: { color: boots, roughness: 0.35 }
  };
  object.updateWorldMatrices();
  const skeleton = new W.Skeleton3D(bones);
  for (const { material, geometry } of geometries) {
    const mesh = new W.Mesh3D(geometry, W.createStandardMaterial3D({ metallic: 0, ...looks[material] }));
    mesh.name = material;
    mesh.castShadow = mesh.receiveShadow = true;
    object.addChild(mesh);
    mesh.bind(skeleton);
    meshes[material] = mesh;
  }
  const sway = rows
    .map((row, i) => ({
      bone: bones[i],
      hair: row.name.startsWith('hair'),
      order: i,
      // The top joint of a coat strand goes along with the leg beneath it, so that the knee stays inside.
      leg: /^coat\d+_0$/.test(row.name) ? Math.max(-1, Math.min(1, row.at[0] / 0.1)) : 0
    }))
    .filter((_, i) => /^(coat|hair)\d+_/.test(rows[i].name));
  const fingers = bones.filter(bone => /^finger[1-4]/.test(bone.name));
  const turn = (name, x, y, z) => byName[name].setRotation(x, y, z);
  const figure = {
    object,
    skeleton,
    meshes,
    bones: byName,
    shape: recipe,
    measurements,
    ownsGeometry,
    speed,
    triangles: geometries.reduce((sum, part) => sum + part.triangles, 0),
    /** Poses the figure at `time` seconds; it walks on the spot, so move `object` to take it somewhere. */
    update(time) {
      const go = figure.speed,
        t = time * 5.2 + phase,
        breath = Math.sin(time * 1.6 + phase);
      const step = Math.sin(t) * go;
      byName.hips.setPosition(
        0,
        measurements.hipY + (Math.cos(t * 2) * 0.012 - 0.018) * go * measurements.strideScale,
        0
      );
      turn('hips', 0, step * 0.08, 0);
      turn('spine1', 0.02 * go + breath * 0.006, -step * 0.06, 0);
      turn('spine2', breath * 0.008, -step * 0.06, 0);
      turn('spine3', breath * 0.01, -step * 0.05, 0);
      turn('neck2', 0, step * 0.05, 0);
      turn('head', 0.02 * breath, Math.sin(time * 0.6 + phase * 3) * 0.3 * (1 - go * 0.6), 0);
      turn('thighL', -step * 0.42, 0, 0);
      turn('thighR', step * 0.42, 0, 0);
      turn('shinL', (Math.max(0, Math.cos(t)) * 0.7 + 0.06) * go, 0, 0);
      turn('shinR', (Math.max(0, -Math.cos(t)) * 0.7 + 0.06) * go, 0, 0);
      turn('footL', -step * 0.12, 0, 0);
      turn('footR', step * 0.12, 0, 0);
      turn('upperArmL', step * 0.42, 0, 0.06 + breath * 0.01);
      turn('upperArmR', -step * 0.42, 0, -0.06 - breath * 0.01);
      turn('foreArmL', -0.16 - 0.25 * go - Math.max(0, -step) * 0.25, 0, 0);
      turn('foreArmR', -0.16 - 0.25 * go - Math.max(0, step) * 0.25, 0, 0);
      for (let i = 0; i < fingers.length; i++)
        fingers[i].setRotation(0, 0, fingers[i].name.endsWith('L') ? -0.22 : 0.22);
      for (let i = 0; i < sway.length; i++) {
        const part = sway[i],
          swing = Math.sin(time * 2.1 + phase + part.order * 0.7) * (part.hair ? 0.025 : 0.02 + 0.03 * go);
        part.bone.setRotation(swing - step * part.leg * 0.4, 0, swing * 0.6);
      }
    }
  };
  figure.update(0);
  return figure;
}
