// SPDX-License-Identifier: Apache-2.0
// What a local agent starts belongs to its turn (server/agent-processes.mjs). A real agent process, a stand-in for
// Codex, leaves a program running as it ends its turn: the turn ends when the agent exits all the same, its answer is
// read, and the program ends with it, so that it holds neither the agent's output nor the game's folder. An agent ends
// when the Wing that started it does. An agent that exits with an error is told apart from one that is not signed in.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { agentJobHelper } from '../server/agent-processes.mjs';
import { AGENT_EXIT_GRACE_MS, tryRunLocalAgentCli } from '../server/local-agents.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const windows = process.platform === 'win32';
const POSIX_SESSION =
  'outside Windows the agent leads a process group, and a program that starts a session of its own leaves it';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
  });
  return dir;
}

/** An agent at a path of its own, as AI Center finds one: a command shim on Windows, a script elsewhere. */
function agentAt(t, script, env) {
  const dir = tempDir(t, 'agent-bin');
  const file = path.join(wingDir, 'tests', 'fixtures', script);
  if (windows) {
    const bin = path.join(dir, 'codex.cmd');
    const sets = Object.entries(env).map(([key, value]) => `@set "${key}=${value}"\r\n`);
    fs.writeFileSync(bin, `${sets.join('')}@"${process.execPath}" "${file}" %*\r\n`);
    return bin;
  }
  const bin = path.join(dir, 'codex');
  const exports = Object.entries(env).map(([key, value]) => `${key}='${value}'`);
  fs.writeFileSync(bin, `#!/bin/sh\nexport ${exports.join(' ')}\nexec "${process.execPath}" "${file}" "$@"\n`, {
    mode: 0o755
  });
  return bin;
}

/** Whether `check` holds within `ms`. */
async function eventually(check, ms = 5000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) return false;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return true;
}

/**
 * A process of the test's, known by the file it writes its id to ten times a second (`LINGER_BEAT`, `LINGER_WAIT`).
 * It runs while the file is fresh: a process id alone may belong to another program by the time it is looked at
 * again. A test ends one still running, and only that.
 */
function beating(t, file) {
  const running = () => {
    try {
      return Date.now() - fs.statSync(file).mtimeMs < 1500;
    } catch {
      return false;
    }
  };
  t.after(() => {
    if (!running()) return;
    try {
      process.kill(Number(fs.readFileSync(file, 'utf8').trim()));
    } catch {}
  });
  return { ended: () => eventually(() => !running()) };
}

// The helper that gives an agent its job on Windows is built once, before the turns are timed.
test.before(async () => {
  if (windows) assert.ok(await agentJobHelper(), 'the job helper is built with Windows PowerShell');
});

test('a turn ends when its agent exits, though a program it started holds its output open', async t => {
  const dir = tempDir(t, 'linger-pipe');
  const beat = path.join(dir, 'program.beat');
  const bin = agentAt(t, 'lingering-agent.mjs', { LINGER_HOLD: 'pipe', LINGER_DETACHED: '1', LINGER_BEAT: beat });
  const program = beating(t, beat);
  const began = Date.now();
  const answer = await tryRunLocalAgentCli(bin, 'codex', 'build the bay', dir, { write: true });
  const took = Date.now() - began;
  assert.equal(answer.ok, true, answer.error);
  assert.equal(answer.text, '写好了：build the bay');
  assert.equal(answer.session, 'thread-linger-1');
  // The program runs for a minute: the turn waited for the agent and a moment to read it, not for the program.
  assert.ok(took < AGENT_EXIT_GRACE_MS + 5000, `the turn took ${took} ms`);
  if (windows) assert.ok(await program.ended(), 'the program ended with the turn');
  else t.diagnostic(`Not asserted that the program ended: ${POSIX_SESSION} (the next test keeps it in the group)`);
});

test('a program an agent left in its process group ends with its turn', {
  skip: windows && 'Windows runs the case above in a job'
}, async t => {
  const dir = tempDir(t, 'linger-group');
  const beat = path.join(dir, 'program.beat');
  const bin = agentAt(t, 'lingering-agent.mjs', { LINGER_HOLD: 'pipe', LINGER_DETACHED: '0', LINGER_BEAT: beat });
  const program = beating(t, beat);
  const answer = await tryRunLocalAgentCli(bin, 'codex', 'build the bay', dir, { write: true });
  assert.equal(answer.ok, true, answer.error);
  assert.ok(await program.ended(), 'the program ended with the turn');
});

