// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { validateClassicBitmapFont } from './compat/bitmap-label.mjs';
import { createHash } from 'node:crypto';
import { crc32, inflateSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { largestPicture, TARGET_ENGINE_VERSION } from './compat/versions.mjs';
import { planLegacyResourceManifestConversion } from '../../packages/project/dist/legacy-res-plan.js';
import { logicalPath } from '../lib/file-identity.mjs';

// Rebuilding a pinned project must use the capabilities of its original Web texture loader.
const caBXLoaders = ['7.2.6', '7.2.7', '7.3.0', '7.3.1', '7.3.2', '7.4.0', '7.5.0', '7.6.0', '7.7.0'];

// The classic player interpolates one texel across the trim edge. Prove this safe on
// the normalized PNG at conversion time, without copying a texture in the browser.
export function paddedBonePage({ width, height, regions }, bytes, engineVersion) {
  if (!regions.length || regions.length > 1024 || width * height > largestPicture(engineVersion)) return;
  const bounds = [],
    edges = [];
  let taps = 0;
  for (const {
    rect: { x, y, width: w, height: h },
    rotated
  } of regions) {
    if (
      rotated ||
      ![x, y, w, h].every(Number.isSafeInteger) ||
      x < 1 ||
      y < 1 ||
      w < 1 ||
      h < 1 ||
      x + w >= width ||
      y + h >= height
    )
      return;
    taps += 2 * (w + h) + 4;
    if (taps > 1048576) return;
    bounds.push([x, y, w, h]);
    // Expand each rectangle to the right and down. A shared empty row or column is enough.
    edges.push([x, 1, y, y + h], [x + w + 1, 0, y, y + h]);
  }
  const occupied = new Uint8Array(height);
  for (const [, enter, first, last] of edges.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    for (let y = first; y <= last; y++) {
      if (enter && occupied[y]) return;
      occupied[y] = enter;
    }
  }
  if (bytes.length < 24 || bytes.readUInt32BE(16) !== width || bytes.readUInt32BE(20) !== height) return;
  const { data } = PNG.sync.read(bytes);
  const alpha = (x, y) => data[4 * (y * width + x) + 3];
  for (const [x, y, w, h] of bounds) {
    for (let i = x - 1; i <= x + w; i++) if (alpha(i, y - 1) || alpha(i, y + h)) return;
    for (let j = y; j < y + h; j++) if (alpha(x - 1, j) || alpha(x + w, j)) return;
  }
  return bounds;
}

function refused(message, details) {
  throw Object.assign(new Error(message), { code: 'MIGRATE_RES_UNSUPPORTED', details });
}

const DATA_EXTENSIONS = Object.freeze({
  xml: ['.xml', '.fnt', '.plist', '.tmx', '.tsx', '.svg'],
  text: ['.txt', '.csv', '.cfg', '.ini', '.fnt', '.xml', '.md', '.glsl', '.vert', '.frag'],
  sound: ['.wav', '.mp3', '.ogg', '.m4a', '.aac', '.webm'],
  bin: ['.bin', '.dat', '.bytes', '.pb', '.proto', '.dbbin', '.skel', '.atlas', '.zip', '.pack']
});

function parseScale9Grid(raw, context) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const x = raw.x,
      y = raw.y,
      w = raw.width ?? raw.w,
      h = raw.height ?? raw.h;
    if (![x, y, w, h].every(v => Number.isSafeInteger(v) && v >= 0) || w === 0 || h === 0)
      refused('Invalid nine-slice rectangle.', context);
    return { x, y, width: w, height: h };
  }
  if (typeof raw !== 'string') refused('Invalid scale9grid declaration.', context);
  const parts = raw.split(',').map(s => Number(s.trim()));
  if (parts.length !== 4 || parts.some(v => !Number.isSafeInteger(v) || v < 0) || parts[2] === 0 || parts[3] === 0)
    refused('Invalid scale9grid declaration.', context);
  return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
}

