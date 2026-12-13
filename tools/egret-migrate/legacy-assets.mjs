// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { validateClassicBitmapFont } from './compat/bitmap-label.mjs';
import { crc32 } from 'node:zlib';
import { PNG } from 'pngjs';
import { planLegacyResourceManifestConversion } from '../../packages/project/dist/legacy-res-plan.js';
import { logicalPath } from '../lib/file-identity.mjs';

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

/** Normalize old indexed/grayscale/interlaced PNGs offline, retaining an identical RGBA pixel plane. */
export function normalizeLegacyPng(bytes, key) {
  if (
    path.posix.extname(key).toLowerCase() !== '.png' ||
    bytes.length < 29 ||
    bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    bytes.toString('ascii', 12, 16) !== 'IHDR'
  )
    return bytes;
  const recognized = new Set(['IHDR', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM']);
  const convertible = new Set(['PLTE', 'tRNS', 'tEXt', 'iTXt', 'zTXt', 'pHYs', 'tIME', 'bKGD', 'sBIT', 'oFFs']);
  let native = bytes[24] === 8 && [2, 6].includes(bytes[25]) && bytes[26] === 0 && bytes[27] === 0 && bytes[28] === 0;
  const chunks = new Map();
  const colorChunks = [];
  for (let at = 8; at < bytes.length; ) {
    if (bytes.length - at < 12) refused('Malformed legacy PNG chunk framing.', { path: key });
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('ascii', at + 4, at + 8);
    if (length > bytes.length - at - 12) refused('Malformed legacy PNG chunk length.', { path: key });
    if (!recognized.has(type)) {
      if (!convertible.has(type))
        refused('Legacy PNG metadata requires an explicit color or asset conversion.', { path: key, type });
      native = false;
    }
    if (['sRGB', 'gAMA', 'cHRM'].includes(type)) {
      if (chunks.has(type) || crc32(bytes.subarray(at + 4, at + length + 8)) !== bytes.readUInt32BE(at + length + 8))
        refused('Invalid legacy PNG color metadata.', { path: key, type });
      chunks.set(type, bytes.subarray(at + 8, at + 8 + length));
      colorChunks.push(bytes.subarray(at, at + 12 + length));
    }
    at += length + 12;
  }
  const srgb = chunks.get('sRGB'),
    gamma = chunks.get('gAMA'),
    chromaticity = chunks.get('cHRM');
  if (
    (srgb && (srgb.length !== 1 || srgb[0] > 3)) ||
    ((gamma || chromaticity) && !srgb) ||
    (gamma && (gamma.length !== 4 || gamma.readUInt32BE() !== 45455)) ||
    (chromaticity &&
      (chromaticity.length !== 32 ||
        [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000].some(
          (value, i) => chromaticity.readUInt32BE(i * 4) !== value
        )))
  )
    refused('Legacy PNG uses a color profile outside the admitted sRGB subset.', { path: key });
  if (native) return bytes;
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  if (!width || !height || width > 8192 || height > 8192 || width * height > 16777216)
    refused('Legacy PNG exceeds the offline conversion size limit.', { path: key });
  try {
    const source = PNG.sync.read(bytes);
    const encoded = PNG.sync.write(
      { width, height, data: source.data },
      { colorType: 6, inputColorType: 6, bitDepth: 8, inputHasAlpha: true }
    );
    const converted = colorChunks.length
      ? Buffer.concat([encoded.subarray(0, 33), ...colorChunks, encoded.subarray(33)])
      : encoded;
    const checked = PNG.sync.read(converted);
    if (source.width !== checked.width || source.height !== checked.height || !source.data.equals(checked.data))
      refused('Legacy PNG pixel identity could not be preserved.', { path: key });
    return converted;
  } catch (error) {
    if (error?.code === 'MIGRATE_RES_UNSUPPORTED') throw error;
    refused('Legacy PNG could not be normalized losslessly.', { path: key, reason: error.message });
  }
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
        refused('Invalid sprite sheet subkey.', { name });
      if (
        !f ||
        (f.rotated !== undefined && typeof f.rotated !== 'boolean') ||
        Object.keys(f).some(
          key => !['x', 'y', 'w', 'h', 'offX', 'offY', 'sourceW', 'sourceH', 'rotated', 'scale9grid'].includes(key)
        )
      )
        refused('Unsupported sprite sheet frame.', { name });
      const { x, y, w, h, offX = 0, offY = 0, sourceW = w, sourceH = h, rotated = false } = f;
      if (
        ![x, y, w, h, offX, offY, sourceW, sourceH].every(value => Number.isSafeInteger(value) && value >= 0) ||
        w === 0 ||
        h === 0 ||
        offX + w > sourceW ||
        offY + h > sourceH
      )
        refused('Invalid sprite sheet region or trim.', { name });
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
        refused('Ambiguous or missing sheet subkey.', { name });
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
