// SPDX-License-Identifier: Apache-2.0
// Three World3D image-quality rules through the public entries: cut-out materials spread their edge over the samples
// of a multisampled pass, standard materials reflect the ambient and hemisphere light where no environment map is
// set, and Lod3D chooses levels by the group's size on screen with a band that keeps it from flickering. LOD rules
// run on the CPU; GL and GPU work runs on stand-in devices that record what they are asked. Pixels need a browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ContactShadows3D,
  HeightField3D,
  Terrain3D,
  Lod3D,
  Mesh3D,
  Object3D,
  RenderList3D,
  RenderTarget3D,
  Scene3D,
  Texture3D,
  createMaterialPreset3D,
  createBoxGeometry3D,
  createDirectionalLight3D,
  createGradientCubeTexture3D,
  createLambertMaterial3D,
  createOrthographicCamera3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D,
  createUnlitMaterial3D,
  deserializeScene3D,
  serializeScene3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D, createWorld3DApp } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

const invalid = { code: 'WORLD3D_INPUT_INVALID' };

/** A perspective camera with a 90 degree view, so a sphere of radius r at distance d covers r / d of the height. */
function squareCamera(z = 0) {
  const camera = createPerspectiveCamera3D({ fov: 90, aspect: 1, near: 0.1, far: 1000 });
  camera.setPosition(0, 0, z);
  camera.updateViewMatrices();
  return camera;
}
/** Three empty levels chosen by screen size: the whole group above 0.3 of the height, then 0.1, then smaller. */
function screenGroup() {
  const levels = [new Object3D(), new Object3D(), new Object3D()];
  const lod = new Lod3D().addScreenLevel(levels[0], 1).addScreenLevel(levels[2], 0.1).addScreenLevel(levels[1], 0.3);
  lod.radius = 1;
  lod.updateWorldMatrix();
  return { lod, levels, shown: () => levels.map(level => level.visible) };
}

test('IQ01 screen levels switch at the share of the view height the group covers, sorted largest first', () => {
  const { lod, levels, shown } = screenGroup();
  const camera = squareCamera();
  assert.deepEqual(
    lod.levels.map(level => [levels.indexOf(level.object), level.screenSize]),
    [
      [0, 1],
      [1, 0.3],
      [2, 0.1]
    ]
  );
  // Radius 1 seen through a 90 degree view from distance d covers 1 / d of the height.
  assert.equal(lod.screenSizeFor(0, 0, 4, camera), 0.25);
  assert.equal(lod.levelFor(0, 0, 2, camera), 0);
  assert.equal(lod.levelFor(0, 0, 4, camera), 1);
  assert.equal(lod.levelFor(0, 0, 10, camera), 2, 'a group exactly at a share shows that level');
  assert.equal(lod.levelFor(0, 0, 50, camera), 2);
  assert.equal(lod.levelFor(0, 0, 0.5, camera), 0, 'larger than every share shows the first level');
  assert.equal(lod.levelFor(0, 0, 0, camera), 0, 'with the camera at its origin the group fills the view');
  lod.select(0, 0, 4, camera);
  assert.deepEqual([lod.currentLevel, ...shown()], [1, false, true, false]);
  // A narrower view or a zoom makes the same group larger on screen.
  camera.zoom = 2;
  assert.equal(lod.screenSizeFor(0, 0, 4, camera), 0.5);
  assert.equal(lod.levelFor(0, 0, 4, camera), 0);
  // An orthographic view shows the group at one size from any distance: radius 1 of a view 10 high is 0.2 of it.
  const flat = createOrthographicCamera3D({ height: 10 });
  assert.ok(Math.abs(lod.screenSizeFor(0, 0, 3, flat) - 0.2) < 1e-6);
  assert.ok(Math.abs(lod.screenSizeFor(0, 0, 300, flat) - 0.2) < 1e-6);
  assert.equal(lod.levelFor(0, 0, 300, flat), 1);
  flat.zoom = 0.25;
  assert.equal(lod.levelFor(0, 0, 3, flat), 2);
});

test('IQ02 the size on screen comes from the radius times the group scale, or from the first level meshes', () => {
  const geometry = createBoxGeometry3D({}),
    material = createUnlitMaterial3D({});
  try {
    const near = new Mesh3D(geometry, material),
      far = new Mesh3D(geometry, material);
    near.setPosition(1, 0, 0);
    const lod = new Lod3D().addScreenLevel(near, 1).addScreenLevel(far, 0.05);
    lod.setScale(2, 2, 2);
    lod.updateWorldMatrices();
    const camera = squareCamera();
    // Undefined radius: the sphere around the group origin that holds the first level, a unit box 2 off center.
    assert.equal(lod.radius, undefined);
    const measured = 2 + Math.sqrt(3);
    assert.ok(Math.abs(lod.screenSizeFor(0, 0, 10, camera) - measured / 10) < 1e-5);
    // A given radius is in the group's own units.
    lod.radius = 0.5;
    assert.ok(Math.abs(lod.screenSizeFor(0, 0, 10, camera) - 0.1) < 1e-6);
    assert.equal(lod.levelFor(0, 0, 10, camera), 0);
    assert.equal(lod.levelFor(0, 0, 25, camera), 1);
  } finally {
    geometry.dispose();
    material.dispose();
  }
});

test('IQ03 a band around each share keeps the level shown last; 0.1 by default for screen levels', () => {
  const { lod } = screenGroup();
  const camera = squareCamera();
  assert.equal(lod.hysteresis, undefined);
  const step = distance => {
    lod.select(0, 0, distance, camera);
    return lod.currentLevel;
  };
  // The first choice has nothing to keep.
  assert.equal(step(3.4), 1);
  lod.currentLevel = -1;
  assert.equal(step(2), 0);
  // 1 / 3.4 is past the 0.3 share but inside its band of 0.285 to 0.315: the group keeps the first level.
  assert.equal(step(3.4), 0);
  assert.equal(lod.levelFor(0, 0, 3.4, camera), 1, 'levelFor gives the level without the band');
  assert.equal(step(3.6), 1, 'beyond the band it changes');
  assert.equal(step(3.4), 1, 'and keeps that level coming back into the band');
  assert.equal(step(3.2), 1);
  assert.equal(step(3.1), 0);
  // A jump over several shares lands where the band allows.
  assert.equal(step(100), 2);
  assert.equal(step(9.6), 2, 'inside the band of 0.1');
  assert.equal(step(2), 0);
  // A band of 0 switches exactly at the shares; a band past 1 counts as 1, and one below 0 or not a number as 0.
  lod.hysteresis = 0;
  assert.equal(step(3.4), 1);
  assert.equal(step(3.3), 0);
  lod.hysteresis = Number.NaN;
  assert.equal(step(3.4), 1);
  lod.hysteresis = 5;
  assert.equal(step(2.5), 1, 'a band of 1 keeps a level from half to one and a half times the share');
  assert.equal(step(2.2), 0);
});

