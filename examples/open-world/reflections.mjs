// SPDX-License-Identifier: Apache-2.0
// A street after rain with polished metal in it: reflections found in the picture itself. Look where a reflection
// runs out, at the foot of the balls and at the edges of the picture: it must fade into the sky's, never end in a line.
import { useEffect } from './kit/post.mjs';

export default {
  title: 'Reflections / 反射：雨后湿地面与金属球',
  toggles: [
    { key: 'reflections', label: 'Reflections / 屏幕空间反射', on: true },
    { key: 'haze', label: 'Haze / 大气', on: false },
    { key: 'turn', label: 'Moving camera / 镜头移动', on: false }
  ],
  setup(lab) {
    const { Mesh3D, createBoxGeometry3D, createSphereGeometry3D, createStandardMaterial3D, createScreenReflections3D } =
      lab.need(
        'Mesh3D',
        'createBoxGeometry3D',
        'createSphereGeometry3D',
        'createStandardMaterial3D',
        'createScreenReflections3D'
      );
    const sun = [0.55, 0.3, 0.45];
    lab.kit.addSky({ sun, intensity: 0.6 });
    // Asphalt with puddles: the noise of the surface decides where the water stands.
    const ground = lab.kit.addGround({ color: 0x35373a, roughness: 0.22, strength: 0.12, tile: 6 });
    ground.material.normalScale = 0.25;
    lab.kit.addSun({ direction: sun, intensity: 2.2, distance: 60 });
    // Houses along both sides of the street and one across its end; they are 7.2 metres deep.
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1;
      const house = lab.kit.addHouse({ floors: 2 + (i % 3), bays: 4, depth: 3, color: [0xb9a88c, 0x9c7f69][i % 2] });
      house.setPosition(side * 9.2, 0, -5 - Math.floor(i / 2) * 11.5);
      house.setRotation(0, (side * Math.PI) / 2, 0);
    }
    lab.kit.addHouse({ floors: 3, bays: 7, depth: 3, color: 0xc2b7a0 }).setPosition(0, 0, -44);
    const add = (geometry, material, x, y, z) => {
      const mesh = new Mesh3D(geometry, createStandardMaterial3D(material));
      mesh.setPosition(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      lab.scene.addChild(mesh);
      return mesh;
    };
    const ball = createSphereGeometry3D({ radius: 0.8, widthSegments: 64, heightSegments: 48 });
    // Polished, brushed and nearly dull metal, side by side.
    add(ball, { color: 0xffd9a0, metallic: 1, roughness: 0.04 }, -2, 0.8, 0);
    add(ball, { color: 0xe6e8ec, metallic: 1, roughness: 0.2 }, 0, 0.8, -0.6);
    add(ball, { color: 0xe2906a, metallic: 1, roughness: 0.45 }, 2, 0.8, 0);
    const lamp = createBoxGeometry3D({ width: 0.12, height: 2.6, depth: 0.12 });
    for (let i = 0; i < 6; i++) {
      const at = [i % 2 ? 3.6 : -3.9, 0, 1 - Math.floor(i / 2) * 7];
      add(lamp, { color: 0x202020, roughness: 0.6 }, at[0], 1.3, at[2]);
      add(ball, { color: 0, emissive: 0xffb469, emissiveIntensity: 4 }, at[0], 2.75, at[2]).setScale(0.25, 0.25, 0.25);
    }
    const figure = lab.kit.addFigure({ triangles: 20000 });
    figure.object.setPosition(0.9, 0, 1.7);
    const reflections = createScreenReflections3D();
    const effect = useEffect(lab, 'reflections', reflections);
    const haze = effect.atmosphere({ fogDensity: 0.012, shaftIntensity: 0.4 }, sun);
    lab.look([0.4, 1.5, 7.5], [0, 0.9, 0]);
    lab.onFrame((dt, time) => {
      figure.update(time);
      if (lab.isOn('turn')) lab.look([0.4 + Math.sin(time * 0.6) * 2.5, 1.5, 7.5], [0, 0.9, 0]);
      haze.update();
    });
    lab.onToggle((key, on) => {
      if (key === 'reflections') effect.on(on);
      if (key === 'haze') haze.on(on);
      if (key === 'turn' && !on) lab.look([0.4, 1.5, 7.5], [0, 0.9, 0]);
    });
  }
};
