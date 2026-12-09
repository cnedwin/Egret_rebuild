// SPDX-License-Identifier: Apache-2.0
// Both backends through their public entries, on stand-in GL and GPU devices that record what they are asked:
// a light's shadow.mapSize sets the viewport its tile is drawn in, and postProcess.msaa draws the scene into
// multisampled storage and resolves it into the chain's target. Pixels need a real browser; these say which calls.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Mesh3D,
  Scene3D,
  createBoxGeometry3D,
  createDirectionalLight3D,
  createPerspectiveCamera3D,
  createSpotLight3D,
  createStandardMaterial3D
} from '@egret/engine/world3d';
import { WORLD3D_QUALITY_PRESETS, createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

/**
 * A WebGL2 context that answers every call: constants are distinct numbers, unknown calls are recorded. `complete`
 * decides a framebuffer's completeness from whether multisampled storage is attached to it.
 */
function glStandIn({ sampleCounts = [8, 4, 2], depthCounts = sampleCounts, complete = () => true } = {}) {
  const calls = [];
  const constants = new Map();
  const state = new Map();
  const multisampledBuffers = new Set(),
    multisampledFramebuffers = new Set();
  const canvas = new EventTarget();
  const known = {
    drawingBufferWidth: 32,
    drawingBufferHeight: 16,
    canvas,
    getExtension: name => (name === 'EXT_color_buffer_float' ? {} : null),
    getParameter: parameter =>
      parameter === gl.MAX_TEXTURE_SIZE ? 4096 : parameter === gl.MAX_SAMPLES ? 8 : (state.get(parameter) ?? null),
    isContextLost: () => false,
    checkFramebufferStatus: () =>
      complete(multisampledFramebuffers.has(state.get(gl.DRAW_FRAMEBUFFER_BINDING)))
        ? gl.FRAMEBUFFER_COMPLETE
        : gl.FRAMEBUFFER_INCOMPLETE_MULTISAMPLE,
    renderbufferStorageMultisample(...args) {
      calls.push(['renderbufferStorageMultisample', ...args]);
      multisampledBuffers.add(state.get(gl.RENDERBUFFER_BINDING));
    },
    framebufferRenderbuffer(...args) {
      calls.push(['framebufferRenderbuffer', ...args]);
      if (multisampledBuffers.has(args[3])) multisampledFramebuffers.add(state.get(gl.DRAW_FRAMEBUFFER_BINDING));
    },
    getProgramParameter: (_program, parameter) => (parameter === gl.ACTIVE_UNIFORMS ? 0 : true),
    getShaderParameter: () => true,
    getUniformBlockIndex: () => gl.INVALID_INDEX,
    getUniformLocation: () => ({}),
    getActiveUniform: () => null,
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getError: () => 0,
    getInternalformatParameter(target, format, parameter) {
      calls.push(['getInternalformatParameter', target, format, parameter]);
      return Int32Array.from(format === gl.DEPTH_COMPONENT24 ? depthCounts : sampleCounts);
    },
    bindFramebuffer(target, framebuffer) {
      calls.push(['bindFramebuffer', target, framebuffer]);
      if (target !== gl.READ_FRAMEBUFFER) state.set(gl.DRAW_FRAMEBUFFER_BINDING, framebuffer);
      if (target !== gl.DRAW_FRAMEBUFFER) state.set(gl.READ_FRAMEBUFFER_BINDING, framebuffer);
    },
    bindTexture(_target, texture) {
      state.set(gl.TEXTURE_BINDING_2D, texture);
    },
    bindRenderbuffer(_target, buffer) {
      state.set(gl.RENDERBUFFER_BINDING, buffer);
    },
    useProgram(program) {
      state.set(gl.CURRENT_PROGRAM, program);
    }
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
      return (...args) => {
        calls.push([name, ...args]);
        if (name.startsWith('create')) return { made: name, serial: ++serial };
        return undefined;
      };
    }
  });
  canvas.getContext = () => gl;
  return { canvas, gl, calls };
}

