// SPDX-License-Identifier: Apache-2.0
// Public SDK controls. The stand-in owns the allocations it records and never intercepts a browser device.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CubeTexture3D,
  InstancedMesh3D,
  Mesh3D,
  RenderTarget3D,
  Scene3D,
  Texture3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

function recorder() {
  const live = new Set();
  const loss = Promise.withResolvers();
  let mapping = Promise.resolve();
  const noop = () => {};
  const handle = fields => {
    const resource = { ...fields, destroy: () => live.delete(resource) };
    live.add(resource);
    return resource;
  };
  // An atlas resize must update every cached group that sampled the old texture.
  const pass = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'setBindGroup'
          ? (_index, group) => {
              for (const entry of group.entries)
                if (entry.resource.texture)
                  assert.ok(live.has(entry.resource.texture), 'cannot sample a destroyed texture');
            }
          : noop
    }
  );
  const device = {
    lost: loss.promise,
    limits: { maxTextureDimension2D: 4096, maxBufferSize: 1 << 27, maxUniformBufferBindingSize: 65536 },
    features: new Set(['texture-compression-bc']),
    queue: { writeBuffer: noop, writeTexture: noop, submit: noop },
    createBuffer: ({ size, usage }) =>
      handle({ size, usage, mapAsync: () => mapping, getMappedRange: () => new ArrayBuffer(size), unmap: noop }),
    createTexture: ({ size: [width, height, layers = 1], format, mipLevelCount = 1, sampleCount = 1 }) =>
      handle({
        width,
        height,
        layers,
        format,
        mipLevelCount,
        sampleCount,
        createView() {
          assert.ok(live.has(this), 'cannot view a destroyed texture');
          return { texture: this };
        }
      }),
    createBindGroup: ({ entries }) => ({ entries }),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createSampler: () => ({}),
    createShaderModule: () => ({}),
    createRenderPipeline: () => ({ getBindGroupLayout: () => ({}) }),
    createCommandEncoder: () => ({
      beginRenderPass({ colorAttachments, depthStencilAttachment }) {
        for (const attachment of [...colorAttachments, depthStencilAttachment]) {
          const texture = attachment?.view.texture;
          if (texture) assert.ok(live.has(texture), 'cannot render into a destroyed texture');
        }
        return pass;
      },
      copyTextureToBuffer: noop,
      finish: () => ({})
    })
  };
  return {
    live,
    device,
    lose: () => loss.resolve({ reason: 'unknown', message: 'forced loss' }),
    hold() {
      const pending = Promise.withResolvers();
      mapping = pending.promise;
      return pending;
    }
  };
}

async function setup(t, options = {}) {
  const original = Object.getOwnPropertyDescriptor(navigator, 'gpu');
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { getPreferredCanvasFormat: () => 'bgra8unorm' }
  });
  t.after(() => {
    if (original) Object.defineProperty(navigator, 'gpu', original);
    else Reflect.deleteProperty(navigator, 'gpu');
  });
  const gpu = recorder();
  const canvas = { width: 32, height: 16, getContext: () => context };
  const context = {
    configure() {},
    unconfigure() {},
    getCurrentTexture: () => ({ width: canvas.width, height: canvas.height, createView: () => ({}) })
  };
  const renderer = await createWebGPURenderer3D({ canvas, device: gpu.device, shadowAtlasSize: 64, ...options });
  t.after(() => renderer.dispose());
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 0, 5).lookAt(0, 0, 0);
  scene.addChild(camera);
  return { renderer, scene, camera, gpu };
}

// Compare with live native descriptors independently on frames with single-level uncompressed attachments.
function verifyLive(renderer, gpu) {
  const memory = renderer.memory;
  assert.ok(memory);
  const categories = Object.values(memory.byCategory);
  assert.equal(
    categories.reduce((sum, row) => sum + row.bytes, 0),
    memory.usedBytes
  );
  assert.equal(
    categories.reduce((sum, row) => sum + row.count, 0),
    gpu.live.size
  );
  let total = 0;
  for (const r of gpu.live) {
    if (r.size !== undefined) total += r.size;
    else {
      assert.equal(r.mipLevelCount, 1);
      total += r.width * r.height * r.sampleCount * r.layers * (r.format === 'rgba16float' ? 8 : 4);
    }
  }
  assert.equal(memory.usedBytes, total);
  assert.ok(memory.peakBytes >= total);
  return memory;
}

