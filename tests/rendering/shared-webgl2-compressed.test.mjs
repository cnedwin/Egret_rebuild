// SPDX-License-Identifier: Apache-2.0
// Compressed pages on the shared WebGL2 Host: the formats each context generation lists, the texture a page of blocks
// is given, the rows of blocks written to it, what its bytes count for, and the frames refused. Public SDK with
// controlled GL ports: they prove calls and bytes, not how a GPU decodes the blocks or what it draws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { egret, glPorts, COMPRESSED_EXTENSIONS } from '../fixtures/gl-shared-rendering.mjs';
import { createSharedWebGL2Host } from '@egret/engine/webgl2';
import { taskUploadMeter } from './shared-frame-upload-gl-fixture.mjs';

const MiB = 1024 * 1024;
const TEXTURE_2D = 3553;
const FORMATS = ['astc-4x4', 'bc7', 'etc2-rgba8'];
/** What a context is asked for as a Host starts: each compressed texture extension, then parallel compilation. */
const ASKED = [...Object.values(COMPRESSED_EXTENSIONS).map(([name]) => name), 'KHR_parallel_shader_compile'];
/** A context with every compressed texture extension, ASTC with both of its profiles. */
const all = () => ({ astc: ['hdr', 'ldr'], bptc: true, etc: true });
/** The internal format of a page's texture: UNORM codes for texelFetch, or sRGB for the texture unit to decode. */
const INTERNAL = {
  exact: { 'astc-4x4': 0x93b0, bc7: 0x8e8c, 'etc2-rgba8': 0x9278 },
  hardware: { 'astc-4x4': 0x93d0, bc7: 0x8e8d, 'etc2-rgba8': 0x9279 }
};
const COMPRESSED = new Set([...Object.values(INTERNAL.exact), ...Object.values(INTERNAL.hardware)]);
const code = name => error => error instanceof egret.EgretError && error.code === 'WEBGL2_' + name;
/** A compressed image whose blocks differ from those of another seed. */
function compressed(width, height, format, seed = 1) {
  const blocks = new Uint8Array((width / 4) * (height / 4) * 16);
  for (let i = 0; i < blocks.length; i++) blocks[i] = (i * 31 + seed * 97 + (i >> 8)) & 255;
  return egret.createCompressedImageData2D({ width, height, format, blocks });
}
const since = (f, from, name) => f.events.slice(from).filter(row => row[0] === name);
/** The compressed textures allocated since `from`: target, levels, internal format, width and height. */
const allocated = (f, from) =>
  since(f, from, 'texStorage2D')
    .filter(row => COMPRESSED.has(row[3]))
    .map(row => row.slice(1));