test('an agent that exits with an error crashed, and one that is not signed in did not', async t => {
  const dir = tempDir(t, 'crash');
  const crashing = agentAt(t, 'lingering-agent.mjs', { LINGER_CODE: '3' });
  const crashed = await tryRunLocalAgentCli(crashing, 'codex', 'build the bay', dir, { write: true });
  assert.equal(crashed.ok, false);
  assert.equal(crashed.crashed, true);
  assert.equal(crashed.signedOut, false);
  assert.match(crashed.error, /退出码 3/);
  assert.match(crashed.error, /overflowed its stack/);

  const signedOut = agentAt(t, 'fake-agent.mjs', { FAKE_AGENT_MODE: 'signed-out' });
  const refused = await tryRunLocalAgentCli(signedOut, 'codex', 'build the bay', dir, { write: true });
  assert.equal(refused.ok, false);
  assert.equal(refused.signedOut, true);
  assert.equal(refused.crashed, undefined);
});

test('each picture Codex draws is handed on as it comes, whether its event says where it is or not', async t => {
  const previous = process.env.CODEX_HOME;
  t.after(() => {
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
  });
  for (const events of ['path', 'folder']) {
    const home = tempDir(t, `codex-home-${events}`);
    process.env.CODEX_HOME = home;
    fs.writeFileSync(path.join(home, 'pages.json'), '[]');
    const bin = agentAt(t, 'fake-agent.mjs', {
      CODEX_HOME: home,
      FAKE_AGENT_BRIEF_FILE: path.join(home, 'pages.json'),
      FAKE_AGENT_LOG: path.join(home, 'log.jsonl'),
      FAKE_AGENT_PICTURE_DIR: path.join(home, 'pictures'),
      FAKE_AGENT_PICTURE_EVENTS: events
    });
    const seen = [];
    let over = false;
    const request = 'Draw 3 pictures for the creator of a game to choose from: each is the same screen.';
    const answer = await tryRunLocalAgentCli(bin, 'codex', request, tempDir(t, `draw-${events}`), {
      onPicture: (file, index) => seen.push({ file, index, there: fs.existsSync(file), over })
    });
    over = true;
    assert.equal(answer.ok, true, answer.error);
    assert.equal(answer.pictures.length, 3, events);
    assert.deepEqual(
      seen,
      answer.pictures.map((file, index) => ({ file, index, there: true, over: false })),
      events
    );
  }
});

test('an agent ends when the Wing that started it does', async t => {
  const dir = tempDir(t, 'wing-leaves');
  const beat = path.join(dir, 'agent.beat');
  const bin = agentAt(t, 'lingering-agent.mjs', { LINGER_WAIT: beat });
  const agent = beating(t, beat);
  const wing = spawn(process.execPath, [path.join(wingDir, 'tests', 'fixtures', 'leaving-wing.mjs'), bin, dir, beat], {
    stdio: 'ignore',
    windowsHide: true
  });
  const code = await new Promise(resolve => wing.on('exit', resolve));
  assert.equal(code, 0);
  assert.ok(await agent.ended(), 'the agent ended with Wing');
});

// `egret-wing` answers Ctrl-C by asking for the work to be waited for: its agents had been ended by then.
test('told to stop, a Wing that stays keeps its agents, and one that leaves ends them', {
  skip: windows && POSIX_SESSION
}, async t => {
  for (const leaves of ['asks', 'signalled']) {
    const dir = tempDir(t, 'wing-told');
    const beat = path.join(dir, 'agent.beat');
    const bin = agentAt(t, 'lingering-agent.mjs', { LINGER_WAIT: beat });
    const agent = beating(t, beat);
    const script = path.join(wingDir, 'tests', 'fixtures', 'leaving-wing.mjs');
    const wing = spawn(process.execPath, [script, bin, dir, beat, leaves], { stdio: ['ignore', 'pipe', 'inherit'] });
    t.after(() => wing.kill('SIGKILL'));
    const left = new Promise(resolve => wing.on('exit', (code, signal) => resolve(signal)));
    let said = '';
    wing.stdout.on('data', chunk => (said += chunk));
    assert.ok(await eventually(() => said.includes('at work'), 20_000));
    wing.kill('SIGINT');
    if (leaves === 'asks') {
      assert.ok(await eventually(() => said.includes('wait for the work')));
      const pid = Number(fs.readFileSync(beat, 'utf8'));
      await new Promise(resolve => setTimeout(resolve, 300));
      assert.doesNotThrow(() => process.kill(pid, 0), 'the agent works on');
      wing.kill('SIGTERM');
    }
    assert.equal(await left, leaves === 'asks' ? 'SIGTERM' : 'SIGINT');
    assert.ok(await agent.ended(), 'the agent ended with Wing');
  }
});

