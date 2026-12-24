// SPDX-License-Identifier: Apache-2.0
import {createPlayerProject} from './player-project.mjs';

/**
 * Open the same engine project definition through a portable host. Platform
 * services are supplied by the real host or a prepared game's resource loader.
 * The player still owns the engine, Scope, frame clock and texture bindings.
 */
export async function openEngineProject(definition, host, {
  raster = host.raster, state = () => {}, clock = () => performance.now(), subtreeEffects = false, alphaMask = host.sharedGameCapabilities?.includes('ui.alphaMask') === true, affineClip = host.sharedGameCapabilities?.includes('ui.affineClip') === true, spineTintScreen = host.sharedGameCapabilities?.includes('ui.spineTintScreen') === true, groupErase = host.sharedGameCapabilities?.includes('ui.groupErase') === true, transparentStage = false,projectPageLimit=255,codedFrames=false
} = {}) {
  // An option narrows a native host's advertised mask capability; it never expands it.
  const maskAdmitted=alphaMask===true && (host.sharedGameCapabilities===undefined || host.sharedGameCapabilities.includes('ui.alphaMask'));
  const clipAdmitted=affineClip===true && host.sharedGameCapabilities?.includes('ui.affineClip')===true;
  const tintAdmitted=spineTintScreen===true&&host.sharedGameCapabilities?.includes('ui.spineTintScreen')===true;
  const eraseAdmitted=tintAdmitted&&groupErase===true&&host.sharedGameCapabilities?.includes('ui.groupErase')===true;
  const native = {projectFrameVersion: () => tintAdmitted ? 8 : clipAdmitted ? 7 : subtreeEffects || maskAdmitted ? 6 : 0, projectMaskVersion:()=>maskAdmitted ? 1 : 0, projectClipVersion:()=>clipAdmitted ? 1 : 0, projectTintVersion:()=>eraseAdmitted?2:tintAdmitted?1:0, textEditorValueVersion:()=>host.sharedGameCapabilities?.includes('host.textEditorValue')?1:0, state: value => state(JSON.parse(value)), editorHost:host.host};
  if (host.audio) native.playSound = name => host.audio.play(name);
  const wantsLayers=definition.requires?.includes('ui.staticLayers')===true;
  if(wantsLayers&&(typeof host.createStaticLayers!=='function'||(transparentStage&&
    (!definition.requires?.includes('ui.staticLayersWorldHud')||!host.sharedGameCapabilities?.includes('ui.staticLayersWorldHud')))))
    throw Error('Native retained layers require standalone 2D or admitted composable layered HUD');
  const project = createPlayerProject(definition, native, undefined, services => ({
    ...services,
    assets: host.assets,
    storage: host.storage,
    ...(host.host && {host:host.host}),
    ...(host.images && {images:host.images}),
    ...(host.text && {text:host.text}),
    ...(host.audio && {audio: host.audio}),
    ...(host.network && {network: host.network}),
    ...(wantsLayers&&{staticLayers:host.createStaticLayers(project.layerPages)})
  }), true, raster, {transparentStage,maxPageSlot:projectPageLimit,codedFrames});
  let opened = false;
  // Before open returns, the outer host has not yet acquired the game object.
  // Afterwards it owns contact cancellation and invokes close itself.
  function abort() { if (!opened) void project.close().catch(() => {}); }
  if (host.signal.aborted) throw host.signal.reason;
  host.signal.addEventListener('abort', abort, {once: true});
  try {
    await project.start();
    host.signal.throwIfAborted();
    opened = true;
    const started = clock();
    return {
      get width(){return project.stage().width;}, get height(){return project.stage().height;},...(definition.blendSpace==="srgb"&&{blendSpace:"srgb"}), pages: project.currentPages(), currentPages: project.currentPages,
      capture: () => project.capture(Math.max(0, clock() - started)),
      input: project.input, pause: project.pause, resume: project.resume,
      async close() {
        host.signal.removeEventListener('abort', abort);
        return project.close();
      }
    };
  } catch (error) {
    host.signal.removeEventListener('abort', abort);
    try { await project.close(); }
    catch (cleanup) { throw new AggregateError([error, cleanup], 'Portable project initialization and disposal failed'); }
    throw error;
  }
}
