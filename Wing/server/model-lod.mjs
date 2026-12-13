// SPDX-License-Identifier: Apache-2.0
// The portable compiler and Wing's worker supply their own public World3D entry.
// The cache keeps compact indices, never a project path, image, SDK object or source buffer.
import { createHash } from 'node:crypto';

export const maxModelBytes = 2 * 1024 * 1024;
const recipe = 'index16-v1:ratio=.4:error=.002:views=4x64';
const cache = new Map();

export function cachedModelLevel(bytes, format, build) {
  if (bytes.length < 12288 || bytes.length > maxModelBytes) return null;
  const sourceSha256 = createHash('sha256').update(bytes).digest('hex');
  const key = recipe + ':' + format + ':' + sourceSha256;
  if (cache.has(key)) return cache.get(key);
  const value = build(sourceSha256);
  if (cache.size >= 24) cache.delete(cache.keys().next().value);
  cache.set(key, value);
  if (value instanceof Promise)
    value.catch(() => {
      if (cache.get(key) === value) cache.delete(key);
    });
  return value;
}

function check(ok) {
  if (!ok) throw new Error('Keep the authored mesh');
}

// A closed subset for synchronous, offline preparation. Reject any extra stream,
// extension, authored level, skin, animation, custom metadata or shader input.
function sourceGeometry(input, kit) {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  check(
    bytes.length <= maxModelBytes &&
      bytes.readUInt32LE() === 0x46546c67 &&
      bytes.readUInt32LE(4) === 2 &&
      bytes.readUInt32LE(8) === bytes.length &&
      bytes.readUInt32LE(16) === 0x4e4f534a
  );
  const end = 20 + bytes.readUInt32LE(12);
  check(
    end % 4 === 0 &&
      end <= 65536 &&
      end + 8 < bytes.length &&
      bytes.readUInt32LE(end + 4) === 0x004e4942 &&
      end + 8 + bytes.readUInt32LE(end) === bytes.length
  );
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, end)));
  const only = (value, keys) =>
    check(
      value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key))
    );
  const one = values => {
    check(Array.isArray(values) && values.length === 1);
    return values[0];
  };
  only(doc, [
    'asset',
    'scene',
    'scenes',
    'nodes',
    'meshes',
    'materials',
    'accessors',
    'buffers',
    'bufferViews',
    'textures',
    'samplers',
    'images'
  ]);
  const node = one(doc.nodes),
    mesh = one(doc.meshes),
    scene = one(doc.scenes),
    primitive = one(mesh.primitives);
  only(doc.asset, ['version', 'generator', 'copyright', 'minVersion']);
  only(scene, ['name', 'nodes']);
  only(node, ['name', 'mesh']);
  only(mesh, ['name', 'primitives']);
  only(primitive, ['mode', 'indices', 'material', 'attributes']);
  const a = primitive.attributes;
  only(a, ['POSITION', 'NORMAL', 'TEXCOORD_0']);
  check(
    doc.asset.version === '2.0' &&
      (doc.scene ?? 0) === 0 &&
      one(scene.nodes) === 0 &&
      node.mesh === 0 &&
      (primitive.mode ?? 4) === 4 &&
      (primitive.material ?? 0) === 0
  );
  const material = doc.materials ? one(doc.materials) : {};
  only(material, ['name', 'pbrMetallicRoughness', 'alphaMode', 'doubleSided']);
  const pbr = material.pbrMetallicRoughness ?? {};
  only(pbr, ['baseColorFactor', 'metallicFactor', 'roughnessFactor', 'baseColorTexture']);
  check(
    (material.alphaMode ?? 'OPAQUE') === 'OPAQUE' && !material.doubleSided && (pbr.baseColorFactor?.[3] ?? 1) === 1
  );
  const textured = pbr.baseColorTexture !== undefined;
  if (textured) {
    const texture = one(doc.textures),
      image = one(doc.images);
    only(pbr.baseColorTexture, ['index', 'texCoord']);
    only(texture, ['name', 'source', 'sampler']);
    if (texture.sampler !== undefined) {
      const sampler = one(doc.samplers);
      only(sampler, ['name', 'wrapS', 'wrapT', 'magFilter', 'minFilter']);
      check(
        texture.sampler === 0 &&
          (sampler.wrapS ?? 10497) === 10497 &&
          (sampler.wrapT ?? 10497) === 10497 &&
          (sampler.magFilter ?? 9729) === 9729 &&
          (sampler.minFilter ?? 9987) === 9987
      );
    } else check(!doc.samplers);
    only(image, ['name', 'bufferView', 'mimeType']);
    check(
      pbr.baseColorTexture.index === 0 &&
        (pbr.baseColorTexture.texCoord ?? 0) === 0 &&
        texture.source === 0 &&
        ['image/png', 'image/jpeg'].includes(image.mimeType) &&
        Number.isInteger(image.bufferView) &&
        doc.bufferViews[image.bufferView] &&
        a.TEXCOORD_0 !== undefined
    );
  } else check(!doc.textures && !doc.images && !doc.samplers);
  const buffer = one(doc.buffers);
  only(buffer, ['name', 'byteLength']);
  check(
    Number.isInteger(buffer.byteLength) &&
      buffer.byteLength > 0 &&
      Math.ceil(buffer.byteLength / 4) * 4 === bytes.length - end - 8
  );
  const count = a.TEXCOORD_0 === undefined ? 3 : 4;
  check(
    Array.isArray(doc.accessors) &&
      doc.accessors.length === count &&
      Array.isArray(doc.bufferViews) &&
      doc.bufferViews.length === count + Number(textured)
  );
  const views = new Set();
  function dataView(id) {
    check(Number.isInteger(id) && !views.has(id));
    views.add(id);
    const view = doc.bufferViews[id];
    only(view, ['name', 'buffer', 'byteOffset', 'byteLength', 'target']);
    const offset = view.byteOffset ?? 0;
    check(
      view.buffer === 0 &&
        Number.isInteger(offset) &&
        offset >= 0 &&
        Number.isInteger(view.byteLength) &&
        view.byteLength > 0 &&
        offset + view.byteLength <= buffer.byteLength
    );
    return view;
  }
  if (textured) dataView(doc.images[0].bufferView);
  const read = (id, size) => {
    check(Number.isInteger(id));
    const accessor = doc.accessors[id];
    only(accessor, ['name', 'bufferView', 'byteOffset', 'componentType', 'count', 'type', 'min', 'max']);
    check(
      Number.isInteger(accessor.bufferView) &&
        accessor.type === ['', 'SCALAR', 'VEC2', 'VEC3'][size] &&
        Number.isInteger(accessor.count) &&
        accessor.count > 0 &&
        accessor.count <= (size === 1 ? 98304 : 16384)
    );
    const view = dataView(accessor.bufferView);
    const { componentType } = accessor;
    check(size === 1 ? [5123, 5125].includes(componentType) : componentType === 5126);
    const Type = size === 1 ? (componentType === 5123 ? Uint16Array : Uint32Array) : Float32Array;
    const length = accessor.count * size * Type.BYTES_PER_ELEMENT,
      offset = view.byteOffset ?? 0;
    check(view.byteLength === length && (accessor.byteOffset ?? 0) === 0 && offset % Type.BYTES_PER_ELEMENT === 0);
    const data = new Type(
      bytes.buffer.slice(bytes.byteOffset + end + 8 + offset, bytes.byteOffset + end + 8 + offset + length)
    );
    check(data.every(Number.isFinite));
    return data;
  };
  const position = read(a.POSITION, 3),
    normal = read(a.NORMAL, 3),
    index = read(primitive.indices, 1);
  const uv = a.TEXCOORD_0 === undefined ? null : read(a.TEXCOORD_0, 2);
  check(
    index.length >= 6144 &&
      index.length % 3 === 0 &&
      normal.length === position.length &&
      (!uv || uv.length * 3 === position.length * 2)
  );
  const geometry = new kit.Geometry3D();
  try {
    geometry.setAttribute('position', new kit.Attribute3D(position, 3));
    geometry.setAttribute('normal', new kit.Attribute3D(normal, 3));
    if (uv) geometry.setAttribute('uv', new kit.Attribute3D(uv, 2));
    geometry.setIndex(index);
    return { geometry, position, normal, index, uv, textured };
  } catch (error) {
    geometry.dispose();
    throw error;
  }
}

