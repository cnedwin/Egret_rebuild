// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { zipSync } from 'fflate';

const sources = path.resolve(import.meta.dirname, '../desktop/win32');
const setup = path.join(sources, 'EgretWingSetup.cs');

test('the npm package, lock, Tauri apps, Windows launcher and setup share one release version', () => {
  const read = file => fs.readFileSync(path.resolve(sources, '../..', file), 'utf8');
  const { version } = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
  for (const file of ['desktop/tauri.conf.json', 'desktop/tauri/tauri.conf.json']) {
    assert.equal(JSON.parse(read(file)).version, version, file);
  }
  const cargo = read('desktop/tauri/Cargo.toml')
    .split(/^\[/m)
    .find(section => section.startsWith('package]'));
  assert.equal(cargo?.match(/^version = "([^"]+)"$/m)?.[1], version);
  for (const file of ['EgretWingLauncher.cs', 'EgretWingSetup.cs']) {
    const source = read('desktop/win32/' + file);
    const attributes = [...source.matchAll(/^\[assembly: (Assembly(?:File|Informational)?Version)\("([^"]+)"\)\]$/gm)];
    assert.deepEqual(
      attributes.map(([, name, value]) => [name, value]).sort(),
      [
        ['AssemblyFileVersion', version + '.0'],
        ['AssemblyInformationalVersion', version],
        ['AssemblyVersion', version + '.0']
      ],
      file
    );
  }
});

test('setup keeps a DPI-aware keyboard route, checks the selected installation and never kills user processes', () => {
  const source = fs.readFileSync(setup, 'utf8');
  assert.match(source, /AutoScaleMode\.Dpi/);
  assert.match(source, /TableLayoutPanel/);
  assert.match(source, /AcceptButton =/);
  assert.match(source, /CancelButton =/);
  assert.match(source, /OnFormClosing/);
  assert.match(source, /FileAttributes\.ReparsePoint/);
  assert.match(source, /Directory\.Move\(backup, target\)/);
  assert.doesNotMatch(source, /\.Kill\(|CloseMainWindow\(|Directory\.Delete\(target, true\)/);
});

test('the Windows installer handles silent install, repair, unrelated folders and rejected payloads', {
  skip: process.platform !== 'win32' && 'Needs Windows .NET Framework and the built-in C# compiler'
}, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Egret setup '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const csc = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  function compile(out, source, extra = []) {
    const result = spawnSync(
      csc,
      [
        '/nologo',
        '/codepage:65001',
        '/target:winexe',
        '/platform:x64',
        '/out:' + out,
        '/r:System.dll',
        '/r:System.Drawing.dll',
        '/r:System.Windows.Forms.dll',
        ...extra,
        source
      ],
      { cwd: dir, encoding: 'utf8', timeout: 30000 }
    );
    assert.equal(result.status, 0, result.error?.message || result.stdout + result.stderr);
  }
  const launcher = path.join(dir, 'EgretWing.exe');
  compile(launcher, path.join(sources, 'EgretWingLauncher.cs'));
  const payload = {
    'EgretWing.exe': fs.readFileSync(launcher),
    'runtime/node.exe': Buffer.from('test runner'),
    'bin/egret-wing.mjs': Buffer.from('entry'),
    'server/index.mjs': Buffer.from('game server'),
    'package.json': Buffer.from('{"name":"@egret/wing"}'),
    'dist/index.html': Buffer.from('new game')
  };
  function pack(name, entries) {
    const file = path.join(dir, name + '.exe');
    const zip = path.join(dir, name + '.zip');
    fs.writeFileSync(zip, zipSync(entries));
    compile(file, setup, [
      '/r:System.IO.Compression.dll',
      '/r:System.IO.Compression.FileSystem.dll',
      '/resource:' + zip + ',EgretWing.Payload.zip'
    ]);
    return file;
  }
  const install = pack('Setup', payload);
  const target = path.join(dir, '测试 Wing');
  const installed = path.join(target, 'dist/index.html');
  const run = (exe, location, code, silent = '--silent') => {
    const result = spawnSync(exe, [silent, '--dir=' + location], { cwd: dir, encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, code, result.error?.message || result.stdout + result.stderr);
  };
  run(install, target, 0);
  assert.equal(fs.readFileSync(installed, 'utf8'), 'new game');
  fs.writeFileSync(installed, 'previous');
  fs.writeFileSync(path.join(target, 'my local game'), 'preserve');
  const hostile = pack('Unsafe', { ...payload, '../escape.txt': Buffer.from('must not escape') });
  run(hostile, target, 1);
  assert.equal(fs.existsSync(path.join(dir, 'escape.txt')), false);
  assert.equal(fs.readFileSync(installed, 'utf8'), 'previous');
  const incomplete = pack('Missing', { ...payload, 'runtime/node.exe': new Uint8Array() });
  run(incomplete, target, 1);
  assert.equal(fs.readFileSync(installed, 'utf8'), 'previous');
  run(install, target, 0, '/S');
  assert.equal(fs.readFileSync(installed, 'utf8'), 'new game');
  const backup = fs.readdirSync(dir).find(name => name.startsWith('EgretWing-backup-'));
  assert.ok(backup);
  assert.equal(fs.readFileSync(path.join(dir, backup, 'dist/index.html'), 'utf8'), 'previous');
  assert.equal(fs.readFileSync(path.join(dir, backup, 'my local game'), 'utf8'), 'preserve');
  // Fail the second rename with a deliberately absent staged directory. The original
  // must be moved back even though it already left its target before this error.
  const script = `
    $ErrorActionPreference = "Stop"
    $assembly = [Reflection.Assembly]::LoadFile($env:TEST_WING_SETUP)
    $activate = $assembly.GetType("EgretWingInstaller.InstallerCore").GetMethod("Activate",[Reflection.BindingFlags]"NonPublic,Static")
    $folder = $env:TEST_WING_DIR
    # Hold a file without delete sharing, as a scanner can do just after extraction.
    Add-Type -TypeDefinition @'
using System.IO;
using System.Threading;
public static class TemporaryReader {
    public static void Hold(string file) {
        var stream = File.Open(file, FileMode.Create, FileAccess.Write, FileShare.Read);
        ThreadPool.QueueUserWorkItem(delegate { Thread.Sleep(180); stream.Dispose(); });
    }
}
'@
    [IO.Directory]::CreateDirectory("$folder.prepared") | Out-Null
    [TemporaryReader]::Hold((Join-Path "$folder.prepared" 'held'))
    $activate.Invoke($null,@("$folder.prepared","$folder.ready",$null))
    if (!(Test-Path -LiteralPath (Join-Path "$folder.ready" 'held'))) {exit 3}
    try { $activate.Invoke($null,@("$folder.absent",$folder,"$folder.saved"));exit 2 }
    catch { if ($_.Exception.GetBaseException() -isnot [IO.DirectoryNotFoundException]) {throw} }
    exit 0
  `;
  const shell = path.join(process.env.WINDIR, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const rollback = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    cwd: dir,
    timeout: 30000,
    env: { ...process.env, TEST_WING_SETUP: install, TEST_WING_DIR: target }
  });
  assert.equal(rollback.status, 0, rollback.error?.message || rollback.stdout + rollback.stderr);
  assert.equal(fs.existsSync(target + '.saved'), false);
  assert.equal(fs.readFileSync(installed, 'utf8'), 'new game');
  const other = path.join(dir, 'unrelated');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'keep'), 'untouched');
  run(install, other, 1);
  assert.deepEqual(fs.readdirSync(other), ['keep']);
  const link = path.join(dir, 'linked');
  fs.symlinkSync(target, link, 'junction');
  run(install, link, 1);
  assert.equal(
    fs.readdirSync(dir).some(name => name.startsWith('.wing-stage-')),
    false
  );
});
