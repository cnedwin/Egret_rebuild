// SPDX-License-Identifier: Apache-2.0
// The KTX2 images of a resource manifest in the browser entry, from a project that the content build makes of original
// synthetic pictures. Without a transcoder the loader is refused when it is made. With one, each file is fetched and
// checked by the manifest's byte source, then transcoded by the reviewed Basis Universal transcoder, which this test
// loads itself, for the formats given and under the byte source's two decode permits; atlases and sequences take the
// pictures as pages. A local HTTP server gives the files to the real fetch of Node. The page stand-in only lets the
// loader's PNG provider start: it decodes no PNG.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import * as egret from '@egret/engine';
import { createManifestContentLoader } from '@egret/engine/web/resources';
import { createBasisTranscoder2D } from '@egret/engine/web/ktx2';
import { admitResourceManifest, buildResourceManifest } from '@egret/contracts/resources';
import { createProjectStore } from '@egret/project';
import { buildContentProject } from '../../tools/content/build.mjs';
import { loadKtx2Codec } from '../../tools/content/ktx2.mjs';
import { description, entry } from '../fixtures/resource-manifest.mjs';
import { host } from '../helpers/engine.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));

// The reviewed release of the transcoder, compared with the digests that tools/content/ktx2.mjs checks.
const basisFolder = new URL('../../third-party/basis-universal-2.50/', import.meta.url);
const reviewed = {
  'basis_transcoder.js': '720dd9bd09c7cada6d87f1b7b70cec713df04da88cd641ac3212559353834dc8',
  'basis_transcoder.wasm': 'a0f65d4a30ecb3269d01ead7d0a3477d2b0208146d083625a90623f473f6c139'
};
function release(name) {
  const bytes = fs.readFileSync(fileURLToPath(new URL(name, basisFolder)));
  assert.equal(sha(bytes), reviewed[name], name);
  return bytes;
}
let module;
/** The official transcoder module, as `await BASIS()` gives it to a page: one for the file, initialized when used. */
function basis() {
  module ??= (async () => {
    const file = fileURLToPath(new URL('basis_transcoder.js', basisFolder)),
      parameters = ['exports', 'require', 'module', '__filename', '__dirname'],
      body = vm.compileFunction(release('basis_transcoder.js').toString('utf8'), parameters, { filename: file }),
      holder = { exports: {} };
    body.call(holder.exports, holder.exports, createRequire(file), holder, file, path.dirname(file));
    return holder.exports({ wasmBinary: release('basis_transcoder.wasm'), print() {}, printErr() {} });
  })();
  return module;
}

const provenance = {
  origin: 'first-party synthetic fixture',
  license: 'Apache-2.0',
  notice: 'Original authored pixels and synthetic metadata; not an exporter qualification.'
};
const png = (width, height, pixels) =>
  PNG.sync.write({ width, height, data: Buffer.from(pixels) }, { colorType: 6, inputColorType: 6, bitDepth: 8 });
function gradient(width, height) {
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) pixels.set([x * 8, y * 15, 128, x < 3 ? 0 : 200], (y * width + x) * 4);
  return pixels;
}
const frame = (name, x, width) => ({
  name,
  x,
  y: 0,
  width,
  height: 4,
  layout: { sourceWidth: width, sourceHeight: 4, trimX: 0, trimY: 0, packedRotation: 0 }
});
const asepriteFrame = (filename, x, duration) => ({
  filename,
  frame: { x, y: 0, w: 1, h: 1 },
  rotated: false,
  trimmed: false,
  spriteSourceSize: { x: 0, y: 0, w: 1, h: 1 },
  sourceSize: { w: 1, h: 1 },
  duration
});
/**
 * Three KTX2 pictures, none a whole number of 4 x 4 blocks: a 30 x 17 one, a 14 x 4 page of three frames (`edge` ends
 * on the page's own right edge) and the 2 x 1 strip of an Aseprite atlas and its sequence; and the first as a PNG too.
 */
