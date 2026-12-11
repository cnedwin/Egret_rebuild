// SPDX-License-Identifier: Apache-2.0
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readZip } from './motionforge/lib/zip.mjs';
import { verifyWeappBundleInJsvmSandbox } from './weapp-adapter.mjs';

const manifest = '.wing-weapp-build.json';
const win = path.win32;
const windowsDrive = /^[a-z]:[\\/]/i;

// A request may select an installation, never supply a command or a search directory.
function installations() {
  if (process.platform === 'darwin') {
    return {
      wechat: ['/Applications/wechatwebdevtools.app/Contents/MacOS/cli'],
      douyin: ['/Applications/bytedanceide.app/Contents/MacOS/bytedanceide']
    };
  }
  if (process.platform !== 'win32') return { wechat: [], douyin: [] };

  const roots = new Set(
    [
      process.env['ProgramFiles(x86)'],
      process.env.ProgramFiles,
      process.env.ProgramW6432,
      'C:\\Program Files (x86)',
      'C:\\Program Files',
      'D:\\Program Files (x86)',
      'D:\\Program Files'
    ].filter(root => windowsDrive.test(root))
  );
  const wechat = [];
  const douyin = [];
  for (const root of roots) {
    wechat.push(win.join(root, 'Tencent', '微信web开发者工具', 'cli.bat'));
    douyin.push(win.join(root, 'bytedanceide', 'bytedanceide.exe'));
  }
  if (windowsDrive.test(process.env.LOCALAPPDATA)) {
    const programs = win.join(process.env.LOCALAPPDATA, 'Programs');
    wechat.push(win.join(programs, '微信web开发者工具', 'cli.bat'));
    douyin.unshift(win.join(programs, 'bytedanceide', 'bytedanceide.exe'));
  }
  return { wechat, douyin };
}

function installedTool(candidates, requested, workspace) {
  const paths = process.platform === 'win32' ? win : path.posix;
  const cliPath =
    candidates.find(file => {
      if (
        requested &&
        (typeof requested !== 'string' || !paths.isAbsolute(requested) || paths.relative(file, requested) !== '')
      )
        return false;
      if (workspace) {
        const rel = paths.relative(workspace, file);
        if (!paths.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + paths.sep)) return false;
      }
      try {
        const stat = fs.lstatSync(file, { throwIfNoEntry: false });
        return stat?.isFile() && stat.nlink === 1 && paths.relative(file, fs.realpathSync.native(file)) === '';
      } catch {
        return false;
      }
    }) || null;
  return { installed: Boolean(cliPath), cliPath };
}

export function detectMiniGameDevTools(customPaths = {}, workspace) {
  const candidates = installations();
  return {
    wechat: installedTool(candidates.wechat, customPaths.wechat, workspace),
    douyin: installedTool(candidates.douyin, customPaths.douyin, workspace)
  };
}

function safeComponent(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    !/[<>:"/\\|?*\x00-\x1f\x7f]|[ .]$/.test(name) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)
  );
}

// Check both the incoming ZIP and the previous manifest. Neither can claim local IDE settings.
function checkNames(names) {
  const seen = new Map();
  for (const name of names) {
    const parts = name.split('/');
    const root = parts[0].toLowerCase();
    if (
      !parts.every(safeComponent) ||
      root === manifest ||
      root === 'project.private.config.json' ||
      root === 'wing.project.json'
    )
      throw new Error(`不安全的小游戏文件路径：${name}`);
    let prefix = '';
    for (const part of parts) {
      prefix = prefix ? `${prefix}/${part}` : part;
      const key = prefix.normalize('NFC').toLowerCase();
      const identity = prefix === name ? prefix : prefix + '/';
      if (seen.has(key) && seen.get(key) !== identity) throw new Error(`小游戏文件路径冲突：${name}`);
      seen.set(key, identity);
    }
  }
}

