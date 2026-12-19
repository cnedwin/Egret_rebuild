// SPDX-License-Identifier: Apache-2.0
// KTX2 pictures for 2D pages through the built @egret/engine/web/ktx2 entry: the checks of a file, the choice of a
// block format, the restored straight alpha of RGBA, the same-thread transcoder driven through a structural stand-in
// that follows the calling conventions of the official Basis Universal module, and the refusals of the worker
// transcoder in a process that has no workers. The files are real KTX 2.0 headers, level indexes and data format
// descriptors; their payloads are not UASTC, as the stand-ins do not read them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  EgretError,
  IMAGE_LIMITS_2D,
  copyCompressedImageData2DBlocks,
  copyImageData2DPixels,
  isCompressedImageData2D,
  isImageData2D,
  premultiplyImageData2D,
  createImageData2D
} from '@egret/engine';
import {
  createBasisTranscoder2D,
  createBasisWorkerTranscoder2D,
  decodeKtx2Image2D,
  inspectKtx2Image2D
} from '@egret/engine/web/ktx2';

const IDENTIFIER = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];

/** A KTX 2.0 file as the Egret content build writes a 2D page, with what a case changes. */
function page(width, height, changes = {}) {
  const o = {
    vkFormat: 0,
    typeSize: 1,
    depth: 0,
    layers: 0,
    faces: 1,
    levels: 1,
    supercompression: 0,
    colorModel: 166,
    transfer: 2,
    channel: 3,
    premultiplied: true,
    descriptor: true,
    ...changes
  };
  const descriptorOffset = 80 + 24 * o.levels,
    descriptorLength = o.descriptor ? 44 : 0,
    dataOffset = Math.ceil((descriptorOffset + descriptorLength) / 16) * 16;
  const lengths = Array.from({ length: o.levels }, (_, level) =>
    blockBytes(Math.max(1, width >> level), Math.max(1, height >> level))
  );
  const total = lengths.reduce((sum, length) => sum + (o.storedBytes ?? length), dataOffset);
  const bytes = new Uint8Array(total),
    view = new DataView(bytes.buffer);
  bytes.set(IDENTIFIER);
  [o.vkFormat, o.typeSize, width, height, o.depth, o.layers, o.faces, o.levels, o.supercompression].forEach(
    (value, index) => view.setUint32(12 + index * 4, value, true)
  );
  // The smallest mip comes first in the file, the largest first in the index.
  let offset = dataOffset;
  for (let level = o.levels - 1; level >= 0; level--) {
    const stored = o.storedBytes ?? lengths[level];
    view.setBigUint64(80 + level * 24, BigInt(offset), true);
    view.setBigUint64(88 + level * 24, BigInt(stored), true);
    view.setBigUint64(96 + level * 24, BigInt(lengths[level]), true);
    offset += stored;
  }
  if (o.descriptor) {
    view.setUint32(48, descriptorOffset, true);
    view.setUint32(52, descriptorLength, true);
    view.setUint32(descriptorOffset, descriptorLength, true);
    const block = descriptorOffset + 4;
    // Khronos basic block, version 2, 24 bytes and one sample.
    view.setUint16(block + 4, 2, true);
    view.setUint16(block + 6, 40, true);
    bytes.set([o.colorModel, 1, o.transfer, o.premultiplied ? 1 : 0, 3, 3, 0, 0, 16], block + 8);
    bytes.set([0, 0, 127, o.channel], block + 24);
    view.setUint32(block + 36, 0xffffffff, true);
  }
  for (let index = dataOffset; index < total; index++) bytes[index] = index & 255;
  return bytes;
}
const opaque = (width, height, changes = {}) => page(width, height, { channel: 0, premultiplied: false, ...changes });

const egret = (code, cause) => error => {
  assert.ok(error instanceof EgretError, String(error));
  assert.equal(error.code, code);
  if (cause !== undefined) assert.match(String(error.cause?.message), cause);
  return true;
};
const blockBytes = (width, height) => Math.ceil(width / 4) * Math.ceil(height / 4) * 16;

