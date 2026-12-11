// SPDX-License-Identifier: Apache-2.0
import { planWechatCdn } from './weapp-cdn.mjs';
import { createHash } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';

/** Inspect the exact archive used for this request. When verifying a delivery, hash the actual files, never ZIP timestamps.
 * Source file totals help find large inputs. DevTools computes the actual upload size. */
export function inspectWechatExport(bytes, { delivery = false } = {}) {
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
  const roots = (game.subpackages ?? []).map(({ root }) => (root.endsWith('/') ? root : root + '/'));
  const result = {
    archiveBytes: bytes.byteLength,
    fingerprint: createHash('sha256').update(bytes).digest('hex').slice(0, 12),
    orientation: game.deviceOrientation,
    tourist: !project.appid || project.appid === 'touristappid',
    fileCount: entries.length,
    mainBytes: 0,
    assetBytes: 0,
    largestMain: null,
    largestAsset: null
  };
  for (const entry of entries) {
    const asset = roots.some(root => entry.path.startsWith(root));
    result[asset ? 'assetBytes' : 'mainBytes'] += entry.bytes;
    const key = asset ? 'largestAsset' : 'largestMain';
    if (!result[key] || result[key].bytes < entry.bytes) result[key] = entry;
  }
  if (/^wx[0-9a-f]{16}$/i.test(project.appid)) result.target = 'wx…' + project.appid.slice(-4);
  const findings = [];
  const advisory = (code, detail, fix) => findings.push({ code, detail, fix, severity: 'warning' });
  const stop = (code, detail, fix) => findings.push({ code, detail, fix, severity: 'block' });
  // Official code-package and subpackage guides. These are local risk indicators, not a prediction
  // of minification, upload compression, entitlements or review. Normal subpackages share the total.
  const parts = (game.subpackages ?? []).map((p, i) => ({
    root: roots[i],
    independent: p.independent === true,
    bytes: 0,
    files: 0
  }));
  const paths = new Set(entries.map(e => e.path));
  const normalized = new Set();
  const conversion = { svg: 0, webp: 0 };
  if (project.compileType !== 'game' || !paths.has('game.js'))
    stop('GAME_ENTRY', '缺小游戏入口或工程类型不符', '重新导出小游戏，检查 game.js 和 compileType。');
  if (result.tourist || !/^wx[0-9a-f]{16}$/i.test(project.appid))
    stop(
      'APP_ID',
      result.tourist ? '尚未设置小游戏 AppID' : '小游戏 AppID 格式不正确',
      '本地可预检。用小游戏测试号或正式 AppID 打开开发者工具。'
    );
  if (project.setting?.urlCheck === false && !result.tourist)
    advisory('URL_CHECK', '关闭了合法域名校验', '在微信后台配置域名并在真机核对请求。');
  for (const part of parts) {
    if (
      !/^(?:[^/\\]+\/)+$/.test(part.root) ||
      part.root.split('/').some(p => p === '.' || p === '..') ||
      !paths.has(part.root + 'game.js') ||
      parts.some(p => p !== part && part.root.startsWith(p.root))
    )
      stop('PACKAGE_ROOT', part.root, '每个分包应有独立目录和 game.js 入口。');
  }
  for (const { path, bytes } of entries) {
    const key = path.toLowerCase();
    if (normalized.has(key)) stop('CASE_COLLISION', path, '统一资源名称及引用的大小写，避免跨系统冲突。');
    normalized.add(key);
    const part = parts.find(p => path.startsWith(p.root));
    if (part) {
      part.bytes += bytes;
      part.files++;
    }
    if (/\.baked\.png$/i.test(path)) conversion.svg++;
    if (/\.webp\.png$/i.test(path)) conversion.webp++;
    // The import kit also includes developer instructions and original notices. These are not runtime resources.
    if (path === 'README-WECHAT.md' || /^vendor\/(?:egret|spine)\/(?:NOTICE|(?:.*\.)?LICENSE)$/.test(path)) continue;
    if (!allowed.has(key.split('.').at(-1)) || !key.includes('.'))
      stop('UPLOAD_TYPE', path, '微信可能过滤该文件。转换为支持的格式并同步修改引用，再检查导出结果。');
  }
  const limits = { main: 4 * 1048576, total: 30 * 1048576, independent: 4 * 1048576 };
  const totalBytes = result.mainBytes + result.assetBytes;
  if (result.mainBytes > limits.main)
    advisory('MAIN_SIZE', '主包原始文件超过 4 MiB', '先看主包最大文件，移出非首屏资源，再核对官方编译体积。');
  if (totalBytes > limits.total)
    advisory(
      'TOTAL_SIZE',
      '全部原始文件超过 30 MiB',
      '继续拆包不会缩小总量。精简重复资源，或自行配置已授权的远程资源。'
    );
  for (const p of parts)
    if (p.independent && p.bytes > limits.independent)
      advisory('INDEPENDENT_SIZE', p.root, '独立分包原始文件超过 4 MiB，请核对官方编译体积。');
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
            !p ||
            p.name !== game.subpackages[i].name ||
            p.root !== parts[i].root ||
            !p.stage ||
            typeof p.stage !== 'string'
        )
      )
        throw Error('Invalid WeChat loading plan');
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
      loading.cdn = planWechatCdn(manifests, loading, manifest.cdnBaseUrl);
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
const allowed = new Set(
  'png jpg jpeg gif svg js json cer obj dae fbx mtl stl 3ds mp3 pvr wav plist ttf fnt gz ccz m4a mp4 bmp atlas swf ani part proto bin sk mipmaps txt zip tt map ogg silk dbbin dbmv etc lmat lm ls lh lani lav lsani ltc aac astc br csv cur dat dds glb gltf ico ktx lmani lml pkm prefab scene skel wasm xml'.split(
    ' '
  )
);
