// SPDX-License-Identifier: Apache-2.0
import {openEngineProject} from '@egret/native-engine-project';
import {lanternProject} from './campaign.mjs';
import {openPreparedRaster} from './portable-raster.mjs';
import {createPortableLanternSound} from './portable-audio.mjs';

export async function openGame(host) {
  const raster = await openPreparedRaster(host.assets,host.signal);
  let catalog;
  try { catalog=JSON.parse(await host.assets.readText('assets/lantern-audio.json',host.signal)); }
  catch(error) { if(error.name!=='NotFoundError')throw error; }
  if(catalog&&!host.audio)throw Error('This Lantern portable project requires the native host.audio provider');
  const project=catalog?{...lanternProject,create:services=>lanternProject.create({...services,
    createLanternSound:()=>createPortableLanternSound(host.audio,services.storage,catalog)})}:lanternProject;
  return openEngineProject(project, host, {raster});
}
