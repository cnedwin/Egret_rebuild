// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { engineVersions } from './engine-versions.mjs';
import { buildMobile, exportMobile, mobileDoctor } from './mobile-build.mjs';

const usage =
  'egret-wing mobile <doctor|export|sync|build> <android|ios|harmonyos> [game-directory] [--format apk|release-apk|aab|simulator|ipa|hap|signed-hap] [--out directory]';
export async function mobileCli(args, env = process.env) {
  if (args.length === 0 || args[0] === '--help') return { usage };
  const [action, target, ...rest] = args;
  if (!['doctor', 'build', 'export', 'sync'].includes(action)) throw new Error(usage);
  const project = action === 'doctor' ? null : rest.shift();
  const flags = new Map();
  while (rest.length) {
    const flag = rest.shift(),
      value = rest.shift();
    if (!['--format', '--out'].includes(flag) || flags.has(flag) || !value || value.startsWith('--'))
      throw new Error(usage);
    flags.set(flag, value);
  }
  const format = flags.get('--format');
  const dest = flags.get('--out');
  if (action === 'doctor') {
    if (!format || dest) throw new Error(usage);
    return mobileDoctor(target, format, env);
  }
  if (!project || !dest || Boolean(format) !== (action === 'build')) throw new Error(usage);
  const out = path.resolve(dest);
  const projectDir = path.resolve(project);
  const engine = engineVersions().resolveProject(projectDir);
  if (engine.fallback) throw new Error(engine.fallback + '请先在 Wing 里选择可用引擎。');
  const options = {
    projectDir,
    vendorDir: engine.dir,
    engineVersion: engine.version,
    sdkPath: path.join(import.meta.dirname, '../public/runtime/wing-sdk.mjs')
  };
  return action === 'build'
    ? buildMobile(options, { target, format, out, env })
    : exportMobile(options, { target, action, out });
}
