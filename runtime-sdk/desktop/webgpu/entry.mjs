// SPDX-License-Identifier: Apache-2.0
// Starts a scene that draws with the browser renderer. One bundle of this runs in the desktop host and in a page, so
// that both can be compared; the scene module sees a canvas in either.
import {installDesktopGamepads} from '../gamepads.mjs';
import * as game from 'egret-desktop:game';

const {EgretDesktop: host, EgretDesktopScene: scene, EgretPage: page} = globalThis;
if (scene) scene.gamepads = installDesktopGamepads();
(async () => {
  const {start} = game;
  if (typeof start !== 'function') throw Error('The scene module must export start(canvas)');
  page.running = await start(document.querySelector('canvas')) ?? null;
  host.ready(innerWidth, innerHeight);
})().catch(error => host.fail(String(error?.stack ?? error)));
