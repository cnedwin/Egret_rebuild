// SPDX-License-Identifier: Apache-2.0
// Public CPU behavior. The small indexed plane makes both the first bad vertex and the first incomplete face visible.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Attribute3D, Geometry3D, createGeometry3D } from '@egret/engine/world3d';

const plane = () => ({
  positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
  uvs: [0, 0, 1, 0, 1, 1, 0, 1],
  indices: [0, 1, 2, 0, 2, 3]
});
const normals = Array(4).fill([0, 0, 1]).flat();
const invalid = detail => ({ code: 'WORLD3D_INPUT_INVALID', detail });
const finite = geometry => {
  for (const [name, attribute] of geometry.attributes) assert.ok(attribute.data.every(Number.isFinite), name);
};

test('geometry checks the stored float, including overflow and attributes supplied alongside normals', () => {
  for (const [name, size] of [['position', 3], ['uv', 2], ['normal', 3], ['color', 4]]) {
    for (const value of [NaN, Infinity, -Infinity, 1e100, -1e100]) {
      const input = { ...plane(), normals: normals.slice(), colors: new Float64Array(16) };
      input[name + 's'][size] = value;
      assert.throws(() => createGeometry3D(input), invalid(new RegExp(name + '.*vertex 1.*finite')));
    }
  }
  const input = plane();
  input.positions[3] = NaN;
  assert.throws(() => createGeometry3D(input), invalid(/position.*vertex 1.*finite/));
  assert.throws(() => createGeometry3D({ ...plane(), topology: 'triangle' }), invalid(/topology/));
});

test('triangle tails are rejected at their first corner with or without indices and explicit normals', () => {
  for (const count of [4, 5]) {
    for (const explicit of [false, true]) {
      const input = plane();
      if (explicit) input.normals = normals.slice();
      input.indices.length = count;
      assert.throws(() => createGeometry3D(input), invalid(/incomplete triangle.*index 3/));
      delete input.indices;
      if (count === 5) {
        input.positions.push(0, 0, 0);
        input.uvs.push(0, 0);
        input.normals?.push(0, 0, 1);
      }
      assert.throws(() => createGeometry3D(input), invalid(/incomplete triangle.*vertex 3/));
    }
  }
});

test('points, line pairs, open strips, empty draws and complete degenerate faces stay legal', () => {
  for (const [topology, count] of [['points', 1], ['lines', 4], ['line-strip', 5]]) {
    const input = { ...plane(), topology };
    input.indices.length = count;
    const geometry = createGeometry3D(input).computeNormals().computeTangents();
    assert.equal(geometry.drawCount, count);
    assert.equal(geometry.getAttribute('normal'), undefined);
    assert.equal(geometry.getAttribute('tangent'), undefined);
    assert.equal(createGeometry3D({ positions: new Float32Array(count * 3), topology }).drawCount, count);
  }
  assert.throws(() => createGeometry3D({ ...plane(), topology: 'lines', indices: [1, 2, 3] }), invalid(/line.*index 2/));
  assert.equal(createGeometry3D({ ...plane(), indices: [] }).drawCount, 0);
  const flat = createGeometry3D({ ...plane(), indices: [0, 0, 0, 1, 2, 3] }).computeTangents();
  finite(flat);
  const good = createGeometry3D(plane()).computeTangents();
  assert.deepEqual([...good.getAttribute('normal').data], normals);
  assert.deepEqual([...good.getAttribute('tangent').data], Array(4).fill([1, 0, 0, 1]).flat());
});

