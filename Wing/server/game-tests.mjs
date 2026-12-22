// SPDX-License-Identifier: Apache-2.0
/**
 * The tests of a game an agent writes, and what Wing makes of them. Wing's checks had only seen that a value of the
 * game moved while it played itself, so a game whose every system was marked as working could still score, price or
 * end wrongly; the games of the library each carry tests of their rules. An agent writes `tests/*.test.ts` against
 * its pure rules, and Wing runs them with Node's own test runner on a JavaScript copy of the game's sources, allowed
 * to read that copy and nothing else.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { transform } from 'sucrase';

/** How long a game's tests may run. */
export const GAME_TESTS_TIMEOUT_MS = 60 * 1000;

/** The test files of a game, under `tests/`, as paths relative to its folder. */
export function gameTestFiles(dir) {
  return filesUnder(dir, 'tests')
    .filter(file => /\.test\.(?:ts|mts|js|mjs)$/.test(file))
    .sort();
}

/** The files under a folder of the game, as paths relative to the game, a few folders deep. */
function filesUnder(dir, sub) {
  const found = [];
  const walk = (folder, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory() && depth < 6 && entry.name !== 'node_modules') walk(full, depth + 1);
      else if (entry.isFile()) found.push(path.relative(dir, full).split(path.sep).join('/'));
    }
  };
  walk(path.join(dir, sub), 0);
  return found;
}

const TYPESCRIPT = /\.(?:ts|mts)$/;

/** A module's name in the copy: TypeScript becomes `.mjs`, anything else keeps its name. */
const copyName = file => file.replace(TYPESCRIPT, '.mjs');

/**
 * The relative imports of a module as they read in the copy: `./rules.ts` and `./rules` become `./rules.mjs`, a
 * folder its `index.mjs`, as the stage resolves them.
 */
