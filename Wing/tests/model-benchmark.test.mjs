// SPDX-License-Identifier: Apache-2.0
// The judging side of scripts/model-benchmark.mjs without a browser: the briefs, the order and the page of a blind
// sheet, the ballots that come back, the report, and that no agent starts unless it is named.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CRITERIA,
  blankBallot,
  judge,
  measureCompletedRun,
  readBallot,
  reportText,
  sheetPage,
  shuffled,
  signTest
} from '../scripts/model-benchmark-judging.mjs';
import { slotBudgets } from '../server/model-check.mjs';

const script = path.resolve(import.meta.dirname, '../scripts/model-benchmark.mjs');
const briefsFile = path.resolve(import.meta.dirname, '../scripts/model-briefs.json');

const ran = (brief, arm, run, more = {}) => ({ brief, arm, run, ok: true, engine: '7.3.2', findings: {}, ...more });
const rated = (brief, arm, run, overall, note) => ({
  brief,
  arm,
  run,
  ...Object.fromEntries(CRITERIA.map(([id]) => [id, overall])),
  ...(note ? { note } : {})
});
const full = (value, note = '') => ({ ...Object.fromEntries(CRITERIA.map(([id]) => [id, value])), note });

test('the briefs are twelve, three of each role with a budget, half of them in Chinese', () => {
  const briefs = JSON.parse(fs.readFileSync(briefsFile, 'utf8'));
  assert.equal(new Set(briefs.map(({ id }) => id)).size, 12);
  const roles = Object.groupBy(briefs, ({ role }) => role);
  assert.deepEqual(
    Object.entries(roles).map(([role, { length }]) => [role, length]),
    [
      ['hero', 3],
      ['figure', 3],
      ['prop', 3],
      ['scenery', 3]
    ]
  );
  assert.equal(briefs.filter(({ prompt }) => /\p{Script=Han}/u.test(prompt)).length, 6);
  const budgets = slotBudgets(briefs.map(({ id, role, budget }) => ({ id, kind: 'model3d', role, budget })));
  assert.equal(Object.keys(budgets).length, 12);
});

test('the seed alone sets the order of a sheet, and every run is on it once', () => {
  const runs = ['one', 'two', 'three'].flatMap(arm => ['1', '2', '3'].map(run => ran('fox', arm, run)));
  const names = list => list.map(({ arm, run }) => `${arm} ${run}`);
  const order = names(shuffled(runs, 'a'));
  assert.deepEqual(names(shuffled([...runs].reverse(), 'a')), order);
  assert.deepEqual([...order].sort(), names(runs).sort());
  // One seed may leave an order as it was; twenty do not put one arm first every time.
  const first = new Set(Array.from({ length: 20 }, (_, i) => shuffled(runs, `seed ${i}`)[0].arm));
  assert.equal(first.size, 3);
});

test('a sheet holds the request and the pictures, runs no text of the request, and loads nothing', () => {
  const pictures = [Buffer.from('first picture'), Buffer.from('second picture')];
  const html = sheetPage(blankBallot('the-ballot', '一只 <script>stolen()</script> & 狐狸', 2), pictures);
  assert.doesNotMatch(html, /<script>stolen/);
  assert.match(html, /一只 &lt;script&gt;stolen\(\)&lt;\/script&gt; &amp; 狐狸/);
  assert.match(html, /the-ballot/);
  const shown = [...html.matchAll(/src="data:image\/jpeg;base64,([^"]+)"/g)].map(([, data]) => data);
  assert.deepEqual(
    shown,
    pictures.map(picture => picture.toString('base64'))
  );
  assert.doesNotMatch(html, /https?:\/\/|<link|@import/);
  assert.equal([...html.matchAll(/type="number"[^>]* min="0" max="10"[^>]* required/g)].length, 10);
});

