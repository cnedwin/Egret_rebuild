// SPDX-License-Identifier: Apache-2.0
// Atlas pages in WebP as well as PNG, through the built public `@egret/project/atlas` entry. The format
// is read from the page bytes, never from the name; the plan keeps the format with the digest of those
// bytes. PNG files are written here with Node's zlib. One lossless WebP bitstream is written by hand;
// the others were encoded by Chromium's canvas encoder from 6x4 pictures painted for this test. Each of
// the four WebP files assembled below was decoded by headless Chromium 158 with the expected pixels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { createAtlasImportPlan, ATLAS_IMPORT_LIMITS } from '@egret/project/atlas';
import { sniffBrowserImageFormat } from '@egret/engine/web/kit';

const provenance = () => ({ origin: 'first-party', license: 'Apache-2.0', notice: 'Original page fixture.' });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const metadata = (image, w = 6, h = 4) =>
  JSON.stringify({
    frames: [
      {
        filename: 'idle',
        frame: { x: 0, y: 0, w: 2, h: 2 },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: 2, h: 2 },
        sourceSize: { w: 2, h: 2 },
        duration: 100
      }
    ],
    meta: {
      app: 'https://www.aseprite.org/',
      version: '1.3.18.6',
      image,
      format: 'RGBA8888',
      size: { w, h },
      scale: '1'
    }
  });
function input(pageName, bytes, { width = 6, height = 4, text = metadata(pageName, width, height) } = {}) {
  const page = { pageName, assetId: 'page:atlas', width, height, provenance: provenance() };
  if (bytes !== undefined) page.bytes = bytes;
  return {
    profile: 'aseprite-json-array-1.3.18.6-v1',
    source: { id: 'webp-metadata', text, provenance: provenance() },
    page
  };
}
function refused(request, code, pointer, label = pointer) {
  const result = createAtlasImportPlan(request);
  assert.equal(result.ok, false, label);
  assert.equal(result.diagnostics.length, 1);
  assert.deepEqual(
    [result.diagnostics[0].code, result.diagnostics[0].pointer, result.diagnostics[0].source],
    [code, pointer, 'input'],
    label
  );
  assert.equal(Object.hasOwn(result.diagnostics[0], 'span'), false);
}
function frozen(value) {
  if (value && typeof value === 'object') {
    assert.equal(Object.isFrozen(value), true);
    for (const item of Object.values(value)) frozen(item);
  }
}

// --- PNG files, written here.
const be32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
function chunk(type, data = []) {
  const body = Buffer.from([...Buffer.from(type, 'latin1'), ...data]);
  return [...be32(data.length), ...body, ...be32(crc32(body))];
}
function png(width, height, { colorType = 6, depth = 8, interlace = 0, before = [], after = [], idat } = {}) {
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  const row = 1 + Math.ceil((width * channels * depth) / 8);
  const raw = Buffer.alloc(row * height, 0);
  return Uint8Array.from([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk('IHDR', [...be32(width), ...be32(height), depth, colorType, 0, 0, interlace]),
    ...before.flat(),
    ...(idat ?? chunk('IDAT', [...deflateSync(raw)])),
    ...after.flat(),
    ...chunk('IEND')
  ]);
}

// --- WebP files: a RIFF header and padded chunks.
const le32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const le24 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const hex = text => [...Buffer.from(text, 'hex')];
function riff(...chunks) {
  const body = [...Buffer.from('WEBP', 'latin1'), ...chunks.flat()];
  return Uint8Array.from([...Buffer.from('RIFF', 'latin1'), ...le32(body.length), ...body]);
}
const box = (type, payload) => [
  ...Buffer.from(type, 'latin1'),
  ...le32(payload.length),
  ...payload,
  ...(payload.length % 2 ? [0] : [])
];
const vp8x = (flags, width, height) => box('VP8X', [flags, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]);
// Chromium's canvas encoder: an opaque red lossy picture, a half-transparent blue one with its alpha
// chunk, and a lossless half-green one, each 6x4.
const LOSSY = hex(
  'f001009d012a0600040000c01225a00274ba01f800044c0000fefa2197ff779bf69ebda7afea67ffeb473f5d13fd68e7feb2b000'
);
const ALPHA = hex('010f30801111a20711fd0f');
const LOSSY_UNDER_ALPHA = hex(
  'f001009d012a0600040000c01225a8027447ffee0002e00000fefe66a1fff436ffeb6a0473fffe86dffd6d408e7fc0efd7d179e69c820000'
);
const LOSSLESS = hex('2f05c000100f30ff11f31f8c1e44f43f00');
// Written by hand: a 6x4 solid red lossless picture whose five prefix codes each hold one symbol.
const HAND_LOSSLESS = hex('2f05c000002840ff0bd0ff00');
const WEBP = {
  simpleLossless: riff(box('VP8L', HAND_LOSSLESS)),
  simpleLossy: riff(box('VP8 ', LOSSY)),
  extendedAlpha: riff(vp8x(0x10, 6, 4), box('ALPH', ALPHA), box('VP8 ', LOSSY_UNDER_ALPHA)),
  extendedLossless: riff(vp8x(0x10, 6, 4), box('VP8L', LOSSLESS))
};

