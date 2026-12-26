// SPDX-License-Identifier: Apache-2.0
// Mesh, textured and shared GPU rendering: the private modules and names no entry may expose, and the Host types each
// explicit entry carries.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { root } from './common.mjs';
import { projectFacade } from './packages.mjs';
import { spinePlanFacade } from './spine.mjs';
const facade = await import('@egret/engine');
const gpuFacade = await import('@egret/engine/webgpu');
const contractsFacade = await import(new URL('../../packages/contracts/dist/index.js', import.meta.url));
const runtimeFacade = await import(new URL('../../packages/runtime/dist/index.js', import.meta.url));
// Mesh is one runtime singleton. Its slot module and authority stay private on
// every entry, including type-only declarations and aliased module re-exports.
const meshPrivate = ['MeshCaptureState', 'hasMeshState', 'readMeshState', 'writeMeshState'];
const m15ResourceEntries = [
  ['contracts/resources', await import('@egret/contracts/resources'), 'packages/contracts/dist/resources/index'],
  ['project/resources', await import('@egret/project/resources'), 'packages/project/dist/resources/index'],
  ['engine/resources', await import('@egret/engine/resources'), 'packages/engine/dist/resources'],
  ['engine/web/resources', await import('@egret/engine/web/resources'), 'packages/engine/dist/web/resources']
];
const meshEntries = [
  ...m15ResourceEntries,
  ['contracts', contractsFacade, 'packages/contracts/dist/index'],
  ['root', facade, 'packages/engine/dist/index'],
  ['webgpu', gpuFacade, 'packages/engine/dist/web/webgpu'],
  ['runtime', runtimeFacade, 'packages/runtime/dist/index']
];
for (const [entry, values, emittedEntry] of meshEntries) {
  const declaration = readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8');
  const emitted = readFileSync(path.join(root, emittedEntry + '.js'), 'utf8');
  for (const name of meshPrivate)
    if (name in values || new RegExp(`\\b${name}\\b`).test(declaration + '\n' + emitted))
      throw new Error(`${entry}: private Mesh authority leaked: ${name}`);
  if (/\bmeshDisplayState\b/.test(declaration + '\n' + emitted))
    throw new Error(`${entry}: private Mesh state module leaked`);
}
if (typeof runtimeFacade.Mesh2D !== 'function') throw new Error('runtime: public Mesh2D singleton missing');
if (typeof facade.Mesh2D !== 'function') throw new Error('root: public Mesh2D singleton missing');
if (facade.Mesh2D !== runtimeFacade.Mesh2D) throw new Error('root: Mesh2D runtime identity mismatch');
for (const [entry, values] of [
  ['contracts', contractsFacade],
  ['webgpu', gpuFacade]
])
  if ('Mesh2D' in values) throw new Error(`${entry}: public Mesh2D value belongs only to runtime/root`);
for (const [entry, declarationPath, target] of [
  ['root', 'packages/engine/dist/index.d.ts', '@egret/runtime'],
  ['runtime', 'packages/runtime/dist/index.d.ts', './Mesh2D.js']
]) {
  const declaration = readFileSync(path.join(root, declarationPath), 'utf8');
  const exports = [...declaration.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)].flatMap(
    match =>
      match[2]
        .split(',')
        .filter(name => name.trim() === 'Mesh2D')
        .map(() => ({ typeOnly: !!match[1], target: match[3] }))
  );
  if (exports.length !== 1 || exports[0].typeOnly || exports[0].target !== target)
    throw new Error(`${entry}: exact Mesh2D value declaration re-export mismatch`);
}
// NLB1 forwards one canonical value and one erased options type on its owners.
if (typeof runtimeFacade.NineSliceBitmap !== 'function' || facade.NineSliceBitmap !== runtimeFacade.NineSliceBitmap)
  throw new Error('NLB1: root/runtime singleton identity mismatch');
for (const [entry, values, prefix, target] of [
  ['root', facade, 'packages/engine', '@egret/runtime'],
  ['runtime', runtimeFacade, 'packages/runtime', './NineSliceBitmap.js']
]) {
  if ('NineSliceBitmapOptions' in values) throw new Error(entry + ': NLB1 options must be erased');
  for (const relative of [prefix + '/src/index.ts', prefix + '/dist/index.d.ts', prefix + '/dist/index.js']) {
    const code = readFileSync(path.join(root, relative), 'utf8');
    const ports = [...code.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)].flatMap(match =>
      match[2].split(',').map(member => ({ member: member.trim(), typeOnly: !!match[1], target: match[3] }))
    );
    for (const [name, typeOnly] of [
      ['NineSliceBitmap', false],
      ['NineSliceBitmapOptions', true]
    ]) {
      const named = ports.filter(port => new RegExp('\\b' + name + '\\b').test(port.member));
      const expected = typeOnly && relative.endsWith('.js') ? 0 : 1;
      if (
        named.length !== expected ||
        named.some(port => port.member !== name || port.typeOnly !== typeOnly || port.target !== target)
      )
        throw new Error(relative + ': NLB1 canonical barrel forwarding mismatch: ' + name);
    }
  }
}
// Other existing public routes keep their current surface and no panel authority.
for (const [entry, values, emittedEntry] of [
  ...m15ResourceEntries,
  ['contracts', contractsFacade, 'packages/contracts/dist/index'],
  ['webgpu', gpuFacade, 'packages/engine/dist/web/webgpu'],
  ['project', projectFacade, 'packages/project/dist/index'],
  ['project/spine', spinePlanFacade, 'packages/project/dist/spine/index'],
  ['runtime/text', await import('@egret/runtime/text'), 'packages/runtime/dist/text/index'],
  ['engine/text', await import('@egret/engine/text'), 'packages/engine/dist/text'],
  ['web/text', await import('@egret/engine/web/text'), 'packages/engine/dist/web/text'],
  ['web/input', await import('@egret/engine/web/input'), 'packages/engine/dist/web/input'],
  ['web/image', await import('@egret/engine/web/image'), 'packages/engine/dist/web/image']
]) {
  const code =
    readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8') +
    '\n' +
    readFileSync(path.join(root, emittedEntry + '.js'), 'utf8');
  if (
    Object.values(values).includes(runtimeFacade.NineSliceBitmap) ||
    /\b(?:NineSliceBitmap|NineSliceBitmapOptions)\b/.test(code)
  )
    throw new Error(entry + ': NLB1 panel surface belongs only to runtime/root');
}
const nineSliceBitmapDeclaration = readFileSync(path.join(root, 'packages/runtime/dist/NineSliceBitmap.d.ts'), 'utf8');
const nineSliceBitmapDeclaredNames = [
  ...nineSliceBitmapDeclaration.matchAll(
    /\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g
  )
]
  .map(match => match[1])
  .sort();