function stripLocalVersionQuery(url) {
  if (typeof url !== 'string') return url;
  if (/^(?:[A-Za-z][A-Za-z0-9+.-]*:|\/\/)/.test(url)) return url;
  const q = url.indexOf('?');
  if (q < 0) return url;
  const query = url.slice(q + 1);
  // Only strip benign cache-busting queries without path/fragment characters.
  if (/[#\\/\u0000-\u001f]/.test(query)) return url;
  return url.slice(0, q);
}

/** Extract page PNG filenames from Egret JSON, BMFont text, or BMFont XML descriptors. */
function extractBitmapFontPages(rawText, name) {
  const trimmed = rawText.replace(/^\uFEFF/, '').trimStart();
  if (trimmed.startsWith('{')) {
    let font;
    try {
      font = JSON.parse(trimmed);
      validateClassicBitmapFont(font);
    } catch (cause) {
      refused('Expected a supported Egret JSON bitmap font.', { name, reason: cause.message });
    }
    if (!/\.png$/i.test(font.file)) refused('Expected a local PNG font page.', { name });
    return [font.file];
  }
  if (trimmed.startsWith('<')) {
    // BMFont XML (<pages><page id="0" file="..."/></pages>)
    const pages = [...trimmed.matchAll(/<page\b[^>]*\bfile\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)].map(m => m[1] ?? m[2]);
    if (!pages.length || pages.some(f => !/\.png$/i.test(f)))
      refused('Expected local PNG pages in BMFont XML.', { name });
    return pages;
  }
  if (/^info\b/m.test(trimmed) && /^page\b/m.test(trimmed)) {
    // BMFont text (page id=0 file="...")
    const pages = [...trimmed.matchAll(/^[ \t]*page\b[^\r\n]*?\bfile\s*=\s*(?:"([^"]+)"|([^\s"]+))/gm)].map(
      m => m[1] ?? m[2]
    );
    if (!pages.length || pages.some(f => !/\.png$/i.test(f)))
      refused('Expected local PNG pages in BMFont text.', { name });
    return pages;
  }
  refused('Expected a JSON, BMFont text, or BMFont XML bitmap font descriptor.', { name });
}

// Profile identity covers the complete inflated profile, never its author-controlled iCCP name.
// ICC registry: https://registry.color.org/rgb-registry/srgbprofiles (v2 2014 and both v4 preference profiles).
const standardSrgb = new Set([
  '384b832de3412066743b52a75ee906b6fb9fb8d9e09e936fc2c43223815c6e0a',
  '83174717332326ddc198d9df188a4daec27b8979ba152cebbfc470c793d0bb11',
  'f54b145a18e4b12112750e672f1c79cac9347dc8403da3955e7f74a352816a21'
]);
// libpng v1.6.44 png.c:2102–2114 identifies these two 1998 HP-Microsoft profiles
// as sRGB with an incorrect media white point. Only explicit opt-in admits them.
const historicalSrgb = new Set([
  '2b3aa1645779a9e634744faf9b01e9102b0c9b88fd6deced7934df86b949af7e',
  '3f6d674174f3804eb0dabdac90ae17486e898c5063a66f861c116ea033da8301'
]);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const profileLimit = 65536;

function inflateOne(data, maxOutputLength, path, type) {
  let result;
  try {
    result = inflateSync(data, { info: true, maxOutputLength });
  } catch {
    refused('Invalid or oversized PNG zlib stream.', { path, type });
  }
  if (result.engine.bytesWritten !== data.length) refused('Unexpected trailing PNG zlib data.', { path, type });
  return result.buffer;
}

function readSrgbProfile(chunk, path, allowLegacySrgb) {
  const type = 'iCCP';
  const separator = chunk.indexOf(0);
  const label = chunk.toString('latin1', 0, Math.min(80, separator));
  if (
    separator < 1 ||
    separator > 79 ||
    !/^[\x20-\x7e\xa1-\xff]+$/.test(label) ||
    label.startsWith(' ') ||
    label.endsWith(' ') ||
    label.includes('  ') ||
    chunk[separator + 1] !== 0 ||
    chunk.length <= separator + 2 ||
    chunk.length > separator + 2 + profileLimit
  )
    refused('Invalid PNG embedded profile name, compression or size.', { path, type });
  const profile = inflateOne(chunk.subarray(separator + 2), profileLimit, path, type);
  const profileSha256 = digest(profile);
  const legacyProfile = historicalSrgb.has(profileSha256);
  if (!legacyProfile && !standardSrgb.has(profileSha256))
    refused('Unknown or non-sRGB PNG profile.', { path, type, profileSha256 });
  if (legacyProfile && allowLegacySrgb !== true)
    refused('The historical sRGB profile requires explicit approval.', {
      path,
      type,
      profileSha256,
      requiredOption: '--allow-legacy-srgb'
    });
  return { profileSha256, renderingIntent: profile.readUInt32BE(64), legacyProfile };
}