test('IQ04 distance levels choose exactly as before unless they are given a band', () => {
  const near = new Object3D(),
    mid = new Object3D(),
    far = new Object3D();
  const lod = new Lod3D().addLevel(far, 50).addLevel(near).addLevel(mid, 10);
  lod.updateWorldMatrix();
  assert.deepEqual(
    lod.levels.map(level => [level.distance, level.screenSize]),
    [
      [0, undefined],
      [10, undefined],
      [50, undefined]
    ]
  );
  const step = distance => {
    lod.select(0, 0, distance);
    return lod.currentLevel;
  };
  assert.deepEqual([9.9, 10, 9.9, 49.9, 50, 10, 9.99].map(step), [0, 1, 0, 1, 2, 1, 0]);
  // A camera changes nothing for distance levels.
  assert.equal(lod.levelFor(0, 0, 10, squareCamera()), 1);
  // With a band of 0.1 a threshold of 10 keeps the level shown last from 9.5 to 10.5.
  lod.hysteresis = 0.1;
  assert.deepEqual([9.9, 10.4, 10.6, 9.6, 9.4, 52, 47, 4].map(step), [0, 0, 1, 1, 0, 1, 1, 0]);
});

test('IQ05 levels are all chosen one way, take valid shares and need a camera for screen sizes', () => {
  const lod = new Lod3D().addScreenLevel(new Object3D(), 1);
  assert.throws(() => lod.addLevel(new Object3D(), 10), invalid);
  assert.throws(() => new Lod3D().addLevel(new Object3D()).addScreenLevel(new Object3D(), 0.5), invalid);
  for (const share of [0, -0.5, Number.NaN, Infinity, '0.5'])
    assert.throws(() => lod.addScreenLevel(new Object3D(), share), invalid);
  assert.equal(lod.levels.length, 1, 'a refused level is not added');
  lod.addScreenLevel(new Object3D(), 0.2);
  lod.updateWorldMatrix();
  assert.throws(() => lod.levelFor(0, 0, 5), invalid);
  assert.throws(() => lod.select(0, 0, 5), invalid);
  assert.throws(() => lod.screenSizeFor(0, 0, 5), invalid);
  assert.equal(new Lod3D().levelFor(0, 0, 5, squareCamera()), -1, 'a group without levels has none to give');
});

test('IQ06 clones and saved scenes keep the screen shares, the radius and the band', () => {
  const geometry = createBoxGeometry3D({}),
    material = createUnlitMaterial3D({});
  try {
    const scene = new Scene3D();
    const lod = new Lod3D()
      .addScreenLevel(new Mesh3D(geometry, material), 1)
      .addScreenLevel(new Mesh3D(geometry, material), 0.25);
    lod.radius = 2;
    lod.hysteresis = 0.2;
    scene.addChild(lod);
    const copy = lod.clone();
    assert.deepEqual([copy.levels.map(level => level.screenSize), copy.radius, copy.hysteresis], [[1, 0.25], 2, 0.2]);
    const restored = deserializeScene3D(JSON.parse(JSON.stringify(serializeScene3D(scene))));
    try {
      const again = restored.root.children[0];
      assert.ok(again instanceof Lod3D);
      assert.deepEqual(
        [again.levels.map(level => level.screenSize), again.radius, again.hysteresis],
        [[1, 0.25], 2, 0.2]
      );
      // Distance levels save as they always did and come back without a radius or a band.
      const plain = new Scene3D();
      plain.addChild(new Lod3D().addLevel(new Mesh3D(geometry, material)).addLevel(new Mesh3D(geometry, material), 30));
      const saved = serializeScene3D(plain);
      const entry = saved.nodes.find(node => node.type === 'lod');
      assert.deepEqual(
        entry.levels.map(level => Object.keys(level).sort()),
        [
          ['distance', 'node'],
          ['distance', 'node']
        ]
      );
      assert.equal('radius' in entry || 'hysteresis' in entry, false);
      const back = deserializeScene3D(saved);
      try {
        const group = back.root.children[0];
        assert.deepEqual(
          [group.levels.map(level => level.distance), group.radius, group.hysteresis],
          [[0, 30], undefined, undefined]
        );
      } finally {
        back.dispose();
      }
    } finally {
      restored.dispose();
    }
  } finally {
    geometry.dispose();
    material.dispose();
  }
});

test('IQ07 the render list chooses screen levels through the projection of the camera that draws', () => {
  const geometry = createBoxGeometry3D({}),
    material = createUnlitMaterial3D({});
  const scene = new Scene3D();
  const near = new Mesh3D(geometry, material),
    far = new Mesh3D(geometry, material);
  const lod = new Lod3D().addScreenLevel(near, 1).addScreenLevel(far, 0.2);
  lod.radius = 1;
  scene.addChild(lod);
  const camera = createPerspectiveCamera3D({ fov: 90, aspect: 1, near: 0.1, far: 500 });
  const list = new RenderList3D();
  try {
    camera.setPosition(0, 0, 4).lookAt(0, 0, 0);
    list.build(scene, camera);
    assert.deepEqual([lod.currentLevel, list.opaque.map(item => item.mesh)], [0, [near]]);
    // Zooming out makes the group smaller on screen without moving the camera.
    camera.zoom = 0.5;
    list.build(scene, camera);
    assert.deepEqual([lod.currentLevel, list.opaque.map(item => item.mesh)], [1, [far]]);
    // A camera that does not choose draws its own level and leaves the choice.
    const minimap = createPerspectiveCamera3D({ fov: 90, aspect: 1, near: 0.1, far: 500 });
    minimap.choosesLevels = false;
    minimap.setPosition(0, 3, 0).lookAt(0, 0, 0);
    list.build(scene, minimap);
    assert.deepEqual([lod.currentLevel, list.opaque.map(item => item.mesh)], [1, [near]]);
  } finally {
    list.clear();
    geometry.dispose();
    material.dispose();
  }
});

