// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';

/** Inspect the exact archive used for this request. Only inflate the two manifests.
 * Source file totals help find large inputs. DevTools computes the actual upload size. */
export function inspectWechatExport(bytes) {
  const entries = [];
  const manifests = unzipSync(bytes, {
    filter(file) {
      if (!file.name.endsWith('/')) entries.push({ path: file.name, bytes: file.originalSize });
      return file.name === 'project.config.json' || file.name === 'game.json';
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
  return result;
}
