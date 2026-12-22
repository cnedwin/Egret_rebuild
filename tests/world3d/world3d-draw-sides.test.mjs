// SPDX-License-Identifier: Apache-2.0
// Which side of a surface a draw shows, and what it reads, through the public entries: instances, crowd members and
// bones that mirror, wireframes of instances, targets as textures, and particles that stay in the world. GL and GPU
// work runs on stand-in devices that record the state of every draw; tools/world3d compares the pixels.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Attribute3D,
  Bone3D,
  GpuParticles3D,
  InstancedMesh3D,
  Mesh3D,
  ParticleEmitter3D,
  RenderTarget3D,
  Scene3D,
  Skeleton3D,
  bakeAnimationTexture3D,
  createAnimationClip3D,
  createBoxGeometry3D,
  createCustomShader3D,
  createDirectionalLight3D,
  createMatcapMaterial3D,
  createPerspectiveCamera3D,
  createSkinnedInstancedMesh3D,
  createSolidTexture3D,
  createStandardMaterial3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

const UPRIGHT = [1, 1, 1],
  MIRROR = [-1, 1, 1],
  // No thickness, as a card may be scaled: it shows, and mirrors nothing.
  FLAT = [1, 1, 0],
  HIDDEN = [0, 0, 0],
  TURN = [0, 0, 0, 1];

/** A WebGL2 context that keeps the state a draw depends on and records it with each draw call. */
function glRecorder() {
  const constants = new Map(),
    draws = [],
    linked = [],
    known = {
      drawingBufferWidth: 32,
      drawingBufferHeight: 32,
      canvas: new EventTarget(),
      getExtension: () => null,
      getParameter: name => (name === gl.MAX_TEXTURE_SIZE ? 4096 : name === gl.MAX_SAMPLES ? 4 : null),
      isContextLost: () => false,
      getError: () => 0,
      checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
      getInternalformatParameter: () => Int32Array.of(4),
      getShaderParameter: () => true,
      getUniformBlockIndex: () => gl.INVALID_INDEX,
      createShader: () => ({ source: '' }),
      shaderSource: (shader, source) => void (shader.source = source),
      createProgram: () => ({ source: '', values: {} }),
      attachShader: (program, shader) => void (program.source += shader.source),
      getProgramParameter(program, name) {
        if (name !== gl.ACTIVE_UNIFORMS) return true;
        program.names = [...new Set([...program.source.matchAll(/^\s*uniform \w+ (\w+)/gm)].map(found => found[1]))];
        return program.names.length;
      },
      getActiveUniform: (program, i) => ({ name: program.names[i], size: 1 }),
      getUniformLocation: (program, name) => ({ program, name }),
      uniform1f: ({ program, name }, value) => void (program.values[name] = value),
      uniformMatrix4fv: ({ program, name }, _turned, value) => void (program.values[name] = Array.from(value)),
      uniformMatrix3fv: ({ program, name }, _turned, value) => void (program.values[name] = Array.from(value)),
      linkProgram: program => void linked.push(program),
      useProgram: program => void (state.program = program),
      enable: name => void state.on.add(name),
      disable: name => void state.on.delete(name),
      frontFace: value => void (state.front = value),
      cullFace: value => void (state.cull = value),
      createVertexArray: () => ({ index: null, instanced: new Set() }),
      bindVertexArray: array => void (state.array = array ?? plain),
      vertexAttribDivisor: location => void state.array.instanced.add(location),
      createBuffer: () => ({ data: undefined }),
      bindBuffer(target, buffer) {
        if (target === gl.ELEMENT_ARRAY_BUFFER) state.array.index = buffer;
        state.buffers.set(target, buffer);
      },
      bufferData(target, data) {
        state.buffers.get(target).data = data;
      },
      drawElements: (mode, count) => record(mode, count, 0),
      drawElementsInstanced: (mode, count, _type, _offset, instances) => record(mode, count, instances)
    };
  const gl = new Proxy(known, {
    get(target, name) {
      if (name in target) return target[name];
      if (typeof name !== 'string') return undefined;
      if (!/^[A-Z][A-Z0-9_]*$/.test(name)) return () => ({});
      if (!constants.has(name)) constants.set(name, 0x10000 + constants.size);
      return constants.get(name);
    }
  });
  const plain = { index: null, instanced: new Set() },
    state = { on: new Set(), array: plain, buffers: new Map(), front: gl.CCW, cull: gl.BACK, program: undefined };
  const record = (mode, count, instances) =>
    draws.push({
      lines: mode === gl.LINES,
      count,
      instances,
      cull: !state.on.has(gl.CULL_FACE) ? 'none' : state.cull === gl.FRONT ? 'front' : 'back',
      front: state.front === gl.CW ? 'cw' : 'ccw',
      turned: state.program.values.uLines === -1,
      discards: state.program.source.includes('#define DISCARD_FAR')
        ? 'far'
        : state.program.source.includes('#define DISCARD_NEAR')
          ? 'near'
          : '',
      model: state.program.values.uModel,
      normals: state.program.values.uNormalMatrix,
      source: state.program.source,
      placed: state.array.instanced.size,
      index: state.array.index?.data
    });
  known.canvas.getContext = () => gl;
  return { canvas: known.canvas, draws, linked };
}

