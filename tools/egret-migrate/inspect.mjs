// SPDX-License-Identifier: Apache-2.0
import { inferSourceOrder } from './source-order.mjs';
import { classicFamily } from './compatibility.mjs';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fingerprintFile, logicalPath } from '../lib/file-identity.mjs';
import { inspectClassicInventory, inspectHtmlBootstrap } from './intake.mjs';
import { discoverLegacySkins } from './exml.mjs';
import { isEraserProfile, inspectEraserLobby } from './lobby-profile.mjs';
import { planBones7 } from './bones7.mjs';
import { convertDragonBones } from './dragonbones.mjs';
import { discoverExtraResourceItems, mergeResourceManifestTexts, planMigratedResources } from './legacy-assets.mjs';

export const hash = data => createHash('sha256').update(data).digest('hex');
export const json = value => JSON.stringify(value, null, 2) + '\n';
export const profile = 'egret-5.2-classic-web-2d';
const defaultSourceLimit = 512;
export const supportedModules = new Set([
  'egret',
  'game',
  'res',
  'assetsmanager',
  'promise',
  'eui',
  'dragonBones',
  'tween',
  'socket',
  'particle'
]);
const scaleModes = {
  showAll: 'contain',
  noBorder: 'cover',
  exactFit: 'stretch',
  fixedWidth: 'fixedWidth',
  fixedHeight: 'fixedHeight',
  fixedNarrow: 'fixedNarrow',
  fixedWide: 'fixedWide'
};

export function refuse(code, message, details) {
  throw Object.assign(new Error(message), { code, details });
}

function resolveSourceLimit(options) {
  if (options?.maxSources === undefined) return defaultSourceLimit;
  if (!Number.isInteger(options.maxSources) || options.maxSources < 1 || options.maxSources > 4095)
    refuse('MIGRATE_ARGUMENTS', '--max-sources must be an integer between 1 and 4095.');
  return options.maxSources;
}

export function readProjectFile(owner, key, maxBytes) {
  let identity;
  try {
    if (maxBytes !== undefined && fs.lstatSync(path.join(owner, logicalPath(key))).size > maxBytes) {
      throw new RangeError('Input exceeds the profile file size limit');
    }
    identity = fingerprintFile(owner, key);
  } catch (error) {
    const missing = !fs.existsSync(path.join(owner, key));
    refuse('MIGRATE_INPUT_FILE', 'Missing input or invalid project file identity.', {
      path: key,
      reason: missing
        ? 'The project has no such file. Where manifest.json names it, the manifest is older than the project.'
        : error.message
    });
  }
  if (maxBytes !== undefined && identity.bytes > maxBytes) {
    refuse('MIGRATE_INPUT_FILE', 'Input exceeds the profile file size limit.', { path: key });
  }
  const bytes = fs.readFileSync(path.join(owner, key));
  if (identity.sha256 !== hash(bytes))
    refuse('MIGRATE_INPUT_CHANGED', 'Project input changed while it was read.', { path: key });
  return { identity, bytes };
}

function readJSON(read, key) {
  const text = read(key)
    .bytes.toString('utf8')
    .replace(/^\uFEFF/, '');
  try {
    return JSON.parse(text);
  } catch {
    refuse('MIGRATE_INPUT_JSON', 'Expected a JSON document.', { path: key });
  }
}

