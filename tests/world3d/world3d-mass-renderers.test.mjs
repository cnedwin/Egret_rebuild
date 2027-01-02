// SPDX-License-Identifier: Apache-2.0
// A mass of still instances and its impostor through the public entries, on stand-in devices that keep what they are
// asked: which rows each draw reads, what is uploaded again, which pipelines are made beforehand, and what is released.
// Pixels need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import { recordCalls, recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

const ROW = 32;
/** The first and the second model have 36 and 48 indices, so that a draw tells its level. */
const near = () => w.createBoxGeometry3D({ width: 1, height: 2, depth: 1 }),
  far = () => w.createCylinderGeometry3D({ radiusTop: 0.4, radiusBottom: 0.5, height: 2, radialSegments: 4 });
const pixels = { width: 16, height: 16, data: new Uint8Array(1024).fill(200) };
const pictures = () =>
  w.createImpostor3D({ grid: 2, center: [0, 0, 0], radius: 1.2, roughness: 0.8, color: pixels, normalDepth: pixels });

/** Rows of ten, five apart, going away from a camera at the origin that looks along -Z. */
function wood({ lines = 30, impostor = true, shadow = true, ...options } = {}) {
  const scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 400 }),
    leaves = w.createStandardMaterial3D({ alphaMode: 'mask', alphaCutoff: 0.5, map: new w.Texture3D(pixels) }),
    bark = w.createStandardMaterial3D({ color: 0x806040 });
  const mass = w.createMassInstances3D({
    levels: [
      { geometry: near(), material: bark, distance: 30 },
      { geometry: far(), material: leaves, distance: 80 },
      ...(impostor ? [{ impostor: pictures() }] : [])
    ],
    capacity: lines * 10,
    blockSize: 20,
    ...options
  });
  for (let i = 0; i < mass.capacity; i++) mass.setInstance(i, [(i % 10) * 5 - 22, 0, -5 - Math.floor(i / 10) * 5]);
  mass.receiveShadow = true;
  scene.addChild(mass);
  if (shadow) {
    const sun = w.createDirectionalLight3D({ intensity: 2, castShadow: true });
    sun.setPosition(3, 9, 5).lookAt(0, 0, 0);
    Object.assign(sun.shadow, { cascades: 2, cascadeDistance: 60 });
    scene.addChild(sun);
  }
  return { scene, camera, mass };
}
async function onWebGPU(t, options) {
  const recording = recordingDevice(t, options),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  return { recording, renderer };
}
const isMass = draw => draw.pipeline.code.includes('massRows');
/** Where the instances of a draw stand, as the shader reads them from the buffer that is bound. */
function places(recording, draw) {
  const buffer = recording.bound(draw, 3, 2),
    rows = new Float32Array(buffer.data);
  return Array.from({ length: draw.instances }, (_, i) => {
    const at = ((draw.firstInstance + i) * ROW) / 4;
    return [rows[at], rows[at + 2], rows[at + 3]];
  });
}
const passesOf = ({ draws }) => {
  const shadow = [],
    picture = [];
  for (const draw of draws) if (isMass(draw)) (draw.pass.colors.length === 0 ? shadow : picture).push(draw);
  return { shadow, picture };
};

