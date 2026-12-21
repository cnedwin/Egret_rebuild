// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import fs from 'node:fs';
import { mobileRuntime } from './rsdk-project.mjs';
import { engineVersions } from './engine-versions.mjs';
import { buildMobile, exportMobile, mobileDoctor } from './mobile-build.mjs';

const usage =
  'egret-wing mobile <doctor|export|sync|build> <android|ios|harmonyos|pc> [game-directory] [--runtime native|h5] [--format apk|release-apk|aab|simulator|ipa|archive|app-store|hap|signed-hap|folder] [--out directory] [RSDK project.json: --app-id id --version semver --version-code number --icon png]';
export async function mobileCli(args, env = process.env) {
  if (args.length === 0 || args[0] === '--help') return { usage };
  const [action, target, ...rest] = args;
  if (!['doctor', 'build', 'export', 'sync'].includes(action)) throw new Error(usage);
  const project = action === 'doctor' ? null : rest.shift();
  const flags = new Map();
  while (rest.length) {
    const flag = rest.shift(),
      value = rest.shift();
    if (
      !['--format', '--out', '--runtime', '--app-id', '--version', '--version-code', '--icon'].includes(flag) ||
      flags.has(flag) ||
      !value ||
      value.startsWith('--')
    )
      throw new Error(usage);
    flags.set(flag, value);
  }
  const runtime = mobileRuntime(flags.get('--runtime'));
  const identity = ['--app-id', '--version', '--version-code', '--icon'].some(key => flags.has(key));
  const format = flags.get('--format');
  const dest = flags.get('--out');
  if (action === 'doctor') {
    if (!format || dest || identity) throw new Error(usage);
    return mobileDoctor(target, format, env, runtime);
  }
  if (!project || !dest || Boolean(format) !== (action === 'build')) throw new Error(usage);
  const out = path.resolve(dest);
  const projectDir = path.resolve(project);
  if (
    runtime === 'native' &&
    action === 'build' &&
    !fs.existsSync(path.join(projectDir, 'wing.project.json')) &&
    (fs.existsSync(path.join(projectDir, 'project.json')) || fs.existsSync(path.join(projectDir, 'wing-mobile.json')))
  ) {
    if (identity && fs.existsSync(path.join(projectDir, 'wing-mobile.json')))
      throw new Error('请在 Wing 上架信息内编辑应用身份并重新导出');
    return buildMobile(
      {
        projectDir,
        portable: true,
        appId: flags.get('--app-id'),
        version: flags.get('--version'),
        versionCode: flags.has('--version-code') ? Number(flags.get('--version-code')) : undefined,
        iconPath: flags.has('--icon') ? path.resolve(flags.get('--icon')) : undefined
      },
      { target, format, out, env, runtime }
    );
  }
  if (identity) throw new Error(usage);
  const engine = engineVersions().resolveProject(projectDir);
  if (engine.fallback) throw new Error(engine.fallback + '请先在 Wing 里选择可用引擎。');
  const options = {
    projectDir,
    vendorDir: engine.dir,
    engineVersion: engine.version,
    sdkPath: path.join(import.meta.dirname, '../public/runtime/wing-sdk.mjs')
  };
  return action === 'build'
    ? buildMobile(options, { target, format, out, env, runtime })
    : exportMobile(options, { target, action, out, runtime, env });
}
