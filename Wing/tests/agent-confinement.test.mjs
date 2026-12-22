// SPDX-License-Identifier: Apache-2.0
// What a Claude Code session Wing starts may read, write and run (server/local-agents.mjs). A session that may read or
// change files is given the file tools it needs and nothing that runs commands or fetches pages, and no tool is
// pre-approved by its bare name. Its file tools refuse every path outside its folder and the folders Wing names; it
// runs no hook, connects no server and takes no settings from the folder it works in; Wing's own key and settings
// files, and every copy Wing keeps beside one, are denied by one pattern. Every such session names its permission mode, a writing one `acceptEdits` and a reading one
// `dontAsk`, and the settings Wing passes, which rank above the creator's user settings, name the same mode and turn
// bypass mode off, so a `defaultMode` in the creator's settings cannot start one in another mode. Wing reads the version
// of the creator's Claude Code first and starts no such session on a release older than the first that has these
// limits. A session that answers in text only is unchanged. A writing session of a build that has Wing's preview bench
// (server/model-look.mjs) may call one tool of one server of Wing's own, and nothing else changes. Each command line is asserted whole, as a stand-in agent
// received it; no real Claude Code is started.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readJsonChecked, updateJsonDurable, writeJsonDurable } from '../server/durable-file.mjs';
import { CLAUDE_CODE_MIN_VERSION, claudeAbsoluteRule, tryRunLocalAgentCli } from '../server/local-agents.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const windows = process.platform === 'win32';
// The fake agent answers a review at once, whatever its command line says.
const REVIEW = 'You are the lead designer and the QA lead of this game. Play the build and list its issues.';
const WRITE_INSTRUCTION =
  'Read the full task from stdin, then do it in the current folder: read and write its files. Answer in one line.';
const READ_INSTRUCTION = 'Read the full specification from stdin and output ONLY the requested JSON code block.';
const STREAM = ['--output-format', 'stream-json', '--verbose', '--include-partial-messages'];

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return dir;
}

/** A stand-in Claude Code at a path of its own that says it is `version` and records each call. */
function claudeAt(t, version = '2.1.347') {
  const dir = tempDir(t, 'claude-bin');
  const script = path.join(wingDir, 'tests', 'fixtures', 'fake-agent.mjs');
  const log = path.join(dir, 'log.jsonl');
  const versions = path.join(dir, 'versions.log');
  const env = { FAKE_AGENT_LOG: log, FAKE_AGENT_VERSION: version, FAKE_AGENT_VERSION_LOG: versions };
  let bin;
  if (windows) {
    bin = path.join(dir, 'claude.cmd');
    const sets = Object.entries(env).map(([key, value]) => `@set "${key}=${value}"\r\n`);
    fs.writeFileSync(bin, `${sets.join('')}@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    bin = path.join(dir, 'claude');
    const exports = Object.entries(env).map(([key, value]) => `${key}='${value}'`);
    fs.writeFileSync(bin, `#!/bin/sh\nexport ${exports.join(' ')}\nexec "${process.execPath}" "${script}" "$@"\n`, {
      mode: 0o755
    });
  }
  const lines = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
  return {
    bin,
    calls: () => lines(log).map(line => JSON.parse(line)),
    versionReads: () => lines(versions).length
  };
}

/** A home of Wing's own for the test, whose key and settings files the session is denied. */
function wingHome(t) {
  const home = tempDir(t, 'confined-home');
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
  });
  return home;
}

/** A path in the POSIX form Claude Code matches rules against: `C:\Users\a` is `/c/Users/a`. */
const posixOf = file =>
  windows ? file.replace(/^([A-Za-z]):\\/, (_, drive) => `/${drive.toLowerCase()}/`).replaceAll('\\', '/') : file;

/** Claude Code's rule for an absolute path, written out: `//`, then the path in POSIX form, then `pattern` if any. */
function absolute(tool, file, pattern) {
  return `${tool}(/${posixOf(file)}${pattern ? `/${pattern}` : ''})`;
}

/**
 * The settings Wing passes to a session in permission mode `mode` for a Wing whose home is `home`, under its path as
 * given and as it resolves.
 */
function limitsFor(home, mode) {
  const homes = [...new Set([home, fs.realpathSync.native(home)])];
  return {
    disableAllHooks: true,
    permissions: {
      defaultMode: mode,
      disableBypassPermissionsMode: 'disable',
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
      deny: homes.flatMap(dir => ['Read', 'Edit'].map(tool => absolute(tool, dir, '*.json*')))
    }
  };
}

