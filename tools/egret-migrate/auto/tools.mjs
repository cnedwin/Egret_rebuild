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
import { fileURLToPath } from 'node:url';
import { TARGET_ENGINE_VERSION } from '../compat/versions.mjs';
import { launchBrowser } from '../compare.mjs';
import { discoverEngineBundle, discoverModulePath, inspectEngineBundle } from '../doctor.mjs';
import { json } from '../inspect.mjs';
import { git } from './git.mjs';
import { refuseIn } from './say.mjs';

const TYPESCRIPT = '5.9.3',
  PLAYWRIGHT = '1',
  ESBUILD = '0.25',
  /** About how many megabytes each of them takes. A bar that moves on needs no more than that. */
  WEIGHTS = { typescript: 25, playwright: 17, esbuild: 11, engine: 5, wing: 258, chromium: 260 },
  INSTALL_MS = 30 * 60_000,
  /** So often somebody who waits hears how much has arrived. */
  WEIGH_MS = 2000,
  beside = path.dirname(fileURLToPath(import.meta.url)),
  /** The folder of the tool: the one above in a checkout of the sources, and that of the single file it is packed as. */
  home = [path.dirname(beside), beside].find(folder => fs.existsSync(path.join(folder, 'bin.mjs')));

/** The command itself, which runs each step as a process of its own. */
export const COMMAND = path.join(home, 'bin.mjs');

/** The folder for tools that every migration on this computer shares. */
export const toolFolder = () =>
  path.join(
    process.env.EGRET_MIGRATE_HOME ||
      (process.platform === 'win32' && process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, 'egret-migrate')
        : path.join(os.homedir(), '.egret-migrate')),
    'tools'
  );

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
        error ? reject(new Error(stderr.trim().split('\n').slice(-6).join('\n') || error.message)) : resolve(stdout)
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

/** Tells how much of `all` megabytes has arrived in a folder, for as long as `work` takes. */
async function weighed(folder, all, live, work) {
  const before = weightOf(folder) ?? 0,
    timer = setInterval(() => {
      const now = weightOf(folder);
      if (now !== undefined) live({ here: Math.round(now - before), all });
    }, WEIGH_MS);
  try {
    return await work();
  } finally {
    clearInterval(timer);
    live({});
  }
}

/** Installs packages with the npm that came with this Node. Nothing in them runs while they are installed. */
async function install(folder, packages, { signal }) {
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
  try {
    if (npm) await run(process.execPath, [npm, ...args], { cwd: folder, signal });
    else if (process.platform === 'win32')
      await run('cmd.exe', ['/d', '/s', '/c', `npm ${args.join(' ')}`], { cwd: folder, signal });
    else await run('npm', args, { cwd: folder, signal });
  } catch (error) {
    signal?.throwIfAborted();
    refuseIn(
      'AUTO_INSTALL',
      `npm could not install ${packages.join(', ')}. ${error.message}`,
      `npm 没能装好 ${packages.join('、')}，多半是网络或磁盘空间的问题。它说：${error.message}`
    );
  }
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
  return fs.existsSync(installed) ? installed : undefined;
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
      [path.join(folder, 'node_modules/@egret/2d/egret2d.mjs')].find(
        file => fs.existsSync(file) && inspectEngineBundle(file)?.version === TARGET_ENGINE_VERSION
      ),
    wing: findWing(options.wing, folder)
  };
}

/**
 * Finds everything, installs what is missing, and says what is used. `tell(code, detail)` hears of each step, and `live`
 * of how much has arrived while something is fetched.
 */
export async function gatherTools(options, { tell = () => {}, live = () => {}, signal } = {}) {
  if ((await git(os.tmpdir(), ['--version'], { quiet: true })) === undefined)
    refuseIn(
      'AUTO_GIT',
      'Install Git (https://git-scm.com). Every step of a migration is a version of the project.',
      '请先安装 Git（https://git-scm.com），再运行同一条命令。迁移的每一步都会存成新工程的一个版本。'
    );
  const folder = toolFolder(),
    find = () => findTools(options, folder);
  let tools = find();
  const packages = {
      typescript: `typescript@${TYPESCRIPT}`,
      playwright: `playwright-core@${PLAYWRIGHT}`,
      esbuild: `esbuild@${ESBUILD}`,
      engine: `@egret/2d@${TARGET_ENGINE_VERSION}`,
      wing: '@egret/wing@latest'
    },
    missing = Object.keys(packages).filter(name => !tools[name]);
  if (missing.length) {
    const size = missing.reduce((sum, name) => sum + WEIGHTS[name], 0);
    tell('installing', { what: missing.map(name => packages[name]).join(', '), size });
    await weighed(folder, size, live, () =>
      install(
        folder,
        missing.map(name => packages[name]),
        { signal }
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
  }
  if (tools.esbuild === 'not needed') tools.esbuild = undefined;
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
    await run(process.execPath, [command, 'install', 'chromium'], {
      ...{ cwd: folder, signal },
      hear(text) {
        const [, share, all] = /(\d+)% of ([\d.]+) MiB\s*$/.exec(text) ?? [];
        if (all) live({ here: Math.round((all * share) / 100), all: Math.round(all) });
      }
    });
    live({});
    browser = await open();
  }
  return { ...tools, browser };
}
