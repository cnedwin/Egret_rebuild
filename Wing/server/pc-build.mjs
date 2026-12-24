// SPDX-License-Identifier: Apache-2.0
// The PC build: the portable project Wing writes for native targets, bundled
// for the Rust desktop host of the matching RSDK and packaged with it into a
// folder that players run. The host is the prebuilt one a release names for
// the kit's host sources (pc-host.mjs), or else built with Cargo. Only the
// desktop session and the CLI start it, on a frozen copy of the project; it
// runs fixed local tools (Node, Cargo) and no text from the project as a
// command.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { prebuiltHost, prebuiltPossible } from './pc-host.mjs';
import { iconFile, readRelease } from './release-kit.mjs';
import { bundler } from './rsdk-build.mjs';
import { installedKit, releaseProject } from './rsdk-project.mjs';
import { withFrozenProject } from './workspace/freeze.mjs';

export const pcFormats = Object.freeze(['folder']);
export const needPcKit =
  '找不到含 PC 宿主的 RSDK。请使用配套引擎源码，或将 EGRET_RSDK_ROOT 指向含 runtime-sdk/desktop 的套件根目录。';
const HOST_NAME = process.platform === 'win32' ? 'egret-desktop.exe' : 'egret-desktop';
const NOTICES_NAME = 'egret-desktop-third-party.txt';
// A first build fetches V8 and compiles the renderer; later ones are quick.
const HOST_BUILD_MS = 90 * 60 * 1000;
const STEP_MS = 15 * 60 * 1000;

const isFile = file => !!file && path.isAbsolute(file) && !!fs.statSync(file, { throwIfNoEntry: false })?.isFile();
const isDir = dir => !!dir && path.isAbsolute(dir) && !!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory();

/** A Rust tool on PATH or in Cargo's own folder, as rustup installs it. */
function rustTool(env, name) {
  const exe = process.platform === 'win32' ? name + '.exe' : name;
  const dirs = [...(env.PATH || env.Path || '').split(path.delimiter), path.join(os.homedir(), '.cargo', 'bin')];
  return dirs
    .filter(dir => path.isAbsolute(dir))
    .map(dir => path.join(dir, exe))
    .find(isFile);
}

/** The system the packages are for: the one Wing runs on. */
export function pcPlatform() {
  return { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform] ?? null;
}

/** What a PC build needs, and what is missing, without building. */
export function pcDoctor(format, env = process.env) {
  if (!pcFormats.includes(format)) throw new Error('PC 版只构建可直接运行的文件夹，请选择 folder 格式');
  const missing = [];
  if (!pcPlatform()) missing.push('PC 版只能在 Windows、macOS 或 Linux 上构建。');
  const rsdkRoot = installedKit('pc', env);
  if (!rsdkRoot) missing.push(needPcKit);
  else {
    if (!isFile(path.join(rsdkRoot, 'packages/engine/dist/index.js')))
      missing.push('请先在 RSDK 根目录安装锁定的依赖，执行 node tools/build.mjs。');
    if (!bundler(env, rsdkRoot))
      missing.push(
        'PC 构建需要 esbuild 0.28.2。请在套件目录执行 npm install --prefix work/bundler --ignore-scripts --no-save esbuild@0.28.2。'
      );
  }
  let host = 'cargo';
  if (env.EGRET_DESKTOP_HOST) {
    host = 'prebuilt';
    if (!isFile(env.EGRET_DESKTOP_HOST)) missing.push('EGRET_DESKTOP_HOST 须为已构建的 egret-desktop 程序的绝对路径。');
  } else if (prebuiltPossible(rsdkRoot, env, wingHome(env))) host = 'release';
  else if (!rustTool(env, 'cargo') || !rustTool(env, 'rustc'))
    missing.push(
      '构建 PC 宿主需要 Rust 1.100.0 的 cargo 和 rustc，请加入 PATH；也可用 EGRET_DESKTOP_HOST 指定已构建的宿主。'
    );
  for (const [key, label] of [
    ['EGRET_DESKTOP_DXC_DIR', 'DXC'],
    ['EGRET_DESKTOP_ANGLE_DIR', 'ANGLE']
  ]) {
    if (!env[key]) continue;
    if (process.platform !== 'win32') missing.push(key + ' 只用于 Windows 包，请去掉此变量。');
    else if (!isDir(env[key])) missing.push(key + ' 须为 ' + label + ' 组件目录的绝对路径，目录内含其许可文件。');
  }
  return { target: 'pc', format, runtime: 'native', platform: pcPlatform(), host, ready: !missing.length, missing };
}

