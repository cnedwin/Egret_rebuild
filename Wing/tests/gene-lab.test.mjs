// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import fs from 'node:fs';
import { listProjectSourceFiles } from '../server/ts-modular.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  playtestLessons,
  lessonBrief,
  buildGeneLab,
  applyGeneFeedback,
  startGeneTrial,
  gameplayDigest,
  trialMadeEdit
} from '../server/gene-lab.mjs';

const files = content => [{ path: 'src/main.ts', content }];
const input = {
  project: { id: 'bay', revision: 1, gameGenre: 'driving', controls: '左右转向、按住漂移', genes: ['perfect-parry'] },
  sourceFiles: files('function turn(car){car.steer++; car.drift=true;}')
};
const has = (list, id) => list.some(item => item.id === id);
test('two different sources unlock an optional check, a rejection withdraws it', () => {
  let book = {};
  const id = 'drift-release';
  function compare(source, variant, action = 'keep') {
    const item = { ...input, project: { ...input.project, id: source } };
    const lab = buildGeneLab({ ...item, notebook: book });
    const after = {
      ...input,
      project: { ...input.project, id: variant, revision: 2 },
      sourceFiles: files('if(car.drift && car.charge)car.boost=1')
    };
    book = startGeneTrial(book, lab, id, after);
    const vote = buildGeneLab({ ...after, notebook: book });
    book = applyGeneFeedback(book, vote, action, id, vote.version, true);
  }
  compare('first', 'v1');
  compare('first', 'v2');
  assert.equal(book.affinity.driving[id], 1);
  assert.deepEqual(playtestLessons(book, 'driving'), []);
  compare('second', 'v3');
  assert.equal(lessonBrief(book, 'driving'), '');
  const lab = buildGeneLab({ ...input, notebook: book });
  assert.equal(lab.lessons[0].count, 2);
  book = applyGeneFeedback(book, lab, 'use-check', id, lab.version);
  assert.equal(lessonBrief(book, 'puzzle'), '');
  assert.match(lessonBrief(book, 'driving'), /同速进同一弯/);
  assert.doesNotMatch(lessonBrief(book, 'driving'), /car\.|first|second|v3/);
  compare('third', 'v4', 'reject');
  assert.equal(lessonBrief(book, 'driving'), '');
  compare('third', 'v5');
  assert.equal(lessonBrief(book, 'driving'), '');
});

test('gene fit uses actual controls, checks missing prerequisites and does not repeat mechanics', () => {
  const lab = buildGeneLab(input);
  assert.ok(has(lab.suggestions, 'drift-release'));
  assert.ok(has(lab.blocked, 'perfect-parry'));
  assert.ok(!has(lab.suggestions, 'perfect-parry'));
  const nocontrol = buildGeneLab({
    ...input,
    project: { ...input.project, controls: '点选赛道，不支持漂移' },
    sourceFiles: files('// drift boost\nconst title="drift boost"')
  });
  assert.ok(has(nocontrol.blocked, 'drift-release'));
  const existing = buildGeneLab({ ...input, sourceFiles: files('if (car.drift && car.charge>0) car.boost=1') });
  assert.ok(has(existing.present, 'drift-release'));
  const puzzle = buildGeneLab({
    project: { id: 'a', gameGenre: 'puzzle' },
    sourceFiles: files('function undo(){return history.pop()} function hint(){return solve(board)}')
  });
  assert.ok(has(puzzle.present, 'hints-undo'));
  assert.ok(!has(puzzle.suggestions, 'hints-undo'));
});
test('hiding belongs to one game, stale actions refuse, restore makes it available again', () => {
  const lab = buildGeneLab(input),
    id = 'drift-release';
  const notebook = applyGeneFeedback({}, lab, 'hide', id, lab.version);
  const next = buildGeneLab({ ...input, notebook });
  assert.ok(has(next.hidden, id));
  assert.throws(() => applyGeneFeedback(notebook, next, 'restore', id, lab.version));
  assert.ok(has(buildGeneLab({ ...input, project: { ...input.project, id: 'other' }, notebook }).suggestions, id));
  const restored = applyGeneFeedback(notebook, next, 'restore', id, next.version);
  assert.ok(has(buildGeneLab({ ...input, notebook: restored }).suggestions, id));
});
test('a trial is evidence of a change only, later edits invalidate the verdict', () => {
  const lab = buildGeneLab(input);
  const id = 'drift-release';
  const after = {
    ...input,
    project: { ...input.project, id: 'b', revision: 2 },
    sourceFiles: files('if (car.drift && car.charge>0) car.boost=1')
  };
  const notebook = startGeneTrial({}, lab, id, after);
  const pending = buildGeneLab({ ...after, notebook });
  assert.equal(pending.trial.state, 'pending');
  assert.ok(!notebook.affinity?.driving?.[id]);
  const changed = buildGeneLab({ ...after, notebook, sourceFiles: files('car.stop()') });
  assert.equal(changed.trial.state, 'stale');
  assert.throws(() => applyGeneFeedback(notebook, changed, 'keep', id, changed.version, true));
  for (const action of ['keep', 'reject']) {
    for (const compared of [false, undefined, 'true']) {
      assert.throws(() => applyGeneFeedback(notebook, pending, action, id, pending.version, compared));
    }
  }
  const kept = applyGeneFeedback(notebook, pending, 'keep', id, pending.version, true);
  assert.equal(kept.affinity.driving[id], 1);
  const done = buildGeneLab({ ...after, notebook: kept });
  assert.equal(done.trial.state, 'kept');
  assert.throws(() => applyGeneFeedback(kept, done, 'keep', id, done.version, true));
  assert.ok(!JSON.stringify(kept).includes('car.'));
  assert.equal(
    gameplayDigest(input),
    gameplayDigest({ ...input, sourceFiles: files(input.sourceFiles[0].content + ' // note') })
  );
});

