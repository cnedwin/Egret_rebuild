// SPDX-License-Identifier: Apache-2.0
// Temporal anti-aliasing of World3D. First the rulers that judge a picture gathered from many frames: what they count
// as flicker, as a trail and as lost detail. Then what the engine asks of a device for it: the shift of the camera, the
// history, and the last frame's places of everything that moves. The device is a stand-in that keeps what it is given;
// what the shaders make of it needs a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as w from '@egret/engine/world3d';
import { createTemporalAA3D, createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { boxScene, glRecorder } from '../fixtures/world3d-post-recording.mjs';
import { compareFrames, createFlickerRuler, createTrailRuler } from '../../examples/open-world/kit/steadiness.mjs';

const WIDTH = 16,
  HEIGHT = 8;
/** A grey picture from a brightness for each pixel. */
const picture = level => {
  const out = new Uint8Array(WIDTH * HEIGHT * 4);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    out.fill(level(i % WIDTH, Math.floor(i / WIDTH)), i * 4, i * 4 + 3);
    out[i * 4 + 3] = 255;
  }
  return out;
};
const near = (value, wanted, message) => assert.ok(Math.abs(value - wanted) < 0.01, `${message}: ${value}`);

test('TA01 flicker is the change between frames that the reference does not have', () => {
  const still = createFlickerRuler(WIDTH, HEIGHT);
  for (const level of [100, 110, 100]) still.add(picture(x => (x < 8 ? level : 100)));
  near(still.result().mean, 5, 'half the pixels change by 10');
  near(still.result().worst, 10, 'the worst pixel');
  assert.equal(still.result().pairs, 2);

  const moving = createFlickerRuler(WIDTH, HEIGHT);
  for (const level of [100, 140, 90])
    moving.add(
      picture(() => level + 5),
      picture(() => level)
    );
  near(moving.result().mean, 0, 'a scene that changes as it should is steady');
});

test('TA02 flicker of squares leaves out what only moves within one', () => {
  const pixels = createFlickerRuler(WIDTH, HEIGHT),
    squares = createFlickerRuler(WIDTH, HEIGHT, 4);
  for (const at of [0, 1, 2]) {
    const line = picture(x => (x % 4 === at ? 200 : 100));
    pixels.add(line);
    squares.add(line);
  }
  assert.ok(pixels.result().mean > 40);
  near(squares.result().mean, 0, 'the line stays in its square');
  assert.equal(squares.result().each.length, 8);
});

test('TA03 a trail is what is wrong where the moving thing has just been', () => {
  const empty = picture(() => 100),
    thing = at => picture(x => (x === at ? 220 : 100)),
    clean = createTrailRuler(WIDTH, HEIGHT, empty, 3),
    dirty = createTrailRuler(WIDTH, HEIGHT, empty, 3);
  for (let at = 0; at < 8; at++) {
    clean.add(thing(at), thing(at));
    // One frame later a third of the thing is still seen, and something far away is wrong too, which is no trail.
    dirty.add(
      picture(x => (x === at ? 220 : x === at - 1 ? 140 : x === 15 ? 0 : 100)),
      thing(at)
    );
  }
  near(clean.result().mean, 0, 'no trail');
  assert.ok(clean.result().pixels > 0);
  const { byAge, mean } = dirty.result();
  near(byAge[0], 40, 'one frame after');
  near(byAge[1], 0, 'two frames after');
  assert.ok(mean > 10 && mean < 20, String(mean));

  // The thing's soft rim shows a little of it still: whatever is wrong there is not a trail.
  const rim = createTrailRuler(WIDTH, HEIGHT, empty, 1);
  for (let at = 0; at < 8; at++)
    rim.add(
      picture(x => (x === at ? 220 : x === at - 1 ? 160 : 100)),
      picture(x => (x === at ? 220 : x === at - 1 ? 103 : 100))
    );
  assert.equal(rim.result().mean, 0);
});

test('TA04 comparing frames tells blur from noise', () => {
  const sharp = picture(x => (x % 2 ? 150 : 100)),
    soft = picture(x => (x % 2 ? 135 : 115)),
    same = compareFrames(sharp, sharp, WIDTH, HEIGHT);
  near(same.error, 0, 'equal');
  near(same.detail, 1, 'all detail');
  const blurred = compareFrames(soft, sharp, WIDTH, HEIGHT);
  near(blurred.error, 15, 'error');
  near(blurred.detail, 0.4, '20 of 50 steps of contrast are left');
  const half = compareFrames(
    picture((x, y) => (y < 4 ? 0 : x % 2 ? 150 : 100)),
    sharp,
    WIDTH,
    HEIGHT,
    (x, y) => y >= 4
  );
  near(half.error, 0, 'only the masked pixels count');
});

