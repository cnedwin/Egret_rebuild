// SPDX-License-Identifier: Apache-2.0
/**
 * The versions of a project that several agents write at once. Each piece of work has a branch in a folder of its own,
 * takes over what the others have finished, and goes back to the project in one step, or not at all.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isFile } from '../classic-project.mjs';
import { rm } from '../files.mjs';
import { refuseIn } from './say.mjs';

/** What the tool hands to the agent of a piece, and the ledger of the piece. None of it becomes part of a version. */
export const DESK = 'design/work';
/** A folder with more than this in `assets` does not get a copy of them for each piece. */
const HEAVY_BYTES = 300 * 1024 * 1024;

const SETTINGS = [
  ...['core.autocrlf=false', 'commit.gpgsign=false', 'core.quotepath=false', 'core.hooksPath=/dev/null'],
  ...['merge.ff=true', 'merge.verifySignatures=false']
];
/** What Git is told of every project that is written here, in files of its own. */
const INFO = {
  exclude: [`/${DESK}/`, '.DS_Store'],
  // Several parts add a chapter to it at the same time. All of them stay.
  attributes: ['/docs/common.md merge=union']
};
/** What the file `.git` of each folder says. An agent that writes there could lead Git elsewhere. */
const pointers = new Map();

function pointBack(folder) {
  const file = path.join(folder, '.git'),
    right = pointers.get(folder);
  if (isFile(file) && fs.readFileSync(file, 'utf8') === right) return;
  // Git hides this file on Windows, where a hidden file cannot be written over.
  rm(file);
  fs.writeFileSync(file, right);
}

/**
 * Runs Git in `folder`. The settings of whoever uses this computer neither sign nor rewrite what is kept here, unless
 * it is their `own` version.
 */
export const git = (folder, args, { quiet = false, own = false, index } = {}) =>
  new Promise((resolve, reject) => {
    if (pointers.has(folder) && fs.existsSync(folder)) pointBack(folder);
    const env = { ...process.env, GIT_EDITOR: 'true', ...(index && { GIT_INDEX_FILE: index }) };
    execFile(
      'git',
      [...(own ? [] : SETTINGS.flatMap(one => ['-c', one])), ...args],
      { cwd: folder, maxBuffer: 256 * 1024 * 1024, windowsHide: true, env },
      (error, stdout, stderr) => {
        if (!error || quiet) return resolve(error ? undefined : stdout);
        const why = error.code === 'ENOENT' ? 'Install Git: every step of a migration is a version.' : stderr.trim();
        reject(
          Object.assign(new Error(`git ${args[0]}: ${why}`), {
            code: 'AUTO_GIT',
            chinese: `Git 没能完成 ${args[0]} 这一步：${stderr.trim() || '没有找到 Git，请先安装。'}`
          })
        );
      }
    );
  });

const names = text => (text ?? '').split('\0').filter(Boolean);

/** Git takes no version from somebody who has no name yet. */
const whoKeeps = async folder =>
  (await git(folder, ['config', 'user.email'], { quiet: true }))
    ? []
    : ['-c', 'user.name=Egret Migrate', '-c', 'user.email=migrate@localhost'];

/** Makes the changes in `folder` a version, and says whether there were any. */
export async function keep(folder, message) {
  await git(folder, ['add', '-A']);
  const changed = (await git(folder, ['diff', '--cached', '--quiet'], { quiet: true })) === undefined,
    // A merge is concluded even when nothing of it is left to change.
    merging = (await git(folder, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { quiet: true })) !== undefined;
  if (!changed && !merging) return false;
  await git(folder, [...(await whoKeeps(folder)), 'commit', '-q', '--no-verify', '-m', message]);
  return true;
}

/** What Git calls everything that a project holds now. Two states of the same name are the same. */
export async function treeOf(project) {
  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-index-')),
    // The own index of the project stays as it is.
    options = { own: true, index: path.join(place, 'index') };
  try {
    await git(project, ['read-tree', 'HEAD'], options);
    await git(project, ['add', '-A', '--', '.'], options);
    return (await git(project, ['write-tree'], options)).trim();
  } finally {
    rm(place);
  }
}

