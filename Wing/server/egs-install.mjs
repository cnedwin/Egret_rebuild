// SPDX-License-Identifier: Apache-2.0
// The installer runs on the workbench host, never in a project or in a game iframe.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFileDurable } from './durable-file.mjs';
import { checkIntegrity, compareVersions, extractPackage, isRelease } from './engine-versions.mjs';

const registry = 'https://registry.npmjs.org/@egret';
const windows = process.platform === 'win32';
const executable = windows ? 'egs.exe' : 'egs';
const checkout = fileURLToPath(new URL('../../GameServer/', import.meta.url));
const current = '0.6.0';
const knownIntegrity =
  'sha512-0G/nocVih37X3ZiCm/O4ulJx880baweurzarFI1VGjXVh4sudEoPwRE7rGOBiKS6NwcvBYzPzUKezHeauOAIig==';

export function compatible(version) {
  return isRelease(version) && version.startsWith('0.6.');
}

export function hostEnvironment(env) {
  const result = {};
  for (const key of ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR']) if (env[key]) result[key] = env[key];
  // The desktop installer carries Node even on a PC without any developer tools.
  result.PATH = path.dirname(process.execPath) + path.delimiter + (result.PATH || env.Path || '');
  return result;
}

async function readBytes(url, limit, ms, signal) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(ms)]) });
  if (!response.ok || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error('EGS 下载失败，请检查网络后重试');
  }
  const parts = [];
  let size = 0;
  for await (const part of response.body) {
    if ((size += part.length) > limit) throw new Error('EGS 下载超过大小限制');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

export async function latestHost(signal) {
  const published = JSON.parse(await readBytes(registry + '%2fegs/latest', 256 * 1024, 9000, signal));
  if (
    published.name !== '@egret/egs' ||
    !isRelease(published.version) ||
    !/^sha512-[A-Za-z0-9+/]{86}==$/.test(published.dist?.integrity ?? '') ||
    (published.version === current && published.dist.integrity !== knownIntegrity)
  )
    throw new Error('无法确认 EGS 正式版本');
  return { version: published.version, integrity: published.dist.integrity };
}

function run(command, args, options, message) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let text = '';
    child.stdout.setEncoding('utf8').on('data', chunk => {
      if (text.length < 512) text += chunk;
    });
    child.on('error', () => reject(new Error(message)));
    child.on('close', code => (code === 0 ? resolve(text.trim()) : reject(new Error(message))));
  });
}

async function identify(binary, signal, env) {
  const message = 'EGS 无法启动，请检查本机程序和版本。';
  const text = await run(binary, ['--version'], { env: hostEnvironment(env), timeout: 6000, signal }, message);
  const version = /^egret-game-server (\d+\.\d+\.\d+)$/.exec(text)?.[1];
  if (!isRelease(version)) throw new Error(message);
  return version;
}

function cachedBinary(env, commit) {
  const custom = windows ? env.LOCALAPPDATA : env.XDG_CACHE_HOME;
  const cache =
    custom && path.isAbsolute(custom)
      ? custom
      : path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Caches' : '.cache');
  return path.join(cache, 'egret', 'game-server', process.platform + '-' + process.arch, commit, executable);
}

