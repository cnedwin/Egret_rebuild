// SPDX-License-Identifier: Apache-2.0
// Compressed pages on the shared WebGPU Host: the formats its device samples, the features a Host asks its own device
// for, and the texture, layout and bytes a page of 4 x 4 blocks is written with. Frames are captured through a public
// Engine from textures of compressed images. The GPU ports are the existing test-owned controls: they record
// descriptors, calls and bytes, and decode no block and draw no pixel. A structural device cannot stand for the native
// device that recovery needs, so a page written again after a loss is shown here by a page let go and by a later Host;
// a lost and replaced device is for a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as egret from '@egret/engine';
import { withPorts, uploads, capture, admitted, submit } from '../fixtures/gpu-shared-rendering.mjs';
import { readyUpload, finishUpload, refusal, MiB } from '../fixtures/shared-frame-upload-gpu.mjs';

const ALL = ['texture-compression-astc', 'texture-compression-bc', 'texture-compression-etc2'];
const TEXTURE_FORMATS = {
  'astc-4x4': 'astc-4x4-unorm-srgb',
  bc7: 'bc7-rgba-unorm-srgb',
  'etc2-rgba8': 'etc2-rgba8unorm-srgb'
};
const MIPMAPPED = { filter: 'linear', mipmapFilter: 'linear' };

/** Blocks that differ from byte to byte and from image to image, so a misplaced, padded or foreign row shows. */
function blocks(width, height, seed) {
  const bytes = new Uint8Array((width / 4) * (height / 4) * 16);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + (i >> 8) * 7 + seed * 53) & 255;
  return bytes;
}
const compressed = (format, width, height, seed = 1) =>
  egret.createCompressedImageData2D({ width, height, format, blocks: blocks(width, height, seed) });
function pixels(width, height, value = 200) {
  const data = new Uint8Array(4 * width * height).fill(value);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return egret.createImageData2D({ width, height, pixels: data });
}
const sameBytes = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
/** The textures a Host made to sample pages from, whatever their format: copied to and bound, never drawn to. */
const sampled = textures => textures.filter(texture => texture.descriptor.usage === 6);
/** The device of the ports with these features, or with none at all. */
function withFeatures(f, features) {
  if (features === undefined) delete f.device.features;
  else f.device.features = features;
}

let assets = 0;
/**
 * A public Engine that draws each `[source, material]` as a bitmap: of the texture given, or of a texture of the whole
 * image given. `body` is given the bitmaps, to hide and show between frames, and a function that captures a frame of
 * them.
 */
async function framed(images, body) {
  const engine = await egret.createEngine({
      host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
    }),
    scope = engine.createScope();
  try {
    const bitmaps = [];
    for (const [index, [source, material]] of images.entries()) {
      const id = 'compressed-page-' + ++assets,
        texture = egret.isTexture(source) ? source : egret.createTexture(source),
        type = egret.createAssetType(id, egret.isTexture);
      engine.assets.register(type, { load: async () => texture, dispose: value => value.dispose() });
      const lease = scope.use(await engine.assets.acquire(egret.createAssetRef(type, id), { signal: scope.signal }));
      const bitmap = scope.use(new egret.Bitmap(lease));
      if (material) bitmap.sharedMaterial = egret.createSharedMaterial2D(material);
      bitmap.x = 2 * index;
      engine.stage.addChild(bitmap);
      bitmaps.push(bitmap);
    }
    return await body({ bitmaps, capture: () => engine.captureSharedFrame({ width: 64, height: 64 }) });
  } finally {
    scope.dispose();
    await engine.dispose();
  }
}