/** A transcoder of the test's own: it answers each request with what `answer` returns and records the requests. */
function standIn(answer) {
  const requests = [];
  return {
    requests,
    transcoder: {
      async transcode(request, signal) {
        requests.push({ request, signal });
        return answer(request);
      },
      close() {}
    }
  };
}
/** The answer a correct transcoder gives for a page: the picture's size, one level of the right length. */
const fitting = fill => request => {
  const view = new DataView(request.file.buffer, request.file.byteOffset, request.file.byteLength);
  const width = view.getUint32(20, true),
    height = view.getUint32(24, true);
  const length = request.target === 'rgba8' ? width * height * 4 : blockBytes(width, height);
  return { width, height, hasAlpha: true, levels: [new Uint8Array(length).fill(fill)] };
};

/**
 * A structural stand-in of an initialized Basis Universal module: it follows the calling conventions of the official
 * KTX2File and records every call. Each transcoded level is filled with `format * 10 + level`.
 */
function basisStandIn(changes = {}) {
  const calls = [];
  const behaviour = { valid: true, alpha: 1, start: true, transcoded: true, size: undefined, ...changes };
  class KTX2File {
    constructor(data) {
      this.data = data;
      calls.push(['open', data.byteLength]);
    }
    isValid() {
      calls.push(['isValid']);
      return behaviour.valid;
    }
    getHasAlpha() {
      return behaviour.alpha;
    }
    startTranscoding() {
      calls.push(['startTranscoding']);
      return behaviour.start;
    }
    getImageTranscodedSizeInBytes(level, layer, face, format) {
      calls.push(['size', level, layer, face, format]);
      if (behaviour.size !== undefined) return behaviour.size;
      const view = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength);
      const width = Math.max(1, view.getUint32(20, true) >> level),
        height = Math.max(1, view.getUint32(24, true) >> level);
      return format === 13 ? width * height * 4 : blockBytes(width, height);
    }
    transcodeImage(pixels, level, layer, face, format, alphaForOpaque, channel0, channel1) {
      calls.push(['transcodeImage', pixels.byteLength, level, layer, face, format, alphaForOpaque, channel0, channel1]);
      pixels.fill(format * 10 + level);
      return behaviour.transcoded;
    }
    close() {
      calls.push(['close']);
    }
    delete() {
      calls.push(['delete']);
    }
  }
  if (behaviour.without !== undefined) delete KTX2File.prototype[behaviour.without];
  return {
    calls,
    module: {
      initializeBasis() {
        calls.push(['initializeBasis']);
        if (behaviour.initialize !== undefined) throw behaviour.initialize;
      },
      KTX2File
    }
  };
}
const names = calls => calls.map(call => call[0]);

test('KTX01 a page of any size is read for its own size and alpha, nothing transcoded', () => {
  const night = inspectKtx2Image2D(page(1672, 941));
  assert.deepEqual({ ...night }, { width: 1672, height: 941, hasAlpha: true });
  assert.ok(Object.isFrozen(night));
  assert.deepEqual({ ...inspectKtx2Image2D(opaque(13, 7)) }, { width: 13, height: 7, hasAlpha: false });
  assert.deepEqual({ ...inspectKtx2Image2D(page(1, 1)) }, { width: 1, height: 1, hasAlpha: true });
  // Zstandard is how the content build stores a page; the stand-in payload is not read.
  assert.equal(inspectKtx2Image2D(page(5, 3, { supercompression: 2 })).width, 5);
  // The largest pages: a side of 4096, and as many pixels as a 2D image may have, its blocks included.
  assert.equal(inspectKtx2Image2D(page(4096, 1024)).height, 1024);
  assert.equal(inspectKtx2Image2D(page(2048, 2048)).width, 2048);
  assert.equal(IMAGE_LIMITS_2D.maxSourcePixels, 2048 * 2048);
});

