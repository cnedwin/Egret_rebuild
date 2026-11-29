// SPDX-License-Identifier: Apache-2.0
// Original synthetic Aseprite-shaped metadata; PNG samples and scanlines are literal first-party fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { crc32, deflateSync } from 'node:zlib';
import { evaluateResourceBuildKeys } from '@egret/contracts/resources';
const url = new URL('../../tools/content/importers.mjs', import.meta.url),
  api = existsSync(url) ? await import(url.href) : {};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const producer = () => {
  assert.equal(typeof api.getContentProducer, 'function', 'actual finite producer identity is absent');
  return api.getContentProducer();
};
const build = (...args) => {
  assert.equal(typeof api.buildContentResource, 'function', 'finite content importer is absent');
  return api.buildContentResource(...args);
};
const word = value => {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
};
function chunk(type, payload = Buffer.alloc(0)) {
  const body = Buffer.concat([Buffer.from(type), payload]);
  return Buffer.concat([word(payload.length), body, word(crc32(body))]);
}
const rgba = [19, 37, 73, 0, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 128];
function png(color = 6) {
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', Buffer.concat([word(2), word(2), Buffer.from([8, color, 0, 0, 0])])),
    chunk(
      'IDAT',
      deflateSync(
        Buffer.from(
          color === 6
            ? [0, ...rgba.slice(0, 8), 0, ...rgba.slice(8)]
            : [0, 19, 37, 73, 255, 0, 0, 0, 0, 255, 0, 0, 0, 255]
        )
      )
    ),
    chunk('IEND')
  ]);
}
function metadata() {
  return {
    frames: [
      {
        filename: 'idle',
        frame: { x: 0, y: 0, w: 2, h: 1 },
        rotated: false,
        trimmed: true,
        spriteSourceSize: { x: 1, y: 2, w: 2, h: 1 },
        sourceSize: { w: 4, h: 4 },
        duration: 125
      },
      {
        filename: 'walk',
        frame: { x: 0, y: 1, w: 2, h: 1 },
        rotated: false,
        trimmed: true,
        spriteSourceSize: { x: 1, y: 2, w: 2, h: 1 },
        sourceSize: { w: 4, h: 4 },
        duration: 250
      }
    ],
    meta: {
      app: 'https://www.aseprite.org/',
      version: '1.3.18.6',
      image: 'page.png',
      format: 'RGBA8888',
      size: { w: 2, h: 2 },
      scale: '1'
    }
  };
}
const provenance = {
  origin: 'first-party synthetic fixture',
  license: 'Apache-2.0',
  notice: 'Synthetic metadata, not a verified Aseprite export.'
};
const format = { image: 'png/1', atlas: 'egret.atlas/1', sequence: 'egret.sequence/1' };
function entries(bytes = png(), text = Buffer.from(JSON.stringify(metadata())), mutate = () => {}) {
  const source = (id, path, mediaType, data) => ({
    id,
    path,
    role: 'source',
    mediaType,
    sha256: sha(data),
    byteLength: data.length
  });
  const settings = kind => ({
    recipeSchemaVersion: 1,
    options: kind === 'atlas' ? { pageName: 'page.png' } : {},
    producer: producer(),
    outputFormatVersion: format[kind],
    referenceFormatVersion: kind === 'image' ? 'rgba8/1' : 'none'
  });
  const list = [
    {
      id: 'e_page',
      resourceKind: 'image',
      source: source('f_page', 'source/page.png', 'image/png', bytes),
      importer: { id: 'egret.png', version: '1.0.0' },
      settings: settings('image'),
      artifactFormatVersion: format.image,
      targetProfile: 'web-shared/1',
      dependencies: [],
      provenance
    },
    {
      id: 'e_atlas',
      resourceKind: 'atlas',
      source: source('f_json', 'source/atlas.json', 'application/json', text),
      importer: { id: 'egret.aseprite-atlas', version: '1.0.0' },
      settings: settings('atlas'),
      artifactFormatVersion: format.atlas,
      targetProfile: 'web-shared/1',
      dependencies: ['e_page'],
      provenance
    },
    {
      id: 'e_sequence',
      resourceKind: 'sequence',
      source: source('f_json', 'source/atlas.json', 'application/json', text),
      importer: { id: 'egret.sequence', version: '1.0.0' },
      settings: settings('sequence'),
      artifactFormatVersion: format.sequence,
      targetProfile: 'web-shared/1',
      dependencies: ['e_atlas'],
      provenance
    }
  ];
  const raw = JSON.parse(JSON.stringify(list));
  mutate(raw);
  const result = evaluateResourceBuildKeys({
    format: 'egret.resource-build-plan/1',
    projectId: 'p_fixture',
    targetProfile: 'web-shared/1',
    versions: { engineVersion: '0.0.0', resourceFormatVersion: '1.0', toolProtocolVersion: '1.0' },
    entries: raw
  });
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  return Object.fromEntries(result.value.entries.map(e => [e.resourceKind, e]));
}
const dependency = (entry, result) => ({ entry, outputs: result.outputs });
function built(text = Buffer.from(JSON.stringify(metadata())), mutate) {
  const bytes = png(),
    e = entries(bytes, text, mutate),
    image = build(e.image, bytes, []),
    atlas = build(e.atlas, text, [dependency(e.image, image)]);
  return { bytes, text, e, image, atlas };
}
function refused(run, code = 'CONTENT_IMPORT_INPUT') {
  assert.throws(run, error => {
    assert.ok(error instanceof Error);
    assert.equal(error.code, code);
    return true;
  });
}
// Break caught: caller declarations substitute for the actual pinned runtime/package producer.
test('producer identity comes from actual pinned Node and installed public pngjs package', () => {
  const p = producer(),
    require = createRequire(import.meta.url);
  assert.deepEqual(p, {
    nodeVersion: process.versions.node,
    pngjsVersion: JSON.parse(readFileSync(require.resolve('pngjs/package.json'), 'utf8')).version,
    zlibVersion: process.versions.zlib
  });
  assert.equal(p.nodeVersion, '26.7.0');
  assert.equal(p.pngjsVersion, '7.0.0');
  assert.ok(Object.isFrozen(p));
  assert.deepEqual(Object.keys(api).sort(), ['buildContentResource', 'getContentProducer']);
});
// Break caught: distribution bytes are reencoded, transparent RGB is lost or work charges one inflate.
test('RGB and RGBA produce copied original PNG and independent literal RGBA with two-pass work', () => {
  for (const color of [2, 6]) {
    const bytes = png(color),
      e = entries(bytes),
      result = build(e.image, bytes, []);
    assert.deepEqual(
      result.outputs.map(o => [o.name, o.mediaType]),
      [
        ['primary', 'image/png'],
        ['rgba', 'application/octet-stream']
      ]
    );
    assert.deepEqual([...result.outputs[0].bytes], [...bytes]);
    assert.deepEqual(
      [...result.outputs[1].bytes],
      color === 6 ? rgba : [19, 37, 73, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]
    );
    assert.equal(result.scanlineBytes, color === 6 ? 36 : 28);
    result.outputs[0].bytes[0] = 0;
    result.outputs[1].bytes[0] = 0;
    assert.equal(bytes[0], 137);
    assert.equal(build(e.image, bytes, []).outputs[1].bytes[0], 19);
  }
});
// Break caught: atlas and sequence copy project identities or lose trim geometry and literal duration.
test('atlas planner and dependent sequence emit canonical intrinsic artifacts with trim and durations', () => {
  const f = built(),
    sequence = build(f.e.sequence, f.text, [dependency(f.e.atlas, f.atlas)]),
    atlas = JSON.parse(Buffer.from(f.atlas.outputs[0].bytes).toString()),
    seq = JSON.parse(Buffer.from(sequence.outputs[0].bytes).toString());
  assert.deepEqual(Object.keys(atlas), ['format', 'frames', 'height', 'pageDependency', 'sequenceInput', 'width']);
  assert.equal(atlas.format, 'egret.atlas/1');
  assert.equal(atlas.pageDependency, 0);
  assert.equal(atlas.width, 2);
  assert.equal(atlas.height, 2);
  assert.deepEqual(atlas.frames[0], {
    name: 'idle',
    x: 0,
    y: 0,
    width: 2,
    height: 1,
    layout: { sourceWidth: 4, sourceHeight: 4, trimX: 1, trimY: 2, packedRotation: 0 }
  });
  assert.deepEqual(
    atlas.sequenceInput.frames.map(v => v.durationSeconds),
    [0.125, 0.25]
  );
  assert.deepEqual(seq, { format: 'egret.sequence/1', atlasDependency: 0, sequenceInput: atlas.sequenceInput });
  assert.equal(f.atlas.scanlineBytes, 0);
  assert.equal(sequence.scanlineBytes, 0);
  assert.equal(
    Buffer.from(sequence.outputs[0].bytes).toString(),
    '{' +
      '"atlasDependency":0,"format":"egret.sequence/1","sequenceInput":{"atlasHeight":2,"atlasWidth":2,"frames":[{"durationSeconds":0.125,"height":1,"layout":{"packedRotation":0,"sourceHeight":4,"sourceWidth":4,"trimX":1,"trimY":2},"width":2,"x":0,"y":0},{"durationSeconds":0.25,"height":1,"layout":{"packedRotation":0,"sourceHeight":4,"sourceWidth":4,"trimX":1,"trimY":2},"width":2,"x":0,"y":1}]}}'
  );
  assert.ok(!Buffer.from(f.atlas.outputs[0].bytes).toString().includes('source/'));
  assert.ok(!Buffer.from(f.atlas.outputs[0].bytes).toString().includes('first-party'));
});
// Break caught: owning IDs or source paths enter intrinsic output bytes.
test('intrinsic artifacts remain identical when owning IDs and source paths relocate', () => {
  const a = built(),
    b = built(a.text, list => {
      list[0].id = 'e_elsepage';
      list[1].id = 'e_elseatlas';
      list[2].id = 'e_elseseq';
      list[1].dependencies = ['e_elsepage'];
      list[2].dependencies = ['e_elseatlas'];
      for (const item of list) {
        item.source.id = item.resourceKind === 'image' ? 'f_elsepng' : 'f_elsejson';
        item.source.path = item.resourceKind === 'image' ? 'elsewhere/renamed.png' : 'elsewhere/data.json';
      }
    });
  assert.deepEqual(a.image.outputs, b.image.outputs);
  assert.deepEqual(a.atlas.outputs, b.atlas.outputs);
  assert.deepEqual(
    build(a.e.sequence, a.text, [dependency(a.e.atlas, a.atlas)]).outputs,
    build(b.e.sequence, b.text, [dependency(b.e.atlas, b.atlas)]).outputs
  );
});
// Break caught: unregistered profile/options/format or claimed producer bypasses the finite mapping.
test('importers reject invalid declarations, options and actual producer mismatches', () => {
  const bytes = png();
  for (const mutate of [
    a => (a[0].importer.version = '2.0.0'),
    a => (a[0].importer.id = 'egret.plugin'),
    a => (a[0].resourceKind = 'unknown'),
    a => (a[0].artifactFormatVersion = 'png/2'),
    a => (a[0].settings.options = { mips: true }),
    a => (a[0].settings.extra = true),
    a => (a[0].settings.recipeSchemaVersion = 2),
    a => (a[0].settings.referenceFormatVersion = 'rgba8/2'),
    a => (a[0].settings.producer.zlibVersion = 'claimed-other'),
    a => (a[0].settings.producer.pngjsVersion = '0')
  ]) {
    const e = entries(bytes, undefined, mutate);
    refused(() => build(e.unknown ?? e.image, bytes, []));
  }
  refused(() => build(entries().image, bytes, [{}]));
});
// Break caught: a page is still held to the earlier 1,048,576-pixel area.
test('the image importer admits a 2048 x 2048 page and charges its exact two-pass work', () => {
  const scanlines = 2048 * (1 + 4 * 2048);
  const bytes = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', Buffer.concat([word(2048), word(2048), Buffer.from([8, 6, 0, 0, 0])])),
    chunk('IDAT', deflateSync(Buffer.alloc(scanlines))),
    chunk('IEND')
  ]);
  const result = build(entries(bytes).image, bytes, []);
  // Both inflations of the scanlines are charged: the preflight and the decode.
  assert.equal(result.scanlineBytes, 2 * scanlines);
  assert.equal(result.outputs[1].bytes.length, 16777216);
  assert.deepEqual([...result.outputs[0].bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
});
// Break caught: work or output budget is checked only after a malformed compressed payload is decoded.
test('safe IHDR reserves work and output before decoding and enforces finite numeric budgets', () => {
  const bytes = png(),
    e = entries(bytes);
  const damaged = Buffer.from(bytes);
  damaged[damaged.length - 13] ^= 1;
  refused(() => build(e.image, damaged, [], { remainingScanlineBytes: 35 }), 'CONTENT_IMPORT_LIMIT');
  refused(() => build(e.image, damaged, [], { remainingOutputBytes: bytes.length + 15 }), 'CONTENT_IMPORT_LIMIT');
  for (const value of [-1, -0, NaN, Infinity, 0.1, Number.MAX_SAFE_INTEGER, 268435457])
    refused(() => build(e.image, bytes, [], { remainingScanlineBytes: value }), 'CONTENT_IMPORT_LIMIT');
  refused(() => build(e.image, bytes, [], { remainingOutputBytes: 536870913 }), 'CONTENT_IMPORT_LIMIT');
  assert.equal(
    build(e.image, bytes, [], { remainingScanlineBytes: 268435456, remainingOutputBytes: 536870912 }).scanlineBytes,
    36
  );
  const oversized = Buffer.from(bytes);
  oversized.writeUInt32BE(4097, 16);
  refused(() => build(e.image, oversized, []), 'CONTENT_IMPORT_LIMIT');
  for (const [width, height] of [
    [2049, 2048],
    [4096, 1025]
  ]) {
    const area = Buffer.from(bytes);
    area.writeUInt32BE(width, 16);
    area.writeUInt32BE(height, 20);
    refused(() => build(e.image, area, []), 'CONTENT_IMPORT_LIMIT');
  }
  refused(() => build(e.image, Buffer.alloc(8388609), []), 'CONTENT_IMPORT_LIMIT');
  assert.equal(
    build(e.image, bytes, [], { remainingScanlineBytes: 36, remainingOutputBytes: bytes.length + 16 }).scanlineBytes,
    36
  );
});
// Break caught: planner refusal diagnostics are erased or synthetic incompatible metadata becomes an atlas.
test('atlas preserves planner diagnostics for rotation, page binding and provenance refusals', () => {
  const bytes = png();
  for (const mutate of [
    m => (m.frames[0].rotated = true),
    m => (m.meta.image = 'other.png'),
    m => (m.frames[0].duration = 0)
  ]) {
    const m = metadata();
    mutate(m);
    const text = Buffer.from(JSON.stringify(m)),
      e = entries(bytes, text),
      image = build(e.image, bytes, []);
    assert.throws(
      () => build(e.atlas, text, [dependency(e.image, image)]),
      error => {
        assert.equal(error.code, 'CONTENT_IMPORT_PROFILE');
        assert.equal(error.cause.ok, false);
        assert.equal(error.cause.diagnostics.length, 1);
        return true;
      }
    );
  }
  const text = Buffer.from(JSON.stringify(metadata())),
    e = entries(bytes, text, list => {
      delete list[1].provenance.notice;
    });
  const image = build(e.image, bytes, []);
  refused(() => build(e.atlas, text, [dependency(e.image, image)]), 'CONTENT_IMPORT_PROFILE');
  const good = entries();
  refused(
    () => build(good.atlas, Buffer.from([255]), [dependency(good.image, build(good.image, bytes, []))]),
    'CONTENT_IMPORT_PROFILE'
  );
});
// Break caught: wrong dependency kind/order, unknown outputs or malformed cached metadata gets compiled.
test('dependency records require exact kind, ordinal, output roles and normalized artifact structure', () => {
  const f = built();
  for (const deps of [
    [],
    [dependency(f.e.atlas, f.atlas)],
    [dependency(f.e.image, f.image), dependency(f.e.image, f.image)],
    [{ entry: f.e.image, outputs: [{ ...f.image.outputs[0], name: 'unknown' }] }]
  ])
    refused(() => build(f.e.atlas, f.text, deps));
  refused(() => build(f.e.sequence, f.text, [dependency(f.e.image, f.image)]));
  const bad = structuredClone(JSON.parse(Buffer.from(f.atlas.outputs[0].bytes).toString()));
  bad.frames[0].x = 3;
  const broken = {
    outputs: [{ name: 'primary', mediaType: 'application/json', bytes: Buffer.from(JSON.stringify(bad)) }]
  };
  refused(() => build(f.e.sequence, f.text, [dependency(f.e.atlas, broken)]), 'CONTENT_IMPORT_PROFILE');
  const mismatched = entries(f.bytes, f.text, list => {
    list[1].source.sha256 = '0'.repeat(64);
    list[2].source.sha256 = '0'.repeat(64);
  });
  refused(() => build(mismatched.sequence, f.text, [dependency(f.e.atlas, f.atlas)]));
});
// Break caught: metadata output ignores the remaining aggregate output budget.
test('atlas and sequence enforce output budgets on canonical bytes', () => {
  const f = built();
  refused(
    () =>
      build(f.e.atlas, f.text, [dependency(f.e.image, f.image)], {
        remainingOutputBytes: f.atlas.outputs[0].bytes.length - 1
      }),
    'CONTENT_IMPORT_LIMIT'
  );
  const s = build(f.e.sequence, f.text, [dependency(f.e.atlas, f.atlas)]);
  refused(
    () =>
      build(f.e.sequence, f.text, [dependency(f.e.atlas, f.atlas)], {
        remainingOutputBytes: s.outputs[0].bytes.length - 1
      }),
    'CONTENT_IMPORT_LIMIT'
  );
});

// Break caught: sequence compilation forgets its source byte cap because it avoids a second metadata parse.
test('sequence refuses oversized metadata without reparsing source text', () => {
  const f = built();
  refused(() => build(f.e.sequence, Buffer.alloc(4194305), [dependency(f.e.atlas, f.atlas)]), 'CONTENT_IMPORT_LIMIT');
  assert.deepEqual(
    build(f.e.sequence, Buffer.from([255]), [dependency(f.e.atlas, f.atlas)]).outputs,
    build(f.e.sequence, f.text, [dependency(f.e.atlas, f.atlas)]).outputs
  );
});
// Break caught: ASCII high-bit masking treats a non-IHDR dependency chunk as a safe dimensions header.
test('atlas dependency dimensions require exact IHDR chunk bytes', () => {
  const f = built(),
    primary = new Uint8Array(f.image.outputs[0].bytes);
  primary[12] |= 128;
  const image = { outputs: [{ ...f.image.outputs[0], bytes: primary }, f.image.outputs[1]] };
  refused(() => build(f.e.atlas, f.text, [dependency(f.e.image, image)]));
});
