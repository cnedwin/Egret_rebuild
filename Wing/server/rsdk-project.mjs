// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import { engineVersionOfDir } from './engine-versions.mjs';
import { checkedIcon, mobileSettings, nativeIcon, mobileProject } from './mobile-project.mjs';
import { projectServers, readRelease, validateMobileIdentity } from './release-kit.mjs';
import { onlineProblem } from './egs-release.mjs';
import { nativeProject, validateMetadata } from './native-project.mjs';
import { tuningSpec } from './rsdk-tuning.mjs';
import { parseIosSettings } from './mobile/ios.mjs';
import { assetPlan } from './mobile/ios-asset-packs.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const sdkFile = 'runtime-sdk/project/wing-session.mjs';

export function mobileRuntime(value = 'native') {
  if (value !== 'native' && value !== 'h5') throw new Error('请选择 --runtime native 或 --runtime h5');
  return value;
}

// The original 1.4.0 player rejects even flat Wing games during native preparation.
// Match both shipped files on disk. A local fix may keep the original kit.json.
const rejectedKit =
  '官方 RSDK 1.4.0 会在原生准备时拒绝 Wing 工程。请将 EGRET_RSDK_ROOT 指向解压后的 RSDK 1.4.1 根目录并重启 Wing。已导出的工程含适配器副本，请保留原件，从 Wing 源工程重新导出到新目录。';

function kitFingerprint(file) {
  return sha(fs.readFileSync(file));
}

function affectedKit(dir, kit, fingerprint) {
  return (
    kit.version === '1.4.0' &&
    kit.engineVersion === '7.7.0' &&
    kit.sourceCommit === '60d246d0c9d3d60414a23a8a9aef29a9e246a5e0' &&
    fingerprint(path.join(dir, 'runtime-sdk/project/game-capabilities.mjs')) ===
      '4da0c96ebeec511255890f05663841931c64b8a0f8355363dd35fbb75d42375b' &&
    fingerprint(path.join(dir, 'runtime-sdk/project/native-world3d-helpers.mjs')) ===
      '5fb039ef56f0c361ff464476964c1378e0d95832c36534ca3d7a348cb7f9221f'
  );
}

const mismatchedKit = '工程引擎与 RSDK 套件版本不匹配。请切换到配套版本后重试。';

export function resolveKit(
  target,
  env,
  { engineVersion, checkout = path.resolve(import.meta.dirname, '../..'), fingerprint = kitFingerprint } = {}
) {
  const home = env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing');
  const choices = env.EGRET_RSDK_ROOT
    ? [env.EGRET_RSDK_ROOT]
    : [checkout, path.join(home, 'rsdk', target), path.join(home, 'rsdk')];
  // Never search inside the opened game for executable build tools.
  const builder = {
    android: 'android/player/build-aar.mjs',
    ios: 'ios/package-game.py',
    harmonyos: 'harmonyos/prepare.mjs',
    pc: 'desktop/package.mjs'
  }[target];
  if (typeof builder !== 'string') return { issue: needKit };
  let issue = needKit;
  let expected = engineVersion;
  for (const dir of choices) {
    if (
      !path.isAbsolute(dir) ||
      !fs.existsSync(path.join(dir, sdkFile)) ||
      !fs.existsSync(path.join(dir, 'runtime-sdk', builder))
    )
      continue;
    try {
      const manifest = path.join(dir, 'kit.json');
      const kit = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : undefined;
      if (kit !== undefined && kit?.platform !== target) continue;
      if (expected && (kit ? kit.engineVersion : sourceEngine(dir)) !== expected) {
        if (issue === needKit) issue = mismatchedKit;
        continue;
      }
      if (target !== 'pc' && kit && affectedKit(dir, kit, fingerprint)) {
        // A doctor without a project must not substitute a kit for another engine.
        expected = kit.engineVersion;
        issue = rejectedKit;
        continue;
      }
      return { root: dir };
    } catch {
      // Ignore incomplete installations. An explicit path is always the only candidate.
    }
  }
  return { issue };
}

export function installedKit(target, env) {
  return resolveKit(target, env).root;
}

export const needKit =
  '找不到适用于 Wing 的 RSDK。请使用配套引擎源码，或将 EGRET_RSDK_ROOT 指向已解压的原生套件根目录。';

// Bind the application identity and its tuning scope to the exported bytes.
// This detects editing and mismatched kits. Only build projects you trust.
function inventory(entries, receipt) {
  const { schema, target, runtime, engine, appId, name, version, versionCode, orientation, iconSha256 } = receipt;
  const identity = {
    schema,
    target,
    runtime,
    engine,
    appId,
    name,
    version,
    versionCode,
    orientation,
    iconSha256,
    tuning: receipt.tuning,
    servers: receipt.servers
  };
  const rows = Object.keys(entries)
    .sort()
    .map(key => [key, entries[key].length, sha(entries[key])]);
  return { sha256: sha(json({ identity, rows })), bytes: rows.reduce((size, row) => size + row[1], 0) };
}

