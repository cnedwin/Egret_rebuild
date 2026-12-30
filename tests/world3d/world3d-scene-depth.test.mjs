// SPDX-License-Identifier: Apache-2.0
// Where the depth that soft surfaces read comes from: an extra pass over every opaque triangle, or the scene's own
// opaque pass. The devices are stand-ins that keep what they are asked; that both ways give the same picture needs a
// real browser. The one private value touched is the renderer's own triangle threshold, so that small scenes serve.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { glRecorder } from '../fixtures/world3d-post-recording.mjs';

const box = w.createBoxGeometry3D();
const mesh = (material, z = 0, geometry = box) => new w.Mesh3D(geometry, material).setPosition(0, 0, z);
const lit = (fields = {}) => Object.assign(w.createStandardMaterial3D(), fields);
const seeThrough = (fields = {}) => Object.assign(w.createStandardMaterial3D({ alphaMode: 'blend' }), fields);
const HOLES = w.createCustomShader3D({
  key: 'holes',
  wgsl: 'fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f { if (uv.x > 0.5) { discard; } return color; }',
  glsl: 'vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) { if (uv.x > 0.5) discard; return color; }'
});
const lines = () =>
  Object.assign(new w.Geometry3D(), { topology: 'lines' }).setAttribute(
    'position',
    new w.Attribute3D(new Float32Array(6), 3)
  );

/** A wall, and a soft pane before it. */
function stage(renderer, least) {
  const scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 }).setPosition(0, 0, 8),
    wall = mesh(lit()),
    pane = mesh(seeThrough({ softness: 1 }), 2);
  camera.lookAt(0, 0, 0);
  scene.addChild(camera);
  scene.addChild(wall);
  scene.addChild(pane);
  Object.assign(renderer.postProcess, { enabled: true, bloom: false, fxaa: false, msaa: false });
  if (least !== null) renderer.sceneDepthPlan.minTriangles = least;
  return { scene, camera, wall, pane };
}
async function gpuStage(t, least = 0) {
  const recording = recordingDevice(t),
    renderer = await createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  const made = stage(renderer, least);
  /**
   * The passes of a frame up to the post chain, one word each: `depth` for the extra pass, `copy` for the scene's
   * depth copied, `scene`, and `+soft` or `+soft shared` for a pass that goes on with it.
   */
  const frame = target => {
    recording.take();
    assert.ok(renderer.render(made.scene, made.camera, target));
    const seen = recording.take(),
      passes = seen.passes.filter(pass => pass.descriptor.depthStencilAttachment);
    const words = passes.map(({ colors, descriptor, draws }) => {
      const depth = descriptor.depthStencilAttachment;
      if (!colors.length) return draws[0]?.pipeline.descriptor.label === 'depth copy' ? 'copy' : 'depth';
      if (depth.depthReadOnly) return 'shared';
      return depth.depthLoadOp === 'load' ? 'again' : 'scene';
    });
    return { ...seen, passes, words };
  };
  return { ...made, recording, renderer, frame };
}
const drawn = pass => pass.draws.length;

test('WebGPU attaches the depth of the scene read-only while soft surfaces read it', async t => {
  const { frame, recording, renderer, pane } = await gpuStage(t);
  const first = frame();
  assert.deepEqual(first.words, ['scene', 'shared']);
  const [scene, soft] = first.passes,
    depth = scene.descriptor.depthStencilAttachment;
  assert.equal(depth.depthStoreOp, 'store');
  assert.equal(soft.descriptor.depthStencilAttachment.view.texture, depth.view.texture);
  assert.equal(soft.descriptor.depthStencilAttachment.depthLoadOp, undefined);
  assert.equal(soft.colors[0].loadOp, 'load');
  assert.deepEqual([drawn(scene), drawn(soft)], [1, 1]);
  assert.equal(recording.bound(soft.draws[0], 0, 7).texture, depth.view.texture);
  assert.notEqual(recording.bound(scene.draws[0], 0, 7).texture, depth.view.texture, 'not while it is written');
  assert.equal(soft.draws[0].pipeline.descriptor.depthStencil.depthWriteEnabled, false);
  // Nothing is made anew for the next frame, and nothing is kept for a way that is not used.
  const second = frame();
  assert.deepEqual([second.textures.length, second.bindGroups.length, second.buffers.length], [0, 0, 0]);
  // A scene without soft surfaces is drawn in one go.
  pane.material.softness = 0;
  assert.deepEqual(frame().words, ['scene']);
  pane.material.softness = 1;
  // The chain draws the scene for a target of the application the same way.
  assert.deepEqual(frame(new w.RenderTarget3D(64, 32)).words, ['scene', 'shared']);
  // And the two ways can be exchanged from frame to frame.
  renderer.sceneDepthPlan.minTriangles = Infinity;
  assert.deepEqual(frame().words, ['depth', 'scene']);
  renderer.sceneDepthPlan.minTriangles = 0;
  const live = recording.live.size;
  for (let i = 0; i < 6; i++) {
    renderer.sceneDepthPlan.minTriangles = i % 2 ? 0 : Infinity;
    frame();
  }
  assert.equal(recording.live.size, live);
});

