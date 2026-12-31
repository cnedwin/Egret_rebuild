// SPDX-License-Identifier: Apache-2.0
// Half-float environments: what a panorama holds is kept past white, each level is blurred as a surface of that
// roughness needs it, and the 8-bit copy and the nine terms of light agree with it.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CubeTexture3D,
  HdrCubeTexture3D,
  World3DError,
  createHdrCubeTexture3D,
  startHdrCubeTexture3D
} from '@egret/engine/world3d';

const half = value => {
  const exponent = (value >> 10) & 31,
    part = value & 1023,
    size = exponent === 0 ? part * 2 ** -24 : (1 + part / 1024) * 2 ** (exponent - 15);
  return value & 0x8000 ? -size : size;
};
/** Direction through a texel of a cube face, in the layout cube maps use. */
const through = (face, s, t) => {
  const d = [
    [1, -t, -s],
    [-1, -t, s],
    [s, 1, t],
    [s, -1, -t],
    [s, -t, 1],
    [-s, -t, -1]
  ][face];
  const length = Math.hypot(...d);
  return d.map(value => value / length);
};
/** A sky brighter above, tinted along x, with a wide bright patch. */
const light = (x, y, z) => {
  const patch = 30 * Math.max(0.36 * x + 0.8 * y + 0.48 * z, 0) ** 24;
  return [0.5 + 0.4 * y + patch, 0.6 + 0.3 * x + patch, 0.7 + 0.3 * y + patch / 2];
};
function panorama(width, height, sample) {
  const data = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(sample(x, y, width, height), (y * width + x) * 3);
  return { width, height, data };
}
/** Which way each pixel of a panorama looks, read off the engine: one channel an axis. */
const axes = (() => {
  const width = 64,
    height = 32;
  const one = name =>
    createHdrCubeTexture3D(
      panorama(width, height, (x, y) => (name === 'u' ? [x / width, x / width, x / width] : [y / height, 0, 0])),
      { size: 16 }
    ).levels[0].faces;
  return { u: one('u'), v: one('v') };
})();
/** The direction of a pixel, by the longitude the engine gives +X, +Z, -X and -Z at the horizon. */
const looking = (() => {
  const at = (faces, face, x, y) => half(faces[face][(y * 16 + x) * 4]);
  const plusX = at(axes.u, 0, 8, 8),
    plusZ = at(axes.u, 4, 8, 8);
  let turn = plusZ - plusX;
  if (turn > 0.5) turn -= 1;
  if (turn < -0.5) turn += 1;
  const way = Math.sign(turn);
  // The middle of a face lies half a texel off its axis.
  const start = Math.round(plusX * 4) / 4;
  return (x, y, width, height) => {
    const around = ((x + 0.5) / width - start) * Math.PI * 2 * way,
      up = (0.5 - (y + 0.5) / height) * Math.PI;
    return [Math.cos(up) * Math.cos(around), Math.sin(up), Math.cos(up) * Math.sin(around)];
  };
})();
const sky = panorama(256, 128, (x, y, w, h) => light(...looking(x, y, w, h)));

/** What a rough surface seen head-on gathers, by adding up the whole sphere. */
function gathered(n, roughness) {
  const a = roughness ** 4,
    sum = [0, 0, 0],
    count = 20000;
  let weight = 0;
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * i + 1) / count,
      ring = Math.sqrt(1 - y * y),
      turn = i * 2.399963229728653,
      l = [Math.cos(turn) * ring, y, Math.sin(turn) * ring],
      nl = n[0] * l[0] + n[1] * l[1] + n[2] * l[2];
    if (nl <= 0) continue;
    const share = (nl * a) / (((1 + nl) / 2) * (a - 1) + 1) ** 2,
      color = light(...l);
    for (let c = 0; c < 3; c++) sum[c] += color[c] * share;
    weight += share;
  }
  return sum.map(value => value / weight);
}

test('a panorama keeps light past white, texel for texel', () => {
  const cube = createHdrCubeTexture3D(sky, { size: 64 });
  assert.ok(cube instanceof HdrCubeTexture3D && cube instanceof CubeTexture3D);
  assert.equal(cube.size, 64);
  assert.deepEqual(
    cube.levels.map(level => level.size),
    [64, 32, 16, 8]
  );
  let brightest = 0;
  for (let face = 0; face < 6; face++)
    for (const [x, y] of [
      [32, 32],
      [5, 40],
      [60, 9]
    ]) {
      const wanted = light(...through(face, ((x + 0.5) / 64) * 2 - 1, ((y + 0.5) / 64) * 2 - 1));
      for (let c = 0; c < 3; c++) {
        const found = half(cube.levels[0].faces[face][(y * 64 + x) * 4 + c]);
        assert.ok(
          Math.abs(found - wanted[c]) < 0.03 * Math.max(wanted[c], 1),
          `face ${face} ${x},${y}: ${found}, ${wanted[c]}`
        );
      }
    }
  for (const face of cube.levels[0].faces)
    for (let i = 0; i < face.length; i += 4) brightest = Math.max(brightest, half(face[i]));
  assert.ok(brightest > 25, `brightest ${brightest}`);
});

