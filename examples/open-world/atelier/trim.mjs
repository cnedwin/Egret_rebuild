// SPDX-License-Identifier: Apache-2.0
// The sash follows the torso. Its clasp and studs each follow their mounting point.
// Curves use the same metre-scale coordinates as the cloth before fitting.
import { sleeveCap } from '../kit/figure.mjs';
import { fitBodyShape } from './body.mjs';

const tau = Math.PI * 2;
const colors = [
  [0x153c3a, 0x41776c, 0xe0bb7d, 0x71d0ad, 0x281e20],
  [0x361625, 0x862436, 0xe4b55d, 0xe44540, 0x25191a],
  [0x163342, 0x457384, 0xb7cfd1, 0x359d95, 0x1a202a],
  [0x272b32, 0x65362a, 0xc79a57, 0x9d4332, 0x261d1c]
];
const linear = (rgb) => [16, 8, 0].map((n) => (((rgb >> n) & 255) / 255) ** 2.2);

// Weld the seam of each loop. Each batch needs a single material and one draw.
function surface() {
  const positions = [],
    indices = [],
    colors = [];
  function rings(segments, count, point, rgb) {
    const start = positions.length / 3;
    for (let j = 0; j < count; j++) {
      for (let i = 0; i < segments; i++) {
        positions.push(...point((i * tau) / segments, j));
        colors.push(...rgb);
        if (j === 0) continue;
        const a = start + (j - 1) * segments + i,
          b = i + 1 === segments ? a + 1 - segments : a + 1;
        indices.push(a, b, a + segments, b, b + segments, a + segments);
      }
    }
  }
  function stone(x, y, z, rx, ry, rz, rgb, sides = 12) {
    rings(
      sides,
      7,
      (a, j) => {
        const b = (j / 6 - 0.5) * 3.128;
        return [x + rx * Math.sin(a) * Math.cos(b), y + ry * Math.sin(b), z + rz * Math.cos(a) * Math.cos(b)];
      },
      rgb
    );
  }
  return { rings, stone, data: { positions, colors, indices } };
}

