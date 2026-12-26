#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Keep the installed package read-only. Only the first command needs a Rust toolchain.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { constants, homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { version, sourceCommit } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));
const source = fileURLToPath(new URL('./source/GameServer/', import.meta.url));
const windows = process.platform === 'win32';

async function execute(command, args, cwd) {
  const child = spawn(command, args, { cwd, stdio: 'inherit', windowsHide: true });
  const forward = signal => child.kill(signal);
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const signal of signals) process.on(signal, forward);
  try {
    const [code, signal] = await once(child, 'exit');
    process.exitCode = code ?? 128 + (constants.signals[signal] ?? 1);
    return code === 0;
  } finally {
    for (const signal of signals) process.off(signal, forward);
  }
}

async function main(args) {
  if (args.length === 1 && ['-V', '--version'].includes(args[0])) {
    console.log('egret-game-server ' + version);
    return;
  }
  const option = process.env.EGS_NPM_MODEL_HTTP ?? '0';
  if (!['0', '1'].includes(option)) throw new Error('EGS_NPM_MODEL_HTTP must be 0 or 1');
  // Keep the existing offline cache. A second executable must never replace it.
  const online = option === '1';
  const variant = online ? sourceCommit + '-model-http' : sourceCommit;
  const custom = windows ? process.env.LOCALAPPDATA : process.env.XDG_CACHE_HOME;
  const base = custom && isAbsolute(custom) ? custom : join(homedir(), process.platform === 'darwin' ? 'Library/Caches' : '.cache');
  const cache = join(base, 'egret', 'game-server', process.platform + '-' + process.arch, variant);
  const binary = windows ? 'egs.exe' : 'egs';
  const program = join(cache, binary);
  if (!existsSync(program)) {
    mkdirSync(cache, { recursive: true, mode: 0o700 });
    // Building directly under node_modules would inherit a consumer's Rust workspace.
    // Windows linkers can exceed MAX_PATH beneath the per-commit cache. Keep the
    // temporary build on the same volume for the final atomic rename.
    const scratch = mkdtempSync(windows ? join(base, 'egret', 'b-') : join(cache, 'build-'));
    try {
      const project = join(scratch, 'GameServer');
      cpSync(source, project, { recursive: true });
      // The user may place the cache inside another Rust workspace. Bound Cargo's
      // workspace discovery here without altering the source manifest or its lock.
      writeFileSync(join(scratch, 'Cargo.toml'), '[workspace]\nmembers = ["GameServer"]\nresolver = "3"\n');
      copyFileSync(join(project, 'Cargo.lock'), join(scratch, 'Cargo.lock'));
      console.error('Building Egret Game Server ' + version + (online ? ' with model-http' : '') + ' with Cargo…');
      if (!await execute(windows ? 'cargo.exe' : 'cargo',
        ['build', '--locked', '--release', '--bin', 'egs', '--target-dir', join(scratch, 'target'),
          ...(online ? ['--features', 'model-http'] : [])], project)) return;
      // Expose only a complete executable, even during two simultaneous first launches.
      if (!existsSync(program)) renameSync(join(scratch, 'target', 'release', binary), program);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
  const explicit = args.some(arg => arg === '--project' || arg.startsWith('--project='));
  if (!explicit && (args[0] === 'new' || (!existsSync('game.json') && !existsSync('GameServer/game.json')))) {
    args.unshift('--project', source);
  }
  await execute(program, args, process.cwd());
}

main(process.argv.slice(2)).catch(error => {
  console.error('egs: ' + (error.code === 'ENOENT' && /^cargo(?:\.exe)?$/.test(error.path)
    ? 'Install Rust 1.100.0 with Cargo and a native linker for the first build.' : error.message));
  process.exitCode = 1;
});