test('a ballot is read by the key of its sheet, and a run that made no model has 0 on it', () => {
  const key = {
    sheets: {
      fox: {
        ballot: 'fox-ballot',
        shown: [
          { brief: 'fox', arm: 'two', run: '1' },
          { brief: 'fox', arm: 'one', run: '1' }
        ],
        failed: [{ brief: 'fox', arm: 'one', run: '2' }]
      }
    }
  };
  const ballot = { ...blankBallot('fox-ballot', 'a fox', 2), ratings: { 1: full(8, 'good ears'), 2: full(4.5) } };
  const read = readBallot(ballot, key);
  assert.deepEqual(
    read.map(({ arm, run, overall, note }) => [arm, run, overall, note]),
    [
      ['two', '1', 8, 'good ears'],
      ['one', '1', 4.5, ''],
      ['one', '2', 0, undefined]
    ]
  );
  assert.throws(() => readBallot({ ...ballot, ballot: 'another' }, key), /belongs to no sheet/);
  // As it was handed out, one rating forgotten, above the scale, or in words.
  assert.throws(() => readBallot(blankBallot('fox-ballot', 'a fox', 2), key), /picture 1 has no likeness/);
  for (const wrong of [undefined, 11, -1, '8', Number.NaN])
    assert.throws(
      () => readBallot({ ...ballot, ratings: { 1: full(8), 2: { ...full(5), detail: wrong } } }, key),
      /picture 2 has no detail from 0 to 10/
    );
});

test('the sign test is exact and two-sided', () => {
  assert.equal(signTest(0, 0), 1);
  assert.equal(signTest(2, 0), 0.5);
  assert.equal(signTest(5, 0), 0.0625);
  assert.equal(signTest(0, 6), 0.03125);
  assert.equal(signTest(3, 3), 1);
  // 2 × (1 + 12 + 66) / 4096
  assert.equal(signTest(10, 2), 158 / 4096);
});

test('judges are averaged first, then runs, then briefs, and the spread is that of runs of one brief', () => {
  const runs = [
    ran('fox', 'one', '1'),
    ran('fox', 'one', '2'),
    ran('bridge', 'one', '1'),
    ran('fox', 'two', '1'),
    ran('bridge', 'two', '1'),
    ran('bridge', 'two', '2')
  ];
  const {
    arms,
    pairs,
    runs: judged
  } = judge(runs, [
    rated('fox', 'one', '1', 5),
    rated('fox', 'one', '1', 7),
    rated('fox', 'one', '2', 8),
    rated('fox', 'one', '2', 8),
    rated('bridge', 'one', '1', 3),
    rated('fox', 'two', '1', 7),
    rated('bridge', 'two', '1', 2)
  ]);
  assert.deepEqual(
    judged.map(({ overall, judges }) => [overall, judges]),
    [
      [6, 2],
      [8, 2],
      [3, 1],
      [7, 1],
      [2, 1],
      // Made after the sheet, and so on no ballot: without a rating, not with 0.
      [undefined, 0]
    ]
  );
  const [one, two] = arms;
  assert.deepEqual(one.briefs, { fox: 7, bridge: 3 });
  assert.equal(one.mean.overall, 5);
  // 6 and 8 about their mean; the brief that is harder for every arm adds nothing.
  assert.equal(one.spread, Math.SQRT2);
  assert.equal(two.mean.overall, 4.5);
  assert.equal(two.spread, null);
  assert.deepEqual(pairs, [{ a: 'one', b: 'two', briefs: 2, wins: 1, losses: 0, gap: 0.5, p: 1 }]);
});

