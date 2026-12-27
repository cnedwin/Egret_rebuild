// SPDX-License-Identifier: Apache-2.0
/**
 * The agents that write the game: Claude Code or Codex, whichever this computer has and its user is signed in to, or a
 * module that the user names. One turn is one process. It works in the folder of its piece, has no way out of it, and
 * leaves every check to the tool.
 */
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { refuse } from '../inspect.mjs';

const TURN_MS = 60 * 60_000,
  /** An agent that says nothing for so long has stopped. */
  SILENT_MS = 20 * 60_000,
  /** The first Claude Code whose settings keep its tools inside the folder. */
  CLAUDE = [2, 1, 314],
  WRITE_TOOLS = 'Read,Write,Edit,Glob,Grep,TodoWrite',
  READ_TOOLS = 'Read,Glob,Grep,TodoWrite';

/** What stops an agent that is no fault of its work, by what it says. */
const CAUSES = [
  [
    'sandbox',
    /setup helper exited with status|orchestrator_helper|sandbox (?:setup )?failed|failed to \S+ \S* ?sandbox/i
  ],
  [
    'signed-out',
    /not (?:logged|signed) in|isn't signed in|please run \/login|codex login|log ?in required|authentication error|unauthori[sz]ed|invalid api key/i
  ],
  ['quota', /usage limit|insufficient_quota|exceeded your|quota (?:exceeded|reached)|out of credits|credit balance/i],
  ['busy', /rate.?limit|too many requests|\b429\b|overloaded|\b529\b/i],
  ['disk', /ENOSPC|no space left on device|not enough space on the disk/i],
  [
    'network',
    /ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|network error|stream disconnected|error sending request|connection (?:error|reset|refused|closed)|failed to connect|tls handshake/i
  ]
];
export const causeOf = text => CAUSES.find(([, pattern]) => pattern.test(text))?.[0];

/** Where a command of this name lies: the folders of `PATH`, then those in which the installers put it. */
function findCommand(name) {
  const home = os.homedir(),
    folders = [
      ...(process.env.PATH ?? '').split(path.delimiter),
      ...[path.join(home, '.local/bin'), path.join(home, '.claude/local'), '/usr/local/bin', '/opt/homebrew/bin'],
      ...(process.env.APPDATA ? [path.join(process.env.APPDATA, 'npm')] : [])
    ].filter(Boolean),
    ends = process.platform === 'win32' ? ['.exe', '.cmd'] : [''];
  for (const folder of folders)
    for (const end of ends) {
      const file = path.join(folder, name + end);
      try {
        fs.accessSync(file, fs.constants.X_OK);
        if (fs.statSync(file).isFile()) return file;
      } catch {
        // Not here.
      }
    }
  return undefined;
}

