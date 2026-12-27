// SPDX-License-Identifier: Apache-2.0
/**
 * The agents that write the game: Claude Code, Codex or CodeBuddy, the command line of WorkBuddy, whichever this computer
 * has, on the account that it already uses, or a module that the user names. One turn is one process. It works in the
 * folder of its piece, has no way out of it, and leaves every check to the tool.
 */
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { rm } from '../files.mjs';
import { refuseIn } from './say.mjs';

const TURN_MS = 60 * 60_000,
  /** An agent that says nothing for so long has stopped. */
  SILENT_MS = 20 * 60_000,
  READ_TOOLS = ['Read', 'Glob', 'Grep'],
  WRITE_TOOLS = ['Read', 'Write', 'Edit', 'Glob', 'Grep'];

/**
 * The programs. `status` asks one whether somebody is signed in, and `nobody` is how it says no. `signIn` is what its
 * user then adds to its name in a terminal.
 */
const PROGRAMS = {
  claude: {
    name: 'Claude Code',
    /** The first version whose settings keep its tools inside the folder. */
    least: [2, 1, 314],
    status: ['auth', 'status'],
    nobody: /"loggedIn":\s*false/,
    signIn: ' auth login'
  },
  codex: { name: 'Codex', status: ['login', 'status'], nobody: /^not logged in/im, signIn: ' login' },
  codebuddy: {
    name: 'CodeBuddy',
    // It tells only when it is to do something, so it is asked for one word.
    status: ['-p', 'Answer with the word yes.', '--tools', '', '--max-turns', '1', '--no-session-persistence'],
    nobody: /log ?in|sign(?:ed)? ?in|authenticat|api.?key|登录/i,
    signIn: ''
  }
};

/** What stops an agent that is no fault of its work, by what it says. The first that fits counts. */
const CAUSES = [
  [
    'sandbox',
    /setup helper exited with status|orchestrator_helper|sandbox (?:setup )?failed|failed to \S+ \S* ?sandbox/i
  ],
  // These two speak of a limit and of a sign-in, and mean something that is soon over.
  ['busy', /not your usage limit/i],
  ['network', /oauth token: another .{0,40}process|(?:connection lost|server error|went to sleep) mid-response/i],
  [
    'signed-out',
    /not (?:logged|signed) in|isn't signed in|sign.?in was not accepted|(?:run|use) \/login|(?:please|to) log ?in|codex login|log ?in required|log out and sign in|authentication[_ ](?:error|required|failed)|permission_error|oauth .{0,40}(?:expired|revoked|refresh)|unauthori[sz]ed|invalid api key/i
  ],
  [
    'quota',
    /usage limit|(?:hit|reached) your .{0,40}limit|spend limit|insufficient_quota|exceeded your|quota (?:exceeded|reached)|out of (?:extra usage|(?:usage )?credits)|credit balance/i
  ],
  [
    'busy',
    /rate.?limit|too many requests|overloaded|at capacity|high demand|\b(?:429|529)\b|(?:API Error|last status): 5\d\d/i
  ],
  ['disk', /ENOSPC|no space left on device|not enough space on the disk/i],
  [
    'network',
    /ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|network error|stream disconnected|error sending request|connection (?:error|reset|refused|closed|lost)|(?:failed|unable) to connect|can't reach|timed out|response stalled|fetch failed|socket hang up|API Error: terminated|tls handshake|certificate/i
  ]
];
export const causeOf = text => CAUSES.find(([, pattern]) => pattern.test(text))?.[0];
/** The same by the kind of a failure as Claude Code and CodeBuddy name it, or by the status of their service. */
const KINDS_OF_FAILURE = {
  ...{ authentication_failed: 'signed-out', auth: 'signed-out', 401: 'signed-out' },
  ...{ rate_limit: 'quota', billing_error: 'quota', quota: 'quota', 429: 'quota' },
  ...{ server_error: 'busy', model_service: 'busy', network: 'network' }
};
const causeOfKind = kind => KINDS_OF_FAILURE[kind] ?? (kind >= 500 && kind < 600 ? 'busy' : undefined);

