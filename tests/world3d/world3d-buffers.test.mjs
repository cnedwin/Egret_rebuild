// SPDX-License-Identifier: Apache-2.0
// World3D buffers and geometry through the public entries: the instance bytes WebGPU writes, the range and the 16- or
// 32-bit format of the indices of geometries, loaded glTF primitives and batches, how block-compressed mip chains are
// written into WebGPU textures, and tangent frames on mirrored texture coordinates and under mirroring transforms. GL
// and GPU work runs on stand-in devices that record what they are asked; pixels need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Attribute3D,
  Bone3D,
  CubeTexture3D,
  Geometry3D,
  InstancedMesh3D,
  Mesh3D,
  Scene3D,
  Skeleton3D,
  Texture3D,
  World3DError,
  bakeAnimationTexture3D,
  createAnimationClip3D,
  createBatchedMesh3D,
  createBoxGeometry3D,
  createGeometry3D,
  createGeometryBuilder3D,
  createPerspectiveCamera3D,
  createPlaneGeometry3D,
  createSkinnedInstancedMesh3D,
  createSolidTexture3D,
  createStandardMaterial3D,
  createUnlitMaterial3D,
  loadGltf3D,
  mergeGeometries3D,
  transformGeometry3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

const code = value => error => error instanceof World3DError && error.code === value;

/**
 * A WebGPU device that records the buffers it makes and every write into them, the textures it makes and every write
 * into them, and the code of its shader modules. Everything else answers with a value that accepts any call.
 */
function gpuStandIn(t, features = []) {
  const property = Object.getOwnPropertyDescriptor(navigator, 'gpu');
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { getPreferredCanvasFormat: () => 'rgba8unorm' }
  });
  t.after(() => {
    if (property) Object.defineProperty(navigator, 'gpu', property);
    else delete navigator.gpu;
  });
  const buffers = [],
    bufferWrites = [],
    textures = [],
    textureWrites = [],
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
      createView: () => ({ texture: made }),
      destroy() {}
    };
    textures.push(made);
    return made;
  };
  const device = new Proxy(
    {
      lost: new Promise(() => {}),
      limits: new Proxy({ maxTextureDimension2D: 8192 }, { get: (target, name) => target[name] ?? 65536 }),
      features: new Set(features),
      queue: {
        writeBuffer: (buffer, offset, data, dataOffset, size) =>
          bufferWrites.push({ buffer, offset, data, dataOffset, size }),
        writeTexture: (destination, data, layout, size) => textureWrites.push({ destination, data, layout, size }),
        submit() {},
        copyExternalImageToTexture() {}
      },
      createTexture: texture,
      createShaderModule(descriptor) {
        modules.push(descriptor.code);
        return { code: descriptor.code };
      },
      createBindGroup: descriptor => ({ descriptor }),
      createRenderPipeline: descriptor => ({ descriptor }),
      createRenderPipelineAsync: descriptor => Promise.resolve({ descriptor }),
      createBuffer(descriptor) {
        const made = {
          size: descriptor.size,
          usage: descriptor.usage,
          destroy() {},
          mapAsync: async () => {},
          getMappedRange: () => new ArrayBuffer(descriptor.size),
          unmap() {}
        };
        buffers.push(made);
        return made;
      },
      createCommandEncoder: () =>
        new Proxy(
          { beginRenderPass: () => new Proxy({}, { get: () => () => undefined }), finish: () => ({}) },
          { get: (target, name) => target[name] ?? (() => {}) }
        ),
      destroy() {}
    },
    { get: (target, name) => (name in target ? target[name] : name === 'then' ? undefined : () => anything()) }
  );
  const current = texture({ size: [32, 16], format: 'rgba8unorm' });
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: () => current };
  return {
    canvas: { width: 32, height: 16, getContext: () => context },
    device,
    buffers,
    bufferWrites,
    textures,
    textureWrites,
    modules
  };
}

/** Bytes a recorded writeBuffer call wrote, and the memory it read them from. */
const written = ({ data, dataOffset = 0, size }) => {
  const unit = ArrayBuffer.isView(data) ? data.BYTES_PER_ELEMENT : 1,
    total = ArrayBuffer.isView(data) ? data.length : data.byteLength;
  return (size ?? total - dataOffset) * unit;
};
const memoryOf = data => (ArrayBuffer.isView(data) ? data.buffer : data);

/** A WebGL2 context that answers every call: constants are distinct numbers, and programs keep their shader sources. */
function glStandIn() {
  const constants = new Map();
  let serial = 0;
  const programs = [];
  const canvas = new EventTarget();
  const known = {
    drawingBufferWidth: 32,
    drawingBufferHeight: 16,
    canvas,
    getExtension: name => (name === 'EXT_color_buffer_float' ? {} : null),
    getParameter: parameter => (parameter === gl.MAX_TEXTURE_SIZE ? 4096 : parameter === gl.MAX_SAMPLES ? 8 : null),
    isContextLost: () => false,
    createShader: () => ({ serial: ++serial, source: '' }),
    shaderSource(shader, source) {
      shader.source = source;
    },
    createProgram() {
      const program = { serial: ++serial, shaders: [] };
      programs.push(program);
      return program;
    },
    attachShader(program, shader) {
      program.shaders.push(shader);
    },
    getProgramParameter: (_program, parameter) => (parameter === gl.ACTIVE_UNIFORMS ? 0 : true),
    getShaderParameter: () => true,
    getUniformBlockIndex: () => gl.INVALID_INDEX,
    getUniformLocation: (_program, name) => ({ name }),
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getError: () => 0,
    getInternalformatParameter: () => Int32Array.from([4]),
    checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE
  };
  const gl = new Proxy(known, {
    get(target, name) {
      if (name in target) return target[name];
      if (typeof name !== 'string') return undefined;
      if (/^[A-Z][A-Z0-9_]*$/.test(name)) {
        if (!constants.has(name)) constants.set(name, 0x10000 + constants.size);
        return constants.get(name);
      }
      return () => ({ serial: ++serial });
    }
  });
  canvas.getContext = () => gl;
  return { canvas, programs };
}