test('a brief no run made a model of has no sheet, and its runs have 0 once there are ratings', () => {
  const runs = [
    ran('fox', 'one', '1'),
    ran('fox', 'two', '1'),
    { ...ran('bridge', 'one', '1'), ok: false },
    { ...ran('bridge', 'one', '2'), ok: false }
  ];
  const { arms, runs: judged } = judge(runs, [rated('fox', 'one', '1', 8), rated('fox', 'two', '1', 6)]);
  assert.deepEqual(
    judged.map(({ overall, judges }) => [overall, judges]),
    [
      [8, 1],
      [6, 1],
      [0, 0],
      [0, 0]
    ]
  );
  assert.deepEqual(arms[0].briefs, { fox: 8, bridge: 0 });
  assert.equal(arms[0].mean.overall, 4);
  assert.equal(judge(runs, []).arms[0].mean, null);
});

test('the report says when the briefs are too few, sums the findings and keeps its tables whole', () => {
  const runs = [
    ran('fox', 'one', '1', { seconds: 90, looks: 4, triangles: 1000, draws: 3, buildMs: 20, findings: { HIDDEN: 2 } }),
    ran('fox', 'one', '2', { seconds: 270, looks: 7, triangles: 3000, draws: 5, buildMs: 40, findings: { HIDDEN: 1 } }),
    { ...ran('fox', 'two', '1'), ok: false, error: 'src/model.ts:1:1: No | such\nname', findings: undefined }
  ];
  const text = reportText(runs, [
    rated('fox', 'one', '1', 8),
    rated('fox', 'one', '2', 6, 'the tail | is\nflat'),
    rated('fox', 'two', '1', 0)
  ]);
  assert.match(text, /\| one \| engine 7\.3\.2 \| 2 of 2 \| 3\.0 min \| 6 \| 2,000 \| 4 \| 30 \| HIDDEN 3 \|/);
  assert.match(text, /\| two \| engine 7\.3\.2 \| 0 of 1 \| - \| - \| - \| - \| - \| - \|/);
  assert.match(text, /\| fox \| 7\.0 \(8\.0, 6\.0\) \| 0\.0 \(0\.0\) \|/);
  assert.match(text, /\| one : two \| 1 : 0 \| 0 \| \+7\.0 \| 1\.000 \|/);
  assert.match(text, /too few to tell any two arms apart/);
  assert.match(text, /src\/model\.ts:1:1: No such name \|/);
  assert.match(text, /- fox, one, run 2: the tail \| is flat/);

  const large = ran('fox', 'one', '3', { unchecked: 'it has more triangles than Wing reads' });
  assert.match(reportText([large], []), /\| one \| [^\n]* \| 1 not checked \|/);
  assert.match(reportText([...runs, large], []), /\| one \| [^\n]* \| HIDDEN 3, 1 not checked \|/);

  // Six briefs won out of six are the fewest that tell two arms apart, and not of three arms.
  const many = arms =>
    ['a', 'b', 'c', 'd', 'e', 'f'].flatMap(brief => arms.map((arm, i) => rated(brief, arm, '1', 9 - i)));
  const report = arms =>
    reportText(
      many(arms).map(({ brief, arm }) => ran(brief, arm, '1')),
      many(arms)
    );
  assert.match(report(['one', 'two']), /\| one : two \| 6 : 0 \| 0 \| \+1\.0 \| 0\.031 \|/);
  assert.doesNotMatch(report(['one', 'two']), /too few/);
  assert.match(report(['one', 'two', 'three']), /With 3 pair\(s\) compared, p has to be below 0\.017 .* too few/);
});

test('a timed-out session keeps its cost but no partial model goes to the judges', async () => {
  const partial = await measureCompletedRun({ timedOut: true }, () => assert.fail('read a partial file'));
  assert.equal(partial.record.ok, false);
  assert.match(partial.record.error, /Timed out/);
  assert.equal(partial.picture, undefined);
  const ready = { record: { ok: true }, picture: 'fixture' };
  assert.equal(await measureCompletedRun({}, () => ready), ready);
  const report = reportText([ran('fox', 'one', '1', { ...partial.record, seconds: 600 })], []);
  assert.match(report, /0 of 1.*10.0 min/);
  assert.match(report, /Timed out before completion/);
  // A ballot from an older checkout may have scored a partial file.
  const past = ran('fox', 'one', '1', { timedOut: true, triangles: 300 });
  const given = [rated('fox', 'one', '1', 9, 'partial')];
  const [old] = judge([past], given).runs;
  assert.deepEqual([old.overall, old.ok, old.triangles, old.notes], [0, false, undefined, []]);
  assert.match(reportText([past], given), /0 of 1/);
});

