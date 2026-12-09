// SPDX-License-Identifier: Apache-2.0
// Edge cases of World3D 7.1 through the public entries: the order of a mesh's transparent parts, which spot lights a
// frame keeps, render targets that would sample themselves, a custom hook's discard in shadow and depth passes, a
// half-float target the device cannot draw, and KTX2 cube maps. GL and GPU work runs on stand-in devices that record
// what they are asked; pixels need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import {
  LIGHT3D_LIMITS,
  Mesh3D,
  RenderList3D,
  RenderTarget3D,
  Scene3D,
  createBoxGeometry3D,
  createCustomShader3D,
  createDirectionalLight3D,
  createPerspectiveCamera3D,
  createSpotLight3D,
  createStandardMaterial3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import * as world3d from '@egret/engine/world3d';

/**
 * A WebGPU device whose textures, modules, bind groups, pipelines and passes record their descriptors, and each pass
 * the bind groups and pipelines it was given. `asyncPipelines` gives it createRenderPipelineAsync; `refuse` decides
 * which of those it rejects.
 */
function gpuStandIn(t, { asyncPipelines = true, refuse = () => false } = {}) {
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
    pipelines = [],
    modules = [];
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
    const record = { descriptor, groups: [], pipelines: [], draws: 0 };
    passes.push(record);
    return new Proxy(
      {
        setBindGroup: (index, group) => record.groups.push([index, group]),
        setPipeline: pipeline => record.pipelines.push(pipeline),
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
      createShaderModule(descriptor) {
        modules.push(descriptor);
        return { code: descriptor.code };
      },
      createBindGroup: descriptor => ({ descriptor }),
      createRenderPipeline(descriptor) {
        pipelines.push(descriptor);
        return { descriptor };
      },
      createRenderPipelineAsync(descriptor) {
        pipelines.push(descriptor);
        return refuse(descriptor)
          ? Promise.reject(new Error('the stand-in refuses this pipeline'))
          : Promise.resolve({ descriptor, background: true });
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
    {
      get: (target, name) =>
        name === 'createRenderPipelineAsync' && !asyncPipelines
          ? undefined
          : name in target
            ? target[name]
            : name === 'then'
              ? undefined
              : () => anything()
    }
  );
  const current = texture({ size: [32, 16], format: 'rgba8unorm' });
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: () => current };
  return {
    canvas: { width: 32, height: 16, getContext: () => context },
    device,
    textures,
    passes,
    pipelines,
    modules
  };
}

/**
 * A WebGL2 context that answers every call: constants are distinct numbers and unknown calls are recorded. It keeps
 * the bound framebuffer, program, unit and textures, what each framebuffer has attached, and the sources of each
 * program, and records every draw with them. `complete(colorFormat)` decides a framebuffer's completeness from the
 * internal format its colour texture was last given; `links(fragmentSource)` whether a program links.
 */
const UNIFORMS = ['uMap', 'uColor', 'uCustom[0]', 'uModel'];
function glStandIn({ complete = () => true, links = () => true, extensions = ['EXT_color_buffer_float'] } = {}) {
  const calls = [],
    draws = [];
  const constants = new Map();
  const state = new Map();
  const units = new Map();
  const attached = new Map(),
    formats = new Map();
  let serial = 0;
  const made = name => ({ made: name, serial: ++serial });
  const canvas = new EventTarget();
  const known = {
    drawingBufferWidth: 32,
    drawingBufferHeight: 16,
    canvas,
    getExtension: name => (extensions.includes(name) ? {} : null),
    getParameter: parameter =>
      parameter === gl.MAX_TEXTURE_SIZE ? 4096 : parameter === gl.MAX_SAMPLES ? 8 : (state.get(parameter) ?? null),
    isContextLost: () => false,
    createShader: () => ({ ...made('shader'), source: '' }),
    shaderSource(shader, source) {
      shader.source = source;
    },
    createProgram: () => ({ ...made('program'), shaders: [] }),
    attachShader(program, shader) {
      program.shaders.push(shader);
    },
    // Every program reports the material's map and custom parameters active, so materials bind them.
    getProgramParameter: (program, parameter) =>
      parameter === gl.ACTIVE_UNIFORMS
        ? UNIFORMS.length
        : links(program.shaders.map(shader => shader.source).at(-1) ?? ''),
    getShaderParameter: () => true,
    getUniformBlockIndex: () => gl.INVALID_INDEX,
    getUniformLocation: (_program, name) => ({ name }),
    getActiveUniform: (_program, index) => ({ name: UNIFORMS[index] }),
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getError: () => 0,
    getInternalformatParameter: () => Int32Array.from([4]),
    checkFramebufferStatus: () =>
      complete(formats.get(attached.get(state.get(gl.DRAW_FRAMEBUFFER_BINDING))))
        ? gl.FRAMEBUFFER_COMPLETE
        : gl.FRAMEBUFFER_INCOMPLETE_ATTACHMENT,
    activeTexture(unit) {
      state.set(gl.ACTIVE_TEXTURE, unit);
    },
    bindTexture(_target, texture) {
      units.set(state.get(gl.ACTIVE_TEXTURE) ?? gl.TEXTURE0, texture);
      state.set(gl.TEXTURE_BINDING_2D, texture);
    },
    texImage2D(...args) {
      calls.push(['texImage2D', ...args]);
      if (args[2] !== gl.DEPTH_COMPONENT24) formats.set(state.get(gl.TEXTURE_BINDING_2D), args[2]);
    },
    framebufferTexture2D(...args) {
      calls.push(['framebufferTexture2D', ...args]);
      if (args[1] === gl.COLOR_ATTACHMENT0) attached.set(state.get(gl.DRAW_FRAMEBUFFER_BINDING), args[3]);
    },
    bindFramebuffer(target, framebuffer) {
      calls.push(['bindFramebuffer', target, framebuffer]);
      if (target !== gl.READ_FRAMEBUFFER) state.set(gl.DRAW_FRAMEBUFFER_BINDING, framebuffer);
      if (target !== gl.DRAW_FRAMEBUFFER) state.set(gl.READ_FRAMEBUFFER_BINDING, framebuffer);
    },
    bindRenderbuffer(_target, buffer) {
      state.set(gl.RENDERBUFFER_BINDING, buffer);
    },
    useProgram(program) {
      state.set(gl.CURRENT_PROGRAM, program);
    }
  };
  const draw = name => () => {
    const framebuffer = state.get(gl.DRAW_FRAMEBUFFER_BINDING) ?? null;
    draws.push({
      name,
      framebuffer,
      color: attached.get(framebuffer),
      program: state.get(gl.CURRENT_PROGRAM),
      units: new Map(units)
    });
  };
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'])
    known[name] = draw(name);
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
        if (name.startsWith('create')) return made(name);
        return undefined;
      };
    }
  });
  canvas.getContext = () => gl;
  /** The fragment source a program was linked from. */
  const fragment = program => program?.shaders.map(shader => shader.source).at(-1) ?? '';
  return { canvas, gl, calls, draws, attached, fragment };
}

