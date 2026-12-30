// SPDX-License-Identifier: Apache-2.0
// UNIT: what the WebGPU renderer does each frame for a scene with an IndirectLight3D, on a device that keeps what it
// is asked: which draws read the probes, what is uploaded, when a side of a reflection picture is drawn and with what
// settings, and what is made again or released. Everything drawn is public; two offsets come from the built helper.
// Pixels need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';
import { FRAME_EXT_OFFSETS_3D } from '../../packages/engine/dist/web/world3d/frameExt3D.js';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

/** Numbers a probe has in a volume's records; words of 32 bits before the probes on the card, and that one takes there. */
const PROBE_FLOATS = 24,
  RECORDS = 8 * 16 + 16 * 16,
  PROBE_WORDS = 16;
const fromHalf = half => {
  const power = (half >> 10) & 31,
    part = (half & 1023) / 1024;
  return (half & 0x8000 ? -1 : 1) * (power ? 2 ** (power - 15) * (1 + part) : 2 ** -14 * part);
};
/**
 * Hold what the card has of a volume against its records: the light of its probes, each number as near as a half float
 * comes, and then for each cell what the eight probes at its corners see of it.
 */
function assertHeld(recording, draw, volume, start = RECORDS) {
  const words = new Uint32Array(recording.bound(draw, 0, 10).data),
    { records, probeCount } = volume,
    [nx, ny, nz] = volume.counts;
  for (let i = 0; i < probeCount * 16; i++) {
    const word = words[start + (i >> 1)],
      got = fromHalf(i & 1 ? word >>> 16 : word & 0xffff),
      want = records[(i >> 4) * PROBE_FLOATS + (i & 15)];
    if (Math.abs(got - want) > Math.max(Math.abs(want) / 2048, 2 ** -25))
      assert.fail(`light ${i & 15} of probe ${i >> 4} is ${got}, not ${want}`);
  }
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++)
        for (let near = 0; near < 8; near++) {
          const cell = (z * ny + y) * nx + x,
            probe = cell + (near & 1) + ((near >> 1) & 1) * nx + (near >> 2) * nx * ny,
            // Seen from a probe, the cell lies across from the probe's own corner of it.
            reach = records[probe * PROBE_FLOATS + 16 + 7 - near],
            got = words[start + (probeCount + cell) * (PROBE_WORDS / 2) + near];
          if (got !== (reach < 0 ? 0xffffffff : reach))
            assert.fail(`corner ${near} of cell ${cell} is ${got}, not ${reach}`);
        }
}
/** A lit corner: a floor, a wall and a ball, baked with few rays. */
function stage({ probes = 1, volumes = 1 } = {}) {
  const scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 }),
    sun = w.createDirectionalLight3D({ intensity: 3 }),
    box = (min, max, material) => {
      const mesh = new w.Mesh3D(
        w.createBoxGeometry3D({ width: max[0] - min[0], height: max[1] - min[1], depth: max[2] - min[2] }),
        material ?? w.createStandardMaterial3D({ color: 0xcc6644 })
      );
      mesh.setPosition(...min.map((value, a) => (value + max[a]) / 2));
      scene.addChild(mesh);
      return mesh;
    };
  const floor = box([-3, -0.2, -3], [3, 0, 3]);
  box([-3, 0, -3], [3, 3, -2.8]);
  camera.setPosition(0, 1.5, 5).lookAt(0, 1, 0);
  sun.setPosition(1, 3, 2).lookAt(0, 0, 0);
  scene.addChild(sun);
  scene.addChild(w.createAmbientLight3D({ intensity: 0.4 }));
  const light = new w.IndirectLight3D();
  for (let i = 0; i < volumes; i++) {
    const volume = new w.LightProbeVolume3D({ min: [-3, 0, -3], max: [3, 2, 3], spacing: 2 });
    w.startLightProbeBake3D(volume, scene, { rays: 32 }).finish();
    light.volumes.push(volume);
  }
  for (let i = 0; i < probes; i++)
    light.reflectionProbes.push(new w.ReflectionProbe3D({ min: [-3 + i, 0, -2.8], max: [3, 3, 3] }));
  scene.indirectLight = light;
  return { scene, camera, light, sun, floor, box };
}
async function open(t, options = {}) {
  const recording = recordingDevice(t),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device, ...options });
  t.after(() => renderer.dispose());
  const frame = (scene, ...cameras) => {
    recording.take();
    for (const camera of cameras) renderer.render(scene, camera);
    return recording.take();
  };
  /** Draw until every picture is there; gives how many frames that took. */
  const settle = (scene, camera) => {
    let frames = 0;
    do {
      renderer.render(scene, camera);
      frames++;
    } while (scene.indirectLight.picturesLeft > 0 && frames < 200);
    return frames;
  };
  return { recording, renderer, frame, settle };
}
const isColor = draw => draw.pass.colors.length > 0,
  /** Draws of the scene into the canvas, and those into a side of a picture. */
  onCanvas = ({ draws }, { current }) =>
    draws.filter(
      ({ pass: { colors } }) => colors.length > 0 && (colors[0].resolveTarget ?? colors[0].view).texture === current
    ),
  isSide = draw => isColor(draw) && draw.groups.length > 1 && draw.pass.colors[0].view.texture.format === 'rgba16float',
  sides = ({ passes }) => passes.filter(pass => pass.draws.some(isSide)),
  usesProbes = draw => draw.pipeline.code.includes('probesAround'),
  gridOf = (recording, draw) => {
    const { probeGrid } = FRAME_EXT_OFFSETS_3D;
    return [...new Float32Array(recording.bound(draw, 0, 9).data).subarray(probeGrid, probeGrid + 4)];
  };

