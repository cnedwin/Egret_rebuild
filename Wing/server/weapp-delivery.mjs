// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { projectOnly, shippedAssets } from './art-weight.mjs';
import { validSegment } from './play-preview.mjs';
import { wechatDocument } from './weapp-assets.mjs';
import { exportWechatMiniGameZip } from './exporter.mjs';
import { readRelease, codeFacts } from './release-kit.mjs';
import { convertWechatPictures } from './weapp-images.mjs';
import { inspectWechatExport } from './weapp-inspection.mjs';
import { verifyWeappBundleInJsvmSandbox } from './weapp-adapter.mjs';
import { buildAndLaunchMiniGameDevTools } from './weapp-devtools.mjs';
import { OPEN_DATA_SOURCE } from './weapp-open-data.mjs';

// Work only on pictures referenced by the saved game. Never edit an artist's master,
// a shared template or a different target to make a WeChat-compatible file.
export const wechatArchive = options => miniGameArchive(options, 'wechat');
export const douyinArchive = options => miniGameArchive(options, 'douyin');

async function miniGameArchive(options, platform) {
  const { projectDir } = options;
  const images = Object.create(null);
  const base = path.join(fs.realpathSync(projectDir), 'assets');
  const shipped = shippedAssets(projectDir);
  // Iterating the set also visits newly linked assets, once each.
  for (const name of shipped) {
    const picture = /\.webp$/i.test(name);
    if ((!picture && !/\.(?:sheet|spine|bones)\.json$/i.test(name)) || projectOnly(name)) continue;
    if (!name.split('/').every(validSegment)) throw Error('Invalid WeChat asset reference');
    const source = fs.realpathSync(path.join(base, name));
    const relative = path.relative(base, source);
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
      throw Error(picture ? '图片超出工程资源目录' : '资源清单超出工程资源目录');
    }
    const bytes = fs.readFileSync(source);
    if (picture) images[name] = bytes;
    else wechatDocument(name, bytes, shipped);
  }
  const convertedImages = Object.keys(images).length ? await convertWechatPictures(images) : new Map();
  return exportWechatMiniGameZip({ ...options, platform, convertedImages });
}

