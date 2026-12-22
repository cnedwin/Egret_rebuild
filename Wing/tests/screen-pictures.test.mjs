// SPDX-License-Identifier: Apache-2.0
// The whole screens of a game that Wing asks the picture services for, for the creator to say what the game is to look
// like before it is built: the shape, background and words each service is sent, as its documentation stood on
// 22 December 2026, and what comes of a service that draws none. A sprite is asked for as it was before. The stand-ins
// keep what Wing sends and answer as the documents show; no request reaches a real service.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { BuildJobs, BuildStopped } from '../server/build-jobs.mjs';
import { encodeRgbaToJpeg } from '../server/jpeg-encoder.mjs';
import { MultimodalByokHub, PROVIDER_CATALOG } from '../server/multimodal-byok.mjs';

/**
 * A stand-in service: `answer(request, base)` gives `{ status, json }`, `{ status, bytes }`, or nothing for 404. When it
 * gives `lost` as well, the connection breaks off halfway through the answer.
 */
async function standIn(t, answer) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    const { method, url, headers } = req;
    const request = { method, url, headers, raw, json: raw ? JSON.parse(raw) : null };
    requests.push(request);
    const reply = await answer(request, `http://127.0.0.1:${server.address().port}`);
    // `fetch` takes a third of a second to use an idle connection again, which a hundred looks at a task add up.
    res.setHeader('Connection', 'close');
    res.statusCode = reply ? reply.status || 200 : 404;
    const body = reply ? reply.bytes || Buffer.from(JSON.stringify(reply.json ?? {})) : '{"error":"not found"}';
    if (!reply?.lost) return void res.end(body);
    res.setHeader('Content-Length', body.length);
    res.write(body.subarray(0, body.length >> 1), () => res.destroy());
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { base: `http://127.0.0.1:${server.address().port}`, requests };
}

// Every test stays on this machine: the keys in its environment, which are for the real services, are put aside, and a
// request to anywhere else is not sent and fails the test.
const strays = [];
test.beforeEach(t => {
  const names = [...PROVIDER_CATALOG.map(spec => spec.envVar), 'VOLCENGINE_API_KEY'];
  const keys = names.map(name => [name, process.env[name]]);
  for (const name of names) delete process.env[name];
  t.after(() => {
    for (const [name, value] of keys) if (value !== undefined) process.env[name] = value;
  });
  const send = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (new URL(url).hostname === '127.0.0.1') return send(url, options);
    strays.push(String(url));
    throw new TypeError('fetch failed');
  });
});
// Not in the test's own `after`, where a failure would leave its stand-ins open, and the run waiting for them.
test.afterEach(() => assert.deepEqual(strays.splice(0), []));

/** A hub in a home of its own. `save` gives it other settings, and `project` makes the empty folder of a new game. */
function hubWith(t, settings = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-screens-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const save = each => fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify(each));
  save(settings);
  let games = 0;
  const project = () => {
    const dir = path.join(home, 'games', `probe-${++games}`);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };
  return { hub: new MultimodalByokHub(home), save, project };
}

/** The 1.2 seconds between two looks at a task, over at once. */
function withoutWaiting(t) {
  const wait = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (run, ms, ...rest) => wait(run, ms === 1200 ? 0 : ms, ...rest));
}