/** A camera at +Z looking at the origin, in a scene holding `objects`. */
function view(...objects) {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 0, 8).lookAt(0, 0, 0);
  scene.addChild(camera);
  for (const object of objects) scene.addChild(object);
  return { scene, camera };
}

test('WB01 WebGPU writes the instances a mesh draws, into a buffer sized for every instance it can hold', async t => {
  const { canvas, device, buffers, bufferWrites } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const geometry = createBoxGeometry3D({});
  const material = createUnlitMaterial3D({});
  const mesh = new InstancedMesh3D(geometry, material, 64);
  mesh.count = 3;
  for (let i = 0; i < 3; i++) mesh.setTransformAt(i, [i - 1, 0, 0]);
  const { scene, camera } = view(mesh);
  /** The writes of one stream since `from`, as [buffer, offset, bytes]. */
  const writesOf = (stream, from) =>
    bufferWrites
      .slice(from)
      .filter(write => memoryOf(write.data) === stream.buffer)
      .map(write => [write.buffer, write.offset, written(write)]);
  try {
    let mark = bufferWrites.length;
    assert.equal(renderer.render(scene, camera), true);
    const first = writesOf(mesh.instanceMatrices, mark);
    assert.equal(first.length, 1, 'one write of the matrices');
    const [matrices] = first[0];
    assert.deepEqual(first[0].slice(1), [0, 3 * 64], 'three matrices, not the 64 the mesh can hold');
    assert.equal(matrices.size, 64 * 64, 'the buffer holds every instance the mesh can hold');
    // More instances drawn from the same data: the rest of them is written, into the same buffer.
    mesh.count = 5;
    mark = bufferWrites.length;
    const made = buffers.length;
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(writesOf(mesh.instanceMatrices, mark), [[matrices, 3 * 64, 2 * 64]]);
    // Fewer instances drawn from data already written: nothing is written.
    mesh.count = 2;
    mark = bufferWrites.length;
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(writesOf(mesh.instanceMatrices, mark), []);
    // A changed matrix writes its own row.
    mesh.setTransformAt(0, [0, 1, 0]);
    mark = bufferWrites.length;
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(writesOf(mesh.instanceMatrices, mark), [[matrices, 0, 64]]);
    assert.ok(
      buffers.slice(made).every(buffer => buffer !== matrices),
      'the matrix buffer is not made again while the mesh keeps its capacity'
    );
    // Colours join the matrices in one record an instance, 64 bytes of matrix and 16 of colour, so that a draw reads
    // one instance buffer. That buffer also holds every instance, and the instances drawn are packed and written.
    mesh.setColorAt(1, 1, 0, 0);
    /** The one write of the instance records since `from`, and the floats of the instances it wrote. */
    const recordsSince = (from, offset = 0, size = 160) => {
      const records = bufferWrites.slice(from).filter(write => (write.buffer.usage & 32) !== 0);
      assert.equal(records.length, 1, 'one write of the records');
      const [record] = records;
      assert.equal(written(record), size);
      assert.equal(record.offset, offset);
      return { buffer: record.buffer, floats: new Float32Array(record.data, record.dataOffset, size / 4).slice() };
    };
    mark = bufferWrites.length;
    assert.equal(renderer.render(scene, camera), true);
    const interleaved = recordsSince(mark);
    assert.equal(interleaved.buffer.size, 64 * 80);
    assert.deepEqual(writesOf(mesh.instanceMatrices, mark), []);
    assert.deepEqual([...interleaved.floats.subarray(12, 15)], [0, 1, 0], 'instance 0 moved up');
    assert.deepEqual([...interleaved.floats.subarray(16, 19)], [1, 1, 1], 'instance 0 keeps the colour it was given');
    assert.deepEqual([...interleaved.floats.subarray(36, 39)], [1, 0, 0], 'instance 1 is red');
    // A changed colour packs the colours alone: a matrix edited in place without a new revision is not read.
    mesh.instanceMatrices[12] = 7;
    mesh.setColorAt(0, 0, 0, 1);
    mark = bufferWrites.length;
    assert.equal(renderer.render(scene, camera), true);
    const recolored = recordsSince(mark, 64, 12);
    assert.equal(recolored.buffer, interleaved.buffer);
    assert.deepEqual([...recolored.floats], [0, 0, 1]);
    // A narrow setter changes only its field. Publish a direct array edit with instanceVersion.
    mesh.setTransformAt(1, [3, 0, 0]);
    mark = bufferWrites.length;
    assert.equal(renderer.render(scene, camera), true);
    assert.equal(recordsSince(mark, 80, 64).floats[12], 3);
    mesh.instanceVersion++;
    mark = bufferWrites.length;
    assert.equal(renderer.render(scene, camera), true);
    const moved = recordsSince(mark);
    assert.deepEqual([moved.floats[12], moved.floats[20 + 12]], [7, 3]);
    assert.deepEqual([...moved.floats.subarray(36, 39)], [1, 0, 0]);
  } finally {
    renderer.dispose();
    geometry.dispose();
    material.dispose();
  }
});

