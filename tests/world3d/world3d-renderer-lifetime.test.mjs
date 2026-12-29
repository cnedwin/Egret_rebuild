// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Attribute3D,
  InstancedMesh3D,
  Mesh3D,
  Object3D,
  PlanarReflection3D,
  RenderTarget3D,
  Scene3D,
  World3DError,
  createBasisTranscoder3D,
  createBoxGeometry3D,
  createCustomShader3D,
  createDirectionalLight3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D, createWorld3DApp } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

const code = expected => error => error instanceof World3DError && error.code === expected;

function webGLFixture() {
  const canvas = new EventTarget();
  let allocations = 0,
    lost = false;
  const gl = {
    MAX_TEXTURE_SIZE: 0x0d33,
    ACTIVE_TEXTURE: 0x84e0,
    TEXTURE0: 0x84c0,
    TEXTURE_BINDING_2D: 0x8069,
    RENDERBUFFER_BINDING: 0x8ca7,
    TEXTURE_2D: 0x0de1,
    FRAMEBUFFER: 0x8d40,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    DRAW_FRAMEBUFFER: 0x8ca9,
    DRAW_FRAMEBUFFER_BINDING: 0x8ca6,
    READ_FRAMEBUFFER: 0x8ca8,
    READ_FRAMEBUFFER_BINDING: 0x8caa,
    getParameter: parameter => (parameter === gl.MAX_TEXTURE_SIZE ? 64 : state.get(parameter)),
    getExtension: () => null,
    isContextLost: () => lost,
    createFramebuffer() {
      allocations++;
      return {};
    },
    createTexture: () => ({}),
    createRenderbuffer: () => ({}),
    activeTexture(unit) {
      state.set(gl.ACTIVE_TEXTURE, unit);
    },
    bindTexture(_target, texture) {
      state.set(gl.TEXTURE_BINDING_2D, texture);
    },
    bindRenderbuffer(_target, buffer) {
      state.set(gl.RENDERBUFFER_BINDING, buffer);
    },
    bindFramebuffer(target, buffer) {
      if (target !== gl.READ_FRAMEBUFFER) state.set(gl.DRAW_FRAMEBUFFER_BINDING, buffer);
      if (target !== gl.DRAW_FRAMEBUFFER) state.set(gl.READ_FRAMEBUFFER_BINDING, buffer);
    },
    texImage2D() {},
    texParameteri() {},
    framebufferTexture2D() {},
    renderbufferStorage() {},
    framebufferRenderbuffer() {},
    checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    readPixels() {},
    deleteFramebuffer() {},
    deleteTexture() {},
    deleteRenderbuffer() {}
  };
  const state = new Map([
    [gl.ACTIVE_TEXTURE, gl.TEXTURE0],
    [gl.TEXTURE_BINDING_2D, null],
    [gl.RENDERBUFFER_BINDING, null],
    [gl.DRAW_FRAMEBUFFER_BINDING, null],
    [gl.READ_FRAMEBUFFER_BINDING, null]
  ]);
  canvas.getContext = () => gl;
  return {
    canvas,
    gl,
    allocations: () => allocations,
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

test('WebGL2 refreshes changed inactive instance data when the active count grows', () => {
  const { renderer, gl, mesh: template } = shaderPreparationFixture({ parallel: false });
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 45, aspect: 1 });
  camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
  scene.addChild(camera);
  const mesh = new InstancedMesh3D(template.geometry, template.material, 2, 4);
  scene.addChild(mesh);
  mesh.setTransformAt(1, [1, 0, 0]);
  mesh.setColorAt(1, 1, 0, 0);

  const uploads = [];
  const drawnCounts = [];
  gl.vertexAttribDivisor = () => {};
  gl.drawElementsInstanced = (_mode, _length, _type, _offset, count) => drawnCounts.push(count);
  gl.bufferSubData = (_target, _offset, data, start, length) => {
    if (data === mesh.instanceMatrices || data === mesh.instanceColors)
      uploads.push(Array.from(data.subarray(start, start + length)));
  };

  try {
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(drawnCounts, [2]);

    mesh.count = 1;
    mesh.setTransformAt(1, [2, 0, 0]);
    mesh.setColorAt(1, 0, 1, 0, 0.5);
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(
      uploads.splice(0).map(data => data.length),
      [16, 4]
    );

    mesh.count = 2;
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(
      uploads.map(data => data.length),
      [32, 8]
    );
    assert.equal(uploads[0][16 + 12], 2);
    assert.deepEqual(uploads[1].slice(4), [0, 1, 0, 0.5]);
    uploads.length = 0;

    mesh.count = 1;
    assert.equal(renderer.render(scene, camera), true);
    mesh.count = 2;
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(drawnCounts, [2, 1, 2, 1, 2]);
    assert.deepEqual(uploads, []);
  } finally {
    renderer.dispose();
  }
});

function instanceStreamScene(geometry, material) {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 45, aspect: 1 });
  camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
  scene.addChild(camera);
  const mesh = new InstancedMesh3D(geometry, material, 2, 4);
  mesh.setTransformAt(1, [1, 0, 0]);
  mesh.setColorAt(1, 1, 0, 0);
  scene.addChild(mesh);
  return { scene, camera, mesh };
}

function assertInstanceStreamUploads(mesh, render, uploads) {
  const takeStreams = () => uploads.splice(0).sort();
  assert.equal(render(), true);
  uploads.length = 0;
  assert.equal(render(), true);
  assert.deepEqual(takeStreams(), []);

  mesh.setTransformAt(1, [2, 0, 0]);
  assert.equal(render(), true);
  assert.deepEqual(takeStreams(), ['matrices']);

  mesh.setColorAt(1, 0, 1, 0, 0.5);
  assert.equal(render(), true);
  assert.deepEqual(takeStreams(), ['colors']);

  mesh.setColorAt(0, 1, 0, 0, 1);
  mesh.instanceMatrices[16 + 12] = 1.5;
  mesh.instanceColors[4 + 2] = 1;
  mesh.instanceVersion++;
  mesh.setTransformAt(0, [-1, 0, 0]);
  assert.equal(render(), true);
  assert.deepEqual(takeStreams(), ['colors', 'matrices']);

  assert.equal(render(), true);
  assert.deepEqual(takeStreams(), []);

  const replaced = mesh.instanceColors.slice();
  replaced[0] = 0.25;
  mesh.instanceColors = replaced;
  assert.equal(render(), true);
  assert.deepEqual(takeStreams(), ['colors']);

  mesh.instanceColors = undefined;
  assert.equal(render(), true);
  assert.deepEqual(takeStreams(), []);

  replaced[0] = 0.75;
  mesh.instanceColors = replaced;
  assert.equal(render(), true);
  assert.deepEqual(takeStreams(), ['colors']);
}

/**
 * The same edits on WebGPU, which interleaves each instance's matrix and colour in one record of 20 floats. `writes`
 * holds each write of the instance stream: the matrices as they are while the mesh has no colours, else the records.
 * Sparse setters write only their own field. Direct array edits are published by bumping instanceVersion.
 */
function assertWebGPUInstanceRecords(mesh, render, writes) {
  const take = () => writes.splice(0);
  const records = () => {
    const taken = take();
    assert.deepEqual(
      taken.map(write => write.kind),
      ['records']
    );
    return taken[0].floats;
  };
  assert.equal(render(), true);
  let floats = records();
  assert.equal(floats.length, 2 * 20);
  assert.deepEqual([floats[20 + 12], ...floats.subarray(36, 40)], [1, 1, 0, 0, 1]);
  assert.equal(render(), true);
  assert.deepEqual(take(), []);

  mesh.instanceColors[0] = 0.5;
  mesh.setTransformAt(1, [2, 0, 0]);
  assert.equal(render(), true);
  floats = records();
  assert.equal(floats.length, 16);
  assert.equal(floats[12], 2);

  mesh.setColorAt(1, 0, 1, 0, 0.5);
  assert.equal(render(), true);
  floats = records();
  assert.deepEqual([...floats], [0, 1, 0, 0.5]);

  mesh.setColorAt(0, 1, 0, 0, 1);
  mesh.instanceMatrices[16 + 12] = 1.5;
  mesh.instanceColors[4 + 2] = 1;
  mesh.instanceVersion++;
  mesh.setTransformAt(0, [-1, 0, 0]);
  assert.equal(render(), true);
  floats = records();
  assert.deepEqual(
    [floats[12], floats[20 + 12], ...floats.subarray(16, 20), ...floats.subarray(36, 40)],
    [-1, 1.5, 1, 0, 0, 1, 0, 1, 1, 0.5]
  );

  assert.equal(render(), true);
  assert.deepEqual(take(), []);

  const replaced = mesh.instanceColors.slice();
  replaced[0] = 0.25;
  mesh.instanceColors = replaced;
  assert.equal(render(), true);
  assert.equal(records()[16], 0.25);

  // Without colours an instance's record is its matrix, written from the matrices themselves.
  mesh.instanceColors = undefined;
  assert.equal(render(), true);
  assert.deepEqual(
    take().map(write => write.kind),
    ['matrices']
  );

  replaced[0] = 0.75;
  mesh.instanceColors = replaced;
  assert.equal(render(), true);
  assert.equal(records()[16], 0.75);
}

function observeWebGL2Uploads(gl, mesh) {
  const uploads = [];
  const record = data => {
    if (data === mesh.instanceMatrices) uploads.push('matrices');
    if (mesh.instanceColors && data === mesh.instanceColors) uploads.push('colors');
  };
  gl.vertexAttribDivisor = () => {};
  gl.drawElementsInstanced = () => {};
  gl.bufferData = (_target, data) => record(data);
  gl.bufferSubData = (_target, _offset, data) => record(data);
  return uploads;
}