// ---- the engine's side: what a renderer asks of its device ----------------------------------------------------------

async function open(t, { width = 120, height = 60, ...options } = {}) {
  const recording = recordingDevice(t, { width, height }),
    renderer = await createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device, ...options }),
    scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 }),
    temporal = createTemporalAA3D(),
    { postProcess } = renderer;
  t.after(() => renderer.dispose());
  camera.setPosition(0, 0, 8).lookAt(0, 0, 0);
  Object.assign(postProcess, { enabled: true, bloom: false, fxaa: false, temporal });
  const add = (mesh, material = w.createStandardMaterial3D({})) => {
    const made = mesh.isInstanced || mesh.skeleton ? mesh : new w.Mesh3D(mesh, material);
    scene.addChild(made);
    return made;
  };
  /** Draw one frame and give what it asked for: the scene pass, and the numbers and views of the resolve pass. */
  const frame = (target, from = camera, what = scene) => {
    recording.take();
    renderer.render(what, from, target);
    const seen = recording.take(),
      labels = seen.passes.map(pass => pass.draws[0]?.pipeline.descriptor.label ?? ''),
      resolve = seen.passes[labels.findIndex(label => label.startsWith('post/temporal/resolve'))],
      pass = seen.passes.find(
        ({ colors, descriptor }) =>
          colors[0]?.view.texture.format === 'rgba16float' && descriptor.depthStencilAttachment
      ),
      params = resolve && new Float32Array(recording.bound(resolve.draws[0], 0, 0).data.slice(0), 0, 44);
    return { ...seen, labels, resolve, pass, params };
  };
  return { recording, renderer, postProcess, temporal, scene, camera, add, frame };
}
/** The numbers the last frame's data holds where a draw is told to look, `count` of them; none when it is told 0. */
const lastFrame = (recording, draw, count) => {
  const { buffer } = draw.groups[2].entries[0].resource,
    ints = new Int32Array(buffer.data, draw.groups[2].offsets[0], 64),
    at = ints[47];
  return at === 0 ? undefined : [...new Float32Array(recording.bound(draw, 0, 12).data, at * 16, count)];
};
const moved = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

test('TA05 createTemporalAA3D checks its numbers, and the setting takes nothing else', async t => {
  assert.equal(createTemporalAA3D().sharpness, 0.5);
  assert.equal(createTemporalAA3D({ sharpness: 0 }).sharpness, 0);
  for (const sharpness of [-0.1, 1.1, Number.NaN, '1x', '1', null])
    assert.throws(() => createTemporalAA3D({ sharpness }), { code: 'WORLD3D_INPUT_INVALID', message: /from 0 to 1/ });
  const { postProcess, frame, add } = await open(t);
  add(w.createBoxGeometry3D());
  postProcess.temporal = { enabled: true, sharpness: 1 };
  assert.throws(() => frame(), { code: 'WORLD3D_INPUT_INVALID', message: /createTemporalAA3D/ });
});

test('TA06 the camera is shifted within a pixel, round after round and evenly to all sides, and the shadows are not', async t => {
  const { renderer, postProcess, camera, add, frame, recording } = await open(t);
  add(w.createBoxGeometry3D());
  const round = count => {
    const shifts = [];
    for (let i = 0; i < count; i++) {
      const { params, pass } = frame(),
        block = new Float32Array(recording.bound(pass.draws[0], 0, 0).data);
      // Clip space is two wide, and a point w away from the eye is shifted w times as far.
      const [x, y] = [block[8] - camera.viewProjectionMatrix[8], block[9] - camera.viewProjectionMatrix[9]];
      shifts.push([params[28], params[29]]);
      assert.ok(Math.abs(Math.abs(params[28]) * 2 - Math.abs(x) * params[20]) < 1e-3, `${x} for ${params[28]}`);
      assert.ok(Math.abs(Math.abs(params[29]) * 2 - Math.abs(y) * params[21]) < 1e-3, `${y} for ${params[29]}`);
    }
    return shifts;
  };
  for (const [scale, phases] of [
    [1, 8],
    [0.5, 32]
  ]) {
    postProcess.renderScale = scale;
    const shifts = round(phases);
    assert.deepEqual(round(phases), shifts, 'the round repeats');
    assert.equal(new Set(shifts.map(String)).size, phases);
    for (const axis of [0, 1]) {
      assert.ok(Math.abs(shifts.reduce((sum, shift) => sum + shift[axis], 0)) < 1e-5);
      assert.ok(shifts.every(shift => Math.abs(shift[axis]) <= 0.5));
    }
  }
  assert.deepEqual({ ...renderer.info.features }, { temporal: 'active', renderScale: 'active' });
});

