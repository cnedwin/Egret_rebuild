// SPDX-License-Identifier: Apache-2.0
// Collect-all static migration readiness & API/EXML/RES gap analyzer (`egret-migrate gap-report`).
// Requires NO proprietary Egret 5 compiler: scans all TypeScript sources, EXML skins, RES manifests, and DragonBones triples in one pass,
// emitting exact `file:line:column`, `suggestedAction`, and `egret7Equivalent` guidance for AI coding agents.
import fs from 'node:fs';
import path from 'node:path';
import { logicalPath } from '../lib/file-identity.mjs';
import { compileExml } from './exml.mjs';
import { planMigratedResources, mergeResourceManifestTexts } from './legacy-assets.mjs';
import { convertDragonBones } from './dragonbones.mjs';
import { readProjectFile, supportedModules } from './inspect.mjs';

const SUPPORTED_EGRET_MEMBERS = new Set([
  'DisplayObject',
  'DisplayObjectContainer',
  'Sprite',
  'Shape',
  'Bitmap',
  'BitmapFillMode',
  'TextField',
  'BitmapText',
  'BitmapFont',
  'Texture',
  'BitmapData',
  'SpriteSheet',
  'RenderTexture',
  'MovieClip',
  'MovieClipData',
  'MovieClipDataFactory',
  'Graphics',
  'Point',
  'Rectangle',
  'Matrix',
  'Event',
  'EventDispatcher',
  'TouchEvent',
  'TextEvent',
  'FocusEvent',
  'TimerEvent',
  'ProgressEvent',
  'IOErrorEvent',
  'EventPhase',
  'Timer',
  'Tween',
  'Ease',
  'Sound',
  'SoundChannel',
  'HttpRequest',
  'HttpMethod',
  'HttpResponseType',
  'URLLoader',
  'URLRequest',
  'URLVariables',
  'URLLoaderDataFormat',
  'URLRequestMethod',
  'URLRequestHeader',
  'WebSocket',
  'ImageLoader',
  'ByteArray',
  'Endian',
  'ColorMatrixFilter',
  'BlurFilter',
  'GlowFilter',
  'DropShadowFilter',
  'BitmapFilterQuality',
  'BlendMode',
  'GradientType',
  'CapsStyle',
  'JointStyle',
  'HorizontalAlign',
  'VerticalAlign',
  'TextFieldType',
  'TextFieldInputType',
  'HtmlTextParser',
  'StageScaleMode',
  'OrientationMode',
  'RuntimeType',
  'Capabilities',
  'MainContext',
  'HashObject',
  'IHashObject',
  'ExternalInterface',
  'localStorage',
  'callLater',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'getTimer',
  'startTick',
  'stopTick',
  'ticker',
  'lifecycle',
  'registerClass',
  'getDefinitionByName',
  'getQualifiedClassName',
  'getQualifiedSuperclassName',
  'registerImplementation',
  'getImplementation',
  'is',
  'createMap',
  'log',
  'warn',
  'error'
]);

const SUPPORTED_EUI_MEMBERS = new Set([
  'Component',
  'Skin',
  'Group',
  'UILayer',
  'DataGroup',
  'List',
  'TabBar',
  'ViewStack',
  'Panel',
  'Scroller',
  'ItemRenderer',
  'Image',
  'Rect',
  'Label',
  'EditableText',
  'TextInput',
  'BitmapLabel',
  'Button',
  'ToggleButton',
  'CheckBox',
  'ToggleSwitch',
  'RadioButton',
  'RadioButtonGroup',
  'Range',
  'SliderBase',
  'HSlider',
  'VSlider',
  'ScrollBarBase',
  'HScrollBar',
  'VScrollBar',
  'ProgressBar',
  'ArrayCollection',
  'BasicLayout',
  'HorizontalLayout',
  'VerticalLayout',
  'TileLayout',
  'ScrollPolicy',
  'Direction',
  'Theme',
  'Watcher',
  'Binding',
  'UIEvent',
  'ItemTapEvent',
  'CollectionEvent',
  'CollectionEventKind',
  'PropertyEvent',
  'registerCustomComponent',
  'registerPrecompiledSkins'
]);

