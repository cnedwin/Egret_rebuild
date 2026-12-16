// SPDX-License-Identifier: Apache-2.0
// Read-only: node tools/check-npm-next.mjs <stable-version> <package>...
// Release workflow: --preflight | --plan | --sync <release-tag>. Only --sync can write, via GitHub OIDC.
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { AGENT_PACKAGES } from './agent-kit/stage.mjs';
import { RELEASE_PACKAGES, RELEASE_VERSION } from './pack-release.mjs';
import { assertTrustedPublishing, BROWSER_PACKAGES, PRODUCT_RELEASES } from './publish-registry.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The public registry's dist-tags endpoint for a package. */
export const distTagsUrl = name => 'https://registry.npmjs.org/-/package/' + name.replace('/', '%2f') + '/dist-tags';

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

function valid(value) {
  if (typeof value !== 'string' || !RELEASE_VERSION.test(value)) return false;
  const match = VERSION.exec(value);
  return !!match && !match[4]?.split('.').some(part => /^0\d+$/.test(part));
}

/** Compares two release versions as semver does, a prerelease below its release: negative, zero or positive. */
export function compareVersions(a, b) {
  const x = VERSION.exec(a),
    y = VERSION.exec(b);
  if (!valid(a) || !valid(b)) throw new TypeError('Not a release version');
  for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i]);
  if (x[4] === y[4]) return 0;
  if (x[4] === undefined) return 1;
  if (y[4] === undefined) return -1;
  const p = x[4].split('.'),
    q = y[4].split('.');
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return -1;
    if (q[i] === undefined) return 1;
    const m = /^\d+$/.test(p[i]),
      n = /^\d+$/.test(q[i]);
    if (m && n && p[i].length !== q[i].length) return p[i].length - q[i].length;
    if (m !== n) return m ? -1 : 1;
    if (p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
  }
  return 0;
}

/** Parse the product prefix once. Independently versioned products have a hyphen even on stable releases. */
export function releaseTarget(tag, agentTools = false) {
  const match = /^(?:(rsdk|migrate|egs|bones)-)?v(.+)$/.exec(tag);
  if (!match || !valid(match[2])) throw new TypeError('Invalid npm release tag');
  return {
    version: match[2],
    names: match[1]
      ? PRODUCT_RELEASES[match[1]].packages
      : [...RELEASE_PACKAGES.map(name => '@egret/' + name), ...BROWSER_PACKAGES, ...(agentTools ? AGENT_PACKAGES : [])]
  };
}

function nextState(version, tags) {
  if (!tags || !valid(tags.latest)) return 'unknown';
  if (tags.next === undefined) return 'missing';
  if (!valid(tags.next)) return 'unknown';
  return compareVersions(tags.next, version) < 0 ? 'behind' : 'current';
}

export function judgeNextTags(version, tagsByName) {
  if (!valid(version) || version.includes('-')) throw new TypeError('Not a stable version: ' + version);
  return Object.entries(tagsByName).map(([name, tags]) => ({
    name,
    state: nextState(version, tags),
    next: tags?.next
  }));
}

/** A package's dist-tags from the public registry, or undefined when they cannot be read. */
async function readTags(name) {
  try {
    const response = await fetch(distTagsUrl(name), { signal: AbortSignal.timeout(10_000), cache: 'no-store' });
    if (!response.ok) return undefined;
    const tags = await response.json();
    return tags && typeof tags === 'object' && !Array.isArray(tags) ? tags : undefined;
  } catch {
    return undefined;
  }
}

/**
 * npm publish itself moves a tag. Reject a late dispatch before that point. After installation, require the
 * intended stable release on latest. A newer preview must survive a stable maintenance release.
 */
export async function reconcileNext(
  tag,
  { read = readTags, write, wait = delay, preflight = false, agentTools = false } = {}
) {
  const { version, names } = releaseTarget(tag, agentTools);
  const preview = version.includes('-');
  async function inspect(name, confirm = false) {
    for (let i = 0; i < 6; i++) {
      if (i) await wait(1000 * 2 ** i);
      const tags = await read(name);
      const state = nextState(version, tags);
      if (state === 'unknown') continue;
      const stableOrder = compareVersions(tags.latest, version);
      if (stableOrder > 0 || (preview && (stableOrder === 0 || (tags.next && compareVersions(tags.next, version) > 0))))
        throw new Error(name + ' is not eligible for this release. Refusing a tag rollback.');
      if (!preflight && !preview && stableOrder !== 0) continue;
      if (confirm && state !== 'current') continue;
      return { name, state, latest: tags.latest, next: tags.next };
    }
    throw new Error(name + ' has unreadable or unexpected tags for ' + version);
  }

  // Check the whole product before modifying any package. Do not accept a caller-supplied list for writes.
  const rows = await Promise.all(names.map(name => inspect(name)));
  if (preflight || !write) return rows;
  for (const row of rows) {
    if (row.state === 'current') continue;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await wait(2000 * attempt);
      if ((await inspect(row.name)).state === 'current') break;
      try {
        await write(row.name, version);
        break;
      } catch (error) {
        // A transport error can lose a successful response. Read back before considering another write.
        if ((await inspect(row.name)).state === 'current') break;
        if (attempt === 2) throw new Error(row.name + ' next did not reach ' + version, { cause: error });
      }
    }
  }
  // Give cached public reads time to catch up without replaying an acknowledged write.
  return Promise.all(names.map(name => inspect(name, true)));
}

function setNext(name, version) {
  execFileSync(
    'npm',
    ['dist-tag', 'add', name + '@' + version, 'next', '--registry=https://registry.npmjs.org/', '--fetch-retries=0'],
    { stdio: 'inherit', timeout: 60_000 }
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, ...args] = process.argv.slice(2);
  if (['--preflight', '--plan', '--sync'].includes(mode)) {
    if (args.length !== 1) throw new TypeError('Expected one release tag');
    if (mode === '--sync') assertTrustedPublishing();
    const rows = await reconcileNext(args[0], {
      agentTools: process.env.EGRET_AGENT_PACKAGES === 'true',
      preflight: mode === '--preflight',
      write: mode === '--sync' ? setNext : undefined
    });
    for (const row of rows)
      console.log(row.name + ' latest=' + row.latest + ' next=' + (row.next ?? 'missing') + ' ' + row.state);
  } else {
    if (!args.length) throw new TypeError('Usage: node tools/check-npm-next.mjs <version> <package>...');
    const tags = await Promise.all(args.map(readTags));
    const rows = judgeNextTags(mode, Object.fromEntries(args.map((name, i) => [name, tags[i]])));
    for (const row of rows)
      console.log((row.state === 'current' ? '' : '::warning::') + row.name + ' next ' + row.state);
  }
}
