// SPDX-License-Identifier: Apache-2.0
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { failure, wechatStatus, withWechatOutputs } from './weapp-official.mjs';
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
      douyin: [
        '/Applications/抖音开发者工具.app/Contents/MacOS/抖音开发者工具',
        '/Applications/抖音开发者工具.app/Contents/MacOS/bytedanceide',
        '/Applications/bytedanceide.app/Contents/MacOS/bytedanceide'
      ]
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
  function desktopFiles(root) {
    return [
      win.join(root, '@bytedminiprogram-ide', '抖音开发者工具.exe'),
      win.join(root, '抖音开发者工具', '抖音开发者工具.exe'),
      win.join(root, 'DouyinIDE', '抖音开发者工具.exe'),
      win.join(root, 'DouyinIDE', 'DouyinIDE.exe'),
      win.join(root, 'bytedanceide', '抖音开发者工具.exe'),
      win.join(root, 'bytedanceide', 'bytedanceide.exe')
    ];
  }
  const douyin = [];
  for (const root of roots) {
    wechat.push(win.join(root, 'Tencent', '微信web开发者工具', 'cli.bat'));
    douyin.push(...desktopFiles(root));
  }
  if (windowsDrive.test(process.env.LOCALAPPDATA)) {
    const programs = win.join(process.env.LOCALAPPDATA, 'Programs');
    wechat.push(win.join(programs, '微信web开发者工具', 'cli.bat'));
    douyin.unshift(...desktopFiles(programs));
  }
  return { wechat, douyin };
}

