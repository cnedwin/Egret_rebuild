// SPDX-License-Identifier: Apache-2.0
import { loadLanternAssets } from './assets.mjs';
import { createLanternOverlay } from './overlay.mjs';
import { runLantern } from './session.mjs';
import { createLanternModel } from './model.mjs';
import { playbill } from './playbill.mjs';

export const lanternProject = {
  width: 960,
  height: 540,
  clearColor: 0x2a1208,
  async create(services) {
    const model = createLanternModel(playbill, services.storage);
    const origin = Date.now();
    let advance,
      ready = false;
    // The existing comparison stays muted. Portable projects may explicitly
    // supply the native voice-backed version of the original soundtrack.
    const sound = services.createLanternSound?.() ?? ({
      muted: true,
      musicMuted: true,
      begin: async () => {},
      score() {},
      play() {},
      dim() {},
      court() {},
      state() {
        return { muted: true, musicMuted: true };
      }
    });
    const host = {
      ...model,
      performance: { now: () => Date.now() - origin },
      query: { has: () => false, get: () => null },
      createSound: () => sound,
      assets: () => loadLanternAssets(services),
      createBrowserGame: async (config) => {
        advance = config.update;
        return {
          engine: services.engine,
          scope: services.scope,
          backend: 'native-gles3',
          loop: {
            start() {
              ready = true;
            },
            state: 'running'
          }
        };
      }
    };
    let ui;
    try {
      await runLantern(host);
      if (!ready || !advance) throw Error('The campaign did not start its game loop');
      ui = await createLanternOverlay(services, model, {audio:Boolean(services.createLanternSound)});
    } catch(error) {sound.close?.();throw error;}
    // Expose observed state sampled after gameplay, never a writable game or
    // alternate path to start an act, attack, complete a battle, or save a rank.
    let next = 0,
      oldResult,
      readSave;
    function update(elapsedMs) {
      sound.update?.(elapsedMs);
      advance(0);
      ui.update(elapsedMs);
      const result = model.node('rank').textContent;
      if (elapsedMs >= next || result !== oldResult) {
        oldResult = result;
        next = elapsedMs + 100;
        const route = model.route();
        if (!route.playing || route.act?.result || readSave === undefined)
          readSave = services.storage.getItem('lantern-shadows-records');
        services.state({
          ...route,
          stored: readSave,
          rank: result,
          recordMenu: model.node('show-records').textContent
        });
      }
    }
    return {
      update,
      input(event) {
        ui.input(event);
      },
      pause() {
        sound.pause?.();
        ui.cancel?.();
        model.pause();
      },
      resume() {sound.resume?.();},
      close() {
        try {ui.close();} finally {sound.close?.();}
      }
    };
  }
};