/** A WebGPU device that records the pipeline and the object block of every indexed draw. */
function gpuRecorder(t) {
  const property = Object.getOwnPropertyDescriptor(navigator, 'gpu');
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { getPreferredCanvasFormat: () => 'rgba8unorm' }
  });
  t.after(() =>
    property ? Object.defineProperty(navigator, 'gpu', property) : Reflect.deleteProperty(navigator, 'gpu')
  );
  const calls = [],
    prepared = [],
    made = [];
  const texture = ({ size, format }) => ({
    width: size[0],
    height: size[1] ?? 1,
    format,
    createView: () => ({}),
    destroy() {}
  });
  const beginRenderPass = () => {
    let pipeline, block, material;
    const pass = {
      setPipeline: value => void (pipeline = value),
      setBindGroup(slot, group, offsets) {
        if (slot === 1) material = group.entries[0].resource.buffer;
        if (slot === 2) block = { buffer: group.entries[0].resource.buffer, offset: offsets[0] };
      },
      drawIndexed: (count, instances) => calls.push({ pipeline, block, material, count, instances })
    };
    return new Proxy(pass, { get: (target, name) => target[name] ?? (() => {}) });
  };
  const device = {
    lost: new Promise(() => {}),
    limits: { maxTextureDimension2D: 4096, maxVertexBuffers: 8, maxVertexAttributes: 16 },
    features: new Set(),
    queue: {
      writeBuffer(buffer, offset, data, from = 0, size) {
        const bytes = ArrayBuffer.isView(data) ? data : new Uint8Array(data),
          unit = bytes.BYTES_PER_ELEMENT,
          view = new Uint8Array(bytes.buffer, bytes.byteOffset + from * unit, (size ?? bytes.length - from) * unit);
        buffer.bytes.set(view, offset);
      },
      writeTexture() {},
      submit() {}
    },
    createTexture: texture,
    createBuffer: ({ size }) => ({ size, bytes: new Uint8Array(size), destroy() {} }),
    createCommandEncoder: () => ({ beginRenderPass, finish: () => ({}), copyTextureToTexture() {} }),
    createSampler: () => ({}),
    createBindGroupLayout: () => ({}),
    createBindGroup: ({ entries }) => ({ entries }),
    createPipelineLayout: () => ({}),
    createShaderModule: ({ code }) => ({ code }),
    createRenderPipeline(descriptor) {
      made.push(descriptor.label);
      return { descriptor };
    },
    createRenderPipelineAsync(descriptor) {
      prepared.push(descriptor.label);
      return Promise.resolve({ descriptor });
    }
  };
  const context = {
    configure() {},
    unconfigure() {},
    getCurrentTexture: () => texture({ size: [32, 32], format: 'rgba8unorm' })
  };
  return {
    canvas: { width: 32, height: 32, getContext: () => context },
    device,
    prepared,
    made,
    get draws() {
      return calls.map(({ pipeline: { descriptor }, block, material, count, instances }) => {
        const floats = new Float32Array(block.buffer.bytes.buffer, block.offset, 28),
          { code } = descriptor.vertex.module;
        return {
          label: descriptor.label,
          depth: descriptor.fragment === undefined || descriptor.fragment.targets.length === 0,
          shades: descriptor.fragment !== undefined,
          lines: descriptor.primitive.topology === 'line-list',
          count,
          instances,
          cull: descriptor.primitive.cullMode,
          front: descriptor.primitive.frontFace,
          turned: floats[27] === -1,
          discards: code.includes('if (!nearSide) { discard; }')
            ? 'far'
            : code.includes('if (nearSide) { discard; }')
              ? 'near'
              : '',
          model: Array.from(floats.subarray(0, 16)),
          normals: [16, 20, 24].flatMap(at => Array.from(floats.subarray(at, at + 3))),
          source: code,
          uv: Array.from(new Float32Array(material.bytes.buffer, 80, 8))
        };
      });
    },
    forget: () => (calls.length = 0)
  };
}