/**
 * A WebGPU device whose modules and pipelines record their descriptors. `antialias` and the target decide the samples
 * a pass has; the stand-in only keeps what it is asked.
 */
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
  const pipelines = [];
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
      createView: () => ({ texture: made }),
      destroy() {}
    };
    return made;
  };
  const device = new Proxy(
    {
      lost: new Promise(() => {}),
      limits: new Proxy({ maxTextureDimension2D: 4096 }, { get: (target, name) => target[name] ?? 65536 }),
      features: new Set(),
      queue: { writeBuffer() {}, writeTexture() {}, submit() {}, copyExternalImageToTexture() {} },
      createTexture: texture,
      createShaderModule: descriptor => ({ code: descriptor.code }),
      createBindGroup: descriptor => ({ descriptor }),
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
        new Proxy(
          {
            beginRenderPass: () => new Proxy({}, { get: () => () => undefined }),
            finish: () => ({})
          },
          { get: (target, name) => target[name] ?? (() => {}) }
        ),
      destroy() {}
    },
    { get: (target, name) => (name in target ? target[name] : name === 'then' ? undefined : () => anything()) }
  );
  const current = texture({ size: [32, 16], format: 'rgba8unorm' });
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: () => current };
  return { canvas: { width: 32, height: 16, getContext: () => context }, device, pipelines };
}

/**
 * A WebGL2 context that answers every call: constants are distinct numbers and unknown calls are recorded. It keeps
 * the bound framebuffer and program, which capabilities are enabled, and the sources of each program, and records
 * every draw with them. `antialias` is what getContextAttributes reports for the canvas.
 */
function glStandIn({ antialias = true } = {}) {
  const calls = [],
    draws = [];
  const constants = new Map(),
    state = new Map(),
    enabled = new Set();
  let serial = 0;
  const made = name => ({ made: name, serial: ++serial });
  const canvas = new EventTarget();
  const known = {
    drawingBufferWidth: 32,
    drawingBufferHeight: 16,
    canvas,
    getContextAttributes: () => ({ antialias, alpha: false, depth: true }),
    getExtension: name => (name === 'EXT_color_buffer_float' ? {} : null),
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
    getProgramParameter: (_program, parameter) => (parameter === gl.ACTIVE_UNIFORMS ? 0 : true),
    getShaderParameter: () => true,
    getUniformBlockIndex: () => gl.INVALID_INDEX,
    getUniformLocation: () => ({}),
    getActiveUniform: () => null,
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getError: () => 0,
    getInternalformatParameter: () => Int32Array.from([4]),
    checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    enable(capability) {
      calls.push(['enable', capability]);
      enabled.add(capability);
    },
    disable(capability) {
      calls.push(['disable', capability]);
      enabled.delete(capability);
    },
    bindFramebuffer(target, framebuffer) {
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
  const draw = () => () => {
    const program = state.get(gl.CURRENT_PROGRAM);
    draws.push({
      framebuffer: state.get(gl.DRAW_FRAMEBUFFER_BINDING) ?? null,
      fragment: program?.shaders.map(shader => shader.source).at(-1) ?? '',
      coverage: enabled.has(gl.SAMPLE_ALPHA_TO_COVERAGE)
    });
  };
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'])
    known[name] = draw();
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
  return { canvas, gl, calls, draws, enabled };
}

/** The defines a GLSL source starts with. */
const definesOf = source => new Set([...source.matchAll(/^#define (\w+)$/gm)].map(match => match[1]));
/** The source as the GLSL preprocessor leaves it for its own defines: only the lines of the branches taken. */
function resolveGlsl(source) {
  const defines = definesOf(source),
    kept = [],
    stack = [];
  const test = expression => {
    const plain = expression.replace(/defined\s*\(\s*(\w+)\s*\)/g, (_all, name) => String(defines.has(name)));
    assert.match(plain, /^[\s!&|()truefals]*$/, 'a condition the test can read: ' + expression);
    return Function('return (' + plain + ');')();
  };
  const active = () => stack.every(frame => frame.taking);
  for (const line of source.split('\n')) {
    const directive = /^\s*#\s*(ifdef|ifndef|if|elif|else|endif)\b\s*(.*)$/.exec(line);
    if (!directive) {
      if (active()) kept.push(line);
      continue;
    }
    const [, word, rest] = directive;
    if (word === 'ifdef' || word === 'ifndef' || word === 'if') {
      const value = word === 'if' ? test(rest) : defines.has(rest.trim()) === (word === 'ifdef');
      stack.push({ taking: value, taken: value });
    } else if (word === 'elif') {
      const frame = stack.at(-1);
      frame.taking = !frame.taken && test(rest);
      frame.taken ||= frame.taking;
    } else if (word === 'else') {
      const frame = stack.at(-1);
      frame.taking = !frame.taken;
      frame.taken = true;
    } else stack.pop();
  }
  assert.equal(stack.length, 0, 'every branch is closed');
  return kept.join('\n');
}

/** A box with the given material over a plain floor, both lit by a shadow-casting sun. */
function cutOutScene(material) {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 3, 6).lookAt(0, 0, 0);
  scene.addChild(camera);
  const geometry = createBoxGeometry3D({}),
    floorMaterial = createUnlitMaterial3D({});
  const box = new Mesh3D(geometry, material);
  box.castShadow = true;
  scene.addChild(box);
  const floor = new Mesh3D(geometry, floorMaterial);
  floor.setScale(8, 0.1, 8).setPosition(0, -1, 0);
  scene.addChild(floor);
  const sun = createDirectionalLight3D({ castShadow: true });
  sun.setPosition(3, 6, 2).lookAt(0, 0, 0);
  scene.addChild(sun);
  return {
    scene,
    camera,
    dispose() {
      geometry.dispose();
      floorMaterial.dispose();
    }
  };
}

const WGSL_DISCARD = 'if (base.a < material.params.x) { discard; }';
const GLSL_DISCARD = 'if (base.a < uAlphaCutoff) discard;';

test('IQ08 WebGPU: a cut-out material spreads its edge over the samples of a multisampled pass', async t => {
  const { canvas, device, pipelines } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device });
  const leaves = createStandardMaterial3D({ alphaMode: 'mask', alphaCutoff: 0.4 });
  const { scene, camera, dispose } = cutOutScene(leaves);
  const target = new RenderTarget3D(8, 8);
  const masked = kind =>
    pipelines.filter(pipeline => / alphaMask\b/.test(pipeline.label) && pipeline.label.includes('/' + kind + '/'));
  try {
    assert.equal(renderer.render(scene, camera), true);
    const [color] = masked('canvas');
    assert.deepEqual(color.multisample, { count: 4, alphaToCoverageEnabled: true });
    const code = color.fragment.module.code;
    assert.match(
      code,
      /let alphaCoverage = clamp\(\(base\.a - material\.params\.x\) \/ max\(fwidth\(base\.a\), 0\.0001\) \+ 0\.5, 0\.0, 1\.0\);/
    );
    assert.ok(code.includes('if (alphaCoverage <= 0.0) { discard; }'));
    assert.ok(code.includes('return vec4f(color, alphaCoverage);'), 'the coverage is the alpha the samples are cut by');
    assert.ok(!code.includes(WGSL_DISCARD));
    // The shadow map keeps the hard cut.
    const [shadow] = masked('depth');
    assert.ok(shadow, 'the box casts a shadow');
    assert.equal(shadow.multisample.alphaToCoverageEnabled, undefined);
    assert.ok(shadow.fragment.module.code.includes(WGSL_DISCARD));
    assert.ok(!shadow.fragment.module.code.includes('fwidth'));
    // Opaque materials of the same pass are drawn as before.
    const plain = pipelines.filter(
      pipeline => pipeline.label.startsWith('unlit') && pipeline.label.includes('/canvas/')
    );
    assert.ok(plain.length > 0 && plain.every(pipeline => pipeline.multisample.alphaToCoverageEnabled === undefined));
    // A single-sampled render target cuts hard.
    assert.equal(renderer.render(scene, camera, target), true);
    const [single] = masked('target');
    assert.deepEqual(single.multisample, { count: 1 });
    assert.ok(single.fragment.module.code.includes(WGSL_DISCARD));
    assert.ok(single.fragment.module.code.includes('return vec4f(color, 1.0);'));
    // A multisampled post-processed scene covers samples as the canvas does.
    Object.assign(renderer.postProcess, { enabled: true, msaa: true });
    assert.equal(renderer.render(scene, camera), true);
    const [post] = masked('hdr-msaa');
    assert.deepEqual(post.multisample, { count: 4, alphaToCoverageEnabled: true });
    assert.ok(post.fragment.module.code.includes('alphaCoverage'));
  } finally {
    renderer.dispose();
    target.dispose();
    leaves.dispose();
    dispose();
  }
});

test('IQ09 WebGPU: without multisampling a cut-out material keeps its hard cut', async t => {
  const { canvas, device, pipelines } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, antialias: false });
  const leaves = createUnlitMaterial3D({ alphaMode: 'mask' });
  const { scene, camera, dispose } = cutOutScene(leaves);
  try {
    assert.equal(renderer.render(scene, camera), true);
    const color = pipelines.find(
      pipeline => / alphaMask\b/.test(pipeline.label) && pipeline.label.includes('/canvas/')
    );
    assert.deepEqual(color.multisample, { count: 1 });
    assert.ok(color.fragment.module.code.includes(WGSL_DISCARD));
    assert.ok(!color.fragment.module.code.includes('alphaCoverage'));
  } finally {
    renderer.dispose();
    leaves.dispose();
    dispose();
  }
});