test('replacement is transactional and both derivations recheck borrowed inputs before publishing', () => {
  const geometry = createGeometry3D(plane()).computeTangents();
  const before = [...geometry.attributes], index = geometry.index, layout = geometry.layoutVersion;
  const bad = new Float32Array(16);
  bad[7] = Infinity;
  assert.throws(() => geometry.setAttribute('tangent', new Attribute3D(bad, 4)), invalid(/tangent.*vertex 1.*finite/));
  assert.throws(() => geometry.setIndex([0, 1, 2, 1]), invalid(/incomplete triangle.*index 3/));
  assert.throws(() => geometry.setIndex([0, 1, 65536]), invalid(/index 2.*out of range/));
  for (const [name, methods] of [
    ['position', ['computeNormals', 'computeTangents']],
    ['uv', ['computeTangents']],
    ['normal', ['computeTangents']],
    ['index', ['computeNormals', 'computeTangents']]
  ]) {
    const data = (name === 'index' ? index : geometry.getAttribute(name)).data;
    const old = data[2];
    data[2] = name === 'index' ? 4 : NaN;
    for (const method of methods) assert.throws(() => geometry[method](), invalid(new RegExp(name)));
    data[2] = old;
  }
  assert.equal(geometry.layoutVersion, layout);
  assert.equal(geometry.index, index);
  for (const [name, attribute] of before) assert.equal(geometry.getAttribute(name), attribute);
  geometry.setIndex(undefined);
  assert.throws(() => geometry.computeNormals(), invalid(/incomplete triangle.*vertex 3/));
  assert.throws(() => geometry.computeTangents(), invalid(/incomplete triangle.*vertex 3/));
  geometry.setIndex(index.data);
  finite(geometry.computeNormals().computeTangents());
});

test('bad in-place edits cannot advance versions or reach a draw, then a corrected touch unblocks the mesh', () => {
  const geometry = createGeometry3D(plane()).computeTangents();
  for (const [name, attribute] of [...geometry.attributes, ['index', geometry.index]]) {
    const old = attribute.data[0], version = attribute.version;
    attribute.data[0] = name === 'index' ? 4 : NaN;
    const error = invalid(new RegExp(name + '.*0'));
    assert.throws(() => attribute.touch(), error);
    assert.equal(attribute.version, version);
    assert.throws(() => geometry.drawCount, error);
    attribute.data[0] = old;
    attribute.touch();
    assert.equal(attribute.version, version + 1);
    assert.equal(geometry.drawCount, 6);
  }
  finite(geometry);
});

test('low-level assembly allows indices after positions and refuses stale indices and mismatched tangent inputs', () => {
  const geometry = new Geometry3D().setAttribute('position', new Attribute3D(new Float32Array(12), 3));
  geometry.setIndex([0, 1, 3]).computeNormals();
  geometry.setAttribute('uv', new Attribute3D(new Float32Array(6), 2));
  assert.throws(() => geometry.computeTangents(), invalid(/uv.*count/));
  geometry.setAttribute('position', new Attribute3D(new Float32Array(9), 3));
  assert.throws(() => geometry.computeNormals(), invalid(/index 2.*out of range/));
  assert.throws(() => geometry.drawCount, invalid(/index 2.*out of range/));
  geometry.setIndex([0, 1, 2]).computeNormals().computeTangents();
  finite(geometry);
});

test('finite input with overflowing normal or tangent arithmetic cannot replace a valid frame', () => {
  const geometry = createGeometry3D(plane()).computeTangents();
  const previous = geometry.getAttribute('normal'), tangent = geometry.getAttribute('tangent');
  const p = geometry.getAttribute('position').data;
  p[3] = p[7] = 1e30;
  assert.throws(() => geometry.computeNormals(), invalid(/normal.*vertex.*finite/));
  assert.equal(geometry.getAttribute('normal'), previous);
  const uv = geometry.getAttribute('uv').data;
  uv[2] = 1e-20;
  assert.throws(() => geometry.computeTangents(), invalid(/tangent.*vertex.*finite/));
  assert.equal(geometry.getAttribute('tangent'), tangent);
});

