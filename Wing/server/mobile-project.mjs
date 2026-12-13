// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';
import { engineVersionOfDir } from './engine-versions.mjs';
import { exportPlayableHtml } from './exporter.mjs';
import { gameIcon, readRelease, validateMobileIdentity } from './release-kit.mjs';
import { decodePng } from './motionforge/lib/png.mjs';
import { androidProject } from './mobile/android.mjs';
import { harmonyosProject } from './mobile/harmonyos.mjs';
import { iosProject } from './mobile/ios.mjs';

const projects = new Map([
  ['android', androidProject],
  ['ios', iosProject],
  ['harmonyos', harmonyosProject]
]);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function mobileSettings(projectDir) {
  const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'wing.project.json'), 'utf8'));
  const release = readRelease(projectDir);
  const { appId, versionCode } = validateMobileIdentity(release.mobile);
  const name = release.name.zh || release.name.en || project.title;
  if (typeof name !== 'string' || !name.trim() || name.length > 50 || /[\x00-\x1f\x7f$"\\]/.test(name))
    throw new Error('请在上架信息填写 1 至 50 个字符的应用名称，去掉控制符、美元符、双引号和反斜线');
  if (!/^[1-9]\d{0,3}(\.(0|[1-9]\d?)){2}$/.test(release.version))
    throw new Error('移动端版本号须为三段数字，例如 1.0.0。首段为 1 至 9999，后两段为 0 至 99');
  const id = String(project.id || path.basename(projectDir));
  return {
    appId: appId || 'org.example.game' + hash(id).slice(0, 12),
    name,
    version: release.version,
    versionCode,
    orientation:
      project.aspect === '9:16' || (!project.aspect && project.height > project.width) ? 'portrait' : 'landscape'
  };
}

// Native catalogs share one square PNG. A web icon in another format stays in the game.
export function nativeIcon(dir) {
  const icon = gameIcon(dir);
  if (icon.mime === 'image/png') return checkedIcon(icon.bytes);
}

export function checkedIcon(b) {
  if (b.length > 8 * 1024 * 1024 || b.length < 24 || b.readUInt32BE(16) !== 1024 || b.readUInt32BE(20) !== 1024) return;
  try {
    const { width, height, data } = decodePng(b);
    if (width !== 1024 || height !== 1024) return;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return;
    return b;
  } catch {
    return;
  }
}

export async function mobileProject(options, target) {
  const generate = projects.get(target);
  if (!generate) throw new Error('未知移动平台');
  const settings = mobileSettings(options.projectDir);
  const iconPng = nativeIcon(options.projectDir);
  const html = await exportPlayableHtml({ ...options, offlineApp: true });
  if (Buffer.byteLength(html) > 128 * 1024 * 1024)
    throw new Error('离线游戏超过 128 MiB，请先优化大型资源或改用 RSDK 原生工程');
  const files = generate({ ...settings, html, iconPng });
  const entries = Object.create(null);
  let page;
  for (const [key, value] of Object.entries(files)) {
    if (!/^[a-zA-Z0-9_@./+-]+$/.test(key) || key.split('/').some(p => !p || p === '.' || p === '..'))
      throw new Error('无效工程路径');
    if (key === 'index.html' || key.endsWith('/index.html')) page = key;
    entries[key] = Buffer.from(value);
  }
  if (!page || !entries[page].equals(Buffer.from(html))) throw new Error('离线页面未写入工程');
  const receipt = {
    schema: 1,
    runtime: 'h5',
    target,
    ...settings,
    page,
    engine: options.engineVersion || engineVersionOfDir(options.vendorDir),
    icon: iconPng ? 'project' : 'default',
    iconSha256: iconPng ? hash(iconPng) : undefined,
    sha256: hash(entries[page]),
    bytes: entries[page].length
  };
  entries['wing-mobile.json'] = Buffer.from(JSON.stringify(receipt, null, 2) + '\n');
  return { entries, receipt };
}

export async function mobileZip(options, target) {
  const { entries } = await mobileProject(options, target);
  return Buffer.from(zipSync(entries, { level: 6 }));
}
