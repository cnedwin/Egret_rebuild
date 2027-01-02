// SPDX-License-Identifier: Apache-2.0
// A World3D renderer and app go on through a lost graphics device, through the public entries: the WebGPU renderer
// takes another device and makes its objects again from the scene, and an app asks for that device by itself and
// keeps its frame loop; a WebGL2 app draws again once its context is restored. The devices are stand-ins that record
// what they are asked and are lost when told to; pixels and native loss need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Mesh3D,
  PlanarReflection3D,
  RenderTarget3D,
  Scene3D,
  Texture3D,
  createBoxGeometry3D,
  createDirectionalLight3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D
} from '@egret/engine/world3d';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';

/** Wait, a few milliseconds at a time and for at most `limitMs`, until `condition` holds. */
async function until(condition, what, limitMs = 1000) {
  const end = performance.now() + limitMs;
  while (!condition() && performance.now() < end) await new Promise(resolve => setTimeout(resolve, 2));
  assert.ok(condition(), what);
}

/** Put `value` in place of a global for the rest of the test. */
function stand(t, name, value, owner = globalThis) {
  const previous = Object.getOwnPropertyDescriptor(owner, name);
  Object.defineProperty(owner, name, { configurable: true, writable: true, value });
  t.after(() => (previous ? Object.defineProperty(owner, name, previous) : Reflect.deleteProperty(owner, name)));
}

/**
 * A WebGPU device that records the textures, buffers and passes it makes, and is lost when `lose()` is called or
 * when it is destroyed, as a browser's device is.
 */
function gpuDevice(name) {
  const record = { name, textures: [], buffers: [], passes: [], destroyed: 0 };
  let resolveLost;
  const lost = new Promise(resolve => (resolveLost = resolve));
  const anything = () =>
    new Proxy(function () {}, {
      get: (_target, key) => (key === 'then' ? undefined : anything()),
      apply: () => anything()
    });
  const texture = descriptor => {
    const made = {
      device: name,
      descriptor,
      width: descriptor.size[0],
      height: descriptor.size[1] ?? 1,
      format: descriptor.format,
      mipLevelCount: descriptor.mipLevelCount ?? 1,
      createView: () => ({ texture: made }),
      destroy() {}
    };
    record.textures.push(made);
    return made;
  };
  const device = new Proxy(
    {
      lost,
      limits: new Proxy({ maxTextureDimension2D: 4096 }, { get: (target, key) => target[key] ?? 65536 }),
      features: new Set(),
      queue: { writeBuffer() {}, writeTexture() {}, submit() {}, copyExternalImageToTexture() {} },
      createTexture: texture,
      createBuffer(descriptor) {
        const made = { device: name, size: descriptor.size, destroy() {} };
        record.buffers.push(made);
        return made;
      },
      createRenderPipeline: descriptor => ({ device: name, descriptor, getBindGroupLayout: () => ({}) }),
      createCommandEncoder: () =>
        new Proxy(
          {
            beginRenderPass(descriptor) {
              const pass = { descriptor, draws: 0 };
              record.passes.push(pass);
              return new Proxy(
                { draw: () => pass.draws++, drawIndexed: () => pass.draws++ },
                { get: (target, key) => target[key] ?? (() => undefined) }
              );
            },
            finish: () => ({})
          },
          { get: (target, key) => target[key] ?? (() => {}) }
        ),
      destroy() {
        record.destroyed++;
        resolveLost({ reason: 'destroyed', message: name + ' destroyed' });
      }
    },
    {
      get: (target, key) =>
        key === 'createRenderPipelineAsync'
          ? undefined
          : key in target
            ? target[key]
            : key === 'then'
              ? undefined
              : () => anything()
    }
  );
  return {
    device,
    record,
    lose(message = name + ' lost') {
      resolveLost({ reason: 'unknown', message });
    }
  };
}

/** navigator.gpu with an adapter that hands out the next of `devices`, or none once they run out. */
function gpuNavigator(t, devices) {
  const handed = [];
  const gpu = {
    adapters: 0,
    getPreferredCanvasFormat: () => 'rgba8unorm',
    async requestAdapter() {
      gpu.adapters++;
      return {
        features: new Set(),
        async requestDevice() {
          const next = devices.shift();
          if (!next) throw new Error('no device');
          handed.push(next);
          return next.device;
        }
      };
    }
  };
  stand(t, 'gpu', gpu, navigator);
  return { gpu, handed };
}

function gpuCanvas() {
  const context = {
    configured: [],
    configure(options) {
      this.configured.push(options.device);
    },
    unconfigure() {},
    getCurrentTexture: () => ({ width: 32, height: 16, createView: () => ({}) })
  };
  return { canvas: { width: 32, height: 16, getContext: () => context }, context };
}

function boxScene() {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 3, 6).lookAt(0, 0, 0);
  scene.addChild(camera);
  const geometry = createBoxGeometry3D({}),
    material = createStandardMaterial3D({});
  const box = new Mesh3D(geometry, material);
  box.castShadow = true;
  scene.addChild(box);
  const sun = createDirectionalLight3D({ castShadow: true });
  sun.setPosition(3, 6, 2).lookAt(0, 0, 0);
  scene.addChild(sun);
  return {
    scene,
    camera,
    sun,
    material,
    dispose() {
      geometry.dispose();
      material.dispose();
    }
  };
}

/** requestAnimationFrame that the test steps by hand. */
function frames(t) {
  let next;
  stand(t, 'requestAnimationFrame', callback => {
    next = callback;
    return 1;
  });
  stand(t, 'cancelAnimationFrame', () => {
    next = undefined;
  });
  let time = 0;
  return {
    get scheduled() {
      return next !== undefined;
    },
    step(count = 1, milliseconds = 16) {
      for (let i = 0; i < count; i++) {
        const callback = next;
        assert.ok(callback, 'a frame is scheduled');
        next = undefined;
        callback((time += milliseconds));
      }
    }
  };
}

test('DR01 a WebGPU renderer that lost its device draws on with a device it is given, its objects made again', async t => {
  const first = gpuDevice('first'),
    second = gpuDevice('second');
  gpuNavigator(t, []);
  const { canvas, context } = gpuCanvas();
  const told = [];
  const renderer = await webgpu.createWebGPURenderer3D({
    canvas,
    device: first.device,
    onDeviceLost: message => told.push(message)
  });
  const { scene, camera, dispose } = boxScene();
  try {
    await assert.rejects(renderer.restoreDevice(second.device), { code: 'WORLD3D_INPUT_INVALID' });
    assert.equal(renderer.render(scene, camera), true);
    const drawnBefore = first.record.passes.length;
    assert.ok(drawnBefore > 0);
    first.lose('the driver was reset');
    await until(() => renderer.isDeviceLost, 'the loss is seen');
    assert.deepEqual(told, ['the driver was reset']);
    assert.equal(renderer.render(scene, camera), false, 'nothing is drawn while lost');
    assert.equal(first.record.passes.length, drawnBefore);
    await renderer.restoreDevice(second.device);
    assert.equal(renderer.isDeviceLost, false);
    assert.equal(renderer.device, second.device);
    assert.deepEqual(context.configured, [first.device, second.device], 'the canvas is given the new device');
    assert.equal(renderer.render(scene, camera), true);
    assert.ok(
      second.record.passes.some(pass => pass.draws > 0),
      'the scene is drawn on the new device'
    );
    assert.ok(
      second.record.textures.some(texture => texture.format === 'depth32float'),
      'with a shadow atlas of its own'
    );
    assert.equal(first.record.passes.length, drawnBefore, 'and nothing more on the lost one');
    // A second loss is told again and can be recovered from again.
    second.lose();
    await until(() => renderer.isDeviceLost, 'the second loss is seen');
    assert.equal(told.length, 2);
    // The caller keeps a device it gave.
    renderer.dispose();
    assert.equal(second.record.destroyed, 0);
    await assert.rejects(renderer.restoreDevice(), { code: 'WORLD3D_DISPOSED' });
  } finally {
    renderer.dispose();
    dispose();
  }
});