function stat(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false });
}

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function previousFiles(dir, projectId, platform) {
  const marker = path.join(dir, manifest);
  const info = stat(marker);
  if (info?.isFile() && info.nlink === 1 && info.size <= 4 * 1024 * 1024) {
    const record = JSON.parse(fs.readFileSync(marker, 'utf8'));
    if (
      record?.projectId === projectId &&
      record.platform === platform &&
      record.files &&
      typeof record.files === 'object' &&
      !Array.isArray(record.files)
    ) {
      return new Map(Object.entries(record.files));
    }
  }
  throw new Error(`目录已存在且无法确认由 Wing 生成，请先将该目录移走：${dir}`);
}

// Never follow a junction in an existing build. A new ZIP cannot overwrite a file added locally.
function inspectTarget(dir, name, previous, files) {
  const parts = name.split('/');
  let current = dir;
  for (const part of parts.slice(0, -1)) {
    current = path.join(current, part);
    const folder = stat(current);
    if (folder && !folder.isDirectory()) throw new Error(`不安全的小游戏目录：${current}`);
  }
  const file = path.join(dir, name);
  const info = stat(file);
  if (!info) return false;
  // DevTools may rewrite the public project config on import. Wing regenerates it, never the private one.
  const config = name === 'project.config.json' && files.has(name);
  if (
    !info.isFile() ||
    info.nlink !== 1 ||
    !previous.has(name) ||
    (!config && hash(fs.readFileSync(file)) !== previous.get(name))
  ) {
    throw new Error(`请先移走或备份本地修改的文件：${file}`);
  }
  return true;
}

