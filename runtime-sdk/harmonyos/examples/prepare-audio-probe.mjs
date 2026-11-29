// SPDX-License-Identifier: Apache-2.0
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

if (!process.argv[2]) throw Error('Supply a new audio probe project directory.');
const project = path.resolve(process.argv[2]);
await mkdir(project);
await copyFile(new URL('audio-probe.mjs', import.meta.url), path.join(project,'game.mjs'));
await writeFile(path.join(project,'project.json'),JSON.stringify({name:'Harmony Audio Probe',width:320,height:192,portableEntry:'game.mjs',assets:['cues.wav']},null,2)+'\n');
// Original PCM cue bank: one selected sample range, surrounded by silence;
// oversized rawfile tests the exact same 64 KiB asset sharding as games.
const frames=120000;
const wav=Buffer.alloc(44+frames*2);
wav.write('RIFF'); wav.writeUInt32LE(wav.length-8,4); wav.write('WAVEfmt ',8);
wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
wav.writeUInt32LE(48000,24); wav.writeUInt32LE(96000,28); wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34);
wav.write('data',36); wav.writeUInt32LE(frames*2,40);
for(let i=4800;i<24000;i++) wav.writeInt16LE((i%120)<60?8000:-8000,44+i*2);
await writeFile(path.join(project,'cues.wav'), wav);