test('WebGL2 uploads only the changed instance stream and preserves raw edits', () => {
  const fixture = shaderPreparationFixture({ parallel: false });
  const { renderer, gl } = fixture;
  const { scene, camera, mesh } = instanceStreamScene(fixture.mesh.geometry, fixture.material);
  const uploads = observeWebGL2Uploads(gl, mesh);
  try {
    assertInstanceStreamUploads(mesh, () => renderer.render(scene, camera), uploads);
  } finally {
    fixture.dispose();
  }
});

test('WebGL2 uploads a replaced attribute or index whose version equals the one it replaces', () => {
  const fixture = shaderPreparationFixture({ parallel: false });
  const { renderer, gl, mesh } = fixture;
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 45, aspect: 1 });
  camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
  scene.addChild(camera);
  scene.addChild(mesh);
  const uploaded = [];
  gl.bufferData = (_target, data) => uploaded.push(data);
  gl.bufferSubData = (_target, _offset, data) => uploaded.push(data);
  try {
    assert.equal(renderer.render(scene, camera), true);
    const geometry = mesh.geometry,
      uv = geometry.getAttribute('uv'),
      index = geometry.index;
    assert.ok(uploaded.includes(uv.data) && uploaded.includes(index.data));
    // A new attribute counts its own versions from the start, so it can carry the version of the one it replaces.
    const replacement = new Attribute3D(
      uv.data.map(value => 1 - value),
      uv.itemSize
    );
    assert.equal(replacement.version, uv.version);
    geometry.setAttribute('uv', replacement);
    geometry.setIndex(Uint16Array.from(index.data).reverse());
    const replacedIndex = geometry.index;
    assert.equal(replacedIndex.version, index.version);
    uploaded.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    assert.ok(uploaded.includes(replacement.data), 'the replaced uv reaches its buffer');
    assert.ok(uploaded.includes(replacedIndex.data), 'the replaced index reaches its buffer');
    uploaded.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    assert.equal(uploaded.includes(replacement.data), false, 'an unchanged attribute is not uploaded again');
    assert.equal(uploaded.includes(replacedIndex.data), false, 'an unchanged index is not uploaded again');
  } finally {
    fixture.dispose();
  }
});

