// SPDX-License-Identifier: Apache-2.0
// The desktop host shares the portable native scene contract used by iOS and HarmonyOS.
import {createPortableScene} from '../project/portable-scene.mjs';
import {createPortableImages} from '../project/portable-images.mjs';
import {withSharedGameMedia} from '../project/shared-game-capabilities.mjs';
import {createGlyphRasterizer} from '../ios/glyphs.mjs';
import {createPortableRunRaster} from '../project/portable-run-raster.mjs';
import {createNativeNetworkMailbox} from '../project/network-mailbox.mjs';
import {readNativeViewport} from '../project/portable-viewport.mjs';
import {installDesktopGamepads} from './gamepads.mjs';

function version(bridge, name) {
  const value = typeof bridge[name] === 'function' ? bridge[name]() : 0;
  return Number.isInteger(value) ? value : 0;
}

/** The modifier keys that are down, from the bits in which the host tells them. */
const modifiers = (held = 0) => ({shiftKey: (held & 1) !== 0, ctrlKey: (held & 2) !== 0, altKey: (held & 4) !== 0, metaKey: (held & 8) !== 0});

/** The raster density the host chose for game text before the game started. */
function textDensity(bridge) {
  const value = typeof bridge.textDensity === 'function' ? bridge.textDensity() : 2;
  return Number.isFinite(value) && value >= 2 && value <= 4 ? value : 2;
}

/**
 * What is typed with besides the keys, where the host has it: the clipboard of the computer and its input method.
 * `compose` gives the text field of the game what the input method does, and is false where nothing is typed.
 */
function typingOf(bridge) {
  if (version(bridge, 'textInputVersion') < 1) return undefined;
  let listener;
  return {
    typing: Object.freeze({
      command: bridge.commandKey(),
      read: () => bridge.clipboardRead(),
      write: text => bridge.clipboardWrite(text),
      show: (id, {x, y, width, height} = {x: 0, y: 0, width: 0, height: 0}) => bridge.textInput(id, x, y, width, height),
      observe(next) { listener = next; }
    }),
    compose: (id, kind, text, from, to) => listener?.(id, kind, text, from, to) === true
  };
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
 * A scene prepared with a network profile also has the RSDK player network:
 * as on iOS, the host collects requests from a mailbox when woken and
 * answers each through `networkResult`.
 * With `dynamicViewport` the game fills the window, which the host measures
 * whenever it changes. A host that measures nothing shows the design.
 */
export function createDesktopScene(bridge, openGame, {dynamicViewport = false} = {}) {
  const frameVersion = version(bridge, 'projectFrameVersion');
  const density = textDensity(bridge);
  const gamepads = installDesktopGamepads();
  const networkAdmitted = version(bridge, 'networkVersion') >= 1 && typeof bridge.networkWake === 'function' &&
    typeof bridge.networkClose === 'function';
  let scene;
  const network = networkAdmitted ? createNativeNetworkMailbox((id, ok) => scene.hostResult(id, ok)) : undefined;
  const native = network ? Object.assign(Object.create(bridge), {
    hostStart(id, action, json) {
      const accepted = network.bridge.hostStart(id, action, json);
      if (accepted) bridge.networkWake();
      return accepted;
    },
    hostCancel(id) {
      network.bridge.hostCancel(id);
      bridge.networkWake();
    },
    hostTake(id) { return network.bridge.hostTake(id); }
  }) : bridge;
  const world = worldOptions(bridge);
  const {typing, compose} = typingOf(bridge) ?? {};
  const fills = dynamicViewport === true && version(bridge, 'projectViewportVersion') === 1;
  // The stage as the game has it, once it is open, the window that it was made for, and the frame shown last.
  let stage, viewport, shown;
  const surface = Object.freeze({
    get current() { return viewport; },
    // Nothing covers a part of a window, so a stage is `whole` in any case. In a window of the other orientation than that
    // of `shape` it has that shape, with bars of `color` beside it.
    cover({whole, color, shape}) {
      bridge.fillView(!whole, color, shape ? shape.width / shape.height : 0);
      viewport = readNativeViewport(bridge, 'Desktop');
    }
  });
  /** Gives the game the size that the window has by now. It goes before a frame, and before the mouse is told of. */
  function fit() {
    if (!fills || stage === undefined) return;
    if (shown !== undefined) scene.confirmFrame(shown);
    shown = undefined;
    const next = readNativeViewport(bridge, 'Desktop'), previous = viewport;
    if (next.revision === previous.revision) return;
    viewport = next;
    try { stage = scene.resize(next); }
    catch (error) { viewport = previous; throw error; }
    bridge.ready(stage.width, stage.height);
  }
  const shared = [...(world.sharedGameCapabilities ?? []), ...(network ? ['network'] : [])];
  scene = createPortableScene(native, host => {
    if (fills) viewport = readNativeViewport(bridge, 'Desktop');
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
      ...(raster && {raster}), ...(density !== 2 && {textDensity: density}),
      ...(typeof bridge.setCursor === 'function' && {setCursor: name => bridge.setCursor(name)}), ...(typing && {typing}),
      ...(fills && {viewport: surface})}));
  }, 'Desktop', {
    dynamicViewport: fills, advanced2D: true,
    alphaMask: version(bridge, 'projectMaskVersion') >= 1,
    affineClip: frameVersion >= 7 && version(bridge, 'projectClipVersion') >= 1,
    spineTintScreen: frameVersion >= 8 && version(bridge, 'projectTintVersion') >= 1,
    groupErase: version(bridge, 'projectTintVersion') >= 2,
    customShader2D: version(bridge, 'projectShaderVersion') >= 1,
    ...world, ...(shared.length && {sharedGameCapabilities: shared})
  });
  const desktop = {...scene, gamepads, ...(compose && {compose}),
    async start() { return stage = await scene.start(); },
    frame(index, ...rest) {
      fit();
      const packet = scene.frame(index, ...rest);
      shown = index;
      return packet;
    },
    touch(...finger) {
      fit();
      return scene.touch(...finger);
    },
    /** The mouse, in pixels of the `width` and `height` that the stage has in the window. `held` has a bit for each modifier. */
    pointer(type, x, y, width, height, button, buttons, held) {
      fit();
      return scene.pointer(type, x, y, width, height, button, buttons, modifiers(held));
    },
    /**
     * Its wheel, by the same pixels. A game reckons in those of a page: they are the points of the screen where it fills
     * the window, and else as large as a unit of its stage.
     */
    wheel(x, y, width, height, deltaX, deltaY, held) {
      if (stage === undefined) return false;
      fit();
      const scale = (viewport ?? stage).width / width;
      return scene.wheel(x, y, width, height, deltaX * scale, deltaY * scale, modifiers(held));
    }};
  if (!network) return Object.freeze(desktop);
  let closing;
  return Object.freeze({...desktop,
    networkRequests: () => JSON.stringify(network.pull()),
    networkResult: (id, ok, text) => network.deliver(id, ok, text),
    close() {
      // Sockets belong to the scene: retire them at once, not after the game's own cleanup.
      if (!closing) {
        closing = scene.close();
        network.close();
        bridge.networkClose();
      }
      return closing;
    }
  });
}
