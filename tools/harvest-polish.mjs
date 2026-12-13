#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node tools/harvest-polish.mjs (--wing <clone> | --games <clone>) --from <base> --to <tip>
// Private review only. Git objects are data. No checkouts, test execution, remote lookups or publication.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCards } from './egret-guide.mjs';
import { logicalPath, samePhysicalPath } from './lib/file-identity.mjs';

const repos = { wing: 'cnedwin/Egret_rebuild', games: 'cnedwin/PortedGamesEgret' };
const repair =
  /\b(?:fix(?:es|ed|ing)?|repair(?:ed)?|prevent|avoid|regression|crash|stuck|broken|whole again|no longer)\b|修复|修正|纠正|解决|避免|失效|卡死|回归|崩溃/iu;
const symptom =
  /\b(?:failed|fails|failure|lost|stale|cannot|duplicate|refused|blocked|missing|timeout|retries|corrupted)\b|失败|丢失|卡顿|重复|误触|无法|无效|超时|不再|拒绝|重试|写不进/iu;
const topics = [
  ['contact', /touch|stick|pointer|finger|drag|摇杆|手指|触屏|触点|触摸|拖动|误触/i],
  ['save', /save|storage|checkpoint|receipt|reward|存档|写盘|读档|保存|奖励|结算/i],
  ['lifetime', /dispose|release|cleanup|memory|lifetime|teardown|释放|滞留|泄漏|内存/i],
  ['loading', /asset|load|startup|bundle|cache|资源|加载|启动|缓存/i],
  ['layout', /layout|label|screen|overlap|viewport|布局|横屏|遮挡|裁切/i],
  ['timing', /stutter|frame|latency|timing|掉帧|延迟|卡顿|帧率/i],
  ['model', /model|mesh|figure|geometry|模型|网格|几何/i],
  ['audio', /audio|music|sound|音效|配乐|声音/i]
];

function reader(clone) {
  const cwd = realpathSync(clone);
  const env = { ...process.env };
  // A parent Git hook may export its own repository paths into this process.
  for (const key of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_NAMESPACE',
    'GIT_PREFIX',
    'GIT_SHALLOW_FILE'
  ])
    delete env[key];
  const git = (...args) =>
    execFileSync(
      'git',
      ['--no-pager', '--no-replace-objects', '-c', 'core.quotePath=false', '-c', 'core.fsmonitor=false', ...args],
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
        env: { ...env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_OPTIONAL_LOCKS: '0' }
      }
    );
  if (!samePhysicalPath(cwd, realpathSync(git('rev-parse', '--show-toplevel').trimEnd()))) {
    throw new TypeError('Use the root of the selected local clone');
  }
  return git;
}

// Read only added lines. A heading without an assertion, a deleted check or a vendor refresh cannot qualify.
function changedFiles(git, parent, commit, prefix) {
  const raw = git(
    'diff-tree',
    '--no-commit-id',
    '--no-renames',
    '--no-abbrev',
    '--diff-filter=AM',
    '-r',
    '-z',
    parent,
    commit,
    '--',
    ...(prefix ? ['Wing/games', 'Wing/tests'] : [])
  ).split('\0');
  const files = new Map();
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [, mode, before, blob, status] = raw[i].split(' ');
    const file = raw[i + 1];
    if (
      !/^100(644|755)$/.test(mode) ||
      !/\.(?:m?js|ts)$/.test(file) ||
      /(?:^|\/)(?:vendor|node_modules|dist|build|generated|private|work|coverage|assets|third-party|\.git)(?:\/|$)/i.test(
        file
      )
    )
      continue;
    const shared = prefix && file.startsWith('Wing/tests/');
    const parts = file.startsWith(prefix) && /^([A-Za-z0-9_-]+)\/(src|tests?)\/.+/.exec(file.slice(prefix.length));
    if (!shared && !parts) continue;
    const source = parts?.[2] === 'src';
    files.set(logicalPath(file), { path: file, blob, before, source, status, game: parts?.[1], lines: [] });
  }
  if (!files.size) return files;
  const patch = git(
    '--literal-pathspecs',
    'diff',
    '--no-color',
    '--no-renames',
    '--no-ext-diff',
    '--no-textconv',
    '--no-prefix',
    '--unified=0',
    parent,
    commit,
    '--',
    ...files.keys()
  );
  let current, line;
  for (const row of patch.split('\n')) {
    if (row.startsWith('diff --git ')) {
      current = undefined;
      line = undefined;
    } else if (line === undefined && row.startsWith('+++ ')) current = files.get(row.slice(4).split('\t')[0]);
    else if (current && row.startsWith('@@ ')) line = Number(row.match(/^@@ -\d+(?:,\d+)? \+(\d+)/)[1]);
    else if (current && row.startsWith('+') && line !== undefined)
      current.lines.push({ line: line++, text: row.slice(1).trim() });
  }
  return files;
}

