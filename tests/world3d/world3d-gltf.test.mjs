// SPDX-License-Identifier: Apache-2.0
// Public behavior of the world3d glTF 2.0 reader, using an original GLB
// assembled in memory.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AnimationMixer3D,
  Mesh3D,
  World3DError,
  createFacePlayer3D,
  exportGlb3D,
  loadGltf3D
} from '@egret/engine/world3d';
import { loadGltfFromUrl3D } from '@egret/engine/webgl2/world3d';

const near = (actual, expected, epsilon = 1e-5) => {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++)
    assert.ok(Math.abs(actual[i] - expected[i]) <= epsilon, `[${i}] ${actual[i]} != ${expected[i]}`);
};
const code = value => error => error instanceof World3DError && error.code === value;

/** Pack typed arrays into one buffer and return accessor-ready views. */
function createAsset(mutate = json => json) {
  const chunks = [],
    bufferViews = [],
    accessors = [];
  let offset = 0;
  const view = (array, target) => {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength),
      padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    chunks.push(padded);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(target ? { target } : {}) });
    offset += padded.length;
    return bufferViews.length - 1;
  };
  const accessor = (array, type, componentType, extra = {}) => {
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    accessors.push({ bufferView: view(array), componentType, count: array.length / size, type, ...extra });
    return accessors.length - 1;
  };
  const F = 5126,
    U16 = 5123;
  const position = accessor(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 'VEC3', F, {
    min: [0, 0, 0],
    max: [1, 1, 0]
  });
  const normal = accessor(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 'VEC3', F);
  const uv = accessor(new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), 'VEC2', F);
  const joints = accessor(new Uint16Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 'VEC4', U16);
  const weights = accessor(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 'VEC4', F);
  const indices = accessor(new Uint16Array([0, 1, 2, 2, 1, 3]), 'SCALAR', U16);
  const morph = accessor(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 'VEC3', F);
  const times = accessor(new Float32Array([0, 1]), 'SCALAR', F, { min: [0], max: [1] });
  const translations = accessor(new Float32Array([0, 0, 0, 0, 2, 0]), 'VEC3', F);
  const morphWeights = accessor(new Float32Array([0, 1]), 'SCALAR', F);
  const inverseBind = accessor(
    new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1]),
    'MAT4',
    F
  );
  const image = view(new Uint8Array([137, 80, 78, 71]));
  const json = mutate(
    {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ name: 'main', nodes: [0] }],
      extensionsUsed: ['KHR_texture_transform', 'KHR_lights_punctual', 'KHR_materials_emissive_strength'],
      extensions: {
        KHR_lights_punctual: {
          lights: [
            {
              type: 'spot',
              color: [1, 0.5, 0.25],
              intensity: 3,
              range: 9,
              spot: { outerConeAngle: 0.6, innerConeAngle: 0.3 }
            }
          ]
        }
      },
      nodes: [
        { name: 'root', translation: [1, 0, 0], children: [1, 2, 4, 5] },
        { name: 'panel', mesh: 0, skin: 0 },
        { name: 'hip', children: [3] },
        { name: 'knee', translation: [0, 1, 0] },
        { name: 'eye', camera: 0, rotation: [0, 0.7071068, 0, 0.7071068] },
        { name: 'lamp', extensions: { KHR_lights_punctual: { light: 0 } } }
      ],
      cameras: [{ type: 'perspective', perspective: { yfov: 1, aspectRatio: 2, znear: 0.5, zfar: 40 } }],
      meshes: [
        {
          name: 'quad',
          extras: { targetNames: ['bulge'] },
          weights: [0.25],
          primitives: [
            {
              attributes: { POSITION: position, NORMAL: normal, TEXCOORD_0: uv, JOINTS_0: joints, WEIGHTS_0: weights },
              indices,
              material: 0,
              targets: [{ POSITION: morph }]
            }
          ]
        }
      ],
      skins: [{ joints: [2, 3], inverseBindMatrices: inverseBind }],
      materials: [
        {
          name: 'paint',
          doubleSided: true,
          alphaMode: 'MASK',
          alphaCutoff: 0.3,
          emissiveFactor: [1, 1, 0],
          extensions: { KHR_materials_emissive_strength: { emissiveStrength: 4 } },
          pbrMetallicRoughness: {
            baseColorFactor: [0.5, 0.25, 1, 0.8],
            metallicFactor: 0.1,
            roughnessFactor: 0.7,
            baseColorTexture: {
              index: 0,
              extensions: { KHR_texture_transform: { offset: [0.5, 0.25], scale: [2, 3], rotation: 0.1 } }
            }
          }
        }
      ],
      textures: [{ source: 0, sampler: 0 }],
      images: [{ bufferView: image, mimeType: 'image/png' }],
      samplers: [{ magFilter: 9728, minFilter: 9729, wrapS: 33071, wrapT: 33648 }],
      animations: [
        {
          name: 'rise',
          channels: [
            { sampler: 0, target: { node: 3, path: 'translation' } },
            { sampler: 1, target: { node: 1, path: 'weights' } }
          ],
          samplers: [
            { input: times, output: translations, interpolation: 'LINEAR' },
            { input: times, output: morphWeights }
          ]
        }
      ],
      accessors,
      bufferViews,
      buffers: [{ byteLength: offset }]
    },
    accessor
  );
  // A fixture may append accessors while constructing a second set of joint influences.
  json.buffers[0].byteLength = offset;
  const text = Buffer.from(JSON.stringify(json), 'utf8'),
    jsonChunk = Buffer.alloc(Math.ceil(text.length / 4) * 4, 0x20);
  text.copy(jsonChunk);
  const bin = Buffer.concat(chunks),
    header = Buffer.alloc(12),
    jsonHeader = Buffer.alloc(8),
    binHeader = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + jsonChunk.length + bin.length, 8);
  jsonHeader.writeUInt32LE(jsonChunk.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  binHeader.writeUInt32LE(bin.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  return new Uint8Array(Buffer.concat([header, jsonHeader, jsonChunk, binHeader, bin]));
}
const decodeImage = async request => ({ width: 1, height: 1, data: new Uint8Array([request.bytes[0], 0, 0, 255]) });

test('W3G01 a binary asset loads hierarchy, geometry, material, texture, camera and light', async () => {
  const asset = await loadGltf3D(createAsset(), { decodeImage });
  const root = asset.scene.getObjectByName('root'),
    panel = asset.scene.getObjectByName('panel');
  near(root.position, [1, 0, 0]);
  const mesh = panel instanceof Mesh3D ? panel : panel.children.find(child => child instanceof Mesh3D);
  assert.ok(mesh, 'the mesh node carries a Mesh3D');
  const geometry = mesh.geometry;
  assert.equal(geometry.vertexCount, 4);
  assert.equal(geometry.drawCount, 6);
  assert.deepEqual(Array.from(geometry.index.data), [0, 1, 2, 2, 1, 3]);
  // Bounds are conservative: they also enclose the fully applied morph target.
  const box = geometry.boundingBox;
  near([box[0], box[1], box[3], box[4]], [0, 0, 1, 1]);
  assert.ok(box[2] <= 0 && box[5] >= 1);
  assert.equal(geometry.morphTargets[0].name, 'bulge');
  near(mesh.morphWeights, [0.25]);
  const material = mesh.material;
  assert.equal(material.name, 'paint');
  assert.equal(material.shading, 'standard');
  assert.equal(material.side, 'double');
  assert.equal(material.alphaMode, 'mask');
  near([material.alphaCutoff, material.opacity], [0.3, 0.8]);
  near(material.color, [0.5, 0.25, 1]);
  near([material.metallic, material.roughness, material.emissiveIntensity], [0.1, 0.7, 4]);
  const map = material.map;
  assert.equal(asset.textures.includes(map), true);
  // The file turns by 0.1 as other programs do: the corner at u = 1 moves up the picture, to a smaller v.
  near([map.rotation], [-0.1]);
  assert.deepEqual(
    [map.magFilter, map.wrapS, map.wrapT, map.colorSpace, map.flipY],
    ['nearest', 'clamp', 'mirror', 'srgb', false]
  );
  near([...map.offset, ...map.repeat], [0.5, 0.25, 2, 3]);
  assert.equal(map.source.data[0], 137, 'the injected decoder received the embedded bytes');
  const camera = asset.cameras[0];
  near([camera.fov, camera.aspect, camera.near, camera.far], [(1 * 180) / Math.PI, 2, 0.5, 40], 1e-4);
  const lamp = asset.scene.getObjectByName('lamp');
  const light = lamp.lightType ? lamp : lamp.children.find(child => child.kind === 'light');
  assert.equal(light.lightType, 'spot');
  near(light.color, [1, 0.5, 0.25]);
  near([light.range, light.angle], [9, 0.6]);
  asset.dispose();
  asset.dispose();
  assert.equal(geometry.isDisposed && material.isDisposed && map.isDisposed, true);
});

test('W3G02 skins bind to joints and animations drive nodes and morph weights by name', async () => {
  const asset = await loadGltf3D(createAsset(), { decodeImage });
  const mesh = (() => {
    let found;
    asset.scene.traverse(object => {
      if (object instanceof Mesh3D) found = object;
    });
    return found;
  })();
  const skeleton = mesh.skeleton;
  assert.deepEqual(
    skeleton.bones.map(bone => bone.name),
    ['hip', 'knee']
  );
  asset.scene.updateWorldMatrices();
  skeleton.update(1);
  // Joints live in world space: in the bind pose each skinning matrix is the root offset alone.
  near(skeleton.boneMatrices.subarray(16, 32), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1]);
  const clip = asset.animations[0];
  assert.equal(clip.name, 'rise');
  assert.equal(clip.duration, 1);
  const mixer = new AnimationMixer3D(asset.scene);
  mixer.clipAction(clip).play();
  mixer.update(0.5);
  near(asset.scene.getObjectByName('knee').position, [0, 1, 0]);
  near(mesh.morphWeights, [0.5]);
  asset.scene.updateWorldMatrices();
  skeleton.update(2);
  near(skeleton.boneMatrices.subarray(28, 31), [1, 0, 0], 1e-5);
  mixer.update(0.25);
  asset.scene.updateWorldMatrices();
  skeleton.update(3);
  near(skeleton.boneMatrices.subarray(28, 31), [1, 0.5, 0], 1e-5);
  assert.ok(mesh.worldBoundingSphere[3] > 0);
});

