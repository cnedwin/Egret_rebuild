// SPDX-License-Identifier: Apache-2.0
/**
 * A game's health, in one place: how ready it is for players item by item, how far its plan is built, what the last
 * build's playtest saw (on a phone, screen by screen, in its feel), what the independent reviewer found and whether the
 * re-check found it fixed, what the stores still need, and what players did. A build writes what it found to the
 * game's `.wing/health.json`; the readiness is read again from the game's files whenever it is asked for, with the
 * last playtest's findings, and the rule tests run again when the creator asks for a fresh check.
 */
import fs from 'node:fs';
import path from 'node:path';
import { READINESS_ITEMS, readiness } from './commercial-readiness.mjs';
import { writeJsonDurable } from './durable-file.mjs';
import { undrawnArt } from './game-design.mjs';
import { readStudioPlan, stageReport } from './game-studio.mjs';
import { runGameTests } from './game-tests.mjs';
import { insightLines, liveInsights } from './live-insights.mjs';
import { feelIsThin } from './playtest.mjs';
import { readRelease, releaseState } from './release-kit.mjs';

export const HEALTH_FILE = path.join('.wing', 'health.json');

/** What each item asks of a game, in the creator's words. */
export const READINESS_HINTS = {
  languages: '玩家看到的文字都有中文和英文两种，切换语言后画面上不再剩下另一种文字',
  front: '标题页有设置和制作人员的入口，有存档时能继续',
  phone: '每个操作在手机上都能用手指完成，并且能暂停',
  saves: '会自动存档，标题页能继续上次的进度',
  credits: '制作人员表写明了策划、程序、美术和音乐',
  onboarding: '开头一边玩一边教会玩家操作和目标',
  music: '每种气氛都有背景音乐',
  sounds: '每个操作、命中、得失和按钮都有音效（至少 5 种）',
  feel: '自动试玩时动效和音效足够多，角色会呼吸、转身和受击',
  lowEnd: '手机处理器慢 4 倍时，每秒仍有 30 帧以上',
  ui: '每个画面只有一个最突出的主操作，手机上文字和按钮都够大',
  tests: '每个系统都有规则测试，并且全部通过',
  balance: '有让游戏自己玩很多局的数值平衡测试',
  design: '设计文档写全了：玩法、内容、画面和界面',
  art: '设计里列出的图都画好了，舞台上没有替身',
  weight: '玩家要下载的图片不臃肿：图按显示大小画，不透明的大图存成 JPEG，风格图和设定图只留在项目里',
  release: '商店要用的名称、简介和介绍（中英）、版本号和图标都有了',
  data: '记下了玩家开始、获胜、失败等至少 3 个关键时刻',
  originality: '没有用到知名游戏的名字、角色和标志性词语（比如小丑牌的 mult、宝可梦的名字）；这是建议，不计入得分',
  leftovers:
    '没有开发过程留下的痕迹：未发布过就有的存档迁移、旧字段、按步骤命名的测试、只给测试用的导出和 TODO；这是建议，不计入得分'
};

/** The items only a playtest can judge. */
const NEEDS_PLAY = new Set(['feel', 'lowEnd', 'ui']);

export function readHealthRecord(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, HEALTH_FILE), 'utf8'));
  } catch {
    return null;
  }
}

/** The record is rebuilt by the next check, so no previous generation is kept; the write is whole. */
function writeHealthRecord(dir, record) {
  writeJsonDurable(path.join(dir, HEALTH_FILE), record, { keepPrevious: false });
}

/** A run of the rule tests, as kept: enough for readiness to read and for the creator to see what failed. */
export function testsSummary(tests) {
  if (!tests) return null;
  return {
    files: (tests.files || []).map(file => String(file)),
    passed: Number(tests.passed) || 0,
    ...(tests.skipped ? { skipped: tests.skipped } : {}),
    ...(tests.todo ? { todo: tests.todo } : {}),
    failed: (tests.failed || []).map(failure => ({ name: String(failure?.name ?? failure ?? '') })).slice(0, 20),
    error: tests.error ? String(tests.error) : '',
    balance: (tests.balance || []).slice(0, 5),
    slices: (tests.slices || []).slice(0, 5)
  };
}

