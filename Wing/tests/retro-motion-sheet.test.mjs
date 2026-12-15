// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { expressionFixture } from './retro-expression-fixture.mjs';
import { proposeMotion } from '../server/retro-motion.mjs';
import { decodePng } from '../server/motionforge/lib/png.mjs';
import { fillTriangle } from '../server/motionforge/lib/inspect.mjs';

const request = {
  version: 'v1',
  slotId: 'face',
  mode: 'ai',
  duration: 1,
  reference: 'idle',
  bone: 'head',
  name: 'nod',
  prompt: 'slight nod',
  visual: 'preview'
};
function source() {
  const { document, atlasText, png } = expressionFixture();
  document.events = { cue: {} };
  document.animations.idle.events = [{ time: 0.5, name: 'cue', string: 'private-event' }];
  return {
    document,
    atlasText,
    slotId: 'face',
    version: 'v1',
    pages: { 'face.png': 'data:image/png;base64,' + png.toString('base64') }
  };
}
function provider(sent, brain = 'openai') {
  return {
    loadRawConfig: () => ({
      preferredBrain: brain,
      [brain]: { baseUrl: 'https://example.invalid', textModel: 'vision', apiKey: 'fixture-credential' }
    }),
    pickAvailableLlm: () => brain,
    generateMultimodalText: async data => {
      sent.push(data);
      return {
        text: JSON.stringify({
          summary: '第 3 帧低头，随后回弹。',
          keys: [
            { at: 0.25, pose: { b1: { rotate: -12 } } },
            { at: 0.75, pose: { b1: { rotate: 4 } } }
          ]
        })
      };
    }
  };
}
test('preview measures the saved picture locally and the confirmed request sends only that PNG with joint samples', async () => {
  const input = source(),
    before = structuredClone(input),
    sent = [],
    model = provider(sent);
  const preview = await proposeMotion(request, input, model);
  assert.equal(sent.length, 0);
  assert.match(preview.digest, /^[0-9a-f]{64}$/);
  const image = decodePng(Buffer.from(preview.sheet.split(',')[1], 'base64'));
  assert.deepEqual([image.width, image.height], [1000, 720]);
  assert.equal(preview.frames.length, 8);
  assert.equal(preview.frames[0].time, 0);
  assert.equal(preview.frames[7].time, 1);
  assert.ok(preview.frames[3].y < preview.frames[0].y);
  assert.ok(preview.frames[0].children.length);
  const draft = await proposeMotion({ ...request, visual: preview.digest }, input, model);
  assert.equal(sent.length, 1);
  const [call] = sent;
  assert.equal(call.strictProvider, true);
  assert.equal(call.providerOverride, 'openai');
  assert.equal(call.attachments.length, 1);
  assert.equal(call.attachments[0].dataUrl, preview.sheet);
  assert.deepEqual(JSON.parse(call.userPrompt).frames, preview.frames);
  assert.doesNotMatch(call.userPrompt, /private-event|png|atlas|games-live|example.invalid/);
  assert.notEqual(draft.comparison.sheet, preview.sheet);
  assert.equal(draft.comparison.frames[0].y, preview.frames[0].y);
  assert.equal(draft.comparison.clipped, false);
  assert.deepEqual(draft.animation.events, input.document.animations.idle.events);
  assert.deepEqual(input, before);
});
test('visual consent is bound to the displayed artwork, request, provider and revision', async () => {
  const input = source(),
    sent = [],
    model = provider(sent);
  const { digest } = await proposeMotion(request, input, model);
  const confirmed = { ...request, visual: digest };
  for (const patch of [{ prompt: 'other' }, { name: 'different' }, { bone: 'root' }]) {
    await assert.rejects(proposeMotion({ ...confirmed, ...patch }, input, model), { code: 'MOTION_PREVIEW_STALE' });
  }
  await assert.rejects(proposeMotion(confirmed, input, provider(sent, 'gemini')), { code: 'MOTION_PREVIEW_STALE' });
  await assert.rejects(proposeMotion(confirmed, { ...input, version: 'v2' }, model), { code: 'RIG_CONFLICT' });
  input.document.animations.idle.bones.head.translatey[1].value = 8;
  await assert.rejects(proposeMotion(confirmed, input, model), { code: 'MOTION_PREVIEW_STALE' });
  assert.equal(sent.length, 0);
});
test('no arbitrary images, missing textures, empty poses, invented skins or silent text fallback', async () => {
  const input = source(),
    sent = [],
    model = provider(sent);
  for (const patch of [
    { visual: true },
    { reference: undefined },
    { skin: 'missing' },
    { image: 'data:image/png;base64,AA==' }
  ]) {
    await assert.rejects(proposeMotion({ ...request, ...patch }, input, model), { status: 400 });
  }
  await assert.rejects(proposeMotion(request, { ...input, pages: {} }, model), { code: 'MOTION_SHEET' });
  await assert.rejects(proposeMotion(request, input, provider(sent, 'deepseek')), { code: 'MOTION_VISION' });
  await assert.rejects(
    proposeMotion(request, input, { ...provider(sent, 'local-cli'), resolveLocalClis: () => [{ id: 'claude' }] }),
    { code: 'MOTION_VISION' }
  );
  delete input.document.expressions;
  input.document.skins = [];
  await assert.rejects(proposeMotion(request, input, model), { code: 'MOTION_SHEET' });
  assert.equal(sent.length, 0);
});