if (JSON.stringify(nineSliceBitmapDeclaredNames) !== JSON.stringify(['NineSliceBitmap', 'NineSliceBitmapOptions']))
  throw new Error('runtime: NLB1 exact leaf declaration surface mismatch');
// The content slot may publish only this exact private visual revision edge.
// Resource/display classes remain type-only; other imports keep their refusal.
const meshRevisionImport =
  'import { recordVisualChange, VISUAL_CONTENT, VISUAL_BINDING } from "./displayVisualState.js";';
const meshSourceRaw = readFileSync(path.join(root, 'packages/runtime/src/meshDisplayState.ts'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/[^\n]*/g, '');
const meshEmittedRaw = readFileSync(path.join(root, 'packages/runtime/dist/meshDisplayState.js'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/[^\n]*/g, '');
const revisionSourceCount = meshSourceRaw.split(meshRevisionImport).length - 1;
const revisionEmittedCount = meshEmittedRaw.split(meshRevisionImport).length - 1;
if (revisionSourceCount > 1 || revisionSourceCount !== revisionEmittedCount)
  throw new Error('runtime: Mesh revision import must match source and emission exactly once');
const meshStateSource = meshSourceRaw.replace(meshRevisionImport, '');
for (const match of meshStateSource.matchAll(/\bimport\b/g))
  if (!/^import\s+type\b/.test(meshStateSource.slice(match.index)))
    throw new Error('runtime: Mesh state source imports must be type-only');
const meshStateEmitted = meshEmittedRaw.replace(meshRevisionImport, '');
if (/\bimport\b|\bexport\s*(?:\*|\{[^}]*\})\s*from\s*["']/.test(meshStateEmitted))
  throw new Error('runtime: Mesh state emitted value import/backedge');
const meshStateDeclaration = readFileSync(path.join(root, 'packages/runtime/dist/meshDisplayState.d.ts'), 'utf8');
const meshStateNames = [
  ...meshStateDeclaration.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)
]
  .map(match => match[1])
  .sort();
if (JSON.stringify(meshStateNames) !== JSON.stringify([...meshPrivate].sort()))
  throw new Error('runtime: Mesh state private declaration surface mismatch');
// Task 5 entry controls; Mesh guards above retain their existing reasons.
const texturedPrivate = [
  'targetEngines',
  'targetHosts',
  'targetBakes',
  'targetSamples',
  'TargetSurface2D',
  'TargetEngine2D',
  'TargetHost2D',
  'readTargetGL',
  'readTargetGPU',
  'registerSharedFrame',
  'readOwnedSharedFrame',
  'registerDetachedGraphicsCapture',
  'readDetachedGraphicsCapture',
  'sharedRenderFrame2DBrand',
  'CapturedEngineFramePorts',
  'startEngine',
  'referencedTuples',
  'flattenClips',
  'readMeshCaptureImage',
  'observeRejectedRenderResult'
];
const texturedPrivateModules = ['texturedFrameState', 'meshCaptureSnapshot'];
const texturedWorkspaceNames = ['collectSharedFrameContent', 'CapturedSharedContent2D'];
for (const [entry, values, emittedEntry] of meshEntries) {
  const declaration = readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8');
  const emitted = readFileSync(path.join(root, emittedEntry + '.js'), 'utf8');
  for (const name of texturedPrivate)
    if (name in values || new RegExp(`\\b${name}\\b`).test(declaration + '\n' + emitted))
      throw new Error(`${entry}: private textured-frame authority leaked: ${name}`);
  for (const name of texturedPrivateModules)
    if (new RegExp(`\\b${name}\\b`).test(declaration + '\n' + emitted))
      throw new Error(`${entry}: private textured-frame module leaked: ${name}`);
  if (entry !== 'runtime')
    for (const name of texturedWorkspaceNames)
      if (name in values || new RegExp(`\\b${name}\\b`).test(declaration + '\n' + emitted))
        throw new Error(`${entry}: textured-frame workspace port leaked: ${name}`);
}
const texturedRegistryEmitted = readFileSync(
  path.join(root, 'packages/engine/dist/internal/texturedFrameState.js'),
  'utf8'
)
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/[^\n]*/g, '');
if (/\bimport\b|\bexport\s*(?:\*|\{[^}]*\})\s*from\s*["']/.test(texturedRegistryEmitted))
  throw new Error('engine: completed-frame registry emitted import/backedge');

// New typed GPU host ports stay on their explicit entry; private implementation
// names and module paths cannot be hidden by a public alias or type-only export.
const privateTexturedGPU = [
  'TexturedPreparationLimits2D',
  'TexturedPreparationSnapshot2D',
  'TexturedPreparationBudget2D',
  'MeshPoint2D',
  'MeshClipPolicy2D',
  'createMeshClipPolicy2D',
  'MeshStageCounters2D',
  'PreparedMesh2D',
  'attachTexturedMeshAttributes2D',
  'prepareTexturedMesh2D',
  'PackedTexturedMesh2D',
  'TexturedMeshPackingAllocationError',
  'packTexturedMesh2D',
  'AdmittedTexturedCommand2D',
  'TexturedFrameAdmission2D',
  'PreparedTexturedDraw2D',
  'prepareTexturedDraws2D',
  'TexturedFrameAdmissionOptions2D',
  'TexturedFrameAdmissionError2D',
  'admitTexturedFrame2D',
  'noteOwnedPreparationFailure',
  'runOwnedPreparationScope',
  'TexturedSubmissionStorageOptions2D',
  'TexturedSubmissionHardware2D',
  'TexturedSubmissionOwnerSnapshot2D',
  'TexturedSubmissionRequest2D',
  'TexturedDrawStorage2D',
  'TexturedSubmissionStorage2D',
  'PackedTexturedDraw2D',
  'TexturedPayloadOperations2D',
  'TexturedSubmissionAdmissionError2D',
  'isTexturedSubmissionAdmissionError2D',
  'planTexturedSubmissionStorage2D',
  'FIRST_PARTY_OPERATIONS',
  'TexturedSubmissionPlan2D',
  'prepareTexturedSubmission2D',
  'PackedTexturedPayload2D',
  'packTexturedDrawPayloads2D',
  'materializeTexturedSubmission2D',
  'createWebGPUBufferPool',
  'SubmissionBufferRole',
  'SubmissionBufferRequest',
  'BufferHandle',
  'SubmissionBufferLease',
  'BufferReusePlan',
  'BufferReturnPlan',
  'WebGPUBufferPool',
  'createWebGPUBindingCache',
  'DrawBindingKey',
  'DrawBindingCandidate',
  'WebGPUBindingCache',
  'planTexturedImageProjections',
  'createWebGPUTexturedPipeline',
  'createWebGPUTexturedMeshPipeline',
  'encodeWebGPUTexturedMesh',
  'TEXTURED_MODE',
  'TEXTURED_OWNERS',
  'TEXTURED_OPTIONS',
  'TEXTURED_FUNCTIONS',
  'TEXTURED_LIMITS',
  'SharedSubmissionPlan2D',
  'TexturedConfiguration',
  'TexturedWebGPUConfiguration',
  'admitTexturedWebGPUOptions',
  'createTexturedWebGPUHostInternal',
  'TEXTURED_SCENE_MODE',
  'TexturedB1WebGPUHost',
  'createTexturedB1WebGPUHostInternal',
  'createTexturedB1WebGPUHost',
  'renderSceneTexturedOwnedFrame',
  'packTexturedSubmission2D',
  'TexturedSceneReservation2D'
];
const privateTexturedGPUModules = [
  'texturedPreparationBudget2D',
  'prepareTexturedMesh2D',
  'packTexturedMesh2D',
  'prepareTexturedDraws2D',
  'admitTexturedFrame2D',
  'ownedPreparationFailure2D',
  'prepareTexturedSubmission2D',
  'texturedWebGPUOptions',
  'webgpuTexturedPass',
  'webgpuTexturedMeshPass',
  'webgpuBufferPool',
  'webgpuBindingCache'
];
const publicTexturedGPUTypes = ['TexturedWebGPUHost', 'TexturedWebGPUHostOptions', 'TexturedWebGPUHostStatus'];
const sharedGPUTypes = [
  'SharedWebGPUHost',
  'SharedWebGPUHostOptions',
  'SharedWebGPUHostStatus',
  'SharedWebGPUReadback'
];
const completeGPUValues = ['createSharedWebGPUHost'];
for (const [entry, values, emittedEntry] of meshEntries) {
  const declaration = readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8');
  const emitted = readFileSync(path.join(root, emittedEntry + '.js'), 'utf8');
  const text = declaration + '\n' + emitted;
  for (const name of privateTexturedGPU)
    if (name in values || new RegExp('\\b' + name + '\\b').test(text))
      throw new Error(entry + ': private textured GPU port leaked: ' + name);
  for (const name of privateTexturedGPUModules)
    if (new RegExp('\\b' + name + '\\b').test(text))
      throw new Error(entry + ': private textured GPU module leaked: ' + name);
  if (entry !== 'webgpu')
    for (const name of publicTexturedGPUTypes)
      if (name in values || new RegExp('\\b' + name + '\\b').test(text))
        throw new Error(entry + ': GPU-only textured host type leaked: ' + name);
}
if (JSON.stringify(Object.keys(gpuFacade)) !== JSON.stringify(completeGPUValues))
  throw new Error('webgpu facade leaks private helpers');
const gpuExport = JSON.parse(readFileSync(path.join(root, 'packages/engine/package.json'), 'utf8')).exports['./webgpu'];
if (JSON.stringify(gpuExport) !== JSON.stringify({ types: './dist/web/webgpu.d.ts', import: './dist/web/webgpu.js' }))
  throw new Error('webgpu export mapping mismatch');
if (completeGPUValues.some(name => name in facade)) throw new Error('GPU factory leaks into the root entry');
const imageValues = ['IMAGE_LIMITS_2D', 'copyImageData2DPixels', 'createImageData2D', 'isImageData2D'];
// Block-compressed 2D pictures and the page colour rule that the content build shares with the engine.
const compressedImageValues = [
  'copyCompressedImageData2DBlocks',
  'createCompressedImageData2D',
  'isCompressedImageData2D',
  'premultiplyImageData2D'
];
const geometryValues = ['createTexturedGeometry2D', 'isTexturedGeometry2D'];
const geometryTypes = ['TexturedFloatArray2D', 'TexturedIndexArray2D', 'TexturedGeometry2DInput', 'TexturedGeometry2D'];
const contractValues = [...imageValues, ...compressedImageValues, ...geometryValues].sort();
const sharedContractValues = [
  'createSharedMaterial2D',
  'createSharedGeometry2D',
  'isSharedMaterial2D',
  'isSharedGeometry2D',
  'SHARED_FRAME_PROFILE_2D'
];
// The one written sRGB byte table, shared by the runtime, the engine core and rendering. It is not an engine entry value.
const colorContractValues = ['decodeSRGBByte'];
const completeContractValues = [...contractValues, ...sharedContractValues, ...colorContractValues].sort();
if (JSON.stringify(Object.keys(contractsFacade)) !== JSON.stringify(completeContractValues))
  throw new Error('contracts: executable image/geometry export surface mismatch');
for (const name of [...imageValues, ...compressedImageValues])
  if (typeof contractsFacade[name] !== 'function' && !imageValues.includes(name))
    throw new Error(`contracts: ${name} is not a function`);
  else if (facade[name] !== contractsFacade[name]) throw new Error(`engine: image contract identity mismatch: ${name}`);
for (const name of geometryValues)
  if (typeof contractsFacade[name] !== 'function' || facade[name] !== contractsFacade[name])
    throw new Error(`engine: geometry contract identity mismatch: ${name}`);
for (const name of colorContractValues)
  if (typeof contractsFacade[name] !== 'function' || name in facade || name in gpuFacade)
    throw new Error(`contracts: sRGB byte table leaked or missing: ${name}`);
// Exact accepted Mesh root plus the opt-in factory and shared literal.
const texturedRootValues = [
  'Engine',
  'createEngine',
  'createEngineForProfile',
  'animate',
  'CancellationController',
  'EgretError',
  'describeErrorCode',
  'setErrorLanguage',
  'getErrorLanguage',
  'Event',
  'createEventType',
  'EventDispatcher',
  'DisplayObject',
  'DisplayObjectContainer',
  'Scope',
  'Stage',
  'AssetManager',
  'AssetLease',
  'createAssetType',
  'createAssetRef',
  'Sprite',
  'Graphics',
  'Shape',
  'Point',
  'Rectangle',
  'Matrix',
  'createTimer',
  'after',
  ...imageValues,
  ...geometryValues,
  'Texture',
  'createTexture',
  'isTexture',
  'Bitmap',
  'Mesh2D',
  'NineSliceBitmap',
  'createSequenceClip',
  'SequencePlayer',
  'ByteReader',
  'BYTE_READER_LIMITS',
  'ByteWriter',
  'BYTE_WRITER_LIMITS',
  'createNineSliceGeometry2D',
  'createSpriteSheet'
].sort();
const completeRootValues = [
  ...texturedRootValues,
  'createSharedMaterial2D',
  'createSharedGeometry2D',
  'SHARED_FRAME_PROFILE_2D',
  'createTextureView',
  'createWritableTexture',
  'gameDragRuntime',
  ...compressedImageValues
].sort();
if (
  typeof facade.createEngineForProfile !== 'function' ||
  JSON.stringify(Object.keys(facade)) !== JSON.stringify(completeRootValues)
)
  throw new Error('root: executable textured-frame export surface mismatch');
// The legacy and textured frame records were removed; no entry may present their names again.
const removedFrameTypes = [
  'RenderFrame2D',
  'RenderCommand2D',
  'RectangleCommand2D',
  'ImageCommand2D',
  'RenderHostAdapter',
  'TexturedFrameProfile2D',
  'TexturedMeshCommand2D',
  'TexturedRenderCommand2D',
  'TexturedRenderFrame2D',
  'TexturedRenderHostAdapter',
  'TEXTURED_FRAME_PROFILE_2D'
];
for (const [entry, values, declarationPath] of [
  ['contracts', contractsFacade, 'packages/contracts/dist/index.d.ts'],
  ['root', facade, 'packages/engine/dist/index.d.ts'],
  ['runtime', runtimeFacade, 'packages/runtime/dist/index.d.ts']
]) {
  const declaration = readFileSync(path.join(root, declarationPath), 'utf8');
  // Exported names only: Matrix2D, Rectangle2D and ClipRectangle2D still come from the module RenderFrame2D.
  const names = [...declaration.matchAll(/export(?:\s+type)?\s*\{([^}]+)\}/g)].flatMap(match =>
    match[1].split(',').map(name =>
      name
        .trim()
        .split(/\s+as\s+/)
        .pop()
    )
  );
  for (const name of removedFrameTypes)
    if (name in values || names.includes(name))
      throw new Error(`${entry}: removed frame record presented again: ${name}`);
}

for (const [entry, values, declarationPath] of [
  ['contracts', contractsFacade, 'packages/contracts/dist/index.d.ts'],
  ['root', facade, 'packages/engine/dist/index.d.ts']
]) {
  const declaration = readFileSync(path.join(root, declarationPath), 'utf8');
  const types = [...declaration.matchAll(/export type\s*\{([^}]+)\}\s*from\s*["'][^"']+["'];?/g)].flatMap(match =>
    match[1].split(',').map(name => name.trim())
  );
  for (const name of geometryTypes)
    if (name in values || types.filter(type => type === name).length !== 1)
      throw new Error(`${entry}: geometry type-only export mismatch: ${name}`);
}
// The owned value module exposes precisely the six specified names. Its private
// identity symbol/registry and capacity policy are not public declarations.
const geometryDeclaration = readFileSync(path.join(root, 'packages/contracts/dist/TexturedGeometry2D.d.ts'), 'utf8');
const geometryDeclaredNames = [
  ...geometryDeclaration.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)
]
  .map(match => match[1])
  .sort();
