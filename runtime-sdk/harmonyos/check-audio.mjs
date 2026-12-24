// SPDX-License-Identifier: Apache-2.0
/** Runs the sound of the HarmonyOS player on a computer and measures the mix. No device or audio output is used. Usage: node check-audio.mjs */
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';

const root = join(import.meta.dirname, '../..');
const dir = mkdtempSync(join(tmpdir(), 'egret-harmony-audio-'));
const run = (command, args) => execFileSync(command, args, {cwd: root, stdio: 'inherit'});
try {
  // One file stands in for the four headers of the SDK.
  for (const header of ['ark_runtime/jsvm.h', 'rawfile/raw_file_manager.h',
    'ohaudio/native_audiostreambuilder.h', 'ohaudio/native_audiorenderer.h']) {
    mkdirSync(join(dir, 'sdk', dirname(header)), {recursive: true});
    writeFileSync(join(dir, 'sdk', header), '#pragma once\n#include <algorithm>\n#include <mutex>\n#include "test-audio-host.h"\n');
  }
  const target = process.env.EGRET_CHECK_TARGET_DIR ?? join(dir, 'rust');
  run('cargo', ['build', '--locked', '--offline', '--features', 'desktop',
    '--manifest-path', 'runtime-sdk/native/Cargo.toml', '--target-dir', target]);
  const check = join(dir, 'check'), sources = 'runtime-sdk/harmonyos/project/entry/src/main/cpp';
  run(process.env.CXX ?? 'c++', ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-O1', '-pthread', '-I' + join(dir, 'sdk'),
    '-Iruntime-sdk/harmonyos', '-Iruntime-sdk/native/include', '-I' + sources, 'runtime-sdk/harmonyos/test-audio.cpp',
    sources + '/AudioBindings.cpp', join(target, 'debug/libegret_runtime_native.a'), ...(process.platform === 'linux' ? ['-ldl', '-lm'] : []),
    '-o', check]);
  run(check, []);
} finally {
  rmSync(dir, {recursive: true, force: true});
}
