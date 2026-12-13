// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { iosTools } from './mobile/ios.mjs';

export function rsdkIosTools({ format, env }) {
  const { missing } = iosTools({ format: format === 'archive' ? 'ipa' : format, env });
  if (process.platform === 'darwin' && !fs.existsSync('/usr/bin/python3'))
    missing.push('请安装 Xcode 命令行工具中的 Python 3。');
  return { missing, ready: missing.length === 0 };
}

// The same RSDK packager creates the app, archive and development IPA. The archive
// is for Organizer to validate and sign for distribution. No upload takes place.
export async function buildRsdkIos({
  cwd,
  format,
  env,
  run,
  rsdkRoot,
  esbuild,
  receipt,
  projectDir = path.join(cwd, 'game')
}) {
  if (!['simulator', 'ipa', 'archive'].includes(format)) throw new Error('不支持的 iOS 原生产物');
  const { appId, name, version, versionCode, orientation, iconSha256 } = receipt;
  if (
    format === 'archive' &&
    (!iconSha256 || appId.startsWith('org.example.') || appId === 'org.egret.runtime.ios.sample')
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
  if (receipt.tuning) args.push('--network', path.join(cwd, 'network.json'));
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
  try {
    // Xcode's Python interpreter is always absolute. Only local build tools are resolved from PATH.
    await run('/usr/bin/python3', args, { PATH: path.dirname(process.execPath) + path.delimiter + (env.PATH || '') });
  } catch {
    if (fs.existsSync(path.join(out, 'verify.log'))) throw new Error('iOS 原生归档的签名、版本或资源校验失败。');
    if (fs.existsSync(path.join(out, 'package.log')))
      throw new Error('原生归档失败。请在 Xcode 检查本机开发团队、证书、描述文件和应用标识。');
    if (fs.existsSync(path.join(out, 'build.log')))
      throw new Error('原生构建失败。请检查 Xcode、CMake 和 Rust 的 iOS 编译目标。');
    throw new Error('请检查 RSDK 版本、原生入口、图标和工程方向，确认构建工具与游戏兼容。');
  }
  const result = JSON.parse(fs.readFileSync(path.join(out, 'package-receipt.json'), 'utf8'));
  const fail = () => {
    throw new Error('RSDK 返回的 iOS 构建回执与本次任务不一致。');
  };
  if (
    result.bundleIdentifier !== appId ||
    result.displayName !== name ||
    result.version !== version ||
    result.versionCode !== versionCode ||
    result.orientation !== orientation
  )
    fail();
  if (format === 'simulator') {
    if (result.distribution !== 'simulator' || result.app !== 'build/simulator/product/EgretPlayer.app') fail();
    return path.join(out, result.app);
  }
  if (result.archivedApp?.developmentProfileVerified !== true || result.archive !== 'Game.xcarchive') fail();
  if (format === 'archive') {
    if (result.distribution !== 'organizer' || result.distributionSigned !== false || result.ipa !== undefined) fail();
    return path.join(out, result.archive);
  }
  if (
    result.distribution !== 'debugging' ||
    result.exportedApp?.developmentProfileVerified !== true ||
    typeof result.ipa !== 'string' ||
    !/^export\/[^/\\]+\.ipa$/.test(result.ipa)
  )
    fail();
  return path.join(out, result.ipa);
}
