// SPDX-License-Identifier: Apache-2.0
// Tiled navigation in a village split by a ditch: people walk between both ends of the street, the able ones jump the
// ditch and the others use the bridge, and a barricade dropped on the street sends everyone around it.
const NEAR = [-27, 0, 0.5],
  FAR = [29, 0, 0.5];
/** The middle of the ditch at a depth into the scene. */
const ditch = z => 9 + 1.6 * Math.sin(z / 9);
const smooth = t => t * t * (3 - 2 * t);
const clamp01 = t => Math.min(Math.max(t, 0), 1);

function ground(x, z) {
  const away = clamp01((Math.abs(z) - 24) / 40) + clamp01((Math.abs(x) - 45) / 40),
    hills = away * (2.4 * Math.sin(x / 17 + 1) * Math.cos(z / 21) + 1.4);
  const side = Math.abs(x - ditch(z));
  return hills - 2.6 * smooth(clamp01((2.7 - side) / 1.1));
}

export default {
  title: 'Navigation / 导航',
  toggles: [
    { key: 'mesh', label: 'Walkable ground / 可走的地面', on: true },
    { key: 'path', label: 'Path / 路径', on: true },
    { key: 'barricade', label: 'Barricade / 路障', on: false },
    { key: 'jump', label: 'Jump / 跳跃点', on: true },
    { key: 'people', label: 'People / 行人', on: true }
  ],
  async setup(lab) {
    const { kit, scene, renderer, world3d: W } = lab;
    const { createTiledNavMesh3D, createTiledNavCrowd3D } = lab.need('createTiledNavMesh3D', 'createTiledNavCrowd3D');
    const sunWay = [0.5, 0.62, 0.35];
    renderer.exposure = 0.85;
    kit.addSky({ sun: sunWay });
    kit.addSun({ direction: sunWay, cascades: 3, distance: 120 });

    // ---- the place ----
    const field = W.createHeightField3D({ columns: 401, rows: 401, width: 200, depth: 200, sample: ground });
    const terrain = W.createTerrain3D(
      field,
      W.createStandardMaterial3D({ ...kit.surface({ color: 0x7d7660, grain: 24, seed: 11 }), roughness: 1 }),
      { chunkCells: 50, levels: 1, uvScale: 50 }
    );
    for (const child of terrain.children) child.receiveShadow = true;
    scene.addChild(terrain);
    const box = (size, position, color) => {
      const mesh = new W.Mesh3D(
        W.createBoxGeometry3D({ width: size[0], height: size[1], depth: size[2] }),
        W.createStandardMaterial3D({ color, roughness: 0.9 })
      );
      mesh.setPosition(...position);
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    };
    // A page held at one moment steps without pause, so a worker's answers would come too late to be in the picture.
    const held = new URLSearchParams(location.search).has('time');
    const worker =
      held || new URLSearchParams(location.search).get('worker') === '0'
        ? undefined
        : new Worker(new URL('./kit/navigation-worker.mjs', import.meta.url), { type: 'module' });
    const mesh = createTiledNavMesh3D({
      port: worker,
      tileSize: 16,
      onError: error => lab.note('error', error.message)
    });
    mesh.addHeightField(field);

    const bridgeAt = 13,
      bridge = new W.Object3D();
    for (let i = 0; i < 14; i++)
      bridge.addChild(
        box([0.44, 0.14, 3.2], [ditch(bridgeAt) - 3.12 + i * 0.48, 0.05 + 0.01 * (i % 3), bridgeAt], 0x6d5237)
      );
    scene.addChild(bridge);
    mesh.addObject(bridge);
    for (const [x, z, bays, turn] of [
      [-17, -10.5, 5, 0],
      [-17, 11, 4, Math.PI],
      [-2.5, -11, 4, 0],
      [-3, 10.5, 4, Math.PI],
      [22, -11, 5, 0],
      [23, 11, 5, Math.PI]
    ]) {
      const house = kit.addHouse({ floors: 2, bays, depth: 3, color: x < 0 ? 0xb9a88c : 0xa5988a, roof: 0x7a4634 });
      house.setPosition(x, 0, z).setRotation(0, turn, 0);
      mesh.addObject(house, { walkable: false });
    }
    // Instances are placed one by one: on the hills, and out of the village and the ditch.
    const settle = (instances, each) => {
      const all = instances.map(one => one.instanceMatrices);
      for (let i = 0; i < instances[0].capacity; i++) {
        const m = all[0].subarray(i * 16, i * 16 + 16),
          [x, z] = [m[12], m[14]],
          free = Math.abs(x - ditch(z)) > 5 && (Math.abs(x) > 36 || Math.abs(z) > 21),
          placed = Float32Array.from(m);
        if (free) placed[13] += ground(x, z);
        else placed.fill(0, 0, 11);
        for (const one of instances) one.setMatrixAt(i, placed);
        if (free) each(placed, x, z);
      }
    };
    const trees = kit.addTrees({ count: 130, inner: 24, outer: 95, height: 8 });
    settle([trees.trunks, trees.crown], (m, x, z) =>
      mesh.addObstacle({ shape: 'cylinder', position: [x, m[13] + 1.5, z], radius: 0.3, height: 3 })
    );
    const rocks = kit.addRocks({ count: 130, inner: 22, outer: 90, size: 0.9 });
    settle([rocks], m => mesh.addGeometry(rocks.geometry, { matrix: m, walkable: false }));

    // ---- jumps over the ditch, for whoever can jump ----
    const jumps = [-1.2, 1.8].map(z =>
      mesh.addLink({
        from: [ditch(z) - 3.7, 0, z],
        to: [ditch(z) + 3.7, 0, z],
        type: 'jump',
        bidirectional: true,
        cost: 9
      })
    );
    const barricade = new W.Object3D();
    for (let i = 0; i < 9; i++) {
      const crate = box(
        [1.1, 1.1, 1.1],
        [((i % 2) - 0.5) * 1.15, 0.55 + (i > 5 ? 1.1 : 0), (i % 6) * 1.12 - 2.8],
        0x8a6a42
      );
      crate.setRotation(0, i * 0.4, 0);
      barricade.addChild(crate);
    }
    barricade.setPosition(-9.5, 0, 1.2);
    let wall;
    await (held
      ? (mesh.update(undefined, 1e9), undefined)
      : until(
          () => mesh.settled,
          () => mesh.update()
        ));

    // ---- what the mesh looks like ----
    const paint = (color, opacity) => {
      const material = W.createUnlitMaterial3D({ color, transparent: true, opacity, side: 'double' });
      material.fog = material.depthWrite = false;
      const drawn = new W.Mesh3D(new W.Geometry3D(), material);
      drawn.visible = drawn.castShadow = false;
      scene.addChild(drawn);
      return drawn;
    };
    const area = paint(0x2f9dff, 0.3),
      edges = new W.Mesh3D(new W.Geometry3D(), W.createLineMaterial3D(0x8fd0ff)),
      route = paint(0xffb62e, 0.95);
    edges.visible = edges.castShadow = false;
    route.renderOrder = 1;
    scene.addChild(edges);
    const show = (drawn, geometry) => {
      drawn.geometry.dispose();
      if (geometry) drawn.geometry = geometry;
      drawn.visible = geometry !== undefined;
    };
    const refresh = () => {
      const on = lab.isOn('mesh');
      show(area, on ? mesh.createDebugGeometry([0, 0, 0], 60, 'triangles', 0.06) : undefined);
      show(edges, on ? mesh.createDebugGeometry([0, 0, 0], 60, 'lines', 0.08) : undefined);
      const path = lab.isOn('path') && mesh.findPath(NEAR, FAR, { followSurface: true });
      show(route, path ? ribbon(W, path) : undefined);
      if (path) lab.note('path', `${path.length.toFixed(1)} m, ${path.links.length ? 'jumps' : 'no jump'}`);
    };

    // ---- people ----
    const crowd = createTiledNavCrowd3D(mesh),
      people = [];
    for (let i = 0; i < 10; i++) {
      const figure = kit.addFigure({
        triangles: 8000,
        bones: 64,
        coat: [0x2f3645, 0x5a2a26, 0x434a35, 0x6e5a3a, 0x3d3344][i % 5],
        phase: lab.random() * 6
      });
      const node = new W.Object3D();
      scene.addChild(node);
      node.addChild(figure.object);
      figure.object.setRotation(0, Math.PI, 0);
      const start = i % 2 ? FAR : NEAR,
        agent = crowd.addAgent({
          position: [start[0] + (lab.random() - 0.5) * 8, 0, start[2] + (lab.random() - 0.5) * 6],
          radius: 0.35,
          speed: 1.5 + lab.random() * 0.5,
          node,
          turnSpeed: 7,
          abilities: i % 3 === 0 ? [] : ['jump'],
          userData: { figure, there: i % 2 === 0, flight: 0 }
        });
      people.push(agent);
    }
    // The page plays the jump itself: the crowd waits until finishLink.
    crowd.onLinkStart = agent => {
      agent.userData.flight = 1e-6;
      return true;
    };
    const leap = (agent, dt) => {
      const { from, to } = agent.link,
        t = Math.min((agent.userData.flight += dt / 0.9), 1);
      for (let k = 0; k < 3; k++) agent.position[k] = from[k] + (to[k] - from[k]) * t;
      agent.position[1] += 5.2 * t * (1 - t);
      agent.node.position.set(agent.position);
      agent.node.markTransformDirty();
      if (t === 1) agent.finishLink();
    };
    lab.navigation = { mesh, crowd };
    let drawnAt = -1,
      worst = 0;
    lab.onFrame((dt, time) => {
      const revision = mesh.revision;
      mesh.update(undefined, held ? 1e9 : undefined);
      if (dt > 0) worst = Math.max(worst, mesh.stats.updateMs);
      if (drawnAt !== mesh.revision && (mesh.settled || revision === mesh.revision)) {
        drawnAt = mesh.revision;
        refresh();
      }
      if (dt === 0 || !lab.isOn('people')) return;
      for (const agent of people)
        if (agent.arrived) {
          const goal = agent.userData.there ? FAR : NEAR;
          agent.userData.there = !agent.userData.there;
          agent.setTarget([goal[0] + (lab.random() - 0.5) * 6, 0, goal[2] + (lab.random() - 0.5) * 6]);
        }
      crowd.update(dt);
      for (const agent of people) {
        if (agent.link) leap(agent, dt);
        const { figure } = agent.userData;
        figure.speed = agent.link ? 0 : Math.min(Math.hypot(agent.velocity[0], agent.velocity[2]) / 1.5, 1);
        figure.update(time);
      }
      lab.note('work', mesh.stats.mode === 'worker' ? 'in a worker / 后台线程' : 'on the page / 主线程');
      if (wall) lab.note('barricade in the mesh after, ms', mesh.stats.changeMs.toFixed(1));
      lab.note('slowest mesh.update so far, ms', worst.toFixed(2));
    });
    lab.onToggle((key, on) => {
      if (key === 'barricade') {
        if (on) {
          scene.addChild(barricade);
          wall = mesh.addObstacle({ shape: 'box', position: [-9.5, 1, 1.2], size: [2.6, 2.2, 7.2], yaw: 0 });
        } else {
          barricade.removeFromParent();
          wall?.remove();
          wall = undefined;
        }
      }
      if (key === 'jump') for (const jump of jumps) jump.enabled = on;
      if (key === 'people') for (const agent of people) agent.node.visible = on;
      drawnAt = -1;
    });
    lab.look([-3, 34, 25], [0.5, 0, 1.5]);
  }
};

/** Waits for the worker, frame by frame. */
async function until(done, each) {
  for (;;) {
    each();
    if (done()) return;
    await new Promise(resolve => setTimeout(resolve, 4));
  }
}

/** A flat band along a path, in an arc where it jumps. */
function ribbon(W, path) {
  const points = [];
  path.points.forEach((point, i) => {
    points.push(point);
    if (path.links.some(link => link.at === i)) {
      const next = path.points[i + 1];
      for (let k = 1; k < 12; k++) {
        const t = k / 12;
        points.push([
          point[0] + (next[0] - point[0]) * t,
          point[1] + (next[1] - point[1]) * t + 5.2 * t * (1 - t),
          point[2] + (next[2] - point[2]) * t
        ]);
      }
    }
  });
  const positions = [],
    indices = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]],
      length = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1,
      x = (-(b[2] - a[2]) / length) * 0.16,
      z = ((b[0] - a[0]) / length) * 0.16,
      first = positions.length / 3;
    for (const p of [a, b]) positions.push(p[0] + x, p[1] + 0.14, p[2] + z, p[0] - x, p[1] + 0.14, p[2] - z);
    indices.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
  }
  return W.createGeometry3D({ positions, indices });
}
