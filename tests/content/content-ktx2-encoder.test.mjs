// SPDX-License-Identifier: Apache-2.0
// The KTX2 page encoder of the content build, tools/content/ktx2.mjs, with original synthetic pictures. The files it
// writes are read here field by field and decoded with the reviewed Basis Universal transcoder, which this test loads
// on its own, so the encoder's measures are checked against an independent count.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createImageData2D, premultiplyImageData2D } from '@egret/contracts';
import {
  KTX2_ENCODER_OPTIONS,
  encodeKtx2Page,
  loadKtx2Codec,
  loadedKtx2Codec,
  readKtx2PageInfo
} from '../../tools/content/ktx2.mjs';

// The reviewed release files that this test reads itself, each a script and its WebAssembly module.
const release = {
  basis_encoder: [
    fileURLToPath(new URL('../../third-party/basis-universal-2.50/basis_encoder.js', import.meta.url)),
    fileURLToPath(new URL('../../third-party/basis-universal-2.50/basis_encoder.wasm', import.meta.url))
  ],
  basis_transcoder: [
    fileURLToPath(new URL('../../third-party/basis-universal-2.50/basis_transcoder.js', import.meta.url)),
    fileURLToPath(new URL('../../third-party/basis-universal-2.50/basis_transcoder.wasm', import.meta.url))
  ]
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const page = (width, height, pixels) => premultiplyImageData2D(createImageData2D({ width, height, pixels }));

/** One Basis Universal module of the reviewed release, loaded by this test; what it prints goes to `lines`. */
async function basis(name, lines = []) {
  const [file, wasm] = release[name],
    parameters = ['exports', 'require', 'module', '__filename', '__dirname'],
    body = vm.compileFunction(fs.readFileSync(file, 'utf8'), parameters, { filename: file }),
    module = { exports: {} };
  body(module.exports, createRequire(file), module, file, path.dirname(file));
  const instance = await module.exports({
    wasmBinary: fs.readFileSync(wasm),
    print: line => lines.push(line),
    printErr: line => lines.push(line)
  });
  instance.initializeBasis();
  return instance;
}
const transcoder = basis('basis_transcoder');
/** The RGBA32 texels of a KTX2 file, by the test's own transcoder. */
async function decode(bytes) {
  const T = await transcoder,
    format = T.transcoder_texture_format.cTFRGBA32.value,
    file = new T.KTX2File(bytes);
  try {
    assert.ok(file.isValid() && file.startTranscoding());
    const pixels = new Uint8Array(file.getImageTranscodedSizeInBytes(0, 0, 0, format));
    assert.ok(file.transcodeImageWithFlags(pixels, 0, 0, 0, format, 0, -1, -1));
    return pixels;
  } finally {
    file.close();
    file.delete();
  }
}

/** The header, level index and basic data format descriptor of a KTX2 file, read with no help from the encoder. */
function fields(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    u32 = at => view.getUint32(at, true),
    u64 = at => Number(view.getBigUint64(at, true)),
    dfd = u32(48),
    kvd = u32(56);
  return {
    identifier: [...bytes.subarray(0, 12)],
    vkFormat: u32(12),
    typeSize: u32(16),
    width: u32(20),
    height: u32(24),
    depth: u32(28),
    layers: u32(32),
    faces: u32(36),
    levels: u32(40),
    supercompression: u32(44),
    level: { offset: u64(80), length: u64(88), uncompressed: u64(96) },
    globalData: u64(72),
    model: bytes[dfd + 12],
    transfer: bytes[dfd + 14],
    flags: bytes[dfd + 15],
    texelBlock: [...bytes.subarray(dfd + 16, dfd + 20)],
    channel: bytes[dfd + 31] & 15,
    flagsAt: dfd + 15,
    writer: Buffer.from(bytes.subarray(kvd, kvd + u32(60))).toString('latin1')
  };
}

let seed = 1;
const random = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24;
/** Smooth colour over the picture; the first three columns transparent and the rest at alpha 200, or opaque. */
function gradient(width, height, alpha = true) {
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      pixels.set(
        [(x * 255) / Math.max(1, width - 1), (y * 255) / Math.max(1, height - 1), 128, alpha ? (x < 3 ? 0 : 200) : 255],
        (y * width + x) * 4
      );
  return pixels;
}
/** Opaque colour noise, which UASTC cannot keep. */
function noise(width, height) {
  const pixels = new Uint8Array(width * height * 4);
  for (let at = 0; at < pixels.length; at++) pixels[at] = at % 4 === 3 ? 255 : random();
  return pixels;
}
const fill = (width, height, rgba) => {
  const pixels = new Uint8Array(width * height * 4);
  for (let at = 0; at < pixels.length; at += 4) pixels.set(rgba, at);
  return pixels;
};

/** PSNR as the encoder defines it, counted here from the page and the decoded texels. */
function expectedPsnr(reference, decoded, width, height) {
  const db = meanSquare => (meanSquare === 0 ? Infinity : 10 * Math.log10(65025 / meanSquare));
  const tiles = new Map();
  let sum = 0,
    count = 0,
    alpha = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      alpha += (reference[at + 3] - decoded[at + 3]) ** 2;
      if (!reference[at + 3] && !decoded[at + 3]) continue;
      let error = 0;
      for (let k = 0; k < 3; k++) error += (reference[at + k] - decoded[at + k]) ** 2;
      const key = Math.floor(x / 32) + ',' + Math.floor(y / 32),
        tile = tiles.get(key) ?? { error: 0, count: 0 };
      tile.error += error;
      tile.count += 3;
      tiles.set(key, tile);
      sum += error;
      count += 3;
    }
  const psnr = count ? db(sum / count) : Infinity;
  const blocks = [...tiles.values()].filter(tile => tile.count >= 768).map(tile => db(tile.error / tile.count));
  return { psnr, alphaPsnr: db(alpha / (width * height)), worstBlockPsnr: Math.min(psnr, ...blocks) };
}

