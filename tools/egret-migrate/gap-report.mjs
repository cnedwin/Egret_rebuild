// SPDX-License-Identifier: Apache-2.0
// Collect-all static migration readiness & API/EXML/RES gap analyzer (`egret-migrate gap-report`).
// Requires NO proprietary Egret 5 compiler: scans all TypeScript sources, EXML skins, RES manifests, and DragonBones triples in one pass,
// emitting exact `file:line:column`, `suggestedAction`, and `egret7Equivalent` guidance for AI coding agents.
import fs from 'node:fs';
import path from 'node:path';
import { logicalPath } from '../lib/file-identity.mjs';
import { TARGET_ENGINE_VERSION } from './compat/versions.mjs';
import { inspectLegacyKtx2 } from './ktx2.mjs';
import { compileExml } from './exml.mjs';
import {
  planMigratedResources,
  mergeResourceManifestTexts,
  normalizeLegacyPng,
  collectAssetUses
} from './legacy-assets.mjs';
import { convertDragonBones } from './dragonbones.mjs';
import { inspectLegacyProject, readProjectFile, supportedModules } from './inspect.mjs';
import { isClassicType, namespaces, reviewUse } from './compatibility.mjs';
import { collectSemanticUses, loadTypeScript, compilerDigest } from './semantic-usage.mjs';
import { sourceTokens } from './ts-transform.mjs';
import { readShaders } from './shaders/project.mjs';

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

