// SPDX-License-Identifier: Apache-2.0
// Masses of still instances and impostors without a GPU: what each view draws, held against testing every instance by
// itself, and the arithmetic of the atlas. Labelled UNIT: it reads built private helpers of the rendering package.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Impostor3D,
  MassInstances3D,
  World3DError,
  createBoxGeometry3D,
  createGeometry3D,
  createImpostor3D,
  createMassInstances3D,
  createPerspectiveCamera3D,
  createOrthographicCamera3D,
  createStandardMaterial3D
} from '@egret/engine/world3d';
import {
  impostorAxes3D,
  impostorDirection3D,
  impostorFrames3D,
  placeImpostorTile3D
} from '../../packages/engine/dist/rendering/world3d/Impostor3D.js';
import { MASS_RANGE_STRIDE_3D, massPlanes3D } from '../../packages/engine/dist/rendering/world3d/massCull3D.js';
import { MASS_SHADERS_3D } from '../../packages/engine/dist/rendering/world3d/massShader3D.js';
import { massSource3D } from '../../packages/engine/dist/rendering/world3d/MassInstances3D.js';
import { TextureView3D } from '../../packages/engine/dist/rendering/world3d/textureDemand3D.js';

const code = value => error => error instanceof World3DError && error.code === value;
function seeded(state) {
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
const material = createStandardMaterial3D({});
const box = (w, h) => createBoxGeometry3D({ width: w, height: h, depth: w });
const ENDS = [40, 120, 300, 900];
/** A tint that says which instance it is, and the number read back from a row. */
const named = index => [index & 255, (index >> 8) & 255, (index >> 16) & 255].map(byte => (byte / 255) ** 2);
const nameOf = (rows, row) => rows[row * 8 + 6] & 0xffffff;
/** The matrix a camera at `place` has, which a renderer hands over with every view. */
const at = place => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...place, 1];

function forest(random, { count = 6000, size = 1200, tilt = false, ...options } = {}) {
  const levels = ENDS.map(distance => ({ geometry: box(4, 10), material, distance }));
  const mass = createMassInstances3D({ levels, capacity: count, ...options });
  const placed = [];
  for (let i = 0; i < count; i++) {
    const position = [(random() - 0.5) * size, random() * 30, (random() - 0.5) * size],
      yaw = random() * Math.PI,
      lean = tilt ? (random() - 0.5) * 2 : 0,
      rotation = [Math.sin(lean) * Math.cos(yaw), Math.cos(lean) * Math.sin(yaw), Math.sin(lean) * Math.sin(yaw), 0];
    rotation[3] = Math.cos(lean) * Math.cos(yaw);
    const scale = 0.6 + random() * 0.9;
    mass.setInstance(i, position, rotation, scale, named(i));
    placed.push({ position, scale, shown: true });
  }
  return { mass, placed };
}

/** Everything a view draws: caller's index (kept in the tint) to its [level, fade] pairs. */
function drawn(mass, view) {
  const source = massSource3D(mass),
    found = new Map();
  for (let r = 0; r < view.rangeCount; r++) {
    const [level, fading, picked, first, count] = view.ranges.subarray(
      r * MASS_RANGE_STRIDE_3D,
      (r + 1) * MASS_RANGE_STRIDE_3D
    );
    const bucket = level * 2 + fading;
    assert.ok(r >= view.starts[bucket] && r < view.starts[bucket + 1], 'a range lies among those of its level');
    const rows = picked ? source.picked.rows : source.rows,
      halves = new Int16Array(rows.buffer),
      floats = new Float32Array(rows.buffer);
    for (let row = first; row < first + count; row++) {
      if (floats[row * 8 + 3] === 0) {
        assert.equal(picked, 0, 'a hidden instance is not written for a view');
        continue;
      }
      const index = nameOf(rows, row),
        fade = halves[row * 16 + 14] / 32767;
      assert.equal(fade !== 0, fading === 1, 'only a fading range holds fading rows');
      if (!found.has(index)) found.set(index, []);
      found.get(index).push([level, fade]);
    }
  }
  return found;
}