// Exercise the real local transport without invoking an installed assistant. The child records
// only the digest and call shape, never the image, prompt or ambient configuration.
test('Codex receives exactly the approved PNG in isolation and the directory is removed on success and failure', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-motion-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const entry = path.join(dir, 'agent.mjs');
  const binaryPath = path.join(dir, process.platform === 'win32' ? 'codex.cmd' : 'codex');
  const log = path.join(dir, 'calls.jsonl');
  fs.writeFileSync(
    entry,
    `
 import fs from 'node:fs';
 import {createHash} from 'node:crypto';
 const args=process.argv.slice(2);
 const pictures=args.flatMap((arg,i)=>args[i-1]==='--image'?[createHash('sha256').update(fs.readFileSync(arg)).digest('hex')]:[]);
 let prompt='';
 for await(const chunk of process.stdin)prompt+=chunk;
 const record={pictures,cwd:process.cwd(),args,hasFrames:prompt.includes('"frames"'),hasPrivate:prompt.includes('private-event')};
 const log=new URL('calls.jsonl',import.meta.url);
 const failed=fs.existsSync(log);
 fs.appendFileSync(log,JSON.stringify(record)+'\\n');
 if(failed)process.exit(1);
 const text=JSON.stringify({summary:'第 3 帧低头。',keys:[{at:0.25,pose:{b1:{rotate:-4}}},{at:0.75,pose:{b1:{rotate:2}}}]});
 fs.writeFileSync(args[args.indexOf('--output-last-message')+1],text);
 console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text}}));
 console.log(JSON.stringify({type:'turn.completed'}));
 `
  );
  const run = '"' + process.execPath + '" "' + entry + '"';
  fs.writeFileSync(
    binaryPath,
    process.platform === 'win32' ? '@' + run + ' %*\r\n' : '#!/bin/sh\nexec ' + run + ' "$@"\n',
    { mode: 0o755 }
  );
  const input = source();
  const sent = [];
  const model = { ...provider(sent, 'local-cli'), resolveLocalClis: () => [{ id: 'codex', binaryPath }] };
  const preview = await proposeMotion(request, input, model);
  assert.ok(!fs.existsSync(log));
  const confirmed = { ...request, visual: preview.digest };
  const draft = await proposeMotion(confirmed, input, model);
  assert.equal(draft.reference, request.reference);
  await assert.rejects(proposeMotion(confirmed, input, model), { code: 'MOTION_VISION_FAILED' });
  const calls = fs
    .readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line));
  assert.equal(calls.length, 2);
  const expected = createHash('sha256')
    .update(Buffer.from(preview.sheet.split(',')[1], 'base64'))
    .digest('hex');
  for (const { args, pictures, cwd, hasFrames, hasPrivate } of calls) {
    assert.deepEqual(pictures, [expected]);
    assert.equal(hasPrivate, false);
    assert.equal(hasFrames, true);
    assert.equal(fs.existsSync(cwd), false);
    assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
    assert.ok(args.includes('--ephemeral'));
    assert.ok(args.includes('mcp_servers={}'));
  }
  assert.deepEqual(sent, []);
});

