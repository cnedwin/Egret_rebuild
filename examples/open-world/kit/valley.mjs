// SPDX-License-Identifier: Apache-2.0
// The valley of the `together` example: the land of the ground example with a deeper river, a level place for a village
// beside it and mountains around, and what grows there. The camera's place and the ways of the people are given in
// metres ahead of and to the right of one spot on the river's bank.
import { RULES, ease, land, river } from './ground-land.mjs';
import { GROUND_LAYERS, paintGroundLayers } from './ground-layers.mjs';
import { createTree } from './trees.mjs';

/** The land made of fine cells, and the coarse land around it, in metres. */
const NEAR = 512,
  FAR = 2048;
export const WATER_LEVEL = 0.9;
const START = [-46, -33],
  WAY = [-0.667, -0.745],
  LEVEL = 2.5;

/** A place in x and z from metres ahead of the spot and to its right. */
export const place = (ahead, right = 0) => [
  START[0] + WAY[0] * ahead - WAY[1] * right,
  START[1] + WAY[1] * ahead + WAY[0] * right
];
/** The house one can look into needs level ground under all of it. */
const HOUSE = place(15.5, -9.5);
/** Turn of a thing that faces the spot, about +Y. */
export const FACING = Math.atan2(-WAY[0], -WAY[1]);

/** How much a point belongs to the village, 1 in it. It is a round place 42 metres ahead, the way there and the plot of a house beside it. */
function village(x, z) {
  const dx = x - START[0],
    dz = z - START[1],
    ahead = Math.min(42, Math.max(-6, dx * WAY[0] + dz * WAY[1])),
    away = Math.hypot(dx - WAY[0] * ahead, dz - WAY[1] * ahead),
    wide = 7 + 9 * ease(4, 34, ahead);
  return Math.max(ease(wide + 12, wide, away), ease(14, 8, Math.hypot(x - HOUSE[0], z - HOUSE[1])));
}

/** Height in metres of the ground at a point. */
export function height(x, z) {
  const across = Math.abs(x - river(z)),
    out = Math.hypot(x, z);
  const wild = land(x, z) - 1.5 * ease(15, 6, across) + 120 * ease(240, 900, out) * ease(20, 260, across);
  const level = village(x, z) * ease(7, 13, across);
  return wild + (LEVEL + 0.06 * Math.sin(x * 0.9) * Math.sin(z * 0.7) - wild) * level;
}

/** The ground with its twelve layers. Returns the two terrains and a material without layers to compare them with. */
export function addValleyGround(lab, W) {
  const size = 512,
    painted = paintGroundLayers(lab.seeded, size),
    pictures = name => painted.map(layer => ({ width: size, height: size, data: layer[name] })),
    colors = W.createTextureArray3D(pictures('color'), { anisotropy: 8 }),
    surfaces = W.createTextureArray3D(pictures('surface'), { colorSpace: 'linear', anisotropy: 8 });
  const layers = GROUND_LAYERS.map(({ size: metres, heightBlend }) => ({ size: metres, heightBlend }));
  const rules = RULES.map((rule, i) => {
    // Bare soil where people walk; the river's rules go by its height, which the level place would take for a bank.
    if (i === 4)
      return {
        mask: (x, z, y, slope) => Math.max(rule.mask(x, z, y, slope), 0.95 * ease(0.55, 0.95, village(x, z)))
      };
    return i > 4 && i < 9 ? { ...rule, mask: (x, z) => 1 - village(x, z) } : rule;
  });
  const square = (wide, step, texels, sample) => {
    const field = W.createHeightField3D({
      columns: wide / step + 1,
      rows: wide / step + 1,
      width: wide,
      depth: wide,
      sample
    });
    const weights = W.createTerrainWeights3D(field, rules, { width: texels, height: texels }),
      material = W.createTerrainLayersMaterial3D({ colors, surfaces, weights, layers });
    const terrain = W.createTerrain3D(field, material, { chunkCells: 64 }).setShadows(true, true);
    lab.scene.addChild(terrain);
    return terrain;
  };
  const near = square(NEAR, 1, 1025, height),
    // The coarse land lies deep under the fine one, so that neither shows through the other.
    far = square(
      FAR,
      8,
      513,
      (x, z) => height(x, z) - 14 * ease(NEAR / 2 - 6, NEAR / 2 - 30, Math.max(Math.abs(x), Math.abs(z)))
    );
  return { terrains: [near, far], layered: [near.material, far.material] };
}

/** Whether something may grow at a place, `room` metres from the river and the village. */
const wild = (x, z, room) => Math.abs(x - river(z)) > 9 + room && village(x, z) < (room > 2 ? 0.02 : 0.4);

