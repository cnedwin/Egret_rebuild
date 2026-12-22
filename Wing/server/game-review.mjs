// SPDX-License-Identifier: Apache-2.0
/**
 * An independent review of a game before the creator sees it. The agent that built a game judged its own pictures and
 * found them done; a studio has someone else play the build. A fresh session that did not build the game, and may only
 * read its folder, looks at every picture of the last playtest with what Wing found, and answers with the issues a
 * player or a publisher would raise, the most serious first. The builder then polishes the serious ones; Wing plays
 * the polished build, and the reviewer checks it again: which of its issues a player still meets, and what the polish
 * brought. What is still open is polished once more. The creator is told what the re-check found, not the first
 * verdict: a build had been told as held back for issues the polish had fixed, and as polished for issues it had not.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { compositionLines } from './model-check.mjs';

/** How serious an issue is: a blocker stops a player, a major makes the game feel unfinished or unfair. */
export const SEVERITIES = ['blocker', 'major', 'minor'];

/** How many times the builder polishes what the reviewer finds, each followed by the reviewer's re-check. */
export const REVIEW_POLISHES = 2;

/** A reviewer's issues as Wing keeps them, the most serious first, at most `max`. */
function readIssues(list, max) {
  return (Array.isArray(list) ? list : [])
    .filter(issue => issue && typeof issue.issue === 'string' && issue.issue.trim())
    .map(issue => ({
      severity: SEVERITIES.includes(issue.severity) ? issue.severity : 'minor',
      area: typeof issue.area === 'string' ? issue.area.slice(0, 20) : '',
      issue: issue.issue.trim().slice(0, 400),
      fix: typeof issue.fix === 'string' ? issue.fix.trim().slice(0, 400) : '',
      ...(typeof issue.keep === 'string' && issue.keep.trim()
        ? { keep: issue.keep.trim().replace(/\s+/g, ' ').slice(0, 180) }
        : {}),
      // The same issue in a line of Chinese, for the creator to read in the game's health.
      zh: typeof issue.zh === 'string' ? issue.zh.trim().slice(0, 200) : ''
    }))
    .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity))
    .slice(0, max);
}

/** The first JSON object of a reviewer's answer that `accept` takes, fenced or bare; null without one. */
export function jsonAnswer(text, accept) {
  const source = String(text || '');
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(source)?.[1];
  const candidates = [fenced, source.slice(source.indexOf('{'), source.lastIndexOf('}') + 1)].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && accept(parsed)) return parsed;
    } catch {}
  }
  return null;
}

/** Preserve room for the actual playthrough, the 3D composition and its comparison pictures. */
const REVIEW_PICTURES = 8;

/** The pictures of a playtest a reviewer looks at, the most telling first, with what each shows. */
export function reviewPictures(seen, moments = '') {
  const shots = Array.isArray(seen?.shots) ? seen.shots : [];
  const rank = shot =>
    (moments && shot.name === '1-opening.png') ||
    /autoplay|motion/.test(shot.name) ||
    shot.name === '9-phone.png' ||
    (seen?.composition && (shot.name === seen.composition.shot?.name || /^(?:5-style|6-models)\.png$/.test(shot.name)))
      ? 0
      : /^5-scene/.test(shot.name)
        ? 1
        : /^6-screen|^7-language/.test(shot.name)
          ? 2
          : 3;
  return [...shots]
    .sort((a, b) => rank(a) - rank(b))
    .filter(shot => !shot.visual?.digest || stillCaptured(shot))
    .slice(0, REVIEW_PICTURES);
}

// The studio writes each round into its own folder. Discard missing or overwritten evidence.
function stillCaptured(shot) {
  if (!shot.visual?.digest || !shot.file) return false;
  try {
    const stat = fs.lstatSync(shot.file);
    return (
      stat.isFile() &&
      stat.size <= 24 * 1024 * 1024 &&
      createHash('sha256').update(fs.readFileSync(shot.file)).digest('hex') === shot.visual.digest
    );
  } catch {
    return false;
  }
}