/** The same by looking at every instance alone, in doubles. The model is centred on its place. */
function expected(placed, planes, eye, { bias = 0, reach = Infinity, fade = 0.1, radius, own, solid = 3 } = {}) {
  const wanted = own ? [...own, ENDS.at(-1)] : ENDS,
    // What each ring shows, the rings that show one thing taken together and the empty ones left out.
    rings = [];
  wanted.forEach((ring, index) => {
    const end = Math.min(ring, ENDS.at(-1), reach),
      level = Math.min(index + bias, solid);
    if (end <= (rings.at(-1)?.end ?? 0)) return;
    if (rings.at(-1)?.level === level) rings.at(-1).end = end;
    else rings.push({ end, level });
  });
  const must = new Map(),
    may = new Map();
  placed.forEach(({ position, scale, shown }, index) => {
    if (!shown) return;
    const distance = Math.hypot(...position.map((value, axis) => value - eye[axis]));
    const ring = rings.findIndex(({ end }) => distance < end);
    if (ring < 0) return;
    let inside = Infinity;
    for (let p = 0; p < 24; p += 4)
      inside = Math.min(
        inside,
        planes[p] * position[0] + planes[p + 1] * position[1] + planes[p + 2] * position[2] + planes[p + 3]
      );
    const { end, level } = rings[ring],
      start = Math.max(end * (1 - fade), rings[ring - 1]?.end ?? 0),
      share = fade === 0 ? 0 : Math.max(0, (distance - start) / (end - start));
    const pairs =
      share === 0
        ? [[level, 0]]
        : ring === rings.length - 1
          ? [[level, share]]
          : [
              [level, share],
              [rings[ring + 1].level, -share]
            ];
    // Within a hair of an edge either answer is right.
    const reachOf = radius * scale;
    may.set(index, pairs);
    if (inside > -reachOf + 1e-3) must.set(index, pairs);
    else if (inside < -reachOf - 1e-3) may.delete(index);
  });
  return { must, may };
}

function compare(found, { must, may }, { loose = false } = {}) {
  for (const [index, pairs] of must) {
    const got = found.get(index);
    assert.ok(got, `instance ${index} is seen and not drawn`);
    assert.deepEqual(
      got.map(pair => pair[0]).sort(),
      pairs.map(pair => pair[0]).sort(),
      `instance ${index} at its levels`
    );
    for (const [level, fade] of pairs) {
      const [, share] = got.find(pair => pair[0] === level);
      assert.ok(Math.abs(share - fade) < 1e-3, `instance ${index} fades by ${share}, not ${fade}`);
    }
    // One step of rounding apart, a pixel would be drawn by both levels or by neither.
    if (got.length === 2) assert.equal(got[0][1] + got[1][1], 0, `instance ${index} parts its pixels at one share`);
  }
  if (!loose) for (const index of found.keys()) assert.ok(may.has(index), `instance ${index} is drawn and not seen`);
}

const radius = Math.hypot(4, 10, 4) / 2;

test('MI01 UNIT every view draws what testing each instance by itself finds, with its levels and fades', () => {
  const random = seeded(7);
  let crossed = 0,
    faded = 0,
    whole = 0;
  for (let round = 0; round < 24; round++) {
    const fade = round % 5 === 4 ? 0 : 0.1,
      { mass, placed } = forest(random, { tilt: round % 2 === 1, blockSize: [16, 64, 150][round % 3], fade });
    for (let i = 0; i < placed.length; i += 17) {
      mass.setVisible(i, false);
      placed[i].shown = false;
    }
    const source = massSource3D(mass),
      eye = [(random() - 0.5) * 1300, 2 + random() * 200, (random() - 0.5) * 1300];
    const camera = createPerspectiveCamera3D({ fov: 30 + random() * 50, aspect: 1.7, near: 0.1, far: 700 });
    camera.setPosition(...eye).lookAt((random() - 0.5) * 900, random() * 40, (random() - 0.5) * 900);
    camera.updateViewMatrices();
    // A shadow map: another box of space, and still the levels of the camera above.
    const sun = createOrthographicCamera3D({ height: 160 + random() * 300, aspect: 1, near: 1, far: 900 });
    sun.setPosition(eye[0] + 200, 400, eye[2] + 100).lookAt(eye[0], 0, eye[2]);
    sun.updateViewMatrices();
    mass.shadowLevelBias = round % 3;
    mass.shadowDistance = round % 4 === 0 ? 200 : Infinity;
    mass.shadowDistances = [undefined, [25, 25, 80], [0, 60, 60]][Math.floor(round / 3) % 3];
    source.begin(at(eye), 1, false);
    const views = [camera, sun].map((view, slot) => source.collect(slot, view.viewProjectionMatrix));
    [camera, sun].forEach((view, slot) => {
      const planes = massPlanes3D(new Float64Array(24), view.viewProjectionMatrix, mass.matrixWorld);
      const options =
        slot === 0
          ? { radius, fade }
          : {
              radius,
              fade,
              bias: mass.shadowLevelBias,
              reach: mass.shadowDistance,
              own: mass.shadowDistances
            };
      const found = drawn(mass, views[slot]);
      compare(found, expected(placed, planes, eye, options));
      for (const pairs of found.values()) if (pairs[0][1] !== 0) faded++;
    });
    crossed += views[0].pickedCount;
    whole += views[0].instances - views[0].pickedCount;
    assert.equal(mass.stats.visible, views[0].instances);
    assert.equal(mass.stats.rowsWritten, source.picked.used);
  }
  // The rounds are worth something only when they reach every path.
  assert.ok(faded > 500 && crossed > 2000 && whole > 2000, `${faded} ${crossed} ${whole}`);
});

