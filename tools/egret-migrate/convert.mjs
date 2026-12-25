// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createProjectStore, parseProjectTransaction, serializeProjectSnapshot } from '@egret/project';
import { ownerRelativePath, samePhysicalPath } from '../lib/file-identity.mjs';
import { browserBuildTypes } from '../verify-game.mjs';
import { hash, inspectLegacyProject, json, readProjectFile, refuse } from './inspect.mjs';
import { MIGRATE_VERSION, TARGET_ENGINE_VERSION } from './compat/versions.mjs';
import { requiredFeature } from './compatibility.mjs';
import { reviewSelectedApis } from './gap-report.mjs';
import { loadTypeScript } from './semantic-usage.mjs';
import { checkHost, selectedPages } from './host-preflight.mjs';
import { engineBannerVersion, engineFeatures } from './doctor.mjs';
import { basisFiles, inspectLegacyKtx2, ktx2Record } from './ktx2.mjs';
import { bonesPlayerFiles, bonesResourcePaths, playerVersion } from './bones7.mjs';
import { browserAdapterFiles } from './browser-adapter-files.mjs';
import { prepareMovieAtlases } from './movie-atlases.mjs';
import { collectAssetUses, hasPngSignature, normalizeLegacyPng, paddedBonePage } from './legacy-assets.mjs';
import { socketOrigin } from './lobby-session.mjs';
import { buildMappedSources, mapGeneratedLine } from './ts-transform.mjs';

// esbuild can reject valid namespace members such as methods with a
// default argument of this.currentLevel. Use the same verified compiler
// selected for semantic review when available. Keep one script so partial
// namespaces can see exports declared in earlier files.
async function lowerNamespaceScript(script, options) {
  const sourcefile = 'ordered-legacy-scripts.ts';
  if (options.typescript === undefined) {
    const result = await options.esbuild.transform(script, {
      loader: 'ts',
      sourcefile,
      target: 'es2022',
      tsconfigRaw: { compilerOptions: { useDefineForClassFields: false } },
      legalComments: 'inline'
    });
    return result.code;
  }

  const ts = loadTypeScript(options.typescript);
  const result = ts.transpileModule(script, {
    fileName: sourcefile,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      useDefineForClassFields: false,
      experimentalDecorators: true,
      newLine: ts.NewLineKind.LineFeed
    }
  });
  const errors = result.diagnostics
    .filter(d => d.category === ts.DiagnosticCategory.Error)
    .map(d => {
      const point = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : undefined;
      return {
        text: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
        location: point && { line: point.line + 1, column: point.character }
      };
    });
  if (errors.length) throw Object.assign(new Error('Could not compile namespace scripts.'), { errors });
  return result.outputText;
}

