// SPDX-License-Identifier: Apache-2.0
import {createScene, FRAME, PAGE} from '../scene/scene.mjs';
import {readExampleLevel} from './asset-example.mjs';

// The default game is a customer of the same entry contract as any other bundled EGR2 project.
export async function openGame(host) {
  const scene = await createScene(host);
  const events = [];
  let pauses = 0, resumes = 0, storageReceipt, assetReceipt;
  try {
    if (globalThis.EgretApple?.diagnostics) {
      assetReceipt=(await readExampleLevel(host.assets)).receipt;
      const key = '__egret_ios_qa_save__', value = '白鹭😀';
      const previous = host.storage.getItem(key);
      if (previous !== null && previous !== value) throw Error('Unexpected QA saved value');
      host.storage.setItem(key,value);
      const matched = host.storage.getItem(key) === value;
      if (!matched) throw Error('QA save did not round-trip');
      if (previous !== null) host.storage.removeItem(key);
      storageReceipt = {phase:previous === null ? 'created' : 'reopened-and-cleared',
        matched, missingAfterRemoval:previous !== null && host.storage.getItem(key) === null};
    }
  } catch (error) {
    await scene.close();
    throw error;
  }
  return {
    width: FRAME.width,
    height: FRAME.height,
    pages: [{slot: PAGE.id, source: scene.page, width: PAGE.width, height: PAGE.height, pixels: scene.pageBytes}],
    capture: scene.capture,
    input(event) { if (events.length < 16) events.push(event); },
    pause() { pauses++; },
    resume() { resumes++; },
    async close() {
      const result = await scene.close();
      return {...result,...(events.length && {inputReceipt:{events,pauses,resumes}}),
        ...(storageReceipt && {storageReceipt}),...(assetReceipt && {assetReceipt})};
    }
  };
}
