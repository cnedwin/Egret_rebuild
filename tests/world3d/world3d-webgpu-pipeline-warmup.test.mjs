// SPDX-License-Identifier: Apache-2.0
// Public WebGPU draws on a recording device. Pipeline identity, not just a compile count, proves cache reuse.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CubeTexture3D,
  Texture3D,
  Lod3D,
  RenderTarget3D,
  createCustomShader3D,
  Scene3D,
  Mesh3D,
  InstancedMesh3D,
  createBoxGeometry3D,
  createStandardMaterial3D,
  createPerspectiveCamera3D,
  createDirectionalLight3D
} from '@egret/engine/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

function recorder() {
  const asyncCalls = [],
    syncCalls = [],
    bound = [],
    indexFormats = [],
    work = [];
  const loss = Promise.withResolvers();
  const texture = ({ size, format, mipLevelCount = 1 }) => ({
    mipLevelCount,
    width: size[0],
    height: size[1],
    format,
    createView: () => ({}),
    destroy() {}
  });
  const pass = new Proxy(
    { setPipeline: p => bound.push(p), setIndexBuffer: (_, format) => indexFormats.push(format) },
    { get: (obj, k) => obj[k] ?? (() => {}) }
  );
  const device = {
    lost: loss.promise,
    limits: { maxTextureDimension2D: 4096, maxVertexBuffers: 8, maxVertexAttributes: 16 },
    features: new Set(),
    queue: {
      writeTexture() {
        work.push('texture');
      },
      writeBuffer() {
        work.push('buffer');
      },
      submit() {
        work.push('submit');
      }
    },
    createTexture(d) {
      work.push('allocation');
      return texture(d);
    },
    createBuffer({ size }) {
      work.push('allocation');
      return { size, destroy() {} };
    },
    createCommandEncoder() {
      work.push('encoder');
      return { beginRenderPass: () => pass, finish: () => ({}), copyTextureToTexture() {} };
    },
    createSampler: () => ({}),
    createBindGroupLayout: () => ({}),
    createBindGroup: () => ({}),
    createPipelineLayout: () => ({}),
    createShaderModule: d => d,
    createRenderPipeline(d) {
      const p = { d, getBindGroupLayout: () => ({}) };
      syncCalls.push(p);
      return p;
    },
    createRenderPipelineAsync(d) {
      const job = { d, getBindGroupLayout: () => ({}), ...Promise.withResolvers() };
      asyncCalls.push(job);
      return job.promise;
    }
  };
  const context = {
    configure() {},
    unconfigure() {},
    getCurrentTexture() {
      work.push('canvas');
      return texture({ size: [64, 64], format: 'rgba8unorm' });
    }
  };
  return {
    device,
    asyncCalls,
    syncCalls,
    bound,
    indexFormats,
    work,
    canvas: { width: 64, height: 64, getContext: () => context },
    lose: () => loss.resolve({ message: 'lost' }),
    finish: () => asyncCalls.forEach(job => job.resolve(job))
  };
}

async function setup(t) {
  const old = Object.getOwnPropertyDescriptor(navigator, 'gpu');
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { getPreferredCanvasFormat: () => 'rgba8unorm' }
  });
  t.after(() => (old ? Object.defineProperty(navigator, 'gpu', old) : Reflect.deleteProperty(navigator, 'gpu')));
  const gpu = recorder();
  const renderer = await createWebGPURenderer3D({ device: gpu.device, canvas: gpu.canvas });
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 50 });
  camera.setPosition(0, 1, 5).lookAt(0, 0, 0);
  const geometry = createBoxGeometry3D({}),
    material = createStandardMaterial3D({});
  const mesh = new Mesh3D(geometry, material);
  scene.addChild(mesh);
  t.after(() => {
    renderer.dispose();
    material.dispose();
    geometry.dispose();
  });
  gpu.work.length = 0;
  return { gpu, renderer, scene, camera, geometry, material, mesh };
}

function recordCompiles(gpu) {
  gpu.device.createRenderPipelineAsync = async d => {
    const p = { d, getBindGroupLayout: () => ({}) };
    gpu.asyncCalls.push(p);
    return p;
  };
}

