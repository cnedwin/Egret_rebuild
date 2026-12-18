// SPDX-License-Identifier: Apache-2.0
// Asset bundles: writing, reading the index, slicing and checking entries,
// planning ranges, and fetching over HTTP with and without byte ranges.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planAssetBundleRanges, readAssetBundleIndex, sliceAssetBundle, writeAssetBundle } from '@egret/engine/kit';
import { openBrowserAssetBundle } from '@egret/engine/web/kit';

const bytes = (n, seed) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 255);
const INPUTS = [
  { name: 'models/hero-high.glb', bytes: bytes(5000, 1), type: 'model/gltf-binary', tags: ['hero', 'high'] },
  { name: 'models/hero-low.glb', bytes: bytes(1203, 2), type: 'model/gltf-binary', tags: ['hero', 'low'] },
  { name: 'art/hall.webp', bytes: bytes(77, 3), type: 'image/webp', tags: ['scene'] },
  { name: 'sound/step.wav', bytes: bytes(0, 4) }
];

test('AB01 a bundle holds every entry in order, aligned, and gives each back checked', () => {
  const file = writeAssetBundle(INPUTS);
  const index = readAssetBundleIndex(file);
  assert.equal(index.size, file.length);
  assert.deepEqual(
    index.entries.map(e => e.name),
    INPUTS.map(i => i.name)
  );
  for (const entry of index.entries) assert.equal(entry.offset % 4, 0);
  for (const input of INPUTS) assert.deepEqual(sliceAssetBundle(index, input.name, file), input.bytes);
  assert.equal(index.entries[3].type, 'application/octet-stream');
  assert.deepEqual(index.entries[0].tags, ['hero', 'high']);
  const broken = file.slice();
  broken[index.entries[0].offset + 10] ^= 1;
  assert.throws(() => sliceAssetBundle(index, 'models/hero-high.glb', broken), { code: 'ASSET_BUNDLE_CHECK_FAILED' });
  assert.throws(() => sliceAssetBundle(index, 'nothing', file), { code: 'ASSET_BUNDLE_ENTRY_MISSING' });
});

test('AB02 bad inputs and bad files are refused', () => {
  for (const inputs of [
    [],
    [{ name: '../x', bytes: bytes(1, 1) }],
    [{ name: 'a', bytes: [1] }],
    [INPUTS[0], INPUTS[0]]
  ])
    assert.throws(() => writeAssetBundle(inputs), { code: 'ASSET_BUNDLE_INVALID' });
  assert.throws(() => readAssetBundleIndex(bytes(64, 9)), { code: 'ASSET_BUNDLE_FORMAT_INVALID' });
  const file = writeAssetBundle(INPUTS);
  assert.throws(() => readAssetBundleIndex(file.subarray(0, 20)), { code: 'ASSET_BUNDLE_FORMAT_INVALID' });
});

test('AB03 ranges join neighbours and keep distant entries apart', () => {
  const index = readAssetBundleIndex(writeAssetBundle(INPUTS));
  const near = planAssetBundleRanges(index, ['art/hall.webp', 'models/hero-high.glb']);
  assert.equal(near.length, 1);
  assert.deepEqual(near[0].names, ['models/hero-high.glb', 'art/hall.webp']);
  const apart = planAssetBundleRanges(index, ['models/hero-high.glb', 'art/hall.webp'], 0);
  assert.equal(apart.length, 2);
});

