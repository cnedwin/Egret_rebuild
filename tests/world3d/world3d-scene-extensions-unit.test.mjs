// SPDX-License-Identifier: Apache-2.0
// UNIT: how materials and the scene's capabilities take part in a WebGPU frame, and what the WebGL2 renderer says of
// those it leaves out. No public entry makes an extension yet, so the tests describe theirs with the built rendering
// helper and put capabilities into the renderer's own list; everything drawn is public. The devices are stand-ins
// that keep what they are asked.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';
import {
  createMaterialExtension3D,
  defineShaderExtension3D
} from '../../packages/engine/dist/rendering/world3d/MaterialExtension3D.js';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

let serial = 0;
const define = input =>
  defineShaderExtension3D({ key: 'unit.scene.' + serial++, wgsl: { lit: 'color *= 1.0;' }, ...input });
const SHADOWED = { depth: 'if (input.clip.x < -1.0) { discard; }' };

function stage(options = {}) {
  const scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 }),
    sun = w.createDirectionalLight3D({ intensity: 1, castShadow: true }),
    material = options.material ?? w.createStandardMaterial3D({}),
    mesh = new w.Mesh3D(w.createBoxGeometry3D(), material);
  camera.setPosition(0, 0, 5);
  camera.lookAt(0, 0, 0);
  sun.setPosition(1, 3, 2);
  sun.lookAt(0, 0, 0);
  mesh.castShadow = true;
  scene.addChild(mesh);
  scene.addChild(sun);
  scene.time = 0;
  return { scene, camera, material, mesh };
}
async function open(t) {
  const recording = recordingDevice(t),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  /** Draw a frame and give what was asked for it. */
  const frame = (scene, camera, target) => {
    recording.take();
    renderer.render(scene, camera, target);
    return recording.take();
  };
  return { recording, renderer, frame };
}
/** A capability that notes what it is asked. */
function capability(more = {}) {
  const seen = { prepared: [], disposed: 0, forgotten: 0 };
  return {
    seen,
    key: 'unit capability',
    on: true,
    extension: define({ wgsl: { surface: 's.roughness *= 1.0;' } }),
    active() {
      return this.on;
    },
    prepare(view) {
      seen.prepared.push({ main: view.main, scene: view.scene, camera: view.camera, data: view.frameExt.slice() });
    },
    forgetDevice() {
      seen.forgotten++;
    },
    dispose() {
      seen.disposed++;
    },
    ...more
  };
}
const colorDraws = draws => draws.filter(draw => draw.pass.colors.length > 0),
  depthDraws = draws => draws.filter(draw => draw.pass.colors.length === 0);