// Break caught: a caller that encodes before anything loaded the codec is handed a codec that is not there.
test('KX01 the codec is loaded once, on first use, from the reviewed third-party files', async () => {
  assert.equal(loadedKtx2Codec(), undefined);
  const codec = await loadKtx2Codec();
  assert.equal(loadedKtx2Codec(), codec);
  assert.equal(await loadKtx2Codec(), codec);
  assert.ok(Object.isFrozen(codec));
  assert.deepEqual(Object.keys(KTX2_ENCODER_OPTIONS), [
    'basisUniversalVersion',
    'encoderWasmSha256',
    'uastcQuality',
    'uastcEffortLevel',
    'zstdLevel'
  ]);
  assert.ok(Object.isFrozen(KTX2_ENCODER_OPTIONS));
  // The identity names the encoder module that is actually there.
  assert.equal(KTX2_ENCODER_OPTIONS.encoderWasmSha256, sha(fs.readFileSync(release.basis_encoder[1])));
});

// Break caught: a size not a multiple of 4 is padded by the tool, or the file states the padded size.
test('KX02 a picture of any size becomes one level of UASTC blocks that keeps its own size', async () => {
  for (const [width, height] of [
    [1, 1],
    [5, 3],
    [30, 17],
    [64, 64],
    [4096, 1]
  ]) {
    const result = await encodeKtx2Page({ width, height, pixels: gradient(width, height) }),
      file = fields(result.bytes);
    assert.deepEqual(file.identifier, [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.deepEqual(
      [file.vkFormat, file.typeSize, file.width, file.height, file.depth, file.layers, file.faces, file.levels],
      [0, 1, width, height, 0, 0, 1, 1],
      `${width}x${height}`
    );
    // Zstd over UASTC 4x4: 16 bytes for each 4 x 4 block the picture touches, the edge ones filled by the encoder.
    assert.equal(file.supercompression, 2);
    assert.equal(file.level.uncompressed, Math.ceil(width / 4) * Math.ceil(height / 4) * 16);
    assert.equal(file.level.offset + file.level.length, result.bytes.length);
    assert.equal(file.globalData, 0);
    assert.deepEqual([file.model, file.transfer, file.texelBlock], [166, 2, [3, 3, 0, 0]]);
    assert.match(file.writer, /KTXwriter\0Basis Universal 2\.50\0/);
    assert.deepEqual(readKtx2PageInfo(result.bytes), { width, height, hasAlpha: true });
    // The transcoder gives the picture's own pixels, no more.
    assert.equal((await decode(result.bytes)).length, width * height * 4);
    const again = await encodeKtx2Page({ width, height, pixels: gradient(width, height) });
    assert.deepEqual(again.bytes, result.bytes, 'the same pixels give the same file');
  }
});

// Break caught: a file with alpha that does not say its colour is premultiplied, or an opaque one that does.
test('KX03 the descriptor states premultiplied colour exactly when the picture has alpha', async () => {
  const transparent = await encodeKtx2Page({ width: 30, height: 17, pixels: gradient(30, 17) }),
    opaque = await encodeKtx2Page({ width: 30, height: 17, pixels: gradient(30, 17, false) });
  assert.equal(transparent.hasAlpha, true);
  assert.deepEqual([fields(transparent.bytes).channel, fields(transparent.bytes).flags & 1], [3, 1]);
  assert.equal(opaque.hasAlpha, false);
  assert.deepEqual([fields(opaque.bytes).channel, fields(opaque.bytes).flags], [0, 0]);
  assert.equal(opaque.alphaPsnr, Infinity);
  // One transparent pixel is alpha.
  const one = gradient(8, 8, false);
  one[3] = 254;
  assert.equal((await encodeKtx2Page({ width: 8, height: 8, pixels: one })).hasAlpha, true);
});

// Break caught: straight colour, or colour premultiplied in sRGB codes, is compressed instead of the page.
test('KX04 the blocks hold the bytes of the 2D page, premultiplied in linear light', async () => {
  const pixels = fill(8, 8, [255, 0, 0, 128]),
    result = await encodeKtx2Page({ width: 8, height: 8, pixels }),
    expected = page(8, 8, pixels);
  assert.deepEqual([...expected.subarray(0, 4)], [187, 0, 0, 128]);
  // One colour in a block is kept exactly by UASTC, so the decoded file is the page.
  assert.deepEqual(await decode(result.bytes), expected);
  assert.deepEqual([result.psnr, result.alphaPsnr, result.worstBlockPsnr], [Infinity, Infinity, Infinity]);
  // A picture with nothing visible has nothing to lose.
  const clear = await encodeKtx2Page({ width: 5, height: 5, pixels: fill(5, 5, [9, 9, 9, 0]) });
  assert.deepEqual([clear.hasAlpha, clear.psnr, clear.alphaPsnr], [true, Infinity, Infinity]);
});

// Break caught: PSNR over the padded blocks, over pixels transparent in both, or a worst block better than the picture.
test('KX05 PSNR is counted on the picture’s own pixels as the page shows them', async () => {
  const cases = [
    [30, 17, gradient(30, 17)],
    [70, 45, gradient(70, 45)],
    [37, 33, noise(37, 33)]
  ];
  // Noise in a corner of 64 pixels only: no tile of 256 counts it, so the worst block is the whole picture's PSNR.
  const corner = fill(40, 40, [90, 160, 30, 255]),
    patch = noise(8, 8);
  for (let y = 0; y < 8; y++) corner.set(patch.subarray(y * 32, y * 32 + 32), ((32 + y) * 40 + 32) * 4);
  cases.push([40, 40, corner]);
  // Noise in one full tile of four: the worst block is that tile, below the whole picture.
  const tile = fill(64, 64, [200, 40, 90, 255]),
    tilePatch = noise(32, 32);
  for (let y = 0; y < 32; y++) tile.set(tilePatch.subarray(y * 128, y * 128 + 128), y * 64 * 4);
  cases.push([64, 64, tile]);
  for (const [width, height, pixels] of cases) {
    const result = await encodeKtx2Page({ width, height, pixels }),
      expected = expectedPsnr(page(width, height, pixels), await decode(result.bytes), width, height);
    for (const key of ['psnr', 'alphaPsnr', 'worstBlockPsnr'])
      assert.ok(
        result[key] === expected[key] || Math.abs(result[key] - expected[key]) < 1e-9,
        `${width}x${height} ${key}: ${result[key]} != ${expected[key]}`
      );
    assert.ok(result.worstBlockPsnr <= result.psnr);
  }
  const [cornerResult, tileResult] = await Promise.all([
    encodeKtx2Page({ width: 40, height: 40, pixels: corner }),
    encodeKtx2Page({ width: 64, height: 64, pixels: tile })
  ]);
  assert.ok(Number.isFinite(cornerResult.psnr));
  assert.equal(cornerResult.worstBlockPsnr, cornerResult.psnr);
  assert.ok(tileResult.worstBlockPsnr < tileResult.psnr - 3);
  // Smooth colour keeps well over 34 dB; noise does not.
  const smooth = await encodeKtx2Page({ width: 70, height: 45, pixels: gradient(70, 45) });
  assert.ok(smooth.psnr > 40 && smooth.alphaPsnr > 40, `${smooth.psnr} ${smooth.alphaPsnr}`);
  assert.ok((await encodeKtx2Page({ width: 32, height: 32, pixels: noise(32, 32) })).psnr < 34);
});

// Break caught: a picture past the page limits reaches the encoder, or a malformed one is guessed at.
test('KX06 pictures outside a page are refused before they are encoded', async () => {
  for (const input of [
    // The source fits by one pixel, but 2048 x 2052 would exceed the page budget.
    { width: 2047, height: 2049, pixels: new Uint8Array(2047 * 2049 * 4) },
    { width: 4097, height: 1, pixels: new Uint8Array(4097 * 4) },
    { width: 1, height: 4097, pixels: new Uint8Array(4097 * 4) },
    { width: 2049, height: 2048, pixels: new Uint8Array(2049 * 2048 * 4) },
    { width: 0, height: 1, pixels: new Uint8Array(0) },
    { width: 1.5, height: 2, pixels: new Uint8Array(12) },
    { width: 2, height: 2, pixels: new Uint8Array(15) },
    { width: 2, height: 2, pixels: Array(16).fill(0) },
    { width: 2, height: 2 }
  ])
    await assert.rejects(encodeKtx2Page(input), { code: 'CONTENT_KTX2_INPUT' });
  for (const input of [null, undefined, 7]) await assert.rejects(encodeKtx2Page(input), { code: 'CONTENT_KTX2_INPUT' });
  // The largest side is a page's own limit, not past it.
  assert.equal((await encodeKtx2Page({ width: 1, height: 4096, pixels: gradient(1, 4096) })).bytes.length > 0, true);
});

// Break caught: a file a 2D page cannot take is read as one.
test('KX07 readKtx2PageInfo refuses files that a 2D page does not accept', async () => {
  const valid = (await encodeKtx2Page({ width: 30, height: 17, pixels: gradient(30, 17) })).bytes,
    at = fields(valid);
  const changed = (offset, value, width = 1) => {
    const bytes = valid.slice();
    if (width === 1) bytes[offset] = value;
    else new DataView(bytes.buffer).setUint32(offset, value, true);
    return bytes;
  };
  for (const [what, bytes] of [
    ['identifier', changed(1, 0x4a)],
    ['vkFormat', changed(12, 37, 4)],
    ['two levels', changed(40, 2, 4)],
    ['depth', changed(28, 1, 4)],
    ['six faces', changed(36, 6, 4)],
    ['BasisLZ', changed(44, 1, 4)],
    ['size past the limit', changed(20, 4097, 4)],
    ['ETC1S model', changed(at.flagsAt - 3, 163)],
    ['linear transfer', changed(at.flagsAt - 1, 1)],
    ['alpha not premultiplied', changed(at.flagsAt, 0)],
    ['RRRG channels', changed(at.flagsAt + 16, (valid[at.flagsAt + 16] & 0xf0) | 5)],
    ['cut short', valid.subarray(0, valid.length - 1)],
    ['past 8 MiB', Buffer.concat([valid, Buffer.alloc(8388609 - valid.length)])],
    ['not bytes', [...valid]]
  ])
    assert.throws(() => readKtx2PageInfo(bytes), { code: 'CONTENT_KTX2_PROFILE' }, what);
  const opaque = (await encodeKtx2Page({ width: 9, height: 9, pixels: gradient(9, 9, false) })).bytes;
  assert.deepEqual(readKtx2PageInfo(opaque), { width: 9, height: 9, hasAlpha: false });
});

// Break caught: the options record settings that the encoder does not use, or the tool calls it with others.
test('KX08 the file is the reviewed encoder’s own at the settings the options record', async () => {
  const lines = [],
    E = await basis('basis_encoder', lines),
    pixels = gradient(30, 17),
    encoder = new E.BasisEncoder();
  let bytes;
  try {
    encoder.setSliceSourceImage(0, page(30, 17, pixels), 30, 17, E.ldr_image_type.cRGBA32.value);
    // Quality 100 and no effort; Zstd at the level the release chooses when it is given none.
    encoder.setFormatModeAndQualityEffort(E.basis_tex_format.cUASTC_LDR_4x4.value, 100, -1, true);
    encoder.setSRGBOptions(true);
    encoder.setCheckForAlpha(true);
    encoder.setCreateKTX2File(true);
    encoder.setKTX2UASTCSupercompression(true);
    encoder.setMipGen(false);
    encoder.setStatusOutput(false);
    encoder.setDebug(true);
    const output = new Uint8Array(65536);
    bytes = output.slice(0, encoder.encode(output));
    encoder.setDebug(false);
  } finally {
    encoder.delete();
  }
  // Pack level 2 is effort level 2; the rate-distortion pass is off at quality 100.
  for (const line of [
    'm_pack_uastc_ldr_4x4_flags: 0x2',
    'm_rdo_uastc_ldr_4x4: false',
    'KTX2 Zstd supercompression level: 6'
  ])
    assert.ok(
      lines.some(text => text.startsWith(line)),
      line
    );
  assert.deepEqual(
    { quality: 100, effort: 2, zstd: 6 },
    {
      quality: KTX2_ENCODER_OPTIONS.uastcQuality,
      effort: KTX2_ENCODER_OPTIONS.uastcEffortLevel,
      zstd: KTX2_ENCODER_OPTIONS.zstdLevel
    }
  );
  // The tool's file is this one with its premultiplied flag set.
  const tool = (await encodeKtx2Page({ width: 30, height: 17, pixels })).bytes;
  bytes[fields(bytes).flagsAt] |= 1;
  assert.deepEqual(tool, bytes);
});