function shaderPreparationFixture({ parallel = true, rendererOptions = {} } = {}) {
  const fixture = webGLFixture();
  const { canvas, gl } = fixture;
  const extension = { COMPLETION_STATUS_KHR: 0x91b1 };
  const sources = new WeakMap();
  const programActions = [],
    linked = [],
    checked = [],
    inspected = [],
    deletedPrograms = [],
    deletedShaders = [];
  const firstPoll = Promise.withResolvers();
  const previousProgram = {};
  let currentProgram = previousProgram,
    complete = false,
    successful = true,
    draws = 0,
    buffers = 0;
  const getParameter = gl.getParameter;
  Object.assign(gl, {
    ACTIVE_UNIFORMS: 0x8b86,
    CURRENT_PROGRAM: 0x8b8d,
    LINK_STATUS: 0x8b82,
    INVALID_INDEX: 0xffffffff,
    TRIANGLES: 0x0004,
    DEPTH_COMPONENT24: 0x81a6,
    DEPTH_ATTACHMENT: 0x8d00,
    drawingBufferWidth: 16,
    drawingBufferHeight: 16,
    getExtension(name) {
      if (!parallel || name !== 'KHR_parallel_shader_compile') return null;
      programActions.push('enable-extension');
      return extension;
    },
    getParameter: parameter => (parameter === gl.CURRENT_PROGRAM ? currentProgram : getParameter(parameter)),
    createBuffer() {
      buffers++;
      return {};
    },
    createVertexArray: () => ({}),
    createShader: () => ({}),
    createProgram: () => ({}),
    shaderSource(shader, source) {
      sources.set(shader, source);
    },
    attachShader(program, shader) {
      (program.shaders ??= []).push(shader);
    },
    linkProgram(program) {
      programActions.push('link');
      linked.push(program);
    },
    getProgramParameter(program, parameter) {
      if (parameter === extension.COMPLETION_STATUS_KHR) {
        firstPoll.resolve();
        return complete || gl.isContextLost();
      }
      if (parameter === gl.LINK_STATUS) {
        checked.push(program);
        return successful;
      }
      assert.equal(parameter, gl.ACTIVE_UNIFORMS);
      inspected.push(program);
      return 1;
    },
    getActiveUniform: () => ({ name: 'uMap' }),
    getUniformLocation: () => ({}),
    getUniformBlockIndex: () => gl.INVALID_INDEX,
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => 'test link failure',
    useProgram(program) {
      currentProgram = program;
    },
    uniform1i() {},
    deleteProgram(program) {
      deletedPrograms.push(program);
    },
    deleteShader(shader) {
      deletedShaders.push(shader);
    },
    drawArrays() {
      draws++;
    },
    drawElements() {
      draws++;
    }
  });
  for (const name of [
    'bindBuffer',
    'bindBufferBase',
    'bindVertexArray',
    'blendFuncSeparate',
    'bufferData',
    'bufferSubData',
    'clear',
    'clearColor',
    'clearDepth',
    'colorMask',
    'compileShader',
    'cullFace',
    'deleteBuffer',
    'deleteVertexArray',
    'depthFunc',
    'depthMask',
    'disable',
    'disableVertexAttribArray',
    'drawBuffers',
    'enable',
    'enableVertexAttribArray',
    'frontFace',
    'polygonOffset',
    'readBuffer',
    'scissor',
    'texStorage2D',
    'vertexAttribPointer',
    'viewport'
  ])
    gl[name] = () => {};

  const renderer = createWebGL2Renderer3D({ canvas, ...rendererOptions });
  const geometry = createBoxGeometry3D({});
  const material = createStandardMaterial3D({ alphaMode: 'blend', opacity: 0.22 });
  const mesh = new Mesh3D(geometry, material);
  mesh.receiveShadow = true;
  return {
    ...fixture,
    renderer,
    mesh,
    material,
    programActions,
    linked,
    checked,
    inspected,
    deletedPrograms,
    deletedShaders,
    previousProgram,
    firstPoll: firstPoll.promise,
    programDefines(program) {
      const source = program.shaders.map(shader => sources.get(shader)).join('\n');
      return new Set(Array.from(source.matchAll(/^#define (\w+)/gm), match => match[1]));
    },
    finish(linkedSuccessfully = true) {
      complete = true;
      successful = linkedSuccessfully;
    },
    get draws() {
      return draws;
    },
    get buffers() {
      return buffers;
    },
    dispose() {
      renderer.dispose();
      geometry.dispose();
      material.dispose();
    }
  };
}

function geometryPreparationFixture() {
  const f = shaderPreparationFixture({ parallel: false });
  const { gl } = f;
  Object.assign(gl, {
    ARRAY_BUFFER: 0x8892,
    ELEMENT_ARRAY_BUFFER: 0x8893,
    UNIFORM_BUFFER: 0x8a11,
    ARRAY_BUFFER_BINDING: 0x8894,
    VERTEX_ARRAY_BINDING: 0x85b5,
    UNPACK_FLIP_Y_WEBGL: 0x9240
  });
  const vao = {},
    buffer = {},
    oldTexture = {};
  const state = new Map([
    [gl.VERTEX_ARRAY_BINDING, vao],
    [gl.ARRAY_BUFFER_BINDING, buffer],
    [gl.UNPACK_FLIP_Y_WEBGL, true],
    [gl.ACTIVE_TEXTURE, gl.TEXTURE0 + 3]
  ]);
  const textures = new Map([[gl.TEXTURE0 + 8, oldTexture]]);
  const getParameter = gl.getParameter;
  gl.getParameter = parameter =>
    parameter === gl.TEXTURE_BINDING_2D
      ? (textures.get(state.get(gl.ACTIVE_TEXTURE)) ?? null)
      : state.has(parameter)
        ? state.get(parameter)
        : getParameter(parameter);
  gl.bindVertexArray = value => state.set(gl.VERTEX_ARRAY_BINDING, value);
  gl.bindBuffer = (target, value) => {
    if (target === gl.ARRAY_BUFFER) state.set(gl.ARRAY_BUFFER_BINDING, value);
  };
  gl.activeTexture = unit => state.set(gl.ACTIVE_TEXTURE, unit);
  gl.bindTexture = (_target, value) => textures.set(state.get(gl.ACTIVE_TEXTURE), value);
  gl.pixelStorei = (parameter, value) => state.set(parameter, value);
  gl.isBuffer = gl.isVertexArray = gl.isTexture = () => true;
  const firstUpload = Promise.withResolvers(),
    writes = [],
    refreshes = [],
    textureWrites = [];
  gl.bufferData = (target, data) => {
    writes.push({ target, data });
    firstUpload.resolve();
  };
  gl.bufferSubData = (target, _offset, data) => refreshes.push({ target, data });
  gl.texImage2D = (...args) => textureWrites.push(args);
  return {
    ...f,
    firstUpload: firstUpload.promise,
    writes,
    refreshes,
    textureWrites,
    state,
    textures,
    vao,
    buffer,
    oldTexture,
    get draws() {
      return f.draws;
    },
    get buffers() {
      return f.buffers;
    }
  };
}

const geometryArrays = geometry => [
  ...[...geometry.attributes.values()].map(attribute => attribute.data),
  ...(geometry.index ? [geometry.index.data] : [])
];
const geometryWrites = (writes, geometry) => writes.filter(write => geometryArrays(geometry).includes(write.data));

test('World3D geometry preparation yields, deduplicates and reuses the real first draw buffers', {
  timeout: 3000
}, async () => {
  const f = geometryPreparationFixture(),
    a = f.mesh.geometry,
    b = createBoxGeometry3D({ width: 2 });
  try {
    const preparation = f.renderer.prepareGeometries([a, a, b], { budgetMs: 4, maxPerSlice: 1 });
    assert.equal(f.writes.length, 0, 'the first slice does not run synchronously');
    await Promise.race([f.firstUpload, preparation]);
    assert.equal(geometryWrites(f.writes, a).length, geometryArrays(a).length);
    assert.equal(geometryWrites(f.writes, b).length, 0, 'the next geometry waits for another turn');
    await preparation;
    assert.equal(geometryWrites(f.writes, b).length, geometryArrays(b).length);
    assert.equal(f.draws, 0);
    assert.equal(f.linked.length, 0);
    assert.equal(f.textureWrites.length, 0);
    assert.equal(f.state.get(f.gl.VERTEX_ARRAY_BINDING), f.vao);
    assert.equal(f.state.get(f.gl.ARRAY_BUFFER_BINDING), f.buffer);
    const count = f.writes.length;
    await Promise.all([f.renderer.prepareGeometries([a, b]), f.renderer.prepareGeometries([a, b])]);
    assert.equal(f.writes.length, count, 'resident geometry never uploads twice');
    const scene = new Scene3D(),
      camera = createPerspectiveCamera3D({ aspect: 1 });
    camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
    scene.addChild(f.mesh);
    const second = new Mesh3D(b, f.material);
    second.setPosition(1, 0, 0);
    scene.addChild(second);
    assert.equal(f.renderer.render(scene, camera), true);
    assert.equal(f.draws, 2);
    assert.equal(geometryWrites(f.writes, a).length, geometryArrays(a).length);
    assert.equal(geometryWrites(f.writes, b).length, geometryArrays(b).length);
    assert.equal(f.renderer.info.geometries, 2);
    const otherWrites = f.refreshes.length;
    a.getAttribute('normal').touch();
    assert.equal(f.renderer.render(scene, camera), true);
    assert.equal(
      geometryWrites(f.refreshes.slice(otherWrites), a).length,
      1,
      'later edits still refresh through normal draw'
    );
  } finally {
    f.dispose();
    b.dispose();
  }
});

test('a failed touch between scheduling and upload blocks preparation and draw until repaired', async () => {
  const f = geometryPreparationFixture(),
    geometry = f.mesh.geometry,
    position = geometry.getAttribute('position'),
    scene = new Scene3D(),
    camera = createPerspectiveCamera3D({ aspect: 1 });
  camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
  scene.addChild(f.mesh);
  try {
    const pending = f.renderer.prepareGeometries([geometry]);
    const before = position.data[0],
      invalid = code('WORLD3D_INPUT_INVALID');
    position.data[0] = NaN;
    assert.throws(() => position.touch(), invalid);
    await assert.rejects(pending, invalid);
    assert.throws(() => f.renderer.render(scene, camera), invalid);
    assert.equal(geometryWrites(f.writes, geometry).length, 0);
    assert.equal(f.draws, 0);
    position.data[0] = before;
    position.touch();
    await f.renderer.prepareGeometries([geometry]);
    assert.equal(f.renderer.render(scene, camera), true);
    assert.equal(f.draws, 1);
    assert.equal(geometryWrites(f.writes, geometry).length, geometryArrays(geometry).length);
  } finally {
    f.dispose();
  }
});

test('World3D geometry preparation aborts before or between slices and keeps completed cache entries', {
  timeout: 3000
}, async () => {
  const f = geometryPreparationFixture(),
    a = f.mesh.geometry,
    b = createBoxGeometry3D({});
  const controller = new AbortController(),
    reason = new Error('left the realm');
  try {
    const stopped = new AbortController();
    stopped.abort(reason);
    const cancelled = error =>
      error instanceof World3DError && error.code === 'WORLD3D_RESOURCE_FAILED' && error.cause === reason;
    await assert.rejects(f.renderer.prepareGeometries([a], { signal: stopped.signal }), cancelled);
    assert.equal(f.writes.length, 0);
    const pending = f.renderer.prepareGeometries([a, b], { maxPerSlice: 1, signal: controller.signal });
    const rejected = assert.rejects(pending, cancelled);
    await Promise.race([f.firstUpload, rejected]);
    controller.abort(reason);
    await rejected;
    assert.equal(geometryWrites(f.writes, a).length, geometryArrays(a).length);
    assert.equal(geometryWrites(f.writes, b).length, 0);
    await f.renderer.prepareGeometries([a, b]);
    assert.equal(geometryWrites(f.writes, a).length, geometryArrays(a).length);
    assert.equal(geometryWrites(f.writes, b).length, geometryArrays(b).length);
    assert.equal(f.draws, 0);
  } finally {
    f.dispose();
    b.dispose();
  }
});

test('World3D geometry preparation validates explicit options and disposed geometry before allocation', async () => {
  const f = geometryPreparationFixture(),
    a = f.mesh.geometry,
    dead = createBoxGeometry3D({});
  try {
    for (const options of [
      { maxPerSlice: 0 },
      { maxPerSlice: 65 },
      { maxPerSlice: 1.5 },
      { budgetMs: 0 },
      { budgetMs: 17 },
      { budgetMs: NaN }
    ])
      await assert.rejects(f.renderer.prepareGeometries([a], options), code('WORLD3D_INPUT_INVALID'));
    await assert.rejects(f.renderer.prepareGeometries([a, {}]), code('WORLD3D_INPUT_INVALID'));
    await assert.rejects(f.renderer.prepareGeometries(new Array(16385).fill(a)), code('WORLD3D_BUDGET'));
    dead.dispose();
    await assert.rejects(f.renderer.prepareGeometries([a, dead]), code('WORLD3D_DISPOSED'));
    assert.equal(f.writes.length, 0);
    await f.renderer.prepareGeometries([a]);
    assert.equal(geometryWrites(f.writes, a).length, geometryArrays(a).length);
  } finally {
    f.dispose();
    dead.dispose();
  }
});

test('World3D geometry preparation rejects stale context generations and prepares again after restore', {
  timeout: 3000
}, async () => {
  const f = geometryPreparationFixture(),
    a = f.mesh.geometry,
    b = createBoxGeometry3D({});
  try {
    const pending = f.renderer.prepareGeometries([a, b], { maxPerSlice: 1 });
    const rejected = assert.rejects(pending, code('WORLD3D_CONTEXT_LOST'));
    await Promise.race([f.firstUpload, rejected]);
    f.lose();
    f.restore();
    await rejected;
    assert.equal(geometryWrites(f.writes, b).length, 0);
    f.writes.length = 0;
    await f.renderer.prepareGeometries([a, b]);
    assert.equal(geometryWrites(f.writes, a).length, geometryArrays(a).length);
    assert.equal(geometryWrites(f.writes, b).length, geometryArrays(b).length);
    assert.equal(f.draws, 0);
  } finally {
    f.dispose();
    b.dispose();
  }
});

test('World3D geometry preparation stops when its renderer or upcoming geometry is disposed', {
  timeout: 3000
}, async () => {
  for (const rendererDies of [true, false]) {
    const f = geometryPreparationFixture(),
      a = f.mesh.geometry,
      b = createBoxGeometry3D({});
    try {
      const pending = f.renderer.prepareGeometries([a, b], { maxPerSlice: 1 });
      const rejected = assert.rejects(pending, code('WORLD3D_DISPOSED'));
      await Promise.race([f.firstUpload, rejected]);
      if (rendererDies) f.renderer.dispose();
      else b.dispose();
      await rejected;
      assert.equal(geometryWrites(f.writes, b).length, 0);
    } finally {
      f.dispose();
      b.dispose();
    }
  }
});

test('World3D geometry preparation yields on the elapsed budget even before the count cap', {
  timeout: 3000
}, async () => {
  const f = geometryPreparationFixture(),
    a = f.mesh.geometry,
    b = createBoxGeometry3D({});
  const upload = f.gl.bufferData;
  let delayed = false;
  f.gl.bufferData = (...args) => {
    upload(...args);
    if (!delayed) {
      delayed = true;
      const started = performance.now();
      while (performance.now() - started < 2) {
        // Simulate a single upload taking longer than the cooperative budget.
      }
    }
  };
  try {
    const pending = f.renderer.prepareGeometries([a, b], { maxPerSlice: 64, budgetMs: 0.25 });
    await Promise.race([f.firstUpload, pending]);
    assert.equal(geometryWrites(f.writes, a).length, geometryArrays(a).length);
    assert.equal(geometryWrites(f.writes, b).length, 0);
    await pending;
    assert.equal(geometryWrites(f.writes, b).length, geometryArrays(b).length);
  } finally {
    f.dispose();
    b.dispose();
  }
});

test('World3D geometry preparation restores morph upload state and reuses its geometry-owned texture', async () => {
  const f = geometryPreparationFixture(),
    geometry = f.mesh.geometry;
  geometry.setMorphTargets([{ name: 'lift', position: new Float32Array(geometry.vertexCount * 3) }]);
  try {
    await f.renderer.prepareGeometries([geometry]);
    assert.equal(f.textureWrites.length, 1);
    assert.equal(f.state.get(f.gl.ACTIVE_TEXTURE), f.gl.TEXTURE0 + 3);
    assert.equal(f.state.get(f.gl.UNPACK_FLIP_Y_WEBGL), true);
    assert.equal(f.textures.get(f.gl.TEXTURE0 + 8), f.oldTexture);
    assert.equal(f.state.get(f.gl.VERTEX_ARRAY_BINDING), f.vao);
    assert.equal(f.state.get(f.gl.ARRAY_BUFFER_BINDING), f.buffer);
    await f.renderer.prepareGeometries([geometry]);
    assert.equal(f.textureWrites.length, 1);
    assert.equal(f.draws, 0);
    assert.equal(f.linked.length, 0);
  } finally {
    f.dispose();
  }
});

test('World3D program preparation shares pending work, waits before introspection and leaves draw state alone', {
  timeout: 2000
}, async () => {
  const f = shaderPreparationFixture();
  try {
    const request = { mesh: f.mesh, material: f.material, receiveShadows: true, fog: true };
    const preparation = Promise.all([f.renderer.preparePrograms([request]), f.renderer.preparePrograms([request])]);
    void preparation.catch(() => {});
    await Promise.race([f.firstPoll, preparation]);
    assert.equal(f.programActions[0], 'enable-extension');
    assert.equal(f.linked.length, 1);
    assert.deepEqual(f.checked, []);
    assert.deepEqual(f.inspected, []);
    assert.equal(f.gl.getParameter(f.gl.CURRENT_PROGRAM), f.previousProgram);
    assert.equal(f.draws, 0);
    assert.equal(f.buffers, 0);
    assert.equal(f.allocations(), 0);
    const defines = f.programDefines(f.linked[0]);
    for (const define of ['SHADING_STANDARD', 'ALPHA_BLEND', 'RECEIVE_SHADOW', 'USE_FOG'])
      assert.ok(defines.has(define), 'Missing ' + define);

    f.finish();
    await preparation;
    assert.deepEqual(f.checked, f.linked);
    assert.deepEqual(f.inspected, f.linked);
    assert.equal(f.gl.getParameter(f.gl.CURRENT_PROGRAM), f.previousProgram);
    await f.renderer.preparePrograms([request]);
    assert.equal(f.linked.length, 1);
  } finally {
    f.dispose();
  }
});

test('World3D can prepare an ordinary mesh program from geometry and material before creating the mesh', {
  timeout: 2000
}, async () => {
  const f = shaderPreparationFixture();
  const geometry = createBoxGeometry3D({ width: 2 });
  try {
    const request = { geometry, material: f.material, receiveShadow: false, receiveShadows: true };
    const preparation = f.renderer.preparePrograms([request]);
    void preparation.catch(() => {});
    await Promise.race([f.firstPoll, preparation]);
    assert.equal(f.linked.length, 1);
    assert.equal(f.buffers, 0);
    assert.equal(f.allocations(), 0);
    assert.equal(f.draws, 0);
    f.finish();
    await preparation;

    const mesh = new Mesh3D(geometry, f.material);
    mesh.receiveShadow = false;
    const scene = new Scene3D();
    scene.addChild(mesh);
    const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 20 });
    camera.setPosition(0, 0, 5).lookAt(0, 0, 0);
    assert.equal(f.renderer.render(scene, camera), true);
    assert.equal(f.draws, 1);
    assert.equal(f.linked.length, 1);
    assert.ok(f.buffers > 0);

    await assert.rejects(f.renderer.preparePrograms([{ ...request, mesh }]), code('WORLD3D_INPUT_INVALID'));
    await assert.rejects(
      f.renderer.preparePrograms([{ ...request, receiveShadow: 'false' }]),
      code('WORLD3D_INPUT_INVALID')
    );
    await assert.rejects(f.renderer.preparePrograms([{ ...request, geometry: {} }]), code('WORLD3D_INPUT_INVALID'));
    await assert.rejects(f.renderer.preparePrograms([{ ...request, material: {} }]), code('WORLD3D_INPUT_INVALID'));
    await assert.rejects(f.renderer.preparePrograms([{ ...request, reflection: {} }]), code('WORLD3D_INPUT_INVALID'));
    await f.renderer.preparePrograms([request], { includeAutoInstancing: true });
    assert.equal(f.linked.length, 1);
  } finally {
    f.dispose();
    geometry.dispose();
  }
});

test('World3D program preparation and an early render share one native program', { timeout: 2000 }, async () => {
  const f = shaderPreparationFixture();
  try {
    const scene = new Scene3D();
    scene.addChild(f.mesh);
    const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 20 });
    camera.setPosition(0, 0, 5).lookAt(0, 0, 0);
    const preparation = f.renderer.preparePrograms([{ mesh: f.mesh, material: f.material }]);
    void preparation.catch(() => {});
    await Promise.race([f.firstPoll, preparation]);
    assert.deepEqual(f.checked, []);
    assert.equal(f.renderer.render(scene, camera), true);
    await preparation;
    assert.equal(f.draws, 1);
    assert.equal(f.linked.length, 1);
    assert.deepEqual(f.checked, f.linked);
    assert.deepEqual(f.inspected, f.linked);
  } finally {
    f.dispose();
  }
});