/** A scene that draws one box, lit by a shadow-casting sun, with a ground under it; the camera looks at the box. */
function boxScene(material, { ground = true, shadow = true } = {}) {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 3, 6).lookAt(0, 0, 0);
  scene.addChild(camera);
  const geometry = createBoxGeometry3D({});
  const box = new Mesh3D(geometry, material);
  box.castShadow = shadow;
  scene.addChild(box);
  const floor = createUnlitMaterial3D({});
  if (ground) {
    const plane = new Mesh3D(geometry, floor);
    plane.setScale(8, 0.1, 8).setPosition(0, -1, 0);
    plane.castShadow = false;
    scene.addChild(plane);
  }
  if (shadow) {
    const sun = createDirectionalLight3D({ castShadow: true });
    sun.setPosition(3, 6, 2).lookAt(0, 0, 0);
    scene.addChild(sun);
  }
  return {
    scene,
    camera,
    box,
    dispose() {
      geometry.dispose();
      floor.dispose();
    }
  };
}

test('RB01 the transparent parts of one mesh are drawn in the order of their first index', () => {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 50 });
  camera.setPosition(0, 0, 5).lookAt(0, 0, 0);
  scene.addChild(camera);
  const geometry = createBoxGeometry3D({});
  // The groups are declared last part first; only the first index tells them apart.
  geometry.clearGroups().addGroup(18, 18, 1).addGroup(0, 18, 0);
  const glass = [0, 1].map(() => createUnlitMaterial3D({ opacity: 0.5, alphaMode: 'blend' }));
  const mesh = new Mesh3D(geometry, glass);
  scene.addChild(mesh);
  const list = new RenderList3D();
  try {
    list.build(scene, camera);
    assert.deepEqual(
      list.transparent.map(item => [item.start, item.material === glass[0] ? 0 : 1]),
      [
        [0, 0],
        [18, 1]
      ]
    );
  } finally {
    list.clear();
    geometry.dispose();
    for (const material of glass) material.dispose();
  }
});