const SUPPORTED_RES_MEMBERS = new Set([
  'loadConfig',
  'loadGroup',
  'isGroupLoaded',
  'createGroup',
  'getGroupByName',
  'hasRes',
  'getRes',
  'getResAsync',
  'getResByUrl',
  'destroyRes',
  'setMaxLoadingThread',
  'addEventListener',
  'removeEventListener',
  'ResourceEvent',
  'ResourceItem',
  'profile'
]);

const SUPPORTED_DB_MEMBERS = new Set(['EgretFactory', 'EventObject', 'ArmatureDisplay', 'EgretArmatureDisplay']);
const SUPPORTED_PARTICLE_MEMBERS = new Set(['ParticleSystem', 'GravityParticleSystem']);

const API_SUGGESTIONS = Object.freeze({
  'egret.Geolocation': {
    action: 'Replace with standard browser `navigator.geolocation` via a host service adapter.',
    egret7Equivalent: 'navigator.geolocation'
  },
  'egret.DeviceOrientation': {
    action: 'Replace with standard browser `DeviceOrientationEvent` listener.',
    egret7Equivalent: "window.addEventListener('deviceorientation', ...)"
  },
  'egret.Motion': {
    action: 'Replace with standard browser `DeviceMotionEvent` listener.',
    egret7Equivalent: "window.addEventListener('devicemotion', ...)"
  },
  'egret.Video': {
    action: 'Migrate full-screen/inline video playback to `@egret/engine/web/video` (`createBrowserVideo`).',
    egret7Equivalent: '@egret/engine/web/video'
  },
  'egret.CustomFilter': {
    action:
      'Custom WebGL1 GLSL fragment shaders from Egret 5 cannot run directly on WebGL2/WebGPU; port to `RenderEffect2D` or `SharedMaterial2D`.',
    egret7Equivalent: 'DisplayObject.renderEffect / createSharedMaterial2D'
  }
});

function walkDirFiles(owner, subDir) {
  const abs = path.join(owner, subDir);
  if (!fs.existsSync(abs) || !fs.lstatSync(abs).isDirectory()) return [];
  const found = [];
  const stack = [subDir];
  while (stack.length) {
    const cur = stack.pop();
    for (const entry of fs.readdirSync(path.join(owner, cur), { withFileTypes: true })) {
      let key;
      try {
        key = logicalPath(cur + '/' + entry.name);
      } catch {
        continue;
      }
      if (entry.isDirectory()) stack.push(key);
      else if (entry.isFile()) found.push(key);
    }
  }
  return found.sort();
}

function lineColAt(text, index) {
  let line = 1,
    lineStart = 0;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text[i] === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: index - lineStart + 1 };
}