// Preserve unambiguous solid colors only. Never transfer author CSS, URLs or expressions
// to the new page. Player paint covers the body and the body covers the root.
function classicBackground(html, player) {
  const page = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '');
  const colors = new Map();
  function apply(selector, declarations) {
    for (const field of declarations.split(';')) {
      const rule = field.trim();
      if (!/^background\b/i.test(rule)) continue;
      const color = /^background(?:-color)?\s*:\s*#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(rule)?.[1];
      if (!color) return false;
      const digits = color.length === 3 ? [...color].map(c => c + c).join('') : color;
      colors.set(selector, Number.parseInt(digits, 16));
    }
    return true;
  }
  for (const [, source] of page.matchAll(/<style(?:\s+type\s*=\s*["']text\/css["'])?\s*>([\s\S]*?)<\/style\s*>/gi)) {
    const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
    if (/[@\\'"]/.test(css)) return;
    for (const block of css.split('}')) {
      if (!block.trim()) continue;
      const parts = block.split('{');
      if (parts.length !== 2) return;
      for (const selector of parts[0].split(',')) {
        const key = selector.trim();
        if (['html', 'body', '.egret-player'].includes(key) && !apply(key, parts[1])) return;
      }
    }
  }
  for (const [, tag, attrs] of page.matchAll(/<(html|body)\b([^>]*)>/gi)) {
    const inline = /(?:^|\s)style\s*=\s*(["'])(.*?)\1/is.exec(attrs)?.[2];
    if (inline && !apply(tag.toLowerCase(), inline)) return;
  }
  if (!apply('.egret-player', player.get('style') ?? '')) return;
  if (!colors.size) return;
  const pageColor = colors.get('body') ?? colors.get('html');
  return {
    ...(pageColor !== undefined ? { page: pageColor } : {}),
    ...(colors.has('.egret-player') ? { player: colors.get('.egret-player') } : {})
  };
}

function readStage(html) {
  const tags = [...html.matchAll(/<div\b[^>]*>/gi)].map(
    ([tag]) =>
      new Map([...tag.matchAll(/([\w-]+)\s*=\s*(["'])(.*?)\2/gs)].map(([, key, , value]) => [key.toLowerCase(), value]))
  );
  const players = tags.filter(tag => tag.get('class')?.split(/\s+/).includes('egret-player'));
  if (players.length !== 1) refuse('MIGRATE_ENTRY', 'Expected one classic egret-player bootstrap.');
  const player = players[0];
  const cssBackground = classicBackground(html, player);
  const entry = player.get('data-entry-class');
  const width = Number(player.get('data-content-width'));
  const height = Number(player.get('data-content-height'));
  const scaleMode = player.get('data-scale-mode') ?? 'showAll';
  const orientation = player.get('data-orientation')?.trim();
  const rawFrameRate = player.get('data-frame-rate');
  const frameRate = rawFrameRate !== undefined ? Number(rawFrameRate) : undefined;
  if (
    !/^[A-Za-z_$][\w$]*$/.test(entry ?? '') ||
    ![width, height].every(size => Number.isInteger(size) && size > 0 && size <= 8192) ||
    !Object.hasOwn(scaleModes, scaleMode) ||
    (frameRate !== undefined && (!Number.isInteger(frameRate) || frameRate < 1 || frameRate > 240))
  )
    refuse('MIGRATE_ENTRY', 'The entry class, fixed stage size or scale mode is outside this profile.');
  return {
    entry,
    width,
    height,
    fit: scaleModes[scaleMode],
    ...(['portrait', 'landscape', 'landscapeFlipped'].includes(orientation) ? { orientation } : {}),
    // Older consumers and non-DOM hosts still use the solid clear.
    ...(cssBackground ? { clearColor: cssBackground.player ?? cssBackground.page, cssBackground } : {}),
    ...(frameRate !== undefined ? { frameRate } : {})
  };
}

function readSourceOrder(read, configured, limit) {
  const scriptList = configured ?? readJSON(read, 'manifest.json')?.game;
  if (!Array.isArray(scriptList) || scriptList.length === 0 || scriptList.length > limit) {
    refuse('MIGRATE_SOURCE_ORDER', 'A classic manifest or an explicit ordered source list is required.');
  }
  const sources = scriptList.map(script => {
    const prefix = configured ? 'src/' : 'bin-debug/';
    const extension = configured ? '.ts' : '.js';
    if (typeof script !== 'string' || !script.startsWith(prefix) || !script.endsWith(extension)) {
      refuse('MIGRATE_SOURCE_ORDER', 'A script is outside the admitted source order.', { script });
    }
    try {
      logicalPath(script);
    } catch {
      refuse('MIGRATE_SOURCE_ORDER', 'Expected a portable source path.', { script });
    }
    const source = configured ? script : 'src/' + script.slice(prefix.length, -extension.length) + '.ts';
    if (source.endsWith('.d.ts')) refuse('MIGRATE_SOURCE_ORDER', 'Expected executable TypeScript source.', { script });
    return source;
  });
  if (new Set(sources.map(source => source.toLowerCase())).size !== sources.length) {
    refuse('MIGRATE_SOURCE_ORDER', 'Source paths must be unique across platforms.');
  }
  return sources.map(source => read(source).identity);
}

function recordInputs(owner, files, read, selection) {
  for (const name of fs.readdirSync(owner)) if (/^(?:LICENSE|NOTICE|COPYING)(?:\.(?:md|txt))?$/i.test(name)) read(name);
  const inputs = [...files.values()]
    .map(file => file.identity)
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { ...selection, inputs, inputSha256: hash(JSON.stringify(inputs)) };
}

function autoDiscoverDragonBonesPairs(plan, read) {
  const skeletons = [];
  const atlases = [];
  const imagesByPath = new Map();
  for (const item of plan.resources) {
    const sourcePath = plan.files[item.fileIndex].sourcePath;
    if (item.type === 'image') {
      imagesByPath.set(sourcePath, item.name);
    } else if (item.type === 'json') {
      let parsed;
      try {
        parsed = JSON.parse(
          read(sourcePath)
            .bytes.toString('utf8')
            .replace(/^\uFEFF/, '')
        );
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      if (Array.isArray(parsed.armature) && typeof parsed.version === 'string') {
        skeletons.push({ name: item.name, sourcePath, data: parsed });
      } else if (Array.isArray(parsed.SubTexture) && typeof parsed.imagePath === 'string') {
        atlases.push({ name: item.name, sourcePath, data: parsed });
      }
    }
  }
  const pairs = [];
  const usedAtlases = new Set();
  for (const ske of skeletons) {
    const skeStem = ske.sourcePath.replace(/(?:_ske)?\.json$/i, '');
    const candidates = atlases.filter(a => !usedAtlases.has(a.name));
    const byPath = candidates.filter(a => a.sourcePath.replace(/(?:_tex)?\.json$/i, '') === skeStem);
    const matches = byPath.length ? byPath : candidates.filter(a => ske.data.name && a.data.name === ske.data.name);
    const matched =
      matches.length === 1 ? matches[0] : skeletons.length === 1 && candidates.length === 1 ? candidates[0] : undefined;
    if (!matched)
      refuse('MIGRATE_BONES_MANIFEST', 'Review the unmatched or ambiguous skeleton and supply --bones.', {
        skeleton: ske.name
      });
    let expectedPage;
    try {
      expectedPage = logicalPath(path.posix.dirname(matched.sourcePath) + '/' + logicalPath(matched.data.imagePath));
    } catch {
      refuse('MIGRATE_BONES_MANIFEST', 'Expected a local atlas page for ' + ske.name + '.');
    }
    const texture = imagesByPath.get(expectedPage);
    if (!texture)
      refuse('MIGRATE_BONES_MANIFEST', 'Review the missing page for ' + ske.name + ' and supply --bones.', {
        expectedPage
      });
    usedAtlases.add(matched.name);
    pairs.push({ skeleton: ske.name, atlas: matched.name, texture });
  }
  return {
    pairs,
    hasCandidates: Boolean(
      skeletons.length ||
        atlases.length ||
        plan.files.some(file => /(?:_(?:ske|tex)\.json|\.dbbin)$/i.test(file.sourcePath))
    )
  };
}

function findResManifestPaths(owner, resourceRoot) {
  const absRoot = path.join(owner, resourceRoot);
  if (!fs.existsSync(absRoot) || !fs.lstatSync(absRoot).isDirectory()) return [];
  const found = [];
  const stack = [resourceRoot];
  while (stack.length) {
    const cur = stack.pop();
    for (const entry of fs.readdirSync(path.join(owner, cur), { withFileTypes: true })) {
      const key = logicalPath(cur + '/' + entry.name);
      if (entry.isDirectory()) stack.push(key);
      else if (entry.isFile() && key.endsWith('.res.json')) found.push(key);
    }
  }
  return found.sort();
}

export function inspectLegacyProject(folder, options = {}, bonesAssets) {
  const owner = path.resolve(folder);
  const limit = resolveSourceLimit(options);
  if (options.autoSourceOrder && (options.sources !== undefined || options.profile !== undefined))
    refuse('MIGRATE_ARGUMENTS', 'Choose either automatic order, an explicit source list or a project profile.');
  const files = new Map();
  const read = (key, maxBytes) => {
    if (files.has(key)) return files.get(key);
    const result = readProjectFile(owner, key, isEraserProfile(options.profile) ? 1024 * 1024 : maxBytes);
    files.set(key, result);
    return result;
  };
  if (options.profile !== undefined) {
    if (!isEraserProfile(options.profile)) refuse('MIGRATE_ARGUMENTS', 'Unknown migration profile.');
    if (['sources', 'resources', 'theme', 'bones'].some(name => options[name] !== undefined)) {
      refuse('MIGRATE_ARGUMENTS', 'The lobby profile selects its own sources, theme and resources.');
    }
    const selection = inspectEraserLobby({
      profile: options.profile,
      read,
      readJSON: key => readJSON(read, key),
      readStage
    });
    return recordInputs(owner, files, read, selection);
  }
  const properties = readJSON(read, 'egretProperties.json');
  if (classicFamily(properties) === '5.3') {
    let metadataBytes = 0;
    const readMetadata = key => {
      const file = read(key, 16 * 1024 * 1024);
      metadataBytes += file.identity.bytes;
      if (metadataBytes > 64 * 1024 * 1024)
        refuse('MIGRATE_INVENTORY_LIMIT', 'The selected inventory declarations exceed 64 MiB.');
      return readJSON(read, key);
    };
    const { inventory, issues } = inspectClassicInventory(
      owner,
      properties,
      options,
      readMetadata,
      supportedModules,
      limit
    );
    const declaration = {
      schemaVersion: 1,
      profile: 'egret-5.3-classic-web-2d',
      engineVersion: properties.engineVersion,
      compilerVersion: properties.compilerVersion,
      modules: (Array.isArray(properties.modules) ? properties.modules : []).map(item => item?.name ?? null)
    };
    try {
      const html = read('index.html', 1024 * 1024).bytes.toString('utf8');
      inventory.htmlBootstrap = inspectHtmlBootstrap(html, inventory.scripts);
      if (inventory.htmlBootstrap.requiresReview) issues.push('MIGRATE_HTML_BOOTSTRAP');
      declaration.stage = readStage(html);
    } catch (error) {
      if (error.code !== 'MIGRATE_ENTRY' && error.code !== 'MIGRATE_INPUT_FILE') throw error;
      issues.push(error.code);
    }
    const capturedDiagnostics = [];
    if (!issues.length) {
      try {
        const selected = inspectClassic(owner, properties, options, read, true, limit, bonesAssets);
        for (const source of inventory.scripts.declarations) read(source);
        if (fs.readdirSync(owner).includes('tsconfig.json')) read('tsconfig.json');
        return recordInputs(owner, files, read, {
          ...selected,
          inventory,
          conversion: { status: 'eligible', reasons: [] }
        });
      } catch (error) {
        if (
          ![
            'MIGRATE_ENTRY',
            'MIGRATE_SOURCE_ORDER',
            'MIGRATE_RES_UNSUPPORTED',
            'MIGRATE_BONES_MANIFEST',
            'MIGRATE_EXML_UNSUPPORTED',
            'MIGRATE_THEME_UNSUPPORTED',
            'MIGRATE_DRAGONBONES_UNSUPPORTED'
          ].includes(error.code)
        )
          throw error;
        issues.push(error.code);
        capturedDiagnostics.push({
          code: error.code,
          message: error.message,
          ...(error.details && typeof error.details === 'object' ? { details: error.details } : {})
        });
      }
    }
    return recordInputs(owner, files, read, {
      ...declaration,
      inventory,
      conversion: {
        status: 'review-required',
        reasons: [...new Set(issues)].sort(),
        ...(capturedDiagnostics.length ? { diagnostics: capturedDiagnostics } : {})
      }
    });
  }
  return recordInputs(owner, files, read, inspectClassic(owner, properties, options, read, false, limit, bonesAssets));
}

function inspectClassic(owner, properties, options, read, classic53, limit, bonesAssets) {
  const family = classicFamily(properties);
  const wing5015 = family === 'wing-5.0.15';
  const classic51 = family === '5.1';
  if (family === 'unrecognized') {
    refuse(
      'MIGRATE_VERSION_UNSUPPORTED',
      'Expected matched Egret 5.1.7 or 5.1.9 declarations, Egret 5.2.x declarations, matched Egret 5.3.x declarations or the 5.0.15 Wing project format.'
    );
  }
  const modules = Array.isArray(properties.modules) ? properties.modules : [];
  const unsupported = modules.filter(
    module =>
      !supportedModules.has(module?.name) ||
      (module.path !== undefined &&
        module.path !== '${EGRET_DEFAULT}' &&
        !(wing5015 && module.name === 'promise' && module.path === './promise') &&
        !(module.name === 'particle' && ['./libs/particle', './particle'].includes(module.path)))
  );
  if (!modules.some(module => module?.name === 'egret') || unsupported.length) {
    refuse('MIGRATE_MODULE_UNSUPPORTED', 'A module requires an explicit migration rule.', {
      modules: unsupported.map(module => module?.name)
    });
  }
  const stage = readStage(read('index.html').bytes.toString('utf8'));
  const sourceOrderPlan =
    options.autoSourceOrder && !classic53 && !fs.readdirSync(owner).some(name => name.toLowerCase() === 'manifest.json')
      ? inferSourceOrder(owner, read, limit, options.typescript)
      : undefined;
  const sources = readSourceOrder(read, sourceOrderPlan?.ordered ?? options.sources, limit);
  const manifest = options.resources ?? 'resource/default.res.json';
  const resourceRoot = path.posix.dirname(manifest);

  let manifestText;
  let admittedConfigs;
  if (options.mergeManifests) {
    const allManifests = findResManifestPaths(owner, resourceRoot);
    if (!allManifests.includes(manifest)) allManifests.unshift(manifest);
    else {
      allManifests.splice(allManifests.indexOf(manifest), 1);
      allManifests.unshift(manifest);
    }
    manifestText = mergeResourceManifestTexts(
      allManifests.map(p => ({ path: p, text: read(p).bytes.toString('utf8') }))
    );
    if (allManifests.length > 1) admittedConfigs = allManifests;
  } else {
    manifestText = read(manifest).bytes.toString('utf8');
  }

  let extraItems = [];
  if (Array.isArray(options.extraAssets) && options.extraAssets.length) {
    const parsed = JSON.parse(manifestText.replace(/^\uFEFF/, ''));
    const existingUrls = new Set((parsed.resources ?? []).map(r => String(r.url ?? '').toLowerCase()));
    const existingNames = new Set((parsed.resources ?? []).map(r => String(r.name ?? '')));
    extraItems = discoverExtraResourceItems(owner, resourceRoot, options.extraAssets, existingUrls, existingNames);
  }

  const result = planMigratedResources(manifestText, resourceRoot, read, { extraItems });
  for (const file of result.plan.files) read(file.sourcePath);
  const hasModule = name => modules.some(module => module.name === name);
  // What converts but is not drawn as the original drew it; reported, never stored in the project.
  const findings = [];
  const theme = hasModule('eui')
    ? discoverLegacySkins(read, options.theme ?? 'resource/default.thm.json', {
        maxSkins: Math.max(512, limit),
        scripts: sources,
        typescript: options.typescript,
        findings
      })
    : undefined;
  let bones;
  const discovered =
    hasModule('dragonBones') && options.autoBones && options.bones === undefined
      ? autoDiscoverDragonBonesPairs(result.plan, read)
      : undefined;
  // Templates often declare the SDK without shipping a skeleton. An explicit mapping, a
  // partial atlas or a script referencing the namespace still requires normal validation.
  const dormant =
    discovered &&
    !discovered.hasCandidates &&
    !sources.some(item => /dragonBones|\.dbbin\b/i.test(read(item.path).bytes.toString('utf8')));
  const resolvedBonePairs = options.bones ?? discovered?.pairs;
  if (!dormant && (hasModule('dragonBones') || resolvedBonePairs !== undefined)) {
    if (!Array.isArray(resolvedBonePairs) || !resolvedBonePairs.length || resolvedBonePairs.length > 128)
      refuse(
        'MIGRATE_BONES_MANIFEST',
        'Supply a bounded DragonBones resource-name mapping with --bones or --auto-bones.'
      );
    const used = new Set();
    const resourceOf = (name, type) => {
      const resource = result.plan.resources.find(item => item.name === name && item.type === type);
      if (!resource) refuse('MIGRATE_BONES_MANIFEST', 'The mapping must name declared RES resources.', { name, type });
      return result.plan.files[resource.fileIndex].sourcePath;
    };
    const occupied = new Set(result.plan.files.map(f => f.destinationPath.toLowerCase()));
    bones = resolvedBonePairs.map((pair, index) => {
      if (
        !pair ||
        Array.isArray(pair) ||
        Object.keys(pair).some(
          key => !['atlas', 'skeleton', 'texture', 'allowRenamedPage', 'compatibilityOnly'].includes(key)
        ) ||
        !['atlas', 'skeleton', 'texture'].every(key => typeof pair[key] === 'string') ||
        (pair.compatibilityOnly !== undefined && pair.compatibilityOnly !== true) ||
        (pair.allowRenamedPage !== undefined && pair.allowRenamedPage !== true)
      )
        refuse('MIGRATE_BONES_MANIFEST', 'Expected a skeleton, atlas and texture RES name.');
      const skeletonPath = resourceOf(pair.skeleton, 'json');
      const atlasPath = resourceOf(pair.atlas, 'json');
      const texturePath = resourceOf(pair.texture, 'image');
      for (const key of [skeletonPath, atlasPath]) {
        if (used.has(key))
          refuse('MIGRATE_BONES_MANIFEST', 'A converted JSON path may be selected only once.', { key });
        used.add(key);
      }
      const atlas = readJSON(read, atlasPath);
      let expectedPage;
      try {
        expectedPage = logicalPath(path.posix.dirname(atlasPath) + '/' + logicalPath(atlas.imagePath));
      } catch {
        refuse('MIGRATE_BONES_MANIFEST', 'The atlas must declare a local page.', { atlasPath });
      }
      if (expectedPage !== texturePath && !pair.allowRenamedPage)
        refuse(
          'MIGRATE_BONES_MANIFEST',
          'Mapped texture does not match the authored atlas page. A known rename requires allowRenamedPage.',
          { atlasPath, texturePath, expectedPage }
        );
      const skeleton = readJSON(read, skeletonPath);
      const descriptor = convertDragonBones(skeleton, atlas, { file: skeletonPath, findings });
      const { bytes: png } = read(texturePath);
      if (
        png.length < 24 ||
        png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
        png.toString('ascii', 12, 16) !== 'IHDR' ||
        png.readUInt32BE(16) !== descriptor.atlas.width ||
        png.readUInt32BE(20) !== descriptor.atlas.height
      )
        refuse('MIGRATE_BONES_MANIFEST', 'Expected a PNG atlas matching the declared dimensions.', { texturePath });
      return {
        ...pair,
        skeletonPath,
        atlasPath,
        texturePath,
        ...(expectedPage === texturePath ? {} : { originalPage: expectedPage }),
        playback: pair.compatibilityOnly
          ? { mode: 'compat', reason: 'Explicit compatibilityOnly mapping' }
          : planBones7({
              skeleton,
              atlas,
              descriptor,
              index,
              occupied,
              assets: bonesAssets,
              page: result.plan.files.find(f => f.sourcePath === texturePath).destinationPath
            }),
        descriptor
      };
    });
  }
  return {
    schemaVersion: 1,
    profile: wing5015
      ? 'egret-5.0.15-classic-web-2d'
      : classic51
        ? `egret-${properties.engineVersion}-classic-web-2d`
        : classic53
          ? 'egret-5.3-classic-web-2d'
          : profile,
    engineVersion: wing5015 ? properties.egret_version : properties.engineVersion,
    ...(wing5015 ? {} : { compilerVersion: properties.compilerVersion }),
    modules: modules.map(module => module.name),
    stage,
    sources,
    ...(sourceOrderPlan ? { sourceOrderPlan } : {}),
    manifest,
    ...(admittedConfigs ? { admittedConfigs } : {}),
    resources: result.plan,
    ...(result.sheets === undefined ? {} : { sheets: result.sheets }),
    ...(theme === undefined ? {} : { theme }),
    ...(bones === undefined ? {} : { bones }),
    ...(dormant ? { dormantModules: ['dragonBones'] } : {}),
    ...(findings.length ? { findings } : {})
  };
}