/** Trees and shrubs, `count` in all, near ones as models and far ones as pictures. */
export async function addForest(lab, W, count) {
  const { renderer, scene, seeded } = lab,
    random = seeded(77);
  const kinds = [
    { kind: 'oak', share: 0.26, seed: 3 },
    { kind: 'birch', share: 0.14, seed: 5 },
    { kind: 'spruce', share: 0.34, seed: 8 },
    { kind: 'oak', share: 0.26, seed: 12, height: 2.6, sink: 1, name: 'shrub' }
  ];
  const masses = [];
  for (const { kind, share, seed, height: tall, sink = 0.12, name = kind } of kinds) {
    const { levels, shadow } = createTree(W, { kind, seed, seeded, ...(tall ? { height: tall } : {}) }),
      small = tall !== undefined,
      reach = small ? [14, 34, 70] : [38, 100, 190],
      capacity = Math.round(count * share);
    const model = new W.Mesh3D(levels[0].geometry, levels[0].material),
      impostor = W.createImpostor3D(await W.bakeImpostor3D(renderer, model, { grid: 8, tile: 128 }));
    const mass = W.createMassInstances3D({
      levels: [
        ...levels.map((level, i) => ({ ...level, distance: reach[i] })),
        // It ends where the one before does: shadow maps alone show it.
        { ...shadow, distance: reach[2] },
        { impostor }
      ],
      capacity,
      name
    });
    mass.shadowDistances = small ? [10, 10, 10] : [25, 25, 25];
    for (let i = 0; i < capacity; ) {
      // Denser toward the middle, where the camera is.
      const far = 40 + random() ** 0.8 * (FAR / 2 - 60),
        around = random() * Math.PI * 2,
        x = START[0] + Math.cos(around) * far * (small ? 0.6 : 1),
        z = START[1] + Math.sin(around) * far * (small ? 0.6 : 1);
      if (Math.max(Math.abs(x), Math.abs(z)) > FAR / 2 - 8 || !wild(x, z, small ? 2 : 6)) continue;
      const y = height(x, z);
      // Nothing holds on to a wall of rock.
      if (Math.abs(height(x + 1, z) - y) + Math.abs(height(x, z + 1) - y) > 1.5) continue;
      const turn = random() * Math.PI,
        light = 0.72 + random() * 0.28;
      mass.setInstance(i++, [x, y - sink, z], [0, Math.sin(turn), 0, Math.cos(turn)], 0.62 + random() * 0.55, [
        light * (0.86 + random() * 0.14),
        light,
        light * 0.9
      ]);
    }
    mass.receiveShadow = true;
    mass.build();
    scene.addChild(mass);
    masses.push(mass);
  }
  return masses;
}

const SWAY = /* wgsl */ `
fn customVertex(world: vec3f, position: vec3f, normal: vec3f, uv: vec2f, color: vec4f) -> vec3f {
    let time = material.custom[0].x;
    let bend = position.y * position.y * 0.5;
    return world + vec3f(sin(time * 1.7 + world.x * 0.8 + world.z * 0.3), 0.0, cos(time * 1.3 + world.z * 0.9) * 0.5) * bend;
}`;
const SWAY_GLSL = /* glsl */ `
vec3 customVertex(vec3 world, vec3 position, vec3 normal, vec2 uv, vec4 color) {
    float time = uCustom[0].x;
    float bend = position.y * position.y * 0.5;
    return world + vec3(sin(time * 1.7 + world.x * 0.8 + world.z * 0.3), 0.0, cos(time * 1.3 + world.z * 0.9) * 0.5) * bend;
}`;
/** Tufts of grass beside the way, which a hook sways. Returns the mass and the hook, whose first number is the time. */
export function addGrass(lab, W, count) {
  const random = lab.seeded(41),
    shape = { positions: [], normals: [], uvs: [], indices: [] };
  for (let i = 0; i < 14; i++) {
    const turn = random() * Math.PI * 2,
      out = Math.sqrt(random()) * 0.16,
      tall = 0.2 + random() * 0.26,
      lean = 0.05 + random() * 0.14,
      x = Math.cos(turn) * out,
      z = Math.sin(turn) * out,
      side = [-Math.sin(turn) * 0.006, Math.cos(turn) * 0.006],
      first = shape.positions.length / 3;
    for (const [up, wide] of [
      [0, 1],
      [0.55, 0.75],
      [1, 0]
    ])
      for (const s of wide ? [-1, 1] : [0]) {
        const bent = lean * up * up;
        shape.positions.push(
          x + Math.cos(turn) * bent + side[0] * s * wide,
          tall * up,
          z + Math.sin(turn) * bent + side[1] * s * wide
        );
        // Lit as part of the meadow, not as single blades.
        shape.normals.push(Math.cos(turn) * 0.35, 0.94, Math.sin(turn) * 0.35);
        shape.uvs.push((s + 1) / 2, up);
      }
    shape.indices.push(first, first + 1, first + 3, first, first + 3, first + 2, first + 2, first + 3, first + 4);
  }
  const material = W.createStandardMaterial3D({ color: 0x66783a, roughness: 0.85, side: 'double' }),
    sway = W.createCustomShader3D({ key: 'example-valley-sway', wgslVertex: SWAY, glslVertex: SWAY_GLSL });
  material.shader = sway;
  const grass = W.createMassInstances3D({
    levels: [{ geometry: W.createGeometry3D(shape), material, distance: 42 }],
    capacity: count,
    blockSize: 12,
    fade: 0.4,
    name: 'grass'
  });
  for (let i = 0; i < count; ) {
    const [x, z] = place(-8 + random() * 70, (random() - 0.5) * 80);
    if (!wild(x, z, -2.2)) continue;
    const turn = random() * Math.PI,
      light = 0.7 + random() * 0.3;
    grass.setInstance(i++, [x, height(x, z) - 0.02, z], [0, Math.sin(turn), 0, Math.cos(turn)], 0.7 + random() * 0.8, [
      light,
      light,
      light * 0.8
    ]);
  }
  grass.castShadow = false;
  grass.receiveShadow = true;
  lab.scene.addChild(grass);
  return { grass, sway };
}
