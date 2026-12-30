// SPDX-License-Identifier: Apache-2.0
// `preparePipelines` is on both renderers under one name. On WebGL2 the first frames after it link no material program.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

/** Materials and passes of several kinds, in view of the camera. */
function world() {
  const scene = new W.Scene3D(),
    camera = W.createPerspectiveCamera3D().setPosition(0, 2, 9),
    box = W.createBoxGeometry3D(),
    stone = W.createStandardMaterial3D(),
    sun = W.createDirectionalLight3D({ castShadow: true });
  camera.lookAt(0, 0, 0);
  scene.fog = { kind: 'exponential', color: [0.5, 0.6, 0.7], density: 0.01 };
  scene.addChild(sun);
  for (let i = 0; i < 12; i++) {
    const mesh = new W.Mesh3D(box, stone).setPosition((i % 4) - 1.5, 0, (i >> 2) - 1);
    mesh.castShadow = true;
    scene.addChild(mesh);
  }
  scene.addChild(new W.Mesh3D(box, W.createUnlitMaterial3D()));
  scene.addChild(new W.InstancedMesh3D(box, W.createStandardMaterial3D({ alphaMode: 'mask' }), 3));
  const sign = W.createUnlitMaterial3D({ color: [0, 1, 0] });
  sign.toneMapped = false;
  scene.addChild(new W.Mesh3D(box, sign).setPosition(0, 2, 0));
  return { scene, camera };
}
/** A stand-in canvas that keeps the shaders of every program linked on it. */
function linking() {
  const { canvas, gl } = recordingGL(),
    linked = [],
    attach = gl.attachShader;
  gl.attachShader = (program, shader) => {
    if (!linked.includes(program)) linked.push(program);
    attach(program, shader);
  };
  /** The programs of materials linked since the last call; the steps of the post chain and the sky have no normals. */
  const materials = () =>
    linked.splice(0).filter(program => program.shaders.some(shader => /\baNormal\b|\baPosition\b/.test(shader.source)));
  return { canvas, materials };
}

test('PB01 WebGL2 links the programs of a scene ahead of its first frame, for the settings it is given', async () => {
  const { canvas, materials } = linking(),
    renderer = createWebGL2Renderer3D({ canvas }),
    { scene, camera } = world();
  try {
    assert.equal(await renderer.preparePipelines(scene, camera), true);
    const plain = materials().length;
    assert.ok(plain >= 5, String(plain));
    assert.equal(renderer.render(scene, camera), true);
    assert.equal(materials().length, 0, 'the frame waits for no program');
    // The settings of a later frame. Those in use stay as they are.
    const later = { ...renderer.postProcess, enabled: true };
    await renderer.preparePipelines(scene, camera, undefined, later);
    assert.equal(renderer.postProcess.enabled, false);
    assert.ok(materials().length > 0, 'the chain draws a scene without the tone curve');
    await renderer.preparePipelines(scene, camera, undefined, later);
    assert.equal(materials().length, 0, 'nothing is linked twice');
    renderer.postProcess.enabled = true;
    assert.equal(renderer.render(scene, camera), true);
    assert.equal(materials().length, 0);
  } finally {
    renderer.dispose();
  }
});

test('PB02 a disposed output or renderer is refused as on WebGPU', async () => {
  const { canvas } = linking(),
    renderer = createWebGL2Renderer3D({ canvas }),
    { scene, camera } = world(),
    target = new W.RenderTarget3D(8, 8);
  target.dispose();
  await assert.rejects(renderer.preparePipelines(scene, camera, target), { code: 'WORLD3D_DISPOSED' });
  renderer.dispose();
  await assert.rejects(renderer.preparePipelines(scene, camera), { code: 'WORLD3D_DISPOSED' });
});
