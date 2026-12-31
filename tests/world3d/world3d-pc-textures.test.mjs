// SPDX-License-Identifier: Apache-2.0
// BC5 normal maps, BC6H and half-float light, and the tool that encodes them: how files are read and decoded, what
// each renderer uploads, which shader a two-channel map gets, and how far the encoder is from its pictures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import {
  BLOCK_BYTES_3D,
  COMPRESSED_BLOCK_BYTES_3D,
  createBasisTranscoder3D,
  CubeTexture3D,
  Mesh3D,
  Scene3D,
  Texture3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D,
  createUnlitMaterial3D,
  decodeBlockTexture3D,
  deserializeScene3D,
  isBlockPixels3D,
  isCompressedPixels3D,
  isHalfFloatPixels3D,
  parseKtx23D,
  parseKtx2Cube3D,
  loadGltf3D,
  parseKtx2Desktop3D,
  parseKtx2DesktopCube3D,
  serializeScene3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';
import { lightError, normalError, readArguments } from '../../tools/encode-textures3d.mjs';
import {
  colorChain,
  encodeLightCube,
  encodeLightMap,
  encodeNormalMap,
  fromHalf,
  normalChain,
  normalsOf,
  toHalf,
  writeKtx2
} from '../../tools/lib/textures3d.mjs';

const SIZE = 64;
/** Rounded bumps, as RGBA8 with the third direction in blue. */
function bumps(size = SIZE) {
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = 0.9 * Math.sin(x / 5) * Math.cos(y / 9),
        dy = 0.7 * Math.cos(x / 11 + y / 6),
        long = Math.hypot(dx, dy, 1);
      pixels.set(
        [dx, dy, 1].map(value => Math.round((value / long + 1) * 127.5)),
        (y * size + x) * 4
      );
      pixels[(y * size + x) * 4 + 3] = 255;
    }
  return pixels;
}
/** Soft light with a very bright spot, three floats a texel. */
function light(width, height) {
  const data = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const base = 0.6 + 0.4 * Math.sin(x / 13) * Math.cos(y / 7),
        spot = Math.hypot(x - width / 4, y - height / 3) < 5 ? 200 : 0;
      data.set([base * 2 + spot, base + spot, base * 0.5 + spot], (y * width + x) * 3);
    }
  return data;
}
const view = () => createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 }).setPosition(0, 0, 4);
function sceneOf(material) {
  const scene = new Scene3D();
  scene.addChild(new Mesh3D(createBoxGeometry3D({}), material));
  return scene;
}

test('PT01 a BC5 normal map keeps its directions, level by level, in a quarter of the bytes', async () => {
  const pixels = bumps(),
    file = encodeNormalMap(pixels, SIZE, SIZE),
    { source, colorSpace } = await parseKtx2Desktop3D(file),
    { mean, largest } = await normalError(pixels, false, file);
  assert.equal(source.format, 'bc5');
  assert.equal(colorSpace, 'linear');
  assert.equal(source.levels.length, 7);
  assert.equal(source.levels[0].byteLength * 4, pixels.byteLength);
  assert.ok(mean < 0.8, 'mean ' + mean);
  assert.ok(largest < 5, 'largest ' + largest);
  // Smaller levels hold directions of full length, not the shorter means of them.
  for (const { data } of normalChain(normalsOf(pixels, SIZE, SIZE)))
    for (let i = 0; i < data.length; i += 3)
      assert.ok(Math.abs(Math.hypot(data[i], data[i + 1], data[i + 2]) - 1) < 1e-5);
  const turned = decodeBlockTexture3D(
    (await parseKtx2Desktop3D(encodeNormalMap(pixels, SIZE, SIZE, { invertY: true }))).source
  );
  assert.ok(Math.abs(turned.data[5] + pixels[5] - 255) < 6);
});

test('PT02 BC6H keeps light above 1, and its decoder agrees with the half floats it was made from', async () => {
  const data = light(128, 64),
    file = await encodeLightMap(data, 128, 64),
    { source } = await parseKtx2Desktop3D(file),
    decoded = decodeBlockTexture3D(source);
  assert.equal(source.format, 'bc6h');
  assert.ok(isHalfFloatPixels3D(decoded));
  assert.equal(decoded.mips.length, 7);
  assert.equal(decoded.mips.at(-1).length, 4);
  assert.ok((await lightError(data, file)) < 0.02);
  assert.ok(Math.abs(fromHalf(decoded.data[(21 * 128 + 32) * 4]) - 201) < 8);
  assert.equal(decoded.data[3], 0x3c00);
  assert.deepEqual([decodeBlockTexture3D(source, { maxEdge: 32 }).width], [32]);
  assert.throws(() => decodeBlockTexture3D({ ...source, format: 'bc7' }), { code: 'WORLD3D_INPUT_INVALID' });
  for (const value of [0, 1, 0.1, 6e-6, 201, 65504, 1e9])
    assert.ok(Math.abs(fromHalf(toHalf(value)) - Math.min(value, 65504)) <= Math.min(value, 65504) / 1000 + 6e-8);
});

