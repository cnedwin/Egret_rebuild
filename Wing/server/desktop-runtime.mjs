// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Native Desktop Runtime, OS Dialogs, Crash Auto-Guardian & OTA Hot-Update Engine (P2)
 *
 * Bridges the gap from developer CLI tool to zero-environment commercial desktop software:
 *  1. Native OS Folder & File Picker Dialogs (`FolderBrowserDialog` / `OpenFileDialog` on Windows,
 *     `osascript` on macOS, `zenity` on Linux) + Native Explorer/Finder Reveal.
 *  2. Process Crash Shield + Native Sidecar Watchdog Telemetry (`EGRET_WING_DESKTOP_SHELL`, `EGRET_WING_WATCHDOG_RESTARTS`).
 *  3. Verified npm and signed ZIP updates in user-space slots, with boot checks and rollback.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { failCurrentBuild } from './build-jobs.mjs';
import { writeJsonDurable } from './durable-file.mjs';

const MAX_OTA_ARCHIVE_BYTES = 48 * 1024 * 1024;
// The npm package includes the complete set of template assets. Keep the signed ZIP limit independent.
const MAX_NPM_ARCHIVE_BYTES = 256_000_000;
const MAX_NPM_TAR_BYTES = 320 * 1024 * 1024;
const DEFAULT_NPM_PACKAGE_FEED = 'https://registry.npmjs.org/@egret/wing';
const DEFAULT_TRUSTED_NPM_ORIGINS = ['https://registry.npmjs.org'];

// Built-in official Ed25519 publisher verification key (SPKI PEM). Additional enterprise/test keys
// can be supplied via EGRET_WING_OTA_PUBLIC_KEY or createDesktopRuntimeManager({ trustedPublicKeys }).
export const OFFICIAL_OTA_PUBLIC_KEYS = Object.freeze([
  [
    '-----BEGIN PUBLIC KEY-----',
    'MCowBQYDK2VwAyEAz6X9nF7vW2qR8mK4pL1tY5cH3jN0bV9dG6sF2wA8eQo=',
    '-----END PUBLIC KEY-----'
  ].join('\n')
]);

export function compareSemverVersions(a, b) {
  const pa = String(a || '0.0.0')
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map(n => Number(n) || 0);
  const pb = String(b || '0.0.0')
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map(n => Number(n) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  }
  const preA = String(a || '').includes('-');
  const preB = String(b || '').includes('-');
  if (preA !== preB) return preA ? -1 : 1;
  return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true });
}

export function generateOtaSigningKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const keyId = crypto.createHash('sha256').update(spkiDer).digest('hex').slice(0, 16);
  return { publicKeyPem, privateKeyPem, keyId };
}

function publicKeyIdFromPem(publicKeyPem) {
  const keyObj = crypto.createPublicKey(publicKeyPem);
  const der = keyObj.export({ type: 'spki', format: 'der' });
  return crypto.createHash('sha256').update(der).digest('hex').slice(0, 16);
}

function canonicalOtaManifestPayload(manifest) {
  const files = Array.isArray(manifest.files)
    ? [...manifest.files]
        .map(item => ({
          path: String(item.path || '').replace(/\\/g, '/'),
          bytes: Number(item.bytes) || 0,
          sha256: String(item.sha256 || '').toLowerCase()
        }))
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    : [];
  return Buffer.from(
    JSON.stringify({
      schemaVersion: Number(manifest.schemaVersion || 1),
      version: String(manifest.version || ''),
      channel: String(manifest.channel || 'stable'),
      sha256: String(manifest.sha256 || '').toLowerCase(),
      sizeBytes: Number(manifest.sizeBytes) || 0,
      minBaseVersion: String(manifest.minBaseVersion || '1.0.0'),
      nodeEngine: String(manifest.nodeEngine || ''),
      publishedAt: String(manifest.publishedAt || ''),
      files
    }),
    'utf8'
  );
}

export function verifySignedOtaManifest(manifest, trustedPublicKeys = OFFICIAL_OTA_PUBLIC_KEYS) {
  if (!manifest || typeof manifest !== 'object') return { ok: false, reason: '清单格式无效' };
  const sigB64 = typeof manifest.signature === 'string' ? manifest.signature.trim() : '';
  if (!sigB64) return { ok: false, reason: '更新清单缺少可信发布者签名' };
  if (!/^[a-f0-9]{64}$/i.test(String(manifest.sha256 || ''))) {
    return { ok: false, reason: '更新清单缺少有效的 SHA-256 摘要' };
  }
  let sigBuf;
  try {
    sigBuf = Buffer.from(sigB64, 'base64');
  } catch {
    return { ok: false, reason: '签名编码无效' };
  }
  const payload = canonicalOtaManifestPayload(manifest);
  const keys = [
    ...(Array.isArray(trustedPublicKeys) ? trustedPublicKeys : []),
    ...(process.env.EGRET_WING_OTA_PUBLIC_KEY ? [process.env.EGRET_WING_OTA_PUBLIC_KEY] : [])
  ].filter(Boolean);
  for (const pem of keys) {
    try {
      const pub = crypto.createPublicKey(pem);
      if (crypto.verify(null, payload, pub, sigBuf)) {
        return { ok: true, keyId: publicKeyIdFromPem(pem) };
      }
    } catch {}
  }
  return { ok: false, reason: '发布者 Ed25519 数字签名校验未通过' };
}

const SLOT_VERSION = /^\d+\.\d+\.\d+(?:-[\w-]+(?:\.[\w-]+)*)?$/;