test('both renderers keep the extra pass for few triangles', async t => {
  for (const [name, count, taken, late = false] of [
    ['webgpu', 10000, false],
    ['webgpu', 20000, true],
    ['webgpu', 20000, false, true],
    ['webgpu', 40000, true, true],
    ['webgl2', 20000, false],
    ['webgl2', 200000, true]
  ]) {
    const { frame, scene } = name === 'webgpu' ? await gpuStage(t, null) : glStage(t, null);
    const crowd = new w.InstancedMesh3D(box, lit(), count);
    scene.addChild(crowd);
    // A sign that is drawn late ends the pass once more.
    if (late) scene.addChild(mesh(lit({ billboard: true }), 1));
    assert.equal(
      frame().words[0] !== 'depth',
      taken,
      `${name} with ${count * 12} triangles${late ? ' and a sign' : ''}`
    );
  }
});

test('both renderers count every instance of a mass that the camera sees', async t => {
  for (const [name, count, taken] of [
    ['webgpu', 10000, false],
    ['webgpu', 20000, true],
    ['webgl2', 20000, false],
    ['webgl2', 200000, true]
  ]) {
    const { frame, scene, camera, renderer } = name === 'webgpu' ? await gpuStage(t, null) : glStage(t, null);
    const crowd = w.createMassInstances3D({ levels: [{ geometry: box, material: lit() }], capacity: count });
    for (let i = 0; i < count; i++) crowd.setInstance(i, [0, 0, 0]);
    scene.addChild(crowd);
    assert.equal(frame().words[0] !== 'depth', taken, `${name} with ${count * 12} triangles in one mass`);
    // What the camera does not see is no saving.
    camera.setPosition(0, 0, 8).lookAt(0, 0, 60);
    scene.addChild(mesh(seeThrough({ softness: 1 }), 12));
    frame();
    assert.equal(renderer.sceneDepthPlan.source, 'draw', `${name}, looking away`);
  }
});

test('WebGPU draws what has another depth after the depth is taken', async t => {
  const { frame, scene, wall } = await gpuStage(t);
  const sign = mesh(lit({ billboard: true }), 1);
  scene.addChild(sign);
  // The extra pass has no billboards: the wall, the copy without the sign, then the sign and the pane.
  let seen = frame();
  assert.deepEqual(seen.words, ['scene', 'copy', 'again']);
  assert.deepEqual(seen.passes.map(drawn), [1, 1, 2]);
  // One with a depth in the extra pass that its hook cuts holes in is drawn into the copy as well.
  sign.material.billboard = false;
  sign.material.shader = HOLES;
  seen = frame();
  assert.deepEqual(seen.passes.map(drawn), [1, 2, 2]);
  // The scene has no trace of what waits for the post chain.
  sign.material.shader = undefined;
  sign.material.toneMapped = false;
  seen = frame();
  assert.deepEqual(seen.words.slice(0, 3), ['scene', 'copy', 'again']);
  assert.deepEqual(seen.passes.slice(0, 3).map(drawn), [1, 2, 1]);
  scene.removeChild(sign);
  // An attachment that is read cannot be written.
  const veil = mesh(seeThrough({ depthWrite: true }), 3);
  scene.addChild(veil);
  assert.deepEqual(frame().words, ['scene', 'copy', 'again']);
  scene.removeChild(veil);
  wall.material.softness = 1;
  assert.deepEqual(frame().passes.map(drawn), [0, 2, 2]);
});

test('an order that would change keeps the extra pass', async t => {
  const { frame, scene } = await gpuStage(t);
  const sign = mesh(lit({ billboard: true }), 1),
    over = mesh(lit({ depthWrite: false }), 2);
  sign.renderOrder = 1;
  over.renderOrder = 2;
  scene.addChild(sign);
  scene.addChild(over);
  // What it covers depends on the sign before it.
  assert.deepEqual(frame().words, ['depth', 'scene']);
  over.renderOrder = 0;
  assert.deepEqual(frame().words, ['scene', 'copy', 'again']);
  // Lines that lie in a surface show or not by who comes last.
  scene.removeChild(sign);
  scene.removeChild(over);
  const wire = mesh(lit(), 1, lines()),
    last = mesh(lit(), 1);
  last.renderOrder = 1;
  scene.addChild(wire);
  scene.addChild(last);
  assert.deepEqual(frame().words, ['depth', 'scene']);
  wire.renderOrder = 2;
  assert.deepEqual(frame().words, ['scene', 'copy', 'again']);
  // So does a surface laid over another in its own plane, which the application puts after it.
  scene.removeChild(wire);
  scene.removeChild(last);
  const pierced = lit({ shader: HOLES }),
    under = mesh(pierced, 1),
    cover = mesh(lit(), 1);
  cover.renderOrder = 1;
  scene.addChild(under);
  scene.addChild(cover);
  assert.deepEqual(frame().words, ['depth', 'scene']);
  cover.renderOrder = -1;
  assert.deepEqual(frame().words, ['scene', 'copy', 'again']);
});

