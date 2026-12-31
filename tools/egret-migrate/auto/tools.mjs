// SPDX-License-Identifier: Apache-2.0
/**
 * What a migration needs beside itself: TypeScript, Playwright, the engine and Egret Wing. Whatever the project or this
 * computer has is used, and the rest is installed once, in a folder for all migrations. A browser is the user's own
 * Chrome or Edge, or one that Playwright fetches.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { TARGET_ENGINE_VERSION } from '../compat/versions.mjs';
import { launchBrowser } from '../compare.mjs';
import { discoverEngineBundle, discoverModulePath, inspectEngineBundle, toolFolder } from '../doctor.mjs';
import { rm, writeWhole } from '../files.mjs';
import { json } from '../inspect.mjs';
import { git } from './git.mjs';
import { createSteady } from './pace.mjs';
import { refuseIn } from './say.mjs';
import { isAlive } from './state.mjs';
import { installTrouble } from './words.mjs';

const TYPESCRIPT = '5.9.3',
  PLAYWRIGHT = '1',
  ESBUILD = '0.25',
  /** The Wing that this tool was tried with. One that is newer and there already does as well. */
  WING = '1.9.0',
  /** About how many megabytes each of them takes. A bar that moves on needs no more than that. */
  WEIGHTS = { typescript: 25, playwright: 17, esbuild: 11, engine: 5, wing: 258, chromium: 260 },
  INSTALL_MS = 30 * 60_000,
  /** So often somebody who waits hears how much has arrived. */
  WEIGH_MS = 2000,
  /** The speed is that of the last minute, and nobody hears of it before it is worth something. */
  PACE_MS = 60_000,
  FEW_MS = 20_000,
  /**
   * After so many minutes npm is asked once more. It begins anew whenever more has arrived than before: what is there is
   * kept, so a line that breaks again and again brings all of it in the end.
   */
  AGAIN = [0.25, 0.5, 1, 2, 3, 5, 5, 5, 5, 5],
  /** How often that may help, by the kind of trouble. What is not named here lasts until somebody does something. */
  HELPS = { network: Number.POSITIVE_INFINITY, missing: 4, unknown: 2 },
  beside = path.dirname(fileURLToPath(import.meta.url)),
  /** The folder of the tool: the one above in a checkout of the sources, and that of the single file it is packed as. */
  home = [path.dirname(beside), beside].find(folder => fs.existsSync(path.join(folder, 'bin.mjs')));

/** The command itself, which runs each step as a process of its own. */
export const COMMAND = path.join(home, 'bin.mjs');

function run(file, args, { cwd, signal, verbatim, hear }) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      {
        ...{ cwd, signal, timeout: INSTALL_MS, windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
        windowsVerbatimArguments: verbatim
      },
      (error, stdout, stderr) =>
        error
          ? reject(
              Object.assign(new Error(stderr.trim().split('\n').slice(-6).join('\n') || error.message), {
                told: stderr
              })
            )
          : resolve(stdout)
    );
    if (hear) child.stdout.on('data', hear);
  });
}

/** How many megabytes lie in a folder. Nothing while somebody puts it in order, as npm does at its end. */
export function weightOf(folder) {
  try {
    return (
      fs
        .readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter(one => one.isFile())
        .reduce((sum, one) => sum + fs.statSync(path.join(one.parentPath, one.name)).size, 0) / 1e6
    );
  } catch {
    return undefined;
  }
}

/** How many seconds are left at the speed of the last minute, by what had arrived when. Nothing while it stands still. */
export function secondsLeft(seen, all) {
  const [[since, was], [now, here]] = [seen[0], seen.at(-1)];
  if (now - since < FEW_MS || here <= was) return undefined;
  return Math.max(5, Math.round(((all - here) * (now - since)) / (here - was) / 1000));
}

/**
 * Tells how much of `all` megabytes has arrived in a folder, for as long as `work` takes. That one can ask for it too:
 * what npm takes away again after a failure has arrived all the same.
 */
async function weighed(folder, all, live, work) {
  const before = weightOf(folder) ?? 0,
    // A line is never equally fast, and a time that goes up and down helps nobody.
    steady = createSteady(90_000, 0.5),
    leftNow = () => {
      const left = secondsLeft(seen, all);
      return left && Math.max(5, Math.round(steady(left * 1000) / 1000));
    },
    seen = [[Date.now(), 0]],
    look = () => {
      const now = weightOf(folder) ?? 0;
      seen.push([Date.now(), Math.max(seen.at(-1)[1], Math.round(now - before))]);
      while (seen.length > 2 && seen.at(-1)[0] - seen[0][0] > PACE_MS) seen.shift();
      return seen.at(-1)[1];
    },
    timer = setInterval(() => live({ here: look(), all, left: leftNow() }), WEIGH_MS);
  try {
    return await work(look);
  } finally {
    clearInterval(timer);
    live({});
  }
}