/** A command line with its `--settings` value read as JSON and put aside, so the rest can be compared whole. */
function apart(args) {
  const at = args.indexOf('--settings');
  assert.ok(at > 0, `no --settings in ${JSON.stringify(args)}`);
  return { args: args.with(at + 1, '<settings>'), settings: JSON.parse(args[at + 1]) };
}

/** Claude Code's names of the file tools, which a bare allow rule would grant on every path. */
const BARE_TOOLS = ['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep', 'LS', 'Bash', 'WebFetch'];

test('a Claude Code session that writes has the file tools of its folder and of the folders Wing names, and no more', async t => {
  const home = wingHome(t);
  const claude = claudeAt(t);
  const dir = tempDir(t, 'confined-studio');
  const pictures = tempDir(t, 'confined-pictures');
  const outside = path.join(pictures, 'style.png');
  const inside = path.join(dir, 'assets-style.png');
  fs.writeFileSync(outside, 'picture');
  fs.writeFileSync(inside, 'picture');
  const answer = await tryRunLocalAgentCli(claude.bin, 'claude', REVIEW, dir, {
    write: true,
    images: [outside, inside]
  });
  assert.equal(answer.ok, true, answer.error);
  const [call] = claude.calls();
  const { args, settings } = apart(call.args);
  assert.deepEqual(args, [
    '-p',
    WRITE_INSTRUCTION,
    ...STREAM,
    '--permission-mode',
    'acceptEdits',
    '--tools',
    'Read,Write,Edit,Glob,Grep,TodoWrite',
    '--setting-sources',
    'user',
    '--strict-mcp-config',
    '--settings',
    '<settings>',
    // Only the folder of the picture outside its own is added; the session may read and change it.
    '--add-dir',
    pictures
  ]);
  assert.deepEqual(settings, limitsFor(home, 'acceptEdits'));
  // No tool is approved by its bare name: such a rule reaches every path the creator's account can.
  assert.ok(!call.args.includes('--allowedTools') && !call.args.includes('--allowed-tools'));
  for (const tool of BARE_TOOLS) assert.ok(!call.args.includes(tool), tool);
  assert.equal(fs.realpathSync.native(call.cwd), fs.realpathSync.native(dir));
});

test('a continued session is held by the same limits, with the model and effort of its phase', async t => {
  const home = wingHome(t);
  const claude = claudeAt(t);
  const dir = tempDir(t, 'confined-resume');
  const answer = await tryRunLocalAgentCli(claude.bin, 'claude', REVIEW, dir, {
    write: true,
    resume: 'session-studio-1',
    model: 'opus',
    effort: 'high'
  });
  assert.equal(answer.ok, true, answer.error);
  const { args, settings } = apart(claude.calls()[0].args);
  assert.deepEqual(args, [
    '-p',
    WRITE_INSTRUCTION,
    ...STREAM,
    '--permission-mode',
    'acceptEdits',
    '--tools',
    'Read,Write,Edit,Glob,Grep,TodoWrite',
    '--setting-sources',
    'user',
    '--strict-mcp-config',
    '--settings',
    '<settings>',
    '--resume',
    'session-studio-1',
    '--model',
    'opus',
    '--effort',
    'high'
  ]);
  assert.deepEqual(settings, limitsFor(home, 'acceptEdits'));
});

