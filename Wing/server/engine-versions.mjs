// SPDX-License-Identifier: Apache-2.0
/**
 * The engine each game runs on. A creator picks it per game from the latest Egret Engine releases; Wing downloads the
 * release's packages from npm, or from the GitHub release when npm cannot be reached, checks them, and packs the files
 * it serves a game from them (`engine-packer.mjs`). One copy of each version is kept under `<Wing home>/engines/`,
 * and every game on that version uses it.
 *
 * A game's choice is `engine` in its `wing.project.json`: a release such as `"7.0.7"`, or `"builtin"` for the engine
 * Wing ships in `vendor/`. A game that never chose runs on the newest compatible release this Wing has ready, and on
 * the engine Wing ships until there is one. A release older than `ENGINE_MINIMUM` cannot be chosen: Wing's runtime
 * needs what came into the engine after it.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PACKAGES_TSCONFIG } from './engine-packer.mjs';
import { writeJsonDurable } from './durable-file.mjs';

const WING_DIR = path.resolve(import.meta.dirname, '..');
/** The engine Wing ships, as the stage and the exports read it: `egret2d/` and `egret3d/`. */
export const BUILTIN_ENGINE_DIR = path.join(WING_DIR, 'vendor');
/** The source engine a transient Studio edit runs on, without publishing project metadata in the copy. */
export const STUDIO_EDIT_ENGINE_FILE = path.join('.wing', 'studio', 'edit-engine.json');
const PACKER = path.join(import.meta.dirname, 'engine-packer.mjs');

/**
 * The oldest release Wing's runtime works with. `public/runtime/wing-sdk.mjs` relies on what came into the engine
 * after 7.0.6, merged on 2026-12-08: CSS font lists and `game.fontFamily`, `afterFrame`, fixed touch controls that
 * give way to a modal view, the sweep of a 3D game's scene on restart and the music fixes. An older engine breaks or
 * degrades Wing's games, so its releases are shown and cannot be chosen.
 */
export const ENGINE_MINIMUM = '7.0.7';
/** Why, in the words the workbench shows. */
export const ENGINE_MINIMUM_REASON =
  'Wing 的运行时用到 7.0.6 之后才加入引擎的功能：CSS 字体列表与 game.fontFamily、afterFrame、模态界面下让位的触屏按键、3D 游戏重开时清理场景和音乐修复。';
/**
 * Whether the engine Wing ships is newer than the release its files are numbered as: true while Wing serves an engine
 * packed from the repository after that release. Set it to false when `vendor/` is packed from a release itself.
 */
export const BUILTIN_ENGINE_UNRELEASED = false;
/** How many releases the workbench offers. */
export const ENGINE_LIST_SIZE = 5;
/** The packages of a release, each downloaded and kept whole. The first three make the files Wing serves. */
export const ENGINE_PACKAGES = Object.freeze([
  '@egret/contracts',
  '@egret/runtime',
  '@egret/engine',
  '@egret/project',
  '@egret/spine'
]);
/** How long the list of releases is taken as current. Offline, the last list is used however old. */
export const ENGINE_LIST_TTL_MS = 6 * 60 * 60 * 1000;
/** Where the releases are read from. */
export const DEFAULT_ENGINE_SOURCES = Object.freeze({
  npm: 'https://registry.npmjs.org/',
  github: 'https://api.github.com/repos/cnedwin/Egret_rebuild/releases'
});

const LIST_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 180_000;
const PACK_TIMEOUT_MS = 5 * 60_000;
const MAX_JSON_BYTES = 16 * 1024 * 1024;
const MAX_TARBALL_BYTES = 64 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 256 * 1024 * 1024;
const MAX_TAR_ENTRIES = 20_000;
const RELEASE = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

/** An error whose message the workbench shows as it is. */
export class EngineError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    Object.assign(this, extra);
  }
}

/**
 * The sources Wing reads releases from, as its environment sets them: `EGRET_WING_NPM_REGISTRY` names another npm
 * registry (a mirror), `EGRET_WING_ENGINE_RELEASES` another GitHub releases address, and `EGRET_WING_ENGINE_OFFLINE=1`
 * none, so that only the engine Wing ships and the versions already kept are offered.
 */
export function engineSourcesFromEnvironment(env = process.env) {
  if (/^(1|true|yes|on)$/i.test(String(env.EGRET_WING_ENGINE_OFFLINE || ''))) return null;
  return {
    npm: env.EGRET_WING_NPM_REGISTRY || DEFAULT_ENGINE_SOURCES.npm,
    github: env.EGRET_WING_ENGINE_RELEASES || DEFAULT_ENGINE_SOURCES.github
  };
}

/** Whether `value` is a release: three numbers, no prerelease name. */
export function isRelease(value) {
  return typeof value === 'string' && RELEASE.test(value);
}

/** Compares two releases: negative when `a` is older. */
export function compareVersions(a, b) {
  const left = a.split('.').map(Number),
    right = b.split('.').map(Number);
  for (let index = 0; index < 3; index++) if (left[index] !== right[index]) return left[index] - right[index];
  return 0;
}

/** The newest `count` releases of a list, newest first, without repeats. */
export function newestReleases(versions, count = ENGINE_LIST_SIZE) {
  return [...new Set(versions.filter(isRelease))].sort((a, b) => compareVersions(b, a)).slice(0, count);
}