test('W3G16 shared morph accessors keep distinct face names and share identical target layouts', async () => {
  const bytes = createAsset(json => {
    const source = json.meshes[0];
    delete source.primitives[0].material;
    const names = ['jawOpen', 'eyeBlinkLeft', 'jawOpen', undefined, 'target_0'];
    json.meshes = names.map(name => ({ ...source, extras: name ? { targetNames: [name] } : {} }));
    json.nodes = names.map((_, mesh) => ({ mesh }));
    json.scenes = [{ nodes: json.nodes.map(node => node.mesh) }];
    delete json.skins;
    delete json.animations;
    return json;
  });
  const asset = await loadGltf3D(bytes);
  try {
    const parts = asset.scene.children;
    assert.deepEqual(
      parts.map(m => m.geometry.morphTargets[0].name),
      ['jawOpen', 'eyeBlinkLeft', 'jawOpen', 'target_0', 'target_0']
    );
    assert.equal(parts[0].geometry, parts[2].geometry);
    assert.equal(parts[3].geometry, parts[4].geometry);
    assert.equal(asset.geometries.length, 3);
    const face = createFacePlayer3D(asset.scene, { idle: false });
    face.layer('pose').set({ jawOpen: 1 });
    face.show();
    near(
      parts.slice(0, 3).map(m => m.morphWeights[0]),
      [1, 0, 1]
    );
    face.layer('pose').set({ eyeBlinkLeft: 1 });
    face.show();
    near(
      parts.slice(0, 3).map(m => m.morphWeights[0]),
      [0, 1, 0]
    );
  } finally {
    asset.dispose();
  }
});

