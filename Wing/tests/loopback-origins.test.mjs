// SPDX-License-Identifier: Apache-2.0
// A game preview may be framed only by the workbench's own pages, and a Content-Security-Policy source cannot name
// an IPv6 literal. These hold that the preview names only the origins CSP can express, and that a page opened at
// [::1] moves to localhost, where it can frame its previews.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';

/** One request to the workbench on 127.0.0.1, with the Host and headers given. */
function request(port, pathAndQuery, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathAndQuery, headers }, res => {
      res.resume();
      res.on('end', () => resolve(res));
    });
    req.on('error', reject);
    req.end();
  });
}

test('previews name only loopback origins CSP can express, and a page opened at [::1] moves to localhost', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-loopback-origins-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const app = await createWingServer({ homeDir: home, gamesRoot: path.join(home, 'games'), port: 0 });
  try {
    const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
    const { headers } = await fetch(previewOrigin + '/stage.html');
    assert.equal(
      headers.get('content-security-policy'),
      `frame-ancestors 'self' http://localhost:${app.port} http://127.0.0.1:${app.port}`
    );
    // The port alone keeps no page on a thread of its own: the preview has to ask for one.
    assert.equal(headers.get('origin-agent-cluster'), '?1');

    const moved = await request(app.port, '/?project=five-lanterns', {
      Host: `[::1]:${app.port}`,
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Site': 'none'
    });
    assert.equal(moved.statusCode, 307);
    assert.equal(moved.headers.location, `http://localhost:${app.port}/?project=five-lanterns`);

    // Only a page navigation moves; the API answers at [::1] as before.
    const api = await request(app.port, '/api/bootstrap', { Host: `[::1]:${app.port}` });
    assert.equal(api.statusCode, 200);
    const page = await request(app.port, '/', { Host: `127.0.0.1:${app.port}`, 'Sec-Fetch-Dest': 'document' });
    assert.notEqual(page.statusCode, 307);
  } finally {
    await app.close();
  }
});
