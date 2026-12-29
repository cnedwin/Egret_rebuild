// SPDX-License-Identifier: Apache-2.0
// A head made in code whose face moves by morph targets named after the common face shapes. Every point is a formula
// of its place on the head and of the shapes taken, so a target is that formula at 1 less the same at 0. The lids
// and the lips are rows of the grid cut in two: each row's upper copy goes up, its lower copy goes down.

const TAU = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t;
const bump = (x, width) => Math.exp(-((x / width) ** 2));
const soft = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** A value read off rows of [place, value], softly. */
function along(rows, x) {
  if (x <= rows[0][0]) return rows[0][1];
  for (let i = 1; i < rows.length; i++)
    if (x <= rows[i][0])
      return mix(rows[i - 1][1], rows[i][1], soft((x - rows[i - 1][0]) / (rows[i][0] - rows[i - 1][0])));
  return rows[rows.length - 1][1];
}

/** The middle of the head at rest, in the figure's own space. All else is measured from it, in metres. */
const MIDDLE = [0, 1.7, 0.012];
const EYE = { x: 0.0315, y: 0.004, radius: 0.0122, half: 0.0152 };
const MOUTH = { y: -0.0565, half: 0.0245 };
const NOSE = [
  [-0.039, 0],
  [-0.034, 0.004],
  [-0.028, 0.016],
  [-0.021, 0.0205],
  [-0.008, 0.013],
  [0.006, 0.006],
  [0.02, 0.0015],
  [0.03, 0]
];

/** How far the head reaches forward at (x, y) before the face is set in motion. */
function relief(x, y, look) {
  const side = Math.abs(x),
    m = y - MOUTH.y;
  return (
    along(NOSE, y) * look.nose * bump(x, mix(0.0065, 0.0095, soft((0.01 - y) / 0.03))) +
    0.0065 * look.nose * bump(side - 0.0105, 0.0052) * bump(y + 0.0265, 0.0062) +
    0.0045 * look.brow * bump(y - 0.0215, 0.0085) * bump(side - 0.027, 0.02) -
    0.0075 * bump(y - 0.005, 0.0115) * bump(side - 0.03, 0.0165) +
    0.0035 * bump(y + 0.019, 0.014) * bump(side - 0.045, 0.014) -
    0.0025 * bump(y + 0.05, 0.018) * bump(side - 0.045, 0.012) +
    0.0062 * look.lips * bump(m - 0.0058, 0.0046) * bump(x, 0.0175) +
    0.0075 * look.lips * bump(m + 0.0068, 0.0052) * bump(x, 0.0165) +
    0.003 * bump(m, 0.013) * bump(x, 0.024) -
    0.0028 * bump(m, 0.0016) * bump(x, 0.022) -
    0.0035 * bump(m + 0.0175, 0.006) * bump(x, 0.018) +
    0.0085 * look.chin * bump(m + 0.037, 0.0135) * bump(x, 0.017)
  );
}

/** How far a point goes along with the jaw: all the way below the mouth, half way at its corners. */
function jawShare(x, y, side, around) {
  const inside = Math.sqrt(Math.max(0, 1 - (x / MOUTH.half) ** 2)),
    m = y - MOUTH.y,
    // Only the lips are cut here: the lids' copies are both far above.
    below = Math.abs(m) < 0.03 && side !== 0 ? side < 0 : m < 0,
    share = below ? mix(0.5 + 0.5 * inside, 1, soft(-m / 0.028)) : mix(0.5 - 0.5 * inside, 0, soft(m / 0.028));
  return share * soft((1.95 - Math.abs(around)) / 0.95);
}

/**
 * The point at angle `around` (0 at the front) and height `y`, with the shapes `s` taken. `side` is 1 or -1 for the
 * upper or lower copy of a cut row. `depth` goes into the mouth or behind the lids, 0 to 1.
 */