test('W3G17 URL loading honors strict four-influence checks without changing the default', async () => {
  const url = 'https://assets.invalid/skin.glb';
  for (const kind of ['four', 'eight', 'missing-joints', 'missing-weights']) {
    const bytes = createAsset((json, accessor) => {
      const primitive = json.meshes[0].primitives[0];
      delete primitive.material;
      const attributes = primitive.attributes;
      if (kind === 'missing-joints') delete attributes.JOINTS_0;
      if (kind === 'missing-weights') delete attributes.WEIGHTS_0;
      if (kind === 'eight') {
        // Eight distinct joints sharing each vertex equally, in two sets of four.
        const joints = Array.from({ length: 8 }, (_, i) => json.nodes.push({ name: 'joint' + i }) - 1);
        json.nodes[0].children.push(joints[0]);
        json.nodes[joints[0]].children = joints.slice(1);
        json.skins = [{ joints }];
        for (let i = 0; i < 2; i++) {
          const indices = Uint8Array.from({ length: 16 }, (_, n) => i * 4 + (n % 4));
          attributes['JOINTS_' + i] = accessor(indices, 'VEC4', 5121);
          attributes['WEIGHTS_' + i] = accessor(new Float32Array(16).fill(0.125), 'VEC4', 5126);
        }
      }
      return json;
    });
    for (const load of [
      options => loadGltf3D(bytes, options),
      options => loadGltfFromUrl3D(url, { bytes, ...options })
    ]) {
      const asset = await load();
      try {
        const mesh = asset.scene.getObjectByName('panel');
        assert.equal(!!mesh.skeleton, kind === 'four' || kind === 'eight');
        if (kind === 'eight')
          near(mesh.geometry.getAttribute('weights').data.slice(0, 4), [0.125, 0.125, 0.125, 0.125]);
      } finally {
        asset.dispose();
      }
      const strict = load({ strictFourInfluences: true });
      if (kind === 'four') (await strict).dispose();
      else await assert.rejects(strict, code('WORLD3D_GLTF_UNSUPPORTED'), kind);
    }
  }
});

