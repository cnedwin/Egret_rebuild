// SPDX-License-Identifier: Apache-2.0
// What `auto`, `guard` and `web` are to somebody who has never used them: which folders they mean when none is named, what the
// help says, and what the terminal says when something is missing, wrong or done. A program that calls them reads JSON.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { lastLines, placeOf } from '../../tools/egret-migrate/auto/command.mjs';
import { calledAs, helpOf, quotedPlace, startsWing, withHelp } from '../../tools/egret-migrate/auto/say.mjs';
import { createTerminal, cut, nowWords } from '../../tools/egret-migrate/auto/terminal.mjs';
import { nameOfJob, wordsOf } from '../../tools/egret-migrate/auto/words.mjs';
import { rm } from '../../tools/egret-migrate/files.mjs';

const AUTO = new URL('../../tools/egret-migrate/auto/', import.meta.url),
  BIN = fileURLToPath(new URL('../bin.mjs', AUTO)),
  isChinese = text => /\p{Script=Han}/u.test(text);

function put(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}
function folder(t, files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-people-')));
  t.after(() => rm(dir));
  put(dir, files);
  return dir;
}

/**
 * Runs the command. `node` is the version that it finds, `env` what it finds otherwise, and a `terminal` in a language is
 * one somebody sits at.
 */
function run(args, { cwd, env, node, terminal, language = terminal }) {
  const before = [
    ...(node
      ? [`Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '${node}' } });`]
      : []),
    ...(terminal ? ['process.stderr.isTTY = process.stdout.isTTY = true;'] : []),
    ...(language
      ? [
          `const { resolvedOptions } = Intl.DateTimeFormat.prototype;
          Intl.DateTimeFormat.prototype.resolvedOptions = function () {
            return { ...resolvedOptions.call(this), locale: '${language}' };
          };`
        ]
      : [])
  ].join('\n');
  return spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(before)}`, BIN, ...args], {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8'
  });
}

test('whoever names no folder means the one they are in', t => {
  const dir = folder(t, {
      // Something that was cut off is no migration of anybody.
      'torn/run.json': '{ "options": ',
      'boats/egretProperties.json': '{}',
      'boats/src/Main.ts': '',
      'other/egretProperties.json': '{}',
      'new-migration/run.json': '{}',
      'new/wing.project.json': '{}'
    }),
    at = name => path.join(dir, name);
  assert.deepEqual(placeOf({}, at('boats')), { source: at('boats'), out: at('boats-egret7') });
  assert.deepEqual(placeOf({ out: at('elsewhere') }, at('boats')), { source: at('boats'), out: at('elsewhere') });
  assert.deepEqual(placeOf({ source: at('boats') }, dir), { source: at('boats'), out: at('boats-egret7') });
  // In the new project it is the migration that made it.
  assert.deepEqual(placeOf({}, at('new')), { out: at('new') });
  assert.deepEqual(placeOf({}, at('new-migration')), { run: at('new-migration') });
  // Whoever only looks at a migration needs no old project for it.
  assert.deepEqual(placeOf({ show: true, out: at('x') }, at('new')), {});
  // One that was begun knows its old project, whatever folder somebody is in now.
  assert.deepEqual(placeOf({ out: at('new') }, at('other')), {});
  assert.deepEqual(placeOf({ run: at('x') }, dir), {});
  assert.deepEqual(placeOf({ source: at('boats'), out: at('x') }, dir), {});
  for (const [given, here, about] of [
    [{}, dir, /--source/],
    [{ source: at('new') }, at('boats'), /new/],
    [{}, at('boats/src'), /--source/]
  ])
    assert.throws(
      () => placeOf(given, here),
      error => error.code === 'MIGRATE_ARGUMENTS' && about.test(error.message) && isChinese(error.chinese)
    );
  // One folder too high, it says where to go.
  put(dir, { 'games/my boats/egretProperties.json': '{}' });
  const refusal = here => {
    try {
      return placeOf({}, at(here));
    } catch (error) {
      return error;
    }
  };
  assert.match(refusal('games').message, /run cd "my boats", and then the same command\.$/);
  assert.match(refusal('games').chinese, /先运行 cd "my boats"，再运行同一条命令。$/);
  assert.match(refusal('.').chinese, /它下面有这几个：boats、other。$/);
});

test('what a command says when it stops comes with what is known about it, in the language of the user', () => {
  const [english, chinese] = withHelp('There is no egret.js.', 'PORT_MODULES_MISSING');
  assert.match(english, /^There is no egret\.js\.\nWhat to do: Run egret build -e/);
  assert.match(chinese, /^原因：.*工程里没有副本.*\n怎么办：.*egret build -e.*\n原话：There is no egret\.js\.$/);
  // Neither the marks of the page nor its links mean anything in a terminal.
  for (const text of [english, chinese]) assert.doesNotMatch(text, /`|\]\(/);
  assert.deepEqual(withHelp('Oh.', 'NOBODY_KNOWS'), ['Oh.', '原话：Oh.']);
  assert.deepEqual(withHelp('Oh.'), ['Oh.', '原话：Oh.']);
});

