// SPDX-License-Identifier: Apache-2.0
// Exercise the public name inventory, paired guidance updates and release discovery.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { section } from '../../tools/changelog.mjs';
import { fileURLToPath } from 'node:url';
import {
  WAIVERS,
  agentText,
  judgeUpdates,
  previousRelease,
  newSignals,
  checkAgentNames,
  judgeAgentNames,
  namedIn,
  namesToTell,
  readWaivers
} from '../../tools/check-agent-names.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const item = (entry, name, member = null) => ({ entry, name, member });

// Break caught: a name counted as told when only a longer name, a bare member or another object's member is written.
test('AN01 a text names an export as written and a member as Name.member, whole', () => {
  assert.equal(namedIn('Call `createFoo(options)` once.', 'createFoo'), true);
  assert.equal(namedIn('createFooBar and refreshFoo', 'createFoo'), false);
  assert.equal(namedIn('CreateFoo', 'createFoo'), false);
  assert.equal(namedIn('scope.forget(value) runs no cleanup', 'Scope.forget'), true);
  assert.equal(namedIn('`Scope.forget`', 'Scope.forget'), true);
  assert.equal(namedIn('Scope.forgetAll and forget', 'Scope.forget'), false);
  assert.equal(namedIn('scope.Forget', 'Scope.forget'), false);
  assert.equal(namedIn('game.onContextChange', 'BrowserGame.onContextChange'), false);
  assert.equal(namedIn('BrowserGame.onContextChange', 'BrowserGame.onContextChange'), true);
});

// Break caught: a name added to two entries told twice, the members of a new export each asked for, or a changed
// default left out.
test('AN02 the names to tell: added exports, added members of exports the base had, and changed defaults', () => {
  const added = [
    item('@egret/engine', 'Scope', 'forget'),
    item('@egret/runtime', 'Scope', 'forget'),
    item('@egret/engine', 'createThing'),
    item('@egret/engine', 'createThing', 'call'),
    item('@egret/engine', 'ThingOptions'),
    item('@egret/engine', 'ThingOptions', 'size')
  ];
  const changes = [{ changed: [{ entry: '@egret/engine/ui', name: 'UiScreenStackOptions.calls', since: '7.3.0' }] }];
  assert.deepEqual(namesToTell(added, changes), [
    { name: 'Scope.forget', entries: ['@egret/engine', '@egret/runtime'] },
    { name: 'createThing', entries: ['@egret/engine'] },
    { name: 'ThingOptions', entries: ['@egret/engine'] },
    { name: 'UiScreenStackOptions.calls', entries: ['@egret/engine/ui'] }
  ]);
});

// Break caught: an unnamed name passed, a waiver ignored, or a waiver kept for a name a card names.
test('AN03 a name no card names fails unless waived, and a waiver of a named name is needless', () => {
  const names = [
    { name: 'Scope.forget', entries: ['@egret/engine'] },
    { name: 'createThing', entries: ['@egret/engine'] },
    { name: 'ThingOptions', entries: ['@egret/engine'] }
  ];
  const text = 'Call scope.forget(value) after ending a loader.';
  assert.deepEqual(judgeAgentNames({ names, text, waivers: [] }), {
    unnamed: [names[1], names[2]],
    needless: []
  });
  const waivers = [
    { name: 'ThingOptions', reason: 'An option type that createThing documents.' },
    { name: 'Scope.forget', reason: 'Named already.' }
  ];
  assert.deepEqual(judgeAgentNames({ names, text, waivers }), { unnamed: [names[1]], needless: ['Scope.forget'] });
});

// Break caught: a waiver without a reason, with a reason of several lines, repeated, or with keys of its own.
test('AN04 the waiver file lists each name once with a one-line reason', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-agent-names-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'guide'));
  const write = data => fs.writeFileSync(path.join(dir, WAIVERS), JSON.stringify(data));
  assert.deepEqual(readWaivers(dir), []);
  const good = { name: 'ThingOptions.size', reason: 'Read from the declaration.' };
  write({ schemaVersion: 1, waivers: [good] });
  assert.deepEqual(readWaivers(dir), [good]);
  for (const [waivers, refusal] of [
    [[{ name: 'ThingOptions' }], /waivers\[0\] has exactly name and reason/],
    [[{ ...good, reason: '' }], /reason is one line/],
    [[{ ...good, reason: 'one\ntwo' }], /reason is one line/],
    [[{ ...good, reason: 'x'.repeat(201) }], /at most 200 characters/],
    [[{ ...good, name: '`ThingOptions`' }], /name is a public name/],
    [[good, good], /waivers\[1\] repeats ThingOptions\.size/],
    [[{ ...good, entry: '@egret/engine' }], /has exactly name and reason/]
  ]) {
    write({ schemaVersion: 1, waivers });
    assert.throws(() => readWaivers(dir), refusal);
  }
  write({ waivers: [] });
  assert.throws(() => readWaivers(dir), /exactly schemaVersion 1/);
});

// Break caught: a change that adds a public name, or announces a changed default, that no card and no llms.txt names.
test('AN05 this tree pairs new public guidance with the topic routes required against its base', t => {
  const inside = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: root, encoding: 'utf8' });
  if (inside.status !== 0 || inside.stdout.trim() !== 'true') return t.skip('not a git checkout');
  assert.ok(agentText(root).includes('Changed in 7.3'));
  const result = checkAgentNames({ root });
  assert.deepEqual(
    result.unnamed.map(entry => entry.name),
    [],
    'explain these in a linked topic card, or justify individual names in ' + WAIVERS
  );
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.needless, [], 'remove these waivers from ' + WAIVERS);
});

