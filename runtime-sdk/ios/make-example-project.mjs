// SPDX-License-Identifier: Apache-2.0
// Generate a complete small project without committing a large binary fixture.
import {copyFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {referenceFiles} from './packaged-assets.mjs';
const out=process.argv[2];
if (!out) throw Error('Supply a fresh output project directory');
await mkdir(out);
await mkdir(path.join(out,'game'));
await copyFile(new URL('./examples/packaged-assets.mjs',import.meta.url),path.join(out,'game/main.mjs'));
await copyFile(new URL('./asset-example.mjs',import.meta.url),path.join(out,'asset-example.mjs'));
const files=referenceFiles();
for(const [name,data] of files) await writeFile(path.join(out,name),data);
await writeFile(path.join(out,'project.json'),JSON.stringify({script:'game/main.mjs',assets:files.map(([name])=>name)},null,2)+'\n');