const testStart = /^(?:test|it)(\.(?:skip|todo))?\s*\(\s*(?:(['"])(.*?)\2)?/;
const assertion = /(?:^|[;{]\s*)(?:await\s+)?(?:assert(?:\.\w+)?|check)\s*\(/;
const code = s => /[\p{L}\d]/u.test(s) && !/^(?:\/\/|\/\*|\*|import\b)/.test(s);

// A central Wing test must name the changed template in the same added case. Never infer it from the file name.
function checks(file, games) {
  const cases = [];
  let current,
    comment = false;
  for (const row of file.lines) {
    if (comment || row.text.startsWith('/*')) {
      comment = !row.text.includes('*/');
      continue;
    }
    if (!code(row.text)) continue;
    const heading = testStart.exec(row.text);
    if (!current || heading) {
      current = { first: heading ? row.line : null, skip: heading?.[1], title: heading?.[3] ?? '', text: '' };
      cases.push(current);
    }
    current.text += row.text + '\n';
    if (assertion.test(row.text.split('//')[0])) current.assertion ??= row.line;
  }
  const found = [];
  for (const item of cases) {
    if (!item.assertion || item.skip || (!file.game && !item.first)) continue;
    const targets = file.game
      ? [file.game]
      : games.filter(id => new RegExp('(?:games/|[\'"]games[\'"]\\s*,\\s*[\'"])' + id + '(?:/|[\'"])').test(item.text));
    for (const game of targets)
      found.push({
        game,
        symptom: item.first && symptom.test(item.title),
        title: item.title,
        anchor: { path: file.path, blob: file.blob, line: item.first ?? item.assertion, assertion: item.assertion }
      });
  }
  return found;
}

// A guide may cite a later snapshot. Trace that exact test line back to its introducing commit.
// A different assertion in the same file is not evidence of coverage.
function evidenceIndex(git, cards, repo) {
  const cache = new Map();
  return (commit, anchor) => {
    if (!cache.has(anchor.path)) {
      const refs = [];
      for (const card of cards)
        for (const e of card.evidence) {
          if (
            e.repo !== repo ||
            e.path !== anchor.path ||
            !/^[a-f0-9]{40}$/.test(e.commit) ||
            !Number.isSafeInteger(e.line) ||
            e.line < 1
          )
            continue;
          try {
            const first = git(
              'blame',
              '--root',
              '--no-textconv',
              '--line-porcelain',
              '-L',
              e.line + ',' + e.line,
              e.commit,
              '--',
              anchor.path
            ).split('\n')[0];
            const [sha, line] = first.split(' ');
            refs.push({ sha, line: Number(line), id: card.id });
          } catch {
            /* A missing revision in a local clone cannot establish coverage. */
          }
        }
      cache.set(anchor.path, refs);
    }
    const matched = cache
      .get(anchor.path)
      .filter(r => r.sha === commit && (r.line === anchor.line || r.line === anchor.assertion));
    return [...new Set(matched.map(r => r.id))].sort();
  };
}

export function harvestPolish({ clone, source, from, to, cards = loadCards() }) {
  if (!Object.hasOwn(repos, source)) throw new TypeError('Choose wing or games');
  const git = reader(clone),
    repo = repos[source],
    prefix = source === 'wing' ? 'Wing/games/' : '';
  const resolve = ref => {
    if (typeof ref !== 'string' || !ref || ref.startsWith('-')) throw new TypeError('A local revision is required');
    return git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim();
  };
  const base = resolve(from),
    tip = resolve(to);
  git('merge-base', '--is-ancestor', base, tip);
  const history = git(
    'log',
    '--full-history',
    '--no-merges',
    '--no-notes',
    '--no-show-signature',
    '--format=%H%x00%P%x00%s',
    '-z',
    base + '..' + tip,
    '--',
    ':(glob)' + prefix + '*/src/**'
  ).split('\0');
  const existing = evidenceIndex(git, cards, repo);
  const groups = new Map(),
    rejected = [],
    covered = [];
  for (let i = 0; i + 2 < history.length; i += 3) {
    const [commit, parent, subject] = history.slice(i, i + 3);
    const reject = reason => rejected.push({ commit, reason });
    if (!parent) {
      reject('initial-source');
      continue;
    }
    const files = [...changedFiles(git, parent, commit, prefix).values()];
    const sources = files.filter(f => f.source && f.status === 'M' && f.lines.some(l => code(l.text)));
    if (!sources.length) {
      reject('no-existing-source-edit');
      continue;
    }
    const marker = id => prefix + id + (prefix ? '/wing.game.json' : '/vendor/SOURCE.md');
    const names = [...new Set(sources.map(f => f.game))].sort();
    const known = new Set(
      git('--literal-pathspecs', 'ls-tree', '-z', '--name-only', commit, '--', ...names.map(marker)).split('\0')
    );
    const games = names.filter(id => known.has(marker(id)));
    if (!games.length) {
      reject('unknown-project');
      continue;
    }
    const checksByGame = files
      .filter(f => !f.source)
      .flatMap(f => checks(f, games))
      .filter(c => games.includes(c.game));
    if (!checksByGame.length) {
      reject('no-paired-assertion');
      continue;
    }
    const feature =
      /^(?:feat\b|add\b|bind\b|enhance\b|introduce\b|import\b|publish\b|release\b|ship\b|upgrade\b|新增|添加|重做|发布)|统一.*升级|统一.*至白鹭|迁到|迁移/iu.test(
        subject
      );
    // A symptom in a new test title can identify a repair even when the subject is neutral.
    const pairs = checksByGame.filter(p => repair.test(subject) || (!feature && (symptom.test(subject) || p.symptom)));
    if (!pairs.length) {
      reject('no-repair-signal');
      continue;
    }
    const entries = [];
    for (const game of games) {
      const tests = [];
      for (const test of pairs.filter(p => p.game === game)) {
        const ids = existing(commit, test.anchor);
        if (ids.length) covered.push({ commit, game, test: test.anchor, cards: ids });
        else tests.push(test.anchor);
      }
      if (!tests.length) continue;
      const edits = sources
        .filter(f => f.game === game)
        .map(f => ({
          path: f.path,
          blob: f.blob,
          before: f.before,
          line: f.lines.find(l => code(l.text)).line
        }));
      entries.push({ game, edits, tests });
    }
    if (!entries.length) continue;
    const topic =
      [subject, ...pairs.map(p => p.title), ...pairs.map(p => p.anchor.path), ...sources.map(f => f.path)]
        .map(s => topics.find(([, pattern]) => pattern.test(s))?.[0])
        .find(Boolean) ?? 'other';
    if (!groups.has(topic)) groups.set(topic, []);
    groups.get(topic).push({ commit, parent, signal: repair.test(subject) ? 'repair' : 'symptom', entries });
  }
  const review = [...groups]
    .map(([topic, changes]) => {
      const games = [...new Set(changes.flatMap(c => c.entries.map(e => e.game)))].sort();
      const repeated = topic !== 'other' && changes.length > 1 && games.length > 1;
      return { topic, repeated, games, changes };
    })
    .sort(
      (a, b) =>
        Number(b.repeated) - Number(a.repeated) || b.changes.length - a.changes.length || (a.topic < b.topic ? -1 : 1)
    );
  return {
    schema: 'egret.polish-review/1',
    repo,
    base,
    tip,
    privateReview: true,
    autoPublish: false,
    testsExecuted: false,
    scanned: Math.floor(history.length / 3),
    review,
    covered,
    rejected
  };
}

// Public CI gets only fixed categories, object ids and counts. Never echo project names, code or commit subjects.
function summary(report) {
  const count = report.review.reduce((n, group) => n + group.changes.length, 0);
  return [
    'Game guide review ' + report.base + '..' + report.tip,
    report.scanned +
      ' commits, ' +
      count +
      ' candidates, ' +
      report.covered.length +
      ' covered anchors. No games executed.',
    ...report.review.map(
      group =>
        group.topic +
        ' (' +
        group.games.length +
        ' games) ' +
        group.changes.map(item => item.commit.slice(0, 12)).join(' ')
    ),
    ''
  ].join('\n');
}

function cursor(source) {
  const prior = JSON.parse(readFileSync(0, 'utf8'));
  if (
    prior?.schema !== 'egret.polish-review/1' ||
    prior.repo !== repos[source] ||
    !prior.privateReview ||
    !/^[a-f0-9]{40}$/.test(prior.tip)
  )
    throw new TypeError('Expected the previous private review for this repository');
  return prior.tip;
}

if (process.argv[1] && samePhysicalPath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const [flag, clone, a, from, b, to, ...extras] = process.argv.slice(2);
  if (
    !['--wing', '--games'].includes(flag) ||
    a !== '--from' ||
    b !== '--to' ||
    !to ||
    extras.length > 1 ||
    (extras.length && extras[0] !== '--summary')
  ) {
    throw new TypeError(
      'Use (--wing <clone> | --games <clone>) --from <base or - for previous report on stdin> --to <tip> [--summary]'
    );
  }
  const source = flag.slice(2);
  try {
    const report = harvestPolish({ clone, source, from: from === '-' ? cursor(source) : from, to });
    process.stdout.write(extras.length ? summary(report) : JSON.stringify(report, null, 2) + '\n');
  } catch {
    process.stderr.write('Guide review incomplete. Check the clone, history range and previous report.\n');
    process.exitCode = 1;
  }
}