function vertexKey(geometry, i) {
  let key = '';
  for (const attr of geometry.attributes.values()) {
    for (let j = 0; j < attr.itemSize; j++) key += attr.data[i * attr.itemSize + j] + ',';
  }
  return key;
}

// Keep every oriented open edge (including a split UV seam), reject nonmanifold
// edges, tiny detached parts, sharp normal changes and long bridges over thin features.
function profile({ position: p, normal: n }, indices, extent) {
  const edges = new Map(),
    vertexCount = p.length / 3;
  const uses = new Uint8Array(vertexCount),
    links = new Uint16Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) links[i] = i;
  function root(i) {
    while (links[i] !== i) i = links[i] = links[links[i]];
    return i;
  }
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i],
      b = indices[i % 3 === 2 ? i - 2 : i + 1],
      j = 3 * a,
      k = 3 * b;
    check(a < vertexCount && b < vertexCount && a !== b && ++uses[a] <= 48);
    links[root(a)] = root(b);
    check(
      Math.abs(Math.hypot(n[j], n[j + 1], n[j + 2]) - 1) < 0.01 &&
        n[j] * n[k] + n[j + 1] * n[k + 1] + n[j + 2] * n[k + 2] > 0.94 &&
        Math.hypot(p[j] - p[k], p[j + 1] - p[k + 1], p[j + 2] - p[k + 2]) < extent * 0.18
    );
    const forward = a * vertexCount + b,
      reverse = b * vertexCount + a;
    check(!edges.has(forward));
    if (edges.has(reverse)) edges.set(reverse, false);
    edges.set(forward, !edges.has(reverse));
  }
  for (const i of indices) check(root(i) === root(indices[0]));
  return new Set([...edges.keys()].filter(id => edges.get(id)));
}

