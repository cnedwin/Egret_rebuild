// SPDX-License-Identifier: Apache-2.0
import {createIosScene} from './scene.mjs';
import {openGame} from 'egret-ios:game';
import options from 'egret-ios:options';
const bridge = globalThis.EgretApple;
const scene = createIosScene(bridge,openGame,options);
globalThis.EgretIosScene = scene;
scene.start().then(({width,height}) => bridge.ready(width,height), error => bridge.fail(String(error)));