/** On Windows a command that npm installed is a script, which only its shell runs. */
function commandLine(file, args) {
  if (process.platform !== 'win32' || /\.exe$/i.test(file)) return { file, args };
  const quote = one =>
    /[\s"&|<>^()]|^$/.test(one) ? `"${one.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"` : one;
  return {
    file: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', `"${[file, ...args].map(quote).join(' ')}"`],
    verbatim: true
  };
}

const versionOf = file =>
  new Promise(resolve => {
    const { file: command, args, verbatim } = commandLine(file, ['--version']);
    execFile(
      command,
      args,
      { timeout: 20_000, windowsHide: true, windowsVerbatimArguments: verbatim },
      (error, stdout) => resolve(error ? undefined : /\d+\.\d+\.\d+/.exec(stdout)?.[0])
    );
  });

/** The agents that can work here, those the user prefers first. `agent` is `claude`, `codex` or a trusted module. */
export async function findAgents({ agents = [], models = {} } = {}) {
  const found = [],
    missing = [];
  for (const kind of agents.length ? agents : ['claude', 'codex']) {
    if (/\.m?js$/.test(kind)) {
      const module = await import(pathToFileURL(path.resolve(kind)).href);
      if (typeof module.default !== 'function') refuse('AUTO_AGENT', `${kind} exports no agent by default.`);
      found.push({ kind: 'module', name: module.name ?? path.basename(kind, path.extname(kind)), run: module.default });
      continue;
    }
    if (kind !== 'claude' && kind !== 'codex') refuse('AUTO_AGENT', `${kind} is no agent. Give claude or codex.`);
    const file = process.env[`EGRET_MIGRATE_${kind.toUpperCase()}`] || findCommand(kind),
      version = file && (await versionOf(file)),
      name = kind === 'claude' ? 'Claude Code' : 'Codex';
    if (!version) missing.push({ name, why: 'missing' });
    else if (kind === 'claude' && isOlder(version, CLAUDE)) missing.push({ name, why: 'old', version });
    else found.push({ kind, name, version, file, model: models[kind] });
  }
  return { found, missing };
}

function isOlder(version, least) {
  const parts = version.split('.').map(Number);
  for (let n = 0; n < 3; n++) if (parts[n] !== least[n]) return parts[n] < least[n];
  return false;
}

/** The settings of Claude Code for one turn. Whatever its user allows elsewhere, here it stays in the folder. */
const claudeLimits = mode => ({
  disableAllHooks: true,
  permissions: {
    ...{ defaultMode: mode, disableBypassPermissionsMode: 'disable' },
    ...{ blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true }
  }
});

function argumentsOf(agent, { session, readOnly, effort, answer }) {
  if (agent.kind === 'claude') {
    const mode = readOnly ? 'dontAsk' : 'acceptEdits';
    return [
      ...['-p', 'Your task is on the standard input. Read all of it, then do it in this folder.'],
      ...['--output-format', 'stream-json', '--verbose', '--permission-mode', mode],
      ...['--tools', readOnly ? READ_TOOLS : WRITE_TOOLS, '--setting-sources', 'user', '--strict-mcp-config'],
      ...['--settings', JSON.stringify(claudeLimits(mode))],
      ...(session ? ['--resume', session] : []),
      ...(agent.model ? ['--model', agent.model] : []),
      ...(effort ? ['--effort', effort] : [])
    ];
  }
  return [
    ...(session
      ? [
          'exec',
          'resume',
          '--skip-git-repo-check',
          '-c',
          `sandbox_mode="${readOnly ? 'read-only' : 'workspace-write'}"`
        ]
      : ['exec', '--skip-git-repo-check', '--sandbox', readOnly ? 'read-only' : 'workspace-write']),
    ...['--json', '--output-last-message', answer],
    ...(agent.model ? ['-c', `model="${agent.model}"`] : []),
    ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : []),
    ...(session ? [session] : []),
    '-'
  ];
}

const short = (text, most = 160) => {
  const line = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return line.length > most ? `${line.slice(0, most - 1)}…` : line;
};

/** What one event of an agent says of its work: the session, what it does now, its answer, its cost, why it stopped. */
export function readEvent(kind, event, folder = '') {
  const inFolder = file => {
    const one = String(file ?? '');
    return one.startsWith(folder) ? one.slice(folder.length).replace(/^[\\/]+/, '') : one;
  };
  if (kind === 'codex') {
    const { item = {}, type } = event;
    if (type === 'thread.started') return { session: event.thread_id };
    if (type === 'turn.failed' || type === 'error') return { failure: event.error?.message ?? event.message ?? type };
    if (type === 'turn.completed') {
      const { input_tokens: input = 0, cached_input_tokens: cached = 0, output_tokens: output = 0 } = event.usage ?? {};
      return { usage: { input: input - cached, cached, output } };
    }
    if (type === 'item.started' && item.type === 'command_execution') return { act: 'runs', what: short(item.command) };
    if (type !== 'item.completed') return {};
    if (item.type === 'agent_message') return { act: 'says', what: short(item.text), answer: item.text };
    if (item.type === 'reasoning') return { act: 'thinks', what: short(item.text) };
    if (item.type === 'file_change')
      return { act: 'writes', what: short((item.changes ?? []).map(one => inFolder(one.path)).join(', ')) };
    return {};
  }
  const session = event.session_id ? { session: event.session_id } : {};
  if (event.type === 'assistant') {
    const blocks = event.message?.content ?? [],
      tool = blocks.findLast(one => one.type === 'tool_use'),
      text = blocks.findLast(one => one.type === 'text' && one.text?.trim());
    if (tool) {
      const { file_path: file, path: place, pattern } = tool.input ?? {},
        act = { Read: 'reads', Edit: 'writes', Write: 'writes', Glob: 'searches', Grep: 'searches' }[tool.name];
      if (act) return { ...session, act, what: short(act === 'searches' ? (pattern ?? place) : inFolder(file)) };
    }
    return text ? { ...session, act: 'says', what: short(text.text) } : session;
  }
  if (event.type === 'result') {
    const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } = event.usage ?? {};
    return {
      ...session,
      ...(event.is_error ? { failure: event.result || event.subtype } : { answer: event.result ?? '' }),
      usage: {
        input: (input_tokens ?? 0) + (cache_creation_input_tokens ?? 0),
        cached: cache_read_input_tokens ?? 0,
        output: output_tokens ?? 0,
        ...(event.total_cost_usd && { dollars: event.total_cost_usd })
      }
    };
  }
  return session;
}