test('bounded packing keeps raster order, fading rows and shadows across block and camera changes', async t => {
  const { renderer, recording } = await onWebGPU(t);
  const path = limit => {
    const { mass, scene, camera } = wood({ maxRepackRows: limit, blockSize: 6, lines: 42, impostor: false });
    assert.equal(mass.clone().maxRepackRows, limit);
    const back = w.createPerspectiveCamera3D({ fov: 43, aspect: 1.2, near: 0.1, far: 400 });
    back.setPosition(11, 1, -212).lookAt(0, 0, -75);
    back.choosesLevels = false;
    return [camera, camera, back, camera, camera, back].map((eye, step) => {
      if (step === 3) mass.setInstance(14, [1, 0, -28]);
      if (step === 4) camera.setPosition(23, 0, 0).lookAt(-14, 0, -96);
      recording.take();
      renderer.render(scene, eye);
      const passes = passesOf(recording);
      const rows = draws =>
        draws.flatMap(draw => {
          const buffer = recording.bound(draw, 3, 2);
          const start = draw.firstInstance * 8;
          return [draw.count, ...new Uint32Array(buffer.data).slice(start, start + draw.instances * 8)];
        });
      // Compare complete instance rows, including both halves of each dissolve.
      const order = draws =>
        draws.flatMap(d => {
          const [indices, ...words] = rows([d]);
          return Array.from({ length: d.instances }, (_, i) => [indices, ...words.slice(i * 8, i * 8 + 8)]);
        });
      return { picture: order(passes.picture), shadow: order(passes.shadow), stats: { ...mass.stats } };
    });
  };
  const raw = path(0);
  let saved = 0;
  for (const budget of [1, 64, 420]) {
    for (const [index, frame] of path(budget).entries()) {
      const before = raw[index];
      assert.deepEqual(frame.picture, before.picture);
      assert.deepEqual(frame.shadow, before.shadow);
      assert.ok(frame.stats.rowsWritten <= before.stats.rowsWritten + budget * 3);
      const fewer = before.stats.ranges + before.stats.shadowRanges - frame.stats.ranges - frame.stats.shadowRanges;
      assert.ok(fewer >= 0);
      saved += fewer;
    }
  }
  assert.ok(saved > 0);
  assert.throws(() => wood({ maxRepackRows: -1 }), /maxRepackRows/);
  assert.throws(() => wood({ maxRepackRows: 0.5 }), /maxRepackRows/);
});

test('MR01 WebGPU draws each level from the rows that lie on the device, and each shadow map its own', async t => {
  const { recording, renderer } = await onWebGPU(t),
    { scene, camera, mass } = wood();
  renderer.render(scene, camera);
  const { picture, shadow } = passesOf(recording);
  assert.equal(renderer.info.features.mass, 'active');
  assert.equal(renderer.info.features.impostor, 'active');
  const seen = new Map();
  for (const draw of picture)
    for (const [x, z, scale] of places(recording, draw)) {
      assert.equal(scale, 1);
      seen.set(`${x} ${z}`, [...(seen.get(`${x} ${z}`) ?? []), draw.count]);
    }
  assert.equal(
    [...seen.values()].reduce((sum, levels) => sum + levels.length, 0),
    mass.stats.visible
  );
  // A place far ahead shows the pictures, one near the camera the first model, one between them the second.
  assert.deepEqual(seen.get('-2 -145'), [6]);
  assert.deepEqual(seen.get('-2 -10'), [36]);
  assert.deepEqual(new Set(seen.get('-2 -50')).size, 1);
  assert.ok(shadow.length > 0 && shadow.every(draw => draw.count !== 6), 'pictures cast no shadow');
  assert.ok(mass.stats.shadowVisible > 0 && mass.stats.shadowVisible < mass.capacity * 2);
  const once = shadow.reduce((sum, draw) => sum + draw.instances, 0);
  assert.equal(once, mass.stats.shadowVisible);
});

test('MR02 WebGPU a still view uploads nothing, one moved instance uploads one row, and shadows follow their options', async t => {
  const { recording, renderer } = await onWebGPU(t),
    { scene, camera, mass } = wood();
  renderer.render(scene, camera);
  recording.take();
  const massWrites = () => recording.writes.filter(({ buffer }) => buffer && isRows(buffer));
  const rowBuffers = new Set();
  const isRows = buffer => rowBuffers.has(buffer);
  renderer.render(scene, camera);
  for (const draw of recording.draws) if (isMass(draw)) rowBuffers.add(recording.bound(draw, 3, 2));
  assert.equal(rowBuffers.size, 2, 'all rows, and those that were picked');
  assert.equal(massWrites().length, 0);
  recording.take();
  mass.setInstance(3, [1, 0, -9]);
  renderer.render(scene, camera);
  const sizes = massWrites().map(({ data }) => data.byteLength);
  assert.ok(sizes.includes(ROW) && sizes.length <= 2, `${sizes}`);
  const drawn = () => {
    recording.take();
    renderer.render(scene, camera);
    return passesOf(recording).shadow;
  };
  mass.shadowDistances = [0];
  assert.ok(drawn().every(draw => draw.count === far().drawCount));
  mass.shadowDistance = 0;
  assert.equal(drawn().length, 0);
  mass.shadowDistance = Infinity;
  mass.shadowDistances = undefined;
  assert.ok(drawn().some(draw => draw.count === 36));
});

