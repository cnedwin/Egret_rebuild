// SPDX-License-Identifier: Apache-2.0
// A channel by the outer islands. The wind turns from 359 to 0 degrees,
// then to 90. The swell, light and moorings keep their bearings.
export default {
  title: 'Wind over swell / 外海转风',
  toggles: [{ key: 'high', label: 'High view / 高处远眺', on: false }],
  setup(lab) {
    const { scene, kit } = lab;
    const W = lab.need(
      'Mesh3D',
      'Object3D',
      'createStandardMaterial3D',
      'createGeometry3D',
      'createCylinderGeometry3D',
      'createWater3D',
      'waterPreset3D'
    );
    const sun = [0.085, 0.2, -0.976];
    kit.addSky({ sun, intensity: 0.84, size: 128, hdr: true });
    kit.addSun({ direction: sun, intensity: 2.3, color: 0xffe3b7, shadow: false });
    scene.fog = { kind: 'exponential', color: [0.56, 0.68, 0.83], density: 0.009 };
    const water = scene.addChild(
      W.createWater3D({
        ...W.waterPreset3D('ocean'),
        windDirection: [1, -0.017455],
        reflectionSize: 0
      })
    );
    water.updateWorldMatrix();

    // Build all the rock faces as one mesh. The outer rings reach below the
    // troughs, leaving no gap as the waves travel past the waterline.
    const random = lab.seeded(413),
      positions = [],
      colors = [];
    function rock(x, z, width, depth, height) {
      const n = 14,
        phase = random() * Math.PI;
      let last;
      function face(a, b, c, shade) {
        const light = 0.75 + random() * 0.4;
        positions.push(...a, ...b, ...c);
        for (let j = 0; j < 3; j++) colors.push(shade[0] * light, shade[1] * light, shade[2] * light);
      }
      for (const [radius, y, shade] of [
        [1.12, -2, null],
        [0.91, height * 0.26, [0.07, 0.1, 0.115]],
        [0.67, height * 0.76, [0.19, 0.17, 0.14]],
        [0.28, height, [0.14, 0.2, 0.095]]
      ]) {
        const ring = [];
        for (let i = 0; i < n; i++) {
          const t = phase + (i * 2 * Math.PI) / n,
            r = radius * (0.88 + 0.23 * random());
          ring.push([x + Math.cos(t) * width * r, y * (0.9 + random() * 0.2), z + Math.sin(t) * depth * r]);
        }
        if (last) {
          for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            face(last[i], ring[i], ring[j], shade);
            face(last[i], ring[j], last[j], shade);
          }
        }
        last = ring;
      }
      for (let i = 0; i < n; i++) face([x, height, z], last[(i + 1) % n], last[i], [0.2, 0.25, 0.11]);
    }
    for (let i = -6; i <= 5; i++) {
      if (i === 0 || i === 1) continue;
      rock(i * 24, -138 + random() * 13, 24 + random() * 9, 18, 7 + random() * 18);
    }
    rock(-53, -68, 17, 12, 11);
    rock(-38, -62, 11, 9, 5);
    rock(-28, -61, 6, 4, 2.4);
    rock(-19, -53, 4, 3, 1.85);
    rock(27, -49, 12, 9, 4.4);
    rock(18, -44, 4.4, 4, 1.9);
    const cliffs = scene.addChild(
      new W.Mesh3D(
        W.createGeometry3D({ positions, colors }),
        W.createStandardMaterial3D({ vertexColors: true, roughness: 0.93 })
      )
    );
    cliffs.castShadow = false;

    const paint = color => W.createStandardMaterial3D({ color, roughness: 0.48 });
    const red = paint(0xf33512),
      cream = paint(0xfff0cf),
      navy = paint(0x193343),
      gold = paint(0xffa51d);
    const lens = W.createStandardMaterial3D({ color: 0xffdc87, emissive: [1.6, 0.72, 0.15] });
    function drum(parent, paint, y, height, bottom, top = bottom) {
      const geometry = W.createCylinderGeometry3D({
        radiusBottom: bottom,
        radiusTop: top,
        height,
        radialSegments: 16
      });
      const mesh = parent.addChild(new W.Mesh3D(geometry, paint));
      mesh.castShadow = false;
      mesh.setPosition(0, y, 0);
    }
    const beacon = scene.addChild(new W.Object3D());
    beacon.setPosition(-38, 4.25, -62);
    drum(beacon, cream, 2.3, 4.6, 1.65, 1.35);
    drum(beacon, red, 5.7, 2.2, 1.35, 1.2);
    drum(beacon, cream, 7.9, 2.2, 1.2, 1.05);
    drum(beacon, navy, 9.2, 0.4, 1.7);
    drum(beacon, lens, 10.1, 1.4, 0.88);
    drum(beacon, red, 11.3, 1, 1.3, 0.14);

    function buoy(x, z, enamel) {
      const node = scene.addChild(new W.Object3D());
      node.name = 'buoy';
      drum(node, navy, -0.19, 0.56, 0.5, 0.83);
      drum(node, enamel, 0.25, 0.32, 0.83, 0.77);
      drum(node, cream, 0.49, 0.16, 0.77, 0.64);
      drum(node, enamel, 0.72, 0.3, 0.64, 0.39);
      drum(node, navy, 0.91, 0.08, 0.43);
      drum(node, enamel, 1.34, 0.8, 0.18, 0.11);
      drum(node, cream, 1.74, 0.09, 0.3);
      drum(node, lens, 1.9, 0.25, 0.12);
      drum(node, enamel, 2.15, 0.25, 0.24, 0);
      return { node, x, z };
    }
    const buoys = [buoy(-1.4, 2, red), buoy(5.1, -7.6, gold), buoy(-11.4, -19, red)];
    function floatBuoys() {
      for (const { node, x, z } of buoys) {
        const riseX = water.heightAt(x + 0.7, z) - water.heightAt(x - 0.7, z);
        const riseZ = water.heightAt(x, z + 0.7) - water.heightAt(x, z - 0.7);
        node.setPosition(x, water.heightAt(x, z), z);
        node.setRotation(-Math.atan2(riseZ, 1.4), 0, Math.atan2(riseX, 1.4));
      }
    }
    floatBuoys();

    // Split a step at each command, including when a capture jumps straight
    // to a sample time. Only the wind changes. The swell still travels along
    // the ocean preset's original direction.
    const turns = [
      [3.5, [1, 0]],
      [7.5, [0, 1]]
    ];
    let next = 0,
      clock = 0;
    lab.onFrame((dt, time) => {
      const end = time ?? clock + dt;
      while (next < turns.length && end >= turns[next][0]) {
        const [at, direction] = turns[next++];
        water.update(at - clock);
        clock = at;
        water.turnWind(direction, 2);
      }
      water.update(end - clock);
      clock = end;
      floatBuoys();
      lab.note(
        'Wind / 转风',
        end < 3.5 ? '359°' : end < 5.5 ? '359° → 0°' : end < 7.5 ? '0°' : end < 9.5 ? '0° → 90°' : '90°'
      );
    });
    lab.onToggle((key, on) => {
      if (key !== 'high') return;
      if (on) lab.look([14, 28, 32], [-2, 0, -14]);
      else lab.look([5.8, 4.1, 12.2], [0, 0, -9]);
    });
  }
};