/**
 * Whether a release can run Wing's games: not older than `ENGINE_MINIMUM`, and, once it is packed, with every entry
 * and every name Wing's runtime reads. The reason is in the workbench's words.
 */
export function compatibilityOf(version, record = null) {
  if (!isRelease(version)) return { compatible: false, reason: '不是正式发布的版本号。' };
  if (compareVersions(version, ENGINE_MINIMUM) < 0)
    return {
      compatible: false,
      belowMinimum: true,
      reason: `低于 Wing 需要的 ${ENGINE_MINIMUM}。${ENGINE_MINIMUM_REASON}`
    };
  const missing = [...(record?.missingEntries ?? []), ...Object.values(record?.missingExports ?? {}).flat()];
  if (missing.length)
    return {
      compatible: false,
      reason: `缺少 Wing 的运行时需要的部分：${[...new Set(missing)].slice(0, 6).join('、')}${missing.length > 6 ? ' 等' : ''}。`
    };
  return { compatible: true, reason: '' };
}

/** The version of the engine Wing ships, from its 2D file's manifest. */
export function builtinEngineVersion() {
  try {
    return String(
      JSON.parse(fs.readFileSync(path.join(BUILTIN_ENGINE_DIR, 'egret2d', 'package.json'), 'utf8')).version
    );
  } catch {
    return '';
  }
}

/** The engine Wing ships, as the workbench names it. */
export function builtinEngine() {
  const version = builtinEngineVersion();
  return {
    version,
    label: BUILTIN_ENGINE_UNRELEASED ? `Wing 自带引擎（${version} 之后的开发版）` : `Wing 自带引擎（${version}）`
  };
}

/** A game's choice as Wing reads it: `default`, `builtin` or a release. Anything else is the default. */
export function engineChoiceOf(meta) {
  const value = meta?.engine;
  if (value === 'builtin' || isRelease(value)) return value;
  return 'default';
}

/** The version of the engine kept in `dir`, the engine Wing ships or a release under `<home>/engines/`. */
export function engineVersionOfDir(dir) {
  try {
    const record = JSON.parse(fs.readFileSync(path.join(dir, 'engine.json'), 'utf8'));
    if (isRelease(record?.version)) return record.version;
  } catch {}
  if (path.resolve(dir) === path.resolve(BUILTIN_ENGINE_DIR)) return builtinEngineVersion();
  try {
    return String(JSON.parse(fs.readFileSync(path.join(dir, 'egret2d', 'package.json'), 'utf8')).version);
  } catch {
    return builtinEngineVersion();
  }
}

// ---- Reading what the sources give --------------------------------------------------------------------------------

const headers = { 'User-Agent': 'egret-wing' };

function sourceUrl(base, rest = '') {
  const url = new URL(rest, base.endsWith('/') ? base : base + '/');
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new EngineError('ENGINE_SOURCE', '来源地址不是网址');
  return url.href;
}

/** The bytes at `url`, at most `maxBytes`, within `timeoutMs`. */
async function fetchBytes(
  fetchImpl,
  url,
  { timeoutMs = DOWNLOAD_TIMEOUT_MS, maxBytes = MAX_TARBALL_BYTES, accept } = {}
) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
    throw new EngineError('ENGINE_SOURCE', '下载地址不是网址：' + url);
  let response;
  try {
    response = await fetchImpl(parsed.href, {
      headers: accept ? { ...headers, Accept: accept } : headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    throw new EngineError(
      'ENGINE_UNREACHABLE',
      `连接不上 ${parsed.host}：${error?.cause?.code || error?.message || error}`
    );
  }
  if (!response.ok) {
    try {
      await response.body?.cancel();
    } catch {}
    throw new EngineError(
      response.status === 404 ? 'ENGINE_NOT_FOUND' : 'ENGINE_UNREACHABLE',
      `${parsed.host} 回答 HTTP ${response.status}`
    );
  }
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes)
    throw new EngineError('ENGINE_TOO_LARGE', `${parsed.pathname} 有 ${declared} 字节，超过上限`);
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maxBytes) throw new EngineError('ENGINE_TOO_LARGE', `${parsed.pathname} 超过 ${maxBytes} 字节的上限`);
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof EngineError) throw error;
    throw new EngineError('ENGINE_UNREACHABLE', `从 ${parsed.host} 下载中断：${error?.message || error}`);
  }
  return Buffer.concat(chunks.map(chunk => Buffer.from(chunk)));
}

async function fetchJson(fetchImpl, url, options = {}) {
  const bytes = await fetchBytes(fetchImpl, url, { timeoutMs: LIST_TIMEOUT_MS, maxBytes: MAX_JSON_BYTES, ...options });
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new EngineError('ENGINE_SOURCE', `${new URL(url).host} 给的不是 JSON`);
  }
}

/** The address of a package's document on an npm registry: `@egret/engine` as `@egret%2fengine`. */
function npmDocumentUrl(registry, name) {
  return sourceUrl(registry, name.replace('/', '%2f'));
}

const NPM_ACCEPT = 'application/vnd.npm.install-v1+json; q=1.0, application/json; q=0.8';

