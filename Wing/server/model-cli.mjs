// SPDX-License-Identifier: Apache-2.0
// The 3D services' own command-line tools, as a creator installs them and signs in on this computer: Tripo's `tripo`
// and Meshy's `meshy`. A creator who picks one in AI Center pays from their own account there; Wing keeps no key.
//
// Wing makes a model with one only when the creator asks for a slot's model in the art panel: what the creator clicks
// is the go-ahead to spend. After a game is made Wing says how many slots wait and what one costs, from the tool's own
// dry run, which spends nothing. A figure built to a model sheet is made from the sheet's front and back,
// cut from it by a playtest; any other model from the front and the back of the game's own model of the slot, as a
// playtest drew them (`server/model-check.mjs`), so that it keeps the shape and colours the game was built with;
// without them, from the slot's description.
//
// With Tripo, a slot of a figure (`"rig": true`) is then rigged as the tool finds its body and given the clips a game's
// figures share, playing in place; every model's pictures are made 1024 pixels as JPEG; and the model, which Tripo
// makes facing +x, is turned to face +z as Wing's models do. A run of tripo-cli 0.7.2 on 9 December 2026 made a model
// of 12.7 MB with its pictures at 4096, 2.8 MB at 1024, and its clip `hurt` was a fall held on the ground for 13.9
// seconds, so it is not asked for: a figure without a clip of a move makes the move by itself in the runtime.
//
// The commands and their options are as the tools' documents describe them on 7 December 2026: tripo-cli 0.9.0
// (developers.tripo3d.com/en/docs/cli.md) and meshy-cli (docs.meshy.ai/en/api/cli). The tests run stand-in tools; no
// request was made to either service.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { MODEL_VIEWS, viewName } from './model-check.mjs';

/** The most triangles a model is made with: a figure of the size Tripo makes at its best, for a game on a phone. */
const FACE_LIMIT = 20000;

/**
 * The clips a rigged figure is given, by the body Tripo finds: what `wing.act` and a moving thing play. A biped walks,
 * stands, slashes and jumps; another body walks or marches as its kind does. Hits and deaths are left to the runtime.
 */
export function tripoClips(body) {
  if (body === 'biped') return ['preset:idle', 'preset:walk', 'preset:slash', 'preset:jump'];
  if (['quadruped', 'hexapod', 'octopod'].includes(body)) return ['preset:idle', `preset:${body}:walk`];
  if (['serpentine', 'aquatic'].includes(body)) return ['preset:idle', `preset:${body}:march`];
  return ['preset:idle'];
}

