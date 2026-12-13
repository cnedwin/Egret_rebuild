// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { open, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { decodeContentPng } from '../../tools/content/png.mjs';
import { MAX_GLB_BYTES } from './glb-container.mjs';
import { IMAGE_HEADER, IMAGE_MAGIC, PORTABLE_IMAGE, LEVEL_MAGIC, levelChecksum } from './portable-model-format.mjs';
import { cachedModelLevel, compileModelLevel } from '../../Wing/server/model-lod.mjs';

// A detached build kit has the SDK packages but no workspace links. Resolve the
// public entry from the kit's own export map, never from the game being packaged.
async function preparationKit() {
  const manifest = new URL('../../packages/engine/package.json', import.meta.url);
  const pkg = JSON.parse(await readFile(manifest, 'utf8'));
  const entry = pkg.exports?.['./world3d']?.import;
  if (pkg.name === '@egret/engine' && entry?.startsWith('./dist/')) return import(new URL(entry, manifest).href);
}
const world = await preparationKit().catch(() => undefined);

const align4 = value => Math.ceil(value / 4) * 4;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function invalid(message) { throw new Error('Portable model: ' + message); }

const UV_TRANSFORM='KHR_texture_transform';
const finiteFloat=value=>typeof value==='number'&&Number.isFinite(Math.fround(value));
function validateTextureTransforms(doc,admitted) {
  const extensions=list=>list===undefined||Array.isArray(list)&&list.every(name=>admitted&&name===UV_TRANSFORM);
  if(!extensions(doc.extensionsUsed)||!extensions(doc.extensionsRequired))
    invalid('glTF extensions are outside the portable preparation profile');
  for(const material of doc.materials??[]) {
    const pbr=material.pbrMetallicRoughness,base=pbr?.baseColorTexture;
    for(const info of [pbr?.metallicRoughnessTexture,material.normalTexture,material.emissiveTexture,material.occlusionTexture])
      if(info?.extensions&&Object.hasOwn(info.extensions,UV_TRANSFORM))invalid('independent secondary-map transform is not admitted');
    if(base?.extensions===undefined)continue;
    if(!base.extensions||typeof base.extensions!=='object'||Array.isArray(base.extensions))
      invalid('glTF extensions are outside the portable preparation profile');
    const names=Object.keys(base.extensions);
    if(!names.length)continue;
    if(!admitted||names.some(name=>name!==UV_TRANSFORM))invalid('glTF extensions are outside the portable preparation profile');
    const transform=base.extensions[UV_TRANSFORM];
    if(!transform||typeof transform!=='object'||Array.isArray(transform)||
        Object.keys(transform).some(key=>!['offset','scale','rotation','texCoord'].includes(key))||
        ['offset','scale'].some(key=>transform[key]!==undefined&&(!Array.isArray(transform[key])||transform[key].length!==2||!transform[key].every(finiteFloat)))||
        (transform.rotation!==undefined&&!finiteFloat(transform.rotation)))invalid('invalid base-color texture transform');
    if(transform.texCoord!==undefined&&transform.texCoord!==0)invalid('base-color texture transform requires UV0');
    const channel=transform.texCoord??base.texCoord??0;
    if(channel!==0)invalid('base-color texture transform requires UV0');
  }
}