test('learning is opt-in, ignores private code and offers a rule only when the other game can receive it', () => {
  const observed = {
    project: { id: 'private', gameGenre: 'action' },
    sourceFiles: files('export function onPerfectDodge(privatePilot) { privatePilot.energy += 4 }')
  };
  const destination = {
    project: { id: 'other', gameGenre: 'action' },
    sourceFiles: files(
      'export function onPerfectDodge(ship){ ship.shield = true; } export function thrust(ship){ship.energy -= 1}'
    )
  };
  const id = 'pattern-dodge-energy';
  const lab = buildGeneLab(observed);
  assert.ok(has(lab.discoveries, id));
  assert.throws(() => applyGeneFeedback({}, lab, 'learn', 'pattern-kill-resource', lab.version));
  assert.ok(!has(buildGeneLab(destination).suggestions, id));
  const notebook = applyGeneFeedback({}, lab, 'learn', id, lab.version);
  assert.ok(!JSON.stringify(notebook).includes('private'));
  const withoutMeter = buildGeneLab({
    ...destination,
    notebook,
    sourceFiles: files('export function onPerfectDodge(ship){ ship.shield = true; }')
  });
  assert.ok(has(withoutMeter.blocked, id));
  assert.ok(!has([...withoutMeter.suggestions, ...withoutMeter.alternatives], id));
  const offer = buildGeneLab({ ...destination, notebook });
  assert.ok(has(offer.suggestions, id));
  assert.ok(!JSON.stringify(offer).includes('privatePilot'));
  assert.ok(has(buildGeneLab({ ...input, notebook }).blocked, id));
  assert.ok(!has(buildGeneLab({ ...observed, notebook }).suggestions, id));
  const forgotten = applyGeneFeedback(notebook, offer, 'forget', id, offer.version);
  assert.ok(!has(buildGeneLab({ ...destination, notebook: forgotten }).suggestions, id));
});

test('a clear anchor can carry a rule across genres, without filling a blank project with advice', () => {
  const borrowed = buildGeneLab({ ...input, project: { ...input.project, gameGenre: 'exploration' } });
  assert.ok(has(borrowed.suggestions, 'drift-release'));
  assert.ok(borrowed.suggestions.find(item => item.id === 'drift-release').goal);
  assert.equal(buildGeneLab({ project: { id: 'unknown' }, sourceFiles: [] }).suggestions.length, 0);
});
test('the actual templates never offer the already implemented reward, drift and undo loops', () => {
  for (const [name, ids] of [
    ['five-lanterns', ['pick-of-three', 'telegraphs']],
    ['inkfeather-seven', ['pick-of-three', 'boss-finale']],
    ['tidelight', ['hints-undo']],
    ['kitewake', ['drift-release']],
    ['stitch-of-light', ['jump-grace']]
  ]) {
    const dir = path.resolve(import.meta.dirname, '../games', name);
    const project = JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'));
    const lab = buildGeneLab({ project, sourceFiles: listProjectSourceFiles(dir) });
    for (const id of ids) {
      assert.ok(has(lab.present, id), name + ' already has ' + id);
      assert.ok(!has(lab.suggestions, id));
    }
  }
});

