// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import {validateSharedGameCapabilities} from './shared-game-capabilities.mjs';

const shared = ['assets','input.touch','storage','audio','ui','ui.glyphs','ui.text','ui.views','ui.confirm','ui.dragAndDrop','ui.alphaMask','ui.affineClip','ui.spineTintScreen','ui.groupErase','ui.staticLayers','ui.staticLayersWorldHud','ui.srgbBlend','images','world3d',
  'world3d.skinning','world3d.residentGeometry','world3d.streamGeometry','world3d.instancing','world3d.mixedMaterials','world3d.composable','world3d.composableLighting','world3d.composableShadows','world3d.composablePbrMaps','world3d.composableParticles','world3d.composableReflection','world3d.composablePost','world3d.composableSamplers','world3d.composableAdvancedTransparency','world3d.composableTiledLights','world3d.composableSsao','world3d.composableLargeInstances','world3d.composableHdrInstances','world3d.compressedEtc2','world3d.segmentedGeometry','world3d.composableIbl','world3d.composableAdvancedShadows','world3d.composableUvTransform','world3d.composableBillboards','world3d.composableLinearFog','world3d.composableSkyCube','world3d.composableWater','world3d.composableThinTransmission'];
const androidEffects = ['world3d.advanced','world3d.transparent','world3d.customFragment','world3d.planarReflection'];
const targets = ['android','ios','harmonyos','openharmony-api20'];
const maxRequired = 64;
const maxFindings = 128;
const sort = (a,b) => a < b ? -1 : a > b ? 1 : 0;

/** A native cadence request is optional; it never overrides a device's refresh capability. */
export function readNativeFrameRate(value) {
  if(value===undefined)return undefined;
  if(![30,60,90,120].includes(value))throw new TypeError('nativeFrameRate must be 30, 60, 90 or 120');
  return value;
}

const nativeSenses = ['vibrate','motion','location'];
const locationWords = '游戏在您玩的时候读取手机的位置，只用于需要位置的玩法。 The game reads the location of your phone while you play, only for the parts that need it.';

/**
 * What a game uses of its phone. A package asks the system for these permissions and no others. The system shows
 * `locationPurpose` when it asks the user for the location.
 */
export function readNativeSenses({nativeSenses:senses = [], locationPurpose}) {
  if (!Array.isArray(senses) || senses.some(name => !nativeSenses.includes(name)) || new Set(senses).size !== senses.length)
    throw new TypeError('nativeSenses must be a list of vibrate, motion and location');
  if (!senses.includes('location')) {
    if (locationPurpose !== undefined) throw new TypeError('locationPurpose needs location in nativeSenses');
    return {senses};
  }
  const purpose = locationPurpose ?? locationWords;
  // A dollar sign would be a variable of a build.
  if (typeof purpose !== 'string' || !purpose.trim() || purpose.length > 200 || /[\x00-\x1f\x7f$\u2028\u2029]/.test(purpose))
    throw new TypeError('locationPurpose must be one line of up to 200 characters without a dollar sign');
  return {senses, locationPurpose:purpose};
}

function requirementList(values) {
  if (!Array.isArray(values) || values.length > maxRequired ||
      values.some(value => typeof value !== 'string' || !/^[a-zA-Z][a-zA-Z0-9.]{0,63}$/.test(value)) ||
      new Set(values).size !== values.length)
    throw Error('nativeCapabilities.required must be a bounded, unique list of capability IDs');
  return [...values].sort(sort);
}

/** Only a manifest that declares requirements opts into refusal; old projects are unchanged. */
export function readNativeCapabilityRequirements(value) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== 1 || !Object.hasOwn(value, 'required'))
    throw Error('nativeCapabilities must contain the required capability list');
  return requirementList(value.required);
}

