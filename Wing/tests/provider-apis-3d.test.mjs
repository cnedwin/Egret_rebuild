// SPDX-License-Identifier: Apache-2.0
// Meshy and Hyper3D Rodin are asked as their documentation stood on 18 December 2026; Tencent's ai3d documentation had
// not changed what Wing sends since 6 December 2026, and provider-apis.test.mjs asks it. The stand-in services and the
// stand-in `meshy` tool keep what Wing sends and answer as the documents show; no request reaches a real service and
// no credit is spent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { cliModelsNote, estimateCliModel, makeCliModel } from '../server/model-cli.mjs';
import { MultimodalByokHub, PROVIDER_CATALOG, withoutRetiredSettings } from '../server/multimodal-byok.mjs';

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

/** A hub whose settings are these, as an earlier Wing may have saved them, in a home of its own. */
function hubWith(t, providers) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-providers-3d-'));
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

const modelIds = provider => PROVIDER_CATALOG.find(entry => entry.id === provider).model3dList.map(model => model.id);

/**
 * A stand-in `meshy` tool of version 1.0, installed as npm installs one: it notes each call, is signed in, refuses
 * 0.8's `--json` as an unknown flag (exit 2), and with `--format json` writes one JSON document over several lines.
 * Its dry run prices a model at 30 credits; `make` keeps `model.glb` and `thumbnail.png` in the folder it is told, or
 * exits with `FAKE_EXIT`.
 */
function installMeshy(t) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-meshy-'));
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
  const log = path.join(bin, 'calls.jsonl');
  const script = [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    'const args = process.argv.slice(2);',
    `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');`,
    "if (args[0] === 'auth') process.exit(0);",
    "if (args.includes('--json')) { console.error('error: unknown option --json'); process.exit(2); }",
    "const format = args[args.indexOf('--format') + 1];",
    "if (!args.includes('--format') || format !== 'json') { console.log('pretty output'); process.exit(0); }",
    "const say = result => console.log(JSON.stringify({ schema_version: 'meshy.cli/v2', command: 'make', ok: true, result, error: null, warnings: [], meta: {} }, null, 2));",
    "if (args.includes('--dry-run')) { say({ dry_run: true, route: 'image', estimated_credits: 30, request: { texture_model: 'meshy-7' } }); process.exit(0); }",
    'if (process.env.FAKE_EXIT) { console.error("refused"); process.exit(Number(process.env.FAKE_EXIT)); }',
    "const out = args[args.indexOf('-o') + 1];",
    'fs.mkdirSync(out, { recursive: true });',
    "fs.writeFileSync(path.join(out, 'model.glb'), 'glTF-meshy-stand-in');",
    "fs.writeFileSync(path.join(out, 'thumbnail.png'), 'png-meshy-stand-in');",
    "fs.writeFileSync(path.join(out, 'meta.json'), '{}');",
    "say({ submission: { task_id: 'task-1' } });"
  ].join('\n');
  if (process.platform === 'win32') {
    const target = path.join(bin, 'node_modules', 'meshy-cli', 'bin', 'meshy.js');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, script);
    fs.writeFileSync(
      path.join(bin, 'meshy.cmd'),
      `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%_prog%"  "%dp0%\\node_modules\\meshy-cli\\bin\\meshy.js" %*\r\n`
    );
  } else {
    fs.writeFileSync(path.join(bin, 'meshy'), script, { mode: 0o755 });
  }
  const env = { ...process.env, PATH: [bin, path.dirname(process.execPath)].join(path.delimiter) };
  delete env.Path;
  delete env.FAKE_EXIT;
  const calls = () =>
    fs.existsSync(log)
      ? fs
          .readFileSync(log, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map(line => JSON.parse(line))
      : [];
  return { env, calls };
}

/** A game folder whose last playtest drew the front and back of the slot `city`. */
function gameWithViews(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-meshy-game-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const views = path.join(dir, '.wing', 'studio', 'playtest', 'round-1', 'views');
  fs.mkdirSync(views, { recursive: true });
  fs.writeFileSync(path.join(views, 'city-front.png'), 'front');
  fs.writeFileSync(path.join(views, 'city-back.png'), 'back');
  return dir;
}

