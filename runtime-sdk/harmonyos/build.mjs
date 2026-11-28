// SPDX-License-Identifier: Apache-2.0
// Copied by prepare.mjs into the standalone HAP project. Use vendor Hvigor after Rust archive creation.
import { spawnSync } from 'node:child_process';
import { access, copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  native: { type: 'boolean' }, doctor: { type: 'boolean' },
  cargo: { type: 'string', default: 'cargo' }, rustc: { type: 'string', default: 'rustc' }
} });
if (Boolean(values.native) === Boolean(values.doctor)) throw Error('Supply exactly one of --doctor or --native.');
const root = fileURLToPath(new URL('.', import.meta.url));
const target = 'aarch64-unknown-linux-ohos';
const manifest = path.join(root, 'native-rust', 'Cargo.toml');
function run(exe, args, capture = false) {
  const result = spawnSync(exe, args, { cwd: root, stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit', encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    throw Error(exe + ' failed: ' + (result.error?.message ?? result.stderr?.trim() ?? result.status));
  }
  return result.stdout?.trim();
}
const targetLib = run(values.rustc, ['--print', 'target-libdir', '--target', target], true);
try { await access(targetLib); } catch { throw Error('Install the official Rust target: rustup target add ' + target); }
const rustVersion = run(values.rustc, ['--version'], true);
if (!rustVersion.startsWith('rustc 1.100.0 ')) throw Error('Select Rust 1.100.0 to build the native archive.');
await access(manifest);
if (values.doctor) {
  console.log(JSON.stringify({ target, rustVersion, targetStd: true, vendorSdk: 'not checked by this driver', next: 'node build.mjs --native; then open DevEco or run Hvigor' }, null, 2));
} else {
  const targetDir = path.join(root, 'rust-target');
  run(values.cargo, ['build', '--locked', '--offline', '--release', '--target', target, '--target-dir', targetDir, '--manifest-path', manifest]);
  const prebuilt = path.join(root, 'entry/src/main/cpp/prebuilt/arm64-v8a');
  await mkdir(prebuilt, { recursive: true });
  await copyFile(path.join(targetDir, target, 'release/libegret_runtime_native.a'), path.join(prebuilt, 'libegret_runtime_native.a'));
  console.log('Rust arm64 OpenHarmony archive ready. HAP build still requires vendor SDK and Hvigor.');
}