/** Why npm brought nothing, by what it says: the kind of trouble, the package that it is about, and its own words. */
export function troubleOf(text) {
  const lines = text
    .split('\n')
    .map(line => line.replace(/^npm (?:error|ERR!)\s*/, '').trim())
    .filter(line => line.length > 3 && !/^(?:code|errno|syscall|path|dest)\b|^A complete log|^npm warn/i.test(line));
  return {
    trouble: [
      ['full', /ENOSPC|no space left|not enough space/i],
      ['denied', /EACCES|EPERM|EROFS|permission denied/],
      ['missing', /\bE?404\b|ETARGET|No matching version/],
      [
        'network',
        /ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ERR_SOCKET|network|socket hang up|timed? ?out|certificate|\b50[234]\b/i
      ]
    ].find(([, pattern]) => pattern.test(text))?.[0],
    what: /(?:'|for )((?:@[\w.-]+\/)?[\w.-]+)@/.exec(text)?.[1],
    said: lines[0]
  };
}

/**
 * Installs packages with the npm that came with this Node. Nothing in them runs while they are installed. `arrived()`
 * says how much is there, by which it is seen whether asking once more brings anything.
 */
async function install(folder, packages, { signal, tell, again, arrived }) {
  fs.mkdirSync(folder, { recursive: true });
  const manifest = path.join(folder, 'package.json');
  if (!fs.existsSync(manifest)) fs.writeFileSync(manifest, json({ private: true, name: 'egret-migrate-tools' }));
  const args = ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--save-exact', ...packages],
    node = path.dirname(process.execPath),
    npm = [
      process.env.npm_execpath,
      path.join(node, 'node_modules/npm/bin/npm-cli.js'),
      path.join(node, '../lib/node_modules/npm/bin/npm-cli.js')
    ].find(file => file && /npm-cli\.js$/.test(file) && fs.existsSync(file));
  for (let n = 0, most = 0; ; n++)
    try {
      if (npm) return await run(process.execPath, [npm, ...args], { cwd: folder, signal });
      if (process.platform === 'win32')
        return await run('cmd.exe', ['/d', '/s', '/c', `npm ${args.join(' ')}`], { cwd: folder, signal });
      return await run('npm', args, { cwd: folder, signal });
    } catch (error) {
      signal?.throwIfAborted();
      const { said = error.message, ...trouble } = troubleOf(error.told || error.message);
      if (arrived() > most) [n, most] = [0, arrived()];
      if (n >= Math.min(again.length, HELPS[trouble.trouble ?? 'unknown'] ?? 0)) {
        const [english, chinese] = installTrouble({ ...trouble, folder });
        refuseIn('AUTO_INSTALL', `${english}\nnpm said: ${said}`, `${chinese}\nnpm 的原话：${said}`);
      }
      tell('install-again', { ...trouble, minutes: again[n] });
      await pause(again[n] * 60_000, undefined, { signal });
    }
}

/** Whether a version is at least another one: 1.10.0 is more than 1.9.2. */
export function isAtLeast(version, least) {
  const [one, other] = [version, least].map(text => text.split(/[.-]/).map(Number)),
    at = other.findIndex((part, n) => part !== one[n]);
  return at < 0 || one[at] > other[at];
}

/** The version of a package that a file belongs to. */
function packageOf(file, name) {
  for (let folder = path.dirname(file); folder !== path.dirname(folder); folder = path.dirname(folder))
    try {
      const { name: own, version } = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
      if (own === name) return { folder, version };
    } catch {
      // Further up.
    }
  return undefined;
}

/** Where the command of Egret Wing lies: named by the user, in a checkout of the sources, or installed. */
function findWing(given, folder) {
  const named = given ?? process.env.EGRET_MIGRATE_WING;
  if (named) {
    const full = path.resolve(named),
      file = fs.existsSync(full) && fs.statSync(full).isDirectory() ? path.join(full, 'bin/egret-wing.mjs') : full;
    if (!fs.existsSync(file))
      refuseIn('AUTO_WING', `There is no Egret Wing at ${named}.`, `${named} 里没有 Egret Wing。`);
    return file;
  }
  const own = path.resolve(home, '../../Wing');
  if (path.basename(home) === 'egret-migrate' && fs.existsSync(path.join(own, 'node_modules')))
    return path.join(own, 'bin/egret-wing.mjs');
  const installed = path.join(folder, 'node_modules/@egret/wing/bin/egret-wing.mjs');
  return fs.existsSync(installed) && isAtLeast(packageOf(installed, '@egret/wing')?.version ?? '0.0.0', WING)
    ? installed
    : undefined;
}

/**
 * What of the tools is here: named by the user, beside the old project or this tool, or installed in `folder` before.
 * One that does not fit hides none that does: an old project often has a TypeScript of its own.
 */
export function findTools(options, folder) {
  const cwd = path.resolve(options.source ?? '.'),
    look = (name, value, variable, fits = () => true) =>
      [discoverModulePath(value, name, variable, cwd), discoverModulePath(undefined, name, '', folder)].find(
        file => file && fs.existsSync(file) && fits(file)
      );
  return {
    typescript: look('typescript', options.typescript, 'EGRET_MIGRATE_TYPESCRIPT', file =>
      packageOf(file, 'typescript')?.version.startsWith('5.')
    ),
    playwright:
      look('playwright-core', options.playwright, 'EGRET_MIGRATE_PLAYWRIGHT') ??
      look('playwright', options.playwright, 'EGRET_MIGRATE_PLAYWRIGHT'),
    // Only a checkout of the sources builds the renderer of the old game. The package carries it.
    esbuild: fs.existsSync(path.join(home, 'classic/egret7-classic.js'))
      ? 'not needed'
      : look('esbuild', options.esbuild, 'EGRET_MIGRATE_ESBUILD'),
    engine:
      discoverEngineBundle(options.engine, cwd)?.path ??
      (options.engine || process.env.EGRET_MIGRATE_ENGINE
        ? undefined
        : [path.join(folder, 'node_modules/@egret/2d/egret2d.mjs')].find(
            file => fs.existsSync(file) && inspectEngineBundle(file)?.version === TARGET_ENGINE_VERSION
          )),
    wing: findWing(options.wing, folder)
  };
}

/** The oldest Git that can put a file into a folder without the pictures of a heavy game. */
const GIT = '2.34';
async function checkGit() {
  const told = await git(os.tmpdir(), ['--version'], { quiet: true });
  if (told === undefined)
    refuseIn(
      'AUTO_GIT',
      'Install Git (https://git-scm.com), open a new terminal, and run the same command there. Every step of a migration is a version of the project.',
      '请先安装 Git（https://git-scm.com），装好后新开一个终端，再运行同一条命令。迁移的每一步都会存成新工程的一个版本。'
    );
  const [version] = /\d+\.\d+(?:\.\d+)?/.exec(told) ?? [];
  if (version && !isAtLeast(version, GIT))
    refuseIn(
      'AUTO_GIT',
      `The Git of this computer is ${version}, which is too old. Install ${GIT} or later (https://git-scm.com), open a new terminal, and run the same command there.`,
      `这台电脑上的 Git 是 ${version}，太旧了，要 ${GIT} 或更新的。到 https://git-scm.com 下载安装，装好后新开一个终端，再运行同一条命令。`
    );
}

/**
 * The names of what npm was asked for and may not have brought whole, and whether whoever asked is still at it. When that
 * cannot be read, `all` may be.
 */
const markOf = folder => path.join(folder, 'unfinished.json');
function unfinishedIn(folder, all) {
  if (!fs.existsSync(markOf(folder))) return { unfinished: [], isComing: false };
  try {
    const { names, by } = JSON.parse(fs.readFileSync(markOf(folder), 'utf8'));
    return { unfinished: all.filter(name => names.includes(name)), isComing: by !== process.pid && isAlive(by) };
  } catch {
    return { unfinished: all, isComing: false };
  }
}
function noteUnfinished(folder, names) {
  if (names.length) writeWhole(markOf(folder), JSON.stringify({ names, by: process.pid }));
  else rm(markOf(folder));
}

/** Has Playwright bring Chromium, and asks again after a while when the network fails. */
async function fetchBrowser(command, folder, { tell, live, signal, again }) {
  fs.mkdirSync(folder, { recursive: true });
  for (let n = 0; ; n++)
    try {
      return await run(process.execPath, [command, 'install', 'chromium'], {
        ...{ cwd: folder, signal },
        hear(text) {
          const [, share, all] = /(\d+)% of ([\d.]+) MiB\s*$/.exec(text) ?? [];
          if (all) live({ here: Math.round((all * share) / 100), all: Math.round(all) });
        }
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (n >= again.length)
        refuseIn(
          'AUTO_BROWSER',
          `No browser could be fetched, which is mostly a matter of the network. Run the same command again once that is better, or install Chrome or Edge yourself.\nPlaywright said: ${error.message}`,
          `浏览器没有下载下来，多半是网络的问题。网好了再运行同一条命令；也可以自己装一个 Chrome 或 Edge，再运行。\n原话：${error.message}`
        );
      tell('browser-again', { minutes: again[n] });
      await pause(again[n] * 60_000, undefined, { signal });
    }
}

/**
 * Finds everything, installs what is missing, and says what is used. `tell(code, detail)` hears of each step, and `live`
 * of how much has arrived while something is fetched. `again` holds after how many minutes npm is asked once more.
 * `needs` names those that are enough, and no browser is looked for then.
 */
export async function gatherTools(options, { tell = () => {}, live = () => {}, signal, again = AGAIN, needs } = {}) {
  if (!needs) await checkGit();
  const folder = toolFolder(),
    find = () => findTools(options, folder);
  let tools = find();
  // A selected file pins the build used for comparison. Downloading the current default cannot restore it.
  if ((!needs || needs.includes('engine')) && !tools.engine && (options.engine || process.env.EGRET_MIGRATE_ENGINE))
    refuseIn(
      'AUTO_ARGUMENTS',
      'The selected engine file is missing. Check --engine or EGRET_MIGRATE_ENGINE before resuming.',
      '指定的引擎文件不存在。请检查 --engine 或 EGRET_MIGRATE_ENGINE 设置，再继续运行。'
    );
  const packages = {
      typescript: `typescript@${TYPESCRIPT}`,
      playwright: `playwright-core@${PLAYWRIGHT}`,
      esbuild: `esbuild@${ESBUILD}`,
      engine: `@egret/2d@${TARGET_ENGINE_VERSION}`,
      wing: `@egret/wing@${WING}`
    },
    { unfinished, isComing } = unfinishedIn(folder, Object.keys(packages));
  // npm unpacks one file after another. What was cut off may look as if it were there, and what that needs may do so to
  // npm itself. So all of it comes anew, and npm still has what it fetched.
  if (unfinished.length && !isComing) {
    rm(path.join(folder, 'node_modules'));
    unfinished.length = 0;
    noteUnfinished(folder, unfinished);
    tools = find();
  }
  const isWhole = name =>
      tools[name] && !(unfinished.includes(name) && String(tools[name]).startsWith(folder + path.sep)),
    missing = (needs ?? Object.keys(packages)).filter(name => !isWhole(name));
  if (missing.length) {
    noteUnfinished(folder, [...new Set([...unfinished, ...missing])]);
    const size = missing.reduce((sum, name) => sum + WEIGHTS[name], 0);
    tell('installing', { what: missing.map(name => packages[name]).join(', '), size });
    await weighed(folder, size, live, arrived =>
      install(
        folder,
        missing.map(name => packages[name]),
        { signal, tell, again, arrived }
      )
    );
    tools = find();
    const still = missing.filter(name => !tools[name]);
    if (still.length)
      refuseIn(
        'AUTO_INSTALL',
        `${still.map(name => packages[name]).join(', ')} cannot be used from ${folder}.`,
        `${still.map(name => packages[name]).join('、')} 装在 ${folder} 里了，但用不起来。删掉这个文件夹再试一次。`
      );
    noteUnfinished(
      folder,
      unfinished.filter(name => !missing.includes(name))
    );
  }
  if (tools.esbuild === 'not needed') tools.esbuild = undefined;
  if (needs) return tools;
  const open = async () => {
    const browser = await launchBrowser({ executable: options.executable, playwright: tools.playwright }, 'gpu'),
      version = browser.version();
    await browser.close();
    return version;
  };
  let browser;
  try {
    browser = await open();
  } catch (error) {
    if (options.executable) throw error;
    tell('installing', { what: 'Chromium', size: WEIGHTS.chromium });
    const command = path.join(packageOf(tools.playwright, 'playwright-core')?.folder ?? '', 'cli.js');
    if (!fs.existsSync(command)) throw error;
    await fetchBrowser(command, folder, { tell, live, signal, again });
    live({});
    browser = await open();
  }
  return { ...tools, browser };
}