/** The writes of blocks since `from`, without their bytes: target, level, x, y, width, height and internal format. */
const written = (f, from) => since(f, from, 'compressedTexSubImage2D').map(row => row.slice(1, 8));
/** The bytes of those writes, as each was given. */
const bytesWritten = (f, from) => since(f, from, 'compressedTexSubImage2D').map(row => row[8]);
const joined = parts => {
  const bytes = new Uint8Array(parts.reduce((n, part) => n + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
};

/**
 * A public Engine whose stage holds a bitmap of each picture, `{ image, region?, material? }`, side by side; `frame`
 * captures it. Each texture is the whole image, or the region of it.
 */
async function scene(pictures, run) {
  const engine = await egret.createEngine({
      host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
    }),
    scope = engine.createScope();
  try {
    const nodes = [];
    for (const [index, { image, region, material }] of pictures.entries()) {
      const id = 'compressed-page-' + index,
        texture = egret.createTexture(image, region),
        type = egret.createAssetType(id, egret.isTexture);
      engine.assets.register(type, { load: async () => texture, dispose: value => value.dispose() });
      const lease = scope.use(await engine.assets.acquire(egret.createAssetRef(type, id), { signal: scope.signal }));
      const bitmap = scope.use(new egret.Bitmap(lease));
      if (material) bitmap.sharedMaterial = egret.createSharedMaterial2D(material);
      bitmap.x = 4 * index;
      engine.stage.addChild(bitmap);
      nodes.push(bitmap);
    }
    return await run({ engine, nodes, frame: () => engine.captureSharedFrame({ width: 16, height: 16 }) });
  } finally {
    scope.dispose();
    await engine.dispose();
  }
}
/** A started Host on controlled ports; closed after `run`, with every native object it made deleted. */
async function hosted(options, run, ports = glPorts({ extensions: all() })) {
  const host = createSharedWebGL2Host({ canvas: ports.canvas, ...options });
  let result;
  try {
    await host.start();
    result = await run({ f: ports, host });
  } finally {
    await host.close();
  }
  assert.equal(ports.live().length, 0);
  assert.equal(ports.listenerCount(), 0);
  return result;
}
async function render(f, host, frame) {
  const from = f.events.length;
  host.renderSharedFrame(frame);
  await host.whenIdle();
  return from;
}

// Break caught: list a format whose extension the context lacks, list them in another order, hand out a list that can
// be changed, ask getExtension more than once a name, or keep listing formats after close.
test('GL C01 a Host lists the compressed formats of its context, in a fixed order, frozen, and none unless active', async () => {
  for (const sampling of ['exact', 'hardware']) {
    const f = glPorts({ extensions: all() }),
      host = createSharedWebGL2Host({ canvas: f.canvas, sampling });
    assert.deepEqual(host.compressedPageFormats, []);
    assert.ok(Object.isFrozen(host.compressedPageFormats));
    const started = host.start();
    assert.deepEqual(host.compressedPageFormats, [], 'nothing is listed while the context is being prepared');
    await started;
    assert.deepEqual(host.compressedPageFormats, FORMATS);
    assert.ok(Object.isFrozen(host.compressedPageFormats));
    assert.equal(host.compressedPageFormats, host.compressedPageFormats, 'one list for the generation');
    assert.deepEqual(
      since(f, 0, 'getExtension').map(row => row[1]),
      ASKED,
      'each extension asked for once, by name'
    );
    assert.equal(since(f, 0, 'getSupportedProfiles').length, 1);
    host.stop();
    assert.deepEqual(host.compressedPageFormats, [], 'a stopped Host lists none');
    await host.close();
    assert.deepEqual(host.compressedPageFormats, []);
    assert.ok(Object.isFrozen(host.compressedPageFormats));
    assert.equal(f.live().length, 0);
  }
  for (const [extensions, listed] of [
    [{ bptc: true }, ['bc7']],
    [{ etc: true, astc: ['ldr'] }, ['astc-4x4', 'etc2-rgba8']],
    [{ etc: true, bptc: true }, ['bc7', 'etc2-rgba8']],
    [{}, []],
    [undefined, []]
  ])
    await hosted({}, async ({ host }) => assert.deepEqual(host.compressedPageFormats, listed), glPorts({ extensions }));
});

// Break caught: take WEBGL_compressed_texture_astc for the LDR blocks of a page when it decodes HDR only.
test('GL C02 an ASTC extension counts only with the LDR profile', async () => {
  for (const profiles of [['hdr'], []])
    await scene([{ image: compressed(8, 8, 'astc-4x4') }], ({ frame }) =>
      hosted(
        {},
        async ({ f, host }) => {
          assert.deepEqual(host.compressedPageFormats, ['etc2-rgba8']);
          assert.equal(since(f, 0, 'getSupportedProfiles').length, 1, 'its profiles are asked for');
          const from = f.events.length;
          assert.throws(() => host.renderSharedFrame(frame()), code('FRAME_PROFILE_UNSUPPORTED'));
          assert.deepEqual(allocated(f, from), []);
          assert.deepEqual(written(f, from), []);
        },
        glPorts({ extensions: { astc: profiles, etc: true } })
      )
    );
});

// Break caught: store blocks as RGBA8, pick the sRGB format for texelFetch or UNORM for the texture unit, give the
// texture more than one level, write a cropped part of the page, convert the blocks or write them with texSubImage2D.
test('GL C03 a page of blocks is stored in the internal format of its sampling and written whole, as given', async () => {
  for (const sampling of ['exact', 'hardware'])
    for (const [seed, format] of FORMATS.entries()) {
      const image = compressed(16, 8, format, seed);
      // The texture is a region of the page: the page is written whole all the same.
      await scene([{ image, region: { x: 4, y: 0, width: 8, height: 8 } }], ({ frame }) =>
        hosted({ sampling }, async ({ f, host }) => {
          const internal = INTERNAL[sampling][format],
            from = await render(f, host, frame());
          assert.deepEqual(allocated(f, from), [[TEXTURE_2D, 1, internal, 16, 8]]);
          assert.deepEqual(written(f, from), [[TEXTURE_2D, 0, 0, 0, 16, 8, internal]]);
          assert.deepEqual(bytesWritten(f, from), [egret.copyCompressedImageData2DBlocks(image)]);
          assert.deepEqual(since(f, from, 'texSubImage2D'), [], 'no page of pixels');
          // One level: sampled without smaller copies.
          const storage = f.events.findIndex(
            (row, index) => index >= from && COMPRESSED.has(row[3]) && row[0] === 'texStorage2D'
          );
          const parameters = f.events.slice(storage + 1, storage + 7).filter(row => row[0] === 'texParameteri');
          assert.deepEqual(
            parameters.map(row => [row[2], row[3]]),
            [
              [f.gl.TEXTURE_MIN_FILTER, f.gl.NEAREST],
              [f.gl.TEXTURE_MAG_FILTER, f.gl.NEAREST],
              [f.gl.TEXTURE_WRAP_S, f.gl.CLAMP_TO_EDGE],
              [f.gl.TEXTURE_WRAP_T, f.gl.CLAMP_TO_EDGE],
              [f.gl.TEXTURE_BASE_LEVEL, 0],
              [f.gl.TEXTURE_MAX_LEVEL, 0]
            ]
          );
          // The blocks are copied once, as they are: no premultiplied conversion, nothing four bytes a pixel.
          const cpu = host.getSharedStatus().resources.highWater.cpu;
          assert.equal(cpu.scratchBytes, 0);
          assert.equal(cpu.canonicalBytes, image.byteLength);
          // The page is kept: a second frame writes nothing.
          const again = await render(f, host, frame());
          assert.deepEqual(written(f, again), []);
        })
      );
    }
});

// Break caught: write a page of blocks and a page of pixels alike, or count the blocks four bytes a pixel.
test('GL C04 a frame of a compressed page and a page of pixels writes each in its own way', async () => {
  const blocks = compressed(16, 16, 'bc7'),
    pixels = egret.createImageData2D({ width: 4, height: 4, pixels: new Uint8Array(64).fill(200) });
  await scene([{ image: blocks }, { image: pixels }], ({ frame }) =>
    hosted({}, async ({ f, host }) => {
      const from = await render(f, host, frame());
      assert.deepEqual(allocated(f, from), [[TEXTURE_2D, 1, INTERNAL.exact.bc7, 16, 16]]);
      assert.deepEqual(written(f, from), [[TEXTURE_2D, 0, 0, 0, 16, 16, INTERNAL.exact.bc7]]);
      assert.deepEqual(
        since(f, from, 'texSubImage2D').map(row => row.slice(1, 9)),
        [[TEXTURE_2D, 0, 0, 0, 4, 4, f.gl.RGBA, f.gl.UNSIGNED_BYTE]]
      );
      const { totals, current } = host.getSharedStatus().resources;
      assert.equal(totals.pageWriteCalls, 2);
      assert.equal(totals.pageWriteBytes, blocks.byteLength + pixels.byteLength);
      assert.equal(current.images.readyBytes, blocks.byteLength + pixels.byteLength);
      assert.equal(current.images.readyEntries, 2);
    })
  );
});

// Break caught: write a page larger than one task allows in one call, split it inside a row of blocks, or write past
// the bytes a task may carry.
test('GL C05 a staged frame writes its pages in whole rows of blocks, at most 4 MiB a task', async () => {
  const first = compressed(2048, 1536, 'bc7', 1),
    second = compressed(2048, 1024, 'bc7', 2);
  await scene([{ image: first }, { image: second }], ({ frame }) =>
    hosted({}, async ({ f, host }) => {
      const captured = frame(),
        meter = taskUploadMeter(f);
      try {
        const ticket = host.stageSharedFrame(captured);
        await ticket.ready;
        await meter.finish();
        assert.ok(meter.groups.every(group => group.bytes > 0 && group.bytes <= 4 * MiB));
        const writes = meter.groups.map(group =>
          group.rows.filter(row => row.name === 'compressedTexSubImage2D').map(row => row.args)
        );
        // The first page fills three of the four MiB, the first 512 rows of the second the last; the task after
        // that writes the other 512.
        assert.deepEqual(
          writes.filter(group => group.length).map(group => group.map(args => args.slice(0, 7))),
          [
            [
              [TEXTURE_2D, 0, 0, 0, 2048, 1536, INTERNAL.exact.bc7],
              [TEXTURE_2D, 0, 0, 0, 2048, 512, INTERNAL.exact.bc7]
            ],
            [[TEXTURE_2D, 0, 0, 512, 2048, 512, INTERNAL.exact.bc7]]
          ]
        );
        const [[whole, top], [bottom]] = writes.filter(group => group.length);
        assert.deepEqual(whole[7], egret.copyCompressedImageData2DBlocks(first));
        assert.deepEqual(joined([top[7], bottom[7]]), egret.copyCompressedImageData2DBlocks(second));
        await ticket.submit().completed;
        assert.equal(host.getSharedStatus().resources.totals.pageWriteBytes, 5 * MiB);
      } finally {
        await meter.finish();
      }
    })
  );
  // Drawn at once, a page of the greatest size is one write of 4 MiB.
  const largest = compressed(2048, 2048, 'etc2-rgba8', 3);
  await scene([{ image: largest }], ({ frame }) =>
    hosted({}, async ({ f, host }) => {
      const from = await render(f, host, frame());
      assert.deepEqual(written(f, from), [[TEXTURE_2D, 0, 0, 0, 2048, 2048, INTERNAL.exact['etc2-rgba8']]]);
      assert.equal(bytesWritten(f, from)[0].byteLength, 4 * MiB);
    })
  );
});

// Break caught: let a frame through with blocks the context cannot sample, or allocate their texture before refusing.
test('GL C06 a frame with a page of a format the context lacks is refused as an unsupported profile', async () => {
  const bc7 = compressed(8, 8, 'bc7'),
    etc = compressed(8, 8, 'etc2-rgba8', 2);
  for (const extensions of [{ astc: ['ldr'], etc: true }, {}, undefined])
    await scene([{ image: bc7 }, { image: etc }], ({ nodes, frame }) =>
      hosted(
        {},
        async ({ f, host }) => {
          const from = f.events.length;
          assert.throws(() => host.renderSharedFrame(frame()), code('FRAME_PROFILE_UNSUPPORTED'));
          assert.deepEqual(allocated(f, from), []);
          assert.deepEqual(written(f, from), []);
          assert.equal(host.getStatus().state, 'active', 'the frame is refused, not the Host');
          nodes[0].visible = false;
          if (extensions?.etc) {
            // Without the page it cannot sample, the frame is drawn.
            const next = await render(f, host, frame());
            assert.deepEqual(written(f, next), [[TEXTURE_2D, 0, 0, 0, 8, 8, INTERNAL.exact['etc2-rgba8']]]);
          } else assert.throws(() => host.renderSharedFrame(frame()), code('FRAME_PROFILE_UNSUPPORTED'));
        },
        glPorts({ extensions })
      )
    );
});

// Break caught: give a compressed page smaller copies it does not have, or refuse it with the nearest or linear filter.
test('GL C07 a material that asks for smaller copies of a compressed page is refused', async () => {
  const image = compressed(16, 16, 'astc-4x4');
  await scene([{ image, material: { filter: 'linear', mipmapFilter: 'linear' } }], ({ nodes, frame }) =>
    hosted({}, async ({ f, host }) => {
      const from = f.events.length;
      assert.throws(() => host.renderSharedFrame(frame()), code('FRAME_PROFILE_UNSUPPORTED'));
      assert.deepEqual(allocated(f, from), []);
      nodes[0].sharedMaterial = egret.createSharedMaterial2D({ filter: 'linear' });
      const next = await render(f, host, frame());
      assert.deepEqual(allocated(f, next), [[TEXTURE_2D, 1, INTERNAL.exact['astc-4x4'], 16, 16]]);
    })
  );
});

// Break caught: count a page of blocks four bytes a pixel against the frame or ready limits, or in its texture's bytes.
test('GL C08 the page limits and the allocated bytes count the bytes of the blocks', async () => {
  const image = compressed(64, 64, 'bc7'),
    other = compressed(64, 64, 'bc7', 2);
  assert.equal(image.byteLength, 4096);
  await scene([{ image }, { image: other }], async ({ nodes, frame }) => {
    nodes[1].visible = false;
    await hosted({ maxFramePageBytes: 4095 }, async ({ f, host }) => {
      const from = f.events.length;
      assert.throws(() => host.renderSharedFrame(frame()), code('FRAME_BUDGET'));
      assert.deepEqual(allocated(f, from), []);
    });
    await hosted({ maxFramePageBytes: 4096, maxReadyPageBytes: 4096 }, async ({ f, host }) => {
      const from = await render(f, host, frame());
      assert.deepEqual(written(f, from), [[TEXTURE_2D, 0, 0, 0, 64, 64, INTERNAL.exact.bc7]]);
      let resources = host.getSharedStatus().resources;
      assert.deepEqual(
        [resources.current.images.readyBytes, resources.current.images.readyEntries],
        [4096, 1],
        'kept within a ready limit of its own bytes'
      );
      assert.equal(resources.current.images.allocatedLogicalBytes, 4096);
      assert.deepEqual([resources.totals.pageWriteCalls, resources.totals.pageWriteBytes], [1, 4096]);
      // Kept, it is not written again.
      assert.deepEqual(written(f, await render(f, host, frame())), []);
      // Another page of the same bytes takes its place.
      nodes[0].visible = false;
      nodes[1].visible = true;
      await render(f, host, frame());
      resources = host.getSharedStatus().resources;
      assert.equal(resources.totals.readyCapacityEvictions, 1);
      assert.deepEqual(
        [resources.current.images.readyBytes, resources.current.images.allocatedLogicalBytes],
        [4096, 4096]
      );
      assert.equal(resources.highWater.images.allocatedLogicalBytes, 4096, 'the one before is deleted first');
    });
  });
});

// Break caught: keep the formats or a page of an old context, ask a restored context nothing, or keep listing a format
// the restored context lacks.
test('GL C09 a restored context is asked for its formats again and given the kept blocks again', async () => {
  const image = compressed(16, 16, 'bc7'),
    etc = compressed(8, 8, 'etc2-rgba8', 2),
    extensions = all(),
    f = glPorts({ extensions }),
    lookup = f.gl.getExtension;
  let reads = 0;
  Object.defineProperty(f.gl, 'getExtension', {
    configurable: true,
    get() {
      reads++;
      return lookup;
    }
  });
  await scene([{ image }, { image: etc }], ({ nodes, frame }) =>
    hosted(
      {},
      async ({ host }) => {
        assert.equal(reads, 1, 'getExtension is read once a generation');
        nodes[1].visible = false;
        let from = await render(f, host, frame());
        assert.deepEqual(bytesWritten(f, from), [egret.copyCompressedImageData2DBlocks(image)]);
        const lose = async () => {
          f.lose();
          assert.deepEqual(host.compressedPageFormats, [], 'a lost Host lists none');
          const ready = host.whenReady();
          from = f.events.length;
          f.restore();
          await ready;
        };
        await lose();
        assert.equal(reads, 2);
        assert.deepEqual(
          since(f, from, 'getExtension').map(row => row[1]),
          ASKED
        );
        assert.deepEqual(host.compressedPageFormats, FORMATS);
        // The page of the old context is gone: its blocks are written again, from the image the frame holds.
        from = await render(f, host, frame());
        assert.deepEqual(allocated(f, from), [[TEXTURE_2D, 1, INTERNAL.exact.bc7, 16, 16]]);
        assert.deepEqual(bytesWritten(f, from), [egret.copyCompressedImageData2DBlocks(image)]);
        // A context restored without BC7 lists it no more, and a frame of BC7 blocks is refused.
        extensions.bptc = false;
        await lose();
        assert.equal(reads, 3);
        assert.deepEqual(host.compressedPageFormats, ['astc-4x4', 'etc2-rgba8']);
        assert.throws(() => host.renderSharedFrame(frame()), code('FRAME_PROFILE_UNSUPPORTED'));
        nodes[0].visible = false;
        nodes[1].visible = true;
        from = await render(f, host, frame());
        assert.deepEqual(written(f, from), [[TEXTURE_2D, 0, 0, 0, 8, 8, INTERNAL.exact['etc2-rgba8']]]);
      },
      f
    )
  );
});
