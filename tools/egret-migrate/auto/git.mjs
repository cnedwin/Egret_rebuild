// SPDX-License-Identifier: Apache-2.0
/**
 * The versions of a project that several agents write at once. Each piece of work has a branch in a folder of its own,
 * takes over what the others have finished, and goes back to the project in one step, or not at all.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { isFile, isFolder } from '../classic-project.mjs';
import { rm } from '../files.mjs';
import { refuseIn } from './say.mjs';

/** What the tool hands to the agent of a piece, and the ledger of the piece. None of it becomes part of a version. */
export const DESK = 'design/work';
/** A folder with more than this in `assets` does not get a copy of them for each piece. */
const HEAVY_BYTES = 300 * 1024 * 1024;

const SETTINGS = [
  ...[
    'core.autocrlf=false',
    'commit.gpgsign=false',
    'core.quotepath=false',
    'core.hooksPath=/dev/null',
    'core.excludesFile='
  ],
  ...['merge.ff=true', 'merge.verifySignatures=false'],
  // What is read from Git comes as it is, in the letters of all else here.
  ...['log.showSignature=false', 'i18n.logOutputEncoding=UTF-8', 'i18n.commitEncoding=UTF-8']
];
/**
 * What no version goes without, even with the settings of its owner. Whoever has Git refuse a file whose ends of lines do
 * not come back as they were could keep nothing written here, and the words of a version are in the letters of this file.
 */
const OWN = ['core.safecrlf=false', 'i18n.commitEncoding=UTF-8'];
/** What Git is told of every project that is written here, in files of its own. */
const INFO = {
  exclude: [`/${DESK}/`, '/node_modules/', '.DS_Store', 'Thumbs.db', '.idea/'],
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

/** So long another Git may hold a project, such as that of an editor that looks at it, until somebody is told. */
const HELD_MS = 10_000;

const ask = (folder, args, { own, index }) =>
  new Promise(resolve => {
    if (pointers.has(folder) && fs.existsSync(folder)) pointBack(folder);
    const env = { ...ownEnvironment(), GIT_EDITOR: 'true', ...(index && { GIT_INDEX_FILE: index }) };
    execFile(
      'git',
      [...(own ? OWN : SETTINGS).flatMap(one => ['-c', one]), ...args],
      { cwd: folder, maxBuffer: 256 * 1024 * 1024, windowsHide: true, env },
      (error, stdout, stderr) => resolve({ error, stdout, stderr })
    );
  });

/**
 * Runs Git in `folder`. The settings of whoever uses this computer neither sign nor rewrite what is kept here, unless
 * it is their `own` version.
 */
export async function git(folder, args, { quiet = false, own = false, index } = {}) {
  for (const until = Date.now() + HELD_MS; ; await pause(200)) {
    const { error, stdout, stderr } = await ask(folder, args, { own, index });
    if (!error) return stdout;
    const [, lock] = /'([^'\n]+\.lock)'/.exec(stderr) ?? [];
    if (lock && Date.now() < until) continue;
    if (quiet) return undefined;
    if (lock)
      refuseIn(
        'AUTO_GIT',
        `Another Git is at work in ${folder}, or was cut off there. Close what may be using it. When nothing does, delete ${lock} and run the same command again.`,
        `有别的程序正在用 ${folder} 里的 Git，也可能是上次断电留下的。先关掉可能在用它的程序；都没有的话，就删掉 ${lock}，再运行同一条命令。`
      );
    const why = error.code === 'ENOENT' ? 'Install Git: every step of a migration is a version.' : stderr.trim();
    refuseIn(
      'AUTO_GIT',
      `git ${args[0]}: ${why}`,
      `Git 没能完成 ${args[0]} 这一步：${stderr.trim() || '没有找到 Git，请先安装。'}`
    );
  }
}

/** What a hook of Git tells about the commit it belongs to leads another command astray. */
export function ownEnvironment() {
  const env = { ...process.env };
  for (const name of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_PREFIX',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY'
  ])
    delete env[name];
  return env;
}

const names = text => (text ?? '').split('\0').filter(Boolean);

/** Git takes no version from somebody who has no name yet. */
const whoKeeps = async folder =>
  (await git(folder, ['config', 'user.email'], { quiet: true }))
    ? []
    : ['-c', 'user.name=Egret Migrate', '-c', 'user.email=migrate@localhost'];

/** Whether a folder goes without the `assets` of a heavy game. */
export const isLean = async folder =>
  (await git(folder, ['config', '--type=bool', 'core.sparseCheckout'], { quiet: true }))?.trim() === 'true';

/** What is written to `assets` in such a folder is kept only when Git is told so. */
const addAll = async folder => git(folder, ['add', '-A', ...((await isLean(folder)) ? ['--sparse'] : [])]);