test('budget is optional and advisory, with exact threshold and immutable snapshots', async t => {
  const { renderer, gpu, scene, camera } = await setup(t);
  const initial = verifyLive(renderer, gpu);
  assert.equal(initial.budgetBytes, undefined);
  assert.equal(initial.overBudget, false);
  assert.equal(initial.excessBytes, 0);
  assert.ok(initial.usedBytes > 0);
  assert.ok(Object.isFrozen(initial) && Object.isFrozen(initial.byCategory));
  assert.ok(Object.values(initial.byCategory).every(Object.isFrozen));
  const equal = await createWebGPURenderer3D({
    device: gpu.device,
    canvas: renderer.canvas,
    memoryBudgetBytes: initial.usedBytes
  });
  assert.equal(equal.memory.overBudget, false);
  equal.dispose();
  const small = await createWebGPURenderer3D({ device: gpu.device, canvas: renderer.canvas, memoryBudgetBytes: 0 });
  t.after(() => small.dispose());
  assert.equal(small.render(scene, camera), true);
  assert.equal(small.memory.overBudget, true);
  assert.equal(small.memory.excessBytes, small.memory.usedBytes);
  assert.deepEqual(renderer.memory, initial);
  small.dispose();
  assert.equal(small.memory.usedBytes, 0);
  assert.equal(small.memory.overBudget, false);
  assert.ok(small.memory.peakBytes > initial.usedBytes);
  for (const memoryBudgetBytes of [-1, 0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1])
    await assert.rejects(createWebGPURenderer3D({ device: gpu.device, canvas: renderer.canvas, memoryBudgetBytes }), {
      code: 'WORLD3D_INPUT_INVALID'
    });
  verifyLive(renderer, gpu);
});

test('shared resources, MSAA, post cache, resizing and disposal follow live allocations', async t => {
  const { renderer, scene, camera, gpu } = await setup(t);
  const geometry = createBoxGeometry3D({});
  const map = new Texture3D({ width: 3, height: 2, data: new Uint8Array(24) }, { mipmaps: false });
  const material = createUnlitMaterial3D({ map });
  const first = new Mesh3D(geometry, material);
  scene.addChild(first);
  const draw = () => {
    assert.equal(renderer.render(scene, camera), true);
    return verifyLive(renderer, gpu);
  };
  const single = draw();
  assert.equal(single.byCategory.textures.bytes, 24);
  assert.equal(single.byCategory.canvas.bytes, 32 * 16 * 4 * 8);
  assert.equal(single.byCategory.shadows.bytes, 64 * 64 * 4);
  assert.equal(single.byCategory.materials.count, 1);
  assert.ok(single.byCategory.geometry.bytes > 0);
  const sibling = new Mesh3D(geometry, material);
  scene.addChild(sibling);
  assert.deepEqual(draw(), single);
  first.visible = sibling.visible = false;
  assert.deepEqual(draw(), single, 'the idle cache still owns the resources');
  first.visible = true;
  renderer.setSize(8, 4);
  const smaller = draw();
  assert.equal(smaller.peakBytes, single.usedBytes);
  assert.equal(smaller.byCategory.canvas.bytes, 8 * 4 * 4 * 8);
  assert.equal(single.byCategory.canvas.bytes, 32 * 16 * 4 * 8);
  renderer.postProcess.enabled = true;
  renderer.postProcess.msaa = true;
  const post = draw();
  assert.ok(post.byCategory.post.bytes >= 8 * 4 * 12 * 4);
  assert.deepEqual(draw(), post);
  renderer.postProcess.enabled = false;
  assert.ok(draw().byCategory.post.bytes > 0);
  map.dispose();
  material.dispose();
  geometry.dispose();
  for (const category of ['geometry', 'textures', 'materials'])
    assert.equal(verifyLive(renderer, gpu).byCategory[category].bytes, 0);
  renderer.dispose();
  renderer.dispose();
  assert.equal(verifyLive(renderer, gpu).usedBytes, 0);
  assert.ok(renderer.memory.peakBytes >= post.usedBytes);
});

