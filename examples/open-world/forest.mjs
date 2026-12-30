// SPDX-License-Identifier: Apache-2.0
// Four square kilometres of hills with 200,000 trees and a hamlet, all of them instances of three trees and one house.
// Near ones are drawn in full, then two coarser models, then pictures of the first that are baked when the page opens.
import { createGatehouse } from './kit/building.mjs';
import { tilingNoise } from './kit/kit.mjs';
import { createTree } from './kit/trees.mjs';

const EDGE = 2000,
  CELLS = 250;
/** Where the first, second and third model of a tree end, in metres; the pictures go on to the horizon. */
const TREE_REACH = [38, 100, 190],
  HOUSE_REACH = [60, 160, 320];

export default {
  title: 'Forest / 森林',
  toggles: [
    { key: 'trees', label: 'Trees / 树', on: true },
    { key: 'fade', label: 'Dithered levels / 抖动切换', on: true },
    { key: 'shadows', label: 'Shadows / 阴影', on: true },
    { key: 'simple', label: 'Simple shadows past 25 m / 25 米外简化投影', on: true },
    { key: 'fog', label: 'Haze / 薄雾', on: true },
    { key: 'walk', label: 'Walk / 行走', on: true },
    { key: 'plain', label: 'Ordinary instances instead / 改用普通实例', on: false }
  ],
  async setup(lab) {
    const { kit, renderer, scene, seeded } = lab;
    const W = lab.need(
      'Mesh3D',
      'InstancedMesh3D',
      'Texture3D',
      'createGeometry3D',
      'createStandardMaterial3D',
      'createMassInstances3D',
      'createImpostor3D',
      'bakeImpostor3D'
    );
    const sunWay = [0.55, 0.5, 0.35];
    renderer.exposure = 0.7;
    kit.addSky({ sun: sunWay });
    const sun = kit.addSun({ direction: sunWay, cascades: 4, distance: 260 });

    const noise = tilingNoise(seeded(5), 16),
      wood = tilingNoise(seeded(9), 32);
    /** The way through the wood: where it lies across, at `z`. */
    const way = z => 26 * Math.sin(z / 70) + 9 * Math.sin(z / 23 + 1);
    const smooth = (from, to, value) => {
      const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
      return t * t * (3 - 2 * t);
    };
    const hill = (x, z) => {
      const u = ((x / EDGE + 0.5) * 16 + 16) % 16,
        v = ((z / EDGE + 0.5) * 16 + 16) % 16,
        // The way leads down into a valley, with hills on either hand and a ridge across its end.
        apart = smooth(40, 420, Math.abs(x - way(z))),
        fall = smooth(-300, 30, z) * 44 + smooth(420, 950, -z) * 90;
      return noise(u, v) * 16 * (0.25 + apart * 1.6) + noise((u * 3) % 16, (v * 3) % 16) * 4 + apart * 34 + fall;
    };
    addHills(lab, W, hill, way);

    // Woods with clearings: whether a tree stands at a place, by noise, and never on the way or in the hamlet.
    const hamlet = [-30, -150, 34];
    const stands = (x, z, random) => {
      const from = Math.abs(x - way(z));
      if (from < 5 + 5 * random) return false;
      // A meadow on the slope leaves the valley in sight.
      if (Math.hypot((x - way(z)) / 46, (z + 70) / 120) < 0.8 + random * 0.3) return false;
      if (Math.hypot(x - hamlet[0], z - hamlet[1]) < hamlet[2]) return false;
      const thick = wood(((x / EDGE + 0.5) * 32 + 32) % 32, ((z / EDGE + 0.5) * 32 + 32) % 32);
      return smooth(0.32, 0.5, thick) > random * 0.92;
    };
    const params = new URLSearchParams(location.search),
      total = Number(params.get('trees') ?? 200000),
      random = seeded(77);
    const kinds = [
      ['oak', 0.36, 3],
      ['birch', 0.22, 5],
      ['spruce', 0.42, 8]
    ];
    const masses = [],
      plain = [];
    const bake = async (levels, name) => {
      const started = performance.now(),
        model = new W.Mesh3D(levels[0].geometry, levels[0].material);
      const impostor = W.createImpostor3D(await W.bakeImpostor3D(renderer, model, { grid: 8, tile: 128 }));
      lab.note(`${name} baked in`, `${Math.round(performance.now() - started)} ms`);
      return impostor;
    };
    for (const [kind, share, seed] of kinds) {
      const { levels, shadow } = createTree(W, { kind, seed, seeded }),
        capacity = Math.round(total * share);
      const mass = W.createMassInstances3D({
        levels: [
          ...levels.map((level, index) => ({ ...level, distance: TREE_REACH[index] })),
          // It ends where the one before does: shadow maps alone show it.
          { ...shadow, distance: TREE_REACH[2] },
          { impostor: await bake(levels, kind) }
        ],
        capacity,
        name: kind
      });
      const places = [];
      while (places.length < capacity) {
        const x = (random() - 0.5) * EDGE,
          z = (random() - 0.5) * EDGE;
        if (!stands(x, z, random())) continue;
        const turn = random() * Math.PI,
          size = 0.62 + random() * 0.55,
          light = 0.72 + random() * 0.28;
        const place = {
          at: [x, hill(x, z) - 0.12, z],
          turn: [0, Math.sin(turn), 0, Math.cos(turn)],
          size,
          tint: [light * (0.86 + random() * 0.14), light, light * 0.9]
        };
        mass.setInstance(places.length, place.at, place.turn, place.size, place.tint);
        places.push(place);
      }
      mass.receiveShadow = true;
      mass.build();
      scene.addChild(mass);
      masses.push(mass);
      plain.push(() => ordinary(W, levels[2], places));
    }
    const house = createGatehouse(W, { seeded });
    const houses = W.createMassInstances3D({
      levels: [
        ...house.levels.map((level, index) => ({ ...level, distance: HOUSE_REACH[index] })),
        { impostor: await bake(house.levels, 'house') }
      ],
      capacity: 9,
      name: 'houses'
    });
    for (let i = 0; i < houses.capacity; i++) {
      const around = i * 2.39996,
        far = 6 + Math.sqrt(i) * 9,
        x = hamlet[0] + Math.cos(around) * far,
        z = hamlet[1] + Math.sin(around) * far,
        turn = around + 1.2;
      houses.setInstance(i, [x, hill(x, z) - 0.3, z], [0, Math.sin(turn / 2), 0, Math.cos(turn / 2)]);
    }
    houses.receiveShadow = true;
    scene.addChild(houses);
    masses.push(houses);

    let walking = true,
      gone = 0,
      stood;
    const walk = () => {
      // There and back over 120 metres, looking along the way.
      const z = 60 - (60 - 60 * Math.cos(gone / 14)),
        x = way(z);
      lab.look([x, hill(x, z) + 1.75, z], [way(z - 60) - 3, hill(way(z - 30), z - 30) + 3, z - 60]);
    };
    walk();
    lab.onFrame(dt => {
      if (walking && dt > 0) {
        gone += dt;
        walk();
      }
      const sum = key => masses.reduce((all, mass) => all + mass.stats[key], 0);
      if (!stood)
        lab.note('trees and houses in view, in the shadow maps', `${sum('visible')}, ${sum('shadowVisible')}`);
    });
    const params3 = ['x', 'y', 'z', 'tx', 'ty', 'tz'].map(key => Number(params.get(key)));
    lab.onToggle((key, on) => {
      if (key === 'trees') for (const mass of masses) mass.visible = on;
      if (key === 'fade') for (const mass of masses) mass.fade = on ? 0.12 : 0;
      if (key === 'shadows') sun.castShadow = on;
      if (key === 'simple')
        for (const mass of masses) mass.shadowDistances = on ? mass.levels.slice(2).map(() => 25) : undefined;
      if (key === 'fog')
        scene.fog = on ? { kind: 'exponential', color: [0.5, 0.58, 0.68], density: 0.0011 } : undefined;
      if (key === 'walk') walking = on;
      if (key === 'plain') {
        if (on && !stood) for (const mesh of (stood = plain.map(make => make()))) scene.addChild(mesh);
        for (const mesh of stood ?? []) mesh.visible = on;
        for (const mass of masses.slice(0, 3)) mass.visible = !on && lab.isOn('trees');
      }
    });
    if (params.has('x')) {
      walking = false;
      lab.look(params3.slice(0, 3), params3.slice(3));
    }
  }
};

