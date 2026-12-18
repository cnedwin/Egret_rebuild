// SPDX-License-Identifier: Apache-2.0
// The picture and sound services Wing calls, asked as their documentation stood on 18 December 2026: Gemini's Nano
// Banana 3, ElevenLabs' Eleven v4 and Volcengine's Seedream 5.5. These stand-ins keep what Wing sends and answer as the
// documents show; no request reaches a real service.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MultimodalByokHub, PROVIDER_CATALOG } from '../server/multimodal-byok.mjs';

/** A stand-in service: `answer(request)` gives `{ status, json }`, `{ bytes }`, or nothing for 404. */
async function standIn(t, answer) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    let json;
    try {
      json = raw.length ? JSON.parse(raw.toString('utf8')) : undefined;
    } catch {}
    const request = { method: req.method, url: req.url, headers: req.headers, raw, json };
    requests.push(request);
    const reply = await answer(request, `http://127.0.0.1:${server.address().port}`);
    if (!reply) {
      res.statusCode = 404;
      res.end('{"error":"not found"}');
      return;
    }
    res.statusCode = reply.status || 200;
    res.end(reply.bytes || JSON.stringify(reply.json ?? {}));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { base: `http://127.0.0.1:${server.address().port}`, requests };
}

/** A hub whose settings are these, in a home of its own; `save` replaces them. */
function hubWith(t, providers) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-media-'));
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const save = settings => fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify(settings));
  save(providers);
  const hub = new MultimodalByokHub();
  const project = path.join(home, 'games', 'probe');
  fs.mkdirSync(project, { recursive: true });
  return { hub, project, save };
}

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPEG = Buffer.from('ffd8ffe000104a464946', 'hex');
const ids = (provider, list) => PROVIDER_CATALOG.find(spec => spec.id === provider)[list].map(model => model.id);

test('Gemini draws a sprite with Nano Banana 3 on a transparent background, and keeps a JPEG as a JPEG', async t => {
  const service = await standIn(t, request => {
    if (!request.url.includes(':generateContent')) return;
    const jpeg = !request.json.generationConfig.imageConfig.background;
    return {
      json: {
        candidates: [
          {
            content: {
              parts: [
                { text: 'here it is' },
                {
                  inlineData: {
                    mimeType: jpeg ? 'image/jpeg' : 'image/png',
                    data: (jpeg ? JPEG : PNG).toString('base64')
                  }
                }
              ]
            }
          }
        ]
      }
    };
  });
  const { hub, project, save } = hubWith(t, { gemini: { apiKey: 'g', baseUrl: service.base } });
  const draw = () =>
    hub.generateSlotAsset({
      slotId: 'hero',
      label: '英雄',
      prompt: 'a hero',
      projectDir: project,
      providerOverride: 'gemini'
    });

  assert.deepEqual(ids('gemini', 'imageModels'), [
    'gemini-nano-banana-3',
    'gemini-nano-banana-2.1',
    'gemini-3-pro-image',
    'gemini-3.1-flash-lite-image'
  ]);
  const drawn = await draw();
  assert.match(drawn.provider, /gemini-nano-banana-3/);
  assert.match(drawn.url, /\/hero-\d+\.png$/);
  const asked = service.requests.at(-1);
  assert.equal(asked.url, '/models/gemini-nano-banana-3:generateContent');
  assert.equal(asked.headers['x-goog-api-key'], 'g');
  assert.deepEqual(asked.json.generationConfig, {
    responseModalities: ['TEXT', 'IMAGE'],
    imageConfig: { aspectRatio: '1:1', background: 'TRANSPARENT' }
  });
  assert.match(asked.json.contents[0].parts[0].text, /transparent background: a hero$/);

  // Nano Banana 2.1 takes no background: it draws on a dark one, and a picture it answers as a JPEG stays a JPEG.
  save({ gemini: { apiKey: 'g', baseUrl: service.base, imageModel: 'gemini-nano-banana-2.1' } });
  const older = await draw();
  assert.match(older.provider, /gemini-nano-banana-2\.1/);
  assert.match(older.url, /\/hero-\d+\.jpg$/);
  const file = path.join(project, 'assets', path.basename(older.url));
  assert.deepEqual(fs.readFileSync(file), JPEG);
  const plain = service.requests.at(-1).json;
  assert.deepEqual(plain.generationConfig.imageConfig, { aspectRatio: '1:1' });
  assert.match(plain.contents[0].parts[0].text, /dark clean background/);
});

