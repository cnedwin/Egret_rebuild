// SPDX-License-Identifier: Apache-2.0
// The vertex buffers WebGPU World3D draws read, through the public entries: how many each kind of mesh binds, in its
// colour and shadow passes, against the 8 buffers and 16 attributes a device allows by default; the error a draw meets
// on a device that allows fewer; and which bytes are packed and written again when a geometry's attributes change. The
// work runs on a stand-in device that records what it is asked; compilation and pixels need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Attribute3D,
  Bone3D,
  Geometry3D,
  InstancedMesh3D,
  Lod3D,
  mat4Compose,
  Mesh3D,
  Object3D,
  Scene3D,
  Skeleton3D,
  World3DError,
  bakeAnimationTexture3D,
  createAnimationClip3D,
  createBoxGeometry3D,
  createCylinderGeometry3D,
  createDirectionalLight3D,
  createGeometry3D,
  createPerspectiveCamera3D,
  createSkinnedInstancedMesh3D,
  createSolidTexture3D,
  createStandardMaterial3D,
  createUnlitMaterial3D,
  quatFromAxisAngle
} from '@egret/engine/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

/** WebGPU's default limits, which World3D asks its device for. */
const DEFAULT_LIMITS = { maxVertexBuffers: 8, maxVertexAttributes: 16 };

/**
 * A WebGPU device that records its pipelines, every buffer write with a copy of the bytes written, and every draw with
 * the pipeline and the vertex buffers bound for it. `limits` replaces the vertex limits it reports.
 */
function gpuStandIn(t, limits = DEFAULT_LIMITS) {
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
    writes = [],
    draws = [];
  let submits = 0;
  const anything = () =>
    new Proxy(function () {}, {
      get: (_target, name) => (name === 'then' ? undefined : anything()),
      apply: () => anything()
    });
  const texture = descriptor => {
    const made = {
      width: descriptor.size[0],
      height: descriptor.size[1] ?? 1,
      format: descriptor.format,
      createView: () => ({ texture: made }),
      destroy() {}
    };
    return made;
  };
  const pass = () => {
    let pipeline,
      vertices = [];
    const draw = () => draws.push({ pipeline: pipeline.descriptor, vertices: vertices.slice() });
    return new Proxy(
      {
        setPipeline(next) {
          pipeline = next;
        },
        setVertexBuffer(slot, buffer) {
          vertices[slot] = buffer;
        },
        draw,
        drawIndexed: draw
      },
      { get: (target, name) => target[name] ?? (() => undefined) }
    );
  };
  const device = new Proxy(
    {
      lost: new Promise(() => {}),
      limits: new Proxy({ maxTextureDimension2D: 8192, ...limits }, { get: (target, name) => target[name] ?? 65536 }),
      features: new Set(),
      queue: {
        writeBuffer(buffer, offset, data, dataOffset = 0, size) {
          const unit = ArrayBuffer.isView(data) ? data.BYTES_PER_ELEMENT : 1;
          const memory = ArrayBuffer.isView(data) ? data.buffer : data,
            start = (ArrayBuffer.isView(data) ? data.byteOffset : 0) + dataOffset * unit,
            length = (size ?? (ArrayBuffer.isView(data) ? data.length : data.byteLength) - dataOffset) * unit;
          assert.ok(length >= 0, `Negative writeBuffer length: ${length} bytes`);
          writes.push({ buffer, offset, memory, bytes: memory.slice(start, start + length) });
        },
        writeTexture() {},
        submit() {
          submits++;
        },
        copyExternalImageToTexture() {}
      },
      createTexture: texture,
      createShaderModule: descriptor => ({ code: descriptor.code }),
      createBindGroup: descriptor => ({ descriptor }),
      createRenderPipeline: descriptor => ({ descriptor }),
      createRenderPipelineAsync: descriptor => Promise.resolve({ descriptor }),
      createBuffer(descriptor) {
        const made = {
          size: descriptor.size,
          usage: descriptor.usage,
          destroyed: 0,
          destroy() {
            this.destroyed++;
          },
          mapAsync: async () => {},
          getMappedRange: () => new ArrayBuffer(descriptor.size),
          unmap() {}
        };
        buffers.push(made);
        return made;
      },
      createCommandEncoder: () =>
        new Proxy({ beginRenderPass: pass, finish: () => ({}) }, { get: (target, name) => target[name] ?? (() => {}) }),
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
    writes,
    draws,
    submits: () => submits
  };
}

/** A camera at +Z and a light that casts shadows, in a scene holding `objects`. */
function view(...objects) {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 1, 8).lookAt(0, 1, 0);
  const light = createDirectionalLight3D({ castShadow: true });
  light.setPosition(2, 6, 4);
  scene.addChild(camera);
  scene.addChild(light);
  for (const object of objects) scene.addChild(object);
  return { scene, camera };
}

/** A cylinder with normals, coordinates, tangents, vertex colours, a second coordinate set, joints and weights. */
function fullGeometry() {
  const height = 2;
  const geometry = createCylinderGeometry3D({
    radiusTop: 0.2,
    radiusBottom: 0.3,
    height,
    radialSegments: 6,
    heightSegments: 4
  }).computeTangents();
  const positions = geometry.getAttribute('position').data,
    count = positions.length / 3;
  const colors = new Float32Array(count * 4),
    joints = new Uint16Array(count * 4),
    weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const k = positions[i * 3 + 1] / height + 0.5;
    colors.set([k, 1 - k, 0.5, 1], i * 4);
    joints.set([0, 1, 0, 0], i * 4);
    weights.set([1 - k, k, 0, 0], i * 4);
  }
  geometry.setAttribute('color', new Attribute3D(colors, 4));
  geometry.setAttribute('uv1', new Attribute3D(geometry.getAttribute('uv').data.slice(), 2));
  geometry.setAttribute('joints', new Attribute3D(joints, 4));
  geometry.setAttribute('weights', new Attribute3D(weights, 4));
  return geometry;
}
/** A lit material that reads every surface attribute: a normal map, vertex colours and an occlusion map on set 1. */
function fullMaterial() {
  return createStandardMaterial3D({
    normalMap: createSolidTexture3D(128, 128, 255),
    occlusionMap: createSolidTexture3D(255, 255, 255, 255, { channel: 1 }),
    vertexColors: true
  });
}
/** Two bones under `mesh`, bound to it. */
function bindTwoBones(mesh) {
  const bones = [new Bone3D(), new Bone3D()];
  bones[0].name = 'bone0';
  bones[1].name = 'bone1';
  bones[1].setPosition(0, 1, 0);
  mesh.addChild(bones[0]);
  bones[0].addChild(bones[1]);
  mesh.updateWorldMatrices();
  mesh.bind(new Skeleton3D(bones));
  return bones;
}
/** A crowd of four baked instances with instance colours, drawn from the full geometry. */
function bakedCrowd(geometry, material) {
  const root = new Object3D(),
    source = new Mesh3D(geometry, material);
  source.name = 'body';
  root.addChild(source);
  bindTwoBones(source);
  const sway = createAnimationClip3D({
    name: 'sway',
    tracks: [
      {
        targetName: 'bone1',
        path: 'quaternion',
        times: [0, 1],
        values: [
          ...quatFromAxisAngle([0, 0, 0, 1], [0, 0, 1], -0.5),
          ...quatFromAxisAngle([0, 0, 0, 1], [0, 0, 1], 0.5)
        ]
      }
    ]
  });
  const crowd = createSkinnedInstancedMesh3D(geometry, material, bakeAnimationTexture3D(root, source, [sway]), 4);
  for (let i = 0; i < 4; i++) {
    crowd.setTransformAt(i, [i - 1.5, 0, 0]);
    crowd.setColorAt(i, 1, i / 4, 0.5);
    crowd.setClipAt(i, 'sway', { time: i * 0.2, loop: true });
  }
  crowd.update(0);
  return crowd;
}