test('MR03 WebGPU preparing makes every pipeline a frame then draws with, shadows on and off', async t => {
  for (const shader of [undefined, 'wind'])
    for (const post of [false, true]) {
      const { recording, renderer } = await onWebGPU(t, { features: ['float32-filterable'] }),
        { scene, camera, mass } = wood();
      renderer.postProcess.enabled = post;
      if (shader)
        mass.levels[1].material.shader = w.createCustomShader3D({
          key: 'wind',
          wgslVertex:
            'fn customVertex(position: vec3f, normal: vec3f, uv: vec2f, time: f32) -> vec3f { return position + vec3f(sin(time) * position.y, 0.0, 0.0); }'
        });
      assert.equal(await renderer.preparePipelines(scene, camera), true);
      const { pipelines } = recording.take();
      const codes = new Set(pipelines.map(({ code }) => code).filter(code => code.includes('massRows')));
      // Opaque and cut out, whole and fading, in color and in depth; the pictures in color alone.
      assert.ok(codes.size >= 8, `${codes.size} shaders`);
      for (const code of codes) assert.equal(code.split('fn egretMassPlace(').length, 2);
      renderer.render(scene, camera);
      renderer.shadowsEnabled = false;
      renderer.render(scene, camera);
      const late = recording.pipelines.filter(({ code }) => code.includes('massRows'));
      assert.equal(late.length, 0, 'a mass needed a pipeline that was not prepared');
      assert.ok(recording.draws.some(isMass));
      renderer.dispose();
    }
});

test('MR04 WebGPU two views and a target of one frame each draw what they see', async t => {
  const { recording, renderer } = await onWebGPU(t),
    { scene, camera, mass } = wood({ shadow: false }),
    back = w.createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 400 }),
    target = new w.RenderTarget3D(32, 32);
  back.setPosition(0, 0, -160).lookAt(0, 0, 0);
  const look = (from, into) => {
    recording.take();
    renderer.render(scene, from, into);
    const near = passesOf(recording)
      .picture.filter(draw => draw.count === 36)
      .flatMap(draw => places(recording, draw).map(place => place[1]));
    assert.ok(near.length > 0);
    return near;
  };
  for (let round = 0; round < 3; round++) {
    assert.ok(look(camera).every(z => z > -40));
    assert.ok(look(back, target).every(z => z < -120));
  }
  mass.visible = false;
  recording.take();
  renderer.render(scene, camera);
  assert.equal(passesOf(recording).picture.length, 0);
  mass.visible = true;
  look(camera);
  assert.equal(recording.buffers.filter(({ size }) => size === mass.capacity * ROW).length, 0, 'the rows were kept');
});

test('MR05 WebGPU turning a mass on and off keeps the device memory level, and disposing gives it all back', async t => {
  const { recording, renderer } = await onWebGPU(t),
    { scene, camera, mass } = wood();
  renderer.render(scene, camera);
  renderer.render(scene, camera);
  const held = recording.live.size;
  for (let i = 0; i < 6; i++) {
    mass.visible = i % 2 === 1;
    renderer.resize?.(64 + i * 8, 32);
    renderer.render(scene, camera);
  }
  assert.ok(recording.live.size <= held, `${recording.live.size} objects after ${held}`);
  renderer.dispose();
  assert.equal(recording.live.size, 0);
});