test('a blind sheet never erases a folder of earlier judgments or silently changes its set of runs', t => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-sheets-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true, maxRetries: 3 }));
  const blind = path.join(out, 'blind');
  const original = path.join(blind, 'notes.txt');
  fs.mkdirSync(blind);
  fs.writeFileSync(original, 'previous session');
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ briefs: {}, runs: [] }));
  const invoke = action => spawnSync(process.execPath, [script, action, '--out', out], { encoding: 'utf8' });
  const first = invoke('sheet');
  assert.equal(fs.readFileSync(original, 'utf8'), 'previous session');
  assert.equal(first.status, 1);
  assert.match(first.stderr, /blind/);
  fs.writeFileSync(path.join(out, 'key.json'), '{}');
  const after = invoke('measure');
  assert.equal(after.status, 1);
  assert.match(after.stderr, /key.json/);
});

test('measure and sheet refuse two arms that share one picture on a case-insensitive disk', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-arm-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const briefs = path.join(dir, 'briefs.json');
  const brief = { id: 'fox', prompt: 'A fox' };
  fs.writeFileSync(briefs, JSON.stringify([brief]));
  const out = path.join(dir, 'out');
  const models = path.join(dir, 'models');
  fs.mkdirSync(path.join(models, 'fox', 'alpha'), { recursive: true });
  const picture = path.join(out, 'runs', 'fox', 'Alpha', '1', 'views.jpg');
  fs.mkdirSync(path.dirname(picture), { recursive: true });
  fs.writeFileSync(picture, 'original');
  const runs = [ran('fox', 'Alpha', '1')];
  const results = path.join(out, 'results.json');
  for (const action of ['measure', 'sheet']) {
    if (action === 'sheet') runs.push(ran('fox', 'alpha', '1'));
    const before = JSON.stringify({ version: 1, briefs: { fox: brief }, runs });
    fs.writeFileSync(results, before);
    const r = spawnSync(process.execPath, [script, action, '--out', out, '--briefs', briefs, '--models', models], {
      encoding: 'utf8'
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /same run folder/);
    assert.equal(fs.readFileSync(picture, 'utf8'), 'original');
    assert.equal(fs.readFileSync(results, 'utf8'), before);
    assert.equal(fs.existsSync(path.join(out, 'key.json')), false);
  }
});

test('ambiguous brief folders are refused before starting any sessions', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-briefs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const briefs = path.join(dir, 'briefs.json');
  for (const ids of [['fox', 'fox'], ['spoon/lid'], ['..'], ['fox.']]) {
    fs.writeFileSync(briefs, JSON.stringify(ids.map(id => ({ id, prompt: 'A fox' }))));
    const r = spawnSync(process.execPath, [script, 'measure', '--briefs', briefs, '--out', dir], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /brief folder/i);
    assert.equal(fs.existsSync(path.join(dir, 'runs')), false);
  }
});

test('without the name of an agent the script says how many sessions it would start, and starts none', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-benchmark-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'out');
  for (const [more, count] of [
    [[], 36],
    [['--only', 'fox,teapot', '--runs', '2'], 4]
  ]) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, 'measure', '--out', out, ...more], {
      encoding: 'utf8'
    });
    assert.equal(status, 1);
    assert.equal(stdout, '');
    assert.match(stderr, new RegExp(`This starts ${count} agent session\\(s\\).*--agent codex or --agent claude`));
    assert.equal(fs.existsSync(path.join(out, 'results.json')), false);
  }
});