/** The locations a WGSL module's vertex stage reads. */
const shaderInputs = code =>
  [...(code.match(/struct VertexInput \{([^}]*)\}/)?.[1] ?? '').matchAll(/@location\((\d+)\)/g)]
    .map(match => Number(match[1]))
    .sort((a, b) => a - b);
/** What a recorded draw reads: its buffers, each as its stride and attribute locations, and the attribute count. */
function readOf(draw) {
  const buffers = draw.pipeline.vertex.buffers.map(buffer => ({
    stride: buffer.arrayStride,
    instance: buffer.stepMode === 'instance',
    locations: [...buffer.attributes].map(attribute => attribute.shaderLocation)
  }));
  return { buffers, attributes: buffers.reduce((sum, buffer) => sum + buffer.locations.length, 0) };
}
const shadowDraw = draw => draw.pipeline.depthStencil.format === 'depth32float';

test('VS01 every kind of mesh binds at most four vertex buffers, which feed every input its shader reads', async t => {
  const material = fullMaterial(),
    unlit = createUnlitMaterial3D({});
  const plainGeometry = createBoxGeometry3D({}),
    pointGeometry = new Geometry3D()
      .setAttribute('position', new Attribute3D(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
      .setIndex([0, 1, 2]);
  const cases = [];
  const add = (name, mesh, expected) => {
    mesh.name = name;
    cases.push({ name, mesh, expected });
  };
  // Positions alone. A material with vertex colours reads them in its shadow pass too.
  add('positions', new Mesh3D(pointGeometry, unlit), { color: [[0]], shadow: [[0]] });
  // Positions, normals and coordinates each fit their own stream.
  add('box', new Mesh3D(plainGeometry, unlit), { color: [[0], [1], [2]], shadow: [[0]] });
  // With skin or instances one spare slot remains for color. With both the surface stays packed.
  const skinned = new Mesh3D(fullGeometry(), material);
  bindTwoBones(skinned);
  add('skinned', skinned, { color: [[0], [4], [1, 2, 3, 7], [5, 6]], shadow: [[0], [4], [5, 6]] });
  // Instances interleave their matrix and colour.
  const instanced = new InstancedMesh3D(fullGeometry(), material, 3);
  for (let i = 0; i < 3; i++) instanced.setColorAt(i, 1, 0.5, 0);
  add('instanced', instanced, {
    color: [[0], [4], [1, 2, 3, 7], [8, 9, 10, 11, 12]],
    shadow: [[0], [4], [8, 9, 10, 11]]
  });
  // The census's failing kind: a skinned instanced mesh with tangents, vertex colours, a second coordinate set and
  // instance colours, which read ten buffers before.
  const skinnedInstances = new InstancedMesh3D(fullGeometry(), material, 3, 4);
  for (let i = 0; i < 3; i++) {
    skinnedInstances.setTransformAt(i, [i - 1, 0, 0]);
    skinnedInstances.setColorAt(i, 1, 0.5, 0, 1);
  }
  bindTwoBones(skinnedInstances);
  add('skinned instances', skinnedInstances, {
    color: [[0], [1, 2, 3, 4, 7], [5, 6], [8, 9, 10, 11, 12]],
    shadow: [[0], [4], [5, 6], [8, 9, 10, 11]]
  });
  // Baked crowds read their baked animation from the instance stream; they still do without tangents, vertex colours
  // and second coordinates, as WebGL2 draws them.
  add('baked crowd', bakedCrowd(fullGeometry(), material), {
    color: [[0], [1, 2], [5, 6], [8, 9, 10, 11, 12, 13, 14, 15]],
    shadow: [[0], [5, 6], [8, 9, 10, 11, 13, 14, 15]]
  });
  for (const { name, mesh, expected } of cases) {
    const { canvas, device, draws } = gpuStandIn(t);
    const renderer = await createWebGPURenderer3D({ canvas, device });
    try {
      const { scene, camera } = view(mesh);
      assert.equal(renderer.render(scene, camera), true, name);
      const color = draws.filter(draw => !shadowDraw(draw)),
        shadow = draws.filter(shadowDraw);
      assert.ok(color.length > 0 && shadow.length > 0, name + ' is drawn and casts a shadow');
      for (const [pass, list, buffers] of [
        ['colour', color, expected.color],
        ['shadow', shadow, expected.shadow]
      ])
        for (const draw of list) {
          const read = readOf(draw);
          assert.deepEqual(
            read.buffers.map(buffer => buffer.locations),
            buffers,
            name + ' ' + pass + ' pass reads these buffers'
          );
          assert.ok(read.buffers.length <= 4 && read.attributes <= DEFAULT_LIMITS.maxVertexAttributes, name);
          // Every input the shader declares is fed, and each buffer the pipeline reads is bound in its slot.
          assert.deepEqual(
            read.buffers.flatMap(buffer => buffer.locations).sort((a, b) => a - b),
            shaderInputs(draw.pipeline.vertex.module.code),
            name + ' ' + pass + ' inputs'
          );
          assert.equal(draw.vertices.length, read.buffers.length, name + ' ' + pass + ' binds one buffer a slot');
          assert.ok(
            draw.vertices.every(buffer => buffer !== undefined),
            name
          );
          assert.deepEqual(
            read.buffers.map(buffer => buffer.instance),
            buffers.map(locations => locations[0] === 8),
            name + ' steps the last buffer by instance'
          );
        }
    } finally {
      renderer.dispose();
    }
  }
  // The strides: 12 bytes of position, the surface attributes the geometry has, 32 bytes of joints and weights, and
  // 64 bytes of matrix with 16 of colour and 48 of baked animation.
  const strides = async mesh => {
    const { canvas, device, draws } = gpuStandIn(t);
    const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
    try {
      const { scene, camera } = view(mesh);
      renderer.render(scene, camera);
      return readOf(draws[0]).buffers.map(buffer => buffer.stride);
    } finally {
      renderer.dispose();
    }
  };
  assert.deepEqual(await strides(cases[1].mesh), [12, 12, 8]);
  assert.deepEqual(await strides(cases[4].mesh), [12, 60, 32, 80]);
  assert.deepEqual(await strides(cases[5].mesh), [12, 60, 32, 128]);
});

test('VS02 a draw that reads more vertex buffers or attributes than the device allows is refused, naming the mesh and what it reads', async t => {
  const material = fullMaterial();
  const crowd = new InstancedMesh3D(fullGeometry(), material, 2, 4);
  crowd.name = 'crowd';
  crowd.setColorAt(0, 1, 0, 0, 1);
  bindTwoBones(crowd);
  const box = new Mesh3D(createBoxGeometry3D({}), createUnlitMaterial3D({}));
  const { scene, camera } = view(crowd, box);
  for (const [limits, message] of [
    [{ maxVertexBuffers: 3, maxVertexAttributes: 16 }, /allows 3 buffers and 16 attributes/],
    [{ maxVertexBuffers: 8, maxVertexAttributes: 12 }, /allows 8 buffers and 12 attributes/]
  ]) {
    const { canvas, device, submits } = gpuStandIn(t, limits);
    const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
    try {
      assert.throws(
        () => renderer.render(scene, camera),
        error =>
          error instanceof World3DError &&
          error.code === 'WORLD3D_BUDGET' &&
          error.message.includes(
            'mesh "crowd" reads 4 vertex buffers and 13 vertex attributes: position (position), surface (normal, uv, tangent, color, uv1), skin (joints, weights), instance (matrix, color)'
          ) &&
          message.test(error.message)
      );
      assert.equal(submits(), 0, 'nothing of the refused frame is submitted');
      // The renderer goes on drawing what the device can draw.
      scene.removeChild(crowd);
      assert.equal(renderer.render(scene, camera), true);
      assert.equal(submits(), 1);
      scene.addChild(crowd);
    } finally {
      renderer.dispose();
    }
  }
  // A mesh without a name is named by its id.
  const unnamed = new Mesh3D(fullGeometry(), material);
  bindTwoBones(unnamed);
  const { canvas, device } = gpuStandIn(t, { maxVertexBuffers: 2, maxVertexAttributes: 16 });
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  try {
    const lone = view(unnamed);
    assert.throws(() => renderer.render(lone.scene, lone.camera), {
      code: 'WORLD3D_BUDGET',
      message: new RegExp('mesh #' + unnamed.id + ' reads 3 vertex buffers')
    });
  } finally {
    renderer.dispose();
  }
});

/** An attribute that counts how often its data is read. */
class CountedAttribute extends Attribute3D {
  reads = 0;
  constructor(data, itemSize, normalized) {
    super(data, itemSize, normalized);
    const raw = this.data;
    Object.defineProperty(this, 'data', {
      get: () => {
        this.reads++;
        return raw;
      }
    });
  }
}

test('VS03 a changed attribute is packed again alone, and positions are written without the surface', async t => {
  // Two slots force the interleaved fallback even for a plain mesh.
  const { canvas, device, writes } = gpuStandIn(t, { ...DEFAULT_LIMITS, maxVertexBuffers: 2 });
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const count = 4;
  const geometry = createGeometry3D({
    positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
    indices: [0, 1, 2, 0, 2, 3]
  });
  const normal = new CountedAttribute(new Float32Array(count * 3).fill(1), 3),
    uv = new CountedAttribute(new Uint16Array([0, 0, 65535, 0, 65535, 65535, 0, 65535]), 2, true),
    color = new CountedAttribute(new Float32Array(count * 3).fill(0.5), 3),
    joints = new CountedAttribute(new Uint8Array(count * 4).fill(1), 4),
    weights = new CountedAttribute(new Float32Array(count * 4).fill(0.25), 4);
  // Weights that change often: the skin stream keeps its records from the first write.
  weights.dynamic = true;
  geometry.setAttribute('normal', normal).setAttribute('uv', uv).setAttribute('color', color);
  geometry.setAttribute('joints', joints).setAttribute('weights', weights);
  const material = createStandardMaterial3D({ vertexColors: true });
  const mesh = new Mesh3D(geometry, material);
  const { scene, camera } = view(mesh);
  const position = geometry.getAttribute('position');
  const reads = () => [normal, uv, color, joints, weights].map(attribute => attribute.reads);
  /** The writes into vertex buffers since `from`. */
  const since = from => writes.slice(from).filter(write => (write.buffer.usage & 32) !== 0);
  try {
    let mark = writes.length;
    assert.equal(renderer.render(scene, camera), true);
    const first = since(mark);
    // Positions alone, 12 bytes a vertex; the surface record is a normal, a coordinate pair and an RGB colour, 32
    // bytes; the skin record is four joints and four weights, 32 bytes.
    const positionWrite = first.find(write => write.memory === position.data.buffer);
    assert.ok(positionWrite, 'positions are written as they are');
    const surfaceWrite = first.find(
      write => write.bytes.byteLength === count * 32 && new Float32Array(write.bytes)[0] === 1
    );
    assert.ok(surfaceWrite, 'one surface record a vertex');
    const surface = new Float32Array(surfaceWrite.bytes);
    assert.deepEqual(
      [...surface.subarray(8, 16)],
      [1, 1, 1, 1, 0, 0.5, 0.5, 0.5],
      'vertex 1: normal, normalized uv, colour'
    );
    const skinWrite = first.find(write => write !== surfaceWrite && write.bytes.byteLength === count * 32);
    const skin = skinWrite.bytes;
    assert.deepEqual([...new Uint32Array(skin, 0, 4)], [1, 1, 1, 1], 'joints stay integers');
    assert.deepEqual([...new Float32Array(skin, 16, 4)], [0.25, 0.25, 0.25, 0.25]);
    const surfaceBuffer = surfaceWrite.buffer,
      skinBuffer = skinWrite.buffer,
      positionBuffer = positionWrite.buffer;

    // Nothing changed: nothing is packed or written.
    let before = reads();
    mark = writes.length;
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(since(mark), []);
    assert.deepEqual(reads(), before);

    // Moved positions are written alone; the surface and skin streams are not packed again.
    position.data[3] = 2;
    position.touch();
    before = reads();
    mark = writes.length;
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(
      since(mark).map(write => write.buffer),
      [positionBuffer]
    );
    assert.deepEqual(reads(), before);

    // The first change of a geometry that never changed packs its stream whole, since its records were not kept.
    color.data.fill(0.25);
    color.touch();
    before = reads();
    mark = writes.length;
    assert.equal(renderer.render(scene, camera), true);
    assert.deepEqual(
      since(mark).map(write => write.buffer),
      [surfaceBuffer]
    );
    assert.deepEqual(
      reads().map((value, i) => value - before[i]),
      [1, 1, 1, 0, 0]
    );
    // From then on the records are kept, and a change packs only the attribute that changed.
    color.data.fill(0.75);
    color.touch();
    before = reads();
    mark = writes.length;
    assert.equal(renderer.render(scene, camera), true);
    const recolored = since(mark);
    assert.deepEqual(
      recolored.map(write => write.buffer),
      [surfaceBuffer]
    );
    assert.deepEqual(
      reads().map((value, i) => value - before[i]),
      [0, 0, 1, 0, 0]
    );
    assert.deepEqual([...new Float32Array(recolored[0].bytes).subarray(8, 16)], [1, 1, 1, 1, 0, 0.75, 0.75, 0.75]);

    // An attribute marked dynamic keeps its stream's records from the first write, so its first change packs it alone.
    weights.data.fill(0.5);
    weights.touch();
    before = reads();
    mark = writes.length;
    assert.equal(renderer.render(scene, camera), true);
    const reweighted = since(mark);
    assert.deepEqual(
      reweighted.map(write => write.buffer),
      [skinBuffer]
    );
    assert.deepEqual(
      reads().map((value, i) => value - before[i]),
      [0, 0, 0, 0, 1]
    );
    assert.deepEqual([...new Uint32Array(reweighted[0].bytes, 0, 8)].slice(0, 4), [1, 1, 1, 1]);
    assert.deepEqual([...new Float32Array(reweighted[0].bytes, 16, 4)], [0.5, 0.5, 0.5, 0.5]);

    // A replaced attribute of the same layout is packed again by its identity, even at the same version.
    const second = new CountedAttribute(new Uint16Array(count * 2), 2, true);
    assert.equal(second.version, uv.version);
    geometry.setAttribute('uv', second);
    const secondReads = second.reads;
    before = reads();
    mark = writes.length;
    assert.equal(renderer.render(scene, camera), true);
    const replaced = since(mark);
    assert.deepEqual(
      replaced.map(write => write.buffer),
      [surfaceBuffer]
    );
    assert.deepEqual([...new Float32Array(replaced[0].bytes).subarray(8, 16)], [1, 1, 1, 0, 0, 0.75, 0.75, 0.75]);
    assert.equal(second.reads - secondReads, 1);
    assert.deepEqual(reads(), before, 'the other attributes are not read');

    // Removing an attribute changes the record: the stream is packed whole into the new layout.
    geometry.removeAttribute('color');
    mark = writes.length;
    assert.equal(renderer.render(scene, camera), true);
    const narrowed = writes.slice(mark).filter(write => write.buffer === surfaceBuffer);
    assert.equal(narrowed.length, 1);
    assert.equal(narrowed[0].bytes.byteLength, count * 20, 'a normal and a coordinate pair a vertex');
  } finally {
    renderer.dispose();
    geometry.dispose();
    material.dispose();
  }
});

test('VS04 normal and color uploads are independent, including same-version replacements', async t => {
  const { canvas, device, draws, writes } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const geometry = fullGeometry(),
    material = fullMaterial(),
    mesh = new Mesh3D(geometry, material);
  const { scene, camera } = view(mesh);
  const upload = () => {
    writes.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    assert.ok(readOf(draws.at(-1)).buffers.length <= 4);
    return writes.filter(w => w.buffer.usage & 32);
  };
  try {
    upload();
    const count = geometry.vertexCount;
    for (const [name, width] of [
      ['normal', 3],
      ['color', 4]
    ]) {
      const old = geometry.getAttribute(name);
      const data = new Float32Array(count * width + 8).subarray(4, count * width + 4).fill(0.25);
      const replacement = new Attribute3D(data, width);
      assert.equal(replacement.version, old.version);
      geometry.setAttribute(name, replacement);
      const changed = upload();
      assert.deepEqual(
        changed.map(w => w.bytes.byteLength),
        [count * width * 4]
      );
      assert.deepEqual(new Float32Array(changed[0].bytes), data);
      data[width] = 0.75;
      replacement.touch();
      const update = upload();
      assert.deepEqual(
        update.map(w => w.buffer),
        [changed[0].buffer]
      );
      assert.deepEqual(new Float32Array(update[0].bytes), data);
      assert.deepEqual(upload(), []);
    }
    const colors = new Attribute3D(new Uint8Array(count * 3).fill(255), 3, true);
    geometry.setAttribute('color', colors);
    upload();
    colors.data[3] = 0;
    colors.touch();
    const [rgb] = upload();
    assert.deepEqual([...new Float32Array(rgb.bytes).slice(0, 6)], [1, 1, 1, 0, 1, 1]);
    assert.equal(rgb.bytes.byteLength, count * 12);
  } finally {
    renderer.dispose();
    geometry.dispose();
    material.dispose();
  }
});

test('geometry staging shares ordinary, automatic and explicit instance layouts with the first draw', async t => {
  const { canvas, device, writes, draws, submits } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const geometry = fullGeometry(),
    material = fullMaterial(),
    normal = geometry.getAttribute('normal');
  normal.dynamic = true;
  const { scene, camera } = view(...Array.from({ length: 8 }, () => new Mesh3D(geometry, material)));
  t.after(() => {
    renderer.dispose();
    geometry.dispose();
    material.dispose();
  });
  writes.length = 0;
  const yields = [];
  const options = { yieldFrame: async () => yields.push(writes.length), maxPerSlice: 1 };
  await renderer.prepareSceneGeometry(scene, camera, options);
  assert.equal(yields[0], 0);
  assert.equal(yields.at(-1), writes.length);
  assert.ok(
    yields.some(n => n > 0 && n < writes.length),
    'automatic layouts crossed a frame'
  );
  assert.equal(submits(), 0);
  assert.equal(draws.length, 0);
  const staged = new Set(writes.map(write => write.buffer));
  const verify = () => {
    writes.length = 0;
    draws.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    assert.ok(draws.length);
    for (const draw of draws) {
      const streams = readOf(draw).buffers;
      streams.forEach(({ instance }, i) => {
        if (!instance) assert.ok(staged.has(draw.vertices[i]));
      });
    }
    assert.ok(!writes.some(w => staged.has(w.buffer) || w.buffer.usage & 16));
  };
  verify();
  assert.equal(draws.length, 1);
  renderer.autoInstancing = false;
  scene.addChild(new InstancedMesh3D(geometry, material, 2));
  verify();
  assert.equal(draws.length, 9);
  // Version checks must not reuse the last draw's serial or a previous preparation.
  for (let i = 0; i < 2; i++) {
    writes.length = 0;
    normal.touch();
    await renderer.prepareSceneGeometry(scene, camera, options);
    assert.ok(writes.some(w => staged.has(w.buffer)));
  }
  verify();
  geometry.dispose();
  for (const buffer of staged) assert.equal(buffer.destroyed, 1);
});

test('geometry staging culls by view, respects LOD and skips draw hooks, retaining offscreen shadow casters', async t => {
  const { canvas, device, writes, draws } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device });
  const material = createUnlitMaterial3D({});
  const meshes = Array.from({ length: 7 }, () => new Mesh3D(createBoxGeometry3D(), material));
  t.after(() => {
    renderer.dispose();
    for (const mesh of meshes) mesh.geometry.dispose();
    material.dispose();
  });
  const [near, far, hidden, outside, other, distant, caster] = meshes;
  for (const mesh of meshes) mesh.castShadow = false;
  const lod = new Lod3D();
  lod.addLevel(near, 0).addLevel(far, 20);
  near.beforeRender = () => assert.fail('must not run draw hooks');
  hidden.visible = false;
  outside.setPosition(100, 0, 0);
  other.layers = 2;
  distant.cullDistance = 1;
  caster.castShadow = true;
  caster.setPosition(100, 0, 0);
  const { scene, camera } = view(lod, hidden, outside, other, distant, caster);
  camera.layerMask = 1;
  const boundaries = [];
  const indices = () => writes.filter(w => w.buffer.usage & 16).length;
  await renderer.prepareSceneGeometry(scene, camera, {
    yieldFrame: async () => boundaries.push(indices()),
    maxBytesPerSlice: 1
  });
  assert.equal(indices(), 2);
  assert.deepEqual([...new Set(boundaries)], [0, 1, 2]);
  assert.equal(lod.currentLevel, -1);
  assert.equal(draws.length, 0);
  const owns = mesh => writes.some(w => w.memory === mesh.geometry.getAttribute('position').data.buffer);
  assert.deepEqual(meshes.map(owns), [true, false, false, false, false, false, true]);
});

