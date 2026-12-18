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
