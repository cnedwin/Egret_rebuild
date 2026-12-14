// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { verifyAssetPacks } from './ios-asset-packs.mjs';

const receipt = 'package-receipt.json';
const check = 'release-check.json';
const dsym = 'Game.xcarchive/dSYMs/EgretPlayer.app.dSYM';
const dwarf = dsym + '/Contents/Resources/DWARF/EgretPlayer';
const map = 'symbols/scene.js.map';
const binding = 'symbols/source-map.json';

function diagnostics(report) {
  const list = value => (Array.isArray(value) ? value : []);
  const issues = [...list(report.issues), ...list(report.privacy?.issues)]
    .filter(issue => typeof issue?.message === 'string' && typeof issue.code === 'string')
    .slice(0, 32)
    .map(({ code, message }) => ({ code, message }));
  return { status: report.status, issues, manualReview: list(report.manualReview) };
}

function blocked(message, code, report) {
  const details = report ? diagnostics(report) : { status: 'blocked', issues: [{ code, message }] };
  return Object.assign(new Error(message), { diagnostics: details });
}

export function invalidIosReceipt() {
  throw blocked('RSDK 返回的 iOS 构建回执与本次任务不一致。', 'receipt');
}

// Xcode's output belongs to one private build. Match every path component,
// including case, before reading or publishing any of its evidence.
function file(dir, name) {
  let current = dir;
  for (const part of name.split('/')) {
    if (!fs.lstatSync(current, { throwIfNoEntry: false })?.isDirectory() || !fs.readdirSync(current).includes(part))
      invalidIosReceipt();
    current = path.join(current, part);
  }
  const stat = fs.lstatSync(current);
  if (!stat.isFile() || !stat.size || stat.nlink !== 1) invalidIosReceipt();
  return current;
}

export function readIosRecord(dir, name = receipt) {
  const source = file(dir, name);
  if (fs.statSync(source).size > 4 * 1024 * 1024) invalidIosReceipt();
  try {
    return JSON.parse(fs.readFileSync(source, 'utf8'));
  } catch {
    invalidIosReceipt();
  }
}

export function iosFailure(dir) {
  const has = name => fs.existsSync(path.join(dir, name));
  if (has(check)) {
    const report = readIosRecord(dir, check);
    if (report?.status === 'blocked')
      return blocked('iOS 本地发行预检未通过，请检查隐私声明与发行配置。', 'preflight', report);
  }
  if (has('distribution.log'))
    return blocked(
      '发行导出或签名验证失败。请检查 Apple Distribution 证书、App Store 描述文件和应用标识。',
      'distribution'
    );
  if (has('verify.log')) return blocked('iOS 原生归档的签名、版本、符号或资源校验失败。', 'verification');
  if (has('package.log'))
    return blocked('原生归档失败。请在 Xcode 检查本机开发团队、证书、描述文件和应用标识。', 'archive');
  if (has('build.log')) return blocked('原生构建失败。请检查 Xcode、CMake 和 Rust 的 iOS 编译目标。', 'build');
  return blocked('请检查 RSDK 版本、原生入口、图标、native/ios 配置和工程方向。', 'prepare');
}

async function matchHash(source, digest, zip = false) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(source)) {
    if (zip && (chunk.length < 4 || chunk.readUInt32BE(0) !== 0x504b0304)) invalidIosReceipt();
    zip = false;
    hash.update(chunk);
  }
  if (hash.digest('hex') !== digest) invalidIosReceipt();
}

const passed = report =>
  report?.ok === true && report.status === 'pass' && Array.isArray(report.issues) && report.issues.length === 0;