test('DR02 without a device given, the renderer asks the browser for one and owns it', async t => {
  const first = gpuDevice('first'),
    second = gpuDevice('second');
  const { gpu } = gpuNavigator(t, [first, second]);
  const { canvas } = gpuCanvas();
  const renderer = await webgpu.createWebGPURenderer3D({ canvas });
  const { scene, camera, dispose } = boxScene();
  try {
    assert.equal(renderer.device, first.device);
    // A device the app destroys is lost like any other.
    first.device.destroy();
    await until(() => renderer.isDeviceLost, 'the loss is seen');
    const restoring = [renderer.restoreDevice(), renderer.restoreDevice()];
    assert.equal(restoring[0], restoring[1], 'calls while one runs share it');
    await restoring[0];
    assert.equal(gpu.adapters, 2);
    assert.equal(renderer.device, second.device);
    assert.equal(renderer.render(scene, camera), true);
    renderer.dispose();
    assert.equal(second.record.destroyed, 1, 'a device the renderer asked for is destroyed with it');
  } finally {
    renderer.dispose();
    dispose();
  }
  // With no device to be had, the renderer stays lost and another call may try again.
  const only = gpuDevice('only');
  gpuNavigator(t, [only]);
  const lonely = await webgpu.createWebGPURenderer3D({ canvas: gpuCanvas().canvas });
  try {
    only.lose();
    await until(() => lonely.isDeviceLost, 'the loss is seen');
    await assert.rejects(lonely.restoreDevice(), { code: 'WORLD3D_CONTEXT_UNAVAILABLE' });
    assert.equal(lonely.isDeviceLost, true);
  } finally {
    lonely.dispose();
  }
});

test('DR03 a WebGPU app keeps its frame loop through a lost device and draws on with another', async t => {
  const devices = ['first', 'second', 'third'].map(gpuDevice);
  const [first, second] = devices;
  const { gpu } = gpuNavigator(t, [...devices]);
  const { canvas } = gpuCanvas();
  const loop = frames(t);
  const lost = [],
    errors = [],
    outcomes = [];
  const made = await webgpu.createWorld3DApp(canvas, {
    backend: 'webgpu',
    quality: 'low',
    dynamicResolution: false,
    onDeviceLost: message => lost.push(message),
    onError: cause => errors.push(cause)
  });
  const { scene, camera, dispose } = boxScene();
  try {
    assert.equal(made.backend, 'webgpu');
    made.show(scene, camera, { onFrameTiming: sample => outcomes.push(sample.outcome) });
    loop.step(3);
    assert.ok(outcomes.includes('rendered'));
    first.lose('the GPU process restarted');
    await until(() => made.renderer.isDeviceLost === false && made.renderer.device === second.device, 'replaced');
    assert.deepEqual(lost, ['the GPU process restarted']);
    assert.ok(gpu.adapters >= 3, 'one adapter to look with, one for the device, one for its replacement');
    outcomes.length = 0;
    loop.step(3);
    assert.ok(loop.scheduled, 'the loop is still running');
    assert.ok(outcomes.includes('rendered'), 'and draws again');
    assert.ok(second.record.passes.some(pass => pass.draws > 0));
    assert.deepEqual(errors, []);
  } finally {
    made.dispose();
    dispose();
  }
});

test('DR04 a WebGPU app that cannot get another device tells onError and keeps its loop', {
  timeout: 20000
}, async t => {
  const only = gpuDevice('only');
  gpuNavigator(t, [only]);
  const { canvas } = gpuCanvas();
  const loop = frames(t);
  const errors = [],
    outcomes = [];
  const app = await webgpu.createWorld3DApp(canvas, {
    backend: 'webgpu',
    quality: 'low',
    dynamicResolution: false,
    onError: cause => errors.push(cause)
  });
  const { scene, camera, dispose } = boxScene();
  try {
    app.show(scene, camera, { onFrameTiming: sample => outcomes.push(sample.outcome) });
    loop.step(2);
    only.lose();
    await until(() => errors.length > 0, 'the failure is told', 4000);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, 'WORLD3D_CONTEXT_LOST');
    outcomes.length = 0;
    loop.step(2);
    assert.ok(loop.scheduled);
    assert.deepEqual(outcomes, ['refused', 'refused']);
  } finally {
    app.dispose();
    dispose();
  }
});

/** A WebGL2 context whose calls answer and are counted, lost and restored on demand. */
function glContext() {
  const canvas = new EventTarget();
  let lost = false,
    draws = 0;
  const constants = new Map();
  const state = new Map();
  const known = {
    get drawingBufferWidth() {
      return canvas.width;
    },
    get drawingBufferHeight() {
      return canvas.height;
    },
    canvas,
    getExtension: () => null,
    getParameter: parameter => (parameter === gl.MAX_TEXTURE_SIZE ? 4096 : (state.get(parameter) ?? null)),
    isContextLost: () => lost,
    checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    getProgramParameter: (_program, parameter) => (parameter === gl.ACTIVE_UNIFORMS ? 0 : true),
    getShaderParameter: () => true,
    getUniformBlockIndex: () => gl.INVALID_INDEX,
    getActiveUniform: () => null,
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    bindFramebuffer(target, framebuffer) {
      state.set(gl.DRAW_FRAMEBUFFER_BINDING, framebuffer);
    },
    drawElements: () => draws++,
    drawArrays: () => draws++
  };
  let serial = 0;
  const gl = new Proxy(known, {
    get(target, name) {
      if (name in target) return target[name];
      if (typeof name !== 'string') return undefined;
      if (/^[A-Z][A-Z0-9_]*$/.test(name)) {
        if (!constants.has(name)) constants.set(name, 0x10000 + constants.size);
        return constants.get(name);
      }
      return () => (name.startsWith('create') ? { serial: ++serial } : undefined);
    }
  });
  canvas.getContext = kind => (kind === 'webgl2' ? gl : null);
  canvas.width = 32;
  canvas.height = 16;
  return {
    canvas,
    get draws() {
      return draws;
    },
    lose() {
      lost = true;
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    },
    restore() {
      lost = false;
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    }
  };
}

test('DR05 a WebGL2 app keeps its frame loop through a lost context and draws again once it is restored', async t => {
  const context = glContext();
  const loop = frames(t);
  const lost = [],
    errors = [],
    outcomes = [];
  const app = await webgl2.createWorld3DApp(context.canvas, {
    backend: 'webgl2',
    quality: 'low',
    dynamicResolution: false,
    onDeviceLost: message => lost.push(message),
    onError: cause => errors.push(cause)
  });
  const { scene, camera, dispose } = boxScene();
  try {
    app.show(scene, camera, { onFrameTiming: sample => outcomes.push(sample.outcome) });
    loop.step(2);
    assert.ok(context.draws > 0);
    context.lose();
    outcomes.length = 0;
    loop.step(2);
    assert.deepEqual(outcomes, ['refused', 'refused']);
    assert.deepEqual(lost, ['context lost']);
    context.restore();
    const before = context.draws;
    outcomes.length = 0;
    loop.step(2);
    assert.deepEqual(outcomes, ['rendered', 'rendered']);
    assert.ok(context.draws > before);
    assert.ok(loop.scheduled);
    assert.deepEqual(errors, []);
  } finally {
    app.dispose();
    dispose();
  }
});

// Record the sampler reaching a material's base map, separately from render targets and the mip-generation passes.
function mapProbe(t, backend) {
  const uploads = [];
  const levels = [];
  if (backend === 'webgl2') {
    const { canvas } = glContext();
    const gl = canvas.getContext('webgl2');
    let bound;
    Object.assign(gl, {
      getExtension: name => (name === 'WEBGL_compressed_texture_etc' ? {} : null),
      compressedTexImage2D() {
        bound.map = true;
      },
      getProgramParameter: (_program, parameter) => (parameter === gl.ACTIVE_UNIFORMS ? 1 : true),
      getActiveUniform: () => ({ name: 'uMap' }),
      getUniformLocation: () => ({}),
      bindTexture(target, texture) {
        if (target === gl.TEXTURE_2D) bound = texture;
      },
      texImage2D(...args) {
        const pixels = args.at(-1);
        if (!(pixels instanceof Uint8Array) || pixels.length < 1024) return;
        bound.map = true;
        uploads.push(pixels.buffer);
      },
      texParameterf(target, parameter, value) {
        if (target === gl.TEXTURE_2D && parameter === gl.TEXTURE_MIN_LOD && bound?.map) {
          levels.push(value);
        }
      }
    });
    return { canvas, uploads, levels };
  }
  const fake = gpuDevice('maps');
  fake.device.features.add('texture-compression-etc2');
  gpuNavigator(t, [fake]);
  fake.device.queue.writeTexture = ({ texture }, pixels) => {
    if (pixels.byteLength < 1024) return;
    texture.map = true;
    uploads.push(pixels);
  };
  fake.device.queue.copyExternalImageToTexture = (_source, { texture }) => {
    texture.map = true;
  };
  fake.device.createSampler = descriptor => descriptor;
  fake.device.createBindGroup = ({ entries }) => {
    if (entries[1]?.resource.texture?.map) levels.push(entries[2].resource.lodMinClamp ?? 0);
    return { entries };
  };
  return { canvas: gpuCanvas().canvas, uploads, levels };
}