function evidenceWarning(seen, pictures) {
  return seen?.shots?.some(shot => shot.visual?.digest && !pictures.includes(shot) && !stillCaptured(shot))
    ? 'Some current pictures were missing or overwritten and have been withheld. Do not count those moments as verified.'
    : '';
}

// Keep current motion, composition, phone and model evidence. Use at most two remaining slots for the
// immediately preceding build. The model gets the actual pictures in the same order as the prompt.
export function recheckPictures(seen, previous, moments = '') {
  const pictures = reviewPictures(seen, moments);
  if (!previous?.shots?.length) return pictures;
  const candidates = [];
  for (const shot of pictures) {
    const visual = shot.visual;
    if (!visual?.stage) continue;
    const prior = previous.shots.find(p => p.name === shot.name && p.visual?.stage === visual.stage);
    if (!prior || prior.file === shot.file || visual.digest === prior.visual.digest) continue;
    const exact = Boolean(visual.key && prior.visual.key === visual.key);
    candidates.push({ shot, prior, exact });
  }
  candidates.sort((a, b) => Number(b.exact) - Number(a.exact));
  const references = [];
  for (const { shot, prior, exact } of candidates) {
    if (references.length >= 2 || !pictures.includes(shot)) continue;
    if (!stillCaptured(prior) || !shot.visual?.digest) continue;
    if (pictures.length + references.length >= REVIEW_PICTURES) {
      const drop = pictures.findLastIndex(
        p =>
          p !== shot &&
          !(moments && p.name === '1-opening.png') &&
          !references.some(ref => ref.current === p) &&
          /^(?:[123]-|5-scene-|6-screen|7-language)/.test(p.name)
      );
      if (drop === -1) continue;
      pictures.splice(drop, 1);
    }
    references.push({ current: shot, prior, exact });
  }
  return pictures.concat(
    references.map(({ current, prior, exact }) => ({
      name: 'prior-' + current.name,
      file: prior.file,
      reference: true,
      says:
        'BEFORE picture ' +
        (pictures.indexOf(current) + 1) +
        (exact
          ? ' — same sampled camera and frame. Check the protected cue at play size.'
          : ' — same scene only. Timing or viewpoint may differ. Never infer a pose change from this pair.')
    }))
  );
}

function playerReview(moments) {
  return [
    moments,
    'Inspect the playable frame first. Identify the first decision, the visible response and the consequence in play. Check whether a stale instruction invites another input or a result covers the next target. Judge a contact only if the frame shows it. Name the picture and the feature behind each visual finding. A close-up cannot rescue an unreadable cue on the phone-sized frame. Treat unseen moments, human preference and unmeasured performance as unknown.'
  ]
    .filter(Boolean)
    .join('\n');
}

/** The pictures the creator settled the game with, `{ file, what }`, for a reviewer to hold the game against. */
const agreedLines = agreed =>
  [
    'The creator settled these pictures before the game was built. They are what was agreed, not the game as it is now:',
    ...agreed.map(({ file, what }) => `- ${file}: ${what}.`),
    'Hold the pictures of the game against them. Where the creator would say that this is not what they chose, say in an issue what differs.'
  ].join('\n');

/** What Wing measured of a build, as the reviewer is told of it, for the numbers it is to hold the game to. */
const measuredBlock = measured =>
  measured.length ? `What Wing measured of this build:\n${measured.map(line => `- ${line}`).join('\n')}\n` : null;

/**
 * What the reviewer is asked: who it is, what to read, how far the game is built and what was promised of it (`scope`),
 * the pictures with what each shows, those the creator settled the game with (`agreed`), what Wing measured and what it
 * found, and the answer as one JSON block. `names` are the pictures as the reviewer reaches them (paths in its folder).
 */
