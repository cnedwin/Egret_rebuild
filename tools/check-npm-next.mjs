// SPDX-License-Identifier: Apache-2.0
// Usage: node tools/check-npm-next.mjs <version> <package>...
// After a stable release, says which of its packages have an npm `next` tag older than that version, so that
// `npm install <package>@next` would install an older release than `latest`. Trusted publishing can publish but not
// move a dist-tag, so this only reports: a maintainer with an npm login moves the tag with
// `npm dist-tag add <package>@<version> next`. Each stale tag is printed as a GitHub Actions warning. The check never
// fails the run, and a registry it cannot read is reported as unknown, not as current.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The public registry's dist-tags endpoint for a package. */
export const distTagsUrl = name => 'https://registry.npmjs.org/-/package/' + name.replace('/', '%2f') + '/dist-tags';

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;

/** Compares two release versions as semver does, a prerelease below its release: negative, zero or positive. */
export function compareVersions(a, b) {
  const x = VERSION.exec(a),
    y = VERSION.exec(b);
  if (!x || !y) throw new TypeError('Not a release version: ' + (x ? b : a));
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
    if (m && n && Number(p[i]) !== Number(q[i])) return Number(p[i]) - Number(q[i]);
    if (m !== n) return m ? -1 : 1;
    if (p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
  }
  return 0;
}

/**
 * What the `next` tag of each package is against `version`, from its dist-tags (undefined when they could not be
 * read): 'current' when next is absent or not older, 'behind' when it is older, 'unknown' when unreadable.
 */
export function judgeNextTags(version, tagsByName) {
  if (!VERSION.exec(version) || version.includes('-')) throw new TypeError('Not a stable version: ' + version);
  return Object.entries(tagsByName).map(([name, tags]) => {
    if (tags === undefined) return { name, state: 'unknown' };
    const next = tags.next;
    if (next === undefined || !VERSION.exec(next)) return { name, state: 'current', next };
    return { name, state: compareVersions(next, version) < 0 ? 'behind' : 'current', next };
  });
}

/** A package's dist-tags from the public registry, or undefined when they cannot be read. */
async function readTags(name) {
  try {
    const response = await fetch(distTagsUrl(name), { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) return undefined;
    const tags = await response.json();
    return tags && typeof tags === 'object' && !Array.isArray(tags) ? tags : undefined;
  } catch {
    return undefined;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [version, ...names] = process.argv.slice(2);
  if (version === undefined || names.length === 0)
    throw new TypeError('Usage: node tools/check-npm-next.mjs <version> <package>...');
  const tags = await Promise.all(names.map(readTags));
  const rows = judgeNextTags(version, Object.fromEntries(names.map((name, i) => [name, tags[i]])));
  for (const row of rows) {
    if (row.state === 'behind')
      console.log(
        '::warning::' +
          row.name +
          ' next is ' +
          row.next +
          ', older than ' +
          version +
          '. Move it with: npm dist-tag add ' +
          row.name +
          '@' +
          version +
          ' next'
      );
    else if (row.state === 'unknown') console.log('::warning::' + row.name + ' dist-tags could not be read');
  }
  const behind = rows.filter(row => row.state === 'behind').length,
    unknown = rows.filter(row => row.state === 'unknown').length;
  console.log(
    behind === 0 && unknown === 0
      ? 'next is not behind ' + version + ' for ' + names.join(', ') + '.'
      : behind + ' next tag(s) behind ' + version + ', ' + unknown + ' unread.'
  );
}