test('World3D draws an automatic batch with its warm ordinary programs while KHR links its color and shadow variants', async () => {
  const f = shaderPreparationFixture();
  const material = createStandardMaterial3D({});
  const mesh = new Mesh3D(f.mesh.geometry, material);
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1 });
  camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
  mesh.receiveShadow = true;
  scene.addChild(mesh);
  const light = createDirectionalLight3D({});
  light.castShadow = true;
  scene.addChild(light);
  const explicit = new InstancedMesh3D(mesh.geometry, material, 8);
  explicit.receiveShadow = true;
  const instancedCounts = [];
  const uploadedNormals = [];
  f.gl.getActiveUniform = () => ({ name: 'uNormalMatrix' });
  f.gl.uniformMatrix3fv = (_location, _transpose, values) => uploadedNormals.push([...values]);
  mesh.setScale(1, 2, 3);
  f.gl.drawElementsInstanced = (_mode, _count, _type, _start, instances) => instancedCounts.push(instances);
  f.gl.vertexAttribDivisor = () => {};
  let preparation;
  try {
    assert.equal(f.renderer.render(scene, camera), true);
    assert.equal(f.draws, 2);
    uploadedNormals.length = 0;
    const warmChecks = [...f.checked];
    const request = { mesh: explicit, material, receiveShadows: true };
    preparation = f.renderer.preparePrograms([request, { ...request, pass: 'shadow' }]);
    await f.firstPoll;
    for (let i = 1; i < 8; i++) {
      const member = new Mesh3D(mesh.geometry, material);
      member.receiveShadow = true;
      member.setPosition(i / 8, 0, 0);
      member.setScale(1, 2, 3);
      scene.addChild(member);
    }
    assert.equal(f.renderer.render(scene, camera), true);
    assert.deepEqual(f.checked, warmChecks, 'draw did not synchronously finalize either pending program');
    assert.deepEqual(instancedCounts, []);
    assert.equal(f.draws, 18, 'all eight instances drew in both passes');
    assert.equal(uploadedNormals.length, 16);
    // Members drawn one by one carry normals by the inverse transpose, as the instanced program does.
    for (const normal of uploadedNormals)
      [1, 0, 0, 0, 1 / 2, 0, 0, 0, 1 / 3].forEach((expected, i) =>
        assert.ok(Math.abs(normal[i] - expected) <= 1e-6, `normal matrix [${i}]: ${normal[i]} against ${expected}`)
      );
    assert.equal(f.renderer.info.drawCalls, 8);
    f.finish();
    await preparation;
    assert.equal(f.renderer.render(scene, camera), true);
    assert.deepEqual(instancedCounts, [8, 8]);
    assert.equal(f.renderer.info.drawCalls, 1);
    assert.deepEqual(f.checked, f.linked);
  } finally {
    f.finish();
    await preparation;
    material.dispose();
    f.dispose();
  }
});

test('World3D program preparation covers color and shadow variants without KHR', async () => {
  const f = shaderPreparationFixture({ parallel: false });
  const target = new RenderTarget3D(2, 2, { format: 'rgba16f' });
  try {
    const base = { mesh: f.mesh, material: f.material };
    await f.renderer.preparePrograms([
      base,
      { ...base, target },
      { ...base, pass: 'shadow' },
      { ...base, pass: 'depth-prepass' }
    ]);
    assert.equal(f.linked.length, 3);
    assert.deepEqual(f.checked, f.linked);
    const defines = f.linked.map(f.programDefines);
    const color = defines.find(item => !item.has('LINEAR_OUTPUT') && !item.has('DEPTH_ONLY'));
    const linear = defines.find(item => item.has('LINEAR_OUTPUT'));
    const shadow = defines.find(item => item.has('DEPTH_ONLY'));
    assert.equal(color?.has('TONE_MAPPED'), true);
    assert.equal(linear?.has('TONE_MAPPED'), false);
    assert.equal(shadow?.has('ALPHA_BLEND'), true);
    for (const name of ['SHADING_STANDARD', 'TONE_MAPPED', 'LINEAR_OUTPUT']) assert.equal(shadow.has(name), false);
    f.renderer.postProcess.enabled = true;
    await f.renderer.preparePrograms([base]);
    assert.equal(f.linked.length, 3);
    assert.deepEqual(f.checked, f.linked);
    assert.equal(f.draws, 0);
    assert.equal(f.allocations(), 0);
  } finally {
    target.dispose();
    f.dispose();
  }
});