function sourceHints(dir, inspection, target) {
  const release = readRelease(dir);
  const review = [];
  const domains = new Set();
  const register = url => {
    try {
      const value = new URL(url);
      if (['http:', 'https:', 'wss:', 'ws:'].includes(value.protocol)) domains.add(value.origin);
    } catch {}
  };
  if (release.analyticsUrl) register(release.analyticsUrl);
  for (const server of release.servers) register(server);
  let ad = false;
  let friends = false;
  // These are leads for an agent, not a proof of compatibility. Never send code,
  // query strings, request bodies, keys or account identifiers in these findings.
  function visit(relative) {
    const file = path.join(dir, relative);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat?.isDirectory()) {
      for (const child of fs.readdirSync(file).sort()) visit(relative + '/' + child);
    } else if (stat?.isFile() && /\.(?:js|mjs|ts|tsx)$/.test(relative) && !relative.endsWith('.d.ts')) {
      const code = fs.readFileSync(file, 'utf8');
      ad ||= codeFacts(code).ads;
      // The part that shows a ranking names these too, in every game that has it.
      friends ||=
        path.basename(relative) !== 'shared-canvas.ts' &&
        /\bshowSharedCanvas\s*\(|\.\s*getOpenDataContext\s*[?(]/.test(code);
      for (const hit of code.matchAll(
        /(?:fetch|new\s+WebSocket|url\s*:|\.open)\s*\(?\s*['"\x60]((?:https?|wss?):\/\/[^'"\s\x60]+)/gi
      ))
        register(hit[1]);
      for (const [kind, regex, fix] of [
        ['HOST', target === 'douyin' ? /\bwx\s*\./ : /\btt\s*\./, '发现其他平台接口，请核对平台分支和备用实现。'],
        [
          'DOM',
          /\b(?:document\.(?:querySelector|createElement\s*\(\s*['"](?:div|input|textarea)['"])|innerHTML\s*=|indexedDB\.|navigator\.serviceWorker)/,
          '检查网页控件与存储，优先使用引擎 UI 和游戏存档。'
        ],
        [
          'NATIVE',
          /\b(?:Android|webkit\.messageHandlers|jsb|NativeBridge|egretNative|RSDK|rsdk)\s*\./,
          '替换原生宿主调用，保留已有平台的实现。'
        ],
        [
          'NETWORK',
          /\b(?:new\s+WebSocket|XMLHttpRequest|(?:wx|tt)\.(?:connectSocket|uploadFile|downloadFile))\s*\(/,
          '核对小游戏网络接口、合法域名、隐私与断线重连。'
        ]
      ]) {
        const at = code.search(regex);
        if (at >= 0 && review.length < 24)
          review.push({ kind, path: relative, line: code.slice(0, at).split('\n').length, fix });
      }
    }
  }
  visit(fs.existsSync(path.join(dir, 'src/main.ts')) ? 'src' : 'game.mjs');
  if (ad && !release[target].rewardedAdUnit)
    inspection.findings.push({
      code: 'AD_UNIT',
      severity: 'warning',
      detail: '使用了激励视频，但未配置广告位',
      fix: '当前会直接发奖。正式运营前填写广告单元并核对失败分支。'
    });
  if (friends && !inspection.openData && !inspection.findings.some(finding => finding.code === 'OPEN_DATA'))
    inspection.findings.push({
      code: 'OPEN_DATA',
      severity: 'warning',
      detail: '游戏要显示好友排行，工程里没有绘制它的程序',
      fix: `把排行程序放进 ${OPEN_DATA_SOURCE}/，入口是 index.js。没有它时排行是空的。`
    });
  return {
    review,
    domains: [...domains].sort(),
    version: release.version,
    bridges: ['safeArea', 'touch', 'storage', 'visibility', 'vibration', 'shareMenu'],
    rewardedVideo: ad ? (release[target].rewardedAdUnit ? 'configured' : 'fallback') : 'unused'
  };
}

// Explicit prefetch and computed paths can start a download before the first
// interaction. Keep declared routing intact and price the observed load separately.
export function accountWechatStartup(inspection, report) {
  const early = new Set(report?.earlyPackages ?? []);
  const plan = inspection.loading;
  if (!plan || early.size === 0) return;
  const parts = plan.parts.filter(p => early.has(p.name));
  plan.early = { packages: parts.map(p => p.name), bytes: parts.reduce((n, p) => n + p.bytes, 0) };
  plan.cdn.files = plan.cdn.files.filter(f => !parts.some(p => f.path.startsWith(p.root)));
  plan.cdn.bytes = plan.cdn.files.reduce((n, f) => n + f.bytes, 0);
}

export const prepareWechat = (options, flags) => prepareMiniGame(options, 'wechat', flags);
export const prepareDouyin = (options, flags) => prepareMiniGame(options, 'douyin', flags);

async function prepareMiniGame(
  options,
  target,
  { build = false, launch = false, customCliPath = '', outputBaseDir } = {}
) {
  const bytes = await miniGameArchive(options, target);
  const inspection = inspectWechatExport(bytes, { delivery: true, platform: target });
  const platform = sourceHints(options.projectDir, inspection, target);
  const { id: projectId } = JSON.parse(fs.readFileSync(path.join(options.projectDir, 'wing.project.json'), 'utf8'));
  const base = { projectId, inspection, platform, bytes: bytes.length };
  if (build) {
    const result = await buildAndLaunchMiniGameDevTools({
      projectId: options.projectId ?? projectId,
      zipBuffer: bytes,
      outputBaseDir,
      platform: target,
      launch,
      customCliPath
    });
    accountWechatStartup(inspection, result.sandboxReport);
    return { ...base, ...result };
  }
  const report = await verifyWeappBundleInJsvmSandbox(bytes, target);
  accountWechatStartup(inspection, report);
  return { ...base, ok: report.ok === true, report };
}
