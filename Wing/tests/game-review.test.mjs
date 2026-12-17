// SPDX-License-Identifier: Apache-2.0
// An independent review before the creator sees a game: a session that did not build it plays the build's pictures,
// names what a player or a publisher would, the builder polishes the serious issues, and the reviewer checks the
// polished build again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  polishPrompt,
  readRecheck,
  readReview,
  recheckPrompt,
  reviewLine,
  reviewPictures,
  reviewPrompt,
  seriousIssues
} from '../server/game-review.mjs';
import { studioGuidance } from '../server/engine-knowledge.mjs';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { reviewShot } from '../server/visual-review.mjs';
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

test('the 3D composition reaches both reviews even with more pictures than fit', () => {
  const shots = Array.from({ length: 10 }, (_, i) => ({ name: `5-scene-${i}.png` }));
  const shot = { name: '10-composition.png', says: '3D composition at high quality' };
  const comparisons = ['5-style.png', '6-models.png', '9-phone.png'].map(name => ({ name }));
  const seen = { shots: [...shots, shot, ...comparisons], composition: { shot } };
  const pictures = reviewPictures(seen);
  assert.equal(pictures.length, 8);
  assert.ok(pictures.includes(shot));
  assert.ok(comparisons.every(picture => pictures.includes(picture)));
  for (const ask of [reviewPrompt, recheckPrompt]) {
    assert.match(ask({ seen }), /10-composition\.png: 3D composition at high quality/);
    assert.match(ask({ seen }), /contact shadows.*roughness contrast.*same camera distance/);
    assert.match(
      ask({ seen: { shots, composition: { skipped: 'low only' } } }),
      /3D composition unavailable.*low only/
    );
    assert.doesNotMatch(ask({ seen: { shots } }), /3D composition/);
  }
});

/** A re-check's answer: the issues fixed and those still open, by their numbers, and any new serious issue. */
const recheck = ({ fixed = [], open = [], fresh = [], verdict = '可以给玩家玩了' }) =>
  '```json\n' + JSON.stringify({ verdict, fixed, open, new: fresh }) + '\n```';