function rewriteImports(code, file, dir) {
  const from = path.dirname(path.join(dir, file));
  return code.replace(/((?:\bfrom|\bimport)\s*\(?\s*)(['"])(\.{1,2}\/[^'"\n]*)\2/g, (whole, head, quote, specifier) => {
    let target = specifier;
    if (TYPESCRIPT.test(specifier)) target = copyName(specifier);
    else if (!path.extname(specifier)) {
      const base = path.join(from, specifier);
      if (fs.existsSync(base + '.ts') || fs.existsSync(base + '.mts')) target = specifier + '.mjs';
      else if (fs.existsSync(path.join(base, 'index.ts'))) target = specifier + '/index.mjs';
      else if (fs.existsSync(base + '.js') || fs.existsSync(base + '.mjs')) {
        target = specifier + (fs.existsSync(base + '.mjs') ? '.mjs' : '.js');
      }
    }
    return `${head}${quote}${target}${quote}`;
  });
}

/**
 * A copy of what the tests read, in a folder of its own: the modules of `src/` and `tests/` as JavaScript, with
 * enums and parameter properties made JavaScript as the stage makes them, and the game's other files beside them
 * (its tables, its tuning, its data). A module that cannot be read stays a SyntaxError naming its line.
 */
function copyForTests(dir) {
  const files = [
    ...filesUnder(dir, 'src'),
    ...filesUnder(dir, 'tests'),
    ...fs.readdirSync(dir).filter(name => name.endsWith('.json') && fs.statSync(path.join(dir, name)).isFile())
  ];
  // A .ts and a .mjs with the same stem otherwise overwrite each other and only one runs.
  const owners = new Map();
  for (const file of files) {
    const target = copyName(file);
    if (owners.has(target)) throw new Error(`转成 JavaScript 后文件同名：${owners.get(target)}、${file}`);
    owners.set(target, file);
  }
  // The read permission must name the same physical directory as the child's cwd, including macOS /private/var.
  const copy = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-game-tests-')));
  for (const file of files) {
    const target = path.join(copy, copyName(file));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (!/\.(?:ts|mts|js|mjs)$/.test(file)) {
      fs.copyFileSync(path.join(dir, file), target);
      continue;
    }
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    let code = source;
    if (TYPESCRIPT.test(file)) {
      try {
        code = transform(source, { transforms: ['typescript'], filePath: file, disableESTransforms: true }).code;
      } catch (error) {
        code = `throw new SyntaxError(${JSON.stringify(`${file}: ${String(error.message).replace(/^Error transforming [^:]*: /, '')}`)});\n`;
      }
    }
    fs.writeFileSync(target, rewriteImports(code, file, dir));
  }
  return copy;
}

/** A value of the report's YAML as text: quotes taken off, a quoted path's backslashes made single. */
function yamlText(value) {
  const quoted = /^'(.*)'$/.exec(value);
  return quoted ? quoted[1].replace(/''/g, "'").replace(/\\\\/g, '\\') : value;
}

/**
 * How many measurements of a report are kept, and how many of a lazy way to play: each milestone's tests play one, and
 * those of a long plan had pushed out the later ones, which a reply then told as never tried.
 */
const MOST_MEASURED = 8;
const MOST_LAZY = 24;

/**
 * Reads Node's TAP report: how many passed and failed, and each failed test with its message, what it expected and
 * got, and where it is (`at`), in the game's own files when `root` is the copy that ran and `names` maps the copy's
 * names back. A suite that failed only because a test inside it did is not reported again; a file that could not
 * load is a failure of its own. What the balance tests measured comes with it: `balance` of the whole game and
 * `slices` of part of it (see `TESTS_SECTION`).
 */
export function readTap(text, { root = '', names = new Map() } = {}) {
  const lines = String(text || '').split(/\r?\n/);
  const failed = [];
  // What a balance test measured, as it printed with `t.diagnostic('balance ' + JSON.stringify({ ... }))` for the whole
  // game, or with `t.diagnostic('slice ' + …)` for part of it: a deckbuilder's tests that played 2 of its 8 stages had
  // shown as its balance, and hid the whole-game test that found every loss on its last encounter.
  const balance = [];
  const slices = [];
  let passed = 0;
  let failures = 0;
  let skipped = 0;
  let todo = 0;
  for (let i = 0; i < lines.length; i++) {
    const measured = /^\s*# (balance|slice) (\{.*\})\s*$/.exec(lines[i]);
    if (measured) {
      const kept = measured[1] === 'balance' ? balance : slices;
      try {
        const value = JSON.parse(measured[2]);
        const lazy = value?.policy === 'lazy';
        const most = lazy ? MOST_LAZY : MOST_MEASURED;
        const room = kept.filter(entry => (entry.policy === 'lazy') === lazy).length < most;
        if (room && value && typeof value === 'object' && !Array.isArray(value)) kept.push(value);
      } catch {}
      continue;
    }
    const summary = /^# (pass|fail|skipped|todo) (\d+)$/.exec(lines[i]);
    if (summary) {
      const value = Number(summary[2]);
      if (summary[1] === 'pass') passed = value;
      if (summary[1] === 'fail') failures = value;
      if (summary[1] === 'skipped') skipped = value;
      if (summary[1] === 'todo') todo = value;
      continue;
    }
    const result = /^(\s*)not ok \d+ - (.+)$/.exec(lines[i]);
    if (!result || / # TODO(?: |$)/.test(result[2])) continue;
    const pad = result[1].length + 2;
    const fields = {};
    if (lines[i + 1]?.trim() === '---') {
      for (let j = i + 2; j < lines.length && lines[j].trim() !== '...'; j++) {
        const field = /^(\s*)(\w+):\s*(.*)$/.exec(lines[j]);
        if (!field || field[1].length !== pad) continue;
        const [, , key, value] = field;
        if (value === '|-' || value === '') {
          // A block: the lines below, indented further, up to the next field.
          const block = [];
          while (j + 1 < lines.length) {
            const next = lines[j + 1];
            if (next.trim() === '...' || (next.trim() && next.search(/\S/) <= pad)) break;
            j++;
            if (next.trim()) block.push(next.trim());
          }
          fields[key] = { block: block.join(' ') };
        } else fields[key] = yamlText(value);
      }
    }
    if (fields.failureType === 'subtestsFailed') continue;
    const said = typeof fields.error === 'object' ? fields.error.block : fields.error || '';
    const detail = [said.slice(0, 300)];
    if (typeof fields.expected === 'string' && typeof fields.actual === 'string') {
      detail.push(`expected ${fields.expected.slice(0, 80)}, got ${fields.actual.slice(0, 80)}`);
    }
    const place = typeof fields.location === 'string' ? /^(.*):(\d+):\d+$/.exec(fields.location) : null;
    if (place) {
      const relative = root ? path.relative(root, place[1]).split(path.sep).join('/') : place[1];
      if (!relative.startsWith('..')) detail.push(`at ${names.get(relative) || relative}:${place[2]}`);
    }
    failed.push({ name: result[2].trim().replace(/\\\\/g, '/'), detail: detail.filter(Boolean).join('; ') });
  }
  return {
    passed,
    failed: failures && !failed.length ? [{ name: '测试报告未列出失败详情', detail: '' }] : failed,
    ...(skipped ? { skipped } : {}),
    ...(todo ? { todo } : {}),
    ...(balance.length ? { balance } : {}),
    ...(slices.length ? { slices } : {})
  };
}

/**
 * Runs a game's tests with Node's test runner on a JavaScript copy of the game, allowed to read that copy and
 * nothing else: no writing, no child processes, no workers, no network. Resolves with the test files, how many tests
 * passed, the failures, and `error` when the tests could not run at all. With `only`, require a unique top-level
 * test in one discovered file. An empty file can report a passing test named after itself.
 */
export function runGameTests(dir, { timeoutMs = GAME_TESTS_TIMEOUT_MS, node = process.execPath, only } = {}) {
  const available = gameTestFiles(dir);
  const files = only ? available.filter(file => file === only.file) : available;
  if (only && available.filter(file => copyName(file) === copyName(only.file)).length > 1)
    return Promise.resolve({ files, passed: 0, failed: [], error: 'Ambiguous test module.' });
  if (!files.length) return Promise.resolve({ files: [], passed: 0, failed: [] });
  let copy;
  try {
    copy = copyForTests(dir);
  } catch (error) {
    return Promise.resolve({ files, passed: 0, failed: [], error: '无法准备测试：' + error.message });
  }
  return new Promise(resolve => {
    const args = [
      '--permission',
      `--allow-fs-read=${copy}`,
      '--test',
      '--test-isolation=none',
      '--test-reporter=tap',
      ...(only ? ['--test-name-pattern=^' + RegExp.escape(only.name) + '$'] : []),
      ...files.map(copyName)
    ];
    let out = '';
    let done = false;
    const child = spawn(node, args, {
      cwd: copy,
      windowsHide: true,
      // Wing may run inside Electron, whose binary is Node only when asked to be. A runner started inside another
      // test run reports to it in its own binary form: the game's tests report as a run of their own.
      env: {
        ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NODE_TEST'))),
        NODE_OPTIONS: '',
        ELECTRON_RUN_AS_NODE: '1'
      }
    });
    const finish = result => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fs.rm(copy, { recursive: true, force: true }, () => {});
      resolve({ files, ...result });
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      finish({ passed: 0, failed: [], error: `测试没有在 ${Math.round(timeoutMs / 1000)} 秒内跑完` });
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      out += chunk;
    });
    child.stderr.on('data', chunk => {
      out += chunk;
    });
    child.on('error', error => finish({ passed: 0, failed: [], error: '无法运行测试：' + error.message }));
    child.on('close', code => {
      const names = new Map(
        gameTestFiles(dir)
          .concat(filesUnder(dir, 'src'))
          .map(file => [copyName(file), file])
      );
      const read = readTap(out, { root: copy, names });
      if (only) {
        // Exact TAP result lines exclude # SKIP, # TODO, another test and a file-level pass.
        const lines = out.split(/\r?\n/);
        read.matched =
          code === 0 &&
          read.passed === 1 &&
          !read.failed.length &&
          lines.includes('ok 1 - ' + only.name) &&
          lines.includes('# tests 1');
      }
      if (code !== 0 && !read.failed.length) {
        finish({ ...read, error: code === null ? '测试进程中断' : `测试进程异常退出（退出码 ${code}）` });
      } else if (!read.passed && !read.failed.length && (read.skipped || read.todo)) {
        finish({ ...read, error: `测试没有运行：${read.skipped || 0} 个跳过，${read.todo || 0} 个待实现` });
      } else if (!read.passed && !read.failed.length) {
        const said = out.trim().split(/\r?\n/).slice(-3).join(' ').slice(0, 300);
        finish({ passed: 0, failed: [], error: '测试没有运行：' + (said || '没有输出') });
      } else finish(read);
    });
  });
}

/** What the task says of a game's tests. */
export const TESTS_SECTION = `## Tests

The game's rules are tested as a studio tests them. Under \`tests/\`, write \`<system>.test.ts\` files with Node's test
runner (\`import test from 'node:test'\`, \`import assert from 'node:assert/strict'\`). Each test states one rule of
design.md with its numbers: a battle's outcome, a price, a score, a level's goal, a win and a loss, a save that loads
back. They import the game's rules and state from \`src/\` by relative paths ending in \`.ts\`, and nothing of the engine,
the view or Wing's hooks: keep the rules in modules that import no \`@egret/*\` value, as the recipes split them. Wing
runs the tests after each milestone, with the game's files to read and nothing else, and sends you what failed.

One of them is a balance test of the whole game, once the game can be played to an end. It plays the full content
(every stage, level or encounter, not the first few) through the pure rules, with two policies of the game's own AI or
autoplay: a strong one, and a casual one that plays as a new player does. It asserts the targets design.md's 验收 sets
(how long a run lasts, how often each side wins, how a resource grows) and that the strong policy does better than the
casual one. In a game with a loss it wins more: a dozen seeds show it, but a game of luck, such as one of cards, needs a
thousand runs or more. In a game without a loss it scores more or meets new things sooner; add no loss for the test's
sake. Where nothing can be done well or badly, as with a wheel to spin, there are no two policies: test what the game
promises, such as that every slice comes as often. All the tests together have a minute: a long game is measured in
parts, each a \`slice\`.

It prints what it measured, a line for each policy, which Wing shows the creator first:
\`t.diagnostic('balance ' + JSON.stringify({ policy: 'strong', runs: 12, wins: 0.75, minutes: 4.2 }))\`. \`wins\` is the
share of the runs it won and \`score\` its mean score, each left out of a game that has none; name what else it measured
in short Chinese (\`拾到: 8\`), as the creator reads it. A test that measures part of the game, one stage or one fight,
prints \`slice\` in place of \`balance\`; Wing shows it after the whole game's. Wing holds \`minutes\` against how long
plan.json says a run lasts (\`minutes.run\`: one run, one chapter or one day). Give the mean of one run as plan.json
counts it, not of all its levels or days together, where the test plays a whole run of what there is so far, with how a
minute was counted in \`note\` (每回合按 15 秒算), and leave it out where it plays less than a run.

The card of a milestone in plan.json may name how one gets furthest without doing what the game is about, and how far at
most (\`lazy\`). Play it as a policy of its own in the same test as the strong one, over the same seeds through the same
rules, and compare the two: the test fails when the lazy one gets further than the card lets it. In a game without a
loss, assert what it never gets. Print it as a \`slice\` with \`policy: 'lazy'\` and the milestone's title in \`step\`: no
player plays so, and no run's length is read from it. Such a player can be tested only where the rules run without a
stage: in a game of movement keep how things move, hit and are hit in the pure rules too, from the first milestone.
`;

/** What the agent is told of a game's tests: none written, or the ones that failed with what they expected. */
export function testsPrompt(result, { final = false } = {}) {
  if (result.error) {
    return [
      `Wing could not run the game's tests: ${result.error}`,
      "Make them run (see Tests in AGENTS.md): a test file that imports a module loading the engine or Wing's hooks cannot run outside the stage. Reply with one line in Chinese."
    ].join('\n');
  }
  if (!result.files.length) {
    return [
      'The game has no tests yet (see Tests in AGENTS.md). Write `tests/<system>.test.ts` for each system built so far:',
      'each test states one rule of design.md with its numbers, against the pure rules and state of `src/` (relative',
      'imports ending in `.ts`; no engine, no `@egret/*`, no view). Wing runs them with `node --test`. Reply with one',
      'line in Chinese.'
    ].join('\n');
  }
  const failures = result.failed.map(failure => `- ${failure.name}${failure.detail ? ` (${failure.detail})` : ''}`);
  return [
    `Wing ran the game's tests with \`node --test\` (${result.files.join(', ')})${final ? ' once more' : ''}: ${result.passed} passed, ${result.failed.length} failed.`,
    ...failures,
    "Fix the rules where the game is wrong; change a test only where it asks for what neither design.md nor a milestone's",
    'card in plan.json says. Where the lazy way to play got too far, change the rules or the numbers, not how far the card',
    'lets it get. Reply with one line in Chinese.'
  ].join('\n');
}

/** Whether a test run asks anything of the agent: tests that failed, none written, or none that could run. */
export function testsWanted(result) {
  return Boolean(result && (result.error || !result.files.length || result.failed.length));
}

/** A test run's measurements of the whole game and of parts of it; the lazy way of playing is never the whole game's. */
export function measured(result) {
  const lazy = entry => entry?.policy === 'lazy';
  if (result?.error) return { whole: [], slices: [] };
  const whole = result?.balance ?? [];
  const slices = result?.slices ?? [];
  return {
    whole: whole.filter(entry => !lazy(entry)),
    slices: [...whole.filter(lazy), ...slices.filter(lazy), ...slices.filter(entry => !lazy(entry))]
  };
}

/**
 * What the balance tests leave unmeasured, as the agent is advised: no measurement of the whole game, only slices of
 * it; or the whole game played with one policy, or with none named. Empty when the whole game was measured with two
 * policies or more, or nothing was measured. The creator writes no tests, and is not told.
 */
export function balanceAdvice(result) {
  const { whole, slices } = measured(result);
  if (!whole.length) {
    return slices.length
      ? 'only slices of the game were measured, none of the whole game: a balance test that plays the full content is advised'
      : '';
  }
  const policies = [
    ...new Set(whole.map(entry => entry.policy).filter(policy => typeof policy === 'string' && policy))
  ];
  if (policies.length >= 2) return '';
  return `the whole game was played with one policy only${policies.length ? ` (${policies[0].slice(0, 20)})` : ', or with none named'}: playing it with a casual policy too, and asserting that the strong one does better, is advised`;
}

const inChinese = text => /\p{Script=Han}/u.test(text);

/**
 * One measurement as the creator reads it: of what part (`part`) and how it was played, over how many runs, what was
 * won, scored and how long a run lasted, and what else the test named in Chinese. It had shown the names its code uses,
 * `policy strong · runs 12 · wins 0.92`; one that says nothing in words is left out.
 */
function measurementText(entry, part) {
  const has = key => typeof entry[key] === 'number' && Number.isFinite(entry[key]);
  const round = value => Math.round(value * 100) / 100;
  const policy = typeof entry.policy === 'string' ? entry.policy.slice(0, 20) : '';
  const step = typeof entry.step === 'string' ? entry.step.trim().slice(0, 40) : '';
  const who =
    policy === 'lazy'
      ? `${step ? `「${step}」的` : ''}偷懒玩法`
      : `${part}${{ strong: '认真', casual: '随便' }[policy] ?? (inChinese(policy) ? `「${policy}」` : '')}`;
  const said = [
    // A share of the runs, or, above one, their number.
    has('wins') && entry.wins >= 0
      ? entry.wins === 0
        ? '一局没赢'
        : entry.wins > 1
          ? `赢 ${round(entry.wins)} 局`
          : `赢 ${Math.round(entry.wins * 100)}%`
      : '',
    has('score') ? `平均 ${round(entry.score)} 分` : '',
    has('minutes') && entry.minutes > 0 ? `一局约 ${round(entry.minutes)} 分钟` : '',
    ...Object.entries(entry)
      .filter(([key, value]) => inChinese(key) && ['number', 'string'].includes(typeof value))
      .slice(0, 3)
      .map(([key, value]) => `${key.slice(0, 12)} ${typeof value === 'number' ? round(value) : value.slice(0, 20)}`)
  ].filter(Boolean);
  if (!said.length) return '';
  const note = typeof entry.note === 'string' && inChinese(entry.note) ? entry.note.trim().slice(0, 40) : '';
  return `${who}打${has('runs') && entry.runs > 0 ? `了 ${entry.runs} 局` : ''}，${said.join('，')}${
    note ? `（${note.replace(/[。．.；;，,\s]+$/u, '')}）` : ''
  }`;
}

/**
 * What the balance tests measured, as the creator reads it: the whole game first, then the lazy way to play and other
 * parts of it. Empty without a measurement they can read.
 */
export function balanceLine(result) {
  const { whole, slices } = measured(result);
  const parts = [
    ...whole.slice(0, 3).map(entry => measurementText(entry, '整局')),
    ...slices.slice(0, whole.length ? 2 : 3).map(entry => measurementText(entry, '其中一段'))
  ].filter(Boolean);
  return parts.length ? `- **数值平衡**：${parts.join('；')}` : '';
}

/** What a test run reads as to the creator: `12 个全部通过`, or what failed or why none ran. */
export function testsLine(result) {
  if (!result) return '';
  if (result.error) return `- **规则测试**：${result.error}`;
  if (!result.files.length) return '- **规则测试**：游戏还没有规则测试';
  const total = result.passed + result.failed.length;
  const pending = [result.skipped && `${result.skipped} 个跳过`, result.todo && `${result.todo} 个待实现`].filter(
    Boolean
  );
  const more = pending.length ? '，' + pending.join('，') : '';
  return result.failed.length
    ? `- **规则测试**：${total} 个里有 ${result.failed.length} 个没有通过（${result.failed
        .slice(0, 3)
        .map(failure => failure.name)
        .join('、')}）${more}`
    : `- **规则测试**：${total} 个${more ? '通过' + more : '全部通过'}（${result.files.length} 个文件）`;
}
