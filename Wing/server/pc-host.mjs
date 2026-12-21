// SPDX-License-Identifier: Apache-2.0
/**
 * Prebuilt desktop hosts for the PC build. CI publishes the host of each target, with its notices, on a GitHub release
 * `desktop-host-v<version>` whose `desktop-host.json` names the digest of the sources the hosts were built from
 * (`runtime-sdk/desktop/release.mjs`). A build takes a host only when that digest is the one of its kit's own host
 * sources, checks every file against the SHA-256 the release records and GitHub gives, and keeps it under
 * `<Wing home>/desktop-hosts/<version>/<target>/` for every project on a kit of that version. Versions are kept side
 * by side. Offline (`EGRET_WING_ENGINE_OFFLINE=1`), without a matching release, or with a kit from before prebuilt
 * hosts, the build compiles the host with Cargo instead. `EGRET_WING_ENGINE_RELEASES` names the releases, as for the
 * engine.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { renameRetrying, writeJsonDurable } from './durable-file.mjs';
import { engineSourcesFromEnvironment } from './engine-versions.mjs';

const HOST_NAME = process.platform === 'win32' ? 'egret-desktop.exe' : 'egret-desktop';
const NOTICES_NAME = 'egret-desktop-third-party.txt';
const RECORD = 'host.json';
const KIT_MODULE = 'runtime-sdk/desktop/release.mjs';
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const TARGET = /^(windows|linux|macos)-(x64|arm64)$/;
const LIST_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 15 * 60_000;
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_FILE_BYTES = 512 * 1024 * 1024;
const headers = { 'User-Agent': 'egret-wing' };

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

/** The folder that keeps the hosts of every version. */
export function hostsRoot(home) {
  return path.join(home, 'desktop-hosts');
}

/** The target of the system Wing runs on, as the releases name it, or null. */
export function hostTarget(system = process.platform, cpu = process.arch) {
  const name = `${{ win32: 'windows', darwin: 'macos', linux: 'linux' }[system]}-${cpu}`;
  return TARGET.test(name) ? name : null;
}

function hostDir(home, version, target) {
  if (!VERSION.test(String(version)) || !TARGET.test(String(target))) throw new Error('不是预构建宿主的版本或目标');
  return path.join(hostsRoot(home), version, target);
}

/**
 * Whether a build on `kit` may take a prebuilt host rather than need Cargo: the kit names its host, and Wing may
 * download one or keeps one for this system. The build gives the final answer.
 */
export function prebuiltPossible(kit, env, home) {
  if (!kit || !fs.existsSync(path.join(kit, KIT_MODULE))) return false;
  if (engineSourcesFromEnvironment(env)?.github) return true;
  const target = hostTarget();
  if (!target) return false;
  try {
    return fs
      .readdirSync(hostsRoot(home))
      .some(version => fs.existsSync(path.join(hostsRoot(home), version, target, RECORD)));
  } catch {
    return false;
  }
}

/** The host the kit's sources make: its version, source digest and target, with the kit's release module; or why none. */
export async function wantedHost(kit) {
  const file = path.join(kit, KIT_MODULE);
  if (!fs.existsSync(file)) return { reason: '所用 RSDK 还没有预构建宿主' };
  const release = await import(pathToFileURL(file).href);
  const target = release.targetOf();
  if (!target) return { reason: `没有 ${process.platform} ${process.arch} 的预构建宿主` };
  let named;
  try {
    named = release.hostRelease(kit);
  } catch (error) {
    return { reason: `读不出所用 RSDK 的宿主源码：${error.message}` };
  }
  return { ...named, target, release };
}

/** A kept host of `wanted`, when its record and the SHA-256 of each file are those it was kept with; else null. */
export function keptHost(home, { version, source, target }) {
  const dir = hostDir(home, version, target);
  let record;
  try {
    record = JSON.parse(fs.readFileSync(path.join(dir, RECORD), 'utf8'));
  } catch {
    return null;
  }
  if (record?.verified !== true || record.version !== version || record.target !== target || record.source !== source)
    return null;
  const kept = new Set();
  for (const file of Array.isArray(record.files) ? record.files : []) {
    let bytes;
    try {
      bytes = fs.readFileSync(path.join(dir, file.kept));
    } catch {
      return null;
    }
    if (bytes.length !== file.bytes || sha256(bytes) !== file.sha256) return null;
    kept.add(file.kept);
  }
  if (!kept.has(HOST_NAME) || !kept.has(NOTICES_NAME)) return null;
  return { host: path.join(dir, HOST_NAME), notices: path.join(dir, NOTICES_NAME), record };
}

/** The bytes at `url`, at most `maxBytes`, within `timeoutMs`; null when the address has nothing. */
async function download(fetchImpl, url, { maxBytes, timeoutMs, accept, signal }) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('下载地址不是网址：' + url);
  let response;
  try {
    response = await fetchImpl(parsed.href, {
      headers: accept ? { ...headers, Accept: accept } : headers,
      redirect: 'follow',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    throw new Error(`连接不上 ${parsed.host}：${error?.cause?.code || error?.message || error}`);
  }
  if (response.status === 404) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`${parsed.host} 回答 HTTP ${response.status}`);
  }
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes)
    throw new Error(`${parsed.pathname} 有 ${declared} 字节，超过上限`);
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maxBytes) throw new RangeError(`${parsed.pathname} 超过 ${maxBytes} 字节的上限`);
      chunks.push(Buffer.from(chunk));
    }
  } catch (error) {
    if (error instanceof RangeError) throw new Error(error.message);
    throw new Error(`从 ${parsed.host} 下载中断：${error?.message || error}`);
  }
  return Buffer.concat(chunks);
}

