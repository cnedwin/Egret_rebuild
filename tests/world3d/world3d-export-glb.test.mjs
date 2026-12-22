// SPDX-License-Identifier: Apache-2.0
// What exportGlb3D writes: a finished model saved and loaded again with its textures, materials, skin, morph targets
// and clips as they were, a file that keeps the rules of glTF, and a word for everything it cannot hold.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { PNG } from 'pngjs';
import {
  AnimationMixer3D,
  Attribute3D,
  Bone3D,
  Camera3D,
  Geometry3D,
  InstancedMesh3D,
  Light3D,
  Lod3D,
  Material3D,
  Mesh3D,
  Object3D,
  RenderTarget3D,
  Scene3D,
  Skeleton3D,
  Texture3D,
  createAnimationClip3D,
  createBoxGeometry3D,
  createCylinderGeometry3D,
  createCustomShader3D,
  createGeometry3D,
  createGeometryBuilder3D,
  createGlassMaterial3D,
  createMatcapMaterial3D,
  createPhongMaterial3D,
  createPlaneGeometry3D,
  createSdfRig3D,
  createSphereGeometry3D,
  createSprite3D,
  createStandardMaterial3D,
  createToonMaterial3D,
  createUnlitMaterial3D,
  exportGlb3D,
  linearToSrgb,
  loadGltf3D,
  mergeGeometries3D,
  sampleAnimationTrack3D,
  sdfCapsule,
  sdfMirror,
  sdfSphere,
  sdfUnion,
  ParticleEmitter3D
} from '@egret/engine/world3d';
import { checkGlb, readGlb } from './glb-structure.mjs';

const near = (actual, expected, epsilon = 1e-6, what = '') => {
  assert.equal(actual.length, expected.length, what);
  for (let i = 0; i < expected.length; i++)
    assert.ok(Math.abs(actual[i] - expected[i]) <= epsilon, `${what}[${i}] ${actual[i]} != ${expected[i]}`);
};
const invalid = { code: 'WORLD3D_INPUT_INVALID' };
/** Numbers from 0 to 1 that are the same in every run. */
function random(seed) {
  let state = seed;
  return () => (state = (Math.imul(state, 1103515245) + 12345) >>> 0) / 4294967296;
}
function paint(width, height, pixel) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
  return { width, height, data };
}
const decodeImage = async ({ bytes }) => {
  const { width, height, data } = PNG.sync.read(Buffer.from(bytes));
  return { width, height, data: new Uint8Array(data) };
};
/** The compressed data of a PNG, from its IDAT chunks. */
function compressed(file) {
  const parts = [],
    view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  for (let at = 8; at < file.length; at += view.getUint32(at) + 12)
    if (view.getUint32(at + 4) === 0x49444154) parts.push(file.subarray(at + 8, at + 8 + view.getUint32(at)));
  return Buffer.concat(parts);
}
/** Writes a model, checks the file, and gives it back loaded, with what was told to be lost. */
async function roundTrip(source, options = {}) {
  const lost = [],
    bytes = exportGlb3D(source, { ...options, onLoss: loss => lost.push(loss) }),
    glb = checkGlb(bytes),
    asset = await loadGltf3D(bytes, { decodeImage });
  return { bytes, glb, asset, lost, find: name => asset.scene.getObjectByName(name) };
}
const said = (lost, pattern) =>
  assert.ok(
    lost.some(({ message }) => pattern.test(message)),
    JSON.stringify(lost)
  );
const named = (object, name) => Object.assign(object, { name });

test('EG01 every map of a material comes back with its pixels, sampler, transform and coordinates', async () => {
  const next = random(7),
    noise = channels =>
      paint(16, 8, () => [next() * 256, next() * 256, next() * 256, channels === 4 ? next() * 256 : 255]);
  const pictures = {
    map: noise(4),
    metallicRoughnessMap: noise(3),
    normalMap: noise(3),
    occlusionMap: noise(3),
    emissiveMap: noise(3)
  };
  const texture = (key, options) => new Texture3D(pictures[key], { name: key, colorSpace: 'linear', ...options });
  const map = texture('map', { colorSpace: 'srgb', wrapS: 'clamp', wrapT: 'mirror', magFilter: 'nearest' });
  map.repeat.set([2, 3]);
  map.offset.set([0.25, -0.5]);
  map.rotation = 0.75;
  const material = createStandardMaterial3D({
    name: 'wood',
    map,
    metallicRoughnessMap: texture('metallicRoughnessMap', { minFilter: 'nearest' }),
    normalMap: texture('normalMap', { minFilter: 'nearest', mipmaps: false }),
    occlusionMap: texture('occlusionMap', { mipmaps: false, channel: 1 }),
    emissiveMap: texture('emissiveMap', { colorSpace: 'srgb' }),
    normalScale: 0.6,
    occlusionStrength: 0.3,
    emissive: [0.5, 1, 0.25],
    emissiveIntensity: 4
  });
  const geometry = createBoxGeometry3D();
  geometry.setAttribute(
    'uv1',
    new Attribute3D(
      geometry.getAttribute('uv').data.map(value => value / 2),
      2
    )
  );
  geometry.computeTangents();
  const { asset, glb, lost, find } = await roundTrip(named(new Mesh3D(geometry, material), 'crate'));
  assert.deepEqual(lost, []);
  assert.equal(glb.json.images.length, 5);
  // Between its levels a texture is blended, so each filter with mipmaps is the one glTF calls LINEAR of them.
  assert.deepEqual(
    glb.json.samplers.map(({ magFilter, minFilter, wrapS, wrapT }) => [magFilter, minFilter, wrapS, wrapT]).sort(),
    [
      [9728, 9987, 33071, 33648],
      [9729, 9728, 10497, 10497],
      [9729, 9729, 10497, 10497],
      [9729, 9986, 10497, 10497],
      [9729, 9987, 10497, 10497]
    ]
  );
  const back = find('crate').material;
  assert.equal(back.name, 'wood');
  for (const [key, picture] of Object.entries(pictures)) {
    const from = material[key],
      to = back[key];
    assert.deepEqual(to.source, picture, key);
    for (const field of ['name', 'wrapS', 'wrapT', 'magFilter', 'minFilter', 'mipmaps', 'colorSpace', 'channel'])
      assert.equal(to[field], from[field], key + '.' + field);
  }
  near(back.map.repeat, [2, 3]);
  near(back.map.offset, [0.25, -0.5]);
  near([back.map.rotation], [0.75]);
  // In the file the turn has the sign other programs read.
  const { baseColorTexture } = glb.json.materials[0].pbrMetallicRoughness;
  near([baseColorTexture.extensions.KHR_texture_transform.rotation], [-0.75]);
  // Another reader moves each map by its own transform; the engine moves all of the first set by that of the colour.
  near(back.normalMap.repeat, [2, 3]);
  assert.equal(back.occlusionMap.hasTransform, false);
  near([back.normalScale, back.occlusionStrength, back.emissiveIntensity], [0.6, 0.3, 4]);
  near(back.emissive, [0.5, 1, 0.25]);
  for (const name of ['position', 'normal', 'tangent', 'uv', 'uv1'])
    assert.deepEqual(asset.geometries[0].getAttribute(name).data, geometry.getAttribute(name).data, name);
  assert.deepEqual(asset.geometries[0].index.data, geometry.index.data);
  asset.dispose();

  // A glTF numbers its sets of coordinates from 0 without a gap, so a second set alone needs a first before it.
  const second = createBoxGeometry3D();
  second.setAttribute('uv1', second.getAttribute('uv')).removeAttribute('uv');
  const dots = paint(2, 2, (x, y) => [x * 90, y * 90, 40, 255]),
    only = await roundTrip(
      new Mesh3D(
        second,
        createStandardMaterial3D({
          map: new Texture3D(dots),
          occlusionMap: new Texture3D(dots, { colorSpace: 'linear', channel: 1 })
        })
      )
    ),
    [drawn] = only.asset.scene.children;
  said(only.lost, /maps that were left out for a mesh without texture coordinates/);
  assert.equal(only.lost.length, 1);
  assert.equal(drawn.material.map ?? undefined, undefined);
  assert.equal(drawn.material.occlusionMap.channel, 1);
  assert.deepEqual(drawn.geometry.getAttribute('uv1').data, second.getAttribute('uv1').data);
  only.asset.dispose();
});

