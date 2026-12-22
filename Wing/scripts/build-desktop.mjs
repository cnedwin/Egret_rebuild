#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Zero-Environment Standalone Desktop Packager (`npm run build:desktop`)
 *
 * Builds:
 *  1. `release/EgretWing-win-x64/` — Complete portable app directory containing:
 *     - Native Win64 `EgretWing.exe` (System Tray + Chromeless App Window + Alt+Shift+W Hotkey + Crash Watchdog)
 *     - Bundled portable `runtime/node.exe` (ZERO system Node.js required on target PC!)
 *     - Slimmed production runtime (`bin/`, `server/`, `public/`, `dist/`, `games/`, `vendor/`, minimal `node_modules/`)
 *  2. `release/EgretWing-Setup-<version>-x64.exe` — Single-file ~42 MB Graphical Windows Installer `.exe`
 *     with official Egret 7 calligraphy icon, brand-themed Setup Wizard, shortcut creation, and `--silent` CI mode!
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyBuiltHighlights } from './release-highlights.mjs';
import { bundledEgs, hostEnvironment, stageBundledEgs } from '../server/egs-install.mjs';
import { packEngineKnowledge } from '../server/engine-knowledge.mjs';
import { templateCovers } from '../server/workspace-manager.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Mini-game exports bake extra files into assets. The desktop distribution includes the originals once.
function isTemplateFile(name) {
  return (
    !name.split(path.sep).includes('.wing') &&
    !/(?:^|[\\/])assets[\\/](?:atlas-0\.(?:json|png)|[^\\/]+\.baked\.png)$/.test(name)
  );
}

function gameFiles(root) {
  return fs
    .readdirSync(root, { recursive: true })
    .filter(name => fs.statSync(path.join(root, name)).isFile())
    .sort();
}

// Check the extracted payload, including unexpected files, before the same installer can be published.
export function verifyInstalledTemplates(installed, setup) {
  // Verify the extracted offline host in the same acceptance step as the game templates.
  const egs = path.join(installed, 'runtime/egs', bundledEgs.version);
  const cli = JSON.parse(fs.readFileSync(path.join(egs, 'package/package.json'), 'utf8'));
  const game = JSON.parse(fs.readFileSync(path.join(egs, 'package/source/GameServer/game.json'), 'utf8'));
  const host = spawnSync(path.join(egs, 'egs.exe'), ['--version'], {
    env: hostEnvironment(process.env),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 6000
  });
  if (
    cli.name !== '@egret/egs' ||
    cli.version !== bundledEgs.version ||
    game.game !== 'buzzer' ||
    host.status !== 0 ||
    host.stdout.trim() !== 'egret-game-server ' + bundledEgs.version
  )
    throw new Error('Installed EGS host or quiz differs from @egret/egs@' + bundledEgs.version);

  const games = path.join(ROOT, 'games');
  const output = path.join(installed, 'games');
  const expected = gameFiles(games).filter(isTemplateFile);
  const actual = gameFiles(output);
  const extra = actual.find(name => !isTemplateFile(name));
  if (extra) throw new Error('Unexpected generated file in installer: ' + extra);
  if (!expected.length || actual.length !== expected.length) throw new Error('Installed game file count differs');
  let gameBytes = 0;
  for (const [index, name] of expected.entries()) {
    const source = fs.readFileSync(path.join(games, name));
    if (actual[index] !== name || !source.equals(fs.readFileSync(path.join(output, name)))) {
      throw new Error('Installed template differs: ' + name);
    }
    gameBytes += source.length;
  }
  for (const [file, name] of templateCovers()) {
    const source = fs.readFileSync(path.join(ROOT, file));
    if (!source.equals(fs.readFileSync(path.join(installed, name))))
      throw new Error('Installed cover differs: ' + name);
    gameBytes += source.length;
  }
  // Preserve the original shell allowance and account for the offline games separately.
  const bytes = fs.statSync(setup).size;
  if (bytes <= 25 * 1024 ** 2 || bytes >= 95 * 1024 ** 2 + gameBytes) {
    throw new Error('Installer outside its size budget: ' + bytes + ' bytes');
  }
  return expected.length;
}

