// SPDX-License-Identifier: Apache-2.0
// Light probes: a closed room stays dark, a room with a window gets about the light that rays find, the light turns
// with the sun without a new bake, and walking through a doorway changes it without a jump.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AnimationTexture3D,
  Attribute3D,
  BatchedMesh3D,
  HdrCubeTexture3D,
  HeightField3D,
  IndirectLight3D,
  LIGHT_PROBES3D_LIMITS,
  Light3D,
  LightProbeVolume3D,
  Lod3D,
  Mesh3D,
  Object3D,
  Scene3D,
  ScreenLayer3D,
  SkyLight3D,
  Terrain3D,
  World3DError,
  createBoxGeometry3D,
  createMassInstances3D,
  createPerspectiveCamera3D,
  createSkinnedInstancedMesh3D,
  createStandardMaterial3D,
  startLightProbeBake3D
} from '@egret/engine/world3d';

const DOWN_LIGHT = { direction: [0.3, 1, 0.2].map(value => value / Math.hypot(0.3, 1, 0.2)), color: [3, 3, 3] };
function block(scene, min, max, color = 0xffffff) {
  const mesh = new Mesh3D(
    createBoxGeometry3D({ width: max[0] - min[0], height: max[1] - min[1], depth: max[2] - min[2] }),
    createStandardMaterial3D({ color })
  );
  mesh.setPosition(...min.map((value, a) => (value + max[a]) / 2));
  scene.addChild(mesh);
  return mesh;
}
/** A white room of 6 by 3 by 4 metres on white ground, with walls 0.2 thick and, if asked, a doorway at +z. */
function room(door = false) {
  const scene = new Scene3D(),
    t = 0.2;
  block(scene, [-30, -1, -30], [30, -t, 30]);
  block(scene, [-3, -t, -2], [3, 0, 2]);
  block(scene, [-3, 3, -2], [3, 3 + t, 2]);
  block(scene, [-3 - t, -t, -2 - t], [-3, 3 + t, 2 + t]);
  block(scene, [3, -t, -2 - t], [3 + t, 3 + t, 2 + t]);
  block(scene, [-3, -t, -2 - t], [3, 3 + t, -2]);
  if (door) {
    block(scene, [-3, -t, 2], [-0.6, 3 + t, 2 + t]);
    block(scene, [0.6, -t, 2], [3, 3 + t, 2 + t]);
    block(scene, [-0.6, 2.2, 2], [0.6, 3 + t, 2 + t]);
  } else block(scene, [-3, -t, 2], [3, 3 + t, 2 + t]);
  return scene;
}
const bake = (scene, options, how) => startLightProbeBake3D(new LightProbeVolume3D(options), scene, how).finish();
const green = (volume, position, normal, sky) => {
  const out = [0, 0, 0];
  volume.sample(out, position, normal, sky);
  return out[1];
};

test('a closed room stays dark however the grid falls, up to its edges and corners', () => {
  const scene = room(),
    sky = new SkyLight3D().addAmbient(1, 1, 1);
  for (const [spacing, off] of [
    [0.5, 0],
    [0.8, 0.17],
    [1, 0]
  ]) {
    const volume = bake(scene, { min: [-4 + off, -0.4, -3 + off], max: [4 + off, 4, 3 + off], spacing }, { rays: 64 });
    volume.relight(sky, [DOWN_LIGHT]);
    assert.ok(green(volume, [0, 3.2, 0], [0, 1, 0], sky) > 0.9, 'the roof is lit');
    let sum = 0,
      worst = 0,
      count = 0;
    for (let i = 0; i <= 20; i++)
      for (let j = 0; j <= 20; j++) {
        const x = -3 + (6 * i) / 20,
          y = (3 * j) / 20,
          z = -2 + (4 * j) / 20;
        for (const [position, normal] of [
          [
            [x, 0, z],
            [0, 1, 0]
          ],
          [
            [x, 3, z],
            [0, -1, 0]
          ],
          [
            [x, y, 2],
            [0, 0, -1]
          ],
          [
            [-3, y, -2 + (4 * i) / 20],
            [1, 0, 0]
          ]
        ]) {
          const light = green(volume, position, normal, sky);
          sum += light;
          worst = Math.max(worst, light);
          count++;
        }
      }
    // Outside, the same surfaces gather about 4.
    assert.ok(sum / count < 0.01, `spacing ${spacing}: mean ${sum / count}`);
    assert.ok(worst < 0.12, `spacing ${spacing}: worst ${worst}`);
  }
});