test('staging includes the level retained by hysteresis without changing the selection', async t => {
  const { canvas, device, writes, draws } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const material = createUnlitMaterial3D({});
  const near = new Mesh3D(createBoxGeometry3D(), material);
  const far = new Mesh3D(createBoxGeometry3D(), material);
  t.after(() => {
    renderer.dispose();
    near.geometry.dispose();
    far.geometry.dispose();
    material.dispose();
  });
  const lod = new Lod3D();
  lod.addLevel(near, 0).addLevel(far, 20);
  lod.hysteresis = 0.1;
  const { scene, camera } = view(lod);
  lod.select(0, 0, 8, camera);
  camera.setPosition(0, 0, 20.5).lookAt(0, 0, 0);
  assert.equal(lod.levelFor(0, 0, 20.5, camera), 1);
  const selection = () => [lod.currentLevel, near.visible, far.visible];
  assert.deepEqual(selection(), [0, true, false]);
  writes.length = 0;
  await renderer.prepareSceneGeometry(scene, camera, { yieldFrame: async () => {} });
  assert.deepEqual(selection(), [0, true, false]);
  const position = writes.find(w => w.memory === near.geometry.getAttribute('position').data.buffer);
  assert.ok(position, 'the previous level can remain visible up to distance 21');
  writes.length = 0;
  assert.equal(renderer.render(scene, camera), true);
  assert.deepEqual(selection(), [0, true, false]);
  assert.equal(draws.length, 1);
  assert.equal(draws[0].vertices[0], position.buffer);
  assert.ok(!writes.some(w => w.buffer.usage & (16 | 32)));
});