test('WA01 a WebP page is planned, and the plan keeps its format with the digest of its bytes', () => {
  for (const [name, bytes] of Object.entries(WEBP)) {
    const request = input('atlas.webp', bytes),
      result = createAtlasImportPlan(request);
    assert.equal(result.ok, true, name);
    const plan = result.value;
    assert.deepEqual(plan.sourceDeclarations.page, {
      format: 'webp',
      mediaType: 'image/webp',
      byteLength: bytes.length,
      sha256: sha(bytes),
      hashVerification: 'computed_from_bytes'
    });
    // The declared page is copied as it was; the bytes are read and not kept.
    assert.deepEqual(plan.page, {
      pageName: 'atlas.webp',
      assetId: 'page:atlas',
      width: 6,
      height: 4,
      provenance: provenance()
    });
    assert.equal(Object.hasOwn(plan.page, 'bytes'), false);
    assert.equal(sniffBrowserImageFormat(bytes), 'webp');
    frozen(result);
    assert.equal(Object.isFrozen(bytes), false);
  }
});

test('WA02 a PNG page given with its bytes says so; one given without them is planned as before', () => {
  const bytes = png(6, 4),
    withBytes = createAtlasImportPlan(input('atlas.png', bytes));
  assert.equal(withBytes.ok, true);
  assert.deepEqual(withBytes.value.sourceDeclarations.page, {
    format: 'png',
    mediaType: 'image/png',
    byteLength: bytes.length,
    sha256: sha(bytes),
    hashVerification: 'computed_from_bytes'
  });
  const without = createAtlasImportPlan(input('atlas.png'));
  assert.equal(without.ok, true);
  assert.deepEqual(Object.keys(without.value.sourceDeclarations), ['metadata']);
  // Apart from the page record the two plans are the same.
  const { page: _, ...rest } = withBytes.value.sourceDeclarations;
  assert.deepEqual({ ...withBytes.value, sourceDeclarations: rest }, without.value);
  for (const [colorType, depth, before] of [
    [0, 1, []],
    [2, 16, []],
    [3, 8, [chunk('PLTE', [0, 0, 0])]],
    [4, 8, []]
  ]) {
    const other = png(6, 4, { colorType, depth, before });
    assert.equal(createAtlasImportPlan(input('atlas.png', other)).value.sourceDeclarations.page.format, 'png');
  }
});

test('WA03 the bytes decide the format, not the name, and a WebP page needs its bytes', () => {
  const named = createAtlasImportPlan(input('atlas.png', WEBP.simpleLossy));
  assert.equal(named.value.sourceDeclarations.page.format, 'webp');
  const other = createAtlasImportPlan(input('atlas.webp', png(6, 4)));
  assert.equal(other.value.sourceDeclarations.page.format, 'png');
  refused(input('atlas.webp'), 'ATLAS_PAGE_BINDING_INVALID', '/page/bytes');
  // Bytes that start like neither format.
  for (const bytes of [
    Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]),
    Uint8Array.from(Buffer.from('GIF89a\x06\x00\x04\x00\x00\x00\x00;', 'latin1')),
    Uint8Array.from([...Buffer.from('RIFF', 'latin1'), 4, 0, 0, 0, ...Buffer.from('WAVE', 'latin1')])
  ])
    refused(input('atlas.webp', bytes), 'ATLAS_PAGE_BINDING_INVALID', '/page/bytes');
});