// A host over the bytes of a file: with ranges or without.
function host(file, { ranges = true } = {}) {
  const log = [];
  const fetch = async (url, init = {}) => {
    const range = init.headers?.Range;
    log.push(range ?? 'whole');
    if (ranges && range) {
      const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(range);
      const start = Number(a),
        end = Math.min(Number(b), file.length - 1);
      const part = file.slice(start, end + 1);
      return new Response(part, { status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${file.length}` } });
    }
    return new Response(file.slice(), { status: 200 });
  };
  return { fetch, log };
}

test('AB04 over a host that serves ranges only the index and the entries asked for are fetched', async () => {
  const big = [...INPUTS, { name: 'models/far.glb', bytes: bytes(200000, 5), tags: ['high'] }];
  const file = writeAssetBundle(big);
  const { fetch, log } = host(file);
  const bundle = await openBrowserAssetBundle('pack.bin', { fetch });
  assert.equal(bundle.ranged, true);
  assert.deepEqual(
    bundle.entries('hero').map(e => e.name),
    ['models/hero-high.glb', 'models/hero-low.glb']
  );
  assert.deepEqual(
    bundle.entries('high').map(e => e.name),
    ['models/hero-high.glb', 'models/far.glb']
  );
  const got = await bundle.read(['models/hero-low.glb', 'art/hall.webp']);
  assert.deepEqual(got.get('models/hero-low.glb'), big[1].bytes);
  assert.deepEqual(got.get('art/hall.webp'), big[2].bytes);
  assert.ok(bundle.transferred < file.length / 2, `${bundle.transferred} of ${file.length}`);
  assert.equal(log.length, 2, 'the head, then one range for two neighbours');
  assert.deepEqual(await bundle.get('models/far.glb'), big[4].bytes);
});

test('AB05 a host that ignores ranges gives the whole file once, and that is kept', async () => {
  const file = writeAssetBundle(INPUTS);
  const { fetch, log } = host(file, { ranges: false });
  const bundle = await openBrowserAssetBundle('pack.bin', { fetch });
  assert.equal(bundle.ranged, false);
  assert.deepEqual(await bundle.get('art/hall.webp'), INPUTS[2].bytes);
  assert.deepEqual(await bundle.get('models/hero-high.glb'), INPUTS[0].bytes);
  assert.equal(log.length, 1);
  const missing = { fetch: async () => new Response('', { status: 404 }) };
  await assert.rejects(openBrowserAssetBundle('gone.bin', missing), { code: 'ASSET_BUNDLE_FETCH_FAILED' });
  await assert.rejects(openBrowserAssetBundle('', {}), { code: 'ASSET_BUNDLE_INVALID' });
});

// Break caught: a bundle shorter than the first range asked for refused whenever the host's answer carries no readable
// Content-Range (another origin that does not expose it), and a request for the empty range of an empty entry.
test('AB06 a short answer to the first range opens the bundle without a readable Content-Range', async () => {
  const file = writeAssetBundle(INPUTS);
  for (const header of [undefined, 'garbage', 'bytes */' + file.length]) {
    const log = [];
    const fetch = async (url, init = {}) => {
      const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(init.headers.Range);
      log.push([Number(a), Number(b)]);
      const part = file.slice(Number(a), Number(b) + 1);
      return new Response(part, { status: 206, headers: header ? { 'Content-Range': header } : {} });
    };
    const bundle = await openBrowserAssetBundle('pack.bin', { fetch });
    assert.equal(bundle.ranged, true, String(header));
    assert.deepEqual(log, [[0, 64 * 1024 - 1]], 'one request holds the header and the index: ' + header);
    const got = await bundle.read(['models/hero-low.glb', 'art/hall.webp']);
    assert.deepEqual(got.get('models/hero-low.glb'), INPUTS[1].bytes);
    assert.deepEqual(got.get('art/hall.webp'), INPUTS[2].bytes);
  }
});

test('AB07 a short answer that does not hold the whole index is asked again for exactly the index, and judged', async () => {
  const file = writeAssetBundle(INPUTS);
  const index = readAssetBundleIndex(file);
  const head = index.entries[0].offset;
  // Served in pieces of 40 bytes with no Content-Range: the second, exact request is answered whole.
  const asked = [];
  const fetch = async (url, init = {}) => {
    const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(init.headers.Range);
    asked.push([Number(a), Number(b)]);
    const end = asked.length === 1 ? Math.min(Number(b), 39) : Number(b);
    return new Response(file.slice(Number(a), end + 1), { status: 206 });
  };
  const bundle = await openBrowserAssetBundle('pack.bin', { fetch });
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[1][0], 0);
  assert.ok(asked[1][1] + 1 <= head, 'exactly the header and the index');
  assert.deepEqual(
    bundle.entries().map(e => e.name),
    INPUTS.map(i => i.name)
  );
  // A file cut inside its index cannot be opened: the exact request is not answered in full.
  const cut = file.slice(0, 40);
  const cutFetch = async (url, init = {}) => {
    const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(init.headers.Range);
    return new Response(cut.slice(Number(a), Number(b) + 1), { status: 206 });
  };
  await assert.rejects(openBrowserAssetBundle('cut.bin', { fetch: cutFetch }), { code: 'ASSET_BUNDLE_RANGE_INVALID' });
});

test('AB08 an empty entry is given empty without a request, alone or with others', async () => {
  const file = writeAssetBundle(INPUTS);
  const index = readAssetBundleIndex(file);
  const empty = index.entries[3];
  const requests = [];
  const { fetch: served } = host(file);
  const fetch = async (url, init = {}) => {
    const range = init.headers?.Range;
    requests.push(range ?? 'whole');
    if (range) {
      const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(range);
      // A real host answers an empty range with 416.
      if (Number(b) < Number(a)) return new Response('', { status: 416 });
    }
    return served(url, init);
  };
  const bundle = await openBrowserAssetBundle('pack.bin', { fetch });
  const opened = requests.length;
  assert.equal(empty.size, 0);
  const alone = await bundle.get('sound/step.wav');
  assert.deepEqual(alone, new Uint8Array(0));
  assert.equal(requests.length, opened, 'no request for an empty range');
  // Distant from the other entry, so that the plan keeps them apart: the other is still fetched.
  const two = await bundle.read(['sound/step.wav', 'models/hero-high.glb']);
  assert.deepEqual(two.get('sound/step.wav'), new Uint8Array(0));
  assert.deepEqual(two.get('models/hero-high.glb'), INPUTS[0].bytes);
  assert.ok(requests.slice(opened).every(range => range === 'whole' || /^bytes=(\d+)-(\d+)$/.test(range)));
  assert.ok(requests.slice(opened).length <= 1);
  // A host that ignores Range is still asked nothing for the empty entry.
  const plain = host(file, { ranges: false });
  const whole = await openBrowserAssetBundle('pack.bin', { fetch: plain.fetch });
  assert.deepEqual(await whole.get('sound/step.wav'), new Uint8Array(0));
});