test('rendering math is not level progress, and executable code decides if a trial changed', () => {
  const project = { id: 'p', gameGenre: 'action' };
  const sourceFiles = files('var ground=Math.round(background.x);');
  const lab = buildGeneLab({ project, sourceFiles });
  assert.ok(has(lab.blocked, 'pick-of-three'));
  const code = 'function play(){ return 1; }';
  assert.equal(
    gameplayDigest({ code, sourceFiles }),
    gameplayDigest({
      code: code + ' /*' + '.'.repeat(550000) + '*/',
      sourceFiles: [...sourceFiles, { path: 'src/unused.ts', content: 'throw 123;' }]
    })
  );
  assert.notEqual(
    gameplayDigest({ code, sourceFiles }),
    gameplayDigest({ code: 'function play(){return 0}', sourceFiles })
  );
});

test('similar words in unrelated code do not turn an action game into a driving or building game', () => {
  const project = { id: 'fighter', gameGenre: 'action', controls: '跳、闪身、格挡' };
  const sourceFiles = files(
    'function draw(car, beam, weight, drift, workshop, craft, order, game, player, checkpoint, task){ game.x=car.x + drift; return beam * weight; }'
  );
  const lab = buildGeneLab({ project, sourceFiles });
  for (const id of ['drift-release', 'stress-preview', 'district-focus', 'zone-relay'])
    assert.ok(!has([...lab.suggestions, ...lab.alternatives], id));
});

test('an agent explicitly reporting no change cannot claim a concurrent external edit', () => {
  assert.equal(trialMadeEdit({ unchanged: true }, 'a', 'b'), false);
  assert.equal(trialMadeEdit({ assistantMessage: { meta: { offline: true } } }, 'a', 'b'), false);
  assert.equal(trialMadeEdit({}, 'a', 'a'), false);
  assert.equal(trialMadeEdit({}, 'a', 'b'), true);
});

const findProposal = (lab, id) => [...lab.suggestions, ...lab.alternatives].find(item => item.id === id);

test('adapt a recommendation to the actual resource and the player decision', () => {
  const action = { id: 'bird', gameGenre: 'survivors', controls: '羽闪' };
  const base = 'function fight(enemy, actor){ actor.damage++; actor.dashCharges--; actor.dashRechargeAt=2; }';
  const dash = buildGeneLab({ project: action, sourceFiles: files(base) });
  const ordinary = buildGeneLab({ project: action, sourceFiles: files(base + 'function resolveDodge() {}') });
  assert.ok(findProposal(ordinary, 'narrow-escape'));
  const idea = findProposal(dash, 'narrow-escape');
  assert.match(idea.prompt, /充能/);
  assert.doesNotMatch(idea.prompt, /消耗体力|回复体力|体力回复/);
  assert.match(idea.prompt, /生命/);
  const after = {
    project: { ...action, id: 'next' },
    sourceFiles: files(base + 'function resolveFeatherDodge(r){advanceDashRecharge(r)}')
  };
  const lab = buildGeneLab(after);
  assert.ok(has(lab.present, 'narrow-escape'));
  assert.ok(!findProposal(lab, 'narrow-escape'));
  const notebook = startGeneTrial({}, dash, idea.id, after);
  assert.equal(buildGeneLab({ ...after, notebook }).trial.check, idea.check);
  const turn = { id: 'board', gameGenre: 'match-cards' };
  const moves = 'function swap(actor){actor.swapsLeft--;actor.score++;actor.turn++;}';
  const cards = buildGeneLab({ project: turn, sourceFiles: files(moves) });
  const task = findProposal(cards, 'combo-fever');
  assert.match(task.prompt, /主动/);
  assert.match(task.prompt, /思考/);
  assert.doesNotMatch(task.prompt, /主动停顿|失误清零/);
  assert.ok(
    has(
      buildGeneLab({
        project: turn,
        sourceFiles: files(moves + 'function frenzyReady(actor){return actor.swapCombo>=2}')
      }).present,
      'combo-fever'
    )
  );
  assert.ok(
    findProposal(
      buildGeneLab({ project: turn, sourceFiles: files(moves + 'function drawFrenzyTitle(ui){ui.comboLabel++}') }),
      'combo-fever'
    )
  );
});

test('a daily sign-in is not an in-round weather clock', () => {
  const project = { id: 'market', gameGenre: 'management', controls: '合成点心' };
  const dated = 'function checkin(s){s.day++;s.signedDays++;}';
  const calendar = buildGeneLab({ project, sourceFiles: files(dated) });
  assert.ok(has(calendar.blocked, 'day-weather'));
  const active = buildGeneLab({
    project,
    sourceFiles: files(dated + 'function prepare(s){s.streetMs++;s.energy--;s.orders++;}')
  });
  assert.match(findProposal(active, 'day-weather').prompt, /合成/);
});