test('RB02 past the limit, spot lights whose cone reaches into the view are kept before nearer ones that do not', () => {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 100 });
  camera.setPosition(0, 0, 0).lookAt(0, 0, -1);
  scene.addChild(camera);
  const lamp = (name, position, target, options) => {
    const light = createSpotLight3D({ intensity: 4, angle: Math.PI / 8, ...options });
    light.name = name;
    light.setPosition(...position).lookAt(...target);
    scene.addChild(light);
    return light;
  };
  // Behind the camera and shining away from the view: each reaches the camera's place and lights nothing it sees.
  const behind = Array.from({ length: LIGHT3D_LIMITS.maxSpot }, (_, i) =>
    lamp('behind ' + i, [i - 1.5, 0, 2], [i - 1.5, 0, 10], { range: 6 })
  );
  // Far ahead, dimmer, shining down onto what the camera looks at; its range does not reach the camera.
  const ahead = lamp('ahead', [0, 8, -30], [0, 0, -32], { range: 12, intensity: 1 });
  const list = new RenderList3D();
  try {
    list.build(scene, camera);
    assert.equal(list.spotLights.length, LIGHT3D_LIMITS.maxSpot);
    assert.ok(list.spotLights.includes(ahead), 'the light that reaches into the view is kept');
    assert.equal(list.spotLights.filter(light => behind.includes(light)).length, LIGHT3D_LIMITS.maxSpot - 1);
    assert.equal(list.stats.lightsDropped, 1);
    // A light that casts a shadow keeps its place wherever it shines.
    behind[0].castShadow = true;
    const extra = lamp('extra ahead', [2, 8, -30], [2, 0, -32], { range: 12, intensity: 1 });
    list.build(scene, camera);
    assert.ok(list.spotLights.includes(behind[0]));
    assert.ok(list.spotLights.includes(ahead) && list.spotLights.includes(extra));
    // Kept lights stay in scene order.
    assert.deepEqual(
      list.spotLights.map(light => light.name),
      scene.children.filter(child => list.spotLights.includes(child)).map(light => light.name)
    );
  } finally {
    list.clear();
  }
});

test('RB03 a half-float target the context lists but will not complete is drawn in 8 bits, and so is every one after it', () => {
  let fixture;
  fixture = glStandIn({ complete: format => format !== fixture.gl.RGBA16F });
  const { canvas, gl, calls } = fixture;
  const renderer = createWebGL2Renderer3D({ canvas });
  const material = createUnlitMaterial3D({});
  const { scene, camera, dispose } = boxScene(material, { shadow: false });
  const first = new RenderTarget3D(8, 8, { format: 'rgba16f' }),
    second = new RenderTarget3D(4, 4, { format: 'rgba16f' });
  const colorFormats = (width, height) =>
    calls
      .filter(
        call => call[0] === 'texImage2D' && call[4] === width && call[5] === height && call[3] !== gl.DEPTH_COMPONENT24
      )
      .map(call => call[3]);
  try {
    assert.equal(renderer.render(scene, camera, first), true);
    assert.deepEqual(colorFormats(8, 8), [gl.RGBA16F, gl.SRGB8_ALPHA8], 'tried in half floats, then stored in 8 bits');
    calls.length = 0;
    assert.equal(renderer.render(scene, camera, second), true);
    assert.deepEqual(colorFormats(4, 4), [gl.SRGB8_ALPHA8], 'a later half-float target goes straight to 8 bits');
    // The post-processing chain's scene and its multisampled storage follow the same choice.
    Object.assign(renderer.postProcess, { enabled: true, msaa: true });
    calls.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    assert.equal(
      calls.some(call => call.includes(gl.RGBA16F)),
      false,
      'nothing more is asked for in half floats'
    );
    // An 8-bit target the context refuses is still refused.
    const refusing = glStandIn({ complete: () => false });
    const strict = createWebGL2Renderer3D({ canvas: refusing.canvas });
    const small = new RenderTarget3D(2, 2);
    try {
      assert.throws(() => strict.render(scene, camera, small), { code: 'WORLD3D_RESOURCE_FAILED' });
    } finally {
      strict.dispose();
      small.dispose();
    }
  } finally {
    renderer.dispose();
    first.dispose();
    second.dispose();
    material.dispose();
    dispose();
  }
});

