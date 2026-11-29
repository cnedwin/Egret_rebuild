// SPDX-License-Identifier: Apache-2.0
import { copyFile, lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { preparePortableGlb } from '../../project/prepare-portable-glb.mjs';

// Real positions, normals, UVs and indices occupy the large file. No padding
// or unrelated image is added merely to cross the whole-read limit.
export function makeGateGlb() {
  const steps = 96, side = steps + 1, count = side * side;
  const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2), indices = new Uint16Array(steps * steps * 6);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const i = y * side + x, u = x / steps, v = y / steps;
      positions.set([2*u-1, 2*v-1, 0], i*3);
      normals[i*3+2] = 1;
      uv.set([u,1-v], i*2);
      if (x < steps && y < steps) {
        indices.set([i, i+1, i+side+1, i, i+side+1, i+side], (y*steps+x)*6);
      }
    }
  }
  const png = new PNG({ width: 8, height: 8 });
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++)
    png.data.set(x >= 4 && y < 3 ? [24,220,45,255] : [232,40,24,255], (y*8+x)*4);
  const parts = [positions,normals,uv,indices].map(array => Buffer.from(array.buffer));
  parts.push(PNG.sync.write(png));
  let binaryBytes = 0;
  const views = parts.map(part => {
    const start = binaryBytes;
    binaryBytes += part.length;
    return { buffer: 0, byteOffset: start, byteLength: part.length };
  });
  const doc = {
    asset: { version: '2.0', generator: 'Egret portable model gate' }, scene: 0,
    scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], buffers: [{ byteLength: binaryBytes }],
    bufferViews: views, accessors: ['VEC3','VEC3','VEC2','SCALAR'].map((type,i) => ({
      bufferView: i, componentType: i < 3 ? 5126 : 5123, count: i < 3 ? count : indices.length, type,
      ...(i === 0 ? { min: [-1,-1,0], max: [1,1,0] } : {})
    })),
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 } }],
    textures: [{ source: 0 }], images: [{ mimeType: 'image/png', bufferView: 4 }]
  };
  const json = Buffer.from(JSON.stringify(doc)), jsonBytes = Math.ceil(json.length/4)*4;
  const dataBytes = Math.ceil(binaryBytes/4)*4, start = 28 + jsonBytes;
  const result = Buffer.alloc(start + dataBytes);
  result.write('glTF'); result.writeUInt32LE(2,4); result.writeUInt32LE(result.length,8);
  result.writeUInt32LE(jsonBytes,12); result.write('JSON',16); result.fill(32,20,20+jsonBytes);
  result.set(json,20); result.writeUInt32LE(dataBytes,20+jsonBytes); result.write('BIN\0',24+jsonBytes);
  parts.forEach((part,i) => result.set(part,start+views[i].byteOffset));
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (!process.argv[2]) throw new Error('Usage: prepare.mjs <new-project-directory>');
  const target = path.resolve(process.argv[2]), parent = path.dirname(target);
  try { await lstat(target); throw new Error('Output must be a new directory'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await mkdir(parent, { recursive: true });
  const stage = await mkdtemp(path.join(parent, '.egret-model-'));
  try {
    for (const file of ['gate-view.mjs','main.mjs','index.html'])
      await copyFile(new URL('../portable-world3d/' + file, import.meta.url), path.join(stage,file));
    await copyFile(new URL('./game.mjs',import.meta.url), path.join(stage,'game.mjs'));
    const bytes = preparePortableGlb(makeGateGlb());
    await writeFile(path.join(stage,'gate.egret-model'),bytes);
    const manifest = { name: 'Streamed World3D Gate', width: 160, height: 120, entry: 'index.html',
      script: 'main.mjs', portableEntry: 'game.mjs', pages: [], assets: ['gate.egret-model'] };
    await writeFile(path.join(stage,'project.json'),JSON.stringify(manifest,null,2)+'\n');
    await rename(stage,target);
    console.log('Prepared gate.egret-model:',bytes.length,'bytes');
  } finally { await rm(stage,{ recursive: true, force: true }); }
}
