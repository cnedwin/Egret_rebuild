// SPDX-License-Identifier: Apache-2.0
// Same water, sunlight, tree identities and horizontal rock anchors on both sides of the comparison.
import surf from './tidal-surf.mjs';
import { bedY } from './kit/tidal-shore.mjs';
import { createTree } from './kit/trees.mjs';

// Cover the sides of the bay with low headlands. Sample this same function for the tree roots.
const ridges = [
  [-15.2, -4.2, 8.2, 6.8, 4.5],
  [15.4, -5.3, 7.6, 9.4, 4.6],
  [-26, -28, 15, 10, 8.4],
  [20, -35, 14, 14, 8.3]
];

function hill(x, z, [cx, cz, width, depth, height]) {
  const a = (x - cx) / width,
    b = (z - cz) / depth;
  const rough = 0.27 * Math.sin(x * 1.4 + z) + 0.32 * Math.sin(z * 0.9 - x * 0.73);
  // Dive under the actual seabed before reaching the edges of the mesh. Otherwise the depth
  // discontinuity draws a rectangular line across refracted light and shoreline foam.
  const coast = height * (1 - a * a - b * b) - 1.2 + rough;
  const t = Math.min(1, Math.max(0, (Math.max(Math.abs(a), Math.abs(b)) - 0.82) / 0.16));
  return coast + (Math.min(coast, bedY(x, z) - 1.5) - coast) * t * t * (3 - 2 * t);
}

function headlands(lab) {
  const W = lab.world3d,
    positions = [],
    colors = [],
    indices = [],
    uvs = [];
  const n = 56;
  for (const ridge of ridges) {
    const [cx, cz, width, depth] = ridge;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const x = cx + ((i * 2) / n - 1) * width,
          z = cz + ((j * 2) / n - 1) * depth;
        const y = hill(x, z, ridge),
          at = positions.length / 3;
        positions.push(x, y, z);
        uvs.push((x + y * 0.41) / 2.6, (z + y * 0.65) / 2.6);
        const moss = Math.min(1, Math.max(0, (y - 0.43) * 1.8));
        const stain = 0.66 + 0.17 * Math.sin(x * 4.3 + z) + 0.2 * Math.cos(z * 3.3 - x * 2.2);
        colors.push((0.14 - 0.056 * moss) * stain, (0.105 + 0.032 * moss) * stain, (0.082 - 0.057 * moss) * stain);
        if (i && j) indices.push(at, at - n - 1, at - 1, at - 1, at - n - 1, at - n - 2);
      }
  }
  const land = new W.Mesh3D(
    W.createGeometry3D({ positions, colors, indices, uvs }),
    W.createStandardMaterial3D({
      ...lab.kit.surface({
        color: 0xf3e7d6,
        size: 256,
        grain: 46,
        seed: 196,
        strength: 0.37,
        roughness: 0.87,
        vary: 0.17
      }),
      vertexColors: true
    })
  );
  lab.scene.addChild(land);
  const plan = W.createGrovePlan3D({
    seed: 417,
    layer: 'headland',
    version: '1',
    cellCm: 114,
    species: [
      { kind: 'oak', weight: 2, spacingCm: 171, ages: [{ age: 9, weight: 1 }] },
      { kind: 'spruce', weight: 1, spacingCm: 148, ages: [{ age: 11, weight: 1 }] }
    ],
    sample(x, z) {
      const y = Math.max(...ridges.map(r => hill(x / 100, z / 100, r)));
      return y < 0.76 ? null : { heightCm: Math.round(y * 100), density: 930 };
    }
  });
  const points = plan.region(-43, -50, 80, 56);
  const models = new Map();
  for (const kind of ['oak', 'spruce']) {
    const { levels, shadow } = createTree(W, {
      kind,
      height: kind === 'oak' ? 2.45 : 4.3,
      seed: 32,
      seeded: lab.seeded
    });
    models.set(kind, { levels: [{ ...levels[1], distance: 19 }, levels[2]], shadow });
  }
  const trees = W.createGroveInstances3D({
    points,
    models,
    name: 'headland-trees',
    offsetY: -0.17,
    shadowFrom: 0,
    shadowDistance: 36,
    blockSize: 8,
    tint: point => [0.78, point.tint / 1000, 0.85]
  });
  lab.scene.addChild(trees.root);
  return trees;
}

