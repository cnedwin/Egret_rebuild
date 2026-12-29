import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readBoundaryChecker, writeBoundaryChecker } from '../helpers/boundary-checker.mjs';

const repository = fileURLToPath(new URL('../..', import.meta.url));
const checker = readBoundaryChecker(repository);
const checkerHash = checker.hash;
const entryList = JSON.parse(checker.files.get('tools/boundaries/entry-points.json').toString('utf8'));
/** The runtime and engine entries, from the checker's one list, as package.json maps them. */
function entryPoints(name) {
  return Object.fromEntries(Object.entries(entryList[name]).map(([entry, file]) => [entry, { types: `./dist/${file}.d.ts`, import: `./dist/${file}.js` }]));
}
const ownedParent = path.resolve(repository, 'work');
const dependencies = { contracts: [], runtime: ['@egret/contracts'], engine: ['@egret/contracts', '@egret/runtime'], project: ['@egret/contracts'] };

// Synthetic facades prove tool policy/resolution only, never core or native behavior.
function fixture({ imported, missingCachedLayerTypes, missingCachedLayerEffectType, subtree = 'engine/rendering', declared = false, missingImageExport = false, missingGeometryExport, missingGeometryType, missingMesh, splitMesh = false, meshLeak, meshModuleLeak, meshWrongEntry, meshStateSourceValueImport = false, meshStateEmittedValueImport = false, profileLeak, profileModuleLeak, missingTexturedPort, missingProfileFactory = false, profileRegistryImport = false, registryLegitimateHosts = false, registryMapMutation, registryImporterProbe, hitTestMutation, mouseInputMutation, textInputMutation, skinMutation, hoverMutation, semanticsMutation, audioMutation, gamepadMutation, videoMutation, loopMutation, gameMutation, bitmapfontMutation, physics2dMutation, particlesMutation, tilemapMutation, cameraMutation, spineImportMutation, sharedMutation, sequenceMutation }, run) {
  mkdirSync(ownedParent, { recursive: true });
  const root = mkdtempSync(path.join(ownedParent, 'egret-boundary-policy-'));
  function write(relative, content) {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, typeof content === 'string' || content instanceof Uint8Array ? content : JSON.stringify(content));
  }
  try {
    writeBoundaryChecker(root, checker);
    for (const [name, allowed] of Object.entries(dependencies)) {
      const dependencyMap = Object.fromEntries(allowed.map(value => [value, 'workspace:*']));
      if (name === 'engine') {
        dependencyMap['robust-predicates'] = '3.0.3';
        if (declared) dependencyMap.constructor = '1.0.0';
      }
      if (name === 'project') dependencyMap['jsonc-parser'] = '3.3.1';
      const packageExports = name === 'runtime' || name === 'engine' ? entryPoints(name) : name === 'project' ? {'.':{types:'./dist/index.d.ts',import:'./dist/index.js'},'./spine':{types:'./dist/spine/index.d.ts',import:'./dist/spine/index.js'},'./atlas':{types:'./dist/atlas/index.d.ts',import:'./dist/atlas/index.js'},'./resources':{types:'./dist/resources/index.d.ts',import:'./dist/resources/index.js'}} : {'.':{types:'./dist/index.d.ts',import:'./dist/index.js'},'./resources':{types:'./dist/resources/index.d.ts',import:'./dist/resources/index.js'}};
      write(`packages/${name}/package.json`, { name: `@egret/${name}`, private: true, version: '0.0.0', type: 'module', dependencies: dependencyMap, ...(packageExports === undefined ? {} : {exports:packageExports}) });
      write(`packages/${name}/tsconfig.json`, { extends: '../../tsconfig.base.json', ...(name === 'project' ? {compilerOptions:{rootDir:'src',outDir:'dist'}} : {}), references: allowed.map(value => ({ path: `../${value.slice('@egret/'.length)}` })) });
      write(`packages/${name}/src/index.ts`, 'export {};\n');
      write(`packages/${name}/dist/index.js`, 'export {};\n');
      const exports = name === 'engine' ? { '.': './index.js', './webgpu':'./webgpu.js', './webgl2':'./webgl2.js', './text':'./text.js', './paragraph':'./paragraph.js', './web/paragraph':'./web-paragraph.js', './layout':'./layout.js', './animation':'./animation.js', './web/text':'./web-text.js', './web/image':'./web-image.js', './resources':'./resources.js', './web/resources':'./web-resources.js', './ui':'./ui.js', }
        : name === 'runtime' ? { '.': './index.js', './text':'./text.js', './paragraph':'./paragraph.js', './ui':'./ui.js' } : name === 'project' ? {'.':'./index.js','./spine':'./spine.js','./resources':'./resources.js'} : {'.':'./index.js','./resources':'./resources.js'};
      write(`node_modules/@egret/${name}/package.json`, { name: `@egret/${name}`, type: 'module', exports });
      write(`node_modules/@egret/${name}/index.js`, 'export {};\n');
      if (name === 'project') {
        // Synthetic policy fixture only; the project integration suite uses real builds.
        const values = ['DEFAULT_PROJECT_LIMITS','createProjectStore','openProjectHistory','parseProjectSnapshot','parseProjectTransaction','serializeProjectSnapshot'];
        write('node_modules/@egret/project/index.js', values.map(name => `export const ${name}=1;`).join('\n'));
        write('packages/project/dist/index.d.ts', readFileSync(path.join(repository,'packages/project/dist/index.d.ts')));
        // SP1-A synthetic declaration/resolution fixture, never animation behavior.
        write('packages/project/src/spine/index.ts',"export {createSpineImportPlan,SPINE_IMPORT_LIMITS} from './preflight.js';\nexport type {SpineImportInput,SpineTextSource,SpinePageBinding,SpineProvenance,SpineImportPlan,SpineImportResult,SpineImportDiagnostic,SpineImportDiagnosticCode,SpineSourceSpan,SpinePagePlan,SpineRegionPlan} from './types.js';\n");
        write('packages/project/dist/spine/index.d.ts',"export {createSpineImportPlan,SPINE_IMPORT_LIMITS} from './preflight.js';\nexport type {SpineImportInput,SpineTextSource,SpinePageBinding,SpineProvenance,SpineImportPlan,SpineImportResult,SpineImportDiagnostic,SpineImportDiagnosticCode,SpineSourceSpan,SpinePagePlan,SpineRegionPlan} from './types.js';\n");
        write('packages/project/dist/spine/index.js',"export {createSpineImportPlan,SPINE_IMPORT_LIMITS} from './preflight.js';\n");
        write('packages/project/dist/spine/preflight.js','export const SPINE_IMPORT_LIMITS=Object.freeze({}); export function createSpineImportPlan() {}\n');
        write('packages/project/dist/spine/types.js','export {};\n');
        write('node_modules/@egret/project/spine.js','export const SPINE_IMPORT_LIMITS=Object.freeze({}); export function createSpineImportPlan() {}\n');
        // Inert atlas facades support retained-entry isolation scans only.
        // Atlas import behavior remains in its dedicated integration suite.
        for (const file of ['packages/project/src/atlas/index.ts','packages/project/dist/atlas/index.js','packages/project/dist/atlas/index.d.ts'])
          write(file, 'export {};\n');

      }
      if (name === 'engine') {
        write('node_modules/@egret/engine/webgpu.js', '');
        write('packages/engine/dist/web/webgpu.js', '');
        // The mapped image route is an empty inert policy namespace, never a provider.
        for (const file of ['packages/engine/web/image.ts', 'packages/engine/dist/web/image.js', 'packages/engine/dist/web/image.d.ts'])
          write(file, 'export {};\n');
        write('node_modules/@egret/engine/web-image.js', "export * from '../../../packages/engine/dist/web/image.js';\n");
        // The optional layout namespace is inert here, like the image route above;
        // synthetic boundary controls establish policy, without running a planner.
        for (const file of ['packages/engine/src/layout.ts', 'packages/engine/src/layout/layoutTypes.ts',
          'packages/engine/dist/layout.js', 'packages/engine/dist/layout.d.ts',
          'packages/engine/dist/layout/layoutTypes.js', 'packages/engine/dist/layout/layoutTypes.d.ts'])
          write(file, 'export {};\n');
        write('node_modules/@egret/engine/layout.js', "export * from '../../../packages/engine/dist/layout.js';\n");
      }
    }
    // These are synthetic policy/resolution surfaces, never engine execution proof.
    const imageValues = ['IMAGE_LIMITS_2D','copyImageData2DPixels','createImageData2D','isImageData2D'];
    const compressedImageValues = ['copyCompressedImageData2DBlocks','createCompressedImageData2D','isCompressedImageData2D','premultiplyImageData2D'];
    const geometryValues = ['createTexturedGeometry2D','isTexturedGeometry2D'];
    const geometryTypes = ['TexturedFloatArray2D','TexturedIndexArray2D','TexturedGeometry2DInput','TexturedGeometry2D'];
    write('packages/contracts/dist/index.js', [
      ...imageValues.filter(name => !missingImageExport || name !== 'isImageData2D').map(name => 'export const '+name+' = 1;'),
      ...compressedImageValues.map(name => 'export function '+name+'() {}'),
      ...geometryValues.filter(name => name !== missingGeometryExport).map(name => 'export function '+name+'() {}'),
      // The one written sRGB byte table is a contracts value that no engine entry exports.
      'export function decodeSRGBByte() {}',
    ].join('\n'));
    const meshEngineValue = missingMesh === 'root' ? '' : splitMesh || missingMesh === 'runtime' ? 'export class Mesh2D {}\n' : "export {Mesh2D} from '../../../packages/runtime/dist/index.js';\n";
    write('node_modules/@egret/engine/index.js', "export * from '../../../packages/contracts/dist/index.js';\n" + meshEngineValue);
    for (const file of ['packages/contracts/dist/index.d.ts','packages/engine/dist/index.d.ts','packages/engine/dist/web/webgpu.d.ts']) write(file,'export {};\n');
    write('packages/engine/dist/web/webgpu.d.ts', "export type {WebGPUHostState,WebGPUHostErrorCode,WebGPUHostFailure,WebGPUHostDiagnostic,WebGPUHostOptions,WebGPUReadback,WebGPUHostStatus} from './webgpu/WebGPUHost.js';\n");
    const geometryReexports = 'export type {'+geometryTypes.filter(name => name !== missingGeometryType).join(',')+"} from './TexturedGeometry2D.js';\n";
    for (const file of ['packages/contracts/dist/index.d.ts','packages/engine/dist/index.d.ts']) write(file,geometryReexports);
    write('packages/engine/dist/index.d.ts', geometryReexports + (missingMesh === 'root' ? '' : "export {Mesh2D} from '@egret/runtime';\n"));
    write('packages/contracts/dist/TexturedGeometry2D.d.ts', [
      ...geometryTypes.map(name => 'export type '+name+' = unknown;'),
      ...geometryValues.map(name => 'export declare function '+name+'(): unknown;'),
    ].join('\n'));
    write('packages/runtime/dist/index.js',missingMesh === 'runtime' ? '' : 'export class Mesh2D {}\n');
    write('packages/runtime/dist/index.d.ts',missingMesh === 'runtime' ? '' : "export {Mesh2D} from './Mesh2D.js';\n");
    // Profile Task 5: complete valid executable/declaration surfaces first.
    const engineFixturePackage = JSON.parse(readFileSync(path.join(root,'packages/engine/package.json'),'utf8'));
    write('packages/engine/package.json', {...engineFixturePackage, imports:{'#egret-textured-frame-state':{types:'./dist/internal/texturedFrameState.d.ts',import:'./dist/internal/texturedFrameState.js'},'#egret-mouse-input':{types:'./dist/input/mouseInput.d.ts',import:'./dist/input/mouseInput.js'},'#egret-manifest-resources':{types:'./dist/assets/manifestResourceState.d.ts',import:'./dist/assets/manifestResourceState.js'},'#egret-pointer-input':{types:'./dist/input/pointerInput.d.ts',import:'./dist/input/pointerInput.js'},'#egret-keyboard-input':{types:'./dist/input/keyboardInput.d.ts',import:'./dist/input/keyboardInput.js'}}});
    const profileRootValues = ['Engine','createEngine','createEngineForProfile', 'animate','CancellationController','EgretError','describeErrorCode','setErrorLanguage','getErrorLanguage','Event','createEventType','EventDispatcher','DisplayObject','DisplayObjectContainer','Scope','Stage','AssetManager','AssetLease','createAssetType','createAssetRef','Sprite','Graphics','Texture','createTexture','isTexture','Bitmap','createSequenceClip','SequencePlayer','gameDragRuntime'];
    const profileRootFile = 'node_modules/@egret/engine/index.js';
    write(profileRootFile, readFileSync(path.join(root, profileRootFile), 'utf8') + profileRootValues.map(name => `export function ${name}() {}\n`).join(''));
    // T1 scaffolds are synthetic policy surfaces, never genuine assets or cache behavior.
    // Retain the three existing runtime values and every old mutation of them.
    const runtimeRootValues = ['CancellationController','EgretError','describeErrorCode','setErrorLanguage','getErrorLanguage','Scope','createScope','Event','createEventType',
      'EventDispatcher','DisplayObject','DisplayObjectContainer','Stage','createStage','reportDiagnostic','AssetManager',
      'createAssetManager','AssetLease','createAssetType','createAssetRef','Sprite','Graphics',
      'Texture','createTexture','isTexture','Bitmap','createSequenceClip','SequencePlayer',
      // Inert runtime values for the explicit display entry and the Engine commit boundary.
      'observeDisplay','getDisplayLifecycleStats','runDisplayBatch','attachBitmapCache','setSortableChildren','setZIndex',
      'getZIndex','getDrawOrder','getDrawOrderStatus','getPixelHitStats','enablePixelHit','createPixelHitMask'];
    write('packages/runtime/dist/index.js', readFileSync(path.join(root,'packages/runtime/dist/index.js'),'utf8')
      + runtimeRootValues.map(name => `export function ${name}() {}\n`).join(''));
    const textTypes = ['TextShadow','TextRasterRequestInput','TextSourceLine','TextRasterRequest','TextBounds2D','TextLineMetricsInput',
      'TextPlanInput','TextLineMetrics','TextRasterPlacement','TextRasterMetrics','TextRasterPlan','TextRasterLimits',
      'TextMeasureContext','TextRasterContext','TextRasterProvider','TextRasterCacheOptions','TextRasterAcquireOptions',
      'PreparedTextRaster','TextRasterCacheStatus','TextRasterCache'];
    const textTypeScaffold = textTypes.map(name => `export type ${name} = unknown;\n`).join('');
    write('packages/runtime/src/text/types.ts', textTypeScaffold);
    write('packages/runtime/dist/text/types.d.ts', textTypeScaffold);
    write('packages/runtime/dist/text/types.js', 'export {};\n');
    write('packages/runtime/src/text/TextRasterCache.ts', 'export function createTextRasterCache(): void {}\n');
    write('packages/runtime/dist/text/TextRasterCache.js', 'export function createTextRasterCache() {}\n');
    write('packages/runtime/dist/text/TextRasterCache.d.ts', 'export declare function createTextRasterCache(): void;\n');
    const runtimeTextDeclaration = "export {createTextRasterCache} from './TextRasterCache.js';\nexport type * from './types.js';\n";
    write('packages/runtime/src/text/index.ts', runtimeTextDeclaration);
    write('packages/runtime/dist/text/index.d.ts', runtimeTextDeclaration);
    write('packages/runtime/dist/text/index.js', "export {createTextRasterCache} from './TextRasterCache.js';\n");
    const engineTextDeclaration = "export {createTextRasterCache} from '@egret/runtime/text';\nexport type * from '@egret/runtime/text';\n";
    write('packages/engine/src/text.ts', engineTextDeclaration);
    write('packages/engine/dist/text.d.ts', engineTextDeclaration);
    write('packages/engine/dist/text.js', "export {createTextRasterCache} from '@egret/runtime/text';\n");
    write('node_modules/@egret/runtime/text.js', "export {createTextRasterCache} from '../../../packages/runtime/dist/text/index.js';\n");
    write('node_modules/@egret/engine/text.js', "export {createTextRasterCache} from '../../../packages/engine/dist/text.js';\n");
    // TF1 inventory baseline only: inert named interfaces/factory, never leaf behavior.
    const textFieldTypes = 'export interface TextFieldStatus {}\nexport interface TextField {}\n';
    for (const file of ['packages/engine/src/text.ts','packages/engine/dist/text.d.ts'])
      write(file, readFileSync(path.join(root,file),'utf8') + "export {createTextField} from './text/textField.js';\n" + textFieldTypes);
    write('packages/engine/dist/text/textField.js', 'export function createTextField() {}\n');
    write('packages/engine/dist/text.js', readFileSync(path.join(root,'packages/engine/dist/text.js'),'utf8') + "export {createTextField} from './text/textField.js';\n");
    write('node_modules/@egret/engine/text.js', "export {createTextField,createTextRasterCache} from '../../../packages/engine/dist/text.js';\n");
    // BR1 baseline only: inert policy values share one synthetic identity;
    // erased declaration names keep old witnesses reachable, not byte behavior.
    const byteReaderBody = 'export class ByteReader {}\nexport const BYTE_READER_LIMITS = Object.freeze({maxBytes:16777216});\n';
    const byteReaderTypes = 'export type ByteOrder = "bigEndian" | "littleEndian";\nexport declare const BYTE_READER_LIMITS: Readonly<{maxBytes:16777216}>;\nexport declare class ByteReader {}\n';
    write('packages/runtime/src/ByteReader.ts', byteReaderTypes);
    write('packages/runtime/dist/ByteReader.d.ts', byteReaderTypes);
    write('packages/runtime/dist/ByteReader.js', byteReaderBody);
    const byteReaderValues = "export {ByteReader,BYTE_READER_LIMITS} from './ByteReader.js';\n";
    const byteReaderPortTypes = "export type {ByteOrder} from './ByteReader.js';\n";
    for (const file of ['packages/runtime/dist/index.js', 'packages/runtime/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + byteReaderValues + (file.endsWith('.d.ts') ? byteReaderPortTypes : ''));
    for (const file of ['packages/engine/dist/index.js', 'packages/engine/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {ByteReader,BYTE_READER_LIMITS} from '@egret/runtime';\n" + (file.endsWith('.d.ts') ? "export type {ByteOrder} from '@egret/runtime';\n" : ''));
    for (const file of ['node_modules/@egret/engine/index.js', 'node_modules/@egret/runtime/index.js'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {ByteReader,BYTE_READER_LIMITS} from '../../../packages/runtime/dist/ByteReader.js';\n");
    // BW1 baseline only: inert canonical values, not writer behavior. Both
    // roots and resolver bridges share that module; BR1 order clauses stay intact.
    const byteWriterBody = 'export class ByteWriter {}\nexport const BYTE_WRITER_LIMITS = Object.freeze({maxBytes:16777216});\n';
    const byteWriterTypes = 'import type {ByteOrder} from "./ByteReader.js";\nexport declare const BYTE_WRITER_LIMITS: Readonly<{maxBytes:16777216}>;\nexport declare class ByteWriter {}\n';
    write('packages/runtime/src/ByteWriter.ts', byteWriterTypes);
    write('packages/runtime/dist/ByteWriter.d.ts', byteWriterTypes);
    write('packages/runtime/dist/ByteWriter.js', byteWriterBody);
    const byteWriterPort = "export {ByteWriter,BYTE_WRITER_LIMITS} from './ByteWriter.js';\n";
    for (const file of ['packages/runtime/src/index.ts', 'packages/runtime/dist/index.js', 'packages/runtime/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + byteWriterPort);
    for (const file of ['packages/engine/src/index.ts', 'packages/engine/dist/index.js', 'packages/engine/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {ByteWriter,BYTE_WRITER_LIMITS} from '@egret/runtime';\n");
    for (const file of ['node_modules/@egret/engine/index.js', 'node_modules/@egret/runtime/index.js'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {ByteWriter,BYTE_WRITER_LIMITS} from '../../../packages/runtime/dist/ByteWriter.js';\n");
    // NS1_FIXTURE_BEGIN
    // Retained inert policy baseline only. Copy the actual current NS leaf and
    // emissions without calling the factory; synthetic contracts/owners remain
    // inert. Genuine NS policy controls use a separate complete copied graph.
    for (const file of ['packages/runtime/src/NineSliceGeometry2D.ts', 'packages/runtime/dist/NineSliceGeometry2D.js', 'packages/runtime/dist/NineSliceGeometry2D.d.ts'])
      write(file, readFileSync(path.join(repository, file)));
    const nsValuePort = "export {createNineSliceGeometry2D} from './NineSliceGeometry2D.js';\n";
    const nsTypePort = "export type {NineSliceInsets2D,NineSliceGeometry2DOptions} from './NineSliceGeometry2D.js';\n";
    for (const file of ['packages/runtime/src/index.ts', 'packages/runtime/dist/index.js', 'packages/runtime/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + nsValuePort + (file.endsWith('.js') ? '' : nsTypePort));
    for (const file of ['packages/engine/src/index.ts', 'packages/engine/dist/index.js', 'packages/engine/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {createNineSliceGeometry2D} from '@egret/runtime';\n" + (file.endsWith('.js') ? '' : "export type {NineSliceInsets2D,NineSliceGeometry2DOptions} from '@egret/runtime';\n"));
    for (const file of ['node_modules/@egret/engine/index.js', 'node_modules/@egret/runtime/index.js'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {createNineSliceGeometry2D} from '../../../packages/runtime/dist/NineSliceGeometry2D.js';\n");
    // Bind the pre-existing inert contract name without invoking it. The old
    // missing-contract-export control must still reach its inventory refusal,
    // rather than fail earlier while the newly copied leaf module is loading.
    const nsContractsResolver = 'node_modules/@egret/contracts/index.js';
    write(nsContractsResolver, readFileSync(path.join(root, nsContractsResolver), 'utf8') + "export function createTexturedGeometry2D() {}\n");
    // NS1_FIXTURE_END
    // NLB1 supplies only inert canonical policy/resolution surfaces, never display behavior.
    // Both resolver roots forward the same sole class; options remain erased from JS.
    const nineSliceBitmapFixtureTypes = 'export interface NineSliceBitmapOptions {}\nexport declare class NineSliceBitmap {}\n';
    write('packages/runtime/src/NineSliceBitmap.ts', nineSliceBitmapFixtureTypes);
    write('packages/runtime/dist/NineSliceBitmap.d.ts', nineSliceBitmapFixtureTypes);
    write('packages/runtime/dist/NineSliceBitmap.js', 'export class NineSliceBitmap {}\n');
    for (const file of ['packages/runtime/src/index.ts', 'packages/runtime/dist/index.js', 'packages/runtime/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {NineSliceBitmap} from './NineSliceBitmap.js';\n" + (file.endsWith('.js') ? '' : "export type {NineSliceBitmapOptions} from './NineSliceBitmap.js';\n"));
    for (const file of ['packages/engine/src/index.ts', 'packages/engine/dist/index.js', 'packages/engine/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {NineSliceBitmap} from '@egret/runtime';\n" + (file.endsWith('.js') ? '' : "export type {NineSliceBitmapOptions} from '@egret/runtime';\n"));
    for (const file of ['node_modules/@egret/engine/index.js', 'node_modules/@egret/runtime/index.js'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {NineSliceBitmap} from '../../../packages/runtime/dist/NineSliceBitmap.js';\n");
    // SS1 baseline is an inert policy surface, never genuine atlas/Bitmap behavior.
    // Both synthetic roots share this sole factory; erased names stay out of JS.
    const spriteSheetFixtureBody = 'export function createSpriteSheet() {}\n';
    const spriteSheetFixtureTypes = 'export interface SpriteSheetFrameInput {}\nexport interface SpriteSheet {}\nexport declare function createSpriteSheet(): SpriteSheet;\n';
    write('packages/runtime/src/spriteSheet.ts', spriteSheetFixtureTypes);
    write('packages/runtime/dist/spriteSheet.d.ts', spriteSheetFixtureTypes);
    write('packages/runtime/dist/spriteSheet.js', spriteSheetFixtureBody);
    for (const file of ['packages/runtime/src/index.ts', 'packages/runtime/dist/index.js', 'packages/runtime/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {createSpriteSheet} from './spriteSheet.js';\n" + (file.endsWith('.js') ? '' : "export type {SpriteSheet,SpriteSheetFrameInput} from './spriteSheet.js';\n"));
    for (const file of ['packages/engine/src/index.ts', 'packages/engine/dist/index.js', 'packages/engine/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {createSpriteSheet} from '@egret/runtime';\n" + (file.endsWith('.js') ? '' : "export type {SpriteSheet,SpriteSheetFrameInput} from '@egret/runtime';\n"));
    for (const file of ['node_modules/@egret/engine/index.js', 'node_modules/@egret/runtime/index.js'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {createSpriteSheet} from '../../../packages/runtime/dist/spriteSheet.js';\n");
    // EC1 baseline is an inert policy surface for Egret 5's geometry classes, Shape and the clock timers; it
    // carries none of their behavior. Both synthetic roots share these sole values.
    const geometryFixtureTypes = 'export declare class Point {}\nexport declare class Rectangle {}\nexport declare class Matrix {}\nexport declare class Shape {}\nexport interface RectangleLike {}\nexport interface MatrixLike {}\n';
    const geometryFixtureBody = 'export class Point {}\nexport class Rectangle {}\nexport class Matrix {}\nexport class Shape {}\n';
    write('packages/runtime/src/geometry.ts', geometryFixtureTypes);
    write('packages/runtime/dist/geometry.d.ts', geometryFixtureTypes);
    write('packages/runtime/dist/geometry.js', geometryFixtureBody);
    for (const file of ['packages/runtime/src/index.ts', 'packages/runtime/dist/index.js', 'packages/runtime/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {Point,Rectangle,Matrix,Shape} from './geometry.js';\n" + (file.endsWith('.js') ? '' : "export type {RectangleLike,MatrixLike} from './geometry.js';\n"));
    const timerFixtureTypes = 'export interface Timer {}\nexport interface Delayed {}\nexport declare function createTimer(): Timer;\nexport declare function after(): Delayed;\n';
    write('packages/engine/src/time/timer.ts', timerFixtureTypes);
    write('packages/engine/dist/time/timer.d.ts', timerFixtureTypes);
    write('packages/engine/dist/time/timer.js', 'export function createTimer() {}\nexport function after() {}\n');
    for (const file of ['packages/engine/src/index.ts', 'packages/engine/dist/index.js', 'packages/engine/dist/index.d.ts'])
      write(file, readFileSync(path.join(root, file), 'utf8') + "export {Point,Rectangle,Matrix,Shape} from '@egret/runtime';\nexport {createTimer,after} from './time/timer.js';\n" + (file.endsWith('.js') ? '' : "export type {RectangleLike,MatrixLike} from '@egret/runtime';\nexport type {Timer,Delayed} from './time/timer.js';\n"));
    write('node_modules/@egret/runtime/index.js', readFileSync(path.join(root, 'node_modules/@egret/runtime/index.js'), 'utf8') + "export {Point,Rectangle,Matrix,Shape} from '../../../packages/runtime/dist/geometry.js';\n");
    write('node_modules/@egret/engine/index.js', readFileSync(path.join(root, 'node_modules/@egret/engine/index.js'), 'utf8') + "export {Point,Rectangle,Matrix,Shape} from '../../../packages/runtime/dist/geometry.js';\nexport {createTimer,after} from '../../../packages/engine/dist/time/timer.js';\n");
    // WC1 baseline only: exact opt-in surfaces let retained policy mutants run.
    // The inert synthetic factory reports Node unavailability; it provides no
    // native Canvas, genuine resource, font, TextField or rendering evidence.
    const canvasTextBarrel = "export {createCanvasTextRasterProvider} from './text/CanvasTextRasterProvider.js';\n";
    const canvasTextProviderImports = "import type {TextRasterProvider} from '@egret/engine/text';\nimport type {CanvasWorkSchedule} from './browserTextWork.js';\n";
    const canvasTextProviderOptions = "export interface CanvasTextRasterProviderOptions { readonly schedule?: CanvasWorkSchedule; readonly compatibility?: 'game-labels'; }\n";
    const canvasTextProviderTypes = canvasTextProviderImports + canvasTextProviderOptions + "export declare function createCanvasTextRasterProvider(options?: CanvasTextRasterProviderOptions): TextRasterProvider;\n";
    const canvasTextProviderBody = "export function createCanvasTextRasterProvider() { throw {code:'WEB_TEXT_UNAVAILABLE'}; }\n";
    write('packages/engine/web/text.ts', canvasTextBarrel);
    write('packages/engine/web/text/CanvasTextRasterProvider.ts', canvasTextProviderImports + canvasTextProviderOptions + "export function createCanvasTextRasterProvider(options?: CanvasTextRasterProviderOptions): TextRasterProvider { throw {code:'WEB_TEXT_UNAVAILABLE'}; }\n");
    write('packages/engine/dist/web/text.js', canvasTextBarrel);
    write('packages/engine/dist/web/text.d.ts', canvasTextBarrel);
    write('packages/engine/dist/web/text/CanvasTextRasterProvider.js', canvasTextProviderBody);
    write('packages/engine/dist/web/text/CanvasTextRasterProvider.d.ts', canvasTextProviderTypes);
    write('node_modules/@egret/engine/web-text.js', "export {createCanvasTextRasterProvider} from '../../../packages/engine/dist/web/text.js';\n");
    // HT1 baseline only: inert shared class surfaces exercise declaration and
    // descriptor policy. No Engine, tree, rectangle, picking or lifecycle runs.
    const hitTestOptions = 'export interface HitTestOptions { readonly maxNodes?: number; }\n';
    for (const file of ['packages/runtime/src/displayHitTest.ts', 'packages/runtime/dist/displayHitTest.d.ts'])
      write(file, hitTestOptions + 'export declare function queryDisplayHit(): undefined;\n');
    write('packages/runtime/dist/displayHitTest.js', 'export function queryDisplayHit() {}\n');
    for (const file of ['packages/runtime/src/displayHitState.ts', 'packages/runtime/dist/displayHitState.d.ts'])
      write(file, 'export declare function readDisplayHitState(): undefined;\n');
    write('packages/runtime/dist/displayHitState.js', 'export function readDisplayHitState() {}\n');
    const hitTestClassBodies = {
      DisplayObject: 'export class DisplayObject { get touchEnabled() { return false; } set touchEnabled(value) {} get hitArea() { return undefined; } set hitArea(value) {} }\n',
      DisplayObjectContainer: "import {DisplayObject} from './DisplayObject.js';\nexport class DisplayObjectContainer extends DisplayObject { get touchChildren() { return true; } set touchChildren(value) {} }\n",
      Stage: "import {DisplayObjectContainer} from './DisplayObjectContainer.js';\nexport class Stage extends DisplayObjectContainer { hitTest(globalX, globalY, options) {} }\n",
    };
    const hitTestClassDeclarations = {
      DisplayObject: "import type {Rectangle2D} from '@egret/contracts';\nexport declare class DisplayObject { get touchEnabled(): boolean; set touchEnabled(value: boolean); get hitArea(): Rectangle2D | undefined; set hitArea(value: Rectangle2D | undefined); }\n",
      DisplayObjectContainer: "import {DisplayObject} from './DisplayObject.js';\nexport declare class DisplayObjectContainer extends DisplayObject { get touchChildren(): boolean; set touchChildren(value: boolean); }\n",
      Stage: "import {DisplayObjectContainer} from './DisplayObjectContainer.js';\nimport type {DisplayObject} from './DisplayObject.js';\nimport type {HitTestOptions} from './displayHitTest.js';\nexport declare class Stage extends DisplayObjectContainer { hitTest(globalX: number, globalY: number, options?: HitTestOptions): DisplayObject | undefined; }\n",
    };
    for (const name of Object.keys(hitTestClassBodies)) {
      write(`packages/runtime/dist/${name}.js`, hitTestClassBodies[name]);
      write(`packages/runtime/dist/${name}.d.ts`, hitTestClassDeclarations[name]);
      for (const [file, target] of [['packages/runtime/dist/index.js', `./${name}.js`], ['node_modules/@egret/engine/index.js', `../../../packages/runtime/dist/${name}.js`]])
        write(file, readFileSync(path.join(root, file), 'utf8').replace(`export function ${name}() {}\n`, `export {${name}} from '${target}';\n`));
    }
    write('packages/runtime/dist/index.d.ts', readFileSync(path.join(root, 'packages/runtime/dist/index.d.ts'), 'utf8') + "export type {HitTestOptions} from './displayHitTest.js';\n");
    write('packages/engine/dist/index.d.ts', readFileSync(path.join(root, 'packages/engine/dist/index.d.ts'), 'utf8') + "export type {HitTestOptions} from '@egret/runtime';\n");
    // Clock baseline only: inert synthetic policy inputs carry the exact six
    // public type names and erased emission. No owner or behavior shim is added.
    const clockTypes = ['GameClockOptions','GameClockState','GameClockTick','GameClockHandler','GameClock','GameClockSubscription'];
    const clockTypeScaffold = clockTypes.map(name => `export type ${name} = unknown;\n`).join('');
    write('packages/engine/src/time/gameClockTypes.ts', clockTypeScaffold);
    write('packages/engine/dist/time/gameClockTypes.d.ts', clockTypeScaffold);
    write('packages/engine/dist/time/gameClockTypes.js', 'export {};\n');
    for (const file of ['packages/engine/src/time/gameClock.ts','packages/engine/dist/time/gameClock.d.ts','packages/engine/dist/time/gameClock.js']) write(file, 'export {};\n');
    write('packages/engine/dist/index.d.ts', readFileSync(path.join(root,'packages/engine/dist/index.d.ts'),'utf8') + `export type {${clockTypes.join(',')}} from './time/gameClockTypes.js';\n`);
    // Tween baseline only: inert canonical names and erased module emission.
    // No behavior/owner shim or private-import exemption is introduced.
    const tweenTypes = ['Tween','TweenState','TweenOptions','TweenEasing'];
    const tweenTypeScaffold = tweenTypes.map(name => `export type ${name} = unknown;\n`).join('');
    write('packages/engine/src/time/tweenTypes.ts', tweenTypeScaffold);
    write('packages/engine/dist/time/tweenTypes.d.ts', tweenTypeScaffold);
    write('packages/engine/dist/time/tweenTypes.js', 'export {};\n');
    for (const file of ['packages/engine/src/time/tween.ts','packages/engine/dist/time/tween.d.ts','packages/engine/dist/time/tween.js']) write(file, 'export {};\n');
    write('packages/engine/dist/index.d.ts', readFileSync(path.join(root,'packages/engine/dist/index.d.ts'),'utf8') + `export type {${tweenTypes.join(',')}} from './time/tweenTypes.js';\n`);
    // RG1 baseline only: exact inert declarations and one instance descriptor let
    // retained policy controls reach their assigned guard. No group, owner,
    // acquisition, cleanup or product module is executed by this scaffold.
    const assetGroupTypes = ['AssetGroup','AssetGroupState','AssetGroupOptions'];
    const assetGroupTypeScaffold = [
      "import type {AssetLease} from '@egret/runtime';",
      'declare const assetGroupBrand: unique symbol;',
      "export type AssetGroupState = 'pending' | 'ready' | 'failed' | 'disposed';",
      'export interface AssetGroupOptions { readonly concurrency?: number; }',
      'export interface AssetGroup<T> { readonly [assetGroupBrand]: true; readonly state: AssetGroupState; readonly ready: Promise<readonly AssetLease<T>[]>; dispose(): void; }',
    ].join('\n') + '\n';
    for (const file of ['packages/engine/src/assets/assetGroupTypes.ts','packages/engine/dist/assets/assetGroupTypes.d.ts']) write(file, assetGroupTypeScaffold);
    write('packages/engine/dist/assets/assetGroupTypes.js', 'export {};\n');
    for (const file of ['packages/engine/src/assets/assetGroup.ts','packages/engine/dist/assets/assetGroup.d.ts','packages/engine/dist/assets/assetGroup.js']) write(file, 'export {};\n');
    for (const file of ['packages/engine/src/index.ts','packages/engine/dist/index.d.ts'])
      write(file, readFileSync(path.join(root,file),'utf8') + `export type {${assetGroupTypes.join(',')}} from './assets/assetGroupTypes.js';\n`);
    const assetGroupOperationsScaffold = [
      "import type {AssetAcquireOptions} from './AssetManager.js';",
      "import type {AssetLease} from './AssetLease.js';",
      "import type {AssetRef} from './AssetRef.js';",
      'export interface AssetGroupOperations {',
      'readonly admitGroupRefs: (refs: readonly unknown[]) => void;',
      'readonly acquire: <T>(ref: AssetRef<T>, options?: AssetAcquireOptions) => Promise<AssetLease<T>>;',
      'readonly claimGroupLease: (lease: unknown, group: object) => void;',
      'readonly releaseGroupLease: (lease: unknown) => void;',
      '}',
    ].join('\n') + '\n';
    for (const file of ['packages/runtime/src/assetManagerOwnerState.ts','packages/runtime/dist/assetManagerOwnerState.d.ts']) write(file, assetGroupOperationsScaffold);
    write('packages/runtime/dist/assetManagerOwnerState.js', 'export {};\n');
    for (const file of ['packages/runtime/src/index.ts','packages/runtime/dist/index.d.ts'])
      write(file, readFileSync(path.join(root,file),'utf8') + "export type {AssetGroupOperations} from './assetManagerOwnerState.js';\n");
    const assetGroupContextScaffold = "import type {AssetGroupOperations} from './assetManagerOwnerState.js';\nexport interface EngineContext { readonly registerAssetGroupOperations?: (operations: AssetGroupOperations) => void; }\n";
    for (const file of ['packages/runtime/src/ownership.ts','packages/runtime/dist/ownership.d.ts']) write(file, assetGroupContextScaffold);
    const assetGroupMethod = 'createAssetGroup<T>(scope: Scope, refs: readonly AssetRef<T>[], options?: AssetGroupOptions): AssetGroup<T>';
    const assetGroupEngineImports = "import type {Scope,AssetRef} from '@egret/runtime';\nimport type {AssetGroup,AssetGroupOptions} from './assets/assetGroupTypes.js';\n";
    write('packages/engine/src/core/Engine.ts', assetGroupEngineImports + `export class Engine { ${assetGroupMethod} { throw new Error('Synthetic policy fixture only'); } }\n`);
    write('packages/engine/dist/core/Engine.d.ts', assetGroupEngineImports + `export declare class Engine { ${assetGroupMethod}; }\n`);
    write(profileRootFile, readFileSync(path.join(root,profileRootFile),'utf8') + "Object.defineProperty(Engine.prototype,'createAssetGroup',{value:function createAssetGroup() {},configurable:true,writable:true});\n");
    write('packages/engine/web/webgpu.ts', "export type {WebGPUHostState,WebGPUHostErrorCode,WebGPUHostFailure,WebGPUHostDiagnostic,WebGPUHostOptions,WebGPUReadback,WebGPUHostStatus} from './webgpu/WebGPUHost.js';\n");
    write('packages/engine/src/internal/texturedFrameState.ts', 'export function registerSharedFrame(): void {}\nexport function readOwnedSharedFrame(): undefined {return undefined;}\nexport function registerDetachedGraphicsCapture(): void {}\nexport function readDetachedGraphicsCapture(): undefined {return undefined;}\n');
    write('packages/engine/dist/internal/texturedFrameState.js', 'export function registerSharedFrame() {}\nexport function readOwnedSharedFrame() {}\nexport function registerDetachedGraphicsCapture() {}\nexport function readDetachedGraphicsCapture() {}\n');
    write('packages/engine/dist/internal/texturedFrameState.d.ts', 'export declare function registerSharedFrame(): void;\nexport declare function readOwnedSharedFrame(): undefined;\nexport declare function registerDetachedGraphicsCapture(): void;\nexport declare function readDetachedGraphicsCapture(): undefined;\n');
    if (registryLegitimateHosts) {
      // Exact synthetic adapter importers exercise real package-map resolution.
      // This does not import any engine or host implementation.
      for (const file of ['web/webgl2/WebGL2Host.ts', 'web/webgpu/WebGPUHost.ts', 'dist/web/webgl2/WebGL2Host.js', 'dist/web/webgpu/WebGPUHost.js']) {
        write(`packages/engine/${file}`, "import {readOwnedSharedFrame} from '#egret-textured-frame-state';\nexport const registryProbe = readOwnedSharedFrame;\n");
      }
      for (const file of ['dist/web/webgl2/WebGL2Host.js', 'dist/web/webgpu/WebGPUHost.js']) {
        const url = pathToFileURL(path.join(root, 'packages/engine', file)).href;
        const resolvedHost = spawnSync(process.execPath, ['--input-type=module', '--eval', `const host = await import(${JSON.stringify(url)}); if (typeof host.registryProbe !== 'function') throw new Error('Synthetic exact host did not resolve registry');`], {cwd:root,encoding:'utf8'});
        assert.ifError(resolvedHost.error);
        assert.equal(resolvedHost.status, 0, `Exact synthetic host resolution failed: ${resolvedHost.stdout}${resolvedHost.stderr}`);
      }
    }

    // This legitimate synthetic Mesh/state surface lets the current checker reach
    // the new guard witness. It is not an actual product build or declaration.
    write('packages/runtime/src/meshDisplayState.ts', meshStateSourceValueImport ? "import {DisplayObject} from './DisplayObject.js';\nexport {};\n" : "import type {DisplayObject} from './DisplayObject.js';\nexport {};\n");
    write('packages/runtime/dist/meshDisplayState.js', 'export function hasMeshState() {}\nexport function readMeshState() {}\nexport function writeMeshState() {}\n');
    write('packages/runtime/dist/meshDisplayState.d.ts', 'export interface MeshCaptureState {}\nexport declare function hasMeshState(): boolean;\nexport declare function readMeshState(): undefined;\nexport declare function writeMeshState(): void;\n');
    const meshEntryFiles = {
      contracts: ['packages/contracts/dist/index.js', 'packages/contracts/dist/index.d.ts'],
      root: ['node_modules/@egret/engine/index.js', 'packages/engine/dist/index.d.ts'],
      runtime: ['packages/runtime/dist/index.js', 'packages/runtime/dist/index.d.ts'],
      webgpu: ['node_modules/@egret/engine/webgpu.js', 'packages/engine/dist/web/webgpu.d.ts'],
    };
    if (meshLeak) {
      const file = meshEntryFiles[meshLeak.entry][meshLeak.kind === 'value' ? 0 : 1];
      const leak = meshLeak.kind === 'value' ? 'export function '+meshLeak.name+'() {}\n' : 'export interface '+meshLeak.name+' {}\n';
      write(file, readFileSync(path.join(root, file), 'utf8') + leak);
    }
    if (meshModuleLeak) {
      const file = meshEntryFiles[meshModuleLeak][1];
      write(file, readFileSync(path.join(root, file), 'utf8') + "export * from './meshDisplayState.js';\n");
    }
    if (meshWrongEntry) {
      const file = meshEntryFiles[meshWrongEntry][0];
      write(file, readFileSync(path.join(root, file), 'utf8') + 'export class Mesh2D {}\n');
    }
    for (const name of ['robust-predicates', 'constructor', 'jsonc-parser']) {
      // Deliberately resolve even a deep path; authorization must independently reject it.
      // jsonc-parser is a synthetic resolution fixture here, never installed-library admission.
      write(`node_modules/${name}/package.json`, { name, version: name === 'robust-predicates' ? '3.0.3' : name === 'jsonc-parser' ? '3.3.1' : '1.0.0', type: 'module', exports: { '.': './index.js', './esm/orient2d.js': './index.js' } });
      write(`node_modules/${name}/index.js`, 'export const marker = 1;\n');
    }
    write('packages/engine/web/index.ts', 'export {};\n');
    mkdirSync(path.join(root, 'packages/engine/rendering'), { recursive: true });
    for (const name of ['web', 'rendering']) write(`packages/engine/tsconfig.${name}.json`, readFileSync(path.join(repository, `packages/engine/tsconfig.${name}.json`)));
    write(`packages/${subtree}/Probe.ts`, `import { marker } from ${JSON.stringify(imported)};\nexport const value = marker;\n`);
    const resolution = spawnSync(process.execPath, ['--input-type=module', '--eval', `await import(${JSON.stringify(imported)});`], { cwd: path.join(root, 'packages/engine'), encoding: 'utf8' });
    assert.equal(resolution.status, 0, resolution.stderr);
    // Inert policy-only dependency stubs: no CPU identity/native/Host claim.
    const sceneGraph = {"packages/engine/web/webgpu/WebGPUHost.ts":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedEffects2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/imageProjections2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedFrameUpload.js"],["static","../shared/sharedRetentionLedger.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","./webgpuBindingCache.js"],["static","./webgpuBindingCache.js"],["static","./webgpuBufferPool.js"],["static","./webgpuLifetime.js"],["static","./webgpuLifetime.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuSharedPass.js"],["static","./webgpuSharedResolvePass.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/runtime"],["static","#egret-textured-frame-state"]],"packages/engine/rendering/ownedPreparationFailure2D.ts":[],"packages/engine/rendering/prepareRectangles2D.ts":[["static","./ownedPreparationFailure2D.js"],["static","@egret/contracts"],["static","robust-predicates"]],"packages/engine/rendering/texturedPreparationBudget2D.ts":[["static","./ownedPreparationFailure2D.js"],["static","./prepareRectangles2D.js"],["static","./prepareRectangles2D.js"],["static","./prepareRectangles2D.js"]],"packages/engine/web/shared/imageProjections2D.ts":[["static","@egret/contracts"]],"packages/engine/web/webgpu/webgpuLifetime.ts":[],"packages/engine/rendering/packedOrientation.ts":[["static","./prepareRectangles2D.js"],["static","robust-predicates"]],"packages/engine/dist/web/webgpu/WebGPUHost.js":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/sharedEffectShaders.js"],["static","./sharedWebGPUOptions.js"],["static","./webgpuBindingCache.js"],["static","./webgpuLifetime.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuSharedPass.js"],["static","./webgpuSharedResolvePass.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","#egret-textured-frame-state"]],"packages/engine/dist/web/webgpu/WebGPUHost.d.ts":[["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedFrameUpload.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","@egret/contracts"]],"packages/engine/dist/rendering/ownedPreparationFailure2D.js":[],"packages/engine/dist/rendering/ownedPreparationFailure2D.d.ts":[],"packages/engine/dist/rendering/prepareRectangles2D.js":[["static","./ownedPreparationFailure2D.js"],["static","robust-predicates"]],"packages/engine/dist/rendering/prepareRectangles2D.d.ts":[["static","@egret/contracts"]],"packages/engine/dist/rendering/texturedPreparationBudget2D.js":[["static","./ownedPreparationFailure2D.js"],["static","./prepareRectangles2D.js"]],"packages/engine/dist/rendering/texturedPreparationBudget2D.d.ts":[["static","./prepareRectangles2D.js"],["static","./prepareRectangles2D.js"]],"packages/engine/dist/web/shared/imageProjections2D.js":[],"packages/engine/dist/web/shared/imageProjections2D.d.ts":[["static","@egret/contracts"]],"packages/engine/dist/web/webgpu/webgpuLifetime.js":[],"packages/engine/dist/web/webgpu/webgpuLifetime.d.ts":[],"packages/engine/dist/rendering/packedOrientation.js":[["static","robust-predicates"]],"packages/engine/dist/rendering/packedOrientation.d.ts":[["static","./prepareRectangles2D.js"]],"packages/engine/web/webgpu/webgpuBufferPool.ts":[["static","./webgpuLifetime.js"]],"packages/engine/dist/web/webgpu/webgpuBufferPool.js":[],"packages/engine/dist/web/webgpu/webgpuBufferPool.d.ts":[["static","./webgpuLifetime.js"]],"packages/engine/web/webgpu/webgpuBindingCache.ts":[["static","./webgpuBufferPool.js"]],"packages/engine/dist/web/webgpu/webgpuBindingCache.js":[],"packages/engine/dist/web/webgpu/webgpuBindingCache.d.ts":[["static","./webgpuBufferPool.js"]],"packages/engine/rendering/preparedBatches2D.ts":[],"packages/engine/dist/rendering/preparedBatches2D.js":[],"packages/engine/dist/rendering/preparedBatches2D.d.ts":[],};
    const m13SharedGraph = {"packages/contracts/dist/SharedGeometry2D.d.ts":[],"packages/contracts/dist/SharedGeometry2D.js":[],"packages/contracts/dist/SharedMaterial2D.d.ts":[],"packages/contracts/dist/SharedMaterial2D.js":[],"packages/contracts/dist/SharedRenderFrame2D.d.ts":[["static","./CompressedImageData2D.js"],["static","./HostAdapter.js"],["static","./ImageData2D.js"],["static","./RenderFrame2D.js"],["static","./SharedGeometry2D.js"],["static","./SharedMaterial2D.js"],["static","./TexturedGeometry2D.js"],["static","./TextureViewRegion2D.js"]],"packages/contracts/dist/SharedRenderFrame2D.js":[],"packages/contracts/dist/TextureViewRegion2D.d.ts":[["static","./ImageData2D.js"]],"packages/contracts/dist/TextureViewRegion2D.js":[],"packages/contracts/src/SharedGeometry2D.ts":[],"packages/contracts/src/SharedMaterial2D.ts":[],"packages/contracts/src/SharedRenderFrame2D.ts":[["static","./CompressedImageData2D.js"],["static","./HostAdapter.js"],["static","./ImageData2D.js"],["static","./RenderFrame2D.js"],["static","./SharedGeometry2D.js"],["static","./SharedMaterial2D.js"],["static","./TexturedGeometry2D.js"],["static","./TextureViewRegion2D.js"]],"packages/contracts/src/TextureViewRegion2D.ts":[["static","./ImageData2D.js"]],"packages/engine/dist/rendering/packSharedDraws2D.d.ts":[["static","./prepareSharedDraws2D.js"]],"packages/engine/dist/rendering/packSharedDraws2D.js":[["static","./packedOrientation.js"],["static","./prepareSharedDraws2D.js"],["static","./sharedColor2D.js"]],"packages/engine/dist/rendering/prepareSharedDraws2D.d.ts":[["static","./sharedEffects2D.js"],["static","./sharedPreparationRetention2D.js"],["static","./texturedPreparationBudget2D.js"],["static","./texturedPreparationBudget2D.js"],["static","@egret/contracts"]],"packages/engine/dist/rendering/prepareSharedDraws2D.js":[["static","./ownedPreparationFailure2D.js"],["static","./prepareRectangles2D.js"],["static","./sharedColor2D.js"],["static","./sharedEffects2D.js"],["static","./texturedPreparationBudget2D.js"],["static","@egret/contracts"]],"packages/engine/dist/rendering/preparedSharedBatches2D.d.ts":[["static","./packSharedDraws2D.js"],["static","./preparedBatches2D.js"]],"packages/engine/dist/rendering/sharedPreparationRetention2D.d.ts":[["static","./prepareRectangles2D.js"],["static","./prepareSharedDraws2D.js"],["static","@egret/contracts"]],"packages/engine/dist/rendering/preparedSharedBatches2D.js":[["static","./packSharedDraws2D.js"]],"packages/engine/dist/rendering/sharedPreparationRetention2D.js":[],"packages/engine/dist/rendering/sharedColor2D.d.ts":[["static","@egret/contracts"]],"packages/engine/dist/rendering/sharedColor2D.js":[["static","@egret/contracts"]],"packages/engine/dist/web/webgpu/WebGPUHost.d.ts":[["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedFrameUpload.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","@egret/contracts"]],"packages/engine/dist/web/webgpu/WebGPUHost.js":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/sharedEffectShaders.js"],["static","./sharedWebGPUOptions.js"],["static","./webgpuBindingCache.js"],["static","./webgpuLifetime.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuSharedPass.js"],["static","./webgpuSharedResolvePass.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","#egret-textured-frame-state"]],"packages/engine/dist/web/shared/prepareSharedSubmission2D.d.ts":[["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","../webgpu/sharedWebGPUOptions.js"]],"packages/engine/dist/web/shared/prepareSharedSubmission2D.js":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"]],"packages/engine/dist/web/webgpu/sharedWebGPUOptions.d.ts":[["static","./WebGPUHost.js"]],"packages/engine/dist/web/webgpu/sharedWebGPUOptions.js":[],"packages/engine/dist/web/webgpu/webgpuBufferPool.d.ts":[["static","./webgpuLifetime.js"],["static","./webgpuRetentionPool.js"]],"packages/engine/dist/web/webgpu/webgpuBufferPool.js":[["static","./webgpuRetentionPool.js"]],"packages/engine/dist/web/webgpu/webgpuRetentionPool.d.ts":[["static","./webgpuLifetime.js"]],"packages/engine/dist/web/webgpu/webgpuRetentionPool.js":[],"packages/engine/dist/web/webgpu/webgpuSharedPass.d.ts":[["static","@egret/contracts"]],"packages/engine/dist/web/webgpu/webgpuSharedPass.js":[],"packages/engine/dist/web/webgpu/webgpuSharedResolvePass.d.ts":[],"packages/engine/dist/web/webgpu/webgpuSharedResolvePass.js":[],"packages/engine/rendering/packSharedDraws2D.ts":[["static","./packedOrientation.js"],["static","./prepareSharedDraws2D.js"],["static","./prepareSharedDraws2D.js"],["static","./sharedColor2D.js"]],"packages/engine/rendering/prepareSharedDraws2D.ts":[["static","./ownedPreparationFailure2D.js"],["static","./prepareRectangles2D.js"],["static","./prepareRectangles2D.js"],["static","./sharedColor2D.js"],["static","./sharedEffects2D.js"],["static","./sharedEffects2D.js"],["static","./sharedPreparationRetention2D.js"],["static","./texturedPreparationBudget2D.js"],["static","./texturedPreparationBudget2D.js"],["static","@egret/contracts"],["static","@egret/contracts"]],"packages/engine/rendering/preparedSharedBatches2D.ts":[["static","./packSharedDraws2D.js"],["static","./packSharedDraws2D.js"],["static","./preparedBatches2D.js"]],"packages/engine/rendering/sharedPreparationRetention2D.ts":[["static","./prepareRectangles2D.js"],["static","./prepareSharedDraws2D.js"],["static","@egret/contracts"]],"packages/engine/rendering/sharedColor2D.ts":[["static","@egret/contracts"],["static","@egret/contracts"]],"packages/engine/web/webgpu/WebGPUHost.ts":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedEffects2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/imageProjections2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedFrameUpload.js"],["static","../shared/sharedRetentionLedger.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","./webgpuBindingCache.js"],["static","./webgpuBindingCache.js"],["static","./webgpuBufferPool.js"],["static","./webgpuLifetime.js"],["static","./webgpuLifetime.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuSharedPass.js"],["static","./webgpuSharedResolvePass.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/runtime"],["static","#egret-textured-frame-state"]],"packages/engine/web/shared/prepareSharedSubmission2D.ts":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./imageProjections2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","../webgpu/sharedWebGPUOptions.js"]],"packages/engine/web/webgpu/sharedWebGPUOptions.ts":[["static","./WebGPUHost.js"]],"packages/engine/web/webgpu/webgpuBufferPool.ts":[["static","./webgpuLifetime.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuRetentionPool.js"]],"packages/engine/web/webgpu/webgpuRetentionPool.ts":[["static","./webgpuLifetime.js"]],"packages/engine/web/webgpu/webgpuSharedPass.ts":[["static","@egret/contracts"]],"packages/engine/web/webgpu/webgpuSharedResolvePass.ts":[],"packages/runtime/dist/sharedFrameCapture.d.ts":[["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./Stage.js"],["static","@egret/contracts"]],"packages/runtime/src/graphicsShape.ts":[["static","./srgbBytes.js"],["static","@egret/contracts"],["static","@egret/contracts"]],"packages/runtime/dist/graphicsShape.js":[["static","./srgbBytes.js"],["static","@egret/contracts"]],"packages/runtime/dist/graphicsShape.d.ts":[["static","@egret/contracts"]],"packages/runtime/src/srgbBytes.ts":[],"packages/runtime/dist/srgbBytes.js":[],"packages/runtime/dist/srgbBytes.d.ts":[],"packages/runtime/dist/sharedFrameCapture.js":[["static","./Bitmap.js"],["static","./displayTransform.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./graphicsShape.js"],["static","./meshCaptureSnapshot.js"],["static","./meshDisplayState.js"],["static","./ownership.js"],["static","./textDisplayState.js"],["static","@egret/contracts"]],"packages/runtime/src/sharedFrameCapture.ts":[["static","./Bitmap.js"],["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayTransform.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./graphicsShape.js"],["static","./graphicsShape.js"],["static","./meshCaptureSnapshot.js"],["static","./meshDisplayState.js"],["static","./meshDisplayState.js"],["static","./ownership.js"],["static","./ownership.js"],["static","./Stage.js"],["static","./textDisplayState.js"],["static","./textDisplayState.js"],["static","@egret/contracts"],["static","@egret/contracts"]]};
    // M14_FIXTURE_SCAFFOLD_BEGIN
    // Fixed, inert policy fixtures for the two optional WebGL2 entries. These
    // authored source shapes are never a product implementation or native proof.
    // The capture and scene classes below are never constructed or called.
    // Retain both historical graph literals; this finite overlay supplies the
    // changed shared-storage/ledger edges and the explicit WebGL2 closure.
    const m14FixtureGraph = {"packages/engine/dist/web/shared/prepareSharedSubmission2D.d.ts":[["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","../webgpu/sharedWebGPUOptions.js"]],"packages/engine/dist/web/shared/prepareSharedSubmission2D.js":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"]],"packages/engine/dist/web/webgpu/webgpuRetentionPool.js":[["static","../shared/sharedRetentionLedger.js"]],"packages/engine/web/shared/sharedSubmissionStorage2D.ts":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./imageProjections2D.js"]],"packages/engine/dist/web/shared/sharedSubmissionStorage2D.js":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/sharedColor2D.js"]],"packages/engine/dist/web/shared/sharedSubmissionStorage2D.d.ts":[["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./imageProjections2D.js"]],"packages/engine/web/shared/sharedRetentionLedger.ts":[],"packages/engine/dist/web/shared/sharedRetentionLedger.js":[],"packages/engine/dist/web/shared/sharedRetentionLedger.d.ts":[],"packages/engine/web/shared/prepareSharedSubmission2D.ts":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./imageProjections2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","../webgpu/sharedWebGPUOptions.js"]],"packages/engine/web/webgpu/webgpuRetentionPool.ts":[["static","../shared/sharedRetentionLedger.js"],["static","./webgpuLifetime.js"]],"packages/engine/web/webgl2.ts":[["static","./shared/sharedDeviceSession.js"],["static","./shared/sharedFrameUpload.js"],["static","./webgl2/sharedWebGL2Options.js"],["static","./webgl2/WebGL2Host.js"],["static","./webgl2/webgl2Types.js"]],"packages/engine/dist/web/webgl2.js":[["static","./webgl2/WebGL2Host.js"]],"packages/engine/dist/web/webgl2.d.ts":[["static","./shared/sharedDeviceSession.js"],["static","./shared/sharedFrameUpload.js"],["static","./webgl2/sharedWebGL2Options.js"],["static","./webgl2/WebGL2Host.js"],["static","./webgl2/webgl2Types.js"]],"packages/engine/web/webgl2/WebGL2Host.ts":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedEffects2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedFrameUpload.js"],["static","../shared/sharedRetentionLedger.js"],["static","../shared/sharedRetentionLedger.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","./sharedWebGL2Arena.js"],["static","./sharedWebGL2Arena.js"],["static","./sharedWebGL2Options.js"],["static","./sharedWebGL2Options.js"],["static","./sharedWebGL2Shaders.js"],["static","./webgl2Native.js"],["static","./webgl2Native.js"],["static","./webgl2Types.js"],["static","./webgl2Types.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","#egret-textured-frame-state"]],"packages/engine/dist/web/webgl2/WebGL2Host.js":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedRetentionLedger.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","./sharedWebGL2Arena.js"],["static","./sharedWebGL2Options.js"],["static","./sharedWebGL2Shaders.js"],["static","./webgl2Native.js"],["static","@egret/contracts"],["static","#egret-textured-frame-state"]],"packages/engine/dist/web/webgl2/WebGL2Host.d.ts":[["static","./sharedWebGL2Options.js"],["static","./webgl2Types.js"]],"packages/engine/web/webgl2/webgl2Types.ts":[["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedFrameUpload.js"],["static","@egret/contracts"]],"packages/engine/dist/web/webgl2/webgl2Types.js":[],"packages/engine/dist/web/webgl2/webgl2Types.d.ts":[["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedFrameUpload.js"],["static","@egret/contracts"]],"packages/engine/web/webgl2/webgl2Native.ts":[["static","./webgl2Types.js"],["static","@egret/runtime"]],"packages/engine/dist/web/webgl2/webgl2Native.js":[["static","@egret/runtime"]],"packages/engine/dist/web/webgl2/webgl2Native.d.ts":[["static","./webgl2Types.js"],["static","@egret/runtime"]],"packages/engine/web/webgl2/sharedWebGL2Options.ts":[["static","../../rendering/prepareSharedDraws2D.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","./webgl2Types.js"]],"packages/engine/dist/web/webgl2/sharedWebGL2Options.js":[],"packages/engine/dist/web/webgl2/sharedWebGL2Options.d.ts":[["static","../../rendering/prepareSharedDraws2D.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","./webgl2Types.js"]],"packages/engine/web/webgl2/sharedWebGL2Arena.ts":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../shared/sharedSubmissionStorage2D.js"]],"packages/engine/dist/web/webgl2/sharedWebGL2Arena.js":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../shared/sharedSubmissionStorage2D.js"]],"packages/engine/dist/web/webgl2/sharedWebGL2Arena.d.ts":[["static","../../rendering/packSharedDraws2D.js"]],"packages/engine/web/webgl2/sharedWebGL2Shaders.ts":[["static","@egret/contracts"]],"packages/engine/dist/web/webgl2/sharedWebGL2Shaders.js":[],"packages/engine/dist/web/webgl2/sharedWebGL2Shaders.d.ts":[["static","@egret/contracts"]],};
    write("packages/engine/web/webgl2.ts", "export { createSharedWebGL2Host } from './webgl2/WebGL2Host.js';\nexport type { SharedWebGL2HostOptions } from './webgl2/sharedWebGL2Options.js';\nexport type { SharedWebGL2Host, SharedWebGL2HostStatus, SharedWebGL2Readback, WebGL2HostState, WebGL2HostErrorCode, WebGL2HostFailure, WebGL2HostDiagnostic, WebGL2HostStatus } from './webgl2/webgl2Types.js';\n");
    write("packages/engine/web/webgl2/WebGL2Host.ts", "export function createSharedWebGL2Host() {}\nconst inertResourceKinds = ['Buffer','Buffer'];\n");
    write("packages/engine/web/webgl2/webgl2Native.ts", "export type GLNativeKind = 'Buffer' | 'Texture' | 'Renderbuffer' | 'Framebuffer' | 'Shader' | 'Program' | 'VertexArray' | 'Sync';\nconst METHODS = ['getContextAttributes','getError','isContextLost','getParameter','getShaderPrecisionFormat','getFramebufferAttachmentParameter','checkFramebufferStatus','bindFramebuffer','bindBuffer','bufferData','bufferSubData','getBufferSubData','readPixels','shaderSource','attachShader','getShaderParameter','getProgramParameter','getShaderInfoLog','getProgramInfoLog','getUniformBlockIndex','getActiveUniformBlockParameter','getUniformIndices','getActiveUniforms','getUniformLocation','useProgram','clientWaitSync','activeTexture','bindTexture','bindRenderbuffer','bindVertexArray','bindSampler','bindBufferRange','enable','disable','colorMask','depthMask','depthFunc','frontFace','clearDepth','clearColor','clear','viewport','scissor','depthRange','blendEquationSeparate','blendFuncSeparate','pixelStorei','texParameteri','texStorage2D','texSubImage2D','compressedTexSubImage2D','renderbufferStorage','framebufferTexture2D','framebufferRenderbuffer','drawBuffers','readBuffer','compileShader','linkProgram','detachShader','uniformBlockBinding','uniform1i','uniform1f','uniform2f','enableVertexAttribArray','disableVertexAttribArray','vertexAttribPointer','vertexAttribDivisor','drawArrays','drawElements','flush'];\nconst KINDS = ['Buffer','Texture','Renderbuffer','Framebuffer','Shader','Program','VertexArray','Sync'];\nclass InertGLCapture {\n  calls = new Map();\n  constructor(context: unknown, gate: () => void, captured: object) {\n    for (const name of [...METHODS,...KINDS.flatMap(kind=>[kind==='Sync'?'fenceSync':'create'+kind,'delete'+kind])]) {\n      const candidate = (context as unknown as Record<string,unknown>)[name];\n      gate(); if (typeof candidate !== 'function') throw new TypeError(name);\n      const call = candidate.bind(context) as (...args:unknown[])=>unknown;\n      this.calls.set(name,call); const texel=name==='texSubImage2D'?4:name==='compressedTexSubImage2D'?1:0; Object.defineProperty(captured,name,{value:(...args:unknown[]):unknown=>{gate(true);const value=call(...args);if(texel&&this.diagnostics){const state=this.diagnostics,bytes=(args[4] as number)*(args[5] as number)*texel;if(state.totals.pageWriteCalls===Number.MAX_SAFE_INTEGER||bytes>Number.MAX_SAFE_INTEGER-state.totals.pageWriteBytes)state.saturated=true;state.totals.pageWriteCalls=Math.min(Number.MAX_SAFE_INTEGER,state.totals.pageWriteCalls+1);state.totals.pageWriteBytes=Math.min(Number.MAX_SAFE_INTEGER,state.totals.pageWriteBytes+bytes);}gate();return value;}});\n    }\n  }\n}\n");
    write("packages/engine/web/webgl2/webgl2Types.ts", "export type SharedWebGL2Host = unknown;\nexport type SharedWebGL2HostStatus = unknown;\nexport type SharedWebGL2Readback = unknown;\nexport type WebGL2HostState = unknown;\nexport type WebGL2HostErrorCode = unknown;\nexport type WebGL2HostFailure = unknown;\nexport type WebGL2HostDiagnostic = unknown;\nexport type WebGL2HostStatus = unknown;\n");
    write("packages/engine/web/webgl2/sharedWebGL2Options.ts", "export type SharedWebGL2HostOptions = unknown;\n");
    write("packages/engine/dist/web/webgl2.js", "export { createSharedWebGL2Host } from './webgl2/WebGL2Host.js';\n");
    write("packages/engine/dist/web/webgl2/WebGL2Host.js", "export function createSharedWebGL2Host() {}\nconst inertResourceKinds = ['Buffer','Buffer'];\n");
    write("packages/engine/dist/web/webgl2/webgl2Native.js", "const METHODS = ['getContextAttributes','getError','isContextLost','getParameter','getShaderPrecisionFormat','getFramebufferAttachmentParameter','checkFramebufferStatus','bindFramebuffer','bindBuffer','bufferData','bufferSubData','getBufferSubData','readPixels','shaderSource','attachShader','getShaderParameter','getProgramParameter','getShaderInfoLog','getProgramInfoLog','getUniformBlockIndex','getActiveUniformBlockParameter','getUniformIndices','getActiveUniforms','getUniformLocation','useProgram','clientWaitSync','activeTexture','bindTexture','bindRenderbuffer','bindVertexArray','bindSampler','bindBufferRange','enable','disable','colorMask','depthMask','depthFunc','frontFace','clearDepth','clearColor','clear','viewport','scissor','depthRange','blendEquationSeparate','blendFuncSeparate','pixelStorei','texParameteri','texStorage2D','texSubImage2D','compressedTexSubImage2D','renderbufferStorage','framebufferTexture2D','framebufferRenderbuffer','drawBuffers','readBuffer','compileShader','linkProgram','detachShader','uniformBlockBinding','uniform1i','uniform1f','uniform2f','enableVertexAttribArray','disableVertexAttribArray','vertexAttribPointer','vertexAttribDivisor','drawArrays','drawElements','flush'];\nconst KINDS = ['Buffer','Texture','Renderbuffer','Framebuffer','Shader','Program','VertexArray','Sync'];\nclass InertGLCapture {\n  calls = new Map();\n  constructor(context, gate, captured) {\n    for (const name of [...METHODS,...KINDS.flatMap(kind=>[kind==='Sync'?'fenceSync':'create'+kind,'delete'+kind])]) {\n      const candidate = context[name];\n      gate(); if (typeof candidate !== 'function') throw new TypeError(name);\n      const call = candidate.bind(context);\n      this.calls.set(name,call); const texel=name==='texSubImage2D'?4:name==='compressedTexSubImage2D'?1:0; Object.defineProperty(captured,name,{value:(...args)=>{gate(true);const value=call(...args);if(texel&&this.diagnostics){const state=this.diagnostics,bytes=args[4]*args[5]*texel;if(state.totals.pageWriteCalls===Number.MAX_SAFE_INTEGER||bytes>Number.MAX_SAFE_INTEGER-state.totals.pageWriteBytes)state.saturated=true;state.totals.pageWriteCalls=Math.min(Number.MAX_SAFE_INTEGER,state.totals.pageWriteCalls+1);state.totals.pageWriteBytes=Math.min(Number.MAX_SAFE_INTEGER,state.totals.pageWriteBytes+bytes);}gate();return value;}});\n    }\n  }\n}\n");
    write("packages/engine/dist/web/webgl2/webgl2Types.js", "export {};\n");
    write("packages/engine/dist/web/webgl2/sharedWebGL2Options.js", "export {};\n");
    write("packages/engine/dist/web/webgl2.d.ts", "export { createSharedWebGL2Host } from './webgl2/WebGL2Host.js';\nexport type { SharedWebGL2HostOptions } from './webgl2/sharedWebGL2Options.js';\nexport type { SharedWebGL2Host, SharedWebGL2HostStatus, SharedWebGL2Readback, WebGL2HostState, WebGL2HostErrorCode, WebGL2HostFailure, WebGL2HostDiagnostic, WebGL2HostStatus } from './webgl2/webgl2Types.js';\n");
    write("packages/engine/dist/web/webgl2/WebGL2Host.d.ts", "export declare function createSharedWebGL2Host(): void;\n");
    write("packages/engine/dist/web/webgl2/webgl2Native.d.ts", "export type GLNativeKind = 'Buffer' | 'Texture' | 'Renderbuffer' | 'Framebuffer' | 'Shader' | 'Program' | 'VertexArray' | 'Sync';\n");
    write("packages/engine/dist/web/webgl2/webgl2Types.d.ts", "export type SharedWebGL2Host = unknown;\nexport type SharedWebGL2HostStatus = unknown;\nexport type SharedWebGL2Readback = unknown;\nexport type WebGL2HostState = unknown;\nexport type WebGL2HostErrorCode = unknown;\nexport type WebGL2HostFailure = unknown;\nexport type WebGL2HostDiagnostic = unknown;\nexport type WebGL2HostStatus = unknown;\n");
    write("packages/engine/dist/web/webgl2/sharedWebGL2Options.d.ts", "export type SharedWebGL2HostOptions = unknown;\n");
    write("node_modules/@egret/engine/webgl2.js", "export * from '../../../packages/engine/dist/web/webgl2.js';\n");
    // M14_FIXTURE_SCAFFOLD_END
    // M15 fixed source-reviewed literal overlay; never read policy tables from the checker.
    // Historical graph literals above remain unchanged. New factory bodies stay inert.
    const m15FixtureGraph = {
      "packages/contracts/src/ResourceManifest.ts": [["static","./ProjectFormat.generated.js"]],
      "packages/contracts/dist/ResourceManifest.js": [],
      "packages/contracts/dist/ResourceManifest.d.ts": [["static","./ProjectFormat.generated.js"]],
      "packages/contracts/src/resources/index.ts": [["static","../ResourceManifest.js"],["static","./manifestAdmission.js"]],
      "packages/contracts/dist/resources/index.js": [["static","./manifestAdmission.js"]],
      "packages/contracts/dist/resources/index.d.ts": [["static","../ResourceManifest.js"],["static","./manifestAdmission.js"]],
      "packages/contracts/src/resources/manifestAdmission.ts": [["static","../ProjectFormat.generated.js"],["static","../ResourceManifest.js"],["static","./sha256.js"]],
      "packages/contracts/dist/resources/manifestAdmission.js": [["static","./sha256.js"]],
      "packages/contracts/dist/resources/manifestAdmission.d.ts": [["static","../ResourceManifest.js"]],
      "packages/contracts/src/resources/sha256.ts": [],
      "packages/contracts/dist/resources/sha256.js": [],
      "packages/contracts/dist/resources/sha256.d.ts": [],
      "packages/project/src/resources/index.ts": [["static","./content.js"],["static","./content.js"],["static","./manifest.js"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"]],
      "packages/project/dist/resources/index.js": [["static","./content.js"],["static","./manifest.js"]],
      "packages/project/dist/resources/index.d.ts": [["static","./content.js"],["static","./content.js"],["static","./manifest.js"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"]],
      "packages/project/src/resources/content.ts": [["static","../api.js"],["static","../diagnostics.js"],["static","../limits.js"],["static","../live-input.js"],["static","../paths.js"],["static","../public.js"],["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"]],
      "packages/project/dist/resources/content.js": [["static","../api.js"],["static","../diagnostics.js"],["static","../limits.js"],["static","../live-input.js"],["static","../paths.js"],["static","@egret/contracts/resources"]],
      "packages/project/dist/resources/content.d.ts": [["static","../public.js"],["static","@egret/contracts"],["static","@egret/contracts/resources"]],
      "packages/project/src/resources/manifest.ts": [["static","../api.js"],["static","../diagnostics.js"],["static","../limits.js"],["static","../public.js"],["static","../text-input.js"],["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"]],
      "packages/project/dist/resources/manifest.js": [["static","../api.js"],["static","../diagnostics.js"],["static","../limits.js"],["static","../text-input.js"],["static","@egret/contracts/resources"]],
      "packages/project/dist/resources/manifest.d.ts": [["static","../public.js"],["static","@egret/contracts"],["static","@egret/contracts/resources"]],
      "packages/engine/src/resources.ts": [["static","./assets/manifestResourceState.js"],["static","./assets/manifestResourceTypes.js"]],
      "packages/engine/dist/resources.js": [["static","./assets/manifestResourceState.js"]],
      "packages/engine/dist/resources.d.ts": [["static","./assets/manifestResourceState.js"],["static","./assets/manifestResourceTypes.js"]],
      "packages/engine/src/assets/manifestResourceTypes.ts": [["static","@egret/runtime"]],
      "packages/engine/dist/assets/manifestResourceTypes.js": [],
      "packages/engine/dist/assets/manifestResourceTypes.d.ts": [["static","@egret/runtime"]],
      "packages/engine/src/assets/manifestResourceState.ts": [["static","./manifestResourceTypes.js"],["static","./manifestResourceTypes.js"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/dist/assets/manifestResourceState.js": [["static","@egret/contracts/resources"],["static","@egret/runtime"]],
      "packages/engine/dist/assets/manifestResourceState.d.ts": [["static","./manifestResourceTypes.js"],["static","./manifestResourceTypes.js"],["static","@egret/contracts/resources"],["static","@egret/runtime"]],
      "packages/engine/src/assets/manifestAssetGroup.ts": [["static","./assetGroup.js"],["static","./manifestResourceState.js"],["static","./manifestResourceState.js"],["static","./manifestResourceTypes.js"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/dist/assets/manifestAssetGroup.js": [["static","./manifestResourceState.js"],["static","@egret/contracts/resources"],["static","@egret/runtime"]],
      "packages/engine/dist/assets/manifestAssetGroup.d.ts": [["static","./assetGroup.js"],["static","./manifestResourceTypes.js"],["static","@egret/runtime"]],
      "packages/engine/src/core/Engine.ts": [["static","../assets/assetGroup.js"],["static","../assets/assetGroup.js"],["static","../assets/assetGroupTypes.js"],["static","../assets/bitmapBindingTicket.js"],["static","../assets/bitmapBindingTicket.js"],["static","../assets/bitmapResourceSlot.js"],["static","../assets/bitmapResourceSlot.js"],["static","./closeHost.js"],["static","../time/gameClock.js"],["static","../time/gameClock.js"],["static","../time/gameClockTypes.js"],["static","../internal/textFieldFactoryState.js"],["static","../internal/texturedFrameState.js"],["static","../assets/manifestAssetGroup.js"],["static","../assets/manifestAssetGroup.js"],["static","../assets/manifestResourceTypes.js"],["static","../input/mouseInput.js"],["static","../input/mouseInput.js"],["static","../sequence/sequencePlayback.js"],["static","../sequence/sequencePlayback.js"],["static","../sequence/sequencePlaybackTypes.js"],["static","../time/tween.js"],["static","../time/tween.js"],["static","../time/tweenTypes.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/dist/core/Engine.js": [["static","../assets/assetGroup.js"],["static","../assets/bitmapBindingTicket.js"],["static","../assets/bitmapResourceSlot.js"],["static","./closeHost.js"],["static","../time/gameClock.js"],["static","../internal/textFieldFactoryState.js"],["static","../internal/texturedFrameState.js"],["static","../assets/manifestAssetGroup.js"],["static","../input/mouseInput.js"],["static","../sequence/sequencePlayback.js"],["static","../time/tween.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/dist/core/Engine.d.ts": [["static","../assets/assetGroupTypes.js"],["static","../assets/bitmapBindingTicket.js"],["static","../assets/bitmapResourceSlot.js"],["static","../time/gameClock.js"],["static","../time/gameClockTypes.js"],["static","../assets/manifestResourceTypes.js"],["static","../sequence/sequencePlaybackTypes.js"],["static","../time/tweenTypes.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/src/assets/bitmapBindingTicket.ts": [["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/dist/assets/bitmapBindingTicket.js": [["static","@egret/runtime"]],
      "packages/engine/dist/assets/bitmapBindingTicket.d.ts": [["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/web/resources.ts": [["static","./resources/BrowserTextureProvider.js"],["static","./resources/BrowserTextureProvider.js"],["static","./resources/BrowserTextureProvider.js"],["static","./resources/ManifestByteSource.js"],["static","./resources/ManifestByteSource.js"],["static","./resources/ManifestByteSource.js"],["static","./resources/ManifestByteSource.js"],["static","@egret/runtime"]],
      "packages/engine/dist/web/resources.js": [["static","./resources/BrowserTextureProvider.js"],["static","./resources/ManifestByteSource.js"],["static","./resources/ManifestByteSource.js"],["static","@egret/runtime"]],
      "packages/engine/dist/web/resources.d.ts": [["static","./resources/BrowserTextureProvider.js"],["static","./resources/BrowserTextureProvider.js"],["static","./resources/ManifestByteSource.js"],["static","./resources/ManifestByteSource.js"],["static","./resources/ManifestByteSource.js"]],
      "packages/engine/web/resources/ManifestByteSource.ts": [["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"],["static","#egret-manifest-resources"],["static","#egret-manifest-resources"]],
      "packages/engine/dist/web/resources/ManifestByteSource.js": [["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","#egret-manifest-resources"]],
      "packages/engine/dist/web/resources/ManifestByteSource.d.ts": [["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"],["static","#egret-manifest-resources"]],
      "packages/engine/web/resources/BrowserTextureProvider.ts": [["static","./ManifestByteSource.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/dist/web/resources/BrowserTextureProvider.js": [["static","@egret/contracts"],["static","@egret/runtime"]],
      "packages/engine/dist/web/resources/BrowserTextureProvider.d.ts": [["static","./ManifestByteSource.js"],["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/web/shared/sharedDeviceSession.ts": [],
      "packages/engine/dist/web/shared/sharedDeviceSession.js": [],
      "packages/engine/dist/web/shared/sharedDeviceSession.d.ts": [],
      "packages/engine/web/shared/sharedFrameUpload.ts": [["static","@egret/contracts"]],
      "packages/engine/dist/web/shared/sharedFrameUpload.js": [],
      "packages/engine/dist/web/shared/sharedFrameUpload.d.ts": [["static","@egret/contracts"]],
      "packages/engine/web/webgpu/webgpuImageResidency.ts": [["static","./webgpuLifetime.js"],["static","@egret/contracts"]],
      "packages/engine/dist/web/webgpu/webgpuImageResidency.js": [],
      "packages/engine/dist/web/webgpu/webgpuImageResidency.d.ts": [["static","./webgpuLifetime.js"],["static","@egret/contracts"]],
      "packages/engine/web/webgpu/WebGPUHost.ts": [["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedEffects2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/imageProjections2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedFrameUpload.js"],["static","../shared/sharedRetentionLedger.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","./webgpuBindingCache.js"],["static","./webgpuBindingCache.js"],["static","./webgpuBufferPool.js"],["static","./webgpuImageResidency.js"],["static","./webgpuLifetime.js"],["static","./webgpuLifetime.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuSharedPass.js"],["static","./webgpuSharedResolvePass.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/runtime"],["static","#egret-textured-frame-state"]],
      "packages/engine/dist/web/webgpu/WebGPUHost.js": [["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/sharedEffectShaders.js"],["static","./sharedWebGPUOptions.js"],["static","./webgpuBindingCache.js"],["static","./webgpuImageResidency.js"],["static","./webgpuLifetime.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuSharedPass.js"],["static","./webgpuSharedResolvePass.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","#egret-textured-frame-state"]],
      "packages/engine/dist/web/webgpu/WebGPUHost.d.ts": [["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedFrameUpload.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","@egret/contracts"]],
      "packages/engine/web/webgpu.ts": [["static","./shared/sharedDeviceSession.js"],["static","./shared/sharedFrameUpload.js"],["static","./webgpu/WebGPUHost.js"],["static","./webgpu/WebGPUHost.js"],["static","./webgpu/WebGPUHost.js"]],
      "packages/engine/dist/web/webgpu.js": [["static","./webgpu/WebGPUHost.js"]],
      "packages/engine/dist/web/webgpu.d.ts": [["static","./shared/sharedDeviceSession.js"],["static","./shared/sharedFrameUpload.js"],["static","./webgpu/WebGPUHost.js"],["static","./webgpu/WebGPUHost.js"],["static","./webgpu/WebGPUHost.js"]],
      "packages/engine/web/webgpu/sharedWebGPUOptions.ts": [["static","./WebGPUHost.js"]],
      "packages/engine/dist/web/webgpu/sharedWebGPUOptions.js": [],
      "packages/engine/dist/web/webgpu/sharedWebGPUOptions.d.ts": [["static","./WebGPUHost.js"]],
      "packages/engine/web/webgpu/webgpuLifetime.ts": [["static","../shared/sharedHostDeferred.js"]],
      "packages/engine/dist/web/webgpu/webgpuLifetime.js": [["static","../shared/sharedHostDeferred.js"]],
      "packages/engine/dist/web/webgpu/webgpuLifetime.d.ts": [["static","../shared/sharedHostDeferred.js"]],
      "packages/engine/web/shared/sharedHostDeferred.ts": [],
      "packages/engine/dist/web/shared/sharedHostDeferred.js": [],
      "packages/engine/dist/web/shared/sharedHostDeferred.d.ts": [],
      "packages/engine/web/webgpu/webgpuRetentionPool.ts": [["static","../shared/sharedRetentionLedger.js"],["static","../shared/sharedRetentionLedger.js"],["static","./webgpuLifetime.js"]],
      "packages/engine/dist/web/webgpu/webgpuRetentionPool.js": [["static","../shared/sharedRetentionLedger.js"]],
      "packages/engine/dist/web/webgpu/webgpuRetentionPool.d.ts": [["static","../shared/sharedRetentionLedger.js"],["static","./webgpuLifetime.js"]],
      "packages/engine/web/webgl2/WebGL2Host.ts": [["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedEffects2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedFrameUpload.js"],["static","../shared/sharedRetentionLedger.js"],["static","../shared/sharedRetentionLedger.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","./sharedWebGL2Arena.js"],["static","./sharedWebGL2Arena.js"],["static","./sharedWebGL2Options.js"],["static","./sharedWebGL2Options.js"],["static","./sharedWebGL2Shaders.js"],["static","./webgl2Native.js"],["static","./webgl2Native.js"],["static","./webgl2Types.js"],["static","./webgl2Types.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","#egret-textured-frame-state"]],
      "packages/engine/dist/web/webgl2/WebGL2Host.js": [["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedRetentionLedger.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","./sharedWebGL2Arena.js"],["static","./sharedWebGL2Options.js"],["static","./sharedWebGL2Shaders.js"],["static","./webgl2Native.js"],["static","@egret/contracts"],["static","#egret-textured-frame-state"]],
      "packages/engine/dist/web/webgl2/WebGL2Host.d.ts": [["static","./sharedWebGL2Options.js"],["static","./webgl2Types.js"]],
      "packages/engine/web/webgl2/webgl2Types.ts": [["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedFrameUpload.js"],["static","@egret/contracts"]],
      "packages/engine/dist/web/webgl2/webgl2Types.js": [],
      "packages/engine/dist/web/webgl2/webgl2Types.d.ts": [["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedFrameUpload.js"],["static","@egret/contracts"]],
      "packages/engine/web/webgl2.ts": [["static","./shared/sharedDeviceSession.js"],["static","./shared/sharedFrameUpload.js"],["static","./webgl2/sharedWebGL2Options.js"],["static","./webgl2/WebGL2Host.js"],["static","./webgl2/webgl2Types.js"]],
      "packages/engine/dist/web/webgl2.js": [["static","./webgl2/WebGL2Host.js"]],
      "packages/engine/dist/web/webgl2.d.ts": [["static","./shared/sharedDeviceSession.js"],["static","./shared/sharedFrameUpload.js"],["static","./webgl2/sharedWebGL2Options.js"],["static","./webgl2/WebGL2Host.js"],["static","./webgl2/webgl2Types.js"]],
      "packages/runtime/src/Bitmap.ts": [["static","./AssetLease.js"],["static","./AssetLease.js"],["static","./atlasFrameLayout.js"],["static","./bitmapDisplayState.js"],["static","./bitmapDisplayState.js"],["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ownership.js"],["static","./sequenceClip.js"],["static","./sharedFrameCapture.js"],["static","./sharedFrameCapture.js"],["static","./Stage.js"],["static","./Texture.js"],["static","./Texture.js"],["static","@egret/contracts"]],
      "packages/runtime/dist/Bitmap.js": [["static","./AssetLease.js"],["static","./AssetLease.js"],["static","./atlasFrameLayout.js"],["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./sharedFrameCapture.js"],["static","./Texture.js"]],
      "packages/runtime/dist/Bitmap.d.ts": [["static","./AssetLease.js"],["static","./bitmapDisplayState.js"],["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./sequenceClip.js"],["static","./Texture.js"],["static","@egret/contracts"]],
      "packages/runtime/src/sharedFrameCapture.ts": [["static","./Bitmap.js"],["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayTransform.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./graphicsShape.js"],["static","./graphicsShape.js"],["static","./meshCaptureSnapshot.js"],["static","./meshDisplayState.js"],["static","./meshDisplayState.js"],["static","./ownership.js"],["static","./ownership.js"],["static","./Stage.js"],["static","./textDisplayState.js"],["static","./textDisplayState.js"],["static","@egret/contracts"],["static","@egret/contracts"]],
      "packages/runtime/dist/sharedFrameCapture.js": [["static","./Bitmap.js"],["static","./displayTransform.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./graphicsShape.js"],["static","./meshCaptureSnapshot.js"],["static","./meshDisplayState.js"],["static","./ownership.js"],["static","./textDisplayState.js"],["static","@egret/contracts"]],
      "packages/runtime/dist/sharedFrameCapture.d.ts": [["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./Stage.js"],["static","@egret/contracts"]],
      "packages/runtime/src/bitmapDisplayState.ts": [["static","./AssetLease.js"],["static","./atlasFrameLayout.js"],["static","./DisplayObject.js"],["static","./displayVisualState.js"],["static","./Texture.js"],["static","@egret/contracts"]],
      "packages/runtime/dist/bitmapDisplayState.js": [["static","./displayVisualState.js"]],
      "packages/runtime/dist/bitmapDisplayState.d.ts": [["static","./AssetLease.js"],["static","./atlasFrameLayout.js"],["static","./DisplayObject.js"],["static","./Texture.js"],["static","@egret/contracts"]],
      "packages/runtime/src/ownership.ts": [["static","./AssetLease.js"],["static","./assetManagerOwnerState.js"],["static","./Bitmap.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayTreeState.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./Scope.js"],["static","./sharedFrameCapture.js"],["static","./Stage.js"],["static","./Texture.js"],["static","@egret/contracts"]],
      "packages/runtime/dist/ownership.js": [["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"]],
      "packages/runtime/dist/ownership.d.ts": [["static","./AssetLease.js"],["static","./assetManagerOwnerState.js"],["static","./Bitmap.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayTreeState.js"],["static","./Scope.js"],["static","./sharedFrameCapture.js"],["static","./Stage.js"],["static","./Texture.js"],["static","@egret/contracts"]],
      "packages/engine/web/webgl2/webgl2Native.ts": [["static","../shared/sharedRetentionLedger.js"],["static","./webgl2Types.js"],["static","@egret/runtime"]],
      "packages/engine/dist/web/webgl2/webgl2Native.js": [["static","@egret/runtime"]],
      "packages/engine/dist/web/webgl2/webgl2Native.d.ts": [["static","../shared/sharedRetentionLedger.js"],["static","./webgl2Types.js"],["static","@egret/runtime"]],
      "packages/engine/web/shared/sharedRetentionLedger.ts": [],
      "packages/engine/dist/web/shared/sharedRetentionLedger.js": [],
      "packages/engine/dist/web/shared/sharedRetentionLedger.d.ts": [],
      "packages/engine/rendering/sharedColor2D.ts": [["static","./srgbBytes.js"],["static","@egret/contracts"],["static","@egret/contracts"]],
      "packages/engine/dist/rendering/sharedColor2D.js": [["static","./srgbBytes.js"],["static","@egret/contracts"]],
      "packages/engine/dist/rendering/sharedColor2D.d.ts": [["static","@egret/contracts"]],
      "packages/engine/rendering/srgbBytes.ts": [],
      "packages/engine/dist/rendering/srgbBytes.js": [],
      "packages/engine/dist/rendering/srgbBytes.d.ts": [],
      "packages/engine/web/shared/sharedSubmissionStorage2D.ts": [["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./imageProjections2D.js"]],
      "packages/engine/dist/web/shared/sharedSubmissionStorage2D.js": [["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/sharedColor2D.js"]],
      "packages/engine/dist/web/shared/sharedSubmissionStorage2D.d.ts": [["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./imageProjections2D.js"]],
      "packages/engine/web/shared/prepareSharedSubmission2D.ts": [["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./imageProjections2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","../webgpu/sharedWebGPUOptions.js"]],
      "packages/engine/dist/web/shared/prepareSharedSubmission2D.js": [["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"]],
      "packages/engine/dist/web/shared/prepareSharedSubmission2D.d.ts": [["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","../webgpu/sharedWebGPUOptions.js"]]
    };
    // M1.2: the reviewed stock-ledger check adds this one emitted static edge.
    // Keep the retained fixture graphs intact; do not derive policy from the checker.
    const m12FixtureGraph = {
    };
    // Both geometry factories admit their arrays through one private contracts module, which imports nothing.
    const geometryAdmissionFixtureGraph = {
      "packages/contracts/src/SharedGeometry2D.ts":[["static","./geometryAdmission2D.js"]],
      "packages/contracts/dist/SharedGeometry2D.js":[["static","./geometryAdmission2D.js"]],
      "packages/contracts/src/geometryAdmission2D.ts":[],
      "packages/contracts/dist/geometryAdmission2D.js":[],
      "packages/contracts/dist/geometryAdmission2D.d.ts":[],
    };
    for (const [file,edges] of Object.entries({...sceneGraph,...m13SharedGraph,...m14FixtureGraph,...m12FixtureGraph,...geometryAdmissionFixtureGraph})) {
      if (Object.hasOwn(m15FixtureGraph,file)) continue; // Completed after the retained facade scaffolds below.
      const original=existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'';
      const present=[...original.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)].map(match=>match[1]);
      const needed=[...edges];
      for (const target of present) { const index=needed.findIndex(edge=>edge[1]===target); if(index>=0)needed.splice(index,1); }
      const imports=needed.map(([kind,target],index)=>kind==='dynamic'?`const sceneDynamic${index}=()=>import(${JSON.stringify(target)});`: `import ${JSON.stringify(target)};`).join('\n');
      write(file,original+'\n'+imports+'\n');
    }
    // Only these fixed inert runtime dependencies are reached by the shared capture stub.
    for(const name of ['Bitmap','bitmapDisplayState','bitmapImage','displayTransform','displayTreeState','displayVisualState','EgretError','meshCaptureSnapshot','ownership','textDisplayState']) {
      const file='packages/runtime/dist/'+name+'.js';if(!existsSync(path.join(root,file)))write(file,'export {};\n');
    }
    // M1.3 inert policy surfaces; copied declarations prove shape only.
    // These functions never stand in for capture, brands, pixels or Host behavior.
    const sharedTypes = {
      SharedMaterial2D:['SharedMaterialInput2D','SharedMaterial2D'],
      SharedGeometry2D:['SharedFloatArray2D','SharedIndexArray2D','SharedGeometryInput2D','SharedGeometry2D'],
      TextureViewRegion2D:['TextureViewRegionInput2D','TextureViewRegion2D'],
      SharedRenderFrame2D:['SharedFrameProfile2D','SharedOutputAlpha2D','SharedBlendSpace2D','SharedFrameOptions2D','SharedPage2D','SharedRegion2D','SharedDrawState2D','SharedRectangleCommand2D','SharedImageCommand2D','SharedMeshCommand2D','SharedBarrierCommand2D','SharedEffect2D','SharedGlow2D','SharedRenderCommand2D','SharedRenderFrame2D','SharedRenderHostAdapter',
        'SharedShaderTarget2D','SharedShaderText2D','SharedShaderFinding2D','SharedShaderTexture2D','SharedShader2D','SharedShaderUse2D','SharedShaderCall2D','SharedShaderFilter2D'],
    };
    const append=(file,text)=>write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+text);
    for(const [leaf,names]of Object.entries(sharedTypes)) {
      write('packages/contracts/dist/'+leaf+'.d.ts',readFileSync(path.join(repository,'packages/contracts/dist/'+leaf+'.d.ts')));
      const values=leaf==='SharedMaterial2D'?['createSharedMaterial2D','isSharedMaterial2D']:leaf==='SharedGeometry2D'?['createSharedGeometry2D','isSharedGeometry2D']:leaf==='SharedRenderFrame2D'?['SHARED_FRAME_PROFILE_2D']:[];
      for(const name of values)append('packages/contracts/dist/'+leaf+'.js',name==='SHARED_FRAME_PROFILE_2D'?'export const SHARED_FRAME_PROFILE_2D="egret.shared-frame2d/1";\n':'export function '+name+'() {}\n');
      for(const relative of ['src/index.ts','dist/index.d.ts','dist/index.js']) {
        const hasTypes=!relative.endsWith('.js');
        append('packages/contracts/'+relative,(hasTypes?'export type {'+names.join(',')+"} from './"+leaf+".js';\n":'')+(values.length?'export {'+values.join(',')+"} from './"+leaf+".js';\n":''));
        if(hasTypes)append('packages/engine/'+relative,'export type {'+names.join(',')+"} from '@egret/contracts';\n");
        const publicValues=values.filter(name=>!name.startsWith('isShared'));
        if(publicValues.length)append('packages/engine/'+relative,'export {'+publicValues.join(',')+"} from '@egret/contracts';\n");
      }
    }
    const exposedContractValues=[...imageValues.filter(name=>!missingImageExport||name!=='isImageData2D'),...compressedImageValues,...geometryValues.filter(name=>name!==missingGeometryExport),'createSharedMaterial2D','createSharedGeometry2D','SHARED_FRAME_PROFILE_2D'];
    const fakeEngine='node_modules/@egret/engine/index.js',fakeOriginal=readFileSync(path.join(root,fakeEngine),'utf8');
    const allContracts="export * from '../../../packages/contracts/dist/index.js';\n";
    assert.equal(fakeOriginal.split(allContracts).length,2);
    write(fakeEngine,fakeOriginal.replace(allContracts,'export {'+exposedContractValues.join(',')+"} from '../../../packages/contracts/dist/index.js';\n"));
    append('packages/runtime/dist/Texture.js','export function createTextureView() {}\nexport function createWritableTexture() {}\n');
    append('packages/runtime/dist/sharedFrameCapture.js','export function collectSharedFrameContent() {}\n');
    append('packages/runtime/dist/displayShader.js','export function readShaderPicture2D() {}\nexport function recordShaderChange() {}\nexport function registerShaderPort2D() {}\n');
    // The genuine UI commit imports private optional ports. The fixture never connects them.
    write('packages/runtime/dist/displayObserverPort.js', 'export let displayObservers; export function beginDisplayBatch() {} export function endDisplayBatch() {}\n');
    write('packages/runtime/dist/displayPickingState.js', 'export function releaseDisplayPicking() {} export function visualIndices() {} export function hitPixel() {}\n');
    write('packages/runtime/dist/renderViewState.js', 'export function readRenderView() {} export function publishRenderView() {}\n');
    append('packages/runtime/dist/displayBounds.js','export function requestDisplayFrame() {}\nexport function watchDisplayBounds() {}\n');
    write('packages/runtime/dist/sharedFrameCapture.d.ts',readFileSync(path.join(repository,'packages/runtime/dist/sharedFrameCapture.d.ts')));
    write('packages/runtime/dist/Mesh2D.d.ts',readFileSync(path.join(repository,'packages/runtime/dist/Mesh2D.d.ts')));
    for(const relative of ['src/index.ts','dist/index.d.ts','dist/index.js']) {
      append('packages/runtime/'+relative,"export {createTextureView,createWritableTexture} from './Texture.js';\nexport {collectSharedFrameContent} from './sharedFrameCapture.js';\nexport {readShaderPicture2D,recordShaderChange,registerShaderPort2D} from './displayShader.js';\nexport {requestDisplayFrame,watchDisplayBounds} from './displayBounds.js';\n"+(!relative.endsWith('.js')?"export type {CapturedSharedContent2D} from './sharedFrameCapture.js';\n":''));
      append('packages/engine/'+relative,"export {createTextureView,createWritableTexture} from '@egret/runtime';\n");
    }
    append(fakeEngine,"export {createTextureView,createWritableTexture} from '../../../packages/runtime/dist/index.js';\n");
    append('packages/engine/dist/web/webgpu/WebGPUHost.js','export function createSharedWebGPUHost() {}\n');
    for(const relative of ['web/webgpu.ts','dist/web/webgpu.d.ts','dist/web/webgpu.js'])append('packages/engine/'+relative,"export {createSharedWebGPUHost} from './webgpu/WebGPUHost.js';\n"+(!relative.endsWith('.js')?"export type {SharedWebGPUHost,SharedWebGPUHostOptions,SharedWebGPUHostStatus,SharedWebGPUReadback,SharedWebGPULayer2D,SharedWebGPULayerEffect2D,SharedWebGPULayerPlacement2D,SharedWebGPULayerStatus} from './webgpu/WebGPUHost.js';\n":''));
    append('node_modules/@egret/engine/webgpu.js','export function createSharedWebGPUHost() {}\n');
    // M13_SHARED_FIXTURE_END

    // MI1_FIXTURE_SCAFFOLD_BEGIN
    // Inert canonical policy inputs, never picker/event/native behavior evidence.
    const mouseTypes=['MouseInputOptions','MouseInput','MouseInputState','MouseInputEvents','MouseInputPayload','MouseInputCancelReason'];
    const buttonTypes=['BitmapButton','BitmapButtonOptions','BitmapButtonState'];
    const buttonForward="export {createBitmapButton} from '#egret-mouse-input';\n";
    const mouseBarrel="export {createMouseInput} from './input/MouseInput.js';\nexport type {"+mouseTypes.join(',')+"} from '#egret-mouse-input';\n"+buttonForward+"export type {"+buttonTypes.join(',')+"} from '#egret-mouse-input';\n";
    write('packages/engine/web/input.ts',mouseBarrel);write('packages/engine/dist/web/input.d.ts',mouseBarrel);
    write('packages/engine/dist/web/input.js',"export {createMouseInput} from './input/MouseInput.js';\n"+buttonForward);
    write('node_modules/@egret/engine/mouse-input.js',"export * from '../../../packages/engine/dist/web/input.js';\n");
    const resolverFile='node_modules/@egret/engine/package.json',resolver=JSON.parse(readFileSync(path.join(root,resolverFile),'utf8'));
    write(resolverFile,{...resolver,exports:{...resolver.exports,'./web/input':'./mouse-input.js'}});
    const mouseTypeScaffold=mouseTypes.map(name=>'export type '+name+' = unknown;\n').join('');
    write('packages/engine/src/input/mouseInputTypes.ts',mouseTypeScaffold);write('packages/engine/dist/input/mouseInputTypes.d.ts',mouseTypeScaffold);write('packages/engine/dist/input/mouseInputTypes.js','export {};\n');
    const buttonTypeScaffold=buttonTypes.map(name=>'export type '+name+' = unknown;\n').join('');
    write('packages/engine/src/input/bitmapButtonTypes.ts',buttonTypeScaffold);write('packages/engine/dist/input/bitmapButtonTypes.d.ts',buttonTypeScaffold);write('packages/engine/dist/input/bitmapButtonTypes.js','export {};\n');
    write('packages/engine/src/input/bitmapButton.ts','export function createBitmapButton(options) {}\n');write('packages/engine/dist/input/bitmapButton.js','export function createBitmapButton(options) {}\n');
    const browserInput="import {createMouseInputWithNative} from '#egret-mouse-input';\nexport function createMouseInput(options) { return createMouseInputWithNative(options); }\n";
    write('packages/engine/web/input/MouseInput.ts',browserInput);write('packages/engine/dist/web/input/MouseInput.js',browserInput);
    write('packages/engine/dist/web/input/MouseInput.d.ts',"import type {MouseInputOptions,MouseInput} from '#egret-mouse-input';\nexport declare function createMouseInput(options:MouseInputOptions):MouseInput;\n");
    const ownerSource="import {CancellationController,EgretError} from '@egret/runtime';\nexport function createMouseInputOwner(engine, assembly) {\nconst sample = new CancellationController().signal;\nconst originalSignals = new WeakMap();\nlet started=false;\nif (!started) throw new EgretError('MOUSE_INPUT_INVALID');\n}\nexport function createMouseInputWithNative(options) {}\nexport type {"+mouseTypes.join(',')+"} from './input/mouseInputTypes.js';\n";
    write('packages/engine/src/input/mouseInput.ts',ownerSource);write('packages/engine/dist/input/mouseInput.js',"export function createMouseInputWithNative(options) {}\nexport {createBitmapButton} from './bitmapButton.js';\n");
    write('packages/engine/dist/input/mouseInput.d.ts','export declare function createMouseInputWithNative(options:unknown):unknown;\nexport type {'+mouseTypes.join(',')+"} from './mouseInputTypes.js';\n");
    for(const file of ['packages/engine/src/internal/mouseInputFactoryState.ts','packages/engine/dist/internal/mouseInputFactoryState.js'])write(file,'export function markMouseInputEngineStarted(engine) {}\n');
    write('packages/engine/src/core/startEngine.ts',"import {markMouseInputEngineStarted} from '../internal/mouseInputFactoryState.js';\nexport async function startEngine(host,engine) { await host.start?.(); markMouseInputEngineStarted(engine); return engine; }\n");
    const engineSourceFile='packages/engine/src/core/Engine.ts',engineOriginal=readFileSync(path.join(root,engineSourceFile),'utf8');
    const mouseEngineBody=' #currentState="open"; #mouseInputOwner; #assetGroupOwner; constructor() { const stage={}; this.#mouseInputOwner=createMouseInputOwner(this,{operations:createDisplayInputOperations(stage)}); } createScope() { const scope={}; this.#mouseInputOwner.registerScope(scope); return scope; } dispose() { this.#currentState = \'closing\'; this.#mouseInputOwner.close(); this.#assetGroupOwner.close(); } ';
    write(engineSourceFile,"import {createDisplayInputOperations} from '@egret/runtime';\nimport {createMouseInputOwner} from './input/mouseInput.js';\n"+engineOriginal.replace('export class Engine {','export class Engine {'+mouseEngineBody));
    write('packages/runtime/dist/EventDispatcher.js','export function dispatchDisplayInputEvent(target,event,route) {}\n');
    const operationSource="import {queryDisplayHit} from './displayHitTest.js';\nimport {dispatchDisplayInputEvent} from './EventDispatcher.js';\nexport function createDisplayInputOperations(stage) { return {pick(x,y,maxNodes) { return queryDisplayHit(stage,x,y,{maxNodes}); },dispatch(target,event,maxNodes) { return dispatchDisplayInputEvent(target,event,[]); }}; }\n";
    write('packages/runtime/src/displayInputOperations.ts',operationSource);write('packages/runtime/dist/displayInputOperations.js',operationSource);
    write('packages/runtime/dist/displayInputOperations.d.ts','export interface DisplayInputOperations {}\nexport declare function createDisplayInputOperations(stage:unknown):DisplayInputOperations;\n');
    write('packages/runtime/dist/index.js',readFileSync(path.join(root,'packages/runtime/dist/index.js'),'utf8')+"export {createDisplayInputOperations} from './displayInputOperations.js';\n");
    write('packages/runtime/dist/index.d.ts',readFileSync(path.join(root,'packages/runtime/dist/index.d.ts'),'utf8')+"export {createDisplayInputOperations} from './displayInputOperations.js';\nexport type {DisplayInputOperations} from './displayInputOperations.js';\n");
    // MI1_FIXTURE_SCAFFOLD_END
    // M15_FIXTURE_SCAFFOLD_BEGIN
    // Fixed empty factories and erased metadata only. No manifest admission,
    // binding, capture, bytes, decoding, upload or recovery behavior is simulated.
    write("packages/contracts/src/resources/index.ts", "export {validateResourceBuildPlanDescription,evaluateResourceBuildKeys,validateResourceBuildDescription,admitResourceManifest,buildResourceManifest,serializeResourceManifest,isAdmittedResourceManifest,getResourceManifestIdentityInputs} from './manifestAdmission.js';\nexport type {ResourceBuildSourceEntry,ResourceBuildPlanDescription,ResourceBuildKeyEntry,ResourceBuildKeyPlan,ResourceBuildEntry,ResourceBuildDescription,ResourceManifestEntry,AdmittedResourceManifest,ResourceManifestDiagnosticCode,ResourceManifestDiagnostic,ResourceManifestResult,ResourceManifestIdentityInputs} from '../ResourceManifest.js';\n");
    write("packages/contracts/dist/resources/index.js", "export {validateResourceBuildPlanDescription,evaluateResourceBuildKeys,validateResourceBuildDescription,admitResourceManifest,buildResourceManifest,serializeResourceManifest,isAdmittedResourceManifest,getResourceManifestIdentityInputs} from './manifestAdmission.js';\n");
    write("packages/contracts/dist/resources/index.d.ts", "export {validateResourceBuildPlanDescription,evaluateResourceBuildKeys,validateResourceBuildDescription,admitResourceManifest,buildResourceManifest,serializeResourceManifest,isAdmittedResourceManifest,getResourceManifestIdentityInputs} from './manifestAdmission.js';\nexport type {ResourceBuildSourceEntry,ResourceBuildPlanDescription,ResourceBuildKeyEntry,ResourceBuildKeyPlan,ResourceBuildEntry,ResourceBuildDescription,ResourceManifestEntry,AdmittedResourceManifest,ResourceManifestDiagnosticCode,ResourceManifestDiagnostic,ResourceManifestResult,ResourceManifestIdentityInputs} from '../ResourceManifest.js';\n");
    write("packages/project/src/resources/index.ts", "export {describeResourceBuild,parseResourceManifest,serializeResourceManifest} from './manifest.js';\nexport {describeContentRecipes,bindContentArtifacts,createContentAdoption} from './content.js';\nexport type {ContentProducer,ContentOutputFile,ContentOutput,ContentBoundOutput,ContentArtifactBinding,ContentAdoptionOptions} from './content.js';\nexport type {ResourceBuildPlanDescription} from '@egret/contracts/resources';\nexport type {ResourceBuildDescription,ResourceBuildEntry,ResourceManifestEntry,AdmittedResourceManifest} from '@egret/contracts/resources';\n");
    write("packages/project/dist/resources/index.js", "export {describeResourceBuild,parseResourceManifest,serializeResourceManifest} from './manifest.js';\nexport {describeContentRecipes,bindContentArtifacts,createContentAdoption} from './content.js';\n");
    write("packages/project/dist/resources/index.d.ts", "export {describeResourceBuild,parseResourceManifest,serializeResourceManifest} from './manifest.js';\nexport {describeContentRecipes,bindContentArtifacts,createContentAdoption} from './content.js';\nexport type {ContentProducer,ContentOutputFile,ContentOutput,ContentBoundOutput,ContentArtifactBinding,ContentAdoptionOptions} from './content.js';\nexport type {ResourceBuildPlanDescription} from '@egret/contracts/resources';\nexport type {ResourceBuildDescription,ResourceBuildEntry,ResourceManifestEntry,AdmittedResourceManifest} from '@egret/contracts/resources';\n");
    write("packages/project/src/resources/content.ts", "import type {AdmittedResourceManifest,ResourceBuildPlanDescription,ResourceBuildSourceEntry,ResourceManifestResult} from '@egret/contracts/resources';\nimport {buildResourceManifest,evaluateResourceBuildKeys,validateResourceBuildPlanDescription} from '@egret/contracts/resources';\nexport function describeContentRecipes() {}\nexport function bindContentArtifacts() {}\nexport function createContentAdoption() {}\nexport type ContentProducer = unknown;\nexport type ContentOutputFile = unknown;\nexport type ContentOutput = unknown;\nexport type ContentBoundOutput = unknown;\nexport type ContentArtifactBinding = unknown;\nexport type ContentAdoptionOptions = unknown;\n");
    write("packages/project/dist/resources/content.js", "import {buildResourceManifest,evaluateResourceBuildKeys,validateResourceBuildPlanDescription} from '@egret/contracts/resources';\nexport function describeContentRecipes() {}\nexport function bindContentArtifacts() {}\nexport function createContentAdoption() {}\n");
    write("packages/project/dist/resources/content.d.ts", "import type {AdmittedResourceManifest,ResourceBuildPlanDescription} from '@egret/contracts/resources';\nexport declare function describeContentRecipes(): void;\nexport declare function bindContentArtifacts(): void;\nexport declare function createContentAdoption(): void;\nexport type ContentProducer = unknown;\nexport type ContentOutputFile = unknown;\nexport type ContentOutput = unknown;\nexport type ContentBoundOutput = unknown;\nexport type ContentArtifactBinding = unknown;\nexport type ContentAdoptionOptions = unknown;\n");
    write("packages/engine/src/resources.ts", "export {createManifestAssetBinding} from './assets/manifestResourceState.js';\nexport type {ManifestBinding,ManifestAssetBinding,ManifestAssetGroup,ManifestGroupOptions} from './assets/manifestResourceTypes.js';\n");
    write("packages/engine/dist/resources.js", "export {createManifestAssetBinding} from './assets/manifestResourceState.js';\n");
    write("packages/engine/dist/resources.d.ts", "export {createManifestAssetBinding} from './assets/manifestResourceState.js';\nexport type {ManifestBinding,ManifestAssetBinding,ManifestAssetGroup,ManifestGroupOptions} from './assets/manifestResourceTypes.js';\n");
    write("packages/contracts/src/ResourceManifest.ts", "export type ResourceBuildSourceEntry = unknown;\nexport type ResourceBuildPlanDescription = unknown;\nexport type ResourceBuildKeyEntry = unknown;\nexport type ResourceBuildKeyPlan = unknown;\nexport type ResourceBuildEntry = unknown;\nexport type ResourceBuildDescription = unknown;\nexport type ResourceManifestEntry = unknown;\nexport type AdmittedResourceManifest = unknown;\nexport type ResourceManifestDiagnosticCode = unknown;\nexport type ResourceManifestDiagnostic = unknown;\nexport type ResourceManifestResult = unknown;\nexport type ResourceManifestIdentityInputs = unknown;\n");
    write("packages/contracts/dist/ResourceManifest.d.ts", "export type ResourceBuildSourceEntry = unknown;\nexport type ResourceBuildPlanDescription = unknown;\nexport type ResourceBuildKeyEntry = unknown;\nexport type ResourceBuildKeyPlan = unknown;\nexport type ResourceBuildEntry = unknown;\nexport type ResourceBuildDescription = unknown;\nexport type ResourceManifestEntry = unknown;\nexport type AdmittedResourceManifest = unknown;\nexport type ResourceManifestDiagnosticCode = unknown;\nexport type ResourceManifestDiagnostic = unknown;\nexport type ResourceManifestResult = unknown;\nexport type ResourceManifestIdentityInputs = unknown;\n");
    write("packages/contracts/dist/ResourceManifest.js", "export {};\n");
    write("packages/engine/src/assets/manifestResourceTypes.ts", "export type ManifestBinding = unknown;\nexport type ManifestAssetBinding = unknown;\nexport type ManifestAssetGroup = unknown;\nexport type ManifestGroupOptions = unknown;\n");
    write("packages/engine/dist/assets/manifestResourceTypes.d.ts", "export type ManifestBinding = unknown;\nexport type ManifestAssetBinding = unknown;\nexport type ManifestAssetGroup = unknown;\nexport type ManifestGroupOptions = unknown;\n");
    write("packages/engine/dist/assets/manifestResourceTypes.js", "export {};\n");
    write("packages/engine/web/shared/sharedDeviceSession.ts", "export type SharedDeviceSessionState = unknown;\nexport type SharedDeviceSessionStatus = unknown;\nexport type SharedHostResourceStatus = unknown;\nexport type SharedTextureStatus = unknown;\n");
    write("packages/engine/dist/web/shared/sharedDeviceSession.d.ts", "export type SharedDeviceSessionState = unknown;\nexport type SharedDeviceSessionStatus = unknown;\nexport type SharedHostResourceStatus = unknown;\nexport type SharedTextureStatus = unknown;\n");
    write("packages/engine/dist/web/shared/sharedDeviceSession.js", "export {};\n");
    write("packages/engine/web/shared/sharedFrameUpload.ts", "export type SharedFrameUploadOptions = unknown;\nexport type SharedFrameUploadReady = unknown;\nexport type SharedFrameSubmission = unknown;\nexport type SharedFrameUpload = unknown;\n");
    write("packages/engine/dist/web/shared/sharedFrameUpload.d.ts", "export type SharedFrameUploadOptions = unknown;\nexport type SharedFrameUploadReady = unknown;\nexport type SharedFrameSubmission = unknown;\nexport type SharedFrameUpload = unknown;\n");
    write("packages/engine/dist/web/shared/sharedFrameUpload.js", "export {};\n");
    write("packages/contracts/src/resources/manifestAdmission.ts", "export function validateResourceBuildPlanDescription() {}\nexport function evaluateResourceBuildKeys() {}\nexport function validateResourceBuildDescription() {}\nexport function admitResourceManifest() {}\nexport function buildResourceManifest() {}\nexport function serializeResourceManifest() {}\nexport function isAdmittedResourceManifest() {}\nexport function getResourceManifestIdentityInputs() {}\n");
    write("packages/contracts/dist/resources/manifestAdmission.js", "export function validateResourceBuildPlanDescription() {}\nexport function evaluateResourceBuildKeys() {}\nexport function validateResourceBuildDescription() {}\nexport function admitResourceManifest() {}\nexport function buildResourceManifest() {}\nexport function serializeResourceManifest() {}\nexport function isAdmittedResourceManifest() {}\nexport function getResourceManifestIdentityInputs() {}\n");
    write("packages/contracts/dist/resources/manifestAdmission.d.ts", "export declare function validateResourceBuildPlanDescription(): void;\nexport declare function evaluateResourceBuildKeys(): void;\nexport declare function validateResourceBuildDescription(): void;\nexport declare function admitResourceManifest(): void;\nexport declare function buildResourceManifest(): void;\nexport declare function serializeResourceManifest(): void;\nexport declare function isAdmittedResourceManifest(): void;\nexport declare function getResourceManifestIdentityInputs(): void;\n");
    write("packages/engine/src/assets/manifestResourceState.ts", "import {isAdmittedResourceManifest} from '@egret/contracts/resources';\nimport type {AdmittedResourceManifest,ResourceManifestEntry} from '@egret/contracts/resources';\nexport function createManifestAssetBinding() {}\nexport function requireManifestBinding() {}\nexport function requireManifestAssetRef() {}\n");
    write("packages/engine/dist/assets/manifestResourceState.js", "import {isAdmittedResourceManifest} from '@egret/contracts/resources';\nexport function createManifestAssetBinding() {}\nexport function requireManifestBinding() {}\nexport function requireManifestAssetRef() {}\n");
    write("packages/engine/dist/assets/manifestResourceState.d.ts", "import type {AdmittedResourceManifest,ResourceManifestEntry} from '@egret/contracts/resources';\nexport declare function createManifestAssetBinding(): void;\nexport declare function requireManifestBinding(): void;\nexport declare function requireManifestAssetRef(): void;\n");
    write("packages/engine/src/assets/manifestAssetGroup.ts", "import {isAdmittedResourceManifest} from '@egret/contracts/resources';\nimport type {AdmittedResourceManifest,ResourceManifestEntry} from '@egret/contracts/resources';\nexport function createManifestGroupOwner() {}\n");
    write("packages/engine/dist/assets/manifestAssetGroup.js", "import {isAdmittedResourceManifest} from '@egret/contracts/resources';\nexport function createManifestGroupOwner() {}\n");
    write("packages/project/src/resources/manifest.ts", "import type {AdmittedResourceManifest,ResourceBuildDescription,ResourceBuildEntry,ResourceManifestResult} from '@egret/contracts/resources';\nimport {admitResourceManifest,serializeResourceManifest as encodeManifest,validateResourceBuildDescription} from '@egret/contracts/resources';\nexport function describeResourceBuild() {}\nexport function parseResourceManifest() {}\nexport function serializeResourceManifest() {}\n");
    write("packages/project/dist/resources/manifest.js", "import {admitResourceManifest,serializeResourceManifest as encodeManifest,validateResourceBuildDescription} from '@egret/contracts/resources';\nexport function describeResourceBuild() {}\nexport function parseResourceManifest() {}\nexport function serializeResourceManifest() {}\n");
    write("packages/project/dist/resources/manifest.d.ts", "import type {AdmittedResourceManifest,ResourceBuildDescription} from '@egret/contracts/resources';\nexport declare function describeResourceBuild(): void;\nexport declare function parseResourceManifest(): void;\nexport declare function serializeResourceManifest(): void;\n");
    write("packages/engine/web/resources/ManifestByteSource.ts", "import {isAdmittedResourceManifest} from '@egret/contracts/resources';\nimport type {AdmittedResourceManifest,ResourceManifestEntry} from '@egret/contracts/resources';\nimport {requireManifestBinding,requireManifestAssetRef} from '#egret-manifest-resources';\nimport type {ManifestBinding} from '#egret-manifest-resources';\nexport type ManifestByteSource = unknown;\nexport type ManifestByteSourceOptions = unknown;\nexport type ManifestByteSourceStatus = unknown;\nexport function createManifestByteSource() {}\nexport function requireManifestByteSource() {}\n");
    write("packages/engine/dist/web/resources/ManifestByteSource.js", "import {isAdmittedResourceManifest} from '@egret/contracts/resources';\nimport {requireManifestBinding,requireManifestAssetRef} from '#egret-manifest-resources';\nexport function createManifestByteSource() {}\nexport function requireManifestByteSource() {}\n");
    write("packages/engine/dist/web/resources/ManifestByteSource.d.ts", "import type {AdmittedResourceManifest,ResourceManifestEntry} from '@egret/contracts/resources';\nimport type {ManifestBinding} from '#egret-manifest-resources';\nexport type ManifestByteSource = unknown;\nexport type ManifestByteSourceOptions = unknown;\nexport type ManifestByteSourceStatus = unknown;\nexport declare function createManifestByteSource(): void;\nexport declare function requireManifestByteSource(): void;\n");
    write("packages/engine/web/resources/BrowserTextureProvider.ts", "import type {ManifestPngOwner,ManifestPngJob} from './ManifestByteSource.js';\nexport type BrowserPngPorts = unknown;\nexport type ManifestTextureProvider = unknown;\nexport type ManifestTextureProviderStatus = unknown;\nexport function createManifestPngTextureProvider() {}\n");
    write("packages/engine/dist/web/resources/BrowserTextureProvider.js", "export function createManifestPngTextureProvider() {}\n");
    write("packages/engine/dist/web/resources/BrowserTextureProvider.d.ts", "import type {ManifestPngOwner} from './ManifestByteSource.js';\nexport type BrowserPngPorts = unknown;\nexport type ManifestTextureProvider = unknown;\nexport type ManifestTextureProviderStatus = unknown;\nexport declare function createManifestPngTextureProvider(): void;\n");
    write("packages/engine/web/resources.ts", "import {requireManifestByteSource} from './resources/ManifestByteSource.js';\nimport {createManifestPngTextureProvider} from './resources/BrowserTextureProvider.js';\nimport {EgretError} from '@egret/runtime';\nexport {createManifestByteSource} from './resources/ManifestByteSource.js';\nimport type {ManifestByteSource} from './resources/ManifestByteSource.js';\nimport type {BrowserPngPorts,ManifestTextureProvider} from './resources/BrowserTextureProvider.js';\nexport type {ManifestByteSource,ManifestByteSourceOptions,ManifestByteSourceStatus} from './resources/ManifestByteSource.js';\nexport type {ManifestTextureProvider,ManifestTextureProviderStatus} from './resources/BrowserTextureProvider.js';\nexport interface ManifestTextureProviderOptions {}\nexport function createManifestTextureProvider() {}\n");
    write("packages/engine/dist/web/resources.js", "import {requireManifestByteSource} from './resources/ManifestByteSource.js';\nimport {createManifestPngTextureProvider} from './resources/BrowserTextureProvider.js';\nimport {EgretError} from '@egret/runtime';\nexport {createManifestByteSource} from './resources/ManifestByteSource.js';\nexport function createManifestTextureProvider() {}\n");
    write("packages/engine/dist/web/resources.d.ts", "export {createManifestByteSource} from './resources/ManifestByteSource.js';\nimport type {ManifestByteSource} from './resources/ManifestByteSource.js';\nimport type {BrowserPngPorts,ManifestTextureProvider} from './resources/BrowserTextureProvider.js';\nexport type {ManifestByteSource,ManifestByteSourceOptions,ManifestByteSourceStatus} from './resources/ManifestByteSource.js';\nexport type {ManifestTextureProvider,ManifestTextureProviderStatus} from './resources/BrowserTextureProvider.js';\nexport interface ManifestTextureProviderOptions {}\nexport declare function createManifestTextureProvider(): void;\n");
    write("node_modules/@egret/contracts/resources.js", "export * from '../../../packages/contracts/dist/resources/index.js';\n");
    write("node_modules/@egret/project/resources.js", "export * from '../../../packages/project/dist/resources/index.js';\n");
    write("node_modules/@egret/engine/resources.js", "export * from '../../../packages/engine/dist/resources.js';\n");
    write("node_modules/@egret/engine/web-resources.js", "export * from '../../../packages/engine/dist/web/resources.js';\n");
    // The facade's KTX2 images: an inert provider, option check and option type, for the copied facade to resolve.
    write("packages/engine/web/resources/ManifestKtx2TextureProvider.ts", "export type ManifestKtx2TextureProvider = unknown;\nexport function createManifestKtx2TextureProvider() {}\nexport function emptyKtx2TextureStatus() {}\n");
    write("packages/engine/dist/web/resources/ManifestKtx2TextureProvider.js", "export function createManifestKtx2TextureProvider() {}\nexport function emptyKtx2TextureStatus() {}\n");
    write("packages/engine/dist/web/resources/ManifestKtx2TextureProvider.d.ts", "export type ManifestKtx2TextureProvider = unknown;\nexport declare function createManifestKtx2TextureProvider(): void;\nexport declare function emptyKtx2TextureStatus(): void;\n");
    write("packages/engine/web/ktx2/ktx2Textures.ts", "export function readKtx2TextureOptions() {}\n");
    write("packages/engine/dist/web/ktx2/ktx2Textures.js", "export function readKtx2TextureOptions() {}\n");
    write("packages/engine/dist/web/ktx2/ktx2Textures.d.ts", "export declare function readKtx2TextureOptions(): void;\n");
    write("packages/engine/web/ktx2/BrowserKtx2.ts", "export type Ktx2TextureOptions2D = unknown;\n");
    write("packages/engine/dist/web/ktx2/BrowserKtx2.js", "export {};\n");
    write("packages/engine/dist/web/ktx2/BrowserKtx2.d.ts", "export type Ktx2TextureOptions2D = unknown;\n");
    append('node_modules/@egret/runtime/index.js',"export {EgretError,runDisplayBatch} from '../../../packages/runtime/dist/index.js';\n");
    const m15HostForward="export type {SharedDeviceSessionState,SharedDeviceSessionStatus,SharedHostResourceStatus} from './shared/sharedDeviceSession.js';\nexport type {SharedFrameUploadOptions,SharedFrameUploadReady,SharedFrameSubmission,SharedFrameUpload} from './shared/sharedFrameUpload.js';\n";
    for(const name of ['webgpu','webgl2']) for(const [directory,suffix] of [['web','.ts'],['dist/web','.d.ts']])
      append('packages/engine/'+directory+'/'+name+suffix,m15HostForward);
    // The current synthetic facade adds only erased cached-layer types to the retained M1.4/M1.5 fixture.
    const layerTypeNames = ['SharedLayerWebGL2Host', 'SharedWebGL2Layer2D', 'SharedWebGL2LayerEffect2D', 'SharedWebGL2LayerPlacement2D', 'SharedWebGL2LayerStatus'];
    for (const [directory,suffix] of [['web','.ts'],['dist/web','.d.ts']]) {
      const facade = 'packages/engine/'+directory+'/webgl2'+suffix;
      const types = 'packages/engine/'+directory+'/webgl2Types'+suffix;
      const original = readFileSync(path.join(root,facade),'utf8'), anchor = 'SharedWebGL2Host,';
      assert.equal(original.split(anchor).length,2,'one retained WebGL2 type forwarding clause');
      const forwarded = missingCachedLayerEffectType === suffix ? layerTypeNames.filter(name => name !== 'SharedWebGL2LayerEffect2D') : layerTypeNames;
      if (missingCachedLayerTypes !== suffix) write(facade,original.replace(anchor,anchor+' '+forwarded.join(', ')+','));
      append(types,layerTypeNames.map(name=>'export type '+name+' = unknown;\n').join(''));
      // Current erased options extend the fixture without changing any retained graph or cached-layer denial.
      const current = readFileSync(path.join(root,facade),'utf8'), optionsAnchor='SharedWebGL2HostOptions }';
      assert.equal(current.split(optionsAnchor).length,2,'one retained WebGL2 options forwarding clause');
      write(facade,current.replace(optionsAnchor,'SharedWebGL2HostOptions, SharedWebGL2PageBatching }'));
      append('packages/engine/'+directory+'/sharedWebGL2Options'+suffix,"export type SharedWebGL2PageBatching = 'auto' | 'single';\n");
    }
    const m15EngineImports="import type {AdmittedResourceManifest} from '@egret/contracts/resources';\nimport type {ManifestAssetGroup,ManifestBinding,ManifestGroupOptions} from './assets/manifestResourceTypes.js';\n";
    const m15Methods=['capturePreparedSharedFrame(ticket: BitmapBindingTicket, options: SharedFrameOptions2D): SharedRenderFrame2D',
      'createManifestGroup(scope: Scope, manifest: AdmittedResourceManifest, roots: readonly string[], bindings: readonly ManifestBinding[], options?: ManifestGroupOptions): ManifestAssetGroup'];
    for(const [file,declaration]of [['packages/engine/src/core/Engine.ts',false],['packages/engine/dist/core/Engine.d.ts',true]]) {
      const original=readFileSync(path.join(root,file),'utf8'),anchor=declaration?'export declare class Engine {':'export class Engine {';
      assert.equal(original.split(anchor).length,2,'one retained inert Engine class');
      const methods=m15Methods.map(method=>method+(declaration?';':" { throw new Error('Synthetic policy fixture only'); }")).join('\n');
      write(file,m15EngineImports+original.replace(anchor,anchor+'\n'+methods+'\n'));
    }
    append('packages/runtime/src/sharedFrameCapture.ts',"export function collectSharedFrameContent(stage: Stage): CapturedSharedContent2D { throw new Error('Synthetic policy fixture only'); }\n");
    // Named missing leaves are inert dependencies of these fixed generated
    // source shapes. They supply no copied product implementation or behavior.
    for(const file of [
      'packages/project/dist/api.js','packages/project/dist/diagnostics.js','packages/project/dist/limits.js','packages/project/dist/text-input.js',
      'packages/project/dist/live-input.js','packages/project/dist/paths.js',
      'packages/runtime/dist/AssetLease.js','packages/runtime/dist/atlasFrameLayout.js',
      'packages/engine/dist/core/closeHost.js','packages/engine/dist/assets/bitmapResourceSlot.js',
      'packages/engine/dist/internal/textFieldFactoryState.js','packages/engine/dist/sequence/sequencePlayback.js',
    ]) if(!existsSync(path.join(root,file)))write(file,'export {};\n');
    // Preserve named clauses and all existing mutant additions. Complete only
    // the fixed missing literal edges; this never consults the checker source.
    m15FixtureGraph['packages/engine/web/webgl2/WebGL2Host.ts'].push(['static','../shared/sharedHostDeferred.js']);
    m15FixtureGraph['packages/engine/dist/web/webgl2/WebGL2Host.js'].push(['static','../shared/sharedHostDeferred.js']);
    // The shared capture reads bitmap states and images through their own modules, so it no longer imports Bitmap back.
    const reviseFixtureEdges=(graph,file,add,remove=[])=>{
      const edges=[...graph[file]];
      for(const target of remove)edges.splice(edges.findIndex(edge=>edge[1]===target),1);
      graph[file]=[...edges,...add.map(target=>['static',target])];
    };
    const reviseCaptureEdges=graph=>{
      for(const file of ['packages/runtime/src/sharedFrameCapture.ts','packages/runtime/dist/sharedFrameCapture.js'])reviseFixtureEdges(graph,file,['./bitmapDisplayState.js','./bitmapImage.js'],['./Bitmap.js']);
    };
    for(const file of ['packages/runtime/src/Bitmap.ts','packages/runtime/dist/Bitmap.js'])reviseFixtureEdges(m15FixtureGraph,file,['./bitmapImage.js','./bitmapImage.js'],['./Texture.js']);
    reviseFixtureEdges(m15FixtureGraph,'packages/runtime/dist/Bitmap.d.ts',['./bitmapImage.js']);
    reviseCaptureEdges(m15FixtureGraph);
    // Shared colour and effects read the one written sRGB byte table from the contracts.
    const reviseColorEdges=graph=>{
      for(const file of ['packages/engine/rendering/sharedColor2D.ts','packages/engine/dist/rendering/sharedColor2D.js','packages/engine/rendering/sharedEffects2D.ts','packages/engine/dist/rendering/sharedEffects2D.js'])
        if(Object.hasOwn(graph,file))reviseFixtureEdges(graph,file,['@egret/contracts'],['./srgbBytes.js']);
    };
    reviseColorEdges(m15FixtureGraph);
    // Both shared Hosts keep their logical resource observations through one private module.
    const reviseHostEdges=graph=>{
      for(const [file,add,remove]of [
        ['packages/engine/web/webgl2/WebGL2Host.ts',['../shared/sharedResourceDiagnostics.js','../shared/sharedResourceDiagnostics.js'],['../../rendering/sharedColor2D.js']],
        ['packages/engine/web/webgpu/WebGPUHost.ts',['../shared/sharedResourceDiagnostics.js','../shared/sharedResourceDiagnostics.js'],['../../rendering/sharedColor2D.js','../shared/sharedRetentionLedger.js']],
        ['packages/engine/dist/web/webgl2/WebGL2Host.js',['../shared/sharedResourceDiagnostics.js'],[]],
        ['packages/engine/dist/web/webgpu/WebGPUHost.js',['../shared/sharedResourceDiagnostics.js'],[]],
        // Both Hosts read kept layers' placements from one module; WebGL2 through its layer state.
        ['packages/engine/web/webgpu/WebGPUHost.ts',['../shared/sharedLayers2D.js','../shared/sharedLayers2D.js'],[]],
        ['packages/engine/dist/web/webgpu/WebGPUHost.js',['../shared/sharedLayers2D.js'],[]],
        ['packages/engine/web/webgl2/webgl2LayerState.ts',['../shared/sharedLayers2D.js','../shared/sharedLayers2D.js','../shared/sharedLayers2D.js'],[]],
        ['packages/engine/dist/web/webgl2/webgl2LayerState.js',['../shared/sharedLayers2D.js','../shared/sharedLayers2D.js'],[]],
        ['packages/engine/dist/web/webgl2/webgl2LayerState.d.ts',['../shared/sharedLayers2D.js','../shared/sharedLayers2D.js'],[]],
        // Both Hosts keep the slots, pins and garbage of their kept layers in one ledger.
        ['packages/engine/web/webgpu/WebGPUHost.ts',['../shared/sharedLayerLedger2D.js','../shared/sharedLayerLedger2D.js'],[]],
        ['packages/engine/web/webgl2/WebGL2Host.ts',['../shared/sharedLayerLedger2D.js','../shared/sharedLayerLedger2D.js'],[]],
        ['packages/engine/dist/web/webgpu/WebGPUHost.js',['../shared/sharedLayerLedger2D.js'],[]],
        ['packages/engine/dist/web/webgl2/WebGL2Host.js',['../shared/sharedLayerLedger2D.js'],[]],
      ]){
        if(!Object.hasOwn(graph,file))continue;
        const edges=[...graph[file]];
        for(const target of remove){const index=edges.findIndex(edge=>edge[1]===target);if(index>=0)edges.splice(index,1);}
        graph[file]=[...edges,...add.map(target=>['static',target])];
      }
    };
    reviseHostEdges(m15FixtureGraph);
    Object.assign(m15FixtureGraph,{
      'packages/engine/web/shared/sharedResourceDiagnostics.ts':[['static','../../rendering/sharedColor2D.js'],['static','./sharedDeviceSession.js'],['static','./sharedRetentionLedger.js']],
      'packages/engine/dist/web/shared/sharedResourceDiagnostics.js':[],
      'packages/engine/dist/web/shared/sharedResourceDiagnostics.d.ts':[['static','../../rendering/sharedColor2D.js'],['static','./sharedDeviceSession.js'],['static','./sharedRetentionLedger.js']],
      'packages/engine/web/shared/sharedLayers2D.ts':[['static','@egret/contracts']],
      'packages/engine/dist/web/shared/sharedLayers2D.js':[],
      'packages/engine/dist/web/shared/sharedLayers2D.d.ts':[['static','@egret/contracts']],
      'packages/engine/web/shared/sharedLayerLedger2D.ts':[['static','./sharedHostDeferred.js']],
      'packages/engine/dist/web/shared/sharedLayerLedger2D.js':[['static','./sharedHostDeferred.js']],
      'packages/engine/dist/web/shared/sharedLayerLedger2D.d.ts':[['static','./sharedHostDeferred.js']],
    });
    // The tree records and engine affinity live in two leaf modules, so the visual and managed state read them without importing the tree operations or ownership back.
    for(const file of ['packages/runtime/src/ownership.ts','packages/runtime/dist/ownership.js'])reviseFixtureEdges(m15FixtureGraph,file,['./engineAffinity.js','./engineAffinity.js']);
    reviseFixtureEdges(m15FixtureGraph,'packages/runtime/dist/ownership.d.ts',['./engineAffinity.js']);
    const reviseVisualEdges=graph=>{
      for(const file of ['packages/runtime/src/displayVisualState.ts','packages/runtime/dist/displayVisualState.js'])reviseFixtureEdges(graph,file,['./displayNodeState.js','./engineAffinity.js'],['./displayTreeState.js','./ownership.js']);
    };
    m15FixtureGraph['packages/runtime/src/bitmapImage.ts']=[['static','./AssetLease.js'],['static','./AssetLease.js'],['static','./EgretError.js'],['static','./Texture.js'],['static','./Texture.js'],['static','@egret/contracts']];
    m15FixtureGraph['packages/runtime/dist/bitmapImage.js']=[['static','./AssetLease.js'],['static','./EgretError.js'],['static','./Texture.js']];
    m15FixtureGraph['packages/runtime/dist/bitmapImage.d.ts']=[['static','./AssetLease.js'],['static','./Texture.js'],['static','@egret/contracts']];
    for(const [file,edges]of Object.entries(m15FixtureGraph)) {
      const original=existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'';
      const present=[...original.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)].map(match=>match[1]);
      const needed=[...edges];
      for(const target of present) {const index=needed.findIndex(edge=>edge[1]===target);if(index>=0)needed.splice(index,1);}
      const imports=needed.map(([kind,target],index)=>kind==='dynamic'?`const m15Dynamic${index}=()=>import(${JSON.stringify(target)});`:`import ${JSON.stringify(target)};`).join('\n');
      write(file,original+'\n'+imports+'\n');
    }

    // M3.1 fixed independent inert UI surfaces and literal scaffold. No product execution.
    const m31FixtureGraph = {
      "packages/engine/src/core/Engine.ts": [["static","../assets/assetGroup.js"],["static","../assets/assetGroup.js"],["static","../assets/assetGroupTypes.js"],["static","../assets/bitmapBindingTicket.js"],["static","../assets/bitmapBindingTicket.js"],["static","../assets/bitmapResourceSlot.js"],["static","../assets/bitmapResourceSlot.js"],["static","./closeHost.js"],["static","../time/gameClock.js"],["static","../time/gameClock.js"],["static","../time/gameClockTypes.js"],["static","../internal/textFieldFactoryState.js"],["static","../internal/texturedFrameState.js"],["static","../internal/uiFactoryState.js"],["static","../internal/uiFactoryState.js"],["static","../assets/manifestAssetGroup.js"],["static","../assets/manifestAssetGroup.js"],["static","../assets/manifestResourceTypes.js"],["static","../input/mouseInput.js"],["static","../input/mouseInput.js"],["static","../sequence/sequencePlayback.js"],["static","../sequence/sequencePlayback.js"],["static","../sequence/sequencePlaybackTypes.js"],["static","../time/tween.js"],["static","../time/tween.js"],["static","../time/tweenTypes.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/dist/core/Engine.js": [["static","../assets/assetGroup.js"],["static","../assets/bitmapBindingTicket.js"],["static","../assets/bitmapResourceSlot.js"],["static","./closeHost.js"],["static","../time/gameClock.js"],["static","../internal/textFieldFactoryState.js"],["static","../internal/texturedFrameState.js"],["static","../internal/uiFactoryState.js"],["static","../assets/manifestAssetGroup.js"],["static","../input/mouseInput.js"],["static","../sequence/sequencePlayback.js"],["static","../time/tween.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/dist/core/Engine.d.ts": [["static","../assets/assetGroupTypes.js"],["static","../assets/bitmapBindingTicket.js"],["static","../assets/bitmapResourceSlot.js"],["static","../time/gameClock.js"],["static","../time/gameClockTypes.js"],["static","../assets/manifestResourceTypes.js"],["static","../sequence/sequencePlaybackTypes.js"],["static","../time/tweenTypes.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/runtime/src/DisplayObject.ts": [["static","./displayBounds.js"],["static","./displayBounds.js"],["static","./displayCoordinates.js"],["static","./displayCoordinates.js"],["static","./displayHitState.js"],["static","./DisplayObjectContainer.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./EventDispatcher.js"],["static","./ownership.js"],["static","./ui/managedState.js"],["static","@egret/contracts"],["static","@egret/contracts"]],
      "packages/runtime/dist/DisplayObject.js": [["static","./displayBounds.js"],["static","./displayCoordinates.js"],["static","./displayHitState.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./EventDispatcher.js"],["static","./ownership.js"],["static","./ui/managedState.js"],["static","@egret/contracts"]],
      "packages/runtime/dist/DisplayObject.d.ts": [["static","./displayBounds.js"],["static","./displayCoordinates.js"],["static","./DisplayObjectContainer.js"],["static","./EventDispatcher.js"],["static","./ownership.js"],["static","@egret/contracts"]],
      "packages/runtime/src/DisplayObjectContainer.ts": [["static","./displayHitState.js"],["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"]],
      "packages/runtime/dist/DisplayObjectContainer.js": [["static","./displayHitState.js"],["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"]],
      "packages/runtime/dist/DisplayObjectContainer.d.ts": [["static","./DisplayObject.js"],["static","./ownership.js"]],
      "packages/runtime/src/Scope.ts": [["static","./CancellationController.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ownership.js"],["static","./ui/managedState.js"],["static","@egret/contracts"]],
      "packages/runtime/dist/Scope.js": [["static","./CancellationController.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"]],
      "packages/runtime/dist/Scope.d.ts": [["static","./ownership.js"],["static","@egret/contracts"]],
      "packages/runtime/src/displayHitState.ts": [["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"],["static","@egret/contracts"]],
      "packages/runtime/dist/displayHitState.js": [["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"]],
      "packages/runtime/dist/displayHitState.d.ts": [["static","./DisplayObject.js"],["static","@egret/contracts"]],
      "packages/runtime/src/displayTreeState.ts": [["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./Stage.js"]],
      "packages/runtime/dist/displayTreeState.js": [["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./ownership.js"]],
      "packages/runtime/dist/displayTreeState.d.ts": [["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./Stage.js"]],
      "packages/runtime/src/displayVisualState.ts": [["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./graphicsShape.js"],["static","./ownership.js"],["static","./renderEffect.js"],["static","./ui/managedState.js"],["static","@egret/contracts"]],
      "packages/runtime/dist/displayVisualState.js": [["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"]],
      "packages/runtime/dist/displayVisualState.d.ts": [["static","./DisplayObject.js"],["static","./graphicsShape.js"],["static","./renderEffect.js"],["static","@egret/contracts"]],
      "packages/engine/src/input/pointerInput.ts": [["static","../internal/uiControlReportState.js"],["static","../internal/mouseInputFactoryState.js"],["static","../internal/uiFactoryState.js"],["static","./mouseInput.js"],["static","./pointerInputTypes.js"],["static","./pointerInputTypes.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime/input"],["static","@egret/runtime/input"]],
      "packages/engine/dist/input/pointerInput.js": [["static","../internal/uiControlReportState.js"],["static","../internal/mouseInputFactoryState.js"],["static","../internal/uiFactoryState.js"],["static","@egret/runtime"],["static","@egret/runtime/input"]],
      "packages/engine/dist/input/pointerInput.d.ts": [["static","../internal/uiControlReportState.js"],["static","./pointerInputTypes.js"],["static","./pointerInputTypes.js"]],
      "packages/engine/src/internal/uiFactoryState.ts": [["static","../input/keyboardInputTypes.js"],["static","../input/pointerInputTypes.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],
      "packages/engine/dist/internal/uiFactoryState.js": [["static","@egret/runtime"]],
      "packages/engine/dist/internal/uiFactoryState.d.ts": [["static","../input/keyboardInputTypes.js"],["static","../input/pointerInputTypes.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],
      "packages/runtime/src/ui/index.ts": [["static","./displayCommit.js"],["static","./displayCommit.js"],["static","./heightIndex.js"],["static","./layout.js"],["static","./types.js"]],
      "packages/runtime/dist/ui/index.js": [["static","./displayCommit.js"],["static","./heightIndex.js"],["static","./layout.js"]],
      "packages/runtime/dist/ui/index.d.ts": [["static","./displayCommit.js"],["static","./displayCommit.js"],["static","./heightIndex.js"],["static","./layout.js"],["static","./types.js"]],
      "packages/runtime/src/ui/managedState.ts": [["static","../DisplayObject.js"],["static","../displayTreeState.js"],["static","../EgretError.js"]],
      "packages/runtime/dist/ui/managedState.js": [["static","../displayTreeState.js"],["static","../EgretError.js"]],
      "packages/runtime/dist/ui/managedState.d.ts": [["static","../DisplayObject.js"]],
      "packages/runtime/src/ui/displayCommit.ts": [["static","../displayHitState.js"],["static","../DisplayObject.js"],["static","../DisplayObjectContainer.js"],["static","../displayTreeState.js"],["static","../displayTreeState.js"],["static","../displayVisualState.js"],["static","../EgretError.js"],["static","../ownership.js"],["static","../Scope.js"],["static","../Stage.js"],["static","./managedState.js"],["static","@egret/contracts"]],
      "packages/runtime/dist/ui/displayCommit.js": [["static","../displayHitState.js"],["static","../DisplayObjectContainer.js"],["static","../displayTreeState.js"],["static","../displayVisualState.js"],["static","../EgretError.js"],["static","../ownership.js"],["static","../Scope.js"],["static","./managedState.js"]],
      "packages/runtime/dist/ui/displayCommit.d.ts": [["static","../DisplayObject.js"],["static","../DisplayObjectContainer.js"],["static","../Scope.js"],["static","../Stage.js"],["static","@egret/contracts"]],
      "packages/runtime/src/ui/layout.ts": [["static","../EgretError.js"],["static","./types.js"]],
      "packages/runtime/dist/ui/layout.js": [["static","../EgretError.js"]],
      "packages/runtime/dist/ui/layout.d.ts": [["static","./types.js"]],
      "packages/runtime/src/ui/heightIndex.ts": [["static","../EgretError.js"],["static","./types.js"]],
      "packages/runtime/dist/ui/heightIndex.js": [["static","../EgretError.js"]],
      "packages/runtime/dist/ui/heightIndex.d.ts": [["static","./types.js"]],
      "packages/runtime/src/ui/types.ts": [],
      "packages/runtime/dist/ui/types.js": [],
      "packages/runtime/dist/ui/types.d.ts": [],
      "packages/engine/src/ui/index.ts": [["static","./types.js"],["static","./uiRoot.js"]],
      "packages/engine/dist/ui/index.js": [["static","./uiRoot.js"]],
      "packages/engine/dist/ui/index.d.ts": [["static","./types.js"],["static","./uiRoot.js"]],
      "packages/engine/src/ui/types.ts": [["static","../core/Engine.js"],["static","../input/keyboardInputTypes.js"],["static","../input/pointerInputTypes.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],
      "packages/engine/dist/ui/types.js": [],
      "packages/engine/dist/ui/types.d.ts": [["static","../core/Engine.js"],["static","../input/keyboardInputTypes.js"],["static","../input/pointerInputTypes.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],
      "packages/engine/src/ui/uiRoot.ts": [["static","../internal/uiFactoryState.js"],["static","../input/keyboardInputTypes.js"],["static","../input/pointerInputTypes.js"],["static","./keyboardFocus.js"],["static","./keyboardFocus.js"],["static","./leafContent.js"],["static","./leafContent.js"],["static","./types.js"],["static","./virtualList.js"],["static","./virtualList.js"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime/ui"],["static","@egret/runtime/ui"]],
      "packages/engine/dist/ui/uiRoot.js": [["static","../internal/uiFactoryState.js"],["static","./keyboardFocus.js"],["static","./leafContent.js"],["static","./virtualList.js"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],
      "packages/engine/dist/ui/uiRoot.d.ts": [["static","./types.js"]],
      "packages/engine/src/ui/virtualList.ts": [["static","./types.js"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],
      "packages/engine/dist/ui/virtualList.js": [["static","@egret/runtime"]],
      "packages/engine/dist/ui/virtualList.d.ts": [["static","./types.js"],["static","@egret/runtime/ui"]],
      "packages/engine/src/ui/keyboardFocus.ts": [["static","../input/keyboardInputTypes.js"],["static","@egret/runtime"],["static","@egret/runtime"]],
      "packages/engine/dist/ui/keyboardFocus.js": [["static","@egret/runtime"]],
      "packages/engine/dist/ui/keyboardFocus.d.ts": [["static","../input/keyboardInputTypes.js"],["static","@egret/runtime"]],
    };
    const m31UiSeeds = {
  // Preserve the exact erased height-view port without evaluating layout logic.
  "packages/engine/src/ui/virtualList.ts": "import type { UiHeightView } from '@egret/runtime/ui';\n",
  "packages/engine/dist/ui/virtualList.d.ts": "import type { UiHeightView } from '@egret/runtime/ui';\n",
  "packages/engine/src/ui/index.ts": "// SPDX-License-Identifier: Apache-2.0\nexport { createUiRoot } from './uiRoot.js';\nexport type { LayoutNode, UiInvalidationKind, UiLimits, VirtualRecord, VirtualDataSource, RowBindContext, RowBinding, RowUnbindInfo, RowRetention, UiRowPointerNotification, UiRootOptions, UiPreparation, UiCommitResult, UiRowSnapshot, UiCounters, VirtualListSnapshot, UiSnapshot, VirtualListHandle, UiRoot } from './types.js';\n",
  "packages/engine/dist/ui/index.d.ts": "// SPDX-License-Identifier: Apache-2.0\nexport { createUiRoot } from './uiRoot.js';\nexport type { LayoutNode, UiInvalidationKind, UiLimits, VirtualRecord, VirtualDataSource, RowBindContext, RowBinding, RowUnbindInfo, RowRetention, UiRowPointerNotification, UiRootOptions, UiPreparation, UiCommitResult, UiRowSnapshot, UiCounters, VirtualListSnapshot, UiSnapshot, VirtualListHandle, UiRoot } from './types.js';\n",
  "packages/engine/dist/ui/index.js": "export {createUiRoot} from './uiRoot.js';\n",
  "packages/engine/dist/ui/uiRoot.js": "export function createUiRoot() {}\nimport {captureUiLayout,planUiLayout,UiHeightIndex,createUiDisplayOperations} from \"@egret/runtime/ui\";\n",
  "packages/engine/dist/internal/uiFactoryState.js": "export function requireUiEngine() {}\n",
  "packages/runtime/dist/ui/index.js": "export {createUiDisplayOperations} from './displayCommit.js';\nexport {captureUiLayout,planUiLayout} from './layout.js';\nexport {UiHeightIndex} from './heightIndex.js';\n",
  "packages/runtime/dist/ui/displayCommit.js": "export function createUiDisplayOperations() {}\n",
  "packages/runtime/dist/ui/layout.js": "export function captureUiLayout() {}\nexport function planUiLayout() {}\n",
  "packages/runtime/dist/ui/heightIndex.js": "export class UiHeightIndex {}\n",
  "packages/engine/src/internal/uiFactoryState.ts": "import type {createUiDisplayOperations,UiDisplayOperations} from \"@egret/runtime/ui\";\n",
  "packages/engine/dist/internal/uiFactoryState.d.ts": "import type {createUiDisplayOperations,UiDisplayOperations} from \"@egret/runtime/ui\";\n",
  "packages/engine/src/ui/types.ts": "import type {UiLayoutNode,UiDirtyKind,UiLayoutBox} from \"@egret/runtime/ui\";\n",
  "packages/engine/dist/ui/types.d.ts": "import type {UiLayoutNode,UiDirtyKind,UiLayoutBox} from \"@egret/runtime/ui\";\n",
  "packages/engine/src/ui/uiRoot.ts": "import {captureUiLayout,planUiLayout,UiHeightIndex,createUiDisplayOperations} from \"@egret/runtime/ui\";\nimport type {UiLayoutTree,UiLayoutNode,UiLayoutPlan,UiLayoutBox,UiDisplayUpdate} from \"@egret/runtime/ui\";\n"
};
    for(const [file,body]of Object.entries(m31UiSeeds))write(file,body);
    for(const file of ['packages/runtime/dist/displayBounds.js','packages/runtime/dist/displayCoordinates.js',
      'packages/runtime/dist/EgretError.js','packages/runtime/dist/CancellationController.js'])
      if(!existsSync(path.join(root,file)))write(file,'export {};\n');
    write('node_modules/@egret/engine/ui.js',"export * from '../../../packages/engine/dist/ui/index.js';\n");
    write('node_modules/@egret/runtime/ui.js',"export * from '../../../packages/runtime/dist/ui/index.js';\n");
    // The optional UI entry now publishes the control module; the fixture keeps its exact bytes.
    // The private status association has no synthetic input route; copy the exact source and emissions too.
    for(const file of ['packages/engine/src/internal/uiControlReportState.ts','packages/engine/dist/internal/uiControlReportState.js','packages/engine/dist/internal/uiControlReportState.d.ts',
      'packages/engine/src/ui/controls.ts','packages/engine/dist/ui/controls.js','packages/engine/dist/ui/controls.d.ts',
      'packages/engine/src/ui/contactClaims.ts','packages/engine/dist/ui/contactClaims.js','packages/engine/dist/ui/contactClaims.d.ts',
      'packages/engine/src/ui/scrollMomentum.ts','packages/engine/dist/ui/scrollMomentum.js','packages/engine/dist/ui/scrollMomentum.d.ts',
      'packages/engine/src/ui/stateControls.ts','packages/engine/dist/ui/stateControls.js','packages/engine/dist/ui/stateControls.d.ts',
      'packages/engine/src/ui/scrollControl.ts','packages/engine/dist/ui/scrollControl.js','packages/engine/dist/ui/scrollControl.d.ts',
      'packages/engine/src/ui/textFieldControl.ts','packages/engine/dist/ui/textFieldControl.js','packages/engine/dist/ui/textFieldControl.d.ts',
      'packages/engine/src/ui/controlKeys.ts','packages/engine/dist/ui/controlKeys.js','packages/engine/dist/ui/controlKeys.d.ts',
      'packages/engine/src/ui/rangeControl.ts','packages/engine/dist/ui/rangeControl.js','packages/engine/dist/ui/rangeControl.d.ts',
      'packages/engine/src/ui/screenStack.ts','packages/engine/dist/ui/screenStack.d.ts'])
      write(file, readFileSync(path.join(repository,file)));
    // The screen stack's module keeps its one literal edge; the fixture's runtime has no cancellation to run it with.
    write('packages/engine/dist/ui/screenStack.js',"import { EgretError } from '@egret/runtime';\nexport function createUiScreenStack() { void EgretError; }\n");
    // This policy fixture executes no game view: keep the single grouped value inert, while the real compiled runtime identity is tested in ui-view.test.mjs.
    for(const file of ['packages/engine/src/ui/gameViewRuntime.ts','packages/engine/dist/ui/gameViewRuntime.d.ts'])write(file,readFileSync(path.join(repository,file)));
    write('packages/engine/dist/ui/gameViewRuntime.js','export const gameViewRuntime = Object.freeze({});\n');
    // Pointer and hover input share their target admission and operation wrapper through one private module, which imports only the runtime.
    for(const file of ['packages/engine/src/input/pointerInput.ts','packages/engine/dist/input/pointerInput.js'])m31FixtureGraph[file]=[...m31FixtureGraph[file],["static","./internal/routedInput.js"]];
    for(const file of ['packages/engine/src/internal/routedInput.ts','packages/engine/dist/internal/routedInput.js','packages/engine/dist/internal/routedInput.d.ts'])m31FixtureGraph[file]=[["static","@egret/runtime"]];
    for(const file of ['packages/runtime/src/displayTreeState.ts','packages/runtime/dist/displayTreeState.js'])reviseFixtureEdges(m31FixtureGraph,file,['./displayNodeState.js','./displayNodeState.js','./engineAffinity.js'],['./ownership.js']);
    reviseFixtureEdges(m31FixtureGraph,'packages/runtime/src/displayTreeState.ts',[],['./Stage.js']);
    reviseFixtureEdges(m31FixtureGraph,'packages/runtime/dist/displayTreeState.d.ts',['./displayNodeState.js'],['./Stage.js']);
    reviseVisualEdges(m31FixtureGraph);
    for(const file of ['packages/runtime/src/ui/managedState.ts','packages/runtime/dist/ui/managedState.js'])reviseFixtureEdges(m31FixtureGraph,file,['../displayNodeState.js'],['../displayTreeState.js']);
    Object.assign(m31FixtureGraph,{
      'packages/runtime/src/displayNodeState.ts':[['static','./DisplayObject.js'],['static','./DisplayObjectContainer.js'],['static','./EgretError.js'],['static','./Stage.js']],
      'packages/runtime/dist/displayNodeState.js':[['static','./EgretError.js']],
      'packages/runtime/dist/displayNodeState.d.ts':[['static','./DisplayObject.js'],['static','./DisplayObjectContainer.js'],['static','./Stage.js']],
      'packages/runtime/src/engineAffinity.ts':[['static','./ownership.js']],
      'packages/runtime/dist/engineAffinity.js':[],
      'packages/runtime/dist/engineAffinity.d.ts':[['static','./ownership.js']],
    });
    for(const [file,edges]of Object.entries(m31FixtureGraph)){
      const original=existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'';
      const present=[...original.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)].map(match=>match[1]);
      const needed=[...edges];
      for(const target of present){const index=needed.findIndex(edge=>edge[1]===target);if(index>=0)needed.splice(index,1);}
      write(file,original+'\n'+needed.map(([,target])=>'import '+(file.endsWith('.ts')?'type {UiFixtureType} from ':'')+JSON.stringify(target)+';').join('\n')+'\n');
    }
    // Synthetic exact sequence facades and literal edges establish policy only.
    const m22FixtureGraph = {
  "packages/engine/src/core/Engine.ts": [
    [
      "static",
      "../assets/assetGroup.js"
    ],
    [
      "static",
      "../assets/assetGroup.js"
    ],
    [
      "static",
      "../assets/assetGroupTypes.js"
    ],
    [
      "static",
      "../assets/bitmapBindingTicket.js"
    ],
    [
      "static",
      "../assets/bitmapBindingTicket.js"
    ],
    [
      "static",
      "../assets/bitmapResourceSlot.js"
    ],
    [
      "static",
      "../assets/bitmapResourceSlot.js"
    ],
    [
      "static",
      "./closeHost.js"
    ],
    [
      "static",
      "../time/gameClock.js"
    ],
    [
      "static",
      "../time/gameClock.js"
    ],
    [
      "static",
      "../time/gameClockTypes.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "../internal/textFieldFactoryState.js"
    ],
    [
      "static",
      "../internal/texturedFrameState.js"
    ],
    [
      "static",
      "../internal/uiFactoryState.js"
    ],
    [
      "static",
      "../internal/uiFactoryState.js"
    ],
    [
      "static",
      "../assets/manifestAssetGroup.js"
    ],
    [
      "static",
      "../assets/manifestAssetGroup.js"
    ],
    [
      "static",
      "../assets/manifestResourceTypes.js"
    ],
    [
      "static",
      "../input/mouseInput.js"
    ],
    [
      "static",
      "../input/mouseInput.js"
    ],
    [
      "static",
      "../sequence/sequencePlayback.js"
    ],
    [
      "static",
      "../sequence/sequencePlayback.js"
    ],
    [
      "static",
      "../sequence/sequencePlaybackTypes.js"
    ],
    [
      "static",
      "../sequence/sequenceTargetClaims.js"
    ],
    [
      "static",
      "../time/tween.js"
    ],
    [
      "static",
      "../time/tween.js"
    ],
    [
      "static",
      "../time/tweenTypes.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/core/Engine.js": [
    [
      "static",
      "../assets/assetGroup.js"
    ],
    [
      "static",
      "../assets/bitmapBindingTicket.js"
    ],
    [
      "static",
      "../assets/bitmapResourceSlot.js"
    ],
    [
      "static",
      "./closeHost.js"
    ],
    [
      "static",
      "../time/gameClock.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "../internal/textFieldFactoryState.js"
    ],
    [
      "static",
      "../internal/texturedFrameState.js"
    ],
    [
      "static",
      "../internal/uiFactoryState.js"
    ],
    [
      "static",
      "../assets/manifestAssetGroup.js"
    ],
    [
      "static",
      "../input/mouseInput.js"
    ],
    [
      "static",
      "../sequence/sequencePlayback.js"
    ],
    [
      "static",
      "../sequence/sequenceTargetClaims.js"
    ],
    [
      "static",
      "../time/tween.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/core/Engine.d.ts": [
    [
      "static",
      "../assets/assetGroupTypes.js"
    ],
    [
      "static",
      "../assets/bitmapBindingTicket.js"
    ],
    [
      "static",
      "../assets/bitmapResourceSlot.js"
    ],
    [
      "static",
      "../time/gameClock.js"
    ],
    [
      "static",
      "../time/gameClockTypes.js"
    ],
    [
      "static",
      "../assets/manifestResourceTypes.js"
    ],
    [
      "static",
      "../sequence/sequencePlaybackTypes.js"
    ],
    [
      "static",
      "../time/tweenTypes.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/sequence/sequencePlayback.ts": [
    [
      "static",
      "../time/gameClockTypes.js"
    ],
    [
      "static",
      "./sequencePlaybackTypes.js"
    ],
    [
      "static",
      "./sequenceTargetClaims.js"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/sequence/sequencePlayback.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/sequence/sequencePlayback.d.ts": [
    [
      "static",
      "../time/gameClockTypes.js"
    ],
    [
      "static",
      "./sequencePlaybackTypes.js"
    ],
    [
      "static",
      "./sequenceTargetClaims.js"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/sequence/sequenceTargetClaims.ts": [
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/sequence/sequenceTargetClaims.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/sequence/sequenceTargetClaims.d.ts": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/internal/sequenceControllerFactoryState.ts": [
    [
      "static",
      "../time/gameClockTypes.js"
    ],
    [
      "static",
      "../sequence/sequenceTargetClaims.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/internal/sequenceControllerFactoryState.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/internal/sequenceControllerFactoryState.d.ts": [
    [
      "static",
      "../time/gameClockTypes.js"
    ],
    [
      "static",
      "../sequence/sequenceTargetClaims.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ]
};
    for(const [file,edges]of Object.entries(m22FixtureGraph)){
      const existing=existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'';
      const present=[...existing.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)].map(match=>match[1]);
      const needed=[...edges];for(const target of present){const index=needed.findIndex(edge=>edge[1]===target);if(index>=0)needed.splice(index,1);}
      write(file,existing+'\n'+needed.map(([,target])=>'import '+(file.endsWith('.ts')?'type {SequenceFixtureType} from ':'')+JSON.stringify(target)+';').join('\n')+'\n');
    }
    // Current content closure is copied only for policy/resolution inspection.
    // The fixture remains inert: no loader, parser, assets or native work is run.
    for (const file of [
      'packages/engine/src/content/contentTypes.ts','packages/engine/dist/content/contentTypes.js','packages/engine/dist/content/contentTypes.d.ts',
      'packages/engine/src/content/contentArtifacts.ts','packages/engine/dist/content/contentArtifacts.js','packages/engine/dist/content/contentArtifacts.d.ts',
      'packages/engine/src/content/contentAtlasPages.ts','packages/engine/dist/content/contentAtlasPages.js','packages/engine/dist/content/contentAtlasPages.d.ts',
      'packages/engine/src/content/contentLoader.ts','packages/engine/dist/content/contentLoader.js','packages/engine/dist/content/contentLoader.d.ts',
      'packages/engine/src/internal/contentFactoryState.ts','packages/engine/dist/internal/contentFactoryState.js','packages/engine/dist/internal/contentFactoryState.d.ts',
      'packages/engine/src/resources.ts','packages/engine/dist/resources.js','packages/engine/dist/resources.d.ts',
      'packages/engine/web/resources.ts','packages/engine/dist/web/resources.js','packages/engine/dist/web/resources.d.ts',
    ]) write(file,readFileSync(path.join(repository,file)));
    // Keep the executable facade inert while preserving every admitted edge and
    // the exact resource clause. Genuine loader/Scope behavior is tested apart.
    write('packages/engine/dist/content/contentLoader.js',"import {isAdmittedResourceManifest} from '@egret/contracts/resources';\nimport '@egret/runtime';\nimport {createManifestAssetBinding} from '../assets/manifestResourceState.js';\nimport {requireContentEngine} from '../internal/contentFactoryState.js';\nimport {contentFault,parseAtlasArtifact,parseSequenceArtifact} from './contentArtifacts.js';\nimport {parseAtlasPagesArtifact} from './contentAtlasPages.js';\nexport function createContentLoader() {}\n");
    for (const file of ['packages/engine/src/core/Engine.ts','packages/engine/dist/core/Engine.js'])
      append(file,"import {registerContentEngine} from '../internal/contentFactoryState.js';\n");
    // M3.2 source/declaration inspection with inert executable edges. These
    // fixtures establish retained policy resolution only, never paragraph/UI behavior.
    // M3.4 extends the same finite inert fixture, never executes a theme or UI owner.
    const m32PolicyOwners = [
  "packages/engine/src/ui/theme.ts",
  "packages/engine/dist/ui/theme.js",
  "packages/engine/dist/ui/theme.d.ts",
  "packages/engine/src/ui/types.ts",
  "packages/engine/dist/ui/types.js",
  "packages/engine/dist/ui/types.d.ts",
  "packages/engine/dist/ui/index.js",
  "packages/engine/web/paragraph/canvasKitParagraphGeometry.ts",
  "packages/engine/dist/web/paragraph/canvasKitParagraphGeometry.js",
  "packages/engine/dist/web/paragraph/canvasKitParagraphGeometry.d.ts",
  "packages/runtime/src/paragraph/geometry.ts",
  "packages/runtime/dist/paragraph/geometry.js",
  "packages/runtime/dist/paragraph/geometry.d.ts",
  "packages/engine/dist/paragraph.d.ts",
  "packages/engine/dist/paragraph.js",
  "packages/engine/dist/ui/leafContent.d.ts",
  "packages/engine/dist/ui/leafContent.js",
  "packages/engine/dist/ui/uiRoot.d.ts",
  "packages/engine/dist/ui/uiRoot.js",
  "packages/engine/dist/web/paragraph/CanvasKitParagraphProvider.d.ts",
  "packages/engine/dist/web/paragraph/CanvasKitParagraphProvider.js",
  "packages/engine/dist/web/paragraph.d.ts",
  "packages/engine/dist/web/paragraph.js",
  "packages/engine/src/paragraph.ts",
  "packages/engine/src/ui/leafContent.ts",
  "packages/engine/src/ui/uiRoot.ts",
  "packages/engine/web/paragraph/CanvasKitParagraphProvider.ts",
  "packages/engine/web/paragraph.ts",
  "packages/runtime/dist/paragraph/Paragraph.d.ts",
  "packages/runtime/dist/paragraph/Paragraph.js",
  "packages/runtime/dist/paragraph/ParagraphCache.d.ts",
  "packages/runtime/dist/paragraph/ParagraphCache.js",
  "packages/runtime/dist/paragraph/index.d.ts",
  "packages/runtime/dist/paragraph/index.js",
  "packages/runtime/dist/paragraph/request.d.ts",
  "packages/runtime/dist/paragraph/request.js",
  "packages/runtime/dist/paragraph/types.d.ts",
  "packages/runtime/dist/paragraph/types.js",
  "packages/runtime/src/paragraph/Paragraph.ts",
  "packages/runtime/src/paragraph/ParagraphCache.ts",
  "packages/runtime/src/paragraph/index.ts",
  "packages/runtime/src/paragraph/request.ts",
  "packages/runtime/src/paragraph/types.ts",
  "packages/engine/src/content/fontContentLoader.ts",
  "packages/engine/dist/content/fontContentLoader.js",
  "packages/engine/dist/content/fontContentLoader.d.ts",
  "packages/engine/web/resources/ManifestFontContentLoader.ts",
  "packages/engine/dist/web/resources/ManifestFontContentLoader.js",
  "packages/engine/dist/web/resources/ManifestFontContentLoader.d.ts",
  "packages/engine/web/paragraph/CanvasKitFontSetProvider.ts",
  "packages/engine/dist/web/paragraph/CanvasKitFontSetProvider.js",
  "packages/engine/dist/web/paragraph/CanvasKitFontSetProvider.d.ts",
  "packages/engine/web/paragraph/CanvasParagraphProvider.ts",
  "packages/engine/dist/web/paragraph/CanvasParagraphProvider.js",
  "packages/engine/dist/web/paragraph/CanvasParagraphProvider.d.ts",
  "packages/engine/web/paragraph/ParagraphProviderChoice.ts",
  "packages/engine/dist/web/paragraph/ParagraphProviderChoice.js",
  "packages/engine/dist/web/paragraph/ParagraphProviderChoice.d.ts",
  "packages/engine/src/content/fontContentTypes.ts",
  "packages/engine/dist/content/fontContentTypes.js",
  "packages/engine/dist/content/fontContentTypes.d.ts",
  "packages/contracts/src/resources/index.ts",
  "packages/contracts/dist/resources/index.js",
  "packages/contracts/dist/resources/index.d.ts",
  "packages/contracts/src/resources/fontArtifact.ts",
  "packages/contracts/dist/resources/fontArtifact.js",
  "packages/contracts/dist/resources/fontArtifact.d.ts"
];
    for (const file of m32PolicyOwners) {
      const original=readFileSync(path.join(repository,file),'utf8');
      if (!file.endsWith('.js')) { write(file,original); continue; }
      const clean=original.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
      const clauses=[...clean.matchAll(/\b(import|export)\s*(?:\{[^}]+\}\s*from\s*|\*\s*from\s*)?['"]([^'"]+)['"]\s*;?/g)];
      const ports=clauses.map(match=>match[1]==='export'||['@egret/runtime/ui','@egret/contracts/resources','@egret/engine/resources'].includes(match[2])?match[0]:'import '+JSON.stringify(match[2])+';');
      const functions=[...clean.matchAll(/\bexport\s+(?:async\s+)?function\s+(\w+)/g)].map(match=>'export function '+match[1]+"() { throw new Error('Synthetic policy fixture only'); }");
      write(file,ports.join('\n')+'\n'+functions.join('\n')+'\n');
    }
    for(const file of ['packages/engine/src/ui/index.ts','packages/engine/dist/ui/index.d.ts'])
      write(file,readFileSync(path.join(repository,file)));
    write('node_modules/@egret/runtime/paragraph.js',"export * from '../../../packages/runtime/dist/paragraph/index.js';\n");
    write('node_modules/@egret/engine/paragraph.js',"export * from '../../../packages/engine/dist/paragraph.js';\n");
    write('node_modules/@egret/engine/web-paragraph.js',"export * from '../../../packages/engine/dist/web/paragraph.js';\n");
    // M3.3 policy fixtures remain inert while retaining the exact optional graph.
    const keyboardGraphFiles=[
      'src/input/keyboardInput.ts','src/input/keyboardInputTypes.ts','src/input.ts',
      'web/input/BrowserKeyboardInput.ts','web/keyboard.ts','src/internal/mouseInputFactoryState.ts',
      'dist/input/keyboardInput.js','dist/input/keyboardInput.d.ts','dist/input/keyboardInputTypes.js','dist/input/keyboardInputTypes.d.ts',
      'dist/input.js','dist/input.d.ts','dist/web/input/BrowserKeyboardInput.js','dist/web/input/BrowserKeyboardInput.d.ts','dist/web/keyboard.js','dist/web/keyboard.d.ts',
    ];
    // Text input: the same inert copies of its modules and of the WeChat keyboard input, so that their exact graph is checked.
    const textInputGraphFiles=['web/text/BrowserTextInput.ts','web/textInput.ts','dist/web/text/BrowserTextInput.js','dist/web/text/BrowserTextInput.d.ts','dist/web/textInput.js','dist/web/textInput.d.ts','web/text/WechatKeyboardTextInput.ts','web/wechatTextInput.ts','dist/web/text/WechatKeyboardTextInput.js','dist/web/text/WechatKeyboardTextInput.d.ts','dist/web/wechatTextInput.js','dist/web/wechatTextInput.d.ts'];
    // Hover and wheel: inert copies of its five modules and their build output, for the same reason.
    const hoverGraphFiles=['src/hover.ts','src/input/hoverInput.ts','src/input/hoverInputTypes.ts','web/hover.ts','web/input/BrowserHoverInput.ts',
      'dist/hover.js','dist/hover.d.ts','dist/input/hoverInput.js','dist/input/hoverInput.d.ts','dist/input/hoverInputTypes.js','dist/input/hoverInputTypes.d.ts',
      'dist/web/hover.js','dist/web/hover.d.ts','dist/web/input/BrowserHoverInput.js','dist/web/input/BrowserHoverInput.d.ts'];
    // Semantics: inert copies of its five modules and their build output, for the same reason.
    const semanticGraphFiles=['src/semantics.ts','src/semantics/semanticTree.ts','src/semantics/semanticList.ts','src/semantics/semanticTypes.ts','web/semantics.ts','web/platform/BrowserSemantics.ts',
      'dist/semantics.js','dist/semantics.d.ts','dist/semantics/semanticTree.js','dist/semantics/semanticTree.d.ts','dist/semantics/semanticList.js','dist/semantics/semanticList.d.ts','dist/semantics/semanticTypes.js','dist/semantics/semanticTypes.d.ts',
      'dist/web/semantics.js','dist/web/semantics.d.ts','dist/web/platform/BrowserSemantics.js','dist/web/platform/BrowserSemantics.d.ts','web/screen/screenControlReportState.ts','dist/web/screen/screenControlReportState.js','dist/web/screen/screenControlReportState.d.ts'];
    // Sound: inert copies of its five modules and their build output, for the same reason.
    const audioGraphFiles=['src/audio.ts','src/audio/audioMixer.ts','src/audio/audioTypes.ts','web/audio.ts','web/platform/BrowserAudio.ts',
      'dist/audio.js','dist/audio.d.ts','dist/audio/audioMixer.js','dist/audio/audioMixer.d.ts','dist/audio/audioTypes.js','dist/audio/audioTypes.d.ts',
      'dist/web/audio.js','dist/web/audio.d.ts','dist/web/platform/BrowserAudio.js','dist/web/platform/BrowserAudio.d.ts'];
    // Gamepad: inert copies of its six modules and their build output, for the same reason.
    const gamepadGraphFiles=['src/gamepad.ts','src/input/gamepadInput.ts','src/input/gamepadKeys.ts','src/input/gamepadTypes.ts','web/gamepad.ts','web/input/BrowserGamepadInput.ts',
      'dist/gamepad.js','dist/gamepad.d.ts','dist/input/gamepadInput.js','dist/input/gamepadInput.d.ts','dist/input/gamepadKeys.js','dist/input/gamepadKeys.d.ts','dist/input/gamepadTypes.js','dist/input/gamepadTypes.d.ts',
      'dist/web/gamepad.js','dist/web/gamepad.d.ts','dist/web/input/BrowserGamepadInput.js','dist/web/input/BrowserGamepadInput.d.ts'];
    // Camera: inert copies of its modules and their build output, for the same reason.
    const cameraGraphFiles=["src/camera.ts", "src/camera/camera2d.ts", "src/camera/cameraTypes.ts", "dist/camera.js", "dist/camera.d.ts", "dist/camera/camera2d.js", "dist/camera/camera2d.d.ts", "dist/camera/cameraTypes.js", "dist/camera/cameraTypes.d.ts"];
    // Tilemap: inert copies of its modules and their build output, for the same reason.
    const tilemapGraphFiles=["src/tilemap.ts", "src/tilemap/tiledImport.ts", "src/tilemap/tileMapDraw.ts", "src/tilemap/tilemapTypes.ts", "dist/tilemap.js", "dist/tilemap.d.ts", "dist/tilemap/tiledImport.js", "dist/tilemap/tiledImport.d.ts", "dist/tilemap/tileMapDraw.js", "dist/tilemap/tileMapDraw.d.ts", "dist/tilemap/tilemapTypes.js", "dist/tilemap/tilemapTypes.d.ts"];
    // Particles: inert copies of its modules and their build output, for the same reason.
    const particlesGraphFiles=["src/particles.ts", "src/particles/particleEmitter.ts", "src/particles/particleTypes.ts", "src/particles/trail2D.ts", "src/particles/trail2DTypes.ts", "dist/particles.js", "dist/particles.d.ts", "dist/particles/particleEmitter.js", "dist/particles/particleEmitter.d.ts", "dist/particles/particleTypes.js", "dist/particles/particleTypes.d.ts", "dist/particles/trail2D.js", "dist/particles/trail2D.d.ts", "dist/particles/trail2DTypes.js", "dist/particles/trail2DTypes.d.ts"];
    // Physics2d: inert copies of its modules and their build output, for the same reason.
    const physics2dGraphFiles=["src/physics2d.ts", "src/physics2d/physics2dWorld.ts", "src/physics2d/physics2dGeometry.ts", "src/physics2d/physics2dTypes.ts", "dist/physics2d.js", "dist/physics2d.d.ts", "dist/physics2d/physics2dWorld.js", "dist/physics2d/physics2dWorld.d.ts", "dist/physics2d/physics2dGeometry.js", "dist/physics2d/physics2dGeometry.d.ts", "dist/physics2d/physics2dTypes.js", "dist/physics2d/physics2dTypes.d.ts"];
    // Bitmapfont: inert copies of its modules and their build output, for the same reason.
    const bitmapfontGraphFiles=["src/bitmapfont.ts", "src/text/bitmapFontParse.ts", "src/text/bitmapText.ts", "src/text/bitmapFontTypes.ts", "dist/bitmapfont.js", "dist/bitmapfont.d.ts", "dist/text/bitmapFontParse.js", "dist/text/bitmapFontParse.d.ts", "dist/text/bitmapText.js", "dist/text/bitmapText.d.ts", "dist/text/bitmapFontTypes.js", "dist/text/bitmapFontTypes.d.ts"];
    // Video: inert copies of its modules and their build output, for the same reason.
    const videoGraphFiles=["src/video.ts", "src/video/videoPlayer.ts", "src/video/videoTypes.ts", "dist/video.js", "dist/video.d.ts", "dist/video/videoPlayer.js", "dist/video/videoPlayer.d.ts", "dist/video/videoTypes.js", "dist/video/videoTypes.d.ts", "web/video.ts", "web/platform/BrowserVideo.ts", "dist/web/video.js", "dist/web/video.d.ts", "dist/web/platform/BrowserVideo.js", "dist/web/platform/BrowserVideo.d.ts"];
    // Frame loop: inert copies of its modules and their build output, for the same reason.
    const loopGraphFiles=['web/loop.ts','web/platform/BrowserFrameLoop.ts','dist/web/loop.js','dist/web/loop.d.ts','dist/web/platform/BrowserFrameLoop.js','dist/web/platform/BrowserFrameLoop.d.ts'];
    // Browser game: inert copies of its modules and their build output, for the same reason.
    const gameGraphFiles=['game','game/BrowserGame','game/browserGameLabels','game/BrowserGameTextures','shared/staticGraphicsTexture','game/browserGameScreen','game/browserGameDensity','game/browserGameOrientation','shared/canvasTurn','shared/webgpuLimits','game/browserGameFrameUsage','game/BrowserStatsPanel','shared/browserStaticLayers','game/GameImageAdmission','game/browserGameParagraph','game/browserGameGlyphFont','game/browserGameFamilies','text/browserTextWork','screen/screenControlGeometry','screen/screenClipGeometry','world3d/overlay3D','world3d/overlayScreenReport'].flatMap(name=>['web/'+name+'.ts','dist/web/'+name+'.js','dist/web/'+name+'.d.ts']);
    // World3D app: names what it imports from the main entry, so it is copied as it is.
    const world3dAppFiles=['app3D','markers3D'].flatMap(name=>['web/world3d/'+name+'.ts','dist/web/world3d/'+name+'.js','dist/web/world3d/'+name+'.d.ts']);
    const playFiles=['play/BrowserPlay','play/playText','play/playAudio','play/playOverlap','play/playDialogs','play/playConfirm','play/playWidgets','play/playTouch','gestures','play/playView','play/playViewParagraph','play/playViewScroll','play/playActivation','play/viewParts','view'].flatMap(name=>['web/'+name+'.ts','dist/web/'+name+'.js','dist/web/'+name+'.d.ts']);
    // Interfaces that wear skins name what they import from the public entries, which the check reads: copied as they are.
    const skinFiles=['skin',...readdirSync(path.join(repository,'packages/engine/web/skin')).map(name=>'skin/'+path.basename(name,'.ts'))].flatMap(name=>['web/'+name+'.ts','dist/web/'+name+'.js','dist/web/'+name+'.d.ts']);
    for(const relative of [...skinFiles,...keyboardGraphFiles,...textInputGraphFiles,...hoverGraphFiles,...semanticGraphFiles,...audioGraphFiles,...gamepadGraphFiles,...videoGraphFiles,...loopGraphFiles,...gameGraphFiles,...world3dAppFiles,...playFiles,...bitmapfontGraphFiles,...physics2dGraphFiles,...particlesGraphFiles,...tilemapGraphFiles,...cameraGraphFiles]){
      const file='packages/engine/'+relative,original=readFileSync(path.join(repository,file),'utf8');
      // The game's modules name what they import from the main entry, which the check reads: they are copied as they are.
      if(!file.endsWith('.js')||gameGraphFiles.includes(relative)||world3dAppFiles.includes(relative)||playFiles.includes(relative)||skinFiles.includes(relative)){write(file,original);continue;}
      const clean=original.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
      const clauses=[...clean.matchAll(/\b(import|export)\s*(?:\{[^}]+\}\s*from\s*|\*\s*from\s*)?['"]([^'"]+)['"]\s*;?/g)];
      const ports=clauses.map(match=>match[1]==='export'?match[0]:'import '+JSON.stringify(match[2])+';');
      const functions=[...clean.matchAll(/\bexport\s+(?:async\s+)?function\s+(\w+)/g)].map(match=>'export function '+match[1]+"() { throw new Error('Synthetic keyboard policy fixture only'); }");
      write(file,ports.join('\n')+'\n'+functions.join('\n')+'\n');
    }
    const keyboardResolverFile='node_modules/@egret/engine/package.json',keyboardResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...keyboardResolver,exports:{...keyboardResolver.exports,'./input':'./keyboard-input.js','./web/keyboard':'./keyboard-browser.js'}});
    write('node_modules/@egret/engine/keyboard-input.js','export function createPointerInput() {}\nexport function createKeyboardInput() {}\n');
    write('node_modules/@egret/engine/keyboard-browser.js','export function createBrowserKeyboardInput() {}\n');
    const textInputResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...textInputResolver,exports:{...textInputResolver.exports,'./web/text-input':'./text-input-browser.js'}});
    write('node_modules/@egret/engine/text-input-browser.js','export function createBrowserTextInput() {}\n');
    const hoverResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...hoverResolver,exports:{...hoverResolver.exports,'./input/hover':'./hover-input.js','./web/hover':'./hover-browser.js'}});
    write('node_modules/@egret/engine/hover-input.js','export function createHoverInput() {}\n');
    write('node_modules/@egret/engine/hover-browser.js','export function createBrowserHoverInput() {}\n');
    const semanticResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...semanticResolver,exports:{...semanticResolver.exports,'./ui/semantics':'./semantics-tree.js','./web/semantics':'./semantics-browser.js'}});
    write('node_modules/@egret/engine/semantics-tree.js','export function createUiSemantics() {}\nexport function semanticBoundsOf() {}\nexport function createUiListSemantics() {}\nexport function semanticBoxOf() {}\n');
    write('node_modules/@egret/engine/semantics-browser.js','export function createBrowserSemantics() {}\n');
    const audioResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...audioResolver,exports:{...audioResolver.exports,'./audio':'./audio-mixer.js','./web/audio':'./audio-browser.js'}});
    write('node_modules/@egret/engine/audio-mixer.js','export function createAudioMixer() {}\n');
    write('node_modules/@egret/engine/audio-browser.js','export function createBrowserAudio() {}\nexport function createWebAudioBackend() {}\n');
    const gamepadResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...gamepadResolver,exports:{...gamepadResolver.exports,'./input/gamepad':'./gamepad-input.js','./web/gamepad':'./gamepad-browser.js'}});
    write('node_modules/@egret/engine/gamepad-input.js','export function createGamepadInput() {}\nexport function bindGamepadKeys() {}\n');
    write('node_modules/@egret/engine/gamepad-browser.js','export function createBrowserGamepadInput() {}\n');
    const videoResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...videoResolver,exports:{...videoResolver.exports,'./video':'./video-entry.js','./web/video':'./video-browser.js'}});
    write('node_modules/@egret/engine/video-browser.js','export function createBrowserVideo() {}\n');
    write('node_modules/@egret/engine/video-entry.js','export function createVideo() {}\n');
    const loopResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...loopResolver,exports:{...loopResolver.exports,'./web/loop':'./loop-browser.js'}});
    write('node_modules/@egret/engine/loop-browser.js','export function createBrowserFrameLoop() {}\n');
    const gameResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...gameResolver,exports:{...gameResolver.exports,'./web/game':'./game-browser.js'}});
    write('node_modules/@egret/engine/game-browser.js','export function createBrowserGame() {}\nexport function createBrowserStatsPanel() {}\nexport function reportMemoryPressure() {}\n');
    const skinResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...skinResolver,exports:{...skinResolver.exports,'./web/skin':'./skin-browser.js'}});
    write('node_modules/@egret/engine/skin-browser.js','export function createSkinUi() {}\nexport function textRuns() {}\n');
    if(gameMutation){
      const edits={
        'escaped-module':['packages/engine/web/ProbeBrowserGame.ts',"import {createBrowserGame} from './game/BrowserGame.js';\nvoid createBrowserGame;\n"],
        'extra-export':['packages/engine/web/game.ts',"export const extra=1;\n"],
        'implementation-import':['packages/engine/web/game/BrowserGame.ts',"import '../platform/BrowserFrameLoop.js';\n"],
        'timer':['packages/engine/web/game/BrowserStatsPanel.ts',"setInterval(()=>{},1000);\n"],
        'layer-escaped-module':['packages/engine/web/ProbeStaticLayer.ts',"import {createBrowserStaticLayers} from './shared/browserStaticLayers.js';\nvoid createBrowserStaticLayers;\n"],
        'layer-owned-timer':['packages/engine/web/shared/browserStaticLayers.ts',"setTimeout(()=>{},1000);\n"],
        'image-queue-escaped-module':['packages/engine/web/ProbeImageQueue.ts',"import {createGameImageAdmission} from './game/GameImageAdmission.js';\nvoid createGameImageAdmission;\n"],
        'labels-escaped-module':['packages/engine/web/ProbeGameLabels.ts',"import {createGameLabels} from './game/browserGameLabels.js';\nvoid createGameLabels;\n"],
        'labels-owned-timer':['packages/engine/web/game/browserGameLabels.ts',"setTimeout(()=>{},0);\n"],
        'textures-escaped-module':['packages/engine/web/ProbeGameTextures.ts',"import {createGameTextures} from './game/BrowserGameTextures.js';\nvoid createGameTextures;\n"],
        'static-graphics-escaped-module':['packages/engine/web/ProbeStaticGraphics.ts',"import {rasterizeStaticGraphics} from './shared/staticGraphicsTexture.js';\nvoid rasterizeStaticGraphics;\n"],
        'static-graphics-owned-timer':['packages/engine/web/shared/staticGraphicsTexture.ts',"setInterval(()=>{},1000);\n"],
        'static-graphics-unreviewed-lazy':['packages/engine/web/shared/staticGraphicsTexture.ts',"const lazyOtherStaticDependency=()=>import('../../rendering/sharedColor2D.js');\n"],
        'static-graphics-writer-escape':['packages/engine/web/game/BrowserGameTextures.ts',"import {registerDetachedGraphicsCapture} from '#egret-textured-frame-state';\nvoid registerDetachedGraphicsCapture;\n"],
        'static-graphics-host-reader-escape':['packages/engine/web/webgl2/WebGL2Host.ts',"import {readDetachedGraphicsCapture} from '#egret-textured-frame-state';\nvoid readDetachedGraphicsCapture;\n"],
        'screen-fit-escaped-module':['packages/engine/web/ProbeGameScreen.ts',"import {fitGameCanvas} from './game/browserGameScreen.js';\nvoid fitGameCanvas;\n"],
        'screen-fit-owned-timer':['packages/engine/web/game/browserGameScreen.ts',"setInterval(()=>{},1000);\n"],
        'density-escaped-module':['packages/engine/web/ProbeGameDensity.ts',"import {textDensity} from './game/browserGameDensity.js';\nvoid textDensity;\n"],
        'orientation-escaped-module':['packages/engine/web/ProbeGameOrientation.ts',"import {createGameOrientation} from './game/browserGameOrientation.js';\nvoid createGameOrientation;\n"],
        'orientation-owned-timer':['packages/engine/web/game/browserGameOrientation.ts',"setInterval(()=>{},1000);\n"],
        'orientation-second-look':['packages/engine/web/game/browserGameOrientation.ts',"waiting ??= view.setTimeout!(() => { waiting = undefined; if (typed()) onceTyped(); else decideAgain(); }, 250);\n"],
        'canvas-turn-escaped-module':['packages/engine/web/ProbeCanvasTurn.ts',"import {canvasTurn} from './shared/canvasTurn.js';\nvoid canvasTurn;\n"],
        'canvas-turn-owned-timer':['packages/engine/web/shared/canvasTurn.ts',"setTimeout(()=>{},0);\n"],
        'frame-usage-escaped-module':['packages/engine/web/ProbeGameFrameUsage.ts',"import {createGameFrameUsage} from './game/browserGameFrameUsage.js';\nvoid createGameFrameUsage;\n"],
        'frame-usage-owned-timer':['packages/engine/web/game/browserGameFrameUsage.ts',"setTimeout(()=>{},0);\n"],
        'overlay-reporter-escaped-module':['packages/engine/web/world3d/ProbeOverlayReporter.ts',"import {createOverlayScreenReporter} from './overlayScreenReport.js';\nvoid createOverlayScreenReporter;\n"],
        'screen-clip-escaped-module':['packages/engine/web/ProbeScreenClip.ts',"import {polygonBounds} from './screen/screenClipGeometry.js';\nvoid polygonBounds;\n"],
        'screen-clip-owned-timer':['packages/engine/web/screen/screenClipGeometry.ts','setTimeout(()=>{},0);\n'],
        'native-control-report-escaped-module':['packages/engine/src/ui/ProbeControlReport.ts',"import {screenControlFor} from '../internal/uiControlReportState.js';\nvoid screenControlFor;\n"],
        'overlay-wrong-gl-runtime':['packages/engine/web/world3d/overlay3D.ts',"import '../webgl2.js';\n"],
        'browser-wrong-gl-static':['packages/engine/web/game/BrowserGame.ts',"import '../webgl2.js';\n"],
        'layer-optional-gl':['packages/engine/web/shared/browserStaticLayers.ts',"import '../webgl2.js';\n"],
      };
      const edit=edits[gameMutation];assert.ok(edit,'finite browser game assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(loopMutation){
      const edits={
        'escaped-module':['packages/engine/web/ProbeFrameLoop.ts',"import {createBrowserFrameLoop} from './platform/BrowserFrameLoop.js';\nvoid createBrowserFrameLoop;\n"],
        'extra-export':['packages/engine/web/loop.ts',"export const extra=1;\n"],
        'engine-import':['packages/engine/web/platform/BrowserFrameLoop.ts',"import '../keyboard.js';\n"],
        'timer':['packages/engine/web/platform/BrowserFrameLoop.ts',"setTimeout(()=>{},0);\n"],
      };
      const edit=edits[loopMutation];assert.ok(edit,'finite frame loop assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    const bitmapfontResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...bitmapfontResolver,exports:{...bitmapfontResolver.exports,'./bitmapfont':'./bitmapfont-entry.js'}});
    write('node_modules/@egret/engine/bitmapfont-entry.js','export function parseBitmapFont() {}\nexport function createBitmapText() {}\nexport function layoutBitmapText() {}\n');
    const physics2dResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...physics2dResolver,exports:{...physics2dResolver.exports,'./physics2d':'./physics2d-entry.js'}});
    write('node_modules/@egret/engine/physics2d-entry.js','export function createPhysicsWorld() {}\n');
    const particlesResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...particlesResolver,exports:{...particlesResolver.exports,'./particles':'./particles-entry.js'}});
    write('node_modules/@egret/engine/particles-entry.js','export function createParticleEmitter() {}\nexport function createTrail2D() {}\n');
    const tilemapResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...tilemapResolver,exports:{...tilemapResolver.exports,'./tilemap':'./tilemap-entry.js'}});
    write('node_modules/@egret/engine/tilemap-entry.js','export function importTiledMap() {}\nexport function TILE_FLIP_MASK() {}\nexport function createTileMap() {}\n');
    const cameraResolver=JSON.parse(readFileSync(path.join(root,keyboardResolverFile),'utf8'));
    write(keyboardResolverFile,{...cameraResolver,exports:{...cameraResolver.exports,'./camera':'./camera-entry.js'}});
    write('node_modules/@egret/engine/camera-entry.js','export function createCamera2D() {}\n');
    // Native editing keeps an inert, exact policy graph; these are not behavior tests.
    const nativeEditingGraphFiles=["packages/engine/src/internal/uiRootState.ts","packages/engine/dist/internal/uiRootState.js","packages/engine/dist/internal/uiRootState.d.ts","packages/engine/src/ui/editing.ts","packages/engine/dist/ui/editing.js","packages/engine/dist/ui/editing.d.ts","packages/engine/src/ui/textEditor.ts","packages/engine/dist/ui/textEditor.js","packages/engine/dist/ui/textEditor.d.ts","packages/engine/src/ui/textEditorTypes.ts","packages/engine/dist/ui/textEditorTypes.js","packages/engine/dist/ui/textEditorTypes.d.ts","packages/engine/web/text/BrowserTextEditor.ts","packages/engine/dist/web/text/BrowserTextEditor.js","packages/engine/dist/web/text/BrowserTextEditor.d.ts","packages/engine/web/editing.ts","packages/engine/dist/web/editing.js","packages/engine/dist/web/editing.d.ts","packages/engine/web/paragraph/editorFonts.ts","packages/engine/dist/web/paragraph/editorFonts.js","packages/engine/dist/web/paragraph/editorFonts.d.ts","packages/runtime/src/ui/editing.ts","packages/runtime/dist/ui/editing.js","packages/runtime/dist/ui/editing.d.ts","packages/runtime/src/ui/textEditState.ts","packages/runtime/dist/ui/textEditState.js","packages/runtime/dist/ui/textEditState.d.ts","packages/runtime/src/ui/textEditTypes.ts","packages/runtime/dist/ui/textEditTypes.js","packages/runtime/dist/ui/textEditTypes.d.ts"];
    const nativeEditingNamedTargets=new Set(['#egret-text-editor','@egret/runtime/ui/editing','@egret/engine/ui/editing','@egret/engine/ui','@egret/engine/web/keyboard','@egret/engine/resources','@egret/engine','@egret/runtime/paragraph']);
    for(const file of nativeEditingGraphFiles){
      const original=readFileSync(path.join(repository,file),'utf8');if(!file.endsWith('.js')){write(file,original);continue;}
      const clean=original.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
      const clauses=[...clean.matchAll(/\b(import|export)\s*(?:\{[^}]+\}\s*from\s*|\*\s*from\s*)?['"]([^'"]+)['"]\s*;?/g)];
      const ports=clauses.map(match=>match[1]==='export'||nativeEditingNamedTargets.has(match[2])?match[0]:'import '+JSON.stringify(match[2])+';');
      const functions=[...clean.matchAll(/\bexport\s+(?:async\s+)?function\s+(\w+)/g)].map(match=>'export function '+match[1]+"() { throw new Error('Synthetic native editing policy fixture only'); }");
      write(file,ports.join('\n')+'\n'+functions.join('\n')+'\n');
    }
    const nativeEditingPackage=JSON.parse(readFileSync(path.join(root,'packages/engine/package.json'),'utf8'));
    write('packages/engine/package.json',{...nativeEditingPackage,imports:{...nativeEditingPackage.imports,'#egret-text-editor':{types:'./dist/ui/textEditor.d.ts',import:'./dist/ui/textEditor.js'},'#egret-display':{types:'./dist/display.d.ts',import:'./dist/display.js'}}});
    for(const name of ['runtime','engine']){
      const file='node_modules/@egret/'+name+'/package.json',value=JSON.parse(readFileSync(path.join(root,file),'utf8'));
      value.exports['./ui/editing']='./ui-editing.js';if(name==='engine')value.exports['./web/editing']='./web-editing.js';write(file,value);
      write('node_modules/@egret/'+name+'/ui-editing.js',name==='runtime'?'export function createTextEditState() {}\n':'export function createUiTextEditor() {}\n');
      if(name==='engine')write('node_modules/@egret/engine/web-editing.js','export function createBrowserEditorFontProvider() {}\nexport function createBrowserTextEditor() {}\n');
    }
    // Layer policy uses complete current clauses and inert function bodies, not behavioral substitutes.
    const uiLayerPolicyFiles=["packages/runtime/src/ui/displayCommit.ts","packages/runtime/dist/ui/displayCommit.js","packages/runtime/dist/ui/displayCommit.d.ts","packages/engine/src/internal/uiFactoryState.ts","packages/engine/dist/internal/uiFactoryState.js","packages/engine/dist/internal/uiFactoryState.d.ts","packages/engine/src/input/keyboardInput.ts","packages/engine/dist/input/keyboardInput.js","packages/engine/src/internal/uiRootState.ts","packages/engine/dist/internal/uiRootState.js","packages/engine/dist/internal/uiRootState.d.ts","packages/engine/src/ui/uiRoot.ts","packages/engine/dist/ui/uiRoot.js","packages/engine/web/text/BrowserTextEditor.ts","packages/engine/dist/web/text/BrowserTextEditor.js","packages/engine/src/ui/types.ts","packages/engine/dist/ui/types.d.ts","packages/engine/src/ui/index.ts","packages/engine/dist/ui/index.js","packages/engine/dist/ui/index.d.ts","packages/engine/src/ui/layerTypes.ts","packages/engine/dist/ui/layerTypes.js","packages/engine/dist/ui/layerTypes.d.ts","packages/engine/src/ui/layers.ts","packages/engine/dist/ui/layers.js","packages/engine/dist/ui/layers.d.ts"];
    for(const name of ['uiRootDisplay','uiRootModel','uiRootBindings','uiRootPreparation','uiRootCommit','uiRootList'])uiLayerPolicyFiles.push(
      'packages/engine/src/ui/'+name+'.ts','packages/engine/dist/ui/'+name+'.js','packages/engine/dist/ui/'+name+'.d.ts');
    for(const file of uiLayerPolicyFiles){
      const original=readFileSync(path.join(repository,file),'utf8');if(!file.endsWith('.js')){write(file,original);continue;}
      const clean=original.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
      const clauses=[...clean.matchAll(/\b(import|export)\s*(?:\{[^}]+\}\s*from\s*|\*\s*from\s*)?['"]([^'"]+)['"]\s*;?/g)];
      const ports=clauses.map(match=>match[1]==='export'||nativeEditingNamedTargets.has(match[2])||['@egret/runtime/ui','@egret/contracts/resources'].includes(match[2])?match[0]:'import '+JSON.stringify(match[2])+';');
      const functions=[...clean.matchAll(/\bexport\s+(?:async\s+)?function\s+(\w+)/g)].map(match=>'export function '+match[1]+"() { throw new Error('Synthetic UI layer policy fixture only'); }");
      write(file,ports.join('\n')+'\n'+functions.join('\n')+'\n');
    }
    // M2.4 synthetic literal closure; genuine publication behavior is tested separately.
    const preparedSubtreeFixtureGraph = {
  "packages/engine/src/core/Engine.ts": [
    [
      "static",
      "../assets/assetGroup.js"
    ],
    [
      "static",
      "../assets/assetGroup.js"
    ],
    [
      "static",
      "../assets/assetGroupTypes.js"
    ],
    [
      "static",
      "../assets/bitmapBindingTicket.js"
    ],
    [
      "static",
      "../assets/bitmapBindingTicket.js"
    ],
    [
      "static",
      "../assets/bitmapResourceSlot.js"
    ],
    [
      "static",
      "../assets/bitmapResourceSlot.js"
    ],
    [
      "static",
      "./closeHost.js"
    ],
    [
      "static",
      "./displaySubtreeTicket.js"
    ],
    [
      "static",
      "./displaySubtreeTicket.js"
    ],
    [
      "static",
      "../time/gameClock.js"
    ],
    [
      "static",
      "../time/gameClock.js"
    ],
    [
      "static",
      "../time/gameClockTypes.js"
    ],
    [
      "static",
      "../internal/contentFactoryState.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "../internal/textFieldFactoryState.js"
    ],
    [
      "static",
      "../internal/texturedFrameState.js"
    ],
    [
      "static",
      "../internal/uiFactoryState.js"
    ],
    [
      "static",
      "../internal/uiFactoryState.js"
    ],
    [
      "static",
      "../assets/manifestAssetGroup.js"
    ],
    [
      "static",
      "../assets/manifestAssetGroup.js"
    ],
    [
      "static",
      "../assets/manifestResourceTypes.js"
    ],
    [
      "static",
      "../input/mouseInput.js"
    ],
    [
      "static",
      "../input/mouseInput.js"
    ],
    [
      "static",
      "../sequence/sequencePlayback.js"
    ],
    [
      "static",
      "../sequence/sequencePlayback.js"
    ],
    [
      "static",
      "../sequence/sequencePlaybackTypes.js"
    ],
    [
      "static",
      "../sequence/sequenceTargetClaims.js"
    ],
    [
      "static",
      "../time/tween.js"
    ],
    [
      "static",
      "../time/tween.js"
    ],
    [
      "static",
      "../time/tweenTypes.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/core/Engine.js": [
    [
      "static",
      "../assets/assetGroup.js"
    ],
    [
      "static",
      "../assets/bitmapBindingTicket.js"
    ],
    [
      "static",
      "../assets/bitmapResourceSlot.js"
    ],
    [
      "static",
      "./closeHost.js"
    ],
    [
      "static",
      "./displaySubtreeTicket.js"
    ],
    [
      "static",
      "../time/gameClock.js"
    ],
    [
      "static",
      "../internal/contentFactoryState.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "../internal/textFieldFactoryState.js"
    ],
    [
      "static",
      "../internal/texturedFrameState.js"
    ],
    [
      "static",
      "../internal/uiFactoryState.js"
    ],
    [
      "static",
      "../assets/manifestAssetGroup.js"
    ],
    [
      "static",
      "../input/mouseInput.js"
    ],
    [
      "static",
      "../sequence/sequencePlayback.js"
    ],
    [
      "static",
      "../sequence/sequenceTargetClaims.js"
    ],
    [
      "static",
      "../time/tween.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/core/Engine.d.ts": [
    [
      "static",
      "../assets/assetGroupTypes.js"
    ],
    [
      "static",
      "../assets/bitmapBindingTicket.js"
    ],
    [
      "static",
      "../assets/bitmapResourceSlot.js"
    ],
    [
      "static",
      "./displaySubtreeTicket.js"
    ],
    [
      "static",
      "../time/gameClock.js"
    ],
    [
      "static",
      "../time/gameClockTypes.js"
    ],
    [
      "static",
      "../assets/manifestResourceTypes.js"
    ],
    [
      "static",
      "../sequence/sequencePlaybackTypes.js"
    ],
    [
      "static",
      "../time/tweenTypes.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/core/displaySubtreeTicket.ts": [
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/core/displaySubtreeTicket.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/core/displaySubtreeTicket.d.ts": [
    [
      "dynamic",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/runtime/src/preparedDisplaySubtree.ts": [
    [
      "static",
      "./Bitmap.js"
    ],
    [
      "static",
      "./DisplayObject.js"
    ],
    [
      "static",
      "./DisplayObjectContainer.js"
    ],
    [
      "static",
      "./displayTreeState.js"
    ],
    [
      "static",
      "./displayVisualState.js"
    ],
    [
      "static",
      "./EgretError.js"
    ],
    [
      "static",
      "./meshCaptureSnapshot.js"
    ],
    [
      "static",
      "./meshDisplayState.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./Scope.js"
    ],
    [
      "static",
      "./sharedFrameCapture.js"
    ],
    [
      "static",
      "./Stage.js"
    ],
    [
      "static",
      "./textDisplayState.js"
    ],
    [
      "static",
      "./ui/managedState.js"
    ]
  ],
  "packages/runtime/dist/preparedDisplaySubtree.js": [
    [
      "static",
      "./Bitmap.js"
    ],
    [
      "static",
      "./displayTreeState.js"
    ],
    [
      "static",
      "./displayVisualState.js"
    ],
    [
      "static",
      "./EgretError.js"
    ],
    [
      "static",
      "./meshCaptureSnapshot.js"
    ],
    [
      "static",
      "./meshDisplayState.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./Scope.js"
    ],
    [
      "static",
      "./sharedFrameCapture.js"
    ],
    [
      "static",
      "./textDisplayState.js"
    ],
    [
      "static",
      "./ui/managedState.js"
    ]
  ],
  "packages/runtime/dist/preparedDisplaySubtree.d.ts": [
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./Stage.js"
    ]
  ],
  "packages/runtime/src/Stage.ts": [
    [
      "static",
      "./displayHitTest.js"
    ],
    [
      "static",
      "./displayHitTest.js"
    ],
    [
      "static",
      "./DisplayObject.js"
    ],
    [
      "static",
      "./DisplayObjectContainer.js"
    ],
    [
      "static",
      "./displayTreeState.js"
    ],
    [
      "static",
      "./EgretError.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./preparedDisplaySubtree.js"
    ]
  ],
  "packages/runtime/dist/Stage.js": [
    [
      "static",
      "./displayHitTest.js"
    ],
    [
      "static",
      "./DisplayObjectContainer.js"
    ],
    [
      "static",
      "./displayTreeState.js"
    ],
    [
      "static",
      "./EgretError.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./preparedDisplaySubtree.js"
    ]
  ],
  "packages/runtime/dist/Stage.d.ts": [
    [
      "static",
      "./displayHitTest.js"
    ],
    [
      "static",
      "./DisplayObject.js"
    ],
    [
      "static",
      "./DisplayObjectContainer.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./ownership.js"
    ]
  ]
};
    for(const [file,edges]of Object.entries(preparedSubtreeFixtureGraph)){
      const original=existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'';
      const present=[...original.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)].map(match=>match[1]);
      const needed=[...edges];for(const target of present){const at=needed.findIndex(edge=>edge[1]===target);if(at>=0)needed.splice(at,1);}
      write(file,original+'\n'+needed.map(([kind,target])=>kind==='dynamic'?'type PreparedCapture = import('+JSON.stringify(target)+').CapturedSharedContent2D;':'import '+(file.endsWith('.ts')?'type {PreparedFixtureType} from ':'')+JSON.stringify(target)+';').join('\n')+'\n');
    }
    // Inert shared-effect source/declaration graph; no native or display behavior.
    const effectFixtureGraph = {"packages/runtime/src/renderEffect.ts":[["static","./Bitmap.js"],["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","@egret/contracts"]],"packages/runtime/dist/renderEffect.js":[["static","./bitmapDisplayState.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./ownership.js"]],"packages/runtime/dist/renderEffect.d.ts":[["static","./Bitmap.js"],["static","./DisplayObject.js"],["static","@egret/contracts"]],"packages/runtime/src/DisplayObject.ts":[["static","./displayBounds.js"],["static","./displayBounds.js"],["static","./displayCoordinates.js"],["static","./displayCoordinates.js"],["static","./displayHitState.js"],["static","./DisplayObjectContainer.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./EventDispatcher.js"],["static","./ownership.js"],["static","./renderEffect.js"],["static","./renderEffect.js"],["static","./ui/managedState.js"],["static","@egret/contracts"],["static","@egret/contracts"]],"packages/runtime/dist/DisplayObject.js":[["static","./displayBounds.js"],["static","./displayCoordinates.js"],["static","./displayHitState.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./EventDispatcher.js"],["static","./ownership.js"],["static","./renderEffect.js"],["static","./ui/managedState.js"],["static","@egret/contracts"]],"packages/runtime/dist/DisplayObject.d.ts":[["static","./displayBounds.js"],["static","./displayCoordinates.js"],["static","./DisplayObjectContainer.js"],["static","./EventDispatcher.js"],["static","./ownership.js"],["static","./renderEffect.js"],["static","@egret/contracts"]],"packages/runtime/src/displayVisualState.ts":[["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./graphicsShape.js"],["static","./ownership.js"],["static","./renderEffect.js"],["static","./ui/managedState.js"],["static","@egret/contracts"]],"packages/runtime/dist/displayVisualState.js":[["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"]],"packages/runtime/dist/displayVisualState.d.ts":[["static","./DisplayObject.js"],["static","./graphicsShape.js"],["static","./renderEffect.js"],["static","@egret/contracts"]],"packages/runtime/src/sharedFrameCapture.ts":[["static","./Bitmap.js"],["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayTransform.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./graphicsShape.js"],["static","./graphicsShape.js"],["static","./meshCaptureSnapshot.js"],["static","./meshDisplayState.js"],["static","./meshDisplayState.js"],["static","./ownership.js"],["static","./ownership.js"],["static","./Stage.js"],["static","./textDisplayState.js"],["static","./textDisplayState.js"],["static","@egret/contracts"],["static","@egret/contracts"]],"packages/runtime/dist/sharedFrameCapture.js":[["static","./Bitmap.js"],["static","./displayTransform.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./graphicsShape.js"],["static","./meshCaptureSnapshot.js"],["static","./meshDisplayState.js"],["static","./ownership.js"],["static","./textDisplayState.js"],["static","@egret/contracts"]],"packages/runtime/dist/sharedFrameCapture.d.ts":[["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./Stage.js"],["static","@egret/contracts"]],"packages/engine/web/webgpu/WebGPUHost.ts":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedEffects2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/imageProjections2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedFrameUpload.js"],["static","../shared/sharedRetentionLedger.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","./webgpuBindingCache.js"],["static","./webgpuBindingCache.js"],["static","./webgpuBufferPool.js"],["static","./webgpuLifetime.js"],["static","./webgpuLifetime.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuSharedPass.js"],["static","./webgpuSharedResolvePass.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/runtime"],["static","#egret-textured-frame-state"]],"packages/engine/dist/web/webgpu/WebGPUHost.js":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/prepareSharedSubmission2D.js"],["static","../shared/sharedEffectShaders.js"],["static","./sharedWebGPUOptions.js"],["static","./webgpuBindingCache.js"],["static","./webgpuLifetime.js"],["static","./webgpuRetentionPool.js"],["static","./webgpuSharedPass.js"],["static","./webgpuSharedResolvePass.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","#egret-textured-frame-state"]],"packages/engine/dist/web/webgpu/WebGPUHost.d.ts":[["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedFrameUpload.js"],["static","./sharedWebGPUOptions.js"],["static","./sharedWebGPUOptions.js"],["static","@egret/contracts"]],"packages/engine/web/webgl2/WebGL2Host.ts":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedEffects2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/sharedDeviceSession.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedFrameUpload.js"],["static","../shared/sharedRetentionLedger.js"],["static","../shared/sharedRetentionLedger.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","./sharedWebGL2Arena.js"],["static","./sharedWebGL2Arena.js"],["static","./sharedWebGL2Options.js"],["static","./sharedWebGL2Options.js"],["static","./sharedWebGL2Shaders.js"],["static","./webgl2Native.js"],["static","./webgl2Native.js"],["static","./webgl2Types.js"],["static","./webgl2Types.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","#egret-textured-frame-state"]],"packages/engine/dist/web/webgl2/WebGL2Host.js":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/packSharedDraws2D.js"],["static","../../rendering/preparedBatches2D.js"],["static","../../rendering/preparedSharedBatches2D.js"],["static","../../rendering/prepareRectangles2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedPreparationRetention2D.js"],["static","../shared/sharedEffectShaders.js"],["static","../shared/sharedRetentionLedger.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","./sharedWebGL2Arena.js"],["static","./sharedWebGL2Options.js"],["static","./sharedWebGL2Shaders.js"],["static","./webgl2Native.js"],["static","@egret/contracts"],["static","#egret-textured-frame-state"]],"packages/engine/dist/web/webgl2/WebGL2Host.d.ts":[["static","./sharedWebGL2Options.js"],["static","./webgl2Types.js"]],"packages/engine/web/shared/sharedEffectShaders.ts":[],"packages/engine/dist/web/shared/sharedEffectShaders.js":[],"packages/engine/dist/web/shared/sharedEffectShaders.d.ts":[],"packages/engine/web/webgpu/sharedWebGPUOptions.ts":[["static","./WebGPUHost.js"]],"packages/engine/dist/web/webgpu/sharedWebGPUOptions.js":[],"packages/engine/dist/web/webgpu/sharedWebGPUOptions.d.ts":[["static","./WebGPUHost.js"]],"packages/engine/web/webgl2/sharedWebGL2Options.ts":[["static","../../rendering/prepareSharedDraws2D.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","./webgl2Types.js"]],"packages/engine/dist/web/webgl2/sharedWebGL2Options.js":[],"packages/engine/dist/web/webgl2/sharedWebGL2Options.d.ts":[["static","../../rendering/prepareSharedDraws2D.js"],["static","../shared/sharedSubmissionStorage2D.js"],["static","./webgl2Types.js"]],"packages/engine/web/shared/sharedSubmissionStorage2D.ts":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./imageProjections2D.js"]],"packages/engine/dist/web/shared/sharedSubmissionStorage2D.js":[["static","../../rendering/ownedPreparationFailure2D.js"],["static","../../rendering/sharedColor2D.js"]],"packages/engine/dist/web/shared/sharedSubmissionStorage2D.d.ts":[["static","../../rendering/prepareSharedDraws2D.js"],["static","../../rendering/sharedColor2D.js"],["static","./imageProjections2D.js"]],"packages/engine/web/webgl2/webgl2Native.ts":[["static","../shared/sharedRetentionLedger.js"],["static","./webgl2Types.js"],["static","@egret/runtime"]],"packages/engine/dist/web/webgl2/webgl2Native.js":[["static","@egret/runtime"]],"packages/engine/dist/web/webgl2/webgl2Native.d.ts":[["static","../shared/sharedRetentionLedger.js"],["static","./webgl2Types.js"],["static","@egret/runtime"]],"packages/engine/rendering/sharedEffects2D.ts":[["static","./srgbBytes.js"],["static","@egret/contracts"]],"packages/engine/dist/rendering/sharedEffects2D.js":[["static","./srgbBytes.js"]],"packages/engine/dist/rendering/sharedEffects2D.d.ts":[["static","@egret/contracts"]],"packages/engine/rendering/prepareSharedDraws2D.ts":[["static","./ownedPreparationFailure2D.js"],["static","./prepareRectangles2D.js"],["static","./prepareRectangles2D.js"],["static","./sharedColor2D.js"],["static","./sharedEffects2D.js"],["static","./sharedEffects2D.js"],["static","./sharedPreparationRetention2D.js"],["static","./texturedPreparationBudget2D.js"],["static","./texturedPreparationBudget2D.js"],["static","@egret/contracts"],["static","@egret/contracts"]],"packages/engine/dist/rendering/prepareSharedDraws2D.js":[["static","./ownedPreparationFailure2D.js"],["static","./prepareRectangles2D.js"],["static","./sharedColor2D.js"],["static","./sharedEffects2D.js"],["static","./texturedPreparationBudget2D.js"],["static","@egret/contracts"]],"packages/engine/dist/rendering/prepareSharedDraws2D.d.ts":[["static","./sharedEffects2D.js"],["static","./sharedPreparationRetention2D.js"],["static","./texturedPreparationBudget2D.js"],["static","./texturedPreparationBudget2D.js"],["static","@egret/contracts"]]};
    effectFixtureGraph['packages/engine/web/webgl2/WebGL2Host.ts'].push(
      ['static','./webgl2LayerState.js'],['static','./webgl2LayerState.js']);
    effectFixtureGraph['packages/engine/dist/web/webgl2/WebGL2Host.js'].push(['static','./webgl2LayerState.js']);
    reviseCaptureEdges(effectFixtureGraph);
    reviseColorEdges(effectFixtureGraph);
    reviseHostEdges(effectFixtureGraph);
    reviseVisualEdges(effectFixtureGraph);
    // The submission helper is imported by preparation. Its own type-only
    // dependency is erased from JavaScript, while retention materializes it.
    for (const file of [
      'rendering/prepareSharedDraws2D.ts',
      'dist/rendering/prepareSharedDraws2D.js',
      'dist/rendering/prepareSharedDraws2D.d.ts',
    ]) {
      effectFixtureGraph['packages/engine/'+file].push(['static','./sharedContainedQuad2D.js']);
    }
    for (const [file,targets] of Object.entries({
      'rendering/sharedContainedQuad2D.ts': ['./prepareSharedDraws2D.js'],
      'dist/rendering/sharedContainedQuad2D.js': [],
      'dist/rendering/sharedContainedQuad2D.d.ts': ['./prepareSharedDraws2D.js'],
      'rendering/sharedPreparationRetention2D.ts': [
        '@egret/contracts','./packSharedDraws2D.js','./prepareRectangles2D.js',
        './prepareSharedDraws2D.js','./prepareSharedDraws2D.js',
      ],
      'dist/rendering/sharedPreparationRetention2D.js': ['./prepareSharedDraws2D.js'],
      'dist/rendering/sharedPreparationRetention2D.d.ts': [
        '@egret/contracts','./packSharedDraws2D.js','./prepareRectangles2D.js','./prepareSharedDraws2D.js',
      ],
    })) {
      effectFixtureGraph['packages/engine/'+file]=targets.map(target=>['static',target]);
    }
    // Both Hosts keep their page textures by one private module, which imports nothing.
    for (const [file, add] of [
      ['web/webgl2/WebGL2Host.ts', ['../shared/sharedPageResidency2D.js', '../shared/sharedPageResidency2D.js']],
      ['dist/web/webgl2/WebGL2Host.js', ['../shared/sharedPageResidency2D.js']],
      ['web/webgpu/WebGPUHost.ts', ['../shared/sharedPageResidency2D.js', '../shared/sharedPageResidency2D.js',
        '../shared/sharedSubmissionStorage2D.js', './webgpuImageResidency.js']],
      ['dist/web/webgpu/WebGPUHost.js', ['../shared/sharedPageResidency2D.js', '../shared/sharedSubmissionStorage2D.js']],
      ['web/webgl2/sharedWebGL2Options.ts', ['../shared/sharedPageResidency2D.js']],
      ['dist/web/webgl2/sharedWebGL2Options.js', ['../shared/sharedPageResidency2D.js']],
      ['web/webgpu/sharedWebGPUOptions.ts', ['../shared/sharedPageResidency2D.js']],
      ['dist/web/webgpu/sharedWebGPUOptions.js', ['../shared/sharedPageResidency2D.js']],
      ['web/shared/sharedSubmissionStorage2D.ts', ['./sharedPageResidency2D.js']],
      ['dist/web/shared/sharedSubmissionStorage2D.d.ts', ['./sharedPageResidency2D.js']],
      ['dist/web/shared/prepareSharedSubmission2D.d.ts', ['./sharedSubmissionStorage2D.js']],
      // They hear of memory pressure, keep the sizes of effect targets and upload between frames.
      ...[['web/', '.ts', 2], ['dist/web/', '.js', 1]].flatMap(([root, end, count]) =>
        ['webgl2/WebGL2Host', 'webgpu/WebGPUHost'].map(host => [root + host + end, [
          ...Array(count).fill('../shared/memoryPressure.js'), ...Array(count).fill('../shared/pagePreparation2D.js'),
          '../../rendering/sharedEffects2D.js']])),
      ['web/webgl2/webgl2Types.ts', ['../shared/pagePreparation2D.js']],
      ['dist/web/webgl2/webgl2Types.d.ts', ['../shared/pagePreparation2D.js']],
      ['web/webgpu/WebGPUHost.ts', ['../shared/webgpuLimits.js']],
      ['dist/web/webgpu/WebGPUHost.js', ['../shared/webgpuLimits.js']],
      ['dist/web/webgpu/WebGPUHost.d.ts', ['../shared/pagePreparation2D.js']],
    ]) {
      const name = 'packages/engine/' + file;
      effectFixtureGraph[name] = [...(effectFixtureGraph[name] ?? m15FixtureGraph[name]), ...add.map(target => ['static', target])];
    }
    // The part custom shaders take of preparing and packing a frame reads the contracts alone.
    for (const [file, count] of [
      ['rendering/prepareSharedDraws2D.ts', 2],
      ['dist/rendering/prepareSharedDraws2D.js', 1],
      ['dist/rendering/prepareSharedDraws2D.d.ts', 2],
      ['rendering/packSharedDraws2D.ts', 1],
      ['dist/rendering/packSharedDraws2D.d.ts', 1],
      ['rendering/sharedEffects2D.ts', 1],
      ['dist/rendering/sharedEffects2D.d.ts', 1],
    ]) {
      const name = 'packages/engine/' + file;
      // A file without a row here already has its other edges on disk.
      effectFixtureGraph[name] = [...(effectFixtureGraph[name] ?? []),
        ...Array.from({ length: count }, () => ['static', './sharedShading2D.js'])];
    }
    for (const file of ['rendering/sharedShading2D.ts', 'dist/rendering/sharedShading2D.d.ts'])
      effectFixtureGraph['packages/engine/' + file] = [['static', '@egret/contracts']];
    effectFixtureGraph['packages/engine/dist/rendering/sharedShading2D.js'] = [];
    for (const file of ['web/shared/sharedPageResidency2D.ts', 'dist/web/shared/sharedPageResidency2D.js',
      'dist/web/shared/sharedPageResidency2D.d.ts', 'web/shared/memoryPressure.ts', 'dist/web/shared/memoryPressure.js',
      'dist/web/shared/memoryPressure.d.ts']) effectFixtureGraph['packages/engine/' + file] = [];
    for (const [file, targets] of [
      ['web/shared/pagePreparation2D.ts', ['@egret/contracts', '@egret/contracts', '../../rendering/sharedColor2D.js', './sharedPageResidency2D.js']],
      ['dist/web/shared/pagePreparation2D.js', ['@egret/contracts', '../../rendering/sharedColor2D.js']],
      ['dist/web/shared/pagePreparation2D.d.ts', ['@egret/contracts', './sharedPageResidency2D.js']],
    ]) effectFixtureGraph['packages/engine/' + file] = targets.map(target => ['static', target]);
    Object.assign(effectFixtureGraph,{
      'packages/engine/web/webgl2/webgl2LayerState.ts':[['static','./sharedWebGL2Options.js'],['static','./sharedWebGL2Shaders.js'],['static','./webgl2Native.js'],['static','./webgl2Native.js'],['static','./webgl2Types.js'],['static','../shared/sharedLayers2D.js'],['static','../shared/sharedLayers2D.js'],['static','../shared/sharedLayers2D.js']],
      'packages/engine/dist/web/webgl2/webgl2LayerState.js':[['static','./sharedWebGL2Shaders.js'],['static','./webgl2Native.js'],['static','../shared/sharedLayers2D.js'],['static','../shared/sharedLayers2D.js']],
      'packages/engine/dist/web/webgl2/webgl2LayerState.d.ts':[['static','./sharedWebGL2Options.js'],['static','./webgl2Native.js'],['static','./webgl2Types.js'],['static','../shared/sharedLayers2D.js'],['static','../shared/sharedLayers2D.js']],
      'packages/engine/web/shared/sharedLayers2D.ts':[['static','@egret/contracts']],
      'packages/engine/dist/web/shared/sharedLayers2D.js':[],
      'packages/engine/dist/web/shared/sharedLayers2D.d.ts':[['static','@egret/contracts']],
      'packages/engine/web/shared/sharedLayerLedger2D.ts':[['static','./sharedHostDeferred.js']],
      'packages/engine/dist/web/shared/sharedLayerLedger2D.js':[['static','./sharedHostDeferred.js']],
      'packages/engine/dist/web/shared/sharedLayerLedger2D.d.ts':[['static','./sharedHostDeferred.js']],
    });
    for(const [file,edges]of Object.entries(effectFixtureGraph)){
      const original=existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'';
      const present=[...original.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)].map(match=>match[1]);
      const needed=[...edges];for(const target of present){const index=needed.findIndex(edge=>edge[1]===target);if(index>=0)needed.splice(index,1);}
      write(file,original+'\n'+needed.map(([kind,target],index)=>kind==='dynamic'?'const effectDynamic'+index+'=()=>import('+JSON.stringify(target)+');':'import '+JSON.stringify(target)+';').join('\n')+'\n');
    }
    // Current sequence prerequisites are fixture inputs, never the approval oracle.
    // Copy source/declarations and project only inert imports/exports from emissions.
    // The unchanged checker and fixed negative cases independently enforce names and edges.
    function currentSequencePolicyOwner(file){
      const original=readFileSync(path.join(repository,file),'utf8');
      if(!file.endsWith('.js')){write(file,original);return;}
      const clean=original.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
      for(const match of clean.matchAll(/\bexport\s+([^\n]+)/g))assert.match(match[1],/^(?:\{|\*|(?:async\s+)?function\b)/,'Unsupported inert sequence export: '+file);
      const clauses=[...clean.matchAll(/\b(import|export)\s*(?:\{[^}]+\}\s*from\s*|\*\s*from\s*)?['"]([^'"]+)['"]\s*;?/g)];
      const ports=clauses.map(match=>match[1]==='export'||match[2]==='@egret/contracts/resources'?match[0]:'import '+JSON.stringify(match[2])+';');
      const functions=[...clean.matchAll(/\bexport\s+(?:async\s+)?function\s+(\w+)/g)].map(match=>'export function '+match[1]+"() { throw new Error('Synthetic policy fixture only'); }");
      write(file,ports.join('\n')+'\n'+functions.join('\n')+'\n');
    }
    for(const entry of readdirSync(path.join(repository,'packages/engine/src/animation'),{withFileTypes:true})){
      assert.equal(entry.isFile(),true,'Only regular optional sequence inputs are projected');assert.ok(entry.name.endsWith('.ts'));
      const name=entry.name.slice(0,-3);
      for(const file of ['packages/engine/src/animation/'+name+'.ts','packages/engine/dist/animation/'+name+'.js','packages/engine/dist/animation/'+name+'.d.ts'])currentSequencePolicyOwner(file);
    }
    // Sequence culling measures through the internal stage query helper, so the projected modules include it.
    for(const name of ['content/contentLoader','internal/contentFactoryState','internal/stageQueries'])for(const file of ['packages/engine/src/'+name+'.ts','packages/engine/dist/'+name+'.js','packages/engine/dist/'+name+'.d.ts'])currentSequencePolicyOwner(file);
    write('node_modules/@egret/engine/animation.js',"export * from '../../../packages/engine/dist/animation/index.js';\n");
    if(sequenceMutation){
      const baseline=spawnSync(process.execPath,['tools/check-boundaries.mjs'],{cwd:root,encoding:'utf8'});
      assert.equal(baseline.status,0,'fresh sequence policy baseline: '+baseline.stdout+baseline.stderr);
      const edits={
        'extra-value':['node_modules/@egret/engine/animation.js','export const extraSequence=1;\n'],
        'extra-type':['packages/engine/dist/animation/index.d.ts','\nexport interface ExtraSequence {}\n'],
        'types-value':['packages/engine/dist/animation/types.js','export const badSequenceType=1;\n'],
        'root-type':['packages/engine/dist/index.d.ts','export interface SequenceController {}\n'],
        'root-edge':['packages/engine/src/ProbeSequence.ts',"import './animation/sequenceController.js';\n"],
        'factory-edge':['packages/engine/src/ProbeSequence.ts',"import './internal/sequenceControllerFactoryState.js';\n"],
        'claims-edge':['packages/engine/src/ProbeSequence.ts',"import './sequence/sequenceTargetClaims.js';\n"],
        'host-timer':['packages/engine/src/animation/sequenceController.ts','const badSequenceTimer=setTimeout(()=>{},1);\n'],
      };
      const [file,addition]=edits[sequenceMutation];write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+addition);
    }
    // M15_FIXTURE_SCAFFOLD_END
    if(sharedMutation) {
      const baseline=spawnSync(process.execPath,['tools/check-boundaries.mjs'],{cwd:root,encoding:'utf8'});assert.ifError(baseline.error);
      assert.equal(baseline.status,0,'shared mutation requires complete canonical baseline: '+baseline.stdout+baseline.stderr);
      const edits={
        'root-guard':['packages/engine/dist/index.d.ts','',"export {isSharedMaterial2D} from '@egret/contracts';\n"],
        'wrong-type-owner':['packages/engine/dist/index.d.ts',"export type {SharedMaterialInput2D,SharedMaterial2D} from '@egret/contracts';","export type {SharedMaterialInput2D,SharedMaterial2D} from './SharedMaterial2D.js';"],
        'extra-leaf-type':['packages/contracts/dist/SharedGeometry2D.d.ts','','\nexport interface SharedExtraGeometry {}\n'],
        'extra-leaf-alias':['packages/contracts/dist/SharedGeometry2D.d.ts','','\nexport type { SharedGeometry2D as ExtraSharedGeometry };\n'],
        'mesh-wide-content':['packages/runtime/dist/Mesh2D.d.ts','setContent(textureLease: AssetLease<Texture>, geometry: G): void;','setContent(textureLease: AssetLease<Texture>, geometry: TexturedGeometry2D | SharedGeometry2D): void;'],
        'mesh-wide-getter':['packages/runtime/dist/Mesh2D.d.ts','get geometry(): G | undefined;','get geometry(): TexturedGeometry2D | SharedGeometry2D | undefined;'],
        'shared-private-helper':['packages/engine/dist/index.d.ts','','export interface SharedOwnerSnapshot2D {}\n'],
        'shared-extra-edge':['packages/engine/dist/rendering/packSharedDraws2D.js','',"const extra=()=>import('./packSharedMeshGeometry3D.js');\n"],
        'contained-quad-runtime-edge':['packages/engine/dist/rendering/sharedContainedQuad2D.js','',"import './prepareSharedDraws2D.js';\n"],
        // Runtime layer rules: a value cycle, an import across src and dist, and a dynamic import.
        'runtime-value-cycle':['packages/runtime/dist/displayNodeState.js','',"import './displayNodeState.js';\n"],
        'runtime-layer-cross':['packages/runtime/src/displayNodeState.ts','',"import '../dist/EgretError.js';\n"],
        'runtime-dynamic-import':['packages/runtime/dist/displayNodeState.js','',"const later=()=>import('./EgretError.js');\n"],
        // Engine layer rules: a browser import of a core source, an unlisted lazy import, and a value cycle.
        'engine-layer-cross':['packages/engine/web/ProbeLayer.ts','',"import '../src/Engine.js';\n"],
        'engine-lazy-import':['packages/engine/src/core/startEngine.ts','',"const lazyClock=()=>import('../time/gameClock.js');\n"],
        'engine-value-cycle':['packages/engine/dist/ProbeCycle.js','',"import './ProbeCycle.js';\n"],
      };
      const edit=edits[sharedMutation];assert.ok(edit,'finite M1.3 mutation');const[file,before,after]=edit,original=existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'';
      if(before)assert.equal(original.split(before).length,2,'unique M1.3 mutation anchor');
      write(file,before?original.replace(before,after):original+after);
    }

    const profileMutation = profileLeak || profileModuleLeak || missingTexturedPort || missingProfileFactory || profileRegistryImport || registryMapMutation || registryImporterProbe;
    if (profileMutation) {
      const baseline = spawnSync(process.execPath, ['tools/check-boundaries.mjs'], {cwd:root,encoding:'utf8'});
      assert.ifError(baseline.error);
      assert.equal(baseline.status, 0, `Assigned profile control never reached valid baseline: ${baseline.stdout}${baseline.stderr}`);
      assert.match(baseline.stdout, /Boundary check PASS/);
      if (profileLeak) {
        const file = meshEntryFiles[profileLeak.entry][profileLeak.kind === 'value' ? 0 : 1];
        const addition = profileLeak.kind === 'value' ? `export function ${profileLeak.name}() {}\n` : `export interface ${profileLeak.name} {}\n`;
        write(file, readFileSync(path.join(root,file),'utf8') + addition);
      }
      if (profileModuleLeak) {
        const emittedEntry = profileModuleLeak.entry === 'root' ? 'packages/engine/dist/index.js' : 'packages/runtime/dist/index.js';
        const declarationEntry = meshEntryFiles[profileModuleLeak.entry][1];
        const target = `./${profileModuleLeak.name}.js`;
        const modulePath = path.posix.join(path.posix.dirname(emittedEntry), target);
        write(modulePath, 'export const boundaryPrivateMarker = 1;\n');
        write(modulePath.replace(/\.js$/, '.d.ts'), 'export interface BoundaryPrivateMarker {}\n');
        if (profileModuleLeak.kind === 'type') write(declarationEntry, readFileSync(path.join(root,declarationEntry),'utf8') + `export type {BoundaryPrivateMarker as retainedAuthority} from '${target}';\n`);
        else {
          write(emittedEntry, readFileSync(path.join(root,emittedEntry),'utf8') + `export {boundaryPrivateMarker as retainedAuthority} from '${target}';\n`);
          if (profileModuleLeak.entry === 'root') {
            // Actual root executable facade also resolves the same named module.
            write(`node_modules/@egret/engine/${profileModuleLeak.name}.js`, 'export const boundaryPrivateMarker = 1;\n');
            const file = meshEntryFiles.root[0];
            write(file, readFileSync(path.join(root,file),'utf8') + `export {boundaryPrivateMarker as retainedAuthority} from '${target}';\n`);
          }
        }
      }
      if (missingTexturedPort === 'value') {
        const file = 'packages/runtime/dist/index.js';
        const port = "export {collectSharedFrameContent} from './sharedFrameCapture.js';\n", before = readFileSync(path.join(root,file),'utf8');
        assert.equal(before.split(port).length, 2); write(file, before.replace(port,''));
      }
      if (missingTexturedPort === 'type') {
        const file = 'packages/runtime/dist/index.d.ts';
        const port = "export type {CapturedSharedContent2D} from './sharedFrameCapture.js';\n", before = readFileSync(path.join(root,file),'utf8');
        assert.equal(before.split(port).length, 2); write(file, before.replace(port,''));
      }
      if (missingProfileFactory) {
        const file = meshEntryFiles.root[0];
        write(file, readFileSync(path.join(root,file),'utf8').replace('export function createEngineForProfile() {}\n',''));
      }
      if (profileRegistryImport) {
        write('packages/engine/dist/internal/marker.js', 'export const marker = 1;\n');
        const file = 'packages/engine/dist/internal/texturedFrameState.js';
        write(file, "import {marker} from './marker.js';\n" + readFileSync(path.join(root,file),'utf8'));
      }
      if (registryMapMutation) {
        const file = `packages/${registryMapMutation.packageName}/package.json`;
        const pkg = JSON.parse(readFileSync(path.join(root, file), 'utf8'));
        if (registryMapMutation.remove) delete pkg.imports;
        else pkg.imports = registryMapMutation.imports;
        write(file, pkg);
      }
      if (registryImporterProbe) {
        const file = `packages/engine/${registryImporterProbe}`;
        write(file, "import {readOwnedSharedFrame} from '#egret-textured-frame-state';\nexport const registryProbe = readOwnedSharedFrame;\n");
        // A resolvable package alias is still forbidden from the wrong importer.
        // Only emitted .js fixtures execute here; .ts probes are source-policy only.
        if (registryImporterProbe.endsWith('.js')) {
          const url = pathToFileURL(path.join(root, file)).href;
          const resolution = spawnSync(process.execPath, ['--input-type=module', '--eval', `const probe = await import(${JSON.stringify(url)}); if (typeof probe.registryProbe !== 'function') throw new Error('Synthetic disallowed importer did not resolve registry');`], {cwd:root,encoding:'utf8'});
          assert.ifError(resolution.error);
          assert.equal(resolution.status, 0, `Disallowed synthetic importer was not resolvable: ${resolution.stdout}${resolution.stderr}`);
        }
      }
    }

    if (hitTestMutation) {
      const baseline = spawnSync(process.execPath, ['tools/check-boundaries.mjs'], { cwd: root, encoding: 'utf8' });
      assert.ifError(baseline.error);
      assert.equal(baseline.status, 0, `Assigned HT1 control never reached valid baseline: ${baseline.stdout}${baseline.stderr}`);
      assert.match(baseline.stdout, /Boundary check PASS/);
      const edits = {
        'missing-runtime-options': ['packages/runtime/dist/index.d.ts', "export type {HitTestOptions} from './displayHitTest.js';\n", ''],
        'alias-root-options': ['packages/engine/dist/index.d.ts', 'export type {HitTestOptions}', 'export type {HitTestOptions as PublicOptions}'],
        'value-root-options': ['packages/engine/dist/index.d.ts', 'export type {HitTestOptions}', 'export {HitTestOptions}'],
        'duplicate-root-options': ['packages/engine/dist/index.d.ts', '', "export type {HitTestOptions} from '@egret/runtime';\n"],
        'off-entry-options': ['packages/contracts/dist/index.d.ts', '', 'export interface HitTestOptions {}\n'],
        'alias-private-query': ['packages/runtime/dist/index.d.ts', '', "export type {queryDisplayHit as PublicQuery} from './displayHitTest.js';\n"],
        'alias-private-state': ['packages/engine/dist/index.d.ts', '', "export type {DisplayHitState as PublicState} from './displayHitState.js';\n"],
        'split-root-stage': ['node_modules/@egret/engine/index.js', "export {Stage} from '../../../packages/runtime/dist/Stage.js';\n", 'export class Stage { hitTest(globalX, globalY, options) {} }\n'],
        'missing-getter-declaration': ['packages/runtime/dist/DisplayObject.d.ts', 'get touchEnabled(): boolean;', ''],
        'missing-setter-descriptor': ['packages/runtime/dist/DisplayObject.js', 'set touchEnabled(value) {}', ''],
        'missing-query-declaration': ['packages/runtime/dist/Stage.d.ts', 'hitTest(globalX: number, globalY: number, options?: HitTestOptions): DisplayObject | undefined;', ''],
        'missing-query-descriptor': ['packages/runtime/dist/Stage.js', 'hitTest(globalX, globalY, options) {}', ''],
        'ambient-query-reference': ['packages/runtime/src/displayHitTest.ts', '', '/// <reference lib="dom" />\n'],
        'state-value-backedge': ['packages/runtime/src/displayHitState.ts', '', "import {DisplayObject} from './DisplayObject.js';\n"],
      };
      const mutation = edits[hitTestMutation];
      assert.ok(mutation, `Unknown HT1 policy mutation: ${hitTestMutation}`);
      if (hitTestMutation === 'alias-private-state') {
        // A resolvable same-package declaration alias must reach the new guard,
        // rather than earning rejection from the retained cross-package rule.
        write('packages/engine/dist/displayHitState.d.ts', 'export interface DisplayHitState {}\n');
        write('packages/engine/dist/displayHitState.js', 'export {};\n');
      }
      const [file, before, after] = mutation, original = readFileSync(path.join(root, file), 'utf8');
      if (before !== '') assert.equal(original.split(before).length - 1, 1, `HT1 mutation anchor is not unique: ${hitTestMutation}`);
      write(file, before === '' ? original + after : original.replace(before, after));
    }
    // MI1_MUTATION_BEGIN
    if(mouseInputMutation) {
      assert.equal(readBoundaryChecker(root).hash,checkerHash,'exact MI1 checker fixture copy');
      const baseline=spawnSync(process.execPath,['tools/check-boundaries.mjs'],{cwd:root,encoding:'utf8'});assert.ifError(baseline.error);
      assert.equal(baseline.status,0,'MI1 mutation requires canonical baseline first: '+baseline.stdout+baseline.stderr);assert.match(baseline.stdout,/Boundary check PASS/);
      const edits={
        'button-root-type-leak':['packages/engine/dist/index.d.ts','','export interface BitmapButton {}\n'],
        'button-types-runtime':['packages/engine/dist/input/bitmapButtonTypes.js','','export const ButtonTypeRuntime=1;\n'],
        'button-private-target':['packages/engine/src/ProbeButton.ts','',"import type {BitmapButton} from './input/bitmapButtonTypes.js';\n"],
        'button-core-dom':['packages/engine/src/input/bitmapButton.ts','','const element=document;\n'],
        'button-core-clock':['packages/engine/src/input/bitmapButton.ts','','const clock=Date;\n'],
        'button-wrong-forward':['packages/engine/web/input.ts',"export {createBitmapButton} from '#egret-mouse-input';","export {createBitmapButton} from './input/MouseInput.js';"],
        'extra-runtime':['packages/engine/dist/web/input.js','','export function extraMouseInput() {}\n'],
        'extra-type':['packages/engine/dist/web/input.d.ts','','export interface ExtraMouseInput {}\n'],
        'type-as-value':['packages/engine/dist/web/input.d.ts','export type {MouseInputOptions','export {MouseInputOptions'],
        'wrong-forward':['packages/engine/web/input.ts',"from './input/MouseInput.js'","from './input.js'"],
        'barrel-work':['packages/engine/web/input.ts','','const extraMouseWork=Object.freeze({});\n'],
        'root-type-leak':['packages/engine/dist/index.d.ts','','export interface MouseInputPayload {}\n'],
        'gpu-type-leak':['packages/engine/dist/web/webgpu.d.ts','','export interface MouseInputState {}\n'],
        'engine-assembly-type':['packages/engine/dist/index.d.ts','','export interface DisplayInputOperations {}\n'],
        'types-runtime':['packages/engine/dist/input/mouseInputTypes.js','','export const MouseInputTypeRuntime=1;\n'],
        'browser-extra-import':['packages/engine/web/input/MouseInput.ts','',"import {Scope} from '@egret/runtime';\n"],
        'browser-dynamic-import':['packages/engine/web/input/MouseInput.ts','',"const lazyInput=()=>import('./MouseInput.js');\n"],
        'browser-emitted-src':['packages/engine/web/input/MouseInput.ts',"from '#egret-mouse-input'","from '../../src/mouseInput.js'"],
        'startup-ready':['packages/engine/src/core/startEngine.ts','await host.start?.(); markMouseInputEngineStarted(engine);','markMouseInputEngineStarted(engine); await host.start?.();'],
        'private-type-target':['packages/engine/src/ProbeMouse.ts','',"import type {MouseInput} from './input/mouseInputTypes.js';\n"],
        'private-alias-importer':['packages/engine/web/ProbeMouse.ts','',"import type {MouseInput} from '#egret-mouse-input';\n"],
      };
      const edit=edits[mouseInputMutation];assert.ok(edit,'finite MI1 assigned mutation');const [file,before,after]=edit;
      const original=existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'';
      if(before!=='')assert.equal(original.split(before).length-1,1,'unique MI1 source mutation anchor');
      write(file,before===''?original+after:original.replace(before,after));
    }
    // MI1_MUTATION_END
    if(textInputMutation){
      if(textInputMutation==='play-extra-clause'){
        const baseline=spawnSync(process.execPath,['tools/check-boundaries.mjs'],{cwd:root,encoding:'utf8'});
        assert.ifError(baseline.error);
        assert.equal(baseline.status,0,'Complete Play text editor baseline: '+baseline.stdout+baseline.stderr);
      }
      const edits={
        'escaped-module':['packages/engine/web/ProbeTextInput.ts',"import {createBrowserTextInput} from './text/BrowserTextInput.js';\nvoid createBrowserTextInput;\n"],
        'play-extra-clause':['packages/engine/web/play/playView.ts',"import type {BrowserTextInputOptions} from '../text/BrowserTextInput.js';\n"],
        'extra-export':['packages/engine/web/textInput.ts','export const extra=1;\n'],
        'engine-import':['packages/engine/web/text/BrowserTextInput.ts',"import '../keyboard.js';\n"],
        'timer':['packages/engine/web/text/BrowserTextInput.ts','setTimeout(()=>{},0);\n'],
      };
      const edit=edits[textInputMutation];assert.ok(edit,'finite text input assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(hoverMutation){
      const edits={
        'escaped-browser-module':['packages/engine/web/ProbeHover.ts',"import {createBrowserHoverInput} from './input/BrowserHoverInput.js';\nvoid createBrowserHoverInput;\n"],
        'escaped-core-module':['packages/engine/src/probeHover.ts',"import {createHoverInput} from './input/hoverInput.js';\nvoid createHoverInput;\n"],
        'logical-entry-elsewhere':['packages/engine/web/ProbeHoverEntry.ts',"import {createHoverInput} from '@egret/engine/input/hover';\nvoid createHoverInput;\n"],
        'extra-export':['packages/engine/web/hover.ts','export const extra=1;\n'],
        'extra-core-export':['packages/engine/src/hover.ts','export const extra=1;\n'],
        'private-import':['packages/engine/web/input/BrowserHoverInput.ts',"import '../pointer.js';\n"],
        'timer':['packages/engine/src/input/hoverInput.ts','setTimeout(()=>{},0);\n'],
      };
      const edit=edits[hoverMutation];assert.ok(edit,'finite hover assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(skinMutation){
      const edits={
        'escaped-module':['packages/engine/web/ProbeSkin.ts',"import {createSkinUi} from './skin/ui.js';\nvoid createSkinUi;\n"],
        'extra-export':['packages/engine/web/skin.ts','export const extra=1;\n'],
        'plain-type-name':['packages/engine/web/skin.ts','export interface Button {}\n'],
        'private-import':['packages/engine/web/skin/box.ts',"import '../keyboard.js';\n"],
        'game-as-value':['packages/engine/web/skin/box.ts',"import {createBrowserGame} from '../game.js';\nvoid createBrowserGame;\n"],
        'timer':['packages/engine/web/skin/moves.ts','setTimeout(()=>{},0);\n'],
        'frame-elsewhere':['packages/engine/web/skin/box.ts','void requestAnimationFrame;\n'],
        'request-elsewhere':['packages/engine/web/skin/box.ts','void fetch;\n'],
        'root-type-leak':['packages/engine/dist/index.d.ts','export interface SkinUi {}\n'],
      };
      const edit=edits[skinMutation];assert.ok(edit,'finite skin assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(semanticsMutation){
      const edits={
        'escaped-browser-module':['packages/engine/web/ProbeSemantics.ts',"import {createBrowserSemantics} from './platform/BrowserSemantics.js';\nvoid createBrowserSemantics;\n"],
        'escaped-core-module':['packages/engine/src/probeSemantics.ts',"import {createUiSemantics} from './semantics/semanticTree.js';\nvoid createUiSemantics;\n"],
        'escaped-list-module':['packages/engine/src/probeSemanticList.ts',"import {createUiListSemantics} from './semantics/semanticList.js';\nvoid createUiListSemantics;\n"],
        'timer-in-list':['packages/engine/src/semantics/semanticList.ts','void setTimeout;\n'],
        'tree-entry-elsewhere':['packages/engine/web/ProbeSemanticsEntry.ts',"import type {UiSemantics} from '@egret/engine/ui/semantics';\nexport type Probe=UiSemantics;\n"],
        'extra-export':['packages/engine/web/semantics.ts','export const extra=1;\n'],
        'extra-core-export':['packages/engine/src/semantics.ts','export const extra=1;\n'],
        'private-import':['packages/engine/web/platform/BrowserSemantics.ts',"import '../pointer.js';\n"],
        'timer':['packages/engine/web/platform/BrowserSemantics.ts','setTimeout(()=>{},0);\n'],
        'page-in-tree':['packages/engine/src/semantics/semanticTree.ts','void globalThis.document;\n'],
      };
      const edit=edits[semanticsMutation];assert.ok(edit,'finite semantics assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(audioMutation){
      const edits={
        'escaped-browser-module':['packages/engine/web/ProbeAudio.ts',"import {createBrowserAudio} from './platform/BrowserAudio.js';\nvoid createBrowserAudio;\n"],
        'escaped-core-module':['packages/engine/src/probeAudio.ts',"import {createAudioMixer} from './audio/audioMixer.js';\nvoid createAudioMixer;\n"],
        'mixer-entry-elsewhere':['packages/engine/web/ProbeAudioEntry.ts',"import type {AudioMixer} from '@egret/engine/audio';\nexport type Probe=AudioMixer;\n"],
        'extra-export':['packages/engine/web/audio.ts','export const extra=1;\n'],
        'extra-core-export':['packages/engine/src/audio.ts','export const extra=1;\n'],
        'private-import':['packages/engine/web/platform/BrowserAudio.ts',"import '../pointer.js';\n"],
        'timer':['packages/engine/src/audio/audioMixer.ts','setTimeout(()=>{},0);\n'],
        'request':['packages/engine/web/platform/BrowserAudio.ts','void fetch;\n'],
        'page-in-mixer':['packages/engine/src/audio/audioMixer.ts','void globalThis.document;\n'],
      };
      const edit=edits[audioMutation];assert.ok(edit,'finite sound assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(gamepadMutation){
      const edits={
        'escaped-browser-module':['packages/engine/web/ProbeGamepad.ts',"import {createBrowserGamepadInput} from './input/BrowserGamepadInput.js';\nvoid createBrowserGamepadInput;\n"],
        'escaped-core-module':['packages/engine/src/probeGamepad.ts',"import {createGamepadInput} from './input/gamepadInput.js';\nvoid createGamepadInput;\n"],
        'escaped-keys-module':['packages/engine/src/probeGamepadKeys.ts',"import {bindGamepadKeys} from './input/gamepadKeys.js';\nvoid bindGamepadKeys;\n"],
        'logical-entry-elsewhere':['packages/engine/web/ProbeGamepadEntry.ts',"import type {GamepadInput} from '@egret/engine/input/gamepad';\nexport type Probe=GamepadInput;\n"],
        'extra-export':['packages/engine/web/gamepad.ts','export const extra=1;\n'],
        'extra-core-export':['packages/engine/src/gamepad.ts','export const extra=1;\n'],
        'private-import':['packages/engine/web/input/BrowserGamepadInput.ts',"import '../keyboard.js';\n"],
        'timer':['packages/engine/src/input/gamepadKeys.ts','setTimeout(()=>{},0);\n'],
        'frame':['packages/engine/web/input/BrowserGamepadInput.ts','void requestAnimationFrame;\n'],
        'page-in-input':['packages/engine/src/input/gamepadInput.ts','void globalThis.document;\n'],
      };
      const edit=edits[gamepadMutation];assert.ok(edit,'finite gamepad assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(videoMutation){
      const edits={
        'escaped-core-module':['packages/engine/src/probeVideo.ts',"import {createVideo} from './video/videoPlayer.js';\nvoid createVideo;\n"],
        'extra-core-export':['packages/engine/src/video.ts',"export const extra=1;\n"],
        'private-import':['packages/engine/src/video/videoPlayer.ts',"import './input/pointerInput.js';\n"],
        'timer':['packages/engine/src/video/videoPlayer.ts',"setTimeout(()=>{},0);\n"],
        'page-in-core':['packages/engine/src/video/videoPlayer.ts',"void globalThis.document;\n"],
      };
      const edit=edits[videoMutation];assert.ok(edit,'finite video assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(bitmapfontMutation){
      const edits={
        'escaped-core-module':['packages/engine/src/probeBitmapfont.ts',"import {parseBitmapFont} from './text/bitmapFontParse.js';\nvoid parseBitmapFont;\n"],
        'extra-core-export':['packages/engine/src/bitmapfont.ts',"export const extra=1;\n"],
        'private-import':['packages/engine/src/text/bitmapFontParse.ts',"import './input/pointerInput.js';\n"],
        'timer':['packages/engine/src/text/bitmapFontParse.ts',"setTimeout(()=>{},0);\n"],
        'page-in-core':['packages/engine/src/text/bitmapFontParse.ts',"void globalThis.document;\n"],
      };
      const edit=edits[bitmapfontMutation];assert.ok(edit,'finite bitmapfont assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(physics2dMutation){
      const edits={
        'escaped-core-module':['packages/engine/src/probePhysics2d.ts',"import {createPhysicsWorld} from './physics2d/physics2dWorld.js';\nvoid createPhysicsWorld;\n"],
        'extra-core-export':['packages/engine/src/physics2d.ts',"export const extra=1;\n"],
        'private-import':['packages/engine/src/physics2d/physics2dWorld.ts',"import './input/pointerInput.js';\n"],
        'timer':['packages/engine/src/physics2d/physics2dWorld.ts',"setTimeout(()=>{},0);\n"],
        'page-in-core':['packages/engine/src/physics2d/physics2dWorld.ts',"void globalThis.document;\n"],
      };
      const edit=edits[physics2dMutation];assert.ok(edit,'finite physics2d assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(particlesMutation){
      const edits={
        'escaped-core-module':['packages/engine/src/probeParticles.ts',"import {createParticleEmitter} from './particles/particleEmitter.js';\nvoid createParticleEmitter;\n"],
        'extra-core-export':['packages/engine/src/particles.ts',"export const extra=1;\n"],
        'private-import':['packages/engine/src/particles/particleEmitter.ts',"import './input/pointerInput.js';\n"],
        'timer':['packages/engine/src/particles/particleEmitter.ts',"setTimeout(()=>{},0);\n"],
        'page-in-core':['packages/engine/src/particles/particleEmitter.ts',"void globalThis.document;\n"],
      };
      const edit=edits[particlesMutation];assert.ok(edit,'finite particles assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(tilemapMutation){
      const edits={
        'escaped-core-module':['packages/engine/src/probeTilemap.ts',"import {importTiledMap} from './tilemap/tiledImport.js';\nvoid importTiledMap;\n"],
        'extra-core-export':['packages/engine/src/tilemap.ts',"export const extra=1;\n"],
        'private-import':['packages/engine/src/tilemap/tiledImport.ts',"import './input/pointerInput.js';\n"],
        'timer':['packages/engine/src/tilemap/tiledImport.ts',"setTimeout(()=>{},0);\n"],
        'page-in-core':['packages/engine/src/tilemap/tiledImport.ts',"void globalThis.document;\n"],
      };
      const edit=edits[tilemapMutation];assert.ok(edit,'finite tilemap assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    if(cameraMutation){
      const edits={
        'escaped-core-module':['packages/engine/src/probeCamera.ts',"import {createCamera2D} from './camera/camera2d.js';\nvoid createCamera2D;\n"],
        'extra-core-export':['packages/engine/src/camera.ts',"export const extra=1;\n"],
        'private-import':['packages/engine/src/camera/camera2d.ts',"import './input/pointerInput.js';\n"],
        'timer':['packages/engine/src/camera/camera2d.ts',"setTimeout(()=>{},0);\n"],
        'page-in-core':['packages/engine/src/camera/camera2d.ts',"void globalThis.document;\n"],
      };
      const edit=edits[cameraMutation];assert.ok(edit,'finite camera assigned mutation');const [file,added]=edit;
      write(file,(existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'')+added);
    }
    // SP1-A_POLICY_MUTATION_BEGIN
    if(spineImportMutation){
      const edits={
        'extra-runtime':['node_modules/@egret/project/spine.js','','export const unexpectedSpine=1;\n'],
        'extra-type':['packages/project/dist/spine/index.d.ts','','export type {UnexpectedSpine} from "./types.js";\n'],
        'wrong-forward':['packages/project/src/spine/index.ts',"from './preflight.js'","from './other.js'"],
        'barrel-work':['packages/project/src/spine/index.ts','','const hiddenWork=1;\n'],
        'types-runtime':['packages/project/dist/spine/types.js','','export const hiddenTypeRuntime=1;\n'],
        'private-root-edge':['packages/project/src/SpineProbe.ts','','import type {SpineImportPlan} from "./spine/types.js";\n'],
        'dom-ambient':['packages/project/src/spine/preflight.ts','','const canvas:HTMLCanvasElement=undefined;\n'],
        'host-timer':['packages/project/dist/spine/preflight.js','','setTimeout(()=>{},1);\n'],
      };
      const edit=edits[spineImportMutation];assert.ok(edit,'finite SP1-A control');
      const [file,before,after]=edit,original=existsSync(path.join(root,file))?readFileSync(path.join(root,file),'utf8'):'';
      if(before)assert.equal(original.split(before).length-1,1,'unique SP1-A mutation anchor');
      write(file,before?original.replace(before,after):original+after);
    }
    // SP1-A_POLICY_MUTATION_END
    let meshStateBaseline;
    if (meshStateEmittedValueImport) {
      // The shared capture stub now reaches this state module during facade loading.
      // Resolve the forbidden edge to the same inert singleton before testing policy.
      write('packages/runtime/dist/Mesh2D.js', "export {Mesh2D} from './index.js';\n");
      meshStateBaseline = spawnSync(process.execPath, ['tools/check-boundaries.mjs'], { cwd: root, encoding: 'utf8' });
      assert.ifError(meshStateBaseline.error);
      assert.equal(meshStateBaseline.status, 0, 'Complete Mesh backedge baseline: ' + meshStateBaseline.stdout + meshStateBaseline.stderr);
      const file = 'packages/runtime/dist/meshDisplayState.js';
      write(file, "import {Mesh2D} from './Mesh2D.js';\n" + readFileSync(path.join(root, file), 'utf8'));
    }
    const result = spawnSync(process.execPath, ['tools/check-boundaries.mjs'], { cwd: root, encoding: 'utf8' });
    assert.ifError(result.error);
    if(meshStateBaseline)result.meshStateBaseline=meshStateBaseline;
    run(result);
  } finally {
    const resolved = path.resolve(root);
    assert.ok(resolved.startsWith(ownedParent + path.sep) && path.basename(resolved).startsWith('egret-boundary-policy-'));
    rmSync(resolved, { recursive: true, force: true });
    assert.equal(existsSync(resolved), false);
  }
}

// MI1_POLICY_TESTS_BEGIN
test('MI1 canonical policy baseline preserves every retained facade and exact alias',()=>{
  fixture({imported:'robust-predicates'},result=>{assert.equal(result.status,0,result.stdout+result.stderr);assert.match(result.stdout,/Boundary check PASS/);});
});
for(const [name,reason]of [
  ['button-root-type-leak','MI1: input leaks outside optional entry'],
  ['button-types-runtime','BITMAP_BUTTON: types emitted runtime values'],
  ['button-private-target','MI1: private input target imported outside named paths'],
  ['button-core-dom','host ambient dependency'],
  ['button-core-clock','MI1: input automatic timing dependency'],
  ['button-wrong-forward','MI1: exact optional forwarding mismatch'],
  ['extra-runtime','MI1: exact optional runtime export surface mismatch'],
  ['extra-type','MI1: exact optional export surface mismatch'],
  ['type-as-value','MI1: exact optional export surface mismatch'],
  ['wrong-forward','MI1: exact optional forwarding mismatch'],
  ['barrel-work','MI1: input barrel performs module work'],
  ['root-type-leak','MI1: input leaks outside optional entry'],
  ['gpu-type-leak','webgpu: exact type-only host export surface mismatch'],
  ['engine-assembly-type','MI1: input leaks outside optional entry'],
  ['types-runtime','MI1: input types emitted runtime values'],
  ['browser-extra-import','MI1: exact input module import closure mismatch'],
  ['browser-dynamic-import','MI1: exact input module import closure mismatch'],
  ['browser-emitted-src','MI1: exact input module import closure mismatch'],
  ['startup-ready','MI1: successful startup readiness guard missing'],
  ['private-type-target','MI1: private input target imported outside named paths'],
  ['private-alias-importer','MI1: private mouse input alias imported outside exact browser ports'],
])test('MI1 policy '+name+' requires canonical baseline and assigned refusal',()=>{
  fixture({imported:'robust-predicates',mouseInputMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
// MI1_POLICY_TESTS_END
for(const [name,reason] of [
  ['escaped-module','Text input: implementation module imported outside its entry'],
  ['play-extra-clause','Text input: Play editor exact input clauses mismatch'],
  ['extra-export','Text input: exact browser text input exports mismatch'],
  ['engine-import','Text input: exact graph mismatch'],
  ['timer','Text input: acquired automatic host work'],
])test('text input policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',textInputMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-browser-module','Hover: implementation module imported outside its entry'],
  ['escaped-core-module','Hover: implementation module imported outside its entry'],
  ['logical-entry-elsewhere','Hover: logical hover entry imported outside the named browser module'],
  ['extra-export','Hover: exact entry exports mismatch'],
  ['extra-core-export','Hover: exact entry exports mismatch'],
  ['private-import','Hover: exact graph mismatch'],
  ['timer','Hover: acquired automatic host work'],
])test('hover policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',hoverMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-module','Skin: implementation module imported outside its entry'],
  ['extra-export','Skin: exact entry values mismatch'],
  ['plain-type-name','Skin: a public type is not called Skin'],
  ['private-import','Skin: dependency outside the public entries'],
  ['game-as-value','Skin: dependency outside the public entries'],
  ['timer','Skin: acquired automatic host work'],
  ['frame-elsewhere','Skin: acquired automatic host work'],
  ['request-elsewhere','Skin: acquired automatic host work'],
  ['root-type-leak','Skin: leaked to default/other entry'],
])test('skin policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',skinMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-browser-module','Semantics: implementation module imported outside its entry'],
  ['escaped-core-module','Semantics: implementation module imported outside its entry'],
  ['escaped-list-module','Semantics: implementation module imported outside its entry'],
  ['timer-in-list','Semantics: acquired automatic host work'],
  ['tree-entry-elsewhere','Semantics: tree entry imported outside the named browser module'],
  ['extra-export','Semantics: exact entry exports mismatch'],
  ['extra-core-export','Semantics: exact entry exports mismatch'],
  ['private-import','Semantics: exact graph mismatch'],
  ['timer','Semantics: acquired automatic host work'],
  // The tree is core: the rule that keeps the page out of the core covers it.
  ['page-in-tree','semanticTree.ts: host ambient dependency'],
])test('semantics policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',semanticsMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-browser-module','Audio: implementation module imported outside its entry'],
  ['escaped-core-module','Audio: implementation module imported outside its entry'],
  ['mixer-entry-elsewhere','Audio: mixer entry imported outside the named browser module'],
  ['extra-export','Audio: exact entry exports mismatch'],
  ['extra-core-export','Audio: exact entry exports mismatch'],
  ['private-import','Audio: exact graph mismatch'],
  ['timer','Audio: acquired automatic host work'],
  ['request','Audio: acquired automatic host work'],
  // The mixer is core: the rule that keeps the page out of the core covers it.
  ['page-in-mixer','audioMixer.ts: host ambient dependency'],
])test('sound policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',audioMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-browser-module','Gamepad: implementation module imported outside its entry'],
  ['escaped-core-module','Gamepad: implementation module imported outside its entry'],
  ['escaped-keys-module','Gamepad: implementation module imported outside its entry'],
  ['logical-entry-elsewhere','Gamepad: logical entry imported outside the named browser module'],
  ['extra-export','Gamepad: exact entry exports mismatch'],
  ['extra-core-export','Gamepad: exact entry exports mismatch'],
  ['private-import','Gamepad: exact graph mismatch'],
  ['timer','Gamepad: acquired automatic host work'],
  ['frame','Gamepad: acquired automatic host work'],
])test('gamepad policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',gamepadMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-core-module','Camera: implementation module imported outside its entry'],
  ['extra-core-export','Camera: exact entry exports mismatch'],
  ['private-import','Camera: exact graph mismatch'],
  ['timer','Camera: acquired automatic host work'],
  ['page-in-core','camera2d.ts: host ambient dependency'],
])test('camera policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',cameraMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-core-module','Tilemap: implementation module imported outside its entry'],
  ['extra-core-export','Tilemap: exact entry exports mismatch'],
  ['private-import','Tilemap: exact graph mismatch'],
  ['timer','Tilemap: acquired automatic host work'],
  ['page-in-core','tiledImport.ts: host ambient dependency'],
])test('tilemap policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',tilemapMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-core-module','Particles: implementation module imported outside its entry'],
  ['extra-core-export','Particles: exact entry exports mismatch'],
  ['private-import','Particles: exact graph mismatch'],
  ['timer','Particles: acquired automatic host work'],
  ['page-in-core','particleEmitter.ts: host ambient dependency'],
])test('particles policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',particlesMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-core-module','Physics2d: implementation module imported outside its entry'],
  ['extra-core-export','Physics2d: exact entry exports mismatch'],
  ['private-import','Physics2d: exact graph mismatch'],
  ['timer','Physics2d: acquired automatic host work'],
  ['page-in-core','physics2dWorld.ts: host ambient dependency'],
])test('physics2d policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',physics2dMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-core-module','Bitmapfont: implementation module imported outside its entry'],
  ['extra-core-export','Bitmapfont: exact entry exports mismatch'],
  ['private-import','Bitmapfont: exact graph mismatch'],
  ['timer','Bitmapfont: acquired automatic host work'],
  ['page-in-core','bitmapFontParse.ts: host ambient dependency'],
])test('bitmapfont policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',bitmapfontMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-core-module','Video: implementation module imported outside its entry'],
  ['extra-core-export','Video: exact entry exports mismatch'],
  ['private-import','Video: exact graph mismatch'],
  ['timer','Video: acquired automatic host work'],
  ['page-in-core','videoPlayer.ts: host ambient dependency'],
])test('video policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',videoMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-module','Browser game: implementation module imported outside its entry'],
  ['extra-export','Browser game: exact browser entry exports mismatch'],
  ['implementation-import','Frame loop: implementation module imported outside its entry'],
  ['timer','Browser game: acquired automatic host work'],
  ['layer-escaped-module','Browser game: implementation module imported outside its entry'],
  ['layer-owned-timer','Browser game: acquired automatic host work'],
  ['layer-optional-gl','M14: WebGL2 module imported outside exact optional closure'],
  ['image-queue-escaped-module','Browser game: implementation module imported outside its entry'],
  ['labels-escaped-module','Browser game: implementation module imported outside its entry'],
  ['labels-owned-timer','Browser game: acquired automatic host work'],
  ['textures-escaped-module','Browser game: implementation module imported outside its entry'],
  ['static-graphics-escaped-module','Browser game: implementation module imported outside its entry'],
  ['static-graphics-owned-timer','Browser game: static Graphics acquired unrelated host work'],
  ['static-graphics-unreviewed-lazy','Engine layers: lazy import outside the reviewed list: packages/engine/web/shared/staticGraphicsTexture.ts -> ../../rendering/sharedColor2D.js'],
  ['static-graphics-writer-escape','private detached capture outside named reader'],
  ['static-graphics-host-reader-escape','private detached capture outside named reader'],
  ['screen-fit-escaped-module','Browser game: implementation module imported outside its entry'],
  ['screen-fit-owned-timer','Browser game: acquired automatic host work'],
  ['density-escaped-module','Browser game: implementation module imported outside its entry'],
  ['orientation-escaped-module','Browser game: implementation module imported outside its entry'],
  ['orientation-owned-timer','Browser game: acquired automatic host work'],
  ['orientation-second-look','Browser game: the look for the end of typing changed'],
  ['canvas-turn-escaped-module','Browser game: implementation module imported outside its entry'],
  ['canvas-turn-owned-timer','Browser game: acquired automatic host work'],
  ['frame-usage-escaped-module','Browser game: implementation module imported outside its entry'],
  ['frame-usage-owned-timer','Browser game: acquired automatic host work'],
  ['overlay-reporter-escaped-module','Semantics: implementation module imported outside its entry'],
  ['screen-clip-escaped-module','Semantics: implementation module imported outside its entry'],
  ['screen-clip-owned-timer','Overlay screen reporter: acquired automatic host work'],
  ['native-control-report-escaped-module','Semantics: implementation module imported outside its entry'],
  ['overlay-wrong-gl-runtime','M14: WebGL2 module imported outside exact optional closure'],
  ['browser-wrong-gl-static','M14: WebGL2 module imported outside exact optional closure'],
])test('browser game policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',gameMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
for(const [name,reason] of [
  ['escaped-module','Frame loop: implementation module imported outside its entry'],
  ['extra-export','Frame loop: exact browser entry exports mismatch'],
  ['engine-import','Frame loop: exact graph mismatch'],
  ['timer','Frame loop: acquired automatic host work'],
])test('frame loop policy '+name+' is refused for its own reason',()=>{
  fixture({imported:'robust-predicates',loopMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});
test('gamepad policy page-in-input is refused by the rule that keeps the page out of the core',()=>{
  const [name,reason]=['page-in-input','gamepadInput.ts: host ambient dependency'];
  fixture({imported:'robust-predicates',gamepadMutation:name},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);});
});

// Run this focused positive gate first, before the retained suite and controls.
test('canonical boundary policy baseline admits every retained surface',()=>{
  fixture({imported:'robust-predicates'},result=>{assert.equal(result.status,0,result.stdout+result.stderr);assert.match(result.stdout,/Boundary check PASS/);});
});

test('cached-layer facade requires current erased types in source and declaration',()=>{
  for (const [suffix,file] of [['.ts','packages/engine/web/webgl2.ts'],['.d.ts','packages/engine/dist/web/webgl2.d.ts']]) {
    fixture({ imported:'robust-predicates', missingCachedLayerTypes:suffix }, result=>{
      assert.equal(result.status,1,result.stdout+result.stderr);
      assert.ok(result.stderr.includes('M14: exact WebGL2 forwarding/type erasure mismatch: '+file),result.stderr);
    });
  }
});

test('cached-layer light requires its erased type on the optional WebGL2 facade',()=>{
  for (const [suffix,file] of [['.ts','packages/engine/web/webgl2.ts'],['.d.ts','packages/engine/dist/web/webgl2.d.ts']]) {
    fixture({ imported:'robust-predicates', missingCachedLayerEffectType:suffix }, result=>{
      assert.equal(result.status,1,result.stdout+result.stderr);
      assert.ok(result.stderr.includes('M14: exact WebGL2 forwarding/type erasure mismatch: '+file),result.stderr);
    });
  }
});

test('boundary checker admits the exact external root only in engine rendering', t => {
  t.diagnostic(`Unmodified checker SHA256 ${checkerHash}; generated minimal workspace, synthetic resolution facades, guarded cleanup.`);
  fixture({ imported: 'robust-predicates' }, result => {
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Boundary check PASS/);
  });
  for (const subtree of ['engine/src', 'engine/web', 'runtime/src']) fixture({ imported: 'robust-predicates', subtree }, result => {
    assert.equal(result.status, 1);
    assert.match(result.stderr, /unapproved\/deep package import robust-predicates/);
  });
});
test('boundary checker rejects a resolvable deep dependency import', () => {
  fixture({ imported: 'robust-predicates/esm/orient2d.js' }, result => {
    assert.equal(result.status, 1);
    assert.match(result.stderr, /unapproved\/deep package import robust-predicates\/esm\/orient2d\.js/);
  });
});
for (const declared of [true, false]) test(`boundary checker rejects resolvable inherited constructor in ${declared ? 'dependency' : 'import'} guard`, () => {
  fixture({ imported: 'constructor', declared }, result => {
    assert.equal(result.status, 1, `resolvable constructor unexpectedly accepted: ${result.stdout}`);
    assert.match(result.stderr, declared ? /engine: dependency DAG mismatch/ : /unapproved\/deep package import constructor/);
  });
});

test('synthetic missing image export rejects for the assigned executable surface reason',()=>{
  fixture({imported:'robust-predicates',missingImageExport:true},result=>{
    assert.equal(result.status,1,result.stdout+result.stderr);
    assert.match(result.stderr,/contracts: executable image\/geometry export surface mismatch/);
  });
});

for (const name of ['createTexturedGeometry2D','isTexturedGeometry2D']) test(`synthetic missing geometry value ${name} rejects its executable surface`,()=>{
  fixture({imported:'robust-predicates',missingGeometryExport:name},result=>{
    assert.equal(result.status,1,result.stdout+result.stderr);
    assert.match(result.stderr,/contracts: executable image\/geometry export surface mismatch/);
  });
});
for (const name of ['TexturedFloatArray2D','TexturedIndexArray2D','TexturedGeometry2DInput','TexturedGeometry2D']) test(`synthetic missing geometry type ${name} rejects its declaration surface`,()=>{
  fixture({imported:'robust-predicates',missingGeometryType:name},result=>{
    assert.equal(result.status,1,result.stdout+result.stderr);
    assert.ok(result.stderr.includes('contracts: geometry type-only export mismatch: '+name));
  });
});

test('synthetic Mesh facade admits the identical runtime singleton',()=>{
  fixture({imported:'robust-predicates'},result=>{
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/Boundary check PASS/);
  });
});
for (const missingMesh of ['runtime','root']) test(`synthetic missing ${missingMesh} Mesh value rejects its singleton requirement`,()=>{
  fixture({imported:'robust-predicates',missingMesh},result=>{
    assert.equal(result.status,1,result.stdout+result.stderr);
    assert.ok(result.stderr.includes(missingMesh+': public Mesh2D singleton missing'));
  });
});
test('synthetic split Mesh constructors reject runtime identity mismatch',()=>{
  fixture({imported:'robust-predicates',splitMesh:true},result=>{
    assert.equal(result.status,1,result.stdout+result.stderr);
    assert.match(result.stderr,/root: Mesh2D runtime identity mismatch/);
  });
});
for (const entry of ['contracts','root','runtime','webgpu']) {
  for (const [kind,name] of [['value','readMeshState'],['type','MeshCaptureState']]) test(`synthetic ${entry} Mesh ${kind} leak ${name} rejects private authority`,()=>{
    fixture({imported:'robust-predicates',meshLeak:{entry,kind,name}},result=>{
      assert.equal(result.status,1,result.stdout+result.stderr);
      assert.ok(result.stderr.includes(entry+': private Mesh authority leaked: '+name));
    });
  });
}
for (const entry of ['root','runtime']) {
  for (const name of ['hasMeshState','writeMeshState']) test(`synthetic ${entry} Mesh value leak ${name} rejects private authority`,()=>{
    fixture({imported:'robust-predicates',meshLeak:{entry,kind:'value',name}},result=>{
      assert.equal(result.status,1,result.stdout+result.stderr);
      assert.ok(result.stderr.includes(entry+': private Mesh authority leaked: '+name));
    });
  });
  test(`synthetic ${entry} Mesh state module re-export rejects private module`,()=>{
    fixture({imported:'robust-predicates',meshModuleLeak:entry},result=>{
      assert.equal(result.status,1,result.stdout+result.stderr);
      assert.ok(result.stderr.includes(entry+': private Mesh state module leaked'));
    });
  });
}
for (const entry of ['contracts','webgpu']) test(`synthetic Mesh value on ${entry} rejects its exact public entry`,()=>{
  fixture({imported:'robust-predicates',meshWrongEntry:entry},result=>{
    assert.equal(result.status,1,result.stdout+result.stderr);
    assert.ok(result.stderr.includes(entry+': public Mesh2D value belongs only to runtime/root'));
  });
});
test('synthetic Mesh state source value import rejects the type-only seam',()=>{
  fixture({imported:'robust-predicates',meshStateSourceValueImport:true},result=>{
    assert.equal(result.status,1,result.stdout+result.stderr);
    assert.match(result.stderr,/runtime: Mesh state source imports must be type-only/);
  });
});
test('synthetic Mesh state emitted import rejects the value backedge',()=>{
  fixture({imported:'robust-predicates',meshStateEmittedValueImport:true},result=>{
    assert.equal(result.meshStateBaseline.status,0,'fresh complete baseline before the backedge');
    assert.equal(result.status,1,result.stdout+result.stderr);
    assert.match(result.stderr,/runtime: Mesh state emitted value import\/backedge/);
    assert.doesNotMatch(result.stderr,/ERR_MODULE_NOT_FOUND/);
  });
});

// Task 5 controls. fixture admits a fresh baseline before each new mutation.
// Root must run these with the old checker before applying the checker snippets.
test('profile boundary valid executable and declaration baseline passes', () => {
  fixture({imported:'robust-predicates'}, result => {
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /Boundary check PASS/);
  });
});
const profilePrivateNames = ['registerSharedFrame', 'readOwnedSharedFrame', 'sharedRenderFrame2DBrand', 'CapturedEngineFramePorts', 'startEngine', 'referencedTuples', 'flattenClips', 'readMeshCaptureImage', 'observeRejectedRenderResult'];
for (const entry of ['contracts', 'root', 'runtime', 'webgpu']) for (const name of profilePrivateNames) for (const kind of ['value', 'type']) test(`profile boundary ${entry} ${kind} leak ${name} rejects exact private reason`, () => {
  fixture({imported:'robust-predicates',profileLeak:{entry,name,kind}}, result => {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.ok(result.stderr.includes(`${entry}: private textured-frame authority leaked: ${name}`), result.stderr);
  });
});
for (const entry of ['contracts', 'root', 'webgpu']) for (const name of ['collectSharedFrameContent', 'CapturedSharedContent2D']) for (const kind of ['value', 'type']) test(`profile boundary ${entry} ${kind} workspace leak ${name} rejects exact private reason`, () => {
  fixture({imported:'robust-predicates',profileLeak:{entry,name,kind}}, result => {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.ok(result.stderr.includes(`${entry}: textured-frame workspace port leaked: ${name}`), result.stderr);
  });
});
for (const entry of ['root', 'runtime']) for (const name of ['texturedFrameState', 'meshCaptureSnapshot']) for (const kind of ['emitted', 'type']) test(`profile boundary ${entry} ${kind} module leak ${name} rejects exact private reason`, () => {
  fixture({imported:'robust-predicates',profileModuleLeak:{entry,name,kind}}, result => {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.ok(result.stderr.includes(`${entry}: private textured-frame module leaked: ${name}`), result.stderr);
  });
});
for (const missingTexturedPort of ['value', 'type']) test(`profile boundary missing runtime ${missingTexturedPort} port rejects exact requirement`, () => {
  fixture({imported:'robust-predicates',missingTexturedPort}, result => {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.ok(result.stderr.includes('runtime: low-level capture port missing'), result.stderr);
  });
});
test('profile boundary missing root factory rejects exact executable surface', () => {
  fixture({imported:'robust-predicates',missingProfileFactory:true}, result => {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.ok(result.stderr.includes('root: executable textured-frame export surface mismatch'), result.stderr);
  });
});
test('profile boundary completed-frame registry import rejects exact erased seam', () => {
  fixture({imported:'robust-predicates',profileRegistryImport:true}, result => {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.ok(result.stderr.includes('engine: completed-frame registry emitted import/backedge'), result.stderr);
  });
});

test('private package alias permits only exact targets and host importers', async t => {
  t.diagnostic(`S02 copies the unmodified first-party checker ${checkerHash}; fixture modules are synthetic policy inputs only.`);
  await t.test('exact package map and two source/emitted host importers are admitted', () => {
    fixture({imported:'robust-predicates',registryLegitimateHosts:true}, result => {
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.match(result.stdout, /Boundary check PASS/);
    });
  });
  const exactTarget = {types:'./dist/internal/texturedFrameState.d.ts',import:'./dist/internal/texturedFrameState.js'};
  const mutations = [
    {label:'missing engine map',packageName:'engine',remove:true},
    {label:'empty engine map',packageName:'engine',imports:{}},
    {label:'misspelled private key',packageName:'engine',imports:{'#egret-textured-frame-states':exactTarget}},
    {label:'extra private key',packageName:'engine',imports:{'#egret-textured-frame-state':exactTarget,'#egret-extra':exactTarget}},
    {label:'altered types target points at existing declaration',packageName:'engine',imports:{'#egret-textured-frame-state':{types:'./dist/index.d.ts',import:exactTarget.import}}},
    {label:'altered import target points at existing emitted file',packageName:'engine',imports:{'#egret-textured-frame-state':{types:exactTarget.types,import:'./dist/index.js'}}},
    {label:'extra condition',packageName:'engine',imports:{'#egret-textured-frame-state':{...exactTarget,default:exactTarget.import}}},
    {label:'string target omits exact conditions',packageName:'engine',imports:{'#egret-textured-frame-state':exactTarget.import}},
    {label:'private mapping on another package',packageName:'runtime',imports:{'#egret-textured-frame-state':exactTarget}},
  ];
  for (const mutation of mutations) await t.test(mutation.label, () => {
    fixture({imported:'robust-predicates',registryLegitimateHosts:true,registryMapMutation:mutation}, result => {
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.ok(result.stderr.includes(mutation.packageName === 'engine' ? 'engine: private textured registry mapping mismatch' : 'runtime: unexpected private import mapping'), result.stderr);
    });
  });
  for (const importer of ['src/ProbePrivate.ts','web/OtherHost.ts','rendering/ProbePrivate.ts','dist/ProbePrivate.js','dist/web/OtherHost.js']) await t.test(`resolvable exact alias is refused from ${importer}`, () => {
    fixture({imported:'robust-predicates',registryLegitimateHosts:true,registryImporterProbe:importer}, result => {
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.ok(result.stderr.includes('private textured registry import outside approved adapters'), result.stderr);
      assert.ok(result.stderr.includes(importer.replaceAll('/', path.sep)), result.stderr);
    });
  });
});

test('HT1 admits only erased root/runtime options and the finite display class members', async t => {
  t.diagnostic(`HT1 copies the first-party checker ${checkerHash}; inert synthetic classes prove policy only.`);
  await t.test('complete inert surfaces reach the retained checker PASS', () => {
    fixture({ imported: 'robust-predicates' }, result => {
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.match(result.stdout, /Boundary check PASS/);
    });
  });
  const mutants = [
    ['missing-runtime-options', 'runtime: exact hit-test type-only facade mismatch'],
    ['alias-root-options', 'root: exact hit-test type-only facade mismatch'],
    ['value-root-options', 'root: exact hit-test type-only facade mismatch'],
    ['duplicate-root-options', 'root: exact hit-test type-only facade mismatch'],
    ['off-entry-options', 'contracts: root/runtime-only hit-test options leaked'],
    ['alias-private-query', 'runtime: exact hit-test type-only facade mismatch'],
    ['alias-private-state', 'root: private hit-test authority leaked: DisplayHitState'],
    ['split-root-stage', 'root: hit-test class identity mismatch: Stage'],
    ['missing-getter-declaration', 'runtime: hit-test DisplayObject.touchEnabled declaration mismatch'],
    ['missing-setter-descriptor', 'runtime: hit-test DisplayObject.touchEnabled accessor mismatch'],
    ['missing-query-declaration', 'runtime: Stage.hitTest declaration mismatch'],
    ['missing-query-descriptor', 'runtime: Stage-only hit-test method mismatch'],
    ['ambient-query-reference', 'packages/runtime/src/displayHitTest.ts: hit-test host ambient dependency'],
    ['state-value-backedge', 'packages/runtime/src/displayHitState.ts: hit-test display class value backedge'],
  ];
  for (const [mutation, refusal] of mutants) await t.test(mutation, () => {
    fixture({ imported: 'robust-predicates', hitTestMutation: mutation }, result => {
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.ok(result.stderr.includes(refusal), result.stderr);
    });
  });
});

// SP1_A_POLICY_TESTS_BEGIN
test('SP1-A exact optional policy baseline preserves retained root',()=>{
  fixture({imported:'robust-predicates'},r=>{assert.equal(r.status,0,r.stdout+r.stderr);assert.match(r.stdout,/Boundary check PASS/);});
});
for(const [name,reason]of [
  ['extra-runtime','SP1-A: exact optional runtime exports mismatch'],
  ['extra-type','SP1-A: exact optional declaration forwarding mismatch'],
  ['wrong-forward','SP1-A: exact optional declaration forwarding mismatch'],
  ['barrel-work','SP1-A: exact optional declaration forwarding mismatch'],
  ['types-runtime','SP1-A: types module emitted runtime values'],
  ['private-root-edge','SP1-A: optional subtree imported outside its entry'],
  ['dom-ambient','host ambient dependency'],
  ['host-timer','SP1-A: optional planning entry requests a host'],
])test('SP1-A policy '+name+' requires fresh complete baseline then exact refusal',()=>{
  fixture({imported:'robust-predicates'},r=>{assert.equal(r.status,0,r.stdout+r.stderr);assert.match(r.stdout,/Boundary check PASS/);});
  fixture({imported:'robust-predicates',spineImportMutation:name},r=>{assert.equal(r.status,1,r.stdout+r.stderr);assert.ok(r.stderr.includes(reason),r.stderr);});
});
// SP1_A_POLICY_TESTS_END

// M1.3 finite policy controls do not replace genuine shared capture/Host tests.
for(const [name,reason]of [
  ['root-guard','M13: shared brand guard leaked outside contracts'],
  ['wrong-type-owner','M13: canonical shared forwarding mismatch'],
  ['extra-leaf-type','M13: exact shared contract leaf mismatch'],
  ['extra-leaf-alias','M13: exact shared contract leaf mismatch'],
  ['mesh-wide-content','M13: Mesh2D canonical generic contract mismatch'],
  ['mesh-wide-getter','M13: Mesh2D canonical generic contract mismatch'],
  ['shared-private-helper','M13: private shared helper leaked'],
  ['shared-extra-edge','S3D1: scene entry imported outside approved closure'],
  ['contained-quad-runtime-edge','S3D1: scene entry imported outside approved closure: packages/engine/dist/rendering/sharedContainedQuad2D.js'],
])test('M1.3 policy '+name+' requires healthy baseline and assigned refusal',()=>{
  fixture({imported:'robust-predicates',sharedMutation:name},result=>{
    assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);
  });
});
// Runtime imports, and engine imports outside the GPU Host and rendering closures, follow layer rules.
for(const [name,reason]of [
  ['runtime-value-cycle','Runtime layers: value import cycle: packages/runtime/dist/displayNodeState.js -> packages/runtime/dist/displayNodeState.js'],
  ['runtime-layer-cross','Runtime layers: import leaves its layer: packages/runtime/src/displayNodeState.ts ../dist/EgretError.js'],
  ['runtime-dynamic-import','Runtime layers: dynamic import: packages/runtime/dist/displayNodeState.js'],
  ['engine-layer-cross','Engine layers: import leaves its layer: packages/engine/web/ProbeLayer.ts ../src/Engine.js'],
  ['engine-lazy-import','Engine layers: lazy import outside the reviewed list: packages/engine/src/core/startEngine.ts -> ../time/gameClock.js'],
  ['engine-value-cycle','Engine layers: value import cycle: packages/engine/dist/ProbeCycle.js -> packages/engine/dist/ProbeCycle.js'],
])test('Layer policy '+name+' requires healthy baseline and assigned refusal',()=>{
  fixture({imported:'robust-predicates',sharedMutation:name},result=>{
    assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(reason),result.stderr);
  });
});

for(const [mutation,refusal]of [["extra-value","M2.2: exact optional sequence values mismatch"],["extra-type","M2.2: exact optional sequence facade mismatch"],["types-value","M2.2: sequence types acquired runtime values"],["root-type","M2.2: sequence authority leaked outside optional entry"],["root-edge","M2.2: default engine acquired optional sequence logic"],["factory-edge","M2.2: private sequence factory imported outside named modules"],["claims-edge","M2.2: private sequence claims imported outside named modules"],["host-timer","M2.2: sequence controller acquired automatic host work"]])test('M2.2 sequence policy '+mutation+' retains exact refusal',()=>{fixture({imported:'robust-predicates',sequenceMutation:mutation},result=>{assert.equal(result.status,1,result.stdout+result.stderr);assert.ok(result.stderr.includes(refusal),result.stderr);});});