test('a rejected attribute edit between staging slices must not reach the device', async t => {
  const { canvas, device, writes } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const material = createUnlitMaterial3D({});
  const a = createBoxGeometry3D(),
    b = createBoxGeometry3D();
  const { scene, camera } = view(new Mesh3D(a, material), new Mesh3D(b, material));
  t.after(() => {
    renderer.dispose();
    a.dispose();
    b.dispose();
    material.dispose();
  });
  const position = b.getAttribute('position');
  const before = position.data[0];
  let edited = false;
  const yieldFrame = async () => {
    if (edited || !writes.some(w => w.buffer.usage & 16)) return;
    edited = true;
    position.data[0] = NaN;
    assert.throws(() => position.touch(), { code: 'WORLD3D_INPUT_INVALID' });
  };
  await assert.rejects(renderer.prepareSceneGeometry(scene, camera, { maxPerSlice: 1, yieldFrame }), {
    code: 'WORLD3D_INPUT_INVALID'
  });
  assert.equal(edited, true);
  assert.ok(!writes.some(w => w.memory === position.data.buffer));
  position.data[0] = before;
  position.touch();
  await renderer.prepareSceneGeometry(scene, camera, { yieldFrame });
  assert.equal(writes.filter(w => w.buffer.usage & 16).length, 2);
});