test('W3G03 malformed or unsupported assets are refused without leaking resources', async () => {
  await assert.rejects(
    loadGltf3D(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])),
    code('WORLD3D_GLTF_INVALID')
  );
  await assert.rejects(
    loadGltf3D(createAsset(json => ({ ...json, asset: { version: '1.0' } }))),
    error => error instanceof World3DError
  );
  await assert.rejects(
    loadGltf3D(
      createAsset(json => ({ ...json, extensionsRequired: ['KHR_draco_mesh_compression'] })),
      { decodeImage }
    ),
    code('WORLD3D_GLTF_UNSUPPORTED')
  );
  await assert.rejects(
    loadGltf3D(
      createAsset(json => {
        json.accessors[0].count = 400;
        return json;
      }),
      { decodeImage }
    ),
    code('WORLD3D_GLTF_INVALID')
  );
  await assert.rejects(
    loadGltf3D(
      createAsset(json => {
        json.nodes[3].children = [2];
        return json;
      }),
      { decodeImage }
    ),
    code('WORLD3D_GLTF_INVALID')
  );
  await assert.rejects(
    loadGltf3D(
      createAsset(json => {
        json.meshes[0].primitives[0].indices = 99;
        return json;
      }),
      { decodeImage }
    ),
    code('WORLD3D_GLTF_INVALID')
  );
  // Textured assets need an injected decoder: the DOM-free core cannot decode images.
  await assert.rejects(loadGltf3D(createAsset()), code('WORLD3D_GLTF_UNSUPPORTED'));
  // A JSON object with an external buffer uses the injected loader.
  const requested = [];
  const external = await loadGltf3D(
    {
      asset: { version: '2.0' },
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      buffers: [{ uri: 'tri.bin', byteLength: 36 }]
    },
    {
      loadBuffer: async uri => {
        requested.push(uri);
        return new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
      }
    }
  );
  assert.deepEqual(requested, ['tri.bin']);
  assert.equal(external.geometries[0].vertexCount, 3);
  // As glTF specifies, a primitive without normals is left for the renderer to flat-shade.
  assert.equal(external.geometries[0].getAttribute('normal'), undefined);
});

test('W3G04 independent scenes retain their roots and shared scene roots are rejected explicitly', async () => {
  const input = {
    asset: { version: '2.0' },
    scene: 0,
    nodes: [{ name: 'first' }, { name: 'second' }],
    scenes: [{ nodes: [0] }, { nodes: [1] }]
  };
  const asset = await loadGltf3D(input);
  assert.equal(asset.scene.children[0].name, 'first');
  assert.equal(asset.scenes[1].children[0].name, 'second');
  asset.dispose();
  await assert.rejects(
    loadGltf3D({ ...input, scenes: [{ nodes: [0] }, { nodes: [0] }] }),
    error => code('WORLD3D_GLTF_UNSUPPORTED')(error) && error.message.includes('shared scene root')
  );
});

test('W3G05 omitted glTF inverse bind matrices are identity for every joint', async () => {
  const asset = await loadGltf3D(
    createAsset(json => {
      delete json.skins[0].inverseBindMatrices;
      return json;
    }),
    { decodeImage }
  );
  const mesh = asset.scene.getObjectByName('panel');
  assert.ok(mesh instanceof Mesh3D);
  const skeleton = mesh.skeleton;
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  near(skeleton.inverseBindMatrices, [...identity, ...identity]);
  asset.scene.updateWorldMatrices();
  skeleton.update(1);
  near(skeleton.boneMatrices.subarray(28, 31), [1, 1, 0]);
  asset.dispose();
});

test('W3G06 accessor byte offsets must be integers', async () => {
  await assert.rejects(
    loadGltf3D(
      createAsset(json => {
        const position = json.accessors[0];
        position.byteOffset = 0.5;
        json.bufferViews[position.bufferView].byteLength += 4;
        return json;
      }),
      { decodeImage }
    ),
    code('WORLD3D_GLTF_INVALID')
  );
});

test('W3G07 sparse accessors decode bounded values over a zero-filled base', async () => {
  const asset = await loadGltf3D(
    createAsset(json => {
      const position = json.accessors[0];
      delete position.bufferView;
      position.sparse = {
        count: 3,
        indices: { bufferView: json.accessors[5].bufferView, componentType: 5123 },
        values: { bufferView: json.accessors[1].bufferView }
      };
      return json;
    }),
    { decodeImage }
  );
  near(asset.geometries[0].getAttribute('position').data, [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0]);
  asset.dispose();
  await assert.rejects(
    loadGltf3D(
      createAsset(json => {
        const position = json.accessors[0];
        position.sparse = {
          count: position.count + 1,
          indices: { bufferView: json.accessors[3].bufferView, componentType: 5121 },
          values: { bufferView: json.accessors[1].bufferView }
        };
        json.bufferViews[position.sparse.values.bufferView].byteLength += 12;
        return json;
      }),
      { decodeImage }
    ),
    code('WORLD3D_GLTF_INVALID')
  );
});

test('W3G09 texture coordinate selection accepts UV0 and rejects unsupported UV sets', async () => {
  const fixture = (baseCoordinate, transformCoordinate) =>
    createAsset(json => {
      const texture = json.materials[0].pbrMetallicRoughness.baseColorTexture;
      texture.texCoord = baseCoordinate;
      if (transformCoordinate !== undefined) texture.extensions.KHR_texture_transform.texCoord = transformCoordinate;
      return json;
    });
  const asset = await loadGltf3D(fixture(1, 0), { decodeImage });
  assert.equal(asset.textures.length, 1);
  asset.dispose();
  for (const input of [fixture(1), fixture(0, 1)]) {
    await assert.rejects(
      loadGltf3D(input, { decodeImage }),
      error => code('WORLD3D_GLTF_UNSUPPORTED')(error) && error.detail === 'texture coordinate set 1'
    );
  }
});