test('UNIT CX01 a material with an extension is drawn with its numbers and textures, uploaded when they change', async t => {
  const { recording, renderer, frame } = await open(t),
    { scene, camera, material } = stage(),
    program = define({
      uniforms: 8,
      textures: [
        { name: 'layers', kind: '2d-array' },
        { name: 'mask', kind: '2d' }
      ],
      wgsl: SHADOWED
    });
  material.extension = createMaterialExtension3D(program, { uniforms: [1, 2, 3], textures: { mask: undefined } });
  const { draws } = frame(scene, camera),
    [color] = colorDraws(draws),
    [shadow] = depthDraws(draws);
  assert.deepEqual(recording.bindings(color, 0).slice(-4), [9, 10, 11, 12]);
  assert.deepEqual(recording.bindings(shadow, 0), [0, 9]);
  for (const draw of [color, shadow]) {
    assert.ok(draw.pipeline.code.includes(SHADOWED.depth));
    assert.deepEqual(recording.bindings(draw, 1).slice(-4), [15, 16, 17, 20]);
    assert.deepEqual([...new Float32Array(recording.bound(draw, 1, 15).data)], [1, 2, 3, 0, 0, 0, 0, 0]);
    // What the material does not give reads white, in the shape the shader declared.
    assert.equal(recording.bound(draw, 1, 16).dimension, '2d-array');
    assert.equal(recording.bound(draw, 1, 16).texture, recording.bound(draw, 1, 17).texture);
  }
  assert.deepEqual(renderer.info.features, { [program.key]: 'active' });
  const params = recording.bound(color, 1, 15),
    written = list => list.writes.filter(write => write.buffer === params).length;
  assert.equal(written(frame(scene, camera)), 0);
  material.extension.uniforms[7] = 5;
  assert.equal(written(frame(scene, camera)), 1);
  assert.equal(new Float32Array(params.data)[7], 5);
  // Without it the material is what it was, and no word of the extension is left in the report.
  material.extension = undefined;
  const plain = frame(scene, camera);
  assert.deepEqual(recording.bindings(colorDraws(plain.draws)[0], 0), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(renderer.info.features, {});
});

test('UNIT CX02 a capability joins the draws of a view while it is active, and one that cuts pixels the shadow too', async t => {
  const { recording, renderer, frame } = await open(t),
    { scene, camera } = stage(),
    buffers = [0, 1].map(id => ({ kind: 'buffer', id, size: 64, data: new ArrayBuffer(64) })),
    lights = capability({ storage: () => buffers[0] }),
    holes = capability({ key: 'holes', on: false, extension: define({ wgsl: SHADOWED }) });
  renderer.sceneExtensions.push(lights, holes);
  let { draws } = frame(scene, camera);
  assert.ok(colorDraws(draws)[0].pipeline.code.includes('s.roughness *= 1.0;'));
  assert.deepEqual(recording.bindings(depthDraws(draws)[0], 0), [0], 'nothing of it reaches the shadow');
  assert.equal(recording.bound(colorDraws(draws)[0], 0, 10), buffers[0]);
  assert.deepEqual(renderer.info.features, { 'unit capability': 'active' });
  assert.equal(lights.seen.prepared.length, 1);
  assert.equal(lights.seen.prepared[0].main, true);
  // Another buffer from it is bound with the next frame.
  buffers.reverse();
  assert.equal(recording.bound(colorDraws(frame(scene, camera).draws)[0], 0, 10), buffers[0]);
  holes.on = true;
  ({ draws } = frame(scene, camera));
  assert.ok(depthDraws(draws)[0].pipeline.code.includes(SHADOWED.depth));
  // Back and forth makes nothing twice.
  holes.on = false;
  frame(scene, camera);
  holes.on = true;
  const again = frame(scene, camera);
  assert.equal(again.pipelines.length, 0);
  assert.equal(again.bindGroups.length, 0);
  lights.on = holes.on = false;
  ({ draws } = frame(scene, camera));
  assert.deepEqual(recording.bindings(colorDraws(draws)[0], 0), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(renderer.info.features, {});
  renderer.dispose();
  assert.deepEqual([lights.seen.disposed, holes.seen.disposed], [1, 1]);
});

test('UNIT CX03 a capability says which kinds of draws it is for, and two may not give one binding', async t => {
  const { renderer, frame } = await open(t),
    { scene, camera } = stage(),
    flat = new w.Mesh3D(w.createBoxGeometry3D(), w.createUnlitMaterial3D({}));
  scene.addChild(flat);
  const lit = capability({ applies: features => features.shading !== 'unlit' });
  renderer.sceneExtensions.push(lit);
  const codes = colorDraws(frame(scene, camera).draws).map(draw => draw.pipeline.code.includes('frameExt'));
  assert.deepEqual(codes.sort(), [false, true]);
  const storage = () => ({ kind: 'buffer', size: 64, data: new ArrayBuffer(64) });
  renderer.sceneExtensions.push(capability({ key: 'one', storage }), capability({ key: 'two', storage }));
  assert.throws(() => renderer.render(scene, camera), /"two" gives a binding another active one gives already/);
});

test('UNIT CX04 a view is told its time, its weather and what it was in the last frame', async t => {
  const { renderer, frame } = await open(t),
    { scene, camera } = stage(),
    part = capability();
  renderer.sceneExtensions.push(part);
  const last = () => part.seen.prepared.at(-1).data,
    near = (a, b) =>
      assert.ok(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-5), [...a] + ' is not ' + [...b]);
  const row = (at, count = 4) => [...last().slice(at, at + count)];
  scene.time = 10;
  scene.weather = w.createWeather3D({
    wetness: 0.5,
    snow: 0.25,
    rain: 1,
    gustiness: 0.75,
    windStrength: 4,
    windDirection: [0, 1]
  });
  frame(scene, camera);
  const before = camera.viewProjectionMatrix.slice();
  near(row(0, 16), before);
  near(row(16, 16), before);
  near(row(52), [64, 32, 64, 32]);
  near(row(56), [10, 10, 0, 0]);
  near(row(60), [0.5, 0.25, 1, 0.75]);
  near(row(64), [0, 1, 4, 12.5]);
  near(row(68), [0, 1, 4, 12.5]);
  scene.time = 10.5;
  scene.weather.setWindDirection(-1, 0);
  camera.setPosition(1, 0, 5);
  frame(scene, camera);
  near(row(0, 16), camera.viewProjectionMatrix);
  near(row(16, 16), before);
  near(row(56), [10.5, 10, 1, 0.5]);
  near(row(64), [-1, 0, 4, 13.125]);
  near(row(68), [0, 1, 4, 12.5]);
  // A target the game draws for itself has no last frame of its own, and does not disturb that of the canvas.
  const target = new w.RenderTarget3D(16, 16, {});
  scene.time = 11;
  frame(scene, camera, target);
  assert.equal(part.seen.prepared.at(-1).main, false);
  near(row(56), [11, 11, 0, 0]);
  frame(scene, camera);
  near(row(56), [11, 10.5, 2, 0.5]);
  scene.time = NaN;
  assert.throws(
    () => renderer.render(scene, camera),
    error => error.code === 'WORLD3D_INPUT_INVALID' && /scene\.time/.test(error.message)
  );
  // Left alone, the renderer keeps time itself and never leaps.
  scene.time = undefined;
  scene.weather = undefined;
  frame(scene, camera);
  const [start] = row(56);
  await new Promise(resolve => setTimeout(resolve, 20));
  frame(scene, camera);
  const [now, was, , step] = row(56);
  assert.ok(now > start && was === start && step > 0.01 && step <= 0.25);
  near(row(60), [0, 0, 0, 0]);
});

test('UNIT CX05 storage of single draws is found by name, and what nobody gives reads as zeros', async t => {
  const { recording, renderer, frame } = await open(t),
    { scene, camera, mesh } = stage(),
    program = define({
      drawData: [
        { name: 'offsets', type: 'array<vec4f>' },
        { name: 'others', type: 'array<vec4f>' }
      ],
      wgsl: { vertexWorld: 'world += offsets[0] + others[0];' }
    });
  mesh.material.extension = createMaterialExtension3D(program);
  const buffer = { kind: 'buffer', size: 64, data: new ArrayBuffer(64) },
    asked = [];
  renderer.drawData.set('offsets', which => (asked.push(which), buffer));
  const first = frame(scene, camera);
  assert.equal(first.draws.length, 2);
  for (const draw of first.draws) {
    assert.deepEqual(recording.bindings(draw, 3), [0, 1, 2, 3]);
    assert.equal(recording.bound(draw, 3, 2), buffer);
    assert.ok(recording.bound(draw, 3, 3).size >= 16 && recording.bound(draw, 3, 3) !== buffer);
  }
  assert.ok(asked.length > 0 && asked.every(which => which === mesh));
  assert.equal(frame(scene, camera).bindGroups.length, 0);
});

test('UNIT CX06 after a lost device a material and a capability are drawn on the next one', async t => {
  const { recording, renderer } = await open(t),
    { scene, camera, material } = stage(),
    part = capability();
  material.extension = createMaterialExtension3D(define({ uniforms: 4 }), { uniforms: [6] });
  renderer.sceneExtensions.push(part);
  renderer.render(scene, camera);
  const next = recordingDevice(t);
  recording.lose();
  await Promise.resolve();
  await renderer.restoreDevice(next.device);
  assert.equal(part.seen.forgotten, 1);
  recording.take();
  renderer.render(scene, camera);
  const [draw] = colorDraws(next.draws);
  assert.equal(new Float32Array(next.bound(draw, 1, 15).data)[0], 6);
  assert.deepEqual(next.bindings(draw, 0).slice(-4), [9, 10, 11, 12]);
  assert.deepEqual(
    Object.values(recording.take()).map(list => list.length),
    [0, 0, 0, 0, 0, 0, 0]
  );
});

test('UNIT CX07 WebGL2 draws a material without its extension and says so while it is on screen', t => {
  const recording = recordingGL(),
    renderer = webgl2.createWebGL2Renderer3D({ canvas: recording.canvas }),
    { scene, camera, material } = stage();
  t.after(() => renderer.dispose());
  renderer.render(scene, camera);
  assert.deepEqual(renderer.info.features, {});
  const plain = recording.take().draws.map(draw => draw.source);
  const program = define({ wgsl: { lit: 'color *= 0.5;' } });
  material.extension = createMaterialExtension3D(program);
  renderer.render(scene, camera);
  assert.deepEqual(renderer.info.features, { [program.key]: 'unavailable' });
  assert.deepEqual(
    recording.take().draws.map(draw => draw.source),
    plain
  );
  material.extension = undefined;
  renderer.render(scene, camera);
  assert.deepEqual(renderer.info.features, {});
});

test('UNIT CX08 pipelines made ahead are those the extended draws use', async t => {
  const { recording, renderer, frame } = await open(t),
    { scene, camera, material } = stage(),
    flat = new w.Mesh3D(w.createBoxGeometry3D(), w.createUnlitMaterial3D({})),
    picture = new w.Texture3D({ width: 1, height: 1, data: new Uint8Array(4) });
  material.extension = createMaterialExtension3D(
    define({ uniforms: 4, textures: [{ name: 'tone', kind: 'cube' }], wgsl: SHADOWED })
  );
  flat.material.shader = w.createCustomShader3D({
    key: 'tinted',
    wgsl: 'fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f { return color; }',
    textures: [picture]
  });
  scene.addChild(flat);
  renderer.sceneExtensions.push(capability());
  assert.equal(await renderer.preparePipelines(scene, camera), true);
  assert.ok(recording.take().pipelines.length >= 3);
  const drawn = frame(scene, camera);
  assert.equal(drawn.pipelines.length, 0);
  assert.ok(colorDraws(drawn.draws).some(draw => draw.pipeline.code.includes('customTexture0')));
  assert.ok(drawn.draws.filter(draw => draw.pipeline.code.includes(SHADOWED.depth)).length === 2);
});

test('UNIT CX09 soft surfaces take the depth of a material that cuts itself, unless the two passes cut it apart', async t => {
  const { renderer, frame } = await open(t),
    { scene, camera, material, mesh } = stage(),
    pane = new w.Mesh3D(mesh.geometry, w.createStandardMaterial3D({ alphaMode: 'blend' })).setPosition(0, 0, 2),
    map = new w.Texture3D({ data: new Uint8Array(4), width: 1, height: 1 });
  pane.material.softness = 1;
  scene.addChild(pane);
  renderer.shadowsEnabled = false;
  Object.assign(renderer.postProcess, { enabled: true, bloom: false, fxaa: false, msaa: false });
  // The renderer's own threshold, so that one box will do.
  renderer.sceneDepthPlan.minTriangles = 0;
  /** `shared` where the depth of the scene serves as it is, `mended` where the box is drawn into a copy of it. */
  const how = () => {
    const { passes } = frame(scene, camera),
      depths = passes.filter(pass => pass.descriptor.depthStencilAttachment);
    if (depths.some(pass => pass.descriptor.depthStencilAttachment.depthReadOnly)) return 'shared';
    return depths.find(pass => !pass.colors.length)?.draws.length === 2 ? 'mended' : 'drawn';
  };
  const cut = wgsl => {
    material.extension = createMaterialExtension3D(define({ wgsl }));
    return how();
  };
  const byAlpha = 'if (base.a < 0.5) { discard; }',
    dims = 'base = vec4f(base.rgb, base.a * 0.5);';
  assert.equal(cut(SHADOWED), 'shared');
  assert.equal(cut({ depth: byAlpha }), 'shared');
  assert.equal(cut({ depth: 'if (base.r < 0.5) { discard; }' }), 'mended');
  assert.equal(cut({ base: dims, depth: byAlpha }), 'mended');
  // What never looks at the alpha may do with it as it likes.
  assert.equal(cut({ base: dims, depth: SHADOWED.depth }), 'shared');
  // The extra pass has the map of a cut-out only.
  material.map = map;
  assert.equal(cut({ depth: byAlpha }), 'mended');
  assert.equal(cut(SHADOWED), 'shared');
  material.alphaMode = 'mask';
  assert.equal(cut({ depth: byAlpha }), 'shared');
  assert.equal(cut({ base: dims }), 'mended');
  // Nor has it the colors of instances.
  scene.removeChild(mesh);
  const crowd = new w.InstancedMesh3D(mesh.geometry, material, 1, 4);
  scene.addChild(crowd);
  material.map = undefined;
  material.alphaMode = 'opaque';
  assert.equal(cut({ depth: byAlpha }), 'shared');
  crowd.setColorAt(0, 1, 1, 1, 0.25);
  assert.equal(cut({ depth: byAlpha }), 'mended');
  assert.equal(cut(SHADOWED), 'shared');
});