function view(...nodes) {
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 50 });
  camera.setPosition(0, 0, 8).lookAt(0, 0, 0);
  for (const node of nodes) scene.addChild(node);
  return { scene, camera };
}
/** Draw the nodes with both renderers and return what each recorded. */
async function drawn(t, ...nodes) {
  const { scene, camera } = view(...nodes),
    gl = glRecorder(),
    gpu = gpuRecorder(t),
    first = createWebGL2Renderer3D({ canvas: gl.canvas, shadows: false }),
    second = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, shadows: false });
  assert.equal(first.render(scene, camera), true);
  assert.equal(second.render(scene, camera), true);
  const result = { webgl2: gl.draws, webgpu: gpu.draws };
  first.dispose();
  second.dispose();
  for (const node of nodes) node.removeFromParent();
  return result;
}
const faces = ({ cull, front, turned, discards }) => ({ cull, front, turned, discards });
const KEPT = { cull: 'back', front: 'ccw', turned: false, discards: '' };

/** A box that `bones` bones hold, all its vertices by the first. */
function rigged(geometry, material, bones = 1) {
  const count = geometry.vertexCount;
  geometry.setAttribute('joints', new Attribute3D(new Uint16Array(count * 4), 4));
  geometry.setAttribute(
    'weights',
    new Attribute3D(
      new Float32Array(count * 4).map((_, k) => +(k % 4 === 0)),
      4
    )
  );
  const mesh = new Mesh3D(geometry, material),
    held = Array.from({ length: bones }, (_, i) => Object.assign(new Bone3D(), { name: 'bone' + i }));
  for (const bone of held) mesh.addChild(bone);
  mesh.bind(new Skeleton3D(held));
  return { mesh, bones: held };
}

test('DS01 a draw shows the outside of instances that mirror: all of them, some of them or none', async t => {
  const front = createStandardMaterial3D({}),
    back = createStandardMaterial3D({ side: 'back' }),
    double = createStandardMaterial3D({ side: 'double' }),
    geometry = createBoxGeometry3D({});
  const group = (material, ...scales) => {
    const mesh = new InstancedMesh3D(geometry, material, scales.length);
    scales.forEach((scale, i) => mesh.setTransformAt(i, [i, 0, 0], TURN, scale));
    return mesh;
  };
  const expect = async (mesh, wanted) => {
    for (const [backend, draws] of Object.entries(await drawn(t, mesh)))
      assert.deepEqual(draws.map(faces), [wanted], backend);
  };
  await expect(group(front, UPRIGHT, UPRIGHT), KEPT);
  await expect(group(front, MIRROR, MIRROR), { ...KEPT, front: 'cw', turned: true });
  await expect(group(front, UPRIGHT, MIRROR), { ...KEPT, cull: 'none', discards: 'far' });
  await expect(group(back, UPRIGHT, MIRROR), { ...KEPT, cull: 'none', discards: 'near' });
  await expect(group(back, MIRROR), { ...KEPT, cull: 'front', front: 'cw', turned: true });
  // Two mirrors make none, an instance scaled to nothing has no side, and a double-sided surface needs neither.
  await expect(group(front, MIRROR).setScale(...MIRROR), { ...KEPT, turned: true });
  await expect(group(front, UPRIGHT, UPRIGHT).setScale(...MIRROR), { ...KEPT, front: 'cw' });
  await expect(group(front, UPRIGHT, HIDDEN), KEPT);
  await expect(group(front, MIRROR, HIDDEN), { ...KEPT, front: 'cw', turned: true });
  // A flat instance shows the side a flat mesh shows, whatever stands beside it.
  await expect(group(front, UPRIGHT, FLAT), KEPT);
  await expect(group(front, FLAT, MIRROR), { ...KEPT, cull: 'none', discards: 'far' });
  await expect(group(front, FLAT, FLAT).setScale(...MIRROR), { ...KEPT, front: 'cw' });
  await expect(group(front, MIRROR, MIRROR).setScale(...FLAT), KEPT);
  await expect(group(front, UPRIGHT, MIRROR).setScale(...FLAT), KEPT);
  await expect(group(double, UPRIGHT, MIRROR), { ...KEPT, cull: 'none' });
});

