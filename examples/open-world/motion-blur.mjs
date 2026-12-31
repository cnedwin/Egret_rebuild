// SPDX-License-Identifier: Apache-2.0
// Things that cross the picture fast before a still background, a turning wheel and a walking figure. What moves
// smears along its path; what stands still behind it must stay sharp.
import { useEffect } from './kit/post.mjs';

export default {
  title: 'Motion blur / 运动模糊：快速横移的物体',
  history: true,
  toggles: [
    { key: 'blur', label: 'Motion blur / 运动模糊', on: true },
    { key: 'pan', label: 'Turning camera / 镜头转动', on: false }
  ],
  setup(lab) {
    const { Mesh3D, createBoxGeometry3D, createSphereGeometry3D, createStandardMaterial3D, createMotionBlur3D } =
      lab.need(
        'Mesh3D',
        'createBoxGeometry3D',
        'createSphereGeometry3D',
        'createStandardMaterial3D',
        'createMotionBlur3D'
      );
    lab.kit.addSky();
    lab.kit.addGround();
    lab.kit.addSun({ distance: 60 });
    lab.kit.addTrees({ count: 24, inner: 12, outer: 30 });
    lab.kit.addHouse({ floors: 3, bays: 5, depth: 6 }).setPosition(0, 0, -9);
    const add = (geometry, color) => {
      const mesh = new Mesh3D(geometry, createStandardMaterial3D({ color, roughness: 0.55 }));
      mesh.castShadow = mesh.receiveShadow = true;
      lab.scene.addChild(mesh);
      return mesh;
    };
    const ball = createSphereGeometry3D({ radius: 0.45, widthSegments: 40, heightSegments: 28 });
    const runners = [0xc8452c, 0x2c74c8, 0xe0a92c].map(color => add(ball, color));
    const wheel = add(createBoxGeometry3D({ width: 2.2, height: 0.18, depth: 0.18 }), 0x3c7d4a);
    const figure = lab.kit.addFigure({ triangles: 20000 });
    figure.speed = 1;
    figure.object.setPosition(-1.6, 0, 1.4);
    const effect = useEffect(lab, 'motionBlur', createMotionBlur3D());
    lab.onFrame((dt, time) => {
      // From one side to the other at 8, 14 and 20 metres a second.
      runners.forEach((mesh, i) => {
        const speed = 8 + i * 6;
        mesh.setPosition(((time * speed) % 14) - 7, 0.45 + i * 0.95, -0.2 - i * 0.55);
      });
      wheel.setPosition(2.4, 1.3, 1);
      wheel.setRotation(0, 0, time * 14);
      figure.update(time);
      const turn = lab.isOn('pan') ? Math.sin(time * 2.2) * 2.5 : 0;
      lab.look([0, 1.6, 6.5], [turn, 1.2, 0]);
    });
    lab.onToggle((key, on) => {
      if (key === 'blur') effect.on(on);
    });
  }
};