// Break caught: list a format the device has no feature for, list in the order of the device's set, list before the
// Host can draw or after it stopped or closed, read the features again after the start, or fail on a device without a
// set of features.
test('CMP01 a Host lists the compressed formats its device samples, in a fixed order, while it can draw', async () => {
  await withPorts(async f => {
    for (const [features, formats] of [
      [undefined, []],
      [new Set(), []],
      [new Set(['texture-compression-astc']), ['astc-4x4']],
      [new Set(['texture-compression-etc2', 'texture-compression-bc']), ['bc7', 'etc2-rgba8']],
      [new Set(['timestamp-query', ...ALL.toReversed()]), ['astc-4x4', 'bc7', 'etc2-rgba8']],
      // What is not a set of features has none.
      [{ has: 'texture-compression-bc' }, []],
      [['texture-compression-bc'], []],
      ['texture-compression-bc', []]
    ]) {
      withFeatures(f, features);
      const host = f.sharedHost();
      assert.deepEqual(host.compressedPageFormats, [], 'none before the Host is ready');
      await f.ready(host);
      const listed = host.compressedPageFormats;
      assert.deepEqual(listed, formats);
      assert.ok(Object.isFrozen(listed));
      assert.equal(host.compressedPageFormats, listed, 'one list while the device is the same');
      // A device keeps the features it was made with; the Host does not read them again.
      f.device.features = new Set(ALL);
      assert.equal(host.compressedPageFormats, listed);
      await f.close(host);
      assert.deepEqual(host.compressedPageFormats, []);
      assert.ok(Object.isFrozen(host.compressedPageFormats));
    }
    withFeatures(f, new Set(ALL));
    const stopped = f.sharedHost();
    await f.ready(stopped);
    assert.equal(stopped.compressedPageFormats.length, 3);
    stopped.stop();
    assert.deepEqual(stopped.compressedPageFormats, []);
  });
});

// Break caught: make the device without asking for the features, ask for one the adapter does not offer, ask in the
// order of the adapter's set, or judge the formats by what was asked rather than by the device the browser gave.
test('CMP02 a Host that makes its device asks for each compression feature its adapter offers', async () => {
  await withPorts(async f => {
    const gpu = globalThis.navigator.gpu;
    let destroyed = 0;
    f.device.destroy = function () {
      assert.equal(this, f.device);
      destroyed++;
    };
    for (const [offered, wanted, made, formats] of [
      [
        new Set(['timestamp-query', 'texture-compression-etc2', 'texture-compression-bc', 'texture-compression-astc']),
        ALL,
        new Set(ALL),
        ['astc-4x4', 'bc7', 'etc2-rgba8']
      ],
      [new Set(['texture-compression-bc']), ['texture-compression-bc'], new Set(['texture-compression-bc']), ['bc7']],
      [new Set(), [], new Set(), []],
      // An adapter without a set of features offers none; the device is still asked for with a descriptor.
      [undefined, [], undefined, []],
      [{ has: () => 'yes' }, [], undefined, []],
      // The formats are those of the device the browser gives, whatever was asked for.
      [new Set(['texture-compression-astc']), ['texture-compression-astc'], new Set(), []]
    ]) {
      const asked = [];
      gpu.requestAdapter = function () {
        assert.equal(this, gpu);
        return Promise.resolve({
          ...(offered === undefined ? {} : { features: offered }),
          requestDevice(...args) {
            asked.push(args);
            withFeatures(f, made);
            return Promise.resolve(f.device);
          }
        });
      };
      const host = f.sharedHost({ device: { kind: 'acquire' } });
      await f.ready(host);
      assert.deepEqual(asked, [[{ requiredFeatures: wanted }]]);
      assert.deepEqual(host.compressedPageFormats, formats);
      await f.close(host);
    }
    assert.equal(destroyed, 6, 'a Host destroys each device it made');
  });
});