test('EG02 a picture is written once, with its rows and its values as the engine draws them', async () => {
  const picture = paint(4, 3, (x, y) => [x * 60, y * 90, 128, x === 3 ? 100 : 255]),
    root = new Object3D(),
    add = (name, material) => root.addChild(named(new Mesh3D(createBoxGeometry3D(), material), name));
  // One picture three ways: by the same texture, by another texture, and by an equal copy.
  const shared = new Texture3D(picture, { name: 'tile' });
  add('a', createStandardMaterial3D({ map: shared }));
  add('b', createStandardMaterial3D({ map: shared, emissiveMap: new Texture3D(picture, { wrapS: 'clamp' }) }));
  add('c', createStandardMaterial3D({ map: new Texture3D({ ...picture, data: picture.data.slice() }) }));
  add('flipped', createStandardMaterial3D({ map: new Texture3D(picture, { flipY: true }) }));
  // Read as sRGB by the engine although it is a normal map, so the file must hold the values the shader gets.
  add('mixed', createStandardMaterial3D({ normalMap: new Texture3D(picture) }));
  add('light', createStandardMaterial3D({ map: new Texture3D(picture, { colorSpace: 'linear' }) }));
  const { glb, asset, find, lost } = await roundTrip(root);
  assert.deepEqual(lost, []);
  assert.equal(glb.json.images.length, 4);
  assert.deepEqual(find('b').material.map.source.data, picture.data);
  const rows = find('flipped').material.map.source.data;
  assert.deepEqual(rows.subarray(0, 16), picture.data.subarray(32, 48));
  assert.deepEqual(rows.subarray(32, 48), picture.data.subarray(0, 16));
  const linear = find('mixed').material.normalMap.source.data;
  assert.equal(linear[2], 55);
  // An alpha is a share in either colour space.
  assert.deepEqual([linear[3], linear[15]], [255, 100]);
  assert.equal(find('light').material.map.source.data[2], Math.round(linearToSrgb(128 / 255) * 255));
  asset.dispose();
});