function mipMap(t, colorSpace, size = 4, mipmaps = true) {
  const texture = new Texture3D(
    { width: size, height: size, data: new Uint8Array(size * size * 4) },
    { colorSpace, mipmaps }
  );
  t.after(() => texture.dispose());
  return texture;
}

test('WebGPU prepares just the two generated mip formats and binds them on first upload', async t => {
  const { gpu, renderer, scene, camera, material } = await setup(t);
  material.map = mipMap(t, 'srgb');
  material.normalMap = mipMap(t, 'linear');
  recordCompiles(gpu);
  const warm = () => renderer.preparePipelines(scene, camera);
  await Promise.all([warm(), warm()]);
  await warm();
  const mips = gpu.asyncCalls.filter(p => p.d.label.startsWith('mipmap/'));
  assert.deepEqual(mips.map(p => p.d.fragment.targets[0].format).sort(), ['rgba8unorm', 'rgba8unorm-srgb']);
  assert.deepEqual(gpu.work, []);
  assert.equal(renderer.render(scene, camera), true);
  for (const p of mips) assert.equal(gpu.bound.filter(used => used === p).length, 2);
  assert.equal(gpu.syncCalls.length, 0);
});

test('Emissive maps alone can require a mip generator', async t => {
  const { gpu, renderer, scene, camera, material } = await setup(t);
  material.emissiveMap = mipMap(t, 'srgb');
  recordCompiles(gpu);
  await renderer.preparePipelines(scene, camera);
  const mips = gpu.asyncCalls.filter(p => p.d.label.startsWith('mipmap/'));
  assert.equal(mips.length, 1);
  assert.equal(mips[0].d.label, 'mipmap/rgba8unorm-srgb');
  assert.deepEqual(gpu.work, []);
  assert.equal(renderer.render(scene, camera), true);
  assert.equal(gpu.syncCalls.length, 0);
});

test('WebGPU skips generated mip pipelines for single levels, supplied chains and targets', async t => {
  const { gpu, renderer, scene, camera, material } = await setup(t);
  recordCompiles(gpu);
  material.map = mipMap(t, 'srgb', 4, false);
  material.normalMap = mipMap(t, 'linear', 1);
  await renderer.preparePipelines(scene, camera);
  const blocks = new Texture3D({ width: 4, height: 4, format: 'bc1', levels: [new Uint8Array(8)] });
  const target = new RenderTarget3D(4, 4);
  t.after(() => {
    blocks.dispose();
    target.dispose();
  });
  material.map = blocks;
  material.normalMap = target.texture;
  await renderer.preparePipelines(scene, camera);
  assert.ok(!gpu.asyncCalls.some(p => p.d.label.startsWith('mipmap/')));
  assert.deepEqual(gpu.work, []);
});

test('A refused WebGPU mip pipeline can be retried without recompiling the material', async t => {
  const { gpu, renderer, scene, camera, material } = await setup(t);
  material.map = mipMap(t, 'linear');
  recordCompiles(gpu);
  const compile = gpu.device.createRenderPipelineAsync;
  gpu.device.createRenderPipelineAsync = d =>
    d.label.startsWith('mipmap/') ? Promise.reject(new Error('refused')) : compile(d);
  await assert.rejects(renderer.preparePipelines(scene, camera), { code: 'WORLD3D_SHADER_FAILED' });
  const before = gpu.asyncCalls.length;
  gpu.device.createRenderPipelineAsync = compile;
  assert.equal(await renderer.preparePipelines(scene, camera), true);
  assert.equal(gpu.asyncCalls.length, before + 1);
  assert.equal(gpu.asyncCalls.at(-1).d.label, 'mipmap/rgba8unorm');
  assert.deepEqual(gpu.work, []);
});