// Break caught: make a compressed page RGBA8, give it levels or another usage, write it in rows of texels or in rows
// padded to 256 bytes, or write bytes other than the image's blocks.
test('CMP03 a compressed page is a texture of its format, written once in rows of blocks, its bytes as they are', async () => {
  // Rows of 48, 32 and 144 bytes: a layout padded to 256 bytes a row would show.
  const pages = [compressed('astc-4x4', 12, 8, 1), compressed('bc7', 8, 20, 2), compressed('etc2-rgba8', 36, 4, 3)];
  await withPorts(async f => {
    withFeatures(f, new Set(ALL));
    await framed(
      pages.map(image => [image]),
      async ({ capture: frame }) => {
        const host = f.sharedHost();
        await f.ready(host);
        const record = capture(f, () => host.renderSharedFrame(frame()));
        admitted(record);
        const textures = sampled(record.textures),
          writes = uploads(record.events);
        assert.equal(textures.length, 3);
        assert.equal(writes.length, 3, 'one write a page');
        for (const image of pages) {
          const format = TEXTURE_FORMATS[image.format],
            texture = textures.find(value => value.descriptor.format === format);
          assert.deepEqual(texture.descriptor, {
            size: { width: image.width, height: image.height, depthOrArrayLayers: 1 },
            dimension: '2d',
            format,
            mipLevelCount: 1,
            sampleCount: 1,
            usage: 6
          });
          const [, destination, bytes, layout, size] = writes.find(row => row[1].texture === texture);
          assert.deepEqual(destination, { texture, mipLevel: 0, origin: { x: 0, y: 0, z: 0 }, aspect: 'all' });
          assert.deepEqual(layout, { offset: 0, bytesPerRow: image.bytesPerBlockRow, rowsPerImage: image.height / 4 });
          assert.equal(image.bytesPerBlockRow, (image.width / 4) * 16);
          assert.notEqual(image.bytesPerBlockRow % 256, 0);
          assert.deepEqual(size, { width: image.width, height: image.height, depthOrArrayLayers: 1 });
          assert.deepEqual(bytes, egret.copyCompressedImageData2DBlocks(image));
        }
        await record.finish();
        await host.whenIdle();
      }
    );
  });
});

// Break caught: cut a staged page between the texel rows of one row of blocks, place a later part at its row of blocks
// rather than its texel row, read a part from the wrong offset, or write more than a pump's 4 MiB at once.
test('CMP04 a staged compressed page is written in parts of whole rows of blocks, each at its own texel row', async () => {
  // 2.25 MiB of blocks each, 6,144 bytes a row of blocks: a pump of 4 MiB writes one page and part of the other.
  const pages = [compressed('bc7', 1536, 1536, 5), compressed('bc7', 1536, 1536, 6)];
  await withPorts(async f => {
    withFeatures(f, new Set(['texture-compression-bc']));
    await framed(
      pages.map(image => [image]),
      async ({ capture: frame }) => {
        const host = f.sharedHost();
        await f.ready(host);
        const from = f.calls.length,
          ticket = host.stageSharedFrame(frame());
        await readyUpload(f, ticket);
        const writes = uploads(f.calls.slice(from)),
          parts = new Map();
        for (const row of writes) {
          const texture = row[1].texture;
          parts.set(texture, [...(parts.get(texture) ?? []), row]);
        }
        assert.equal(parts.size, 2);
        assert.ok(
          [...parts.values()].some(rows => rows.length >= 2),
          'a page the pump reaches with less than its bytes left is written in parts'
        );
        const remaining = [...pages];
        for (const [texture, rows] of parts) {
          assert.equal(texture.descriptor.format, 'bc7-rgba-unorm-srgb');
          // Each part is read from the blocks of its page, at its offset.
          const whole = rows[0][2],
            index = remaining.findIndex(page => sameBytes(egret.copyCompressedImageData2DBlocks(page), whole));
          assert.ok(index >= 0, 'the blocks written are those of another page of the frame');
          remaining.splice(index, 1);
          let done = 0;
          for (const [, destination, bytes, layout, size] of rows) {
            assert.equal(destination.mipLevel, 0);
            assert.deepEqual(destination.origin, { x: 0, y: 4 * done, z: 0 });
            assert.equal(layout.bytesPerRow, 6144);
            assert.equal(layout.offset, done * 6144);
            assert.ok(layout.rowsPerImage > 0 && layout.bytesPerRow * layout.rowsPerImage <= 4 * MiB);
            assert.deepEqual(size, { width: 1536, height: 4 * layout.rowsPerImage, depthOrArrayLayers: 1 });
            assert.deepEqual(bytes, whole);
            done += layout.rowsPerImage;
          }
          assert.equal(done, 1536 / 4);
        }
        await finishUpload(f, ticket);
      }
    );
  });
});

