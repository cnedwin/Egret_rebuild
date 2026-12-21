// SPDX-License-Identifier: Apache-2.0
// Changelog entries as one file per change. A pull request adds `changes/<name>.json` instead of editing the two
// changelogs, so two of them never touch the same lines. Folding puts every waiting entry at the top of both
// changelogs, newest first, and removes its file; it is a change of its own, made from time to time.
//
//   node tools/changelog.mjs            checks every waiting entry
//   node tools/changelog.mjs --fold     folds them into the changelogs
//
// An entry: { "date": "2026-11-20", "en": { "title": "…", "body": "…" }, "zh": { "title": "…", "body": "…" } }.
// The body is Markdown of one or more paragraphs; the title is one line.
//
// An entry that deprecates or removes public APIs also lists them, in either or both of two optional lists:
//   "deprecated": [{ "entry": "@egret/engine", "name": "Engine.old", "since": "7.2.0",
//                    "replacement": { "entry": "@egret/engine", "name": "Engine.fresh" } }]   (or "replacement": null)
//   "removed":    [{ "entry": "@egret/engine", "name": "Engine.older", "since": "7.1.0" }]   (since: when it was deprecated)
// The names are code, the same in both languages; a fold prints them in each changelog as a Deprecated / Removed part of
// the entry's section. tools/check-api-compatibility.mjs requires these lists for what a change deprecates or removes.
//
// An entry that changes the default of a public name lists it in a third optional list, which a fold prints as a
// Changed defaults part, and which tools/check-agent-names.mjs requires a linked topic card to name:
//   "changed":    [{ "entry": "@egret/engine/ui", "name": "UiScreenStackOptions.calls", "since": "7.3.0" }]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const CHANGES = 'changes';
export const CHANGELOGS = Object.freeze({
  en: 'knowledge-base/en/CHANGELOG.md',
  zh: 'knowledge-base/Cns/CHANGELOG.md'
});
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** An entry of a published package, as a consumer imports it: `@egret/engine`, `@egret/engine/web/pointer`. */
export const API_ENTRY = /^@egret\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
/** A version of a release, as a deprecation names it. */
export const API_VERSION = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
export const apiName = item => (item.member === null ? item.name : item.name + '.' + item.member);
const API_NAME = /^[^\s`][^`\r\n]*$/;
const API_LISTS = Object.freeze({
  deprecated: ['entry', 'name', 'since', 'replacement'],
  removed: ['entry', 'name', 'since'],
  changed: ['entry', 'name', 'since']
});

