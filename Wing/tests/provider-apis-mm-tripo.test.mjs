// SPDX-License-Identifier: Apache-2.0
// MiniMax and Tripo are asked as their documentation stood on 18 December 2026. The stand-ins keep what Wing sends and
// answer as the documents show; no request reaches a real service.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MultimodalByokHub, minimaxVoice } from '../server/multimodal-byok.mjs';

/** A stand-in service: `answer(request, base)` gives `{ status, json }`, `{ bytes }`, or nothing for 404. */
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

/** A hub whose settings are these, in a home of its own. */
function hubWith(t, providers) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-providers-'));
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify(providers));
  const hub = new MultimodalByokHub();
  const project = path.join(home, 'games', 'probe');
  fs.mkdirSync(project, { recursive: true });
  return { hub, project };
}

test("MiniMax's Chinese platform says each line in the voice of its list that the line's description fits", async t => {
  const service = await standIn(t, request => {
    if (request.url === '/t2a_v2') return { json: { data: { audio: 'abcd' } } };
  });
  const { hub, project } = hubWith(t, { minimax: { apiKey: 'm', baseUrl: service.base } });
  // Its list has the Mandarin voices of the international one, where Wing had spoken every line in one voice. It has
  // no narrator of the international list, so a plain English line takes one of its own English voices.
  for (const [line, voice, expected] of [
    ['碰！', '活泼的年轻女孩', 'Chinese (Mandarin)_Warm_Girl'],
    ['胡了，清一色！', '沙哑的老先生', 'Chinese (Mandarin)_Gentleman'],
    ['过', '沉稳的中年人', 'Chinese (Mandarin)_Male_Announcer'],
    ['Pong!', 'a young woman', 'English_Graceful_Lady'],
    ['Pong!', '', 'English_Diligent_Man']
  ]) {
    await hub.generateSlotAsset({
      slotId: 'voice-line',
      kind: 'audio_voice',
      prompt: line,
      voice,
      projectDir: project,
      providerOverride: 'minimax'
    });
    const speech = service.requests.at(-1);
    assert.equal(speech.url, '/t2a_v2');
    assert.equal(speech.json.model, 'speech-2.8-hd');
    assert.equal(speech.json.text, line);
    assert.equal(speech.json.voice_setting.voice_id, expected, `${voice}: ${line}`);
  }
  assert.equal(minimaxVoice('', 'Pong!', { china: true }), 'English_Diligent_Man');
  // The international list keeps its narrator.
  assert.equal(minimaxVoice('', 'Pong!'), 'English_expressive_narrator');
});
