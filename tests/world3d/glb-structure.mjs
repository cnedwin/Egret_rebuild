// SPDX-License-Identifier: Apache-2.0
// Reads a .glb and checks its structure against the rules of the glTF 2.0 specification, for tests of files the engine
// writes. It shares no code with the engine's writer or loader, so a mistake they both make shows here.
import assert from 'node:assert/strict';

const ARRAYS = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array
};
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const ATTRIBUTES = {
  POSITION: ['VEC3'],
  NORMAL: ['VEC3'],
  TANGENT: ['VEC4'],
  TEXCOORD_0: ['VEC2'],
  TEXCOORD_1: ['VEC2'],
  COLOR_0: ['VEC3', 'VEC4'],
  JOINTS_0: ['VEC4'],
  WEIGHTS_0: ['VEC4']
};
const MAGIC = {
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/ktx2': [0xab, 0x4b, 0x54, 0x58]
};

/** The JSON of a .glb and functions that read its accessors and pictures. */
export function readGlb(bytes) {
  const head = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(head.getUint32(0, true), 0x46546c67, 'magic');
  assert.equal(head.getUint32(4, true), 2, 'version');
  assert.equal(head.getUint32(8, true), bytes.byteLength, 'length');
  const jsonLength = head.getUint32(12, true);
  assert.equal(head.getUint32(16, true), 0x4e4f534a, 'JSON chunk');
  assert.equal(jsonLength % 4, 0, 'JSON chunk ends at a multiple of four');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, 20 + jsonLength)),
    json = JSON.parse(text);
  let binary = new Uint8Array(0);
  if (20 + jsonLength < bytes.byteLength) {
    const at = 20 + jsonLength,
      length = head.getUint32(at, true);
    assert.equal(head.getUint32(at + 4, true), 0x004e4942, 'BIN chunk');
    assert.equal(length % 4, 0, 'BIN chunk ends at a multiple of four');
    assert.equal(at + 8 + length, bytes.byteLength, 'nothing follows the BIN chunk');
    binary = bytes.subarray(at + 8);
  }
  const view = index => {
    const { byteOffset = 0, byteLength } = json.bufferViews[index];
    return binary.subarray(byteOffset, byteOffset + byteLength);
  };
  return {
    json,
    binary,
    view,
    accessor(index) {
      const { bufferView, byteOffset = 0, componentType, count, type } = json.accessors[index],
        length = count * SIZES[type];
      if (bufferView === undefined) return new ARRAYS[componentType](length);
      const source = view(bufferView).slice(byteOffset);
      return new ARRAYS[componentType](source.buffer, 0, length);
    },
    image: index => view(json.images[index].bufferView)
  };
}