test('the help names every option, and each one that it names is there', t => {
  const cwd = folder(t),
    optionsIn = text => new Set(text.match(/--[a-z][a-z\d-]*/g)),
    all = run(['--help'], { cwd }).stdout;
  // What most people need stands before the list of all commands.
  assert.ok(all.split('\negret-migrate ')[0].includes(`${calledAs()} auto`));
  for (const command of ['auto', 'guard', 'web'])
    for (const chinese of [false, true]) {
      const known = optionsIn(all.split('\n').find(one => one.startsWith(`egret-migrate ${command} `))),
        text = helpOf(command, chinese, 'AUTO.md');
      assert.deepEqual([...optionsIn(text)].sort(), [...known].sort(), `${command}, ${chinese}`);
      for (const line of text.split('\n')) assert.ok(line.length <= 120, line);
      assert.equal(isChinese(text), chinese);
    }
  const { stdout } = run(['auto', '--help'], { cwd, language: 'zh-CN' });
  assert.ok(stdout.includes(`在旧工程的文件夹里运行：\n  ${calledAs()} auto\n`));
  assert.ok(fs.existsSync(/全部说明：(.*)/.exec(stdout)[1]));
});

test('somebody at a terminal is told in words what is wrong, and a program in JSON', t => {
  const cwd = folder(t);
  for (const [args, code, zh, en] of [
    [
      ['auto'],
      'MIGRATE_ARGUMENTS',
      /^这个文件夹里没有能重写的旧工程：白鹭 5 的工程里有 egretProperties\.json/,
      /^This folder holds no old project that can be moved: a project of Egret 5 has an egretProperties\.json/
    ],
    [['auto', '--sorce', 'x'], 'ERR_PARSE_ARGS_UNKNOWN_OPTION', /^--sorce 写得不对.*--help/, /--sorce/],
    [['guard'], 'GUARD_INPUT', /没有 Egret Wing 的工程/, /no project of Egret Wing/],
    [['web'], 'WEB_INPUT', /没有 Egret Wing 的工程/, /no project of Egret Wing/],
    [['atuo'], 'MIGRATE_ARGUMENTS', /^没有 atuo 这条命令.*egret-migrate auto/, /no command "atuo"/]
  ]) {
    const [chinese, english, program] = [
      run(args, { cwd, terminal: 'zh-CN' }),
      run(args, { cwd, terminal: 'en-US' }),
      run(args, { cwd, language: 'zh-CN' })
    ];
    for (const { status, stdout } of [chinese, english, program]) assert.deepEqual([status, stdout], [1, '']);
    assert.match(chinese.stderr, zh);
    assert.match(chinese.stderr, new RegExp(`\n（错误码 ${code}）\n$`));
    assert.match(english.stderr, en);
    assert.equal(isChinese(english.stderr), false);
    const { status, diagnostic } = JSON.parse(program.stderr);
    assert.deepEqual([status, diagnostic.code], ['failed', code]);
    assert.match(diagnostic.message, en);
  }
});