function headPoint(around, y, side, depth, look, s) {
  const up = y / 0.125,
    low = Math.max(0, -up),
    // Fuller below than a ball, for the jaw.
    ring = Math.max(0, 1 - up * up) ** (0.5 - 0.12 * low),
    front = Math.cos(around);
  let x = Math.sin(around) * ring * 0.077 * look.width * (1 - look.jaw * low ** 2.2),
    z = front * ring * (front > 0 ? 0.093 * (1 - 0.1 * low * low) : 0.1 * (1 - 0.35 * low * low));
  const face = soft(front * 1.6),
    x0 = x;
  z += face * relief(x, y, look);

  // Lips and cheeks. Left is the character's own, at +x.
  let dx = 0,
    dy = 0,
    dz = 0;
  const m = y - MOUTH.y,
    lips = face * bump(x0, 0.027) * bump(m, 0.0155),
    inside = Math.sqrt(Math.max(0, 1 - (x0 / MOUTH.half) ** 2)),
    part = side * inside * (Math.abs(m) < 0.05 ? 1 : 0),
    copy = part !== 0 ? part : Math.sign(m) * inside * bump(m, 0.012);
  dz += lips * (0.0075 * s.mouthFunnel + 0.0105 * s.mouthPucker);
  dx -= x0 * lips * (0.38 * s.mouthFunnel + 0.52 * s.mouthPucker);
  dy += copy * face * (0.0042 * s.mouthFunnel + 0.0022 * s.mouthPucker);
  // A mouth narrower than its teeth is pushed together from the cheeks too.
  dx -= x0 * face * bump(m, 0.03) * 0.08 * (s.mouthFunnel + s.mouthPucker);
  for (const [sign, smile, frown, stretch, press, cheek] of [
    [1, s.mouthSmileLeft, s.mouthFrownLeft, s.mouthStretchLeft, s.mouthPressLeft, s.cheekSquintLeft],
    [-1, s.mouthSmileRight, s.mouthFrownRight, s.mouthStretchRight, s.mouthPressRight, s.cheekSquintRight]
  ]) {
    const corner = face * bump(x0 - sign * MOUTH.half, 0.0165) * bump(m, 0.016),
      half = face * bump(x0 - sign * 0.012, 0.016) * bump(m, 0.011),
      fold = face * bump(x0 - sign * 0.037, 0.0125) * bump(y + 0.0165, 0.013);
    dy += corner * (0.0088 * smile - 0.0085 * frown - 0.0012 * stretch);
    dx += sign * corner * (0.0062 * smile + 0.0015 * frown + 0.0075 * stretch);
    dz -= corner * (0.0035 * smile + 0.003 * stretch);
    dy += fold * (0.0035 * smile + 0.0045 * cheek);
    dz += fold * (0.0035 * smile + 0.003 * cheek);
    dy -= half * m * 0.4 * press;
    dz -= half * 0.0022 * press;
  }
  const lower = face * bump(x0, 0.021) * bump(m + 0.005, 0.0062) * (side > 0 ? 0 : 1);
  dz -= lower * 0.0065 * s.mouthRollLower;
  dy += lower * 0.0045 * s.mouthRollLower;

  // Brows.
  const height = bump(y - 0.0225, 0.0125) * face;
  dy += height * bump(x0, 0.021) * 0.0078 * s.browInnerUp;
  for (const [sign, down, outer] of [
    [1, s.browDownLeft, s.browOuterUpLeft],
    [-1, s.browDownRight, s.browOuterUpRight]
  ]) {
    dy += height * bump(x0 - sign * 0.044, 0.0165) * 0.0078 * outer;
    dy -= height * bump(x0 - sign * 0.021, 0.0165) * 0.0062 * down;
    dx -= height * sign * bump(x0 - sign * 0.017, 0.012) * 0.003 * down;
  }
  x += dx;
  y += dy;
  z += dz;

  // Lids: they part from the cut row, and what is near the eye lies on a ball a little larger than it.
  for (const [sign, blink, wide, squint] of [
    [1, s.eyeBlinkLeft, s.eyeWideLeft, s.eyeSquintLeft],
    [-1, s.eyeBlinkRight, s.eyeWideRight, s.eyeSquintRight]
  ]) {
    const ex = x0 - sign * EYE.x,
      ey = y - dy - EYE.y,
      t = Math.min(1, Math.abs(ex / EYE.half)),
      almond = Math.sqrt(1 - t * t) * (1 - 0.25 * t),
      upper = side > 0 || (side === 0 && ey > 0);
    if (front > 0 && Math.abs(ey) < 0.03 && Math.abs(ex) < 0.03) {
      const high = 0.0057 * look.eyes * almond,
        deep = 0.0052 * look.eyes * almond,
        meet = -0.55 * deep,
        lid = upper
          ? mix(high + (0.0024 * wide - 0.0012 * squint) * almond, meet, blink)
          : mix(-deep + (0.0026 * squint - 0.0008 * wide) * almond, meet, blink);
      y += lid * (1 - soft(Math.abs(ey) / 0.0135));
      const by = y - EYE.y,
        ball = EYE.radius + mix(0.0019, -0.0004, depth),
        far = Math.hypot(ex, by * 1.15),
        room = ball * ball - ex * ex - by * by;
      if (room > 0) z = mix(z, look.eyeDepth + Math.sqrt(room), 1 - soft((far - 0.0095) / 0.0062));
    }
  }

  // Into the mouth: both copies run back to one line, so that no light comes through from behind.
  if (depth > 0 && Math.abs(m) < 1e-6) {
    y += side * inside * 0.004 * Math.sin(depth * Math.PI);
    z -= depth * 0.045;
    x *= 1 - 0.25 * depth;
  }
  const share =
    s.jawOpen * mix(jawShare(x0, m + MOUTH.y, side, around), 0.5, depth > 0 && Math.abs(m) < 1e-6 ? depth ** 3 : 0);
  [y, z] = swing(y, z, share);
  return [x + MIDDLE[0], y + MIDDLE[1], z + MIDDLE[2]];
}
/** Turns a point about the hinge of the jaw. */
function swing(y, z, share) {
  const angle = share * 0.3,
    hy = -0.008,
    hz = -0.004;
  return [
    hy + (y - hy) * Math.cos(angle) - (z - hz) * Math.sin(angle),
    hz + (y - hy) * Math.sin(angle) + (z - hz) * Math.cos(angle)
  ];
}