test('EG15 the relief of a normal map comes back the same way up, with the tangents of the model or without', async () => {
  const picture = paint(3, 2, (x, y) => [10 + x * 60, 30 + y * 90 + x, 200, 90]),
    turned = Uint8Array.from(picture.data, (value, i) => (i % 4 === 1 ? 255 - value : value)),
    root = new Object3D(),
    // One texture for all: its picture is written once each way.
    normalMap = new Texture3D(picture, { name: 'bumps', colorSpace: 'linear' }),
    smooth = createBoxGeometry3D(),
    framed = createBoxGeometry3D().computeTangents(),
    add = (name, geometry, options) =>
      root.addChild(named(new Mesh3D(geometry, createStandardMaterial3D({ normalMap, ...options })), name));
  add('down', smooth);
  add('up', smooth, { invertNormalMapY: true });
  add('framed down', framed);
  add('framed up', framed, { invertNormalMapY: true });
  // Flat faces take the tangents out of the file with the normals. Those of a file point the green the other way.
  add('flat', framed, { flatShading: true });
  const [ofFile, bare] = [0, 1].map(() => createBoxGeometry3D().computeTangents()),
    other = attribute => {
      for (let i = 3; i < attribute.data.length; i += 4) attribute.data[i] *= -1;
      attribute.touch();
    };
  other(ofFile.getAttribute('tangent'));
  other(bare.getAttribute('tangent'));
  bare.removeAttribute('normal');
  add('flat of a file', ofFile, { flatShading: true });
  add('flat of a file up', ofFile, { flatShading: true, invertNormalMapY: true });
  add('of a file, no normals', bare);
  const one = add('one', smooth);
  root.addChild(named(new Mesh3D(framed, one.material), 'same material'));
  const { glb, asset, find, lost } = await roundTrip(root);
  assert.deepEqual(lost, []);
  assert.equal(glb.json.images.length, 2);
  for (const [name, up, pixels] of [
    ['down', true, turned],
    ['up', true, picture.data],
    ['framed down', false, picture.data],
    ['framed up', false, picture.data],
    ['flat', true, turned],
    ['flat of a file', true, picture.data],
    ['flat of a file up', true, turned],
    ['of a file, no normals', true, picture.data],
    ['one', true, turned],
    ['same material', false, picture.data]
  ]) {
    const { material } = find(name);
    assert.equal(material.invertNormalMapY, up, name);
    assert.deepEqual(material.normalMap.source.data, new Uint8Array(pixels), name);
  }
  // Tangents that are written carry the option themselves.
  const side = name => find(name).geometry.getAttribute('tangent')?.data[3];
  assert.deepEqual(['framed down', 'framed up', 'same material', 'flat', 'down'].map(side), [
    1,
    -1,
    1,
    undefined,
    undefined
  ]);
  asset.dispose();

  // A flat file cannot say that red lies the other way: that is told.
  const told = async (geometry, map) => {
      const back = await roundTrip(
        new Mesh3D(geometry, createStandardMaterial3D({ normalMap, flatShading: true, ...(map && { map }) }))
      );
      back.asset.dispose();
      return back.lost.filter(({ message }) => /relief/.test(message)).map(({ kind }) => kind);
    },
    both = createGeometryBuilder3D()
      .add(framed)
      .add(ofFile, { position: [3, 0, 0] })
      .build(),
    across = new Texture3D(picture);
  assert.deepEqual(await told(both), []);
  // Parts whose tangents point the green both ways stand apart, each with its own picture.
  const flat = createStandardMaterial3D({ normalMap, flatShading: true, vertexColors: true }),
    apart = async geometry => {
      const back = await roundTrip(new Mesh3D(geometry, flat)),
        { json } = back.glb;
      back.asset.dispose();
      assert.deepEqual(back.lost, []);
      return json.meshes[0].primitives.map(({ indices, material }) => {
        const { index } = json.materials[material].normalTexture;
        return [
          back.glb.accessor(indices),
          Buffer.compare(back.glb.image(json.textures[index].source), back.glb.image(0)) === 0
        ];
      });
    };
  const [first, second, ...others] = await apart(both);
  assert.equal(others.length, 0);
  assert.notEqual(first[1], second[1]);
  assert.ok(first[0].length === 36 && first[0].every(vertex => vertex < framed.vertexCount));
  assert.ok(second[0].length === 36 && second[0].every(vertex => vertex >= framed.vertexCount));
  // However small a part is beside another.
  const small = createGeometryBuilder3D()
    .add(createSphereGeometry3D({ widthSegments: 64, heightSegments: 32 }).computeTangents())
    .add(ofFile)
    .build();
  assert.deepEqual(
    (await apart(small)).map(([corners]) => corners.length > 36),
    [true, false]
  );

  // A tangent of no length has no word in a file. Triangles that have only such do without.
  const still = createBoxGeometry3D();
  still.getAttribute('uv').data.fill(0.5);
  const partly = createGeometryBuilder3D()
      .add(still)
      .add(framed, { position: [3, 0, 0] })
      .build(),
    written = await roundTrip(new Mesh3D(partly, createStandardMaterial3D({ normalMap, vertexColors: true })));
  written.asset.dispose();
  assert.deepEqual(written.lost, []);
  const [withThem, without] = written.glb.json.meshes[0].primitives,
    directions = written.glb.accessor(withThem.attributes.TANGENT),
    normals = written.glb.accessor(withThem.attributes.NORMAL);
  assert.equal(without.attributes.TANGENT, undefined);
  assert.ok(written.glb.accessor(without.indices).every(vertex => vertex < still.vertexCount));
  assert.ok(written.glb.accessor(withThem.indices).every(vertex => vertex >= still.vertexCount));
  // Programs that read all vertices find unit vectors across the normals.
  for (let v = 0; v < partly.vertexCount; v++) {
    const [x, y, z] = directions.slice(v * 4, v * 4 + 3),
      [nx, ny, nz] = normals.slice(v * 3, v * 3 + 3);
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-5 && Math.abs(x * nx + y * ny + z * nz) < 1e-5);
  }
  across.repeat.set([-1, 1]);
  assert.deepEqual(await told(framed, across), ['attribute']);
  assert.deepEqual(await told(smooth, across), [], 'without tangents the file is right by itself');
  across.repeat.set([1, -1]);
  assert.deepEqual(await told(framed, across), []);

  // One geometry drawn flat by one mesh and smooth by another keeps a list of triangles for each.
  const palette = createGeometryBuilder3D()
      .add(still)
      .add(createPlaneGeometry3D())
      .add(ofFile, { position: [3, 0, 0] })
      .build(),
    end = still.vertexCount + 4,
    smoothOne = createStandardMaterial3D({ normalMap, vertexColors: true });
  for (const order of [
    [flat, smoothOne],
    [smoothOne, flat]
  ]) {
    const both = new Object3D();
    for (const material of order)
      both.addChild(named(new Mesh3D(palette, material), material === flat ? 'flat' : 'smooth'));
    const { json, ...file } = readGlb(exportGlb3D(both)),
      parts = Object.fromEntries(
        json.nodes
          .filter(({ mesh }) => mesh !== undefined)
          .map(({ name, mesh }) => [
            name,
            json.meshes[mesh].primitives.map(({ indices }) => [...file.accessor(indices)])
          ])
      ),
      ofPart = corners => [corners.some(v => v < still.vertexCount), corners.some(v => v >= end)];
    // Flat, the box without a mapping goes with either side. Smooth, it alone does without tangents.
    assert.deepEqual(parts.flat.map(ofPart).sort(), [
      [false, false],
      [true, true]
    ]);
    assert.deepEqual(parts.smooth.map(ofPart), [
      [false, true],
      [true, false]
    ]);
    for (const corners of Object.values(parts)) assert.equal(corners.flat().length, 36 + 6 + 36);
  }

  const point = createBoxGeometry3D();
  point.getAttribute('uv').data.fill(0.5);
  // One shape stays one primitive with one picture: slivers and faces without a mapping are not another side.
  for (const [shape, material] of [
    [createSphereGeometry3D().computeTangents(), flat],
    [createCylinderGeometry3D({ radiusTop: 0 }).computeTangents(), flat],
    [point.computeTangents(), flat]
  ]) {
    const { json } = readGlb(exportGlb3D(new Mesh3D(shape, material)));
    assert.equal(json.meshes[0].primitives.length, 1);
    assert.equal(json.images.length, 1);
  }
  // Parts without a mapping show no relief, so they need no picture of their own. A strip along v does.
  const beside = (values, material) => {
    const strip = createPlaneGeometry3D(),
      { data } = strip.getAttribute('uv');
    for (let i = 0; i < data.length; i += 2) data.set(values(data[i], data[i + 1]), i);
    const joined = createGeometryBuilder3D().add(strip).add(ofFile).build(),
      { json } = checkGlb(exportGlb3D(new Mesh3D(joined, material)));
    return [json.meshes[0].primitives.length, json.images.length];
  };
  assert.deepEqual(
    beside(() => [0.3, 0.7], smoothOne),
    [2, 1]
  );
  assert.deepEqual(
    beside((_, v) => [0.3, v], smoothOne),
    [2, 2]
  );
  assert.deepEqual(
    beside(() => [0.3, 0.7], flat),
    [1, 1]
  );
  assert.deepEqual(
    beside((_, v) => [0.3, v], flat),
    [2, 2]
  );
  // Nor do they in a group of their own.
  for (const material of [smoothOne, flat]) {
    const joined = mergeGeometries3D([point, ofFile], true),
      { json } = checkGlb(exportGlb3D(new Mesh3D(joined, [material, material])));
    assert.deepEqual([json.meshes[0].primitives.length, json.images.length], [2, 1]);
  }
  // Many such faces, and tangents that no primitive needs.
  const wide = createSphereGeometry3D({ widthSegments: 320, heightSegments: 200 });
  wide.getAttribute('uv').data.fill(0.5);
  wide.computeTangents().getAttribute('tangent').data.fill(0);
  for (const material of [flat, smoothOne]) {
    const { json } = checkGlb(exportGlb3D(new Mesh3D(wide, material)));
    assert.equal(json.accessors[json.meshes[0].primitives[0].indices].count, wide.index.count);
    assert.equal(json.meshes[0].primitives[0].attributes.TANGENT, undefined);
  }
  // A vertex without a tangent takes the one that its triangle is drawn with.
  const edge = createGeometry3D({
    positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    indices: [0, 1, 2, 0, 2, 3]
  });
  edge.setAttribute(
    'tangent',
    new Attribute3D(new Float32Array([1, 0, 0, -1, 1, 0, 0, -1, 1, 0, 0, -1, 0, 0, 0, 1]), 4)
  );
  const filled = checkGlb(exportGlb3D(new Mesh3D(edge, createStandardMaterial3D({ normalMap }))));
  assert.deepEqual(
    [...filled.accessor(filled.json.meshes[0].primitives[0].attributes.TANGENT)],
    Array(4).fill([1, 0, 0, -1]).flat()
  );

  // The bytes of a file are written as they are, which is right for a map that came from a glTF and told for another.
  const file = new Uint8Array(
      PNG.sync.write(Object.assign(new PNG({ width: 3, height: 2 }), { data: Buffer.from(picture.data) }))
    ),
    given = async options => {
      const texture = new Texture3D(picture, { name: 'bumps', colorSpace: 'linear' }),
        material = createStandardMaterial3D({ normalMap: texture, ...options }),
        back = await roundTrip(new Mesh3D(smooth, material), { image: () => file });
      back.asset.dispose();
      assert.deepEqual(back.glb.image(0), file);
      return back.lost;
    };
  assert.deepEqual(await given({ invertNormalMapY: true }), []);
  said(await given({}), /The texture "bumps" was written as its file has it.*its relief is upside down/);
});

test('EG03 the PNG encoder keeps every pixel of any picture and makes small files', () => {
  const next = random(3),
    byte = () => next() * 256,
    encode = picture => {
      const material = createStandardMaterial3D({ map: new Texture3D(picture) });
      return readGlb(exportGlb3D(new Mesh3D(createBoxGeometry3D(), material))).image(0);
    };
  const kinds = {
    grey: () => {
      const value = byte();
      return [value, value, value, 255];
    },
    greyAlpha: () => {
      const value = byte();
      return [value, value, value, byte()];
    },
    colour: () => [byte(), byte(), byte(), 255],
    all: () => [byte(), byte(), byte(), byte()],
    few: () =>
      [
        [0, 0, 9, 255],
        [0, 255, 0, 128],
        [255, 0, 0, 0]
      ][Math.floor(next() * 3)],
    one: () => [9, 8, 7, 255],
    smooth: (x, y) => [x * 2, y * 2, (x + y) & 255, 255],
    far: (x, y) => [(x * 7919 + (y % 130) * 104729) & 255, y % 130, x & 255, 255]
  };
  for (const [kind, pixel] of Object.entries(kinds))
    for (const [width, height] of [
      [1, 1],
      [1, 9],
      [9, 1],
      [5, 3],
      [130, 270],
      [300, 257]
    ]) {
      const picture = paint(width, height, pixel),
        file = encode(picture),
        back = PNG.sync.read(Buffer.from(file));
      assert.deepEqual([back.width, back.height], [width, height], kind);
      assert.ok(Buffer.from(picture.data).equals(back.data), kind + ' ' + width + 'x' + height);
      // pngjs does not look at the sum that ends the compressed data; zlib refuses data whose sum is wrong.
      assert.equal(inflateSync(compressed(file)).length % height, 0);
      // Never more than the pixels as they are, with a filter for each row, the headers and the deflate framing.
      assert.ok(file.length <= picture.data.length + height + 80 + 1100, kind + ' is ' + file.length);
    }
  // Colours used so unevenly that the code for their code lengths would be longer than the 7 bits deflate allows it:
  // one is 2 bits long, one 3, two 4, three 5, and on as Fibonacci's numbers do, scattered among the colours.
  for (let round = 0; round < 40; round++) {
    const bits = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55].flatMap((count, i) => new Array(count).fill(i + 2));
    for (let i = bits.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [bits[i], bits[j]] = [bits[j], bits[i]];
    }
    const total = bits.reduce((sum, length) => sum + 2 ** -length, 0),
      picture = paint(4000, 1, () => {
        let left = next() * total,
          color = 0;
        while (color < bits.length - 1 && (left -= 2 ** -bits[color]) > 0) color++;
        return [0, color, 255, 255];
      }),
      file = encode(picture);
    assert.equal(inflateSync(compressed(file)).length, 4001);
    assert.ok(Buffer.from(picture.data).equals(PNG.sync.read(Buffer.from(file)).data));
  }
  // A brick wall and a soft gradient, 512 texels wide, against the strongest setting of another encoder.
  const brick = paint(512, 512, (x, y) => {
    const row = y >> 5,
      along = (x + (row & 1) * 32) & 63;
    return along < 3 || (y & 31) < 3 ? [180, 178, 170, 255] : [150 + ((row * 91 + (x >> 6) * 37) % 40), 70, 50, 255];
  });
  const soft = paint(512, 512, (x, y) => [128 + 100 * Math.sin(x / 40), 128 + 90 * Math.cos(y / 31), 90, 255]);
  for (const picture of [brick, soft]) {
    const other = PNG.sync.write(Object.assign(new PNG(picture), { data: Buffer.from(picture.data) }), {
      deflateLevel: 9
    });
    assert.ok(encode(picture).length < other.length, encode(picture).length + ' < ' + other.length);
  }
  assert.ok(encode(brick).length < 5000);
});