if (JSON.stringify(geometryDeclaredNames) !== JSON.stringify([...geometryTypes, ...geometryValues].sort()))
  throw new Error('contracts: geometry declaration surface mismatch');
// Private rectangle and future mixed/image preparation ports remain unavailable
// on every public entry, in runtime values and emitted declaration exports.
const privateRendering = [
  'RectangleFrame2D',
  'copyFrame2D',
  'copyCanvasFrame',
  'prepareRectangles2D',
  'FrameCopyOptions',
  'RectanglePreparationOptions',
  'PreparedRectangles2D',
  'FrameCopyError',
  'FrameInputReadError',
  'GeometryPreparationError',
  'copyMixedFrame2D',
  'imageFrameBudget',
  'prepareImages2D',
  'packImageVertices2D',
  'CapturedContent2D',
  'collectFrameContent',
  'Matrix4',
  'Vector4',
  'Math3DErrorCode',
  'Math3DError',
  'createMatrix4',
  'createVector4',
  'multiplyMatrix4',
  'transformHomogeneous4',
  'DepthRange3D',
  'DepthDirection3D',
  'DepthConvention3D',
  'Projection3D',
  'createPerspectiveProjection3D',
  'createOrthographicProjection3D',
  'MeshGeometry3D',
  'MeshGeometry3DErrorCode',
  'MeshGeometry3DError',
  'MeshGeometry3DErrorOrigin',
  'createMeshGeometry3D',
  'isMeshGeometry3D',
  'getMeshGeometry3DErrorOrigin',
  'PackedMeshGeometry3D',
  'MeshPacking3DErrorCode',
  'MeshPacking3DErrorOrigin',
  'MeshPacking3DError',
  'packMeshGeometry3D',
  'getMeshPacking3DErrorOrigin',
  'SceneProjectionInput3D',
  'SceneDrawInput3D',
  'SceneInput3D',
  'SceneDraw3D',
  'SceneFrame3D',
  'createSceneFrame3D',
  'isSceneFrame3D',
  'Scene3DErrorOrigin',
  'Scene3DErrorCode',
  'Scene3DError',
  'getScene3DErrorOrigin',
  'B1SceneStatus',
  'B1WebGPUHost',
  'createB1WebGPUHost',
  'createB1WebGPUHostInternal',
  'B1BuiltinProtocol',
  'getBuiltinB1Protocol',
  'isBuiltinB1Protocol',
  'createWebGPUMeshPipeline',
  'encodeWebGPUMesh'
];
const privateCapture = [
  'isStageRoot',
  'CaptureImageBudget',
  'BitmapCaptureState',
  'bitmapCaptureState',
  'readBitmapImage',
  'TextureSnapshot2D',
  'readTextureSnapshot',
  'isAssetLease',
  'readAssetLeaseValue'
];
const privateCoordinates = [
  'composeDisplayTransform',
  'queryDisplayPoint',
  'invertCoordinatePoint',
  'decodeFiniteDyadic',
  'sumDyadicProducts',
  'roundDyadicRatio',
  'Dyadic'
];
const privateBounds = [
  'queryDisplayBounds',
  'hasBitmapState',
  'readBitmapState',
  'writeBitmapState',
  'childCountOf',
  'childAtOf'
];
for (const [entry, values] of [
  ['contracts', contractsFacade],
  ['root', facade],
  ['webgpu', gpuFacade]
]) {
  const declarationPath =
    entry === 'contracts'
      ? 'packages/contracts/dist/index.d.ts'
      : entry === 'root'
        ? 'packages/engine/dist/index.d.ts'
        : 'packages/engine/dist/web/webgpu.d.ts';
  const declaration = readFileSync(path.join(root, declarationPath), 'utf8');
  for (const name of [...privateRendering, ...privateCapture, ...privateCoordinates, ...privateBounds])
    if (name in values || new RegExp(`\\b${name}\\b`).test(declaration))
      throw new Error(`${entry}: private rendering port leaked: ${name}`);
}
const runtimeDeclaration = readFileSync(path.join(root, 'packages/runtime/dist/index.d.ts'), 'utf8');
if (
  typeof runtimeFacade.collectSharedFrameContent !== 'function' ||
  !/export type\s*\{\s*CapturedSharedContent2D\s*\}/.test(runtimeDeclaration)
)
  throw new Error('runtime: low-level capture port missing');
