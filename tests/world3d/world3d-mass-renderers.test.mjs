// SPDX-License-Identifier: Apache-2.0
// A mass of still instances and its impostor through the public entries, on stand-in devices that keep what they are
// asked: which rows each draw reads, what is uploaded again, which pipelines are made beforehand, and what is released.
// Pixels need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';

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