/** The files of a game's `assets/`; none when the folder was never made. */
function assets(projectDir) {
  const dir = path.join(projectDir, 'assets');
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

const PIXELS = Buffer.alloc(32 * 18 * 4, 200);
const PNG = encodeRgbaToPng(32, 18, PIXELS);
const JPEG = encodeRgbaToJpeg(32, 18, PIXELS);
// The header of a lossless WebP of 32 × 18: it alone says what the file is.
const WEBP = Buffer.from('524946461a000000574542505650384c0e0000002f1f4004000000000000000000', 'hex');

const PROMPT = 'A night market in the rain, seen from above: "Lantern Row", umbrellas, one cook running. 雨要下得很大';

/**
 * Each service: its settings for a model, where a request for a picture goes and the headers it needs there, and how it
 * answers a request when what it drew is `picture`.
 */
const SERVICES = {
  openai: {
    settings: (base, imageModel) => ({ openai: { apiKey: 'openai-key-1234', baseUrl: base, imageModel } }),
    takes: () => ['/images/generations', { authorization: 'Bearer openai-key-1234' }],
    answer: (picture, { url }) =>
      url === '/images/generations' ? { json: { data: [{ b64_json: picture.toString('base64') }] } } : null
  },
  gemini: {
    settings: (base, imageModel) => ({ gemini: { apiKey: 'gemini-key-1234', baseUrl: base, imageModel } }),
    takes: model => [`/models/${model}:generateContent`, { 'x-goog-api-key': 'gemini-key-1234' }],
    answer: (picture, { url }) => {
      const parts = [{ inlineData: { mimeType: 'image/png', data: picture.toString('base64') } }];
      return url.endsWith(':generateContent') ? { json: { candidates: [{ content: { parts } }] } } : null;
    }
  },
  fal: {
    settings: (base, imageModel) => ({ fal: { apiKey: 'fal-key-1234', baseUrl: base, imageModel } }),
    takes: model => [`/${model}`, { authorization: 'Key fal-key-1234' }],
    answer: (picture, { method, url }, base) => {
      if (method === 'POST') return { json: { images: [{ url: `${base}/files/drawn` }] } };
      return url === '/files/drawn' ? { bytes: picture } : null;
    }
  },
  doubao: {
    settings: (base, imageModel) => ({ doubao: { apiKey: 'doubao-key-1234', baseUrl: base, imageModel } }),
    takes: () => ['/images/generations', { authorization: 'Bearer doubao-key-1234' }],
    answer: (picture, { url }) =>
      url === '/images/generations' ? { json: { data: [{ b64_json: picture.toString('base64') }] } } : null
  },
  qwen: {
    settings: (base, imageModel) => ({
      qwen: { apiKey: 'qwen-key-1234', baseUrl: base, imageBaseUrl: `${base}/api/v1`, imageModel }
    }),
    takes: model => [
      `/api/v1/services/aigc/${/^wanx/.test(model) ? 'text2image/image-synthesis' : 'image-generation/generation'}`,
      { authorization: 'Bearer qwen-key-1234', 'x-dashscope-async': 'enable' }
    ],
    answer: (picture, { method, url }, base) => {
      if (method === 'POST') return { json: { output: { task_status: 'PENDING', task_id: 'one' } } };
      if (url === '/files/drawn') return { bytes: picture };
      const content = [{ type: 'image', image: `${base}/files/drawn` }];
      return url === '/api/v1/tasks/one'
        ? { json: { output: { task_status: 'SUCCEEDED', choices: [{ message: { content } }] } } }
        : null;
    }
  }
};

/** The answers of a service that draws `picture` each time. */
function draws(provider, picture = PNG) {
  return (request, base) => SERVICES[provider].answer(picture, request, base);
}

/**
 * A hub with one service, which draws `picture`: `pick` sets its model, `screen` draws a screen into a new game, and
 * `asked` gives the last request for a picture, past those that follow a task or fetch the file. `addressed` checks that
 * this request went where the service takes one of `model`, with the key.
 */
async function drawing(t, provider, picture = PNG) {
  const { base, requests } = await standIn(t, draws(provider, picture));
  const { hub, save, project } = hubWith(t, SERVICES[provider].settings(base));
  const asked = () => requests.filter(request => request.method === 'POST').at(-1);
  return {
    hub,
    project,
    requests,
    pick: model => save(SERVICES[provider].settings(base, model)),
    screen: options => hub.generateScreenPicture({ id: 'look-1', prompt: PROMPT, projectDir: project(), ...options }),
    asked,
    addressed(model, what = model) {
      const [url, needed] = SERVICES[provider].takes(model);
      const { headers } = asked();
      assert.equal(asked().url, url, what);
      assert.equal(headers['content-type'], 'application/json', what);
      for (const [name, value] of Object.entries(needed)) assert.equal(headers[name], value, what);
    }
  };
}

const modelsOf = provider => PROVIDER_CATALOG.find(spec => spec.id === provider).imageModels.map(model => model.id);
const falModels = modelsOf('fal').filter(model => !/recraft\/v3|flux-3/.test(model));
const geminiModels = modelsOf('gemini').filter(model => model !== 'gemini-nano-banana-3');
const drawnBy = imageConfig => ({ generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig } });
const opaque = { background: 'opaque', output_format: 'png' };
const unmarked = { response_format: 'b64_json', watermark: false };
const style = 'digital_illustration';

/**
 * What each service is sent besides the model and the description: the models, then the fields for a screen on its side
 * and for one upright. An endpoint (`ep-`) may serve an earlier Seedream, which takes the sizes but no background.
 */
