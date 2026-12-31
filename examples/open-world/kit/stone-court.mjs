// SPDX-License-Identifier: Apache-2.0
// A fixed view into a stone alcove. A terracotta arch behind the eye is visible only in the mirror.
export function createBakeScene3D(W) {
  const root = new W.Scene3D();
  const camera = [0, 1.64, 4.7];
  const mirror = {
    camera,
    center: [0, 1.64, -1.85],
    width: 3.42,
    height: 2.18,
    columns: 244,
    rows: 156,
    reach: 30
  };
  function add(geometry, material, position) {
    const mesh = new W.Mesh3D(geometry, material);
    mesh.setPosition(...position);
    return root.addChild(mesh);
  }
  function box(size, color, position) {
    const [width, height, depth] = size;
    return add(
      W.createBoxGeometry3D({ width, height, depth }),
      W.createStandardMaterial3D({ color, roughness: 0.75 }),
      position
    );
  }
  const ground = box([8, 0.18, 11], 0xe2d3b9, [0, -0.09, 2.5]);
  const wall = box([8, 5, 0.17], 0xe8dfcc, [0, 2.5, -2]);
  const left = box([0.2, 4.8, 5], 0xa44228, [-3.06, 2.4, 0.45]);
  const right = box([0.2, 4.8, 5], 0x437c84, [3.06, 2.4, 0.45]);
  const stone = add(
    W.createRockGeometry3D({ kind: 'granite', detail: 2, seed: 71 }),
    W.createRockMaterial3D({ color: 0xc3ad8c, strength: 0.64 }),
    [-1.45, 0.34, -0.23]
  );
  stone.setScale(0.98, 0.8, 0.85);
  const basalt = add(
    W.createRockGeometry3D({ kind: 'basalt', detail: 2, seed: 6 }),
    W.createRockMaterial3D({ color: 0x96a3a8, strength: 0.53 }),
    [1.64, 0.56, 0.34]
  );
  basalt.setScale(0.75, 1.22, 0.69);
  // The frame and rear gate block rays even though they do not need individual maps.
  for (const x of [-1.76, 1.76]) box([0.1, 2.32, 0.1], 0x926132, [x, 1.64, -1.85]);
  for (const y of [0.5, 2.78]) box([3.62, 0.1, 0.1], 0x926132, [0, y, -1.85]);
  for (const x of [-1.65, 1.65]) box([0.38, 3.0, 0.44], 0xe24e24, [x, 1.5, 6.2]);
  box([4.75, 0.37, 0.65], 0xf26b34, [0, 3.1, 6.2]);
  box([5.1, 0.19, 0.82], 0x46647a, [0, 3.38, 6.2]);
  for (const x of [-0.6, 0.6]) box([0.09, 1.1, 0.22], 0x418c77, [x, 0.55, 6.3]);
  const sun = { direction: [0.46, 0.8, 0.38], color: [1.2, 1.05, 0.9] };
  const receivers = [ground, wall, left, right, stone, basalt].map((mesh, i) => {
    const id = ['floor', 'wall', 'ochre', 'teal', 'granite', 'basalt'][i];
    mesh.name = id;
    return { id, mesh };
  });
  return {
    root,
    receivers,
    mirror,
    options: { size: 128, padding: 2, rays: 64, seed: 723, sky: [0.52, 0.63, 0.78], sun, bounces: 1, reach: 25 }
  };
}