test('a rejected shared edit blocks both owners, with no static vertex reads between edits', () => {
  const data = new Float32Array(plane().positions);
  const position = new Attribute3D(data, 3);
  let reads = 0;
  Object.defineProperty(position, 'data', {
    get() {
      reads++;
      return data;
    }
  });
  const owners = [[0, 1, 2], [0, 2, 3]].map(indices =>
    new Geometry3D().setAttribute('position', position).setIndex(indices)
  );
  const other = createGeometry3D(plane());
  data[1] = Infinity;
  assert.throws(() => position.touch(), invalid(/position.*vertex 0.*component 1/));
  for (const owner of owners) assert.throws(() => owner.drawCount, invalid(/position/));
  assert.equal(other.drawCount, 6);
  data[1] = 0;
  position.touch();
  const ready = reads;
  for (let frame = 0; frame < 100; frame++)
    for (const owner of owners) assert.equal(owner.drawCount, 3);
  assert.equal(reads, ready);
});

test('a mirrored seam rejects a damaged morph source before growing any attribute', () => {
  const geometry = createGeometry3D({ ...plane(), uvs: [0, 0, 1, 0, 1, 1, 1, 0] });
  const deltas = new Float32Array(12);
  geometry.setMorphTargets([{ name: 'wave', position: deltas }]);
  const before = geometry.layoutVersion;
  deltas[2] = NaN;
  assert.throws(() => geometry.computeTangents(), invalid(/morph position.*vertex 0/));
  assert.equal(geometry.layoutVersion, before);
  assert.equal(geometry.vertexCount, 4);
  deltas[2] = 0;
  assert.equal(geometry.computeTangents().vertexCount, 6);
  finite(geometry);
});

test('a rejected morph edit blocks all geometries using the damaged array and no unrelated mesh', () => {
  for (const field of ['position', 'normal']) {
    const shared = new Float32Array(12);
    const targets = [{ name: 'sway', [field]: shared }];
    const owners = [createGeometry3D(plane()), createGeometry3D(plane())];
    for (const g of owners) {
      g.setMorphTargets(targets);
      assert.equal(g.drawCount, 6);
    }
    const other = createGeometry3D(plane()).setMorphTargets([{ name: 'other', position: new Float32Array(12) }]);
    assert.equal(other.drawCount, 6);
    const error = invalid(new RegExp('morph ' + field + '.*vertex 0'));
    shared[0] = NaN;
    assert.throws(() => owners[0].setMorphTargets(targets), error);
    for (const g of owners) assert.throws(() => g.drawCount, error);
    assert.throws(() => other.setMorphTargets(targets), error);
    assert.equal(other.drawCount, 6);
    owners[0].setMorphTargets([]);
    assert.equal(owners[0].drawCount, 6);
    assert.throws(() => owners[1].drawCount, error);
    shared[0] = 0;
    owners[1].setMorphTargets(targets);
    assert.equal(owners[1].drawCount, 6);
  }
});

test('a visibility stream can select complete index subviews while preserving validation and storage width', () => {
  for (const Kind of [Uint16Array, Uint32Array]) {
    const g = createGeometry3D(plane());
    const full = new Kind([0, 1, 2, 0, 2, 3]);
    g.setIndex(full);
    const index = g.index;
    const active = full.slice();
    const layout = g.layoutVersion;
    for (const count of [3, 0, 6]) {
      const version = index.version;
      index.data = active.subarray(0, count);
      index.touch();
      assert.equal(index.version, version + 1);
      assert.equal(g.layoutVersion, layout);
      assert.equal(g.drawCount, count);
      assert.equal(index.count, count);
    }
    index.data = active.subarray(0, 4);
    index.touch();
    assert.throws(() => g.drawCount, invalid(/incomplete triangle.*index 3/));
    index.data = new Kind([0, 1, 4]);
    const previous = index.version;
    assert.throws(() => index.touch(), invalid(/index 2.*out of range/));
    assert.equal(index.version, previous);
    assert.throws(() => g.drawCount, invalid(/index 2.*out of range/));
    index.data = new Float32Array(3);
    assert.throws(() => index.touch(), invalid(/index.*type/));
    index.data = new Kind(9);
    assert.throws(() => index.touch(), invalid(/index.*length/));
    index.data = full;
    index.touch();
    assert.equal(g.drawCount, 6);
  }
});