/** The tools, by the name AI Center gives the choice of each. */
export const MODEL_CLIS = {
  'tripo-cli': {
    name: 'Tripo CLI',
    command: 'tripo',
    install: 'npm install -g tripo-cli',
    signIn: 'tripo login --region cn',
    signedIn: ['whoami'],
    make: (inputs, out) => [
      'make',
      ...inputs,
      '-p',
      `face_limit=${FACE_LIMIT}`,
      '--json',
      '--no-open',
      '--yes',
      '-o',
      out
    ],
    estimate: inputs => ['make', ...inputs, '--dry-run', '--json', '--no-open'],
    // Whether a model can be rigged, and as what body: the check's task, read back.
    check: task => ['anim', 'check', task, '--json', '--no-open', '--yes'],
    read: task => ['task', 'get', task, '--json'],
    rig: (task, body, out) => [
      'anim',
      'rig',
      task,
      '--rig-type',
      body,
      '--out-format',
      'glb',
      '--json',
      '--no-open',
      '--yes',
      '-o',
      out
    ],
    clips: (task, body, out) => [
      'anim',
      'retarget',
      task,
      '--animation',
      ...tripoClips(body),
      '--animate-in-place',
      '--out-format',
      'glb',
      '--json',
      '--no-open',
      '--yes',
      '-o',
      out
    ],
    slim: (task, out) => [
      'model',
      'convert',
      task,
      '--format',
      'GLTF',
      '--texture-size',
      '1024',
      '--texture-format',
      'JPEG',
      '--json',
      '--no-open',
      '--yes',
      '-o',
      out
    ],
    // Tripo's models face +x: turned by this many degrees about the vertical, they face +z.
    facing: -90,
    // `tripo make front.png back.png` makes a model from the two.
    images: 2,
    exits: {
      2: '命令的参数不对',
      3: '没有登录：在终端运行 tripo login --region cn（海外账号用 --region ov）',
      4: 'Tripo 账户点数不足：运行 tripo topup 充值',
      5: '描述或图片被 Tripo 的内容规则拒绝',
      6: '建模任务失败（冻结的点数已退回），或等待超时：可以用 tripo task watch 接着等',
      7: '网络错误',
      8: '找不到任务或文件',
      9: '请求太频繁，稍后再试'
    }
  },
  // Meshy's tool as its document described meshy-cli 1.0 on 18 December 2026 (docs.meshy.ai/en/api/cli): 1.0 calls
  // Meshy's API v2 and prints its answer as one JSON document with `--format json`, which replaced 0.8's `--json`;
  // `make --dry-run` prices a model and spends nothing, and its exit codes are its own.
  'meshy-cli': {
    name: 'Meshy CLI',
    command: 'meshy',
    install: 'npm install -g meshy-cli',
    signIn: 'meshy auth login',
    signedIn: ['auth', 'status'],
    make: (inputs, out) => ['make', ...inputs, '--format', 'json', '-o', out],
    estimate: inputs => ['make', ...inputs, '--dry-run', '--format', 'json'],
    // `meshy make image.png` makes a textured model from one picture and keeps `model.glb` and `thumbnail.png`.
    images: 1,
    preview: 'thumbnail.png',
    exits: {
      2: '命令的参数不对',
      3: '没有登录：在终端运行 meshy auth login（meshy.cn 的账号用 --region cn）',
      4: '请求被 Meshy 拒绝',
      5: '找不到任务或文件',
      6: '请求太频繁，稍后再试',
      7: '网络错误',
      8: '等待超时：可以用 meshy tasks wait 接着等',
      9: 'Meshy 点数不足，或账户的套餐不能生成模型（需要付费套餐）',
      10: '不知道任务有没有建成：先用 meshy tasks list 查看，免得重复花点数'
    }
  }
};

/** How long a model may take to make before Wing stops waiting for the tool. */
const MAKE_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * How to run a command without a shell, so that no word of a description is read as a command: its program and the
 * arguments before the command's own. On Windows an `.exe` on the PATH runs as it is; an npm `.cmd` shim runs the
 * script it names with this Node. Null when the command is not on the PATH.
 */
export function findProgram(command, { env = process.env, platform = process.platform } = {}) {
  const dirs = String(env.PATH ?? env.Path ?? '')
    .split(platform === 'win32' ? ';' : ':')
    .filter(Boolean);
  for (const dir of dirs) {
    if (platform !== 'win32') {
      const file = path.join(dir, command);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return { file, args: [] };
      continue;
    }
    const exe = path.join(dir, `${command}.exe`);
    if (fs.existsSync(exe)) return { file: exe, args: [] };
    const shim = path.join(dir, `${command}.cmd`);
    if (!fs.existsSync(shim)) continue;
    const text = fs.readFileSync(shim, 'utf8');
    const target = /"%~?dp0%?\\([^"]+\.(?:c?js|mjs|exe))"/i.exec(text)?.[1];
    if (!target) continue;
    const file = path.join(dir, target);
    if (!fs.existsSync(file)) continue;
    return /\.exe$/i.test(file) ? { file, args: [] } : { file: process.execPath, args: [file] };
  }
  return null;
}

/** Runs a program to its end, or to `timeoutMs`: its exit code and what it wrote. */
export function runProgram(program, args, { timeoutMs = 60_000, cwd, env = process.env } = {}) {
  return new Promise(resolve => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let child;
    try {
      child = spawn(program.file, [...program.args, ...args], { cwd, env, shell: false, windowsHide: true });
    } catch (error) {
      resolve({ code: -1, stdout, stderr: String(error?.message || error), timedOut });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.on('data', chunk => (stdout += chunk));
    child.stderr.on('data', chunk => (stderr += chunk));
    child.on('error', error => (stderr += String(error?.message || error)));
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr, timedOut });
    });
  });
}

