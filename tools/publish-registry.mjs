// SPDX-License-Identifier: Apache-2.0
// Usage: node tools/publish-registry.mjs --release <directory> [--browser <directory> | --product rsdk|migrate|egs|bones]
//                                        [--agent-tools] [--trusted] [--dry-run | --verify-only]
// Publishes the five registry archives of a release to the public npm registry, each after those it depends on. The
// directory holds release.json and the npm-*.tgz archives as downloaded from the GitHub release. Before anything is
// published every archive is held to the size and SHA-256 that release.json records, and its manifest to the release's
// version. With --browser, the two browser packages that tools/pack-browser-npm.mjs made from the same release follow,
// each held to the browser-npm.json beside them. A package already on the registry at that version is not published
// again: its integrity must equal the archive's. After publishing, the registry's integrity of each package is read back
// and compared, waiting up to five minutes for the registry to serve the new version. Publishing uses the npm login of
// the person running it, or with --trusted the trusted publishing of a GitHub Actions job; with --dry-run npm only shows
// what it would send. --verify-only requires every version to be present with matching bytes and never runs publish.
//
// With --product, the directory holds a product release record and its archives. RSDK, Egret Migrate, Bones and EGS
// use separate records and the same public registry byte checks.
import fs from 'node:fs';
import { AGENT_PACKAGES } from './agent-kit/stage.mjs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { registryArchiveName, registryTag, RELEASE_PACKAGES, RELEASE_VERSION } from './pack-release.mjs';

/** The browser packages tools/pack-browser-npm.mjs makes for npm, in the order they are published. */
export const BROWSER_PACKAGES = Object.freeze(['@egret/2d', '@egret/3d']);

/**
 * The independently versioned products whose GitHub releases carry archives for the public registry: the record each
 * release attaches and the packages it lists for npm, in the order they are published.
 */
export const PRODUCT_RELEASES = Object.freeze({
  bones: Object.freeze({ manifest: 'bones-release.json', packages: Object.freeze(['@egret/bones']) }),
  egs: Object.freeze({
    manifest: 'egs-release.json',
    packages: Object.freeze(['@egret/egs', '@egret/egs-client'])
  }),
  rsdk: Object.freeze({
    manifest: 'rsdk-release.json',
    packages: Object.freeze(['@egret/rsdk', '@egret/rsdk-build-tools'])
  }),
  migrate: Object.freeze({ manifest: 'migrate-release.json', packages: Object.freeze(['@egret/migrate']) })
});

const refuse = (code, message) => Object.assign(new Error(code + ': ' + message), { code });

/** The package.json an archive holds. */
export function archiveManifest(file) {
  const tar = zlib.gunzipSync(fs.readFileSync(file));
  for (let at = 0; at + 512 <= tar.length; ) {
    const header = tar.subarray(at, at + 512);
    if (header.every(byte => byte === 0)) break;
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, ''),
      size = parseInt(header.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8);
    if (name === 'package/package.json') return JSON.parse(tar.subarray(at + 512, at + 512 + size).toString('utf8'));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  throw refuse('REGISTRY_ARCHIVE', path.basename(file) + ' holds no package/package.json');
}

/**
 * The registry archives of the release in `directory`, each held to what release.json records. Returns, in the order
 * they are published, each package's name, version, file, tag and the integrity npm will report for it.
 */
