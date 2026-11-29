// SPDX-License-Identifier: Apache-2.0
import {openEngineProject} from '@egret/native-engine-project';
import {lanternProject} from './campaign.mjs';
import {openPreparedRaster} from './portable-raster.mjs';

export async function openGame(host) {
  const raster = await openPreparedRaster(host.assets,host.signal);
  return openEngineProject(lanternProject, host, {raster});
}
