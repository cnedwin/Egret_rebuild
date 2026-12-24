// SPDX-License-Identifier: Apache-2.0
// A fresh, self-contained Stage project. The standalone Rust driver builds the archive; the vendor SDK links the HAP.
import { cp, copyFile, mkdir, mkdtemp, lstat, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { workspaceModules } from '../../tools/pack-single-file.mjs';
import { readProject } from '../ios/packaged-assets.mjs';
import { stageRawAssets } from './packaged-assets.mjs';
import { stageSenses } from './senses.mjs';
import { readNetworkProfile } from '../project/network-profile.mjs';
import { omitWebRenderers } from '../project/web-renderers.mjs';
import {analyzeGameCapabilities, enforceGameCapabilities} from '../project/game-capabilities.mjs';

const { values } = parseArgs({ options: {
  esbuild: { type: 'string' }, out: { type: 'string' }, entry: { type: 'string' }, project: { type: 'string' }, network: { type: 'string' },
  'verify-delivery-inputs': { type: 'boolean' }, 'capability-report': {type:'boolean'},
  'advanced-world3d': { type: 'boolean', default: false },
  'js-inspector': { type: 'boolean', default: false },
  sourcemap: { type: 'boolean', default: false },
  target: { type: 'string', default: 'harmonyos' },
  bundle: { type: 'string', default: 'com.egret.runtime' }, name: { type: 'string', default: 'Egret Runtime' },
  'version-code': { type: 'string', default: '1' }, 'version-name': { type: 'string', default: '0.1.0' }
} });
if (!values.esbuild || !values.out) throw Error('Supply --esbuild <module-directory> --out <new-directory>');
if (!['harmonyos', 'openharmony-api20'].includes(values.target)) throw Error('Unknown --target. Use harmonyos or openharmony-api20.');
if (values.entry && values.project) throw Error('Supply either --entry or --project');
if (values.network && values.target !== 'harmonyos') throw Error('Networking requires commercial HarmonyOS API 23 or newer.');
const networkProfile = values.network ? await readNetworkProfile(values.network) : undefined;
const origins = networkProfile?.origins;
if (values['verify-delivery-inputs'] && !values.project) throw Error('--verify-delivery-inputs requires --project');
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
const template = path.join(root, 'runtime-sdk/harmonyos/project');
try { await lstat(target); throw Error("Output must be a new directory"); } catch (error) { if (error.code !== "ENOENT") throw error; }
// Windows refuses to make the root of a drive, which is there already.
if (path.dirname(target) !== path.parse(target).root) await mkdir(path.dirname(target), { recursive: true });
const stage = await mkdtemp(path.join(path.dirname(target), '.egret-harmony-'));
try {
  const esbuild = createRequire(import.meta.url)(path.resolve(values.esbuild));
  if (esbuild.version !== '0.28.2') throw Error('Prepare requires esbuild 0.28.2.');
  const modules = workspaceModules(root);
  modules.set('@egret/spine', path.join(root, 'packages/spine/dist/index.js'));
  // A developer may have opened the launcher template itself in the IDE.
  // Keep its credentials and generated outputs out of every fresh export.
  const unsigned = JSON.parse(await readFile(path.join(template, 'build-profile.json5'), 'utf8'));
  if (unsigned.app.signingConfigs.length || unsigned.app.products.some(product => product.signingConfig))
    throw Error('The launcher template must be unsigned; configure signing in the exported game instead.');
  const localDirectories = new Set(['.idea', '.sign', '.hvigor', '.ohpm', '.cxx', 'oh_modules', 'node_modules', 'build', 'prebuilt', 'rust-target']);
  await cp(template, stage, { recursive: true, filter: async source => {
    const parts = path.relative(template, source).split(path.sep);
    if (parts.some(part => localDirectories.has(part)) || parts.at(-1) === 'local.properties' ||
        /\.(?:p12|pfx|pem|cer|crt|key|p7b|hap|app)$/i.test(source)) return false;
    const info = await lstat(source);
    if (!info.isFile() && !info.isDirectory()) throw Error('Unexpected non-regular launcher template input');
    return true;
  } });
  if (origins) {
    const pages = path.join(stage, 'entry/src/main/ets/pages');
    await copyFile(path.join(root, 'runtime-sdk/harmonyos/network/NetworkProvider.ets'), path.join(pages, 'NetworkProvider.ets'));
    await writeFile(path.join(pages, 'NetworkOrigins.ets'), '// SPDX-License-Identifier: Apache-2.0\nexport const networkOrigins: string[] = ' + JSON.stringify(origins) + ';\nexport const networkWssStrict: boolean = ' + String(networkProfile.webSocketRedirects === 'reject') + ';\n');
    const profileFile = path.join(stage, 'build-profile.json5');
    const profile = JSON.parse(await readFile(profileFile, 'utf8'));
    // maxRedirects is available starting with API 23; older systems retain offline exports.
    profile.app.products[0].compatibleSdkVersion = '6.1.0(23)';
    await writeFile(profileFile, JSON.stringify(profile, null, 2) + '\n');
  }
  const permissions = [...(origins || values['js-inspector'] ? [{name:'ohos.permission.INTERNET'}] : []),
    ...await stageSenses(stage, project)];
  if (project?.orientation || values.target === 'openharmony-api20' || permissions.length) {
    const moduleFile = path.join(stage, 'entry/src/main/module.json5');
    const module = JSON.parse(await readFile(moduleFile, 'utf8'));
    if (project?.orientation) module.module.abilities[0].orientation = project.orientation;
    // The public SDK publishes the handheld system capabilities as "default".
    if (values.target === 'openharmony-api20') module.module.deviceTypes = ['default'];
    if (permissions.length) module.module.requestPermissions = permissions;
    await writeFile(moduleFile, JSON.stringify(module, null, 2) + '\n');
  }
  if (values['advanced-world3d'] || values['js-inspector']) {
    // One explicit profile controls native World3D admission and optional JSVM inspector socket binding.
    await writeFile(path.join(stage, 'entry/src/main/cpp/RuntimeProfile.h'),
      `// SPDX-License-Identifier: Apache-2.0\n#pragma once\n#define EGRET_HARMONY_ADVANCED_WORLD3D ${values['advanced-world3d'] ? 1 : 0}\n#define EGRET_HARMONY_JS_INSPECTOR ${values['js-inspector'] ? 1 : 0}\n`);
  }
  if (values.target === 'openharmony-api20') {
    const profileFile = path.join(stage, 'build-profile.json5');
    const profile = JSON.parse(await readFile(profileFile, 'utf8'));
    Object.assign(profile.app.products[0], { runtimeOS: 'OpenHarmony', compileSdkVersion: 20, compatibleSdkVersion: 12 });
    await writeFile(profileFile, JSON.stringify(profile, null, 2) + '\n');
    const dependencies = { '@ohos/hvigor': '5.8.9', '@ohos/hvigor-ohos-plugin': '5.8.9', json5: '2.2.3' };
    await writeFile(path.join(stage, 'package.json'), JSON.stringify({ private: true, devDependencies: dependencies }, null, 2) + '\n');
    await writeFile(path.join(stage, '.npmrc'), '@ohos:registry=https://repo.harmonyos.com/npm/\n');
  }
  const raw = path.join(stage, 'entry/src/main/resources/rawfile');
  await mkdir(raw, { recursive: true });
  await stageRawAssets(raw, project?.assets);
  await writeFile(path.join(raw,'frame-rate.txt'),String(project?.nativeFrameRate??0)+'\n');
  // The window and the page read it before the game opens: 1 gives the game the whole window, 0 its own shape between bars.
  await writeFile(path.join(raw,'viewport.txt'),String(Number(project?.dynamicViewport===true))+'\n');
  const spineRequire = createRequire(path.join(root, 'packages/spine/package.json'));
  const result = await esbuild.build({
    entryPoints: [path.join(root, 'runtime-sdk/harmonyos/entry.mjs')],
    outfile: path.join(raw, 'scene.js'), bundle: true, minify: true, ...(values.sourcemap && { sourcemap: 'inline' }), target: 'es2022',
    platform: 'neutral', format: 'iife', legalComments: 'eof', metafile: true,
    // A JSVM without Unicode data refuses a whole script for one literal such as /\p{L}/u. Made as it is used, it stops no game.
    supported: { 'regexp-sticky-and-unicode-flags': false },
    define: { EGRET_HARMONY_ADVANCED_WORLD3D: String(values['advanced-world3d']),
      EGRET_HARMONY_DYNAMIC_VIEWPORT: String(project?.dynamicViewport===true) },
    plugins: [{ name: 'built-egret-modules', setup(builder) {
      omitWebRenderers(builder, project);
      builder.onResolve({ filter: /^egret-harmony:game$/ }, () => ({ path: gameEntry }));
      builder.onResolve({ filter: /^egret-harmony:assets$/ }, () => ({ path: path.join(raw, 'assets.json') }));
      builder.onResolve({ filter: /^egret-harmony:network$/ }, () => ({ path: 'network-flag', namespace: 'egret-harmony' }));
      builder.onLoad({ filter: /^network-flag$/, namespace: 'egret-harmony' }, () => ({ contents: 'export default ' + Boolean(origins) }));
      builder.onResolve({ filter: /^@egret\/native-world3d$/ }, () => ({ path: path.join(root, 'runtime-sdk/project/portable-world3d.mjs') }));
      builder.onResolve({filter:/^@egret\/native-world-pages$/}, () => ({path:path.join(root,'runtime-sdk/project/native-world-pages.mjs')}));
      builder.onResolve({filter:/^@egret\/native-atlas-labels$/}, () => ({path:path.join(root,'runtime-sdk/project/native-atlas-labels.mjs')}));
      builder.onResolve({filter:/^@egret\/native-ui-host$/}, () => ({path:path.join(root,'runtime-sdk/project/native-ui-host.mjs')}));
      builder.onResolve({ filter: /^@egret\/(android|native)-player-network$/ }, () => ({ path: path.join(root, 'runtime-sdk/project/network.mjs') }));
      builder.onResolve({ filter: /^@egret\/native-engine-project$/ }, () => ({ path: path.join(root, 'runtime-sdk/project/portable-engine-project.mjs') }));
      builder.onResolve({filter:/^@egret\/native-audio$/}, () => ({path:path.join(root,'runtime-sdk/project/native-audio.mjs')}));
      builder.onResolve({filter:/^@egret\/native-game$/}, () => ({path:path.join(root,'runtime-sdk/project/shared-game.mjs')}));
      builder.onResolve({filter:/^@egret\/native-assets$/}, () => ({path:path.join(root,'runtime-sdk/project/native-asset-reader.mjs')}));
      builder.onResolve({filter:/^@egret\/native-play3d-session$/}, () => ({path:path.join(root,'runtime-sdk/project/native-play3d-session.mjs')}));
      builder.onResolve({ filter: /^@esotericsoftware\/spine-core$/ }, () => ({ path: spineRequire.resolve('@esotericsoftware/spine-core') }));
      builder.onResolve({ filter: /^(@egret\/|#)/ }, args => {
        const found = modules.get(args.path);
        if (!found) throw Error('Unknown workspace export ' + args.path);
        return { path: found };
      });
    }}]
  });
  if (values['verify-delivery-inputs']) {
    // A clean source kit must not silently bundle a parent's dependency tree.
    const owners = await Promise.all([root,path.resolve(values.project),stage].map(owner => realpath(owner)));
    for (const input of Object.keys(result.metafile.inputs)) {
      // This flag is generated here, not read from a source path.
      if (input === 'egret-harmony:network-flag') continue;
      const physical = await realpath(path.resolve(input));
      if (!owners.some(owner => {
        const relative = path.relative(owner,physical);
        return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
      })) throw Error('Bundled input is outside the handoff: ' + input);
    }
  }
  if (project?.capabilities !== undefined || values['capability-report']) {
    const report=analyzeGameCapabilities({target:values.target,required:project?.capabilities,metafile:result.metafile,
      projectRoot:values.project ?? path.dirname(gameEntry),workspaceRoot:root,networkEnabled:Boolean(origins),senses:project?.senses,
      advancedWorld3D:values['advanced-world3d'],enforced:project?.capabilities!==undefined});
    if (project?.capabilities !== undefined) enforceGameCapabilities(report);
    await writeFile(path.join(stage,'native-capabilities.json'),JSON.stringify(report,null,2)+'\n');
  }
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
  const usesSpine = Object.values(result.metafile.outputs).some(output =>
    Object.entries(output.inputs).some(([file, use]) => use.bytesInOutput > 0 && file.replaceAll('\\', '/').includes('/@esotericsoftware/spine-core/')));
  if (usesSpine) {
    const license = path.join(root, 'third-party/spine-core-4.3.13.LICENSE');
    await copyFile(license, path.join(raw, 'spine-core-4.3.13.LICENSE.txt'));
  }
  await copyFile(path.join(root, 'runtime-sdk/harmonyos/build.mjs'), path.join(stage, 'build.mjs'));
  await rename(stage, target);
} finally { await rm(stage, { recursive: true, force: true }); }
