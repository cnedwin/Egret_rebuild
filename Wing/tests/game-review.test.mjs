// SPDX-License-Identifier: Apache-2.0
// An independent review before the creator sees a game: a session that did not build it plays the build's pictures,
// names what a player or a publisher would, and the builder polishes the serious issues once.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { polishPrompt, readReview, reviewLine, reviewPrompt, seriousIssues } from '../server/game-review.mjs';
import { runStudio } from '../server/game-studio.mjs';

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const ANSWER = [
  '看过了。',
  '```json',
  JSON.stringify({
    verdict: '核心能玩，但新玩家不知道目标，商店按钮点了没反应',
    issues: [
      { severity: 'minor', area: 'audio', issue: 'The coin sound is too loud.', fix: 'Lower it.' },
      { severity: 'blocker', area: 'stability', issue: 'The shop button does nothing.', fix: 'Bind its tap.' },
      { severity: 'major', area: 'onboarding', issue: 'Nothing says what wins the game.', fix: 'Add hints.' },
      { severity: 'odd', issue: 'An issue of no known severity counts as minor.' },
      { issue: '' }
    ]
  }),
  '```'
].join('\n');

test("a reviewer's answer is read, the most serious first, and the serious issues go to the builder", () => {
  const review = readReview(ANSWER);
  assert.equal(review.verdict, '核心能玩，但新玩家不知道目标，商店按钮点了没反应');
  assert.deepEqual(
    review.issues.map(issue => issue.severity),
    ['blocker', 'major', 'minor', 'minor']
  );
  assert.deepEqual(
    seriousIssues(review).map(issue => issue.area),
    ['stability', 'onboarding']
  );
  const asked = polishPrompt(seriousIssues(review));
  assert.match(asked, /^An independent reviewer who did not build the game played this build/);
  assert.match(asked, /- \[blocker · stability\] The shop button does nothing\. Fix: Bind its tap\./);
  assert.doesNotMatch(asked, /coin sound/);
  assert.equal(
    reviewLine(review),
    '- **独立评审**：核心能玩，但新玩家不知道目标，商店按钮点了没反应（阻断 1 · 重要 1 · 次要 2）'
  );
  assert.equal(readReview('没有问题。'), null);
  assert.equal(readReview('{"issues": []}').issues.length, 0);
  assert.equal(reviewLine({ verdict: '', issues: [], unread: true }), '- **独立评审**：评审没有给出可读的结论');
  // The reviewer reads the folder, looks at the pictures, the self-play's first, and is told what Wing found.
  const prompt = reviewPrompt({
    seen: {
      shots: [
        { name: '1-opening.png', says: 'before any input' },
        { name: '4-autoplay.png', says: 'after the game played itself' }
      ]
    },
    findings: ['Not yet ready for players: 新手引导 (no hints).'],
    names: ['.wing/a.png', '.wing/b.png']
  });
  assert.match(prompt, /You are the lead designer and the QA lead of a game studio/);
  assert.match(prompt, /1\. \.wing\/a\.png: after the game played itself\n2\. \.wing\/b\.png: before any input/);
  assert.match(prompt, /- Not yet ready for players: 新手引导 \(no hints\)\./);
  assert.match(prompt, /Change nothing\./);
});

test('after its playtests a new game is reviewed by another session, polished once, and played again', async t => {
  const dir = folder(t);
  const shot = path.join(dir, 'shot.png');
  fs.writeFileSync(shot, 'png');
  const asked = [];
  const run = async prompt => {
    asked.push(prompt);
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    if (asked.length === 1) {
      fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
      fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: '集市', slots: [] }));
      return { ok: true, text: '做好了', session: 's' };
    }
    if (/^An independent reviewer/.test(prompt)) {
      fs.appendFileSync(path.join(dir, 'src', 'main.ts'), '// the shop button answers\n');
      return { ok: true, text: '商店按钮能用了，开局有提示', session: 's' };
    }
    return { ok: true, text: 'DONE', session: 's' };
  };
  const reviews = [];
  const plays = [];
  const outcome = await runStudio({
    dir,
    task: 'task',
    kind: 'codex',
    run,
    review: async (prompt, options) => {
      reviews.push({ prompt, options });
      return { ok: true, text: ANSWER };
    },
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async round => {
      plays.push(round);
      return {
        shots: [{ name: '4-autoplay.png', says: 'after the game played itself', file: shot }],
        errors: [],
        fps: 60
      };
    },
    previewId: 'review',
    rounds: 1
  });
  assert.equal(outcome.ok, true, outcome.error);
  // One review, by a session that is not the builder's, shown the pictures and what Wing found.
  assert.equal(reviews.length, 1);
  assert.deepEqual(reviews[0].options.images, [shot]);
  assert.match(reviews[0].prompt, /1\. shot\.png: after the game played itself/);
  assert.match(reviews[0].prompt, /Not yet ready for players: 中英双语/);
  // The builder polished the blocker and the major, not the minors, and the game was played again to see it.
  const polish = asked.find(prompt => /^An independent reviewer/.test(prompt));
  assert.match(polish, /The shop button does nothing/);
  assert.doesNotMatch(polish, /coin sound/);
  assert.deepEqual(plays, [1, 2]);
  assert.equal(outcome.review.polished, true);
  assert.match(reviewLine(outcome.review), /（阻断 1 · 重要 1 · 次要 2），已按评审打磨一轮$/);
  assert.ok(outcome.answers.includes('商店按钮能用了，开局有提示'));
});

test('an edit that builds no milestone is not reviewed', async t => {
  const dir = folder(t);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
  fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: '集市', slots: [] }));
  let reviewed = 0;
  const outcome = await runStudio({
    dir,
    task: 'edit',
    kind: 'codex',
    edit: true,
    run: async () => {
      fs.appendFileSync(path.join(dir, 'src', 'main.ts'), '// a lantern\n');
      return { ok: true, text: '挂了一盏灯', session: 's' };
    },
    review: async () => {
      reviewed += 1;
      return { ok: true, text: ANSWER };
    },
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async () => ({ shots: [], errors: [], fps: 60 }),
    previewId: 'review-edit',
    rounds: 1
  });
  assert.equal(outcome.ok, true, outcome.error);
  assert.equal(reviewed, 0);
  assert.equal(outcome.review, undefined);
});
