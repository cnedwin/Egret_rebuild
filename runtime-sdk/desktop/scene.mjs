// SPDX-License-Identifier: Apache-2.0
// The desktop host shares the portable native scene contract used by iOS and HarmonyOS.
import {createPortableScene} from '../project/portable-scene.mjs';
import {createPortableImages} from '../project/portable-images.mjs';
import {withSharedGameMedia} from '../project/shared-game-capabilities.mjs';
import {createGlyphRasterizer} from '../ios/glyphs.mjs';
import {createPortableRunRaster} from '../project/portable-run-raster.mjs';
import {installDesktopGamepads} from './gamepads.mjs';

function version(bridge, name) {
  const value = typeof bridge[name] === 'function' ? bridge[name]() : 0;
  return Number.isInteger(value) ? value : 0;
}

/** The raster density the host chose for game text before the game started. */
function textDensity(bridge) {
  const value = typeof bridge.textDensity === 'function' ? bridge.textDensity() : 2;
  return Number.isFinite(value) && value >= 2 && value <= 4 ? value : 2;
}

/**
 * The World3D features the Rust renderer reports, named as on iOS. The host
 * reports version 0 on a back end that cannot read storage buffers in vertex
 * shaders (the GL compatibility tier), and then no 3D game is admitted.
 * Metal shader hooks and Metal post sources are not compiled on the desktop.
 */
function worldOptions(bridge) {
  const instanced = version(bridge, 'worldInstancingVersion') >= 1;
  const mixed = instanced && version(bridge, 'worldMixedMaterialsVersion') >= 1;
  const composableVersion = version(bridge, 'worldComposableVersion');
  const composable = mixed && composableVersion >= 1;
  if (!composable) return {};
  const at = least => composableVersion >= least;
  return {
    instancedWorld3D: true, mixedWorld3D: true, composableWorld3D: true,
    composableLighting: at(2), composableShadows: at(3), composablePbrMaps: at(4), composableParticles: at(5),
    composableReflection: at(6), composablePost: at(7), composableSamplers: at(8),
    composableAdvancedTransparency: at(9), composableTiledLights: at(10), composableSsao: at(11),
    composableLargeInstances: at(12), composableHdrInstances: at(12), composableIbl: at(13),
    composableAdvancedShadows: at(14), composableUvTransform: at(15), composableBillboards: at(16),
    composableLinearFog: at(17), composableSkyCube: at(18),
    composableWater: at(19), waterRequiresPost: true,
    composableThinTransmission: at(20), thinTransmissionRequiresPost: true,
    segmentedGeometry: version(bridge, 'worldSegmentedGeometryVersion') >= 1,
    adaptiveSamplers: version(bridge, 'worldAdaptiveSamplerVersion') === 1,
    sharedGameCapabilities: ['world3d', 'world3d.skinning', 'world3d.residentGeometry', 'world3d.streamGeometry']
  };
}

/**
 * Admit only the packet features the Rust renderer reports as implemented.
 * The player has a keyboard and a mouse, and the host sends its gamepads.
 */
export function createDesktopScene(bridge, openGame) {
  const frameVersion = version(bridge, 'projectFrameVersion');
  const density = textDensity(bridge);
  const gamepads = installDesktopGamepads();
  const scene = createPortableScene(bridge, host => {
    const text = createGlyphRasterizer(bridge, host.signal);
    const images = createPortableImages(bridge, host.signal, 'Desktop');
    // Bounded JSON descriptors, as on iOS, keep the bridge from walking a
    // game-supplied object graph.
    const raster = createPortableRunRaster({
      measureText: runs => bridge.measureTextRuns(JSON.stringify(runs)),
      measureTextInk: runs => bridge.measureTextInkRuns(JSON.stringify(runs)),
      drawText: (width, height, runs) => bridge.drawTextRuns(width, height, JSON.stringify(runs))
    }, host, images, 'Desktop', text => bridge.textGraphemeEnds(text), {maxRunSize: 512});
    // Game text is drawn at `textDensity`, which a supersampled stage raises above two.
    return openGame(withSharedGameMedia(host, {keyboardAndMouse: true, ...(text && {text}), ...(images && {images}),
      ...(raster && {raster}), ...(density !== 2 && {textDensity: density})}));
  }, 'Desktop', {
    advanced2D: true,
    alphaMask: version(bridge, 'projectMaskVersion') >= 1,
    affineClip: frameVersion >= 7 && version(bridge, 'projectClipVersion') >= 1,
    spineTintScreen: frameVersion >= 8 && version(bridge, 'projectTintVersion') >= 1,
    ...worldOptions(bridge)
  });
  return Object.freeze({...scene, gamepads});
}
