// SPDX-License-Identifier: Apache-2.0
/** Plays files through the iOS voices on a Mac and measures the mix. No audio device is opened. Usage: node check-voice-files.mjs */
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const root = join(import.meta.dirname, '../..');
const dir = mkdtempSync(join(tmpdir(), 'egret-voices-'));
const run = (command, args) => execFileSync(command, args, {cwd: root, stdio: 'inherit'});

/** A tone that rises by 20 Hz every second, so that what is heard tells its place. */
function tones(seconds, rate, channels) {
  const frames = seconds * rate, bytes = Buffer.alloc(44 + frames * channels * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(channels, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * channels * 2, 28);
  bytes.writeUInt16LE(channels * 2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  let phase = 0;
  for (let frame = 0; frame < frames; frame++) {
    phase += 2 * Math.PI * (300 + 20 * Math.floor(frame / rate)) / rate;
    const sample = Math.round(12000 * Math.sin(phase));
    for (let channel = 0; channel < channels; channel++) bytes.writeInt16LE(sample, 44 + (frame * channels + channel) * 2);
  }
  return bytes;
}

try {
  writeFileSync(join(dir, 'short.wav'), tones(6, 48000, 1));
  writeFileSync(join(dir, 'long.wav'), tones(40, 44100, 2));
  run('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '128000', join(dir, 'long.wav'), join(dir, 'long.m4a')]);
  const damaged = readFileSync(join(dir, 'long.m4a'));
  damaged.fill(0, 0, 4096);
  writeFileSync(join(dir, 'damaged.m4a'), damaged);
  copyFileSync(join(root, 'Wing/games/lamplit-verse/assets/theme-shop.mp3'), join(dir, 'music.mp3'));
  run('cargo', ['build', '--locked', '--offline', '--features', 'metal-host-tests',
    '--manifest-path', 'runtime-sdk/native/Cargo.toml', '--target-dir', process.env.EGRET_CHECK_TARGET_DIR ?? join(dir, 'rust')]);
  const check = join(dir, 'check');
  run('xcrun', ['--sdk', 'macosx', 'clang', '-Wall', '-Wextra', '-Werror', '-O2', '-fobjc-arc', '-Iruntime-sdk/native/include',
    'runtime-sdk/ios/test-voice-files.m', 'runtime-sdk/ios/app/VoiceFiles.m',
    join(process.env.EGRET_CHECK_TARGET_DIR ?? join(dir, 'rust'), 'debug/libegret_runtime_native.a'),
    '-framework', 'Foundation', '-framework', 'AVFoundation', '-o', check]);
  run(check, [dir]);
} finally {
  rmSync(dir, {recursive: true, force: true});
}