/** Run a fixed tool; a failure keeps the last lines it printed. */
function run(exe, args, { cwd, env, timeout, signal, label }) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false });
    let tail = '';
    const keep = chunk => {
      tail = (tail + chunk.toString('utf8')).slice(-8192);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeout);
    const abort = () => child.kill();
    signal?.addEventListener('abort', abort, { once: true });
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    };
    child.on('error', error => {
      done();
      reject(new Error(label + '未能启动：' + error.message));
    });
    child.on('close', code => {
      done();
      if (code === 0) return resolve(tail);
      const lines = tail
        .split(/\r?\n/)
        .map(line => line.trimEnd())
        .filter(Boolean)
        .slice(-8)
        .join('\n');
      reject(new Error(label + (timedOut ? '超时，已停止。' : '失败。') + (lines ? '\n' + lines : '')));
    });
  });
}

/** The file name players see: the English name, else the name, else the game id. */
function fileName(checkName, projectDir, receipt) {
  const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'wing.project.json'), 'utf8'));
  for (const name of [readRelease(projectDir).name?.en, receipt.name, project.id])
    try {
      return checkName(String(name ?? '').trim());
    } catch {}
  return 'Game';
}

function wingHome(env) {
  return env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing');
}

export async function buildPc(options, settings) {
  if (options.portable) throw new Error('PC 版请从 Wing 工程目录构建。');
  return withFrozenProject(options, (stable, evidence) => buildFrozen(stable, evidence, settings), settings.signal);
}

/**
 * The game's drawn icon when it is a PNG the kit's desktop packaging takes,
 * else why the package goes without one. A game with no drawn icon keeps the
 * system's, and a kit from before desktop icons takes none.
 */
async function packageIcon(dir, kit) {
  const file = iconFile(dir);
  if (!file) return {};
  if (path.extname(file).toLowerCase() !== '.png') return { iconSkipped: 'PC 包的图标需要 PNG 图片。' };
  const icons = path.join(kit, 'runtime-sdk/desktop/icons.mjs');
  if (!isFile(icons)) return { iconSkipped: '所用 RSDK 的 PC 打包还不支持图标。' };
  const { readIcon } = await import(pathToFileURL(icons).href);
  try {
    readIcon(fs.readFileSync(file));
    return { icon: file };
  } catch (error) {
    return { iconSkipped: `图标未用于 PC 包：${error.message}` };
  }
}

/** The option for a game that is to look on a PC as it does in a page, or why its package has the richer look all the same. */
function plainLook(dir, kit) {
  if (readRelease(dir).pc.post) return {};
  const prepare = fs.readFileSync(path.join(kit, 'runtime-sdk/desktop/prepare.mjs'), 'utf8');
  return /\bpost: ?\{ ?type: 'string' ?\}/.test(prepare)
    ? { look: ['--post', 'off'] }
    : { postSkipped: '所用 RSDK 的 PC 打包还不能关闭画面增强。' };
}