test('TA07 the history has the size of the output, whatever that of the scene is, and goes when it is turned off', async t => {
  const { recording, renderer, postProcess, temporal, add, frame } = await open(t);
  add(w.createBoxGeometry3D());
  const size = ({ width, height }) => [width, height];
  postProcess.temporal = undefined;
  frame();
  frame();
  const before = new Set(recording.live);
  postProcess.temporal = temporal;
  postProcess.renderScale = 0.5;
  const first = frame();
  assert.deepEqual(size(first.pass.colors[0].view.texture), [60, 30]);
  assert.deepEqual(
    first.resolve.colors.map(({ view }) => [view.texture.format, ...size(view.texture)]),
    [
      ['rgba16float', 120, 60],
      ['rg32uint', 120, 60]
    ]
  );
  assert.equal(first.params[30], 0, 'nothing was gathered before the first frame');
  assert.equal(frame().params[30], 1);
  // Another drawn size goes on with what was gathered, at the output's size.
  const history = first.resolve.colors.map(({ view }) => view.texture);
  postProcess.renderScale = 0.75;
  const other = frame();
  assert.equal(other.params[30], 1);
  assert.deepEqual(
    [...other.params.slice(20, 28)].map(value => +value.toFixed(4)),
    [90, 45, 0.0111, 0.0222, 120, 60, 0.0083, 0.0167]
  );
  assert.ok(history.every(texture => recording.live.has(texture)));
  // A canvas of another size starts anew and gives the old textures back.
  Object.assign(recording.canvas, { width: 200, height: 100 });
  Object.assign(recording.current, { width: 200, height: 100 });
  const resized = frame();
  assert.equal(resized.params[30], 0);
  assert.deepEqual(size(resized.resolve.colors[0].view.texture), [200, 100]);
  assert.ok(history.every(texture => !recording.live.has(texture)));
  Object.assign(recording.canvas, { width: 120, height: 60 });
  Object.assign(recording.current, { width: 120, height: 60 });
  postProcess.temporal = undefined;
  postProcess.renderScale = 1;
  for (let i = 0; i < 130; i++) frame();
  const left = [...recording.live].filter(item => item.kind === 'texture' && !before.has(item));
  assert.deepEqual(
    left.map(item => `${item.format} ${size(item)}`).filter(name => /uint|rg16float/.test(name)),
    []
  );
  assert.deepEqual(renderer.info.features, {});
});

test('TA08 a reset forgets the frames of every view, once', async t => {
  const { temporal, postProcess, add, frame } = await open(t),
    other = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  other.setPosition(3, 0, 8);
  add(w.createBoxGeometry3D());
  const target = new w.RenderTarget3D(32, 16);
  const known = () => [frame().params[30], frame(undefined, other).params[30]];
  assert.deepEqual(known(), [0, 0]);
  assert.deepEqual(known(), [1, 1]);
  temporal.reset();
  assert.equal(temporal.resets, 1);
  assert.deepEqual(known(), [0, 0]);
  assert.deepEqual(known(), [1, 1]);
  // A cut on another settings object can have the same count as the last one.
  const replacement = createTemporalAA3D();
  replacement.reset();
  assert.equal(replacement.resets, temporal.resets);
  postProcess.temporal = replacement;
  assert.deepEqual(known(), [0, 0]);
  assert.deepEqual(known(), [1, 1]);
  // A target has a picture of its own, of its own size.
  const [first, second] = [frame(target), frame(target)];
  assert.deepEqual([first.params[30], second.params[30]], [0, 1]);
  assert.deepEqual([...second.params.slice(24, 26)], [32, 16]);
  assert.equal(frame().params[30], 1);
  target.dispose();
});