test('RB04 WebGL2: a material that reads the target being drawn reads transparent black, not the target', () => {
  const { canvas, draws } = glStandIn();
  const renderer = createWebGL2Renderer3D({ canvas });
  const target = new RenderTarget3D(8, 8);
  const material = createUnlitMaterial3D({ map: target.texture });
  const { scene, camera, dispose } = boxScene(material, { ground: false, shadow: false });
  try {
    assert.equal(renderer.render(scene, camera, target), true);
    const into = draws.filter(draw => draw.framebuffer !== null && draw.color !== undefined);
    assert.ok(into.length > 0, 'the box is drawn into the target');
    const color = into[0].color;
    assert.ok(
      into.every(draw => ![...draw.units.values()].includes(color)),
      'no unit holds the target while it is drawn into'
    );
    // Drawn anywhere else, the same material reads the target.
    draws.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    assert.ok(draws.some(draw => draw.framebuffer === null && [...draw.units.values()].includes(color)));
  } finally {
    renderer.dispose();
    target.dispose();
    material.dispose();
    dispose();
  }
});

test('RB05 WebGPU: a material that reads the target being drawn binds transparent black, not the target', async t => {
  const { canvas, device, textures, passes } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const target = new RenderTarget3D(8, 8);
  const material = createUnlitMaterial3D({ map: target.texture });
  const { scene, camera, dispose } = boxScene(material, { ground: false, shadow: false });
  const sampledIn = (pass, texture) =>
    pass.groups.some(([, group]) => group.descriptor?.entries?.some(entry => entry.resource?.texture === texture));
  try {
    assert.equal(renderer.render(scene, camera, target), true);
    const color = textures.find(texture => texture.width === 8 && texture.format === 'rgba8unorm-srgb');
    const drawn = passes.filter(pass => pass.descriptor.colorAttachments[0]?.view?.texture === color);
    assert.equal(drawn.length, 1);
    assert.ok(drawn[0].draws > 0);
    assert.equal(sampledIn(drawn[0], color), false, 'the pass that draws into the target does not sample it');
    const stand = drawn[0].groups
      .flatMap(([, group]) => group.descriptor?.entries ?? [])
      .map(entry => entry.resource?.texture)
      .find(texture => texture?.width === 1 && texture.descriptor.usage !== undefined && texture !== color);
    assert.ok(stand, 'a 1x1 texture stands in for it');
    // Drawn to the canvas, the same material samples the target.
    passes.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    assert.ok(passes.some(pass => sampledIn(pass, color)));
  } finally {
    renderer.dispose();
    target.dispose();
    material.dispose();
    dispose();
  }
});

// A cut-out hook: half of every stripe is not drawn.
const CUT_GLSL =
  'vec4 customFragment(vec4 c, vec3 p, vec3 n, vec2 uv) { if (fract(uv.x * 4.0) < 0.5) discard; return c; }';
const CUT_WGSL =
  'fn customFragment(c: vec4f, p: vec3f, n: vec3f, uv: vec2f) -> vec4f { if (fract(uv.x * 4.0) < 0.5) { discard; } return c; }';