test('a session lent the preview bench has one more tool, of one server of Wing itself, and nothing else changes', async t => {
  const home = wingHome(t);
  const claude = claudeAt(t);
  // Characters that end or join commands in cmd.exe, which the argument goes through twice on Windows.
  const dir = path.join(tempDir(t, 'confined-look'), 'a & b (100%) ^ 狐狸');
  fs.mkdirSync(dir);
  for (const options of [
    { write: true, look: true },
    { write: true },
    { write: false, look: true },
    { write: false }
  ]) {
    const answer = await tryRunLocalAgentCli(claude.bin, 'claude', REVIEW, dir, options);
    assert.equal(answer.ok, true, answer.error);
  }
  const [lent, plain, reviewLent, reviewPlain] = claude.calls().map(call => call.args);
  const at = lent.indexOf('--mcp-config');
  const { args, settings } = apart(lent);
  assert.deepEqual(args.with(at + 1, '<servers>'), [
    '-p',
    WRITE_INSTRUCTION,
    ...STREAM,
    '--permission-mode',
    'acceptEdits',
    '--tools',
    'Read,Write,Edit,Glob,Grep,TodoWrite',
    '--setting-sources',
    'user',
    // Still no server of the creator's settings or of the folder: only the one named here.
    '--strict-mcp-config',
    '--mcp-config',
    '<servers>',
    '--settings',
    '<settings>'
  ]);
  // The server is a file of Wing's own folder, which the session cannot write to, started on the game's folder.
  assert.deepEqual(JSON.parse(lent[at + 1]), {
    mcpServers: {
      wing: {
        type: 'stdio',
        command: process.execPath,
        args: [path.join(wingDir, 'server', 'model-look-mcp.mjs'), dir],
        env: { ELECTRON_RUN_AS_NODE: '1' }
      }
    }
  });
  // Exactly the one tool is approved; every limit of a session without the bench stands.
  const limits = limitsFor(home, 'acceptEdits');
  assert.deepEqual(settings, {
    ...limits,
    permissions: { ...limits.permissions, allow: ['mcp__wing__look_at_model'] }
  });
  // Without the two arguments and the rule, the command line is byte for byte that of a session without the bench.
  const { allow, ...others } = settings.permissions;
  assert.deepEqual(allow, ['mcp__wing__look_at_model']);
  const without = lent.toSpliced(at, 2);
  without[without.indexOf('--settings') + 1] = JSON.stringify({ ...settings, permissions: others });
  assert.deepEqual(without, plain);
  assert.deepEqual(apart(plain).settings, limits);
  // A session that only reads is never lent it.
  assert.deepEqual(reviewLent, reviewPlain);
});

test('a Claude Code session that only reads has the same read limit and no tool that writes, runs or fetches', async t => {
  const home = wingHome(t);
  const claude = claudeAt(t);
  const dir = tempDir(t, 'confined-review');
  const answer = await tryRunLocalAgentCli(claude.bin, 'claude', REVIEW, dir, { write: false });
  assert.equal(answer.ok, true, answer.error);
  const [call] = claude.calls();
  const { args, settings } = apart(call.args);
  assert.deepEqual(args, [
    '-p',
    READ_INSTRUCTION,
    ...STREAM,
    // Anything that would ask is refused: nobody is there to answer.
    '--permission-mode',
    'dontAsk',
    '--tools',
    'Read,Glob,Grep,TodoWrite',
    '--setting-sources',
    'user',
    '--strict-mcp-config',
    '--settings',
    '<settings>'
  ]);
  assert.deepEqual(settings, limitsFor(home, 'dontAsk'));
  for (const tool of BARE_TOOLS) assert.ok(!call.args.includes(tool), tool);
});

test("each session with file tools names its mode once; Wing's settings name the same mode and turn bypass mode off", async t => {
  wingHome(t);
  const claude = claudeAt(t);
  const dir = tempDir(t, 'confined-mode');
  // The creator's user settings, which these sessions load, may set `defaultMode` to `bypassPermissions`. The flag
  // decides the mode of the session, and the settings Wing passes rank above the user's and keep bypass mode off.
  const sessions = [
    [{ write: true }, 'acceptEdits'],
    [{ write: true, resume: 'session-studio-2', model: 'opus', effort: 'xhigh' }, 'acceptEdits'],
    [{ write: false }, 'dontAsk'],
    [{ write: false, model: 'sonnet', effort: 'low' }, 'dontAsk']
  ];
  for (const [options] of sessions) {
    const answer = await tryRunLocalAgentCli(claude.bin, 'claude', REVIEW, dir, options);
    assert.equal(answer.ok, true, answer.error);
  }
  const calls = claude.calls();
  assert.equal(calls.length, sessions.length);
  for (const [at, { args }] of calls.entries()) {
    const mode = sessions[at][1];
    const named = args.flatMap((arg, index) => (arg === '--permission-mode' ? [args[index + 1]] : []));
    assert.deepEqual(named, [mode], JSON.stringify(args));
    const { permissions } = apart(args).settings;
    assert.equal(permissions.defaultMode, mode);
    assert.equal(permissions.disableBypassPermissionsMode, 'disable');
    for (const flag of ['--dangerously-skip-permissions', '--allow-dangerously-skip-permissions'])
      assert.ok(!args.includes(flag), flag);
  }
});

