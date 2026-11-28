// SPDX-License-Identifier: Apache-2.0
import { createPortableScene } from '../project/portable-scene.mjs';

// Keep one portable EGR2/game input and lifecycle implementation. The Harmony
// bridge deliberately supplies no save or file-reader methods; common services refuse those calls.
export function createHarmonySession(openGame) {
  let published = [];
  let closing;
  let layout;
  const scene = createPortableScene({
    upload(slot, width, height, data) {
      published.push({ slot, width, height, data });
      return true;
    }
  }, openGame, 'HarmonyOS');
  const opening = scene.start().then(result => { layout = result; return result; });
  return Object.freeze({
    ready: opening,
    pages() {
      if (!layout || closing) throw Error('Harmony session unavailable');
      published = [];
      if (!scene.publish()) throw Error('Harmony atlas publication failed');
      return published;
    },
    frame(index) {
      if (!layout || closing) throw Error('Harmony session unavailable');
      return scene.frame(index);
    },
    pointer(type, id, x, y) {
      if (!layout || closing) return false;
      return scene.touch(type, id, x, y, layout.width, layout.height);
    },
    cancelPointers() { scene.cancelTouches(); },
    pause() { scene.pause(); },
    resume() { scene.resume(); },
    close() {
      closing ??= scene.close().finally(() => { published = []; layout = undefined; });
      return closing;
    }
  });
}