test('WA04 page names keep their strict shape, now with .webp beside .png', () => {
  for (const name of ['p'.repeat(250) + '.webp', 'name%#.webp', 'a.b.webp']) {
    const request = input(name, WEBP.simpleLossy);
    assert.equal(createAtlasImportPlan(request).ok, true, name);
  }
  const long = input('p'.repeat(251) + '.webp', WEBP.simpleLossy);
  refused(long, 'ATLAS_LIMIT_EXCEEDED', '/page/pageName');
  for (const name of [
    '.webp',
    'atlas.WEBP',
    'atlas.Webp',
    'atlas.jpg',
    'atlas.webp ',
    'atlas.webp.',
    'a/atlas.webp',
    'a\\atlas.webp',
    'CON.webp',
    'atlas'
  ])
    refused(input(name, WEBP.simpleLossy), 'ATLAS_PAGE_BINDING_INVALID', '/page/pageName');
  // The metadata names the same page exactly.
  const request = input('atlas.webp', WEBP.simpleLossy, { text: metadata('Atlas.webp') }),
    result = createAtlasImportPlan(request);
  assert.deepEqual(
    [result.diagnostics[0].code, result.diagnostics[0].pointer],
    ['ATLAS_PAGE_BINDING_INVALID', '/meta/image']
  );
});

test('WA05 page bytes are a genuine, unshared, nonempty Uint8Array within the limit', () => {
  assert.equal(ATLAS_IMPORT_LIMITS.maxPageBytes, 16777216);
  const bytes = WEBP.simpleLossy;
  for (const value of [
    [...bytes],
    bytes.buffer,
    new DataView(bytes.buffer),
    new Uint8ClampedArray(bytes),
    new Proxy(bytes, {}),
    Buffer.from(bytes).toString('base64'),
    null,
    new Uint8Array(new SharedArrayBuffer(bytes.length)),
    new Uint8Array(new ArrayBuffer(bytes.length, { maxByteLength: bytes.length * 2 }))
  ])
    refused(input('atlas.webp', value), 'ATLAS_INPUT_INVALID', '/page/bytes');
  refused(input('atlas.webp', new Uint8Array(0)), 'ATLAS_INPUT_INVALID', '/page/bytes');
  const detached = bytes.slice();
  structuredClone(detached.buffer, { transfer: [detached.buffer] });
  refused(input('atlas.webp', detached), 'ATLAS_INPUT_INVALID', '/page/bytes');
  refused(input('atlas.webp', new Uint8Array(16777217)), 'ATLAS_LIMIT_EXCEEDED', '/page/bytes');
  // A Node Buffer is a Uint8Array, and a view is read exactly over its own range.
  assert.equal(createAtlasImportPlan(input('atlas.webp', Buffer.from(bytes))).ok, true);
  const framed = new Uint8Array(bytes.length + 7);
  framed.set(bytes, 3);
  const view = framed.subarray(3, 3 + bytes.length),
    result = createAtlasImportPlan(input('atlas.webp', view));
  assert.equal(result.value.sourceDeclarations.page.sha256, sha(bytes));
  // An accessor is refused without being called, as for every other field.
  const request = input('atlas.webp');
  let calls = 0;
  Object.defineProperty(request.page, 'bytes', { enumerable: true, get: () => (calls++, bytes) });
  refused(request, 'ATLAS_INPUT_INVALID', '/page/bytes');
  assert.equal(calls, 0);
  // A typed array whose own length is shadowed is read by its real length.
  const shadowed = bytes.slice();
  Object.defineProperty(shadowed, 'byteLength', { value: 1 });
  Object.defineProperty(shadowed, 'length', { value: 1 });
  assert.equal(
    createAtlasImportPlan(input('atlas.webp', shadowed)).value.sourceDeclarations.page.byteLength,
    bytes.length
  );
});