test('no light comes through walls a tenth of the spacing thick, nor along the corners of a house set across the grid', () => {
  const sky = new SkyLight3D().addAmbient(1, 1, 1),
    size = [4, 3, 4];
  for (const [thick, yaw, offsets, most] of [
    // Here a probe stands right beside a wall.
    [0.1, 0, [0.95], 0],
    [0.2, 0, [0.15], 0],
    [0.4, 0.5, [0.05, 0.3, 0.55, 0.8], 0.004]
  ]) {
    const scene = new Scene3D(),
      house = new Scene3D(),
      turn = new Object3D(),
      t = thick;
    // Six slabs around a room of 4 by 3 by 4 metres, with no way in.
    block(house, [-2 - t, -t, -2 - t], [2 + t, 0, 2 + t]);
    block(house, [-2 - t, 3, -2 - t], [2 + t, 3 + t, 2 + t]);
    block(house, [-2 - t, 0, -2 - t], [-2, 3, 2 + t]);
    block(house, [2, 0, -2 - t], [2 + t, 3, 2 + t]);
    block(house, [-2, 0, -2 - t], [2, 3, -2]);
    block(house, [-2, 0, 2], [2, 3, 2 + t]);
    for (const slab of [...house.children]) turn.addChild(slab);
    turn.setRotation(0, yaw, 0);
    scene.addChild(turn);
    let bright = 0,
      count = 0;
    for (const off of offsets) {
      const box = { min: [-3 - off, -0.7 - off, -3 - off], max: [3.6, 3.9, 3.6], spacing: 1 },
        volume = bake(scene, box, { rays: 64 });
      volume.relight(sky, []);
      for (let axis = 0; axis < 3; axis++)
        for (const far of [0, 1])
          for (let i = 0.5; i < 24; i++)
            for (let j = 0.5; j < 24; j++) {
              const at = [0, 0, 0],
                normal = [0, 0, 0];
              at[axis] = far ? size[axis] - 1e-3 : 1e-3;
              normal[axis] = far ? -1 : 1;
              const [b, c] = [0, 1, 2].filter(a => a !== axis);
              at[b] = (size[b] * i) / 24;
              at[c] = (size[c] * j) / 24;
              const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)],
                around = ([x, y, z]) => [cos * x + sin * z, y, cos * z - sin * x];
              if (green(volume, around([at[0] - 2, at[1], at[2] - 2]), around(normal), sky) > 0.1) bright++;
              count++;
            }
    }
    // Outside, the same surfaces gather 1.
    assert.ok(bright / count <= most, `walls of ${thick} at ${yaw}: ${bright} of ${count} places are lit`);
  }
});

test('open ground gathers the whole sky and nothing twice', () => {
  const scene = new Scene3D();
  block(scene, [-60, -1, -60], [60, 0, 60], 0x000000);
  const volume = bake(scene, { min: [-3, 0, -3], max: [3, 2, 3], spacing: 1 }),
    sky = new SkyLight3D().addHemisphere([0.4, 0.6, 1], [0.1, 0.1, 0.1]);
  volume.relight(sky, [DOWN_LIGHT]);
  const out = [0, 0, 0],
    inside = volume.sample(out, [0.3, 0, 0.2], [0, 1, 0], sky),
    wanted = sky.irradiance([0, 0, 0], [0, 1, 0]);
  assert.equal(inside, 1);
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(out[c] - wanted[c]) < 0.08 * wanted[c], `${out} ${wanted}`);
  // The ground is black, so what faces it gets next to nothing.
  assert.ok(green(volume, [0.3, 0.6, 0.2], [0, -1, 0], sky) < 0.1);
});

