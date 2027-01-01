// SPDX-License-Identifier: Apache-2.0
import { withFrozenProject } from './workspace/freeze.mjs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { releaseProject, mobileRuntime, nativeEngine, resolveKit, syncNative } from './rsdk-project.mjs';
import { buildRsdk, rsdkTools } from './rsdk-build.mjs';
import { androidTools, buildAndroid } from './mobile/android.mjs';
import { publishIosEvidence } from './mobile/ios-evidence.mjs';
import { assetSummary } from './mobile/ios-asset-packs.mjs';
import { iosTools, missingIosProfile, buildIos } from './mobile/ios.mjs';
import { harmonyosTools, buildHarmonyos } from './mobile/harmonyos.mjs';
import { buildPc, pcDoctor } from './pc-build.mjs';

const platforms = new Map([
  ['android', { formats: ['apk', 'release-apk', 'aab'], probe: androidTools, build: buildAndroid }],
  ['ios', { formats: ['simulator', 'ipa'], probe: iosTools, build: buildIos }],
  ['harmonyos', { formats: ['hap', 'signed-hap'], probe: harmonyosTools, build: buildHarmonyos }]
]);

const androidKeys = [
  'EGRET_ANDROID_KEYSTORE',
  'EGRET_ANDROID_KEY_ALIAS',
  'EGRET_ANDROID_STORE_PASSWORD',
  'EGRET_ANDROID_KEY_PASSWORD'
];
const signing = new Map([
  ['aab', androidKeys],
  ['release-apk', androidKeys],
  ['ipa', ['APPLE_TEAM_ID']],
  ['archive', ['APPLE_TEAM_ID']],
  ['app-store', ['APPLE_TEAM_ID']],
  [
    'signed-hap',
    [
      'WING_HARMONY_SIGN_DIR',
      'WING_HARMONY_SIGN_NAME',
      'WING_HARMONY_SIGN_MODE',
      'WING_HARMONY_KEY_ALIAS',
      'WING_HARMONY_KEY_PASSWORD',
      'WING_HARMONY_STORE_PASSWORD'
    ]
  ]
]);
// App Store Connect credentials belong to the separate upload command only.
const keys = new Set([...signing.values()].flat());
const reserved = key => keys.has(key.toUpperCase()) || /^EGRET_ASC_/i.test(key);
export function buildEnvironment(env, format) {
  const keep = signing.get(format) || [];
  const filtered = { ...env };
  for (const key of Object.keys(filtered)) if (reserved(key) && !keep.includes(key.toUpperCase())) delete filtered[key];
  return filtered;
}
export function reserveSigningEnvironment() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (reserved(key)) delete process.env[key];
  return env;
}

// Only the desktop status route supplies local paths. Never resolve a bare command in the game directory.
function installedCli(base) {
  const entry = path.join(base, 'bin', 'egret-wing.mjs');
  const win = process.platform === 'win32';
  if (!path.isAbsolute(base) || !fs.existsSync(path.join(base, 'server', 'mobile-cli.mjs')) || !fs.existsSync(entry))
    return;
  const files = [process.execPath, entry];
  if (files.some(file => /[\r\n]/.test(file) || (win && /[\u2018-\u201f]/.test(file)))) return;
  const args = files.map(file => "'" + file.replaceAll("'", win ? "''" : "'\\''") + "'").join(' ');
  return { shell: win ? 'PowerShell' : '终端', prefix: (win ? '& ' : '') + args };
}

// The installed CLI runs its own engine and kit resolver even after a desktop update.
// Never redirect a signing command into an update slot or fall back to a bare command.
function matchesDesktop(base) {
  if (!path.isAbsolute(base)) return false;
  if (path.resolve(base) === root) return true;
  try {
    const version = dir => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
    const current = version(root);
    return typeof current === 'string' && current.length > 0 && current === version(base);
  } catch {
    return false;
  }
}

