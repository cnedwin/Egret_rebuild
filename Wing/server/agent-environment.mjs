// SPDX-License-Identifier: Apache-2.0
/**
 * Whether the machine lets a local agent work, and what the creator is told when it does not. A build of December
 * 2026 ran on after Codex's Windows sandbox broke ("setup helper exited with status Some(1)"): Codex answered every
 * turn that it could not open the project, changed no file, and the milestones counted as built. Another failed with
 * only an exit code, its cause in a log under `~/.codex/.sandbox`.
 *
 * Here: the failures that come from the machine or the account rather than from the agent's work (`environmentCause`),
 * a message in Chinese for each that says what happened and what to do (`environmentMessage`), the sandbox mode Wing
 * passes Codex (`codexSandboxArgs`), and a check of Codex's sandbox that calls no model (`preflightCodexSandbox`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { agentJobHelper, endAgentProcess, spawnAgent } from './agent-processes.mjs';

/**
 * How long a build may go without a heartbeat (a progress report, a line its agent writes, a change in its folder)
 * before its agent's turn is ended, unless AI Center says otherwise (`studioStallMinutes`, 0 for never).
 */
export const DEFAULT_STALL_MINUTES = 20;

/** The sandbox modes AI Center offers for Codex on Windows: Codex's own choice, or one Wing passes every run. */
export const CODEX_SANDBOX_MODES = ['auto', 'unelevated', 'elevated'];

/** The sandbox mode AI Center's settings give Codex: `auto` unless one of the others is set. */
export function codexSandboxMode(raw) {
  return CODEX_SANDBOX_MODES.includes(raw?.codexSandbox) ? raw.codexSandbox : 'auto';
}

/** What Wing adds to a `codex exec` (or `codex sandbox`) for the mode: nothing for `auto` or outside Windows. */
export function codexSandboxArgs(mode, platform = process.platform) {
  if (platform !== 'win32' || !CODEX_SANDBOX_MODES.includes(mode) || mode === 'auto') return [];
  return ['-c', `windows.sandbox="${mode}"`];
}

/** What a local agent says when it is not logged in. */
export const SIGNED_OUT = /not logged in|please run \/login|codex login|log ?in required|unauthori[sz]ed/i;

/**
 * The causes that come from the machine, the network or the account, not from the agent's work: trying the turn again
 * as it is changes nothing until the creator acts (or, for the network, a moment passes). `stall` is a turn Wing ended
 * because nothing happened for too long.
 */
export const ENVIRONMENT_CAUSES = new Set([
  'sandbox',
  'workspace',
  'signed-out',
  'quota',
  'rate-limit',
  'network',
  'disk',
  'stall'
]);

/** Each cause by what an agent or its sandbox says of it, the most specific first. */
const CAUSES = [
  [
    'sandbox',
    /setup helper exited with status|orchestrator_helper_exit_nonzero|windows sandbox failed|sandbox (?:setup )?failed|failed to (?:set ?up|initiali[sz]e|start) (?:the )?(?:windows )?sandbox/i
  ],
  ['stack-overflow', /overflowed its stack|stack overflow|STATUS_STACK_OVERFLOW/i],
  ['signed-out', SIGNED_OUT],
  [
    'quota',
    /usage limit|insufficient_quota|exceeded your (?:current )?(?:quota|plan)|quota (?:exceeded|reached)|out of credits|credit balance is too low|用量(?:额度)?(?:已)?用(?:完|尽)|额度不足/i
  ],
  ['rate-limit', /rate.?limit|too many requests|\b429\b|请求过于频繁|限流/i],
  ['disk', /ENOSPC|no space left on device|not enough space on the disk|disk (?:is )?full|磁盘空间不足/i],
  [
    'network',
    /ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|network (?:error|is unreachable)|stream disconnected|error sending request|connection (?:reset|refused|closed)|dns error|failed to connect|tls handshake|网络(?:错误|异常|连接失败)/i
  ],
  [
    'workspace',
    /工作区(?:启动|初始化|打开)?失败|无法(?:打开|启动|进入|访问)(?:这个)?(?:工程|工作区|项目|文件夹|目录)|(?:could not|couldn't|cannot|can't|unable to|failed to) (?:open|start|access|launch|enter) (?:the |this )?(?:workspace|project|working (?:folder|directory)|folder)/i
  ]
];

/** The exit code of a Windows process whose stack overflowed (`STATUS_STACK_OVERFLOW`). */
const STACK_OVERFLOW_EXIT = 0xc00000fd;