export function checkRegistryRelease(directory, agentTools = false) {
  const release = JSON.parse(fs.readFileSync(path.join(directory, 'release.json'), 'utf8'));
  const { version } = release;
  if (typeof version !== 'string' || !RELEASE_VERSION.test(version))
    throw refuse('REGISTRY_VERSION', 'release.json names no release version');
  const expected = RELEASE_PACKAGES.map(name => '@egret/' + name);
  const rows = [...(release.registry ?? [])];
  if (agentTools) {
    if (
      !/^[a-f0-9]{40}$/.test(release.guideCommit) ||
      (release.sourceCommit !== undefined && release.guideCommit !== release.sourceCommit)
    )
      throw refuse('REGISTRY_GUIDE', 'Mismatched guide source commit');
    expected.push(...AGENT_PACKAGES);
    rows.push(...(release.agentTools ?? []));
  }
  if (JSON.stringify(rows.map(row => row.name)) !== JSON.stringify(expected))
    throw refuse('REGISTRY_PACKAGES', 'release.json does not list the registry archives of ' + expected.join(', '));
  return rows.map(row => {
    if (row.file !== registryArchiveName(row.name, version) || row.tag !== registryTag(version))
      throw refuse('REGISTRY_RECORD', row.name + ' is recorded as ' + row.file + ' for ' + row.tag);
    const file = path.join(directory, row.file);
    if (!fs.existsSync(file)) throw refuse('REGISTRY_MISSING', row.file + ' is not in ' + directory);
    const bytes = fs.readFileSync(file);
    if (bytes.byteLength !== row.bytes || crypto.createHash('sha256').update(bytes).digest('hex') !== row.sha256)
      throw refuse('REGISTRY_DIGEST', row.file + ' is not the archive release.json records');
    const manifest = archiveManifest(file);
    if (manifest.name !== row.name || manifest.version !== version || 'private' in manifest)
      throw refuse('REGISTRY_MANIFEST', row.file + ' holds ' + manifest.name + '@' + manifest.version);
    // On the registry a package of the release names the others by its own version, never by an address.
    for (const [name, range] of Object.entries(manifest.dependencies ?? {}))
      if (expected.includes(name) && range !== version)
        throw refuse('REGISTRY_DEPENDENCY', row.file + ' names ' + name + ' as ' + range);
    const integrity = 'sha512-' + crypto.createHash('sha512').update(bytes).digest('base64');
    return { name: row.name, version, file, tag: row.tag, integrity };
  });
}

/**
 * The browser packages in `directory` that tools/pack-browser-npm.mjs made from the release in `release`. Their
 * browser-npm.json must name that release.json by its SHA-256, its version and its source commit, and each archive is
 * held to the size, SHA-256 and integrity recorded there and to its manifest's name and version.
 */
export function checkBrowserRelease(release, directory) {
  const index = fs.readFileSync(path.join(release, 'release.json'));
  const record = JSON.parse(index.toString('utf8'));
  const result = JSON.parse(fs.readFileSync(path.join(directory, 'browser-npm.json'), 'utf8'));
  if (
    result.manifestSha256 !== crypto.createHash('sha256').update(index).digest('hex') ||
    result.version !== record.version ||
    result.sourceCommit !== record.sourceCommit
  )
    throw refuse('BROWSER_RELEASE', 'browser-npm.json was not made from this release.json');
  const rows = result.packages ?? [];
  if (JSON.stringify(rows.map(row => row.name)) !== JSON.stringify(BROWSER_PACKAGES))
    throw refuse('BROWSER_PACKAGES', 'browser-npm.json does not list ' + BROWSER_PACKAGES.join(', '));
  return rows.map(row => {
    if (typeof row.file !== 'string' || path.basename(row.file) !== row.file)
      throw refuse('BROWSER_RECORD', row.name + ' is recorded as ' + row.file);
    const file = path.join(directory, row.file);
    if (!fs.existsSync(file)) throw refuse('BROWSER_MISSING', row.file + ' is not in ' + directory);
    const bytes = fs.readFileSync(file);
    const integrity = 'sha512-' + crypto.createHash('sha512').update(bytes).digest('base64');
    if (
      bytes.byteLength !== row.bytes ||
      crypto.createHash('sha256').update(bytes).digest('hex') !== row.sha256 ||
      integrity !== row.integrity
    )
      throw refuse('BROWSER_DIGEST', row.file + ' is not the archive browser-npm.json records');
    const manifest = archiveManifest(file);
    if (manifest.name !== row.name || manifest.version !== record.version || 'private' in manifest)
      throw refuse('BROWSER_MANIFEST', row.file + ' holds ' + manifest.name + '@' + manifest.version);
    return { name: row.name, version: record.version, file, tag: registryTag(record.version), integrity };
  });
}