test('touch rejects resized attributes and indices without changing their versions', () => {
  const positions = new ArrayBuffer(48, { maxByteLength: 60 });
  const position = new Attribute3D(new Float32Array(positions), 3);
  const indices = new ArrayBuffer(6, { maxByteLength: 12 });
  new Uint16Array(indices).set([0, 1, 3]);
  const geometry = new Geometry3D().setAttribute('position', position).setIndex(new Uint16Array(indices));
  assert.equal(geometry.drawCount, 3);
  for (const length of [36, 40, 60]) {
    positions.resize(length);
    assert.throws(() => position.touch(), invalid(/position.*length/));
    assert.equal(position.version, 1);
    assert.throws(() => geometry.drawCount, invalid(/position.*length/));
  }
  geometry.setAttribute('position', new Attribute3D(new Float32Array(9), 3));
  assert.throws(() => geometry.drawCount, invalid(/index 2.*out of range/));
  geometry.setIndex([0, 1, 2]);
  assert.equal(geometry.drawCount, 3);
  new Uint16Array(indices)[2] = 2;
  geometry.setIndex(new Uint16Array(indices));
  indices.resize(12);
  assert.throws(() => geometry.index.touch(), invalid(/index.*length/));
  assert.throws(() => geometry.drawCount, invalid(/index.*length/));
  geometry.setIndex(new Uint16Array(indices));
  assert.equal(geometry.drawCount, 6);
});

test('a draw checks vertex layout after changes while permitting staged replacement and custom data', () => {
  const attr = (count, size) => new Attribute3D(new Float32Array(count * size), size);
  for (const [name, size] of [['uv', 2], ['uv1', 2], ['normal', 3], ['color', 4], ['tangent', 4], ['joints', 4], ['weights', 4]]) {
    const g = new Geometry3D().setAttribute(name, attr(4, size)).setAttribute('position', attr(4, 3));
    g.setIndex([0, 1, 2]);
    assert.equal(g.drawCount, 3);
    g.setAttribute('position', attr(3, 3));
    assert.throws(() => g.drawCount, invalid(new RegExp(name + '.*count')));
    g.setAttribute(name, attr(3, size)).setAttribute('custom', attr(1, 1));
    assert.equal(g.drawCount, 3);
    g.setAttribute(name, attr(2, size));
    assert.throws(() => g.drawCount, invalid(new RegExp(name + '.*count')));
    g.removeAttribute(name);
    assert.equal(g.drawCount, 3);
  }
  const g = new Geometry3D().setAttribute('position', attr(4, 3)).setIndex([0, 1, 2]);
  g.setMorphTargets([{ name: 'sway', normal: new Float32Array(12) }]);
  assert.equal(g.drawCount, 3);
  g.setAttribute('position', attr(3, 3));
  assert.throws(() => g.drawCount, invalid(/morph.*length/));
  g.setMorphTargets([{ name: 'sway', normal: new Float32Array(9) }]);
  assert.equal(g.drawCount, 3);
});

test('overlapping morph views recover together and changed target lengths invalidate a checked layout', () => {
  const buffer = new ArrayBuffer(48, { maxByteLength: 60 });
  const left = new Float32Array(buffer), right = new Float32Array(buffer);
  const bind = position => [{ name: 'sway', position }];
  const a = createGeometry3D(plane()).setMorphTargets(bind(left));
  const b = createGeometry3D(plane()).setMorphTargets(bind(right));
  assert.equal(a.drawCount, 6);
  assert.equal(b.drawCount, 6);
  left[11] = Infinity;
  assert.throws(() => a.setMorphTargets(bind(left)), invalid(/morph position/));
  let first;
  assert.throws(() => b.drawCount, error => {
    first = error;
    return error.code === 'WORLD3D_INPUT_INVALID';
  });
  for (let frame = 0; frame < 100; frame++) assert.throws(() => b.drawCount, error => error === first);
  left[11] = 0;
  a.setMorphTargets(bind(left));
  assert.equal(b.drawCount, 6);
  buffer.resize(36);
  assert.throws(() => a.setMorphTargets(bind(left)), invalid(/morph.*length/));
  for (const owner of [a, b]) assert.throws(() => owner.drawCount, invalid(/morph.*length/));
});