const SHAPES = {
  openai: [[modelsOf('openai'), { size: '1536x864', ...opaque }, { size: '864x1536', ...opaque }]],
  gemini: [
    [
      ['gemini-nano-banana-3'],
      drawnBy({ aspectRatio: '16:9', background: 'OPAQUE' }),
      drawnBy({ aspectRatio: '9:16', background: 'OPAQUE' })
    ],
    [geminiModels, drawnBy({ aspectRatio: '16:9' }), drawnBy({ aspectRatio: '9:16' })]
  ],
  fal: [
    [falModels, { image_size: 'landscape_16_9' }, { image_size: 'portrait_16_9' }],
    [
      ['fal-ai/recraft/v3/text-to-image'],
      { image_size: 'landscape_16_9', style },
      { image_size: 'portrait_16_9', style }
    ],
    [
      ['blackforestlabs/flux-3.1/text-to-image'],
      { aspect_ratio: '16:9', output_format: 'png' },
      { aspect_ratio: '9:16', output_format: 'png' }
    ]
  ],
  doubao: [
    [modelsOf('doubao'), { size: '2048x1152', ...opaque, ...unmarked }, { size: '1152x2048', ...opaque, ...unmarked }],
    [['ep-20261201-screens'], { size: '2048x1152', ...unmarked }, { size: '1152x2048', ...unmarked }]
  ],
  qwen: [
    [
      modelsOf('qwen'),
      { parameters: { size: '1696*960', n: 1, watermark: false } },
      { parameters: { size: '960*1696', n: 1, watermark: false } }
    ],
    [['wanx2.0-t2i-turbo'], { parameters: { size: '1280*720', n: 1 } }, { parameters: { size: '720*1280', n: 1 } }]
  ]
};

/** The description in a request's body, wherever the service takes it, and the fields left beside it and the model. */
function readBody({ model, prompt, contents, input, ...fields }) {
  return { words: prompt ?? contents?.[0].parts[0].text ?? input.prompt ?? input.messages[0].content[0].text, fields };
}

for (const [provider, shapes] of Object.entries(SHAPES)) {
  test(`${provider} is asked for a whole screen in its own size, on its side or upright, not for a sprite`, async t => {
    withoutWaiting(t);
    const { pick, project, screen, asked, addressed } = await drawing(t, provider);
    const models = shapes.flatMap(([each]) => each);
    for (const model of modelsOf(provider)) assert.ok(models.includes(model), `${model} is asked here`);
    for (const [each, landscape, portrait] of shapes) {
      for (const model of each) {
        pick(model);
        for (const [orientation, expected] of Object.entries({ landscape, portrait })) {
          const what = `${model}, ${orientation}`;
          const projectDir = project();
          const drawn = await screen({ orientation, projectDir });
          const { words, fields } = readBody(asked().json);
          assert.deepEqual(fields, expected, what);
          addressed(model, what);

          // The caller's description goes as it is, behind what makes the picture a whole screen.
          assert.ok(words.endsWith(`\n\n${PROMPT}`), what);
          const added = words.slice(0, -PROMPT.length);
          const upright = orientation === 'portrait';
          assert.match(added, /one whole screen of a game|一整屏游戏画面/, what);
          assert.match(added, upright ? /portrait 9:16|竖向 9:16/ : /landscape 16:9|横向 16:9/, what);
          assert.doesNotMatch(added, upright ? /landscape|横向|16:9/ : /portrait|竖向|9:16/, what);
          assert.match(added, /no border, no device around it, no watermark|不要边框，不要设备外壳，不要水印/, what);
          assert.doesNotMatch(asked().raw, /sprite|centered|silhouette|transparent|\basset|\bicon/i, what);
          assert.doesNotMatch(asked().raw, /精灵|居中|贴图|透明|角色|道具/, what);

          // The picture lies in the game's assets, under a name like a sprite's.
          const [name, ...others] = assets(projectDir);
          assert.deepEqual(others, [], what);
          assert.match(name, /^look-1-\d{13}\.png$/, what);
          assert.deepEqual(fs.readFileSync(path.join(projectDir, 'assets', name)), PNG, what);
          assert.ok(drawn.provider.endsWith(` (${model})`), what);
          assert.deepEqual(
            drawn,
            {
              file: path.resolve(projectDir, 'assets', name),
              url: `/games-live/${path.basename(projectDir)}/assets/${name}`,
              provider: drawn.provider
            },
            what
          );
        }
      }
    }
  });
}

test('the key goes with each look at a task, and not to where the picture lies', async t => {
  withoutWaiting(t);
  for (const [provider, key] of Object.entries({ fal: 'Key fal-key-1234', qwen: 'Bearer qwen-key-1234' })) {
    const { screen, requests } = await drawing(t, provider);
    await screen();
    assert.equal(requests.at(-1).url, '/files/drawn');
    for (const { url, headers } of requests) {
      // Its file lies with another company, or in a store that anyone can write to.
      assert.equal(headers.authorization, url === '/files/drawn' ? undefined : key, url);
    }
  }
});

test('a screen is on its side unless it is asked for upright', async t => {
  const { screen, asked } = await drawing(t, 'openai');
  await screen();
  assert.equal(asked().json.size, '1536x864');
  await screen({ orientation: 'sideways' });
  assert.equal(asked().json.size, '1536x864');
});