function srgbChunk(intent) {
  const chunk = Buffer.alloc(13);
  chunk.writeUInt32BE(1);
  chunk.write('sRGB', 4);
  chunk[8] = intent;
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 9)), 9);
  return chunk;
}

const srgbCoordinates = [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000];
// Exact rounding tuple found in the matching older Photoshop exports. No per-coordinate tolerance.
const historicalCoordinates = [31269, 32899, 63999, 33001, 30000, 60000, 15000, 5999];
function matchesCoordinates(chunk, values) {
  return chunk.length === 32 && values.every((value, i) => chunk.readUInt32BE(i * 4) === value);
}

// pngjs inflates Adam7 images without an output limit. Validate the exact filtered
// byte count first, including the filter byte for every row of every nonempty pass.
function rasterSize(width, height, depth, color, interlaced) {
  const bits = depth * [1, 0, 3, 1, 2, 0, 4][color];
  const pass = (x, y, dx, dy) => {
    const columns = Math.ceil((width - x) / dx),
      rows = Math.ceil((height - y) / dy);
    return columns > 0 && rows > 0 ? rows * (1 + Math.ceil((columns * bits) / 8)) : 0;
  };
  return interlaced
    ? pass(0, 0, 8, 8) +
        pass(4, 0, 8, 8) +
        pass(0, 4, 4, 8) +
        pass(2, 0, 4, 4) +
        pass(0, 2, 2, 4) +
        pass(1, 0, 2, 2) +
        pass(0, 1, 1, 2)
    : pass(0, 0, 1, 1);
}

const pngDepths = new Map([
  [0, [1, 2, 4, 8, 16]],
  [2, [8, 16]],
  [3, [1, 2, 4, 8]],
  [4, [8, 16]],
  [6, [8, 16]]
]);
const convertible = new Set(['PLTE', 'tRNS', 'tEXt', 'iTXt', 'zTXt', 'pHYs', 'tIME', 'bKGD', 'sBIT', 'oFFs']);
const colorMetadata = new Set(['sRGB', 'gAMA', 'cHRM', 'iCCP']);

// A file may be both an image and raw data. Resolve each manifest's local indices before
// combining declarations by the complete source path, regardless of discovery order.
export function collectAssetUses(plan, uses = new Map(), manifest, sheets = []) {
  const sheetPages = new Set(sheets.map(sheet => sheet.page));
  for (const file of plan.files) {
    if (!uses.has(file.sourcePath)) uses.set(file.sourcePath, { file, manifest, imageFile: false, binaryFile: false });
  }
  for (const item of plan.resources) {
    const use = uses.get(plan.files[item.fileIndex].sourcePath);
    if (item.type === 'image') use.imageFile = true;
    else use.nonImageFile = true;
    if (sheetPages.has(item.name)) use.sheetPage = true;
    if (item.type === 'bin') use.binaryFile = true;
  }
  return uses;
}

export function hasPngSignature(bytes) {
  return bytes.length >= 8 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.readUInt32BE(4) === 0x0d0a1a0a;
}

