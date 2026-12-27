// SPDX-License-Identifier: Apache-2.0
/**
 * The game as a folder for a web server. Egret Wing exports a game together with its whole project, and its page wants
 * to lie at the root of a site. Here is only what the page loads, and it plays in any folder of a site. Its modules end
 * in `.js`: many servers do not know what `.mjs` is, and a browser then refuses to run them and shows an empty page.
 * The migration compares both games by this very folder, so what goes to a server was played before.
 */
import fs from 'node:fs';
import path from 'node:path';
import { applyOwned, OwnedFilesError, planOwned, readOwned, refusalOf } from '../../lib/owned-files.mjs';
import { refuseIn } from './say.mjs';

/** What an export holds for those who go on with the project. */
const OF_PROJECT = [
    /^(?:src|tests|types|store|design|docs|minigame|wechat-minigame)\//,
    /^(?!manifest\.)[^/]+\.(?:json|md)$/,
    /(?:^|\/)llms\.txt$/
  ],
  /** The record of what was written into the folder of a user, which lies in it. */
  RECORD = '.egret-web.json',
  TOOL = 'egret-migrate web',
  /** The quoted name of a module, from where the file itself lies or from the root of the site. */
  LINK = /(["'`])((?:\.{1,2})?\/[^"'`\s]*?\.mjs)\1/g;

/** The files that go to a server, by their names there. `files` holds those of an export with their bytes. */
export function siteOf(files) {
  const page = files.get('index.html')?.toString('utf8') ?? '',
    // A project that has its code in `src` keeps a module that only leads there, for Wing.
    isUsed = name => name !== 'game.mjs' || page.includes(`"./${name}"`),
    names = [...files.keys()].filter(name => !OF_PROJECT.some(one => one.test(name)) && isUsed(name)),
    as = name => {
      const other = name.replace(/\.mjs$/, '.js');
      return files.has(other) ? name : other;
    },
    /** Has a module name the others from where it lies itself, as they are called there. */
    linked = (bytes, file) => {
      const folder = path.posix.dirname(file);
      return Buffer.from(
        bytes.toString('utf8').replace(LINK, (all, quote, link) => {
          const name = link.startsWith('/') ? link.slice(1) : path.posix.join(folder, link);
          if (!names.includes(name)) return all;
          const from = path.posix.relative(folder, as(name));
          return `${quote}${from.startsWith('.') ? '' : './'}${from}${quote}`;
        })
      );
    };
  return new Map(
    names.map(name => [as(name), /\.(?:mjs|js|html)$/.test(name) ? linked(files.get(name), name) : files.get(name)])
  );
}

/** Writes the files of a game into a folder of its own, which is new. */
export function writeSite(files, folder) {
  for (const [name, bytes] of files) {
    const file = path.join(folder, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  return folder;
}

/**
 * What has to be done in `out` so that it holds `files`. The folder belongs to the user, who may have put more into it.
 * So it is one that holds nothing yet, or one with the record of what was written there before.
 */
function planOf(files, out) {
  const bad = (english, chinese) =>
    refuseIn('WEB_OUTPUT', `${english} Name another folder with --out.`, `${chinese}用 --out 换一个文件夹。`);
  try {
    const known = readOwned(out, RECORD, { tool: TOOL });
    if (!known && fs.existsSync(out) && fs.readdirSync(out).some(name => name !== '.DS_Store'))
      bad(`${out} holds something else.`, `${out} 里已经有别的东西了。`);
    const plan = planOwned(out, known, files),
      refusal = refusalOf(plan);
    if (refusal) throw refusal;
    return plan;
  } catch (error) {
    if (!(error instanceof OwnedFilesError)) throw error;
    return bad(error.message, `${out} 不能用来放做好的游戏（${error.message}）。`);
  }
}

/** Refuses a folder that cannot take the game, before anything is done for it. */
export const checkPlace = out => void planOf(new Map(), out);

/**
 * Makes `out` the game as a web server needs it. Only what was written there before is replaced or removed.
 * `overwritten` names those files among it that somebody had changed since.
 */
export function renewSite(files, out) {
  const plan = planOf(files, out),
    { replaceChanged: overwritten } = plan;
  applyOwned(out, RECORD, plan, { tool: TOOL });
  return {
    ...{ folder: out, files: files.size, bytes: files.values().reduce((sum, { length }) => sum + length, 0) },
    ...(overwritten.length && { overwritten })
  };
}
