// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';
import { bindWorkbench } from '../server/play-preview.mjs';

function tempRegistry(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-reserved-workbench-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const registry = path.join(home, 'preview-origins');
  fs.mkdirSync(registry);
  return { home, registry };
}

test('A workbench cannot take the registered loopback preview port of an inactive instance', async t => {
  const { home, registry } = tempRegistry(t);
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  try {
    const original = await createWingServer({ homeDir: home, gamesRoot: path.join(home, 'one'), port: 0 });
    let preview;
    try {
      preview = new URL((await (await fetch(original.url + '/api/bootstrap')).json()).previewOrigin);
    } finally {
      await original.close();
    }
    const record = path.join(
      registry,
      fs.readdirSync(registry).find(name => name.endsWith('-local.json'))
    );
    const saved = fs.readFileSync(record);
    const options = { homeDir: home, gamesRoot: path.join(home, 'two'), port: Number(preview.port) };
    await assert.rejects(
      async () => {
        const unexpected = await createWingServer(options);
        await unexpected.close();
      },
      error => error.message.includes(preview.port) && /reserved/i.test(error.message)
    );
    assert.deepEqual(fs.readFileSync(record), saved);
    const independent = await createWingServer({ ...options, port: 0 });
    try {
      assert.notEqual(independent.port, Number(preview.port));
      assert.equal((await fetch(independent.url + '/api/health')).status, 200);
    } finally {
      await independent.close();
    }
  } finally {
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  }
});

test('A fixed port is rechecked after binding and a LAN-only registration leaves loopback available', async t => {
  const { registry } = tempRegistry(t);
  const server = http.createServer();
  try {
    await bindWorkbench(server, '127.0.0.1', 0, registry);
    const port = server.address().port;
    await new Promise(resolve => server.close(resolve));

    const record = path.join(registry, 'other-local.json');
    server.once('listening', () => {
      fs.writeFileSync(record, JSON.stringify({ host: 'localhost', port }));
    });
    await assert.rejects(bindWorkbench(server, '127.0.0.1', port, registry), /reserved/i);
    assert.equal(server.listening, false);

    fs.writeFileSync(record, JSON.stringify({ host: '192.0.2.1', port }));
    await bindWorkbench(server, '127.0.0.1', port, registry);
    assert.equal(server.address().port, port);
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});

test('Ephemeral allocation drops connections until the bound port passes a fresh registry check', async t => {
  const { registry } = tempRegistry(t);
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    res.end('ready');
  });
  const listen = server.listen.bind(server);
  const candidates = [];
  // Delay only this fixture's listen callback to make the pre-activation interval observable.
  t.mock.method(server, 'listen', (port, host, ready) =>
    listen(port, host, () => {
      const candidate = server.address().port;
      candidates.push(candidate);
      if (candidates.length !== 1) {
        ready();
        return;
      }
      fs.writeFileSync(path.join(registry, 'prior-lan.json'), JSON.stringify({ host, port: candidate }));
      const probe = http.get({ host, port: candidate, path: '/', agent: false }, res => {
        res.resume();
        res.once('end', ready);
      });
      probe.once('error', ready);
      probe.setTimeout(2000, () => probe.destroy());
    })
  );
  try {
    await bindWorkbench(server, '127.0.0.1', 0, registry);
    assert.ok(candidates.length >= 2);
    assert.notEqual(server.address().port, candidates[0]);
    assert.equal(requests, 0, 'The candidate must not dispatch HTTP before approval');
    assert.equal(await (await fetch('http://127.0.0.1:' + server.address().port)).text(), 'ready');
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});