test('MI02 UNIT a moved, turned and scaled node culls in its own space', () => {
  const random = seeded(3),
    { mass, placed } = forest(random, { count: 3000 });
  mass.setPosition(300, -20, 150).setRotation(0.2, 1.1, 0).setScale(0.5);
  mass.updateWorldMatrices();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1.5, near: 0.1, far: 500 });
  camera.setPosition(250, 30, 100).lookAt(320, 0, 180);
  camera.updateViewMatrices();
  const source = massSource3D(mass);
  source.begin(at(camera.position), 1, false);
  const view = source.collect(0, camera.viewProjectionMatrix);
  const eye = mass.worldToLocal([0, 0, 0], camera.position),
    planes = massPlanes3D(new Float64Array(24), camera.viewProjectionMatrix, mass.matrixWorld);
  const found = drawn(mass, view);
  assert.ok(found.size > 200);
  compare(found, expected(placed, planes, eye, { radius }));
});

test('MI03 UNIT moving, hiding and adding instances shows in the next frame, and only changed rows are uploaded', () => {
  const random = seeded(11),
    { mass, placed } = forest(random, { count: 3000 });
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1.5, near: 0.1, far: 1000 });
  camera.setPosition(0, 40, 0).lookAt(0, 0, -100);
  camera.updateViewMatrices();
  const source = massSource3D(mass),
    planes = () => massPlanes3D(new Float64Array(24), camera.viewProjectionMatrix, mass.matrixWorld),
    look = () => {
      source.begin(at(camera.position), 1, false);
      return drawn(mass, source.collect(0, camera.viewProjectionMatrix));
    };
  look();
  const version = source.rowsVersion,
    out = new Uint32Array(64);
  assert.equal(source.edits(version, out), 0);
  mass.setInstance(5, [0, 0, -60], undefined, 2, named(5));
  placed[5] = { position: [0, 0, -60], scale: 2, shown: true };
  mass.setVisible(5, false);
  mass.setVisible(5, true);
  const near = placed.findIndex(({ position: [x, , z] }, i) => i !== 5 && z < -50 && z > -90 && Math.abs(x) < 20);
  mass.setVisible(near, false);
  placed[near].shown = false;
  const found = look();
  compare(found, expected(placed, planes(), camera.position, { radius }));
  assert.ok(found.has(5) && !found.has(near));
  assert.equal(source.edits(version, out), 4);
  assert.deepEqual(
    [...out.subarray(0, 4)].map(row => nameOf(source.rows, row)),
    [5, 5, 5, near]
  );
  // A hidden one that is placed again stays hidden and keeps its new size for when it is shown.
  mass.setInstance(near, placed[near].position, undefined, 1.5, named(near));
  assert.ok(!look().has(near));
  mass.setVisible(near, true);
  placed[near] = { ...placed[near], scale: 1.5, shown: true };
  compare(look(), expected(placed, planes(), camera.position, { radius }));
  const row = new Float32Array(source.rows.buffer),
    place = [...Array(3000).keys()].find(i => nameOf(source.rows, i) === near);
  assert.ok(Math.abs(row[place * 8 + 3] - 1.5) < 1e-6);
  for (let i = 0; i < 65; i++) mass.setInstance(i, placed[i].position, undefined, placed[i].scale, named(i));
  assert.equal(source.edits(version, out), -1, 'too many changes to list are uploaded as a whole');
});