export function reviewPrompt({
  seen = null,
  findings = [],
  measured = [],
  names = [],
  moments = '',
  scope = '',
  agreed = [],
  pictures = reviewPictures(seen, moments)
} = {}) {
  return [
    'You are the lead designer and the QA lead of a game studio, reviewing a build before players see it. You did not build it. Judge it as a player who paid for it and as a publisher would: is it the game the creator described, is it clear how to play, does it feel good to play, does it look finished and in one style, does each screen lead the eye and the thumb to the one thing to do next (one primary action, the rest stepping back, words and buttons readable and pressable on a phone, every press and reward answering), is it fair and does it hold up for its length, does anything break.',
    '',
    "Read what you need of this folder: the creator's description in AGENTS.md, design.md, plan.json, tables.json, the modules of src/ and the rule tests of tests/. Change nothing.",
    '',
    scope ? `${scope}\n` : null,
    measuredBlock(measured),
    pictures.length
      ? [
          'Wing played the game in a browser. Look at each of these pictures:',
          ...pictures.map((shot, at) => `${at + 1}. ${names[at] ?? shot.name}: ${shot.says ?? shot.label ?? ''}`)
        ].join('\n')
      : 'Wing has no pictures of the game this time; judge it from its files.',
    '',
    agreed.length ? `${agreedLines(agreed)}\n` : null,
    playerReview(moments),
    evidenceWarning(seen, pictures),
    ...compositionLines(seen && { ...seen, shots: pictures }),
    findings.length ? ['What Wing found:', ...findings.map(line => `- ${line}`)].join('\n') : '',
    '',
    'Answer with one JSON block and nothing else:',
    '```json',
    '{ "verdict": "一句中文结论：这一版离可以给玩家玩还差什么",',
    '  "issues": [{ "severity": "blocker" | "major" | "minor", "area": "rules" | "feel" | "art" | "ui" | "onboarding" | "balance" | "audio" | "content" | "stability",',
    '               "issue": "what is wrong and where, in English", "fix": "what to change, in English",',
    '               "keep": "for a visual change, one existing cue to protect in the same shot",',
    '               "zh": "the issue in one short line of Chinese, for the creator" }],',
    '  "untold": ["a line you were asked to check and have nothing to tell by, and what is missing, in short Chinese; empty without any"] }',
    '```',
    'List at most 12 issues, the most serious first. A blocker stops a player or breaks the game; a major makes it feel unfinished, unclear or unfair; a minor is polish. Name screens, things and numbers; do not list what works.'
  ]
    .filter(line => line !== null)
    .join('\n');
}

/** The lines of a game's cards its reviewer had nothing to tell by, as it wrote them for the creator. */
export function readUntold(untold) {
  return (Array.isArray(untold) ? untold : [])
    .map(line => (typeof line === 'string' ? line.trim().slice(0, 160) : ''))
    .filter(Boolean)
    .slice(0, 6);
}

/**
 * The reviewer's answer, read: `{ verdict, issues, untold }`, or null when it gave no JSON with issues. What it had
 * nothing to tell by (`untold`, absent without any) is kept apart from the issues: counted among them, it read as faults
 * of the game.
 */
export function readReview(text) {
  const parsed = jsonAnswer(text, answer => Array.isArray(answer.issues));
  if (!parsed) return null;
  const issues = readIssues(parsed.issues, 12);
  // An unreadable nonempty report is not evidence that the reviewer found nothing.
  if (parsed.issues.length && !issues.length) return null;
  const untold = readUntold(parsed.untold);
  return {
    verdict: typeof parsed.verdict === 'string' ? parsed.verdict.trim().slice(0, 200) : '',
    issues,
    ...(untold.length ? { untold } : {})
  };
}

/** The issues the builder is asked to fix: the blockers and the majors. */
export function seriousIssues(review) {
  return (review?.issues || []).filter(issue => issue.severity !== 'minor');
}