const SHAPES = [
  'jawOpen',
  'mouthFunnel',
  'mouthPucker',
  'mouthSmileLeft',
  'mouthSmileRight',
  'mouthFrownLeft',
  'mouthFrownRight',
  'mouthStretchLeft',
  'mouthStretchRight',
  'mouthPressLeft',
  'mouthPressRight',
  'mouthRollLower',
  'cheekSquintLeft',
  'cheekSquintRight',
  'browInnerUp',
  'browDownLeft',
  'browDownRight',
  'browOuterUpLeft',
  'browOuterUpRight',
  'eyeBlinkLeft',
  'eyeBlinkRight',
  'eyeWideLeft',
  'eyeWideRight',
  'eyeSquintLeft',
  'eyeSquintRight'
];
/**
 * The targets of the skin. A renderer blends eight of one mesh at once, so what the film always does on both sides
 * together is one target, which the face player drives from both of its shapes.
 */
const TARGETS = [
  ...new Set(SHAPES.map(name => (name.startsWith('eyeBlink') ? name : name.replace(/(Left|Right)$/, ''))))
];
const REST = Object.freeze(Object.fromEntries(SHAPES.map(name => [name, 0])));

/** Heights or angles from `from` to `to`, closer together where `density` is higher, with each of `exact` among them. */
function spread(from, to, count, density, exact = []) {
  const fine = 4000,
    sums = [0];
  for (let i = 0; i < fine; i++) sums.push(sums[i] + density(from + ((i + 0.5) / fine) * (to - from)));
  const out = [];
  for (let k = 0, i = 0; k <= count; k++) {
    const want = (sums[fine] * k) / count;
    while (i < fine && sums[i + 1] < want) i++;
    out.push(k === count ? to : from + ((i + (want - sums[i]) / (sums[i + 1] - sums[i] || 1)) / fine) * (to - from));
  }
  for (const value of exact) {
    let near = 0;
    out.forEach((other, i) => (Math.abs(other - value) < Math.abs(out[near] - value) ? (near = i) : 0));
    out[near] = value;
  }
  return out;
}