test('WebGL2 reflection preparation and drawing share the scoped color program', async () => {
  const f = shaderPreparationFixture({ parallel: false });
  const { renderer, gl, mesh, material } = f;
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 20 });
  camera.setPosition(0, 3, 5).lookAt(0, 1, 0);
  camera.layerMask = 7;
  const mirror = new PlanarReflection3D({ width: 16, height: 16 });
  mirror.layerMask = 1;
  mirror.toneMapping = 'reinhard';
  mirror.shadows = false;
  renderer.toneMapping = 'aces';
  renderer.shadowsEnabled = true;
  renderer.postProcess.enabled = true;
  mesh.setPosition(0, 1, 0);
  scene.addChild(mesh);

  const other = createStandardMaterial3D({});
  const layerExcluded = new Mesh3D(mesh.geometry, other);
  layerExcluded.layers = 2;
  layerExcluded.setPosition(0, 1, 0);
  scene.addChild(layerExcluded);
  const hidden = new Object3D();
  const descendant = new Mesh3D(mesh.geometry, other);
  descendant.setPosition(0, 1, 0);
  hidden.addChild(descendant);
  scene.addChild(hidden);

  try {
    const reflection = mirror.createPass(camera, [hidden]);
    await renderer.preparePrograms([
      { mesh, material, reflection, receiveShadows: true },
      { mesh, material, reflection, pass: 'shadow' },
      { mesh: layerExcluded, material: other, reflection },
      { mesh: layerExcluded, material: other, reflection, pass: 'depth-prepass' },
      { mesh: descendant, material: other, reflection }
    ]);
    assert.equal(f.linked.length, 1);
    const color = f.linked[0];
    const defines = f.programDefines(color);
    assert.equal(defines.has('LINEAR_OUTPUT'), true);
    assert.equal(defines.has('TONE_MAPPED'), true);
    for (const name of ['RECEIVE_SHADOW', 'DEPTH_ONLY']) assert.equal(defines.has(name), false);
    assert.equal(f.draws, 0);
    assert.equal(f.allocations(), 0);

    const drawElements = gl.drawElements;
    gl.drawElements = (...args) => {
      assert.equal(gl.getParameter(gl.CURRENT_PROGRAM), color);
      assert.equal(renderer.toneMapping, 'aces');
      assert.equal(renderer.shadowsEnabled, true);
      assert.equal(renderer.postProcess.enabled, true);
      assert.equal(camera.layerMask, 7);
      assert.equal(hidden.visible, true);
      assert.equal(descendant.visible, true);
      drawElements(...args);
    };
    assert.equal(mirror.render(renderer, scene, camera, [0, 1, 0, 0], [hidden]), true);
    assert.equal(f.draws, 1);
    assert.deepEqual(f.linked, [color]);
    assert.deepEqual(f.checked, [color]);

    const allocations = f.allocations();
    mirror.interval = 4;
    const draw = () => assert.equal(mirror.render(renderer, scene, camera, [0, 1, 0, 0], [hidden]), true);
    assert.deepEqual(renderer.measureFrame(draw).reflections, { rendered: 1, reused: 0 });
    assert.deepEqual(renderer.measureFrame(draw).reflections, { rendered: 0, reused: 1 });
    mirror.invalidate();
    assert.deepEqual(renderer.measureFrame(draw).reflections, { rendered: 1, reused: 0 });
    assert.equal(f.allocations(), allocations);
    assert.deepEqual(f.linked, [color]);
  } finally {
    f.dispose();
    mirror.dispose();
    other.dispose();
  }
});

test('World3D program preparation reuses a custom shader across different materials', async () => {
  const f = shaderPreparationFixture({ parallel: false });
  const geometry = createBoxGeometry3D({});
  const material = createStandardMaterial3D({ alphaMode: 'blend', opacity: 0.22 });
  try {
    const source = {
      key: 'program-preparation-custom',
      glsl: 'vec4 customFragment(vec4 c, vec3 p, vec3 n, vec2 uv) { return c * uCustom[0]; }'
    };
    f.material.shader = createCustomShader3D({ ...source, uniforms: [1, 1, 1, 1] });
    material.shader = createCustomShader3D({ ...source, uniforms: [0.25, 0.5, 0.75, 0.5] });
    f.gl.getActiveUniform = program => ({
      name: f.programDefines(program).has('CUSTOM_FRAGMENT') ? 'uCustom[0]' : 'uMap'
    });
    const uploads = [];
    f.gl.uniform4fv = (_location, values) => {
      uploads.push({ program: f.gl.getParameter(f.gl.CURRENT_PROGRAM), values: [...values] });
    };
    const request = { mesh: f.mesh, material: f.material };
    await f.renderer.preparePrograms([request, { ...request, pass: 'shadow' }]);
    const [color, shadow] = f.linked;
    assert.equal(f.linked.length, 2);
    assert.ok(f.programDefines(color).has('CUSTOM_FRAGMENT'));
    assert.ok(f.programDefines(shadow).has('DEPTH_ONLY'));
    assert.ok(!f.programDefines(shadow).has('CUSTOM_FRAGMENT'));
    assert.deepEqual(uploads, []);

    const scene = new Scene3D();
    scene.addChild(new Mesh3D(geometry, material));
    const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 20 });
    camera.setPosition(0, 0, 5).lookAt(0, 0, 0);
    assert.equal(f.renderer.render(scene, camera), true);
    assert.equal(f.draws, 1);
    assert.equal(f.linked.length, 2);
    assert.deepEqual(f.checked, [color, shadow]);
    assert.deepEqual(uploads, [{ program: color, values: [...material.shader.uniforms] }]);
  } finally {
    f.dispose();
    geometry.dispose();
    material.dispose();
  }
});

test('World3D program preparation invalidates old work across WebGL2 restoration', { timeout: 2000 }, async () => {
  const f = shaderPreparationFixture();
  try {
    const request = { mesh: f.mesh, material: f.material };
    const abandoned = assert.rejects(f.renderer.preparePrograms([request]), code('WORLD3D_CONTEXT_LOST'));
    await Promise.race([f.firstPoll, abandoned]);
    f.lose();
    f.restore();
    f.finish();
    await abandoned;
    await f.renderer.preparePrograms([request]);
    assert.equal(f.linked.length, 2);
    assert.deepEqual(f.checked, f.linked.slice(1));
    assert.deepEqual(f.inspected, f.linked.slice(1));
  } finally {
    f.dispose();
  }
});

test('World3D program preparation retires pending and failed native handles once', { timeout: 2000 }, async () => {
  const f = shaderPreparationFixture();
  try {
    const request = { mesh: f.mesh, material: f.material };
    const pending = assert.rejects(f.renderer.preparePrograms([request]), code('WORLD3D_DISPOSED'));
    await Promise.race([f.firstPoll, pending]);
    f.renderer.dispose();
    await pending;
    assert.deepEqual(f.checked, []);
    assert.deepEqual(f.deletedPrograms, f.linked);
    assert.deepEqual(f.deletedShaders, f.linked[0].shaders);
  } finally {
    f.dispose();
  }

  const retry = shaderPreparationFixture();
  try {
    const request = { mesh: retry.mesh, material: retry.material };
    retry.finish(false);
    await assert.rejects(retry.renderer.preparePrograms([request]), code('WORLD3D_SHADER_FAILED'));
    assert.deepEqual(retry.deletedPrograms, retry.linked);
    assert.deepEqual(retry.deletedShaders, retry.linked[0].shaders);
    assert.deepEqual(retry.inspected, []);
    retry.finish();
    await retry.renderer.preparePrograms([request]);
    assert.equal(retry.linked.length, 2);
    assert.deepEqual(retry.checked, retry.linked);
    assert.deepEqual(retry.inspected, retry.linked.slice(1));
  } finally {
    retry.dispose();
  }
});

test('World3D program preparation drains an earlier link if a later program cannot start', {
  timeout: 2000
}, async () => {
  const f = shaderPreparationFixture();
  try {
    const request = { mesh: f.mesh, material: f.material };
    const error = new Error('test program startup failure');
    const createProgram = f.gl.createProgram;
    f.gl.createProgram = () => {
      if (f.linked.length === 1) throw error;
      return createProgram();
    };
    const rejected = assert.rejects(
      f.renderer.preparePrograms([request, { ...request, fog: true }]),
      cause => cause === error
    );
    void rejected.catch(() => {});
    await Promise.race([f.firstPoll, rejected]);
    assert.equal(f.linked.length, 1);
    assert.deepEqual(f.checked, []);
    f.finish();
    await rejected;
    assert.deepEqual(f.checked, f.linked);
    assert.equal(f.deletedShaders.length, 4);
    assert.deepEqual(f.deletedPrograms, []);
    await f.renderer.preparePrograms([request]);
    assert.equal(f.linked.length, 1);
  } finally {
    f.dispose();
  }
});

test('world3d WebGL2 preserves framebuffer and texture state during readback allocation and resize', async () => {
  const { canvas, gl } = webGLFixture();
  const renderer = createWebGL2Renderer3D({ canvas });
  const target = new RenderTarget3D(2, 2);
  const draw = {},
    read = {},
    texture = {},
    depth = {};
  gl.activeTexture(gl.TEXTURE0 + 3);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
  for (const size of [2, 3]) {
    target.setSize(size, size);
    assert.equal((await renderer.readRenderTargetPixels(target)).length, size * size * 4);
    assert.equal(gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), draw);
    assert.equal(gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), read);
    assert.equal(gl.getParameter(gl.ACTIVE_TEXTURE), gl.TEXTURE0 + 3);
    assert.equal(gl.getParameter(gl.TEXTURE_BINDING_2D), texture);
    assert.equal(gl.getParameter(gl.RENDERBUFFER_BINDING), depth);
  }
  renderer.dispose();
  target.dispose();
});

test('world3d WebGL2 refuses dead readbacks and detaches target callbacks when lost', async () => {
  const { canvas, allocations, lose } = webGLFixture();
  const renderer = createWebGL2Renderer3D({ canvas });
  const target = new RenderTarget3D(2, 2);
  const register = target.onDispose.bind(target);
  let detached = 0;
  target.onDispose = listener => {
    const unsubscribe = register(listener);
    return () => {
      detached++;
      unsubscribe();
    };
  };
  await renderer.readRenderTargetPixels(target);
  lose();
  await assert.rejects(async () => renderer.readRenderTargetPixels(target), code('WORLD3D_CONTEXT_LOST'));
  assert.throws(() => renderer.readPixels(), code('WORLD3D_CONTEXT_LOST'));
  renderer.dispose();
  assert.equal(detached, 1);
  await assert.rejects(async () => renderer.readRenderTargetPixels(target), code('WORLD3D_DISPOSED'));
  assert.throws(() => renderer.readPixels(), code('WORLD3D_DISPOSED'));
  assert.equal(allocations(), 1);
  target.dispose();
});