/** What the builder is asked after a review, or after a re-check that found issues still open: the serious ones. */
export function polishPrompt(issues, { again = false, protectedCues = [] } = {}) {
  return [
    again
      ? 'The reviewer checked your changes against the game as it plays now. A player still meets these issues, or the changes brought them. Fix them, the most serious first, the way the game is built:'
      : 'An independent reviewer who did not build the game played this build and found these issues. Fix them, the most serious first, the way the game is built:',
    ...issues.map(
      issue =>
        `- [${issue.severity}${issue.area ? ` · ${issue.area}` : ''}] ${issue.issue}${issue.why ? ` Still: ${issue.why}` : ''}${
          issue.fix ? ` Fix: ${issue.fix}` : ''
        }${issue.keep ? ` Preserve: ${issue.keep}` : ''}`
    ),
    ...protectedCues.map(cue => 'Keep this earlier repair intact: ' + cue),
    'When a visual cue was lost, restore it from the prior design. Protect the readable silhouette, material and input timing. Keep the change local to its cause.',
    'Keep everything that works, keep the tests passing and design.md in step, and reply with one line in Chinese saying what changed for the player.'
  ].join('\n');
}

/**
 * What the reviewer is asked once the builder has polished: for each of its issues, whether a player still meets it
 * in the polished build, whose pictures it is shown, and any blocker or major the polish brought or it missed.
 */
export function recheckPrompt({
  issues = [],
  seen = null,
  names = [],
  said = '',
  moments = '',
  measured = [],
  scope = '',
  agreed = [],
  pictures = reviewPictures(seen, moments)
} = {}) {
  return [
    `You are the lead designer and the QA lead who reviewed this game. The builder changed it to fix the issues you raised${
      said ? ` and says: "${said}"` : ''
    }. Wing played the changed build again. Check it as a player would meet it, not by what the builder says: read what you need of this folder and change nothing.`,
    '',
    ...(scope ? [scope, ''] : []),
    ...(measured.length ? [measuredBlock(measured)] : []),
    pictures.length
      ? [
          'Look at each of these pictures of the changed build:',
          ...pictures.map((shot, at) => `${at + 1}. ${names[at] ?? shot.name}: ${shot.says ?? shot.label ?? ''}`)
        ].join('\n')
      : 'Wing has no pictures of the changed build; judge it from its files.',
    ...(agreed.length ? [agreedLines(agreed)] : []),
    playerReview(moments),
    evidenceWarning(seen, pictures),
    pictures.some(p => p.reference)
      ? 'BEFORE labels refer to numbered current pictures. Compare readability, silhouette, material and action at game scale. Report new losses even if the requested change worked. Do not use a BEFORE picture as proof about the current build.'
      : 'No prior picture supplied for comparison. Judge the current evidence independently.',
    ...compositionLines(seen && { ...seen, shots: pictures.filter(p => !p.reference) }),
    '',
    'The issues you raised:',
    ...issues.map(
      (issue, at) =>
        `${at + 1}. [${issue.severity}${issue.area ? ` · ${issue.area}` : ''}] ${issue.issue}${issue.keep ? ` Check again: ${issue.keep}` : ''}`
    ),
    '',
    'Answer with one JSON block and nothing else:',
    '```json',
    '{ "verdict": "一句中文结论：这一版离可以给玩家玩还差什么",',
    '  "fixed": [1, 2],',
    '  "open": [{ "n": 3, "why": "what a player still meets, in English" }],',
    '  "new": [{ "severity": "blocker" | "major", "area": "rules" | "feel" | "art" | "ui" | "onboarding" | "balance" | "audio" | "content" | "stability",',
    '           "issue": "what is wrong and where, in English", "fix": "what to change, in English",',
    '           "keep": "one cue to protect if relevant",',
    '           "zh": "the issue in one short line of Chinese, for the creator" }] }',
    '```',
    'Put verified fixes in "fixed" and remaining issues in "open". Omit an issue from both if its evidence is missing, so it stays unverified. In "new" list at most 6 blockers and majors that the changes brought or that you missed before; leave out minors.'
  ].join('\n');
}

/**
 * The reviewer's re-check, read against the issues it was asked of: `{ verdict, fixed, open, unsure, fresh }`, each a
 * list of issues (`open` ones with `why`, `unsure` those it did not place), or null when it gave no re-check.
 */
