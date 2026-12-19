// SPDX-License-Identifier: Apache-2.0
// KTX2 images in the content build, from original synthetic PNG pictures and metadata: the importer, the project's
// recipe profile, the manifest entries, the build keys and the receipt's report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import { createProjectStore, parseProjectSnapshot } from '@egret/project';
import { describeContentRecipes, bindContentArtifacts } from '@egret/project/resources';
import { evaluateResourceBuildKeys } from '@egret/contracts/resources';
import { buildContentProject } from '../../tools/content/build.mjs';
import { buildContentResource, getContentProducer } from '../../tools/content/importers.mjs';
import { KTX2_ENCODER_OPTIONS, encodeKtx2Page, loadKtx2Codec, readKtx2PageInfo } from '../../tools/content/ktx2.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const get = result => {
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  return result.value;
};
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
let seed = 3;
function noise(width, height) {
  const pixels = new Uint8Array(width * height * 4);
  for (let at = 0; at < pixels.length; at++)
    pixels[at] = at % 4 === 3 ? 255 : (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24;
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
/** The fixture's source files: KTX2 pictures, one also built as PNG, and two atlases over KTX2 pages. */
function sourceFiles() {
  return {
    hero: png(30, 17, gradient(30, 17)),
    noise: png(32, 32, noise(32, 32)),
    sheet: png(14, 4, gradient(14, 4)),
    strip: png(2, 1, [255, 0, 0, 255, 0, 255, 0, 255]),
    // On a 14 x 4 page: `edge` ends on the page's own right edge; `offset` starts inside a block.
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
function recipes() {
  return {
    format: 'egret.content-build-recipe/1',
    targetProfile: 'web-shared/1',
    recipes: [
      ktx2('e_hero', 'f_hero'),
      recipe('e_plain', 'f_hero', 'egret.png', 'png/1'),
      ktx2('e_noise', 'f_noise'),
      ktx2('e_sheet', 'f_sheet'),
      recipe('e_pages', 'f_pages', 'egret.atlas-pages', 'egret.atlas-pages/1', ['e_sheet']),
      ktx2('e_strip', 'f_strip'),
      recipe('e_atlas', 'f_atlas', 'egret.aseprite-atlas', 'egret.atlas/1', ['e_strip'], { pageName: 'strip.png' }),
      recipe('e_sequence', 'f_atlas', 'egret.sequence', 'egret.sequence/1', ['e_atlas'])
    ]
  };
}
function snapshotOf(sources) {
  return {
    projectSchemaVersion: '1.0',
    projectId: 'p_ktx2',
    revision: 0,
    name: 'Synthetic KTX2 content build',
    versions: { engineVersion: '0.0.0', resourceFormatVersion: '1.0', toolProtocolVersion: '1.0' },
    roots: [],
    entities: [],
    files: Object.entries(sources).map(([name, bytes]) => ({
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
/** The fixture's plan entries with their keys, by resource ID, as the content build makes them. */
function entries(sources = sourceFiles(), document = recipes()) {
  const snapshot = get(parseProjectSnapshot(JSON.stringify(snapshotOf(sources))));
  const plan = get(describeContentRecipes(snapshot, document, getContentProducer()));
  return Object.fromEntries(get(evaluateResourceBuildKeys(plan)).entries.map(entry => [entry.id, entry]));
}
function project(t, document = recipes()) {
  // The content build takes canonical folders only, and a temporary folder may be reached through a link.
  const owner = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'egret-ktx2-build-')));
  t.after(() => rmSync(owner, { recursive: true, force: true }));
  for (const dir of ['sources', 'build', 'cache']) mkdirSync(path.join(owner, dir));
  const sources = sourceFiles(),
    snapshot = snapshotOf(sources);
  for (const file of snapshot.files) writeFileSync(path.join(owner, file.path), sources[file.id.slice(2)]);
  const options = transactionId => ({
    projectStore: get(createProjectStore(snapshot)),
    projectRoot: owner,
    recipe: document,
    cacheRoot: path.join(owner, 'cache'),
    outputRoot: path.join(owner, 'build'),
    selectorId: 'e_generation',
    transactionId
  });
  return { owner, sources, snapshot, document, options };
}
const named = (outputs, name) => outputs.find(output => output.name === name);
// Plans and manifests are made of objects without a prototype; their JSON is what is compared.
const plain = value => JSON.parse(JSON.stringify(value));

// Break caught: a KTX2 entry built before the encoder is there, with no word of what to do.
test('KB01 a KTX2 entry is refused until the codec is loaded, and then encodes its PNG source', async () => {
  const sources = sourceFiles(),
    plan = entries(sources);
  assert.throws(() => buildContentResource(plan.e_hero, sources.hero, []), {
    code: 'CONTENT_IMPORT_KTX2',
    message: /await loadKtx2Codec\(\)/
  });
  await loadKtx2Codec();
  const result = buildContentResource(plan.e_hero, sources.hero, []),
    straight = PNG.sync.read(sources.hero).data;
  assert.deepEqual(
    result.outputs.map(output => [output.name, output.mediaType]),
    [
      ['primary', 'image/ktx2'],
      ['rgba', 'application/octet-stream']
    ]
  );
  // The reference is the source's straight pixels, as for a PNG entry; the file is the page encoded.
  assert.deepEqual(named(result.outputs, 'rgba').bytes, new Uint8Array(straight));
  const file = named(result.outputs, 'primary').bytes;
  assert.deepEqual(readKtx2PageInfo(file), { width: 30, height: 17, hasAlpha: true });
  assert.deepEqual(file, (await encodeKtx2Page({ width: 30, height: 17, pixels: new Uint8Array(straight) })).bytes);
  // Decoding the PNG twice is charged, as for a PNG entry; the encoded file counts against the output budget.
  assert.equal(result.scanlineBytes, 2 * 17 * (1 + 30 * 4));
  assert.throws(
    () =>
      buildContentResource(plan.e_hero, sources.hero, [], { remainingOutputBytes: straight.length + file.length - 1 }),
    { code: 'CONTENT_IMPORT_LIMIT' }
  );
  assert.equal(
    buildContentResource(plan.e_hero, sources.hero, [], { remainingOutputBytes: straight.length + file.length }).outputs
      .length,
    2
  );
});

// Break caught: the importer builds with an encoder other than the one the entry's options and build key name.
test('KB02 the importer builds only with the encoder that the entry names', async () => {
  await loadKtx2Codec();
  const sources = sourceFiles(),
    plan = entries(sources);
  assert.deepEqual(plain(plan.e_hero.settings.options), { ...KTX2_ENCODER_OPTIONS });
  for (const options of [
    { ...KTX2_ENCODER_OPTIONS, zstdLevel: 3 },
    { ...KTX2_ENCODER_OPTIONS, encoderWasmSha256: 'f'.repeat(64) },
    { ...KTX2_ENCODER_OPTIONS, extra: true },
    {}
  ]) {
    const entry = structuredClone(plan.e_hero);
    entry.settings.options = options;
    assert.throws(() => buildContentResource(entry, sources.hero, []), { code: 'CONTENT_IMPORT_INPUT' });
  }
});

// Break caught: an atlas reads a KTX2 page's size as a PNG's, or a Spine atlas takes a page it cannot use.
test('KB03 atlases over a KTX2 page take its size from the file; a Spine atlas keeps PNG pages', async () => {
  await loadKtx2Codec();
  const sources = sourceFiles(),
    plan = entries(sources),
    strip = buildContentResource(plan.e_strip, sources.strip, []),
    sheet = buildContentResource(plan.e_sheet, sources.sheet, []);
  const atlas = JSON.parse(
    Buffer.from(
      buildContentResource(plan.e_atlas, sources.atlas, [{ entry: plan.e_strip, outputs: strip.outputs }]).outputs[0]
        .bytes
    )
  );
  assert.deepEqual([atlas.width, atlas.height, atlas.frames.map(f => f.name)], [2, 1, ['red', 'green']]);
  const pages = JSON.parse(
    Buffer.from(
      buildContentResource(plan.e_pages, sources.pages, [{ entry: plan.e_sheet, outputs: sheet.outputs }]).outputs[0]
        .bytes
    )
  );
  assert.deepEqual([pages.pages[0].width, pages.pages[0].height], [14, 4]);
  // The KTX2 bytes are what an atlas page is checked against: a PNG media type on them is refused.
  const relabelled = strip.outputs.map(output =>
    output.name === 'primary' ? { ...output, mediaType: 'image/png' } : output
  );
  assert.throws(
    () => buildContentResource(plan.e_atlas, sources.atlas, [{ entry: plan.e_strip, outputs: relabelled }]),
    {
      code: 'CONTENT_IMPORT_INPUT'
    }
  );
  // A Spine atlas names PNG pages only.
  const spine = {
    ...recipes(),
    recipes: [
      ktx2('e_strip', 'f_strip'),
      recipe('e_spine', 'f_atlas', 'egret.spine-atlas', 'spine-atlas/4.3-1', ['e_strip'], {
        coreVersion: '4.3.13',
        pageNames: ['strip.png']
      })
    ]
  };
  const snapshot = get(parseProjectSnapshot(JSON.stringify(snapshotOf(sources))));
  const refused = describeContentRecipes(snapshot, spine, getContentProducer());
  assert.equal(refused.ok, false);
  assert.match(refused.diagnostics[0].message, /PNG image dependency/);
});

// Break caught: a project admits a KTX2 recipe of another encoder, or spells the one it admits two ways.
test('KB04 a recipe selects KTX2 with {} and the plan records the one reviewed encoder', () => {
  const sources = sourceFiles(),
    snapshot = get(parseProjectSnapshot(JSON.stringify(snapshotOf(sources)))),
    producer = getContentProducer();
  const plan = get(describeContentRecipes(snapshot, recipes(), producer)),
    hero = plan.entries.find(entry => entry.id === 'e_hero');
  assert.deepEqual(plain(hero.settings), {
    recipeSchemaVersion: 1,
    options: { ...KTX2_ENCODER_OPTIONS },
    producer: { ...producer },
    outputFormatVersion: 'ktx2-uastc/1',
    referenceFormatVersion: 'rgba8/1'
  });
  assert.equal(hero.resourceKind, 'image');
  // Spelled out, the same encoder makes the same plan.
  const spelled = recipes();
  spelled.recipes[0].settings = { ...KTX2_ENCODER_OPTIONS };
  assert.deepEqual(get(describeContentRecipes(snapshot, spelled, producer)), plan);
  for (const settings of [
    { ...KTX2_ENCODER_OPTIONS, uastcQuality: 75 },
    { ...KTX2_ENCODER_OPTIONS, basisUniversalVersion: '2.60' },
    { basisUniversalVersion: '2.50' },
    { pageName: 'hero.png' }
  ]) {
    const other = recipes();
    other.recipes[0].settings = settings;
    assert.equal(describeContentRecipes(snapshot, other, producer).ok, false, JSON.stringify(settings));
  }
  // Another artifact format for the importer is refused.
  const format = recipes();
  format.recipes[0].artifactFormatVersion = 'png/1';
  assert.equal(describeContentRecipes(snapshot, format, producer).ok, false);
});

// Break caught: adding KTX2, or its encoder identity, changes the build key of an existing PNG entry.
test('KB05 PNG, atlas and sequence build keys are those of the base, with or without KTX2 entries', () => {
  const file = (id, filePath, mediaType, digest, byteLength) => ({
    id,
    path: filePath,
    role: 'source',
    mediaType,
    sha256: digest,
    byteLength
  });
  const snapshot = get(
    parseProjectSnapshot(
      JSON.stringify({
        projectSchemaVersion: '1.0',
        projectId: 'p_content',
        revision: 0,
        name: 'Content',
        versions: { engineVersion: '0.0.0', resourceFormatVersion: '1.0', toolProtocolVersion: '1.0' },
        roots: [],
        entities: [],
        files: [
          file('f_png', 'source/page.png', 'image/png', 'a'.repeat(64), 8),
          file('f_other', 'source/other.png', 'image/png', 'b'.repeat(64), 9),
          file('f_json', 'source/atlas.json', 'application/json', 'c'.repeat(64), 10)
        ],
        retiredEntityIds: [],
        retiredFileIds: []
      })
    )
  );
  const producer = { nodeVersion: '26.7.0', pngjsVersion: '7.0.0', zlibVersion: '1.3.2.1-test' },
    base = { license: 'Apache-2.0' },
    entry = (resourceId, sourceFileId, id, format, dependencies = [], settings = {}) => ({
      ...recipe(resourceId, sourceFileId, id, format, dependencies, settings),
      provenance: base
    });
  const pngRecipes = [
    entry('e_png', 'f_png', 'egret.png', 'png/1'),
    entry('e_other', 'f_other', 'egret.png', 'png/1'),
    entry('e_atlas', 'f_json', 'egret.aseprite-atlas', 'egret.atlas/1', ['e_png'], { pageName: 'page.png' }),
    entry('e_sequence', 'f_json', 'egret.sequence', 'egret.sequence/1', ['e_atlas'])
  ];
  const keysOf = document => {
    const plan = get(
      describeContentRecipes(
        snapshot,
        { format: 'egret.content-build-recipe/1', targetProfile: 'web-shared/1', recipes: document },
        producer
      )
    );
    return [plan, Object.fromEntries(get(evaluateResourceBuildKeys(plan)).entries.map(e => [e.id, e.buildKey]))];
  };
  // The keys of these four entries at the commit this work started from (77ace1cde), before KTX2 existed.
  const recorded = {
    e_atlas: 'ff1ea9838e142bb26cb4e3fe5734b04fb6002c2beb84880102f0dd4f943dd42f',
    e_other: '7db1f51c18ff2e7e61c0fdfa73f3e3b6662b430a680c695e6d3f588cf3aaace8',
    e_png: '6c7aaab6a7326404a92f69ff9a2fb70411af0e636ab3b80efb8969ef115aec5b',
    e_sequence: 'ea8703136003a12cb22e7fc65e21d4cc7d88b8f22f2630e69ab3ec93fc450f29'
  };
  assert.deepEqual(keysOf(pngRecipes)[1], recorded);
  const [plan, keys] = keysOf([
    ...pngRecipes,
    entry('e_other_ktx2', 'f_other', 'egret.ktx2-uastc', 'ktx2-uastc/1'),
    entry('e_atlas_ktx2', 'f_json', 'egret.aseprite-atlas', 'egret.atlas/1', ['e_other_ktx2'], { pageName: 'page.png' })
  ]);
  for (const [id, key] of Object.entries(recorded)) assert.equal(keys[id], key, id);
  assert.notEqual(keys.e_other_ktx2, keys.e_other);
  assert.notEqual(keys.e_atlas_ktx2, keys.e_atlas);
  // Another encoder setting gives the KTX2 entry, and what depends on it, other keys and no other entry another key.
  const changed = structuredClone(plan);
  changed.entries.find(e => e.id === 'e_other_ktx2').settings.options.zstdLevel = 9;
  const changedKeys = Object.fromEntries(get(evaluateResourceBuildKeys(changed)).entries.map(e => [e.id, e.buildKey]));
  assert.notEqual(changedKeys.e_other_ktx2, keys.e_other_ktx2);
  assert.notEqual(changedKeys.e_atlas_ktx2, keys.e_atlas_ktx2);
  for (const [id, key] of Object.entries(recorded)) assert.equal(changedKeys[id], key, id);
});

// Break caught: the manifest gives a KTX2 entry the PNG media type, or the report differs on a cache hit.
test('KB06 a build adopts KTX2 manifest entries and reports each image, the same on a cache hit', async t => {
  const f = project(t),
    first = await buildContentProject(f.options('t_ktx2_cold'));
  assert.equal(first.status, 'adopted');
  const hero = first.manifest.entries.find(entry => entry.id === 'e_hero'),
    pngEntry = first.manifest.entries.find(entry => entry.id === 'e_plain');
  assert.deepEqual(
    plain([hero.resourceKind, hero.importer, hero.artifactFormatVersion, hero.artifact.mediaType, hero.dependencies]),
    ['image', { id: 'egret.ktx2-uastc', version: '1.0.0' }, 'ktx2-uastc/1', 'image/ktx2', []]
  );
  assert.deepEqual(plain(hero.settings.options), { ...KTX2_ENCODER_OPTIONS });
  assert.equal(pngEntry.artifact.mediaType, 'image/png');
  const file = readFileSync(path.join(f.owner, hero.artifact.path));
  assert.deepEqual(readKtx2PageInfo(file), { width: 30, height: 17, hasAlpha: true });
  // The RGBA reference of the KTX2 entry is the source's straight pixels, the same file as the PNG entry's.
  const rows = Object.fromEntries(first.receipt.resources.map(row => [row.resourceId, row]));
  assert.equal(named(rows.e_hero.outputs, 'rgba').sha256, sha(PNG.sync.read(f.sources.hero).data));
  assert.equal(named(rows.e_hero.outputs, 'rgba').sha256, named(rows.e_plain.outputs, 'rgba').sha256);
  assert.equal(named(rows.e_hero.outputs, 'primary').mediaType, 'image/ktx2');
  const report = first.receipt.ktx2;
  assert.deepEqual(
    report.images.map(image => [image.resourceId, image.width, image.height, image.hasAlpha]),
    [
      ['e_hero', 30, 17, true],
      ['e_noise', 32, 32, false],
      ['e_sheet', 14, 4, true],
      ['e_strip', 2, 1, false]
    ]
  );
  const heroRow = report.images[0];
  assert.equal(heroRow.pngBytes, f.sources.hero.length);
  assert.equal(heroRow.ktx2Bytes, file.length);
  assert.equal(heroRow.sizeRatio, Math.round((file.length / f.sources.hero.length) * 1000) / 1000);
  const measured = await encodeKtx2Page({
    width: 30,
    height: 17,
    pixels: new Uint8Array(PNG.sync.read(f.sources.hero).data)
  });
  for (const key of ['psnr', 'alphaPsnr', 'worstBlockPsnr'])
    assert.equal(heroRow[key], Math.round(measured[key] * 100) / 100, key);
  // No loss at all is null in JSON: the two-pixel strip is kept exactly, and its alpha is opaque.
  assert.deepEqual([report.images[3].psnr, report.images[3].alphaPsnr], [null, null]);
  const second = await buildContentProject(f.options('t_ktx2_warm'));
  assert.ok(second.receipt.resources.every(row => row.cache === 'hit'));
  assert.deepEqual(second.receipt.ktx2, report);
  assert.equal(second.generationId, first.generationId);
});

// Break caught: a page that loses too much, or an atlas whose frames share blocks, is built without a word.
test('KB07 the report warns below 34 dB and names atlas frames off the grid of 4 x 4 blocks', async t => {
  const f = project(t),
    result = await buildContentProject(f.options('t_ktx2_report'));
  const warnings = result.receipt.ktx2.warnings;
  assert.deepEqual(
    warnings.map(warning => [warning.code, warning.resourceId, warning.page, warning.frames]),
    [
      ['KTX2_LOW_PSNR', 'e_noise', undefined, undefined],
      ['KTX2_ATLAS_FRAMES_UNALIGNED', 'e_atlas', 'e_strip', ['red', 'green']],
      ['KTX2_ATLAS_FRAMES_UNALIGNED', 'e_pages', 'e_sheet', ['offset']]
    ]
  );
  assert.match(warnings[0].message, /^e_noise: its KTX2 page keeps \d+\.\d dB, below 34 dB\..*egret\.png/);
  assert.match(warnings[1].message, /^e_atlas: 2 frames on KTX2 page e_strip .*\(red, green\)/);
  assert.match(warnings[2].message, /^e_pages: 1 frame on KTX2 page e_sheet .*\(offset\)/);
  const noisy = result.receipt.ktx2.images.find(image => image.resourceId === 'e_noise');
  assert.ok(noisy.psnr < 34);
  // A PNG-only build has no KTX2 report.
  const plain = project(t, { ...recipes(), recipes: [recipe('e_plain', 'f_hero', 'egret.png', 'png/1')] });
  assert.equal(Object.hasOwn((await buildContentProject(plain.options('t_png'))).receipt, 'ktx2'), false);
});

// Break caught: the manifest binding takes a KTX2 entry's outputs under the PNG media type.
test('KB08 the project binds a KTX2 entry to image/ktx2 outputs only', () => {
  const sources = sourceFiles(),
    snapshot = get(parseProjectSnapshot(JSON.stringify(snapshotOf(sources)))),
    plan = get(
      describeContentRecipes(snapshot, { ...recipes(), recipes: [ktx2('e_hero', 'f_hero')] }, getContentProducer())
    ),
    key = get(evaluateResourceBuildKeys(plan)).entries[0].buildKey;
  const output = mediaType => [
    {
      resourceId: 'e_hero',
      buildKey: key,
      files: [
        { name: 'primary', mediaType, sha256: 'd'.repeat(64), byteLength: 300 },
        { name: 'rgba', mediaType: 'application/octet-stream', sha256: 'e'.repeat(64), byteLength: 2040 }
      ]
    }
  ];
  const bound = get(bindContentArtifacts(snapshot, plan, output('image/ktx2'), 'build'));
  assert.equal(bound.manifest.entries[0].artifact.mediaType, 'image/ktx2');
  assert.equal(bindContentArtifacts(snapshot, plan, output('image/png'), 'build').ok, false);
});

// Break caught: a person running the build sees nothing of the warnings the receipt holds.
test('KB09 the content CLI gives the warnings of the report', t => {
  const f = project(t, { ...recipes(), recipes: [ktx2('e_noise', 'f_noise')] });
  writeFileSync(path.join(f.owner, 'project.json'), JSON.stringify(f.snapshot));
  writeFileSync(path.join(f.owner, 'recipe.json'), JSON.stringify(f.document));
  const flags = {
    root: f.owner,
    project: 'project.json',
    recipe: 'recipe.json',
    cache: path.join(f.owner, 'cache'),
    output: path.join(f.owner, 'build'),
    'snapshot-out': 'candidate.json',
    receipt: 'receipt.json',
    selector: 'e_generation',
    transaction: 't_cli'
  };
  const run = spawnSync(
    process.execPath,
    [
      path.join(root, 'tools/build-content.mjs'),
      ...Object.entries(flags).flatMap(([flag, value]) => ['--' + flag, value])
    ],
    { cwd: root, encoding: 'utf8' }
  );
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stderr, /^warning: e_noise: its KTX2 page keeps .* below 34 dB/m);
  const result = JSON.parse(run.stdout);
  assert.equal(result.status, 'adopted');
  assert.equal(result.warnings.length, 1);
  const receipt = JSON.parse(readFileSync(path.join(f.owner, 'receipt.json'), 'utf8'));
  assert.equal(receipt.receipt.ktx2.warnings[0].message, result.warnings[0]);
});