test('whoever has no Git, or an old one, hears where to get it and to try again in a new terminal', t => {
  const dir = folder(t, {
      'boats/egretProperties.json': '{}',
      // Somebody can write the game: a computer has to have that as well, and it is looked for first.
      'agent.mjs': 'export default () => ({ text: "" });\n',
      'none/x': '',
      'old/git': '#!/bin/sh\necho git version 2.30.1\n'
    }),
    at = name => path.join(dir, name);
  fs.chmodSync(at('old/git'), 0o755);
  for (const [place, zh] of [
    ['none', /请先安装 Git（https:\/\/git-scm\.com），装好后新开一个终端，再运行同一条命令。/],
    ['old', /这台电脑上的 Git 是 2\.30\.1，太旧了，要 2\.34 或更新的。.*装好后新开一个终端，再运行同一条命令。/]
  ].slice(0, process.platform === 'win32' ? 1 : 2)) {
    const given = { cwd: at('boats'), env: { PATH: at(place), EGRET_MIGRATE_HOME: at('home') } },
      ask = more => run(['auto', '--no-open', '--agent', at('agent.mjs')], { ...given, ...more }),
      program = ask({});
    assert.match(ask({ terminal: 'zh-CN' }).stderr, zh);
    // A program finds nothing in the output, and the reason in the last line beside it.
    assert.deepEqual([program.status, program.stdout], [1, '']);
    const { status, diagnostic } = JSON.parse(program.stderr.trim().split('\n').at(-1));
    assert.deepEqual([status, diagnostic.code], ['failed', 'AUTO_GIT']);
    assert.match(diagnostic.message, /open a new terminal, and run the same command there\./);
  }
});

