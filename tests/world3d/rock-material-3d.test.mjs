// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPerspectiveCamera3D,
  createRockGeometry3D,
  createRockMaterial3D,
  InstancedMesh3D,
  Scene3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

test('rock profiles share both programs without sharing parameters or allocating textures', () => {
  const base = createRockMaterial3D();
  assert.equal(base.shading, 'standard');
  assert.equal(base.vertexColors, true);
  assert.deepEqual([...base.color], [1, 1, 1]);
  assert.equal(base.metallic, 0);
  assert.deepEqual(base.shader.uniforms, createRockMaterial3D({ kind: 'granite' }).shader.uniforms);
  const profiles = new Set();
  for (const kind of ['granite', 'sandstone', 'cobble', 'basalt']) {
    const rock = createRockMaterial3D({ kind, seed: 0xffffffff, moss: 0.4, waterLevel: 0 });
    assert.ok(rock.roughness >= 0.5 && rock.roughness <= 0.95, kind);
    assert.equal(rock.shader.textures, undefined);
    for (const key of ['key', 'glsl', 'glslNormal', 'wgsl', 'wgslNormal']) {
      assert.equal(rock.shader[key], base.shader[key], kind + ' ' + key);
    }
    assert.notEqual(rock.shader.uniforms, base.shader.uniforms);
    profiles.add(rock.shader.uniforms.slice(12).join(','));
  }
  assert.equal(profiles.size, 4);
});

test('dry, sea level and a negative water line remain distinct without shifting mineral detail', () => {
  const options = {
    seed: 93,
    color: [0.5, 0.25, 0.125],
    roughness: 0.65,
    scale: 2,
    strength: 0,
    bump: 0.25,
    moss: 0.5,
    wetBand: 0.125
  };
  const dry = createRockMaterial3D(options);
  const sea = createRockMaterial3D({ ...options, waterLevel: 0 });
  const lake = createRockMaterial3D({ ...options, waterLevel: -1.65 });
  assert.deepEqual([...dry.color], options.color);
  assert.equal(lake.roughness, options.roughness);
  assert.deepEqual([...dry.shader.uniforms.slice(0, 7)], [2, 0, 0.25, 0.5, 0, 0, 0.125]);
  assert.deepEqual([...sea.shader.uniforms.slice(4, 7)], [0, 1, 0.125]);
  assert.deepEqual([...lake.shader.uniforms.slice(4, 7)], [Math.fround(-1.65), 1, 0.125]);
  assert.deepEqual(dry.shader.uniforms.slice(8), lake.shader.uniforms.slice(8));
  assert.notDeepEqual(
    dry.shader.uniforms.slice(8, 11),
    createRockMaterial3D({ seed: 94 }).shader.uniforms.slice(8, 11)
  );
});

