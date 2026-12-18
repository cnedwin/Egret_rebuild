// SPDX-License-Identifier: Apache-2.0
// The local server of tools/model-preview.mjs, which serves the model's folder and the engine checkout to the preview
// page. No browser is started here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { serve } from '../../tools/model-preview.mjs';

/**
 * The status and text of a request whose path is sent as it is written, escapes and all. A server that stopped answering
 * fails the request after ten seconds instead of holding the test.
 */
const get = (server, requestPath) =>
  new Promise((resolve, reject) => {
    const request = http.get({ host: '127.0.0.1', port: server.address().port, path: requestPath }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => (body += chunk));
      response.on('end', () => resolve({ status: response.statusCode, body }));
    });
    request.setTimeout(10000, () => request.destroy(new Error('No answer to ' + requestPath)));
    request.on('error', reject);
  });

// Break caught: the preview ended by a request whose path holds a broken escape, or a file read from beside the model's
// folder, in a folder whose name begins as the model folder's does.
test('MP01 the preview server answers a path outside its folders, or a broken escape, with 404', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-model-serve-'));
  fs.mkdirSync(path.join(base, 'model'));
  fs.mkdirSync(path.join(base, 'model-keys'));
  fs.writeFileSync(path.join(base, 'model', 'boat.mjs'), 'export default () => null;\n');
  fs.writeFileSync(path.join(base, 'model-keys', 'secret.txt'), 'secret');
  const server = await serve(path.join(base, 'model') + path.sep, '<!doctype html>');
  try {
    assert.deepEqual(await get(server, '/'), { status: 200, body: '<!doctype html>' });
    assert.equal((await get(server, '/__model/boat.mjs')).status, 200);
    for (const requestPath of [
      '/__model/..%2fmodel-keys%2fsecret.txt',
      '/__model/%2e%2e/model-keys/secret.txt',
      '/__model/%E0%A4%A',
      '/%E0%A4%A',
      '/..%2f..%2f..%2fetc%2fpasswd'
    ])
      assert.equal((await get(server, requestPath)).status, 404, requestPath);
    // The server still answers after a broken escape.
    assert.equal((await get(server, '/__model/boat.mjs')).status, 200);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(base, { recursive: true, force: true });
  }
});