/** A WebGPU device whose textures, passes and pipelines record their descriptors. */
function gpuStandIn(t) {
  const property = Object.getOwnPropertyDescriptor(navigator, 'gpu');
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { getPreferredCanvasFormat: () => 'rgba8unorm' }
  });
  t.after(() => {
    if (property) Object.defineProperty(navigator, 'gpu', property);
    else delete navigator.gpu;
  });
  const textures = [],
    passes = [],
    pipelines = [];
  const anything = () =>
    new Proxy(function () {}, {
      get: (_target, name) => (name === 'then' ? undefined : anything()),
      apply: () => anything()
    });
  const texture = descriptor => {
    const made = {
      descriptor,
      width: descriptor.size[0],
      height: descriptor.size[1] ?? 1,
      format: descriptor.format,
      destroyed: false,
      createView: () => ({ texture: made }),
      destroy() {
        made.destroyed = true;
      }
    };
    textures.push(made);
    return made;
  };
  const pass = descriptor => {
    const record = { descriptor, viewports: [], draws: 0 };
    passes.push(record);
    return new Proxy(
      {
        setViewport: (...args) => record.viewports.push(args.slice(0, 4)),
        draw: () => record.draws++,
        drawIndexed: () => record.draws++
      },
      { get: (target, name) => target[name] ?? (() => undefined) }
    );
  };
  const device = new Proxy(
    {
      lost: new Promise(() => {}),
      limits: new Proxy({ maxTextureDimension2D: 4096 }, { get: (target, name) => target[name] ?? 65536 }),
      features: new Set(),
      queue: { writeBuffer() {}, writeTexture() {}, submit() {}, copyExternalImageToTexture() {} },
      createTexture: texture,
      createRenderPipeline(descriptor) {
        pipelines.push(descriptor);
        return { descriptor };
      },
      createBuffer: ({ size }) => ({
        size,
        destroy() {},
        mapAsync: async () => {},
        getMappedRange: () => new ArrayBuffer(size),
        unmap() {}
      }),
      createCommandEncoder: () =>
        new Proxy({ beginRenderPass: pass, finish: () => ({}) }, { get: (target, name) => target[name] ?? (() => {}) }),
      destroy() {}
    },
    { get: (target, name) => (name in target ? target[name] : name === 'then' ? undefined : () => anything()) }
  );
  const current = texture({ size: [32, 16], format: 'rgba8unorm' });
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: () => current };
  return { canvas: { width: 32, height: 16, getContext: () => context }, device, textures, passes, pipelines };
}

function shadowScene() {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 4, 8).lookAt(0, 0, 0);
  scene.addChild(camera);
  const geometry = createBoxGeometry3D({}),
    material = createStandardMaterial3D({});
  for (const x of [-2, 2]) {
    const box = new Mesh3D(geometry, material);
    box.castShadow = true;
    box.setPosition(x, 0.5, 0);
    scene.addChild(box);
  }
  const sun = createDirectionalLight3D({ castShadow: true });
  sun.setPosition(3, 6, 2).lookAt(0, 0, 0);
  const spot = createSpotLight3D({ castShadow: true, range: 30 });
  spot.setPosition(-3, 6, 2).lookAt(0, 0, 0);
  scene.addChild(sun);
  scene.addChild(spot);
  return {
    scene,
    camera,
    sun,
    spot,
    dispose() {
      geometry.dispose();
      material.dispose();
    }
  };
}