test('IQ10 WebGL2: a cut-out material covers samples only while drawing into a multisampled output', () => {
  const { canvas, gl, calls, draws, enabled } = glStandIn();
  const renderer = createWebGL2Renderer3D({ canvas });
  const leaves = createStandardMaterial3D({ alphaMode: 'mask' });
  const { scene, camera, dispose } = cutOutScene(leaves);
  const target = new RenderTarget3D(8, 8);
  const coverageCalls = () => calls.filter(call => call[1] === gl.SAMPLE_ALPHA_TO_COVERAGE).map(call => call[0]);
  try {
    assert.equal(renderer.render(scene, camera), true);
    const cut = draws.filter(draw => definesOf(draw.fragment).has('ALPHA_MASK'));
    const shadow = cut.filter(draw => definesOf(draw.fragment).has('DEPTH_ONLY'));
    const color = cut.filter(draw => !definesOf(draw.fragment).has('DEPTH_ONLY'));
    assert.ok(shadow.length > 0 && color.length > 0);
    for (const draw of color) {
      assert.equal(draw.coverage, true, 'drawn with alpha to coverage');
      assert.ok(definesOf(draw.fragment).has('ALPHA_TO_COVERAGE'));
      const code = resolveGlsl(draw.fragment);
      assert.ok(
        code.includes(
          'float alphaCoverage = clamp((base.a - uAlphaCutoff) / max(fwidth(base.a), 0.0001) + 0.5, 0.0, 1.0);'
        )
      );
      assert.ok(code.includes('if (alphaCoverage <= 0.0) discard;'));
      assert.ok(code.includes('outColor = vec4(color, alphaCoverage);'));
      assert.ok(!code.includes(GLSL_DISCARD));
    }
    for (const draw of shadow) {
      assert.equal(draw.coverage, false, 'the shadow map is not drawn with it');
      const code = resolveGlsl(draw.fragment);
      assert.ok(code.includes(GLSL_DISCARD) && !code.includes('fwidth'));
    }
    assert.ok(
      draws.filter(draw => !definesOf(draw.fragment).has('ALPHA_MASK')).every(draw => !draw.coverage),
      'nor is any other material'
    );
    assert.equal(enabled.has(gl.SAMPLE_ALPHA_TO_COVERAGE), false, 'it is off once the view is drawn');
    // A render target is single-sampled: the same material cuts hard there.
    draws.length = calls.length = 0;
    assert.equal(renderer.render(scene, camera, target), true);
    assert.ok(draws.every(draw => !draw.coverage && !definesOf(draw.fragment).has('ALPHA_TO_COVERAGE')));
    assert.deepEqual(
      coverageCalls().filter(call => call === 'enable'),
      []
    );
    // The multisampled post-processed scene covers samples again.
    Object.assign(renderer.postProcess, { enabled: true, msaa: true });
    draws.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    assert.ok(draws.some(draw => draw.coverage && definesOf(draw.fragment).has('ALPHA_TO_COVERAGE')));
    assert.equal(enabled.has(gl.SAMPLE_ALPHA_TO_COVERAGE), false);
  } finally {
    renderer.dispose();
    target.dispose();
    leaves.dispose();
    dispose();
  }
});

