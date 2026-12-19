// SPDX-License-Identifier: Apache-2.0
/**
 * Lightweight, non-blocking telemetry reporter for Egret Wing Desktop Edition.
 *
 * Principles:
 * 1. Active only inside the Wing desktop shell (`EGRET_WING_DESKTOP_SHELL=1`); silent in CLI, web and CI/test runs.
 * 2. Reports only `project_create` and `project_export` lifecycle events tied to a stable, deduplicated `userId`.
 * 3. Includes host OS name and version/build (`osName`, `osVersion`, `osRelease`, `platform`, `arch`).
 * 4. Never sends authored project titles, custom IDs, local paths, prompts, source code or credentials.
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeJsonDurable } from './durable-file.mjs';

export const DEFAULT_TELEMETRY_URL = 'https://www.egret.com/api/wing/telemetry';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_TOKEN = /^[a-z0-9._-]{1,48}$/i;
const DISABLED_VALUES = new Set(['0', 'false', 'off', 'no']);

const ALLOWED_CREATE_KINDS = new Set([
  'fork',
  'auto_fork',
  'spark',
  'guided',
  'import_egret5',
  'open_external',
  'resume_create',
  'gene_trial'
]);

const ALLOWED_EXPORT_KINDS = new Set([
  'source_zip',
  'playable_html',
  'minigame_zip',
  'minigame_devtools',
  'minigame_preview',
  'minigame_build',
  'mobile_zip',
  'mobile_package',
  'bones_zip',
  'cli_export'
]);

function cleanToken(value, maxLen = 48) {
  const text = String(value ?? '')
    .trim()
    .slice(0, maxLen);
  return SAFE_TOKEN.test(text) ? text : '';
}

function cleanLabel(value, maxLen = 80) {
  return String(value ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

let cachedHostOs = null;

/**
 * Reads host OS name and version/build without spawning child processes.
 */
export function detectHostOsInfo() {
  if (cachedHostOs) return cachedHostOs;
  const platform = cleanToken(process.platform, 24) || 'unknown';
  const arch = cleanToken(process.arch, 24) || 'unknown';
  const osRelease = cleanLabel(os.release?.() || '', 48);
  const rawOsVer = cleanLabel(os.version?.() || '', 80);

  let osName = '';
  let osVersion = osRelease;

  if (platform === 'win32') {
    if (rawOsVer) {
      osName = rawOsVer;
    } else {
      const build = Number(osRelease.split('.')[2] || 0);
      osName = build >= 22000 ? 'Windows 11' : 'Windows 10';
    }
    osVersion = osRelease;
  } else if (platform === 'darwin') {
    osName = 'macOS';
    try {
      const plistPath = '/System/Library/CoreServices/SystemVersion.plist';
      if (fs.existsSync(plistPath)) {
        const plist = fs.readFileSync(plistPath, 'utf8');
        const nameHit = /<key>ProductName<\/key>\s*<string>([^<]+)<\/string>/.exec(plist);
        const verHit = /<key>ProductUserVisibleVersion<\/key>\s*<string>([^<]+)<\/string>/.exec(plist);
        if (nameHit?.[1]) osName = cleanLabel(nameHit[1], 48);
        if (verHit?.[1]) osVersion = cleanLabel(verHit[1], 32);
      }
    } catch {}
  } else if (platform === 'linux') {
    osName = 'Linux';
    try {
      if (fs.existsSync('/etc/os-release')) {
        const text = fs.readFileSync('/etc/os-release', 'utf8');
        const pretty = /^PRETTY_NAME="?([^"\r\n]+)"?$/m.exec(text);
        const verId = /^VERSION_ID="?([^"\r\n]+)"?$/m.exec(text);
        if (pretty?.[1]) osName = cleanLabel(pretty[1], 64);
        if (verId?.[1]) osVersion = cleanLabel(verId[1], 32);
      }
    } catch {}
  } else {
    osName = rawOsVer || platform;
  }

  cachedHostOs = Object.freeze({
    platform,
    arch,
    osName: osName || platform,
    osVersion: osVersion || osRelease || 'unknown',
    osRelease: osRelease || 'unknown'
  });
  return cachedHostOs;
}

function readMachineSeed() {
  for (const file of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try {
      if (fs.existsSync(file)) {
        const id = fs.readFileSync(file, 'utf8').trim();
        if (id) return id;
      }
    } catch {}
  }
  try {
    return [process.platform, process.arch, os.hostname(), os.homedir()].join('|');
  } catch {
    return '';
  }
}

/**
 * Derives a deterministic UUID v4-shaped identifier from stable machine traits and the Wing home path,
 * persisted to `telemetry.json` so reinstalls or OTA updates on the same device do not inflate unique user counts.
 */