test('MI14 UNIT a hidden row keeps its exact scale through edits, sorting and cloning', () => {
  const point = createGeometry3D({ positions: new Float32Array(9) });
  assert.equal(point.boundingSphere[3], 0);
  for (const [geometry, size] of [
    [point, 3.25],
    [box(1, 1), 1e-10],
    [box(1, 1), 0.1173]
  ]) {
    const mass = createMassInstances3D({ levels: [{ geometry, material }], capacity: 2 });
    const scale = node => {
      const words = new Float32Array(massSource3D(node).rows.buffer);
      return words[words[0] === 120 ? 3 : 11];
    };
    mass.setInstance(0, [120, 0, 0], undefined, size);
    mass.setInstance(1, [-120, 0, 0], undefined, 2);
    const original = scale(mass);
    assert.equal(original, Math.fround(size));
    mass.setVisible(0, false);
    mass.build();
    assert.equal(scale(mass), 0);
    const copy = mass.clone();
    copy.build();
    copy.setVisible(0, true);
    assert.equal(scale(copy), original);
    assert.equal(scale(mass), 0);
    mass.setInstance(0, [120, 1, 0], undefined, size * 2);
    assert.equal(scale(mass), 0);
    for (let i = 0; i < 4; i++) {
      mass.setVisible(0, true);
      assert.equal(scale(mass), Math.fround(size * 2));
      mass.setVisible(0, false);
    }
  }
});

test('MI04 UNIT an unchanged view writes nothing, and a changed one never leaves another with stale rows', () => {
  const random = seeded(5),
    { mass, placed } = forest(random, { count: 4000 }),
    source = massSource3D(mass);
  const cameras = [0, 1, 2].map(i => {
    const camera = createPerspectiveCamera3D({ fov: 50, aspect: 1, near: 0.1, far: 600 });
    camera.setPosition(0, 20, 0).lookAt(Math.cos(i * 2) * 100, 0, Math.sin(i * 2) * 100);
    camera.updateViewMatrices();
    return camera;
  });
  const eye = [0, 20, 0],
    frame = slots => {
      source.begin(at(eye), 1, false);
      const views = slots.map(slot => source.collect(slot, cameras[slot].viewProjectionMatrix));
      slots.forEach((slot, i) => {
        const planes = massPlanes3D(new Float64Array(24), cameras[slot].viewProjectionMatrix, mass.matrixWorld);
        compare(drawn(mass, views[i]), expected(placed, planes, eye, { radius }));
      });
    };
  frame([0, 1, 2]);
  const version = source.picked.version;
  frame([0, 1, 2]);
  assert.equal(source.picked.version, version);
  // The first view grows over the rows of the second while that one is left out, then shrinks back.
  const matrix = cameras[0].viewProjectionMatrix.slice();
  cameras[0].fov = 110;
  cameras[0].updateViewMatrices();
  frame([0]);
  cameras[0].viewProjectionMatrix.set(matrix);
  frame([0, 1, 2]);
  assert.ok(source.picked.version > version);
});

test('MI05 UNIT a still or moving camera leaves no garbage behind', {
  skip: typeof gc !== 'function' && 'needs --expose-gc'
}, () => {
  const { mass } = forest(seeded(9), { count: 20000 }),
    source = massSource3D(mass),
    camera = createPerspectiveCamera3D({ fov: 60, aspect: 1.7, near: 0.1, far: 900 });
  // The camera makes its matrices beforehand: what is held to account here is the collecting.
  const path = Array.from({ length: 63 }, (_, i) => {
    camera.setPosition(Math.sin(i * 0.1) * 100, 5, 0);
    camera.updateViewMatrices();
    return { eye: at(camera.position), matrix: camera.viewProjectionMatrix.slice() };
  });
  const frames = count => {
    for (let i = 0; i < count; i++) {
      const { eye, matrix } = path[i % path.length];
      source.begin(eye, 1, false);
      for (let slot = 0; slot < 4; slot++) source.collect(slot, matrix);
    }
  };
  frames(2000);
  gc();
  const before = process.memoryUsage().heapUsed;
  frames(2000);
  const grown = process.memoryUsage().heapUsed - before;
  assert.ok(grown < 2000 * 64, `${grown} bytes in 2000 frames`);
});