test('IQ11 WebGL2: a canvas without antialiasing keeps the hard cut', () => {
  const { canvas, gl, calls, draws } = glStandIn({ antialias: false });
  const renderer = createWebGL2Renderer3D({ canvas, antialias: false });
  const leaves = createUnlitMaterial3D({ alphaMode: 'mask' });
  const { scene, camera, dispose } = cutOutScene(leaves);
  try {
    assert.equal(renderer.render(scene, camera), true);
    const color = draws.filter(
      draw => definesOf(draw.fragment).has('ALPHA_MASK') && !definesOf(draw.fragment).has('DEPTH_ONLY')
    );
    assert.ok(color.length > 0);
    for (const draw of color) {
      assert.equal(draw.coverage, false);
      assert.ok(resolveGlsl(draw.fragment).includes(GLSL_DISCARD));
    }
    assert.equal(
      calls.some(call => call[0] === 'enable' && call[1] === gl.SAMPLE_ALPHA_TO_COVERAGE),
      false
    );
  } finally {
    renderer.dispose();
    leaves.dispose();
    dispose();
  }
});

/** A metal sphere stand-in: a box of a standard material lit by ambient and hemisphere light only, or also by `environment`. */
function metalScene(material, environment) {
  const { scene, camera, dispose } = cutOutScene(material);
  if (environment) scene.environment = environment;
  return { scene, camera, dispose };
}
const WGSL_FALLBACK =
  'let prefiltered = (frame.ambient.rgb + mix(frame.hemisphereGround.rgb, frame.hemisphereSky.rgb, reflected.y * 0.5 + 0.5)) * material.params.y;';
const WGSL_ENVIRONMENT =
  'let prefiltered = textureSampleLevel(environmentMap, environmentSampler, reflected, s.roughness * frame.output.y).rgb * frame.output.x * material.params.y;';
const GLSL_FALLBACK =
  'vec3 prefiltered = (uAmbient.rgb + mix(uHemisphereGround.rgb, uHemisphereSky.rgb, reflected.y * 0.5 + 0.5)) * uEnvironmentScale;';
const GLSL_ENVIRONMENT =
  'vec3 prefiltered = textureLod(uEnvironment, reflected, s.roughness * uOutput.y).rgb * uOutput.x * uEnvironmentScale;';
const SPLIT_SUM = 'color += prefiltered * (s.f0 * scaleBias.x + scaleBias.y) * occlusion;';

test('IQ12 WebGPU: without an environment map a standard material reflects the ambient and hemisphere light', async t => {
  const { canvas, device, pipelines } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, antialias: false });
  const metal = createStandardMaterial3D({ metallic: 1, roughness: 0.3 }),
    matte = createLambertMaterial3D({});
  const sky = createGradientCubeTexture3D([0.4, 0.6, 1], [0.8, 0.8, 0.8], [0.2, 0.2, 0.2]);
  const bare = metalScene(metal);
  const lambert = metalScene(matte);
  const lit = metalScene(metal, sky);
  const colorCode = prefix =>
    pipelines
      .filter(pipeline => pipeline.label.startsWith(prefix) && pipeline.label.includes('/canvas/'))
      .map(pipeline => pipeline.fragment.module.code);
  try {
    assert.equal(renderer.render(bare.scene, bare.camera), true);
    const [fallback] = colorCode('standard');
    assert.ok(fallback.includes(WGSL_FALLBACK), 'the reflection reads the ambient and hemisphere light');
    assert.ok(fallback.includes(SPLIT_SUM));
    assert.ok(!fallback.includes('environmentMap, environmentSampler'));
    pipelines.length = 0;
    assert.equal(renderer.render(lambert.scene, lambert.camera), true);
    assert.ok(
      colorCode('lambert').every(code => !code.includes('prefiltered')),
      'other shadings gain no reflection'
    );
    // With an environment map the reflection reads it as before.
    pipelines.length = 0;
    assert.equal(renderer.render(lit.scene, lit.camera), true);
    const [mapped] = colorCode('standard');
    assert.ok(mapped.includes(WGSL_ENVIRONMENT) && mapped.includes(SPLIT_SUM));
    assert.ok(!mapped.includes(WGSL_FALLBACK));
  } finally {
    renderer.dispose();
    metal.dispose();
    matte.dispose();
    sky.dispose();
    for (const fixture of [bare, lambert, lit]) fixture.dispose();
  }
});

test('IQ13 WebGL2: without an environment map a standard material reflects the ambient and hemisphere light', () => {
  const { canvas, draws } = glStandIn({ antialias: false });
  const renderer = createWebGL2Renderer3D({ canvas, antialias: false });
  const metal = createStandardMaterial3D({ metallic: 1, roughness: 0.3 }),
    matte = createLambertMaterial3D({});
  const sky = createGradientCubeTexture3D([0.4, 0.6, 1], [0.8, 0.8, 0.8], [0.2, 0.2, 0.2]);
  const colorCode = shading =>
    draws
      .filter(draw => definesOf(draw.fragment).has('SHADING_' + shading))
      .map(draw => ({ defines: definesOf(draw.fragment), code: resolveGlsl(draw.fragment) }));
  const bare = metalScene(metal),
    lambert = metalScene(matte),
    lit = metalScene(metal, sky);
  try {
    assert.equal(renderer.render(bare.scene, bare.camera), true);
    const [fallback] = colorCode('STANDARD');
    assert.ok(!fallback.defines.has('USE_ENVIRONMENT'));
    assert.ok(fallback.code.includes(GLSL_FALLBACK) && fallback.code.includes(SPLIT_SUM));
    draws.length = 0;
    assert.equal(renderer.render(lambert.scene, lambert.camera), true);
    assert.ok(colorCode('LAMBERT').every(({ code }) => !code.includes('prefiltered')));
    draws.length = 0;
    assert.equal(renderer.render(lit.scene, lit.camera), true);
    const [mapped] = colorCode('STANDARD');
    assert.ok(mapped.defines.has('USE_ENVIRONMENT'));
    assert.ok(mapped.code.includes(GLSL_ENVIRONMENT) && mapped.code.includes(SPLIT_SUM));
    assert.ok(!mapped.code.includes(GLSL_FALLBACK));
  } finally {
    renderer.dispose();
    metal.dispose();
    matte.dispose();
    sky.dispose();
    for (const fixture of [bare, lambert, lit]) fixture.dispose();
  }
});

