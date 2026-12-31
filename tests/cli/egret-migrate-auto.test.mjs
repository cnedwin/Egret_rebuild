// SPDX-License-Identifier: Apache-2.0
// `egret-migrate auto` without a browser, an engine or a real agent: how the work is divided, what a piece has to pass,
// how several pieces become one game, what happens to one that nobody finishes, and what the page lets through. The
// agent is a function here, and the comparison of both games answers what the test wants it to.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { causeOf, createFlow, findAgents, readEvent, takeTurn } from '../../tools/egret-migrate/auto/agents.mjs';
import { checkPiece, notOwn, writePart } from '../../tools/egret-migrate/auto/gates.mjs';
import { beginVersions, keep, openFolder, takeOver } from '../../tools/egret-migrate/auto/git.mjs';
import { handOver } from '../../tools/egret-migrate/auto/handover.mjs';
import {
  afresh,
  isPiece,
  lateWays,
  mindsShaders,
  takeUp,
  signsOf,
  troublesOf,
  workThrough,
  writeParts
} from '../../tools/egret-migrate/auto/jobs.mjs';
import { doAct } from '../../tools/egret-migrate/auto/acts.mjs';
import { inLayers, planWork } from '../../tools/egret-migrate/auto/plan.mjs';
import { jsonIn, linesOf } from '../../tools/egret-migrate/auto/prompts.mjs';
import { autoMigrate, optionsNow, thatEnd, waysToSeeAll } from '../../tools/egret-migrate/auto/run.mjs';
import { serveRun } from '../../tools/egret-migrate/auto/server.mjs';
import { openState } from '../../tools/egret-migrate/auto/state.mjs';
import { findTools, gatherTools, secondsLeft, troubleOf } from '../../tools/egret-migrate/auto/tools.mjs';
import { createTurns } from '../../tools/egret-migrate/auto/turns.mjs';
import { aboutIn, copyWays, nameWays, pressedIn, tapsIn, waysIn } from '../../tools/egret-migrate/auto/ways.mjs';
import { isNews, nameOfJob, nameOfWay, wordsOf } from '../../tools/egret-migrate/auto/words.mjs';
import { TARGET_ENGINE_VERSION } from '../../tools/egret-migrate/compat/versions.mjs';
import { rm } from '../../tools/egret-migrate/files.mjs';
import { ORIGINS } from '../../tools/egret-migrate/origins/index.mjs';
import { exportsOf, playConfined } from '../../tools/egret-migrate/rewrite/confined.mjs';
import { nameOnStage, stepsOf } from '../../tools/egret-migrate/rewrite/explore.mjs';
import { createLive, framesIn } from '../../tools/egret-migrate/rewrite/live.mjs';

function folder(t, files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-auto-')));
  // Git may still tidy up in there.
  t.after(() => rm(dir));
  put(dir, files);
  return dir;
}
function put(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
}
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');

/** One file of the old game as `design/plan.json` lists it. */
const file = (
  name,
  { kinds = ['code'], lines = 50, things = 4, uses = [], bases = [], skins = [], steps = [] } = {}
) => ({
  ...{ source: `src/${name}.ts`, original: `design/original/src/${name}.ts`, place: `src/${name}.ts` },
  ...{ kinds, classes: [path.basename(name)], units: [`src/${name}.ts`], lines, things },
  ...{ uses: uses.map(one => `src/${one}.ts`), extends: bases.map(one => `src/${one}.ts`) },
  ...{ skins: skins.map(one => `src/skins/${one}.ts`), steps }
});
const GAME = {
  files: [
    file('Main', { kinds: ['entry'], uses: ['core/Panels', 'home/Home'] }),
    file('core/Panels', { uses: ['core/BasePanel', 'core/Toast'] }),
    file('core/Toast', { kinds: ['view'], skins: ['Toast'], lines: 20 }),
    file('core/BasePanel', { kinds: ['view'], uses: ['core/Panels'] }),
    file('core/Save', { things: 10 }),
    file('home/Home', {
      kinds: ['view'],
      uses: ['core/Save', 'home/Boat', 'shop/Shop'],
      skins: ['Home'],
      steps: ['01']
    }),
    file('home/Boat', { kinds: ['view'] }),
    file('shop/Shop', {
      ...{ kinds: ['view'], uses: ['core/BasePanel', 'shop/Row', 'home/Home'], bases: ['core/BasePanel'] },
      ...{ skins: ['Shop'], steps: ['01', '02'] }
    }),
    file('shop/Row', { kinds: ['row'], uses: ['core/Save'], skins: ['Row'] }),
    file('Adapter', { kinds: ['adapter'] })
  ]
};

test('the common layer comes first, and each screen takes along what only it uses', () => {
  const work = planWork(GAME),
    [common, ...features] = work;
  assert.equal(common.kind, 'common');
  // The toast shows up everywhere, so it belongs to those who show it.
  assert.deepEqual(common.files.toSorted(), [
    ...['src/Main.ts', 'src/core/BasePanel.ts', 'src/core/Panels.ts', 'src/core/Save.ts', 'src/core/Toast.ts']
  ]);
  assert.deepEqual(common.skins, ['src/skins/Toast.ts']);
  assert.deepEqual(features.map(one => [one.id, one.files.toSorted(), one.needs, one.opens]).toSorted(), [
    ['home', ['src/home/Boat.ts', 'src/home/Home.ts'], ['common'], ['shop']],
    ['shop', ['src/shop/Row.ts', 'src/shop/Shop.ts'], ['common'], ['home']]
  ]);
  assert.deepEqual(features.find(one => one.id === 'shop').steps, ['01', '02']);
  // Every file but the adapter has exactly one place.
  assert.equal(new Set(work.flatMap(one => one.files)).size, 9);
  assert.equal(work.flatMap(one => one.files).length, 9);
});

test('a large game is divided further, and no piece waits for a later one', () => {
  const files = [file('Main', { kinds: ['entry'] })];
  for (let n = 0; n < 40; n++)
    files.push(file(`core/C${n}`, { lines: 200, uses: [`core/C${(n * 7) % 40}`, `core/C${Math.max(0, n - 1)}`] }));
  for (let n = 0; n < 30; n++)
    files.push(
      file(`ui/V${n}`, { kinds: ['view'], skins: [`V${n}`], lines: 300, uses: [`core/C${n}`, `core/C${39 - n}`] })
    );
  const work = planWork({ files }),
    before = new Set();
  assert.equal(work.flatMap(one => one.files).length, files.length);
  for (const one of work) {
    assert.ok(one.lines <= 900 || one.files.length === 1 || one.kind === 'common', `${one.id} has ${one.lines} lines`);
    for (const need of one.needs) assert.ok(before.has(need), `${one.id} waits for ${need}`);
    before.add(one.id);
  }
  assert.ok(work.filter(one => one.kind === 'feature').length >= 10);
});

test('another window is looked at along the fewest ways that show everything', () => {
  const does = (...by) => [{ by }, { by: [] }, {}],
    ledger = {
      skins: [
        { file: 'Shop.exml', seen: ['01-start: shop', '02-shop: shop'] },
        { file: 'Quest.exml', seen: ['03-quest: quest-panel'] },
        { file: 'Never.exml', seen: [] }
      ],
      units: [
        { id: 'Home.ts', does: does('01-start', '02-shop', '03-quest') },
        { id: 'Lost.ts', does: does('x-lost') }
      ]
    },
    ways = ['01-start', '02-shop', '03-quest', 'x-lost'];
  assert.deepEqual(waysToSeeAll(ways, ledger), ['01-start', '03-quest', 'x-lost']);
  // Of two that show the same, the shorter one.
  assert.deepEqual(
    waysToSeeAll(ways, ledger, way => (way === '01-start' ? 900 : 300)),
    ['02-shop', '03-quest', 'x-lost']
  );
  assert.deepEqual(waysToSeeAll([], ledger), []);
});

test('files that use each other in a circle stay together', () => {
  const uses = { a: ['b'], b: ['c'], c: ['a', 'd'], d: [], e: ['a'] };
  assert.deepEqual(
    inLayers(['e', 'a', 'b', 'c', 'd'], one => uses[one]),
    [['d'], ['a', 'b', 'c'], ['e']]
  );
});

test('what an agent says is read alike from both of them', () => {
  const claude = [
    { type: 'system', subtype: 'init', session_id: 's1' },
    {
      ...{ type: 'assistant', session_id: 's1' },
      message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/work/src/a.ts' } }] }
    },
    {
      ...{ type: 'result', session_id: 's1', result: 'Done', total_cost_usd: 0.5 },
      usage: { input_tokens: 10, cache_creation_input_tokens: 5, cache_read_input_tokens: 70, output_tokens: 3 }
    }
  ].map(event => readEvent('claude', event, '/work'));
  assert.equal(claude[0].session, 's1');
  assert.deepEqual([claude[1].act, claude[1].what], ['writes', 'src/a.ts']);
  assert.deepEqual([claude[2].answer, claude[2].usage], ['Done', { input: 15, cached: 70, output: 3, dollars: 0.5 }]);
  const codex = [
    { type: 'thread.started', thread_id: 't1' },
    { type: 'item.completed', item: { type: 'file_change', changes: [{ path: '/work/src/b.ts' }] } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'Done' } },
    { type: 'turn.completed', usage: { input_tokens: 90, cached_input_tokens: 80, output_tokens: 4 } }
  ].map(event => readEvent('codex', event, '/work'));
  assert.equal(codex[0].session, 't1');
  assert.deepEqual([codex[1].act, codex[1].what], ['writes', 'src/b.ts']);
  assert.equal(codex[2].answer, 'Done');
  assert.deepEqual(codex[3].usage, { input: 10, cached: 80, output: 4 });
  const typed = command => {
    const { act, what } = readEvent('codex', { type: 'item.started', item: { type: 'command_execution', command } });
    return `${act} ${what}`;
  };
  for (const [told, seen] of [
    [`/bin/zsh -lc 'pwd -P; git status'`, 'runs pwd -P; git status'],
    // It reads and looks for files with the commands of a shell, and people hear what for.
    [`/bin/bash -lc "sed -n '1,9p' src/a.ts"`, 'reads src/a.ts'],
    [`/bin/bash -lc 'cd src && nl -ba "b.ts" | head -40'`, 'reads b.ts'],
    [`/bin/zsh -lc 'rg -n "class Foo" src'`, 'searches '],
    [`bash -c 'echo '\\''hi'\\'''`, "runs echo 'hi'"],
    [`/bin/zsh -lc ls`, 'searches '],
    [`"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'Get-Content src/a.ts'`, 'reads src/a.ts'],
    [`git push -c core.x=1`, 'runs git push -c core.x=1'],
    // A program of the owner may stand between, and start a shell of its own.
    [`/bin/zsh -lc "~/tools/quiet zsh -c 'rg -n '\\''Date.now'\\'' src'"`, 'searches '],
    [`~/tools/quiet bash -c 'npm test'`, 'runs npm test'],
    [undefined, 'runs ']
  ])
    assert.equal(typed(told), seen);
  const seeks = pattern =>
    readEvent('claude', {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Glob', input: { pattern } }] }
    }).what;
  assert.deepEqual(['**/docs/**/skin-ui.md', 'src/**/*.ts', 'class\\s+Foo'].map(seeks), ['skin-ui.md', '', '']);
  assert.equal(causeOf('You have hit your usage limit'), 'quota');
  assert.equal(causeOf("Claude Code isn't signed in"), 'signed-out');
  assert.equal(causeOf('The type Foo has no member bar'), undefined);
});

test('while a large file is written, whoever watches hears how far it is', () => {
  const flow = createFlow('/work'),
    begins = content_block => flow({ type: 'content_block_start', content_block }),
    adds = partial_json => flow({ type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json } });
  assert.deepEqual(begins({ type: 'thinking' }), { act: 'thinks', what: '' });
  assert.equal(begins({ type: 'tool_use', name: 'Write' }), undefined);
  assert.equal(adds('{"file_path": "/work/src/Ho'), undefined);
  assert.deepEqual(adds('me.ts", "content": "// one\\n'), { act: 'writes', what: 'src/Home.ts', lines: 1 });
  assert.equal(adds('two\\nthree\\n'), undefined, 'not at every line');
  assert.deepEqual(adds('four\\nfive\\nsix\\n'), { act: 'writes', what: 'src/Home.ts', lines: 6 });
  begins({ type: 'tool_use', name: 'Read' });
  assert.equal(adds('{"file_path": "/work/src/a.ts"}'), undefined);
  assert.equal(flow({ type: 'message_stop' }), undefined);
});

test('what CodeBuddy says is read like Claude Code, but for what its turn took and why it failed', () => {
  const usage = (input, output) => ({ input_tokens: input, cache_read_input_tokens: 20, output_tokens: output }),
    ended = readEvent('codebuddy', {
      ...{ type: 'result', subtype: 'success', is_error: false, session_id: 'c1', result: 'Done' },
      // The first adds up the whole session, the second is this turn.
      ...{ usage: usage(900, 90), _meta: { 'codebuddy.ai/turnUsage': { total: { usage: usage(100, 10) } } } }
    }),
    failed = readEvent('codebuddy', {
      ...{ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: 'c1' },
      ...{ errors: ['14018: come back later'], errors_info: [{ code: 14018, category: 'quota' }] }
    });
  assert.deepEqual([ended.answer, ended.usage], ['Done', { input: 100, cached: 20, output: 10 }]);
  assert.deepEqual([failed.failure, failed.cause], ['14018: come back later', 'quota']);
});