/** Every release of `@egret/engine` on the npm registry. */
export async function readNpmReleases(registry, fetchImpl = globalThis.fetch) {
  const document = await fetchJson(fetchImpl, npmDocumentUrl(registry, '@egret/engine'), { accept: NPM_ACCEPT });
  return Object.keys(document?.versions ?? {}).filter(isRelease);
}

/** The releases of the engine on GitHub: tags `v<release>` with the engine's npm package attached. */
export async function readGithubReleases(github, fetchImpl = globalThis.fetch) {
  const address = new URL(sourceUrl(github));
  // The address as given, without a slash added: `…/releases?per_page=100`.
  address.pathname = address.pathname.replace(/\/$/, '');
  address.searchParams.set('per_page', '100');
  const list = await fetchJson(fetchImpl, address.href, {
    accept: 'application/vnd.github+json'
  });
  if (!Array.isArray(list)) throw new EngineError('ENGINE_SOURCE', 'GitHub 给的发布列表不是列表');
  const releases = new Map();
  for (const release of list) {
    const version = /^v(\d+\.\d+\.\d+)$/.exec(String(release?.tag_name ?? ''))?.[1];
    if (!isRelease(version) || release.draft || release.prerelease) continue;
    const assets = Array.isArray(release.assets) ? release.assets : [];
    if (!assets.some(asset => asset?.name === registryAssetName('@egret/engine', version))) continue;
    releases.set(version, release);
  }
  return releases;
}

/** The file name of a package's npm archive attached to a GitHub release: `npm-egret-engine-7.0.7.tgz`. */
export function registryAssetName(name, version) {
  return 'npm-' + name.replace(/^@/, '').replace('/', '-') + '-' + version + '.tgz';
}

/**
 * Whether `bytes` are what an npm `integrity` names. Of the hashes it lists, the strongest Wing can compute is used.
 * Returns the hash used, or throws.
 */
export function checkIntegrity(bytes, integrity, what) {
  const known = ['sha512', 'sha384', 'sha256', 'sha1'];
  const hashes = String(integrity || '')
    .trim()
    .split(/\s+/)
    .map(item => /^(sha\d+)-([A-Za-z0-9+/=]+)$/.exec(item))
    .filter(match => match && known.includes(match[1]))
    .sort((a, b) => known.indexOf(a[1]) - known.indexOf(b[1]));
  if (!hashes.length) throw new EngineError('ENGINE_UNVERIFIED', `npm 没有给出 ${what} 的校验值，已拒绝`);
  const [, algorithm, expected] = hashes[0];
  const actual = crypto.createHash(algorithm).update(bytes).digest('base64');
  if (actual !== expected)
    throw new EngineError(
      'ENGINE_INTEGRITY',
      `${what} 下载的内容与 npm 记录的校验值不符（${algorithm}），已拒绝。可能是网络或镜像出了问题。`
    );
  return algorithm + '-' + expected;
}

/**
 * The archive of one exact release of a package on an npm registry, whose bytes match the SHA-512 that the registry
 * gives for it. A registry that gives none is refused.
 */
export async function fetchNpmPackage(registry, name, version, { fetchImpl = globalThis.fetch } = {}) {
  const document = await fetchJson(fetchImpl, npmDocumentUrl(registry, name), {
    accept: NPM_ACCEPT,
    timeoutMs: DOWNLOAD_TIMEOUT_MS
  });
  const dist = document?.versions?.[version]?.dist;
  if (!dist) throw new EngineError('ENGINE_NOT_FOUND', `npm 上没有 ${name}@${version}`);
  if (typeof dist.tarball !== 'string')
    throw new EngineError('ENGINE_SOURCE', `npm 没有给出 ${name}@${version} 的下载地址`);
  if (!/(?:^|\s)sha512-/.test(String(dist.integrity ?? '')))
    throw new EngineError('ENGINE_UNVERIFIED', `npm 没有给出 ${name}@${version} 的 SHA-512 校验值，已拒绝`);
  const bytes = await fetchBytes(fetchImpl, dist.tarball);
  return { url: dist.tarball, bytes, integrity: checkIntegrity(bytes, dist.integrity, `${name}@${version}`) };
}

// ---- Unpacking --------------------------------------------------------------------------------------------------

function tarString(block, start, length) {
  const field = block.subarray(start, start + length);
  const end = field.indexOf(0);
  return field.subarray(0, end === -1 ? field.length : end).toString('utf8');
}

function tarNumber(block, start, length) {
  const text = tarString(block, start, length).trim();
  return text ? parseInt(text, 8) : 0;
}

/**
 * Unpacks a gzipped package archive into `dest`, without its first directory (`package/`). Only plain files and
 * directories are taken; a link, or a path that leaves `dest`, refuses the archive. Nothing in it is run.
 */