test('mip levels, cube faces and padded BC blocks use allocation sizes, replacing a version retires it', async t => {
  const { renderer, scene, camera } = await setup(t);
  const geometry = createBoxGeometry3D({});
  const map = new Texture3D({ width: 5, height: 3, data: new Uint8Array(60) });
  const material = createUnlitMaterial3D({ map });
  const cube = new CubeTexture3D(Array.from({ length: 6 }, () => ({ width: 4, height: 4, data: new Uint8Array(64) })));
  scene.background = cube;
  scene.addChild(new Mesh3D(geometry, material));
  renderer.render(scene, camera);
  const cubeBytes = 6 * (16 + 4 + 1) * 4;
  const before = renderer.memory;
  assert.equal(before.byCategory.textures.bytes, cubeBytes + (15 + 2 + 1) * 4);
  // BC3 is requested as 20 by 12. Its third level occupies two blocks even though only one was uploaded.
  map.setSource({
    width: 18,
    height: 10,
    format: 'bc3',
    levels: [15, 6, 1, 1, 1].map(n => new Uint8Array(n * 16))
  });
  renderer.render(scene, camera);
  const compressed = (15 + 6 + 2 + 1 + 1) * 16;
  assert.deepEqual(renderer.memory.byCategory.textures, { bytes: cubeBytes + compressed, count: 2 });
  assert.equal(renderer.memory.peakBytes, before.usedBytes + compressed);
  cube.dispose();
  assert.equal(renderer.memory.byCategory.textures.bytes, compressed);
  map.dispose();
  assert.equal(renderer.memory.byCategory.textures.bytes, 0);
  geometry.dispose();
  material.dispose();
});

test('instance streams keep their capacity until the renderer prunes idle entries', async t => {
  const { renderer, scene, camera, gpu } = await setup(t, { antialias: false });
  const geometry = createBoxGeometry3D({});
  const material = createUnlitMaterial3D({});
  const mesh = new InstancedMesh3D(geometry, material, 8);
  mesh.count = 2;
  scene.addChild(mesh);
  renderer.render(scene, camera);
  const first = verifyLive(renderer, gpu);
  assert.equal(first.byCategory.instances.bytes, 8 * 64);
  assert.equal(first.byCategory.canvas.bytes, 32 * 16 * 4);
  mesh.visible = false;
  renderer.render(scene, camera);
  assert.equal(renderer.memory.byCategory.instances.bytes, 8 * 64);
  for (let i = 0; i < 1200; i++) renderer.render(scene, camera);
  assert.equal(verifyLive(renderer, gpu).byCategory.instances.bytes, 0);
  geometry.dispose();
  material.dispose();
});

test('readback padding, in-flight overlap, rejected mapping and target resize are accounted independently', async t => {
  const { renderer, gpu } = await setup(t);
  const target = new RenderTarget3D(65, 3);
  const a = renderer.readRenderTargetPixels(target);
  const b = renderer.readRenderTargetPixels(target);
  const pending = verifyLive(renderer, gpu);
  assert.equal(pending.byCategory.readback.bytes, 2 * 512 * 3);
  assert.equal(pending.byCategory.targets.bytes, 65 * 3 * 8);
  await Promise.all([a, b]);
  assert.equal(verifyLive(renderer, gpu).byCategory.readback.count, 0);
  target.setSize(4, 2);
  const gate = gpu.hold();
  const copy = renderer.readRenderTargetPixels(target);
  assert.equal(verifyLive(renderer, gpu).byCategory.targets.bytes, 4 * 2 * 8);
  gate.reject(new Error('map failed'));
  await assert.rejects(copy, { code: 'WORLD3D_RESOURCE_FAILED' });
  target.dispose();
  const after = verifyLive(renderer, gpu);
  assert.equal(after.peakBytes, pending.usedBytes);
  assert.equal(after.byCategory.readback.bytes + after.byCategory.targets.bytes, 0);
});

