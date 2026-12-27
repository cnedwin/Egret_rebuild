// SPDX-License-Identifier: Apache-2.0
// The parts of the shader panels that need no page: names, new files, words about cost, colours of the code.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkShaderSource } from '../server/shader-check.mjs';
import { declaredNames, glslTokens } from '../src/shader/glsl.ts';
import { requestPicture } from '../src/shader/sample.ts';
import {
  blankShader,
  copiesPerFrame,
  costNotes,
  exportName,
  freeName,
  fromHex,
  hex,
  rangeOf,
  repairBrief,
  shaderName,
  wornNote
} from '../src/shader/model.ts';
import {
  expectWrite,
  nextShaderRequest,
  replayShader,
  shaderReply,
  shaderSaved,
  wroteShader
} from '../src/shader/own-writes.ts';

test('a reloaded stage has one fresh deadline for the replacement texture request', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const previous = globalThis.window;
  globalThis.window = events;
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  const origin = 'https://stage.test';
  const requests = [];
  const source = { postMessage: data => requests.push(data) };
  const ready = () =>
    events.dispatchEvent(
      Object.assign(new Event('message'), {
        source,
        origin,
        data: { source: 'egret-wing-stage', type: 'ready' }
      })
    );
  const stage = { frame: { current: { contentWindow: source } }, origin };
  const controller = new AbortController();
  t.after(() => {
    controller.abort();
    for (const { port } of requests) port.close();
  });
  const load = () => requestPicture(stage, '/games-live/test/assets/sample.png', controller.signal);
  const result = load();
  t.mock.timers.tick(9000);
  ready();
  ready();
  assert.equal(requests.length, 2);
  t.mock.timers.tick(2000);
  const { port, requestId } = requests[1];
  port.postMessage({ requestId, width: 1, height: 1, pixels: new ArrayBuffer(4) });
  assert.equal((await result).pixels.byteLength, 4);
  const stalled = load();
  t.mock.timers.tick(9000);
  ready();
  t.mock.timers.tick(10000);
  await assert.rejects(stalled);
  assert.equal(requests.length, 4);
});

test('a new shader gets a file name and an export that JavaScript accepts', () => {
  assert.equal(shaderName(' Fire Ring '), 'fire-ring');
  assert.equal(shaderName('hitFlash2'), 'hit-flash2');
  for (const bad of ['', '2fast', '../x', 'a--b', 'é', '火', 'a'.repeat(41)]) assert.equal(shaderName(bad), null, bad);
  assert.equal(exportName('fire-ring'), 'fireRing');
  assert.equal(exportName('new'), 'newEffect');
  assert.equal(freeName('glow', ['src/shaders/Glow.ts', 'src/shaders/glow-2.ts']), 'glow-3');
});

test('a blank shader passes the check of the engine, as a material and as a filter', async () => {
  for (const kind of ['material', 'filter']) {
    const file = 'src/shaders/fire-ring.ts';
    const [item] = await checkShaderSource({
      dir: import.meta.dirname,
      file,
      source: blankShader('fire-ring', kind),
      vendorDir: fileURLToPath(new URL('../vendor', import.meta.url)),
      full: true
    });
    assert.deepEqual(item.problems, []);
    assert.equal(item.params.length, 2);
    assert.ok(Object.values(item.targets).every(one => one.ok));
  }
});

test('the code of a shader is coloured by what a word is, and nothing of it is lost', () => {
  const source =
    "createShader2D({ uniforms: { amount: { type: 'float' }, tone: {} }, textures: { mask: { wrap: 'a:b' } } })";
  const own = declaredNames(source);
  assert.deepEqual([...own], ['amount', 'tone', 'mask']);
  const code = '`// one\nvec4 customFragment(vec4 color) { return mix(texture(mask, uv), color, amount * 1.5e2); }`';
  const tokens = glslTokens(code, own);
  assert.equal(tokens.map(one => one.text).join(''), code);
  const kind = text => tokens.find(one => one.text === text)?.kind;
  assert.equal(kind('// one'), 'tok-comment');
  assert.equal(kind('vec4'), 'tok-word');
  assert.equal(kind('mix'), 'tok-call');
  assert.equal(kind('uv'), 'tok-engine');
  assert.equal(kind('mask'), 'tok-param');
  assert.equal(kind('1.5e2'), 'tok-number');
});