function sources() {
  return {
    hero: png(30, 17, gradient(30, 17)),
    sheet: png(14, 4, gradient(14, 4)),
    strip: png(2, 1, [255, 0, 0, 255, 0, 255, 0, 255]),
    pages: Buffer.from(
      JSON.stringify({
        format: 'egret.atlas-pages-source/1',
        pages: [{ name: 'sheet', frames: [frame('aligned', 0, 4), frame('offset', 5, 4), frame('edge', 12, 2)] }]
      })
    ),
    atlas: Buffer.from(
      JSON.stringify({
        frames: [asepriteFrame('red', 0, 125), asepriteFrame('green', 1, 250)],
        meta: {
          app: 'https://www.aseprite.org/',
          version: '1.3.18.6',
          image: 'strip.png',
          format: 'RGBA8888',
          size: { w: 2, h: 1 },
          scale: '1'
        }
      })
    )
  };
}
const recipe = (resourceId, sourceFileId, id, artifactFormatVersion, dependencies = [], settings = {}) => ({
  resourceId,
  sourceFileId,
  importer: { id, version: '1.0.0' },
  settings,
  artifactFormatVersion,
  dependencies,
  provenance
});
const ktx2 = (resourceId, sourceFileId) => recipe(resourceId, sourceFileId, 'egret.ktx2-uastc', 'ktx2-uastc/1');
const recipes = () => ({
  format: 'egret.content-build-recipe/1',
  targetProfile: 'web-shared/1',
  recipes: [
    ktx2('e_hero', 'f_hero'),
    recipe('e_plain', 'f_hero', 'egret.png', 'png/1'),
    ktx2('e_sheet', 'f_sheet'),
    recipe('e_pages', 'f_pages', 'egret.atlas-pages', 'egret.atlas-pages/1', ['e_sheet']),
    ktx2('e_strip', 'f_strip'),
    recipe('e_atlas', 'f_atlas', 'egret.aseprite-atlas', 'egret.atlas/1', ['e_strip'], { pageName: 'strip.png' }),
    recipe('e_sequence', 'f_atlas', 'egret.sequence', 'egret.sequence/1', ['e_atlas'])
  ]
});
function snapshotOf(files) {
  return {
    projectSchemaVersion: '1.0',
    projectId: 'p_ktx2_manifest',
    revision: 0,
    name: 'Synthetic KTX2 manifest loading',
    versions: { engineVersion: '0.0.0', resourceFormatVersion: '1.0', toolProtocolVersion: '1.0' },
    roots: [],
    entities: [],
    files: Object.entries(files).map(([name, bytes]) => ({
      id: 'f_' + name,
      path: 'sources/' + name + (bytes[0] === 137 ? '.png' : '.json'),
      role: 'source',
      mediaType: bytes[0] === 137 ? 'image/png' : 'application/json',
      sha256: sha(bytes),
      byteLength: bytes.length
    })),
    retiredEntityIds: [],
    retiredFileIds: []
  };
}

let owner, built;
after(() => {
  if (owner !== undefined) fs.rmSync(owner, { recursive: true, force: true });
});
/** The project, built once for the file: its folder, the admitted manifest it adopts and each entry's file. */
function project() {
  built ??= (async () => {
    await loadKtx2Codec();
    // The content build takes canonical folders only, and a temporary folder may be reached through a link.
    owner = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-ktx2-manifest-')));
    for (const dir of ['sources', 'build', 'cache']) fs.mkdirSync(path.join(owner, dir));
    const files = sources(),
      snapshot = snapshotOf(files);
    for (const file of snapshot.files) fs.writeFileSync(path.join(owner, file.path), files[file.id.slice(2)]);
    const result = await buildContentProject({
      projectStore: createProjectStore(snapshot).value,
      projectRoot: owner,
      recipe: recipes(),
      cacheRoot: path.join(owner, 'cache'),
      outputRoot: path.join(owner, 'build'),
      selectorId: 'e_generation',
      transactionId: 't_manifest'
    });
    assert.equal(result.status, 'adopted');
    const admission = admitResourceManifest(JSON.parse(fs.readFileSync(path.join(owner, result.manifestPath), 'utf8')));
    assert.equal(admission.ok, true, JSON.stringify(admission.diagnostics));
    const manifest = admission.value;
    return { manifest, files: Object.fromEntries(manifest.entries.map(row => [row.id, row.artifact.path])) };
  })();
  return built;
}