test('EG04 bytes of a picture that are known are kept, and pictures the core cannot read are asked for', async () => {
  const picture = paint(8, 8, (x, y) => [x * 30, y * 30, 0, 255]),
    file = new Uint8Array(PNG.sync.write(Object.assign(new PNG(picture), { data: Buffer.from(picture.data) }))),
    jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]),
    bitmap = { width: 8, height: 8 },
    mesh = source =>
      new Mesh3D(createBoxGeometry3D(), createStandardMaterial3D({ map: new Texture3D(source, { name: 'photo' }) }));
  const write = (source, options = {}) => {
    const lost = [],
      bytes = exportGlb3D(mesh(source), { ...options, onLoss: loss => lost.push(loss) });
    return { glb: checkGlb(bytes), bytes, lost };
  };
  // The option's bytes are written as they are, even for a picture only the browser can read.
  const given = write(bitmap, { image: texture => (texture.name === 'photo' ? jpeg : undefined) });
  assert.deepEqual(given.lost, []);
  assert.deepEqual(given.glb.image(0), jpeg);
  assert.equal(given.glb.json.images[0].mimeType, 'image/jpeg');
  // Pixels as a canvas gives them, in a Uint8ClampedArray.
  const canvas = { width: 8, height: 8, data: new Uint8ClampedArray(picture.data) },
    drawn = write(bitmap, { image: () => canvas });
  assert.deepEqual((await decodeImage({ bytes: drawn.glb.image(0) })).data, picture.data);
  // Without either the model is written without the map, and the caller hears of it.
  const missing = write(bitmap);
  assert.equal(missing.glb.json.textures, undefined);
  assert.deepEqual(
    missing.lost.map(({ kind, name }) => [kind, name]),
    [['texture', 'photo']]
  );
  assert.match(missing.lost[0].message, /only the browser can read.*image option/);
  said(write(new RenderTarget3D(4, 4)).lost, /drawn by the renderer/);
  said(write({ width: 4, height: 4, format: 'bc1', levels: [new Uint8Array(8)] }).lost, /held as bc1 blocks/);
  said(write(bitmap, { image: () => Uint8Array.from([82, 73, 70, 70]) }).lost, /not a PNG, JPEG or KTX2/);
  for (const wrong of [
    Promise.resolve(file),
    null,
    'x',
    { width: 2, height: 2, data: new Uint8Array(4) },
    // The byte count fits, but a PNG cannot hold a fraction of a row or column.
    { width: 0.5, height: 2, data: new Uint8Array(4) },
    { width: 2, height: 0.5, data: new Uint8Array(4) },
    { width: 0, height: 0, data: new Uint8Array(0) }
  ])
    assert.throws(() => write(bitmap, { image: () => wrong }), invalid);

  // A loaded model written again has the same files when they were kept, however they were decoded.
  const first = write(bitmap, { image: () => file }).bytes;
  for (const keepImageBytes of [true, false]) {
    const asset = await loadGltf3D(first, { decodeImage, keepImageBytes }),
      again = readGlb(exportGlb3D(asset.scene)).image(0);
    assert.equal(Buffer.from(again).equals(file), keepImageBytes);
    assert.deepEqual((await decodeImage({ bytes: again })).data, picture.data);
    // Paint on the picture, and the kept file is no longer its file.
    const { source } = asset.textures[0];
    source.data[0] = 77;
    asset.textures[0].touch();
    assert.equal((await decodeImage({ bytes: readGlb(exportGlb3D(asset.scene)).image(0) })).data[0], 77);
    asset.dispose();
  }
  // Basis Universal data in a KTX2 file: its header, whose format is 0, and level data the test leaves empty.
  const ktx2 = new Uint8Array(80);
  ktx2.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
  const basis = write(bitmap, { image: () => ktx2 });
  assert.deepEqual(basis.lost, []);
  assert.deepEqual(basis.glb.json.extensionsRequired, ['KHR_texture_basisu']);
  assert.deepEqual(basis.glb.image(0), ktx2);
  ktx2[12] = 131;
  said(write(bitmap, { image: () => ktx2 }).lost, /without Basis Universal data/);
  // Kept bytes cannot be turned over; pixels can, and without them the map is left out rather than upside down.
  const opaque = await loadGltf3D(first, { decodeImage: async () => ({ width: 8, height: 8 }), keepImageBytes: true });
  opaque.textures[0].flipY = true;
  const lost = [];
  assert.equal(readGlb(exportGlb3D(opaque.scene, { onLoss: loss => lost.push(loss) })).json.images, undefined);
  said(lost, /flipY turns its rows over/);
  opaque.dispose();
});

