// SPDX-License-Identifier: Apache-2.0
// Copied by prepare.mjs into the standalone HAP project. Use vendor Hvigor after Rust archive creation.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { access, copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  native: { type: 'boolean' }, hap: { type: 'boolean' }, sdk: { type: 'string' }, doctor: { type: 'boolean' },
  deveco: { type: 'string' }, 'signing-config': { type: 'string' }, 'build-mode': { type: 'string' },
  cargo: { type: 'string', default: 'cargo' }, rustc: { type: 'string', default: 'rustc' }
} });
if ([values.native, values.hap, values.doctor].filter(Boolean).length !== 1) throw Error('Supply exactly one of --doctor, --native, or --hap.');
if (values.sdk && !values.hap) throw Error('--sdk is used with --hap.');
if (values.deveco && !values.hap || (values['signing-config'] || values['build-mode']) && !values.deveco || values.deveco && values.sdk)
  throw Error('Commercial options require --hap --deveco <Studio>; --sdk selects the public SDK instead.');
const buildMode = values['build-mode'] ?? 'debug';
if (!['debug', 'release'].includes(buildMode)) throw Error('--build-mode must be debug or release');
const root = fileURLToPath(new URL('.', import.meta.url));
const target = 'aarch64-unknown-linux-ohos';
const manifest = path.join(root, 'native-rust', 'Cargo.toml');
function run(exe, args, capture = false, env = process.env) {
  const result = spawnSync(exe, args, { cwd: root, env, stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit', encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    throw Error(exe + ' failed: ' + (result.error?.message ?? result.stderr?.trim() ?? result.status));
  }
  return result.stdout?.trim();
}
let publicSdk;
let hvigor;
let commercial;
let signed = false;
if (values.deveco) {
  const {commercialTools, selectCommercialSigning} = await import('./commercial-sdk.mjs');
  commercial = await commercialTools(values.deveco);
  signed = await selectCommercialSigning(root, commercial.readProfile, values['signing-config']);
} else if (values.hap) {
  const require = createRequire(import.meta.url);
  let json5;
  try {
    hvigor = require.resolve('@ohos/hvigor/bin/hvigor.js');
    json5 = require('json5');
  } catch {
    throw Error('Prepare with --target openharmony-api20 and install its build dependencies with npm install --ignore-scripts.');
  }
  const profile = json5.parse(await readFile(path.join(root, 'build-profile.json5'), 'utf8'));
  const product = profile.app.products.find(entry => entry.name === 'default');
  if (!product || product.runtimeOS !== 'OpenHarmony' || product.compileSdkVersion !== 20) {
    throw Error('--hap requires a project prepared with --target openharmony-api20. For HarmonyOS, use DevEco or its Hvigor CLI.');
  }
  const { selectPublicSdk } = await import('./openharmony-sdk.mjs');
  publicSdk = await selectPublicSdk(root, values.sdk, process.env.OHOS_BASE_SDK_HOME);
  for (const component of ['ets', 'js', 'native', 'toolchains', 'previewer']) {
    const descriptor = path.join(publicSdk, '20', component, 'oh-uni-package.json');
    const info = JSON.parse(await readFile(descriptor, 'utf8'));
    if (String(info.apiVersion) !== '20' || info.path !== component) throw Error('Unexpected OpenHarmony SDK descriptor: ' + descriptor);
  }
}
const targetLib = run(values.rustc, ['--print', 'target-libdir', '--target', target], true);
try { await access(targetLib); } catch { throw Error('Install the official Rust target: rustup target add ' + target); }
const rustVersion = run(values.rustc, ['--version'], true);
if (!rustVersion.startsWith('rustc 1.100.0 ')) throw Error('Select Rust 1.100.0 to build the native archive.');
await access(manifest);
if (values.doctor) {
  console.log(JSON.stringify({ target, rustVersion, targetStd: true, vendorSdk: 'not checked by this driver', next: 'Use --hap with a generated OpenHarmony project, or --hap --deveco <Studio> for commercial HarmonyOS.' }, null, 2));
} else {
  const targetDir = path.join(root, 'rust-target');
  run(values.cargo, ['build', '--locked', '--offline', '--release', '--target', target, '--target-dir', targetDir, '--manifest-path', manifest]);
  const prebuilt = path.join(root, 'entry/src/main/cpp/prebuilt/arm64-v8a');
  await mkdir(prebuilt, { recursive: true });
  await copyFile(path.join(targetDir, target, 'release/libegret_runtime_native.a'), path.join(prebuilt, 'libegret_runtime_native.a'));
  if (commercial) {
    run(commercial.node, [commercial.ohpm, 'install', '--all'], false, commercial.env);
    run(commercial.node, [commercial.hvigor, 'assembleHap', '--mode', 'module', '-p', 'product=default', '-p', 'module=entry@default',
      '-p', 'buildMode=' + buildMode, '--no-daemon'], false, commercial.env);
    const hap = path.join(root, 'entry/build/default/outputs/default/entry-default-' + (signed ? 'signed' : 'unsigned') + '.hap');
    if (!(await stat(hap)).size) throw Error('Hvigor produced an empty HAP.');
    console.log(hap);
  } else if (values.hap) {
    run(process.execPath, [hvigor, 'assembleHap', '--mode', 'module', '-p', 'product=default', '-p', 'module=entry@default',
      '-p', 'buildMode=release', '--no-daemon'], false, { ...process.env, OHOS_BASE_SDK_HOME: publicSdk });
    const hap = path.join(root, 'entry/build/default/outputs/default/entry-default-unsigned.hap');
    if (!(await stat(hap)).size) throw Error('Hvigor produced an empty HAP.');
    console.log(hap);
  } else {
    console.log('ARM64 Rust archive ready for the selected SDK and Hvigor.');
  }
}
