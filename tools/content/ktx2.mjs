// SPDX-License-Identifier: Apache-2.0
// KTX2 pages for the content build. Straight sRGB RGBA8 pixels become the bytes a 2D page holds
// (`egret.alpha8-capped-srgb-pma8/1`, the rule the engine's Hosts apply to every page), and those bytes become a KTX2
// file of UASTC 4x4 blocks written by Basis Universal 2.50, the reviewed upstream build kept byte for byte in
// third-party/basis-universal-2.50. The file is read back with the transcoder of the same release to measure what the
// page lost.
//
// The limit of 4096 pixels on a side includes padding to whole blocks. The file keeps the original dimensions. The encoder
// fills the blocks past the right and bottom edges by repeating the edge pixels, and every measure counts the
// picture's own pixels only.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createImageData2D, premultiplyImageData2D } from '@egret/contracts';

const BASIS = fileURLToPath(new URL('../../third-party/basis-universal-2.50/', import.meta.url));
// Basis Universal v2_50 (commit 9bebe16726b3a61c8c213eeee3b7cffb462ef34e), webgl/encoder/build and
// webgl/transcoder/build, as reviewed. A file with other bytes is refused before any of it runs.
const REVIEWED = Object.freeze({
  'basis_encoder.js': 'd225ce1e7012609bcfbe338351c8778d95eb1c19d404314d513b2b2df94a6ffb',
  'basis_encoder.wasm': '48d4e39ccaa1e290a17d00c13b353a728227bb439108d5e6c944fe6ab80552db',
  'basis_transcoder.js': '720dd9bd09c7cada6d87f1b7b70cec713df04da88cd641ac3212559353834dc8',
  'basis_transcoder.wasm': 'a0f65d4a30ecb3269d01ead7d0a3477d2b0208146d083625a90623f473f6c139'
});

/**
 * The encoder of a KTX2 image entry. The entry's settings options record it, and so does its build key: another
 * encoder or setting gives KTX2 entries other keys and leaves every other key as it was. Quality 100 is UASTC without
 * rate-distortion optimisation; effort level 2 and Zstd level 6 are what this release chooses when it is given no
 * effort and no level, as its encoder reports when it runs with debug output.
 */
export const KTX2_ENCODER_OPTIONS = Object.freeze({
  basisUniversalVersion: '2.50',
  encoderWasmSha256: REVIEWED['basis_encoder.wasm'],
  uastcQuality: 100,
  uastcEffortLevel: 2,
  zstdLevel: 6
});

const IDENTIFIER = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
const FILE_LIMIT = 8388608,
  EDGE_LIMIT = 4096,
  PIXEL_LIMIT = 16777216;
// KHR_DF_MODEL_UASTC, KHR_DF_TRANSFER_SRGB, KHR_DF_FLAG_ALPHA_PREMULTIPLIED and the UASTC channels RGB and RGBA.
const UASTC_MODEL = 166,
  SRGB_TRANSFER = 2,
  PREMULTIPLIED = 1,
  RGB = 0,
  RGBA = 3;
const LOW_PSNR = 34,
  TILE = 32,
  TILE_PIXELS = 256;

function failure(code, message, cause) {
  const error = new Error(message, cause === undefined ? undefined : { cause });
  error.code = 'CONTENT_KTX2_' + code;
  return error;
}

// The GPU uploads whole 4 by 4 blocks even for a cropped image.
function exceedsPage(width, height) {
  return width > EDGE_LIMIT || height > EDGE_LIMIT || Math.ceil(width / 4) * Math.ceil(height / 4) * 16 > PIXEL_LIMIT;
}

/** The bytes of the 2D page for straight pixels, by the engine's own rule; the page's size limits apply. */
function pageOf(width, height, pixels) {
  let image;
  try {
    image = createImageData2D({ width, height, pixels });
  } catch (cause) {
    throw failure(
      'INPUT',
      'A KTX2 page needs straight RGBA8 pixels, width x height x 4 bytes in a Uint8Array, within 4096 on a side.',
      cause
    );
  }
  if (exceedsPage(image.width, image.height))
    throw failure('INPUT', 'The KTX2 page exceeds 4096 on a side after padding to whole blocks.');
  return premultiplyImageData2D(image);
}