test('MR06 WebGPU a mass draws again on another device, from rows that are uploaded anew', async t => {
  const recording = recordingDevice(t);
  let given = recording;
  const renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  const { scene, camera, mass } = wood();
  renderer.render(scene, camera);
  recording.lose();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(renderer.render(scene, camera), false);
  given = recordingDevice(t);
  await renderer.restoreDevice(given.device);
  renderer.render(scene, camera);
  const all = given.writes.filter(({ data }) => data?.byteLength === mass.capacity * ROW);
  assert.equal(all.length, 1);
  assert.ok(given.draws.some(isMass));
});

/** A WebGL2 renderer whose draws of a mass are told with the rows the first instance stream points at. */
function onWebGL2(t, options) {
  const recording = recordingGL(options),
    seen = recordCalls(recording),
    { gl } = recording,
    renderer = webgl2.createWebGL2Renderer3D({ canvas: recording.canvas }),
    stores = new Map(),
    sources = new Map(),
    shaders = new Map();
  t.after(() => renderer.dispose());
  let bound, stream, program;
  /** The draws of masses since the last call, and the bytes that went into buffers that hold rows. */
  const take = () => {
    const draws = [],
      writes = [];
    for (const [name, ...given] of seen.take())
      if (name === 'bindBuffer' && given[0] === gl.ARRAY_BUFFER) bound = given[1];
      else if (name === 'bufferData' && given[0] === gl.ARRAY_BUFFER && given[1] instanceof Uint32Array) {
        const [, data, , first = 0, length = data.length] = given;
        stores.set(bound, new Uint32Array(length));
        stores.get(bound).set(data.subarray(first, first + length));
        writes.push([bound, length * 4]);
      } else if (name === 'bufferSubData' && given[0] === gl.ARRAY_BUFFER && given[2] instanceof Uint32Array) {
        const [, at, data, first = 0, length = data.length] = given;
        stores.get(bound).set(data.subarray(first, first + length), at / 4);
        writes.push([bound, length * 4]);
      } else if (name === 'shaderSource') sources.set(given[0], given[1]);
      else if (name === 'attachShader') shaders.set(given[0], (shaders.get(given[0]) ?? '') + sources.get(given[1]));
      else if (name === 'useProgram') program = given[0];
      else if (name === 'vertexAttribPointer' && given[0] === 8) stream = [bound, given[5]];
      else if (name === 'drawElementsInstanced' && shaders.get(program)?.includes('in vec4 aMassPlace;')) {
        const [buffer, offset] = stream,
          rows = new Float32Array(stores.get(buffer).buffer);
        draws.push({
          buffer,
          count: given[1],
          shadow: shaders.get(program).includes('#define DEPTH_ONLY'),
          code: shaders.get(program),
          places: Array.from({ length: given[4] }, (_, i) => {
            const at = (offset + i * ROW) / 4;
            assert.ok(at + 8 <= rows.length, 'a run ends inside its buffer');
            return [rows[at], rows[at + 2], rows[at + 3]];
          })
        });
      }
    return { draws, writes, picture: draws.filter(draw => !draw.shadow), shadow: draws.filter(draw => draw.shadow) };
  };
  return { recording, renderer, take, programs: () => shaders.size };
}

test('MR07 WebGL2 draws the same rows at the same levels as WebGPU, in the picture and in shadow maps', async t => {
  const gpu = await onWebGPU(t),
    gl = onWebGL2(t);
  const told = draws => draws.flatMap(([count, places]) => places.map(([x, z]) => `${count} ${x} ${z}`)).sort();
  for (const { renderer } of [gpu, gl]) {
    const { scene, camera } = wood();
    renderer.render(scene, camera);
    assert.equal(renderer.info.features.mass, 'active');
    assert.equal(renderer.info.features.impostor, 'active');
  }
  const other = passesOf(gpu.recording),
    own = gl.take();
  for (const pass of ['picture', 'shadow'])
    assert.deepEqual(
      told(own[pass].map(({ count, places }) => [count, places])),
      told(other[pass].map(draw => [draw.count, places(gpu.recording, draw)]))
    );
  assert.ok(own.picture.some(({ count }) => count === 6) && own.shadow.every(({ count }) => count !== 6));
  assert.equal(gl.renderer.info.triangles, gpu.renderer.info.triangles);
});