test('WB02 every index names a vertex, 16-bit indices never hold the restart value and plain lists take the format the vertex count needs', () => {
  const positions = count => new Attribute3D(new Float32Array(count * 3), 3);
  // Without positions there is no vertex to name.
  assert.throws(() => new Geometry3D().setIndex([0, 1, 2]), code('WORLD3D_INPUT_INVALID'));
  assert.throws(() => new Geometry3D().setIndex(new Uint32Array([0])), code('WORLD3D_INPUT_INVALID'));
  assert.equal(new Geometry3D().setIndex([]).index.count, 0, 'an empty index names none');
  const small = new Geometry3D().setAttribute('position', positions(3));
  assert.throws(() => small.setIndex([0, 1, 3]), code('WORLD3D_INPUT_INVALID'));
  assert.throws(() => small.setIndex([0, 1, -1]), code('WORLD3D_INPUT_INVALID'));
  assert.throws(() => small.setIndex(new Float32Array([0, 1, 1.5])), code('WORLD3D_INPUT_INVALID'));
  assert.ok(small.setIndex([0, 1, 2]).index.data instanceof Uint16Array);
  // Other integer arrays are copied into the format the vertex count needs.
  const bytes = new Uint8Array([0, 1, 2]);
  small.setIndex(bytes);
  assert.ok(small.index.data instanceof Uint16Array);
  assert.deepEqual([...small.index.data], [0, 1, 2]);
  // A caller's 16- or 32-bit array is kept as it is.
  const wide = new Uint32Array([2, 1, 0]);
  assert.equal(small.setIndex(wide).index.data, wide);
  // A value too large for 16 bits is out of range, not wrapped onto a vertex that exists.
  const medium = new Geometry3D().setAttribute('position', positions(5000));
  assert.throws(() => medium.setIndex([0, 1, 70000]), code('WORLD3D_INPUT_INVALID'));
  const large = new Geometry3D().setAttribute('position', positions(70000));
  assert.ok(large.setIndex([0, 1, 69999]).index.data instanceof Uint32Array);
  // 0xFFFF in a 16-bit index is the value at which WebGL2 and WebGPU strips restart a primitive, not a vertex.
  assert.throws(() => large.setIndex(new Uint16Array([0, 1, 65535])), {
    code: 'WORLD3D_INPUT_INVALID',
    message: /restart/
  });
  assert.ok(large.setIndex(new Uint16Array([0, 1, 65534])).index.data instanceof Uint16Array);
  assert.deepEqual([...large.setIndex(new Uint32Array([0, 1, 65535])).index.data], [0, 1, 65535]);
  // Geometry made from plain lists and merged geometry choose the same way.
  const many = Array.from({ length: 70000 * 3 }, (_, i) => i % 5);
  assert.ok(createGeometry3D({ positions: many, indices: [0, 1, 65535] }).index.data instanceof Uint32Array);
  assert.ok(createGeometry3D({ positions: many.slice(0, 9), indices: [0, 1, 2] }).index.data instanceof Uint16Array);
  const half = () => createGeometry3D({ positions: many.slice(0, 40000 * 3), indices: [0, 1, 39999] });
  const merged = mergeGeometries3D([half(), half()]);
  assert.ok(merged.index.data instanceof Uint32Array);
  assert.deepEqual([...merged.index.data], [0, 1, 39999, 40000, 40001, 79999]);
});

test('WB03 a batch indexes its merged vertices in 16 bits until they need 32', () => {
  const material = createUnlitMaterial3D({});
  const box = createBoxGeometry3D({});
  const batch = createBatchedMesh3D(material);
  try {
    batch.addGeometry(box);
    batch.addGeometry(box, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0, 0, 1]);
    batch.flush();
    const index = batch.geometry.index.data;
    assert.ok(index instanceof Uint16Array, 'two boxes are indexed in 16 bits');
    assert.equal(index.length, box.index.count * 2);
    assert.equal(Math.max(...index), box.vertexCount * 2 - 1);
    // Past 65535 merged vertices the indices of later items need 32 bits.
    const count = 40000,
      dense = createGeometry3D({
        positions: Array.from({ length: count * 3 }, (_, i) => (i % 3 === 2 ? 0 : Math.floor(i / 3) % 7)),
        indices: [0, 1, count - 1]
      });
    batch.addGeometry(dense);
    batch.addGeometry(dense);
    batch.flush();
    const wide = batch.geometry.index.data;
    assert.ok(wide instanceof Uint32Array);
    assert.deepEqual(
      [...wide.subarray(wide.length - 6)],
      [
        box.vertexCount * 2,
        box.vertexCount * 2 + 1,
        box.vertexCount * 2 + count - 1,
        box.vertexCount * 2 + count,
        box.vertexCount * 2 + count + 1,
        box.vertexCount * 2 + 2 * count - 1
      ]
    );
    dense.dispose();
  } finally {
    batch.dispose();
    box.dispose();
    material.dispose();
  }
});

test('WB11 a batch with a damaged value is refused in every frame, and whole again once it is mended', () => {
  const material = createUnlitMaterial3D({ vertexColors: true });
  const box = createBoxGeometry3D({});
  const batch = createBatchedMesh3D(material);
  try {
    const item = batch.addGeometry(box);
    batch.flush();
    batch.setColorAt(item, NaN, 1, 1);
    // Half of a batch, without its index, would be drawn as other triangles from the second frame on.
    for (let frame = 0; frame < 3; frame++) assert.throws(() => batch.beforeRender(), code('WORLD3D_INPUT_INVALID'));
    batch.setColorAt(item, 0.5, 1, 1);
    batch.beforeRender();
    assert.equal(batch.geometry.drawCount, box.index.count);
    assert.deepEqual([...batch.geometry.index.data], [...box.index.data]);
    assert.deepEqual([...batch.geometry.getAttribute('color').data.subarray(0, 3)], [0.5, 1, 1]);
    // Nothing has changed since, so the buffers stay as they are.
    const { index } = batch.geometry;
    batch.beforeRender();
    assert.equal(batch.geometry.index, index);
  } finally {
    batch.dispose();
    box.dispose();
    material.dispose();
  }
});

test('WB12 a batch that grows too large says so once, and the last one that fitted stays whole', () => {
  const material = createUnlitMaterial3D({});
  const box = createBoxGeometry3D({}),
    dense = createBoxGeometry3D({});
  const batch = createBatchedMesh3D(material);
  try {
    batch.addGeometry(box);
    batch.beforeRender();
    const { index } = batch.geometry,
      position = batch.geometry.getAttribute('position');
    // A shape can have 12582912 indices, and two of these have more together.
    dense.setIndex(new Uint16Array(6291459));
    const heavy = [batch.addGeometry(dense), batch.addGeometry(dense)];
    assert.throws(() => batch.beforeRender(), code('WORLD3D_BUDGET'));
    for (let frame = 0; frame < 2; frame++) batch.beforeRender();
    assert.equal(batch.geometry.index, index);
    assert.equal(batch.geometry.getAttribute('position'), position);
    assert.equal(batch.geometry.drawCount, box.index.count);
    for (const item of heavy) batch.deleteGeometry(item);
    batch.addGeometry(box);
    batch.beforeRender();
    assert.equal(batch.geometry.drawCount, 2 * box.index.count);
  } finally {
    batch.dispose();
    dense.dispose();
    box.dispose();
    material.dispose();
  }
});