test('WebGPU can synchronously generate mips after an asynchronous refusal', async t => {
  const { gpu, renderer, scene, camera, material } = await setup(t);
  material.map = mipMap(t, 'linear');
  const warming = renderer.preparePipelines(scene, camera);
  await started(gpu);
  const job = gpu.asyncCalls.find(p => p.d.label === 'mipmap/rgba8unorm');
  assert.ok(job);
  job.reject(new Error('refused'));
  gpu.finish();
  await assert.rejects(warming, { code: 'WORLD3D_SHADER_FAILED' });
  assert.deepEqual(gpu.work, []);
  assert.equal(renderer.render(scene, camera), true);
  assert.equal(gpu.syncCalls.length, 1);
  const [fallback] = gpu.syncCalls;
  assert.equal(fallback.d.label, job.d.label);
  assert.equal(gpu.bound.filter(p => p === fallback).length, 2);
});

test('WebGPU keeps the synchronous mip pipeline when an asynchronous compile finishes late', async t => {
  const { gpu, renderer, scene, camera, material } = await setup(t);
  material.map = mipMap(t, 'srgb');
  const warming = renderer.preparePipelines(scene, camera);
  await started(gpu);
  const job = gpu.asyncCalls.find(p => p.d.label === 'mipmap/rgba8unorm-srgb');
  assert.ok(job);
  assert.equal(renderer.render(scene, camera), true);
  const first = gpu.syncCalls.find(p => p.d.label === job.d.label);
  assert.ok(first);
  assert.equal(gpu.bound.filter(p => p === first).length, 2);
  gpu.finish();
  assert.equal(await warming, true);

  // A fresh upload of the same format must still bind the object that won the race.
  gpu.bound.length = 0;
  material.map = mipMap(t, 'srgb');
  assert.equal(renderer.render(scene, camera), true);
  assert.equal(gpu.syncCalls.filter(p => p.d.label === job.d.label).length, 1);
  assert.equal(gpu.bound.filter(p => p === first).length, 2);
  assert.ok(!gpu.bound.includes(job));
});

async function started(gpu) {
  for (let i = 0; i < 100 && !gpu.asyncCalls.length; i++) await new Promise(resolve => setTimeout(resolve, 2));
  assert.ok(gpu.asyncCalls.length);
}

test('WebGPU prepares the pipelines bound on first interaction without running a frame', async t => {
  const { gpu, renderer, scene, camera, geometry, material, mesh } = await setup(t);
  const glass = createStandardMaterial3D({ opacity: 0.45 });
  glass.softness = 0.3;
  t.after(() => glass.dispose());
  const crowd = new InstancedMesh3D(geometry, material, 2, 4);
  crowd.setColorAt(0, 1, 0, 0, 0.7);
  scene.addChild(crowd);
  scene.addChild(new Mesh3D(geometry, glass).setScale(-1, 1, 1));
  scene.addChild(createDirectionalLight3D({ castShadow: true }).setPosition(2, 5, 3).lookAt(0, 0, 0));
  for (let i = 0; i < 8; i++) scene.addChild(new Mesh3D(geometry, material));
  let callbacks = 0;
  mesh.beforeRender = () => callbacks++;
  const snapshot = () => [mesh.worldVersion, camera.worldVersion, mesh.lastDrawnBuild, callbacks, { ...renderer.info }];
  const before = snapshot();
  recordCompiles(gpu);
  const warm = () => renderer.preparePipelines(scene, camera);
  const first = warm();
  assert.equal(gpu.asyncCalls.length, 0, 'yield before compiling');
  assert.equal(await first, true);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(gpu.work, []);
  const keys = gpu.asyncCalls.map(p => p.d.label);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.some(k => k.includes('/depth/')));
  assert.ok(keys.some(k => k.includes('/scene-depth/')));
  assert.ok(gpu.asyncCalls.some(p => p.d.fragment?.targets[0]?.blend && p.d.primitive.frontFace === 'cw'));
  await warm();
  assert.equal(gpu.asyncCalls.length, keys.length);
  mesh.setPosition(0.1, 0, 0);
  assert.equal(renderer.render(scene, camera), true);
  assert.ok(callbacks > 0);
  assert.ok(renderer.info.shadowMaps > 0);
  assert.ok(gpu.bound.length >= 5);
  assert.ok(gpu.bound.some(p => p.d.label.includes('instanceColor')));
  assert.ok(
    gpu.bound.some(
      p => p.d.label.includes('instancing') && !p.d.label.includes('instanceColor') && p.d.label.includes('/canvas/')
    )
  );
  assert.ok(gpu.bound.every(p => gpu.asyncCalls.includes(p)));
  assert.deepEqual(
    gpu.syncCalls.map(p => p.d.label),
    []
  );
  glass.blending = 'additive';
  renderer.render(scene, camera);
  assert.ok(gpu.syncCalls.some(p => p.d.label.includes('/additive/')));
});