// A 64 MiB host image puts the cache under pressure without fabricating a device memory reading.
// Keep the actual allocation handles, compressed copy extents, source bytes and retirement order.
async function residencyProbe(t, backend) {
  stand(t, 'matchMedia', () => ({ matches: true }));
  const state = { copies: [], retired: [], bound: [], hold: false, fail: false, throwCopy: false };
  let canvas, api, lose, restore;
  const copy = (handle, mip, width, data, bytes = data.byteLength) => {
    if (state.throwCopy) throw new Error('assigned compressed upload failure');
    state.copies.push({ handle, mip, width, marker: data[0], bytes });
  };
  if (backend === 'webgl2') {
    api = webgl2;
    const context = glContext();
    ({ canvas, lose, restore } = context);
    const gl = canvas.getContext('webgl2');
    let bound;
    Object.assign(gl, {
      getExtension: name => (name === 'WEBGL_compressed_texture_etc' ? {} : null),
      getProgramParameter: (_program, parameter) => (parameter === gl.ACTIVE_UNIFORMS ? 1 : true),
      getActiveUniform: () => ({ name: 'uMap' }),
      getUniformLocation: () => ({}),
      bindTexture(target, handle) {
        if (target === gl.TEXTURE_2D) bound = handle;
      },
      compressedTexSubImage2D(_target, mip, _x, _y, width, _height, _format, data) {
        copy(bound, mip, width, data);
        bound.compressed = true;
      },
      compressedTexImage2D(_target, mip, _format, width, _height, _border, data) {
        copy(bound, mip, width, data);
        bound.compressed = true;
      },
      drawElements() {
        if (bound?.compressed) state.bound.push(bound);
      },
      deleteTexture(handle) {
        state.retired.push(handle);
      },
      fenceSync: () => ({}),
      clientWaitSync(_sync, flags, timeout) {
        assert.equal(flags, 0);
        assert.equal(timeout, 0);
        return state.hold ? gl.TIMEOUT_EXPIRED : gl.CONDITION_SATISFIED;
      },
      getError: () => (state.fail ? gl.OUT_OF_MEMORY : gl.NO_ERROR)
    });
  } else {
    api = webgpu;
    const first = gpuDevice('first'),
      second = gpuDevice('second');
    gpuNavigator(t, [first, second]);
    canvas = gpuCanvas().canvas;
    lose = first.lose;
    for (const { device } of [first, second]) {
      device.features.add('texture-compression-etc2');
      device.queue.writeTexture = ({ texture, mipLevel }, data, layout, size) => {
        if (!texture.format.startsWith('etc2')) return;
        texture.destroy = () => state.retired.push(texture);
        copy(texture, mipLevel, size[0], new Uint8Array(data, layout.offset), layout.bytesPerRow * layout.rowsPerImage);
      };
      device.createBindGroup = ({ entries }) => {
        const handle = entries[1]?.resource.texture;
        if (handle?.format.startsWith('etc2')) state.bound.push(handle);
        return { entries };
      };
      device.pushErrorScope = () => {};
      device.popErrorScope = async () => (state.fail ? { message: 'assigned' } : null);
      device.queue.onSubmittedWorkDone = () =>
        state.hold
          ? new Promise(resolve => {
              state.resume = resolve;
            })
          : Promise.resolve();
    }
  }
  const app = await api.createWorld3DApp(canvas, { backend });
  const { scene, camera, material, dispose } = boxScene();
  const mesh = scene.children.find(node => node instanceof Mesh3D);
  const makeTexture = (source, options) => {
    const texture = new Texture3D(source, options);
    t.after(() => texture.dispose());
    return texture;
  };
  const source = {
    width: 1024,
    height: 1024,
    format: 'etc2-rgb8',
    levels: [0, 1, 2, 3].map(i => new Uint8Array((1024 >> i) ** 2 / 2).fill(10 + i))
  };
  const map = (material.map = makeTexture(source));
  function add(texture, options = {}) {
    const surface = createStandardMaterial3D({ map: texture, ...options });
    const item = scene.addChild(new Mesh3D(mesh.geometry, surface));
    t.after(() => surface.dispose());
    return item;
  }
  const large = makeTexture({ width: 4096, height: 4096 }, { mipmaps: false });
  const pressure = add(large);
  const draw = async (count = 1) => {
    for (let i = 0; i < count; i++) {
      assert.equal(app.renderer.render(scene, camera), true);
      await new Promise(resolve => setImmediate(resolve));
    }
  };
  const stats = () => app.renderer.info.textureResidency;
  t.after(() => {
    app.dispose();
    dispose();
  });
  const offscreen = target => app.renderer.render(scene, camera, target);
  return {
    app,
    scene,
    camera,
    source,
    map,
    pressure,
    large,
    draw,
    offscreen,
    add,
    stats,
    makeTexture,
    state,
    lose,
    restore,
    material
  };
}