function targetProfile(target, networkEnabled, advancedWorld3D, v8Profile,windowControlsEnabled,senses) {
  if (!targets.includes(target)) throw Error('Unknown native capability target: '+target);
  if (typeof networkEnabled !== 'boolean' || typeof advancedWorld3D !== 'boolean'||typeof windowControlsEnabled!=='boolean') throw Error('Invalid native capability profile flags');
  if (networkEnabled && target === 'openharmony-api20')
    throw Error('Network provider is unavailable for '+target);
  const android = target === 'android';
  if(windowControlsEnabled&&!android)throw Error('Standalone window controls require Android');
  if (!['standard','trimmed'].includes(v8Profile)) throw Error('Unknown embedded V8 capability profile');
  const harmony = target === 'harmonyos' || target === 'openharmony-api20';
  // This describes the capabilities admitted by the selected source exporter
  // and renderer profile, not a measurement of a third-party AAR or device.
  const profile = {
    platform: target,
    scriptHost: android ? 'embedded-V8/'+v8Profile : harmony ? 'JSVM' : 'JavaScriptCore',
    renderer: target === 'ios' ? 'Metal' : 'GLES3',
    networkEnabled,
    advancedWorld3D: android || (harmony && advancedWorld3D),
    nativeWorldVersion: android ? 10 : 0,
    instancingVersion:1,
    mixedMaterialsVersion:1,
    composableVersion:20,waterRequiresPost:target==='ios',thinTransmissionRequiresPost:target==='ios',
    composableGlslHooksVersion:android||harmony?1:0,composableMetalHooksVersion:target==='ios'?1:0,composableMetalPostVersion:target==='ios'?1:0,
    projectMaskVersion:1,projectFrameVersion:9,projectClipVersion:1,projectTintVersion:2,projectShaderVersion:1,projectLayerVersion:2,projectSrgbBlendVersion:1,
    compressedEtc2Version:1,compressedEtc2DeviceConditional:target==='ios',
    segmentedGeometryVersion:1,...(windowControlsEnabled&&{windowControlsEnabled:true})
  };
  const available = [...shared];
  available.push('host.keepAwake','host.textEditor','host.textEditorValue',...(android||harmony?['host.textEditorPassword']:[]));
  available.push('ui.customShader2D');
  if(android||harmony)available.push('world3d.composableGlslHooks','world3d.nativeProgramPrewarm','audio.nativeDynamics');
  if(target!=='ios')available.push('world3d.composableCustomPost','world3d.composableSceneScale');
  else available.push('world3d.composableMetalHooks','world3d.composableMetalPost');
  if (android) available.push(...androidEffects,'host.canvas2d','audio.gamePause',...(windowControlsEnabled?['host.windowControls','input.keyboard']:[]));
  else if (harmony && advancedWorld3D) available.push('world3d.advanced');
  if (networkEnabled) available.push('network');
  available.push(...senses.map(name => 'host.'+name));
  return {profile, available:[...validateSharedGameCapabilities(available)].sort(sort)};
}