function unpack(input,composableSamplers,composableUvTransform) {
  if (input.length < 28 || input.length > MAX_GLB_BYTES || input.readUInt32LE() !== 0x46546c67 ||
      input.readUInt32LE(4) !== 2 || input.readUInt32LE(8) !== input.length ||
      input.readUInt32LE(16) !== 0x4e4f534a) invalid('expected a GLB 2.0 JSON/BIN container up to 8 MiB');
  const jsonEnd = 20 + input.readUInt32LE(12);
  if (jsonEnd % 4 || jsonEnd + 8 > input.length || input.readUInt32LE(jsonEnd + 4) !== 0x004e4942 ||
      jsonEnd + 8 + input.readUInt32LE(jsonEnd) !== input.length) invalid('invalid binary chunk');
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(input.subarray(20, jsonEnd)));
  const binary = input.subarray(jsonEnd + 8);
  const size = doc.buffers?.[0]?.byteLength;
  if (doc.asset?.version !== '2.0' || doc.buffers?.length !== 1 || doc.buffers[0].uri !== undefined ||
      !Number.isSafeInteger(size) || size < 1 || align4(size) !== binary.length ||
      !Array.isArray(doc.bufferViews) || !Array.isArray(doc.meshes) || !doc.meshes.length)
    invalid('expected one internal binary buffer and mesh geometry');
  // A compressed geometry extension may address byte ranges outside its own bufferView.
  // The first portable compiler relocates ordinary bufferViews only.
  validateTextureTransforms(doc,composableUvTransform);
  if (doc.bufferViews.some(view => view.extensions !== undefined) ||
      doc.meshes.some(mesh => mesh.primitives?.some(p => p.extensions !== undefined)))
    invalid('glTF extensions are outside the portable preparation profile');
  // Dropping an additional influence changes the mesh's deformation.
  for (const mesh of doc.meshes) {
    for (const primitive of mesh.primitives ?? []) {
      const attrs = primitive.attributes ?? {};
      if (Object.keys(attrs).some(key => /^(?:JOINTS|WEIGHTS)_[1-9]\d*$/.test(key)) ||
          (attrs.JOINTS_0 === undefined) !== (attrs.WEIGHTS_0 === undefined))
        invalid('expected one paired set of four joint influences');
    }
  }
  for (const skin of doc.skins ?? []) {
    if (!Array.isArray(skin.joints) || skin.joints.length < 1 || skin.joints.length > 56)
      invalid('portable skin requires 1–56 joints');
  }
  // Keep legacy packages on the default sampler; v8 can opt into the same bounded
  // wrap/filter conversion as the public glTF importer.
  for (const texture of doc.textures ?? []) {
    if (texture.sampler === undefined) continue;
    const sampler = doc.samplers?.[texture.sampler];
    const wrap=composableSamplers?[10497,33071,33648]:[10497],
      mag=composableSamplers?[9728,9729]:[9729],min=composableSamplers?[9728,9729,9984,9985,9986,9987]:[9987];
    if (!Number.isInteger(texture.sampler) || !sampler || !wrap.includes(sampler.wrapS??10497) ||
        !wrap.includes(sampler.wrapT??10497) || !mag.includes(sampler.magFilter??9729) ||
        !min.includes(sampler.minFilter??9987)) invalid('unsupported native base-color texture sampler');
  }
  return { doc, binary: binary.subarray(0, size) };
}

function imagePayload(input, mimeType, remaining, decodeJpeg) {
  const budget = remaining - IMAGE_HEADER;
  if (mimeType === 'image/png' && input.length < 24) invalid('truncated PNG image');
  if (budget < 4 || (mimeType === 'image/png' && input.readUInt32BE(16) * input.readUInt32BE(20) * 4 > budget))
    invalid('decoded base-color pages exceed the 8 MiB container');
  const {width, height, rgba} = mimeType === 'image/png' ? decodeContentPng(input) : decodeJpeg(input, budget);
  if (![width, height].every(value => Number.isInteger(value) && value >= 1 && value <= 4096) ||
      !(rgba instanceof Uint8Array) || rgba.byteLength !== width * height * 4 || rgba.byteLength > budget)
    invalid('invalid or oversized decoded RGBA page');
  const payload = Buffer.alloc(IMAGE_HEADER + rgba.length);
  payload.writeUInt32LE(IMAGE_MAGIC);
  payload.writeUInt32LE(width, 4);
  payload.writeUInt32LE(height, 8);
  payload.set(rgba, IMAGE_HEADER);
  return payload;
}