test('a picture is named by what it is, whatever the service was asked for or calls it', async t => {
  const extension = async (provider, picture) => {
    const { screen } = await drawing(t, provider, picture);
    return path.extname((await screen()).file);
  };
  assert.equal(await extension('openai', JPEG), '.jpg');
  assert.equal(await extension('gemini', JPEG), '.jpg');
  assert.equal(await extension('fal', JPEG), '.jpg');
  assert.equal(await extension('fal', WEBP), '.webp');
  assert.equal(await extension('doubao', WEBP), '.webp');
});

test('Gemini gives the picture it settled on, not one it tried while thinking', async t => {
  const tried = encodeRgbaToPng(16, 9, Buffer.alloc(16 * 9 * 4, 90));
  const part = picture => ({ inlineData: { mimeType: 'image/png', data: picture.toString('base64') } });
  const parts = [{ thought: true, ...part(tried) }, { text: 'Here it is.' }, part(PNG)];
  const service = await standIn(t, () => ({ json: { candidates: [{ content: { parts } }] } }));
  const { hub, project } = hubWith(t, SERVICES.gemini.settings(service.base));
  const drawn = await hub.generateScreenPicture({ id: 'look-1', prompt: PROMPT, projectDir: project() });
  assert.deepEqual(fs.readFileSync(drawn.file), PNG);
});

test('a long description is cut to what Recraft V3 takes, after what makes it a screen, and for no other', async t => {
  const { screen, asked, pick } = await drawing(t, 'fal');
  const prompt = 'rain on the awnings, '.repeat(150).trim();
  pick('fal-ai/recraft/v3/text-to-image');
  await screen({ prompt, orientation: 'portrait' });
  assert.equal(asked().json.prompt.length, 1000);
  assert.match(asked().json.prompt, /^Generate one whole screen of a game.*portrait 9:16.*\n\nrain on the awnings, /);
  pick('fal-ai/recraft/v4.1/text-to-image');
  await screen({ prompt, orientation: 'portrait' });
  assert.ok(asked().json.prompt.endsWith(prompt));
});

test('the label stands in for a missing description, and nothing is drawn without either', async t => {
  const { screen, asked, requests } = await drawing(t, 'doubao');
  await screen({ prompt: '', label: '雨夜市集' });
  assert.ok(asked().json.prompt.endsWith('\n\n雨夜市集'));
  await assert.rejects(screen({ prompt: ' ' }), /还没有说目标画面要画什么/);
  assert.equal(requests.length, 1);
});

/** The answers of a service that says the same of every request. */
function says(json, status = 200) {
  return () => ({ status, json });
}

/** The answers of fal when it says that the picture lies at `name`, where `bytes` are, or nothing is. */
function sends(name, bytes, more) {
  return ({ method }, base) =>
    method === 'POST' ? { json: { images: [{ url: base + name }], ...more } } : bytes && { bytes };
}

/** The answers of Alibaba when it takes the task up, and says `json` of it from then on. */
function task(json, status = 200) {
  return ({ method, url }) => {
    if (method === 'POST') return { json: { output: { task_status: 'PENDING', task_id: 'one' } } };
    return url === '/api/v1/tasks/one' ? { status, json } : null;
  };
}

const page = '<html>\n<h1>502 Bad Gateway</h1>\n<hr>nginx</html>';
const noPicture = { data: [{ b64_json: Buffer.from('not a picture').toString('base64') }] };
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"></svg>');