test('a session that answers in text only is unchanged, and Wing does not ask its version', async t => {
  wingHome(t);
  const claude = claudeAt(t, '2.0.0');
  const dir = tempDir(t, 'confined-text');
  const answer = await tryRunLocalAgentCli(claude.bin, 'claude', REVIEW, dir, { textOnly: true });
  assert.equal(answer.ok, true, answer.error);
  assert.deepEqual(claude.calls()[0].args, [
    '-p',
    READ_INSTRUCTION,
    ...STREAM,
    '--tools',
    '',
    '--strict-mcp-config',
    '--permission-mode',
    'dontAsk',
    '--no-session-persistence'
  ]);
  assert.equal(claude.versionReads(), 0);
});

test('an older Claude Code, or one whose version cannot be read, starts no session that reads or writes files', async t => {
  wingHome(t);
  const dir = tempDir(t, 'confined-old');
  assert.equal(CLAUDE_CODE_MIN_VERSION, '2.1.314');
  // 2.1.99 is compared by its numbers: as text it would sort after 2.1.314.
  for (const version of ['2.1.313', '2.1.99', '2.0.400', '1.9.999']) {
    const old = claudeAt(t, version);
    for (const write of [true, false]) {
      const refused = await tryRunLocalAgentCli(old.bin, 'claude', REVIEW, dir, { write });
      assert.equal(refused.ok, false);
      assert.ok(refused.error.includes(version), refused.error);
      assert.ok(refused.error.includes('2.1.314'), refused.error);
      assert.match(refused.error, /更新 Claude Code/);
    }
    assert.deepEqual(old.calls(), [], `${version} started no session`);
  }
  const unknown = claudeAt(t, 'unknown');
  const refused = await tryRunLocalAgentCli(unknown.bin, 'claude', REVIEW, dir, { write: true });
  assert.equal(refused.ok, false);
  assert.ok(refused.error.includes('2.1.314'), refused.error);
  assert.match(refused.error, /版本/);
  assert.deepEqual(unknown.calls(), []);
  // A text answer needs no file tools: an old release still gives one.
  const text = await tryRunLocalAgentCli(claudeAt(t, '2.1.0').bin, 'claude', REVIEW, dir, { textOnly: true });
  assert.equal(text.ok, true, text.error);
});

test('the first release with the limits, and every later one, is started; its version is read once', async t => {
  wingHome(t);
  const dir = tempDir(t, 'confined-new');
  for (const version of ['2.1.314', '2.1.1000', '2.2.0', '3.0.0']) {
    const claude = claudeAt(t, version);
    for (const write of [true, false, true]) {
      const answer = await tryRunLocalAgentCli(claude.bin, 'claude', REVIEW, dir, { write });
      assert.equal(answer.ok, true, `${version}: ${answer.error}`);
    }
    assert.equal(claude.calls().length, 3);
    assert.equal(claude.versionReads(), 1, version);
  }
});

test("Wing's files are denied by their absolute paths, in POSIX form on Windows; a path a rule cannot hold is left out", () => {
  assert.equal(
    claudeAbsoluteRule('Read', 'C:\\Users\\张三\\.egret-wing\\providers.local.json', 'win32'),
    'Read(//c/Users/张三/.egret-wing/providers.local.json)'
  );
  assert.equal(
    claudeAbsoluteRule('Edit', 'D:\\Wing Home\\workspace.json', 'win32'),
    'Edit(//d/Wing Home/workspace.json)'
  );
  assert.equal(
    claudeAbsoluteRule('Read', '/home/ana/.egret-wing/providers.local.json', 'linux'),
    'Read(//home/ana/.egret-wing/providers.local.json)'
  );
  // A pattern after a folder names the files in it whose names match; it holds no other folder.
  assert.equal(
    claudeAbsoluteRule('Read', 'C:\\Users\\张三\\.egret-wing', 'win32', '*.json*'),
    'Read(//c/Users/张三/.egret-wing/*.json*)'
  );
  assert.equal(
    claudeAbsoluteRule('Edit', '/home/ana/.egret-wing', 'linux', '*.json*'),
    'Edit(//home/ana/.egret-wing/*.json*)'
  );
  for (const pattern of ['projects/*.json', '**', '*', '**.json', '!*.json', '[ab].json', '*.json?', 'a b.json'])
    assert.equal(claudeAbsoluteRule('Read', '/home/ana/.egret-wing', 'linux', pattern), null, pattern);
  // Characters that the rules read as patterns, or that the Windows shell reads as its own, and paths that are not
  // plain absolute ones.
  for (const [file, platform] of [
    ['C:\\Users\\A&B\\.egret-wing\\providers.local.json', 'win32'],
    ['C:\\Users\\a%PATH%b\\workspace.json', 'win32'],
    ['\\\\server\\share\\providers.local.json', 'win32'],
    ['/home/a(b)/providers.local.json', 'linux'],
    ['/home/*/providers.local.json', 'linux'],
    ['/home/[ab]/workspace.json', 'darwin'],
    ['/home/!a/workspace.json', 'darwin'],
    ['relative/providers.local.json', 'linux']
  ])
    assert.equal(claudeAbsoluteRule('Read', file, platform), null, file);
});

