// SPDX-License-Identifier: Apache-2.0
// This is a build input only. Do not import or execute game modules to find shaders.
import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {canonicalTextBytes, fingerprintFile} from '../../tools/lib/file-identity.mjs';
import {createComposableMetalRegistry} from '../project/world3d-glsl-hooks.mjs';
import {validateMetalStage} from '../project/world3d-metal-source.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const tags = ['FRAGMENT', 'NORMAL', 'VERTEX'];
function insert(world, slot, text) {
  const parts = world.split('/* EGRET_METAL_' + slot + '_SOURCE */');
  if (parts.length !== 2) throw Error('Missing or ambiguous Metal template slot ' + slot);
  return parts[0] + text + parts[1];
}

// Match the exact bytes assembled by MetalWorld, including the per-stage terminator.
// Only the hash of the complete source selects a specialized library, never a local program id.
export function metalSources(quad, world, plan = {}) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)
      || Object.keys(plan).some(key => !['materials', 'post'].includes(key))) {
    throw Error('Invalid nativeMetal plan');
  }
  const sources = new Map([['Quad', quad], ['World', world]]);
  function add(source) { sources.set('Egret-' + digest(source), source); }
  for (const feature of ['WATER', 'THIN_TRANSMISSION']) add('#define EGRET_METAL_' + feature + ' 1\n' + world);
  if (plan.materials !== undefined) {
    // Reuse runtime admission, including stage signatures, total bytes and variant budgets.
    createComposableMetalRegistry(plan.materials);
    for (const {shader} of plan.materials) {
      let prefix = '', text = '';
      for (const [index, stage] of [shader.msl, shader.mslNormal, shader.mslVertex].entries()) {
        if (stage === undefined) continue;
        prefix += '#define EGRET_METAL_' + tags[index] + '_HOOK 1\n';
        text += stage + '\n';
      }
      add(prefix + insert(world, 'MATERIAL', text));
    }
  }
  if (plan.post !== undefined) {
    const post = validateMetalStage(plan.post, 'customPost');
    add('#define EGRET_METAL_POST_HOOK 1\n' + insert(world, 'POST', post));
  }
  return sources;
}

export function compileLibraries(sdk, scene, output) {
  const minimum = {macosx:'-mmacosx-version-min=13.0', iphoneos:'-mios-version-min=16.4', iphonesimulator:'-mios-simulator-version-min=16.4'};
  if (!Object.hasOwn(minimum, sdk)) throw Error('Unknown Metal target');
  const owner = realpathSync(scene);
  function read(name) {
    const id = fingerprintFile(owner, name);
    const text = readFileSync(path.join(owner, name), 'utf8');
    if (digest(text) !== id.sha256) throw Error('Metal input changed or is not UTF-8: ' + name);
    return text;
  }
  const plan = existsSync(path.join(owner, 'metal-plan.json')) ? JSON.parse(read('metal-plan.json')) : {};
  const sources = metalSources(read('Quad.metal.txt'), read('World.metal.txt'), plan);
  mkdirSync(output, {recursive:true});
  const dir = mkdtempSync(path.join(realpathSync(output), 'metal-'));
  const hashes = {};
  try {
    const args = ['--sdk', sdk];
    if (spawnSync('xcrun', [...args, 'metal', '--version'], {stdio:'ignore'}).status !== 0) {
      // The Metal component is optional in Xcode. A compile/link error on an installed toolchain is fatal.
      console.error('Metal compiler unavailable. Using bundled source at runtime.');
    } else {
      const input = path.join(dir, 'source.metal'), air = path.join(dir, 'source.air');
      for (const [name, text] of sources) {
        const file = name + '.metallib';
        writeFileSync(input, text, {flag:'wx'});
        const run = options => execFileSync('xcrun', [...args, ...options], {stdio:['ignore','ignore','inherit']});
        run(['metal', '-c', minimum[sdk], input, '-o', air]);
        run(['metallib', air, '-o', path.join(dir, file)]);
        hashes[file] = fingerprintFile(dir, file).sha256;
        rmSync(input);
        rmSync(air);
      }
    }
    writeFileSync(path.join(output, 'metal.json'), canonicalTextBytes(JSON.stringify({sdk, hashes})));
    return dir;
  } catch (error) {
    rmSync(dir, {recursive:true, force:true});
    throw error;
  }
}

if (import.meta.main) console.log(compileLibraries(...process.argv.slice(2)));