/** Makes the changes in `folder` a version, and says whether there were any. */
export async function keep(folder, message) {
  await addAll(folder);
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

/** Adds lines to one of the files in which Git holds what is so in this project alone. */
async function tellGit(project, name, lines) {
  const place = await git(project, ['rev-parse', '--git-path', `info/${name}`]),
    file = path.resolve(project, place.trim()),
    text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '',
    lacking = lines.filter(line => !text.split(/\r?\n/).includes(line));
  if (!lacking.length) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${lacking.join('\n')}\n`);
}

/** Tells Git what is no part of a version of the project, as no clone brings that along. Says whether it had none yet. */
export async function readyGit(project) {
  const isNew = !fs.existsSync(path.join(project, '.git'));
  if (isNew) await git(project, ['init', '-q', '-b', 'main']);
  for (const [name, lines] of Object.entries(INFO)) await tellGit(project, name, lines);
  return isNew;
}

/**
 * Has the tool overlook what the owner of a project has Git overlook everywhere on their computer, such as the settings
 * of an editor or a file with keys. They expect none of that in a version, and might publish it unseen.
 */
export async function overlookOwn(project) {
  const overlooked = async own => {
      const args = ['ls-files', '-o', '-i', '--exclude-standard', '--directory', '-z'];
      return names(await git(project, args, { own, quiet: true }));
    },
    known = await overlooked(false),
    more = (await overlooked(true)).filter(one => !known.includes(one)),
    // A folder is named as well when all that it holds so far is overlooked.
    lines = more.filter(one => !more.some(other => other !== one && other.startsWith(one)));
  await tellGit(
    project,
    'exclude',
    lines.map(one => `/${one.replace(/[\\*?[\] ]/g, '\\$&')}`)
  );
}

/** So long after it was made a lock belongs to a Git that is no more. */
const LOCK_MS = 60_000;
/** Takes away what a Git left behind that was cut off with the run before this one. `rest` waits some minutes. */
export async function dropLocks(project, rest) {
  const locksIn = folder =>
      fs.readdirSync(folder, { withFileTypes: true }).flatMap(one => {
        const place = path.join(folder, one.name);
        // Git tidies up there by itself now and then, and may be at it for long.
        if (one.isDirectory()) return one.name === 'objects' ? [] : locksIn(place);
        return one.name.endsWith('.lock') ? [place] : [];
      }),
    own = path.join(project, '.git');
  for (const lock of isFolder(own) ? locksIn(own) : [])
    for (let made; (made = fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs); )
      if (Date.now() - made < LOCK_MS) await rest(0.02);
      else rm(lock);
}

/** Makes what the project holds its first version, and returns the name of its branch. */
export async function beginVersions(project, message) {
  await readyGit(project);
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

/** Has a new folder go without the `assets` of a heavy game. Before 2.35 Git has no `--no-cone`, and means it by itself. */
async function leaveOutAssets(folder) {
  const all = ['/*', '!/assets/'];
  if ((await git(folder, ['sparse-checkout', 'set', '--no-cone', ...all], { quiet: true })) === undefined)
    await git(folder, ['sparse-checkout', 'set', ...all]);
}

/** Whether a folder got all its files. Git lists them once the last one is there, so one that was cut off lists none. */
const isFilled = async folder =>
  fs.existsSync(path.join(folder, '.git')) && Boolean(await git(folder, ['ls-files'], { quiet: true }));

/** The folder in which a piece is written, with what the project holds now. One that is there already stays as it is. */
export async function openFolder(project, folder, id) {
  if (!(await isFilled(folder))) {
    rm(folder);
    const branch = branchOf(id),
      known = (await git(project, ['rev-parse', '-q', '--verify', branch], { quiet: true })) !== undefined;
    await git(project, [
      // Git may still know this folder from before. Its owner may have others, on a disk that is not here now.
      ...['worktree', 'add', '-q', '-f', '--no-checkout'],
      ...(known ? [folder, branch] : ['-b', branch, folder, 'HEAD'])
    ]);
    if (isHeavy(path.join(project, 'assets'))) await leaveOutAssets(folder);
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
  if (!(await isFilled(folder))) {
    rm(folder);
    await git(project, ['worktree', 'add', '-q', '-f', '--detach', '--no-checkout', folder, head]);
    if (isHeavy(path.join(project, 'assets'))) await leaveOutAssets(folder);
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
  await addAll(folder);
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
  const merge = [...(await whoKeeps(folder)), 'merge', '-q', '-m', 'Take over what others finished', head],
    merged = await git(folder, merge, { quiet: true });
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

/** The version that a folder holds now. */
export const headOf = async folder => (await git(folder, ['rev-parse', 'HEAD'])).trim();

/** Whether someone worked in the project itself. The time that Wing notes in its own file when it opens it is no work. */
export async function changedByHand(project) {
  const wings = 'wing.project.json',
    kept = await git(project, ['show', `HEAD:./${wings}`], { quiet: true }),
    plain = text => ({ ...JSON.parse(text), updatedAt: undefined });
  try {
    // Its name, its engine and its plan are the owner's.
    if (isDeepStrictEqual(plain(kept), plain(fs.readFileSync(path.join(project, wings), 'utf8'))))
      await git(project, ['checkout', '-q', '--', wings], { quiet: true });
  } catch {
    // It is no JSON, so somebody works on it.
  }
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