/**
 * Whether the deny rules hold `tool` off the absolute path `file`, as Claude Code matches its `//` rules: in gitignore
 * syntax, where `*` matches within one name and a pattern that matches a folder also matches the files under it.
 */
function denied(deny, tool, file) {
  const target = posixOf(file);
  return deny.some(rule => {
    const match = /^(\w+)\(\/(\/.*)\)$/.exec(rule);
    if (!match || match[1] !== tool) return false;
    const pattern = match[2]
      .split('*')
      .map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('[^/]*');
    return new RegExp(`^${pattern}(?:/.*)?$`, 'u').test(target);
  });
}

test("every file of Wing's home that may hold a key or a setting is denied, with every copy kept beside one", async t => {
  const home = wingHome(t);
  // The files Wing keeps there, and those the durable helper leaves beside them: a backup, a copy kept aside because
  // it could not be read, the temporary file of a write a crash cut short, and the lock of a change.
  const keys = path.join(home, 'providers.local.json');
  writeJsonDurable(keys, { providers: { image: { apiKey: 'sk-test-0' } } }, { keepPrevious: false });
  fs.writeFileSync(keys, '{"providers": {"image": {"apiKey": "sk-te');
  readJsonChecked(keys, { fallback: {} });
  writeJsonDurable(keys, { providers: { image: { apiKey: 'sk-test-1' } } }, { keepPrevious: false });
  fs.writeFileSync(path.join(home, '.providers.local.json.0b9c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d.tmp'), '{"providers"');
  for (const step of [1, 2]) {
    updateJsonDurable(path.join(home, 'workspace.json'), { fallback: {} }, value => {
      value.step = step;
    });
  }
  writeJsonDurable(path.join(home, 'taste-profile.json'), { likes: [] });
  const game = path.join(home, 'projects', 'tide-game');
  fs.mkdirSync(path.join(game, '.wing', 'studio'), { recursive: true });
  fs.writeFileSync(path.join(game, 'wing.project.json'), '{}');
  fs.writeFileSync(path.join(game, '.wing', 'studio', 'notes.json'), '{}');

  const claude = claudeAt(t);
  const answer = await tryRunLocalAgentCli(claude.bin, 'claude', REVIEW, game, { write: true });
  assert.equal(answer.ok, true, answer.error);
  const { deny } = apart(claude.calls()[0].args).settings.permissions;
  const files = fs.readdirSync(home).filter(name => fs.statSync(path.join(home, name)).isFile());
  assert.deepEqual(
    files
      .map(name => name.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, '<uuid>').replace(/corrupt-.*$/, 'corrupt-<time>'))
      .sort(),
    [
      '.providers.local.json.<uuid>.tmp',
      '.workspace.json.lock',
      'providers.local.json',
      'providers.local.json.corrupt-<time>',
      'taste-profile.json',
      'workspace.json',
      'workspace.json.bak'
    ]
  );
  for (const dir of new Set([home, fs.realpathSync.native(home)])) {
    for (const name of files) {
      for (const tool of ['Read', 'Edit']) assert.ok(denied(deny, tool, path.join(dir, name)), `${tool} ${name}`);
    }
    // The home itself, its folders and the games in them stay open to a session that works there.
    for (const open of [dir, path.join(dir, 'projects'), path.join(dir, 'projects', 'tide-game', 'wing.project.json')])
      for (const tool of ['Read', 'Edit']) assert.equal(denied(deny, tool, open), false, `${tool} ${open}`);
    assert.equal(denied(deny, 'Read', path.join(dir, 'projects', 'tide-game', '.wing', 'studio', 'notes.json')), false);
  }
});