test('DS02 the sides of a draw follow later edits of its instances, its count and its material', async t => {
  const material = createStandardMaterial3D({}),
    mesh = new InstancedMesh3D(createBoxGeometry3D({}), material, 3),
    { scene, camera } = view(mesh),
    gl = glRecorder(),
    gpu = gpuRecorder(t),
    renderers = [
      createWebGL2Renderer3D({ canvas: gl.canvas, shadows: false }),
      await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, shadows: false })
    ];
  const place = (i, scale) => mesh.setTransformAt(i, [i, 0, 0], TURN, scale);
  const all = { ...KEPT, front: 'cw', turned: true },
    some = { ...KEPT, cull: 'none', discards: 'far' };
  for (const [name, edit, wanted] of [
    ['as made', () => [0, 1, 2].forEach(i => place(i, UPRIGHT)), KEPT],
    ['one mirrored', () => place(1, MIRROR), some],
    ['one mirrored elsewhere', () => (place(1, UPRIGHT), place(2, MIRROR)), some],
    ['none mirrored', () => place(2, UPRIGHT), KEPT],
    ['all mirrored one by one', () => [0, 1, 2].forEach(i => place(i, MIRROR)), all],
    ['one put back', () => place(0, UPRIGHT), some],
    ['one drawn', () => (mesh.count = 1), KEPT],
    ['the only one mirrored', () => place(0, MIRROR), all],
    ['all drawn', () => (mesh.count = 3), all],
    ['written as an array', () => (mesh.instanceMatrices.fill(1, 0, 1), mesh.instanceVersion++), some],
    ['mirrored again', () => place(0, MIRROR), all],
    ['one flattened', () => place(1, FLAT), some],
    ['all flattened', () => [0, 2].forEach(i => place(i, FLAT)), KEPT],
    ['one mirrored among flat ones', () => place(2, MIRROR), some],
    ['seen from inside', () => (material.side = 'back'), { ...some, discards: 'near' }]
  ]) {
    edit();
    gl.draws.length = 0;
    gpu.forget();
    for (const renderer of renderers) assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(gl.draws.map(faces), [wanted], 'WebGL2, ' + name);
    assert.deepEqual(gpu.draws.map(faces), [wanted], 'WebGPU, ' + name);
  }
  for (const renderer of renderers) renderer.dispose();
});