const card = (id, body, area = 'assets') => ({ id, file: 'cards/' + area + '/' + id + '.txt', body, triggers: [id] });
const topic = card('images', 'Use `loadImage` to load the picture.');
const link = 'Read [Load a picture](guide/cards/assets/images.txt).';
const change = {
  cards: [topic],
  llms: link,
  before: new Map(),
  names: [{ name: 'loadImage', entries: ['@egret/engine'] }],
  signals: [],
  sources: ['packages/engine/src/images.ts']
};
const problems = edit => judgeUpdates({ ...change, ...edit });

test('AN06 a fresh topic body and the matching llms link are both needed for each new name', () => {
  assert.deepEqual(problems({}), []);
  for (const edit of [
    { cards: [] },
    { cards: [{ ...topic, body: 'Read the instructions.', triggers: ['loadImage'] }] },
    { llms: 'Call loadImage.' },
    { llms: link.replace('images.txt', 'other.txt') },
    { llms: '<!-- ' + link + ' -->' },
    { llms: '`' + link + '`' },
    { llms: '    ' + link },
    { llms: '\\[Load a picture](guide/cards/assets/images.txt)' },
    { llms: '```md\n' + link + '\n```' },
    { before: new Map([['llms.txt', link]]), llms: link + '\nUnrelated change.' },
    { before: new Map([['guide/' + topic.file, '---\nid: images\n---\n' + topic.body]]) },
    { names: [...change.names, { name: 'loadOther', entries: ['@egret/engine'] }] }
  ])
    assert.ok(problems(edit).length, JSON.stringify(edit));
});

test('AN07 a mechanism without an added name needs guidance or an explicit internal reason', () => {
  const noAPI = { names: [], cards: [], llms: '' };
  assert.deepEqual(problems({ ...noAPI, sources: [] }), []);
  assert.ok(problems(noAPI).length);
  const internal = [{ file: change.sources[0], internal: 'Only the private allocation strategy changed.' }];
  assert.deepEqual(problems({ ...noAPI, signals: internal }), []);
  assert.ok(
    problems({ ...noAPI, signals: internal, sources: [...change.sources, 'packages/engine/src/second.ts'] }).length
  );
  assert.ok(problems({ names: [], release: 'v7.4.0', signals: internal }).length);
  assert.ok(problems({ ...noAPI, names: change.names, signals: internal }).length);
  assert.ok(problems({ names: [], signals: [{ card: 'motion' }] }).length);
  assert.deepEqual(problems({ names: [], signals: [{ card: 'images' }] }), []);
});

test('AN08 stable engine tags use numeric order and exclude the candidate, previews and companion products', () => {
  const tags = ['v7.3.2', 'v7.3.11-preview.1', 'rsdk-v8.0.0', 'v7.3.10', 'v7.3.11', 'v8.0.0'];
  assert.equal(previousRelease(tags, 'v7.3.11'), 'v7.3.10');
  assert.equal(previousRelease(tags, 'v7.3.11-rc.1'), 'v7.3.10');
  assert.throws(() => previousRelease(tags, 'v7.3.2'), /previous stable/);
});

test('AN09 release discovery uses a versioned summary and its exact version query', () => {
  const release = 'v7.4.0';
  const summary = { ...card('changed-in-7-4', '7.4.0 adds loading. See `images`.', 'changes'), triggers: ['7.4.0'] };
  const llms = '7.4.0 ' + link;
  assert.deepEqual(problems({ release, llms, cards: [topic, summary] }), []);
  assert.ok(problems({ release, llms }).length);
  for (const body of ['7.4.0-rc.1 see images', '7.4.0 see images-extra', '7.4.0 see motion'])
    assert.ok(
      problems({
        release,
        llms: llms + '\nSee [motion](guide/cards/assets/motion.txt).',
        cards: [topic, card('motion', 'Move.'), { ...summary, body }]
      }).length,
      body
    );
  assert.ok(
    problems({
      names: [{ name: '@egret/engine/web/load' }],
      cards: [{ ...topic, body: 'Use @egret/engine/web/load-extra.' }]
    }).length
  );
  assert.ok(problems({ release, llms, cards: [topic, { ...summary, triggers: ['7.3.0'] }] }).length);
  assert.ok(problems({ release, cards: [topic, summary] }).length);
});

test('AN10 folding preserves changed defaults and mechanism checks without flagging old notes again', () => {
  const note = {
    date: '2026-12-21',
    en: { title: 'Images', body: 'Load pictures.' },
    changed: [{ entry: '@egret/engine', name: 'Picture.size', since: '7.4.0' }],
    guide: ['images']
  };
  const textOnly = { en: { title: 'Demo', body: '- Internal change to `file` · text' } };
  assert.deepEqual(newSignals(new Map(), [textOnly], ''), []);
  const internal = { ...textOnly, date: note.date, guide: { internal: 'Private.', files: change.sources } };
  assert.deepEqual(newSignals(new Map(), [], section(internal, 'en')), [
    { file: change.sources[0], internal: 'Private.' }
  ]);
  const folded = section(note, 'en');
  const expected = [...note.changed, { card: 'images' }];
  assert.deepEqual(newSignals(new Map(), [note], ''), expected);
  assert.deepEqual(newSignals(new Map(), [], folded), expected);
  const base = new Map([['changes/images.json', JSON.stringify(note)]]);
  assert.deepEqual(newSignals(base, [], folded), []);
  assert.deepEqual(newSignals(base, [note], folded), expected);
  assert.deepEqual(newSignals(new Map([['knowledge-base/en/CHANGELOG.md', folded]]), [], folded), []);
});
