// SPDX-License-Identifier: Apache-2.0
// A small house to try indirect light in, made in code: two rooms with coloured walls, a doorway between them, one to
// the outside, windows on three sides, and a yard with a wall, a few pillars and polished balls. All walls are solid,
// with an inside and an outside, so that light has nowhere to leak through but an engine's mistakes.

/** Half the house's inside across x and z, the height of its rooms and the thickness of its walls, in metres. */
export const SHELTER = Object.freeze({ halfX: 5, halfZ: 3, height: 3, wall: 0.2 });

const COLORS = {
  plaster: 0xd9d2c4,
  red: 0xb23326,
  green: 0x3f8f4a,
  floor: 0x8a6a4a,
  ceiling: 0xe6e2da,
  outside: 0xb5a68c,
  roof: 0x6d4334,
  stone: 0x8d8d86
};

/**
 * Builds the house around the origin, its floor at height 0. The red room lies at -x and the green one at +x; the way
 * out is in the red room's wall at +z. Returns `{ object, rooms, balls, doorway, inner }`: `rooms` are the boxes of
 * the two rooms, `[minX, minY, minZ, maxX, maxY, maxZ]`, and the doorways are given by their middle on the floor.
 */
export function createShelter(W, { yard = true } = {}) {
  const parts = new Map();
  const part = color => {
    if (!parts.has(color)) parts.set(color, { positions: [], normals: [], indices: [] });
    return parts.get(color);
  };
  /** A solid block. `skin` gives the colour of each side, `{ x0, x1, y0, y1, z0, z1 }`, or one colour for all. */
  const block = (min, max, skin) => {
    for (const [axis, name] of ['x', 'y', 'z'].entries())
      for (const far of [0, 1]) {
        const target = part(typeof skin === 'string' ? skin : (skin[name + far] ?? skin.rest)),
          first = target.positions.length / 3,
          u = (axis + 1) % 3,
          v = (axis + 2) % 3;
        for (const [a, b] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1]
        ]) {
          const point = [0, 0, 0],
            normal = [0, 0, 0];
          point[axis] = far ? max[axis] : min[axis];
          point[u] = a ? max[u] : min[u];
          point[v] = b ? max[v] : min[v];
          normal[axis] = far ? 1 : -1;
          target.positions.push(...point);
          target.normals.push(...normal);
        }
        target.indices.push(...(far ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map(corner => first + corner));
      }
  };
  /**
   * A wall across `axis` (0 for x, 2 for z) from `from` to `to` along the other, with openings
   * `[start, end, bottom, top]` in it, sorted and apart.
   */
  const wall = (axis, at, from, to, openings, skin) => {
    const { height, wall: thick } = SHELTER;
    const piece = (a, b, low, high) => {
      if (b - a < 1e-6 || high - low < 1e-6) return;
      const min = [0, low, 0],
        max = [0, high, 0];
      min[axis] = at - thick / 2;
      max[axis] = at + thick / 2;
      min[2 - axis] = a;
      max[2 - axis] = b;
      block(min, max, skin);
    };
    let last = from;
    for (const [start, end, bottom, top] of openings) {
      piece(last, start, 0, height);
      piece(start, end, 0, bottom);
      piece(start, end, top, height);
      last = end;
    }
    piece(last, to, 0, height);
  };

  const { halfX: x, halfZ: z, height, wall: thick } = SHELTER,
    half = thick / 2;
  block([-x - thick, -thick, -z - thick], [x + thick, 0, z + thick], { y1: 'floor', rest: 'stone' });
  block([-x - 0.6, height, -z - 0.6], [x + 0.6, height + 0.2, z + 0.6], { y0: 'ceiling', rest: 'roof' });
  // The outer walls: plaster outside, each room's colour on its end wall inside.
  wall(0, -x - half, -z - thick, z + thick, [[-1, 1, 0.9, 2.2]], { x0: 'outside', x1: 'red', rest: 'plaster' });
  wall(0, x + half, -z - thick, z + thick, [[-1.2, 0.8, 0.9, 2.2]], { x1: 'outside', x0: 'green', rest: 'plaster' });
  wall(2, -z - half, -x, x, [[1.6, 3.6, 0.9, 2.2]], { z0: 'outside', rest: 'plaster' });
  wall(2, z + half, -x, x, [[-3.2, -2, 0, 2.2]], { z1: 'outside', rest: 'plaster' });
  // The wall between the rooms, with the inner doorway.
  wall(0, 0, -z, z, [[-0.6, 0.6, 0, 2.2]], 'plaster');
  block([-4.6, 0, -2.4], [-3.4, 0.75, -1.4], 'floor');
  block([3.4, 0, 1.2], [4.6, 0.75, 2.4], 'stone');

  if (yard) {
    block([-9, 0, 7.4], [-1, 2.4, 7.7], 'outside');
    for (let i = 0; i < 4; i++) block([1.5 + i * 2, 0, 5], [1.9 + i * 2, 3, 5.4], i % 2 ? 'red' : 'stone');
  }

  const object = new W.Object3D();
  object.name = 'shelter';
  for (const [name, geometry] of parts) {
    const mesh = new W.Mesh3D(
      W.createGeometry3D(geometry),
      W.createStandardMaterial3D({ color: COLORS[name], metallic: 0, roughness: name === 'floor' ? 0.45 : 0.9 })
    );
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    object.addChild(mesh);
  }
  const ball = W.createSphereGeometry3D({ radius: 0.35, widthSegments: 48, heightSegments: 32 });
  const balls = [
    [-4, 1.1, -1.9],
    [4, 1.1, 1.8],
    [-2.6, 0.35, 5.6]
  ].map(([bx, by, bz], i) => {
    const mesh = new W.Mesh3D(
      ball,
      W.createStandardMaterial3D({ color: 0xe8e8e8, metallic: 1, roughness: 0.08 + i * 0.1 })
    );
    mesh.name = 'ball';
    mesh.setPosition(bx, by, bz);
    mesh.castShadow = mesh.receiveShadow = true;
    object.addChild(mesh);
    return mesh;
  });
  return {
    object,
    balls,
    rooms: [
      [-x, 0, -z, -half, height, z],
      [half, 0, -z, x, height, z]
    ],
    doorway: [-2.6, 0, z + half],
    inner: [0, 0, 0]
  };
}