/** A manifest of one PNG image, and no KTX2 one. */
function pngManifest() {
  const row = entry('e_page');
  row.resourceKind = 'image';
  row.importer = { id: 'egret.png', version: '1.0.0' };
  row.artifactFormatVersion = 'png/1';
  row.source = { ...row.source, id: 'f_png', path: 'source/page.png' };
  row.artifact = { ...row.artifact, id: 'f_e_page', path: 'assets/e_page', mediaType: 'image/png' };
  const result = buildResourceManifest(description([row]));
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  return result.value;
}

/** Serves the built files to the real fetch of Node, with any bytes the test changes, and records each path asked. */
async function serve(t, changed = {}) {
  const asked = [];
  const server = createServer((request, response) => {
    const name = new URL(request.url, 'http://127.0.0.1').pathname.slice(1);
    asked.push(name);
    let body;
    try {
      body = changed[name] ?? (name.startsWith('build/blobs/') ? fs.readFileSync(path.join(owner, name)) : undefined);
    } catch {
      body = undefined;
    }
    if (body === undefined) response.statusCode = 404;
    response.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  return { baseUrl: 'http://127.0.0.1:' + server.address().port + '/', asked };
}
function stand(t, globals) {
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
}
/** What the loader's PNG provider takes of the page when it is made. This page decodes no PNG. */
function pngPage(t) {
  const document = { createElement: () => ({}) };
  stand(t, {
    document,
    window: { document, createImageBitmap: () => Promise.reject(new Error('the stand-in page decodes no PNG')) },
    ImageBitmap: class {
      close() {}
    }
  });
}
async function engineOf(t) {
  const engine = await egret.createEngine({ host: host().adapter });
  t.after(() => engine.dispose());
  return engine;
}
/**
 * The reviewed transcoder, lent to a loader. It records the target of each request and counts its closes; while it
 * is held, each request waits until the test lets it go on.
 */
async function lend({ held = false } = {}) {
  const real = createBasisTranscoder2D(await basis()),
    targets = [],
    waiting = [];
  let holding = held,
    closes = 0;
  return {
    transcoder: {
      async transcode(request, signal) {
        targets.push(request.target);
        if (holding) await new Promise(resolve => waiting.push(resolve));
        return real.transcode(request, signal);
      },
      close() {
        closes++;
      }
    },
    targets,
    waiting: () => waiting.length,
    hold(value) {
      holding = value;
      if (!value) for (const resolve of waiting.splice(0)) resolve();
    },
    closes: () => closes
  };
}
/** Waits, a turn of the event loop at a time, until `ready` holds. */
async function until(ready, message) {
  for (let turn = 0; turn < 400; turn++) {
    if (ready()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail(message);
}
const turns = async count => {
  for (let turn = 0; turn < count; turn++) await new Promise(resolve => setTimeout(resolve, 1));
};
const codes = error => {
  const found = [];
  for (let at = error; at !== undefined && at !== null; at = at.cause) found.push(at.code);
  return found;
};
const empty = {
  jobs: 0,
  encodedCreditBytes: 0,
  ownedEncodedBytes: 0,
  blobLogicalBytes: 0,
  activeDecodes: 0,
  bitmapLogicalBytes: 0,
  rasterLogicalBytes: 0,
  readbackCpuBytes: 0,
  materializedCpuBytes: 0,
  quarantinedJobs: 0,
  unknownNativeObjects: 0
};

// Break caught: a manifest with KTX2 images is taken without a transcoder and fails at its first picture, or a loader
// for PNG images alone asks for one.
test('MK01 a manifest with KTX2 images is refused without a transcoder when its loader is made', async t => {
  const { manifest } = await project();
  pngPage(t);
  const engine = await engineOf(t),
    served = await serve(t),
    lent = await lend(),
    baseUrl = served.baseUrl;
  assert.throws(() => createManifestContentLoader(engine, manifest, { baseUrl }), {
    code: 'CONTENT_KTX2_TRANSCODER_REQUIRED'
  });
  // An option of another shape is refused as the loader's other options are, or as a KTX2 option.
  const option = { transcoder: lent.transcoder, formats: [] };
  for (const [options, code] of [
    [{ baseUrl, ktx2: undefined }, 'WEB_RESOURCE_OPTIONS_INVALID'],
    [
      Object.defineProperty({ baseUrl }, 'ktx2', { enumerable: true, get: () => option }),
      'WEB_RESOURCE_OPTIONS_INVALID'
    ],
    [{ baseUrl, ktx2: option, extra: true }, 'WEB_RESOURCE_OPTIONS_INVALID'],
    [{ baseUrl, ktx2: {} }, 'KTX2_INVALID'],
    [{ baseUrl, ktx2: { transcoder: {}, formats: [] } }, 'KTX2_INVALID'],
    [{ baseUrl, ktx2: { transcoder: lent.transcoder, formats: 'bc7' } }, 'KTX2_INVALID']
  ])
    assert.throws(() => createManifestContentLoader(engine, manifest, options), { code });
  assert.deepEqual(served.asked, []);
  // A manifest of PNG images needs no transcoder, and its loader reports no KTX2 work.
  const pngs = createManifestContentLoader(engine, pngManifest(), { baseUrl });
  assert.deepEqual(plain(pngs.getStatus().ktx2), { current: empty, highWater: empty, saturated: false });
  await pngs.close();
  // With one, the loader is made; it reads nothing until a group is loaded, and never closes what it was lent.
  const loader = createManifestContentLoader(engine, manifest, { baseUrl, ktx2: option });
  assert.deepEqual(plain(loader.getStatus().ktx2.highWater), empty);
  await loader.close();
  assert.deepEqual([served.asked, lent.targets, lent.closes()], [[], [], 0]);
});

// Break caught: a KTX2 image is decoded for a format the Host does not sample, at the size of its blocks rather than
// its own, fetched twice, or refused as the page of an atlas or a sequence.
test('MK02 KTX2 images are transcoded for the formats given, at their own size, and atlases and sequences take them', async t => {
  const { manifest, files } = await project();
  pngPage(t);
  const engine = await engineOf(t),
    served = await serve(t),
    lent = await lend();
  let read = 0;
  const loader = createManifestContentLoader(engine, manifest, {
    baseUrl: served.baseUrl,
    ktx2: {
      transcoder: lent.transcoder,
      formats: () => {
        read++;
        return ['astc-4x4'];
      }
    }
  });
  t.after(() => loader.close());
  const scope = engine.createScope(),
    group = loader.load(scope, ['e_hero', 'e_pages', 'e_sequence']);
  await group.ready;
  // One transcode for each KTX2 image, for the formats of that moment; each file is fetched once.
  assert.deepEqual(lent.targets, ['astc-4x4', 'astc-4x4', 'astc-4x4']);
  assert.equal(read, 3);
  assert.deepEqual(
    served.asked.toSorted(),
    ['e_hero', 'e_pages', 'e_sheet', 'e_atlas', 'e_strip', 'e_sequence'].map(id => files[id]).toSorted()
  );
  // The texture is the picture, at the top left of the blocks that cover it.
  const hero = group.getImage('e_hero').value,
    blocks = hero.compressedImageData;
  assert.deepEqual([hero.width, hero.height, plain(hero.sourceRect)], [30, 17, { x: 0, y: 0, width: 30, height: 17 }]);
  assert.deepEqual([blocks.format, blocks.width, blocks.height, blocks.byteLength], ['astc-4x4', 32, 20, 640]);
  assert.throws(() => hero.imageData, { code: 'TEXTURE_IMAGE_COMPRESSED' });
  // The 14 x 4 page is 16 x 4 in blocks; its frames, the one on its right edge included, are its own.
  assert.deepEqual(group.getAtlasPages('e_pages'), ['sheet']);
  const sheet = group.getAtlasPage('e_pages', 'sheet');
  assert.deepEqual([sheet.atlasWidth, sheet.atlasHeight], [14, 4]);
  for (const [name, x, width] of [
    ['aligned', 0, 4],
    ['offset', 5, 4],
    ['edge', 12, 2]
  ]) {
    const bitmap = scope.use(sheet.createBitmap(name));
    assert.deepEqual(plain(bitmap.sourceRect), { x, y: 0, width, height: 4 }, name);
    assert.deepEqual([bitmap.width, bitmap.height], [width, 4], name);
  }
  // The 2 x 1 strip is one 4 x 4 block; its sequence plays.
  const strip = group.getImage('e_strip').value;
  assert.deepEqual(
    [strip.width, strip.height, strip.compressedImageData.width, strip.compressedImageData.height],
    [2, 1, 4, 4]
  );
  const bitmap = scope.use(group.getAtlas('e_atlas').createBitmap('red'));
  engine.stage.addChild(bitmap);
  const playback = engine.createSequencePlayback(scope, bitmap, group.getSequence('e_sequence'), { mode: 'once' });
  engine.advanceTime(0);
  playback.start();
  engine.advanceTime(0.125);
  assert.equal(playback.lastSample.frameIndex, 1);
  assert.deepEqual(plain(bitmap.sourceRect), { x: 1, y: 0, width: 1, height: 1 });
  // Each run has ended; the PNG provider was asked for nothing. The group's end disposes the textures.
  const status = loader.getStatus();
  assert.deepEqual([status.ktx2.current.jobs, status.ktx2.highWater.jobs > 0], [0, true]);
  assert.ok(status.ktx2.highWater.activeDecodes >= 1 && status.ktx2.highWater.activeDecodes <= 2);
  assert.ok(status.ktx2.highWater.materializedCpuBytes >= 640);
  assert.deepEqual(plain(status.provider.highWater), empty);
  scope.dispose();
  assert.deepEqual([hero.isDisposed, strip.isDisposed], [true, true]);
  await loader.close();
  assert.equal(lent.closes(), 0);
});

// Break caught: a Host with no compressed format gets blocks, pictures decoded to pixels lose their size or colour, or
// a PNG image of the manifest is sent to the transcoder.
test('MK03 with no formats, KTX2 images are decoded to RGBA pixels at their own size', async t => {
  const { manifest } = await project();
  pngPage(t);
  const engine = await engineOf(t),
    served = await serve(t),
    lent = await lend();
  const loader = createManifestContentLoader(engine, manifest, {
    baseUrl: served.baseUrl,
    ktx2: { transcoder: lent.transcoder, formats: [] }
  });
  t.after(() => loader.close());
  const scope = engine.createScope(),
    group = loader.load(scope, ['e_hero', 'e_atlas']);
  await group.ready;
  assert.deepEqual(lent.targets, ['rgba8', 'rgba8']);
  const hero = group.getImage('e_hero').value;
  assert.equal(hero.compressedImageData, null);
  assert.deepEqual([hero.imageData.width, hero.imageData.height, hero.width, hero.height], [30, 17, 30, 17]);
  // The encoder keeps the 2 x 1 strip exactly: its two opaque pixels come back as they were authored.
  const strip = group.getImage('e_strip').value.imageData;
  assert.deepEqual([...egret.copyImageData2DPixels(strip)], [255, 0, 0, 255, 0, 255, 0, 255]);
  const green = scope.use(group.getAtlas('e_atlas').createBitmap('green'));
  assert.deepEqual(plain(green.sourceRect), { x: 1, y: 0, width: 1, height: 1 });
  scope.dispose();
  // The PNG image of the same manifest goes to the PNG provider, which this page cannot serve; the transcoder is not
  // asked.
  const pngs = loader.load(engine.createScope(), ['e_plain']);
  await assert.rejects(pngs.ready);
  assert.deepEqual([loader.getStatus().provider.highWater.jobs, lent.targets.length], [1, 2]);
  await loader.close();
  assert.equal(lent.closes(), 0);
});

// Break caught: a KTX2 file whose bytes or length differ from the manifest's reaches the transcoder.
test('MK04 the byte source checks each KTX2 file before the transcoder sees it', async t => {
  const { manifest, files } = await project();
  pngPage(t);
  const original = fs.readFileSync(path.join(owner, files.e_hero)),
    changed = Buffer.from(original);
  changed[changed.length - 1] ^= 1;
  const engine = await engineOf(t),
    short = fs.readFileSync(path.join(owner, files.e_sheet)).subarray(0, 200),
    served = await serve(t, { [files.e_hero]: changed, [files.e_sheet]: short }),
    lent = await lend();
  const loader = createManifestContentLoader(engine, manifest, {
    baseUrl: served.baseUrl,
    ktx2: { transcoder: lent.transcoder, formats: ['bc7'] }
  });
  t.after(() => loader.close());
  const failing = loader.load(engine.createScope(), ['e_hero']),
    cut = loader.load(engine.createScope(), ['e_pages']);
  const integrity = await failing.ready.then(
    () => assert.fail('a changed file was taken'),
    error => error
  );
  assert.ok(codes(integrity).includes('WEB_RESOURCE_INTEGRITY_MISMATCH'), codes(integrity).join(' > '));
  const length = await cut.ready.then(
    () => assert.fail('a file cut short was taken'),
    error => error
  );
  assert.ok(codes(length).includes('WEB_RESOURCE_LENGTH_MISMATCH'), codes(length).join(' > '));
  assert.deepEqual(lent.targets, []);
  assert.equal(loader.getStatus().ktx2.current.jobs, 0);
});

test('MK04a an ETC2 and BC7 device loads the BC7 page irrespective of feature enumeration order', async t => {
  const { manifest } = await project();
  pngPage(t);
  const engine = await engineOf(t),
    served = await serve(t),
    lent = await lend();
  const loader = createManifestContentLoader(engine, manifest, {
    baseUrl: served.baseUrl,
    ktx2: { transcoder: lent.transcoder, formats: ['etc2-rgba8', 'bc7'] }
  });
  t.after(() => loader.close());
  const group = loader.load(engine.createScope(), ['e_hero']);
  await group.ready;
  const blocks = group.getImage('e_hero').value.compressedImageData;
  assert.deepEqual(lent.targets, ['bc7']);
  assert.deepEqual([blocks.format, blocks.width, blocks.height, blocks.byteLength], ['bc7', 32, 20, 640]);
});

// Break caught: KTX2 images are transcoded all at once, outside the permits that the byte source gives its decodes.
test('MK05 KTX2 images are transcoded two at a time, under the decode permits of the byte source', async t => {
  const { manifest } = await project();
  pngPage(t);
  const engine = await engineOf(t),
    served = await serve(t),
    lent = await lend({ held: true });
  const loader = createManifestContentLoader(engine, manifest, {
    baseUrl: served.baseUrl,
    ktx2: { transcoder: lent.transcoder, formats: ['etc2-rgba8'] }
  });
  t.after(() => loader.close());
  const group = loader.load(engine.createScope(), ['e_hero', 'e_pages', 'e_atlas']);
  await until(() => lent.waiting() === 2, 'two transcodes start');
  await until(() => loader.getStatus().source.current.queuedDecode === 1, 'the third picture waits for a permit');
  await turns(10);
  const status = loader.getStatus();
  assert.deepEqual(
    [lent.targets.length, status.ktx2.current.activeDecodes, status.source.current.activeDecode],
    [2, 2, 2]
  );
  lent.hold(false);
  await group.ready;
  assert.deepEqual(lent.targets, ['etc2-rgba8', 'etc2-rgba8', 'etc2-rgba8']);
  assert.equal(loader.getStatus().ktx2.highWater.activeDecodes, 2);
  group.dispose();
});

// Break caught: a picture whose group ended while it was transcoded becomes a texture, or the loader closes before a
// transcode it started has answered.
test('MK06 a picture cancelled while it is transcoded takes no texture, and closing waits for its transcode', async t => {
  const { manifest } = await project();
  pngPage(t);
  const engine = await engineOf(t),
    served = await serve(t),
    lent = await lend({ held: true });
  const loader = createManifestContentLoader(engine, manifest, {
    baseUrl: served.baseUrl,
    ktx2: { transcoder: lent.transcoder, formats: ['astc-4x4'] }
  });
  const scope = engine.createScope(),
    group = loader.load(scope, ['e_hero']);
  void group.ready.catch(() => {});
  await until(() => lent.waiting() === 1, 'the picture is transcoded');
  scope.dispose();
  lent.hold(false);
  await until(() => loader.getStatus().ktx2.current.jobs === 0, 'the cancelled picture ends');
  assert.equal(loader.getStatus().ktx2.highWater.materializedCpuBytes, 0);
  // Closed while a picture is transcoded: the close ends when the transcode has answered, and no texture is made.
  lent.hold(true);
  const later = loader.load(engine.createScope(), ['e_hero']);
  void later.ready.catch(() => {});
  await until(() => lent.waiting() === 1, 'the second picture is transcoded');
  let closed = false;
  const closing = loader.close().then(() => {
    closed = true;
  });
  await turns(10);
  assert.equal(closed, false);
  lent.hold(false);
  await closing;
  await assert.rejects(later.ready);
  assert.deepEqual(
    [loader.getStatus().ktx2.current.jobs, loader.getStatus().ktx2.highWater.materializedCpuBytes, lent.closes()],
    [0, 0, 0]
  );
});