/** Unit normals of a mesh; `same` names for each point the one whose normal it shares. */
function normalsOf(positions, indices, same) {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3],
      ux = positions[b] - positions[a],
      uy = positions[b + 1] - positions[a + 1],
      uz = positions[b + 2] - positions[a + 2],
      vx = positions[c] - positions[a],
      vy = positions[c + 1] - positions[a + 1],
      vz = positions[c + 2] - positions[a + 2],
      n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const corner of [a, b, c])
      for (let k = 0; k < 3; k++) normals[(same ? same[corner / 3] * 3 : corner) + k] += n[k];
  }
  for (let i = 0; i < normals.length; i += 3) {
    const from = same ? same[i / 3] * 3 : i,
      length = Math.hypot(normals[from], normals[from + 1], normals[from + 2]) || 1;
    if (from === i) for (let k = 0; k < 3; k++) normals[i + k] /= length;
    else for (let k = 0; k < 3; k++) normals[i + k] = normals[from + k];
  }
  return normals;
}

/** A geometry with one morph target for each shape that moves it, from `points(shapes)`: all positions, in order. */
function shaped(W, indices, colors, same, shapes, rest, points) {
  const positions = Float32Array.from(points(rest)),
    normals = normalsOf(positions, indices, same),
    geometry = W.createGeometry3D({ positions, normals, indices, colors });
  const targets = [];
  for (const name of shapes) {
    const taken = Object.fromEntries(
        [name, name + 'Left', name + 'Right'].filter(key => key in rest).map(key => [key, 1])
      ),
      moved = Float32Array.from(points({ ...rest, ...taken }));
    if (moved.every((value, i) => Math.abs(value - positions[i]) < 1e-6)) continue;
    const turned = normalsOf(moved, indices, same);
    targets.push({
      name,
      position: moved.map((value, i) => value - positions[i]),
      normal: turned.map((value, i) => value - normals[i])
    });
  }
  geometry.setMorphTargets(targets);
  return geometry;
}

