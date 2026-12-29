// SPDX-License-Identifier: Apache-2.0
// A courtyard that uses most of the renderer at once, to compare one place that draws it with another: textured ground
// and things, a sun with cascades, a lamp with a shadow, skinned people of 160 bones, fog, and every part of the post
// chain. All of it stands on seeded numbers, so one moment always looks the same.
const THINGS = 72;

export default {
  title: 'Courtyard / 院子',
  toggles: [
    { key: 'shadows', label: 'Shadows / 阴影', on: true },
    { key: 'people', label: 'People / 人物', on: true },
    { key: 'things', label: 'Things / 物体', on: true },
    { key: 'fog', label: 'Fog / 雾', on: true },
    { key: 'post', label: 'Post chain / 后期', on: true },
    { key: 'move', label: 'Movement / 动作', on: true }
  ],
  setup(lab) {
    const { kit, renderer, scene, random } = lab;
    const W = lab.need(
      'Object3D',
      'Mesh3D',
      'createBoxGeometry3D',
      'createCylinderGeometry3D',
      'createSphereGeometry3D',
      'createTorusGeometry3D',
      'createLatheGeometry3D',
      'createStandardMaterial3D',
      'createSpotLight3D'
    );
    const sunWay = [0.5, 0.42, 0.62];
    renderer.exposure = 0.75;
    kit.addSky({ sun: sunWay });
    kit.addGround({ size: 240, color: 0x847b6a, tile: 3, segments: 80 });
    const sun = kit.addSun({ direction: sunWay, cascades: 3, distance: 70 });
    const lamp = W.createSpotLight3D({
      color: 0xffb66e,
      intensity: 70,
      range: 24,
      angle: 0.8,
      penumbra: 0.7,
      castShadow: true
    });
    lamp.setPosition(-5.5, 5.5, -2).lookAt(-1, 0.4, 0.5);
    Object.assign(lamp.shadow, { near: 0.5, far: 24 });
    scene.addChild(lamp);

    for (const [x, z, turn, color, roof] of [
      [-14, -9, Math.PI / 2, 0xb9a88c, 0x7a4634],
      [13, -10, -Math.PI / 2, 0xa5988a, 0x5a5550],
      [0, -24, 0, 0xc2b7a0, 0x7a4634]
    ]) {
      const house = kit.addHouse({ floors: 3, bays: 5, depth: 3, tiles: true, color, roof });
      house.setPosition(x, 0, z);
      house.setRotation(0, turn, 0);
    }
    kit.addTrees({ count: 24, inner: 26, outer: 90, height: 9 });
    kit.addRocks({ count: 120, inner: 10, outer: 60, size: 0.35 });

    const surfaces = [
      [0x7d5a38, 10, 0.75],
      [0x8d8f92, 22, 0.35],
      [0x9c5a3c, 14, 0.85],
      [0x55614a, 30, 0.9],
      [0xb8aa8a, 18, 0.8],
      [0x3f5871, 26, 0.45]
    ].map(([color, grain, roughness], seed) => kit.surface({ color, grain, roughness, size: 256, seed: 40 + seed }));
    const materials = surfaces.map((maps, index) =>
      W.createStandardMaterial3D({ ...maps, roughness: 1, metallic: index === 1 ? 1 : 0 })
    );
    const pot = [
      [0.001, 0],
      [0.24, 0],
      [0.36, 0.22],
      [0.34, 0.45],
      [0.2, 0.62],
      [0.26, 0.72]
    ];
    const shapes = [
      [W.createBoxGeometry3D({ width: 0.8, height: 0.8, depth: 0.8 }), 0.4],
      [W.createCylinderGeometry3D({ radiusTop: 0.3, radiusBottom: 0.3, height: 0.9, radialSegments: 28 }), 0.45],
      [W.createLatheGeometry3D(pot, { segments: 32 }), 0],
      [W.createSphereGeometry3D({ radius: 0.38, widthSegments: 32, heightSegments: 20 }), 0.38],
      [W.createTorusGeometry3D({ radius: 0.42, tube: 0.13, radialSegments: 14, tubularSegments: 36 }), 0.13]
    ];
    const things = new W.Object3D();
    for (let i = 0; i < THINGS; i++) {
      const [geometry, lift] = shapes[i % shapes.length],
        around = i * 2.39996,
        far = 2.6 + Math.sqrt(i) * 1.25,
        size = 0.7 + random() * 0.55;
      const thing = new W.Mesh3D(geometry, materials[(i * 5 + (i >> 3)) % materials.length]);
      thing.setPosition(Math.cos(around) * far, lift * size, Math.sin(around) * far - 1.5);
      thing.setRotation(i % shapes.length === 4 ? Math.PI / 2 : 0, random() * 6, 0);
      thing.setScale(size, size, size);
      thing.castShadow = thing.receiveShadow = true;
      things.addChild(thing);
    }
    // Lanterns are brighter than white, which is what the glow of the post chain looks for.
    const glow = W.createStandardMaterial3D({ color: 0x221100, emissive: 0xffa040, emissiveIntensity: 6 });
    for (let i = 0; i < 6; i++) {
      const lantern = new W.Mesh3D(W.createSphereGeometry3D({ radius: 0.14 }), glow);
      lantern.setPosition(-7 + i * 2.8, 2.6 + (i % 2) * 0.35, -5.5);
      things.addChild(lantern);
    }
    scene.addChild(things);

    const people = [
      [-0.55, 1.2, 0.15, 0x5a2a26, 0xc08a6a, 0x2a1c14, 1],
      [1.35, -0.4, -0.5, 0x2f3645, 0x9c6748, 0x120e0c, 0],
      [-2.5, -1.4, 0.7, 0x434a35, 0xc99b7e, 0x6a4526, 1]
    ].map(([x, z, turn, coat, skin, hair, speed], index) => {
      const figure = kit.addFigure({ triangles: 60000, bones: 160, coat, skin, hair, phase: index * 1.7 });
      figure.object.setPosition(x, 0, z);
      figure.object.setRotation(0, turn, 0);
      figure.speed = speed;
      return figure;
    });
    lab.note('bones in each figure', people[0].skeleton.bones.length);
    lab.look([1.5, 1.85, 5.4], [-0.3, 1, -0.6]);

    let moving = true,
      time = 0;
    lab.onFrame(dt => {
      if (moving) time += dt;
      for (const figure of people) figure.update(time);
    });
    lab.onToggle((key, on) => {
      if (key === 'shadows') sun.castShadow = lamp.castShadow = on;
      if (key === 'people') for (const figure of people) figure.object.visible = on;
      if (key === 'things') things.visible = on;
      if (key === 'fog')
        scene.fog = on ? { kind: 'exponential', color: [0.55, 0.62, 0.72], density: 0.016 } : undefined;
      if (key === 'post')
        Object.assign(renderer.postProcess, {
          enabled: on,
          bloom: true,
          bloomIntensity: 0.5,
          ssao: true,
          ssaoRadius: 0.5,
          msaa: true,
          fxaa: true,
          vignette: 0.25,
          contrast: 1.05,
          saturation: 1.05
        });
      if (key === 'move') moving = on;
    });
  }
};