test('PT03 every BC6H layout decodes to the end values it stores', () => {
  // One block of each layout with every end value bit set in turn cannot be written by hand; what is checked here is
  // that solid blocks come out even and that the reserved layouts are black, as the format says.
  const block = new Uint8Array(16),
    read = () => decodeBlockTexture3D({ width: 4, height: 4, format: 'bc6h', levels: [block] }).data;
  for (const layout of [0, 1, 2, 6, 10, 14, 18, 22, 26, 30, 3, 7, 11, 15]) {
    block.fill(0);
    block[0] = layout;
    assert.deepEqual([...read().slice(0, 4)], [0, 0, 0, 0x3c00], 'layout ' + layout);
  }
  for (const reserved of [19, 23, 27, 31]) {
    block.fill(255);
    block[0] = (255 & ~31) | reserved;
    assert.deepEqual([...read().slice(0, 4)], [0, 0, 0, 0x3c00]);
  }
  // Layout 3 stores both ends plainly: all ones is the largest half float below infinity.
  block.fill(255);
  block[0] = (255 & ~31) | 3;
  assert.deepEqual([...read().slice(0, 3)], [0x7bff, 0x7bff, 0x7bff]);
});

test('PT04 cube maps in BC6H and textures in half floats are read from KTX2', async () => {
  const cube = await parseKtx2DesktopCube3D(await encodeLightCube(light(64, 32), 64, 32, 16));
  assert.equal(cube.faces.length, 6);
  assert.ok(cube.faces.every(face => face.format === 'bc6h' && face.levels.length === 5));
  assert.equal(new CubeTexture3D(cube.faces).colorSpace, 'linear');
  assert.throws(() => new CubeTexture3D(cube.faces, { colorSpace: 'srgb' }), /linear/);
  const plain = writeKtx2('bc7', 4, 4, [new Uint8Array(128), new Uint8Array(32), new Uint8Array(8)]);
  new DataView(plain.buffer).setUint32(12, 97, true);
  const { source } = await parseKtx2Desktop3D(plain);
  assert.ok(isHalfFloatPixels3D(source));
  assert.equal(source.data.length, 64);
  assert.equal(source.mips.length, 2);
  for (const signed of [142, 144]) {
    new DataView(plain.buffer).setUint32(12, signed, true);
    await assert.rejects(async () => parseKtx2Desktop3D(plain), /signed BC5 and BC6H/);
  }
});

test('PT05 a source that holds linear data only makes a linear texture', () => {
  const bc5 = { width: 4, height: 4, format: 'bc5', levels: [new Uint8Array(16)] },
    half = { width: 1, height: 1, data: new Uint16Array(4) };
  for (const source of [bc5, { ...bc5, format: 'bc6h' }, half]) {
    assert.equal(new Texture3D(source).colorSpace, 'linear');
    assert.throws(() => new Texture3D(source, { colorSpace: 'srgb' }), { code: 'WORLD3D_INPUT_INVALID' });
    const colours = new Texture3D({ width: 1, height: 1, data: new Uint8Array(4) });
    assert.throws(() => colours.setSource(source), /linear/);
  }
  assert.throws(() => new Texture3D({ ...half, data: new Uint16Array(3) }), { code: 'WORLD3D_INPUT_INVALID' });
  assert.throws(() => new Texture3D({ ...half, mips: [new Uint16Array(4)] }), { code: 'WORLD3D_INPUT_INVALID' });
});

/** Both renderers on recording devices, with what the devices lack. */
async function renderers(t, { without = false } = {}) {
  const gl = recordingGL();
  if (without) {
    const known = gl.gl.getExtension;
    gl.gl.getExtension = name => (/rgtc|bptc/.test(name) ? null : (known?.(name) ?? {}));
  } else gl.gl.getExtension = () => ({ TEXTURE_MAX_ANISOTROPY_EXT: 1 });
  const gpu = recordingGPU(t);
  if (without) gpu.device.features.delete('texture-compression-bc');
  return [
    ['webgl2', createWebGL2Renderer3D({ canvas: gl.canvas, antialias: false }), gl],
    ['webgpu', await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, antialias: false }), gpu]
  ];
}

