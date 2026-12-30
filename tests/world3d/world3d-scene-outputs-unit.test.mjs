// SPDX-License-Identifier: Apache-2.0
// UNIT: the normals, roughness and movement that the WebGPU scene pass of a post-processed frame can write beside its
// color, asked for by post passes that read them. The one private module is the registry of the engine's own effects,
// which move where in a pixel the scene is sampled. The device is a stand-in that keeps what it is asked; what the
// shaders compute needs a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';
import { POST_EFFECTS_3D } from '../../packages/engine/dist/web/world3d/postEffects3D.js';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';

const NORMAL = 1,
  MOVEMENT = 2;
async function open(t) {
  const recording = recordingDevice(t),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device }),
    scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  t.after(() => renderer.dispose());
  camera.setPosition(0, 0, 8);
  camera.lookAt(0, 0, 0);
  renderer.postProcess.enabled = true;
  renderer.postProcess.bloom = false;
  const add = (material, geometry = w.createBoxGeometry3D()) => {
    const mesh = new w.Mesh3D(geometry, material);
    scene.addChild(mesh);
    return mesh;
  };
  /** Draw a frame; give its scene pass, the draws in it by mesh name of their pipelines, and everything else. */
  const frame = target => {
    recording.take();
    renderer.render(scene, camera, target);
    const seen = recording.take(),
      pass = seen.passes.find(
        ({ colors, descriptor }) =>
          colors[0]?.view.texture.format === 'rgba16float' && descriptor.depthStencilAttachment
      );
    return { ...seen, pass, targets: pass?.draws.map(draw => draw.pipeline.descriptor.fragment.targets) };
  };
  /** Put a pass into the list that reads these, or none. */
  const ask = outputs => {
    const reads = ['normal', 'velocity'].filter((_, bit) => outputs & (1 << bit));
    renderer.postProcess.passes = outputs
      ? [webgpu.createPostPass3D({ key: 'reader' + outputs, stage: 'scene', reads, wgsl: READER })]
      : [];
  };
  return { recording, renderer, scene, camera, add, frame, ask };
}
const READER = 'fn postPass(color: vec3f, uv: vec2f) -> vec3f { return color; }';
const shape = targets =>
  targets.slice(1).map(target => target && target.format + (target.writeMask === 0 ? ' kept' : ''));

test('UNIT OX01 a pass has the attachments asked for, and the one it always had when none is', async t => {
  const { recording, renderer, add, frame, ask } = await open(t);
  add(w.createStandardMaterial3D({}));
  const attachments = ({ pass }) =>
    pass.colors.map(at => at && [at.view.texture.format, at.loadOp, at.clearValue && Object.values(at.clearValue)]);
  const color = attachments(frame())[0];
  assert.equal(attachments(frame()).length, 1);
  ask(NORMAL | MOVEMENT);
  const both = frame();
  assert.deepEqual(attachments(both), [
    color,
    ['rgb10a2unorm', 'clear', [0, 0, 0, 0]],
    ['rg16float', 'clear', [4, 4, 0, 0]]
  ]);
  assert.deepEqual(shape(both.targets[0]), ['rgb10a2unorm', 'rg16float']);
  const [normals, movement] = renderer.sceneTextures.map(entry => entry.texture);
  assert.deepEqual([normals.width, normals.height, movement.width, movement.height], [64, 32, 64, 32]);
  assert.deepEqual([both.pass.colors[1].view.texture, both.pass.colors[2].view.texture], [normals, movement]);
  assert.equal(frame().textures.length, 0);
  // Movement alone keeps its place, and the normals are given back.
  ask(MOVEMENT);
  const moving = frame();
  assert.deepEqual(
    attachments(moving).map(at => at && at[0]),
    ['rgba16float', null, 'rg16float']
  );
  assert.deepEqual(shape(moving.targets[0]), [null, 'rg16float']);
  assert.ok(!recording.live.has(normals) && recording.live.has(movement));
  ask(0);
  assert.equal(attachments(frame()).length, 1);
  assert.ok(!recording.live.has(movement));
});