/**
 * The last line of JSON a tool wrote, as `--json` has it write its result, else the last document it wrote over several
 * lines; null when there is none.
 */
export function lastJson(text) {
  for (const line of String(text).split(/\r?\n/).reverse()) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      return JSON.parse(trimmed);
    } catch {}
  }
  // An answer written as one document over several lines: from the last line that opens one to the end.
  const lines = String(text).trimEnd().split(/\r?\n/);
  for (let start = lines.length - 1; start >= 0; start--) {
    if (!lines[start].startsWith('{')) continue;
    try {
      return JSON.parse(lines.slice(start).join('\n'));
    } catch {}
  }
  return null;
}

/** Every value of an answer whose key a test passes, at any depth. */
function valuesOf(value, test, out = []) {
  if (Array.isArray(value)) for (const entry of value) valuesOf(entry, test, out);
  else if (value && typeof value === 'object')
    for (const [key, entry] of Object.entries(value)) {
      if (test(key, entry)) out.push(entry);
      valuesOf(entry, test, out);
    }
  return out;
}

/**
 * The credits an answer names: a dry run's estimate, else a task's charge. A balance is not a price: a key that names
 * one is passed over. Null when it names none.
 */
export function creditsOf(answer) {
  const number = (pattern, key, value) =>
    pattern.test(key) && !/balance|available|frozen/i.test(key) && Number.isFinite(value);
  for (const pattern of [/estimat/i, /consum|charged|cost/i, /credit/i]) {
    const found = valuesOf(answer, (key, value) => number(pattern, key, value));
    if (found.length) return Number(found[0]);
  }
  return null;
}

/** Whether the creator picked one of the tools in AI Center, by its choice there (`preferred3dProvider`). */
export function isModelCli(choice) {
  return Object.hasOwn(MODEL_CLIS, String(choice));
}

/** Whether each tool is on this computer's PATH; it is not run. */
export function modelCliPresence(options) {
  return Object.fromEntries(
    Object.entries(MODEL_CLIS).map(([id, spec]) => [id, Boolean(findProgram(spec.command, options))])
  );
}

/**
 * Whether a tool is there and signed in: `{ id, name, installed, signedIn, problem }`, with what the creator does next
 * in `problem` when it is not ready.
 */
export async function modelCliStatus(id, { env } = {}) {
  const spec = MODEL_CLIS[id];
  if (!spec) throw new Error(`没有叫 ${id} 的三维建模命令行工具`);
  const program = findProgram(spec.command, { env });
  if (!program)
    return {
      id,
      name: spec.name,
      installed: false,
      signedIn: false,
      problem: `这台电脑上没有 ${spec.command} 命令：先在终端运行 ${spec.install}，再运行 ${spec.signIn} 登录`
    };
  const signed = await runProgram(program, spec.signedIn, { timeoutMs: 30_000, env });
  return signed.code === 0
    ? { id, name: spec.name, installed: true, signedIn: true, program }
    : {
        id,
        name: spec.name,
        installed: true,
        signedIn: false,
        program,
        problem: `${spec.name} 还没有登录：在终端运行 ${spec.signIn}`
      };
}

/**
 * The newest front and back of the game's own model of a slot, as playtests drew them under `.wing/studio/playtest`:
 * the slot's own, or those of its things (`city-a` for the slot `city`). Empty when no playtest drew it.
 */
export function viewsOfSlot(projectDir, slotId) {
  const root = path.join(projectDir, '.wing', 'studio', 'playtest');
  if (!fs.existsSync(root)) return [];
  const name = viewName(slotId);
  let best = null;
  for (const round of fs.readdirSync(root)) {
    const dir = path.join(root, round, MODEL_VIEWS);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      const match = /^(.*)-front\.png$/.exec(file);
      if (!match || (match[1] !== name && !match[1].startsWith(name + '-'))) continue;
      // A sheet's figures are not views of the game's model (see `sheetViewsOfSlot`).
      if (match[1].endsWith('-sheet')) continue;
      const back = path.join(dir, `${match[1]}-back.png`);
      if (!fs.existsSync(back)) continue;
      const front = path.join(dir, file);
      const time = fs.statSync(front).mtimeMs + (match[1] === name ? 1 : 0);
      if (!best || time > best.time) best = { time, files: [front, back] };
    }
  }
  return best ? best.files : [];
}