for (const reason of ['abort', 'resource', 'renderer', 'replace']) {
  test(`staging stops after one slice on ${reason} and never writes to a replacement device`, async t => {
    const first = gpuStandIn(t),
      loss = Promise.withResolvers();
    first.device.lost = loss.promise;
    const renderer = await createWebGPURenderer3D({ canvas: first.canvas, device: first.device, shadows: false });
    const material = createUnlitMaterial3D({});
    const a = createBoxGeometry3D(),
      b = createBoxGeometry3D();
    const { scene, camera } = view(new Mesh3D(a, material), new Mesh3D(b, material));
    t.after(() => {
      renderer.dispose();
      a.dispose();
      b.dispose();
      material.dispose();
    });
    const controller = new AbortController();
    const code =
      reason === 'abort'
        ? 'WORLD3D_RESOURCE_FAILED'
        : reason === 'replace'
          ? 'WORLD3D_CONTEXT_LOST'
          : 'WORLD3D_DISPOSED';
    const indices = gpu => gpu.writes.filter(w => w.buffer.usage & 16).length;
    let second;
    const yieldFrame = async () => {
      if (!indices(first)) return;
      if (reason === 'abort') controller.abort('left');
      if (reason === 'resource') b.dispose();
      if (reason === 'renderer') renderer.dispose();
      if (reason === 'replace') {
        loss.resolve({ message: 'device lost' });
        await loss.promise;
        second = gpuStandIn(t);
        await renderer.restoreDevice(second.device);
      }
    };
    await assert.rejects(
      renderer.prepareSceneGeometry(scene, camera, { maxPerSlice: 1, signal: controller.signal, yieldFrame }),
      { code }
    );
    assert.equal(indices(first), 1);
    if (second) assert.equal(indices(second), 0);
    if (reason === 'abort' || second) {
      await renderer.prepareSceneGeometry(scene, camera, { yieldFrame: async () => {} });
      assert.equal(indices(second ?? first), 2);
    }
  });
}