test('each level holds what a surface of its roughness gathers', () => {
  const cube = createHdrCubeTexture3D(sky, { size: 64 });
  for (let i = 1; i < cube.levels.length; i++) {
    const { size, faces } = cube.levels[i];
    for (let face = 0; face < 6; face++) {
      const x = size >> 2,
        y = size >> 1,
        wanted = gathered(
          through(face, ((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1),
          i / (cube.levels.length - 1)
        );
      for (let c = 0; c < 3; c++) {
        const found = half(faces[face][(y * size + x) * 4 + c]);
        assert.ok(
          Math.abs(found - wanted[c]) < 0.08 * wanted[c] + 0.02,
          `level ${i} face ${face}: ${found.toFixed(3)}, not ${wanted[c].toFixed(3)}`
        );
      }
    }
  }
});

test('its nine terms light a surface as the picture does', () => {
  const cube = createHdrCubeTexture3D(sky, { size: 64 });
  for (const n of [
    [0, 1, 0],
    [0.6, 0, -0.8],
    [0, -1, 0]
  ]) {
    const wanted = gathered(n, 1),
      found = cube.light.irradiance([0, 0, 0], n);
    // Nine terms smear the bright patch a little around the whole sphere.
    for (let c = 0; c < 3; c++)
      assert.ok(Math.abs(found[c] - wanted[c]) < 0.02 * wanted[c] + 0.06, `${found} ${wanted}`);
  }
});

test('it is made in small steps with the same result, and can be stopped', () => {
  const whole = createHdrCubeTexture3D(sky, { size: 16 }),
    task = startHdrCubeTexture3D(sky, { size: 16 });
  let clock = 0,
    steps = 0;
  while (!task.step(1, () => (clock += 0.6))) {
    steps++;
    assert.ok(task.progress >= 0 && task.progress <= 1);
  }
  assert.ok(steps > 5, `${steps} steps`);
  whole.levels.forEach((level, i) =>
    level.faces.forEach((face, f) => assert.deepEqual(task.result.levels[i].faces[f], face))
  );
  const other = startHdrCubeTexture3D(sky, { size: 16 });
  other.step(1, () => (clock += 0.6));
  other.cancel();
  assert.equal(other.stopped, true);
  assert.throws(() => other.step(1, () => 0), World3DError);
});

test('the sun can be cut from the picture, and numbers past half floats are held back', () => {
  const bright = panorama(32, 16, (x, y) => (x === 4 && y === 4 ? [1e9, 1e9, 1e9] : [1, 1, 1])),
    values = options =>
      createHdrCubeTexture3D(bright, { size: 32, ...options }).levels.flatMap(level =>
        level.faces.flatMap(face => [...face].map(half))
      );
  assert.ok(values({ maxValue: 8 }).every(value => value <= 8.01));
  assert.ok(values({}).every(value => Number.isFinite(value) && value <= 65504));
});

test('a pixel that is no number, or less than none, is taken as black and spoils nothing around it', () => {
  const plain = panorama(32, 16, (x, y) => (x === 4 && y < 2 ? [0, 0, 0] : [1, 1, 1])),
    spoilt = panorama(32, 16, (x, y) => (x === 4 && y < 2 ? [NaN, -5, -Infinity] : [1, 1, 1])),
    [cube, wanted] = [spoilt, plain].map(image => createHdrCubeTexture3D(image, { size: 32 }));
  assert.deepEqual(cube.levels, wanted.levels);
  assert.deepEqual(cube.light.coefficients, wanted.light.coefficients);
});

test('tools that read a cube as 8 bits find a small copy', () => {
  const cube = createHdrCubeTexture3D(sky, { size: 128 });
  const small = cube.eightBit;
  assert.equal(small, cube.eightBit);
  assert.equal(small.faces.length, 6);
  assert.ok(small.faces.every(face => face.data instanceof Uint8Array));
  assert.ok(small.faces[0].width <= 64);
  assert.equal(small.colorSpace, 'srgb');
});

test('the renderers find its half floats and every level where any cube keeps them', () => {
  const cube = createHdrCubeTexture3D(sky, { size: 32 });
  assert.equal(cube.colorSpace, 'linear');
  cube.faces.forEach((face, side) => {
    assert.equal(face.width, 32);
    assert.equal(face.data, cube.levels[0].faces[side]);
    assert.deepEqual(
      face.mips,
      cube.levels.slice(1).map(level => level.faces[side])
    );
  });
});

test('what cannot be made is refused with a way out', () => {
  assert.throws(() => createHdrCubeTexture3D(sky, { size: 100 }), /power of two/);
  assert.throws(() => createHdrCubeTexture3D(sky, { size: 4096 }), World3DError);
  assert.throws(() => createHdrCubeTexture3D({ width: 4, height: 2, data: new Float32Array(3) }), /three floats/);
  assert.throws(() => new HdrCubeTexture3D([{ size: 4, faces: [] }]), World3DError);
});
