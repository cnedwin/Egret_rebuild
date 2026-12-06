// SPDX-License-Identifier: Apache-2.0
// The 3D services' own command-line tools, as a creator installs them and signs in on this computer: Tripo's `tripo`
// and Meshy's `meshy`. A creator who picks one in AI Center pays from their own account there; Wing keeps no key.
//
// Wing makes a model with one only when the creator asks for a slot's model in the art panel: what the creator clicks
// is the go-ahead to spend. After a game is made Wing says how many slots wait and, for Tripo, what one costs, from the
// tool's own dry run, which spends nothing. A model is made from the front and the back of the game's own model of
// the slot, as a playtest drew them (`server/model-check.mjs`), so that it keeps the shape and colours the game was
// built with; without them, from the slot's description.
//
// The commands and their options are as the tools' documents describe them on 7 December 2026: tripo-cli 0.9.0
// (developers.tripo3d.com/en/docs/cli.md) and meshy-cli (docs.meshy.ai/en/api/cli). The tests run stand-in tools; no
// request was made to either service.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { MODEL_VIEWS, viewName } from './model-check.mjs';

/** The tools, by the name AI Center gives the choice of each. */
export const MODEL_CLIS = {
  'tripo-cli': {
    name: 'Tripo CLI',
    command: 'tripo',
    install: 'npm install -g tripo-cli',
    signIn: 'tripo login --region cn',
    signedIn: ['whoami'],
    make: (inputs, out) => ['make', ...inputs, '--json', '--no-open', '--yes', '-o', out],
    estimate: inputs => ['make', ...inputs, '--dry-run', '--json', '--no-open'],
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
  'meshy-cli': {
    name: 'Meshy CLI',
    command: 'meshy',
    install: 'npm install -g meshy-cli',
    signIn: 'meshy auth login',
    signedIn: ['auth', 'status'],
    make: (inputs, out) => ['make', ...inputs, '--json', '-o', out],
    estimate: null,
    // `meshy make image.png` makes a textured model from one picture.
    images: 1,
    exits: {}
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

/** The last line of JSON a tool wrote, as `--json` has it write its result; null when there is none. */
export function lastJson(text) {
  for (const line of String(text).split(/\r?\n/).reverse()) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      return JSON.parse(trimmed);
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
      const back = path.join(dir, `${match[1]}-back.png`);
      if (!fs.existsSync(back)) continue;
      const front = path.join(dir, file);
      const time = fs.statSync(front).mtimeMs + (match[1] === name ? 1 : 0);
      if (!best || time > best.time) best = { time, files: [front, back] };
    }
  }
  return best ? best.files : [];
}

/** What a tool is given to make a slot's model from: the game's own views of it, or its description. */
function inputsFor(spec, { projectDir, slotId, prompt }) {
  const views = viewsOfSlot(projectDir, slotId).slice(0, spec.images);
  return views.length ? { inputs: views, from: 'views' } : { inputs: [String(prompt || slotId)], from: 'prompt' };
}

/**
 * What a tool says a slot's model would cost, from its dry run, which makes nothing and spends nothing: `{ credits }`,
 * null credits when the tool gives no estimate (Meshy's has none).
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

/**
 * Makes a slot's model with a tool the creator signed in to, and keeps it in the game's `assets/`: as the art panel's
 * result for a slot, `{ provider, kind, url, glbUrl, previewUrl?, credits, from, message }`. Throws with what to do
 * when the tool is missing, not signed in or fails.
 */
export async function makeCliModel(id, { projectDir, slotId, label, prompt, env, timeoutMs = MAKE_TIMEOUT_MS } = {}) {
  const spec = MODEL_CLIS[id];
  const status = await modelCliStatus(id, { env });
  if (!status.installed || !status.signedIn) throw new Error(status.problem);
  const { inputs, from } = inputsFor(spec, { projectDir, slotId, prompt });
  const stamp = Date.now();
  const out = path.join(projectDir, '.wing', 'studio', 'cli-models', `${viewName(slotId)}-${stamp}`);
  fs.mkdirSync(out, { recursive: true });
  const run = await runProgram(status.program, spec.make(inputs, out), { timeoutMs, cwd: projectDir, env });
  if (run.timedOut) throw new Error(`${spec.name} 等了 ${Math.round(timeoutMs / 60000)} 分钟还没做完`);
  if (run.code !== 0) {
    const said = run.stderr.trim().split(/\r?\n/).at(-1) || run.stdout.trim().split(/\r?\n/).at(-1) || '';
    throw new Error(
      `${spec.name} 没有做成「${label || slotId}」的模型：${spec.exits[run.code] || said || `退出码 ${run.code}`}`
    );
  }
  const answer = lastJson(run.stdout);
  const named = valuesOf(answer, (_, value) => typeof value === 'string' && /\.glb$/i.test(value))
    .map(file => (path.isAbsolute(file) ? file : path.join(out, file)))
    .find(file => fs.existsSync(file));
  const glb = named || newestGlb(out);
  if (!glb) throw new Error(`${spec.name} 做完了，但没有留下 .glb 模型文件`);
  const assets = path.join(projectDir, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  const file = `${viewName(slotId)}-${stamp}.glb`;
  fs.copyFileSync(glb, path.join(assets, file));
  const base = `/games-live/${path.basename(projectDir)}/assets/`;
  const preview = path.join(path.dirname(glb), 'preview.png');
  let previewUrl;
  if (fs.existsSync(preview)) {
    fs.copyFileSync(preview, path.join(assets, `${viewName(slotId)}-${stamp}-preview.png`));
    previewUrl = base + `${viewName(slotId)}-${stamp}-preview.png`;
  }
  const credits = creditsOf(answer);
  return {
    provider: spec.name,
    kind: 'model3d',
    url: previewUrl || base + file,
    glbUrl: base + file,
    ...(previewUrl ? { previewUrl } : {}),
    credits,
    from,
    message: `已由 ${spec.name} ${from === 'views' ? '按游戏里这个模型的正面和背面' : '按描述'}做好「${label || slotId}」的模型${
      credits !== null ? `，用了 ${credits} 点` : ''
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
  }。为免自动扣点，Wing 不会自己去做：在美术面板逐个点「生成 3D 模型」，它会照游戏里的模型来做`;
}
