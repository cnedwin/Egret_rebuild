// SPDX-License-Identifier: Apache-2.0
// Many separate draws, for what one draw costs the processor: no two of the small textured things share both their
// shape and their material, so the renderer cannot join them. Nothing else in the scene is worth the time.
const SHAPES = 100;

export default {
  title: 'Draw calls / 绘制次数',
  toggles: [
    { key: 'two', label: '2,000 draws / 2000 次', on: true },
    { key: 'ten', label: '10,000 draws / 10000 次', on: false },
    { key: 'move', label: 'All of them move / 全部在动', on: false }
  ],
  setup(lab) {
    const { kit, scene, random } = lab;
    const W = lab.need(
      'Object3D',
      'Mesh3D',
      'createBoxGeometry3D',
      'createCylinderGeometry3D',
      'createIcosahedronGeometry3D',
      'createStandardMaterial3D'
    );
    kit.addSky();
    kit.addSun({ shadow: false });
    const maps = [0x9c5a3c, 0x55614a, 0x8d8f92, 0x3f5871, 0xb8aa8a, 0x7d5a38, 0x6b4a6c, 0x4c7a70].map((color, seed) =>
      kit.surface({ color, size: 128, grain: 12, seed: 60 + seed })
    );
    const shapes = Array.from({ length: SHAPES }, (_, i) => {
      const size = 0.24 + (i / SHAPES) * 0.16;
      if (i % 3 === 0) return W.createBoxGeometry3D({ width: size, height: size * (1 + (i % 7) / 7), depth: size });
      if (i % 3 === 1) return W.createIcosahedronGeometry3D({ radius: size * 0.62, detail: 1 });
      return W.createCylinderGeometry3D({
        radiusTop: size * (0.2 + (i % 5) / 10),
        radiusBottom: size / 2,
        height: size
      });
    });
    const materials = Array.from({ length: 10000 / SHAPES }, (_, i) =>
      W.createStandardMaterial3D({ ...maps[i % maps.length], roughness: 0.5 + (i % 10) / 20 })
    );
    const fields = [2000, 10000].map(count => {
      const field = new W.Object3D(),
        things = [],
        wide = Math.ceil(Math.sqrt((count * 16) / 9)),
        high = Math.ceil(count / wide),
        gap = Math.min(16 / wide, 9 / high) * 0.92;
      for (let i = 0; i < count; i++) {
        const thing = new W.Mesh3D(shapes[i % SHAPES], materials[Math.floor(i / SHAPES)]);
        const scale = gap * 2.2;
        thing.setPosition(((i % wide) - (wide - 1) / 2) * gap, (Math.floor(i / wide) - (high - 1) / 2) * gap, 0);
        thing.setRotation(random() * 6, random() * 6, 0);
        thing.setScale(scale, scale, scale);
        field.addChild(thing);
        things.push(thing);
      }
      scene.addChild(field);
      return { field, things };
    });
    lab.camera.near = 1;
    lab.look([0, 0, 9.9], [0, 0, 0]);
    lab.onFrame((dt, time) => {
      if (!lab.isOn('move')) return;
      for (const { field, things } of fields)
        if (field.visible) for (let i = 0; i < things.length; i++) things[i].setRotation(time + i, i * 0.7, 0);
    });
    lab.onToggle((key, on) => {
      if (key === 'two') fields[0].field.visible = on;
      if (key === 'ten') fields[1].field.visible = on;
    });
  }
};