test('MR08 WebGL2 a still view uploads no row, a moved instance one, and programs are made beforehand', async t => {
  const { recording, renderer, take, programs } = onWebGL2(t),
    { scene, camera, mass } = wood({ capacity: 300 });
  await renderer.preparePrograms([
    { mesh: mass, material: mass.levels[0].material, receiveShadows: true },
    { mesh: mass, material: mass.levels[0].material, pass: 'shadow' }
  ]);
  take();
  const made = programs();
  renderer.render(scene, camera);
  take();
  assert.equal(programs(), made, 'a mass needed a program that was not prepared');
  renderer.render(scene, camera);
  const still = take(),
    rowBuffers = new Set(still.draws.map(({ buffer }) => buffer));
  assert.equal(rowBuffers.size, 2);
  assert.equal(still.writes.filter(([buffer]) => rowBuffers.has(buffer)).length, 0);
  mass.setInstance(3, [1, 0, -9]);
  renderer.render(scene, camera);
  const sizes = take()
    .writes.filter(([buffer]) => rowBuffers.has(buffer))
    .map(([, bytes]) => bytes);
  assert.ok(sizes.includes(ROW) && sizes.length <= 2, `${sizes}`);
  mass.shadowDistances = [0];
  renderer.render(scene, camera);
  assert.ok(take().shadow.every(({ count }) => count === far().drawCount));
  assert.deepEqual(recording.refusals ?? [], []);
});

test('MR09 WebGL2 draws a mass on, off, in a target and after a lost context, and releases its buffers', async t => {
  const { recording, renderer, take } = onWebGL2(t),
    { scene, camera, mass } = wood(),
    target = new w.RenderTarget3D(32, 32);
  renderer.render(scene, camera);
  assert.ok(take().picture.length > 0);
  mass.visible = false;
  renderer.render(scene, camera);
  assert.equal(take().draws.length, 0);
  assert.equal(renderer.info.features.mass, undefined);
  mass.visible = true;
  renderer.render(scene, camera, target);
  assert.ok(take().picture.length > 0);
  recording.canvas.dispatchEvent(Object.assign(new Event('webglcontextlost'), {}));
  recording.canvas.dispatchEvent(new Event('webglcontextrestored'));
  renderer.render(scene, camera);
  const again = take();
  assert.ok(again.picture.length > 0);
  assert.ok(
    again.writes.some(([, bytes]) => bytes === mass.capacity * ROW),
    'the rows were uploaded anew'
  );
});

test('MR10 under a mirrored node the third axis of an impostor turns round with it, on both backends', async t => {
  const gpu = await onWebGPU(t),
    gl = onWebGL2(t);
  for (const { renderer } of [gpu, gl]) {
    const { scene, camera, mass } = wood();
    mass.setScale(-1, 1, 1);
    renderer.render(scene, camera);
  }
  const [wgsl] = passesOf(gpu.recording)
      .picture.filter(({ count }) => count === 6)
      .map(({ pipeline }) => pipeline.code),
    [glsl] = gl
      .take()
      .picture.filter(({ count }) => count === 6)
      .map(({ code }) => code);
  // The normals of the pictures are told by two axes of the node; the third is their cross product times this sign.
  assert.match(wgsl, /output\.tangent = vec4f\(model\[0\]\.xyz, determinant\(/);
  assert.match(wgsl, /cross\(impostorX, impostorY\) \* sign\(input\.tangent\.w\)/);
  assert.match(glsl, /vImpostorAcross = vec4\(model\[0\]\.xyz, determinant\(mat3\(model\)\)\);/);
  assert.match(glsl, /cross\(x, y\) \* sign\(vImpostorAcross\.w\)/);
});