const TINT_GLSL = 'vec4 customFragment(vec4 c, vec3 p, vec3 n, vec2 uv) { return c * uCustom[0]; }';

test('RB06 WebGL2: a fragment hook that discards also runs in the shadow pass, and is left out where it cannot', () => {
  const material = createStandardMaterial3D({});
  material.shader = createCustomShader3D({ key: 'cut-glsl', glsl: CUT_GLSL });
  const plain = createStandardMaterial3D({});
  plain.shader = createCustomShader3D({ key: 'tint-glsl', glsl: TINT_GLSL, uniforms: [1, 0.5, 0.5, 1] });
  const depthSources = (fixture, draws) =>
    draws.map(draw => fixture.fragment(draw.program)).filter(source => source.includes('#define DEPTH_ONLY'));
  for (const [what, hooked, expected] of [
    ['a hook that discards', material, true],
    ['a hook that does not', plain, false]
  ]) {
    const fixture = glStandIn();
    const renderer = createWebGL2Renderer3D({ canvas: fixture.canvas });
    const { scene, camera, dispose } = boxScene(hooked);
    try {
      assert.equal(renderer.render(scene, camera), true);
      const sources = depthSources(fixture, fixture.draws);
      assert.ok(sources.length > 0, what + ': the box casts');
      assert.ok(
        sources.every(source => source.includes('#define CUSTOM_FRAGMENT') === expected),
        what + (expected ? ' runs in the shadow pass' : ' stays out of it')
      );
      if (expected) assert.ok(sources[0].includes('base.a = customFragment(base, vWorldPosition'));
    } finally {
      renderer.dispose();
      dispose();
    }
  }
  // A context that will not link the hook into a depth program draws the shadow without it.
  const fixture = glStandIn({
    links: source => !(source.includes('#define DEPTH_ONLY') && source.includes('#define CUSTOM_FRAGMENT'))
  });
  const renderer = createWebGL2Renderer3D({ canvas: fixture.canvas });
  const { scene, camera, dispose } = boxScene(material);
  try {
    assert.equal(renderer.render(scene, camera), true);
    const sources = depthSources(fixture, fixture.draws);
    assert.ok(sources.length > 0 && sources.every(source => !source.includes('#define CUSTOM_FRAGMENT')));
    fixture.draws.length = 0;
    assert.equal(renderer.render(scene, camera), true, 'and keeps drawing it so');
  } finally {
    renderer.dispose();
    dispose();
    material.dispose();
    plain.dispose();
  }
});

test('RB07 WebGPU: a fragment hook that discards runs in the shadow pass once its pipeline is made', async t => {
  const material = createStandardMaterial3D({});
  material.shader = createCustomShader3D({ key: 'cut-wgsl', wgsl: CUT_WGSL });
  const hooked = pipeline =>
    pipeline?.descriptor?.fragment?.module?.code?.includes('customFragment(base, input.') === true;
  const shadowPipelines = passes =>
    passes
      .filter(
        pass =>
          pass.descriptor.colorAttachments.length === 0 &&
          pass.descriptor.depthStencilAttachment.view.texture.format === 'depth32float'
      )
      .flatMap(pass => pass.pipelines);
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  {
    const { canvas, device, passes, modules } = gpuStandIn(t);
    const renderer = await createWebGPURenderer3D({ canvas, device });
    const { scene, camera, dispose } = boxScene(material);
    try {
      assert.equal(renderer.render(scene, camera), true);
      const first = shadowPipelines(passes);
      assert.ok(first.length > 0 && !first.some(hooked), 'drawn without the hook until its pipeline is made');
      const depth = modules.find(module => module.code.includes('customFragment(base, input.'));
      assert.ok(depth, 'a depth module calls the hook');
      assert.ok(depth.code.includes('var<private> sceneDistance'), 'with what the color pass declares for hooks');
      await settle();
      passes.length = 0;
      assert.equal(renderer.render(scene, camera), true);
      const next = shadowPipelines(passes);
      assert.ok(next.length > 0 && next.every(hooked), 'then the shadow is cut by the hook');
    } finally {
      renderer.dispose();
      dispose();
    }
  }
  {
    // A pipeline the device refuses to make leaves the shadow drawn without the hook.
    const { canvas, device, passes } = gpuStandIn(t, {
      refuse: descriptor => descriptor.fragment?.module?.code?.includes('customFragment(base, input.') === true
    });
    const renderer = await createWebGPURenderer3D({ canvas, device });
    const { scene, camera, dispose } = boxScene(material);
    try {
      assert.equal(renderer.render(scene, camera), true);
      await settle();
      passes.length = 0;
      assert.equal(renderer.render(scene, camera), true);
      const next = shadowPipelines(passes);
      assert.ok(next.length > 0 && !next.some(hooked));
    } finally {
      renderer.dispose();
      dispose();
    }
  }
  {
    // A device without background pipelines makes the hook's pipeline at once.
    const { canvas, device, passes } = gpuStandIn(t, { asyncPipelines: false });
    const renderer = await createWebGPURenderer3D({ canvas, device });
    const { scene, camera, dispose } = boxScene(material);
    try {
      assert.equal(renderer.render(scene, camera), true);
      const first = shadowPipelines(passes);
      assert.ok(first.length > 0 && first.every(hooked));
    } finally {
      renderer.dispose();
      dispose();
      material.dispose();
    }
  }
});

