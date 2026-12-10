// SPDX-License-Identifier: Apache-2.0
// Opt-in Node bench of the CPU cost of WebGPU World3D vertex uploads. It draws one large mesh that has every vertex
// attribute and one large instanced mesh with instance colours through the public entries, on a stand-in device that
// copies every queue.writeBuffer into a store of the buffer, as a browser copies the data into staging memory, and
// reports the median time render() takes after each kind of change with the bytes written. GPU upload and execution
// time are not measured, so the results compare the CPU work of packing and writing, not frame time.
//
// Usage: node tools/bench-world3d-uploads.mjs [--vertices 1048576] [--instances 262144] [--repeats 31]
import {
  Attribute3D,
  Geometry3D,
  InstancedMesh3D,
  Mesh3D,
  Scene3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

const options = { vertices: 1048576, instances: 262144, repeats: 31 };
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 2) {
  const name = args[i]?.slice(2),
    value = Number(args[i + 1]);
  if (!args[i]?.startsWith('--') || !Object.hasOwn(options, name) || !Number.isSafeInteger(value) || value < 1)
    throw new TypeError(
      'Usage: node tools/bench-world3d-uploads.mjs [--vertices 1048576] [--instances 262144] [--repeats 31]'
    );
  options[name] = value;
}

let written = 0,
  vertexBytes = 0;
/** A WebGPU device that keeps a store for each buffer and copies every write into it; everything else accepts any call. */
function standIn() {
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
  const device = new Proxy(
    {
      lost: new Promise(() => {}),
      limits: new Proxy({ maxTextureDimension2D: 8192 }, { get: (target, name) => target[name] ?? 2 ** 30 }),
      features: new Set(),
      queue: {
        writeBuffer(buffer, offset, data, dataOffset = 0, size) {
          const unit = ArrayBuffer.isView(data) ? data.BYTES_PER_ELEMENT : 1;
          const bytes = ArrayBuffer.isView(data)
            ? new Uint8Array(
                data.buffer,
                data.byteOffset + dataOffset * unit,
                (size ?? data.length - dataOffset) * unit
              )
            : new Uint8Array(data, dataOffset, size ?? data.byteLength - dataOffset);
          new Uint8Array(buffer.store, offset, bytes.length).set(bytes);
          written += bytes.length;
          if (buffer.usage & 32) vertexBytes += bytes.length;
        },
        writeTexture() {},
        submit() {},
        copyExternalImageToTexture() {}
      },
      createTexture: texture,
      createShaderModule: descriptor => ({ code: descriptor.code }),
      createBindGroup: descriptor => ({ descriptor }),
      createRenderPipeline: descriptor => ({ descriptor }),
      createRenderPipelineAsync: descriptor => Promise.resolve({ descriptor }),
      createBuffer: descriptor => ({
        size: descriptor.size,
        usage: descriptor.usage,
        store: new ArrayBuffer(descriptor.size),
        destroy() {},
        mapAsync: async () => {},
        getMappedRange: () => new ArrayBuffer(descriptor.size),
        unmap() {}
      }),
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
  return { canvas: { width: 32, height: 16, getContext: () => context }, device };
}

const filled = (length, value) => {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = value(i);
  return out;
};
const V = options.vertices;
const geometry = new Geometry3D();
const set = (name, size, value) => geometry.setAttribute(name, new Attribute3D(filled(V * size, value), size));
set('position', 3, i => (i % 97) * 0.01);
set('normal', 3, i => (i % 3 === 1 ? 1 : 0));
set('uv', 2, i => (i % 13) / 13);
set('tangent', 4, i => (i % 4 === 0 || i % 4 === 3 ? 1 : 0));
set('color', 4, i => (i % 5) / 5);
set('uv1', 2, i => (i % 11) / 11);
const joints = new Uint16Array(V * 4);
for (let i = 0; i < joints.length; i++) joints[i] = i % 4;
geometry.setAttribute('joints', new Attribute3D(joints, 4));
set('weights', 4, i => (i % 4 === 0 ? 1 : 0));
geometry.setIndex(new Uint32Array([0, 1, 2]));
const mesh = new Mesh3D(geometry, createStandardMaterial3D({ vertexColors: true }));
mesh.frustumCulled = false;
const crowd = new InstancedMesh3D(createBoxGeometry3D({}), createUnlitMaterial3D({}), options.instances, 4);
crowd.frustumCulled = false;
for (let i = 0; i < options.instances; i++) crowd.setColorAt(i, (i % 7) / 7, 0.5, 0.5, 1);
const scene = new Scene3D();
const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
camera.setPosition(0, 0, 8).lookAt(0, 0, 0);
scene.addChild(camera);
scene.addChild(mesh);
scene.addChild(crowd);

const gpu = Object.getOwnPropertyDescriptor(navigator, 'gpu');
Object.defineProperty(navigator, 'gpu', {
  configurable: true,
  value: { getPreferredCanvasFormat: () => 'rgba8unorm' }
});
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const measure = (renderer, change) => {
  const times = [],
    bytes = [],
    vertices = [];
  for (let r = 0; r < options.repeats; r++) {
    change(r);
    const prior = vertexBytes,
      before = written,
      start = performance.now();
    renderer.render(scene, camera);
    times.push(performance.now() - start);
    bytes.push(written - before);
    vertices.push(vertexBytes - prior);
  }
  return {
    milliseconds: Number(median(times).toFixed(3)),
    mebibytes: Number((median(bytes) / 1048576).toFixed(1)),
    vertexBytes: median(vertices)
  };
};
const results = {};
try {
  // The first render of a renderer packs and writes every stream; each repeat makes a new renderer.
  const first = [],
    firstBytes = [];
  for (let r = 0; r < Math.min(options.repeats, 7); r++) {
    const { canvas, device } = standIn();
    const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false, antialias: false });
    const before = written,
      start = performance.now();
    renderer.render(scene, camera);
    first.push(performance.now() - start);
    firstBytes.push(written - before);
    renderer.dispose();
  }
  results['first render'] = {
    milliseconds: Number(median(first).toFixed(3)),
    mebibytes: Number((median(firstBytes) / 1048576).toFixed(1))
  };
  const { canvas, device } = standIn();
  const renderer = await createWebGPURenderer3D({ canvas, device, shadows: false, antialias: false });
  renderer.render(scene, camera);
  const touch =
    (...names) =>
    () => {
      for (const name of names) geometry.getAttribute(name).touch();
    };
  results['nothing changed'] = measure(renderer, () => {});
  results.position = measure(renderer, touch('position'));
  results.color = measure(renderer, touch('color'));
  results.normal = measure(renderer, touch('normal'));
  results['uv and uv1'] = measure(renderer, touch('uv', 'uv1'));
  results.weights = measure(renderer, touch('weights'));
  results['every attribute'] = measure(
    renderer,
    touch('position', 'normal', 'uv', 'tangent', 'color', 'uv1', 'joints', 'weights')
  );
  // A set instance also has the render list compute the mesh's bounds again, which costs the same on every backend.
  const index = Math.min(5, crowd.capacity - 1),
    matrix = crowd.instanceMatrices.slice(0, 16);
  results['one instance matrix'] = measure(renderer, r => {
    matrix[12] = (r % 2) + 1;
    crowd.setMatrixAt(index, matrix);
  });
  results['one instance colour'] = measure(renderer, r => crowd.setColorAt(index, r % 2, 0.5, 0.75, 1));
  renderer.dispose();
} finally {
  if (gpu) Object.defineProperty(navigator, 'gpu', gpu);
  else delete navigator.gpu;
}
console.log(JSON.stringify({ node: process.version, ...options, results }, null, 2));