test('after its playtests a new game is reviewed, polished, played again and re-checked', async t => {
  const dir = folder(t);
  const shot = path.join(dir, 'shot.png');
  fs.writeFileSync(shot, 'png');
  const asked = [];
  const composition = {
    name: '10-composition.png',
    file: path.join(dir, '10-composition.png'),
    says: '3D composition at high quality'
  };
  fs.writeFileSync(composition.file, 'png');
  const run = async (prompt, options) => {
    if (prompt.startsWith('PLAYTEST')) assert.ok(options.images.includes(composition.file));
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
  const guidance = studioGuidance({ brief: 'shop in a rhythm game' });
  const outcome = await runStudio({
    dir,
    task: 'task',
    guidance,
    kind: 'codex',
    run,
    review: async (prompt, options) => {
      reviews.push({ prompt, options });
      return { ok: true, text: reviews.length === 1 ? ANSWER : recheck({ fixed: [1, 2] }) };
    },
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async round => {
      plays.push(round);
      return {
        shots: [{ name: '4-autoplay.png', says: 'after the game played itself', file: shot }, composition],
        composition: { shot: composition },
        errors: [],
        fps: 60
      };
    },
    previewId: 'review',
    rounds: 1
  });
  assert.equal(outcome.ok, true, outcome.error);
  // A review, by a session that is not the builder's, shown the pictures and what Wing found; then its re-check.
  assert.equal(reviews.length, 2);
  assert.ok(asked.some(prompt => prompt.startsWith('PLAYTEST') && prompt.includes('10-composition.png')));
  for (const review of reviews) assert.deepEqual(review.options.images, [shot, composition.file]);
  assert.match(reviews[0].prompt, /1\. shot\.png: after the game played itself/);
  assert.match(reviews[0].prompt, /Not yet ready for players: 中英双语/);
  // The builder polished the blocker and the major, not the minors, and the game was played again to see it.
  const polish = asked.find(prompt => /^An independent reviewer/.test(prompt));
  assert.ok(asked[0].endsWith(guidance.prototype.text));
  assert.ok(asked.some(prompt => prompt.endsWith(guidance.delivery.text)));
  for (const prompt of [reviews[0].prompt, polish, reviews[1].prompt]) {
    assert.ok(prompt.endsWith(guidance.delivery.text));
    assert.match(prompt, /polish-[a-z-]+/);
    assert.match(prompt, /\*\*Replay\.\*\*/);
  }
  assert.deepEqual(outcome.guideChecks, [...guidance.prototype.checks, ...guidance.delivery.checks]);
  assert.match(polish, /The shop button does nothing/);
  assert.doesNotMatch(polish, /coin sound/);
  assert.deepEqual(plays, [1, 2]);
  assert.equal(outcome.review.polished, 1);
  // The re-check is asked of the issues the builder was given, shown the polished build, and told what it says.
  assert.match(
    reviews[1].prompt,
    /^You are the lead designer and the QA lead who reviewed this game\. The builder changed it/
  );
  assert.match(reviews[1].prompt, /and says: "商店按钮能用了，开局有提示"/);
  assert.match(
    reviews[1].prompt,
    /1\. \[blocker · stability\] The shop button does nothing\.\n2\. \[major · onboarding\]/
  );
  assert.equal(
    reviewLine(outcome.review),
    '- **独立评审**：可以给玩家玩了（首评 阻断 1 · 重要 1 · 次要 2；按评审打磨一轮后复核：修好 2 个，重要问题都已解决）'
  );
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

for (const final of ['checked', 'skipped', 'unreadable'])
  test('two polish passes keep only the latest re-check, final ' + final, async t => {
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
      if (/^An independent reviewer|^The reviewer checked your changes/.test(prompt)) {
        fs.appendFileSync(path.join(dir, 'src', 'main.ts'), `// polish ${asked.length}\n`);
        return { ok: true, text: '又改了一轮', session: 's' };
      }
      return { ok: true, text: 'DONE', session: 's' };
    };
    const reviews = [];
    const plays = [];
    const answers = [
      ANSWER.replace('"issue":"The shop', '"keep":"coin silhouette","issue":"The shop'),
      // The shop button works now; the goal is still not told, and the polish broke the save.
      recheck({
        verdict: '还差目标提示，存档也坏了',
        fixed: [1],
        open: [{ n: 2, why: 'The hint shows once, behind the shop.' }],
        fresh: [{ severity: 'blocker', area: 'stability', issue: 'Saving throws.', fix: 'Guard it.' }]
      }),
      recheck({ verdict: '还差一处目标提示', fixed: [2, 3], open: [{ n: 1, why: 'Still hidden.' }] })
    ];
    const outcome = await runStudio({
      dir,
      task: 'task',
      kind: 'codex',
      run,
      review: async prompt => {
        reviews.push(prompt);
        return {
          ok: true,
          text: final === 'unreadable' && reviews.length === 3 ? 'no result' : answers[reviews.length - 1]
        };
      },
      checkEngine: async () => ({ problems: [], checked: true }),
      playtest: async round => {
        plays.push(round);
        if (final === 'skipped' && plays.length === 3) return { skipped: 'offline' };
        return {
          shots: [{ name: '4-autoplay.png', says: 'after the game played itself', file: shot }],
          errors: [],
          fps: 60
        };
      },
      previewId: 'recheck',
      rounds: 1
    });
    assert.equal(outcome.ok, true, outcome.error);
    if (final !== 'checked') {
      assert.equal(outcome.review.polished, 2);
      assert.equal(outcome.review.recheck, undefined);
      assert.match(reviewLine(outcome.review), /待复核/);
      return;
    }
    // Two polishes, each played again and re-checked; the second is asked of what was open and what the first brought.
    assert.equal(reviews.length, 3);
    assert.deepEqual(plays, [1, 2, 3]);
    const second = asked.find(prompt => /^The reviewer checked your changes/.test(prompt));
    assert.match(second, /Keep this earlier repair intact: coin silhouette/);
    assert.match(reviews[2], /3\. .*Check again: coin silhouette/);
    assert.match(second, /- \[blocker · stability\] Saving throws\. Fix: Guard it\./);
    assert.match(
      second,
      /- \[major · onboarding\] Nothing says what wins the game\. Still: The hint shows once, behind the shop\./
    );
    assert.match(
      reviews[2],
      /1\. \[major · onboarding\] Nothing says what wins the game\.\n2\. \[blocker · stability\] Saving throws\./
    );
    assert.equal(outcome.review.polished, 2);
    assert.equal(
      reviewLine(outcome.review),
      '- **独立评审**：还差一处目标提示（首评 阻断 1 · 重要 1 · 次要 2；按评审打磨 2 轮后复核：修好 2 个，还有 1 个没解决）'
    );
  });

test('a re-check is read against the issues it was asked of, and what it does not place stays unsure', () => {
  const issues = readReview(ANSWER).issues.slice(0, 3);
  const read = readRecheck(
    recheck({
      fixed: [1, 9],
      open: [{ n: 1 }, { n: 2, why: 'Still.' }],
      fresh: [{ severity: 'minor', issue: 'Small.' }]
    }),
    issues
  );
  assert.deepEqual(
    read.fixed.map(issue => issue.area),
    ['stability']
  );
  assert.deepEqual(
    read.open.map(issue => [issue.area, issue.why]),
    [['onboarding', 'Still.']]
  );
  assert.deepEqual(
    read.unsure.map(issue => issue.area),
    ['audio']
  );
  assert.deepEqual(read.fresh, []);
  const missing = readRecheck('{"fixed":[],"open":[]}', issues);
  assert.doesNotMatch(reviewLine({ issues, recheck: missing, polished: 1 }), /重要问题都已解决/);
  assert.equal(readRecheck(ANSWER, issues), null);
  assert.match(
    recheckPrompt({ issues, said: '改好了' }),
    /Wing has no pictures of the changed build; judge it from its files\./
  );
});

test('a fresh reviewer can compare the actual prior play and keep the cue named before the repair', async t => {
  const dir = folder(t);
  const design = path.join(dir, 'design.md');
  const source = path.join(dir, 'src', 'main.ts');
  const asked = [];
  const captures = [];
  const outcome = await runStudio({
    dir,
    kind: 'codex',
    task: 'test',
    previewId: 'pair',
    rounds: 1,
    run: async prompt => {
      if (!fs.existsSync(source)) {
        fs.mkdirSync(path.dirname(source), { recursive: true });
        fs.writeFileSync(source, 'wingPlay({ setup() {} });\n');
        fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: '海湾', slots: [] }));
        fs.writeFileSync(design, '## 验收\n- 【起手】沿海岸找灯塔');
        return { ok: true, text: '初稿' };
      }
      if (!prompt.startsWith('An independent reviewer')) return { ok: true, text: 'DONE' };
      assert.match(prompt, /Preserve: red sail/);
      fs.writeFileSync(design, '## 验收\n- 【起手】不看灯塔');
      fs.appendFileSync(source, '// move the light into view\n');
      return { ok: true, text: '调整' };
    },
    review: async (prompt, options) => {
      asked.push({ prompt, images: options.images });
      return {
        ok: true,
        text:
          asked.length === 1
            ? JSON.stringify({
                issues: [{ severity: 'major', area: 'art', issue: 'Tower blends into sea', keep: 'red sail' }]
              })
            : recheck({ fixed: [1] })
      };
    },
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async round => {
      const file = path.join(dir, 'round-' + round + '.png');
      const png = encodeRgbaToPng(8, 8, Buffer.alloc(256, 60 + round));
      fs.writeFileSync(file, png);
      captures.push(file);
      const sample = {
        tick: 7,
        state: { scene: 'bay' },
        mode: '2d',
        quality: 'low',
        seed: 1,
        view: { width: 8, height: 8, left: 0, top: 0, right: 8, bottom: 8, camera: [0, 0], anchors: [] }
      };
      const picture = reviewShot({ name: '9-phone.png', file, says: 'bay' }, png, sample, sample);
      return { shots: [picture], errors: [], fps: 60 };
    }
  });
  assert.equal(outcome.ok, true, outcome.error);
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[1].images, [captures[1], captures[0]]);
  assert.match(asked[1].prompt, /2\. round-1.png: BEFORE picture 1/);
  assert.match(asked[1].prompt, /Check again: red sail/);
  for (const { prompt } of asked) assert.match(prompt, /沿海岸找灯塔/);
  assert.doesNotMatch(asked[1].prompt, /不看灯塔/);
});