// Sample coverage and the visible surface in three principal views and a diagonal.
// UV and depth samples compare interpolation on the two actual triangles at each pixel.
function compareViews(source, indices, extent) {
  const { position: p, normal: n, uv, textured } = source;
  const size = 64,
    pixels = size * size;
  let silhouette = 0,
    depthError = 0,
    uvError = 0,
    normalError = 0;
  for (const [a, b, c] of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 1, 1]
  ]) {
    const m = Math.hypot(a, b, c),
      k = Math.hypot(a, b) || 1;
    const u = a || b ? [-b / k, a / k, 0] : [1, 0, 0],
      v = [(-c * u[1]) / m, (c * u[0]) / m, (a * u[1] - b * u[0]) / m];
    const project = axis => {
      const out = new Float64Array(p.length / 3);
      for (let i = 0; i < out.length; i++)
        out[i] = p[3 * i] * axis[0] + p[3 * i + 1] * axis[1] + p[3 * i + 2] * axis[2];
      return out;
    };
    const x = project(u),
      y = project(v),
      z = project([a / m, b / m, c / m]);
    const minX = Math.min(...x),
      minY = Math.min(...y);
    const scale = (size - 2) / Math.max(Math.max(...x) - minX, Math.max(...y) - minY);
    for (let i = 0; i < x.length; i++) {
      x[i] = (x[i] - minX) * scale + 1;
      y[i] = (y[i] - minY) * scale + 1;
    }
    const raster = faces => {
      const samples = new Float64Array(pixels * 6);
      samples.fill(-Infinity);
      for (let i = 0; i < faces.length; i += 3) {
        const j = faces[i],
          l = faces[i + 1],
          r = faces[i + 2];
        const dx = x[l] - x[j],
          dy = y[l] - y[j],
          ex = x[r] - x[j],
          ey = y[r] - y[j],
          det = dx * ey - ex * dy;
        if (Math.abs(det) < 1e-10) continue;
        const xmax = Math.max(x[j], x[l], x[r]),
          ymax = Math.max(y[j], y[l], y[r]);
        for (let row = Math.floor(Math.min(y[j], y[l], y[r])); row <= ymax; row++) {
          for (let col = Math.floor(Math.min(x[j], x[l], x[r])); col <= xmax; col++) {
            const sx = col + 0.5 - x[j],
              sy = row + 0.5 - y[j],
              w = (sx * ey - sy * ex) / det,
              t = (sy * dx - sx * dy) / det,
              h = 1 - w - t;
            if (w < 0 || t < 0 || h < 0) continue;
            const d = h * z[j] + w * z[l] + t * z[r],
              at = (row * size + col) * 6;
            if (d <= samples[at]) continue;
            samples[at] = d;
            for (let q = 0; q < 3; q++) samples[at + 1 + q] = h * n[j * 3 + q] + w * n[l * 3 + q] + t * n[r * 3 + q];
            if (textured)
              for (let q = 0; q < 2; q++)
                samples[at + 4 + q] = h * uv[j * 2 + q] + w * uv[l * 2 + q] + t * uv[r * 2 + q];
          }
        }
      }
      return samples;
    };
    const high = raster(source.index),
      low = raster(indices);
    let changed = 0,
      union = 0,
      uvSum = 0;
    for (let at = 0; at < high.length; at += 6) {
      if (high[at] === -Infinity && low[at] === -Infinity) continue;
      union++;
      if (high[at] === -Infinity || low[at] === -Infinity) {
        changed++;
        continue;
      }
      depthError = Math.max(depthError, Math.abs(high[at] - low[at]) / extent);
      normalError = Math.max(
        normalError,
        Math.hypot(high[at + 1] - low[at + 1], high[at + 2] - low[at + 2], high[at + 3] - low[at + 3])
      );
      if (textured) {
        const delta = Math.max(Math.abs(high[at + 4] - low[at + 4]), Math.abs(high[at + 5] - low[at + 5]));
        uvError = Math.max(uvError, delta);
        uvSum += delta;
      }
    }
    check(union >= 500 && uvSum <= (union - changed) * 0.001);
    silhouette = Math.max(silhouette, changed / union);
  }
  check(silhouette <= 0.01 && depthError <= 0.03 && normalError <= 0.1 && uvError <= 0.02);
  return { silhouette, depthError, normalError, uvError };
}

