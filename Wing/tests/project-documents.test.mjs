// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { editDraft, finishSave, savedTarget, ProjectReads } from '../src/project-documents.ts';

const document = { id: 'game', projectKey: 'original' };
const base = { ...document, bible: 'disk' };
const pending = { base: 'disk', text: 'sent', saving: true };

test('the last project read wins, while a later rename and save only supersede their own fields', () => {
  const reads = new ProjectReads();
  const first = reads.begin();
  const load = reads.begin();
  assert.equal(reads.current(first), false);
  const oldName = reads.beginTitle();
  const newName = reads.beginTitle();
  assert.equal(reads.acceptTitle(oldName, { ...document, title: 'old' }), false);
  assert.ok(reads.acceptTitle(newName, { ...document, title: 'new' }));
  reads.saved(base);
  assert.ok(reads.current(load));
  assert.deepEqual(reads.reconcile(load, { project: { ...document, title: 'old' }, bible: 'old' }), {
    project: { ...document, title: 'new' },
    bible: 'disk'
  });
  const replaced = { project: { ...document, projectKey: 'another' }, bible: 'new folder' };
  assert.deepEqual(reads.reconcile(load, replaced), replaced);
  const next = reads.begin();
  reads.beginTitle(); // An unanswered request cannot promote an older accepted rename over this read.
  assert.deepEqual(reads.reconcile(next, { project: document, bible: 'external' }), {
    project: document,
    bible: 'external'
  });
});

test('a confirmed save advances the base of continued typing, including a return to the old text', () => {
  const changed = editDraft(pending, 'disk', 'disk');
  assert.deepEqual(finishSave(changed, 'sent'), { text: 'disk', base: 'sent', saving: false });
  assert.deepEqual(finishSave(editDraft(pending, 'disk', 'more'), 'sent'), {
    text: 'more',
    base: 'sent',
    saving: false
  });
  assert.equal(finishSave(pending, 'sent'), undefined);
  assert.deepEqual(finishSave(pending), { text: 'sent', base: 'disk', saving: false });
  assert.equal(finishSave({ text: '', base: 'x', saving: true }, ''), undefined);
  assert.equal(editDraft(undefined, 'disk', 'disk'), undefined);
  const changing = { base: 'x', text: 'xz', saving: false };
  assert.deepEqual(editDraft(changing, 'y', 'x'), { ...changing, text: 'x' });
});

test('save receipts must confirm the exact target and content or a matching separate copy', () => {
  assert.equal(savedTarget(base, base), undefined);
  const receipt = { projectId: document.id, projectKey: document.projectKey, bible: base.bible };
  assert.equal(savedTarget(base, receipt), document.projectKey);
  for (const wrong of [
    null,
    {},
    { ...receipt, projectKey: 'wrong' },
    { ...receipt, bible: 'other' },
    { ...receipt, projectId: 'different' },
    { ...receipt, autoForked: true }
  ]) {
    assert.equal(savedTarget(base, wrong), undefined);
  }
  const copy = { id: 'copy', projectKey: 'other' };
  const fork = {
    ...receipt,
    autoForked: true,
    projectId: copy.id,
    projectKey: copy.projectKey,
    bundle: { project: copy, bible: base.bible }
  };
  assert.equal(savedTarget(base, fork), 'other');
  const projection = {
    ...receipt,
    autoForked: true,
    projectId: copy.id,
    projectKey: copy.projectKey,
    copy,
    operation: 'same-write',
    sourceKey: base.projectKey
  };
  assert.equal(savedTarget(base, projection, 'same-write'), 'other');
  assert.equal(savedTarget(base, projection), undefined);
  for (const wrong of [
    { ...projection, operation: 'another' },
    { ...projection, sourceKey: 'elsewhere' },
    { ...projection, copy: { ...copy, projectKey: 'replacement' } },
    { ...projection, copy: { ...copy, id: base.id } },
    { ...projection, bundle: fork.bundle },
    { ...projection, bible: 'wrong' }
  ])
    assert.equal(savedTarget(base, wrong, 'same-write'), undefined);
  assert.equal(savedTarget(base, { ...fork, bundle: { project: document, bible: 'disk' } }), undefined);
});