/** The waiting entries, in the order they are folded: newest date first, then by name. Throws on a malformed one. */
export function readChanges(root) {
  const directory = path.join(root, CHANGES);
  if (!fs.existsSync(directory)) return [];
  const entries = [];
  for (const name of fs.readdirSync(directory).sort()) {
    if (!NAME.test(name))
      throw new Error(`${CHANGES}/${name}: an entry is named in lower case words joined by dashes, ending .json`);
    const file = `${CHANGES}/${name}`;
    let entry;
    try {
      entry = JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
    } catch (cause) {
      throw new Error(`${file}: not JSON (${cause.message})`);
    }
    checkEntry(file, entry);
    entries.push({ file, ...entry });
  }
  return entries.sort((a, b) => (a.date === b.date ? a.file.localeCompare(b.file) : a.date < b.date ? 1 : -1));
}
function checkEntry(file, entry) {
  const fail = reason => {
    throw new Error(`${file}: ${reason}`);
  };
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) fail('an entry is an object');
  const keys = Object.keys(entry);
  if (
    ['date', 'en', 'zh'].some(key => !keys.includes(key)) ||
    keys.some(key => !['date', 'en', 'zh', 'guide', ...Object.keys(API_LISTS)].includes(key))
  )
    fail('an entry has exactly date, en and zh, and may add deprecated and removed, and changed or guide');
  if ('guide' in entry) {
    const guide = entry.guide;
    if (Array.isArray(guide)) {
      if (
        !guide.length ||
        new Set(guide).size !== guide.length ||
        guide.some(id => typeof id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))
      )
        fail('guide lists one or more distinct topic card ids');
    } else if (
      !exactly(guide, ['internal', 'files']) ||
      !Array.isArray(guide.files) ||
      !guide.files.length ||
      new Set(guide.files).size !== guide.files.length ||
      guide.files.some(
        file =>
          typeof file !== 'string' ||
          !/^packages\/(?:[\w.-]+\/)+[\w.-]+\.[cm]?[jt]sx?$/.test(file) ||
          file.split('/').some(part => part === '.' || part === '..')
      ) ||
      typeof guide.internal !== 'string' ||
      !guide.internal ||
      guide.internal !== guide.internal.trim() ||
      /[\r\n]/.test(guide.internal) ||
      guide.internal.length > 200 ||
      'changed' in entry
    ) {
      fail(
        'guide.files lists distinct package source files. guide.internal needs a one-line reason of up to 200 characters and cannot excuse a changed default'
      );
    }
  }
  if (typeof entry.date !== 'string' || !DATE.test(entry.date) || Number.isNaN(Date.parse(entry.date)))
    fail('date is a day written YYYY-MM-DD');
  for (const language of ['en', 'zh']) {
    const part = entry[language];
    if (part === null || typeof part !== 'object' || Object.keys(part).sort().join(',') !== 'body,title')
      fail(`${language} has exactly title and body`);
    if (typeof part.title !== 'string' || part.title.trim() === '' || /[\r\n]/.test(part.title))
      fail(`${language}.title is one line of words`);
    if (/^\s*#/.test(part.title)) fail(`${language}.title is written without a heading mark`);
    if (typeof part.body !== 'string' || part.body.trim() === '') fail(`${language}.body is words`);
    if (/^#{1,2} /m.test(part.body)) fail(`${language}.body has no heading of its own level or above`);
    if (/^### (?:Agent guidance|Changed defaults)\s*$/m.test(part.body.trim()))
      fail('guide and changed headings are generated');
    if (/\r/.test(part.body)) fail(`${language}.body has Unix line ends`);
  }
  for (const [list, fields] of Object.entries(API_LISTS)) if (list in entry) checkApis(fail, list, entry[list], fields);
}
const exactly = (value, fields) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === [...fields].sort().join(',');
function checkApis(fail, list, items, fields) {
  if (!Array.isArray(items) || items.length === 0) fail(`${list} is a list of one or more APIs`);
  const seen = new Set();
  items.forEach((item, index) => {
    const at = `${list}[${index}]`;
    if (!exactly(item, fields)) fail(`${at} has exactly ${fields.join(', ')}`);
    checkApi(fail, at, item);
    if (typeof item.since !== 'string' || !API_VERSION.test(item.since)) fail(`${at}.since is a version written X.Y.Z`);
    if (list === 'deprecated' && item.replacement !== null) {
      if (!exactly(item.replacement, ['entry', 'name']))
        fail(`${at}.replacement is null or has exactly entry and name`);
      checkApi(fail, `${at}.replacement`, item.replacement);
    }
    const key = item.entry + ' ' + item.name;
    if (seen.has(key)) fail(`${at} repeats ${item.name} from ${item.entry}`);
    seen.add(key);
  });
}
function checkApi(fail, at, api) {
  if (typeof api.entry !== 'string' || !API_ENTRY.test(api.entry))
    fail(`${at}.entry is a package entry such as @egret/engine/ui`);
  if (typeof api.name !== 'string' || !API_NAME.test(api.name) || api.name !== api.name.trimEnd())
    fail(`${at}.name is a name or Name.member, written without backticks on one line`);
}
const API_PART = Object.freeze({
  en: {
    heading: '### Deprecated / Removed',
    deprecated: api =>
      `- Deprecated in ${api.since}: \`${api.name}\` from \`${api.entry}\`. ` +
      (api.replacement === null
        ? 'No replacement.'
        : `Use \`${api.replacement.name}\` from \`${api.replacement.entry}\` instead.`),
    removed: api => `- Removed: \`${api.name}\` from \`${api.entry}\`, deprecated in ${api.since}.`,
    changedHeading: '### Changed defaults',
    changed: api => `- Changed in ${api.since}: the default of \`${api.name}\` from \`${api.entry}\`.`
  },
  zh: {
    heading: '### 弃用 / 移除',
    deprecated: api =>
      `- 自 ${api.since} 起弃用：\`${api.entry}\` 的 \`${api.name}\`。` +
      (api.replacement === null
        ? '没有替代。'
        : `请改用 \`${api.replacement.entry}\` 的 \`${api.replacement.name}\`。`),
    removed: api => `- 已移除：\`${api.entry}\` 的 \`${api.name}\`（自 ${api.since} 起弃用）。`,
    changedHeading: '### 默认值变更',
    changed: api => `- 自 ${api.since} 起改变默认值：\`${api.entry}\` 的 \`${api.name}\`。`
  }
});
/** The Deprecated / Removed and Changed defaults parts of an entry's section, or nothing when it lists no API. */
function apiPart(entry, language) {
  const part = API_PART[language],
    lines = [...(entry.deprecated ?? []).map(part.deprecated), ...(entry.removed ?? []).map(part.removed)],
    changed = (entry.changed ?? []).map(part.changed);
  return (
    (lines.length === 0 ? '' : `\n${part.heading}\n\n${lines.join('\n')}\n`) +
    (changed.length === 0 ? '' : `\n${part.changedHeading}\n\n${changed.join('\n')}\n`)
  );
}
// Keep the same visible records through a fold so a release can compare them with its previous tag.
export function guidePart({ guide }, language) {
  if (!guide) return '';
  const en = language === 'en';
  const lines = Array.isArray(guide)
    ? guide.map(id => (en ? '- Agent guide card ' : '- 智能体指南卡片 ') + '`' + id + '`')
    : guide.files.map(file => (en ? '- Internal change to ' : '- 内部调整 ') + '`' + file + '` · ' + guide.internal);
  return (en ? '\n### Agent guidance\n\n' : '\n### 智能体指南\n\n') + lines.join('\n') + '\n';
}

/** The section an entry becomes in one language's changelog. */
export function section(entry, language) {
  const { title, body } = entry[language];
  return (
    `## ${title.trim()} — ${entry.date}\n\n${body.trim()}\n` + apiPart(entry, language) + guidePart(entry, language)
  );
}
/**
 * The changelog with the entries put first, after its opening lines and before its first entry. Each section is
 * separated from the next by one blank line.
 */
export function foldInto(text, sections) {
  if (sections.length === 0) return text;
  const at = text.indexOf('\n## ');
  if (at < 0) return text.replace(/\n*$/, '\n\n') + sections.join('\n');
  const head = text.slice(0, at).replace(/\n*$/, '\n\n');
  return head + sections.join('\n') + '\n' + text.slice(at + 1);
}
/** Folds every waiting entry into both changelogs and removes its file. Returns the files folded. */
export function foldChanges(root) {
  const entries = readChanges(root);
  for (const [language, file] of Object.entries(CHANGELOGS)) {
    const target = path.join(root, file);
    fs.writeFileSync(
      target,
      foldInto(
        fs.readFileSync(target, 'utf8'),
        entries.map(e => section(e, language))
      )
    );
  }
  for (const entry of entries) fs.rmSync(path.join(root, entry.file));
  return entries.map(entry => entry.file);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  try {
    if (process.argv.includes('--fold')) {
      const folded = foldChanges(root);
      console.log(folded.length === 0 ? 'Nothing to fold.' : 'Folded: ' + folded.join(', '));
    } else {
      const entries = readChanges(root);
      console.log(`Changelog entries: ${entries.length} waiting, each well formed.`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
