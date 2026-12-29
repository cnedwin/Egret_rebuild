// SPDX-License-Identifier: Apache-2.0
// A stress scene: twelve skinned people of about 120,000 triangles and 160 bones each in a square between houses. The
// sun's cascades, a lamp's shadow and the depth pass that ambient occlusion needs each draw them again.
const COATS = [0x2f3645, 0x5a2a26, 0x434a35, 0x6e5a3a, 0x3d3344, 0x2c4647];
const SKINS = [0xc08a6a, 0x9c6748, 0x6f452e, 0xc99b7e];
const HAIRS = [0x2a1c14, 0x120e0c, 0x6a4526, 0x8d8378];

export default {
  title: 'Figures / 人物压力场景',
  toggles: [
    { key: 'shadows', label: 'Shadows / 阴影', on: true },
    { key: 'occlusion', label: 'Ambient occlusion / 环境遮蔽', on: true },
    { key: 'figures', label: 'Figures / 人物', on: true },
    { key: 'move', label: 'Movement / 动作', on: true }
  ],
  setup(lab) {
    const { kit, renderer, scene } = lab;
    const sunWay = [0.55, 0.5, 0.45];
    renderer.exposure = 0.8;
    kit.addSky({ sun: sunWay });
    kit.addGround({ size: 300, color: 0x8b8272, tile: 3, segments: 160 });
    const sun = kit.addSun({ direction: sunWay, cascades: 3, distance: 90 });
    const { createSpotLight3D } = lab.need('createSpotLight3D');
    const lamp = createSpotLight3D({
      color: 0xffc98a,
      intensity: 60,
      range: 30,
      angle: 0.75,
      penumbra: 0.6,
      castShadow: true
    });
    lamp.setPosition(-7, 7, -3).lookAt(0, 0.6, 0.5);
    lamp.shadow.near = 1;
    lamp.shadow.far = 30;
    scene.addChild(lamp);

    for (let i = 0; i < 14; i++) {
      const side = i % 2 ? 1 : -1,
        row = Math.floor(i / 2);
      const house = kit.addHouse({
        floors: 2 + Math.floor(lab.random() * 3),
        bays: 4 + Math.floor(lab.random() * 3),
        depth: 4,
        tiles: true,
        roof: [0x7a4634, 0x6b4a3c, 0x5a5550][Math.floor(lab.random() * 3)],
        color: [0xb9a88c, 0xa5988a, 0xc2b7a0, 0x9c7f69][Math.floor(lab.random() * 4)]
      });
      if (row < 4) {
        house.setPosition(side * 17, 0, -4 - row * 16);
        house.setRotation(0, (side * Math.PI) / 2, 0);
      } else house.setPosition(side * (9 + (row - 4) * 17), 0, -66);
    }

    const people = [];
    for (let i = 0; i < 12; i++) {
      const figure = kit.addFigure({
        triangles: 120000,
        bones: 160,
        coat: COATS[i % COATS.length],
        skin: SKINS[i % SKINS.length],
        hair: HAIRS[(i * 3 + (i >> 2)) % HAIRS.length],
        phase: lab.random() * 6
      });
      const column = i % 4,
        row = Math.floor(i / 4);
      figure.object.setPosition((column - 1.5) * 1.35 + (row % 2) * 0.5, 0, 1.4 - row * 1.7);
      figure.object.setRotation(0, (lab.random() - 0.5) * 0.7, 0);
      figure.speed = i % 3 === 0 ? 0 : 1;
      people.push(figure);
    }
    lab.note('triangles in each figure', people[0].triangles);
    lab.look([1.6, 1.75, 5.6], [0, 1.05, 0]);

    let moving = true,
      time = 0;
    lab.onFrame(dt => {
      if (!moving) return;
      time += dt;
      for (const figure of people) figure.update(time);
    });
    lab.onToggle((key, on) => {
      if (key === 'shadows') sun.castShadow = lamp.castShadow = on;
      if (key === 'occlusion') {
        Object.assign(renderer.postProcess, { enabled: on, ssao: on, ssaoRadius: 0.5, msaa: true, fxaa: false });
      }
      if (key === 'figures') for (const figure of people) figure.object.visible = on;
      if (key === 'move') moving = on;
    });
  }
};
