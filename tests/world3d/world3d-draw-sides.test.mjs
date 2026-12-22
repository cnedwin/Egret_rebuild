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
  Object3D,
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
  createSpriteMaterial3D,
  createStandardMaterial3D,
  createUnlitMaterial3D,
  mat4Compose,
  mat4Multiply
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

const UPRIGHT = [1, 1, 1],
  MIRROR = [-1, 1, 1],
  // No thickness, as a card may be scaled: it shows, and mirrors nothing.
  FLAT = [1, 1, 0],
  HIDDEN = [0, 0, 0],
  TURN = [0, 0, 0, 1],
  // Turns that leave rounding of either sign where the determinant of a flat part should be 0.
  TURNS = [0, 1, 2, 3, 4, 5].map(k => {
    const axis = [1, 0.4 * k - 1, 0.7],
      half = 0.2 + 0.23 * k,
      length = Math.hypot(...axis);
    return [...axis.map(value => (value / length) * Math.sin(half)), Math.cos(half)];
  });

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
      turned: state.program.values.uLines < 0,
      face: state.program.values.uLines,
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
          turned: floats[27] < 0,
          face: floats[27],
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

/** A box that `bones` bones hold, all its vertices by the first, which rests turned or mirrored where it is told to. */
function rigged(geometry, material, bones = 1, { turn = TURN, scale = UPRIGHT } = {}) {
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
  held[0].setQuaternion(...turn).setScale(...scale);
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
  await expect(group(front, MIRROR).setScale(...MIRROR), KEPT);
  await expect(group(front, UPRIGHT, UPRIGHT).setScale(...MIRROR), { ...KEPT, front: 'cw', turned: true });
  await expect(group(front, UPRIGHT, HIDDEN), KEPT);
  await expect(group(front, MIRROR, HIDDEN), { ...KEPT, front: 'cw', turned: true });
  // A flat instance shows the side a flat mesh shows, whatever stands beside it.
  await expect(group(front, UPRIGHT, FLAT), KEPT);
  await expect(group(front, FLAT, MIRROR), { ...KEPT, cull: 'none', discards: 'far' });
  await expect(group(front, FLAT, FLAT).setScale(...MIRROR), { ...KEPT, front: 'cw', turned: true });
  await expect(group(front, MIRROR, MIRROR).setScale(...FLAT), KEPT);
  await expect(group(front, UPRIGHT, MIRROR).setScale(...FLAT), KEPT);
  // Whichever way it is flat, and also where turns before and after the flat scale leave rounding in place of 0.
  for (const flat of [FLAT, [0, 1, 1], [1, 0, 1]]) {
    await expect(group(front, UPRIGHT, flat), KEPT);
    await expect(group(front, flat, MIRROR), { ...KEPT, cull: 'none', discards: 'far' });
    for (const turn of TURNS) {
      const beside = [UPRIGHT, MIRROR].map(scale => group(front, UPRIGHT, scale)),
        matrix = scale => mat4Compose(new Float32Array(16), [0, 0, 0], turn, scale),
        pressed = mat4Multiply(new Float32Array(16), matrix(flat), matrix(UPRIGHT));
      for (const mesh of beside) mesh.setMatrixAt(0, mat4Multiply(new Float32Array(16), matrix(UPRIGHT), pressed));
      await expect(beside[0], KEPT);
      await expect(beside[1], { ...KEPT, cull: 'none', discards: 'far' });
    }
  }
  // A long thin part is not flat.
  await expect(group(front, [-20, 0.02, 0.02], [-1, 1, 1e-3]), { ...KEPT, front: 'cw', turned: true });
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
  // Files have bones that rest turned, so the bind pose leaves rounding where a flat scale should leave 0.
  for (const turn of TURNS)
    for (const [name, first, second, above, wanted] of [
      ['a flat bone', FLAT, UPRIGHT, UPRIGHT, KEPT],
      ['a flat bone beside a mirrored one', FLAT, MIRROR, UPRIGHT, some],
      ['a figure pressed flat', UPRIGHT, UPRIGHT, FLAT, KEPT],
      ['a figure pressed flat with a mirrored bone', UPRIGHT, MIRROR, FLAT, KEPT]
    ]) {
      const { mesh, bones } = rigged(createBoxGeometry3D({}), material, 2, { turn }),
        holder = new Object3D();
      bones[0].setScale(...first);
      bones[1].setScale(...second);
      holder.addChild(mesh.setQuaternion(...turn));
      holder.setScale(...above);
      await expect(name + ' that rests turned ' + turn, holder, wanted);
    }
  // A bone that rests mirrored and stands as it rests mirrors nothing.
  await expect('a bone at a mirrored rest', rigged(createBoxGeometry3D({}), material, 1, { scale: MIRROR }).mesh, KEPT);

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
  /** Two members of a crowd posed from a table that is baked from a clip of the scale of the first bone. */
  const members = (scales, values, turn) => {
    const { mesh: body } = rigged(createBoxGeometry3D({}), material, 2, { turn }),
      clip = createAnimationClip3D({
        name: 'grow',
        tracks: [{ targetName: 'bone0', path: 'scale', times: [0, 1], values: values.flat(), interpolation: 'step' }]
      }),
      crowd = createSkinnedInstancedMesh3D(
        body.geometry,
        material,
        bakeAnimationTexture3D(body, body, [clip], { fps: 2 }),
        2
      );
    scales.forEach((scale, i) => crowd.setTransformAt(i, [i, 0, 0], turn ?? TURN, scale));
    return crowd;
  };
  // The table answers for all its frames, whichever is shown.
  await expect('a bone that mirrors later', members([UPRIGHT, UPRIGHT], [UPRIGHT, MIRROR]), some);
  for (const turn of TURNS) {
    await expect('a flat baked bone, ' + turn, members([UPRIGHT, UPRIGHT], [FLAT, FLAT], turn), KEPT);
    await expect('a flat member, ' + turn, members([FLAT, UPRIGHT], [UPRIGHT, UPRIGHT], turn), KEPT);
    await expect('a flat member and a mirrored one, ' + turn, members([FLAT, MIRROR], [UPRIGHT, UPRIGHT], turn), some);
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
  /** The nodes of one renderer: a frame of another would have worked out their matrices already. */
  const stage = () => {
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
    const nodes = [some, all, skin.mesh, turned.mesh, holding.mesh, flat];
    // Bones that rest turned, pressed flat, on their own and in a crowd.
    for (const turn of TURNS) {
      const card = rigged(createBoxGeometry3D({}), material, 1, { turn }),
        clip = createAnimationClip3D({
          name: 'rest',
          tracks: [{ targetName: 'bone0', path: 'position', times: [0, 1], values: [0, 0, 0, 0, 0, 0] }]
        }),
        crowd = createSkinnedInstancedMesh3D(
          card.mesh.geometry,
          createUnlitMaterial3D({}),
          bakeAnimationTexture3D(card.mesh, card.mesh, [clip], { fps: 2 }),
          1
        );
      card.bones[0].setScale(...FLAT);
      crowd.setTransformAt(0, [0, 0, 0], turn, FLAT);
      nodes.push(card.mesh, crowd);
    }
    const smoke = new GpuParticles3D({ count: 2, space: 'world' });
    smoke.material.side = 'front';
    smoke.setScale(1, 1, -1);
    smoke.update(0.1);
    nodes.push(smoke);
    // Emitters with a solid shape, one of them mirrored, before their first particle.
    const emitter = (space, scale, startSize = 0.3) => {
      const sparks = new ParticleEmitter3D({ capacity: 2, rate: 0, speed: 0, lifetime: 100, space, startSize });
      sparks.geometry = geometry;
      sparks.material = createStandardMaterial3D({ side: 'front' });
      nodes.push(sparks.setScale(...scale));
      return sparks;
    };
    const emitters = [UPRIGHT, MIRROR].flatMap(scale => ['world', 'local'].map(space => emitter(space, scale)));
    // Two whose particles start without a size, one of them while it holds the first.
    emitters.push(emitter('world', MIRROR, 0), emitter('world', MIRROR, 0));
    emitters.at(-1).burst(1);
    emitters.at(-1).update(0);
    const begin = () => {
      for (const sparks of emitters.slice(0, -1)) {
        sparks.burst(1);
        sparks.update(0);
      }
    };
    return { nodes, begin, ...view(...nodes) };
  };
  const gl = glRecorder(),
    gpu = gpuRecorder(t),
    first = createWebGL2Renderer3D({ canvas: gl.canvas, shadows: false }),
    second = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, shadows: false });
  // The nodes stand where they will be drawn, but no frame has worked out their matrices yet.
  const one = stage();
  await first.preparePrograms(one.nodes.map(mesh => ({ mesh, material: mesh.material })));
  const ready = gl.linked.length;
  assert.ok(ready > 0);
  one.begin();
  assert.equal(first.render(one.scene, one.camera), true);
  assert.equal(gl.linked.length, ready);
  assert.equal(gl.draws.length, one.nodes.length);
  assert.deepEqual(new Set(gl.draws.map(draw => draw.discards)), new Set(['', 'far']));
  first.dispose();
  const other = stage();
  assert.equal(await second.preparePipelines(other.scene, other.camera), true);
  other.begin();
  assert.equal(second.render(other.scene, other.camera), true);
  assert.deepEqual(gpu.made, []);
  assert.equal(gpu.draws.length, other.nodes.length);
  assert.deepEqual(new Set(gpu.draws.map(draw => draw.label)), new Set(gpu.prepared));
  assert.ok(gpu.draws.some(draw => draw.discards === 'far') && gpu.draws.some(draw => draw.turned));
  second.dispose();
  // Sprites take only the size of their place, also where a scene draws them with a material that has one side.
  {
    const sprites = new ParticleEmitter3D({ capacity: 2, rate: 0, speed: 0, lifetime: 100, space: 'world' }),
      { scene, camera } = view(sprites.setScale(...MIRROR)),
      alone = gpuRecorder(t),
      renderer = await createWebGPURenderer3D({ canvas: alone.canvas, device: alone.device, shadows: false });
    scene.overrideMaterial = createUnlitMaterial3D({});
    assert.equal(await renderer.preparePipelines(scene, camera), true);
    sprites.burst(1);
    sprites.update(0);
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual([alone.made, alone.draws.map(draw => draw.label)], [[], alone.prepared]);
    renderer.dispose();
  }
  // Each on its own, where no pipeline of another serves it.
  for (let i = 0; i < other.nodes.length; i++) {
    const { nodes, begin } = stage(),
      { scene, camera } = view(nodes[i]),
      alone = gpuRecorder(t),
      renderer = await createWebGPURenderer3D({ canvas: alone.canvas, device: alone.device, shadows: false });
    assert.equal(await renderer.preparePipelines(scene, camera), true);
    begin();
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(
      [alone.made, alone.draws.map(draw => draw.label)],
      [[], alone.prepared],
      'node ' + i + ' of ' + nodes.length
    );
    renderer.dispose();
  }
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
  // The shaders tell lines, which have one side, from triangles.
  assert.deepEqual([first.face, solid.face, again.face], [2, 1, 2]);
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
  assert.deepEqual([webgpu[0].lines, webgpu[0].face, webgpu[0].instances, webgpu[0].count], [true, 2, 2, first.count]);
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
  for (const [name, wgsl, wgslNormal, wanted, wgslVertex] of [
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
      [fragment('/* mapTexture */ return color; // mapTexture\n')],
      [normal('return normal;')],
      { Fragment: false, Normal: false }
    ],
    [
      'a longer name',
      [fragment('let mapTextureless = uv; return vec4f(mapTextureless, 0.0, 1.0);')],
      [normal('return normal;')],
      { Fragment: false, Normal: false }
    ],
    [
      'a variable named like a helper of the other hook',
      [fragment('let height = worldPosition.y; return vec4f(uv, height, 1.0);')],
      [peek, through, normal('return normal * height(uv);')],
      { Fragment: false, Normal: true }
    ],
    [
      'a parameter named like one',
      ['fn tint(height: f32) -> vec4f { return vec4f(height); }', fragment('return tint(uv.y);')],
      [peek, through, normal('return normal * height (uv);')],
      { Fragment: false, Normal: true }
    ],
    [
      'a remark in a remark',
      [fragment('/* once /* at first */ mapTexture */ return color;')],
      [normal('/*/ mapTexture */ return normal;')],
      { Fragment: false, Normal: false }
    ],
    [
      'an old hook kept in a remark',
      [peek, fragment('return color * peek(uv);'), '/* /* first */ fn customFragment() { return color; } */'],
      [normal('return normal;')],
      { Fragment: true, Normal: false }
    ],
    [
      'remarks inside and beside names',
      [peek.replace('fn peek', 'fn/* a look */peek'), fragment('return color * peek/* here */(uv);')],
      [normal('return normal; // peek(uv)\n')],
      { Fragment: true, Normal: false }
    ],
    [
      'blanks that only WGSL has',
      [peek.replace('fn peek', 'fn\u0085peek'), fragment('return color * peek\u200e(uv);')],
      [normal('return normal;')],
      { Fragment: true, Normal: false }
    ],
    [
      'attributes named like a helper',
      [
        peek.replace('peek', 'align'),
        'struct Card { @align(16) a: f32, @ align(16) b: f32 }',
        fragment('return color;')
      ],
      ['struct Sheet { @align(16) a: f32 }', normal('return normal * align(uv);')],
      { Fragment: false, Normal: true }
    ],
    [
      'names that differ in a combining mark',
      [
        peek.replace('peek', '\u0915\u093f'),
        'fn \u0915\u0940(at: vec2f) -> f32 { return at.y; }',
        fragment('return color * \u0915\u093f(uv);')
      ],
      [normal('return normal * \u0915\u0940(uv);')],
      { Fragment: true, Normal: false }
    ],
    [
      'a helper beside the vertex hook',
      [fragment('return color * height(uv);')],
      [normal('return normal;')],
      { Fragment: true, Normal: false },
      [
        peek,
        through,
        'fn customVertex(worldPosition: vec3f, localPosition: vec3f, normal: vec3f, uv: vec2f, color: vec4f) -> vec3f' +
          ' { return worldPosition; }'
      ]
    ]
  ]) {
    const hooked = createStandardMaterial3D({ map: target.texture });
    hooked.shader = createCustomShader3D({
      key: name.replaceAll(' ', '-'),
      wgsl: wgsl.join('\n'),
      wgslNormal: wgslNormal.join('\n'),
      ...(wgslVertex === undefined ? {} : { wgslVertex: wgslVertex.join('\n') })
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
      assert.deepEqual(faces(draw), { ...KEPT, front: kept ? 'ccw' : 'cw', turned: !kept }, backend + ', ' + space);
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

test('DS12 a flat place undoes nothing for the shape an emitter leaves in the world', () => {
  const solid = () => createStandardMaterial3D({ side: 'front' });
  for (const [press, material, upright] of [
    [0, solid(), false],
    [Math.cos(Math.PI / 2), solid(), false],
    [1e-4, solid(), true],
    [1e-2, solid(), true],
    // One shape in a list stands upright as it does alone.
    [0.5, [createSpriteMaterial3D(), solid()], true],
    [0.5, [solid(), solid()], true],
    [0.5, createSpriteMaterial3D(), false]
  ])
    for (const turn of TURNS) {
      const above = new Object3D(),
        lid = new Object3D(),
        sparks = new ParticleEmitter3D({ capacity: 1, rate: 0, speed: 0, lifetime: 100, startSize: 2 });
      sparks.geometry = createBoxGeometry3D({});
      sparks.material = material;
      above.setQuaternion(...turn).addChild(lid.setScale(1, press, 1));
      lid.addChild(sparks.setQuaternion(...turn));
      sparks.burst(1);
      sparks.update(0.1);
      const name = [press, turn, upright].join(' '),
        [a, b] = [sparks.matrixWorld, sparks.instanceMatrices],
        shown = [0, 1, 2].flatMap(column =>
          [0, 1, 2].map(row => [0, 1, 2].reduce((sum, k) => sum + a[k * 4 + row] * b[column * 4 + k], 0))
        );
      if (upright)
        shown.forEach((value, i) =>
          assert.ok(Math.abs(value - (i % 4 ? 0 : 2)) < 0.01, name + ', ' + i + ': ' + value)
        );
      // No side of it is longer than the particle is large.
      else for (const column of [0, 3, 6]) assert.ok(Math.hypot(...shown.slice(column, column + 3)) < 2.001, name);
    }
});

test('DS13 the vertex stage of a plain mesh calls no built-in function for its sides, whose name a hook may take', async t => {
  for (const make of [createUnlitMaterial3D, createStandardMaterial3D])
    for (const side of ['front', 'double']) {
      const [{ source }] = (await drawn(t, new Mesh3D(createBoxGeometry3D({}), make({ side })))).webgpu,
        vertex = source.slice(source.indexOf('@vertex'), source.indexOf('@fragment'));
      assert.match(vertex, /var turn = face;/);
      assert.doesNotMatch(vertex, /\b(?:select|sign|abs|cross|determinant)\s*\(/);
    }
});

test('DS14 a plain mesh pressed flat in a turned hierarchy keeps one front face, its light and its prepared pipeline', async t => {
  for (const scale of [UPRIGHT, MIRROR]) {
    for (const turn of TURNS) {
      const root = new Object3D().setScale(...scale);
      const parent = root.addChild(new Object3D().setScale(...FLAT).setQuaternion(...turn));
      const mesh = parent.addChild(new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({})));
      mesh.setQuaternion(...TURNS[1]);
      const { scene, camera } = view(root),
        gpu = gpuRecorder(t),
        renderer = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, shadows: false });
      assert.equal(await renderer.preparePipelines(scene, camera), true);
      assert.equal(renderer.render(scene, camera), true);
      assert.deepEqual(gpu.made, [], 'a flat mesh needs no other pipeline');
      renderer.dispose();
      const flat = await drawn(t, root);
      for (const [backend, [draw]] of Object.entries(flat)) {
        assert.deepEqual(faces(draw), KEPT, backend);
        // This plane has unit area. Inverting a residual determinant would give an enormous normal.
        const area = Math.hypot(...draw.normals);
        assert.ok(Math.abs(area - 1) < 1e-5, backend + ', ' + area);
      }
      assert.equal(mesh.canInstance, false);
      // A thin but nonzero scale keeps the mirror of its ancestors, even inside the tolerance for a rounded plane.
      for (const thickness of [1e-6, 1e-8]) {
        parent.setScale(1, 1, thickness);
        for (const [backend, [draw]] of Object.entries(await drawn(t, root))) {
          assert.equal(draw.front, scale === MIRROR ? 'cw' : 'ccw', backend);
          // As the thickness tends to zero, a mirror reverses the cofactor normal, even when rounding
          // leaves a determinant of the opposite sign. Lighting must agree with the visible side.
          const plane = flat[backend][0].normals;
          const dot = draw.normals.reduce((sum, v, i) => sum + v * plane[i], 0);
          const alignment = dot / Math.hypot(...draw.normals) / Math.hypot(...plane);
          assert.ok(alignment * scale[0] > 0.99999, backend + ', ' + thickness + ', ' + alignment);
        }
      }
    }
  }
});