/** A .glb holding one primitive of `vertexCount` positions, drawn with `indices` of a glTF component type. */
function primitiveGlb(vertexCount, indices, componentType, mode = 4) {
  const positions = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) positions[i * 3] = i % 7;
  const pad = length => Math.ceil(length / 4) * 4;
  const indexBytes = new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength);
  const bin = new Uint8Array(pad(positions.byteLength) + pad(indexBytes.length));
  bin.set(new Uint8Array(positions.buffer), 0);
  bin.set(indexBytes, pad(positions.byteLength));
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
      { buffer: 0, byteOffset: pad(positions.byteLength), byteLength: indexBytes.length }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3', min: [0, 0, 0], max: [6, 0, 0] },
      { bufferView: 1, componentType, count: indices.length, type: 'SCALAR' }
    ]
  };
  const text = new TextEncoder().encode(JSON.stringify(json)),
    jsonChunk = new Uint8Array(pad(text.length)).fill(0x20);
  jsonChunk.set(text);
  const out = new Uint8Array(12 + 8 + jsonChunk.length + 8 + bin.length),
    header = new DataView(out.buffer);
  header.setUint32(0, 0x46546c67, true);
  header.setUint32(4, 2, true);
  header.setUint32(8, out.length, true);
  header.setUint32(12, jsonChunk.length, true);
  header.setUint32(16, 0x4e4f534a, true);
  out.set(jsonChunk, 20);
  header.setUint32(20 + jsonChunk.length, bin.length, true);
  header.setUint32(24 + jsonChunk.length, 0x004e4942, true);
  out.set(bin, 28 + jsonChunk.length);
  return out;
}

test('WB04 a loaded glTF primitive of more than 65535 vertices is indexed in 32 bits, also when its file stored 16', async () => {
  const load = async (...args) => {
    const asset = await loadGltf3D(primitiveGlb(...args));
    const data = asset.geometries[0].index.data;
    asset.dispose();
    return data;
  };
  const UBYTE = 5121,
    USHORT = 5123,
    UINT = 5125;
  // 32-bit indices stay 32-bit; bytes of a small primitive take 16 bits.
  assert.ok((await load(4, new Uint32Array([0, 1, 2, 2, 1, 3]), UINT)) instanceof Uint32Array);
  const bytes = await load(4, new Uint8Array([0, 1, 2, 2, 1, 3]), UBYTE);
  assert.ok(bytes instanceof Uint16Array);
  assert.deepEqual([...bytes], [0, 1, 2, 2, 1, 3]);
  assert.ok((await load(4, new Uint16Array([0, 1, 2, 2, 1, 3]), USHORT)) instanceof Uint16Array);
  // 16-bit indices of a primitive with more vertices become 32-bit, so index 65535 names a vertex.
  const widened = await load(70000, new Uint16Array([0, 1, 65535]), USHORT);
  assert.ok(widened instanceof Uint32Array);
  assert.deepEqual([...widened], [0, 1, 65535]);
  // A strip rewritten as a list takes the same format.
  assert.ok((await load(70000, new Uint32Array([0, 1, 2, 69999]), UINT, 5)) instanceof Uint32Array);
  assert.ok((await load(4, new Uint32Array([0, 1, 2, 3]), UINT, 5)) instanceof Uint16Array);
  await assert.rejects(loadGltf3D(primitiveGlb(4, new Uint16Array([0, 1, 4]), USHORT)));
});

/** One level of `blocks` 4x4 blocks of `bytes` bytes, in a buffer of its own so that a read past it shows. */
const level = (blocks, bytes) => new Uint8Array(blocks * bytes).fill(blocks);

/**
 * Checks each write of a compressed level as WebGPU validates it: the copy covers whole blocks inside the level's
 * block-rounded extent, the rows step over the blocks the copy holds, and the data holds exactly the blocks written.
 */
function checkCompressedWrites(writes, made, levels, block) {
  for (const { destination, data, layout, size } of writes) {
    const mip = destination.mipLevel;
    const physical = [made.width, made.height].map(edge => Math.ceil(Math.max(1, edge >> mip) / 4) * 4);
    assert.equal(size[0] % 4, 0, 'copy width in whole blocks');
    assert.equal(size[1] % 4, 0, 'copy height in whole blocks');
    assert.ok(size[0] <= physical[0] && size[1] <= physical[1], 'copy inside the level, mip ' + mip);
    const columns = size[0] / 4,
      rows = size[1] / 4;
    assert.ok(layout.bytesPerRow >= columns * block);
    assert.ok(layout.rowsPerImage >= rows);
    const stored = levels[mip];
    assert.equal(data, stored.buffer);
    assert.equal(layout.offset, stored.byteOffset);
    assert.equal(layout.bytesPerRow * (rows - 1) + columns * block, stored.byteLength, 'the blocks of mip ' + mip);
  }
}