test('geometry staging validates input, ends on a frame boundary and lets a failed upload retry', async t => {
  const { canvas, device, writes, submits } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const material = createUnlitMaterial3D({});
  const a = createBoxGeometry3D(),
    b = createBoxGeometry3D();
  const { scene, camera } = view(new Mesh3D(a, material), new Mesh3D(b, material));
  t.after(() => {
    renderer.dispose();
    a.dispose();
    b.dispose();
    material.dispose();
  });
  const boundaries = [];
  const yieldFrame = async () => boundaries.push(writes.filter(w => w.buffer.usage & 16).length);
  await renderer.prepareSceneGeometry(new Scene3D(), camera, { yieldFrame });
  for (const bad of [
    { budgetMs: NaN },
    { budgetMs: 0 },
    { maxPerSlice: 65 },
    { maxPerSlice: 0.5 },
    { maxBytesPerSlice: 0 },
    { maxBytesPerSlice: Infinity },
    { signal: {} },
    { signal: { aborted: false } },
    { yieldFrame: true }
  ]) {
    await assert.rejects(renderer.prepareSceneGeometry(scene, camera, { yieldFrame, ...bad }), {
      code: 'WORLD3D_INPUT_INVALID'
    });
  }
  await assert.rejects(renderer.prepareSceneGeometry(scene, camera, { yieldFrame, signal: AbortSignal.abort() }), {
    code: 'WORLD3D_RESOURCE_FAILED'
  });
  assert.deepEqual(boundaries, []);
  assert.equal(renderer.memory.byCategory.geometry.count, 0);
  const write = device.queue.writeBuffer;
  device.queue.writeBuffer = () => {
    throw Error('refused upload');
  };
  await assert.rejects(renderer.prepareSceneGeometry(scene, camera, { yieldFrame }), /refused upload/);
  assert.equal(renderer.memory.byCategory.geometry.count, 0);
  let once = true;
  device.queue.writeBuffer = (...args) => {
    write(...args);
    if (once) {
      once = false;
      const start = performance.now();
      while (performance.now() - start < 1) {
        // The first indivisible upload crosses the elapsed budget by itself.
      }
    }
  };
  await renderer.prepareSceneGeometry(scene, camera, { budgetMs: 0.25, yieldFrame });
  assert.deepEqual([...new Set(boundaries)], [0, 1, 2]);
  assert.equal(submits(), 0);
  const last = writes.length;
  await renderer.prepareSceneGeometry(scene, camera, { yieldFrame });
  assert.equal(writes.length, last);
});

test('geometry staging defaults to animation frames and observes cancellation after its final write', async t => {
  const { canvas, device, writes, submits } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const geometry = createBoxGeometry3D(),
    material = createUnlitMaterial3D({});
  const { scene, camera } = view(new Mesh3D(geometry, material));
  const controller = new AbortController();
  const frames = [];
  for (const [key, value] of [
    [
      'requestAnimationFrame',
      callback => {
        const staged = writes.some(w => w.buffer.usage & 16);
        frames.push(staged);
        queueMicrotask(() => (staged ? controller.abort('leaving') : callback(performance.now())));
        return frames.length;
      }
    ],
    ['cancelAnimationFrame', () => {}]
  ]) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => (old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key)));
  }
  t.after(() => {
    renderer.dispose();
    geometry.dispose();
    material.dispose();
  });
  await assert.rejects(renderer.prepareSceneGeometry(scene, camera, { signal: controller.signal }), {
    code: 'WORLD3D_RESOURCE_FAILED'
  });
  assert.equal(frames[0], false);
  assert.equal(frames.at(-1), true);
  assert.equal(submits(), 0);
  assert.equal(renderer.render(scene, camera), true);
  assert.equal(writes.filter(w => w.buffer.usage & 16).length, 1);
});

test('VS05 shared geometry respects each draw budget and gives a dynamic normal the spare slot', async t => {
  for (const limit of [2, 3, 4]) {
    const { canvas, device, draws, writes } = gpuStandIn(t, { ...DEFAULT_LIMITS, maxVertexBuffers: limit });
    const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
    const geometry = fullGeometry(),
      material = fullMaterial(),
      normal = geometry.getAttribute('normal');
    normal.dynamic = true;
    const single = new Mesh3D(geometry, material);
    const { scene, camera } = view(single);
    try {
      renderer.render(scene, camera);
      const layout = readOf(draws.at(-1)).buffers;
      assert.equal(layout.length, limit);
      assert.ok(layout.length <= 4);
      normal.touch();
      writes.length = 0;
      renderer.render(scene, camera);
      assert.deepEqual(
        writes.filter(w => w.buffer.usage & 32).map(w => w.bytes.byteLength),
        [(limit === 2 ? 60 : 12) * geometry.vertexCount]
      );
      if (limit === 2) continue;
      const instances = new InstancedMesh3D(geometry, material, 2);
      scene.addChild(instances);
      renderer.render(scene, camera);
      for (const draw of draws.slice(-2)) {
        const read = readOf(draw);
        assert.ok(read.buffers.length <= limit);
        assert.deepEqual(
          read.buffers.flatMap(b => b.locations).sort((a, b) => a - b),
          shaderInputs(draw.pipeline.vertex.module.code)
        );
      }
      writes.length = 0;
      renderer.render(scene, camera);
      assert.deepEqual(
        writes.filter(w => w.buffer.usage & 32),
        []
      );
    } finally {
      renderer.dispose();
      geometry.dispose();
      material.dispose();
    }
  }
});

test('VS06 each renderer sees sparse setters, hidden rows, bulk edits and bounded history overflow', async t => {
  const geometry = createBoxGeometry3D({}),
    material = createUnlitMaterial3D({});
  const mesh = new InstancedMesh3D(geometry, material, 12, 4);
  mesh.setColorAt(0, 1, 1, 1);
  const { scene, camera } = view(mesh);
  const peers = [];
  try {
    for (let i = 0; i < 2; i++) {
      const { canvas, device, writes, draws } = gpuStandIn(t);
      const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
      renderer.render(scene, camera);
      const buffer = draws.at(-1).vertices.at(-1);
      const render = () => {
        writes.length = 0;
        assert.equal(renderer.render(scene, camera), true);
        return writes.filter(w => w.buffer === buffer).map(w => [w.offset, w.bytes.byteLength]);
      };
      peers.push({ renderer, render });
    }
    const [a, b] = peers;
    mesh.setMatrixAt(5, mesh.instanceMatrices.slice(0, 16));
    assert.deepEqual(a.render(), [[400, 64]]);
    mesh.setColorAt(7, 1, 0, 1, 0.5);
    mesh.setColorAt(7, 1, 0, 1, 1);
    assert.deepEqual(a.render(), [[624, 16]]);
    assert.deepEqual(b.render(), [
      [400, 64],
      [624, 16]
    ]);
    mesh.count = 3;
    mesh.setTransformAt(9, [1, 2, 3]);
    assert.deepEqual(a.render(), []);
    mesh.count = 12;
    assert.deepEqual(a.render(), [[240, 720]]);
    mesh.count = 4;
    mesh.setTransformAt(1, [0, 1, 0]);
    assert.deepEqual(a.render(), [[80, 64]]);
    mesh.count = 6;
    mesh.setColorAt(3, 1, 0, 0);
    mesh.setTransformAt(4, [1, 0, 0]);
    assert.deepEqual(a.render(), [
      [304, 16],
      [320, 160]
    ]);
    mesh.count = 12;
    mesh.instanceMatrices[12] = -1;
    mesh.instanceVersion++;
    mesh.setColorAt(2, 0, 1, 0);
    assert.deepEqual(a.render(), [[0, 960]]);
    for (let i = 0; i < 100; i++) mesh.setTransformAt(i % 12, [i % 3, 0, 0]);
    for (const peer of peers) {
      assert.deepEqual(peer.render(), [[0, 960]]);
      assert.deepEqual(peer.render(), []);
    }
  } finally {
    for (const peer of peers.reverse()) peer.renderer.dispose();
    geometry.dispose();
    material.dispose();
  }
});

