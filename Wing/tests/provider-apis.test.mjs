// SPDX-License-Identifier: Apache-2.0
// Each cloud service Wing calls is asked as its documentation stood on 6 December 2026, with settings an earlier Wing
// saved read as their successors. These stand-ins keep what Wing sends and answer as the documents show; no request
// reaches a real service.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { zipSync } from 'fflate';
import {
  glbOf,
  MultimodalByokHub,
  minimaxVoice,
  PROVIDER_CATALOG,
  tencentSignedHeaders,
  withoutRetiredSettings
} from '../server/multimodal-byok.mjs';
import { voiceLinesLine } from '../server/studio-replies.mjs';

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

/** A hub whose settings are these, as an earlier Wing may have saved them, in a home of its own. */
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

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

test('the text models are asked as their services ask now, by the models that replace the retired ones', async t => {
  const service = await standIn(t, request => {
    if (request.url.startsWith('/messages')) {
      // A current Claude thinks before it answers; only the text is the answer.
      return {
        json: {
          content: [
            { type: 'thinking', thinking: 'plan' },
            { type: 'text', text: 'claude says' }
          ]
        }
      };
    }
    if (request.url.includes(':generateContent')) {
      return { json: { candidates: [{ content: { parts: [{ text: 'gemini says' }] } }] } };
    }
    if (request.url === '/chat/completions') {
      return { json: { choices: [{ message: { content: `${request.json.model} says` } }] } };
    }
  });
  const { hub } = hubWith(t, {
    claude: { apiKey: 'c', baseUrl: service.base, textModel: 'claude-sonnet-4-20250514' },
    gemini: { apiKey: 'g', baseUrl: service.base, textModel: 'gemini-2.5-pro' },
    openai: { apiKey: 'o', baseUrl: service.base, textModel: 'gpt-5' },
    deepseek: { apiKey: 'd', baseUrl: service.base, textModel: 'deepseek-chat' },
    qwen: { apiKey: 'q', baseUrl: service.base, textModel: 'qwen3-coder-plus' },
    doubao: { apiKey: 'b', baseUrl: service.base, textModel: 'doubao-seed-1-6-250615' }
  });
  const ask = providerOverride =>
    hub.generateMultimodalText({
      systemPrompt: 'system',
      userPrompt: 'user',
      attachments: [{ dataUrl: `data:image/png;base64,${PNG.toString('base64')}` }],
      providerOverride
    });

  assert.equal((await ask('claude')).text, 'claude says');
  const claude = service.requests.at(-1);
  assert.equal(claude.headers['anthropic-version'], '2026-10-21');
  assert.equal(claude.json.model, 'claude-sonnet-5-5');
  assert.equal(claude.json.max_tokens, 32000);
  for (const sampling of ['temperature', 'top_p', 'top_k']) assert.equal(claude.json[sampling], undefined);

  assert.equal((await ask('gemini')).text, 'gemini says');
  const gemini = service.requests.at(-1);
  assert.equal(gemini.url, '/models/gemini-4-hydrogen:generateContent');
  assert.equal(gemini.headers['x-goog-api-key'], 'g');
  assert.equal(gemini.json.generationConfig, undefined);

  const asked = {};
  for (const provider of ['openai', 'deepseek', 'qwen', 'doubao']) {
    asked[provider] = (await ask(provider)).text;
    const request = service.requests.at(-1);
    // GPT-6 takes no temperature; a picture goes to every model that sees, and DeepSeek sees none.
    assert.equal(request.json.temperature, provider === 'openai' ? undefined : 0.35, provider);
    assert.equal(Array.isArray(request.json.messages[1].content), provider !== 'deepseek', provider);
  }
  assert.deepEqual(asked, {
    openai: 'gpt-6.2-sol says',
    deepseek: 'deepseek-flash says',
    qwen: 'qwen4-max says',
    doubao: 'doubao-seed-2-1-pro-260915 says'
  });
});

