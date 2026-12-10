// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Native Desktop Runtime, OS Dialogs, Crash Auto-Guardian & OTA Hot-Update Engine (P2)
 *
 * Bridges the gap from developer CLI tool to zero-environment commercial desktop software:
 *  1. Native OS Folder & File Picker Dialogs (`FolderBrowserDialog` / `OpenFileDialog` on Windows,
 *     `osascript` on macOS, `zenity` on Linux) + Native Explorer/Finder Reveal.
 *  2. Process Crash Shield + Native Sidecar Watchdog Telemetry (`EGRET_WING_DESKTOP_SHELL`, `EGRET_WING_WATCHDOG_RESTARTS`).
 *  3. Read-only online update discovery. Apply and rollback are exercised with offline fixtures
 *     until a trusted publisher signature chain is available.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { failCurrentBuild } from './build-jobs.mjs';

function runProcessCapture(exe, args, timeoutMs = 120_000) {
  return new Promise(resolve => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let child;
    try {
      child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: err?.message || String(err) });
      return;
    }
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill();
        } catch {}
        resolve({ code: -2, stdout, stderr: 'Dialog timeout' });
      }
    }, timeoutMs);

    child.stdout?.on('data', d => {
      stdout += d.toString('utf8');
    });
    child.stderr?.on('data', d => {
      stderr += d.toString('utf8');
    });
    child.on('error', err => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ code: -1, stdout, stderr: err?.message || String(err) });
      }
    });
    child.on('close', code => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ code: code ?? 0, stdout: stdout.trim(), stderr: stderr.trim() });
      }
    });
  });
}

/**
 * Opens a genuine OS-native folder selection dialog.
 */