/** What each service answers when it draws nothing, and the reason the creator is given for it. */
const REFUSALS = {
  'OpenAI (gpt-image-2.5-flare)': [
    'openai',
    [says({ error: { message: 'Rejected by the safety system.' } }, 400), 'HTTP 400：Rejected by the safety system.'],
    [() => ({ status: 502, bytes: Buffer.from(page) }), 'HTTP 502：502 Bad Gateway nginx'],
    [() => ({ status: 503, bytes: Buffer.from(' ') }), 'HTTP 503'],
    // The page of what stands before the service, whose styles and scripts are no words of it.
    [
      () => ({
        status: 403,
        bytes: Buffer.from(
          '<html><head><title>Blocked</title><style>\nbody { color: red }\n</style><script>\nlet n = 1;\n</script></head>' +
            '<body>Sign in first</body></html>'
        )
      }),
      'HTTP 403：Blocked Sign in first'
    ],
    [says({ error: 'No channel serves this model.' }, 503), 'HTTP 503：No channel serves this model.'],
    [says({ data: [] }), '没有给出图片'],
    [says({ error: { message: 'No such token:\nopenai-key-1234' } }), '没有给出图片：No such token: open••••••••1234'],
    [says(noPicture), '给的不是 PNG、JPEG 或 WebP 图片'],
    [() => ({ bytes: Buffer.from('<html>Sign in</html>') }), '的回复不是 JSON，请检查网关地址']
  ],
  'Gemini (gemini-nano-banana-3)': [
    'gemini',
    [says({ error: { code: 400, message: 'API key not valid.' } }, 400), 'HTTP 400：API key not valid.'],
    // Google names a key it has suspended, whole.
    [
      says({ error: { message: "Permission denied: Consumer 'api_key:gemini-key-1234' has been suspended." } }, 403),
      "HTTP 403：Permission denied: Consumer 'api_key:gemi••••••••1234' has been suspended."
    ],
    [says({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }), '没有给出图片：PROHIBITED_CONTENT'],
    [says({ candidates: [{ finishReason: 'NO_IMAGE' }] }), '没有给出图片：NO_IMAGE'],
    [
      says({ candidates: [{ finishReason: 'IMAGE_SAFETY', finishMessage: 'Unable to show it.' }] }),
      '没有给出图片：Unable to show it.'
    ],
    [
      says({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'I cannot draw that.' }] } }] }),
      '没有给出图片：I cannot draw that.'
    ]
  ],
  'FAL.ai (fal-ai/recraft/v4.1/text-to-image)': [
    'fal',
    [says({ detail: [{ loc: ['body', 'prompt'], msg: 'String too long' }] }, 422), 'HTTP 422：String too long'],
    [says({ detail: 'User is locked. Exhausted balance.' }, 403), 'HTTP 403：User is locked. Exhausted balance.'],
    [says({ images: [] }), '没有给出图片'],
    // A picture the safety checker flags comes back, all black.
    [sends('/black.png', PNG, { has_nsfw_concepts: [true] }), '没有给出图片：内容没有通过它的安全检查'],
    [sends('/gone.png'), '画好的图片下载失败（HTTP 404）'],
    [sends('/drawn.svg', svg), '给的不是 PNG、JPEG 或 WebP 图片']
  ],
  '字节即梦 Seedream (doubao-seedream-5-5-261028)': [
    'doubao',
    [
      says({ error: { code: 'Sensitive', message: 'The text is sensitive.' } }, 400),
      'HTTP 400：The text is sensitive.'
    ],
    [says({ data: [{ error: { code: 'InternalServiceError', message: 'Try later.' } }] }), '没有给出图片：Try later.'],
    [says({ error: 'No channel serves this model.' }), '没有给出图片：No channel serves this model.']
  ],
  '阿里通义万相 (wan2.7-image-pro)': [
    'qwen',
    [says({ code: 'InvalidApiKey', message: 'No API-key provided.' }, 401), 'HTTP 401：No API-key provided.'],
    [says({ code: 'Throttling', message: 'Too many tasks.' }), '没有给出图片：Too many tasks.'],
    // A failed task gives its reason inside `output`, as the models before Wan 2.7 do, or beside it.
    [task({ output: { task_status: 'FAILED', message: 'Unsafe content.' } }), '没有给出图片：Unsafe content.'],
    [task({ output: { task_status: 'FAILED' }, message: 'n must be 1' }), '没有给出图片：n must be 1'],
    [task({ output: { task_status: 'CANCELED' } }), '没有给出图片：CANCELED'],
    [task({ message: 'Internal error.' }, 500), 'HTTP 500：Internal error.'],
    [task({ output: { task_status: 'SUCCEEDED', choices: [] } }), '没有给出图片']
  ]
};

for (const [name, [provider, ...refusals]] of Object.entries(REFUSALS)) {
  test(`a screen ${provider} does not draw ends in what it said, with no picture in its place`, async t => {
    withoutWaiting(t);
    for (const [answer, reason] of refusals) {
      const { base, requests } = await standIn(t, answer);
      const { hub, project } = hubWith(t, SERVICES[provider].settings(base));
      const projectDir = project();
      await assert.rejects(hub.generateScreenPicture({ id: 'look-1', prompt: PROMPT, projectDir }), {
        message: `目标画面没有画成。${name} ${reason}`
      });
      assert.deepEqual(assets(projectDir), [], reason);
      // It was asked for one picture, and no text model was asked to draw it in vectors, as one is for a sprite.
      assert.equal(requests.filter(request => request.method === 'POST').length, 1, reason);
    }
  });
}