test('a coloured wall in the sun colours what stands before it, and follows the sun without a new bake', () => {
  const scene = new Scene3D();
  block(scene, [-60, -1, -60], [60, 0, 60], 0x808080);
  block(scene, [-2, 0, -4], [-1.6, 3, 4], 0xff0000);
  const volume = bake(scene, { min: [-3, 0, -3], max: [3, 3, 3], spacing: 0.75 }),
    dark = new SkyLight3D(),
    out = [0, 0, 0],
    toward = [0.7, 0.7, 0].map(value => value / Math.hypot(0.7, 0.7)),
    away = [-toward[0], toward[1], 0];
  volume.relight(dark, [{ direction: toward, color: [2, 2, 2] }]);
  volume.sample(out, [-0.9, 1.5, 0], [-1, 0, 0], dark);
  assert.ok(out[0] > out[1] * 2 && out[0] > 0.3, `lit wall: ${out}`);
  const version = volume.version;
  volume.relight(dark, [{ direction: away, color: [2, 2, 2] }]);
  volume.sample(out, [-0.9, 1.5, 0], [-1, 0, 0], dark);
  assert.ok(out[0] < 0.1, `wall in shade: ${out}`);
  assert.equal(volume.version, version);
  volume.relight(dark, []);
  volume.sample(out, [-0.9, 1.5, 0], [-1, 0, 0], dark);
  assert.deepEqual(out, [0, 0, 0]);
  const overcast = new SkyLight3D().addAmbient(1, 1, 1);
  volume.relight(overcast, []);
  volume.sample(out, [-0.9, 1.5, 0], [-1, 0, 0], overcast);
  assert.ok(out[0] > out[1] + 0.15, `wall under a grey sky: ${out}`);
});

test('a sun that sinks below the horizon takes its light along, unless it was baked for down there', () => {
  const scene = new Scene3D(),
    out = [0, 0, 0],
    dark = new SkyLight3D(),
    toward = degrees => ({
      direction: [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180), 0],
      color: [2, 2, 2]
    });
  block(scene, [-2, -3, -4], [-1.6, 3, 4], 0xffffff);
  const lit = (volume, degrees) => {
    volume.relight(dark, [toward(degrees)]);
    volume.sample(out, [-0.9, 0.5, 0], [-1, 0, 0], dark);
    return out[1];
  };
  const usual = bake(scene, { min: [-3, -1, -3], max: [3, 2, 3] }),
    level = lit(usual, 0);
  assert.ok(level > 0.3, `at the horizon: ${level}`);
  let before = level;
  for (let degrees = -0.25; degrees >= -8; degrees -= 0.25) {
    const now = lit(usual, degrees);
    assert.ok(now <= before + 1e-6 && before - now < level * 0.08, `at ${degrees}: ${before}, then ${now}`);
    before = now;
  }
  for (const degrees of [-8, -20, -45]) assert.equal(lit(usual, degrees), 0, `at ${degrees}`);
  // An island in the air can be lit from below: bake for it.
  const island = bake(scene, { min: [-3, -1, -3], max: [3, 2, 3] }, { suns: [toward(-30).direction] });
  assert.ok(lit(island, -30) > level / 2);
});

test('of an object with levels of detail the finest is baked, whichever a camera saw last', () => {
  const scene = new Scene3D(),
    lod = new Lod3D(),
    wall = () =>
      new Mesh3D(
        createBoxGeometry3D({ width: 0.4, height: 6, depth: 8 }),
        createStandardMaterial3D({ color: 0xff0000 })
      );
  lod.addLevel(wall(), 0);
  lod.addLevel(new Mesh3D(createBoxGeometry3D({ width: 3, height: 3, depth: 3 }), createStandardMaterial3D()), 20);
  lod.addLevel(new Object3D(), 60);
  lod.setPosition(-1.8, 0, 0);
  scene.addChild(lod);
  const saw = distance => {
      if (distance !== undefined) lod.select(distance, 0, 0);
      const shown = lod.levels.map(level => level.object.visible),
        bytes = bake(scene, { min: [-3, 0, -3], max: [3, 2, 3], spacing: 2 }, { rays: 32 }).toBytes();
      assert.deepEqual(
        lod.levels.map(level => level.object.visible),
        shown,
        'the bake leaves the levels alone'
      );
      return bytes;
    },
    near = saw(0);
  for (const distance of [30, 100]) assert.deepEqual(saw(distance), near, `last seen from ${distance}`);
});

