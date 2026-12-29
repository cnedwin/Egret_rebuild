// SPDX-License-Identifier: Apache-2.0
// One crowd played twice at once: the first run finds its ways in a worker, the second in short slices on the page.
// With `replayable` on, and each step waiting for the mesh, both walk the same way to the last bit; without, the
// second run drifts off. Blue bands and people show the first run, the narrow orange lines and rings the second.
const STEP = 1 / 30,
  TRAIL = 150,
  PEOPLE = 10;

export default {
  title: 'Navigation, played twice / 寻路重放',
  history: true,
  toggles: [
    { key: 'replayable', label: 'Replayable / 可重放', on: true },
    { key: 'trails', label: 'Trails / 走过的路', on: true }
  ],
  setup(lab) {
    const { kit, scene, renderer, world3d: W } = lab;
    const { createTiledNavMesh3D, createTiledNavCrowd3D } = lab.need('createTiledNavMesh3D', 'createTiledNavCrowd3D');
    const sunWay = [0.5, 0.75, 0.35],
      held = new URLSearchParams(location.search).has('time');
    renderer.exposure = 0.9;
    kit.addSky({ sun: sunWay });
    kit.addSun({ direction: sunWay, cascades: 2, distance: 70 });
    kit.addGround({ size: 120, color: 0x77746a });

    // ---- the yard: rows of crates, and a cart that crosses it ----
    const crates = [],
      wood = [0x8a6a42, 0x7c5d3a, 0x957449].map(color => W.createStandardMaterial3D({ color, roughness: 0.9 }));
    const stack = (size, position, yaw, material) => {
      const drawn = new W.Mesh3D(W.createBoxGeometry3D({ width: size[0], height: size[1], depth: size[2] }), material);
      drawn.setPosition(...position).setRotation(0, yaw, 0);
      drawn.castShadow = drawn.receiveShadow = true;
      scene.addChild(drawn);
      return drawn;
    };
    for (let row = -2; row <= 2; row++)
      for (let i = -2; i <= 2; i++) {
        const box = {
          shape: 'box',
          position: [i * 6.4 + (row % 2) * 2.2, 0.9, row * 4.6],
          size: [3.4, 1.8, 1.4],
          yaw: lab.random() * 0.5 - 0.25
        };
        crates.push(box);
        stack(box.size, box.position, box.yaw, wood[(i + row + 6) % 3]);
      }
    const cartSize = [2.4, 1.3, 1.6],
      cart = stack(cartSize, [0, 0.65, 0], 0, W.createStandardMaterial3D({ color: 0x9c2f24, roughness: 0.5 })),
      cartAt = step => [Math.sin(step / 45) * 14, 0.65, 2.3];

    // ---- one run of the rules ----
    const worker = held
      ? undefined
      : new Worker(new URL('./kit/navigation-worker.mjs', import.meta.url), { type: 'module' });
    const start = (first, replayable) => {
      const random = lab.seeded(5),
        mesh = createTiledNavMesh3D({
          port: first ? worker : undefined,
          tileSize: 16,
          replayable,
          onError: error => lab.note('error', error.message)
        }),
        spot = () => [random() * 34 - 17, 0, random() * 24 - 12];
      mesh.addGeometry({
        positions: [-24, 0, -20, -24, 0, 20, 24, 0, 20, 24, 0, -20],
        indices: [0, 1, 2, 0, 2, 3]
      });
      for (const box of crates) mesh.addObstacle(box);
      const block = mesh.addObstacle({ shape: 'box', position: cartAt(0), size: cartSize }),
        crowd = createTiledNavCrowd3D(mesh),
        log = [];
      const ready = () => mesh.settled && mesh.pendingPaths === 0;
      // On a page held at one moment the first run is as fast as can be, and the second takes a few steps a frame.
      const work = () => {
        if (!held || first) mesh.update(undefined, held ? Infinity : undefined);
        else for (let i = 0; i < 12; i++) mesh.update(undefined, 0);
      };
      return {
        log,
        mesh,
        /** Take the next step of the rules, unless the mesh is still at work and the rules wait for it. */
        advance() {
          work();
          // Without the option only the start is waited for, as behind a loading screen.
          const waits = replayable || log.length === 0;
          while (held && waits && !ready()) work();
          if (waits && !ready()) return false;
          if (log.length === 0)
            for (let i = 0; i < PEOPLE; i++) crowd.addAgent({ position: spot(), speed: 2.2, turnSpeed: 8 });
          const step = log.length;
          if (step % 6 === 0) block.move(...cartAt(step));
          for (const agent of crowd.agents) if (agent.arrived) agent.setTarget(spot());
          crowd.update(STEP);
          log.push(crowd.agents.map(agent => [...agent.position, agent.heading]));
          return true;
        },
        stop() {
          crowd.dispose();
          mesh.dispose();
        }
      };
    };

    // ---- what is seen of both ----
    const paint = color => {
      const material = W.createUnlitMaterial3D({ color, side: 'double' });
      const drawn = new W.Mesh3D(new W.Geometry3D(), material);
      drawn.castShadow = drawn.visible = false;
      scene.addChild(drawn);
      return drawn;
    };
    const bands = [paint(0x2f8dff), paint(0xffa21f)],
      ring = W.createGeometry3D(circle(0.5, 0.62)),
      people = Array.from({ length: PEOPLE }, (_, i) => {
        const node = new W.Object3D(),
          figure = kit.addFigure({
            triangles: 8000,
            bones: 64,
            coat: [0x2f3645, 0x5a2a26, 0x434a35, 0x6e5a3a, 0x3d3344][i % 5],
            phase: i * 0.7
          }),
          mark = new W.Mesh3D(ring, W.createUnlitMaterial3D({ color: 0xffa21f, side: 'double' }));
        figure.object.setRotation(0, Math.PI, 0);
        node.addChild(figure.object);
        mark.castShadow = false;
        scene.addChild(node);
        scene.addChild(mark);
        return { node, figure, mark };
      });
    let runs = [],
      due = 0,
      drawn = -1,
      apart = 0;
    const show = (step, time) => {
      const [one, two] = runs.map(run => run.log);
      if (step < 0) return;
      cart.setPosition(...cartAt(step - (step % 6)));
      people.forEach(({ node, figure, mark }, i) => {
        const [x, y, z, heading] = one[step][i],
          before = one[Math.max(step - 1, 0)][i],
          other = two[step][i];
        node.setPosition(x, y, z).setRotation(0, heading, 0);
        mark.setPosition(other[0], other[1] + 0.05, other[2]);
        figure.speed = Math.min(Math.hypot(x - before[0], z - before[2]) / STEP / 2.2, 1);
        figure.update(time);
      });
      if (drawn === step) return;
      // Every step both runs have made is compared, by the very numbers.
      for (let s = drawn + 1; s <= step; s++)
        for (let i = 0; i < PEOPLE; i++)
          apart = Math.max(apart, Math.hypot(one[s][i][0] - two[s][i][0], one[s][i][2] - two[s][i][2]));
      drawn = step;
      bands.forEach((band, i) => {
        band.geometry.dispose();
        band.visible = lab.isOn('trails') && step > 1;
        if (band.visible)
          band.geometry = W.createGeometry3D(trails(runs[i].log, step, i ? 0.05 : 0.17, 0.02 + i * 0.03));
      });
      lab.note('steps / 步数', step + 1);
      lab.note('farthest apart, m / 相差最远，米', apart === 0 ? '0' : apart.toFixed(3));
    };
    const restart = () => {
      for (const run of runs) run.stop();
      runs = [start(true, lab.isOn('replayable')), start(false, lab.isOn('replayable'))];
      due = apart = 0;
      drawn = -1;
      // A page held at one moment shows both runs as they are by then.
      if (held && lab.time > 0) {
        const steps = Math.round(lab.time / STEP);
        for (const run of runs) for (let i = 0; i < steps; i++) run.advance();
      }
    };
    lab.replay = { runs: () => runs, apart: () => apart };
    lab.onFrame((dt, time) => {
      due = Math.min(due + dt, STEP * 3);
      let steps = 0;
      for (; due >= STEP - 1e-9; due -= STEP) steps++;
      for (const run of runs)
        if (steps === 0) run.mesh.update(undefined, 0);
        else for (let i = 0; i < steps; i++) run.advance();
      show(Math.min(runs[0].log.length, runs[1].log.length) - 1, time);
    });
    lab.onToggle((key, on) => {
      if (key === 'replayable') restart();
      else for (const band of bands) band.visible = on && drawn > 1;
    });
    lab.look([0, 21, 20], [0, 0, 1]);
  }
};