/** The fields of a KTX2 file that a 2D page depends on, each checked; `premultiplied` is the flag as written. */
function readHeader(bytes) {
  const refuse = reason => {
    throw failure('PROFILE', 'Not a KTX2 file of a 2D page: ' + reason + '.');
  };
  if (!(bytes instanceof Uint8Array)) refuse('its bytes must be a Uint8Array');
  if (bytes.length > FILE_LIMIT) refuse('it is larger than 8 MiB');
  if (bytes.length < 104 || IDENTIFIER.some((value, index) => bytes[index] !== value)) refuse('no KTX 2.0 identifier');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    u32 = at => view.getUint32(at, true);
  // Offsets are 64-bit; a file within 8 MiB has no high words.
  const u64 = at => (u32(at + 4) === 0 ? u32(at) : refuse('an offset past the end of the file'));
  const width = u32(20),
    height = u32(24),
    scheme = u32(44);
  if (u32(12) !== 0 || u32(16) !== 1) refuse('its format is not Basis Universal (vkFormat 0, typeSize 1)');
  if (!width || !height || exceedsPage(width, height)) refuse('its padded size exceeds 4096 on a side');
  if (u32(28) !== 0 || u32(32) !== 0 || u32(36) !== 1) refuse('it is not one 2D image');
  if (u32(40) !== 1) refuse('it has more than one level');
  if (scheme !== 0 && scheme !== 2) refuse('its supercompression is neither none nor Zstd');
  const dfd = u32(48),
    dfdLength = u32(52),
    sections = [
      [dfd, dfdLength],
      [u32(56), u32(60)],
      [u64(64), u64(72)],
      [u64(80), u64(88)]
    ];
  if (sections.some(([offset, length]) => offset + length > bytes.length))
    refuse('a section passes the end of the file');
  if (sections[2][1] !== 0) refuse('it has global data, which UASTC does not use');
  const blocks = Math.ceil(width / 4) * Math.ceil(height / 4),
    stored = sections[3][1],
    uncompressed = u64(96);
  if (uncompressed !== blocks * 16 || !stored || (scheme === 0 && stored !== uncompressed))
    refuse('its level does not hold one UASTC block for each 4 x 4 pixels of the picture');
  // One basic descriptor block: KHR vendor and type, the UASTC model with sRGB transfer, 4 x 4 texel blocks of 16
  // bytes and a first sample whose channel is RGB or RGBA.
  if (dfd < 104 || dfdLength < 44 || u32(dfd) !== dfdLength || u32(dfd + 4) !== 0)
    refuse('no basic data format descriptor');
  const blockSize = u32(dfd + 8) >>> 16,
    channel = bytes[dfd + 31] & 15;
  if (blockSize < 40 || blockSize + 4 > dfdLength) refuse('no basic data format descriptor');
  if (bytes[dfd + 12] !== UASTC_MODEL) refuse('its blocks are not UASTC');
  if (bytes[dfd + 14] !== SRGB_TRANSFER) refuse('its colour is not sRGB');
  if (bytes[dfd + 16] !== 3 || bytes[dfd + 17] !== 3 || bytes[dfd + 18] !== 0 || bytes[dfd + 19] !== 0)
    refuse('its blocks are not 4 x 4');
  if (channel !== RGB && channel !== RGBA) refuse('its channels are neither RGB nor RGBA');
  return {
    width,
    height,
    scheme,
    hasAlpha: channel === RGBA,
    premultiplied: (bytes[dfd + 15] & PREMULTIPLIED) !== 0,
    flags: dfd + 15
  };
}

/**
 * The size and alpha of a KTX2 file that a 2D page accepts: UASTC 4x4 blocks in sRGB, one level of one 2D image within
 * 4096 on a side, at most 8 MiB, stored plain or with Zstd, its colour marked premultiplied when
 * it has alpha. Anything else is refused with CONTENT_KTX2_PROFILE.
 */
export function readKtx2PageInfo(bytes) {
  const header = readHeader(bytes);
  if (header.hasAlpha && !header.premultiplied)
    throw failure('PROFILE', 'Not a KTX2 file of a 2D page: it has alpha but its colour is not marked premultiplied.');
  return Object.freeze({ width: header.width, height: header.height, hasAlpha: header.hasAlpha });
}

/** A reviewed file's bytes, read whole and compared with its digest. */
function reviewed(name) {
  let bytes;
  try {
    bytes = fs.readFileSync(path.join(BASIS, name));
  } catch (cause) {
    throw failure('CODEC', 'third-party/basis-universal-2.50/' + name + ' cannot be read.', cause);
  }
  if (createHash('sha256').update(bytes).digest('hex') !== REVIEWED[name])
    throw failure(
      'CODEC',
      `third-party/basis-universal-2.50/${name} differs from the reviewed file; restore its bytes.`
    );
  return bytes;
}