export function desktopMobile(options) {
  const base = process.env.EGRET_WING_BASE_DIR || root;
  const cli = installedCli(base);
  const sameVersion = matchesDesktop(base);
  let last;
  const { env, homeDir } = options;
  return {
    get busy() {
      return last?.state === 'running';
    },
    status(project, target, format, runtime = 'native', engineVersion) {
      return {
        ...mobileDoctor(target, format, env, runtime, engineVersion),
        ...(target === 'pc' || (sameVersion && cli)
          ? { cli }
          : {
              cliIssue: sameVersion
                ? '无法使用安装目录中的命令行。请在本页选择「本机构建」，或完整安装当前版本的 Wing。'
                : '安装目录中的命令行可能使用不同的引擎。请在本页选择「本机构建」，或完整安装当前版本的 Wing 后再复制命令。'
            }),
        job:
          last?.project === project && last.target === target && last.format === format && last.runtime === runtime
            ? last
            : undefined,
        busy: last?.state === 'running'
      };
    },
    start(project, input, target, format, runtime = 'native', onResult) {
      if (last?.state === 'running') throw new Error('正在执行另一项移动端构建');
      const engineVersion = runtime === 'native' && target !== 'pc' ? nativeEngine(input) : undefined;
      const { missing } = mobileDoctor(target, format, env, runtime, engineVersion);
      if (missing.length) throw new Error(missing.join(' '));
      const folder = path.join(homeDir, 'packages');
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
      const out = path.join(folder, target + '-' + Date.now());
      const job = (last = { project, target, format, runtime, state: 'running' });
      const onStage = stage => (job.stage = stage);
      buildMobile(input, { target, format, runtime, out, env, confirm: confirmMobile, onStage }).then(
        result => {
          Object.assign(job, { state: 'complete', result });
          try {
            onResult?.(true);
          } catch {}
        },
        error => {
          Object.assign(job, { state: 'failed', error: error.message, diagnostics: error.diagnostics });
          try {
            onResult?.(false);
          } catch {}
        }
      );
      return job;
    }
  };
}

const root = path.resolve(import.meta.dirname, '..');
const installed = path.join(process.env.EGRET_WING_BASE_DIR || root, 'runtime', 'wing-mobile-v1.exe');
function compiler(env) {
  if (process.platform === 'win32' && fs.existsSync(installed)) return { worker: installed };
  const exe = process.platform === 'win32' ? 'rustc.exe' : 'rustc';
  for (const dir of [...(env.PATH || env.Path || '').split(path.delimiter), path.join(os.homedir(), '.cargo', 'bin')]) {
    if (!path.isAbsolute(dir)) continue;
    const rustc = path.join(dir, exe);
    try {
      fs.accessSync(rustc, fs.constants.X_OK);
      if (fs.statSync(rustc).isFile()) return { rustc };
    } catch {}
  }
  return {};
}
function backend(target, format, runtime) {
  if (mobileRuntime(runtime) === 'native' && target === 'ios' && ['archive', 'app-store'].includes(format))
    return platforms.get(target);
  const platform = platforms.get(target);
  if (!platform || (format !== undefined && !platform.formats.includes(format)))
    throw new Error('请选择对应平台支持的格式');
  return platform;
}
export function mobileDoctor(target, format, env = process.env, runtime = 'native', engineVersion) {
  // The PC package is built with the desktop host's own tools, not the mobile ones.
  if (target === 'pc') return pcDoctor(format, env);
  if (typeof format !== 'string') throw new Error('请指定构建格式');
  const { probe } = backend(target, format, runtime);
  const { worker, rustc } = compiler(env);
  const { missing } = runtime === 'native' ? rsdkTools(target, format, env, engineVersion) : probe({ format, env });
  if (!worker && !rustc)
    missing.push(
      process.platform === 'win32'
        ? '请完整安装 Wing 1.0.6 或更高版本以获取构建助手，或安装 Rust 并将 rustc 加入 PATH。仅热更新不会安装构建助手。'
        : '请安装 Rust 工具链，确保可从 PATH 运行 rustc。'
    );
  const status = { target, format, runtime, ready: missing.length === 0, missing };
  if (format === 'app-store') {
    status.diagnostics = {
      status: status.ready ? 'pass' : 'blocked',
      issues: missing.map(message => ({ code: 'tools', message })),
      scope: '仅检查本机构建环境。导出时验证开发与发行签名，不会上传或提交 Apple 验证。'
    };
  }
  return status;
}

function launch(exe, args, cwd, env) {
  return new Promise((resolve, reject) => {
    const proc = spawn(exe, args, { cwd, env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, shell: false });
    let output = Buffer.alloc(0);
    proc.stdout.on('data', chunk => {
      output = Buffer.concat([output, chunk]).subarray(-262144);
    });
    const fail = () => reject(new Error('构建工具未能完成，请检查本机开发环境'));
    proc.on('error', fail);
    proc.on('close', code => (code === 0 ? resolve(output.toString('utf8')) : fail()));
  });
}

