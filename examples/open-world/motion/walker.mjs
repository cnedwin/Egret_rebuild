// SPDX-License-Identifier: Apache-2.0
// A person who walks a circle with a pole weapon in both hands. The clips are made in code: the feet are planted on the
// circle first and the legs solved to reach them, and the hips carry the travel, so root motion has something true to
// take. Everything else is laid on top in the order the engine's guide gives. No page or renderer is needed.
import { createFigure } from '../kit/figure.mjs';

const TAU = Math.PI * 2;
/** The walk: strides (two steps each) round the circle, its radius, and the seconds a stride takes. */
export const WALK = Object.freeze({ strides: 8, radius: 1.5, seconds: 1.05 });
const KEYS = 48,
  /** The share of a stride a foot is on the ground, and where in it the body passes over the foot. */
  STANCE = 0.6,
  MIDDLE = 0.29,
  /** From the ankle to the ball of the foot and to the heel, in the foot's own axes. */
  BALL = [0, -0.075, 0.13],
  HEEL = [0, -0.085, -0.07];

const smooth = t => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
const step = (from, to, t) => smooth(Math.min(1, Math.max(0, (t - from) / (to - from))));
const add = (a, b) => a.map((value, i) => value + b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => v.map(value => value / Math.hypot(...v));

/** A turn to a heading, and then a pitch about the turned sideways axis: positive tips forward. */
const facing = (W, heading, pitch) =>
  W.quatMultiply(
    [0, 0, 0, 1],
    W.quatFromEuler([0, 0, 0, 1], 0, heading, 0),
    W.quatFromEuler([0, 0, 0, 1], pitch, 0, 0)
  );
const turnTo = (node, turn) => node.setQuaternion(...turn);

/** Where the body is after `strides` strides: its place on the ground and its heading. It starts at 0 facing +Z. */
export function onCircle(strides, side = 0) {
  const heading = (strides / WALK.strides) * TAU,
    r = WALK.radius - side;
  return { heading, place: [WALK.radius - Math.cos(heading) * r, 0, Math.sin(heading) * r] };
}

/** The ankle of a foot `strides` into the walk. `side` is 1 for the left; the right foot is half a stride behind. */
function ankle(W, strides, side) {
  const along = strides - (side > 0 ? 0 : 0.5),
    whole = Math.floor(along),
    phase = along - whole;
  const planted = (count, pitch) => {
    // The foot rolls over its heel, lies flat, then rolls over its ball: that point does not move.
    const { heading, place } = onCircle(count + (side > 0 ? 0 : 0.5) + MIDDLE, side * 0.085),
      turn = facing(W, heading, pitch),
      flat = facing(W, heading, 0),
      pivot = pitch < 0 ? HEEL : BALL;
    const from = W.vec3TransformQuat([0, 0, 0], pivot, flat),
      to = W.vec3TransformQuat([0, 0, 0], pivot, turn);
    return { at: [0, 1, 2].map(i => place[i] + (i === 1 ? 0.09 : 0) + from[i] - to[i]), pitch, heading };
  };
  const strike = -0.3,
    leave = 0.62;
  if (phase < STANCE)
    return planted(
      whole,
      strike * (1 - step(0, 0.1, phase)) + leave * Math.max(0, (phase - 0.34) / (STANCE - 0.34)) ** 2
    );
  const t = (phase - STANCE) / (1 - STANCE),
    a = planted(whole, leave),
    b = planted(whole + 1, strike),
    go = smooth(t);
  return {
    at: [0, 1, 2].map(i => mix(a.at[i], b.at[i], go) + (i === 1 ? 0.06 * Math.sin(Math.PI * t) ** 2 : 0)),
    pitch: mix(leave, strike, step(0.05, 0.9, t)),
    heading: mix(a.heading, b.heading, go)
  };
}

/** The pole in the axes of the chest: its direction, and how the hands lie on it. The left hand is `APART` further up. */
const POLE = unit([0.4, 0.82, 0.24]),
  RIGHT_HAND = [-0.17, -0.31, 0.27],
  APART = 0.4,
  /** From a hand's joint to the middle of what it grips; mirrored for the left hand. */
  GRIP = [0.03, -0.088, 0.004];
function gripTurn(W, fingers) {
  const away = fingers.map((value, i) => value - POLE[i] * W.vec3Dot(fingers, POLE)),
    y = unit(away).map(value => -value),
    x = cross(y, POLE);
  return W.quatFromRotationMatrix([0, 0, 0, 1], [...x, 0, ...y, 0, ...POLE, 0, 0, 0, 0, 1]);
}

/** Makes the clips on a figure of the same bones: the walk, a breath, a blow taken on the shoulder. */
function makeClips(W, bones) {
  const figure = createFigure(W, { cloth: {} }, { triangles: 2000, bones }),
    b = figure.bones,
    names = Object.keys(b).filter(name => !/^(coat|hair|spare)|Twist|jaw|eye/.test(name)),
    times = Array.from({ length: KEYS + 1 }, (_, i) => (i / KEYS) * WALK.seconds),
    turns = Object.fromEntries(names.map(name => [name, []])),
    hips = [];
  const rest = () => names.forEach(name => b[name].setRotation(0, 0, 0));
  const legs = ['L', 'R'].map(side => W.createLimbIK3D(b['foot' + side], { rotationWeight: 1, hinge: [1, 0, 0] })),
    arm = W.createLimbIK3D(b.handR, { rotationWeight: 1 });
  const sides = [1, -1];
  const curl = () => {
    for (const name of names) {
      const finger = /^finger(\d)(\d)([LR])$/.exec(name);
      if (!finger) continue;
      const s = finger[3] === 'L' ? -1 : 1;
      if (finger[1] === '0') b[name].setRotation(finger[2] === '0' ? -0.2 : 0, 0, s * [0.9, 0.7, 0.7][finger[2]]);
      else b[name].setRotation(0, 0, s * [0.95, 1.25, 1][finger[2]]);
    }
  };
  for (let key = 0; key <= KEYS; key++) {
    const t = key / KEYS,
      { heading, place } = onCircle(t),
      swing = Math.cos((t - 0.05) * TAU);
    rest();
    curl();
    const lean = Math.sin((t - 0.05) * TAU) * 0.02;
    b.hips.setPosition(
      place[0] + Math.cos(heading) * lean,
      0.922 - Math.cos((t - 0.05) * 2 * TAU) * 0.016,
      place[2] - Math.sin(heading) * lean
    );
    hips.push(...b.hips.position);
    turnTo(b.hips, facing(W, heading - swing * 0.07, 0.03));
    b.spine1.setRotation(0.02, swing * 0.05, 0);
    b.spine2.setRotation(0.02, swing * 0.05, 0);
    b.spine3.setRotation(0.02, swing * 0.05, 0);
    b.neck2.setRotation(-0.03, -swing * 0.05, 0);
    b.head.setRotation(-0.03, -swing * 0.03, 0);
    // Without the other hand on the pole, the left arm swings as in any walk.
    b.upperArmL.setRotation(0.1 + swing * 0.35, 0, 0.1);
    b.foreArmL.setRotation(-0.35 + swing * 0.12, 0, 0);
    figure.object.updateWorldMatrices();
    const way = [Math.sin(heading), 0, Math.cos(heading)];
    legs.forEach((leg, i) => {
      const foot = ankle(W, t, sides[i]);
      leg.target = foot.at;
      leg.rotation = facing(W, foot.heading, foot.pitch);
      leg.pole = add(foot.at, [way[0] * 3, 0.5, way[2] * 3]);
      leg.update(1);
      b['toe' + 'LR'[i]].setRotation(-Math.max(0, foot.pitch) * 0.8, 0, 0);
    });
    const chest = b.spine3.matrixWorld,
      sway = [0.006 * swing, 0.008 * Math.cos((t - 0.05) * 2 * TAU), 0];
    arm.target = W.vec3TransformMat4([0, 0, 0], add(RIGHT_HAND, sway), chest);
    arm.rotation = W.quatMultiply([0, 0, 0, 1], turnOf(W, b.spine3), gripTurn(W, [0.45, -0.1, 0.9]));
    arm.pole = W.vec3TransformMat4([0, 0, 0], [-0.7, -0.6, -0.5], chest);
    arm.update(1);
    for (const name of names) {
      const q = [...b[name].quaternion],
        list = turns[name],
        last = list.length - 4;
      // Neighbouring keys on one side of the sphere, so that they blend the short way.
      const flip = last >= 0 && q.reduce((sum, value, i) => sum + value * list[last + i], 0) < 0;
      list.push(...(flip ? q.map(value => -value) : q));
    }
  }
  const walk = W.createAnimationClip3D({
    name: 'walk',
    tracks: [
      { targetName: 'hips', path: 'position', times, values: hips },
      ...names.map(name => ({ targetName: name, path: 'quaternion', times, values: turns[name] }))
    ]
  });
  /** Joints that turn by [x, y, z] times a curve; the curve starts at 0, so the first frame is the reference. */
  const pulse = (name, seconds, curve, joints) => {
    const at = Array.from({ length: 33 }, (_, i) => (i / 32) * seconds);
    return W.createAdditiveClip3D(
      W.createAnimationClip3D({
        name,
        tracks: Object.entries(joints).map(([targetName, turn]) => ({
          targetName,
          path: 'quaternion',
          times: at,
          values: at.flatMap(t => {
            const amount = curve(t / seconds);
            return [...W.quatFromEuler([0, 0, 0, 1], ...turn.map(value => value * amount))];
          })
        }))
      })
    );
  };
  const breath = pulse('breath', 3, t => 0.5 - 0.5 * Math.cos(t * TAU), {
    spine2: [-0.035, 0, 0],
    spine3: [-0.045, 0, 0],
    clavicleL: [0, 0, 0.07],
    clavicleR: [0, 0, -0.07],
    neck2: [0.05, 0, 0]
  });
  const blow = pulse('blow', 0.8, t => step(0, 0.12, t) * (1 - step(0.14, 1, t)), {
    spine1: [-0.14, -0.12, 0.08],
    spine2: [-0.16, -0.16, 0.08],
    spine3: [-0.14, -0.2, 0.06],
    neck2: [0.2, 0.12, 0],
    head: [0.22, 0.1, -0.1]
  });
  return { walk, breath, blow };
}
function turnOf(W, node) {
  let q = [0, 0, 0, 1];
  for (let at = node; at; at = at.parent) q = W.quatMultiply([0, 0, 0, 1], at.quaternion, q);
  return q;
}

/** A lock of hair or a ribbon: joints down a line, and a tapering skin around them. */
function strand(W, parent, name, { at, down, joints, width, thick, taper, material }) {
  const bones = [],
    points = [at];
  for (let i = 0; i < joints; i++) {
    const bone = new W.Bone3D(),
      place = down((i + 1) / joints),
      from = points[i];
    bone.name = `${name}_${i}`;
    bone.setPosition(...(i === 0 ? at : from.map((value, k) => value - points[i - 1][k])));
    (bones[i - 1] ?? parent).addChild(bone);
    bones.push(bone);
    points.push(add(at, place));
  }
  // The skin is bound in the axes of the figure, where every joint of the rest pose is only a place.
  const base = W.vec3TransformMat4([0, 0, 0], [0, 0, 0], parent.matrixWorld);
  const rings = joints * 4,
    round = 10,
    out = { positions: [], normals: [], uvs: [], indices: [] },
    joint = [],
    weight = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings,
      i = Math.min(joints - 1, Math.floor(t * joints)),
      f = t * joints - i,
      center = points[i].map((value, k) => base[k] + mix(value, points[i + 1][k], f)),
      size = taper(t);
    for (let k = 0; k <= round; k++) {
      const a = (k / round) * TAU,
        x = Math.cos(a),
        z = Math.sin(a);
      out.positions.push(center[0] + x * width * size, center[1], center[2] + z * thick * size);
      out.normals.push(...unit([x * thick, 0, z * width]));
      out.uvs.push(k / round, t * 3);
      // Halfway along a link it is that link's alone; at a joint the two beside it share.
      const near = f < 0.5 ? Math.max(0, i - 1) : Math.min(joints - 1, i + 1),
        share = Math.abs(f - 0.5);
      joint.push(i, near, 0, 0);
      weight.push(1 - share, share, 0, 0);
    }
  }
  for (let r = 0; r < rings; r++)
    for (let k = 0; k < round; k++) {
      const a = r * (round + 1) + k,
        c = a + round + 1;
      out.indices.push(a, a + 1, c, a + 1, c + 1, c);
    }
  const geometry = W.createGeometry3D(out);
  geometry.setAttribute('joints', new W.Attribute3D(new Uint16Array(joint), 4));
  geometry.setAttribute('weights', new W.Attribute3D(new Float32Array(weight), 4));
  const mesh = new W.Mesh3D(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return { bones, mesh };
}

const clips = new WeakMap();
/** Builds the walker. `update(seconds)` runs a frame; the parts of the stack are there to switch and to tune. */
export function createWalker(W, kit, { triangles = 60000, bones = 160 } = {}) {
  const figure = createFigure(W, kit, { triangles, bones, coat: 0x35506b, hair: 0x1d1512, skin: 0xc68e6d }),
    { object, bones: b } = figure;
  // The kit has posed it; springs, look and strands are all set up in the rest pose.
  for (const bone of figure.skeleton.bones) bone.setRotation(0, 0, 0);
  b.hips.setPosition(0, 0.98, 0);
  const white = W.createStandardMaterial3D({ color: 0xe9e4dc, roughness: 0.25 }),
    dark = W.createStandardMaterial3D({ color: 0x1b120c, roughness: 0.15 }),
    ball = W.createSphereGeometry3D({ radius: 0.0125, widthSegments: 20, heightSegments: 14 }),
    iris = W.createSphereGeometry3D({ radius: 0.0082, widthSegments: 16, heightSegments: 10 });
  for (const side of ['L', 'R']) {
    const eye = new W.Mesh3D(ball, white),
      pupil = new W.Mesh3D(iris, dark);
    pupil.setPosition(0, 0, 0.0064);
    b['eye' + side].addChild(eye);
    eye.addChild(pupil);
  }

  // The weapon hangs from the right hand; the place for the left one is a node on it.
  const weapon = new W.Object3D(),
    gripAt = (s, node) => node.setPosition(s * GRIP[0], GRIP[1], GRIP[2]);
  weapon.name = 'weapon';
  gripAt(1, weapon);
  b.handR.addChild(weapon);
  const wood = W.createStandardMaterial3D({ color: 0x5a2f1c, roughness: 0.5 }),
    steel = W.createStandardMaterial3D({ color: 0xaeb4ba, roughness: 0.28, metallic: 1 }),
    brass = W.createStandardMaterial3D({ color: 0xb98a3c, roughness: 0.35, metallic: 1 });
  const piece = (geometry, material, z) => {
    const mesh = new W.Mesh3D(geometry, material);
    mesh.setRotation(Math.PI / 2, 0, 0);
    mesh.setPosition(0, 0, z);
    mesh.castShadow = mesh.receiveShadow = true;
    weapon.addChild(mesh);
    return mesh;
  };
  const rod = (radius, height) =>
    W.createCylinderGeometry3D({ radiusTop: radius, radiusBottom: radius, height, radialSegments: 20 });
  piece(rod(0.0135, 1.75), wood, 0.32);
  piece(rod(0.019, 0.05), brass, 1.2);
  piece(rod(0.019, 0.04), brass, -0.55);
  const blade = piece(
    W.createCylinderGeometry3D({ radiusTop: 0, radiusBottom: 0.042, height: 0.34, radialSegments: 4 }),
    steel,
    1.39
  );
  blade.setScale(1, 1, 0.22);
  // Where the left hand's joint must be, seen from the pole, for its palm to close round the pole.
  const grip = new W.Object3D(),
    rightTurn = gripTurn(W, [0.45, -0.1, 0.9]),
    leftTurn = gripTurn(W, [-0.75, -0.1, 0.65]),
    back = [-rightTurn[0], -rightTurn[1], -rightTurn[2], rightTurn[3]],
    turn = W.quatMultiply([0, 0, 0, 1], back, leftTurn),
    off = W.vec3TransformQuat([0, 0, 0], [-GRIP[0], GRIP[1], GRIP[2]], turn);
  grip.name = 'left grip';
  grip.setPosition(-off[0], -off[1], APART - off[2]);
  turnTo(grip, turn);
  weapon.addChild(grip);

  object.updateWorldMatrices();
  // Long hair, two ribbons from the tie, and a sash at the belt.
  const hair = W.createStandardMaterial3D({ color: 0x1d1512, roughness: 0.42 }),
    silk = W.createStandardMaterial3D({ color: 0xb3202a, roughness: 0.55, side: 'double' }),
    loose = [];
  const hang = (parent, name, options) => {
    const made = strand(W, parent, name, options);
    loose.push(made);
    return made.bones[0];
  };
  const locks = [-2, -1, 0, 1, 2].map(i =>
    hang(b.head, 'lock' + i, {
      at: [i * 0.02, 0.09 - Math.abs(i) * 0.012, -0.118 + Math.abs(i) * 0.006],
      down: t => [i * 0.022 * t, -0.62 * t, -0.05 * Math.sin(Math.min(1, t * 2.2) * 1.57)],
      joints: 7,
      width: 0.026,
      thick: 0.017,
      taper: t => Math.sqrt(Math.max(0, 1 - t)) * (0.75 + 0.5 * Math.min(1, t * 5)),
      material: hair
    })
  );
  const ribbons = [-1, 1].map(i =>
    hang(b.head, 'ribbon' + i, {
      at: [i * 0.03, 0.095, -0.135],
      down: t => [i * 0.1 * t, -0.74 * t, -0.07 * Math.sin(Math.min(1, t * 2) * 1.57)],
      joints: 8,
      width: 0.021,
      thick: 0.0016,
      taper: () => 1,
      material: silk
    })
  );
  const sashes = [-1, 1].map(i =>
    hang(b.hips, 'sash' + i, {
      at: [0.04 + i * 0.022, 0.05, 0.142],
      down: t => [i * 0.02 * t, -0.6 * t, 0.05 * t],
      joints: 7,
      width: 0.024,
      thick: 0.0016,
      taper: () => 1,
      material: silk
    })
  );
  const belt = new W.Mesh3D(rod(1, 1), silk);
  belt.setScale(0.166, 0.045, 0.134);
  belt.setPosition(0, 0.055, 0);
  belt.castShadow = belt.receiveShadow = true;
  b.hips.addChild(belt);
  object.updateWorldMatrices();
  for (const { bones: chain, mesh } of loose) {
    object.addChild(mesh);
    mesh.bind(new W.Skeleton3D(chain));
  }

  if (!clips.has(W)) clips.set(W, new Map());
  if (!clips.get(W).has(bones)) clips.get(W).set(bones, makeClips(W, bones));
  const { walk, breath, blow } = clips.get(W).get(bones);

  // From here on it is what a game writes. The order of the stack is the order of the body: travel, what is laid
  // over the walk, the gaze, the hand that has to stay on the weapon after all of that, then cloth and hair.
  const mixer = new W.AnimationMixer3D(object);
  mixer.clipAction(walk).play();
  const travel = W.createRootMotion3D(mixer, { bone: 'hips' }),
    layer = W.createAdditiveLayer3D(object),
    look = W.createLookAt3D(object, {
      joints: [
        { joint: 'spine3', share: 0.12 },
        { joint: 'neck2', share: 0.28 },
        { joint: 'head', share: 0.42 }
      ],
      eyes: ['eyeL', 'eyeR']
    }),
    elbow = new W.Object3D(),
    hand = W.createLimbIK3D(b.handL, { target: grip, pole: elbow, rotationWeight: 1 });
  elbow.setPosition(0.7, -0.6, -0.3);
  b.spine3.addChild(elbow);
  layer.clipAction(breath).play();
  const hit = layer.clipAction(blow);
  hit.loop = 'once';

  const capsule = (joint, radius, start, end) => ({ joint, radius, start, end });
  const torso = [
      capsule('spine3', 0.115, [-0.075, 0.05, -0.005], [0.075, 0.05, -0.005]),
      capsule('spine2', 0.125, [-0.05, 0.05, 0.002], [0.05, 0.05, 0.002]),
      capsule('hips', 0.122, [-0.045, 0.06, 0], [0.045, 0.06, 0])
    ],
    skull = [capsule('head', 0.103, [0, 0.105, -0.004]), capsule('neck1', 0.062, [0, -0.02, 0], [0, 0.1, 0])],
    arms = ['L', 'R'].flatMap(side => {
      const s = side === 'L' ? 1 : -1;
      return [
        capsule('upperArm' + side, 0.062, [0, 0, 0], [s * 0.07, -0.28, 0]),
        capsule('foreArm' + side, 0.05, [0, 0, 0], [s * 0.05, -0.23, 0.02])
      ];
    }),
    legs = ['L', 'R'].flatMap(side => [
      capsule('thigh' + side, 0.092, [0, -0.02, 0], [0, -0.42, 0]),
      capsule('shin' + side, 0.066, [0, 0, 0], [0, -0.36, -0.015])
    ]),
    // Between the thighs, so that neither sash nor coat is drawn into the gap that closes at the next step.
    lap = capsule('hips', 0.1, [0.02, -0.06, 0.03], [0.02, -0.5, 0.05]),
    seat = capsule('hips', 0.135, [-0.045, -0.05, -0.003], [0.045, -0.05, -0.003]),
    colliders = [...skull, ...torso, ...arms, ...legs, lap, seat];
  const upper = [...skull, ...torso, ...arms],
    lower = [torso[2], seat, ...legs],
    front = [...lower, lap],
    chains = [
      ...locks.map(root => ({ root, colliders: upper, radius: 0.014, stiffness: 14, damping: 2.5, drag: 1.2 })),
      ...ribbons.map(root => ({ root, colliders: upper, radius: 0.012, stiffness: 0, damping: 0.8, drag: 4 })),
      ...sashes.map(root => ({
        root,
        colliders: front,
        radius: 0.012,
        stiffness: 12,
        damping: 3,
        drag: 1,
        friction: 0
      })),
      ...figure.skeleton.bones
        .filter(bone => /^coat\d+_0$/.test(bone.name))
        .map((root, i, all) => ({
          root,
          // The coat is open in front: its last strip has none beside it.
          beside: all[i + 1],
          colliders: front,
          radius: 0.025,
          stiffness: 25,
          damping: 3,
          drag: 0.9,
          gravity: 0.8
        })),
      ...figure.skeleton.bones
        // The hair on the forehead is a cap; only what hangs behind the ears swings.
        .filter(bone => /^hair\d+_0$/.test(bone.name) && bone.position[2] < 0)
        .map(root => ({
          root,
          colliders: skull,
          radius: 0.004,
          stiffness: 200,
          damping: 6,
          gravity: 0.3,
          maxAngle: 0.5
        }))
    ],
    springs = W.createSpringBones3D(object, { chains, colliders });
  const on = { travel: true };
  const stack = W.createPoseStack3D(mixer, [
    {
      update() {
        if (!on.travel) return;
        travel.update();
        travel.applyTo(object);
      },
      restore() {}
    },
    layer,
    look,
    hand,
    springs
  ]);
  return {
    figure,
    object,
    weapon,
    grip,
    mixer,
    travel,
    layer,
    look,
    hand,
    hit,
    springs,
    colliders,
    chains,
    on,
    breathing: layer.clipAction(breath),
    update: seconds => stack.update(seconds)
  };
}

/** The balls of the feet at each step of a lap, for marks on the ground: a planted foot must cover its mark. */
export function stepMarks() {
  const marks = [];
  for (let i = 0; i < WALK.strides * 2; i++) {
    const side = i % 2 ? -1 : 1,
      { heading, place } = onCircle(i / 2 + MIDDLE, side * 0.085);
    marks.push({ heading, at: [place[0] + Math.sin(heading) * BALL[2], 0, place[2] + Math.cos(heading) * BALL[2]] });
  }
  return marks;
}