/**
 * What a failure comes from, read from what the agent said and its exit code: one of `ENVIRONMENT_CAUSES`,
 * `stack-overflow`, or null for anything else.
 */
export function environmentCause(text, code = null) {
  const said = String(text ?? '');
  for (const [cause, pattern] of CAUSES) if (pattern.test(said)) return cause;
  return code === STACK_OVERFLOW_EXIT ? 'stack-overflow' : null;
}

/** The last lines of what an agent said, as a message quotes it. */
export function lastWords(text, length = 300) {
  return String(text ?? '')
    .trim()
    .split('\n')
    .slice(-3)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, length);
}

/** What the creator is told to do about Codex's sandbox, for the mode it ran in. */
function sandboxAdvice(mode, platform = process.platform) {
  if (platform !== 'win32') {
    return '请在终端里运行一次 codex，确认它的沙箱能用，或在「AI 模型中心」改选其他 AI，然后点「继续这次制作」。';
  }
  if (mode === 'unelevated') {
    return '「Codex 沙箱模式」已经是 unelevated（不提权）仍然失败：请在 Codex 桌面应用或终端里运行一次 codex，确认它能正常使用沙箱，或在「AI 模型中心」改选 Claude Code 等其他 AI，然后点「继续这次制作」。详细原因记在 %USERPROFILE%\\.codex\\.sandbox 下的日志里。';
  }
  return '处理办法：在「AI 模型中心」的本机 Agent 设置里把「Codex 沙箱模式」改成 unelevated（不提权），再点「继续这次制作」。unelevated 的隔离较弱：不使用单独的沙箱账户，也不用防火墙阻断网络；elevated（提权）隔离更强，但要求 Codex 能在这台电脑上完成沙箱设置。详细原因记在 %USERPROFILE%\\.codex\\.sandbox 下的日志里。';
}

/**
 * What the creator is told of a failure of `cause`, in Chinese: what happened and what to do. `said` is what the
 * agent said, `code` its exit code, `mode` the Codex sandbox mode it ran in and `agent` its name.
 */
export function environmentMessage(cause, { said = '', code = null, mode = 'auto', agent = 'AI', minutes = 0 } = {}) {
  const quoted = said ? `（它的回复：“${said}”）` : '';
  switch (cause) {
    case 'sandbox':
      return `Codex 的沙箱没能启动${said ? `（${said}）` : ''}：Codex 每一轮都在沙箱里工作，沙箱起不来，它就打不开游戏的文件夹，也改不了任何文件。${sandboxAdvice(mode)}`;
    case 'workspace':
      return `AI 回复说打不开游戏的文件夹${quoted}，这一轮没有改动任何文件。这通常是 Codex 的沙箱没能启动。${sandboxAdvice(mode)}`;
    case 'signed-out':
      return `没有登录${quoted}。请先用它登录，或在「AI 模型中心」改选其他 AI`;
    case 'quota':
      return `AI 账户的用量额度用完了${quoted}。等额度恢复后点「继续这次制作」，或在「AI 模型中心」改选其他 AI。`;
    case 'rate-limit':
      return `AI 服务限制了请求频率${quoted}。等几分钟后点「继续这次制作」。`;
    case 'network':
      return `连不上 AI 服务（网络错误${said ? `：“${said}”` : ''}）。检查网络和代理设置后点「继续这次制作」。`;
    case 'disk':
      return `磁盘空间不足${said ? `（“${said}”）` : ''}，AI 和 Wing 都写不进文件。清理出几 GB 空间后点「继续这次制作」。`;
    case 'stall':
      return `AI 已经 ${minutes} 分钟没有任何输出，游戏文件夹也没有变化，Wing 判断它卡住了，已结束它的进程和它启动的程序。`;
    case 'stack-overflow':
      return `${agent} 进程崩溃了（栈溢出${code !== null && code !== undefined ? `，退出码 ${code}` : ''}）：这通常是会话记录太大，截图越积越多。Wing 会换一个新会话重做这一步；如果反复出现，请在「AI 模型中心」打开「分段会话」。${said ? `它最后的输出：“${said}”` : ''}`;
    default:
      return said;
  }
}

/** `message` for work that no paused build can go on with, whose creator asks again instead of pressing a button. */
export function withoutResume(message) {
  return String(message).replace(/再?点「继续这次制作」/g, '再试一次');
}

/** What a turn that changed no file is told as, when it was asked to change the game. */
export const NO_CHANGE = 'AI 没有改动任何文件';