test('WB05 a compressed mip chain is whole and every level is written to WebGPU in the blocks it stores', async t => {
  // Levels past the 1x1 end of the chain are refused; the chain itself, down to 1x1, is accepted.
  const chain = count => Array.from({ length: count }, () => level(1, 8));
  assert.throws(
    () => new Texture3D({ width: 4, height: 4, format: 'bc1', levels: chain(4) }),
    code('WORLD3D_INPUT_INVALID')
  );
  new Texture3D({ width: 4, height: 4, format: 'bc1', levels: chain(3) }).dispose();
  assert.throws(
    () => new Texture3D({ width: 8, height: 8, format: 'bc1', levels: [level(4, 8), level(2, 8)] }),
    code('WORLD3D_INPUT_INVALID')
  );
  const { canvas, device, textures, textureWrites } = gpuStandIn(t, ['texture-compression-bc']);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  // 8x8 down to 1x1: the 2x2 and 1x1 levels are still one whole block each.
  const aligned = [level(4, 8), level(1, 8), level(1, 8), level(1, 8)];
  // 18x10 down to 1x1: 5x3, 3x2, then single blocks. Stored in a 20x12 texture whose third level is 5x3 texels, two
  // blocks wide, of which this chain stores one.
  const odd = [level(15, 16), level(6, 16), level(1, 16), level(1, 16), level(1, 16)];
  // An 18x18 cube, every face with the same chain.
  const faces = Array.from({ length: 6 }, () => [level(25, 8), level(9, 8), level(1, 8), level(1, 8), level(1, 8)]);
  const plain = new Texture3D({ width: 8, height: 8, format: 'bc1', levels: aligned });
  const padded = new Texture3D({ width: 18, height: 10, format: 'bc3', levels: odd });
  const cube = new CubeTexture3D(faces.map(levels => ({ width: 18, height: 18, format: 'bc1', levels })));
  const geometry = createBoxGeometry3D({});
  const materials = [plain, padded].map(map => createUnlitMaterial3D({ map }));
  const meshes = materials.map(material => new Mesh3D(geometry, material));
  meshes[1].setPosition(1.5, 0, 0);
  const { scene, camera } = view(...meshes);
  scene.background = cube;
  try {
    assert.equal(renderer.render(scene, camera), true);
    const of = made => textureWrites.filter(write => write.destination.texture === made);
    const summary = writes =>
      writes.map(({ destination, layout, size }) => [
        destination.mipLevel,
        layout.bytesPerRow,
        layout.rowsPerImage,
        size.slice(0, 2)
      ]);
    const first = textures.find(made => made.format === 'bc1-rgba-unorm-srgb' && made.descriptor.size.length === 2);
    assert.deepEqual(first.descriptor.size, [8, 8]);
    assert.equal(first.descriptor.mipLevelCount, 4);
    assert.deepEqual(summary(of(first)), [
      [0, 16, 2, [8, 8]],
      [1, 8, 1, [4, 4]],
      [2, 8, 1, [4, 4]],
      [3, 8, 1, [4, 4]]
    ]);
    checkCompressedWrites(of(first), first, aligned, 8);
    const second = textures.find(made => made.format === 'bc3-rgba-unorm-srgb');
    assert.deepEqual(second.descriptor.size, [20, 12], 'the base is rounded up to whole blocks');
    assert.equal(second.descriptor.mipLevelCount, 5);
    assert.deepEqual(summary(of(second)), [
      [0, 80, 3, [20, 12]],
      [1, 48, 2, [12, 8]],
      [2, 16, 1, [4, 4]],
      [3, 16, 1, [4, 4]],
      [4, 16, 1, [4, 4]]
    ]);
    checkCompressedWrites(of(second), second, odd, 16);
    const sides = textures.find(made => made.format === 'bc1-rgba-unorm-srgb' && made.descriptor.size[2] === 6);
    assert.deepEqual(sides.descriptor.size, [20, 20, 6]);
    for (let face = 0; face < 6; face++) {
      const writes = of(sides).filter(write => write.destination.origin[2] === face);
      assert.deepEqual(summary(writes), [
        [0, 40, 5, [20, 20]],
        [1, 24, 3, [12, 12]],
        [2, 8, 1, [4, 4]],
        [3, 8, 1, [4, 4]],
        [4, 8, 1, [4, 4]]
      ]);
      checkCompressedWrites(writes, sides, faces[face], 8);
    }
  } finally {
    renderer.dispose();
    for (const material of materials) material.dispose();
    geometry.dispose();
    plain.dispose();
    padded.dispose();
    cube.dispose();
  }
});

/**
 * For every triangle with a usable texture mapping, each of its corners has a tangent along the triangle's own
 * direction of increasing u and the handedness of that triangle at the corner's normal.
 */
function checkTangentFrames(geometry) {
  const p = geometry.getAttribute('position').data,
    n = geometry.getAttribute('normal').data,
    uv = geometry.getAttribute('uv').data,
    tangent = geometry.getAttribute('tangent').data,
    index = geometry.index?.data,
    corners = index ? index.length : geometry.vertexCount;
  let checked = 0;
  for (let k = 0; k < corners; k += 3) {
    const [a, b, c] = [0, 1, 2].map(j => (index ? index[k + j] : k + j));
    const e1 = [0, 1, 2].map(i => p[b * 3 + i] - p[a * 3 + i]),
      e2 = [0, 1, 2].map(i => p[c * 3 + i] - p[a * 3 + i]);
    const du1 = uv[b * 2] - uv[a * 2],
      dv1 = uv[b * 2 + 1] - uv[a * 2 + 1],
      du2 = uv[c * 2] - uv[a * 2],
      dv2 = uv[c * 2 + 1] - uv[a * 2 + 1],
      det = du1 * dv2 - du2 * dv1;
    if (det === 0) continue;
    const T = [0, 1, 2].map(i => (e1[i] * dv2 - e2[i] * dv1) / det),
      B = [0, 1, 2].map(i => (e2[i] * du1 - e1[i] * du2) / det),
      length = Math.hypot(...T);
    for (const v of [a, b, c]) {
      const N = [n[v * 3], n[v * 3 + 1], n[v * 3 + 2]],
        cross = [N[1] * T[2] - N[2] * T[1], N[2] * T[0] - N[0] * T[2], N[0] * T[1] - N[1] * T[0]],
        handed = cross[0] * B[0] + cross[1] * B[1] + cross[2] * B[2] < 0 ? -1 : 1;
      const t = [tangent[v * 4], tangent[v * 4 + 1], tangent[v * 4 + 2]];
      assert.ok(
        (t[0] * T[0] + t[1] * T[1] + t[2] * T[2]) / length > 0.99,
        `tangent of vertex ${v} in triangle ${k / 3}`
      );
      assert.equal(tangent[v * 4 + 3], handed, `handedness of vertex ${v} in triangle ${k / 3}`);
      checked++;
    }
  }
  return checked;
}

