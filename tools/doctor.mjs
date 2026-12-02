// SPDX-License-Identifier: Apache-2.0
// Read-only diagnostics: report actual runtime identity rather than PATH intent.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { localPackage } from './lib/local-package.mjs';
import { samePhysicalPath } from './lib/file-identity.mjs';
export const repository = fileURLToPath(new URL('..', import.meta.url));

function isTruthyEnvFlag(value) {
  return typeof value === 'string' && value.length > 0 && value !== '0' && value.toLowerCase() !== 'false';
}

export function isStrictCiEnvironment(env = process.env) {
  return isTruthyEnvFlag(env.CI) || isTruthyEnvFlag(env.GITHUB_ACTIONS);
}

// Local contributors may use any minor/patch release within the pinned major line,
// whereas CI keeps exact version pinning for reproducible release and gate runs.
export function isCompatibleToolchainVersion(actual, pinned, strict = false) {
  if (typeof actual !== 'string' || typeof pinned !== 'string') return false;
  const parse = value => {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
    return match ? { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) } : null;
  };
  const actualSemver = parse(actual);
  const pinnedSemver = parse(pinned);
  if (!actualSemver || !pinnedSemver) return false;
  if (strict) return actual.trim() === pinned.trim();
  return actualSemver.major === pinnedSemver.major;
}

export function inspectEnvironment(
  root = repository,
  { preinstall = false, strict, env = process.env, runtimeNodeVersion = process.versions.node, runtimePnpmVersion } = {}
) {
  const strictMode = strict ?? isStrictCiEnvironment(env);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const checks = [];
  const add = (name, ok, actual, repair) => checks.push({ name, ok, actual, repair: ok ? null : repair });
  const read = file => {
    try {
      return fs.readFileSync(path.join(root, file), 'utf8').trim();
    } catch {
      return null;
    }
  };
  const child =
    runtimeNodeVersion === process.versions.node
      ? spawnSync(process.execPath, ['-p', 'process.versions.node'], { encoding: 'utf8' })
      : { status: 0, stdout: runtimeNodeVersion + '\n' };
  const pinnedNode = pkg.engines?.node;
  const nodeMajor = typeof pinnedNode === 'string' ? pinnedNode.split('.')[0] : '?';
  add(
    'node',
    isCompatibleToolchainVersion(runtimeNodeVersion, pinnedNode, strictMode),
    runtimeNodeVersion,
    strictMode
      ? 'Select exact Node ' + pinnedNode + ' in CI; check wrappers that hardcode another Node.'
      : 'Select Node ' +
          nodeMajor +
          '.x (CI pin: ' +
          pinnedNode +
          ') before running pnpm; check wrappers that hardcode another Node.'
  );
  add(
    'child-node',
    child.status === 0 && child.stdout.trim() === runtimeNodeVersion,
    child.stdout?.trim(),
    'Ensure child processes use the selected Node.'
  );
  for (const file of ['.node-version', '.nvmrc'])
    add(file, read(file) === pinnedNode, read(file), 'Synchronize version files with package.json.');
  let manager = runtimePnpmVersion ?? 'missing';
  if (runtimePnpmVersion === undefined) {
    try {
      if (env.npm_execpath) {
        const metadata = JSON.parse(
          fs.readFileSync(path.resolve(path.dirname(env.npm_execpath), '../package.json'), 'utf8')
        );
        if (metadata.name === 'pnpm') manager = metadata.version;
      } else {
        const result =
          process.platform === 'win32'
            ? spawnSync('cmd.exe', ['/d', '/c', 'pnpm --version'], { encoding: 'utf8' })
            : spawnSync('pnpm', ['--version'], { encoding: 'utf8' });
        if (result.status === 0) manager = result.stdout.trim();
      }
    } catch {}
  }
  const pinnedPnpm = '11.25.0';
  add(
    'pnpm',
    pkg.packageManager === 'pnpm@' + pinnedPnpm && isCompatibleToolchainVersion(manager, pinnedPnpm, strictMode),
    manager,
    strictMode
      ? 'Select exact pnpm ' + pinnedPnpm + ' under Node ' + pinnedNode + ' in CI; keep packageManager pinned.'
      : 'Select pnpm 11.x (CI pin: ' + pinnedPnpm + ') under Node ' + nodeMajor + '.x; keep packageManager pinned.'
  );
  const git = spawnSync('git', ['--version'], { cwd: root, encoding: 'utf8' });
  add('git', git.status === 0, git.stdout?.trim() || 'missing', 'Install Git and open a new terminal.');
  if (!preinstall) {
    if (process.platform === 'win32' && process.arch === 'x64') {
      const native = read('node_modules/@typescript/typescript-win32-x64/package.json');
      let meta;
      try {
        meta = JSON.parse(native);
      } catch {}
      let owned = false;
      try {
        localPackage(
          root,
          path.join(root, 'node_modules/@typescript/typescript-win32-x64'),
          '@typescript/typescript-win32-x64',
          '7.0.2'
        );
        owned = true;
      } catch {}
      add(
        'native-compiler-alias',
        owned && meta?.name === '@typescript/typescript-win32-x64' && meta?.version === '7.0.2',
        meta?.version ?? 'missing',
        'Run pnpm setup:dev to prepare the declared local compiler alias.'
      );
    }
    for (const [file, version] of [
      ['node_modules/typescript/package.json', pkg.devDependencies.typescript],
      ['node_modules/jsonc-parser/package.json', '3.3.1'],
      ['packages/engine/node_modules/robust-predicates/package.json', '3.0.3']
    ]) {
      let actual;
      try {
        actual = JSON.parse(read(file)).version;
      } catch {}
      let owned = false;
      try {
        localPackage(
          root,
          path.dirname(path.join(root, file)),
          file.includes('robust-predicates') ? 'robust-predicates' : file.split('/')[1],
          version
        );
        owned = true;
      } catch {}
      add(file, owned && actual === version, actual ?? 'missing', 'Run pnpm setup:dev with a compatible pnpm CLI.');
    }
    for (const name of ['contracts', 'runtime', 'engine', 'project']) {
      let ok = false;
      try {
        ok = samePhysicalPath(
          fs.realpathSync(path.join(root, 'node_modules/@egret', name)),
          fs.realpathSync(path.join(root, 'packages', name))
        );
      } catch {}
      add(
        '@egret/' + name,
        ok,
        ok ? 'local workspace' : 'missing or foreign',
        'Run pnpm setup:dev; do not create aliases manually.'
      );
    }
  }
  return {
    ok: checks.every(c => c.ok),
    mode: strictMode ? 'ci-strict' : 'local-compatible',
    scope: preinstall ? 'prerequisites' : 'installed development environment',
    node: { parent: runtimeNodeVersion, child: child.stdout?.trim() },
    checks
  };
}

if (process.argv[1] && samePhysicalPath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  if (new Set(args).size !== args.length || args.some(a => a !== '--preinstall' && a !== '--strict'))
    throw Error('Usage: node tools/doctor.mjs [--preinstall] [--strict]');
  const options = { preinstall: args.includes('--preinstall') };
  if (args.includes('--strict')) options.strict = true;
  const result = inspectEnvironment(repository, options);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
}