async function buildFrozen(options, evidence, { format = 'folder', out, env = process.env, confirm, onStage, signal }) {
  const status = pcDoctor(format, env);
  if (status.missing.length) throw new Error(status.missing.join(' '));
  if (fs.existsSync(out)) throw new Error('输出目录已存在，请指定新目录');
  const kit = installedKit('pc', env);
  const { entries, receipt } = await releaseProject(options, 'pc', 'native', env);
  if (confirm) await confirm(receipt, format);
  const node = { ...env, ELECTRON_RUN_AS_NODE: '1' };
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-pc-'));
  try {
    const project = path.join(temp, 'project');
    for (const [name, bytes] of Object.entries(entries)) {
      if (!name.startsWith('game/')) continue;
      const file = path.join(project, ...name.slice(5).split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes, { flag: 'wx' });
    }
    const network = entries['network.json'] && path.join(temp, 'network.json');
    if (network) fs.writeFileSync(network, entries['network.json'], { flag: 'wx' });
    const { icon, iconSkipped } = await packageIcon(options.projectDir, kit);
    const { look = [], postSkipped } = plainLook(options.projectDir, kit);
    onStage?.('scene');
    const scene = path.join(temp, 'scene');
    await run(
      process.execPath,
      [
        path.join(kit, 'runtime-sdk/desktop/prepare.mjs'),
        '--esbuild',
        bundler(env, kit),
        '--project',
        project,
        '--out',
        scene,
        '--id',
        receipt.appId,
        '--title',
        receipt.name,
        ...(network ? ['--network', network] : []),
        ...(icon ? ['--icon', icon] : []),
        ...look
      ],
      { cwd: kit, env: node, timeout: STEP_MS, signal, label: '准备 PC 场景' }
    );
    let host = env.EGRET_DESKTOP_HOST;
    let hostSource = host ? 'prebuilt' : 'cargo';
    let hostRelease;
    let hostReleaseSkipped;
    if (!host) {
      onStage?.('host');
      const found = await prebuiltHost({ kit, env, home: wingHome(env), signal });
      if (found.host) {
        host = found.host;
        hostSource = 'release';
        const { version, target, tag, source, commit } = found.record;
        hostRelease = { version, target, tag, source, commit };
      } else hostReleaseSkipped = found.reason;
    }
    if (!host) {
      const cargo = rustTool(env, 'cargo');
      if (!cargo)
        throw new Error(
          `没有可用的预构建宿主（${hostReleaseSkipped}），本机也没有 cargo。请联网后重试，或安装 Rust 1.100.0。`
        );
      const target =
        env.CARGO_TARGET_DIR && path.isAbsolute(env.CARGO_TARGET_DIR)
          ? env.CARGO_TARGET_DIR
          : path.join(wingHome(env), 'cache', 'desktop-host');
      const paths = [path.dirname(cargo), env.PATH || env.Path || ''].join(path.delimiter);
      await run(cargo, ['build', '--locked', '--release', '--target-dir', target], {
        cwd: path.join(kit, 'runtime-sdk/desktop/host'),
        env: { ...env, PATH: paths },
        timeout: HOST_BUILD_MS,
        signal,
        label: '构建 PC 宿主'
      });
      host = path.join(target, 'release', HOST_NAME);
    }
    // A prebuilt host brings its notices; one built here has them listed
    // from the packages Cargo just compiled.
    onStage?.('package');
    let notices = path.join(path.dirname(host), NOTICES_NAME);
    if (hostSource === 'cargo' || !isFile(notices)) {
      notices = path.join(temp, NOTICES_NAME);
      const cargo = rustTool(env, 'cargo');
      try {
        if (!cargo) throw new Error('no cargo');
        await run(
          process.execPath,
          [
            path.join(kit, 'runtime-sdk/desktop/notices.mjs'),
            '--offline',
            '--host-dir',
            path.join(kit, 'runtime-sdk/desktop/host'),
            '--out',
            notices
          ],
          {
            cwd: kit,
            env: { ...node, PATH: [path.dirname(cargo), env.PATH || env.Path || ''].join(path.delimiter) },
            timeout: STEP_MS,
            signal,
            label: '汇总第三方许可'
          }
        );
      } catch {
        notices = null;
      }
    }
    const { checkName, packageGame } = await import(
      pathToFileURL(path.join(kit, 'runtime-sdk/desktop/package.mjs')).href
    );
    const name = fileName(checkName, options.projectDir, receipt);
    // Made here and only here, so that a failed package removes this build's
    // folder and never one that another build made meanwhile.
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.mkdirSync(out, { mode: 0o700 });
    try {
      const record = packageGame({
        scene,
        host,
        out: path.join(out, name),
        name,
        notices,
        components: { dxc: env.EGRET_DESKTOP_DXC_DIR, angle: env.EGRET_DESKTOP_ANGLE_DIR },
        version: receipt.version,
        platform: pcPlatform()
      });
      const info = {
        ...receipt,
        ...evidence,
        format,
        file: name,
        platform: record.platform,
        executable: name + '/' + record.executable,
        hostSource,
        ...(hostRelease && { hostRelease }),
        ...(hostReleaseSkipped && { hostReleaseSkipped }),
        package: record,
        ...(iconSkipped && { iconSkipped }),
        ...(postSkipped && { postSkipped }),
        signature: 'unsigned'
      };
      fs.writeFileSync(path.join(out, 'wing-build.json'), JSON.stringify(info, null, 2) + '\n', { flag: 'wx' });
      return { ...info, out };
    } catch (error) {
      fs.rmSync(out, { recursive: true, force: true });
      throw error;
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