// Break caught: admit a page in a format the device has no feature for, refuse it only after a texture was made or a
// write was queued, or refuse a frame of pages the device does sample.
test('CMP05 a page in a format the device does not sample is refused before any GPU work', async () => {
  const astc = compressed('astc-4x4', 8, 8, 1),
    bc7 = compressed('bc7', 8, 8, 2),
    etc2 = compressed('etc2-rgba8', 8, 8, 3);
  await withPorts(async f => {
    withFeatures(f, new Set(['texture-compression-bc']));
    const host = f.sharedHost();
    await f.ready(host);
    for (const images of [[astc], [etc2], [bc7, astc]])
      await framed(
        images.map(image => [image]),
        async ({ capture: frame }) => {
          const captured = frame();
          refusal(f, host, () => host.renderSharedFrame(captured), 'FRAME_PROFILE_UNSUPPORTED');
          refusal(f, host, () => host.stageSharedFrame(captured), 'FRAME_PROFILE_UNSUPPORTED');
        }
      );
    await framed([[bc7]], async ({ capture: frame }) => {
      const record = await submit(f, host, frame());
      assert.deepEqual(
        sampled(record.textures).map(texture => texture.descriptor.format),
        ['bc7-rgba-unorm-srgb']
      );
    });
    await f.close(host);
    // A device without the features samples no compressed page, and still draws pages of pixels.
    withFeatures(f, undefined);
    const bare = f.sharedHost();
    await f.ready(bare);
    for (const image of [astc, bc7, etc2])
      await framed([[image]], async ({ capture: frame }) => {
        const captured = frame();
        refusal(f, bare, () => bare.renderSharedFrame(captured), 'FRAME_PROFILE_UNSUPPORTED');
      });
    await framed([[pixels(8, 8)]], async ({ capture: frame }) => {
      const record = await submit(f, bare, frame());
      assert.deepEqual(
        sampled(record.textures).map(texture => texture.descriptor.format),
        ['rgba8unorm-srgb']
      );
    });
  });
});

// Break caught: charge a compressed page as RGBA8, four bytes a texel, against the frame's page budget, the pending
// page credit and copies, the ready pages or the page writes.
test('CMP06 a compressed page is charged the bytes of its blocks, one a texel', async () => {
  const page = compressed('astc-4x4', 64, 32, 4);
  assert.equal(page.byteLength, 2048);
  await withPorts(async f => {
    withFeatures(f, new Set(ALL));
    const host = f.sharedHost({ maxFramePageBytes: 2048 });
    await f.ready(host);
    await framed([[page]], async ({ capture: frame }) => {
      const record = capture(f, () => host.renderSharedFrame(frame()));
      admitted(record);
      const pending = host.getSharedStatus();
      assert.equal(pending.pendingCanonicalBytes, 2048);
      assert.equal(pending.resources.current.pending.pageCreditBytes, 2048);
      assert.equal(pending.resources.current.cpu.canonicalBytes, 2048);
      await record.finish();
      await host.whenIdle();
      const { current, totals } = host.getSharedStatus().resources;
      assert.deepEqual(
        [current.images.readyEntries, current.images.readyBytes, current.images.allocatedLogicalBytes],
        [1, 2048, 2048]
      );
      assert.deepEqual([totals.pageWriteCalls, totals.pageWriteBytes], [1, 2048]);
    });
    // The same area of RGBA8 pixels is four times the bytes, over the budget; so is a larger compressed page.
    for (const image of [pixels(64, 32), compressed('astc-4x4', 64, 36, 5)])
      await framed([[image]], async ({ capture: frame }) => {
        const captured = frame();
        refusal(f, host, () => host.renderSharedFrame(captured), 'FRAME_BUDGET');
      });
  });
});