test('KTX02 a file that is not a 2D page of the content build is refused with KTX2_INVALID, naming the check', () => {
  const refused = (bytes, cause) => assert.throws(() => inspectKtx2Image2D(bytes), egret('KTX2_INVALID', cause));
  refused(Array.from(page(4, 4)), /Uint8Array/);
  const renamed = page(4, 4);
  renamed[1] = 0;
  refused(renamed, /^identifier$/);
  refused(page(4, 4).subarray(0, 79), /^header$/);
  refused(page(4097, 4), /^size$/);
  refused(page(4096, 1025), /^size$/);
  // 2047 x 2049 fits the pixels of a 2D image, but its blocks cover 2048 x 2052, which does not.
  assert.ok(2047 * 2049 <= IMAGE_LIMITS_2D.maxSourcePixels);
  refused(page(2047, 2049), /^size$/);
  refused(page(4, 4, { depth: 1 }), /^shape$/);
  refused(page(4, 4, { faces: 6 }), /^shape$/);
  refused(page(4, 4, { vkFormat: 37 }), /vkFormat 37/);
  refused(page(4, 4, { typeSize: 4 }), /vkFormat 0/);
  refused(page(4, 4, { supercompression: 1 }), /supercompression 1/);
  refused(page(4, 4, { supercompression: 3 }), /supercompression 3/);
  refused(page(4, 4, { levels: 2 }), /level/);
  refused(page(4, 4, { descriptor: false }), /no data format descriptor/);
  refused(page(4, 4, { colorModel: 163 }), /colour model 163/);
  refused(page(4, 4, { transfer: 1 }), /not sRGB/);
  refused(page(4, 4, { channel: 4 }), /RGB or RGBA/);
  refused(page(4, 4, { premultiplied: false }), /not premultiplied/);
  const large = new Uint8Array(8 * 1024 * 1024 + 1);
  large.set(page(4, 4));
  refused(large, /8 MiB/);
});

test('KTX02b a 2D page checks its block dimensions and both indexed lengths before transcoding', async () => {
  const { transcoder, requests } = standIn(fitting(0));
  const refused = async (bytes, cause) => {
    assert.throws(() => inspectKtx2Image2D(bytes), egret('KTX2_INVALID', cause));
    await assert.rejects(decodeKtx2Image2D(bytes, { transcoder, formats: [] }), egret('KTX2_INVALID', cause));
  };
  // 5 x 7 needs four blocks, even though neither side is a multiple of four.
  const raw = page(5, 7);
  assert.equal(new DataView(raw.buffer).getBigUint64(88, true), 64n);
  for (const offset of [0n, 80n, 104n, 147n]) {
    const bytes = raw.slice();
    new DataView(bytes.buffer).setBigUint64(80, offset, true);
    await refused(bytes, /overlapping UASTC metadata/);
  }
  for (let axis = 0; axis < 4; axis++) {
    const bytes = raw.slice();
    const dfd = new DataView(bytes.buffer).getUint32(48, true);
    bytes[dfd + 16 + axis] ^= 1;
    await refused(bytes, /4 x 4/);
  }
  for (const supercompression of [0, 2]) {
    for (const unpacked of [0n, 48n, 80n, 0x100000040n]) {
      const bytes = page(5, 7, { supercompression });
      new DataView(bytes.buffer).setBigUint64(96, unpacked, true);
      await refused(bytes, /uncompressed UASTC level length/);
    }
    await refused(page(5, 7, { supercompression, storedBytes: 0 }), /stored UASTC level length/);
    await refused(page(5, 7, { supercompression }).subarray(0, -1), /level range/);
  }
  for (const storedBytes of [48, 80]) {
    await refused(page(5, 7, { storedBytes }), /stored UASTC level length/);
    const zstd = page(5, 7, { supercompression: 2, storedBytes });
    assert.deepEqual(inspectKtx2Image2D(zstd), { width: 5, height: 7, hasAlpha: true });
  }
  assert.equal(requests.length, 0);
});

test('KTX03 a page is transcoded to ASTC 4x4, then BC7, then ETC2 RGBA8, its blocks covering whole blocks', async () => {
  const bytes = page(13, 7);
  for (const [formats, target] of [
    [['etc2-rgba8', 'bc7', 'astc-4x4'], 'astc-4x4'],
    [['etc2-rgba8', 'bc7'], 'bc7'],
    [['etc2-rgba8'], 'etc2-rgba8']
  ]) {
    const { transcoder, requests } = standIn(fitting(9));
    const signal = new AbortController().signal;
    const decoded = await decodeKtx2Image2D(bytes, { transcoder, formats }, signal);
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].request, { file: bytes, target, firstLevel: 0, levelCount: 1 });
    assert.equal(requests[0].request.file, bytes);
    assert.equal(requests[0].signal, signal);
    assert.ok(Object.isFrozen(decoded));
    assert.deepEqual([decoded.width, decoded.height], [13, 7]);
    assert.ok(isCompressedImageData2D(decoded.image));
    assert.deepEqual(
      [decoded.image.width, decoded.image.height, decoded.image.format, decoded.image.byteLength],
      [16, 8, target, 4 * 2 * 16]
    );
  }
  // The blocks are copied: what the transcoder keeps does not change the image.
  const level = new Uint8Array(blockBytes(1672, 941)).fill(3);
  const night = await decodeKtx2Image2D(page(1672, 941), {
    transcoder: standIn(() => ({ width: 1672, height: 941, hasAlpha: true, levels: [level] })).transcoder,
    formats: ['bc7']
  });
  level.fill(4);
  assert.deepEqual([night.width, night.height, night.image.width, night.image.height], [1672, 941, 1672, 944]);
  assert.equal(night.image.byteLength, 418 * 236 * 16);
  assert.ok(copyCompressedImageData2DBlocks(night.image).every(byte => byte === 3));
});

