// SPDX-License-Identifier: Apache-2.0
// A World3D renderer and app go on through a lost graphics device, through the public entries: the WebGPU renderer
// takes another device and makes its objects again from the scene, and an app asks for that device by itself and
// keeps its frame loop; a WebGL2 app draws again once its context is restored. The devices are stand-ins that record
// what they are asked and are lost when told to; pixels and native loss need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Mesh3D,
  Scene3D,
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
      createRenderPipeline: descriptor => ({ device: name, descriptor }),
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

// Automatic settings are exercised through the same public apps that own recovery.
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
  stand(t, 'innerHeight', 480);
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
  stand(t, 'innerHeight', 480);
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
    loop.step(610);
    assert.equal(app.quality, 'medium');
    assert.equal(app.renderer.postProcess.enabled, true);
    assert.equal(app.renderer.postProcess.bloom, false);
    assert.equal(app.renderer.shadowsEnabled, false);
    assert.equal(context.canvas.width, 4096);
    assert.ok(Math.abs(context.canvas.height - 655) <= 1);
    app.renderer.postProcess.enabled = false;
    loop.step(590);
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