test('a key or an address that cannot be sent is not repeated to the creator, and the next service draws', async t => {
  const { base, requests } = await standIn(t, draws('gemini'));
  const { hub, save, project } = hubWith(t);
  const screen = () => hub.generateScreenPicture({ id: 'look-1', prompt: PROMPT, projectDir: project() });
  const { gemini } = SERVICES.gemini.settings(base);
  for (const [name, [provider]] of Object.entries(REFUSALS)) {
    const saved = (address, apiKey) => {
      const settings = SERVICES[provider].settings(address);
      return { [provider]: { ...settings[provider], ...(apiKey ? { apiKey } : {}) } };
    };
    // A key copied with a line break in it, or with a character that does not show, and an address with a password. In
    // its error `fetch` repeats the first and the last whole, and what a screen fails with goes on to the page.
    for (const settings of [
      saved(base, 'key-1234\n5678'),
      saved(base, 'key-12345678\u200b'),
      saved(base.replace('//', '//creator:pass-1234@'))
    ]) {
      save(settings);
      await assert.rejects(screen(), {
        message: `目标画面没有画成。${name} 请求发不出去，请检查「AI 模型中心」里填的密钥和网关地址`
      });
      if (provider !== 'openai') continue;
      save({ ...settings, gemini });
      assert.match((await screen()).provider, /^Gemini/);
    }
  }
  assert.equal(requests.length, 3);
});

test('a picture a service has taken up is asked for three times before it is given up, and a sprite once', async t => {
  withoutWaiting(t);
  const linked = (request, base) =>
    request.method === 'POST' ? { json: { data: [{ url: `${base}/files/drawn` }] } } : draws('fal')(request, base);
  // A look at a task that goes on, and the file of a picture that is drawn.
  const requested = [
    ['qwen', '/api/v1/tasks/one', draws('qwen')],
    ['qwen', '/files/drawn', draws('qwen')],
    ['fal', '/files/drawn', draws('fal')],
    ['doubao', '/files/drawn', linked]
  ];
  const astray = [
    [{ status: 429 }, /HTTP 429/],
    [{ status: 500 }, /HTTP 500/],
    // How the connection ended is told by a code, which is not the same on every system.
    [{ lost: true, bytes: PNG }, / 连不上它的服务器（[A-Z_]+），请检查网络、代理和网关地址$/]
  ];
  for (const [provider, url, answer] of requested) {
    for (const [reply, reason] of astray) {
      const what = `${provider} ${url} ${reason}`;
      let left = 2;
      const { base, requests } = await standIn(t, (request, at) =>
        request.url === url && left-- > 0 ? reply : answer(request, at)
      );
      const { hub, project } = hubWith(t, SERVICES[provider].settings(base));
      const asked = () => {
        const sent = requests.splice(0);
        return [sent.filter(request => request.method === 'POST').length, sent.filter(each => each.url === url).length];
      };
      const drawn = await hub.generateScreenPicture({ id: 'look-1', prompt: PROMPT, projectDir: project() });
      assert.deepEqual(fs.readFileSync(drawn.file), PNG, what);
      // The service was asked to draw one picture, and paid for one.
      assert.deepEqual(asked(), [1, 3], what);

      left = Infinity;
      const projectDir = project();
      await assert.rejects(hub.generateScreenPicture({ id: 'look-1', prompt: PROMPT, projectDir }), reason, what);
      assert.deepEqual(asked(), [1, 3], what);
      assert.deepEqual(assets(projectDir), [], what);

      const sprite = hub.generateSlotAsset({ slotId: 'hero', label: '英雄', prompt: 'a hero', projectDir });
      if (reply.lost) await assert.rejects(sprite, reason, what);
      else assert.match((await sprite).url, /\/hero-studio\.svg$/, what);
      assert.equal(asked()[1], 1, what);
    }
  }
});

test('Wan is waited on for two minutes, longer than for a sprite, and then given up', async t => {
  withoutWaiting(t);
  const done = draws('qwen');
  let looks = 0;
  let ready = 60;
  const { base } = await standIn(t, (request, at) => {
    const early = request.url === '/api/v1/tasks/one' && ++looks < ready;
    return early ? { json: { output: { task_status: 'RUNNING' } } } : done(request, at);
  });
  const { hub, project } = hubWith(t, SERVICES.qwen.settings(base));
  const screen = projectDir => hub.generateScreenPicture({ id: 'look-1', prompt: PROMPT, projectDir });
  assert.match((await screen(project())).provider, /wan2\.7-image-pro/);
  assert.equal(looks, 60);

  looks = 0;
  ready = Infinity;
  const projectDir = project();
  await assert.rejects(screen(projectDir), /阿里通义万相 \(wan2\.7-image-pro\) 等了 120 秒还没有画完$/);
  assert.equal(looks, 100);
  assert.deepEqual(assets(projectDir), []);

  looks = 0;
  const sprite = await hub.generateSlotAsset({ slotId: 'hero', label: '英雄', prompt: 'a hero', projectDir });
  assert.equal(looks, 50);
  assert.match(sprite.url, /\/hero-studio\.svg$/);
});