/** Decode embedded images offline. A supplied JPEG decoder must respect the remaining RGBA byte budget. */
export function preparePortableGlb(source, {decodeJpeg,composableSamplers=false,composableUvTransform=false} = {}) {
  if(typeof composableUvTransform!=='boolean')invalid('expected boolean composableUvTransform option');
  if(typeof composableSamplers!=='boolean')invalid('expected boolean composableSamplers option');
  if (!(source instanceof Uint8Array) || source.byteLength > MAX_GLB_BYTES) invalid('expected at most 8 MiB of GLB bytes');
  const input = Buffer.from(source.buffer, source.byteOffset, source.byteLength);
  const { doc, binary } = unpack(input,composableSamplers,composableUvTransform);
  const images = new Map();
  for (const image of doc.images ?? []) {
    if ((image.mimeType !== 'image/png' && !(image.mimeType === 'image/jpeg' && typeof decodeJpeg === 'function')) || image.uri !== undefined ||
        !Number.isInteger(image.bufferView) || !doc.bufferViews[image.bufferView])
      invalid('expected an embedded PNG or an embedded JPEG with an offline decoder');
    if (images.has(image.bufferView) && images.get(image.bufferView) !== image.mimeType)
      invalid('conflicting image types on one bufferView');
    images.set(image.bufferView, image.mimeType);
    image.mimeType = PORTABLE_IMAGE;
  }
  for (const access of doc.accessors ?? []) {
    if ([access.bufferView, access.sparse?.indices?.bufferView, access.sparse?.values?.bufferView].some(i => images.has(i)))
      invalid('an image bufferView cannot also supply a geometry accessor');
  }
  const parts = [];
  let size = 0;
  for (const [i, view] of doc.bufferViews.entries()) {
    const start = view.byteOffset ?? 0, length = view.byteLength;
    if (view.buffer !== 0 || !Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(length) ||
        length < 1 || length > binary.length - start) invalid('bufferView outside source');
    // Keep the original alignment seen by every accessor using this view.
    const offset = align4(size) + start % 4;
    const original = binary.subarray(start, start + length);
    const payload = images.has(i) ? imagePayload(original, images.get(i), MAX_GLB_BYTES - offset, decodeJpeg) : original;
    size = offset + payload.length;
    if (size > MAX_GLB_BYTES) invalid('prepared buffer exceeds 8 MiB');
    view.byteOffset = offset;
    view.byteLength = payload.length;
    parts.push({ offset, payload });
  }
  doc.buffers[0].byteLength = size;
  const json = Buffer.from(JSON.stringify(doc));
  const jsonLength = align4(json.length), binLength = align4(size);
  const binaryStart = 28 + jsonLength, total = binaryStart + binLength;
  if (total > MAX_GLB_BYTES) invalid('prepared container exceeds 8 MiB');
  const out = Buffer.alloc(total);
  out.write('glTF'); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonLength, 12); out.write('JSON', 16);
  out.fill(0x20, 20, 20 + jsonLength); out.set(json, 20);
  out.writeUInt32LE(binLength, 20 + jsonLength); out.write('BIN\0', 24 + jsonLength);
  for (const { offset, payload } of parts) out.set(payload, binaryStart + offset);
  // Finish and validate the original before considering optional geometry.
  // The old JSON and BIN chunks stay intact and the whole file still fits 8 MiB.
  if (world) {
    try {
      const level = cachedModelLevel(input, 'portable-ELD1', sha => compileModelLevel(input, world, sha));
      if (level) {
        const indices = Buffer.from(level.indices, 'base64');
        const length = total + 16 + align4(indices.length);
        if (length <= MAX_GLB_BYTES) {
          const packed = Buffer.alloc(length);
          packed.set(out);
          packed.writeUInt32LE(length, 8);
          packed.writeUInt32LE(length - total - 8, total);
          packed.writeUInt32LE(LEVEL_MAGIC, total + 4);
          packed.writeUInt32LE(indices.length / 2, total + 8);
          packed.set(indices, total + 12);
          packed.writeUInt32LE(levelChecksum(packed), length - 4);
          return packed;
        }
      }
    } catch {
      // A level must never prevent exporting the already valid original model.
    }
  }
  return out;
}

export async function preparePortableGlbFile(input, output, options) {
  if (!output.endsWith('.egret-model')) invalid('use a new .egret-model output file');
  const file = await open(input, 'r');
  let source;
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > MAX_GLB_BYTES) invalid('expected a regular GLB file up to 8 MiB');
    source = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < source.length) {
      const { bytesRead } = await file.read(source, offset, source.length - offset, offset);
      if (!bytesRead) invalid('source changed during preparation');
      offset += bytesRead;
    }
    if ((await file.stat()).size !== source.length) invalid('source size changed during preparation');
  } finally { await file.close(); }
  const bytes = preparePortableGlb(source, options);
  const destination = await open(output, 'wx');
  try { await destination.writeFile(bytes); }
  catch (error) { await destination.close(); await unlink(output); throw error; }
  await destination.close();
  return { assets: [path.basename(output)], bytes: bytes.length, sha256: digest(bytes), sourceSha256: digest(source) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: { input: { type: 'string' }, out: { type: 'string' }, 'composable-samplers': {type:'boolean'}, 'composable-uv-transform': {type:'boolean'} } });
  if (!values.input || !values.out) throw new Error('Usage: prepare-portable-glb --input model.glb --out new.egret-model [--composable-samplers] [--composable-uv-transform]');
  console.log(JSON.stringify(await preparePortableGlbFile(values.input, values.out,{composableSamplers:values['composable-samplers']===true,composableUvTransform:values['composable-uv-transform']===true}), null, 2));
}