for (const name of [...privateCapture, ...privateCoordinates, ...privateBounds])
  if (name in runtimeFacade || new RegExp(`\\b${name}\\b`).test(runtimeDeclaration))
    throw new Error(`runtime: private authority leaked: ${name}`);
for (const internal of [
  'collectFrameCommands',
  'createScope',
  'createStage',
  'constructEngine',
  'createAssetManager',
  'createAssetLease',
  'revokeAssetLease',
  'assertAssetRef',
  'assertAssetType',
  'reportDiagnostic',
  'bind',
  'engineOf',
  'ownerOf'
]) {
  if (internal in facade) throw new Error(`Internal lifecycle port leaked: ${internal}`);
}
// Keep retained private-port reasons above this exact type-only facade check.
const m15SessionTypes = ['SharedDeviceSessionState', 'SharedDeviceSessionStatus', 'SharedHostResourceStatus'];
const m15UploadTypes = [
  'SharedFrameUploadOptions',
  'SharedFrameUploadReady',
  'SharedFrameSubmission',
  'SharedFrameUpload'
];
const m15SharedHostTypes = [...m15SessionTypes, ...m15UploadTypes];
const m15SharedHostTypeClauses =
  "export type { SharedDeviceSessionState, SharedDeviceSessionStatus, SharedHostResourceStatus } from './shared/sharedDeviceSession.js'; export type { SharedFrameUploadOptions, SharedFrameUploadReady, SharedFrameSubmission, SharedFrameUpload } from './shared/sharedFrameUpload.js';";