/** Fails at the first rule a .glb breaks; returns what readGlb does. */
export function checkGlb(bytes) {
  const glb = readGlb(bytes),
    { json, binary } = glb,
    used = {
      accessors: new Set(),
      bufferViews: new Set(),
      images: new Set(),
      samplers: new Set(),
      textures: new Set()
    };
  assert.equal(json.asset.version, '2.0');
  const extensions = new Set();
  // Every value of the JSON: no null, no empty list, and every extension met is named.
  const visit = (value, path) => {
    assert.notEqual(value, null, path + ' is null');
    if (Array.isArray(value)) {
      assert.ok(value.length > 0, path + ' is an empty list');
      value.forEach((item, i) => visit(item, path + '[' + i + ']'));
    } else if (typeof value === 'object')
      for (const [key, item] of Object.entries(value)) {
        if (key === 'extensions') for (const name of Object.keys(item)) extensions.add(name);
        visit(item, path + '.' + key);
      }
  };
  visit(json, 'json');
  assert.deepEqual([...extensions].sort(), [...(json.extensionsUsed ?? [])].sort(), 'extensionsUsed');
  for (const name of json.extensionsRequired ?? []) assert.ok(extensions.has(name), name + ' is required but not used');

  if (json.buffers) {
    assert.equal(json.buffers.length, 1);
    assert.ok(json.buffers[0].byteLength <= binary.length && binary.length - json.buffers[0].byteLength < 4, 'buffer');
  }
  let end = 0;
  for (const [i, view] of (json.bufferViews ?? []).entries()) {
    assert.equal(view.byteOffset % 4, 0, 'bufferView ' + i + ' is aligned');
    assert.ok(view.byteLength > 0 && view.byteOffset >= end, 'bufferView ' + i + ' overlaps the one before');
    end = view.byteOffset + view.byteLength;
  }
  assert.ok(end <= (json.buffers?.[0].byteLength ?? 0), 'bufferViews lie in the buffer');

  const data = (index, target) => {
    const accessor = json.accessors[index];
    assert.ok(accessor, 'accessor ' + index);
    used.accessors.add(index);
    if (accessor.bufferView !== undefined) {
      const view = json.bufferViews[accessor.bufferView],
        bytesEach = ARRAYS[accessor.componentType].BYTES_PER_ELEMENT * SIZES[accessor.type];
      used.bufferViews.add(accessor.bufferView);
      assert.ok(accessor.count >= 1);
      assert.equal(view.byteLength, accessor.count * bytesEach, 'accessor ' + index + ' fills its view');
      assert.equal(view.target, target, 'target of accessor ' + index);
      if (target === 34962) assert.equal(bytesEach % 4, 0, 'vertex data is aligned to four');
    }
    const values = glb.accessor(index);
    assert.ok(values.every(Number.isFinite), 'accessor ' + index + ' is finite');
    if (accessor.min || accessor.max) {
      const size = SIZES[accessor.type],
        min = new Array(size).fill(Infinity),
        max = new Array(size).fill(-Infinity);
      values.forEach((value, i) => {
        min[i % size] = Math.min(min[i % size], value);
        max[i % size] = Math.max(max[i % size], value);
      });
      // -0 and 0 are one number in JSON.
      assert.deepEqual(
        accessor.min,
        min.map(value => value + 0),
        'min of accessor ' + index
      );
      assert.deepEqual(
        accessor.max,
        max.map(value => value + 0),
        'max of accessor ' + index
      );
    }
    return { accessor, values };
  };

  const nodes = json.nodes ?? [],
    parents = new Map();
  nodes.forEach((node, i) =>
    (node.children ?? []).forEach(child => {
      assert.ok(nodes[child], 'child ' + child);
      assert.ok(!parents.has(child), 'node ' + child + ' has one parent');
      parents.set(child, i);
    })
  );
  for (let i = 0; i < nodes.length; i++) {
    const seen = new Set();
    for (let at = i; at !== undefined; at = parents.get(at)) {
      assert.ok(!seen.has(at), 'the nodes have no cycle');
      seen.add(at);
    }
  }
  for (const root of json.scenes[json.scene].nodes) assert.ok(nodes[root] && !parents.has(root), 'scene root');

  const meshTargets = new Map(),
    unitLength = (values, size, what) => {
      for (let i = 0; i < values.length; i += size) {
        const length = Math.hypot(...values.subarray(i, i + Math.min(size, what === 'rotation' ? 4 : 3)));
        assert.ok(Math.abs(length - 1) < 0.002, what + ' ' + i / size + ' is ' + length + ' long');
      }
    };
  for (const [m, mesh] of (json.meshes ?? []).entries()) {
    for (const primitive of mesh.primitives) {
      const position = json.accessors[primitive.attributes.POSITION];
      assert.ok(position?.min && position.max, 'positions have bounds');
      for (const [name, index] of Object.entries(primitive.attributes)) {
        const { accessor, values } = data(index, 34962);
        assert.ok(ATTRIBUTES[name]?.includes(accessor.type), name + ' is ' + accessor.type);
        assert.equal(accessor.count, position.count, name + ' has a value for each vertex');
        if (name === 'JOINTS_0') assert.ok([5121, 5123].includes(accessor.componentType));
        else assert.equal(accessor.componentType, 5126);
        if (name === 'NORMAL') unitLength(values, 3, name);
        if (name === 'TANGENT') {
          unitLength(values, 4, name);
          for (let i = 3; i < values.length; i += 4) assert.equal(Math.abs(values[i]), 1, 'tangent side');
        }
        if (name === 'WEIGHTS_0')
          for (let i = 0; i < values.length; i += 4) {
            const sum = values[i] + values[i + 1] + values[i + 2] + values[i + 3];
            assert.ok(Math.abs(sum - 1) < 2e-6, 'weights of vertex ' + i / 4 + ' add up to ' + sum);
          }
        if (name === 'JOINTS_0') {
          const shares = glb.accessor(primitive.attributes.WEIGHTS_0);
          for (let i = 0; i < values.length; i += 4) {
            const slots = [i, i + 1, i + 2, i + 3],
              moving = slots.filter(slot => shares[slot] > 0).map(slot => values[slot]);
            assert.equal(new Set(moving).size, moving.length, 'vertex ' + i / 4 + ' names a joint twice');
            assert.ok(
              slots.every(slot => shares[slot] > 0 || values[slot] === 0),
              'a joint without a weight is 0'
            );
          }
        }
      }
      assert.equal(primitive.attributes.JOINTS_0 === undefined, primitive.attributes.WEIGHTS_0 === undefined);
      if (primitive.attributes.TEXCOORD_1 !== undefined) assert.ok(primitive.attributes.TEXCOORD_0 !== undefined);
      if (primitive.attributes.TANGENT !== undefined) assert.ok(primitive.attributes.NORMAL !== undefined);
      const { accessor, values } = data(primitive.indices, 34963);
      assert.equal(accessor.type, 'SCALAR');
      assert.ok([5121, 5123, 5125].includes(accessor.componentType));
      assert.equal(values.length % 3, 0, 'whole triangles');
      const restart = { 5121: 0xff, 5123: 0xffff, 5125: 0xffffffff }[accessor.componentType];
      assert.ok(
        values.every(index => index < position.count && index !== restart),
        'indices name vertices'
      );
      const material = json.materials[primitive.material];
      assert.ok(material, 'material');
      for (const info of textureInfos(material))
        assert.ok(primitive.attributes['TEXCOORD_' + (info.texCoord ?? 0)] !== undefined, 'coordinates of a map');
      const targets = primitive.targets?.length ?? 0;
      assert.equal(targets, meshTargets.get(m) ?? targets, 'primitives have the same targets');
      meshTargets.set(m, targets);
      for (const target of primitive.targets ?? []) {
        assert.ok(Object.keys(target).length > 0, 'a target moves something');
        for (const [name, index] of Object.entries(target)) {
          assert.ok(['POSITION', 'NORMAL'].includes(name) && primitive.attributes[name] !== undefined);
          const morph = data(index, 34962);
          assert.equal(morph.accessor.count, position.count);
          if (name === 'POSITION') assert.ok(morph.accessor.min && morph.accessor.max, 'target bounds');
        }
      }
    }
    if (mesh.weights) assert.equal(mesh.weights.length, meshTargets.get(m));
    if (mesh.extras?.targetNames) assert.equal(mesh.extras.targetNames.length, meshTargets.get(m));
  }

  const share = value => assert.ok(value >= 0 && value <= 1, value + ' is from 0 to 1');
  for (const material of json.materials ?? []) {
    const pbr = material.pbrMetallicRoughness ?? {};
    [...(pbr.baseColorFactor ?? []), pbr.metallicFactor ?? 1, pbr.roughnessFactor ?? 1].forEach(share);
    (material.emissiveFactor ?? []).forEach(share);
    assert.ok([undefined, 'OPAQUE', 'MASK', 'BLEND'].includes(material.alphaMode));
    if (material.alphaCutoff !== undefined) assert.equal(material.alphaMode, 'MASK');
    for (const info of textureInfos(material)) {
      assert.ok(json.textures[info.index], 'texture ' + info.index);
      used.textures.add(info.index);
    }
  }
  for (const texture of json.textures ?? []) {
    const basis = texture.extensions?.KHR_texture_basisu?.source,
      image = basis ?? texture.source;
    assert.ok(json.images[image], 'image ' + image);
    assert.equal(basis !== undefined, json.images[image].mimeType === 'image/ktx2');
    if (basis !== undefined) assert.ok(json.extensionsRequired.includes('KHR_texture_basisu'));
    used.images.add(image);
    assert.ok(json.samplers[texture.sampler], 'sampler');
    used.samplers.add(texture.sampler);
  }
  for (const sampler of json.samplers ?? []) {
    assert.ok([9728, 9729].includes(sampler.magFilter));
    assert.ok([9728, 9729, 9984, 9985, 9986, 9987].includes(sampler.minFilter));
    for (const wrap of [sampler.wrapS, sampler.wrapT]) assert.ok([33071, 33648, 10497].includes(wrap));
  }
  for (const [i, image] of (json.images ?? []).entries()) {
    used.bufferViews.add(image.bufferView);
    assert.equal(json.bufferViews[image.bufferView].target, undefined);
    assert.deepEqual([...glb.image(i).subarray(0, MAGIC[image.mimeType].length)], MAGIC[image.mimeType]);
  }

  for (const skin of json.skins ?? []) {
    assert.equal(new Set(skin.joints).size, skin.joints.length, 'joints are unique');
    for (const joint of skin.joints) assert.ok(nodes[joint], 'joint');
    const { accessor, values } = data(skin.inverseBindMatrices, undefined);
    assert.equal(accessor.type, 'MAT4');
    assert.equal(accessor.count, skin.joints.length);
    for (let i = 0; i < values.length; i += 16)
      assert.deepEqual([values[i + 3], values[i + 7], values[i + 11], values[i + 15]], [0, 0, 0, 1], 'last row');
  }
  for (const node of nodes) {
    if (node.rotation) unitLength(Float32Array.from(node.rotation), 4, 'rotation');
    if (node.camera !== undefined) assert.ok(json.cameras[node.camera]);
    if (node.extensions?.KHR_lights_punctual)
      assert.ok(json.extensions.KHR_lights_punctual.lights[node.extensions.KHR_lights_punctual.light]);
    const instancing = node.extensions?.EXT_mesh_gpu_instancing;
    if (instancing) {
      const counts = Object.values(instancing.attributes).map(index => data(index, undefined).accessor.count);
      assert.equal(new Set(counts).size, 1, 'instances have one count');
      if (instancing.attributes.ROTATION !== undefined)
        unitLength(glb.accessor(instancing.attributes.ROTATION), 4, 'rotation');
      assert.ok(node.mesh !== undefined);
    }
    if (node.mesh === undefined) continue;
    assert.ok(json.meshes[node.mesh], 'mesh');
    if (node.weights) assert.equal(node.weights.length, meshTargets.get(node.mesh));
    const joints = json.meshes[node.mesh].primitives.map(primitive => primitive.attributes.JOINTS_0);
    if (node.skin === undefined) continue;
    const { joints: bones } = json.skins[node.skin];
    for (const index of joints) {
      assert.ok(index !== undefined, 'a skinned mesh has joints');
      assert.ok(
        glb.accessor(index).every(joint => joint < bones.length),
        'joints name bones'
      );
    }
  }
  for (const animation of json.animations ?? []) {
    const targets = new Set();
    for (const channel of animation.channels) {
      const sampler = animation.samplers[channel.sampler],
        node = nodes[channel.target.node],
        key = channel.target.node + channel.target.path;
      assert.ok(sampler && node && !targets.has(key), 'each channel has a target of its own');
      targets.add(key);
      const input = data(sampler.input, undefined),
        output = data(sampler.output, undefined),
        times = input.values;
      assert.ok(input.accessor.min && input.accessor.max && input.accessor.type === 'SCALAR', 'times have bounds');
      assert.ok(
        times.every((time, i) => time >= 0 && (i === 0 || time > times[i - 1])),
        'times increase'
      );
      const keys = sampler.interpolation === 'CUBICSPLINE' ? times.length * 3 : times.length,
        path = channel.target.path,
        per = path === 'weights' ? meshTargets.get(node.mesh) : 1;
      if (sampler.interpolation === 'CUBICSPLINE') assert.ok(times.length >= 2, 'a curve has two keys');
      assert.equal(output.accessor.type, path === 'weights' ? 'SCALAR' : path === 'rotation' ? 'VEC4' : 'VEC3');
      assert.equal(output.accessor.count, keys * per, 'a value for each key');
      if (path === 'rotation') {
        // On a curve every value stands between its two tangents.
        const cubic = sampler.interpolation === 'CUBICSPLINE';
        unitLength(cubic ? output.values.filter((_, i) => Math.floor(i / 4) % 3 === 1) : output.values, 4, 'rotation');
      }
    }
    assert.equal(animation.samplers.length, new Set(animation.channels.map(channel => channel.sampler)).size);
  }
  // Nothing is in the file that nothing uses.
  for (const [list, seen] of Object.entries(used))
    assert.equal(seen.size, json[list]?.length ?? 0, 'every one of the ' + list + ' is used');
  return glb;
}
function textureInfos(material) {
  const pbr = material.pbrMetallicRoughness ?? {};
  return [
    pbr.baseColorTexture,
    pbr.metallicRoughnessTexture,
    material.normalTexture,
    material.occlusionTexture,
    material.emissiveTexture
  ].filter(info => info !== undefined);
}
