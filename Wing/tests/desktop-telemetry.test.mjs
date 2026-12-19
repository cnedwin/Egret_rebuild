// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createOfficialTelemetryServer,
  formatTelemetryReportText,
  validateTelemetryPayload
} from '../scripts/official-telemetry-server.mjs';
import { createDesktopTelemetry, DEFAULT_TELEMETRY_URL, detectHostOsInfo } from '../server/desktop-telemetry.mjs';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';

const FIXTURE_GAMES = path.join(ROOT_DIR, 'tests', 'fixtures', 'games');

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

test('non-desktop sessions, CI environments and opt-out flags send zero telemetry pings', async t => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-telemetry-guard-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const hostOs = detectHostOsInfo();
  assert.ok(hostOs.osName.length > 0);
  assert.ok(hostOs.osVersion.length > 0);
  assert.equal(hostOs.platform, process.platform);

  let calls = 0;
  const mockFetch = async () => {
    calls++;
    return new Response(null, { status: 204 });
  };

  // 1. Not a desktop shell -> inactive
  const cliTelemetry = createDesktopTelemetry({
    homeDir: path.join(tmpRoot, 'cli-home'),
    isDesktopShell: false,
    fetchImpl: mockFetch,
    env: {}
  });
  assert.equal(cliTelemetry.active, false);
  assert.equal(cliTelemetry.trackProjectCreate({ projectId: 'p1', kind: 'fork', mode: '2d' }), false);

  // 2. Desktop shell inside CI without explicit test endpoint -> inactive (never spams production egret.com)
  const ciTelemetry = createDesktopTelemetry({
    homeDir: path.join(tmpRoot, 'ci-home'),
    isDesktopShell: true,
    fetchImpl: mockFetch,
    env: { EGRET_WING_DESKTOP_SHELL: '1', CI: 'true' }
  });
  assert.equal(ciTelemetry.active, false);
  assert.equal(ciTelemetry.endpoint, DEFAULT_TELEMETRY_URL);

  // 3. Explicit environment opt-out -> inactive
  const optOutEnv = createDesktopTelemetry({
    homeDir: path.join(tmpRoot, 'optout-env'),
    isDesktopShell: true,
    telemetryUrl: 'http://127.0.0.1:4790/api/wing/telemetry',
    fetchImpl: mockFetch,
    env: { EGRET_WING_DESKTOP_SHELL: '1', EGRET_WING_TELEMETRY: '0' }
  });
  assert.equal(optOutEnv.active, false);

  // 4. Local telemetry.json file opt-out -> inactive
  const fileOptOutHome = path.join(tmpRoot, 'optout-file');
  fs.mkdirSync(fileOptOutHome, { recursive: true });
  fs.writeFileSync(path.join(fileOptOutHome, 'telemetry.json'), JSON.stringify({ enabled: false }), 'utf8');
  const optOutFile = createDesktopTelemetry({
    homeDir: fileOptOutHome,
    isDesktopShell: true,
    telemetryUrl: 'http://127.0.0.1:4790/api/wing/telemetry',
    fetchImpl: mockFetch,
    env: {}
  });
  assert.equal(optOutFile.trackProjectCreate({ projectId: 'p2', kind: 'fork', mode: '2d' }), false);
  assert.equal(calls, 0);
  assert.equal(fs.existsSync(path.join(tmpRoot, 'cli-home', 'telemetry.json')), false);

  // 5. Deleting telemetry.json and re-creating on the same machine + homeDir derives the exact same stable userId
  const stableHome = path.join(tmpRoot, 'stable-user-home');
  const instA = createDesktopTelemetry({
    homeDir: stableHome,
    isDesktopShell: true,
    telemetryUrl: 'http://127.0.0.1:4790/api/wing/telemetry',
    fetchImpl: mockFetch,
    env: {}
  });
  const idA = instA.getUserId();
  fs.rmSync(stableHome, { recursive: true, force: true });
  const instB = createDesktopTelemetry({
    homeDir: stableHome,
    isDesktopShell: true,
    telemetryUrl: 'http://127.0.0.1:4790/api/wing/telemetry',
    fetchImpl: mockFetch,
    env: {}
  });
  assert.equal(instB.getUserId(), idA);
});

