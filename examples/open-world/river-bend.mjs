// SPDX-License-Identifier: Apache-2.0
// A fixed riverbed, two bridge piers, a shoal and three leaves. The water shader
// loops, but the leaves keep integrating the current in world metres.
export default {
  title: 'River bend / 河湾与浅滩',
  toggles: [
    { key: 'above', label: 'From above / 俯看河湾', on: false },
    { key: 'flow', label: 'Time / 水流与漂叶', on: true },
    { key: 'mirror', label: 'Planar reflection / 平面倒影', on: true }
  ],
  setup(lab) {
    const { renderer, scene, camera, kit } = lab;
    const w = lab.need(
      'Mesh3D',
      'InstancedMesh3D',
      'createGeometry3D',
      'createStandardMaterial3D',
      'createRiver3D',
      'createBoxGeometry3D',
      'createCylinderGeometry3D'
    );
    const sun = [-0.55, 0.72, -0.36];
    kit.addSky({ sun, intensity: 0.64 });
    kit.addSun({ direction: sun, intensity: 2.35, distance: 60, cascades: 2 });
    scene.fog = { kind: 'exponential', color: [0.54, 0.67, 0.7], density: 0.011 };
    const random = lab.seeded(281);
    const points = [
      [-6, -56, 10, 1.5, 1.1],
      [-4, -24, 8, 1.2, 1.25],
      [4, -8, 9, 1.1, 1.45],
      [-4, 8, 8.5, 0.62, 1.6],
      [4, 24, 10, 1.5, 1.1],
      [8, 56, 11, 1.4, 1]
    ].map(([x, z, width, depth, speed]) => ({ x, z, width, depth, speed }));
    const piers = [1.6, 6.4].map(x => ({ x, z: -8, radius: 0.42 }));
    const rocks = [
      { x: 0.5, z: 0.85, radius: 1.05 },
      { x: 1.63, z: 1.4, radius: 0.51 },
      { x: -3.85, z: 1.5, radius: 0.7 },
      { x: -1.4, z: 5.7, radius: 0.55 }
    ];
    const across = 40;
    const river = w.createRiver3D({
      points,
      across,
      step: 0.25,
      chunkRows: 64,
      obstacles: [...piers, ...rocks],
      water: {
        color: 0x398276,
        deepColor: 0x124344,
        clarity: 0.72,
        depthFade: 1.5,
        roughness: 0.19,
        thickness: 0.37,
        foamWidth: 0.16,
        rippleStrength: 0.075,
        rippleLength: 0.85,
        reflectionSize: 512,
        reflectionMask: true,
        reflectionBlur: true,
        refractionDepthTest: true
      }
    });
    scene.addChild(river.root);
    lab.note('River / 河道', Math.round(river.length) + ' m · ' + river.chunks.length + ' meshes');
    const material = options => w.createStandardMaterial3D({ roughness: 0.85, ...options });
    function mesh(geometry, paint, x = 0, y = 0, z = 0) {
      const m = scene.addChild(new w.Mesh3D(geometry, paint));
      m.castShadow = m.receiveShadow = true;
      return m.setPosition(x, y, z);
    }

    // The channel continues over chunk joins. Copy each cross section once.
    const banks = [],
      positions = [],
      indices = [],
      colors = [],
      uvs = [];
    const margin = 20,
      stride = 2 * margin + across + 1;
    const rise = (d, z) =>
      (1 - Math.exp(-d * 0.65)) * (0.54 + 0.12 * Math.cos(z * 1.7) + 0.06 * d) +
      Math.max(0, d - 5) * (0.15 + 0.13 * Math.sin(0.25 * z + 0.45 * d));
    let row = 0;
    for (const chunk of river.chunks) {
      const p = chunk.geometry.getAttribute('position').data;
      for (let start = row ? 3 * (across + 1) : 0; start < p.length; start += 3 * (across + 1), row++) {
        for (let j = -margin; j <= across + margin; j++) {
          const column = Math.min(across, Math.max(0, j)),
            at = start + 3 * column;
          const dx = (j - column) * (0.18 + 0.095 * Math.abs(j - column));
          const x = p[at] + dx,
            z = p[at + 2],
            d = Math.abs(dx);
          const y = d ? rise(d, z) : -Math.max(0.035, river.sample(x, z).depth);
          if (j === 0 || j === across) banks.push({ x, z, side: j ? 1 : -1 });
          const grass = Math.min(1, d * (0.66 + 0.2 * Math.sin(z * 2)));
          positions.push(x, y, z);
          colors.push(0.65 - grass * 0.48, 0.5 - grass * 0.24, 0.3 - grass * 0.25);
          uvs.push(x * 0.34, z * 0.34);
          if (row && j > -margin) {
            const end = positions.length / 3 - 1,
              a = end - stride - 1;
            indices.push(a, end - 1, a + 1, a + 1, end - 1, end);
          }
        }
      }
    }
    const ground = mesh(
      w.createGeometry3D({ positions, colors, uvs, indices }),
      material({ ...kit.surface({ color: 0xe0d4ba, size: 256, grain: 18, seed: 875 }), vertexColors: true })
    );
    ground.castShadow = false;

    // Reuse the kit's boulders and groves, moving the instances to these banks.
    const bank = () => banks[Math.floor(random() * banks.length)];
    const turn = () => {
      const a = random() * Math.PI;
      return [0, Math.sin(a), 0, Math.cos(a)];
    };
    const stone = kit.addRocks({ count: 178, color: 0x7b7870 });
    for (let i = 0; i < stone.capacity; i++) {
      const rock = rocks[i];
      const b = bank(),
        d = random() * 0.85 - 0.15;
      const scale = rock ? rock.radius * 1.32 : 0.08 + random() ** 3 * 0.58;
      stone.setTransformAt(i, rock ? [rock.x, -0.1, rock.z] : [b.x + b.side * d, rise(d, b.z), b.z], turn(), scale);
    }
    const { trunks, crown } = kit.addTrees({ count: 126 });
    for (let i = 0; i < trunks.capacity; i++) {
      const b = bank(),
        d = 2 + random() ** 2 * 17;
      const place = [b.x + b.side * d, rise(d, b.z) - 0.16, b.z],
        angle = turn(),
        height = 3.8 + random() * 6.5;
      trunks.setTransformAt(i, place, angle, height);
      crown.setTransformAt(i, place, angle, height);
      crown.setColorAt(i, 0.55 + random() * 0.7, 0.64 + random() * 0.5, 0.66);
    }
    const reeds = scene.addChild(
      new w.InstancedMesh3D(
        w.createGeometry3D({ positions: [-0.038, 0, 0, 0.038, 0, 0, 0.16, 0.76, 0.1] }),
        material({ color: 0x879541, side: 'double' }),
        1800
      )
    );
    for (let i = 0; i < reeds.capacity; i += 10) {
      const b = bank(),
        d = random() * 0.62;
      for (let j = i; j < i + 10; j++) {
        reeds.setTransformAt(j, [b.x + b.side * d, rise(d, b.z) - 0.1, b.z], turn(), 0.4 + random() * 0.82);
      }
    }

    // The two pillars coincide with the flow obstacles. The deck and handrails
    // run across the bend, perpendicular to the current at the middle station.
    const wood = material({ color: 0x874a29 }),
      slate = material({ color: 0x908879 });
    const pier = w.createCylinderGeometry3D({ radiusTop: 0.4, radiusBottom: 0.5, height: 2.5, radialSegments: 12 });
    for (const p of piers) mesh(pier, slate, p.x, -0.2, p.z);
    const beam = (width, height, depth, x, y, z) =>
      mesh(w.createBoxGeometry3D({ width, height, depth }), wood, x, y, z);
    beam(15, 0.3, 2.1, 4, 1.14, -8);
    for (const z of [-8.95, -7.05]) {
      beam(15, 0.09, 0.13, 4, 2.04, z);
      for (let j = -3; j <= 11; j += 2) beam(0.15, 0.95, 0.15, j, 1.68, z);
    }

    const leaf = w.createGeometry3D({
      positions: [0, 0, -0.22, -0.12, 0.01, 0, 0, 0, 0.22, 0.12, 0.01, 0],
      indices: [0, 1, 2, 0, 2, 3]
    });
    const leaves = [
      [-2.7, 2.15],
      [0.55, -2.7],
      [3.9, -3.5]
    ].map(([x, z], i) => ({
      x,
      z,
      startX: x,
      startZ: z,
      flow: river.sample(x, z),
      node: mesh(leaf, material({ color: [0xf9a72a, 0xff6827, 0xf6d942][i], side: 'double' }), x, 0.025, z)
    }));
    lab.onFrame(dt => {
      if (!dt || !lab.isOn('flow')) return;
      river.update(dt);
      for (const p of leaves) {
        const s = river.sample(p.x, p.z, p.flow);
        if (!s || p.z > 24) {
          p.x = p.startX;
          p.z = p.startZ;
        } else {
          p.x += s.vx * dt;
          p.z += s.vz * dt;
          p.node.setRotation(0, Math.atan2(s.vx, s.vz), 0);
        }
        p.node.setPosition(p.x, 0.025, p.z);
      }
    });
    lab.onToggle((key, on) => {
      if (key === 'above') {
        if (on) lab.look([3, 32, 12], [0, 0, 0]);
        else lab.look([-3.1, 1.48, 8.2], [0.9, 0.22, -1.2]);
      }
      if (key === 'mirror') river.material.reflectionMap = on ? river.reflection.texture : undefined;
    });
    lab.onDraw(() => {
      if (lab.isOn('mirror')) river.renderReflection(renderer, scene, camera);
      renderer.render(scene, camera);
    });
  }
};