test('MI06 UNIT wrong options say what is wrong', () => {
  const geometry = box(1, 1),
    make = options => () =>
      createMassInstances3D({ levels: [{ geometry, material, distance: 10 }], capacity: 4, ...options });
  const refused = [
    { levels: [] },
    {
      levels: [
        { geometry, material, distance: 10 },
        { geometry, material, distance: 9 }
      ]
    },
    {
      levels: [
        { geometry, material },
        { geometry, material, distance: 10 }
      ]
    },
    { levels: [{ geometry }] },
    { levels: [{ geometry, material: createStandardMaterial3D({ alphaMode: 'blend' }) }] },
    { capacity: -1 },
    { blockSize: 0 },
    { fade: 0.8 },
    { shadowDistance: -1 },
    { shadowLevelBias: 1.5 },
    { shadowDistances: [10] }
  ];
  for (const options of refused) assert.throws(make(options), code('WORLD3D_INPUT_INVALID'), JSON.stringify(options));
  assert.throws(make({ levels: Array(9).fill({ geometry, material, distance: 1 }) }), code('WORLD3D_BUDGET'));
  assert.throws(make({ capacity: 1e8 }), code('WORLD3D_BUDGET'));
  const mass = make({})();
  assert.ok(mass instanceof MassInstances3D);
  assert.throws(() => mass.setInstance(4, [0, 0, 0]), code('WORLD3D_INPUT_INVALID'));
  assert.throws(() => mass.setInstance(0, [0, Number.NaN, 0]), code('WORLD3D_INPUT_INVALID'));
  assert.throws(() => mass.setInstance(0, [0, 0, 0], [0, 0, 0, 0]), code('WORLD3D_INPUT_INVALID'));
  assert.throws(() => mass.setInstance(0, [0, 0, 0], undefined, 0), code('WORLD3D_INPUT_INVALID'));
  assert.throws(() => mass.setVisible(0, false), code('WORLD3D_INPUT_INVALID'));
  assert.equal(mass.worldBoundingSphere[3], -1);
  mass.setInstance(0, [3, 0, 0]);
  assert.ok(Math.abs(mass.worldBoundingSphere[0] - 3) < 1e-4);
  assert.equal(mass.clone().worldBoundingSphere[3], mass.worldBoundingSphere[3]);
});

test('MI11 UNIT numbers no 32-bit place can hold are refused, and the largest that are taken still sort', () => {
  const mass = createMassInstances3D({ levels: [{ geometry: box(1, 1), material }], capacity: 3 }),
    refused = [
      [[1e39, 0, 0]],
      [[0, 0, -1e13]],
      [[0, 0, 0], undefined, 1e39],
      [[0, 0, 0], undefined, 1e-46],
      [[0, 0, 0], undefined, [1, 1, 1]],
      [[0, 0, 0], undefined, 1, [Number.NaN, 1, 1]],
      [[0, 0, 0], undefined, 1, 0xffffff]
    ];
  for (const given of refused)
    assert.throws(() => mass.setInstance(0, ...given), code('WORLD3D_INPUT_INVALID'), JSON.stringify(given));
  mass.setInstance(0, [-1e12, 0, 1e12], undefined, 1e12);
  mass.setInstance(1, [1e12, 0, -1e12]);
  mass.setInstance(2, [0, 0, 0]);
  mass.build();
  assert.ok(mass.worldBoundingSphere.every(Number.isFinite));
  assert.ok(mass.stats.blocks <= 1027);
});

test('MI12 UNIT the counts are those of the last frame, also when the picture or a shadow map saw nothing of it', () => {
  const mass = createMassInstances3D({ levels: [{ geometry: box(1, 1), material }], capacity: 10 }),
    source = massSource3D(mass),
    camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 100 });
  for (let i = 0; i < 10; i++) mass.setInstance(i, [0, 0, -5 - i]);
  camera.updateViewMatrices();
  const frame = slots => {
    source.begin(at(camera.position), 1, false);
    for (const slot of slots) source.collect(slot, camera.viewProjectionMatrix);
    const { visible, shadowVisible } = mass.stats;
    return [visible, shadowVisible];
  };
  assert.deepEqual(frame([0, 1, 2]), [10, 20]);
  // A renderer asks for no view that the whole mass lies outside of.
  assert.deepEqual(frame([1]), [0, 10]);
  assert.deepEqual(frame([0, 2]), [10, 10]);
});

test('MI07 UNIT half way between two levels, where rounding is a tie, both part the pixels at one share', () => {
  const levels = [
    { geometry: box(1, 1), material, distance: 40 },
    { geometry: box(1, 1), material, distance: 100 }
  ];
  const mass = createMassInstances3D({ levels, capacity: 1, fade: 0.25 }),
    source = massSource3D(mass),
    camera = createPerspectiveCamera3D({ fov: 50, aspect: 1, near: 0.1, far: 500 });
  mass.setInstance(0, [0, 0, -35]);
  camera.updateViewMatrices();
  source.begin(at(camera.position), 1, false);
  const [[near, leaving], [far, coming]] = drawn(mass, source.collect(0, camera.viewProjectionMatrix)).get(0xffffff);
  assert.deepEqual([near, far], [0, 1]);
  assert.equal(leaving, 16384 / 32767);
  assert.equal(coming, -leaving);
});

