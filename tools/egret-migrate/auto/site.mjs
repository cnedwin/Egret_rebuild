// SPDX-License-Identifier: Apache-2.0
/**
 * The game as a folder for a web server. Egret Wing exports a game together with its whole project, and its page wants
 * to lie at the root of a site. Here is only what the page loads, and it plays in any folder of a site. Its modules end
 * in `.js`: many servers do not know what `.mjs` is, and a browser then refuses to run them and shows an empty page.
 * The migration compares both games by this very folder, so what goes to a server was played before.
 */
import crypto from 'node:crypto';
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
  TOOL = 'egret-migrate web',
  /** The quoted name of a module, from where the file itself lies or from the root of the site. */
  LINK = /(["'`])((?:\.{1,2})?\/[^"'`\s]*?\.mjs)\1/g,
  /** The quoted name of a picture, a sound or a table, on the page, which lists all of them, or in a skeleton. */
  ASSET = /(["'])\.\/(assets\/(?:(?!\1)[^?#\\])+)\1/g,
  /** A skeleton names its sheet and the table that says what lies where in it. */
  SKELETON = /^assets\/.*\.bones\.json$/,
  /** What tells one content of a file from another. */
  printOf = (...parts) =>
    parts
      .reduce((hash, one) => hash.update(one), crypto.createHash('sha256'))
      .digest('hex')
      .slice(0, 8);

/** The record of what was written into the folder of a user, which lies in it. */
export const RECORD = '.egret-web.json';

/** What a file is called that an address names. */
function calledIn(address) {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

/**
 * What stands on the page instead of nothing. A browser runs no modules from a folder. One that is too old does not
 * understand the code of the engine, stops before any of it runs, and draws nothing. Without WebGL 2 the game begins and
 * ends at once. So this is written as old browsers read it, and whoever can play never meets it. The owner of the game
 * may have put more on the page, such as a counter: what goes wrong there is no fault of the browser.
 */
const INSTEAD = `<script>
  (function () {
    function tell(chinese, english, language) {
      var words = document.createElement('p');
      words.style.cssText = 'position:fixed;z-index:99;left:24px;right:24px;top:18%;max-width:34em;margin:0 auto;padding:20px 24px;border-radius:12px;background:#0b141b;color:#cfe0de;font-size:18px;line-height:1.8';
      words.textContent = /^zh/i.test(language) ? chinese : english;
      document.body.appendChild(words);
      return words;
    }
    if (location.protocol === 'file:') {
      tell(
        '直接双击打不开这个游戏，浏览器不允许。把这个文件夹里的全部文件传到你的网站，再从网址打开就能玩。只想自己试玩，请用 Egret Wing 打开新工程。',
        'A browser does not run this game from a folder. Put all files of this folder on your web site and open it from there. To play it only for yourself, open the new project in Egret Wing.',
        navigator.language
      );
      return;
    }
    var words = null;
    var isCertain = false;
    function tellPlayer() {
      words = words || tell(
        '这台设备打不开这个游戏：系统或浏览器太旧，或者关掉了图形加速。请更新以后再试，或者换一个浏览器。',
        'This game cannot run here. The system or the browser is too old, or its graphics acceleration is off. Update it, or try another browser.',
        document.documentElement.lang
      );
    }
    // A game that makes its canvas after all could be read. It was something else that could not.
    function tellUnread() {
      if (words) return;
      tellPlayer();
      var waiting = setInterval(function () {
        if (!isCertain && !document.querySelector('canvas')) return;
        clearInterval(waiting);
        if (isCertain) return;
        document.body.removeChild(words);
        words = null;
      }, 200);
    }
    function tellCertain() {
      isCertain = true;
      tellPlayer();
    }
    function placeOf(address) {
      return String(address || '').split(/[?#]/)[0];
    }
    function isOfGame(event, why) {
      // Data that cannot be read is an error of the same kind. All code of the game lies in files of its own.
      return !/JSON/.test(why.message) && !(event.filename && placeOf(event.filename) === placeOf(location.href));
    }
    function hear(event) {
      var why = event.reason || event.error;
      if (why instanceof SyntaxError && isOfGame(event, why) && !document.querySelector('canvas')) tellUnread();
      for (; why; why = why.cause) if (why.code === 'WEBGL2_CONTEXT_UNAVAILABLE') tellCertain();
    }
    if (!('noModule' in HTMLScriptElement.prototype)) tellCertain();
    window.addEventListener('error', hear);
    window.addEventListener('unhandledrejection', hear);
  })();
</script>
`;

/**
 * The files that go to a server, by their names there. `files` holds those of an export with their bytes. A browser keeps
 * what it loaded once, for days with many servers, and somebody who played before would get an old picture or some of the
 * old code beside the new. So every file is asked for with a mark that changes with what is in it. All of the code has
 * one, as a module that is asked for by two addresses runs twice.
 */
export function siteOf(files) {
  const page = files.get('index.html')?.toString('utf8') ?? '',
    // A project that has its code in `src` keeps a module that only leads there, for Wing.
    isUsed = name => name !== 'game.mjs' || page.includes(`"./${name}"`),
    names = [...files.keys()].filter(name => !OF_PROJECT.some(one => one.test(name)) && isUsed(name)),
    as = name => {
      const other = name.replace(/\.mjs$/, '.js');
      return files.has(other) ? name : other;
    },
    code = names.filter(name => /\.m?js$/.test(name)).sort(),
    version = printOf(...code.map(name => files.get(name))),
    /** Has a module name the others from where it lies itself, as they are called there. */
    linked = (bytes, file) => {
      const folder = path.posix.dirname(file);
      return Buffer.from(
        bytes.toString('utf8').replace(LINK, (all, quote, link) => {
          const name = link.startsWith('/') ? link.slice(1) : path.posix.join(folder, link);
          if (!names.includes(name)) return all;
          const from = path.posix.relative(folder, as(name));
          return `${quote}${from.startsWith('.') ? '' : './'}${from}?v=${version}${quote}`;
        })
      );
    },
    /** Gives each file of `assets` that a text names the mark of what is in it, as `held` has it. */
    marked = (text, held) =>
      text.replace(ASSET, (all, quote, address) => {
        const own = held.get(calledIn(address));
        return own ? `${quote}./${address}?v=${printOf(own)}${quote}` : all;
      }),
    goesAs = name => {
      const bytes = files.get(name);
      if (/\.(?:mjs|js|html)$/.test(name)) return linked(bytes, name);
      return SKELETON.test(name) ? Buffer.from(marked(bytes.toString('utf8'), files)) : bytes;
    };
  const site = new Map(names.map(name => [as(name), goesAs(name)])),
    // It names all else, and is the only file without a mark.
    index = site.get('index.html')?.toString('utf8');
  if (index !== undefined)
    site.set('index.html', Buffer.from(marked(index, site).replace('</body>', () => `${INSTEAD}</body>`)));
  return site;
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