for (const backend of ['webgl2', 'webgpu']) {
  test(backend + ' keeps early uploads through a long preparation with a different loading view', async t => {
    const { app, camera, material, source, pressure, makeTexture, stats, state, draw } = await residencyProbe(
      t,
      backend
    );
    material.map = undefined;
    await draw();
    const next = new Scene3D();
    for (let i = 0; i < 2; i++) {
      const surface = createStandardMaterial3D({ map: makeTexture(source), alphaMode: 'mask' });
      next.addChild(new Mesh3D(pressure.geometry, surface));
      t.after(() => surface.dispose());
    }
    let loadingFrames = 0;
    await app.renderer.prepareSceneTextures(next, camera, {
      maxBytesPerSlice: 4096,
      yieldFrame: async () => {
        if (stats().residentBytes > 64 * 1024 * 1024) loadingFrames++;
        await draw();
      }
    });
    assert.ok(loadingFrames > 120);
    assert.equal(stats().evictions, 0);
    const sent = state.copies.length;
    app.renderer.render(next, camera);
    assert.equal(state.copies.length, sent, 'both prepared chains survived until the first draw');
    await draw(124);
    assert.equal(stats().evictions, 2, 'the preparation released its claims');
  });

  test(backend + ' skips an oversized replacement when a smaller chain fits the same peak', async t => {
    const { app, scene, camera, material, add, makeTexture, stats, draw } = await residencyProbe(t, backend);
    const chain = edge =>
      makeTexture({
        width: edge,
        height: edge,
        format: 'etc2-rgba8',
        levels: Array.from(
          { length: 1 + Math.log2(edge) },
          (_, mip) => new Uint8Array(Math.ceil((edge >> mip) / 4) ** 2 * 16)
        )
      });
    // 68.5 MiB of ordinary pictures and 26.67 MiB of compressed chains. Only the 512 tail fits.
    add(makeTexture({ width: 1536, height: 768 }, { mipmaps: false }));
    material.map = chain(4096);
    const small = chain(2048);
    add(small);
    await app.renderer.prepareSceneTextures(scene, camera, { yieldFrame: async () => {} });
    const tail = small.source.levels.slice(2).reduce((sum, row) => sum + row.byteLength, 0);
    await draw(2);
    assert.equal(stats().pendingBytes, tail);
    await draw(5);
    assert.ok(stats().replacements >= 1);
    assert.ok(stats().peakBytes <= 96 * 1024 * 1024);
  });

  test(backend + ' rechecks disposal and cancellation before a resumed write', async t => {
    const { app, scene, camera, material, source, pressure, makeTexture, stats, state } = await residencyProbe(
      t,
      backend
    );
    pressure.visible = false;
    for (const dispose of [true, false]) {
      const texture = (material.map = makeTexture(source));
      const controller = new AbortController();
      const start = state.copies.length;
      await assert.rejects(
        app.renderer.prepareSceneTextures(scene, camera, {
          signal: controller.signal,
          maxBytesPerSlice: 4096,
          yieldFrame: async () => {
            if (state.copies.length === start + 1) {
              // Race the two promise continuations, after the poll but before the next batch.
              queueMicrotask(() => queueMicrotask(() => (dispose ? texture.dispose() : controller.abort())));
            }
          }
        }),
        { code: dispose ? 'WORLD3D_DISPOSED' : 'WORLD3D_RESOURCE_FAILED' }
      );
      assert.equal(state.copies.length - start, 1, 'no second write after retirement');
      assert.equal(stats().pendingBytes, 0);
      assert.equal(state.retired.filter(handle => handle === state.copies[start].handle).length, 1);
    }
  });

  test(backend + ' charges the allocated compressed extent while uploading only authored blocks', async t => {
    const { app, scene, camera, material, pressure, makeTexture, stats, state, draw } = await residencyProbe(
      t,
      backend
    );
    pressure.visible = false;
    const source = {
      width: 18,
      height: 18,
      format: 'etc2-rgba8',
      levels: [25, 9, 1, 1, 1].map(blocks => new Uint8Array(blocks * 16))
    };
    const texture = (material.map = makeTexture(source));
    const expected = backend === 'webgpu' ? 640 : 592;
    let pending = 0;
    await app.renderer.prepareSceneTextures(scene, camera, {
      yieldFrame: async () => {
        pending = Math.max(pending, stats().pendingBytes);
      }
    });
    assert.equal(
      state.copies.reduce((n, row) => n + row.bytes, 0),
      592
    );
    assert.equal(pending, expected);
    assert.equal(stats().residentBytes, expected);
    assert.equal(stats().peakBytes, expected);
    texture.dispose();
    assert.equal(stats().residentBytes, 0);
    material.map = makeTexture(source);
    await draw();
    assert.equal(stats().residentBytes, expected, 'a direct draw accounts for the same allocation');
  });

  test(
    backend + ' prepares a large static chain in rows, protects the current binding and retries a failed restoration',
    async t => {
      const { app, scene, camera, stats, draw, offscreen, pressure, state, material, makeTexture, large, add } =
        await residencyProbe(t, backend);
      const levels = Array.from({ length: 13 }, (_, mip) =>
        new Uint8Array(Math.ceil(Math.max(1, 4096 >> mip) / 4) ** 2 * 8).fill(mip + 1)
      );
      const full = levels.reduce((total, data) => total + data.length, 0);
      const small = full - levels[0].length - levels[1].length;
      const map = (material.map = makeTexture({ width: 4096, height: 4096, levels, format: 'etc2-rgb8' }));
      const other = add(map);
      const { renderer } = app;
      const budget = 512 * 1024;
      let cursor = 0,
        total = 0;
      const checkSlice = async () => {
        const bytes = state.copies.slice(cursor).reduce((sum, row) => sum + row.bytes, 0);
        if (bytes) {
          assert.equal(stats().pendingBytes, full, 'the whole allocation counts while only part has been sent');
          assert.equal(stats().residentBytes, 0);
        }
        assert.ok(bytes <= budget);
        total += bytes;
        cursor = state.copies.length;
      };
      pressure.visible = false;
      await renderer.prepareSceneTextures(scene, camera, { yieldFrame: checkSlice, maxBytesPerSlice: budget });
      assert.equal(total, full);
      assert.deepEqual(state.bound, [], 'warming does not draw');
      assert.equal(stats().residentBytes, full, 'shared by both materials');
      const original = state.copies[0].handle;
      assert.ok(state.copies.every(row => row.handle === original && row.marker === row.mip + 1));
      await renderer.prepareSceneTextures(scene, camera, { yieldFrame: checkSlice });
      await draw();
      assert.equal(state.copies.length, cursor, 'first binding already resident');
      assert.ok(state.bound.includes(original));
      const target = new RenderTarget3D(32, 16);
      t.after(() => target.dispose());
      pressure.visible = true;
      await draw(3);
      assert.equal(stats().pendingBytes, small);
      const stale = state.copies.at(-1).handle;
      other.material.alphaMode = 'mask';
      other.material.touch();
      offscreen(target);
      other.visible = false;
      await draw(3);
      assert.equal(stats().pendingBytes, 0);
      assert.ok(state.retired.includes(stale));
      assert.ok(!state.bound.includes(stale));
      assert.ok(!state.retired.includes(original), 'another view protected the full chain');
      await draw(14);
      assert.equal(stats().replacements, 1);
      assert.equal(stats().residentBytes, large.source.width ** 2 * 4 + small);
      const compact = state.copies.at(-1).handle;
      assert.ok(state.bound.includes(compact));
      pressure.visible = false;
      large.dispose();
      state.fail = true;
      await draw(6);
      assert.equal(stats().failures, 1);
      assert.equal(stats().pendingBytes, 0);
      assert.equal(stats().residentBytes, small);
      assert.ok(!state.retired.includes(compact));
      const failed = state.copies.at(-1).handle;
      assert.ok(state.retired.includes(failed));
      assert.ok(!state.bound.includes(failed));
      state.fail = false;
      const sent = stats().replacementUploadBytes;
      for (let frame = 0; frame < 160 && stats().replacements < 2; frame++) {
        const before = stats().replacementUploadBytes;
        await draw();
        assert.ok(stats().replacementUploadBytes - before <= 8 * 1024 * 1024);
      }
      assert.equal(stats().replacementUploadBytes - sent, full);
      assert.equal(stats().replacements, 2);
      assert.equal(stats().residentBytes, full);
      assert.equal(stats().peakBytes, 64 * 1024 * 1024 + full + small);
      assert.ok(stats().peakBytes <= 96 * 1024 * 1024);
      const restored = state.copies.at(-1).handle;
      assert.ok(state.bound.includes(restored));
      assert.ok(state.copies.filter(row => row.handle === restored).every(row => row.marker === row.mip + 1));
      map.dispose();
      for (const handle of [original, stale, compact, failed, restored])
        assert.equal(state.retired.filter(value => value === handle).length, 1);
      assert.equal(stats().residentBytes, 0);
    }
  );

  test(backend + ' counts both a first upload and a simultaneous automatic replacement', async t => {
    const { app, camera, stats, draw, state, source, makeTexture, pressure } = await residencyProbe(t, backend);
    await draw();
    const next = new Scene3D();
    const material = createStandardMaterial3D({ map: makeTexture(source) });
    next.addChild(new Mesh3D(pressure.geometry, material));
    t.after(() => material.dispose());
    const full = source.levels.reduce((size, data) => size + data.byteLength, 0);
    const small = source.levels[2].byteLength + source.levels[3].byteLength;
    const before = stats().residentBytes;
    let overlap = false;
    await app.renderer.prepareSceneTextures(next, camera, {
      maxBytesPerSlice: 65536,
      yieldFrame: async () => {
        if (overlap || !stats().pendingBytes) return;
        overlap = true;
        assert.equal(stats().pendingBytes, full);
        await draw();
        assert.equal(stats().pendingBytes, full + small);
        assert.equal(stats().peakBytes, before + full + small);
      }
    });
    assert.ok(overlap);
    assert.equal(stats().pendingBytes, small);
    assert.equal(stats().residentBytes, before + full);
    await draw(3);
    assert.equal(stats().pendingBytes, 0);
    assert.equal(stats().replacements, 1);
    assert.ok(state.retired.length > 0);
  });

  test(backend + ' keeps the old texture after a timed out first upload of an edited source', async t => {
    const { scene, camera, app, map, stats, pressure, state, draw, source } = await residencyProbe(t, backend);
    pressure.visible = false;
    await draw();
    const original = state.copies[0].handle;
    const full = stats().residentBytes;
    state.hold = true;
    map.setSource({ ...source, levels: source.levels.slice(0, 1) });
    const bytes = source.levels[0].byteLength;
    let turns = 0;
    await assert.rejects(
      app.renderer.prepareSceneTextures(scene, camera, {
        yieldFrame: async () => {
          if (!stats().pendingBytes) return;
          turns++;
          assert.equal(stats().residentBytes, full);
          assert.equal(stats().pendingBytes, bytes);
        }
      }),
      { code: 'WORLD3D_RESOURCE_FAILED' }
    );
    assert.ok(turns >= 120);
    const pending = state.copies.at(-1).handle;
    assert.ok(!state.bound.includes(pending));
    assert.ok(state.retired.includes(pending));
    assert.ok(!state.retired.includes(original));
    assert.equal(stats().peakBytes, full + bytes);
    assert.equal(stats().pendingBytes, 0);
    state.hold = false;
    state.resume?.();
    await app.renderer.prepareSceneTextures(scene, camera, { yieldFrame: async () => {} });
    assert.ok(state.retired.includes(original));
    assert.equal(stats().residentBytes, bytes);
    await draw();
    assert.ok(state.bound.includes(state.copies.at(-1).handle));
  });

  test(backend + ' retires a sliced first upload on abort, edit, disposal or device loss', async t => {
    const { scene, camera, app, map, stats, pressure, state, lose, restore } = await residencyProbe(t, backend);
    const { renderer } = app;
    pressure.visible = false;
    const partial = async (action, code) => {
      const first = state.copies.length;
      let acted = false;
      const controller = new AbortController();
      await assert.rejects(
        renderer.prepareSceneTextures(scene, camera, {
          signal: controller.signal,
          maxBytesPerSlice: 8192,
          yieldFrame: async () => {
            if (first === state.copies.length || acted) return;
            acted = true;
            await action(controller);
          }
        }),
        { code }
      );
      assert.ok(acted);
      assert.equal(stats().pendingBytes, 0);
      assert.equal(stats().residentBytes, 0);
      const handle = state.copies[first].handle;
      assert.ok(!state.bound.includes(handle));
      assert.equal(state.retired.filter(value => value === handle).length, code === 'WORLD3D_CONTEXT_LOST' ? 0 : 1);
    };
    await partial(controller => controller.abort(), 'WORLD3D_RESOURCE_FAILED');
    await partial(() => map.touch(), 'WORLD3D_RESOURCE_FAILED');
    await partial(async () => {
      const previous = renderer.device;
      lose();
      if (restore) restore();
      else await until(() => !renderer.isDeviceLost && renderer.device !== previous, 'restored while preparing');
    }, 'WORLD3D_CONTEXT_LOST');
    await partial(() => map.dispose(), 'WORLD3D_DISPOSED');
  });

  test(
    backend + ' stages a smaller native chain once and restores the original levels when pressure clears',
    async t => {
      const { app, source, map, pressure, large, draw, stats, state } = await residencyProbe(t, backend);
      const full = source.levels.reduce((n, row) => n + row.byteLength, 0);
      const small = source.levels[2].length + source.levels[3].length;
      const other = 64 * 1024 * 1024;
      pressure.visible = false;
      await draw(4);
      assert.equal(state.copies.length, 4, 'sampling alone never replaces storage');
      const original = state.copies[0].handle;
      pressure.visible = true;
      await draw();
      assert.equal(stats().residentBytes, other + full);
      state.hold = true;
      await draw(3);
      assert.deepEqual(
        state.copies.slice(4).map(({ mip, width, marker }) => [mip, width, marker]),
        [
          [0, 256, 12],
          [1, 128, 13]
        ]
      );
      assert.equal(stats().pendingBytes, small);
      assert.equal(stats().peakBytes, other + full + small);
      assert.equal(stats().replacements, 0);
      assert.equal(state.retired.includes(original), false);
      const compact = state.copies[4].handle;
      assert.equal(state.bound.includes(compact), false, 'no partially uploaded view is bound');
      state.hold = false;
      state.resume?.();
      await draw(6);
      assert.equal(stats().residentBytes, other + small);
      assert.equal(stats().pendingBytes, 0);
      assert.equal(stats().replacements, 1);
      assert.ok(state.bound.includes(compact));
      assert.equal(state.retired.filter(handle => handle === original).length, 1);
      if (backend === 'webgpu') {
        assert.equal(compact.width, 256);
        assert.equal(compact.mipLevelCount, 2);
        assert.equal(app.renderer.memory.byCategory.textures.bytes, other + small);
      }
      pressure.visible = false;
      large.dispose();
      await draw(5);
      assert.equal(stats().residentBytes, full);
      assert.equal(stats().replacements, 2);
      assert.equal(stats().replacementUploadBytes, small + full);
      assert.deepEqual(
        state.copies.map(row => row.width),
        [1024, 512, 256, 128, 256, 128, 1024, 512, 256, 128]
      );
      assert.equal(state.retired.filter(handle => handle === compact).length, 1);
      assert.equal(map.version, 1);
      assert.equal(map.source, source);
      const restored = state.copies.at(-1).handle;
      assert.ok(state.bound.includes(restored));
      map.dispose();
      assert.equal(stats().residentBytes, 0);
      assert.equal(state.retired.filter(handle => handle === restored).length, 1);
    }
  );
  test(
    backend + ' gives a shared overlay priority, keeps touched and special maps whole and cancels stale work',
    async t => {
      const { map, source, draw, stats, add, makeTexture, state } = await residencyProbe(t, backend);
      const overlay = add(map, { toneMapped: false });
      add(makeTexture(source, { anisotropy: 2 }));
      const dynamic = makeTexture(source);
      dynamic.touch();
      add(dynamic);
      await draw(4);
      assert.equal(state.copies.length, 12);
      assert.equal(stats().replacements, 0);
      overlay.visible = false;
      state.hold = true;
      await draw(10);
      assert.ok(stats().pendingBytes > 0);
      const stale = state.copies.at(-1).handle;
      map.setSource({ ...source, levels: source.levels.slice(0, 2) });
      await draw();
      state.resume?.();
      await draw(4);
      assert.equal(stats().pendingBytes, 0);
      assert.equal(stats().replacements, 0);
      assert.ok(state.retired.includes(stale));
      assert.ok(!state.bound.includes(stale));
      assert.deepEqual(
        state.copies.slice(12).map(row => row.width),
        [256, 128, 1024, 512]
      );
    }
  );
  test(backend + ' refuses excessive replacement peaks and honors a fixed preset after shrinking', async t => {
    const { app, draw, stats, add, makeTexture, state } = await residencyProbe(t, backend);
    const extra = makeTexture({ width: 4096, height: 2048 }, { mipmaps: false });
    const excess = add(extra);
    await draw(5);
    assert.equal(state.copies.length, 4);
    assert.equal(stats().pendingBytes, 0);
    excess.visible = false;
    extra.dispose();
    await draw(3);
    assert.equal(stats().replacements, 1);
    app.setQuality('low');
    await draw(5);
    assert.equal(stats().replacements, 2);
    assert.equal(stats().residentBytes, stats().fullBytes);
  });
  test(
    backend + ' serializes two colour spaces and cancels a pending shrink when a protected user arrives',
    async t => {
      const { map, source, draw, stats, state, add, makeTexture } = await residencyProbe(t, backend);
      const data = makeTexture(source, { colorSpace: 'linear' });
      add(data);
      const cutout = add(map, { alphaMode: 'mask' });
      cutout.visible = false;
      await draw(2);
      assert.equal(state.copies.length, 10, 'two complete allocations but one staged upload');
      const staged = state.copies.at(-1).handle;
      cutout.visible = true;
      await draw(3);
      assert.ok(!state.bound.includes(staged));
      assert.ok(state.retired.includes(staged));
      assert.equal(stats().replacements, 1, 'only the separate linear allocation shrank');
      assert.equal(stats().residentBytes, 64 * 1024 * 1024 + 696320 + 40960);
      assert.equal(stats().replacementUploadBytes, 2 * 40960);
      assert.equal(state.copies.length, 12);
    }
  );

  test(
    backend + ' reclaims an idle static map, recreates its binding and closes both handles during a replacement',
    async t => {
      const { map, material, draw, stats, state, app } = await residencyProbe(t, backend);
      await draw();
      material.map = undefined;
      material.touch();
      await draw(122);
      assert.equal(stats().evictions, 1);
      assert.equal(stats().residentBytes, 64 * 1024 * 1024);
      assert.ok(state.retired.includes(state.copies[0].handle));
      material.map = map;
      material.touch();
      await draw(2);
      const replacement = state.copies[4].handle;
      const staged = state.copies[8].handle;
      assert.ok(state.bound.includes(replacement));
      assert.ok(stats().pendingBytes > 0);
      app.dispose();
      assert.equal(stats().residentBytes, 0);
      assert.equal(stats().pendingBytes, 0);
      for (const handle of [replacement, staged]) assert.equal(state.retired.filter(item => item === handle).length, 1);
    }
  );

  test(backend + ' restores a texture when its only remaining consumer is an offscreen overlay', async t => {
    const { map, material, draw, offscreen, stats, add } = await residencyProbe(t, backend);
    const target = new RenderTarget3D(16, 16);
    t.after(() => target.dispose());
    await draw(4);
    assert.equal(stats().replacements, 1);
    material.map = undefined;
    material.touch();
    const overlay = add(map, { toneMapped: false });
    for (let i = 0; i < 4; i++) {
      overlay.visible = true;
      assert.equal(offscreen(target), true);
      overlay.visible = false;
      await draw();
    }
    assert.equal(stats().replacements, 2);
    assert.equal(stats().residentBytes, stats().fullBytes);
  });

  test(backend + ' preserves the only usable binding when a source level detaches after staging', async t => {
    const { source, map, material, draw, stats, state } = await residencyProbe(t, backend);
    await draw(2);
    assert.ok(stats().pendingBytes > 0);
    const original = state.copies[0].handle,
      staged = state.copies.at(-1).handle;
    const buffer = source.levels[0].buffer;
    structuredClone(buffer, { transfer: [buffer] });
    await draw();
    assert.equal(stats().failures, 1);
    assert.equal(stats().replacements, 0);
    assert.ok(state.retired.includes(staged));
    assert.ok(!state.bound.includes(staged));
    material.map = undefined;
    material.touch();
    await draw(123);
    assert.equal(stats().evictions, 0);
    material.map = map;
    material.touch();
    await draw();
    assert.ok(!state.retired.includes(original));
    assert.equal(state.copies.length, 6);
  });

  test(backend + ' keeps idle allocations with resizable or shared source buffers', async t => {
    const { source, map, material, makeTexture, add, draw, stats, state } = await residencyProbe(t, backend);
    map.dispose();
    const n = source.levels[0].byteLength;
    const make = buffer => makeTexture({ ...source, levels: [new Uint8Array(buffer), ...source.levels.slice(1)] });
    material.map = make(new ArrayBuffer(n, { maxByteLength: n * 2 }));
    const shared = add(make(new SharedArrayBuffer(n)));
    await draw();
    material.map = undefined;
    material.touch();
    shared.visible = false;
    await draw(123);
    assert.equal(stats().evictions, 0);
    assert.equal(stats().residentBytes, stats().fullBytes);
    assert.ok(!state.copies.some(({ handle }) => state.retired.includes(handle)));
  });

  if (backend === 'webgl2')
    test('WebGL2 observes an upload error before the next draw can consume it', async t => {
      const { draw, state, stats } = await residencyProbe(t, backend);
      await draw();
      state.fail = true;
      await draw();
      state.fail = false;
      await draw(2);
      assert.equal(stats().pendingBytes, 0);
      assert.equal(stats().failures, 1);
      assert.equal(stats().replacements, 0);
      assert.ok(!state.retired.includes(state.copies[0].handle));
    });

  test(backend + ' skips a chain whose eventual restore would exceed the upload allowance', async t => {
    const { map, material, draw, stats, state, makeTexture } = await residencyProbe(t, backend);
    map.dispose();
    material.map = makeTexture({
      width: 4096,
      height: 4096,
      format: 'etc2-rgb8',
      levels: [new Uint8Array(8 * 1024 * 1024), new Uint8Array(2 * 1024 * 1024)]
    });
    await draw(5);
    assert.deepEqual(
      state.copies.map(level => level.width),
      [4096, 2048]
    );
    assert.equal(stats().replacementUploadBytes, 0);
  });

  for (const fault of ['fail', 'throwCopy']) {
    test(backend + ' keeps the old binding after a replacement ' + fault, async t => {
      const { draw, stats, state } = await residencyProbe(t, backend);
      await draw();
      state[fault] = true;
      await draw(4);
      const original = state.copies[0].handle;
      assert.equal(stats().failures, 1);
      assert.equal(stats().replacements, 0);
      assert.equal(stats().pendingBytes, 0);
      assert.equal(stats().residentBytes, stats().fullBytes);
      assert.equal(state.retired.includes(original), false);
      assert.ok(!state.copies.slice(4).some(({ handle }) => state.bound.includes(handle)));
    });
  }
  test(backend + ' forgets a pending replacement on loss and ignores its late completion', async t => {
    const { draw, stats, state, lose, restore, app } = await residencyProbe(t, backend);
    state.hold = true;
    await draw(2);
    assert.ok(stats().pendingBytes > 0);
    const stale = state.copies.at(-1).handle;
    lose();
    if (restore) restore();
    else
      await until(
        () => !app.renderer.isDeviceLost && app.renderer.device !== stale.device && stats().residentBytes === 0,
        'device restored'
      );
    state.hold = false;
    state.resume?.();
    await draw(4);
    assert.equal(stats().replacements, 1);
    assert.equal(stats().pendingBytes, 0);
    assert.ok(!state.bound.includes(stale));
    assert.ok(!state.retired.includes(stale));
    assert.deepEqual(
      state.copies.map(row => row.width),
      [1024, 512, 256, 128, 256, 128, 1024, 512, 256, 128, 256, 128]
    );
  });
}

