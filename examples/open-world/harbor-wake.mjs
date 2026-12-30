// SPDX-License-Identifier: Apache-2.0
// A pilot launch makes a 13-second circuit. The current runs west, even while
// the engine is stopped. Change cameras during the turn and watch the old wake.
const LEVEL = -1.65;
const CURRENT = -0.5;
const RADIUS = 2.4;
const BOW = 1.18;

export default {
  title: 'Pilot launch / 港湾引航艇',
  history: true,
  toggles: [
    { key: 'wake', label: 'Foam trail / 航迹', on: true },
    { key: 'high', label: 'Overhead / 俯视', on: false }
  ],
  setup(lab) {
    const { scene, camera, renderer, kit } = lab;
    const W = lab.need(
      'Mesh3D',
      'Object3D',
      'createStandardMaterial3D',
      'createBoxGeometry3D',
      'createCylinderGeometry3D',
      'createGeometry3D',
      'createWater3D',
      'createWake3D'
    );
    const sun = [-0.58, 0.69, 0.42];
    kit.addSky({ sun, size: 64, intensity: 0.68 });
    kit.addSun({ direction: sun, intensity: 2.45, shadow: false });
    const water = scene.addChild(
      W.createWater3D({
        width: 52,
        depth: 34,
        segmentsX: 128,
        segmentsZ: 88,
        filterWaves: true,
        amplitude: 0.037,
        wavelength: 3.6,
        steepness: 0.16,
        rippleStrength: 0.055,
        color: 0x207e89,
        deepColor: 0x053453,
        clarity: 0.74,
        foamWidth: 0.28,
        roughness: 0.23,
        reflectionSize: 256,
        reflectionBlur: true,
        reflectionMask: true,
        refractionDepthTest: true
      })
    );
    water.setPosition(0, LEVEL, 0).updateWorldMatrix();
    water.reflection.shadows = false;
    const wake = scene.addChild(
      W.createWake3D({
        width: 1.35,
        capacity: 52,
        lifetime: 5,
        heightAt: (x, z) => water.heightAt(x, z)
      })
    );

    // Reuse the same two shapes and the same paints on the quay and the boat.
    const cube = W.createBoxGeometry3D({});
    const round = W.createCylinderGeometry3D({ radiusTop: 0.5, radiusBottom: 0.5, height: 1, radialSegments: 12 });
    const paints = new Map();
    const ivory = 0xffedcc,
      red = 0xe44c26,
      blue = 0x18394d,
      oak = 0x8c5137,
      gold = 0xffb72f;
    function part(parent, color, x, y, z, width, height, depth, shape = cube) {
      if (!paints.has(color)) paints.set(color, W.createStandardMaterial3D({ color, roughness: 0.62 }));
      const mesh = parent.addChild(new W.Mesh3D(shape, paints.get(color)));
      mesh.setPosition(x, y, z).setScale(width, height, depth);
      mesh.castShadow = false;
      return mesh;
    }
    const port = scene.addChild(new W.Object3D());
    port.name = 'harbor';
    port.setPosition(0, LEVEL, 0);
    part(port, 0x436969, 0, -2.7, 0, 52, 0.2, 34);
    part(port, 0x746053, 0, -0.92, -13, 40, 3.3, 8);
    part(port, 0xc4aa82, 0, 0.72, -9.05, 40, 0.25, 0.5);
    for (let i = -2; i <= 2; i++) {
      const x = i * 3.35 - 1,
        h = i % 2 ? 2 : 2.65;
      part(port, [gold, ivory, 0x619398, red, ivory][i + 2], x, 0.77 + h / 2, -11.5, 3, h, 3);
      part(port, blue, x, 0.8 + h, -11.5, 3.25, 0.22, 3.4);
      part(port, 0x30546a, x, 1.55, -9.98, 1.5, 1.55, 0.1);
      part(port, oak, x, 0, -8.65, 0.36, 2.8, 0.36, round);
      part(port, ivory, x, 1.32, -8.65, 0.38, 0.24, 0.38, round);
    }
    part(port, oak, -9.8, 0.42, -4, 2.4, 0.27, 11);
    for (const z of [-7, -3, 1]) part(port, blue, -9, -0.55, z, 0.4, 3.1, 0.4, round);
    for (let i = 0; i < 4; i++) part(port, i % 2 ? red : ivory, 8.3, 1.32 + i * 1.1, -10.5, 1.5, 1.1, 1.5, round);
    part(port, blue, 8.3, 5.3, -10.5, 2, 0.25, 2, round);
    part(port, gold, 8.3, 5.8, -10.5, 1.1, 0.8, 1.1, round);
    part(port, red, 8.3, 6.3, -10.5, 1.5, 0.22, 1.5, round);

    // Flared gunwales taper to a point at local +X.
    const boat = scene.addChild(new W.Object3D());
    boat.name = 'pilot-launch';
    const positions = [],
      indices = [];
    for (const [y, scale] of [
      [-0.34, 0.75],
      [0.43, 1]
    ]) {
      for (const [x, z] of [
        [-1.52, -0.64],
        [-1.52, 0.64],
        [0.7, 0.64],
        [1.7, 0],
        [0.7, -0.64]
      ])
        positions.push(x * scale, y, z * scale);
    }
    for (let i = 0; i < 5; i++) {
      const j = (i + 1) % 5;
      indices.push(i, j, i + 5, j, j + 5, i + 5);
    }
    indices.push(5, 6, 7, 5, 7, 8, 5, 8, 9);
    part(boat, red, 0, 0, 0, 1, 1, 1, W.createGeometry3D({ positions, indices }));
    part(boat, ivory, -0.34, 0.46, 0, 2.4, 0.1, 1.32);
    part(boat, gold, -0.21, 0.72, 0, 1.16, 0.43, 1.02);
    part(boat, blue, -0.21, 1.1, 0, 1.1, 0.36, 1);
    part(boat, ivory, -0.21, 1.33, 0, 1.38, 0.12, 1.21);
    part(boat, blue, -0.52, 1.68, 0, 0.065, 0.7, 0.065);
    part(boat, red, -0.71, 1.9, 0, 0.38, 0.2, 0.04);

    let clock = 0,
      previous = 0;
    function navigate(dt) {
      const t = (Math.round(clock * 1e9) / 1e9) % 13;
      let x,
        z,
        yaw,
        vx,
        vz = 0,
        rate = 0,
        phase;
      if (t < 3) {
        phase = 'Against current / 逆流';
        vx = 10 / 3;
        x = -5 + vx * t;
        z = RADIUS;
        yaw = 0;
      } else if (t < 5 || t >= 11) {
        phase = 'Turn / 掉头';
        rate = Math.PI / 2;
        yaw = rate * (t < 5 ? t - 3 : t - 9);
        x = (t < 5 ? 5 : -5) + RADIUS * Math.sin(yaw);
        z = RADIUS * Math.cos(yaw);
        vx = RADIUS * rate * Math.cos(yaw);
        vz = -RADIUS * rate * Math.sin(yaw);
      } else {
        phase = t < 8 ? 'Downstream / 顺流' : t < 9 ? 'Stop / 急停' : 'Drift / 随流';
        yaw = Math.PI;
        z = -RADIUS;
        vx = t < 8 ? -3 : t < 9 ? 0 : CURRENT;
        x = t < 8 ? 5 - 3 * (t - 5) : -4 + CURRENT * Math.max(0, t - 9);
      }
      const c = Math.cos(yaw),
        s = Math.sin(yaw);
      boat.setPosition(x, water.heightAt(x, z), z).setRotation(0, yaw, 0);
      wake.update(
        dt,
        {
          x: x + BOW * c,
          z: z - BOW * s,
          velocityX: vx - BOW * s * rate,
          velocityZ: vz - BOW * c * rate,
          immersion: 1
        },
        CURRENT
      );
      if (t >= 8 && previous < 8) wake.ripple(x - BOW * c, z, 0.7);
      previous = t;
      lab.note('Loop / 航段', phase);
      lab.note('Foam fronts / 泡沫波列', wake.count);
    }
    lab.look([4, 8, 14], [0, LEVEL, -1.6]);
    navigate(0);
    lab.onFrame(dt => {
      clock += dt;
      water.update(dt);
      navigate(dt);
    });
    lab.onToggle((key, on) => {
      if (key === 'wake') wake.visible = on;
      if (key === 'high') {
        if (on) lab.look([0, 19, 0.3], [0, LEVEL, 0]);
        else lab.look([4, 8, 14], [0, LEVEL, -1.6]);
      }
    });
    lab.onDraw(() => {
      water.renderReflection(renderer, scene, camera);
      renderer.render(scene, camera);
    });
  }
};
