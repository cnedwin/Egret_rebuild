// SPDX-License-Identifier: Apache-2.0
// The preview bench for models (server/model-look.mjs) without a browser: what a request may ask, what the geometry says,
// what an agent reads of a look, how requests and answers travel as files, what one turn may spend, and the script and
// the tool that ask. A stand-in answers for the page; the page itself is held by model-look-bench-browser.test.mjs.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';
import { LOOK_PAGE_MS, SLOW_TIMES, benchBrowserOptions, openBench, timeIsUp } from '../server/model-look-browser.mjs';
import { MODULE_URL, mostlyIn } from '../server/model-look-bundle.mjs';
import { ANSWER_MS, LOOK_USAGE, askForLook, requestFrom } from '../server/model-look-client.mjs';
import { answerMessage, lookServerConfig } from '../server/model-look-mcp.mjs';
import { THIN_SHARE, looseIn, piecesOf, thinPlaces } from '../server/model-look-measure.mjs';
import {
  LOOKS_PER_TURN,
  LOOK_FOLDER,
  LOOK_SCRIPT,
  WAITING,
  describeLook,
  jpegSize,
  lendModelLook,
  lookAtModel,
  readRequest
} from '../server/model-look.mjs';
import { changeDocument, sphere } from './model-lod-fixture.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The engine is the one Wing carries, and not another the Wing of this machine has.
isolateWingHome();

const windows = process.platform === 'win32';

/** A folder with a game's module in it, at its real path. */
function game(t, files = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-look-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  for (const [name, text] of Object.entries({ 'src/models/knight.ts': 'export const knight = 1;\n', ...files })) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

/** The first bytes of a JPEG of a size: enough for its header to be read. */
const jpeg = (width, height) =>
  Buffer.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0,
    4,
    0,
    0,
    0xff,
    0xc0,
    0,
    17,
    8,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    3,
    0,
    0
  ]);

/** A look that worked, as `lookAtModel` answers. */
const seen = (more = {}) => ({
  ok: true,
  picture: { bytes: jpeg(960, 506), width: 960, height: 506, mimeType: 'image/jpeg' },
  models: [
    {
      name: 'knight',
      size: [1, 2, 0.5],
      triangles: 1200,
      draws: 2,
      materials: 2,
      buildMs: 12,
      parts: [
        { name: 'helmet', triangles: 200, size: [0.3, 0.3, 0.3] },
        { name: 'bolt', triangles: 1000, size: [0.1, 0.1, 0.1], count: 5 }
      ],
      clips: [],
      problems: [],
      notes: []
    }
  ],
  notes: [],
  said: [],
  ms: 5,
  ...more
});

/** A bench that starts nothing and tells whether it was closed. */
const idleBench = () => ({
  closed: 0,
  async run() {},
  async close() {
    this.closed++;
  }
});

const until = async (what, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (what()) return true;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return false;
};