test('W3G15 the green of a normal map points up the picture, as the tangents of the file say or else the material', async () => {
  const bytes = createAsset(json => {
    const [mesh] = json.meshes,
      [bare] = mesh.primitives,
      // The weights are four finite numbers for each vertex, which is all the loader asks of tangents.
      own = { ...bare, attributes: { ...bare.attributes, TANGENT: bare.attributes.WEIGHTS_0 } },
      { NORMAL: _, ...faces } = own.attributes,
      { count } = json.accessors[bare.attributes.POSITION],
      // An accessor without a view is zeros.
      TANGENT = json.accessors.push({ componentType: 5126, count, type: 'VEC4' }) - 1,
      zero = { ...bare, attributes: { ...bare.attributes, TANGENT } };
    mesh.primitives = [bare, own, { ...own, attributes: faces }, { ...bare, material: 1 }, zero];
    json.materials[0].normalTexture = { index: 0, scale: 0.5 };
    json.materials.push({ name: 'plain' });
    return json;
  });
  const asset = await loadGltf3D(bytes, { decodeImage }),
    meshes = [];
  asset.scene.traverse(node => {
    if (node instanceof Mesh3D) meshes.push(node);
  });
  assert.deepEqual(
    meshes.map(({ geometry, material }) => [
      geometry.getAttribute('tangent') !== undefined,
      material.invertNormalMapY,
      material.flatShading,
      material.normalScale
    ]),
    [
      [false, true, false, 0.5],
      [true, false, false, 0.5],
      // Without normals a file has flat faces, and its tangents are ignored.
      [false, true, true, 0.5],
      [false, false, false, 1],
      // Tangents of no length say nothing.
      [false, true, false, 0.5]
    ]
  );
  asset.dispose();
});

test('W3G08 the browser loader closes a decode completed after another image fails', async t => {
  const glb = createAsset(json => {
    json.textures.push({ source: 1 });
    json.images.push({ uri: 'invalid.png' });
    json.materials[0].normalTexture = { index: 1 };
    return json;
  });
  t.mock.method(globalThis, 'fetch', async url => new Response(String(url).endsWith('invalid.png') ? 'invalid' : glb));
  const originalDecoder = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  let releaseBitmap;
  let started;
  const startedDecode = new Promise(resolve => {
    started = resolve;
  });
  const lateBitmap = new Promise(resolve => {
    releaseBitmap = resolve;
  });
  let closes = 0;
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    value: async blob => {
      if (blob.type !== 'image/png') {
        await startedDecode;
        throw Error('invalid image');
      }
      started();
      return lateBitmap;
    }
  });
  try {
    await assert.rejects(loadGltfFromUrl3D('https://fixture.invalid/asset.glb'), code('WORLD3D_RESOURCE_FAILED'));
    releaseBitmap({
      close() {
        closes++;
      }
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(closes, 1);
  } finally {
    releaseBitmap({ close() {} });
    if (originalDecoder) Object.defineProperty(globalThis, 'createImageBitmap', originalDecoder);
    else delete globalThis.createImageBitmap;
  }
});

test('W3G14 a picture beside the file is kept for exportGlb3D when asked, and only then', async t => {
  const glb = createAsset(json => {
    json.images[0] = { uri: 'skin.png' };
    return json;
  });
  // A bitmap has no bytes the core could read, so a file that comes out again can only be the kept one.
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  t.mock.method(globalThis, 'fetch', async url => new Response(String(url).endsWith('skin.png') ? png : glb));
  const originalDecoder = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    value: async () => ({ width: 2, height: 2, close() {} })
  });
  try {
    for (const keepImageBytes of [true, undefined]) {
      const asset = await loadGltfFromUrl3D('https://fixture.invalid/asset.glb', { keepImageBytes }),
        lost = [],
        bytes = Buffer.from(exportGlb3D(asset.scene, { onLoss: loss => lost.push(loss.kind) }));
      assert.equal(bytes.includes(png), keepImageBytes === true);
      assert.equal(lost.includes('texture'), keepImageBytes !== true);
      asset.dispose();
    }
  } finally {
    if (originalDecoder) Object.defineProperty(globalThis, 'createImageBitmap', originalDecoder);
    else delete globalThis.createImageBitmap;
  }
});

test('W3G10 surface extensions set transmission, volume, clearcoat and sheen from their factors', async () => {
  const asset = await loadGltf3D(
    createAsset(json => {
      json.extensionsUsed.push(
        'KHR_materials_transmission',
        'KHR_materials_ior',
        'KHR_materials_volume',
        'KHR_materials_clearcoat',
        'KHR_materials_sheen'
      );
      json.extensionsRequired = ['KHR_materials_transmission'];
      Object.assign(json.materials[0].extensions, {
        KHR_materials_transmission: { transmissionFactor: 0.8 },
        KHR_materials_ior: { ior: 1.33 },
        KHR_materials_volume: { thicknessFactor: 0.5, attenuationColor: [0.25, 0.75, 0.5], attenuationDistance: 2 },
        KHR_materials_clearcoat: { clearcoatFactor: 0.5, clearcoatRoughnessFactor: 0.125 },
        KHR_materials_sheen: { sheenColorFactor: [1, 0.5, 0.25], sheenRoughnessFactor: 0.25 }
      });
      return json;
    }),
    { decodeImage }
  );
  let material;
  asset.scene.traverse(node => {
    if (node instanceof Mesh3D) material = node.material;
    return true;
  });
  assert.deepEqual(
    [
      material.transmission,
      material.ior,
      material.thickness,
      material.attenuationDistance,
      material.clearcoat,
      material.clearcoatRoughness,
      material.sheen,
      material.sheenRoughness
    ],
    [0.8, 1.33, 0.5, 2, 0.5, 0.125, 1, 0.25]
  );
  assert.deepEqual(
    [[...material.attenuationColor], [...material.sheenColor]],
    [
      [0.25, 0.75, 0.5],
      [1, 0.5, 0.25]
    ]
  );
  asset.dispose?.();
});