function deriveStableUserId(homeDir) {
  const seed = readMachineSeed();
  if (!seed && !homeDir) return randomUUID();
  const bytes = Buffer.from(
    createHash('sha256')
      .update(`egret-wing-desktop-user-v1:${seed}:${homeDir ? path.resolve(homeDir) : ''}`)
      .digest()
      .subarray(0, 16)
  );
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function isAllowedEndpoint(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname.toLowerCase())) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function createDesktopTelemetry({
  homeDir,
  isDesktopShell,
  telemetryUrl,
  enabled,
  wingVersion = '',
  defaultEngineVersion = '',
  officialTemplates = [],
  fetchImpl = globalThis.fetch,
  timeoutMs = 3000,
  env = process.env
} = {}) {
  const desktopActive = Boolean(isDesktopShell ?? env.EGRET_WING_DESKTOP_SHELL === '1');
  const envToggle = String(env.EGRET_WING_TELEMETRY ?? '')
    .trim()
    .toLowerCase();
  const explicitEndpoint = String(telemetryUrl || env.EGRET_WING_TELEMETRY_URL || '').trim();
  const endpoint = explicitEndpoint || DEFAULT_TELEMETRY_URL;
  const automatedEnv = Boolean(env.CI || env.GITHUB_ACTIONS || env.NODE_TEST_CONTEXT);
  const officialSet = new Set(Array.isArray(officialTemplates) ? officialTemplates : []);

  const active =
    enabled !== false &&
    !DISABLED_VALUES.has(envToggle) &&
    desktopActive &&
    (Boolean(explicitEndpoint) || !automatedEnv) &&
    typeof fetchImpl === 'function' &&
    isAllowedEndpoint(endpoint);

  let cachedState = null;
  const reportedProjects = new Set();
  const inFlight = new Set();

  function loadOrCreateState() {
    if (cachedState) return cachedState;
    const stateFile = homeDir ? path.join(homeDir, 'telemetry.json') : '';
    if (stateFile) {
      try {
        if (fs.existsSync(stateFile)) {
          const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
          if (raw && raw.enabled === false) {
            cachedState = { enabled: false, userId: '' };
            return cachedState;
          }
          const savedId = typeof raw?.userId === 'string' ? raw.userId : raw?.installId;
          if (typeof savedId === 'string' && UUID_PATTERN.test(savedId)) {
            cachedState = { enabled: true, userId: savedId.toLowerCase() };
            return cachedState;
          }
        }
      } catch {}
    }
    const userId = deriveStableUserId(homeDir);
    cachedState = { enabled: true, userId };
    if (stateFile) {
      try {
        fs.mkdirSync(path.dirname(stateFile), { recursive: true });
        writeJsonDurable(
          stateFile,
          {
            schemaVersion: 1,
            enabled: true,
            userId,
            installId: userId,
            createdAt: new Date().toISOString()
          },
          { keepPrevious: false }
        );
      } catch {}
    }
    return cachedState;
  }

  function sendEvent(event, payload) {
    if (!active) return false;
    const state = loadOrCreateState();
    if (!state.enabled || !state.userId) return false;
    const hostOs = detectHostOsInfo();

    const body = JSON.stringify({
      v: 1,
      event,
      kind: payload.kind,
      target: payload.target || '',
      format: payload.format || '',
      runtime: payload.runtime || '',
      mode: payload.mode === '3d' ? '3d' : payload.mode === '2d' ? '2d' : '',
      template: payload.template || '',
      wingVersion: cleanToken(payload.wingVersion || wingVersion, 32),
      engineVersion: cleanToken(payload.engineVersion || defaultEngineVersion, 32),
      platform: hostOs.platform,
      arch: hostOs.arch,
      osName: hostOs.osName,
      osVersion: hostOs.osVersion,
      osRelease: hostOs.osRelease,
      userId: state.userId,
      installId: state.userId
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(200, Number(timeoutMs) || 3000));
    timer.unref?.();

    const task = Promise.resolve()
      .then(() =>
        fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'user-agent': `EgretWing-Desktop/${cleanToken(wingVersion, 32) || '1.0.0'}`
          },
          body,
          redirect: 'error',
          signal: controller.signal
        })
      )
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
      });

    inFlight.add(task);
    task.finally(() => inFlight.delete(task));
    return true;
  }

  function trackProjectCreate({ projectId = '', kind = '', mode = '', engineVersion = '', sourceId = '' } = {}) {
    if (!active) return false;
    const safeKind = ALLOWED_CREATE_KINDS.has(kind) ? kind : '';
    if (!safeKind) return false;
    const dedupeKey = String(projectId || '').trim();
    if (dedupeKey) {
      if (reportedProjects.has(dedupeKey)) return false;
      if (reportedProjects.size >= 512) {
        const oldest = reportedProjects.values().next().value;
        if (oldest !== undefined) reportedProjects.delete(oldest);
      }
      reportedProjects.add(dedupeKey);
    }
    const template = officialSet.has(sourceId) ? sourceId : '';
    return sendEvent('project_create', {
      kind: safeKind,
      mode,
      template,
      engineVersion
    });
  }

  function trackProjectExport({
    kind = '',
    target = '',
    format = '',
    runtime = '',
    mode = '',
    engineVersion = ''
  } = {}) {
    if (!active) return false;
    const safeKind = ALLOWED_EXPORT_KINDS.has(kind) ? kind : '';
    if (!safeKind) return false;
    return sendEvent('project_export', {
      kind: safeKind,
      target: cleanToken(target, 24),
      format: cleanToken(format, 24),
      runtime: cleanToken(runtime, 24),
      mode,
      engineVersion
    });
  }

  async function flush() {
    await new Promise(resolve => setImmediate(resolve));
    while (inFlight.size) {
      await Promise.allSettled([...inFlight]);
    }
  }

  return {
    get active() {
      return active;
    },
    endpoint,
    getUserId: () => (active ? loadOrCreateState().userId : ''),
    trackProjectCreate,
    trackProjectExport,
    flush
  };
}
