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
 * Admit only the 2D packet features the Rust renderer reports as implemented.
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
    spineTintScreen: frameVersion >= 8 && version(bridge, 'projectTintVersion') >= 1
  });
  return Object.freeze({...scene, gamepads});
}