/** Makes the changes that somebody made in their own project a version of it, and says whether there were any. */
export async function keepOwn(project, message) {
  await git(project, ['add', '-A', '--', '.'], { own: true });
  if ((await git(project, ['diff', '--cached', '--quiet', '--', '.'], { quiet: true })) !== undefined) return false;
  await git(project, [...(await whoKeeps(project)), 'commit', '-q', '-m', message, '--', '.'], { own: true });
  return true;
}

/** Gives the project versions, when it has none yet, and returns the name of its branch. */
export async function beginVersions(project, message) {
  if (!fs.existsSync(path.join(project, '.git'))) await git(project, ['init', '-q', '-b', 'main']);
  for (const [name, lines] of Object.entries(INFO)) {
    const file = path.join(project, '.git', 'info', name),
      text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '',
      lacking = lines.filter(line => !text.split(/\r?\n/).includes(line));
    if (!lacking.length) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${lacking.join('\n')}\n`);
  }
  await keep(project, message);
  return (await git(project, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
}

const branchOf = id => `migrate/${id}`;

function isHeavy(folder) {
  let bytes = 0;
  if (fs.existsSync(folder))
    for (const entry of fs.readdirSync(folder, { recursive: true, withFileTypes: true }))
      if (entry.isFile() && (bytes += fs.statSync(path.join(entry.parentPath, entry.name)).size) > HEAVY_BYTES)
        return true;
  return false;
}

/** Whether a folder got all its files. Git lists them once the last one is there, so one that was cut off lists none. */
const isFilled = async folder =>
  fs.existsSync(path.join(folder, '.git')) && Boolean(await git(folder, ['ls-files'], { quiet: true }));

/** The folder in which a piece is written, with what the project holds now. One that is there already stays as it is. */
export async function openFolder(project, folder, id) {
  if (!(await isFilled(folder))) {
    rm(folder);
    await git(project, ['worktree', 'prune']);
    const branch = branchOf(id),
      known = (await git(project, ['rev-parse', '-q', '--verify', branch], { quiet: true })) !== undefined;
    await git(project, [
      ...['worktree', 'add', '-q', '--no-checkout'],
      ...(known ? [folder, branch] : ['-b', branch, folder, 'HEAD'])
    ]);
    if (isHeavy(path.join(project, 'assets')))
      await git(folder, ['sparse-checkout', 'set', '--no-cone', '/*', '!/assets/']);
    await git(folder, ['checkout', '-q', branch]);
  }
  if (!pointers.has(folder)) pointers.set(folder, fs.readFileSync(path.join(folder, '.git'), 'utf8'));
  // Wing writes the types of the engine, and they are no part of a version.
  if (fs.existsSync(path.join(project, 'types')))
    fs.cpSync(path.join(project, 'types'), path.join(folder, 'types'), { recursive: true });
  return folder;
}

/** A folder that holds the project as it is now, and stays so while others go on with the project. */
export async function standStill(project, folder) {
  const head = (await git(project, ['rev-parse', 'HEAD'])).trim();
  if (!fs.existsSync(path.join(folder, '.git'))) {
    rm(folder);
    await git(project, ['worktree', 'prune']);
    await git(project, ['worktree', 'add', '-q', '--detach', '--no-checkout', folder, head]);
    if (isHeavy(path.join(project, 'assets')))
      await git(folder, ['sparse-checkout', 'set', '--no-cone', '/*', '!/assets/']);
  }
  await git(folder, ['checkout', '-q', '--force', '--detach', head]);
  return head;
}

/** Takes the folder of a piece away, and with `drop`, the name of the piece, its branch as well. */
export async function closeFolder(project, folder, { drop } = {}) {
  pointers.delete(folder);
  await git(project, ['worktree', 'remove', '--force', folder], { quiet: true });
  try {
    rm(folder);
  } catch {
    // Something that an agent started and left behind still has it on Windows. What is in it was joined before.
  }
  await git(project, ['worktree', 'prune'], { quiet: true });
  if (drop) await git(project, ['branch', '-q', '-D', branchOf(drop)], { quiet: true });
}

/** The files in which two versions were not put together yet. Git forgets it once they are added. */
export const unsettled = async folder =>
  names(await git(folder, ['diff', '--name-only', '--no-ext-diff', '--diff-filter=U', '-z']));

/** The files that anyone wrote since the project began, so that they are no longer as the tool made them. */
export async function writtenSince(folder) {
  const first = (await git(folder, ['rev-list', '--max-parents=0', 'HEAD'])).trim().split('\n').at(-1);
  return names(await git(folder, ['diff', '--cached', '--name-only', '--no-ext-diff', '--no-renames', '-z', first]));
}

/** The files that differ from what the project held when this folder last took it over, with those not yet kept. */
export async function changedFiles(project, folder) {
  await git(folder, ['add', '-A']);
  const base = await baseOf(project, folder);
  return names(await git(folder, ['diff', '--cached', '--name-only', '--no-renames', '-z', base]));
}

export async function baseOf(project, folder) {
  // While two versions are being put together, everything of the project is in the one that comes in.
  const coming = await git(folder, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { quiet: true });
  if (coming) return coming.trim();
  const head = (await git(project, ['rev-parse', 'HEAD'])).trim();
  return (await git(folder, ['merge-base', head, 'HEAD'])).trim();
}

/** The lines that a folder added to a file. */
export async function addedLines(folder, base, file) {
  const plain = ['--no-color', '--no-renames', '--no-ext-diff', '--no-textconv', '--inter-hunk-context=0'],
    text = await git(folder, ['diff', '--cached', ...plain, '-U0', base, '--', file]);
  const lines = [];
  let line = 0,
    begun = false;
  for (const one of text.split('\n')) {
    const at = /^@@ -\S+ \+(\d+)/.exec(one);
    if (at) {
      begun = true;
      line = Number(at[1]);
    } else if (begun && one.startsWith('+')) lines.push({ line: line++, text: one.slice(1) });
  }
  return lines;
}

/** Puts files back as the project had them. A file that it did not have goes away. */
export async function putBack(folder, base, files) {
  for (const file of files) {
    if ((await git(folder, ['cat-file', '-e', `${base}:${file}`], { quiet: true })) !== undefined)
      await git(folder, ['checkout', '-q', base, '--', file]);
    else {
      await git(folder, ['rm', '-q', '--cached', '--ignore-unmatch', '--', file]);
      rm(path.join(folder, file));
    }
  }
}

/**
 * Takes what the project holds now into a folder. Returns the files in which both changed the same lines. They hold
 * both versions then, and the next version of the folder settles it.
 */
export async function takeOver(project, folder) {
  // Git merges nothing into a folder with an unfinished merge, or over files that are not kept.
  await keep(folder, 'What was there before');
  const head = (await git(project, ['rev-parse', 'HEAD'])).trim();
  if ((await git(folder, ['merge-base', '--is-ancestor', head, 'HEAD'], { quiet: true })) !== undefined)
    return { moved: false, conflicts: [] };
  const named = await git(folder, ['config', 'user.email'], { quiet: true }),
    who = named ? [] : ['-c', 'user.name=Egret Migrate', '-c', 'user.email=migrate@localhost'],
    merged = await git(folder, [...who, 'merge', '-q', '-m', 'Take over what others finished', head], { quiet: true });
  if (merged !== undefined) return { moved: true, conflicts: [] };
  const conflicts = await unsettled(folder);
  if (!conflicts.length)
    refuseIn(
      'AUTO_GIT',
      `The work in ${folder} cannot take over what the project holds.`,
      `${folder} 里的改动接不上工程现在的内容。`
    );
  return { moved: true, conflicts };
}

/** Whether someone worked in the project itself. The time that Wing notes in its own file when it opens it is no work. */
export async function changedByHand(project) {
  const wings = 'wing.project.json';
  await git(project, ['checkout', '-q', '--', wings], { quiet: true });
  return (await git(project, ['status', '--porcelain'])).trim() !== '';
}

/**
 * Moves the project on to what a folder holds, which has taken over everything in the project before. All its turns
 * become one version there, so that the history of the project tells what was done and not how often it was tried.
 */
export async function giveBack(project, folder, id, message) {
  await git(project, ['merge', '-q', '--squash', branchOf(id)]);
  await keep(project, message);
  const head = (await git(project, ['rev-parse', 'HEAD'])).trim();
  await git(folder, ['reset', '-q', '--hard', head]);
  return head;
}

/** Files that still hold the marks of two versions. */
export function withMarks(folder, files) {
  return files.filter(file => {
    const full = path.join(folder, file);
    return fs.existsSync(full) && /^(?:<{7} |>{7} )/m.test(fs.readFileSync(full, 'utf8'));
  });
}