export function compileModelLevel(input, kit, sourceSha256) {
  let original, low;
  try {
    const source = sourceGeometry(input, kit);
    original = source.geometry;
    const bounds = original.boundingBox;
    const spans = [0, 1, 2].map(i => bounds[i + 3] - bounds[i]);
    const extent = Math.max(...spans);
    check(Number.isFinite(extent) && Math.min(...spans) > 0.2 * extent);
    const seams = profile(source, source.index, extent);
    const result = kit.simplifyGeometry3D(original, { ratio: 0.4, maxError: extent * 0.002 });
    low = result.geometry;
    const { before, after, error } = result;
    check(after >= 1 && after <= before * 0.5 && error <= extent * 0.002);
    const vertices = new Map();
    for (let i = 0; i < original.vertexCount; i++) vertices.set(vertexKey(original, i), i);
    check(vertices.size === original.vertexCount);
    const order = Array.from({ length: low.vertexCount }, (_, i) => vertices.get(vertexKey(low, i)));
    check(order.every(Number.isInteger));
    const indices = Uint16Array.from(low.index.data, id => order[id]);
    const next = profile(source, indices, extent);
    check(next.size === seams.size && [...seams].every(id => next.has(id)));
    const errors = compareViews(source, indices, extent);
    const bytes = Buffer.from(indices.buffer);
    check(bytes.length + 512 <= input.length * 0.18);
    // Bind a level to the exact loaded vertex streams and original topology too.
    // A live preview may replace a file between the boot and the model request.
    const hash = createHash('sha256');
    for (const data of [source.position, source.normal, source.uv, source.index, indices]) if (data) hash.update(data);
    return Object.freeze({
      version: 1,
      textured: source.textured,
      sourceSha256,
      sourceBytes: input.length,
      before,
      after,
      error,
      ...errors,
      sha256: hash.digest('hex'),
      indices: bytes.toString('base64')
    });
  } catch {
    return null;
  } finally {
    low?.dispose();
    original?.dispose();
  }
}