function skinGeometry(W, look) {
  const turns = spread(-Math.PI, Math.PI, 150, a => 0.35 + 1.6 * bump(a, 0.75)),
    levels = spread(
      0.1249,
      -0.1249,
      128,
      y => 0.45 + 1.5 * bump(y - EYE.y, 0.016) + 1.4 * bump(y - MOUTH.y, 0.016) + 0.6 * bump(y + 0.03, 0.02),
      [EYE.y, MOUTH.y]
    );
  const points = [],
    colors = [],
    rowsOf = [];
  const color = (x, y, side, depth) => {
    const m = y - MOUTH.y,
      width = Math.sqrt(Math.max(0, 1 - (x / (MOUTH.half * 0.98)) ** 2)),
      high = (0.0088 - 0.0018 * bump(x, 0.0035)) * width * (0.75 + 0.25 * look.lips),
      deep = 0.0105 * width * (0.75 + 0.25 * look.lips),
      lip = m >= 0 ? 1 - soft((m - high) / 0.0016 + 0.5) : 1 - soft((-m - deep) / 0.0018 + 0.5),
      blush = bump(Math.abs(x) - 0.041, 0.017) * bump(y + 0.022, 0.017) + 0.8 * bump(x, 0.01) * bump(y + 0.022, 0.009),
      socket = bump(Math.abs(x) - EYE.x, 0.018) * bump(y - EYE.y, 0.011);
    let rgb = [1, 1 - 0.17 * blush - 0.1 * socket, 1 - 0.2 * blush - 0.1 * socket];
    if (width > 0)
      rgb = rgb.map(
        (value, i) => mix(value, look.lipColor[i], lip * Math.min(1, width * 3)) * (1 - 0.65 * bump(m, 0.0011))
      );
    if (depth > 0 && Math.abs(m) < 1e-6) rgb = [0.2, 0.045, 0.04].map(value => value * (1 - depth) ** 1.5);
    // The rim of the lids is dark with lashes.
    if (side !== 0 && Math.abs(y - EYE.y) < 1e-6 && Math.abs(Math.abs(x) - EYE.x) < EYE.half)
      rgb = side > 0 ? [0.09, 0.06, 0.05] : [0.5, 0.33, 0.29];
    return rgb;
  };
  const row = (y, side, depth) => {
    const first = points.length;
    for (const around of turns) {
      points.push([around, y, side, depth]);
      const at = headPoint(around, y, side, 0, look, REST);
      colors.push(...(Math.abs(around) < 1.4 ? color(at[0], y, side, depth) : [1, 1, 1]));
    }
    return first;
  };
  const indices = [];
  const join = (above, below, open) => {
    for (let i = 0; i + 1 < turns.length; i++)
      if (!open || open[i] || open[i + 1])
        indices.push(above + i, below + i, above + i + 1, above + i + 1, below + i, below + i + 1);
  };
  /** Where along a cut row its two copies part. */
  const openAt = y =>
    turns.map(around => {
      const x = headPoint(around, y, 1, 0, look, REST)[0];
      if (Math.cos(around) < 0) return false;
      return y === MOUTH.y ? Math.abs(x) < MOUTH.half * 0.99 : Math.abs(Math.abs(x) - EYE.x) < EYE.half * 0.99;
    });
  const cut = y => y === EYE.y || y === MOUTH.y;
  for (const y of levels)
    rowsOf.push(
      cut(y) ? { y, above: row(y, 1, 0), below: row(y, -1, 0) } : (at => ({ y, above: at, below: at }))(row(y, 0, 0))
    );
  for (let j = 0; j + 1 < rowsOf.length; j++) join(rowsOf[j].below, rowsOf[j + 1].above);
  for (const { y, above, below } of rowsOf) {
    if (above === below) continue;
    // From the upper edge inwards, and from the inside out to the lower edge.
    const steps = y === MOUTH.y ? [0.12, 0.4, 0.75, 1] : [1];
    const open = openAt(y);
    let last = above;
    for (const depth of steps) {
      const next = row(y, 1, depth);
      join(last, next, open);
      last = next;
    }
    last = below;
    for (const depth of steps) {
      const next = row(y, -1, depth);
      join(next, last, open);
      last = next;
    }
  }
  // The two edges of the sheet meet at the back of the head and shade as one; so do the ends of a cut.
  const same = Uint32Array.from(points, (_, i) => (i % turns.length === turns.length - 1 ? i - turns.length + 1 : i));
  for (const { y, above, below } of rowsOf)
    if (above !== below)
      openAt(y).forEach((open, i) => {
        if (!open) same[below + i] = same[above + i];
      });
  return shaped(W, indices, colors, same, TARGETS, REST, s =>
    points.flatMap(([around, y, side, depth]) => headPoint(around, y, side, depth, look, s))
  );
}