/**
 * What Codex has of its user that would lead out of the folder, or start programs outside of its sandbox: `-c` alone
 * takes no server away, so each is switched off by its name.
 */
const CODEX_LEADS_OUT = ['apps', 'plugins', 'hooks', 'computer_use', 'browser_use'];

const foldersIn = folder => {
  try {
    return fs
      .readdirSync(folder, { withFileTypes: true })
      .filter(one => one.isDirectory())
      .map(one => path.join(folder, one.name));
  } catch {
    return [];
  }
};

/**
 * The commands that the desktop apps of the agents bring along, the newest first. They lie outside of `PATH`, and whoever
 * has the app need not install the command as well.
 */
function commandsInApps(name) {
  if (name !== 'claude' && name !== 'codex') return [];
  const home = os.homedir(),
    { LOCALAPPDATA: local } = process.env;
  let files = [];
  if (process.platform === 'darwin')
    files =
      name === 'codex'
        ? ['/Applications', path.join(home, 'Applications')].flatMap(folder =>
            [
              'ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
              'ChatGPT.app/Contents/Resources/codex',
              'Codex.app/Contents/Resources/codex'
            ].map(file => path.join(folder, file))
          )
        : foldersIn(path.join(home, 'Library/Application Support/Claude/claude-code'))
            .flatMap(version => [version, ...foldersIn(version)])
            .map(folder => path.join(folder, 'claude.app/Contents/MacOS/claude'));
  else if (process.platform === 'win32' && local)
    files =
      name === 'codex'
        ? foldersIn(path.join(local, 'OpenAI/Codex/bin')).map(folder => path.join(folder, 'codex.exe'))
        : foldersIn(path.join(local, 'Claude-Data'))
            .flatMap(profile => foldersIn(path.join(profile, 'claude-code')))
            .flatMap(foldersIn)
            .map(folder => path.join(folder, 'claude.exe'));
  const madeAt = file => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  return files.filter(madeAt).sort((a, b) => madeAt(b) - madeAt(a));
}

/** Where a command of this name lies: the folders of `PATH`, those in which the installers put it, then the apps. */
function findCommand(name) {
  const home = os.homedir(),
    folders = [
      ...(process.env.PATH ?? '').split(path.delimiter),
      ...[path.join(home, '.local/bin'), path.join(home, '.claude/local'), '/usr/local/bin', '/opt/homebrew/bin'],
      ...(process.env.APPDATA ? [path.join(process.env.APPDATA, 'npm')] : []),
      ...(process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA, name, 'bin')] : [])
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
  return commandsInApps(name)[0];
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

/** What a session of Claude Code tells the programs it starts, and not what its user set for the account. */
const OF_SESSION =
  /^(?:CLAUDECODE|AI_AGENT|CLAUDE_(?!CONFIG_DIR$|CODE_(?:OAUTH_TOKEN|USE_\w+|SKIP_\w+_AUTH|GIT_BASH_PATH|CLIENT_\w+)$)\w+)$/;

/**
 * The environment of the agents. An agent that starts this tool must not make the ones that it starts believe they are
 * part of itself.
 */
