#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Official Egret website (`egret.com`) telemetry receiver and reporting CLI for Wing Desktop Edition.
 *
 * Single-file, zero-dependency HTTP receiver and aggregator:
 * 1. `POST /api/wing/telemetry`: validates and appends `project_create` and `project_export` events to daily JSONL
 *    files (`events-YYYY-MM-DD.jsonl` in UTC+8), recording `userId`, client `ip`, and OS name/version.
 * 2. `GET /api/wing/telemetry/health`: health probe for Nginx reverse proxy checks.
 * 3. `GET /api/wing/telemetry/stats`: deduplicates unique users and attributes project creations and exports per user.
 * 4. `--report`: prints plain-text or JSON reports directly on the server terminal.
 */
import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BODY_BYTES = 2048;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN_PATTERN = /^[a-z0-9._-]{1,48}$/i;
const SAFE_LABEL_PATTERN = /^[\w .(),/+:-]{1,80}$/;
const IP_PATTERN = /^[0-9a-fA-F:.]{2,45}$/;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

const CREATE_KINDS = new Set([
  'fork',
  'auto_fork',
  'spark',
  'guided',
  'import_egret5',
  'open_external',
  'resume_create',
  'gene_trial'
]);

const EXPORT_KINDS = new Set([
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

function shanghaiDay(timestampMs = Date.now()) {
  return new Date(timestampMs + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

function cleanOptionalToken(value, maxLen = 48) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length > maxLen || !TOKEN_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function cleanOptionalLabel(value, maxLen = 80) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') return null;
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (normalized.length > maxLen || !SAFE_LABEL_PATTERN.test(normalized)) return null;
  return normalized;
}

export function normalizeClientIp(rawIp = '') {
  let text = String(rawIp || '').trim();
  if (text.startsWith('::ffff:')) {
    const v4 = text.slice(7);
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(v4)) text = v4;
  }
  if (!text || !IP_PATTERN.test(text)) return 'unknown';
  return text;
}

export function validateTelemetryPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Payload must be a JSON object' };
  }
  if (raw.v !== 1) {
    return { ok: false, error: 'Unsupported schema version' };
  }
  const event = raw.event;
  if (event !== 'project_create' && event !== 'project_export') {
    return { ok: false, error: 'Unsupported event type' };
  }
  const kind = typeof raw.kind === 'string' ? raw.kind.trim() : '';
  const allowedKinds = event === 'project_create' ? CREATE_KINDS : EXPORT_KINDS;
  if (!allowedKinds.has(kind)) {
    return { ok: false, error: 'Unsupported event kind' };
  }
  const rawUserId = typeof raw.userId === 'string' && raw.userId.trim() ? raw.userId : raw.installId;
  const userId = typeof rawUserId === 'string' ? rawUserId.trim().toLowerCase() : '';
  if (!UUID_PATTERN.test(userId)) {
    return { ok: false, error: 'Invalid userId' };
  }

  const mode =
    raw.mode === undefined || raw.mode === '' ? '' : raw.mode === '2d' || raw.mode === '3d' ? raw.mode : null;
  if (mode === null) return { ok: false, error: 'Invalid project mode' };

  const target = cleanOptionalToken(raw.target, 24);
  const format = cleanOptionalToken(raw.format, 24);
  const runtime = cleanOptionalToken(raw.runtime, 24);
  const template = cleanOptionalToken(raw.template, 48);
  const wingVersion = cleanOptionalToken(raw.wingVersion, 32);
  const engineVersion = cleanOptionalToken(raw.engineVersion, 32);
  const platform = cleanOptionalToken(raw.platform, 24);
  const arch = cleanOptionalToken(raw.arch, 24);
  const osName = cleanOptionalLabel(raw.osName, 80);
  const osVersion = cleanOptionalLabel(raw.osVersion, 48);
  const osRelease = cleanOptionalLabel(raw.osRelease, 48);

  if (
    [target, format, runtime, template, wingVersion, engineVersion, platform, arch, osName, osVersion, osRelease].some(
      item => item === null
    )
  ) {
    return { ok: false, error: 'Invalid field format' };
  }

  return {
    ok: true,
    record: {
      v: 1,
      userId,
      event,
      kind,
      target,
      format,
      runtime,
      mode,
      template,
      osName,
      osVersion,
      osRelease,
      platform,
      arch,
      wingVersion,
      engineVersion
    }
  };
}

