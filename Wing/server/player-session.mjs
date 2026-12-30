// SPDX-License-Identifier: Apache-2.0
// The CLI and the local workbench both use the control module of this checkout.
// Neither a project nor a request may supply executable paths to the workbench.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { engineCommandsFile } from './mcp-server.mjs';
import { readBodyJson, sendJson } from './workbench/http.mjs';

const unavailable = '播放器调试需要在完整引擎源码内运行 Wing，并使用配套的开发版播放器。';

function controlUrl() {
  const tools = engineCommandsFile();
  if (!tools) return null;
  const root = path.dirname(path.dirname(tools));
  const file = path.join(root, 'runtime-sdk', 'desktop', 'control.mjs');
  try {
    if (
      fs.realpathSync.native(file) !== path.join(fs.realpathSync.native(root), 'runtime-sdk', 'desktop', 'control.mjs')
    )
      return null;
    return pathToFileURL(file).href;
  } catch {
    return null;
  }
}

/** The owner of a command line, unlike a page, can pick the host and output folder. */
export async function playerCli(argv) {
  const url = controlUrl();
  if (!url) throw Error(unavailable);
  return (await import(url)).runPlayerCli(argv);
}

// Pin the operator's selection at launch. A different file later placed at
// the same name must not silently become the player or scene on the next click.
function configuredPaths(env) {
  const paths = [];
  function pin(file, directory) {
    if (!file || !path.isAbsolute(file)) throw Error(unavailable);
    const resolved = fs.realpathSync.native(file);
    const identity = () => {
      const info = fs.lstatSync(resolved, { bigint: true });
      if (directory ? !info.isDirectory() : !info.isFile()) throw Error(unavailable);
      return [
        fs.realpathSync.native(resolved),
        info.dev,
        info.ino,
        ...(directory ? [] : [info.size, info.mtimeNs])
      ].join('|');
    };
    const before = identity();
    paths.push(() => identity() === before);
    return resolved;
  }
  const host = pin(env.EGRET_DESKTOP_HOST, false);
  const scene = pin(env.EGRET_WING_PLAYER_SCENE, true);
  for (const entry of ['desktop-scene.json', 'scene.js']) {
    const file = path.join(scene, entry);
    if (pin(file, false) !== file) throw Error(unavailable);
  }
  const libraryDir = env.EGRET_DESKTOP_DXC_DIR ? pin(env.EGRET_DESKTOP_DXC_DIR, true) : undefined;
  return {
    settings: { host, scene, libraryDir, mode: 'headless', backend: 'auto', fixedStep: true, audio: true },
    current: () => paths.every(check => check())
  };
}

class PanelError extends Error {}
function failure(status, message) {
  return Object.assign(new PanelError(message), { status });
}

function invalid() {
  return failure(400, '请使用播放器面板中的操作和参数。');
}

const keys = new Set([
  'Space',
  'Enter',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD'
]);

// Construct new messages. In particular never forward a client-supplied
// command, script, path, process handle or recording destination.
function command(body, slot) {
  const { op } = body;
  const only = (...extra) => {
    if (Object.keys(body).some(k => k !== 'op' && k !== 'lease' && !extra.includes(k))) throw invalid();
  };
  if (op === 'advance') {
    only('frames');
    if (![1, 10, 30].includes(body.frames) || !slot.paused) throw invalid();
    return { op, frames: body.frames };
  }
  if (op === 'tap') {
    only('x', 'y');
    if (![body.x, body.y].every(v => Number.isInteger(v) && v >= 0 && v <= 16384)) throw invalid();
    return { op: 'input', action: 'tap', value: body.x + ':' + body.y };
  }
  if (op === 'key') {
    only('key', 'down');
    if (!keys.has(body.key) || typeof body.down !== 'boolean') throw invalid();
    return { op: 'input', action: 'key', value: (body.down ? 'down:' : 'up:') + body.key };
  }
  only();
  if (op === 'record' && slot.paused && !slot.recording) return { op, every: 1 };
  if (op === 'endRecord' && slot.recording) return { op, fps: 30 };
  if (op === 'resume' && slot.recording) throw invalid();
  if (['pause', 'resume', 'release', 'screenshot', 'inspect', 'stop'].includes(op)) return { op };
  throw invalid();
}

