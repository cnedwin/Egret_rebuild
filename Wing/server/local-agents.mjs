// SPDX-License-Identifier: Apache-2.0
/**
 * Running a local agent (Codex, Claude Code, Gemini CLI and the others AI Center finds) and reading what it does: its
 * command line, the events it streams, which become the creator's progress notes, and whether it is logged in.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32, inflateSync } from 'node:zlib';
import { agentArgs, codexSessionModel, sessionLogBytes } from './agent-models.mjs';
import {
  AGENT_START_FAILED,
  agentJobHelper,
  endAgentProcess,
  endTurnProcesses,
  spawnAgent
} from './agent-processes.mjs';
import {
  ENVIRONMENT_CAUSES,
  SIGNED_OUT,
  codexSandboxArgs,
  environmentCause,
  environmentMessage
} from './agent-environment.mjs';
import { buildStopped, currentBuild, heartbeat, onBuildStall, onBuildStop } from './build-jobs.mjs';

export { endAgentProcess };

/**
 * How long Wing reads what an agent wrote after it exited. A program the agent started may hold its output open: the
 * turn ends then all the same, and the program with it.
 */
export const AGENT_EXIT_GRACE_MS = 3000;

/** The pictures an agent can be shown, by their extension, with their media types. */
export const PICTURE_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};

/** How long a local agent may take to write a whole game or a patch before Wing stops it. */
const AGENT_CLI_TIMEOUT_MS = 30 * 60 * 1000;

/** How often, at most, the count of what an agent has written is reported while it writes. */
const AGENT_ACTIVITY_INTERVAL_MS = 1000;

/** The names of the agents, as a message about one of them says it. */
const AGENT_NAMES = { codex: 'Codex', claude: 'Claude Code' };

/** The last lines of the first of `outputs` that says anything. */
function agentSaid(outputs) {
  const first = outputs.map(output => String(output ?? '').trim()).find(Boolean) || '';
  return first.split('\n').slice(-3).join(' ').trim().slice(0, 300);
}

/**
 * Why a local agent wrote nothing, in its own words: the first of `outputs` that says anything. An agent may print its
 * error on either stream: Claude Code, for one, answers "Not logged in · Please run /login" on standard output.
 */
export function agentFailure(code, ...outputs) {
  const said = agentSaid(outputs);
  if (SIGNED_OUT.test(said)) {
    return `没有登录（它的回复：“${said}”）。请先用它登录，或在「AI 模型中心」改选其他 AI`;
  }
  if (code === 0) return '没有输出任何内容';
  // A process ended by a signal has no exit code: the signal is named instead.
  const how = typeof code === 'string' ? `被信号 ${code} 结束` : `退出码 ${code}`;
  return said ? `运行失败（${how}）：${said}` : `运行失败：${how}`;
}

/** How long Wing asks other agents first after one answered that it is not logged in. */
const SIGNED_OUT_MS = 30 * 60 * 1000;

/**
 * The local agents that answered that they are not logged in. While AI Center leaves the choice of agent to Wing and
 * another way to write remains, Wing does not ask them again for half an hour, or until AI Center's settings are
 * saved or an agent is tested there: the creator is told once, not at every edit.
 */
export class SignedOutAgents {
  constructor(ms = SIGNED_OUT_MS) {
    this.ms = ms;
    this.since = new Map();
  }

  static key(cli) {
    return `${cli.id}|${cli.binaryPath || ''}`;
  }

  add(cli) {
    this.since.set(SignedOutAgents.key(cli), Date.now());
  }

  has(cli) {
    const key = SignedOutAgents.key(cli);
    const at = this.since.get(key);
    if (at === undefined) return false;
    if (Date.now() - at < this.ms) return true;
    this.since.delete(key);
    return false;
  }

  clear() {
    this.since.clear();
  }

  /**
   * `clis` without those signed out, and what is said of each left out, when Wing chooses the agent and something
   * else can write (`others`, or an agent left in the list); otherwise every one of `clis`.
   */
  choose(clis, { auto = true, others = false } = {}) {
    const left = clis.filter(cli => !this.has(cli));
    if (!auto || left.length === clis.length || (!left.length && !others)) return { clis, skipped: [] };
    return {
      clis: left,
      skipped: clis
        .filter(cli => !left.includes(cli))
        .map(cli => ({
          name: cli.name,
          ran: false,
          signedOut: true,
          detail: '不久前回复没有登录，这次没有再试。请先用它登录，或在「AI 模型中心」改选其他 AI'
        }))
    };
  }
}