test('WebGPU concurrent warmups share a job and an ordinary draw never waits for it', async t => {
  const { gpu, renderer, scene, camera } = await setup(t);
  renderer.autoInstancing = false;
  const both = Promise.all([renderer.preparePipelines(scene, camera), renderer.preparePipelines(scene, camera)]);
  await started(gpu);
  assert.equal(renderer.render(scene, camera), true);
  assert.equal(gpu.syncCalls.length, 1);
  gpu.finish();
  assert.deepEqual(await both, [true, true]);
  assert.equal(gpu.asyncCalls.length, 1);
  renderer.render(scene, camera);
  assert.equal(gpu.bound.at(-1), gpu.syncCalls[0]);
});

test('WebGPU preparation cancels on loss and disposal even if the driver never completes', async t => {
  const { gpu, renderer, scene, camera } = await setup(t);
  renderer.autoInstancing = false;
  const warm = () => renderer.preparePipelines(scene, camera);
  const lost = assert.rejects(warm(), { code: 'WORLD3D_CONTEXT_LOST' });
  await started(gpu);
  gpu.lose();
  await lost;
  await assert.rejects(warm(), { code: 'WORLD3D_CONTEXT_LOST' });
  const next = recorder();
  await renderer.restoreDevice(next.device);
  const retry = warm();
  await started(next);
  gpu.finish();
  next.finish();
  assert.equal(await retry, true);
  renderer.render(scene, camera);
  assert.equal(next.bound[0], next.asyncCalls[0]);
  assert.equal(next.syncCalls.length, 0);
  renderer.toneMapping = 'none';
  next.asyncCalls.length = 0;
  const disposed = assert.rejects(warm(), { code: 'WORLD3D_DISPOSED' });
  await started(next);
  renderer.dispose();
  await disposed;
  next.finish();
  await assert.rejects(warm(), { code: 'WORLD3D_DISPOSED' });
});

test('WebGPU preparation reports unsupported devices and permits retry after refusal', async t => {
  const { gpu, renderer, scene, camera } = await setup(t);
  renderer.autoInstancing = false;
  const warm = () => renderer.preparePipelines(scene, camera);
  gpu.device.createRenderPipelineAsync = undefined;
  assert.equal(await warm(), false);
  assert.equal(gpu.syncCalls.length, 0);
  for (const fail of [
    () => {
      throw Error('driver');
    },
    async () => {
      throw Error('compile');
    }
  ]) {
    gpu.device.createRenderPipelineAsync = fail;
    await assert.rejects(warm(), { code: 'WORLD3D_SHADER_FAILED' });
  }
  gpu.device.createRenderPipelineAsync = async d => ({ d });
  assert.equal(await warm(), true);
  renderer.render(scene, camera);
  assert.equal(gpu.syncCalls.length, 0);
});