test('MI13 UNIT the grain between two levels is another each frame under temporal anti-aliasing, and still without', () => {
  const text = /fn egretMassHidden[^]*?\n}/.exec(MASS_SHADERS_3D[1].wgsl.declare)[0],
    turn = /let turn = select\(0\.0, ([\d.]+) \* \(frameExt\.time\.z % ([\d.]+)\), moving\);/.exec(text);
  assert.ok(turn, 'the number of the frame moves the grain');
  // The shift of the last frame is there as well, and says nothing about this one.
  assert.match(text, /let moving = any\(frameExt\.jitter\.xy != vec2f\(0\.0\)\) && all\(other < /);
  assert.match(text, /floor\(pixel\) \+ turn/);
  // Over the frames the picture is gathered from, every pixel gives up about the share of them that it should.
  const fract = x => x - Math.floor(x);
  for (const share of [0.25, 0.5, 0.75])
    for (let pixel = 0; pixel < 40; pixel++) {
      let gone = 0;
      for (let frame = 0; frame < 16; frame++) {
        const at = (frame % turn[2]) * turn[1],
          x = pixel * 7 + at,
          y = pixel * 3 + at;
        if (fract(52.9829189 * fract(x * 0.06711056 + y * 0.00583715)) < share) gone++;
      }
      assert.ok(Math.abs(gone / 16 - share) < 0.2, `pixel ${pixel}: ${gone} of 16 for ${share}`);
    }
});

test('IM01 UNIT the pictures around a view hold it between them, and their axes are square to it', () => {
  const random = seeded(2);
  for (const grid of [2, 5, 8, 16])
    for (let i = 0; i < 500; i++) {
      const raw = [random() * 2 - 1, random() + 1e-3, random() * 2 - 1],
        view = raw.map(value => value / Math.hypot(...raw));
      const frames = impostorFrames3D([], view, grid);
      let sum = 0;
      for (let k = 0; k < 9; k += 3) {
        const [column, row, share] = frames.slice(k, k + 3);
        assert.ok(column >= 0 && row >= 0 && column < grid && row < grid && share >= -1e-9);
        sum += share;
        const direction = impostorDirection3D([], column, row, grid);
        // A picture with a share is no further off than about one step of the grid.
        if (share > 0.01 && grid >= 8)
          assert.ok(direction[0] * view[0] + direction[1] * view[1] + direction[2] * view[2] > 0.8);
      }
      assert.ok(Math.abs(sum - 1) < 1e-9);
    }
  for (let row = 0; row < 8; row++)
    for (let column = 0; column < 8; column++) {
      const d = impostorDirection3D([], column, row, 8),
        [rx, ry, rz, ux, uy, uz] = impostorAxes3D([], d);
      const frames = impostorFrames3D([], d, 8);
      let own = 0;
      for (let k = 0; k < 9; k += 3) if (frames[k] === column && frames[k + 1] === row) own += frames[k + 2];
      assert.ok(own > 0.999, 'a view along a picture shows that picture alone');
      // right x up = direction
      const cross = [ry * uz - rz * uy, rz * ux - rx * uz, rx * uy - ry * ux];
      cross.forEach((value, axis) => assert.ok(Math.abs(value - d[axis]) < 1e-6));
      assert.ok(uy >= -1e-9, 'up is up');
    }
});

