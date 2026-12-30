// SPDX-License-Identifier: Apache-2.0
// The rest of the 52 face shapes for the head of the film. That head joins the shapes of both sides into one target and
// leaves out what the film does not need; here every shape is a target of its own, as on a head made for capture. The
// joined ones are parted down the middle of the face, and the missing ones are small moves of the skin about the mouth,
// the cheeks, the nose and the lids.
const bump = (x, width) => Math.exp(-((x / width) ** 2));
const soft = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Places of the film's head, measured from its middle, in metres. */
const MIDDLE = [0, 1.7, 0.012],
  EYE = [0.0315, 0.004],
  MOUTH_Y = -0.0565,
  CORNER = 0.0245;

/** How each missing shape moves a point: (x, m above the mouth, y, face 0 to 1, low 0 to 1 along with the jaw). */
function moves() {
  const out = {
    jawForward: p => [0, 0, 0.0075 * p.low],
    mouthClose: p => {
      const lip = bump(p.x, 0.024) * bump(p.m + 0.003, 0.01) * p.face;
      return [0, (0.0055 * p.low - 0.001 * (1 - p.low)) * lip, 0];
    },
    mouthRollUpper: p => {
      const lip = bump(p.x, 0.021) * bump(p.m - 0.005, 0.0062) * p.face * (1 - p.low);
      return [0, -0.0035 * lip, -0.0055 * lip];
    },
    mouthShrugLower: p => {
      const chin = bump(p.x, 0.02) * bump(p.m + 0.026, 0.015) * p.face;
      return [0, 0.0055 * chin, 0.003 * chin];
    },
    mouthShrugUpper: p => {
      const lip = bump(p.x, 0.018) * bump(p.m - 0.006, 0.009) * p.face * (1 - p.low);
      return [0, 0.0042 * lip, 0.0022 * lip];
    },
    cheekPuff: p => {
      const cheek = bump(Math.abs(p.x) - 0.041, 0.019) * bump(p.y + 0.047, 0.022) * p.face;
      return [Math.sign(p.x) * 0.0065 * cheek, 0, 0.0075 * cheek];
    },
    tongueOut: p => {
      const lip = bump(p.x, 0.014) * bump(p.m + 0.006, 0.0065) * p.face * p.low;
      return [0, -0.002 * lip, 0.003 * lip];
    }
  };
  for (const [side, sign] of [
    ['Left', 1],
    ['Right', -1]
  ]) {
    out['jaw' + side] = p => [0.0075 * sign * p.low, 0, 0];
    out['mouth' + side] = p => [0.009 * sign * bump(p.x, 0.034) * bump(p.m, 0.019) * p.face, 0, 0];
    out['mouthDimple' + side] = p => {
      const corner = bump(p.x - sign * (CORNER + 0.004), 0.009) * bump(p.m, 0.0095) * p.face;
      return [0.0042 * sign * corner, 0.001 * corner, -0.0058 * corner];
    };
    out['mouthLowerDown' + side] = p => [
      0,
      -0.0066 * bump(p.x - sign * 0.011, 0.0125) * bump(p.m + 0.006, 0.011) * p.face * p.low,
      0
    ];
    out['mouthUpperUp' + side] = p => [
      0,
      0.0062 * bump(p.x - sign * 0.011, 0.0125) * bump(p.m - 0.006, 0.011) * p.face * (1 - p.low),
      0
    ];
    out['noseSneer' + side] = p => {
      const wing = bump(p.x - sign * 0.0125, 0.0085) * bump(p.y + 0.018, 0.0135) * p.face;
      return [0, 0.0058 * wing, 0.0012 * wing];
    };
    const lid = p => bump(p.x - sign * EYE[0], 0.015) * p.face;
    out['eyeLookUp' + side] = p => [0, 0.0019 * lid(p) * bump(p.y - EYE[1] - 0.011, 0.006), 0];
    out['eyeLookDown' + side] = p => [0, -0.0021 * lid(p) * bump(p.y - EYE[1] - 0.011, 0.006), 0];
    out['eyeLookIn' + side] = p => [-0.0011 * sign * lid(p) * bump(p.y - EYE[1], 0.012), 0, 0];
    out['eyeLookOut' + side] = p => [0.0011 * sign * lid(p) * bump(p.y - EYE[1], 0.012), 0, 0];
  }
  return out;
}