test('DS03 bones and crowd members that mirror show their outside too', async t => {
  const material = createStandardMaterial3D({}),
    all = { ...KEPT, front: 'cw', turned: true },
    some = { ...KEPT, cull: 'none', discards: 'far' };
  const expect = async (name, mesh, wanted) => {
    for (const [backend, draws] of Object.entries(await drawn(t, mesh)))
      assert.deepEqual(draws.map(faces), [wanted], backend + ', ' + name);
  };
  // The bones carry a character that the scale of its mesh turns round, and where they mirror too it stands as made.
  for (const [name, first, second, own, wanted] of [
    ['no bone', UPRIGHT, UPRIGHT, UPRIGHT, KEPT],
    ['one bone of two', MIRROR, UPRIGHT, UPRIGHT, some],
    ['both bones', MIRROR, MIRROR, UPRIGHT, all],
    ['a hidden bone beside a mirrored one', MIRROR, HIDDEN, UPRIGHT, all],
    ['a flat bone beside a mirrored one', FLAT, MIRROR, UPRIGHT, some],
    ['the mesh', UPRIGHT, UPRIGHT, MIRROR, all],
    ['the mesh and both bones', MIRROR, MIRROR, MIRROR, KEPT]
  ]) {
    const { mesh, bones } = rigged(createBoxGeometry3D({}), material, 2);
    bones[0].setScale(...first);
    bones[1].setScale(...second);
    mesh.setScale(...own);
    await expect(name, mesh, wanted);
  }

  for (const own of [UPRIGHT, MIRROR]) {
    const { mesh: body, bones: held } = rigged(createBoxGeometry3D({}), material);
    held[0].setScale(...own);
    const rest = createAnimationClip3D({
        name: 'rest',
        tracks: [{ targetName: 'bone0', path: 'position', times: [0, 1], values: [0, 0, 0, 0, 0, 0] }]
      }),
      table = bakeAnimationTexture3D(body, body, [rest], { fps: 2 }),
      turned = own === MIRROR;
    for (const [name, scales, wanted] of [
      ['no member', [UPRIGHT, UPRIGHT], turned ? all : KEPT],
      ['one member', [UPRIGHT, MIRROR], some],
      ['both members', [MIRROR, MIRROR], turned ? KEPT : all],
      ['flat members', [FLAT, FLAT], KEPT],
      ['a flat member beside a mirrored one', [FLAT, MIRROR], turned ? KEPT : some],
      ['a flat member beside an ordinary one', [FLAT, UPRIGHT], turned ? some : KEPT]
    ]) {
      const crowd = createSkinnedInstancedMesh3D(body.geometry, material, table, 2);
      scales.forEach((scale, i) => crowd.setTransformAt(i, [i, 0, 0], TURN, scale));
      await expect(name + (turned ? ', a baked bone mirrored' : ''), crowd, wanted);
    }
  }
});

test('DS04 what a soft surface fades against leaves out the far side of mirrored parts too', async t => {
  const solid = new InstancedMesh3D(createBoxGeometry3D({}), createStandardMaterial3D({}), 2),
    mist = createUnlitMaterial3D({ alphaMode: 'blend', opacity: 0.5 });
  mist.softness = 1;
  solid.setTransformAt(0, [0, 0, 0]);
  solid.setTransformAt(1, [1, 0, 0], TURN, MIRROR);
  const { webgl2, webgpu } = await drawn(t, solid, new Mesh3D(createBoxGeometry3D({}), mist));
  const depth = [webgl2.find(draw => draw.source.includes('#define DEPTH_ONLY')), webgpu.find(draw => draw.depth)];
  for (const draw of depth) assert.deepEqual(faces(draw), { ...KEPT, cull: 'none', discards: 'far' });
  // Depth alone needs no fragment stage; leaving out one side does.
  assert.equal(depth[1].shades, true);
});

test('DS05 the pipelines prepared for mirrored parts are the ones drawn with', async t => {
  const material = createStandardMaterial3D({}),
    back = createStandardMaterial3D({ side: 'back' }),
    geometry = createBoxGeometry3D({}),
    some = new InstancedMesh3D(geometry, material, 2),
    all = new InstancedMesh3D(geometry, back, 1),
    skin = rigged(createBoxGeometry3D({}), material, 2),
    turned = rigged(createBoxGeometry3D({}), material),
    holding = rigged(createBoxGeometry3D({}), back, 2),
    flat = new InstancedMesh3D(geometry, createUnlitMaterial3D({}), 2);
  some.setTransformAt(0, [0, 0, 0]);
  some.setTransformAt(1, [1, 0, 0], TURN, MIRROR);
  all.setTransformAt(0, [0, 0, 0], TURN, MIRROR);
  skin.bones[1].setScale(...MIRROR);
  turned.mesh.setScale(...MIRROR);
  // A body that its bone mirrors, with a prop put away by scale 0.
  holding.bones[0].setScale(...MIRROR);
  holding.bones[1].setScale(...HIDDEN);
  flat.setTransformAt(0, [0, 0, 0]);
  flat.setTransformAt(1, [1, 0, 0], TURN, MIRROR);
  flat.setScale(...FLAT);
  const smoke = new GpuParticles3D({ count: 2, space: 'world' });
  smoke.material.side = 'front';
  smoke.setScale(1, 1, -1);
  smoke.update(0.1);
  const nodes = [some, all, skin.mesh, turned.mesh, holding.mesh, flat, smoke],
    { scene, camera } = view(...nodes),
    gl = glRecorder(),
    gpu = gpuRecorder(t),
    first = createWebGL2Renderer3D({ canvas: gl.canvas, shadows: false }),
    renderer = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, shadows: false });
  // The nodes stand where they will be drawn, but no frame has worked out their matrices yet.
  await first.preparePrograms(nodes.map(mesh => ({ mesh, material: mesh.material })));
  const ready = gl.linked.length;
  assert.ok(ready > 0);
  assert.equal(first.render(scene, camera), true);
  assert.equal(gl.linked.length, ready);
  assert.deepEqual(new Set(gl.draws.map(draw => draw.discards)), new Set(['', 'far']));
  first.dispose();
  assert.equal(await renderer.preparePipelines(scene, camera), true);
  assert.equal(renderer.render(scene, camera), true);
  assert.deepEqual(gpu.made, []);
  assert.deepEqual(new Set(gpu.draws.map(draw => draw.label)), new Set(gpu.prepared));
  assert.ok(gpu.draws.some(draw => draw.discards === 'far') && gpu.draws.some(draw => draw.turned));
  renderer.dispose();
});