const schema = '1.0';
const versions = { resourceFormatVersion: schema, toolProtocolVersion: schema };
const entryHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
  <title>Egret game</title>
  <style>html,body,canvas{width:100%;height:100%;margin:0;display:block}body{background:#000}canvas{touch-action:none}</style>
</head>
<body data-egret-migrate-page>
  <canvas></canvas>
  <script type="module" src="./game.mjs"></script>
</body>
</html>
`;

const lobbyFiles = ['lobby-session.mjs', 'socket.io.js'];

const extraAssetMimes = Object.freeze({
  '.fnt': 'application/json',
  '.txt': 'text/plain',
  '.csv': 'text/plain',
  '.cfg': 'text/plain',
  '.ini': 'text/plain',
  '.xml': 'text/plain',
  '.plist': 'text/plain',
  '.tmx': 'text/plain',
  '.tsx': 'text/plain',
  '.md': 'text/plain',
  '.glsl': 'text/plain',
  '.vert': 'text/plain',
  '.frag': 'text/plain',
  '.bin': 'application/octet-stream',
  '.dat': 'application/octet-stream',
  '.bytes': 'application/octet-stream',
  '.pb': 'application/octet-stream',
  '.proto': 'application/octet-stream',
  '.dbbin': 'application/octet-stream',
  '.skel': 'application/octet-stream',
  '.atlas': 'application/octet-stream',
  '.zip': 'application/octet-stream',
  '.pack': 'application/octet-stream',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/mp4',
  '.webm': 'audio/webm'
});

function lobbyHtml(vendorSha256) {
  const integrity = Buffer.from(vendorSha256, 'hex').toString('base64');
  return entryHtml
    .replace('<html lang="en">', '<html lang="zh-CN">')
    .replace(
      '</style>',
      '#room-status{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}#room-status.connection-error{inset:auto 0 0;width:auto;height:auto;clip-path:none;background:#222;color:#fff;padding:1em}</style>'
    )
    .replace(
      '<canvas></canvas>',
      '<canvas></canvas>\n  <output id="room-status" aria-live="polite"></output>\n  <script src="./socket.io.js" integrity="sha256-' +
        integrity +
        '"></script>'
    );
}

function take(result) {
  if (!result.ok) refuse('MIGRATE_PROJECT_REFUSED', 'The project SDK rejected the action.', result.diagnostics);
  return result.value;
}

function write(owner, key, data) {
  const destination = path.join(owner, key);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, data, { flag: 'wx' });
}

function outputOwner(original, output) {
  const resolved = path.resolve(output);
  const parent = fs.realpathSync(path.dirname(resolved));
  const canonical = path.join(parent, path.basename(resolved));
  const old = fs.realpathSync(original);
  if (!samePhysicalPath(resolved, canonical) || samePhysicalPath(old, canonical)) {
    refuse('MIGRATE_OUTPUT_OWNER', 'Choose a new output directory outside the original project.');
  }
  try {
    ownerRelativePath(old, canonical);
  } catch (error) {
    if (error instanceof RangeError) return canonical;
    throw error;
  }
  refuse('MIGRATE_OUTPUT_OWNER', 'Choose a new output directory outside the original project.');
}

const layoutPath = 'legacy-layout.json';

function snapshotOf(selection, assetFiles, engineVersion, editText, rememberedProjectId, network, moviePages, upgrade) {
  const boneBindings = selection.bones?.map(({ descriptor: _descriptor, ...binding }) => binding);
  const hasParticles = Array.isArray(selection.modules) && selection.modules.includes('particle');
  const projectId = rememberedProjectId ?? 'p_migrated_' + selection.inputSha256.slice(0, 24);
  const store = take(
    createProjectStore({
      projectSchemaVersion: schema,
      projectId,
      revision: 0,
      name: 'Migrated ' + selection.stage.entry,
      versions: { ...versions, engineVersion },
      roots: [],
      entities: [],
      files: [],
      retiredEntityIds: [],
      retiredFileIds: []
    })
  );
  const entity = {
    id: 'e_client',
    name: 'Web client',
    kind: 'legacy-web-client',
    dataSchemaVersion: schema,
    references: [],
    data: {
      stage: selection.stage,
      ...(network ? { profile: selection.profile, network } : {}),
      manifest: selection.manifest,
      ...(selection.admittedConfigs ? { admittedConfigs: selection.admittedConfigs } : {}),
      resources: selection.resources,
      ...(moviePages.length ? { moviePages } : {}),
      ...(selection.theme ? { theme: selection.theme } : {}),
      ...(selection.sheets ? { sheets: selection.sheets } : {}),
      ...(boneBindings ? { bones: boneBindings } : {}),
      ...(hasParticles ? { particles: true } : {}),
      ...(upgrade ? { upgrade } : {})
    }
  };
  const commitImport = () =>
    store.commit({
      command: 'edit',
      projectId,
      transactionId: 't_import_legacy_client',
      toolProtocolVersion: schema,
      baseRevision: 0,
      source: {
        actorId: 'a_egret_migrate',
        actorKind: 'legacy-converter',
        intent: 'Import the admitted stage and resource records',
        toolId: 'egret-migrate',
        toolVersion: MIGRATE_VERSION
      },
      scope: { entityIds: [entity.id], fileIds: assetFiles.map(file => file.id), metadata: false, roots: true },
      operations: [
        ...assetFiles.map(file => ({ op: 'putFile', file })),
        { op: 'putEntity', entity },
        { op: 'setRoots', roots: [entity.id] }
      ]
    });
  let importResult = commitImport();
  let layoutAsset;
  // Keep the Project SDK limits and history format intact. A deeply nested
  // skin or a large atlas index can outgrow one transaction. Store only the
  // compiled layout as a tracked file and retry the same atomic import.
  if (
    importResult.status !== 'committed' &&
    (selection.theme || selection.sheets) &&
    importResult.diagnostics.some(d => d.code === 'PROJECT_LIMIT_EXCEEDED')
  ) {
    const bytes = Buffer.from(JSON.stringify({ theme: selection.theme, sheets: selection.sheets }));
    if (bytes.length > 64 * 1024 * 1024 || assetFiles.some(file => file.path === layoutPath))
      refuse('MIGRATE_PROJECT_REFUSED', 'The compiled layout exceeds its file limit or conflicts with an asset.');
    layoutAsset = { key: layoutPath, bytes };
    assetFiles.push({
      id: 'f_legacy_layout',
      path: layoutPath,
      role: 'asset',
      mediaType: 'application/json',
      byteLength: bytes.length,
      sha256: hash(bytes)
    });
    delete entity.data.theme;
    delete entity.data.sheets;
    entity.data.layoutFile = layoutPath;
    importResult = commitImport();
  }
  if (importResult.status !== 'committed')
    refuse('MIGRATE_PROJECT_REFUSED', 'The import did not commit.', importResult.diagnostics);
  if (editText === undefined) return { store, layoutAsset, receipt: importResult.receipt, repair: null };

  const edited = store.commit(take(parseProjectTransaction(editText)));
  if (edited.status !== 'committed')
    refuse('MIGRATE_PROJECT_REFUSED', 'The repair did not commit.', edited.diagnostics);
  if (
    edited.receipt.diff.addedFileIds.length ||
    edited.receipt.diff.changedFileIds.length ||
    edited.receipt.diff.removedFileIds.length ||
    edited.receipt.diff.rootsChanged ||
    store.getSnapshot().entities.find(item => item.id === entity.id)?.kind !== entity.kind
  ) {
    refuse('MIGRATE_REBUILD_REQUIRED', 'A repair requires new file admission or changed the client entry.');
  }
  const current = store.getSnapshot().entities.find(item => item.id === entity.id).data;
  const repairedData = JSON.parse(JSON.stringify(current));
  if (
    repairedData.profile !== (network ? selection.profile : undefined) ||
    !isDeepStrictEqual(repairedData.network, network) ||
    !isDeepStrictEqual(repairedData.resources, selection.resources) ||
    !isDeepStrictEqual(repairedData.moviePages, moviePages.length ? moviePages : undefined) ||
    repairedData.layoutFile !== layoutAsset?.key ||
    !isDeepStrictEqual(repairedData.theme, layoutAsset ? undefined : selection.theme) ||
    !isDeepStrictEqual(repairedData.sheets, layoutAsset ? undefined : selection.sheets) ||
    !isDeepStrictEqual(repairedData.bones, boneBindings) ||
    repairedData.manifest !== selection.manifest ||
    repairedData.stage?.entry !== selection.stage.entry ||
    ![repairedData.stage.width, repairedData.stage.height].every(
      size => Number.isInteger(size) && size > 0 && size <= 8192
    ) ||
    !['contain', 'cover', 'stretch', 'fixedWidth', 'fixedHeight', 'fixedNarrow', 'fixedWide'].includes(
      repairedData.stage.fit
    )
  ) {
    refuse('MIGRATE_REBUILD_REQUIRED', 'Resource layout changes require a new conversion.');
  }
  return { store, layoutAsset, receipt: importResult.receipt, repair: edited.receipt };
}

export function buildGameModuleSource(sources, entry, theme, network, withBones7 = false, withKtx2 = false) {
  const registrations = (theme?.customComponents ?? [])
    .map(name => {
      if (!/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(name))
        refuse('MIGRATE_THEME_UNSUPPORTED', 'Expected a qualified component name.', { name });
      return '    eui.registerCustomComponent(' + JSON.stringify(name) + ', ' + name + ');';
    })
    .join('\n');
  const lobbyImport = network ? "import { createLobbyRoot, launchLobbyHost } from './lobby-session.mjs';\n" : '';
  const tableImport = network?.table ? "import { createTableView } from './table-session.mjs';\n" : '';
  const socketSetup = network
    ? 'const socket = globalThis.io.connect(' +
      (network.origin === null ? 'location.origin' : JSON.stringify(network.origin)) +
      ', { autoConnect: false, forceNew: true, reconnection: false });\n'
    : '';
  const tableMain = `const status = document.getElementById('room-status');
    const { UI, initialize, CardSelectorWindow, GlobalCardSelectorWindow } = createTableView({
      egret, eui, Game, SceneLobby, SceneRoom, SceneGame, SelfGameArea, SkillButton, status, socket
    });
    return createLobbyRoot({
      eui, RES, UI, socket, manifest, resourceRoot: resources.resourceRoot,
      group: resources.groups[0].name, theme: theme.themePath, status, initialize
    });`;
  const main = network?.table
    ? tableMain
    : network
      ? `const Game = { socket };
    const UI = {
      get sceneLobby() { return SceneLobby.instance; }, get sceneRoom() { return SceneRoom.instance; },
      sceneGame: new eui.Group()
    };
    return createLobbyRoot({
      eui, RES, UI, socket, manifest, resourceRoot: resources.resourceRoot,
      group: resources.groups[0].name, theme: theme.themePath, status: document.getElementById('room-status')
    });`
      : 'egret.registerClass(' + entry + ', ' + JSON.stringify(entry) + '); return new ' + entry + '();';

  // Egret's theme loader exposes qualified skin names. Keep the aliases private
  // to the generated module so a game's own namespace still takes precedence.
  const aliases = Object.create(null);
  for (const { className } of theme?.exmls ?? []) {
    const name = /^skins\.([A-Za-z_$][\w$]*)$/.exec(className)?.[1];
    if (name && !['constructor', 'prototype', '__proto__'].includes(name)) aliases[name] = className;
  }
  const skinBindings = Object.keys(aliases).length
    ? 'const skins = Object.freeze(Object.assign(Object.create(null),' + JSON.stringify(aliases) + '));\n'
    : '';
  const bonesImport = withBones7 ? "import {createBonesRig as compileBones7} from './bones7/egret-bones.mjs';\n" : '';
  const ktx2 = withKtx2
    ? "ktx2: { transcoderUrl: './basis/basis_transcoder.js', wasmUrl: './basis/basis_transcoder.wasm' }, "
    : '';
  const prefix = `import * as sdk from './egret2d.mjs';
import { launchLegacyWeb } from './legacy-web.mjs';
${bonesImport}${lobbyImport}${tableImport}const response = await fetch('./project.json');
if (!response.ok) throw new Error('Could not open the migrated project');
const project = await response.json();
const client = project.entities.find(item => item.id === 'e_client').data;
const { stage, manifest, admittedConfigs, resources, bones, particles, moviePages, upgrade } = client;
let { theme, sheets } = client;
if (client.layoutFile) {
  if (client.layoutFile !== '${layoutPath}') throw new Error('Unexpected migrated layout path');
  const layout = await fetch('./${layoutPath}');
  if (!layout.ok) throw new Error('Could not open the migrated layout');
  ({theme, sheets} = await layout.json());
}
${socketSetup}${skinBindings}const host = await ${network ? 'launchLobbyHost(socket, () => ' : ''}launchLegacyWeb(sdk, {
  canvas: document.querySelector('canvas'), ...stage, projectId: project.projectId, engineVersion: project.versions.engineVersion,
  ${ktx2}theme, sheets, moviePages, nativeBones: bones !== undefined, ${withBones7 ? 'bones7: {compile: compileBones7, bindings:bones}, ' : ''}particles: particles === true, upgrade,
  resources: {
    configUrl: manifest,
    ...(admittedConfigs ? { admittedConfigs } : {}),
    root: resources.resourceRoot + '/',
    resources: resources.resources.map(item => ({
      name: item.name,
      type: item.type,
      url: resources.files[item.fileIndex].destinationPath,
      ...(item.scale9Grid ? { scale9Grid: item.scale9Grid } : {}),
      ...(item.soundType ? { soundType: item.soundType } : {}),
      ...(item.pages ? { pages: item.pages } : {})
    })),
    groups: resources.groups.map(item => ({ name: item.name, keys: item.resourceIndices.map(index => resources.resources[index].name) }))
  },
  createMain({egret, RES, eui, dragonBones, particle}) {`;

  const prefixLines = prefix.split('\n').length;
  const { concatenated, lineRanges, hasNamespace, externalModule } = buildMappedSources(sources);
  if (hasNamespace && externalModule) {
    refuse('MIGRATE_COMPILE', 'The ordered namespace scripts must be classic scripts.', [
      { ...externalModule, message: 'External imports and module exports require a project-specific adapter.' }
    ]);
  }
  const entryAlreadyRegistered =
    !network &&
    new RegExp(`\\bregisterClass\\s*\\(\\s*${entry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(concatenated);
  const effectiveMain = !network && entryAlreadyRegistered ? `return new ${entry}();` : main;
  const wrap = scripts =>
    `${prefix}\n${scripts}\n${registrations}\n    ${effectiveMain}\n  }\n})${network ? ')' : ''};\nexport { host };\n`;
  return {
    code: wrap(concatenated),
    lineRanges,
    prefixLines,
    ...(hasNamespace ? { namespaceScript: concatenated, wrap } : {})
  };
}

function changedInputs(before, after) {
  const oldFiles = new Map(before.map(file => [file.path, file.sha256]));
  const newFiles = new Map(after.map(file => [file.path, file.sha256]));
  return {
    added: after.filter(file => !oldFiles.has(file.path)).map(file => file.path),
    changed: after
      .filter(file => oldFiles.has(file.path) && oldFiles.get(file.path) !== file.sha256)
      .map(file => file.path),
    removed: before.filter(file => !newFiles.has(file.path)).map(file => file.path)
  };
}

// A version alone does not identify which optional browser ports the builder included.
function reviewEngine(selection, apiReview, bytes, withKtx2) {
  const uses = new Set(apiReview.supportedApisUsed);
  function visit(node) {
    uses.add('eui.' + node.type);
    if (node.inlineSkin) visit(node.inlineSkin);
    if (node.itemRendererSkin) visit(node.itemRendererSkin);
    node.children.forEach(visit);
  }
  for (const skin of selection.theme?.exmls ?? []) visit(skin.root);
  const needed = new Set([...uses].map(requiredFeature).filter(Boolean));
  if (selection.resources.resources.some(item => item.type === 'font')) needed.add('bitmapfont');
  if (withKtx2) needed.add('ktx2');
  const required = [...needed].sort();
  const features = engineFeatures(bytes);
  const missing = required.filter(key => !features[key]);
  return {
    required,
    missing,
    features,
    ...(missing.length ? { suggestedAction: 'Choose a matching Egret 7 bundle built with --with migrate-full.' } : {})
  };
}

export async function convertProject(options) {
  const owner = path.resolve(options.source);
  const boneAssets = [];
  const selection = inspectLegacyProject(owner, options, boneAssets);
  const playerFiles = boneAssets.length ? bonesPlayerFiles() : [];
  if (selection.conversion?.status === 'review-required') {
    refuse(
      'MIGRATE_REVIEW_REQUIRED',
      'Run inspect or gap-report to review the unresolved conversion requirements.',
      selection.conversion
    );
  }
  if (options.socketUrl !== undefined && !selection.network) {
    refuse('MIGRATE_SOCKET_URL', 'Only a room profile accepts a socket origin.');
  }
  const network = selection.network
    ? { ...selection.network, browserPath: 'socket.io.js', origin: socketOrigin(options.socketUrl) }
    : undefined;
  const out = outputOwner(owner, options.out);
  if (!/^7\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(options.engineVersion ?? '')) {
    refuse('MIGRATE_TARGET_VERSION', 'Choose an exact Egret 7 build version.');
  }
  if (typeof options.esbuild?.transform !== 'function') refuse('MIGRATE_COMPILER', 'Provide an esbuild module.');
  const engine = fs.readFileSync(options.engine);
  const engineDigest = hash(engine);
  if (options.expectedEngineSha256 !== undefined && engineDigest !== options.expectedEngineSha256) {
    refuse('MIGRATE_REBUILD_ENGINE', 'The pinned Egret browser bundle changed during the rebuild.');
  }
  const declaredVersion = engineBannerVersion(engine);
  if (declaredVersion && declaredVersion !== options.engineVersion) {
    refuse('MIGRATE_TARGET_VERSION', 'The requested version does not match the Egret browser bundle.', {
      requested: options.engineVersion,
      detected: declaredVersion
    });
  }
  const browserModules = browserAdapterFiles();
  const inputBytes = new Map(
    selection.inputs.map(item => {
      const found = readProjectFile(owner, item.path, network ? 1024 * 1024 : undefined);
      if (found.identity.sha256 !== item.sha256) {
        refuse('MIGRATE_INPUT_CHANGED', 'Run inspection again after changing a project input.', { path: item.path });
      }
      return [item.path, found.bytes];
    })
  );
  const read = key => inputBytes.get(key);
  const apiReview = reviewSelectedApis(selection.sources, item => read(item.path), {
    typescript: options.typescript,
    selection
  });
  if (options.strictApi && apiReview.status === 'review-required')
    refuse('MIGRATE_API_REVIEW', 'Resolve the selected API warnings before strict conversion.', apiReview);
  const uses = collectAssetUses(selection.resources, new Map(), selection.manifest, selection.sheets);
  const images = [];
  for (const use of uses.values()) {
    const info = inspectLegacyKtx2(read(use.file.sourcePath), use, options.engineVersion);
    if (info) images.push(info);
  }
  const engineReview = reviewEngine(selection, apiReview, engine, images.length > 0);
  if (engineReview.missing.includes('customFilter'))
    refuse('MIGRATE_ENGINE_FEATURES', 'The selected Web bundle cannot confirm support for egret.CustomFilter.', {
      ...engineReview,
      suggestedAction: 'Choose a complete @egret/2d bundle with CustomFilter, Sprite.filters and the shader compiler.'
    });
  if (engineReview.missing.includes('ktx2'))
    refuse('MIGRATE_ENGINE_FEATURES', 'KTX2 images need a browser bundle with a transcoder port.', {
      ...engineReview,
      suggestedAction: 'Use @egret/2d@' + TARGET_ENGINE_VERSION + ' or restore the original PNG images.'
    });
  const basis = images.length ? basisFiles() : [];
  if (options.strictApi && engineReview.missing.length)
    refuse('MIGRATE_ENGINE_FEATURES', 'The chosen browser bundle lacks required features.', engineReview);
  const sources = selection.sources.map(file => ({ key: file.path, bytes: read(file.path) }));
  const bones = selection.bones ?? [];
  const replaced = new Set(bones.flatMap(b => [b.skeletonPath, b.atlasPath]));
  const resourceTransforms = [];
  function normalizeImage(bytes, key, { imageFile, binaryFile } = {}) {
    return normalizeLegacyPng(bytes, key, {
      imageFile,
      binaryFile,
      engineVersion: options.engineVersion,
      allowLegacySrgb: options.allowLegacySrgb === true,
      onIccTransform: record => resourceTransforms.push(record)
    });
  }
  const movie = prepareMovieAtlases(options.movieAtlases, selection, read, normalizeImage, options.engineVersion);
  const pages = selectedPages(uses, read, movie);
  const web = checkHost('web', pages, apiReview, {
    version: options.engineVersion,
    sha256: engineDigest,
    features: engineReview.features
  });
  engineReview.hosts = { web, 'legacy-android': checkHost('legacy-android', pages, apiReview) };
  if (web.blocked.length)
    refuse('MIGRATE_RES_UNSUPPORTED', 'The selected Web bundle cannot load these pages.', {
      ...web,
      suggestedAction: 'Split the oversized sheets, supply --movie-atlases for a movie clip, or upgrade the engine.'
    });
  // An atlas that fits a single page is normalized again as an ordinary asset.
  // Keep the first record only when paging actually consumed that input.
  for (let i = resourceTransforms.length - 1; i >= 0; i--)
    if (!movie.replaced.has(resourceTransforms[i].path)) resourceTransforms.splice(i, 1);
  resourceTransforms.push(...movie.transforms);
  const files = selection.resources.files.filter(file => !movie.replaced.has(file.sourcePath));
  const assets = files.map(file => {
    const original = read(file.sourcePath);
    const count = resourceTransforms.length;
    const use = uses.get(file.sourcePath);
    const bytes = replaced.has(file.sourcePath) ? original : normalizeImage(original, file.destinationPath, use);
    if (bytes !== original && count === resourceTransforms.length)
      resourceTransforms.push({
        path: file.destinationPath,
        rule: 'png-rgba8-lossless',
        inputSha256: hash(original),
        outputSha256: hash(bytes)
      });
    return { key: file.destinationPath, bytes, png: use.imageFile && hasPngSignature(bytes) };
  });
  if (bones.length) {
    const bySource = new Map(files.map((f, i) => [f.sourcePath, assets[i]]));
    // A page shared by multiple bindings can have unlisted neighbours. Only admit exclusive pages.
    const owners = new Map();
    for (const { texturePath } of bones) owners.set(texturePath, (owners.get(texturePath) ?? 0) + 1);
    for (const { descriptor, texture, texturePath, skeletonPath, atlasPath } of bones) {
      const page = bySource.get(texturePath);
      const bounds =
        page?.png && owners.get(texturePath) === 1
          ? paddedBonePage(descriptor.atlas, page.bytes, options.engineVersion)
          : undefined;
      const neutral = Buffer.from(
        json(bounds ? { ...descriptor, atlas: { ...descriptor.atlas, paddedPage: { texture, bounds } } } : descriptor)
      );
      bySource.get(skeletonPath).bytes = neutral;
      bySource.get(atlasPath).bytes = neutral;
    }
  }
  assets.push(...movie.assets, ...boneAssets);
  if (basis.length && assets.some(({ key }) => /^basis(?:\/|$)/i.test(key)))
    refuse('MIGRATE_RES_UNSUPPORTED', 'Reserve the basis directory for the Web transcoder.');
  const assetFiles = assets.map(({ key, bytes, png }, index) => {
    const extension = path.posix.extname(key).toLowerCase();
    const declared = extraAssetMimes[extension] ?? browserBuildTypes[extension]?.split(';')[0];
    const mime =
      png && (!extension || declared?.startsWith('image/') || declared === 'application/octet-stream')
        ? 'image/png'
        : declared;
    if (
      !mime ||
      !(
        ['application/json', 'application/octet-stream', 'text/plain'].includes(mime) ||
        mime.startsWith('image/') ||
        mime.startsWith('audio/')
      )
    ) {
      refuse('MIGRATE_RES_UNSUPPORTED', 'Expected a supported local image, soundtrack, text or binary data file.', {
        path: key
      });
    }
    return {
      id: 'f_resource_' + index,
      path: key,
      role: 'asset',
      mediaType: mime,
      sha256: hash(bytes),
      byteLength: bytes.length
    };
  });
  if (network) {
    const vendor = read(network.vendorPath);
    assetFiles.push({
      id: 'f_socket_io',
      path: network.browserPath,
      role: 'source',
      mediaType: 'text/javascript',
      sha256: network.vendorSha256,
      byteLength: vendor.length
    });
  }
  const { store, receipt, repair, layoutAsset } = snapshotOf(
    selection,
    assetFiles,
    options.engineVersion,
    options.transaction,
    options.projectId,
    network,
    movie.plans,
    options.upgrade
  );
  if (layoutAsset) assets.push(layoutAsset);
  const {
    code: generatedTs,
    lineRanges,
    prefixLines,
    namespaceScript,
    wrap
  } = buildGameModuleSource(
    sources,
    selection.stage.entry,
    selection.theme,
    network,
    playerFiles.length > 0,
    basis.length > 0
  );
  let bundled;
  let diagnosticOffset = prefixLines;
  try {
    // Namespace declarations are legal at script scope, never inside a method.
    // Lower the whole ordered script together so merged namespaces share symbols.
    // The result still executes inside createMain, with the usual injected host.
    let input = generatedTs;
    if (namespaceScript !== undefined) {
      diagnosticOffset = 0;
      input = wrap(await lowerNamespaceScript(namespaceScript, options));
      // The second pass validates generated JavaScript, no longer the source lines.
      diagnosticOffset = undefined;
    }
    bundled = await options.esbuild.transform(input, {
      loader: namespaceScript === undefined ? 'ts' : 'js',
      format: 'esm',
      sourcefile: 'generated-legacy-client.ts',
      // Classic Egret assigns initialized fields through inherited setters. A native
      // field would hide skinName and uninitialized declarations would erase parts.
      ...(namespaceScript === undefined
        ? { tsconfigRaw: { compilerOptions: { useDefineForClassFields: false } } }
        : {}),
      target: 'es2022',
      legalComments: 'inline'
    });
  } catch (error) {
    refuse(
      'MIGRATE_COMPILE',
      'Fix the indicated source and run conversion again from a new copy.',
      error.errors?.map(item => {
        const mapped =
          diagnosticOffset === undefined
            ? undefined
            : mapGeneratedLine(lineRanges, diagnosticOffset, item.location?.line);
        return {
          message: item.text,
          ...(mapped ? { file: mapped.file, line: mapped.line } : { line: item.location?.line }),
          column: item.location?.column
        };
      }) ?? error.message
    );
  }
  const snapshot = take(serializeProjectSnapshot(store.getSnapshot()));
  // Bind the generated rig, its normalized page and the exact browser player.
  const inputs = playerFiles.length ? bonesResourcePaths(selection.bones, selection.resources) : undefined;
  const report = {
    schemaVersion: 1,
    status: 'converted',
    ...(playerFiles.length
      ? {
          bones7: {
            version: playerVersion,
            files: [...playerFiles, ...boneAssets, ...assets.filter(a => inputs.has(a.key))].map(({ key, bytes }) => ({
              path: key,
              sha256: hash(bytes)
            }))
          }
        }
      : {}),
    ...(basis.length ? { ktx2: ktx2Record(images, basis) } : {}),
    original: selection,
    apiReview,
    engineReview,
    target: { version: options.engineVersion, sha256: engineDigest },
    ...(options.previousTarget ? { previousTarget: options.previousTarget } : {}),
    rebuildInputs: {
      ...(options.strictApi ? { strictApi: true } : {}),
      sourceOrder: options.sources !== undefined,
      ...(selection.sourceOrderPlan ? { autoSourceOrder: true } : {}),
      ...(options.allowLegacySrgb ? { allowLegacySrgb: true } : {}),
      bonesMap: selection.bones !== undefined,
      movieAtlases: options.movieAtlases !== undefined,
      ...(options.maxSources !== undefined ? { maxSources: options.maxSources } : {}),
      ...(options.mergeManifests ? { mergeManifests: true } : {}),
      ...(Array.isArray(options.extraAssets) && options.extraAssets.length ? { extraAssets: options.extraAssets } : {}),
      ...(options.upgrade ? { upgrade: options.upgrade } : {})
    },
    ...(options.previousInputs ? { inputChanges: changedInputs(options.previousInputs, selection.inputs) } : {}),
    ...(options.upgrade ? { upgrade: options.upgrade } : {}),
    projectId: store.getSnapshot().projectId,
    revision: store.getSnapshot().revision,
    receipt,
    repair,
    ...(resourceTransforms.length ? { resourceTransforms } : {}),
    // What converted but is not drawn as the original drew it, with its file and node.
    ...(selection.findings?.length ? { findings: selection.findings } : {}),
    ...(network ? { network } : {}),
    browserFiles: [
      'game.mjs',
      ...browserModules,
      ...playerFiles.map(file => file.key),
      ...basis.map(file => file.key),
      'egret2d.mjs',
      ...(network ? lobbyFiles : []),
      ...(network?.table ? ['table-session.mjs', 'EraserSanGuoSha-LICENSE.txt'] : []),
      ...assets.map(file => file.key)
    ]
  };
  // A successful conversion must leave a report that rebuild can read.
  const reportLimit = 64 * 1024 * 1024;
  let reportText = json(report);
  if (Buffer.byteLength(reportText) > reportLimit) reportText = JSON.stringify(report) + '\n';
  if (Buffer.byteLength(reportText) > reportLimit)
    refuse('MIGRATE_PROJECT_REFUSED', 'The conversion report exceeds the rebuild limit.');
  fs.mkdirSync(out);
  for (const item of selection.inputs) write(out, item.path, read(item.path));
  if (options.transaction !== undefined) write(out, 'project-transaction.json', options.transaction);
  if (options.movieAtlases) write(out, 'movie-atlases.json', json(options.movieAtlases));
  if (options.sources) write(out, 'source-order.json', json(options.sources));
  if (selection.bones) {
    const minimalBones =
      options.bones ??
      selection.bones.map(({ skeleton, atlas, texture, allowRenamedPage }) => ({
        skeleton,
        atlas,
        texture,
        ...(allowRenamedPage ? { allowRenamedPage: true } : {})
      }));
    write(out, 'bones-map.json', json(minimalBones));
  }
  if (options.upgrade) write(out, 'upgrade.json', json(options.upgrade));
  for (const { key, bytes } of assets) write(out, 'web/' + key, bytes);
  if (network) {
    write(out, 'web/' + network.browserPath, read(network.vendorPath));
    if (network.table) {
      write(out, 'web/table-session.mjs', fs.readFileSync(new URL('./table-session.mjs', import.meta.url)));
      write(out, 'web/EraserSanGuoSha-LICENSE.txt', read('LICENSE'));
    }
    write(out, 'web/lobby-session.mjs', fs.readFileSync(new URL('./lobby-session.mjs', import.meta.url)));
  }
  write(out, 'web/index.html', network ? lobbyHtml(network.vendorSha256) : entryHtml);
  write(out, 'web/game.mjs', bundled.code);
  for (const { key, bytes } of [...playerFiles, ...basis]) write(out, 'web/' + key, bytes);
  for (const name of browserModules) write(out, 'web/' + name, fs.readFileSync(new URL(name, import.meta.url)));
  write(out, 'web/egret2d.mjs', engine);
  write(out, 'web/project.json', snapshot);
  write(out, 'history.json', take(store.exportHistory()));
  write(out, 'conversion.json', reportText);
  return report;
}