test('UNIT IL01 surfaces read the probes of their scene, and a scene without any is drawn as it always was', async t => {
  const { recording, renderer, frame } = await open(t),
    { scene, camera, light } = stage({ probes: 0 }),
    volume = light.volumes[0];
  scene.indirectLight = undefined;
  const before = onCanvas(frame(scene, camera), recording);
  assert.ok(before.length === 2 && !before.some(usesProbes));
  assert.deepEqual(recording.bindings(before[0], 0), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  scene.indirectLight = light;
  const shown = onCanvas(frame(scene, camera), recording);
  assert.ok(shown.length === 2 && shown.every(usesProbes));
  assert.deepEqual(renderer.info.features, { indirectLight: 'active' });
  const data = new Float32Array(recording.bound(shown[0], 0, 10).data);
  assert.equal(data.length, RECORDS + volume.probeCount * PROBE_WORDS);
  assert.deepEqual(data.subarray(8, 12), Float32Array.of(...volume.counts, 1), 'there from the first picture');
  assertHeld(recording, shown[0], volume);
  assert.ok(volume.records.some((value, i) => i % PROBE_FLOATS === 4 && value > 0));
  assert.deepEqual(gridOf(recording, shown[0]).slice(0, 2), [1, 0]);
  // Out of the scene again, the old pipelines draw on.
  scene.indirectLight = undefined;
  const after = frame(scene, camera);
  assert.deepEqual([after.pipelines.length, renderer.info.features], [0, {}]);
  assert.deepEqual(
    onCanvas(after, recording).map(draw => draw.pipeline),
    before.map(draw => draw.pipeline)
  );
});

test('UNIT IL02 switching it makes nothing, reports nothing and leaves the surfaces to the ambient light', async t => {
  const { recording, renderer, frame, settle } = await open(t),
    { scene, camera, light } = stage();
  settle(scene, camera);
  for (const on of [false, true, false, true]) {
    light.enabled = on;
    const drawn = frame(scene, camera);
    assert.deepEqual([drawn.pipelines.length, drawn.textures.length, drawn.buffers.length], [0, 0, 0]);
    const [draw] = onCanvas(drawn, recording);
    assert.ok(usesProbes(draw));
    assert.deepEqual(gridOf(recording, draw).slice(0, 2), on ? [1, 1] : [0, 0]);
    assert.deepEqual(renderer.info.features, on ? { indirectLight: 'active' } : {});
    assert.equal(sides(drawn).length, 0, 'the pictures are kept');
  }
});

test('UNIT IL03 a quiet scene uploads no probe, and a turned sun those it reached', async t => {
  const { recording, frame } = await open(t),
    { scene, camera, light, sun } = stage({ probes: 0 }),
    [volume] = light.volumes;
  const uploaded = ({ writes }) =>
    writes
      .filter(({ buffer, offset }) => {
        const probe = (offset / 4 - RECORDS) / (PROBE_WORDS / 2);
        return buffer?.label === 'light probes' && probe >= 0 && probe < volume.probeCount;
      })
      .reduce((sum, write) => sum + write.data.byteLength / 4 / (PROBE_WORDS / 2), 0);
  assert.equal(uploaded(frame(scene, camera)), volume.probeCount);
  assert.equal(uploaded(frame(scene, camera)), 0);
  light.probesPerFrame = 7;
  sun.setPosition(-3, 1, 2).lookAt(0, 0, 0);
  assert.equal(uploaded(frame(scene, camera)), 7);
  let sum = 7,
    draw;
  for (let i = 0; i < 40; i++) {
    const drawn = frame(scene, camera);
    sum += uploaded(drawn);
    [draw] = onCanvas(drawn, recording);
  }
  assert.equal(sum, volume.probeCount);
  assertHeld(recording, draw, volume);
});

test('UNIT IL04 a picture is taken a side a frame, as plain light, without the pictures there are', async t => {
  const { recording, renderer, frame } = await open(t),
    { scene, camera, light, box } = stage({ probes: 2 }),
    kept = box([-1, 1, 0], [0, 2, 1]);
  kept.layers = 2;
  for (const probe of light.reflectionProbes) probe.layerMask = 1;
  camera.layerMask = 3;
  Object.assign(renderer, { exposure: 3, toneMapping: 'aces', autoClear: false, viewport: [0, 0, 0.5, 1] });
  assert.equal(sides(frame(scene, camera)).length, 0, 'the first frame lights the probes');
  assert.equal(light.picturesLeft, 2);
  const eyes = new Set();
  for (let i = 0; i < 12; i++) {
    recording.take();
    renderer.render(scene, camera);
    const drawn = recording.take(),
      [side, ...others] = sides(drawn);
    assert.equal(others.length, 0);
    const { colors, draws } = side,
      frameBlocks = drawn.writes.filter(write => write.buffer === recording.bound(draws[0], 0, 0)),
      extBlocks = drawn.writes.filter(write => write.buffer === recording.bound(draws[0], 0, 9)),
      { probeGrid } = FRAME_EXT_OFFSETS_3D;
    assert.deepEqual([colors[0].view.texture.width, colors[0].loadOp], [128, 'clear']);
    // The side's block goes out first, then that of the picture the player sees.
    assert.deepEqual(
      extBlocks.map(write => [...new Float32Array(write.data).subarray(probeGrid, probeGrid + 2)]),
      [
        [1, 0],
        [1, 2]
      ]
    );
    assert.deepEqual([draws.length, onCanvas(drawn, recording).length], [2, 3], 'a layer is left out of it');
    eyes.add(new Float32Array(frameBlocks[0].data).subarray(0, 16).join());
    assert.deepEqual([renderer.exposure, renderer.toneMapping, renderer.autoClear], [3, 'aces', false]);
    assert.deepEqual(renderer.viewport, [0, 0, 0.5, 1]);
  }
  assert.equal(eyes.size, 12, 'six ways from two places');
  assert.equal(sides(frame(scene, camera)).length, 0);
  assert.equal(light.picturesLeft, 0);
  // What moves in the room is told by touch(); a loading screen can have it all at once.
  light.facesPerFrame = 12;
  light.reflectionProbes[1].touch();
  const { length } = [...sides(frame(scene, camera)), ...sides(frame(scene, camera))];
  assert.deepEqual([length, light.picturesLeft], [6, 0]);
  // Another volume makes the pictures old, and they wait until it has its light.
  const volume = new w.LightProbeVolume3D({ min: [-1, 0, -1], max: [1, 2, 1], spacing: 1 });
  w.startLightProbeBake3D(volume, scene, { rays: 32 }).finish();
  light.volumes.push(volume);
  light.probesPerFrame = Math.ceil(light.probeCount / 4);
  const taken = [];
  for (let i = 0; i < 7; i++) taken.push(sides(frame(scene, camera)).length);
  assert.deepEqual(taken, [0, 0, 0, 0, 12, 0, 0]);
});

test('UNIT IL05 several views of a frame light it once and take one side', async t => {
  const { frame, renderer } = await open(t),
    { scene, camera, light } = stage(),
    second = w.createPerspectiveCamera3D({ fov: 50, aspect: 1, near: 0.1, far: 50 }),
    target = new w.RenderTarget3D(32, 32);
  second.setPosition(2, 2, 4).lookAt(0, 0, 0);
  frame(scene, camera, second);
  let updates = light.updates;
  assert.equal(updates, 1);
  for (let i = 0; i < 3; i++) {
    assert.equal(sides(frame(scene, camera, second)).length, 1);
    assert.equal(light.updates, ++updates);
  }
  // With a target of the game's own between them, and post-processing over the last.
  renderer.postProcess.enabled = true;
  assert.equal(renderer.render(scene, second, target), true);
  renderer.render(scene, camera);
  assert.equal(light.updates, updates + 1);
  target.dispose();
  // The camera of the pictures is none of the game's, however often it draws in a frame.
  light.facesPerFrame = 6;
  light.reflectionProbes[0].touch();
  updates = light.updates;
  for (let i = 1; i < 4; i++) {
    frame(scene, camera);
    assert.equal(light.updates, updates + i);
  }
  assert.equal(light.picturesLeft, 0);
});

test('UNIT IL06 another device gets everything again, and the old one is not asked', async t => {
  const { recording, renderer, settle, frame } = await open(t),
    { scene, camera, light } = stage();
  settle(scene, camera);
  frame(scene, camera);
  recording.lose();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(renderer.isDeviceLost, true);
  assert.equal(renderer.render(scene, camera), false);
  const next = recordingDevice(t);
  await renderer.restoreDevice(next.device);
  next.take();
  recording.take();
  renderer.render(scene, camera);
  const drawn = next.take(),
    [draw] = drawn.draws.filter(usesProbes);
  assertHeld(next, draw, light.volumes[0]);
  assert.equal(light.picturesLeft, 1);
  assert.equal(settle(scene, camera), 6);
  assert.equal(recording.take().writes.length, 0);
});

test('UNIT IL07 two renderers of one scene each have all of its light and pictures of their own', async t => {
  const one = await open(t),
    two = await open(t),
    { scene, camera, light, sun } = stage(),
    [volume] = light.volumes;
  light.probesPerFrame = 5;
  const holds = ({ recording, frame }) => {
    const [draw] = onCanvas(frame(scene, camera), recording);
    assertHeld(recording, draw, volume);
  };
  holds(one);
  holds(two);
  sun.setPosition(-3, 1, 2).lookAt(0, 0, 0);
  for (let i = 0; i < 12; i++) for (const own of [one, two]) holds(own);
  light.probesPerFrame = 4096;
  for (const { settle } of [one, two]) assert.ok(settle(scene, camera) < 10);
});

test('UNIT IL08 its memory stays level while it is used and comes back when its scene has done without it', async t => {
  const { recording, renderer, settle, frame } = await open(t),
    { scene, camera, light } = stage({ probes: 1 });
  scene.indirectLight = undefined;
  renderer.render(scene, camera);
  const bare = recording.live.size;
  scene.indirectLight = light;
  settle(scene, camera);
  for (let i = 0; i < 3; i++) renderer.render(scene, camera);
  const full = recording.live.size,
    bytes = renderer.memory.usedBytes;
  assert.ok(bytes > 0);
  assert.ok(full > bare);
  for (let i = 0; i < 60; i++) {
    if (i % 10 === 5) light.reflectionProbes[0].touch();
    if (i % 10 === 7) light.enabled = !light.enabled;
    renderer.render(scene, camera);
  }
  light.enabled = true;
  settle(scene, camera);
  assert.equal(recording.live.size, full);
  assert.equal(renderer.memory.usedBytes, bytes);
  // More probes than there was room for: the pictures move to a larger array, and are not taken again.
  for (let i = 0; i < 5; i++)
    light.reflectionProbes.push(new w.ReflectionProbe3D({ min: [-1, 0, -1], max: [1, 1 + i, 1] }));
  renderer.render(scene, camera);
  assert.equal(light.picturesLeft, 5);
  settle(scene, camera);
  assert.equal(recording.live.size, full);
  light.pictureSize = 64;
  settle(scene, camera);
  const [draw] = onCanvas(frame(scene, camera), recording);
  assert.equal(recording.bound(draw, 0, 11).texture.width, 64);
  assert.equal(recording.live.size, full);
  scene.indirectLight = undefined;
  for (let i = 0; i < 1900; i++) renderer.render(scene, camera);
  // The extended group and its stand-ins stay with the renderer.
  assert.ok(recording.live.size < full - 3, `${recording.live.size} of ${full}`);
  assert.ok(![...recording.live].some(({ label }) => label === 'light probes'));
  scene.indirectLight = light;
  settle(scene, camera);
  renderer.dispose();
  assert.equal(recording.live.size, 0);
});

test('UNIT IL09 pipelines prepared ahead serve the first frames, the sides of pictures among them', async t => {
  const { renderer, recording, frame } = await open(t),
    { scene, camera, light } = stage();
  assert.equal(await renderer.preparePipelines(scene, camera), true);
  const own = pipeline => pipeline.descriptor.label?.startsWith('reflection picture') === true;
  recording.take();
  let made = [];
  for (let i = 0; i < 8; i++) made.push(...frame(scene, camera).pipelines);
  assert.equal(light.picturesLeft, 0);
  assert.deepEqual(
    made.filter(pipeline => !own(pipeline)).map(({ descriptor }) => descriptor.label),
    []
  );
  assert.equal(made.length, 3, 'what blurs a picture');
});

test('UNIT IL10 light maps and unlit surfaces keep their own light, and empty light draws like none', async t => {
  const { recording, frame, renderer } = await open(t),
    { scene, camera, light, box } = stage({ probes: 0 }),
    mapped = w.createStandardMaterial3D();
  mapped.lightMap = w.createSolidTexture3D(200, 200, 200);
  box([-1, 0, 0], [0, 1, 1], mapped);
  box([0.5, 0, 0], [1, 1, 1], w.createUnlitMaterial3D({ color: 0x00ff00 }));
  assert.equal(onCanvas(frame(scene, camera), recording).filter(usesProbes).length, 2);
  light.volumes.length = 0;
  const [draw] = onCanvas(frame(scene, camera), recording).filter(usesProbes);
  assert.deepEqual(gridOf(recording, draw).slice(0, 2), [0, 0]);
  assert.deepEqual(renderer.info.features, {});
});

test('UNIT IL11 WebGL2 draws the plain ambient light and says so', t => {
  const recording = recordingGL(),
    renderer = webgl2.createWebGL2Renderer3D({ canvas: recording.canvas }),
    { scene, camera, light } = stage();
  t.after(() => renderer.dispose());
  scene.indirectLight = undefined;
  renderer.render(scene, camera);
  const plain = recording.take().draws.map(draw => draw.source);
  scene.indirectLight = light;
  renderer.render(scene, camera);
  assert.deepEqual(renderer.info.features, { indirectLight: 'unavailable' });
  assert.deepEqual(
    recording.take().draws.map(draw => draw.source),
    plain
  );
  light.enabled = false;
  renderer.render(scene, camera);
  assert.deepEqual(renderer.info.features, {});
  assert.equal(light.updates, 0);
});

test('UNIT IL12 a picture half taken is finished with all its sides when room is made for more', async t => {
  const { recording, renderer, frame } = await open(t),
    { scene, camera, light } = stage({ probes: 4 });
  frame(scene, camera);
  /** Where sides are put together, and what a finished picture is blurred from. */
  const took = [],
    blurred = [];
  const look = ({ passes }) => {
    for (const { colors, draws } of passes)
      for (const { groups, pipeline } of draws) {
        const view = colors[0]?.view,
          source = groups[0]?.entries.find(({ binding }) => binding === 3)?.resource;
        if (/reflection picture takeFace/.test(pipeline.descriptor.label))
          took.push([view.texture, view.baseArrayLayer]);
        if (/reflection picture blur/.test(pipeline.descriptor.label)) blurred.push(source.texture);
      }
  };
  for (let i = 0; i < 3; i++) look(frame(scene, camera));
  assert.deepEqual([took.length, blurred.length], [3, 0]);
  for (let i = 0; i < 3; i++)
    light.reflectionProbes.push(new w.ReflectionProbe3D({ min: [-3, 0, 1 + i], max: [3, 3, 5 + i] }));
  for (let i = 0; i < 4 && blurred.length === 0; i++) look(frame(scene, camera));
  assert.deepEqual(
    took.slice(0, 6).map(([, layer]) => layer),
    [0, 1, 2, 3, 4, 5]
  );
  assert.ok(
    took.slice(0, 6).every(([texture]) => texture === blurred[0]),
    'the six sides lie where the picture is made from'
  );
  // A frame that asks for no number of sides gets one.
  light.facesPerFrame = NaN;
  const before = took.length;
  look(frame(scene, camera));
  assert.equal(took.length, before + 1);
  assert.equal(renderer.info.features.indirectLight, 'active');
});

test('UNIT IL13 a picture asked for as the sun moves on waits for the light probes, but not for the sun to rest', async t => {
  const { renderer, frame, settle } = await open(t),
    { scene, camera, light, sun } = stage(),
    [probe] = light.reflectionProbes,
    rounds = Math.ceil(light.probeCount / 7);
  assert.ok(rounds >= 5);
  settle(scene, camera);
  light.probesPerFrame = 7;
  // The sun jumps and the picture is asked for at once.
  sun.setPosition(-3, 1, 2).lookAt(0, 0, 0);
  probe.touch();
  let waited = 0;
  while (sides(frame(scene, camera)).length === 0) waited++;
  assert.ok(waited >= rounds, `${waited} of ${rounds} frames`);
  settle(scene, camera);
  // It never stands still.
  let hour = 0;
  const shine = () => sun.setPosition(-3 + (hour += 0.1), 1, 2).lookAt(0, 0, 0);
  shine();
  probe.touch();
  waited = 0;
  while (sides(frame(scene, camera)).length === 0) {
    shine();
    assert.ok(++waited < rounds + 4);
  }
  assert.ok(waited >= rounds, `${waited} of ${rounds} frames`);
  assert.equal(renderer.info.features.indirectLight, 'active');
});

test('UNIT IL14 screen reflections take back what the probes let a surface show, not the open sky', async t => {
  const { recording, renderer, frame, settle } = await open(t, { antialias: false }),
    { scene, camera, light } = stage(),
    resolve = ({ draws }) =>
      draws.filter(draw => draw.pipeline.code?.includes('sampler;') && draw.pipeline.code.includes('var reflections')),
    surface = ({ draws }) => draws.find(draw => usesProbes(draw) && draw.groups.length > 1);
  Object.assign(renderer.postProcess, { enabled: true, bloom: false, reflections: webgpu.createScreenReflections3D() });
  await renderer.preparePipelines(scene, camera);
  assert.equal(frame(scene, camera).pipelines.length, 0, 'made ahead');
  settle(scene, camera);
  const drawn = frame(scene, camera),
    [lit, ...more] = resolve(drawn);
  assert.ok(lit && more.length === 0);
  assert.match(lit.pipeline.code, /probePictures[(]place, normal, ray, surface[.]b, probeReflection[(]probesAround/);
  // It reads the probes and the pictures the surfaces were drawn with.
  assert.equal(recording.bound(lit, 0, 8), recording.bound(surface(drawn), 0, 10));
  assert.equal(recording.bound(lit, 0, 9), recording.bound(surface(drawn), 0, 11));
  const { probeGrid } = FRAME_EXT_OFFSETS_3D,
    grid = () => [...new Float32Array(recording.bound(lit, 0, 7).data).subarray(probeGrid, probeGrid + 2)];
  assert.deepEqual(grid(), [1, 1]);
  // Switched off, the same program counts none of them.
  light.enabled = false;
  const off = frame(scene, camera);
  assert.deepEqual([off.pipelines.length, resolve(off)[0].pipeline === lit.pipeline, grid()], [0, true, [0, 0]]);
  scene.indirectLight = undefined;
  assert.ok(!usesProbes(resolve(frame(scene, camera))[0]));
});

test('UNIT IL15 each volume has its own light and cells on the card, however many probes it holds', async t => {
  const { recording, frame } = await open(t),
    { scene, camera, light, sun, box } = stage({ probes: 0, volumes: 2 }),
    large = new w.LightProbeVolume3D({ min: [-3, 0, -3], max: [3, 2, 3], spacing: 0.5 });
  // Probes in the middle of this block see nothing: they borrow their light.
  box([-1.2, 0, -1.2], [1.2, 1.6, 1.2]);
  w.startLightProbeBake3D(large, scene, { rays: 32 }).finish();
  assert.ok(large.probeCount > 1024 && large.records.includes(-1));
  light.volumes.splice(1, 0, large);
  const holds = () => {
    const [draw] = onCanvas(frame(scene, camera), recording);
    let start = RECORDS;
    for (const volume of light.volumes) {
      assertHeld(recording, draw, volume, start);
      start += volume.probeCount * PROBE_WORDS;
    }
    assert.equal(recording.bound(draw, 0, 10).data.byteLength, start * 4);
  };
  holds();
  // A slice of each frame's own reaches over the ends of volumes and over more probes than are packed at a time.
  light.probesPerFrame = 1100;
  sun.setPosition(-3, 1, 2).lookAt(0, 0, 0);
  for (let i = 0; i < 4; i++) holds();
  // Fewer volumes than there is room for: the others move up.
  light.volumes.shift();
  const [draw] = onCanvas(frame(scene, camera), recording);
  assertHeld(recording, draw, large);
  assertHeld(recording, draw, light.volumes[1], RECORDS + large.probeCount * PROBE_WORDS);
});

test('a saved scene says that it leaves its indirect light out', () => {
  const { scene } = stage();
  assert.deepEqual(w.serializeScene3D(scene).skipped, ['indirectLight']);
});

test('UNIT a captured cube holds the light itself, without the exposure of the view, on WebGPU', async t => {
  const { recording, renderer } = await open(t, { exposure: 4 }),
    { scene } = stage();
  scene.indirectLight = undefined;
  scene.background = new w.CubeTexture3D(
    Array.from({ length: 6 }, () => ({ width: 1, height: 1, data: new Uint8Array([128, 128, 128, 255]) }))
  );
  // This device reads nothing back, so the capture ends after its first side.
  await assert.rejects(webgpu.captureCubeTexture3D(renderer, scene, [0, 1, 0], { size: 4 }));
  // The sky's block: a matrix, then its intensity, whether light stays linear, the exposure and the tone curve.
  const skies = recording.take().writes.filter(({ data }) => data?.byteLength === 80);
  assert.equal(skies.length, 1);
  const [{ data }] = skies;
  assert.equal(new Float32Array(data)[18], 1);
  assert.equal(renderer.exposure, 4);
});
