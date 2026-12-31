// SPDX-License-Identifier: Apache-2.0
// Three closed shells in one indexed mesh. No separate objects for the seams, rim or planks.
export function loftModels() {
  // The knot pulls the top away from the centre of the base.
  const sack = [
    [0, 0.22, 0.15, 0x9b6b3b],
    [0.09, 0.26, 0.19, 0xd9b16e],
    [0.31, 0.24, 0.18, 0xd1a463],
    [0.45, 0.16, 0.12, 0xc59256],
    [0.53, 0.048, 0.045, 0x512d1b],
    [0.59, 0.098, 0.073, 0xbc8751]
  ].map(([y, x, z, color]) => ({ center: [0.25 * y * y, y, -0.09 * y], radius: [x, z], color, v: y / 0.59 }));

  // Turn inward at the lip and back down inside. The last cap closes the recess.
  const jar = [
    [0, 0.13, 0x683327],
    [0.05, 0.135, 0x9f5f40],
    [0.18, 0.22, 0x367d72],
    [0.32, 0.25, 0x479184],
    [0.43, 0.235, 0x356e63],
    [0.54, 0.148, 0x427b6d],
    [0.58, 0.092, 0xd79c53],
    [0.67, 0.09, 0x255148],
    [0.69, 0.113, 0xcb8744],
    [0.72, 0.11, 0xe6ad67],
    [0.72, 0.072, 0xd59157],
    [0.59, 0.064, 0x21180f]
  ].map(([y, radius, color], i) => ({ center: [0, y, 0], radius, color, hard: [1, 6, 8, 9, 10].includes(i) }));

  // Each section includes the bottom, both folded sides and the inset deck.
  const chine = [
    [0, -0.18],
    [0.1, -0.295],
    [0.31, -0.36],
    [0.39, -0.37],
    [0.39, -0.3],
    [0.23, -0.255]
  ];
  const hull = Array.from({ length: 15 }, (_, i) => {
    const t = i / 7 - 1;
    const side = chine.map(([height, z]) => [height * (1 + 0.12 * t * t), z * (1 - 0.72 * t * t)]);
    const colors = [0x3c241b, 0x926039, 0x9b3925, 0xe2b160, 0x643422, 0xb88145];
    return {
      center: [1.55 * t, 0.14 * t * t, 0],
      contour: [
        ...side,
        ...side
          .slice()
          .reverse()
          .map(([y, z]) => [y, -z])
      ],
      colors: [...colors, ...colors.slice().reverse()]
    };
  });
  return [
    { sections: sack, options: { segments: 9 }, part: { position: [-0.35, 0, 0.48] } },
    { sections: jar, options: { segments: 20 }, part: { position: [0.35, 0, 0.48] } },
    { sections: hull, options: { axis: 'x', hardCorners: 'all' }, part: { position: [0, 0, -0.34] } }
  ];
}

export function buildLoftDisplay(W) {
  const builder = W.createGeometryBuilder3D();
  for (const { sections, options, part } of loftModels()) W.appendLoft3D(builder, sections, options, part);
  return builder.build();
}

export default {
  title: 'Sack, jar and hull / 粮袋、陶罐与折舷',
  toggles: [{ key: 'shadows', label: 'Shadows / 阴影', on: true }],
  setup(lab) {
    const W = lab.need('createGeometryBuilder3D', 'appendLoft3D', 'Mesh3D', 'createStandardMaterial3D');
    lab.kit.addSky();
    lab.kit.addGround();
    const sun = lab.kit.addSun({ distance: 12 });
    const model = new W.Mesh3D(
      buildLoftDisplay(W),
      W.createStandardMaterial3D({ vertexColors: true, roughness: 0.72 })
    );
    model.castShadow = model.receiveShadow = true;
    lab.scene.addChild(model);
    lab.look([1.52, 1.87, 3.15], [0, 0.27, 0]);
    lab.onToggle((key, on) => {
      if (key === 'shadows') sun.castShadow = on;
    });
  }
};
