// SPDX-License-Identifier: Apache-2.0
// The two people of the film, as actors: the example kit's figures, whose movement is baked into clips, with faces.
import { giveFace } from './head.mjs';

const RATE = 15;
/** A clip of what `pose(time)` does to the bones, sampled fifteen times a second; bones that stay are left out. */
function bake(W, name, bones, duration, pose) {
  const count = Math.round(duration * RATE) + 1,
    times = Array.from({ length: count }, (_, i) => (i / (count - 1)) * duration),
    turns = bones.map(() => []),
    hips = [];
  for (const time of times) {
    pose(time);
    bones.forEach((bone, i) => {
      const turn = [...bone.quaternion],
        last = turns[i].slice(-4);
      const flip = last.length > 0 && turn.reduce((sum, value, k) => sum + value * last[k], 0) < 0 ? -1 : 1;
      turns[i].push(...turn.map(value => value * flip));
    });
    hips.push(...bones[0].position);
  }
  const tracks = [{ targetName: 'hips', path: 'position', times, values: hips }];
  turns.forEach((values, i) => {
    const moves = values.some((value, k) => Math.abs(value - values[k % 4]) > 1e-4);
    tracks.push({
      targetName: bones[i].name,
      path: 'quaternion',
      times: moves ? times : [0],
      values: moves ? values : values.slice(0, 4)
    });
  });
  return W.createAnimationClip3D({ name, duration, tracks });
}

/** A clip from a few poses of a few bones, in radians. */
function posed(W, name, bones, keys) {
  const probe = new W.Object3D();
  return W.createAnimationClip3D({
    name,
    duration: keys.at(-1)[0],
    tracks: Object.keys(keys[0][1]).map(bone => ({
      targetName: bones[bone].name,
      path: 'quaternion',
      times: keys.map(([time]) => time),
      values: keys.flatMap(([, pose]) => {
        probe.setRotation(...pose[bone]);
        return [...probe.quaternion];
      })
    }))
  });
}

/** One person: the figure, its face player and what a cutscene's `actors` takes. */
export function createPerson(lab, name, { place, turn, phase, look, shawl, ...figureOptions }) {
  const W = lab.world3d,
    figure = lab.kit.addFigure({ triangles: 60000, bones: 128, phase, ...figureOptions });
  figure.object.name = name;
  figure.object.setPosition(...place);
  figure.object.setRotation(0, turn, 0);
  giveFace(W, figure, { skin: figureOptions.skin, hair: figureOptions.hair, ...look });

  // A shawl over the shoulders, wound high about the neck.
  const folds = [
    [0.052, 1.575],
    [0.078, 1.578],
    [0.092, 1.55],
    [0.086, 1.525],
    [0.108, 1.512],
    [0.128, 1.485],
    [0.19, 1.45],
    [0.226, 1.39],
    [0.238, 1.33],
    [0.228, 1.33]
  ];
  const cloth = new W.Mesh3D(
    W.createLatheGeometry3D(
      folds.map(([radius, y]) => [radius, y - 1.33]),
      { segments: 64 }
    ),
    W.createStandardMaterial3D({ ...lab.kit.cloth, color: shawl, roughness: 1, side: 'double' })
  );
  const at = cloth.geometry.getAttribute('position');
  for (let i = 0; i < at.data.length; i += 3) {
    const around = Math.atan2(at.data[i], at.data[i + 2]),
      low = Math.max(0, 0.22 - at.data[i + 1]) / 0.22,
      fold = 1 + 0.025 * Math.sin(around * 7 + at.data[i + 1] * 30) + 0.02 * low * Math.sin(around * 13);
    at.data[i] *= fold;
    at.data[i + 2] *= fold * (1 - 0.32 * low);
  }
  at.touch();
  cloth.geometry.computeNormals();
  cloth.name = 'shawl';
  cloth.castShadow = cloth.receiveShadow = true;
  figure.bones.spine3.addChild(cloth);

  const bones = Object.values(figure.bones),
    pose = speed => time => {
      figure.speed = speed;
      figure.update(time);
      // The kit's people look about; these two look at each other.
      if (speed === 0)
        figure.bones.head.setRotation(0.02 * Math.sin(time * 1.6), 0.03 * Math.sin(time * 0.6 + phase), 0);
      else figure.bones.head.setRotation(0, 0, 0);
    };
  const still = { spine3: [0, 0, 0], neck2: [0, 0, 0], head: [0, 0, 0] };
  const clips = [
    bake(W, 'stand', bones, 20, pose(0)),
    bake(W, 'walk', bones, 4, pose(1)),
    posed(W, 'nod', figure.bones, [
      [0, still],
      [0.35, { spine3: [0.03, 0, 0], neck2: [0.12, 0, 0], head: [0.2, 0, 0] }],
      [0.7, { spine3: [0, 0, 0], neck2: [0.02, 0, 0], head: [-0.03, 0, 0] }],
      [1.2, still]
    ]),
    posed(W, 'give', figure.bones, [
      [
        0,
        {
          spine3: [0.04, -0.08 * Math.sign(turn), 0],
          neck2: [0.1, 0, 0],
          head: [0.2, 0, 0],
          upperArmL: [-0.15, 0, 0.08],
          upperArmR: [-0.15, 0, -0.08],
          foreArmL: [-0.4, 0, 0],
          foreArmR: [-0.4, 0, 0]
        }
      ],
      [
        0.9,
        {
          spine3: [0.07, -0.1 * Math.sign(turn), 0],
          neck2: [0.12, 0, 0],
          head: [0.22, 0, 0],
          // The arm nearer to the camera reaches out.
          upperArmL: turn > 0 ? [-0.15, 0, 0.08] : [-0.62, 0, -0.05],
          upperArmR: turn > 0 ? [-0.62, 0, 0.05] : [-0.15, 0, -0.08],
          foreArmL: turn > 0 ? [-0.4, 0, 0] : [-0.95, 0, 0],
          foreArmR: turn > 0 ? [-0.95, 0, 0] : [-0.4, 0, 0]
        }
      ],
      [
        2.4,
        {
          spine3: [0.04, 0, 0],
          neck2: [0.04, 0, 0],
          head: [0.04, 0, 0],
          upperArmL: turn > 0 ? [-0.1, 0, 0.08] : [-0.5, 0, 0],
          upperArmR: turn > 0 ? [-0.5, 0, 0] : [-0.1, 0, -0.08],
          foreArmL: turn > 0 ? [-0.3, 0, 0] : [-1, 0, 0],
          foreArmR: turn > 0 ? [-1, 0, 0] : [-0.3, 0, 0]
        }
      ]
    ])
  ];
  pose(0)(0);
  return { figure, clips, root: figure.object, stand: pose(0) };
}