const numeric = value => (Number.isFinite(value) ? value : null);
function view(reply) {
  const { report = {}, metrics = {} } = reply;
  return {
    frame: numeric(reply.frame ?? report?.frames),
    fps: numeric(metrics?.fps),
    cpu: numeric(metrics?.cpuPercent),
    gpu: numeric(metrics?.gpuEnginePercent),
    privateBytes: numeric(report?.processPrivateBytes),
    sampleMs: numeric(metrics?.sampleMs),
    audibleFrames: numeric(report?.audio?.capture?.audibleFrames)
  };
}

// The control module chooses the picture. Only a numbered capture in
// this lease's own folder may cross the boundary to the workbench.
function picture(out, file) {
  if (typeof file !== 'string' || !/^capture\/shot-\d+\.png$/.test(file)) throw invalid();
  const name = path.join(out, file);
  const stat = fs.lstatSync(name);
  if (!stat.isFile() || stat.nlink !== 1 || fs.realpathSync.native(name) !== name) throw invalid();
  if (stat.size > 16 * 1024 * 1024) return null;
  const data = fs.readFileSync(name);
  if (data.readUInt32BE(0) !== 0x89504e47 || data.readUInt32BE(4) !== 0x0d0a1a0a) throw invalid();
  return 'data:image/png;base64,' + data.toString('base64');
}

function panelResult(slot, op, reply) {
  const result = { paused: slot.paused, recording: slot.recording, ...view(reply) };
  if (op === 'screenshot') result.image = picture(slot.out, reply.file);
  const clip = op === 'endRecord' ? reply : op === 'stop' ? reply.video : undefined;
  if (clip) {
    result.count = numeric(clip.count);
    result.truncated = clip.truncated === true;
    if (/^capture\/video-\d+\.avi$/.test(clip.file)) result.video = clip.file;
  }
  if (op === 'stop') {
    result.stopped = true;
    result.recording = false;
    result.audio = reply.audioFile === 'mix.wav';
    result.report = reply.reportFile === 'report.json';
    if (!result.audio || !result.report || (clip && (!clip.ok || !result.video)))
      throw failure(410, '播放器已关闭，请检查本机运行记录。');
  }
  return result;
}