function readFile(dir, name) {
  const file = path.join(dir, name);
  if (!fs.readdirSync(dir).includes(name) || !fs.lstatSync(file).isFile())
    throw new Error('原生工程文件缺失或含链接：' + name);
  return fs.readFileSync(file);
}

function validPath(key) {
  return key
    .split('/')
    .every(
      s =>
        /^[A-Za-z0-9_][\w.-]*$/.test(s) &&
        !s.endsWith('.') &&
        !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s)
    );
}

function sourceEngine(root) {
  const info = path.join(root, 'Wing/vendor/studio-engine.json');
  return fs.existsSync(info) && JSON.parse(fs.readFileSync(info, 'utf8')).version;
}

export function nativeEngine(options) {
  if (!options.portable) return options.engineVersion || engineVersionOfDir(options.vendorDir);
  if (fs.existsSync(path.join(options.projectDir, 'wing-mobile.json')))
    return JSON.parse(readFile(options.projectDir, 'wing-mobile.json')).engine;
}

function checkVersion(root, selected) {
  const manifest = path.join(root, 'kit.json');
  const version = fs.existsSync(manifest)
    ? JSON.parse(fs.readFileSync(manifest, 'utf8')).engineVersion
    : sourceEngine(root);
  if (!version || version !== selected) throw new Error(mismatchedKit);
}

// ZIP export uses the matching local kit even when signing tools are absent.
export function nativeExportIssue(target, engineVersion, env = process.env) {
  return resolveKit(target, env, { engineVersion }).issue;
}

// Only declarative inputs cross the Wing / RSDK boundary. Never copy a native
// source tree, a certificate or an executable from the user's project.
export function iosInputs(projectDir, portable = false) {
  const entries = Object.create(null);
  const fail = () => {
    throw new Error('请检查 native/ios 下的普通文件和路径大小写。隐私清单与分包配置各限 1 MiB，插件配置限 64 KiB。');
  };
  function find(dir, name, limit) {
    const aliases = fs.readdirSync(dir).filter(item => item.toLowerCase() === name.toLowerCase());
    if (!aliases.length) return;
    if (aliases.length !== 1 || aliases[0] !== name) fail();
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file);
    if (!limit) {
      if (!stat.isDirectory()) fail();
      return file;
    }
    if (!stat.isFile() || stat.nlink !== 1 || !stat.size || stat.size > limit) fail();
    const bytes = fs.readFileSync(file);
    if (bytes.length !== stat.size) fail();
    entries['game/native/ios/' + name] = bytes;
  }
  if (!fs.lstatSync(projectDir).isDirectory()) fail();
  const native = find(projectDir, 'native');
  if (!native) return entries;
  const ios = find(native, 'ios');
  if (portable && (fs.readdirSync(native).length !== 1 || !ios)) fail();
  if (ios) {
    find(ios, 'asset-packs.json', 1048576);
    assetPlan(entries);
    find(ios, 'PrivacyInfo.xcprivacy', 1048576);
    find(ios, 'plugins.json', 65536);
    find(ios, 'network.json', 65536);
    if (portable && fs.readdirSync(ios).length !== Object.keys(entries).length) fail();
    const config = entries['game/native/ios/plugins.json'];
    if (config) iosPlugins(config);
  }
  return entries;
}

// Native targets only use reviewed, data-only services. The RSDK packager
// independently validates these fields, entitlement grants and signed files.
export function iosPlugins(bytes) {
  if (!bytes) return [];
  const hasKeys = (value, keys) =>
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key));
  const ids = list =>
    Array.isArray(list) &&
    list.length <= 100 &&
    new Set(list).size === list.length &&
    list.every(item => typeof item === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(item));
  const service = {
    gameCenter: data =>
      hasKeys(data, ['leaderboardIDs', 'achievementIDs']) && ids(data.leaderboardIDs) && ids(data.achievementIDs),
    storeKit: data => hasKeys(data, ['productIDs']) && ids(data.productIDs) && data.productIDs.length > 0,
    signInWithApple: data => hasKeys(data, [])
  };
  try {
    const data = parseIosSettings(bytes);
    const plugins = Object.keys(data)
      .filter(key => key !== 'schemaVersion')
      .sort();
    if (data.schemaVersion === 1 && plugins.every(key => Object.hasOwn(service, key) && service[key](data[key])))
      return plugins;
  } catch {}
  throw new Error('请检查 native/ios/plugins.json 的格式、服务设置和产品标识。');
}