// One external backing view with non-zero offsets at every level. Write the bytes explicitly
// in glTF's little-endian order, independent of the test host's typed-array endianness.
function accessorCopyFixture({
  componentType = 5126,
  values,
  normalized = false,
  layout = 'packed',
  sparse = false
} = {}) {
  const formats = {
    5120: [1, 'setInt8'],
    5121: [1, 'setUint8'],
    5122: [2, 'setInt16'],
    5123: [2, 'setUint16'],
    5126: [4, 'setFloat32']
  };
  const [width, write] = formats[componentType];
  const itemBytes = width * 3,
    step = layout === 'strided' ? itemBytes + 4 : itemBytes;
  const sourceOffset = layout === 'unaligned' ? 1 : 4,
    viewOffset = 8,
    accessorOffset = 4;
  const viewLength = accessorOffset + step * 2 + itemBytes;
  const indexOffset = Math.ceil((viewOffset + viewLength + 4) / 4) * 4;
  const sourceLength = indexOffset + 12 + 32;
  const bytes = new Uint8Array(new ArrayBuffer(sourceOffset + sourceLength + 5), sourceOffset, sourceLength);
  bytes.fill(0xa5);
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      data[write](viewOffset + accessorOffset + i * step + j * width, values[i * 3 + j], true);
  for (let i = 0; i < 3; i++) data.setUint32(indexOffset + i * 4, i, true);
  const json = {
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ uri: 'offset.bin', byteLength: bytes.byteLength }],
    bufferViews: [
      {
        buffer: 0,
        byteOffset: viewOffset,
        byteLength: viewLength,
        ...(layout === 'strided' ? { byteStride: step } : {})
      },
      { buffer: 0, byteOffset: indexOffset, byteLength: 12 }
    ],
    accessors: [
      {
        bufferView: 0,
        byteOffset: accessorOffset,
        componentType,
        count: 3,
        type: 'VEC3',
        ...(normalized ? { normalized } : {})
      },
      { bufferView: 1, componentType: 5125, count: 3, type: 'SCALAR' }
    ],
    ...(componentType === 5126 ? {} : { extensionsRequired: ['KHR_mesh_quantization'] })
  };
  if (sparse) {
    const sparseIndex = indexOffset + 12,
      sparseValue = sparseIndex + 4;
    data.setUint8(sparseIndex, 1);
    for (let j = 0; j < 3; j++) data[write](sparseValue + j * width, 2 + j, true);
    json.bufferViews.push(
      { buffer: 0, byteOffset: sparseIndex, byteLength: 1 },
      { buffer: 0, byteOffset: sparseValue, byteLength: itemBytes }
    );
    json.accessors[0].sparse = { count: 1, indices: { bufferView: 2, componentType: 5121 }, values: { bufferView: 3 } };
  }
  return { json, bytes, data, positionStart: viewOffset + accessorOffset, loadBuffer: async () => bytes };
}

const arrayBytes = array => new Uint8Array(array.buffer, array.byteOffset, array.byteLength);

test('W3G11 packed accessor copies match strided and unaligned reads at nested byte offsets and own their output', async () => {
  const cases = [
    { componentType: 5126, values: [0, -0, 0.125, 1.5, 0, 0, 0.25, 1, 0] },
    { componentType: 5120, values: [-2, 0, 1, 3, -128, 0, 0, 127, 2] },
    { componentType: 5121, values: [0, 2, 1, 3, 255, 0, 0, 127, 2] },
    { componentType: 5122, values: [-2, 0, 1, 3, -32768, 0, 0, 32767, 2] },
    { componentType: 5123, values: [0, 2, 1, 3, 65535, 0, 0, 32767, 2] }
  ];
  for (const entry of cases)
    for (const layout of ['packed', 'strided', 'unaligned']) {
      const fixture = accessorCopyFixture({ ...entry, layout });
      const asset = await loadGltf3D(fixture.json, { loadBuffer: fixture.loadBuffer });
      try {
        const geometry = asset.geometries[0],
          positions = geometry.getAttribute('position').data,
          indices = geometry.index.data;
        assert.deepEqual(
          arrayBytes(positions),
          arrayBytes(new Float32Array(entry.values)),
          `${entry.componentType}/${layout}`
        );
        assert.deepEqual(arrayBytes(indices), arrayBytes(new Uint32Array([0, 1, 2])));
        const original = fixture.bytes.slice();
        assert.notEqual(positions.buffer, fixture.bytes.buffer);
        assert.notEqual(indices.buffer, fixture.bytes.buffer);
        positions[0] = 42;
        indices[0] = 2;
        assert.deepEqual(fixture.bytes, original);
        fixture.bytes.fill(0);
        assert.equal(positions[0], 42);
        assert.deepEqual([...indices], [2, 1, 2]);
      } finally {
        asset.dispose();
      }
    }
});

