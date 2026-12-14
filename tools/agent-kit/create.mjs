#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './egret-guide.mjs';
import { installGuide } from './install.mjs';

const usage = 'Usage: create-egret <empty-or-new-directory> [--3d]';
const args = process.argv.slice(2);
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'engine-version.json'), 'utf8')).version;

function create(directory, world) {
  const target = path.resolve(directory);
  const exists = fs.lstatSync(target, { throwIfNoEntry: false });
  if (exists && (!exists.isDirectory() || fs.readdirSync(target).length))
    throw new Error('Choose an empty directory. In an existing game use egret-guide init.');
  const source = path.join(ROOT, 'starter');
  const manifest = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
  manifest.dependencies = { '@egret/engine': version };
  manifest.scripts.guide = 'node .egret/tools/guide-cli.mjs';
  if (!exists) fs.mkdirSync(target);
  const added = [];
  try {
    for (const name of ['index.html', 'main.mjs', 'package.json']) {
      const contents =
        name === 'package.json'
          ? JSON.stringify(manifest, null, 2) + '\n'
          : fs.readFileSync(path.join(source, world ? '3d' : '2d', name));
      const file = path.join(target, name);
      fs.writeFileSync(file, contents, { flag: 'wx' });
      added.push(file);
    }
    installGuide(target);
  } catch (error) {
    for (const file of added) fs.unlinkSync(file);
    if (!exists && !fs.readdirSync(target).length) fs.rmdirSync(target);
    throw error;
  }
  console.log('Created a ' + (world ? '3D' : '2D') + ' game in ' + target);
  console.log(
    'In that directory run npm install, then npm start. Use the arrow keys to move. Choose Play again at the end.'
  );
}

try {
  if (args.length === 1 && args[0] === '--version') console.log(version);
  else if (args.length === 1 && ['-h', '--help'].includes(args[0])) console.log(usage);
  else if (!args[0]?.trim() || args[0].startsWith('-') || args.length > 2 || (args.length === 2 && args[1] !== '--3d'))
    throw new Error(usage);
  else create(args[0], args[1] === '--3d');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