function environment() {
  const env = { ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ''}` };
  if (!env.CLAUDECODE) return env;
  // The app that holds such a session signs in for it, at an address of its own.
  if (env.CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH) delete env.ANTHROPIC_BASE_URL;
  for (const name of Object.keys(env)) if (OF_SESSION.test(name)) delete env[name];
  return env;
}

/** Asks a command something that it soon answers. */
const ask = (file, words, seconds = 20) =>
  new Promise(resolve => {
    const { file: command, args, verbatim } = commandLine(file, words);
    const child = execFile(
      command,
      args,
      {
        ...{ cwd: os.tmpdir(), env: environment(), timeout: seconds * 1000 },
        ...{ windowsHide: true, windowsVerbatimArguments: verbatim }
      },
      (error, stdout, stderr) => resolve({ ok: !error, out: stdout, said: `${stdout}\n${stderr}` })
    );
    child.stdin?.on('error', () => {}).end();
  });

/** The words with which Codex leaves out what would lead out of the folder, as far as this version has it. */
async function withoutWaysOut(file) {
  const { said } = await ask(file, ['features', 'list']),
    off = CODEX_LEADS_OUT.filter(name => new RegExp(`^${name}\\s.*\\btrue\\s*$`, 'm').test(said)).flatMap(name => [
      '--disable',
      name
    ]);
  const { ok, out } = await ask(file, [...off, 'mcp', 'list', '--json'], 60);
  let servers;
  try {
    servers = ok && JSON.parse(out);
  } catch {
    // What it says is no list.
  }
  // Without the list nobody can say that its servers are off.
  if (!Array.isArray(servers)) return undefined;
  return [...off, ...servers.flatMap(({ name }) => ['-c', `mcp_servers.${name}.enabled=false`])];
}

/**
 * The agents that can work here, those the user prefers first. `agents` names them, each as `claude`, `codex`,
 * `codebuddy` or a trusted module. One that nobody is signed in to is `signedOut`: the app of an agent may be signed in
 * while its command is not. `missing` says why others are not there.
 */
export async function findAgents({ agents = [], models = {}, sandbox } = {}) {
  const found = [],
    missing = [],
    kindOf = word => (word === 'workbuddy' ? 'codebuddy' : word),
    modelOf = kind => Object.entries(models).find(([word]) => kindOf(word) === kind)?.[1];
  for (const word of agents.length ? agents : Object.keys(PROGRAMS)) {
    if (/\.m?js$/.test(word)) {
      const module = await import(pathToFileURL(path.resolve(word)).href);
      if (typeof module.default !== 'function')
        refuseIn('AUTO_AGENT', `${word} exports no agent by default.`, `${word} 没有默认导出一个 Agent 函数。`);
      found.push({ kind: 'module', name: module.name ?? path.basename(word, path.extname(word)), run: module.default });
      continue;
    }
    const kind = kindOf(word);
    if (!Object.hasOwn(PROGRAMS, kind))
      refuseIn(
        'AUTO_AGENT',
        `${word} is no agent. Give claude, codex or workbuddy.`,
        `没有叫 ${word} 的 Agent。可以写 claude、codex 或 workbuddy。`
      );
    const { name, least, status, nobody, signIn } = PROGRAMS[kind],
      file = process.env[`EGRET_MIGRATE_${kind.toUpperCase()}`] || findCommand(kind),
      answer = file && (await ask(file, ['--version'])),
      version = answer?.ok ? /\d+\.\d+\.\d+/.exec(answer.said)?.[0] : undefined;
    if (!version) missing.push({ name, why: 'missing' });
    else if (least && isOlder(version, least)) missing.push({ name, why: 'old', version });
    else {
      const without = kind === 'codex' ? await withoutWaysOut(file) : [];
      if (!without) {
        missing.push({ name, why: 'servers', version });
        continue;
      }
      const isInPath = (process.env.PATH ?? '').split(path.delimiter).includes(path.dirname(file));
      found.push({
        ...{ kind, name, version, file, model: modelOf(kind), sandbox },
        signedOut: nobody.test((await ask(file, status, 60)).said),
        ...(kind === 'codex' && { without }),
        // What its user can do about it.
        remedies: {
          'signed-out': `${isInPath ? kind : `"${file}"`}${signIn}`,
          ...(kind === 'codex' && process.platform === 'win32' && !sandbox && { sandbox: '--codex-sandbox unelevated' })
        }
      });
    }
  }
  return { found, missing };
}

function isOlder(version, least) {
  const parts = version.split('.').map(Number);
  for (let n = 0; n < 3; n++) if (parts[n] !== least[n]) return parts[n] < least[n];
  return false;
}

/**
 * How an agent is started. Whatever its user allows elsewhere, here it stays in the folder. Claude Code and CodeBuddy
 * understand the same words, have no command line of their own here, and are refused what they would have to ask for.
 */
function argumentsOf(agent, { session, readOnly, effort, answer }) {
  if (agent.kind !== 'codex') {
    const isClaude = agent.kind === 'claude',
      mode = isClaude && !readOnly ? 'acceptEdits' : 'dontAsk',
      tools = [...(readOnly ? READ_TOOLS : WRITE_TOOLS), ...(isClaude ? ['TodoWrite'] : [])],
      settings = {
        ...{ disableAllHooks: true, ...(!isClaude && effort && { reasoningEffort: effort }) },
        permissions: {
          ...{ defaultMode: mode, disableBypassPermissionsMode: 'disable' },
          ...(isClaude
            ? { blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true }
            : { allow: readOnly ? [] : ['Edit(./**)', 'Write(./**)'] })
        }
      };
    return [
      ...['-p', 'Your task is on the standard input. Read all of it, then do it in this folder.'],
      ...['--output-format', 'stream-json', '--verbose', '--permission-mode', mode, '--tools', tools.join(',')],
      // A large file takes minutes to write, and nothing else is heard until it is there.
      ...(isClaude ? ['--include-partial-messages'] : []),
      ...['--setting-sources', 'user', '--strict-mcp-config', '--settings', JSON.stringify(settings)],
      ...(session ? ['--resume', session] : []),
      ...(agent.model ? ['--model', agent.model] : []),
      ...(isClaude && effort ? ['--effort', effort] : [])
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
    ...['--json', '--output-last-message', answer, ...(agent.without ?? [])],
    ...['approval_policy="never"', 'web_search="disabled"', 'notify=[]'].flatMap(one => ['-c', one]),
    ...['network_access=false', 'writable_roots=[]'].flatMap(one => ['-c', `sandbox_workspace_write.${one}`]),
    ...(process.platform === 'win32' && agent.sandbox ? ['-c', `windows.sandbox="${agent.sandbox}"`] : []),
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

const SHELL =
    /^(?:"[^"]*[\\/])?[^\s"]*(?:sh|powershell)(?:\.exe)?"?(?:\s+-(?!l?c\b|command\b)\w+)*\s+-(?:l?c|command)\s+/i,
  /** Some have every command go through a program of their own, and that one starts another shell. */
  WRAPPED = /^[^\s'"|;&]+\s+(?=(?:[^\s'"]*[\\/])?(?:ba|z|da|k)?sh\s+-l?c\s)/;
/** A command as somebody would type it. Codex tells of the shell around it as well, which says nothing to a reader. */
function typed(command, depth = 0) {
  const text = String(command ?? '')
      .trim()
      .replace(WRAPPED, ''),
    inner = text.replace(SHELL, '');
  if (inner === text || depth > 2) return text;
  const [, , bare = inner] = /^(['"])([^]*)\1$/.exec(inner) ?? [];
  return typed(bare.replaceAll(`'\\''`, "'").replaceAll(`'"'"'`, "'"), depth + 1);
}

const READS = /^(?:cat|sed|head|tail|nl|less|more|awk|type|get-content|gc)$/,
  SEEKS = /^(?:rg|grep|find|fd|ls|dir|tree|select-string|get-childitem|gci)$/;
/** What a command is about: with most of them Codex only reads files or looks for them. */
function doingOf(command) {
  const line = typed(command),
    first = line.split(/&&|\|\||[;|\n]/).find(part => !/^\s*(?:(?:cd|pwd|export|set)\b|$)/.test(part)) ?? '',
    [program = '', ...rest] = first.trim().split(/\s+/),
    name = program
      .split(/[\\/]/)
      .at(-1)
      .replace(/\.exe$/i, '')
      .toLowerCase(),
    file = rest.map(one => one.replace(/^["']|["']$/g, '')).findLast(one => /^[^-].*\.\w+$/.test(one));
  if (READS.test(name) && file) return { act: 'reads', what: short(file) };
  return SEEKS.test(name) ? { act: 'searches', what: '' } : { act: 'runs', what: short(line) };
}
/** What is looked for, where it is the name of a file. A pattern for a program tells people nothing. */
function sought(pattern) {
  const name =
    String(pattern ?? '')
      .split('/')
      .at(-1) ?? '';
  return /[*?[\](){}|\\^$+]/.test(name) ? '' : short(name);
}

/**
 * Listens to Claude Code while it writes. Answers with what it does at this moment, whenever a file has grown by some
 * lines or it begins to think.
 */
export function createFlow(folder = '') {
  let tool,
    text = '',
    file,
    lines = 0,
    told = 0;
  return ({ type, content_block: block, delta }) => {
    if (type === 'content_block_start') {
      tool = block?.type === 'tool_use' ? block.name : undefined;
      text = '';
      file = undefined;
      lines = told = 0;
      return block?.type === 'thinking' ? { act: 'thinks', what: '' } : undefined;
    }
    if (type !== 'content_block_delta' || delta?.type !== 'input_json_delta' || tool !== 'Write') return undefined;
    lines += (delta.partial_json.match(/\\n/g) ?? []).length;
    if (file === undefined) {
      text += delta.partial_json;
      const found = /"file_path"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(text)?.[1];
      if (!found) return undefined;
      file = inside(folder, JSON.parse(found));
    } else if (lines < told + 5) return undefined;
    told = lines;
    return { act: 'writes', what: short(file), lines };
  };
}
const inside = (folder, file) => {
  const one = String(file ?? '');
  return one.startsWith(folder) ? one.slice(folder.length).replace(/^[\\/]+/, '') : one;
};

/** What one event of an agent says of its work: the session, what it does now, its answer, its cost, why it stopped. */
export function readEvent(kind, event, folder = '') {
  const inFolder = file => inside(folder, file);
  if (kind === 'codex') {
    const { item = {}, type } = event;
    if (type === 'thread.started') return { session: event.thread_id };
    // It tells of a lost connection as an error, and may well get over that.
    if (type === 'turn.failed' || type === 'error')
      return { failure: event.error?.message ?? event.message ?? type, over: type === 'turn.failed' };
    if (type === 'turn.completed') {
      const { input_tokens: input = 0, cached_input_tokens: cached = 0, output_tokens: output = 0 } = event.usage ?? {};
      return { usage: { input: input - cached, cached, output }, done: true, over: true };
    }
    if (type === 'item.started' && item.type === 'command_execution') return doingOf(item.command);
    if (type !== 'item.completed') return {};
    if (item.type === 'agent_message') return { act: 'says', what: short(item.text), answer: item.text };
    if (item.type === 'reasoning') return { act: 'thinks', what: short(item.text) };
    if (item.type === 'file_change')
      return { act: 'writes', what: short((item.changes ?? []).map(one => inFolder(one.path)).join(', ')) };
    return {};
  }
  const session = event.session_id ? { session: event.session_id } : {};
  if (event.type === 'assistant' && event.error) return { ...session, cause: causeOfKind(event.error) };
  if (event.type === 'assistant') {
    const blocks = event.message?.content ?? [],
      tool = blocks.findLast(one => one.type === 'tool_use'),
      text = blocks.findLast(one => one.type === 'text' && one.text?.trim());
    if (tool) {
      const { file_path: file, path: place, pattern } = tool.input ?? {},
        act = { Read: 'reads', Edit: 'writes', Write: 'writes', Glob: 'searches', Grep: 'searches' }[tool.name];
      if (act) return { ...session, act, what: act === 'searches' ? sought(pattern ?? place) : short(inFolder(file)) };
    }
    return text ? { ...session, act: 'says', what: short(text.text) } : session;
  }
  if (event.type === 'result') {
    // CodeBuddy adds up its whole session in `usage`, and tells what this turn took beside it.
    const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } =
        event._meta?.['codebuddy.ai/turnUsage']?.total?.usage ?? event.usage ?? {},
      failed = event.is_error || /^error/.test(event.subtype),
      failure = event.result || event.errors?.join('\n') || event.subtype,
      kind = event.errors_info?.find(Boolean)?.category ?? event.api_error_status;
    return {
      ...session,
      over: true,
      ...(failed
        ? { failure, cause: causeOf(failure) ?? causeOfKind(kind) }
        : { answer: event.result ?? '', done: true }),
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

/** What hindered an agent: one that did nothing at all was hindered, whatever it says. */
const hinderedBy = ({ failure, acted, session }) =>
  causeOf(failure) ?? (acted ? undefined : session ? 'session' : 'other');

/**
 * One turn of an agent in `folder`. The answer has its last words as `text`, the `session` with which it can go on, what
 * it used, and whether it `acted`. When it stopped early, `failure` says why, and `cause` what hindered it, if that lies
 * outside of its work. `session` as a cause says that it cannot go on with the one that it was given.
 */
export async function takeTurn(agent, { folder, prompt, session, readOnly = false, effort, signal, tell = () => {} }) {
  signal?.throwIfAborted();
  if (agent.kind === 'module') {
    try {
      return { text: '', ...(await agent.run({ folder, prompt, session, readOnly, signal, tell })) };
    } catch (error) {
      signal?.throwIfAborted();
      return { text: '', failure: error.message, cause: hinderedBy({ failure: error.message, session }) };
    }
  }
  // An update may have put the program elsewhere since the last turn.
  if (!fs.existsSync(agent.file)) agent.file = findCommand(agent.kind) ?? agent.file;
  const kept = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-turn-')),
    answer = path.join(kept, 'answer.txt'),
    own = fs.realpathSync.native(folder),
    { file, args, verbatim } = commandLine(agent.file, argumentsOf(agent, { session, readOnly, effort, answer })),
    told = { text: '', session, acted: false };
  let errors = '',
    isOver = false,
    stopped;
  try {
    const ended = await new Promise((resolve, reject) => {
      const child = spawn(file, args, {
        ...{ cwd: own, env: environment(), windowsHide: true, windowsVerbatimArguments: verbatim },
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
      const flow = createFlow(own);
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
        if (event.type === 'stream_event') {
          const now = flow(event.event ?? {});
          return void (now && tell(now));
        }
        const { act, what, answer: said, ...more } = readEvent(agent.kind, event, own);
        if (more.session) told.session = more.session;
        if (more.over) isOver = true;
        if (more.done) told.failure = told.cause = undefined;
        if (more.failure) told.failure = String(more.failure);
        if (more.cause) told.cause = more.cause;
        if (more.usage) told.usage = more.usage;
        if (said !== undefined) told.text = said;
        if (act && act !== 'says' && act !== 'thinks') told.acted = true;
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
      child.on('close', (code, by) => {
        over();
        if (rest.trim()) read(rest);
        resolve(by ? `It was ended by ${by}.` : `It ended with ${code} before it was done.`);
      });
      child.stdin.on('error', () => {});
      child.stdin.end(prompt);
    });
    signal?.throwIfAborted();
    if (fs.existsSync(answer)) told.text = fs.readFileSync(answer, 'utf8') || told.text;
    if (stopped) told.failure = stopped === 'silent' ? 'It said nothing for 20 minutes.' : 'It worked for an hour.';
    // What it writes beside its answer counts only when there is none: a server of its user may complain there as well.
    else if (!isOver) told.failure ??= short(errors.trim().split('\n').slice(-3).join('\n') || ended, 500);
    if (told.failure) told.cause ??= hinderedBy({ ...told, session });
    else delete told.cause;
    return told;
  } catch (error) {
    signal?.throwIfAborted();
    return { ...told, failure: error.message, cause: 'other' };
  } finally {
    rm(kept);
  }
}