/**
 * The newest front and back of a slot's model sheet, cut from the sheet by a playtest as `<slot>-sheet-front.png` and
 * `<slot>-sheet-back.png`, named so a tool knows each view by its name. Empty when the slot's figure has no sheet.
 */
export function sheetViewsOfSlot(projectDir, slotId) {
  const root = path.join(projectDir, '.wing', 'studio', 'playtest');
  if (!fs.existsSync(root)) return [];
  const name = viewName(slotId);
  let best = null;
  for (const round of fs.readdirSync(root)) {
    const front = path.join(root, round, MODEL_VIEWS, `${name}-sheet-front.png`);
    const back = path.join(root, round, MODEL_VIEWS, `${name}-sheet-back.png`);
    if (!fs.existsSync(front) || !fs.existsSync(back)) continue;
    const time = fs.statSync(front).mtimeMs;
    if (!best || time > best.time) best = { time, files: [front, back] };
  }
  return best ? best.files : [];
}

/** What a tool is given to make a slot's model from: its sheet, the game's own views of it, or its description. */
function inputsFor(spec, { projectDir, slotId, prompt }) {
  const sheet = sheetViewsOfSlot(projectDir, slotId).slice(0, spec.images);
  if (sheet.length) return { inputs: sheet, from: 'sheet' };
  const views = viewsOfSlot(projectDir, slotId).slice(0, spec.images);
  return views.length ? { inputs: views, from: 'views' } : { inputs: [String(prompt || slotId)], from: 'prompt' };
}

/**
 * A `.glb` turned about the vertical by `degrees`: its scenes' roots put under one new node of that turn, so its
 * meshes, skins and clips are as they were. Null when the bytes are not a glTF binary.
 */
export function turnGlb(bytes, degrees) {
  const data = Buffer.from(bytes);
  if (data.length < 20 || data.readUInt32LE(0) !== 0x46546c67 || data.readUInt32LE(16) !== 0x4e4f534a) return null;
  const jsonLength = data.readUInt32LE(12);
  let json;
  try {
    json = JSON.parse(data.subarray(20, 20 + jsonLength).toString('utf8'));
  } catch {
    return null;
  }
  const half = (degrees * Math.PI) / 360;
  json.nodes = Array.isArray(json.nodes) ? json.nodes : [];
  for (const scene of Array.isArray(json.scenes) ? json.scenes : []) {
    json.nodes.push({ name: 'facing', rotation: [0, Math.sin(half), 0, Math.cos(half)], children: scene.nodes || [] });
    scene.nodes = [json.nodes.length - 1];
  }
  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const head = Buffer.alloc(20);
  const body = Buffer.from(text);
  const rest = data.subarray(20 + jsonLength);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + body.length + rest.length, 8);
  head.writeUInt32LE(body.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([head, body, rest]);
}

/**
 * What a tool says a slot's model would cost, from its dry run, which makes nothing and spends nothing: `{ credits }`,
 * null credits when the tool gives no estimate.
 */
export async function estimateCliModel(id, { projectDir, slotId, prompt, env } = {}) {
  const spec = MODEL_CLIS[id];
  if (!spec?.estimate) return { credits: null };
  const program = findProgram(spec.command, { env });
  if (!program) return { credits: null };
  const { inputs } = inputsFor(spec, { projectDir, slotId, prompt });
  const run = await runProgram(program, spec.estimate(inputs), { timeoutMs: 60_000, cwd: projectDir, env });
  return { credits: run.code === 0 ? creditsOf(lastJson(run.stdout)) : null };
}