/** What a playtest saw, as kept: its systems, its phone, each screen's interface and the feel of the self-play. */
export function playtestSummary(seen) {
  if (!seen) return null;
  const feel = seen.autoplay?.feel;
  const phone = seen.journey?.phone;
  return {
    systems: (seen.systems || []).map(system => ({
      name: String(system.name || ''),
      ok: Boolean(system.ok),
      later: Boolean(system.later)
    })),
    phone:
      phone && Number.isFinite(phone.fps)
        ? { fps: phone.fps, slowdown: phone.slowdown ?? null, on: phone.on ?? '' }
        : null,
    screens: (seen.journey?.screens || []).map(screen => ({
      id: String(screen.id || ''),
      findings: (screen.ui || []).map(finding => ({ kind: finding.kind, zh: finding.zh || '' }))
    })),
    feel: feel
      ? {
          feedback: feel.perMinute?.feedback ?? 0,
          sounds: feel.perMinute?.sounds ?? 0,
          moved: typeof feel.moved === 'number' ? feel.moved : null,
          thin: feelIsThin(feel)
        }
      : null
  };
}

/** The reviewer's findings, as kept: its verdict, every issue in both languages, the polish and the re-check. */
export function reviewSummary(review) {
  if (!review) return null;
  const issue = entry => ({
    severity: entry.severity,
    area: entry.area || '',
    issue: entry.issue || '',
    zh: entry.zh || '',
    fix: entry.fix || '',
    ...(entry.why ? { why: entry.why } : {})
  });
  return {
    verdict: review.verdict || '',
    unread: Boolean(review.unread),
    issues: (review.issues || []).map(issue),
    ...(review.untold?.length ? { untold: review.untold } : {}),
    polished: Number(review.polished) || 0,
    recheck: review.recheck
      ? {
          verdict: review.recheck.verdict || '',
          fixed: (review.recheck.fixed || []).map(issue),
          open: (review.recheck.open || []).map(issue),
          fresh: (review.recheck.fresh || []).map(issue),
          unsure: (review.recheck.unsure || []).map(issue)
        }
      : null
  };
}

/**
 * Keeps what a build of the game in `dir` found: the studio's `outcome` of a new game (`kind` 'create') or of a change
 * ('edit'). A change that ran no review or no playtest keeps those of the build before it.
 */
export function recordBuild(dir, { kind = 'edit', engineUsed = '', outcome = null } = {}) {
  if (!outcome) return null;
  const previous = readHealthRecord(dir) || {};
  const at = new Date().toISOString();
  const played = (outcome.playtests || []).filter(round => !round.skipped);
  const last = played.at(-1);
  const shell = stageReport(last);
  // Keep previous observations for diagnostics. Only the final build may contribute readiness evidence.
  const stale = [];
  if (!outcome.tests) stale.push('tests');
  if (!last || outcome.playtests.at(-1)?.skipped || last.fixed) stale.push('playtest', 'shell');
  else if (!shell) stale.push('shell');
  if (
    !outcome.review ||
    outcome.review.stale ||
    outcome.consistency?.fixed ||
    (outcome.review.polished && !outcome.review.recheck)
  )
    stale.push('review');
  const record = {
    schemaVersion: 1,
    at,
    kind,
    stale,
    guideChecks: (outcome.guideChecks || []).map(({ phase, id }) => ({ phase, id })),
    writer: engineUsed,
    worked: outcome.worked || [],
    complete: Boolean(outcome.complete ?? previous.complete),
    engineProblems: (outcome.engineProblems || []).length,
    builds: (Number(previous.builds) || 0) + 1,
    tests: outcome.tests ? { ...testsSummary(outcome.tests), at } : (previous.tests ?? null),
    shell: shell ?? previous.shell ?? null,
    playtest: last
      ? { at, rounds: played.filter(round => !round.checkOnly).length, ...playtestSummary(last) }
      : (previous.playtest ?? null),
    review: outcome.review ? { at, ...reviewSummary(outcome.review) } : (previous.review ?? null)
  };
  writeHealthRecord(dir, record);
  return record;
}

/**
 * Marks what the builds of the game in `dir` found as found of another version: the game went back to an earlier one,
 * or a change was undone. The builder of the next step had been told to put right a test that was gone with it.
 */
export function outdateHealth(dir) {
  const record = readHealthRecord(dir);
  if (record) writeHealthRecord(dir, { ...record, stale: ['tests', 'playtest', 'shell', 'review'] });
}

/** Forgets what the builds of the game in `dir` found: the game was made anew. */
export function forgetHealth(dir) {
  fs.rmSync(path.join(dir, HEALTH_FILE), { force: true });
}

function currentRecord(record) {
  if (!record || !Array.isArray(record.stale)) return record;
  const current = { ...record };
  for (const field of ['shell', 'playtest', 'review', 'tests']) if (record.stale.includes(field)) current[field] = null;
  return current;
}

