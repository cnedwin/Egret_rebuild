// SPDX-License-Identifier: Apache-2.0
// Zero-config environment discovery and `egret-migrate doctor` diagnostics for AI coding agents.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hash } from './inspect.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));

function tryResolveFrom(baseDir, pkgName) {
  try {
    const anchor = fs.existsSync(path.join(baseDir, 'package.json'))
      ? path.join(baseDir, 'package.json')
      : path.join(baseDir, '__probe__.cjs');
    return createRequire(anchor).resolve(pkgName);
  } catch {
    return undefined;
  }
}

let cachedGlobalRoot;
function globalNodeModules() {
  if (cachedGlobalRoot !== undefined) return cachedGlobalRoot;
  try {
    const res =
      process.platform === 'win32'
        ? spawnSync('cmd.exe', ['/d', '/c', 'npm root -g'], { encoding: 'utf8', windowsHide: true, timeout: 4000 })
        : spawnSync('npm', ['root', '-g'], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    cachedGlobalRoot = res.status === 0 && res.stdout.trim() ? res.stdout.trim() : null;
  } catch {
    cachedGlobalRoot = null;
  }
  return cachedGlobalRoot;
}

/** Resolve an external module path (explicit path, env var, cwd/ancestors node_modules, package dir, or global npm root). */
export function discoverModulePath(explicitValue, pkgName, envName, cwd = process.cwd()) {
  const candidate = explicitValue || (envName ? process.env[envName] : undefined);
  if (candidate) {
    const resolved = path.resolve(cwd, candidate);
    if (fs.existsSync(resolved)) {
      if (fs.statSync(resolved).isDirectory()) {
        const pkgJson = path.join(resolved, 'package.json');
        if (fs.existsSync(pkgJson)) {
          try {
            return createRequire(pkgJson).resolve('.');
          } catch {
            /* fall through */
          }
        }
      } else {
        return resolved;
      }
    }
    const byReq = tryResolveFrom(cwd, candidate);
    if (byReq) return byReq;
    return resolved;
  }

  let cur = path.resolve(cwd);
  for (;;) {
    const found = tryResolveFrom(cur, pkgName);
    if (found) return found;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  const fromHere = tryResolveFrom(here, pkgName);
  if (fromHere) return fromHere;

  const globalRoot = globalNodeModules();
  if (globalRoot) {
    const globalPkg = path.join(globalRoot, pkgName);
    if (fs.existsSync(path.join(globalPkg, 'package.json'))) {
      try {
        return createRequire(path.join(globalPkg, 'package.json')).resolve('.');
      } catch {
        /* ignore */
      }
    }
  }
  return undefined;
}

/** Import a module resolved via `discoverModulePath`. */
export async function importDiscoveredModule(explicitValue, pkgName, envName, cwd = process.cwd()) {
  const resolved = discoverModulePath(explicitValue, pkgName, envName, cwd);
  if (!resolved || !fs.existsSync(resolved)) return undefined;
  return {
    path: resolved,
    module: await import(pathToFileURL(resolved).href)
  };
}

/** Inspect an `egret2d.mjs` bundle file for version, SHA-256, and bundled optional capabilities. */
export function inspectEngineBundle(enginePath) {
  const resolved = path.resolve(enginePath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
  const bytes = fs.readFileSync(resolved);
  const text = bytes.toString('utf8');
  const bannerVersion = /^\/\*!\s*Egret engine\s+([0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?)/m.exec(text)?.[1] ?? null;
  const features = {
    bitmapfont: /\bparseBitmapFont\b/.test(text) && /\bcreateBitmapText\b/.test(text),
    textInput: /\bcreateBrowserTextInput\b/.test(text),
    particles: /\bcreateParticleEmitter\b/.test(text),
    gestures: /\bcreateBrowserGestures\b/.test(text),
    semantics: /\bcreateUiSemantics\b/.test(text) && /\bcreateBrowserSemantics\b/.test(text)
  };
  return {
    path: resolved,
    version: bannerVersion,
    bytes: bytes.length,
    sha256: hash(bytes),
    features
  };
}

/** Discover `egret2d.mjs` from explicit flag, env `EGRET_MIGRATE_ENGINE`, `@egret/2d`, or nearby `egret2d.mjs` files. */
export function discoverEngineBundle(explicitEngine, cwd = process.cwd()) {
  if (explicitEngine) return inspectEngineBundle(path.resolve(cwd, explicitEngine));
  if (process.env.EGRET_MIGRATE_ENGINE) return inspectEngineBundle(process.env.EGRET_MIGRATE_ENGINE);

  for (const rel of ['egret2d.mjs', 'dist/egret2d.mjs', 'web/egret2d.mjs']) {
    const p = path.resolve(cwd, rel);
    const info = inspectEngineBundle(p);
    if (info) return info;
  }
  const pkg2d = discoverModulePath(undefined, '@egret/2d', undefined, cwd);
  if (pkg2d) {
    const info = inspectEngineBundle(pkg2d);
    if (info) return info;
  }
  return null;
}

/** Run `egret-migrate doctor` environment readiness check. */
export async function runDoctor({ cwd = process.cwd(), engine } = {}) {
  const base = path.resolve(cwd);
  const esbuildPath = discoverModulePath(undefined, 'esbuild', 'EGRET_MIGRATE_ESBUILD', base);
  const playwrightPath = discoverModulePath(undefined, 'playwright', 'EGRET_MIGRATE_PLAYWRIGHT', base);
  const qrPath = discoverModulePath(undefined, 'qrcode-generator', 'EGRET_MIGRATE_QR', base);
  const tsPath = discoverModulePath(undefined, 'typescript', undefined, base);
  const engineInfo = discoverEngineBundle(engine, base);

  let esbuildVersion = null;
  if (esbuildPath && fs.existsSync(esbuildPath)) {
    try {
      const mod = await import(pathToFileURL(esbuildPath).href);
      esbuildVersion = mod.version ?? mod.default?.version ?? 'installed';
    } catch {
      esbuildVersion = null;
    }
  }

  const recommendations = [];
  if (!esbuildPath)
    recommendations.push(
      'Install esbuild (`npm i -D esbuild`) or pass `--esbuild <path>` for `convert` and `rebuild`.'
    );
  if (!engineInfo)
    recommendations.push(
      'Install `@egret/2d` (`npm i -D @egret/2d`), download `egret2d.mjs` from GitHub Releases, or build with `node tools/pack-single-file.mjs --with migrate-full ...`.'
    );
  else if (!engineInfo.features.bitmapfont || !engineInfo.features.textInput)
    recommendations.push(
      'Rebuild `egret2d.mjs` with `--with migrate-full` if your game uses BitmapLabel/BitmapText or EditableText/TextInput.'
    );
  if (!playwrightPath)
    recommendations.push(
      'Install `playwright` (`npm i -D playwright`) if you plan to run automated `verify` browser checkpoints.'
    );

  return {
    schemaVersion: 1,
    status: esbuildPath && engineInfo ? 'ready' : 'incomplete',
    node: process.version,
    platform: process.platform,
    cwd: base,
    tools: {
      esbuild: esbuildPath ? { found: true, path: esbuildPath, version: esbuildVersion } : { found: false },
      playwright: playwrightPath ? { found: true, path: playwrightPath } : { found: false },
      qrcodeGenerator: qrPath ? { found: true, path: qrPath } : { found: false },
      typescript: tsPath ? { found: true, path: tsPath } : { found: false }
    },
    engine: engineInfo ?? { found: false },
    recommendations
  };
}