test('world3d WebGL2 reuses shadow atlases across reflection, restore and dispose', () => {
  const { canvas, gl, lose, restore } = webGLFixture();
  const actual = { drawCalls: 0, triangles: 0 };
  const textures = new Map(),
    shadowFramebuffers = new Set();
  const deletedTextures = [],
    deletedFramebuffers = [];
  Object.assign(gl, {
    DEPTH_COMPONENT24: 0x81a6,
    DEPTH_ATTACHMENT: 0x8d00,
    TRIANGLES: 0x0004,
    LINK_STATUS: 0x8b82,
    INVALID_INDEX: 0xffffffff,
    drawingBufferWidth: 16,
    drawingBufferHeight: 16,
    createBuffer: () => ({}),
    createVertexArray: () => ({}),
    createShader: () => ({}),
    createProgram: () => ({}),
    getProgramParameter: (_program, parameter) => (parameter === gl.LINK_STATUS ? true : 0),
    getUniformBlockIndex: () => gl.INVALID_INDEX,
    texStorage2D(_target, _levels, format, width, height) {
      if (format === gl.DEPTH_COMPONENT24) {
        assert.equal(width, height);
        textures.set(gl.getParameter(gl.TEXTURE_BINDING_2D), width);
      }
    },
    framebufferTexture2D(_target, attachment, _textureTarget, texture) {
      if (attachment === gl.DEPTH_ATTACHMENT && textures.has(texture)) {
        shadowFramebuffers.add(gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING));
      }
    },
    deleteTexture(texture) {
      if (textures.has(texture)) deletedTextures.push(texture);
    },
    deleteFramebuffer(framebuffer) {
      if (shadowFramebuffers.has(framebuffer)) deletedFramebuffers.push(framebuffer);
    }
  });
  for (const name of [
    'attachShader',
    'bindBuffer',
    'bindBufferBase',
    'bindVertexArray',
    'bufferData',
    'bufferSubData',
    'clear',
    'clearColor',
    'clearDepth',
    'colorMask',
    'compileShader',
    'cullFace',
    'deleteBuffer',
    'deleteProgram',
    'deleteShader',
    'deleteVertexArray',
    'depthFunc',
    'depthMask',
    'disable',
    'disableVertexAttribArray',
    'drawArrays',
    'drawBuffers',
    'drawElements',
    'enable',
    'enableVertexAttribArray',
    'frontFace',
    'linkProgram',
    'polygonOffset',
    'readBuffer',
    'scissor',
    'shaderSource',
    'useProgram',
    'vertexAttribPointer',
    'viewport'
  ])
    gl[name] = () => {};

  const record = (mode, count) => {
    actual.drawCalls++;
    if (mode === gl.TRIANGLES) actual.triangles += Math.floor(count / 3);
  };
  gl.drawArrays = (mode, _first, count) => record(mode, count);
  gl.drawElements = (mode, count) => record(mode, count);
  const renderer = createWebGL2Renderer3D({ canvas, shadowAtlasSize: 64 });
  const renderReflectionPass = renderer.renderReflectionPass.bind(renderer);
  let mirrorCalls = 0;
  renderer.renderReflectionPass = (scene, camera, pass) => {
    mirrorCalls++;
    return renderReflectionPass(scene, camera, pass);
  };
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 20 });
  camera.setPosition(0, 3, 5).lookAt(0, 0, 0);
  const geometry = createBoxGeometry3D({});
  const material = createStandardMaterial3D({});
  const caster = new Mesh3D(geometry, material);
  caster.castShadow = true;
  caster.setPosition(0, 1, 0);
  const light = createDirectionalLight3D({ castShadow: true });
  light.setPosition(2, 4, 3).lookAt(0, 0, 0);
  scene.addChild(caster);
  scene.addChild(light);
  const reflection = new PlanarReflection3D({ width: 16, height: 16 });
  reflection.shadows = false;
  const draw = () => {
    assert.equal(reflection.render(renderer, scene, camera, [0, 1, 0, 0]), true);
    assert.equal(renderer.info.shadowMaps, 0);
    assert.equal(renderer.shadowsEnabled, true);
    assert.equal(renderer.render(scene, camera), true);
    assert.equal(renderer.info.shadowMaps, 1);
  };
  try {
    const frame = renderer.measureFrame(draw);
    assert.deepEqual({ drawCalls: frame.drawCalls, triangles: frame.triangles }, actual);
    assert.deepEqual(
      frame.passes.map(({ view, kind, width, height }) => [view, kind, width, height]),
      [
        ['reflection', 'color', 16, 16],
        ['main', 'shadow', 64, 64],
        ['main', 'color', 16, 16]
      ]
    );
    assert.deepEqual(frame.passes[1].shadowMapSizes, [32]);
    assert.equal(mirrorCalls, 1);
    assert.deepEqual(frame.reflections, { rendered: 1, reused: 0 });
    reflection.interval = 3;
    const cadence = [];
    for (let i = 0; i < 6; i++) {
      const frame = renderer.measureFrame(() => {
        assert.ok(reflection.render(renderer, scene, camera, [0, 1, 0, 0]));
        assert.ok(renderer.render(scene, camera));
      });
      assert.equal(frame.passes.filter(pass => pass.view === 'reflection').length, frame.reflections.rendered);
      cadence.push(frame.reflections);
    }
    assert.deepEqual(
      cadence,
      Array.from({ length: 6 }, (_, i) => (i % 3 === 0 ? { rendered: 1, reused: 0 } : { rendered: 0, reused: 1 }))
    );
    assert.equal(mirrorCalls, 3);
    const rejected = renderer.measureFrame(() =>
      assert.equal(reflection.render(renderer, scene, camera, [0, -1, 0, 0]), false)
    );
    assert.deepEqual(rejected.reflections, { rendered: 0, reused: 0 });
    reflection.interval = 1;
    assert.deepEqual(
      [...textures.values()].sort((a, b) => a - b),
      [1, 64]
    );
    assert.equal(shadowFramebuffers.size, 2);
    assert.deepEqual([deletedTextures.length, deletedFramebuffers.length], [0, 0]);

    lose();
    assert.equal(renderer.render(scene, camera), false);
    restore();
    reflection.interval = 3;
    const captureReflection = () => renderer.measureFrame(draw);
    assert.deepEqual(captureReflection().reflections, { rendered: 1, reused: 0 });
    lose();
    restore();
    assert.deepEqual(captureReflection().reflections, { rendered: 1, reused: 0 });
    assert.deepEqual(
      [...textures.values()].sort((a, b) => a - b),
      [1, 1, 1, 64, 64, 64]
    );
    assert.equal(shadowFramebuffers.size, 6);
    assert.deepEqual([deletedTextures.length, deletedFramebuffers.length], [0, 0]);

    renderer.dispose();
    renderer.dispose();
    assert.equal(deletedTextures.length, 2);
    assert.equal(deletedFramebuffers.length, 2);
    assert.deepEqual(new Set(deletedTextures), new Set([...textures.keys()].slice(-2)));
    assert.deepEqual(new Set(deletedFramebuffers), new Set([...shadowFramebuffers].slice(-2)));
  } finally {
    renderer.dispose();
    reflection.dispose();
    geometry.dispose();
    material.dispose();
  }
});

test('World3D measures one application frame and resolves owned GPU queries asynchronously', () => {
  const { canvas, gl, lose, restore } = webGLFixture();
  const extension = { TIME_ELAPSED_EXT: 101, QUERY_COUNTER_BITS_EXT: 102, GPU_DISJOINT_EXT: 103 };
  let active,
    ready = false,
    disjoint = false,
    bits = 0,
    result = 2_500_000;
  const deleted = new Set();
  const getParameter = gl.getParameter;
  Object.assign(gl, {
    CURRENT_QUERY: 104,
    QUERY_RESULT_AVAILABLE: 105,
    QUERY_RESULT: 106,
    DEPTH_COMPONENT24: 0x81a6,
    drawingBufferWidth: 32,
    drawingBufferHeight: 24,
    getParameter(parameter) {
      if (parameter !== extension.GPU_DISJOINT_EXT) return getParameter(parameter);
      const flag = disjoint;
      disjoint = false;
      return flag;
    },
    getExtension: name => (name === 'EXT_disjoint_timer_query_webgl2' ? extension : null),
    getQuery: (_target, key) => (key === extension.QUERY_COUNTER_BITS_EXT ? bits : active),
    createQuery: () => ({}),
    beginQuery(_target, query) {
      assert.equal(active, undefined);
      active = query;
    },
    endQuery() {
      assert.ok(active);
      active = undefined;
    },
    getQueryParameter(_query, key) {
      if (key === gl.QUERY_RESULT_AVAILABLE) return ready;
      assert.ok(ready);
      return result;
    },
    deleteQuery(query) {
      assert.ok(!deleted.has(query));
      deleted.add(query);
    },
    createBuffer: () => ({}),
    createVertexArray: () => ({})
  });
  for (const name of [
    'bindBuffer',
    'bindBufferBase',
    'bindVertexArray',
    'bufferData',
    'bufferSubData',
    'clear',
    'clearColor',
    'clearDepth',
    'colorMask',
    'deleteBuffer',
    'deleteVertexArray',
    'depthFunc',
    'depthMask',
    'disable',
    'drawBuffers',
    'frontFace',
    'readBuffer',
    'texStorage2D',
    'viewport'
  ])
    gl[name] = () => {};
  const renderer = createWebGL2Renderer3D({ canvas, shadows: false });
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D({});
  const target = new RenderTarget3D(12, 8);
  const draw = () => {
    assert.ok(renderer.render(scene, camera));
    assert.ok(renderer.render(scene, camera, target));
  };
  const capture = () => renderer.measureFrame(draw, { gpuTiming: true });
  const states = frame => frame.passes.map(pass => pass.gpuTime.status);
  try {
    assert.deepEqual(states(capture()), ['unsupported', 'unsupported']);
    lose();
    restore();
    bits = 64;
    renderer.viewport = [0, 0, 0.5, 0.5];
    gl.enable = gl.scissor = () => {};
    const frame = capture();
    assert.deepEqual(
      frame.passes.map(({ view, viewIndex, width, height }) => [view, viewIndex, width, height]),
      [
        ['main', 0, 32, 24],
        ['offscreen', 1, 12, 8]
      ]
    );
    assert.equal(frame.drawCalls, 0);
    assert.equal(frame.triangles, 0);
    assert.ok(frame.cpuSubmissionMs >= 0);
    assert.deepEqual(states(frame), ['pending', 'pending']);
    renderer.pollFrameTimings();
    assert.deepEqual(states(frame), ['pending', 'pending']);
    ready = true;
    renderer.pollFrameTimings();
    assert.deepEqual(
      frame.passes.map(pass => pass.gpuTime),
      Array.from({ length: 2 }, () => ({ status: 'ready', milliseconds: 2.5 }))
    );
    assert.equal(deleted.size, 2);

    result = null;
    const invalid = capture();
    renderer.pollFrameTimings();
    assert.deepEqual(states(invalid), ['unavailable', 'unavailable']);
    const interrupted = capture();
    disjoint = true;
    renderer.pollFrameTimings();
    assert.deepEqual(states(interrupted), ['disjoint', 'disjoint']);

    active = {};
    assert.deepEqual(states(capture()), ['unavailable', 'unavailable']);
    assert.ok(active, 'An interop query remains active');
    active = undefined;
    assert.throws(() => renderer.measureFrame(() => renderer.measureFrame(draw)), code('WORLD3D_INPUT_INVALID'));
    assert.throws(
      () =>
        renderer.measureFrame(async () => {
          throw Error('rejected async callback');
        }),
      code('WORLD3D_INPUT_INVALID')
    );
    assert.deepEqual(states(renderer.measureFrame(draw)), ['disabled', 'disabled']);

    const lost = capture();
    lose();
    assert.deepEqual(states(lost), ['context-lost', 'context-lost']);
    restore();
    const beforeDispose = capture();
    renderer.dispose();
    assert.deepEqual(states(beforeDispose), ['unavailable', 'unavailable']);
    assert.equal(deleted.size, 8);
  } finally {
    renderer.dispose();
    target.dispose();
  }
});