/** The first line of what an agent says, without Markdown marks. */
function headline(text) {
  const line =
    String(text ?? '')
      .split('\n')
      .map(part => part.trim())
      .find(Boolean) || '';
  return line
    .replace(/^#+\s*/, '')
    .replace(/\*\*|__|`/g, '')
    .slice(0, 120);
}

const CJK = /[㐀-鿿]/u;

/** What the creator is told while an agent thinks in words they may not read. */
const THINKING_NOTE = '正在构思玩法与画面';

/**
 * What a command an agent runs does, in plain words. The command itself, its shell and its paths are never shown: a
 * file is named only when it lies outside the hidden folders an agent keeps its own things in.
 */
export function describeAgentCommand(command) {
  let text = String(command ?? '');
  const wrapped = /\s-(?:Command|c)\s+(['"])([\s\S]*)\1\s*$/i.exec(text);
  if (wrapped) text = wrapped[2];
  const file = /([\w-]+(?:\.[\w-]+)*\.(?:md|txt|mjs|cjs|js|ts|json|html|css))(?=['"\s]|$)/i.exec(text)?.[1];
  const named = file && !/(?:^|[\\/])\.[\w-]+[\\/]/.test(text) ? `「${file}」` : '';
  if (/\b(?:Get-Content|gc|cat|type|head|tail|more|less|sed)\b/i.test(text)) return '查阅资料' + named;
  if (/\b(?:rg|grep|Select-String|sls|findstr)\b/i.test(text)) return '搜索资料';
  if (/\b(?:Get-ChildItem|gci|ls|dir|find|tree)\b/i.test(text)) return '浏览文件夹';
  if (/\b(?:node|npm|npx|pnpm|tsc)\b/i.test(text)) return '试运行检查';
  return '做一项准备工作';
}

/** What a tool Claude Code uses does, in plain words. */
function describeClaudeTool(block) {
  const input = block.input || {};
  if (block.name === 'Bash' || block.name === 'PowerShell') return describeAgentCommand(input.command);
  if (block.name === 'Read') return describeAgentCommand(`cat "${input.file_path ?? ''}"`);
  if (block.name === 'Grep' || block.name === 'Glob') return '搜索资料';
  if (block.name === 'WebSearch') return headline(input.query) ? '上网搜索：' + headline(input.query) : '上网搜索';
  if (block.name === 'WebFetch') return '查阅网页';
  return '使用工具';
}

/** A line the agent wrote for the creator: Chinese, and not its answer. */
function narration(text) {
  const line = headline(text);
  return line && CJK.test(line) && !/[{}`]/.test(line) ? line : '';
}

/** What an agent's thinking tells the creator: its first line when it thinks in Chinese, otherwise that it thinks. */
function thinking(text) {
  const line = headline(text);
  return line && CJK.test(line) ? '构思：' + line : THINKING_NOTE;
}

/** An agent's plan as steps: Codex's to-do list or Claude Code's TodoWrite. */
function planSteps(items, done) {
  const steps = (Array.isArray(items) ? items : [])
    .map(item => ({ text: headline(item?.text ?? item?.content), done: done(item) }))
    .filter(step => step.text);
  return steps.length ? steps : undefined;
}

/**
 * Reads one event of a local agent's JSON stream: lines the creator can watch (`notes`), the agent's plan (`plan`),
 * text it has just written (`delta`), its final answer (`final`) or why it stopped (`failure`). Codex writes `codex
 * exec --json` events and Claude Code `--output-format stream-json` events; any other event reads as nothing. What the
 * creator reads is plain: an agent's commands are described, never shown.
 */
export function readAgentEvent(kind, event) {
  if (!event || typeof event !== 'object') return {};
  const said = line => (line ? { notes: [line] } : {});
  if (kind === 'codex') {
    const item = event.item || {};
    if (event.type === 'turn.started') return said('开始构思这款游戏');
    if (event.type === 'turn.failed') return { failure: String(event.error?.message || '这一轮没有完成') };
    if (event.type === 'error') return { failure: String(event.message || '出错了') };
    if (item.type === 'todo_list' && event.type?.startsWith('item.')) {
      const plan = planSteps(item.items, step => Boolean(step?.completed));
      return plan ? { plan } : {};
    }
    if (event.type === 'item.completed' && item.type === 'reasoning') return said(thinking(item.text));
    if (event.type === 'item.completed' && item.type === 'agent_message') {
      return { final: String(item.text ?? ''), ...said(narration(item.text)) };
    }
    if (event.type === 'item.started' && item.type === 'command_execution') {
      return said(describeAgentCommand(item.command));
    }
    if (event.type === 'item.started' && item.type === 'web_search') {
      return said(headline(item.query) ? '上网搜索：' + headline(item.query) : '上网搜索');
    }
    if (event.type === 'item.started' && item.type === 'mcp_tool_call') return said('使用工具');
    // A picture Codex drew with its image tool: Codex keeps the file and says where, or carries the picture itself.
    if (item.type === 'image_generation' && event.type === 'item.started') return said('开始画一张图');
    if (item.type === 'image_generation' && event.type === 'item.completed') {
      const saved = item.saved_path ?? item.savedPath ?? item.path;
      if (typeof saved === 'string' && saved) return { picture: { path: saved } };
      if (typeof item.result === 'string' && item.result.length > 100) return { picture: { base64: item.result } };
      return {};
    }
    return {};
  }
  if (kind === 'claude') {
    if (event.type === 'system' && event.subtype === 'init') return said('开始构思这款游戏');
    if (event.type === 'stream_event') {
      // Thinking is told as it begins: the whole message, its thinking included, arrives only after it is written.
      if (event.event?.type === 'content_block_start' && event.event.content_block?.type === 'thinking') {
        return said(THINKING_NOTE);
      }
      const delta = event.event?.delta;
      return delta?.type === 'text_delta' ? { delta: String(delta.text ?? '') } : {};
    }
    if (event.type === 'assistant') {
      const notes = [];
      let plan;
      for (const block of event.message?.content || []) {
        if (block.type === 'text') notes.push(narration(block.text));
        else if (block.type === 'tool_use' && block.name === 'TodoWrite') {
          plan = planSteps(block.input?.todos, step => step?.status === 'completed');
        } else if (block.type === 'tool_use') notes.push(describeClaudeTool(block));
      }
      const kept = notes.filter(Boolean);
      return { ...(kept.length ? { notes: kept } : {}), ...(plan ? { plan } : {}) };
    }
    if (event.type === 'result') {
      return event.is_error
        ? { failure: String(event.result || event.subtype || '出错了') }
        : { final: String(event.result ?? '') };
    }
  }
  return {};
}

/** How many lines of game code apart Wing tells the creator how far an answer it watches being written has got. */
const CODE_LINES_STEP = 40;

/**
 * Milestones of an answer that arrives as it is written, as Claude Code streams it: the game's name, the code begun and
 * how many lines of it, the feel settings and the replaceable art. `seen` keeps what was told.
 */
export function answerMilestones(text, seen) {
  const notes = [];
  const once = (key, note) => {
    if (seen.has(key)) return;
    seen.add(key);
    notes.push(note);
  };
  const title = /"title"\s*:\s*"((?:[^"\\]|\\.){1,40})"/.exec(text);
  if (title) once('title', `定下游戏名《${title[1].replace(/\\(.)/g, '$1')}》`);
  const code = text.indexOf('"gameMjs"');
  if (code >= 0) {
    once('code', '开始写游戏代码');
    const lines = text.slice(code).split('\\n').length - 1;
    const reached = Math.floor(lines / CODE_LINES_STEP) * CODE_LINES_STEP;
    if (reached > 0) once('lines-' + reached, `游戏代码已写到第 ${reached} 行`);
  }
  if (/"tuning"\s*:/.test(text)) once('tuning', '设定手感参数');
  if (/"slots"\s*:/.test(text)) once('slots', '列出可替换的美术与音效');
  return notes;
}