// The kept layers of the shared WebGPU Host, as the WebGL2 entry has them.
const gpuLayerTypes = [
  'SharedWebGPULayer2D',
  'SharedWebGPULayerEffect2D',
  'SharedWebGPULayerPlacement2D',
  'SharedWebGPULayerStatus'
];
const expectedGPUTypeNames = [
  'WebGPUHostState',
  'WebGPUHostErrorCode',
  'WebGPUHostFailure',
  'WebGPUHostDiagnostic',
  'WebGPUHostOptions',
  'WebGPUReadback',
  'WebGPUHostStatus',
  ...sharedGPUTypes,
  ...gpuLayerTypes,
  ...m15SharedHostTypes
].sort();
const gpuDeclaration = readFileSync(path.join(root, 'packages/engine/dist/web/webgpu.d.ts'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/[^\n]*/g, '');
const actualGPUTypeNames = [...gpuDeclaration.matchAll(/export type\s*\{([^}]+)\}\s*from\s*["'][^"']+["'];?/g)]
  .flatMap(match => match[1].split(',').map(name => name.trim()))
  .sort();
const actualGPUValueNames = [...gpuDeclaration.matchAll(/export\s*\{([^}]+)\}\s*from\s*["'][^"']+["'];?/g)]
  .flatMap(match => match[1].split(',').map(name => name.trim()))
  .sort();