test('a program learns by the exit code whether something is left to do, as the guides say', () => {
  const ends = {
      auto: { finished: 0, 'needs you': 1, planned: 0, stopped: 1 },
      guard: { same: 0, close: 0, kept: 0, different: 1, incomplete: 1 }
    },
    // What a command found is given here. What it ends with is up to the tool.
    code = `import { registerHooks } from 'node:module';
      const format = 'module',
        source = 'export const runAuto = ({ out }) => ({ status: out }); export { runAuto as runGuard, runAuto as runWeb };';
      registerHooks({ load: (url, context, next) =>
        url.endsWith('/auto/command.mjs') ? { format, source, shortCircuit: true } : next(url, context) });
      const { runCli } = await import(${JSON.stringify(new URL('../cli.mjs', AUTO).href)}),
        ends = ${JSON.stringify(ends)};
      for (const [command, codes] of Object.entries(ends))
        for (const status of Object.keys(codes)) {
          process.exitCode = 0;
          await runCli([command, '--out', status]);
          codes[status] = process.exitCode;
        }
      process.exitCode = 0;
      console.log(JSON.stringify(ends));`,
    { stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(stdout.trim().split('\n').at(-1) || '{}'), ends, stderr);
  for (const [name, auto, guard] of [
    [
      'AUTO.md',
      /is 0 for `finished` and `planned`, and 1 for the others\./,
      /or a way was not played to its end, it ends with an error \(exit code 1\)/
    ],
    [
      'AUTO.zh-CN.md',
      /`finished` 和 `planned` 的退出码是 0，其余是 1。/,
      /有不同，或者有的走法没有查完，就以错误结束（退出码是 1）/
    ]
  ]) {
    const guide = fs.readFileSync(new URL(`../${name}`, AUTO), 'utf8'),
      [, table] = /\n\| `status` \|.*\n.*\n((?:\|.*\n)+)/.exec(guide);
    assert.deepEqual(
      [...table.matchAll(/^\| `([^`]+)`/gm)].map(([, status]) => status),
      Object.keys(ends.auto)
    );
    assert.match(guide, auto);
    assert.match(guide, guard);
  }
});

test('every guide says right after its first command what to do where Windows refuses it', () => {
  for (const place of ['egret-migrate/AUTO', 'egret-migrate/README', 'migrate-distribution/README'])
    for (const language of ['', '.zh-CN']) {
      const guide = fs.readFileSync(new URL(`../../${place}${language}.md`, AUTO), 'utf8');
      assert.match(guide, /```sh\nnpx --yes @egret\/migrate@\S+ auto\n```\n\n.*`npx\.cmd`/, `${place}${language}`);
    }
});

test('whoever compares by hand gets the browser that `auto` has fetched', t => {
  const dir = folder(t, {
      'home/tools/node_modules/playwright-core/package.json': '{ "name": "playwright-core", "main": "index.js" }',
      'home/tools/node_modules/playwright-core/index.js':
        'exports.chromium = { launch: async ({ executablePath }) => `started ${executablePath}` };',
      'none/x': ''
    }),
    at = name => path.join(dir, name),
    code = `const { launchBrowser } = await import(${JSON.stringify(new URL('../compare.mjs', AUTO).href)});
      console.log(await launchBrowser({ executable: ${JSON.stringify(at('browser'))} }));`,
    { stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      // Nothing else on this computer is found.
      env: { ...process.env, PATH: at('none'), EGRET_MIGRATE_HOME: at('home'), EGRET_MIGRATE_PLAYWRIGHT: '' },
      ...{ cwd: at('none'), encoding: 'utf8' }
    });
  assert.equal(stdout.trim(), `started ${at('browser')}`, stderr);
});

test('a Node that is too old is named before anything else is', t => {
  const cwd = folder(t, { 'egretProperties.json': '{}' }),
    old = { cwd, node: '24.1.0' };
  const { status, stderr } = run(['auto'], { ...old, terminal: 'zh-CN' });
  assert.equal(status, 1);
  assert.match(stderr, /需要 Node\.js 26 或更新的版本，这台电脑上现在用的是 24\.1\.0。.*https:\/\/nodejs\.org/);
  for (const command of ['guard', 'web'])
    assert.match(
      run([command], { ...old, terminal: 'en-US' }).stderr,
      /needs Node\.js 26 or newer, and this is 24\.1\.0/
    );
  assert.equal(JSON.parse(run(['auto'], old).stderr).diagnostic.code, 'MIGRATE_NODE');
  assert.deepEqual(fs.readdirSync(cwd), ['egretProperties.json']);
  // The other commands go on for as long as they can.
  assert.match(run(['--version'], old).stdout, /^\d+\.\d+\.\d+\n$/);
});

test('every reason that ends a run is there in both languages', () => {
  let count = 0;
  for (const name of fs.readdirSync(AUTO).filter(one => /\.mjs$/.test(one) && one !== 'say.mjs')) {
    const text = fs.readFileSync(new URL(name, AUTO), 'utf8');
    assert.doesNotMatch(text, /\brefuse\(/, `${name} refuses in one language`);
    for (const { index } of text.matchAll(/\brefuseIn\(/g)) {
      // Its call ends where the line ends that stands as far left as the one it begins on.
      const from = text.lastIndexOf('\n', index) + 1,
        [, left] = /^(\s*)/.exec(text.slice(from)),
        one = text.slice(index, index + 1 + text.slice(index).search(new RegExp(`\\);\n|\n${left}\\);`)));
      // What is given as two together was put into both languages before.
      assert.ok(isChinese(one) || /\.\.\.\w+/.test(one), `${name}: ${one}`);
      count++;
    }
  }
  assert.ok(count > 30, `${count}`);
});

test('the last line of a terminal is written anew in its place, and a program reads the others alone', () => {
  const written = [],
    stream = { isTTY: true, columns: 20, write: text => written.push(text) },
    lines = to => {
      const terminal = createTerminal(to);
      terminal.line('one');
      for (const words of ['准备工具 0:01 · 已下载 3 MB', '准备工具 0:01 · 已下载 3 MB']) terminal.below(words);
      terminal.line('two');
      terminal.below();
      terminal.line('three');
      return written.splice(0).join('');
    },
    // Chinese takes two columns, and a line that wraps could not be written over.
    below = '准备工具 0:01 · 已';
  assert.equal(lines(stream), `one\n${below}\r\x1b[Ktwo\n${below}\r\x1b[Kthree\n`);
  assert.equal(lines({ ...stream, isTTY: false }), 'one\ntwo\nthree\n');
  assert.deepEqual([cut('abc', 2), cut('写好', 3), cut('写好', 4)], ['ab', '写', '写好']);
});

test('the last line tells the stage, how long it lasts and how far it is', () => {
  const piece = (kind, status, more) => ({ kind, status, names: ['Home', 'Boat', 'Row'], ...more }),
    words = (stage, more = {}, now = []) =>
      [true, false].map(chinese =>
        nowWords(
          {
            run: { status: 'running', stages: [{ id: stage, status: 'running', began: Date.now() - 65_300 }], ...more },
            now
          },
          chinese
        )
      );
  assert.deepEqual(words('tools', {}, [{ stage: 'tools', here: 60, all: 305 }]), [
    '准备工具 1:05 · 已下载 60 MB，共约 305 MB',
    'Tools 1:05 · 60 of about 305 MB'
  ]);
  assert.equal(words('study', {}, [{ stage: 'study', seen: 12 }])[0], '研究原作 1:05 · 看到 12 幅画面');
  assert.equal(words('rewrite')[0], '建立新工程 1:05');
  const jobs = [piece('common', 'done'), piece('feature', 'writing'), piece('walk', 'waiting')];
  assert.deepEqual(words('write', { jobs }), [
    '重写与对照 1:05 · 写好 1 / 2 块，对照好 0 / 1 组',
    'Write and compare 1:05 · 1 of 2 pieces written, 0 of 1 comparisons done'
  ]);
  const waiting = { agent: 'Codex', cause: 'quota', minutes: 5, since: Date.now() - 60_000 };
  assert.equal(words('write', { jobs, waiting })[0], 'Codex 的额度用完了，4 分钟后自动继续。');
  assert.match(words('write', { jobs, paused: true })[0], /^按你的意思歇着/);
  assert.equal(nowWords({ run: { status: 'finished', stages: [] }, now: [] }, true), '');
  // People know a piece by what it holds, and not by the name that it has in here.
  assert.equal(nameOfJob(jobs[0], true, 2), '各处都要用的部分（Home、Boat 等 3 个）');
  assert.equal(nameOfJob(jobs[1], false, 2), 'Home, Boat and 1 more');
});

test('whoever begins hears who writes, on whose account, and how another one can join', () => {
  const both = event => [wordsOf(event), wordsOf(event, true)];
  assert.deepEqual(both({ code: 'writers', agents: ['Codex'], own: true }), [
    'Codex writes the game, on your own account. A subscription pays with its allowance. Whoever pays by use should know that even a small game takes some dozens of dollars, and a large one many times that.',
    '由 Codex 来写，用你自己的账号。包月的账号只占额度；按量付费的要留意：小游戏也要几十美元，大游戏还要多好多倍。'
  ]);
  // Break caught: whoever asked for one small change of a finished game read that it costs dozens of dollars.
  const [small, klein] = both({ code: 'writers', agents: ['Codex'], own: true, small: true });
  assert.match(small, / should know that one small wish takes a dollar or two\.$/);
  assert.match(klein, /按量付费的要留意：改一个小要求一般要一两美元。$/);
  assert.match(
    both({ code: 'writers', agents: ['Claude Code', 'Codex'], own: true })[1],
    /^由 Claude Code 和 Codex 来写，用你自己的账号。/
  );
  assert.equal(both({ code: 'writers', agents: ['mine'], own: false })[0], 'mine writes the game.');
  const [, joins] = both({ code: 'signed-out', agent: 'Claude Code', remedy: 'claude auth login', others: ['Codex'] }),
    [, waits] = both({ code: 'signed-out', agent: 'Claude Code', remedy: 'claude auth login' });
  assert.match(joins, /也可以一起来写.*下次就会用上：claude auth login$/);
  assert.match(waits, /还不能开始.*这里会自动接着做：claude auth login$/);
});

test('the end tells where everything is, and what to do next', () => {
  const report = {
      ...{ project: '/games/boats-egret7', run: '/games/boats-egret7-migration', pieces: { all: 5 } },
      ...{ questions: [], aside: [] }
    },
    told = (status, more = {}, chinese = true) =>
      lastLines('auto', { ...report, status, ...more }, { chinese, stay: false, isPerson: true }).join('\n');
  for (const status of ['finished', 'needs you', 'stopped', 'planned'])
    for (const chinese of [false, true]) {
      const text = told(status, {}, chinese);
      assert.doesNotMatch(text, /undefined|\[object/, status);
      // The buttons of Egret Wing have Chinese names alone.
      assert.equal(isChinese(text.replace(/「[^」]*」/g, '')), chinese);
    }
  // Break caught: the entry has no button of its own, and stands folded away at the end of a page that is not the first.
  for (const chinese of [false, true])
    assert.match(
      told('finished', {}, chinese),
      /「项目主页」.*「项目存放位置」.*「打开电脑上已有的游戏文件夹」.*「打开」/
    );
  assert.match(
    told('finished'),
    /新工程：\/games\/boats-egret7\n结果报告，用浏览器打开：.*report\.html\n[^\n]*@egret\/wing/
  );
  assert.ok(told('finished').includes(`运行 ${startsWing()}，`));
  // What it tells to run runs as it stands: npm asks nothing in between, and fetches the same tool.
  const known = process.env.npm_command;
  process.env.npm_command = 'exec';
  try {
    assert.match(
      told('finished'),
      /npx(?:\.cmd)? --yes @egret\/migrate@\d+\.\d+\.\d+ auto --note [^]*npx(?:\.cmd)? --yes @egret\/migrate@\S+ guard/
    );
  } finally {
    if (known === undefined) delete process.env.npm_command;
    else process.env.npm_command = known;
  }
  assert.doesNotMatch(told('finished'), /想请你看一眼/);
  const [open, answered] = [{ text: '?' }, { text: '?', answer: 'Yes' }];
  assert.match(told('needs you', { questions: [open], aside: [{ id: 'a' }] }), /2 处想请你看一眼/);
  assert.match(told('needs you', { questions: [open, answered] }, false), /1 thing waits for your word/);
  assert.doesNotMatch(told('finished', { questions: [answered] }), /想请你看一眼/, 'nobody is asked twice');
  assert.match(told('planned'), /分成 5 块/);
  assert.match(told('stopped'), /已经做好的都在 \/games\/boats-egret7-migration/);
  const web = '/games/boats-egret7-web';
  assert.match(told('finished', { web }), /想放到网上：把 \/games\/boats-egret7-web 里的全部文件传到你的网站\n/);
  assert.doesNotMatch(told('finished'), /想放到网上/);
  // A whole line can be copied, and is a command and nothing else.
  assert.ok(told('finished').endsWith(`\n  改过以后，重新做一份能放到网上的文件夹：\n    ${calledAs()} web`));
  const [folderLine, ...hints] = lastLines(
    'web',
    { status: 'ready', web, files: 35, bytes: 2_297_815 },
    { chinese: true, isPerson: true }
  )
    .join('\n')
    .split('\n');
  assert.equal(folderLine, `能放到网上的文件夹：${web}（35 个文件，2.3 MB）`);
  assert.match(hints.join(''), /全部文件传到你的网站上.*老玩家的存档.*同一个网站/);
  assert.match(
    lastLines('web', { web, files: 1, bytes: 1, overwritten: ['index.html'] }, { chinese: true, isPerson: true })[0],
    /你的改动要再加一次：index\.html\n/
  );

  const guard = (more, chinese = true) =>
    lastLines('guard', { status: 'different', report: '/r/report.html', ...more }, { chinese, isPerson: true }).join(
      '\n'
    );
  assert.equal(guard({ status: 'same' }), '玩家不会注意到任何变化。\n报告：/r/report.html');
  // Whoever has just had the AI change two things wonders why nothing is said of them.
  assert.match(
    guard({ status: 'same', unchanged: { since: '33c5782' } }),
    /^玩家不会注意到任何变化。\n[^\n]*一改好就已经记下了。\n[^\n]*guard --from 33c5782\n报告/
  );
  assert.doesNotMatch(guard({ status: 'same', unchanged: {} }), /--from/);
  const changes = Array.from({ length: 12 }, (_, n) => ({
    text: `第 ${n} 处`,
    screens: ['a', 'b'].slice(0, 1 + (n % 2))
  }));
  assert.match(
    guard({ changes }),
    /^玩家会注意到这些变化：\n {2}第 0 处\n {2}第 1 处（2 幅画面）\n[^]*……还有 4 处\n带图的报告/
  );
  assert.match(guard({ changes }), /这正是你想要的，就记下来，下一次从这里比起：egret-migrate(?:\.cmd)? guard --keep$/);
  // Break caught: whoever named the project was told a next command without it, which found nothing where they were.
  const at = '/games/boats 7',
    named = `--project ${quotedPlace(at)}`,
    lastOf = more => guard({ at, ...more }).split('\n');
  assert.ok(lastOf({ changes }).at(-1).endsWith(` guard --keep ${named}`));
  assert.ok(
    lastOf({ changes, errors: ['x'] })
      .at(-1)
      .endsWith(` guard --keep ${named}`)
  );
  assert.ok(lastOf({ status: 'same', unchanged: { since: '33c5782' } })[2].endsWith(` guard --from 33c5782 ${named}`));
  assert.ok(lastOf({ status: 'kept', isNew: true, web: '/games/boats 7-web' }).at(-1).endsWith(` web ${named}`));
  assert.match(guard({ changes, isKept: true }), /这些都已经记下了，不用再记。$/);
  const unseen = [{ why: '画面上找不到“Gold”', ways: ['a', 'b'] }];
  assert.equal(
    guard({ status: 'incomplete', unseen }),
    '看到的地方都和改动前一样。\n有 2 条走法没有查完，改动前后都停在同一处：画面上找不到“Gold”\n带图的报告：/r/report.html'
  );
  assert.equal(guard({ status: 'kept', isNew: false }), '和上次记下的一样，没有新的改动。');
  // What goes to the web site was made before the change, and nothing said so.
  assert.match(
    guard({ status: 'kept', isNew: true, changes: changes.slice(0, 1), web }),
    /\/games\/boats-egret7-web 还是改之前的样子。要重做一份：egret-migrate(?:\.cmd)? web$/
  );
  assert.match(
    guard({ status: 'kept', isNew: true, changes: changes.slice(0, 1), stopped: unseen }),
    /^记下了[^]*\n {2}第 0 处\n有的走法现在走不完[^]*\n {2}画面上找不到“Gold”：“a”、“b”$/
  );
  const english = {
    stopped: [{ why: 'x', ways: ['a', 'b', 'c'] }],
    errors: ['y'],
    changes: [{ text: 'z', screens: [] }]
  };
  assert.equal(isChinese(guard({ ...english, unseen: english.stopped, after: english.changes }, false)), false);
  assert.match(
    guard(english, false),
    /^The game reports an error now: y\nOn 3 ways it stops[^]*: “a”, “b” and 1 more\n/
  );
});
