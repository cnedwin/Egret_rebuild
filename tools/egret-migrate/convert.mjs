// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createProjectStore, parseProjectTransaction, serializeProjectSnapshot } from '@egret/project';
import { ownerRelativePath, samePhysicalPath } from '../lib/file-identity.mjs';
import { browserBuildTypes } from '../verify-game.mjs';
import { hash, inspectLegacyProject, json, readProjectFile, refuse } from './inspect.mjs';
import { requiredFeature } from './compatibility.mjs';
import { reviewSelectedApis } from './gap-report.mjs';
import { engineBannerVersion, engineFeatures } from './doctor.mjs';
import { browserAdapterFiles } from './browser-adapter-files.mjs';
import { prepareMovieAtlases } from './movie-atlases.mjs';
import { normalizeLegacyPng } from './legacy-assets.mjs';
import { socketOrigin } from './lobby-session.mjs';
import { buildMappedSources, mapGeneratedLine } from './ts-transform.mjs';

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
<body>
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
  const importResult = store.commit({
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
      toolVersion: '1.0.4'
    },
    scope: { entityIds: [entity.id], fileIds: assetFiles.map(file => file.id), metadata: false, roots: true },
    operations: [
      ...assetFiles.map(file => ({ op: 'putFile', file })),
      { op: 'putEntity', entity },
      { op: 'setRoots', roots: [entity.id] }
    ]
  });
  if (importResult.status !== 'committed')
    refuse('MIGRATE_PROJECT_REFUSED', 'The import did not commit.', importResult.diagnostics);
  if (editText === undefined) return { store, receipt: importResult.receipt, repair: null };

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
    !isDeepStrictEqual(repairedData.theme, selection.theme) ||
    !isDeepStrictEqual(repairedData.sheets, selection.sheets) ||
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
  return { store, receipt: importResult.receipt, repair: edited.receipt };
}

export function buildGameModuleSource(sources, entry, theme, network) {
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

  const prefix = `import * as sdk from './egret2d.mjs';
import { launchLegacyWeb } from './legacy-web.mjs';
${lobbyImport}${tableImport}const response = await fetch('./project.json');
if (!response.ok) throw new Error('Could not open the migrated project');
const project = await response.json();
const { stage, manifest, admittedConfigs, resources, theme, sheets, bones, particles, moviePages, upgrade } = project.entities.find(item => item.id === 'e_client').data;
${socketSetup}const host = await ${network ? 'launchLobbyHost(socket, () => ' : ''}launchLegacyWeb(sdk, {
  canvas: document.querySelector('canvas'), ...stage, projectId: project.projectId, engineVersion: project.versions.engineVersion,
  theme, sheets, moviePages, nativeBones: bones !== undefined, particles: particles === true, upgrade,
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
  const { concatenated, lineRanges } = buildMappedSources(sources);
  const entryAlreadyRegistered =
    !network &&
    new RegExp(`\\bregisterClass\\s*\\(\\s*${entry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(concatenated);
  const effectiveMain = !network && entryAlreadyRegistered ? `return new ${entry}();` : main;
  const code = `${prefix}\n${concatenated}\n${registrations}\n    ${effectiveMain}\n  }\n})${network ? ')' : ''};\nexport { host };\n`;
  return { code, lineRanges, prefixLines };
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
function reviewEngine(selection, apiReview, bytes) {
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
  const selection = inspectLegacyProject(owner, options);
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
  const engineReview = reviewEngine(selection, apiReview, engine);
  if (options.strictApi && engineReview.missing.length)
    refuse('MIGRATE_ENGINE_FEATURES', 'The chosen browser bundle lacks required features.', engineReview);
  const sources = selection.sources.map(file => ({ key: file.path, bytes: read(file.path) }));
  const replacements = new Map();
  for (const conversion of selection.bones ?? []) {
    const neutral = Buffer.from(json(conversion.descriptor));
    replacements.set(conversion.skeletonPath, neutral);
    replacements.set(conversion.atlasPath, neutral);
  }
  const movie = prepareMovieAtlases(options.movieAtlases, selection, read, normalizeLegacyPng);
  const resourceTransforms = [...movie.transforms];
  const assets = selection.resources.files
    .filter(file => !movie.replaced.has(file.sourcePath))
    .map(file => {
      const original = read(file.sourcePath);
      const bytes = replacements.get(file.sourcePath) ?? normalizeLegacyPng(original, file.destinationPath);
      if (bytes !== original && !replacements.has(file.sourcePath))
        resourceTransforms.push({
          path: file.destinationPath,
          rule: 'png-rgba8-lossless',
          inputSha256: hash(original),
          outputSha256: hash(bytes)
        });
      return { key: file.destinationPath, bytes };
    });
  assets.push(...movie.assets);
  const assetFiles = assets.map(({ key, bytes }, index) => {
    const extension = path.posix.extname(key).toLowerCase();
    const mime = extraAssetMimes[extension] ?? browserBuildTypes[extension]?.split(';')[0];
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
  const { store, receipt, repair } = snapshotOf(
    selection,
    assetFiles,
    options.engineVersion,
    options.transaction,
    options.projectId,
    network,
    movie.plans,
    options.upgrade
  );
  const {
    code: generatedTs,
    lineRanges,
    prefixLines
  } = buildGameModuleSource(sources, selection.stage.entry, selection.theme, network);
  let bundled;
  try {
    bundled = await options.esbuild.transform(generatedTs, {
      loader: 'ts',
      format: 'esm',
      sourcefile: 'generated-legacy-client.ts',
      target: 'es2022',
      legalComments: 'inline'
    });
  } catch (error) {
    refuse(
      'MIGRATE_COMPILE',
      'Fix the indicated source and run conversion again from a new copy.',
      error.errors?.map(item => {
        const mapped = mapGeneratedLine(lineRanges, prefixLines, item.location?.line);
        return {
          message: item.text,
          ...(mapped ? { file: mapped.file, line: mapped.line } : { line: item.location?.line }),
          column: item.location?.column
        };
      }) ?? error.message
    );
  }
  const snapshot = take(serializeProjectSnapshot(store.getSnapshot()));
  const report = {
    schemaVersion: 1,
    status: 'converted',
    original: selection,
    apiReview,
    engineReview,
    target: { version: options.engineVersion, sha256: engineDigest },
    ...(options.previousTarget ? { previousTarget: options.previousTarget } : {}),
    rebuildInputs: {
      ...(options.strictApi ? { strictApi: true } : {}),
      sourceOrder: options.sources !== undefined,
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
      'egret2d.mjs',
      ...(network ? lobbyFiles : []),
      ...(network?.table ? ['table-session.mjs', 'EraserSanGuoSha-LICENSE.txt'] : []),
      ...assets.map(file => file.key)
    ]
  };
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
  for (const name of browserModules) write(out, 'web/' + name, fs.readFileSync(new URL(name, import.meta.url)));
  write(out, 'web/egret2d.mjs', engine);
  write(out, 'web/project.json', snapshot);
  write(out, 'history.json', take(store.exportHistory()));
  write(out, 'conversion.json', json(report));
  return report;
}