test('loss clears usage, restoration is lazy and late readbacks cannot debit the new device', async t => {
  const { renderer, gpu, scene, camera } = await setup(t, { memoryBudgetBytes: 100 });
  const target = new RenderTarget3D(96, 96);
  const map = gpu.hold();
  const old = renderer.readRenderTargetPixels(target);
  const previous = verifyLive(renderer, gpu);
  gpu.lose();
  await gpu.device.lost;
  assert.equal(renderer.isDeviceLost, true);
  assert.equal(renderer.memory.usedBytes, 0);
  assert.equal(renderer.memory.overBudget, false);
  assert.equal(renderer.memory.peakBytes, previous.peakBytes);
  const next = recorder();
  await renderer.restoreDevice(next.device);
  assert.equal(verifyLive(renderer, next).byCategory.targets.count, 0);
  assert.equal(renderer.render(scene, camera, target), true);
  const restored = verifyLive(renderer, next);
  assert.equal(restored.byCategory.targets.count, 2);
  assert.equal(restored.budgetBytes, 100);
  map.reject(new Error('old device lost'));
  await assert.rejects(old, { code: 'WORLD3D_RESOURCE_FAILED' });
  assert.deepEqual(renderer.memory, restored);
  target.dispose();
  assert.equal(verifyLive(renderer, next).byCategory.targets.count, 0);
});

test('a failed upload retires only its provisional texture and the next draw can retry', async t => {
  const { renderer, scene, camera, gpu } = await setup(t);
  const geometry = createBoxGeometry3D({});
  const image = edge => ({ width: edge, height: edge, data: new Uint8Array(edge * edge * 4) });
  const map = new Texture3D(image(2), { mipmaps: false });
  const material = createUnlitMaterial3D({ map });
  scene.addChild(new Mesh3D(geometry, material));
  renderer.render(scene, camera);
  const original = verifyLive(renderer, gpu);
  map.setSource(image(4));
  const write = gpu.device.queue.writeTexture;
  gpu.device.queue.writeTexture = () => {
    throw Error('refused upload');
  };
  assert.throws(() => renderer.render(scene, camera), /refused upload/);
  assert.equal(verifyLive(renderer, gpu).usedBytes, original.usedBytes);
  gpu.device.queue.writeTexture = write;
  renderer.render(scene, camera);
  assert.deepEqual(verifyLive(renderer, gpu).byCategory.textures, { count: 1, bytes: 64 });
  map.dispose();
  geometry.dispose();
  material.dispose();
  renderer.dispose();
  assert.equal(verifyLive(renderer, gpu).usedBytes, 0);
});

test('a partial device rebuild releases borrowed allocations and allows a fresh retry', async t => {
  const { renderer, gpu } = await setup(t);
  gpu.lose();
  await gpu.device.lost;
  const failed = recorder();
  failed.device.createTexture = () => {
    throw Error('failed restore');
  };
  await assert.rejects(renderer.restoreDevice(failed.device), { code: 'WORLD3D_CONTEXT_LOST' });
  assert.equal(renderer.memory.usedBytes, 0);
  assert.equal(failed.live.size, 0);
  const next = recorder();
  await renderer.restoreDevice(next.device);
  assert.ok(verifyLive(renderer, next).usedBytes > 0);
});

test('a refused depth allocation does not strand the new color target', async t => {
  const { renderer, gpu } = await setup(t);
  const target = new RenderTarget3D(8, 8);
  const create = gpu.device.createTexture;
  gpu.device.createTexture = descriptor => {
    if (descriptor.format === 'depth24plus') throw Error('depth unavailable');
    return create(descriptor);
  };
  await assert.rejects(renderer.readRenderTargetPixels(target), /depth unavailable/);
  assert.equal(verifyLive(renderer, gpu).byCategory.targets.count, 0);
  gpu.device.createTexture = create;
  await renderer.readRenderTargetPixels(target);
  assert.equal(verifyLive(renderer, gpu).byCategory.targets.count, 2);
  target.dispose();
});

test('disposal during a pending map leaves only the staging allocation until completion', async t => {
  const { renderer, gpu } = await setup(t);
  const target = new RenderTarget3D(8, 4);
  const gate = gpu.hold();
  const pending = renderer.readRenderTargetPixels(target);
  renderer.dispose();
  assert.equal(verifyLive(renderer, gpu).usedBytes, 4 * 256);
  gate.resolve();
  await pending;
  assert.equal(verifyLive(renderer, gpu).usedBytes, 0);
  target.dispose();
});