test('VS07 changing hints, replacing indices and dropping temporary colors release every owned buffer once', async t => {
  const { canvas, device, buffers, draws, writes } = gpuStandIn(t, { ...DEFAULT_LIMITS, maxVertexBuffers: 4 });
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const geometry = fullGeometry(),
    material = fullMaterial(),
    mesh = new InstancedMesh3D(geometry, material, 4);
  const { scene, camera } = view(mesh);
  try {
    const render = () => {
      writes.length = 0;
      assert.equal(renderer.render(scene, camera), true);
      return readOf(draws.at(-1)).buffers.map(buffer => buffer.locations);
    };
    assert.deepEqual(render()[1], [4]);
    geometry.getAttribute('normal').dynamic = true;
    assert.deepEqual(render()[1], [1]);
    geometry.getAttribute('normal').dynamic = false;
    assert.deepEqual(render()[1], [4]);
    const index = geometry.index,
      replacement = index.data.slice().reverse();
    geometry.setIndex(replacement);
    assert.equal(geometry.index.version, index.version);
    render();
    assert.equal(writes.filter(w => w.buffer.usage & 16).length, 1);
    assert.deepEqual(
      writes.filter(w => w.buffer.usage & 32),
      []
    );
    mesh.setColorAt(2, 1, 0, 0);
    mesh.instanceColors = undefined;
    render();
    assert.deepEqual(
      writes.filter(w => w.buffer.usage & 32),
      []
    );
    const instance = draws.at(-1).vertices.at(-1);
    geometry.removeAttribute('color');
    render();
    geometry.dispose();
    for (const buffer of buffers.filter(b => b.usage & 32)) assert.equal(buffer.destroyed, buffer === instance ? 0 : 1);
  } finally {
    renderer.dispose();
    geometry.dispose();
    material.dispose();
  }
  for (const buffer of buffers.filter(b => b.usage & 32)) assert.equal(buffer.destroyed, 1);
});

test('VS08 a sparse shader location or an oversized instance stride fails before submit', async t => {
  for (const limits of [{ maxVertexAttributes: 12 }, { maxVertexBufferArrayStride: 64 }]) {
    const { canvas, device, submits } = gpuStandIn(t, { ...DEFAULT_LIMITS, ...limits });
    const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
    const geometry = createBoxGeometry3D({}),
      material = createUnlitMaterial3D({});
    const mesh = new InstancedMesh3D(geometry, material, 2);
    mesh.setColorAt(0, 1, 1, 1);
    const { scene, camera } = view(mesh);
    try {
      assert.throws(() => renderer.render(scene, camera), { code: 'WORLD3D_BUDGET' });
      assert.equal(submits(), 0);
      mesh.instanceColors = undefined;
      assert.equal(renderer.render(scene, camera), true);
      assert.equal(submits(), 1);
    } finally {
      renderer.dispose();
      geometry.dispose();
      material.dispose();
    }
  }
});

for (const edits of [64, 65]) {
  test(`VS09 dropping temporary colors after ${edits} edits preserves the uploaded matrices across count changes`, async t => {
    const { canvas, device, draws, writes } = gpuStandIn(t);
    const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
    const geometry = createBoxGeometry3D({}),
      material = createUnlitMaterial3D({}),
      mesh = new InstancedMesh3D(geometry, material, 12);
    const { scene, camera } = view(mesh);
    try {
      renderer.render(scene, camera);
      const buffer = draws.at(-1).vertices.at(-1);
      const render = () => {
        writes.length = 0;
        assert.equal(renderer.render(scene, camera), true);
        assert.equal(draws.at(-1).vertices.at(-1), buffer);
        return writes.filter(w => w.buffer === buffer).map(w => [w.offset, w.bytes.byteLength]);
      };
      for (let i = 0; i < edits; i++) mesh.setColorAt(i % 12, i % 2, 0, 1);
      mesh.instanceColors = undefined;
      mesh.count = 4;
      assert.deepEqual(render(), []);
      mesh.count = 12;
      assert.deepEqual(render(), []);
      // The discarded color edits must not force the next matrix setter into a full refresh.
      mesh.setTransformAt(9, [1, 0, 0]);
      assert.deepEqual(render(), [[576, 64]]);
    } finally {
      renderer.dispose();
      geometry.dispose();
      material.dispose();
    }
  });
}

/** Adjacent levels of detail reuse vertex attributes, but select different triangles. */
function coarseGeometry(near) {
  const far = new Geometry3D();
  for (const [name, attribute] of near.attributes) far.setAttribute(name, attribute);
  return far.setIndex([0, 1, 2]);
}

test('VS10 static streams belong to all their LODs, with one upload and charge, and private indices', async t => {
  const { canvas, device, buffers, writes } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const near = fullGeometry(),
    far = coarseGeometry(near),
    material = fullMaterial(),
    mesh = new Mesh3D(near, material);
  const { scene, camera } = view(mesh);
  const render = () => {
    writes.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    return writes.filter(w => w.buffer.usage & 32).map(w => w.buffer);
  };
  try {
    const original = render();
    assert.equal(original.length, 5, 'position, skin and three surface streams');
    const one = renderer.memory.byCategory.geometry;
    scene.addChild(new Mesh3D(far, material));
    assert.deepEqual(render(), []);
    assert.deepEqual(
      writes.filter(w => w.buffer.usage & 16).map(w => w.buffer.size),
      [8]
    );
    assert.deepEqual(renderer.memory.byCategory.geometry, { count: one.count + 1, bytes: one.bytes + 8 });
    for (const name of ['position', 'weights', 'uv']) near.getAttribute(name).touch();
    const changed = render();
    assert.equal(changed.length, 3);
    assert.ok(changed.every(buffer => original.includes(buffer)));
    assert.deepEqual(render(), []);

    const position = near.getAttribute('position'),
      uv = near.getAttribute('uv');
    far.setAttribute('position', new Attribute3D(position.data.slice(), 3));
    far.setAttribute('uv', new Attribute3D(uv.data.slice(), 2));
    const split = render();
    assert.equal(split.length, 2, 'only position and the entire interleaved UV stream split');
    assert.ok(split.every(buffer => !original.includes(buffer)));
    far.setAttribute('position', position).setAttribute('uv', uv);
    assert.deepEqual(render(), []);
    assert.ok(split.every(buffer => buffer.destroyed === 1));
    scene.removeChild(mesh);
    near.dispose();
    assert.ok(original.every(buffer => buffer.destroyed === 0));
    assert.deepEqual(render(), []);
    far.dispose();
    assert.deepEqual(renderer.memory.byCategory.geometry, { count: 0, bytes: 0 });
  } finally {
    renderer.dispose();
    near.dispose();
    far.dispose();
    material.dispose();
  }
  for (const buffer of buffers.filter(b => b.usage & (16 | 32))) assert.equal(buffer.destroyed, 1);
});

