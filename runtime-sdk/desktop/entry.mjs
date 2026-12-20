// SPDX-License-Identifier: Apache-2.0
import {createDesktopScene} from './scene.mjs';
import {openGame} from 'egret-desktop:game';

const bridge = globalThis.EgretDesktop;
const scene = createDesktopScene(bridge, openGame);
globalThis.EgretDesktopScene = scene;
scene.start().then(({width, height}) => bridge.ready(width, height),
  error => bridge.fail(String(error?.stack ?? error)));
