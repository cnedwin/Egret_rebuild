// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createPlayerAssets } from '../project/player-text-assets.mjs';
import { PART_BYTES, rawPart } from './asset-layout.mjs';
import { createHarmonySession } from './session.mjs';
import { createHarmonyAssetReads } from './asset-reads.mjs';
import { stageRawAssets } from './packaged-assets.mjs';

function services(manifest) {
  const life = new AbortController();
  const reader = createHarmonyAssetReads(manifest, (id, status) => textResult(id, status));
  const { assets, textResult } = createPlayerAssets(reader.bridge, life.signal);
  return { reader, assets, life };
}

const resource = 'asset-' + 'a'.repeat(64) + '.data';

test('the packaged rawfile layout honors the same manifest for text, whole binary and chunk reads', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'egret-harmony-assets-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const raw = path.join(dir, 'raw');
  await mkdir(raw);
  const label = 'x'.repeat(PART_BYTES - 1) + '白鹭😀';
  const files = { 'name.txt': Buffer.from(label), 'empty.bin': Buffer.alloc(0), 'large.bin': Buffer.alloc(4 * PART_BYTES + 3, 247) };
  for (const [name, bytes] of Object.entries(files)) await writeFile(path.join(dir, name), bytes);
  await stageRawAssets(raw, Object.keys(files).map(name => ({ name, source: path.join(dir, name) })));
  const manifest = JSON.parse(await readFile(path.join(raw, 'assets.json'), 'utf8'));
  assert.equal(manifest['large.bin'].bytes, 262147);
  await assert.rejects(readFile(path.join(raw, manifest['large.bin'].resource)), { code: 'ENOENT' });
  const { reader, assets } = services(manifest);
  async function pump() {
    const jobs = reader.pull(1);
    assert.equal(jobs.length, 1);
    const [{ id, resource }] = jobs;
    const part = await readFile(path.join(raw, resource));
    assert.ok(part.length <= PART_BYTES);
    reader.deliver(id, Uint8Array.from(part).buffer);
    return resource;
  }
  const text = assets.readText('name.txt');
  await pump(); await pump();
  assert.equal(await text, label);
  const binary = assets.readBytes('name.txt');
  await pump(); await pump();
  assert.deepEqual(await binary, Uint8Array.from(files['name.txt']));
  assert.deepEqual(await assets.readBytes('empty.bin'), new Uint8Array(0));
  assert.equal(await assets.readText('empty.bin'), '');
  assert.equal((await assets.readChunks('empty.bin').next()).done, true);
  await assert.rejects(assets.readBytes('large.bin'), RangeError);
  await assert.rejects(assets.readText('__proto__'), { name: 'NotFoundError' });
  const chunks = assets.readChunks('large.bin');
  const joined = [];
  for (let offset = 0; offset < files['large.bin'].length; offset += PART_BYTES) {
    const next = chunks.next();
    assert.equal(await pump(), rawPart(manifest['large.bin'], offset));
    joined.push((await next).value);
  }
  assert.equal((await chunks.next()).done, true);
  assert.deepEqual(Buffer.concat(joined), files['large.bin']);
  const from=PART_BYTES+23,count=PART_BYTES+100;
  const ranged=assets.readRangeChunks('large.bin',from,count),rangeParts=[];
  let part=ranged.next();assert.equal(await pump(),rawPart(manifest['large.bin'],PART_BYTES));rangeParts.push((await part).value);
  part=ranged.next();assert.equal(await pump(),rawPart(manifest['large.bin'],2*PART_BYTES));rangeParts.push((await part).value);
  assert.equal((await ranged.next()).done,true);
  assert.deepEqual(Buffer.concat(rangeParts),files['large.bin'].subarray(from,from+count));
  assert.deepEqual(rangeParts.map(p=>p.byteLength),[PART_BYTES-23,123]);
});

test('late results after cancel or close are discarded; retries have independent IDs', async () => {
  const { assets, reader, life } = services({ map: { resource, bytes: PART_BYTES + 2 } });
  const signal = new AbortController();
  const first = assets.readChunks('map', signal.signal);
  const firstPart = first.next();
  const [{ id: firstId }] = reader.pull(8);
  reader.deliver(firstId, new Uint8Array(PART_BYTES).fill(9).buffer);
  assert.equal((await firstPart).value.length, PART_BYTES);
  const interrupted = first.next();
  assert.deepEqual(reader.pull(8).map(r => r.id), [firstId]);
  signal.abort();
  await assert.rejects(interrupted, { name: 'AbortError' });
  const retry = assets.readBytes('map');
  const [{ id: retryId }] = reader.pull(8);
  assert.notEqual(retryId, firstId);
  reader.deliver(firstId, new ArrayBuffer(2));
  reader.deliver(retryId, new Uint8Array(PART_BYTES).fill(1).buffer);
  assert.deepEqual(reader.pull(8).map(r => r.id), [retryId]);
  reader.deliver(retryId, new Uint8Array([2,3]).buffer);
  const bytes = await retry;
  assert.deepEqual([...bytes.slice(-3)], [1,2,3]);
  const closing = assets.readText('map');
  const [{ id }] = reader.pull(8);
  life.abort();
  await assert.rejects(closing, { name: 'AbortError' });
  reader.deliver(id, new ArrayBuffer(PART_BYTES));
  assert.deepEqual(reader.pull(8), []);
});

