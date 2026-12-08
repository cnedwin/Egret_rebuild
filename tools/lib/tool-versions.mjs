// SPDX-License-Identifier: Apache-2.0
// The versions a verification tool accepts. tools/browser-tool-matrix.json names a minimum for Node and for
// Playwright; a tool accepts that version or a newer one with the same major version, and refuses an older one or
// another major. A newer release that does the job may be used. Records state the version that actually ran.
// Product dependencies (the lockfile, packageManager, TypeScript and the engine's robust-predicates) stay exact and
// are not read here.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const RELEASE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Reads a released version, MAJOR.MINOR.PATCH; a pre-release, a build suffix or other text is refused. */
export function parseVersion(text) {
  const match = typeof text === 'string' ? RELEASE.exec(text) : null;
  if (!match) throw new TypeError('A released version MAJOR.MINOR.PATCH is required, not ' + JSON.stringify(text));
  return match.slice(1).map(Number);
}

/** Whether `version` has the major version of `minimum` and is not older than it. */
export function meetsMinimum(version, minimum) {
  const floor = parseVersion(minimum);
  let actual;
  try {
    actual = parseVersion(version);
  } catch {
    return false;
  }
  if (actual[0] !== floor[0]) return false;
  return actual[1] > floor[1] || (actual[1] === floor[1] && actual[2] >= floor[2]);
}

/** The rule as readers see it: "1.62.1 or newer within 1.x". */
export function minimumRule(minimum) {
  return minimum + ' or newer within ' + parseVersion(minimum)[0] + '.x';
}

/** Checks the matrix's own declaration and returns its two minimums. */
export function readMinimums(matrix) {
  if (matrix?.schemaVersion !== 2)
    throw new TypeError('The browser tool matrix must be schema 2, which names minimum versions');
  for (const key of ['node', 'playwright'])
    if (Object.hasOwn(matrix, key))
      throw new TypeError('The browser tool matrix names minimums, not the exact key ' + JSON.stringify(key));
  parseVersion(matrix.nodeMinimum);
  parseVersion(matrix.playwrightMinimum);
  return Object.freeze({ node: matrix.nodeMinimum, playwright: matrix.playwrightMinimum });
}

export const MATRIX = Object.freeze(
  JSON.parse(fs.readFileSync(new URL('../browser-tool-matrix.json', import.meta.url), 'utf8'))
);
export const MINIMUMS = readMinimums(MATRIX);
export const NODE_RULE = minimumRule(MINIMUMS.node);
export const PLAYWRIGHT_RULE = minimumRule(MINIMUMS.playwright);

/** Whether a Node version, spelled as process.version ("v26.7.0") or bare, is one a verification tool accepts. */
export function isAllowedNode(version) {
  if (typeof version !== 'string') return false;
  return meetsMinimum(version.startsWith('v') ? version.slice(1) : version, MINIMUMS.node);
}

/** Refuses a Node that is older than the minimum or of another major; returns the version given. */
export function checkNodeVersion(version = process.version) {
  if (!isAllowedNode(version)) throw new RangeError('Node ' + NODE_RULE + ' is required; this is ' + version);
  return version;
}

/** Whether a Playwright version is one a verification tool accepts. */
export function isAllowedPlaywright(version) {
  return meetsMinimum(version, MINIMUMS.playwright);
}

/**
 * Checks the package.json of an installed playwright and of the playwright-core it resolves: the two carry the same
 * version, playwright depends on exactly that core, and the version meets the minimum. Returns the version.
 */
export function checkPlaywrightPackages(playwright, core) {
  if (playwright?.name !== 'playwright' || core?.name !== 'playwright-core')
    throw new TypeError('An installed playwright package and the playwright-core it resolves are required');
  if (playwright.version !== core.version)
    throw new RangeError(
      'playwright ' + playwright.version + ' and playwright-core ' + core.version + ' must be the same version'
    );
  if (playwright.dependencies?.['playwright-core'] !== playwright.version)
    throw new RangeError('playwright ' + playwright.version + ' must depend on playwright-core ' + playwright.version);
  if (!isAllowedPlaywright(playwright.version))
    throw new RangeError('Playwright ' + PLAYWRIGHT_RULE + ' is required; this is ' + playwright.version);
  return playwright.version;
}

/**
 * Reads an installed playwright package directory and the playwright-core it resolves, and checks them. Returns their
 * physical directories and the version both carry.
 */
export function readPlaywright(packageRoot) {
  const root = fs.realpathSync.native(packageRoot);
  const manifest = path.join(root, 'package.json');
  const core = fs.realpathSync.native(path.dirname(createRequire(manifest).resolve('playwright-core/package.json')));
  const read = owner => JSON.parse(fs.readFileSync(path.join(owner, 'package.json'), 'utf8'));
  return { root, core, version: checkPlaywrightPackages(read(root), read(core)) };
}
