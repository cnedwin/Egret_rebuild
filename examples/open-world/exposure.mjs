// SPDX-License-Identifier: Apache-2.0
// Out of a dark house into the day: the eye adapts, faster to the light than to the dark, and a color table turns
// the picture from a cold room into a warm street on the way.
import { useEffect } from './kit/post.mjs';

export default {
  title: 'Exposure and color table / 曝光与调色：从暗屋走到室外',
  history: true,
  toggles: [
    { key: 'exposure', label: 'Automatic exposure / 自动曝光', on: true },
    { key: 'fixed', label: 'Held for pictures / 固定曝光', on: false },
    { key: 'lut', label: 'Color table / 调色查找表', on: true }
  ],
  setup(lab) {
    const {
      Mesh3D,
      createBoxGeometry3D,
      createStandardMaterial3D,
      createPointLight3D,
      createAutoExposure3D,
      createColorGrade3D,
      bakeColorLut3D
    } = lab.need(
      'Mesh3D',
      'createBoxGeometry3D',
      'createStandardMaterial3D',
      'createPointLight3D',
      'createAutoExposure3D',
      'createColorGrade3D',
      'bakeColorLut3D'
    );
    lab.kit.addSky({ intensity: 0.35 });
    lab.kit.addGround({ color: 0x7d7259 });
    lab.kit.addSun({ intensity: 3.5, distance: 60 });
    lab.kit.addTrees({ count: 40, inner: 14, outer: 45 });
    const wall = createStandardMaterial3D({ ...lab.kit.surface({ color: 0x8c8074, seed: 5 }), roughness: 0.95 });
    // Inside there is no sky: the walls take no light from it.
    wall.environmentIntensity = 0.12;
    const box = (w, h, d, x, y, z) => {
      const mesh = new Mesh3D(createBoxGeometry3D({ width: w, height: h, depth: d }), wall);
      mesh.setPosition(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      lab.scene.addChild(mesh);
    };
    // A room of six by eight metres whose door opens toward -Z.
    box(0.3, 3, 8, -3, 1.5, 4);
    box(0.3, 3, 8, 3, 1.5, 4);
    box(6.3, 3, 0.3, 0, 1.5, 8);
    box(6.3, 0.3, 8.3, 0, 3.15, 4);
    box(6, 0.04, 8, 0, 0.02, 4);
    box(2.3, 3, 0.3, -2, 1.5, 0);
    box(2.3, 3, 0.3, 2, 1.5, 0);
    box(1.7, 0.7, 0.3, 0, 2.65, 0);
    const candle = createPointLight3D({ color: 0xff9c4a, intensity: 0.5, range: 7 });
    candle.setPosition(-2, 1.4, 5.5);
    lab.scene.addChild(candle);
    box(0.8, 0.9, 0.8, -2.1, 0.45, 5.5);
    const exposure = createAutoExposure3D({ min: 0.35, max: 5, brightTime: 0.4, darkTime: 1.4 });
    const cold = bakeColorLut3D((out, r, g, b) => {
      out[0] = r * 0.9;
      out[1] = g * 0.97;
      out[2] = Math.min(1, b * 1.02 + 0.03);
    });
    const warm = bakeColorLut3D((out, r, g, b) => {
      const s = v => v * v * (3 - 2 * v) * 0.5 + v * 0.5;
      out[0] = Math.min(1, s(r) * 1.05);
      out[1] = s(g);
      out[2] = s(b) * 0.88;
    });
    const grade = createColorGrade3D({ lut: cold, next: warm });
    const adapt = useEffect(lab, 'autoExposure', exposure),
      table = useEffect(lab, 'lut', grade);
    lab.onFrame((dt, time) => {
      // Four seconds from the back of the room to the street, a moment there, and back.
      const walk = Math.min(1, Math.max(0, 1.5 - Math.abs(((time * 0.25) % 3) - 1.5)));
      const z = 6.8 - walk * 11;
      lab.look([0, 1.65, z], [0, 1.5, z - 4]);
      grade.blend = Math.min(1, Math.max(0, (2 - z) / 4));
    });
    lab.onToggle((key, on) => {
      if (key === 'exposure') adapt.on(on);
      if (key === 'lut') table.on(on);
      if (key === 'fixed') exposure.fixed = on ? 1 : undefined;
    });
  }
};