async function instantiate(name) {
  const script = reviewed(name + '.js'),
    wasmBinary = reviewed(name + '.wasm'),
    file = path.join(BASIS, name + '.js'),
    messages = [];
  // The release is an Emscripten build for CommonJS, kept unchanged in a folder of this ES module package: its text
  // runs as the body of a CommonJS module, which sets module.exports to the module's factory.
  const parameters = ['exports', 'require', 'module', '__filename', '__dirname'],
    body = vm.compileFunction(script.toString('utf8'), parameters, { filename: file }),
    module = { exports: {} };
  body.call(module.exports, module.exports, createRequire(file), module, file, path.dirname(file));
  if (typeof module.exports !== 'function') throw failure('CODEC', name + '.js did not define its module factory.');
  // What the module prints goes to no console: its last lines are kept for the message of a failure.
  const keep = line => {
    if (messages.push(String(line)) > 8) messages.shift();
  };
  try {
    const instance = await module.exports({ wasmBinary, print: keep, printErr: keep });
    instance.initializeBasis();
    return { instance, messages };
  } catch (cause) {
    throw failure('CODEC', 'Basis Universal ' + name + ' could not start.', cause);
  }
}

let loading, basis;
/** The two modules, loaded once for the process; a failed load is tried again by the next call. */
function load() {
  loading ??= Promise.all([instantiate('basis_encoder'), instantiate('basis_transcoder')]).then(
    ([encoder, transcoder]) => (basis = { encoder, transcoder }),
    error => {
      loading = undefined;
      throw error;
    }
  );
  return loading;
}

/** The reviewed Basis Universal modules as `{ encoder: { instance }, transcoder: { instance } }`, for other tools. */
export function loadBasisModules() {
  return load();
}

const said = messages => (messages.length ? ': ' + messages.join(' / ') : '');

/** UASTC 4x4 KTX2 bytes for page bytes, with the premultiplied flag set when the file has alpha. */
function encodePage(page, width, height) {
  const { instance: E, messages } = basis.encoder,
    encoder = new E.BasisEncoder();
  let output, size;
  try {
    encoder.setSliceSourceImage(0, page, width, height, E.ldr_image_type.cRGBA32.value);
    // No effort is given (-1), so this release chooses its default, effort level 2.
    encoder.setFormatModeAndQualityEffort(
      E.basis_tex_format.cUASTC_LDR_4x4.value,
      KTX2_ENCODER_OPTIONS.uastcQuality,
      -1,
      true
    );
    encoder.setSRGBOptions(true);
    encoder.setCheckForAlpha(true);
    encoder.setCreateKTX2File(true);
    encoder.setKTX2UASTCSupercompression(true);
    encoder.setMipGen(false);
    encoder.setDebug(false);
    encoder.setStatusOutput(false);
    // UASTC is 16 bytes a block; Zstd adds little to what it cannot shrink, and the header, descriptor and key/value
    // data take a few hundred bytes.
    output = new Uint8Array(Math.ceil(width / 4) * Math.ceil(height / 4) * 32 + 65536);
    size = encoder.encode(output);
  } catch (cause) {
    throw failure('ENCODE', 'Basis Universal could not encode the page' + said(messages) + '.', cause);
  } finally {
    encoder.delete();
  }
  if (!size) throw failure('ENCODE', 'Basis Universal could not encode the page' + said(messages) + '.');
  const bytes = output.slice(0, size),
    header = readHeader(bytes);
  let transparent = false;
  for (let at = 3; at < page.length && !transparent; at += 4) transparent = page[at] !== 255;
  if (header.width !== width || header.height !== height || header.scheme !== 2 || header.hasAlpha !== transparent)
    throw failure('ENCODE', 'The encoder wrote a file of another size, supercompression or alpha than the page.');
  // The encoder records no alpha mode. A page's colour is premultiplied, which a file with alpha has to state.
  if (header.hasAlpha) bytes[header.flags] |= PREMULTIPLIED;
  return { bytes, hasAlpha: header.hasAlpha };
}