test('what a shader costs is told for the screen, for filters and for batches, in both languages', () => {
  const item = {
    kind: 'material',
    usesScreen: false,
    usesTime: false,
    textures: [],
    batching: { rowVectors: 2, perDraw: '512' }
  };
  const ids = more => costNotes({ ...item, ...more }).map(one => one.id);
  assert.deepEqual(ids({}), ['batch']);
  assert.deepEqual(ids({ usesScreen: true, usesTime: true }), ['screen', 'time']);
  assert.deepEqual(ids({ kind: 'filter' }), ['filter']);
  assert.ok(costNotes(item).every(one => one.text.zh.includes('512') && one.text.en.includes('512')));
  const frame = (draws, batches, screenCopies) => ({ draws, batches, screenCopies, programs: 1 });
  assert.equal(wornNote(null, frame(1, 1, 0)), null);
  assert.equal(wornNote(frame(9, 9, 0), frame(8, 8, 0)).zh, '用上以后，绘制次数没有增加。');
  assert.equal(wornNote(frame(9, 9, 0), frame(12, 10, 1)).zh, '用上以后，每帧多画 3 次，多了 1 批，多复制 1 张画面。');
  assert.match(wornNote(frame(9, 9, 0), frame(12, 10, 1)).en, /3 more draws a frame, 1 more batch, 1 more screen copy/);
  // The stage counts copies from its start: 60 in a second at 60 frames is one a frame.
  assert.equal(copiesPerFrame({ at: 0, copies: 100 }, { at: 1000, copies: 160 }, 60), 1);
  assert.equal(copiesPerFrame({ at: 0, copies: 100 }, { at: 1000, copies: 3 }, 60), 0);
  assert.equal(copiesPerFrame(undefined, { at: 1000, copies: 60 }, 60), 0);
});

test('sliders and colours follow what is declared', () => {
  assert.equal(hex(0x00ff08), '#00ff08');
  assert.equal(fromHex('#00ff08'), 0x00ff08);
  assert.deepEqual(rangeOf({ name: 'a', type: 'float', value: 2, min: 1, max: 4, step: 0.5 }), {
    min: 1,
    max: 4,
    step: 0.5
  });
  const open = rangeOf({ name: 'a', type: 'vec2', value: [-3, 9] });
  assert.ok(open.min <= -3 && open.max >= 9 && open.step > 0);
});

test('a request for a repair names file, line and column, and leaves warnings out', () => {
  const at = { path: 'src/shaders/a.ts', column: 3, message: { zh: '错', en: 'wrong' } };
  const brief = repairBrief('src/shaders/a.ts', [
    { ...at, line: 4, severity: 'error', code: 'UNKNOWN_NAME' },
    { ...at, line: 9, severity: 'warning', code: 'SLOW' }
  ]);
  assert.match(brief, /src\/shaders\/a\.ts:4:3 UNKNOWN_NAME 错/);
  assert.doesNotMatch(brief, /SLOW/);
});

test('only the news of the own write keeps the stage, and only once', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000 });
  const news = { reason: 'file-edited', projectId: 'game', operationId: 'first' };
  assert.equal(wroteShader(news), false);
  const first = expectWrite('game', 'first');
  assert.equal(wroteShader({ ...news, reason: 'layout' }), false);
  assert.equal(wroteShader({ ...news, projectId: 'different' }), false);
  assert.equal(wroteShader({ ...news, operationId: 'other-window' }), false);
  assert.equal(wroteShader({ ...news, operationId: undefined }), false);
  assert.equal(wroteShader(news), true);
  first(true);
  assert.equal(wroteShader(news), false);

  // The HTTP replies and the editor's event stream can arrive in different orders.
  const slow = expectWrite('game', 'slow');
  expectWrite('game', 'fast')(true);
  expectWrite('game', 'failed')(false);
  t.mock.timers.tick(60_000);
  assert.equal(wroteShader({ ...news, operationId: 'failed' }), false);
  assert.equal(wroteShader({ ...news, operationId: 'fast' }), true);
  assert.equal(wroteShader({ ...news, operationId: 'slow' }), true);
  slow(true);
  assert.equal(wroteShader({ ...news, operationId: 'slow' }), false);
});

