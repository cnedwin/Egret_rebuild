// SPDX-License-Identifier: Apache-2.0
// A person near the camera and a dozen in a square: skin, hair, eyes and silk, lit as in life, painted, or on the way
// from one to the other. Each has 256 bones, four of them for a point.
import {
  EYE,
  createCollar,
  createEar,
  createEye,
  createEyeMap,
  createHair,
  createHairMaps,
  createHand,
  createHead,
  createHeadMaps,
  createNeck,
  createRig,
  createRobe,
  createSilkMaps,
  createSleeve
} from './kit/person.mjs';

const STYLES = [0, 0.25, 0.5, 0.75, 1],
  BONES = 256;
const COATS = [
  [0.2, 0.02, 0.03],
  [0.025, 0.06, 0.13],
  [0.035, 0.085, 0.05],
  [0.26, 0.19, 0.1],
  [0.09, 0.035, 0.12],
  [0.4, 0.37, 0.31]
];

export default {
  title: 'Characters / 角色着色',
  toggles: [
    { key: 'materials', label: 'Character materials / 角色材质', on: true },
    { key: 'painted', label: 'Painted / 风格化', on: false },
    { key: 'backlight', label: 'Light from behind / 逆光', on: false },
    { key: 'lineup', label: 'Five styles / 五档并排', on: false },
    { key: 'crowd', label: 'Twelve people / 十二个人', on: false },
    { key: 'turn', label: 'Movement / 动作', on: true }
  ],
  setup(lab) {
    const W = lab.need(
      'Mesh3D',
      'Object3D',
      'Bone3D',
      'Skeleton3D',
      'Texture3D',
      'Attribute3D',
      'Geometry3D',
      'createGeometry3D',
      'createSdfGeometry3D',
      'createSkinMaterial3D',
      'createHairMaterial3D',
      'createEyeMaterial3D',
      'createSilkMaterial3D',
      'createCharacterHead3D'
    );
    Object.assign(W, lab.need('sdfCapsule', 'sdfUnion', 'sdfEllipsoid'));
    const random = lab.seeded(7);
    const picture = (image, colorSpace) => new W.Texture3D(image, { colorSpace, anisotropy: 8 });
    const pictures = images =>
      Object.fromEntries(
        Object.entries(images).map(([name, image]) => [name, picture(image, name === 'map' ? 'srgb' : 'linear')])
      );
    const shape = ({ tangents, ...arrays }) => {
      const geometry = W.createGeometry3D(arrays);
      if (tangents) geometry.setAttribute('tangent', new W.Attribute3D(new Float32Array(tangents), 4));
      return geometry;
    };
    const rig = createRig(W, BONES);
    const skinned = (geometry, part) => {
      const { joints, weights } = rig.weigh(geometry.getAttribute('position').data, part);
      geometry.setAttribute('joints', new W.Attribute3D(joints, 4));
      geometry.setAttribute('weights', new W.Attribute3D(weights, 4));
      return geometry;
    };
    const shifted = (geometry, at) => {
      const position = geometry.getAttribute('position');
      for (let i = 0; i < position.data.length; i++) position.data[i] += at[i % 3];
      position.touch();
      return geometry;
    };

    const maps = pictures(createHeadMaps(random)),
      iris = picture(createEyeMap(random), 'srgb'),
      strands = pictures(createHairMaps(random)),
      cloth = pictures(createSilkMaps());
    const flesh = [0.76, 0.5, 0.38];
    const skin = options => () => W.createSkinMaterial3D({ color: flesh, roughness: 0.5, ...options });
    // The maps of the head hold thickness in shares of 40 mm and bends in shares of 200 per metre.
    const face = () => W.createSkinMaterial3D({ ...maps, roughness: 0.48, thickness: 0.04, curvature: 200 }),
      ear = skin({ thickness: 0.0035 }),
      eye = () => W.createEyeMaterial3D({ map: iris }),
      hair = () => W.createHairMaterial3D(strands),
      silk = options => () => W.createSilkMaterial3D({ ...cloth, side: 'double', ...options });
    const mesh = (parent, geometry, material, skeleton) => {
      const made = new W.Mesh3D(geometry, material);
      made.castShadow = made.receiveShadow = true;
      parent.addChild(made);
      if (skeleton) made.bind(skeleton);
      return made;
    };
    const ball = shape(createEye()),
      ears = [1, -1].map(side => shape(createEar(side)));
    const eyes = (parent, from, material) => {
      for (const side of [1, -1])
        mesh(parent, ball, material).setPosition(side * EYE.x + from[0], EYE.y + from[1], EYE.z + from[2]);
    };

    // The near ones: a bust with all that light can show.
    const hand = createHand(W);
    const parts = [
      [skinned(shape(createHead()), 'head'), face, true],
      ...ears.map(geometry => [skinned(geometry, 'head'), ear]),
      [skinned(shape(createNeck()), 'neck'), skin({ roughness: 0.52 })],
      [skinned(shape(createHair(random)), 'hair'), hair, true],
      [skinned(shape(createRobe()), 'chest'), silk()],
      [
        skinned(shape(createCollar()), 'chest'),
        silk({ map: undefined, threadMap: undefined, color: [0.8, 0.78, 0.72] })
      ],
      [skinned(shape(createSleeve()), 'arm'), silk({ translucency: 0.2 })],
      [skinned(shifted(hand.geometry, hand.at), 'arm'), skin({ thickness: 0.014, curvature: 130 })]
    ];
    const busts = STYLES.map((style, place) => {
      const object = new W.Object3D(),
        pose = rig.pose(object);
      const materials = parts.map(([geometry, make]) => {
        const material = make();
        mesh(object, geometry, material, pose.skeleton);
        return material;
      });
      const look = eye();
      eyes(pose.head, pose.middle, look);
      object.setPosition((place - 2) * 0.62, 1.6, 0);
      lab.scene.addChild(object);
      const head = W.createCharacterHead3D(pose.head, {
        center: pose.middle,
        materials: [...materials.filter((_, i) => parts[i][2]), look]
      });
      return { object, style, materials: [...materials, look], update: time => pose.update(time, 1), head };
    });

    // The dozen: whole people with lighter heads.
    const far = {
      head: shape(createHead(110)),
      hair: shape(createHair(lab.seeded(11), { cards: 420, segments: 10, back: 0.085 }))
    };
    // A figure of the kit comes with a plain head and cap of hair, first in its lists. These take their place.
    let body;
    const headless = own => {
      if (body) return body;
      const places = own.getAttribute('position').data;
      let first = 0;
      while (places[first * 3 + 1] > 1.57) first++;
      body = new W.Geometry3D();
      for (const [name, attribute] of own.attributes) body.setAttribute(name, attribute);
      return body.setIndex(own.index.data.filter((_, at, all) => all[at - (at % 3)] >= first));
    };
    const crowd = Array.from({ length: 12 }, (_, i) => {
      const figure = lab.kit.addFigure({ triangles: 60000, bones: BONES, phase: i * 1.7 }),
        { meshes, bones, object } = figure;
      const weave = meshes.coat.material.normalMap;
      meshes.skin.geometry = headless(meshes.skin.geometry);
      meshes.hair.visible = false;
      const materials = [
        (meshes.skin.material = skin({ thickness: 0.014, curvature: 60 })()),
        (meshes.coat.material = silk({ map: undefined, normalMap: weave, color: COATS[i % 6], roughness: 0.55 })()),
        face(),
        ear(),
        hair(),
        eye()
      ];
      const at = [0, 0.05, 0.004],
        head = new W.Object3D();
      head.setPosition(...at);
      bones.head.addChild(head);
      mesh(head, far.head, materials[2]);
      for (const geometry of ears) mesh(head, geometry, materials[3]);
      mesh(head, far.hair, materials[4]);
      eyes(head, [0, 0, 0], materials[5]);
      const row = Math.floor(i / 4);
      object.setPosition(((i % 4) - 1.5) * 1.05 + (row % 2) * 0.45, 0, -row * 1.25);
      object.setRotation(0, (lab.random() - 0.5) * 0.7, 0);
      return {
        object,
        materials,
        update: time => figure.update(time),
        head: W.createCharacterHead3D(head, { materials: [materials[2], materials[4], materials[5]] })
      };
    });
    lab.note('bones in each person', rig.count);

    lab.renderer.exposure = 0.85;
    lab.kit.addSky({ intensity: 0.55 });
    const ground = lab.kit.addGround({ size: 200, tile: 3, color: 0x8b8272 });
    const front = lab.kit.addSun({ direction: [0.7, 0.55, 0.8], intensity: 1.7, distance: 6 }),
      behind = lab.kit.addSun({ direction: [-0.3, 0.35, -1], intensity: 2.4, distance: 6 });
    // The bias of a shadow is a share of its depth. Over hundreds of metres it is thicker than a head, and light from
    // behind would come out at the forehead.
    for (const sun of [front, behind]) {
      const { position } = sun;
      const far = 24 / Math.hypot(...position);
      sun.setPosition(position[0] * far, position[1] * far, position[2] * far).lookAt(0, 0, 0);
      Object.assign(sun.shadow, { radius: 1, normalBias: 0.003, bias: 0.0004 });
    }

    const everyone = [...busts, ...crowd];
    const show = () => {
      const many = lab.isOn('crowd'),
        lineup = lab.isOn('lineup') && !many,
        painted = lab.isOn('painted') ? 1 : 0;
      busts.forEach((person, place) => {
        person.object.visible = !many && (lineup || place === 2);
      });
      for (const person of crowd) person.object.visible = many;
      for (const person of everyone)
        for (const material of person.materials) {
          material.stylization = lineup ? (person.style ?? painted) : painted;
          // Off, the standard material beneath is drawn: the same colours, maps and roughness.
          material.enabled = lab.isOn('materials');
        }
      ground.visible = many;
      front.visible = !lab.isOn('backlight');
      behind.visible = !front.visible;
      for (const sun of [front, behind])
        Object.assign(sun.shadow, many ? { cascadeDistance: 12, far: 12 } : { cascadeDistance: 2.5, far: 3 });
      if (many) lab.look([0.7, 1.62, 3.4], [0.1, 1.15, 0]);
      else if (lineup) lab.look([0, 1.6, 1.75], [0, 1.45, 0]);
      else lab.look([0.08, 1.58, 0.5], [0.035, 1.52, 0]);
    };
    lab.onToggle(show);
    lab.onFrame((_dt, time) => {
      for (const person of everyone) {
        if (!person.object.visible) continue;
        person.update(lab.isOn('turn') ? time : 0);
        person.head.update();
      }
    });
  }
};
