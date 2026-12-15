// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { posix } from 'node:path';

// Only independent media can be addressed by a per-file hash.
const wechatMedia = /\.(?:png|jpe?g|gif|webp|mp3|ogg|wav|m4a|aac)$/i;
const douyinMedia = /\.(?:png|jpe?g|gif|heic|mp3|ogg|wav|m4a|aac|flac|ape|wma|midi|mp4|ogv|webm|mkv)$/i;
const descriptor = /\.(?:(?:sheet|spine|bones|atlas)\.json|gltf|glb|atlas|atlas\.txt|fnt|mtl|plist|tmx)$/i;

function safeSegment(value) {
  return (
    typeof value === 'string' &&
    /^[\p{L}\p{M}\p{N}_ .~()+,-]+$/u.test(value) &&
    !/^[. ]|[. ]$|^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(value)
  );
}

function encodePath(path, escaped = false) {
  return path
    .split('/')
    .map(part => {
      const value = escaped ? decodeURIComponent(part) : part;
      if (!safeSegment(value)) throw new TypeError('Unsafe CDN object path');
      return encodeURIComponent(value);
    })
    .join('/');
}

function cdnDestination(baseUrl) {
  if (baseUrl == null || baseUrl === '') return { origin: null };
  // Inspect the authored path before URL parsing can collapse dots or convert backslashes.
  const match = typeof baseUrl === 'string' && /^https:\/\/([^/?#@%\\\s]+)(\/[^?#\\]*)?$/i.exec(baseUrl);
  if (match && !/[\p{Cc}\p{Cf}]/u.test(baseUrl)) {
    try {
      const { origin, hostname } = new URL('https://' + match[1]);
      const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
      if (
        match[1].endsWith(':') ||
        hostname.length > 253 ||
        (!hostname.startsWith('[') && !hostname.split('.').every(part => label.test(part)))
      ) {
        throw new TypeError();
      }
      const suffix = (match[2] ?? '').replace(/\/$/, '');
      return { origin, prefix: suffix ? '/' + encodePath(suffix.slice(1), true) : '' };
    } catch {
      // URL errors can include private input. Return only a fixed diagnostic.
    }
  }
  throw new TypeError('Invalid cdnBaseUrl. Use HTTPS with a safe path and no credentials, query or fragment.');
}

export function wechatCdnDestination(baseUrl) {
  return cdnDestination(baseUrl);
}

// Douyin allowlists the HTTPS host without a port. Keep the actual port in the download URL.
export function douyinCdnDestination(baseUrl) {
  const destination = cdnDestination(baseUrl);
  if (!destination.origin) return { ...destination, whitelistOrigin: null };
  const { hostname } = new URL(destination.origin);
  if (!hostname.includes('.') || hostname.endsWith('.localhost') || /^\d+(?:\.\d+){3}$/.test(hostname)) {
    throw new TypeError('Invalid Douyin cdnBaseUrl. Use a public HTTPS domain.');
  }
  return { ...destination, whitelistOrigin: 'https://' + hostname };
}

function packageRoots(loading) {
  const stages = new Map();
  for (const { id, packages } of loading.stages) {
    for (const name of packages) stages.set(name, stages.has(name) ? null : id);
  }
  for (const name of loading.startup.packages) stages.delete(name);
  const roots = new Map();
  for (const { name, root, stage } of loading.parts) {
    const folder = root.endsWith('/') ? root : root + '/';
    if (
      !folder.slice(0, -1).split('/').every(safeSegment) ||
      [...roots.keys()].some(other => other.startsWith(folder) || folder.startsWith(other))
    ) {
      throw new TypeError('Invalid or overlapping CDN package root');
    }
    roots.set(folder, stage !== 'startup' && stages.get(name) === stage && safeSegment(stage) ? stage : null);
  }
  return roots;
}

// Documents may refer to siblings or to another package by its full ZIP path.
// Never rewrite their bytes or detach the pages they need.
function dependencies(path, entries, linked, unresolved, media) {
  let bytes = entries[path];
  function reference(value) {
    if (typeof value !== 'string' || /^(?:data:|https?:)/i.test(value)) return;
    const raw = value.split(/[?#]/, 1)[0].trim();
    // Check the suffix first, including escaped extensions. Labels such as "100%" are not URIs.
    const hint = raw.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const suffix = media.exec(hint)?.[0];
    if (!suffix) return;
    let name;
    try {
      name = decodeURIComponent(raw).replaceAll('\\', '/');
    } catch {
      // The owner may be in any package. Keep this format local and scan the next reference.
      unresolved.add(suffix.toLowerCase());
      return;
    }
    const absolute = posix.normalize(name.replace(/^\/+/, ''));
    const relative = posix.join(posix.dirname(path), name);
    linked.add(absolute);
    linked.add(relative);
    if (!Object.hasOwn(entries, absolute) && !Object.hasOwn(entries, relative)) {
      unresolved.add(posix.basename(name).toLowerCase());
    }
  }

  const decoder = new TextDecoder('utf-8', { fatal: true });
  if (/\.(?:json|gltf|glb)$/i.test(path)) {
    if (/\.glb$/i.test(path)) {
      // glTF 2 embeds its JSON as the first chunk, before any binary data.
      const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (bytes.length < 20 || header.getUint32(16, true) !== 0x4e4f534a) return;
      bytes = bytes.subarray(20, 20 + header.getUint32(12, true));
    }
    JSON.parse(decoder.decode(bytes), (_, value) => {
      reference(value);
      return value;
    });
  } else {
    for (const line of decoder.decode(bytes).split(/[\r\n]+/)) {
      reference(line.trim().replace(/^map_\w+\s+/i, ''));
      for (const match of line.matchAll(/["']([^"']+)["']/g)) reference(match[1]);
      for (const match of line.matchAll(/<string>([^<]+)<\/string>/gi)) reference(match[1].trim());
    }
  }
}

/** Describe an optional deployment without fetching, uploading or changing the exported game. */
export function planWechatCdn(entries, loading, baseUrl) {
  return planCdn(entries, loading, wechatCdnDestination(baseUrl), wechatMedia, {
    whitelist: '部署前请将 HTTPS 源站加入微信小游戏 downloadFile 合法域名。'
  });
}

export function planDouyinCdn(entries, loading, baseUrl) {
  const destination = douyinCdnDestination(baseUrl);
  const plan = planCdn(entries, loading, destination, douyinMedia, {
    whitelist: '请在抖音小游戏后台配置 downloadFile 合法域名。使用 ICP 备案的 HTTPS 域名，白名单不含端口和路径。',
    download: 'tt.downloadFile 每次下载一个文件，最多并发 5 个。下载后核对状态码和 SHA-256。'
  });
  return { ...plan, whitelistOrigin: destination.whitelistOrigin };
}

function planCdn(entries, loading, { origin, prefix }, media, hints) {
  const roots = packageRoots(loading);
  const folders = [...roots.keys()];
  const linked = new Set();
  const unresolved = new Set();
  let unreadableImages = false;
  const paired = new Set();
  const candidates = [];
  for (const path of Object.keys(entries).sort()) {
    const root = folders.find(folder => path.startsWith(folder));
    if (media.test(path)) {
      if (roots.get(root) && entries[path].byteLength) candidates.push({ path, root });
      continue;
    }
    // Main-package settings and slot maps are not asset descriptors.
    const assetJson =
      root && /\.json$/i.test(path) && !/\/(?:game|manifest|project(?:\.private)?\.config)\.json$/i.test(path);
    const suffix = descriptor.test(path) ? descriptor : assetJson ? /\.json$/i : null;
    if (!suffix) continue;
    paired.add(path.replace(suffix, ''));
    try {
      dependencies(path, entries, linked, unresolved, media);
    } catch {
      // An unreadable atlas or sheet may reference textures in any package.
      unreadableImages = true;
      if (root) roots.set(root, null);
      else roots.clear();
    }
  }

  let bytes = 0;
  const files = [];
  for (const { path, root } of candidates) {
    const stage = roots.get(root);
    if (!stage || linked.has(path) || paired.has(path.replace(media, '')) || /\/atlas-\d+\.png$/i.test(path)) continue;
    const leaf = posix.basename(path).toLowerCase();
    if (unresolved.has(leaf) || unresolved.has(posix.extname(leaf))) continue;
    if (unreadableImages && /\.(?:png|jpe?g|gif|webp|heic)$/.test(leaf)) continue;
    const encoded = encodePath(path);
    const data = entries[path];
    const sha256 = createHash('sha256').update(data).digest('hex');
    const version = 'sha256/' + sha256 + '/';
    files.push({
      path,
      bytes: data.byteLength,
      sha256,
      stage,
      key: version + path,
      url: origin ? origin + prefix + '/' + version + encoded : null
    });
    bytes += data.byteLength;
  }
  return {
    mode: 'plan-only',
    origin,
    bytes,
    files,
    hints: {
      ...hints,
      cache: '按 SHA-256 校验文件。版本化资源可使用 Cache-Control: public, max-age=31536000, immutable。',
      rollback: '保留旧版清单和对应文件，回滚时恢复上一版清单，不覆盖已发布的资源。'
    }
  };
}