test('a batch and a terrain are baked as they show from close by before anything was drawn, and what is no surface is not', () => {
  const around = { min: [-3, 0, -3], max: [3, 2, 3], spacing: 2 },
    material = createStandardMaterial3D({ color: 0xffaa66 }),
    shape = createBoxGeometry3D({ width: 0.4, height: 6, depth: 8 }),
    baked = (...objects) => {
      const scene = new Scene3D();
      for (const object of objects) scene.addChild(object);
      return bake(scene, around, { rays: 32 }).toBytes();
    };
  const plain = new Mesh3D(shape, material),
    batch = new BatchedMesh3D(material);
  batch.addGeometry(shape);
  const wanted = baked(plain);
  assert.notDeepEqual(wanted, baked());
  assert.deepEqual(baked(batch), wanted);

  const heights = Float32Array.from({ length: 33 * 33 }, (_, i) => Math.sin(i % 33) * Math.cos(Math.floor(i / 33))),
    ground = () =>
      new Terrain3D(new HeightField3D({ width: 16, depth: 16, columns: 33, rows: 33, heights }), material, {
        chunkCells: 16
      }),
    [far, near] = [ground(), ground()],
    levels = far.chunkLevels;
  near.update(createPerspectiveCamera3D());
  assert.deepEqual(near.chunkLevels, [0, 0, 0, 0]);
  assert.ok(levels.every(level => level > 0));
  assert.deepEqual(baked(far), baked(near));
  assert.deepEqual(far.chunkLevels, levels, 'the bake leaves the levels alone');

  // A backdrop drawn over the screen, and a crowd posed by the graphics card.
  const backdrop = new ScreenLayer3D({ width: 2, height: 2, data: new Uint8Array(16) }, { order: 'underlay' }),
    body = createBoxGeometry3D({ width: 0.4, height: 6, depth: 8 }),
    { count } = body.getAttribute('position'),
    // Two frames of one bone, a clip in the second.
    poses = new AnimationTexture3D(1, 1, new Float32Array(64), [{ name: 'rest', start: 1, frames: 1, duration: 0 }]);
  body.setAttribute('joints', new Attribute3D(new Uint16Array(count * 4), 4));
  body.setAttribute('weights', new Attribute3D(new Float32Array(count * 4).fill(0.25), 4));
  const crowd = createSkinnedInstancedMesh3D(body, material, poses, 1);
  crowd.setTransformAt(0, [0, 0, 0]);
  assert.deepEqual(baked(plain, backdrop), wanted);
  assert.deepEqual(baked(crowd), baked());
  // Of a mass its instances count, and neither its node nor a row that nobody placed.
  const forest = createMassInstances3D({ capacity: 2, levels: [{ geometry: shape, material, distance: 100 }] });
  forest.setInstance(0, [50, 0, 0]);
  assert.deepEqual(baked(forest), baked());
  forest.setInstance(0, [0, 0, 0]);
  assert.deepEqual(baked(forest), wanted);
});

test('walking through a doorway darkens the light in small steps', () => {
  const scene = room(true),
    volume = bake(scene, { min: [-3.4, 0, -2.4], max: [3.4, 3.4, 6], spacing: 0.6 }),
    sky = new SkyLight3D().addHemisphere([0.5, 0.7, 1], [0.3, 0.3, 0.3]);
  volume.relight(sky, [DOWN_LIGHT]);
  const start = green(volume, [0, 0, 5], [0, 1, 0], sky);
  let last = start,
    largest = 0;
  for (let z = 5; z >= -1.5; z -= 0.002) {
    const now = green(volume, [0, 0, z], [0, 1, 0], sky);
    largest = Math.max(largest, Math.abs(now - last));
    last = now;
  }
  assert.ok(last < start * 0.45, `inside ${last}, outside ${start}`);
  assert.ok(last > 0.01, 'light comes in by the doorway');
  assert.ok(largest < start * 0.006, `largest step in 2 mm: ${largest} of ${start}`);
});

