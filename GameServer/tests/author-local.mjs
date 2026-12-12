// SPDX-License-Identifier: Apache-2.0
// Optional reproducibility driver. Use a dedicated local Ollama instance with qwq:32b installed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';

const port = Number(process.argv[2]);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536, 'Pass a local Ollama port');
const model = 'qwq:32b';
async function query(path, value) {
  const response = await fetch('http://127.0.0.1:' + port + '/api/' + path, {
    method: value ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(90_000),
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(value)
  });
  assert.ok(response.ok, 'Ollama status ' + response.status);
  return response.json();
}

const info = (await query('tags')).models.find(x => x.name === model);
assert.ok(info, 'Install qwq:32b separately');
console.log(JSON.stringify({ model, digest: info.digest, version: (await query('version')).version }));
const options = { temperature: 0, seed: 42, num_ctx: 2048 };
const base = { model, stream: false, raw: true, format: 'json' };
const adapter = createServer(async (request, response) => {
  try {
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/v1/chat/completions');
    let text = '';
    for await (const chunk of request) {
      text += chunk;
      assert.ok(text.length <= 8192);
    }
    const { messages, max_completion_tokens: budget } = JSON.parse(text);
    assert.equal(budget, 160);
    assert.deepEqual(messages.map(x => x.role), ['system', 'user']);
    // Prefill an empty reasoning section. No answers or expected parameters go to the model.
    const prompt = messages.map(x => '<|im_start|>' + x.role + '\n' + x.content + '<|im_end|>\n').join('')
      + '<|im_start|>assistant\n<think>\n\n</think>\n\n';
    const result = await query('generate', { ...base, options: { ...options, num_predict: budget }, prompt });
    console.log(JSON.stringify({ input: result.prompt_eval_count, output: result.eval_count,
      elapsedMs: Math.ceil(result.total_duration / 1e6), reason: result.done_reason }));
    response.end(JSON.stringify({ choices: [{ message: { content: result.response } }] }));
  } catch {
    response.writeHead(502).end();
  }
});
try {
  await query('generate', { ...base, options, prompt: '', keep_alive: '3m' });
  adapter.listen(0, '127.0.0.1');
  await once(adapter, 'listening');
  const child = spawn(process.execPath, ['--test', 'tests/generation.test.mjs'], {
    stdio: 'inherit',
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, EGS_BIN: process.env.EGS_BIN,
      EGS_AUTHOR_URL: 'http://127.0.0.1:' + adapter.address().port + '/v1/chat/completions',
      EGS_REVIEW_OUTPUT: process.env.EGS_REVIEW_OUTPUT, EGS_AUTHOR_MODEL_SHA256: info.digest,
      EGS_AUTHOR_MODEL: model, EGS_EVALUATE_AUTHOR: '1' }
  });
  const [code] = await once(child, 'exit');
  process.exitCode = code ?? 1;
} finally {
  adapter.close();
  adapter.closeAllConnections();
  await query('generate', { model, keep_alive: 0 });
}