test('DS06 a wireframe of instances draws the edges at every instance and leaves the filled draw its index', async t => {
  const geometry = createBoxGeometry3D({}),
    wire = createUnlitMaterial3D({ wireframe: true }),
    filled = createUnlitMaterial3D({}),
    one = await drawn(t, new Mesh3D(geometry, wire)),
    mesh = new InstancedMesh3D(geometry, wire, 2);
  mesh.setTransformAt(0, [-1, 0, 0]);
  mesh.setTransformAt(1, [1, 0, 0]);
  const { scene, camera } = view(mesh),
    gl = glRecorder(),
    renderer = createWebGL2Renderer3D({ canvas: gl.canvas, shadows: false });
  for (const material of [wire, filled, wire]) {
    mesh.material = material;
    assert.equal(renderer.render(scene, camera), true);
  }
  renderer.dispose();
  const [first, solid, again] = gl.draws;
  for (const draw of [first, again]) {
    assert.equal(draw.lines, true);
    assert.equal(draw.instances, 2);
    // The transforms of the instances come from the vertex array the draw binds.
    assert.ok(draw.placed >= 4);
    assert.deepEqual(draw.index, one.webgl2[0].index);
    assert.equal(draw.count, one.webgl2[0].count);
  }
  assert.equal(solid.lines, false);
  assert.deepEqual(solid.index, geometry.index.data);
  const { webgpu } = await drawn(t, mesh);
  assert.deepEqual([webgpu[0].lines, webgpu[0].instances, webgpu[0].count], [true, 2, first.count]);
});