test('a spot of sunlight lights the room and draws no glow on its own wall', () => {
  const scene = room(true),
    sky = new SkyLight3D(),
    direction = [-0.14, 0.15, 1].map(value => value / Math.hypot(0.14, 0.15, 1));
  // A sill makes a window of the doorway. The sun falls on the wall across from it: x 0 to 1.1 and y 0.4 to 1.6.
  block(scene, [-0.6, 0, 2], [0.6, 1, 2.2]);
  const volume = bake(
      scene,
      { min: [-3, 0, -2], max: [3, 3, 2], spacing: 0.5 },
      { rays: 256, suns: [direction], albedo: () => [0.7, 0.7, 0.7] }
    ),
    wall = (x, y) => green(volume, [x, y, -2], [0, 0, 1], sky);
  volume.relight(sky, [{ direction, color: [3, 3, 3] }]);
  assert.ok(green(volume, [0.5, 1, 1.9], [0, 0, -1], sky) > 0.05, 'what it shines at is lit');
  // The spot itself sends nothing along its wall: beside it there is only what comes back from the room.
  const far = wall(-2, 1);
  for (const x of [-0.5, -0.2, 1.3, 1.6])
    for (const y of [0.6, 1, 1.4])
      assert.ok(wall(x, y) < far * 4, `${x}, ${y}: ${wall(x, y).toFixed(3)} beside it, ${far.toFixed(3)} far away`);
  // Nor does it take light away from around itself: toward it the wall may grow brighter, and not darker again.
  for (const y of [0.6, 1, 1.4, 2]) {
    let most = 0;
    for (let x = -2.7; x < 0; x += 0.15) {
      const light = wall(x, y);
      assert.ok(light > most * 0.85, `${x.toFixed(2)}, ${y}: ${light.toFixed(3)} after ${most.toFixed(3)}`);
      most = Math.max(most, light);
    }
  }
});

test('steps of a bake give what one go gives, and nothing is lit before the end', () => {
  const scene = room(true),
    options = { min: [-3.4, 0, -2.4], max: [3.4, 3.4, 4], spacing: 1.2 },
    whole = bake(scene, options, { rays: 32 }),
    volume = new LightProbeVolume3D(options),
    task = startLightProbeBake3D(volume, scene, { rays: 32 }),
    sky = new SkyLight3D().addAmbient(1, 1, 1);
  let clock = 0,
    steps = 0;
  while (!task.step(1, () => (clock += 0.3))) {
    steps++;
    assert.equal(volume.baked, false);
    assert.equal(volume.sample([0, 0, 0], [0, 1, 0], [0, 1, 0], sky), 0);
  }
  assert.ok(steps > 100);
  assert.deepEqual(volume.records, whole.records);
  assert.deepEqual(volume.toBytes(), whole.toBytes());
});

test('a saved bake lights as the one it was saved from', () => {
  const scene = room(true),
    volume = bake(
      scene,
      { min: [-3.4, 0, -2.4], max: [3.4, 3.4, 4], spacing: 1, yaw: 0.3 },
      { rays: 32, suns: [[1, 1, 0], DOWN_LIGHT.direction] }
    ),
    bytes = volume.toBytes(),
    loaded = LightProbeVolume3D.fromBytes(bytes, 'room'),
    sky = new SkyLight3D().addHemisphere([0.5, 0.7, 1], [0.3, 0.3, 0.3]);
  assert.equal(loaded.name, 'room');
  assert.equal(loaded.baked, true);
  assert.equal(loaded.sunDirections.length, 6);
  for (const one of [volume, loaded]) one.relight(sky, [DOWN_LIGHT]);
  for (const position of [
    [0, 0, 0],
    [1, 1, 2.5],
    [-2, 0, -1]
  ])
    assert.ok(
      Math.abs(green(volume, position, [0, 1, 0], sky) - green(loaded, position, [0, 1, 0], sky)) < 0.005,
      String(position)
    );
  assert.throws(() => LightProbeVolume3D.fromBytes(bytes.subarray(0, bytes.length - 2)), /cut short/);
  assert.throws(() => LightProbeVolume3D.fromBytes(new Uint8Array(80)), World3DError);
  assert.throws(() => new LightProbeVolume3D({ min: [0, 0, 0], max: [1, 1, 1] }).toBytes(), /bake/);
});

test('grids that cannot be are refused before any work', () => {
  assert.throws(() => new LightProbeVolume3D({ min: [0, 0, 0], max: [1, 0, 1] }), /beyond min/);
  assert.throws(() => new LightProbeVolume3D({ min: [0, 0, 0], max: [500, 100, 500], spacing: 1 }), /space them wider/);
  assert.throws(
    () => startLightProbeBake3D(new LightProbeVolume3D({ min: [0, 0, 0], max: [1, 1, 1] }), {}),
    World3DError
  );
  assert.throws(
    () => startLightProbeBake3D(new LightProbeVolume3D({ min: [0, 0, 0], max: [1, 1, 1] }), new Scene3D(), { rays: 8 }),
    /32/
  );
});