function endAll(child) {
  if (process.platform === 'win32')
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
}

/**
 * One turn of an agent in `folder`. The answer has its last words as `text`, the `session` with which it can go on, and
 * what it used. When it stopped early, `failure` says why, and `cause` whether that lies outside of its work.
 */
export async function takeTurn(agent, { folder, prompt, session, readOnly = false, effort, signal, tell = () => {} }) {
  signal?.throwIfAborted();
  if (agent.kind === 'module') {
    try {
      return { text: '', ...(await agent.run({ folder, prompt, session, readOnly, signal, tell })) };
    } catch (error) {
      signal?.throwIfAborted();
      return { text: '', failure: error.message, cause: causeOf(error.message) };
    }
  }
  const kept = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-turn-')),
    answer = path.join(kept, 'answer.txt'),
    own = fs.realpathSync.native(folder),
    { file, args, verbatim } = commandLine(agent.file, argumentsOf(agent, { session, readOnly, effort, answer })),
    env = { ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ''}` };
  // An agent that starts this tool must not make the ones that it starts believe they are part of itself.
  delete env.CLAUDECODE;
  const told = { text: '', session };
  let errors = '',
    stopped;
  try {
    const code = await new Promise((resolve, reject) => {
      const child = spawn(file, args, {
        ...{ cwd: own, env, windowsHide: true, windowsVerbatimArguments: verbatim },
        ...{ detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] }
      });
      const stop = why => {
          stopped ??= why;
          endAll(child);
        },
        abort = () => stop('stopped'),
        longest = setTimeout(() => stop('late'), TURN_MS);
      let silence,
        rest = '';
      const hear = () => {
        clearTimeout(silence);
        silence = setTimeout(() => stop('silent'), SILENT_MS);
      };
      const read = line => {
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          return void (errors = (errors + line + '\n').slice(-4000));
        }
        const { act, what, answer: said, ...more } = readEvent(agent.kind, event, own);
        if (more.session) told.session = more.session;
        if (more.failure) told.failure = String(more.failure);
        if (more.usage) told.usage = more.usage;
        if (said !== undefined) told.text = said;
        if (act) tell({ act, what });
      };
      hear();
      process.on('exit', abort);
      signal?.addEventListener('abort', abort, { once: true });
      child.stdout.setEncoding('utf8').on('data', part => {
        hear();
        const lines = (rest + part).split('\n');
        rest = lines.pop();
        for (const line of lines) if (line.trim()) read(line);
      });
      child.stderr.setEncoding('utf8').on('data', part => {
        hear();
        errors = (errors + part).slice(-4000);
      });
      const over = () => {
        clearTimeout(longest);
        clearTimeout(silence);
        process.off('exit', abort);
        signal?.removeEventListener('abort', abort);
      };
      child.on('error', error => {
        over();
        reject(error);
      });
      child.on('close', ended => {
        over();
        if (rest.trim()) read(rest);
        resolve(ended);
      });
      child.stdin.on('error', () => {});
      child.stdin.end(prompt);
    });
    signal?.throwIfAborted();
    if (fs.existsSync(answer)) told.text = fs.readFileSync(answer, 'utf8') || told.text;
    if (stopped) told.failure = stopped === 'silent' ? 'It said nothing for 20 minutes.' : 'It worked for an hour.';
    else if (code && !told.failure) told.failure = short(errors || `It ended with ${code}.`, 500);
    if (told.failure) told.cause = stopped ? undefined : causeOf(`${told.failure}\n${errors}`);
    return told;
  } catch (error) {
    signal?.throwIfAborted();
    return { ...told, failure: error.message, cause: causeOf(error.message) };
  } finally {
    fs.rmSync(kept, { recursive: true, force: true });
  }
}
