// SPDX-License-Identifier: Apache-2.0
// The 3D services' own command-line tools, Tripo's `tripo` and Meshy's `meshy`, as AI Center's choice of how a 3D
// game's models are made. The tools here are stand-ins that answer as the services' documents describe: no request
// is made to either service and no credit is spent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  cliModelsNote,
  creditsOf,
  estimateCliModel,
  findProgram,
  lastJson,
  makeCliModel,
  modelCliPresence,
  modelCliStatus,
  viewsOfSlot
} from '../server/model-cli.mjs';
import { MultimodalByokHub } from '../server/multimodal-byok.mjs';
import { modelSlotsLine } from '../server/studio-replies.mjs';

/**
 * A stand-in tool installed as npm installs one: on Windows a `.cmd` shim naming its script, elsewhere the script on
 * the PATH. It notes each call, signs in unless `FAKE_SIGNED_OUT`, estimates 30 credits beside a balance of 500, and
 * makes a model of the files given in the folder it is told, or exits with `FAKE_EXIT`.
 */
function installTool(t, command) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${command}-`));
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
  const log = path.join(bin, 'calls.jsonl');
  const script = [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    'const args = process.argv.slice(2);',
    `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');`,
    "if (args[0] === 'whoami' || args[0] === 'auth') process.exit(process.env.FAKE_SIGNED_OUT ? 3 : 0);",
    "if (args.includes('--dry-run')) { console.log('planning'); console.log(JSON.stringify({ plan: { estimated_credits: 30 }, balance: 500 })); process.exit(0); }",
    'if (process.env.FAKE_EXIT) { console.error("refused"); process.exit(Number(process.env.FAKE_EXIT)); }',
    "const out = args[args.indexOf('-o') + 1];",
    'fs.mkdirSync(path.join(out, "task-1"), { recursive: true });',
    "fs.writeFileSync(path.join(out, 'task-1', 'model.glb'), 'glTF-stand-in');",
    "fs.writeFileSync(path.join(out, 'task-1', 'preview.png'), 'png-stand-in');",
    "console.log('working…');",
    "console.log(JSON.stringify({ task_id: 't1', files: { model: path.join(out, 'task-1', 'model.glb') }, credits_consumed: 30 }));"
  ].join('\n');
  if (process.platform === 'win32') {
    const target = path.join(bin, 'node_modules', `${command}-cli`, 'bin', `${command}.js`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, script);
    fs.writeFileSync(
      path.join(bin, `${command}.cmd`),
      `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%_prog%"  "%dp0%\\node_modules\\${command}-cli\\bin\\${command}.js" %*\r\n`
    );
  } else {
    fs.writeFileSync(path.join(bin, command), script, { mode: 0o755 });
  }
  const env = { ...process.env, PATH: [bin, path.dirname(process.execPath)].join(path.delimiter) };
  delete env.Path;
  delete env.FAKE_SIGNED_OUT;
  delete env.FAKE_EXIT;
  const calls = () =>
    fs.existsSync(log)
      ? fs
          .readFileSync(log, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map(line => JSON.parse(line))
      : [];
  return { bin, env, calls };
}

/** A game folder whose last playtest drew the front and back of `city-a`, as model-check keeps them. */
function gameWithViews(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-cli-game-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const round of ['round-1', 'round-2']) {
    const views = path.join(dir, '.wing', 'studio', 'playtest', round, 'views');
    fs.mkdirSync(views, { recursive: true });
    fs.writeFileSync(path.join(views, 'city-a-front.png'), round);
    fs.writeFileSync(path.join(views, 'city-a-back.png'), round);
  }
  const newer = path.join(dir, '.wing', 'studio', 'playtest', 'round-2', 'views', 'city-a-front.png');
  fs.utimesSync(newer, new Date(), new Date(Date.now() + 5000));
  return dir;
}

test('a tool is found as npm installs it and run without a shell, or said to be missing', t => {
  const { env } = installTool(t, 'tripo');
  const program = findProgram('tripo', { env });
  assert.ok(program, 'found on the PATH');
  if (process.platform === 'win32') {
    assert.equal(program.file, process.execPath, 'the shim’s script, run by this Node');
    assert.match(program.args[0], /tripo-cli[\\/]bin[\\/]tripo\.js$/);
  }
  assert.equal(findProgram('meshy', { env }), null);
  assert.deepEqual(modelCliPresence({ env }), { 'tripo-cli': true, 'meshy-cli': false });
});

test('a tool not signed in, or not there, is told with what the creator runs next', async t => {
  const { env } = installTool(t, 'tripo');
  const ready = await modelCliStatus('tripo-cli', { env });
  assert.equal(ready.installed, true);
  assert.equal(ready.signedIn, true);
  const out = await modelCliStatus('tripo-cli', { env: { ...env, FAKE_SIGNED_OUT: '1' } });
  assert.equal(out.signedIn, false);
  assert.match(out.problem, /tripo login --region cn/);
  const missing = await modelCliStatus('meshy-cli', { env });
  assert.equal(missing.installed, false);
  assert.match(missing.problem, /npm install -g meshy-cli.*meshy auth login/);
});