/** One opt-in, local, headless player. The browser knows neither a PID nor a way to attach to another process. */
export function createPlayerSessions({ env, homeDir, ownerOf, launch, idleMs = 120_000 }) {
  const project = env.EGRET_WING_PLAYER_PROJECT;
  let owner,
    config,
    active,
    closed = false;
  if (project) {
    try {
      owner = ownerOf(project);
      if (owner && (launch || controlUrl())) config = configuredPaths(env);
    } catch {
      // An unavailable optional development kit must not keep Wing from opening.
    }
  }

  function retire(slot) {
    if (!slot) return;
    if (!slot.closing) {
      clearTimeout(slot.timer);
      slot.closing = slot.open
        .then(
          session => session.close(),
          () => {}
        )
        .finally(() => {
          if (active === slot) active = undefined;
        });
    }
    return slot.closing;
  }
  function touch(slot) {
    clearTimeout(slot.timer);
    slot.timer = setTimeout(() => {
      void retire(slot)?.catch(() => {});
    }, idleMs);
    slot.timer.unref();
  }
  function sameProject() {
    try {
      return ownerOf(project) === owner;
    } catch {
      return false;
    }
  }
  async function request(id, key, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid();
    const { op } = body;
    // A replacement project may be first to open a panel. Retire the old
    // session only on a real workspace change, never on a bad header alone.
    if (id === project && owner && !closed && !sameProject()) {
      await retire(active);
      if (op === 'status') return { enabled: false };
      if (key === owner) throw failure(409, '工程已改变。请关闭调试并重启 Wing。');
    }
    if (!key || id !== project || !owner || owner !== key || closed) {
      if (op === 'status') return { enabled: false };
      throw failure(403, '此工程未启用播放器调试。');
    }
    if (op === 'status') return { enabled: true, ready: !!config, busy: !!active };
    if (op === 'start') {
      if (Object.keys(body).length !== 1) throw invalid();
      if (active) throw failure(409, '本机已有播放器会话。请先在原面板停止。');
      if (!config?.current()) throw failure(409, unavailable);
      const folder = path.join(homeDir, 'player-reports');
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
      const out = path.join(fs.realpathSync.native(folder), randomUUID());
      const open = Promise.resolve().then(async () => {
        const start = launch ?? (await import(controlUrl())).startPlayerSession;
        return start({ ...config.settings, out });
      });
      const slot = (active = { lease: randomUUID(), open, out, busy: true, paused: true, recording: false });
      try {
        const session = await open;
        if (slot.closing || !sameProject()) throw failure(409, '播放器已关闭。');
        slot.busy = false;
        touch(slot);
        void session.closed?.then(() => {
          slot.exited = true;
          if (!slot.busy) void retire(slot)?.catch(() => {});
        });
        return { lease: slot.lease, out, paused: true, recording: false, ...view(session.ready) };
      } catch {
        await retire(slot);
        throw failure(503, '播放器启动失败。请检查配套宿主、图形后端和打包场景。');
      }
    }
    const slot = active;
    if (!slot || slot.closing || body.lease !== slot.lease) throw failure(410, '会话已结束或超时，请重新启动。');
    const message = command(body, slot);
    if (slot.busy && op === 'stop' && !slot.stopping) {
      // close() queues stop behind the outstanding request. Its receipt has
      // the same shape as a direct stop and must pass the same file checks.
      const exit = await retire(slot).catch(() => undefined);
      if (exit?.code !== 0 || exit.stopped?.ok !== true || !sameProject())
        throw failure(410, '播放器已关闭，请检查本机运行记录。');
      return panelResult(slot, op, exit.stopped);
    }
    if (slot.busy) throw failure(409, '请等待上一项操作完成。');
    slot.busy = true;
    slot.stopping = op === 'stop';
    // A native command has its own deadline. Only time between commands is idle.
    clearTimeout(slot.timer);
    try {
      const session = await slot.open;
      if (op === 'endRecord' && !slot.captured) throw failure(422, '录制开始后请至少推进一帧。');
      const reply = await session.request(message);
      if (slot.closing || !sameProject() || (slot.exited && op !== 'stop')) throw Error();
      if (!reply.ok) {
        if (op === 'endRecord' || op === 'stop') throw Error();
        throw failure(422, '播放器未能完成操作，请检查场景或输入。');
      }
      if (op === 'resume') slot.paused = false;
      if (op === 'pause' || op === 'advance') slot.paused = true;
      if (op === 'record' || op === 'endRecord') {
        slot.recording = op === 'record';
        slot.captured = false;
      }
      if (op === 'advance' && slot.recording) slot.captured = true;
      return panelResult(slot, op, reply);
    } catch (error) {
      if (error instanceof PanelError && error.status === 422 && op !== 'stop') throw error;
      await retire(slot);
      throw failure(410, '播放器已关闭，请检查本机运行记录。');
    } finally {
      slot.busy = false;
      if (op === 'stop' || slot.exited) await retire(slot);
      else if (!slot.closing) touch(slot);
    }
  }
  return {
    async handle(req, res, id) {
      if (
        req.method !== 'POST' ||
        req.headers.origin !== 'http://' + req.headers.host ||
        req.headers['x-wing-player'] !== 'control' ||
        req.headers['content-type'] !== 'application/json'
      ) {
        sendJson(res, 403, { error: '请从本机 Wing 播放器面板操作。' });
        return;
      }
      try {
        const body = await readBodyJson(req, 1024).catch(() => {
          throw invalid();
        });
        const answer = await request(id, req.headers['x-wing-project-key'], body);
        if (res.destroyed) {
          if (answer.lease && answer.lease === active?.lease) await retire(active);
          return;
        }
        sendJson(res, 200, answer);
      } catch (error) {
        if (error instanceof PanelError) sendJson(res, error.status, { error: error.message });
        else sendJson(res, 503, { error: unavailable });
      }
    },
    async close() {
      closed = true;
      await retire(active);
    }
  };
}
