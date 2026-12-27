// SPDX-License-Identifier: Apache-2.0
// Prebuilt hosts for players' packages. CI builds the host of each target
// and publishes it, with its notices, on a GitHub release named
// desktop-host-v<version>, the version in the host's Cargo.toml. The
// release's desktop-host.json names the digest of the sources the hosts were
// built from: the Cargo files, sources and headers of the host and of the
// native runtime it links, plus the embedded replay script. Wing uses a
// prebuilt host only if its source digest matches the kit. Otherwise Wing
// builds the host with Cargo.
//
//   node release.mjs source
//   node release.mjs stage --host <built host> --notices <notices file> --target <target> --out <folder>
//   node release.mjs merge --dir <folder of the staged targets> --version <version>
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {noticesStatus, platformOf} from './package.mjs';
import {architecturesOf} from './steam.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The crates the host is built from, relative to the root of the repository or kit. */
export const HOST_CRATES = Object.freeze(['runtime-sdk/desktop/host', 'runtime-sdk/native']);
/** The files of a crate that a build reads: these, and every file under the folders below. */
const CRATE_FILES = ['Cargo.toml', 'Cargo.lock', 'build.rs', '.cargo/config.toml'];
const CRATE_FOLDERS = ['src', 'include'];
/** Files that file managers leave in the folders they show, which no build reads. */
const SYSTEM_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);
/** The targets a host is built for: the system and processor a player's package runs on. */
export const TARGETS = Object.freeze({
  'windows-x64': {platform: 'windows', arch: 'x64'},
  'windows-arm64': {platform: 'windows', arch: 'arm64'},
  'linux-x64': {platform: 'linux', arch: 'x64'},
  'linux-arm64': {platform: 'linux', arch: 'arm64'},
  'macos-arm64': {platform: 'macos', arch: 'arm64'},
  'macos-x64': {platform: 'macos', arch: 'x64'}
});
/** The tag of the release that holds the hosts of a version. */
export const releaseTag = version => `desktop-host-v${version}`;
export const MANIFEST = 'desktop-host.json';
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** The target of a system and processor as Node names them, or null. */
export function targetOf(system = process.platform, cpu = process.arch) {
  const platform = {win32: 'windows', darwin: 'macos', linux: 'linux'}[system];
  const name = `${platform}-${cpu}`;
  return Object.hasOwn(TARGETS, name) ? name : null;
}

/** The names of a target's host and notices in a release; a kept host goes by the names a build gives them. */
export function assetNames(target) {
  if (!Object.hasOwn(TARGETS, target)) throw Error(`Not a host target: ${target}`);
  return {host: `egret-desktop-${target}${TARGETS[target].platform === 'windows' ? '.exe' : ''}`,
    notices: `egret-desktop-third-party-${target}.txt`};
}

/** The version in the host's Cargo.toml under `root`. */
export function hostVersion(root = ROOT) {
  const text = readFileSync(path.join(root, HOST_CRATES[0], 'Cargo.toml'), 'utf8');
  const version = /^\[package\][^[]*?^version\s*=\s*"([^"]+)"/m.exec(text)?.[1];
  if (!VERSION.test(version ?? '')) throw Error('The host\'s Cargo.toml names no version of three numbers');
  return version;
}

function filesUnder(dir, prefix, into) {
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    const relative = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) filesUnder(path.join(dir, entry.name), relative, into);
    else if (entry.isFile() && !SYSTEM_FILES.has(entry.name)) into.push(relative);
    else if (!entry.isFile()) throw Error(`The host's sources may hold only files and folders, and ${relative} is neither`);
  }
}

/**
 * The digest of the sources a host is built from under `root`: of each file's
 * path and SHA-256, in the order of their paths, as package.mjs digests a
 * scene. Bytes are taken as they are; the repository keeps them so on every
 * system.
 */
export function hostSource(root = ROOT) {
  // main.rs embeds this file with include_str! from outside the two crate trees.
  const clock = 'runtime-sdk/desktop/fixed-step.js';
  if (!lstatSync(path.join(root, clock), {throwIfNoEntry: false})?.isFile())
    throw Error(`The host requires a regular file at ${clock}`);
  const files = [clock];
  for (const crate of HOST_CRATES) {
    for (const file of CRATE_FILES)
      if (statSync(path.join(root, crate, file), {throwIfNoEntry: false})?.isFile()) files.push(`${crate}/${file}`);
    for (const folder of CRATE_FOLDERS)
      if (statSync(path.join(root, crate, folder), {throwIfNoEntry: false})?.isDirectory())
        filesUnder(path.join(root, crate, folder), `${crate}/${folder}`, files);
  }
  if (!files.includes(`${HOST_CRATES[0]}/Cargo.toml`)) throw Error('No host sources: runtime-sdk/desktop/host/Cargo.toml is missing');
  files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const digest = createHash('sha256');
  for (const file of files) digest.update(`${file}\n${sha256(readFileSync(path.join(root, file)))}\n`);
  return {digest: digest.digest('hex'), files: files.length};
}

/** What Wing compares with a release: the version and the source digest of the host under `root`. */
export function hostRelease(root = ROOT) {
  return {version: hostVersion(root), source: hostSource(root).digest};
}

/**
 * Put a built host and its notices in `out` under the names of the release,
 * with desktop-host-<target>.json recording them. The host must be one of the
 * target's system and processor and its notices complete.
 */
