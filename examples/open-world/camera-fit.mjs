// SPDX-License-Identifier: Apache-2.0
// Open lab.html?name=camera-fit. Try leaving the open case out of the shot, then swap the panel to the left.
// The box covers the pattern on its stand. The case beside it is represented by its foot, shelf and raised lid.
const bounds = [21.27, 2.48, 26.12, 22.51, 4.07, 26.55];
const caseX = 22.888,
  caseZ = 26.394;
const points = [];
const angle = 1.38;
for (const side of [-1, 1]) {
  for (const end of [-1, 1]) {
    points.push([caseX + side * 0.175, 2, caseZ + end * 0.18]);
    points.push([caseX + side * 0.314, 2.339, caseZ + end * 0.2115]);
    points.push([caseX + side * 0.314, 2.291, caseZ + end * 0.2115]);
    for (const face of [-1, 1]) {
      const v = 0.179 + end * 0.1855,
        h = 0.015 + face * 0.023;
      points.push([
        caseX + side * 0.2905,
        2.563 + v * Math.sin(angle) + h * Math.cos(angle),
        caseZ - 0.179 + v * Math.cos(angle) - h * Math.sin(angle)
      ]);
    }
  }
}

/** A visible rectangle in NDC. The panel covers just over half of the frame. */
export function workbenchShot(left, includeCase, limited) {
  return {
    bounds,
    points: includeCase ? points : [],
    direction: [0, -0.128, -1],
    visible: left ? [0.105, -0.995, 0.99, 0.99] : [-0.99, -0.995, -0.105, 0.99],
    padding: 0.035,
    maxDistance: limited ? 1.65 : undefined
  };
}

export default {
  title: 'Framing a workbench / 工台取景',
  toggles: [
    { key: 'left', label: 'Panel on the left / 卷页靠左' },
    { key: 'case', label: 'Include the open case / 漆箧入镜', on: true },
    { key: 'limit', label: 'Limit distance / 限制拉远' }
  ],
  setup(lab) {
    const { camera, world3d: W, scene, kit } = lab;
    const { fitCamera3D } = lab.need('fitCamera3D');
    Object.assign(camera, { fov: 44, near: 0.09, far: 950 });
    kit.addSky();
    kit.addGround({ size: 24, tile: 2, color: 0x887764 }).setPosition(22, 2, 26);
    kit.addSun({ direction: [0.35, 0.78, 0.6], distance: 18 });
    const wood = W.createStandardMaterial3D({ color: 0x844730 });
    const lacquer = W.createStandardMaterial3D({ color: 0x992923 });
    const gold = W.createStandardMaterial3D({ color: 0xe5b06a });
    const ink = W.createStandardMaterial3D({ color: 0x263237 });
    function part(material, x, y, z, width, height, depth) {
      const block = new W.Mesh3D(W.createBoxGeometry3D({ width, height, depth }), material);
      block.setPosition(x, y, z);
      block.castShadow = block.receiveShadow = true;
      scene.addChild(block);
      return block;
    }
    for (const side of [-1, 1]) {
      part(wood, 21.889 + side * 0.431, 3.167, 26.2, 0.071, 1.335, 0.065);
      part(gold, 21.889 + side * 0.431, 3.52, 26.36, 0.14, 0.12, 0.16);
      part(wood, caseX + side * 0.138, 2.153, caseZ, 0.074, 0.306, 0.36);
    }
    for (const side of [-1, 1]) part(ink, 21.889 + side * 0.431, 2.24, 26.31, 0.115, 0.48, 0.28);
    part(wood, 21.889, 2.52, 26.31, 1.2, 0.08, 0.36);
    part(wood, 21.889, 3.59, 26.368, 1.212, 0.103, 0.107);
    part(gold, 21.889, 3.63, 26.423, 1.196, 0.015, 0.013);
    part(wood, 21.52, 3.81, 26.368, 0.075, 0.46, 0.075).setRotation(0, 0, 0.43);
    part(ink, 21.91, 3.36, 26.368, 0.06, 0.49, 0.07).setRotation(0, 0, -0.19);
    part(gold, 22.01, 3.11, 26.44, 0.36, 0.13, 0.1).setRotation(0, 0, -0.21);
    part(wood, caseX, 2.315, caseZ, 0.628, 0.048, 0.423);
    part(lacquer, caseX, 2.45, caseZ, 0.564, 0.225, 0.356);
    part(gold, caseX, 2.554, caseZ, 0.57, 0.015, 0.362);
    part(ink, caseX, 2.568, caseZ, 0.51, 0.018, 0.29);
    part(lacquer, caseX, 2.742, 26.234, 0.581, 0.371, 0.046).setRotation(0.19, 0, 0);
    part(gold, caseX, 2.746, 26.258, 0.51, 0.29, 0.012).setRotation(0.19, 0, 0);
    part(lacquer, caseX, 2.747, 26.267, 0.48, 0.26, 0.01).setRotation(0.19, 0, 0);

    // A camera-local translucent panel makes any covered part easy to spot.
    const halfHeight = 0.5 * Math.tan((camera.fov * Math.PI) / 360);
    const panel = new W.Mesh3D(
      W.createPlaneGeometry3D({ width: 1.105 * camera.aspect * halfHeight, height: 2 * halfHeight }),
      W.createUnlitMaterial3D({ color: 0x112532, transparent: true, opacity: 0.86 })
    );
    camera.addChild(panel);
    lab.onToggle(() => {
      const left = lab.isOn('left');
      panel.setPosition((left ? -1 : 1) * 0.4475 * camera.aspect * halfHeight, 0, -0.5);
      const shot = fitCamera3D(camera, workbenchShot(left, lab.isOn('case'), lab.isOn('limit')));
      // Show the limiting shot for diagnosis. A game can keep its current pose when !shot.fits.
      lab.look(shot.position, shot.target);
      lab.note('Distance / 距离', shot.distance.toFixed(2));
      lab.note('Clipped / 裁剪', shot.clipped.length + ' ' + shot.reasons.join(', '));
    });
  }
};