test('EG05 the factors of a material come back, and what a .glb lacks is named', async () => {
  const root = new Object3D(),
    add = (name, material) => {
      material.name = name;
      root.addChild(named(new Mesh3D(createBoxGeometry3D(), material), name));
      return material;
    };
  add('plain', createStandardMaterial3D({ color: [0.1, 0.2, 0.3], metallic: 0.7, roughness: 0.4 }));
  add('leaf', createStandardMaterial3D({ alphaMode: 'mask', alphaCutoff: 0.3, side: 'double' }));
  add('smoke', createStandardMaterial3D({ opacity: 0.25 }));
  add('sign', createUnlitMaterial3D({ color: [1, 0.5, 0] }));
  add('sun', createStandardMaterial3D({ emissive: [3, 1.5, 0], emissiveIntensity: 2 }));
  const glass = add('glass', createGlassMaterial3D({ transmission: 0.9, ior: 1.33, thickness: 0.2 }));
  glass.attenuationColor.set([0.2, 0.9, 0.4]);
  glass.attenuationDistance = 2.5;
  const car = add('car', createStandardMaterial3D({ flatShading: true }));
  car.clearcoat = 0.8;
  car.clearcoatRoughness = 0.2;
  car.sheen = 0.5;
  car.sheenColor.set([1, 0.5, 0.25]);
  car.sheenRoughness = 0.3;
  const { asset, lost, find, glb } = await roundTrip(root),
    m = name => find(name).material;
  assert.deepEqual(lost, []);
  near([...m('plain').color, m('plain').metallic, m('plain').roughness], [0.1, 0.2, 0.3, 0.7, 0.4]);
  assert.deepEqual([m('leaf').alphaMode, m('leaf').alphaCutoff, m('leaf').side], ['mask', 0.3, 'double']);
  assert.deepEqual([m('smoke').alphaMode, m('smoke').opacity, m('smoke').depthWrite], ['blend', 0.25, false]);
  assert.equal(m('sign').shading, 'unlit');
  near(
    Array.from(m('sun').emissive, value => value * m('sun').emissiveIntensity),
    [6, 3, 0]
  );
  near([m('glass').transmission, m('glass').ior, m('glass').thickness], [0.9, 1.33, 0.2]);
  near([...m('glass').attenuationColor, m('glass').attenuationDistance], [0.2, 0.9, 0.4, 2.5]);
  near([m('car').clearcoat, m('car').clearcoatRoughness, m('car').sheenRoughness], [0.8, 0.2, 0.3]);
  near(
    Array.from(m('car').sheenColor, value => value * m('car').sheen),
    [0.5, 0.25, 0.125]
  );
  assert.equal(m('car').flatShading, true);
  assert.equal(m('plain').flatShading, false);
  assert.equal(glb.json.materials.length, 7);
  asset.dispose();

  // Everything here is more than a glTF material holds; each is said in a sentence that names the material.
  const odd = new Object3D(),
    put = (name, material, change = {}) => {
      odd.addChild(named(new Mesh3D(createBoxGeometry3D(), Object.assign(material, { name }, change)), name));
    };
  put('water', createStandardMaterial3D(), { shader: createCustomShader3D({ key: 'waves', glsl: 'x' }) });
  put('comic', createToonMaterial3D());
  put('overlay', createUnlitMaterial3D(), { screenSpace: true });
  put('shiny', createPhongMaterial3D({ shininess: 100 }));
  put('ball', createMatcapMaterial3D({ matcap: new Texture3D(paint(1, 1, () => [1, 2, 3, 255])) }));
  put('fire', createStandardMaterial3D({ blending: 'additive', fog: false, toneMapped: false, depthTest: false }));
  put('wires', createStandardMaterial3D({ wireframe: true }), { softness: 1, polygonOffset: [1, 1] });
  put('lamp', createStandardMaterial3D({ color: [2, 0, 0], side: 'back' }));
  put('floor', createStandardMaterial3D(), { lightMap: new Texture3D(paint(1, 1, () => [1, 2, 3, 255])) });
  const { lost: named2, glb: file } = await roundTrip(odd);
  assert.equal(file.json.textures, undefined);
  for (const pattern of [
    /"water" draws with a shader of its own \(waves\)/,
    /"comic" has toon lighting/,
    /"overlay" was written without.*screen coordinates/,
    /"shiny" has phong lighting.*roughness 0\.37/,
    /"ball" has matcap lighting.*without the picture/,
    /"fire" was written without.*additive blending, drawing without a depth test, keeping clear of fog and keeping/,
    /"wires" was written without.*wireframe, fading.* and the depth offset/,
    /"lamp" draws the back/,
    /"lamp" has values outside 0 to 1/,
    /"floor" was written without.*the light map/
  ])
    said(named2, pattern);
  assert.ok(named2.every(({ kind, name, message }) => kind === 'material' && name !== '' && message.endsWith('.')));
});

/** A bar of two bones, bound where its mesh stands, whose upper half follows the upper bone. */
function bar() {
  const root = named(new Object3D(), 'rig'),
    hip = named(new Bone3D(), 'hip'),
    knee = named(new Bone3D(), 'knee');
  root.setPosition(3, 0, -1);
  root.addChild(hip);
  hip.setPosition(0, 0.5, 0);
  hip.addChild(knee);
  knee.setPosition(0, 1, 0);
  const geometry = named(createBoxGeometry3D({ height: 2, heightSegments: 4 }), 'bar'),
    { data, count } = geometry.getAttribute('position'),
    joints = new Uint8Array(count * 4),
    weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const share = Math.min(1, Math.max(0, data[i * 3 + 1] + 0.5));
    joints.set([1, 0, 0, 0], i * 4);
    weights.set([share, 1 - share, 0, 0], i * 4);
  }
  geometry.setAttribute('joints', new Attribute3D(joints, 4));
  geometry.setAttribute('weights', new Attribute3D(weights, 4));
  const mesh = named(new Mesh3D(geometry, createStandardMaterial3D()), 'skin');
  mesh.setPosition(0, 1, 0);
  root.addChild(mesh);
  mesh.bind(new Skeleton3D([hip, knee]));
  return { root, hip, knee, mesh };
}
/** Where the bones and the shares of each vertex put it, as the renderers work it out. */
function skinned(mesh, frame) {
  const { skeleton, geometry, bindMatrix } = mesh;
  let top = mesh;
  while (top.parent) top = top.parent;
  top.updateWorldMatrices();
  skeleton.update(frame);
  const positions = geometry.getAttribute('position').data,
    joints = geometry.getAttribute('joints').data,
    weights = geometry.getAttribute('weights').data,
    out = [],
    apply = (m, p) => [0, 1, 2].map(r => m[r] * p[0] + m[r + 4] * p[1] + m[r + 8] * p[2] + m[r + 12]);
  for (let i = 0; i * 3 < positions.length; i++) {
    const bound = apply(bindMatrix, positions.subarray(i * 3, i * 3 + 3)),
      sum = [0, 0, 0];
    for (let c = i * 4; c < i * 4 + 4; c++) {
      const at = apply(skeleton.boneMatrices.subarray(joints[c] * 16, joints[c] * 16 + 16), bound);
      for (let a = 0; a < 3; a++) sum[a] += at[a] * weights[c];
    }
    out.push(...sum);
  }
  return out;
}

test('EG06 a skinned model and its clips move as before', async () => {
  const { root, mesh } = bar();
  const clip = createAnimationClip3D({
    name: 'bend',
    duration: 2,
    tracks: [
      {
        targetName: 'knee',
        path: 'quaternion',
        times: [0, 0.5, 1],
        values: [0, 0, 0, 1, 0, 0, Math.SQRT1_2, Math.SQRT1_2, 0, 0.6, 0, 0.8]
      },
      { targetName: 'hip', path: 'position', times: [0, 1], values: [0, 0.5, 0, 1, 1, 0], interpolation: 'step' },
      {
        targetName: 'hip',
        path: 'scale',
        times: [0, 1.5],
        interpolation: 'cubic',
        values: [0, 0, 0, 1, 1, 1, 1, 2, 3, 3, 2, 1, 2, 2, 2, 4, 4, 4]
      }
    ]
  });
  // The model is saved in the middle of a movement; that pose is where the file rests.
  root.getObjectByName('knee').setQuaternion(0, 0, 0.6, 0.8);
  const { asset, lost, find, glb } = await roundTrip(root, { animations: [clip] });
  assert.deepEqual(lost, []);
  assert.deepEqual(
    asset.animations.map(({ name, duration }) => [name, duration]),
    [['bend', 2]]
  );
  const back = find('skin');
  assert.deepEqual(
    back.skeleton.bones.map(bone => bone.name),
    ['hip', 'knee']
  );
  assert.equal(glb.json.accessors[glb.json.meshes[0].primitives[0].attributes.JOINTS_0].componentType, 5121);
  near(skinned(back, 1), skinned(mesh, 1), 1e-5, 'rest');
  const mixers = [new AnimationMixer3D(root), new AnimationMixer3D(asset.scene)];
  mixers[0].clipAction(clip).play();
  mixers[1].clipAction(asset.animations[0]).play();
  let frame = 2,
    moved = 0;
  const rest = skinned(mesh, frame++);
  for (const step of [0.1, 0.35, 0.2, 0.3, 0.4, 0.4, 0.2, 0.3]) {
    for (const mixer of mixers) mixer.update(step);
    const from = skinned(mesh, frame),
      to = skinned(back, frame++);
    near(to, from, 1e-5, 'after ' + frame);
    moved = Math.max(moved, ...from.map((value, i) => Math.abs(value - rest[i])));
    near(find('hip').matrixWorld, root.getObjectByName('hip').matrixWorld, 1e-5);
  }
  assert.ok(moved > 0.5);
  asset.dispose();

  // A second mesh on the same bones shares the skin; one bound elsewhere has its own.
  const twin = root.addChild(named(new Mesh3D(mesh.geometry, mesh.material), 'twin'));
  twin.bind(mesh.skeleton, mesh.bindMatrix);
  const other = root.addChild(named(new Mesh3D(mesh.geometry, mesh.material), 'other'));
  other.bind(mesh.skeleton, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 5, 1]);
  const both = await roundTrip(root);
  assert.equal(both.glb.json.skins.length, 2);
  assert.equal(both.glb.json.meshes.length, 1);
  near(skinned(both.find('other'), 1), skinned(other, frame + 1), 1e-5);
  both.asset.dispose();

  // Written without the bones it hangs from, the mesh is kept and the skeleton named.
  const alone = await roundTrip(mesh);
  assert.equal(alone.find('skin').skeleton, undefined);
  said(alone.lost, /"skin" was written without its skeleton: 2 of its 2 bones are not in the model/);
  alone.asset.dispose();
});