/** Normalize old PNGs offline, retaining the exact decoded RGBA8 plane and sRGB intent. */
export function normalizeLegacyPng(
  bytes,
  key,
  {
    imageFile = false,
    binaryFile = false,
    allowLegacySrgb = false,
    onIccTransform,
    engineVersion = TARGET_ENGINE_VERSION
  } = {}
) {
  if (path.posix.extname(key).toLowerCase() !== '.png' && !(imageFile && hasPngSignature(bytes))) return bytes;
  if (
    bytes.length < 33 ||
    !hasPngSignature(bytes) ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString('latin1', 12, 16) !== 'IHDR'
  )
    refused('Invalid PNG signature or header.', { path: key });
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20),
    depth = bytes[24],
    color = bytes[25],
    interlaced = bytes[28];
  if (!width || !height || width > 8192 || height > 8192 || width * height > 16777216)
    refused('Legacy PNG exceeds the offline conversion size limit.', { path: key });
  if (!pngDepths.get(color)?.includes(depth) || bytes[26] || bytes[27] || interlaced > 1)
    refused('Invalid PNG color type, bit depth or compression.', { path: key });
  let native = depth === 8 && [2, 6].includes(color) && !interlaced;
  const chunks = new Map(),
    colorChunks = [],
    image = [];
  let end = false,
    closed = false,
    compressedBytes = 0,
    palette = 0,
    transparent = false;
  for (let at = 8; at < bytes.length; ) {
    if (bytes.length - at < 12) refused('Malformed legacy PNG chunk framing.', { path: key });
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const next = at + 12 + length;
    if (
      next > bytes.length ||
      length > 0x7fffffff ||
      !/^[a-zA-Z]{2}[A-Z][a-zA-Z]$/.test(type) ||
      crc32(bytes.subarray(at + 4, next - 4)) !== bytes.readUInt32BE(next - 4)
    )
      refused('Invalid PNG chunk length, name or CRC.', { path: key, type });
    const data = bytes.subarray(at + 8, next - 4);
    if (type !== 'IDAT' && image.length) closed = true;
    if (type === 'IDAT') {
      if (closed || (color === 3 && !palette))
        refused('Expected consecutive PNG image data after the palette.', { path: key, type });
      compressedBytes += length;
      if (compressedBytes > 144 * 1024 * 1024 || image.length >= 65536)
        refused('Too much compressed PNG image data.', { path: key, type });
      image.push(data);
    } else if (type === 'IEND') {
      if (length || next !== bytes.length) refused('Invalid PNG end marker.', { path: key, type });
      end = true;
    } else if (type === 'IHDR') {
      if (at !== 8) refused('Duplicate PNG header.', { path: key, type });
    } else if (type === 'caBX') {
      if (!caBXLoaders.includes(engineVersion))
        refused('This PNG requires the Egret ' + caBXLoaders.join(' or ') + ' Web texture loader.', {
          path: key,
          type
        });
      if (chunks.has(type) || image.length || !length)
        refused('Expected one nonempty caBX chunk before the first IDAT.', { path: key, type });
      chunks.set(type, data);
    } else if (colorMetadata.has(type)) {
      if (chunks.has(type) || image.length || palette)
        refused('Duplicate or misplaced PNG color metadata.', { path: key, type });
      chunks.set(type, data);
      colorChunks.push(bytes.subarray(at, next));
      if (type === 'iCCP') native = false;
    } else {
      if (!convertible.has(type))
        refused('Legacy PNG metadata requires an explicit color or asset conversion.', { path: key, type });
      native = false;
      if (type === 'PLTE') {
        if (
          palette ||
          transparent ||
          image.length ||
          !length ||
          length % 3 ||
          length > 768 ||
          color === 0 ||
          color === 4 ||
          (color === 3 && length > 3 * 2 ** depth)
        )
          refused('Invalid PNG palette.', { path: key, type });
        palette = length / 3;
      }
      if (type === 'tRNS') {
        if (
          transparent ||
          image.length ||
          !length ||
          !(color === 3 ? length <= palette : color === 0 ? length === 2 : color === 2 && length === 6)
        )
          refused('Invalid PNG transparency record.', { path: key, type });
        transparent = true;
      }
    }
    at = next;
  }
  if (!end || !compressedBytes) refused('PNG image data or end marker missing.', { path: key });
  if (chunks.has('caBX')) {
    // Only the game loader can omit this chunk in its temporary display copy. Never re-encode
    // or slice a file carrying credentials. Count the original bytes and both boundary chunks.
    if (!native) refused('A PNG containing caBX must be usable without re-encoding.', { path: key, type: 'caBX' });
    if (
      bytes.length > 8 * 1024 * 1024 ||
      chunks.size + image.length + 2 > 1024 ||
      width > 4096 ||
      height > 4096 ||
      width * height > largestPicture(engineVersion)
    )
      refused('The original PNG exceeds the Web texture limits.', { path: key, type: 'caBX' });
  }
  const srgb = chunks.get('sRGB'),
    gamma = chunks.get('gAMA'),
    chromaticity = chunks.get('cHRM'),
    icc = chunks.get('iCCP');
  if (icc && (srgb || ![2, 3, 6].includes(color) || depth > 8))
    refused('The PNG profile requires RGB, indexed or RGBA pixels up to eight bits and no sRGB chunk.', {
      path: key,
      type: 'iCCP'
    });
  const profile = icc && readSrgbProfile(icc, key, allowLegacySrgb);
  if (
    (srgb && (srgb.length !== 1 || srgb[0] > 3)) ||
    ((gamma || chromaticity) && !srgb && !profile) ||
    (gamma && (gamma.length !== 4 || gamma.readUInt32BE() !== 45455)) ||
    (chromaticity &&
      !matchesCoordinates(chromaticity, srgbCoordinates) &&
      !(profile?.legacyProfile && matchesCoordinates(chromaticity, historicalCoordinates)))
  )
    refused('Legacy PNG uses a color profile outside the admitted sRGB subset.', { path: key });
  const size = rasterSize(width, height, depth, color, interlaced);
  const stream = image.length === 1 ? image[0] : Buffer.concat(image, compressedBytes);
  const raster = inflateOne(stream, size, key, 'IDAT');
  if (raster.length !== size) refused('Incomplete PNG raster data.', { path: key, type: 'IDAT' });
  if (native) {
    const stride = size / height;
    for (let offset = 0; offset < size; offset += stride)
      if (raster[offset] > 4) refused('Invalid PNG scanline filter.', { path: key, type: 'IDAT' });
    return bytes;
  }
  if (imageFile && binaryFile) {
    const suggestedAction = 'Use separate image and binary copies with distinct RES paths.';
    refused('Re-encoding this PNG would change the bytes read by its bin alias. ' + suggestedAction, {
      path: key,
      suggestedAction
    });
  }
  let converted;
  try {
    const source = PNG.sync.read(bytes);
    const encoded = PNG.sync.write(
      { width, height, data: source.data },
      { colorType: 6, inputColorType: 6, bitDepth: 8, inputHasAlpha: true }
    );
    const metadata = profile ? [srgbChunk(profile.renderingIntent)] : colorChunks;
    converted = metadata.length ? Buffer.concat([encoded.subarray(0, 33), ...metadata, encoded.subarray(33)]) : encoded;
    const checked = PNG.sync.read(converted);
    if (source.width !== checked.width || source.height !== checked.height || !source.data.equals(checked.data))
      refused('Legacy PNG pixel identity could not be preserved.', { path: key });
  } catch (error) {
    if (error?.code === 'MIGRATE_RES_UNSUPPORTED') throw error;
    refused('Legacy PNG could not be normalized losslessly.', { path: key, reason: error.message });
  }
  if (profile)
    onIccTransform?.({
      path: key,
      rule: 'png-icc-to-srgb',
      inputSha256: digest(bytes),
      outputSha256: digest(converted),
      ...profile
    });
  return converted;
}