// Break caught: find a page of one format in a texture of another, take a page texture back as a pooled texture of
// another kind, or write a kept page again.
test('CMP07 a compressed page and a page of pixels keep textures of their own formats, each found again', async () => {
  const block = compressed('bc7', 32, 16, 6),
    plain = pixels(16, 8);
  await withPorts(async f => {
    withFeatures(f, new Set(ALL));
    const host = f.sharedHost();
    await f.ready(host);
    await framed([[block], [plain]], async ({ bitmaps: [compressedBitmap, plainBitmap], capture: frame }) => {
      plainBitmap.visible = false;
      const first = await submit(f, host, frame());
      compressedBitmap.visible = false;
      plainBitmap.visible = true;
      const second = await submit(f, host, frame());
      assert.deepEqual(
        [...sampled(first.textures), ...sampled(second.textures)].map(texture => [
          texture.descriptor.format,
          texture.descriptor.size.width
        ]),
        [
          ['bc7-rgba-unorm-srgb', 32],
          ['rgba8unorm-srgb', 16]
        ]
      );
      assert.deepEqual(uploads(second.events)[0][3], { offset: 0, bytesPerRow: 64, rowsPerImage: 8 });
      compressedBitmap.visible = true;
      const both = await submit(f, host, frame());
      assert.equal(sampled(both.textures).length, 0, 'each page is found again in its own texture');
      assert.equal(uploads(both.events).length, 0);
      const { images } = host.getSharedStatus().resources.current;
      assert.deepEqual([images.readyEntries, images.readyBytes], [2, 512 + 512]);
    });
  });
  // Room for one page: a page of pixels takes the place of a compressed page in a texture of its own.
  await withPorts(async f => {
    withFeatures(f, new Set(ALL));
    const host = f.sharedHost({ maxReadyPageBytes: 512 });
    await f.ready(host);
    await framed([[block], [plain]], async ({ bitmaps: [compressedBitmap, plainBitmap], capture: frame }) => {
      plainBitmap.visible = false;
      const first = await submit(f, host, frame());
      const [kept] = sampled(first.textures);
      compressedBitmap.visible = false;
      plainBitmap.visible = true;
      const second = await submit(f, host, frame());
      assert.deepEqual(
        second.events.filter(row => row[0] === 'destroyTexture').map(row => row[1]),
        [kept]
      );
      assert.deepEqual(
        sampled(second.textures).map(texture => texture.descriptor.format),
        ['rgba8unorm-srgb']
      );
      assert.equal(host.getSharedStatus().resources.totals.readyCapacityEvictions, 1);
    });
  });
});

// Break caught: keep no blocks to write a page from again, write other bytes the second time, or write a page again
// while its texture is kept.
test('CMP08 a page whose texture was let go is written again from the blocks its image keeps', async () => {
  const first = compressed('etc2-rgba8', 64, 32, 7),
    second = compressed('etc2-rgba8', 64, 32, 8);
  await withPorts(async f => {
    withFeatures(f, new Set(['texture-compression-etc2']));
    // Room for one of the two pages: drawing either lets the other go.
    const host = f.sharedHost({ maxReadyPageBytes: 2048 });
    await f.ready(host);
    await framed([[first], [second]], async ({ bitmaps: [a, b], capture: frame }) => {
      const written = [];
      for (const shown of [a, b, a, a]) {
        a.visible = shown === a;
        b.visible = shown === b;
        const record = await submit(f, host, frame());
        written.push(uploads(record.events).map(row => row[2]));
      }
      const [one, two, three, four] = written;
      assert.deepEqual(one, [egret.copyCompressedImageData2DBlocks(first)]);
      assert.deepEqual(two, [egret.copyCompressedImageData2DBlocks(second)]);
      assert.deepEqual(three, one, 'written again, with the same blocks');
      assert.deepEqual(four, [], 'kept while it fits');
      assert.equal(host.getSharedStatus().resources.totals.readyCapacityEvictions, 2);
    });
    await f.close(host);
    // A later Host on the device keeps no page yet, as a Host keeps none once its device is replaced, and writes the
    // same blocks from the same image.
    const later = f.sharedHost();
    await f.ready(later);
    await framed([[first]], async ({ capture: frame }) => {
      const record = await submit(f, later, frame());
      assert.deepEqual(
        uploads(record.events).map(row => row[2]),
        [egret.copyCompressedImageData2DBlocks(first)]
      );
    });
  });
});