test('EG07 a rig made from a distance field is saved with its clips and plays the same', async () => {
  const body = sdfSphere(0.3, { at: [0, 0.3, 0], color: 0xcc8844 }),
    arm = sdfCapsule([0.25, 0.3, 0], [0.7, 0.3, 0], 0.08),
    rig = createSdfRig3D(
      sdfUnion([body, sdfMirror(arm)]),
      [
        { name: 'body', at: [0, 0.3, 0], parts: body },
        { name: 'arm', parent: 'body', at: [0.25, 0.3, 0], parts: arm, mirror: 'x' }
      ],
      { triangles: 1200 }
    ),
    wave = rig.clip('wave', 1, {
      'arm.L': [
        [0, [0, 0, 0]],
        [0.5, [0, 0, 1]],
        [0.8, [0, 0, 0]]
      ],
      body: [
        [0, [0, 0, 0]],
        [1, [0, 1, 0]]
      ]
    }),
    { asset, lost, bytes } = await roundTrip(rig.root, { name: 'puppet', animations: [wave] });
  assert.deepEqual(lost, []);
  let mesh;
  asset.scene.traverse(object => {
    if (object instanceof Mesh3D) mesh = object;
  });
  assert.deepEqual(asset.scene.children[0].name, 'puppet');
  assert.equal(mesh.geometry.index.count, rig.mesh.geometry.index.count);
  const mixers = [new AnimationMixer3D(rig.root), new AnimationMixer3D(asset.scene)];
  mixers[0].clipAction(wave).play();
  mixers[1].clipAction(asset.animations[0]).play();
  for (let frame = 1; frame < 8; frame++) {
    for (const mixer of mixers) mixer.update(0.17);
    near(skinned(mesh, frame), skinned(rig.mesh, frame), 1e-5, 'frame ' + frame);
  }
  assert.ok(bytes.length < 200000);
  asset.dispose();
});

test('EG08 morph targets and their clips come back, one weight for each target', async () => {
  const geometry = named(createBoxGeometry3D(), 'face'),
    count = geometry.vertexCount,
    next = random(5),
    delta = () => Float32Array.from({ length: count * 3 }, () => next() - 0.5);
  geometry.setMorphTargets([
    { name: 'smile', position: delta(), normal: delta() },
    { name: '眨眼', position: delta() },
    { name: 'still' }
  ]);
  const root = new Object3D(),
    material = createStandardMaterial3D(),
    a = root.addChild(named(new Mesh3D(geometry, material), 'a')),
    b = root.addChild(named(new Mesh3D(geometry, material), 'b'));
  a.morphWeights.set([0.25, 0.5, 0]);
  b.morphWeights.set([1, 0, 0.5]);
  const track = (targetName, times, values, interpolation = 'linear') => ({
    targetName,
    path: 'weights',
    times,
    values,
    interpolation
  });
  const talk = createAnimationClip3D({
    name: 'talk',
    tracks: [
      track('a', [0, 1], [0, 0, 0, 1, 0.5, 0.25]),
      // One weight for a mesh of three: the other two stay.
      track('b', [0, 1, 2], [0, 1, 0], 'step')
    ]
  });
  const { asset, glb, lost, find } = await roundTrip(root, { animations: [talk] });
  assert.deepEqual(lost, []);
  assert.equal(glb.json.meshes.length, 1);
  assert.deepEqual(glb.json.meshes[0].extras.targetNames, ['smile', '眨眼', 'still']);
  const targets = find('a').geometry.morphTargets;
  assert.deepEqual(
    targets.map(target => target.name),
    ['smile', '眨眼', 'still']
  );
  assert.deepEqual(targets[0].position, geometry.morphTargets[0].position);
  assert.deepEqual(targets[0].normal, geometry.morphTargets[0].normal);
  assert.deepEqual(targets[1].position, geometry.morphTargets[1].position);
  assert.ok(targets[2].position.every(value => value === 0));
  near(find('a').morphWeights, [0.25, 0.5, 0]);
  near(find('b').morphWeights, [1, 0, 0.5]);
  const mixer = new AnimationMixer3D(asset.scene);
  mixer.clipAction(asset.animations[0]).play();
  mixer.update(0.5);
  near(find('a').morphWeights, [0.5, 0.25, 0.125]);
  near(find('b').morphWeights, [0, 0, 0.5]);
  mixer.update(0.7);
  near(find('b').morphWeights, [1, 0, 0.5]);
  asset.dispose();

  // A target of normals alone still says that it moves no position: some readers would take the vertices for its steps.
  const bent = createBoxGeometry3D();
  bent.setMorphTargets([{ name: 'shade', normal: new Float32Array(bent.vertexCount * 3).fill(0.1) }]);
  const shaded = await roundTrip(new Mesh3D(bent, material)),
    [target] = shaded.glb.json.meshes[0].primitives[0].targets;
  assert.ok(target.NORMAL !== undefined && shaded.glb.accessor(target.POSITION).every(value => value === 0));
  shaded.asset.dispose();

  // Targets made for the vertices the geometry had before move nothing, and keep their place among the weights.
  const fewer = new Geometry3D().setAttribute('position', new Attribute3D(new Float32Array(12), 3));
  fewer.setMorphTargets([{ name: 'old', position: new Float32Array(12).fill(1) }]);
  fewer.setAttribute('position', new Attribute3D(new Float32Array(9), 3));
  const stale = await roundTrip(new Mesh3D(named(fewer, 'cut'), material));
  assert.deepEqual(
    stale.lost.map(({ kind, name }) => [kind, name]),
    [['morph', 'old']]
  );
  said(stale.lost, /"old" of the geometry "cut".*4 vertices.*has 3/);
  assert.ok(stale.asset.geometries[0].morphTargets[0].position.every(value => value === 0));
  stale.asset.dispose();
});

test('EG09 clips keep their length, share their keys, and say what they could not move', async () => {
  const root = new Object3D(),
    node = root.addChild(named(new Object3D(), 'door'));
  root.addChild(named(new Object3D(), 'lid'));
  const move = (targetName, extra = {}) => ({
    targetName,
    path: 'position',
    times: [0, 1],
    values: [0, 0, 0, 1, 2, 3],
    ...extra
  });
  const clips = [
    createAnimationClip3D({ name: 'open', tracks: [move('door'), move('lid')] }),
    // A curve that ends early and is held: its last tangent must not carry it on.
    createAnimationClip3D({
      name: 'hold',
      duration: 4,
      tracks: [move('door', { interpolation: 'cubic', values: [0, 0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 5, 5, 5, 9, 9, 9] })]
    }),
    createAnimationClip3D({ name: 'cut', duration: 0.5, tracks: [move('door')] }),
    createAnimationClip3D({ name: 'ghost', tracks: [move('nobody'), move('door')] }),
    createAnimationClip3D({ name: 'none', tracks: [move('nobody')] }),
    createAnimationClip3D({ name: 'twice', tracks: [move('door'), move('door', { values: [1, 1, 1, 2, 2, 2] })] }),
    createAnimationClip3D({
      name: 'point',
      tracks: [move('door', { times: [0], interpolation: 'cubic', values: [9, 9, 9, 4, 5, 6, 9, 9, 9] })]
    })
  ];
  const { asset, glb, lost } = await roundTrip(root, { animations: clips }),
    byName = name => asset.animations.find(clip => clip.name === name);
  assert.deepEqual(
    asset.animations.map(clip => clip.name),
    ['open', 'hold', 'cut', 'ghost', 'twice', 'point']
  );
  const [first, second] = glb.json.animations[0].samplers;
  assert.deepEqual([first.input, first.output], [second.input, second.output]);
  assert.equal(byName('hold').duration, 4);
  const mixer = new AnimationMixer3D(asset.scene),
    door = asset.scene.getObjectByName('door');
  mixer.clipAction(byName('hold')).play();
  for (const time of [1, 1.2, 1.5]) {
    mixer.update(time);
    near(door.position, [5, 5, 5], 1e-5, 'held');
  }
  assert.deepEqual([...byName('point').tracks[0].values], [4, 5, 6]);
  said(lost, /"cut" ends after 0\.5 s, before its last key/);
  said(lost, /"ghost" was written without its tracks for "nobody"/);
  said(lost, /"none" was left out: it moves "nobody"/);
  said(lost, /"twice" moves the translation of "door" with more than one track/);
  assert.equal(lost.length, 4);
  assert.ok(lost.every(({ kind }) => kind === 'animation'));
  assert.deepEqual([...node.position], [0, 0, 0]);
  asset.dispose();
});