test('without a picture service no screen is drawn, and nothing stands in for it', async t => {
  const { base, requests } = await standIn(t, draws('openai'));
  const { hub, save, project } = hubWith(t);
  const drawn = SERVICES.openai.settings(base);
  for (const settings of [
    {},
    // Models that write draw no screen, and neither does the built-in drawing the creator picked for sprites.
    { claude: { apiKey: 'c', baseUrl: base }, deepseek: { apiKey: 'd', baseUrl: base } },
    { ...drawn, preferredImageProvider: 'procedural-hd' }
  ]) {
    save(settings);
    assert.equal(hub.imageProviderAvailable(), false);
    const projectDir = project();
    await assert.rejects(hub.generateScreenPicture({ id: 'look-1', label: '雨夜市集', prompt: PROMPT, projectDir }), {
      code: 'IMAGE_PROVIDER_UNAVAILABLE',
      message: '画目标画面要用画图服务，请先在「AI 模型中心」配置一个。'
    });
    assert.deepEqual(assets(projectDir), []);
  }
  assert.deepEqual(requests, []);
  save(drawn);
  assert.equal(hub.imageProviderAvailable(), true);
});

test('a screen one service does not draw is asked of the next, and only of the service that is picked', async t => {
  const busy = await standIn(t, says({ error: { message: 'Quota used up.' } }, 429));
  const able = await standIn(t, draws('gemini'));
  const closed = await new Promise(resolve => {
    const server = http.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(`http://127.0.0.1:${port}`));
    });
  });
  const { hub, save, project } = hubWith(t);
  const { openai, gemini } = SERVICES;
  const screen = options =>
    hub.generateScreenPicture({ id: 'look-1', prompt: PROMPT, projectDir: project(), ...options });

  // A service that refuses, and one that cannot be reached, leave it to the next.
  save({ ...openai.settings(busy.base), ...gemini.settings(able.base) });
  assert.match((await screen()).provider, /^Gemini/);
  assert.equal(busy.requests.length, 1);
  save({ ...openai.settings(closed), ...gemini.settings(able.base) });
  assert.match((await screen()).provider, /^Gemini/);

  // When none of them draws it, each has said why.
  save({ ...openai.settings(closed), ...gemini.settings(busy.base) });
  const projectDir = project();
  await assert.rejects(screen({ projectDir }), {
    message:
      '目标画面没有画成。OpenAI (gpt-image-2.5-flare) 连不上它的服务器（ECONNREFUSED），请检查网络、代理和网关地址；' +
      'Gemini (gemini-nano-banana-3) HTTP 429：Quota used up.'
  });
  assert.deepEqual(assets(projectDir), []);

  // The one picked in AI Center is asked alone, and one picked for this request goes before it.
  save({ ...openai.settings(busy.base), ...gemini.settings(able.base), preferredImageProvider: 'openai' });
  const [refused, drew] = [busy.requests.length, able.requests.length];
  await assert.rejects(screen(), { message: /OpenAI \(gpt-image-2\.5-flare\) HTTP 429：Quota used up\.$/ });
  assert.deepEqual([busy.requests.length, able.requests.length], [refused + 1, drew]);
  assert.match((await screen({ providerOverride: 'gemini' })).provider, /^Gemini/);
  assert.deepEqual([busy.requests.length, able.requests.length], [refused + 1, drew + 1]);
});

test('a drawing that was stopped is asked of no other service', async t => {
  const jobs = new BuildJobs();
  const job = jobs.start({ kind: 'looks', title: PROMPT });
  // It refuses once the creator has stopped waiting; the next would have drawn, and been paid for it.
  const refuses = await standIn(t, () => {
    jobs.stop(job.id);
    return { status: 429, json: { error: { message: 'Quota used up.' } } };
  });
  const able = await standIn(t, draws('gemini'));
  const { hub, project } = hubWith(t, {
    ...SERVICES.openai.settings(refuses.base),
    ...SERVICES.gemini.settings(able.base)
  });
  const screen = () => hub.generateScreenPicture({ id: 'look-1', prompt: PROMPT, projectDir: project() });
  await assert.rejects(jobs.run(job, screen), BuildStopped);
  assert.deepEqual([refuses.requests.length, able.requests.length], [1, 0]);
});