test('an agent that is started here gets its task, and what it says comes back', {
  skip: process.platform === 'win32'
}, async t => {
  // A stand-in for Claude Code: a program that reads the task, writes a file and answers in its form.
  const dir = folder(t, {
    'claude': `#!${process.execPath}
let text = '';
process.stdin.on('data', part => (text += part)).on('end', () => {
  require('fs').writeFileSync('got.txt', text + '\\n' + process.argv.slice(2).join(' '));
  console.log(JSON.stringify({ type: 'system', session_id: 's9' }));
  if (text.includes('fail')) console.log(JSON.stringify({ type: 'result', is_error: true, result: 'You have hit your usage limit' }));
  else console.log(JSON.stringify({ type: 'result', result: 'QUESTION: Keep the bonus?', usage: { output_tokens: 2 } }));
});
`,
    'work/a.txt': ''
  });
  fs.chmodSync(path.join(dir, 'claude'), 0o755);
  const agent = { kind: 'claude', name: 'Claude Code', file: path.join(dir, 'claude') },
    work = path.join(dir, 'work'),
    answer = await takeTurn(agent, { folder: work, prompt: 'Write it', session: 's8' });
  assert.deepEqual([answer.text, answer.session, answer.failure], ['QUESTION: Keep the bonus?', 's9', undefined]);
  const got = read(work, 'got.txt');
  assert.match(got, /^Write it\n/);
  assert.match(got, /--resume s8/);
  assert.match(got, /blockWritesOutsideWorkingDirectories":true/);
  assert.doesNotMatch(got, /Bash/);
  const failed = await takeTurn(agent, { folder: work, prompt: 'fail', readOnly: true });
  assert.equal(failed.cause, 'quota');
  assert.doesNotMatch(read(work, 'got.txt'), /Write,Edit/);
});

/** Programs that stand in for the agents: each writes down how it was started, and answers as `says` has it. */
function programs(t, all) {
  const dir = folder(t, { 'work/a.txt': '' });
  for (const [name, says] of Object.entries(all)) {
    put(dir, {
      [name]: `#!${process.execPath}
const args = process.argv.slice(2), say = one => console.log(typeof one === 'string' ? one : JSON.stringify(one));
let text = '';
process.stdin.on('data', part => (text += part)).on('end', () => {
  require('fs').appendFileSync(${JSON.stringify(path.join(dir, 'started.txt'))}, JSON.stringify({ name: '${name}', args, text, env: Object.keys(process.env) }) + '\\n');
  (${says})({ args, text, say });
});
`
    });
    fs.chmodSync(path.join(dir, name), 0o755);
  }
  const started = () => read(dir, 'started.txt').trim().split('\n').map(JSON.parse);
  return { dir, work: path.join(dir, 'work'), started };
}
/** Sets variables of the environment for one test. */
function within(t, values) {
  for (const [name, value] of Object.entries(values)) {
    const before = process.env[name];
    t.after(() => (before === undefined ? delete process.env[name] : (process.env[name] = before)));
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

test('the agents of this computer are found as they are, with who can work and what helps the others', {
  skip: process.platform === 'win32'
}, async t => {
  const version = number => `if (args[0] === '--version') return say('${number}');`,
    { dir, started } = programs(t, {
      claude: `({ args, say }) => { ${version('2.1.358 (Claude Code)')} say('{ "loggedIn": false }'); process.exitCode = 1; }`,
      codex: `({ args, say }) => {
        ${version('codex-cli 0.180.0')}
        if (args[0] === 'features') return ['apps stable true', 'hooks stable false', 'plugins stable true'].forEach(say);
        if (args.includes('mcp')) return say([{ name: 'mail', enabled: true }, { name: 'files', enabled: true }]);
        say('Logged in using ChatGPT');
      }`,
      codebuddy: `({ args, say }) => { ${version('2.192.0')} say('yes'); }`
    });
  within(t, {
    ...{ PATH: `${dir}${path.delimiter}${process.env.PATH}`, EGRET_MIGRATE_CLAUDE: undefined },
    ...{ EGRET_MIGRATE_CODEX: undefined, EGRET_MIGRATE_CODEBUDDY: undefined }
  });
  const { found, missing } = await findAgents({ models: { workbuddy: 'hunyuan' } });
  assert.deepEqual(missing, []);
  assert.deepEqual(
    found.map(({ name, version, signedOut, model }) => [name, version, signedOut, model]),
    [
      ['Claude Code', '2.1.358', true, undefined],
      ['Codex', '0.180.0', false, undefined],
      ['CodeBuddy', '2.192.0', false, 'hunyuan']
    ]
  );
  assert.equal(found[0].remedies['signed-out'], 'claude auth login');
  // What Codex has of its user would lead out of the folder: only what is there and on can be switched off.
  assert.deepEqual(found[1].without, [
    ...['--disable', 'apps', '--disable', 'plugins'],
    ...['-c', 'mcp_servers.mail.enabled=false', '-c', 'mcp_servers.files.enabled=false']
  ]);
  // Nobody types a path that is not in reach by its name alone.
  within(t, { EGRET_MIGRATE_CLAUDE: path.join(dir, 'claude'), PATH: '/usr/bin' });
  const [alone] = (await findAgents({ agents: ['claude'] })).found;
  assert.equal(alone.remedies['signed-out'], `"${path.join(dir, 'claude')}" auth login`);
  within(t, { EGRET_MIGRATE_CODEBUDDY: path.join(dir, 'codebuddy') });
  assert.equal((await findAgents({ agents: ['workbuddy'] })).found[0].kind, 'codebuddy');
  await assert.rejects(findAgents({ agents: ['gemini'] }), { code: 'AUTO_AGENT' });
  // To learn whether it can work, CodeBuddy says a word. It has no tools for that and keeps no session.
  const asked = started().find(one => one.name === 'codebuddy' && one.args[0] === '-p');
  assert.ok(asked.args.includes('--no-session-persistence'));
  assert.equal(asked.args[asked.args.indexOf('--tools') + 1], '');
});

test('CodeBuddy may change its folder alone, and has no command line', {
  skip: process.platform === 'win32'
}, async t => {
  const { dir, work, started } = programs(t, {
      codebuddy: `({ say }) => say({ type: 'result', session_id: 'c2', result: 'Done', usage: {} })`
    }),
    agent = { kind: 'codebuddy', name: 'CodeBuddy', file: path.join(dir, 'codebuddy'), model: 'hunyuan' };
  const answer = await takeTurn(agent, { folder: work, prompt: 'Write it', session: 'c1', effort: 'high' });
  assert.deepEqual([answer.text, answer.session], ['Done', 'c2']);
  await takeTurn(agent, { folder: work, prompt: 'Look at it', readOnly: true });
  const [writes, looks] = started(),
    of = ({ args }, name) => args[args.indexOf(name) + 1],
    rules = one => JSON.parse(of(one, '--settings'));
  assert.equal(writes.text, 'Write it');
  assert.deepEqual([of(writes, '--resume'), of(writes, '--model')], ['c1', 'hunyuan']);
  assert.equal(of(writes, '--tools'), 'Read,Write,Edit,Glob,Grep');
  assert.equal(of(looks, '--tools'), 'Read,Glob,Grep');
  // What it does not allow is refused, and it allows its folder.
  assert.deepEqual([of(writes, '--permission-mode'), of(looks, '--permission-mode')], ['dontAsk', 'dontAsk']);
  assert.deepEqual(rules(writes).permissions.allow, ['Edit(./**)', 'Write(./**)']);
  assert.deepEqual(rules(looks).permissions.allow, []);
  assert.deepEqual([rules(writes).disableAllHooks, rules(writes).reasoningEffort], [true, 'high']);
});

test('an agent hears nothing of the session that started this tool, and keeps what its user set', {
  skip: process.platform === 'win32'
}, async t => {
  const { dir, work, started } = programs(t, {
    claude: `({ say }) => say({ type: 'result', session_id: 's1', result: 'Done' })`
  });
  within(t, {
    ...{ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_EFFORT: 'low', CLAUDE_CONFIG_DIR: dir },
    ...{ CLAUDE_CODE_USE_BEDROCK: '1', ANTHROPIC_MODEL: 'opus' }
  });
  const agent = { kind: 'claude', name: 'Claude Code', file: path.join(dir, 'claude') };
  await takeTurn(agent, { folder: work, prompt: 'Write it' });
  const { env } = started()[0];
  for (const name of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_EFFORT']) assert.ok(!env.includes(name), name);
  for (const name of ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_USE_BEDROCK', 'ANTHROPIC_MODEL'])
    assert.ok(env.includes(name), name);
});

test('what the agents really say when something hinders them is known for what it is', () => {
  for (const [cause, texts] of Object.entries({
    quota: [
      "You've hit your session limit · resets 3pm (Asia/Shanghai)",
      "You've hit your Opus limit · resets Dec 30 at 2pm. Switch to another model to continue.",
      "You're out of extra usage · resets 3pm",
      "You've hit your usage limit. Upgrade to Pro or try again in 3 days.",
      'Credit balance is too low'
    ],
    'signed-out': [
      'Not logged in · Please run /login',
      'OAuth access token has been revoked',
      'API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth token has expired."}}',
      'Your session has ended. Please log in again.'
    ],
    busy: [
      'API Error: Server is temporarily limiting requests (not your usage limit) · Rate limited',
      'API Error: 500 {"type":"error","error":{"type":"api_error","message":"Internal server error"}}',
      'exceeded retry limit, last status: 502 Bad Gateway',
      'The model is currently at capacity. Please try a different model.'
    ],
    network: [
      'API Error: Unable to connect to API. Check your internet connection',
      'Your computer went to sleep mid-response. Send your message again to continue.',
      'stream disconnected before completion: error sending request for url',
      'Failed to refresh OAuth token: another Claude Code process is refreshing it or exited mid-refresh.'
    ]
  }))
    for (const text of texts) assert.equal(causeOf(text), cause, text);
  // Its own words for a kind of failure count where the text says nothing.
  const ended = { type: 'result', subtype: 'success', is_error: true, result: 'Something odd' };
  assert.equal(readEvent('claude', { ...ended, api_error_status: 529 }).cause, 'busy');
  assert.equal(readEvent('claude', { ...ended, api_error_status: 401 }).cause, 'signed-out');
  assert.equal(readEvent('claude', { type: 'assistant', error: 'rate_limit' }).cause, 'quota');
});

test('what stopped an agent is told apart from its work', { skip: process.platform === 'win32' }, async t => {
  const { dir, work } = programs(t, {
      codex: `({ text, say }) => {
        const writes = { type: 'item.completed', item: { type: 'file_change', changes: [{ path: 'a.ts' }] } },
          lost = { type: 'error', message: 'stream disconnected before completion' },
          failed = message => ({ type: 'turn.failed', error: { message } });
        say({ type: 'thread.started', thread_id: 't1' });
        if (text === 'reconnects') return [lost, writes, { type: 'turn.completed', usage: {} }].forEach(say);
        if (text === 'breaks off') return [writes, failed('something odd')].forEach(say);
        if (text === 'complains') {
          console.error('A server of the user: 401 Unauthorized');
          return [writes, failed('something odd')].forEach(say);
        }
        if (text === 'is ended') {
          say(writes);
          return setTimeout(() => process.kill(process.pid, 'SIGKILL'), 50);
        }
        if (text === 'says nothing') return say(writes);
        say(failed('something odd'));
      }`
    }),
    agent = { kind: 'codex', name: 'Codex', file: path.join(dir, 'codex') },
    causeAfter = async (prompt, session) => {
      const { failure, cause } = await takeTurn(agent, { folder: work, prompt, session });
      return [failure, cause];
    };
  // It got over that by itself.
  assert.deepEqual(await causeAfter('reconnects'), [undefined, undefined]);
  assert.deepEqual(await causeAfter('breaks off'), ['something odd', undefined]);
  assert.deepEqual(await causeAfter('complains'), ['something odd', undefined]);
  // One that went without a last word has not done its work.
  assert.deepEqual(await causeAfter('is ended'), ['It was ended by SIGKILL.', undefined]);
  assert.deepEqual(await causeAfter('says nothing'), ['It ended with 0 before it was done.', undefined]);
  // One that did nothing at all was kept from it, by its old session if it has one.
  assert.deepEqual(await causeAfter('stops at once'), ['something odd', 'other']);
  assert.deepEqual(await causeAfter('stops at once', 't0'), ['something odd', 'session']);
  // An update of its app may put the program elsewhere.
  within(t, { PATH: `${dir}${path.delimiter}${process.env.PATH}` });
  agent.file = path.join(dir, 'of-yesterday/codex');
  assert.deepEqual(await causeAfter('reconnects'), [undefined, undefined]);
  assert.equal(agent.file, path.join(dir, 'codex'));
});

test('whoever can work takes the turn, hears all that it has to know, and none of it counts against the work', async () => {
  const notes = [],
    run = { usage: { turns: 0 }, agents: [{}, {}] },
    state = {
      run,
      change: work => work(),
      note: (code, more) => notes.push([code, more.agent, more.cause])
    },
    heard = [];
  let troubles = {};
  const agents = ['One', 'Two'].map(name => ({
      ...{ kind: 'module', name },
      async run({ prompt, session }) {
        heard.push([name, prompt, session]);
        const trouble = troubles[name]?.shift();
        if (trouble) throw new Error(trouble);
        return { text: 'Done', session: `${name} 1` };
      }
    })),
    rests = [],
    { turn } = createTurns(state, { agents, rest: async minutes => void rests.push(Math.round(minutes)) }),
    piece = { prompt: 'two errors are left', whole: () => 'the whole task', session: 'One 0', job: 'a' };

  troubles = { One: ['You have hit your usage limit'] };
  const answer = await turn(piece);
  assert.deepEqual([answer.agent, answer.session], [1, 'Two 1']);
  assert.deepEqual(heard.splice(0), [
    ['One', 'two errors are left', 'One 0'],
    ['Two', 'the whole task', undefined]
  ]);
  // The next piece does not ask the first one again so soon.
  assert.equal((await turn({ prompt: 'a new piece' })).agent, 1);
  assert.deepEqual(heard.splice(0), [['Two', 'a new piece', undefined]]);
  // When neither can work, it waits for the first that can, which still knows its session.
  troubles = { Two: ['quota exceeded'] };
  assert.equal((await turn(piece)).agent, 0);
  assert.deepEqual(heard.splice(0), [
    ['Two', 'the whole task', undefined],
    ['One', 'two errors are left', 'One 0']
  ]);
  assert.deepEqual(rests.splice(0), [5]);
  assert.equal(run.waiting, undefined);
  assert.deepEqual(notes.splice(0), [
    ['other-agent', 'Two', 'quota'],
    ['waits', 'One', 'quota']
  ]);
  // A short trouble is no reason to give up a session.
  troubles = { One: ['ECONNRESET', '429 Too Many Requests'] };
  assert.equal((await turn(piece)).agent, 0);
  assert.deepEqual(
    heard.splice(0).map(([name, , session]) => [name, session]),
    [
      ['One', 'One 0'],
      ['One', 'One 0'],
      ['One', 'One 0']
    ]
  );
  // One whose session is gone begins with the whole task.
  troubles = { One: ['No conversation found with session ID: One 0'] };
  assert.equal((await turn(piece)).agent, 0);
  assert.deepEqual(heard.splice(0), [
    ['One', 'two errors are left', 'One 0'],
    ['One', 'the whole task', undefined]
  ]);
  assert.equal(run.usage.turns, 5);

  // Where nobody is worth waiting for that long, the turn fails with what keeps them, also after a wait of no time.
  const given = {
      ...{ agents: agents.slice(0, 1), most: 10 },
      rest: async minutes => void rests.push(Math.round(minutes))
    },
    short = createTurns(state, given);
  [rests.length, notes.length] = [0, 0];
  troubles = { One: ['quota exceeded', 'quota exceeded'] };
  await assert.rejects(short.turn(piece), /quota exceeded/);
  assert.deepEqual([rests, run.waiting, run.usage.turns], [[5], undefined, 5]);
  assert.equal(notes.filter(([code]) => code === 'waits').length, 1, 'nobody hears of a wait that does not come');

  // Two pieces that meet the same trouble at once wait for it together, and only once.
  const both = createTurns(state, given);
  rests.length = 0;
  troubles = { One: ['quota exceeded', 'quota exceeded'] };
  assert.deepEqual(
    (await Promise.all([both.turn(piece), both.turn({ prompt: 'another piece' })])).map(one => one.text),
    ['Done', 'Done']
  );
  assert.deepEqual(rests, [5]);
});

test('a TypeScript of the old project that does not fit hides none that was installed for migrations', t => {
  const compiler = version => ({
      [`node_modules/typescript/package.json`]: { name: 'typescript', version, main: 'lib/typescript.js' },
      [`node_modules/typescript/lib/typescript.js`]: `exports.version = '${version}';`
    }),
    old = folder(t, compiler('4.9.5')),
    tools = folder(t),
    named = process.env.EGRET_MIGRATE_TYPESCRIPT;
  delete process.env.EGRET_MIGRATE_TYPESCRIPT;
  t.after(() => named === undefined || (process.env.EGRET_MIGRATE_TYPESCRIPT = named));
  assert.equal(findTools({ source: old }, tools).typescript, undefined);
  put(tools, compiler('5.9.3'));
  assert.equal(
    findTools({ source: old }, tools).typescript,
    path.join(tools, 'node_modules/typescript/lib/typescript.js')
  );
  put(old, compiler('5.4.5'));
  assert.equal(
    findTools({ source: old }, tools).typescript,
    path.join(old, 'node_modules/typescript/lib/typescript.js')
  );
});

test('a missing explicit engine cannot be replaced by the cached target', async t => {
  const old = folder(t),
    tools = folder(t),
    cache = 'node_modules/@egret/2d/egret2d.mjs',
    options = { source: old, engine: 'chosen.mjs' };
  put(tools, { [cache]: '/*! Egret engine ' + TARGET_ENGINE_VERSION + ' */\nexport {};' });
  assert.equal(findTools(options, tools).engine, undefined);
  const told = [];
  await assert.rejects(gatherTools(options, { needs: ['engine'], tell: code => told.push(code), again: [] }), {
    code: 'AUTO_ARGUMENTS'
  });
  assert.deepEqual(told, []);
  put(old, { 'chosen.mjs': '/*! Egret engine 7.6.0 */\nexport {};' });
  assert.equal(findTools(options, tools).engine, path.join(old, 'chosen.mjs'));
});

test('what npm says when it brings nothing is told as a reason and what to do about it', () => {
  const lines = (...all) => all.map(line => `npm error ${line}`).join('\n'),
    told = text => {
      const { said, ...trouble } = troubleOf(text);
      return [trouble.trouble, trouble.what, said, wordsOf({ code: 'install-again', ...trouble, minutes: 0.25 }, true)];
    };
  for (const [text, trouble, what, said, words] of [
    [
      lines(
        'code E404',
        '404 Not Found - GET https://registry.npmjs.org/@egret/wing/-/wing-1.9.0.tgz - Not found',
        '404',
        `404  The requested resource '@egret/wing@https://registry.npmjs.org/@egret/wing/-/wing-1.9.0.tgz' could not be found or you do not have permission to access it.`
      ),
      ...['missing', '@egret/wing', /^404 Not Found - GET/, /^npm 上暂时下载不到 @egret\/wing。.*15 秒后自动再试/]
    ],
    [
      lines('code ETARGET', 'notarget No matching version found for @egret/2d@9.9.9.'),
      ...['missing', '@egret/2d', /No matching version/, /下载不到 @egret\/2d/]
    ],
    [
      lines('code ENOTFOUND', 'syscall getaddrinfo', 'network request to https://registry.npmjs.org/typescript failed'),
      ...['network', undefined, /^network request/, /^连不上 npm。/]
    ],
    [lines('code ENOSPC', 'nospc no space left on device'), 'full', undefined, /^nospc/, /^磁盘满了/],
    [lines('code EACCES', 'syscall mkdir', 'Your cache folder'), 'denied', undefined, /^Your cache/, /^没有权限/],
    [lines('Cannot read properties of undefined'), undefined, undefined, /^Cannot read/, /^npm 没能装好/]
  ]) {
    const [cause, name, own, spoken] = told(text);
    assert.deepEqual([cause, name], [trouble, what]);
    assert.match(own, said);
    assert.match(spoken, words);
  }
});

test('how long the rest takes is said once the speed is known, and not while nothing comes', () => {
  assert.equal(secondsLeft([[0, 0]], 300), undefined);
  assert.equal(
    secondsLeft(
      [
        [0, 0],
        [10_000, 40]
      ],
      300
    ),
    undefined,
    'the first seconds say nothing yet'
  );
  assert.equal(
    secondsLeft(
      [
        [0, 0],
        [20_000, 10],
        [30_000, 30]
      ],
      300
    ),
    270
  );
  assert.equal(
    secondsLeft(
      [
        [0, 30],
        [60_000, 30]
      ],
      300
    ),
    undefined
  );
  assert.equal(
    secondsLeft(
      [
        [0, 100],
        [60_000, 310]
      ],
      300
    ),
    5,
    'the size was reckoned too small'
  );
});

test('tools that are missing are fetched once, and whoever waits hears how much of them has come', async t => {
  const dir = folder(t, {
      'old/egretProperties.json': '{}',
      // In place of npm: it brings the packages that it is asked for, and takes its time with them.
      'npm-cli.js': `
        const fs = require('node:fs'), path = require('node:path'), [, , ...args] = process.argv;
        const files = {
          typescript: { 'package.json': { version: '5.9.3', main: 'lib/typescript.js' }, 'lib/typescript.js': '' },
          'playwright-core': {
            'package.json': { version: '1.0.0', main: 'index.js' },
            'index.js': 'exports.chromium = { launch: async () => ({ version: () => "9", close: async () => {} }) };'
          },
          esbuild: { 'package.json': { version: '0.25.0', main: 'index.js' }, 'index.js': '' },
          '@egret/2d': {
            'package.json': { version: '${TARGET_ENGINE_VERSION}', main: 'egret2d.mjs' },
            'egret2d.mjs': '/*! Egret engine ${TARGET_ENGINE_VERSION} */'
          },
          '@egret/wing': { 'package.json': { version: '99.0.0' }, 'bin/egret-wing.mjs': 'x'.repeat(5e6) }
        };
        fs.appendFileSync(path.join(__dirname, 'asked.txt'), args.join(' ') + '\\n');
        // A line that breaks again and again, each time a little later.
        const breaks = path.join(__dirname, 'breaks.txt');
        if (fs.existsSync(breaks)) {
          const left = Number(fs.readFileSync(breaks, 'utf8'));
          fs.writeFileSync('part-' + left + '.bin', 'x'.repeat(2e6));
          if (left > 1) fs.writeFileSync(breaks, String(left - 1));
          else fs.unlinkSync(breaks);
          console.error('npm error code ECONNRESET\\nnpm error network aborted');
          process.exit(1);
        }
        const refusal = path.join(__dirname, 'refuses.txt');
        if (fs.existsSync(refusal)) {
          console.error(fs.readFileSync(refusal, 'utf8'));
          fs.unlinkSync(refusal);
          process.exit(1);
        }
        for (const one of args.filter(one => /.@/.test(one))) {
          const name = one.slice(0, one.lastIndexOf('@'));
          for (const [file, content] of Object.entries(files[name])) {
            const place = path.join('node_modules', name, file);
            fs.mkdirSync(path.dirname(place), { recursive: true });
            fs.writeFileSync(place, typeof content === 'string' ? content : JSON.stringify({ name, ...content }));
          }
        }
        setTimeout(() => {}, 2600);`
    }),
    set = {
      ...Object.fromEntries(Object.keys(process.env).map(name => [name, /^EGRET_MIGRATE_/.test(name) && undefined])),
      ...{ EGRET_MIGRATE_HOME: path.join(dir, 'home'), npm_execpath: path.join(dir, 'npm-cli.js') }
    },
    before = { ...process.env };
  for (const [name, value] of Object.entries(set))
    if (value === undefined) delete process.env[name];
    else if (value) process.env[name] = value;
  t.after(() => {
    for (const name of Object.keys(set))
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
  });
  const notes = [],
    heard = [],
    gather = again =>
      gatherTools(
        { source: path.join(dir, 'old') },
        { again, tell: (code, detail) => notes.push({ code, ...detail }), live: one => heard.push(one) }
      );
  // What waiting does not mend ends the run at once, and what may be over soon does so after the last time.
  put(dir, { 'refuses.txt': 'npm error code ENOSPC\nnpm error nospc no space left' });
  await assert.rejects(gather([0]), ({ code, chinese }) => {
    assert.deepEqual([code, notes.splice(0).map(one => one.code)], ['AUTO_INSTALL', ['installing']]);
    return /^磁盘满了.*\nnpm 的原话：nospc no space left$/.test(chinese);
  });
  put(dir, { 'refuses.txt': "npm error code E404\nnpm error 404 '@egret/wing@1.9.0' is not here" });
  await assert.rejects(gather([]), { code: 'AUTO_INSTALL', message: /^npm cannot fetch @egret\/wing at the moment/ });
  // Where nothing more arrives, the same trouble ends it after the last time that was allowed.
  put(dir, { 'npm-cli.js.off': '', 'refuses.txt': 'npm error code ECONNRESET\nnpm error network aborted' });
  await assert.rejects(gather([]), { code: 'AUTO_INSTALL', message: /^npm cannot be reached/ });
  notes.length = heard.length = 0;
  put(dir, { 'asked.txt': '', 'breaks.txt': '3' });
  const tools = await gather([0]);
  assert.equal(tools.browser, '9');
  const [{ code, what, size }, ...more] = notes;
  assert.deepEqual([code, more.map(one => one.code)], ['installing', Array(3).fill('install-again')]);
  assert.equal(more[0].trouble, 'network');
  for (const name of ['typescript@5.9.3', '@egret/2d@']) assert.ok(what.includes(name), what);
  assert.match(wordsOf(notes[0], true), new RegExp(`第一次用，先下载要用的工具，约 ${size} MB`));
  assert.ok(heard[0].all === size && heard[0].here >= 0, JSON.stringify(heard));
  assert.deepEqual(heard.at(-1), {}, 'the bar goes away once it is there');
  // The next migration finds it all.
  assert.equal((await gather()).typescript, tools.typescript);
  assert.deepEqual([notes.length, read(dir, 'asked.txt').trim().split('\n').length], [4, 4]);
  // A Wing that an earlier version of this tool brought may lack what this one needs.
  const wing = path.join(dir, 'home/tools/node_modules/@egret/wing');
  put(wing, { 'package.json': { name: '@egret/wing', version: '1.10.0' } });
  const own = findTools({ source: dir }, path.join(dir, 'home/tools')).wing;
  put(wing, { 'package.json': { name: '@egret/wing', version: '1.8.1' } });
  const older = findTools({ source: dir }, path.join(dir, 'home/tools')).wing;
  // In a checkout whose Wing is ready, that one is taken.
  if (own.startsWith(dir)) assert.equal(older, undefined);
});

test('questions, decisions and findings are found in what an agent writes', () => {
  const text =
    'All is written.\n\n**QUESTION: Keep the daily bonus?**\n- DECISION：The clock is right now.\nThe QUESTION: is no line.';
  assert.deepEqual(linesOf('QUESTION', text), ['Keep the daily bonus?']);
  assert.deepEqual(linesOf('DECISION', text), ['The clock is right now.']);
  assert.deepEqual(jsonIn('Here:\n```json\n{"findings":[]}\n```'), { findings: [] });
  assert.equal(jsonIn('Nothing.'), undefined);
});

/** A small game that was begun: two screens over a common layer, in a project with versions. */
async function begunGame(t, { steps = ['01'], files = {} } = {}) {
  const dir = folder(t),
    project = path.join(dir, 'game'),
    plan = {
      files: [
        file('Main', { kinds: ['entry'], uses: ['a/A', 'b/B'], things: 1, steps }),
        file('a/A', { kinds: ['view'], skins: ['A'], things: 1, lines: 800, steps }),
        file('b/B', { kinds: ['view'], skins: ['B'], things: 1, lines: 800 })
      ]
    },
    units = plan.files.map(({ source, kinds, classes }) => ({
      ...{ id: source, file: source, kind: kinds[0], class: classes[0], skins: [] },
      does: [{ id: '3 rule', what: 'does it', ran: true }]
    })),
    blank = { units, skins: [] },
    entry = { at: '', status: '', note: '', does: { '3 rule': { at: '', status: '', note: '' } } };
  put(project, {
    'wing.project.json': { id: 'game' },
    'design/ledger.json': { about: '', differences: {}, units: Object.fromEntries(units.map(({ id }) => [id, entry])) },
    'design.md': '# Game\n',
    'src/skins/A.ts': 'export const a = 1;\n',
    'src/skins/B.ts': 'export const b = 1;\n',
    'types/egret.d.ts': '',
    '.gitignore': 'types/\n',
    ...files
  });
  // A compiler of its own kind: every line with WRONG in it is a type error.
  put(dir, {
    'ts/typescript.js': '',
    'ts/tsc.js': `const fs = require('fs'), path = require('path');
let bad = 0;
if (!fs.existsSync('types/egret.d.ts')) { console.log('no types'); process.exit(1); }
for (const name of fs.readdirSync('src', { recursive: true })) {
  const file = path.join('src', name);
  if (fs.statSync(file).isFile()) fs.readFileSync(file, 'utf8').split('\\n').forEach((line, n) => {
    if (line.includes('WRONG')) { bad++; console.log(file + '(' + (n + 1) + ',1): error TS1: ' + line); }
  });
}
process.exit(bad ? 2 : 0);`
  });
  const pieces = planWork(plan, { lines: 900 }).map(one => ({ ...one, status: 'waiting', turns: 0, looks: 0 }));
  writeParts(project, pieces);
  await beginVersions(project, 'Begin');
  const walks = steps.map(name => ({
    ...{
      id: `way-${name}`,
      kind: 'walk',
      names: [name],
      needs: ['common', 'a'],
      units: units.slice(0, 2).map(one => one.id)
    },
    ...{ steps: [`${name}.mjs`], places: [], skins: [], files: [], free: true, status: 'waiting', turns: 0 }
  }));
  const state = openState(path.join(dir, 'run'), {
    ...{
      title: 'Game',
      engine: '7.6.0',
      tool: '1.7.0',
      options: {},
      study: { place: 'study' },
      jobs: [...pieces, ...walks]
    },
    ...{ agents: [{ name: 'One' }], usage: { turns: 0 }, notes: [], questions: [], decisions: [], unreachable: [] },
    stages: []
  });
  t.after(() => state.close());
  return { dir, project, blank, state, pieces, typescript: path.join(dir, 'ts/typescript.js') };
}

/** What an agent does that does its work: the files of the piece, and its ledger. */
function writeAll(work, piece, text = 'export const done = 1;\n', moved = undefined) {
  for (const place of piece.places) put(work, { [place]: text });
  const ledger = JSON.parse(read(work, 'design/work/ledger.json'));
  for (const [unit, entry] of Object.entries(ledger.units)) {
    const at = moved ?? unit;
    Object.assign(entry, { at, status: 'done' });
    for (const one of Object.values(entry.does)) Object.assign(one, { at: `${at}:1`, status: 'done' });
  }
  put(work, { 'design/work/ledger.json': ledger });
}
const same = {
    screens: { same: 2, close: 0, different: 0, missing: 0, explained: 0, list: [] },
    sounds: { status: 'same', notes: [] }
  },
  rest = { states: [], failures: { old: [], new: [] }, errors: { old: [], new: [] }, ledger: { unfinished: [] } };
/** Hands a game over, and gives what the report says to programmers and agents. */
async function reportOf({ state, project, blank }) {
  await handOver(state, { project, blank, language: 'en' });
  return read(state.folder, 'report.md');
}
const kitOf = (game, run, more = {}) => ({
  ...{ project: game.project, work: path.join(game.dir, 'work'), blank: game.blank, typescript: game.typescript },
  ...{ agents: [{ kind: 'module', name: 'One', run }], workers: 2, language: 'English', judge: false },
  ...{ screensOf: () => [], rest: minutes => new Promise(done => setTimeout(done, Math.min(minutes * 60_000, 20))) },
  async play(job) {
    const out = path.join(game.dir, 'run/reviews', `${job.id}-${job.plays ?? 0}`);
    put(out, { 'review.txt': 'Result: same.\n\n# Open entries of the ledger\n- all of it' });
    return { ...same, ...rest, out };
  },
  ...more
});

test('a piece is held to its types, its tests, its ledger, the rules and its own files', async t => {
  const game = await begunGame(t),
    piece = game.pieces.find(one => one.id === 'a'),
    work = await openFolder(game.project, path.join(game.dir, 'work/a'), 'a'),
    { habits } = ORIGINS.egret5,
    check = () => checkPiece({ ...game, folder: work, piece, blank: game.blank, habits });
  writePart(game.project, work, piece);
  assert.ok(fs.existsSync(path.join(work, 'types/egret.d.ts')), 'the types of the engine are there');
  // The file itself, and the one thing that it does.
  assert.equal((await check()).counts.ledger, 2);

  writeAll(
    work,
    piece,
    "const a = egret.getTimer(); // egret.Sprite is only spoken of\nconst b: any = 'as any';\nWRONG\n"
  );
  put(work, {
    'src/b/B.ts': 'export {};\n',
    'src/skins/B.ts': 'export const b = 2;\n',
    'design.md': 'Changed',
    'design/steps/more.mjs': '',
    'tests/a.test.ts':
      "import test from 'node:test';\nimport fs from 'node:fs';\ntest('writes', () => fs.writeFileSync('x', ''));\n"
  });
  const found = await check();
  assert.deepEqual(found.counts, { marks: 0, types: 1, tests: 1, habits: 2, ledger: 0 });
  assert.match(found.lines.join('\n'), /src\/a\/A\.ts:1 uses or imitates Egret 5/);
  assert.match(found.lines.join('\n'), /src\/a\/A\.ts:2 takes `any`/);
  assert.match(found.lines.join('\n'), /Tests that fail:\n- writes: .*access/i);
  assert.match(found.lines.join('\n'), /They were put back:[^]*src\/b\/B\.ts/);
  // What belongs to someone else is as it was, and what belongs to nobody stays.
  assert.equal(read(work, 'src/skins/B.ts'), 'export const b = 1;\n');
  assert.equal(read(work, 'design.md'), '# Game\n');
  assert.ok(!fs.existsSync(path.join(work, 'src/b/B.ts')));
  assert.ok(fs.existsSync(path.join(work, 'design/steps/more.mjs')));

  writeAll(work, piece);
  fs.rmSync(path.join(work, 'tests'), { recursive: true });
  assert.equal((await check()).open, 0);
  // Steps may get another start, and lose none of their pictures.
  put(game.project, { 'design/steps/01.mjs': "await player.shot('home');\nawait player.shot('shop');\n" });
  await keep(game.project, 'Steps');
  await keep(work, 'Mine');
  await takeOver(game.project, work);
  put(work, { 'design/steps/01.mjs': "export const query = 'seed=7';\nawait player.shot('home');\n" });
  assert.match((await check()).lines.join('\n'), /lost a picture[^]*design\/steps\/01\.mjs/);
  assert.match(read(work, 'design/steps/01.mjs'), /shop/);
  put(work, { 'design/steps/01.mjs': `export const query = 'seed=7';\n${read(work, 'design/steps/01.mjs')}` });
  assert.deepEqual((await check()).lines, []);
  assert.deepEqual(
    notOwn(['src/a/A.ts', 'src/core/New.ts', 'src/parts/index.ts', 'src/parts/b.ts'], piece, game.pieces),
    [...['src/parts/index.ts', 'src/parts/b.ts']]
  );
});

test('two versions of one line are told and settled, and what others wrote is no change of this piece', async t => {
  const game = await begunGame(t),
    piece = game.pieces.find(one => one.id === 'a'),
    work = await openFolder(game.project, path.join(game.dir, 'work/a'), 'a');
  writePart(game.project, work, piece);
  writeAll(work, piece);
  put(work, { 'src/core/Shared.ts': 'export const mine = 1;\n' });
  await keep(work, 'Mine');
  put(game.project, { 'src/core/Shared.ts': 'export const yours = 1;\n', 'src/b/B.ts': 'export {};\n' });
  await keep(game.project, 'Yours');
  assert.deepEqual((await takeOver(game.project, work)).conflicts, ['src/core/Shared.ts']);
  const found = await checkPiece({ ...game, folder: work, piece, habits: [] });
  assert.deepEqual([found.counts.marks, found.changed.includes('src/b/B.ts')], [1, false]);
  assert.ok(fs.existsSync(path.join(work, 'src/b/B.ts')), 'the work of others stays');
  put(work, { 'src/core/Shared.ts': 'export const mine = 1;\nexport const yours = 1;\n' });
  assert.equal((await checkPiece({ ...game, folder: work, piece, habits: [] })).open, 0);
  assert.equal(await keep(work, 'Both'), true);
});

test('pieces become one game, its ways are played, and what differs is mended', async t => {
  const game = await begunGame(t),
    { state } = game,
    { run } = state,
    screen = label => [`01: ${label}`, { way: '01', name: `01: ${label}`, old: 'o.png', status: 'old' }],
    told = [];
  let plays = 0;
  run.screens = Object.fromEntries([screen('home'), screen('shop'), ['02: map', { way: '02', status: 'old' }]]);
  await workThrough(
    state,
    kitOf(
      game,
      ({ prompt, folder: work }) => {
        const id = path.basename(work),
          piece = run.jobs.find(one => one.id === id);
        told.push([id, prompt]);
        if (id === 'way-01') {
          put(work, { 'src/a/A.ts': 'export const done = 2;\n' });
          return { text: 'DECISION: The river is wider.\nMENDED: The river flows again.', session: 's' };
        }
        // The first turn on `b` leaves a type error behind.
        writeAll(work, piece, id === 'b' && piece.turns === 0 ? 'WRONG\n' : undefined);
        return { text: 'QUESTION: Is this right?', session: `of ${id}`, usage: { output: 5 } };
      },
      {
        async play(job, steps) {
          const out = path.join(game.dir, 'run/reviews', `${job.id}-${job.plays ?? 0}`);
          put(out, {
            'review.txt': 'Result.\n\n# home: different\n- moved\n\n# Open entries of the ledger\n- all',
            'old-home.png': 'o',
            'new-home.png': 'n'
          });
          assert.deepEqual(steps, ['01.mjs']);
          const listOf = home => [
            { name: 'home', steps: '01', file: 'home', status: home },
            { name: 'shop', steps: '01', file: 'shop', status: 'explained' }
          ];
          if (plays++) return { ...same, ...rest, out, screens: { ...same.screens, list: listOf('same') } };
          return { ...same, ...rest, out, screens: { ...same.screens, different: 1, list: listOf('different') } };
        }
      }
    )
  );
  assert.deepEqual(run.jobs.map(one => [one.id, one.status, one.turns]).toSorted(), [
    ...[
      ['a', 'done', 1],
      ['b', 'done', 2],
      ['common', 'done', 1],
      ['way-01', 'done', 1]
    ]
  ]);
  assert.equal(told[0][0], 'common', 'nothing begins before the common layer is there');
  const again = told.filter(([id]) => id === 'b')[1][1];
  assert.match(again, /src[/\\]b[/\\]B\.ts\(1,1\): error TS1/);
  const mend = told.find(([id]) => id === 'way-01')[1];
  assert.match(mend, /# home: different\n- moved/);
  assert.doesNotMatch(mend, /- all/, 'the ledger is not told again');
  assert.match(mend, /design\/work\/review\/old-home\.png/);
  assert.equal(plays, 2);
  // Nobody had asked for this, so there is nobody to answer.
  assert.match(mend, /Whoever watches wants to know what came of the difference\./);
  assert.equal(run.jobs.find(one => one.id === 'way-01').answer, undefined);
  // Whoever reads along hears what came of the difference, and nothing that sounds larger than it is.
  assert.deepEqual(
    state
      .recent()
      .filter(one => one.job === 'way-01' && isNews(one))
      .map(one => wordsOf(one, true)),
    [
      '新旧各玩一遍：2 幅画面一致，1 幅不同',
      '已决定：The river is wider.',
      '改好了：The river flows again.',
      '1 幅画面和声音都和原作一致，另有 1 幅有意不同'
    ]
  );

  // All of it is in the project, in versions, and nothing of the desk is.
  assert.equal(read(game.project, 'src/a/A.ts'), 'export const done = 2;\n');
  assert.equal(read(game.project, 'src/b/B.ts'), 'export const done = 1;\n');
  const ledger = JSON.parse(read(game.project, 'design/ledger.json'));
  assert.ok(Object.values(ledger.units).every(one => one.status === 'done'));
  const git = (...args) => execFileSync('git', args, { cwd: game.project, encoding: 'utf8' });
  assert.equal(git('status', '--porcelain'), '');
  assert.doesNotMatch(git('ls-files'), /design\/work|types\//);
  assert.deepEqual([run.questions.length, run.decisions.map(one => one.text)], [1, ['The river is wider.']]);
  assert.equal(run.usage.output, 20);

  assert.match(await reportOf(game), /\| Parts of the game that are written \| 3 \/ 3 \|/);
  assert.match(read(state.folder, run.report), /<html lang="en">[^]*This is a game of Egret 7\.6\.0 now/);
  assert.match(read(game.project, 'docs/map.md'), /\| `src\/a\/A\.ts` \| `src\/a\/A\.ts` \| a \| `01` \|/);
  assert.match(read(game.project, 'AGENTS.md'), /guard --project \./);
  assert.match(read(game.project, 'design.md'), /The river is wider\./);
  // Written once more it replaces its own words, and leaves those of others.
  fs.appendFileSync(path.join(game.project, 'AGENTS.md'), '\nMine.\n');
  await handOver(state, { project: game.project, blank: game.blank, language: 'en' });
  const guide = read(game.project, 'AGENTS.md');
  assert.deepEqual([guide.split('Going on with this game').length, /\nMine\.\n/.test(guide)], [2, true]);
});

test('what is handed over names nothing that is not there', async t => {
  const game = await begunGame(t),
    { run } = game.state,
    ledger = JSON.parse(read(game.project, 'design/ledger.json')),
    seen = structuredClone(game.blank);
  for (const { does } of seen.units) does[0].ran = false;
  const map = async () => {
    put(game.project, { 'design/ledger.json': ledger });
    const report = await reportOf({ ...game, blank: seen });
    return [read(game.project, 'docs/map.md'), read(game.project, 'AGENTS.md'), report];
  };
  for (const job of run.jobs) job.status = 'aside';
  const [none, guide] = await map();
  assert.equal(none.match(/^\| not written yet \| `src\/.*\.ts` \|/gm).length, 3);
  assert.doesNotMatch(guide, /docs\/common\.md/);

  // One went elsewhere than planned, one is not wanted, and nobody wrote the last.
  put(game.project, { 'src/a/Ship.ts': '', 'docs/common.md': '' });
  ledger.units['src/a/A.ts'] = { at: 'src/a/Ship.ts#sail', status: 'done', does: { '3 rule': { status: 'done' } } };
  ledger.units['src/b/B.ts'] = { status: 'dropped', note: 'There is no ranking any more.' };
  const [some, more, report] = await map();
  assert.match(some, /\| `src\/a\/Ship\.ts` \| `src\/a\/A\.ts` \| a \|/);
  assert.match(some, /\| left out: There is no ranking any more\. \| `src\/b\/B\.ts` \| b \|/);
  assert.match(some, /\| not written yet \| `src\/Main\.ts` \| common \|/);
  assert.match(more, /docs\/common\.md/);
  const unseen = report.split('Written, but never seen at work')[1];
  assert.deepEqual([/a\/A\.ts/.test(unseen), /Main\.ts|b\/B\.ts/.test(unseen)], [true, false]);
});

test('a slow computer gets more time, and what agreed is played again only after a change', async t => {
  const game = await begunGame(t),
    { run } = game.state,
    played = [],
    screen = (steps, name, status) => ({ steps, name: `${steps}: ${name}`, file: `${steps}-${name}`, status });
  run.jobs.push({
    ...{ id: 'window', kind: 'walk', names: ['window'], needs: ['way-01'], steps: ['01.mjs', '02.mjs', '03.mjs'] },
    ...{ units: [], places: [], files: [], skins: [], free: true, view: '720x1560', status: 'waiting', turns: 0 }
  });
  await workThrough(
    game.state,
    kitOf(
      game,
      ({ folder: work }) => {
        const piece = run.jobs.find(one => one.id === path.basename(work));
        if (piece.kind === 'walk') put(work, { 'src/a/A.ts': 'export const done = 3;\n' });
        else writeAll(work, piece);
        return { text: '', session: 's' };
      },
      {
        async play(job, steps) {
          const out = path.join(game.dir, 'run/reviews', `${job.id}-${job.plays ?? 0}-${played.length}`),
            found = more => ({ ...same, ...rest, out, ...more });
          put(out, { 'review.txt': 'Result.' });
          if (job.id !== 'window') return found();
          played.push([run.patience ?? 1, ...steps.map(one => one.slice(0, 2))].join(' '));
          if (played.length === 1)
            return found({
              failures: { old: [], new: ['02: Error: The time ran out. Pass --seconds for more.'] },
              screens: {
                ...same.screens,
                missing: 1,
                list: [screen('01', 'home', 'same'), screen('02', 'shop', 'missing')]
              }
            });
          if (played.length === 2)
            return found({ screens: { ...same.screens, different: 1, list: [screen('02', 'shop', 'different')] } });
          return found({
            screens: { ...same.screens, list: [screen('01', 'home', 'same'), screen('02', 'shop', 'same')] }
          });
        }
      }
    )
  );
  assert.deepEqual(played, ['1 01 02 03', '3 02', '3 02', '3 01 03']);
  assert.deepEqual(
    run.jobs.filter(one => one.id === 'window').map(one => [one.status, one.turns]),
    [['done', 1]]
  );
  // The clock had cut that screen off. Nobody is told that it is missing.
  assert.equal(run.screens['01: home']?.elsewhere, undefined);
  assert.equal(run.screens['02: shop']?.elsewhere, undefined);
});

test('the clock is told apart from the game', () => {
  const late = 'Error: The time ran out. Pass --seconds for more. | at x';
  assert.deepEqual(lateWays(['01.mjs'], { old: [], new: [late] }), ['01.mjs']);
  assert.deepEqual(lateWays(['01.mjs', '02.mjs'], { old: [], new: ['01: Error: No "Buy"'], again: [`02: ${late}`] }), [
    '02.mjs'
  ]);
  assert.deepEqual(lateWays(['01.mjs'], { old: [], new: ['Error: No "Buy"'] }), []);
});

test('a piece that nobody brings further is set aside with the reason, and the rest goes on', async t => {
  const game = await begunGame(t),
    { run } = game.state,
    sessions = [];
  await workThrough(
    game.state,
    kitOf(game, ({ folder: work, session, prompt }) => {
      const id = path.basename(work),
        piece = run.jobs.find(one => one.id === id);
      if (id !== 'a') return (writeAll(work, piece), { text: '', session: 's' });
      sessions.push([session, /To be written|Read these first/.test(prompt)]);
      writeAll(work, piece, 'WRONG\n');
      return { text: '', session: 'same' };
    })
  );
  const of = id => run.jobs.find(one => one.id === id);
  assert.deepEqual(
    ['common', 'b', 'a', 'way-01'].map(id => of(id).status),
    ['done', 'done', 'aside', 'aside']
  );
  assert.match(of('a').why, /Type errors:[^]*WRONG/);
  assert.match(of('way-01').why, /It needs a/);
  // Without progress a session is given up, and a new one gets the whole task.
  assert.ok(sessions.some(([session, whole], n) => n > 0 && session === undefined && whole));
  assert.ok(sessions.length <= 6);
  // What does not hold is not in the game.
  assert.ok(!fs.existsSync(path.join(game.project, 'src/a/A.ts')));
});

/**
 * Works through a small game whose pieces are written at once. `mend` is what an agent does with the way through it, and
 * `plays` what the comparisons say, one after another; the last of them holds for all that follow.
 */
async function walkedGame(t, { mend = () => ({}), plays, walk = {}, kit = {} }) {
  const game = await begunGame(t),
    { run } = game.state,
    way = run.jobs.find(one => one.id === 'way-01'),
    told = [],
    played = [],
    events = [];
  Object.assign(way, walk);
  const { note } = game.state;
  game.state.note = (code, more) => (events.push(code), note(code, more));
  const work = ({ folder: place, prompt, session }) => {
    const job = run.jobs.find(one => one.id === path.basename(place));
    if (job !== way) return (writeAll(place, job), { text: '', session: 's' });
    told.push({ prompt, session });
    return { text: '', session: 's', ...mend(place, told.length, prompt) };
  };
  await workThrough(
    game.state,
    kitOf(game, work, {
      async play(job, steps) {
        played.push(steps);
        const found = plays[Math.min(played.length, plays.length) - 1](steps),
          out = path.join(game.dir, 'run/reviews', `${job.id}-${played.length}`),
          version = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: game.project, encoding: 'utf8' }).trim();
        put(out, { 'review.txt': found.text ?? 'Result.\n' });
        return { ...same, ...rest, out, version, ...found };
      },
      ...kit
    })
  );
  return { game, run, way, told, played, events };
}
/** What a comparison says when one screen is different by this share. */
const differsBy = (share, more = {}) => ({
  screens: { ...same.screens, different: 1, list: [{ name: 'home', file: 'home', status: 'different', share }] },
  ...more
});
const mended = (place, turn) => (put(place, { 'src/a/A.ts': `export const done = ${turn + 1};\n` }), {});

test('a game that cannot be played is tried once more, and then an agent hears why', async t => {
  let broken = 0;
  const { way, told, played } = await walkedGame(t, {
    mend: mended,
    plays: [
      ...Array.from({ length: 2 }, () => () => {
        broken++;
        throw new Error('Wing cannot build the pages: src/a/A.ts');
      }),
      () => ({})
    ]
  });
  assert.deepEqual([way.status, way.turns, broken, played.length], ['done', 1, 2, 3]);
  assert.match(told[0].prompt, /could not be played:[^]*Wing cannot build the pages: src\/a\/A\.ts/);
});

// Break caught: four agents each moved the same file, because each way through the game had stopped for want of it, and
// three of them then met what the first had done.
test('what stops several ways is mended once, and whoever meets it later hears what helped', async t => {
  const steps = ['01', '02', '03'],
    game = await begunGame(t, {
      steps,
      files: Object.fromEntries(steps.map(name => [`design/steps/${name}.mjs`, 'cake\n']))
    }),
    { state } = game,
    { run } = state,
    [told, waited] = [[], []],
    { note } = state;
  state.note = (code, more) => {
    if (code === 'stands-back') waited.push([more.job, more.by]);
    note(code, more);
  };
  await workThrough(
    state,
    kitOf(
      game,
      ({ prompt, folder: work }) => {
        const id = path.basename(work);
        if (!id.startsWith('way-'))
          return (
            writeAll(
              work,
              run.jobs.find(one => one.id === id)
            ),
            { text: '', session: 's' }
          );
        told.push([id, prompt]);
        if (id === 'way-01') {
          put(work, { 'src/a/A.ts': 'export const done = 2;\n' });
          return { text: 'MENDED: The game opens.', session: 's' };
        }
        put(work, { [`design/steps/${id.slice(4)}.mjs`]: 'cake-whole\n' });
        return { text: 'MENDED: The cake has another name.', session: 's' };
      },
      {
        workers: 3,
        async play(job, [file]) {
          if (!read(game.project, 'src/a/A.ts').includes('2')) throw new Error('Wing cannot build the pages');
          const out = path.join(game.dir, 'run/reviews', `${job.id}-${job.plays ?? 0}`),
            isLost = file !== '01.mjs' && read(game.project, `design/steps/${file}`) === 'cake\n',
            why = `Error: Nothing on the stage shows {"picture":"cake"}.\n    at ${file}:8`;
          put(out, { 'review.txt': 'Result.\n' });
          return { ...same, ...rest, out, ...(isLost && { failures: { old: [], new: [why] } }) };
        }
      }
    )
  );
  assert.deepEqual(
    run.jobs.filter(one => one.kind === 'walk').map(one => [one.id, one.status, one.turns]),
    steps.map(name => [`way-${name}`, 'done', 1])
  );
  // What nobody can play for is mended by one of them. The others play again after that.
  assert.deepEqual(waited, [
    ['way-02', ['01', '01']],
    ['way-03', ['01', '01']],
    ['way-03', ['02', '02']]
  ]);
  assert.deepEqual(
    told.map(([id, prompt]) => [id, /## Met before\n\n[^]*?- (.*)\n/.exec(prompt)?.[1]]),
    [
      ['way-01', undefined],
      ['way-02', undefined],
      ['way-03', '`design/steps/02.mjs`: The cake has another name.']
    ]
  );
});

test('whoever waits for what another one mends makes room, and still waits when the run goes on later', async t => {
  const steps = ['01', '02', '03'],
    game = await begunGame(t, { steps }),
    { state } = game,
    { run } = state,
    wayOf = name => run.jobs.find(one => one.id === `way-${name}`),
    played = [],
    stopped = new AbortController(),
    isMended = () => read(game.project, 'src/a/A.ts').includes('2'),
    kit = (mend, more) =>
      kitOf(
        game,
        async ({ folder: work }) => {
          const job = run.jobs.find(one => one.id === path.basename(work));
          if (!isPiece(job)) return mend(work);
          writeAll(work, job);
          return { text: '', session: 's' };
        },
        {
          workers: 2,
          async play(job) {
            played.push(job.id);
            const out = path.join(game.dir, 'run/reviews', `${job.id}-${played.length}`);
            put(out, { 'review.txt': 'Result.\n' });
            // The third way has nothing to do with what the first two show.
            return { ...same, ...rest, out, ...(job.id !== 'way-03' && !isMended() && differsBy(0.2, sound)) };
          },
          ...more
        }
      ),
    sound = { sounds: { status: 'different', notes: [{ sound: 'coin', kind: 'silent' }] } };
  await assert.rejects(
    workThrough(
      state,
      kit(
        async () => {
          for (let n = 0; n < 200 && wayOf('03').status !== 'done'; n++)
            await new Promise(done => setTimeout(done, 20));
          stopped.abort(new Error('It was stopped.'));
          throw stopped.signal.reason;
        },
        { signal: stopped.signal }
      )
    ),
    /It was stopped/
  );
  // Two may work at a time, and the third way was played while the second one waited for the first.
  assert.deepEqual([played, wayOf('03').status], [['way-01', 'way-02', 'way-03'], 'done']);
  assert.deepEqual([wayOf('02').status, wayOf('02').behind, wayOf('02').turns], ['waiting', 'way-01', 0]);
  for (const job of run.jobs) Object.assign(job, takeUp(job));
  played.length = 0;
  await workThrough(
    state,
    kit(work => (put(work, { 'src/a/A.ts': 'export const done = 2;\n' }), { text: 'MENDED: It rings.', session: 's' }))
  );
  assert.deepEqual(played, ['way-01', 'way-02']);
  assert.deepEqual(
    [wayOf('01'), wayOf('02')].map(one => [one.status, one.turns, one.signs, one.behind]),
    [
      ['done', wayOf('01').turns, undefined, undefined],
      ['done', 0, undefined, undefined]
    ]
  );
  // Where the first one gives up, the second one is on its own.
  const [first, second] = [
    { id: 'x', status: 'aside', signs: ['a'] },
    { id: 'y', behind: 'x' }
  ];
  assert.deepEqual([afresh(first).signs, afresh(second).behind], [undefined, undefined]);
});

test('a way does not wait for the window that waits for it, and a run that stood still so goes on', async t => {
  // Break caught: a run stopped while a window was mended. The way that had been set aside began anew with the next run,
  // found the same boat and made room for the window, which begins only when every way is over. Neither of them ever began
  // again, and the run said that all was done, over and over.
  const boat = {
      screens: {
        ...{ ...same.screens, different: 1 },
        list: [
          {
            ...{ name: 'home', file: 'home', status: 'different', share: 0.2 },
            regions: [{ status: 'different', kind: 'looks', old: ['#boat boat_png'], new: [] }]
          }
        ]
      }
    },
    /** A run that was stopped while the window mended the boat. `more` is what the run remembers of the way. */
    begin = async more => {
      const game = await begunGame(t, { steps: ['01', '02'] }),
        { run } = game.state,
        of = id => run.jobs.find(one => one.id === id);
      for (const job of run.jobs) if (job.id !== 'way-01') Object.assign(job, { status: 'done', joined: true });
      run.jobs.push({
        ...{ id: 'window-long', kind: 'walk', names: ['720x1560'], needs: ['way-01', 'way-02'], steps: ['02.mjs'] },
        ...{ units: [], places: [], files: [], skins: [], free: true, view: '720x1560', turns: 1 },
        ...{ status: 'waiting', again: true, signs: ['#boat boat_png'] }
      });
      Object.assign(of('way-01'), more);
      const isMended = () => read(game.project, 'src/a/A.ts').includes('2'),
        mended = [];
      put(game.project, { 'src/a/A.ts': 'export const done = 1;\n' });
      await workThrough(
        game.state,
        kitOf(
          game,
          ({ folder: work }) => {
            mended.push(path.basename(work));
            put(work, { 'src/a/A.ts': 'export const done = 2;\n' });
            return { text: 'MENDED: The boat is there.', session: 's' };
          },
          {
            async play(job) {
              const out = path.join(game.dir, 'run/reviews', `${job.id}-${job.plays ?? 0}`);
              put(out, { 'review.txt': 'Result.\n' });
              return { ...same, ...rest, out, ...(!isMended() && boat) };
            }
          }
        )
      );
      return [mended, ...['way-01', 'window-long'].map(id => [of(id).status, of(id).behind, of(id).signs])];
    },
    done = ['done', undefined, undefined];
  assert.deepEqual(await begin({ status: 'waiting' }), [['way-01'], done, done]);
  // An earlier version of the tool left them so.
  assert.deepEqual(await begin({ status: 'waiting', behind: 'window-long' }), [['way-01'], done, done]);
});

test('two comparisons are known to have found the same, wherever in a game that was', () => {
  const region = (old, more) => ({
      at: [376, 1000, 96, 40],
      kind: 'looks',
      status: 'different',
      pixels: 9,
      old,
      ...more
    }),
    found = (way, line, more) => ({
      ...{ ...same, ...rest },
      screens: {
        ...same.screens,
        list: [
          {
            ...{ name: `${way}: end`, steps: way, status: 'different' },
            regions: [
              region(['#num "+"', '#prop box']),
              region(['#num "+"', '#prop box'], { at: [256, 1000, 96, 40] }),
              region([], { new: ['Vr glow'] }),
              region(['#cake'], { status: 'close' })
            ],
            words: [
              { kind: 'changed', object: '#num "+"', status: 'different' },
              { kind: 'changed', object: '#label "4"', status: 'close' }
            ]
          },
          { name: `${way}: far`, steps: way, status: 'missing' }
        ]
      },
      failures: { old: [], new: [`${way}: Error: Nothing on the stage shows "Shop".\n    at ${way}.mjs:${line}`] },
      sounds: { status: 'different', notes: [{ sound: 'coin', kind: 'silent' }] },
      ...more
    });
  const signs = signsOf(found('01-shop', 8));
  assert.deepEqual(signs, [
    'Error: Nothing on the stage shows "Shop".',
    '#num "+",#prop box',
    'Vr glow',
    'changed #num "+"',
    'sound: coin silent'
  ]);
  assert.deepEqual(signsOf(found('02-map', 90)), signs);
  assert.deepEqual(signsOf({ ...same, ...rest }), []);
});

test('a picture that comes closer is progress, and an agent goes on as long as there is any', async t => {
  const { way, played } = await walkedGame(t, {
    mend: mended,
    plays: [...[0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3].map(share => () => differsBy(share)), () => ({})]
  });
  assert.deepEqual([way.status, way.turns, played.length], ['done', 7, 8]);
});

test('nothing is played again while nothing changed, and two agents with the same reason end it', async t => {
  const { way, told, played, events, game } = await walkedGame(t, {
    mend: () => ({ text: 'UNFIXABLE: 01: home The clouds are scattered by chance.' }),
    plays: [() => differsBy(0.2)]
  });
  assert.deepEqual([way.status, played.length, told.length], ['aside', 1, 2]);
  assert.equal(way.why, '01: home The clouds are scattered by chance.');
  // The second one knows nothing of the first, so it hears the whole task with the reasons.
  assert.equal(told[1].session, undefined);
  assert.match(told[1].prompt, /# What the tool found|## What the tool found/);
  assert.match(told[1].prompt, /changed nothing and gives these reasons:[^]*scattered by chance/);
  assert.ok(events.includes('unchanged'));
  // The owner takes the difference as it is, and the way goes on from there.
  game.state.run.screens = { '01: home': { way: '01', name: '01: home' } };
  doAct(game.state, 'accept', { screen: '01: home' }, { wake() {}, stop() {} });
  assert.deepEqual([way.status, way.reasons], ['waiting', undefined]);
});

test('an agent that gives its reason twice is no second opinion', async t => {
  const text = 'UNFIXABLE: 01: home The clouds are scattered by chance.',
    { way, told } = await walkedGame(t, {
      mend: (place, turn) => (turn === 1 && mended(place, turn), { text }),
      plays: [() => differsBy(0.4), () => differsBy(0.2)]
    });
  assert.deepEqual([way.status, told.length, told[2]?.session], ['aside', 3, undefined]);
});

test('what only the ledger lacks is settled without playing anything again', async t => {
  const settle = place => {
    const ledger = JSON.parse(read(place, 'design/work/ledger.json'));
    ledger.units['src/a/A.ts'].does['3 rule'].note = 'It is in the skin.';
    put(place, { 'design/work/ledger.json': ledger });
  };
  const { way, told, played } = await walkedGame(t, {
    mend: place => (settle(place), {}),
    walk: { whole: true },
    plays: [() => ({ ledger: { unfinished: [{ unit: 'src/a/A.ts', thing: '3 rule' }] } })]
  });
  assert.deepEqual([way.status, told.length, played.length], ['done', 1, 1]);
});

test('whoever moves code while mending says in the ledger where it is now', async t => {
  const { way, told, game } = await walkedGame(t, {
    mend(place, turn) {
      if (turn === 1) fs.renameSync(path.join(place, 'src/a/A.ts'), path.join(place, 'src/a/Ship.ts'));
      else writeAll(place, { places: [] }, '', 'src/a/Ship.ts');
      return {};
    },
    plays: [() => differsBy(0.2), () => ({})]
  });
  assert.deepEqual([way.status, told.length], ['done', 2]);
  assert.match(told[1].prompt, /src\/a\/A\.ts/);
  assert.equal(JSON.parse(read(game.project, 'design/ledger.json')).units['src/a/A.ts'].at, 'src/a/Ship.ts');
});

test('a wish is met by a change of the game, and an answer may need none', async t => {
  const wished = await walkedGame(t, {
    mend: (place, turn) => (put(place, turn === 1 ? { 'docs/note.md': 'Blue it is.' } : { 'src/a/A.ts': 'blue' }), {}),
    walk: { asked: 'Make the boat blue.' },
    plays: [() => ({})]
  });
  assert.deepEqual([wished.way.status, wished.way.met, wished.told.length], ['done', true, 2]);
  assert.deepEqual([wished.events.includes('met'), wished.events.includes('agrees')], [true, false]);
  const history = execFileSync('git', ['log', '--format=%s'], { cwd: wished.game.project, encoding: 'utf8' });
  assert.match(history, /^As asked: Make the boat blue\.$/m);
  const answered = await walkedGame(t, {
    walk: { asked: 'Yes.', question: 'Keep the ranking?', maybe: true },
    plays: [() => ({})]
  });
  assert.deepEqual([answered.way.status, answered.way.met, answered.told.length], ['done', undefined, 1]);
  assert.match(answered.told[0].prompt, /asked its owner: “Keep the ranking\?” The answer: “Yes\.”/);
  assert.ok(answered.events.includes('as-it-is'));
});

test('a page that the computer kept from opening is tried again, in the old game as in the new one', async t => {
  const { way, told, played } = await walkedGame(t, {
    plays: [() => ({ failures: { old: ['01: page.goto: Page crashed'], new: [] } }), () => ({})]
  });
  assert.deepEqual([way.status, told.length, played.length], ['done', 0, 2]);
});

test('a piece that is there after all calls back what waited for it, and a window shows what agrees', async t => {
  const game = await begunGame(t, { steps: ['01', '02'] }),
    { run } = game.state,
    asked = [],
    played = [],
    window = { id: 'window-phone', kind: 'walk', view: '390x844', names: ['390x844'], steps: ['01.mjs', '02.mjs'] };
  run.jobs.push({
    ...{ ...window, needs: ['way-01', 'way-02'], units: [], places: [], skins: [], files: [], free: true },
    ...{ status: 'waiting', turns: 0 }
  });
  let isRight = false;
  const kit = kitOf(
    game,
    ({ folder: place }) => {
      const job = run.jobs.find(one => one.id === path.basename(place));
      asked.push(job.id);
      if (job.kind === 'walk') return { text: `UNFIXABLE: ${job.id} It cannot be.` };
      writeAll(place, job, isRight ? undefined : 'WRONG\n');
      return { text: '' };
    },
    {
      async play(job, steps) {
        played.push([job.id, steps]);
        const out = path.join(game.dir, 'run/reviews', `${job.id}-${played.length}`);
        put(out, { 'review.txt': 'Result.\n' });
        return { ...same, ...rest, out, version: 'HEAD', ...(job.id === 'way-02' && differsBy(0.4)) };
      }
    }
  );
  await workThrough(game.state, kit);
  assert.ok(run.jobs.every(one => one.status === 'aside'));
  assert.deepEqual([new Set(asked), played], [new Set(['common']), []], 'nothing is done where there is no game yet');
  // The owner says something and has it tried once more. The rest comes by itself.
  isRight = true;
  doAct(game.state, 'again', { job: 'common' }, { wake() {}, stop() {} });
  await workThrough(game.state, kit);
  assert.deepEqual(
    run.jobs.filter(one => one.status !== 'done').map(one => one.id),
    ['way-02']
  );
  assert.deepEqual(played.at(-1), ['window-phone', ['01.mjs']], 'what differs in the first window is known already');
});

test('a page that the computer kept from opening keeps no way out of a window at once', async t => {
  const { way, told, played } = await walkedGame(t, {
    walk: { view: '720x1560', names: ['720x1560'], steps: ['01.mjs', '02.mjs'] },
    plays: [() => ({ failures: { old: ['02: page.goto: Timeout 30000ms exceeded'], new: [] } }), () => ({})]
  });
  assert.deepEqual([way.status, way.steps, told.length, played.length], ['done', ['01.mjs', '02.mjs'], 0, 2]);
});

test('ways that the original does not end in another window are left out of it', async t => {
  const steps = ['01.mjs', '02.mjs'],
    old = '02: Error: No "Buy" at 360,1100';
  const some = await walkedGame(t, {
    walk: { view: '390x844', steps },
    plays: [() => ({ failures: { old: [old], new: [old] } })]
  });
  assert.deepEqual([some.way.status, some.way.leftOut, some.way.turns], ['done', ['02.mjs'], 0]);
  assert.match(
    await reportOf(some.game),
    /## Not compared\n\n.*the original itself does not get to the end of 02\.mjs/
  );
  // Break caught: where not one way could be played in a window, the whole migration waited for its owner, who can do
  // nothing about it. Nothing was compared there, and nobody may take that for an agreement.
  const none = await walkedGame(t, {
    walk: { view: '390x844', steps: ['02.mjs'] },
    plays: [() => ({ failures: { old: [old], new: [] } })]
  });
  assert.deepEqual([none.way.status, none.way.steps, none.way.leftOut], ['done', [], ['02.mjs']]);
  assert.ok(!none.events.includes('agrees'));
  assert.match(
    await reportOf(none.game),
    /## Not compared\n\n.*the original itself does not get to the end of 02\.mjs/
  );
  // Whatever is taken up again is played again.
  const again = { leftOut: ['02.mjs'], steps: [], turns: 1 };
  assert.equal({ ...again, ...afresh(again) }.leftOut, undefined);
});

test('whoever mends what differs on a phone hears that it was drawn in another way', async t => {
  for (const [walk, backend, words] of [
    [{ view: '390x844', density: 3 }, 'WebGL 2', /in a window of 390x844, and the new one was drawn with WebGL 2/],
    [{ view: '720x1560' }, 'WebGPU', /in a window of 720x1560, and they differ/]
  ]) {
    const plays = [() => ({ ...differsBy(0.4), backend }), () => ({})],
      { told, way } = await walkedGame(t, { mend: mended, walk, plays });
    assert.equal(way.status, 'done');
    assert.match(told[0].prompt, words);
  }
});

test('the last look at the whole game brings up the ledger and the shaders', async t => {
  const entries = { ledger: { unfinished: [{ unit: 'src/a/A.ts', thing: '3 rule' }] } },
    shaders = [
      { name: 'glow', status: 'different' },
      { name: 'dissolve', status: 'not compared' }
    ];
  const { way, told, run, game } = await walkedGame(t, {
    mend: mended,
    walk: { whole: true },
    plays: [() => ({ ...entries, shaders }), () => ({ shaders: shaders.slice(1) })]
  });
  assert.deepEqual([way.status, way.turns], ['done', 1]);
  assert.match(told[0].prompt, /ledger\.json` that are not settled\n- src\/a\/A\.ts > 3 rule/);
  assert.deepEqual(run.shaders, [{ name: 'dissolve', status: 'not compared' }]);
  assert.match(await reportOf(game), /dissolve: this shader was not compared/);
});

test('what changes after the last look at the whole game is looked at once more', async t => {
  const game = await begunGame(t, { steps: ['01'] }),
    { run } = game.state,
    played = [],
    last = { id: 'window-last', kind: 'walk', whole: true, names: [], steps: ['01.mjs'], needs: ['way-01'] };
  run.jobs.push({
    ...{ ...last, units: [], places: [], skins: [], files: [], free: true },
    ...{ status: 'waiting', turns: 0 }
  });
  const kit = kitOf(
      game,
      ({ folder: place }) => {
        const job = run.jobs.find(one => one.id === path.basename(place));
        if (job.asked) put(place, { 'src/a/A.ts': 'export const colour = 0x0000ff;\n' });
        else writeAll(place, job);
        return { text: '' };
      },
      {
        async play(job) {
          played.push(job.id);
          const out = path.join(game.dir, 'run/reviews', `${job.id}-${played.length}`),
            version = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: game.project, encoding: 'utf8' }).trim();
          put(out, { 'review.txt': 'Result.\n' });
          return { ...same, ...rest, out, version };
        }
      }
    ),
    playsOf = async () => (await workThrough(game.state, kit), played.splice(0));
  assert.deepEqual(await playsOf(), ['way-01', 'window-last']);
  assert.deepEqual(await playsOf(), []);
  doAct(game.state, 'note', { text: 'Make the boat blue.' }, { wake() {}, stop() {} });
  assert.deepEqual(await playsOf(), ['window-last']);
  // A run of an earlier tool does not say which version it looked at.
  delete run.jobs.find(one => one.id === 'window-last').playedAt;
  assert.deepEqual([await playsOf(), await playsOf()], [['window-last'], []]);
});

test('an agent hears only of what is left to mend', async t => {
  const list = [
      { name: 'home', file: 'home', status: 'different', share: 0.2 },
      { name: 'shop', file: 'shop', status: 'close' }
    ],
    text = 'Result.\n\n# home: different\n- moved\n\n# shop: close\n- a shade\n\n# Changed or dropped\n- the ranking\n';
  const { told } = await walkedGame(t, {
    mend: mended,
    plays: [() => ({ text, screens: { ...same.screens, different: 1, list } }), () => ({})]
  });
  assert.match(told[0].prompt, /# home: different\n- moved/);
  assert.doesNotMatch(told[0].prompt, /a shade|the ranking/);
});

test('whoever compares the code gives an answer to go by, or it is told that nobody did', async t => {
  const game = await begunGame(t, { steps: [] }),
    { run } = game.state,
    looks = [],
    asked = [];
  await workThrough(
    game.state,
    kitOf(
      game,
      ({ folder: work, readOnly, prompt }) => {
        const id = path.basename(work),
          piece = run.jobs.find(one => one.id === id);
        if (!readOnly) {
          const hears = /Another agent compared/.test(prompt);
          if (hears) looks.push(`${id} hears`);
          return (writeAll(work, piece), { text: hears ? 'The fee is back.' : '', session: 's' });
        }
        looks.push(id);
        if (id === 'b') asked.push(prompt);
        if (id === 'a') return { text: 'It all looks fine to me.' };
        const seen = looks.filter(one => one === id).length > 1;
        return {
          text:
            id === 'b' && !seen
              ? '{"findings":[{"what":"The fee is gone.","player":"Nobody pays.","grave":true}]}'
              : '{"findings":[]}'
        };
      },
      { judge: true, workers: 1 }
    )
  );
  assert.deepEqual(looks, ['common', 'a', 'a', 'b', 'b hears', 'b']);
  // Whoever looks a second time begins with what the first one found, and what became of it.
  assert.doesNotMatch(asked[0], /before you/);
  assert.match(
    asked[1],
    /Somebody looked at it before you[^]*- The fee is gone\.[^]*> The fee is back\.[^]*"again":true/
  );
  assert.deepEqual(
    game.state
      .recent()
      .filter(one => one.code === 'judged' && one.job === 'b')
      .map(one => [one.seen, wordsOf(one), wordsOf(one, true)]),
    [
      [
        ['Nobody pays.'],
        'Another AI compared it with the original and found 1 difference, which is mended now. You need not do anything',
        '另一个 AI 拿原代码核对，挑出 1 处不一样，这就改好，你不用管'
      ],
      [[], 'Compared once more: all that was found before is mended', '又核对了一遍：上次挑出的都改好了']
    ]
  );
  assert.equal(
    wordsOf({ code: 'judged', findings: 3, grave: 3, still: 1 }, true),
    '又核对了一遍：上次挑出的还有 1 处没改好，另外找到 2 处。第二遍看得更细，多半是很少见的情形。这就去改，你不用管'
  );
  assert.match(
    wordsOf({ code: 'judged', findings: 3, grave: 3, still: 1 }),
    /1 thing found before is still so, and 2 more came up\./
  );
  assert.deepEqual(
    run.jobs.map(one => [one.id, one.status, one.unread]),
    [
      ['common', 'done', false],
      ['a', 'done', true],
      ['b', 'done', false]
    ]
  );
  assert.match(await reportOf(game), /## Not compared\n\n- a: no other AI/);
});

// Break caught: what another agent found at its last look was mended after that, and the owner of the game was told of 15
// faults that nobody had looked at since. Most of them were mended long ago.
test('what was found at the last look is looked at alone once it was worked on, and at most twice', async t => {
  const FOUND = ['The fee is gone.', 'The map is empty.'].map(what => ({ what, player: `Seen: ${what}`, grave: true })),
    /** Has one part written, while the other agent gives these answers when it looks at the faults alone. */
    through = async answers => {
      const game = await begunGame(t, { steps: [] }),
        { run } = game.state,
        [asked, heard] = [[], []];
      await workThrough(
        game.state,
        kitOf(
          game,
          ({ folder: work, readOnly, prompt }) => {
            const id = path.basename(work);
            if (!readOnly) {
              if (id === 'b') heard.push(prompt);
              return (
                writeAll(
                  work,
                  run.jobs.find(one => one.id === id)
                ),
                { text: '', session: 's' }
              );
            }
            if (id !== 'b') return { text: '{"findings":[]}' };
            if (!/Say which of it is still so/.test(prompt)) return { text: JSON.stringify({ findings: FOUND }) };
            asked.push(prompt);
            return { text: answers.shift() };
          },
          { judge: true, workers: 1 }
        )
      );
      const job = run.jobs.find(one => one.id === 'b'),
        events = game.state.recent().filter(one => one.code === 'confirmed');
      return { game, job, asked, heard, events, looks: run.took.looks.length };
    };
  const { job, asked, heard, events, looks } = await through([
    'So: {"still":[{"number":2,"why":"b/B.ts:3 draws nothing."}]}',
    '{"still":[]}'
  ]);
  assert.deepEqual([job.status, job.doubts, job.checks], ['done', undefined, undefined]);
  assert.match(asked[0], /1\. The fee is gone\.[^]*2\. The map is empty\./);
  assert.match(heard.at(-1), /The map is empty\.[^\n]*It is still so after your last turn: b\/B\.ts:3 draws nothing\./);
  assert.doesNotMatch(heard.at(-1), /The fee is gone/);
  assert.doesNotMatch(asked[1], /The fee is gone/);
  assert.deepEqual(
    events.map(one => wordsOf(one, true)),
    ['回头看了上次挑出的 2 处：还有 1 处没改好，接着改', '回头看了上次挑出的 1 处，都改好了']
  );
  // So short a look says nothing of how long others take.
  assert.equal(looks, 4);

  // It ends there, and what is left is told.
  const still = '{"still":[{"number":1}]}',
    stays = await through([still, still, still]);
  assert.equal(stays.asked.length, 2);
  assert.deepEqual([stays.job.status, stays.job.doubts], ['done', ['Seen: The fee is gone.']]);
  assert.match(
    await reportOf(stays.game),
    /b: another AI found this, and it was still so[^\n]*Seen: The fee is gone\./
  );
  // Where nobody gives an answer to go by, nobody says that it is mended.
  const none = await through(['It all looks fine.']);
  assert.equal(none.asked.length, 1);
  assert.deepEqual(none.job.doubts, ['Seen: The fee is gone.', 'Seen: The map is empty.']);
  // Break caught: nor does anybody say that they have looked.
  assert.equal(none.job.confirms, undefined);
  assert.match(await reportOf(none.game), /b: another AI still found this[^\n]*, and nobody looked again after that/);
  // After one that found some of it still so, a turn was taken that nobody has looked at.
  const then = await through([still, 'It all looks fine.']);
  assert.deepEqual([then.asked.length, then.job.doubts, then.job.confirms], [2, ['Seen: The fee is gone.'], undefined]);
});

// Break caught: a decision that shared three quarters of its words with an earlier one was dropped without a word. Two
// windows that fade in and two levels that last longer were told as one each.
test('two decisions that only sound alike are both noted, and one that says nothing new is not', async t => {
  const game = await begunGame(t, { steps: [] }),
    { run } = game.state,
    says = {
      common: ['任务窗口打开时多了一个淡入动画，原作是直接出现。', '第 3 关的倒计时改成 60 秒，原作是 45 秒。'],
      a: ['商店窗口打开时多了一个淡入动画，原作是直接出现。', '第 5 关的倒计时改成 90 秒，原作是 75 秒。'],
      b: ['原作是直接出现，任务窗口打开时多了一个淡入动画。', '第 3 关的倒计时改成 60 秒']
    };
  await workThrough(
    game.state,
    kitOf(
      game,
      ({ folder: work }) => {
        const id = path.basename(work);
        writeAll(
          work,
          run.jobs.find(one => one.id === id)
        );
        return { text: says[id].map(one => `DECISION: ${one}`).join('\n'), session: 's' };
      },
      { workers: 1 }
    )
  );
  assert.deepEqual(
    run.decisions.map(one => one.text),
    [...says.common, ...says.a]
  );
  assert.equal(game.state.recent().filter(one => one.code === 'decision').length, 4);
});

test('one decision is noted once however it is worded, and what the owner asked for is no decision', async t => {
  const game = await begunGame(t, { steps: [] }),
    { run } = game.state,
    says = {
      common: 'DECISION: With a broken save the game begins anew on the first island.',
      a: 'DECISION: The game begins anew on the first island with a broken save.\nDECISION: 按游戏主人的要求，开始按钮写“出航”。',
      b: 'DECISION: Loading goes on without a picture that is missing.'
    };
  run.notes.push({ text: '开始按钮上的字换成“出航”' });
  run.decisions.push({ job: 'old', text: says.b.slice('DECISION: '.length), undone: true });
  await workThrough(
    game.state,
    kitOf(
      game,
      ({ folder: work }) => {
        const id = path.basename(work);
        writeAll(
          work,
          run.jobs.find(one => one.id === id)
        );
        return { text: says[id], session: 's' };
      },
      { workers: 1 }
    )
  );
  assert.deepEqual(
    run.decisions.slice(1).map(one => [one.job, one.text, one.yours]),
    [
      ['common', 'With a broken save the game begins anew on the first island.', undefined],
      ['a', '按你的要求，开始按钮写“出航”。', true],
      // Somebody took it back once, and now it is so again.
      ['b', 'Loading goes on without a picture that is missing.', undefined]
    ]
  );
  // Nobody is told what they asked for as if somebody else had thought of it.
  assert.deepEqual(
    game.state
      .recent()
      .filter(one => one.code === 'decision')
      .map(one => one.job),
    ['common', 'b']
  );
});

test('the gallery goes once the game opens without it, and nothing that is empty is joined', async t => {
  const gallery = {
      'src/Main.ts': "import { gallery } from './scenes/gallery.ts';\ngallery();\n",
      'src/scenes/gallery.ts': "import { SKINS } from '../skins/all.ts';\nexport const gallery = () => SKINS;\n",
      'src/skins/all.ts': 'export const SKINS = [];\n'
    },
    there = game => Object.keys(gallery).map(name => fs.existsSync(path.join(game.project, name)));
  for (const isWritten of [true, false]) {
    const game = await begunGame(t, { steps: [], files: gallery }),
      { run } = game.state;
    await workThrough(
      game.state,
      kitOf(game, ({ folder: work }) => {
        const piece = run.jobs.find(one => one.id === path.basename(work));
        if (isWritten) writeAll(work, piece);
        return { text: '', session: 's' };
      })
    );
    assert.deepEqual(there(game), [true, !isWritten, !isWritten]);
    if (!isWritten)
      assert.deepEqual(
        run.jobs.map(one => [one.status, one.joined]),
        run.jobs.map(() => ['aside', undefined])
      );
  }
});

test('two pieces that write the same file settle it between them', async t => {
  const game = await begunGame(t, { steps: [] }),
    { run } = game.state,
    shared = 'src/core/Shared.ts',
    told = [];
  let waiting;
  const both = new Promise(go => (waiting = go));
  await workThrough(
    game.state,
    kitOf(game, async ({ folder: work, prompt }) => {
      const id = path.basename(work);
      writeAll(
        work,
        run.jobs.find(one => one.id === id)
      );
      if (id === 'common') return { text: '', session: 's' };
      if (/collide/.test(prompt)) {
        told.push(prompt);
        put(work, { [shared]: 'export const a = 1;\nexport const b = 1;\n' });
      } else {
        put(work, { [shared]: `export const ${id} = 1;\n` });
        // Both have begun before either is joined.
        if (run.jobs.filter(one => one.status === 'writing').length === 2) waiting();
        await both;
      }
      return { text: '', session: 's' };
    })
  );
  assert.ok(run.jobs.every(one => one.status === 'done'));
  assert.equal(told.length, 1);
  assert.match(told[0], /collide in these files[^]*- src\/core\/Shared\.ts/);
  assert.equal(read(game.project, shared), 'export const a = 1;\nexport const b = 1;\n');
});

test('a run that goes on checks what an ended turn left, before it asks an agent again', async t => {
  const game = await begunGame(t),
    { run } = game.state,
    piece = run.jobs[0],
    asked = [];
  const work = await openFolder(game.project, path.join(game.dir, 'work', piece.id), piece.id);
  writePart(game.project, work, piece);
  writeAll(work, piece);
  Object.assign(piece, { status: 'joining', turns: 1, session: 's', next: 'Go on.' });
  const way = run.jobs.find(one => one.id === 'way-01');
  Object.assign(way, { status: 'aside', why: 'x', idle: 5, turns: 30, lost: 3, tried: true, session: 's' });
  for (const job of run.jobs) Object.assign(job, takeUp(job));
  assert.deepEqual([way.status, way.lost, way.tried, way.session], ['waiting', undefined, undefined, undefined]);
  assert.ok(way.most > 30, 'it may take as many turns as before');
  await workThrough(
    game.state,
    kitOf(game, ({ folder: place }) => {
      const id = path.basename(place);
      asked.push(id);
      writeAll(
        place,
        run.jobs.find(one => one.id === id)
      );
      return { text: '' };
    })
  );
  assert.deepEqual([asked.toSorted(), piece.status, piece.turns], [['a', 'b'], 'done', 1]);
  assert.deepEqual(takeUp({ kind: 'feature', status: 'writing', next: 'Go on.' }).next, undefined);
  assert.equal(takeUp({ kind: 'feature', status: 'writing', session: 's' }).unchecked, undefined);
  assert.equal(afresh({ turns: 4 }).most, 34);
});

test('a way that stops in the original is left out, unless the clock or the computer stopped it', () => {
  const files = ['/s/01.mjs', '/s/第二关.mjs', '/s/03.mjs', '/s/04.mjs'],
    failures = [
      '第二关: Error: No "Buy"',
      '03: Error: The time ran out. Pass --seconds',
      '04: page.goto: Page crashed'
    ];
  assert.deepEqual(thatEnd(files, failures), ['/s/01.mjs', '/s/03.mjs', '/s/04.mjs']);
  assert.deepEqual(thatEnd(files), files);
  assert.deepEqual(thatEnd(['/s/01.mjs'], ['Error: No "Buy"']), [], 'one alone is told without its name');
});

test('an agent that cannot work is waited for, and another one takes over', async t => {
  const game = await begunGame(t, { steps: [] }),
    { run } = game.state,
    turns = [];
  run.agents.push({ name: 'Two' });
  const work =
    name =>
    ({ folder: place }) => {
      turns.push(name);
      if (name === 'One') throw new Error('You have hit your usage limit');
      if (turns.length === 2) throw new Error('ECONNRESET');
      writeAll(
        place,
        run.jobs.find(one => one.id === path.basename(place))
      );
      return { text: '' };
    };
  const kit = kitOf(game, work('One'), { workers: 1 });
  kit.agents.push({ kind: 'module', name: 'Two', run: work('Two') });
  await workThrough(game.state, kit);
  assert.ok(run.jobs.every(one => one.status === 'done' && one.turns === 1));
  assert.deepEqual(turns.slice(0, 3), ['One', 'Two', 'Two']);
  assert.equal(run.waiting, undefined);
});

test('what a comparison found is told apart from what an agent need not mend', () => {
  const report = {
    ...rest,
    screens: {
      list: [
        { name: 'a', status: 'different' },
        { name: 'b', status: 'close' },
        { name: 'c', status: 'explained' }
      ]
    },
    sounds: { status: 'different', notes: [{ sound: 'click', kind: 'never' }] },
    shaders: ['same', 'different', 'not compared'].map((status, n) => ({ name: `glow${n}`, status })),
    errors: {
      old: ['error: 404 /rank'],
      new: ['warning: No available adapters.', 'exception: Error: x', 'error: 404 /rank']
    },
    ledger: { unfinished: [{ unit: 'src/A.ts', thing: '3 rule' }] }
  };
  assert.deepEqual(troublesOf(report), [
    ...['error: exception: Error: x', 'different: a', 'sound: click never', 'shader: glow1']
  ]);
  assert.equal(troublesOf(report, { whole: true }).at(-1), 'ledger: src/A.ts > 3 rule');
  // A comparison that left the shaders to another one says nothing of them.
  assert.doesNotMatch(troublesOf({ ...report, shaders: undefined }).join(), /shader/);
});

test('the effects of a game are looked at by themselves in the first comparison and in the last one', () => {
  const jobs = [
    { id: 'boat', kind: 'view' },
    ...['way-a', 'way-b', 'window-long'].map(id => ({ id, kind: 'walk' })),
    { id: 'window-last', kind: 'walk', whole: true }
  ];
  assert.deepEqual(
    jobs.filter(job => mindsShaders(job, jobs)).map(one => one.id),
    ['way-a', 'window-last']
  );
});

test('a run keeps its state, and only one process works on it', t => {
  const dir = folder(t),
    state = openState(path.join(dir, 'run'), { jobs: [] });
  state.change(run => run.jobs.push({ id: 'a' }));
  state.note('stage', { stage: 'tools' });
  state.close();
  fs.appendFileSync(path.join(dir, 'run/events.jsonl'), '{"n":2,"co');
  const again = openState(path.join(dir, 'run'), { jobs: ['never'] });
  assert.deepEqual([again.run.jobs, again.recent().map(one => one.code)], [[{ id: 'a' }], ['stage']]);
  again.close();
  // The parent of this process is alive and not this one.
  put(dir, { 'run/running.json': { pid: process.ppid } });
  assert.throws(() => openState(path.join(dir, 'run')), { code: 'AUTO_RUNNING' });
  put(dir, { 'run/running.json': { pid: 2 ** 22 + 1 } });
  openState(path.join(dir, 'run')).close();
});

test('a migration begins in new folders alone, and never in those of the old project', async t => {
  const root = folder(t, {
      'old/egretProperties.json': '{}',
      'mine/steps/notes.txt': 'my own notes',
      'mine/study/plan.txt': 'my own plan'
    }),
    at = (...names) => path.join(root, ...names),
    refused = async (options, code) =>
      assert.rejects(autoMigrate({ source: at('old'), ...options }), error => error.code === code);
  await refused({ out: at('mine') }, 'AUTO_OUTPUT');
  await refused({ out: at('new'), run: at('mine') }, 'AUTO_OUTPUT');
  await refused({ out: at('new'), run: at('new', 'run') }, 'AUTO_OUTPUT');
  await refused({ out: at('old', 'new') }, 'AUTO_OUTPUT');
  await refused({ out: at('new'), run: at('old', 'run') }, 'AUTO_OUTPUT');
  await refused({ source: at('mine'), out: at('new') }, 'AUTO_ARGUMENTS');
  assert.equal(fs.readFileSync(at('mine/steps/notes.txt'), 'utf8'), 'my own notes');
  assert.deepEqual(fs.readdirSync(root).sort(), ['mine', 'old']);
  assert.deepEqual(fs.readdirSync(at('old')), ['egretProperties.json']);
});

test('a migration that stopped at its plan goes on with the same command', () => {
  const planned = optionsNow({ source: '/old', out: '/new', workers: 3 }, { until: 'plan', source: '/other' });
  assert.deepEqual(planned, { source: '/old', out: '/new', workers: 3, until: 'plan' });
  assert.deepEqual(optionsNow(planned, { workers: undefined, effort: 'high', until: undefined }), {
    ...{ source: '/old', out: '/new', workers: 3, effort: 'high' }
  });
});

test('every event has words in both languages', () => {
  const sources = ['jobs', 'run', 'turns', 'acts'].map(name =>
      fs.readFileSync(new URL(`../../tools/egret-migrate/auto/${name}.mjs`, import.meta.url), 'utf8')
    ),
    codes = [...sources.join('\n').matchAll(/state\.note\('([\w-]+)'/g)].map(([, code]) => code);
  assert.ok(codes.length > 20);
  const event = {
    ...{ text: 'x', cause: 'quota', stage: 'write', agent: 'One', was: 'Two', minutes: 5, names: ['01'] },
    ...{ agents: ['One', 'Two'], by: ['The shop', '商店'] }
  };
  for (const code of codes) assert.notEqual(wordsOf({ code, ...event }, true), code);
  assert.equal(
    wordsOf({ code: 'checked', open: 3, types: 2, ledger: 1, turn: 1 }),
    'turn 1: the checks found 2 mistakes in the code, 1 thing of the original not done yet. It goes on mending'
  );
  assert.equal(
    wordsOf({ code: 'checked', open: 3, types: 2, ledger: 1, turn: 1 }, true),
    '第 1 轮：检查出 2 处代码写错，1 件原作会做的事还没做，接着改'
  );
});

test('the page opens with its key alone, and shows only what belongs to it', async t => {
  const dir = folder(t, {
      'run/reviews/a-1/index.html': '<p>',
      'run/report.md': 'R',
      'run/report.html': '<p>R',
      'run/secret.json': '{}',
      'run/wing/wing.log': ''
    }),
    state = openState(path.join(dir, 'run'), { jobs: [] }),
    acts = [],
    server = await serveRun(state, { act: (what, body) => void acts.push([what, body]) }),
    { port, search } = new URL(server.url);
  t.after(() => {
    server.close();
    state.close();
  });
  const ask = (address, { method = 'GET', headers = {}, body } = {}) =>
    new Promise((resolve, reject) => {
      const request = http.request({ host: '127.0.0.1', port, path: address, method, headers }, response => {
        let text = '';
        response
          .on('data', part => (text += part))
          .on('end', () => resolve({ status: response.statusCode, text, cookie: response.headers['set-cookie']?.[0] }));
      });
      request.on('error', reject);
      request.end(body);
    });
  assert.equal((await ask('/')).status, 403);
  assert.equal((await ask('/?key=wrong')).status, 403);
  const page = await ask(`/${search}`);
  assert.deepEqual([page.status, /HttpOnly; SameSite=Strict/.test(page.cookie)], [200, true]);
  const cookie = page.cookie.split(';')[0];
  for (const place of ['/words.mjs', '/app.mjs', '/style.css', '/'])
    assert.equal((await ask(place, { headers: { cookie } })).status, 200);
  assert.equal((await ask('/words.mjs', { headers: { cookie, host: `evil.example:${port}` } })).status, 403);
  assert.equal((await ask('/files/reviews/a-1/index.html', { headers: { cookie } })).text, '<p>');
  assert.equal((await ask('/files/report.md', { headers: { cookie } })).text, 'R');
  assert.equal((await ask('/files/report.html', { headers: { cookie } })).text, '<p>R');
  for (const place of ['secret.json', 'run.json', 'reviews/../secret.json', '..%2F..%2Fetc/passwd', 'wing/wing.log'])
    assert.equal((await ask(`/files/${place}`, { headers: { cookie } })).status, 404, place);
  const body = JSON.stringify({ act: 'note', text: 'Hello' });
  assert.equal((await ask('/do', { method: 'POST', body })).status, 403);
  assert.equal(
    (await ask('/do', { method: 'POST', body, headers: { cookie, origin: 'http://evil.example' } })).status,
    403
  );
  assert.equal((await ask('/do', { method: 'POST', body, headers: { cookie } })).status, 200);
  assert.deepEqual(acts, [['note', { text: 'Hello' }]]);
});

test('steps go with what they import, and what they share is no way of its own', async t => {
  const given = folder(t, {
      'far.mjs': 'export const far = 1;\n',
      'ways/boss.mjs': "import { enter } from './veteran.mjs';\nexport default player => enter(player);\n",
      'ways/sort.mjs':
        "import { enter } from './veteran.mjs';\nvar sort_default = enter;\nexport {\n  sort_default as default\n};\n",
      'ways/veteran.mjs':
        "// export default is what a way has, and this is none.\nimport save from './saves/old.json' with { type: 'json' };\nexport const storage = save;\nexport const enter = async player => player.shot('home');\n",
      'ways/saves/old.json': { coins: 7 },
      'ways/not-needed.mjs': 'export default async () => {};\n',
      'ways/lost.mjs': "import '../far.mjs';\nexport default async () => {};\n",
      'other/boss.mjs': 'export default async () => {};\n'
    }),
    at = name => path.join(given, name),
    steps = path.join(given, 'steps'),
    shots = [];
  copyWays([at('ways/boss.mjs'), at('ways/sort.mjs')], steps);
  assert.deepEqual(fs.readdirSync(steps).sort(), ['boss.mjs', 'saves', 'sort.mjs', 'veteran.mjs']);
  assert.deepEqual(
    waysIn(steps).map(file => path.basename(file)),
    ['boss.mjs', 'sort.mjs']
  );
  await playConfined(path.join(steps, 'boss.mjs'), { name: 'boss', shot: async name => void shots.push(name) });
  assert.deepEqual(shots, ['home']);
  assert.throws(() => copyWays([at('ways/lost.mjs')], path.join(given, 'a')), {
    code: 'AUTO_ARGUMENTS',
    message: /can only read the folder they lie in/
  });
  assert.throws(() => copyWays([at('ways/boss.mjs'), at('other/boss.mjs')], path.join(given, 'b')), {
    code: 'AUTO_ARGUMENTS',
    message: /Two of the steps files are called boss\.mjs/
  });
  assert.deepEqual(waysIn(path.join(given, 'nowhere')), []);
  // A comparison names its ways plainly, and so are the copies.
  fs.writeFileSync(at('ways/last boss (2).mjs'), 'export default async () => {};\n');
  copyWays([at('ways/last boss (2).mjs')], path.join(given, 'c'));
  assert.deepEqual(fs.readdirSync(path.join(given, 'c')), ['last_boss_2_.mjs']);
});

test('steps that nobody read play through the player, and reach nothing else', async t => {
  const dir = folder(t, {
      'secret.txt': 'secret',
      'steps/way.mjs': `import { near } from './other.mjs';
export const query = 'seed=7';
export default async player => {
  await player.until(near);
  const { place, away } = await player.find('Shop');
  await player.tap(...away(2, 1));
  await player.state('coins', () => 60);
  await player.part('shop', async () => { await player.tapOn('gone'); });
  await player.page.keyboard.press('Enter');
  return player.page.context ? 'reached' : undefined;
};`,
      'steps/other.mjs': "export const near = { text: 'Go', near: 'Shop' };",
      'steps/reads.mjs':
        "import fs from 'node:fs';\nfs.readFileSync(new URL('../secret.txt', import.meta.url));\nexport default () => {};",
      'steps/starts.mjs':
        "import { execSync } from 'node:child_process';\nexport default async () => { execSync('id'); };",
      'steps/fails.mjs': "export default async player => {\n  await player.tapOn('gone');\n};",
      'steps/who.mjs': 'export default async player => { await player.tap(process.pid); };'
    }),
    calls = [],
    note =
      name =>
      async (...args) =>
        void calls.push([name, ...args]),
    player = {
      ...{ name: 'old', until: note('until'), tap: note('tap') },
      async tapOn() {
        throw new Error('Nothing on the stage shows "gone".');
      },
      find: async () => ({ place: [10, 20], away: (x, y) => [10 + 2 * x, 20 + 3 * y] }),
      state: note('state'),
      async part(label, run) {
        await run().catch(error => calls.push(['part', label, error.message]));
      },
      page: { keyboard: { press: note('key') } }
    };
  assert.deepEqual(await exportsOf(path.join(dir, 'steps/way.mjs')), {
    ...{ plays: true, query: 'seed=7', storage: undefined }
  });
  await playConfined(path.join(dir, 'steps/way.mjs'), player);
  assert.deepEqual(calls[0], ['until', { text: 'Go', near: 'Shop' }]);
  assert.deepEqual(calls[1], ['tap', 14, 23]);
  // A function for the page goes over as its text.
  assert.deepEqual([calls[2][1], eval(calls[2][2])], ['coins', 60]);
  assert.deepEqual(calls.slice(3), [
    ['part', 'shop', 'Nothing on the stage shows "gone".'],
    ['key', 'Enter']
  ]);
  await assert.rejects(exportsOf(path.join(dir, 'steps/reads.mjs')), /access|permission/i);
  await assert.rejects(playConfined(path.join(dir, 'steps/starts.mjs'), player), /access|permission/i);
  const failed = await playConfined(path.join(dir, 'steps/fails.mjs'), player).catch(error => error);
  assert.match(failed.stack, /gone[^]*fails\.mjs:2/);
  // Its process is gone before anyone goes on: Windows keeps the folder of one that still ends from being cleared.
  await playConfined(path.join(dir, 'steps/who.mjs'), player);
  assert.throws(() => process.kill(calls.at(-1)[1], 0), { code: 'ESRCH' });
  // A review plays many at a time. Node warns the user where each of them listens for itself how the command ends.
  const before = process.listenerCount('exit'),
    many = Array.from({ length: 12 }, () => playConfined(path.join(dir, 'steps/way.mjs'), player));
  assert.ok(process.listenerCount('exit') <= before + 1);
  await Promise.all(many);
  while (process.listenerCount('exit') > before) await new Promise(resolve => setTimeout(resolve, 10));
});

test('the exploration names things as a player sees them, and writes its ways as steps', () => {
  const label = (n, text, at) => ({ n, class: 'eui.Label', text, at, ink: at }),
    row = (n, name, price, y) => ({
      ...{ n, class: 'ShopItem', at: [0, y, 700, 100] },
      children: [
        label(n + 1, name, [20, y + 20, 200, 30]),
        {
          ...{ n: n + 2, class: 'eui.Button', at: [500, y + 20, 150, 60] },
          children: [label(n + 3, 'Buy', [540, y + 30, 60, 30]), label(n + 4, String(price), [600, y + 30, 40, 30])]
        }
      ]
    }),
    told = {
      stage: [720, 1280],
      view: [0, 0, 720, 1280],
      tree: {
        ...{ n: 0, class: 'egret.Stage', at: [0, 0, 720, 1280] },
        children: [
          row(10, 'Lamp oil', 40, 100),
          row(20, 'Silk', 80, 300),
          { n: 30, class: 'eui.Image', at: [640, 20, 60, 60], picture: 'close_png' }
        ]
      }
    };
  // A price is no name, and every row has a button that says the same.
  assert.deepEqual(nameOnStage(told, 22), { text: 'Buy', near: 'Silk' });
  assert.deepEqual(nameOnStage(told, 30), { picture: 'close_png' });
  assert.equal(nameOnStage(told, 99), null);

  const tap = what => ({ kind: 'tap', what }),
    [steps] = stepsOf(
      [
        {
          ...{
            fresh: 2,
            finds: ['home', 'shop'],
            shots: [
              { at: 0, name: 'home' },
              { at: 2, name: 'shop' }
            ]
          },
          path: [
            tap('Shop'),
            { kind: 'watch', frames: 30 },
            { kind: 'watch', frames: 10 },
            tap({ text: 'Buy', near: 'Silk' })
          ]
        },
        { fresh: 0, finds: [], shots: [], path: [tap('Shop')] }
      ],
      [{ order: 0, words: ['Day 3', 'Lantern Quay'] }]
    );
  assert.deepEqual([steps.name, steps.screens], ['01-shop', ['home', 'shop']]);
  assert.deepEqual(steps.text.match(/player\.\w+\(.*\)/g), [
    'player.until("Lantern Quay", { within: 1800 })',
    'player.step(40)',
    'player.shot("home")',
    'player.tapOn("Shop")',
    'player.step(30)',
    'player.shot("shop")',
    'player.step(10)',
    'player.tapOn({"text":"Buy","near":"Silk"})',
    "player.shot('end')"
  ]);
  assert.deepEqual(tapsIn(steps.text), ['Shop', 'Buy']);
  assert.deepEqual(pressedIn(steps.text), { home: '', shop: 'Shop', end: 'Buy' });
  assert.equal(framesIn(steps.text), 240 + 1800 * 0 + 40 + 30 + 10 + 3 * 44 + 3 * 24);
});

test('a way through the game has a name that people understand', () => {
  for (const [line, about] of [
    ['// 一盏灯笼也没点到的一局：0 分、没有星星。', '一盏灯笼也没点到的一局'],
    ['// A return after a day. The save is of yesterday.', 'A return after a day'],
    ['//Back at 12:30', 'Back at 12:30'],
    // What programs write there is for programs.
    ['// SPDX-License-Identifier: Apache-2.0', undefined],
    ['// Found by `egret-migrate study --explore`. The same steps', undefined],
    ['// steps/start.mjs', undefined],
    ['export default async player => {}; // Not this', undefined]
  ])
    assert.equal(aboutIn(`${line}\nexport default 1;`), about);
  assert.equal(aboutIn(`// ${'x'.repeat(200)}`).length, 80);
  const found = [
    '// Found by `egret-migrate study --explore`. The same steps play the original and the new game.',
    ...[
      '  await player.shot("home");',
      '  await player.tapOn({"picture":"close_png"});',
      '  await player.shot("shut");'
    ],
    ...['  await player.tapOn({"picture":"frame","near":"Shop"});', "  await player.shot('end');"]
  ].join('\n');
  // A picture without words beside it has no name for people, and what an agent wrote is no plain list.
  assert.deepEqual(pressedIn(found), { home: '', shut: null, end: 'Shop' });
  assert.deepEqual(pressedIn(found.replace('Found by', 'Written by')), {});
  assert.deepEqual(tapsIn(found), ['Shop']);
  const taps = ['A', 'B', 'C'];
  assert.equal(nameOfWay({ name: '02-more', about: 'A lost round', taps }), 'A lost round');
  assert.equal(nameOfWay({ name: '02-more', taps }, true), 'A → B → C');
  assert.equal(nameOfWay({ name: '02-more', taps: [...taps, 'D', 'E'] }, true), 'A → B → C → D …');
  assert.deepEqual([nameOfWay({ name: '02-more' }, true), nameOfWay({ name: '02-more' })], ['第 2 条走法', 'Way 2']);
  assert.equal(nameOfWay({ name: 'boss' }, true), 'boss');
  const another = more => nameOfJob({ id: 'w', kind: 'walk', names: ['w'], view: '390x844', ...more }, true);
  assert.deepEqual([another({ density: 3 }), another()], ['换成手机屏幕（390×844）', '换成更长的屏幕（390×844）']);
  assert.deepEqual(
    ['720x1560', '1560x720'].map(view => another({ view, turned: true })),
    ['先横着打开再竖过来的屏幕（720×1560）', '先竖着打开再横过来的屏幕（1560×720）']
  );
});

test('ways that begin alike go by what sets them apart', () => {
  const begin = ['Start', 'Skip', 'Name'],
    ways = nameWays({
      '01-shop': { taps: [...begin, 'Shop', 'Buy', 'Shop', 'Oil'] },
      '02-shop': { taps: [...begin, 'Shop', 'Sell', 'All'] },
      '03-map': { taps: [...begin, 'Map'] },
      '04-map': { taps: [...begin, 'Map'] },
      'x-lost': { about: 'A lost round', taps: [...begin, 'Map'] },
      '05-more': { taps: [] }
    }),
    name = way => nameOfWay({ name: way, ...ways[way] }, true);
  assert.deepEqual(Object.keys(ways).map(name), [
    'Shop → Buy → Oil',
    'Shop → Sell → All',
    'Skip → Name → Map',
    'Skip → Name → Map（第 2 条）',
    'A lost round',
    '第 5 条走法'
  ]);
  assert.equal(nameOfWay({ name: '04-map', ...ways['04-map'] }), 'Skip → Name → Map (2)');
  // Once another way comes, the same one may need other words, or no number any more.
  delete ways['03-map'];
  nameWays(ways);
  assert.equal(name('04-map'), 'Skip → Name → Map');
  // A whole letter may stand on what is pressed.
  assert.deepEqual(tapsIn(`player.tapOn("Dear keeper,\\nthe lamp is new")`), ['Dear keeper,\\nt…']);
});

test('what agrees is one line for whoever reads along, and not three', () => {
  const news = event => isNews({ job: 'way-01', ...event });
  assert.deepEqual(
    [
      { code: 'begins' },
      { code: 'played', open: 0 },
      { code: 'agrees', same: 5 },
      { code: 'played', open: 2 },
      { code: 'begins', job: 'common' }
    ].map(news),
    [false, false, true, true, true]
  );
  assert.equal(wordsOf({ code: 'agrees', same: 5 }, true), '5 幅画面和声音都和原作一致');
  assert.equal(wordsOf({ code: 'agrees', same: 0 }, true), '和原作一致');
  assert.equal(wordsOf({ code: 'mended' }, true), '改好了，两边再玩一遍看看');
  assert.equal(wordsOf({ code: 'agrees', same: 1 }), '1 screen and all sounds are like the original');
  assert.match(wordsOf({ code: 'anew' }, true), /换个办法再试/);
  assert.match(wordsOf({ code: 'anew', agent: 'Codex' }, true), /换 Codex 用别的办法再试/);
});

test('the owner takes a difference as it is, or has something changed, while the run goes on', async t => {
  const game = await begunGame(t),
    { state } = game,
    { run } = state,
    told = [],
    key = '01: home';
  run.screens = { [key]: { way: '01', name: key, old: 'study/pictures/home.png', status: 'old' } };
  const act = (what, body) => doAct(state, what, body, { wake() {}, stop() {} }),
    differs = { screens: { ...same.screens, same: 0, different: 1 } };
  await workThrough(
    state,
    kitOf(
      game,
      ({ folder: work, prompt }) => {
        const id = path.basename(work);
        told.push([id, prompt]);
        if (id === 'way-01') act('accept', { screen: key, text: 'The moon is larger now.' });
        else if (id === 'wish-1') put(work, { 'src/a/A.ts': 'export const done = 3;\n' });
        else
          writeAll(
            work,
            run.jobs.find(one => one.id === id)
          );
        return { text: '' };
      },
      {
        async play(job) {
          const out = path.join(game.dir, 'run/reviews', `${job.id}-${job.plays ?? 0}`);
          put(out, { 'review.txt': 'Result.\n' });
          // Both games never look the same here.
          const list = [
            { name: 'home', steps: '01', file: 'home', status: 'different', share: 0.2, mark: 'diff-home.png' }
          ];
          if (job.id === 'way-01' && job.plays === 1) act('change', { screen: key, text: 'Make the boat blue.' });
          return { ...structuredClone({ ...same, ...rest, ...differs }), screens: { ...differs.screens, list }, out };
        }
      }
    )
  );
  const of = id => run.jobs.find(one => one.id === id);
  assert.deepEqual([of('way-01').status, of('way-01').turns], ['done', 1]);
  // What the owner asked for goes to an agent in the owner's words, and is not held against the original.
  assert.deepEqual([of('wish-1').status, of('wish-1').turns], ['done', 1]);
  assert.match(
    told.find(([id]) => id === 'wish-1')[1],
    /Its owner looked at the new game and says: “Make the boat blue\.”/
  );
  assert.equal(read(game.project, 'src/a/A.ts'), 'export const done = 3;\n');
  const screen = run.screens[key];
  assert.deepEqual([screen.status, screen.mark], ['explained', 'reviews/wish-1-1/diff-home.png']);
  await handOver(state, { project: game.project, blank: game.blank, language: 'en' });
  const { differences } = JSON.parse(read(game.project, 'design/ledger.json'));
  assert.deepEqual(differences, { [key]: 'Make the boat blue.' });

  // Something that was set aside begins anew, with what was said.
  Object.assign(of('b'), { status: 'aside', why: 'x', session: 's', idle: 5 });
  act('again', { job: 'b', text: 'Leave the ranking out.' });
  assert.deepEqual([of('b').status, of('b').session, run.notes.at(-1).job], ['waiting', undefined, 'b']);
  run.questions.push({ job: 'a', text: 'Keep it?' }, { job: 'b', text: 'And this?' });
  act('answer', { question: 1, text: 'No' });
  assert.deepEqual([run.questions[1].answer, run.notes.at(-1).text], ['No', 'And this? — No']);
  assert.equal(of('wish-2'), undefined, 'whoever is still to begin hears it');
  // The one who asked is done, so somebody has to do what the answer says.
  act('answer', { question: 0, text: 'Yes' });
  assert.deepEqual(
    [of('wish-2').question, of('wish-2').asked, of('wish-2').needs, of('wish-2').steps],
    ['Keep it?', 'Yes', ['a'], ['01.mjs']]
  );
  // What only a phone shows otherwise holds up the look through that window.
  run.jobs.push({ id: 'window-phone', kind: 'walk', view: '390x844', names: ['390x844'], status: 'aside' });
  Object.assign(run.screens[key], { status: 'same', elsewhere: { job: 'window-phone', status: 'different' } });
  act('accept', { screen: key });
  assert.deepEqual([of('window-phone').status, of('way-01').status], ['waiting', 'done']);
  act('pause', {});
  assert.equal(run.paused, true);
  for (const [what, body] of [
    ['accept', { screen: 'none' }],
    ['change', { screen: key, text: ' ' }],
    ['constructor', {}]
  ])
    assert.throws(() => act(what, body), what);
});

test('whatever the owner says while the work goes on is heard by whoever can do it', async t => {
  const game = await begunGame(t),
    { state } = game,
    { run } = state,
    told = [],
    act = (what, body) => doAct(state, what, body, { wake() {}, stop() {} }),
    toldTo = id => told.filter(([one]) => one === id).map(([, prompt]) => prompt);
  run.options.language = 'zh-CN';
  // It was stopped before a turn, and goes on with a word for the agents.
  Object.assign(run.jobs[0], { next: 'Go on with it.', turns: 1, session: 's' });
  run.notes.push({ text: 'No new sounds.' });
  let said = false;
  await workThrough(
    state,
    kitOf(game, ({ folder: work, prompt }) => {
      const id = path.basename(work),
        piece = run.jobs.find(one => one.id === id);
      told.push([id, prompt]);
      if (!piece.asked) writeAll(work, piece, `export const done = ${piece.turns + 1};\n`);
      if (id !== 'a') return { text: '' };
      // It has begun already, and what comes now is not in its words.
      if (!said) act('note', { text: 'Write the title in Chinese.' });
      said = true;
      return { text: 'DECISION: The back key closes a window.' };
    })
  );
  const of = id => run.jobs.find(one => one.id === id);
  assert.match(toldTo('common')[0], /^Go on with it\.[^]*The owner of the game says[^]*- No new sounds\./);
  assert.equal(toldTo('a').length, 2);
  assert.match(
    toldTo('a')[1],
    /Nothing: every check passed\.[^]*The owner of the game says[^]*- Write the title in Chinese\./
  );
  assert.match(toldTo('b').join('\n'), /Write the title in Chinese\./, 'however far it was');
  // The common layer was done when it was said, so that takes somebody of its own.
  assert.deepEqual(
    [of('wish-1').asked, of('wish-1').maybe, of('wish-1').status],
    ['Write the title in Chinese.', true, 'done']
  );
  assert.equal(toldTo('common').length, 1);

  // What was decided can be taken back, and is no difference on purpose any more.
  act('undo', { decision: 0 });
  assert.deepEqual([of('wish-2').needs, of('wish-2').back], [['a'], true]);
  assert.match(of('wish-2').asked, /照原作的来：The back key closes a window\.$/);
  assert.throws(() => act('undo', { decision: 0 }), /never decided/);
  const report = await reportOf(game);
  assert.doesNotMatch(read(game.project, 'design.md') + report, /back key/);
  // Whoever clicked there finds it among what they asked for, and nowhere else.
  assert.deepEqual(read(state.folder, 'report.html').match(/[^<>]*back key[^<>]*/g), [
    '照原作的来：The back key closes a window — not begun'
  ]);
});

test('the owner can go on asking after all is done, and a new name reaches whatever holds the old one', async t => {
  const game = await begunGame(t, {
      files: {
        'wing.game.json': { title: 'Game', size: [720, 1280] },
        'release.json': { name: { zh: 'Game', en: 'Game' }, version: '1.0.0' }
      }
    }),
    { state } = game,
    { run } = state,
    told = [],
    kit = kitOf(game, ({ folder: work, prompt }) => {
      const piece = run.jobs.find(one => one.id === path.basename(work));
      if (!piece.asked) return (writeAll(work, piece), { text: '' });
      told.push(prompt);
      return { text: 'Nothing in the code holds it.\nTITLE: Lantern Quay' };
    }),
    names = () =>
      ['wing.project.json', 'wing.game.json', 'release.json'].map(name => {
        const { title, name: named } = JSON.parse(read(game.project, name));
        return title ?? named;
      });
  await workThrough(state, kit);
  await reportOf(game);
  assert.deepEqual(names(), [undefined, 'Game', { zh: 'Game', en: 'Game' }], 'it keeps the name that it came with');
  assert.ok(run.jobs.every(one => one.status === 'done'));
  doAct(state, 'note', { text: 'Call it Lantern Quay.' }, { wake() {}, stop() {} });
  await workThrough(state, kit);
  assert.match(told[0], /a line `TITLE: …`/);
  // Break caught: the name was another one, and the report said that nothing had to be changed for it.
  assert.deepEqual([run.jobs.at(-1).status, run.jobs.at(-1).met, told.length], ['done', true, 1]);
  assert.equal(run.title, 'Lantern Quay');
  assert.match(await reportOf(game), /^# Lantern Quay: how the migration went/);
  const both = { zh: 'Lantern Quay', en: 'Lantern Quay' };
  assert.deepEqual(names(), ['Lantern Quay', 'Lantern Quay', both]);
  // The other settings stay, and so does a name that somebody writes there later.
  assert.deepEqual(JSON.parse(read(game.project, 'wing.game.json')).size, [720, 1280]);
  put(game.project, { 'wing.game.json': { title: 'Quay' } });
  await reportOf(game);
  assert.equal(names()[1], 'Quay');
});

test('whoever watches sees one way at a time, and how much of all of them is played', async t => {
  const place = path.join(folder(t), 'live'),
    live = createLive(place),
    devtools = { send: async () => ({ data: Buffer.from('picture').toString('base64') }) },
    moved = (way, name, done) => way.moved(name, done, devtools, { width: 100, height: 200 }, 1),
    told = async () => {
      await new Promise(go => setTimeout(go, 200));
      return JSON.parse(fs.readFileSync(path.join(place, 'now.json'), 'utf8'));
    },
    first = live.way(0, 2, 100),
    second = live.way(1, 2, 100);
  await moved(first, 'old', 50);
  await moved(second, 'old', 90);
  first.did('old', { text: 'Buy' });
  second.did('old', { text: 'Sail' });
  assert.deepEqual(((one = {}) => [one.did, one.part, one.size])(await told()), ['Buy', 0.25, [100, 200]]);
  await moved(first, 'new', 100);
  // The original plays a third time, to tell chance from change. Nobody has to see that.
  first.over('old');
  first.over('new');
  await moved(first, 'again', 10);
  second.did('old', { text: 'Sail' });
  assert.equal((await told()).did, 'Buy');
  await new Promise(go => setTimeout(go, 500));
  await moved(second, 'old', 95);
  await moved(second, 'new', 95);
  second.did('old', { text: 'Sail' });
  const last = await told();
  assert.equal(last.did, 'Sail');
  assert.ok(last.part > 0.9, `${last.part}`);
});
