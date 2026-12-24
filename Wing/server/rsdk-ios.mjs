// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { iosInputs, iosPlugins, reachesServers } from './rsdk-project.mjs';
import { invalidIosReceipt as fail, iosFailure, readIosRecord, verifyIosEvidence } from './mobile/ios-evidence.mjs';
import { iosTools, parseIosSettings } from './mobile/ios.mjs';
import { assetPlan, verifyAssetPacks } from './mobile/ios-asset-packs.mjs';

export function rsdkIosTools({ format, env }) {
  const { missing } = iosTools({ format: ['archive', 'app-store'].includes(format) ? 'ipa' : format, env });
  if (process.platform === 'darwin' && !fs.existsSync('/usr/bin/python3'))
    missing.push('请安装 Xcode 命令行工具中的 Python 3。');
  return { missing, ready: missing.length === 0 };
}

function projectNetwork(bytes) {
  if (!bytes) return;
  try {
    const profile = parseIosSettings(bytes);
    if (
      profile?.schemaVersion === 2 &&
      profile.webSocketRedirects === 'reject' &&
      Object.keys(profile).length === 3 &&
      Array.isArray(profile.origins) &&
      profile.origins.length > 0 &&
      profile.origins.length <= 32 &&
      profile.origins.every(origin => {
        const url = new URL(origin);
        return ['https:', 'wss:'].includes(url.protocol) && url.origin === origin && url.port !== '0';
      })
    )
      return profile;
  } catch {}
  throw new Error('请检查 native/ios/network.json，使用第 2 版配置、HTTPS 或 WSS 来源，并拒绝 WebSocket 重定向。');
}

// Organizer archives, development IPAs and distribution IPAs have distinct
// verification requirements. All formats use the same local RSDK packager.
export async function buildRsdkIos({
  cwd,
  format,
  env,
  run,
  rsdkRoot,
  esbuild,
  receipt,
  onIosEvidence,
  projectDir = path.join(cwd, 'game')
}) {
  if (!['simulator', 'ipa', 'archive', 'app-store'].includes(format)) throw new Error('不支持的 iOS 原生产物');
  const { appId, name, version, versionCode, orientation, iconSha256 } = receipt;
  if (
    ['archive', 'app-store'].includes(format) &&
    (!iconSha256 || /^(?:org|com)\.example\./i.test(appId) || appId === 'org.egret.runtime.ios.sample')
  )
    throw new Error('请先在上架信息填写正式应用标识，提供 1024 × 1024 不透明 PNG 图标。');
  const script = path.join(rsdkRoot, 'runtime-sdk', 'ios', 'package-game.py');
  const out = path.join(cwd, 'ios');
  const args = [
    '-B',
    script,
    '--project',
    projectDir,
    '--esbuild',
    esbuild,
    '--format',
    format,
    '--out',
    out,
    '--bundle-id',
    appId,
    '--display-name=' + name,
    '--version',
    version,
    '--build-number',
    String(versionCode),
    '--orientation',
    orientation
  ];
  const inputs = fs.existsSync(projectDir) ? iosInputs(projectDir) : {};
  const profile = projectNetwork(inputs['game/native/ios/network.json']);
  if (profile) {
    if (receipt.tuning && !profile.origins.includes(new URL(receipt.tuning.url).origin))
      throw new Error('请将数值更新服务的 HTTPS 来源加入 native/ios/network.json。');
    const missing = (receipt.servers ?? []).filter(origin => !profile.origins.includes(origin));
    if (missing.length) throw new Error(`请将 ${missing.join('、')} 加入 native/ios/network.json。`);
    // Earlier kits only support the explicit flag. Pass the same file to every kit.
    args.push('--network', path.resolve(projectDir, 'native/ios/network.json'));
  } else if (reachesServers(receipt)) args.push('--network', path.join(cwd, 'network.json'));
  if (iconSha256) {
    const icon = path.join(cwd, 'icon.png');
    const stat = fs.lstatSync(icon);
    if (
      !stat.isFile() ||
      stat.size > 8 * 1024 * 1024 ||
      createHash('sha256').update(fs.readFileSync(icon)).digest('hex') !== iconSha256
    )
      throw new Error('iOS 图标与已确认的游戏不一致。');
    args.push('--app-icon', icon);
  }
  const packs = assetPlan(inputs);
  if (
    packs &&
    !fs.lstatSync(path.join(rsdkRoot, 'runtime-sdk/ios/ios_asset_packs.py'), { throwIfNoEntry: false })?.isFile()
  )
    throw new Error('请安装支持 native/ios/asset-packs.json 的 RSDK 套件，再构建 iOS 分包。');
  try {
    // Xcode's Python interpreter is always absolute. Only local build tools are resolved from PATH.
    await run('/usr/bin/python3', args, { PATH: path.dirname(process.execPath) + path.delimiter + (env.PATH || '') });
  } catch {
    throw iosFailure(out);
  }
  const result = readIosRecord(out);
  // The packager checks the scene against the installed bytes. Check the scene
  // against the user's selection too, including all EGS and tuning origins.
  if (profile && !isDeepStrictEqual(readIosRecord(out, 'scene/network-profile.json'), profile)) fail();
  const config = inputs['game/native/ios/plugins.json'];
  const declared = !!inputs['game/native/ios/PrivacyInfo.xcprivacy'];
  if (
    !result ||
    ((format === 'app-store' || declared || result.privacyManifest !== undefined) &&
      result.privacyManifest !== declared) ||
    ((format === 'app-store' || config || result.iosPlugins !== undefined) &&
      !isDeepStrictEqual(result.iosPlugins, iosPlugins(config))) ||
    result.bundleIdentifier !== appId ||
    result.displayName !== name ||
    result.version !== version ||
    result.versionCode !== versionCode ||
    result.orientation !== orientation
  )
    fail();
  await verifyAssetPacks(out, packs, result.assetPacks);
  if (format === 'simulator') {
    if (result.distribution !== 'simulator' || result.app !== 'build/simulator/product/EgretPlayer.app') fail();
    if (packs) onIosEvidence?.({ dir: out, result, packs });
    return path.join(out, result.app);
  }
  const evidence = await verifyIosEvidence(out, format, result);
  if (packs && !evidence) fail();
  if (evidence) onIosEvidence?.({ ...evidence, packs });
  return path.join(out, result.ipa ?? result.archive);
}