test('WA06 a WebP container must be complete, still and well framed', () => {
  const ok = WEBP.extendedLossless;
  assert.equal(createAtlasImportPlan(input('atlas.webp', ok)).ok, true);
  // Metadata, a colour profile and unknown chunks are skipped where decoders skip them.
  for (const bytes of [
    riff(
      vp8x(0x2c, 6, 4),
      box('ICCP', [1, 2, 3]),
      box('VP8L', LOSSLESS),
      box('EXIF', [7]),
      box('XMP ', [8, 9]),
      box('ZZZZ', [])
    ),
    riff(vp8x(0xd1, 6, 4), box('ZZZZ', [1]), box('VP8L', LOSSLESS))
  ])
    assert.equal(createAtlasImportPlan(input('atlas.webp', bytes)).ok, true);
  const truncated = ok.subarray(0, ok.length - 1),
    trailing = Uint8Array.from([...ok, 0]),
    wrongSize = ok.slice();
  wrongSize[4]++;
  const badPad = riff(box('VP8L', [...HAND_LOSSLESS, 0]));
  badPad[badPad.length - 1] = 1;
  const version = HAND_LOSSLESS.slice();
  version[4] |= 0x20;
  const interFrame = LOSSY.slice();
  interFrame[0] |= 1;
  const hidden = LOSSY.slice();
  hidden[0] &= ~0x10;
  const startCode = LOSSY.slice();
  startCode[3] = 0;
  const zeroWidth = LOSSY.slice();
  zeroWidth[6] = 0;
  zeroWidth[7] = 0;
  for (const [label, bytes] of [
    ['truncated', truncated],
    ['trailing byte', trailing],
    ['declared size', wrongSize],
    ['nonzero pad', badPad],
    ['only a header', riff()],
    ['animated flag', riff(vp8x(0x12, 6, 4), box('VP8L', LOSSLESS))],
    ['animation chunk', riff(vp8x(0x10, 6, 4), box('ANIM', [0, 0, 0, 0, 0, 0]), box('VP8L', LOSSLESS))],
    ['frame chunk', riff(vp8x(0x10, 6, 4), box('VP8L', LOSSLESS), box('ANMF', [0]))],
    ['canvas differs', riff(vp8x(0x10, 7, 4), box('VP8L', LOSSLESS))],
    ['no image', riff(vp8x(0x10, 6, 4), box('EXIF', [1]))],
    ['two images', riff(vp8x(0x10, 6, 4), box('VP8L', LOSSLESS), box('VP8L', LOSSLESS))],
    ['two headers', riff(vp8x(0x10, 6, 4), vp8x(0x10, 6, 4), box('VP8L', LOSSLESS))],
    ['short header', riff(box('VP8X', [0, 0, 0, 0, 5, 0, 0, 3, 0]), box('VP8L', LOSSLESS))],
    ['alpha after image', riff(vp8x(0x10, 6, 4), box('VP8 ', LOSSY_UNDER_ALPHA), box('ALPH', ALPHA))],
    ['alpha on lossless', riff(vp8x(0x10, 6, 4), box('ALPH', ALPHA), box('VP8L', LOSSLESS))],
    [
      'profile after alpha',
      riff(vp8x(0x30, 6, 4), box('ALPH', ALPHA), box('ICCP', [1]), box('VP8 ', LOSSY_UNDER_ALPHA))
    ],
    ['simple with more', riff(box('VP8L', HAND_LOSSLESS), box('EXIF', [1]))],
    ['unknown first', riff(box('ZZZZ', []), box('VP8L', HAND_LOSSLESS))],
    ['lossless signature', riff(box('VP8L', [0x2e, ...HAND_LOSSLESS.slice(1)]))],
    ['lossless version', riff(box('VP8L', version))],
    ['short lossless', riff(box('VP8L', [0x2f, 5, 0xc0, 0]))],
    ['inter frame', riff(box('VP8 ', interFrame))],
    ['hidden frame', riff(box('VP8 ', hidden))],
    ['start code', riff(box('VP8 ', startCode))],
    ['zero width', riff(box('VP8 ', zeroWidth))],
    ['short lossy', riff(box('VP8 ', LOSSY.slice(0, 9)))],
    ['partition past chunk', riff(box('VP8 ', LOSSY.slice(0, 20)))]
  ])
    refused(input('atlas.webp', bytes), 'ATLAS_PAGE_BINDING_INVALID', '/page/bytes', label);
});

