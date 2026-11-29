// SPDX-License-Identifier: Apache-2.0
import { advanceClock, clearClock } from './clock.mjs';
import '../android/player/v8/project-bootstrap.js';
import { createHarmonySession } from './session.mjs';
import { openGame } from 'egret-harmony:game';

const session = createHarmonySession(openGame);
let closed = false;
const failure = error => { globalThis.EgretHarmonyStatus = { state: 'error', message: String(error) }; };
globalThis.EgretHarmonyStatus = { state: 'opening' };
session.ready.then(layout => {
  if (!closed && globalThis.EgretHarmonyStatus.state === 'opening')
    globalThis.EgretHarmonyStatus = { state: 'ready', ...layout };
}, failure);
// Each native call runs on the same owning thread, and borrows returned ArrayBuffers only
// until upload or draw has completed. The session owns all underlying game assets.
globalThis.EgretHarmonyTick = timestamp => advanceClock(timestamp);
globalThis.EgretHarmonyPages = () => session.pages();
globalThis.EgretHarmonyFrame = tick => session.frame(tick);
globalThis.EgretHarmonyPointer = (phase, id, x, y) => session.pointer(phase, id, x, y);
globalThis.EgretHarmonyCancel = () => session.cancelPointers();
globalThis.EgretHarmonyPause = () => session.pause();
globalThis.EgretHarmonyResume = () => session.resume();
globalThis.EgretHarmonyClose = () => {
  if (closed) return;
  closed = true;
  clearClock();
  globalThis.EgretRuntimeTasks.closeScripts();
  session.close().then(() => {
    clearClock();
    globalThis.EgretHarmonyStatus = { state: 'closed' };
  }, failure);
};