/** The newest `.glb` under a folder. */
function newestGlb(dir) {
  let best = null;
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.glb$/i.test(entry.name)) continue;
    const file = path.join(entry.parentPath ?? entry.path, entry.name);
    const time = fs.statSync(file).mtimeMs;
    if (!best || time > best.time) best = { file, time };
  }
  return best?.file ?? null;
}

/** The `.glb` a step of a tool left: the one its answer names, else the newest under its folder. */
function glbOf(answer, out) {
  const named = valuesOf(answer, (_, value) => typeof value === 'string' && /\.glb$/i.test(value))
    .map(file => (path.isAbsolute(file) ? file : path.join(out, file)))
    .find(file => fs.existsSync(file));
  return named || newestGlb(out);
}

/** The task a tool's answer names. */
const taskOf = answer => (typeof answer?.task_id === 'string' ? answer.task_id : null);

/**
 * Makes a slot's model with a tool the creator signed in to, and keeps it in the game's `assets/`: as the art panel's
 * result for a slot, `{ provider, kind, url, glbUrl, previewUrl?, credits, from, rigged?, clips?, message }`. A slot of
 * a figure (`rig`) is rigged and given its clips where the tool can; its pictures are made smaller and it is turned to
 * face +z. A later step that fails leaves the model of the step before, and says so. Throws with what to do when the
 * tool is missing, not signed in or makes no model.
 */
