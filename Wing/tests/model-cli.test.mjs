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
  sheetViewsOfSlot,
  tripoClips,
  turnGlb,
  viewsOfSlot
} from '../server/model-cli.mjs';
import { MultimodalByokHub } from '../server/multimodal-byok.mjs';

test('the model badge, the single slot and the batch agree on automatic routing', async t => {
  const hub = new MultimodalByokHub();
  const cfg = { preferredBrain: 'auto', preferred3dProvider: 'auto', preferredCli: 'auto' };
  hub.loadRawConfig = () => cfg;
  hub.resolveLocalClis = () => [{ id: 'codex', name: 'local Codex', binaryPath: 'fixture' }];
  const badge = () => hub.getPublicStatus().omniPlan.tasks.model3d;
  assert.equal(badge().preview, true);
  assert.match(badge().detail, /local Codex/);
  cfg.meshy = { apiKey: 'fixture' };
  cfg.hunyuan3d = { apiKey: 'fixture' };
  // A key alone lets no service make models unasked, and the badge says the creator picks each.
  assert.equal(hub.modelFillingProvider(), null);
  assert.equal(hub.getPublicStatus().modelService.id, 'meshy');
  assert.match(badge().badge + badge().detail, /逐个生成.*美术面板逐个点「生成 3D 模型」/);
  cfg.autoFill3dModels = true;
  assert.match(badge().badge + badge().detail, /自动生成.*最多 8 个/);
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-routing-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  hub.modelService = id => ({ make: async () => id + '-fixture' });
  for (const [preference, expected] of [
    ['auto', 'meshy'],
    ['hunyuan3d', 'hunyuan3d']
  ]) {
    cfg.preferred3dProvider = preference;
    const status = hub.getPublicStatus();
    assert.equal(status.modelService.id, expected);
    assert.ok(badge().detail.includes(status.modelService.name));
    assert.equal(hub.modelFillingProvider(), expected);
    const made = await hub.generateSlotAsset({ kind: 'model3d', slotId: 'tower', label: 'Tower', projectDir });
    assert.equal(made.taskId, expected + '-fixture');
  }
  cfg.preferred3dProvider = 'agent';
  assert.equal(hub.modelFillingProvider(), null);
  assert.equal(badge().preview, true);
  hub.resolveLocalClis = () => [{ id: 'other', name: 'other' }];
  assert.equal(badge().badge, '待配置');
});
import { modelSlotsLine } from '../server/studio-replies.mjs';

