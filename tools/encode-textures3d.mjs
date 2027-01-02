// SPDX-License-Identifier: Apache-2.0
// Encodes pictures for World3D on desktop graphics cards, as KTX2 files with every smaller level, the smallest first:
//
//   node tools/encode-textures3d.mjs <picture>... --format bc5|bc7|bc6h [--out <file or folder>]
//        [--linear] [--flip-y] [--invert-normal-y] [--cube <edge>] [--effort 0..2] [--check]
//
// --format bc5              normal maps, from PNG: 16 bytes for 16 texels, a quarter of RGBA8. Blue is not stored.
// --format bc7              colours, from PNG, in sRGB; --linear for roughness, occlusion and other data.
// --format bc6h             light above 1, from Radiance .hdr. --cube turns a panorama into a cube map.
// --flip-y                  stores the bottom row first. Files for loadTexture3D and loadStreamedTexture3D on the engine's own
//                           shapes need it, because loadTexture3D turns a PNG over and cannot turn blocks over.
//                           Files for a glTF model do not.
// --alpha-cutoff <0..1>     preserve BC7 cutout coverage before encoding; match the material's positive threshold.
// --orm                     linear BC7 occlusion / roughness / metallic, with width-aware roughness mips.
// --invert-normal-y         turns the green of a normal map round.
// --effort                  how long Basis Universal searches for bc7 and bc6h; 1 when left out.
// --check                   also reads the file back and prints how far it is from the picture.
//
// Sides that are powers of two stream best. The output goes beside the picture as <name>.ktx2 when --out is left out.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { decodeBlockTexture3D, parseKtx2Desktop3D, parseRgbe3D } from '@egret/engine/world3d';
import {
  colorChain,
  encodeColorMap,
  encodeLightCube,
  encodeLightMap,
  encodeNormalMap,
  flipRows,
  fromHalf,
  maskCoverage,
  normalsOf
} from './lib/textures3d.mjs';

const EDGE = 8192;
export function readArguments(argv) {
  const inputs = [],
    options = { format: undefined, out: undefined, linear: false, flip: false, invert: false, effort: 1, check: false };
  const value = (name, i) => {
    if (argv[i] === undefined || argv[i].startsWith('--')) throw new TypeError(name + ' needs a value');
    return argv[i];
  };
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i];
    if (name === '--format') options.format = value(name, ++i);
    else if (name === '--out') options.out = value(name, ++i);
    else if (name === '--cube') options.cube = Number(value(name, ++i));
    else if (name === '--effort') options.effort = Number(value(name, ++i));
    else if (name === '--alpha-cutoff') options.alphaCutoff = Number(value(name, ++i));
    else if (name === '--orm') options.orm = options.linear = true;
    else if (name === '--linear') options.linear = true;
    else if (name === '--flip-y') options.flip = true;
    else if (name === '--invert-normal-y') options.invert = true;
    else if (name === '--check') options.check = true;
    else if (name.startsWith('--')) throw new TypeError('Unknown option ' + name);
    else inputs.push(name);
  }
  if (inputs.length === 0) throw new TypeError('Name at least one picture');
  if (!['bc5', 'bc7', 'bc6h'].includes(options.format)) throw new TypeError('--format is bc5, bc7 or bc6h');
  if (![0, 1, 2].includes(options.effort)) throw new TypeError('--effort is 0, 1 or 2');
  if (options.cube !== undefined && options.format !== 'bc6h') throw new TypeError('--cube goes with --format bc6h');
  if (options.cube !== undefined && !(options.cube >= 4 && options.cube <= 2048 && options.cube % 4 === 0))
    throw new TypeError('--cube is a multiple of 4 up to 2048');
  if (options.cube !== undefined && options.flip) throw new TypeError('--flip-y does not go with --cube');
  if (options.linear && options.format !== 'bc7') throw new TypeError('--linear goes with --format bc7');
  if (options.invert && options.format !== 'bc5') throw new TypeError('--invert-normal-y goes with --format bc5');
  if (
    options.alphaCutoff !== undefined &&
    (options.format !== 'bc7' || options.orm || !(options.alphaCutoff > 0 && options.alphaCutoff <= 1))
  )
    throw new TypeError('--alpha-cutoff needs a BC7 colour mask, a threshold in (0, 1] and no --orm');
  return { inputs, options };
}

function checkSize(file, width, height) {
  if (width > EDGE || height > EDGE)
    throw new Error(file + ': ' + width + ' x ' + height + ' passes ' + EDGE + ' on a side');
  if (width % 4 || height % 4) throw new Error(file + ': sides must be multiples of 4, not ' + width + ' x ' + height);
}