/** The lights without a place, as a renderer gathers them for a view. */
const distant = more => ({
  ambient: [0, 0, 0],
  hemisphereSky: [0, 0, 0],
  hemisphereGround: [0, 0, 0],
  directionalLights: [],
  ...more
});

test('a scene has its probes follow sky and sun a slice at a time, and rests when nothing changes', () => {
  const scene = room(true),
    volume = bake(scene, { min: [-3.4, 0, -2.4], max: [3.4, 3.4, 4], spacing: 0.8 }, { rays: 32 }),
    indirect = new IndirectLight3D(),
    sun = new Light3D('directional', { intensity: 2 }),
    lights = distant({ ambient: [0.5, 0.5, 0.5], directionalLights: [sun] });
  sun.setRotation(-1, 0.4, 0);
  scene.addChild(sun);
  scene.updateWorldMatrices();
  indirect.volumes.push(volume);
  indirect.probesPerFrame = 100;
  indirect.update(scene, lights);
  assert.equal(indirect.changes.all, true);
  let frames = 1;
  const lit = () => {
    let probes = 0;
    for (let run = 0; run < indirect.changes.count; run++) probes += indirect.changes.runs[run * 3 + 2];
    return probes;
  };
  let probes = lit();
  // The first picture has all the light there is; after that it goes round in slices.
  assert.equal(probes, volume.probeCount);
  sun.intensity = 3;
  indirect.update(scene, lights);
  probes = lit();
  assert.equal(probes, 100);
  while (lit() > 0) {
    indirect.update(scene, lights);
    probes += lit();
    frames++;
    assert.ok(frames < 100);
  }
  assert.equal(probes, volume.probeCount);
  assert.equal(indirect.changes.all, false);
  const still = volume.records.slice();
  indirect.update(scene, lights);
  assert.equal(lit(), 0);
  sun.intensity = 4;
  indirect.update(scene, lights);
  assert.equal(lit(), 100);
  assert.notDeepEqual(volume.records, still);
});

test('the light follows a dim sky under a sun in steps too small to see', () => {
  const scene = room(true),
    volume = bake(scene, { min: [-3.4, 0, -2.4], max: [3.4, 3.4, 4], spacing: 1 }, { rays: 32 }),
    indirect = new IndirectLight3D(),
    sun = new Light3D('directional', { intensity: 0.0004 }),
    lights = distant({ directionalLights: [sun] });
  indirect.volumes.push(volume);
  sun.setRotation(-1, 0.4, 0);
  sun.updateWorldMatrices();
  let before;
  // Dusk: the sky loses a hundredth of its light a picture.
  for (let sky = 0.05; sky > 0.001; sky *= 0.99) {
    lights.ambient = [sky, sky, sky];
    indirect.update(scene, lights);
    // Light that came back from surfaces, at a probe in the room.
    const now = volume.records.slice(4, 8).reduce((sum, value) => sum + Math.abs(value), 0);
    if (before) assert.ok(before / now < 1.015, `at ${sky}: ${before}, then ${now}`);
    before = now;
  }
});

test('settings that are no numbers slow the light down and never stop it', () => {
  const scene = room(true),
    volume = bake(scene, { min: [-3.4, 0, -2.4], max: [3.4, 3.4, 4], spacing: 2 }, { rays: 32 }),
    indirect = new IndirectLight3D(),
    lights = distant({ ambient: [0.5, 0.5, 0.5] });
  indirect.volumes.push(volume);
  for (const value of [NaN, -5, undefined, 0]) {
    indirect.probesPerFrame = value;
    lights.ambient = lights.ambient.map(light => light * 1.5);
    const before = volume.records.slice();
    for (let i = 0; i < volume.probeCount; i++) indirect.update(scene, lights);
    assert.notDeepEqual(volume.records, before, `probesPerFrame ${value}`);
    assert.equal(indirect.settled, true);
  }
  for (const [weight, share] of [
    [NaN, 0],
    [-1, 0],
    [7, 1],
    [0.5, 0.5]
  ]) {
    volume.weight = weight;
    assert.equal(volume.sample([0, 0, 0], [0, 1, 0], [0, 1, 0], indirect.sky), share, `weight ${weight}`);
  }
});