// Preview/upload use a disposable directory. A local project cannot become a
// trusted CLI just because delivery now validates a different output root.
function excludedRoots(workspace) {
  const home = process.env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing');
  const roots = new Set([workspace, path.join(home, 'projects')].filter(Boolean));
  try {
    const file = path.join(home, 'workspace.json');
    if (fs.existsSync(file)) {
      const config = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (config.userWorkspaceRoot) roots.add(config.userWorkspaceRoot);
      for (const project of config.externalProjects ?? []) if (project?.path) roots.add(project.path);
    }
    for (const folder of [...roots]) {
      if (typeof folder !== 'string') return null;
      if (fs.existsSync(folder)) roots.add(fs.realpathSync.native(folder));
    }
    return roots;
  } catch {
    // An unreadable configuration cannot establish that an installation is safe.
    return null;
  }
}
function installedTool(candidates, requested, workspace) {
  const denied = excludedRoots(workspace);
  if (!denied) return { installed: false, cliPath: null };
  const paths = process.platform === 'win32' ? win : path.posix;
  const cliPath =
    candidates.find(file => {
      if (
        requested &&
        (typeof requested !== 'string' || !paths.isAbsolute(requested) || paths.relative(file, requested) !== '')
      )
        return false;
      for (const blocked of denied) {
        const rel = paths.relative(blocked, file);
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

// Pinned SHA-256 of the Windows 4.5.7 installer's leaf certificate (Douyin Vision Co., Ltd.).
// https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/developer-instrument-update-and-download
// Certificate rotation requires review. A matching name or a successful process exit alone is insufficient.
const douyinSigner = '3DD247E28F08F7E7EC03E81840E277CF110F805267632F89D773B076FF6122D5';
const verifyDouyinImage = String.raw`
$ErrorActionPreference = 'Stop'
$env:PSModulePath = $PSHOME + '\Modules'
$s = Microsoft.PowerShell.Security\Get-AuthenticodeSignature -LiteralPath $env:WING_DOUYIN_IMAGE
if ($s.Status -ne 'Valid' -or !$s.SignerCertificate) { exit 1 }
$product = [Diagnostics.FileVersionInfo]::GetVersionInfo($env:WING_DOUYIN_IMAGE).ProductName
if ($product -notin @('抖音开发者工具','字节跳动开发者工具','DouyinIDE','bytedanceide')) { exit 2 }
[Console]::WriteLine([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($s.SignerCertificate.RawData)).Replace('-',''))
`;

function verifiedDouyinDesktop(requested, workspace) {
  const systemRoot = process.env.SystemRoot;
  if (process.platform !== 'win32' || !/^[a-z]:\\Windows$/i.test(systemRoot)) return null;
  const { cliPath: image } = installedTool(installations().douyin, requested, workspace);
  if (!image) return null;
  const system32 = win.join(systemRoot, 'System32');
  const env = { SystemRoot: systemRoot, WINDIR: systemRoot, PATH: system32 };
  try {
    const before = fs.lstatSync(image, { bigint: true });
    // Pass the candidate as data only. Never load profiles, project modules or commands from PATH.
    const check = childProcess.spawnSync(
      win.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', verifyDouyinImage],
      {
        cwd: system32,
        env: { ...env, WING_DOUYIN_IMAGE: image },
        shell: false,
        windowsHide: true,
        timeout: 5000,
        maxBuffer: 4096,
        encoding: 'utf8'
      }
    );
    if (check.error || check.status !== 0 || check.stdout.trim() !== douyinSigner) return null;
    if (!installedTool([image], image, workspace).installed) return null;
    const after = fs.lstatSync(image, { bigint: true });
    if (['dev', 'ino', 'size', 'ctimeNs', 'mtimeNs'].some(key => before[key] !== after[key])) return null;
    return { image, env };
  } catch {
    return null;
  }
}

// Passive discovery does not start the verifier or expose an executable to callers.
function douyinInstallation(candidates, requested, workspace) {
  const { installed } = installedTool(candidates, requested, workspace);
  return { installed, cliPath: null };
}

export function runDouyinDoctor() {
  const { installed } = douyinInstallation(installations().douyin);
  if (!installed) {
    return failure('CLI_NOT_FOUND', '未在受信位置检测到抖音开发者工具。安装后请在「小游戏」中手动导入工程目录。');
  }
  if (verifiedDouyinDesktop()) {
    return {
      ok: true,
      code: 'OPEN_AVAILABLE',
      message: '已验证抖音开发者工具签名和安装位置，可发起打开请求。未启动工具或检查登录状态。'
    };
  }
  return {
    ok: true,
    code: 'MANUAL_IMPORT',
    message: '检测到安装文件，未能验证抖音开发者工具身份。请在「小游戏」中手动导入工程目录。未检查登录状态。'
  };
}

// tt-minigame-ide-cli@2.1.2 (dist/cli.js, tmg open) percent-encodes the entire query once.
// Reject ambiguous fields before encoding and send one argument directly to the verified image.
function douyinProjectUri(dir, files) {
  if (!path.isAbsolute(dir) || /^[/\\]{2}|[&=%#?+\x00-\x1f\x7f]/.test(dir)) return null;
  if (!files.has('game.js') || !files.has('game.json') || !files.has('project.config.json')) return null;
  try {
    const config = JSON.parse(Buffer.from(files.get('project.config.json')).toString('utf8'));
    if (!config || typeof config !== 'object' || Array.isArray(config) || config.scripts) return null;
    return 'bytedanceide:?' + encodeURIComponent('path=' + dir + '&project-type=microgame');
  } catch {
    return null;
  }
}

// Signature verification can take a few seconds. Recheck the local entry points before dispatch.
function currentDouyinProject(dir, files) {
  try {
    if (!stat(dir)?.isDirectory() || fs.realpathSync.native(dir) !== dir || stat(path.join(dir, 'app.json')))
      return false;
    return ['game.js', 'game.json', 'project.config.json'].every(name => {
      const original = files.get(name);
      return regularFile(path.join(dir, name), original.byteLength).equals(original);
    });
  } catch {
    return false;
  }
}

function requestDouyinOpen({ image, env }, uri) {
  // The GUI needs its own user directories, never Wing's credentials or Electron/Node injection flags.
  for (const key of ['USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'ProgramFiles', 'TEMP', 'TMP']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return new Promise(resolve => {
    try {
      const child = childProcess.spawn(image, [uri], {
        cwd: win.dirname(image),
        env,
        shell: false,
        stdio: 'ignore',
        detached: true
      });
      child.once('error', () => resolve(false));
      child.once('close', () => resolve(false));
      child.once('spawn', () => {
        child.unref();
        // The IDE can hand off to an existing instance. Neither spawn nor exit confirms import.
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

export function detectMiniGameDevTools(customPaths = {}, workspace) {
  const candidates = installations();
  return {
    wechat: installedTool(candidates.wechat, customPaths.wechat, workspace),
    douyin: douyinInstallation(candidates.douyin, customPaths.douyin, workspace)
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
  const inventory = JSON.stringify({ projectId, platform, files: hashes });
  files.set(manifest, inventory);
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
  if (platform === 'wechat') rememberBuild(dir, hash(inventory));
  return dir;
}

// Pin the manifest from the verified ZIP in this process. A new hash supplied by the caller
// or read from the project itself would allow a file and its manifest to be changed together.
const freshBuilds = new Map();
const buildLifetime = 10 * 60 * 1000;

function rememberBuild(dir, proof) {
  const createdAt = Date.now();
  for (const [folder, record] of freshBuilds) {
    if (createdAt - record.createdAt > buildLifetime) freshBuilds.delete(folder);
  }
  freshBuilds.set(dir, { proof, createdAt });
}

function regularFile(file, limit) {
  const info = fs.lstatSync(file);
  if (!info.isFile() || info.nlink !== 1 || info.size > limit || fs.realpathSync.native(file) !== file) {
    throw new Error('Unsafe file');
  }
  return fs.readFileSync(file);
}

function validateBuild(dir, workspace, build) {
  try {
    const age = build && Date.now() - build.createdAt;
    if (!build || freshBuilds.get(dir) !== build || age < 0 || age > buildLifetime) throw new Error('Stale build');
    if (
      !path.isAbsolute(dir) ||
      dir !== path.resolve(dir) ||
      path.dirname(dir) !== workspace ||
      !fs.lstatSync(workspace).isDirectory() ||
      fs.realpathSync.native(workspace) !== workspace ||
      !fs.lstatSync(dir).isDirectory() ||
      fs.realpathSync.native(dir) !== dir
    )
      throw new Error('Invalid build root');
    const bytes = regularFile(path.join(dir, manifest), 4 * 1024 * 1024);
    if (hash(bytes) !== build.proof) throw new Error('Untrusted inventory');
    const { projectId, platform, files } = JSON.parse(bytes);
    if (
      platform !== 'wechat' ||
      !safeComponent(projectId) ||
      path.basename(dir) !== projectId + '-wechat-build' ||
      !files ||
      typeof files !== 'object' ||
      Array.isArray(files)
    )
      throw new Error('Invalid inventory');
    const names = Object.keys(files);
    checkNames(names);
    const pending = new Set(names);
    const folders = new Set();
    for (const name of names) {
      for (let parent = path.posix.dirname(name); parent !== '.'; parent = path.posix.dirname(parent)) {
        folders.add(parent);
      }
    }
    let config;
    function visit(folder, prefix) {
      for (const name of fs.readdirSync(folder)) {
        const rel = prefix + name;
        if (rel === manifest) continue;
        const file = path.join(folder, name);
        if (folders.has(rel)) {
          if (!fs.lstatSync(file).isDirectory() || fs.realpathSync.native(file) !== file)
            throw new Error('Unsafe folder');
          visit(file, rel + '/');
        } else {
          if (!pending.delete(rel)) throw new Error('Foreign file');
          const content = regularFile(file, 256 * 1024 * 1024);
          if (hash(content) !== files[rel]) throw new Error('Modified file');
          if (rel === 'project.config.json') config = JSON.parse(content);
        }
      }
    }
    visit(dir, '');
    if (pending.size || !files['game.js'] || !files['game.json'] || config?.compileType !== 'game') {
      throw new Error('Incomplete build');
    }
    if (typeof config.appid !== 'string' || !/^wx[0-9a-f]{16}$/i.test(config.appid)) {
      return failure('INVALID_APPID', '预览和上传需要有效的微信小游戏 AppID，请在 Wing 发布面板填写后重新生成工程。');
    }
    return null;
  } catch {
    return failure('INVALID_BUILD', '请在当前进程重新生成微信工程，并确认目录中没有外来文件、链接或本地修改。');
  }
}

const unsafeBatch = /["%&!^|<>\x00-\x1f\x7f]/;
const deadlines = { open: 6000, doctor: 15000, preview: 480000, upload: 180000 };

// A descendant can inherit both pipes and prevent 'close' even after the launcher exits.
function stopWechatCli(child, treeTool) {
  child.stdout?.destroy?.();
  child.stderr?.destroy?.();
  child.unref?.();
  if (child.exitCode != null || child.signalCode != null || child.killed) return;

  const { pid } = child;
  if (treeTool && Number.isSafeInteger(pid) && pid > 0 && pid <= 0xffffffff && pid !== process.pid) {
    try {
      // Complete one bounded attempt before disposing the private receipt directory.
      const result = childProcess.spawnSync(treeTool, ['/PID', String(pid), '/T', '/F'], {
        shell: false,
        windowsHide: true,
        stdio: 'ignore',
        timeout: 1500
      });
      if (!result.error && result.status === 0) return;
    } catch {
      // Fall back to the original process handle, never an image name or a second PID lookup.
    }
  }
  try {
    child.kill();
  } catch {
    // An exit racing cancellation is still unconfirmed.
  }
}

// Flags and verbs are constants. Only the option values may come from a caller.
// DevTools reads WECHAT_DEVTOOLS_CLI_TOKEN from its inherited environment. Never put it on argv.
function invokeWechat(cliPath, action, pairs = []) {
  const windows = process.platform === 'win32';
  const options = {
    cwd: (windows ? win : path.posix).dirname(cliPath),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    shell: false
  };
  const verb = action === 'doctor' ? 'islogin' : action;
  let bin = cliPath;
  let treeTool;
  let args = [verb, ...pairs.flat()];
  if (windows) {
    if (
      !windowsDrive.test(process.env.SystemRoot) ||
      unsafeBatch.test(cliPath) ||
      pairs.some(([, value]) => unsafeBatch.test(value) || value.endsWith('\\'))
    ) {
      return failure('UNSAFE_ARGUMENT', '路径或参数包含 Windows 批处理不安全字符。');
    }
    const line =
      '""' + cliPath + '" ' + verb + pairs.map(([flag, value]) => ' ' + flag + ' "' + value + '"').join('') + '"';
    if (line.length > 8000) return failure('UNSAFE_ARGUMENT', 'Windows 命令行过长。');
    const system32 = win.join(process.env.SystemRoot, 'System32');
    bin = win.join(system32, 'cmd.exe');
    // Only dedicated delivery commands own a tree. Opening the IDE may start a user session.
    if (action === 'preview' || action === 'upload') treeTool = win.join(system32, 'taskkill.exe');
    args = ['/d', '/v:off', '/s', '/c', line];
    options.windowsVerbatimArguments = true;
  }

  return new Promise(resolve => {
    const failed = failure('SPAWN_FAILED', '启动微信开发者工具 CLI 失败。');
    let child;
    try {
      child = childProcess.spawn(bin, args, options);
    } catch {
      resolve(failed);
      return;
    }
    const stdout = [];
    const stderr = [];
    let size = 0;
    let finished = false;
    function finish(result, stop = false) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (stop) stopWechatCli(child, treeTool);
      resolve(result);
    }
    const timer = setTimeout(() => {
      finish(failure('TIMEOUT', '微信开发者工具 CLI 响应超时，请在开发者工具中核实结果。'), true);
    }, deadlines[action]);
    function collect(target, bytes) {
      if (finished) return;
      size += bytes.length;
      if (size > 128 * 1024) return finish(failure('CLI_ERROR', '微信 CLI 输出异常，操作结果未确认。'), true);
      target.push(Buffer.from(bytes));
    }
    child.stdout?.on('data', bytes => collect(stdout, bytes));
    child.stderr?.on('data', bytes => collect(stderr, bytes));
    child.once('error', () => finish(failed));
    child.once('close', status => {
      if (!finished)
        finish(wechatStatus(action, status, Buffer.concat(stdout).toString(), Buffer.concat(stderr).toString()));
    });
  });
}

export async function runWechatDevTools(options = {}) {
  const { action, buildDir, workspace, customCliPath = '', version, description } = options ?? {};
  if (
    !['doctor', 'preview', 'upload'].includes(action) ||
    typeof customCliPath !== 'string' ||
    Object.hasOwn(options, 'token') ||
    (workspace !== undefined && (typeof workspace !== 'string' || !path.isAbsolute(workspace)))
  ) {
    return failure('INVALID_ARGUMENT', '微信开发者工具参数无效。');
  }
  if (
    action === 'upload' &&
    (typeof version !== 'string' ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,63}$/.test(version) ||
      typeof description !== 'string' ||
      !description.trim() ||
      description.trimStart().startsWith('-') ||
      description.length > 1024 ||
      /[\x00-\x1f\x7f]/.test(description) ||
      (process.platform === 'win32' && (unsafeBatch.test(description) || description.endsWith('\\'))))
  ) {
    return failure('INVALID_ARGUMENT', '请填写有效的上传版本和单行版本说明。');
  }
  try {
    const root = workspace ?? (typeof buildDir === 'string' ? path.dirname(buildDir) : undefined);
    const build = freshBuilds.get(buildDir);
    if (action !== 'doctor') {
      const invalid = validateBuild(buildDir, root, build);
      if (invalid) return invalid;
      if (process.platform === 'win32' && unsafeBatch.test(buildDir)) {
        return failure('UNSAFE_ARGUMENT', '工程路径包含 Windows 批处理不安全字符。');
      }
    }
    const locate = () => detectMiniGameDevTools({ wechat: customCliPath }, root).wechat.cliPath;
    const cli = locate();
    if (!cli) return failure('CLI_NOT_FOUND', '未找到受信的微信开发者工具 CLI。');
    const login = await invokeWechat(cli, 'doctor');
    if (action === 'doctor' || !login.ok) return login;
    return await withWechatOutputs(action, (qr, info) => {
      // The directory or installation may have changed while the IDE answered islogin.
      const invalid = validateBuild(buildDir, root, build);
      if (invalid) return invalid;
      if (locate() !== cli) return failure('CLI_NOT_FOUND', '微信开发者工具安装路径已变化。');
      const pairs = [['--project', buildDir]];
      if (action === 'preview') pairs.push(['--qr-format', 'image'], ['--qr-output', qr]);
      else pairs.push(['--version', version], ['--desc', description]);
      pairs.push(['--info-output', info]);
      return invokeWechat(cli, action, pairs);
    });
  } catch {
    return failure('CLI_ERROR', '无法安全执行微信开发者工具命令或清理临时文件，请核实操作结果。');
  }
}

export async function buildAndLaunchMiniGameDevTools({
  projectId,
  zipBuffer,
  outputBaseDir,
  platform = 'wechat',
  customCliPath = '',
  launch = platform === 'wechat'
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
  const sandboxReport = await verifyWeappBundleInJsvmSandbox(bytes, platform === 'douyin' ? { platform } : platform);
  const buildDir = sandboxReport.ok === true ? publish(base, projectId, platform, files) : null;
  const workspace = buildDir ? path.dirname(buildDir) : base;
  const detected = detectMiniGameDevTools({ [platform]: customCliPath }, workspace);
  const result = { ok: false, launched: false, buildDir, sandboxReport, detected };
  if (!buildDir) {
    return { ...result, message: '本地启动预检失败，未更新工程目录或启动开发者工具。请修复后重试。' };
  }

  if (platform === 'douyin') {
    // The IDE prefers app.json over game.json. A refresh preserves foreign files, so check the final directory.
    if (stat(path.join(buildDir, 'app.json'))) {
      return {
        ...result,
        code: 'PROJECT_TYPE_CONFLICT',
        message: '目录中存在 app.json，抖音开发者工具会识别为小程序。请保留原文件，改用独立的小游戏目录。'
      };
    }
    const manual = `请在抖音开发者工具的「小游戏」中手动导入目录 ${buildDir}。`;
    if (launch !== true) return { ...result, ok: true, code: 'MANUAL_IMPORT', message: `工程已生成。${manual}` };
    if (typeof customCliPath !== 'string' || (customCliPath && !detected.douyin.installed)) {
      return { ...result, code: 'CLI_NOT_FOUND', message: `指定路径不在受信安装位置。${manual}` };
    }
    const uri = douyinProjectUri(buildDir, files);
    const desktop = uri && detected.douyin.installed && verifiedDouyinDesktop(customCliPath, workspace);
    if (desktop && currentDouyinProject(buildDir, files) && (await requestDouyinOpen(desktop, uri))) {
      return {
        ...result,
        ok: true,
        launched: true,
        importConfirmed: false,
        code: 'OPEN_REQUESTED',
        message: `已发起打开请求，导入结果待确认。如未打开，${manual}`
      };
    }
    let reason = '未检测到受信的抖音开发者工具';
    if (!uri) reason = '工程路径或配置不适合自动打开';
    else if (desktop) reason = '未能发起打开请求';
    else if (detected.douyin.installed) reason = '未能验证抖音开发者工具身份';
    return { ...result, ok: true, code: 'MANUAL_IMPORT', message: `工程已生成，${reason}。${manual}` };
  }

  const label = '微信';
  const manual = `请在${label}开发者工具中手动导入目录 ${buildDir}。`;
  if (launch !== true) return { ...result, ok: true, message: `工程已生成，${manual}` };
  const { cliPath } = detected[platform];
  if (!cliPath) {
    const reason = customCliPath ? '指定路径不是受信的开发者工具安装位置' : `未检测到${label}开发者工具 CLI`;
    return { ...result, ok: !customCliPath, message: `${reason}，${manual}` };
  }
  result.cliPath = cliPath;
  try {
    const opened = await invokeWechat(cliPath, 'open', [['--project', buildDir]]);
    const { ok: launched, code } = opened;
    const reason = opened.message.replace(/。$/, '');
    if (launched) {
      return { ...result, ok: true, launched, message: `${label}开发者工具 CLI 已接受打开工程的请求：${buildDir}` };
    }
    if (code === 'INVALID_APPID') return { ...result, message: `${reason}。` };
    return { ...result, message: `${reason}。${manual}` };
  } catch {
    return { ...result, message: `调用微信开发者工具 CLI 失败。${manual}` };
  }
}