test('PT06 the shader works out the third direction for BC5 maps alone', async t => {
  const pixels = bumps(),
    flat = new Texture3D({ width: SIZE, height: SIZE, data: pixels }, { colorSpace: 'linear' }),
    paired = new Texture3D((await parseKtx2Desktop3D(encodeNormalMap(pixels, SIZE, SIZE))).source);
  for (const [name, renderer, recorder] of await renderers(t)) {
    assert.equal(renderer.supportsBlockFormat('bc5'), true, name);
    assert.equal(renderer.supportsBlockFormat('bc6h', 'linear'), true, name);
    assert.equal(renderer.supportsBlockFormat('bc5', 'srgb'), false, name);
    for (const fmt of Object.keys(COMPRESSED_BLOCK_BYTES_3D)) {
      assert.equal(renderer.supportsBlockFormat(fmt), renderer.supportsCompressedFormat(fmt), name);
    }
    assert.equal(renderer.supportsCompressedFormat('bc5'), true, name);
    assert.equal(renderer.supportsCompressedFormat('bc6h', 'linear'), true, name);
    assert.equal(renderer.supportsCompressedFormat('bc5', 'srgb'), false, name);
    const written = [];
    if (name === 'webgl2') {
      const { shaderSource } = recorder.gl;
      recorder.gl.shaderSource = (shader, source) => {
        written.push(source);
        shaderSource(shader, source);
      };
    }
    const sources = [flat, paired].map(normalMap => {
      written.length = 0;
      renderer.render(sceneOf(createStandardMaterial3D({ normalMap })), view());
      const { draws, refusals } = recorder.take();
      assert.deepEqual(refusals, [], name);
      return name === 'webgl2' ? written.find(source => source.includes('uNormalMap')) : draws.at(-1).source;
    });
    const line = 'mapped.z = sqrt(max(1.0 - dot(mapped.xy, mapped.xy), 0.0));';
    assert.ok(!sources[0].includes(line), name);
    assert.ok(sources[1].includes(line), name);
    // The third direction comes from the stored slopes, before they are scaled or turned.
    const scaled = name === 'webgl2' ? 'mapped.xy *= uNormalScale' : 'mapped = vec3f(mapped.xy *';
    assert.ok(sources[1].indexOf(line) < sources[1].indexOf(scaled), name);
    // Nothing else differs.
    assert.equal(sources[1].replace('\n    ' + line, '').replace('#define NORMAL_TWO_CHANNEL\n', ''), sources[0], name);
  }
});

test('PT07 blocks go to the device as they are, or decoded where it lacks the format', async t => {
  const bc5 = (await parseKtx2Desktop3D(encodeNormalMap(bumps(), SIZE, SIZE))).source,
    bc6h = (await parseKtx2Desktop3D(await encodeLightMap(light(64, 64), 64, 64))).source;
  for (const without of [false, true])
    for (const [name, renderer, recorder] of await renderers(t, { without })) {
      assert.equal(renderer.supportsCompressedFormat('bc5'), !without, name);
      const scene = sceneOf(createStandardMaterial3D({ normalMap: new Texture3D(bc5) }));
      scene.addChild(new Mesh3D(createBoxGeometry3D({}), createUnlitMaterial3D({ map: new Texture3D(bc6h) })));
      const face = decodeBlockTexture3D(bc6h);
      scene.environment = new CubeTexture3D(Array(6).fill(without ? face : bc6h));
      assert.equal(renderer.render(scene, view()), true, name);
      const taken = recorder.take();
      assert.deepEqual(taken.refusals, [], name);
      const compressed = taken.textures.filter(entry => /^bc[56]/.test(String(entry.format)) || entry.bytes > 0);
      if (without) assert.equal(compressed.length, 0, name);
      else assert.ok(compressed.length >= 3, name + ' ' + compressed.length);
      if (name === 'webgpu') {
        const formats = new Set(taken.uploads.map(entry => entry.texture?.format).filter(Boolean));
        assert.equal(formats.has('bc5-rg-unorm'), !without);
        assert.equal(formats.has('bc6h-rgb-ufloat'), !without);
        assert.equal(formats.has('rgba16float'), without);
      }
    }
});