function webGPUFixture(t) {
  const property = Object.getOwnPropertyDescriptor(navigator, 'gpu');
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { getPreferredCanvasFormat: () => 'rgba8unorm' }
  });
  t.after(() => {
    if (property) Object.defineProperty(navigator, 'gpu', property);
    else delete navigator.gpu;
  });
  const lost = Promise.withResolvers();
  const textures = [];
  let deviceDestroys = 0;
  const device = {
    lost: lost.promise,
    limits: { maxTextureDimension2D: 64 },
    queue: { writeTexture() {}, submit() {} },
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createBindGroup: () => ({}),
    createBuffer: ({ size }) => ({
      destroy() {},
      mapAsync: async () => {},
      getMappedRange: () => new ArrayBuffer(size),
      unmap() {}
    }),
    createTexture() {
      const texture = {
        destroys: 0,
        createView: () => ({}),
        destroy() {
          this.destroys++;
        }
      };
      textures.push(texture);
      return texture;
    },
    createCommandEncoder: () => ({ copyTextureToBuffer() {}, finish: () => ({}) }),
    createSampler: () => ({}),
    destroy() {
      deviceDestroys++;
    }
  };
  const context = { configure() {}, unconfigure() {} };
  return {
    canvas: { getContext: () => context },
    device,
    textures,
    deviceDestroys: () => deviceDestroys,
    async lose() {
      lost.resolve({ message: 'test device loss' });
      await lost.promise;
    }
  };
}

test('WebGPU packs only the changed instance stream into its interleaved records and preserves raw edits', async t => {
  const { canvas, device } = webGPUFixture(t);
  const geometry = createBoxGeometry3D({});
  const material = createStandardMaterial3D({});
  const target = new RenderTarget3D(16, 16);
  const { scene, camera, mesh } = instanceStreamScene(geometry, material);
  const uploads = [];
  // The records are written from an array of 20 floats for each instance the mesh can hold.
  device.queue.writeBuffer = (_buffer, _offset, data, dataOffset = 0, size) => {
    const source = ArrayBuffer.isView(data) ? data.buffer : data;
    if (source === mesh.instanceMatrices.buffer) uploads.push({ kind: 'matrices' });
    else if (source.byteLength === mesh.capacity * 20 * 4)
      uploads.push({ kind: 'records', floats: new Float32Array(source.slice(dataOffset, dataOffset + size)) });
  };
  device.createShaderModule = () => ({});
  device.createRenderPipeline = () => ({});
  device.createCommandEncoder = () => ({
    beginRenderPass: () => ({
      setPipeline() {},
      setBindGroup() {},
      setVertexBuffer() {},
      setIndexBuffer() {},
      drawIndexed() {},
      end() {}
    }),
    finish: () => ({})
  });
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const peer = shaderPreparationFixture({ parallel: false });
  const peerUploads = observeWebGL2Uploads(peer.gl, mesh);
  try {
    assertWebGPUInstanceRecords(mesh, () => renderer.render(scene, camera, target), uploads);

    assert.equal(peer.renderer.render(scene, camera), true);
    peerUploads.length = 0;
    mesh.setTransformAt(0, [0, 0, 0]);
    assert.equal(renderer.render(scene, camera, target), true);
    assert.equal(peer.renderer.render(scene, camera), true);
    assert.deepEqual(
      uploads.map(upload => upload.kind),
      ['records']
    );
    assert.equal(uploads[0].floats[12], 0);
    assert.deepEqual(peerUploads, ['matrices']);
  } finally {
    peer.dispose();
    target.dispose();
    renderer.dispose();
    geometry.dispose();
    material.dispose();
  }
});

test('world3d WebGPU readbacks respect resource lifetime and release fallbacks on a borrowed device', async t => {
  const { canvas, device, textures, deviceDestroys, lose } = webGPUFixture(t);
  const renderer = await createWebGPURenderer3D({ canvas, device });
  const target = new RenderTarget3D(2, 2);
  target.dispose();
  await assert.rejects(renderer.readRenderTargetPixels(target), code('WORLD3D_DISPOSED'));
  await lose();
  const liveTarget = new RenderTarget3D(2, 2);
  await assert.rejects(renderer.readRenderTargetPixels(liveTarget), code('WORLD3D_CONTEXT_LOST'));
  renderer.dispose();
  renderer.dispose();
  await assert.rejects(renderer.readRenderTargetPixels(liveTarget), code('WORLD3D_DISPOSED'));
  assert.deepEqual(
    textures.map(texture => texture.destroys),
    [1, 1]
  );
  assert.equal(deviceDestroys(), 0);
  liveTarget.dispose();
});

test('World3D prewarms the plain and automatically instanced programs before the camera crosses the threshold', async () => {
  const f = shaderPreparationFixture({ parallel: false });
  const material = createStandardMaterial3D({});
  const scene = new Scene3D();
  const light = createDirectionalLight3D({ castShadow: true });
  scene.addChild(light);
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 20 });
  camera.setPosition(0, 0, 5).lookAt(0, 0, 0);
  const meshes = Array.from({ length: 8 }, () => new Mesh3D(f.mesh.geometry, f.material));
  for (const mesh of meshes) scene.addChild(mesh);
  meshes[7].setPosition(100, 0, 0);
  const instancedDraws = [];
  f.gl.vertexAttribDivisor = () => {};
  f.gl.drawElementsInstanced = (_mode, _size, _type, _offset, count) =>
    instancedDraws.push({ count, defines: f.programDefines(f.gl.getParameter(f.gl.CURRENT_PROGRAM)) });
  try {
    const base = { mesh: meshes[0], material, receiveShadows: true };
    await f.renderer.preparePrograms([base, { ...base, pass: 'shadow' }], { includeAutoInstancing: true });
    const prepared = [...f.linked];
    const combinations = prepared.map(program => {
      const defs = f.programDefines(program);
      return [defs.has('DEPTH_ONLY') ? 'depth' : 'color', defs.has('USE_INSTANCING') ? 'batch' : 'plain'].join('-');
    });
    assert.deepEqual(combinations.sort(), ['color-batch', 'color-plain', 'depth-batch', 'depth-plain']);
    // Switch only after preparation, as an interactive material change would.
    for (const mesh of meshes) mesh.material = material;
    assert.equal(f.buffers, 0);
    assert.equal(f.draws, 0);
    assert.equal(f.renderer.render(scene, camera), true);
    assert.ok(!instancedDraws.some(call => !call.defines.has('DEPTH_ONLY')));
    meshes[7].setPosition(0, 0, 0);
    instancedDraws.length = 0;
    assert.equal(f.renderer.render(scene, camera), true);
    assert.ok(instancedDraws.some(call => call.count === 8 && call.defines.has('DEPTH_ONLY')));
    assert.ok(instancedDraws.some(call => call.count === 8 && call.defines.has('RECEIVE_SHADOW')));
    assert.deepEqual(f.linked, prepared);
    assert.deepEqual(f.checked, prepared);
  } finally {
    f.dispose();
    material.dispose();
  }
});

test('World3D prepares automatic companion programs only for passes that can fold the mesh', async () => {
  const f = shaderPreparationFixture({ parallel: false });
  const material = createStandardMaterial3D({});
  const mesh = new Mesh3D(f.mesh.geometry, material);
  const options = { includeAutoInstancing: true };
  try {
    const base = { mesh, material };
    await f.renderer.preparePrograms([base]);
    f.renderer.autoInstancing = false;
    await f.renderer.preparePrograms([base], options);
    f.renderer.autoInstancing = true;
    mesh.setScale(-1, 1, 1);
    await f.renderer.preparePrograms([base], options);
    assert.equal(f.linked.length, 1);
    const blend = { mesh: f.mesh, material: f.material };
    await f.renderer.preparePrograms([blend, { ...blend, pass: 'depth-prepass' }], options);
    assert.ok(f.linked.every(program => !f.programDefines(program).has('USE_INSTANCING')));
    await f.renderer.preparePrograms([{ ...blend, pass: 'shadow' }], options);
    assert.equal(f.linked.filter(program => f.programDefines(program).has('USE_INSTANCING')).length, 1);
    assert.ok(f.programDefines(f.linked.at(-1)).has('DEPTH_ONLY'));
  } finally {
    f.dispose();
    material.dispose();
  }
});