test('W3G12 normalized and sparse offset data retain their original decoding and range checks', async () => {
  const normalized = accessorCopyFixture({
    componentType: 5122,
    normalized: true,
    values: [-32768, 0, 32767, 0, 16384, 0, 32767, 0, 0]
  });
  const asset = await loadGltf3D(normalized.json, { loadBuffer: normalized.loadBuffer });
  near(asset.geometries[0].getAttribute('position').data, [-1, 0, 1, 0, 16384 / 32767, 0, 1, 0, 0]);
  asset.dispose();
  const sparse = accessorCopyFixture({ values: [0, -0, 0.125, 1.5, 0, 0, 0.25, 1, 0], sparse: true });
  const patched = await loadGltf3D(sparse.json, { loadBuffer: sparse.loadBuffer });
  near(patched.geometries[0].getAttribute('position').data, [0, 0, 0.125, 2, 3, 4, 0.25, 1, 0]);
  const output = patched.geometries[0].getAttribute('position').data;
  sparse.bytes.fill(0);
  near(output, [0, 0, 0.125, 2, 3, 4, 0.25, 1, 0]);
  patched.dispose();
  const bad = accessorCopyFixture({ values: [0, 0, 0, 1, 0, 0, 0, 1, 0] });
  bad.json.bufferViews[0].byteLength--;
  await assert.rejects(loadGltf3D(bad.json, { loadBuffer: bad.loadBuffer }), code('WORLD3D_GLTF_INVALID'));
  const excessive = accessorCopyFixture({ values: [0, 0, 0, 1, 0, 0, 0, 1, 0] });
  // A bufferless accessor still cannot bypass the decoded-byte budget.
  delete excessive.json.accessors[0].bufferView;
  excessive.json.accessors[0].count = 12 * 1024 * 1024;
  await assert.rejects(loadGltf3D(excessive.json, { loadBuffer: excessive.loadBuffer }), code('WORLD3D_BUDGET'));
});

test('W3G13 a decoder-provided aligned view uses its logical range, and malformed floats cannot enter geometry', async () => {
  const fixture = accessorCopyFixture({ values: [0, -0, 0.125, 1.5, 0, 0, 0.25, 1, 0] });
  const packed = fixture.bytes.subarray(fixture.positionStart, fixture.positionStart + 36);
  const packedView = fixture.json.bufferViews[0];
  packedView.byteLength = 36;
  packedView.byteOffset = 0;
  packedView.byteStride = 12;
  packedView.extensions = {
    EXT_meshopt_compression: {
      buffer: 0,
      byteOffset: 0,
      byteLength: 1,
      count: 3,
      byteStride: 12,
      mode: 'ATTRIBUTES',
      filter: 'NONE'
    }
  };
  delete fixture.json.accessors[0].byteOffset;
  const asset = await loadGltf3D(fixture.json, { loadBuffer: fixture.loadBuffer, decodeMeshopt: () => packed });
  const actual = asset.geometries[0].getAttribute('position').data;
  assert.deepEqual(arrayBytes(actual), arrayBytes(new Float32Array([0, -0, 0.125, 1.5, 0, 0, 0.25, 1, 0])));
  packed.fill(0);
  assert.equal(actual[3], 1.5);
  asset.dispose();

  // Keep the byte comparison with scalar reads for signed zero and subnormals. A signaling NaN at the
  // same offset must now be refused by geometry admission, including on the strided scalar path.
  const values = [0, -0, 0.125, 1.5, 0, 0, 0.25, 1, 0];
  const finite = accessorCopyFixture({ values });
  finite.data.setUint32(finite.positionStart, 1, true);
  const reference = new Float32Array(9);
  for (let i = 0; i < reference.length; i++) reference[i] = finite.data.getFloat32(finite.positionStart + i * 4, true);
  const converted = await loadGltf3D(finite.json, { loadBuffer: finite.loadBuffer });
  assert.deepEqual(arrayBytes(converted.geometries[0].getAttribute('position').data), arrayBytes(reference));
  converted.dispose();
  for (const layout of ['packed', 'strided', 'unaligned']) {
    const exceptional = accessorCopyFixture({ values, layout });
    exceptional.data.setUint32(exceptional.positionStart + 4, 0x7f800001, true);
    const original = exceptional.bytes.slice();
    await assert.rejects(loadGltf3D(exceptional.json, { loadBuffer: exceptional.loadBuffer }), {
      code: 'WORLD3D_INPUT_INVALID',
      detail: /position.*vertex 0.*component 1.*NaN/
    });
    assert.deepEqual(exceptional.bytes, original);
  }
});