function readGame(dir, includeNetwork, hasIcon) {
  const entries = Object.create(null);
  function collect(folder, base, depth) {
    if (depth > 16 || !fs.lstatSync(folder).isDirectory()) throw new Error('原生工程目录不可包含链接');
    for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!validPath(item.name)) throw new Error('无效的 RSDK 输出路径');
      if (base === 'game' && item.name.toLowerCase() === 'native') {
        Object.assign(entries, iosInputs(folder, true));
        continue;
      }
      const name = base + '/' + item.name;
      if (item.isDirectory()) collect(path.join(folder, item.name), name, depth + 1);
      else if (item.isFile()) entries[name] = fs.readFileSync(path.join(folder, item.name));
      else throw new Error('原生工程目录不可包含链接');
    }
  }
  if (!fs.readdirSync(dir).includes('game')) throw new Error('缺少 RSDK game 目录');
  collect(path.join(dir, 'game'), 'game', 0);
  if (includeNetwork) entries['network.json'] = readFile(dir, 'network.json');
  if (hasIcon) entries['icon.png'] = readFile(dir, 'icon.png');
  return entries;
}

/** Whether a package lists servers: those that the game names, and the one of its tuning updates. */
export const reachesServers = receipt => Boolean(receipt.tuning || receipt.servers);