const gpuDeclarationRemainder = gpuDeclaration
  .replace(/export(?: type)?\s*\{[^}]+\}\s*from\s*["'][^"']+["'];?/g, '')
  .trim();
if (
  JSON.stringify(actualGPUTypeNames) !== JSON.stringify(expectedGPUTypeNames) ||
  JSON.stringify(actualGPUValueNames) !== JSON.stringify(completeGPUValues) ||
  gpuDeclarationRemainder
)
  throw new Error('webgpu: exact type-only host export surface mismatch');

// M1.3 has one explicit shared profile; the retained checks above are unchanged.
// No contract guard, captured-frame authority or GPU helper is a root SDK port.
const sharedContractTypeModules = {
  SharedMaterial2D: ['SharedMaterialInput2D', 'SharedMaterial2D'],
  SharedGeometry2D: ['SharedFloatArray2D', 'SharedIndexArray2D', 'SharedGeometryInput2D', 'SharedGeometry2D'],
  TextureViewRegion2D: ['TextureViewRegionInput2D', 'TextureViewRegion2D'],
  SharedRenderFrame2D: [
    'SharedFrameProfile2D',
    'SharedOutputAlpha2D',
    'SharedBlendSpace2D',
    'SharedFrameOptions2D',
    'SharedPage2D',
    'SharedRegion2D',
    'SharedDrawState2D',
    'SharedRectangleCommand2D',
    'SharedImageCommand2D',
    'SharedMeshCommand2D',
    'SharedBarrierCommand2D',
    'SharedEffect2D',
    'SharedGlow2D',
    'SharedRenderCommand2D',
    'SharedRenderFrame2D',
    'SharedRenderHostAdapter',
    'SharedShaderTarget2D',
    'SharedShaderText2D',
    'SharedShaderFinding2D',
    'SharedShaderTexture2D',
    'SharedShader2D',
    'SharedShaderUse2D',
    'SharedShaderCall2D',
    'SharedShaderFilter2D'
  ]
};
function sharedForward(text, name, typeOnly, target, file) {
  const rows = [...text.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)]
    .flatMap(match =>
      match[2].split(',').map(member => ({ member: member.trim(), typeOnly: !!match[1], target: match[3] }))
    )
    .filter(row => new RegExp('\\b' + name + '\\b').test(row.member));
  if (rows.length !== 1 || rows[0].member !== name || rows[0].typeOnly !== typeOnly || rows[0].target !== target)
    throw new Error('M13: canonical shared forwarding mismatch: ' + file + '/' + name);
}
for (const [leaf, names] of Object.entries(sharedContractTypeModules)) {
  const declared = readFileSync(path.join(root, 'packages/contracts/dist/' + leaf + '.d.ts'), 'utf8');
  const values =
    leaf === 'SharedMaterial2D'
      ? ['createSharedMaterial2D', 'isSharedMaterial2D']
      : leaf === 'SharedGeometry2D'
        ? ['createSharedGeometry2D', 'isSharedGeometry2D']
        : leaf === 'SharedRenderFrame2D'
          ? ['SHARED_FRAME_PROFILE_2D']
          : [];
  // A local alias is an export even without a new declaration. Only TypeScript's
  // empty module marker is permitted alongside the enumerated declarations.
  const exportText = declared.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  if (
    /\bexport\s+(?:type\s+)?\*/.test(exportText) ||
    [...exportText.matchAll(/\bexport\s+(type\s+)?\{([^}]*)\}([^;\n]*)/g)].some(
      match => match[1] || match[2].trim() || match[3].trim()
    )
  )
    throw new Error('M13: exact shared contract leaf mismatch: ' + leaf);
  const exported = [
    ...declared.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)
  ]
    .map(match => match[1])
    .sort();
  if (JSON.stringify(exported) !== JSON.stringify([...names, ...values].sort()))
    throw new Error('M13: exact shared contract leaf mismatch: ' + leaf);
  for (const [owner, target] of [
    ['contracts', './' + leaf + '.js'],
    ['engine', '@egret/contracts']
  ])
    for (const relative of ['src/index.ts', 'dist/index.d.ts']) {
      const file = 'packages/' + owner + '/' + relative,
        text = readFileSync(path.join(root, file), 'utf8');
      for (const name of names) sharedForward(text, name, true, target, file);
      for (const name of values.filter(name => owner === 'contracts' || !name.startsWith('isShared')))
        sharedForward(text, name, false, target, file);
    }
}
for (const name of ['createSharedMaterial2D', 'createSharedGeometry2D'])
  if (typeof contractsFacade[name] !== 'function' || facade[name] !== contractsFacade[name])
    throw new Error('M13: shared contract factory identity mismatch: ' + name);