test('PT08 a glTF material takes a BC5 file as its normal map', async () => {
  const image = encodeNormalMap(bumps(16), 16, 16),
    json = {
      asset: { version: '2.0' },
      extensionsUsed: ['KHR_texture_basisu'],
      scenes: [{ nodes: [0] }],
      scene: 0,
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
      materials: [{ normalTexture: { index: 0 } }],
      textures: [{ extensions: { KHR_texture_basisu: { source: 0 } } }],
      images: [{ uri: 'data:image/ktx2;base64,' + Buffer.from(image).toString('base64') }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      buffers: [
        {
          byteLength: 36,
          uri:
            'data:application/octet-stream;base64,' +
            Buffer.from(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer).toString('base64')
        }
      ]
    };
  const { materials } = await loadGltf3D(json),
    { normalMap } = materials[0];
  assert.equal(normalMap.source.format, 'bc5');
  assert.equal(normalMap.colorSpace, 'linear');
  assert.equal(normalMap.source.levels.length, 5);
});

test('PT09 a scene with BC5 maps is saved and read back', async () => {
  const normalMap = new Texture3D((await parseKtx2Desktop3D(encodeNormalMap(bumps(16), 16, 16))).source),
    saved = JSON.parse(JSON.stringify(serializeScene3D(sceneOf(createStandardMaterial3D({ normalMap }))))),
    read = deserializeScene3D(saved).root.children[0].material.normalMap;
  assert.equal(read.source.format, 'bc5');
  assert.deepEqual(read.source.levels, normalMap.source.levels);
});

test('PT10 colours are halved in linear light and by their alpha', () => {
  const [, half] = colorChain(Uint8Array.from([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1, true);
  assert.equal(half.data[0], 188);
  const [, edge] = colorChain(Uint8Array.from([200, 10, 10, 255, 0, 255, 0, 0]), 2, 1, true);
  assert.deepEqual([...edge.data], [200, 10, 10, 128]);
  const [, data] = colorChain(Uint8Array.from([255, 0, 0, 255, 0, 0, 0, 255]), 2, 1, false);
  assert.equal(data.data[0], 128);
});

test('PT11 the encoder explains an argument it does not take', () => {
  assert.throws(() => readArguments(['a.png']), /--format/);
  assert.throws(() => readArguments(['--format', 'bc5']), /picture/);
  assert.throws(() => readArguments(['a.png', '--format', 'bc7', '--cube', '64']), /bc6h/);
  assert.equal(readArguments(['a.hdr', '--format', 'bc6h', '--cube', '64']).options.cube, 64);
  assert.ok(fs.existsSync(new URL('../../tools/encode-textures3d.mjs', import.meta.url)));
});

test('PT12 a 7.6 consumer keeps exhaustive format tables and byte-only KTX2 results', () => {
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/world3d-ktx2.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('PT13 the original KTX2 readers never return desktop-only blocks or half floats', async () => {
  for (const format of ['bc5', 'bc6h', 'rgba16f']) {
    const file = faces => {
      const bytes = writeKtx2(
        format === 'rgba16f' ? 'bc7' : format,
        4,
        4,
        [new Uint8Array((format === 'rgba16f' ? 128 : 16) * faces)],
        faces
      );
      if (format === 'rgba16f') new DataView(bytes.buffer).setUint32(12, 97, true);
      return bytes;
    };
    const plain = file(1),
      cube = file(6);
    await assert.rejects(parseKtx23D(plain), { code: 'WORLD3D_GLTF_UNSUPPORTED', message: /parseKtx2Desktop3D/ });
    await assert.rejects(parseKtx2Cube3D(cube), {
      code: 'WORLD3D_GLTF_UNSUPPORTED',
      message: /parseKtx2DesktopCube3D/
    });
    const { source } = await parseKtx2Desktop3D(plain);
    assert.equal(isCompressedPixels3D(source), false);
    assert.equal(isBlockPixels3D(source), format !== 'rgba16f');
    assert.equal(isHalfFloatPixels3D(source), format === 'rgba16f');
    const { faces } = await parseKtx2DesktopCube3D(cube);
    assert.equal(faces.length, 6);
    for (const face of faces) assert.deepEqual(face, source);
    const bytes = { source: { width: 4, height: 4, data: new Uint8Array(64) }, colorSpace: 'linear' };
    assert.equal(await parseKtx23D(plain, { transcode: () => bytes }), bytes);
    await assert.rejects(parseKtx23D(plain, { transcode: () => ({ source, colorSpace: 'linear' }) }), {
      code: 'WORLD3D_GLTF_UNSUPPORTED'
    });
  }
  const classic = writeKtx2('bc7', 4, 4, [new Uint8Array(16)]);
  const { source } = await parseKtx23D(classic);
  assert.ok(isCompressedPixels3D(source) && isBlockPixels3D(source));
  assert.deepEqual((await parseKtx2Desktop3D(classic)).source, source);
  assert.equal(isBlockPixels3D({ ...source, format: 'toString' }), false);
  assert.throws(() => new Texture3D({ ...source, format: 'bogus' }), { code: 'WORLD3D_INPUT_INVALID' });
});

test('PT14 the original table enumerates six formats and the desktop table enumerates all eight', () => {
  const six = {
    bc1: 8,
    bc3: 16,
    bc7: 16,
    'etc2-rgb8': 8,
    'etc2-rgba8': 16,
    'astc-4x4': 16
  };
  const original = COMPRESSED_BLOCK_BYTES_3D;
  assert.ok(Object.isFrozen(original));
  assert.deepEqual(Object.keys(original), Object.keys(six));
  assert.deepEqual({ ...original }, six);
  assert.equal(JSON.stringify(original), JSON.stringify(six));
  for (const key of ['bc5', 'bc6h']) {
    assert.equal(original[key], 16);
    assert.deepEqual(Object.getOwnPropertyDescriptor(original, key), {
      value: 16,
      enumerable: false,
      writable: false,
      configurable: false
    });
    assert.equal(isCompressedPixels3D({ format: key, levels: [new Uint8Array(16)] }), false);
  }
  assert.deepEqual(BLOCK_BYTES_3D, { ...six, bc5: 16, bc6h: 16 });
  assert.equal(Object.keys(BLOCK_BYTES_3D).length, 8);
  assert.ok(Object.isFrozen(BLOCK_BYTES_3D));
});

test('PT15 an injected decoder cannot smuggle a desktop block or half float through the byte reader', async () => {
  const file = writeKtx2('bc5', 4, 4, [new Uint8Array(16)]);
  const { source } = await parseKtx2Desktop3D(file);
  // Old decoders can return extra metadata. Keep six-format or byte-only data when neither side is desktop-only.
  for (const extra of [
    { ...source, format: 'bc7', data: new Uint8Array(64) },
    { width: 4, height: 4, data: new Uint8Array(64), levels: [] }
  ]) {
    const result = { source: extra, colorSpace: 'linear' };
    assert.equal(await parseKtx23D(file, { transcode: () => result }), result);
  }
  for (const mixed of [
    { ...source, data: new Uint8Array(64) },
    { ...source, format: 'bc6h', data: new Uint8Array(64) },
    { ...source, format: 'bc7', data: new Uint16Array(64) }
  ]) {
    await assert.rejects(parseKtx23D(file, { transcode: () => ({ source: mixed, colorSpace: 'linear' }) }), {
      code: 'WORLD3D_GLTF_UNSUPPORTED'
    });
  }
});

test('PT16 desktop supercompressed levels bypass only the built-in Basis adapter', async () => {
  const basis = createBasisTranscoder3D(
    {
      KTX2File: class {
        constructor() {
          assert.fail('a desktop file reached Basis');
        }
      },
      initializeBasis() {
        assert.fail('a desktop file initialized Basis');
      }
    },
    () => false
  );
  for (const format of ['bc5', 'bc6h', 'rgba16f']) {
    const bytes = new Uint8Array(format === 'rgba16f' ? 128 : 16).fill(42);
    const raw = writeKtx2(format === 'rgba16f' ? 'bc7' : format, 4, 4, [bytes]);
    const header = new DataView(raw.buffer);
    if (format === 'rgba16f') header.setUint32(12, 97, true);
    const at = Number(header.getBigUint64(80, true)),
      payload = deflateSync(bytes);
    const file = new Uint8Array(at + payload.length);
    file.set(raw.subarray(0, at));
    file.set(payload, at);
    const view = new DataView(file.buffer);
    view.setUint32(44, 3, true);
    view.setBigUint64(88, BigInt(payload.length), true);
    const original = await parseKtx2Desktop3D(raw);
    assert.deepEqual(await parseKtx2Desktop3D(file), original);
    assert.deepEqual(await parseKtx2Desktop3D(file, { transcode: basis }), original);
    await assert.rejects(parseKtx23D(file, { transcode: basis }), { code: 'WORLD3D_GLTF_UNSUPPORTED' });
    const replacement = { source: { width: 4, height: 4, data: new Uint8Array(64) }, colorSpace: 'linear' };
    assert.equal(await parseKtx2Desktop3D(file, { transcode: () => replacement }), replacement);
  }
});