function settings({ name, appId, version, versionCode, orientation }) {
  validateMobileIdentity({ appId, versionCode });
  if (
    !appId ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 50 ||
    /[\x00-\x1f\x7f$"\\]/.test(name) ||
    typeof version !== 'string' ||
    !/^[1-9]\d{0,3}(?:\.(?:0|[1-9]\d?)){2}$/.test(version) ||
    !['landscape', 'portrait'].includes(orientation)
  )
    throw new Error('请检查原生游戏名称、版本、方向和应用标识');
  return { name, appId, version, versionCode, orientation };
}

// CLI-only trusted input. Do not copy an arbitrary source tree into a ZIP or distribute
// the surrounding IDE directory. RSDK validates and bundles the actual entry and assets.
function portableInput({ projectDir, appId, version, versionCode, iconPath }, target, root) {
  if (fs.existsSync(path.join(projectDir, 'wing-mobile.json'))) {
    const record = JSON.parse(readFile(projectDir, 'wing-mobile.json'));
    if (record.schema !== 2 || record.target !== target || record.runtime !== 'native')
      throw new Error('请使用目标平台对应的 Wing 原生工程');
    const entries = readGame(projectDir, reachesServers(record), !!record.iconSha256);
    checkVersion(root, record.engine);
    if (record.iconSha256 && (!checkedIcon(entries['icon.png']) || sha(entries['icon.png']) !== record.iconSha256))
      throw new Error('原生工程图标已改变');
    if (inventory(entries, record).sha256 !== record.sha256) throw new Error('导出的原生内容已改变，请重新导出');
    settings(record);
    if (target === 'ios') assetPlan(entries, true);
    // Only the packager may provide evidence that a CDN directory was built.
    delete record.assetPacks;
    return { entries, receipt: record };
  }
  if (target === 'ios') iosInputs(projectDir);
  const descriptor = readFile(projectDir, 'project.json');
  const project = JSON.parse(descriptor);
  const manifest = settings({
    name: project.name,
    appId: appId || 'org.example.game' + sha(descriptor).slice(0, 12),
    version: version || '1.0.0',
    versionCode: versionCode ?? 1,
    orientation: project.orientation || (project.height > project.width ? 'portrait' : 'landscape')
  });
  const icon = iconPath ? readFile(path.dirname(iconPath), path.basename(iconPath)) : null;
  if (icon && !checkedIcon(icon)) throw new Error('请提供 1024 × 1024 不透明 PNG 图标。');
  return {
    entries: icon ? { 'icon.png': icon } : {},
    directDir: projectDir,
    receipt: {
      ...manifest,
      schema: 2,
      runtime: 'native',
      target,
      entry: project.portableEntry ?? project.script,
      descriptorSha256: sha(descriptor),
      iconSha256: icon ? sha(icon) : undefined
    }
  };
}

export async function releaseProject(options, target, runtime, env = process.env) {
  if (mobileRuntime(runtime) === 'h5') return mobileProject(options, target);
  // Native Wing boot has no EGS transport yet. Never deliver a game with its required endpoints silently missing.
  if (!options.portable) {
    const { egs } = readRelease(options.projectDir);
    if (egs) throw new Error(onlineProblem(egs) || 'Wing 原生导出尚未接入 EGS，请改用网页或小游戏。');
  }
  const engineVersion = nativeEngine(options);
  const { root: rsdkRoot, issue } = resolveKit(target, env, {
    engineVersion: target === 'pc' ? undefined : engineVersion
  });
  if (issue) throw new Error(issue);
  if (options.portable) return portableInput(options, target, rsdkRoot);
  checkVersion(rsdkRoot, engineVersion);
  validateMetadata(options.projectDir);
  const meta = mobileSettings(options.projectDir);
  const tuning = tuningSpec(options.projectDir, meta),
    servers = projectServers(options.projectDir);
  const game = await nativeProject({ ...options, rsdkRoot, tuningSpec: tuning }, target);
  const icon = nativeIcon(options.projectDir);
  const entries = Object.create(null);
  for (const [key, value] of Object.entries(game.entries)) {
    if (!validPath(key)) throw new Error('无效的 RSDK 输出路径');
    entries['game/' + key] = value;
  }
  if (target === 'ios') {
    Object.assign(entries, iosInputs(options.projectDir));
    assetPlan(entries, true);
  }
  if (icon) entries['icon.png'] = icon;
  if (tuning)
    entries['game/rsdk-tuning-runtime.mjs'] = fs.readFileSync(new URL('./rsdk-tuning-runtime.mjs', import.meta.url));
  if (tuning || servers.length) {
    entries['network.json'] = json({
      schemaVersion: 2,
      origins: [...new Set([...servers, ...(tuning ? [new URL(tuning.url).origin] : [])])],
      webSocketRedirects: 'reject'
    });
    const manifest = JSON.parse(entries['game/project.json']);
    if (!manifest.nativeCapabilities.required.includes('network')) manifest.nativeCapabilities.required.push('network');
    entries['game/project.json'] = json(manifest);
  }
  const receipt = {
    ...game.receipt,
    ...meta,
    schema: 2,
    icon: icon ? 'project' : 'default',
    iconSha256: icon ? sha(icon) : undefined,
    ...(tuning && { tuning: { url: tuning.url, keys: Object.keys(tuning.limits) } }),
    ...(servers.length && { servers })
  };
  Object.assign(receipt, inventory(entries, receipt));
  entries['wing-mobile.json'] = json(receipt);
  entries['README.md'] = Buffer.from(
    '# Wing · RSDK\n\nThe game/ folder contains a portable RSDK project. Run this command from the extracted folder with a matching kit. Select the distribution format and signing team before shipping.\n\n在解压目录中使用配套 RSDK 构建。正式发布前请核对签名和构建格式。\n\n    egret-wing mobile build ' +
      target +
      ' . --runtime native --format ' +
      { ios: 'simulator', android: 'apk', harmonyos: 'hap', pc: 'folder' }[target] +
      ' --out ../output\n'
  );
  return { entries, receipt };
}

export async function releaseZip(options, target, runtime) {
  const { entries } = await releaseProject(options, target, runtime);
  return Buffer.from(zipSync(entries, { level: 6 }));
}

// The two owned paths move together or roll back. Changes to IDE siblings are retained.
export function syncNative(dir, { entries, receipt }, writeNew) {
  const base = fs.realpathSync.native(dir);
  const meta = 'wing-mobile.json';
  const old = JSON.parse(readFile(base, meta));
  if (
    [
      'runtime',
      'schema',
      'target',
      'appId',
      'name',
      'version',
      'versionCode',
      'orientation',
      'iconSha256',
      'engine'
    ].some(key => old[key] !== receipt[key]) ||
    JSON.stringify([old.tuning, old.servers]) !== JSON.stringify([receipt.tuning, receipt.servers])
  )
    throw new Error('应用配置已改变，请导出到新目录');
  const actual = inventory(readGame(base, reachesServers(old), !!old.iconSha256), old).sha256;
  if (actual !== old.sha256) throw new Error('原生游戏文件已有手工修改，已保留原文件');
  if (actual === receipt.sha256) return false;
  const stage = fs.mkdtempSync(path.join(base, '.wing-stage-'));
  const next = path.join(stage, 'next');
  let keep = false;
  const moved = [];
  try {
    writeNew(next, entries);
    for (const name of ['game', meta]) {
      const dest = path.join(base, name),
        prev = path.join(stage, name);
      fs.renameSync(dest, prev);
      moved.push([dest, prev]);
      fs.renameSync(path.join(next, name), dest);
    }
    return true;
  } catch (error) {
    keep = true;
    for (const [dest, prev] of moved.reverse()) {
      if (fs.existsSync(dest)) fs.renameSync(dest, path.join(next, path.basename(dest)));
      fs.renameSync(prev, dest);
    }
    keep = false;
    throw error;
  } finally {
    if (!keep) fs.rmSync(stage, { recursive: true, force: true });
  }
}
