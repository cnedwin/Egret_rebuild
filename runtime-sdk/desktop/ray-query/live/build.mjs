// SPDX-License-Identifier: Apache-2.0
// Compile the DXR compute shader and a static x64 library with the same dynamic CRT as Rust MSVC.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Windows x64 required');
const check = process.argv[3] === '--check';
if (process.argv.length !== (check ? 4 : 3)) throw new Error('Usage: node build.mjs <output-directory> [--check]');
const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: true });
const tools = process.env['ProgramFiles(x86)'];
function compilerDirectory() {
  if (process.env.VCToolsInstallDir) return process.env.VCToolsInstallDir;
  const where = join(tools, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  const installation = execFileSync(where, [
    '-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
    '-property', 'installationPath', '-utf8'
  ], { encoding: 'utf8' }).trim();
  if (!installation) throw new Error('Install the MSVC x64 C++ tools first');
  const version = readFileSync(join(installation, 'VC', 'Auxiliary', 'Build', 'Microsoft.VCToolsVersion.default.txt'), 'utf8');
  return join(installation, 'VC', 'Tools', 'MSVC', version.trim());
}

const vc = compilerDirectory();
const sdk = process.env.WindowsSdkDir ?? join(tools, 'Windows Kits', '10');
const kits = readdirSync(join(sdk, 'bin')).filter(x => /^10\.0\.\d+\.\d+$/.test(x));
const kit = kits.sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).find(x =>
  existsSync(join(sdk, 'bin', x, 'x64', 'dxc.exe')) && existsSync(join(sdk, 'Include', x, 'um', 'd3d12.h')) &&
  existsSync(join(sdk, 'Lib', x, 'um', 'x64', 'd3d12.lib'))
);
if (!kit) throw new Error('Windows SDK with D3D12 and DXC is required');
const run = (command, args) => execFileSync(command, args, {
  cwd: out, stdio: 'inherit', env: { ...process.env, TMP: out, TEMP: out }
});
const cl = join(vc, 'bin', 'Hostx64', 'x64', 'cl.exe');
const flags = [
  '/nologo', '/O2', '/W4', '/WX', '/utf-8', '/EHsc', '/MD', '/std:c++17', '/permissive-', '/Brepro',
  '/I.', '/I' + join(vc, 'include'),
  ...['ucrt', 'shared', 'um', 'winrt'].map(name => '/I' + join(sdk, 'Include', kit, name))
];

if (check) {
  // Link against the requested library, even if the host already uses it. Only run CPU checks here.
  run(cl, [
    ...flags, '/Feverify-live.exe', '/Foverify-live.obj', join(import.meta.dirname, 'verify.cpp'),
    '/link', '/incremental:no', '/Brepro', '/LIBPATH:' + join(vc, 'lib', 'x64'),
    ...['ucrt', 'um'].map(name => '/LIBPATH:' + join(sdk, 'Lib', kit, name, 'x64')),
    'egret_live.lib', 'd3d12.lib', 'dxgi.lib', 'kernel32.lib'
  ]);
  run(join(out, 'verify-live.exe'), []);
} else {
  run(join(sdk, 'bin', kit, 'x64', 'dxc.exe'), [
    '-T', 'cs_6_5', '-E', 'main', '-O3', '-WX', '-Fh', 'live_shader.h', '-Vn', 'kLiveShader',
    join(import.meta.dirname, 'live.hlsl')
  ]);
  run(cl, [...flags, '/c', '/Folive.obj', join(import.meta.dirname, 'live.cpp')]);
  run(join(vc, 'bin', 'Hostx64', 'x64', 'lib.exe'), [
    '/nologo', '/WX', '/Brepro', '/OUT:egret_live.lib', 'live.obj'
  ]);
  console.log(JSON.stringify({ sdk: kit, vc, library: join(out, 'egret_live.lib') }));
}