test('ElevenLabs speaks with Eleven v4, its flagship, and offers Eleven v4 Turbo', async t => {
  const service = await standIn(t, request => {
    if (request.method === 'POST') return { bytes: Buffer.from('ID3 sound') };
  });
  const { hub, project, save } = hubWith(t, { elevenlabs: { apiKey: 'e', baseUrl: service.base } });
  const say = () =>
    hub.generateSlotAsset({
      slotId: 'voice-mei-pong',
      kind: 'audio_voice',
      prompt: '碰！',
      projectDir: project,
      providerOverride: 'elevenlabs'
    });

  assert.deepEqual(ids('elevenlabs', 'audioModels'), [
    'eleven_v4',
    'eleven_v4_turbo',
    'eleven_v3',
    'eleven_flash_v2_5'
  ]);
  assert.match((await say()).provider, /eleven_v4\)/);
  assert.match(service.requests.at(-1).url, /^\/text-to-speech\/6WwXjDDEMyNmFG95zycZ$/);
  assert.deepEqual(service.requests.at(-1).json, { text: '碰！', model_id: 'eleven_v4' });

  // A model chosen in AI Center is the one asked, Eleven v3 included.
  for (const audioModel of ['eleven_v4_turbo', 'eleven_v3']) {
    save({ elevenlabs: { apiKey: 'e', baseUrl: service.base, audioModel } });
    await say();
    assert.equal(service.requests.at(-1).json.model_id, audioModel);
  }
});

test('Seedream 5.5 draws a sprite on a transparent background as a PNG, and an endpoint of another model as before', async t => {
  const service = await standIn(t, request => {
    if (request.url === '/images/generations') return { json: { data: [{ b64_json: PNG.toString('base64') }] } };
  });
  const { hub, project, save } = hubWith(t, { doubao: { apiKey: 'b', baseUrl: service.base } });
  const draw = () =>
    hub.generateSlotAsset({
      slotId: 'hero',
      label: '英雄',
      prompt: 'a hero',
      projectDir: project,
      providerOverride: 'doubao'
    });

  assert.match((await draw()).provider, /doubao-seedream-5-5-261028/);
  const asked = service.requests.at(-1);
  assert.equal(asked.headers.authorization, 'Bearer b');
  assert.equal(asked.json.model, 'doubao-seedream-5-5-261028');
  assert.equal(asked.json.background, 'transparent');
  assert.equal(asked.json.output_format, 'png');
  assert.equal(asked.json.size, '1024x1024');
  assert.equal(asked.json.response_format, 'b64_json');
  assert.equal(asked.json.watermark, false);

  // An endpoint (`ep-`) may serve Seedream 5.0, which draws no transparent picture from text: it is asked as before.
  save({ doubao: { apiKey: 'b', baseUrl: service.base, imageModel: 'ep-20261201-sprites' } });
  await draw();
  const endpoint = service.requests.at(-1).json;
  assert.equal(endpoint.model, 'ep-20261201-sprites');
  assert.equal(endpoint.background, undefined);
  assert.equal(endpoint.output_format, undefined);
  assert.equal(endpoint.watermark, false);
});

test('FLUX 3.1 on fal is asked by aspect ratio for a PNG, and Recraft by image size as before', async t => {
  const service = await standIn(t, (request, base) => {
    if (request.method === 'POST') return { json: { images: [{ url: `${base}/out.png`, content_type: 'image/png' }] } };
    if (request.url === '/out.png') return { bytes: PNG };
  });
  const { hub, project, save } = hubWith(t, { fal: { apiKey: 'f', baseUrl: service.base } });
  const draw = () =>
    hub.generateSlotAsset({
      slotId: 'hero',
      label: '英雄',
      prompt: 'a hero',
      projectDir: project,
      providerOverride: 'fal'
    });

  assert.ok(ids('fal', 'imageModels').includes('blackforestlabs/flux-3.1/text-to-image'));
  await draw();
  const recraft = service.requests.find(request => request.method === 'POST');
  assert.equal(recraft.url, '/fal-ai/recraft/v4.1/text-to-image');
  assert.equal(recraft.json.image_size, 'square_hd');

  save({ fal: { apiKey: 'f', baseUrl: service.base, imageModel: 'blackforestlabs/flux-3.1/text-to-image' } });
  assert.match((await draw()).provider, /flux-3\.1/);
  const flux = service.requests.filter(request => request.method === 'POST').at(-1);
  assert.equal(flux.url, '/blackforestlabs/flux-3.1/text-to-image');
  assert.equal(flux.headers.authorization, 'Key f');
  assert.equal(flux.json.aspect_ratio, '1:1');
  assert.equal(flux.json.output_format, 'png');
  assert.equal(flux.json.image_size, undefined);
  assert.match(flux.json.prompt, /^a hero, /);
});
