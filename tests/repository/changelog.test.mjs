// SPDX-License-Identifier: Apache-2.0
// Changelog entries as files: the ones waiting in the repository are well formed, a malformed one is refused with
// its reason, and folding puts them first in both changelogs, newest first, and removes their files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHANGELOGS, foldChanges, foldInto, readChanges, section } from '../../tools/changelog.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const entry = (date, title, zh = '中文' + title) => ({
  date,
  en: { title, body: `What ${title} does.` },
  zh: { title: zh, body: `${zh}做了什么。` }
});
function sandbox(changes, english = '# Changelog\n\nIntro.\n\n## Old — 2026-01-01\n\nOld body.\n') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-changelog-'));
  fs.mkdirSync(path.join(dir, 'changes'));
  for (const [name, value] of Object.entries(changes))
    fs.writeFileSync(path.join(dir, 'changes', name), typeof value === 'string' ? value : JSON.stringify(value));
  for (const file of Object.values(CHANGELOGS)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), english);
  }
  return dir;
}

// Break caught: let a malformed entry wait in the repository until a fold fails on it.
test('CL01 every entry waiting in the repository is well formed', () => {
  for (const waiting of readChanges(root)) assert.match(waiting.date, /^\d{4}-\d{2}-\d{2}$/);
});

// Break caught: take an entry missing a language, with a heading of its own, a bad date or a bad file name.
test('CL02 a malformed entry is refused with its file and reason', () => {
  const cases = {
    'no-zh.json': [{ date: '2026-11-20', en: { title: 'T', body: 'B' } }, /exactly date, en and zh/],
    'bad-date.json': [{ ...entry('2026-13-40', 'T') }, /YYYY-MM-DD/],
    'heading.json': [{ ...entry('2026-11-20', 'T'), en: { title: 'T', body: '## Inside\n\nB' } }, /no heading/],
    'two-lines.json': [{ ...entry('2026-11-20', 'T'), en: { title: 'T\nU', body: 'B' } }, /one line/],
    'extra.json': [{ ...entry('2026-11-20', 'T'), pr: 1 }, /exactly date, en and zh/],
    'reserved.json': [
      { ...entry('2026-12-21', 'T'), en: { title: 'T', body: '  ### Agent guidance\n\nTest' } },
      /headings are generated/
    ],
    'broken.json': ['{', /not JSON/]
  };
  for (const [name, [value, reason]] of Object.entries(cases)) {
    const dir = sandbox({ [name]: value });
    assert.throws(
      () => readChanges(dir),
      error => error.message.startsWith('changes/' + name) && reason.test(error.message)
    );
  }
  assert.throws(() => readChanges(sandbox({ 'Upper_Case.json': entry('2026-11-20', 'T') })), /lower case words/);
});

// Break caught: fold oldest first, lose the opening lines, glue two entries together, or leave the files behind.
test('CL03 folding puts entries first, newest first, in both languages, and removes their files', () => {
  const dir = sandbox({
    'b-second.json': entry('2026-11-20', 'Second'),
    'a-first.json': entry('2026-11-20', 'First'),
    'older.json': entry('2026-11-19', 'Older')
  });
  assert.deepEqual(foldChanges(dir), ['changes/a-first.json', 'changes/b-second.json', 'changes/older.json']);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'changes')), []);
  const english = fs.readFileSync(path.join(dir, CHANGELOGS.en), 'utf8');
  assert.equal(
    english,
    '# Changelog\n\nIntro.\n\n' +
      '## First — 2026-11-20\n\nWhat First does.\n\n' +
      '## Second — 2026-11-20\n\nWhat Second does.\n\n' +
      '## Older — 2026-11-19\n\nWhat Older does.\n\n' +
      '## Old — 2026-01-01\n\nOld body.\n'
  );
  const chinese = fs.readFileSync(path.join(dir, CHANGELOGS.zh), 'utf8');
  assert.match(chinese, /## 中文First — 2026-11-20\n\n中文First做了什么。\n\n## 中文Second/);
  assert.deepEqual(foldChanges(dir), []);
  assert.equal(fs.readFileSync(path.join(dir, CHANGELOGS.en), 'utf8'), english);
});

