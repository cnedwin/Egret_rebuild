// SPDX-License-Identifier: Apache-2.0
// Bundle the unified Egret Migrate CLI, AI agent skill and classic runtime compatibility bridges.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { MIGRATE_VERSION } from './compat/versions.mjs';
import { basisFiles } from './ktx2.mjs';
import { bonesPlayerFiles } from './bones7.mjs';
import { browserAdapterFiles } from './browser-adapter-files.mjs';
import { hash, json } from './inspect.mjs';
import { rendererFiles } from './port.mjs';
import { ownerRelativePath, samePhysicalPath } from '../lib/file-identity.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = fileURLToPath(new URL('../../', import.meta.url));

export { MIGRATE_VERSION };

export async function packMigrate(options) {
  const out = path.resolve(options.out);
  const version = options.version ?? MIGRATE_VERSION;
  const scope = options.scope ?? 'npm';
  if (scope !== 'npm' && scope !== 'github') throw new Error('Expected scope npm or github');
  const engineTools = [
    ...new Set([
      'bin.mjs',
      'browser-adapter-files.mjs',
      ...browserAdapterFiles(),
      'lobby-session.mjs',
      'table-session.mjs',
      'compat/android.mjs',
      'compat/coverage.mjs',
      'compat/transport-android.mjs',
      'compat/transport.md',
      'compat/transport.zh-CN.md',
      'compat/protocol.d.mts',
      'compat/coverage.d.mts',
      'compat/theme-factories.d.mts',
      'compat/android.d.mts',
      'compat/scene.d.mts',
      'compat/README.md',
      'compat/README.zh-CN.md',
      'README.md',
      'README.zh-CN.md',
      'PORT.md',
      'PORT.zh-CN.md',
      'DIAGNOSTICS.md',
      'DIAGNOSTICS.zh-CN.md',
      'REWRITE.md',
      'REWRITE.zh-CN.md',
      'AUTO.md',
      'AUTO.zh-CN.md',
      'COCOS.md',
      'COCOS.zh-CN.md'
    ])
  ];
  fs.mkdirSync(out);
  const temporary = fs.realpathSync(os.tmpdir());
  const stage = fs.mkdtempSync(path.join(temporary, 'egret-migrate-pack-'));
  try {
    if (options.legacy) {
      const manifest = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));
      for (const name of ['package.json', ...manifest.files]) {
        const from = name === 'LICENSE' || name === 'NOTICE' ? root : here;
        fs.cpSync(path.join(from, name), path.join(stage, name), { recursive: true, errorOnExist: true });
      }
    } else {
      const resolvedEsbuild = path.resolve(options.esbuild);
      const esbuildEntry = fs.statSync(resolvedEsbuild).isDirectory()
        ? createRequire(path.join(resolvedEsbuild, 'package.json')).resolve('.')
        : resolvedEsbuild;
      const esbuild = await import(pathToFileURL(esbuildEntry).href);
      // Bundle the admitted Node implementation; the browser bridge stays an independently copied ESM file.
      await esbuild.build({
        entryPoints: [path.join(here, 'cli.mjs')],
        outfile: path.join(stage, 'cli.mjs'),
        platform: 'node',
        target: 'node26',
        format: 'esm',
        mainFields: ['module', 'main'],
        bundle: true,
        legalComments: 'inline',
        banner: {
          js: 'import { createRequire as createBundleRequire } from "node:module"; const require = createBundleRequire(import.meta.url);'
        }
      });
      fs.mkdirSync(path.join(stage, 'compat'));
      const readmeRoot = options.readmeDir ? path.resolve(options.readmeDir) : here;
      for (const name of engineTools) {
        const sourceBase = name === 'README.md' || name === 'README.zh-CN.md' ? readmeRoot : here;
        fs.copyFileSync(path.join(sourceBase, name), path.join(stage, name));
      }
      const renderer = await rendererFiles(esbuild.build ? esbuild : esbuild.default);
      for (const { key, bytes } of [...bonesPlayerFiles(), ...basisFiles(), ...renderer]) {
        const file = path.join(stage, key);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, bytes);
      }
      fs.mkdirSync(path.join(stage, 'skill'));
      for (const name of fs.readdirSync(path.join(here, 'skill')).filter(one => one.endsWith('.md')))
        fs.copyFileSync(path.join(here, 'skill', name), path.join(stage, 'skill', name));
      // What `rewrite` puts into the project it begins.
      const templates = ['template', 'template-actors', 'template-friends', 'template-cocos', 'template-maps'];
      for (const name of [...templates, 'kit', 'kit-cocos'])
        fs.cpSync(path.join(here, 'rewrite', name), path.join(stage, 'rewrite', name), { recursive: true });
      // What the scripts of a Cocos project are read against.
      fs.mkdirSync(path.join(stage, 'origins/cocos3'), { recursive: true });
      fs.copyFileSync(path.join(here, 'origins/cocos3/cc.d.ts'), path.join(stage, 'origins/cocos3/cc.d.ts'));
      // The process in which steps run that nobody has read, and the page of a migration.
      fs.copyFileSync(path.join(here, 'rewrite/steps-child.mjs'), path.join(stage, 'rewrite/steps-child.mjs'));
      fs.cpSync(path.join(here, 'auto/page'), path.join(stage, 'auto/page'), { recursive: true });
      fs.copyFileSync(path.join(here, 'auto/words.mjs'), path.join(stage, 'auto/words.mjs'));
      fs.copyFileSync(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE'));
      fs.copyFileSync(path.join(root, 'NOTICE'), path.join(stage, 'NOTICE'));
      fs.copyFileSync(path.join(root, 'third-party/pngjs-7.0.0.LICENSE'), path.join(stage, 'pngjs.LICENSE'));
      const projectPackage = fileURLToPath(import.meta.resolve('@egret/project'));
      const parser = createRequire(projectPackage).resolve('jsonc-parser/package.json');
      fs.copyFileSync(path.join(path.dirname(parser), 'LICENSE.md'), path.join(stage, 'jsonc-parser.LICENSE.md'));
      const transitive = ['pngjs.LICENSE', 'jsonc-parser.LICENSE.md'];
      const packageManifest = {
        name: scope === 'github' ? '@cnedwin/egret-migrate' : '@egret/migrate',
        version,
        description:
          'CLI, AI coding-agent skill and runtime compatibility bridges for bringing Egret 5 and Cocos Creator 3.8 games to Egret 7',
        license: 'Apache-2.0',
        repository: { type: 'git', url: 'git+https://github.com/cnedwin/Egret_rebuild.git' },
        homepage: 'https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v' + version,
        type: 'module',
        bin: { 'egret-migrate': './bin.mjs' },
        exports: {
          '.': './cli.mjs',
          './cli': './cli.mjs',
          './web': './legacy-web.mjs',
          './protocol': { types: './compat/protocol.d.mts', import: './compat/protocol.mjs' },
          './coverage': { types: './compat/coverage.d.mts', import: './compat/coverage.mjs' },
          './theme-factories': { types: './compat/theme-factories.d.mts', import: './compat/theme-factories.mjs' },
          './android': { types: './compat/android.d.mts', import: './compat/android.mjs' },
          './scene': { types: './compat/scene.d.mts', import: './compat/scene.mjs' },
          './skill': './skill/SKILL.md',
          './skill/zh-CN': './skill/SKILL.zh-CN.md',
          './skill/rewrite': './skill/rewrite.md',
          './skill/rewrite/zh-CN': './skill/rewrite.zh-CN.md',
          './skill/rewrite-cocos': './skill/rewrite-cocos.md',
          './skill/rewrite-cocos/zh-CN': './skill/rewrite-cocos.zh-CN.md',
          './package.json': './package.json'
        },
        engines: { node: '>=26.0.0' },
        files: [
          'cli.mjs',
          ...engineTools,
          'bones7',
          'basis',
          'classic',
          'rewrite',
          'auto',
          'origins',
          'skill',
          'LICENSE',
          'NOTICE',
          ...transitive
        ]
      };
      if (scope === 'github') {
        packageManifest.publishConfig = { registry: 'https://npm.pkg.github.com' };
      }
      fs.writeFileSync(path.join(stage, 'package.json'), json(packageManifest));
    }
    const result = options.npm
      ? spawnSync(
          process.execPath,
          [path.resolve(options.npm), 'pack', '--ignore-scripts', '--json', '--pack-destination', out],
          { cwd: stage, encoding: 'utf8', windowsHide: true, maxBuffer: 4 * 1024 * 1024 }
        )
      : process.platform === 'win32'
        ? spawnSync('cmd.exe', ['/d', '/c', 'npm pack --ignore-scripts --json'], {
            cwd: stage,
            encoding: 'utf8',
            windowsHide: true,
            maxBuffer: 4 * 1024 * 1024
          })
        : spawnSync('npm', ['pack', '--ignore-scripts', '--json'], {
            cwd: stage,
            encoding: 'utf8',
            windowsHide: true,
            maxBuffer: 4 * 1024 * 1024
          });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('npm pack failed: ' + result.stderr.trim());
    const [receipt] = JSON.parse(result.stdout);
    const filename = path.join(out, receipt.filename);
    if (!options.npm) fs.copyFileSync(path.join(stage, receipt.filename), filename);
    const report = { ...receipt, sha256: hash(fs.readFileSync(filename)) };
    if (!options.skipReportFile) fs.writeFileSync(path.join(out, 'report.json'), json(report));
    return report;
  } finally {
    // Only remove the fresh staging directory created by this invocation.
    if (
      samePhysicalPath(fs.realpathSync(stage), stage) &&
      ownerRelativePath(temporary, stage).startsWith('egret-migrate-pack-')
    )
      fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && samePhysicalPath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const { values } = parseArgs({
    options: {
      esbuild: { type: 'string' },
      legacy: { type: 'boolean' },
      npm: { type: 'string' },
      out: { type: 'string' },
      scope: { type: 'string' },
      version: { type: 'string' }
    }
  });
  if ((!values.legacy && !values.esbuild) || !values.npm || !values.out)
    throw new Error(
      'Usage: node tools/egret-migrate/pack.mjs [--legacy | --esbuild <module>] [--scope npm|github] [--version <semver>] --npm <npm-cli.js> --out <new folder>'
    );
  const report = await packMigrate(values);
  console.log(json(report));
}
