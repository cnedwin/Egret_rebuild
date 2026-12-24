// SPDX-License-Identifier: Apache-2.0
import { douyinGameId } from './release-kit.mjs';
import { planDouyinCdn, planWechatCdn } from './weapp-cdn.mjs';
import { openDataPackageProblem } from './weapp-open-data.mjs';
import { createHash } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';

const MiB = 1024 * 1024;

export function inspectDouyinExport(bytes, { delivery = false } = {}) {
  return inspectWechatExport(bytes, { delivery, platform: 'douyin' });
}

/** Inspect the exact archive used for this request. When verifying a delivery, hash the actual files, never ZIP timestamps.
 * Source file totals help find large inputs. DevTools computes the actual upload size. */
export function inspectWechatExport(bytes, { delivery = false, platform = 'wechat' } = {}) {
  if (platform !== 'wechat' && platform !== 'douyin') throw new TypeError('Unsupported mini-game platform');
  const douyin = platform === 'douyin';
  const entries = [];
  const manifests = unzipSync(bytes, {
    filter(file) {
      if (!file.name.endsWith('/')) entries.push({ path: file.name, bytes: file.originalSize });
      return delivery || file.name === 'project.config.json' || file.name === 'game.json';
    }
  });
  function read(name) {
    try {
      const value = JSON.parse(strFromU8(manifests[name]));
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch {
      // Include the archive entry in diagnostics without exposing its contents.
    }
    throw new Error('无法读取小游戏配置 ' + name);
  }
  const project = read('project.config.json');
  const game = read('game.json');
  const declared = douyin ? game.subPackages : game.subpackages;
  const packages = Array.isArray(declared) ? declared : [];
  const parts = packages.map(part => {
    const root = typeof part?.root === 'string' ? part.root : '';
    // A Douyin JS-file package owns exactly that file, never its containing directory.
    const single = douyin && root.endsWith('.js');
    return {
      root: !root || single || root.endsWith('/') ? root : root + '/',
      ...(douyin ? { name: part?.name ?? root } : { independent: part?.independent === true }),
      bytes: 0,
      files: 0
    };
  });
  const result = {
    ...(douyin
      ? {
          platform,
          qualificationHint:
            '开通虚拟支付后，分包项目的总包和单个分包可有 30 MB 扩展额度。请在抖音开发者工具核实，默认按 20 MiB 估算。'
        }
      : {}),
    archiveBytes: bytes.byteLength,
    fingerprint: createHash('sha256').update(bytes).digest('hex').slice(0, 12),
    orientation: game.deviceOrientation,
    tourist: !project.appid || project.appid === 'touristappid' || (douyin && project.appid === 'testappid'),
    fileCount: entries.length,
    mainBytes: 0,
    assetBytes: 0,
    largestMain: null,
    largestAsset: null
  };
  for (const entry of entries) {
    const part = parts.find(
      ({ root }) => root && (root.endsWith('/') ? entry.path.startsWith(root) : entry.path === root)
    );
    if (part) {
      part.bytes += entry.bytes;
      part.files++;
    }
    result[part ? 'assetBytes' : 'mainBytes'] += entry.bytes;
    const key = part ? 'largestAsset' : 'largestMain';
    if (!result[key] || result[key].bytes < entry.bytes) result[key] = entry;
  }
  // Check plausible IDs locally. Only the host can verify account ownership and test status.
  const validId =
    typeof project.appid === 'string' &&
    (douyin ? douyinGameId(project.appid) : /^wx[0-9a-f]{16}$/i.test(project.appid));
  if (validId) result.target = (douyin ? 'tt…' : 'wx…') + project.appid.slice(-4);
  const findings = [];
  const advisory = (code, detail, fix) => findings.push({ code, detail, fix, severity: 'warning' });
  const stop = (code, detail, fix) => findings.push({ code, detail, fix, severity: 'block' });
  if ((douyin && Object.hasOwn(game, 'subpackages')) || (declared !== undefined && !Array.isArray(declared))) {
    stop(
      'PACKAGE_FIELD',
      '分包字段或类型不正确',
      douyin ? '抖音 game.json 使用 subPackages 数组。' : '请检查 subpackages 数组。'
    );
  }
  const paths = new Set(entries.map(e => e.path));
  const normalized = new Set();
  const conversion = { svg: 0, webp: 0 };
  // The Douyin starter project can omit compileType. An explicit non-game type is invalid.
  if (!paths.has('game.js') || (project.compileType !== 'game' && (!douyin || project.compileType !== undefined)))
    stop('GAME_ENTRY', '缺小游戏入口或工程类型不符', '重新导出小游戏，检查 game.js 和 compileType。');
  if (result.tourist || !validId)
    stop(
      'APP_ID',
      result.tourist ? '尚未设置小游戏 AppID' : '小游戏 AppID 格式不正确',
      douyin
        ? '请使用抖音小游戏 AppID，测试号仅用于预览调试。'
        : '本地可预检。用小游戏测试号或正式 AppID 打开开发者工具。'
    );
  if (project.setting?.urlCheck === false && !result.tourist)
    advisory(
      'URL_CHECK',
      '关闭了合法域名校验',
      douyin
        ? '在抖音小游戏后台分别配置 request 和 downloadFile 合法域名，并在真机核对请求。'
        : '在微信后台配置域名并在真机核对请求。'
    );
  const names = new Set();
  for (const part of parts) {
    if (douyin) {
      if (typeof part.name !== 'string' || !part.name.trim() || names.has(part.name))
        stop('PACKAGE_NAME', '抖音分包名称为空或重复', '为每个分包指定唯一名称，确保与 tt.loadSubpackage 一致。');
      names.add(part.name);
    }
    const single = douyin && part.root.endsWith('.js');
    const root = part.root.replace(/\/$/, '');
    if (
      !root
        .split('/')
        .every(segment => segment && segment !== '.' && segment !== '..' && !/[\\:\x00-\x1f]/.test(segment)) ||
      !paths.has(single ? root : part.root + 'game.js') ||
      (single && root === 'game.js') ||
      parts.some(p => p !== part && (part.root === p.root || (p.root.endsWith('/') && part.root.startsWith(p.root))))
    )
      stop(
        'PACKAGE_ROOT',
        part.root,
        douyin ? '抖音分包应指向单个 JS 或包含 game.js 的独立目录，不可重叠。' : '每个分包应有独立目录和 game.js 入口。'
      );
  }
  // The program that draws the ranking of friends. The platform starts it with the game, so it counts in the main package.
  const openData = openDataPackageProblem(game.openDataContext, paths, parts);
  if (openData) stop('OPEN_DATA', openData.detail, openData.fix);
  else if (game.openDataContext) {
    const root = game.openDataContext.replace(/\/?$/, '/');
    const own = entries.filter(entry => entry.path.startsWith(root));
    result.openData = { root, files: own.length, bytes: own.reduce((sum, entry) => sum + entry.bytes, 0) };
  }
  const allowed = douyin ? douyinTypes : wechatTypes;
  for (const { path } of entries) {
    const key = path.toLowerCase();
    if (normalized.has(key)) stop('CASE_COLLISION', path, '统一资源名称及引用的大小写，避免跨系统冲突。');
    normalized.add(key);
    if (/\.baked\.png$/i.test(path)) conversion.svg++;
    if (/\.webp\.png$/i.test(path)) conversion.webp++;
    // The import kit also includes developer instructions and original notices. These are not runtime resources.
    if (
      path === 'README-WECHAT.md' ||
      (douyin && path === 'README-DOUYIN.md') ||
      /^vendor\/(?:egret|spine)\/(?:NOTICE|(?:.*\.)?LICENSE)$/.test(path)
    )
      continue;
    if (!allowed.has(key.split('.').at(-1)) || !key.includes('.'))
      stop(
        'UPLOAD_TYPE',
        path,
        douyin
          ? '抖音小游戏可能过滤该类型。请按抖音上传文件列表转换资源并更新引用。'
          : '微信可能过滤该文件。转换为支持的格式并同步修改引用，再检查导出结果。'
      );
  }
  // Compare raw bytes to the default profile. Compiled sizes and special entitlements belong to the IDE.
  const limits = douyin
    ? { main: (parts.length ? 4 : 20) * MiB, subpackage: 20 * MiB, total: 20 * MiB }
    : { main: 4 * MiB, total: 30 * MiB, independent: 4 * MiB };
  const totalBytes = result.mainBytes + result.assetBytes;
  if ((!douyin || parts.length > 0) && result.mainBytes > limits.main)
    advisory('MAIN_SIZE', '主包原始文件超过 4 MiB', '先看主包最大文件，移出非首屏资源，再核对官方编译体积。');
  if (totalBytes > limits.total)
    advisory(
      'TOTAL_SIZE',
      '全部原始文件超过 ' + limits.total / MiB + ' MiB',
      '继续拆包不会缩小总量。精简重复资源，或自行配置已授权的远程资源。'
    );
  for (const p of parts) {
    if (douyin && p.bytes > limits.subpackage)
      advisory('SUBPACKAGE_SIZE', p.root, '抖音单个分包原始文件超过 20 MiB，请拆分并核对官方编译体积。');
    if (!douyin && p.independent && p.bytes > limits.independent)
      advisory('INDEPENDENT_SIZE', p.root, '独立分包原始文件超过 4 MiB，请核对官方编译体积。');
  }
  if (delivery) {
    if (paths.has('wing-loading.json')) {
      const manifest = read('wing-loading.json');
      const plan = manifest.parts;
      if (
        manifest.version !== 1 ||
        !Array.isArray(plan) ||
        plan.length !== parts.length ||
        plan[0]?.stage !== 'startup' ||
        plan.some(
          (p, i) =>
            !p || p.name !== packages[i]?.name || p.root !== parts[i].root || !p.stage || typeof p.stage !== 'string'
        )
      )
        throw Error(douyin ? 'Invalid Douyin loading plan' : 'Invalid WeChat loading plan');
      const groups = new Map();
      const records = parts.map((part, index) => {
        const { stage, name } = plan[index];
        const group = groups.get(stage) ?? { id: stage, packages: [], bytes: 0 };
        group.bytes += part.bytes;
        group.packages.push(name);
        groups.set(stage, group);
        return { ...part, name, stage };
      });
      const loading = {
        strategy: 'stage',
        startup: groups.get('startup'),
        stages: [...groups.values()].filter(p => p.id !== 'startup'),
        parts: records
      };
      const planCdn = douyin ? planDouyinCdn : planWechatCdn;
      loading.cdn = planCdn(manifests, loading, manifest.cdnBaseUrl);
      result.loading = loading;
    }
    const digest = createHash('sha256');
    for (const name of [...paths].sort()) {
      digest.update(JSON.stringify([name, createHash('sha256').update(manifests[name]).digest('hex')]));
    }
    result.contentSha256 = digest.digest('hex');
  }
  return {
    ...result,
    parts,
    totalBytes,
    limits,
    conversion,
    findings,
    canRequestPreview: !findings.some(x => x.severity === 'block')
  };
}

// https://developers.weixin.qq.com/minigame/dev/guide/base-ability/code-package.html
const wechatTypes = new Set(
  'png jpg jpeg gif svg js json cer obj dae fbx mtl stl 3ds mp3 pvr wav plist ttf fnt gz ccz m4a mp4 bmp atlas swf ani part proto bin sk mipmaps txt zip tt map ogg silk dbbin dbmv etc lmat lm ls lh lani lav lsani ltc aac astc br csv cur dat dds glb gltf ico ktx lmani lml pkm prefab scene skel wasm xml'.split(
    ' '
  )
);

// https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game
// JavaScript is the required entry type. The table lists resource suffixes separately.
const douyinTypes = new Set(
  'js png jpg jpeg gif svg json cer mp3 aac m4a mp4 wav flac ape ogg wma midi ogv webm mkv ttc ttf woff otf obj dae fbx mtl stl 3ds pvr plist fnt gz ccz bmp atlas swf ani part proto bin sk mipmaps txt zip tt map silk dbbin dbmv etc lmat lm ls lh lani lav lsani ltc xml pkm scene csv prefab mesh astc wasm br heic ico cur dat dds glb gltf ktx lmani lml skel'.split(
    ' '
  )
);