export async function makeCliModel(
  id,
  { projectDir, slotId, label, prompt, rig = false, env, timeoutMs = MAKE_TIMEOUT_MS } = {}
) {
  const spec = MODEL_CLIS[id];
  const status = await modelCliStatus(id, { env });
  if (!status.installed || !status.signedIn) throw new Error(status.problem);
  const { inputs, from } = inputsFor(spec, { projectDir, slotId, prompt });
  const stamp = Date.now();
  const out = path.join(projectDir, '.wing', 'studio', 'cli-models', `${viewName(slotId)}-${stamp}`);
  fs.mkdirSync(out, { recursive: true });
  const name = label || slotId;
  const said = run => run.stderr.trim().split(/\r?\n/).at(-1) || run.stdout.trim().split(/\r?\n/).at(-1) || '';
  const why = run =>
    run.timedOut
      ? `等了 ${Math.round(timeoutMs / 60000)} 分钟还没做完`
      : spec.exits[run.code] || said(run) || `退出码 ${run.code}`;
  const step = (args, folder = out) =>
    runProgram(status.program, args, { timeoutMs, cwd: projectDir, env }).then(run => ({
      run,
      answer: run.code === 0 && !run.timedOut ? lastJson(run.stdout) : null,
      folder
    }));
  const made = await step(spec.make(inputs, out));
  if (made.run.timedOut) throw new Error(`${spec.name} 等了 ${Math.round(timeoutMs / 60000)} 分钟还没做完`);
  if (made.run.code !== 0) throw new Error(`${spec.name} 没有做成「${name}」的模型：${why(made.run)}`);
  let glb = glbOf(made.answer, out);
  if (!glb) throw new Error(`${spec.name} 做完了，但没有留下 .glb 模型文件`);
  // The picture of the model as made is beside the first model: the later steps leave none.
  const first = glb;
  let task = taskOf(made.answer);
  let credits = creditsOf(made.answer);
  const add = answer => {
    const spent = creditsOf(answer);
    if (spent !== null) credits = (credits ?? 0) + spent;
  };
  const notes = [];
  let rigged = null;
  // A figure: its body found by the tool's check, rigged as that body, and given the clips of its kind.
  if (rig && spec.rig && task) {
    const checked = await step(spec.check(task));
    const read = checked.answer && taskOf(checked.answer) ? await step(spec.read(taskOf(checked.answer))) : null;
    const output = read?.answer?.output || {};
    if (!checked.answer || !read?.answer) notes.push(`没能检查能否绑骨：${why((read || checked).run)}`);
    else if (output.riggable === false) notes.push('Tripo 认为这个模型绑不了骨骼，保留未绑骨的模型');
    else {
      const body = typeof output.rig_type === 'string' ? output.rig_type : 'biped';
      const boned = await step(spec.rig(task, body, path.join(out, 'rig')), path.join(out, 'rig'));
      if (!boned.answer) notes.push(`没有绑上骨骼：${why(boned.run)}`);
      else {
        add(boned.answer);
        task = taskOf(boned.answer) || task;
        glb = glbOf(boned.answer, boned.folder) || glb;
        rigged = { body, clips: [] };
        const moving = await step(spec.clips(task, body, path.join(out, 'clips')), path.join(out, 'clips'));
        if (!moving.answer) notes.push(`绑了骨骼，但没有配上动作：${why(moving.run)}`);
        else {
          add(moving.answer);
          task = taskOf(moving.answer) || task;
          glb = glbOf(moving.answer, moving.folder) || glb;
          rigged.clips = tripoClips(body).map(clip => clip.replace(/^preset:/, ''));
        }
      }
    }
  }
  // Its pictures made smaller: a model's textures were three of 4096 pixels square, 10.7 of its 11.4 MB.
  if (spec.slim && task) {
    const slim = await step(spec.slim(task, path.join(out, 'slim')), path.join(out, 'slim'));
    if (!slim.answer) notes.push(`贴图没有缩小：${why(slim.run)}`);
    else {
      add(slim.answer);
      glb = glbOf(slim.answer, slim.folder) || glb;
    }
  }
  const assets = path.join(projectDir, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  const file = `${viewName(slotId)}-${stamp}.glb`;
  const turned = spec.facing ? turnGlb(fs.readFileSync(glb), spec.facing) : null;
  if (turned) fs.writeFileSync(path.join(assets, file), turned);
  else fs.copyFileSync(glb, path.join(assets, file));
  const base = `/games-live/${path.basename(projectDir)}/assets/`;
  const preview = [
    path.join(path.dirname(first), spec.preview || 'preview.png'),
    ...valuesOf(made.answer, key => key === 'preview')
  ]
    .map(found => String(found))
    .find(found => fs.existsSync(found));
  let previewUrl;
  if (preview) {
    fs.copyFileSync(preview, path.join(assets, `${viewName(slotId)}-${stamp}-preview.png`));
    previewUrl = base + `${viewName(slotId)}-${stamp}-preview.png`;
  }
  const source = from === 'sheet' ? '按它的设定图' : from === 'views' ? '按游戏里这个模型的正面和背面' : '按描述';
  const moves = rigged?.clips.length
    ? `，绑上骨骼并配了 ${rigged.clips.join('、')} 动作`
    : rigged
      ? '，绑上了骨骼'
      : '';
  return {
    provider: spec.name,
    kind: 'model3d',
    url: previewUrl || base + file,
    glbUrl: base + file,
    ...(previewUrl ? { previewUrl } : {}),
    credits,
    from,
    ...(rigged ? { rigged: rigged.body, clips: rigged.clips } : {}),
    message: `已由 ${spec.name} ${source}做好「${name}」的模型${moves}${credits !== null ? `，用了 ${credits} 点` : ''}${
      notes.length ? `。${notes.join('；')}` : ''
    }`
  };
}

/**
 * What the progress says once a 3D game is made, when the creator picked a tool: whether it is ready, how many model
 * slots wait, what one costs and that each is made from the art panel. Empty when no slot waits.
 */
export async function cliModelsNote(id, { projectDir, waiting = [], env } = {}) {
  if (!waiting.length) return '';
  const status = await modelCliStatus(id, { env });
  if (!status.installed || !status.signedIn) return `🧊 已选 ${status.name} 生成模型，但${status.problem}`;
  const first = waiting[0];
  const { credits } = await estimateCliModel(id, { projectDir, slotId: first.id, prompt: first.prompt, env });
  return `🧊 已选 ${status.name}：${waiting.length} 个模型槽位等着做${
    credits !== null ? `，按它的预估每个约 ${credits} 点` : ''
  }。为免自动扣点，Wing 不会自己去做：在美术面板逐个点「生成 3D 模型」，它会照角色的设定图或游戏里的模型来做`;
}
