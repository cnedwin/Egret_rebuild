// SPDX-License-Identifier: Apache-2.0
// Zero-config environment discovery and `egret-migrate doctor` diagnostics for AI coding agents.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sourceTokens } from './ts-transform.mjs';
import { TARGET_ENGINE_VERSION, largestPicture, legacyAndroidLimits } from './compat/versions.mjs';
import { hash } from './inspect.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));

function tryResolveFrom(baseDir, pkgName) {
  try {
    const anchor = fs.existsSync(path.join(baseDir, 'package.json'))
      ? path.join(baseDir, 'package.json')
      : path.join(baseDir, '__probe__.cjs');
    const require = createRequire(anchor);
    // @egret/2d exposes its ESM entries only under the import condition. Its manifest
    // is public under both conditions. Resolve the shipped entry without executing it.
    if (pkgName === '@egret/2d') {
      try {
        const manifest = require.resolve('@egret/2d/package.json');
        const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
        if (pkg.name === pkgName && pkg.exports?.['.']?.import === './egret2d.mjs') {
          return path.join(path.dirname(manifest), 'egret2d.mjs');
        }
      } catch {
        // Also support older packages with a CommonJS-resolvable main.
      }
    }
    return require.resolve(pkgName);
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
    // Explicit file arguments, like --engine and --source, are relative to the shell.
    const resolved =
      explicitValue && fs.existsSync(path.resolve(candidate)) ? path.resolve(candidate) : path.resolve(cwd, candidate);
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

/** Playwright, or playwright-core, which has no browser of its own and starts the Chrome or Edge of the computer. */
export const discoverPlaywright = (explicitValue, cwd) =>
  discoverModulePath(explicitValue, 'playwright', 'EGRET_MIGRATE_PLAYWRIGHT', cwd) ??
  discoverModulePath(undefined, 'playwright-core', undefined, cwd);

/** The folder for tools that every migration on this computer shares. */
export const toolFolder = () =>
  path.join(
    process.env.EGRET_MIGRATE_HOME ||
      (process.platform === 'win32' && process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, 'egret-migrate')
        : path.join(os.homedir(), '.egret-migrate')),
    'tools'
  );

/** Import a module resolved via `discoverModulePath`. */
export async function importDiscoveredModule(explicitValue, pkgName, envName, cwd = process.cwd()) {
  const resolved = discoverModulePath(explicitValue, pkgName, envName, cwd);
  if (!resolved || !fs.existsSync(resolved)) return undefined;
  return {
    path: resolved,
    module: await import(pathToFileURL(resolved).href)
  };
}

export function engineBannerVersion(bytes) {
  return (
    /^\uFEFF?\/\*!\s*Egret engine\s+(\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?)(?=[,\s*])/.exec(
      bytes.toString('utf8', 0, 512)
    )?.[1] ?? null
  );
}

/** Inspect an `egret2d.mjs` bundle file for version, SHA-256, and bundled optional capabilities. */
export function inspectEngineBundle(enginePath) {
  const resolved = path.resolve(enginePath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
  const bytes = fs.readFileSync(resolved);
  return {
    path: resolved,
    version: engineBannerVersion(bytes),
    bytes: bytes.length,
    sha256: hash(bytes),
    features: engineFeatures(bytes)
  };
}

// sourceTokens splits most multi-character operators. Neither side of an infix
// operator ends a declaration, even with a newline before or after it.
const infix = new Set(', . ?. = + - * / % & | ^ < > ? : in instanceof'.split(' '));

// A source filter needs the public class, the display setter and a compiler in this very file.
// Read tokens only. A banner, a private class or a list of names in a comment is not an export.
// A custom build with an unfamiliar compiler is unconfirmed, never a positive capability check.
function inspectExports(text) {
  const names = new Map();
  const classes = new Map();
  let previous,
    before,
    exports = false,
    variableDepth,
    lastEnd = 0,
    local,
    head,
    body,
    depth = 0;
  let compiler = false,
    reader = false,
    call = false,
    needsCompiler = false;
  for (const { text: word, start } of sourceTokens(text)) {
    // Do not carry a declaration into an unrelated statement after an implicit semicolon.
    if (
      !depth &&
      variableDepth === 0 &&
      !infix.has(previous) &&
      !infix.has(word) &&
      /[\r\n\u2028\u2029]/.test(text.slice(lastEnd, start))
    )
      variableDepth = undefined;
    lastEnd = start + word.length;
    // Treat "export async function" like a direct function declaration.
    if (!depth && previous === 'export' && word === 'async') continue;
    if (!depth && previous === 'export' && word === '{') exports = true;
    if (exports && word === 'as') local = previous;
    if (exports && (word === ',' || word === '}')) {
      names.set(previous, local ?? previous);
      local = undefined;
      if (word === '}') exports = false;
    }
    if (!depth && before === 'export' && ['class', 'function', 'const', 'var', 'let'].includes(previous))
      names.set(word, word);
    // A single declaration can export several names. Ignore commas inside initializer
    // calls, arrays and objects. Destructuring and star re-exports remain unconfirmed.
    if (!depth && (word === 'const' || word === 'let' || word === 'var'))
      variableDepth = previous === 'export' ? 0 : undefined;
    else if (!depth && variableDepth !== undefined) {
      if (word === ';' || word === 'export') variableDepth = undefined;
      else {
        // A template substitution may contain a comma expression. sourceTokens emits
        // both delimiters together with the surrounding template text.
        if (word === ')' || word === ']' || word.startsWith('}')) variableDepth--;
        if (word === '(' || word === '[' || word.endsWith('${')) variableDepth++;
        if (!variableDepth && before === ',' && word === '=' && text[start + 1] !== '>' && text[start + 1] !== '=')
          names.set(previous, previous);
      }
    }
    // The single-file packer emits "Name=class extends Base". Keep the actual exported class
    // identity so a setter on an unrelated class cannot make a stripped Sprite appear usable.
    if (word === 'class' && previous !== '.') head = { name: previous === '=' ? before : undefined };
    if (head && previous === 'class' && word !== 'extends') head.name ??= word;
    if (head && previous === 'extends') head.base = word;
    if (word === '{') {
      depth++;
      if (head) {
        body = { ...head, depth };
        if (body.name) classes.set(body.name, body);
        head = undefined;
      }
    }
    if (word === '}') {
      if (body?.depth === depth) body = undefined;
      depth--;
    }
    if (body?.depth === depth && before === 'set' && word === '(') {
      if (previous === 'filters') body.filters = true;
      if (previous === 'padding') body.padding = true;
    }
    if (word === 'egretShader2DCompiler') {
      if (previous === 'function') compiler = true;
      else needsCompiler = true;
    }
    if (previous === 'readLegacySource') {
      if (word === '(' && before === '.') call = true;
      if (word === ':' || (word === '(' && ['function', '{', ','].includes(before))) reader = true;
    }
    before = previous;
    previous = word;
  }
  return { names, customFilter: customFilterSupport() };

  function customFilterSupport() {
    if (!names.has('CustomFilter') || !names.has('Sprite') || (needsCompiler && !compiler)) return false;
    if (!classes.get(names.get('CustomFilter'))?.padding || !reader || !call) return null;
    let display = classes.get(names.get('Sprite'));
    for (let i = 0; display && i < classes.size; i++) {
      if (display.filters) return true;
      display = classes.get(display.base);
    }
    return null;
  }
}

// Static export hints only. Do not import a game's browser bundle in the CLI.
export function engineFeatures(bytes) {
  const text = bytes.toString('utf8');
  const { names, customFilter } = inspectExports(text);
  // The display entry is optional even in 7.6. Check each group independently. A standard
  // or Studio-only build may contain the internal implementation without exporting it.
  const has = (...keys) => keys.every(key => names.has(key));
  return {
    customFilter,
    display: {
      order: has('setSortableChildren', 'setZIndex', 'getZIndex', 'getDrawOrder'),
      pixelHit: has('enablePixelHit', 'createPixelHitMask', 'copyImageData2DPixels'),
      cache: has('cacheAsBitmap'),
      lifecycle: has('observeDisplay'),
      snapshot: has('createRenderTexture2D')
    },
    ktx2: /\bKTX2_TRANSCODER_REQUIRED\b/.test(text) && /\btranscoderUrl\b/.test(text) && /\bwasmUrl\b/.test(text),
    bitmapfont: has('parseBitmapFont', 'createBitmapText'),
    textInput: has('createBrowserTextInput'),
    particles: has('createParticleEmitter'),
    gestures: has('createGestures'),
    semantics: has('createUiSemantics', 'createBrowserSemantics'),
    skinUi: has('createSkinUi')
  };
}

/** What the renderer of ported games takes from the browser bundle. */
const PORT_NAMES = [
  'createBrowserGame',
  'Mesh2D',
  'createSharedGeometry2D',
  'createSharedMaterial2D',
  'copyImageData2DPixels'
];

/** The names `port` needs that the text of a browser bundle does not export. */
export function missingForPort(text) {
  const { names } = inspectExports(text);
  return PORT_NAMES.filter(name => !names.has(name));
}

/** The version a TypeScript package names, read without running it. */
function compilerVersion(file) {
  for (const folder of [path.dirname(file), path.dirname(path.dirname(file))])
    try {
      const { name, version } = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
      if (name === 'typescript') return version;
    } catch {
      // A copied typescript.js stands alone.
    }
  return /\bversionMajorMinor = "(\d+\.\d+)"/.exec(fs.readFileSync(file, 'utf8'))?.[1] ?? null;
}

export function engineInstallHint(explicitEngine) {
  if (explicitEngine || process.env.EGRET_MIGRATE_ENGINE)
    return 'Check the path to the selected browser bundle (--engine or EGRET_MIGRATE_ENGINE).';
  return (
    'No local Egret ' +
    TARGET_ENGINE_VERSION +
    ' browser bundle found. Run `npm install --save-exact @egret/2d@' +
    TARGET_ENGINE_VERSION +
    '` or copy the matching egret2d.mjs into the project. To select another build, pass --engine <egret2d.mjs>.'
  );
}

/** Explicit selections may pin older releases. Automatic discovery only considers local target builds. */
export function discoverEngineBundle(explicitEngine, cwd = process.cwd()) {
  if (explicitEngine) return inspectEngineBundle(path.resolve(cwd, explicitEngine));
  if (process.env.EGRET_MIGRATE_ENGINE) return inspectEngineBundle(process.env.EGRET_MIGRATE_ENGINE);

  for (const rel of ['egret2d.mjs', 'dist/egret2d.mjs', 'web/egret2d.mjs']) {
    const info = inspectEngineBundle(path.resolve(cwd, rel));
    if (info?.version === TARGET_ENGINE_VERSION) return info;
  }
  // A stale project dependency must not shadow a matching package installed beside the CLI.
  const visited = new Set();
  for (const start of [cwd, here]) {
    for (let dir = path.resolve(start); !visited.has(dir); dir = path.dirname(dir)) {
      visited.add(dir);
      if (!fs.existsSync(path.join(dir, 'node_modules/@egret/2d/package.json'))) continue;
      const file = tryResolveFrom(dir, '@egret/2d');
      const info = file && inspectEngineBundle(file);
      if (info?.version === TARGET_ENGINE_VERSION) return info;
    }
  }
  return null;
}

/** Run `egret-migrate doctor`: what this computer has, and which commands can run with it. */
export async function runDoctor({ cwd = process.cwd(), engine } = {}) {
  const base = path.resolve(cwd);
  const esbuildPath = discoverModulePath(undefined, 'esbuild', 'EGRET_MIGRATE_ESBUILD', base);
  const playwrightPath = discoverPlaywright(undefined, base);
  const qrPath = discoverModulePath(undefined, 'qrcode-generator', 'EGRET_MIGRATE_QR', base);
  const tsPath = discoverModulePath(undefined, 'typescript', 'EGRET_MIGRATE_TYPESCRIPT', base);
  const engineInfo = discoverEngineBundle(engine, base);

  let esbuildVersion = null;
  if (esbuildPath && fs.existsSync(esbuildPath)) {
    try {
      const mod = await import(pathToFileURL(esbuildPath).href);
      if (typeof (mod.transform ?? mod.default?.transform) === 'function')
        esbuildVersion = mod.version ?? mod.default?.version ?? 'installed';
    } catch {
      esbuildVersion = null;
    }
  }

  const isFile = file => typeof file === 'string' && fs.existsSync(file) && fs.statSync(file).isFile(),
    tsVersion = isFile(tsPath) ? compilerVersion(tsPath) : null;
  const lacks = {
    engine: !engineInfo?.version?.startsWith('7.'),
    '@egret/2d': engineInfo !== null && missingForPort(fs.readFileSync(engineInfo.path, 'utf8')).length > 0,
    typescript: !tsVersion?.startsWith('5.'),
    esbuild: !esbuildVersion,
    // A checkout of the sources builds the renderer that the installed package carries.
    renderer: !esbuildVersion && !isFile(path.join(here, 'classic/egret7-classic.js')),
    playwright: !isFile(playwrightPath)
  };
  const command = (...tools) => {
    const needs = tools.filter(tool => lacks[tool]).map(tool => (tool === 'renderer' ? 'esbuild' : tool));
    return { ready: needs.length === 0, needs };
  };
  const commands = {
    study: command('engine', '@egret/2d', 'typescript', 'renderer', 'playwright'),
    rewrite: command('typescript'),
    review: command('playwright'),
    port: command('engine', '@egret/2d', 'typescript', 'renderer'),
    compare: command('playwright'),
    convert: command('engine', 'esbuild')
  };

  const recommendations = [];
  if (lacks.typescript)
    recommendations.push(
      '`study`, `rewrite` and `port` read the sources with TypeScript 5. Install it (`npm install --save-dev typescript@5.9.3`) or pass `--typescript <package>`. Without it, `port` uses the scripts in bin-debug.' +
        (tsVersion ? ` Found ${tsVersion}.` : '')
    );
  if (!esbuildVersion)
    recommendations.push(
      lacks.renderer
        ? 'Install esbuild (`npm i -D esbuild`): `study` and `port` build their renderer with it in a checkout of the sources, and `convert` and `rebuild` need it everywhere.'
        : 'Only `convert` and `rebuild` need esbuild (`npm i -D esbuild`, or `--esbuild <path>`). `port` and a rewrite (`study`, `rewrite`, `review`) do without it.'
    );
  if (!engineInfo) recommendations.push(engineInstallHint(engine));
  else if (!engineInfo.version || !engineInfo.version.startsWith('7.'))
    recommendations.push(
      'Choose a versioned Egret 7 bundle. For an unmarked custom build, supply --engine-version explicitly.'
    );
  else if (!engineInfo.features.bitmapfont || !engineInfo.features.textInput)
    recommendations.push(
      'Only `convert` and `rebuild` need an `egret2d.mjs` built with `--with migrate-full`, if your game uses BitmapLabel/BitmapText or EditableText/TextInput. `port` can use the plain bundle.'
    );
  if (!lacks.engine && !engineInfo.features.skinUi)
    recommendations.push(
      'A rewrite draws its interfaces with `createSkinUi`, which this `egret2d.mjs` does not have. Use a 7.5 or newer bundle with the skin export and match it in Wing. For both conversion and rewritten interfaces, build Egret ' +
        TARGET_ENGINE_VERSION +
        ' with --with migrate-full,display,skin.'
    );
  if (!lacks.engine && !engineInfo.features.customFilter)
    recommendations.push(
      'For egret.CustomFilter, choose a complete @egret/2d bundle with the shader compiler and check it with inspect --target-host web --engine <file>. Games without custom filters can keep a pinned bundle.'
    );
  if (!lacks.engine && Object.values(engineInfo.features.display).includes(false))
    recommendations.push(
      `Check engine.features.display before converting a game that uses pixel picking, child sorting, panel caching or GPU snapshots. These optional exports require Egret 7.6 or later. Build Egret ${TARGET_ENGINE_VERSION} with --with migrate-full,display. Keep the original engine for a pinned rebuild.`
    );
  if (lacks.playwright)
    recommendations.push(
      'Install Playwright (`npm install --save-dev playwright-core`) for `study`, `review` and `compare`, which play the games in Chrome or Edge. `verify` needs `playwright` itself or `--playwright <module>`.'
    );

  return {
    schemaVersion: 1,
    status: commands.port.ready || commands.convert.ready ? 'ready' : 'incomplete',
    node: process.version,
    platform: process.platform,
    cwd: base,
    tools: {
      esbuild: esbuildPath ? { found: true, path: esbuildPath, version: esbuildVersion } : { found: false },
      playwright: playwrightPath ? { found: true, path: playwrightPath } : { found: false },
      qrcodeGenerator: qrPath ? { found: true, path: qrPath } : { found: false },
      typescript: tsVersion ? { found: true, path: tsPath, version: tsVersion } : { found: false }
    },
    commands,
    engine: engineInfo ?? { found: false },
    hosts: {
      web: {
        customFilter: engineInfo?.features.customFilter ?? null,
        maxEdge: 4096,
        maxPixels: lacks.engine ? null : largestPicture(engineInfo.version)
      },
      'legacy-android': { customFilter: false, ...legacyAndroidLimits }
    },
    recommendations
  };
}