// Break caught: give a compressed page smaller copies it does not have, admit a mipmapped draw of one because its
// format is sampled, or refuse a mipmapped page of pixels or a compressed page drawn without smaller copies.
test('CMP09 a material that samples smaller copies is refused on a compressed page', async () => {
  await withPorts(async f => {
    withFeatures(f, new Set(ALL));
    const host = f.sharedHost();
    await f.ready(host);
    for (const format of ['astc-4x4', 'bc7', 'etc2-rgba8'])
      await framed([[compressed(format, 16, 16, 9), MIPMAPPED]], async ({ capture: frame }) => {
        const captured = frame();
        refusal(f, host, () => host.renderSharedFrame(captured), 'FRAME_PROFILE_UNSUPPORTED');
      });
    await framed(
      [
        [compressed('bc7', 16, 16, 9), { filter: 'linear' }],
        [pixels(16, 16), MIPMAPPED]
      ],
      async ({ capture: frame }) => {
        const record = await submit(f, host, frame());
        assert.deepEqual(
          sampled(record.textures)
            .map(texture => [texture.descriptor.format, texture.descriptor.mipLevelCount])
            .sort(),
          [
            ['bc7-rgba-unorm-srgb', 1],
            ['rgba8unorm-srgb', 5]
          ]
        );
      }
    );
  });
});

// Break caught: write only the part of a compressed page that a view or a crop shows, cut a page inside its blocks, or
// make a texture for each texture of one image.
test('CMP10 a view or a crop of part of a compressed page samples the whole page, written once', async () => {
  // As a KTX2 file of 10 x 7 pixels decodes: blocks for 12 x 8, and a view of the top-left 10 x 7.
  const page = compressed('astc-4x4', 12, 8, 10),
    view = egret.createTextureView(page, {
      packed: { x: 0, y: 0, width: 10, height: 7 },
      logicalWidth: 10,
      logicalHeight: 7,
      trimX: 0,
      trimY: 0,
      quarterTurn: 0
    }),
    crop = egret.createTexture(page, { x: 5, y: 3, width: 6, height: 5 });
  await withPorts(async f => {
    withFeatures(f, new Set(ALL));
    const host = f.sharedHost();
    await f.ready(host);
    await framed([[view], [crop]], async ({ capture: frame }) => {
      const record = capture(f, () => host.renderSharedFrame(frame()));
      admitted(record);
      const textures = sampled(record.textures),
        writes = uploads(record.events);
      assert.deepEqual(
        textures.map(texture => [texture.descriptor.format, texture.descriptor.size]),
        [['astc-4x4-unorm-srgb', { width: 12, height: 8, depthOrArrayLayers: 1 }]],
        'one texture of the whole page, whatever part each draw shows'
      );
      assert.equal(writes.length, 1);
      const [, destination, bytes, layout, size] = writes[0];
      assert.deepEqual(destination.origin, { x: 0, y: 0, z: 0 });
      assert.deepEqual(layout, { offset: 0, bytesPerRow: 48, rowsPerImage: 2 });
      assert.deepEqual(size, { width: 12, height: 8, depthOrArrayLayers: 1 });
      assert.deepEqual(bytes, egret.copyCompressedImageData2DBlocks(page));
      await record.finish();
      await host.whenIdle();
    });
  });
});
