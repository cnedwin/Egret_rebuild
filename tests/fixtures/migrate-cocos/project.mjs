// SPDX-License-Identifier: Apache-2.0
// Whole projects of Cocos Creator 3.8 and what `egret-migrate rewrite` makes of them, for the tests of that: the files of a
// game go into a folder, are studied without a browser and begin a project of Egret 7, which a compiler can look at.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TARGET_ENGINE_VERSION } from '../../../tools/egret-migrate/compat/versions.mjs';
import { beginRewrite } from '../../../tools/egret-migrate/rewrite/project.mjs';
import { studyProject } from '../../../tools/egret-migrate/rewrite/study.mjs';
import {
  SINGLE_FILE_ENTRIES,
  SINGLE_FILE_ENTRIES_3D,
  STUDIO_ENTRIES,
  workspaceModules
} from '../../../tools/pack-single-file.mjs';

const compiler = process.env.EGRET_MIGRATE_TYPESCRIPT,
  root = fileURLToPath(new URL('../../..', import.meta.url));
export const compiles = { skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' },
  knowsTheEngine = {
    skip:
      compiles.skip ||
      (!fs.existsSync(path.join(root, 'packages/engine/dist/web/skin.d.ts')) &&
        'Build the engine with its skin interface to check the types.')
  };

const folders = [];
after(() => folders.forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));
/** Writes files into a folder of their own, which goes away with the tests. */
export function folder(files = {}) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-rewrite-'));
  folders.push(dir);
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      typeof content === 'string' || content instanceof Uint8Array ? content : JSON.stringify(content)
    );
  }
  return dir;
}

/**
 * Studies a game without a browser, and begins the project that is made of it. `names` are those by which steps would have
 * looked for things if it had been played.
 */
export async function beginGame(files, options = {}, names) {
  const source = folder(files),
    dir = folder(),
    [study, out] = ['study', files['package.json'].name].map(name => path.join(dir, name));
  await studyProject({ source, out: study, typescript: compiler });
  if (names) {
    const file = path.join(study, 'ledger.json'),
      ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ ...ledger, play: { ...ledger.play, names } }));
  }
  const report = await beginRewrite({ source, study, out, typescript: compiler, engineVersion: TARGET_ENGINE_VERSION, ...options }),
    read = name => fs.readFileSync(path.join(out, name), 'utf8');
  return { out, report, read, json: name => JSON.parse(read(name)) };
}

/** What a compiler that knows the engine says of a new project: nothing, or its complaints. */
export function complaintsOf(out, settings = {}) {
  // Wing puts the declarations of the engine and of itself into a project. Here they are those of this repository.
  const types = folder({
      'egret2d.d.ts': [...SINGLE_FILE_ENTRIES, ...STUDIO_ENTRIES].map(one => `export * from '${one}';\n`).join(''),
      'egret3d.d.ts': SINGLE_FILE_ENTRIES_3D.map(one => `export * from '${one}';\n`).join('')
    }),
    paths = {
      ...Object.fromEntries(
        [...workspaceModules(root)].map(([name, file]) => [name, [file.replace(/\.js$/, '.d.ts')]])
      ),
      ...{ '@egret/2d': [path.join(types, 'egret2d.d.ts')], '@egret/3d': [path.join(types, 'egret3d.d.ts')] },
      '@egret/wing/runtime': [path.join(root, 'Wing/server/project-types/egret7-wing.d.ts')]
    },
    file = path.join(out, 'tsconfig.check.json');
  fs.writeFileSync(
    file,
    JSON.stringify({ extends: './tsconfig.json', compilerOptions: { ...settings, paths }, include: ['src/**/*'] })
  );
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', file, '--pretty', 'false'],
    { cwd: out, encoding: 'utf8' }
  );
  return (stdout + stderr).trim();
}