test('UNIT OX09 a surface tells how much of its surroundings it shows, and reflections take back no more', async t => {
  const { renderer, add, frame, ask } = await open(t);
  add(w.createStandardMaterial3D({}));
  ask(NORMAL);
  const [draw] = frame().pass.draws,
    packed = /written\.surface = vec4f\([^;]*?0\.5 \+ 0\.5, (.*), \(2\.0 \+ s\.metallic\)/.exec(draw.pipeline.code)[1],
    { floor } = Math,
    clamp = (value, low, high) => Math.min(Math.max(value, low), high),
    store = Function('floor', 'clamp', 's', 'occlusion', 'material', 'return ' + packed).bind(null, floor, clamp),
    /** As the attachment keeps it, in ten bits. */
    kept = (roughness, occlusion, intensity) =>
      Math.round(store({ roughness }, occlusion, { params: { y: intensity } }) * 1023) / 1023;
  renderer.postProcess.passes = [];
  renderer.postProcess.reflections = webgpu.createScreenReflections3D();
  const resolve = frame()
      .passes.flatMap(pass => pass.draws)
      .map(({ pipeline }) => pipeline.code)
      .find(code => code.includes('let share = mix(vec3f(0.04)')),
    shown = Function(
      'surface',
      'return ' + /let drawn = environment \* f32\(u32\((.*?)\) & 15u\) \/ 15\.0;/.exec(resolve)[1]
    );
  for (const roughness of [0, 0.08, 0.31, 0.6, 1])
    for (const [occlusion, intensity, share] of [
      [1, 1, 1],
      [1, 0, 0],
      [0, 1, 0],
      [0.5, 0.8, 0.4],
      [1, 3, 1]
    ]) {
      const b = kept(roughness, occlusion, intensity);
      assert.ok(Math.abs(b - roughness) < 1 / 64, `roughness ${roughness}: ${b}`);
      assert.ok(Math.abs((floor(shown({ b })) & 15) / 15 - share) < 1 / 29, `${occlusion} × ${intensity}`);
    }
  // Both what is taken back and the colour of a metal go by the part that was drawn.
  assert.match(resolve, /scene\.rgb - drawn \* found\.a/);
  assert.match(resolve, /scene\.rgb \/ max\(drawn,/);
});

test('UNIT OX02 only the scene pass of the chain writes them', async t => {
  const { renderer, add, frame, ask } = await open(t);
  add(w.createStandardMaterial3D({}));
  ask(NORMAL | MOVEMENT);
  const target = new w.RenderTarget3D(16, 16, { format: 'rgba16f' });
  renderer.postProcess.enabled = false;
  for (const { colors } of [...frame().passes, ...frame(target).passes]) assert.ok(colors.length <= 1);
});

test('UNIT OX03 a surface seen through leaves what lies behind it, and one without a value wipes it out', async t => {
  const { renderer, scene, add, frame, ask } = await open(t);
  ask(NORMAL | MOVEMENT);
  const written = make => {
    const mesh = make(),
      // Water is drawn into the same attachments once more, after what lies behind it was copied.
      draws = frame()
        .passes.filter(({ colors }) => colors.length === 3)
        .flatMap(pass => pass.draws);
    mesh.parent.removeChild(mesh);
    assert.equal(draws.length, 1);
    return [shape(draws[0].pipeline.descriptor.fragment.targets), draws[0].pipeline.code];
  };
  const [lit] = written(() => add(w.createStandardMaterial3D({})));
  assert.deepEqual(lit, ['rgb10a2unorm', 'rg16float']);
  const smoke = w.createStandardMaterial3D({});
  smoke.alphaMode = 'blend';
  smoke.depthWrite = false;
  const [seen, code] = written(() => add(smoke));
  assert.deepEqual(seen, ['rgb10a2unorm kept', 'rg16float kept']);
  assert.doesNotMatch(code, /SceneOutput/);
  // One that puts its own depth there leaves no normal of another place with it, but the movement of what is seen.
  smoke.depthWrite = true;
  for (const make of [() => add(smoke), () => scene.addChild(w.createWater3D({ width: 6, height: 4 }))]) {
    const [through, throughCode] = written(make);
    assert.deepEqual(through, ['rgb10a2unorm', 'rg16float kept']);
    assert.match(throughCode, /written\.surface = vec4f\(0\.0\);\n\s+return written;/);
  }
  // An unlit surface is opaque: its normal is no normal, and no other's.
  const [flat, flatCode] = written(() => add(w.createUnlitMaterial3D({})));
  assert.deepEqual(flat, ['rgb10a2unorm', 'rg16float']);
  assert.match(flatCode, /written\.surface = vec4f\(0\.0\);/);
  // What turns to the camera in its shader has no last place the renderer knows.
  const turning = w.createStandardMaterial3D({});
  turning.billboard = true;
  const [, unknown] = written(() => add(turning));
  assert.match(unknown, /written\.velocity = vec2f\(4\.0\);\n\s+return written;/);
  assert.match(unknown, /written\.surface = vec4f\(folded/);
  // Instances were where their last matrices put them.
  const many = new w.InstancedMesh3D(w.createBoxGeometry3D(), w.createStandardMaterial3D({}), 2);
  many.count = 2;
  const [, placed] = written(() => {
    const scene = add(w.createUnlitMaterial3D({})).parent;
    scene.removeChild(scene.children.at(-1));
    return (scene.addChild(many), many);
  });
  assert.match(placed, /previousData\[/);
  assert.match(placed, /written\.velocity = clamp/);
});

test('UNIT OX04 a mesh is drawn with the matrix that placed it in the last frame', async t => {
  const { recording, renderer, add, frame, ask } = await open(t),
    mesh = add(w.createStandardMaterial3D({}));
  ask(MOVEMENT);
  /** The x of the matrices at float 0 and 28 of the draw's object block. */
  const places = () => {
    const { pass } = frame(),
      [draw] = pass.draws,
      { buffer } = draw.groups[2].entries[0].resource;
    const floats = new Float32Array(buffer.data, draw.groups[2].offsets[0], 64);
    return [floats[12], floats[28 + 12]];
  };
  assert.deepEqual(places(), [0, 0]);
  mesh.setPosition(1, 0, 0);
  assert.deepEqual(places(), [1, 0]);
  assert.deepEqual(places(), [1, 1]);
  // One that was not drawn in the last frame has not moved to where it appears.
  mesh.visible = false;
  recording.take();
  renderer.render(mesh.parent, w.createPerspectiveCamera3D({}));
  frame();
  mesh.setPosition(3, 0, 0);
  mesh.visible = true;
  assert.deepEqual(places(), [3, 3]);
});

test('UNIT OX05 equal meshes are still drawn together, but one that moved is drawn alone', async t => {
  const { renderer, add, frame, ask } = await open(t),
    material = w.createStandardMaterial3D({}),
    geometry = w.createBoxGeometry3D();
  const crates = Array.from({ length: 12 }, (_, i) => {
    const mesh = add(material, geometry);
    mesh.setPosition(i * 0.5 - 3, 0, 0);
    return mesh;
  });
  const drawn = () =>
    frame()
      .pass.draws.map(draw => draw.instances)
      .sort((a, b) => a - b);
  assert.deepEqual(drawn(), [12]);
  ask(MOVEMENT);
  assert.deepEqual(drawn(), [12]);
  crates[4].setPosition(0, 1, 0);
  assert.deepEqual(drawn(), [1, 11]);
  assert.deepEqual(drawn(), [12]);
  // Nobody asks how they moved, so they stay together.
  ask(NORMAL);
  crates[4].setPosition(0, 0, 0);
  assert.deepEqual(drawn(), [12]);
});

test('UNIT OX06 multisampling gives way, and the report says so', async t => {
  const { renderer, add, frame, ask } = await open(t);
  add(w.createStandardMaterial3D({}));
  renderer.postProcess.msaa = true;
  assert.equal(frame().pass.draws[0].pipeline.descriptor.multisample.count, 4);
  assert.deepEqual(renderer.info.features, {});
  ask(NORMAL);
  assert.equal(frame().pass.draws[0].pipeline.descriptor.multisample.count, 1);
  assert.deepEqual(renderer.info.features, { 'pass:reader1': 'active', msaa: 'unavailable' });
  assert.equal(renderer.info.postSamples, 1);
  ask(0);
  frame();
  assert.deepEqual(renderer.info.features, {});
});

test('UNIT OX07 jitter moves the picture and not the shadows', async t => {
  const jitter = [0, 0];
  POST_EFFECTS_3D.push(() => ({
    key: 'mover',
    stage: 'scene',
    order: 0,
    active: () => true,
    needs: () => 0,
    prepare: frame => {
      assert.deepEqual([...frame.jitter], [0, 0], 'each frame starts in the middle of the pixel');
      frame.jitter.set(jitter);
    },
    record() {},
    forgetDevice() {},
    dispose() {}
  }));
  t.after(() => POST_EFFECTS_3D.pop());
  const { renderer, scene, add, frame } = await open(t),
    sun = w.createDirectionalLight3D({ intensity: 1, castShadow: true });
  sun.setPosition(1, 3, 2);
  sun.lookAt(0, 0, 0);
  scene.addChild(sun);
  add(w.createStandardMaterial3D({})).castShadow = true;
  const matrices = () => {
    const { passes } = frame(),
      of = pass => {
        const { buffer, offset = 0 } = pass.draws[0].groups[0].entries[0].resource;
        return [...new Float32Array(buffer.data, offset, 16)];
      };
    return [
      of(passes.find(pass => pass.colors[0]?.view.texture.format === 'rgba16float' && pass.draws.length)),
      of(passes.find(pass => pass.colors.length === 0 && pass.draws.length))
    ];
  };
  const [still, shadow] = matrices();
  jitter[0] = 0.25;
  jitter[1] = -0.5;
  const [moved, sameShadow] = matrices();
  assert.deepEqual(sameShadow, shadow);
  // Every clip x gains a quarter of w, every y loses half of it.
  for (let column = 0; column < 4; column++) {
    const [x, y, z, last] = [0, 1, 2, 3].map(row => column * 4 + row);
    assert.ok(Math.abs(moved[x] - still[x] - 0.25 * still[last]) < 1e-6);
    assert.ok(Math.abs(moved[y] - still[y] + 0.5 * still[last]) < 1e-6);
    assert.deepEqual([moved[z], moved[last]], [still[z], still[last]]);
  }
});

test('UNIT OX08 pipelines made ahead are those of the pass with its attachments', async t => {
  const { recording, renderer, scene, camera, add, frame, ask } = await open(t),
    smoke = w.createStandardMaterial3D({});
  smoke.alphaMode = 'blend';
  add(w.createStandardMaterial3D({}));
  add(w.createUnlitMaterial3D({}));
  add(smoke);
  renderer.postProcess.msaa = true;
  frame();
  for (const outputs of [NORMAL, MOVEMENT, NORMAL | MOVEMENT]) {
    ask(outputs);
    recording.take();
    assert.equal(await renderer.preparePipelines(scene, camera), true);
    const made = recording.take().pipelines.filter(({ descriptor }) => !descriptor.label.startsWith('post/'));
    assert.equal(made.length, 3);
    assert.ok(made.every(({ descriptor }) => (descriptor.multisample?.count ?? 1) === 1));
    assert.deepEqual(frame().pipelines, []);
  }
});
