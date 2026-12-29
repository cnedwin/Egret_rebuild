// SPDX-License-Identifier: Apache-2.0
// Tiled navigation over two kilometres of hills with 30,000 trees and rocks. The view rides across them; only the tiles
// around it are held, boulders land ahead every half second, and the numbers say what that costs the page.
const SIZE = 2048,
  COUNT = 30000,
  REACH = 100;
const height = (x, z) =>
  14 * Math.sin(x / 130) * Math.cos(z / 110) + 3 * Math.sin(x / 31 + z / 47) + 0.4 * Math.sin(x / 6 - z / 7);

export default {
  title: 'Navigation across 2 km / 两公里导航',
  toggles: [
    { key: 'mesh', label: 'Walkable ground / 可走的地面', on: true },
    { key: 'ride', label: 'Ride / 前进', on: true },
    { key: 'boulders', label: 'Boulders / 落石', on: true }
  ],
  async setup(lab) {
    const { kit, scene, renderer, world3d: W } = lab;
    const { createTiledNavMesh3D } = lab.need('createTiledNavMesh3D');
    const sunWay = [0.5, 0.62, 0.35];
    renderer.exposure = 0.85;
    kit.addSky({ sun: sunWay });
    kit.addSun({ direction: sunWay, cascades: 3, distance: 160 });
    const field = W.createHeightField3D({ columns: 1025, rows: 1025, width: SIZE, depth: SIZE, sample: height });
    const terrain = W.createTerrain3D(
      field,
      W.createStandardMaterial3D({ ...kit.surface({ color: 0x6f7355, grain: 24, seed: 11 }), roughness: 1 }),
      { chunkCells: 64, levels: 4, uvScale: 512 }
    );
    scene.addChild(terrain);

    const query = new URLSearchParams(location.search),
      held = query.has('time');
    const worker =
      held || query.get('worker') === '0'
        ? undefined
        : new Worker(new URL('./kit/navigation-worker.mjs', import.meta.url), { type: 'module' });
    const mesh = createTiledNavMesh3D({
      port: worker,
      loadRadius: REACH,
      onError: error => lab.note('error', error.message)
    });
    mesh.addHeightField(field);

    const instanced = (geometry, color, count) => {
      const made = new W.InstancedMesh3D(geometry, W.createStandardMaterial3D({ color, roughness: 0.9 }), count);
      made.castShadow = made.receiveShadow = true;
      scene.addChild(made);
      return made;
    };
    const half = COUNT / 2,
      cylinder = (top, bottom, tall, sides, lift) => {
        const geometry = W.createCylinderGeometry3D({
            radiusTop: top,
            radiusBottom: bottom,
            height: tall,
            radialSegments: sides
          }),
          position = geometry.getAttribute('position');
        for (let i = 1; i < position.data.length; i += 3) position.data[i] += lift;
        position.touch();
        return geometry;
      };
    const trunks = instanced(cylinder(0.12, 0.25, 3, 6, 1.2), 0x5b4a3a, half),
      crowns = instanced(cylinder(0.02, 1.7, 6, 8, 5), 0x40582c, half),
      rock = W.createSphereGeometry3D({ radius: 1, widthSegments: 12, heightSegments: 8 }),
      rocks = instanced(rock, 0x7d7a74, half),
      matrix = new Float32Array(16);
    const started = performance.now();
    for (let i = 0; i < COUNT; i++) {
      const x = (lab.random() - 0.5) * (SIZE - 40),
        z = (lab.random() - 0.5) * (SIZE - 40),
        size = i < half ? 0.8 + lab.random() * 0.6 : 0.4 + lab.random() * 1.6;
      matrix.fill(0);
      matrix[0] = matrix[5] = matrix[10] = size;
      matrix.set([x, field.heightAt(x, z), z, 1], 12);
      if (i < half) {
        trunks.setMatrixAt(i, matrix);
        crowns.setMatrixAt(i, matrix);
        mesh.addObstacle({ shape: 'cylinder', position: [x, matrix[13] + 1.2, z], radius: 0.25 * size, height: 3 });
      } else {
        rocks.setMatrixAt(i - half, matrix);
        mesh.addGeometry(rock, { matrix, walkable: false });
      }
    }
    lab.note('30,000 objects added in, ms', (performance.now() - started).toFixed(0));

    const material = W.createUnlitMaterial3D({ color: 0x2f9dff, transparent: true, opacity: 0.35 });
    material.fog = material.depthWrite = false;
    const area = new W.Mesh3D(new W.Geometry3D(), material),
      edges = new W.Mesh3D(new W.Geometry3D(), W.createLineMaterial3D(0x8fd0ff));
    area.visible = edges.visible = area.castShadow = edges.castShadow = false;
    scene.addChild(area);
    scene.addChild(edges);
    const show = (drawn, geometry) => {
      drawn.geometry.dispose();
      if (geometry) drawn.geometry = geometry;
      drawn.visible = geometry !== undefined;
    };

    const boulders = [];
    for (let i = 0; i < 6; i++) {
      const drawn = new W.Mesh3D(rock, W.createStandardMaterial3D({ color: 0xb5562f, roughness: 0.8 }));
      drawn.setScale(2.2, 2.2, 2.2);
      drawn.castShadow = true;
      drawn.visible = false;
      scene.addChild(drawn);
      boulders.push({ drawn, wall: undefined });
    }
    // Numbers of the last few thousand updates, for whoever measures this page.
    const taken = { update: [], change: [], tiles: 0, bytes: 0 };
    lab.navigation = { mesh, taken };

    let along = -900,
      next = 0,
      waiting = false,
      drawnAt = -1,
      wait = 0;
    const place = () => {
      const z = 60 * Math.sin(along / 200);
      lab.look(
        [along - 38, field.heightAt(along - 38, z) + 46, z + 42],
        [along + 12, field.heightAt(along + 12, z), z]
      );
      return [along, field.heightAt(along, z), z];
    };
    mesh.update(place(), held ? 1e9 : undefined);
    if (!held)
      while (!mesh.settled) {
        mesh.update(place());
        await new Promise(resolve => setTimeout(resolve, 4));
      }
    lab.onFrame(dt => {
      if (lab.isOn('ride')) along = along > 900 ? -900 : along + dt * 12;
      const focus = place();
      if (lab.isOn('boulders') && dt > 0 && (wait += dt) > 0.5 && !waiting) {
        wait = 0;
        const { drawn } = boulders[next],
          x = focus[0] + 10 + lab.random() * 30,
          z = focus[2] + (lab.random() - 0.5) * 40,
          y = field.heightAt(x, z);
        drawn.setPosition(x, y + 0.8, z);
        drawn.visible = true;
        const boulder = boulders[next];
        if (boulder.wall) boulder.wall.move(x, y + 1, z);
        else boulder.wall = mesh.addObstacle({ shape: 'cylinder', position: [x, y + 1, z], radius: 2.2, height: 4 });
        next = (next + 1) % boulders.length;
        waiting = true;
        mesh.whenChangesApplied().then(() => {
          waiting = false;
          taken.change.push(mesh.stats.changeMs);
        });
      }
      mesh.update(focus, held ? 1e9 : undefined);
      if (dt > 0) taken.update.push(mesh.stats.updateMs);
      taken.tiles = Math.max(taken.tiles, mesh.stats.tiles);
      taken.bytes = Math.max(taken.bytes, mesh.stats.bytes);
      if (drawnAt !== mesh.revision && (held || taken.update.length % 20 === 0)) {
        drawnAt = mesh.revision;
        const on = lab.isOn('mesh');
        show(area, on ? mesh.createDebugGeometry(focus, REACH, 'triangles', 0.12) : undefined);
        show(edges, on ? mesh.createDebugGeometry(focus, REACH, 'lines', 0.15) : undefined);
      }
      if (taken.update.length % 30 === 0) {
        lab.note('work', mesh.stats.mode === 'worker' ? 'in a worker / 后台线程' : 'on the page / 主线程');
        lab.note('tiles', `${mesh.stats.tiles}, ${(mesh.stats.bytes / 1e6).toFixed(1)} MB`);
        lab.note('mesh.update, ms', `${middle(taken.update).toFixed(3)}, ${most(taken.update).toFixed(2)} at most`);
        lab.note('a boulder is in the mesh after, ms', middle(taken.change).toFixed(1));
      }
    });
    lab.onToggle(() => (drawnAt = -1));
  }
};
/** The median of the last thousand numbers. */
export const middle = values => {
  const last = values.slice(-1000).sort((a, b) => a - b);
  return last[last.length >> 1] ?? 0;
};
const most = values => values.reduce((a, b) => Math.max(a, b), 0);