for (const [backend, api] of [
  ['webgl2', webgl2],
  ['webgpu', webgpu]
]) {
  test(`automatic ${backend} texture detail reuses a full mip chain and restores authored sampling`, async t => {
    const loop = frames(t);
    const { canvas, uploads, levels } = mapProbe(t, backend);
    const app = await api.createWorld3DApp(canvas, { backend });
    const { scene, camera, material, dispose } = boxScene();
    const pixels = { width: 1024, height: 1024, data: new Uint8Array(1024 * 1024 * 4) };
    const map = new Texture3D(pixels);
    const version = map.version;
    const reset = backend === 'webgl2' ? -1000 : 0;
    try {
      material.map = map;
      app.show(scene, camera);
      loop.step(4);
      assert.equal(app.quality, 'high');
      assert.deepEqual(levels, backend === 'webgl2' ? [] : [0]);
      loop.step(68, 50);
      assert.equal(app.quality, 'medium');
      assert.equal(levels.at(-1), 1);
      loop.step(68, 50);
      assert.equal(app.quality, 'low');
      assert.deepEqual(levels, backend === 'webgl2' ? [1, 2] : [0, 1, 2]);
      material.toneMapped = false;
      material.touch();
      loop.step(2);
      assert.equal(levels.at(-1), reset, 'a screen overlay can reuse the same map at full detail');
      material.toneMapped = true;
      material.touch();
      loop.step(2);
      assert.equal(levels.at(-1), 2);
      app.setQuality('low');
      loop.step(3);
      assert.equal(levels.at(-1), reset, 'a fixed preset removes the automatic clamp even at the same tier');
      assert.equal(uploads.length, 1);
      assert.equal(uploads[0], pixels.data.buffer);
      assert.equal(map.version, version);
      assert.equal(map.source, pixels);
    } finally {
      app.dispose();
      dispose();
      map.dispose();
    }
  });

  test(`automatic ${backend} texture detail respects short edges, filter choice and changed sources`, async t => {
    const loop = frames(t);
    stand(t, 'matchMedia', () => ({ matches: true }));
    const { canvas, levels } = mapProbe(t, backend);
    const app = await api.createWorld3DApp(canvas, { backend });
    const { scene, camera, material, dispose } = boxScene();
    const pixels = { width: 1024, height: 512, data: new Uint8Array(1024 * 512 * 4) };
    const map = new Texture3D(pixels);
    const others = [{ minFilter: 'nearest' }, { magFilter: 'nearest' }, { mipmaps: false }, { anisotropy: 4 }].map(
      options => new Texture3D(pixels, options)
    );
    try {
      material.map = map;
      app.show(scene, camera);
      loop.step(3);
      assert.equal(app.quality, 'low');
      assert.deepEqual(levels, [1], 'keep at least 256 texels on the shorter side');
      map.setSource({ width: 1024, height: 256, data: new Uint8Array(1024 * 256 * 4) });
      loop.step(2);
      assert.equal(levels.at(-1), backend === 'webgl2' ? -1000 : 0);
      const compressed = height => ({
        width: 1024,
        height,
        format: 'etc2-rgb8',
        levels: [0, 1].map(level => new Uint8Array((256 >> level) * Math.ceil((height >> level) / 4) * 8))
      });
      map.setSource(compressed(1024));
      loop.step(2);
      assert.equal(levels.at(-1), 1, 'a partial compressed chain cannot reach level two');
      map.setSource(compressed(509));
      loop.step(2);
      assert.equal(levels.at(-1), backend === 'webgl2' ? -1000 : 0, 'block padding is not image detail');
      map.setSource({ width: 128, height: 128, naturalWidth: 1024, naturalHeight: 1024 });
      loop.step(2);
      assert.equal(levels.at(-1), 2, 'a shrunk DOM image still contains the original texels');
      map.setSource({ width: 1024, height: 1024, naturalWidth: 128, naturalHeight: 128 });
      loop.step(2);
      assert.equal(levels.at(-1), backend === 'webgl2' ? -1000 : 0, 'CSS enlargement does not add detail');
      levels.length = 0;
      for (const other of others) {
        material.map = other;
        material.touch();
        loop.step(2);
      }
      assert.deepEqual(levels, backend === 'webgl2' ? [] : [0, 0, 0, 0]);
    } finally {
      app.dispose();
      dispose();
      map.dispose();
      for (const other of others) other.dispose();
    }
  });
}