test('indeterminate trials guide another attempt without teaching a genre preference', () => {
  const lab = buildGeneLab(input),
    id = 'drift-release';
  const after = {
    ...input,
    project: { ...input.project, id: 'copy' },
    sourceFiles: files('function turn(c){ c.steer+=2; }')
  };
  const initial = startGeneTrial({ affinity: { driving: { [id]: 1 } } }, lab, id, after);
  for (const action of ['tie', 'unclear', 'problem']) {
    const pending = buildGeneLab({ ...after, notebook: initial });
    const notebook = applyGeneFeedback(initial, pending, action, id, pending.version);
    assert.deepEqual(notebook.affinity, initial.affinity);
    const done = buildGeneLab({ ...after, notebook });
    assert.equal(done.trial.state, action);
    assert.throws(() => applyGeneFeedback(notebook, done, 'keep', id, done.version, true));
    const orig = buildGeneLab({ ...input, notebook });
    assert.equal(orig.comparison.state, action);
    if (action !== 'tie') {
      const retry = findProposal(orig, id);
      assert.match(retry.prompt, /上次/);
      assert.doesNotMatch(
        findProposal(buildGeneLab({ ...input, notebook, project: { ...input.project, revision: 3 } }), id).prompt,
        /上次/
      );
      assert.doesNotMatch(
        findProposal(buildGeneLab({ ...input, notebook, project: { ...input.project, id: 'neighbor' } }), id).prompt,
        /上次/
      );
    }
  }
});

test('a vote repeated in an older notebook counts once and never brings its own text into lessons', () => {
  const keep = { id: 'drift-release', genre: 'driving', owner: 'original', keep: true, check: 'private words' };
  const book = { comparisons: [keep, { ...keep }, { ...keep, owner: '' }] };
  assert.deepEqual(playtestLessons(book, 'driving'), []);
  book.comparisons.push({ ...keep, owner: 'another' });
  const [lesson] = playtestLessons(book, 'driving');
  assert.equal(lesson.count, 2);
  assert.doesNotMatch(lesson.check, /private words/);
  book.comparisons.unshift({ ...keep, keep: false });
  assert.deepEqual(playtestLessons(book, 'driving'), []);
});

test('the two comparisons and opt-in refer to the same decision, even if the trial changed its controls', () => {
  for (const [id, variant, gameGenre, controls, source] of [
    ['combo-fever', 'turnBoard', 'match-cards', '', 'function swap(s){s.swapsLeft--;s.score++;s.turn++;}'],
    [
      'narrow-escape',
      'chargeDash',
      'survivors',
      '羽闪',
      'function fight(enemy,actor){actor.damage++;actor.dashCharges--;actor.dashRechargeAt=2;}'
    ],
    ['day-weather', 'mergeMarket', 'management', '合成点心', 'function prepare(s){s.streetMs++;s.energy--;s.orders++;}']
  ]) {
    const make = (name, notebook) =>
      buildGeneLab({ project: { id: name, gameGenre, controls }, sourceFiles: files(source), notebook });
    const original = make('first', {}),
      idea = findProposal(original, id),
      genre = original.genre;
    const compare = (owner, notebook, legacy = false, action = 'keep') => {
      const after = {
        project: { id: 'variant-' + owner, gameGenre },
        sourceFiles: files('function applied(){return true}')
      };
      const trial = startGeneTrial(notebook, make(owner, notebook), id, after);
      const pending = buildGeneLab({ ...after, notebook: trial });
      if (legacy) {
        delete trial.projects[pending.scope].trial.variant;
        trial.projects[pending.scope].trial.check = idea.check;
      }
      const vote = buildGeneLab({ ...after, notebook: trial });
      assert.equal(vote.trial.check, idea.check);
      return applyGeneFeedback(trial, vote, action, id, vote.version, true);
    };
    let book = compare('first', {});
    assert.equal(book.comparisons[0].variant, variant);
    book.comparisons.push({ id, genre, owner: 'unrelated', variant: 'base', keep: true });
    assert.deepEqual(playtestLessons(book, genre), []);
    book = compare('second', book, true);
    const lab = make('next', book);
    const [lesson] = lab.lessons;
    assert.notEqual(lesson.id, id);
    assert.equal(lesson.count, 2);
    assert.equal(lesson.check, idea.check);
    assert.throws(() => applyGeneFeedback(book, lab, 'use-check', id, lab.version));
    book = applyGeneFeedback(book, lab, 'use-check', lesson.id, lab.version);
    assert.ok(lessonBrief(book, genre).includes(idea.check));
    assert.doesNotMatch(lessonBrief(book, genre), /主动停顿|private words/);
    book = compare('first', book, false, 'reject');
    assert.equal(lessonBrief(book, genre), '');
    book = compare('first', book);
    assert.equal(lessonBrief(book, genre), '');
  }
});