function stripCommentsKeepNewlines(source) {
  // Replace comments and string contents with spaces (preserving \n) so line:column offsets stay 100% exact!
  const chars = [...source];
  const len = chars.length;
  let i = 0;
  while (i < len) {
    const ch = chars[i];
    if (ch === '/' && chars[i + 1] === '/') {
      chars[i] = ' ';
      chars[i + 1] = ' ';
      i += 2;
      while (i < len && chars[i] !== '\n') {
        if (chars[i] !== '\r') chars[i] = ' ';
        i++;
      }
      continue;
    }
    if (ch === '/' && chars[i + 1] === '*') {
      chars[i] = ' ';
      chars[i + 1] = ' ';
      i += 2;
      while (i < len && !(chars[i] === '*' && chars[i + 1] === '/')) {
        if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
        i++;
      }
      if (i + 1 < len) {
        chars[i] = ' ';
        chars[i + 1] = ' ';
        i += 2;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch;
      i++;
      while (i < len && chars[i] !== q) {
        if (chars[i] === '\\' && i + 1 < len) {
          if (chars[i] !== '\n') chars[i] = ' ';
          if (chars[i + 1] !== '\n') chars[i + 1] = ' ';
          i += 2;
          continue;
        }
        if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
        i++;
      }
      if (i < len) i++;
      continue;
    }
    i++;
  }
  return chars.join('');
}

function scanTypeScriptApiGaps(filePath, rawSource) {
  const masked = stripCommentsKeepNewlines(rawSource);
  const gaps = [];
  const supportedHits = new Set();
  const pattern = /\b(egret|eui|RES|dragonBones|particle|wx|egret3d)\.([A-Za-z_$][\w$]*)/g;
  for (const match of masked.matchAll(pattern)) {
    const ns = match[1];
    const member = match[2];
    const full = `${ns}.${member}`;
    const pos = lineColAt(rawSource, match.index);

    if (ns === 'egret') {
      if (member === 'tween') {
        supportedHits.add('egret.Tween');
        continue;
      }
      if (SUPPORTED_EGRET_MEMBERS.has(member)) {
        if (member === 'ExternalInterface') {
          gaps.push({
            severity: 'adapter-needed',
            category: 'host-bridge',
            symbol: full,
            file: filePath,
            ...pos,
            suggestedAction:
              'Supply `externalChannel` to `launchLegacyWeb` if native/host container bridge calls are active.',
            egret7Equivalent: 'launchLegacyWeb({ externalChannel })'
          });
        } else {
          supportedHits.add(full);
        }
      } else {
        const hint = API_SUGGESTIONS[full];
        gaps.push({
          severity: 'unsupported',
          category: 'api',
          symbol: full,
          file: filePath,
          ...pos,
          suggestedAction:
            hint?.action ??
            `Provide a project binding via \`provideBindings\` or migrate \`${full}\` to its Egret 7 equivalent.`,
          egret7Equivalent: hint?.egret7Equivalent ?? '@egret/engine'
        });
      }
    } else if (ns === 'eui') {
      if (SUPPORTED_EUI_MEMBERS.has(member)) supportedHits.add(full);
      else
        gaps.push({
          severity: 'unsupported',
          category: 'api',
          symbol: full,
          file: filePath,
          ...pos,
          suggestedAction: `Register custom EUI component or replace \`${full}\` with supported EUI controls.`,
          egret7Equivalent: '@egret/migrate eui.*'
        });
    } else if (ns === 'RES') {
      if (SUPPORTED_RES_MEMBERS.has(member)) supportedHits.add(full);
      else
        gaps.push({
          severity: 'unsupported',
          category: 'api',
          symbol: full,
          file: filePath,
          ...pos,
          suggestedAction: `Replace custom RES analyzer/config call \`${full}\` with standard \`RES.getResAsync\` / \`RES.loadGroup\`.`,
          egret7Equivalent: '@egret/engine/resources'
        });
    } else if (ns === 'dragonBones') {
      if (SUPPORTED_DB_MEMBERS.has(member)) supportedHits.add(full);
      else
        gaps.push({
          severity: 'unsupported',
          category: 'api',
          symbol: full,
          file: filePath,
          ...pos,
          suggestedAction: `Use \`dragonBones.EgretFactory.factory\` and \`dragonBones.EventObject\` instead of internal \`${full}\`.`,
          egret7Equivalent: 'dragonBones.EgretFactory / @egret/spine'
        });
    } else if (ns === 'particle') {
      if (SUPPORTED_PARTICLE_MEMBERS.has(member)) supportedHits.add(full);
      else
        gaps.push({
          severity: 'unsupported',
          category: 'api',
          symbol: full,
          file: filePath,
          ...pos,
          suggestedAction: `Migrate custom particle subclass \`${full}\` to \`particle.GravityParticleSystem\` or \`createParticleEmitter\`.`,
          egret7Equivalent: '@egret/engine/particles (createParticleEmitter)'
        });
    } else if (ns === 'wx') {
      gaps.push({
        severity: 'adapter-needed',
        category: 'platform-sdk',
        symbol: full,
        file: filePath,
        ...pos,
        suggestedAction:
          'Guard `wx.*` WeChat mini-game calls behind `typeof wx !== "undefined"` for web builds or target WeChat via `@egret/engine/web/wechat-text-input`.',
        egret7Equivalent: 'egret new --target wechat / web platform guard'
      });
    } else if (ns === 'egret3d') {
      gaps.push({
        severity: 'unsupported',
        category: 'api-3d',
        symbol: full,
        file: filePath,
        ...pos,
        suggestedAction: 'Port legacy Egret3D scenes to Egret 7 `@egret/3d` (`play3d` / `World3D` / `Scene3D`).',
        egret7Equivalent: '@egret/3d (World3D / play3d)'
      });
    }
  }
  return { gaps, supportedHits: [...supportedHits] };
}

/** Generate a comprehensive, collect-all JSON gap report for an Egret 5 project. */
export function generateGapReport(folder, options = {}) {
  const owner = path.resolve(folder);
  const read = (key, maxBytes) => readProjectFile(owner, key, maxBytes);

  const projectIssues = [];
  const exmlIssues = [];
  const assetIssues = [];
  const apiIssues = [];
  const supportedApis = new Set();
  const recommendedFlags = [];
  const discoveredBones = [];

  let properties = {};
  try {
    properties = JSON.parse(
      read('egretProperties.json')
        .bytes.toString('utf8')
        .replace(/^\uFEFF/, '')
    );
  } catch (error) {
    projectIssues.push({
      code: error.code ?? 'MIGRATE_INPUT_FILE',
      file: 'egretProperties.json',
      message: error.message,
      suggestedAction: 'Ensure `egretProperties.json` exists at the project root and contains valid JSON.'
    });
  }

  const modules = Array.isArray(properties.modules) ? properties.modules : [];
  for (const mod of modules) {
    if (!supportedModules.has(mod?.name)) {
      projectIssues.push({
        code: 'MIGRATE_MODULE_UNSUPPORTED',
        file: 'egretProperties.json',
        module: mod?.name,
        message: `Third-party or custom module "${mod?.name}" is not a built-in Egret 5 SDK module.`,
        suggestedAction: `Inline pure-TS helpers into \`src/\` or provide host bindings via \`provideBindings\` for "${mod?.name}".`
      });
    }
  }

  const tsFiles = walkDirFiles(owner, 'src').filter(f => f.endsWith('.ts') && !f.endsWith('.d.ts'));
  if (tsFiles.length > 512 && (!options.maxSources || options.maxSources < tsFiles.length)) {
    recommendedFlags.push('--max-sources', String(Math.min(4095, tsFiles.length + 64)));
  }

  for (const tsFile of tsFiles) {
    const raw = read(tsFile).bytes.toString('utf8');
    const { gaps, supportedHits } = scanTypeScriptApiGaps(tsFile, raw);
    for (const h of supportedHits) supportedApis.add(h);
    apiIssues.push(...gaps);
  }

  const resourceFiles = walkDirFiles(owner, 'resource');
  const exmlFiles = resourceFiles.filter(f => f.endsWith('.exml'));
  // Findings do not block conversion: they say what will not be drawn as the original drew it.
  const findings = [];
  for (const exmlFile of exmlFiles) {
    try {
      const text = read(exmlFile).bytes.toString('utf8');
      compileExml(text, { path: exmlFile, findings });
    } catch (error) {
      exmlIssues.push({
        code: error.code ?? 'MIGRATE_EXML_UNSUPPORTED',
        file: exmlFile,
        line: error.details?.line ?? 1,
        column: error.details?.column ?? 1,
        message: error.message,
        details: error.details,
        suggestedAction:
          'Adjust the unsupported EXML attribute/tag indicated at file:line:column and re-run `gap-report`.'
      });
    }
  }

  const resManifests = resourceFiles.filter(f => f.endsWith('.res.json'));
  if (resManifests.length > 1 && !options.mergeManifests) {
    recommendedFlags.push('--merge-manifests');
  }
  if (modules.some(m => m?.name === 'dragonBones') && !options.bones && !options.autoBones) {
    recommendedFlags.push('--auto-bones');
  }

  for (const resPath of resManifests) {
    try {
      const root = path.posix.dirname(resPath);
      const text = read(resPath).bytes.toString('utf8');
      const planned = planMigratedResources(text, root, read);
      for (const f of planned.plan.files) {
        try {
          read(f.sourcePath);
        } catch (err) {
          assetIssues.push({
            code: 'MIGRATE_RESOURCE_MISSING',
            file: resPath,
            assetPath: f.sourcePath,
            message: err.message,
            suggestedAction: `Restore missing asset "${f.sourcePath}" or remove its stale entry from "${resPath}".`
          });
        }
      }
      // Also check DragonBones candidates inside this manifest
      if (modules.some(m => m?.name === 'dragonBones')) {
        const jsons = planned.plan.resources.filter(r => r.type === 'json');
        const images = planned.plan.resources.filter(r => r.type === 'image');
        for (const r of jsons) {
          const sp = planned.plan.files[r.fileIndex].sourcePath;
          try {
            const parsed = JSON.parse(
              read(sp)
                .bytes.toString('utf8')
                .replace(/^\uFEFF/, '')
            );
            if (Array.isArray(parsed?.armature) && typeof parsed?.version === 'string') {
              const stem = sp.replace(/(?:_ske)?\.json$/i, '');
              const texItem = jsons.find(a => {
                const asp = planned.plan.files[a.fileIndex].sourcePath;
                return asp !== sp && asp.replace(/(?:_tex)?\.json$/i, '') === stem;
              });
              if (texItem) {
                const texSp = planned.plan.files[texItem.fileIndex].sourcePath;
                const texJson = JSON.parse(
                  read(texSp)
                    .bytes.toString('utf8')
                    .replace(/^\uFEFF/, '')
                );
                const expectedPng =
                  typeof texJson.imagePath === 'string' && texJson.imagePath
                    ? path.posix.join(path.posix.dirname(texSp), texJson.imagePath)
                    : stem + '_tex.png';
                const pngItem =
                  images.find(im => planned.plan.files[im.fileIndex].sourcePath === expectedPng) ??
                  images.find(
                    im => planned.plan.files[im.fileIndex].sourcePath.replace(/(?:_tex)?\.png$/i, '') === stem
                  );
                if (pngItem && !discoveredBones.some(b => b.skeleton === r.name)) {
                  discoveredBones.push({ skeleton: r.name, atlas: texItem.name, texture: pngItem.name });
                }
                convertDragonBones(parsed, texJson);
              }
            }
          } catch (dbErr) {
            if (dbErr?.code === 'MIGRATE_DRAGONBONES_UNSUPPORTED') {
              assetIssues.push({
                code: dbErr.code,
                file: sp,
                message: dbErr.message,
                details: dbErr.details,
                suggestedAction:
                  'Re-export this DragonBones rig as rigid-bone region JSON or migrate deformable/IK rigs to `@egret/spine`.'
              });
            }
          }
        }
      }
    } catch (error) {
      assetIssues.push({
        code: error.code ?? 'MIGRATE_RES_UNSUPPORTED',
        file: resPath,
        message: error.message,
        details: error.details,
        suggestedAction: `Fix the invalid or external resource entry in "${resPath}".`
      });
    }
  }

  // Test merged manifests if multiple exist
  if (resManifests.length > 1) {
    try {
      mergeResourceManifestTexts(resManifests.map(p => ({ path: p, text: read(p).bytes.toString('utf8') })));
    } catch (err) {
      assetIssues.push({
        code: err.code ?? 'MIGRATE_RES_UNSUPPORTED',
        file: err.details?.path ?? resManifests[0],
        message: err.message,
        details: err.details,
        suggestedAction:
          'Resolve conflicting duplicate resource names across `.res.json` files before using `--merge-manifests`.'
      });
    }
  }

  const blockingApiCount = apiIssues.filter(i => i.severity === 'unsupported').length;
  const totalBlockers = projectIssues.length + exmlIssues.length + assetIssues.length + blockingApiCount;

  return {
    schemaVersion: 1,
    status: totalBlockers === 0 ? 'ready-to-convert' : 'action-required',
    readyToConvert: totalBlockers === 0,
    summary: {
      engineVersion: properties.engineVersion ?? properties.egret_version ?? null,
      modules: modules.map(m => m?.name).filter(Boolean),
      tsSourceCount: tsFiles.length,
      exmlSkinCount: exmlFiles.length,
      resManifestCount: resManifests.length,
      supportedApiCount: supportedApis.size,
      projectIssueCount: projectIssues.length,
      exmlIssueCount: exmlIssues.length,
      assetIssueCount: assetIssues.length,
      unsupportedApiCount: blockingApiCount,
      adapterNoticeCount: apiIssues.filter(i => i.severity === 'adapter-needed').length
    },
    recommendedConvertFlags: recommendedFlags,
    discoveredBones,
    issues: {
      project: projectIssues,
      exml: exmlIssues,
      assets: assetIssues,
      api: apiIssues
    },
    ...(findings.length ? { findings } : {}),
    supportedApisUsed: [...supportedApis].sort()
  };
}

export function runGapReport(options = {}) {
  return generateGapReport(options.source, options);
}