// Use the original instance matrices as the source of the anchors. Keep all three axis lengths.
// A small set of shared forms replaces the two regular solids, without a mesh per stone.
function coastRocks(W, sources, level) {
  const root = new W.Object3D();
  const batches = new Map();
  for (const source of sources) {
    const reef = source.name === 'reef';
    for (let i = 0; i < source.count; i++) {
      const m = source.instanceMatrices.subarray(i * 16, (i + 1) * 16);
      const x = m[12],
        z = m[14];
      const scale = [0, 4, 8].map(k => Math.hypot(m[k], m[k + 1], m[k + 2]));
      const big = reef && scale[0] > 1.55;
      // These fixed cameras stay in the bay. The distant islands never enter the close-up.
      const distant = reef && z < -16;
      const kind = !reef ? 'cobble' : big && !distant ? (x < 0 ? 'sandstone' : 'basalt') : 'granite';
      const variant = big || distant ? 0 : i % 2;
      const detail = distant ? 1 : big ? 3 : reef ? 2 : 1;
      const key = kind + '-' + variant + '-' + detail;
      if (!batches.has(key)) batches.set(key, { kind, detail, variant, rows: [] });
      const yaw = Math.atan2(m[8], m[10]);
      const fit = W.fitRock3D({
        x,
        z,
        size: scale.map(s => 2 * s),
        yaw,
        heightAt: bedY,
        maxTilt: 0.32,
        burial: reef ? 0.41 : 0.32
      });
      // The five green caps and far outcrops have another rock underneath, not the open sea floor.
      const top = reef && m[13] > 0;
      const y = !distant && !top ? fit.position[1] : Math.max(m[13], fit.position[1]);
      const tint = [...source.instanceColors.subarray(i * 3, i * 3 + 3)];
      batches.get(key).rows.push({ position: [x, y, z], rotation: fit.rotation, scale, tint });
    }
  }
  const materials = new Map();
  for (const [key, { kind, detail, variant, rows }] of batches) {
    const seed = 147 + 53 * variant;
    if (!materials.has(kind))
      materials.set(
        kind,
        W.createRockMaterial3D({
          kind,
          waterLevel: level,
          vertexColors: true,
          moss: kind === 'cobble' ? 0.02 : 0.41,
          wetBand: 0.53,
          scale: kind === 'cobble' ? 0.93 : 2.2,
          strength: 0.95,
          bump: 0.4
        })
      );
    const geometry = W.createRockGeometry3D({ kind, seed, detail });
    const mesh = new W.InstancedMesh3D(geometry, materials.get(kind), rows.length);
    mesh.name = key;
    mesh.castShadow = detail >= 2;
    mesh.receiveShadow = true;
    rows.forEach(({ position, rotation, scale, tint }, i) => {
      mesh.setTransformAt(i, position, rotation, scale);
      mesh.setColorAt(i, ...tint);
    });
    root.addChild(mesh);
  }
  return root;
}

export default {
  title: 'The rocky cove / 林岸礁石',
  toggles: [
    { key: 'rocks', label: 'Rock detail / 岩石细节', on: true },
    { key: 'ledge', label: 'Cliff / 岩岸近景', on: false },
    ...surf.toggles
  ],
  setup(lab) {
    const { shore, sea, sunLight } = surf.setup(lab, [0.91, 0.55, 0.035]);
    lab.scene.fog.density = 0.009;
    lab.renderer.exposure = 0.82;
    sunLight.castShadow = true;
    Object.assign(sunLight.shadow, { cascades: 2, cascadeDistance: 38, normalBias: 0.012 });
    const trees = headlands(lab);
    const old = shore.children.filter(o => o.name === 'reef' || o.name === 'shells-and-pebbles');
    let rocks;
    const switchRocks = on => {
      if (on && !rocks) {
        rocks = coastRocks(lab.world3d, old, sea.position[1]);
        shore.addChild(rocks);
      }
      if (rocks) rocks.visible = on;
      for (const mesh of old) mesh.visible = !on;
    };
    const view = () => {
      if (lab.isOn('ledge')) lab.look([-2.65, 1.76, 4.45], [-7.7, 0.96, -0.15]);
      else if (lab.isOn('high')) lab.look([1, 15, 5], [0, 0, -4]);
      else if (lab.isOn('near')) lab.look([1, 2.55, 4.1], [0, -0.4, 1.25]);
      else lab.look([3.4, 3.55, 11.3], [0, 0.58, -2.5]);
    };
    switchRocks(lab.isOn('rocks'));
    view();
    lab.onToggle((key, on) => {
      if (key === 'rocks') switchRocks(on);
      if (key === 'near' || key === 'high' || key === 'ledge') view();
    });
    return {
      trees,
      sea,
      old,
      get rocks() {
        return rocks;
      }
    };
  }
};