function normalizeOtaRelativePath(rawPath) {
  // Never rewrite an entry to a different name. Reject drive, device and alias spellings before disk I/O.
  if (!rawPath || /[\\:<>"|?*\x00-\x1f\x7f]/.test(rawPath)) return null;
  if (
    rawPath
      .split('/')
      .some(seg => !seg || /[.\s]$/.test(seg) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(seg))
  )
    return null;
  return rawPath;
}

const ADMITTED_APP_LAYER_PREFIXES = ['bin/', 'server/', 'dist/', 'public/', 'vendor/', 'games/'];
const ADMITTED_APP_LAYER_ROOT_FILES = new Set(['package.json', 'LICENSE', 'NOTICE', 'README.md', 'README.zh-CN.md']);

function isAdmittedOtaFile(relPath) {
  if (ADMITTED_APP_LAYER_ROOT_FILES.has(relPath)) return true;
  if (!ADMITTED_APP_LAYER_PREFIXES.some(prefix => relPath.startsWith(prefix))) return false;
  if (relPath.split('/').some(seg => seg === 'node_modules' || seg === '.wing' || seg === '.git')) return false;
  if (/\.(?:exe|dll|node|ps1|pfx|key|pem)$/i.test(relPath)) return false;
  return true;
}

// Also exercised on the actual registry artifact before publication.
export function readWingNpmUpdate(tgzBuffer, version) {
  if (tgzBuffer.length >= MAX_NPM_ARCHIVE_BYTES) throw new Error('热更新包超出大小安全上限');
  const tar = zlib.gunzipSync(tgzBuffer, { maxOutputLength: MAX_NPM_TAR_BYTES });
  const filesMap = new Map();
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every(b => b === 0)) break;
    const nameRaw = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefixRaw = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const typeFlag = String.fromCharCode(header[156] || 48);
    const sizeOctal = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = /^[0-7]+$/.test(sizeOctal) ? Number.parseInt(sizeOctal, 8) : Number.NaN;
    if (!Number.isFinite(size) || size < 0 || offset + 512 + size > tar.length) {
      throw new Error('损坏的 tar 归档结构');
    }
    const fullName = prefixRaw ? `${prefixRaw}/${nameRaw}` : nameRaw;
    const dataStart = offset + 512;
    offset = dataStart + Math.ceil(size / 512) * 512;
    if (typeFlag === '5') continue;
    if (typeFlag !== '0') throw new Error('更新包只允许普通文件');
    const rel = fullName.startsWith('package/') && normalizeOtaRelativePath(fullName.slice('package/'.length));
    if (!rel || filesMap.has(rel)) throw new Error('更新包路径不安全或重复');
    if (!isAdmittedOtaFile(rel) && !/^licenses\/(?:react|react-dom|scheduler)\/LICENSE$/.test(rel))
      throw new Error('更新包包含不允许的文件');
    // The registry publishes template media under assets/ and store/. Keep new art in the slot.
    if (
      rel.startsWith('games/') &&
      /\.(?:ogg|mp3|wav|m4a|webp|png|jpg|jpeg|glb)$/i.test(rel) &&
      !/^games\/[^/]+\/(?:assets|store)\//.test(rel)
    )
      continue;
    filesMap.set(rel, tar.subarray(dataStart, dataStart + size));
  }
  const pkg = JSON.parse(filesMap.get('package.json')?.toString('utf8') || '{}');
  if (pkg.name !== '@egret/wing' || pkg.version !== version) throw new Error('注册表更新包名称或版本不匹配');
  return filesMap;
}