/** The KTX2 bytes of one picture, and what to say of them. */
export async function encodePicture(file, bytes, options) {
  const { format, effort } = options;
  if (format === 'bc6h') {
    if (bytes[0] !== 0x23) throw new Error(file + ': --format bc6h reads Radiance .hdr files');
    const { width, height, data } = parseRgbe3D(bytes);
    if (options.cube !== undefined)
      return { ktx2: await encodeLightCube(data, width, height, options.cube, { effort }) };
    checkSize(file, width, height);
    const light = options.flip ? flipRows(data, width, height, 3) : data,
      ktx2 = await encodeLightMap(light, width, height, { effort });
    return { ktx2, report: options.check ? await lightReport(light, ktx2) : undefined };
  }
  if (bytes[0] !== 0x89) throw new Error(file + ': --format ' + format + ' reads PNG files');
  const { width, height, data } = PNG.sync.read(bytes);
  checkSize(file, width, height);
  const pixels = options.flip ? flipRows(data, width, height, 4) : data;
  if (format === 'bc5') {
    const ktx2 = encodeNormalMap(pixels, width, height, { invertY: options.invert });
    return { ktx2, report: options.check ? await normalReport(pixels, options.invert, ktx2) : undefined };
  }
  const profile = { srgb: !options.linear, effort, alphaCutoff: options.alphaCutoff, orm: options.orm };
  const ktx2 = await encodeColorMap(pixels, width, height, profile);
  if (!options.check) return { ktx2, report: undefined };
  const chain = colorChain(pixels, width, height, profile.srgb, profile);
  let report = chain.length + ' levels; bc7 is not read back here';
  if (profile.alphaCutoff !== undefined)
    report += '; pre-encode coverage ' + chain.map(l => maskCoverage(l.data, profile.alphaCutoff).toFixed(4)).join('/');
  if (profile.orm) report += '; linear R occlusion, G RMS roughness, B metallic';
  return { ktx2, report };
}

/** Degrees between the directions of a normal map and those its BC5 file gives back. */
export async function normalError(pixels, invertY, ktx2) {
  const { width, height, data } = decodeBlockTexture3D((await parseKtx2Desktop3D(ktx2)).source),
    before = normalsOf(pixels, width, height, invertY).data,
    after = normalsOf(data, width, height).data;
  let sum = 0,
    largest = 0;
  for (let i = 0; i < before.length; i += 3) {
    const chord = Math.hypot(before[i] - after[i], before[i + 1] - after[i + 1], before[i + 2] - after[i + 2]),
      angle = (2 * Math.asin(Math.min(1, chord / 2)) * 180) / Math.PI;
    sum += angle;
    largest = Math.max(largest, angle);
  }
  return { mean: sum / (before.length / 3), largest };
}
async function normalReport(pixels, invertY, ktx2) {
  const { mean, largest } = await normalError(pixels, invertY, ktx2);
  return 'directions are off by ' + mean.toFixed(2) + ' degrees on average, ' + largest.toFixed(1) + ' at most';
}
/** The mean difference of a light map from its BC6H file, as a share of the mean light. */
export async function lightError(light, ktx2) {
  const { data } = decodeBlockTexture3D((await parseKtx2Desktop3D(ktx2)).source);
  let off = 0,
    all = 0;
  for (let i = 0; i < light.length / 3; i++)
    for (let c = 0; c < 3; c++) {
      off += Math.abs(fromHalf(data[i * 4 + c]) - light[i * 3 + c]);
      all += light[i * 3 + c];
    }
  return all > 0 ? off / all : off;
}
async function lightReport(light, ktx2) {
  return 'light is off by ' + ((await lightError(light, ktx2)) * 100).toFixed(2) + '% on average';
}

async function main(argv) {
  const { inputs, options } = readArguments(argv),
    folder =
      options.out !== undefined &&
      (inputs.length > 1 || (fs.existsSync(options.out) && fs.statSync(options.out).isDirectory()));
  if (folder) fs.mkdirSync(options.out, { recursive: true });
  for (const input of inputs) {
    const own = path.basename(input, path.extname(input)) + '.ktx2',
      output =
        options.out === undefined
          ? path.join(path.dirname(input), own)
          : folder
            ? path.join(options.out, own)
            : options.out,
      started = performance.now(),
      { ktx2, report } = await encodePicture(input, fs.readFileSync(input), options);
    fs.writeFileSync(output, ktx2);
    console.log(
      output +
        ': ' +
        options.format +
        ', ' +
        ktx2.byteLength +
        ' bytes, ' +
        ((performance.now() - started) / 1000).toFixed(1) +
        ' s' +
        (report ? '; ' + report : '')
    );
  }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