test('EG10 instances, cameras and lights come back where they stood', async () => {
  const root = new Object3D(),
    forest = named(new InstancedMesh3D(createBoxGeometry3D(), createStandardMaterial3D(), 5), 'forest');
  root.addChild(forest);
  const next = random(11);
  for (let i = 0; i < 4; i++) {
    const turn = [next() - 0.5, next() - 0.5, next() - 0.5, next()],
      length = Math.hypot(...turn);
    forest.setTransformAt(
      i,
      [i, next(), -i],
      turn.map(value => value / length),
      [1 + next(), 1, i === 2 ? -2 : 0.5]
    );
    forest.setColorAt(i, next(), next(), next());
  }
  // The fourth is hidden by shrinking it to nothing, as games do; the fifth is not drawn at all.
  forest.setTransformAt(3, [1, 2, 3], undefined, 0);
  forest.count = 4;
  const eye = root.addChild(named(new Camera3D(), 'eye'));
  Object.assign(eye, { fov: 40, aspect: 1.5, near: 0.2, far: 50 });
  const plan = root.addChild(named(new Camera3D('orthographic'), 'plan'));
  Object.assign(plan, { orthographicHeight: 8, aspect: 2, zoom: 2, near: 0, far: 9 });
  const spot = root.addChild(named(new Light3D('spot'), 'spot'));
  Object.assign(spot, { intensity: 3, range: 12, angle: 0.6, penumbra: 0.25 });
  spot.color.set([2, 1, 0]);
  spot.setPosition(1, 5, 1);
  root.addChild(named(new Light3D('directional'), 'day'));
  root.addChild(named(new Light3D('ambient'), 'sky'));
  const { asset, lost, find } = await roundTrip(root),
    back = find('forest');
  assert.equal(back.count, 4);
  near(back.instanceMatrices, forest.instanceMatrices.subarray(0, 64), 1e-5);
  near(back.instanceColors, forest.instanceColors.subarray(0, 12));
  const [sight, map] = asset.cameras;
  near([sight.fov, sight.aspect, sight.near, sight.far], [40, 1.5, 0.2, 50], 1e-4);
  near([map.orthographicHeight, map.aspect, map.near, map.far], [4, 2, 0, 9]);
  const light = find('spot').children[0];
  near(
    [...light.color].map(value => value * light.intensity),
    [6, 3, 0]
  );
  near([light.range, light.angle, light.penumbra], [12, 0.6, 0.25], 1e-5);
  near(light.parent.position, [1, 5, 1]);
  assert.equal(find('day').children[0].lightType, 'directional');
  assert.deepEqual(
    lost.map(({ kind, name }) => [kind, name]),
    [['node', 'sky']]
  );
  asset.dispose();

  const skewed = new InstancedMesh3D(createBoxGeometry3D(), createStandardMaterial3D(), 1);
  skewed.setMatrixAt(0, [1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const other = await roundTrip(skewed);
  said(other.lost, /1 are skewed/);
  other.asset.dispose();

  // Flattened along one axis, an instance still has the turn its other two show.
  const flat = new InstancedMesh3D(createBoxGeometry3D(), createStandardMaterial3D(), 3),
    aside = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
  flat.setTransformAt(0, [1, 0, 0], aside, [2, 3, 0]);
  flat.setTransformAt(1, [0, 1, 0], aside, [0, 1, 2]);
  flat.setTransformAt(2, [0, 0, 1], [0.5, 0.5, 0.5, 0.5], [2, 0, 1]);
  const pressed = await roundTrip(named(flat, 'flat'));
  assert.deepEqual(pressed.lost, []);
  near(pressed.find('flat').instanceMatrices, flat.instanceMatrices, 1e-5);
  pressed.asset.dispose();
});

test('EG11 a mesh is written as it is drawn: whole with one material, by its groups with a list', async () => {
  const geometry = createBoxGeometry3D(),
    red = createStandardMaterial3D({ color: 0xff0000, name: 'red' }),
    blue = createStandardMaterial3D({ color: 0x0000ff, name: 'blue', vertexColors: true });
  geometry.clearGroups();
  geometry.addGroup(0, 6, 0).addGroup(6, 12, 1).addGroup(18, Infinity, 7);
  geometry.setAttribute('color', new Attribute3D(new Float32Array(geometry.vertexCount * 3).fill(0.5), 3));
  const whole = await roundTrip(new Mesh3D(geometry, red));
  assert.equal(whole.asset.geometries.length, 1);
  assert.equal(whole.asset.geometries[0].index.count, 36);
  // The engine draws no vertex colours with this material, so the file must not either.
  assert.equal(whole.asset.materials[0].vertexColors, false);
  said(whole.lost, /vertex colours.*"red" does not draw them/);
  const parts = await roundTrip(new Mesh3D(geometry, [red, blue]));
  assert.deepEqual(
    parts.glb.json.meshes[0].primitives.map(part => parts.glb.json.accessors[part.indices].count),
    [6, 12, 18]
  );
  // A slot that is not in the list is drawn with the first.
  assert.deepEqual(
    parts.glb.json.meshes[0].primitives.map(part => parts.glb.json.materials[part.material].name),
    ['red', 'blue', 'red']
  );
  assert.deepEqual(
    parts.glb.json.meshes[0].primitives.map(part => part.attributes.COLOR_0 !== undefined),
    [false, true, false]
  );
  // A geometry alone shows its colours and keeps its groups, as before.
  const alone = await roundTrip(geometry);
  assert.equal(alone.glb.json.meshes[0].primitives.length, 3);
  assert.equal(alone.asset.materials[0].vertexColors, true);
  assert.deepEqual(alone.lost, []);
  for (const { asset } of [whole, parts, alone]) asset.dispose();
});

test('EG12 what is not a model of triangles is left out by name, and hidden things are pointed out', async () => {
  const scene = new Scene3D(),
    box = createBoxGeometry3D(),
    material = createStandardMaterial3D(),
    add = (name, object) => scene.addChild(named(object, name));
  scene.background = [0, 0, 0];
  scene.fog = { color: [1, 1, 1], near: 1, far: 2 };
  const lines = new Geometry3D().setAttribute('position', new Attribute3D(new Float32Array(6), 3));
  lines.topology = 'lines';
  const dots = new Geometry3D().setAttribute('position', new Attribute3D(new Float32Array(6), 3));
  dots.topology = 'points';
  add('ray', new Mesh3D(lines, material));
  add('dust', new Mesh3D(dots, material));
  add('sparks', new ParticleEmitter3D());
  add('label', createSprite3D());
  add('empty', new Mesh3D(new Geometry3D(), material));
  add('secret', new Mesh3D(box, material)).visible = false;
  add('tagged', new Mesh3D(box, material)).userData = { hits: 3 };
  const tree = add('tree', new Lod3D());
  tree.addLevel(named(new Mesh3D(box, material), 'full'), 0);
  tree.addLevel(named(new Mesh3D(box, material), 'low'), 20);
  const swayed = createBoxGeometry3D();
  swayed.setAttribute('sway', new Attribute3D(new Float32Array(swayed.vertexCount), 1));
  swayed.setAttribute('uv', new Attribute3D(new Float32Array(swayed.vertexCount * 3), 3));
  swayed.setAttribute('joints', new Attribute3D(new Uint8Array(swayed.vertexCount * 4), 4));
  add(
    'grass',
    new Mesh3D(
      named(swayed, 'blade'),
      createStandardMaterial3D({ map: new Texture3D(paint(1, 1, () => [1, 1, 1, 255])) })
    )
  );
  const { asset, lost, find } = await roundTrip(scene);
  for (const pattern of [
    /A scene without a name was written without its background and its fog/,
    /"ray" was left out: it draws lines/,
    /"dust" was left out: it draws points/,
    /"sparks" was left out: it is particles/,
    /turning to face the camera/,
    /"empty" was left out: it has no vertices/,
    /hidden in the engine show in a \.glb.*"secret"/,
    /userData \(1\)/,
    /"tree" was written with its nearest level only/,
    /"blade".* was left out: sway\./,
    /vertex data uv of the geometry "blade" was left out: a \.glb needs 2 numbers/,
    /joints and weights of the mesh "grass" were left out/,
    /maps that were left out for a mesh without texture coordinates/
  ])
    said(lost, pattern);
  // The nodes are kept for what hangs from them; only the far level and what it draws is gone.
  assert.ok(find('ray') && find('sparks') && find('full') && !find('low'));
  assert.ok(find('secret') instanceof Mesh3D);
  assert.equal(new Set(lost.map(({ message }) => message)).size, lost.length);
  asset.dispose();

  // The geometry of a skinned mesh written alone has no bones to follow either.
  const { mesh } = bar(),
    alone = [];
  assert.equal(
    readGlb(exportGlb3D(mesh.geometry, { onLoss: loss => alone.push(loss) })).json.meshes[0].primitives[0].attributes
      .JOINTS_0,
    undefined
  );
  assert.deepEqual(
    alone.map(({ kind }) => kind),
    ['skin']
  );
  said(alone, /joints and weights of the geometry "bar" were left out: no skeleton moves it/);
});

test('EG13 malformed input is refused before a file is made', () => {
  const box = () => new Mesh3D(createBoxGeometry3D(), createStandardMaterial3D());
  for (const source of [undefined, null, {}, 'model', new Material3D('standard')])
    assert.throws(() => exportGlb3D(source), invalid);
  for (const options of [null, 1, { name: 2 }, { animations: {} }, { animations: [{}] }, { image: {} }, { onLoss: [] }])
    assert.throws(() => exportGlb3D(box(), options), invalid);
  assert.throws(() => exportGlb3D(new Geometry3D()), invalid);
  const broken = change => {
    const mesh = box();
    change(mesh);
    return () => exportGlb3D(mesh);
  };
  assert.throws(
    broken(mesh => (mesh.geometry.getAttribute('position').data[4] = NaN)),
    /position data/
  );
  assert.throws(
    broken(mesh => (mesh.geometry.getAttribute('uv').data[1] = Infinity)),
    /uv data/
  );
  assert.throws(
    broken(mesh => (mesh.position[0] = NaN)),
    /place of/
  );
  assert.throws(
    broken(mesh => (mesh.material.roughness = NaN)),
    /material values/
  );
  assert.throws(
    broken(mesh => (mesh.material = [])),
    /material/
  );
  assert.throws(
    broken(mesh => mesh.geometry.setAttribute('position', new Attribute3D(new Float32Array(9), 3))),
    /index out of range/
  );
  const { root, mesh } = bar();
  mesh.geometry.getAttribute('joints').data[0] = 9;
  assert.throws(() => exportGlb3D(root), /there is no bone 9/);
  const clip = createAnimationClip3D({
    tracks: [{ targetName: 'rig', path: 'scale', times: [0], values: [1, NaN, 1] }]
  });
  assert.throws(() => exportGlb3D(root.getObjectByName('hip').parent, { animations: [clip] }), invalid);
  // An error of the caller's own is passed on.
  const own = new Error('mine');
  assert.throws(
    () =>
      exportGlb3D(new Mesh3D(new Geometry3D()), {
        onLoss: () => {
          throw own;
        }
      }),
    error => error === own
  );
});

test('EG14 data a glTF would refuse is put right where nothing is lost by it', async () => {
  const geometry = createBoxGeometry3D(),
    normals = geometry.getAttribute('normal').data;
  for (let i = 0; i < 9; i++) normals[i] *= 3;
  normals.fill(0, 9, 12);
  const { root, mesh } = bar();
  mesh.geometry.setAttribute(
    'weights',
    new Attribute3D(
      Uint8Array.from(mesh.geometry.getAttribute('weights').data, value => value * 200),
      4,
      true
    )
  );
  const node = root.addChild(named(new Mesh3D(geometry, createStandardMaterial3D()), 'box'));
  node.quaternion.set([0, 0, 0, 2]);
  const { asset, lost, find } = await roundTrip(root);
  near(find('box').geometry.getAttribute('normal').data.subarray(9, 12), [0, 1, 0]);
  near(find('box').quaternion, [0, 0, 0, 1]);
  assert.equal(lost.length, 1);
  said(lost, /weights.*"bar" do not add up to 1/);
  asset.dispose();
  // A share below nothing is refused by readers although the four add up to 1.
  const count = mesh.geometry.vertexCount,
    shares = Float32Array.from({ length: count * 4 }, (_, i) => [1.25, -0.25, 0, 0][i % 4]);
  mesh.geometry.setAttribute('weights', new Attribute3D(shares, 4));
  const pulled = await roundTrip(root);
  said(pulled.lost, /weights.*"bar" do not add up to 1/);
  assert.deepEqual([...pulled.find('skin').geometry.getAttribute('weights').data.subarray(0, 4)], [1, 0, 0, 0]);
  pulled.asset.dispose();
  // A vertex may name a bone once: what it is given twice is added up, and nothing changes in how it moves.
  const joints = mesh.geometry.getAttribute('joints').data;
  for (let i = 0; i < count; i++) {
    joints.set([1, 0, 1, 1], i * 4);
    shares.set([0.25, 0.25, 0.5, 0], i * 4);
  }
  root.getObjectByName('knee').setQuaternion(0, 0, 0.6, 0.8);
  const twice = await roundTrip(root);
  assert.deepEqual(twice.lost, []);
  near(skinned(twice.find('skin'), 1), skinned(mesh, 1), 1e-5);
  twice.asset.dispose();
  // The engine makes a turn on a curve one long as it plays it; a file has to hold it so.
  const curve = values =>
      createAnimationClip3D({
        name: 'curve',
        tracks: [{ targetName: 'knee', path: 'quaternion', interpolation: 'cubic', times: [0, 1], values }]
      }),
    still = [0, 0, 0, 0],
    even = curve([...still, 0, 0, 0, 2, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, 0, ...still]),
    turned = await roundTrip(root, { animations: [even] });
  assert.deepEqual(turned.lost, []);
  for (const time of [0.2, 0.5, 0.8]) {
    const [from, to] = [new Float32Array(4), new Float32Array(4)];
    sampleAnimationTrack3D(even.tracks[0], time, from, { index: 0 });
    sampleAnimationTrack3D(turned.asset.animations[0].tracks[0], time, to, { index: 0 });
    near(to, from, 1e-6);
  }
  turned.asset.dispose();
  const uneven = curve([...still, 0, 0, 0, 2, ...still, ...still, 0, 0, 1, 0, ...still]);
  said(
    (await roundTrip(root, { animations: [uneven] })).lost,
    /"curve" turns "knee" by rotations of different lengths/
  );
  // Without a listener nothing is thrown and nothing is written elsewhere; the bytes are the same.
  assert.deepEqual(exportGlb3D(root), exportGlb3D(root, { onLoss() {} }));
});
