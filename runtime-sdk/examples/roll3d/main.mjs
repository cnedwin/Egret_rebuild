// SPDX-License-Identifier: Apache-2.0
import { installAndroidPortableProject } from '@egret/android-player-portable';
import { rollGame, openGame } from './shared.mjs';

installAndroidPortableProject({
  width: rollGame.width,
  height: rollGame.height,
  openGame: host => openGame(host, {state: value => globalThis.EgretNativePlayer.state(JSON.stringify(value))})
});