test('desktop edition records OS version and client IP, deduplicates users and attributes creates/exports per user', async t => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-telemetry-e2e-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const dataDir = path.join(tmpRoot, 'official-data');
  const receiver = await createOfficialTelemetryServer({
    host: '127.0.0.1',
    port: 0,
    dataDir,
    adminToken: 'egret-admin-secret',
    rateLimitPerMinute: 50
  });
  t.after(() => receiver.close());

  const gamesRoot = path.join(tmpRoot, 'games');
  const homeDir = path.join(tmpRoot, 'wing-home-user-a');
  copyDirRecursive(path.join(FIXTURE_GAMES, 'catch-the-moon'), path.join(gamesRoot, 'lantern-bay-market'));
  const lanternMetaPath = path.join(gamesRoot, 'lantern-bay-market', 'wing.project.json');
  const lanternMeta = JSON.parse(fs.readFileSync(lanternMetaPath, 'utf8'));
  lanternMeta.id = 'lantern-bay-market';
  fs.writeFileSync(lanternMetaPath, JSON.stringify(lanternMeta, null, 2), 'utf8');

  copyDirRecursive(path.join(FIXTURE_GAMES, 'snow-shrine-3d'), path.join(gamesRoot, 'inkfeather-seven'));
  const officialMetaPath = path.join(gamesRoot, 'inkfeather-seven', 'wing.project.json');
  const officialMeta = JSON.parse(fs.readFileSync(officialMetaPath, 'utf8'));
  officialMeta.id = 'inkfeather-seven';
  fs.writeFileSync(officialMetaPath, JSON.stringify(officialMeta, null, 2), 'utf8');

  const freshExternalDir = path.join(tmpRoot, 'fresh-external-secret-title');
  fs.mkdirSync(freshExternalDir, { recursive: true });
  const existingExternalDir = path.join(tmpRoot, 'existing-external-game');
  copyDirRecursive(path.join(FIXTURE_GAMES, 'catch-the-moon'), existingExternalDir);

  // Simulate Nginx forwarding User A's real public IP (203.0.113.18)
  const proxyFetchUserA = (url, init = {}) =>
    fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        'x-forwarded-for': '203.0.113.18'
      }
    });

  const app = await createWingServer({
    gamesRoot,
    homeDir,
    port: 0,
    protectTemplates: true,
    isDesktopShell: true,
    telemetryUrl: receiver.endpoint,
    telemetryFetch: proxyFetchUserA
  });
  t.after(() => app.close());

  assert.equal(app.telemetry.active, true);
  const userAId = app.telemetry.getUserId();

  // User A: 4 project creations (2 forks, 1 auto_fork, 1 fresh open_external; re-opening existingExternalDir does not inflate)
  const forkOfficialRes = await fetch(`${app.url}/api/projects/inkfeather-seven/fork`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '我的机密商业游戏标题Alpha' })
  });
  assert.equal(forkOfficialRes.status, 200);
  const createdId = (await forkOfficialRes.json()).project.id;

  const forkUserRes = await fetch(`${app.url}/api/projects/${encodeURIComponent(createdId)}/fork`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '副本二号' })
  });
  assert.equal(forkUserRes.status, 200);

  const autoForkRes = await fetch(`${app.url}/api/projects/lantern-bay-market/tuning`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ values: {} })
  });
  assert.equal(autoForkRes.status, 200);

  assert.equal(
    (
      await fetch(`${app.url}/api/projects/open-external`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ folderPath: freshExternalDir })
      })
    ).status,
    200
  );
  assert.equal(
    (
      await fetch(`${app.url}/api/projects/open-external`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ folderPath: existingExternalDir })
      })
    ).status,
    200
  );

  // User A: 4 package / export outputs
  for (const route of [
    `/api/projects/${encodeURIComponent(createdId)}/export/source.zip`,
    `/api/projects/${encodeURIComponent(createdId)}/export/playable.html`,
    `/api/projects/${encodeURIComponent(createdId)}/export/wechat-minigame.zip`,
    `/api/projects/${encodeURIComponent(createdId)}/export/douyin-minigame.zip`
  ]) {
    const expRes = await fetch(`${app.url}${route}`);
    assert.equal(expRes.status, 200, route);
    const bytes = await expRes.arrayBuffer();
    assert.ok(bytes.byteLength > 100, route);
  }

  await app.telemetry.flush();

  // Simulate a second distinct user (User B on macOS 15.2 from IP 198.51.100.42) creating 1 project and exporting 2 Android builds
  const userBId = '880e8400-e29b-41d4-a716-446655440099';
  for (const evt of [
    { event: 'project_create', kind: 'spark', mode: '3d', target: '', runtime: '' },
    { event: 'project_export', kind: 'mobile_package', mode: '3d', target: 'android', runtime: 'native' },
    { event: 'project_export', kind: 'minigame_zip', mode: '3d', target: 'wechat', runtime: '' }
  ]) {
    const resB = await fetch(receiver.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-real-ip': '198.51.100.42'
      },
      body: JSON.stringify({
        v: 1,
        userId: userBId,
        ...evt,
        osName: 'macOS',
        osVersion: '15.2',
        osRelease: '24.2.0',
        platform: 'darwin',
        arch: 'arm64',
        wingVersion: '1.4.1',
        engineVersion: '7.3.1'
      })
    });
    assert.equal(resB.status, 204);
  }

  // Stats endpoint requires admin token
  assert.equal((await fetch(`${receiver.statsUrl}?days=10`)).status, 403);

  const statsRes = await fetch(`${receiver.statsUrl}?days=10`, {
    headers: { authorization: 'Bearer egret-admin-secret' }
  });
  assert.equal(statsRes.status, 200);
  const summary = await statsRes.json();

  // Global deduplication & totals across User A + User B
  assert.equal(summary.totals.uniqueDesktopUsers, 2);
  assert.equal(summary.totals.uniqueCreatorUsers, 2);
  assert.equal(summary.totals.uniqueExporterUsers, 2);
  assert.equal(summary.totals.uniqueIps, 2);
  assert.equal(summary.totals.projectCreates, 5);
  assert.equal(summary.totals.projectExports, 6);
  // Both User A and User B exported to WeChat -> 2 total exports from 2 unique users!
  assert.equal(summary.projectExports.byTarget.wechat, 2);
  assert.equal(summary.projectExports.uniqueUsersByTarget.wechat, 2);
  assert.equal(summary.projectExports.uniqueUsersByTarget.android, 1);

  // Per-user attribution: verify every create and export belongs accurately to User A vs User B
  const profileA = summary.users.find(u => u.userId === userAId);
  const profileB = summary.users.find(u => u.userId === userBId);
  assert.ok(profileA);
  assert.ok(profileB);

  assert.equal(profileA.lastIp, '203.0.113.18');
  assert.deepEqual(profileA.ips, ['203.0.113.18']);
  assert.ok(profileA.osName.length > 0);
  assert.ok(profileA.osVersion.length > 0);
  assert.equal(profileA.projectCreates.total, 4);
  assert.deepEqual(profileA.projectCreates.byKind, { fork: 2, auto_fork: 1, open_external: 1 });
  assert.deepEqual(profileA.projectCreates.byOfficialTemplate, { 'inkfeather-seven': 1, 'lantern-bay-market': 1 });
  assert.equal(profileA.projectExports.total, 4);
  assert.deepEqual(profileA.projectExports.byTarget, { web: 2, douyin: 1, wechat: 1 });

  assert.equal(profileB.lastIp, '198.51.100.42');
  assert.equal(profileB.os, 'macOS 15.2 (darwin-arm64)');
  assert.equal(profileB.projectCreates.total, 1);
  assert.deepEqual(profileB.projectCreates.byKind, { spark: 1 });
  assert.equal(profileB.projectExports.total, 2);
  assert.deepEqual(profileB.projectExports.byTarget, { android: 1, wechat: 1 });
  assert.deepEqual(profileB.projectExports.byMobileRuntime, { native: 1 });

  // Single-user drill-down query (?user=880e8400)
  const singleRes = await fetch(`${receiver.statsUrl}?days=10&user=880e8400`, {
    headers: { authorization: 'Bearer egret-admin-secret' }
  });
  assert.equal(singleRes.status, 200);
  const singleSummary = await singleRes.json();
  assert.equal(singleSummary.totals.uniqueDesktopUsers, 1);
  assert.equal(singleSummary.users[0].recentEvents.length, 3);

  const textRes = await fetch(`${receiver.statsUrl}?days=10&format=text`, {
    headers: { authorization: 'Bearer egret-admin-secret' }
  });
  assert.equal(textRes.status, 200);
  const reportText = await textRes.text();
  assert.match(reportText, /活跃桌面端独立用户数：2 人（来源独立 IP：2 个）/);
  assert.match(reportText, /203\.0\.113\.18/);
  assert.match(reportText, /macOS 15\.2 \(darwin-arm64\)/);
  assert.equal(
    reportText.replace(/生成时间：\S+/, '生成时间：<iso>'),
    formatTelemetryReportText(summary).replace(/生成时间：\S+/, '生成时间：<iso>')
  );

  // Verify raw stored JSONL never leaks authored project titles, custom IDs or local folder names
  const jsonlFiles = fs.readdirSync(dataDir).filter(f => f.endsWith('.jsonl'));
  assert.equal(jsonlFiles.length, 1);
  const rawJsonl = fs.readFileSync(path.join(dataDir, jsonlFiles[0]), 'utf8');
  assert.doesNotMatch(rawJsonl, /我的机密商业游戏标题Alpha/);
  assert.doesNotMatch(rawJsonl, /fresh-external-secret-title/);
  assert.doesNotMatch(rawJsonl, new RegExp(createdId));
  assert.match(rawJsonl, /203\.0\.113\.18/);
});