/** Unit normals; points of `same` place share one, so that the seam at the back of the head stays closed. */
function normalsOf(positions, indices, same) {
  const sums = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
    const [ux, uy, uz] = [0, 1, 2].map(k => positions[b + k] - positions[a + k]),
      [vx, vy, vz] = [0, 1, 2].map(k => positions[c + k] - positions[a + k]);
    const turned = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const corner of [a, b, c]) for (let k = 0; k < 3; k++) sums[same[corner / 3] * 3 + k] += turned[k];
  }
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const at = same[i / 3] * 3,
      length = Math.hypot(sums[at], sums[at + 1], sums[at + 2]) || 1;
    for (let k = 0; k < 3; k++) normals[i + k] = sums[at + k] / length;
  }
  return normals;
}

/** Part a target that moves both sides into one for each; they add up to it. */
function parted({ name, position, normal }, places) {
  return [
    ['Left', 1],
    ['Right', -1]
  ].map(([side, sign]) => {
    const share = value => soft(0.5 + (sign * value) / 0.014),
      part = values => values.map((value, i) => value * share(places[i - (i % 3)]));
    return { name: name + side, position: part(position), normal: part(normal) };
  });
}

/** Gives the face made by `giveFace` a target for every one of the 52 shapes. Returns its meshes. */
export function giveAllShapes(W, face) {
  const meshes = face.children,
    skin = meshes.find(mesh => mesh.name === 'face skin'),
    brows = meshes.find(mesh => mesh.name === 'brows');
  const joined = target => !W.FACE_SHAPES_3D.includes(target.name);
  for (const mesh of [skin, brows]) {
    const places = mesh.geometry.getAttribute('position').data;
    mesh.geometry.setMorphTargets(
      mesh.geometry.morphTargets.flatMap(target => (joined(target) ? parted(target, places) : [target]))
    );
  }

  const { geometry } = skin,
    places = geometry.getAttribute('position').data,
    indices = geometry.index.data,
    jaw = geometry.morphTargets.find(target => target.name === 'jawOpen').position,
    seam = new Map(),
    same = Uint32Array.from({ length: places.length / 3 }, (_, i) => {
      if (places[i * 3 + 2] > 0) return i;
      const key = [0, 1, 2].map(k => Math.round(places[i * 3 + k] * 1e5)).join();
      if (!seam.has(key)) seam.set(key, i);
      return seam.get(key);
    }),
    rest = normalsOf(places, indices, same);
  // The jaw's own target tells how far a point goes along with it, and so the lower lip from the upper.
  const chin = 0.0205;
  const targets = [...geometry.morphTargets];
  for (const [name, move] of Object.entries(moves())) {
    const moved = new Float32Array(places.length);
    for (let i = 0; i < places.length; i += 3) {
      const x = places[i] - MIDDLE[0],
        y = places[i + 1] - MIDDLE[1],
        z = places[i + 2] - MIDDLE[2],
        low = Math.min(1, Math.hypot(jaw[i], jaw[i + 1], jaw[i + 2]) / chin);
      moved.set(move({ x, y, m: y - MOUTH_Y, face: soft(z / 0.05), low }), i);
    }
    const turned = normalsOf(
      places.map((value, i) => value + moved[i]),
      indices,
      same
    );
    targets.push({ name, position: moved, normal: turned.map((value, i) => value - rest[i]) });
  }
  geometry.setMorphTargets(targets);
  for (const mesh of meshes) mesh.syncMorphWeights();
  return meshes;
}