test('KTX04 without a block format a page is decoded to RGBA of its own size, its colours straight again', async () => {
  const premultiplied = Uint8Array.from([
    ...[10, 20, 30, 255],
    ...[200, 100, 50, 0],
    ...[128, 0, 64, 128],
    ...[255, 255, 255, 128],
    ...[0, 0, 0, 1],
    ...[12, 13, 1, 1]
  ]);
  const kept = premultiplied.slice();
  const { transcoder, requests } = standIn(() => ({ width: 3, height: 2, hasAlpha: true, levels: [premultiplied] }));
  const decoded = await decodeKtx2Image2D(page(3, 2), { transcoder, formats: [] });
  assert.equal(requests[0].request.target, 'rgba8');
  assert.ok(isImageData2D(decoded.image));
  assert.deepEqual([decoded.width, decoded.height, decoded.image.width, decoded.image.height], [3, 2, 3, 2]);
  assert.deepEqual(
    [...copyImageData2DPixels(decoded.image)],
    [
      ...[10, 20, 30, 255], // opaque: as it was
      ...[0, 0, 0, 0], // transparent: zero
      // Half alpha: code 128 is 0.2159 of light, 0.4300 once divided by alpha, which sRGB encodes as 175.
      ...[175, 0, 90, 128],
      // A light above alpha cannot be premultiplied colour: it is restored as full colour.
      ...[255, 255, 255, 128],
      ...[0, 0, 0, 1],
      // Alpha 1 holds codes up to 12: 12 is restored as 248, 13 is above it, 1 is 79.
      ...[248, 255, 79, 1]
    ]
  );
  // The transcoder's bytes are its own.
  assert.deepEqual(premultiplied, kept);
});

test('KTX05 every colour of the page rule premultiplies back to the code it was restored from', async () => {
  // Row alpha, column code: all 65,536 pairs of a transcoded RGBA level.
  const level = new Uint8Array(256 * 256 * 4);
  for (let alpha = 0; alpha < 256; alpha++)
    for (let code = 0; code < 256; code++) level.set([code, code, 255 - code, alpha], (alpha * 256 + code) * 4);
  const decoded = await decodeKtx2Image2D(page(256, 256), {
    transcoder: standIn(() => ({ width: 256, height: 256, hasAlpha: true, levels: [level] })).transcoder,
    formats: []
  });
  const again = premultiplyImageData2D(decoded.image);
  const decode = value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  const bands = [
    [1, 15],
    [16, 63],
    [64, 127],
    [128, 254],
    [255, 255]
  ].map(([from, to]) => ({ from, to, codes: 0, largest: 0, above: 0 }));
  for (let alpha = 0; alpha < 256; alpha++) {
    // The largest code whose light does not exceed alpha: the page rule caps colour there.
    let cap = 0;
    while (cap < 255 && decode((cap + 1) / 255) <= alpha / 255) cap++;
    const band = bands.find(({ from, to }) => alpha >= from && alpha <= to);
    for (let code = 0; code < 256; code++) {
      const offset = (alpha * 256 + code) * 4;
      const back = [...again.subarray(offset, offset + 4)];
      if (alpha === 0) {
        assert.deepEqual(back, [0, 0, 0, 0]);
        continue;
      }
      assert.equal(back[3], alpha);
      for (const [channel, value] of [
        [0, code],
        [2, 255 - code]
      ]) {
        if (value <= cap) {
          band.codes++;
          band.largest = Math.max(band.largest, Math.abs(back[channel] - value));
        } else {
          // Colour the page rule cannot hold comes back capped, as a page made from any straight colour is.
          band.above++;
          assert.equal(back[channel], cap, `alpha ${alpha} code ${value}`);
        }
      }
    }
  }
  assert.deepEqual(
    bands.map(({ from, to, codes, largest, above }) => [from, to, codes, largest, above]),
    [
      [1, 15, 1414, 0, 6266],
      [16, 63, 10388, 0, 14188],
      [64, 127, 21038, 0, 11730],
      [128, 254, 56872, 0, 8152],
      [255, 255, 512, 0, 0]
    ]
  );
});