// Automatic settings are exercised through the same public apps that own recovery.
test('automatic quality protects update-bound scenes, rolls back an ineffective probe and can recover from a change in bottleneck', async t => {
  const loop = frames(t);
  const { scene, camera, dispose } = boxScene();
  const app = await webgl2.createWorld3DApp(glContext().canvas);
  let work = true;
  try {
    app.show(scene, camera, {
      onUpdate() {
        if (!work) return;
        // Use real elapsed update time, with no replacement of the browser clock.
        const until = performance.now() + 19;
        while (performance.now() < until) {}
      }
    });
    loop.step(25, 200);
    assert.equal(app.resolutionScale, 1, 'an over-budget game update cannot be fixed by reducing scene resolution');
    assert.equal(app.quality, 'high');
    assert.equal(app.qualityStats.reason, 'update');
    assert.ok(app.qualityStats.updateMs >= 18);
    assert.equal(app.qualityStats.gpuMs, null);
    work = false;
    loop.step(1, 1500);
    assert.equal(app.qualityStats, undefined);
    loop.step(155, 20);
    assert.ok(app.resolutionScale < 1, 'sustained missed deadlines can try a single mild adjustment');
    assert.equal(app.quality, 'high');
    const trial = app.qualityStats;
    assert.equal(trial.outcome, 'testing');
    loop.step(130, 20);
    assert.equal(trial.outcome, 'testing', 'snapshots stay independent');
    assert.equal(app.qualityStats.outcome, 'reverted');
    assert.ok(Math.abs(app.qualityStats.afterMs - 20) < 0.01);
    assert.equal(app.resolutionScale, 1, 'no improvement at 50 fps restores the original size');
    loop.step(200, 20);
    assert.equal(app.resolutionScale, 1, 'an unchanged load cannot immediately repeat a failed trial');
    loop.step(75, 50);
    assert.equal(app.quality, 'medium', 'a switch to sustained severe drawing pressure can still lower detail');
  } finally {
    app.dispose();
    dispose();
  }
});