function findCscCompiler() {
  const candidates = [
    'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
    'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('未找到 Windows 内置 .NET Framework csc.exe 编译器');
}

function copyDirRecursive(src, dest, filterFn = null) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (filterFn && !filterFn(srcPath, entry)) continue;
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath, filterFn);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export async function buildWindowsDesktopPackages() {
  const t0 = Date.now();
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const version = pkg.version;
  // The package carries the Node that runs this build as its runtime, so it must be the engine's Node.
  if (pkg.engines?.node && process.version !== 'v' + pkg.engines.node) {
    throw new Error(
      `Build the desktop package with Node.js ${pkg.engines.node}, the engine's version; this is ${process.version}.`
    );
  }

  // Ensure frontend dist/ exists
  if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    console.log('📦 正在构建前端生产包 dist/ ...');
    const npmCmd = process.platform === 'win32' ? 'cmd.exe' : 'npm';
    const args = process.platform === 'win32' ? ['/d', '/c', 'npm.cmd run build'] : ['run', 'build'];
    const r = spawnSync(npmCmd, args, { cwd: ROOT, stdio: 'inherit' });
    if (r.status !== 0) throw new Error('vite build 失败');
  }

  verifyBuiltHighlights(ROOT);
  const releaseDir = path.join(ROOT, 'release');
  const stageDir = path.join(releaseDir, 'EgretWing-win-x64');
  const payloadZip = path.join(releaseDir, 'payload.zip');
  const setupExe = path.join(releaseDir, `EgretWing-Setup-${version}-x64.exe`);
  const iconIco = path.join(ROOT, 'public', 'brand', 'png', 'egret7-favicon.ico');

  if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true });
  if (fs.existsSync(payloadZip)) fs.rmSync(payloadZip, { force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  console.log('🪽 [1/4] 正在组装免 Node 环境便携工作台与内置白鹭运行时...');
  for (const folder of ['bin', 'server', 'public', 'dist', 'games', 'vendor']) {
    copyDirRecursive(path.join(ROOT, folder), path.join(stageDir, folder), (file, ent) => {
      return ent.name !== '.wing' && (folder !== 'games' || isTemplateFile(path.relative(ROOT, file)));
    });
  }
  for (const [file, name] of templateCovers()) {
    fs.mkdirSync(path.dirname(path.join(stageDir, name)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, file), path.join(stageDir, name));
  }
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(stageDir, 'package.json'));

  // The built theater carries the original notices. Mirror them beside each offline copy of the runtime.
  for (const name of ['LICENSE', 'NOTICE', 'robust-predicates.LICENSE']) {
    const original = path.join(stageDir, 'dist/vendor/egret', name);
    for (const dir of ['public/vendor/egret', 'vendor/egret2d', 'vendor/egret3d']) {
      fs.copyFileSync(original, path.join(stageDir, dir, name));
    }
  }
  fs.copyFileSync(path.join(stageDir, 'dist/vendor/spine/LICENSE'), path.join(stageDir, 'public/vendor/spine/LICENSE'));
  // What an AI writing a game reads of the engine beyond its llms.txt: documents, cards and example games, taken from
  // the checkout Wing is built in, since the packaged Wing has none beside it. The guide's tools go with them, for the
  // MCP server's guide search, error explanations and game checks.
  packEngineKnowledge(path.join(stageDir, 'vendor', 'egret-knowledge'));

  // Copy ONLY the server's runtime packages and those they depend on, each with its own licence: `ws`, `fflate`, and
  // `acorn` and `sucrase`, which read and transpile TypeScript, and `typescript`, which checks generated games against
  // the engine's declarations. A dependency resolves as Node resolves it: from the package's own node_modules first,
  // then from the top level. An optional dependency is copied where it is installed: TypeScript 7's compiler for this
  // platform is one.
  const copied = new Set();
  const copyRuntimePackage = (name, fromDir = ROOT, optional = false) => {
    const nested = path.join(fromDir, 'node_modules', name);
    const source = fs.existsSync(nested) ? nested : path.join(ROOT, 'node_modules', name);
    if (copied.has(source)) return;
    if (!fs.existsSync(source)) {
      if (optional) return;
      throw new Error(`node_modules/${name} is missing: run npm ci first`);
    }
    copied.add(source);
    copyDirRecursive(source, path.join(stageDir, path.relative(ROOT, source)));
    const manifest = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
    for (const dependency of Object.keys(manifest.dependencies ?? {})) copyRuntimePackage(dependency, source);
    for (const dependency of Object.keys(manifest.optionalDependencies ?? {})) {
      copyRuntimePackage(dependency, source, true);
    }
  };
  // `playwright-core` drives the installed Edge or Chrome to play a game an AI wrote and keep pictures of it.
  // `esbuild`, with its program for this platform, packs an engine release a game chooses into the files Wing serves,
  // and `robust-predicates` is the engine's own third-party package that goes into those files.
  for (const name of [
    'ws',
    'fflate',
    'acorn',
    'sucrase',
    'typescript',
    'playwright-core',
    'esbuild',
    'robust-predicates'
  ])
    copyRuntimePackage(name);

  // Bundle portable `runtime/node.exe` so target users need ZERO Node.js installed!
  const runtimeDir = path.join(stageDir, 'runtime');
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.copyFileSync(process.execPath, path.join(runtimeDir, 'node.exe'));
  const sysroot = spawnSync('rustc.exe', ['--print', 'sysroot'], { encoding: 'utf8' });
  if (sysroot.status !== 0) throw new Error('Rust 1.100.0 is required to package the mobile worker');
  fs.copyFileSync(
    path.join(sysroot.stdout.trim(), 'share/doc/rust/COPYRIGHT-library.html'),
    path.join(runtimeDir, 'COPYRIGHT-library.html')
  );
  // Keep a working offline host in the base installer, independent of Wing's OTA updates.
  await stageBundledEgs(runtimeDir);
  const workerTest = path.join(releaseDir, 'worker-test.exe');
  if (
    spawnSync(
      'rustc.exe',
      ['--edition', '2021', '--test', path.join(ROOT, 'server', 'mobile', 'worker.rs'), '-o', workerTest],
      { stdio: 'inherit' }
    ).status !== 0 ||
    spawnSync(workerTest, [], { cwd: releaseDir, stdio: 'inherit' }).status !== 0
  )
    throw new Error('Wing mobile worker checks failed');
  const worker = spawnSync(
    'rustc.exe',
    [
      '--edition',
      '2021',
      '-C',
      'opt-level=s',
      '-C',
      'strip=symbols',
      path.join(ROOT, 'server', 'mobile', 'worker.rs'),
      '-o',
      path.join(runtimeDir, 'wing-mobile-v1.exe')
    ],
    { stdio: 'inherit' }
  );
  if (worker.status !== 0) throw new Error('Install the Rust toolchain to build the Wing mobile worker');

  const copySource = path.join(ROOT, 'desktop', 'workspace-copy.rs');
  const copyTest = path.join(releaseDir, 'copy-test.exe');
  try {
    for (const [command, args] of [
      ['rustc.exe', ['--edition', '2021', '--test', copySource, '-o', copyTest]],
      [copyTest, []],
      [
        'rustc.exe',
        [
          '--edition',
          '2021',
          '-C',
          'opt-level=s',
          '-C',
          'strip=symbols',
          copySource,
          '-o',
          path.join(runtimeDir, 'wing-workspace-v1.exe')
        ]
      ]
    ]) {
      if (spawnSync(command, args, { stdio: 'inherit' }).status !== 0)
        throw new Error('Wing workspace worker checks failed');
    }
  } finally {
    fs.rmSync(copyTest, { force: true });
  }

  fs.copyFileSync(path.join(path.dirname(process.execPath), 'LICENSE'), path.join(runtimeDir, 'LICENSE'));

  const csc = findCscCompiler();
  const launcherCs = path.join(ROOT, 'desktop', 'win32', 'EgretWingLauncher.cs');
  const launcherExe = path.join(stageDir, 'EgretWing.exe');

  console.log('🔨 [2/4] 正在编译原生 Win64 桌面客户端外壳 EgretWing.exe ...');
  const cscLauncher = spawnSync(
    csc,
    [
      '/nologo',
      '/codepage:65001',
      '/optimize+',
      '/target:winexe',
      '/platform:x64',
      `/out:${launcherExe}`,
      `/win32icon:${iconIco}`,
      '/r:System.dll',
      '/r:System.Drawing.dll',
      '/r:System.Windows.Forms.dll',
      launcherCs
    ],
    { cwd: ROOT, encoding: 'utf8' }
  );
  if (cscLauncher.status !== 0) {
    throw new Error(`EgretWing.exe 编译失败:\n${cscLauncher.stdout}\n${cscLauncher.stderr}`);
  }

  console.log('🗜️ [3/4] 正在使用系统高压缩比引擎打包便携载荷 payload.zip ...');
  const zipPs = [
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    `[System.IO.Compression.ZipFile]::CreateFromDirectory('${stageDir.replace(/'/g, "''")}', '${payloadZip.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`
  ].join('; ');
  const zipRun = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', zipPs], {
    encoding: 'utf8'
  });
  if (zipRun.status !== 0 || !fs.existsSync(payloadZip)) {
    throw new Error(`payload.zip 压缩失败:\n${zipRun.stderr}`);
  }

  console.log(`🎁 [4/4] 正在编译单文件图形化安装包 EgretWing-Setup-${version}-x64.exe ...`);
  const setupCs = path.join(ROOT, 'desktop', 'win32', 'EgretWingSetup.cs');
  const cscSetup = spawnSync(
    csc,
    [
      '/nologo',
      '/codepage:65001',
      '/optimize+',
      '/target:winexe',
      '/platform:x64',
      `/out:${setupExe}`,
      `/win32icon:${iconIco}`,
      '/r:System.dll',
      '/r:System.Drawing.dll',
      '/r:System.Windows.Forms.dll',
      '/r:System.IO.Compression.dll',
      '/r:System.IO.Compression.FileSystem.dll',
      `/resource:${payloadZip},EgretWing.Payload.zip`,
      setupCs
    ],
    { cwd: ROOT, encoding: 'utf8' }
  );
  if (cscSetup.status !== 0) {
    throw new Error(`Setup 安装包编译失败:\n${cscSetup.stdout}\n${cscSetup.stderr}`);
  }

  // Clean temporary intermediate payload.zip now that it is embedded inside Setup.exe!
  fs.rmSync(payloadZip, { force: true });

  const setupSizeMb = Number((fs.statSync(setupExe).size / (1024 * 1024)).toFixed(2));
  const launcherSizeKb = Number((fs.statSync(launcherExe).size / 1024).toFixed(1));
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

  console.log(`\n✅ 桌面独立安装包构建完成 (${elapsedSec}s):`);
  console.log(`   👉 单文件安装程序: ${setupExe} (${setupSizeMb} MB · 免 Node 环境双击即装)`);
  console.log(`   👉 便携独立目录版: ${launcherExe} (${launcherSizeKb} KB 原生壳 + 内置 Node 运行时)\n`);

  return {
    ok: true,
    setupExe,
    setupSizeMb,
    launcherExe,
    stageDir,
    elapsedSec: Number(elapsedSec)
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  buildWindowsDesktopPackages().catch(err => {
    console.error('❌ 桌面打包失败:', err?.message || err);
    process.exit(1);
  });
}
