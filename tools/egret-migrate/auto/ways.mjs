// SPDX-License-Identifier: Apache-2.0
/**
 * The ways through a game as a folder holds them: steps files, each of which exports a function by default. Beside them
 * may lie files that several of them share. Those are no ways, and go wherever the ones that import them go.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isFile, isFolder } from '../classic-project.mjs';
import { createFileNames } from '../compare.mjs';
import { refuseIn } from './say.mjs';

const PLAYS = /(?:^|[;}])\s*export\s*(?:default\b|\{[^}]*\bdefault\b[^}]*\})/m,
  IMPORTS = /\b(?:from|import)\s*\(?\s*(['"])(\.{1,2}\/[^'"\n]+)\1/g;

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
