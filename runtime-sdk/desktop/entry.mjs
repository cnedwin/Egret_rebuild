// SPDX-License-Identifier: Apache-2.0
import {createDesktopScene} from './scene.mjs';
import {openGame} from 'egret-desktop:game';
import options from 'egret-desktop:options';

const bridge = globalThis.EgretDesktop;
const scene = createDesktopScene(bridge, openGame, options);
globalThis.EgretDesktopScene = scene;
scene.start().then(({width, height}) => bridge.ready(width, height),
  error => bridge.fail(String(error?.stack ?? error)));