/**
 * The public-registry archives of the RSDK, Egret Migrate, Bones or EGS release in `directory`. The release record must name a
 * release version and list exactly the product's npm packages; each archive is held to the size, SHA-256 and integrity
 * recorded there and to its manifest's name and version. Archives the record lists for another registry are not read.
 */
export function checkProductRelease(directory, product) {
  const known = Object.hasOwn(PRODUCT_RELEASES, product) ? PRODUCT_RELEASES[product] : undefined;
  if (known === undefined) throw refuse('PRODUCT_UNKNOWN', 'no product ' + product);
  const record = JSON.parse(fs.readFileSync(path.join(directory, known.manifest), 'utf8'));
  const { version } = record;
  if (typeof version !== 'string' || !RELEASE_VERSION.test(version))
    throw refuse('PRODUCT_VERSION', known.manifest + ' names no release version');
  const rows = (Array.isArray(record.packages) ? record.packages : []).filter(row => row?.registry === 'npm');
  if (JSON.stringify(rows.map(row => row.name)) !== JSON.stringify(known.packages))
    throw refuse('PRODUCT_PACKAGES', known.manifest + ' does not list ' + known.packages.join(', ') + ' for npm');
  return rows.map(row => {
    if (typeof row.file !== 'string' || path.basename(row.file) !== row.file || !row.file.endsWith('.tgz'))
      throw refuse('PRODUCT_RECORD', row.name + ' is recorded as ' + row.file);
    const file = path.join(directory, row.file);
    if (!fs.existsSync(file)) throw refuse('PRODUCT_MISSING', row.file + ' is not in ' + directory);
    const bytes = fs.readFileSync(file);
    const integrity = 'sha512-' + crypto.createHash('sha512').update(bytes).digest('base64');
    if (
      bytes.byteLength !== row.bytes ||
      crypto.createHash('sha256').update(bytes).digest('hex') !== row.sha256 ||
      integrity !== row.integrity
    )
      throw refuse('PRODUCT_DIGEST', row.file + ' is not the archive ' + known.manifest + ' records');
    const manifest = archiveManifest(file);
    if (manifest.name !== row.name || manifest.version !== version || 'private' in manifest)
      throw refuse('PRODUCT_MANIFEST', row.file + ' holds ' + manifest.name + '@' + manifest.version);
    return { name: row.name, version, file, tag: registryTag(version), integrity };
  });
}

/**
 * Refuses unless npm can publish through trusted publishing here: a GitHub Actions job that may ask for an OIDC token
 * (`permissions: id-token: write`), and no NODE_AUTH_TOKEN, which npm would send in place of the token it exchanges.
 */
export function assertTrustedPublishing(env = process.env) {
  if (!env.ACTIONS_ID_TOKEN_REQUEST_URL || !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)
    throw refuse('REGISTRY_TRUSTED', 'trusted publishing needs a GitHub Actions job with id-token: write');
  if (env.NODE_AUTH_TOKEN)
    throw refuse('REGISTRY_TRUSTED', 'NODE_AUTH_TOKEN is set and npm would send it instead of trusted publishing');
}

/** Runs npm and returns what it printed; with `show`, npm talks to the person directly, as for a sign-in. */
function runNpm(npm, args, show = false) {
  const result = spawnSync(npm, args, {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    stdio: show ? 'inherit' : 'pipe'
  });
  return { ok: result.status === 0, out: String(result.stdout ?? '').trim(), err: String(result.stderr ?? '') };
}

/** The integrity the registry holds for name@version, or undefined when it has no such version. */
function publishedIntegrity(npm, name, version) {
  const seen = runNpm(npm, ['view', name + '@' + version, 'dist.integrity']);
  if (seen.ok) return seen.out || undefined;
  if (/E404|404 Not Found|is not in this registry/.test(seen.err)) return undefined;
  throw refuse('REGISTRY_VIEW', 'cannot read ' + name + '@' + version + ' from the registry: ' + seen.err.slice(-300));
}

