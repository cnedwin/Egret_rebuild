// SPDX-License-Identifier: Apache-2.0
// An instance carries normals as the same transform drawn on its own would: by the inverse transpose of its matrix,
// multiplied after the node's normal matrix, so non-uniform scale and mirroring shade alike on a single draw, an
// authored InstancedMesh3D and a run of meshes the renderers fold into one instanced draw. Checked through the public
// entries on the recording stand-ins of tests/fixtures/world3d-recording.mjs: the instanced material shaders of both
// backends call one engine function for it. Pixels need a real browser; the function's arithmetic is checked against
// mat3NormalFromMat4 in world3d-shader-math-unit.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InstancedMesh3D,
  Mesh3D,
  Scene3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';

async function shaders(t, build) {
  const gl = recordingGL();
  const webgl2 = createWebGL2Renderer3D({ canvas: gl.canvas, antialias: false });
  const gpu = recordingGPU(t);
  const webgpu = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, antialias: false });
  const sides = {};
  for (const [name, renderer, recorder] of [
    ['webgl2', webgl2, gl],
    ['webgpu', webgpu, gpu]
  ]) {
    const root = new Scene3D();
    const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
    camera.setPosition(0, 0, 8).lookAt(0, 0, 0);
    root.addChild(camera);
    build(root);
    assert.equal(renderer.render(root, camera), true, name);
    const taken = recorder.take();
    assert.deepEqual(taken.refusals, [], name);
    sides[name] = taken.draws.map(draw => ({ instanced: draw.instanceCapacity !== undefined, source: draw.source }));
  }
  return sides;
}

const GL_CALL = 'normalMatrix = normalMatrix * egretInstanceNormal(aInstanceMatrix);';
const GPU_CALL = 'normalMatrix = normalMatrix * egretInstanceNormal(instance);';

function check(sides) {
  const gl = sides.webgl2.filter(draw => draw.instanced),
    gpu = sides.webgpu.filter(draw => draw.instanced);
  assert.ok(gl.length > 0 && gpu.length > 0, 'an instanced draw on each backend');
  for (const { source } of gl) {
    assert.ok(source.includes('mat3 egretInstanceNormal(mat4 m) {'), 'webgl2 defines the function');
    assert.ok(source.includes(GL_CALL), 'webgl2 calls it');
    assert.ok(!source.includes('mat3(aInstanceMatrix)'), 'webgl2 no longer takes the instance basis as is');
  }
  for (const { source } of gpu) {
    assert.ok(source.includes('fn egretInstanceNormal(m: mat4x4f) -> mat3x3f {'), 'webgpu defines the function');
    assert.ok(source.includes(GPU_CALL), 'webgpu calls it');
    assert.ok(!source.includes('mat3x3f(instance[0].xyz'), 'webgpu no longer takes the instance basis as is');
  }
}

test('IN01 an authored InstancedMesh3D carries normals by the inverse transpose on both backends', async t => {
  check(
    await shaders(t, root => {
      const mesh = new InstancedMesh3D(createBoxGeometry3D({}), createStandardMaterial3D({}), 3);
      for (let i = 0; i < 3; i++) mesh.setTransformAt(i, [i - 1, 0, 0], undefined, [1, 2, 3]);
      root.addChild(mesh);
    })
  );
});

test('IN02 meshes folded into one instanced draw carry normals by the inverse transpose on both backends', async t => {
  check(
    await shaders(t, root => {
      const geometry = createBoxGeometry3D({}),
        material = createStandardMaterial3D({});
      for (let i = 0; i < 8; i++) {
        const mesh = new Mesh3D(geometry, material);
        mesh.setPosition(i - 3.5, 0, 0);
        mesh.setScale(0.3, 1, 0.6);
        root.addChild(mesh);
      }
    })
  );
});

test('IN03 a draw without instances does not carry the instance function', async t => {
  const sides = await shaders(t, root =>
    root.addChild(new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({})))
  );
  for (const side of ['webgl2', 'webgpu']) {
    assert.ok(sides[side].length > 0, side);
    for (const { instanced, source } of sides[side]) {
      assert.equal(instanced, false, side);
      if (side === 'webgl2') {
        // One GLSL source serves every variant; its preprocessor keeps the function out of this one.
        assert.ok(!source.includes('#define USE_INSTANCING\n'), side);
        assert.ok(
          source.includes('#if defined(USE_INSTANCING) && !defined(GPU_PARTICLES)\nmat3 egretInstanceNormal('),
          side
        );
      } else assert.ok(!source.includes('egretInstanceNormal'), side);
    }
  }
});