test('supported API transports deliver the approved picture without rereading a changed destination', async t => {
  const { MultimodalByokHub } = await import('../server/multimodal-byok.mjs');
  const input = source();
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const parts = [];
    for await (const chunk of req) parts.push(chunk);
    requests.push(JSON.parse(Buffer.concat(parts).toString()));
    const text = JSON.stringify({
      summary: '第 3 帧低头。',
      keys: [
        { at: 0.25, pose: { b1: { rotate: -4 } } },
        { at: 0.75, pose: { b1: { rotate: 2 } } }
      ]
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        choices: [{ message: { content: text } }],
        content: [{ type: 'text', text }],
        candidates: [{ content: { parts: [{ text }] } }]
      })
    );
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  for (const providerName of ['openai', 'claude', 'gemini']) {
    const config = {
      preferredBrain: providerName,
      [providerName]: { baseUrl: 'http://127.0.0.1:' + server.address().port, textModel: 'vision', apiKey: 'fixture' }
    };
    let reads = 0;
    const model = {
      loadRawConfig() {
        if (++reads > 2) throw Error('config changed');
        return config;
      },
      pickAvailableLlm: () => providerName,
      generateMultimodalText: MultimodalByokHub.prototype.generateMultimodalText
    };
    const preview = await proposeMotion(request, input, model);
    await proposeMotion({ ...request, visual: preview.digest }, input, model);
    assert.equal(requests.length, 1);
    const body = requests.shift();
    if (providerName === 'openai') assert.equal(body.messages[1].content[1].image_url.url, preview.sheet);
    if (providerName === 'claude') assert.equal(body.messages[0].content[0].source.data, preview.sheet.split(',')[1]);
    if (providerName === 'gemini')
      assert.equal(body.contents[0].parts[1].inline_data.data, preview.sheet.split(',')[1]);
  }
});

test('selected wardrobe and a changed provider endpoint both invalidate consent', async () => {
  const input = source(),
    sent = [],
    model = provider(sent);
  const costume = structuredClone(input.document.skins[0]);
  costume.name = 'second';
  costume.attachments.face.face.width = 84;
  input.document.skins.push(costume);
  const ordinary = await proposeMotion(request, input, model);
  const other = await proposeMotion({ ...request, skin: 'second' }, input, model);
  assert.equal(other.review.skin, 'second');
  assert.notEqual(ordinary.sheet, other.sheet);
  await assert.rejects(proposeMotion({ ...request, skin: 'second', visual: ordinary.digest }, input, model), {
    code: 'MOTION_PREVIEW_STALE'
  });
  const settings = model.loadRawConfig();
  settings.openai.baseUrl = 'https://changed.invalid';
  await assert.rejects(
    proposeMotion({ ...request, visual: ordinary.digest }, input, { ...model, loadRawConfig: () => settings }),
    { code: 'MOTION_PREVIEW_STALE' }
  );
  assert.equal(sent.length, 0);
});

test('confirming an old preview cannot send an image through a different API account', async () => {
  const sent = [];
  const model = provider(sent);
  const config = model.loadRawConfig();
  model.loadRawConfig = () => config;
  const input = source();
  const first = await proposeMotion(request, input, model);
  const same = await proposeMotion(request, input, model);
  assert.equal(same.digest, first.digest);
  config.openai.apiKey = 'replacement-credential';
  await assert.rejects(proposeMotion({ ...request, visual: first.digest }, input, model), {
    code: 'MOTION_PREVIEW_STALE'
  });
  assert.equal(sent.length, 0);
  const changed = await proposeMotion(request, input, model);
  assert.notEqual(changed.digest, first.digest);
  assert.doesNotMatch(JSON.stringify(changed), /replacement-credential|fixture-credential/);
  await proposeMotion({ ...request, visual: changed.digest }, input, model);
  assert.equal(sent.length, 1);
});