export function addTrim(W, figure, id) {
  if (!Number.isInteger(id) || !colors[id]) throw new RangeError('Unknown trim palette');
  const [silk, weave, metal, gem, leather] = colors[id].map(linear);
  const { map } = fitBodyShape(figure.shape, { tailored: figure.measurements.tailored });
  const bones = figure.bones,
    parts = [],
    covered = new Set();
  const material = W.createStandardMaterial3D({
    color: 0xffffff,
    roughness: 0.48,
    metallic: 0.29,
    side: 'double',
    vertexColors: true
  });
  function attach(name, parent, sheet, underRobe = false) {
    const mesh = parent.addChild(new W.Mesh3D(W.createGeometry3D(sheet.data), material));
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    parts.push(mesh);
    if (underRobe) covered.add(mesh);
    return mesh;
  }
  // Share the rest skeleton. Bind in the unposed support's own frame so
  // equipping a sash midway through a bow cannot move its attachment.
  function bind(mesh, origin, supports, blend) {
    const p = mesh.geometry.getAttribute('position').data,
      n = p.length / 3;
    const joints = new Uint16Array(4 * n),
      weights = new Float32Array(4 * n);
    const index = supports.map((b) => figure.skeleton.bones.indexOf(b));
    for (let i = 0; i < n; i++) {
      const value = Math.min(index.length - 1, Math.max(0, blend(p[i * 3], p[i * 3 + 1], i)));
      const a = Math.min(index.length - 2, Math.floor(value));
      joints[i * 4] = index[a];
      joints[i * 4 + 1] = index[a + 1];
      weights[i * 4] = 1 - (value - a);
      weights[i * 4 + 1] = value - a;
    }
    mesh.geometry.setAttribute('joints', new W.Attribute3D(joints, 4));
    mesh.geometry.setAttribute('weights', new W.Attribute3D(weights, 4));
    mesh.bind(figure.skeleton, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...origin, 1]);
  }
  // Construct in the bone's bind space, even when the figure is already posing.
  function wrap(sheet, part, base, side, count) {
    const fit = (x, y, z) => (map ? map(part, [x, y, z], side) : [x, y, z]);
    const center = fit(...base);
    function at(x, y, z) {
      const p = fit(x, y, z);
      return [p[0] - center[0], p[1] - center[1], p[2] - center[2]];
    }
    function band(rows, rgb) {
      sheet.rings(
        count,
        rows.length,
        (a, j) => {
          const [y, rx, rz, x = 0, z = 0, scallop = 0] = rows[j];
          return at(x + Math.sin(a) * rx, y + scallop * Math.cos(8 * a), z + Math.cos(a) * rz);
        },
        rgb
      );
    }
    return { band, at };
  }

  const sash = surface();
  const { band, at } = wrap(sash, 'trunk', [0, 0.98, 0], null, 72);
  // Reserve room for the crossed lapel. The skirt flares just under the
  // sash. Follow it only at the hem to leave space for the lowered elbows.
  const waist = [0.169, 0.164, 0.174, 0.174][id];
  const depth = id < 2 ? 0.137 : 0.144;
  const belt = (y, lift = 0, wave = 0) => {
    const t = (y - 1.004) / 0.081;
    const hem = Math.max(0, 1 - t * 2.1) ** 2;
    return [
      y,
      waist + 0.006 * (0.46 - t) + 0.006 * hem + lift,
      depth + 0.005 * (0.46 - t) + 0.005 * hem + lift,
      0,
      0,
      wave
    ];
  };
  band(
    [
      belt(1.002, -0.024),
      belt(1.006),
      belt(1.015),
      belt(1.026),
      belt(1.047),
      belt(1.068),
      belt(1.086),
      belt(1.087, -0.028)
    ],
    silk
  );
  band([belt(1.01, 0.002), belt(1.015, 0.002)], metal);
  band([belt(1.024, 0.002, 0.005), belt(1.043, 0.002, 0.005), belt(1.06, 0.002, 0.005)], weave);
  band([belt(1.074, 0.001), belt(1.079, 0.001)], metal);
  // Gilt studs all round, with a scalloped jade-and-brass clasp at the front.
  const studsStart = sash.data.positions.length / 3;
  const studHeight = 1.042;
  const studY = at(0, studHeight, 0)[1];
  for (let i = 1; i < 18; i++) {
    const a = (i * tau) / 18;
    sash.stone(
      ...at((waist + 0.002) * Math.sin(a), studHeight, (depth + 0.002) * Math.cos(a)),
      0.006,
      0.008,
      0.006,
      metal,
      7
    );
  }
  const claspStart = sash.data.positions.length / 3;
  const [x, y, z] = at(0, 1.04, depth + 0.003);
  sash.stone(x, y, z, 0.049, 0.038, 0.011, metal, 18);
  sash.stone(x, y, z + 0.007, 0.042, 0.031, 0.009, silk, 18);
  for (let i = 0; i < 8; i++) {
    const a = (i * tau) / 8;
    sash.stone(x + 0.029 * Math.sin(a), y + 0.021 * Math.cos(a), z + 0.014, 0.009, 0.007, 0.004, metal, 8);
  }
  sash.stone(x, y, z + 0.018, 0.017, 0.016, 0.009, gem);
  const beltMesh = attach('sash', bones.hips, sash, true);
  const lower = bones.spine1.position[1],
    higher = bones.spine2.position[1];
  bind(beltMesh, [0, figure.measurements.hipY, 0], [bones.hips, bones.spine1, bones.spine2], (_, height, i) => {
    // Only the fabric bends vertex by vertex. A deep bow can otherwise fold the stone
    // through its setting. The shell, inlays and jade share the clasp centre's weights.
    const h = i < studsStart ? height : i < claspStart ? studY : y;
    return h < lower ? h / lower : 1 + (h - lower) / higher;
  });

  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    // A short cloud collar. The inner edge lies under the tunic. The outer
    // lobe follows the upper arm, with two narrow rows of embroidered scallops.
    const mantle = surface();
    const shoulder = wrap(mantle, 'arm', [s * 0.18, 1.44, -0.01], side, 48);
    const section = sleeveCap(s);
    const weights = [];
    // Follow the sleeve up to its last ring. Roll the inner lip under the
    // tunic, beyond the end of the sleeve, without leaving a visible rim.
    function cape(a, t, r = 0) {
      const edge = 0.006 * Math.cos(a * 5 + s * 0.3) - 0.009 * s * Math.sin(a);
      const v = Math.max(0, (0.94 - t) * 0.26);
      const {
        ring: [x, y, z, wide, deep],
        weight
      } = section(v);
      const roll = Math.max(0, (t - 0.94) / 0.08);
      const room = 0.01 + r;
      weights[mantle.data.positions.length / 3] = weight;
      return shoulder.at(
        x - 0.013 * s * roll + (wide + room) * (1 - 0.98 * roll) * Math.sin(a),
        y + 0.009 * t * t + edge * (1 - t) - 0.019 * roll * roll,
        z + (deep + room) * (1 - 0.98 * roll) * Math.cos(a)
      );
    }
    function border(levels, rgb) {
      mantle.rings(60, levels.length, (a, j) => cape(a, ...levels[j]), rgb);
    }
    border(
      [
        [0, -0.026],
        [0.009],
        [0.18],
        [0.35],
        [0.54],
        [0.66],
        [0.78],
        [0.86],
        [0.9],
        [0.94],
        [0.97],
        [1],
        [1.02, -0.014]
      ],
      weave
    );
    border(
      [
        [0.012, 0.001],
        [0.16, 0.001],
        [0.3, 0.001]
      ],
      silk
    );
    border(
      [
        [0.042, 0.002],
        [0.068, 0.002]
      ],
      metal
    );
    border(
      [
        [0.28, 0.002],
        [0.302, 0.002]
      ],
      metal
    );
    // A pair of offset vines meet at the gold stitches.
    for (const sign of [-1, 1]) {
      mantle.rings(96, 2, (a, j) => cape(a, 0.157 + 0.061 * sign * Math.sin(6 * a) + j * 0.017, 0.0025), metal);
    }
    // At this station the sleeve is entirely on the upper arm. Each stud
    // is a rigid inset, with the same support across all of its vertices.
    for (let k = 0; k < 12; k++) {
      const at = cape((k * tau) / 12, 0.165, 0.0025);
      mantle.stone(...at, 0.0037, 0.0042, 0.0037, gem, 6);
      while (weights.length < mantle.data.positions.length / 3) weights.push(1);
    }
    const armTop = [s * 0.18, 1.44, -0.01];
    const origin = map ? map('arm', armTop, side) : armTop;
    const upper = bones['upperArm' + side];
    bind(
      attach('mantle' + side, upper, mantle, true),
      origin,
      [bones['clavicle' + side], upper],
      (_, __, i) => weights[i]
    );

    const cuff = surface();
    const arm = wrap(cuff, 'arm', [s * 0.25, 1.16, -0.01], side, 24);
    const wrist = (t, r = 0) => [
      0.915 + t * 0.132,
      0.038 + 0.008 * t + r,
      0.044 + 0.008 * t + r,
      s * (0.298 - 0.028 * t),
      0.013 - 0.016 * t
    ];
    arm.band(
      [wrist(0, -0.026), wrist(0.021, -0.004), wrist(0.18), wrist(0.62), wrist(0.95, 0.004), wrist(1, -0.012)],
      leather
    );
    arm.band([wrist(0.12, 0.002), wrist(0.57, 0.002), wrist(0.84, 0.004)], silk);
    for (const t of [0.129, 0.815, 0.916]) arm.band([wrist(t, 0.005), wrist(t + 0.027, 0.005)], metal);
    // Gathered silk falls over the top of the fitted wrist guard.
    cuff.rings(
      48,
      6,
      (a, j) => {
        const t = [0.916, 0.95, 1.027, 1.143, 1.29, 1.31][j];
        const fold = Math.cos(a * 8 + 0.45 * t);
        const [h, rx, rz, cx, cz] = wrist(t, [0.003, 0.005, 0.006, 0.005, 0.002, -0.011][j] + 0.002 * fold);
        return arm.at(cx + rx * Math.sin(a), h + 0.004 * fold, cz + rz * Math.cos(a));
      },
      weave
    );
    const m = wrist(0.48, 0.002);
    cuff.stone(...arm.at(m[3], m[0], m[4] + m[2]), 0.012, 0.018, 0.005, metal, 8);
    cuff.stone(...arm.at(m[3], m[0], m[4] + m[2] + 0.004), 0.008, 0.012, 0.006, gem, 8);
    attach('bracer' + side, bones['foreArm' + side], cuff, true);

    // A leather shaft tapers through the calf, compresses in two folds
    // above the heel and fits under the vamp. The lining rolls over at the top.
    const calf = surface();
    const leg = wrap(calf, 'leg', [s * 0.105, 0.51, 0], side, 28);
    const row = (y, w, d, z = -0.018) => {
      const taper = 0.004 * Math.max(0, Math.min(1, (y - 0.125) / 0.065));
      return [y, w - taper, d - taper, s * 0.11, z];
    };
    const hide = leather.map((v, k) => v * [1.28, 1.33, 1.45][k]);
    const seam = metal.map((v, i) => v * [0.28, 0.34, 0.4][i]);
    leg.band(
      [
        row(0.061, 0.034, 0.035),
        row(0.082, 0.041, 0.046),
        row(0.104, 0.044, 0.048),
        row(0.117, 0.049, 0.053),
        row(0.122, 0.046, 0.05),
        row(0.131, 0.052, 0.057),
        row(0.138, 0.051, 0.058),
        row(0.15, 0.056, 0.062, -0.015),
        row(0.183, 0.058, 0.063, -0.015),
        row(0.211, 0.062, 0.066),
        row(0.25, 0.067, 0.073, -0.021),
        row(0.282, 0.068, 0.074, -0.021),
        row(0.315, 0.066, 0.072, -0.019),
        row(0.32, 0.064, 0.068),
        row(0.32, 0.048, 0.052)
      ],
      hide
    );
    leg.band(
      [
        row(0.276, 0.069, 0.076, -0.021),
        row(0.284, 0.07, 0.077, -0.021),
        row(0.312, 0.069, 0.075, -0.019),
        row(0.321, 0.067, 0.072),
        row(0.322, 0.053, 0.058)
      ],
      silk
    );
    leg.band([row(0.308, 0.07, 0.076, -0.019), row(0.312, 0.07, 0.076, -0.019)], seam);
    // Two narrow diagonal folds of dark fabric tied around the lower calf.
    for (const dir of [-1, 1]) {
      calf.rings(
        28,
        2,
        (a, j) => {
          const y = 0.204 + dir * 0.032 * Math.sin(a) + 0.013 * j;
          const depth = 0.062 + 0.16 * (y - 0.166) + (dir + 1) * 0.001;
          return leg.at(s * 0.11 + (depth - 0.005) * Math.sin(a), y, -0.018 + depth * Math.cos(a));
        },
        silk
      );
    }
    attach('gaiter' + side, bones['shin' + side], calf);

    // The whole shoe follows the ankle, from heel to toe. Horizontal
    // half-width, upper height and sole lift are independent at each station.
    const shoe = surface();
    const foot = wrap(shoe, 'leg', [s * 0.11, 0.09, -0.02], side, 24);
    const last = [
      [-0.079, 0.001, 0.042, 0],
      [-0.076, 0.021, 0.072, 0],
      [-0.067, 0.036, 0.099, 0],
      [-0.049, 0.044, 0.121, 0],
      [-0.028, 0.047, 0.135, 0],
      [-0.009, 0.048, 0.137, 0.001],
      [0.011, 0.047, 0.128, 0.004],
      [0.03, 0.045, 0.112, 0.006],
      [0.05, 0.044, 0.088, 0.005],
      [0.069, 0.045, 0.074, 0.002],
      [0.09, 0.049, 0.064, 0],
      [0.113, 0.052, 0.059, 0],
      [0.134, 0.051, 0.056, 0],
      [0.15, 0.047, 0.055, 0.001],
      [0.164, 0.039, 0.052, 0.002],
      [0.174, 0.028, 0.047, 0.004],
      [0.18, 0.016, 0.041, 0.006],
      [0.183, 0.001, 0.033, 0.007]
    ];
    const center = s * 0.111;
    shoe.rings(
      21,
      last.length,
      (angle, j) => {
        const [z, width, top, lift] = last[j];
        const a = (angle * 21) / 40 - Math.PI / 2;
        const floor = 0.014 + lift;
        return foot.at(center - width * Math.sin(a), floor + (top - floor) * Math.cos(a) ** 0.74, z);
      },
      hide
    );
    // A flat, dark sole and low-contrast welt give the foot a real ground plane.
    function sole(layers, color) {
      shoe.rings(
        last.length * 2,
        layers.length,
        (angle, j) => {
          const k = Math.round((angle * (last.length * 2)) / tau),
            outer = k < last.length;
          const [z, width, , lift] = last[outer ? last.length - k - 1 : k - last.length];
          const [y, factor] = layers[j];
          return foot.at(center + (outer ? 1 : -1) * width * factor, y + lift, z);
        },
        color
      );
    }
    sole(
      [
        [0.002, 0.001],
        [0.002, 0.97],
        [0.004, 1.04],
        [0.014, 1.045],
        [0.017, 0.97],
        [0.017, 0.001]
      ],
      linear(0x19141b)
    );
    sole(
      [
        [0.009, 1.052],
        [0.014, 1.057],
        [0.015, 1.014]
      ],
      linear(0x8a7059)
    );
    attach('toecap' + side, bones['foot' + side], shoe);
  }
  // The new shoes replace the proxy boot geometry instead of stacking over it.
  const proxy = figure.meshes.boots,
    previous = proxy.visible;
  function visible(show, robe = false) {
    for (const part of parts) part.visible = show && !(robe && covered.has(part));
    proxy.visible = previous && !show;
  }
  visible(true);
  return visible;
}
