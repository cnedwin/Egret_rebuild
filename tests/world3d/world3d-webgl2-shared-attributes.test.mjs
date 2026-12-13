// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Attribute3D,
  Geometry3D,
  InstancedMesh3D,
  Mesh3D,
  Scene3D,
  createPerspectiveCamera3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';

const position = () => new Attribute3D(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3);
const geometry = attribute => new Geometry3D().setAttribute('position', attribute);
const empty = {
  vertexBuffers: 0,
  vertexBytes: 0,
  indexBuffers: 0,
  indexBytes: 0,
  sharedVertexBytes: 0,
  totalBytes: 0
};

// Record actual buffer writes and VAO bindings at the renderer's public canvas boundary.
function fixture(t) {
  const canvas = new EventTarget(),
    arrays = [],
    writes = [],
    draws = [],
    deleted = [],
    bindings = new Map();
  let vao = null,
    lost = false;
  const methods = {
    drawingBufferWidth: 32,
    drawingBufferHeight: 32,
    getProgramParameter: (_program, parameter) => parameter !== gl.ACTIVE_UNIFORMS,
    getUniformBlockIndex: () => gl.INVALID_INDEX,
    drawElements: () => draws.push(vao),
    drawElementsInstanced: () => draws.push(vao),
    MAX_TEXTURE_SIZE: 0x0d33,
    ARRAY_BUFFER: 0x8892,
    ELEMENT_ARRAY_BUFFER: 0x8893,
    STATIC_DRAW: 0x88e4,
    DYNAMIC_DRAW: 0x88e8,
    getParameter: parameter => (parameter === gl.MAX_TEXTURE_SIZE ? 1024 : null),
    getExtension: () => null,
    isContextLost: () => lost,
    createVertexArray() {
      const array = { attributes: new Map() };
      arrays.push(array);
      return array;
    },
    bindVertexArray(array) {
      vao = array;
    },
    createBuffer: () => ({}),
    bindBuffer(target, buffer) {
      bindings.set(target, buffer);
      if (target === gl.ELEMENT_ARRAY_BUFFER && vao) vao.index = buffer;
    },
    bufferData(target, data, usage) {
      writes.push({ buffer: bindings.get(target), data, usage });
    },
    bufferSubData(target, offset, data) {
      writes.push({ buffer: bindings.get(target), data, offset });
    },
    vertexAttribPointer(location) {
      vao.attributes.set(location, bindings.get(gl.ARRAY_BUFFER));
    },
    disableVertexAttribArray(location) {
      vao.attributes.delete(location);
    },
    deleteVertexArray(array) {
      assert.ok(!array.deleted, 'each VAO is retired once');
      array.deleted = true;
    },
    deleteBuffer(buffer) {
      assert.ok(!deleted.includes(buffer), 'each handle is released once');
      deleted.push(buffer);
    }
  };
  const constants = new Map();
  const gl = new Proxy(methods, {
    get(target, name) {
      if (name in target) return target[name];
      if (typeof name !== 'string') return undefined;
      if (!/^[A-Z][A-Z0-9_]*$/.test(name)) return () => ({});
      if (!constants.has(name)) constants.set(name, 0x10000 + constants.size);
      return constants.get(name);
    }
  });
  canvas.getContext = () => gl;
  const renderer = createWebGL2Renderer3D({ canvas });
  t.after(() => renderer.dispose());
  return {
    renderer,
    gl,
    arrays,
    writes,
    draws,
    deleted,
    prepare: (...items) => renderer.prepareGeometries(items, { maxPerSlice: 1 }),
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

test('World3D WebGL2 shares static vertices across slices while each VAO retains its own indices', async t => {
  const f = fixture(t),
    p = position(),
    a = geometry(p).setIndex([0, 1, 2]),
    b = geometry(p).setIndex([1, 0, 2]);
  await f.prepare(a, b);
  assert.equal(f.writes.length, 3);
  assert.equal(f.arrays.length, 2);
  const vertex = f.writes[0].buffer;
  for (const vao of f.arrays) assert.equal(vao.attributes.get(0), vertex);
  assert.notEqual(f.arrays[0].index, f.arrays[1].index);
  assert.deepEqual(f.renderer.geometryMemory, {
    vertexBuffers: 1,
    vertexBytes: 36,
    indexBuffers: 2,
    indexBytes: 12,
    sharedVertexBytes: 36,
    totalBytes: 48
  });
  p.touch();
  await Promise.all([f.prepare(a), f.prepare(b)]);
  assert.equal(f.writes.length, 4);
  assert.equal(f.writes[3].buffer, vertex);
  assert.equal(f.writes[3].offset, 0);
  a.dispose();
  assert.deepEqual(f.deleted, [f.arrays[0].index]);
  assert.equal(f.renderer.geometryMemory.sharedVertexBytes, 0);
  assert.equal(f.renderer.geometryMemory.totalBytes, 42);
  b.dispose();
  assert.ok(f.deleted.includes(vertex));
  assert.deepEqual(f.renderer.geometryMemory, empty);
});

test('World3D WebGL2 detaches a replacement without overwriting other users and counts each slot', async t => {
  const f = fixture(t),
    p = position(),
    a = geometry(p).setAttribute('normal', p),
    b = geometry(p);
  await f.prepare(a, b);
  assert.equal(f.renderer.geometryMemory.sharedVertexBytes, 72);
  const next = new Attribute3D(p.data, 3);
  a.removeAttribute('normal').setAttribute('position', next);
  await f.prepare(a, b);
  assert.equal(f.writes.length, 2, 'distinct attributes can version the same typed array independently');
  assert.notEqual(f.writes[0].buffer, f.writes[1].buffer);
  assert.ok(f.arrays[0].deleted, 'a disabled slot cannot retain a stale binding');
  assert.equal(f.arrays[2].attributes.get(0), f.writes[1].buffer);
  assert.equal(f.arrays[1].attributes.get(0), f.writes[0].buffer);
  a.setAttribute('position', p);
  await f.prepare(a);
  assert.deepEqual(f.deleted, [f.writes[1].buffer]);
  assert.equal(f.writes.length, 2);
  assert.equal(f.arrays[2].attributes.get(0), f.writes[0].buffer);
  f.renderer.dispose();
  assert.equal(f.deleted.length, 2);
  assert.deepEqual(f.renderer.geometryMemory, empty);
});

test('World3D WebGL2 reuses a sole allocation without leaving its previous key in the shared cache', async t => {
  const f = fixture(t),
    old = position(),
    next = position(),
    a = geometry(old),
    b = geometry(old),
    c = geometry(next);
  await f.prepare(a);
  a.setAttribute('position', next);
  await f.prepare(a, b, c);
  assert.equal(f.writes.length, 3);
  assert.equal(f.writes[1].buffer, f.writes[0].buffer);
  assert.equal(f.writes[1].offset, 0);
  assert.notEqual(f.writes[2].buffer, f.writes[0].buffer);
  assert.equal(f.arrays[2].attributes.get(0), f.writes[0].buffer);
  assert.equal(f.renderer.geometryMemory.totalBytes, 72);
  assert.equal(f.renderer.geometryMemory.sharedVertexBytes, 36);
  a.dispose();
  c.dispose();
  assert.deepEqual(f.deleted, [f.writes[0].buffer]);
  assert.equal(f.renderer.geometryMemory.totalBytes, 36);
});

test('World3D WebGL2 keeps dynamic bindings private, including changes to the usage hint', async t => {
  const f = fixture(t),
    p = position(),
    a = geometry(p),
    b = geometry(p);
  await f.prepare(a, b);
  p.dynamic = true;
  await f.prepare(a, b);
  assert.equal(f.renderer.geometryMemory.vertexBuffers, 2);
  assert.equal(f.renderer.geometryMemory.sharedVertexBytes, 0);
  assert.notEqual(f.arrays[0].attributes.get(0), f.arrays[1].attributes.get(0));
  assert.equal(f.writes.filter(write => write.usage === f.gl.DYNAMIC_DRAW).length, 2);
  p.touch();
  await f.prepare(a, b);
  assert.equal(f.writes.filter(write => write.offset === 0).length, 2);
  p.dynamic = false;
  await f.prepare(b, a);
  assert.equal(f.renderer.geometryMemory.vertexBuffers, 1);
  assert.equal(f.arrays[0].attributes.get(0), f.arrays[1].attributes.get(0));
});

test('World3D WebGL2 scopes shared buffers to a renderer and one context generation', async t => {
  const first = fixture(t),
    other = fixture(t),
    p = position(),
    a = geometry(p),
    b = geometry(p);
  await Promise.all([first.prepare(a, b), other.prepare(a, b)]);
  assert.equal(first.writes.length, 1);
  assert.equal(other.writes.length, 1);
  first.lose();
  assert.deepEqual(first.renderer.geometryMemory, empty);
  assert.equal(other.renderer.geometryMemory.totalBytes, 36);
  first.restore();
  await first.prepare(b, a);
  assert.equal(first.writes.length, 2);
  assert.notEqual(first.writes[0].buffer, first.writes[1].buffer);
  a.dispose();
  b.dispose();
  assert.deepEqual(first.deleted, [first.writes[1].buffer]);
  assert.deepEqual(other.deleted, [other.writes[0].buffer]);
  assert.deepEqual(first.renderer.geometryMemory, empty);
  assert.deepEqual(other.renderer.geometryMemory, empty);
});

test('World3D WebGL2 retries a failed shared upload without charging or retaining extra references', async t => {
  const f = fixture(t),
    p = position(),
    a = geometry(p),
    b = geometry(p),
    original = f.gl.bufferData;
  f.gl.bufferData = () => {
    throw new Error('failed upload');
  };
  await assert.rejects(f.prepare(a), /failed upload/);
  assert.deepEqual(f.renderer.geometryMemory, empty);
  f.gl.bufferData = original;
  await f.prepare(b, a);
  assert.equal(f.writes.length, 1);
  assert.equal(f.renderer.geometryMemory.sharedVertexBytes, 36);
  a.dispose();
  b.dispose();
  assert.deepEqual(f.deleted, [f.writes[0].buffer]);
});

test('World3D WebGL2 refreshes instance and wireframe VAOs when static sharing changes', async t => {
  const f = fixture(t),
    p = position(),
    a = geometry(p).setIndex([0, 1, 2]),
    b = geometry(p).setIndex([0, 2, 1]),
    solid = createUnlitMaterial3D({}),
    wire = createUnlitMaterial3D({ wireframe: true }),
    scene = new Scene3D(),
    camera = createPerspectiveCamera3D({ aspect: 1 });
  camera.setPosition(0, 0, 5).lookAt(0, 0, 0);
  scene.addChild(new InstancedMesh3D(a, solid, 2));
  scene.addChild(new Mesh3D(b, wire));
  await f.prepare(a, b);
  const render = () => {
    f.draws.length = 0;
    assert.equal(f.renderer.render(scene, camera), true);
    assert.equal(f.draws.length, 2);
    assert.equal(f.renderer.geometryMemory.indexBytes, 24, 'two triangles and one set of edges');
    return f.draws.map(vao => vao.attributes.get(0));
  };
  const shared = f.writes[0].buffer;
  assert.ok(render().every(buffer => buffer === shared));
  assert.equal(f.writes.filter(write => write.data === p.data).length, 1);
  p.dynamic = true;
  const split = render();
  assert.ok(split.every(buffer => buffer && buffer !== shared));
  assert.notEqual(split[0], split[1]);
  assert.ok(f.deleted.includes(shared));
  p.dynamic = false;
  const joined = render();
  assert.equal(joined[0], joined[1]);
  assert.ok(!split.includes(joined[0]));
  assert.equal(f.renderer.geometryMemory.totalBytes, 60, 'instance matrices are excluded');
  assert.equal(f.writes.filter(write => write.data?.length === 32).length, 1, 'retain instance matrices on rebind');
  a.dispose();
  b.dispose();
  assert.ok(
    f.draws.every(vao => vao.deleted),
    'all referencing VAOs retire with their geometries'
  );
  assert.deepEqual(f.renderer.geometryMemory, empty);
});