test('a request stays inside the game: its module, its links and the file it writes', async t => {
  const dir = game(t, { 'secret/key.ts': 'export const key = 1;\n' });
  const outside = game(t);
  const refused = (request, said) => assert.throws(() => readRequest(dir, request), said);
  assert.equal(readRequest(dir, { model: 'src/models/knight.ts' }).model, 'src/models/knight.ts');
  // An agent often names a file by its whole path, or from the folder it stands in.
  assert.equal(readRequest(dir, { model: path.join(dir, 'src', 'models', 'knight.ts') }).model, 'src/models/knight.ts');
  assert.equal(readRequest(dir, { model: './src/models/knight.ts' }).model, 'src/models/knight.ts');
  for (const model of [
    '../' + path.basename(outside) + '/src/models/knight.ts',
    path.join(outside, 'src', 'models', 'knight.ts'),
    'src/../../' + path.basename(outside) + '/src/models/knight.ts',
    'src/models/none.ts',
    'src/models',
    'C:/Windows/System32/drivers/etc/hosts',
    '/etc/passwd',
    '//server/share/a.ts',
    'src/models/knight.ts\0.ts'
  ])
    refused({ model }, /There is no module|is a text/);
  refused({}, /names the module/);
  refused(null, /with an object/);
  refused([{ model: 'src/models/knight.ts' }], /with an object/);
  refused({ model: 7 }, /`model` is a text/);

  const model = 'src/models/knight.ts';
  assert.equal(readRequest(dir, { model, export: 'assets/knight.glb' }).export, 'assets/knight.glb');
  assert.equal(readRequest(dir, { model, export: 'assets/new/deep/knight.glb' }).export, 'assets/new/deep/knight.glb');
  for (const target of [
    'knight.glb',
    'src/knight.glb',
    'assets/knight.ts',
    'assets/../src/knight.glb',
    'assets/../../knight.glb',
    '../knight.glb',
    path.join(outside, 'assets', 'knight.glb'),
    'assets/.hidden/../../x.glb'
  ])
    refused({ model, export: target }, /under assets\//);

  // A junction needs no rights on Windows, as an agent's own programs could make one there.
  fs.mkdirSync(path.join(outside, 'art'));
  fs.symlinkSync(path.join(outside, 'art'), path.join(dir, 'assets'), 'junction');
  refused({ model, export: 'assets/knight.glb' }, /does not lie in the game's own assets/);
  refused({ model, export: 'assets/new/knight.glb' }, /does not lie in the game's own assets/);
  fs.rmSync(path.join(dir, 'assets'), { force: true, recursive: true });
  fs.symlinkSync(path.join(outside, 'src'), path.join(dir, 'src', 'linked'), 'junction');
  refused({ model: 'src/linked/models/knight.ts' }, /There is no module/);

  // A file someone made is not written over; one a look wrote before is.
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'assets', 'bought.glb'), 'glTF and the work of an artist');
  refused({ model, export: 'assets/bought.glb' }, /not written by the engine's exporter/);
  const own = sphere(await import('../vendor/egret3d/egret3d.mjs'), 8);
  const bought = changeDocument(own, doc => {
    // Imported art may retain its source engine in metadata after editing in another tool.
    doc.extras = { generator: doc.asset.generator };
    doc.asset.generator = 'Artist Studio';
  });
  fs.writeFileSync(path.join(dir, 'assets', 'bought.glb'), bought);
  refused({ model, export: 'assets/bought.glb' }, /not written by the engine's exporter/);
  fs.writeFileSync(path.join(dir, 'assets', 'own.glb'), own);
  assert.equal(readRequest(dir, { model, export: 'assets/own.glb' }).export, 'assets/own.glb');
});

test('what a request asks is held to what the bench does, and told in words when it is not', t => {
  const dir = game(t);
  const model = 'src/models/knight.ts';
  const usual = readRequest(dir, { model });
  assert.deepEqual(usual.views, ['front', 'three-quarter', 'right', 'back-left']);
  assert.equal(usual.mode, 'lit');
  assert.equal(usual.size, 960);
  assert.deepEqual([usual.zoom, usual.at], [1, undefined]);
  const near = readRequest(dir, { model, zoom: 0.25, at: [0, -1.5, 2] });
  assert.deepEqual([near.zoom, near.at], [0.25, [0, -1.5, 2]]);
  // A larger picture than an agent is given is made as large as it is given, and no larger.
  assert.equal(readRequest(dir, { model, size: 4096 }).size, 960);
  assert.equal(readRequest(dir, { model, size: 320 }).size, 320);
  assert.deepEqual(readRequest(dir, { model, views: ['top', [45, -20]] }).views, ['top', [45, -20]]);
  assert.deepEqual(readRequest(dir, { model, views: 'top' }).views, ['top']);
  for (const [request, said] of [
    [{ views: ['side'] }, /A view is one of "front"/],
    [{ views: [] }, /one to six/],
    [{ views: Array(7).fill('front') }, /one to six/],
    [{ views: [[0, 100]] }, /rise from -90 to 90/],
    [{ views: [[NaN, 0]] }, /A view is one of/],
    [{ views: [[0]] }, /A view is one of/],
    [{ draw: 'wire' }, /`draw` is one of/],
    [{ time: -1 }, /`time` is a number from 0 to 60/],
    [{ time: '1' }, /`time` is a number/],
    [{ size: 20 }, /`size` is a number from 160/],
    [{ size: Infinity }, /`size` is a number/],
    [{ name: 'x'.repeat(200) }, /`name` is a text of at most 120/],
    [{ part: '' }, /`part` is a text/],
    [{ args: 'red' }, /`args` is a list/],
    [{ args: Array(17).fill(1) }, /`args` is a list of at most 16/],
    [{ args: ['x'.repeat(20_000)] }, /`args` is a list/],
    [{ zoom: 9 }, /`zoom` is a number from 0\.25 to 8/],
    [{ zoom: '2' }, /`zoom` is a number/],
    [{ at: [0, 1] }, /`at` is the point to look at, \[x, y, z\]/],
    [{ at: [0, 1, null] }, /`at` is the point/],
    [{ at: 'head' }, /`at` is the point/],
    [{ wiews: ['front'] }, /does not know "wiews"\. It takes: model, name, args, views, part, zoom, at,/]
  ])
    assert.throws(() => readRequest(dir, { model, ...request }), said, JSON.stringify(request).slice(0, 80));
});

/** The corners of a box's triangles, nine numbers each; `out` false turns its shell inside out. */
function box([x, y, z], [w, h, d], out = true) {
  const corner = i => [x + (i & 1 ? w : 0), y + (i & 2 ? h : 0), z + (i & 4 ? d : 0)];
  const faces = [
    [0, 4, 6, 2],
    [1, 3, 7, 5],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 2, 3, 1],
    [4, 5, 7, 6]
  ];
  return Float32Array.from(
    faces.flatMap(([a, b, c, e]) => (out ? [a, b, c, a, c, e] : [a, c, b, a, e, c]).flatMap(corner))
  );
}
const joined = (...all) => Float32Array.from(all.flatMap(positions => [...positions]));

test('pieces, shells inside out and pieces that hang loose are read from the triangles', () => {
  const body = box([0, 0, 0], [1, 1, 1]);
  const one = piecesOf(body);
  assert.equal(one.length, 1);
  assert.equal(one[0].faces.length, 12);
  assert.equal(one[0].inverted, false);
  assert.equal(piecesOf(box([0, 0, 0], [1, 1, 1], false))[0].inverted, true);
  // One mesh of a body, a knob that reaches into it and a bolt left in the air.
  const mesh = joined(body, box([0.9, 0.4, 0.4], [0.4, 0.2, 0.2]), box([3, 3, 3], [0.1, 0.1, 0.1]));
  const parts = [{ name: 'mesh', pieces: piecesOf(mesh) }];
  assert.equal(parts[0].pieces.length, 3);
  const loose = looseIn(parts, 0.01);
  assert.equal(loose.size, 1);
  assert.ok([...loose][0].box.min[0] > 2.9);
  // A triangle of no area and a corner that is no number are no piece of their own, and stop nothing.
  assert.doesNotThrow(() =>
    piecesOf(Float32Array.from([...body, 0, 0, 0, 0, 0, 0, 0, 0, 0, NaN, 0, 0, 1, 0, 0, 0, 1, 0]))
  );
  assert.deepEqual(piecesOf(new Float32Array()), []);
});

test('the thin part of a surface is a share of it with the thinnest place, and a solid has none', () => {
  const limit = 1 * THIN_SHARE;
  assert.equal(thinPlaces([box([0, 0, 0], [1, 1, 1])], limit).share, 0);
  // A sheet of a two-hundredth: nearly all of its surface is its two faces.
  const sheet = thinPlaces([box([0, 0, 0], [1, 1, 0.005])], limit);
  assert.ok(sheet.share > 0.95, String(sheet.share));
  assert.ok(Math.abs(sheet.thinnest - 0.005) < 1e-4, String(sheet.thinnest));
  // Beside a block of six times its surface it is a seventh or so of the whole, and it is named as the part.
  const both = thinPlaces([box([0, 0, 0], [1, 1, 1]), box([3, 0, 0], [0.7, 0.7, 0.005])], limit);
  assert.ok(both.share > 0.08 && both.share < 0.22, String(both.share));
  assert.equal(both.parts[0].index, 1);
  assert.ok(both.at[0] >= 3);
});

test('an agent reads the numbers, each finding once, what the file lost and what the module printed', () => {
  const text = describeLook(
    seen({
      models: [
        {
          ...seen().models[0],
          clips: [{ name: 'walk', duration: 1.25 }],
          problems: [
            { code: 'FLOATING', parts: ['bolt'], message: '`bolt` floats' },
            { code: 'FLOATING', parts: ['bolt'], message: '`bolt` floats' }
          ],
          notes: ['It reaches 0.5 below the floor, y = 0.']
        }
      ],
      exported: { file: 'assets/knight.glb', bytes: 2048, triangles: 1200, lost: ['clearcoat (1 material)'] },
      notes: ["Not in the game's folder: assets/a.png."],
      said: ['hello']
    })
  );
  assert.match(text, /^knight: 1 wide, 2 high, 0\.5 deep; 1,200 triangles, 2 draws, 2 materials; made in 12 ms\.$/m);
  assert.match(text, /Parts, with their triangles: bolt ×5 1,000, helmet 200\./);
  assert.match(text, /Clips: walk 1\.25 s/);
  assert.match(text, /FLOATING: `bolt` floats \(2 times\)/);
  assert.match(text, /Exported assets\/knight\.glb: 1,200 triangles, 2 KB\. .*Lost: clearcoat \(1 material\)\./);
  assert.match(text, /Not in the game's folder: assets\/a\.png\./);
  assert.match(text, /The module printed:\n {2}hello/);
  assert.equal(
    describeLook({ ok: false, error: 'src/a.ts:3:1: x is not defined', models: [] }),
    'src/a.ts:3:1: x is not defined'
  );
  // A model of many parts and many findings is still a page an agent reads.
  const many = seen();
  many.models[0].parts = Array.from({ length: 300 }, (_, i) => ({
    name: `part ${i}`,
    triangles: 300 - i,
    size: [1, 1, 1]
  }));
  many.models[0].problems = Array.from({ length: 80 }, (_, i) => ({
    code: 'HIDDEN',
    parts: [],
    message: `part ${i} is hidden`
  }));
  const long = describeLook(many);
  assert.match(long, /and 260 more parts with/);
  assert.match(long, /and 56 more$/m);
  assert.ok(long.split('\n').length < 40);
});

test('the textures of a model are one line: how many, the memory they take, and their sizes', () => {
  const of = textures => describeLook(seen({ models: [{ ...seen().models[0], textures }] }));
  const atlas = { width: 2048, height: 2048, count: 2, bytes: (2 * 2048 * 2048 * 4 * 4) / 3 };
  const rough = { width: 1024, height: 1024, count: 1, bytes: (1024 * 1024 * 4 * 4) / 3 };
  assert.match(
    of([atlas, rough]),
    /^ {2}3 textures, 48 MB on the graphics card with mip levels: 2 of 2048 × 2048, 1 of 1024 × 1024\.$/m
  );
  assert.match(
    of([{ width: 128, height: 128, count: 1, bytes: 128 * 128 * 4 }]),
    /^ {2}1 texture, 64 KB on .*: 1 of 128/m
  );
  assert.doesNotMatch(of([]), /texture/);
});

test('most of the time of a model is told by the innermost function of the game that half of it is spent in', () => {
  const frame = (url, lineNumber) => ({ url, lineNumber, columnNumber: 0 });
  const own = line => frame(`https://look.invalid${MODULE_URL}`, line);
  const engine = frame('https://look.invalid/engine/egret3d.mjs', 9);
  const nodes = [
    { id: 1, hitCount: 40, callFrame: frame('', 0), children: [2, 8] },
    // knight() calls paint(), which calls noise() and the engine; bolts() beside it is short.
    { id: 2, hitCount: 0, callFrame: own(10), children: [3, 7] },
    { id: 3, hitCount: 10, callFrame: own(20), children: [4, 5] },
    { id: 4, hitCount: 30, callFrame: own(30) },
    { id: 5, hitCount: 30, callFrame: engine, children: [6] },
    { id: 6, callFrame: own(20) },
    { id: 7, hitCount: 30, callFrame: own(40) },
    { id: 8, hitCount: 500, callFrame: engine }
  ];
  let asked = 0;
  const where = (line, column) => (asked++, { file: 'src/knight.ts', line, column });
  assert.deepEqual(mostlyIn({ nodes }, where), { file: 'src/knight.ts', line: 21, share: 0.7 });
  // Each place is looked up once, however many samples were taken in it: a look-up reads the module.
  assert.equal(asked, 4);
  assert.equal(
    mostlyIn({ nodes }, () => null),
    null
  );
});

/** A bench whose page makes a model of so many milliseconds and answers a picture, as the bench's own page would. */
const pageOf = (model, drawn = {}) => ({
  run: async (_, work) => {
    const page = {
      async evaluate(asks) {
        const text = String(asks);
        if (typeof asks === 'string') return '[]';
        if (text.includes('.make(')) return { models: [{ name: 'knight', ...model }] };
        if (text.includes('.draw(')) return { base64: jpeg(960, 506).toString('base64'), ...drawn };
        return undefined;
      }
    };
    return { done: await work(page, { said: [], errors: [], refused: new Set(), absent: new Set(), quiet: 0 }) };
  }
});

test('a picture larger than there is, or that shows nothing of the model, says so', async t => {
  const dir = game(t);
  const notes = async (request, bench) =>
    (await lookAtModel(dir, { model: 'src/models/knight.ts', ...request }, { bench })).notes.join('\n');
  assert.equal(await notes({ size: 960 }, pageOf({})), '');
  assert.match(await notes({ size: 1200 }, pageOf({})), /The picture is 960 pixels, the most there is, and not 1200/);
  assert.match(await notes({ at: [0, 9, 0] }, pageOf({}, { notes: ['It looks past knight.'] })), /^It looks past/);
});

test('one bench tells advice once for a model, and again when what it is about has grown a good deal', async t => {
  const dir = game(t);
  let model;
  const lent = await lendModelLook(dir, {
    bench: idleBench(),
    look: (folder, request, options) => lookAtModel(folder, request, { ...options, bench: pageOf(model) })
  });
  t.after(() => lent.close());
  const thin = amount => ({ amount, text: amount ? `${amount} % is thin.` : '' });
  const told = async (percent, buildMs, name = 'knight', file = 'src/models/knight.ts') => {
    model = { name, thin: thin(percent), buildMs };
    const { text } = await lent.look({ model: file });
    return [/(\d+) % is thin/.exec(text)?.[1] ?? '', /It takes ([\d,]+) ms/.exec(text)?.[1] ?? ''].join(' ');
  };
  assert.equal(await told(12, 1200), '12 1,200');
  assert.match((await lent.look({ model: 'src/models/knight.ts' })).text, /made in 1200 ms\.$/);
  // The same model by its whole path; the time differs from look to look with what else the machine does.
  assert.equal(await told(21, 1700, 'knight', path.join(dir, 'src', 'models', 'knight.ts')), ' ');
  assert.equal(await told(22, 1800), '22 1,800');
  assert.equal(await told(23, 1900), ' ');
  // Another model of the module is another thing to advise on.
  assert.equal(await told(23, 1900, 'shield'), '23 1,900');
  // What was mended and comes back is told again, though it is less than what was told before.
  assert.equal(await told(0, 900), ' ');
  assert.equal(await told(12, 1400), '12 1,400');
  // A look on its own has nothing it said before.
  for (let i = 0; i < 2; i++) {
    const alone = describeLook(await lookAtModel(dir, { model: 'src/models/knight.ts' }, { bench: pageOf(model) }));
    assert.match(alone, /12 % is thin\./);
    assert.match(alone, /It takes 1,400 ms to make .* Up to 1,000 ms nothing needs doing/);
    assert.doesNotMatch(alone, /Told again/);
  }
});

test('the size of a JPEG is read from its header, and anything else is none', () => {
  assert.deepEqual(jpegSize(jpeg(960, 506)), { width: 960, height: 506 });
  assert.equal(jpegSize(Buffer.from('\x89PNG and the rest of it')), null);
  assert.equal(jpegSize(Buffer.from([0xff, 0xd8])), null);
  assert.equal(jpegSize(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
});

test('without a browser a module still compiles or not, and the agent is told plainly why it sees nothing', async t => {
  const dir = game(t, {
    'src/models/broken.ts': 'export const a = 1;\nexport const b = (1 + ;\n',
    'src/models/names.ts':
      "import { Object3D, createSphereGeometry } from '@egret/3d';\nexport const x = createSphereGeometry();\n",
    'src/models/away.ts': "import fs from 'node:fs';\nexport const x = fs;\n"
  });
  const bench = openBench({ browserPath: null });
  t.after(() => bench.close());
  const look = model => lookAtModel(dir, { model }, { bench });
  const none = await look('src/models/knight.ts');
  assert.equal(none.ok, false);
  assert.match(
    none.error,
    /The module compiles, but Wing cannot show or measure the model: no Microsoft Edge, Google Chrome or Chromium/
  );
  assert.equal(none.picture, undefined);
  assert.match(
    (await look('src/models/broken.ts')).error,
    /does not compile\.\nsrc\/models\/broken\.ts:2:23: Unexpected ";"\n {4}export const b/
  );
  // A name the engine does not have is found here, not as an undefined function in the game.
  assert.match(
    (await look('src/models/names.ts')).error,
    /src\/models\/names\.ts:1:20: No matching export in "@egret\/3d" for import "createSphereGeometry"/
  );
  assert.match(
    (await look('src/models/away.ts')).error,
    /src\/models\/away\.ts:1:\d+: A game's module cannot import "node:fs"/
  );
  // A browser that does not start is one that is not there.
  const failing = openBench({ browserPath: path.join(dir, 'no-such-browser.exe') });
  const failed = await lookAtModel(dir, { model: 'src/models/knight.ts' }, { bench: failing });
  await failing.close();
  assert.match(failed.error, /the browser did not start/);
});

test('a page is stopped for what it does and not by the clock alone', () => {
  // What the page had of the processor at each moment, and what the process had that draws for it.
  const work = (...rows) => rows.map(([at, page, drawn = 0]) => ({ at, page, drawn }));
  const loop = [18_000, 20_000, 20_500].map(at => [at, at - 300]);
  assert.equal(timeIsUp(20_000, 20_000, work(...loop.slice(0, 2))), null, 'a loop has not had its time yet');
  assert.equal(timeIsUp(20_000, 20_500, work(...loop)), 'busy');
  const waits = work([18_000, 900], [20_000, 940]);
  assert.equal(timeIsUp(20_000, 19_900, waits), null, 'every page has its time');
  assert.equal(timeIsUp(20_000, 20_000, waits), 'still');
  // The page waits for its picture, which another process draws on the processor.
  const draws = work([18_000, 900, 4000], [20_000, 940, 5200]);
  assert.equal(timeIsUp(20_000, 20_000, draws), null);
  // A busy computer gives a loop a third of a processor.
  const starved = [
    [58_000, 19_200],
    [59_900, 19_800]
  ];
  assert.equal(timeIsUp(20_000, 59_900, work(...starved)), null);
  assert.equal(timeIsUp(20_000, 60_000, work(...starved, [60_000, 19_830])), 'slow');
  // A browser that tells nothing leaves the clock.
  assert.deepEqual(
    [20_000, 59_900, 60_000].map(at => timeIsUp(20_000, at, [])),
    [null, null, 'slow']
  );
});

test('a page is paused and asked itself what it holds, when its browser does not tell in time', async t => {
  // What a page prints without end comes before the browser's answers. Here none ever comes.
  const { chromium } = await import('playwright-core');
  const never = () => new Promise(() => {});
  const nothing = async () => {};
  const heard = new Map();
  const session = {
    on: (name, hear) => heard.set(name, hear),
    once: (name, hear) => heard.set(name, hear),
    async send(method) {
      if (method === 'Debugger.pause') setImmediate(heard.get('Debugger.paused'), { callFrames: [] });
      return method === 'Runtime.getHeapUsage' ? { totalSize: 2 * 1024 ** 3 } : {};
    }
  };
  const page = { setDefaultTimeout() {}, on() {}, once() {}, addInitScript: nothing, goto: never };
  const context = {
    newPage: async () => page,
    newCDPSession: async () => session,
    routeWebSocket: nothing,
    route: nothing,
    close: nothing
  };
  t.mock.method(chromium, 'launch', async () => ({
    isConnected: () => true,
    newContext: async () => context,
    newBrowserCDPSession: async () => ({ send: never, detach: nothing }),
    close: nothing
  }));
  const bench = openBench({ browserPath: 'a browser', pageMs: 5000, sealed: true });
  t.after(() => bench.close());
  assert.deepEqual(await bench.run({ dir: '', engineFile: '', code: '' }, never), { crashed: true });
});

test('an agent is told whether a module waits, works on, or the computer is slow, and keeps numbers without their picture', async t => {
  const dir = game(t);
  let asked;
  const page = {
    async evaluate(work) {
      if (typeof work === 'string') return '[]';
      // A picture that is never drawn.
      if (String(work).includes('.draw(')) return new Promise(() => asked());
      return String(work).includes('standIn') ? undefined : { models: [{ name: 'knight', triangles: 40 }] };
    }
  };
  const stops = (late, frames = []) => ({
    async run(_, work) {
      const look = { said: ['log: 3 legs'], errors: [], refused: new Set(), absent: new Set(), pending: 0, quiet: 0 };
      const drawing = new Promise(resolve => {
        asked = resolve;
      });
      work({ ...page }, look);
      await drawing;
      return { late, frames, sofar: look.sofar };
    }
  });
  const look = (bench, more) => lookAtModel(dir, { model: 'src/models/knight.ts', ...more }, { bench });
  const seen = await look(stops('slow'));
  assert.deepEqual(
    [seen.ok, seen.picture, seen.models[0].name, seen.said],
    [true, undefined, 'knight', ['log: 3 legs']]
  );
  assert.match(
    describeLook(seen),
    /knight: .* 40 triangles[^]*No picture: this computer did not get it drawn in time\./
  );
  // The module's own code, called for the picture, is at fault for what it does there. One of these lines is its own.
  const lines = Array.from({ length: 40 }, (_, at) => ({ url: MODULE_URL, line: at + 1, column: 1 }));
  const drawn = await look(stops('slow', lines));
  assert.deepEqual([drawn.ok, drawn.models], [false, []]);
  assert.match(drawn.error, /still running at src\/models\/knight\.ts:1: a loop that does not end/);
  // Without numbers there is only what kept the page.
  const lost = late => look({ run: async () => ({ late, frames: [] }) });
  assert.match((await lost('still')).error, /was stopped: it waits for something that never comes/);
  assert.match(
    (await lost('busy')).error,
    /was stopped, still at work: a loop that does not end, or far too much work/
  );
  assert.match((await lost('slow')).error, /this computer is slow[^]*no fault of the module/);
  assert.doesNotMatch((await lost('slow')).error, /never comes|does not end/);
});

test('a file is written where its folder is when it is written, not where it was when the look was asked for', async t => {
  const dir = game(t, { 'assets/out/note.txt': 'the game' });
  const outside = game(t);
  const out = path.join(dir, 'assets', 'out');
  const engine = await import('../vendor/egret3d/egret3d.mjs');
  const old = sphere(engine, 8);
  const newer = sphere(engine, 16);
  let model = old;
  let swap = null;
  // A page that takes its time over the file, and an agent that puts a link in the folder's place meanwhile.
  const page = {
    async evaluate(work) {
      if (typeof work === 'string') return '[]';
      const asks = String(work);
      if (asks.includes('exportGlb')) {
        swap?.();
        return { base64: model.toString('base64'), triangles: 1, lost: [] };
      }
      return asks.includes('standIn') ? undefined : { models: [{ name: 'knight' }] };
    }
  };
  const bench = {
    run: async (_, work) => ({
      done: await work(page, { said: [], errors: [], refused: new Set(), absent: new Set(), pending: 0, quiet: 0 })
    })
  };
  const request = { model: 'src/models/knight.ts', export: 'assets/out/knight.glb' };
  const written = await lookAtModel(dir, request, { bench, picture: false });
  assert.equal(written.exported?.file, 'assets/out/knight.glb', written.error);
  const into = path.join(out, 'knight.glb');
  assert.deepEqual(fs.readFileSync(into), old);
  // Losing the page just after it made the file must not publish an export the caller never receives.
  model = newer;
  const lateBench = {
    async run(input, work) {
      await bench.run(input, work);
      return { late: true, frames: [] };
    }
  };
  const late = await lookAtModel(dir, request, { bench: lateBench, picture: false });
  assert.equal(late.ok, false);
  assert.deepEqual(fs.readFileSync(into), old);
  // Nor may a truncated answer overwrite a good file.
  model = newer.subarray(0, 128);
  const broken = await lookAtModel(dir, request, { bench, picture: false });
  assert.equal(broken.exported, undefined);
  assert.match(broken.error, /no whole \.glb/);
  assert.deepEqual(fs.readFileSync(into), old);
  // A second editor saved another engine model, deleted it or created one in the meantime.
  model = old;
  for (const next of [newer, null, newer]) {
    swap = () => (next ? fs.writeFileSync(into, next) : fs.rmSync(into));
    const raced = await lookAtModel(dir, request, { bench, picture: false });
    assert.equal(raced.ok, false);
    assert.match(raced.error, /changed/);
    assert.deepEqual(fs.existsSync(into) ? fs.readFileSync(into) : null, next);
  }
  swap = null;
  assert.ok((await lookAtModel(dir, request, { bench, picture: false })).exported);
  assert.deepEqual(fs.readFileSync(into), old);
  fs.rmSync(into);

  swap = () => {
    fs.renameSync(out, path.join(dir, 'assets', 'before'));
    fs.symlinkSync(path.join(outside, 'src'), out, 'junction');
  };
  const led = await lookAtModel(dir, request, { bench, picture: false });
  assert.deepEqual(fs.readdirSync(path.join(outside, 'src')), ['models']);
  assert.equal(led.ok, false);
  assert.match(led.error, /does not lie in the game's own assets\/ folder/);
});

test("the bench's browser keeps the page from this machine's own addresses, and keeps its sandbox where that can start", () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    const { args, proxy, headless, chromiumSandbox } = benchBrowserOptions(platform);
    assert.equal(headless, true);
    // Without the rule, a browser asks 127.0.0.1 past any proxy.
    assert.deepEqual(proxy, { server: 'http://127.0.0.1:9', bypass: '<-loopback>' });
    assert.ok(args.includes('--host-resolver-rules=MAP * ~NOTFOUND'));
    assert.ok(args.includes('--webrtc-ip-handling-policy=disable_non_proxied_udp'));
    assert.ok(args.includes('--mute-audio'));
    assert.equal(chromiumSandbox, platform !== 'linux');
    assert.ok(!args.includes('--no-sandbox'));
  }
});

/** Runs the script Wing lent in `dir` as an agent does. */
const runScript = (dir, ...args) =>
  new Promise(resolve => {
    execFile(process.execPath, [path.join(dir, LOOK_SCRIPT), ...args], { cwd: dir }, (error, stdout, stderr) =>
      resolve({ code: error?.code ?? 0, stdout, stderr })
    );
  });

test('the script an agent runs asks over files and gets the text and the picture; the build takes all of it away', async t => {
  const dir = game(t);
  const asked = [];
  const bench = idleBench();
  const lent = await lendModelLook(dir, {
    bench,
    watchMs: 20,
    look: async (folder, request, options) => {
      assert.equal(folder, dir);
      assert.equal(options.bench, bench);
      asked.push(request);
      return request.model === 'src/models/knight.ts'
        ? seen()
        : { ok: false, error: 'src/a.ts:1:1: no', models: [], notes: [] };
    }
  });
  t.after(() => lent.close());
  const answer = await runScript(
    dir,
    ...['src/models/knight.ts', '--name', 'knight', '--views', 'front,45:-20', '--part=helmet', '--draw', 'clay'],
    ...['--zoom', '0.5', '--at', '-0.2,1.4,0'],
    ...['--size', '480', '--time', '0.5', '--clip', 'walk', '--args', '["red",2]', '--export', 'assets/knight.glb']
  );
  assert.equal(answer.code, 0, answer.stderr);
  assert.deepEqual(asked, [
    {
      model: 'src/models/knight.ts',
      name: 'knight',
      views: ['front', [45, -20]],
      part: 'helmet',
      draw: 'clay',
      zoom: 0.5,
      at: [-0.2, 1.4, 0],
      size: 480,
      time: 0.5,
      clip: 'walk',
      args: ['red', 2],
      export: 'assets/knight.glb'
    }
  ]);
  assert.match(answer.stdout, /knight: 1 wide, 2 high/);
  const picture = /Picture, 960 by 506: (\S+\.jpg)/.exec(answer.stdout)[1];
  assert.ok(picture.startsWith(`${LOOK_FOLDER}/`));
  assert.deepEqual(fs.readFileSync(path.join(dir, picture)), jpeg(960, 506));
  // Nothing but the picture is left of the question and its answer.
  assert.deepEqual(fs.readdirSync(path.join(dir, LOOK_FOLDER)), [path.basename(picture)]);

  const wrong = await runScript(dir, 'src/a.ts');
  assert.equal(wrong.code, 1);
  assert.match(wrong.stdout, /src\/a\.ts:1:1: no/);
  assert.doesNotMatch(wrong.stdout, /Picture/);
  const misused = await runScript(dir, 'src/a.ts', '--wiew', 'front');
  assert.equal(misused.code, 2);
  assert.match(misused.stderr, /There is no option --wiew\.\n\nUsage: node \.wing\/studio\/look\.mjs/);
  assert.equal(asked.length, 2);

  await Promise.all([lent.close(), lent.close()]);
  assert.equal(bench.closed, 1);
  assert.equal(fs.existsSync(path.join(dir, LOOK_SCRIPT)), false);
  assert.equal(fs.existsSync(path.join(dir, LOOK_FOLDER)), false);
});

test('a command line is read as it is meant, and what is wrong with it is said', () => {
  assert.deepEqual(requestFrom(['--draw=parts', 'src/a.ts', '--views', 'front, top -30:15']), {
    draw: 'parts',
    model: 'src/a.ts',
    views: ['front', 'top', [-30, 15]]
  });
  for (const [args, said] of [
    [[], /Name the module/],
    [['a.ts', 'b.ts'], /b\.ts is a second/],
    [['a.ts', '--draw'], /--draw needs a value/],
    [['a.ts', '--args', '{red}'], /--args is a JSON list/],
    [['a.ts', '--model', 'b.ts'], /There is no option --model/],
    [['a.ts', '--time', '1.5s'], /--time is a number, and not "1\.5s"/],
    [['a.ts', '--size='], /--size is a number/],
    [['a.ts', '--zoom', '2x'], /--zoom is a number, and not "2x"/],
    [['a.ts', '--at', '0,1'], /--at is a point x,y,z, and not "0,1"/],
    [['a.ts', '--at='], /--at is a point/],
    [['a.ts', '--at', '0,high,0'], /--at is a point/]
  ])
    assert.throws(() => requestFrom(args), said);
});

test('an agent whose Wing does not answer is told so and goes on', async t => {
  const dir = game(t);
  // No build runs: the folder is not there.
  assert.match((await askForLook(dir, { model: 'a.ts' })).text, /Wing is not answering looks now/);
  // The folder is there and nobody takes the request, as after a crash: the request does not wait for a later build.
  fs.mkdirSync(path.join(dir, LOOK_FOLDER), { recursive: true });
  const untaken = await askForLook(dir, { model: 'a.ts' }, { takeMs: 100, answerMs: 5000, everyMs: 10 });
  assert.equal(untaken.ok, false);
  assert.match(untaken.text, /Wing is not answering looks now/);
  assert.deepEqual(fs.readdirSync(path.join(dir, LOOK_FOLDER)), []);
  // Wing took it and ended before it answered.
  const asking = askForLook(dir, { model: 'a.ts' }, { takeMs: 5000, answerMs: 300, everyMs: 10 });
  const folder = path.join(dir, LOOK_FOLDER);
  assert.ok(await until(() => fs.readdirSync(folder).some(name => name.endsWith('.request.json'))));
  for (const name of fs.readdirSync(folder)) fs.rmSync(path.join(folder, name));
  assert.match((await asking).text, /took the request and did not answer/);
  // It took it, and the build ended: that is told at once.
  const left = askForLook(dir, { model: 'a.ts' }, { takeMs: 5000, answerMs: 60_000, everyMs: 10 });
  assert.ok(await until(() => fs.readdirSync(folder).some(name => name.endsWith('.request.json'))));
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  assert.match((await left).text, /Wing is not answering looks now/);
  // The last of those that wait has its answer too, on a computer where each takes as long as it may.
  assert.ok(ANSWER_MS >= WAITING * SLOW_TIMES * LOOK_PAGE_MS);
});

/** Puts a request file into the folder as an agent's program could, and waits for its answer. */
async function answerTo(dir, id, put) {
  put(path.join(dir, LOOK_FOLDER, `${id}.request.json`));
  const file = path.join(dir, LOOK_FOLDER, `${id}.answer.json`);
  assert.ok(await until(() => fs.existsSync(file)), `an answer to ${id}`);
  const answer = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.rmSync(file);
  return answer;
}

test('a request file that is no request is refused, a link in its place shows Wing nothing, and the watch goes on', async t => {
  const dir = game(t);
  const outside = game(t, { 'private.json': '{"model":"src/models/knight.ts"}' });
  let looks = 0;
  const lent = await lendModelLook(dir, { bench: idleBench(), watchMs: 10, look: async () => (looks++, seen()) });
  t.after(() => lent.close());
  const answer = (id, put) => answerTo(dir, id, put);
  assert.match((await answer('one', file => fs.writeFileSync(file, '{"model":'))).text, /is not JSON/);
  assert.match((await answer('two', file => fs.writeFileSync(file, `"${'x'.repeat(70_000)}"`))).text, /too long/);
  assert.match((await answer('three', file => fs.mkdirSync(file))).text, /plain file/);
  // Two names of one file: Wing would read what lies outside the game.
  assert.match(
    (await answer('four', file => fs.linkSync(path.join(outside, 'private.json'), file))).text,
    /plain file/
  );
  assert.ok(fs.existsSync(path.join(outside, 'private.json')));
  assert.equal(looks, 0);
  // A name that is no id is left alone: it would become part of the names Wing writes.
  fs.writeFileSync(path.join(dir, LOOK_FOLDER, 'a b.request.json'), '{}');
  assert.equal((await answer('five', file => fs.writeFileSync(file, '{"model":"src/models/knight.ts"}'))).ok, true);
  assert.equal(looks, 1);
  assert.ok(fs.existsSync(path.join(dir, LOOK_FOLDER, 'a b.request.json')));
});

test('a folder of requests that leads out of the game is not answered, written in or cleared', async t => {
  const dir = game(t);
  const outside = game(t);
  fs.mkdirSync(path.join(dir, '.wing', 'studio'), { recursive: true });
  fs.symlinkSync(path.join(outside, 'src'), path.join(dir, LOOK_FOLDER), 'junction');
  fs.writeFileSync(path.join(outside, 'src', 'one.request.json'), '{"model":"src/models/knight.ts"}');
  let looks = 0;
  const lent = await lendModelLook(dir, { bench: idleBench(), watchMs: 10, look: async () => (looks++, seen()) });
  await new Promise(resolve => setTimeout(resolve, 100));
  await lent.close();
  assert.equal(looks, 0);
  assert.deepEqual(fs.readdirSync(path.join(outside, 'src')).sort(), ['models', 'one.request.json']);
  // The same when the folder is changed for a link after Wing has lent it.
  fs.rmSync(path.join(dir, LOOK_FOLDER), { force: true, recursive: true });
  const second = await lendModelLook(dir, { bench: idleBench(), watchMs: 10, look: async () => (looks++, seen()) });
  fs.rmSync(path.join(dir, LOOK_FOLDER), { recursive: true });
  fs.symlinkSync(path.join(outside, 'src'), path.join(dir, LOOK_FOLDER), 'junction');
  await new Promise(resolve => setTimeout(resolve, 100));
  await second.close();
  assert.equal(looks, 0);
  assert.deepEqual(fs.readdirSync(path.join(outside, 'src')).sort(), ['models', 'one.request.json']);
});

test('past the pictures of a turn a look still gives its numbers, and the next turn has pictures again', async t => {
  assert.equal(LOOKS_PER_TURN, 24);
  const dir = game(t);
  const wanted = [];
  const lent = await lendModelLook(dir, {
    bench: idleBench(),
    looks: 2,
    look: async (_, request, { picture }) => {
      wanted.push(picture);
      if (request.model === 'broken') return { ok: false, error: 'no', models: [], notes: [] };
      const result = seen();
      if (!picture) delete result.picture;
      return result;
    }
  });
  t.after(() => lent.close());
  // One that fails costs no picture.
  for (const model of ['a', 'broken', 'b', 'c', 'broken']) await lent.look({ model });
  assert.deepEqual(wanted, [true, true, true, false, false]);
  const { result, text } = await lent.look({ model: 'd' });
  assert.equal(result.picture, undefined);
  assert.match(text, /knight: 1 wide/);
  assert.match(text, /No picture: this turn's 2 pictures are used up\./);
  lent.turn();
  assert.ok((await lent.look({ model: 'e' })).result.picture);
});

test('looks go one at a time, no more than eight wait, and only the latest pictures stay in the folder', async t => {
  const dir = game(t);
  let running = 0;
  let most = 0;
  let open;
  const gate = new Promise(resolve => (open = resolve));
  const lent = await lendModelLook(dir, {
    bench: idleBench(),
    watchMs: 10,
    look: async () => {
      most = Math.max(most, ++running);
      await gate;
      running--;
      return seen();
    }
  });
  t.after(() => lent.close());
  const folder = path.join(dir, LOOK_FOLDER);
  const put = id => {
    fs.writeFileSync(path.join(folder, `${id}.tmp`), '{"model":"src/models/knight.ts"}');
    fs.renameSync(path.join(folder, `${id}.tmp`), path.join(folder, `${id}.request.json`));
  };
  for (let i = 0; i < 8; i++) put(`first-${i}`);
  assert.ok(await until(() => !fs.readdirSync(folder).some(name => name.endsWith('.request.json'))));
  const ninth = await answerTo(dir, 'ninth', () => put('ninth'));
  assert.match(ninth.text, /8 looks are waiting already/);
  open();
  assert.ok(await until(() => fs.readdirSync(folder).filter(name => name.endsWith('.answer.json')).length === 8));
  for (let i = 0; i < 8; i++) await answerTo(dir, `second-${i}`, () => put(`second-${i}`));
  assert.equal(most, 1);
  const pictures = fs.readdirSync(folder).filter(name => name.endsWith('.jpg'));
  assert.equal(pictures.length, 12);
  assert.ok(pictures.includes('second-7.jpg') && !pictures.includes('first-0.jpg'));
  assert.match(LOOK_USAGE, /The 12 newest pictures stay\./);
});

test('a build that ends while a look runs answers nothing more and leaves nothing', async t => {
  const dir = game(t);
  let release;
  const bench = {
    async close() {
      release();
    }
  };
  const lent = await lendModelLook(dir, {
    bench,
    watchMs: 10,
    look: () => new Promise(resolve => (release = () => resolve(seen())))
  });
  fs.writeFileSync(path.join(dir, LOOK_FOLDER, 'one.request.json'), '{"model":"src/models/knight.ts"}');
  assert.ok(await until(() => release));
  await lent.close();
  assert.equal(fs.existsSync(path.join(dir, LOOK_FOLDER)), false);
  assert.equal(fs.existsSync(path.join(dir, LOOK_SCRIPT)), false);
  // A game's folder that is gone, as after a build that failed, is no error either.
  const gone = game(t);
  const last = await lendModelLook(gone, { bench: idleBench(), watchMs: 10, look: async () => seen() });
  fs.rmSync(gone, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  await new Promise(resolve => setTimeout(resolve, 50));
  await last.close();
  assert.equal(fs.existsSync(gone), false);
});

test('the tool of Claude Code speaks the protocol a line at a time, gives the picture as an image and offers nothing else', async t => {
  const dir = game(t);
  const asked = [];
  const lent = await lendModelLook(dir, {
    bench: idleBench(),
    watchMs: 20,
    look: async (_, request) => {
      asked.push(request);
      if (request.model !== 'src/models/knight.ts')
        return { ok: false, error: 'There is no module.', models: [], notes: [] };
      return seen();
    }
  });
  t.after(() => lent.close());
  // Started exactly as Claude Code is told to.
  const { command, args, type, env } = JSON.parse(lookServerConfig(dir)).mcpServers.wing;
  assert.equal(type, 'stdio');
  const server = spawn(command, args, {
    stdio: ['pipe', 'pipe', 'inherit'],
    cwd: os.tmpdir(),
    env: { ...process.env, ...env }
  });
  t.after(() => server.kill());
  const waiting = new Map();
  const stray = [];
  readline.createInterface({ input: server.stdout }).on('line', line => {
    const message = JSON.parse(line);
    assert.equal(message.jsonrpc, '2.0');
    if (waiting.has(message.id)) waiting.get(message.id)(message);
    else stray.push(message);
  });
  const send = message => server.stdin.write(`${typeof message === 'string' ? message : JSON.stringify(message)}\n`);
  let last = 0;
  const call = (method, params) =>
    new Promise(resolve => {
      const id = ++last;
      waiting.set(id, resolve);
      send({ jsonrpc: '2.0', id, method, params });
    });

  const hello = await call('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 't', version: '1' }
  });
  assert.equal(hello.result.protocolVersion, '2025-06-18');
  assert.deepEqual(hello.result.capabilities, { tools: {} });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.deepEqual((await call('ping')).result, {});
  const { tools } = (await call('tools/list')).result;
  assert.deepEqual(
    tools.map(tool => tool.name),
    ['look_at_model']
  );
  const { inputSchema } = tools[0];
  assert.equal(inputSchema.additionalProperties, false);
  assert.deepEqual(inputSchema.required, ['model']);
  assert.deepEqual(Object.keys(inputSchema.properties).sort(), [
    ...['args', 'at', 'clip', 'draw', 'export', 'model', 'name', 'part', 'size', 'time', 'views', 'zoom']
  ]);
  // The help of the script tells of the same.
  for (const key of Object.keys(inputSchema.properties))
    assert.ok(LOOK_USAGE.includes(key === 'model' ? '<module>' : `--${key} <`), key);

  const good = await call('tools/call', {
    name: 'look_at_model',
    arguments: { model: 'src/models/knight.ts', views: ['front', [30, 10]] }
  });
  assert.equal(good.result.isError, undefined);
  assert.deepEqual(good.result.content[1], {
    type: 'image',
    data: jpeg(960, 506).toString('base64'),
    mimeType: 'image/jpeg'
  });
  assert.match(good.result.content[0].text, /knight: 1 wide/);
  assert.deepEqual(asked, [{ model: 'src/models/knight.ts', views: ['front', [30, 10]] }]);
  // What fails is an answer the agent reads, not a broken call.
  const wrong = await call('tools/call', { name: 'look_at_model', arguments: { model: 'src/none.ts' } });
  assert.equal(wrong.result.isError, true);
  assert.deepEqual(wrong.result.content, [{ type: 'text', text: 'There is no module.' }]);

  assert.equal((await call('tools/call', { name: 'Bash', arguments: { command: 'ls' } })).error.code, -32602);
  assert.equal((await call('resources/list')).error.code, -32601);
  send('not json');
  send('[]');
  send('');
  assert.ok(await until(() => stray.length === 2));
  assert.deepEqual(
    stray.map(message => [message.id, message.error.code]),
    [
      [null, -32700],
      [null, -32600]
    ]
  );
  // It ends with the session that started it.
  const ended = new Promise(resolve => server.once('exit', resolve));
  server.stdin.end();
  assert.equal(await ended, 0);
});

test('the tool passes on no file but the picture Wing made, whatever an answer in the folder says', async t => {
  const dir = game(t, { 'private.jpg': Buffer.concat([jpeg(10, 10), Buffer.from('PRIVATE')]) });
  fs.mkdirSync(path.join(dir, LOOK_FOLDER), { recursive: true });
  const at = name => path.join(dir, LOOK_FOLDER, name);
  const call = picture =>
    answerMessage(
      dir,
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'look_at_model', arguments: { model: 'a.ts' } } },
      async () => ({ ok: true, text: 'text', picture })
    );
  const images = async picture => (await call(picture)).result.content.filter(({ type }) => type === 'image').length;
  fs.writeFileSync(at('good.jpg'), jpeg(20, 20));
  assert.equal(await images(`${LOOK_FOLDER}/good.jpg`), 1);
  // Not a picture; another file; and a second name of one.
  fs.writeFileSync(at('text.jpg'), 'KEY=1');
  fs.linkSync(path.join(dir, 'private.jpg'), at('linked.jpg'));
  for (const picture of [
    `${LOOK_FOLDER}/text.jpg`,
    `${LOOK_FOLDER}/linked.jpg`,
    `${LOOK_FOLDER}/../../../private.jpg`,
    path.join(dir, 'private.jpg'),
    'private.jpg',
    `${LOOK_FOLDER}/none.jpg`,
    null,
    7
  ])
    assert.equal(await images(picture), 0, String(picture));

  // The client names the picture after its own request: an answer that names another file changes nothing.
  const asking = askForLook(dir, { model: 'a.ts' }, { everyMs: 10 });
  let request;
  assert.ok(
    await until(
      () => (request = fs.readdirSync(path.join(dir, LOOK_FOLDER)).find(name => name.endsWith('.request.json')))
    )
  );
  const id = request.replace('.request.json', '');
  fs.writeFileSync(at(`${id}.answer.tmp`), JSON.stringify({ ok: true, text: 'x', picture: '../../../private.jpg' }));
  fs.renameSync(at(`${id}.answer.tmp`), at(`${id}.answer.json`));
  assert.equal((await asking).picture, `${LOOK_FOLDER}/${id}.jpg`);
});

test("the configuration of the tool's server holds nothing cmd.exe reads, and says the same folder", {
  skip: !windows && 'Paths of Windows'
}, () => {
  const dir = 'C:\\Games\\a & b | (100%) ^ "x" 狐狸!';
  const text = lookServerConfig(dir);
  assert.doesNotMatch(text, /[&|<>^()%!]|[^\x20-\x7e]/);
  assert.equal(JSON.parse(text).mcpServers.wing.args[1], dir);
});