// esbuild input keys are relative to absWorkingDir unless a plugin names an
// input otherwise. Findings are for diagnosis only; no path grants file access.
// Never put customer absolute source paths into a distributable package report.
function fileLabel(value, projectRoot, workspaceRoot, workingDirectory) {
  const normalized = String(value).replaceAll('\\','/');
  if (!projectRoot && !workspaceRoot) return normalized;
  if (/^[a-z][a-z0-9-]+:/i.test(normalized) && !/^[a-z]:\//i.test(normalized)) return normalized;
  const api = /^[a-z]:\//i.test(normalized) || /^[a-z]:[\\/]/i.test(workingDirectory) ? path.win32 : path;
  const physical = api.resolve(workingDirectory, normalized);
  for (const [owner,prefix] of [[projectRoot,'project'],[workspaceRoot,'workspace']]) {
    if (!owner) continue;
    const rel = api.relative(api.resolve(owner),physical);
    if (!api.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..'+api.sep))
      return prefix+'/'+rel.replaceAll('\\','/');
  }
  return 'external/'+api.basename(physical);
}

function isBrowserOnly(specifier, resolved) {
  return /^@egret\/engine\/(?:play$|web(?:gpu|gl2)?(?:\/|$))/.test(specifier) ||
    /^@egret\/(?:2d|3d)$/.test(specifier) ||
    /^@egret\/android-play3d-session$/.test(specifier) ||
    // Custom shaders are of the page's part of the engine and touch no page: a player builds them.
    /(?:^|\/)packages\/engine\/dist\/web\/(?!shader2d(?:\.js$|\/))/.test(resolved);
}

/**
 * Static pre-export report for the assembled import graph. Unsupported imports
 * are known browser-host entry points, not guesses about names in source text.
 * Imported code rejected here may be tree-shaken; that does not make it a sound
 * host-independent dependency. For opaque copied bundles we warn, not assert.
 */
export function analyzeGameCapabilities({
  target, required=[], metafile, networkEnabled=false, advancedWorld3D=false, v8Profile='trimmed', enforced=false,windowControlsEnabled=false,senses=[],
  projectRoot, workspaceRoot, workingDirectory=process.cwd()
}) {
  const requiredIds = requirementList(required);
  const {profile,available} = targetProfile(target,networkEnabled,advancedWorld3D,v8Profile,windowControlsEnabled,senses);
  const unsupportedRequirements = requiredIds.filter(id => !available.includes(id)||(id==='ui.srgbBlend'&&(requiredIds.includes('ui.staticLayers')||(requiredIds.includes('world3d')&&!requiredIds.includes('world3d.composable'))))||(id==='ui.staticLayers'&&requiredIds.includes('world3d')&&!requiredIds.includes('ui.staticLayersWorldHud'))||(id==='ui.staticLayersWorldHud'&&(!requiredIds.includes('ui.staticLayers')||!requiredIds.includes('world3d.composable'))));
  const unsupportedImports=[], potentialBrowserBundles=[];
  let unsupportedImportCount=0, potentialBrowserBundleCount=0;
  const inputs = metafile?.inputs;
  if (!inputs || typeof inputs !== 'object') throw Error('A resolved esbuild import graph is required for a capability report');
  const label=value => fileLabel(value,projectRoot,workspaceRoot,workingDirectory);
  for (const [input, record] of Object.entries(inputs).sort(([a],[b]) => sort(label(a),label(b)))) {
    const importer=label(input);
    for (const edge of [...(record.imports ?? [])].sort((a,b)=>sort(a.original ?? a.path,b.original ?? b.path))) {
      const source=edge.original ?? edge.path;
      const relative = typeof source==='string' && !path.isAbsolute(source) && !path.win32.isAbsolute(source);
      const specifier=relative ? source.replaceAll('\\','/') : label(source);
      const resolved=label(edge.path);
      const finding={importer,specifier,resolved,kind:edge.kind};
      // The exported session wrapper deliberately admits one host-injected API.
      // Its internal engine imports are implementation edges, not the game's
      // use of a browser entry. A direct import from game code is still refused.
      const adapterInternal = /^workspace\/packages\/engine\/dist\//.test(importer) ||
        (importer === 'workspace/runtime-sdk/project/native-world3d-helpers.mjs' &&
          ['screen.js','world3d/app3D.js','world3d/post3D.js','world3d/textureStreaming3D.js'].some(name=>resolved==='workspace/packages/engine/dist/web/'+name)) ||
        (importer === 'workspace/runtime-sdk/project/native-play3d-session.mjs' &&
          ['play.js','gestures.js','screen.js','skin.js','gamepad.js','kit.js','loop.js',
            ...['BrowserPlay3D','FollowControls3D','OrbitControls3D','TransformControls3D','app3D','frameTrace3D','post3D','regionStream3D','regionHandoff3D',
              'postExposure3D','postLut3D','postMotionBlur3D','postReflections3D','temporal3D']
              .map(name=>'world3d/'+name+'.js')].some(name=>resolved==='workspace/packages/engine/dist/web/'+name));
      if (!adapterInternal && isBrowserOnly(specifier,resolved)) {
        unsupportedImportCount++;
        if (unsupportedImports.length < maxFindings) unsupportedImports.push({...finding,
          migration:specifier === '@egret/android-play3d-session' ? 'Use @egret/native-play3d-session.' :
            'Use the renderer-neutral engine and a shared game definition with explicit native adapters.'});
      } else if (/(?:^|\/)egret(?:2d|3d)\.(?:m?js)$/i.test(resolved)) {
        potentialBrowserBundleCount++;
        if (potentialBrowserBundles.length < maxFindings) potentialBrowserBundles.push({...finding,
          migration:'Inspect the copied bundle and replace any browser launcher or graphics context with a native adapter.'});
      }
    }
  }
  return {
    schemaVersion:1, mode:enforced ? 'required' : 'diagnostic', profile, required:requiredIds, available, unsupportedRequirements,
    requiredMigration:unsupportedRequirements.map(capability => ({capability, action:capability === 'network' &&
      (target === 'android' || target === 'harmonyos') ? 'Configure the native network provider before packaging.' :
      capability === 'world3d.advanced' && (target === 'harmonyos' || target === 'openharmony-api20') ?
        'Select the explicit advanced World3D host profile.' : 'Choose a supported target profile or implement a native adapter.'})),
    unsupportedImports, unsupportedImportCount, potentialBrowserBundles, potentialBrowserBundleCount,
    admitted:unsupportedRequirements.length===0 && unsupportedImportCount===0,
    analysis:{
      complete:false,
      excludes:['direct DOM or other global APIs','computed and runtime-loaded script dependencies',
        'transitive resource data and runtime feature use','actual AAR/VM/GPU and device behavior'],
      detail:'Requirements are authored declarations, not inferred feature usage. Known browser entry imports outside trusted engine internals are checked. All results describe the selected exporter source profile only.'
    }
  };
}

/** Attach a serializable report to a refusal; no destination is published on failure. */
export function enforceGameCapabilities(report) {
  if (report.admitted) return;
  const reasons = [
    ...report.unsupportedRequirements.map(id => 'missing '+id),
    ...report.unsupportedImports.slice(0, 8).map(({importer,specifier}) => importer+' imports '+specifier)
  ];
  throw Object.assign(Error('Native capability admission refused for '+report.profile.platform+': '+reasons.join('; ')),
    {code:'NATIVE_CAPABILITY_UNSUPPORTED', report});
}