/** A KTX2 file of `faces` faces whose levels are stored as given; `sizes` are their unpacked byte lengths. */
function ktx2(
  vkFormat,
  edge,
  levels,
  { faces = 6, supercompression = 0, sizes = levels.map(level => level.length) } = {}
) {
  const header = 80 + 24 * levels.length,
    total = header + levels.reduce((sum, level) => sum + level.length, 0),
    bytes = new Uint8Array(total),
    view = new DataView(bytes.buffer);
  bytes.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
  [vkFormat, 1, edge, edge, 0, 0, faces, levels.length, supercompression].forEach((value, index) =>
    view.setUint32(12 + index * 4, value, true)
  );
  let offset = total;
  levels.forEach((level, index) => {
    offset -= level.length;
    bytes.set(level, offset);
    view.setBigUint64(80 + index * 24, BigInt(offset), true);
    view.setBigUint64(88 + index * 24, BigInt(level.length), true);
    view.setBigUint64(96 + index * 24, BigInt(sizes[index]), true);
  });
  return bytes;
}
/** Six faces of `size` bytes each, every byte telling its face and place. */
const faceLevel = size =>
  Uint8Array.from({ length: size * 6 }, (_, i) => (Math.floor(i / size) * 40 + (i % size)) & 255);

test('RB08 a KTX2 cube map is read into six faces, stored, compressed or wrapped in Zstandard or zlib', async () => {
  const { parseKtx2Cube3D, parseKtx23D, CubeTexture3D } = world3d;
  assert.equal(typeof parseKtx2Cube3D, 'function', 'the World3D entry reads KTX2 cube maps');
  // RGBA8, 2x2 faces: the largest level of each face.
  const rgba = await parseKtx2Cube3D(ktx2(43, 2, [faceLevel(16), faceLevel(4)]));
  assert.equal(rgba.colorSpace, 'srgb');
  assert.deepEqual(
    rgba.faces.map(face => [face.width, face.height, face.data[0], face.data.length]),
    [0, 1, 2, 3, 4, 5].map(face => [2, 2, face * 40, 16])
  );
  // BC1, 8x8 faces with two levels: four blocks, then one.
  const pieces = [faceLevel(32), faceLevel(8)];
  for (const [supercompression, pack] of [
    [0, data => data],
    [2, data => new Uint8Array(zlib.zstdCompressSync(data))],
    [3, data => new Uint8Array(zlib.deflateSync(data))]
  ]) {
    const cube = await parseKtx2Cube3D(
      ktx2(133, 8, pieces.map(pack), { supercompression, sizes: pieces.map(piece => piece.length) })
    );
    assert.equal(cube.colorSpace, 'linear');
    assert.deepEqual(
      cube.faces.map(face => [face.format, face.width, face.levels.map(level => [level.length, level[0]])]),
      [0, 1, 2, 3, 4, 5].map(face => [
        'bc1',
        8,
        [
          [32, face * 40],
          [8, face * 40]
        ]
      ]),
      'supercompression ' + supercompression
    );
    // The faces make a cube texture as they are.
    const texture = new CubeTexture3D(cube.faces, { colorSpace: cube.colorSpace, mipmaps: true });
    texture.dispose();
  }
  // What is not one cube map of a format read directly is refused, and a 2D reader points to the cube reader.
  await assert.rejects(parseKtx23D(ktx2(43, 2, [faceLevel(16)])), {
    code: 'WORLD3D_GLTF_UNSUPPORTED',
    message: /parseKtx2Cube3D/
  });
  await assert.rejects(parseKtx2Cube3D(ktx2(43, 2, [new Uint8Array(16)], { faces: 1 })), {
    code: 'WORLD3D_GLTF_UNSUPPORTED'
  });
  await assert.rejects(parseKtx2Cube3D(ktx2(0, 4, [new Uint8Array(12)], { supercompression: 1 })), {
    code: 'WORLD3D_GLTF_UNSUPPORTED'
  });
  await assert.rejects(parseKtx2Cube3D(ktx2(133, 8, [faceLevel(30)])), { code: 'WORLD3D_INPUT_INVALID' });
});