if (
  contractsFacade.SHARED_FRAME_PROFILE_2D !== 'egret.shared-frame2d/1' ||
  facade.SHARED_FRAME_PROFILE_2D !== contractsFacade.SHARED_FRAME_PROFILE_2D
)
  throw new Error('M13: shared profile literal mismatch');
for (const name of ['isSharedMaterial2D', 'isSharedGeometry2D']) {
  if (typeof contractsFacade[name] !== 'function')
    throw new Error('M13: contracts shared brand guard missing: ' + name);
  for (const [entry, values, stem] of meshEntries.filter(row => row[0] !== 'contracts')) {
    const text =
      readFileSync(path.join(root, stem + '.d.ts'), 'utf8') +
      '\n' +
      readFileSync(path.join(root, stem + '.js'), 'utf8');
    if (name in values || new RegExp('\\b' + name + '\\b').test(text))
      throw new Error('M13: shared brand guard leaked outside contracts: ' + entry);
  }
}
if (
  typeof runtimeFacade.createTextureView !== 'function' ||
  facade.createTextureView !== runtimeFacade.createTextureView
)
  throw new Error('M13: TextureView factory identity mismatch');
for (const [owner, target] of [
  ['runtime', './Texture.js'],
  ['engine', '@egret/runtime']
])
  for (const relative of ['src/index.ts', 'dist/index.d.ts', 'dist/index.js']) {
    const file = 'packages/' + owner + '/' + relative;
    sharedForward(readFileSync(path.join(root, file), 'utf8'), 'createTextureView', false, target, file);
  }
for (const relative of ['src/index.ts', 'dist/index.d.ts', 'dist/index.js']) {
  const file = 'packages/runtime/' + relative,
    text = readFileSync(path.join(root, file), 'utf8');
  sharedForward(text, 'collectSharedFrameContent', false, './sharedFrameCapture.js', file);
  if (!relative.endsWith('.js')) sharedForward(text, 'CapturedSharedContent2D', true, './sharedFrameCapture.js', file);
}
const sharedMeshDeclaration = readFileSync(path.join(root, 'packages/runtime/dist/Mesh2D.d.ts'), 'utf8').replace(
  /\s+/g,
  ''
);
for (const exact of [
  'exportdeclareclassMesh2D<GextendsTexturedGeometry2D|SharedGeometry2D=TexturedGeometry2D>extendsDisplayObject{',
  'constructor(textureLease:AssetLease<Texture>,geometry:G);',
  'getgeometry():G|undefined;',
  'setContent(textureLease:AssetLease<Texture>,geometry:G):void;'
])
  if (sharedMeshDeclaration.split(exact).length !== 2)
    throw new Error('M13: Mesh2D canonical generic contract mismatch');