/** Merge multiple Egret `.res.json` manifests sharing the same resourceRoot into one unified JSON text. */
export function mergeResourceManifestTexts(entries) {
  const byName = new Map();
  const byGroup = new Map();
  for (const { path: manifestPath, text } of entries) {
    let parsed;
    try {
      parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      refused('Expected valid JSON in merged resource manifest.', { path: manifestPath });
    }
    if (!parsed || !Array.isArray(parsed.resources) || !Array.isArray(parsed.groups))
      refused('Invalid resource manifest structure.', { path: manifestPath });
    for (const item of parsed.resources) {
      if (!item || typeof item.name !== 'string') refused('Invalid resource entry.', { path: manifestPath });
      const prev = byName.get(item.name);
      if (prev) {
        if (prev.url !== item.url || prev.type !== item.type)
          refused('Conflicting duplicate resource across manifests.', { name: item.name, path: manifestPath });
      } else {
        byName.set(item.name, { ...item });
      }
    }
    for (const grp of parsed.groups) {
      if (!grp || typeof grp.name !== 'string' || typeof grp.keys !== 'string')
        refused('Invalid group entry.', { path: manifestPath });
      const existing = byGroup.get(grp.name);
      const keys = grp.keys.split(',').filter(Boolean);
      if (!existing) byGroup.set(grp.name, [...keys]);
      else {
        for (const k of keys) if (!existing.includes(k)) existing.push(k);
      }
    }
  }
  return JSON.stringify({
    resources: [...byName.values()],
    groups: [...byGroup.entries()].map(([name, keys]) => ({ name, keys: keys.join(',') }))
  });
}