/** Where Codex keeps its own files, the pictures it draws among them. */
function codexHome() {
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

/**
 * The pictures a Codex session drew, oldest first, when its events did not say where they are: Codex keeps them in
 * a folder named after the session.
 */
function codexSessionPictures(threadId) {
  if (!threadId || !/^[\w-]+$/.test(threadId)) return [];
  const dir = path.join(codexHome(), 'generated_images', threadId);
  try {
    return fs
      .readdirSync(dir)
      .filter(name => /\.(png|jpe?g|webp)$/i.test(name))
      .map(name => path.join(dir, name))
      .sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
  } catch {
    return [];
  }
}

// Only the view sheet made by Wing's encodeRgbaToPng: 1000 x 720 RGBA8, one IDAT, no metadata.
// The fixed signature, IHDR (including its CRC) and IEND leave no room for another header or trailing data.
const sheetHeader = Buffer.from('89504e470d0a1a0a0000000d49484452000003e8000002d0080600000003fd5a90', 'hex');
const sheetEnd = Buffer.from('0000000049454e44ae426082', 'hex');

function modelViewSheet(cwd) {
  const name = 'model-views.png';
  const root = fs.realpathSync.native(os.tmpdir());
  if (
    typeof cwd !== 'string' ||
    !/^wing-model-design-[a-zA-Z0-9]{6}$/.test(path.basename(cwd)) ||
    path.join(root, path.basename(cwd)) !== cwd
  )
    return null;
  const folder = fs.lstatSync(cwd);
  if (
    !folder.isDirectory() ||
    fs.realpathSync.native(cwd) !== cwd ||
    (process.platform !== 'win32' && (folder.uid !== process.getuid() || folder.mode & 0o077))
  )
    return null;
  const entries = fs.readdirSync(cwd);
  if (entries.length !== 1 || entries[0] !== name) return null;
  const file = path.join(cwd, name);
  const stat = fs.lstatSync(file, { bigint: true });
  if (
    !stat.isFile() ||
    stat.nlink !== 1n ||
    stat.size <= 57n ||
    stat.size > 3n * 1024n * 1024n ||
    fs.realpathSync.native(file) !== file
  )
    return null;
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fs.fstatSync(fd, { bigint: true });
    if (opened.dev !== stat.dev || opened.ino !== stat.ino || opened.nlink !== 1n || opened.size !== stat.size)
      return null;
    const png = Buffer.alloc(Number(stat.size));
    if (
      fs.readSync(fd, png, 0, png.length, 0) !== png.length ||
      !png.subarray(0, 33).equals(sheetHeader) ||
      !png.subarray(-12).equals(sheetEnd) ||
      png.readUInt32BE(33) !== png.length - 57 ||
      !png.subarray(37, 41).equals(Buffer.from('IDAT')) ||
      png.readUInt32BE(png.length - 16) !== crc32(png.subarray(37, -16))
    )
      return null;
    const stride = 1000 * 4 + 1;
    const pixels = png.subarray(41, -16);
    const { buffer, engine } = inflateSync(pixels, { maxOutputLength: stride * 720, info: true });
    if (buffer.length !== stride * 720 || engine.bytesWritten !== pixels.length) return null;
    for (let i = 0; i < buffer.length; i += stride) if (buffer[i] !== 0) return null;
    return file;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Runs a local agent on the specification and resolves with its answer or why it gave none. Codex and Claude Code
 * stream JSON events: what they are doing and how much they have written reach `onActivity` while they work. Any other
 * agent, or one whose events cannot be read, answers in plain text.
 *
 * `images` are reference pictures the agent looks at: Codex receives them with its prompt, and any other agent is
 * told where they are (Claude Code may read their folders). The answer carries `pictures`, the files of the pictures
 * Codex drew with its image tool, in the order it drew them.
 *
 * With `write`, Codex or Claude Code works in `cwd` as a developer would: it reads and writes the files there and
 * answers in a line. Its session is kept, and the answer carries it as `session`; `resume` continues that session
 * with a new request, as Wing does after it has checked and played the game.
 *
 * The turn ends when the agent exits, and what the agent started ends with it (`agent-processes.mjs`). An agent that
 * exited with an error, and not because it is signed out, answers with `crashed: true`. A failure that comes from the
 * machine or the account (Codex's sandbox, the sign-in, the quota, the network, the disk) answers with `environment`,
 * its cause, and a message that says what to do; it is no crash. A build that stalls while the agent works ends the
 * agent and answers with `stalled` (`build-jobs.mjs`). Every line the agent writes is a heartbeat of its build.
 *
 * `textOnly` asks for a single text answer in a fresh private folder supplied and removed by the caller.
 * Wing accepts no reference paths or prior session and never collects pictures or reads a session log.
 * Only a Codex refinement with `modelSheet` can receive Wing's fixed view sheet. Wing requests read-only
 * operation and disables features via CLI options. The tools actually available depend on the CLI version.
 *
 * `sandbox` is the Codex sandbox mode of AI Center (`codexSandboxArgs`): on Windows every `codex exec` is passed it
 * unless it is `auto`. An answer carries `sessionBytes`, the size of its session's log, when Wing can find it.
 */
export async function tryRunLocalAgentCli(
  cliPath,
  kind,
  promptText,
  cwd,
  {
    timeoutMs = AGENT_CLI_TIMEOUT_MS,
    onActivity,
    images = [],
    write = false,
    textOnly = false,
    modelSheet = false,
    signal: cancelSignal,
    resume = '',
    model = '',
    effort = '',
    sandbox = 'auto'
  } = {}
) {
  if (textOnly && (write || resume || !Array.isArray(images) || images.length || !['claude', 'codex'].includes(kind))) {
    return { ok: false, error: '纯文本建议仅支持 Codex 或 Claude Code 的独立只读会话。' };
  }
  const invalidSheet = { ok: false, error: '模型多视图不可用，请重新生成预览。' };
  if (
    modelSheet !== false &&
    (modelSheet !== true || textOnly !== true || kind !== 'codex' || write !== false || resume !== '')
  )
    return invalidSheet;
  // A build the creator stopped starts no agent.
  if (buildStopped()) return { ok: false, stopped: true, error: '构建已停止' };
  // On Windows the agent runs in a job of its own; the helper that makes one is built once.
  const helper = await agentJobHelper();
  if (buildStopped() || cancelSignal?.aborted) return { ok: false, stopped: true, error: '构建已停止' };
  let sheet;
  if (modelSheet) {
    try {
      sheet = modelViewSheet(cwd);
    } catch {
      return invalidSheet;
    }
    if (!sheet) return invalidSheet;
  }
  return new Promise(resolve => {
    const stdinInstruction = write
      ? 'Read the full task from stdin, then do it in the current folder: read and write its files. Answer in one line.'
      : 'Read the full specification from stdin and output ONLY the requested JSON code block.';
    const lastMessageFile =
      kind === 'codex'
        ? path.join(
            textOnly ? cwd : os.tmpdir(),
            `wing-agent-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`
          )
        : null;
    const references = textOnly ? [] : images.filter(file => fs.existsSync(file));
    if (references.length && kind !== 'codex') {
      promptText += `\n\nReference pictures the creator chose; look at each one before you answer:\n${references
        .map(file => '- ' + file)
        .join('\n')}`;
    }
    let args = [];
    if (kind === 'claude') {
      args = ['-p', stdinInstruction, '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
      // A writing session may read, search and change the files of its folder, and nothing else.
      if (write) {
        args.push('--permission-mode', 'acceptEdits');
        args.push('--allowedTools', 'Read', 'Write', 'Edit', 'MultiEdit', 'Glob', 'Grep', 'LS');
      }
      if (textOnly)
        args.push('--tools', '', '--strict-mcp-config', '--permission-mode', 'dontAsk', '--no-session-persistence');
      if (resume) args.push('--resume', resume);
      args.push(...agentArgs('claude', { model, effort }));
      const outside = references.filter(file => !path.resolve(file).startsWith(path.resolve(cwd) + path.sep));
      const folders = [...new Set(outside.map(file => path.dirname(file)))];
      if (folders.length) args.push('--add-dir', ...folders);
    } else if (kind === 'codex' && write) {
      // Codex writes the files of its folder and nothing outside it; the session is kept so Wing can continue it.
      args = resume
        ? ['exec', 'resume', '--skip-git-repo-check', '-c', 'sandbox_mode="workspace-write"']
        : ['exec', '--skip-git-repo-check', '--sandbox', 'workspace-write'];
      args.push(...codexSandboxArgs(sandbox));
      args.push('--json', '--output-last-message', lastMessageFile);
      // The model and effort of this phase; without them Codex works with those of its own settings.
      args.push(...agentArgs('codex', { model, effort }));
      for (const file of references) if (PICTURE_TYPES[path.extname(file).toLowerCase()]) args.push('--image', file);
      if (resume) args.push(resume);
      args.push('-');
    } else if (kind === 'codex') {
      // Codex only reads the specification and answers: no repository check, no writes, no saved session.
      args = [
        'exec',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        ...codexSandboxArgs(sandbox),
        '--ephemeral',
        '--json',
        '--output-last-message',
        lastMessageFile,
        ...agentArgs('codex', { model, effort })
      ];
      if (textOnly) {
        // A read-only shell alone would still leave user-configured MCP servers and plugins available.
        args.push('--ignore-user-config', '-c', 'approval_policy="never"', '-c', 'web_search="disabled"');
        for (const feature of [
          'shell_tool',
          'unified_exec',
          'apps',
          'plugins',
          'hooks',
          'image_generation',
          'multi_agent',
          'computer_use',
          'browser_use'
        ]) {
          args.push('--disable', feature);
        }
      }
      if (sheet) {
        // Pass the sheet as a prompt attachment, with the CLI's local image lookup switched off.
        args.push(
          '--ignore-rules',
          '-c',
          'mcp_servers={}',
          '--disable',
          'view_image',
          '--disable',
          'skill_mcp_dependency_install',
          '--image',
          sheet
        );
      }
      // Codex looks at raster pictures only; an SVG reference is left out. They come before the `-` that reads the prompt.
      for (const file of references) if (PICTURE_TYPES[path.extname(file).toLowerCase()]) args.push('--image', file);
      args.push('-');
    } else if (kind === 'gemini' || kind === 'qwen') {
      args = ['-p', stdinInstruction];
    } else if (kind === 'opencode') {
      args = ['run', stdinInstruction];
    } else {
      args = ['-p', stdinInstruction];
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    let interruption = null;
    // What the event stream says: the plain lines among it, the text written so far, the answer and any failure.
    let pending = '';
    let plain = '';
    let written = 0;
    let final = '';
    let failure = '';
    let reportedAt = 0;
    let lastNote = '';
    // The answer as it streams in, read for milestones every thousand characters or so.
    let answer = '';
    let answerReadAt = 0;
    const milestones = new Set();
    // The session Codex or Claude Code starts, and the pictures Codex says it drew.
    let threadId = '';
    let sessionId = '';
    let ranModel = '';
    const pictures = [];
    const report = ({ note, plan } = {}) => {
      if (!onActivity || interruption || settled) return;
      if (note === lastNote) note = undefined;
      const now = Date.now();
      if (!note && !plan && now - reportedAt < AGENT_ACTIVITY_INTERVAL_MS) return;
      reportedAt = now;
      if (note) lastNote = note;
      try {
        onActivity({ chars: written, ...(note ? { note } : {}), ...(plan ? { plan } : {}) });
      } catch {}
    };
    const streams = kind === 'codex' || kind === 'claude';
    const readLine = line => {
      // An event is a line holding one object with a `type`; a game written as one line of JSON is not one.
      let event = null;
      if (streams && line.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(line);
          if (typeof parsed?.type === 'string') event = parsed;
        } catch {}
      }
      if (!event) {
        plain += line + '\n';
        return;
      }
      if (event.type === 'thread.started' && typeof event.thread_id === 'string') threadId = event.thread_id;
      if (kind === 'claude' && typeof event.session_id === 'string' && event.session_id) sessionId = event.session_id;
      if (kind === 'claude' && event.type === 'system' && typeof event.model === 'string') ranModel = event.model;
      const read = readAgentEvent(kind, event);
      if (!textOnly && read.picture) {
        pictures.push(read.picture);
        report({ note: `画好第 ${pictures.length} 张图` });
      }
      if (read.final !== undefined) final = read.final;
      if (read.failure) failure = read.failure;
      // The end of a streamed answer is read for what it adds since the last thousand characters.
      if (read.final !== undefined && answer.length > answerReadAt) {
        answerReadAt = answer.length;
        for (const note of answerMilestones(answer, milestones)) report({ note });
      }
      if (read.plan) report({ plan: read.plan });
      for (const note of read.notes || []) report({ note });
      if (read.delta) {
        written += read.delta.length;
        answer += read.delta;
        if (answer.length - answerReadAt >= 1000) {
          answerReadAt = answer.length;
          for (const note of answerMilestones(answer, milestones)) report({ note });
        }
        report();
      }
    };
    const takeAnswer = () => {
      let fromFile = '';
      if (lastMessageFile) {
        try {
          fromFile = fs.readFileSync(lastMessageFile, 'utf8');
        } catch {}
        fs.rm(lastMessageFile, { force: true }, () => {});
      }
      return fromFile.trim() ? fromFile : final.trim() ? final : plain;
    };
    // The files of the pictures drawn: where Codex said, a picture it carried written out, or its session's folder.
    const takePictures = () => {
      const files = pictures
        .map((picture, index) => {
          if (picture.path) return fs.existsSync(picture.path) ? picture.path : null;
          const file = path.join(os.tmpdir(), `wing-picture-${process.pid}-${Date.now()}-${index}.png`);
          try {
            fs.writeFileSync(file, Buffer.from(picture.base64, 'base64'));
            return file;
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      return files.length ? files : kind === 'codex' ? codexSessionPictures(threadId) : [];
    };
    const nodeDir = path.dirname(process.execPath);
    const useCmdShim = process.platform === 'win32' && !/\.exe$/i.test(cliPath);
    const quoteCmd = arg => {
      const s = String(arg ?? '');
      if (!s.length) return '""';
      if (!/[\s"&|<>^()]/.test(s)) return s;
      return '"' + s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"';
    };
    const execBin = useCmdShim ? process.env.ComSpec || 'cmd.exe' : cliPath;
    const execArgs = useCmdShim
      ? ['/d', '/s', '/c', `"${[quoteCmd(cliPath), ...args.map(quoteCmd)].join(' ')}"`]
      : args;
    const child = spawnAgent(
      execBin,
      execArgs,
      {
        cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        ...(useCmdShim ? { windowsVerbatimArguments: true } : {}),
        env: { ...process.env, PATH: `${nodeDir}${path.delimiter}${process.env.PATH || ''}` }
      },
      helper
    );
    // An agent that exits before it has read its request leaves the write without a reader: that is no failure of Wing.
    child.stdin?.on('error', () => {});
    try {
      child.stdin?.write(promptText, 'utf8');
      child.stdin?.end();
    } catch {}
    // The agent's exit, then a moment to read what it wrote before its pipes are let go of.
    let exited = null;
    let grace = null;
    let timer = null;
    let leaveBuild = () => {};
    let leaveStall = () => {};
    // The build the turn belongs to, whose heartbeat each line the agent writes is.
    const build = currentBuild();
    const settle = answer => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(grace);
      leaveBuild();
      leaveStall();
      cancelSignal?.removeEventListener('abort', stop);
      resolve(answer);
    };
    // A stop takes precedence over any buffered answer. Let the child release its working directory before
    // the caller removes it. As on normal exit, inherited pipes must not keep the turn open indefinitely.
    const interrupt = result => {
      if (settled || interruption) return;
      interruption = result;
      clearTimeout(timer);
      timer = setTimeout(() => finish(null, null), AGENT_EXIT_GRACE_MS);
      if (!exited) endAgentProcess(child);
    };
    timer = setTimeout(() => {
      interrupt({ ok: false, timedOut: true, error: `没有在 ${Math.round(timeoutMs / 60000)} 分钟内完成` });
    }, timeoutMs);
    const stop = () => interrupt({ ok: false, stopped: true, error: '构建已停止' });
    leaveBuild = onBuildStop(stop);
    cancelSignal?.addEventListener('abort', stop, { once: true });
    leaveStall = onBuildStall(({ minutes }) => {
      interrupt({
        ok: false,
        stalled: true,
        crashed: true,
        environment: 'stall',
        error: environmentMessage('stall', { minutes })
      });
    });
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', chunk => {
      heartbeat(build);
      stdout += chunk;
      pending += chunk;
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) readLine(line);
    });
    child.stderr?.on('data', chunk => {
      heartbeat(build);
      stderr += chunk;
    });
    child.on('error', err => {
      if (settled || interruption) return;
      if (lastMessageFile) fs.rm(lastMessageFile, { force: true }, () => {});
      settle({ ok: false, error: '无法启动：' + err.message });
    });
    // What the agent answered, read once its turn has ended.
    const answerOf = (code, signal) => {
      const text = takeAnswer();
      const session = threadId || sessionId || resume;
      // How large the session's log has grown: a resumed session past 200 MB is left for a new one (`runStudio`).
      let bytes = null;
      try {
        bytes = write && session ? sessionLogBytes(kind, session) : null;
      } catch {}
      const size = Number.isFinite(bytes) ? { sessionBytes: bytes } : {};
      if (code === 0 && text.trim()) {
        // What the agent worked with: Codex's log says; Claude Code names its model as it starts. A log that cannot
        // be read leaves what was asked.
        let logged = null;
        try {
          logged = !textOnly && kind === 'codex' ? codexSessionModel(threadId || resume) : null;
        } catch {}
        const ran =
          logged ||
          (ranModel || model || effort
            ? { model: ranModel || model, effort, receipt: ranModel ? 'model-only' : 'requested' }
            : null);
        return {
          ok: true,
          text,
          pictures: textOnly ? [] : takePictures(),
          session,
          ...(ran ? { ran } : {}),
          ...size
        };
      }
      // The helper that gives the agent its job could not start it, and has said why.
      if (code === AGENT_START_FAILED) return { ok: false, error: '无法启动：' + agentSaid([stderr]) };
      const outputs = [failure, stderr, plain, stdout];
      const said = agentSaid(outputs);
      const signedOut = SIGNED_OUT.test(said);
      // What the failure comes from, read from what the agent said rather than the events it streamed.
      const cause = signedOut ? 'signed-out' : environmentCause([failure, stderr, plain].join('\n'), code);
      if (cause !== 'signed-out' && ENVIRONMENT_CAUSES.has(cause)) {
        return {
          ok: false,
          environment: cause,
          error: environmentMessage(cause, { said, mode: sandbox }),
          signedOut: false,
          ...size
        };
      }
      if (cause === 'stack-overflow') {
        return {
          ok: false,
          crashed: true,
          signedOut: false,
          error: environmentMessage(cause, { said, code: code ?? signal, agent: AGENT_NAMES[kind] || kind }),
          ...size
        };
      }
      return {
        ok: false,
        error: agentFailure(code ?? signal, ...outputs),
        signedOut,
        ...(signedOut ? { environment: 'signed-out' } : {}),
        // An agent that exited with an error, or was ended by a signal, may finish in a session begun anew.
        ...(code !== 0 && !signedOut ? { crashed: true } : {}),
        ...size
      };
    };
    const finish = (code, signal) => {
      if (settled) return;
      // A program the agent started that still holds a pipe keeps it no longer, and ends with the turn.
      child.stdout?.destroy();
      child.stderr?.destroy();
      endTurnProcesses(child);
      let result;
      try {
        // Reporting a final event without a newline can itself cancel the turn.
        if (!interruption && pending) readLine(pending);
        pending = '';
        if (!interruption) result = answerOf(code, signal);
      } catch (error) {
        // Whatever reading the answer meets, the turn ends: a Codex log too long to read once kept a build waiting
        // for three hours.
        result = { ok: false, error: '读取回复时出错：' + String(error?.message || error).split('\n')[0] };
      }
      if (interruption && lastMessageFile) {
        try {
          fs.rmSync(lastMessageFile, { force: true });
        } catch {}
      }
      settle(interruption ?? result);
    };
    child.on('exit', (code, signal) => {
      exited = { code, signal };
      if (!settled && !interruption) grace = setTimeout(() => finish(code, signal), AGENT_EXIT_GRACE_MS);
    });
    child.on('close', (code, signal) => finish(exited ? exited.code : code, exited ? exited.signal : signal));
  });
}
