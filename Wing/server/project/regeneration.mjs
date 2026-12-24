// SPDX-License-Identifier: Apache-2.0
// Assemble a replacement away from the live game. A failed build or a conflict must not delete the old modules.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { commitProjectSync, projectBytes, readProject } from './commit.mjs';

const folders = ['src', 'tests', 'assets', 'minigame', 'types', '.wing/steps', '.wing/unread'];
const documents = [
  'game.mjs',
  'wing.game.json',
  'plan.json',
  'design.md',
  'slots.json',
  'tuning.json',
  'tables.json',
  'layout.json',
  'release.json',
  'tsconfig.json',
  '.wing/journal.md',
  '.wing/bible.md'
];

function conflict() {
  throw Object.assign(new Error('重新生成期间工程有改动，已保留现有内容。请检查后再试。'), {
    status: 409,
    code: 'PROJECT_CONFLICT'
  });
}

// Read only the paths a replacement owns. Private files and unrelated additions never authorize a deletion.
function inventory(dir) {
  const files = new Map();
  const add = (name, bytes) => files.set(name, createHash('sha256').update(bytes).digest('hex'));
  for (const name of documents) {
    const bytes = projectBytes(dir, name);
    if (bytes) add(name, bytes);
  }
  function visit(folder) {
    const base = path.join(dir, folder);
    const info = fs.lstatSync(base, { throwIfNoEntry: false });
    if (!info) return;
    if (!info.isDirectory() || fs.existsSync(path.join(base, 'wing.project.json'))) conflict();
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      // Hidden files such as .DS_Store and .gitkeep are outside the project's transaction vocabulary.
      // Leave them and hidden subdirectories untouched on both sides.
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const name = folder + '/' + entry.name;
      if (entry.isDirectory()) visit(name);
      else if (entry.isFile()) add(name, projectBytes(dir, name));
      else conflict();
    }
  }
  for (const folder of folders) visit(folder);
  return files;
}

/** Track the project before asking the writer. A rename is allowed, a second build or a manual edit is not. */
export function beginRegeneration(dir) {
  return readProject(dir, () => {
    const project = JSON.parse(projectBytes(dir, 'wing.project.json'));
    const base = inventory(dir);
    const check = () => {
      const bytes = projectBytes(dir, 'wing.project.json');
      const now = JSON.parse(bytes);
      for (const field of ['revision', 'remadeAt', 'plan', 'roadmapWishes']) {
        if (!isDeepStrictEqual(now[field], project[field])) conflict();
      }
      if (!isDeepStrictEqual(base, inventory(dir))) conflict();
      return bytes;
    };
    return {
      project,
      prepare(candidate) {
        const record = check();
        for (const name of base.keys()) {
          // Keep the game's assets, its store settings, any custom TypeScript tooling, and the program that draws its
          // ranking of friends, unless the new game brings one.
          if (!/^(?:assets\/|minigame\/|types\/|tsconfig\.json$|release\.json$)/.test(name)) continue;
          const dest = path.join(candidate, name);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(path.join(dir, name), dest);
        }
        return record;
      },
      publish(candidate, record, history, verify) {
        const replacement = inventory(candidate);
        const changes = Object.create(null);
        for (const name of new Set([...base.keys(), ...replacement.keys()])) {
          if (base.get(name) !== replacement.get(name)) {
            changes[name] = { before: projectBytes(dir, name), after: projectBytes(candidate, name) };
          }
        }
        changes['.wing/revisions.json'] = { before: history.before, after: history.after };
        changes['wing.project.json'] = { before: record, after: projectBytes(candidate, 'wing.project.json') };
        commitProjectSync(dir, {
          kind: 'regenerate',
          changes,
          verify() {
            verify();
            check();
          }
        });
      }
    };
  });
}