// Only replace files from our own inventory. Keep the import path stable and leave all other files in place.
function publish(base, projectId, platform, files) {
  fs.mkdirSync(base, { recursive: true });
  if (!fs.lstatSync(base).isDirectory()) throw new Error('小游戏工作区不能是链接');
  const root = fs.realpathSync.native(base);
  const dir = path.join(root, `${projectId}-${platform}-build`);
  const existing = stat(dir);
  if (existing && !existing.isDirectory()) throw new Error(`不安全的小游戏输出目录：${dir}`);
  const previous = existing ? previousFiles(dir, projectId, platform) : new Map();
  const names = new Set([...previous.keys(), ...files.keys()]);
  checkNames(names);
  const old = [...names].filter(name => inspectTarget(dir, name, previous, files));
  if (existing) old.push(manifest);

  const hashes = Object.fromEntries([...files].map(([name, bytes]) => [name, hash(bytes)]));
  files.set(manifest, JSON.stringify({ projectId, platform, files: hashes }));
  const staging = fs.mkdtempSync(path.join(root, '.wing-weapp-'));
  const next = path.join(staging, 'next');
  const saved = new Map();
  const written = [];
  try {
    for (const [name, bytes] of files) {
      const file = path.join(next, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes, { flag: 'wx' });
    }
    if (!existing) {
      fs.renameSync(next, dir);
    } else {
      for (const name of old) {
        const target = path.join(dir, name);
        const backup = path.join(staging, `old-${saved.size}`);
        fs.renameSync(target, backup);
        saved.set(target, backup);
      }
      for (const name of files.keys()) {
        const target = path.join(dir, name);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.renameSync(path.join(next, name), target);
        written.push(target);
      }
    }
  } catch (error) {
    // If restoration itself fails, keep the backups for recovery.
    for (const file of written) fs.unlinkSync(file);
    for (const [target, backup] of saved) fs.renameSync(backup, target);
    fs.rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  fs.rmSync(staging, { recursive: true, force: true });
  for (const name of old) {
    if (files.has(name)) continue;
    // Non-recursive removal stops at the first directory still used by the project or the IDE.
    for (let parent = path.dirname(path.join(dir, name)); parent !== dir; parent = path.dirname(parent)) {
      try {
        fs.rmdirSync(parent);
      } catch {
        break;
      }
    }
  }
  return dir;
}

function launchTool(platform, cliPath, buildDir) {
  const windows = process.platform === 'win32';
  const options = { cwd: (windows ? win : path.posix).dirname(cliPath), windowsHide: true, shell: false };
  let bin = cliPath;
  let args = platform === 'wechat' ? ['open', '--project', buildDir] : [buildDir];
  if (windows && platform === 'wechat') {
    // cmd /s strips the outer quotes. Keep each inner path quoted, including spaces and "(x86)".
    if (!windowsDrive.test(process.env.SystemRoot) || /["%&!^|<>\x00-\x1f]/.test(cliPath + buildDir)) {
      return { launched: false, reason: '无法安全地通过 Windows 批处理打开此路径' };
    }
    bin = win.join(process.env.SystemRoot, 'System32', 'cmd.exe');
    args = ['/d', '/v:off', '/s', '/c', `""${cliPath}" open --project "${buildDir}""`];
    options.windowsVerbatimArguments = true;
  }

  return new Promise(resolve => {
    const child = childProcess.spawn(bin, args, options);
    let output = '';
    function collect(bytes) {
      output = (output + bytes.toString()).slice(-4096);
    }
    child.stdout?.on('data', collect);
    child.stderr?.on('data', collect);
    const timer = setTimeout(() => {
      resolve({ launched: false, reason: 'CLI 响应超时，未能确认启动' });
      try {
        child.kill();
      } catch {
        // A child that exited during cancellation is still an unconfirmed launch.
      }
    }, 6000);
    child.once('error', error => {
      clearTimeout(timer);
      resolve({ launched: false, reason: `CLI 启动失败（${error.message}）` });
    });
    child.once('close', code => {
      clearTimeout(timer);
      const hint =
        platform === 'wechat' && /service port|端口/i.test(output)
          ? '，请在微信开发者工具「设置 → 安全设置」中开启服务端口'
          : '';
      resolve({ launched: code === 0, reason: `CLI 返回码 ${code}${hint}` });
    });
  });
}

export async function buildAndLaunchMiniGameDevTools({
  projectId,
  zipBuffer,
  outputBaseDir,
  platform = 'wechat',
  customCliPath = '',
  launch = true
}) {
  if (!safeComponent(projectId) || !['wechat', 'douyin'].includes(platform)) {
    throw new Error('无效的小游戏工程标识或平台');
  }
  if (typeof outputBaseDir !== 'string' || !outputBaseDir.trim()) throw new Error('缺少小游戏输出目录');
  const base = path.resolve(outputBaseDir);
  const bytes = new Uint8Array(zipBuffer);
  const files = readZip(bytes);
  checkNames(files.keys());
  // The adapter re-exports these functions. Read its live binding only after both modules have initialized.
  const sandboxReport = await verifyWeappBundleInJsvmSandbox(bytes, platform);
  const buildDir = sandboxReport.ok === true ? publish(base, projectId, platform, files) : null;
  const workspace = buildDir ? path.dirname(buildDir) : base;
  const detected = detectMiniGameDevTools({ [platform]: customCliPath }, workspace);
  const result = { ok: false, launched: false, buildDir, sandboxReport, detected };
  if (!buildDir) {
    return { ...result, message: '本地启动预检失败，未更新工程目录或启动开发者工具。请修复后重试。' };
  }

  const label = platform === 'wechat' ? '微信' : '抖音';
  const manual = `请在${label}开发者工具中手动导入目录 ${buildDir}。`;
  if (launch !== true) return { ...result, ok: true, message: `工程已生成，${manual}` };
  const { cliPath } = detected[platform];
  if (!cliPath) {
    const reason = customCliPath ? '指定路径不是受信的开发者工具安装位置' : `未检测到${label}开发者工具 CLI`;
    return { ...result, ok: !customCliPath, message: `${reason}，${manual}` };
  }
  result.cliPath = cliPath;
  try {
    const { launched, reason } = await launchTool(platform, cliPath, buildDir);
    if (launched) {
      return { ...result, ok: true, launched, message: `${label}开发者工具 CLI 已接受打开工程的请求：${buildDir}` };
    }
    return { ...result, message: `${reason}。${manual}` };
  } catch (error) {
    return { ...result, message: `调用 CLI 失败（${error.message}）。${manual}` };
  }
}