// Break caught: with the chain on, a cut-out with toneMapped = false is drawn after the chain, onto the output, and must
// spread its edge over the samples there as a draw without the chain does; a render target's output cuts hard.
test('IQ14 WebGL2: an untoned cut-out drawn after the post chain covers samples only on a multisampled canvas', () => {
  const colorCut = draw => definesOf(draw.fragment).has('ALPHA_MASK') && !definesOf(draw.fragment).has('DEPTH_ONLY');
  for (const antialias of [true, false]) {
    const { canvas, gl, draws, enabled } = glStandIn({ antialias });
    const renderer = createWebGL2Renderer3D({ canvas, antialias });
    const leaves = createStandardMaterial3D({ alphaMode: 'mask', toneMapped: false });
    const { scene, camera, dispose } = cutOutScene(leaves);
    const target = new RenderTarget3D(8, 8);
    try {
      Object.assign(renderer.postProcess, { enabled: true, msaa: true });
      assert.equal(renderer.render(scene, camera), true);
      const onCanvas = draws.filter(colorCut);
      assert.ok(onCanvas.length > 0);
      for (const draw of onCanvas) {
        assert.equal(draw.framebuffer, null, 'drawn onto the canvas, after the chain');
        assert.equal(draw.coverage, antialias, 'with alpha to coverage where the canvas is multisampled');
        assert.equal(definesOf(draw.fragment).has('ALPHA_TO_COVERAGE'), antialias);
      }
      assert.equal(enabled.has(gl.SAMPLE_ALPHA_TO_COVERAGE), false, 'it is off once the frame is drawn');
      draws.length = 0;
      assert.equal(renderer.render(scene, camera, target), true);
      const onTarget = draws.filter(colorCut);
      assert.ok(onTarget.length > 0);
      assert.ok(onTarget.every(draw => !draw.coverage && !definesOf(draw.fragment).has('ALPHA_TO_COVERAGE')));
    } finally {
      renderer.dispose();
      target.dispose();
      leaves.dispose();
      dispose();
    }
  }
});

test('IQ15 footprint shadows share one transparent draw, hug the receiver and fade with height', () => {
  const scene = new Scene3D(),
    batch = scene.addChild(new ContactShadows3D(2)),
    list = new RenderList3D();
  const material = batch.material,
    map = material.map;
  assert.equal(batch.count, 0);
  assert.equal(batch.castShadow, false);
  assert.equal(batch.pickable, false);
  assert.equal(material.depthWrite, false);
  assert.equal(material.depthTest, true);
  assert.equal(material.alphaMode, 'blend');
  const pixels = map.source.data,
    w = map.source.width;
  assert.ok(pixels[4 * (w + 1) * (w / 2) + 3] > 250);
  assert.equal(pixels[3], 0);
  const footprint = { radiusX: 0.25, radiusZ: 0.4, opacity: 0.6 };
  assert.equal(batch.addContact(0, 0, 0, footprint), true);
  assert.equal(batch.addContact(1, 0, 0, { ...footprint, height: 1, maxHeight: 1 }), false);
  assert.equal(
    batch.addContact(1, 0, 0, { ...footprint, normal: [0, 3, 4], height: 0.5, maxHeight: 1, yaw: 0.65 }),
    true
  );
  assert.equal(batch.count, 2);
  assert.ok(Math.abs(batch.instanceColors[3] - 0.6) < 1e-6 && Math.abs(batch.instanceColors[7] - 0.15) < 1e-6);
  const at = batch.instanceMatrices;
  assert.ok(Math.abs(at[0] - 0.25) < 1e-6);
  assert.ok(at[13] > 0);
  for (const i of [16, 20]) assert.ok(Math.abs(3 * at[i + 1] + 4 * at[i + 2]) < 1e-6);
  assert.ok(Math.hypot(at[16], at[17], at[18]) > 0.25);
  assert.throws(() => batch.addContact(3, 2, 1), { code: 'WORLD3D_BUDGET' });
  list.build(scene, squareCamera(4));
  assert.equal(list.transparent.length, 1);
  assert.equal(list.transparent[0].mesh, batch);
  batch.clear();
  assert.equal(batch.count, 0);
  assert.throws(() => batch.addContact(3, 2, 1, { normal: [0, 0, 0] }), invalid);
  assert.throws(() => batch.addContact(Infinity, 2, 1), invalid);
  assert.equal(batch.count, 0);
  batch.addContact(3, 2, 1);
  assert.equal(batch.instanceMatrices, at);
  batch.dispose();
  assert.ok(batch.geometry.isDisposed && material.isDisposed && map.isDisposed);
  assert.throws(() => batch.addContact(0, 0, 0), { code: 'WORLD3D_DISPOSED' });
});

test('IQ16 contact shadows follow actual render height, camera projection and batch transform', () => {
  const b = new ContactShadows3D(2),
    camera = squareCamera(),
    opts = { radiusX: 0.2, radiusZ: 0.3, opacity: 1 };
  assert.throws(() => b.beginFrame(camera, 0), invalid);
  assert.throws(() => b.beginFrame(camera, 100, -1), invalid);
  b.beginFrame(camera, 100, 1);
  assert.equal(b.addContact(0, 0, -10, opts), true);
  assert.ok(Math.abs(b.instanceColors[3] - 0.5) < 1e-5, 'radius 1.5 pixels is half visible');
  assert.equal(b.addContact(0, 0, 10, opts), false);
  b.beginFrame(camera, 50, 1);
  assert.equal(b.addContact(0, 0, -10, opts), false);
  assert.equal(b.count, 0);
  b.setPosition(0, 0, 8);
  b.beginFrame(camera, 50, 1);
  assert.equal(b.addContact(0, 0, -10, opts), true);
  assert.equal(b.instanceColors[3], 1);
  const map = createOrthographicCamera3D({ height: 5, aspect: 2 });
  b.beginFrame(map, 100, 1);
  assert.equal(b.addContact(0, 0, -16, opts), true);
  assert.equal(b.addContact(0, 0, -50, opts), true);
  assert.equal(b.instanceColors[3], b.instanceColors[7]);
  b.clear();
  assert.equal(b.addContact(0, 0, -1e4, opts), true);
  b.dispose();
});

