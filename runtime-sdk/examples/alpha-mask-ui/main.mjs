// SPDX-License-Identifier: Apache-2.0
import {installAndroidPortableProject} from '@egret/android-player-portable';
import {alphaMaskGame,openGame} from './game.mjs';
installAndroidPortableProject({
  width:alphaMaskGame.width,height:alphaMaskGame.height,
  openGame:host=>openGame(host,{state:value=>globalThis.EgretNativePlayer.state(JSON.stringify(value))})
});