export function stageHost({host, notices, target, out, root = ROOT, commit = null, rust = null}) {
  const names = assetNames(target);
  const {platform, arch} = TARGETS[target];
  const bytes = readFileSync(host);
  if (platformOf(bytes) !== platform || !architecturesOf(platform, bytes).includes(arch))
    throw Error(`${host} is not a ${platform} ${arch} executable`);
  const text = readFileSync(notices, 'utf8');
  if (noticesStatus(text) !== 'complete')
    throw Error(`The notices of the host are ${noticesStatus(text) ?? 'without a status'}, and a published host needs complete ones`);
  if (commit !== null && !/^[0-9a-f]{40}$/.test(commit)) throw Error('The commit is a full SHA-1 of 40 hex digits');
  mkdirSync(out, {recursive: true});
  const part = path.join(out, `desktop-host-${target}.json`);
  if (existsSync(part)) throw Error(`${out} already holds the host of ${target}`);
  copyFileSync(host, path.join(out, names.host));
  copyFileSync(notices, path.join(out, names.notices));
  const record = {schemaVersion: 1, version: hostVersion(root), target, platform, arch, source: hostSource(root),
    commit, rust, files: [
      {role: 'host', name: names.host, bytes: bytes.length, sha256: sha256(bytes)},
      {role: 'notices', name: names.notices, bytes: Buffer.byteLength(text), sha256: sha256(Buffer.from(text)), status: 'complete'}
    ]};
  writeFileSync(part, JSON.stringify(record, null, 2) + '\n', {flag: 'wx'});
  return record;
}

/**
 * Join the hosts staged in `dir` into the manifest of a release of `version`,
 * desktop-host.json, and SHA256SUMS. Every staged target must be of that
 * version, of one source digest and commit, with its files as recorded.
 * Returns the names of the files to publish.
 */
export function mergeHosts({dir, version}) {
  if (!VERSION.test(String(version))) throw Error(`Not a release version: ${version}`);
  const parts = readdirSync(dir).filter(name => /^desktop-host-[a-z0-9-]+\.json$/.test(name)).sort()
    .map(name => JSON.parse(readFileSync(path.join(dir, name), 'utf8')));
  if (!parts.length) throw Error(`${dir} holds no staged host`);
  const [first] = parts;
  const targets = {}, sums = [];
  for (const part of parts) {
    if (part.schemaVersion !== 1 || !Object.hasOwn(TARGETS, part.target))
      throw Error(`desktop-host-${part.target}.json is not a staged host`);
    if (part.version !== version)
      throw Error(`The host of ${part.target} is version ${part.version}, and the release is ${version}`);
    if (part.source?.digest !== first.source?.digest || part.commit !== first.commit)
      throw Error(`The hosts of ${first.target} and ${part.target} were built from different sources`);
    for (const file of part.files) {
      const bytes = readFileSync(path.join(dir, file.name));
      if (bytes.length !== file.bytes || sha256(bytes) !== file.sha256) throw Error(`${file.name} is not the file staged`);
      sums.push(`${file.sha256}  ${file.name}`);
    }
    targets[part.target] = {platform: part.platform, arch: part.arch, rust: part.rust, files: part.files};
  }
  const manifest = {schemaVersion: 1, version, tag: releaseTag(version), source: first.source, commit: first.commit, targets};
  const text = JSON.stringify(manifest, null, 2) + '\n';
  writeFileSync(path.join(dir, MANIFEST), text, {flag: 'wx'});
  sums.push(`${sha256(Buffer.from(text))}  ${MANIFEST}`);
  writeFileSync(path.join(dir, 'SHA256SUMS'), sums.sort((a, b) => (a.slice(66) < b.slice(66) ? -1 : 1)).join('\n') + '\n', {flag: 'wx'});
  return [MANIFEST, 'SHA256SUMS', ...parts.flatMap(part => part.files.map(file => file.name))];
}

/**
 * The files of `target` in a release's manifest, when it holds the host of
 * `version` built from the sources of digest `source`; otherwise why not, in
 * the words Wing shows.
 */
export function releaseFiles(manifest, {version, source, target}) {
  if (manifest?.schemaVersion !== 1 || manifest.version !== version) return {reason: `发布记录不是宿主 ${version} 的`};
  if (manifest.source?.digest !== source) return {reason: `发布的宿主 ${version} 由与本套件不同的源码构建`};
  const files = manifest.targets?.[target]?.files;
  const names = assetNames(target);
  const host = files?.find(file => file.role === 'host' && file.name === names.host);
  const notices = files?.find(file => file.role === 'notices' && file.name === names.notices && file.status === 'complete');
  if (!host || !notices) return {reason: `发布的宿主 ${version} 没有 ${target} 版`};
  for (const file of [host, notices])
    if (!Number.isSafeInteger(file.bytes) || file.bytes <= 0 || !/^[0-9a-f]{64}$/.test(String(file.sha256)))
      return {reason: `发布记录没有给出 ${file.name} 的大小和 SHA-256`};
  return {host, notices};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  const {values} = parseArgs({args: rest, options: {
    host: {type: 'string'}, notices: {type: 'string'}, target: {type: 'string'}, out: {type: 'string'},
    dir: {type: 'string'}, version: {type: 'string'}, commit: {type: 'string'}, rust: {type: 'string'}
  }});
  if (command === 'source') console.log(JSON.stringify({version: hostVersion(), ...hostSource()}));
  else if (command === 'stage' && values.host && values.notices && values.target && values.out)
    console.log(JSON.stringify(stageHost({host: values.host, notices: values.notices, target: values.target,
      out: values.out, commit: values.commit ?? null, rust: values.rust ?? null})));
  else if (command === 'merge' && values.dir && values.version)
    console.log(mergeHosts({dir: values.dir, version: values.version}).join('\n'));
  else
    throw Error('Supply source | stage --host <built host> --notices <notices file> --target <target> --out <folder> ' +
      '[--commit <sha>] [--rust <version>] | merge --dir <folder> --version <version>');
}