test('stable World3D presentation keeps an already presented backing while changing the scene target', () => {
  const fixture = shaderPreparationFixture({
    parallel: false,
    rendererOptions: { presentationResize: 'stable', shadows: false }
  });
  const { renderer, canvas } = fixture;
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D({ aspect: 1 });
  renderer.setSize(16, 16);
  canvas.clientWidth = canvas.clientHeight = 16;
  try {
    assert.deepEqual(renderer.renderSize, { width: 16, height: 16 });
    assert.equal(renderer.render(scene, camera), true);
    assert.equal(renderer.resizeToDisplaySize(0.5), true);
    assert.deepEqual([canvas.width, canvas.height], [16, 16]);
    assert.deepEqual(renderer.renderSize, { width: 8, height: 8 });
    assert.equal(renderer.resizeToDisplaySize(0.5), false);
    const before = fixture.draws;
    assert.equal(renderer.render(scene, camera), true);
    assert.equal(fixture.draws - before, 1, 'one GPU presentation draw for the adapted scene');
    assert.equal(renderer.info.drawCalls, 1);
    // Explicit caller-owned targets do not acquire a canvas presentation pass.
    const target = new RenderTarget3D(4, 4);
    try {
      const prior = fixture.draws;
      assert.equal(renderer.render(scene, camera, target), true);
      assert.equal(fixture.draws, prior);
    } finally {
      target.dispose();
    }
    assert.equal(renderer.resizeToDisplaySize(1), true);
    assert.deepEqual(renderer.renderSize, { width: 16, height: 16 });
    const recovered = fixture.draws;
    assert.equal(renderer.render(scene, camera), true);
    assert.equal(fixture.draws, recovered, 'recovery to backing dimensions returns to direct rendering');
  } finally {
    renderer.dispose();
  }
});

test('direct World3D presentation still changes the actual canvas backing after drawing', () => {
  const { renderer, canvas } = shaderPreparationFixture({ parallel: false, rendererOptions: { shadows: false } });
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D({ aspect: 1 });
  renderer.setSize(16, 16);
  try {
    assert.equal(renderer.render(scene, camera), true);
    renderer.setSize(8, 12);
    assert.deepEqual([canvas.width, canvas.height], [8, 12]);
  } finally {
    renderer.dispose();
  }
});

test('compressed formats are offered per colour space, so an sRGB texture gets one it can upload', async t => {
  // A WebGL2 device with S3TC but without its sRGB extension, as some drivers expose it.
  const { canvas, gl } = webGLFixture();
  const extensions = new Set(['WEBGL_compressed_texture_s3tc']);
  gl.getExtension = name => (extensions.has(name) ? {} : null);
  const renderer = createWebGL2Renderer3D({ canvas });
  // A Basis stand-in that records the target it was asked for; 3 is BC3 and 13 plain RGBA.
  const targets = [];
  const basis = {
    initializeBasis() {},
    KTX2File: class {
      isValid = () => true;
      getHasAlpha = () => true;
      isUASTC = () => false;
      startTranscoding = () => true;
      getImageTranscodedSizeInBytes = (_level, _layer, _face, target) => (target === 13 ? 64 : 16);
      transcodeImage = (_pixels, _level, _layer, _face, target) => targets.push(target) > 0;
      close() {}
      delete() {}
    }
  };
  // The data format descriptor starts at byte 64; its transfer function, 14 bytes in, is 2 for sRGB.
  const file = srgb => {
    const bytes = new Uint8Array(96);
    new DataView(bytes.buffer).setUint32(48, 64, true);
    bytes[78] = srgb ? 2 : 1;
    return { vkFormat: 0, width: 4, height: 4, levelCount: 1, supercompression: 0, levels: [], file: bytes };
  };
  try {
    assert.deepEqual(
      ['bc1', 'bc3', 'bc7'].map(format => [
        renderer.supportsCompressedFormat(format, 'linear'),
        renderer.supportsCompressedFormat(format, 'srgb'),
        renderer.supportsCompressedFormat(format)
      ]),
      [
        [true, false, false],
        [true, false, false],
        [false, false, false]
      ]
    );
    const transcode = createBasisTranscoder3D(basis, (format, colorSpace) =>
      renderer.supportsCompressedFormat(format, colorSpace)
    );
    // Linear data may use BC3; sRGB colour falls back to plain RGBA rather than a format the upload refuses.
    assert.deepEqual([transcode(file(false)).source.format, transcode(file(true)).source.format], ['bc3', undefined]);
    assert.deepEqual(targets.splice(0), [3, 13]);
    // An adapter made with the one-argument form is offered only formats usable in either colour space.
    const either = createBasisTranscoder3D(basis, format => renderer.supportsCompressedFormat(format));
    assert.equal(either(file(true)).source.format, undefined);
    assert.deepEqual(targets.splice(0), [13]);
    // With the sRGB extension present, BC serves sRGB colour too; ETC2 carries both variants in one extension.
    extensions.add('WEBGL_compressed_texture_s3tc_srgb');
    assert.equal(transcode(file(true)).source.format, 'bc3');
    extensions.clear();
    extensions.add('WEBGL_compressed_texture_etc');
    assert.deepEqual(
      [renderer.supportsCompressedFormat('etc2-rgba8', 'srgb'), renderer.supportsCompressedFormat('etc2-rgba8')],
      [true, true]
    );
    assert.equal(transcode(file(true)).source.format, 'etc2-rgba8');
  } finally {
    renderer.dispose();
  }

  // WebGPU has the sRGB variant of every compressed format under the same feature as the linear one.
  const fixture = webGPUFixture(t);
  fixture.device.features = new Set(['texture-compression-bc']);
  const gpu = await createWebGPURenderer3D({ canvas: fixture.canvas, device: fixture.device, shadows: false });
  try {
    assert.deepEqual(
      ['bc3', 'etc2-rgba8'].map(format => [
        gpu.supportsCompressedFormat(format, 'linear'),
        gpu.supportsCompressedFormat(format, 'srgb'),
        gpu.supportsCompressedFormat(format)
      ]),
      [
        [true, true, true],
        [false, false, false]
      ]
    );
  } finally {
    gpu.dispose();
  }
});

for (const backend of ['webgl2', 'webgpu'])
  test(backend + ' automatic mirror reuse follows the current view, content and explicit settings', async t => {
    const height = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
    Object.defineProperty(globalThis, 'matchMedia', { configurable: true, value: () => ({ matches: true }) });
    t.after(() =>
      height
        ? Object.defineProperty(globalThis, 'matchMedia', height)
        : Reflect.deleteProperty(globalThis, 'matchMedia')
    );

    const fixture = backend === 'webgl2' ? shaderPreparationFixture({ parallel: false }) : webGPUFixture(t);
    if (backend === 'webgl2') fixture.dispose();
    else {
      const { device } = fixture;
      navigator.gpu.requestAdapter = async () => ({ features: new Set(), requestDevice: async () => device });
      device.queue.writeBuffer = () => {};
      device.createCommandEncoder = () => ({
        copyTextureToBuffer() {},
        beginRenderPass: () => ({ setBindGroup() {}, end() {} }),
        finish: () => ({})
      });
    }
    const app = await createWorld3DApp(fixture.canvas, { backend });
    const mirror = new PlanarReflection3D({ width: 16, height: 16 });
    const other = new PlanarReflection3D({ width: 16, height: 16 });
    const camera = createPerspectiveCamera3D({});
    camera.setPosition(0, 5, 5).lookAt(0, 0, 0);
    const scene = new Scene3D();
    const render = (reflection = mirror, input = scene) => {
      assert.ok(reflection.render(app.renderer, input, camera, [0, 1, 0, 0]));
    };
    const draw = (reflection, input) => {
      const stats = app.renderer.measureFrame(() => render(reflection, input)).reflections;
      assert.equal(stats.rendered + stats.reused, 1);
      return stats.rendered;
    };
    try {
      assert.equal(app.backend, backend);
      assert.equal(app.quality, 'low');
      const texture = mirror.texture;
      assert.deepEqual([draw(), draw(), draw(other), draw(), draw(), draw()], [1, 0, 1, 0, 0, 1]);
      camera.setPosition(0.0001, 5, 5);
      assert.equal(draw(), 1);
      camera.fov += 1;
      assert.equal(draw(), 1);
      assert.equal(draw(), 0);
      mirror.invalidate();
      assert.equal(draw(), 1);
      mirror.target.setSize(8, 8);
      assert.equal(draw(), 1);
      assert.equal(mirror.texture, texture);
      if (backend === 'webgl2') {
        fixture.lose();
        fixture.restore();
      } else {
        const replacement = { ...fixture.device, lost: new Promise(() => {}) };
        navigator.gpu.requestAdapter = async () => ({ features: new Set(), requestDevice: async () => replacement });
        await fixture.lose();
        await app.renderer.restoreDevice();
        // A readback allocates a fresh but still empty texture on the replacement device.
        await app.renderer.readRenderTargetPixels(mirror.target);
      }
      assert.deepEqual([draw(), draw()], [1, 0]);
      const anotherScene = new Scene3D();
      const frame = app.renderer.measureFrame(() => {
        render(mirror, anotherScene);
        render(mirror, anotherScene);
        render();
        camera.setPosition(0.0002, 5, 5);
        render();
        app.renderer.render(anotherScene, camera, mirror.target);
        render();
      });
      assert.deepEqual(frame.reflections, { rendered: 4, reused: 1 });
      assert.equal(mirror.interval, 1);
      mirror.interval = 1;
      assert.deepEqual([draw(), draw(), draw()], [1, 1, 1]);
      mirror.interval = 3;
      assert.equal(draw(), 1);
      camera.setPosition(0.1, 5, 5);
      assert.deepEqual([draw(), draw(), draw()], [0, 0, 1]);
      assert.deepEqual([draw(other), draw(other)], [1, 0]);
      app.setQuality('low');
      assert.deepEqual([draw(other), draw(other)], [1, 1]);
    } finally {
      mirror.dispose();
      other.dispose();
      app.dispose();
    }
  });