for (const [entry, values, stem] of meshEntries.filter(row => row[0] !== 'webgpu')) {
  const text =
    readFileSync(path.join(root, stem + '.d.ts'), 'utf8') + '\n' + readFileSync(path.join(root, stem + '.js'), 'utf8');
  for (const name of sharedGPUTypes)
    if (name in values || new RegExp('\\b' + name + '\\b').test(text))
      throw new Error('M13: shared GPU type leaked outside optional entry: ' + entry);
}
for (const relative of ['web/webgpu.ts', 'dist/web/webgpu.d.ts', 'dist/web/webgpu.js']) {
  const file = 'packages/engine/' + relative,
    text = readFileSync(path.join(root, file), 'utf8');
  sharedForward(text, 'createSharedWebGPUHost', false, './webgpu/WebGPUHost.js', file);
  if (!relative.endsWith('.js'))
    for (const name of sharedGPUTypes) sharedForward(text, name, true, './webgpu/WebGPUHost.js', file);
}
const privateSharedGPU = [
  'SharedStorageLimits2D',
  'SharedStorageFees2D',
  'SharedReadbackLayout2D',
  'SharedStoragePlan2D',
  'planSharedStorageFees2D',
  'withSharedReadbackLayout2D',
  'createRetentionLedger',
  'RetentionRequestBase',
  'KeyedRetentionRequest',
  'LedgerHandle',
  'LedgerLease',
  'LedgerPlan',
  'LedgerReturnPlan',
  'RetentionLedgerStatus',
  'RetentionSettlement',
  'RetentionLedger',
  'MeshPacking3DError',
  'MeshPacking3DErrorCode',
  'MeshPacking3DErrorOrigin',
  'PackedMeshGeometry3D',
  'PackedSharedDraw2D',
  'PackedSharedEntry2D',
  'PreparedSharedBarrier2D',
  'PreparedSharedBatchPlan2D',
  'PreparedSharedDraw2D',
  'PreparedSharedEntry2D',
  'PreparedSharedFrame2D',
  'RetentionBufferRequest',
  'RetentionHandle',
  'RetentionLease',
  'RetentionPlan',
  'RetentionRequest',
  'RetentionReturnPlan',
  'RetentionTargetRequest',
  'SHARED_BLENDS',
  'SharedB1BuiltinProtocol',
  'SharedDrawCommand2D',
  'SharedOwnerSnapshot2D',
  'SharedPoint2D',
  'SharedPreparationError',
  'SharedPreparationOptions2D',
  'SharedSceneStorage2D',
  'SharedStorageError2D',
  'SharedSubmissionStorage2D',
  'SharedWebGPUConfiguration',
  'WebGPURetentionPool',
  'admitSharedWebGPUOptions',
  'checkSharedCapacity2D',
  'copySharedPagePixels',
  'createSharedResolvePipeline',
  'createSharedWebGPUMeshPipeline',
  'createSharedWebGPUPipeline',
  'createWebGPURetentionPool',
  'decodeSharedSRGB',
  'encodeSharedSRGB',
  'encodeSharedWebGPUMesh',
  'getBuiltinSharedB1Protocol',
  'getSharedMeshPacking3DErrorOrigin',
  'isBuiltinSharedB1Protocol',
  'materializeSharedPages2D',
  'packSharedDraws2D',
  'packSharedMeshGeometry3D',
  'packSharedSubmission2D',
  'planSharedSubmission2D',
  'prepareSharedBatches2D',
  'prepareSharedDraws2D',
  'qualifySharedUV',
  'sharedFailure'
];
privateSharedGPU.push(
  'SharedResourcePending2D',
  'SharedResourceImages2D',
  'SharedResourceTotals2D',
  'SharedResourceStatusInput2D',
  'createPageCopyDiagnostics',
  'createUnknownNativeDiagnostics',
  'createReuseDiagnostics',
  'createPendingHighWater',
  'createImagesHighWater',
  'createResourceTotals',
  'raisePendingHighWater',
  'raiseImagesHighWater',
  'addResourceTotal',
  'sharedResourceStatus'
);
privateSharedGPU.push(
  'attachSharedSceneCardSources2D',
  'attachSharedSceneSources2D',
  'packSharedSceneCardUniform3D',
  'createSharedWebGPUCardPipeline',
  'createSharedWebGPUTexturedMeshPipeline',
  'packSharedSceneLambertUniform3D',
  'createSharedWebGPULambertMeshPipeline'
);
privateSharedGPU.push(
  'sharedFrameProfileRefusal2D',
  'sharedBackingExtent2D',
  'sharedEffectSlots2D',
  'walkSharedEffects2D',
  'SharedEffectWalk2D'
);
privateSharedGPU.push(
  'SharedLayerEffectInput2D',
  'SharedLayerEffect2D',
  'SharedLayerRead2D',
  'readSharedLayerEffect2D',
  'readSharedLayerPlacement2D',
  'sharedLayerBakeRefusal2D',
  'createSharedWebGPULayerPipeline',
  'SHARED_LAYER_UNIFORM_BYTES'
);
privateSharedGPU.push(
  'SharedLayerRevision2D',
  'SharedLayerSlot2D',
  'SharedLayerWrite2D',
  'SharedLayerWritePort2D',
  'SharedLayerLedger2D'
);
const privateSharedModules = [
  'sharedSubmissionStorage2D',
  'sharedRetentionLedger',
  'sharedResourceDiagnostics',
  'pagePreparation2D',
  'sharedPageResidency2D',
  'sharedLayers2D',
  'sharedLayerLedger2D',
  'packSharedDraws2D',
  'packSharedMeshGeometry3D',
  'prepareSharedDraws2D',
  'prepareSharedSubmission2D',
  'preparedSharedBatches2D',
  'sharedB1',
  'sharedColor2D',
  'sharedHostDeferred',
  'sharedWebGPUOptions',
  'webgpuRetentionPool',
  'webgpuSharedMeshPass',
  'webgpuSharedPass',
  'webgpuSharedResolvePass'
];
for (const [entry, values, stem] of meshEntries) {
  const text =
    readFileSync(path.join(root, stem + '.d.ts'), 'utf8') + '\n' + readFileSync(path.join(root, stem + '.js'), 'utf8');
  for (const name of [...privateSharedGPU, ...privateSharedModules])
    if (name in values || new RegExp('\\b' + name + '\\b').test(text))
      throw new Error('M13: private shared helper leaked: ' + entry + '/' + name);
}
// M13_SHARED_SURFACE_END

export {
  facade,
  gpuFacade,
  m15ResourceEntries,
  m15SessionTypes,
  m15SharedHostTypeClauses,
  m15SharedHostTypes,
  m15UploadTypes,
  meshEntries,
  meshPrivate,
  privateBounds,
  privateCapture,
  privateCoordinates,
  privateSharedGPU,
  privateSharedModules,
  privateTexturedGPU,
  runtimeFacade,
  sharedForward,
  texturedPrivate
};
