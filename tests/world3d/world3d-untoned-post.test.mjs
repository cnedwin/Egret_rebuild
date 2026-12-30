// SPDX-License-Identifier: Apache-2.0
// Tone mapping with post-processing, through the public entries on stand-in GL and GPU devices that record what they
// are asked. With the chain on, a material with toneMapped = false is drawn after the chain, over the finished
// picture, so neither the tone curve nor bloom reaches it; an untoned draw without a depth test in the opaque queue,
// such as an underlay screen layer, stays in the processed scene beneath what follows it. A planar reflection that
// inherits the renderer's tone mapping and a captured cube are drawn without the curve, which the view that shows
// them applies once. Pixels need a real browser; these say which pass draws what, with which shader and uniforms.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Mesh3D,
  PlanarReflection3D,
  RenderTarget3D,
  Scene3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createPlaneGeometry3D,
  createScreenLayer3D,
  createStandardMaterial3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';
import { captureCubeTexture3D as captureCubeWebGL2, createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import {
  captureCubeTexture3D as captureCubeWebGPU,
  createCustomPost3D,
  createWebGPURenderer3D
} from '@egret/engine/webgpu/world3d';

/** Floats in the frame block, and where its tone mapping code sits: 0 none, 1 Reinhard, 2 ACES. */
const FRAME_FLOATS = 360,
  FRAME_TONE_MAPPING = 319,
  POST_PARAMS_FLOATS = 48;

/** A WebGL2 context that answers every call and records it; frame block uploads are copied as they are made. */
function glStandIn() {
  const calls = [],
    frames = [];
  const constants = new Map(),
    state = new Map();
  const canvas = new EventTarget();
  const known = {
    drawingBufferWidth: 32,
    drawingBufferHeight: 16,
    canvas,
    getExtension: name => (name === 'EXT_color_buffer_float' ? {} : null),
    getParameter: parameter =>
      parameter === gl.MAX_TEXTURE_SIZE ? 4096 : parameter === gl.MAX_SAMPLES ? 8 : (state.get(parameter) ?? null),
    isContextLost: () => false,
    checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    getProgramParameter: (_program, parameter) => (parameter === gl.ACTIVE_UNIFORMS ? 0 : true),
    getShaderParameter: () => true,
    getUniformBlockIndex: () => gl.INVALID_INDEX,
    getUniformLocation: () => ({}),
    getActiveUniform: () => null,
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getError: () => 0,
    getInternalformatParameter: () => Int32Array.from([4, 2]),
    bufferSubData(target, offset, data, ...rest) {
      calls.push(['bufferSubData', target, offset, data, ...rest]);
      if (target === gl.UNIFORM_BUFFER && data instanceof Float32Array && data.length === FRAME_FLOATS)
        frames.push(Float32Array.from(data));
    },
    bindFramebuffer(target, framebuffer) {
      calls.push(['bindFramebuffer', target, framebuffer]);
      if (target !== gl.READ_FRAMEBUFFER) state.set(gl.DRAW_FRAMEBUFFER_BINDING, framebuffer);
      if (target !== gl.DRAW_FRAMEBUFFER) state.set(gl.READ_FRAMEBUFFER_BINDING, framebuffer);
    },
    bindTexture(target, texture) {
      calls.push(['bindTexture', target, texture]);
      state.set(gl.TEXTURE_BINDING_2D, texture);
    },
    bindRenderbuffer(_target, buffer) {
      state.set(gl.RENDERBUFFER_BINDING, buffer);
    },
    useProgram(program) {
      calls.push(['useProgram', program]);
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
  return { canvas, gl, calls, frames };
}

/** Every draw of a recorded GL call list, with its program's source and the framebuffer it drew into. */
function glDraws(gl, calls) {
  const sources = new Map(),
    shaders = new Map(),
    draws = [];
  let program,
    framebuffer = null;
  for (const [name, ...args] of calls) {
    if (name === 'shaderSource') sources.set(args[0], args[1]);
    else if (name === 'attachShader') shaders.set(args[0], [...(shaders.get(args[0]) ?? []), args[1]]);
    else if (name === 'useProgram') program = args[0];
    else if (name === 'bindFramebuffer' && args[0] !== gl.READ_FRAMEBUFFER) framebuffer = args[1];
    else if (/^draw(?:Arrays|Elements)(?:Instanced)?$/.test(name)) {
      const source = (shaders.get(program) ?? []).map(shader => sources.get(shader)).join('\n');
      draws.push({
        program,
        framebuffer,
        source,
        defines: new Set(Array.from(source.matchAll(/^#define (\w+)/gm), match => match[1]))
      });
    }
  }
  return draws;
}
const glChain = draw => /\buBloom\b|\bluma\(/.test(draw.source);

/** A WebGPU device whose textures, passes, pipelines and shader modules record their descriptors. */
function gpuStandIn(t, format = 'bgra8unorm') {
  const property = Object.getOwnPropertyDescriptor(navigator, 'gpu');
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: { getPreferredCanvasFormat: () => format } });
  t.after(() => {
    if (property) Object.defineProperty(navigator, 'gpu', property);
    else delete navigator.gpu;
  });
  const textures = [],
    passes = [],
    frames = [],
    postParams = [];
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
    textures.push(made);
    return made;
  };
  const pass = descriptor => {
    const record = { descriptor, pipeline: undefined, draws: [] };
    passes.push(record);
    return new Proxy(
      {
        setPipeline: pipeline => {
          record.pipeline = pipeline;
        },
        draw: () => record.draws.push(record.pipeline),
        drawIndexed: () => record.draws.push(record.pipeline)
      },
      { get: (target, name) => target[name] ?? (() => undefined) }
    );
  };
  const device = new Proxy(
    {
      lost: new Promise(() => {}),
      limits: new Proxy({ maxTextureDimension2D: 4096 }, { get: (target, name) => target[name] ?? 65536 }),
      features: new Set(),
      queue: {
        writeBuffer(_buffer, _offset, data) {
          if (data instanceof Float32Array && data.length === FRAME_FLOATS) frames.push(Float32Array.from(data));
          else if (data instanceof Float32Array && data.length === POST_PARAMS_FLOATS)
            postParams.push(Float32Array.from(data));
        },
        writeTexture() {},
        submit() {},
        copyExternalImageToTexture() {}
      },
      createTexture: texture,
      createShaderModule: ({ code, label }) => ({ code, label }),
      createRenderPipeline: descriptor => ({ descriptor }),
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
  const current = texture({ size: [32, 16], format });
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: () => current };
  return {
    canvas: { width: 32, height: 16, getContext: () => context },
    device,
    current,
    passes,
    frames,
    postParams
  };
}

/** Every draw of the recorded passes whose pipeline label passes `match`, with its pass and the pass's place. */
function gpuDraws(passes, match) {
  return passes.flatMap((pass, index) =>
    pass.draws.filter(pipeline => match(pipeline.descriptor.label ?? '')).map(pipeline => ({ pass, index, pipeline }))
  );
}
const colorOf = pass => pass.descriptor.colorAttachments[0]?.view?.texture;
const gpuChain = label => label.startsWith('post/');

/** A bright lit box, which the chain tone maps and blooms, and an untoned see-through label in front of it. */
function labelScene() {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
  scene.addChild(camera);
  const boxGeometry = createBoxGeometry3D({}),
    boxMaterial = createStandardMaterial3D({ color: [0, 0, 0], emissive: [4, 4, 4] });
  scene.addChild(new Mesh3D(boxGeometry, boxMaterial));
  const labelGeometry = createPlaneGeometry3D({ width: 1, height: 0.5 }),
    labelMaterial = createUnlitMaterial3D({ color: [1, 1, 1], alphaMode: 'blend', toneMapped: false });
  const label = new Mesh3D(labelGeometry, labelMaterial);
  label.setPosition(0, 0, 1);
  scene.addChild(label);
  return {
    scene,
    camera,
    label,
    labelMaterial,
    dispose() {
      for (const item of [boxGeometry, boxMaterial, labelGeometry, labelMaterial]) item.dispose();
    }
  };
}

/** A lit box between an untoned underlay and an untoned overlay, both screen layers. */
function layerScene() {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
  scene.addChild(camera);
  const geometry = createBoxGeometry3D({}),
    material = createStandardMaterial3D({ color: [0.8, 0.5, 0.2] });
  scene.addChild(new Mesh3D(geometry, material));
  const under = createScreenLayer3D(
    { width: 1, height: 1, data: new Uint8Array([40, 60, 90, 255]) },
    { order: 'underlay' }
  );
  const over = createScreenLayer3D({ width: 1, height: 1, data: new Uint8Array([255, 255, 255, 128]) });
  scene.addChild(under);
  scene.addChild(over);
  return {
    scene,
    camera,
    dispose() {
      geometry.dispose();
      material.dispose();
      under.dispose();
      over.dispose();
    }
  };
}

/** A box above the plane y = 0, seen from above it, for a mirror on that plane. */
function mirrorScene() {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 3, 6).lookAt(0, 0, 0);
  scene.addChild(camera);
  const geometry = createBoxGeometry3D({}),
    material = createUnlitMaterial3D({ color: [0.18, 0.18, 0.18] });
  const box = new Mesh3D(geometry, material);
  box.setPosition(0, 1, 0);
  scene.addChild(box);
  return {
    scene,
    camera,
    dispose() {
      geometry.dispose();
      material.dispose();
    }
  };
}

test('WebGPU draws an untoned mesh after the post chain, over the finished picture, without the tone curve', async t => {
  const { canvas, device, current, passes, postParams } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device });
  const fixture = labelScene();
  try {
    renderer.toneMapping = 'aces';
    renderer.postProcess.enabled = true;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);

    // The lit box is drawn into the chain's half-float scene, which the composite maps with ACES once.
    const box = gpuDraws(passes, label => label.startsWith('standard'));
    assert.ok(box.length > 0 && box.every(draw => colorOf(draw.pass).format === 'rgba16float'));
    const scene = box[0].pass;
    assert.ok(
      postParams.some(params => params[1] === 2),
      'the composite applies the ACES curve'
    );

    // The label is drawn once, into the canvas, after every pass of the chain, onto what the chain left there.
    const label = gpuDraws(passes, label => label.startsWith('unlit'));
    assert.equal(label.length, 1, 'the label is drawn once');
    const [{ pass, index, pipeline }] = label;
    assert.equal(colorOf(pass), current, 'into the canvas');
    assert.equal(pass.descriptor.colorAttachments[0].loadOp, 'load');
    const lastChain = passes.findLastIndex(record => record.draws.some(made => gpuChain(made.descriptor.label ?? '')));
    assert.ok(lastChain >= 0 && index > lastChain, 'after the chain');
    // It is depth tested against the scene the chain processed, with a single-sampled pipeline of the canvas format.
    assert.equal(
      pass.descriptor.depthStencilAttachment.view.texture,
      scene.descriptor.depthStencilAttachment.view.texture
    );
    assert.equal(pass.descriptor.depthStencilAttachment.depthLoadOp, 'load');
    assert.equal(pipeline.descriptor.multisample.count, 1);
    assert.equal(pipeline.descriptor.fragment.targets[0].format, 'bgra8unorm');
    const code = pipeline.descriptor.vertex.module.code;
    assert.doesNotMatch(code, /color = toneMap\(color\);/, 'no tone curve');
    assert.match(code, /color = encodeSrgb\(color\);/, 'encoded for the canvas');
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

test('WebGPU draws an untoned mesh after the chain into a render target in that target linear encoding', async t => {
  const { canvas, device, passes } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, antialias: false });
  const fixture = labelScene();
  const target = new RenderTarget3D(32, 16);
  try {
    renderer.toneMapping = 'reinhard';
    Object.assign(renderer.postProcess, { enabled: true, fxaa: false, bloom: false });
    assert.equal(renderer.render(fixture.scene, fixture.camera, target), true);
    const label = gpuDraws(passes, label => label.startsWith('unlit'));
    assert.equal(label.length, 1);
    const [{ pass, index, pipeline }] = label;
    const composite = passes.findIndex(record =>
      record.draws.some(made => (made.descriptor.label ?? '').startsWith('post/composite'))
    );
    assert.ok(composite >= 0 && index > composite);
    assert.equal(colorOf(pass), colorOf(passes[composite]), 'onto the composite of the same target');
    assert.equal(colorOf(pass).format, 'rgba8unorm-srgb');
    assert.equal(pipeline.descriptor.fragment.targets[0].format, 'rgba8unorm-srgb');
    const code = pipeline.descriptor.vertex.module.code;
    assert.doesNotMatch(code, /color = toneMap\(color\);/);
    assert.doesNotMatch(code, /color = encodeSrgb\(color\);/, 'the target encodes on write');
  } finally {
    renderer.dispose();
    fixture.dispose();
    target.dispose();
  }
});

test('WebGPU keeps an untoned underlay in the processed scene and draws the untoned overlay after the chain', async t => {
  const { canvas, device, current, passes } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device });
  const fixture = layerScene();
  try {
    renderer.postProcess.enabled = true;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    const under = gpuDraws(passes, label => label.includes('screenSpace') && !label.includes('alphaBlend')),
      over = gpuDraws(passes, label => label.includes('screenSpace') && label.includes('alphaBlend'));
    assert.equal(under.length, 1);
    assert.equal(colorOf(under[0].pass).format, 'rgba16float', 'the underlay stays beneath the processed scene');
    assert.equal(over.length, 1);
    assert.equal(colorOf(over[0].pass), current, 'the overlay goes over the finished picture');
    const lastChain = passes.findLastIndex(record => record.draws.some(made => gpuChain(made.descriptor.label ?? '')));
    assert.ok(over[0].index > lastChain);
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

test('WebGPU without post-processing draws an untoned mesh in the scene pass, as before', async t => {
  const { canvas, device, current, passes } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, antialias: false });
  const fixture = labelScene();
  try {
    renderer.toneMapping = 'aces';
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    const [box] = gpuDraws(passes, label => label.startsWith('standard')),
      label = gpuDraws(passes, label => label.startsWith('unlit'));
    assert.equal(label.length, 1);
    assert.equal(label[0].pass, box.pass, 'one pass draws both');
    assert.equal(colorOf(label[0].pass), current);
    assert.doesNotMatch(label[0].pipeline.descriptor.vertex.module.code, /color = toneMap\(color\);/);
    assert.match(box.pipeline.descriptor.vertex.module.code, /color = toneMap\(color\);/);
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

test('WebGL2 draws an untoned mesh after the post chain, onto the canvas over the scene depth, without the curve', () => {
  const { canvas, gl, calls } = glStandIn();
  const renderer = createWebGL2Renderer3D({ canvas });
  const fixture = labelScene();
  try {
    renderer.toneMapping = 'aces';
    renderer.postProcess.enabled = true;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    const draws = glDraws(gl, calls);
    const box = draws.filter(draw => draw.defines.has('SHADING_STANDARD'));
    assert.ok(box.length > 0);
    const hdr = box[0].framebuffer;
    assert.ok(hdr !== null && box.every(draw => draw.framebuffer === hdr), 'the box goes into the chain scene');
    const lastChain = draws.findLastIndex(glChain);
    assert.ok(lastChain > draws.indexOf(box.at(-1)), 'the chain runs after the scene');
    assert.equal(draws[lastChain].framebuffer, null, 'the chain ends on the canvas');

    const label = draws.filter(draw => draw.defines.has('SHADING_UNLIT'));
    assert.equal(label.length, 1, 'the label is drawn once');
    const at = draws.indexOf(label[0]);
    assert.ok(at > lastChain, 'after the chain');
    assert.equal(label[0].framebuffer, null, 'onto the canvas');
    assert.equal(label[0].defines.has('TONE_MAPPED'), false);
    assert.equal(label[0].defines.has('LINEAR_OUTPUT'), false, 'encoded for the canvas');
    // Between the chain and the label the scene's depth is written into the canvas depth buffer.
    const depth = draws.slice(lastChain + 1, at).filter(draw => /gl_FragDepth/.test(draw.source));
    assert.equal(depth.length, 1);
    assert.equal(depth[0].framebuffer, null);
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

test('WebGL2 keeps an untoned underlay in the processed scene and draws the untoned overlay after the chain', () => {
  const { canvas, gl, calls } = glStandIn();
  const renderer = createWebGL2Renderer3D({ canvas });
  const fixture = layerScene();
  try {
    renderer.postProcess.enabled = true;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    const draws = glDraws(gl, calls);
    const lastChain = draws.findLastIndex(glChain);
    const layers = draws.filter(draw => draw.defines.has('SCREEN_SPACE'));
    const under = layers.filter(draw => !draw.defines.has('ALPHA_BLEND')),
      over = layers.filter(draw => draw.defines.has('ALPHA_BLEND'));
    assert.equal(under.length, 1);
    assert.ok(draws.indexOf(under[0]) < lastChain && under[0].framebuffer !== null, 'the underlay is processed');
    assert.equal(over.length, 1);
    assert.ok(draws.indexOf(over[0]) > lastChain && over[0].framebuffer === null, 'the overlay is not');
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

test('with outlines the mask is drawn before the scene, so untoned draws use the scene frame data', async t => {
  const backends = [
    [
      'WebGL2',
      () => {
        const { canvas, gl, calls, frames } = glStandIn();
        const after = () =>
          glDraws(gl, calls).filter(draw => draw.defines.has('SHADING_UNLIT') && draw.framebuffer === null);
        return { renderer: createWebGL2Renderer3D({ canvas }), frames, after };
      }
    ],
    [
      'WebGPU',
      async () => {
        const { canvas, device, current, passes, frames } = gpuStandIn(t);
        const after = () =>
          gpuDraws(passes, label => label.startsWith('unlit')).filter(draw => colorOf(draw.pass) === current);
        return { renderer: await createWebGPURenderer3D({ canvas, device }), frames, after };
      }
    ]
  ];
  for (const [name, make] of backends) {
    const { renderer, frames, after } = await make();
    const fixture = labelScene();
    fixture.label.layers = 2;
    try {
      renderer.toneMapping = 'aces';
      Object.assign(renderer.postProcess, { enabled: true, outlineLayers: 2 });
      fixture.camera.layerMask = 3;
      assert.equal(renderer.render(fixture.scene, fixture.camera), true);
      // The mask goes to an 8-bit target with the renderer's curve, the scene to the chain's with none.
      assert.deepEqual(
        frames.map(frame => frame[FRAME_TONE_MAPPING]),
        [2, 0],
        name
      );
      assert.equal(after().length, 1, name);
    } finally {
      renderer.dispose();
      fixture.dispose();
    }
  }
});

test('WebGL2 prepares the program an untoned mesh is drawn with after the chain', async () => {
  const { canvas, gl, calls } = glStandIn();
  const renderer = createWebGL2Renderer3D({ canvas });
  const fixture = labelScene();
  try {
    renderer.postProcess.enabled = true;
    await renderer.preparePrograms([{ mesh: fixture.label, material: fixture.labelMaterial }]);
    const prepared = new Set(calls.filter(call => call[0] === 'linkProgram').map(call => call[1]));
    assert.equal(prepared.size, 1);
    calls.length = 0;
    assert.equal(renderer.render(fixture.scene, fixture.camera), true);
    const [label] = glDraws(gl, calls).filter(draw => draw.program && prepared.has(draw.program));
    assert.ok(label, 'the label is drawn with the prepared program');
    assert.equal(label.framebuffer, null);
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

test('a mirror that inherits the tone mapping is drawn without the curve while the renderer post-processes', async t => {
  const backends = [
    [
      'WebGL2',
      () => {
        const { canvas, frames } = glStandIn();
        return { renderer: createWebGL2Renderer3D({ canvas }), frames, postParams: undefined };
      }
    ],
    [
      'WebGPU',
      async () => {
        const { canvas, device, frames, postParams } = gpuStandIn(t);
        return { renderer: await createWebGPURenderer3D({ canvas, device }), frames, postParams };
      }
    ]
  ];
  for (const [name, make] of backends) {
    const { renderer, frames, postParams } = await make();
    const fixture = mirrorScene();
    const mirror = new PlanarReflection3D({ width: 16, height: 16 });
    const plane = [0, 1, 0, 0];
    const mirrored = () => {
      frames.length = 0;
      assert.equal(mirror.render(renderer, fixture.scene, fixture.camera, plane), true, name);
      return frames.map(frame => frame[FRAME_TONE_MAPPING]);
    };
    try {
      renderer.toneMapping = 'aces';
      renderer.postProcess.enabled = true;
      assert.deepEqual(mirrored(), [0], name + ': the chain of the main view maps the mirror');
      // The main view draws the mirror's light into the chain's scene, and the composite maps the frame once.
      frames.length = 0;
      if (postParams) postParams.length = 0;
      assert.equal(renderer.render(fixture.scene, fixture.camera), true);
      assert.deepEqual(
        frames.map(frame => frame[FRAME_TONE_MAPPING]),
        [0],
        name
      );
      if (postParams)
        assert.ok(
          postParams.some(params => params[1] === 2),
          name
        );

      renderer.postProcess.enabled = false;
      assert.deepEqual(mirrored(), [2], name + ': without the chain the mirror is mapped as it is drawn');
      // An explicit curve for the mirror alone is kept, with or without the chain.
      mirror.toneMapping = 'reinhard';
      renderer.postProcess.enabled = true;
      assert.deepEqual(mirrored(), [1], name);
      mirror.toneMapping = undefined;

      // A retained image is drawn again when the chain is switched on or off.
      mirror.interval = 4;
      mirror.invalidate();
      assert.deepEqual(mirrored(), [0], name);
      assert.deepEqual(mirrored(), [], name + ': reused');
      renderer.postProcess.enabled = false;
      assert.deepEqual(mirrored(), [2], name + ': drawn again for the new output');
      assert.deepEqual(mirrored(), [], name);
    } finally {
      mirror.dispose();
      renderer.dispose();
      fixture.dispose();
    }
  }
});

test('WebGL2 prepares a mirror that inherits the tone mapping without the curve while the renderer post-processes', async () => {
  const { canvas, calls } = glStandIn();
  const renderer = createWebGL2Renderer3D({ canvas });
  const fixture = mirrorScene();
  const mirror = new PlanarReflection3D({ width: 16, height: 16 });
  const mesh = fixture.scene.children.find(child => child instanceof Mesh3D);
  try {
    renderer.toneMapping = 'aces';
    renderer.postProcess.enabled = true;
    const sources = () => {
      const shaders = new Map(calls.filter(call => call[0] === 'shaderSource').map(call => [call[1], call[2]]));
      return calls
        .filter(call => call[0] === 'attachShader')
        .map(call => shaders.get(call[2]))
        .join('\n');
    };
    await renderer.preparePrograms([{ mesh, material: mesh.material, reflection: mirror.createPass(fixture.camera) }]);
    assert.doesNotMatch(sources(), /^#define TONE_MAPPED$/m);
    calls.length = 0;
    mirror.toneMapping = 'reinhard';
    await renderer.preparePrograms([{ mesh, material: mesh.material, reflection: mirror.createPass(fixture.camera) }]);
    assert.match(sources(), /^#define TONE_MAPPED$/m, 'an explicit curve for the mirror is kept');
  } finally {
    mirror.dispose();
    renderer.dispose();
    fixture.dispose();
  }
});

test('a captured cube is drawn without the tone curve, and the renderer keeps its own setting', async t => {
  const backends = [
    [
      'WebGL2',
      captureCubeWebGL2,
      () => {
        const { canvas, frames } = glStandIn();
        return { renderer: createWebGL2Renderer3D({ canvas }), frames };
      }
    ],
    [
      'WebGPU',
      captureCubeWebGPU,
      async () => {
        const { canvas, device, frames } = gpuStandIn(t);
        return { renderer: await createWebGPURenderer3D({ canvas, device }), frames };
      }
    ]
  ];
  for (const [name, capture, make] of backends) {
    const { renderer, frames } = await make();
    const fixture = mirrorScene();
    try {
      renderer.toneMapping = 'aces';
      renderer.postProcess.enabled = true;
      frames.length = 0;
      const cube = await capture(renderer, fixture.scene, [0, 1, 3], { size: 2 });
      assert.deepEqual(
        frames.map(frame => frame[FRAME_TONE_MAPPING]),
        [0, 0, 0, 0, 0, 0],
        name + ': six faces of linear light, mapped once where the cube is shown'
      );
      assert.equal(renderer.toneMapping, 'aces', name);
      assert.equal(renderer.postProcess.enabled, true, name);
      cube.dispose();
    } finally {
      renderer.dispose();
      fixture.dispose();
    }
  }
});

test('WebGL2 keeps small reflected transmission storage separate but copies both views every time', () => {
  const { canvas, calls, gl } = glStandIn();
  const renderer = createWebGL2Renderer3D({ canvas });
  const fixture = mirrorScene();
  const mirror = new PlanarReflection3D({ width: 16, height: 16 });
  const mesh = fixture.scene.children.find(child => child instanceof Mesh3D);
  const old = mesh.material;
  const glass = createStandardMaterial3D({});
  glass.transmission = 0.8;
  mesh.material = glass;
  const draw = () => {
    mirror.invalidate();
    assert.ok(mirror.render(renderer, fixture.scene, fixture.camera, [0, 1, 0, 0]));
    assert.ok(renderer.render(fixture.scene, fixture.camera));
  };
  try {
    Object.assign(renderer.postProcess, { enabled: true, fxaa: false, bloom: false, msaa: false });
    draw();
    const used = new Set();
    let destination;
    for (const [name, target, framebuffer] of calls) {
      if (name === 'bindFramebuffer' && target === gl.DRAW_FRAMEBUFFER) destination = framebuffer;
      if (name === 'blitFramebuffer') used.add(destination);
    }
    assert.equal(used.size, 2);
    calls.length = 0;
    draw();
    assert.equal(calls.filter(call => call[0] === 'blitFramebuffer').length, 2, 'both views stay current');
    assert.equal(calls.filter(call => call[0] === 'texImage2D').length, 0, 'both allocations stay warm');
    renderer.dispose();
    for (const framebuffer of used)
      assert.equal(calls.filter(call => call[0] === 'deleteFramebuffer' && call[1] === framebuffer).length, 1);
  } finally {
    mesh.material = old;
    glass.dispose();
    mirror.dispose();
    renderer.dispose();
    fixture.dispose();
  }
});

test('WebGL2 stores built-in ambient occlusion in one full-size byte channel and preserves custom GLSL reads', () => {
  const { canvas, calls, gl } = glStandIn();
  const renderer = createWebGL2Renderer3D({ canvas });
  const fixture = mirrorScene();
  function draw() {
    calls.length = 0;
    assert.ok(renderer.render(fixture.scene, fixture.camera));
    return calls
      .filter(
        call =>
          call[0] === 'texImage2D' && call[4] === 32 && call[5] === 16 && (call[3] === gl.R8 || call[3] === gl.RGBA8)
      )
      .map(call => [call[3], call[7], call[8]]);
  }
  try {
    Object.assign(renderer.postProcess, { enabled: true, ssao: true, ssaoIntensity: 1, bloom: false, fxaa: false });
    const red = [[gl.R8, gl.RED, gl.UNSIGNED_BYTE]];
    assert.deepEqual(draw(), red);
    assert.deepEqual(draw(), []);
    renderer.postProcess.custom = createCustomPost3D({
      key: 'green-occlusion',
      glsl: 'vec3 customPost(vec3 color, vec2 uv) { return color * texture(uAo, uv).g; }'
    });
    assert.deepEqual(draw(), [[gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE]]);
    assert.deepEqual(draw(), []);
    renderer.postProcess.custom = undefined;
    assert.deepEqual(draw(), red);
  } finally {
    renderer.dispose();
    fixture.dispose();
  }
});

/** A depth-writing box with a transparent, light-transmitting surface in front. */
function softTransmissionFixture(t) {
  const { canvas, gl, calls } = glStandIn();
  // The recorder's generated constants need not be independent bits.
  Object.assign(gl, { COLOR_BUFFER_BIT: 0x4000, DEPTH_BUFFER_BIT: 0x0100 });
  const renderer = createWebGL2Renderer3D({ canvas });
  Object.assign(renderer.postProcess, { enabled: true, bloom: false, fxaa: false, msaa: false });
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 }),
    geometry = createBoxGeometry3D({}),
    solid = createStandardMaterial3D({}),
    glass = createStandardMaterial3D({ alphaMode: 'blend' });
  camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
  glass.softness = 1;
  glass.transmission = 0.75;
  scene.addChild(camera);
  scene.addChild(new Mesh3D(geometry, solid));
  scene.addChild(new Mesh3D(geometry, glass).setPosition(0, 0, 2));
  t.after(() => {
    renderer.dispose();
    for (const resource of [geometry, solid, glass]) resource.dispose();
  });
  function frame() {
    const start = calls.length,
      previous = glDraws(gl, calls).length;
    assert.ok(renderer.render(scene, camera));
    const draws = glDraws(gl, calls).slice(previous),
      current = calls.slice(start);
    return {
      masks: current.filter(c => c[0] === 'blitFramebuffer').map(c => c[9]),
      prepass: draws.filter(d => d.defines.has('DEPTH_ONLY')).length,
      soft: draws.filter(d => d.defines.has('USE_SOFT_DEPTH')).length,
      transmission: draws.filter(d => d.defines.has('USE_TRANSMISSION')).length,
      current
    };
  }
  return { renderer, gl, calls, frame, solid, glass, scene };
}

test('WebGL2 grabs current opaque depth and color together, reuses the texture and releases it after resize', t => {
  const { renderer, gl, calls, frame } = softTransmissionFixture(t);
  const combined = gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT;
  const attached = new Map();
  function capture() {
    const { masks, prepass, soft, transmission, current } = frame();
    assert.deepEqual(masks, [combined]);
    assert.equal(prepass, 0);
    assert.equal(soft, 1);
    assert.equal(transmission, 1);
    let source, destination, copied;
    for (const [name, ...a] of current) {
      if (name === 'bindFramebuffer') {
        if (a[0] !== gl.READ_FRAMEBUFFER) destination = a[1];
        if (a[0] !== gl.DRAW_FRAMEBUFFER) source = a[1];
      } else if (name === 'framebufferTexture2D' && a[1] === gl.DEPTH_ATTACHMENT) {
        attached.set(destination, a[3]);
      } else if (name === 'blitFramebuffer') {
        assert.ok(attached.get(source));
        copied = attached.get(destination);
        assert.ok(copied);
        assert.notEqual(copied, attached.get(source), 'the shader cannot sample its own depth attachment');
        assert.deepEqual(a.slice(0, 8), [
          0,
          0,
          gl.drawingBufferWidth,
          gl.drawingBufferHeight,
          0,
          0,
          gl.drawingBufferWidth,
          gl.drawingBufferHeight
        ]);
        assert.equal(a[9], gl.NEAREST);
      }
    }
    assert.ok(current.some(c => c[0] === 'bindTexture' && c[2] === copied));
    return copied;
  }
  const first = capture();
  assert.equal(capture(), first, 'reuse storage but blit on every frame');
  gl.drawingBufferWidth = 64;
  gl.drawingBufferHeight = 32;
  const second = capture();
  assert.notEqual(second, first);
  renderer.dispose();
  renderer.dispose();
  for (const texture of [first, second])
    assert.equal(calls.filter(c => c[0] === 'deleteTexture' && c[1] === texture).length, 1);
});

test('WebGL2 uses the depth prepass again as soon as the opaque image is incompatible', t => {
  const { renderer, gl, frame, solid, glass, scene } = softTransmissionFixture(t);
  function check(prepass, masks, transmission = 1, soft = 1) {
    const result = frame();
    assert.equal(result.prepass, prepass);
    assert.deepEqual(result.masks, masks);
    assert.equal(result.soft, soft);
    assert.equal(result.transmission, transmission);
  }
  const color = gl.COLOR_BUFFER_BIT,
    both = color | gl.DEPTH_BUFFER_BIT;
  check(0, [both]);
  renderer.viewport = [0, 0, 0.5, 1];
  check(1, [color]);
  renderer.viewport = undefined;
  renderer.postProcess.msaa = true;
  check(1, [color, both]); // The last blit resolves the multisampled scene.
  renderer.postProcess.msaa = false;
  scene.clippingPlanes = [[1, 0, 0, 0]];
  check(1, [color]);
  scene.clippingPlanes = [];
  // The lines of a wireframe are the same in both passes.
  solid.wireframe = true;
  check(0, [both]);
  solid.wireframe = false;
  solid.billboard = true;
  check(0, [color]);
  solid.billboard = false;
  solid.toneMapped = false;
  check(1, [color]);
  solid.toneMapped = true;
  glass.transmission = 0;
  check(1, [], 0);
  glass.transmission = 0.75;
  glass.softness = 0;
  check(0, [color], 1, 0);
  glass.softness = 1;
  check(0, [both]);
});

test('WebGL2 rechecks depth compatibility when shader source changes in place', t => {
  const { gl, frame, solid } = softTransmissionFixture(t);
  const shader = { key: 'coverage-test', uniforms: new Float32Array(16), glsl: '' };
  solid.shader = shader;
  const both = gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT;
  for (const field of ['glsl', 'glslNormal', 'glslVertex']) {
    assert.deepEqual(frame().masks, [both]);
    shader[field] = field === 'glslVertex' ? '// uCameraPosition' : '// discard';
    solid.touch();
    assert.deepEqual(frame().masks, [gl.COLOR_BUFFER_BIT]);
    shader[field] = '';
    solid.touch();
    assert.deepEqual(frame().masks, [both]);
  }
});
