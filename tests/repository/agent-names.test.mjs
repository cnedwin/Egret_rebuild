// SPDX-License-Identifier: Apache-2.0
// A public name that a change adds, or whose default it changes, reaches agents through a card or llms.txt, or is
// waived with a reason. tools/check-agent-names.mjs is the check; these cases hold its rules and run it on this tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  WAIVERS,
  agentText,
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
test('AN05 every name this tree adds against its base is named by a card, llms.txt or a waiver', t => {
  const inside = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: root, encoding: 'utf8' });
  if (inside.status !== 0 || inside.stdout.trim() !== 'true') return t.skip('not a git checkout');
  assert.ok(agentText(root).includes('Changed in 7.3'));
  const result = checkAgentNames({ root });
  assert.deepEqual(
    result.unnamed.map(entry => entry.name),
    [],
    'name these in a card or llms.txt, or waive them in ' + WAIVERS
  );
  assert.deepEqual(result.needless, [], 'remove these waivers from ' + WAIVERS);
});