/** Discover extra unindexed asset files under specified `resource/` subdirectories for `RES.getResByUrl` dynamic loading. */
export function discoverExtraResourceItems(owner, resourceRoot, extraDirs, existingUrls, existingNames) {
  const added = [];
  const extToType = new Map([
    ['.png', 'image'],
    ['.jpg', 'image'],
    ['.jpeg', 'image'],
    ['.webp', 'image'],
    ['.ktx2', 'image'],
    ['.json', 'json'],
    ['.xml', 'xml'],
    ['.txt', 'text'],
    ['.csv', 'text'],
    ['.cfg', 'text'],
    ['.ini', 'text'],
    ['.mp3', 'sound'],
    ['.ogg', 'sound'],
    ['.wav', 'sound'],
    ['.m4a', 'sound'],
    ['.bin', 'bin'],
    ['.bytes', 'bin'],
    ['.dat', 'bin'],
    ['.pb', 'bin']
  ]);
  for (const rawDir of extraDirs) {
    const dir = logicalPath(rawDir);
    if (!dir.startsWith(resourceRoot + '/') && dir !== resourceRoot)
      refused('--extra-assets directories must reside inside the resource root.', { dir });
    const absRoot = path.join(owner, dir);
    if (!fs.existsSync(absRoot) || !fs.lstatSync(absRoot).isDirectory())
      refused('--extra-assets directory does not exist.', { dir });
    const stack = [dir];
    while (stack.length) {
      const cur = stack.pop();
      for (const entry of fs.readdirSync(path.join(owner, cur), { withFileTypes: true })) {
        const fullKey = logicalPath(cur + '/' + entry.name);
        if (entry.isDirectory()) {
          stack.push(fullKey);
          continue;
        }
        if (
          !entry.isFile() ||
          fullKey.endsWith('.res.json') ||
          fullKey.endsWith('.thm.json') ||
          fullKey.endsWith('.exml')
        )
          continue;
        const relUrl = fullKey.slice(resourceRoot.length + 1);
        if (existingUrls.has(relUrl.toLowerCase())) continue;
        const ext = path.posix.extname(relUrl).toLowerCase();
        const type = extToType.get(ext);
        if (!type) continue;
        let name = '__extra_' + relUrl.replace(/[^A-Za-z0-9_]/g, '_');
        let suffix = 1;
        while (existingNames.has(name)) name = `__extra_${suffix++}_${relUrl.replace(/[^A-Za-z0-9_]/g, '_')}`;
        existingNames.add(name);
        existingUrls.add(relUrl.toLowerCase());
        added.push({ name, type, url: relUrl });
      }
    }
  }
  return added.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
}