function isLoopbackAddress(addr = '') {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function clientIpOf(req, trustProxy) {
  const socketIp = req.socket?.remoteAddress || '';
  if (trustProxy && isLoopbackAddress(socketIp)) {
    const forwarded = String(req.headers['x-forwarded-for'] || '')
      .split(',')[0]
      .trim();
    if (forwarded) return normalizeClientIp(forwarded);
    const realIp = String(req.headers['x-real-ip'] || '').trim();
    if (realIp) return normalizeClientIp(realIp);
  }
  return normalizeClientIp(socketIp);
}

function tokensMatch(expected, candidate) {
  if (!expected || !candidate) return false;
  const a = Buffer.from(String(expected), 'utf8');
  const b = Buffer.from(String(candidate), 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function increment(map, key) {
  if (!key) return;
  map[key] = (map[key] || 0) + 1;
}

function addUserSet(mapOfSets, key, userId) {
  if (!key || !userId) return;
  let set = mapOfSets.get(key);
  if (!set) {
    set = new Set();
    mapOfSets.set(key, set);
  }
  set.add(userId);
}

function sortedCounts(obj) {
  return Object.fromEntries(Object.entries(obj).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

function sortedSetSizes(mapOfSets) {
  return sortedCounts(Object.fromEntries([...mapOfSets.entries()].map(([k, s]) => [k, s.size])));
}

export function formatOsDisplay(row) {
  const platArch = [row.platform, row.arch].filter(Boolean).join('-');
  const name = row.osName || '';
  const ver = row.osVersion || row.osRelease || '';
  if (name && ver) {
    const withVer = name.includes(ver) ? name : `${name} ${ver}`;
    return platArch ? `${withVer} (${platArch})` : withVer;
  }
  if (name) return platArch ? `${name} (${platArch})` : name;
  return platArch || 'unknown';
}

/**
 * Summarizes daily JSONL files, deduplicating unique users by `userId` and attributing creates and exports per user.
 */
export function summarizeTelemetryDir(
  dataDir,
  { days = 10, nowMs = Date.now(), userFilter = '', userLimit = 200 } = {}
) {
  const windowDays = Math.max(1, Math.min(365, Number(days) || 10));
  const normalizedFilter = String(userFilter || '')
    .trim()
    .toLowerCase();
  const dayList = [];
  for (let i = windowDays - 1; i >= 0; i--) {
    dayList.push(shanghaiDay(nowMs - i * 86_400_000));
  }

  const usersMap = new Map();
  const uniqueIps = new Set();
  const creatorsSet = new Set();
  const exportersSet = new Set();

  const createByKind = {};
  const createUsersByKind = new Map();
  const createByMode = {};
  const createByTemplate = {};

  const exportByKind = {};
  const exportByTarget = {};
  const exportUsersByTarget = new Map();
  const exportByRuntime = {};

  const usersByOs = new Map();
  const usersByPlatform = new Map();
  const usersByWingVersion = new Map();
  const usersByEngineVersion = new Map();

  let totalEvents = 0;
  let totalCreates = 0;
  let totalExports = 0;

  const daily = dayList.map(day => {
    const file = path.join(dataDir, `events-${day}.jsonl`);
    const dayUsers = new Set();
    const dayIps = new Set();
    let creates = 0;
    let exportsCount = 0;

    if (fs.existsSync(file)) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        if (!line) continue;
        let row;
        try {
          row = JSON.parse(line);
        } catch {
          continue;
        }
        if (!row || (row.event !== 'project_create' && row.event !== 'project_export')) continue;
        const uid = String(row.userId || row.installId || '')
          .trim()
          .toLowerCase();
        if (!uid) continue;
        if (normalizedFilter && !uid.startsWith(normalizedFilter)) continue;

        totalEvents++;
        dayUsers.add(uid);

        const ip = row.ip && row.ip !== 'unknown' ? String(row.ip) : '';
        if (ip) {
          uniqueIps.add(ip);
          dayIps.add(ip);
        }

        let profile = usersMap.get(uid);
        if (!profile) {
          profile = {
            userId: uid,
            firstSeenAt: row.at || '',
            lastSeenAt: row.at || '',
            daysSet: new Set(),
            lastIp: ip || 'unknown',
            ipsSet: new Set(),
            osName: row.osName || '',
            osVersion: row.osVersion || '',
            osRelease: row.osRelease || '',
            platform: row.platform || '',
            arch: row.arch || '',
            wingVersion: row.wingVersion || '',
            engineVersion: row.engineVersion || '',
            createTotal: 0,
            createByKind: {},
            createByMode: {},
            createByTemplate: {},
            exportTotal: 0,
            exportByTarget: {},
            exportByKind: {},
            exportByRuntime: {},
            recentEvents: []
          };
          usersMap.set(uid, profile);
        }

        profile.daysSet.add(day);
        if (row.at && (!profile.firstSeenAt || row.at < profile.firstSeenAt)) profile.firstSeenAt = row.at;
        if (row.at && (!profile.lastSeenAt || row.at >= profile.lastSeenAt)) {
          profile.lastSeenAt = row.at;
          if (ip) profile.lastIp = ip;
          if (row.osName) profile.osName = row.osName;
          if (row.osVersion) profile.osVersion = row.osVersion;
          if (row.osRelease) profile.osRelease = row.osRelease;
          if (row.platform) profile.platform = row.platform;
          if (row.arch) profile.arch = row.arch;
          if (row.wingVersion) profile.wingVersion = row.wingVersion;
          if (row.engineVersion) profile.engineVersion = row.engineVersion;
        }
        if (ip) profile.ipsSet.add(ip);

        if (normalizedFilter) {
          profile.recentEvents.push({
            at: row.at || '',
            ip: ip || 'unknown',
            event: row.event,
            kind: row.kind || '',
            target: row.target || '',
            format: row.format || '',
            runtime: row.runtime || '',
            mode: row.mode || '',
            template: row.template || ''
          });
          if (profile.recentEvents.length > 100) profile.recentEvents.shift();
        }

        if (row.event === 'project_create') {
          totalCreates++;
          creates++;
          creatorsSet.add(uid);
          const kindKey = row.kind || 'unknown';
          increment(createByKind, kindKey);
          addUserSet(createUsersByKind, kindKey, uid);
          increment(createByMode, row.mode || 'unknown');
          if (row.template) increment(createByTemplate, row.template);

          profile.createTotal++;
          increment(profile.createByKind, kindKey);
          if (row.mode) increment(profile.createByMode, row.mode);
          if (row.template) increment(profile.createByTemplate, row.template);
        } else {
          totalExports++;
          exportsCount++;
          exportersSet.add(uid);
          const kindKey = row.kind || 'unknown';
          const targetKey = row.target || row.kind || 'unknown';
          increment(exportByKind, kindKey);
          increment(exportByTarget, targetKey);
          addUserSet(exportUsersByTarget, targetKey, uid);
          if (row.runtime) increment(exportByRuntime, row.runtime);

          profile.exportTotal++;
          increment(profile.exportByTarget, targetKey);
          increment(profile.exportByKind, kindKey);
          if (row.runtime) increment(profile.exportByRuntime, row.runtime);
        }
      }
    }

    return {
      date: day,
      dau: dayUsers.size,
      uniqueIps: dayIps.size,
      projectCreates: creates,
      projectExports: exportsCount,
      totalEvents: creates + exportsCount
    };
  });

  // Classify OS and version counts by deduplicated user rather than raw event count.
  const allUsers = [...usersMap.values()]
    .sort((a, b) => (b.lastSeenAt || '').localeCompare(a.lastSeenAt || '') || a.userId.localeCompare(b.userId))
    .map(u => {
      const osDisplay = formatOsDisplay(u);
      const platKey = u.arch ? `${u.platform || 'unknown'}-${u.arch}` : u.platform || 'unknown';
      addUserSet(usersByOs, osDisplay, u.userId);
      addUserSet(usersByPlatform, platKey, u.userId);
      addUserSet(usersByWingVersion, u.wingVersion || 'unknown', u.userId);
      addUserSet(usersByEngineVersion, u.engineVersion || 'unknown', u.userId);

      const item = {
        userId: u.userId,
        firstSeenAt: u.firstSeenAt,
        lastSeenAt: u.lastSeenAt,
        activeDays: u.daysSet.size,
        lastIp: u.lastIp,
        ips: [...u.ipsSet],
        os: osDisplay,
        osName: u.osName,
        osVersion: u.osVersion,
        osRelease: u.osRelease,
        platform: u.platform,
        arch: u.arch,
        wingVersion: u.wingVersion,
        engineVersion: u.engineVersion,
        projectCreates: {
          total: u.createTotal,
          byKind: sortedCounts(u.createByKind),
          byMode: sortedCounts(u.createByMode),
          byOfficialTemplate: sortedCounts(u.createByTemplate)
        },
        projectExports: {
          total: u.exportTotal,
          byTarget: sortedCounts(u.exportByTarget),
          byKind: sortedCounts(u.exportByKind),
          byMobileRuntime: sortedCounts(u.exportByRuntime)
        }
      };
      if (normalizedFilter) item.recentEvents = u.recentEvents;
      return item;
    });

  const cap = Math.max(1, Math.min(2000, Number(userLimit) || 200));

  return {
    generatedAt: new Date(nowMs).toISOString(),
    timezone: 'Asia/Shanghai (UTC+8)',
    windowDays,
    fromDate: dayList[0],
    toDate: dayList[dayList.length - 1],
    ...(normalizedFilter ? { userFilter: normalizedFilter } : {}),
    totals: {
      uniqueDesktopUsers: allUsers.length,
      uniqueDesktopDevelopers: allUsers.length,
      uniqueCreatorUsers: creatorsSet.size,
      uniqueExporterUsers: exportersSet.size,
      uniqueIps: uniqueIps.size,
      projectCreates: totalCreates,
      projectExports: totalExports,
      totalEvents
    },
    projectCreates: {
      byKind: sortedCounts(createByKind),
      uniqueUsersByKind: sortedSetSizes(createUsersByKind),
      byMode: sortedCounts(createByMode),
      byOfficialTemplate: sortedCounts(createByTemplate)
    },
    projectExports: {
      byTarget: sortedCounts(exportByTarget),
      uniqueUsersByTarget: sortedSetSizes(exportUsersByTarget),
      byKind: sortedCounts(exportByKind),
      byMobileRuntime: sortedCounts(exportByRuntime)
    },
    environment: {
      uniqueUsersByOs: sortedSetSizes(usersByOs),
      uniqueUsersByPlatform: sortedSetSizes(usersByPlatform),
      uniqueUsersByWingVersion: sortedSetSizes(usersByWingVersion),
      uniqueUsersByEngineVersion: sortedSetSizes(usersByEngineVersion)
    },
    usersTotal: allUsers.length,
    usersShown: Math.min(allUsers.length, cap),
    users: allUsers.slice(0, cap),
    daily
  };
}

export function formatTelemetryReportText(summary) {
  const fmtMap = (obj, unit = '') => {
    const entries = Object.entries(obj || {});
    return entries.length ? entries.map(([k, v]) => `${k}: ${v}${unit}`).join('  |  ') : '（暂无数据）';
  };
  const fmtCountWithUsers = (counts, userCounts) => {
    const entries = Object.entries(counts || {});
    if (!entries.length) return '（暂无数据）';
    return entries.map(([k, v]) => `${k}: ${v} 次 (${userCounts?.[k] || 0} 人)`).join('  |  ');
  };

  const lines = [
    `========================================================================`,
    `白鹭引擎 7 · Wing 桌面版统计报表（近 ${summary.windowDays} 天：${summary.fromDate} ~ ${summary.toDate}）`,
    `生成时间：${summary.generatedAt}  |  统计时区：${summary.timezone}`,
    ...(summary.userFilter ? [`筛选用户：${summary.userFilter}`] : []),
    `========================================================================`,
    `【核心概览（独立用户已按 userId 严格去重）】`,
    `- 活跃桌面端独立用户数：${summary.totals.uniqueDesktopUsers} 人（来源独立 IP：${summary.totals.uniqueIps} 个）`,
    `  · 有创建项目行为：${summary.totals.uniqueCreatorUsers} 人  |  有发布构建行为：${summary.totals.uniqueExporterUsers} 人`,
    `- 累计创建项目总次数：${summary.totals.projectCreates} 次`,
    `- 累计发布构建总次数：${summary.totals.projectExports} 次`,
    ``,
    `【创建项目全局分布】`,
    `- 按创建方式：${fmtCountWithUsers(summary.projectCreates.byKind, summary.projectCreates.uniqueUsersByKind)}`,
    `- 按 2D / 3D：${fmtMap(summary.projectCreates.byMode, ' 次')}`,
    `- 官方模板热度：${fmtMap(summary.projectCreates.byOfficialTemplate, ' 次')}`,
    ``,
    `【发布构建（打包输出）全局分布】`,
    `- 按目标平台：${fmtCountWithUsers(summary.projectExports.byTarget, summary.projectExports.uniqueUsersByTarget)}`,
    `- 按输出类型：${fmtMap(summary.projectExports.byKind, ' 次')}`
  ];

  if (Object.keys(summary.projectExports.byMobileRuntime).length) {
    lines.push(`- 移动端运行时：${fmtMap(summary.projectExports.byMobileRuntime, ' 次')}`);
  }

  lines.push(``);
  lines.push(`【独立用户操作系统与版本分布（按去重人数）】`);
  lines.push(`- 操作系统版本：${fmtMap(summary.environment.uniqueUsersByOs, ' 人')}`);
  lines.push(`- Wing 版本：${fmtMap(summary.environment.uniqueUsersByWingVersion, ' 人')}`);
  lines.push(`- 引擎版本：${fmtMap(summary.environment.uniqueUsersByEngineVersion, ' 人')}`);
  lines.push(``);
  lines.push(`【独立用户行为归属明细（显示 ${summary.usersShown}/${summary.usersTotal} 人，按最近活跃排序）】`);
  if (!summary.users.length) {
    lines.push(`（暂无独立用户记录）`);
  } else {
    summary.users.forEach((u, idx) => {
      const ipExtra = u.ips.length > 1 ? ` (历史 IP 共 ${u.ips.length} 个: ${u.ips.join(', ')})` : '';
      lines.push(
        `${idx + 1}. 用户 ${u.userId} | 系统: ${u.os} | IP: ${u.lastIp}${ipExtra} | Wing ${u.wingVersion || '-'} / Engine ${u.engineVersion || '-'} | 活跃 ${u.activeDays} 天 (最近: ${u.lastSeenAt || '-'})`
      );
      const createDetail = u.projectCreates.total
        ? `${u.projectCreates.total} 次 [方式: ${fmtMap(u.projectCreates.byKind)}${Object.keys(u.projectCreates.byMode).length ? ' | 模式: ' + fmtMap(u.projectCreates.byMode) : ''}${Object.keys(u.projectCreates.byOfficialTemplate).length ? ' | 模板: ' + fmtMap(u.projectCreates.byOfficialTemplate) : ''}]`
        : '0 次';
      const exportDetail = u.projectExports.total
        ? `${u.projectExports.total} 次 [平台: ${fmtMap(u.projectExports.byTarget)} | 类型: ${fmtMap(u.projectExports.byKind)}]`
        : '0 次';
      lines.push(`   ├─ 创建项目: ${createDetail}`);
      lines.push(`   └─ 发布构建: ${exportDetail}`);
    });
  }

  lines.push(``);
  lines.push(`【逐日趋势（UTC+8）】`);
  lines.push(`日期          独立用户(DAU)   独立IP   创建项目   发布构建   总事件`);
  for (const row of summary.daily) {
    lines.push(
      `${row.date}    ${String(row.dau).padStart(8)}      ${String(row.uniqueIps).padStart(6)}     ${String(row.projectCreates).padStart(6)}     ${String(row.projectExports).padStart(6)}   ${String(row.totalEvents).padStart(6)}`
    );
  }
  return lines.join('\n') + '\n';
}

function readJsonBodyBounded(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    let settled = false;
    req.on('data', chunk => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(text));
      } catch {
        const err = new Error('Invalid JSON');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', err => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

export async function createOfficialTelemetryServer({
  host = process.env.EGRET_TELEMETRY_HOST || '127.0.0.1',
  port = Number(process.env.EGRET_TELEMETRY_PORT ?? 4790),
  dataDir = process.env.EGRET_TELEMETRY_DATA_DIR || path.resolve(process.cwd(), 'wing-telemetry-data'),
  adminToken = process.env.EGRET_TELEMETRY_TOKEN || '',
  trustProxy = process.env.EGRET_TELEMETRY_TRUST_PROXY !== '0',
  rateLimitPerMinute = Number(process.env.EGRET_TELEMETRY_RATE_LIMIT || 60),
  basePath = '/api/wing/telemetry',
  now = () => Date.now()
} = {}) {
  const resolvedDataDir = path.resolve(dataDir);
  fs.mkdirSync(resolvedDataDir, { recursive: true });
  const rateBuckets = new Map();

  function checkRateLimit(ipKey, nowMs) {
    const windowStart = Math.floor(nowMs / 60_000);
    if (rateBuckets.size > 4096) {
      for (const [k, v] of rateBuckets) {
        if (v.window < windowStart) rateBuckets.delete(k);
      }
    }
    const existing = rateBuckets.get(ipKey);
    if (!existing || existing.window !== windowStart) {
      rateBuckets.set(ipKey, { window: windowStart, count: 1 });
      return true;
    }
    if (existing.count >= rateLimitPerMinute) return false;
    existing.count++;
    return true;
  }

  function isStatsAuthorized(req, parsedUrl) {
    if (adminToken) {
      const authHeader = String(req.headers.authorization || '');
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const queryToken = parsedUrl.searchParams.get('token') || '';
      return tokensMatch(adminToken, bearer) || tokensMatch(adminToken, queryToken);
    }
    const proxied = Boolean(req.headers['x-forwarded-for'] || req.headers['x-real-ip']);
    return isLoopbackAddress(req.socket?.remoteAddress || '') && !proxied;
  }

  function sendJson(res, status, obj) {
    const body = Buffer.from(JSON.stringify(obj, null, 2) + '\n', 'utf8');
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': body.byteLength,
      'cache-control': 'no-store'
    });
    res.end(body);
  }

  const normalizedBase = basePath.replace(/\/+$/, '');

  const server = http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url || '/', 'http://localhost');
      const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

      if (pathname === `${normalizedBase}/health` && req.method === 'GET') {
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === `${normalizedBase}/stats` && req.method === 'GET') {
        if (!isStatsAuthorized(req, parsedUrl)) {
          sendJson(res, 403, { ok: false, error: 'Forbidden' });
          return;
        }
        const days = Number(parsedUrl.searchParams.get('days') || 10);
        const userFilter = parsedUrl.searchParams.get('user') || '';
        const userLimit = Number(parsedUrl.searchParams.get('limit') || 200);
        const summary = summarizeTelemetryDir(resolvedDataDir, {
          days,
          nowMs: now(),
          userFilter,
          userLimit
        });
        if (parsedUrl.searchParams.get('format') === 'text') {
          const text = Buffer.from(formatTelemetryReportText(summary), 'utf8');
          res.writeHead(200, {
            'content-type': 'text/plain; charset=utf-8',
            'content-length': text.byteLength,
            'cache-control': 'no-store'
          });
          res.end(text);
          return;
        }
        sendJson(res, 200, summary);
        return;
      }

      if (pathname === normalizedBase) {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
          return;
        }
        const contentLen = Number(req.headers['content-length'] || 0);
        if (contentLen > MAX_BODY_BYTES) {
          sendJson(res, 413, { ok: false, error: 'Payload too large' });
          return;
        }
        const nowMs = now();
        const day = shanghaiDay(nowMs);
        const ip = clientIpOf(req, trustProxy);

        if (!checkRateLimit(ip, nowMs)) {
          sendJson(res, 429, { ok: false, error: 'Too Many Requests' });
          return;
        }

        let payload;
        try {
          payload = await readJsonBodyBounded(req, MAX_BODY_BYTES);
        } catch (err) {
          sendJson(res, err?.statusCode || 400, { ok: false, error: err?.message || 'Bad Request' });
          return;
        }

        const checked = validateTelemetryPayload(payload);
        if (!checked.ok) {
          sendJson(res, 400, { ok: false, error: checked.error });
          return;
        }

        const entry = {
          at: new Date(nowMs).toISOString(),
          ip,
          ...checked.record
        };
        const outFile = path.join(resolvedDataDir, `events-${day}.jsonl`);
        await fs.promises.appendFile(outFile, JSON.stringify(entry) + '\n', 'utf8');

        res.writeHead(204, { 'cache-control': 'no-store' });
        res.end();
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Not Found' });
    } catch {
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: 'Internal Server Error' });
      } else {
        res.end();
      }
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });

  const addr = server.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : port;
  const urlHost = host === '::1' ? '[::1]' : host === '0.0.0.0' ? '127.0.0.1' : host;

  return {
    server,
    host,
    port: boundPort,
    dataDir: resolvedDataDir,
    endpoint: `http://${urlHost}:${boundPort}${normalizedBase}`,
    statsUrl: `http://${urlHost}:${boundPort}${normalizedBase}/stats`,
    summarize: (days = 10, extra = {}) => summarizeTelemetryDir(resolvedDataDir, { days, nowMs: now(), ...extra }),
    close: () => new Promise(resolve => server.close(() => resolve()))
  };
}