test('IM02 UNIT a picture is averaged as light into its own tile, and its empty texels take the nearest colour', () => {
  const grid = 2,
    tile = 8,
    scale = 2,
    wide = tile * scale,
    colors = new Uint8Array(grid * grid * tile * tile * 4).fill(7),
    normals = new Uint8Array(colors.length).fill(7);
  const color = new Uint8Array(wide * wide * 4),
    normal = new Uint8Array(wide * wide * 4),
    surface = new Uint8Array(wide * wide * 4);
  const put = (x, y, rgb) => {
    const at = (y * wide + x) * 4;
    color.set([...rgb, 255], at);
    normal.set([128, 255, 128, 255], at);
    surface.set([200, 255, 51, 255], at);
  };
  // One texel: half white, half black. Another a single red sample of four.
  put(4, 4, [255, 255, 255]);
  put(5, 4, [255, 255, 255]);
  put(4, 5, [0, 0, 0]);
  put(5, 5, [0, 0, 0]);
  put(12, 12, [255, 0, 0]);
  put(8, 8, [100, 100, 100]);
  put(9, 8, [200, 200, 200]);
  const [roughness, covered] = placeImpostorTile3D(colors, normals, grid, tile, 1, 0, scale, color, normal, surface);
  assert.equal(covered, 7);
  assert.equal(roughness, 7 * 51);
  const at = (x, y) => [...colors.subarray((y * grid * tile + x) * 4, (y * grid * tile + x) * 4 + 4)];
  assert.deepEqual(at(8 + 2, 2), [188, 188, 188, 255], 'half of the light is 188 of 255, not 128');
  assert.deepEqual(at(8 + 4, 4), [160, 160, 160, 128], 'two greys meet above their mean of 150');
  assert.deepEqual(at(8 + 6, 6), [255, 0, 0, 64]);
  assert.deepEqual(at(8 + 7, 7), [255, 0, 0, 0]);
  assert.deepEqual(at(8 + 0, 0), [188, 188, 188, 0]);
  assert.deepEqual(at(7, 2), [7, 7, 7, 7], 'the tile beside it is left alone');
  const n = (2 * grid * tile + 8 + 2) * 4;
  assert.deepEqual([...normals.subarray(n, n + 4)], [128, 255, 128, 200]);
});

test('IM03 UNIT an impostor checks its data, owns its textures and stands as the last level', () => {
  const pixels = { width: 16, height: 16, data: new Uint8Array(1024) },
    data = { grid: 2, center: [0, 5, 0], radius: 6, roughness: 0.8, color: pixels, normalDepth: pixels };
  for (const wrong of [{ grid: 1 }, { radius: 0 }, { roughness: 2 }, { center: [0, 0] }, { color: undefined }])
    assert.throws(() => createImpostor3D({ ...data, ...wrong }), code('WORLD3D_INPUT_INVALID'), JSON.stringify(wrong));
  const impostor = createImpostor3D(data);
  assert.ok(impostor instanceof Impostor3D);
  assert.equal(impostor.color.colorSpace, 'srgb');
  assert.equal(impostor.normalDepth.colorSpace, 'linear');
  const mass = createMassInstances3D({
    levels: [{ geometry: box(4, 10), material, distance: 50 }, { impostor }],
    capacity: 2000,
    blockSize: 20
  });
  for (let i = 0; i < 2000; i++) mass.setInstance(i, [(i % 50) * 6 - 150, 0, -Math.floor(i / 50) * 6 - 100]);
  const camera = createPerspectiveCamera3D({ fov: 40, aspect: 1, near: 0.1, far: 5000 });
  camera.lookAt(0, 0, -100);
  camera.updateViewMatrices();
  const source = massSource3D(mass);
  source.begin(at(camera.position), 1, false);
  const view = source.collect(0, camera.viewProjectionMatrix);
  assert.equal(view.pickedCount, 0, 'far blocks are drawn whole even where the edge of the view cuts them');
  assert.ok(view.instances > 500 && view.instances < 2000);
  impostor.dispose();
  impostor.dispose();
  assert.ok(impostor.color.isDisposed && impostor.normalDepth.isDisposed && impostor.geometry.isDisposed);
});

test('MI08 UNIT shadow maps stop at the coarsest model, and a renderer without pictures shows it too', () => {
  const pixels = { width: 16, height: 16, data: new Uint8Array(1024) },
    impostor = createImpostor3D({
      grid: 2,
      center: [0, 5, 0],
      radius: 6,
      roughness: 0.8,
      color: pixels,
      normalDepth: pixels
    });
  const mass = createMassInstances3D({
    levels: [
      { geometry: box(4, 10), material, distance: 50 },
      { geometry: box(4, 9), material, distance: 90 },
      { impostor }
    ],
    capacity: 400,
    blockSize: 20
  });
  for (let i = 0; i < 400; i++)
    mass.setInstance(i, [(i % 20) * 8 - 80, 0, -Math.floor(i / 20) * 12], undefined, 1, named(i));
  const camera = createPerspectiveCamera3D({ fov: 70, aspect: 1, near: 0.1, far: 5000 });
  camera.updateViewMatrices();
  const source = massSource3D(mass),
    levels = (slot, solid) => {
      source.begin(at(camera.position), 1, solid);
      for (let i = 0; i <= slot; i++) source.collect(i, camera.viewProjectionMatrix);
      const found = drawn(mass, source.view(slot));
      return [...new Set([...found.values()].flat().map(pair => pair[0]))].sort();
    };
  assert.deepEqual(levels(0, false), [0, 1, 2]);
  assert.deepEqual(levels(0, true), [0, 1]);
  assert.deepEqual(levels(1, false), [0, 1]);
  mass.shadowLevelBias = 5;
  assert.deepEqual(levels(1, false), [1]);
  mass.shadowLevelBias = 0;
  mass.shadowDistances = [0];
  assert.deepEqual(levels(1, false), [1]);
  mass.shadowDistance = 0;
  assert.deepEqual(levels(1, false), []);
  assert.deepEqual(levels(0, false), [0, 1, 2], 'the picture goes on as it was');
  mass.shadowDistance = Infinity;
  mass.shadowDistances = undefined;
  assert.deepEqual(levels(1, false), [0, 1]);
  // Half the detail brings the coarser levels nearer, and the last one still ends where it did.
  const nearest = detail => {
    source.begin(at(camera.position), detail, true);
    return drawn(mass, source.collect(0, camera.viewProjectionMatrix));
  };
  const count = level => found => [...found.values()].filter(pairs => pairs[0][0] === level).length;
  const full = nearest(1),
    half = nearest(2);
  assert.ok(count(0)(half) < count(0)(full) && count(1)(half) > count(1)(full));
  assert.equal(half.size, full.size);
});

