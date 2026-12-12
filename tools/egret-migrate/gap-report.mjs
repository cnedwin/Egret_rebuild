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
import { inspectLegacyProject, readProjectFile, supportedModules } from './inspect.mjs';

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
  'MovieClipDataFactory',
  'MovieClipEvent',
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
  'getResourceInfo',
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

const SUPPORTED_DB_MEMBERS = new Set(['EgretFactory', 'EventObject']);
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
  'egret.Graphics': {
    action: 'Create an `egret.Sprite` or `egret.Shape` and draw through its `graphics` property.',
    egret7Equivalent: 'egret.Sprite.graphics'
  },
  'egret.Stage': {
    action: 'Read `this.stage` after `egret.Event.ADDED_TO_STAGE` or use the stage owned by the game.',
    egret7Equivalent: 'egret.MainContext.instance.stage'
  },
  'egret.MovieClipData': {
    action: 'Load the movie data and atlas, then call `generateMovieClipData(name)` on a MovieClipDataFactory.',
    egret7Equivalent: 'egret.MovieClipDataFactory'
  },
  'egret.SoundChannel': {
    action: 'Use the playback channel returned by `sound.play()`.',
    egret7Equivalent: 'egret.Sound.play'
  },
  'egret.tween': {
    action: 'Rewrite classic timeline groups as explicit chains with `egret.Tween.get(target)`.',
    egret7Equivalent: 'egret.Tween / egret.Ease'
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

// Only direct API values count as runtime support. Classic projects also name these
// types in declarations, including interfaces with no JavaScript representation.
const typeNames = new Set([
  'egret.MovieClipData',
  'egret.SoundChannel',
  'egret.Graphics',
  'egret.IHashObject',
  'egret.IEventDispatcher',
  'egret.Stage',
  'eui.IAssetAdapter',
  'eui.IThemeAdapter',
  'RES.PromiseTaskReporter',
  'dragonBones.ArmatureDisplay',
  'dragonBones.EgretArmatureDisplay'
]);
const namespaces = new Set(['egret', 'eui', 'RES', 'dragonBones', 'particle', 'wx', 'egret3d']);
const expressionStarts = new Set([
  'return',
  'throw',
  'case',
  'typeof',
  'void',
  'delete',
  'new',
  'in',
  'of',
  'yield',
  'await',
  'instanceof',
  'else',
  'do'
]);
const controlHeads = new Set(['if', 'while', 'with', 'for', 'switch', 'catch']);

// Keep UTF-16 offsets into the unmodified source. Template text and regexp bodies are data.
// Interpolation expressions are scanned in the same pass, including nested templates.
function* sourceTokens(source) {
  const substitutions = [];
  const parentheses = [];
  const word = /[$_\p{ID_Start}][$_\u200c\u200d\p{ID_Continue}]*/uy;
  const regexp =
    /\/(?:\\[^\r\n\u2028\u2029]|\[(?:\\[^\r\n\u2028\u2029]|[^\]\\\r\n\u2028\u2029])*\]|[^/\\[\r\n\u2028\u2029])+\/[a-z]*/iy;
  const trivia = /(?:\s+|\/\/[^\n\r\u2028\u2029]*|\/\*[\s\S]*?(?:\*\/|$))/y;
  let depth = 0;
  let operand = true;
  let previous;
  for (let i = 0; i < source.length; ) {
    trivia.lastIndex = i;
    if (trivia.test(source)) {
      i = trivia.lastIndex;
      continue;
    }
    const start = i;
    const ch = source[i++];
    const resume = ch === '}' && depth === substitutions.at(-1);
    const grouping = ch === '(' && operand;
    word.lastIndex = regexp.lastIndex = start;
    if (ch === '"' || ch === "'" || ch === '`' || resume) {
      if (resume) substitutions.pop();
      const delimiter = resume ? '`' : ch;
      operand = false;
      while (i < source.length) {
        const c = source[i++];
        if (c === delimiter) break;
        if (c === '\\') i++;
        if (delimiter === '`' && c === '$' && source[i] === '{') {
          substitutions.push(depth);
          i++;
          operand = true;
          break;
        }
      }
    } else if (ch === '/' && operand && regexp.test(source)) {
      i = regexp.lastIndex;
      operand = false;
    } else if (word.test(source)) {
      i = word.lastIndex;
      operand = expressionStarts.has(source.slice(start, i));
    } else {
      if (ch === '{') depth++;
      if (ch === '}') depth--;
      if (ch === '(') parentheses.push(controlHeads.has(previous));
      if ((ch === '?' && source[i] === '.') || ((ch === '+' || ch === '-') && source[i] === ch)) i++;
      operand = ch === ')' ? parentheses.pop() : i === start + 1 && !/[\d.\]}]/.test(ch);
    }
    previous = source.slice(start, i);
    yield { text: previous, start, grouping };
  }
}