/** The file transcoded to RGBA32 at the picture's own size: its UASTC texels as this release decodes them. */
function decodePage(bytes, width, height) {
  const { instance: T, messages } = basis.transcoder,
    format = T.transcoder_texture_format.cTFRGBA32.value,
    file = new T.KTX2File(bytes);
  try {
    if (!file.isValid() || !file.startTranscoding())
      throw failure('DECODE', 'The transcoder refused the KTX2 file' + said(messages) + '.');
    const length = file.getImageTranscodedSizeInBytes(0, 0, 0, format);
    if (length !== width * height * 4) throw failure('DECODE', 'The transcoder gave another size than the picture.');
    const pixels = new Uint8Array(length);
    if (!file.transcodeImageWithFlags(pixels, 0, 0, 0, format, 0, -1, -1))
      throw failure('DECODE', 'The transcoder could not decode the KTX2 file' + said(messages) + '.');
    return { pixels, hasAlpha: Boolean(file.getHasAlpha()) };
  } finally {
    file.close();
    file.delete();
  }
}

const decibels = meanSquare => (meanSquare === 0 ? Infinity : 10 * Math.log10((255 * 255) / meanSquare));

/**
 * What a decoded page lost against the page, as PSNR in dB over the picture's own pixels. Colour counts the pixels
 * where either has alpha, since a pixel transparent in both shows nothing; alpha counts every pixel. The worst block
 * is the worst 32 x 32 tile among those with at least 256 such pixels, and never better than the whole picture: a
 * tile at the edge of a sprite with a few visible pixels would otherwise speak for the picture. No loss at all is
 * Infinity.
 */
function compare(page, decoded, width, height) {
  const tilesX = Math.ceil(width / TILE),
    tileError = new Float64Array(tilesX * Math.ceil(height / TILE)),
    tileCount = new Uint32Array(tileError.length);
  let error = 0,
    count = 0,
    alphaError = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4,
        alpha = page[at + 3] - decoded[at + 3];
      alphaError += alpha * alpha;
      if (page[at + 3] === 0 && decoded[at + 3] === 0) continue;
      let sum = 0;
      for (let channel = 0; channel < 3; channel++) {
        const difference = page[at + channel] - decoded[at + channel];
        sum += difference * difference;
      }
      const tile = Math.floor(y / TILE) * tilesX + Math.floor(x / TILE);
      error += sum;
      count += 3;
      tileError[tile] += sum;
      tileCount[tile] += 3;
    }
  const psnr = count ? decibels(error / count) : Infinity;
  let worst = psnr;
  for (let tile = 0; tile < tileError.length; tile++)
    if (tileCount[tile] >= 3 * TILE_PIXELS) worst = Math.min(worst, decibels(tileError[tile] / tileCount[tile]));
  return { psnr, alphaPsnr: decibels(alphaError / (width * height)), worstBlockPsnr: worst };
}

function measurePage(bytes, page, width, height, hasAlpha) {
  const decoded = decodePage(bytes, width, height);
  if (decoded.hasAlpha !== hasAlpha)
    throw failure('DECODE', 'The transcoder reads another alpha than the file states.');
  return compare(page, decoded.pixels, width, height);
}

const codec = Object.freeze({
  /** The KTX2 bytes of a picture's page, from its straight pixels; the same pixels always give the same bytes. */
  encode(width, height, pixels) {
    return encodePage(pageOf(width, height, pixels), width, height).bytes;
  }
});

/**
 * Loads the encoder and the transcoder once for the process and gives the codec that synchronous callers use. Each
 * script and module is compared with its reviewed digest before it runs; another file is refused with
 * CONTENT_KTX2_CODEC.
 */
export async function loadKtx2Codec() {
  await load();
  return codec;
}

/** The codec once `loadKtx2Codec` has finished, else undefined: for synchronous callers, such as the importers. */
export function loadedKtx2Codec() {
  return basis === undefined ? undefined : codec;
}

/**
 * Encodes a picture as the KTX2 file of its 2D page. `pixels` are straight sRGB RGBA8, `width x height x 4` bytes from
 * the top row, within 4096 padded pixels per side. The result holds the file's bytes, whether it has
 * alpha, and the PSNR in dB of its colour, of its alpha and of its worst 32 x 32 block against the page, measured on
 * the picture's own pixels after the same release decodes it; Infinity is no loss at all.
 */
export async function encodeKtx2Page(input) {
  if (input === null || typeof input !== 'object')
    throw failure('INPUT', 'encodeKtx2Page takes { width, height, pixels }.');
  const { width, height, pixels } = input,
    page = pageOf(width, height, pixels);
  await load();
  const { bytes, hasAlpha } = encodePage(page, width, height);
  return Object.freeze({ bytes, hasAlpha, ...measurePage(bytes, page, width, height, hasAlpha) });
}