const globals = new Set(['window', 'globalThis']);
const declarationHeads = new Set(['let', 'const', 'var', 'private', 'protected', 'public', 'static', 'readonly', '(']);
const literalKey = value =>
  /^(["'`])[$_\p{ID_Start}][$_\p{ID_Continue}]*\1$/u.test(value) ? value.slice(1, -1) : undefined;

function* namespaceUses(source) {
  const aliases = new Map();
  const bindings = [];
  let filterAngles = 0,
    typeBodies = 0;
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

  function bind(name, alias) {
    if (namespaces.has(name) || globals.has(name)) return;
    if (bindings.length) bindings.at(-1).push([name, aliases.get(name)]);
    if (alias) aliases.set(name, alias);
    else aliases.delete(name);
  }

  function captureAlias(name, namespace, fixed, end) {
    bind(name, { namespace, certain: fixed && [undefined, ';', ',', '}', 'new'].includes(peek(end)) });
  }

  // Scan a flat binding pattern before entering the braces so its names belong to the outer block.
  function destructure(fixed) {
    let name;
    for (let i = 1; i < 128; ) {
      if (peek(i) === '}') {
        if (name && peek(i + 1) === '=' && peek(i + 2) === 'egret' && !['.', '[', '?.'].includes(peek(i + 3)))
          captureAlias(name, false, fixed, i + 3);
        return;
      }
      const key = peek(i++);
      let local = key;
      if (peek(i) === ':') {
        i++;
        local = peek(i++);
      }
      if (key === 'CustomFilter') name = local;
      if (peek(i) === ',') i++;
      else if (peek(i) !== '}') return;
    }
  }

  // Keep lookahead bounded. A comparison such as 'a < b ? ... : egret.CustomFilter' is a value.
  function genericArguments() {
    let depth = 1;
    for (let i = 0; i < 64; i++) {
      const word = peek(i);
      if (!word || word === ';') return false;
      if (word === '<') depth++;
      if (word === '>' && --depth === 0)
        return ['(', '{', '.', '?.', 'extends', 'implements', ';', ',', ')', undefined].includes(peek(i + 1));
    }
    return false;
  }

  let line = 1;
  let lineStart = 0;
  let offset = 0;
  let previous, receiver;
  let groups = 0,
    typeDepth = 0,
    classHead;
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
    if (ns === 'class' || ns === 'interface') classHead = ns;
    if (ns === '{') {
      const typeBody =
        classHead === 'interface' ||
        (!classHead && (typeBodies || (typeDepth && ['=', ':', '|', '&', '<', ','].includes(before))));
      if (typeBody) typeBodies++;
      scopes.push(typeBody ? 'type' : (classHead ?? '{'));
      bindings.push([]);
      classHead = undefined;
    } else if (ns === '(') scopes.push(ns);
    else if (ns === ')') scopes.pop();
    else if (ns === '}') {
      if (scopes.pop() === 'type') typeBodies--;
      for (const [name, prior] of (bindings.pop() ?? []).reverse()) {
        if (prior) aliases.set(name, prior);
        else aliases.delete(name);
      }
    }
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

    // Only CustomFilter requires an engine gate even without --strict-api. Keep these extra lexical
    // checks local to that symbol. A generic argument or an angle-bracket assertion has no run-time use.
    if (ns === '<' && (filterAngles || ['=', '(', '[', 'return', ',', ':', '?'].includes(before) || genericArguments()))
      filterAngles++;
    else if (ns === '>' && filterAngles) filterAngles--;
    else if (ns === ';') filterAngles = 0;
    const declaration = before === 'const' || before === 'let' || before === 'var';
    if (['const', 'let', 'var'].includes(ns) && peek(0) === '{') destructure(ns === 'const');
    if (declaration && ns !== '{') {
      if (peek(0) === '=' && peek(1) === 'egret' && !['.', '[', '?.'].includes(peek(2)))
        captureAlias(ns, true, before === 'const', 2);
      else if (aliases.has(ns)) bind(ns, undefined);
    }
    const alias = aliases.get(ns);
    if (
      alias &&
      !declaration &&
      (peek(0) === '=' || (['(', ','].includes(before) && [')', ',', ':'].includes(peek(0))))
    )
      alias.certain = false;
    const filterConstructor = alias && !alias.namespace && (before === 'new' || before === 'extends');
    if (alias?.namespace || filterConstructor) ns = 'egret';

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
    let remaining = wrapped;
    while (remaining && peek(right) === ')') {
      remaining--;
      right++;
    }
    if (peek(right) === '?.' && peek(right + 1) === '[') right++;
    let member;
    if (filterConstructor) member = 'CustomFilter';
    else if (peek(right) === '[') {
      if (peek(right + 2) === ']') member = literalKey(peek(right + 1));
    } else if (['.', '?.'].includes(peek(right)) && /^[$_\p{ID_Start}]/u.test(peek(right + 1) ?? '')) {
      member = peek(right + 1);
    } else continue;
    if (typeDepth && isClassicType(ns + '.' + member)) continue;
    if (alias && member !== undefined && member !== 'CustomFilter') continue;
    if (ns === 'egret' && member === 'CustomFilter') {
      if ((filterAngles || typeBodies || classHead === 'interface') && before !== 'new') continue;
      if (alias && !alias.certain) member = undefined;
    }

    // Advance only once through the file, even when many symbols occur on one line.
    while (offset < start) {
      const ch = source[offset++];
      if (ch === '\r' && source[offset] === '\n') offset++;
      if (ch === '\n' || ch === '\r' || ch === '\u2028' || ch === '\u2029') {
        line++;
        lineStart = offset;
      }
    }
    let next = right + (peek(right) === '[' ? 3 : 2);
    const use = { ns, member, line, column: start - lineStart + 1 };
    if (member !== undefined) {
      if (peek(next) === '!') next++;
      if (remaining && peek(next) === 'as' && peek(next + 1) === 'any') next += 2;
      while (remaining && peek(next) === ')') {
        remaining--;
        next++;
      }
      if (peek(next) === '?.' && peek(next + 1) === '[') next++;
      if (['.', '?.'].includes(peek(next))) use.suffix = [peek(next + 1)];
      if (peek(next) === '[') {
        const child = peek(next + 2) === ']' ? literalKey(peek(next + 1)) : undefined;
        if (child) use.suffix = [child];
        else use.dynamicSuffix = true;
      }
    }
    yield use;
  }
}

// Display writes on instances are hints. Static scanning cannot know the receiver of an
// arbitrary assignment, so they must never add a hard engine requirement by themselves.
function collectDisplayHints(text, uses) {
  if (!/pixelHitTest|cacheAsBitmap|sortableChildren|sortChildren|drawToTexture/.test(text)) return;
  let owner, previous, property, bracket;
  for (const { text: word } of sourceTokens(text)) {
    if (property && word !== '=' && word !== 'false') uses.add(property);
    property = undefined;
    const member = owner === '.' || owner === '?.' ? previous : bracket;
    if (word === '=' && ['pixelHitTest', 'cacheAsBitmap', 'sortableChildren'].includes(member)) property = member;
    if (word === '(' && ['sortChildren', 'drawToTexture', 'drawToTextureAsync'].includes(member)) uses.add(member);
    bracket = owner === '[' && word === ']' ? literalKey(previous) : undefined;
    owner = previous;
    previous = word;
  }
}

function collectSkinHints(node, uses) {
  for (const fields of [node.properties, ...Object.values(node.overrides ?? {})])
    for (const name of ['pixelHitTest', 'cacheAsBitmap', 'sortableChildren']) if (fields?.[name]) uses.add(name);
  if (node.inlineSkin) collectSkinHints(node.inlineSkin, uses);
  if (node.itemRendererSkin) collectSkinHints(node.itemRendererSkin, uses);
  node.children.forEach(child => collectSkinHints(child, uses));
}

/** Review the supplied scripts in order. The default path remains streaming and compiler-free. */
export function reviewSelectedApis(sources, read, { typescript, selection } = {}) {
  const issues = [];
  const supported = new Set();
  const display = new Set();
  for (const skin of selection?.theme?.exmls ?? []) collectSkinHints(skin.root, display);
  const sourceText = item => {
    const text = read(item).toString('utf8');
    collectDisplayHints(text, display);
    return text;
  };
  let diagnostics = [];
  let analysis = { mode: 'lexical' };
  const visit = use => {
    const { hit, issue, featureUse } = reviewUse(use, selection);
    if (featureUse) supported.add(featureUse);
    if (hit) supported.add(hit);
    if (issue) issues.push(issue);
  };
  if (typescript !== undefined) {
    const ts = loadTypeScript(typescript);
    const result = collectSemanticUses(
      ts,
      sources.map(item => ({ path: item.path, text: sourceText(item) }))
    );
    analysis = { mode: 'semantic', version: ts.version, sha256: compilerDigest };
    diagnostics = result.diagnostics;
    result.uses.forEach(visit);
  } else {
    for (const item of sources) {
      for (const use of namespaceUses(sourceText(item))) visit({ ...use, file: item.path });
    }
  }
  return {
    status: issues.length || diagnostics.length ? 'review-required' : 'no-known-gaps',
    analysis,
    diagnostics,
    supportedApisUsed: [...supported].sort(),
    ...(display.size && { displayHints: [...display].sort() }),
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
    return {
      selection: selected.sources ? selected : undefined,
      admission: selected.conversion ?? { status: 'eligible', reasons: [] }
    };
  } catch (error) {
    if (!error.code?.startsWith('MIGRATE_')) throw error;
    const { code, message, details } = error;
    return { admission: { status: 'review-required', reasons: [code], diagnostics: [{ code, message, details }] } };
  }
}

/** Generate a comprehensive, collect-all JSON gap report for an Egret 5 project. */
export function generateGapReport(folder, options = {}) {
  const owner = path.resolve(folder);
  const read = (key, maxBytes) => readProjectFile(owner, key, maxBytes);

  const projectIssues = [];
  const exmlIssues = [];
  const assetIssues = [];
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

  const { selection, admission } = checkAdmission(owner, options);
  for (const issue of admission.diagnostics ?? [])
    if (
      issue.code === 'MIGRATE_INPUT_FILE' &&
      issue.details?.path === 'manifest.json' &&
      !String(properties.engineVersion).startsWith('5.3.') &&
      !fs.readdirSync(owner).some(name => name.toLowerCase() === 'manifest.json')
    ) {
      issue.suggestedAction =
        'Restore manifest.json or supply a reviewed --source-order. To infer a candidate order, use --auto-source-order with --typescript pointing to TypeScript 5.9.3, then verify startup.';
    }
  const apiReview = reviewSelectedApis(
    tsFiles.map(path => ({ path })),
    item => read(item.path).bytes,
    { typescript: options.typescript, selection }
  );
  const apiIssues = apiReview.issues;
  const external = new Set(projectIssues.filter(i => i.module).map(i => i.module));
  for (const diagnostic of admission.diagnostics ?? []) {
    if (diagnostic.code === 'MIGRATE_MODULE_UNSUPPORTED')
      for (const name of diagnostic.details?.modules ?? []) if (typeof name === 'string') external.add(name);
  }
  let shaders;
  if (options.typescript !== undefined)
    shaders = readShaders({ ts: loadTypeScript(options.typescript), owner, files: tsFiles });
  else if (apiReview.supportedApisUsed.includes('egret.CustomFilter'))
    shaders = {
      status: 'not read',
      next: 'Pass `--typescript <TypeScript 5 package>` to have every shader of the game read.'
    };
  const adapters = [...external].sort().map(module => ({
    kind: 'module',
    module,
    file: 'egretProperties.json',
    suggestedAction: 'Review the declared module and replace its host calls with local bindings before conversion.'
  }));
  const calls = new Map();
  for (const { severity, symbol, category, file, line, column, suggestedAction, egret7Equivalent } of apiIssues) {
    if (severity !== 'adapter-needed') continue;
    const task = calls.get(symbol);
    if (task) task.uses++;
    else
      calls.set(symbol, {
        kind: 'api',
        symbol,
        category,
        first: { file, line, column },
        uses: 1,
        suggestedAction,
        egret7Equivalent
      });
  }
  adapters.push(...calls.values());
  projectIssues.push(...apiReview.diagnostics);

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

  const uses = new Map();
  function checkAsset(use) {
    const { file: f, manifest: resPath, imageFile, binaryFile } = use;
    let asset;
    try {
      asset = read(f.sourcePath).bytes;
    } catch (err) {
      assetIssues.push({
        code: 'MIGRATE_RESOURCE_MISSING',
        file: resPath,
        assetPath: f.sourcePath,
        message: err.message,
        suggestedAction: `Restore missing asset "${f.sourcePath}" or remove its stale entry from "${resPath}".`
      });
      return;
    }
    if (imageFile || /\.(?:png|ktx2)$/i.test(f.sourcePath)) {
      try {
        inspectLegacyKtx2(asset, use, TARGET_ENGINE_VERSION);
        normalizeLegacyPng(asset, f.destinationPath, {
          imageFile,
          binaryFile,
          allowLegacySrgb: options.allowLegacySrgb === true
        });
      } catch (error) {
        if (error.code !== 'MIGRATE_RES_UNSUPPORTED') throw error;
        const requiredOption = error.details?.requiredOption;
        assetIssues.push({
          code: error.code,
          file: resPath,
          assetPath: f.sourcePath,
          message: error.message,
          ...(error.details?.profileSha256 ? { profileSha256: error.details.profileSha256 } : {}),
          ...(requiredOption ? { requiredOption } : {}),
          suggestedAction:
            error.details?.suggestedAction ??
            (requiredOption
              ? 'Review the historical sRGB profile before opting in with ' + requiredOption + '.'
              : 'Check the image data and color profile, then re-export a valid sRGB PNG.')
        });
      }
    }
  }

  // Explicit manifests and extra asset directories need not be part of the RES discovery scan.
  if (selection?.resources)
    collectAssetUses(selection.resources, uses, options.resources ?? 'resource/default.res.json', selection.sheets);
  // A skeleton listed by several manifests reports its findings once.
  const reportedSkeletons = new Set();
  for (const resPath of resManifests) {
    try {
      const root = path.posix.dirname(resPath);
      const text = read(resPath).bytes.toString('utf8');
      const planned = planMigratedResources(text, root, read);
      collectAssetUses(planned.plan, uses, resPath, planned.sheets);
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
                convertDragonBones(parsed, texJson, reportedSkeletons.has(sp) ? {} : { file: sp, findings });
                reportedSkeletons.add(sp);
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

  for (const use of uses.values()) checkAsset(use);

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
  const totalBlockers =
    projectIssues.length + exmlIssues.length + assetIssues.length + blockingApiCount + admission.reasons.length;

  return {
    schemaVersion: 1,
    status: totalBlockers === 0 ? 'ready-to-convert' : 'action-required',
    readyToConvert: totalBlockers === 0,
    strictSourceReady: totalBlockers === 0 && apiIssues.length === 0,
    admission,
    ...(selection?.sourceOrderPlan ? { sourceOrderPlan: selection.sourceOrderPlan } : {}),
    analysis: apiReview.analysis,
    summary: {
      engineVersion: properties.engineVersion ?? properties.egret_version ?? null,
      modules: modules.map(m => m?.name).filter(Boolean),
      tsSourceCount: tsFiles.length,
      exmlSkinCount: exmlFiles.length,
      resManifestCount: resManifests.length,
      supportedApiCount: apiReview.supportedApisUsed.length,
      projectIssueCount: projectIssues.length,
      exmlIssueCount: exmlIssues.length,
      assetIssueCount: assetIssues.length,
      unsupportedApiCount: blockingApiCount,
      adapterNoticeCount: apiIssues.filter(i => i.severity === 'adapter-needed').length
    },
    scope:
      'The names, skins and resources of the project were compared with what `convert` takes. Members of objects and what the game does with them were not, and nothing here says that the converted game starts or plays the same. `egret-migrate port` moves the project without rewriting it, and `egret-migrate compare` checks that it looks the same.',
    ...((Array.isArray(shaders) ? shaders.length : shaders) && { shaders }),
    recommendedConvertFlags: recommendedFlags,
    adapters,
    discoveredBones,
    issues: {
      project: projectIssues,
      exml: exmlIssues,
      assets: assetIssues,
      api: apiIssues
    },
    ...(findings.length ? { findings } : {}),
    supportedApisUsed: apiReview.supportedApisUsed
  };
}

export function runGapReport(options = {}) {
  return generateGapReport(options.source, options);
}
