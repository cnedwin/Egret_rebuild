// SPDX-License-Identifier: Apache-2.0
// The program that draws the ranking of friends of WeChat, its open data domain. The platform runs it beside the game, so
// it comes along as it is. Egret 5 kept it in a second project, `<name>_wxgame`, that stands beside the first.
import fs from 'node:fs';
import path from 'node:path';
import { filesUnder, isFile, isFolder } from '../classic-project.mjs';
import { refuse } from '../inspect.mjs';

/** Where a project of Wing keeps the program. An export has it as `openDataContext` at the root of the package. */
export const PROGRAM = 'minigame/openDataContext';
const USUAL = 'openDataContext',
  posix = file => file.split(path.sep).join('/'),
  isLitter = file => /^(?:\.|thumbs\.db$|desktop\.ini$)/i.test(path.basename(file)),
  /** How the project for WeChat or Douyin is named after the first one. */
  END = /_(?:wx|tt)game$/i;

/** Whether two paths are one folder: some systems read a name in large and small letters alike. */
function isSame(one, other) {
  const [a, b] = [one, other].map(file => fs.statSync(file, { bigint: true, throwIfNoEntry: false }));
  return Boolean(a && b) && a.dev === b.dev && a.ino === b.ino;
}

/** The program of a mini game in a folder, which its `game.json` may name, or undefined. */
function programIn(home) {
  let named;
  try {
    named = JSON.parse(fs.readFileSync(path.join(home, 'game.json'), 'utf8').replace(/^\uFEFF/, '')).openDataContext;
  } catch {
    // None, or none that can be read. The usual name may be there still.
  }
  for (const name of [named, USUAL]) {
    if (typeof name !== 'string' || !name) continue;
    const folder = path.join(home, name);
    if (path.relative(home, folder).startsWith('..') || !isFile(path.join(folder, 'index.js'))) continue;
    return { folder, home };
  }
  return undefined;
}
function foldersIn(folder, isWanted, hasLinks = false) {
  let entries = [];
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    // What may not be read holds nothing for this project.
  }
  return entries
    .filter(entry => entry.isDirectory() || (hasLinks && entry.isSymbolicLink()))
    .filter(entry => !isLitter(entry.name) && isWanted(entry.name))
    .map(entry => path.join(folder, entry.name))
    .filter(isFolder);
}
/** The mini game that a program belongs to, from whose folder it names its files. */
function homeOf(folder) {
  for (let home = path.dirname(folder), i = 0; i < 3; home = path.dirname(home), i++)
    if (isFile(path.join(home, 'game.json'))) return home;
  return path.dirname(folder);
}

/**
 * The programs that may be that of a project, the likeliest first: that of its own project for WeChat, one within the
 * project itself, and those of other projects beside it, which are not `isOwn`. With `given`, that folder alone.
 */
export function findPrograms(owner, given) {
  if (given !== undefined) {
    const folder = path.resolve(given),
      found =
        programIn(folder) ?? (isFile(path.join(folder, 'index.js')) ? { folder, home: homeOf(folder) } : undefined);
    if (!found)
      refuse(
        'REWRITE_INPUT',
        '--open-data-context is the folder of the program that draws the ranking of friends, with its index.js.'
      );
    return [found];
  }
  const parent = path.dirname(owner),
    name = path.basename(owner).normalize(),
    // Of two, the one for WeChat: Wing packs that for Douyin too.
    isLater = folder => Number(/_ttgame$/i.test(folder)),
    beside = foldersIn(parent, one => END.test(one), true)
      .filter(folder => !isSame(folder, owner))
      .sort((a, b) => isLater(a) - isLater(b)),
    ownerOf = folder => folder.replace(END, ''),
    own = beside.filter(
      folder => path.basename(ownerOf(folder)).normalize() === name || isSame(ownerOf(folder), owner)
    ),
    // A project for WeChat that belongs to another project beside this one is not asked.
    others = beside.filter(folder => !own.includes(folder) && !isFolder(ownerOf(folder))),
    within = [owner];
  for (let depth = 0, folders = [owner]; depth < 2; depth++) {
    folders = folders.flatMap(folder =>
      foldersIn(folder, one => !/^(?:node_modules|resource|libs|bin-debug|bin-release|src|openDataContext)$/i.test(one))
    );
    within.push(...folders);
  }
  const found = [...own, ...within, ...others]
    .map(home => ({ ...programIn(home), isOwn: !others.includes(home) }))
    .filter(one => one.folder);
  return [...new Map(found.map(one => [one.folder, one])).values()];
}

/**
 * Puts a program into the new project. A picture that it names beside its folder is not in the package that Wing makes, so
 * it comes along under the path that the program says, where Wing looks for it. `isAskedToLoad` says that the program knows
 * the message at which the one of Egret 5's template loads its pictures, without which that draws nothing.
 */
export function takeProgram({ folder, home }, owner, out) {
  const files = filesUnder(folder)
      .map(file => posix(path.relative(folder, file)))
      .filter(name => !name.split('/').some(isLitter)),
    target = path.join(out, ...PROGRAM.split('/')),
    copy = (from, name) => {
      fs.mkdirSync(path.dirname(path.join(target, name)), { recursive: true });
      fs.copyFileSync(from, path.join(target, name));
    };
  for (const name of files) copy(path.join(folder, name), name);
  const taken = new Set(files.flatMap(name => [name, `${USUAL}/${name}`])),
    outside = [],
    lost = [];
  let isAskedToLoad = false;
  for (const name of files.filter(name => /\.js$/i.test(name))) {
    const text = fs.readFileSync(path.join(folder, name), 'utf8');
    isAskedToLoad ||= /(["'`])loadRes\1/.test(text);
    for (const [, , written] of text.matchAll(/(["'`])((?:\.?\/)?[^"'`\n:$]+\.(?:png|jpe?g|gif|webp|bmp))\1/gi)) {
      const wanted = path.posix.normalize(written.replace(/^\.?\//, ''));
      if (taken.has(wanted) || wanted.startsWith('..')) continue;
      taken.add(wanted);
      const from = [home, owner].map(place => path.join(place, wanted)).find(isFile);
      if (from) copy(from, wanted);
      (from ? outside : lost).push(wanted);
    }
  }
  return { outside, lost, isAskedToLoad };
}