function readCliArg(args, prefix, fallback = '') {
  const hit = args.find(arg => arg.startsWith(`${prefix}=`));
  return hit ? hit.slice(prefix.length + 1) : fallback;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const dataDir =
    readCliArg(args, '--data-dir') ||
    process.env.EGRET_TELEMETRY_DATA_DIR ||
    path.resolve(process.cwd(), 'wing-telemetry-data');

  if (args.includes('--report')) {
    const days = Number(readCliArg(args, '--days', '10')) || 10;
    const userFilter = readCliArg(args, '--user', '');
    const userLimit = Number(readCliArg(args, '--limit', '200')) || 200;
    const summary = summarizeTelemetryDir(path.resolve(dataDir), { days, userFilter, userLimit });
    if (args.includes('--json')) {
      process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
    } else {
      process.stdout.write(formatTelemetryReportText(summary));
    }
  } else {
    const host = readCliArg(args, '--host', process.env.EGRET_TELEMETRY_HOST || '127.0.0.1');
    const port = Number(readCliArg(args, '--port', process.env.EGRET_TELEMETRY_PORT || '4790'));
    const adminToken = readCliArg(args, '--token', process.env.EGRET_TELEMETRY_TOKEN || '');
    const instance = await createOfficialTelemetryServer({ host, port, dataDir, adminToken });
    console.log(`📊 白鹭官网 Wing 桌面统计接收服务已启动`);
    console.log(`   接收地址: ${instance.endpoint}`);
    console.log(`   统计查询: ${instance.statsUrl}?days=10&format=text`);
    console.log(`   数据目录: ${instance.dataDir}`);
    const stop = async () => {
      await instance.close();
      process.exit(0);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  }
}