test('pictures are drawn by the image models in service now, with the fields their interfaces take', async t => {
  let polls = 0;
  const service = await standIn(t, (request, base) => {
    if (request.url === '/images/generations' && request.json.model.startsWith('gpt-image')) {
      return { json: { data: [{ b64_json: PNG.toString('base64') }] } };
    }
    if (request.url.includes(':generateContent')) {
      return {
        json: { candidates: [{ content: { parts: [{ inlineData: { data: PNG.toString('base64') } }] } }] }
      };
    }
    if (request.url === '/fal-ai/recraft/v3/text-to-image') return { json: { images: [{ url: `${base}/fal.png` }] } };
    if (request.url === '/images/generations') return { json: { data: [{ b64_json: PNG.toString('base64') }] } };
    if (request.url === '/services/aigc/image-generation/generation') {
      return { json: { output: { task_id: 'wan-1', task_status: 'PENDING' } } };
    }
    if (request.url === '/tasks/wan-1') {
      polls++;
      return {
        json: {
          output:
            polls < 2
              ? { task_status: 'RUNNING' }
              : {
                  task_status: 'SUCCEEDED',
                  choices: [{ message: { content: [{ type: 'image', image: `${base}/wan.png` }] } }]
                }
        }
      };
    }
    if (request.url === '/fal.png' || request.url === '/wan.png') return { bytes: PNG };
  });
  const { hub, project } = hubWith(t, {
    openai: { apiKey: 'o', baseUrl: service.base, imageModel: 'gpt-image-1' },
    gemini: { apiKey: 'g', baseUrl: service.base, imageModel: 'imagen-3.0-generate-002' },
    fal: { apiKey: 'f', baseUrl: service.base, imageModel: 'fal-ai/recraft-v3' },
    doubao: { apiKey: 'b', baseUrl: service.base, imageModel: 'doubao-seedream-3-0-t2i-250415' },
    qwen: { apiKey: 'q', baseUrl: service.base, imageBaseUrl: service.base, imageModel: 'flux-merged' }
  });
  const draw = providerOverride =>
    hub.generateSlotAsset({ slotId: 'hero', label: '英雄', prompt: 'a hero', projectDir: project, providerOverride });

  assert.match((await draw('openai')).provider, /gpt-image-2\.5-flare/);
  const openai = service.requests.at(-1).json;
  assert.equal(openai.background, 'transparent');
  assert.equal(openai.output_format, 'png');
  assert.equal(openai.response_format, undefined);

  // Imagen is shut down: a setting that named it draws with Nano Banana, the key in its header.
  assert.match((await draw('gemini')).provider, /gemini-nano-banana-2\.1/);
  const gemini = service.requests.at(-1);
  assert.equal(gemini.url, '/models/gemini-nano-banana-2.1:generateContent');
  assert.equal(gemini.headers['x-goog-api-key'], 'g');

  assert.match((await draw('fal')).provider, /recraft\/v3\/text-to-image/);
  const fal = service.requests.find(request => request.url === '/fal-ai/recraft/v3/text-to-image');
  assert.equal(fal.headers.authorization, 'Key f');
  assert.equal(fal.json.image_size, 'square_hd');
  assert.equal(fal.json.style, 'digital_illustration');

  assert.match((await draw('doubao')).provider, /doubao-seedream-5-5-261028/);
  const doubao = service.requests.at(-1).json;
  assert.equal(doubao.watermark, false);
  assert.equal(doubao.response_format, 'b64_json');

  assert.match((await draw('qwen')).provider, /wan2\.7-image/);
  const wan = service.requests.find(request => request.url === '/services/aigc/image-generation/generation');
  assert.equal(wan.headers['x-dashscope-async'], 'enable');
  assert.deepEqual(wan.json.input.messages[0].content[0].text.includes('a hero'), true);
  assert.equal(wan.json.parameters.watermark, false);
});