test('DS07 WebGPU turns over only the textures that are targets, each in its own slot', async t => {
  const target = new RenderTarget3D(8, 8),
    plain = createSolidTexture3D(255, 255, 255),
    geometry = createBoxGeometry3D({}),
    turned = source =>
      [...source.matchAll(/textureSample(?:Level)?\((\w+)Texture, \w+, vec2f\(0\.0, 1\.0\) \+ /g)].map(
        found => found[1]
      );
  const slots = {
    map: 'map',
    normalMap: 'normal',
    metallicRoughnessMap: 'metallicRoughness',
    occlusionMap: 'occlusion',
    emissiveMap: 'emissive',
    lightMap: 'light'
  };
  const read = async material => {
    const { webgpu } = await drawn(t, new Mesh3D(geometry, material));
    // The coordinates themselves stay as they are, for the other textures and for a hook.
    assert.deepEqual(webgpu[0].uv.slice(4, 7), [0, 1, 0]);
    return turned(webgpu[0].source);
  };
  for (const [slot, name] of Object.entries(slots)) {
    const material = createStandardMaterial3D({});
    for (const other of Object.keys(slots)) material[other] = other === slot ? target.texture : plain;
    assert.deepEqual(await read(material), [name], slot);
    material[slot] = plain;
    assert.deepEqual(await read(material), [], slot + ' from a picture');
  }
  assert.deepEqual(await read(createMatcapMaterial3D({ matcap: target.texture })), ['emissive']);
  const ground = createStandardMaterial3D({});
  ground.splat = { weights: target.texture, layers: [plain, target.texture, plain, plain], repeat: [1, 2, 3, 4] };
  assert.deepEqual(await read(ground), ['light', 'emissive']);
  // A hook gets the coordinates that every other map is read with, unless it reads the base map itself: then it gets
  // those of the picture in it, as it did before.
  for (const reads of [false, true]) {
    const body = reads ? 'return textureSample(mapTexture, mapSampler, uv);' : 'return vec4f(uv, 0.0, color.a);',
      hooked = createStandardMaterial3D({ map: target.texture });
    hooked.shader = createCustomShader3D({
      key: 'uv-' + reads,
      wgsl: 'fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f { ' + body + ' }',
      wgslNormal: 'fn customNormal(normal: vec3f, worldPosition: vec3f, uv: vec2f) -> vec3f { return normal; }'
    });
    const [{ source }] = (await drawn(t, new Mesh3D(geometry, hooked))).webgpu;
    assert.equal(source.includes('normalize(input.normal), vec2f(0.0, 1.0) + input.uv * vec2f(1.0, -1.0));'), reads);
    assert.equal(source.includes('normalize(input.normal), input.uv);'), !reads);
    assert.ok(source.includes('customNormal(n, input.worldPosition, input.uv)'));
  }
  // The two hooks share one module, so either may call what the other's source holds.
  const peek = 'fn peek(at: vec2f) -> f32 { return textureSample(mapTexture, mapSampler, at).r; }',
    through = 'fn height(at: vec2f) -> f32 { return peek(at); }',
    fragment = body =>
      'fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f { ' + body + ' }',
    normal = body => 'fn customNormal(normal: vec3f, worldPosition: vec3f, uv: vec2f) -> vec3f { ' + body + ' }',
    given = /custom(Fragment|Normal)\([^;]*?(vec2f\(0\.0, 1\.0\) \+ )?input\.uv/g;
  for (const [name, wgsl, wgslNormal, wanted] of [
    [
      'helpers beside the other hook',
      [peek, through, fragment('return color;')],
      [normal('return normal * height(uv);')],
      { Fragment: false, Normal: true }
    ],
    [
      'a helper beside the normal hook',
      [fragment('return color * height(uv);')],
      [peek, through, normal('return normal;')],
      { Fragment: true, Normal: false }
    ],
    [
      'a remark',
      [fragment('/* mapTexture */ return color; // mapTexture')],
      [normal('return normal;')],
      { Fragment: false, Normal: false }
    ],
    [
      'a longer name',
      [fragment('let mapTextureless = uv; return vec4f(mapTextureless, 0.0, 1.0);')],
      [normal('return normal;')],
      { Fragment: false, Normal: false }
    ]
  ]) {
    const hooked = createStandardMaterial3D({ map: target.texture });
    hooked.shader = createCustomShader3D({
      key: name.replaceAll(' ', '-'),
      wgsl: wgsl.join('\n'),
      wgslNormal: wgslNormal.join('\n')
    });
    const [{ source }] = (await drawn(t, new Mesh3D(geometry, hooked))).webgpu;
    assert.deepEqual(
      Object.fromEntries([...source.matchAll(given)].map(([, hook, over]) => [hook, over !== undefined])),
      wanted,
      name
    );
  }
  // The same material, given another texture without touch(), follows it.
  const material = createStandardMaterial3D({ emissiveMap: plain }),
    { scene, camera } = view(new Mesh3D(geometry, material)),
    gpu = gpuRecorder(t),
    renderer = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, shadows: false });
  for (const texture of [plain, target.texture, plain]) {
    material.emissiveMap = texture;
    assert.equal(renderer.render(scene, camera), true);
  }
  assert.deepEqual(
    gpu.draws.map(draw => turned(draw.source)),
    [[], ['emissive'], []]
  );
  renderer.dispose();
});

test('DS08 the shadow of a cut-out is cut by the same rows of a target as the cut-out', async t => {
  const target = new RenderTarget3D(8, 8),
    mesh = new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({ map: target.texture, alphaMode: 'mask' })),
    { scene, camera } = view(mesh, createDirectionalLight3D({ castShadow: true }).setPosition(1, 3, 2).lookAt(0, 0, 0)),
    gpu = gpuRecorder(t),
    renderer = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device });
  mesh.castShadow = true;
  assert.equal(renderer.render(scene, camera), true);
  renderer.dispose();
  const { draws } = gpu;
  assert.ok(draws.some(draw => draw.depth) && draws.some(draw => !draw.depth));
  for (const { source, uv } of draws) {
    assert.deepEqual(uv.slice(4, 7), [0, 1, 0]);
    assert.match(
      source,
      /textureSample\(mapTexture, mapSampler, vec2f\(0\.0, 1\.0\) \+ input\.uv \* vec2f\(1\.0, -1\.0\)\)/
    );
  }
});

