// SPDX-License-Identifier: Apache-2.0
// Explicitly generated diagnostic entry, independent of the normal full-scene entry.
import {createFullGame} from './full-game.mjs';
import {createFullAudio} from './full-audio.mjs';
import {openFullScene} from './full-scene.mjs';
import {createBot} from './full-test-bot.mjs';
import {isolatedStorage,playtestRoute} from './full-playtest-route.mjs';

export async function openGame(host) {
  const controller=createFullGame({storage:isolatedStorage(host.storage),seed:4});
  const route=playtestRoute(controller,host.storage,createBot);
  try {
    const scene=await openFullScene(host,route,await createFullAudio(host));
    route.bind(event=>scene.input(event));
    return {...scene,capture(frame) {
      try { const packet=scene.capture(frame);route.captured(frame);return packet; }
      catch (error) {route.fail(error);throw error;}
    }};
  } catch(error) {route.fail(error);throw error;}
}