test("a slot's model is made from the game's own front and back of it, and kept in the game's assets", async t => {
  const { env, calls } = installTool(t, 'tripo');
  const dir = gameWithViews(t);
  const views = viewsOfSlot(dir, 'city');
  assert.deepEqual(
    views.map(file => path.relative(dir, file).split(path.sep).join('/')),
    ['.wing/studio/playtest/round-2/views/city-a-front.png', '.wing/studio/playtest/round-2/views/city-a-back.png'],
    'the newest views of a thing of the slot'
  );
  assert.deepEqual(viewsOfSlot(dir, 'castle'), []);
  const made = await makeCliModel('tripo-cli', {
    projectDir: dir,
    slotId: 'city',
    label: '城池',
    prompt: 'a walled city',
    env
  });
  assert.equal(made.from, 'views');
  assert.equal(made.credits, 30);
  assert.equal(made.provider, 'Tripo CLI');
  assert.match(made.glbUrl, new RegExp(`^/games-live/${path.basename(dir)}/assets/city-\\d+\\.glb$`));
  assert.equal(made.url, made.previewUrl);
  assert.equal(fs.readFileSync(path.join(dir, 'assets', path.basename(made.glbUrl)), 'utf8'), 'glTF-stand-in');
  assert.match(made.message, /按游戏里这个模型的正面和背面.*用了 30 点/);
  const make = calls().find(args => args[0] === 'make');
  assert.deepEqual(make.slice(1, 3), views, 'the two views, as `tripo make front.png back.png`');
  assert.deepEqual(make.slice(3, 7), ['--json', '--no-open', '--yes', '-o']);

  // Without views, the slot's description.
  const plain = await makeCliModel('tripo-cli', {
    projectDir: dir,
    slotId: 'castle',
    prompt: 'a castle on a crag',
    env
  });
  assert.equal(plain.from, 'prompt');
  assert.equal(
    calls()
      .filter(args => args[0] === 'make')
      .at(-1)[1],
    'a castle on a crag'
  );
});

test("a tool's refusal is told by what its exit code means, and a dry run costs nothing and names no balance", async t => {
  const { env, calls } = installTool(t, 'tripo');
  const dir = gameWithViews(t);
  await assert.rejects(
    makeCliModel('tripo-cli', { projectDir: dir, slotId: 'city', label: '城池', env: { ...env, FAKE_EXIT: '4' } }),
    /没有做成「城池」的模型：Tripo 账户点数不足/
  );
  await assert.rejects(
    makeCliModel('tripo-cli', { projectDir: dir, slotId: 'city', env: { ...env, FAKE_SIGNED_OUT: '1' } }),
    /还没有登录/
  );
  assert.deepEqual(await estimateCliModel('tripo-cli', { projectDir: dir, slotId: 'city', env }), { credits: 30 });
  assert.ok(calls().some(args => args.includes('--dry-run')));
  assert.deepEqual(await estimateCliModel('meshy-cli', { projectDir: dir, slotId: 'city', env }), { credits: null });
  assert.equal(creditsOf({ balance: 500, available_credits: 480 }), null);
  assert.equal(creditsOf({ credits_breakdown: [{ credits_consumed: 12 }] }), 12);
  assert.deepEqual(lastJson('progress\n{"a":1}\nnot json\n'), { a: 1 });
  assert.equal(lastJson('nothing'), null);
});

test('once a game is made, a chosen tool is told as waiting and priced, never run on its own', async t => {
  const { env, calls } = installTool(t, 'tripo');
  const dir = gameWithViews(t);
  const waiting = [
    { id: 'city', kind: 'model3d', prompt: 'a walled city' },
    { id: 'soldier', kind: 'model3d', prompt: 'a soldier' }
  ];
  const note = await cliModelsNote('tripo-cli', { projectDir: dir, waiting, env });
  assert.match(note, /已选 Tripo CLI：2 个模型槽位等着做，按它的预估每个约 30 点/);
  assert.match(note, /在美术面板逐个点「生成 3D 模型」/);
  assert.ok(!calls().some(args => args[0] === 'make' && !args.includes('--dry-run')), 'nothing made');
  assert.equal(await cliModelsNote('tripo-cli', { projectDir: dir, waiting: [], env }), '');
  assert.match(await cliModelsNote('meshy-cli', { projectDir: dir, waiting, env }), /没有 meshy 命令/);
  assert.match(modelSlotsLine(waiting, 'tripo-cli'), /已选 Tripo CLI，为免自动扣点不会自动去做/);
});

test("AI Center's choice of how models are made: the agent alone, a service, or a service's tool a slot at a time", async t => {
  const { env } = installTool(t, 'tripo');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-choice-'));
  // On Windows the environment's names are one whatever their case: PATH is Path.
  const previous = { EGRET_WING_HOME: process.env.EGRET_WING_HOME, PATH: process.env.PATH };
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    for (const [name, value] of Object.entries(previous))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const choose = choice =>
    fs.writeFileSync(
      path.join(home, 'providers.local.json'),
      JSON.stringify({ preferred3dProvider: choice, tripo: { apiKey: 'tsk_stand_in' } })
    );
  choose('agent');
  let hub = new MultimodalByokHub();
  assert.equal(hub.modelFillingProvider(), null, 'the agent alone: no service, though a key is set');
  assert.equal(hub.modelCliChoice(), null);
  choose('tripo');
  hub = new MultimodalByokHub();
  assert.equal(hub.modelFillingProvider(), 'tripo');
  choose('tripo-cli');
  hub = new MultimodalByokHub();
  assert.equal(hub.modelFillingProvider(), null, 'a tool makes nothing on its own');
  assert.equal(hub.modelCliChoice(), 'tripo-cli');
  process.env.PATH = env.PATH;
  assert.equal(hub.getPublicStatus().modelClis['tripo-cli'], true);
  // The art panel's「生成 3D 模型」for a slot runs the tool.
  const project = path.join(home, 'games', 'probe');
  fs.mkdirSync(project, { recursive: true });
  const made = await hub.generateSlotAsset({
    slotId: 'tower',
    label: '箭塔',
    kind: 'model3d',
    prompt: 'an arrow tower',
    projectDir: project
  });
  assert.equal(made.provider, 'Tripo CLI');
  assert.equal(made.from, 'prompt');
  assert.ok(fs.existsSync(path.join(project, 'assets', path.basename(made.glbUrl))));
});