function circle(inner, outer) {
  const positions = [],
    indices = [];
  for (let i = 0; i < 32; i++) {
    const c = Math.cos((i / 16) * Math.PI),
      s = Math.sin((i / 16) * Math.PI),
      next = ((i + 1) % 32) * 2;
    positions.push(c * inner, 0, s * inner, c * outer, 0, s * outer);
    indices.push(i * 2, next, i * 2 + 1, i * 2 + 1, next, next + 1);
  }
  return { positions, indices };
}
/** A flat band behind each walker, along the last steps it made. */
function trails(log, step, half, height) {
  const positions = [],
    indices = [];
  for (let i = 0; i < PEOPLE; i++) {
    let last;
    for (let s = Math.max(step - TRAIL, 0); s <= step; s++) {
      const [x, , z] = log[s][i];
      if (last && s < step && Math.hypot(x - last[0], z - last[1]) < 0.12) continue;
      if (last) {
        const length = Math.hypot(x - last[0], z - last[1]) || 1,
          // Each piece reaches a little past its ends, which closes the bends.
          ox = ((x - last[0]) / length) * half * 0.5,
          oz = ((z - last[1]) / length) * half * 0.5,
          dx = (-(z - last[1]) / length) * half,
          dz = ((x - last[0]) / length) * half,
          at = positions.length / 3;
        for (const [px, pz] of [
          [last[0] - ox, last[1] - oz],
          [x + ox, z + oz]
        ])
          positions.push(px + dx, height, pz + dz, px - dx, height, pz - dz);
        indices.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
      }
      last = [x, z];
    }
  }
  return { positions, indices };
}