test("Tencent's 3D jobs are signed with the creator's two secrets, and a zip of models gives its GLB", async t => {
  const glb = Buffer.concat([Buffer.from('glTF'), Buffer.alloc(16)]);
  let queried = 0;
  const service = await standIn(t, (request, base) => {
    if (request.url === '/model.zip') {
      return { bytes: Buffer.from(zipSync({ 'model.obj': new Uint8Array([1]), 'model.glb': new Uint8Array(glb) })) };
    }
    if (request.method !== 'POST' || request.url !== '/') return null;
    const action = request.headers['x-tc-action'];
    if (action === 'SubmitHunyuanTo3DProJob') return { json: { Response: { JobId: 'job-1', RequestId: 'r' } } };
    if (action === 'QueryHunyuanTo3DProJob') {
      queried++;
      return {
        json: {
          Response:
            queried < 2
              ? { Status: 'RUN', RequestId: 'r' }
              : { Status: 'DONE', ResultFile3Ds: [{ Type: 'OBJ', Url: `${base}/model.zip` }], RequestId: 'r' }
        }
      };
    }
    if (action === 'QueryHunyuanTo3DRapidJob') {
      return { json: { Response: { Error: { Code: 'AuthFailure.SecretIdNotFound', Message: 'no such id' } } } };
    }
  });
  // An earlier Wing's address and model of Tencent's, which it never reached: the model is professional 3.1 now.
  const { hub, project } = hubWith(t, {
    hunyuan3d: { apiKey: 'AKIDtest:secret-key', baseUrl: service.base, model3d: 'hunyuan-3d-2.5' }
  });
  const made = await hub.generateSlotAsset({
    slotId: 'city',
    label: '城池',
    kind: 'model3d',
    prompt: 'a walled city',
    projectDir: project,
    providerOverride: 'hunyuan3d'
  });
  assert.equal(made.taskId, 'pro:job-1');
  const submit = service.requests[0];
  assert.deepEqual(submit.json, { Model: '3.1', Prompt: 'a walled city' });
  // The signature is TC3-HMAC-SHA256's, over the host, the action and the body as sent.
  const headers = submit.headers;
  assert.equal(headers['x-tc-version'], '2025-05-13');
  assert.equal(headers['x-tc-region'], 'ap-guangzhou');
  const expected = tencentSignedHeaders({
    secretId: 'AKIDtest',
    secretKey: 'secret-key',
    host: headers.host,
    action: 'SubmitHunyuanTo3DProJob',
    body: submit.raw.toString('utf8'),
    timestamp: Number(headers['x-tc-timestamp']),
    service: 'ai3d',
    version: '2025-05-13',
    region: 'ap-guangzhou'
  });
  assert.equal(headers.authorization, expected.Authorization);
  assert.match(
    headers.authorization,
    /^TC3-HMAC-SHA256 Credential=AKIDtest\/\d{4}-\d{2}-\d{2}\/ai3d\/tc3_request, SignedHeaders=content-type;host;x-tc-action, Signature=[0-9a-f]{64}$/
  );
  const model = await hub.awaitModelTask({
    provider: made.providerId,
    taskId: made.taskId,
    projectDir: project,
    slotId: 'city',
    pollMs: 10
  });
  assert.deepEqual(fs.readFileSync(path.join(project, 'assets', path.basename(model.glbUrl))), glb);
  // A key Tencent does not know is said to be one.
  const checked = await hub.pingProvider({ providerId: 'hunyuan3d' });
  assert.equal(checked.ok, false);
  assert.match(checked.message, /AuthFailure\.SecretIdNotFound/);
});