// Break caught: drop a changelog that has no entry yet, or fold into the middle of an entry.
test('CL04 a changelog with no entry yet takes the first after its opening lines', () => {
  assert.equal(
    foldInto('# Changelog\n\nIntro.\n', [section(entry('2026-11-20', 'New'), 'en')]),
    '# Changelog\n\nIntro.\n\n## New — 2026-11-20\n\nWhat New does.\n'
  );
});

// Break caught: let the two changelogs grow an entry glued to the one before it, as a union merge once did.
test('CL05 in both changelogs each entry is set off from the one before it by a blank line', () => {
  for (const file of Object.values(CHANGELOGS)) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.equal(/[^\n]\n## /.test(text), false, file + ' has an entry glued to the one before it');
  }
});

// An entry that announces deprecated and removed APIs, as tools/check-api-compatibility.mjs asks for.
const withApis = (date, title) => ({
  ...entry(date, title),
  deprecated: [
    {
      entry: '@egret/engine/web/input',
      name: 'createMouseInput',
      since: '7.2.0',
      replacement: { entry: '@egret/engine/web/pointer', name: 'createBrowserPointerInput' }
    },
    { entry: '@egret/engine', name: 'Engine.oldClock', since: '7.2.0', replacement: null }
  ],
  removed: [{ entry: '@egret/runtime', name: 'DisplayObject.legacy', since: '7.1.0' }]
});

// Break caught: refuse the optional lists, drop them from the changelog, or print them in only one language.
test('CL06 an entry may list deprecated and removed APIs, and its section ends with a Deprecated / Removed part', () => {
  const dir = sandbox({ 'apis.json': withApis('2026-12-10', 'Apis') });
  const [read] = readChanges(dir);
  assert.deepEqual(read.removed, [{ entry: '@egret/runtime', name: 'DisplayObject.legacy', since: '7.1.0' }]);
  assert.equal(
    section(read, 'en'),
    '## Apis — 2026-12-10\n\nWhat Apis does.\n\n### Deprecated / Removed\n\n' +
      '- Deprecated in 7.2.0: `createMouseInput` from `@egret/engine/web/input`. ' +
      'Use `createBrowserPointerInput` from `@egret/engine/web/pointer` instead.\n' +
      '- Deprecated in 7.2.0: `Engine.oldClock` from `@egret/engine`. No replacement.\n' +
      '- Removed: `DisplayObject.legacy` from `@egret/runtime`, deprecated in 7.1.0.\n'
  );
  assert.equal(
    section(read, 'zh'),
    '## 中文Apis — 2026-12-10\n\n中文Apis做了什么。\n\n### 弃用 / 移除\n\n' +
      '- 自 7.2.0 起弃用：`@egret/engine/web/input` 的 `createMouseInput`。' +
      '请改用 `@egret/engine/web/pointer` 的 `createBrowserPointerInput`。\n' +
      '- 自 7.2.0 起弃用：`@egret/engine` 的 `Engine.oldClock`。没有替代。\n' +
      '- 已移除：`@egret/runtime` 的 `DisplayObject.legacy`（自 7.1.0 起弃用）。\n'
  );
  // An entry without the lists keeps the section it always had.
  assert.equal(section(entry('2026-12-10', 'Plain'), 'en'), '## Plain — 2026-12-10\n\nWhat Plain does.\n');
});

// Break caught: refuse the list of changed defaults, drop it from the changelog, or print it in only one language.
test('CL06b an entry may list the public names whose default it changed, printed as a Changed defaults part', () => {
  const changed = [{ entry: '@egret/engine/ui', name: 'UiScreenStackOptions.calls', since: '7.3.0' }];
  const [read] = readChanges(sandbox({ 'calls.json': { ...entry('2026-12-18', 'Calls'), changed } }));
  assert.deepEqual(read.changed, changed);
  assert.equal(
    section(read, 'en'),
    '## Calls — 2026-12-18\n\nWhat Calls does.\n\n### Changed defaults\n\n' +
      '- Changed in 7.3.0: the default of `UiScreenStackOptions.calls` from `@egret/engine/ui`.\n'
  );
  assert.equal(
    section(read, 'zh'),
    '## 中文Calls — 2026-12-18\n\n中文Calls做了什么。\n\n### 默认值变更\n\n' +
      '- 自 7.3.0 起改变默认值：`@egret/engine/ui` 的 `UiScreenStackOptions.calls`。\n'
  );
  assert.throws(
    () =>
      readChanges(
        sandbox({ 'bad.json': { ...entry('2026-12-18', 'Bad'), changed: [{ ...changed[0], since: '7.3' }] } })
      ),
    /changed\[0\]\.since is a version/
  );
});