function writeNew(dir, entries) {
  fs.mkdirSync(dir, { mode: 0o700 });
  try {
    for (const [name, bytes] of Object.entries(entries)) {
      if (name.includes('\\') || name.includes(':') || name.split('/').some(p => !p || p === '.' || p === '..'))
        throw new Error('无效工程路径');
      const file = path.join(dir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes, { flag: 'wx' });
    }
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
}
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function ownedFile(base, relative) {
  let file = base;
  for (const part of relative.split('/')) {
    file = path.join(file, part);
    if (fs.lstatSync(file).isSymbolicLink()) throw new Error('同步不接受符号链接');
  }
  if (!fs.statSync(file).isFile()) throw new Error('请先导出移动工程');
  return file;
}

// Only two generated files are replaceable. An IDE's project, native edits and signing settings stay untouched.
function syncGame(dir, { receipt, entries }) {
  const base = fs.realpathSync(dir);
  const manifest = ownedFile(base, 'wing-mobile.json');
  const page = ownedFile(base, receipt.page);
  const old = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  for (const key of [
    'schema',
    'target',
    'page',
    'appId',
    'version',
    'versionCode',
    'orientation',
    'name',
    'icon',
    'iconSha256'
  ])
    if (old[key] !== receipt[key]) throw new Error('应用配置已改变，请导出到新目录并检查原生工程差异');
  const actual = hash(fs.readFileSync(page));
  if (actual !== old.sha256 && actual !== receipt.sha256) throw new Error('目标游戏页面已有手工修改，已保留原文件');
  if (actual === receipt.sha256 && old.sha256 === actual) return false;
  const stage = fs.mkdtempSync(path.join(base, '.wing-sync-'));
  try {
    const next = path.join(stage, 'page'),
      meta = path.join(stage, 'manifest');
    fs.writeFileSync(next, entries[receipt.page]);
    fs.writeFileSync(meta, entries['wing-mobile.json']);
    fs.renameSync(next, page);
    fs.renameSync(meta, manifest);
    return true;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

export async function exportMobile(options, settings) {
  if (settings.target === 'pc') throw new Error('PC 版只能本机构建，生成可直接运行的文件夹。');
  return withFrozenProject(
    options,
    async (stable, evidence) => ({
      ...(await exportFrozen(stable, settings)),
      ...evidence
    }),
    settings.signal
  );
}

async function exportFrozen(options, { action, target, out, runtime = 'native', env = process.env }) {
  backend(target);
  const game = await releaseProject(options, target, runtime, env);
  if (action === 'export') writeNew(out, game.entries);
  else if (action === 'sync')
    return {
      ...game.receipt,
      out,
      changed: runtime === 'native' ? syncNative(out, game, writeNew) : syncGame(out, game)
    };
  else throw new Error('不支持的工程命令');
  return { ...game.receipt, out };
}

export async function buildMobile(options, settings) {
  if (settings.target === 'pc')
    return buildPc(options, { ...settings, env: buildEnvironment(settings.env || process.env) });
  return withFrozenProject(options, (stable, evidence) => buildFrozen(stable, evidence, settings), settings.signal);
}

async function buildFrozen(
  options,
  evidenceInput,
  { target, format, out, env = process.env, confirm, runtime = 'native' }
) {
  const { build } = backend(target, format, runtime);
  if (!format) throw new Error('请选择构建格式');
  const engineVersion = runtime === 'native' ? nativeEngine(options) : undefined;
  if (runtime === 'native' && !env.EGRET_RSDK_ROOT) {
    // Use the same kit for the preflight, the Wing adapter copy and the native packager.
    const { root } = resolveKit(target, env, { engineVersion });
    if (root) env = { ...env, EGRET_RSDK_ROOT: root };
  }
  const { missing, diagnostics } = mobileDoctor(target, format, env, runtime, engineVersion);
  if (missing.length) throw Object.assign(new Error(missing.join(' ')), { diagnostics });
  if (fs.existsSync(out)) throw new Error('输出目录已存在，请指定新目录');
  const { entries, receipt, directDir } = await releaseProject(options, target, runtime, env);
  // A store takes no example identifier. An IPA for the devices of the developer has the one of a local profile.
  if (
    ['release-apk', 'aab', 'archive', 'app-store', 'signed-hap'].includes(format) &&
    receipt.appId.startsWith('org.example.')
  )
    throw new Error('请先在上架信息中保存正式应用标识');
  const unsigned = target === 'ios' && format === 'ipa' && missingIosProfile({ appId: receipt.appId, env });
  if (unsigned) throw new Error(unsigned);
  if (confirm) await confirm(receipt, format, target === 'ios' && runtime === 'native' && assetSummary(entries));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-build-'));
  const cwd = path.join(temp, 'game');
  try {
    writeNew(cwd, entries);
    const clean = buildEnvironment(env);
    const scoped = buildEnvironment(env, format);
    const tools = compiler(clean);
    const worker = tools.worker || path.join(temp, process.platform === 'win32' ? 'wing-mobile.exe' : 'wing-mobile');
    if (!tools.worker)
      await launch(
        tools.rustc,
        ['--edition', '2021', '-C', 'opt-level=s', '-o', worker, path.join(import.meta.dirname, 'mobile', 'worker.rs')],
        temp,
        clean
      );
    const runIn =
      dir =>
      (exe, args, extra = {}) =>
        launch(worker, ['exec', exe, ...args], dir, { ...scoped, ...extra });
    const run = runIn(cwd);
    const prepare = (exe, args) => launch(worker, ['exec', exe, ...args], cwd, clean);
    let evidence;
    const onIosEvidence = result => {
      evidence = result;
    };
    const built =
      runtime === 'native'
        ? await buildRsdk({ cwd, format, target, env: scoped, run, runIn, prepare, receipt, directDir, onIosEvidence })
        : await build({ cwd, format, env: scoped, run });
    if (format === 'app-store' && !evidence) throw new Error('发行包缺少本地检查回执。');
    const file = format === 'app-store' ? evidence.result.ipa : path.basename(built);
    fs.mkdirSync(out, { mode: 0o700 });
    try {
      const dest = path.join(out, file);
      if (format === 'app-store') fs.mkdirSync(path.dirname(dest), { mode: 0o700 });
      await launch(worker, ['publish', built, dest], cwd, clean);
      const info = {
        ...receipt,
        ...evidenceInput,
        format,
        file,
        signature:
          format === 'archive'
            ? 'organizer'
            : format === 'simulator'
              ? 'simulator'
              : format === 'hap'
                ? 'unsigned'
                : format === 'apk'
                  ? 'debug'
                  : 'verified'
      };
      if (fs.statSync(dest).isFile()) {
        const digest = createHash('sha256');
        for await (const chunk of fs.createReadStream(dest)) digest.update(chunk);
        info.artifactSha256 = digest.digest('hex');
        info.artifactBytes = fs.statSync(dest).size;
      }
      if (evidence) Object.assign(info, await publishIosEvidence(evidence, out, info));
      if (format === 'app-store') info.signature = 'distribution';
      fs.writeFileSync(path.join(out, 'wing-build.json'), JSON.stringify(info, null, 2) + '\n', { flag: 'wx' });
      return { ...info, out };
    } catch (err) {
      fs.rmSync(out, { recursive: true, force: true });
      throw err;
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** The servers that the package may reach, of which the first are named. */
function serverText({ servers = [] }) {
  if (!servers.length) return '';
  const more = servers.length > 4 ? ` 等 ${servers.length} 个` : '';
  return '\n可以连接 · ' + servers.slice(0, 4).join('  ') + more;
}

function pcConfirmText(receipt) {
  return (
    'Wing · PC · ' +
    receipt.appId +
    '\n' +
    receipt.name +
    '  ' +
    receipt.version +
    '\nSHA-256 ' +
    receipt.sha256.slice(0, 16) +
    (receipt.tuning ? '\nHTTPS · ' + receipt.tuning.url : '') +
    serverText(receipt) +
    '\n仅为你信任的游戏继续。将用本机 Node 准备场景并打包。PC 宿主优先使用与本套件源码一致、逐个文件核对 SHA-256 的预构建版本，没有时用本机 Rust 构建。'
  );
}

// Always ask outside the renderer. Only fixed local tools can be invoked, and no user string is executable text.
export async function confirmMobile(receipt, format, packs) {
  const message =
    receipt.target === 'pc'
      ? pcConfirmText(receipt)
      : 'Wing · ' +
        (receipt.runtime === 'native' ? 'RSDK' : 'H5') +
        ' · ' +
        format +
        '  ' +
        receipt.appId +
        '\n' +
        receipt.name +
        '  ' +
        receipt.version +
        ' (' +
        receipt.versionCode +
        ')\nSHA-256 ' +
        receipt.sha256.slice(0, 16) +
        (receipt.tuning ? '\nHTTPS · ' + receipt.tuning.url : '') +
        serverText(receipt) +
        (packs ? '\n资源分包 · ' + packs.packCount + ' 个 · 未上传\n' + packs.baseURL : '') +
        (format === 'app-store' ? '\n将导出发行 IPA，私有符号留在本机。不会上传至 Apple。' : '') +
        '\n仅为你信任的游戏继续。将使用本机工具和所选格式需要的签名。';
  const env = { ...process.env, WING_CONFIRM_BUILD: message };
  try {
    if (process.platform === 'darwin') {
      await launch(
        '/usr/bin/osascript',
        [
          '-e',
          'display dialog (system attribute "WING_CONFIRM_BUILD") with title "Egret Wing" buttons {"取消", "构建"} default button "取消" cancel button "取消"'
        ],
        os.tmpdir(),
        env
      );
    } else if (process.platform === 'win32') {
      await launch(
        path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Add-Type -AssemblyName System.Windows.Forms; if ([System.Windows.Forms.MessageBox]::Show($env:WING_CONFIRM_BUILD,"Egret Wing","OKCancel","Question","Button2") -ne "OK") { exit 1 }'
        ],
        os.tmpdir(),
        env
      );
    } else
      await launch(
        '/usr/bin/zenity',
        ['--question', '--no-markup', '--default-cancel', '--text', message],
        os.tmpdir(),
        env
      );
  } catch {
    throw new Error('未确认本机构建，已取消');
  }
}
