// SPDX-License-Identifier: Apache-2.0
// Whole people for the `together` example: a skinned body of 256 bones in silk, a face with 52 shapes that blends 32 of
// them, hair in cards and eyes, each part in the material made for it.
import { giveAllShapes } from '../face/shapes.mjs';
import { giveFace } from '../film/head.mjs';
import { createEye, createEyeMap, createHair, createHairMaps, hairline } from './person.mjs';

const COATS = [
  [0.2, 0.02, 0.03],
  [0.025, 0.06, 0.13],
  [0.035, 0.085, 0.05],
  [0.26, 0.19, 0.1],
  [0.09, 0.035, 0.12],
  [0.4, 0.37, 0.31]
];
/** The middle of the head and of the left eye in the space of the face, as film/head.mjs has them. */
const MIDDLE = [0, 1.7, 0.012],
  EYE = [0.0315, 0.004, 0.0708],
  EYE_SIZE = 0.0122 / 0.0125,
  FLESH = [0.62, 0.36, 0.25],
  HAIR = [0.045, 0.028, 0.02];
/** Speech, a smile that is stronger on one side, and a look about: 32 shapes. */
const SPEECH = {
  jawOpen: 0.3,
  mouthLowerDownLeft: 0.5,
  mouthLowerDownRight: 0.46,
  mouthUpperUpLeft: 0.4,
  mouthUpperUpRight: 0.34,
  mouthStretchLeft: 0.24,
  mouthStretchRight: 0.2,
  mouthShrugUpper: 0.16,
  mouthRollLower: 0.12,
  mouthLeft: 0.14,
  jawLeft: 0.08
};
const SMILE = {
  mouthSmileLeft: 0.7,
  mouthSmileRight: 0.5,
  cheekSquintLeft: 0.5,
  cheekSquintRight: 0.4,
  mouthDimpleLeft: 0.4,
  mouthDimpleRight: 0.3,
  eyeSquintLeft: 0.3,
  eyeSquintRight: 0.25,
  noseSneerLeft: 0.2,
  noseSneerRight: 0.15,
  cheekPuff: 0.1
};
const LOOK = {
  browInnerUp: 0.4,
  browOuterUpLeft: 0.5,
  browOuterUpRight: 0.35,
  browDownRight: 0.12,
  eyeLookInLeft: 0.3,
  eyeLookOutRight: 0.3,
  eyeLookUpLeft: 0.15,
  eyeLookUpRight: 0.15,
  eyeBlinkLeft: 0.1,
  eyeBlinkRight: 0.08
};

/** Under the hair the scalp takes its colour, so that no skin shows between the cards. */
function paintScalp(geometry) {
  const places = geometry.getAttribute('position').data,
    colors = geometry.getAttribute('color').data;
  for (let i = 0; i < places.length; i += 3)
    if (places[i + 1] - MIDDLE[1] > hairline(places[i] - MIDDLE[0], places[i + 2] - MIDDLE[2]) + 0.004)
      for (let c = 0; c < 3; c++) colors[i + c] = HAIR[c] / FLESH[c];
}
/** Makes `count` people and adds them to the scene, each with `object`, `figure`, `faces`, `materials` and `update`. */
export function addVillagers(lab, W, count) {
  const picture = (image, colorSpace) => new W.Texture3D(image, { colorSpace, anisotropy: 8 }),
    shape = ({ tangents, ...arrays }) => {
      const geometry = W.createGeometry3D(arrays);
      if (tangents) geometry.setAttribute('tangent', new W.Attribute3D(new Float32Array(tangents), 4));
      return geometry;
    };
  const strands = Object.fromEntries(
      Object.entries(createHairMaps(lab.seeded(7), { color: HAIR })).map(([name, image]) => [
        name,
        picture(image, name === 'map' ? 'srgb' : 'linear')
      ])
    ),
    iris = picture(createEyeMap(lab.seeded(8)), 'srgb'),
    ball = shape(createEye(24, 32)),
    locks = shape(createHair(lab.seeded(11), { cards: 700, segments: 12, back: 0.085 }));
  let faceGeometries;
  return Array.from({ length: count }, (_, i) => {
    const figure = lab.kit.addFigure({ triangles: 60000, bones: 256, phase: i * 1.7 }),
      { meshes, bones, object } = figure;
    const face = giveFace(W, figure);
    // Everyone has the same face, so its shapes are worked out and uploaded once.
    if (faceGeometries)
      face.children.forEach((mesh, at) => {
        mesh.geometry = faceGeometries[at];
        mesh.syncMorphWeights();
      });
    else {
      faceGeometries = giveAllShapes(W, face).map(mesh => mesh.geometry);
      paintScalp(faceGeometries[0]);
    }
    const faces = [...face.children],
      [skinMesh, drawnEyes, , mouth] = faces;
    mouth.receiveShadow = false;
    drawnEyes.visible = false;
    for (const mesh of faces) mesh.maxMorphInfluences = 32;

    const skin = W.createSkinMaterial3D({
        color: FLESH,
        vertexColors: true,
        roughness: 0.48,
        thickness: 0.04,
        curvature: 12
      }),
      body = W.createSkinMaterial3D({ color: FLESH, roughness: 0.52, thickness: 0.014, curvature: 60 }),
      coat = W.createSilkMaterial3D({
        normalMap: meshes.coat.material.normalMap,
        color: COATS[i % 6],
        roughness: 0.55,
        side: 'double'
      }),
      hair = W.createHairMaterial3D(strands),
      eyes = W.createEyeMaterial3D({ map: iris });
    skinMesh.material = skin;
    meshes.skin.material = body;
    meshes.coat.material = coat;
    // Cards take the place of the figure's cap of hair.
    meshes.hair.visible = false;
    const head = new W.Object3D();
    head.setPosition(...MIDDLE);
    face.addChild(head);
    const add = (geometry, material, parent = head) => {
      const mesh = new W.Mesh3D(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.addChild(mesh);
      return mesh;
    };
    add(locks, hair).setScale(1.04, 1.06, 1.03);
    const balls = [1, -1].map(side => {
      const mesh = add(ball, eyes);
      mesh.setPosition(side * EYE[0], EYE[1], EYE[2]);
      mesh.setScale(EYE_SIZE, EYE_SIZE, EYE_SIZE);
      return mesh;
    });
    const player = W.createFacePlayer3D(face, { idle: false }),
      shade = W.createCharacterHead3D(head, { materials: [skin, hair, eyes] });
    const materials = [skin, body, coat, hair, eyes];
    return {
      object,
      figure,
      bones,
      faces,
      materials,
      update(time) {
        const at = time + i * 0.7;
        figure.update(time);
        player.layer('speech').set(SPEECH).weight = 0.5 + 0.5 * Math.sin(at * 9) * Math.sin(at * 3.1 + 1);
        player.layer('smile').set(SMILE).weight = 0.6 + 0.3 * Math.sin(at * 1.3);
        player.layer('look').set(LOOK).weight = 1;
        player.show();
        for (const eye of balls) eye.setRotation(-0.04, 0.14 * Math.sin(at * 0.7), 0);
        shade.update();
      }
    };
  });
}