/** A file of a release: its asset, whose GitHub digest, when given, must be the one recorded. */
function assetOf(assets, name, expected) {
  const asset = assets.get(name);
  if (!asset?.browser_download_url) throw new Error(`宿主的发布里没有 ${name}`);
  if (asset.digest && expected && asset.digest !== 'sha256:' + expected)
    throw new Error(`GitHub 给出的 ${name} 校验值与发布记录不符，已拒绝`);
  return asset;
}

/**
 * Download the host `wanted` names from the GitHub releases at `releases` and keep it. Returns the kept host, or why
 * the releases hold none for these sources.
 */
export async function downloadHost({ home, wanted, releases, fetchImpl = globalThis.fetch, signal }) {
  const { version, source, target, release } = wanted;
  const tag = release.releaseTag(version);
  const listing = await download(fetchImpl, `${String(releases).replace(/\/+$/, '')}/tags/${encodeURIComponent(tag)}`, {
    maxBytes: MAX_MANIFEST_BYTES,
    timeoutMs: LIST_TIMEOUT_MS,
    accept: 'application/vnd.github+json',
    signal
  });
  if (!listing) return { reason: `GitHub 上没有宿主 ${version} 的发布 ${tag}` };
  let info;
  try {
    info = JSON.parse(listing.toString('utf8'));
  } catch {
    throw new Error('GitHub 给的发布信息不是 JSON');
  }
  if (info?.tag_name !== tag || info.draft || !Array.isArray(info.assets))
    return { reason: `GitHub 上的 ${tag} 不是宿主的发布` };
  const assets = new Map(info.assets.map(asset => [asset?.name, asset]));
  const manifestAsset = assetOf(assets, release.MANIFEST);
  const manifestBytes = await download(fetchImpl, manifestAsset.browser_download_url, {
    maxBytes: MAX_MANIFEST_BYTES,
    timeoutMs: LIST_TIMEOUT_MS,
    signal
  });
  if (!manifestBytes) throw new Error(`下载不到 ${release.MANIFEST}`);
  if (manifestAsset.digest && manifestAsset.digest !== 'sha256:' + sha256(manifestBytes))
    throw new Error(`${release.MANIFEST} 下载的内容与 GitHub 给出的校验值不符，已拒绝`);
  let manifest;
  try {
    manifest = JSON.parse(manifestBytes.toString('utf8'));
  } catch {
    throw new Error(`${release.MANIFEST} 不是 JSON`);
  }
  const files = release.releaseFiles(manifest, { version, source, target });
  if (files.reason) return { reason: files.reason };
  fs.mkdirSync(hostsRoot(home), { recursive: true });
  const work = fs.mkdtempSync(path.join(hostsRoot(home), '.work-'));
  try {
    const kept = [];
    for (const [file, name, mode] of [
      [files.host, HOST_NAME, 0o755],
      [files.notices, NOTICES_NAME, 0o644]
    ]) {
      const asset = assetOf(assets, file.name, file.sha256);
      const bytes = await download(fetchImpl, asset.browser_download_url, {
        maxBytes: Math.min(file.bytes, MAX_FILE_BYTES),
        timeoutMs: DOWNLOAD_TIMEOUT_MS,
        signal
      });
      if (!bytes) throw new Error(`下载不到 ${file.name}`);
      if (bytes.length !== file.bytes || sha256(bytes) !== file.sha256)
        throw new Error(`${file.name} 下载的内容与发布记录的 SHA-256 不符，已拒绝`);
      fs.writeFileSync(path.join(work, name), bytes, { flag: 'wx', mode });
      kept.push({
        role: file === files.host ? 'host' : 'notices',
        name: file.name,
        kept: name,
        bytes: file.bytes,
        sha256: file.sha256
      });
    }
    writeJsonDurable(path.join(work, RECORD), {
      schemaVersion: 1,
      version,
      target,
      source,
      tag,
      commit: typeof manifest.commit === 'string' ? manifest.commit : null,
      release: typeof info.html_url === 'string' ? info.html_url : null,
      files: kept,
      verified: true,
      keptAt: new Date().toISOString()
    });
    // Another Wing on the same home may have kept it meanwhile.
    const ready = keptHost(home, wanted);
    if (ready) return { ...ready, from: 'kept' };
    const final = hostDir(home, version, target);
    try {
      fs.rmSync(final, { recursive: true, force: true, maxRetries: 3 });
      fs.mkdirSync(path.dirname(final), { recursive: true });
      renameRetrying(work, final);
    } catch (error) {
      // On Windows a scanner may hold the new executable a while longer, and a
      // host that another Wing kept and may be running cannot be removed: a
      // kept host that checks out serves as well as this one.
      const other = keptHost(home, wanted);
      if (other) return { ...other, from: 'kept' };
      throw error;
    }
    const host = keptHost(home, wanted);
    if (!host) throw new Error('下载的宿主保存后核对不上');
    return { ...host, from: 'download' };
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
}

/**
 * The prebuilt host for a build on `kit`: one kept, or else one downloaded and kept, `{ host, notices, record, from }`;
 * or `{ reason }` when there is none, for the build to compile the host itself.
 */
export async function prebuiltHost({ kit, env = process.env, home, fetchImpl = globalThis.fetch, signal }) {
  const wanted = await wantedHost(kit);
  if (wanted.reason) return wanted;
  const kept = keptHost(home, wanted);
  if (kept) return { ...kept, from: 'kept' };
  const releases = engineSourcesFromEnvironment(env)?.github;
  if (!releases) return { reason: `已设为离线，本机也没有保存宿主 ${wanted.version}` };
  try {
    return await downloadHost({ home, wanted, releases, fetchImpl, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    return { reason: error.message };
  }
}