/** Install in a fresh directory and expose it only once its locked host actually runs. */
export async function resolveHost({ root, env, update, signal, report, lookup = latestHost, staging = false }) {
  if (env.EGS_BIN) {
    if (!path.isAbsolute(env.EGS_BIN)) throw new Error('EGS_BIN 必须为本机绝对路径');
    const version = await identify(env.EGS_BIN, signal, env);
    const project = env.EGS_PROJECT || checkout;
    if (!path.isAbsolute(project) || !fs.existsSync(path.join(project, 'game.json')))
      throw new Error('请设置 EGS_PROJECT 指向与 EGS_BIN 匹配的可信工程目录');
    if (!compatible(version)) throw new Error('指定的 EGS ' + version + ' 与此 Wing 不匹配，请使用 0.6.x');
    return { binary: env.EGS_BIN, project, version, source: 'custom' };
  }
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const installed = fs.readdirSync(root).filter(compatible).sort(compareVersions).reverse();
  for (const version of installed) {
    if (update && compareVersions(update.version, version) > 0) break;
    const dir = path.join(root, version);
    const binary = path.join(dir, executable);
    const project = path.join(dir, 'package/source/GameServer');
    if (
      fs.existsSync(binary) &&
      fs.existsSync(path.join(project, 'game.json')) &&
      (await identify(binary, signal, env)) === version
    )
      return { binary, project, version, source: 'managed' };
  }
  report('downloading');
  if (!staging && env.EGRET_WING_BASE_DIR && !update) {
    const bundled = path.join(env.EGRET_WING_BASE_DIR, 'runtime', 'egs', current);
    const binary = path.join(bundled, executable);
    const project = path.join(bundled, 'package/source/GameServer');
    if (
      fs.existsSync(binary) &&
      fs.existsSync(path.join(project, 'game.json')) &&
      (await identify(binary, signal, env)) === current
    )
      return { binary, project, version: current, source: 'managed' };
  }
  const release = update || (await lookup(signal));
  const { version, integrity } = compatible(release.version)
    ? release
    : { version: current, integrity: knownIntegrity };
  if (!compatible(version)) throw new Error('暂不支持此 EGS 版本');
  const bytes =
    staging && env.WING_EGS_ARCHIVE
      ? fs.readFileSync(env.WING_EGS_ARCHIVE)
      : await readBytes(registry + '/egs/-/egs-' + version + '.tgz', 24 * 1024 * 1024, 90000, signal);
  checkIntegrity(bytes, integrity, '@egret/egs');
  const dest = path.join(root, version);
  const temp = fs.mkdtempSync(path.join(root, '.install-'));
  try {
    const pkg = path.join(temp, 'package');
    extractPackage(bytes, pkg, 'EGS');
    const meta = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'));
    if (meta.name !== '@egret/egs' || meta.version !== version || !/^[a-f0-9]{40}$/.test(meta.sourceCommit))
      throw new Error('EGS 归档身份不匹配');
    const project = path.join(pkg, 'source/GameServer');
    const binary = path.join(temp, executable);
    const previous = cachedBinary(env, meta.sourceCommit);
    if (!staging && fs.existsSync(previous)) fs.copyFileSync(previous, binary);
    else {
      report('building');
      // No npm install hooks. Build the exact Cargo.lock outside the game and isolate it from parent workspaces.
      const build = path.join(temp, 'build');
      fs.mkdirSync(build);
      writeFileDurable(path.join(build, 'Cargo.toml'), '[workspace]\nmembers=["GameServer"]\nresolver="3"\n');
      fs.cpSync(project, path.join(build, 'GameServer'), { recursive: true });
      fs.copyFileSync(path.join(project, 'Cargo.lock'), path.join(build, 'Cargo.lock'));
      const buildEnv = hostEnvironment(env);
      for (const name of [
        'HOME',
        'USERPROFILE',
        'LOCALAPPDATA',
        'APPDATA',
        'CARGO_HOME',
        'RUSTUP_HOME',
        'RUSTUP_TOOLCHAIN',
        'LIB',
        'LIBPATH',
        'INCLUDE',
        'ProgramFiles',
        'ProgramFiles(x86)',
        'COMSPEC',
        'PATHEXT'
      ])
        if (env[name]) buildEnv[name] = env[name];
      await run(
        windows ? 'cargo.exe' : 'cargo',
        ['build', '--release', '--locked', '--bin', 'egs', '--target-dir', 'target'],
        { cwd: build, env: buildEnv, timeout: 900000, signal },
        '首次安装需要 Rust 1.100、Cargo、系统链接器和依赖访问权限。请检查工具链后重试。'
      );
      fs.copyFileSync(path.join(build, 'target/release', executable), binary);
      fs.rmSync(build, { recursive: true, force: true });
    }
    if ((await identify(binary, signal, env)) !== version) throw new Error('EGS 程序与下载版本不一致');
    signal.throwIfAborted();
    fs.renameSync(temp, dest);
    return {
      binary: path.join(dest, executable),
      project: path.join(dest, 'package/source/GameServer'),
      version,
      source: 'managed'
    };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

/** Build from the pinned public package, not a developer's editable game or cached executable. */
export async function stageBundledEgs(runtimeDir) {
  // Windows environment keys are case-insensitive until copied into a plain object.
  const env = { ...process.env, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot };
  delete env.EGS_BIN;
  return resolveHost({
    root: path.join(runtimeDir, 'egs'),
    env,
    staging: true,
    signal: AbortSignal.timeout(950000),
    report() {},
    lookup: async () => ({ version: current, integrity: knownIntegrity })
  });
}