const LOOKS = [];
for (const side of ['Left', 'Right']) for (const way of ['Up', 'Down', 'In', 'Out']) LOOKS.push('eyeLook' + way + side);
function eyeGeometry(W, look) {
  const rings = [0, 0.05, 0.1, 0.155, 0.17, 0.24, 0.32, 0.4, 0.455, 0.475, 0.52, 0.62, 0.8, 1.05, 1.4, 1.8],
    around = 40,
    points = [],
    colors = [],
    indices = [];
  for (const sign of [1, -1])
    rings.forEach((angle, j) => {
      for (let i = 0; i <= around; i++) {
        const turn = (i / around) * TAU,
          rays = 0.82 + 0.18 * Math.sin(i * 2.4) * Math.sin(i * 5.1);
        points.push([sign, angle, turn]);
        colors.push(
          ...(angle < 0.16
            ? [0.004, 0.004, 0.005]
            : angle < 0.46
              ? look.iris.map(value => value * rays * mix(1.25, 0.75, (angle - 0.16) / 0.3))
              : angle < 0.48
                ? look.iris.map(value => value * 0.25)
                : [0.78, 0.72 - 0.12 * soft(angle - 0.6), 0.68 - 0.16 * soft(angle - 0.6)])
        );
        if (j > 0 && i < around) {
          const at = points.length - 1,
            above = at - around - 1;
          indices.push(above, above + 1, at, above + 1, at + 1, at);
        }
      }
    });
  const rest = Object.fromEntries(LOOKS.map(name => [name, 0]));
  return shaped(W, indices, colors, undefined, LOOKS, rest, s =>
    points.flatMap(([sign, angle, turn]) => {
      const side = sign > 0 ? 'Left' : 'Right',
        yaw = 0.55 * sign * (s['eyeLookOut' + side] - s['eyeLookIn' + side]),
        pitch = 0.42 * (s['eyeLookDown' + side] - s['eyeLookUp' + side]),
        // The clear front of the eye stands out a little.
        r = EYE.radius * (1 + 0.025 * bump(angle, 0.42));
      const x = Math.sin(angle) * Math.sin(turn) * r,
        y = Math.sin(angle) * Math.cos(turn) * r,
        z = Math.cos(angle) * r,
        y2 = y * Math.cos(pitch) - z * Math.sin(pitch),
        z2 = y * Math.sin(pitch) + z * Math.cos(pitch);
      return [
        MIDDLE[0] + sign * EYE.x + x * Math.cos(yaw) + z2 * Math.sin(yaw),
        MIDDLE[1] + EYE.y + y2,
        MIDDLE[2] + look.eyeDepth + z2 * Math.cos(yaw) - x * Math.sin(yaw)
      ];
    })
  );
}

/** Brows: short tufts of hair along a curve above the eye, moved with the skin beneath them. */
function browGeometry(W, look) {
  const names = TARGETS.filter(name => name.startsWith('brow')),
    hairs = [],
    indices = [];
  for (const sign of [1, -1])
    for (let i = 0; i < 150; i++) {
      const t = i / 150,
        lift = ((i * 7) % 11) / 11 - 0.5,
        x = mix(0.0095, 0.0525, t),
        y = 0.0198 + 0.0055 * Math.sin(Math.min(1, t * 1.25) * 2.2) - 0.0035 * t + lift * mix(0.0052, 0.0018, t),
        lean = mix(0.4, 1.35, soft(t * 2.2));
      hairs.push([sign * x, y, sign * Math.sin(lean) * 0.0062, Math.cos(lean) * 0.0046, 0.00075 * look.browThick]);
    }
  hairs.forEach((_, i) => indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 3, i * 4 + 2, i * 4 + 1));
  const on = (x, y, lift, s) => {
    // The angle whose point of the head has this x.
    let low = -1.5,
      high = 1.5;
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2;
      if (headPoint(middle, y, 0, 0, look, REST)[0] < x) low = middle;
      else high = middle;
    }
    const at = headPoint(low, y, 0, 0, look, s);
    return [at[0] * (1 + lift * 4), at[1], at[2] + lift];
  };
  const corners = hairs.flatMap(([x, y, dx, dy, wide]) => {
    const length = Math.hypot(dx, dy),
      wx = (dy / length) * wide,
      wy = (-dx / length) * wide;
    return [
      [x - wx, y - wy, 0.0004],
      [x + wx, y + wy, 0.0004],
      [x + dx - wx * 0.2, y + dy - wy * 0.2, 0.0016],
      [x + dx + wx * 0.2, y + dy + wy * 0.2, 0.0016]
    ];
  });
  return shaped(W, indices, undefined, undefined, names, REST, s =>
    corners.flatMap(([x, y, lift]) => on(x, y, lift, s))
  );
}