test('KTX06 what a transcoder returns for another picture is refused with KTX2_TRANSCODE_FAILED', async () => {
  const bytes = page(13, 7);
  const decodeWith = (answer, formats = ['bc7']) =>
    decodeKtx2Image2D(bytes, { transcoder: standIn(answer).transcoder, formats });
  const result = changes => () => ({ width: 13, height: 7, hasAlpha: true, levels: [new Uint8Array(128)], ...changes });
  await assert.rejects(decodeWith(result({ width: 16 })), egret('KTX2_TRANSCODE_FAILED', /another size/));
  await assert.rejects(decodeWith(result({ height: 8 })), egret('KTX2_TRANSCODE_FAILED', /another size/));
  await assert.rejects(decodeWith(result({ levels: [] })), egret('KTX2_TRANSCODE_FAILED', /number of levels/));
  await assert.rejects(
    decodeWith(result({ levels: [new Uint8Array(128), new Uint8Array(32)] })),
    egret('KTX2_TRANSCODE_FAILED', /number of levels/)
  );
  await assert.rejects(
    decodeWith(result({ levels: [Array(128).fill(0)] })),
    egret('KTX2_TRANSCODE_FAILED', /number of levels/)
  );
  // Blocks of the sides rounded down are not the picture; nor are RGBA pixels of the rounded sides.
  await assert.rejects(
    decodeWith(result({ levels: [new Uint8Array(3 * 1 * 16)] })),
    egret('KTX2_TRANSCODE_FAILED', /48 bytes for 128/)
  );
  await assert.rejects(
    decodeWith(result({ levels: [new Uint8Array(16 * 8 * 4)] }), []),
    egret('KTX2_TRANSCODE_FAILED', /512 bytes for 364/)
  );
  await assert.rejects(
    decodeWith(() => null),
    egret('KTX2_TRANSCODE_FAILED', /no result/)
  );
  const failure = new Error('out of memory');
  await assert.rejects(
    decodeWith(() => {
      throw failure;
    }),
    error => error instanceof EgretError && error.code === 'KTX2_TRANSCODE_FAILED' && error.cause === failure
  );
  // An Egret error, as the transcoders of this entry give, passes as it is.
  const closed = new EgretError('KTX2_TRANSCODER_CLOSED');
  await assert.rejects(
    decodeWith(() => {
      throw closed;
    }),
    error => error === closed
  );
});

test('KTX07 options and files are checked before the transcoder is asked', async () => {
  const { transcoder, requests } = standIn(fitting(0));
  const bytes = page(8, 8);
  for (const [options, cause] of [
    [null, /options are an object/],
    [{ formats: [] }, /not a KTX2 transcoder/],
    [{ transcoder: {}, formats: [] }, /not a KTX2 transcoder/],
    [{ transcoder, formats: 'bc7' }, /not an array/],
    [{ transcoder, formats: ['bc1'] }, /does not take/],
    [{ transcoder, formats: ['rgba8'] }, /does not take/],
    [
      {
        transcoder,
        get formats() {
          throw new Error('unreadable');
        }
      },
      /formats could not be read/
    ]
  ])
    await assert.rejects(decodeKtx2Image2D(bytes, options), egret('KTX2_INVALID', cause));
  await assert.rejects(
    decodeKtx2Image2D(page(8, 8, { transfer: 1 }), { transcoder, formats: [] }),
    egret('KTX2_INVALID', /not sRGB/)
  );
  assert.equal(requests.length, 0);
});

test('KTX08 an aborted signal rejects with its reason, before or while the transcoder works', async () => {
  const bytes = page(8, 8);
  const before = new AbortController(),
    reason = new Error('left the scene');
  before.abort(reason);
  const early = standIn(fitting(0));
  await assert.rejects(
    decodeKtx2Image2D(bytes, { transcoder: early.transcoder, formats: ['bc7'] }, before.signal),
    error => error === reason
  );
  assert.equal(early.requests.length, 0);
  const during = new AbortController(),
    later = new Error('replaced');
  const late = standIn(request => {
    during.abort(later);
    return fitting(0)(request);
  });
  await assert.rejects(
    decodeKtx2Image2D(bytes, { transcoder: late.transcoder, formats: ['bc7'] }, during.signal),
    error => error === later
  );
  assert.equal(late.requests.length, 1);
});