const globals = new Set(['window', 'globalThis']);
const declarationHeads = new Set(['let', 'const', 'var', 'private', 'protected', 'public', 'static', 'readonly', '(']);
const literalKey = value =>
  /^(["'`])[$_\p{ID_Start}][$_\p{ID_Continue}]*\1$/u.test(value) ? value.slice(1, -1) : undefined;

function* namespaceUses(source) {
  // Buffer just the tokens ahead of a candidate. Revisit nested accesses, e.g. egret[RES.getRes(key)].
  const tokens = sourceTokens(source);
  const ahead = [];
  function peek(i) {
    while (ahead.length <= i) {
      const token = tokens.next().value;
      if (!token) return;
      ahead.push(token);
    }
    return ahead[i].text;
  }

  let line = 1;
  let lineStart = 0;
  let offset = 0;
  let previous, receiver;
  let groups = 0,
    typeDepth = 0,
    classHead = false;
  const scopes = [];
  const conditionals = [];
  for (let token = tokens.next().value; token; token = ahead.shift() ?? tokens.next().value) {
    let { text: ns, start } = token;
    const before = previous;
    const owner = receiver;
    receiver = before;
    previous = ns;

    // A colon introduces a type only in a declaration. An object value or the second
    // arm of a conditional can refer to a missing constructor at runtime.
    if (ns === 'class' || ns === 'interface') classHead = true;
    if (ns === '{') {
      scopes.push(classHead ? 'class' : '{');
      classHead = false;
    } else if (ns === '(') scopes.push(ns);
    else if (ns === ')' || ns === '}') scopes.pop();
    if (ns === '?' && before !== '?' && !['?', ':'].includes(peek(0))) conditionals.push(scopes.length);
    if (ns === ':' && conditionals.at(-1) === scopes.length) {
      conditionals.pop();
      typeDepth = 0;
    } else if (ns === ':') {
      const slot = scopes.at(-1);
      const parameter = slot === '(' && (owner === ',' || before === '?');
      const field = slot === 'class' && (owner === '{' || owner === ';' || before === '!' || before === '?');
      typeDepth = declarationHeads.has(owner) || parameter || field || before === ')' ? 1 : 0;
    } else if (ns === 'as' || ns === 'implements' || ns === 'satisfies' || (ns === '=' && owner === 'type')) {
      typeDepth = 1;
    } else if (typeDepth && ns === '<') typeDepth++;
    else if (typeDepth > 1 && ns === '>') typeDepth--;
    else if (['=', ';', '{', '}', ')', '?'].includes(ns) || (ns === ',' && typeDepth === 1)) typeDepth = 0;

    // getApi(egret).Video accesses the return value, whereas (egret).Video accesses the namespace.
    const wrapped = groups;
    groups = token.grouping ? groups + 1 : 0;
    let right = 0;
    if (globals.has(ns) && !['.', '?.'].includes(before)) {
      if (peek(0) === '?.') right++;
      if (peek(right) !== '[' || peek(right + 2) !== ']') continue;
      ns = literalKey(peek(right + 1));
      start = ahead[right + 1].start + 1;
      right += 3;
    }
    if (!namespaces.has(ns)) continue;
    if (['.', '?.'].includes(before) && !globals.has(owner)) continue;
    if (peek(right) === '!') right++;
    if (wrapped && peek(right) === 'as' && peek(right + 1) === 'any') right += 2;
    for (let i = 0; i < wrapped && peek(right) === ')'; i++) right++;
    if (peek(right) === '?.' && peek(right + 1) === '[') right++;
    let member;
    if (peek(right) === '[') {
      if (peek(right + 2) === ']') member = literalKey(peek(right + 1));
    } else if (['.', '?.'].includes(peek(right)) && /^[$_\p{ID_Start}]/u.test(peek(right + 1) ?? '')) {
      member = peek(right + 1);
    } else continue;
    if (typeDepth && typeNames.has(ns + '.' + member)) continue;

    // Advance only once through the file, even when many symbols occur on one line.
    while (offset < start) {
      const ch = source[offset++];
      if (ch === '\r' && source[offset] === '\n') offset++;
      if (ch === '\n' || ch === '\r' || ch === '\u2028' || ch === '\u2029') {
        line++;
        lineStart = offset;
      }
    }
    yield { ns, member, line, column: start - lineStart + 1 };
  }
}

function scanTypeScriptApiGaps(filePath, rawSource) {
  const gaps = [];
  const supportedHits = new Set();
  for (const { ns, member, ...pos } of namespaceUses(rawSource)) {
    if (member === undefined) {
      gaps.push({
        severity: 'adapter-needed',
        category: 'dynamic-api',
        symbol: ns + '[*]',
        file: filePath,
        ...pos,
        suggestedAction: 'List the possible keys at this lookup and verify each binding on the target host.',
        egret7Equivalent: 'checkLegacyBindings from @egret/migrate/coverage'
      });
      continue;
    }
    const full = ns + '.' + member;
    if (ns === 'egret') {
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
          'Guard `wx.*` calls behind `typeof wx !== "undefined"` and provide a browser fallback for each platform service.',
        egret7Equivalent: 'Project-specific platform adapter'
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

/** Limit runtime warnings to scripts selected by the project, in execution order. */
export function reviewSelectedApis(sources, read) {
  const issues = [];
  const supported = new Set();
  for (const item of sources) {
    const { gaps, supportedHits } = scanTypeScriptApiGaps(item.path, read(item).toString('utf8'));
    for (const name of supportedHits) supported.add(name);
    for (const gap of gaps) issues.push(gap);
  }
  return {
    status: issues.length ? 'review-required' : 'no-known-gaps',
    supportedApisUsed: [...supported].sort(),
    unsupported: issues.filter(item => item.severity === 'unsupported').length,
    adapterNeeded: issues.filter(item => item.severity === 'adapter-needed').length,
    issues
  };
}

// Scanning the source tree cannot establish the entry, script order or required resources.
// Consult the same admission code as convert, without compiling or running game code.
function checkAdmission(owner, options) {
  try {
    const selected = inspectLegacyProject(owner, options);
    return selected.conversion ?? { status: 'eligible', reasons: [] };
  } catch (error) {
    if (!error.code?.startsWith('MIGRATE_')) throw error;
    const { code, message, details } = error;
    return { status: 'review-required', reasons: [code], diagnostics: [{ code, message, details }] };
  }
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
    for (const gap of gaps) apiIssues.push(gap);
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

  const admission = checkAdmission(owner, options);
  const blockingApiCount = apiIssues.filter(i => i.severity === 'unsupported').length;
  const totalBlockers =
    projectIssues.length + exmlIssues.length + assetIssues.length + blockingApiCount + admission.reasons.length;

  return {
    schemaVersion: 1,
    status: totalBlockers === 0 ? 'ready-to-convert' : 'action-required',
    readyToConvert: totalBlockers === 0,
    admission,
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