test('the displayed API destination excludes secrets, paths, queries, fragments and URL credentials', async () => {
  const sent = [];
  const model = provider(sent);
  const config = model.loadRawConfig();
  model.loadRawConfig = () => config;
  const input = source();
  config.openai.baseUrl =
    'https://private-user:private-password@gateway.invalid:8443/private-path?token=private-query#private-hash';
  config.openai.textModel = 'vendor/vision-3.1';
  const result = await proposeMotion(request, input, model);
  assert.equal(result.provider, 'openai');
  assert.equal(result.origin, 'https://gateway.invalid:8443');
  assert.equal(result.model, 'vendor/vision-3.1');
  assert.doesNotMatch(JSON.stringify(result), /fixture-credential|private-(?:user|password|path|query|hash)/);
  config.openai.baseUrl = 'https://gateway.invalid:8443/changed-path';
  await assert.rejects(proposeMotion({ ...request, visual: result.digest }, input, model), {
    code: 'MOTION_PREVIEW_STALE'
  });
  config.openai.textModel = 'vision?key=private-query';
  await assert.rejects(proposeMotion(request, input, model), { code: 'MOTION_VISION' });
  config.openai.textModel = config.openai.apiKey;
  await assert.rejects(proposeMotion(request, input, model), { code: 'MOTION_VISION' });
  config.openai.textModel = 'vision';
  config.openai.baseUrl = 'file:///private-path';
  await assert.rejects(proposeMotion(request, input, model), { code: 'MOTION_VISION' });
  assert.equal(sent.length, 0);
});

test('a motion sheet blends shared diagonal pixels once for either triangle winding without changing legacy captures', () => {
  const source = { width: 1, height: 1, data: Uint8Array.from([255, 255, 255, 128]) };
  const draw = (mode, clockwise, halfOpen) => {
    const data = Buffer.alloc(5 * 5 * 4).fill(Buffer.from([42, 48, 63, 255]));
    for (const p of [
      [0, 0, 5, 0, 5, 5],
      [0, 0, 5, 5, 0, 5]
    ]) {
      const points = clockwise ? p : [p[0], p[1], p[4], p[5], p[2], p[3]];
      fillTriangle({ width: 5, height: 5, data }, source, points, [0, 0, 1, 0, 1, 1], [1, 1, 1, 1], mode, halfOpen);
    }
    return Array.from(data.filter((_, i) => i % 4 === 0));
  };
  for (const mode of ['normal', 'additive', 'screen']) {
    const expected = mode === 'additive' ? 170 : 149;
    for (const clockwise of [true, false]) {
      assert.deepEqual(draw(mode, clockwise, true), Array(25).fill(expected));
      assert.equal(draw(mode, clockwise, undefined)[12], mode === 'additive' ? 255 : 202);
    }
  }
});

test('a reference the editor cannot copy is rejected before any model call', async () => {
  const sent = [];
  for (const reference of ['x'.repeat(81), 'original ']) {
    const input = source();
    input.document.animations[reference] = input.document.animations.idle;
    for (const visual of ['preview', undefined]) {
      await assert.rejects(proposeMotion({ ...request, reference, visual }, input, provider(sent)), { status: 400 });
    }
  }
  assert.deepEqual(sent, []);
});

test('visual correction uses the same camera and exact cue times even when the new peak moves', async () => {
  const input = source(),
    sent = [],
    model = provider(sent);
  const original = input.document.animations.idle;
  original.bones.head.rotate = [{}, { time: 0.08, value: -4 }, { time: 0.379, value: 25 }, { time: 1 }];
  original.events[0].time = 0.391;
  const preview = await proposeMotion(request, input, model);
  const draft = await proposeMotion({ ...request, visual: preview.digest }, input, model);
  assert.deepEqual(
    preview.frames.map(f => f.time),
    draft.comparison.frames.map(f => f.time)
  );
  assert.ok(preview.frames.some(f => Math.abs(f.time - 0.391) < 1e-6));
  assert.ok(preview.frames.some(f => Math.abs(f.time - (0.391 - 1 / 60)) < 1e-6));
  const context = JSON.parse(sent[0].userPrompt).reference;
  assert.equal(context.direction.peakTime, 0.379);
  assert.equal(context.direction.marks.length, 8);
  assert.doesNotMatch(JSON.stringify(context), /private-event|cue|head|left|png/);
  assert.deepEqual(draft.animation.events, original.events);
});