test('TA09 a camera that moves is followed back to where each pixel was', async t => {
  const { camera, add, frame } = await open(t);
  add(w.createBoxGeometry3D());
  frame();
  const before = Array.from(camera.viewProjectionMatrix);
  assert.deepEqual([...frame().params.slice(0, 16)], moved(0, 0, 0), 'at rest');
  camera.setPosition(0.5, 0.2, 7);
  const { params } = frame(),
    now = camera.viewProjectionMatrix,
    clip = (m, p) =>
      [0, 1, 2, 3].map(row => m[row] * p[0] + m[4 + row] * p[1] + m[8 + row] * p[2] + m[12 + row] * p[3]);
  const point = [0.4, -0.3, 0.5, 1],
    there = clip(params, clip(now, point)),
    then = clip(before, point);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(there[i] / there[3] - then[i] / then[3]) < 1e-3);
});

/** A strip on two bones, with as many morph targets as asked for. */
function rig(morphs = 0) {
  const geometry = w.createPlaneGeometry3D({ width: 1, height: 2, heightSegments: 4 }),
    count = geometry.vertexCount;
  geometry.setAttribute(
    'joints',
    new w.Attribute3D(
      Uint16Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? (i >> 2) % 2 : 0)),
      4
    )
  );
  geometry.setAttribute(
    'weights',
    new w.Attribute3D(
      Float32Array.from({ length: count * 4 }, (_, i) => +(i % 4 === 0)),
      4
    )
  );
  if (morphs)
    geometry.setMorphTargets(
      Array.from({ length: morphs }, (_, i) => ({ name: 'm' + i, position: new Float32Array(count * 3).fill(0.1) }))
    );
  const mesh = new w.Mesh3D(geometry, w.createStandardMaterial3D({})),
    bones = ['root', 'tip'].map(name => Object.assign(new w.Bone3D(), { name }));
  mesh.addChild(bones[0]);
  bones[0].addChild(bones[1]);
  mesh.updateWorldMatrices();
  mesh.bind(new w.Skeleton3D(bones));
  return { mesh, bones, geometry };
}

test('TA10 a skinned mesh is told the bones of the last frame', async t => {
  const { recording, add, frame } = await open(t),
    { mesh, bones } = rig();
  add(mesh);
  const places = () => {
    const [draw] = frame().pass.draws,
      numbers = lastFrame(recording, draw, 32);
    return numbers && [numbers[12], numbers[28]];
  };
  assert.equal(places(), undefined, 'the first frame has none before it');
  bones[1].setPosition(0.5, 0, 0);
  assert.deepEqual(places(), [0, 0]);
  bones[0].setPosition(0.25, 0, 0);
  assert.deepEqual(places(), [0, 0.5]);
  assert.deepEqual(places(), [0.25, 0.75]);
});

test('TA11 instances that change are told their last matrices, and those that never did cost nothing', async t => {
  const { recording, add, frame } = await open(t),
    many = new w.InstancedMesh3D(w.createBoxGeometry3D(), w.createStandardMaterial3D({}), 3);
  many.count = 3;
  for (let i = 0; i < 3; i++) many.setMatrixAt(i, moved(i, 0, 0));
  add(many);
  let lastVisible = true;
  const places = () => {
    const [draw] = frame().pass.draws,
      numbers = lastFrame(recording, draw, 48);
    return numbers && [numbers[13], numbers[29], numbers[45]];
  };
  assert.equal(places(), undefined);
  const resting = frame();
  assert.equal(recording.bound(resting.pass.draws[0], 0, 12).size, 4096);
  // The frame that changes them for the first time has nothing to look back at yet.
  many.setMatrixAt(1, moved(1, 0.5, 0));
  assert.equal(places(), undefined);
  many.setMatrixAt(1, moved(1, 0.75, 0));
  assert.deepEqual(places(), [0, 0.5, 0]);
  assert.equal(places(), undefined, 'nothing moved since');
  many.setMatrixAt(2, moved(2, 2, 0));
  assert.deepEqual(places(), [0, 0.75, 0]);
  // Those that were out of sight have not moved to where they appear, though others move all the while.
  const others = new w.InstancedMesh3D(w.createBoxGeometry3D(), w.createStandardMaterial3D({}), 8);
  others.count = 8;
  add(others);
  for (const visible of [true, true, false, true]) {
    many.visible = visible;
    many.setMatrixAt(2, moved(2, 5, 0));
    others.setMatrixAt(0, moved(0, 1, 0));
    const draw = frame().pass.draws.find(({ instances }) => instances === 3);
    if (visible) assert.equal(lastFrame(recording, draw, 48) === undefined, !lastVisible);
    lastVisible = visible;
  }
});