/** The milestones of the game's plan, built or to come. */
function milestonesOf(project) {
  const items = Array.isArray(project?.plan?.milestones)
    ? project.plan.milestones.map(entry => ({ title: String(entry.title || ''), done: Boolean(entry.done) }))
    : [];
  return { done: items.filter(entry => entry.done).length, total: items.length, items };
}

/**
 * The game's readiness, item by item in Wing's order, with what each asks and whether a playtest must judge it. Whether
 * the game is whole its plan says (`steps`), or, for one without, its last build.
 */
function readinessOf(dir, record, steps) {
  let result = { items: [] };
  try {
    result = readiness(dir, {
      tests: record?.tests || undefined,
      plan: readStudioPlan(dir),
      undrawn: record?.complete ? undrawnArt(dir) : [],
      shell: record?.shell || undefined,
      complete: steps.total ? steps.done === steps.total : (record?.complete ?? true)
    });
  } catch {}
  const found = new Map(result.items.map(item => [item.id, item]));
  const items = READINESS_ITEMS.map(entry => {
    const item = found.get(entry.id);
    return {
      id: entry.id,
      label: entry.label,
      foundation: Boolean(entry.foundation),
      ok: Boolean(item?.ok),
      // An item only a playtest judges, or one whose names only a playtest sees, waits for the next build's playtest.
      pending: Boolean(item?.pending) || (!item && NEEDS_PLAY.has(entry.id)),
      hint: READINESS_HINTS[entry.id] || ''
    };
  });
  // Advice (originality, development leftovers) follows the items and counts in neither number.
  const advice = result.items
    .filter(item => item.advice)
    .map(item => ({
      id: item.id,
      label: item.label,
      foundation: false,
      ok: Boolean(item.ok),
      advice: true,
      pending: false,
      hint: READINESS_HINTS[item.id] || ''
    }));
  return { passed: items.filter(item => item.ok).length, total: items.length, items: [...items, ...advice] };
}

/**
 * The whole health of the game in `dir`, whose `wing.project.json` is `project`: from what its builds kept, or from
 * `record` when given.
 */
export function gameHealth(dir, project = {}, record = readHealthRecord(dir)) {
  record = currentRecord(record);
  let release = null;
  try {
    const state = releaseState(dir);
    release = {
      version: state.release.version,
      named: Boolean(state.release.given?.name),
      analyticsUrl: state.release.analyticsUrl || '',
      problems: state.problems
    };
  } catch {}
  const steps = milestonesOf(project);
  return {
    readiness: readinessOf(dir, record, steps),
    milestones: steps,
    lastBuild: record?.at
      ? {
          at: record.at,
          kind: record.kind,
          writer: record.writer || '',
          worked: record.worked || [],
          complete: Boolean(record.complete),
          engineProblems: record.engineProblems || 0,
          builds: record.builds || 1
        }
      : null,
    tests: record?.tests || null,
    playtest: record?.playtest || null,
    review: record?.review || null,
    release,
    players: insightLines(liveInsights(dir))
  };
}

/** What the project hub shows of a game: its steps, its readiness and when it was last built. */
export function healthSummary(dir, project = {}) {
  const record = currentRecord(readHealthRecord(dir));
  const steps = milestonesOf(project);
  const ready = readinessOf(dir, record, steps);
  const review = record?.review;
  const open = review
    ? review.recheck
      ? review.recheck.open.length + review.recheck.fresh.length + (review.recheck.unsure?.length ?? 0)
      : review.issues.filter(issue => issue.severity !== 'minor').length
    : null;
  return {
    readiness: { passed: ready.passed, total: ready.total },
    milestones: { done: steps.done, total: steps.total },
    lastBuildAt: record?.at || null,
    openIssues: open,
    version: (() => {
      try {
        return readRelease(dir).version || '';
      } catch {
        return '';
      }
    })()
  };
}

/**
 * Runs the game's rule tests again: the readiness read after it is fresh. The result is kept with the game unless
 * `keep` is false, as for a read-only template.
 */
export async function recheckHealth(dir, project = {}, { keep = true } = {}) {
  const tests = await runGameTests(dir);
  const record = readHealthRecord(dir) || { schemaVersion: 1 };
  if (Array.isArray(record.stale)) record.stale = record.stale.filter(field => field !== 'tests');
  record.tests = { ...testsSummary(tests), at: new Date().toISOString() };
  if (keep) writeHealthRecord(dir, record);
  return gameHealth(dir, project, record);
}