test('both rock hooks keep the incoming tint, transform object gradients and scale wet PBR roughness', () => {
  const shader = createRockMaterial3D().shader;
  assert.equal(shader.objectSpace, true);
  assert.equal(shader.normalRoughness, true);
  assert.match(shader.glslNormal, /vec4 customNormal\(/);
  assert.match(shader.wgslNormal, /fn customNormal\(.+\) -> vec4f/);
  for (const lang of ['glsl', 'wgsl']) {
    const normal = shader[lang + 'Normal'];
    assert.match(shader[lang], /color\.rgb \* rockTint, color\.a/);
    assert.match(normal, /objectPosition \* detail\.x/);
    assert.match(normal, /max\(length\(objectAcross\), length\(objectDown\)\)/);
    assert.match(normal, /objectSlopeToWorld\(slope, normal\)/);
    assert.match(normal, /worldPosition\.y - shore\.x/);
    assert.match(normal, /mix\(1\.0, 0\.34, wet\)/);
    assert.doesNotMatch(normal, /\b(?:texture|textureSample|dFdx|dpdx)\s*\(/);
  }
});

test('rock input rejects inherited profile names and invalid numeric controls before packing', () => {
  for (const options of [
    null,
    [],
    { kind: 'toString' },
    { kind: '__proto__' },
    { kind: ['granite'] },
    { seed: 2.5 },
    { seed: -1 },
    { seed: 0x100000000 },
    { scale: 0 },
    { scale: 1001 },
    { strength: -1 },
    { bump: 2 },
    { moss: NaN },
    { wetBand: 0 },
    { wetBand: 1e-82 },
    { waterLevel: Infinity },
    { waterLevel: 1e100 },
    { waterLevel: null },
    { roughness: -1 },
    { metallic: 1.1 }
  ]) {
    assert.throws(() => createRockMaterial3D(options), { code: 'WORLD3D_INPUT_INVALID' });
  }
});

// Keep the geometry and materials alive across a context reset. The stand-ins record submissions, not pixels.
function stage() {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 100 });
  camera.setPosition(0, 2, 6).lookAt(0, 0, 0);
  const mesh = new InstancedMesh3D(createRockGeometry3D({ detail: 1 }), createRockMaterial3D({ waterLevel: 0 }), 2);
  mesh.setTransformAt(0, [-1, 0, 0], undefined, [1.3, 0.5, 1.1]);
  mesh.setTransformAt(1, [1, 0, 0], undefined, [0.6, 1.2, 0.9]);
  mesh.setColorAt(0, 0.3, 0.2, 0.15);
  mesh.setColorAt(1, 0.2, 0.2, 0.25);
  scene.addChild(mesh);
  return { scene, camera, mesh };
}

test('WebGL2 reuses the rock program across profiles and rebuilds it when the context returns', t => {
  const rec = recordingGL();
  const sources = [];
  const setSource = rec.gl.shaderSource;
  rec.gl.shaderSource = (shader, source) => {
    if (source.includes('rockTint')) sources.push(source);
    setSource(shader, source);
  };
  const renderer = createWebGL2Renderer3D({ canvas: rec.canvas });
  t.after(() => renderer.dispose());
  const { scene, camera, mesh } = stage();
  function draw() {
    renderer.render(scene, camera);
    const seen = rec.take();
    assert.deepEqual(seen.refusals, []);
    assert.deepEqual(
      seen.draws.map(draw => draw.instances),
      [2]
    );
  }
  draw();
  assert.equal(sources.length, 1);
  assert.match(sources[0], /#define NORMAL_ROUGHNESS/);
  assert.match(sources[0], /#define USE_VERTEX_COLOR/);
  assert.match(sources[0], /#define USE_INSTANCE_COLOR/);
  assert.match(sources[0], /s\.roughness \*= normalResult\.w/);
  mesh.material = createRockMaterial3D({ kind: 'basalt' });
  draw();
  assert.equal(sources.length, 1);
  rec.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  rec.canvas.dispatchEvent(new Event('webglcontextrestored'));
  draw();
  assert.deepEqual(sources, [sources[0], sources[0]]);
});

test('WebGPU replaces the lost pipeline while keeping vertex colours and instance tints', async t => {
  const rec = recordingDevice(t);
  const renderer = await createWebGPURenderer3D({ canvas: rec.canvas, device: rec.device });
  t.after(() => renderer.dispose());
  const { scene, camera, mesh } = stage();
  function draw(device) {
    device.take();
    renderer.render(scene, camera);
    const seen = device.take();
    const rocks = seen.draws.filter(each => each.pipeline.code.includes('rockTint'));
    assert.deepEqual(
      rocks.map(each => each.instances),
      [2]
    );
    return rocks[0].pipeline;
  }
  const pipeline = draw(rec);
  assert.match(pipeline.code, /output\.color = input\.color/);
  assert.match(pipeline.code, /output\.color \*= input\.instanceColor/);
  assert.match(pipeline.code, /s\.roughness = material\.surface\.y \* normalResult\.w/);
  mesh.material = createRockMaterial3D({ kind: 'sandstone' });
  assert.equal(draw(rec), pipeline);
  const next = recordingDevice(t);
  rec.lose();
  await Promise.resolve();
  await renderer.restoreDevice(next.device);
  const restored = draw(next);
  assert.notEqual(restored, pipeline);
  assert.equal(restored.code, pipeline.code);
});