const rounded = decibelsValue => (Number.isFinite(decibelsValue) ? Math.round(decibelsValue * 100) / 100 : null);
const named = (outputs, name) => outputs.find(output => output.name === name).bytes;
/** Whether a frame's edges lie on the 4 x 4 block grid, or on the picture's own right and bottom edges. */
const aligned = (frame, width, height) =>
  frame.x % 4 === 0 &&
  frame.y % 4 === 0 &&
  ((frame.x + frame.width) % 4 === 0 || frame.x + frame.width === width) &&
  ((frame.y + frame.height) % 4 === 0 || frame.y + frame.height === height);

/**
 * The KTX2 part of a build receipt, from the plan's entries and the outputs of each: for every KTX2 image its
 * size against its PNG and what its page lost, and the warnings to act on. A page below 34 dB in colour, or in alpha
 * when it has alpha, may be better kept as PNG. The frames of an atlas over a KTX2 page whose edges fall inside a 4 x 4
 * block share that block's error with what is next to them. The report is measured from the outputs, so a cache hit
 * reports what a fresh build does. Images and warnings follow resource IDs; dB values are rounded to 0.01, and null is
 * no loss at all.
 */
export function reportKtx2Build(entries, outputsOf) {
  if (basis === undefined) throw failure('CODEC', 'The KTX2 report needs the codec: await loadKtx2Codec() first.');
  const images = [],
    warnings = [],
    pages = new Set(),
    sorted = [...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const entry of sorted) {
    if (entry.importer.id !== 'egret.ktx2-uastc') continue;
    const outputs = outputsOf(entry.id),
      bytes = named(outputs, 'primary'),
      { width, height, hasAlpha } = readKtx2PageInfo(bytes),
      measured = measurePage(bytes, pageOf(width, height, named(outputs, 'rgba')), width, height, hasAlpha),
      pngBytes = entry.source.byteLength;
    pages.add(entry.id);
    images.push({
      resourceId: entry.id,
      width,
      height,
      hasAlpha,
      pngBytes,
      ktx2Bytes: bytes.length,
      sizeRatio: Math.round((bytes.length / pngBytes) * 1000) / 1000,
      psnr: rounded(measured.psnr),
      alphaPsnr: rounded(measured.alphaPsnr),
      worstBlockPsnr: rounded(measured.worstBlockPsnr)
    });
    const alpha = hasAlpha && measured.alphaPsnr < measured.psnr,
      quality = alpha ? measured.alphaPsnr : measured.psnr;
    if (quality < LOW_PSNR)
      warnings.push({
        code: 'KTX2_LOW_PSNR',
        resourceId: entry.id,
        message:
          entry.id +
          ': its KTX2 page keeps ' +
          quality.toFixed(1) +
          ' dB' +
          (alpha ? ' in alpha' : '') +
          ', below 34 dB. The picture may be better kept as PNG: importer egret.png, format png/1.'
      });
  }
  for (const entry of sorted) {
    if (entry.resourceKind !== 'atlas' || !entry.dependencies.some(id => pages.has(id))) continue;
    const atlas = JSON.parse(Buffer.from(named(outputsOf(entry.id), 'primary')).toString('utf8')),
      atlasPages = atlas.format === 'egret.atlas-pages/1' ? atlas.pages : [atlas];
    for (const page of atlasPages) {
      const dependency = entry.dependencies[page.pageDependency];
      if (!pages.has(dependency)) continue;
      const frames = page.frames.filter(frame => !aligned(frame, page.width, page.height)).map(frame => frame.name);
      if (frames.length)
        warnings.push({
          code: 'KTX2_ATLAS_FRAMES_UNALIGNED',
          resourceId: entry.id,
          page: dependency,
          frames,
          message:
            entry.id +
            ': ' +
            frames.length +
            (frames.length === 1 ? ' frame' : ' frames') +
            ' on KTX2 page ' +
            dependency +
            ' do not start and end on the grid of 4 x 4 blocks (' +
            frames.slice(0, 8).join(', ') +
            (frames.length > 8 ? ', ...' : '') +
            '). Frames that share a block share its compression error; frames packed at multiples of 4 do not.'
        });
    }
  }
  return { images, warnings };
}