test('WB06 tangents follow each side of a mirrored texture seam, splitting the vertices the two sides share', () => {
  // Two quads side by side facing +Z; u runs 0 to 1 toward the middle column from both sides, so the right quad is
  // the left one mirrored and the middle column is shared by both.
  //   3 --- 4 --- 5      u: 0     1     0
  //   |  /  |  /  |
  //   0 --- 1 --- 2
  const positions = [-1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 1, 0, 0, 1, 0, 1, 1, 0];
  const uvs = [0, 0, 1, 0, 0, 0, 0, 1, 1, 1, 0, 1];
  const indices = [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4];
  const geometry = createGeometry3D({ positions, uvs, indices });
  geometry.setAttribute(
    'color',
    new Attribute3D(
      Float32Array.from({ length: 24 }, (_, i) => i),
      4
    )
  );
  geometry.setMorphTargets([{ name: 'lift', position: Float32Array.from({ length: 18 }, (_, i) => i) }]);
  geometry.addGroup(0, 6, 0).addGroup(6, 6, 1);
  geometry.computeTangents();
  assert.equal(checkTangentFrames(geometry), 12);
  // The two middle vertices are copied for the mirrored side, with everything they carry; the triangles keep their
  // order and the groups their ranges.
  assert.equal(geometry.vertexCount, 8);
  const index = geometry.index.data;
  assert.ok(index instanceof Uint16Array);
  assert.deepEqual([...index.subarray(0, 6)], [0, 1, 4, 0, 4, 3]);
  const copies = [...index.subarray(6)].filter(v => v >= 6);
  assert.equal(new Set(copies).size, 2);
  const source = { 6: index[6] === 6 ? 1 : 4, 7: index[6] === 6 ? 4 : 1 };
  for (const copy of [6, 7]) {
    for (const [name, size] of [
      ['position', 3],
      ['normal', 3],
      ['uv', 2],
      ['color', 4]
    ]) {
      const data = geometry.getAttribute(name).data;
      assert.deepEqual(
        [...data.subarray(copy * size, copy * size + size)],
        [...data.subarray(source[copy] * size, source[copy] * size + size)],
        name + ' of the copy of vertex ' + source[copy]
      );
    }
    const delta = geometry.morphTargets[0].position;
    assert.deepEqual(
      [...delta.subarray(copy * 3, copy * 3 + 3)],
      [...delta.subarray(source[copy] * 3, source[copy] * 3 + 3)]
    );
  }
  assert.deepEqual(
    geometry.groups.map(group => [group.start, group.count]),
    [
      [0, 6],
      [6, 6]
    ]
  );
  // Without shared vertices nothing is split, and a consistent mapping keeps its vertices too.
  const loose = createGeometry3D({
    positions: [...indices].flatMap(v => positions.slice(v * 3, v * 3 + 3)),
    uvs: [...indices].flatMap(v => uvs.slice(v * 2, v * 2 + 2))
  });
  loose.computeTangents();
  assert.equal(loose.vertexCount, 12);
  assert.equal(checkTangentFrames(loose), 12);
  const box = createBoxGeometry3D({});
  const count = box.vertexCount;
  box.computeTangents();
  assert.equal(box.vertexCount, count);
  assert.equal(checkTangentFrames(box), box.index.count);
});

/** A quad facing +Z with `v` down and tangents that point the green up, as a glTF file has them. */
function quadOfFile() {
  const geometry = createPlaneGeometry3D({ width: 2, height: 2 }),
    uv = geometry.getAttribute('uv').data;
  for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i];
  geometry.computeTangents();
  turnHandedness(geometry);
  return geometry;
}
const turnHandedness = geometry => {
  const attribute = geometry.getAttribute('tangent');
  for (let i = 3; i < attribute.data.length; i += 4) attribute.data[i] *= -1;
  attribute.touch();
};
const handedness = geometry => {
  const tangent = geometry.getAttribute('tangent');
  return tangent && Array.from({ length: tangent.count }, (_, i) => tangent.data[i * 4 + 3]);
};