test('DS09 light from where the eye is raises no negative number to a power', async t => {
  const { scene, camera } = view(
    new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({})),
    createDirectionalLight3D({})
  );
  const gpu = gpuRecorder(t),
    renderer = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, shadows: false });
  assert.equal(renderer.render(scene, camera), true);
  renderer.dispose();
  const { source } = gpu.draws[0];
  // Two unit vectors can have a dot product of just over one, and pow() of a negative base is no number.
  assert.match(source, /let vh = clamp\(dot\(s\.view, h\), 0\.0, 1\.0\);/);
  assert.doesNotMatch(source, /pow\(1\.0 - max\(/);
});

test('DS10 particles left in the world take neither the place nor the turn of their emitter', async t => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    upright = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (const space of ['world', 'local']) {
    const smoke = new GpuParticles3D({ count: 2, space }),
      shell = createStandardMaterial3D({ side: 'front' });
    shell.shader = smoke.material.shader;
    smoke.geometry = createBoxGeometry3D({});
    smoke.material = shell;
    smoke.setPosition(1, 2, 0);
    smoke.setScale(1, 1, -1);
    smoke.setRotation(0, 2, 0);
    smoke.update(0.1);
    smoke.updateWorldMatrix();
    for (const [backend, [draw]] of Object.entries(await drawn(t, smoke))) {
      const kept = space === 'world';
      assert.deepEqual(draw.model, kept ? identity : Array.from(smoke.matrixWorld), backend);
      if (kept)
        assert.deepEqual(
          draw.normals.map(value => value + 0),
          upright,
          backend
        );
      assert.deepEqual(faces(draw), { ...KEPT, front: kept ? 'ccw' : 'cw' }, backend + ', ' + space);
    }
  }
});

test('DS11 a shape of its own that an emitter leaves in the world does not follow it, and a sprite is as it was', async t => {
  const upright = [2, 0, 0, 0, 2, 0, 0, 0, 2];
  /** The rows a particle is drawn by: the matrix of the emitter times that of the particle. */
  const stands = smoke => {
    const [a, b] = [smoke.matrixWorld, smoke.instanceMatrices];
    return [0, 1, 2].flatMap(column =>
      [0, 1, 2].map(row => [0, 1, 2].reduce((sum, k) => sum + a[k * 4 + row] * b[column * 4 + k], 0))
    );
  };
  for (const [scale, angle] of [
    [UPRIGHT, 0],
    [UPRIGHT, 2],
    [[1, 1, -1], 0.5],
    [[1, 3, 0.5], 1]
  ])
    for (const shaped of [true, false]) {
      const smoke = new ParticleEmitter3D({ capacity: 2, rate: 0, speed: 0, lifetime: 100, startSize: 2 });
      if (shaped) {
        smoke.geometry = createBoxGeometry3D({});
        smoke.material = createStandardMaterial3D({ side: 'front' });
      }
      smoke.setPosition(1, 2, 0);
      smoke.setScale(...scale);
      smoke.setRotation(0, angle, 0);
      smoke.burst(1);
      smoke.update(0.1);
      const name = [shaped ? 'shape' : 'sprite', scale, angle].join(' ');
      if (shaped) stands(smoke).forEach((value, i) => assert.ok(Math.abs(value - upright[i]) < 1e-5, name + ', ' + i));
      else {
        const size = Math.fround(2 / Math.max(...scale.map(Math.abs)));
        assert.deepEqual(
          [0, 5, 10].map(k => Math.abs(smoke.instanceMatrices[k] - size) < 1e-6),
          [true, true, true],
          name
        );
        assert.deepEqual(
          [1, 2, 4, 6, 8, 9].map(k => smoke.instanceMatrices[k]),
          [0, 0, 0, 0, 0, 0],
          name
        );
        continue;
      }
      for (const [backend, [draw]] of Object.entries(await drawn(t, smoke)))
        assert.deepEqual([draw.cull, draw.front, draw.discards], ['back', 'ccw', ''], backend + ', ' + name);
    }
});