test('VS11 dynamic hints split and rejoin static streams, and a refused upload leaves the other LOD intact', async t => {
  const { canvas, device, buffers, writes } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const near = fullGeometry(),
    far = coarseGeometry(near),
    material = fullMaterial();
  const { scene, camera } = view(new Mesh3D(near, material), new Mesh3D(far, material));
  const render = () => {
    writes.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    return writes.filter(w => w.buffer.usage & 32);
  };
  try {
    const shared = render().map(w => w.buffer);
    const before = renderer.memory.byCategory.geometry;
    const dynamic = ['position', 'weights', 'color'].map(name => near.getAttribute(name));
    for (const attribute of dynamic) attribute.dynamic = true;
    render();
    for (const attribute of dynamic) attribute.touch();
    assert.equal(new Set(render().map(w => w.buffer)).size, 6);
    for (const attribute of dynamic) attribute.dynamic = false;
    render();
    assert.deepEqual(renderer.memory.byCategory.geometry, before);
    const previous = near.getAttribute('uv');
    far.setAttribute('uv', new Attribute3D(previous.data.slice(), 2));
    const write = device.queue.writeBuffer;
    device.queue.writeBuffer = (buffer, ...args) => {
      if (buffer.usage & 32) throw Error('refused split');
      write(buffer, ...args);
    };
    assert.throws(() => renderer.render(scene, camera), /refused split/);
    device.queue.writeBuffer = write;
    assert.deepEqual(renderer.memory.byCategory.geometry, before);
    assert.equal(render().length, 1);
    assert.equal(renderer.memory.byCategory.geometry.count, before.count + 1);
    far.setAttribute('uv', previous);
    assert.deepEqual(render(), []);
    assert.deepEqual(renderer.memory.byCategory.geometry, before);
    assert.ok(shared.some(buffer => !buffer.destroyed));
  } finally {
    renderer.dispose();
    near.dispose();
    far.dispose();
    material.dispose();
  }
  for (const buffer of buffers.filter(b => b.usage & (16 | 32))) assert.equal(buffer.destroyed, 1);
});

test('VS12 static streams are scoped to a renderer and remade on a restored device', async t => {
  const first = gpuStandIn(t),
    second = gpuStandIn(t),
    loss = Promise.withResolvers();
  first.device.lost = loss.promise;
  const a = await createWebGPURenderer3D({ canvas: first.canvas, device: first.device, shadows: false });
  const b = await createWebGPURenderer3D({ canvas: second.canvas, device: second.device, shadows: false });
  const near = createBoxGeometry3D({}),
    far = coarseGeometry(near),
    material = createStandardMaterial3D({});
  const { scene, camera } = view(new Mesh3D(near, material), new Mesh3D(far, material));
  try {
    a.render(scene, camera);
    b.render(scene, camera);
    const expected = { count: 5, bytes: 24 * (12 + 12 + 8) + 36 * 2 + 8 };
    assert.deepEqual(a.memory.byCategory.geometry, expected);
    assert.deepEqual(b.memory.byCategory.geometry, expected);
    loss.resolve({ message: 'device lost' });
    await loss.promise;
    assert.equal(a.memory.usedBytes, 0);
    assert.deepEqual(b.memory.byCategory.geometry, expected);
    await a.restoreDevice(second.device);
    a.render(scene, camera);
    assert.deepEqual(a.memory.byCategory.geometry, expected);
    b.dispose();
    assert.equal(a.render(scene, camera), true);
    assert.deepEqual(a.memory.byCategory.geometry, expected);
  } finally {
    a.dispose();
    b.dispose();
    near.dispose();
    far.dispose();
    material.dispose();
  }
  for (const buffer of first.buffers.filter(b => b.usage & (16 | 32))) assert.equal(buffer.destroyed, 0);
  for (const buffer of second.buffers.filter(b => b.usage & (16 | 32))) assert.equal(buffer.destroyed, 1);
});

test('instance transforms write one slot and preserve neighbours across sparse revision wrap', () => {
  const mesh = new InstancedMesh3D(createBoxGeometry3D(), createStandardMaterial3D(), 101);
  const expected = new Float32Array(16 * mesh.capacity);
  for (let i = 0; i < mesh.capacity; i++) {
    expected.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], i * 16);
  }
  assert.deepEqual(mesh.instanceMatrices, expected);
  const version = mesh.instanceVersion;
  for (let i = 0; i < 205; i++) {
    const slot = (i * 73) % mesh.capacity;
    const t = [i / 7, 5 - i, -0];
    const q = i % 2 ? [0.5, -0.5, 0.5, 0.5] : undefined;
    const scale = i % 3 ? [2, 1, -0.25] : 0.75;
    mesh.setTransformAt(slot, t, q, scale);
    mat4Compose(
      expected.subarray(slot * 16),
      t,
      q ?? [0, 0, 0, 1],
      Array.isArray(scale) ? scale : [scale, scale, scale]
    );
    assert.equal(mesh.instanceVersion, version + i + 1);
    assert.deepEqual(mesh.instanceMatrices, expected);
  }
  assert.throws(() => mesh.setTransformAt(mesh.capacity, [1, 2, 3]), World3DError);
  assert.deepEqual(mesh.instanceMatrices, expected);
});

test('matrix composition reads the translation before writing an overlapping destination', () => {
  const matrix = new Float32Array(16);
  matrix.set([3, 4, 5]);
  mat4Compose(matrix, matrix, [0, 0, 0, 1], [1, 2, 3]);
  assert.deepEqual(Array.from(matrix), [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 3, 0, 3, 4, 5, 1]);
  const mesh = new InstancedMesh3D(createBoxGeometry3D(), createStandardMaterial3D(), 2);
  const second = mesh.instanceMatrices.subarray(16);
  second.set([3, 4, 5]);
  mesh.setTransformAt(1, second, undefined, [1, 2, 3]);
  assert.deepEqual(second, matrix);
});

test('staging screen levels avoids custom sizing and keeps the current selection', async t => {
  const { canvas, device, writes } = gpuStandIn(t);
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false });
  const material = createUnlitMaterial3D({});
  const near = new Mesh3D(createBoxGeometry3D(), material),
    far = new Mesh3D(createBoxGeometry3D(), material);
  t.after(() => {
    renderer.dispose();
    near.geometry.dispose();
    far.geometry.dispose();
    material.dispose();
  });
  const lod = new Lod3D();
  lod.addScreenLevel(near, 0.3).addScreenLevel(far, 0.05);
  lod.radius = 2;
  lod.screenSizeFor = () => assert.fail('custom selector called during staging');
  const { scene, camera } = view(lod);
  await renderer.prepareSceneGeometry(scene, camera, { yieldFrame: async () => {} });
  assert.equal(lod.currentLevel, -1);
  for (const m of [near, far]) assert(writes.some(w => w.memory === m.geometry.getAttribute('position').data.buffer));
});