test("Meshy's tool 1.0 is asked for JSON as it takes it now, prices a model by its dry run and keeps its picture", async t => {
  const { env, calls } = installMeshy(t);
  const dir = gameWithViews(t);
  const made = await makeCliModel('meshy-cli', { projectDir: dir, slotId: 'city', label: '城池', env });
  const make = calls().find(args => args[0] === 'make' && !args.includes('--dry-run'));
  assert.deepEqual(make.slice(0, 4), [
    'make',
    path.join(dir, '.wing', 'studio', 'playtest', 'round-1', 'views', 'city-front.png'),
    '--format',
    'json'
  ]);
  assert.ok(!make.includes('--json'));
  assert.equal(made.provider, 'Meshy CLI');
  assert.equal(made.from, 'views');
  assert.equal(fs.readFileSync(path.join(dir, 'assets', path.basename(made.glbUrl)), 'utf8'), 'glTF-meshy-stand-in');
  // The picture `meshy make` keeps beside the model is the slot's picture in the art panel.
  assert.ok(made.previewUrl, 'a picture of the model');
  assert.equal(fs.readFileSync(path.join(dir, 'assets', path.basename(made.previewUrl)), 'utf8'), 'png-meshy-stand-in');

  // The dry run, one JSON document over several lines, names what a model costs.
  assert.deepEqual(await estimateCliModel('meshy-cli', { projectDir: dir, slotId: 'city', env }), { credits: 30 });
  const waiting = [{ id: 'city', kind: 'model3d', prompt: 'a walled city' }];
  assert.match(
    await cliModelsNote('meshy-cli', { projectDir: dir, waiting, env }),
    /已选 Meshy CLI：1 个模型槽位等着做，按它的预估每个约 30 点/
  );

  // Its exit codes are told as what they mean.
  await assert.rejects(
    makeCliModel('meshy-cli', { projectDir: dir, slotId: 'city', label: '城池', env: { ...env, FAKE_EXIT: '9' } }),
    /Meshy CLI 没有做成「城池」的模型：Meshy 点数不足，或账户的套餐不能生成模型/
  );
  await assert.rejects(
    makeCliModel('meshy-cli', { projectDir: dir, slotId: 'city', env: { ...env, FAKE_EXIT: '10' } }),
    /不知道任务有没有建成/
  );
});

test("Meshy's models are the ones it serves now, and those it shuts are read as the ones it names in their place", async t => {
  assert.deepEqual(modelIds('meshy'), ['latest', 'meshy-7.5', 'meshy-7.1', 'meshy-6-lite']);
  assert.equal(withoutRetiredSettings('meshy', { model3d: 'meshy-7' }).model3d, 'meshy-7.1');
  assert.equal(withoutRetiredSettings('meshy', { model3d: 'meshy-6' }).model3d, 'meshy-7.5');
  assert.equal(withoutRetiredSettings('meshy', { model3d: 'meshy-6-lite' }).model3d, 'meshy-6-lite');

  const service = await standIn(t, request => {
    if (request.method === 'POST' && request.url === '/text-to-3d') {
      return { status: 202, json: { id: 'task-1', result: 'task-1', status: 'PENDING', output: null } };
    }
  });
  const { hub, project } = hubWith(t, { meshy: { apiKey: 'm', baseUrl: service.base, model3d: 'meshy-6' } });
  const made = await hub.generateSlotAsset({
    slotId: 'city',
    kind: 'model3d',
    prompt: 'a walled city',
    projectDir: project,
    providerOverride: 'meshy'
  });
  assert.equal(made.taskId, 'task-1');
  assert.match(made.provider, /meshy-7\.5/);
  assert.deepEqual(service.requests[0].json, {
    ai_model: 'meshy-7.5',
    prompt: 'a walled city',
    should_texture: false,
    should_remesh: true
  });
});

test("Rodin's tiers are Gen-2.5's from Extreme-Low to Max, and the tier picked is the one asked for", async t => {
  assert.deepEqual(modelIds('rodin'), [
    'Gen-2.5-Low',
    'Gen-2.5-Medium',
    'Gen-2.5-High',
    'Gen-2.5-Extreme-Low',
    'Gen-2.5-Extreme-High',
    'Gen-2.5-Max'
  ]);
  const service = await standIn(t, request => {
    if (request.url === '/rodin') {
      return { status: 201, json: { uuid: 'task-1', jobs: { uuids: ['job-a'], subscription_key: 'key-1' } } };
    }
  });
  const { hub, project } = hubWith(t, { rodin: { apiKey: 'r', baseUrl: service.base, model3d: 'Gen-2.5-Max' } });
  const made = await hub.generateSlotAsset({
    slotId: 'hero',
    kind: 'model3d',
    prompt: 'a knight',
    projectDir: project,
    providerOverride: 'rodin'
  });
  assert.equal(made.taskId, 'task-1|key-1');
  const form = service.requests[0];
  assert.equal(form.headers.authorization, 'Bearer r');
  const text = form.raw.toString('utf8');
  for (const [field, value] of [
    ['prompt', 'a knight'],
    ['tier', 'Gen-2.5-Max'],
    ['geometry_file_format', 'glb'],
    ['mesh_mode', 'Raw'],
    ['quality', 'medium']
  ])
    assert.match(text, new RegExp(`name="${field}"\\r\\n\\r\\n${value}\\r\\n`), field);
});