export function readRecheck(text, issues) {
  const parsed = jsonAnswer(text, answer => Array.isArray(answer.fixed) || Array.isArray(answer.open));
  if (!parsed) return null;
  const fresh = readIssues(parsed.new, 6);
  if (parsed.new != null && (!Array.isArray(parsed.new) || (parsed.new.length && !fresh.length))) return null;
  const numbered = n =>
    (typeof n === 'number' || typeof n === 'string') && Number.isInteger(Number(n)) && issues[Number(n) - 1]
      ? Number(n)
      : null;
  const fixed = new Set((Array.isArray(parsed.fixed) ? parsed.fixed : []).map(numbered).filter(Boolean));
  const open = new Map();
  for (const entry of Array.isArray(parsed.open) ? parsed.open : []) {
    const n = numbered(entry?.n);
    if (!n) continue;
    const why = typeof entry.why === 'string' ? entry.why.trim().slice(0, 300) : '';
    // A concrete remaining problem contradicts a bare number in "fixed". Keep it visible for repair.
    if (why) fixed.delete(n);
    if (!fixed.has(n)) open.set(n, why || open.get(n) || '');
  }
  return {
    verdict: typeof parsed.verdict === 'string' ? parsed.verdict.trim().slice(0, 200) : '',
    fixed: [...fixed].sort((a, b) => a - b).map(n => issues[n - 1]),
    open: [...open.entries()].sort((a, b) => a[0] - b[0]).map(([n, why]) => ({ ...issues[n - 1], why })),
    unsure: issues.filter((_, at) => !fixed.has(at + 1) && !open.has(at + 1)),
    fresh: fresh.filter(issue => issue.severity !== 'minor')
  };
}

/**
 * The creator's line: the reviewer's verdict, how many issues of each kind it first found, how often the builder
 * polished them, and what the last re-check found: the issues fixed, those still open, those it did not place. Then
 * what of the promised it had nothing to tell by.
 */
export function reviewLine(review) {
  if (!review) return '';
  if (review.stale) return '- **独立评审**：一致性修正后，最新版本待复核';
  if (review.unread) return '- **独立评审**：评审没有给出可读的结论';
  const untold = review.untold?.length
    ? `。还有 ${review.untold.length} 条说好的，手上的材料判断不了：${review.untold.map(line => line.replace(/[。；;\s]+$/u, '')).join('；')}`
    : '';
  const count = severity => review.issues.filter(issue => issue.severity === severity).length;
  const counts = [
    count('blocker') ? `阻断 ${count('blocker')}` : '',
    count('major') ? `重要 ${count('major')}` : '',
    count('minor') ? `次要 ${count('minor')}` : ''
  ].filter(Boolean);
  const polished = Number(review.polished) || 0;
  const rounds = polished === 1 ? '一轮' : ` ${polished} 轮`;
  const takenBack = review.takenBack
    ? `。AI 按评审${polished ? '再' : ''}打磨到一半停了，已放回${polished ? '那一轮' : '打磨'}之前的样子`
    : '';
  const recheck = review.recheck;
  if (recheck) {
    const left = recheck.open.length + recheck.fresh.length;
    return `- **独立评审**：${recheck.verdict || review.verdict || '已评审'}（首评 ${counts.join(' · ') || '没有问题'}；按评审打磨${rounds}后复核：修好 ${recheck.fixed.length} 个${
      left ? `，还有 ${left} 个没解决` : recheck.unsure.length ? '' : '，重要问题都已解决'
    }${recheck.unsure.length ? `，${recheck.unsure.length} 个未确认` : ''}）${takenBack}${untold}`;
  }
  return `- **独立评审**：${review.verdict || '已评审'}${counts.length ? `（${counts.join(' · ')}）` : '（没有发现问题）'}${
    polished ? `，已按评审打磨${rounds}，最新版本待复核` : ''
  }${takenBack}${untold}`;
}