/** The pause after environment failures, with what happened and what to do. */
export function pauseMessage(message) {
  return `连续两轮都因为运行环境出错没能完成，Wing 暂停了这次制作，不再白白消耗轮次。${message} 处理好后点「继续这次制作」：Wing 会先检查环境，再从暂停的那一步接着做。`;
}

/** A build Wing ended because nothing moved for too long. */
export function stalledBuildMessage(minutes) {
  return `这次制作已经 ${minutes} 分钟没有任何进展（没有进度、没有 AI 输出，文件夹也没有变化），Wing 判断它卡住了并结束了它。已经做好的部分还在时，可以点「继续这次制作」接着做。`;
}

/** The folder the probe works in, inside the game's studio folder, and what it makes there. */
const PROBE_FOLDER = path.join('.wing', 'studio', 'sandbox-probe');
const PROBE_MADE = 'wing-sandbox-ok';

/** Runs `file args` to its end within `timeoutMs`, in a job of its own on Windows; resolves with what it said. */
async function runProbe(file, args, { cwd, timeoutMs }) {
  const helper = await agentJobHelper();
  return new Promise(resolve => {
    let output = '';
    let done = false;
    const useCmdShim = process.platform === 'win32' && !/\.exe$/i.test(file);
    let child;
    try {
      child = spawnAgent(
        useCmdShim ? process.env.ComSpec || 'cmd.exe' : file,
        useCmdShim ? ['/d', '/c', file, ...args] : args,
        { cwd, stdio: ['ignore', 'pipe', 'pipe'] },
        helper
      );
    } catch (error) {
      resolve({ code: -1, output: String(error?.message || error) });
      return;
    }
    const finish = result => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ output, ...result });
    };
    const timer = setTimeout(() => {
      endAgentProcess(child);
      finish({ code: null, timedOut: true });
    }, timeoutMs);
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', chunk => (output += chunk));
    child.stderr?.on('data', chunk => (output += chunk));
    child.on('error', error => finish({ code: -1, output: output + String(error?.message || error) }));
    child.on('exit', code => setTimeout(() => finish({ code }), 200));
  });
}

/**
 * Checks, without a model, that Codex's sandbox starts and may write in the game's folder `dir`: Codex runs `mkdir`
 * in a folder of the studio's through its `sandbox` command, in the sandbox mode `mode`. Resolves with `{ ok: true }`,
 * with `{ ok: false, cause, message }` when the sandbox failed in a way Wing knows, or with `{ ok: true, unchecked,
 * said }` when Codex could not be asked (an older Codex without the command, a probe that ran out of time): that is
 * left to the turns.
 */
export async function preflightCodexSandbox({ cliPath, mode = 'auto', dir, timeoutMs = 45_000 }) {
  const probe = path.join(dir, PROBE_FOLDER);
  try {
    fs.rmSync(probe, { recursive: true, force: true });
    fs.mkdirSync(probe, { recursive: true });
  } catch (error) {
    const said = lastWords(error?.message || error);
    const cause = environmentCause(said) === 'disk' ? 'disk' : null;
    return cause
      ? { ok: false, cause, said, message: environmentMessage(cause, { said }) }
      : { ok: true, unchecked: true, said };
  }
  const command = process.platform === 'win32' ? ['cmd.exe', '/d', '/c', 'mkdir', PROBE_MADE] : ['mkdir', PROBE_MADE];
  const args = ['sandbox', ...codexSandboxArgs(mode), '-P', ':workspace', '-C', probe, '--', ...command];
  const result = await runProbe(cliPath, args, { cwd: probe, timeoutMs });
  const made = fs.existsSync(path.join(probe, PROBE_MADE));
  try {
    fs.rmSync(probe, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch {}
  if (made && result.code === 0) return { ok: true };
  const said = lastWords(result.output);
  let cause = environmentCause(result.output);
  // The sandbox started and was refused the game's folder: Codex could write nothing there either.
  if (!cause && result.code && /access is denied|permission denied|拒绝访问/i.test(result.output)) cause = 'sandbox';
  if (cause && ENVIRONMENT_CAUSES.has(cause)) {
    return { ok: false, cause, said, message: environmentMessage(cause, { said, mode }) };
  }
  return {
    ok: true,
    unchecked: true,
    said: result.timedOut ? `沙箱检查 ${Math.round(timeoutMs / 1000)} 秒内没有结束` : said
  };
}
