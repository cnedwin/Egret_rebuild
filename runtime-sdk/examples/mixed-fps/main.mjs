// SPDX-License-Identifier: Apache-2.0
import { installAndroidPortableProject } from '@egret/android-player-portable';
import { WIDTH, HEIGHT, openGame } from './game.mjs';
installAndroidPortableProject({ width: WIDTH, height: HEIGHT, openGame: host => openGame(host, {
  state: value => globalThis.EgretNativePlayer.state(JSON.stringify(value))
}) });
