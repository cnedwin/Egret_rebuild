// SPDX-License-Identifier: Apache-2.0
// Which logical GPU buffers each World3D renderer writes again after an edit, as a table: edits down the side, buffers
// across the top. Each backend is checked against the table, not against the other, so the same stale key written
// twice cannot pass. The stand-ins of tests/fixtures/world3d-recording.mjs record the writes through the public
// entries; a cell the table leaves out is not asserted.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InstancedMesh3D,
  Mesh3D,
  Scene3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';

/** true: written again; false: not written. */
const TABLE = {
  'position edited in place and touched': {
    edit: ({ wire }) => {
      const position = wire.geometry.getAttribute('position');
      position.data[0] += 0.25;
      position.touch();
    },
    expect: { vertex: true, index: false, wire: false, instances: false }
  },
  'index edited in place and touched': {
    edit: ({ wire }) => {
      const index = wire.geometry.index;
      [index.data[1], index.data[2]] = [index.data[2], index.data[1]];
      index.touch();
    },
    expect: { vertex: false, index: true, wire: true, instances: false }
  },
  'index replaced with setIndex': {
    edit: ({ wire }) => wire.geometry.setIndex(Array.from(wire.geometry.index.data).reverse()),
    expect: { index: true, wire: true, instances: false }
  },
  'geometry touched': {
    edit: ({ wire }) => wire.geometry.touch(),
    expect: { wire: true, instances: false }
  },
  'instance matrix set with setMatrixAt': {
    edit: ({ instanced }) => instanced.setMatrixAt(1, [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 1, 0, 0, 1]),
    expect: { vertex: false, index: false, wire: false, instances: true }
  },
  'instance arrays edited and instanceVersion raised': {
    edit: ({ instanced }) => {
      instanced.instanceMatrices[12] = 3;
      instanced.instanceVersion++;
    },
    expect: { vertex: false, index: false, wire: false, instances: true }
  }
};
/** Cells that are still wrong, with the finding that repairs them; each must still be observed as wrong. */
const STALE = [];

function scene() {
  const root = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
  root.addChild(camera);
  const wire = new Mesh3D(createBoxGeometry3D({}), createUnlitMaterial3D({ wireframe: true }));
  wire.setPosition(-1.5, 0, 0);
  const instanced = new InstancedMesh3D(createBoxGeometry3D({}), createStandardMaterial3D({}), 4);
  for (let i = 0; i < 4; i++) instanced.setTransformAt(i, [1 + i * 0.5, 0, 0], undefined, 0.3);
  root.addChild(wire);
  root.addChild(instanced);
  return { root, camera, wire, instanced };
}

/** The logical buffers a list of recorded writes touched. */
function written(uploads, { wire, instanced }, gpu) {
  const columns = new Set();
  const indices = wire.geometry.drawCount;
  const attributes = new Set([...wire.geometry.attributes.values()].map(attribute => attribute.data));
  for (const upload of uploads) {
    if (upload.buffer === undefined) continue;
    const instance = gpu
      ? upload.source === instanced.instanceMatrices.buffer
      : upload.source === instanced.instanceMatrices || upload.source === instanced.instanceColors;
    if (instance) columns.add('instances');
    else if (gpu ? upload.buffer.usage & 16 : upload.target === 'ELEMENT_ARRAY_BUFFER') {
      const elements = gpu ? upload.data.byteLength / 4 : upload.data.length;
      if (elements === indices * 2) columns.add('wire');
      else if (elements <= indices) columns.add('index');
      else if (gpu && upload.data.byteLength <= indices * 2 + 2) columns.add('index');
    } else if (gpu ? upload.buffer.usage & 32 : attributes.has(upload.source)) columns.add('vertex');
  }
  return columns;
}

async function backends(t) {
  const gl = recordingGL();
  const webgl2 = createWebGL2Renderer3D({ canvas: gl.canvas, antialias: false });
  const gpu = recordingGPU(t);
  const webgpu = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, antialias: false });
  return [
    { name: 'webgl2', renderer: webgl2, recorder: gl, gpu: false },
    { name: 'webgpu', renderer: webgpu, recorder: gpu, gpu: true }
  ];
}

for (const [row, { edit, expect }] of Object.entries(TABLE)) {
  test(`UK ${row}: each backend writes again exactly the buffers the table names`, async t => {
    for (const backend of await backends(t)) {
      const made = scene();
      assert.equal(backend.renderer.render(made.root, made.camera), true);
      const first = written(backend.recorder.take().uploads, made, backend.gpu);
      for (const column of ['vertex', 'index', 'wire', 'instances'])
        assert.ok(first.has(column), `${backend.name} wrote ${column} in the first frame`);
      edit(made);
      assert.equal(backend.renderer.render(made.root, made.camera), true);
      const taken = backend.recorder.take();
      assert.deepEqual(taken.refusals, [], backend.name);
      const again = written(taken.uploads, made, backend.gpu);
      for (const [column, expected] of Object.entries(expect)) {
        const stale = STALE.find(item => item.row === row && item.column === column);
        if (stale) {
          assert.equal(
            again.has(column),
            !expected,
            `${backend.name} ${column}: ${stale.finding} no longer holds; remove it`
          );
          continue;
        }
        assert.equal(again.has(column), expected, `${backend.name} ${column} after "${row}"`);
      }
    }
  });
}

test('UK the edge list both backends upload follows an index edited in place', async t => {
  for (const backend of await backends(t)) {
    const made = scene();
    assert.equal(backend.renderer.render(made.root, made.camera), true);
    backend.recorder.take();
    const index = made.wire.geometry.index;
    [index.data[0], index.data[1]] = [index.data[1], index.data[0]];
    index.touch();
    assert.equal(backend.renderer.render(made.root, made.camera), true);
    const lines = [];
    for (let t = 0; t + 2 < index.data.length; t += 3) {
      const [a, b, c] = [index.data[t], index.data[t + 1], index.data[t + 2]];
      lines.push(a, b, b, c, c, a);
    }
    const uploads = backend.recorder
      .take()
      .uploads.filter(upload =>
        backend.gpu
          ? upload.buffer?.usage & 16 && upload.data.byteLength === lines.length * 4
          : upload.target === 'ELEMENT_ARRAY_BUFFER' && upload.data.length === lines.length
      );
    assert.equal(uploads.length, 1, backend.name);
    const data = backend.gpu
      ? new Uint32Array(uploads[0].data.buffer, uploads[0].data.byteOffset, lines.length)
      : uploads[0].data;
    assert.deepEqual(Array.from(data), lines, backend.name);
  }
});