test('truncated, overlong, unreadable and malformed parts fail without consuming later requests', async () => {
  const { assets, reader } = services({ map: { resource, bytes: 2 } });
  for (const data of [null, new ArrayBuffer(1), new ArrayBuffer(3)]) {
    const pending = assets.readChunks('map').next();
    const [{ id }] = reader.pull(8);
    reader.deliver(id, data);
    await assert.rejects(pending, { name: 'NotReadableError' });
  }
  const invalid = assets.readText('map');
  const [{ id }] = reader.pull(8);
  reader.deliver(id, new Uint8Array([0xc0,0x80]).buffer);
  await assert.rejects(invalid, TypeError);

  const pending = Array.from({ length: 8 }, () => assets.readBytes('map'));
  await assert.rejects(assets.readBytes('map'), RangeError);
  assert.equal(reader.pull(0).length, 0);
  const first = reader.pull(3);
  const rest = reader.pull(8);
  assert.equal(first.length, 3);
  assert.equal(rest.length, 5);
  for (const { id } of [...first, ...rest]) reader.deliver(id, new Uint8Array([42,17]).buffer);
  for (const bytes of await Promise.all(pending)) assert.deepEqual([...bytes], [42,17]);
});

test('optional direct bytes obey the same whole and chunk result limits as Base64', async () => {
  let textResult, captured;
  const accepted = id => { captured = id; return true; };
  let result;
  const bridge = { readBytes: accepted, openChunks: accepted, nextChunk: accepted,
    takeBytesResult: () => result, takeTextResult: () => { throw Error('unexpected string conversion'); }, cancelReadText() {} };
  const api = createPlayerAssets(bridge, new AbortController().signal);
  textResult = api.textResult;
  for (const [size, chunk] of [[256 * 1024 + 1, false], [PART_BYTES + 1, true], [0, true]]) {
    const promise = chunk ? api.assets.readChunks('x').next() : api.assets.readBytes('x');
    result = new Uint8Array(size);
    textResult(captured, '');
    await assert.rejects(promise, size ? RangeError : /Missing project asset chunk/);
  }
});

test('frame publishes only changed atlas ownership and a new renderer receives the current complete atlas', async () => {
  const page = (slot, value) => ({
    slot, source: {}, width: 1, height: 1, worldColor: true,
    pixels: () => new Uint8Array([value, 0, 0, 255])
  });
  const hero = page(1, 24), shield = page(9, 40), replacement = page(9, 96);
  let pages = [hero];
  const session = createHarmonySession(async () => ({
    width: 20, height: 20, pages,
    currentPages: () => pages,
    capture: () => ({
      profile: 'egret.shared-frame2d/1', colorRecipe: 'egret.linear-srgb-pma/1',
      targetRepresentation: 'egret.srgb-pma8-target/1', width: 20, height: 20, outputAlpha: 'opaque',
      clearColor: 0, clearAlpha: 1, commands: [], regions: [], pages: [], materials: []
    }),
    close: async () => {}
  }));
  await session.ready;
  const summary = changes => changes.map(change => change.release ? [change.slot, 'release'] :
    [change.slot, new Uint8Array(change.data)[0]]);
  assert.deepEqual(summary(session.pages()), [[1, 24]]);
  assert.ok(session.frame(0) instanceof ArrayBuffer);
  pages = [hero, shield];
  const addition = session.frame(1);
  assert.ok(addition.packet instanceof ArrayBuffer);
  assert.deepEqual(summary(addition.pages), [[9, 40]]);
  assert.ok(session.frame(2) instanceof ArrayBuffer);
  pages = [hero, replacement];
  assert.deepEqual(summary(session.frame(3).pages), [[9, 'release'], [9, 96]]);
  assert.deepEqual(summary(session.pages()), [[1, 24], [9, 96]]);
  pages = [hero];
  assert.deepEqual(summary(session.frame(4).pages), [[9, 'release']]);
  assert.deepEqual(summary(session.pages()), [[1, 24]]);
  await session.close();
});