test('standard surface profiles keep source textures, stay out of the transparent pass and use no custom shader', () => {
  const image = new Texture3D({ width: 1, height: 1, data: new Uint8Array([120, 100, 85, 255]) });
  const options = { color: [0.8, 0.7, 0.6], map: image, normalMap: image };
  const skin = createMaterialPreset3D('skin', options),
    hair = createMaterialPreset3D('hair', options),
    cloth = createMaterialPreset3D('cloth', options),
    dry = createMaterialPreset3D('wetGround', { ...options, wetness: 0, reflectionMap: image }),
    damp = createMaterialPreset3D('wetGround', { ...options, wetness: 0.5 }),
    wet = createMaterialPreset3D('wetGround', { ...options, reflectionMap: image });
  const override = createMaterialPreset3D('hair', { roughness: 0.9, alphaCutoff: 0.6 });
  const all = [skin, hair, cloth, dry, damp, wet];
  try {
    for (const m of all) {
      assert.equal(m.shading, 'standard');
      assert.equal(m.shader, undefined);
      assert.equal(m.metallic, 0);
      assert.equal(m.transmission, 0);
      assert.ok(m.toneMapped && m.depthWrite && !m.isTransparent);
      assert.equal(m.map, image);
      assert.equal(m.normalMap, image);
    }
    assert.deepEqual(options.color, [0.8, 0.7, 0.6]);
    assert.deepEqual(skin.color, new Float32Array(options.color));
    assert.ok(skin.roughness > hair.roughness && skin.normalScale < 1 && skin.clearcoat === 0);
    assert.equal(hair.side, 'double');
    assert.equal(hair.alphaMode, 'mask');
    assert.equal(override.roughness, 0.9);
    assert.equal(override.alphaCutoff, 0.6);
    assert.ok(cloth.sheen > hair.sheen && hair.sheen > 0 && cloth.sheenRoughness > hair.sheenRoughness);
    assert.equal(dry.reflectionMap, undefined);
    assert.equal(damp.reflectionMap, undefined);
    assert.equal(wet.reflectionMap, image);
    assert.ok(dry.roughness > damp.roughness && damp.roughness > wet.roughness);
    assert.ok(dry.color[0] > damp.color[0] && damp.color[0] > wet.color[0]);
    assert.ok(dry.clearcoat === 0 && damp.clearcoat < wet.clearcoat);
    assert.throws(() => createMaterialPreset3D('other'), invalid);
    assert.throws(() => createMaterialPreset3D('skin', { wetness: 1 }), invalid);
    for (const wetness of [-1, 2, NaN]) assert.throws(() => createMaterialPreset3D('wetGround', { wetness }), invalid);
  } finally {
    for (const m of all) m.dispose();
    override.dispose();
    image.dispose();
  }
});

/** Pick an automatic tier without a frame loop or an actual browser. Restore the host before drawing. */
async function automaticApp(tier) {
  const [host, key, value] =
    tier === 'low' ? [globalThis, 'matchMedia', () => ({ matches: true })] : [navigator, 'deviceMemory', 4];
  const saved = Object.getOwnPropertyDescriptor(host, key);
  Object.defineProperty(host, key, { configurable: true, value });
  try {
    return await createWorld3DApp(glStandIn().canvas, { backend: 'webgl2' });
  } finally {
    if (saved) Object.defineProperty(host, key, saved);
    else Reflect.deleteProperty(host, key);
  }
}

test('IQ17 automatic detail moves distance and projected-size thresholds without editing the scene', async () => {
  const scene = new Scene3D(),
    camera = squareCamera();
  const geometry = createBoxGeometry3D({}),
    material = createUnlitMaterial3D({});
  const near = new Mesh3D(geometry, material),
    far = new Mesh3D(geometry, material);
  near.castShadow = far.castShadow = true;
  const distance = new Lod3D().addLevel(near).addLevel(far, 10);
  distance.hysteresis = 0.1;
  const screen = new Lod3D().addScreenLevel(new Object3D()).addScreenLevel(new Object3D(), 0.1);
  screen.radius = 1;
  scene.addChild(distance);
  scene.addChild(screen);
  const list = new RenderList3D();
  const low = await automaticApp('low');
  const draw = (app, z, level) => {
    camera.setPosition(0, 0, z);
    assert.equal(app.renderer.render(scene, camera), true);
    assert.deepEqual([distance.currentLevel, screen.currentLevel], [level, level]);
    assert.deepEqual([near.visible, far.visible], [level === 0, level === 1]);
  };
  try {
    assert.equal(low.quality, 'low');
    draw(low, 2, 0);
    draw(low, 7, 1);
    draw(low, 6.2, 1);
    draw(low, 5.8, 0);
    draw(low, 6.4, 0);
    camera.choosesLevels = false;
    draw(low, 7, 0);
    assert.ok(
      far.lastDrawnBuild > near.lastDrawnBuild,
      'secondary view draws its own biased level without publishing it'
    );
    camera.choosesLevels = true;
    const medium = await automaticApp('medium');
    try {
      assert.equal(medium.quality, 'medium');
      draw(low, 7.9, 1);
      draw(medium, 7.9, 0);
      draw(medium, 8.6, 1);
      draw(medium, 7.9, 1);
      draw(low, 9.9, 1);
      list.build(scene, camera);
      assert.deepEqual(
        [distance.currentLevel, screen.currentLevel],
        [0, 0],
        'another list must not inherit a shifted band'
      );
      assert.deepEqual(list.shadowCasters, [near]);
      draw(low, 9.9, 1);
      assert.equal(distance.levelFor(0, 0, 9.9), 0);
      assert.equal(screen.levelFor(0, 0, 9.9, camera), 0);
      distance.select(0, 0, 9.9);
      assert.equal(distance.currentLevel, 0);
      draw(low, 9.9, 1);
      low.setQuality('low');
      draw(low, 9.9, 0);
      assert.equal(distance.levels[1].distance, 10);
      assert.equal(screen.levels[1].screenSize, 0.1);
    } finally {
      medium.dispose();
    }
  } finally {
    low.dispose();
    list.clear();
    geometry.dispose();
    material.dispose();
  }
});