test('late post-processing limits only automatic effects, then validates the result and respects a manual lock', async t => {
  const loop = frames(t);
  const { scene, camera, dispose } = boxScene();
  const { canvas } = glContext(),
    gl = canvas.getContext('webgl2');
  const timer = { QUERY_COUNTER_BITS_EXT: 91, TIME_ELAPSED_EXT: 92, GPU_DISJOINT_EXT: 93 };
  let last,
    polls = 0;
  gl.getExtension = name => (name === 'EXT_disjoint_timer_query_webgl2' ? timer : null);
  gl.getQuery = (_, key) => (key === timer.QUERY_COUNTER_BITS_EXT ? 64 : null);
  gl.beginQuery = (_, query) => {
    last = query;
  };
  // The final pass of this opaque main view is its post chain.
  gl.getQueryParameter = (query, key) => {
    if (key === gl.QUERY_RESULT_AVAILABLE) return true;
    if (query !== last) return 100000;
    polls++;
    return 22000000;
  };
  const app = await webgl2.createWorld3DApp(canvas);
  try {
    app.renderer.postProcess.fxaa = true;
    app.show(scene, camera);
    loop.step(86, 40);
    assert.ok(polls > 0 && polls <= 6);
    assert.equal(app.quality, 'high');
    assert.equal(app.resolutionScale, 1);
    assert.equal(app.renderer.postProcess.bloomLevels, 3);
    assert.equal(app.renderer.postProcess.fxaa, true);
    assert.equal(app.qualityStats.effects, 'medium');
    assert.equal(app.qualityStats.reason, 'post');
    assert.ok(app.qualityStats.gpuMs >= 22);
    loop.step(102, 17);
    assert.equal(app.qualityStats.outcome, 'kept');
    assert.ok(app.qualityStats.beforeMs > app.qualityStats.afterMs);
    assert.equal(app.renderer.postProcess.bloomLevels, 3);
    app.setQuality('high');
    assert.equal(app.qualityStats, undefined);
    assert.equal(app.renderer.postProcess.bloomLevels, 5);
  } finally {
    app.dispose();
    dispose();
  }
});

test('automatic detail changes cascade viewports and bloom without reallocating or rewriting authored settings', async t => {
  const loop = frames(t);
  const { scene, camera, sun, dispose } = boxScene();
  const { canvas } = glContext();
  const gl = canvas.getContext('webgl2');
  let widths = [];
  let atlasCount = 0;
  gl.viewport = (_x, _y, w, h) => {
    if (w === h && w >= 128 && w < 4096) widths.push(w);
  };
  gl.texStorage2D = (_target, _level, _format, w, h) => {
    if (w === 4096 && h === 4096) atlasCount++;
  };
  sun.shadow.cascades = 2;
  const app = await webgl2.createWorld3DApp(canvas);
  const post = app.renderer.postProcess;
  app.renderer.shadowsEnabled = true;
  post.bloom = true;
  const check = (tier, edge, levels) => {
    widths = [];
    loop.step(1, 50);
    assert.equal(app.quality, tier);
    assert.deepEqual(widths, Array.isArray(edge) ? edge : [edge, edge]);
    assert.equal(post.bloomLevels, levels);
    assert.equal(atlasCount, 1);
  };
  try {
    app.show(scene, camera);
    loop.step(2, 50);
    check('high', 2048, 5);
    loop.step(64, 50);
    check('medium', 512, 3);
    sun.shadow.radius = 180;
    check('medium', 512, 3);
    loop.step(80, 50);
    check('low', 512, 2);
    sun.shadow.radius = 1;
    check('low', 256, 2);
    assert.equal(sun.shadow.mapSize, 0);
    const box = scene.children.find(node => node instanceof Mesh3D);
    box.setScale(2.5);
    check('low', [2048, 256], 2);
    box.setScale(1);
    check('low', 256, 2);
    sun.shadow.radius = 257;
    check('low', 2048, 2);
    sun.shadow.radius = 1;
    sun.shadow.mapSize = 768;
    check('low', 768, 2);
    sun.shadow.mapSize = 0;
    post.bloomLevels = 2;
    app.setQuality('low');
    app.renderer.shadowsEnabled = true;
    check('low', 2048, 2);
    app.setQuality('high');
    check('high', 2048, 2);
  } finally {
    app.dispose();
    dispose();
  }
});

test('automatic World3D quality follows sustained load, preserves authored settings and honors a manual lock', async t => {
  const loop = frames(t);
  const { scene, camera, dispose } = boxScene();
  const app = await webgl2.createWorld3DApp(glContext().canvas);
  try {
    assert.equal(app.quality, 'high');
    app.show(scene, camera);
    const drive = (seconds, fps) => loop.step(seconds * fps, 1000 / fps);
    app.renderer.postProcess.bloom = false;
    app.renderer.postProcess.bloomIntensity = 0.41;
    drive(1, 20);
    loop.step(1, 6000);
    drive(1, 20);
    assert.equal(app.quality, 'high', 'short bursts separated by suspension are not sustained load');
    drive(2.1, 20);
    assert.equal(app.quality, 'medium');
    assert.equal(app.renderer.postProcess.ssao, false);
    drive(4, 20);
    assert.equal(app.quality, 'low');
    assert.equal(app.renderer.shadowsEnabled, false);
    drive(4, 60);
    assert.equal(app.quality, 'low', 'do not immediately retry the expensive tier');
    drive(31, 60);
    assert.equal(app.quality, 'high');
    assert.equal(app.renderer.shadowsEnabled, true);
    assert.equal(app.renderer.postProcess.ssao, true);
    assert.equal(app.renderer.postProcess.bloom, false);
    assert.equal(app.renderer.postProcess.bloomIntensity, 0.41);
    app.setQuality('high');
    drive(10, 15);
    assert.equal(app.quality, 'high', 'even choosing the current tier locks it');
  } finally {
    app.dispose();
    dispose();
  }
});

test('World3D preserves explicit quality, saved choices and custom resolution controls', async t => {
  const loop = frames(t);
  const { scene, camera, dispose } = boxScene();
  try {
    for (const [options, expected] of [
      [{ quality: 'medium', query: '?quality=low' }, 'medium'],
      [{ query: '?quality=high', storedQuality: 'low' }, 'high'],
      [{ storedQuality: 'medium' }, 'medium'],
      [{ dynamicResolution: false }, 'high'],
      [{ dynamicResolution: { min: 0.9 } }, 'high']
    ]) {
      const app = await webgl2.createWorld3DApp(glContext().canvas, options);
      try {
        app.show(scene, camera);
        loop.step(160, 50);
        assert.equal(app.quality, expected);
      } finally {
        app.dispose();
      }
    }
  } finally {
    dispose();
  }
});

test('automatic WebGPU quality can promote a small viewport and step back down', async t => {
  const loop = frames(t);
  const device = gpuDevice('adaptive');
  gpuNavigator(t, [device]);
  stand(t, 'matchMedia', () => ({ matches: true }));
  const { scene, camera, dispose } = boxScene();
  const { canvas } = gpuCanvas();
  stand(t, 'devicePixelRatio', 2);
  canvas.clientWidth = 3000;
  canvas.clientHeight = 480;
  const app = await webgpu.createWorld3DApp(canvas, { backend: 'webgpu' });
  try {
    app.renderer.postProcess.outlineLayers = 1;
    app.show(scene, camera);
    assert.equal(app.quality, 'low');
    loop.step(640, 1000 / 60);
    assert.equal(app.quality, 'medium');
    assert.equal(canvas.width, 4096);
    assert.equal(app.renderer.shadowsEnabled, true);
    loop.step(90, 50);
    assert.equal(app.renderer.shadowsEnabled, false);
    assert.equal(app.quality, 'low');
    loop.step(700, 1000 / 60);
    assert.equal(app.quality, 'low', 'back off after an upgrade that immediately failed');
  } finally {
    app.dispose();
    dispose();
  }
});