test('WebGPU takes the depth where a see-through surface splits the pass anyway, and follows a resize', async t => {
  const { frame, pane, recording, renderer } = await gpuStage(t, Infinity);
  pane.material.transmission = 0.5;
  const check = (width, height) => {
    const { words, passes } = frame();
    assert.deepEqual(words, ['scene', 'shared']);
    const { texture } = passes[0].descriptor.depthStencilAttachment.view;
    assert.deepEqual([texture.width, texture.height], [width, height]);
    assert.equal(recording.bound(passes[1].draws[0], 0, 7).texture, texture);
    return texture;
  };
  const before = check(64, 32);
  renderer.postProcess.renderScale = 0.5;
  assert.notEqual(check(32, 16), before);
  assert.ok(!recording.live.has(before));
  // Two resizes, the first without a copy of the picture, leave that copy as it was and the depth another.
  pane.material.transmission = 0;
  renderer.postProcess.renderScale = 1;
  frame();
  renderer.postProcess.renderScale = 0.5;
  frame();
  pane.material.transmission = 0.5;
  check(32, 16);
});

const WAYS = [
  ['multisampling', ({ renderer }) => (renderer.postProcess.msaa = true)],
  ['a viewport', ({ renderer }) => (renderer.viewport = [0, 0, 0.5, 1])],
  ['a clipping plane', ({ scene }) => (scene.clippingPlanes = [[1, 0, 0, 4]])],
  ['drawing straight to the canvas', ({ renderer }) => (renderer.postProcess.enabled = false)],
  [
    'a target without the chain',
    ({ renderer }) => {
      renderer.postProcess.enabled = false;
      return new w.RenderTarget3D(64, 32);
    }
  ]
];
test('WebGPU keeps the extra pass where the depth of the scene does not serve', async t => {
  for (const [name, change] of WAYS) {
    const made = await gpuStage(t);
    assert.deepEqual(made.frame().words, ['scene', 'shared'], name);
    const target = change(made);
    const { words } = made.frame(target instanceof w.RenderTarget3D ? target : undefined);
    assert.deepEqual(words.slice(0, 2), ['depth', 'scene'], name);
    assert.ok(!words.includes('shared') && !words.includes('copy'), name);
  }
});

function glStage(t, least = 0) {
  const recording = glRecorder(),
    { gl, draws } = recording,
    blits = [];
  Object.defineProperty(gl, 'blitFramebuffer', {
    value: (...a) => blits.push({ mask: a[8], after: draws.length })
  });
  const renderer = createWebGL2Renderer3D({ canvas: recording.canvas });
  t.after(() => renderer.dispose());
  const made = stage(renderer, least);
  /** `depth` for the extra pass, `copy` for a copied depth, `scene` for each draw into the scene; then the chain. */
  const frame = target => {
    draws.length = blits.length = 0;
    assert.ok(renderer.render(made.scene, made.camera, target));
    const words = [];
    draws.forEach(({ source }, i) => {
      for (const { mask, after } of blits) if (after === i && mask === gl.DEPTH_BUFFER_BIT) words.push('copy');
      if (source.includes('#define DEPTH_ONLY')) words.push('depth');
      else if (source.includes('uViewProjection') && !source.includes('uSource'))
        words.push(source.includes('#define USE_SOFT_DEPTH') ? 'soft' : 'scene');
    });
    return { words };
  };
  return { ...made, renderer, frame };
}

test('WebGL2 copies the depth of the scene between its solid and its soft surfaces', t => {
  const { frame, scene, renderer } = glStage(t);
  assert.deepEqual(frame().words, ['scene', 'copy', 'soft']);
  renderer.sceneDepthPlan.minTriangles = Infinity;
  assert.deepEqual(frame().words, ['depth', 'scene', 'soft']);
  renderer.sceneDepthPlan.minTriangles = 0;
  const sign = mesh(lit({ billboard: true }), 1);
  scene.addChild(sign);
  assert.deepEqual(frame().words, ['scene', 'copy', 'scene', 'soft']);
  sign.material.billboard = false;
  sign.material.shader = HOLES;
  assert.deepEqual(frame().words, ['scene', 'copy', 'depth', 'scene', 'soft']);
});

test('WebGL2 keeps the extra pass where the depth of the scene does not serve', t => {
  for (const [name, change] of WAYS) {
    const made = glStage(t);
    assert.deepEqual(made.frame().words, ['scene', 'copy', 'soft'], name);
    const target = change(made);
    const { words } = made.frame(target instanceof w.RenderTarget3D ? target : undefined);
    assert.deepEqual(words, ['depth', 'scene', 'soft'], name);
  }
});