test('W3G region stream defers glTF parsing and image decode to separate stages and closes images on exit', async t => {
  const { createRegionStream3D } = await import('@egret/engine/webgl2/world3d');
  const glb = createAsset();
  t.mock.method(globalThis, 'fetch', async () => new Response(glb));
  const was = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  let decoded = 0,
    closed = 0;
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    value: async () => {
      decoded++;
      return {
        width: 1,
        height: 1,
        close() {
          closed++;
        }
      };
    }
  });
  const stages = [];
  const stream = createRegionStream3D({
    load: (id, ctx) => loadGltfFromUrl3D(id, ctx),
    stepsPerFrame: 1,
    onStep: e => stages.push(e.stage),
    dispose: a => a.dispose()
  });
  try {
    const id = 'https://fixture.invalid/hero.glb';
    stream.focus([{ x: 1, z: 1, id }], { x: 1, z: 1 });
    stream.pump();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(decoded, 0);
    for (let i = 0; i < 5 && stream.blocked; i++) {
      stream.pump();
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.deepEqual(stages, ['load', 'decode', 'decode']);
    assert.equal(decoded, 1);
    assert.equal(stream.status(id), 'ready');
    stream.dispose();
    assert.equal(closed, 1);
  } finally {
    stream.dispose();
    if (was) Object.defineProperty(globalThis, 'createImageBitmap', was);
    else delete globalThis.createImageBitmap;
  }
});

test('cached glTF skips the root download, resolves siblings against the asset URL and checks byte limits', async t => {
  const uri = 'https://assets.invalid/chunk/asset.gltf';
  const bytes = new TextEncoder().encode(
    JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'data.bin', byteLength: 4 }], scenes: [{}] })
  );
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    return new Response(new Uint8Array(4));
  });
  await assert.rejects(loadGltfFromUrl3D(uri, { bytes, maxBytes: bytes.length - 1 }), code('WORLD3D_BUDGET'));
  const asset = await loadGltfFromUrl3D(uri, { bytes, maxBytes: bytes.length });
  asset.dispose();
  assert.deepEqual(requests, ['https://assets.invalid/chunk/data.bin']);
  assert.equal(bytes[0], 123);
});

test('unbounded response bodies stop at the first chunk over budget and release the reader', async t => {
  const { loadTexture3D } = await import('@egret/engine/webgl2/world3d');
  let cancels = 0,
    reads = 0;
  const body = new ReadableStream(
    {
      pull(controller) {
        reads++;
        controller.enqueue(new Uint8Array(4));
        if (reads === 5) controller.close();
      },
      cancel() {
        cancels++;
      }
    },
    { highWaterMark: 0 }
  );
  t.mock.method(globalThis, 'fetch', async () => new Response(body));
  await assert.rejects(loadTexture3D('image', { maxBytes: 6 }), code('WORLD3D_BUDGET'));
  assert.deepEqual([cancels, reads, body.locked], [1, 2, false]);
});

test('texture jobs respect decode scheduling and close aborted or rejected bitmaps exactly once', async t => {
  const { loadTexture3D, loadCubeTexture3D } = await import('@egret/engine/webgl2/world3d');
  const original = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'createImageBitmap', original);
    else delete globalThis.createImageBitmap;
  });
  const ac = new AbortController();
  const stages = [];
  const closed = [];
  let count = 0;
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    value: async () => {
      const n = ++count;
      if (n === 1) ac.abort();
      return {
        width: n === 6 ? 2 : 1,
        height: 1,
        close() {
          closed.push(n);
        }
      };
    }
  });
  t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array(2)));
  const schedule = async (stage, start) => {
    stages.push(stage);
    return start();
  };
  await assert.rejects(loadTexture3D('test.png', { signal: ac.signal, schedule }), code('WORLD3D_RESOURCE_FAILED'));
  await assert.rejects(loadCubeTexture3D(['a', 'b', 'c', 'd', 'e', 'f'], { schedule }));
  assert.deepEqual(closed.sort(), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(stages, Array(7).fill('decode'));
});

test('cancelling a stalled response releases its stream even if the host ignores the signal', {
  timeout: 3000
}, async t => {
  const controller = new AbortController();
  let cancels = 0;
  const stream = new ReadableStream(
    {
      pull() {
        controller.abort();
      },
      cancel() {
        cancels++;
      }
    },
    { highWaterMark: 0 }
  );
  t.mock.method(globalThis, 'fetch', async () => new Response(stream));
  await assert.rejects(loadGltfFromUrl3D('scene.glb', { signal: controller.signal }), code('WORLD3D_RESOURCE_FAILED'));
  assert.deepEqual([cancels, stream.locked], [1, false]);
});

test('a late host response is cancelled when the request already lost its region', async t => {
  const controller = new AbortController();
  let cancels = 0;
  const stream = new ReadableStream({
    cancel() {
      cancels++;
    }
  });
  t.mock.method(globalThis, 'fetch', async () => {
    controller.abort();
    return new Response(stream);
  });
  await assert.rejects(loadGltfFromUrl3D('scene.glb', { signal: controller.signal }), code('WORLD3D_RESOURCE_FAILED'));
  assert.deepEqual([cancels, stream.locked], [1, false]);
});