test('automatic quality samples rendered frames once, independently of gameplay speed or pauses', async t => {
  const loop = frames(t);
  const { scene, camera, dispose } = boxScene();
  const app = await webgl2.createWorld3DApp(glContext().canvas);
  try {
    const view = app.show(scene, camera);
    app.engine.clock.setTimeScale(2);
    loop.step(370, 1000 / 60);
    assert.equal(app.quality, 'high');
    assert.equal(app.resolutionScale, 1);
    app.stop();
    for (let i = 1; i <= 160; i++) view.tick(1 / 30, i / 30);
    assert.equal(app.resolutionScale, 1);
    app.start();
    app.engine.clock.setTimeScale(1);
    loop.step(42, 50);
    loop.step(1, 6000);
    loop.step(23, 50);
    assert.equal(app.quality, 'high');
    view.paused = true;
    loop.step(68, 50);
    view.paused = false;
    loop.step(42, 50);
    assert.equal(app.quality, 'high');
    app.engine.clock.pause();
    loop.step(5, 50);
    app.engine.clock.resume();
    loop.step(42, 50);
    assert.equal(app.quality, 'high');
    loop.step(21, 50);
    assert.equal(app.quality, 'medium');
    app.stop();
    for (let i = 1; i <= 160; i++) view.tick(0.05, i * 0.05);
    assert.equal(app.quality, 'medium');
  } finally {
    app.dispose();
    dispose();
  }
});

test('automatic quality skips lost contexts, respects opt-outs and caps promoted sizes to the device', async t => {
  const loop = frames(t);
  const context = glContext();
  stand(t, 'matchMedia', () => ({ matches: true }));
  stand(t, 'devicePixelRatio', 2);
  context.canvas.clientWidth = 3000;
  context.canvas.clientHeight = 480;
  const { scene, camera, dispose } = boxScene();
  const app = await webgl2.createWorld3DApp(context.canvas);
  try {
    app.show(scene, camera);
    app.renderer.postProcess.bloom = false;
    app.renderer.shadowsEnabled = false;
    context.lose();
    loop.step(620);
    assert.equal(app.quality, 'low');
    context.restore();
    loop.step(650);
    assert.equal(app.quality, 'medium');
    assert.equal(app.renderer.postProcess.enabled, true);
    assert.equal(app.renderer.postProcess.bloom, false);
    assert.equal(app.renderer.shadowsEnabled, false);
    assert.equal(context.canvas.width, 4096);
    assert.ok(Math.abs(context.canvas.height - 655) <= 1);
    app.renderer.postProcess.enabled = false;
    loop.step(630);
    assert.equal(app.quality, 'high');
    assert.equal(app.renderer.postProcess.enabled, false);
  } finally {
    app.dispose();
    dispose();
  }
});

test('automatic mobile quality keeps authored passes, discounts helper draws and honors the memory ceiling', async t => {
  const loop = frames(t);
  stand(t, 'matchMedia', () => ({ matches: true }));
  stand(t, 'deviceMemory', 4, navigator);
  const { scene, camera, dispose } = boxScene();
  const app = await webgl2.createWorld3DApp(glContext().canvas);
  try {
    app.show(scene, camera);
    const post = app.renderer.postProcess;
    assert.equal(app.quality, 'low');
    post.saturation = 1.15;
    post.vignette = 0.2;
    assert.equal(post.enabled, false, 'Wing can preconfigure strengths before the chain is on');
    const probe = await webgl2.captureCubeTexture3D(app.renderer, scene, [0, 0, 0], { size: 4 });
    probe.dispose();
    loop.step(550, 1000 / 60);
    assert.equal(app.quality, 'low');
    loop.step(800, 1000 / 60);
    assert.equal(app.quality, 'medium');
    assert.equal(post.enabled, true);
    post.outlineLayers = 1;
    loop.step(46, 50);
    assert.equal(app.quality, 'low');
    assert.equal(app.renderer.shadowsEnabled, false);
    assert.equal(post.enabled, true);
    post.outlineLayers = 0;
    assert.equal(post.enabled, false);
    post.dof = true;
    assert.equal(post.enabled, true);
  } finally {
    app.dispose();
    dispose();
  }
});

for (const [backend, api] of [
  ['webgl2', webgl2],
  ['webgpu', webgpu]
]) {
  test(
    backend + ' protects the sampled material of a visible close mesh before folding, on this view only',
    async t => {
      stand(t, 'matchMedia', () => ({ matches: true }));
      const { canvas, levels, uploads } = mapProbe(t, backend);
      const app = await api.createWorld3DApp(canvas, { backend });
      const { scene, camera, material, dispose } = boxScene();
      const map = new Texture3D({ width: 1024, height: 1024, data: new Uint8Array(1024 * 1024 * 4) });
      const box = scene.children.find(node => node instanceof Mesh3D);
      for (let i = 0; i < 6; i++) scene.addChild(new Mesh3D(box.geometry, material));
      const hero = scene.addChild(new Mesh3D(box.geometry, material)).setScale(3);
      const full = backend === 'webgl2' ? -1000 : 0;
      const draw = (eye = camera) => {
        assert.ok(app.renderer.render(scene, eye));
        return levels.at(-1);
      };
      const override = createStandardMaterial3D({ map });
      try {
        material.map = map;
        hero.visible = false;
        assert.equal(draw(), 2);
        hero.visible = true;
        assert.equal(draw(), full);
        const far = createPerspectiveCamera3D().setPosition(0, 0, 14);
        far.choosesLevels = false;
        assert.equal(draw(far), 2);
        assert.equal(draw(), full);
        hero.setPosition(100, 0, 0);
        assert.equal(draw(), 2, 'offscreen caster must not promote the material');
        hero.setPosition(0, 0, 0);
        assert.equal(draw(), full);
        scene.overrideMaterial = override;
        assert.equal(draw(), full);
        hero.visible = false;
        scene.overrideMaterial = undefined;
        assert.equal(draw(), 2);
        assert.equal(uploads.length, 1);
        assert.equal(material.map, map);
      } finally {
        app.dispose();
        dispose();
        map.dispose();
        override.dispose();
      }
    }
  );

  test(
    backend + ' refreshes a moving reflection and a prominent receiver while a small still mirror can reuse',
    async t => {
      stand(t, 'matchMedia', () => ({ matches: true }));
      const { canvas } = mapProbe(t, backend);
      const app = await api.createWorld3DApp(canvas, { backend });
      const { scene, camera, material, dispose } = boxScene();
      const box = scene.children.find(node => node instanceof Mesh3D);
      const mirror = new PlanarReflection3D({ width: 16, height: 16 });
      const surface = createStandardMaterial3D();
      surface.reflectionMap = mirror.texture;
      const ground = scene.addChild(new Mesh3D(box.geometry, surface)).setScale(1, 0.02, 1);
      const draw = () =>
        app.renderer.measureFrame(() => {
          assert.ok(mirror.render(app.renderer, scene, camera, [0, 1, 0, 0], [ground]));
        }).reflections.rendered;
      const override = createStandardMaterial3D();
      try {
        assert.deepEqual([draw(), draw()], [1, 0]);
        const uv = box.geometry.getAttribute('uv');
        const geometryVersion = box.geometry.version,
          materialVersion = material.version;
        uv.data[0] += 0.125;
        uv.touch();
        assert.equal(box.geometry.version, geometryVersion);
        assert.deepEqual([draw(), draw()], [1, 0], 'a changed attribute expires the static reflection');
        box.geometry.index.touch();
        assert.deepEqual([draw(), draw()], [1, 0], 'index updates are independent of layout revisions');
        material.environmentIntensity = 0.25;
        assert.equal(material.version, materialVersion);
        assert.deepEqual([draw(), draw()], [1, 0], 'scalar edits do not need a material touch');
        material.sheen = 0.5;
        assert.deepEqual([draw(), draw()], [1, 0]);
        material.sheenColor[1] = 0.5;
        assert.deepEqual([draw(), draw()], [1, 0]);
        scene.background = [0.1, 0.1, 0.1];
        assert.deepEqual([draw(), draw()], [1, 0]);
        scene.background[0] = 0.3;
        assert.deepEqual([draw(), draw()], [1, 0]);
        box.setPosition(0.2, 0, 0);
        assert.deepEqual([draw(), draw()], [1, 0]);
        material.touch();
        assert.equal(draw(), 1);
        scene.overrideMaterial = override;
        assert.equal(draw(), 1);
        scene.overrideMaterial = undefined;
        assert.equal(draw(), 1);
        box.visible = false;
        assert.equal(draw(), 1);
        box.visible = true;
        assert.equal(draw(), 1);
        ground.setScale(10, 0.02, 10);
        assert.deepEqual([draw(), draw()], [1, 1]);
        mirror.interval = 3;
        assert.equal(draw(), 1);
        box.setPosition(-0.2, 0, 0);
        assert.deepEqual([draw(), draw(), draw()], [0, 0, 1]);
      } finally {
        app.dispose();
        dispose();
        mirror.dispose();
        override.dispose();
        surface.dispose();
      }
    }
  );
}
