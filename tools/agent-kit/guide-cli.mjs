#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { inspectProject, ROOT, run } from './egret-guide.mjs';
import { installGuide } from './install.mjs';

const args = process.argv.slice(2);
const header = JSON.parse(fs.readFileSync(path.join(ROOT, 'engine-version.json'), 'utf8'));
const local = path.basename(ROOT) === '.egret';
const command = local
  ? 'node .egret/tools/guide-cli.mjs'
  : path.basename(ROOT) === 'engine'
    ? 'node node_modules/@egret/engine/tools/guide-cli.mjs'
    : 'egret-guide';

try {
  if (args[0] === 'init') {
    if (local || args.length > 1) throw new Error('Run egret-guide init in the existing project root.');
    installGuide(process.cwd());
  } else if (args.length === 1 && args[0] === '--cases') {
    const { projects } = JSON.parse(fs.readFileSync(path.join(ROOT, 'guide/cases.json'), 'utf8'));
    for (const game of projects) console.log([game.id, game.kind, game.title, game.en].join(' · '));
  } else if (args.length === 1 && args[0] === '--version') {
    console.log(header.version);
  } else {
    const output = args.indexOf('--out');
    if (output >= 0 && args[output + 1] && fs.lstatSync(args[output + 1], { throwIfNoEntry: false }))
      throw new Error('Choose a new file for --out. Existing files are preserved.');
    const query =
      args.length &&
      !args.some(flag =>
        ['--project', '--help', '-h', '--list', '--case', '--phase', '--genre', '--full', '--out'].includes(flag)
      );
    // Attach detected game versions to ordinary searches. Catalog and export modes have no project argument.
    const result = run(query ? ['--project', '.', ...args] : args, undefined, { command });
    if (!args.length || args.includes('--help') || args.includes('-h')) {
      if (!local) console.log(command + ' init   Add local guidance without replacing project files.');
      console.log(command + ' --cases   List the game catalog. Use --case <id> for the source links.');
      console.log(command + ' --version   Show the reference version.');
    }
    if (query && result.code === 0) {
      const project = inspectProject('.');
      if (project.engine !== header.version)
        console.error('Guide ' + header.version + ' / ' + project.summary + '. Verify the installed API before use.');
    }
    const text = args.includes('--list') ? result.text.replaceAll('node tools/egret-guide.mjs', command) : result.text;
    process.stdout.write(text);
    process.exitCode = result.code;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