test("WebGL2 draws each shadow tile in the viewport its light's mapSize gives, at its quarter's corner", () => {
  const { canvas, calls } = glStandIn();
  const renderer = createWebGL2Renderer3D({ canvas, shadowAtlasSize: 1024 });
  const fixture = shadowScene();
  try {
    fixture.spot.shadow.mapSize = 200;
    const frame = renderer.measureFrame(() => assert.equal(renderer.render(fixture.scene, fixture.camera), true));
    const shadow = frame.passes.find(pass => pass.kind === 'shadow');
    assert.deepEqual([shadow.width, shadow.height, shadow.shadowMapSizes], [1024, 1024, [512, 200]]);
    const viewports = calls.filter(call => call[0] === 'viewport').map(call => call.slice(1));
    assert.deepEqual(viewports.slice(1, 3), [
      [0, 0, 512, 512],
      [512, 0, 200, 200]
    ]);
    const scissors = calls.filter(call => call[0] === 'scissor').map(call => call.slice(1));
    assert.deepEqual(scissors.slice(0, 2), [
      [0, 0, 512, 512],
      [512, 0, 200, 200]
    ]);
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

test("WebGPU draws each shadow tile in the viewport its light's mapSize gives, at its quarter's corner", async t => {
  const { canvas, device, passes } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadowAtlasSize: 1024 });
  const fixture = shadowScene();
  try {
    fixture.sun.shadow.mapSize = 300;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    const shadow = passes.find(pass => pass.descriptor.colorAttachments.length === 0);
    assert.deepEqual(shadow.viewports, [
      [0, 0, 300, 300],
      [512, 0, 512, 512]
    ]);
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

test('WebGL2 multisamples the post-processed scene with the most samples up to 4 both formats give, then resolves it', () => {
  const { canvas, gl, calls } = glStandIn({ sampleCounts: [8, 4, 2], depthCounts: [16, 8, 4, 2] });
  const renderer = createWebGL2Renderer3D({ canvas });
  const fixture = shadowScene();
  try {
    assert.equal(renderer.postProcess.msaa, false, 'off unless asked');
    renderer.postProcess.enabled = true;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    assert.equal(renderer.info.postSamples, 1);
    assert.deepEqual(
      calls.filter(call => call[0] === 'renderbufferStorageMultisample' || call[0] === 'blitFramebuffer'),
      [],
      'a single-sampled chain draws straight into its target'
    );

    renderer.postProcess.msaa = true;
    calls.length = 0;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    assert.equal(renderer.info.postSamples, 4);
    const storage = calls.filter(call => call[0] === 'renderbufferStorageMultisample').map(call => call.slice(1));
    assert.deepEqual(storage, [
      [gl.RENDERBUFFER, 4, gl.RGBA16F, 32, 16],
      [gl.RENDERBUFFER, 4, gl.DEPTH_COMPONENT24, 32, 16]
    ]);
    const blits = calls.filter(call => call[0] === 'blitFramebuffer').map(call => call.slice(1));
    assert.deepEqual(blits, [[0, 0, 32, 16, 0, 0, 32, 16, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST]]);
    // The resolve reads the multisampled framebuffer the scene's meshes were drawn into.
    const blitAt = calls.findIndex(call => call[0] === 'blitFramebuffer');
    const read = calls
      .slice(0, blitAt)
      .findLast(call => call[0] === 'bindFramebuffer' && call[1] === gl.READ_FRAMEBUFFER);
    const attached = calls.filter(call => call[0] === 'framebufferRenderbuffer');
    assert.equal(attached.length, 2);
    let bound,
      drawn = 0;
    for (const call of calls.slice(0, blitAt)) {
      if (call[0] === 'bindFramebuffer' && call[1] === gl.FRAMEBUFFER) bound = call[2];
      if (/^draw(?:Arrays|Elements)/.test(call[0]) && bound === read[2]) drawn++;
    }
    assert.ok(drawn >= 2, 'both boxes are drawn into the framebuffer that is resolved');

    // The storage is kept from frame to frame, and the device is asked about formats once.
    calls.length = 0;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    assert.deepEqual(
      calls.filter(call => ['renderbufferStorageMultisample', 'getInternalformatParameter'].includes(call[0])),
      []
    );
    assert.equal(calls.filter(call => call[0] === 'blitFramebuffer').length, 1);
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

test('WebGL2 draws the post-processed scene single-sampled where the device gives no multisampled format', () => {
  for (const [options, expected] of [
    [{ sampleCounts: [] }, 1],
    [{ sampleCounts: [8, 2], depthCounts: [8, 4] }, 1],
    [{ sampleCounts: [8, 2], depthCounts: [8, 2] }, 2]
  ]) {
    const { canvas, calls } = glStandIn(options);
    const renderer = createWebGL2Renderer3D({ canvas });
    const fixture = shadowScene();
    try {
      Object.assign(renderer.postProcess, { enabled: true, msaa: true });
      assert.equal(renderer.render(fixture.scene, fixture.camera), true);
      assert.equal(renderer.info.postSamples, expected, JSON.stringify(options));
      assert.equal(calls.filter(call => call[0] === 'blitFramebuffer').length, expected > 1 ? 1 : 0);
    } finally {
      renderer.dispose();
      fixture.dispose();
    }
  }
  // Asked for and not given, multisampling has FXAA run in its place: the chain draws one pass more.
  {
    const { canvas } = glStandIn({ sampleCounts: [] });
    const renderer = createWebGL2Renderer3D({ canvas });
    const fixture = shadowScene();
    try {
      const draws = settings => {
        Object.assign(renderer.postProcess, { enabled: true, bloom: false, ...settings });
        assert.equal(renderer.render(fixture.scene, fixture.camera), true);
        return renderer.info.drawCalls;
      };
      const plain = draws({ msaa: false, fxaa: false });
      assert.equal(draws({ msaa: false, fxaa: true }), plain + 1);
      assert.equal(draws({ msaa: true, fxaa: false }), plain + 1);
      assert.equal(renderer.postProcess.fxaa, false, 'the settings themselves are left as they were');
    } finally {
      renderer.dispose();
      fixture.dispose();
    }
  }
  // Storage of a listed count that does not complete falls back for good, and its objects are let go.
  const { canvas, calls } = glStandIn({ complete: multisampled => !multisampled });
  const renderer = createWebGL2Renderer3D({ canvas });
  const fixture = shadowScene();
  try {
    Object.assign(renderer.postProcess, { enabled: true, msaa: true });
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    assert.equal(renderer.info.postSamples, 1);
    assert.equal(calls.filter(call => call[0] === 'renderbufferStorageMultisample').length, 2);
    assert.equal(calls.filter(call => call[0] === 'blitFramebuffer').length, 0);
    assert.equal(calls.filter(call => call[0] === 'deleteRenderbuffer').length, 2);
    calls.length = 0;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    assert.equal(calls.filter(call => call[0] === 'renderbufferStorageMultisample').length, 0);
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

test('WebGPU multisamples the post-processed scene into a resolve target and resolves its depth for the chain', async t => {
  const { canvas, device, textures, passes, pipelines } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, antialias: false });
  const fixture = shadowScene();
  try {
    renderer.postProcess.enabled = true;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    assert.equal(renderer.info.postSamples, 1);
    assert.equal(textures.filter(texture => texture.descriptor.sampleCount > 1).length, 0);

    renderer.postProcess.msaa = true;
    passes.length = 0;
    pipelines.length = 0;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    assert.equal(renderer.info.postSamples, 4);
    const multisampled = textures.filter(texture => texture.descriptor.sampleCount === 4);
    assert.deepEqual(
      multisampled.map(texture => [texture.format, texture.width, texture.height]),
      [
        ['rgba16float', 32, 16],
        ['depth24plus', 32, 16]
      ]
    );
    const [color, depth] = multisampled;
    const scene = passes.find(pass => pass.descriptor.colorAttachments[0]?.view?.texture === color);
    assert.ok(scene, 'the scene pass draws into the multisampled color');
    const resolved = scene.descriptor.colorAttachments[0].resolveTarget.texture;
    assert.deepEqual([resolved.format, resolved.descriptor.sampleCount ?? 1], ['rgba16float', 1]);
    assert.equal(scene.descriptor.depthStencilAttachment.view.texture, depth);
    assert.equal(scene.descriptor.depthStencilAttachment.depthStoreOp, 'store');
    // Every scene pipeline of that pass has four samples; the depth resolve writes the chain's single-sampled depth.
    const scenePipelines = pipelines.filter(pipeline => pipeline.fragment?.targets?.[0]?.format === 'rgba16float');
    assert.ok(scenePipelines.length > 0 && scenePipelines.every(pipeline => pipeline.multisample?.count === 4));
    const resolve = passes.find(
      pass =>
        pass.descriptor.colorAttachments.length === 0 &&
        pass.descriptor.depthStencilAttachment.view.texture.format === 'depth24plus' &&
        pass.descriptor.depthStencilAttachment.view.texture.descriptor.sampleCount === undefined
    );
    assert.ok(resolve && resolve.draws === 1, 'a depth resolve pass follows');
    assert.equal(passes.indexOf(resolve) > passes.indexOf(scene), true);

    // Turning it off draws single-sampled again and lets the storage go.
    renderer.postProcess.msaa = false;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    assert.equal(renderer.info.postSamples, 1);
    assert.deepEqual(
      multisampled.map(texture => texture.destroyed),
      [true, true]
    );
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

test('the high preset multisamples its post-processed scene and medium keeps FXAA', () => {
  const { low, medium, high } = WORLD3D_QUALITY_PRESETS;
  assert.deepEqual(
    [low, medium, high].map(preset => [preset.post, preset.msaa, preset.fxaa]),
    [
      [false, false, false],
      [true, false, true],
      [true, true, false]
    ]
  );
});