/** Teeth in two arches and a tongue; the lower ones go with the jaw. */
function mouthGeometry(W) {
  const points = [],
    colors = [],
    indices = [];
  const ball = (cx, cy, cz, rx, ry, rz, lower, color, power) => {
    const first = points.length,
      square = value => Math.sign(value) * Math.abs(value) ** power;
    for (let j = 0; j <= 8; j++)
      for (let i = 0; i <= 12; i++) {
        const polar = (j / 8) * Math.PI,
          turn = (i / 12) * TAU;
        points.push([
          cx + rx * square(Math.sin(polar) * Math.sin(turn)),
          cy + ry * square(Math.cos(polar)),
          cz + rz * square(Math.sin(polar) * Math.cos(turn)),
          lower
        ]);
        colors.push(...color);
      }
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < 12; i++) {
        const at = first + j * 13 + i;
        indices.push(at, at + 13, at + 1, at + 1, at + 13, at + 14);
      }
  };
  for (const lower of [0, 1])
    for (let i = 0; i < 12; i++) {
      const t = (i - 5.5) / 5.5,
        size = lower ? 0.0024 : Math.abs(i - 5.5) < 1 ? 0.0039 : 0.0031,
        x = Math.sin(t * 1.05) * 0.0235,
        z = 0.0735 - (1 - Math.cos(t * 1.05)) * 0.036;
      ball(x, MOUTH.y + (lower ? -0.0062 : 0.0045), z, size, 0.0052, 0.0022, lower, [0.8, 0.74, 0.62], 0.55);
    }
  ball(0, MOUTH.y - 0.009, 0.053, 0.016, 0.005, 0.021, 1, [0.5, 0.17, 0.15], 1);
  return shaped(W, indices, colors, undefined, ['jawOpen'], { jawOpen: 0 }, s =>
    points.flatMap(([x, y, z, lower]) => {
      const [y2, z2] = swing(y, z, lower * s.jawOpen);
      return [x + MIDDLE[0], y2 + MIDDLE[1], z2 + MIDDLE[2]];
    })
  );
}

/**
 * Gives a figure of the example kit a face that moves, in place of its own head. Returns the node its meshes are
 * under, which goes with the head bone.
 */
export function giveFace(W, figure, options = {}) {
  const look = {
    width: 1,
    jaw: 0.22,
    nose: 1,
    brow: 1,
    lips: 1,
    chin: 1,
    eyes: 1,
    browThick: 1,
    eyeDepth: 0.0708,
    lipColor: [0.72, 0.36, 0.34],
    iris: [0.2, 0.1, 0.045],
    skin: 0xd3a184,
    hair: 0x2a1c14,
    ...options
  };
  // The kit's own head goes. It is the first sheet of the skin, and the neck after it begins lower down.
  const old = figure.meshes.skin,
    index = old.geometry.index.data,
    position = old.geometry.getAttribute('position').data,
    kept = [];
  let neck = 0;
  while (position[neck * 3 + 1] > 1.5) neck++;
  for (let i = 0; i < index.length; i++) if (index[i] >= neck) kept.push(index[i]);
  const body = new W.Geometry3D();
  for (const [name, attribute] of old.geometry.attributes) body.setAttribute(name, attribute);
  body.setIndex(Uint32Array.from(kept));
  old.geometry = body;

  if (look.shortHair) {
    const mesh = figure.meshes.hair,
      places = mesh.geometry.getAttribute('position').data,
      all = mesh.geometry.index.data,
      left = [];
    for (let i = 0; i < all.length; i += 3)
      if (places[all[i] * 3 + 1] > 1.63) left.push(all[i], all[i + 1], all[i + 2]);
    const short = new W.Geometry3D();
    for (const [name, attribute] of mesh.geometry.attributes) short.setAttribute(name, attribute);
    short.setIndex(Uint32Array.from(left));
    mesh.geometry = short;
  }

  const node = new W.Object3D();
  node.name = 'face';
  node.setPosition(0, -1.6, -0.01);
  figure.bones.head.addChild(node);
  const part = (name, geometry, material) => {
    const mesh = new W.Mesh3D(geometry, W.createStandardMaterial3D({ metallic: 0, vertexColors: true, ...material }));
    mesh.name = name;
    mesh.castShadow = name === 'face skin';
    mesh.receiveShadow = true;
    node.addChild(mesh);
  };
  part('face skin', skinGeometry(W, look), { color: look.skin, roughness: 0.52 });
  part('eyes', eyeGeometry(W, look), { roughness: 0.06 });
  part('brows', browGeometry(W, look), { color: look.hair, roughness: 0.6, side: 'double', vertexColors: false });
  part('mouth', mouthGeometry(W), { roughness: 0.25 });
  return node;
}