test('official receiver enforces schema whitelist, body size cap and rate limit, and offline outage never blocks Wing', async t => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-telemetry-resilience-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  assert.equal(validateTelemetryPayload({ v: 1, event: 'unknown' }).ok, false);
  assert.equal(
    validateTelemetryPayload({
      v: 1,
      event: 'project_create',
      kind: 'fork',
      userId: 'not-a-uuid'
    }).ok,
    false
  );

  const receiver = await createOfficialTelemetryServer({
    host: '127.0.0.1',
    port: 0,
    dataDir: path.join(tmpRoot, 'data'),
    rateLimitPerMinute: 2
  });

  // Method check
  assert.equal((await fetch(receiver.endpoint)).status, 405);

  // Oversized payload -> 413
  const hugeRes = await fetch(receiver.endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pad: 'x'.repeat(3000) })
  });
  assert.equal(hugeRes.status, 413);

  // Valid payload x2 -> 204, 3rd within same minute -> 429 rate limited
  const validBody = JSON.stringify({
    v: 1,
    userId: '550e8400-e29b-41d4-a716-446655440000',
    event: 'project_create',
    kind: 'spark',
    mode: '3d',
    osName: 'Windows 11 Pro',
    osVersion: '10.0.26100',
    osRelease: '10.0.26100',
    platform: 'win32',
    arch: 'x64',
    wingVersion: '1.4.1',
    engineVersion: '7.3.1',
    injectedSecretField: 'should-be-dropped'
  });
  assert.equal(
    (
      await fetch(receiver.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: validBody
      })
    ).status,
    204
  );
  assert.equal(
    (
      await fetch(receiver.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: validBody
      })
    ).status,
    204
  );
  assert.equal(
    (
      await fetch(receiver.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: validBody
      })
    ).status,
    429
  );

  const deadEndpoint = receiver.endpoint;
  await receiver.close();

  // Wing Desktop must work fast and cleanly even when the official website receiver is completely unreachable
  const gamesRoot = path.join(tmpRoot, 'games');
  copyDirRecursive(path.join(FIXTURE_GAMES, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'));
  const app = await createWingServer({
    gamesRoot,
    homeDir: path.join(tmpRoot, 'home'),
    port: 0,
    protectTemplates: true,
    isDesktopShell: true,
    telemetryUrl: deadEndpoint,
    telemetryTimeoutMs: 300
  });
  t.after(() => app.close());

  const forkRes = await fetch(`${app.url}/api/projects/catch-the-moon/fork`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '断网环境下照常创作' })
  });
  assert.equal(forkRes.status, 200);
  const { project } = await forkRes.json();

  const zipRes = await fetch(`${app.url}/api/projects/${encodeURIComponent(project.id)}/export/source.zip`);
  assert.equal(zipRes.status, 200);
  await app.telemetry.flush();

  // Deployment script must keep LF line endings so copying from Windows to Linux never fails with /bin/bash^M
  const deployScript = fs.readFileSync(new URL('../scripts/deploy-official-telemetry.sh', import.meta.url), 'utf8');
  assert.equal(deployScript.includes('\r'), false);
  assert.match(deployScript, /official-telemetry-server\.mjs/);
  assert.match(deployScript, /MemoryMax=128M/);
});
