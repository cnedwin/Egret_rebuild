// SPDX-License-Identifier: Apache-2.0
import {defineSharedGame,openSharedGame} from '@egret/native-game';
import {lanternProject} from './campaign.mjs';
import {openPreparedRaster} from './portable-raster.mjs';
import {createPortableLanternSound} from './portable-audio.mjs';

export async function openGame(host,options={}) {
  const raster = await openPreparedRaster(host.assets,host.signal);
  let catalog;
  try { catalog=JSON.parse(await host.assets.readText('assets/lantern-audio.json',host.signal)); }
  catch(error) { if(error.name!=='NotFoundError')throw error; }
  if(catalog&&!host.audio)throw Error('This Lantern portable project requires the native host.audio provider');
  const project=catalog?{...lanternProject,create:services=>lanternProject.create({...services,
    createLanternSound:()=>createPortableLanternSound(host.audio,services.storage,catalog)})}:lanternProject;
  // The same campaign owns its state, resources and input on each host.
  // The prepared atlas is a game-specific raster adapter, not general host font coverage.
  const definition=defineSharedGame({...project,requires:['assets','input.touch','storage','ui',...(catalog?['audio']:[])]});
  return openSharedGame(definition, Object.freeze({...host,raster}), options);
}