export function extractPackage(tgz, dest, what = 'package') {
  let tar;
  try {
    tar = zlib.gunzipSync(tgz, { maxOutputLength: MAX_UNPACKED_BYTES });
  } catch (error) {
    throw new EngineError('ENGINE_ARCHIVE', `${what} 的压缩包解不开：${error?.message || error}`);
  }
  const root = path.resolve(dest);
  fs.mkdirSync(root, { recursive: true });
  let offset = 0,
    entries = 0,
    longName = null,
    paxPath = null;
  while (offset + 512 <= tar.length) {
    const block = tar.subarray(offset, offset + 512);
    if (block.every(byte => byte === 0)) break;
    const size = tarNumber(block, 124, 12);
    const type = String.fromCharCode(block[156] || 48);
    const body = tar.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (offset > tar.length) throw new EngineError('ENGINE_ARCHIVE', `${what} 的压缩包不完整`);
    if (++entries > MAX_TAR_ENTRIES) throw new EngineError('ENGINE_ARCHIVE', `${what} 的文件太多`);
    if (type === 'L') {
      longName = body.toString('utf8').replace(/\0+$/, '');
      continue;
    }
    if (type === 'x') {
      for (const record of body.toString('utf8').split('\n')) {
        const match = /^\d+ path=(.*)$/.exec(record);
        if (match) paxPath = match[1];
      }
      continue;
    }
    if (type === 'g') continue;
    const prefix = tarString(block, 345, 155);
    const name = paxPath ?? longName ?? (prefix ? prefix + '/' : '') + tarString(block, 0, 100);
    paxPath = longName = null;
    const parts = name.split('/').filter(part => part && part !== '.');
    if (parts.length < 2 && type !== '5') continue;
    const relative = parts.slice(1);
    if (relative.some(part => part === '..' || part.includes('\\') || part.includes(':')) || path.isAbsolute(name))
      throw new EngineError('ENGINE_ARCHIVE', `${what} 的压缩包里有越界的路径：${name}`);
    const target = path.resolve(root, ...relative);
    if (target !== root && !target.startsWith(root + path.sep))
      throw new EngineError('ENGINE_ARCHIVE', `${what} 的压缩包里有越界的路径：${name}`);
    if (type === '5') {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    if (type !== '0' && type !== '\0' && type !== '7')
      throw new EngineError('ENGINE_ARCHIVE', `${what} 的压缩包里有链接或特殊文件：${name}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  }
}

/** A package's manifest as unpacked under `dir`, which must name `name` at `version`. */
export function checkManifest(dir, name, version) {
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    throw new EngineError('ENGINE_ARCHIVE', `${name} 的压缩包里没有 package.json`);
  }
  if (manifest.name !== name || manifest.version !== version)
    throw new EngineError(
      'ENGINE_ARCHIVE',
      `下载到的是 ${manifest.name}@${manifest.version}，不是要的 ${name}@${version}，已拒绝`
    );
  return manifest;
}

/** Removes a folder of Wing's own, however long another process holds a file of it. */
export function removeTree(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {}
}

/** Moves a folder, waiting while Windows still holds a file of it. */
export async function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      if (attempt >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(error?.code)) throw error;
      await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1)));
    }
  }
}

/** Engine records are rebuilt from a release or a list fetched again, so no previous generation is kept. */
function writeJsonAtomic(file, value) {
  writeJsonDurable(file, value, { keepPrevious: false });
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// ---- The versions of one Wing home -----------------------------------------------------------------------------

/**
 * The releases one Wing home knows and keeps. `root` is `<home>/engines`; `sources` the npm registry and the GitHub
 * releases address, or null to read nothing from the network. `onChange` is told of every step of a download.
 */
export class EngineVersions {
  constructor({
    root,
    sources = null,
    fetchImpl = globalThis.fetch,
    onChange = () => {},
    wingDir = WING_DIR,
    maintain = true
  }) {
    this.root = path.resolve(root);
    this.sources = sources;
    this.fetchImpl = fetchImpl;
    this.onChange = onChange;
    this.wingDir = wingDir;
    this.jobs = new Map();
    this.failures = new Map();
    this.listing = null;
    this.listError = '';
    if (!maintain) return;
    fs.mkdirSync(this.root, { recursive: true });
    // Work a Wing closed during is not kept: a version is kept only once it is whole. Work of the last hour may be
    // another Wing's on the same home, still under way.
    for (const name of fs.readdirSync(this.root)) {
      if (!name.startsWith('.work-')) continue;
      try {
        if (Date.now() - fs.statSync(path.join(this.root, name)).mtimeMs > 60 * 60 * 1000)
          removeTree(path.join(this.root, name));
      } catch {}
    }
  }

  /** The folder a release is kept in, whether or not it is there. */
  versionDir(version) {
    if (!isRelease(version)) throw new EngineError('ENGINE_VERSION', `不是正式发布的版本号：${version}`);
    return path.join(this.root, version);
  }

  /** What was kept of a release, once it is whole: its record, `engine.json`. */
  readyRecord(version) {
    if (!isRelease(version)) return null;
    const record = readJson(path.join(this.root, version, 'engine.json'));
    return record?.version === version && record.verified === true ? record : null;
  }

  /** Every release kept whole, newest first. */
  readyVersions() {
    let names = [];
    try {
      names = fs.readdirSync(this.root);
    } catch {}
    return names.filter(name => this.readyRecord(name)).sort((a, b) => compareVersions(b, a));
  }

  /** The list of releases as last read, or null. */
  cachedList() {
    const list = readJson(path.join(this.root, 'versions.json'));
    return Array.isArray(list?.versions) ? list : null;
  }

  /** Reads the list of releases: from npm, from GitHub when npm cannot be reached, and keeps it. */
  async refreshList() {
    if (!this.sources) return this.cachedList();
    const errors = [];
    for (const [source, read] of [
      ['npm', () => readNpmReleases(this.sources.npm, this.fetchImpl)],
      ['github', async () => [...(await readGithubReleases(this.sources.github, this.fetchImpl)).keys()]]
    ]) {
      if (!this.sources[source]) continue;
      try {
        const versions = newestReleases(await read(), 50);
        const list = { schemaVersion: 1, fetchedAt: new Date().toISOString(), source, versions };
        writeJsonAtomic(path.join(this.root, 'versions.json'), list);
        this.listError = '';
        return list;
      } catch (error) {
        errors.push(`${source === 'npm' ? 'npm' : 'GitHub'}：${error?.message || error}`);
      }
    }
    this.listError = errors.join('；');
    return this.cachedList();
  }

  /** The list, read again when it is older than `ENGINE_LIST_TTL_MS` or when `refresh` asks. */
  async list({ refresh = false } = {}) {
    const cached = this.cachedList();
    const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < ENGINE_LIST_TTL_MS;
    if (this.sources && (refresh || !fresh)) {
      this.listing ??= this.refreshList().finally(() => {
        this.listing = null;
      });
      return await this.listing;
    }
    return cached;
  }

  /** The state of a release here: `ready`, `preparing`, `failed` or `absent`, with what a download is doing. */
  stateOf(version) {
    if (this.readyRecord(version)) return { state: 'ready' };
    const job = this.jobs.get(version);
    if (job) return { state: 'preparing', job: snapshotOf(job) };
    const failure = this.failures.get(version);
    if (failure) return { state: 'failed', error: failure.error };
    return { state: 'absent' };
  }

  /** A release as the workbench lists it. */
  describe(version) {
    const record = this.readyRecord(version);
    return {
      version,
      ...compatibilityOf(version, record),
      ...this.stateOf(version),
      ...(record
        ? {
            source: record.source,
            verified: record.verified,
            unverified: record.unverified ?? [],
            packedAt: record.packedAt
          }
        : {})
    };
  }

  /**
   * The releases the workbench offers, newest first: the newest `ENGINE_LIST_SIZE` of the list and of those kept
   * here, with `also` (a game's own choice) added when it is not among them.
   */
  async releases({ refresh = false, also = [] } = {}) {
    const list = await this.list({ refresh });
    const shown = newestReleases([...(list?.versions ?? []), ...this.readyVersions()]);
    for (const version of also) if (isRelease(version) && !shown.includes(version)) shown.push(version);
    return {
      releases: shown.sort((a, b) => compareVersions(b, a)).map(version => this.describe(version)),
      list: {
        source: list?.source ?? null,
        fetchedAt: list?.fetchedAt ?? null,
        error: this.listError,
        online: Boolean(this.sources)
      }
    };
  }

  /** The newest release of the list that Wing could run, ready here or not. */
  newestCompatible() {
    const list = this.cachedList();
    return (
      newestReleases([...(list?.versions ?? []), ...this.readyVersions()], 50).find(
        version => compatibilityOf(version, this.readyRecord(version)).compatible && !this.failures.has(version)
      ) ?? null
    );
  }

  /**
   * The engine a choice resolves to here: its version (null for Wing's own), the folder it is served from, and why
   * it falls back to Wing's own engine when it does. `wants` names a release to download for it.
   */
  resolveChoice(choice) {
    const builtin = builtinEngine();
    const own = (extra = {}) => ({
      choice,
      builtin: true,
      version: null,
      label: builtin.label,
      dir: BUILTIN_ENGINE_DIR,
      fallback: '',
      wants: null,
      ...extra
    });
    if (choice === 'builtin') return own();
    if (isRelease(choice)) {
      const record = this.readyRecord(choice);
      const compatibility = compatibilityOf(choice, record);
      if (record && compatibility.compatible)
        return {
          choice,
          builtin: false,
          version: choice,
          label: choice,
          dir: this.versionDir(choice),
          fallback: '',
          wants: null
        };
      // Wing ships this very release: the game has what it asked for, and nothing has to be downloaded.
      if (choice === builtin.version && !BUILTIN_ENGINE_UNRELEASED) return own();
      if (!compatibility.compatible)
        return own({ fallback: `这个游戏选的 ${choice} 不能用：${compatibility.reason}暂用 Wing 自带引擎。` });
      return own({
        fallback: `这个游戏选的 ${choice} 还没有下载到这台电脑，暂用 Wing 自带引擎。`,
        wants: choice
      });
    }
    // A game that never chose: the newest compatible release ready here, and a newer one to download when known. A
    // release Wing ships is ready too: one downloaded for an earlier Wing does not hide it.
    const ready = this.readyVersions().find(
      version =>
        compatibilityOf(version, this.readyRecord(version)).compatible &&
        (!isRelease(builtin.version) || compareVersions(version, builtin.version) > 0)
    );
    const newest = this.newestCompatible();
    const available = ready ?? builtin.version;
    const wants = newest && (!isRelease(available) || compareVersions(newest, available) > 0) ? newest : null;
    if (ready)
      return { choice, builtin: false, version: ready, label: ready, dir: this.versionDir(ready), fallback: '', wants };
    return own({ wants });
  }

  /** The engine a game in `projectDir` runs on, from its project metadata or a Studio edit's snapshot. */
  resolveProject(projectDir) {
    const file = path.join(projectDir, 'wing.project.json');
    const meta = readJson(file);
    if (meta || fs.existsSync(file)) return this.resolveChoice(engineChoiceOf(meta));
    return this.resolveChoice(engineChoiceOf(readJson(path.join(projectDir, STUDIO_EDIT_ENGINE_FILE))));
  }

  /** Every download under way. */
  snapshot() {
    return [...this.jobs.values()].map(snapshotOf);
  }

  /**
   * Downloads, checks and packs a release, once however many ask: resolves with its record when it is ready, rejects
   * with the reason when it fails. A release kept already resolves at once.
   */
  prepare(version) {
    if (!isRelease(version))
      return Promise.reject(new EngineError('ENGINE_VERSION', `不是正式发布的版本号：${version}`));
    const ready = this.readyRecord(version);
    if (ready) return Promise.resolve(ready);
    const running = this.jobs.get(version);
    if (running) return running.promise;
    if (!this.sources)
      return Promise.reject(new EngineError('ENGINE_OFFLINE', `Wing 没有可用的下载来源，${version} 无法下载。`));
    const job = {
      version,
      state: 'downloading',
      detail: '准备下载',
      source: null,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.jobs.set(version, job);
    this.failures.delete(version);
    this.#tell(job);
    job.promise = this.#run(job).then(
      record => {
        this.jobs.delete(version);
        Object.assign(job, { state: 'ready', detail: '已就绪', verified: record.verified });
        this.#tell(job);
        return record;
      },
      error => {
        this.jobs.delete(version);
        const message = error instanceof EngineError ? error.message : `出错了：${error?.message || error}`;
        this.failures.set(version, { error: message, at: new Date().toISOString() });
        Object.assign(job, { state: 'failed', detail: message, error: message });
        this.#tell(job);
        throw error instanceof EngineError ? error : new EngineError('ENGINE_FAILED', message);
      }
    );
    return job.promise;
  }

  #tell(job, changes = {}) {
    Object.assign(job, changes, { updatedAt: new Date().toISOString() });
    try {
      this.onChange(snapshotOf(job));
    } catch {}
  }

  async #run(job) {
    const { version } = job;
    const work = fs.mkdtempSync(path.join(this.root, '.work-' + version + '-'));
    try {
      // The packages as the repository holds them: `packages/<name>/`, third parties in `packages/node_modules/`.
      const packagesDir = path.join(work, 'packages');
      let fetched;
      try {
        fetched = await this.#fromNpm(job);
      } catch (npmError) {
        // A download that does not match its record is refused, not fetched again elsewhere.
        if (npmError?.code === 'ENGINE_INTEGRITY' || !this.sources.github) throw npmError;
        try {
          fetched = await this.#fromGithub(job);
        } catch (githubError) {
          if (githubError?.code === 'ENGINE_INTEGRITY' || githubError?.code === 'ENGINE_UNVERIFIED') throw githubError;
          throw new EngineError(
            'ENGINE_UNREACHABLE',
            `下载 ${version} 失败。npm：${npmError?.message || npmError}；GitHub：${githubError?.message || githubError}`
          );
        }
      }
      this.#tell(job, { state: 'verifying', detail: '解开并核对软件包' });
      const packages = {};
      for (const item of fetched.packages) {
        const dir = path.join(packagesDir, item.name.replace(/^@egret\//, ''));
        extractPackage(item.bytes, dir, item.name);
        checkManifest(dir, item.name, version);
        packages[item.name] = { url: item.url, bytes: item.bytes.length, ...item.check };
      }
      writeJsonAtomic(path.join(packagesDir, 'tsconfig.json'), PACKAGES_TSCONFIG);
      const thirdParty = {};
      for (const [name, wanted] of thirdPartyOf(packagesDir))
        thirdParty[name] = await this.#thirdParty(name, wanted, path.join(packagesDir, 'node_modules'), job);

      this.#tell(job, { state: 'building', detail: '用 esbuild 打包引擎' });
      const report = await runPacker({
        packagesDir,
        out: work,
        version,
        llms: path.join(BUILTIN_ENGINE_DIR, 'egret2d', 'llms.txt'),
        report: path.join(work, 'pack-report.json')
      });
      fs.rmSync(path.join(work, 'pack-report.json'), { force: true });
      fs.rmSync(path.join(work, 'pack-request.json'), { force: true });

      // The licences travel with every export of a game on this engine: the engine's, and each third party's.
      const engineDir = path.join(packagesDir, 'engine');
      for (const name of ['LICENSE', 'NOTICE']) {
        const file = path.join(engineDir, name);
        if (!fs.existsSync(file)) throw new EngineError('ENGINE_ARCHIVE', `@egret/engine 没有带 ${name}`);
        fs.copyFileSync(file, path.join(work, name));
      }
      for (const name of Object.keys(thirdParty)) {
        const dir = path.join(packagesDir, 'node_modules', ...name.split('/'));
        const licence = fs.readdirSync(dir).find(file => /^(licen[cs]e|copying)(\.|$)/i.test(file));
        if (!licence) throw new EngineError('ENGINE_ARCHIVE', `${name} 没有带许可证`);
        fs.copyFileSync(
          path.join(dir, licence),
          path.join(work, name.replace(/^@/, '').replace('/', '-') + '.LICENSE')
        );
      }
      const record = {
        schemaVersion: 1,
        version,
        source: fetched.source,
        verified: fetched.packages.every(item => item.check.verified),
        unverified: fetched.packages.filter(item => !item.check.verified).map(item => item.name),
        packages,
        thirdParty,
        bundler: report.bundler,
        packedAt: new Date().toISOString(),
        missingEntries: report.missingEntries,
        missingExports: report.missingExports,
        files: report.files,
        llms: 'wing'
      };
      record.compatible = compatibilityOf(version, record).compatible;
      writeJsonAtomic(path.join(work, 'engine.json'), record);
      const final = this.versionDir(version);
      if (this.readyRecord(version)) return this.readyRecord(version);
      removeTree(final);
      await renameWithRetry(work, final);
      return record;
    } finally {
      removeTree(work);
    }
  }

  async #fromNpm(job) {
    const { version } = job;
    const registry = this.sources.npm;
    if (!registry) throw new EngineError('ENGINE_SOURCE', '没有设置 npm 来源');
    this.#tell(job, { source: 'npm', detail: '读取 npm 上的版本信息' });
    const wanted = [];
    for (const name of ENGINE_PACKAGES) {
      const document = await fetchJson(this.fetchImpl, npmDocumentUrl(registry, name), { accept: NPM_ACCEPT });
      const dist = document?.versions?.[version]?.dist;
      if (!dist) throw new EngineError('ENGINE_NOT_FOUND', `npm 上没有 ${name}@${version}`);
      if (typeof dist.tarball !== 'string')
        throw new EngineError('ENGINE_SOURCE', `npm 没有给出 ${name}@${version} 的下载地址`);
      if (!dist.integrity)
        throw new EngineError('ENGINE_UNVERIFIED', `npm 没有给出 ${name}@${version} 的校验值，已拒绝`);
      wanted.push({ name, dist });
    }
    const packages = [];
    for (const [index, { name, dist }] of wanted.entries()) {
      this.#tell(job, { detail: `从 npm 下载 ${name}（${index + 1}/${wanted.length}）` });
      const bytes = await fetchBytes(this.fetchImpl, dist.tarball);
      const integrity = checkIntegrity(bytes, dist.integrity, `${name}@${version}`);
      packages.push({ name, url: dist.tarball, bytes, check: { verified: true, integrity } });
    }
    return { source: 'npm', packages };
  }

  async #fromGithub(job) {
    const { version } = job;
    this.#tell(job, { source: 'github', detail: 'npm 连不上，改从 GitHub 的发布页下载' });
    const release = (await readGithubReleases(this.sources.github, this.fetchImpl)).get(version);
    if (!release) throw new EngineError('ENGINE_NOT_FOUND', `GitHub 上没有 v${version} 的发布`);
    const assets = new Map(release.assets.map(asset => [asset.name, asset]));
    let listed;
    const packages = [];
    for (const [index, name] of ENGINE_PACKAGES.entries()) {
      const file = registryAssetName(name, version);
      const asset = assets.get(file);
      if (!asset?.browser_download_url)
        throw new EngineError('ENGINE_NOT_FOUND', `GitHub 发布 v${version} 里没有 ${file}`);
      // The digest GitHub gives each file, and else the one the release's own `release.json` lists.
      let expected = /^sha256:([0-9a-f]{64})$/.exec(String(asset.digest ?? ''))?.[1];
      let from = 'github-digest';
      if (!expected) {
        listed ??= await this.#releaseHashes(assets.get('release.json'));
        expected = listed.get(file);
        from = 'release.json';
      }
      if (!expected)
        throw new EngineError('ENGINE_UNVERIFIED', `GitHub 没有给出 ${name}@${version} 的 SHA-256 校验值，已拒绝。`);
      this.#tell(job, { detail: `从 GitHub 下载 ${name}（${index + 1}/${ENGINE_PACKAGES.length}）` });
      const bytes = await fetchBytes(this.fetchImpl, asset.browser_download_url);
      const actual = crypto.createHash('sha256').update(bytes).digest('hex');
      if (actual !== expected)
        throw new EngineError(
          'ENGINE_INTEGRITY',
          `${name}@${version} 从 GitHub 下载的内容与发布记录的 SHA-256 不符，已拒绝。`
        );
      packages.push({
        name,
        url: asset.browser_download_url,
        bytes,
        check: { verified: true, sha256: actual, by: from }
      });
    }
    return { source: 'github', packages };
  }

  /** The SHA-256 of each file a release's `release.json` lists, or none when it lists none. */
  async #releaseHashes(asset) {
    const hashes = new Map();
    if (!asset?.browser_download_url) return hashes;
    try {
      const record = await fetchJson(this.fetchImpl, asset.browser_download_url);
      for (const item of [...(record?.registry ?? []), ...(record?.packages ?? [])])
        if (typeof item?.file === 'string' && /^[0-9a-f]{64}$/.test(String(item.sha256)))
          hashes.set(item.file, item.sha256);
    } catch {}
    return hashes;
  }

  /**
   * A third-party package the engine imports, at the exact version it names: Wing's own copy when it has that
   * version, and else from npm, checked as the engine's packages are.
   */
  async #thirdParty(name, wanted, nodeModules, job) {
    const dest = path.join(nodeModules, ...name.split('/'));
    if (!isRelease(wanted))
      throw new EngineError('ENGINE_DEPENDENCY', `引擎要的 ${name}@${wanted} 不是确定的版本，Wing 不会替它挑选`);
    let own = path.join(this.wingDir, 'node_modules', ...name.split('/'));
    // robust-predicates exports its root index.js. npm may hoist our pinned copy to the consumer.
    if (this.wingDir === WING_DIR && name === 'robust-predicates' && !fs.existsSync(own)) {
      try {
        own = path.dirname(fileURLToPath(import.meta.resolve('robust-predicates')));
      } catch (error) {
        if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
      }
    }
    if (readJson(path.join(own, 'package.json'))?.version === wanted) {
      fs.cpSync(own, dest, { recursive: true });
      return { version: wanted, from: 'wing' };
    }
    if (!this.sources?.npm) throw new EngineError('ENGINE_DEPENDENCY', `Wing 没有引擎要的 ${name}@${wanted}`);
    this.#tell(job, { detail: `从 npm 下载引擎用到的 ${name}` });
    const document = await fetchJson(this.fetchImpl, npmDocumentUrl(this.sources.npm, name), { accept: NPM_ACCEPT });
    const dist = document?.versions?.[wanted]?.dist;
    if (!dist?.tarball) throw new EngineError('ENGINE_DEPENDENCY', `npm 上没有引擎要的 ${name}@${wanted}`);
    const bytes = await fetchBytes(this.fetchImpl, dist.tarball);
    const integrity = checkIntegrity(bytes, dist.integrity, `${name}@${wanted}`);
    extractPackage(bytes, dest, name);
    checkManifest(dest, name, wanted);
    return { version: wanted, from: 'npm', integrity };
  }
}

function snapshotOf(job) {
  const { promise, ...rest } = job;
  return { ...rest };
}

/** The third-party packages `@egret/contracts`, `@egret/runtime` and `@egret/engine` import, with their versions. */
function thirdPartyOf(packagesDir) {
  const wanted = new Map();
  for (const name of ['contracts', 'runtime', 'engine']) {
    const manifest = readJson(path.join(packagesDir, name, 'package.json')) ?? {};
    for (const [dependency, range] of Object.entries(manifest.dependencies ?? {}))
      if (!dependency.startsWith('@egret/')) wanted.set(dependency, String(range));
  }
  return wanted;
}

/** Runs the packer in a process of its own and returns its report. */
function runPacker(request) {
  const requestFile = path.join(request.out, 'pack-request.json');
  fs.writeFileSync(requestFile, JSON.stringify(request));
  return new Promise((resolve, reject) => {
    let stderr = '';
    const child = spawn(process.execPath, [PACKER, requestFile], {
      cwd: request.out,
      windowsHide: true,
      // Inside Electron the executable is Electron's; this runs it as Node.
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'ignore', 'pipe']
    });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
    }, PACK_TIMEOUT_MS);
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => {
      if (stderr.length < 4000) stderr += chunk;
    });
    child.on('error', error => {
      clearTimeout(timer);
      reject(new EngineError('ENGINE_BUILD', `打包引擎的进程没有启动：${error?.message || error}`));
    });
    child.on('close', code => {
      clearTimeout(timer);
      const report = code === 0 ? readJson(request.report) : null;
      if (report) resolve(report);
      else
        reject(
          new EngineError(
            'ENGINE_BUILD',
            `打包引擎失败：${stderr.trim().split('\n').slice(-3).join(' ') || '进程退出码 ' + code}`
          )
        );
    });
  });
}

// ---- The engines of the running Wing ---------------------------------------------------------------------------

let active = null;

/** The home's versions the running Wing uses: the server sets them when it starts. */
export function useEngineVersions(engines) {
  active = engines;
}

const enginesRoot = () => path.join(process.env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing'), 'engines');

/** Resolve an offline check without creating a home, cleaning downloads or changing the running server. */
export function inspectEngine(meta) {
  const engines = active ?? new EngineVersions({ root: enginesRoot(), maintain: false });
  return engines.resolveChoice(engineChoiceOf(meta));
}

/** The versions the running Wing uses; before a server starts, those of the default home, read from no source. */
export function engineVersions() {
  active ??= new EngineVersions({ root: enginesRoot() });
  return active;
}

/** The engine a game in `projectDir` runs on; without a folder, the engine a new game would run on. */
export function projectEngine(projectDir) {
  try {
    if (!projectDir) return engineVersions().resolveChoice('default');
    return engineVersions().resolveProject(projectDir);
  } catch {
    const builtin = builtinEngine();
    return {
      choice: 'default',
      builtin: true,
      version: null,
      label: builtin.label,
      dir: BUILTIN_ENGINE_DIR,
      fallback: '',
      wants: null
    };
  }
}

/** The folder of the engine a game in `projectDir` runs on: `egret2d/` and `egret3d/` are in it. */
export function projectEngineDir(projectDir) {
  return projectEngine(projectDir).dir;
}

/** The version a game in `projectDir` runs on, as its agent's task names it. */
export function projectEngineVersion(projectDir) {
  return projectEngine(projectDir).version ?? builtinEngineVersion();
}