export async function pickNativeFolder({ title = '选择白鹭引擎 7 游戏项目目录', initialDir = '', mockPath = '' } = {}) {
  const forcedMock = mockPath || process.env.EGRET_WING_MOCK_DIALOG_PATH || '';
  if (forcedMock) {
    return { ok: true, canceled: false, path: path.resolve(forcedMock), mocked: true };
  }

  if (process.platform === 'win32') {
    const safeTitle = String(title).replace(/'/g, "''");
    const safeInit = initialDir && fs.existsSync(initialDir) ? path.resolve(initialDir).replace(/'/g, "''") : '';
    const psScript = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
      `$dlg.Description = '${safeTitle}'`,
      '$dlg.ShowNewFolderButton = $true',
      safeInit ? `$dlg.SelectedPath = '${safeInit}'` : '',
      '$top = New-Object System.Windows.Forms.Form',
      '$top.TopMost = $true',
      '$res = $dlg.ShowDialog($top)',
      'if ($res -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }'
    ]
      .filter(Boolean)
      .join('; ');

    const out = await runProcessCapture('powershell.exe', ['-NoProfile', '-Sta', '-Command', psScript]);
    if (out.code === 0 && out.stdout) {
      return { ok: true, canceled: false, path: out.stdout.split(/\r?\n/).pop().trim() };
    }
    return { ok: true, canceled: true, path: '' };
  }

  if (process.platform === 'darwin') {
    const safeTitle = String(title).replace(/"/g, '\\"');
    const out = await runProcessCapture('osascript', [
      '-e',
      `POSIX path of (choose folder with prompt "${safeTitle}")`
    ]);
    if (out.code === 0 && out.stdout) {
      return { ok: true, canceled: false, path: out.stdout.trim() };
    }
    return { ok: true, canceled: true, path: '' };
  }

  const out = await runProcessCapture('zenity', ['--file-selection', '--directory', `--title=${title}`]);
  if (out.code === 0 && out.stdout) {
    return { ok: true, canceled: false, path: out.stdout.trim() };
  }
  return { ok: true, canceled: true, path: '' };
}

/**
 * Opens a genuine OS-native multi-file selection dialog (e.g. PNG/WebP/MP3/Spine/CLI executable).
 */
export async function pickNativeFiles({
  title = '选择导入白鹭 7 的美术/音频/骨骼文件',
  filter = '游戏资产 (*.png;*.webp;*.jpg;*.svg;*.mp3;*.wav;*.ogg;*.m4a;*.json;*.atlas)|*.png;*.webp;*.jpg;*.svg;*.mp3;*.wav;*.ogg;*.m4a;*.json;*.atlas|所有文件 (*.*)|*.*',
  multi = true,
  mockFiles = null
} = {}) {
  if (Array.isArray(mockFiles)) {
    return { ok: true, canceled: false, files: mockFiles.map(f => path.resolve(f)), mocked: true };
  }
  if (process.env.EGRET_WING_MOCK_DIALOG_PATH) {
    return { ok: true, canceled: false, files: [path.resolve(process.env.EGRET_WING_MOCK_DIALOG_PATH)], mocked: true };
  }

  if (process.platform === 'win32') {
    const safeTitle = String(title).replace(/'/g, "''");
    const safeFilter = String(filter).replace(/'/g, "''");
    const psScript = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      '$dlg = New-Object System.Windows.Forms.OpenFileDialog',
      `$dlg.Title = '${safeTitle}'`,
      `$dlg.Filter = '${safeFilter}'`,
      `$dlg.Multiselect = $${multi ? 'true' : 'false'}`,
      '$top = New-Object System.Windows.Forms.Form',
      '$top.TopMost = $true',
      'if ($dlg.ShowDialog($top) -eq [System.Windows.Forms.DialogResult]::OK) { $dlg.FileNames | ForEach-Object { Write-Output $_ } }'
    ].join('; ');

    const out = await runProcessCapture('powershell.exe', ['-NoProfile', '-Sta', '-Command', psScript]);
    if (out.code === 0 && out.stdout) {
      const files = out.stdout
        .split(/\r?\n/)
        .map(s => s.trim())
        .filter(Boolean);
      return { ok: true, canceled: files.length === 0, files };
    }
    return { ok: true, canceled: true, files: [] };
  }

  if (process.platform === 'darwin') {
    const safeTitle = String(title).replace(/"/g, '\\"');
    const out = await runProcessCapture('osascript', ['-e', `POSIX path of (choose file with prompt "${safeTitle}")`]);
    if (out.code === 0 && out.stdout) {
      return { ok: true, canceled: false, files: [out.stdout.trim()] };
    }
    return { ok: true, canceled: true, files: [] };
  }

  return { ok: true, canceled: true, files: [] };
}

/**
 * Reveals a folder or file inside Windows Explorer / macOS Finder / Linux File Manager.
 */
export function revealInFileManager(targetPath) {
  if (!targetPath) return { ok: false, error: '目标路径为空' };
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    return { ok: false, error: `路径不存在: ${resolved}` };
  }
  if (process.env.EGRET_WING_NO_OPEN_EXPLORER === '1') {
    return { ok: true, revealedPath: resolved, dryRun: true };
  }

  const isFile = fs.statSync(resolved).isFile();
  try {
    if (process.platform === 'win32') {
      const args = isFile ? [`/select,${resolved}`] : [resolved];
      const child = spawn('explorer.exe', args, { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
    } else if (process.platform === 'darwin') {
      const args = isFile ? ['-R', resolved] : [resolved];
      const child = spawn('open', args, { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const dir = isFile ? path.dirname(resolved) : resolved;
      const child = spawn('xdg-open', [dir], { detached: true, stdio: 'ignore' });
      child.unref();
    }
    return { ok: true, revealedPath: resolved };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

/**
 * Installs a non-fatal process crash shield & maintains crash recovery telemetry.
 */
export function createDesktopRuntimeManager({ rootDir, homeDir, otaFixtureBytes }) {
  const otaWriteDisabledReason = '当前仅可检查版本。尚未配置可信发布者签名验证，应用更新和回滚已禁用。';
  // Only an in-process fixture supplies bytes. The product has no online installer.
  const fixturePatch = Buffer.isBuffer(otaFixtureBytes) ? Buffer.from(otaFixtureBytes) : null;
  fs.mkdirSync(homeDir, { recursive: true });
  const crashLogPath = path.join(homeDir, 'crash-guardian.log');
  const otaStatePath = path.join(homeDir, 'ota-state.json');
  const rollbackDir = path.join(homeDir, 'ota-rollback');

  const bootTime = Date.now();
  let shieldedExceptions = 0;
  let lastCrashSummary = null;

  // An OTA marker describes a running patch. The installer name follows the package on disk.
  function packagedVersion() {
    try {
      const { version } = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
      return typeof version === 'string' && /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version) ? version : null;
    } catch {
      return null;
    }
  }

  function readPkgVersion() {
    return readOtaState().installedVersion || packagedVersion() || '1.0.0';
  }

  function readOtaState() {
    try {
      if (fs.existsSync(otaStatePath)) {
        return JSON.parse(fs.readFileSync(otaStatePath, 'utf8'));
      }
    } catch {}
    return {
      channel: 'stable',
      updateFeedUrl: process.env.EGRET_WING_UPDATE_URL || 'https://updates.egret-wing.dev/v1/manifest.json',
      installedVersion: null,
      lastCheckedAt: null,
      lastUpdatedAt: null,
      hasRollback: fs.existsSync(path.join(rollbackDir, 'rollback.zip')),
      history: []
    };
  }

  function saveOtaState(next) {
    fs.writeFileSync(otaStatePath, JSON.stringify(next, null, 2), 'utf8');
    return next;
  }

  /**
   * Records an error no code caught, and Wing carries on. An error thrown while a build worked (it carries the build
   * through `AsyncLocalStorage`) also ends that build with the error: an exception in the handler that ends an agent's
   * turn had left a build "running" for three hours, waiting for a turn that would never end.
   */
  function recordShieldedError(kind, err) {
    shieldedExceptions++;
    const msg = err?.stack || err?.message || String(err);
    lastCrashSummary = `[${new Date().toISOString()}] [${kind}] ${String(err?.message || err).slice(0, 180)}`;
    try {
      fs.appendFileSync(crashLogPath, `${lastCrashSummary}\n${msg}\n\n`, 'utf8');
    } catch {}
    try {
      failCurrentBuild(err, kind);
    } catch {}
  }

  if (!globalThis.__EGRET_WING_CRASH_SHIELD__) {
    globalThis.__EGRET_WING_CRASH_SHIELD__ = true;
    process.on('uncaughtException', err => {
      recordShieldedError('uncaughtException', err);
    });
    process.on('unhandledRejection', reason => {
      recordShieldedError('unhandledRejection', reason);
    });
  }

  function inspectDesktopArtifacts() {
    const releaseDir = path.join(rootDir, 'release');
    const version = packagedVersion();
    const setupExe = version && path.join(releaseDir, `EgretWing-Setup-${version}-x64.exe`);
    const portableExe = path.join(releaseDir, 'EgretWing-win-x64', 'EgretWing.exe');
    const tauriConf = path.join(rootDir, 'desktop', 'tauri', 'tauri.conf.json');
    const electronBuilder = path.join(rootDir, 'desktop', 'electron', 'electron-builder.yml');

    const setupBuilt = setupExe && fs.statSync(setupExe, { throwIfNoEntry: false })?.isFile();
    const portableBuilt = fs.existsSync(portableExe);

    return {
      releaseDir,
      windowsSetupExe: setupBuilt ? setupExe : null,
      windowsSetupSizeMb: setupBuilt ? Number((fs.statSync(setupExe).size / (1024 * 1024)).toFixed(2)) : 0,
      windowsPortableExe: portableBuilt ? portableExe : null,
      tauriConfigured: fs.existsSync(tauriConf),
      electronConfigured: fs.existsSync(electronBuilder),
      tauriConfigPath: tauriConf,
      electronConfigPath: electronBuilder
    };
  }

  function getStatus() {
    const ota = readOtaState();
    const artifacts = inspectDesktopArtifacts();
    return {
      appVersion: readPkgVersion(),
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      isDesktopShell: process.env.EGRET_WING_DESKTOP_SHELL === '1',
      bundledPortableNode: process.execPath.toLowerCase().includes('runtime'),
      watchdogRestarts: Number(process.env.EGRET_WING_WATCHDOG_RESTARTS || 0),
      shieldedExceptions,
      lastCrashSummary,
      uptimeSec: Math.round((Date.now() - bootTime) / 1000),
      shortcuts: [
        { keys: 'Alt + Space', label: '随时呼出灵感胶囊快捕当前游戏帧' },
        { keys: 'Alt + P', label: '一键暂停/继续舞台并进入舞台直编模式' },
        { keys: 'Ctrl + S', label: '保存当前多模块 TypeScript 代码并热重载' },
        { keys: 'Alt + Shift + W', label: '桌面端全局热键唤醒 Egret Wing 主窗口' }
      ],
      ota: {
        ...ota,
        writesEnabled: false,
        writeDisabledReason: otaWriteDisabledReason,
        hasRollback: fixturePatch !== null && fs.existsSync(path.join(rollbackDir, 'rollback.zip'))
      },
      artifacts
    };
  }

  async function checkHotUpdate({ customFeedUrl = '', channel = '' } = {}) {
    const ota = readOtaState();
    if (channel) ota.channel = channel;
    if (customFeedUrl) ota.updateFeedUrl = customFeedUrl;
    ota.lastCheckedAt = new Date().toISOString();
    const curVer = readPkgVersion();

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(ota.updateFeedUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const manifest = await res.json();

      const remoteVer = String(manifest.version || curVer);
      const updateAvailable = remoteVer !== curVer && remoteVer.localeCompare(curVer, undefined, { numeric: true }) > 0;
      return {
        ok: true,
        online: true,
        currentVersion: curVer,
        latestVersion: remoteVer,
        updateAvailable,
        channel: manifest.channel || ota.channel,
        notes: manifest.notes || '包含白鹭 7 运行时与剧场体验优化',
        sha256: manifest.sha256 || '',
        patchUrl: '',
        checkedAt: ota.lastCheckedAt
      };
    } catch (err) {
      return {
        ok: true,
        online: false,
        currentVersion: curVer,
        latestVersion: curVer,
        updateAvailable: false,
        channel: ota.channel,
        notes: '未能读取更新清单。',
        checkedAt: ota.lastCheckedAt,
        offlineReason: err?.message || String(err)
      };
    }
  }

  // Offline algorithm check. The digest verifies fixture integrity only.
  async function applyHotUpdate({ expectedSha256 = '', targetVersion = '' } = {}) {
    if (!fixturePatch) throw new Error(otaWriteDisabledReason);
    const actualSha256 = crypto.createHash('sha256').update(fixturePatch).digest('hex');
    if (typeof expectedSha256 !== 'string' || actualSha256 !== expectedSha256.toLowerCase()) {
      throw new Error('热更新包 SHA-256 摘要不匹配');
    }

    const entries = unzipSync(fixturePatch);
    const entryNames = Object.keys(entries);
    if (!entryNames.length) throw new Error('热更新包为空');

    // Guard against path traversal & never allow OTA to overwrite user games!
    const safeEntries = [];
    for (const rel of entryNames) {
      const normalized = rel.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!normalized || normalized.includes('..') || normalized.startsWith('games/')) {
        throw new Error(`拒绝不安全的热更新文件路径: ${rel}`);
      }
      safeEntries.push([normalized, entries[rel]]);
    }

    // Create rollback backup of files about to be overwritten
    fs.mkdirSync(rollbackDir, { recursive: true });
    const rollbackMap = {};
    for (const [rel] of safeEntries) {
      const existingFile = path.join(rootDir, rel);
      if (fs.existsSync(existingFile) && fs.statSync(existingFile).isFile()) {
        rollbackMap[rel] = new Uint8Array(fs.readFileSync(existingFile));
      }
    }
    const prevVersion = readPkgVersion();
    rollbackMap['__ota_meta__.json'] = strToU8(
      JSON.stringify({ previousVersion: prevVersion, createdAt: new Date().toISOString() })
    );
    fs.writeFileSync(path.join(rollbackDir, 'rollback.zip'), Buffer.from(zipSync(rollbackMap, { level: 6 })));

    // Atomically write updated files
    for (const [rel, data] of safeEntries) {
      if (rel.endsWith('/')) continue;
      const dest = path.join(rootDir, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const tmpDest = `${dest}.ota-tmp`;
      fs.writeFileSync(tmpDest, Buffer.from(data));
      fs.renameSync(tmpDest, dest);
    }

    const ota = readOtaState();
    const nextVer = targetVersion || ota.installedVersion || prevVersion;
    ota.installedVersion = nextVer;
    ota.lastUpdatedAt = new Date().toISOString();
    ota.hasRollback = true;
    ota.history = [
      { from: prevVersion, to: nextVer, sha256: actualSha256, fileCount: safeEntries.length, at: ota.lastUpdatedAt },
      ...(ota.history || []).slice(0, 9)
    ];
    saveOtaState(ota);

    return {
      ok: true,
      previousVersion: prevVersion,
      installedVersion: nextVer,
      sha256: actualSha256,
      updatedFileCount: safeEntries.length,
      hasRollback: true
    };
  }

  function rollbackHotUpdate() {
    if (!fixturePatch) throw new Error(otaWriteDisabledReason);
    const rbZipPath = path.join(rollbackDir, 'rollback.zip');
    if (!fs.existsSync(rbZipPath)) {
      throw new Error('当前没有可回滚的热更新快照');
    }
    const entries = unzipSync(new Uint8Array(fs.readFileSync(rbZipPath)));
    let prevVersion = '1.0.0';
    if (entries['__ota_meta__.json']) {
      try {
        prevVersion = JSON.parse(strFromU8(entries['__ota_meta__.json'])).previousVersion || '1.0.0';
      } catch {}
    }
    let restoredCount = 0;
    for (const [rel, data] of Object.entries(entries)) {
      if (rel === '__ota_meta__.json') continue;
      const dest = path.join(rootDir, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, Buffer.from(data));
      restoredCount++;
    }
    const ota = readOtaState();
    ota.installedVersion = prevVersion;
    saveOtaState(ota);
    return { ok: true, restoredVersion: prevVersion, restoredCount };
  }

  return {
    getStatus,
    checkHotUpdate,
    otaWriteDisabledReason,
    applyHotUpdate,
    rollbackHotUpdate,
    recordShieldedError
  };
}

/**
 * Builds a fixture ZIP and a manifest with a SHA-256 digest. Publisher signing is not implemented.
 */
export function buildSignedHotUpdateBundle(filesMap, { version = '1.0.1', channel = 'stable', notes = '' } = {}) {
  const zipEntries = {};
  for (const [relPath, content] of Object.entries(filesMap)) {
    zipEntries[relPath] = typeof content === 'string' ? strToU8(content) : new Uint8Array(content);
  }
  const zipBuf = Buffer.from(zipSync(zipEntries, { level: 6 }));
  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
  return {
    zipBuffer: zipBuf,
    sha256,
    manifest: {
      version,
      channel,
      notes,
      sha256,
      sizeBytes: zipBuf.length,
      publishedAt: new Date().toISOString()
    }
  };
}
