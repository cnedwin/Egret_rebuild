// SPDX-License-Identifier: Apache-2.0
// The smallest scene: copy this file, rename it, and it is in the list.
export default {
  title: 'Empty / 最小示范',
  // Each switch is a button on the page and a name for `on=` and `off=`; `on` is how it starts.
  toggles: [{ key: 'shadows', label: 'Shadows / 阴影', on: true }],
  setup(lab) {
    // Names from the engine come through need(): a build without one says so on the page.
    const { Mesh3D, createBoxGeometry3D, createStandardMaterial3D } = lab.need(
      'Mesh3D',
      'createBoxGeometry3D',
      'createStandardMaterial3D'
    );
    lab.kit.addSky();
    lab.kit.addGround();
    const sun = lab.kit.addSun({ distance: 40 });
    const box = new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({ color: 0xc8553d, roughness: 0.5 }));
    box.setPosition(0, 0.9, 0);
    box.castShadow = box.receiveShadow = true;
    lab.scene.addChild(box);
    lab.look([2.6, 2, 3.4], [0, 0.7, 0]);
    lab.onFrame((dt, time) => box.setRotation(0.3, time * 0.8, 0));
    lab.onToggle((key, on) => {
      if (key === 'shadows') sun.castShadow = on;
    });
  }
};