test('morph storage follows the geometry and is shared across meshes and retired on layout change', async t => {
  const { renderer, scene, camera, gpu } = await setup(t);
  const geometry = createBoxGeometry3D({});
  const material = createUnlitMaterial3D({});
  const delta = new Float32Array(geometry.vertexCount * 3);
  geometry.setMorphTargets([{ name: 'bend', position: delta, normal: delta }]);
  scene.addChild(new Mesh3D(geometry, material));
  scene.addChild(new Mesh3D(geometry, material));
  renderer.render(scene, camera);
  assert.deepEqual(verifyLive(renderer, gpu).byCategory.animation, { bytes: geometry.vertexCount * 2 * 16, count: 1 });
  geometry.setMorphTargets([]);
  renderer.render(scene, camera);
  assert.equal(verifyLive(renderer, gpu).byCategory.animation.bytes, 0);
  geometry.dispose();
  material.dispose();
});

test('a refused multisampled depth attachment releases the unpaired HDR color image', async t => {
  const { renderer, scene, camera, gpu } = await setup(t);
  renderer.postProcess.enabled = true;
  renderer.postProcess.msaa = true;
  const create = gpu.device.createTexture;
  gpu.device.createTexture = descriptor => {
    if (descriptor.sampleCount === 4 && descriptor.format === 'depth24plus') throw Error('MSAA depth failed');
    return create(descriptor);
  };
  assert.throws(() => renderer.render(scene, camera), /MSAA depth failed/);
  assert.equal(verifyLive(renderer, gpu).byCategory.post.bytes, 8, 'only the two fallback texels remain');
  gpu.device.createTexture = create;
  renderer.render(scene, camera);
  renderer.dispose();
  assert.equal(verifyLive(renderer, gpu).usedBytes, 0);
});

function addBoxes(scene, count = 1) {
  const geometry = createBoxGeometry3D({});
  const material = createUnlitMaterial3D({ alphaMode: 'blend' });
  for (let i = 0; i < count; i++) scene.addChild(new Mesh3D(geometry, material));
  return material;
}

for (const stream of ['position', 'surface']) {
  test(`a failed ${stream} upload is released and retried on the next draw`, async t => {
    const { renderer, gpu, scene, camera } = await setup(t);
    addBoxes(scene);
    const write = gpu.device.queue.writeBuffer;
    let vertices = 0;
    gpu.device.queue.writeBuffer = (buffer, ...args) => {
      if (buffer.usage & 32 && ++vertices === (stream === 'position' ? 1 : 2)) throw Error('vertex upload refused');
      write(buffer, ...args);
    };
    assert.throws(() => renderer.render(scene, camera), /vertex upload refused/);
    // The box uploads 24 positions and 36 Uint16 indices before either of its two surface streams.
    assert.deepEqual(
      verifyLive(renderer, gpu).byCategory.geometry,
      stream === 'position' ? { count: 0, bytes: 0 } : { count: 2, bytes: 24 * 12 + 36 * 2 }
    );
    gpu.device.queue.writeBuffer = write;
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(verifyLive(renderer, gpu).byCategory.geometry, { count: 4, bytes: 24 * (12 + 12 + 8) + 36 * 2 });
    renderer.dispose();
    assert.equal(verifyLive(renderer, gpu).usedBytes, 0);
  });
}

test('soft depth keeps the old pair if its replacement parameter buffer fails', async t => {
  const { renderer, gpu, scene, camera } = await setup(t);
  addBoxes(scene).softness = 1;
  renderer.render(scene, camera);
  const initial = verifyLive(renderer, gpu);
  assert.equal(initial.byCategory.targets.bytes, 32 * 16 * 4);
  const create = gpu.device.createBuffer;
  gpu.device.createBuffer = descriptor => {
    if (descriptor.size === 128) throw Error('depth parameters refused');
    return create(descriptor);
  };
  renderer.setSize(16, 8);
  assert.throws(() => renderer.render(scene, camera), /depth parameters refused/);
  assert.deepEqual(verifyLive(renderer, gpu).byCategory, initial.byCategory);
  gpu.device.createBuffer = create;
  assert.equal(renderer.render(scene, camera), true);
  assert.equal(verifyLive(renderer, gpu).byCategory.targets.bytes, 16 * 8 * 4);
  renderer.dispose();
  assert.equal(verifyLive(renderer, gpu).usedBytes, 0);
});