test('WB09 a crowd, drawn without the tangents of its geometry, turns the green of a normal map where they do', async t => {
  const normalMap = createSolidTexture3D(128, 128, 255, 255, { colorSpace: 'linear' }),
    material = createStandardMaterial3D({ normalMap }),
    geometry = quadOfFile(),
    count = geometry.vertexCount;
  geometry.setAttribute('joints', new Attribute3D(new Uint16Array(count * 4), 4));
  geometry.setAttribute(
    'weights',
    new Attribute3D(
      Float32Array.from({ length: count * 4 }, (_, i) => +(i % 4 === 0)),
      4
    )
  );
  const mesh = new Mesh3D(geometry, material),
    bone = new Bone3D();
  bone.name = 'bone';
  mesh.addChild(bone);
  mesh.bind(new Skeleton3D([bone]));
  const rest = createAnimationClip3D({
      name: 'rest',
      tracks: [{ targetName: 'bone', path: 'quaternion', times: [0, 1], values: [0, 0, 0, 1, 0, 0, 0, 1] }]
    }),
    table = bakeAnimationTexture3D(mesh, mesh, [rest], { fps: 2 }),
    crowd = createSkinnedInstancedMesh3D(geometry, material, table, 1);
  crowd.setTransformAt(0, [0, 0, 0]);
  const { scene, camera } = view(crowd),
    gpu = gpuStandIn(t),
    renderer = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, shadows: false });
  /** The signs the object of the crowd gives the red and the green. Objects are 256 bytes each, the crowd the only one. */
  const signs = () => {
    gpu.bufferWrites.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    const { data, dataOffset = 0 } = gpu.bufferWrites.find(({ buffer }) => buffer.size === 256 * 256);
    const floats = new Float32Array(memoryOf(data), (data.byteOffset ?? 0) + dataOffset, 64);
    return [floats[19], floats[23]];
  };
  const sign = () => signs()[1];
  try {
    assert.equal(sign(), -1, 'as the file says');
    assert.ok(gpu.modules.some(source => /mapped\.xy \* select\(-1\.0, 1\.0, nearSide\)/.test(source)));
    turnHandedness(geometry);
    assert.equal(sign(), 1, 'tangents that follow the coordinates');
    turnHandedness(geometry);
    // The base map moves the coordinates but not the tangents.
    material.map = createSolidTexture3D(255, 255, 255, 255);
    material.map.repeat.set([1, -1]);
    assert.equal(sign(), 1, 'coordinates mirrored by the map');
    material.map.repeat.set([-1, 1]);
    assert.deepEqual(signs(), [-1, -1]);
    material.map.repeat.set([1, 1]);
    material.map.rotation = Math.PI;
    assert.deepEqual(signs(), [-1, 1], 'half a turn');
    material.map = undefined;
    const uv = geometry.getAttribute('uv');
    for (let i = 1; i < uv.data.length; i += 2) uv.data[i] = 1 - uv.data[i];
    uv.touch();
    assert.equal(sign(), 1, 'coordinates changed in place');
    const normal = geometry.getAttribute('normal');
    for (let i = 0; i < normal.data.length; i++) normal.data[i] *= -1;
    normal.touch();
    assert.equal(sign(), -1, 'normals changed in place');
    for (let i = 0; i < normal.data.length; i++) normal.data[i] *= -1;
    normal.touch();
    // Faces without an area say nothing. The answer comes with the positions.
    turnHandedness(geometry);
    const position = geometry.getAttribute('position'),
      whole = position.data.slice();
    position.data.fill(0);
    position.touch();
    assert.equal(sign(), 1);
    position.data.set(whole);
    position.touch();
    assert.equal(sign(), -1);
    material.normalMap = undefined;
    assert.equal(sign(), 1, 'no map to turn');
  } finally {
    renderer.dispose();
    geometry.dispose();
    material.dispose();
    normalMap.dispose();
  }
});

test('WB10 batches, builders and baked transforms keep the tangents of their parts', () => {
  const material = createStandardMaterial3D({}),
    file = quadOfFile(),
    box = createBoxGeometry3D({}),
    mirror = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    batch = createBatchedMesh3D(material);
  const plain = batch.addGeometry(box);
  batch.flush();
  assert.equal(batch.geometry.getAttribute('tangent'), undefined, 'none while no part has them');
  const quad = batch.addGeometry(file);
  batch.addGeometry(file, mirror);
  batch.flush();
  const joined = batch.geometry,
    sides = handedness(joined);
  assert.equal(joined.vertexCount, box.vertexCount + 8);
  // The box follows its coordinates, as it is drawn alone. The quads keep what the file says, mirrored or not.
  assert.ok(sides.slice(0, box.vertexCount).every(side => side === 1));
  assert.deepEqual(sides.slice(box.vertexCount), [...handedness(file), ...handedness(file).map(side => -side)]);
  const tangent = joined.getAttribute('tangent').data.subarray((box.vertexCount + 4) * 4);
  assert.deepEqual([...tangent.subarray(0, 3)].map(Math.round), [-1, 0, 0]);
  batch.setVisibleAt(quad, false);
  batch.setVisibleAt(plain, false);
  batch.flush();
  assert.deepEqual(
    handedness(batch.geometry),
    handedness(file).map(side => -side)
  );

  const built = createGeometryBuilder3D()
    .add(box, { color: [0.5, 0.25, 1] })
    .add(file, { scale: [1, -1, 1] })
    .build();
  assert.deepEqual(handedness(built), [...Array(box.vertexCount).fill(1), ...handedness(file).map(side => -side)]);
  assert.deepEqual([...built.getAttribute('color').data.subarray(0, 3)], [0.5, 0.25, 1]);
  assert.equal(built.getAttribute('color').count, built.vertexCount);
  assert.equal(createGeometryBuilder3D().add(box).build().getAttribute('tangent'), undefined);
  const bare = createGeometry3D({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0] });
  assert.equal(createGeometryBuilder3D().add(file).add(bare).build().getAttribute('tangent'), undefined);

  // A part whose coordinates are used both ways gets a vertex for each. One without a mapping gets no direction.
  const folded = createGeometry3D({
      positions: [-1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0],
      normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
      uvs: [0, 0, 1, 0, 1, 1, 0, 0],
      indices: [0, 1, 2, 1, 3, 2]
    }),
    still = createBoxGeometry3D({});
  still.getAttribute('uv').data.fill(0.5);
  const parts = createGeometryBuilder3D().add(file).add(folded).add(still).build(),
    lies = parts.getAttribute('tangent').data;
  assert.equal(parts.vertexCount, file.vertexCount + folded.vertexCount + 2 + still.vertexCount);
  const across = parts.index.data.subarray(6, 12);
  assert.deepEqual(
    [...across].map(v => [Math.round(lies[v * 4]), lies[v * 4 + 3]]),
    [...Array(3).fill([1, 1]), ...Array(3).fill([-1, -1])]
  );
  assert.ok(lies.subarray((parts.vertexCount - still.vertexCount) * 4).every((value, i) => value === +(i % 4 === 3)));
  // Triangles without a mapping that share corners with mirrored ones are of the same handedness all over.
  const strip = createGeometry3D({
    positions: [-2, -1, 0, 0, -1, 0, 0, 1, 0, -2, 1, 0, 2, -1, 0, 2, 1, 0],
    normals: Array(6).fill([0, 0, 1]).flat(),
    uvs: [1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 1],
    indices: [0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2]
  });
  assert.deepEqual(handedness(createGeometryBuilder3D().add(strip).add(file).build()), [
    ...Array(6).fill(-1),
    ...handedness(file)
  ]);

  // Joining such results again, or a loaded part with a shape made here, gives the second its own tangents.
  const again = mergeGeometries3D([file, createPlaneGeometry3D({}), file], true);
  assert.deepEqual(handedness(again), [...handedness(file), 1, 1, 1, 1, ...handedness(file)]);
  assert.equal(again.groups.length, 3);
  // A part that is given twice stays one part of the materials, and keeps its own data.
  const sheet = createPlaneGeometry3D({}),
    twice = mergeGeometries3D([sheet, file, sheet], true);
  assert.deepEqual(
    twice.groups.map(({ materialIndex }) => materialIndex),
    mergeGeometries3D([sheet, box, sheet], true).groups.map(({ materialIndex }) => materialIndex)
  );
  assert.equal(sheet.getAttribute('tangent'), undefined);
  assert.equal(mergeGeometries3D([box, box]).getAttribute('tangent'), undefined);
  assert.throws(() => mergeGeometries3D([file, bare]), /WORLD3D_INPUT_INVALID/);

  // A baked mirror turns the handedness and leaves the order of the triangles to the caller.
  const seen = handedness(transformGeometry3D(quadOfFile(), mirror));
  assert.deepEqual(
    seen,
    handedness(file).map(side => -side)
  );
  assert.deepEqual(handedness(transformGeometry3D(quadOfFile(), [2, ...mirror.slice(1)])), handedness(file));
});