test('the signature follows the steps of Tencent Cloud API 3.0, step by step', () => {
  const body = '{"Prompt":"a"}';
  const headers = tencentSignedHeaders({
    secretId: 'id',
    secretKey: 'key',
    host: 'ai3d.tencentcloudapi.com',
    action: 'SubmitHunyuanTo3DRapidJob',
    body,
    timestamp: 1765000000,
    service: 'ai3d',
    version: '2025-05-13',
    region: 'ap-guangzhou'
  });
  // Written here from the documented steps, apart from the product's code.
  const hex = text => crypto.createHash('sha256').update(text).digest('hex');
  const canonical = `POST\n/\n\ncontent-type:application/json; charset=utf-8\nhost:ai3d.tencentcloudapi.com\nx-tc-action:submithunyuanto3drapidjob\n\ncontent-type;host;x-tc-action\n${hex(body)}`;
  const toSign = `TC3-HMAC-SHA256\n1765000000\n2025-12-06/ai3d/tc3_request\n${hex(canonical)}`;
  const mac = (key, text) => crypto.createHmac('sha256', key).update(text).digest();
  const key = mac(mac(mac('TC3key', '2025-12-06'), 'ai3d'), 'tc3_request');
  const signature = crypto.createHmac('sha256', key).update(toSign).digest('hex');
  assert.equal(
    headers.Authorization,
    `TC3-HMAC-SHA256 Credential=id/2025-12-06/ai3d/tc3_request, SignedHeaders=content-type;host;x-tc-action, Signature=${signature}`
  );
  assert.equal(glbOf(Buffer.from('glTF....')).toString('latin1'), 'glTF....');
  assert.throws(() => glbOf(Buffer.from(zipSync({ 'a.obj': new Uint8Array([1]) }))), /没有 GLB/);
});

test("Rodin is asked on Hyper3D's address, by form, and its model is found once every job is done", async t => {
  let asked = 0;
  const service = await standIn(t, (request, base) => {
    if (request.url === '/rodin') {
      return request.raw.includes('refuse')
        ? { status: 201, json: { error: 'API_INSUFFICIENT_FUNDS', message: 'Not enough credits' } }
        : { status: 201, json: { uuid: 'task-1', jobs: { uuids: ['job-a'], subscription_key: 'key-1' } } };
    }
    if (request.url === '/status') {
      asked++;
      return { status: 201, json: { jobs: [{ uuid: 'job-a', status: asked < 2 ? 'Generating' : 'Done' }] } };
    }
    if (request.url === '/download') {
      return {
        status: 201,
        json: {
          list: [
            { name: 'preview.webp', url: `${base}/preview.webp` },
            { name: 'base_basic_pbr.glb', url: `${base}/model.glb` }
          ]
        }
      };
    }
    if (request.url === '/model.glb') return { bytes: Buffer.from('glTF rodin model') };
    if (request.url === '/check_balance') return { json: { balance: 12 } };
  });
  const { hub, project } = hubWith(t, { rodin: { apiKey: 'r', baseUrl: service.base, model3d: 'Gen-2' } });
  const make = prompt =>
    hub.generateSlotAsset({ slotId: 'hero', kind: 'model3d', prompt, projectDir: project, providerOverride: 'rodin' });
  const made = await make('a knight');
  assert.equal(made.taskId, 'task-1|key-1');
  const form = service.requests[0];
  assert.match(form.headers['content-type'], /^multipart\/form-data; boundary=/);
  const text = form.raw.toString('utf8');
  for (const [field, value] of [
    ['prompt', 'a knight'],
    ['tier', 'Gen-2.5-Low'],
    ['geometry_file_format', 'glb']
  ])
    assert.match(text, new RegExp(`name="${field}"\\r\\n\\r\\n${value}\\r\\n`), field);
  const model = await hub.awaitModelTask({
    provider: 'rodin',
    taskId: made.taskId,
    projectDir: project,
    slotId: 'hero',
    pollMs: 10
  });
  assert.equal(fs.readFileSync(path.join(project, 'assets', path.basename(model.glbUrl)), 'utf8'), 'glTF rodin model');
  assert.deepEqual(
    service.requests.filter(request => request.url === '/download').map(request => request.json),
    [{ task_uuid: 'task-1' }]
  );
  // A refusal comes as HTTP 201 with an error in its body.
  await assert.rejects(make('refuse this'), /API_INSUFFICIENT_FUNDS/);
  const checked = await hub.pingProvider({ providerId: 'rodin' });
  assert.equal(checked.ok, true);
  assert.match(checked.message, /余额 12/);
});