test('TA12 morph weights of the last frame are kept by target, as many as there were', async t => {
  const { recording, add, frame } = await open(t),
    geometry = w.createBoxGeometry3D();
  geometry.setMorphTargets(
    Array.from({ length: 12 }, () => ({ position: new Float32Array(geometry.vertexCount * 3).fill(0.1) }))
  );
  const mesh = add(geometry);
  mesh.syncMorphWeights();
  const list = () => {
    const [draw] = frame().pass.draws,
      numbers = lastFrame(recording, draw, 4 + 32);
    if (!numbers) return undefined;
    return Object.fromEntries(
      Array.from({ length: numbers[0] }, (_, i) => [numbers[4 + i * 2], +numbers[5 + i * 2].toFixed(3)])
    );
  };
  mesh.morphWeights[3] = 0.5;
  list();
  mesh.morphWeights[3] = 0;
  mesh.morphWeights[7] = 0.25;
  mesh.morphWeights[11] = 0.125;
  assert.deepEqual(list(), { 3: 0.5 });
  mesh.morphWeights.fill(0);
  assert.deepEqual(list(), { 7: 0.25, 11: 0.125 });
  assert.deepEqual(list() ?? {}, {});
});

test('TA13 a vertex hook runs again with the numbers and the time of the last frame', async t => {
  const { recording, scene, add, frame } = await open(t),
    material = w.createStandardMaterial3D({});
  material.shader = w.createCustomShader3D({
    key: 'sway',
    uniforms: [0.25],
    wgslVertex:
      'fn customVertex(world: vec3f, position: vec3f, normal: vec3f, uv: vec2f, color: vec4f) -> vec3f { return world + vec3f(material.custom[0].x); }'
  });
  add(w.createBoxGeometry3D(), material);
  scene.time = 1;
  const before = () => {
    const [draw] = frame().pass.draws,
      at = new Float32Array(recording.bound(draw, 1, 0).data)[27];
    return at && new Float32Array(recording.bound(draw, 0, 12).data)[at * 4];
  };
  assert.equal(before(), 0);
  material.shader.uniforms[0] = 0.75;
  assert.equal(before(), 0.25);
  material.shader.uniforms[0] = 0.5;
  assert.equal(before(), 0.75);
  const [draw] = frame().pass.draws;
  assert.match(draw.pipeline.code, /fn customVertexBefore\(/);
  // The renderer draws what was asked for, once.
  assert.equal([...draw.pipeline.code.matchAll(/fn customVertex\(/g)].length, 1);
});

test('TA14 maps are read as sharp as the output needs while frames are gathered, and only then', async t => {
  const { recording, postProcess, temporal, add, frame } = await open(t),
    map = w.createSolidTexture3D(200, 100, 50, 255);
  add(w.createBoxGeometry3D(), w.createStandardMaterial3D({ map }));
  add(w.createBoxGeometry3D(), w.createStandardMaterial3D({ color: 0xff0000 })).setPosition(2, 0, 0);
  const levels = () => {
    const { pass } = frame();
    return [
      pass.draws.map(draw => /textureSampleBias\(/.test(draw.pipeline.code)).sort(),
      +new Float32Array(recording.bound(pass.draws[0], 0, 0).data)[43].toFixed(3)
    ];
  };
  assert.deepEqual(levels(), [[false, true], -0.5]);
  postProcess.renderScale = 0.5;
  assert.deepEqual(levels(), [[false, true], -1.5]);
  temporal.enabled = false;
  assert.deepEqual(levels(), [[false, false], 0]);
});

test('TA15 off and on again makes no program, and both ways can be prepared before', async t => {
  const { recording, renderer, postProcess, temporal, scene, camera, add, frame } = await open(t);
  add(w.createBoxGeometry3D(), w.createStandardMaterial3D({ map: w.createSolidTexture3D(200, 100, 50, 255) }));
  postProcess.temporal = undefined;
  await renderer.preparePipelines(scene, camera);
  await renderer.preparePipelines(scene, camera, undefined, { ...postProcess, temporal, renderScale: 0.67 });
  recording.take();
  const { features } = renderer.info;
  for (const on of [false, true, false, true]) {
    postProcess.temporal = on ? temporal : undefined;
    postProcess.renderScale = on ? 0.67 : 1;
    const { pipelines, labels, params } = frame();
    assert.deepEqual(
      pipelines.map(({ descriptor }) => descriptor.label),
      []
    );
    assert.equal(
      labels.some(label => label.startsWith('post/temporal/')),
      on
    );
    assert.equal(features.temporal, on ? 'active' : undefined);
    if (on) assert.equal(params[30], 0, 'what was gathered before the pause is not picked up');
  }
});

test('TA16 many frames, views and sizes keep the memory where it was', async t => {
  const { recording, renderer, postProcess, temporal, add, frame } = await open(t),
    { mesh, bones } = rig(3);
  add(mesh);
  mesh.syncMorphWeights();
  const turn = i => {
    bones[1].setPosition(i % 3, 0, 0);
    mesh.morphWeights[i % 3] = (i % 5) / 5;
  };
  for (let i = 0; i < 20; i++) turn(i), frame();
  const live = recording.live.size;
  for (let i = 0; i < 40; i++) {
    turn(i);
    const { textures, buffers, bindGroups } = frame();
    assert.deepEqual([textures.length, buffers.length], [0, 0]);
    assert.ok(i < 8 || bindGroups.length === 0, `${bindGroups.length} groups in frame ${i}`);
  }
  assert.equal(recording.live.size, live);
  // Cameras that come and go take their histories along.
  for (let i = 0; i < 5; i++) frame(undefined, w.createPerspectiveCamera3D({ aspect: 2 }));
  for (let i = 0; i < 520; i++) frame();
  assert.equal(recording.live.size, live);
  const lastBones = recording.bound(frame().pass.draws[0], 0, 12);
  for (let i = 0; i < 6; i++) {
    postProcess.temporal = i % 2 ? temporal : undefined;
    for (let n = 0; n < 130; n++) frame();
    assert.ok(!recording.live.has(lastBones), 'the last frame is kept only while something reads it');
  }
  assert.equal(recording.live.size, live);
  renderer.dispose();
  assert.equal(recording.live.size, 0);
});

test('TA17 a lost device takes the history along, and the next one starts anew', async t => {
  const { recording, renderer, add, frame } = await open(t),
    { mesh, bones } = rig();
  add(mesh);
  frame();
  bones[1].setPosition(1, 0, 0);
  const second = frame(),
    lastBones = recording.bound(second.pass.draws[0], 0, 12);
  assert.equal(second.params[30], 1);
  recording.lose();
  await recording.device.lost;
  await Promise.resolve();
  assert.equal(renderer.isDeviceLost, true);
  // Another device that writes into the same lists.
  const next = new Proxy(recording.device, { get: (own, key) => (key === 'lost' ? new Promise(() => {}) : own[key]) });
  await renderer.restoreDevice(next);
  const first = frame();
  assert.equal(first.params[30], 0);
  assert.notEqual(recording.bound(first.pass.draws[0], 0, 12), lastBones);
  assert.equal(frame().params[30], 1);
});

test('TA18 WebGL2 draws without it and says so', t => {
  const { canvas } = glRecorder({ width: 32, height: 16 }),
    renderer = createWebGL2Renderer3D({ canvas }),
    { scene, camera } = boxScene();
  t.after(() => renderer.dispose());
  Object.assign(renderer.postProcess, { enabled: true, renderScale: 0.5, temporal: createTemporalAA3D() });
  assert.equal(renderer.render(scene, camera), true);
  assert.equal(renderer.info.features.temporal, 'unavailable');
});

test('TA19 a scene without a background keeps how much of a pixel it covers', async t => {
  const { recording, renderer, scene, camera, add, frame } = await open(t);
  add(w.createBoxGeometry3D());
  const target = new w.RenderTarget3D(64, 32),
    look = () => {
      const { resolve, passes, pipelines } = frame(target),
        sharpen = passes.find(pass => /post\/temporal\/sharpen/.test(pass.draws[0]?.pipeline.descriptor.label ?? ''));
      return {
        formats: resolve.colors.map(color => color.view.texture.format),
        read: resolve.draws[0].groups[0].entries.map(entry => entry.resource.texture).slice(8),
        written: resolve.colors.map(color => color.view.texture)[2],
        reads: sharpen.draws[0].groups[0].entries.map(entry => entry.resource.texture).slice(2),
        opaque: /, 1\.0\);\n}$/.test(sharpen.draws[0].pipeline.code.trim()),
        made: pipelines.length
      };
    };
  await renderer.preparePipelines(scene, camera, target);
  const first = look(),
    second = look();
  assert.deepEqual(first.formats, ['rgba16float', 'rg32uint', 'r16float']);
  assert.deepEqual([first.opaque, first.made], [false, 0], 'the first frame finds its programs ready');
  assert.deepEqual(first.reads, [first.written], 'what covers goes on to the picture');
  assert.deepEqual(second.read, [first.written], 'and is gathered over the frames');
  scene.background = [0.1, 0.2, 0.3];
  const covered = look();
  assert.deepEqual(covered.formats, ['rgba16float', 'rg32uint']);
  assert.deepEqual([covered.opaque, covered.reads.length], [true, 0]);
  // Nobody sees through a canvas that is opaque, whatever the scene has.
  scene.background = undefined;
  assert.equal(frame().resolve.colors.length, 2);
});

test('TA20 a vertex hook is copied whatever its comments and its other names are', async t => {
  const sign = 'fn customVertex(world: vec3f, position: vec3f, normal: vec3f, uv: vec2f, color: vec4f) -> vec3f {',
    codeOf = async wgslVertex => {
      const { add, frame } = await open(t),
        material = w.createStandardMaterial3D({});
      material.shader = w.createCustomShader3D({ key: 'copied', uniforms: [0.25], wgslVertex });
      add(w.createBoxGeometry3D(), material);
      const { code } = frame().pass.draws[0].pipeline;
      return code.slice(code.indexOf(wgslVertex) + wgslVertex.length);
    },
    count = (text, pattern) => [...text.matchAll(pattern)].length;
  for (const comment of ['/* one /* two */ three */', '// from /* here', '/* a // b */', '// */'])
    assert.equal(
      count(
        await codeOf(`${comment}\n${sign} return world + material.custom[0].x; /* end */ }`),
        /\bfn customVertexBefore\(/g
      ),
      1,
      comment
    );
  const clean = await codeOf(`/* one /* two */ three */ ${sign} return world; }`);
  assert.ok(!clean.includes('three'), 'nothing of a comment within a comment is left');
  const nested = await codeOf(
    'struct Layer { custom: f32 } struct Coat { material: Layer } ' +
      sign +
      ' let c = Coat(Layer(1.0)); return world + vec3f(c . material /* keep */ . custom + material.custom[0].x); }'
  );
  assert.match(nested, /c\s*\.\s*material\s*\.\s*custom\s*\+\s*previousCustom\[0\]\.x/);
  assert.doesNotMatch(nested, /c\s*\.\s*previousCustom/);
  // Names that the copy would take are the hook's own already: it runs with this frame's numbers.
  for (const hook of [
    `fn sway(x: f32) -> f32 { return x; }\nfn swayBefore(x: f32) -> f32 { return -x; }\n${sign} return world + sway(1.0) + swayBefore(1.0); }`,
    `fn customVertexBefore(x: f32) -> f32 { return x; }\n${sign} return world + customVertexBefore(1.0); }`
  ])
    assert.equal(count(await codeOf(hook), /\bfn \w+Before\(/g), 0, hook);
});

test('TA21 a scene drawn over another without clearing is one picture with it', async t => {
  const { renderer, scene, camera, add, frame } = await open(t);
  add(w.createBoxGeometry3D());
  scene.background = [0.1, 0.2, 0.3];
  const hand = new w.Scene3D(),
    own = w.createPerspectiveCamera3D({ aspect: 2 }),
    shift = ({ params }) => [params[28], params[29]],
    kept = ({ pass }) => pass.colors.at(-1).loadOp,
    read = ({ resolve }) => resolve.draws[0].groups[0].entries[4].resource.texture,
    written = ({ resolve }) => resolve.colors[0].view.texture;
  hand.addChild(new w.Mesh3D(w.createBoxGeometry3D(), w.createStandardMaterial3D({})));
  own.setPosition(0, 0, 4).lookAt(0, 0, 0);
  // The two views begin at different times, as when the hand is only drawn now and then.
  for (let i = 0; i < 3; i++) frame();
  for (const from of [own, camera]) {
    const seen = new Set();
    let last;
    for (let i = 0; i < 8; i++) {
      camera.setPosition(i / 10, 0, 8);
      renderer.autoClear = true;
      const under = frame(),
        steps = under.params.slice(0, 16);
      renderer.autoClear = false;
      const over = frame(undefined, from, hand);
      assert.deepEqual(shift(over), shift(under), 'both are sampled at the same place');
      assert.deepEqual([kept(under), kept(over)], ['clear', 'load'], 'what stays keeps its movement');
      if (last) {
        assert.equal(read(under), written(last.under), 'each goes on from its own last picture');
        assert.equal(read(over), written(last.over));
        assert.deepEqual(over.params.slice(0, 16), steps, 'the sky goes along with the camera that saw it');
      }
      last = { under, over };
      seen.add(shift(under).join());
    }
    assert.equal(seen.size, 8, 'the next frame is sampled at another place');
  }
  // A background covers what was there, and a view that is alone goes on by itself.
  hand.background = [0, 0, 0];
  assert.equal(kept(frame(undefined, own, hand)), 'clear');
  hand.background = undefined;
  assert.notDeepEqual(shift(frame(undefined, own, hand)), shift(frame(undefined, own, hand)));
});

test('TA22 a picture behind the scene stays on the screen while the camera turns', async t => {
  const { temporal, scene, add, frame } = await open(t),
    layer = order =>
      scene.addChild(w.createScreenLayer3D({ width: 1, height: 1, data: new Uint8Array(4).fill(255) }, { order }));
  add(w.createBoxGeometry3D());
  layer('underlay');
  layer('overlay');
  const { passes, pass } = frame(),
    [under, box] = pass.draws.map(draw => draw.pipeline),
    velocity = pipeline => pipeline.descriptor.fragment.targets.at(-1);
  assert.equal(pass.draws.length, 2, 'the picture over the scene waits for the finished one');
  assert.deepEqual([velocity(under), velocity(box)], [{ format: 'rg16float' }, { format: 'rg16float' }]);
  assert.match(under.code, /frameExt\.jitter\.xy \* output\.clip\.w/, 'it is sampled where the scene is');
  assert.doesNotMatch(box.code, /frameExt\.jitter\.xy \*/);
  assert.doesNotMatch(passes.at(-1).draws[0].pipeline.code, /jitter\.xy \*/);
  temporal.enabled = false;
  assert.doesNotMatch(frame().pass?.draws[0].pipeline.code ?? '', /jitter\.xy \*/);
});

test('TA23 what is out of focus is blurred in each frame before the frames are gathered', async t => {
  const { postProcess, temporal, add, frame } = await open(t);
  add(w.createBoxGeometry3D());
  Object.assign(postProcess, { renderScale: 0.5, dof: true, dofFocus: 4, dofRange: 1, dofRadius: 8 });
  const blur = ({ passes, labels }) => {
    const at = labels.findIndex(label => label.startsWith('post/dof')),
      { width, height } = passes[at].colors[0].view.texture;
    return { at, size: [width, height] };
  };
  const gathered = frame(),
    before = blur(gathered);
  assert.deepEqual(before.size, [60, 30], 'at the size of the scene');
  assert.ok(before.at < gathered.passes.indexOf(gathered.resolve));
  temporal.enabled = false;
  assert.deepEqual(blur(frame()).size, [120, 60], 'without it as before: over the finished size');
});

test('TA24 what is taken away takes its frames along, and what only comes and goes does not', async t => {
  const { scene, add, frame } = await open(t),
    target = new w.RenderTarget3D(64, 32),
    seen = new Set();
  add(w.createBoxGeometry3D());
  for (const background of [[0.1, 0.2, 0.3], undefined]) {
    scene.background = background;
    // One line of the shader read as a function: how much of what was gathered stays. It knows things by their
    // nearness, which is one over their distance.
    const { code } = frame(target).resolve.draws[0].pipeline,
      line = /covered \*= (1\.0 - resting [^;]*);/.exec(code)?.[1],
      smoothstep = (low, high, value) => {
        const at = Math.min(1, Math.max(0, (value - low) / (high - low)));
        return at * at * (3 - 2 * at);
      },
      names = ['resting', 'thinBefore', 'slope', 'nearBefore', 'expected'],
      formula = new Function('smoothstep', ...names, `return ${line};`),
      stays = (before, now, { resting = 1, thin = 0, slope = 0 } = {}) =>
        formula(smoothstep, resting, thin, slope, 1 / before, 1 / now);
    seen.add(code);
    assert.equal(stays(4, 10), 0, 'a thing 4 m away is gone, and what lies 10 m away starts anew');
    assert.equal(stays(10, 4), 1, 'a thing that comes is left to the other tests');
    assert.equal(stays(4, 10, { thin: 1 }), 1, 'a wire this frame has missed');
    assert.equal(stays(4, 10, { resting: 0 }), 1, 'the picture moves here');
    assert.equal(stays(4, 4.4, { slope: 0.025 }), 1, 'a floor seen at a flat angle, sampled a little further off');
  }
  assert.equal(seen.size, 2, 'with a background and without one');
});