function editFor(object) {
  const requestId = nextShaderRequest();
  const key = 'src/shaders/glow.ts';
  const request = { requestId, key, before: null };
  const message = { type: 'shader-apply', object, path: key, requestId };
  return { request, message };
}

test('a late failure on one object cannot lose the reply for another or replay a rejected effect', () => {
  for (const first of ['sun', 'moon']) {
    const sun = editFor('sun');
    const moon = editFor('moon');
    const pending = new Map([
      ['sun', sun],
      ['moon', moon]
    ]);
    let current = moon.request;
    for (const edit of first === 'sun' ? [sun, moon] : [moon, sun]) {
      const reply = shaderReply(pending, current, edit.message, edit === moon);
      assert.equal(reply, edit.request);
      if (reply === current) current = undefined;
    }
    assert.deepEqual([...pending.keys()], ['moon']);
    assert.equal(moon.saves, 1);
    assert.equal(shaderReply(pending, current, moon.message, false), undefined);
    assert.ok(pending.has('moon'));
  }
});

test('the same shader in an earlier layout need not have the values or pictures of this edit', () => {
  const message = { path: 'glow', values: { tone: [1, 2], amount: 0 }, textures: { map: 'stone' } };
  const kept = { shader: 'glow', shaderValues: { amount: 0, tone: [1, 2] }, shaderTextures: { map: 'stone' } };
  assert.equal(shaderSaved(message, kept), true);
  assert.equal(shaderSaved(message, { ...kept, shaderValues: { amount: 0, tone: [1, 3] } }), false);
  assert.equal(shaderSaved(message, { ...kept, shaderTextures: { map: 'wood' } }), false);
  assert.equal(shaderSaved({ path: 'glow' }, kept), false);
  assert.equal(shaderSaved({ path: 'glow' }, { shader: 'glow', shaderValues: {} }), true);
  assert.equal(shaderSaved({ path: null }, undefined), true);
});

test('a replay has its own id and ignores old positions and receipts, with path-only answers still accepted', () => {
  const edit = editFor('sun');
  const pending = new Map([['sun', edit]]);
  const old = edit.message;
  const place = { at: 'room:sun', looks: null };
  assert.equal(shaderReply(pending, edit.request, { ...old, requestId: old.requestId - 1, place }), undefined);
  assert.equal(edit.place, undefined);
  assert.equal(shaderReply(pending, edit.request, { ...old, place }), edit.request);
  const sent = replayShader(edit);
  assert.notEqual(sent.requestId, old.requestId);
  assert.equal(sent.requestId, edit.request.requestId);
  assert.deepEqual(sent.place, place);
  assert.equal(shaderReply(pending, edit.request, old, false), undefined);
  assert.equal(shaderReply(pending, edit.request, sent, true), edit.request);
  const legacy = editFor('lamp');
  assert.equal(shaderReply(new Map(), legacy.request, { path: legacy.request.key }, true), legacy.request);
  const drop = { ...legacy.request, drop: { key: legacy.request.key } };
  legacy.request.object = 'lamp';
  pending.set('lamp', legacy);
  assert.equal(shaderReply(pending, legacy.request, { path: legacy.request.key }, false), legacy.request);
  assert.equal(pending.has('lamp'), false);
  assert.equal(shaderReply(pending, drop, { ...legacy.message, object: 'sun' }, false), drop);
  assert.ok(pending.has('sun'));
});
