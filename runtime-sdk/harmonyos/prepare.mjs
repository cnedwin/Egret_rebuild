// SPDX-License-Identifier: Apache-2.0
// A fresh, self-contained Stage project. The standalone Rust driver builds the archive; the vendor SDK links the HAP.
import { cp, copyFile, mkdir, mkdtemp, lstat, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { workspaceModules } from '../../tools/pack-single-file.mjs';
import { readProject } from '../ios/packaged-assets.mjs';
import { stageRawAssets } from './packaged-assets.mjs';
import { readNetworkOrigins } from '../project/network-profile.mjs';

const { values } = parseArgs({ options: {
  esbuild: { type: 'string' }, out: { type: 'string' }, entry: { type: 'string' }, project: { type: 'string' }, network: { type: 'string' },
  target: { type: 'string', default: 'harmonyos' },
  bundle: { type: 'string', default: 'com.egret.runtime' }, name: { type: 'string', default: 'Egret Runtime' },
  'version-code': { type: 'string', default: '1' }, 'version-name': { type: 'string', default: '0.1.0' }
} });
if (!values.esbuild || !values.out) throw Error('Supply --esbuild <module-directory> --out <new-directory>');
if (!['harmonyos', 'openharmony-api20'].includes(values.target)) throw Error('Unknown --target. Use harmonyos or openharmony-api20.');
if (values.entry && values.project) throw Error('Supply either --entry or --project');
if (values.network && values.target !== 'harmonyos') throw Error('Networking requires commercial HarmonyOS API 23 or newer.');
const origins = values.network ? await readNetworkOrigins(values.network) : undefined;
const segments = values.bundle.split('.');
const segment = /^[A-Za-z0-9](?:[A-Za-z0-9_]*[A-Za-z0-9])?$/;
if (values.bundle.length < 7 || values.bundle.length > 128 || segments.length < 3 ||
    !/^[A-Za-z]/.test(segments[0]) || !segments.every(part => segment.test(part)) ||
    !values.name.trim() || Buffer.byteLength(values.name, 'utf8') > 128) throw Error('Invalid application identity');
const versionCode = Number(values['version-code']);
if (!/^\d+$/.test(values['version-code']) || !Number.isInteger(versionCode) || versionCode < 1 || versionCode > 0x7fffffff ||
    !/^[0-9]+(?:\.[0-9]+){0,3}$/.test(values['version-name']) || values['version-name'].length > 127)
  throw Error('Invalid application version');
const root = fileURLToPath(new URL('../..', import.meta.url));
const target = path.resolve(values.out);
const project = values.project ? await readProject(path.resolve(values.project)) : undefined;
const gameEntry = project?.entry ?? (values.entry ? path.resolve(values.entry) : path.join(root, 'runtime-sdk/harmonyos/examples/touch-square.mjs'));
try { await lstat(target); throw Error("Output must be a new directory"); } catch (error) { if (error.code !== "ENOENT") throw error; }
await mkdir(path.dirname(target), { recursive: true });
const stage = await mkdtemp(path.join(path.dirname(target), '.egret-harmony-'));
try {
  const esbuild = createRequire(import.meta.url)(path.resolve(values.esbuild));
  if (esbuild.version !== '0.28.2') throw Error('Prepare requires esbuild 0.28.2.');
  const modules = workspaceModules(root);
  await cp(path.join(root, 'runtime-sdk/harmonyos/project'), stage, { recursive: true });
  if (origins) {
    const pages = path.join(stage, 'entry/src/main/ets/pages');
    await copyFile(path.join(root, 'runtime-sdk/harmonyos/network/NetworkProvider.ets'), path.join(pages, 'NetworkProvider.ets'));
    await writeFile(path.join(pages, 'NetworkOrigins.ets'), '// SPDX-License-Identifier: Apache-2.0\nexport const networkOrigins: string[] = ' + JSON.stringify(origins) + ';\n');
    const profileFile = path.join(stage, 'build-profile.json5');
    const profile = JSON.parse(await readFile(profileFile, 'utf8'));
    // maxRedirects is available starting with API 23; older systems retain offline exports.
    profile.app.products[0].compatibleSdkVersion = '6.1.0(23)';
    await writeFile(profileFile, JSON.stringify(profile, null, 2) + '\n');
    const moduleFile = path.join(stage, 'entry/src/main/module.json5');
    const module = JSON.parse(await readFile(moduleFile, 'utf8'));
    module.module.requestPermissions = [{name:'ohos.permission.INTERNET'}];
    await writeFile(moduleFile, JSON.stringify(module, null, 2) + '\n');
  }
  if (values.target === 'openharmony-api20') {
    const profileFile = path.join(stage, 'build-profile.json5');
    const profile = JSON.parse(await readFile(profileFile, 'utf8'));
    Object.assign(profile.app.products[0], { runtimeOS: 'OpenHarmony', compileSdkVersion: 20, compatibleSdkVersion: 12 });
    await writeFile(profileFile, JSON.stringify(profile, null, 2) + '\n');
    const moduleFile = path.join(stage, 'entry/src/main/module.json5');
    const module = JSON.parse(await readFile(moduleFile, 'utf8'));
    // The public SDK publishes the handheld system capabilities as "default".
    module.module.deviceTypes = ['default'];
    await writeFile(moduleFile, JSON.stringify(module, null, 2) + '\n');
    const dependencies = { '@ohos/hvigor': '5.8.9', '@ohos/hvigor-ohos-plugin': '5.8.9', json5: '2.2.3' };
    await writeFile(path.join(stage, 'package.json'), JSON.stringify({ private: true, devDependencies: dependencies }, null, 2) + '\n');
    await writeFile(path.join(stage, '.npmrc'), '@ohos:registry=https://repo.harmonyos.com/npm/\n');
  }
  const raw = path.join(stage, 'entry/src/main/resources/rawfile');
  await mkdir(raw, { recursive: true });
  await stageRawAssets(raw, project?.assets);
  await esbuild.build({
    entryPoints: [path.join(root, 'runtime-sdk/harmonyos/entry.mjs')],
    outfile: path.join(raw, 'scene.js'), bundle: true, minify: true, target: 'es2022',
    platform: 'neutral', format: 'iife', legalComments: 'eof',
    plugins: [{ name: 'built-egret-modules', setup(builder) {
      builder.onResolve({ filter: /^egret-harmony:game$/ }, () => ({ path: gameEntry }));
      builder.onResolve({ filter: /^egret-harmony:assets$/ }, () => ({ path: path.join(raw, 'assets.json') }));
      builder.onResolve({ filter: /^egret-harmony:network$/ }, () => ({ path: 'network-flag', namespace: 'egret-harmony' }));
      builder.onLoad({ filter: /^network-flag$/, namespace: 'egret-harmony' }, () => ({ contents: 'export default ' + Boolean(origins) }));
      builder.onResolve({ filter: /^@egret\/native-world3d$/ }, () => ({ path: path.join(root, 'runtime-sdk/project/portable-world3d.mjs') }));
      builder.onResolve({ filter: /^@egret\/(android|native)-player-network$/ }, () => ({ path: path.join(root, 'runtime-sdk/project/network.mjs') }));
      builder.onResolve({ filter: /^(@egret\/|#)/ }, args => {
        const found = modules.get(args.path);
        if (!found) throw Error('Unknown workspace export ' + args.path);
        return { path: found };
      });
    }}]
  });
  const appFile = path.join(stage, 'AppScope/app.json5');
  const app = JSON.parse(await readFile(appFile, 'utf8'));
  app.app.bundleName = values.bundle;
  app.app.versionCode = versionCode;
  app.app.versionName = values['version-name'];
  await writeFile(appFile, JSON.stringify(app, null, 2) + '\n');
  const stringsFile = path.join(stage, 'AppScope/resources/base/element/string.json');
  const strings = JSON.parse(await readFile(stringsFile, 'utf8'));
  strings.string[0].value = values.name;
  await writeFile(stringsFile, JSON.stringify(strings, null, 2) + '\n');
  // Include source, not prior build outputs or platform credentials.
  const native = path.join(stage, 'native-rust');
  await mkdir(native, { recursive: true });
  for (const file of ['Cargo.toml', 'Cargo.lock', 'src', 'include']) {
    await cp(path.join(root, 'runtime-sdk/native', file), path.join(native, file), { recursive: true });
  }
  for (const [source, name] of [['LICENSE', 'LICENSE.txt'], ['NOTICE', 'NOTICE.txt'],
      ['third-party/robust-predicates-3.0.3.LICENSE', 'robust-predicates.LICENSE.txt']]) {
    await copyFile(path.join(root, source), path.join(raw, name));
  }
  await copyFile(path.join(root, 'runtime-sdk/harmonyos/build.mjs'), path.join(stage, 'build.mjs'));
  await rename(stage, target);
} finally { await rm(stage, { recursive: true, force: true }); }