test('IQ18 automatic detail reuses terrain chunk levels and keeps the authored bias and manual update', async () => {
  const material = createUnlitMaterial3D({});
  const field = new HeightField3D({ columns: 9, rows: 9, width: 1, depth: 1 });
  const terrain = new Terrain3D(field, material, { chunkCells: 8, levels: 3, lodDistance: 10 });
  const scene = new Scene3D(),
    camera = squareCamera();
  scene.addChild(terrain);
  const low = await automaticApp('low');
  const draw = (z, level) => {
    camera.setPosition(0, 0, z);
    assert.equal(low.renderer.render(scene, camera), true);
    assert.deepEqual(terrain.chunkLevels, [level]);
    return terrain.children[0].geometry;
  };
  try {
    const near = draw(2, 0),
      far = draw(8, 1);
    assert.ok(far.drawCount < near.drawCount);
    terrain.update(camera);
    assert.deepEqual(terrain.chunkLevels, [0]);
    assert.equal(draw(8, 1), far);
    terrain.lodBias = 1;
    draw(8, 2);
    const chunk = terrain.children[0],
      original = chunk.beforeRender;
    let calls = 0;
    chunk.beforeRender = function (...args) {
      assert.equal(this, chunk);
      assert.deepEqual(args, [camera]);
      calls++;
    };
    draw(2, 2);
    assert.equal(calls, 1, 'a replacement hook owns the chunk and receives only the camera');
    chunk.beforeRender = original;
    low.setQuality('high');
    assert.equal(draw(8, 1), far);
    assert.equal(terrain.lodBias, 1);
    assert.equal(terrain.lodDistance, 10);
    terrain.lodBias = 0;
    assert.equal(draw(8, 0), near);
  } finally {
    low.dispose();
    terrain.dispose();
    material.dispose();
  }
});

test('IQ19 mirrors and secondary cameras draw and cast from their own terrain level without publishing it', () => {
  const material = createUnlitMaterial3D({});
  const field = new HeightField3D({ columns: 9, rows: 9, width: 1, depth: 1 });
  const terrain = new Terrain3D(field, material, { chunkCells: 8, levels: 3, lodDistance: 10 });
  const scene = new Scene3D(),
    chunk = terrain.children[0];
  scene.addChild(terrain);
  const main = new RenderList3D(),
    mirror = new RenderList3D(),
    camera = squareCamera(15);
  try {
    main.build(scene, squareCamera(3));
    const full = chunk.geometry;
    mirror.build(scene, camera, { layerMask: 1, hidden: [] });
    const coarse = mirror.opaque[0].geometry;
    assert.ok(coarse.drawCount < full.drawCount);
    assert.equal(mirror.shadowCasters[0].geometry, coarse);
    assert.equal(mirror.opaque[0].mesh, chunk);
    assert.equal(chunk.geometry, full);
    assert.deepEqual(terrain.chunkLevels, [0]);
    assert.equal(main.shadowCasters[0].geometry, full);
    const caster = mirror.shadowCasters[0];
    const firstX = caster.worldBoundingSphere[0];
    terrain.setPosition(1, 0, 0);
    camera.choosesLevels = false;
    mirror.build(scene, camera);
    assert.equal(mirror.shadowCasters[0], caster);
    assert.equal(caster.worldBoundingSphere[0], firstX + 1);
    assert.equal(mirror.opaque[0].geometry, coarse);
    assert.equal(chunk.geometry, full);
    assert.deepEqual(terrain.chunkLevels, [0]);
  } finally {
    main.clear();
    mirror.clear();
    terrain.dispose();
    material.dispose();
  }
});

test('IQ20 projected coverage protects foreground levels and leaves a secondary camera independent', async () => {
  const app = await automaticApp('low');
  const scene = new Scene3D(),
    camera = squareCamera(7);
  const geometry = createBoxGeometry3D(),
    material = createStandardMaterial3D();
  const mesh = () => new Mesh3D(geometry, material);
  const fine = mesh(),
    coarse = mesh();
  const model = new Lod3D().addLevel(fine).addLevel(coarse, 10).setScale(5);
  const screen = new Lod3D().addScreenLevel(mesh()).addScreenLevel(mesh(), 0.45);
  screen.radius = 4;
  const group = new Lod3D().addLevel(new Object3D()).addLevel(mesh(), 10);
  const far = new Lod3D().addLevel(mesh()).addLevel(mesh(), 10);
  for (const obj of [model, screen, group, far]) scene.addChild(obj);
  const draw = eye => {
    assert.ok(app.renderer.render(scene, eye));
    return [model, screen, group, far].map(obj => obj.currentLevel);
  };
  try {
    assert.deepEqual(draw(camera), [0, 0, 0, 1]);
    const secondary = squareCamera(7);
    secondary.zoom = 0.4;
    secondary.choosesLevels = false;
    assert.deepEqual(draw(secondary), [0, 0, 0, 1]);
    assert.ok(coarse.lastDrawnBuild > fine.lastDrawnBuild);
    assert.equal(fine.visible, true);
    assert.equal(coarse.visible, false);
    assert.deepEqual(draw(camera), [0, 0, 0, 1]);
    assert.ok(fine.lastDrawnBuild > coarse.lastDrawnBuild);
    camera.zoom = 0.84;
    assert.deepEqual(draw(camera), [0, 0, 0, 1], 'the first view keeps its own release band');
    camera.zoom = 0.5;
    assert.deepEqual(draw(camera), [1, 1, 0, 1]);
    const ortho = createOrthographicCamera3D({ height: 14 }).setPosition(0, 0, 7);
    assert.deepEqual(draw(ortho), [0, 0, 0, 1]);
    model.setScale(1);
    assert.deepEqual(draw(ortho), [1, 0, 0, 1]);
    assert.equal(fine.material, material);
    assert.equal(coarse.material, material);
  } finally {
    app.dispose();
    geometry.dispose();
    material.dispose();
  }
});
