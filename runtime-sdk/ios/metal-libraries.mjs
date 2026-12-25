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

/**
 * The source of a custom 2D shader, byte for byte as MetalShaders2D.m makes it. `description` is what a scene registers
 * with its player: see `project/portable-shaders.mjs`.
 */
export function shaderSource2D(template, description) {
  const {drawing, alpha, appliesTint, usesLocal, textures = [], fragment, vertex} = description ?? {};
  if (!['direct', 'offscreen'].includes(drawing) || !['straight', 'premultiplied'].includes(alpha) || typeof fragment !== 'string'
      || (vertex !== undefined && (typeof vertex !== 'string' || usesLocal !== true)) || !Array.isArray(textures) || textures.length > 4
      || Buffer.byteLength(JSON.stringify(description)) > 256*1024) {
    throw Error('Invalid custom 2D shader in the nativeMetal plan');
  }
  const parts = template.split('/* EGRET_SHADER_2D_FUNCTIONS */');
  if (parts.length !== 2) throw Error('Missing or ambiguous Metal template slot for custom 2D shaders');
  const bits = (key, value) => textures.reduce((all, texture, i) => all | (texture?.[key] === value ? 1 << i : 0), 0);
  const defines = {HEAD:usesLocal === true ? '2u' : '0u', PREMULTIPLIED:+(alpha === 'premultiplied'), TINTS:+(appliesTint === true),
    MOVES:+(vertex !== undefined), FILTERS:+(drawing === 'offscreen'), DATA:bits('kind', 'data') + 'u', REPEAT:bits('wrap', 'repeat') + 'u',
    SMOOTH:bits('filter', 'linear') + 'u'};
  return Object.entries(defines).map(([key, value]) => `#define S2D_${key} ${value}\n`).join('') + parts[0] + fragment + '\n'
    + (vertex ?? '') + '\n' + parts[1];
}

// Match the exact bytes assembled by MetalWorld, including the per-stage terminator.
// Only the hash of the complete source selects a specialized library, never a local program id.
export function metalSources(quad, world, plan = {}, shader2d = '') {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)
      || Object.keys(plan).some(key => !['materials', 'post', 'shaders2D'].includes(key))) {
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
  if (plan.shaders2D !== undefined) {
    if (!Array.isArray(plan.shaders2D) || plan.shaders2D.length > 512) throw Error('Invalid custom 2D shaders in the nativeMetal plan');
    for (const description of plan.shaders2D) add(shaderSource2D(shader2d, description));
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
  const sources = metalSources(read('Quad.metal.txt'), read('World.metal.txt'), plan, plan.shaders2D === undefined ? '' : read('Shader2D.metal.txt'));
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
