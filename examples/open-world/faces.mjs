// SPDX-License-Identifier: Apache-2.0
// A head with all 52 face shapes that speaks, smiles and looks about at once: 32 shapes are in motion together. A mesh
// blends 8 of them unless it asks for more, and the face player leaves the weakest out.
import { giveFace } from './film/head.mjs';
import { giveAllShapes } from './face/shapes.mjs';

/** Speech over a smile that is stronger on one side: 32 of the 52 shapes. */
const SPEECH = {
  jawOpen: 0.4,
  mouthLowerDownLeft: 0.62,
  mouthLowerDownRight: 0.58,
  mouthUpperUpLeft: 0.66,
  mouthUpperUpRight: 0.52,
  mouthStretchLeft: 0.24,
  mouthStretchRight: 0.2,
  mouthShrugUpper: 0.16,
  mouthRollLower: 0.12,
  mouthLeft: 0.18,
  jawLeft: 0.1
};
const SMILE = {
  mouthSmileLeft: 0.85,
  mouthSmileRight: 0.6,
  cheekSquintLeft: 0.7,
  cheekSquintRight: 0.5,
  mouthDimpleLeft: 0.56,
  mouthDimpleRight: 0.36,
  eyeSquintLeft: 0.46,
  eyeSquintRight: 0.34,
  noseSneerLeft: 0.44,
  noseSneerRight: 0.3,
  cheekPuff: 0.14
};
const LOOK = {
  browInnerUp: 0.5,
  browOuterUpLeft: 0.8,
  browOuterUpRight: 0.46,
  browDownRight: 0.16,
  eyeLookInLeft: 0.54,
  eyeLookOutRight: 0.54,
  eyeLookUpLeft: 0.22,
  eyeLookUpRight: 0.22,
  eyeBlinkLeft: 0.08,
  eyeBlinkRight: 0.06
};
const CALM = { mouthSmileLeft: 0.35, mouthSmileRight: 0.3, browInnerUp: 0.2, jawOpen: 0.08 };

export default {
  title: 'Faces / 五十二个表情形状',
  toggles: [
    { key: 'more', label: 'Up to 32 shapes at once / 同时最多 32 个形状', on: true },
    { key: 'sixteen', label: 'Up to 16 instead / 改成最多 16 个', on: false },
    { key: 'talk', label: 'Movement / 动作', on: true },
    { key: 'calm', label: 'Only four shapes / 只动四个形状', on: false },
    { key: 'twelve', label: 'Twelve people / 十二个人', on: false },
    { key: 'shadows', label: 'Shadows / 阴影', on: true }
  ],
  setup(lab) {
    const { kit, renderer, scene, world3d: W } = lab;
    const { createFacePlayer3D } = lab.need('createFacePlayer3D');
    const sunWay = [-0.55, 0.62, 0.7];
    renderer.exposure = 0.85;
    kit.addSky({ sun: sunWay, intensity: 0.9 });
    kit.addGround({ size: 60, color: 0x7f8a80, tile: 3 });
    const sun = kit.addSun({ direction: sunWay, cascades: 2, distance: 14 });

    // A scarf wound about the neck, the same for everyone.
    const scarf = W.createLatheGeometry3D(
      [
        [0.04, 0.225],
        [0.07, 0.236],
        [0.088, 0.21],
        [0.082, 0.186],
        [0.104, 0.174],
        [0.12, 0.15],
        [0.15, 0.115],
        [0.176, 0.07],
        [0.18, 0.03],
        [0.168, 0.03]
      ],
      { segments: 72 }
    );
    const at = scarf.getAttribute('position');
    for (let i = 0; i < at.data.length; i += 3) {
      const around = Math.atan2(at.data[i], at.data[i + 2]),
        fold = 1 + 0.03 * Math.sin(around * 6 + at.data[i + 1] * 40);
      at.data[i] *= fold;
      at.data[i + 2] *= fold * (1 - 0.8 * Math.max(0, 0.16 - at.data[i + 1]));
    }
    at.touch();
    scarf.computeNormals();
    const cloth = W.createStandardMaterial3D({ ...kit.cloth, color: 0x7c3b35, roughness: 1, side: 'double' });

    const people = [];
    let geometries;
    const addPerson = (x, z, turn) => {
      const figure = kit.addFigure({ triangles: 20000, bones: 128, coat: 0x37504f, hair: 0x2a1c14, phase: x + z });
      figure.object.setPosition(x, 0, z);
      figure.object.setRotation(0, turn, 0);
      const face = giveFace(W, figure, { skin: 0xd3a184, hair: 0x2a1c14 });
      // Everyone has the same face, so the shapes are worked out and uploaded once.
      if (geometries)
        face.children.forEach((mesh, i) => {
          mesh.geometry = geometries[i];
          mesh.syncMorphWeights();
        });
      else geometries = giveAllShapes(W, face).map(mesh => mesh.geometry);
      const wound = new W.Mesh3D(scarf, cloth);
      wound.receiveShadow = true;
      // The sheet of the scarf closes behind the neck.
      wound.setRotation(0, Math.PI, 0);
      figure.bones.spine3.addChild(wound);
      figure.update(0);
      people.push({ figure, meshes: face.children, player: createFacePlayer3D(face, { idle: false }) });
    };
    addPerson(0, 0, 0);
    const [first] = people;
    for (let i = 1; i < 12; i++) {
      const row = Math.floor((i + 3) / 5);
      addPerson((((i + 3) % 5) - 2) * 0.62 + (row % 2) * 0.2, -0.35 - row * 0.7, 0);
    }
    lab.note('shapes of the face', first.meshes[0].geometry.morphTargets.length);
    lab.note('vertices of the face', first.meshes[0].geometry.vertexCount);
    lab.camera.fov = 26;
    lab.look([0.16, 1.7, 0.86], [0.005, 1.665, 0.02]);

    let time = 0;
    const show = () => {
      const talk = lab.isOn('talk'),
        calm = lab.isOn('calm');
      people.forEach(({ player }, i) => {
        const at = time + i * 0.7,
          speech = talk ? 0.55 + 0.45 * Math.sin(at * 9) * Math.sin(at * 3.1 + 1) : 1,
          smile = talk ? 0.75 + 0.25 * Math.sin(at * 1.3) : 1;
        player.layer('speech').set(calm ? CALM : SPEECH).weight = speech;
        player.layer('smile').set(calm ? {} : SMILE).weight = smile;
        player.layer('look').set(calm ? {} : LOOK).weight = 1;
        player.show();
      });
      lab.note('shapes left out', first.player.leftOut);
    };
    lab.onFrame(dt => {
      if (lab.isOn('talk')) time += dt;
      show();
    });
    lab.onToggle((key, on) => {
      if (key === 'shadows') sun.castShadow = on;
      if (key === 'twelve') for (const { figure } of people.slice(1)) figure.object.visible = on;
      const most = lab.isOn('more') ? 32 : lab.isOn('sixteen') ? 16 : 8;
      for (const { meshes } of people) for (const mesh of meshes) mesh.maxMorphInfluences = most;
      lab.note('shapes blended at once', most);
    });
  }
};