test('a volume that was disposed of lights nothing, as a reflection probe', () => {
  const scene = room(true),
    volume = bake(scene, { min: [-3.4, 0, -2.4], max: [3.4, 3.4, 4], spacing: 2 }, { rays: 32 }),
    indirect = new IndirectLight3D(),
    lights = distant({ ambient: [0.5, 0.5, 0.5] });
  indirect.volumes.push(volume);
  indirect.update(scene, lights);
  assert.equal(indirect.table[11], 1);
  const dim = indirect.brightnessAt([0, 1, 0]);
  volume.dispose();
  indirect.update(scene, lights);
  assert.equal(indirect.table[11], 0);
  assert.ok(indirect.brightnessAt([0, 1, 0]) > dim, 'the open sky is back');
});

test('a scene takes the sky from its environment when it can read it', () => {
  const scene = new Scene3D(),
    one = value => new Uint16Array(4 * 4 * 4).fill(value),
    // 0x3c00 is 1 as a half float.
    cube = new HdrCubeTexture3D([{ size: 4, faces: Array.from({ length: 6 }, () => one(0x3c00)) }]),
    indirect = new IndirectLight3D();
  scene.environment = cube;
  scene.environmentIntensity = 0.5;
  indirect.update(scene, distant());
  assert.equal(indirect.skyKnown, true);
  assert.ok(Math.abs(indirect.sky.irradiance([0, 0, 0], [0, 1, 0])[0] - 0.5) < 0.01);
  indirect.skyLight = new SkyLight3D().addAmbient(0.2, 0.2, 0.2);
  indirect.update(scene, distant());
  assert.ok(Math.abs(indirect.sky.irradiance([0, 0, 0], [0, 1, 0])[0] - 0.2) < 1e-6);
  for (let i = 0; i <= LIGHT_PROBES3D_LIMITS.maxVolumes; i++)
    indirect.volumes.push(new LightProbeVolume3D({ min: [0, 0, 0], max: [1, 1, 1] }));
  assert.throws(() => indirect.update(scene, distant()), /at most 8 volumes/);
});

test('a bake finds the instances of a mass where they stand, not one at the middle of their node', () => {
  const scene = new Scene3D();
  block(scene, [-30, -1, -30], [30, 0, 30]);
  const wall = createBoxGeometry3D({ width: 6, height: 4, depth: 0.4 }),
    coarse = createBoxGeometry3D({ width: 6, height: 4, depth: 0.4 }),
    red = createStandardMaterial3D({ color: 0xff0000 });
  const mass = createMassInstances3D({
    levels: [
      { geometry: wall, material: createStandardMaterial3D({ color: 0x00ff00 }), distance: 20 },
      { geometry: coarse, material: red }
    ],
    capacity: 4
  });
  mass.setPosition(2, 0, 0);
  mass.setInstance(0, [6, 2, 0]);
  mass.setInstance(1, [6, 2, 3], [0, 0, 0, 1], 2);
  mass.setVisible(1, false);
  scene.addChild(mass);
  const toSun = [0, 0.6, 0.8],
    volume = bake(scene, { min: [-3, 0, -3], max: [11, 4, 3], spacing: 0.5 }, { suns: [toSun] }),
    light = new SkyLight3D().addAmbient(1, 1, 1),
    sample = (x, z) => {
      const out = [0, 0, 0];
      volume.sample(out, [x, 1.5, z], [0, 0, z > 0 ? -1 : 1], light);
      return out;
    };
  const open = sample(-1, -1),
    middle = sample(2, -0.4);
  assert.ok(Math.abs(middle[1] - open[1]) < 0.12, `nothing stands at the node itself: ${middle} against ${open}`);
  assert.ok(sample(8, -0.35)[2] < open[2] * 0.8, 'the wall hides the half of the sky before it');
  volume.relight(light, [{ direction: toSun, color: [3, 3, 3] }]);
  const lit = sample(8, 0.6);
  assert.ok(lit[0] > lit[1] + 0.3, `the coarsest model sends its red back, not the green of the finest: ${lit}`);
});