test('WA07 a PNG container must be complete and its chunks intact', () => {
  const good = png(6, 4);
  const badCrc = good.slice();
  badCrc[29]++;
  const idat = chunk('IDAT', [...deflateSync(Buffer.alloc(25 * 4))]);
  for (const [label, bytes] of [
    ['crc', badCrc],
    ['no IEND', good.subarray(0, good.length - 12)],
    ['after IEND', Uint8Array.from([...good, 0])],
    ['signature only', good.subarray(0, 8)],
    ['IHDR not first', Uint8Array.from([...good.subarray(0, 8), ...chunk('tEXt', [65, 0, 66]), ...good.subarray(8)])],
    ['two IHDR', png(6, 4, { before: [chunk('IHDR', [...be32(6), ...be32(4), 8, 6, 0, 0, 0])] })],
    ['split IDAT', png(6, 4, { idat: [...idat, ...chunk('tEXt', [65, 0, 66]), ...chunk('IDAT', [])] })],
    ['no IDAT', png(6, 4, { idat: [] })],
    ['missing palette', png(6, 4, { colorType: 3 })],
    ['palette after data', png(6, 4, { colorType: 3, after: [chunk('PLTE', [0, 0, 0])] })],
    ['palette in grey', png(6, 4, { colorType: 0, before: [chunk('PLTE', [0, 0, 0])] })],
    ['bit depth', png(6, 4, { colorType: 6, depth: 4 })],
    ['interlace method', png(6, 4, { interlace: 2 })],
    ['unknown critical chunk', png(6, 4, { before: [chunk('ZZZZ', [1])] })],
    ['type spelling', png(6, 4, { before: [chunk('te1t', [1])] })]
  ])
    refused(input('atlas.png', bytes), 'ATLAS_PAGE_BINDING_INVALID', '/page/bytes', label);
  // Ancillary chunks are allowed before and after the data.
  assert.equal(
    createAtlasImportPlan(
      input(
        'atlas.png',
        png(6, 4, { before: [chunk('tEXt', [65, 0, 66])], after: [chunk('tIME', [7, 234, 12, 9, 0, 0, 0])] })
      )
    ).ok,
    true
  );
});

test('WA08 the bytes say the declared size, and a declared digest must be theirs', () => {
  refused(input('atlas.webp', WEBP.simpleLossy, { width: 8, height: 4 }), 'ATLAS_PAGE_BINDING_INVALID', '/page/bytes');
  refused(input('atlas.png', png(6, 5)), 'ATLAS_PAGE_BINDING_INVALID', '/page/bytes');
  const matching = input('atlas.webp', WEBP.extendedAlpha);
  matching.page.provenance.sha256 = sha(WEBP.extendedAlpha);
  assert.equal(createAtlasImportPlan(matching).ok, true);
  const other = input('atlas.webp', WEBP.extendedAlpha);
  other.page.provenance.sha256 = sha(WEBP.simpleLossy);
  refused(other, 'ATLAS_PAGE_BINDING_INVALID', '/page/provenance/sha256');
  // Without bytes a declared digest stays a declaration.
  const declared = input('atlas.png');
  declared.page.provenance.sha256 = 'a'.repeat(64);
  assert.equal(createAtlasImportPlan(declared).ok, true);
});

test('WA09 page bytes are admitted after the other caller fields and before the metadata', () => {
  const badProvenance = input('atlas.webp', new Uint8Array([1]));
  badProvenance.page.provenance.license = '';
  refused(badProvenance, 'ATLAS_INPUT_INVALID', '/page/provenance/license');
  const badSize = input('atlas.webp', new Uint8Array([1]), { width: 0 });
  refused(badSize, 'ATLAS_INPUT_INVALID', '/page/width');
  refused(input('atlas.webp', new Uint8Array([1]), { text: '{' }), 'ATLAS_PAGE_BINDING_INVALID', '/page/bytes');
  const extra = input('atlas.webp', WEBP.simpleLossy);
  extra.page.format = 'webp';
  refused(extra, 'ATLAS_INPUT_INVALID', '/page');
});

test('WA10 the plan of a WebP page holds frames as a PNG page does, and outlives changes to the bytes', () => {
  const bytes = WEBP.simpleLossless.slice(),
    result = createAtlasImportPlan(input('atlas.webp', bytes)),
    reference = createAtlasImportPlan(input('atlas.png'));
  assert.deepEqual(result.value.spriteSheetFrames, reference.value.spriteSheetFrames);
  assert.deepEqual(result.value.sequenceInput, reference.value.sequenceInput);
  const digest = result.value.sourceDeclarations.page.sha256;
  bytes.fill(0);
  assert.equal(result.value.sourceDeclarations.page.sha256, digest);
});