/** The same trees as plain instances of the coarsest model: all of them, every frame. */
function ordinary(W, level, places) {
  const mesh = new W.InstancedMesh3D(level.geometry, level.material, places.length),
    matrix = new Float32Array(16);
  places.forEach(({ at, turn, size }, index) => {
    const s = 2 * turn[1] * turn[3] * size,
      c = (1 - 2 * turn[1] * turn[1]) * size;
    matrix.set([c, 0, -s, 0, 0, size, 0, 0, s, 0, c, 0, ...at, 1]);
    mesh.setMatrixAt(index, matrix);
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function addHills({ kit, scene }, W, hill, way) {
  const positions = [],
    uvs = [],
    colors = [],
    indices = [];
  // Cells grow with the distance from the middle, where the camera walks.
  const line = Array.from({ length: CELLS + 1 }, (_, i) => {
    const t = (i / CELLS) * 2 - 1;
    return (t * 0.28 + t ** 3 * 0.72) * EDGE * 0.5;
  });
  for (const z of line)
    for (const x of line) {
      positions.push(x, hill(x, z), z);
      uvs.push(x / 5, z / 5);
      const trodden = Math.max(0, 1 - Math.abs(x - way(z)) / 3.2) ** 0.6;
      colors.push(0.5 + 0.5 * trodden, 0.62 + 0.16 * trodden, 0.36 + 0.26 * trodden);
    }
  const wide = line.length;
  for (let j = 0; j < CELLS; j++)
    for (let i = 0; i < CELLS; i++) {
      const at = j * wide + i;
      indices.push(at, at + wide, at + wide + 1, at, at + wide + 1, at + 1);
    }
  const geometry = W.createGeometry3D({ positions, uvs, colors, indices });
  geometry.computeNormals();
  const ground = new W.Mesh3D(
    geometry,
    W.createStandardMaterial3D({
      ...kit.surface({ color: 0x7f7a5c, grain: 28, seed: 3 }),
      vertexColors: true,
      metallic: 0,
      roughness: 1
    })
  );
  ground.name = 'hills';
  ground.castShadow = false;
  ground.receiveShadow = true;
  scene.addChild(ground);
  return ground;
}
