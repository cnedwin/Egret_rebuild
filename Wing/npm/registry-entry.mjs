// SPDX-License-Identifier: Apache-2.0
// Installed as server/index.mjs in registry packages. Old launchers load this
// file from the new slot before any of its application dependencies can run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.dirname(import.meta.dirname);
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const real = file => fs.realpathSync.native(file);

function checkPackage(dir, name, version) {
  const pkg = read(path.join(dir, 'package.json'));
  if (pkg.name !== name || pkg.version !== version)
    throw new Error('Wing needs the installed dependency ' + name + '@' + version);
}

function installedPackage(base, name, version) {
  // Check the actual install tree, never NODE_PATH or a package near the user's project.
  const dirs = [path.join(base, 'node_modules')];
  const scope = path.dirname(base);
  const shared = path.dirname(scope);
  if (['@egret', '@cnedwin'].includes(path.basename(scope)) && path.basename(shared) === 'node_modules') {
    dirs.push(shared);
  }
  for (const dir of dirs) {
    const candidate = path.join(dir, name);
    if (!stat(candidate)) continue;
    checkPackage(candidate, name, version);
    return real(candidate);
  }
  throw new Error('Missing Wing dependency ' + name);
}

// Two launchers can enter a newly activated slot at the same time. Reuse
// the other launcher's work only if it created the expected directory or link.
function createOnce(create, matches) {
  try {
    create();
  } catch (error) {
    if (error.code !== 'EEXIST' || !matches()) throw error;
  }
}

function prepareSlot() {
  const base = process.env.EGRET_WING_BASE_DIR;
  if (!base || !path.isAbsolute(base) || real(base) === root) return;
  const home = process.env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing');
  const current = read(path.join(root, 'package.json'));
  if (!/^\d+\.\d+\.\d+$/.test(current.version)) return;
  const slot = path.join(home, 'ota', 'slots', current.version);
  if (!stat(slot)?.isDirectory() || real(slot) !== root) return;

  // Only the installed launcher may supply dependencies for its own OTA slot.
  if (!process.argv[1] || real(process.argv[1]) !== real(path.join(base, 'bin', 'egret-wing.mjs'))) {
    throw new Error('Unexpected Wing update launcher');
  }
  const manifest = path.join(base, 'package.json');
  const installed = read(manifest);
  const names = new Set(['@egret/wing', '@cnedwin/egret-wing']);
  if (!names.has(installed.name) || !names.has(current.name)) throw new Error('Unexpected Wing installation');
  const local = path.join(import.meta.dirname, 'node_modules');
  const localDir = stat(local);
  if (localDir && !localDir.isDirectory()) throw new Error('Unexpected Wing server dependency directory');

  // The root node_modules can itself be a junction into a protected installation.
  // A private directory under server/ also serves workers without loader hooks.
  const bundledRoot = path.join(root, 'node_modules');
  if (stat(bundledRoot)?.isSymbolicLink() && real(bundledRoot) !== real(path.join(base, 'node_modules'))) {
    throw new Error('Unexpected Wing base dependency directory');
  }
  const links = [];
  for (const [name, version] of Object.entries(current.dependencies)) {
    if (!/^[a-z][a-z0-9._-]*$/.test(name)) throw new Error('Unexpected Wing dependency name');
    const link = path.join(local, name);
    const existing = stat(link);
    if (!/^\d+\.\d+\.\d+$/.test(version) || installed.dependencies?.[name] !== version)
      throw new Error('Incompatible Wing dependency ' + name);
    const bundled = path.join(bundledRoot, name);
    if (!existing && stat(bundled)) {
      checkPackage(bundled, name, version);
      continue;
    }
    const target = installedPackage(real(base), name, version);
    if (existing) {
      if (!existing.isSymbolicLink() || real(link) !== target) throw new Error('Unexpected Wing dependency ' + name);
    } else links.push({ link, target });
  }
  if (!links.length) return;
  if (!localDir)
    createOnce(
      () => fs.mkdirSync(local),
      () => stat(local)?.isDirectory()
    );
  for (const { link, target } of links) {
    createOnce(
      () => fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir'),
      () => stat(link)?.isSymbolicLink() && real(link) === target
    );
  }
}

prepareSlot();
export const { ROOT_DIR, createWingServer, uploadExtension } = await import('./wing-server.mjs');

if (import.meta.main) {
  const { engineSourcesFromEnvironment } = await import('./engine-versions.mjs');
  const instance = await createWingServer({
    devProxy: process.argv.includes('--dev'),
    engineSources: engineSourcesFromEnvironment()
  });
  console.log(`\n🪽 Egret Wing Core Server ready at ${instance.url} (MCP: ${instance.url}/mcp)\n`);
}