test('sound effects, voices and music are made by the current sound models, and refused music is composed by Wing', async t => {
  const service = await standIn(t, request => {
    if (request.url === '/music_generation') {
      return { json: { data: null, base_resp: { status_code: 2013, status_msg: 'not available' } } };
    }
    if (request.url === '/t2a_v2') return { json: { data: { audio: 'fff3' } } };
    if (request.url === '/models') return { json: { object: 'list', data: [] } };
    if (request.method === 'POST') return { bytes: Buffer.from('ID3 sound') };
  });
  const { hub, project } = hubWith(t, {
    elevenlabs: { apiKey: 'e', baseUrl: service.base, audioModel: 'eleven_text_to_sound_v2' },
    minimax: { apiKey: 'm', baseUrl: service.base, audioModel: 'speech-02-hd' }
  });
  const sound = (kind, providerOverride) =>
    hub.generateSlotAsset({ slotId: kind, label: kind, kind, prompt: 'a bell', projectDir: project, providerOverride });

  await sound('audio_sfx', 'elevenlabs');
  assert.equal(service.requests.at(-1).url, '/sound-generation');
  assert.equal(service.requests.at(-1).json.model_id, 'eleven_text_to_sound_v3');
  await sound('audio_voice', 'elevenlabs');
  assert.match(service.requests.at(-1).url, /^\/text-to-speech\//);
  assert.equal(service.requests.at(-1).json.model_id, 'eleven_v4');
  assert.match((await sound('audio_bgm', 'elevenlabs')).provider, /music_v2_5/);
  assert.deepEqual(service.requests.at(-1).json, {
    prompt: 'a bell',
    music_length_ms: 30000,
    model_id: 'music_v2_5',
    force_instrumental: true
  });
  assert.equal(hub.musicProviderAvailable(), true);

  assert.match((await sound('audio_voice', 'minimax')).provider, /speech-2\.8-hd/);
  const speech = service.requests.at(-1).json;
  assert.equal(speech.model, 'speech-2.8-hd');
  assert.equal(speech.voice_setting.voice_id, 'English_Diligent_Man');
  // MiniMax no longer offers music to new users: a refusal is composed by Wing rather than failing the slot.
  const music = await sound('audio_bgm', 'minimax');
  const asked = service.requests.find(request => request.url === '/music_generation').json;
  assert.equal(asked.model, 'music-3.0');
  assert.equal(asked.is_instrumental, true);
  assert.equal(asked.lyrics, undefined);
  assert.match(music.provider, /Wing Studio/);
  // A key is checked against the list of models.
  assert.equal((await hub.pingProvider({ providerId: 'minimax' })).ok, true);
  assert.equal(service.requests.at(-1).url, '/models');
});

test('the connection tests use what each service documents now', async t => {
  const service = await standIn(t, request => {
    if (request.url.startsWith('/models/')) return { json: { name: 'x' } };
    if (request.url === '/messages' || request.url === '/chat/completions') return { json: {} };
  });
  const { hub } = hubWith(t, {
    gemini: { apiKey: 'g', baseUrl: service.base, textModel: 'gemini-2.5-flash' },
    claude: { apiKey: 'c', baseUrl: service.base },
    openai: { apiKey: 'o', baseUrl: service.base, textModel: 'o4-mini' },
    fal: { apiKey: 'f', baseUrl: service.base, imageModel: 'fal-ai/flux/dev' }
  });
  assert.equal((await hub.pingProvider({ providerId: 'gemini' })).ok, true);
  const gemini = service.requests.at(-1);
  assert.equal(gemini.url, '/models/gemini-3.8-flash');
  assert.equal(gemini.headers['x-goog-api-key'], 'g');
  await hub.pingProvider({ providerId: 'claude' });
  assert.equal(service.requests.at(-1).headers['anthropic-version'], '2026-10-21');
  assert.equal(service.requests.at(-1).json.model, 'claude-opus-5-5');
  await hub.pingProvider({ providerId: 'openai' });
  assert.deepEqual(service.requests.at(-1).json, {
    model: 'gpt-6.1-terra',
    messages: [{ role: 'user', content: 'ping' }],
    max_completion_tokens: 16
  });
  // A request no one made is not found to a good key; the address names fal's owner and app alone.
  assert.equal((await hub.pingProvider({ providerId: 'fal' })).ok, true);
  assert.equal(service.requests.at(-1).url, '/fal-ai/flux/requests/00000000-0000-0000-0000-000000000000/status');
});

test('whether the model that writes is shown the pictures of a request is known before it is asked', async t => {
  const service = await standIn(t, () => ({ json: {} }));
  const sees = async (id, textModel) => {
    const { hub } = hubWith(t, { [id]: { apiKey: 'k', baseUrl: service.base, textModel } });
    const attachments = [{ dataUrl: `data:image/png;base64,${PNG.toString('base64')}` }];
    await hub.generateMultimodalText({ systemPrompt: 'system', userPrompt: 'user', attachments });
    const sent = service.requests.at(-1).raw.includes(PNG.toString('base64'));
    assert.equal(hub.seesPictures(), sent, `${id} ${textModel}`);
    return sent;
  };
  for (const id of ['gemini', 'claude', 'openai']) assert.equal(await sees(id), true, id);
  assert.equal(await sees('deepseek'), false);
  // A model a creator typed: a coder of Qwen's, or an endpoint of Volcano Ark, whose name does not say what it is.
  assert.deepEqual([await sees('qwen'), await sees('qwen', 'qwen3-coder-480b-a35b-instruct')], [true, false]);
  assert.deepEqual([await sees('doubao'), await sees('doubao', 'ep-20261201-writer')], [true, false]);
  assert.equal(hubWith(t, {}).hub.seesPictures(), false, 'there is no model');
});

test('why a service did not answer is told in words to act on, and never with the key', async t => {
  const key = 'key-12345678-secret';
  let reply;
  const service = await standIn(t, () => reply);
  // Nobody listens at an address that was given up.
  const gone = http.createServer();
  await new Promise(resolve => gone.listen(0, '127.0.0.1', resolve));
  const nowhere = `http://127.0.0.1:${gone.address().port}`;
  await new Promise(resolve => gone.close(resolve));

  const catalog = Object.fromEntries(PROVIDER_CATALOG.map(({ id, name }) => [id, `${name} API`]));
  const models = { ...catalog, gemini: 'Gemini API', claude: 'Claude API' };
  const texts = ['gemini', 'claude', 'openai', 'deepseek', 'qwen', 'doubao'];
  const others = ['tripo', 'meshy', 'rodin', 'elevenlabs'];
  const settings = baseUrl => Object.fromEntries([...texts, ...others].map(id => [id, { apiKey: key, baseUrl }]));
  const { hub, project } = hubWith(t, settings(service.base));
  const ask = (providerOverride, more) =>
    hub.generateMultimodalText({ systemPrompt: 'system', userPrompt: 'user', providerOverride, ...more });
  // What a service makes for a slot of a game: its model, or a line it says.
  const makers = {
    tripo: 'Tripo',
    meshy: 'Meshy',
    rodin: 'Rodin',
    hunyuan3d: '腾讯云',
    elevenlabs: 'ElevenLabs',
    minimax: 'MiniMax Audio'
  };
  const make = id => {
    const kind = /elevenlabs|minimax/.test(id) ? 'audio_voice' : 'model3d';
    return hub.generateSlotAsset({ slotId: 'one', kind, prompt: 'a bell', projectDir: project, providerOverride: id });
  };

  reply = { status: 401, json: { error: { message: `Incorrect API key provided: ${key}.\nYou can find yours.` } } };
  const refused = 'HTTP 401：Incorrect API key provided: key-••••••••cret. You can find yours.';
  for (const id of texts) await assert.rejects(ask(id), { message: `${models[id]} ${refused}` }, id);
  for (const id of [...texts, ...others]) {
    const { ok, message } = await hub.probeProvider({ providerId: id });
    assert.deepEqual([ok, message], [false, refused], id);
  }

  // ElevenLabs says it in `detail`, with a code beside it.
  reply = { status: 401, json: { detail: { status: 'invalid_api_key', message: `No such key: ${key}` } } };
  await assert.rejects(make('elevenlabs'), { message: 'ElevenLabs HTTP 401：No such key: key-••••••••cret' });

  // The page of a gateway or of a proxy that is not the service.
  reply = { bytes: Buffer.from('<html>Sign in</html>') };
  for (const id of texts) {
    await assert.rejects(ask(id), { message: `${models[id]} 的回复不是 JSON，请检查网关地址` }, id);
  }
  // A gateway may pass on what the service behind it refused as if it were an answer.
  for (const error of [`No credits left for ${key}`, { code: 402, message: `No credits left for ${key}` }]) {
    reply = { json: { error } };
    for (const id of texts) {
      const why = `${models[id]} 没有给出结果：No credits left for key-••••••••cret`;
      await assert.rejects(ask(id), { message: why }, id);
    }
  }
  // A key that a header cannot carry is repeated whole in the error `fetch` throws, and so is an address with a
  // password in it.
  const unsent = '请求发不出去，请检查「AI 模型中心」里填的密钥和网关地址';
  const draft = { apiKey: 'key-1234\n5678' };
  assert.equal((await hub.probeProvider({ providerId: 'claude', draft })).message, unsent);
  const saved = (apiKey, baseUrl) =>
    hub.saveConfig({ providers: Object.fromEntries(Object.keys(makers).map(id => [id, { apiKey, baseUrl }])) });
  // Tencent is sent what was signed with its key, at the origin of its address.
  const { hunyuan3d, ...sent } = makers;
  for (const wrong of [
    [draft.apiKey, service.base],
    [key, service.base.replace('//', '//creator:pass-1234@')]
  ]) {
    saved(...wrong);
    for (const id of Object.keys(sent)) await assert.rejects(make(id), { message: `${sent[id]} ${unsent}` }, id);
  }
  // A request that was stopped is no fault of the service.
  await assert.rejects(ask('claude', { signal: AbortSignal.abort() }), { name: 'AbortError' });

  hub.saveConfig({ providers: settings(nowhere) });
  const lost = '连不上它的服务器（ECONNREFUSED），请检查网络、代理和网关地址';
  for (const id of texts) await assert.rejects(ask(id), { message: `${models[id]} ${lost}` }, id);
  for (const id of [...texts, ...others]) {
    assert.equal((await hub.probeProvider({ providerId: id })).message, lost, id);
  }
  saved('one:half', nowhere);
  for (const id of Object.keys(makers)) await assert.rejects(make(id), { message: `${makers[id]} ${lost}` }, id);
  assert.equal((await hub.probeProvider({ providerId: 'hunyuan3d' })).message, `腾讯云 ${lost}`);
  // What Wing itself finds wrong with a key says so.
  const { message } = await hub.probeProvider({ providerId: 'hunyuan3d', draft: { apiKey: 'only-one-half' } });
  assert.equal(message, '腾讯云的密钥要写成 SecretId:SecretKey');
});

test('settings an earlier Wing saved name what each service offers now', () => {
  const now = (provider, entry) => withoutRetiredSettings(provider, entry);
  assert.equal(now('deepseek', { baseUrl: 'https://api.deepseek.com/v1' }).baseUrl, 'https://api.deepseek.com');
  assert.equal(now('minimax', { baseUrl: 'https://api.minimax.chat/v1' }).baseUrl, 'https://api.minimax.cn/v1');
  assert.equal(
    now('rodin', { baseUrl: 'https://hyperhuman.deemos.com/api/v2' }).baseUrl,
    'https://api.hyper3d.com/api/v2'
  );
  assert.equal(now('hunyuan3d', { model3d: 'hunyuan-3d-2.0-turbo' }).model3d, 'rapid');
  assert.equal(now('openai', { imageModel: 'dall-e-3' }).imageModel, 'gpt-image-2.5-sunburst');
  assert.equal(now('gemini', { imageModel: 'gemini-3-pro-image-preview' }).imageModel, 'gemini-3-pro-image');
  assert.equal(now('elevenlabs', { audioModel: 'eleven_turbo_v2_5' }).audioModel, 'eleven_flash_v2_5');
  // A model still offered, and a creator's own address, are kept.
  assert.deepEqual(now('claude', { textModel: 'claude-opus-4-6' }), { textModel: 'claude-opus-4-6' });
  assert.deepEqual(now('openai', { baseUrl: 'https://proxy.example/v1' }), { baseUrl: 'https://proxy.example/v1' });
});

// The mahjong game of the demo library has its three players speak at the table; Wing had no voices for a game.
test("a character's lines are said by the voice service, each in a voice its description fits", async t => {
  const service = await standIn(t, request => {
    if (request.url.startsWith('/text-to-speech/')) return { bytes: Buffer.from('ID3 eleven line') };
    if (request.url.endsWith('/t2a_v2')) return { json: { data: { audio: 'abcd' } } };
  });
  const { hub, project } = hubWith(t, {
    elevenlabs: { apiKey: 'e', baseUrl: service.base },
    minimax: { apiKey: 'm', baseUrl: service.base.replace('127.0.0.1', 'localhost') + '/minimax.io' }
  });
  assert.equal(hub.voiceProvider(), 'elevenlabs');
  const line = await hub.generateSlotAsset({
    slotId: 'voice-mei-pong',
    kind: 'audio_voice',
    prompt: '碰！',
    voice: '活泼的年轻女孩',
    projectDir: project,
    providerOverride: 'elevenlabs'
  });
  assert.match(line.url, /voice-mei-pong-\d+\.mp3$/);
  assert.deepEqual(service.requests.at(-1).json, { text: '碰！', model_id: 'eleven_v4' });
  // MiniMax's international list names its voices: a line takes the one its description and language fit.
  assert.equal(minimaxVoice('活泼的年轻女孩', '碰！'), 'Chinese (Mandarin)_Warm_Girl');
  assert.equal(minimaxVoice('沙哑的老先生', '胡了'), 'Chinese (Mandarin)_Gentleman');
  assert.equal(minimaxVoice('沉稳的中年人', '过'), 'Chinese (Mandarin)_Male_Announcer');
  assert.equal(minimaxVoice('a young woman', 'Pong!'), 'English_Graceful_Lady');
  await hub.generateSlotAsset({
    slotId: 'voice-chen-win',
    kind: 'audio_voice',
    prompt: '胡了，清一色！',
    voice: '沙哑的老先生',
    projectDir: project,
    providerOverride: 'minimax'
  });
  const speech = service.requests.at(-1).json;
  assert.equal(speech.text, '胡了，清一色！');
  assert.equal(speech.voice_setting.voice_id, 'Chinese (Mandarin)_Gentleman');
  // A line no voice service speaks is not made into a tone.
  await assert.rejects(
    hub.generateSlotAsset({
      slotId: 'voice-x',
      kind: 'audio_voice',
      prompt: '过',
      projectDir: project,
      providerOverride: 'procedural-wav'
    }),
    /ElevenLabs 或 MiniMax/
  );
  // The reply says how many lines wait, and who says them.
  const slots = [
    { id: 'voice-mei-pong', kind: 'audio_voice', line: '碰！' },
    { id: 'voice-chen-win', kind: 'audio_voice', line: '胡了', url: '/a/win.mp3' },
    { id: 'voice-empty', kind: 'audio_voice', line: '' }
  ];
  assert.equal(voiceLinesLine(slots, 'minimax'), '- **配音**：1 句台词，接下来用 MiniMax 配音');
  assert.match(voiceLinesLine(slots, null), /1 句台词还没有声音，游戏里以文字显示/);
  assert.equal(voiceLinesLine(slots.slice(1), 'elevenlabs'), '');
});