for (const fault of ['canvas color', 'FXAA texture', 'FXAA view']) {
  test(`${fault} resize failure permits both the original size and a retry`, async t => {
    const { renderer, gpu, scene, camera } = await setup(t);
    const post = fault !== 'canvas color';
    renderer.postProcess.enabled = post;
    renderer.postProcess.fxaa = post;
    const category = post ? 'post' : 'canvas';
    const draw = width => {
      renderer.setSize(width, width / 2);
      assert.equal(renderer.render(scene, camera), true);
      return verifyLive(renderer, gpu).byCategory[category];
    };
    const initial = draw(32);
    const original = [...gpu.live].find(texture => texture.width === 32 && texture.format === 'rgba8unorm');
    if (post) assert.ok(original);
    const create = gpu.device.createTexture;
    gpu.device.createTexture = descriptor => {
      if (descriptor.size[0] !== 16 || descriptor.format !== (post ? 'rgba8unorm' : 'bgra8unorm'))
        return create(descriptor);
      if (fault !== 'FXAA view') throw Error('resize refused');
      const texture = create(descriptor);
      texture.createView = () => {
        throw Error('resize refused');
      };
      return texture;
    };
    assert.throws(() => draw(16), /resize refused/);
    const failed = verifyLive(renderer, gpu);
    if (post) {
      assert.ok(gpu.live.has(original));
      assert.ok(![...gpu.live].some(texture => texture.width === 16 && texture.format === 'rgba8unorm'));
    } else assert.deepEqual(failed.byCategory.canvas, { bytes: 0, count: 0 });
    gpu.device.createTexture = create;
    assert.deepEqual(draw(32), initial);
    assert.ok(draw(16).bytes < initial.bytes);
    renderer.dispose();
    assert.equal(verifyLive(renderer, gpu).usedBytes, 0);
  });
}

for (const fault of ['buffer', 'bind group']) {
  test(`object ${fault} growth failure keeps capacity and staging consistent for retry`, async t => {
    const { renderer, gpu, scene, camera } = await setup(t);
    // Transparent boxes stay separate and exceed the initial 256 object records.
    addBoxes(scene, 270);
    const before = renderer.memory.byCategory.internal;
    const create = gpu.device.createBuffer;
    const bind = gpu.device.createBindGroup;
    let replacement;
    gpu.device.createBuffer = descriptor => {
      if (descriptor.size !== 512 * 256) return create(descriptor);
      if (fault === 'buffer') throw Error('growth refused');
      replacement = create(descriptor);
      return replacement;
    };
    gpu.device.createBindGroup = descriptor => {
      if (replacement && descriptor.entries[0].resource.buffer === replacement) throw Error('growth refused');
      return bind(descriptor);
    };
    assert.throws(() => renderer.render(scene, camera), /growth refused/);
    assert.deepEqual(verifyLive(renderer, gpu).byCategory.internal, before);
    gpu.device.createBuffer = create;
    gpu.device.createBindGroup = bind;
    assert.equal(renderer.render(scene, camera), true);
    assert.equal(renderer.info.drawCalls, 270);
    assert.equal(verifyLive(renderer, gpu).byCategory.internal.bytes, before.bytes + 256 * 256);
    renderer.dispose();
    assert.equal(verifyLive(renderer, gpu).usedBytes, 0);
  });
}

test('a shadow-free view starts with a minimal binding and later views reuse one full atlas', async t => {
  const { renderer, scene, camera, gpu } = await setup(t, { shadows: false });
  const draw = () => {
    assert.ok(renderer.render(scene, camera));
    return verifyLive(renderer, gpu).byCategory.shadows;
  };
  assert.deepEqual(draw(), { count: 1, bytes: 4 });
  renderer.shadowsEnabled = true;
  const full = draw();
  assert.deepEqual(full, { count: 1, bytes: 64 * 64 * 4 });
  renderer.shadowsEnabled = false;
  assert.deepEqual(draw(), full);
  renderer.shadowsEnabled = true;
  assert.deepEqual(draw(), full);
});
