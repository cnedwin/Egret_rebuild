// SPDX-License-Identifier: Apache-2.0
/**
 * What a revision keeps of a game beside its modules, its sliders and its roadmap: the rule tests, the tables, the slots,
 * the stage's layout, the design, the journal of those who built it, the store page and the description of the game.
 * Going back had taken the code alone, and what later steps had brought stayed: their tests failed for code that was
 * gone, and a game made anew left its tables under the rules of the old one. Each text is held once in the history,
 * whichever revisions have it, told by its digest.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { mergeAgentRelease, RELEASE_FILE } from '../release-kit.mjs';
import { projectBytes } from './commit.mjs';

const LAYOUT_FILE = 'layout.json';
const SLOTS_FILE = 'slots.json';
/** Those that go back with every revision, and those that only do when the game was made anew since. */
const OF_THE_GAME = ['design.md', 'tables.json', 'wing.game.json', '.wing/journal.md'];
const OF_THE_CREATOR = [LAYOUT_FILE, RELEASE_FILE];
const TEST_FILE = /\.(?:[cm]?[jt]s|json|md|txt)$/i;
const MOST_BYTES = 2 * 1024 * 1024;
const MOST_TESTS = 200;

const digest = text => createHash('sha256').update(text).digest('hex');
const isTest = name => name.startsWith('tests/') && TEST_FILE.test(name);

/** The files of the game's `tests/`, as paths from `dir`; null when they are more than a revision keeps. */
function testFiles(dir) {
  const root = path.join(dir, 'tests');
  if (!fs.lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) return [];
  const files = fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .filter(name => isTest(name) && !name.split('/').some(part => part.startsWith('.') || part === 'node_modules'));
  return files.length > MOST_TESTS ? null : files.sort();
}

/** What a revision of the game in `dir` keeps, each file's text by its name; null for more, or other, than it can. */
export function filesNow(dir, changes = {}) {
  try {
    const tests = testFiles(dir);
    if (!tests) return null;
    const files = {};
    let left = MOST_BYTES;
    for (const name of [...OF_THE_GAME, SLOTS_FILE, ...OF_THE_CREATOR, ...tests]) {
      const pending = changes[name];
      const bytes = pending ? (pending.after === null ? null : Buffer.from(pending.after)) : projectBytes(dir, name);
      if (bytes === null) continue;
      const text = bytes.toString('utf8');
      left -= bytes.length;
      if (left < 0 || !bytes.equals(Buffer.from(text))) return null;
      files[name] = text;
    }
    return files;
  } catch {
    return null;
  }
}

/** Has the revision `snap` of the history `doc` keep `files`, and the history hold no text that none of its rows has. */
export function keepFiles(doc, snap, files) {
  const texts = { ...doc.texts };
  if (files) {
    snap.kept = {};
    for (const [name, text] of Object.entries(files)) {
      snap.kept[name] = digest(text);
      texts[snap.kept[name]] = text;
    }
  }
  const held = new Set([...doc.revisions, snap].flatMap(row => Object.values(row?.kept ?? {})));
  const left = Object.entries(texts).filter(([key]) => held.has(key));
  if (left.length) doc.texts = Object.fromEntries(left);
  else delete doc.texts;
}

/** The files the revision `snap` of the history `doc` keeps, by name; null when it keeps none, or one is not whole. */
export function keptFiles(doc, snap) {
  if (!snap?.kept) return null;
  const files = {};
  for (const [name, key] of Object.entries(snap.kept)) {
    const text = doc?.texts?.[key];
    const known = [...OF_THE_GAME, SLOTS_FILE, ...OF_THE_CREATOR].includes(name) || isTest(name);
    if (!known || typeof text !== 'string' || digest(text) !== key) return null;
    files[name] = text;
  }
  return files;
}

const parsed = text => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** Whether what a slot holds was given: put in by the creator, or made for it by a service, and not drawn by the AI. */
const given = slot =>
  Boolean(
    slot.taskId ||
      slot.glbUrl ||
      (slot.url && (slot.lastProvider || slot.previewUrl || /-upload-\d+\.\w+$/.test(String(slot.url).split('?')[0])))
  );

/**
 * The slots of a revision (`then`) as going back to it leaves them. A picture, a model or a sound the creator has put
 * in since, or paid a service for, is no part of any version of the code, and stays.
 */
function slotsBack(then, now) {
  const [old, current] = [parsed(then), parsed(now)];
  if (!Array.isArray(old?.slots) || !Array.isArray(current?.slots)) return then;
  const since = new Map(current.slots.map(slot => [slot?.id, slot]));
  const stays = slot => {
    const latest = since.get(slot?.id);
    return latest && latest.kind === slot.kind && given(latest);
  };
  const ids = new Set(old.slots.map(slot => slot?.id));
  const others = current.slots.filter(slot => slot && !ids.has(slot.id) && given(slot));
  if (!others.length && !old.slots.some(stays)) return then;
  const slots = [...old.slots.map(slot => (stays(slot) ? since.get(slot.id) : slot)), ...others];
  return `${JSON.stringify({ ...old, slots }, null, 2)}\n`;
}

/**
 * What going back to a revision changes of these files in `dir`: each name with its text then, or null for one that
 * another revision brought (`known`, the names of all the history holds); a file no revision knows is someone's own and
 * stays. `kept` is what the revision keeps. What the creator arranges themself, the stage's layout and the store page,
 * goes back only when the game was made anew since (`remade`), which had cleared the one and written the other.
 */
export function filesBack(dir, kept, known, { remade = false } = {}) {
  const changes = new Map();
  for (const [name, then] of Object.entries(kept)) {
    const now = projectBytes(dir, name)?.toString('utf8') ?? null;
    if (now !== null && !remade && OF_THE_CREATOR.includes(name)) continue;
    const text =
      now === null
        ? then
        : name === SLOTS_FILE
          ? slotsBack(then, now)
          : name === RELEASE_FILE
            ? mergeAgentRelease(then, now)
            : then;
    if (text !== now) changes.set(name, text);
  }
  for (const name of [...OF_THE_GAME, ...(testFiles(dir) ?? [])]) {
    if (!Object.hasOwn(kept, name) && known.has(name) && projectBytes(dir, name) !== null) changes.set(name, null);
  }
  return changes;
}