test('RB09 compressed cube faces are uploaded with every stored level on WebGL2 and WebGPU', async t => {
  const { parseKtx2Cube3D, CubeTexture3D } = world3d;
  const cube = await parseKtx2Cube3D(ktx2(134, 8, [faceLevel(32), faceLevel(8)]));
  const texture = new CubeTexture3D(cube.faces, { colorSpace: cube.colorSpace, mipmaps: true });
  const material = createUnlitMaterial3D({});
  try {
    {
      const { canvas, gl, calls } = glStandIn({
        extensions: ['EXT_color_buffer_float', 'WEBGL_compressed_texture_s3tc', 'WEBGL_compressed_texture_s3tc_srgb']
      });
      const renderer = createWebGL2Renderer3D({ canvas });
      const { scene, camera, dispose } = boxScene(material, { shadow: false });
      scene.background = texture;
      try {
        assert.equal(renderer.render(scene, camera), true);
        const uploads = calls.filter(call => call[0] === 'compressedTexImage2D').map(call => call.slice(1, 6));
        assert.deepEqual(
          uploads,
          [0, 1, 2, 3, 4, 5].flatMap(face => [
            [gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, 0x8c4d, 8, 8],
            [gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 1, 0x8c4d, 4, 4]
          ])
        );
        assert.ok(calls.some(call => call[0] === 'texParameteri' && call[2] === gl.TEXTURE_MAX_LEVEL && call[3] === 1));
        assert.equal(
          calls.some(call => call[0] === 'generateMipmap'),
          false
        );
      } finally {
        renderer.dispose();
        dispose();
      }
    }
    {
      const { canvas, device, textures } = gpuStandIn(t);
      const writes = [];
      device.features.add('texture-compression-bc');
      device.queue.writeTexture = (destination, _data, layout, size) => writes.push([destination, layout, size]);
      const renderer = await createWebGPURenderer3D({ canvas, device });
      const { scene, camera, dispose } = boxScene(material, { shadow: false });
      scene.background = texture;
      try {
        assert.equal(renderer.render(scene, camera), true);
        const made = textures.find(gpu => gpu.format === 'bc1-rgba-unorm-srgb');
        assert.ok(made, 'a compressed cube texture is made');
        assert.deepEqual(made.descriptor.size, [8, 8, 6]);
        assert.equal(made.descriptor.mipLevelCount, 2);
        assert.deepEqual(
          writes
            .filter(([destination]) => destination.texture === made)
            .map(([destination, layout, size]) => [
              destination.origin[2],
              destination.mipLevel,
              layout.bytesPerRow,
              size
            ]),
          [0, 1, 2, 3, 4, 5].flatMap(face => [
            [face, 0, 16, [8, 8]],
            [face, 1, 8, [4, 4]]
          ])
        );
      } finally {
        renderer.dispose();
        dispose();
      }
    }
  } finally {
    texture.dispose();
    material.dispose();
  }
});