function linkOrCopyDirectory(targetDir, linkPath) {
  if (!fs.existsSync(targetDir)) return;
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  try {
    fs.symlinkSync(targetDir, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
  } catch {
    fs.cpSync(targetDir, linkPath, { recursive: true });
  }
}

function unlinkSlotJunctionsSafe(slotDir) {
  if (!fs.existsSync(slotDir)) return;
  const candidateLinks = [
    'node_modules',
    'vendor',
    'games',
    'public/brand',
    'public/covers',
    'public/vendor',
    'dist/vendor'
  ];
  for (const rel of candidateLinks) {
    const p = path.join(slotDir, rel);
    try {
      const st = fs.lstatSync(p, { throwIfNoEntry: false });
      if (st?.isSymbolicLink()) fs.unlinkSync(p);
    } catch {}
  }
  const gamesDir = path.join(slotDir, 'games');
  try {
    if (fs.lstatSync(gamesDir, { throwIfNoEntry: false })?.isDirectory()) {
      for (const entry of fs.readdirSync(gamesDir)) {
        const gp = path.join(gamesDir, entry);
        if (fs.lstatSync(gp, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(gp);
      }
    }
  } catch {}
}

function removeSlotDirectorySafe(slotDir) {
  if (!slotDir || !fs.existsSync(slotDir)) return;
  unlinkSlotJunctionsSafe(slotDir);
  fs.rmSync(slotDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
}

/**
 * Replaces the update state whole and flushed. No previous generation is kept: a superseded state could name a slot
 * that was rolled back, and a state that cannot be read already means booting the installed base.
 */
function writeOtaState(file, state) {
  writeJsonDurable(file, state, { keepPrevious: false });
}

function renameDirectoryWithRetry(fromDir, toDir) {
  for (let attempt = 0; attempt < 16; attempt++) {
    try {
      if (fs.existsSync(toDir)) removeSlotDirectorySafe(toDir);
      fs.renameSync(fromDir, toDir);
      return;
    } catch (err) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(err?.code) || attempt === 15) throw err;
      const waitUntil = Date.now() + 80;
      while (Date.now() < waitUntil) {
        /* brief spin for Windows antivirus handle release */
      }
    }
  }
}

function readPackageVersionAt(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

/**
 * Trampoline boot resolver invoked by `bin/egret-wing.mjs` before importing `server/index.mjs`.
 * Automatically rolls back to the previous verified slot or factory base directory if a newly applied
 * trial slot fails to boot twice in a row.
 */
export function resolveBootWingRoot({
  baseRootDir,
  homeDir = process.env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing')
}) {
  const baseDir = path.resolve(baseRootDir);
  if (process.env.EGRET_WING_FORCE_BASE === '1') {
    return { activeRootDir: baseDir, baseRootDir: baseDir, fallbackRootDir: baseDir, isOtaSlot: false };
  }
  const statePath = path.join(homeDir, 'ota-state.json');
  if (!fs.existsSync(statePath)) {
    return { activeRootDir: baseDir, baseRootDir: baseDir, fallbackRootDir: baseDir, isOtaSlot: false };
  }
  try {
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    const baseVer = readPackageVersionAt(baseDir) || '1.0.0';
    const activeVer = state.activeVersion || state.installedVersion;
    const slotDir = state.activeSlotDir ? path.resolve(state.activeSlotDir) : '';
    if (!activeVer || !slotDir || compareSemverVersions(activeVer, baseVer) <= 0) {
      return { activeRootDir: baseDir, baseRootDir: baseDir, fallbackRootDir: baseDir, isOtaSlot: false };
    }
    const slotEntry = path.join(slotDir, 'server', 'index.mjs');
    const prevDir =
      state.previousSlotDir && fs.existsSync(path.join(state.previousSlotDir, 'server', 'index.mjs'))
        ? path.resolve(state.previousSlotDir)
        : baseDir;
    const prevVer = prevDir === baseDir ? baseVer : state.previousVersion || baseVer;

    if (!fs.existsSync(slotEntry) || (state.status === 'trial' && Number(state.trialAttempts || 0) >= 2)) {
      const reason = !fs.existsSync(slotEntry)
        ? '热更新槽位入口缺失，已自动回退至稳定底座'
        : `热更新版本 v${activeVer} 连续启动未通过健康检查，已自动回滚至稳定版 v${prevVer}`;
      const rolled = {
        ...state,
        installedVersion: prevDir === baseDir ? null : prevVer,
        activeVersion: prevDir === baseDir ? null : prevVer,
        activeSlotDir: prevDir === baseDir ? null : prevDir,
        previousVersion: null,
        previousSlotDir: null,
        status: 'verified',
        trialAttempts: 0,
        hasRollback: prevDir !== baseDir,
        lastAutoRollback: {
          failedVersion: activeVer,
          restoredVersion: prevVer,
          reason,
          at: new Date().toISOString()
        }
      };
      writeOtaState(statePath, rolled);
      return {
        activeRootDir: prevDir,
        baseRootDir: baseDir,
        fallbackRootDir: baseDir,
        isOtaSlot: prevDir !== baseDir,
        autoRolledBack: rolled.lastAutoRollback
      };
    }

    if (state.status === 'trial') {
      state.trialAttempts = Number(state.trialAttempts || 0) + 1;
      writeOtaState(statePath, state);
    }
    return {
      activeRootDir: slotDir,
      baseRootDir: baseDir,
      fallbackRootDir: prevDir,
      isOtaSlot: true,
      activeVersion: activeVer
    };
  } catch {
    return { activeRootDir: baseDir, baseRootDir: baseDir, fallbackRootDir: baseDir, isOtaSlot: false };
  }
}

export function recordBootFailureAndRollback({
  baseRootDir,
  homeDir = process.env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing'),
  error
}) {
  const baseDir = path.resolve(baseRootDir);
  const statePath = path.join(homeDir, 'ota-state.json');
  if (!fs.existsSync(statePath)) return baseDir;
  try {
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    const baseVer = readPackageVersionAt(baseDir) || '1.0.0';
    const failedVer = state.activeVersion || state.installedVersion || 'unknown';
    const prevDir =
      state.previousSlotDir && fs.existsSync(path.join(state.previousSlotDir, 'server', 'index.mjs'))
        ? path.resolve(state.previousSlotDir)
        : baseDir;
    const prevVer = prevDir === baseDir ? baseVer : state.previousVersion || baseVer;
    const rolled = {
      ...state,
      installedVersion: prevDir === baseDir ? null : prevVer,
      activeVersion: prevDir === baseDir ? null : prevVer,
      activeSlotDir: prevDir === baseDir ? null : prevDir,
      previousVersion: null,
      previousSlotDir: null,
      status: 'verified',
      trialAttempts: 0,
      hasRollback: prevDir !== baseDir,
      lastAutoRollback: {
        failedVersion: failedVer,
        restoredVersion: prevVer,
        reason: `启动异常自动回滚: ${String(error?.message || error).slice(0, 140)}`,
        at: new Date().toISOString()
      }
    };
    writeOtaState(statePath, rolled);
    return prevDir;
  } catch {
    return baseDir;
  }
}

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
 * Installs a non-fatal process crash shield & maintains crash recovery + signed slot-based OTA hot updates.
 */
export function createDesktopRuntimeManager({
  rootDir,
  baseRootDir,
  homeDir,
  otaFixtureBytes,
  trustedPublicKeys = OFFICIAL_OTA_PUBLIC_KEYS,
  trustedNpmOrigins = DEFAULT_TRUSTED_NPM_ORIGINS,
  onProgress
}) {
  const baseDir = path.resolve(baseRootDir || process.env.EGRET_WING_BASE_DIR || rootDir);
  const otaSignatureRequiredReason =
    '拒绝应用未验签更新：更新包必须携带可信发布者签名（Ed25519）或来自官方可信注册表源。';
  const writesDisabledByEnv = process.env.EGRET_WING_DISABLE_OTA === '1';
  const fixturePatch = Buffer.isBuffer(otaFixtureBytes) ? Buffer.from(otaFixtureBytes) : null;
  fs.mkdirSync(homeDir, { recursive: true });
  const crashLogPath = path.join(homeDir, 'crash-guardian.log');
  const otaStatePath = path.join(homeDir, 'ota-state.json');
  const slotsRootDir = path.join(homeDir, 'ota', 'slots');
  const rollbackDir = path.join(homeDir, 'ota-rollback');

  const bootTime = Date.now();
  let shieldedExceptions = 0;
  let lastCrashSummary = null;
  // Held purely in server memory after cryptographic verification in checkHotUpdate; never trusted from client body.
  let verifiedCandidate = null;

  function packagedVersion(dir = rootDir) {
    try {
      const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      return typeof version === 'string' && /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version) ? version : null;
    } catch {
      return null;
    }
  }

  function basePackagedVersion() {
    return packagedVersion(baseDir) || packagedVersion(rootDir) || '1.0.0';
  }

  function readOtaState() {
    try {
      if (fs.existsSync(otaStatePath)) {
        return JSON.parse(fs.readFileSync(otaStatePath, 'utf8'));
      }
    } catch {}
    return {
      channel: 'stable',
      updateFeedUrl: process.env.EGRET_WING_UPDATE_URL || DEFAULT_NPM_PACKAGE_FEED,
      installedVersion: null,
      activeVersion: null,
      activeSlotDir: null,
      previousVersion: null,
      previousSlotDir: null,
      status: 'verified',
      trialAttempts: 0,
      lastCheckedAt: null,
      lastUpdatedAt: null,
      lastAutoRollback: null,
      hasRollback: fs.existsSync(path.join(rollbackDir, 'rollback.zip')),
      history: []
    };
  }

  function saveOtaState(next) {
    writeOtaState(otaStatePath, next);
    return next;
  }

  function readPkgVersion() {
    const state = readOtaState();
    const baseVer = basePackagedVersion();
    const candidate = state.activeVersion || state.installedVersion;
    if (candidate && compareSemverVersions(candidate, baseVer) > 0) return candidate;
    return packagedVersion(rootDir) || baseVer;
  }

  function hasActiveSlotRollback(ota = readOtaState()) {
    if (fixturePatch !== null) return fs.existsSync(path.join(rollbackDir, 'rollback.zip'));
    const baseVer = basePackagedVersion();
    const activeVer = ota.activeVersion || ota.installedVersion;
    return Boolean(activeVer && ota.activeSlotDir && compareSemverVersions(activeVer, baseVer) > 0);
  }

  function markBootVerified() {
    try {
      if (!fs.existsSync(otaStatePath)) return false;
      const state = readOtaState();
      if (
        state.activeSlotDir &&
        path.resolve(state.activeSlotDir) === path.resolve(rootDir) &&
        state.status === 'trial'
      ) {
        state.status = 'verified';
        state.trialAttempts = 0;
        saveOtaState(state);
        return true;
      }
    } catch {}
    return false;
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
    const releaseDir = path.join(baseDir, 'release');
    // The installer of the shipped package only: an invalid or missing version names no artifact.
    const version = packagedVersion(baseDir);
    const setupExe = version && path.join(releaseDir, `EgretWing-Setup-${version}-x64.exe`);
    const otaZip = version && path.join(releaseDir, `EgretWing-OTA-${version}.zip`);
    const portableExe = path.join(releaseDir, 'EgretWing-win-x64', 'EgretWing.exe');
    const tauriConf = path.join(baseDir, 'desktop', 'tauri', 'tauri.conf.json');
    const electronBuilder = path.join(baseDir, 'desktop', 'electron', 'electron-builder.yml');

    const setupBuilt = setupExe && fs.statSync(setupExe, { throwIfNoEntry: false })?.isFile();
    const otaBuilt = otaZip && fs.statSync(otaZip, { throwIfNoEntry: false })?.isFile();
    const portableBuilt = fs.existsSync(portableExe);

    return {
      releaseDir,
      windowsSetupExe: setupBuilt ? setupExe : null,
      windowsSetupSizeMb: setupBuilt ? Number((fs.statSync(setupExe).size / (1024 * 1024)).toFixed(2)) : 0,
      otaBundleZip: otaBuilt ? otaZip : null,
      otaBundleSizeMb: otaBuilt ? Number((fs.statSync(otaZip).size / (1024 * 1024)).toFixed(2)) : 0,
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
    const runningFromSlot = Boolean(ota.activeSlotDir && path.resolve(ota.activeSlotDir) === path.resolve(rootDir));
    const pendingSlotSwitch =
      Boolean(ota.activeSlotDir && path.resolve(ota.activeSlotDir) !== path.resolve(rootDir)) ||
      Boolean(!ota.activeSlotDir && path.resolve(baseDir) !== path.resolve(rootDir));
    const canWriteNow =
      !writesDisabledByEnv && (fixturePatch !== null || verifiedCandidate !== null || hasActiveSlotRollback(ota));
    return {
      appVersion: readPkgVersion(),
      baseVersion: basePackagedVersion(),
      runningFromOtaSlot: runningFromSlot,
      pendingRestart: pendingSlotSwitch,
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
        writesEnabled: canWriteNow,
        writeDisabledReason: writesDisabledByEnv
          ? '环境变量 EGRET_WING_DISABLE_OTA=1 已禁用应用热更新。'
          : canWriteNow
            ? ''
            : otaSignatureRequiredReason,
        hasRollback: !writesDisabledByEnv && hasActiveSlotRollback(ota)
      },
      artifacts
    };
  }

  function isTrustedNpmOrigin(feedUrl) {
    try {
      const origin = new URL(feedUrl).origin;
      const extra = process.env.EGRET_WING_TRUSTED_NPM_ORIGIN
        ? [new URL(process.env.EGRET_WING_TRUSTED_NPM_ORIGIN).origin]
        : [];
      return [...trustedNpmOrigins, ...extra].includes(origin);
    } catch {
      return false;
    }
  }

  function checkNodeEngineCompatibility(requiredNode) {
    if (!requiredNode) return true;
    const cleanReq = String(requiredNode).replace(/^[^0-9]*/, '');
    const curNode = process.versions.node;
    const reqMajor = Number(cleanReq.split('.')[0]) || 0;
    const curMajor = Number(curNode.split('.')[0]) || 0;
    if (reqMajor > 0 && curMajor > 0 && reqMajor !== curMajor) return false;
    return true;
  }

  async function downloadVerifiedBytes(url, npmArchive) {
    const maxBytes = npmArchive ? MAX_NPM_ARCHIVE_BYTES - 1 : MAX_OTA_ARCHIVE_BYTES;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), npmArchive ? 300_000 : 30_000);
    try {
      const res = await fetch(url, { signal: controller.signal, redirect: npmArchive ? 'error' : 'follow' });
      if (!res.ok) throw new Error(`下载热更新包失败 (HTTP ${res.status})`);
      const total = Number(res.headers.get('content-length')) || 0;
      if (total > maxBytes) throw new Error('热更新包超出大小安全上限');
      const reader = res.body?.getReader?.();
      if (!reader) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > maxBytes) throw new Error('热更新包超出大小安全上限');
        return buf;
      }
      const chunks = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > maxBytes) throw new Error('热更新包超出大小安全上限');
        chunks.push(value);
        if (typeof onProgress === 'function' && total > 0) {
          onProgress({
            phase: 'downloading',
            percent: Math.min(95, Math.round((received / total) * 85)),
            detail: `正在下载更新包 (${(received / (1024 * 1024)).toFixed(2)} MB)…`
          });
        }
      }
      return Buffer.concat(chunks, received);
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  async function checkHotUpdate({ customFeedUrl = '', channel = '' } = {}) {
    const ota = readOtaState();
    verifiedCandidate = null;
    const selectedChannel = channel || ota.channel || 'stable';
    const feedUrl = customFeedUrl || ota.updateFeedUrl || DEFAULT_NPM_PACKAGE_FEED;
    const checkedAt = new Date().toISOString();
    const curVer = readPkgVersion();

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6500);
      const res = await fetch(feedUrl, {
        signal: controller.signal,
        headers: { Accept: 'application/json' }
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const doc = await res.json();

      // Mode A: Official npm registry package metadata (`@egret/wing`)
      if (doc && typeof doc === 'object' && doc['dist-tags'] && doc.versions) {
        const tags = doc['dist-tags'] || {};
        const remoteVer = String(
          (selectedChannel === 'beta' ? tags.beta || tags.next || tags.latest : tags.latest) || curVer
        );
        const verMeta = doc.versions?.[remoteVer] || {};
        const dist = verMeta.dist || {};
        const tarballUrl = typeof dist.tarball === 'string' ? dist.tarball : '';
        const integrity = typeof dist.integrity === 'string' ? dist.integrity : '';
        const shasum = typeof dist.shasum === 'string' ? dist.shasum : '';
        const trustedOrigin =
          doc.name === '@egret/wing' &&
          verMeta.name === '@egret/wing' &&
          verMeta.version === remoteVer &&
          SLOT_VERSION.test(remoteVer) &&
          !res.redirected &&
          isTrustedNpmOrigin(feedUrl) &&
          tarballUrl &&
          new URL(tarballUrl).origin === new URL(feedUrl).origin &&
          decodeURIComponent(new URL(feedUrl).pathname).replace(/\/$/, '') === '/@egret/wing' &&
          decodeURIComponent(new URL(tarballUrl).pathname) === '/@egret/wing/-/wing-' + remoteVer + '.tgz' &&
          /^sha512-[A-Za-z0-9+/=]+$/.test(integrity);
        const nodeCompatible = checkNodeEngineCompatibility(verMeta.engines?.node);
        const updateAvailable = remoteVer !== curVer && compareSemverVersions(remoteVer, curVer) > 0;
        const sizeBytes = Number(dist.unpackedSize || 0);

        if (trustedOrigin && nodeCompatible && updateAvailable) {
          verifiedCandidate = {
            sourceKind: 'npm-tarball',
            version: remoteVer,
            channel: selectedChannel,
            downloadUrl: tarballUrl,
            integrity,
            shasum,
            sha256: '',
            sizeBytes,
            nodeEngine: String(verMeta.engines?.node || ''),
            notes: `来自官方 npm 注册表 (@egret/wing@${remoteVer}) · 更新应用与模板资源，复用本机 Node 运行时`
          };
        } else {
          verifiedCandidate = null;
        }

        return {
          ok: true,
          online: true,
          sourceKind: 'npm-registry',
          signatureVerified: Boolean(trustedOrigin),
          requiresFullInstaller: !nodeCompatible,
          currentVersion: curVer,
          latestVersion: remoteVer,
          updateAvailable,
          channel: selectedChannel,
          notes: !nodeCompatible
            ? `新版本 v${remoteVer} 需要 Node ${verMeta.engines?.node}，请下载完整安装包升级底座。`
            : trustedOrigin
              ? `官方可信注册表源已校验 (${integrity.slice(0, 18)}…) · 更新应用和模板，无需重新下载 Node 运行时`
              : '未在可信源白名单内的注册表地址，仅提供只读版本发现。',
          sha256: '',
          integrity: trustedOrigin ? integrity : '',
          sizeBytes,
          patchUrl: trustedOrigin && nodeCompatible && updateAvailable ? tarballUrl : '',
          checkedAt
        };
      }

      // Mode B: Signed OTA JSON Manifest (`wing-ota.json`)
      const manifest = doc || {};
      const remoteVer = String(manifest.version || curVer);
      const updateAvailable = remoteVer !== curVer && compareSemverVersions(remoteVer, curVer) > 0;
      const sigCheck = verifySignedOtaManifest(manifest, trustedPublicKeys);
      const nodeCompatible = checkNodeEngineCompatibility(manifest.nodeEngine);
      const rawPatchUrl = typeof manifest.patchUrl === 'string' ? manifest.patchUrl.trim() : '';
      let resolvedPatchUrl = '';
      if (sigCheck.ok && rawPatchUrl) {
        try {
          resolvedPatchUrl = new URL(rawPatchUrl, feedUrl).href;
        } catch {}
      }

      if (sigCheck.ok && nodeCompatible && resolvedPatchUrl && updateAvailable) {
        verifiedCandidate = {
          sourceKind: 'signed-zip',
          version: remoteVer,
          channel: manifest.channel || selectedChannel,
          downloadUrl: resolvedPatchUrl,
          sha256: String(manifest.sha256 || '').toLowerCase(),
          integrity: '',
          sizeBytes: Number(manifest.sizeBytes) || 0,
          files: Array.isArray(manifest.files) ? manifest.files : null,
          keyId: sigCheck.keyId,
          notes: manifest.notes || '包含白鹭 7 运行时与工作台体验更新'
        };
      } else {
        verifiedCandidate = null;
      }

      const sizeMb = manifest.sizeBytes ? `${(Number(manifest.sizeBytes) / (1024 * 1024)).toFixed(2)} MB` : '';
      return {
        ok: true,
        online: true,
        sourceKind: 'ota-manifest',
        signatureVerified: sigCheck.ok,
        signerKeyId: sigCheck.keyId || '',
        requiresFullInstaller: !nodeCompatible,
        currentVersion: curVer,
        latestVersion: remoteVer,
        updateAvailable,
        channel: manifest.channel || selectedChannel,
        notes: !nodeCompatible
          ? `新版本 v${remoteVer} 需要升级底层 Node 运行时 (${manifest.nodeEngine})，请下载完整安装包。`
          : sigCheck.ok
            ? `${manifest.notes || '包含白鹭 7 运行时与剧场体验优化'}${sizeMb ? `（轻量增量包 ${sizeMb}，免重下整包）` : ''}`
            : `${manifest.notes || '发现新版本'}（${sigCheck.reason}，在线写入已锁定）`,
        sha256: String(manifest.sha256 || ''),
        sizeBytes: Number(manifest.sizeBytes) || 0,
        patchUrl: sigCheck.ok && nodeCompatible && updateAvailable ? resolvedPatchUrl : '',
        checkedAt
      };
    } catch (err) {
      return {
        ok: true,
        online: false,
        signatureVerified: false,
        currentVersion: curVer,
        latestVersion: curVer,
        updateAvailable: false,
        channel: selectedChannel,
        notes: '未能读取更新清单。',
        checkedAt,
        offlineReason: err?.message || String(err)
      };
    }
  }

  function materializeOtaSlot(nextVer, filesMap) {
    if (!SLOT_VERSION.test(nextVer)) throw new Error('更新槽位版本不合法');
    fs.mkdirSync(slotsRootDir, { recursive: true });
    const stagingDir = path.join(
      slotsRootDir,
      `.staging-${nextVer}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
    );
    const finalSlotDir = path.join(slotsRootDir, nextVer);
    fs.mkdirSync(stagingDir);

    try {
      const writtenTopDirs = new Set();
      const touchedTemplates = new Set();
      for (const [rel, buf] of filesMap.entries()) {
        const top = rel.split('/')[0];
        writtenTopDirs.add(top);
        if (top === 'games' && rel.split('/').length >= 3) {
          touchedTemplates.add(rel.split('/')[1]);
        }
        const dest = path.join(stagingDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf, { flag: 'wx' });
      }

      // Ensure package.json exists in the slot with the target version stamped.
      const slotPkgPath = path.join(stagingDir, 'package.json');
      if (!fs.existsSync(slotPkgPath)) {
        const basePkgPath = path.join(baseDir, 'package.json');
        const basePkg = fs.existsSync(basePkgPath)
          ? JSON.parse(fs.readFileSync(basePkgPath, 'utf8'))
          : { name: '@egret/wing', type: 'module' };
        fs.writeFileSync(slotPkgPath, JSON.stringify({ ...basePkg, version: nextVer }, null, 2) + '\n', 'utf8');
      }

      // Zero-copy link heavy immutable base directories (`node_modules`, `vendor`, `games`, `public/brand`, etc.)
      linkOrCopyDirectory(path.join(baseDir, 'node_modules'), path.join(stagingDir, 'node_modules'));

      for (const appDirName of ['bin', 'server', 'dist']) {
        if (!writtenTopDirs.has(appDirName) && fs.existsSync(path.join(baseDir, appDirName))) {
          linkOrCopyDirectory(path.join(baseDir, appDirName), path.join(stagingDir, appDirName));
        }
      }

      if (!writtenTopDirs.has('vendor')) {
        linkOrCopyDirectory(path.join(baseDir, 'vendor'), path.join(stagingDir, 'vendor'));
      } else if (
        !fs.existsSync(path.join(stagingDir, 'vendor', 'egret-knowledge')) &&
        fs.existsSync(path.join(baseDir, 'vendor', 'egret-knowledge'))
      ) {
        linkOrCopyDirectory(
          path.join(baseDir, 'vendor', 'egret-knowledge'),
          path.join(stagingDir, 'vendor', 'egret-knowledge')
        );
      }

      // Official templates: link whole games/ when untouched, or link untouched templates & merge patched files!
      const baseGamesDir = path.join(baseDir, 'games');
      if (fs.existsSync(baseGamesDir)) {
        if (touchedTemplates.size === 0) {
          linkOrCopyDirectory(baseGamesDir, path.join(stagingDir, 'games'));
        } else {
          for (const entry of fs.readdirSync(baseGamesDir, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const tplId = entry.name;
            const baseTpl = path.join(baseGamesDir, tplId);
            const slotTpl = path.join(stagingDir, 'games', tplId);
            if (!touchedTemplates.has(tplId)) {
              linkOrCopyDirectory(baseTpl, slotTpl);
            } else {
              // Copy missing template assets from base without overwriting the newly patched files.
              fs.cpSync(baseTpl, slotTpl, { recursive: true, force: false });
            }
          }
        }
      }

      // Merge untouched `public/` subdirectories (such as `public/brand`, `public/vendor`, `public/runtime`)
      const basePublicDir = path.join(baseDir, 'public');
      if (fs.existsSync(basePublicDir)) {
        if (!writtenTopDirs.has('public')) {
          linkOrCopyDirectory(basePublicDir, path.join(stagingDir, 'public'));
        } else {
          for (const entry of fs.readdirSync(basePublicDir, { withFileTypes: true })) {
            const dst = path.join(stagingDir, 'public', entry.name);
            const src = path.join(basePublicDir, entry.name);
            if (!fs.existsSync(dst)) {
              if (entry.isDirectory()) linkOrCopyDirectory(src, dst);
              else fs.copyFileSync(src, dst);
            }
          }
        }
      }

      // Ensure `dist/vendor` and `dist/runtime/wing-sdk.mjs` mirror when `dist/` was partially updated.
      if (writtenTopDirs.has('dist')) {
        if (
          !fs.existsSync(path.join(stagingDir, 'dist', 'vendor')) &&
          fs.existsSync(path.join(baseDir, 'dist', 'vendor'))
        ) {
          linkOrCopyDirectory(path.join(baseDir, 'dist', 'vendor'), path.join(stagingDir, 'dist', 'vendor'));
        }
        const slotSdk = path.join(stagingDir, 'public', 'runtime', 'wing-sdk.mjs');
        const distSdk = path.join(stagingDir, 'dist', 'runtime', 'wing-sdk.mjs');
        if (fs.existsSync(slotSdk) && !fs.existsSync(distSdk)) {
          fs.mkdirSync(path.dirname(distSdk), { recursive: true });
          fs.copyFileSync(slotSdk, distSdk);
        }
      }

      renameDirectoryWithRetry(stagingDir, finalSlotDir);
      return finalSlotDir;
    } catch (err) {
      try {
        removeSlotDirectorySafe(stagingDir);
      } catch {}
      throw err;
    }
  }

  async function applyHotUpdate({ expectedSha256 = '', targetVersion = '' } = {}) {
    // Branch 1: In-memory offline fixture algorithm test compatibility
    if (fixturePatch) {
      const actualSha256 = crypto.createHash('sha256').update(fixturePatch).digest('hex');
      if (typeof expectedSha256 !== 'string' || actualSha256 !== expectedSha256.toLowerCase()) {
        throw new Error('热更新包 SHA-256 摘要不匹配');
      }
      const entries = unzipSync(fixturePatch);
      const entryNames = Object.keys(entries);
      if (!entryNames.length) throw new Error('热更新包为空');
      const safeEntries = [];
      for (const rel of entryNames) {
        const normalized = rel.replace(/\\/g, '/').replace(/^\/+/, '');
        if (!normalized || normalized.includes('..') || normalized.startsWith('games/')) {
          throw new Error(`拒绝不安全的热更新文件路径: ${rel}`);
        }
        safeEntries.push([normalized, entries[rel]]);
      }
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

    // Branch 2: Production signed / trusted-registry slot-based hot update
    if (writesDisabledByEnv) {
      throw Object.assign(new Error('应用热更新已被环境变量禁用'), {
        statusCode: 403,
        code: 'UPDATE_WRITES_DISABLED'
      });
    }
    if (!verifiedCandidate) {
      throw Object.assign(new Error(otaSignatureRequiredReason), {
        statusCode: 403,
        code: 'UPDATE_SIGNATURE_REQUIRED'
      });
    }
    const candidate = verifiedCandidate;
    if (targetVersion && targetVersion !== candidate.version) {
      throw Object.assign(new Error(`目标版本不匹配已验签清单 (${targetVersion} !== ${candidate.version})`), {
        statusCode: 400,
        code: 'UPDATE_VERSION_MISMATCH'
      });
    }
    if (candidate.sha256 && expectedSha256 && expectedSha256.toLowerCase() !== candidate.sha256) {
      throw Object.assign(new Error('请求的 SHA-256 摘要与已验签清单不一致'), {
        statusCode: 400,
        code: 'UPDATE_DIGEST_MISMATCH'
      });
    }

    const archiveBytes = await downloadVerifiedBytes(candidate.downloadUrl, candidate.sourceKind === 'npm-tarball');
    onProgress?.({ phase: 'verifying', percent: 88, detail: '正在校验数字签名与文件完整性账本…' });

    const filesMap = new Map();
    let verifiedDigest = '';

    if (candidate.sourceKind === 'npm-tarball') {
      const actualIntegrity = 'sha512-' + crypto.createHash('sha512').update(archiveBytes).digest('base64');
      if (actualIntegrity !== candidate.integrity) {
        throw new Error('注册表热更新包 SHA-512 完整性摘要不匹配，已拒绝安装');
      }
      if (candidate.shasum) {
        const actualSha1 = crypto.createHash('sha1').update(archiveBytes).digest('hex');
        if (actualSha1 !== candidate.shasum.toLowerCase()) {
          throw new Error('注册表热更新包 shasum 校验未通过');
        }
      }
      verifiedDigest = crypto.createHash('sha256').update(archiveBytes).digest('hex');
      for (const [rel, buf] of readWingNpmUpdate(archiveBytes, candidate.version)) {
        filesMap.set(rel, buf);
      }
    } else {
      const actualSha256 = crypto.createHash('sha256').update(archiveBytes).digest('hex');
      if (actualSha256 !== candidate.sha256) {
        throw new Error('热更新包 SHA-256 摘要不匹配，文件可能已损坏或被篡改');
      }
      verifiedDigest = actualSha256;
      const unzipped = unzipSync(new Uint8Array(archiveBytes));
      const rawEntries = Object.entries(unzipped).filter(([k]) => !k.endsWith('/'));
      if (!rawEntries.length) throw new Error('热更新包为空');

      const expectedLedger =
        Array.isArray(candidate.files) && candidate.files.length > 0
          ? new Map(
              candidate.files.map(f => [
                String(f.path || '').replace(/\\/g, '/'),
                { bytes: Number(f.bytes) || 0, sha256: String(f.sha256 || '').toLowerCase() }
              ])
            )
          : null;

      for (const [rawName, u8] of rawEntries) {
        const rel = normalizeOtaRelativePath(rawName);
        if (!rel || !isAdmittedOtaFile(rel)) {
          throw new Error(`拒绝不安全或不允许热更的文件路径: ${rawName}`);
        }
        const buf = Buffer.from(u8);
        if (expectedLedger) {
          const item = expectedLedger.get(rel);
          if (!item) throw new Error(`热更新包包含未在签名账本声明的文件: ${rel}`);
          const fileSha = crypto.createHash('sha256').update(buf).digest('hex');
          if (buf.length !== item.bytes || fileSha !== item.sha256) {
            throw new Error(`文件完整性校验失败: ${rel}`);
          }
          expectedLedger.delete(rel);
        }
        filesMap.set(rel, buf);
      }
      if (expectedLedger && expectedLedger.size > 0) {
        throw new Error(`热更新包缺失签名账本声明的文件: ${[...expectedLedger.keys()][0]}`);
      }
    }

    if (filesMap.size === 0) throw new Error('热更新包未包含有效应用层文件');
    onProgress?.({ phase: 'staging', percent: 94, detail: `正在原子构建版本槽位 v${candidate.version}…` });

    const prevVersion = readPkgVersion();
    const prevState = readOtaState();
    const finalSlotDir = materializeOtaSlot(candidate.version, filesMap);

    const nowIso = new Date().toISOString();
    const nextState = {
      ...prevState,
      channel: candidate.channel || prevState.channel || 'stable',
      installedVersion: candidate.version,
      activeVersion: candidate.version,
      activeSlotDir: finalSlotDir,
      previousVersion: prevState.activeSlotDir ? prevState.activeVersion : null,
      previousSlotDir: prevState.activeSlotDir || null,
      status: 'trial',
      trialAttempts: 0,
      lastUpdatedAt: nowIso,
      lastAutoRollback: null,
      hasRollback: true,
      history: [
        {
          from: prevVersion,
          to: candidate.version,
          sha256: verifiedDigest,
          fileCount: filesMap.size,
          slotDir: finalSlotDir,
          at: nowIso
        },
        ...(prevState.history || []).slice(0, 9)
      ]
    };
    saveOtaState(nextState);
    verifiedCandidate = null;

    // Prune older inactive slot directories keeping active + previous
    try {
      const keepDirs = new Set([finalSlotDir, nextState.previousSlotDir].filter(Boolean).map(p => path.resolve(p)));
      for (const entry of fs.readdirSync(slotsRootDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.staging-')) continue;
        const full = path.resolve(slotsRootDir, entry.name);
        if (!keepDirs.has(full)) removeSlotDirectorySafe(full);
      }
    } catch {}

    onProgress?.({ phase: 'ready', percent: 100, detail: `已就绪 v${candidate.version}，准备无缝切换服务…` });

    return {
      ok: true,
      previousVersion: prevVersion,
      installedVersion: candidate.version,
      slotDir: finalSlotDir,
      sha256: verifiedDigest,
      updatedFileCount: filesMap.size,
      hasRollback: true
    };
  }

  function rollbackHotUpdate() {
    if (fixturePatch) {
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

    if (writesDisabledByEnv) {
      throw Object.assign(new Error('应用热更新回滚已被环境变量禁用'), {
        statusCode: 403,
        code: 'UPDATE_WRITES_DISABLED'
      });
    }

    const ota = readOtaState();
    if (!hasActiveSlotRollback(ota)) {
      throw Object.assign(new Error(`${otaSignatureRequiredReason}（当前未运行已验签的热更新槽位，无需回滚）`), {
        statusCode: 403,
        code: 'UPDATE_ROLLBACK_UNAVAILABLE'
      });
    }

    const baseVer = basePackagedVersion();
    const canRestorePrevSlot =
      ota.previousSlotDir &&
      ota.previousVersion &&
      compareSemverVersions(ota.previousVersion, baseVer) > 0 &&
      fs.existsSync(path.join(ota.previousSlotDir, 'server', 'index.mjs'));

    const restoredVersion = canRestorePrevSlot ? ota.previousVersion : baseVer;
    const restoredSlotDir = canRestorePrevSlot ? path.resolve(ota.previousSlotDir) : null;

    saveOtaState({
      ...ota,
      installedVersion: restoredSlotDir ? restoredVersion : null,
      activeVersion: restoredSlotDir ? restoredVersion : null,
      activeSlotDir: restoredSlotDir,
      previousVersion: null,
      previousSlotDir: null,
      status: 'verified',
      trialAttempts: 0,
      hasRollback: Boolean(restoredSlotDir)
    });

    return {
      ok: true,
      restoredVersion,
      restoredToFactoryBase: !restoredSlotDir,
      slotDir: restoredSlotDir || baseDir
    };
  }

  return {
    getStatus,
    checkHotUpdate,
    markBootVerified,
    otaWriteDisabledReason: otaSignatureRequiredReason,
    applyHotUpdate,
    rollbackHotUpdate,
    recordShieldedError
  };
}

/**
 * Builds an OTA ZIP bundle and manifest. When `privateKeyPem` (Ed25519 PKCS#8 PEM) is provided,
 * produces a cryptographically signed manifest with per-file SHA-256 ledger that passes `verifySignedOtaManifest`.
 */
export function buildSignedHotUpdateBundle(
  filesMap,
  {
    version = '1.0.1',
    channel = 'stable',
    notes = '',
    minBaseVersion = '1.0.0',
    nodeEngine = '',
    publishedAt = new Date().toISOString(),
    privateKeyPem = ''
  } = {}
) {
  const zipEntries = {};
  const filesLedger = [];
  for (const relPath of Object.keys(filesMap).sort()) {
    const cleanRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const content = filesMap[relPath];
    const u8 = typeof content === 'string' ? strToU8(content) : new Uint8Array(content);
    zipEntries[cleanRel] = u8;
    filesLedger.push({
      path: cleanRel,
      bytes: u8.byteLength,
      sha256: crypto.createHash('sha256').update(u8).digest('hex')
    });
  }
  const zipBuf = Buffer.from(zipSync(zipEntries, { level: 6 }));
  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
  const manifest = {
    schemaVersion: 1,
    version,
    channel,
    notes,
    sha256,
    sizeBytes: zipBuf.length,
    minBaseVersion,
    nodeEngine,
    publishedAt,
    files: filesLedger,
    signature: '',
    keyId: ''
  };
  if (privateKeyPem) {
    const privKey = crypto.createPrivateKey(privateKeyPem);
    const pubKey = crypto.createPublicKey(privKey);
    const spkiDer = pubKey.export({ type: 'spki', format: 'der' });
    manifest.keyId = crypto.createHash('sha256').update(spkiDer).digest('hex').slice(0, 16);
    manifest.signature = crypto.sign(null, canonicalOtaManifestPayload(manifest), privKey).toString('base64');
  }
  return {
    zipBuffer: zipBuf,
    sha256,
    sizeBytes: zipBuf.length,
    fileCount: filesLedger.length,
    manifest
  };
}

/**
 * Collects the lightweight application layer of a built Wing directory (`package.json`, `bin/`, `server/`,
 * `dist/` UI assets, and `public/` runtime & stage HTML — excluding 80MB `node.exe`, 55MB `node_modules/`,
 * and 130MB unchanged template media) into a ~1.1 MB signed OTA update archive.
 */
export function packAppLayerHotUpdate(
  wingRootDir,
  { version = '', channel = 'stable', notes = '', privateKeyPem = '', patchUrl = '' } = {}
) {
  const root = path.resolve(wingRootDir);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const targetVer = version || pkg.version;
  const distIndex = path.join(root, 'dist', 'index.html');
  if (!fs.existsSync(distIndex)) {
    throw new Error('请先运行 npm --prefix Wing run build 生成前端产物后再打包 OTA 热更新包');
  }

  const filesMap = {};
  const addFile = (relPath, diskPath = path.join(root, relPath)) => {
    if (fs.existsSync(diskPath) && fs.statSync(diskPath).isFile()) {
      filesMap[relPath.replace(/\\/g, '/')] = fs.readFileSync(diskPath);
    }
  };
  const walkFolder = (relDir, predicate = () => true) => {
    const absDir = path.join(root, relDir);
    if (!fs.existsSync(absDir)) return;
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const childRel = `${relDir}/${entry.name}`;
      if (entry.isDirectory()) walkFolder(childRel, predicate);
      else if (entry.isFile() && predicate(childRel)) addFile(childRel);
    }
  };

  filesMap['package.json'] = Buffer.from(JSON.stringify({ ...pkg, version: targetVer }, null, 2) + '\n', 'utf8');
  walkFolder('bin', rel => rel.endsWith('.mjs'));
  walkFolder('server', rel => /\.(?:mjs|ts|json)$/.test(rel) || rel === 'server/mobile/worker.rs');
  addFile('dist/index.html');
  addFile('dist/runtime/wing-sdk.mjs');
  // The lightweight update inherits dist/vendor as a unit from the installed
  // engine. Keep these notices with the new formatter without shadowing it.
  for (const name of ['LICENSE.txt', 'THIRD-PARTY-NOTICES.md'])
    addFile('dist/notices/prettier/' + name, path.join(root, 'dist/vendor/prettier', name));
  walkFolder('dist/assets', rel => /\.(?:js|css)$/.test(rel));
  addFile('public/stage.html');
  addFile('public/mobile-play.html');
  walkFolder('public/runtime', rel => /\.(?:mjs|js|css|json)$/.test(rel));

  const built = buildSignedHotUpdateBundle(filesMap, {
    version: targetVer,
    channel,
    notes: notes || `Egret Wing v${targetVer} 轻量增量热更新包`,
    minBaseVersion: '1.0.0',
    nodeEngine: String(pkg.engines?.node || ''),
    privateKeyPem
  });
  if (patchUrl) built.manifest.patchUrl = patchUrl;
  return built;
}