test("a program an agent left in the game's folder ends with its turn, and the folder can be moved", async t => {
  const root = tempDir(t, 'linger-folder');
  const game = path.join(root, 'game');
  fs.mkdirSync(game);
  const beat = path.join(root, 'program.beat');
  // On Windows the program starts without the agent's console; elsewhere it stays in the agent's group.
  const bin = agentAt(t, 'lingering-agent.mjs', {
    LINGER_HOLD: 'folder',
    LINGER_DETACHED: windows ? '1' : '0',
    LINGER_BEAT: beat
  });
  const program = beating(t, beat);
  const answer = await tryRunLocalAgentCli(bin, 'codex', 'build the bay', game, { write: true });
  assert.equal(answer.ok, true, answer.error);
  assert.ok(await program.ended(), 'the program ended with the turn');
  // A program working in a folder keeps it from being moved on Windows; its process may take a moment to let go.
  const moved = path.join(root, 'moved');
  assert.ok(
    await eventually(() => {
      try {
        fs.renameSync(game, moved);
        return true;
      } catch {
        return false;
      }
    }, 3000),
    'the folder was moved'
  );
});

/**
 * A PowerShell that raises the box Windows shows for a program that crashed, with its OK button, and prints the answer
 * (`response=6` for OK). Its error mode is cleared first, as a program in Codex's unelevated sandbox has it: a box
 * there showed on the creator's desktop although the job tells Windows to end a crashed program without one.
 */
const RAISE_ERROR_BOX = `Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WingErrorBox {
    [DllImport("kernel32.dll")] static extern uint SetErrorMode(uint mode);
    [DllImport("ntdll.dll")] static extern int NtRaiseHardError(uint status, uint count, uint mask, IntPtr parameters, uint options, out uint response);
    public static string Raise() {
        SetErrorMode(0);
        uint response;
        NtRaiseHardError(0x80000003, 0, 0, IntPtr.Zero, 1, out response);
        return "response=" + response;
    }
}
"@
[WingErrorBox]::Raise()`;

test("the error box of a program in the agent's job is answered, and the program goes on to its end", {
  skip: !windows && 'Windows shows such a box for a program that crashed'
}, async () => {
  const helper = await agentJobHelper();
  const powershell = path.join(
    process.env.SystemRoot || 'C:\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  );
  const encoded = Buffer.from(RAISE_ERROR_BOX, 'utf16le').toString('base64');
  const child = spawn(helper, [powershell, '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true
  });
  let said = '';
  child.stdout.on('data', chunk => (said += chunk));
  const ended = await new Promise(resolve => {
    const timer = setTimeout(() => resolve(false), 20_000);
    child.on('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
  if (!ended) child.kill();
  assert.ok(ended, 'the program waited on its error box');
  // OK pressed (6); where Windows shows no box, as without a desktop, the call returns at once (0).
  assert.match(said, /response=(6|0)\b/);
});

test('Windows .cmd CLI shim inside a directory with spaces executes cleanly with spaced arguments', {
  skip: !windows && 'Windows cmd.exe quoting check'
}, async t => {
  await agentJobHelper();
  const root = tempDir(t, 'space-cli');
  const spacedBinDir = path.join(root, 'Alice Smith Tools');
  const spacedWorkDir = path.join(root, 'My Spaced Project');
  fs.mkdirSync(spacedBinDir, { recursive: true });
  fs.mkdirSync(spacedWorkDir, { recursive: true });
  const fixtureScript = path.join(wingDir, 'tests', 'fixtures', 'lingering-agent.mjs');
  const cmdShim = path.join(spacedBinDir, 'codex.cmd');
  fs.writeFileSync(cmdShim, `@"${process.execPath}" "${fixtureScript}" %*\r\n`, 'utf8');
  const out = await tryRunLocalAgentCli(cmdShim, 'codex', 'verify space path', spacedWorkDir, { write: true });
  assert.equal(out.ok, true, out.error);
  assert.equal(out.text, '写好了：verify space path');
});
