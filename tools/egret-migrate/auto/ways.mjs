// SPDX-License-Identifier: Apache-2.0
/**
 * The ways through a game as a folder holds them: steps files, each of which exports a function by default. Beside them
 * may lie files that several of them share. Those are no ways, and go wherever the ones that import them go. What a way
 * is about is read from its text for people, to whom a name such as `05-item-tip-panel-2` says nothing. Nothing runs here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isFile, isFolder } from '../classic-project.mjs';
import { createFileNames } from '../compare.mjs';
import { wordsSeen } from '../rewrite/live.mjs';
import { refuseIn } from './say.mjs';

const PLAYS = /(?:^|[;}])\s*export\s*(?:default\b|\{[^}]*\bdefault\b[^}]*\})/m,
  IMPORTS = /\b(?:from|import)\s*\(?\s*(['"])(\.{1,2}\/[^'"\n]+)\1/g;

/** What a player presses on a way, in the words of the game. */
export function tapsIn(text) {
  const taps = [
    ...text.matchAll(/\.tapOn\(\s*(?:(['"`])(.*?)\1|\{[^}]*?\b(?:text|has|near)"?:\s*(['"`])(.*?)\3)/g)
  ].map(([, , words, , more]) => (words ?? more).trim());
  return taps.filter((one, n) => one && one !== taps[n - 1]).slice(0, 12);
}

/** What the author of the steps says of them in the first line, up to its first colon or full stop. */
export function aboutIn(text) {
  const line = /^\s*\/\/[ \t]*(.+)/.exec(text)?.[1].trim() ?? '';
  // What programs write there is for programs: their own mark, a licence, or the name of a file.
  if (/^(?:Found by|SPDX-|Copyright|@|eslint|biome)/i.test(line) || /^\S+\.\w+$/.test(line)) return undefined;
  const about = line.split(/[：。]|[:.](?:\s|$)/)[0].trim();
  return about.length > 80 ? `${about.slice(0, 79)}…` : about || undefined;
}

/** What a way is about, for people. */
export const wayIn = text => ({ about: aboutIn(text), taps: tapsIn(text) });

/**
 * What was pressed last before each picture of a way that this tool found by itself, which is one plain list of steps:
 * '' before anything was pressed, and null where no words name it.
 */
export function pressedIn(text) {
  const pressed = {};
  let last = '';
  if (!text.startsWith('// Found by `egret-migrate study')) return pressed;
  for (const [, act, what] of text.matchAll(/^ {2}await player\.(tapOn|dragOn|shot)\((.*)\);$/gm))
    if (act === 'shot') pressed[what.slice(1, -1)] = last;
    else last = (act === 'tapOn' && wordsSeen(JSON.parse(what))) || null;
  return pressed;
}

/** The files in a folder that play a way, by their names. */
export const waysIn = folder =>
  isFolder(folder)
    ? fs
        .readdirSync(folder)
        .filter(file => file.endsWith('.mjs'))
        .sort()
        .map(file => path.join(folder, file))
        .filter(file => PLAYS.test(fs.readFileSync(file, 'utf8')))
    : [];

/** What the copy of a way is called. The commands name it so too, in front of whatever they say of it. */
export const plainName = file => `${createFileNames()(path.basename(file).replace(/\.\w+$/, ''))}.mjs`;

/**
 * Copies steps files into one folder, with everything that they import from beside them. A steps file can read the
 * folder it lies in and nothing else, so what lies elsewhere is refused before anything is played.
 */
export function copyWays(files, folder) {
  const taken = new Map();
  fs.mkdirSync(folder, { recursive: true });
  for (const file of files) {
    const beside = path.dirname(file),
      waiting = [file];
    // It grows while it is gone through: what is imported may import more.
    for (const one of waiting) {
      const lies = path.relative(beside, one),
        name = one === file ? plainName(file) : lies;
      if (lies.startsWith('..') || path.isAbsolute(lies))
        refuseIn(
          'AUTO_ARGUMENTS',
          `${file} imports ${one}. Steps can only read the folder they lie in: move it there.`,
          `${file} 引用了 ${one}。步骤脚本只能读它自己所在的文件夹，请把那个文件也放进去。`
        );
      const content = fs.readFileSync(one),
        known = taken.get(name);
      if (known?.equals(content)) continue;
      if (known)
        refuseIn(
          'AUTO_ARGUMENTS',
          `Two of the steps files are called ${name}. Give one of them another name.`,
          `有两个步骤脚本都叫 ${name}。请给其中一个改名。`
        );
      taken.set(name, content);
      fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
      fs.writeFileSync(path.join(folder, name), content);
      if (!/\.m?js$/.test(name)) continue;
      for (const [, , place] of content.toString('utf8').matchAll(IMPORTS)) {
        const next = path.resolve(path.dirname(one), place);
        if (isFile(next)) waiting.push(next);
      }
    }
  }
}