export async function verifyIosEvidence(dir, format, result) {
  const { releaseCheck: report, symbols, archivedApp, exportedApp } = result;
  const archive = format === 'archive';
  const store = format === 'app-store';
  const legacy = !store && report === undefined && symbols === undefined;
  const legacyIpa = legacy && format === 'ipa' && result.distributionSigned === undefined;
  if (
    result.archive !== 'Game.xcarchive' ||
    archivedApp?.developmentProfileVerified !== true ||
    archivedApp.distributionProfileVerified === true ||
    (!legacyIpa && result.distributionSigned !== store)
  )
    invalidIosReceipt();
  if (archive) {
    if (result.distribution !== 'organizer' || result.ipa !== undefined) invalidIosReceipt();
  } else if (
    result.distribution !== (store ? 'app-store-connect' : 'debugging') ||
    (store
      ? exportedApp?.distributionProfileVerified !== true || exportedApp.developmentProfileVerified === true
      : exportedApp?.developmentProfileVerified !== true || exportedApp.distributionProfileVerified === true) ||
    typeof result.ipa !== 'string' ||
    !/^export\/[^/\\:\x00-\x1f]+\.ipa$/.test(result.ipa)
  )
    invalidIosReceipt();
  // Older development kits have no symbol report. Never accept one for distribution.
  if (legacy) {
    if (!archive && (result.ipaBytes !== undefined || result.ipaSha256 !== undefined)) {
      const ipa = file(dir, result.ipa);
      if (fs.statSync(ipa).size !== result.ipaBytes) invalidIosReceipt();
      await matchHash(ipa, result.ipaSha256, true);
    }
    return;
  }
  if (
    !report ||
    report.appleValidated !== false ||
    report.artifact !== (archive ? 'archive' : 'exported-ipa') ||
    !isDeepStrictEqual(report, readIosRecord(dir, check)) ||
    typeof result.displayName !== 'string' ||
    !result.displayName ||
    archivedApp.signedArm64 !== true ||
    archivedApp.displayName !== result.displayName ||
    symbols?.dsym !== dsym ||
    symbols.sourceMap !== map ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(symbols.executableUUID) ||
    !/^[a-f0-9]{64}$/.test(symbols.sceneSha256) ||
    symbols.sceneSha256 !== archivedApp.sceneSha256 ||
    !isDeepStrictEqual(readIosRecord(dir, binding), {
      schemaVersion: 1,
      sceneSha256: symbols.sceneSha256,
      sourceMapSha256: symbols.sourceMapSha256
    })
  )
    invalidIosReceipt();
  if (!archive) {
    if (
      result.method !== 'xcodebuild -exportArchive' ||
      result.destination !== 'export' ||
      result.uploaded !== false ||
      exportedApp?.signedArm64 !== true ||
      exportedApp.displayName !== result.displayName ||
      exportedApp.sceneSha256 !== symbols.sceneSha256
    )
      invalidIosReceipt();
    const ipa = file(dir, result.ipa);
    if (fs.statSync(ipa).size !== result.ipaBytes) invalidIosReceipt();
    await matchHash(ipa, result.ipaSha256, true);
  }
  if (store && (!passed(report) || !passed(report.privacy))) invalidIosReceipt();
  await matchHash(file(dir, dwarf), symbols.dsymSha256);
  await matchHash(file(dir, map), symbols.sourceMapSha256);
  return { dir, result };
}

// The Rust worker has already published and byte-checked the IPA or Organizer
// archive. Preserve private reports and symbols outside the distributable app.
export async function publishIosEvidence({ dir, result, packs }, out, info) {
  const { symbols, releaseCheck } = result;
  if (result.ipa && (info.artifactSha256 !== result.ipaSha256 || info.artifactBytes !== result.ipaBytes))
    invalidIosReceipt();
  function copy(name) {
    const source = file(dir, name);
    const target = path.join(out, name);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(target, 0o600);
  }
  const assetPacks = await verifyAssetPacks(dir, packs, result.assetPacks, out);
  if (info.format === 'simulator') {
    if (!assetPacks || result.distribution !== 'simulator') invalidIosReceipt();
    copy(receipt);
    if (!isDeepStrictEqual(readIosRecord(out), result)) invalidIosReceipt();
    return { assetPacks, packageReceiptFile: receipt };
  }
  for (const name of [receipt, check, binding, map]) copy(name);
  if (info.format !== 'archive') {
    for (const name of [dsym + '/Contents/Info.plist', dwarf]) copy(name);
    for (const arch of ['aarch64', 'arm64']) {
      const name = dsym + '/Contents/Resources/Relocations/' + arch + '/EgretPlayer.yml';
      if (fs.existsSync(path.join(dir, name))) copy(name);
    }
  }
  if (
    !isDeepStrictEqual(readIosRecord(out), result) ||
    !isDeepStrictEqual(readIosRecord(out, check), releaseCheck) ||
    !isDeepStrictEqual(readIosRecord(out, binding), readIosRecord(dir, binding))
  )
    invalidIosReceipt();
  await matchHash(file(out, dwarf), symbols.dsymSha256);
  await matchHash(file(out, map), symbols.sourceMapSha256);
  return {
    ...(assetPacks && { assetPacks }),
    distributionSigned: result.distributionSigned,
    uploaded: false,
    appleValidated: false,
    diagnostics: diagnostics(releaseCheck),
    releaseCheckFile: check,
    packageReceiptFile: receipt,
    symbols,
    iosPlugins: result.iosPlugins || [],
    privacyManifest: result.privacyManifest
  };
}