test('KTX09 the same-thread transcoder drives the module as the official one is driven and releases each file', async () => {
  const { calls, module } = basisStandIn();
  const transcoder = createBasisTranscoder2D(module);
  assert.ok(Object.isFrozen(transcoder));
  assert.deepEqual(calls, []); // the module is initialized on the first request
  const bytes = page(13, 7);
  const numbers = { 'astc-4x4': 10, bc7: 6, 'etc2-rgba8': 1, 'etc2-rgb8': 0, bc3: 3, bc1: 2, rgba8: 13 };
  for (const [target, format] of Object.entries(numbers)) {
    calls.length = 0;
    const result = await transcoder.transcode({ file: bytes, target });
    const length = target === 'rgba8' ? 13 * 7 * 4 : 128;
    assert.deepEqual(calls, [
      ...(target === 'astc-4x4' ? [['initializeBasis']] : []),
      ['open', bytes.byteLength],
      ['isValid'],
      ['startTranscoding'],
      ['size', 0, 0, 0, format],
      ['transcodeImage', length, 0, 0, 0, format, 0, -1, -1],
      ['close'],
      ['delete']
    ]);
    assert.ok(Object.isFrozen(result) && Object.isFrozen(result.levels));
    assert.deepEqual([result.width, result.height, result.hasAlpha, result.levels.length], [13, 7, true, 1]);
    assert.ok(result.levels[0].every(byte => byte === format * 10));
  }
  // A chain is transcoded from firstLevel for levelCount levels, the size that of the first one.
  calls.length = 0;
  const chain = page(16, 12, { levels: 3, premultiplied: false, channel: 0 });
  const tail = await transcoder.transcode({ file: chain, target: 'bc7', firstLevel: 1, levelCount: 2 });
  assert.deepEqual([tail.width, tail.height, tail.levels.length], [8, 6, 2]);
  assert.deepEqual(
    tail.levels.map(level => [level.byteLength, level[0]]),
    [
      [64, 61],
      [16, 62]
    ]
  );
  assert.deepEqual(names(calls).filter(name => name === 'transcodeImage').length, 2);
  // The whole chain when no levels are named.
  assert.equal((await transcoder.transcode({ file: chain, target: 'rgba8' })).levels.length, 3);
  // The same transcoder decodes a page.
  const decoded = await decodeKtx2Image2D(bytes, { transcoder, formats: ['etc2-rgba8', 'bc7'] });
  assert.ok(copyCompressedImageData2DBlocks(decoded.image).every(byte => byte === 60));
  // Closing refuses later requests and leaves the module alone.
  calls.length = 0;
  transcoder.close();
  transcoder.close();
  await assert.rejects(transcoder.transcode({ file: bytes, target: 'bc7' }), error => {
    assert.ok(egret('KTX2_TRANSCODER_CLOSED')(error));
    assert.equal(error.cause, undefined);
    return true;
  });
  assert.deepEqual(calls, []);
});