test('MI10 UNIT a level that ends where the one before it does is for shadow maps alone', () => {
  const mass = createMassInstances3D({
    levels: [
      { geometry: box(4, 10), material, distance: 40 },
      { geometry: box(4, 9), material, distance: 40 },
      { geometry: box(4, 8), material, distance: 100 },
      { geometry: box(4, 7), material, distance: 100 }
    ],
    capacity: 60,
    fade: 0
  });
  for (let i = 0; i < 60; i++) mass.setInstance(i, [0, 0, -4 - i * 2], undefined, 1, named(i));
  const camera = createPerspectiveCamera3D({ fov: 70, aspect: 1, near: 0.1, far: 5000 });
  camera.updateViewMatrices();
  const source = massSource3D(mass),
    levels = (slot, solid) => {
      source.begin(at(camera.position), 1, solid);
      const found = drawn(mass, source.collect(slot, camera.viewProjectionMatrix));
      return [...new Set([...found.values()].flat().map(pair => pair[0]))].sort();
    };
  for (const solid of [false, true]) assert.deepEqual(levels(0, solid), [0, 2]);
  assert.deepEqual(levels(1, false), [0, 2]);
  mass.shadowDistances = [20, 20, 50];
  assert.deepEqual(levels(1, false), [0, 2, 3]);
  assert.deepEqual(
    source.parts.map(part => part.pictured),
    [true, false, true, false]
  );
});

test('MI09 UNIT textures are asked for by the nearest instance of a level, wherever the node itself stands', () => {
  const mass = createMassInstances3D({
    levels: [
      { geometry: box(2, 2), material, distance: 50 },
      { geometry: box(2, 2), material }
    ],
    capacity: 200,
    blockSize: 16
  });
  for (let i = 0; i < 200; i++) mass.setInstance(i, [1000, 0, -i * 5], undefined, 2);
  const camera = createPerspectiveCamera3D({ fov: 90, aspect: 1, near: 0.1, far: 2000 }),
    view = new TextureView3D(),
    source = massSource3D(mass);
  const pixels = (z, level) => {
    camera.setPosition(1000, 0, z).lookAt(1000, 0, z - 10);
    camera.updateWorldMatrix();
    camera.updateViewMatrices();
    source.begin(camera.matrixWorld, 1, false);
    const seen = source.collect(0, camera.viewProjectionMatrix);
    view.set(camera, 1000);
    const { geometry } = mass.levels[level];
    return view.pixelsPerUv({ mesh: mass, geometry, material, mass: seen, massPart: level * 2 }, 0);
  };
  // Half of the picture, 500 pixels, is as wide as the distance; one unit of the coordinates spans 4 units here.
  const reach = Math.sqrt(3) * 2;
  const [near, far] = [pixels(200, 1), pixels(400, 1)];
  assert.ok(near > (500 * 4) / 200 && near < (500 * 4) / (200 - reach - 32), `${near}`);
  assert.ok(far < near && far > (500 * 4) / 400, `${far}`);
  assert.ok(pixels(-300, 0) > 10000, 'among the instances the finest is wanted');
  const second = pixels(-300, 1);
  assert.ok(second < (500 * 4) / (45 - reach) + 1 && second > (500 * 4) / 50, `${second}`);
});
