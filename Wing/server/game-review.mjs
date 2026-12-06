// SPDX-License-Identifier: Apache-2.0
/**
 * An independent review of a game before the creator sees it. The agent that built a game judged its own pictures and
 * found them done; a studio has someone else play the build. A fresh session that did not build the game, and may only
 * read its folder, looks at every picture of the last playtest with what Wing found, and answers with the issues a
 * player or a publisher would raise, the most serious first. The builder then polishes the serious ones once.
 */

/** How serious an issue is: a blocker stops a player, a major makes the game feel unfinished or unfair. */
export const SEVERITIES = ['blocker', 'major', 'minor'];

/** The pictures a reviewer is shown, at most this many: the self-play's, then the screens of the walk. */
const REVIEW_PICTURES = 8;

/** The pictures of a playtest a reviewer looks at, the most telling first, with what each shows. */
export function reviewPictures(seen) {
  const shots = Array.isArray(seen?.shots) ? seen.shots : [];
  const rank = shot =>
    /autoplay|motion/.test(shot.name)
      ? 0
      : /^5-scene/.test(shot.name)
        ? 1
        : /^6-screen|^7-language|^9-phone/.test(shot.name)
          ? 2
          : 3;
  return [...shots].sort((a, b) => rank(a) - rank(b)).slice(0, REVIEW_PICTURES);
}

/**
 * What the reviewer is asked: who it is, what to read, the pictures with what each shows, what Wing found, and the
 * answer as one JSON block. `names` are the pictures as the reviewer reaches them (paths in its folder).
 */
export function reviewPrompt({ seen = null, findings = [], names = [] } = {}) {
  const pictures = reviewPictures(seen);
  return [
    'You are the lead designer and the QA lead of a game studio, reviewing a build before players see it. You did not build it. Judge it as a player who paid for it and as a publisher would: is it the game the creator described, is it clear how to play, does it feel good to play, does it look finished and in one style, is it fair and does it hold up for its length, does anything break.',
    '',
    'Read what you need of this folder: the creator\'s description under "The creator\'s game" in AGENTS.md, design.md, plan.json, tables.json and the modules of src/. Change nothing.',
    '',
    pictures.length
      ? [
          'Wing played the game in a browser. Look at each of these pictures:',
          ...pictures.map((shot, at) => `${at + 1}. ${names[at] ?? shot.name}: ${shot.says ?? shot.label ?? ''}`)
        ].join('\n')
      : 'Wing has no pictures of the game this time; judge it from its files.',
    '',
    findings.length ? ['What Wing found:', ...findings.map(line => `- ${line}`)].join('\n') : '',
    '',
    'Answer with one JSON block and nothing else:',
    '```json',
    '{ "verdict": "一句中文结论：这一版离可以给玩家玩还差什么",',
    '  "issues": [{ "severity": "blocker" | "major" | "minor", "area": "rules" | "feel" | "art" | "ui" | "onboarding" | "balance" | "audio" | "content" | "stability",',
    '               "issue": "what is wrong and where, in English", "fix": "what to change, in English" }] }',
    '```',
    'List at most 12 issues, the most serious first. A blocker stops a player or breaks the game; a major makes it feel unfinished, unclear or unfair; a minor is polish. Name screens, things and numbers; do not list what works.'
  ]
    .filter(line => line !== null)
    .join('\n');
}

/** The reviewer's answer, read: `{ verdict, issues }`, or null when it gave no JSON with issues. */
export function readReview(text) {
  const source = String(text || '');
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(source)?.[1];
  const candidates = [fenced, source.slice(source.indexOf('{'), source.lastIndexOf('}') + 1)].filter(Boolean);
  for (const candidate of candidates) {
    let parsed;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      continue;
    }
    if (!parsed || !Array.isArray(parsed.issues)) continue;
    const issues = parsed.issues
      .filter(issue => issue && typeof issue.issue === 'string' && issue.issue.trim())
      .slice(0, 12)
      .map(issue => ({
        severity: SEVERITIES.includes(issue.severity) ? issue.severity : 'minor',
        area: typeof issue.area === 'string' ? issue.area.slice(0, 20) : '',
        issue: issue.issue.trim().slice(0, 400),
        fix: typeof issue.fix === 'string' ? issue.fix.trim().slice(0, 400) : ''
      }))
      .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
    return { verdict: typeof parsed.verdict === 'string' ? parsed.verdict.trim().slice(0, 200) : '', issues };
  }
  return null;
}

/** The issues the builder is asked to fix: the blockers and the majors. */
export function seriousIssues(review) {
  return (review?.issues || []).filter(issue => issue.severity !== 'minor');
}

/** What the builder is asked after a review: the serious issues, most serious first. */
export function polishPrompt(issues) {
  return [
    'An independent reviewer who did not build the game played this build and found these issues. Fix them, the most serious first, the way the game is built:',
    ...issues.map(
      issue =>
        `- [${issue.severity}${issue.area ? ` · ${issue.area}` : ''}] ${issue.issue}${issue.fix ? ` Fix: ${issue.fix}` : ''}`
    ),
    'Keep everything that works, keep the tests passing and design.md in step, and reply with one line in Chinese saying what changed for the player.'
  ].join('\n');
}

/** The creator's line: the reviewer's verdict, how many issues of each kind, and whether the builder polished. */
export function reviewLine(review) {
  if (!review) return '';
  if (review.unread) return '- **独立评审**：评审没有给出可读的结论';
  const count = severity => review.issues.filter(issue => issue.severity === severity).length;
  const counts = [
    count('blocker') ? `阻断 ${count('blocker')}` : '',
    count('major') ? `重要 ${count('major')}` : '',
    count('minor') ? `次要 ${count('minor')}` : ''
  ].filter(Boolean);
  return `- **独立评审**：${review.verdict || '已评审'}${counts.length ? `（${counts.join(' · ')}）` : '（没有发现问题）'}${
    review.polished ? '，已按评审打磨一轮' : ''
  }`;
}
