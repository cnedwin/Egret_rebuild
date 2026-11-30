// SPDX-License-Identifier: Apache-2.0
import {installAndroidPortableProject} from '@egret/android-player-portable';
import {openGame} from './game.mjs';
installAndroidPortableProject({width:720,height:480,openGame:host=>openGame(host,{state:value=>globalThis.EgretNativePlayer.state(JSON.stringify(value))})});
