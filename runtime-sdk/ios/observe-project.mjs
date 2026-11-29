// SPDX-License-Identifier: Apache-2.0
// Only the explicitly prepared simulator fixture includes this read-only observer.
import {openGame as openProject} from 'egret-ios:observed-game';
export async function openGame(host) {
  const game = await openProject(host);
  const owner = new WeakRef(game);
  globalThis.EgretObservedCheckpoint = () => owner.deref()?.checkpoint();
  return game;
}