/** What each service was sent for a sprite of `a "red" 英雄` before Wing asked for screens, by model and to the byte. */
const SPRITES = {
  openai: {
    'gpt-image-2.5-flare':
      '{"model":"gpt-image-2.5-flare","prompt":"a \\"red\\" 英雄. Clean 2D game sprite asset, crisp silhouette, ' +
      'high contrast, centered.","size":"1024x1024","background":"transparent","output_format":"png"}',
    'gpt-image-2.6-sunburst':
      '{"model":"gpt-image-2.6-sunburst","prompt":"a \\"red\\" 英雄. Clean 2D game sprite asset on clean dark ' +
      'background, centered.","size":"1024x1024"}'
  },
  gemini: {
    'gemini-nano-banana-3':
      '{"contents":[{"parts":[{"text":"Generate a high-craft game sprite illustration on a transparent background: ' +
      'a \\"red\\" 英雄"}]}],"generationConfig":{"responseModalities":["TEXT","IMAGE"],' +
      '"imageConfig":{"aspectRatio":"1:1","background":"TRANSPARENT"}}}',
    'gemini-3-pro-image':
      '{"contents":[{"parts":[{"text":"Generate a high-craft game sprite illustration on dark clean background: ' +
      'a \\"red\\" 英雄"}]}],"generationConfig":{"responseModalities":["TEXT","IMAGE"],' +
      '"imageConfig":{"aspectRatio":"1:1"}}}'
  },
  fal: {
    'fal-ai/recraft/v4.1/text-to-image':
      '{"prompt":"a \\"red\\" 英雄, game asset icon sprite, centered, clean silhouette","image_size":"square_hd"}',
    'fal-ai/recraft/v3/text-to-image':
      '{"prompt":"a \\"red\\" 英雄, game asset icon sprite, centered, clean silhouette","image_size":"square_hd",' +
      '"style":"digital_illustration"}',
    'blackforestlabs/flux-3.1/text-to-image':
      '{"prompt":"a \\"red\\" 英雄, game asset icon sprite, centered, clean silhouette","aspect_ratio":"1:1",' +
      '"output_format":"png"}'
  },
  doubao: {
    'doubao-seedream-5-5-261028':
      '{"model":"doubao-seedream-5-5-261028","prompt":"a \\"red\\" 英雄，高品质2D游戏角色/道具独立贴图，主体居中，' +
      '轮廓清晰","size":"1024x1024","background":"transparent","output_format":"png","response_format":"b64_json",' +
      '"watermark":false}',
    'ep-20261201-sprites':
      '{"model":"ep-20261201-sprites","prompt":"a \\"red\\" 英雄，高品质2D游戏角色/道具独立贴图，主体居中，' +
      '轮廓清晰","size":"1024x1024","response_format":"b64_json","watermark":false}'
  },
  qwen: {
    'wan2.7-image-pro':
      '{"model":"wan2.7-image-pro","input":{"messages":[{"role":"user","content":[{"text":"a \\"red\\" 英雄，' +
      '精美游戏精灵资产设定，干净深色背景，主体居中"}]}]},"parameters":{"size":"1024*1024","n":1,"watermark":false}}',
    'wanx2.0-t2i-turbo':
      '{"model":"wanx2.0-t2i-turbo","input":{"prompt":"a \\"red\\" 英雄，精美游戏精灵资产设定，干净深色背景，' +
      '主体居中"},"parameters":{"size":"1024*1024","n":1}}'
  }
};

test('a sprite is asked for as before, to the byte, and the answer names no path of the machine', async t => {
  withoutWaiting(t);
  for (const [provider, bodies] of Object.entries(SPRITES)) {
    const { hub, asked, addressed, pick, project } = await drawing(t, provider);
    for (const [model, body] of Object.entries(bodies)) {
      pick(model);
      const projectDir = project();
      const drawn = await hub.generateSlotAsset({ slotId: 'hero', label: '英雄', prompt: 'a "red" 英雄', projectDir });
      assert.equal(asked().raw, body, model);
      addressed(model);
      const [name, ...others] = assets(projectDir);
      assert.deepEqual(others, [], model);
      assert.match(name, /^hero-\d{13}\.png$/, model);
      assert.ok(drawn.provider.endsWith(` (${model})`), model);
      const url = `/games-live/${path.basename(projectDir)}/assets/${name}`;
      assert.deepEqual(drawn, { provider: drawn.provider, url }, model);
    }
  }
});

test('a sprite whose slot is called by an absolute path is not written there', async t => {
  const { hub, project } = await drawing(t, 'openai');
  const projectDir = project();
  const elsewhere = path.resolve(projectDir, '..', 'elsewhere');
  fs.mkdirSync(elsewhere);
  await assert.rejects(
    hub.generateSlotAsset({ slotId: path.join(elsewhere, 'hero'), label: '英雄', prompt: 'a hero', projectDir })
  );
  assert.deepEqual([fs.readdirSync(elsewhere), assets(projectDir)], [[], []]);
});