/** Extend the manifest's copy intents with local data files, scale9grid, multi-format BMFonts and sprite sheets. */
export function planMigratedResources(text, root, read, { extraItems = [] } = {}) {
  let source;
  try {
    source = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    const fallback = planLegacyResourceManifestConversion(text, root);
    refused('The RES declaration is outside this profile.', fallback.report.diagnostics);
  }
  if (
    !source ||
    typeof source !== 'object' ||
    Array.isArray(source) ||
    !Array.isArray(source.resources) ||
    !Array.isArray(source.groups)
  ) {
    const fallback = planLegacyResourceManifestConversion(text, root);
    refused('The RES declaration is outside this profile.', fallback.report.diagnostics);
  }
  if (Object.keys(source).some(k => !['resources', 'groups'].includes(k))) {
    const fallback = planLegacyResourceManifestConversion(text, root);
    refused('The RES declaration is outside this profile.', fallback.report.diagnostics);
  }

  source.resources = [...source.resources.map(r => (r && typeof r === 'object' ? { ...r } : r)), ...extraItems];
  source.groups = source.groups.map(g => (g && typeof g === 'object' ? { ...g } : g));

  const names = new Set();
  for (const item of source.resources) {
    if (
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      typeof item.name !== 'string' ||
      !item.name ||
      typeof item.type !== 'string' ||
      typeof item.url !== 'string'
    )
      refused('Invalid RES resource entry.');
    if (names.has(item.name)) refused('Duplicate RES resource name.', { name: item.name });
    names.add(item.name);
  }

  const aliases = new Map();
  const sheets = [];
  const pages = [];
  const dataTypes = new Map();
  const scaleGrids = new Map();
  const soundTypes = new Map();
  const fontPages = new Map();

  for (const item of source.resources) {
    if (Object.keys(item).some(k => !['name', 'type', 'url', 'subkeys', 'scale9grid', 'soundType'].includes(k)))
      refused('Unsupported RES resource field.', { name: item.name });

    item.url = stripLocalVersionQuery(item.url);

    if (item.scale9grid !== undefined) {
      if (item.type !== 'image' && item.type !== 'sheet')
        refused('scale9grid is only supported on image or sheet resources.', { name: item.name });
      scaleGrids.set(item.name, parseScale9Grid(item.scale9grid, { name: item.name }));
      delete item.scale9grid;
    }

    if (item.soundType !== undefined) {
      if (item.type !== 'sound' || !['music', 'effect'].includes(item.soundType))
        refused('Invalid soundType on resource.', { name: item.name });
      soundTypes.set(item.name, item.soundType);
      delete item.soundType;
    }

    if (item.type === 'font') {
      if (path.posix.extname(item.url).toLowerCase() !== '.fnt')
        refused('Expected a local .fnt descriptor.', { name: item.name });
      let itemPath;
      try {
        itemPath = logicalPath(root + '/' + item.url);
      } catch {
        refused('Invalid local font path.', { name: item.name });
      }
      const rawFont = read(itemPath).bytes.toString('utf8');
      const pageFiles = extractBitmapFontPages(rawFont, item.name);
      const dir = path.posix.dirname(item.url);
      const resolvedPages = pageFiles.map(file => {
        let pagePath;
        try {
          pagePath = logicalPath((dir === '.' ? '' : dir + '/') + logicalPath(file));
        } catch {
          refused('Bitmap font page must be local and portable.', { name: item.name, file });
        }
        const pageName = '__migrate_font_page_' + pages.length;
        if (names.has(pageName)) refused('Bitmap font page identity collides with RES.', { name: pageName });
        if (![...source.resources, ...pages].some(resource => resource.type === 'image' && resource.url === pagePath)) {
          names.add(pageName);
          pages.push({ name: pageName, type: 'image', url: pagePath });
        }
        return logicalPath(root + '/' + pagePath);
      });
      fontPages.set(item.name, resolvedPages);
      dataTypes.set(item.name, 'font');
      item.type = 'json';
      continue;
    }

    if (Object.hasOwn(DATA_EXTENSIONS, item.type)) {
      const allowed = DATA_EXTENSIONS[item.type];
      if (!allowed.includes(path.posix.extname(item.url).toLowerCase()))
        refused('Unexpected local data file extension.', { name: item.name, url: item.url });
      dataTypes.set(item.name, item.type);
      item.type = 'json';
      continue;
    }

    if (item.type !== 'sheet') continue;
    let sheetFullKey;
    try {
      sheetFullKey = logicalPath(root + '/' + item.url);
    } catch {
      refused('Sprite sheet path must be local and portable.', { name: item.name });
    }
    let atlas;
    try {
      atlas = JSON.parse(
        read(sheetFullKey)
          .bytes.toString('utf8')
          .replace(/^\uFEFF/, '')
      );
    } catch {
      refused('Expected a local JSON sprite sheet.', { name: item.name });
    }
    if (
      !atlas ||
      Object.keys(atlas).some(key => !['file', 'frames', 'meta'].includes(key)) ||
      typeof atlas.file !== 'string' ||
      !atlas.frames ||
      Array.isArray(atlas.frames) ||
      typeof atlas.frames !== 'object'
    )
      refused('Unsupported sprite sheet metadata.', { name: item.name });
    const dir = path.posix.dirname(item.url);
    let pagePath;
    try {
      pagePath = logicalPath((dir === '.' ? '' : dir + '/') + atlas.file);
    } catch {
      refused('Sprite sheet page must be local and portable.', { name: item.name });
    }
    const entries = Object.entries(atlas.frames);
    if (!entries.length || entries.length > 8192) refused('Sprite sheet exceeds frame limits.', { name: item.name });
    const frames = entries.map(([name, f]) => {
      if (!name || name.includes(',') || (item.subkeys?.split(',').includes(name) && aliases.has(name)))
        refused('Invalid sprite sheet subkey.', { name, sheet: sheetFullKey });
      if (
        !f ||
        (f.rotated !== undefined && typeof f.rotated !== 'boolean') ||
        Object.keys(f).some(
          key => !['x', 'y', 'w', 'h', 'offX', 'offY', 'sourceW', 'sourceH', 'rotated', 'scale9grid'].includes(key)
        )
      )
        refused('Unsupported sprite sheet frame.', { name, sheet: sheetFullKey });
      const { x, y, w, h, offX = 0, offY = 0, sourceW = w, sourceH = h, rotated = false } = f;
      if (
        ![x, y, w, h, offX, offY, sourceW, sourceH].every(value => Number.isSafeInteger(value) && value >= 0) ||
        w === 0 ||
        h === 0 ||
        offX + w > sourceW ||
        offY + h > sourceH
      )
        refused('Invalid sprite sheet region or trim.', { name, sheet: sheetFullKey });
      const frameGrid = parseScale9Grid(f.scale9grid, { sheet: item.name, frame: name });
      return {
        name,
        x,
        y,
        width: w,
        height: h,
        sourceWidth: sourceW,
        sourceHeight: sourceH,
        offsetX: offX,
        offsetY: offY,
        ...(rotated ? { rotated: true } : {}),
        ...(frameGrid ? { scale9Grid: frameGrid } : {})
      };
    });
    const subkeys = item.subkeys === undefined || item.subkeys === '' ? [] : item.subkeys.split(',');
    if (new Set(subkeys).size !== subkeys.length) refused('Duplicate sheet subkey.', { name: item.name });
    for (const name of subkeys) {
      if (names.has(name) || aliases.has(name) || !frames.some(frame => frame.name === name))
        refused('Ambiguous or missing sheet subkey.', { name, sheet: sheetFullKey });
      aliases.set(name, item.name);
    }
    const page = '__migrate_sheet_page_' + sheets.length;
    if (names.has(page)) refused('Sheet page name collides with RES.', { name: page });
    names.add(page);
    pages.push({ name: page, type: 'image', url: pagePath });
    sheets.push({ name: item.name, page, frames, subkeys });
    item.type = 'json';
    delete item.subkeys;
  }

  for (const group of source.groups) {
    if (!group || typeof group.name !== 'string' || typeof group.keys !== 'string')
      refused('Invalid RES group declaration.');
    group.keys =
      group.keys === ''
        ? ''
        : group.keys
            .split(',')
            .map(key => aliases.get(key) ?? key)
            .join(',');
  }
  source.resources.push(...pages);
  const normalized = planLegacyResourceManifestConversion(JSON.stringify(source), root);
  if (!normalized.plan) refused('The extended RES declaration is outside this profile.', normalized.report.diagnostics);
  const plan = normalized.plan;
  const resources = plan.resources.map(item => ({
    ...item,
    ...(dataTypes.has(item.name) ? { type: dataTypes.get(item.name) } : {}),
    ...(scaleGrids.has(item.name) ? { scale9Grid: scaleGrids.get(item.name) } : {}),
    ...(soundTypes.has(item.name) ? { soundType: soundTypes.get(item.name) } : {}),
    ...(fontPages.has(item.name) && fontPages.get(item.name).length > 1 ? { pages: fontPages.get(item.name) } : {})
  }));
  return { plan: { ...plan, resources }, ...(sheets.length ? { sheets } : {}) };
}
