// SPDX-License-Identifier: Apache-2.0
import { installAndroidPortableProject } from '@egret/android-player-portable';
import { openGame } from './game.mjs';

installAndroidPortableProject({ width: 160, height: 120, openGame });
