// SPDX-License-Identifier: Apache-2.0
// A person near the camera: skin, hair, eyes and silk, lit as in life, painted, or on the way from one to the other.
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
  createRobe,
  createSilkMaps,
  createSleeve
} from './kit/person.mjs';

const STYLES = [0, 0.25, 0.5, 0.75, 1];

export default {
  title: 'Characters / 角色着色',
  toggles: [
    { key: 'materials', label: 'Character materials / 角色材质', on: true },
    { key: 'painted', label: 'Painted / 风格化', on: false },
    { key: 'backlight', label: 'Light from behind / 逆光', on: false },
    { key: 'lineup', label: 'Five styles / 五档并排', on: false },
    { key: 'turn', label: 'Turn / 转动', on: true }
  ],
  setup(lab) {
    const W = lab.need(
      'Mesh3D',
      'Object3D',
      'Texture3D',
      'Attribute3D',
      'createGeometry3D',
      'createSdfGeometry3D',
      'createStandardMaterial3D',
      'createSkinMaterial3D',
      'createHairMaterial3D',
      'createEyeMaterial3D',
      'createSilkMaterial3D',
      'CharacterHead3D'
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

    const head = pictures(createHeadMaps(random)),
      iris = picture(createEyeMap(random), 'srgb'),
      strands = pictures(createHairMaps(random)),
      cloth = pictures(createSilkMaps());
    const flesh = [0.76, 0.5, 0.38];
    const skin = options => ['createSkinMaterial3D', { color: flesh, roughness: 0.5, ...options }];
    // The maps of the head hold thickness in shares of 40 mm and bends in shares of 200 per metre.
    const face = ['createSkinMaterial3D', { ...head, roughness: 0.48, thickness: 0.04, curvature: 200 }],
      ear = skin({ thickness: 0.0035 }),
      silk = options => ['createSilkMaterial3D', { ...cloth, side: 'double', ...options }];
    const hand = createHand(W);
    const parts = [
      [shape(createHead()), face],
      [shape(createEar(1)), ear],
      [shape(createEar(-1)), ear],
      [shape(createNeck()), skin({ roughness: 0.52 })],
      [shape(createEye()), ['createEyeMaterial3D', { map: iris }], [EYE.x, EYE.y, EYE.z]],
      [shape(createEye()), ['createEyeMaterial3D', { map: iris }], [-EYE.x, EYE.y, EYE.z]],
      [shape(createHair(random)), ['createHairMaterial3D', strands]],
      [shape(createRobe()), silk()],
      [shape(createCollar()), ['createSilkMaterial3D', { color: [0.8, 0.78, 0.72], side: 'double' }]],
      [shape(createSleeve()), silk({ translucency: 0.2 })],
      [hand.geometry, skin({ thickness: 0.014, curvature: 130 }), hand.at]
    ];
    /** What a scene without these materials would use: the same colour and maps, and roughness. */
    const plain = material => {
      const { color, map, normalMap, roughness, side, alphaMode, alphaCutoff } = material;
      return W.createStandardMaterial3D({ color: [...color], map, normalMap, roughness, side, alphaMode, alphaCutoff });
    };
    const people = STYLES.map((style, place) => {
      const object = new W.Object3D(),
        materials = [],
        meshes = [];
      for (const [geometry, [factory, options], at] of parts) {
        const material = W[factory](options),
          mesh = new W.Mesh3D(geometry, material);
        if (at) mesh.setPosition(...at);
        mesh.castShadow = mesh.receiveShadow = true;
        object.addChild(mesh);
        materials.push(material);
        meshes.push({ mesh, material, standard: plain(material) });
      }
      object.setPosition((place - 2) * 0.62, 1.6, 0);
      object.visible = false;
      lab.scene.addChild(object);
      return { object, materials, meshes, style, head: new W.CharacterHead3D(object, { materials }) };
    });

    lab.kit.addSky({ intensity: 0.55 });
    const front = lab.kit.addSun({ direction: [0.7, 0.55, 0.8], intensity: 1.7, distance: 6 }),
      behind = lab.kit.addSun({ direction: [-0.3, 0.35, -1], intensity: 2.4, distance: 6 });
    // The bias of a shadow is a share of its depth. Over hundreds of metres it is thicker than a head, and light from
    // behind would come out at the forehead.
    for (const sun of [front, behind])
      Object.assign(sun.shadow, { radius: 1, normalBias: 0.003, bias: 0.0004, far: 12 });

    const show = () => {
      const lineup = lab.isOn('lineup');
      people.forEach((person, place) => {
        person.object.visible = lineup || place === 2;
        const style = lineup ? person.style : lab.isOn('painted') ? 1 : 0;
        for (const { mesh, material, standard } of person.meshes) {
          material.stylization = style;
          mesh.material = lab.isOn('materials') ? material : standard;
        }
      });
      front.visible = !lab.isOn('backlight');
      behind.visible = !front.visible;
      if (lineup) lab.look([0, 1.6, 1.75], [0, 1.45, 0]);
      else lab.look([0.08, 1.6, 0.6], [0.03, 1.53, 0]);
    };
    lab.onToggle(show);
    lab.onFrame((_dt, time) => {
      for (const person of people) {
        if (!person.object.visible) continue;
        person.object.setRotation(0, lab.isOn('turn') ? 0.45 * Math.sin(time * 0.5) : 0, 0);
        person.head.update();
      }
    });
  }
};