test('KTX10 the same-thread transcoder refuses bad requests and module failures, releasing each file it opened', async () => {
  assert.throws(() => createBasisTranscoder2D({}), egret('KTX2_INVALID', /not an initialized Basis Universal/));
  assert.throws(() => createBasisTranscoder2D(null), egret('KTX2_INVALID'));
  const bytes = page(8, 8);
  const { calls, module } = basisStandIn();
  const transcoder = createBasisTranscoder2D(module);
  for (const [request, cause] of [
    [null, /request is an object/],
    [{ file: Array.from(bytes), target: 'bc7' }, /not a Uint8Array/],
    [{ file: new Uint8Array(100), target: 'bc7' }, /not a KTX 2.0 file/],
    [{ file: bytes, target: 'bc6h' }, /"bc6h" is not known/],
    [{ file: bytes, target: 'toString' }, /is not known/],
    [{ file: bytes, target: 'bc7', firstLevel: 1 }, /firstLevel/],
    [{ file: bytes, target: 'bc7', levelCount: 0 }, /levelCount/],
    [{ file: bytes, target: 'bc7', levelCount: 2 }, /levelCount/]
  ])
    await assert.rejects(transcoder.transcode(request), egret('KTX2_INVALID', cause));
  assert.deepEqual(calls, []);
  const reason = new Error('gone');
  const aborted = new AbortController();
  aborted.abort(reason);
  await assert.rejects(transcoder.transcode({ file: bytes, target: 'bc7' }, aborted.signal), error => error === reason);
  assert.deepEqual(calls, []);

  const failing = async (changes, code, cause) => {
    const stand = basisStandIn(changes);
    await assert.rejects(
      createBasisTranscoder2D(stand.module).transcode({ file: bytes, target: 'bc7' }),
      egret(code, cause)
    );
    const opened = names(stand.calls).filter(name => name === 'open').length;
    assert.equal(names(stand.calls).filter(name => name === 'close').length, opened);
    assert.equal(names(stand.calls).filter(name => name === 'delete').length, opened);
    return stand.calls;
  };
  await failing({ valid: false }, 'KTX2_INVALID', /rejected the file/);
  await failing({ start: false }, 'KTX2_TRANSCODE_FAILED', /could not start/);
  await failing({ transcoded: false }, 'KTX2_TRANSCODE_FAILED', /level 0 could not be transcoded/);
  await failing({ size: -1 }, 'KTX2_TRANSCODE_FAILED', /no transcoded size/);
  await failing({ without: 'startTranscoding' }, 'KTX2_TRANSCODE_FAILED', /has no startTranscoding/);
  const unopened = await failing({ initialize: new Error('no memory') }, 'KTX2_TRANSCODE_FAILED', /initialized/);
  assert.deepEqual(names(unopened), ['initializeBasis']);
});

test('KTX11 the worker transcoder checks its options and, with no worker to start, refuses with the cause', async () => {
  const options = { transcoderUrl: 'https://cdn.invalid/basis_transcoder.js', wasmUrl: 'https://cdn.invalid/b.wasm' };
  for (const [given, cause] of [
    [null, /options are an object/],
    [{ ...options, transcoderUrl: undefined }, /transcoderUrl is not an address/],
    [{ ...options, wasmUrl: '' }, /wasmUrl is not an address/],
    // With no page to read it against, a relative address is no address.
    [{ ...options, transcoderUrl: 'vendor/basis/basis_transcoder.js' }, /this page can read/],
    [{ ...options, workers: 0 }, /workers/],
    [{ ...options, workers: 5 }, /workers/],
    [{ ...options, workers: 1.5 }, /workers/],
    [{ ...options, workers: '2' }, /workers/]
  ])
    assert.throws(() => createBasisWorkerTranscoder2D(given), egret('KTX2_INVALID', cause));
  const transcoder = createBasisWorkerTranscoder2D({ ...options, workers: 4 });
  assert.ok(Object.isFrozen(transcoder));
  // A request is checked before any worker starts.
  await assert.rejects(transcoder.transcode({ file: page(4, 4), target: 'pvrtc' }), egret('KTX2_INVALID'));
  // This process has no Worker: the worker cannot be started, and the cause says so.
  await assert.rejects(transcoder.transcode({ file: page(4, 4), target: 'bc7' }), error => {
    assert.ok(egret('KTX2_TRANSCODE_FAILED', /could not be started/)(error));
    assert.ok(error.cause.cause instanceof ReferenceError);
    return true;
  });
  transcoder.close();
  transcoder.close();
  await assert.rejects(transcoder.transcode({ file: page(4, 4), target: 'bc7' }), egret('KTX2_TRANSCODER_CLOSED'));
});

test('KTX12 the entry loads its own modules and the error type, not World3D or the engine root', () => {
  const engine = new URL('../../packages/engine/dist/', import.meta.url);
  const seen = new Set(),
    bare = new Set(),
    pending = ['web/ktx2.js'];
  while (pending.length > 0) {
    const file = pending.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(new URL(file, engine), 'utf8');
    for (const [, specifier] of code.matchAll(/\b(?:from|import)\s*["']([^"']+)["']/g)) {
      if (!specifier.startsWith('.')) bare.add(specifier);
      else pending.push(new URL(specifier, new URL(file, 'file:///')).pathname.slice(1));
    }
  }
  assert.deepEqual([...seen].sort(), [
    'rendering/ktx2Basis.js',
    'rendering/ktx2BasisWorker.js',
    'rendering/ktx2Container.js',
    'rendering/ktx2Image2D.js',
    'web/ktx2.js',
    'web/ktx2/BrowserKtx2.js'
  ]);
  assert.deepEqual([...bare].sort(), ['@egret/contracts', '@egret/runtime']);
});