/**
 * A stand-in tool installed as npm installs one: on Windows a `.cmd` shim naming its script, elsewhere the script on
 * the PATH. It notes each call, signs in unless `FAKE_SIGNED_OUT`, estimates 30 credits beside a balance of 500, and
 * makes a model of the files given in the folder it is told, or exits with `FAKE_EXIT`. As Tripo's tool, it checks a
 * model's body (`FAKE_BODY`, `none` for one it cannot rig), rigs it, gives it clips and converts it, each a task of its
 * own that leaves a small glTF binary and costs 25, 40 and 10 credits; the step named in `FAKE_FAIL_STEP` fails.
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
    "const step = args[0] === 'make' ? 'make' : args[0] === 'task' ? 'get' : args[1];",
    "if (process.env.FAKE_FAIL_STEP === step) { console.error('task failed'); process.exit(6); }",
    "if (step === 'check') { console.log(JSON.stringify({ task_id: 'check-1', credits_consumed: 0 })); process.exit(0); }",
    "if (step === 'get') { const body = process.env.FAKE_BODY || 'biped'; console.log(JSON.stringify({ output: body === 'none' ? { riggable: false } : { riggable: true, rig_type: body } })); process.exit(0); }",
    'const glb = name => {',
    "  let text = JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ name }] });",
    "  while (Buffer.byteLength(text) % 4) text += ' ';",
    '  const body = Buffer.from(text);',
    '  const head = Buffer.alloc(20);',
    '  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + body.length, 8);',
    '  head.writeUInt32LE(body.length, 12); head.writeUInt32LE(0x4e4f534a, 16);',
    '  return Buffer.concat([head, body]);',
    '};',
    "const out = args[args.indexOf('-o') + 1];",
    "const folder = path.join(out, 'task-' + step);",
    'fs.mkdirSync(folder, { recursive: true });',
    "fs.writeFileSync(path.join(folder, 'model.glb'), step === 'make' ? 'glTF-stand-in' : glb(step));",
    "if (step === 'make') fs.writeFileSync(path.join(folder, 'preview.png'), 'png-stand-in');",
    'const credits = { make: 30, rig: 25, retarget: 40, convert: 10 }[step];',
    "console.log('working…');",
    "console.log(JSON.stringify({ task_id: step + '-1', files: { model: path.join(folder, 'model.glb') }, credits_consumed: credits }));"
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

/** The names of a glTF binary's root node of its first scene and of that node's first child. */
function sceneOf(file) {
  const bytes = fs.readFileSync(file);
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
  const root = json.nodes[json.scenes[0].nodes[0]];
  return [root.name, json.nodes[root.children?.[0]]?.name];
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
  assert.equal(made.credits, 40, 'made for 30 and made smaller for 10');
  assert.equal(made.provider, 'Tripo CLI');
  assert.equal(made.rigged, undefined, 'a slot not of a figure is not rigged');
  assert.match(made.glbUrl, new RegExp(`^/games-live/${path.basename(dir)}/assets/city-\\d+\\.glb$`));
  assert.equal(made.url, made.previewUrl);
  assert.deepEqual(sceneOf(path.join(dir, 'assets', path.basename(made.glbUrl))), ['facing', 'convert']);
  assert.match(made.message, /按游戏里这个模型的正面和背面.*用了 40 点/);
  const make = calls().find(args => args[0] === 'make');
  assert.deepEqual(make.slice(1, 3), views, 'the two views, as `tripo make front.png back.png`');
  assert.deepEqual(make.slice(3, 9), ['-p', 'face_limit=20000', '--json', '--no-open', '--yes', '-o']);
  const convert = calls().find(args => args[0] === 'model' && args[1] === 'convert');
  assert.deepEqual(convert.slice(2, 9), [
    'make-1',
    '--format',
    'GLTF',
    '--texture-size',
    '1024',
    '--texture-format',
    'JPEG'
  ]);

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

test('a figure is made from its model sheet, rigged as its body, given its clips, made smaller and turned to face +z', async t => {
  const { env, calls } = installTool(t, 'tripo');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-cli-sheet-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const views = path.join(dir, '.wing', 'studio', 'playtest', 'round-1', 'views');
  fs.mkdirSync(views, { recursive: true });
  for (const file of [
    'hero-front.png',
    'hero-back.png',
    'hero-sheet-front.png',
    'hero-sheet-side.png',
    'hero-sheet-back.png'
  ])
    fs.writeFileSync(path.join(views, file), file);
  const relative = files => files.map(file => path.relative(views, file));
  assert.deepEqual(relative(sheetViewsOfSlot(dir, 'hero')), ['hero-sheet-front.png', 'hero-sheet-back.png']);
  assert.deepEqual(
    relative(viewsOfSlot(dir, 'hero')),
    ['hero-front.png', 'hero-back.png'],
    'a sheet is not a view of the model'
  );

  const made = await makeCliModel('tripo-cli', { projectDir: dir, slotId: 'hero', label: '主角', rig: true, env });
  assert.equal(made.from, 'sheet');
  assert.equal(made.rigged, 'biped');
  assert.deepEqual(made.clips, ['idle', 'walk', 'slash', 'jump']);
  assert.equal(made.credits, 105, '30 to make, 25 to rig, 40 for the clips, 10 to make it smaller');
  assert.match(
    made.message,
    /已由 Tripo CLI 按它的设定图做好「主角」的模型，绑上骨骼并配了 idle、walk、slash、jump 动作，用了 105 点$/
  );
  const steps = calls().filter(args => !['whoami'].includes(args[0]));
  assert.deepEqual(
    steps.map(args => args.slice(0, 2).join(' ')),
    [
      'make ' + path.join(views, 'hero-sheet-front.png'),
      'anim check',
      'task get',
      'anim rig',
      'anim retarget',
      'model convert'
    ]
  );
  assert.deepEqual(steps[0].slice(1, 3), [
    path.join(views, 'hero-sheet-front.png'),
    path.join(views, 'hero-sheet-back.png')
  ]);
  assert.deepEqual(steps[2].slice(2, 3), ['check-1'], 'the check is read back by its task');
  assert.deepEqual(steps[3].slice(2, 5), ['make-1', '--rig-type', 'biped']);
  assert.deepEqual(steps[4].slice(2, 9), [
    'rig-1',
    '--animation',
    'preset:idle',
    'preset:walk',
    'preset:slash',
    'preset:jump',
    '--animate-in-place'
  ]);
  assert.equal(steps[5][2], 'retarget-1', 'the model with its clips is made smaller');
  // Turned a quarter about the vertical, from Tripo's +x to Wing's +z, its own root under the turn.
  const file = path.join(dir, 'assets', path.basename(made.glbUrl));
  assert.deepEqual(sceneOf(file), ['facing', 'convert']);
  const bytes = fs.readFileSync(file);
  const turn = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8')).nodes.find(
    node => node.name === 'facing'
  );
  assert.ok(
    Math.abs(turn.rotation[1] + Math.SQRT1_2) < 1e-9 && Math.abs(turn.rotation[3] - Math.SQRT1_2) < 1e-9,
    String(turn.rotation)
  );

  // A body of four legs walks as its kind does; a model Tripo cannot rig is kept unrigged; a failed step is said.
  assert.deepEqual(tripoClips('quadruped'), ['preset:idle', 'preset:quadruped:walk']);
  assert.deepEqual(tripoClips('serpentine'), ['preset:idle', 'preset:serpentine:march']);
  assert.deepEqual(tripoClips('avian'), ['preset:idle']);
  const four = await makeCliModel('tripo-cli', {
    projectDir: dir,
    slotId: 'hero',
    label: '狼',
    rig: true,
    env: { ...env, FAKE_BODY: 'quadruped' }
  });
  assert.deepEqual(four.clips, ['idle', 'quadruped:walk']);
  assert.ok(calls().some(args => args[1] === 'rig' && args.includes('quadruped')));
  const stiff = await makeCliModel('tripo-cli', {
    projectDir: dir,
    slotId: 'hero',
    label: '石像',
    rig: true,
    env: { ...env, FAKE_BODY: 'none' }
  });
  assert.equal(stiff.rigged, undefined);
  assert.match(stiff.message, /用了 40 点。Tripo 认为这个模型绑不了骨骼，保留未绑骨的模型$/);
  const still = await makeCliModel('tripo-cli', {
    projectDir: dir,
    slotId: 'hero',
    label: '主角',
    rig: true,
    env: { ...env, FAKE_FAIL_STEP: 'retarget' }
  });
  assert.equal(still.rigged, 'biped');
  assert.deepEqual(still.clips, []);
  assert.match(still.message, /绑上了骨骼，用了 65 点。绑了骨骼，但没有配上动作：建模任务失败/);
  assert.equal(turnGlb(Buffer.from('not a model'), -90), null);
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
  const choose = (choice, more = { autoFill3dModels: true }) =>
    fs.writeFileSync(
      path.join(home, 'providers.local.json'),
      JSON.stringify({ preferred3dProvider: choice, tripo: { apiKey: 'tsk_stand_in' }, ...more })
    );
  choose('agent');
  let hub = new MultimodalByokHub();
  assert.equal(hub.modelFillingProvider(), null, 'the agent alone: no service, though a key is set');
  assert.equal(hub.modelCliChoice(), null);
  choose('tripo');
  hub = new MultimodalByokHub();
  assert.equal(hub.modelFillingProvider(), 'tripo');
  // Settings saved before the choice existed, or damaged since, do not let the service work unasked.
  for (const more of [{}, { autoFill3dModels: 'true' }, { autoFill3dModels: 1 }, { autoFill3dModels: null }]) {
    choose('tripo', more);
    hub = new MultimodalByokHub();
    assert.equal(hub.modelFillingProvider(), null, JSON.stringify(more));
    assert.equal(hub.pick3dProvider(), 'tripo');
    assert.equal(hub.getPublicStatus().autoFill3dModels, false);
  }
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