test('WebGPU groups, cutouts, post MSAA, untoned overlays and shadow hooks use the prepared material descriptors', async t => {
  const { gpu, renderer, scene, camera, mesh, material } = await setup(t);
  renderer.postProcess.enabled = true;
  renderer.postProcess.msaa = true;
  const overlay = createStandardMaterial3D({ opacity: 0.4, toneMapped: false });
  const target = new RenderTarget3D(64, 64);
  t.after(() => {
    overlay.dispose();
    target.dispose();
  });
  material.alphaMode = 'mask';
  material.shader = createCustomShader3D({
    key: 'warm-cut',
    wgsl: 'fn customFragment(c:vec4f,p:vec3f,n:vec3f,uv:vec2f)->vec4f { if (uv.y<0.25) { discard; } return c; }'
  });
  mesh.material = [material, overlay];
  scene.addChild(createDirectionalLight3D({ castShadow: true }).setPosition(3, 6, 2).lookAt(0, 0, 0));
  recordCompiles(gpu);
  await renderer.preparePipelines(scene, camera, target);
  assert.deepEqual(gpu.work, []);
  assert.equal(renderer.render(scene, camera, target), true);
  const used = gpu.bound.filter(p => /\/(target|hdr-msaa|depth)\//.test(p.d.label));
  assert.ok(used.some(p => p.d.label.includes('depthHook')));
  assert.ok(
    used.some(
      p => p.d.label.includes('/hdr-msaa/') && p.d.multisample.count === 4 && p.d.multisample.alphaToCoverageEnabled
    )
  );
  assert.ok(used.some(p => p.d.label.includes('/target/') && p.d.multisample.count === 1));
  assert.ok(used.every(p => gpu.asyncCalls.includes(p)));
  target.dispose();
  await assert.rejects(renderer.preparePipelines(scene, camera, target), { code: 'WORLD3D_DISPOSED' });
});

test('WebGPU prewarming after a transmission change replaces the previous draw variant', async t => {
  const { gpu, renderer, scene, camera, material } = await setup(t);
  recordCompiles(gpu);
  renderer.render(scene, camera);
  const plain = gpu.bound.at(-1);
  material.transmission = 0.8;
  await renderer.preparePipelines(scene, camera);
  renderer.render(scene, camera);
  const glass = gpu.bound.at(-1);
  assert.ok(gpu.asyncCalls.includes(glass) && glass.d.label.includes('transmission'));
  material.transmission = 0;
  renderer.render(scene, camera);
  assert.equal(gpu.bound.at(-1), plain);
});

test('WebGPU fills free warmup slots without passing the slow pipeline or exceeding eight', async t => {
  const { gpu, renderer, scene, camera, geometry } = await setup(t);
  for (let i = 1; i <= 11; i++) {
    const material = createStandardMaterial3D({});
    material.polygonOffset = [i, 1];
    scene.addChild(new Mesh3D(geometry, material));
    t.after(() => material.dispose());
  }
  let ready = false;
  const warming = renderer.preparePipelines(scene, camera).then(value => (ready = value));
  const expectCount = async count => {
    for (let i = 0; i < 100 && gpu.asyncCalls.length < count; i++) await new Promise(resolve => setTimeout(resolve, 3));
    assert.equal(gpu.asyncCalls.length, count);
    assert.equal(ready, false);
  };
  await expectCount(8);
  for (let i = 1; i <= 4; i++) {
    const slot = gpu.asyncCalls[i];
    slot.resolve(slot);
    await expectCount(8 + i);
  }
  for (const job of gpu.asyncCalls.slice(1)) job.resolve(job);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(ready, false);
  gpu.finish();
  assert.equal(await warming, true);
  renderer.render(scene, camera);
  assert.equal(gpu.syncCalls.length, 0);
});

test('Concurrent preparations both observe a refused skybox and can retry', async t => {
  const { gpu, renderer, scene, camera, mesh } = await setup(t);
  mesh.removeFromParent();
  const cube = new CubeTexture3D(Array.from({ length: 6 }, () => ({ width: 1, height: 1, data: new Uint8Array(4) })));
  t.after(() => cube.dispose());
  scene.background = cube;
  const warm = () => renderer.preparePipelines(scene, camera);
  const first = warm();
  const second = warm();
  await started(gpu);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(gpu.asyncCalls.length, 1);
  const both = Promise.all([first, second].map(p => assert.rejects(p, { code: 'WORLD3D_SHADER_FAILED' })));
  gpu.asyncCalls[0].reject(Error('skybox unavailable'));
  await both;
  recordCompiles(gpu);
  assert.equal(await warm(), true);
  assert.equal(gpu.asyncCalls.length, 2);
});

test('A refused refill stops new submissions and permits retry after late successes', async t => {
  const { gpu, renderer, scene, camera, geometry } = await setup(t);
  for (let i = 1; i <= 11; i++) {
    const material = createStandardMaterial3D({});
    material.polygonOffset = [i, 1];
    scene.addChild(new Mesh3D(geometry, material));
    t.after(() => material.dispose());
  }
  const failure = assert.rejects(renderer.preparePipelines(scene, camera), { code: 'WORLD3D_SHADER_FAILED' });
  await started(gpu);
  gpu.asyncCalls[2].resolve(gpu.asyncCalls[2]);
  for (let i = 0; i < 100 && gpu.asyncCalls.length < 9; i++) await new Promise(resolve => setTimeout(resolve, 3));
  assert.equal(gpu.asyncCalls.length, 9);
  gpu.asyncCalls[8].reject(Error('refused'));
  await failure;
  assert.equal(gpu.asyncCalls.length, 9);
  gpu.finish();
  recordCompiles(gpu);
  assert.equal(await renderer.preparePipelines(scene, camera), true);
  assert.equal(gpu.asyncCalls.length, 13);
  renderer.render(scene, camera);
  assert.equal(gpu.syncCalls.length, 0);
});

test('WebGPU warmup is bounded and stale completions cannot populate a restored device cache', async t => {
  const { gpu, renderer, scene, camera, geometry } = await setup(t);
  for (let i = 1; i <= 12; i++) {
    const material = createStandardMaterial3D({});
    material.polygonOffset = [i, 1];
    scene.addChild(new Mesh3D(geometry, material));
    t.after(() => material.dispose());
  }
  const failure = assert.rejects(renderer.preparePipelines(scene, camera), { code: 'WORLD3D_CONTEXT_LOST' });
  await started(gpu);
  assert.equal(gpu.asyncCalls.length, 8);
  gpu.lose();
  await failure;
  const next = recorder();
  await renderer.restoreDevice(next.device);
  gpu.finish();
  await Promise.resolve();
  recordCompiles(next);
  await renderer.preparePipelines(scene, camera);
  assert.equal(next.asyncCalls.length, 13);
  renderer.render(scene, camera);
  assert.equal(next.syncCalls.length, 0);
  assert.ok(next.bound.every(p => next.asyncCalls.includes(p)));
});

test('WebGPU reads all LOD candidates without selecting one and honors shadow-only layers', async t => {
  const { gpu, renderer, scene, camera, geometry, material, mesh } = await setup(t);
  const levels = new Lod3D();
  const second = createStandardMaterial3D({ opacity: 0.3, blending: 'multiply' });
  t.after(() => second.dispose());
  const far = new Mesh3D(geometry, second);
  levels.addLevel(mesh, 0).addLevel(far, 8);
  far.visible = false;
  scene.addChild(levels);
  scene.addChild(createDirectionalLight3D({ castShadow: true }).setPosition(0, 5, 4).lookAt(0, 0, 0));
  const other = createStandardMaterial3D({ alphaMode: 'mask' });
  t.after(() => other.dispose());
  const caster = new Mesh3D(geometry, other);
  camera.layerMask = 1;
  caster.layers = 2;
  scene.addChild(caster);
  recordCompiles(gpu);
  await renderer.preparePipelines(scene, camera);
  assert.equal(levels.currentLevel, -1);
  assert.equal(far.visible, false);
  const keys = gpu.asyncCalls.map(p => p.d.label);
  assert.ok(keys.some(k => k.includes('/multiply/')));
  assert.ok(keys.some(k => k.includes('alphaMask') && k.includes('/depth/')));
  assert.ok(!keys.some(k => k.includes('alphaMask') && k.includes('/canvas/')));
  for (const z of [5, 12]) {
    camera.setPosition(0, 0, z).lookAt(0, 0, 0);
    renderer.render(scene, camera);
    assert.equal(levels.currentLevel, z === 5 ? 0 : 1);
  }
  assert.equal(gpu.syncCalls.length, 0);
});

test('WebGPU binds the warmed strip format when a fresh index has the same version', async t => {
  const { gpu, renderer, scene, camera, geometry } = await setup(t);
  recordCompiles(gpu);
  geometry.topology = 'line-strip';
  for (const [indices, format] of [
    [new Uint16Array([0, 1, 2, 3]), 'uint16'],
    [new Uint32Array([3, 2, 1, 0]), 'uint32'],
    [new Uint16Array([2, 1, 0, 3]), 'uint16'],
    [undefined, undefined]
  ]) {
    geometry.setIndex(indices);
    gpu.indexFormats.length = 0;
    await renderer.preparePipelines(scene, camera);
    assert.equal(renderer.render(scene, camera), true);
    const bound = gpu.bound.at(-1);
    assert.equal(bound.d.primitive.stripIndexFormat, format);
    assert.deepEqual(gpu.indexFormats, format ? [format] : []);
    assert.ok(gpu.asyncCalls.includes(bound));
  }
  assert.equal(gpu.asyncCalls.length, 3);
  assert.equal(gpu.syncCalls.length, 0);
});

test('WebGPU binds the warmed topology even when the geometry layout is unchanged', async t => {
  const { gpu, renderer, scene, camera, geometry } = await setup(t);
  recordCompiles(gpu);
  for (const [topology, primitive] of [
    ['triangles', 'triangle-list'],
    ['lines', 'line-list'],
    ['points', 'point-list'],
    ['triangles', 'triangle-list']
  ]) {
    geometry.topology = topology;
    await renderer.preparePipelines(scene, camera);
    assert.equal(renderer.render(scene, camera), true);
    const bound = gpu.bound.at(-1);
    assert.equal(bound.d.primitive.topology, primitive);
    assert.ok(gpu.asyncCalls.includes(bound));
  }
  assert.equal(gpu.asyncCalls.length, 3);
  assert.equal(gpu.syncCalls.length, 0);
});

for (const batch of [false, true]) {
  test(`WebGPU warms the color pass after soft particle culling (batch and shadows: ${batch})`, async t => {
    const { gpu, renderer, scene, camera, geometry, material, mesh } = await setup(t);
    recordCompiles(gpu);
    material.alphaMode = 'mask';
    material.softness = 0.2;
    mesh.castShadow = batch;
    if (batch) for (let i = 1; i < 8; i++) scene.addChild(new Mesh3D(geometry, material));
    scene.addChild(createDirectionalLight3D({ castShadow: true }).setPosition(2, 5, 3).lookAt(0, 0, 0));
    const glass = createStandardMaterial3D({ opacity: 0.4 });
    t.after(() => glass.dispose());
    glass.softness = 0.3;
    // The only transparent mesh also supplies the only potential caster in the unbatched case.
    const particle = new Mesh3D(geometry, glass);
    particle.cullDistance = 1;
    scene.addChild(particle);
    await renderer.preparePipelines(scene, camera);
    assert.equal(renderer.render(scene, camera), true);
    const bound = gpu.bound.at(-1);
    assert.match(bound.d.label, /\/canvas\//);
    assert.equal(bound.d.label.includes('instancing'), batch);
    assert.equal(bound.d.label.includes('receiveShadow'), batch);
    assert.ok(!bound.d.label.includes('softDepth'));
    assert.ok(gpu.asyncCalls.includes(bound));
    assert.equal(gpu.syncCalls.length, 0);
  });
}

test('WebGPU selects the prepared depth bias after replacing a polygon offset', async t => {
  const { gpu, renderer, scene, camera, material } = await setup(t);
  recordCompiles(gpu);
  material.polygonOffset = [1, 2];
  renderer.render(scene, camera);
  material.polygonOffset = [1, 5];
  await renderer.preparePipelines(scene, camera);
  renderer.render(scene, camera);
  assert.equal(gpu.bound.at(-1).d.depthStencil.depthBias, 5);
  assert.ok(gpu.asyncCalls.includes(gpu.bound.at(-1)));
});