/** Waits this many milliseconds without returning to the event loop. */
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * The integrity `view` reads for a version once a publish has been accepted. The registry can take a few minutes to
 * serve a new version, so an absent one (undefined) is asked for again, `waitMs` apart, up to `attempts` times.
 */
export function readBack(view, attempts = 100, waitMs = 10000) {
  for (let attempt = 1; ; attempt++) {
    const integrity = view();
    if (integrity !== undefined || attempt >= attempts) return integrity;
    pause(waitMs);
  }
}

export function publishRegistry({
  release,
  browser,
  product,
  agentTools = false,
  trusted = false,
  dryRun = false,
  verifyOnly = false,
  npm = 'npm',
  inspect = publishedIntegrity
}) {
  if (verifyOnly && dryRun) throw refuse('REGISTRY_OPTIONS', 'choose either --verify-only or --dry-run');
  if (product !== undefined && (browser !== undefined || agentTools))
    throw refuse('REGISTRY_OPTIONS', 'a product release has no engine companions');
  const packages =
    product !== undefined ? checkProductRelease(release, product) : checkRegistryRelease(release, agentTools);
  if (browser !== undefined) packages.push(...checkBrowserRelease(release, browser));
  // A trusted publisher has no login to show: npm exchanges the job's OIDC token when it publishes.
  if (trusted) assertTrustedPublishing();
  else if (!verifyOnly && !dryRun && !runNpm(npm, ['whoami']).ok) throw refuse('REGISTRY_LOGIN', 'run npm login first');
  const done = [];
  for (const item of packages) {
    const before = inspect(npm, item.name, item.version);
    if (before !== undefined) {
      if (before !== item.integrity)
        throw refuse('REGISTRY_TAKEN', item.name + '@' + item.version + ' is on the registry with other bytes');
      done.push({ ...item, state: 'already published' });
      continue;
    }
    if (verifyOnly) throw refuse('REGISTRY_UNPUBLISHED', item.name + '@' + item.version + ' is absent from npm');
    const args = ['publish', item.file, '--tag', item.tag, '--access', 'public', '--ignore-scripts'];
    if (dryRun) args.push('--dry-run');
    if (!runNpm(npm, args, true).ok) throw refuse('REGISTRY_PUBLISH', 'npm publish of ' + item.name + ' failed');
    if (!dryRun && readBack(() => publishedIntegrity(npm, item.name, item.version)) !== item.integrity)
      throw refuse('REGISTRY_READBACK', item.name + '@' + item.version + ' does not read back as the archive');
    done.push({ ...item, state: dryRun ? 'dry run' : 'published' });
  }
  return done;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const usage =
    'Usage: node tools/publish-registry.mjs --release <directory> [--browser <directory> | --product rsdk|migrate|egs|bones]' +
    ' [--agent-tools] [--trusted] [--dry-run | --verify-only]';
  const args = process.argv.slice(2),
    options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--dry-run' && !('dryRun' in options)) options.dryRun = true;
    else if (args[i] === '--verify-only' && !('verifyOnly' in options)) options.verifyOnly = true;
    else if (args[i] === '--agent-tools' && !('agentTools' in options)) options.agentTools = true;
    else if (args[i] === '--trusted' && !('trusted' in options)) options.trusted = true;
    else if (args[i] === '--browser' && args[i + 1] !== undefined && !('browser' in options))
      options.browser = path.resolve(args[++i]);
    else if (args[i] === '--product' && Object.hasOwn(PRODUCT_RELEASES, args[i + 1] ?? '') && !('product' in options))
      options.product = args[++i];
    else if (args[i] === '--release' && args[i + 1] !== undefined && !('release' in options))
      options.release = path.resolve(args[++i]);
    else throw new TypeError(usage);
  }
  if (options.release === undefined) throw new TypeError(usage);
  for (const item of publishRegistry(options))
    console.log(item.name + '@' + item.version + '  ' + item.tag + '  ' + item.state + '  ' + item.integrity);
}