test('WB08 the scale of a normal map along v has a sign of its own on both renderers', async t => {
  const normalMap = createSolidTexture3D(128, 128, 255, 255, { colorSpace: 'linear' });
  const material = createStandardMaterial3D({ normalMap, normalScale: 0.5 });
  const geometry = createBoxGeometry3D({});
  const { scene, camera } = view(new Mesh3D(geometry, material));
  try {
    const gpu = gpuStandIn(t);
    const renderer = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, shadows: false });
    const scales = () => {
      gpu.bufferWrites.length = 0;
      assert.equal(renderer.render(scene, camera), true);
      const block = gpu.bufferWrites.find(({ buffer }) => buffer.size === 256);
      const { data, dataOffset = 0 } = block;
      const values = new Float32Array(memoryOf(data), (data.byteOffset ?? 0) + dataOffset * 4, 64);
      return [values[10], values[23]];
    };
    try {
      assert.deepEqual(scales(), [0.5, 0.5]);
      material.invertNormalMapY = true;
      assert.deepEqual(scales(), [0.5, -0.5]);
    } finally {
      renderer.dispose();
    }
    const gl = glStandIn();
    const other = createWebGL2Renderer3D({ canvas: gl.canvas });
    try {
      assert.equal(other.render(scene, camera), true);
      const sources = gl.programs.flatMap(made => made.shaders.map(shader => shader.source));
      assert.ok(sources.some(source => /#define USE_NORMAL_MAP\b/.test(source)));
      assert.ok(sources.some(source => /mapped\.xy \*= uNormalScale;/.test(source)));
    } finally {
      other.dispose();
    }
  } finally {
    geometry.dispose();
    material.dispose();
    normalMap.dispose();
  }
});

test('WB07 normal-mapped surfaces build the bitangent from the handedness, turned over by mirroring transforms', async t => {
  const normalMap = createSolidTexture3D(128, 128, 255, 255, { colorSpace: 'linear' });
  const material = createStandardMaterial3D({ normalMap, side: 'double' });
  const geometry = createBoxGeometry3D({}).computeTangents();
  const mesh = new Mesh3D(geometry, material);
  mesh.setScale(-1, 1, 1);
  const { scene, camera } = view(mesh);
  try {
    {
      const { canvas, device, modules } = gpuStandIn(t);
      const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
      try {
        assert.equal(renderer.render(scene, camera), true);
        const wgsl = modules.find(
          source => source.includes('@location(3) tangent: vec4f,') && source.includes('normalTexture, normalSampler')
        );
        assert.ok(wgsl, 'a module reads tangents and the normal map');
        // The vertex stage turns the handedness over where the model matrix mirrors, as the draw tells it.
        assert.match(
          wgsl,
          /var face = 1\.0;\s+if \(object\.normal2\.w < 0\.0\) \{ face = -1\.0; \}\s+var turn = face;/
        );
        assert.match(
          wgsl,
          /output\.tangent = vec4f\(\(model \* vec4f\(input\.tangent\.xyz, 0\.0\)\)\.xyz, .+ \* turn \+ winding\);/
        );
        // The fragment builds the frame on the side the tangents were made for and turns the result with the face.
        assert.match(wgsl, /let across = cross\(front, unit\) \* select\(1\.0, -1\.0, handedness < 0\.0\);/);
        assert.match(wgsl, /n = normalize\(mat3x3f\(unit, across, front\) \* mapped\) \* facing;/);
      } finally {
        renderer.dispose();
      }
    }
    {
      const { canvas, programs } = glStandIn();
      const renderer = createWebGL2Renderer3D({ canvas });
      try {
        assert.equal(renderer.render(scene, camera), true);
        const program = programs.find(made => made.shaders.some(shader => /#define USE_TANGENT\b/.test(shader.source)));
        assert.ok(program, 'a program reads tangents');
        const [vertex, fragment] = program.shaders.map(shader => shader.source);
        assert.match(vertex, /float face = uLines < 0\.0 \? -1\.0 : 1\.0, turn = face;/);
        assert.match(vertex, /vTangent = vec4\(mat3\(model\) \* aTangent\.xyz, .+ \* turn \+ winding\);/);
        assert.match(
          fragment,
          /vec3 across = cross\(front, along\) \* \(\(vTangent\.w > 32\.0 \? vTangent\.w - 64\.0 : vTangent\.w\) < 0\.0/
        );
        assert.match(fragment, /n = normalize\(mat3\(along, across, front\) \* mapped\) \* facing;/);
      } finally {
        renderer.dispose();
      }
    }
  } finally {
    geometry.dispose();
    material.dispose();
    normalMap.dispose();
  }
});