// Break caught: let an empty list, a misspelt entry, a version that is not X.Y.Z, a half replacement or a repeated
// API wait until a fold prints it.
test('CL07 a malformed list of APIs is refused with its file and reason', () => {
  const api = { entry: '@egret/engine', name: 'Engine.old', since: '7.2.0' };
  const deprecated = { ...api, replacement: null };
  const cases = {
    'empty.json': [{ deprecated: [] }, /deprecated is a list of one or more APIs/],
    'not-list.json': [{ removed: api }, /removed is a list of one or more APIs/],
    'entry.json': [{ removed: [{ ...api, entry: 'engine' }] }, /removed\[0\]\.entry is a package entry/],
    'name.json': [{ removed: [{ ...api, name: '`Engine.old`' }] }, /removed\[0\]\.name is a name/],
    'since.json': [{ deprecated: [{ ...deprecated, since: 'v7.2' }] }, /deprecated\[0\]\.since is a version/],
    'keys.json': [{ removed: [{ ...api, replacement: null }] }, /removed\[0\] has exactly entry, name, since$/],
    'no-replacement.json': [{ deprecated: [api] }, /deprecated\[0\] has exactly entry, name, since, replacement/],
    'half.json': [
      { deprecated: [{ ...deprecated, replacement: { name: 'Engine.fresh' } }] },
      /deprecated\[0\]\.replacement is null or has exactly entry and name/
    ],
    'twice.json': [
      { removed: [api, { ...api, since: '7.1.0' }] },
      /removed\[1\] repeats Engine\.old from @egret\/engine/
    ],
    'other.json': [{ renamed: [api] }, /exactly date, en and zh, and may add deprecated and removed, and changed/]
  };
  for (const [name, [extra, reason]] of Object.entries(cases)) {
    const dir = sandbox({ [name]: { ...entry('2026-12-10', 'T'), ...extra } });
    assert.throws(
      () => readChanges(dir),
      error => error.message.startsWith('changes/' + name) && reason.test(error.message),
      name
    );
  }
});

// Break caught: fold the prose and leave the announcements behind in the deleted file.
test('CL08 folding carries the Deprecated / Removed part into both changelogs', () => {
  const dir = sandbox({ 'apis.json': withApis('2026-12-10', 'Apis') });
  assert.deepEqual(foldChanges(dir), ['changes/apis.json']);
  const english = fs.readFileSync(path.join(dir, CHANGELOGS.en), 'utf8'),
    chinese = fs.readFileSync(path.join(dir, CHANGELOGS.zh), 'utf8');
  assert.match(
    english,
    /\n### Deprecated \/ Removed\n\n- Deprecated in 7\.2\.0: `createMouseInput`[^\n]*\n[^\n]*\n- Removed: [^\n]*\n\n## Old — 2026-01-01\n/
  );
  assert.match(
    chinese,
    /\n### 弃用 \/ 移除\n\n- 自 7\.2\.0 起弃用：[^\n]*\n[^\n]*\n- 已移除：[^\n]*\n\n## Old — 2026-01-01\n/
  );
});

test('CL09 mechanism topics and internal reasons are explicit and survive folding', t => {
  const item = entry('2026-12-21', 'Images');
  const internal = 'Only the private queue changed.';
  const dir = sandbox({
    'pictures.json': { ...item, guide: ['images'] },
    'queue.json': { ...item, guide: { internal, files: ['packages/engine/src/queue.ts'] } }
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  foldChanges(dir);
  for (const file of Object.values(CHANGELOGS)) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.ok(text.includes('`images`') && text.includes(internal));
  }
  for (const guide of [
    [],
    ['bad id'],
    ['a', 'a'],
    null,
    { internal },
    { internal, files: ['packages/../x.ts'] },
    { internal: '' },
    { internal: 'one\ntwo' },
    { unrelated: 'yes' }
  ]) {
    fs.writeFileSync(path.join(dir, 'changes/bad.json'), JSON.stringify({ ...item, guide }));
    assert.throws(() => readChanges(dir), /guide/);
  }
});
